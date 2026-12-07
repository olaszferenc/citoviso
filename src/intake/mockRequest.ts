// Self-serve mock intake (ADR-0022). Turns a homepage request into a resolved lead and
// puts it on the colleagues' ZERO-API curated chain (2026-11-08: the old auto path called
// the paid writer model, and since the chain runs without an API key every request failed
// on the AI cap while the visitor read "Megkaptuk…"). The chain: Neo picks the lead up
// (adag.py on mock_request.status='needs_review' + flag curator_queue), Poe writes the
// curated copy (/lead/:id/generate-curated, no model call), Vera reviews — and Vera's PASS
// (console /artifact/:id/review) calls deliverInboundMock, which emails the requester.

import { randomBytes } from "node:crypto";
import path from "node:path";
import { config } from "../config.js";
import { HOME_MARKET } from "../markets.js";
import { countryOfLead, resolveCountryCode } from "../country.js";
import { countrySenderName, senderMissingReason, SENDER_HOME_COUNTRY } from "../outreach/countrySender.js";
import { ensurePreviewLabel, previewLink } from "../outreach/previewLabel.js";
import { reverseGeocode, type GeoFacets } from "../scraper/enrichGeo.js";
import { db } from "../db/client.js";
import { checkDemoFraming } from "../generator/provenanceCheck.js";
import { readServableMock } from "../generator/modelHtml.js";
import { frameDemoMock } from "../generator/demoFrame.js";
import { resolveBusiness } from "../scraper/resolveOne.js";
import {
  ensureScraperDefinition,
  startScrapeRun,
} from "../scraper/persist.js";
import type { QualifiedLead, Region } from "../scraper/types.js";
import { getEmailSender } from "../email/sender.js";
import { buildMockReadyEmail } from "../email/mockRequestEmail.js";
import { langForLead, prepareMailLang } from "../i18n/mail.js";

/** Below this A4 confidence Neo is told to double-check the identification (A2). */
const AUTO_MIN_CONFIDENCE = 0.7;

/** Flag on a mock_request waiting for the curated chain (the colleagues' pick-up key). */
export const CURATOR_QUEUE_FLAG = "curator_queue";

/** Synthetic region for inbound leads (bbox = rough Hungary; unused for the box). */
// The inbound area is the home market's box (the homepage form serves it); its country is
// the area's FALLBACK only — each request's lead carries its own country from its pin
// (ADR-0437 ②). Named through HOME_MARKET, not a second literal.
const INBOUND_REGION: Region = {
  id: "inbound",
  label: "Beérkező igény",
  bbox: [45.7, 16.1, 48.6, 22.9],
  country: HOME_MARKET,
};

export interface MockRequestInput {
  businessName: string;
  town?: string;
  businessType?: string;
  contact: string;
  mapsLink?: string;
  lat?: number | null;
  lon?: number | null;
}

/** Insert the request row (status 'received') and kick off async processing. */
export async function createMockRequest(
  input: MockRequestInput,
): Promise<{ id: string; token: string }> {
  const token = randomBytes(16).toString("hex");
  const row = await db
    .insertInto("mock_request")
    .values({
      token,
      business_name: input.businessName.slice(0, 200),
      town: (input.town ?? "").slice(0, 120),
      business_type: input.businessType ?? null,
      contact: input.contact.slice(0, 200),
      maps_link: input.mapsLink ?? null,
      lat: input.lat ?? null,
      lon: input.lon ?? null,
      status: "received",
      flags: JSON.stringify([]),
    })
    .returning("id")
    .executeTakeFirstOrThrow();

  // Fire-and-forget: the HTTP response returns immediately.
  void processMockRequest(row.id).catch((err) => {
    console.error(`[intake] mock_request ${row.id} feldolgozás hiba:`, err);
  });

  return { id: row.id, token };
}

async function setStatus(
  id: string,
  status: "resolving" | "generating" | "sent" | "needs_review" | "failed",
  extra: Record<string, unknown> = {},
): Promise<void> {
  await db.updateTable("mock_request").set({ status, ...extra }).where("id", "=", id).execute();
}

/** Persist a resolved inbound lead and return its id. */
async function persistInboundLead(lead: QualifiedLead): Promise<string> {
  const defId = await ensureScraperDefinition(INBOUND_REGION, lead.industry, [
    "inbound_request",
  ]);
  const runId = await startScrapeRun(defId);
  const row = await db
    .insertInto("lead")
    .values({
      scrape_run_id: runId,
      name: lead.name,
      lat: lead.lat ?? null,
      lng: lead.lon ?? null,
      address: lead.address ?? null,
      category: lead.industry,
      qualification: "no_site",
      weight: null,
      match_confidence: lead.matchConfidence ?? null,
      raw: JSON.stringify(lead),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await db
    .updateTable("scrape_run")
    .set({ status: "completed", finished_at: new Date(), stats: JSON.stringify({ inbound: 1 }) })
    .where("id", "=", runId)
    .execute();
  return row.id;
}

/** The pipeline: resolve → generate → gates → gated-auto send. */
export async function processMockRequest(id: string): Promise<void> {
  const req = await db
    .selectFrom("mock_request")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirst();
  if (!req) return;

  try {
    await setStatus(id, "resolving");
    // ADR-0450 (ADR-0040 order): the request's country is its PIN's — a Czech guesthouse
    // dropped on the map is searched in Czech, in Czechia. Without a pin (name + town only)
    // the inbound area's country (the home market the form serves) is the fallback.
    const pinCountry =
      req.lat != null && req.lon != null
        ? resolveCountryCode((await reverseGeocode(req.lat, req.lon).catch(() => ({}) as GeoFacets)).country ?? null)
        : null;
    const resolved = await resolveBusiness({
      name: req.business_name,
      town: req.town || undefined,
      lat: req.lat,
      lon: req.lon,
      mapsLink: req.maps_link,
      country: pinCountry ?? INBOUND_REGION.country,
    });
    if (!resolved) {
      // Not found automatically — still the colleagues' job (Neo identifies it from the
      // name + pin by hand); the visitor was promised a mock, so the request must not die here.
      await setStatus(id, "needs_review", {
        flags: JSON.stringify([CURATOR_QUEUE_FLAG, "unresolved"]),
        error: "Nem sikerült automatikusan beazonosítani a vállalkozást (nincs találat).",
        processed_at: new Date(),
      });
      return;
    }

    const leadId = await persistInboundLead(resolved.lead);
    await db
      .updateTable("mock_request")
      .set({ lead_id: leadId, match_confidence: resolved.confidence })
      .where("id", "=", id)
      .execute();

    // No generation here: the curated chain makes the mock (zero model calls). The flags
    // tell Neo what to double-check when he picks the lead up.
    const flags: string[] = [CURATOR_QUEUE_FLAG];
    if (resolved.confidence < AUTO_MIN_CONFIDENCE) {
      flags.push(`low_confidence(${resolved.confidence.toFixed(2)})`);
    }
    if (!resolved.onMap) flags.push("not_on_maps");
    await setStatus(id, "needs_review", { flags: JSON.stringify(flags), processed_at: new Date() });
    console.log(`[intake] ${req.business_name}: a kurátori láncra vár · ${flags.join(", ")}`); // i18n-exempt: operator log
  } catch (err) {
    // An intake error (e.g. the Places lookup is down) must not lose a visitor's request:
    // it waits for the colleagues with the error attached.
    await setStatus(id, "needs_review", {
      flags: JSON.stringify([CURATOR_QUEUE_FLAG, "intake_error"]),
      error: String((err as Error).message ?? err).slice(0, 500),
      processed_at: new Date(),
    });
  }
}

/**
 * Vera's PASS on a mock → if that mock's lead came from the homepage form and the
 * requester has not got a link yet, email it to them (the "Megkaptuk… elküldjük" promise).
 * The framed HTML is checked for demo framing (§A) first; a failing check leaves the
 * request waiting with a flag instead of sending. Returns what happened, for the log.
 */
export async function deliverInboundMock(artifactId: string): Promise<string> {
  const art = await db
    .selectFrom("mock_artifact")
    .select(["lead_id", "path", "status", "inputs"])
    .where("id", "=", artifactId)
    .executeTakeFirst();
  if (!art) return "no_artifact";
  const req = await db
    .selectFrom("mock_request")
    .selectAll()
    .where("lead_id", "=", art.lead_id)
    .where("status", "=", "needs_review")
    .where("sent_at", "is", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!req) return "not_inbound";
  if (art.status === "rejected") return "artifact_rejected";

  const flagsOf = (): string[] => {
    const f = req.flags as unknown;
    if (Array.isArray(f)) return f.map(String);
    try { return JSON.parse(String(f ?? "[]")) as string[]; } catch { return []; }
  };
  try {
    if (!art.path) throw new Error("no_path");
    // Read it exactly as /m/<token> will serve it (servePreview): resolved, servable, framed.
    const html = await frameDemoMock(await readServableMock(path.resolve(process.cwd(), art.path), art.inputs));
    if (checkDemoFraming(html).verdict !== "pass") {
      const flags = [...new Set([...flagsOf(), "provenance_flag"])];
      await db.updateTable("mock_request").set({ flags: JSON.stringify(flags), artifact_id: artifactId })
        .where("id", "=", req.id).execute();
      return "provenance_flag";
    }
  } catch {
    const flags = [...new Set([...flagsOf(), "html_unreadable"])];
    await db.updateTable("mock_request").set({ flags: JSON.stringify(flags), artifact_id: artifactId })
      .where("id", "=", req.id).execute();
    return "html_unreadable";
  }

  // /m/<token> serves whatever artifact_id points to — set it before the mail goes out.
  await db.updateTable("mock_request").set({ artifact_id: artifactId }).where("id", "=", req.id).execute();
  // Owner 2026-12-07 („jézusom ez micsoda”): like every lead letter — the lead's country's person from the country's
  // mailbox (ADR-0580), the approved frame, and the CODED preview link (<label>.citoviso.com/<code>, previewLink).
  // No person of the country → the letter is held (the operator sees why), never the brand / the shared box.
  const country = (await countryOfLead(art.lead_id)) ?? SENDER_HOME_COUNTRY;
  const senderName = countrySenderName(country);
  if (!senderName) {
    const flags = [...new Set([...flagsOf(), "sender_missing"])];
    await db.updateTable("mock_request").set({ flags: JSON.stringify(flags) }).where("id", "=", req.id).execute();
    console.warn(`[intake] ${req.business_name}: TARTVA — ${senderMissingReason(country)}`); // i18n-exempt: operator log
    return "sender_missing";
  }
  // The coded link needs a tracked identity: one prospect per lead+mock (idempotent), WITHOUT a contact address —
  // the cold batch only picks prospects with one, so this lead never gets a cold letter on top of its own request.
  // (Inline, not console/data's createProspect: that module carries the console's Hungarian texts into the mail path.)
  const findProspect = () =>
    db
      .selectFrom("prospect")
      .select(["id", "token"])
      .where("lead_id", "=", art.lead_id)
      .where("mock_artifact_id", "=", artifactId)
      .orderBy("created_at", "asc")
      .executeTakeFirst();
  let prospect = await findProspect();
  if (!prospect) {
    await db
      .insertInto("prospect")
      .values({ lead_id: art.lead_id, mock_artifact_id: artifactId, token: randomBytes(18).toString("base64url"), segment: "0_labnyom", contact_email: null })
      .execute();
    prospect = await findProspect();
  }
  const base = (config.publicBaseUrl || config.publicSiteUrl || "").replace(/\/+$/, "");
  if (!prospect || !base) {
    const flags = [...new Set([...flagsOf(), "link_missing"])];
    await db.updateTable("mock_request").set({ flags: JSON.stringify(flags) }).where("id", "=", req.id).execute();
    return "link_missing";
  }
  const label = await ensurePreviewLabel(art.lead_id);
  const previewUrl = previewLink(label, prospect.token, base) ?? `${base}/p/${prospect.token}`;
  // ADR-0067: announce the preview in the SAME language the preview was generated in.
  const mailLang = await prepareMailLang(await langForLead(art.lead_id));
  await getEmailSender().send(
    buildMockReadyEmail({ businessName: req.business_name, to: req.contact, previewUrl, lang: mailLang, country, senderName }),
  );
  // The link went out: the funnel's first touch (the prospect's own stamps, as any sent link).
  await db
    .updateTable("prospect")
    .set({ sent_at: new Date(), email_sent_at: new Date(), status: "sent" })
    .where("id", "=", prospect.id)
    .where("sent_at", "is", null)
    .execute();
  await db
    .updateTable("mock_request")
    .set({ status: "sent", sent_at: new Date() })
    .where("id", "=", req.id)
    .execute();
  console.log(`[intake] ${req.business_name}: SENT → ${req.contact} (${previewUrl})`); // i18n-exempt: operator log
  return "sent";
}
