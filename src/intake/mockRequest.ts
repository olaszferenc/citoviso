// Self-serve mock intake (ADR-0022). A homepage request is ONE MORE LEAD INPUT — nothing else (owner 2026-12-07:
// „ugyanolyan lead keresést kéne két tervvel küldeni ilyen esetben, mintha egy normál megkeresés lenne… minden úgy megy
// mintha lead megkeresés lenne! ugyanaz a folyamat mindenben”). The request is matched to the lead we already hold
// (same name, same town — the 12-07 Leander request made a second lead next to the 10-26 one), or resolved into a new
// one; the typed e-mail becomes the lead's verified contact (the lodging gave it itself: contactEvidence kind
// `requested`). From there the ordinary chain runs, step for step: photos, two plans, the gates, the owner's page, the
// owner's Mehet, the ordinary outreach letter (price, trial, coded link, the country's person). No priority, no
// „asked for it” mark, no separate branch: the old direct „ready” mail (deliverInboundMock) and the curator_queue
// pick-up are gone.

import { randomBytes } from "node:crypto";
import path from "node:path";
import { config } from "../config.js";
import { HOME_MARKET } from "../markets.js";
import { resolveCountryCode } from "../country.js";
import { reverseGeocode, type GeoFacets } from "../scraper/enrichGeo.js";
import { db } from "../db/client.js";
import { sql } from "kysely";
import { normalizeName } from "../scraper/dedupe.js";
import { haversineKm } from "../scraper/settlementGazetteer.js";
import { townKey } from "../media/townPhotoSet.js";
import { resolveBusiness } from "../scraper/resolveOne.js";
import {
  ensureScraperDefinition,
  qualificationOf,
  startScrapeRun,
} from "../scraper/persist.js";
import type { QualifiedLead, Region } from "../scraper/types.js";

/** Below this A4 confidence the request carries a low_confidence flag (the lead's own gates judge the match). */
const AUTO_MIN_CONFIDENCE = 0.7;

/** The OLD pick-up flag of the retired curated branch — only read, to hand the waiting requests over (handOverPendingRequests). */
export const CURATOR_QUEUE_FLAG = "curator_queue";
/** Flag on a request handed to the ordinary chain as a lead input. */
export const LEAD_CHAIN_FLAG = "lead_chain";
/** A request's lead within this distance of an existing same-name lead is that lead (no town given). */
const SAME_LEAD_KM = 2;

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
  status: "received" | "resolving" | "generating" | "sent" | "needs_review" | "failed",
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
      qualification: qualificationOf(lead),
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

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/**
 * The lead we already hold for this request: the same name (normalized: case, accents, punctuation), and the same
 * town (the request's town, or the resolved one's) or a point within SAME_LEAD_KM. The oldest such lead wins (the one
 * the chain has been working on). null = a new lead.
 */
export async function matchExistingLead(input: {
  name: string;
  town?: string | null;
  lat?: number | null;
  lon?: number | null;
}): Promise<string | null> {
  const key = normalizeName(input.name);
  if (!key) return null;
  // Prefilter on EVERY word of the name (accent-insensitive enough: matched case-blind, the exact comparison happens
  // on the normalized key below). One word alone is not enough: „vendégház” matches thousands of older leads and
  // the cap cut off the lead we held (prod 12-07: Leander Vendégház, Keszthely — 2511 older „vendégház” leads).
  const words = key.split(" ").filter((w) => w.length >= 3);
  if (!words.length) return null;
  const folded = sql`translate(lower(name), 'áéíóöőúüűčćšžđ', 'aeiooouuuccszd')`;
  const rows = await db
    .selectFrom("lead")
    .select(["id", "name", "lat", "lng", sql<string | null>`raw->>'city'`.as("city"), "created_at"])
    .where(sql<boolean>`${sql.join(words.map((w) => sql`${folded} like ${"%" + w + "%"}`), sql` and `)}`)
    .orderBy("created_at", "asc")
    .limit(200)
    .execute();
  const town = input.town ? townKey(input.town) : "";
  for (const r of rows) {
    if (normalizeName(r.name) !== key) continue;
    if (town && r.city && townKey(r.city) === town) return r.id;
    if (input.lat != null && input.lon != null && r.lat != null && r.lng != null) {
      if (haversineKm([input.lat, input.lon], [r.lat, r.lng]) <= SAME_LEAD_KM) return r.id;
    }
  }
  return null;
}

/**
 * The typed address becomes the lead's verified contact: raw.email (a different earlier address moves to
 * otherEmails — the lead's data, never a recipient) + raw.contactEvidence kind `requested` + a provenance row. A phone
 * number only joins the lead's data. Idempotent.
 */
export async function attachRequestContact(leadId: string, requestId: string, contact: string): Promise<"email" | "phone" | "none"> {
  const c = contact.trim();
  if (EMAIL_RE.test(c)) {
    const email = c.toLowerCase();
    const lead = await db.selectFrom("lead").select("raw").where("id", "=", leadId).executeTakeFirst();
    if (!lead) return "none";
    const raw = (lead.raw ?? {}) as Record<string, unknown>;
    const old = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
    const others = new Set((Array.isArray(raw.otherEmails) ? raw.otherEmails : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean));
    if (old && old !== email) others.add(old);
    others.delete(email);
    const evidence = { email, kind: "requested", url: `mock_request:${requestId}`, at: new Date().toISOString() };
    const next = { ...raw, email, otherEmails: [...others], contactEvidence: evidence };
    delete (next as Record<string, unknown>).contactEvidenceTried;
    await db.updateTable("lead").set({ raw: JSON.stringify(next) }).where("id", "=", leadId).execute();
    await db
      .insertInto("lead_provenance")
      .values({ lead_id: leadId, field: "contact_evidence", value: email, source: "mock_request", matched_entity: JSON.stringify({ url: evidence.url, kind: "requested" }), confidence: 1 })
      .execute();
    return "email";
  }
  const digits = c.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length >= 8) {
    await db
      .updateTable("lead")
      .set({ raw: sql`case when coalesce(raw->>'phone','') = '' then jsonb_set(raw, '{phone}', to_jsonb(${c}::text)) else raw end` as never })
      .where("id", "=", leadId)
      .execute();
    return "phone";
  }
  return "none";
}

/** The intake: match or resolve → the lead's verified contact → the ordinary chain (nothing is generated or sent here). */
export async function processMockRequest(id: string): Promise<void> {
  const req = await db
    .selectFrom("mock_request")
    .selectAll()
    .where("id", "=", id)
    .executeTakeFirst();
  if (!req) return;

  try {
    await setStatus(id, "resolving");
    // The lead we already hold wins over a stored lead_id: the retired branch made a NEW lead for a request whose
    // place we held (12-07: Leander Vendégház → a second Keszthely lead), and its hand-over must reach the old one.
    let leadId =
      (await matchExistingLead({ name: req.business_name, town: req.town, lat: req.lat, lon: req.lon })) ?? req.lead_id ?? null;
    const flags: string[] = [LEAD_CHAIN_FLAG];
    let confidence: number | null = req.match_confidence ?? null;
    if (!leadId) {
      // ADR-0450 (ADR-0040 order): the request's country is its PIN's — a Czech guesthouse dropped on the map is
      // searched in Czech, in Czechia. Without a pin (name + town only) the inbound area's country is the fallback.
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
        // Not found: like a discovery miss, the request does not become a lead (the visitor's row keeps why).
        await setStatus(id, "failed", {
          flags: JSON.stringify([LEAD_CHAIN_FLAG, "unresolved"]),
          error: "Nem sikerült automatikusan beazonosítani a vállalkozást (nincs találat).",
          processed_at: new Date(),
        });
        return;
      }
      // The resolved place may still be a lead we hold under the same name (the request had no town / pin).
      leadId =
        (await matchExistingLead({ name: resolved.lead.name, town: resolved.lead.city, lat: resolved.lead.lat, lon: resolved.lead.lon })) ??
        (await persistInboundLead(resolved.lead));
      confidence = resolved.confidence;
      if (resolved.confidence < AUTO_MIN_CONFIDENCE) flags.push(`low_confidence(${resolved.confidence.toFixed(2)})`);
      if (!resolved.onMap) flags.push("not_on_maps");
    } else {
      flags.push("existing_lead");
    }
    const contact = await attachRequestContact(leadId, id, req.contact);
    if (contact === "none") flags.push("contact_unusable");
    await db
      .updateTable("mock_request")
      .set({ lead_id: leadId, match_confidence: confidence })
      .where("id", "=", id)
      .execute();
    await setStatus(id, "generating", { flags: JSON.stringify(flags), processed_at: new Date() });
    console.log(`[intake] ${req.business_name}: lead-bemenet a rendes láncra (${leadId}) · ${flags.join(", ")}`); // i18n-exempt: operator log
  } catch (err) {
    // An intake error (e.g. the Places lookup is down) must not lose a visitor's request: handOverPendingRequests
    // takes it again on the next chain-supply tick.
    await setStatus(id, "received", {
      flags: JSON.stringify([LEAD_CHAIN_FLAG, "intake_error"]),
      error: String((err as Error).message ?? err).slice(0, 500),
      processed_at: new Date(),
    });
  }
}

/**
 * Every request of the retired curated branch (curator_queue, not yet lead_chain — waiting OR already sent its
 * „ready” mail: its lead still gets the ordinary chain and the ordinary letter) and the ones an intake error left
 * at 'received' — handed to the ordinary chain like a new request. Run by the chain-supply tick (idempotent: the
 * hand-over replaces the flags with lead_chain; at most `limit` a run).
 */
export async function handOverPendingRequests(limit = 20): Promise<number> {
  const rows = await db
    .selectFrom("mock_request")
    .select("id")
    .where((eb) =>
      eb.or([
        sql<boolean>`flags ? ${CURATOR_QUEUE_FLAG} and not flags ? ${LEAD_CHAIN_FLAG}`,
        eb.and([eb("status", "=", "received"), sql<boolean>`created_at < now() - interval '10 minutes'`]),
      ]),
    )
    .orderBy("created_at", "asc")
    .limit(limit)
    .execute();
  for (const r of rows) await processMockRequest(r.id);
  return rows.length;
}

/**
 * RETIRED (owner 2026-12-07): a request's lead gets the ordinary outreach letter after the owner's Mehet, never a
 * direct „ready” mail. Kept as a no-op so an older caller (the one-step reviewer's fill-live) sends nothing.
 */
export async function deliverInboundMock(_artifactId: string): Promise<string> {
  return "lead_chain";
}
