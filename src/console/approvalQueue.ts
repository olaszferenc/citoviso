// Owner approval page for the new single-pass chain (owner 2026-11-06): every lead the
// single-pass checker let through (MEHET) waits HELD with the PENDING note until the owner
// looks at the whole site and says yes or no. Since 2026-11-26 (ADR-0495) the list is fed by the
// MACHINE render gate on both plans, not by the quality colleague's pass (see mockQaReview.ts). Left: the waiting list. Right: the full site
// of the selected lead (both plans, desktop or phone width), scaled to fit. "Mehet" puts the
// row back on the dispatch queue, "Nem" cancels it; either way the next lead opens.

import { sql } from "kysely";
import { access, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { config } from "../config.js";
import { db } from "../db/client.js";
import { PORTAL_USER_AGENT } from "../scraper/sources/portals/politeness.js";
import { esc, helpLink, layout } from "./views.js";
import { T } from "../i18n/mail.js";
import { consoleLang } from "./i18nCtx.js";
import { ic } from "../ui/icons.js";
import { leadMobileIn, modemPairBlocks } from "../outreach/countryOutreach.js";
import { countryConfigSync, countryOf, planLeadOk } from "../country.js";
import {
  getMessengerConfig,
  presenceOf,
  NOT_SEEN_AFTER_DAYS,
  type ChannelPlan,
  type MessengerConfig,
  type NotSeenItem,
  type Presence,
} from "../mms/messenger.js";

import { APPROVAL_PENDING_NOTE, CHAIN_WAIT_NOTES, LEAD_HAS_EMAIL_SQL, mockFileMtime, qaReviewState, recordOwnerApproval } from "../outreach/mockQaReview.js";
import { planChainPassed, secondPlanOf } from "../outreach/secondPlan.js";
import { gatedQueueSet, RESEND_NOTE_PREFIX, sourceRankSql } from "../outreach/autoDispatch.js";
import { ownViewHref } from "./prospectPath.js";
import type { FixLetterCounts, FixLetterView } from "../outreach/fixLetter.js";
import type { NonOpenerReplanCounts, NonOpenerReplanView } from "../outreach/nonOpenerReplan.js";
import { heldOnlyForOwnerYes } from "../outreach/nonOpenerReplan.js";
import { cachedRenderGate, stockOkFor } from "../outreach/mockRenderGate.js";
import { DISPATCH_PHOTOS_OK_SQL, MOCK_CURRENT_GENERATOR_SQL, OWN_SITE_PENDING_SQL } from "../outreach/mockPhotoGate.js";
import { GALLERY_LATE_SQL, GALLERY_SETTLED_SQL, galleryFillTarget } from "../outreach/galleryGate.js";
import { emailHoldsFor, lodgingTwinHoldsFor, OWNER_APPROVED_NOTE, OWNER_REJECTED_NOTE, phoneHoldsFor } from "../outreach/sharedContactGate.js";
import { fixNotMeasuredWhy } from "../outreach/fixMark.js";
import { freshQaVerdict, qaGateApplies, qaGateSince } from "../outreach/qaVerdict.js";
import { isTestLeadName } from "../outreach/ownerTestPhone.js";
import { isReservedTestMailbox } from "../scraper/foreignMailbox.js";
import { lodgingMatchHold } from "../scraper/lodgingMatch.js";
import type { FixMarkCategory, FixMarkView } from "../outreach/fixMark.js";
import { portalMarksOf, portalName, serpMarkOf, type PortalMark } from "./portalMark.js";
import type { BigPortal } from "../scraper/portalPresence.js";
import { MARK_CSS, MARK_SCRIPT, fixButton, fixedBand, fixedPill, fixList, fixPanel, fixToast } from "./fixMarkViews.js";

/** The dispatch note of a lead waiting for the owner (the colleague's pass writes it — mockQaReview.ts). */
export { APPROVAL_PENDING_NOTE };
const APPROVED_NOTE = OWNER_APPROVED_NOTE;
const REJECTED_NOTE = OWNER_REJECTED_NOTE;

export type PendingApproval = {
  readonly leadId: string;
  readonly name: string;
  readonly city: string;
  readonly qualification: string;
  /** The lead's own website as found (raw.website), "" when none. */
  readonly website: string;
  readonly phone: string;
  readonly email: string;
  readonly mainId: string;
  readonly altId: string | null;
  readonly reason: string;
  readonly queuedAt: Date;
  /** ADR-0455: the lead's country (ISO-2, from its coordinate — ADR-0437 ②); "" = unknown. */
  readonly country: string;
  /**
   * ADR-0430 (approved plan design-refs/console/messenger-felulet): where the first outreach
   * would go — from the phone's presence read (no message sent) and the switch / brake.
   * A lead with no Hungarian mobile number goes by e-mail only.
   */
  readonly channel: ChannelPlan | { readonly channel: "email"; readonly step: 0; readonly reason: string };
  /** The Hungarian mobile number (E.164) and the phone's presence read of it (null = not checked yet). */
  readonly mobile: string | null;
  readonly presence: Presence | null;
  /** false = WhatsApp is paused (account under review): its badge and "not checked" state are not shown. */
  readonly waOn: boolean;
  /**
   * ADR-0518 (coordinator 12-01): the Maps gallery has not read this lead yet — it is on the page only to keep its
   * country at its daily send quota + 20 % (galleryGate.galleryFillTarget); the re-plan takes its plan back if the
   * gallery brings enough photos before the owner approves it.
   */
  readonly galleryPending: boolean;
  /**
   * Owner 2026-12-03 („legyen jelölve, hogy adott lead portálos-e”): the big portals the lead is on, medium or
   * stronger (portalMark.ts — a weak signal is not „portálos”).
   */
  readonly portals: readonly PortalMark[];
  /** The measured Google order of „<name> <town>” (portalMark.serpMarkOf): the first big portal and its rank. */
  readonly serp: { readonly portal: BigPortal; readonly rank: number } | null;
};

/** The list's channel groups, in the plan's order. */
export type ApprovalGroup = "viber" | "whatsapp" | "mms" | "email" | "check";
export const APPROVAL_GROUPS: readonly ApprovalGroup[] = ["viber", "whatsapp", "mms", "email", "check"];

/**
 * `qa: "ignore"` lists the leads regardless of the quality colleague's verdict — the colleague's own queue (qaQueue.ts)
 * is this list minus the leads already judged. The owner's page uses the default (ADR-0573: behind the switch, a lead
 * needs a fresh verdict).
 */
export async function listPendingApprovals(opts: { readonly qa?: "gate" | "ignore" } = {}): Promise<PendingApproval[]> {
  const qaSince = opts.qa === "ignore" ? null : await qaGateSince();
  const rows = await sql<{
    lead_id: string;
    name: string;
    city: string | null;
    qualification: string;
    website: string | null;
    phone: string | null;
    email: string | null;
    main_id: string;
    alt_id: string | null;
    reason: string | null;
    queued_at: Date;
    country: string | null;
    area_country: string | null;
    gallery_settled: boolean;
    gallery_late: boolean;
    lat: number | null;
    lng: number | null;
    evidence_email: string | null;
    evidence_kind: string | null;
    evidence_contra: string | null;
    evidence_addr: string | null;
    tried_email: string | null;
    evidence_rule: string | null;
    evidence_tie: string | null;
    evidence_cross: string | null;
    evidence_site: string | null;
    portal_raw: Record<string, unknown> | null;
  }>`
    select d.lead_id, l.name, l.raw->>'city' as city, l.qualification, l.lat, l.lng,
           l.raw->'contactEvidence'->>'email' as evidence_email,
           l.raw->'contactEvidence'->>'kind' as evidence_kind,
           l.raw->'contactEvidence'->>'contraRule' as evidence_contra,
           l.raw->'contactEvidence'->>'addrRule' as evidence_addr,
           l.raw->'contactEvidenceTried'->>'email' as tried_email,
           l.raw->'contactEvidence'->>'rule' as evidence_rule,
           l.raw->'contactEvidence'->>'tieRule' as evidence_tie,
           l.raw->'contactEvidence'->>'crossRule' as evidence_cross,
           l.raw->'contactEvidence'->>'siteRule' as evidence_site,
           -- only the keys bigPortalPresence reads (portalMark.ts), not the whole raw
           jsonb_build_object('website', l.raw->'website', 'websiteStatus', l.raw->'websiteStatus',
             'portalProfiles', l.raw->'portalProfiles', 'listings', l.raw->'listings',
             'portalPresence', l.raw->'portalPresence', 'portalSearch', l.raw->'portalSearch') as portal_raw,
           l.raw->>'country' as country,
           (select sd.country from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id
             where sr.id = l.scrape_run_id) as area_country,
           l.raw->>'phone' as phone, l.raw->>'email' as email,
           l.raw->>'website' as website,
           d.artifact_id as main_id,
           null::uuid as alt_id,
           (select m.inputs->'review'->>'note' from mock_artifact m where m.id = d.artifact_id) as reason,
           d.queued_at,
           ${GALLERY_SETTLED_SQL} as gallery_settled,
           ${GALLERY_LATE_SQL} as gallery_late
      from outreach_dispatch d
      join lead l on l.id = d.lead_id
      join mock_artifact a on a.id = d.artifact_id
     where d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)})
       and a.status = 'approved'
       -- ⑭ (owner 2026-11-20): no e-mail → no letter; such a lead is not on the owner's page
       and ${LEAD_HAS_EMAIL_SQL}
       and ${DISPATCH_PHOTOS_OK_SQL}
       and ${MOCK_CURRENT_GENERATOR_SQL}
       -- coordinator 12-05: an own-site lead's plan waits for its own site's read (mockPhotoGate.OWN_SITE_PENDING_SQL)
       and not ${OWN_SITE_PENDING_SQL}
       -- ADR-0518 (coordinator 12-01): a plan made before the Maps gallery's photos is not shown (the row waits for
       -- the re-plan); a lead the gallery has not read yet only tops its country up to the quota (below) — galleryGate.ts
       and (${GALLERY_SETTLED_SQL} or not ${GALLERY_LATE_SQL})
     -- Ferenc 2026-12-15: the dispatch's contact-source rank first (autoDispatch.sourceRankSql — the same function as the
     -- claim), the page's earlier order within a rank
     order by ${sourceRankSql(sql.ref("d.lead_id"))}, (coalesce(l.raw->'contactEvidence'->>'kind', '') = 'requested') desc, (l.qualification = 'no_site') desc, d.queued_at asc`.execute(db);
  // Owner 2026-11-29 („szemre láthatóan nem jó e-mail cím van egy kiküldendő mockhoz beállítva”,
  // Négyfenyő panzió ← info@bedsandhotels.com): a lead whose letter the send gate would hold — a
  // portal's or role desk's mailbox, or one another unreleased lead also carries — is not offered.
  const mailHolds = await emailHoldsFor(
    rows.rows.map((r) => ({
      leadId: r.lead_id,
      email: r.email,
      name: r.name,
      city: r.city,
      country: countryOf({ country: r.country }, r.area_country),
      lat: r.lat,
      lng: r.lng,
      website: r.website,
    })),
  );
  if (mailHolds.size) rows.rows.splice(0, rows.rows.length, ...rows.rows.filter((r) => !mailHolds.has(r.lead_id)));
  // Coordinator 12-04 („ne kérjünk Mehet-et olyanra, ami úgysem megy”): a lead the send would hold on its shared PHONE — a
  // twin of the group's one outreach, an agency's number, a refused lodging on the number — is not offered either.
  const phoneHolds = await phoneHoldsFor(rows.rows.map((r) => ({ leadId: r.lead_id, name: r.name })));
  if (phoneHolds.size) rows.rows.splice(0, rows.rows.length, ...rows.rows.filter((r) => !phoneHolds.has(r.lead_id)));
  // Owner 12-09 („ezt már egyszer tuti jóváhagytam”, one lodging on two Maps pins): the same lodging without a shared
  // contact — the same own-site domain, or the same name in the same town — is offered once; a twin the owner already
  // ruled on (Mehet / Nem / Hibás) keeps its place, so the other never comes (sharedContactGate.lodgingTwinHoldsFor).
  const lodgingHolds = await lodgingTwinHoldsFor(
    rows.rows.map((r) => ({ leadId: r.lead_id, name: r.name, city: r.city, website: r.website, country: countryOf({ country: r.country }, r.area_country) })),
  );
  if (lodgingHolds.size) rows.rows.splice(0, rows.rows.length, ...rows.rows.filter((r) => !lodgingHolds.has(r.lead_id)));
  // Coordinator 2026-12-02 („Kocsér” → jegyzo@kocser.hu): a lead whose name is only a town's, or whose city lies
  // far from its own pin, is no lodging match — not offered (lodgingMatch.ts; the sender holds it the same way).
  rows.rows.splice(
    0,
    rows.rows.length,
    ...rows.rows.filter(
      (r) =>
        isTestLeadName(r.name) ||
        // Owner 2026-12-07 („Szarok a kontakt igazolásra”): the contact evidence (ADR-0539: hasContactEvidence,
        // staleEvidenceWhy, contradictionHold) no longer keeps a plan off the owner's page — it is checked at the
        // send only (autoDispatch.ts), so a wrong address still gets no mail, but a finished plan is shown at once.
        (!lodgingMatchHold({
          name: r.name,
          city: r.city,
          country: countryOf({ country: r.country }, r.area_country),
          lat: r.lat,
          lng: r.lng,
        })),
    ),
  );
  // 0194 (owner 2026-12-14 „honlapos szállásnak ne tervezzünk”): only the qualifications the lead's country plans for
  // (country.plan_qualifications; GR = no_site) come to the page — and so to the site auto-approval, which reads this list.
  rows.rows.splice(
    0,
    rows.rows.length,
    ...rows.rows.filter((r) => isTestLeadName(r.name) || planLeadOk(countryOf({ country: r.country }, r.area_country), r.qualification, r.name)),
  );
  // ORSZÁG-RÉTEG 3/5: a mobile of the lead's OWN country, and only where the country's row lets
  // the mobile pair go (the local modem; a foreign mobile-only lead is held, not offered).
  const mobileOf = (raw: string | null, cc: string | null): string | null => {
    const c = countryConfigSync(cc);
    return modemPairBlocks(c) ? null : leadMobileIn(raw, c);
  };
  const ccOf = (r: (typeof rows.rows)[number]): string | null => countryOf({ country: r.country }, r.area_country);
  const mobile = (r: (typeof rows.rows)[number]): string | null => mobileOf(r.phone, ccOf(r));
  const cfg = await getMessengerConfig();
  const presence = await presenceOf(rows.rows.map((r) => mobile(r)).filter((p): p is string => !!p));
  // Owner 2026-11-25: only what went through the WHOLE chain is shown — the machine render gate passed
  // on the current file (cached verdict, current rule version). Owner 2026-11-26: the quality colleague's
  // pass is NOT required (the colleague finds rules on a sample); a colleague's FAIL on this file still holds.
  // The per-row checks are independent, so they run on a small pool instead of one after another:
  // measured 2026-11-28 on citoviso-2 with 379 leads on the page, the sequential loop took 7,8 s per
  // call and every „Mehet" paid it twice (POST + the next page), so the owner's clicks timed out.
  // Same checks, same order of the result.
  const altOf = async (r: (typeof rows.rows)[number]): Promise<string | null> => {
    const qa = await qaReviewState(r.main_id);
    if (qa.state === "fail" || qa.state === "nofile") return null;
    const mtime = await mockFileMtime(r.main_id);
    if (mtime == null) return null;
    const a = await db.selectFrom("mock_artifact").select(["inputs", "path"]).where("id", "=", r.main_id).executeTakeFirst();
    if (cachedRenderGate(a?.inputs, mtime, await stockOkFor(r.main_id), a?.path)?.verdict !== "pass") return null;
    // a lead back from the fixer comes to the page only when the machine measured the fix (fixMark.fixNotMeasuredWhy)
    if (await fixNotMeasuredWhy(r.lead_id, r.main_id)) return null;
    // …and its SECOND plan went through the same chain (owner 2026-11-25: „Csak az hagyható jóvá, ahol
    // van második terv is.”) — the very plan the dispatcher attaches (secondPlan.ts).
    const alt = await secondPlanOf(r.lead_id, r.main_id);
    if (!(await planChainPassed(alt))) return null;
    // ADR-0573 (owner 12-05: „Csak azok jöhetnek hozzám, amelyeket így már megmértünk”): behind the switch, only a lead
    // the quality colleague judged on THESE two files comes to the owner — the verdict itself is never shown (blind).
    // ADR-0573: the owner's own "[TESZT]" end-to-end run is no benchmark item — it never waits for a verdict.
    if (!isTestLeadName(r.name) && qaGateApplies(qaSince, new Date(r.queued_at)) && !(await freshQaVerdict(r.lead_id, r.main_id, alt!.id))) return null;
    return alt!.id;
  };
  const alts: (string | null)[] = new Array(rows.rows.length).fill(null);
  let nextRow = 0;
  const worker = async (): Promise<void> => {
    while (nextRow < rows.rows.length) {
      const i = nextRow++;
      alts[i] = await altOf(rows.rows[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(16, rows.rows.length) }, worker));
  const whole: typeof rows.rows = [];
  rows.rows.forEach((r, i) => {
    if (alts[i]) whole.push({ ...r, alt_id: alts[i] });
  });
  rows.rows.splice(0, rows.rows.length, ...whole);
  // ADR-0518 (coordinator 12-01: „a kiküldés menjen, ne álljon”): the gallery gate never takes a country's page under
  // its daily send quota + 20 %: a country with fewer settled rows is topped up with its best unread rows, in the
  // page's own order (the rows are in it already), each marked galleryPending.
  const settledIn = new Map<string, number>();
  for (const r of rows.rows) if (r.gallery_settled) settledIn.set(ccOf(r) ?? "", (settledIn.get(ccOf(r) ?? "") ?? 0) + 1);
  const filled = new Map<string, number>();
  const gated = rows.rows.filter((r) => {
    if (r.gallery_settled) return true;
    const cc = ccOf(r) ?? "";
    const room = galleryFillTarget(countryConfigSync(cc)?.dailyQuota ?? 0) - (settledIn.get(cc) ?? 0) - (filled.get(cc) ?? 0);
    if (room <= 0) return false;
    filled.set(cc, (filled.get(cc) ?? 0) + 1);
    return true;
  });
  rows.rows.splice(0, rows.rows.length, ...gated);
  const lang = consoleLang();
  return rows.rows.map((r) => {
    const m = mobile(r);
    return {
      leadId: r.lead_id,
      name: r.name,
      city: r.city ?? "",
      qualification: r.qualification,
      website: (r.website ?? "").trim(),
      phone: r.phone ?? "",
      email: r.email ?? "",
      mainId: r.main_id,
      altId: r.alt_id,
      reason: (r.reason ?? "").replace(/^MEHET \(egylépéses\):\s*/, ""),
      queuedAt: r.queued_at,
      country: countryOf({ country: r.country }, r.area_country) ?? "",
      mobile: m,
      presence: m ? (presence.get(m) ?? null) : null,
      waOn: cfg.whatsapp !== false,
      galleryPending: !r.gallery_settled,
      portals: portalMarksOf(r.portal_raw),
      serp: serpMarkOf(r.portal_raw),
      // ⑭ (owner 2026-11-20 „Sms mms nem megy ki”): the letter is the e-mail, always — the page offers no mobile channel
      // (the sender holds every mobile message anyway: autoDispatch.dispatchOne).
      channel: {
        channel: "email" as const,
        step: 0 as const,
        reason: T(lang, "e-mailben megy ki (SMS / MMS / Viber nem megy ki — tulaj 2026-11-20)"),
      },
    };
  });
}

// ── The waiting list, cached (owner 2026-11-28: „ha rákattintok, menni kéne a következőre … a belső
// navigálás is” lassú). Measured on citoviso-2 the same evening: listPendingApprovals() takes 4,5–6,4 s
// with 453 leads under the chain's load, and the page paid it on every list click, twice on every
// „Mehet” (POST + the next page), and once more per console page for the sidebar badge (navCounts).
// The page and the badge now read ONE shared snapshot: younger than PENDING_FRESH_MS it is used as is,
// older it is still used and a refresh starts in the background (one at a time), and with no snapshot
// yet the first caller waits for it. A decision removes its lead from the snapshot at once, and a refresh
// that STARTED before the decision cannot bring it back. The decision itself re-checks the row
// (decideApproval: still held, still a chain note), so a stale snapshot can never send anything.
const PENDING_FRESH_MS = 20_000;
let pendingSnap: { readonly at: number; readonly items: readonly PendingApproval[] } | null = null;
let pendingRun: Promise<readonly PendingApproval[]> | null = null;
const decidedAt = new Map<string, number>();

function refreshPending(): Promise<readonly PendingApproval[]> {
  if (pendingRun) return pendingRun;
  const started = Date.now();
  pendingRun = listPendingApprovals()
    .then((items) => {
      for (const [id, t] of decidedAt) if (t < started - 60_000) decidedAt.delete(id);
      const kept = items.filter((i) => !((decidedAt.get(i.leadId) ?? 0) >= started));
      pendingSnap = { at: started, items: kept };
      return kept;
    })
    .finally(() => {
      pendingRun = null;
    });
  return pendingRun;
}

/** The waiting list for the page and the sidebar badge — the shared snapshot (see above). */
export async function cachedPendingApprovals(): Promise<readonly PendingApproval[]> {
  if (!pendingSnap) return refreshPending();
  if (Date.now() - pendingSnap.at > PENDING_FRESH_MS) void refreshPending().catch(() => undefined);
  return pendingSnap.items;
}

/** A lead left the page another way (the „Hibás” mark — fixMark.ts): off the snapshot at once, like a decision. */
export function dropFromPending(leadId: string): void {
  dropDecided(leadId);
}

/** A mark was taken back: the next read waits for a fresh list, so the lead is on the page again at once. */
export function forgetPending(): void {
  pendingSnap = null;
}

function dropDecided(leadId: string): void {
  decidedAt.set(leadId, Date.now());
  if (pendingSnap) pendingSnap = { at: pendingSnap.at, items: pendingSnap.items.filter((i) => i.leadId !== leadId) };
}

// Full-page picture of a mock (the right pane): rendered on this server with the same
// Chromium the hero shots use, one at a time, cached per mock file version and width.
const SHOT_DIR = path.resolve(process.cwd(), "sites/_approval-shots");
let shotChain: Promise<unknown> = Promise.resolve();
const shotInFlight = new Map<string, Promise<string | null>>();

async function renderFullShot(artifactId: string, width: number): Promise<string | null> {
  const a = await db.selectFrom("mock_artifact").select("path").where("id", "=", artifactId).executeTakeFirst();
  if (!a?.path) return null;
  const mockAbs = path.resolve(process.cwd(), a.path);
  const mtime = Math.floor((await stat(mockAbs)).mtimeMs / 1000);
  const dest = path.join(SHOT_DIR, `${artifactId}-${width}-${mtime}.jpg`);
  try {
    await access(dest);
    return dest;
  } catch {
    // not cached yet
  }
  await mkdir(SHOT_DIR, { recursive: true });
  const browser = await chromium.launch({ executablePath: config.chromiumPath });
  try {
    const page = await browser.newPage({ viewport: { width, height: width < 600 ? 844 : 900 }, userAgent: PORTAL_USER_AGENT });
    await page.goto(`file://${mockAbs}`, { waitUntil: "networkidle", timeout: 45000 }).catch(() => undefined);
    // Scroll through once so lazy images and reveal-on-scroll sections render.
    await page.evaluate(async () => {
      const step = Math.max(300, Math.floor(window.innerHeight * 0.8));
      for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 120));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: dest, fullPage: true, type: "jpeg", quality: 70 });
    return dest;
  } finally {
    await browser.close().catch(() => undefined);
  }
}

/** The cached (or freshly rendered) full-page JPEG of a mock; serialised, never two Chromiums. */
export function approvalShot(artifactId: string, width: number): Promise<string | null> {
  const key = `${artifactId}-${width}`;
  const running = shotInFlight.get(key);
  if (running) return running;
  const p = shotChain.then(() => renderFullShot(artifactId, width)).catch(() => null);
  shotChain = p;
  shotInFlight.set(key, p);
  void p.finally(() => shotInFlight.delete(key));
  return p;
}

/** Warm the pictures of the waiting list in order (desktop width, both plans). */
export function warmApprovalShots(items: readonly PendingApproval[]): void {
  for (const i of items.slice(0, 12)) {
    void approvalShot(i.mainId, 1280);
    if (i.altId) void approvalShot(i.altId, 1280);
  }
}

/** Records the owner's yes/no. Only a row still waiting is touched; returns whether it was. */
export async function decideApproval(leadId: string, approve: boolean, by: string): Promise<boolean> {
  // The yes is stamped on the mock file it was given for (the dispatcher and the send path ask for it).
  if (approve) {
    const row = await db
      .selectFrom("outreach_dispatch")
      .select("artifact_id")
      .where("lead_id", "=", leadId)
      .where("status", "=", "held")
      // Every chain-waiting note (owner 2026-11-26 22:43: „hiába kattintok a nem mehet ki gombra” — the page listed
      // the gate-waiting rows since ADR-0495, but the decision only touched the old pending note).
      .where("note", "in", [...CHAIN_WAIT_NOTES])
      .executeTakeFirst();
    if (!row?.artifact_id || !(await recordOwnerApproval(row.artifact_id, by))) return false;
    // The yes covers both plans the page showed (the second plan is part of the offer, 2026-11-25).
    const alt = await secondPlanOf(leadId, row.artifact_id);
    if (!alt || !(await recordOwnerApproval(alt.id, by))) return false;
  }
  // The owner's yes goes through the contact gate like every way onto the queue (gatedQueueSet): an address today's rules
  // stop is held the contact-hold way, the yes kept (coordinator 2026-12-05).
  const set = approve ? await gatedQueueSet(leadId, `${APPROVED_NOTE} · ${by}`) : { status: "cancelled" as const, note: `${REJECTED_NOTE} · ${by}` };
  const r = await db
    .updateTable("outreach_dispatch")
    .set({ status: set.status, note: set.note })
    .where("lead_id", "=", leadId)
    .where("status", "=", "held")
    .where("note", "in", [...CHAIN_WAIT_NOTES])
    .executeTakeFirst();
  const done = Number(r.numUpdatedRows ?? 0) > 0;
  // Decided (or no longer waiting at all): either way it is not on the page any more.
  dropDecided(leadId);
  return done;
}

// ── The page (approved plan design-refs/console/messenger-felulet, owner 2026-11-08) ──
// Full width on purpose (owner: „jobban látszódjon a jóváhagyandó oldal … túl sok a kihasználatlan
// oldalsó rész”): the console's 1600 px content ceiling does not apply here, the left list stays
// narrow and the preview takes the rest of the width and most of the screen height.
const CSS = `<style>
body:has(.aq-page) .con-main__in{max-width:none}
.aq-page{container-type:inline-size}
.aq-tabbar{display:flex;gap:4px;border-bottom:1px solid var(--citui-line);margin:0 0 8px;flex-wrap:wrap}
.aq-tabbar a{display:inline-flex;align-items:center;gap:8px;padding:8px 12px;color:var(--citui-muted);text-decoration:none;font-weight:600;font-size:.92rem;border-bottom:3px solid transparent;margin-bottom:-1px}
.aq-tabbar a.on{color:var(--citui-ink);border-bottom-color:var(--citui-cyan-500)}
.aq-help{margin-left:auto;align-self:center}
.aq-tabbar .n{font-size:.76rem;font-weight:700;padding:1px 8px;border-radius:var(--citui-radius-pill);background:var(--citui-surface-2);color:var(--citui-ink)}
.aq-tabbar .n.warn{background:color-mix(in srgb,var(--citui-warn) 35%,var(--citui-white));color:var(--citui-warn-ink)}
.aq-intro{font-size:.84rem;color:var(--citui-muted);margin:0 0 8px;line-height:1.45}
.aq-state{display:flex;gap:8px;align-items:center;font-size:.84rem;background:var(--citui-surface-2);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:6px 10px;margin:0 0 10px}
.aq-state .dot{width:9px;height:9px;border-radius:50%;background:var(--citui-ok-ink);flex:none}
.aq-state.off .dot{background:var(--citui-bad-ink)}
.aq-state a{margin-left:auto}
.aq{display:grid;grid-template-columns:300px minmax(0,1fr);gap:14px;align-items:start}
.aq-list{background:var(--citui-white);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);max-height:calc(100vh - 150px);overflow:auto;position:sticky;top:10px}
.aq-list a{display:block;padding:9px 12px;border-bottom:1px solid var(--citui-line);color:inherit;text-decoration:none}
.aq-list a:hover{background:var(--citui-surface-2)}
.aq-list a.on{background:color-mix(in srgb,var(--citui-cyan-500) 10%,var(--citui-white));box-shadow:inset 3px 0 0 var(--citui-cyan-500)}
.aq-list b{display:block;font-size:.9rem}
.aq-list small{color:var(--citui-muted);font-size:.76rem}
.aq-list a .aq-row{display:flex;gap:8px;align-items:flex-start;justify-content:space-between}
.aq-cnt{font-size:.8rem;color:var(--citui-muted);padding:9px 12px;border-bottom:1px solid var(--citui-line)}
.aq-filt{padding:8px 12px;border-bottom:1px solid var(--citui-line)}
.aq-filt input{width:100%;box-sizing:border-box;font:inherit;font-size:.84rem;padding:6px 10px;border:1px solid var(--citui-line-strong);border-radius:var(--citui-radius-pill);background:var(--citui-field);color:var(--citui-ink)}
.aq-filt h4{font-size:.68rem;letter-spacing:.06em;text-transform:uppercase;color:var(--citui-muted);margin:8px 0 4px}
.aq-chips{display:flex;gap:4px;flex-wrap:wrap}
.aq .aq-chips button{font:inherit;font-size:.76rem;border:1px solid var(--citui-line-strong);background:var(--citui-white);color:var(--citui-ink);border-radius:var(--citui-radius-pill);padding:3px 9px;cursor:pointer}
.aq .aq-chips button.on{background:var(--citui-ink);color:var(--citui-white);border-color:var(--citui-ink)}
.aq .aq-chips button:disabled{opacity:.45;cursor:default}
.aq .aq-clear{font:inherit;font-size:.76rem;margin-top:8px;border:0;background:none;color:var(--citui-cyan-500);cursor:pointer;padding:0;text-decoration:underline}
.aq-grp{display:flex;align-items:center;gap:6px;justify-content:space-between;padding:6px 12px;background:var(--citui-surface-2);border-bottom:1px solid var(--citui-line);font-size:.7rem;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--citui-muted)}
.aq-grp span{display:inline-flex;gap:6px;align-items:center}
.aq-grp small{text-transform:none;letter-spacing:0;font-weight:400}
.aq-none{padding:14px 12px;font-size:.84rem;color:var(--citui-muted)}
.aq-main{min-width:0}
.aq-head{background:var(--citui-white);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:10px 14px;margin-bottom:10px}
.aq-head h2{margin:0 0 2px;font-size:1.1rem}
.aq-meta{font-size:.84rem;color:var(--citui-muted);line-height:1.5}
.aq-why{font-size:.82rem;margin-top:4px;line-height:1.45}
.aq-ladder{margin-top:8px;border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:8px 10px;background:color-mix(in srgb,var(--citui-cyan-500) 4%,var(--citui-white))}
.aq-ladder p{margin:0 0 6px;font-size:.86rem}
.aq-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);overflow:hidden;background:var(--citui-white)}
.aq-steps div{padding:5px 9px;font-size:.78rem;color:var(--citui-muted);border-left:1px solid var(--citui-line);display:flex;flex-direction:column}
.aq-steps div:first-child{border-left:0}
.aq-steps b{color:var(--citui-ink);display:inline-flex;gap:5px;align-items:center;font-size:.82rem}
.aq-steps div.on{background:color-mix(in srgb,var(--citui-cyan-500) 12%,var(--citui-white));box-shadow:inset 0 -3px 0 var(--citui-cyan-500);color:var(--citui-ink)}
.aq-ladder small{display:block;font-size:.78rem;color:var(--citui-muted);margin-top:6px;line-height:1.45}
.aq-act{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center}
.aq-act form{margin:0}
/* Owner 2026-11-29: the „Mehet” row stays in view while the site below is scrolled. */
.aq-bar{position:sticky;top:0;z-index:5;margin:0 0 10px;background:var(--citui-white);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:8px 14px;box-shadow:0 4px 12px -8px color-mix(in srgb,var(--citui-ink) 45%,transparent)}
.aq-site{display:inline-flex;gap:5px;align-items:center;font-size:.82rem;font-weight:700;padding:5px 12px;border-radius:var(--citui-radius-pill);border:1px solid var(--citui-line-strong);white-space:nowrap;text-decoration:none;color:var(--citui-ink);background:var(--citui-white)}
.aq-site.modern{color:var(--citui-ok-ink);border-color:color-mix(in srgb,var(--citui-ok-ink) 40%,var(--citui-white));background:color-mix(in srgb,var(--citui-ok-ink) 7%,var(--citui-white))}
.aq-site.old{color:var(--citui-warn-ink);border-color:color-mix(in srgb,var(--citui-warn) 55%,var(--citui-white));background:color-mix(in srgb,var(--citui-warn) 14%,var(--citui-white))}
.aq-site.none{color:var(--citui-muted);background:var(--citui-surface-2)}
a.aq-site:hover{box-shadow:inset 0 0 0 1px currentColor}
.aq-site-host{font-weight:500;max-width:240px;overflow:hidden;text-overflow:ellipsis}
.aq .aq-btn{font:inherit;font-weight:700;font-size:.95rem;border:0;border-radius:var(--citui-radius-sm);padding:9px 22px;cursor:pointer}
.aq .aq-btn.aq-yes{background:var(--citui-ok-ink);color:var(--citui-white);border:1px solid var(--citui-ok-ink)}
.aq .aq-btn.aq-no{background:var(--citui-surface-2);color:var(--citui-ink);border:1px solid var(--citui-line-strong)}
.aq-tabs{display:flex;gap:6px;margin:0 0 8px;flex-wrap:wrap}
.aq-tabs button{font:inherit;font-size:.82rem;border:1px solid var(--citui-line-strong);background:var(--citui-white);border-radius:var(--citui-radius-pill);padding:5px 12px;cursor:pointer}
.aq-tabs button.on{background:var(--citui-ink);color:var(--citui-white);border-color:var(--citui-ink)}
.aq-tabs .sep{width:10px}
.aq-view{background:var(--citui-surface-2);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);overflow:hidden}
.aq-frame{display:block;width:100%;height:calc(100vh - 140px);min-height:640px;border:0;margin:0 auto;background:var(--citui-white)}
.aq-frame.m{width:390px;max-width:100%}
.aq-empty{padding:40px;text-align:center;color:var(--citui-muted)}
/* The filters hide rows with the hidden attribute; .aq-list a{display:block} would override it. */
.aq-page [hidden]{display:none!important}
/* Owner 2026-11-28 „a gombok megnyomása nincs is animálva”: every click shows at once that it is under way. */
.aq-prog{position:fixed;top:0;left:0;right:0;height:3px;z-index:50;overflow:hidden;background:color-mix(in srgb,var(--citui-cyan-500) 20%,transparent);display:none}
.aq-prog::after{content:"";position:absolute;top:0;bottom:0;width:30%;background:var(--citui-cyan-500);animation:aq-prog 1s ease-in-out infinite}
@keyframes aq-prog{from{left:-30%}to{left:100%}}
.aq-page.aq-going .aq-prog{display:block}
.aq-page.aq-going .aq-main{opacity:.45;pointer-events:none;transition:opacity .12s}
.aq .aq-btn:disabled{cursor:progress;opacity:.75}
.aq .aq-btn.aq-run::before{content:"";display:inline-block;width:.8em;height:.8em;margin-right:8px;vertical-align:-1px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:aq-spin .7s linear infinite}
@keyframes aq-spin{to{transform:rotate(360deg)}}
.aq-list a.aq-gone{opacity:.4;text-decoration:line-through}
.aq-pre{position:absolute;left:-10000px;top:0;width:1280px;height:900px;border:0;visibility:hidden}
.aq-sub{font-size:.8rem;font-weight:500;color:var(--citui-muted);margin-left:6px}
.aq-city{font-weight:600;color:var(--citui-ink)}
.aq-search{display:inline-flex;gap:4px;align-items:center;font-size:.8rem;font-weight:700;padding:3px 10px;margin-left:8px;border:1px solid var(--citui-line-strong);border-radius:var(--citui-radius-pill);color:var(--citui-ink);text-decoration:none;vertical-align:middle}
.aq-search:hover{background:var(--citui-surface-2)}
.aq-badges--data{margin:6px 0 2px;gap:6px}
.aq-badges--portal{margin:4px 0 2px;gap:6px}
.aq-pill.aq-portal{color:var(--citui-link-ink);border-color:color-mix(in srgb,var(--citui-cyan-500) 45%,var(--citui-white));background:color-mix(in srgb,var(--citui-cyan-500) 8%,var(--citui-white));text-decoration:none;font-weight:600}
.aq-pill.aq-portal b{font-weight:800}
.aq-pill.aq-portal.s-medium{border-style:dashed;background:var(--citui-white)}
a.aq-pill.aq-portal:hover{box-shadow:inset 0 0 0 1px currentColor}
.aq-data{font-size:.82rem;font-weight:600;padding:4px 10px;user-select:all}
.aq-badges{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
.aq-pill{display:inline-flex;gap:4px;align-items:center;font-size:.72rem;font-weight:700;padding:2px 8px;border-radius:var(--citui-radius-pill);border:1px solid var(--citui-line-strong);white-space:nowrap}
.aq-pill.viber{color:var(--citui-glow-blue);border-color:color-mix(in srgb,var(--citui-glow-blue) 40%,var(--citui-white));background:color-mix(in srgb,var(--citui-glow-blue) 8%,var(--citui-white))}
.aq-pill.whatsapp{color:var(--citui-ok-ink);border-color:color-mix(in srgb,var(--citui-ok-ink) 35%,var(--citui-white));background:color-mix(in srgb,var(--citui-ok-ink) 6%,var(--citui-white))}
.aq-ns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,340px);gap:16px;align-items:start;background:var(--citui-white);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:14px}
.aq-ns-h{margin:0 0 2px;font-size:1.1rem}
.aq-tl{list-style:none;margin:6px 0 12px;padding:0}
.aq-tl li{display:flex;gap:10px;align-items:flex-start;padding:5px 0;font-size:.88rem;line-height:1.45}
.aq-tl i{width:10px;height:10px;border-radius:50%;background:var(--citui-ok-ink);margin-top:5px;flex:none}
.aq-tl li.no{color:var(--citui-bad-ink);font-weight:700}
.aq-tl li.no i{background:var(--citui-white);border:2px solid var(--citui-bad-ink);width:7px;height:7px}
.aq-tl li.mut i{background:var(--citui-line-strong)}
.aq-if{font-size:.86rem;line-height:1.5;background:var(--citui-surface-2);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:9px 12px}
.aq-msg{background:var(--citui-surface-2);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:8px}
.aq-msg>div{background:var(--citui-white);border-radius:var(--citui-radius-sm);padding:6px;font-size:.84rem;line-height:1.45;white-space:pre-wrap;word-break:break-word}
.aq-msg img{display:block;width:100%;border-radius:var(--citui-radius-sm);margin-bottom:6px}
.aq-msg small{display:block;text-align:right;font-size:.74rem;color:var(--citui-muted);margin-top:4px}
.aq-note{font-size:.78rem;color:var(--citui-muted);margin-top:8px;line-height:1.45}
@container (max-width:900px){.aq{grid-template-columns:1fr}.aq-list{max-height:320px;position:static}.aq-ns{grid-template-columns:1fr}.aq-steps{grid-template-columns:repeat(2,minmax(0,1fr))}.aq-steps div:nth-child(3){border-left:0}.aq-frame{height:70vh;min-height:480px}}
/* Owner 2026-12-01 „telefonon … ne kelljen állandóan görgetgetnem”: on a phone the page opens with the decision
   row and right under it the first plan, filling the screen; the lead's details, the list and the page intro follow below. */
@media (max-width:900px){.aq-page:has(.aq-bar){display:flex;flex-direction:column}.aq-page:has(.aq-bar)>.aq{order:-1}.aq-page:has(.aq-bar)>.aq-meta{order:-2;margin:0 0 6px}}
@container (max-width:900px){.aq-main:has(>.aq-bar){order:-1;display:flex;flex-direction:column}.aq-main>.aq-bar{order:-3;margin-top:0;padding:8px 10px}.aq-main>.aq-tabs{order:-2}.aq-main>.aq-view{order:-1;margin-bottom:10px}.aq-bar form{flex:1 1 0}.aq-bar .aq-btn{width:100%;padding:12px 10px}.aq-bar .aq-site{flex:1 1 100%;justify-content:center}.aq-frame{min-height:320px}}
</style>`;

/** Plan switch + width switch of the preview, and the list filters (client-side; the counts move with them). */
/** The selected lead is still waiting for the phone's presence read: poll, reload once decided. */
function presencePoll(cur: PendingApproval | null): string {
  if (!cur || cur.channel.channel !== "check" || !cur.mobile) return "";
  return `<script>(function(){var n=0;var t=setInterval(function(){if(++n>30){clearInterval(t);return;}fetch("/jovahagyas/csatorna/${cur.leadId}",{credentials:"same-origin"}).then(function(r){return r.ok?r.json():null}).then(function(j){if(j&&j.channel&&j.channel!=="check"){clearInterval(t);location.reload();}}).catch(function(){});},20000);})();</script>`;
}

const SCRIPT = `<script>
(function(){
  var fr=document.querySelector('.aq-frame');
  if(fr){
    document.querySelectorAll('.aq-tabs button').forEach(function(b){
      b.addEventListener('click',function(){
        var g=b.getAttribute('data-g');
        document.querySelectorAll('.aq-tabs button[data-g="'+g+'"]').forEach(function(x){x.classList.remove('on');});
        b.classList.add('on');
        if(g==='plan'){ fr.src=b.getAttribute('data-mail')||('/mock/'+b.getAttribute('data-id')); }
        else { fr.classList.toggle('m', b.getAttribute('data-w')==='390'); }
      });
    });
  }
  var page=document.querySelector('.aq-page');
  // The sticky „Mehet” row sits just below the console's sticky top menu, measured live (it wraps taller on phones).
  var topBar=document.querySelector('.con-top'), aqBar=document.querySelector('.aq-bar');
  function barTop(){ if(topBar && aqBar) aqBar.style.top=topBar.offsetHeight+'px'; }
  // On a phone the plan fills the rest of the screen under the decision row, so nothing needs scrolling to decide.
  function fitFrame(){
    if(!fr || !page) return;
    if(page.offsetWidth>900){ fr.style.height=''; return; }
    var top=fr.getBoundingClientRect().top+window.scrollY;
    var bn=document.querySelector('.con-bnav'), below=bn && bn.offsetHeight ? bn.offsetHeight : 0;
    fr.style.height=Math.max(320, window.innerHeight-top-below-8)+'px';
  }
  function layoutAll(){ barTop(); fitFrame(); }
  layoutAll(); window.addEventListener('resize',layoutAll); window.addEventListener('load',layoutAll);
  if(document.fonts && document.fonts.ready) document.fonts.ready.then(layoutAll);
  function going(){ if(page) page.classList.add('aq-going'); }
  document.querySelectorAll('.aq-act form').forEach(function(f){
    f.addEventListener('submit',function(){
      var b=f.querySelector('button'); going();
      document.querySelectorAll('.aq-act button').forEach(function(x){ x.disabled=true; });
      if(b){ b.classList.add('aq-run'); b.textContent=b.getAttribute('data-busy')||b.textContent; }
      var on=document.querySelector('.aq-list a.on'); if(on) on.classList.add('aq-gone');
    });
  });
  document.querySelectorAll('.aq-list a[data-f]').forEach(function(a){
    a.addEventListener('click',function(e){
      if(e.metaKey||e.ctrlKey||e.shiftKey||e.button) return;
      document.querySelectorAll('.aq-list a.on').forEach(function(x){ x.classList.remove('on'); });
      a.classList.add('on'); going();
    });
  });
  window.addEventListener('pageshow',function(e){ if(e.persisted && page) location.reload(); });
  // The next lead's site loads in the background, so its pictures are already here when it opens.
  var nx=document.querySelector('.aq-main[data-next]');
  if(fr && nx){
    var pre=function(){ var p=document.createElement('iframe'); p.className='aq-pre'; p.setAttribute('aria-hidden','true'); p.tabIndex=-1; p.src='/mock/'+nx.getAttribute('data-next'); document.body.appendChild(p); };
    if(fr.contentDocument && fr.contentDocument.readyState==='complete') setTimeout(pre,300); else fr.addEventListener('load',function(){ setTimeout(pre,300); },{once:true});
  }
  var list=document.querySelector('.aq-list'); if(!list) return;
  var rows=[].slice.call(list.querySelectorAll('a[data-f]'));
  var q=list.querySelector('.aq-filt input'), sel={}, jumpT=0;
  list.querySelectorAll('.aq-chips button.on').forEach(function(b){ var v=b.getAttribute('data-v'); if(v!=='*') sel[b.getAttribute('data-k')]=v; });
  // The filter lives in the URL and in the decision forms (owner 2026-11-29): a decision keeps it, and the
  // lead on the right is always one the filtered list shows — the first of it once the open one drops out.
  function qs(){
    var s='';
    ['cc','site'].forEach(function(k){ if(sel[k]&&sel[k]!=='*') s+=k+'='+encodeURIComponent(sel[k])+'&'; });
    var t=q?q.value.trim().toLowerCase():''; if(t) s+='q='+encodeURIComponent(t)+'&';
    return s;
  }
  function sync(jump){
    var s=qs(), on=list.querySelector('a[data-f].on');
    rows.forEach(function(r){ var id=(r.getAttribute('href')||'').replace(/^.*[?&]lead=([^&]+).*$/,'$1'); r.setAttribute('href','/jovahagyas?'+s+'lead='+id); });
    document.querySelectorAll('.aq-act form').forEach(function(f){
      ['cc','site'].forEach(function(k){ var i=f.querySelector('input[name="'+k+'"]'); if(i) i.value=sel[k]||'*'; });
      var qi=f.querySelector('input[name="q"]'); if(qi) qi.value=q?q.value.trim().toLowerCase():'';
    });
    try{ history.replaceState(null,'',('/jovahagyas?'+s+(on?on.getAttribute('href').replace(/^.*[?&](lead=[^&]+).*$/,'$1'):'')).replace(/[?&]$/,'')); }catch(e){}
    if(!jump) return;
    var first=rows.filter(function(r){ return !r.hidden; })[0];
    if(first && (!on || on.hidden) && first!==on){ going(); location.assign(first.getAttribute('href')); }
  }
  function val(r,k){ return (r.getAttribute('data-'+k)||'').split(' '); }
  function match(r,skip){
    if(q && q.value.trim()){ var t=q.value.trim().toLowerCase(); if((r.getAttribute('data-s')||'').indexOf(t)<0) return false; }
    for(var k in sel){ if(k===skip||sel[k]==='*') continue; if(val(r,k).indexOf(sel[k])<0) return false; }
    return true;
  }
  function upd(){
    rows.forEach(function(r){ r.hidden=!match(r,null); });
    list.querySelectorAll('.aq-grp').forEach(function(g){
      var n=rows.filter(function(r){ return !r.hidden && r.getAttribute('data-grp')===g.getAttribute('data-grp'); }).length;
      g.hidden=n===0; var c=g.querySelector('.c'); if(c) c.textContent=n;
    });
    list.querySelectorAll('.aq-chips button').forEach(function(b){
      var k=b.getAttribute('data-k'), v=b.getAttribute('data-v');
      var n=rows.filter(function(r){ return match(r,k) && (v==='*'||val(r,k).indexOf(v)>=0); }).length;
      b.querySelector('.c').textContent=n; b.disabled=n===0 && !b.classList.contains('on');
    });
    var none=list.querySelector('.aq-none'); if(none) none.hidden=rows.some(function(r){return !r.hidden;});
  }
  list.querySelectorAll('.aq-chips button').forEach(function(b){
    b.addEventListener('click',function(){
      var k=b.getAttribute('data-k');
      list.querySelectorAll('.aq-chips button[data-k="'+k+'"]').forEach(function(x){x.classList.remove('on');});
      b.classList.add('on'); sel[k]=b.getAttribute('data-v'); upd(); sync(true);
    });
  });
  if(q) q.addEventListener('input',function(){ upd(); sync(false); clearTimeout(jumpT); jumpT=setTimeout(function(){ sync(true); },700); });
  var clr=list.querySelector('.aq-clear');
  if(clr) clr.addEventListener('click',function(){
    if(q) q.value=''; sel={};
    list.querySelectorAll('.aq-chips').forEach(function(c){ c.querySelectorAll('button').forEach(function(x,i){ x.classList.toggle('on', i===0); }); });
    upd(); sync(true);
  });
  upd(); sync(false);
})();
</script>`;

/** The list filter of the page (owner 2026-11-29): country, homepage, search — carried in the URL and in the decision
 *  forms, so a decision keeps it and the lead that opens is one the filter shows. "*" / "" = no filter on that key. */
export interface ApprovalFilter {
  readonly cc: string;
  readonly site: string;
  readonly q: string;
}
export const NO_APPROVAL_FILTER: ApprovalFilter = { cc: "*", site: "*", q: "" };

/** The filter from a query string or a decision form; anything unknown reads as „Mind”. */
export function approvalFilterOf(p: URLSearchParams): ApprovalFilter {
  const v = (k: string): string => (p.get(k) ?? "").trim();
  const site = v("site");
  return { cc: v("cc") || "*", site: site === "none" || site === "old" ? site : "*", q: v("q").toLowerCase() };
}

/** The filter as query parameters, each followed by „&” (empty when nothing is filtered). */
export function approvalFilterQuery(f: ApprovalFilter): string {
  return [["cc", f.cc], ["site", f.site], ["q", f.q]]
    .filter(([, v]) => v && v !== "*")
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}&`)
    .join("");
}

/** Whether the page's list shows this lead under the filter — the page script's own match (data-cc / data-site /
 *  data-s). The country chips exist only on a multi-country queue, so a one-country queue ignores „cc”. */
export function inApprovalFilter(i: PendingApproval, f: ApprovalFilter, multiCountry: boolean): boolean {
  if (multiCountry && f.cc !== "*" && (i.country || "-") !== f.cc) return false;
  if (f.site !== "*" && (i.qualification === "no_site" ? "none" : "old") !== f.site) return false;
  if (f.q && !`${i.name} ${i.city}`.toLowerCase().includes(f.q)) return false;
  return true;
}

/** The leads the filter shows, in list order. */
export function filteredApprovals(items: readonly PendingApproval[], f: ApprovalFilter): PendingApproval[] {
  const multi = new Set(items.map((i) => i.country)).size > 1;
  return items.filter((i) => inApprovalFilter(i, f, multi));
}

/** The lead the page opens: the asked one while the filter shows it, else the first the filter shows. */
export function selectedApproval(items: readonly PendingApproval[], selected: string | null, f: ApprovalFilter = NO_APPROVAL_FILTER): PendingApproval | null {
  const shown = filteredApprovals(items, f);
  return shown.find((i) => i.leadId === selected) ?? shown[0] ?? null;
}

function groupOf(i: PendingApproval): ApprovalGroup {
  return i.channel.channel;
}

function chIcon(ch: string, size = 13): string {
  return ic(ch === "email" ? "mail" : ch === "mms" ? "photos" : ch === "check" ? "clock" : "sms", size);
}

function groupTitle(g: ApprovalGroup, lang: string): string {
  switch (g) {
    case "viber":
      return T(lang, "Viberen megy");
    case "whatsapp":
      return T(lang, "WhatsAppon megy");
    case "mms":
      return T(lang, "MMS + SMS megy");
    case "email":
      return T(lang, "E-mailben megy");
    default:
      return T(lang, "Még ellenőrizzük");
  }
}

function groupHint(g: ApprovalGroup, lang: string): string {
  return g === "viber" || g === "whatsapp" ? T(lang, "SMS nélkül") : g === "mms" ? T(lang, "csak együtt") : g === "check" ? T(lang, "üzenet nélkül") : "";
}

function chipName(g: ApprovalGroup, lang: string): string {
  return g === "viber" ? "Viber" : g === "whatsapp" ? "WhatsApp" : g === "mms" ? "MMS + SMS" : g === "email" ? T(lang, "E-mail") : T(lang, "Ellenőrzés vár");
}

/** One chip row of the list filter; the counts are filled in by the page script. */
function chips(key: string, opts: readonly (readonly [string, string])[], lang: string, current = "*"): string {
  const all = [["*", T(lang, "Mind")] as const, ...opts];
  const on = all.some(([v]) => v === current) ? current : "*";
  return `<div class="aq-chips">${all
    .map(([v, label]) => `<button type="button" data-k="${esc(key)}" data-v="${esc(v)}"${v === on ? ' class="on"' : ""}>${esc(label)} <span class="c"></span></button>`)
    .join("")}</div>`;
}

/** The two tabs of the page and the messenger state line above both. */
function pageTop(
  tab: "wait" | "notseen" | "fix" | "queue" | "nonopener",
  waiting: number,
  notSeen: number,
  cfg: MessengerConfig,
  lang: string,
  fix: FixLetterCounts = { ready: 0, total: 0 },
  marksOpen = -1,
  queued = -1,
  nonopener: NonOpenerReplanCounts = { ready: 0, total: 0 },
): string {
  const tabs =
    `<nav class="aq-tabbar"><a href="/jovahagyas"${tab === "wait" ? ' class="on"' : ""}>${esc(T(lang, "Jóváhagyásra vár"))} <span class="n">${waiting}</span></a>` +
    // Owner 2026-12-02: the approved, not yet sent leads — each can be withdrawn before the dispatcher takes it.
    (queued >= 0 || tab === "queue" ? `<a href="/jovahagyas?tab=sor"${tab === "queue" ? ' class="on"' : ""}>${esc(T(lang, "Kiküldési sor"))} <span class="n">${Math.max(queued, 0)}</span></a>` : "") +
    // ADR-0508: the correction letter's tab — only while there is any (approved plan design-refs/console/javito-level)
    (fix.total || tab === "fix" ? `<a href="/jovahagyas?tab=javito"${tab === "fix" ? ' class="on"' : ""}>${esc(T(lang, "Javító levél"))} <span class="n${fix.ready ? " warn" : ""}">${fix.ready}</span></a>` : "") +
    // the non-opener re-plan's tab (nonOpenerReplan.ts) — only while there is any
    (nonopener.total || tab === "nonopener" ? `<a href="/jovahagyas?tab=nemnyito"${tab === "nonopener" ? ' class="on"' : ""}>${esc(T(lang, "Nem-nyitó"))} <span class="n${nonopener.ready ? " warn" : ""}">${nonopener.ready}</span></a>` : "") +
    // Owner 2026-11-25: „A messengeres rész kuka” — no messenger tab on the page (the route stays).
    // „Hibás” marks (ADR-0537): a jump to the „Javítás alatt” list under the lead list
    (tab === "wait" && marksOpen >= 0 ? `<a href="#hb-fix">${esc(T(lang, "Javítás alatt"))} <span class="n warn">${marksOpen}</span></a>` : "") +
    (tab === "notseen" ? `<a href="/jovahagyas?tab=nemnezte" class="on">${esc(T(lang, "Messengeren nem nézte meg"))} <span class="n${notSeen ? " warn" : ""}">${notSeen}</span></a>` : "") +
    `<span class="aq-help">${helpLink("console.approval")}</span></nav>`;
  const intro =
    tab === "nonopener"
      ? T(lang, "Aki nem nyitotta meg a megkeresést, egyszer kap egy nem-nyitó levelet — de csak olyan tervvel, amit te hagytál jóvá. Akinek a régi terve nem ilyen, a mai generátorral két új tervet kap. Bal oldalt a régi terv, jobb oldalt az új. „Mehet” → a nem-nyitó levél az új tervekkel megy ki. „Nem” → ez a lead nem kap nem-nyitó levelet.")
      : tab === "fix"
      ? T(lang, "Akinek a régi településkép-választó hibás nyitóképpel (mozdony, vasútállomás, űrfelvétel) ment ki a terve, és megnézte, egyszer kap egy javító levelet a mai generátor két új tervével. Bal oldalt a régi, kiküldött terv, jobb oldalt az új. „Mehet” → a levél a szokásos kiküldési úton megy ki, a küldéskori ellenőrzésekkel (leiratkozás, válasz, ügyfél, hétköznap 8–17). „Nem mehet ki” → lezárva, nem kap levelet.")
      : tab === "wait"
      ? T(lang, "Itt döntöd el, mehet-e ki a megkeresés. A lista csatornánként csoportosítva mutatja, HOL megy ki: Viberen, WhatsAppon, MMS + SMS-ben vagy e-mailben.")
      : T(lang, "Ide az kerül, akinek legalább {n} napja Viberen vagy WhatsAppon kiment a megkeresés, és nem nézte meg. Aki válaszolt vagy elutasított, ide soha nem kerül. WhatsAppon az is „nem nézte meg”-nek látszik, aki kikapcsolta az olvasási visszaigazolást.", { n: NOT_SEEN_AFTER_DAYS });
  const on = cfg.enabled && !cfg.brake;
  const state = on
    ? T(lang, "Messenger-út: bekapcsolva, a fék nem lépett közbe. Korlátlan: ami jóvá van hagyva, kimegy (hétköznap 9–16).")
    : cfg.brake
      ? T(lang, "Messenger-út: a fék leállította ({why}) — minden MMS + SMS-ben megy, együtt.", { why: cfg.brake.reason })
      : T(lang, "Messenger-út: kikapcsolva — minden MMS + SMS-ben megy, együtt.");
  return (
    `${tabs}<p class="aq-intro">${esc(
      tab === "wait"
        ? T(lang, "Itt döntöd el, mehet-e ki a megkeresés. Csak az a megkeresés van itt, amelynek mindkét terve átment a gépi kapun.")
        : tab === "queue"
          ? T(lang, "Amit jóváhagytál, és még nem ment ki. Az automata a küldési ablakban viszi sorra (hétköznap 8–17, országonkénti napi kerettel). Ami még itt van, visszavonható: akkor nem megy ki.")
          : intro,
    )}</p>` +
    (tab === "wait" || tab === "fix" || tab === "queue" || tab === "nonopener" ? "" : `<div class="aq-state${on ? "" : " off"}"><span class="dot"></span><span>${esc(state)}</span><a href="/">${esc(T(lang, "Irányítópult"))}</a></div>`)
  );
}

/** The 4-step channel ladder of the selected lead (ADR-0430 ①). */
function ladder(i: PendingApproval, lang: string): string {
  const c = i.channel;
  if (c.channel === "email") return `<div class="aq-ladder"><p><b>${esc(T(lang, "Így megy ki"))}:</b> ${esc(T(lang, "e-mailben (nincs magyar mobilszám)."))}</p></div>`;
  const how =
    c.channel === "viber"
      ? T(lang, "Viberen megy: a terv képe + a szöveg a linkkel, egy üzenetben. SMS nem megy.")
      : c.channel === "whatsapp"
        ? T(lang, "WhatsAppon megy: a terv képe + a szöveg a linkkel, egy üzenetben. SMS nem megy.")
        : c.channel === "mms"
          ? T(lang, "MMS + SMS megy, együtt: előbb MMS-ben a terv képe, utána az SMS a linkkel.")
          : T(lang, "Még ellenőrizzük: a telefon üzenet nélkül megnézi, van-e Vibere vagy WhatsAppja.");
  const steps: readonly (readonly [number, string, string, string])[] = [
    [1, "sms", "1. Viber", T(lang, "≤ 30 napja aktív")],
    [2, "sms", "2. WhatsApp", T(lang, "ha van fiók")],
    [3, "sms", "3. Viber", T(lang, "régi aktivitással is")],
    [4, "photos", "4. MMS + SMS", T(lang, "együtt, tartalék")],
  ];
  const cells = steps
    .map(([n, icon, title, sub]) => `<div${c.step === n ? ' class="on"' : ""}><b>${ic(icon, 13)}${esc(title)}</b>${esc(c.step === n ? T(lang, "EZ MEGY") : sub)}</div>`)
    .join("");
  return (
    `<div class="aq-ladder"><p><b>${esc(T(lang, "Így megy ki"))}:</b> ${esc(how)}</p><div class="aq-steps">${cells}</div>` +
    `<small>${esc(c.reason)}. ${esc(T(lang, "Ha a fék leállítja vagy kikapcsolod a messenger-utat, MMS + SMS megy helyette, együtt. Kiküldéskor a telefon újra megnézi."))}</small></div>`
  );
}

/** `copyPanel`: the outreach text panel of the selected lead (approvalCopy.ts), above the site. */
/** The selected lead's contacts as badges carrying the data itself (owner 2026-11-08). */
function contactDataBadges(i: PendingApproval, lang: string): string {
  const b: string[] = [];
  if (i.email) b.push(`<span class="aq-pill aq-data">${ic("mail", 12)}${esc(i.email)}</span>`);
  if (i.phone) b.push(`<span class="aq-pill aq-data">${ic("contact", 12)}${esc(i.phone)}</span>`);
  // Owner 2026-11-25: „A messengeres rész kuka” — only the contact data, no Viber/WhatsApp/MMS badges.
  return b.length ? `<div class="aq-badges aq-badges--data">${b.join("")}</div>` : "";
}

/** The lead's website state as one badge (owner 2026-11-29): has one / none / outdated; a found site opens in one click. */
function siteBadge(i: PendingApproval, lang: string): string {
  const kind = i.qualification === "modern" ? "modern" : i.qualification === "outdated" ? "old" : i.qualification === "no_site" ? "none" : "";
  if (!kind) return "";
  const label = kind === "modern" ? T(lang, "Van honlap") : kind === "old" ? T(lang, "Elavult honlap") : T(lang, "Nincs honlap");
  const href = kind === "none" || !i.website ? "" : /^https?:\/\//i.test(i.website) ? i.website : `https://${i.website}`;
  if (!href) return `<span class="aq-site ${kind}">${esc(label)}</span>`;
  const host = href.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  return `<a class="aq-site ${kind}" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(href)}">${esc(label)} <span class="aq-site-host">${esc(host)}</span>${ic("external", 12)}</a>`;
}

/** What the lead has, as badges (owner 2026-11-08: „badgeként látszódjon, mije van”). */
function contactBadges(i: PendingApproval, lang: string): string {
  const b: string[] = [];
  if (i.email) b.push(`<span class="aq-pill">${ic("mail", 11)}${esc(T(lang, "E-mail"))}</span>`);
  // Owner 2026-12-03: the list shows at a glance which lead is „portálos” (a link inside the row's link is not
  // allowed — the selected lead's head carries the clickable badges).
  for (const m of i.portals) b.push(`<span class="aq-pill aq-portal s-${m.strength}" title="${esc(strengthWord(m.strength, lang))}">${esc(portalName(m.portal))}</span>`);
  return b.length ? `<span class="aq-badges">${b.join("")}</span>` : "";
}

/** How sure the portal signal is, in words (portalPresence.ts PresenceStrength; weak is never shown). */
function strengthWord(s: PortalMark["strength"], lang: string): string {
  return s === "confirmed" ? T(lang, "biztos") : s === "strong" ? T(lang, "erős jel") : T(lang, "közepes jel");
}

/**
 * The selected lead's portals (owner 2026-12-03): one badge per portal with how sure it is; a click opens the
 * listing. Empty when the lead is on no big portal (the page then shows nothing — not „nincs portálon”: an
 * unsearched lead may well be on one).
 */
function portalBadges(i: PendingApproval, lang: string): string {
  if (!i.portals.length && !i.serp) return "";
  const b = i.portals.map((m) => {
    const inner = `${esc(T(lang, "Portálon"))}: <b>${esc(portalName(m.portal))}</b> · ${esc(strengthWord(m.strength, lang))}`;
    return m.url
      ? `<a class="aq-pill aq-portal s-${m.strength}" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer" title="${esc(m.url)}" data-portal="${m.portal}">${inner}${ic("external", 11)}</a>`
      : `<span class="aq-pill aq-portal s-${m.strength}" data-portal="${m.portal}">${inner}</span>`;
  });
  if (i.serp) {
    const v = { n: i.serp.rank };
    const txt =
      i.serp.portal === "booking"
        ? T(lang, "Google: a Booking az {n}. találat", v)
        : i.serp.portal === "szallas"
          ? T(lang, "Google: a Szállás.hu az {n}. találat", v)
          : T(lang, "Google: az Airbnb az {n}. találat", v);
    const q = [i.name, i.city].filter(Boolean).join(" ");
    b.push(`<a class="aq-pill aq-portal aq-serp" href="https://www.google.com/search?q=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer" data-serp="${i.serp.portal}">${ic("search", 11)}${esc(txt)}</a>`);
  }
  return `<div class="aq-badges aq-badges--portal">${b.join("")}</div>`;
}

export function approvalPage(
  items: readonly PendingApproval[],
  selected: string | null,
  flash: string,
  copyPanel = "",
  ctx: {
    readonly cfg: MessengerConfig;
    readonly notSeen: number;
    readonly letter?: { readonly prospectId: string; readonly link: string } | null;
    readonly fix?: FixLetterCounts;
    readonly filter?: ApprovalFilter;
    /** „Hibás” marks (ADR-0537, src/outreach/fixMark.ts): the „Javítás alatt” list, the leads back after a fix, the
     *  selected plan's photos for the panel, the undo of the mark just made, and a refused mark's reason. */
    readonly marks?: readonly FixMarkView[];
    readonly fixed?: ReadonlyMap<string, { readonly categories: readonly FixMarkCategory[]; readonly rule: string | null }>;
    readonly photos?: { readonly hero: string | null; readonly photos: readonly string[] };
    readonly undo?: { readonly id: string; readonly name: string; readonly also?: number } | null;
    readonly markErr?: string;
    /** The „Kiküldési sor” tab's count (approved, not yet sent); -1 / absent = tab hidden. */
    readonly queued?: number;
    /** The „Nem-nyitó” tab's counts (nonOpenerReplan.ts); absent = tab hidden. */
    readonly nonopener?: NonOpenerReplanCounts;
  } = { cfg: { enabled: false, brake: null }, notSeen: 0 },
): string {
  const lang = consoleLang();
  const filt = ctx.filter ?? NO_APPROVAL_FILTER;
  const fq = approvalFilterQuery(filt);
  const cur = selectedApproval(items, selected, filt);
  // ADR-0455: the country column + filter appear once the queue holds more than one country —
  // a one-country (Hungarian) queue looks exactly as before.
  const countries = [...new Set(items.map((i) => i.country))].sort();
  const multi = countries.length > 1;
  const ctryName = (iso: string): string => (iso ? (countryConfigSync(iso)?.name ?? iso) : T(lang, "Ismeretlen"));
  const sub = (i: PendingApproval): string => {
    const site = i.qualification === "no_site" ? T(lang, "nincs honlap") : T(lang, "elavult honlap");
    const where = (multi ? `${i.country || "?"} · ${i.city}` : i.city) + (i.galleryPending ? ` · ${T(lang, "galéria még nem futott")}` : "");
    return i.channel.channel === "viber" && i.channel.step === 1 ? `${where} · ${i.channel.reason.replace(/^.*utoljára aktív: /, T(lang, "aktív") + ": ")}` : `${where} · ${site}`;
  };
  const row = (i: PendingApproval): string =>
    `<a href="/jovahagyas?${esc(fq)}lead=${esc(i.leadId)}"${cur && i.leadId === cur.leadId ? ' class="on"' : ""} data-f data-grp="${groupOf(i)}" data-ch="${groupOf(i)}" data-site="${i.qualification === "no_site" ? "none" : "old"}" data-chk="${i.channel.channel === "check" ? "wait" : "done"}" data-alt="${i.altId ? "yes" : "no"}"${multi ? ` data-cc="${esc(i.country || "-")}"` : ""} data-s="${esc(`${i.name} ${i.city}`.toLowerCase())}"><b>${esc(i.name)}</b><small>${esc(sub(i))}</small>${contactBadges(i, lang)}${ctx.fixed?.has(i.leadId) ? `<span class="aq-badges">${fixedPill(lang)}</span>` : ""}</a>`;
  void APPROVAL_GROUPS;
  const _groups = APPROVAL_GROUPS.map((g) => {
    const its = items.filter((i) => groupOf(i) === g);
    if (!its.length) return "";
    return `<div class="aq-grp" data-grp="${g}"><span>${chIcon(g)}${esc(groupTitle(g, lang))} · <span class="c">${its.length}</span></span><small>${esc(groupHint(g, lang))}</small></div>${its.map(row).join("")}`;
  }).join("");
  const filters =
    `<div class="aq-filt"><input type="search" value="${esc(filt.q)}" placeholder="${esc(T(lang, "Keresés név vagy település szerint"))}" aria-label="${esc(T(lang, "Keresés név vagy település szerint"))}">` +
    (multi ? `<h4>${esc(T(lang, "Ország"))}</h4>${chips("cc", countries.map((c) => [c || "-", ctryName(c)] as const), lang, filt.cc)}` : "") +
    `<h4>${esc(T(lang, "Honlap"))}</h4>${chips("site", [["none", T(lang, "Nincs honlap")], ["old", T(lang, "Elavult honlap")]], lang, filt.site)}` +
    // Owner 2026-11-25: „A messengeres rész kuka” — no channel / messenger-check chips; every listed
    // lead has its second plan (secondPlan.ts), so that chip row went too.
    `<button type="button" class="aq-clear">${esc(T(lang, "Szűrők törlése"))}</button></div>`;
  const nav =
    `<nav class="aq-list"><div class="aq-cnt">${esc(T(lang, "Jóváhagyásra vár"))}: ${items.length}${
      // ORSZÁG-RÉTEG 3/5: a multi-country queue counts per country (each has its own window and cap).
      multi ? ` <small class="aq-ccn">${countries.map((c) => `${esc(c || "?")} ${items.filter((i) => i.country === c).length}`).join(" · ")}</small>` : ""
    // Owner 2026-11-25: „A messengeres rész kuka” — one plain list, no channel groups.
    }</div>${items.length ? filters : ""}${items.map(row).join("")}` +
    (items.length ? `<div class="aq-none" hidden>${esc(T(lang, "Nincs a szűrőnek megfelelő lead."))}</div>` : "") +
    `</nav>`;
  // The „Javítás alatt” list sits under the lead list (approved plan hibas-jeloles, A).
  const marks = ctx.marks ?? [];
  const left = `<div class="aq-side">${nav}${fixList(lang, marks)}</div>`;
  const marksOpen = marks.length ? marks.filter((m) => m.status === "waiting" || m.status === "rule" || m.status === "requeued").length : -1;
  const top = pageTop("wait", items.length, ctx.notSeen, ctx.cfg, lang, ctx.fix, marksOpen, ctx.queued ?? -1, ctx.nonopener);
  const toast = fixToast(lang, ctx.undo ?? null);
  const flashHtml = flash ? `<p class="aq-meta">${esc(flash)}</p>` : "";
  if (!cur) {
    return layout(
      T(lang, "Jóváhagyás"),
      `${CSS}${MARK_CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}<div class="aq-main"><div class="aq-empty">${esc(items.length ? T(lang, "Nincs a szűrőnek megfelelő lead.") : T(lang, "Nincs jóváhagyásra váró megkeresés."))}</div></div></div></div>${toast}${SCRIPT}${MARK_SCRIPT}`,
      { active: "/jovahagyas" },
    );
  }
  const tabs =
    `<div class="aq-tabs"><button type="button" class="on" data-g="plan" data-id="${esc(cur.mainId)}">${esc(T(lang, "1. terv"))}</button>` +
    (cur.altId ? `<button type="button" data-g="plan" data-id="${esc(cur.altId)}">${esc(T(lang, "2. terv"))}</button>` : "") +
    // Owner 2026-11-25: „szeretném látni … hogy fog kinézni konkrétan az email” — the exact HTML letter
    // (the console's own email preview, its links marked as the owner's view).
    (ctx.letter ? `<button type="button" data-g="plan" data-mail="/prospect/${esc(ctx.letter.prospectId)}/email-preview">${esc(T(lang, "Levél"))}</button>` : "") +
    `<span class="sep"></span><button type="button" class="on" data-g="w" data-w="1280">${esc(T(lang, "Asztali"))}</button>` +
    `<button type="button" data-g="w" data-w="390">${esc(T(lang, "Mobil"))}</button>` +
    // „A megkereső linket tudjam innen (számolás nélkül, ne számítson kattintásnak) megnyitni.”
    (ctx.letter ? `<a class="aq-golink" href="${esc(ownViewHref(ctx.letter.link))}" target="_blank" rel="noopener">${esc(T(lang, "Megkereső link megnyitása (nem számít kattintásnak)"))}</a>` : "") +
    `</div>`;
  const form = (approve: boolean) =>
    `<form method="post" action="/jovahagyas/${esc(cur.leadId)}"><input type="hidden" name="d" value="${approve ? "mehet" : "nem"}">` +
    // the list filter rides along (kept in step by the page script), so the next lead is the filtered list's next
    `<input type="hidden" name="cc" value="${esc(filt.cc)}"><input type="hidden" name="site" value="${esc(filt.site)}"><input type="hidden" name="q" value="${esc(filt.q)}"><button class="aq-btn ${approve ? "aq-yes" : "aq-no"}" data-busy="${esc(T(lang, "Mentés…"))}">${esc(approve ? T(lang, "Mehet") : T(lang, "Nem mehet ki"))}</button></form>`;
  // Owner 2026-11-08: no recipient line, no reviewer note — the contacts as badges WITH the data,
  // so they can be checked at a glance (e.g. the e-mail badge reads info@szallas.hu).
  const head =
    `<div class="aq-head"><h2>${esc(cur.name)}${cur.city ? ` <span class="aq-city">· ${esc(cur.city)}</span>` : ""}` +
    // Owner 2026-11-08: one click to check the lead on the web — name + town + e-mail, in a new window.
    ` <a class="aq-search" href="https://www.google.com/search?q=${encodeURIComponent([cur.name, cur.city, cur.email].filter(Boolean).join(" "))}" target="_blank" rel="noopener">${ic("search", 13)}${esc(T(lang, "Keresés"))}</a>` +
    ` <small class="aq-sub"><a href="/lead/${esc(cur.leadId)}" target="_blank" rel="noopener">${esc(T(lang, "lead lapja"))}</a></small></h2>` +
    contactDataBadges(cur, lang) +
    portalBadges(cur, lang) +
    (ctx.fixed?.get(cur.leadId) ? fixedBand(lang, ctx.fixed.get(cur.leadId)!) : "") +
    `</div>` +
    // Owner 2026-11-25: „A messengeres rész kuka” — no channel ladder; the letter goes by e-mail.
    // Owner 2026-11-29: the decision row is sticky and carries the website badge.
    `<div class="aq-act aq-bar">${form(true)}${form(false)}${fixButton(lang)}${siteBadge(cur, lang)}</div>` +
    // ADR-0537: the „Hibás” panel opens right under the decision row (approved plan hibas-jeloles, variant A)
    fixPanel(lang, cur, ctx.photos ?? { hero: null, photos: [] }, filt, ctx.markErr ?? "");
  // The lead „Mehet” / „Nem mehet ki” opens next (the route's own pick: the one after it in the list).
  const shown = filteredApprovals(items, filt);
  const nextItem = shown[shown.findIndex((i) => i.leadId === cur.leadId) + 1] ?? null;
  const right =
    `<div class="aq-main"${nextItem ? ` data-next="${esc(nextItem.mainId)}"` : ""}>${head}${copyPanel}${tabs}<div class="aq-view"><iframe class="aq-frame" title="${esc(cur.name)}" data-main="${esc(cur.mainId)}" src="/mock/${esc(cur.mainId)}"></iframe></div></div>`;
  return layout(T(lang, "Jóváhagyás"), `${CSS}${MARK_CSS}<div class="aq-page"><div class="aq-prog" aria-hidden="true"></div>${top}${flashHtml}<div class="aq">${left}${right}</div></div>${toast}${SCRIPT}${MARK_SCRIPT}`, {
    active: "/jovahagyas",
  });
}

// ── 2. fül: „Messengeren nem nézte meg” ──

function daysAgo(d: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - d.getTime()) / 86_400_000));
}

function shortTime(d: Date): string {
  return new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(d);
}

/** Viber active in the last 7 days, from the last-seen line the watcher read ("Elérhető", "perce", "tegnap", "nov. 3." …). */
function viberActiveWeek(seen: string | null, now: Date): boolean {
  if (!seen) return false;
  const s = seen.toLowerCase();
  if (/elérhető|perce|órája|\bma\b|tegnap/.test(s)) return true;
  const MONTHS = ["jan", "febr", "márc", "ápr", "máj", "jún", "júl", "aug", "szept", "okt", "nov", "dec"];
  const m = new RegExp(`(${MONTHS.join("|")})[a-zá-ű]*\\.?\\s+(\\d{1,2})`).exec(s);
  if (!m) return false;
  const mon = MONTHS.indexOf(m[1]!);
  let d = new Date(Date.UTC(now.getUTCFullYear(), mon, Number(m[2])));
  if (d > now) d = new Date(Date.UTC(now.getUTCFullYear() - 1, mon, Number(m[2])));
  return now.getTime() - d.getTime() <= 7 * 86_400_000;
}

export function notSeenPage(
  items: readonly NotSeenItem[],
  selected: string | null,
  flash: string,
  ctx: { readonly cfg: MessengerConfig; readonly waiting: number; readonly queued?: number; readonly nonopener?: NonOpenerReplanCounts },
  now: Date = new Date(),
): string {
  const lang = consoleLang();
  const cur = items.find((i) => i.outboxId === selected) ?? items[0] ?? null;
  const appName = (c: string) => (c === "viber" ? "Viber" : "WhatsApp");
  const stateOf = (i: NotSeenItem) => (i.deliveredAt || i.receipt === "delivered" ? "delivered" : "sent");
  const ageBucket = (i: NotSeenItem) => {
    const d = daysAgo(i.sentAt, now);
    return d >= 7 ? "7" : d >= 4 ? "4" : "3";
  };
  const row = (i: NotSeenItem): string => {
    const d = daysAgo(i.sentAt, now);
    const st = stateOf(i) === "delivered" ? T(lang, "kézbesítve") : T(lang, "csak elküldve");
    return (
      `<a href="/jovahagyas?tab=nemnezte&amp;id=${esc(i.outboxId)}"${cur && cur.outboxId === i.outboxId ? ' class="on"' : ""} data-f data-grp="all" data-ch="${i.channel}" data-st="${stateOf(i)}" data-act="${viberActiveWeek(i.peerSeenLast ?? i.peerSeenBefore, now) ? "week" : "older"}" data-age="${ageBucket(i)}" data-s="${esc(`${i.name} ${i.city}`.toLowerCase())}">` +
      `<span class="aq-row"><b>${esc(i.name)}</b><span class="aq-pill ${i.channel}">${ic("sms", 12)}${esc(appName(i.channel))}</span></span>` +
      `<small>${esc(i.city)} · ${esc(T(lang, "{n} napja", { n: d }))} · ${esc(st)}</small></a>`
    );
  };
  const filters = items.length
    ? `<div class="aq-filt">` +
      `<h4>${esc(T(lang, "Csatorna"))}</h4>${chips("ch", [["viber", "Viber"], ["whatsapp", "WhatsApp"]], lang)}` +
      `<h4>${esc(T(lang, "Állapot"))}</h4>${chips("st", [["delivered", T(lang, "Kézbesítve")], ["sent", T(lang, "Csak elküldve")]], lang)}` +
      `<h4>${esc(T(lang, "Viberen aktív"))}</h4>${chips("act", [["week", T(lang, "Az elmúlt 7 napban")], ["older", T(lang, "Régebben / nem látszik")]], lang)}` +
      `<h4>${esc(T(lang, "Mióta"))}</h4>${chips("age", [["3", T(lang, "3 napja")], ["4", T(lang, "4–6 napja")], ["7", T(lang, "7+ napja")]], lang)}` +
      `<button type="button" class="aq-clear">${esc(T(lang, "Szűrők törlése"))}</button></div>`
    : "";
  const left =
    `<nav class="aq-list"><div class="aq-cnt">${esc(T(lang, "{n}+ napja nem nézte meg", { n: NOT_SEEN_AFTER_DAYS }))}: ${items.length}</div>${filters}${items.map(row).join("")}` +
    (items.length ? `<div class="aq-none" hidden>${esc(T(lang, "Nincs a szűrőnek megfelelő lead."))}</div>` : "") +
    `</nav>`;
  const top = pageTop("notseen", ctx.waiting, items.length, ctx.cfg, lang, undefined, -1, ctx.queued ?? -1, ctx.nonopener);
  const flashHtml = flash ? `<p class="aq-meta">${esc(flash)}</p>` : "";
  if (!cur) {
    return layout(
      T(lang, "Jóváhagyás"),
      `${CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}<div class="aq-main"><div class="aq-empty">${esc(T(lang, "Nincs olyan messenger-megkeresés, amit 3 napja nem néztek meg."))}</div></div></div></div>${SCRIPT}`,
      { active: "/jovahagyas" },
    );
  }
  const app = appName(cur.channel);
  const d = daysAgo(cur.sentAt, now);
  const seen = cur.peerSeenLast ?? cur.peerSeenBefore;
  const tl =
    `<ul class="aq-tl">` +
    `<li><i></i><span>${esc(T(lang, "Elküldve ezen: {app} — {at}", { app, at: shortTime(cur.sentAt) }))}</span></li>` +
    (cur.deliveredAt || cur.receipt === "delivered"
      ? `<li><i></i><span>${esc(T(lang, "Kézbesítve"))}${cur.deliveredAt ? `: ${esc(shortTime(cur.deliveredAt))}` : ""}</span></li>`
      : `<li class="mut"><i></i><span>${esc(T(lang, "Kézbesítve: még nem látszik"))}</span></li>`) +
    `<li class="no"><i></i><span>${esc(T(lang, "Megnézte: nem — {n} napja", { n: d }))}</span></li>` +
    (cur.channel === "viber"
      ? `<li${seen ? "" : ' class="mut"'}><i></i><span>${esc(seen ? T(lang, "Viberen utoljára aktív: {seen}", { seen }) : T(lang, "Viberen az utolsó aktivitás nem látszik"))}</span></li>`
      : `<li class="mut"><i></i><span>${esc(T(lang, "WhatsAppon az utolsó aktivitás idegennek nem látszik; aki kikapcsolta az olvasási visszaigazolást, az is „nem nézte meg”-nek látszik."))}</span></li>`) +
    `</ul>`;
  const btn = (dv: "mms" | "nem", label: string, cls: string) =>
    `<form method="post" action="/jovahagyas/nemnezte/${esc(cur.outboxId)}"><input type="hidden" name="d" value="${dv}"><button class="aq-btn ${cls}">${esc(label)}</button></form>`;
  const detail =
    `<div class="aq-ns"><div><h2 class="aq-ns-h">${esc(cur.name)}</h2>` +
    `<div class="aq-meta">${esc(cur.city)} · ${esc(cur.phone)} · <a href="/lead/${esc(cur.leadId)}" target="_blank" rel="noopener">${esc(T(lang, "lead lapja"))}</a></div>` +
    tl +
    `<div class="aq-if"><b>${esc(T(lang, "Ha „Mehet”:"))}</b> ${esc(T(lang, "MMS + SMS megy ki, együtt (a mai pár): MMS-ben ugyanaz a kép, utána SMS ugyanazzal a linkkel. A messenger-üzenet marad, újat ott nem küldünk."))}</div>` +
    `<div class="aq-act">${btn("mms", T(lang, "Mehet MMS + SMS-ben is"), "aq-yes")}${btn("nem", T(lang, "Nem kell"), "aq-no")}</div></div>` +
    `<div class="aq-msg"><div><img src="/jovahagyas/mms-kep/${esc(cur.outboxId)}" alt="${esc(T(lang, "a kiküldött terv képe"))}">${esc(cur.text ?? "")}</div>` +
    `<small>${esc(app)} · ${esc(shortTime(cur.sentAt))}${cur.deliveredAt ? ` · ${esc(T(lang, "kézbesítve"))}` : ""}</small></div></div>`;
  return layout(
    T(lang, "Jóváhagyás"),
    `${CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}<div class="aq-main">${detail}</div></div></div>${SCRIPT}`,
    { active: "/jovahagyas" },
  );
}

// ── 3. fül: „Javító levél” (ADR-0508; approved plan assets/design-refs/console/javito-level/) ──

const FIX_CSS = `<style>
.fx-cmp{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.fx-side{background:var(--citui-white);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);overflow:hidden;min-width:0}
.fx-side h3{margin:0;padding:8px 12px;font-size:.9rem;display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--citui-line)}
.fx-side.old h3{background:color-mix(in srgb,var(--citui-bad) 7%,var(--citui-white))}
.fx-side.new h3{background:color-mix(in srgb,var(--citui-ok-ink) 7%,var(--citui-white))}
.fx-side h3 small{font-weight:500;color:var(--citui-muted);font-size:.78rem}
.fx-side .aq-tabs{padding:8px 12px 0;margin:0}
.fx-view{background:var(--citui-surface-2);padding:8px;display:flex;justify-content:center}
.fx-frame{display:block;width:100%;height:min(78vh,820px);border:0;background:var(--citui-white);border-radius:4px}
.fx-sw{display:none;gap:6px;align-items:center;margin:0 0 8px;flex-wrap:wrap}
.fx-sw .lbl,.fx-side .lbl{font-size:.7rem;letter-spacing:.06em;text-transform:uppercase;color:var(--citui-muted);font-weight:700}
.fx-sw button{font:inherit;font-size:.82rem;border:1px solid var(--citui-line-strong);background:var(--citui-white);color:var(--citui-ink);border-radius:var(--citui-radius-pill);padding:5px 12px;cursor:pointer}
.fx-sw button.on{background:var(--citui-ink);color:var(--citui-white);border-color:var(--citui-ink)}
.fx-why{margin-top:8px;font-size:.84rem;line-height:1.45;padding:8px 10px;border-radius:var(--citui-radius-sm);background:color-mix(in srgb,var(--citui-bad) 8%,var(--citui-white));border:1px solid color-mix(in srgb,var(--citui-bad) 25%,var(--citui-white))}
.fx-warn{margin-top:8px;font-size:.84rem;line-height:1.45;padding:8px 10px;border-radius:var(--citui-radius-sm);background:color-mix(in srgb,var(--citui-warn) 14%,var(--citui-white));border:1px solid color-mix(in srgb,var(--citui-warn) 45%,var(--citui-white));color:var(--citui-warn-ink)}
.fx-done{font-size:.86rem;font-weight:600;padding:8px 12px;border-radius:var(--citui-radius-sm)}
.fx-done.go{background:var(--citui-ok-soft);color:var(--citui-ok-ink)}
.fx-done.no{background:var(--citui-surface-2);color:var(--citui-muted)}
.aq-pill.wait{color:var(--citui-warn-ink);border-color:color-mix(in srgb,var(--citui-warn) 50%,var(--citui-white));background:color-mix(in srgb,var(--citui-warn) 14%,var(--citui-white))}
.aq-pill.go{color:var(--citui-ok-ink);border-color:color-mix(in srgb,var(--citui-ok-ink) 35%,var(--citui-white));background:var(--citui-ok-soft)}
.aq-pill.no{color:var(--citui-muted)}
.fx-list a{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.fx-list a small{display:block}
.fx-letter{margin-top:12px;background:var(--citui-white);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm)}
.fx-letter h3{margin:0;padding:8px 12px;font-size:.9rem;border-bottom:1px solid var(--citui-line)}
.fx-env{font-size:.82rem;color:var(--citui-muted);padding:8px 14px;border-bottom:1px solid var(--citui-line);line-height:1.6}
.fx-env b{color:var(--citui-ink)}
.fx-body{padding:14px 16px;font-size:.92rem;line-height:1.6;white-space:pre-line;max-width:640px;word-break:break-word}
.fx-checks{font-size:.8rem;color:var(--citui-muted);padding:8px 14px;border-top:1px solid var(--citui-line);line-height:1.5}
@container (max-width:760px){
  .fx-cmp{grid-template-columns:1fr}
  .fx-sw{display:flex}
  .fx-cmp .fx-side{display:none}
  .fx-cmp .fx-side.show{display:block}
  .fx-frame{height:70vh}
  .aq-act .aq-btn{flex:1}
  .fx-list a small{display:none}
}
</style>`;

const FIX_SCRIPT = `<script>
(function(){
  document.querySelectorAll('.fx-side .aq-tabs button[data-id]').forEach(function(b){
    b.addEventListener('click',function(){
      var side=b.closest('.fx-side');
      side.querySelectorAll('.aq-tabs button').forEach(function(x){x.classList.remove('on');});
      b.classList.add('on');
      side.querySelector('iframe').src='/mock/'+b.getAttribute('data-id');
    });
  });
  document.querySelectorAll('.fx-sw button').forEach(function(b){
    b.addEventListener('click',function(){
      document.querySelectorAll('.fx-sw button').forEach(function(x){x.classList.toggle('on',x===b);});
      document.querySelectorAll('.fx-cmp .fx-side').forEach(function(s){s.classList.toggle('show',s.classList.contains(b.getAttribute('data-ps')));});
    });
  });
})();
</script>`;

const FIX_TEMPLATE_NAMES: Record<string, string> = { parallax: "Parallax", "gate-opening": "Kapunyitás", "wordmark-grow": "Névből növő" };

function fixDay(d: Date | null): string {
  return d ? new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "2-digit", day: "2-digit" }).format(d).replace(/\.\s*$/, "") : "—";
}

function fixStatePill(f: FixLetterView, lang: string): string {
  switch (f.status) {
    case "ready":
      return `<span class="aq-pill wait">${esc(T(lang, "Döntésre vár"))}</span>`;
    case "approved":
      return `<span class="aq-pill go">${esc(T(lang, "Mehet — kiküldésre vár"))}</span>`;
    case "sent":
      return `<span class="aq-pill go">${esc(T(lang, "Kiment"))}</span>`;
    case "rejected":
      return `<span class="aq-pill no">${esc(T(lang, "Nem megy ki"))}</span>`;
    case "skipped":
      return `<span class="aq-pill no">${esc(T(lang, "Küldéskor kimaradt"))}</span>`;
    case "held":
      return `<span class="aq-pill wait">${esc(T(lang, "Elakadt — a gép újrapróbálja"))}</span>`;
    default:
      return `<span class="aq-pill no">${esc(T(lang, "Készül"))}</span>`;
  }
}

function fixFault(f: FixLetterView, lang: string): string {
  return f.fault === "mozdony" ? T(lang, "mozdony") : f.fault === "űrfelvétel" ? T(lang, "űrfelvétel") : T(lang, "vasútállomás");
}

export function fixLetterPage(
  items: readonly FixLetterView[],
  selected: string | null,
  flash: string,
  ctx: {
    readonly cfg: MessengerConfig;
    readonly waiting: number;
    readonly notSeen: number;
    readonly counts: FixLetterCounts;
    readonly letter: { readonly subject: string; readonly body: string; readonly from: string; readonly to: string } | null;
    readonly reviewed: boolean;
    readonly queued?: number;
    readonly nonopener?: NonOpenerReplanCounts;
  },
): string {
  const lang = consoleLang();
  const cur = items.find((i) => i.id === selected) ?? items.find((i) => i.status === "ready") ?? items[0] ?? null;
  const top = pageTop("fix", ctx.waiting, ctx.notSeen, ctx.cfg, lang, ctx.counts, -1, ctx.queued ?? -1, ctx.nonopener);
  const flashHtml = flash ? `<p class="aq-meta">${esc(flash)}</p>` : "";
  const row = (f: FixLetterView): string =>
    `<a href="/jovahagyas?tab=javito&amp;id=${esc(f.id)}"${cur && cur.id === f.id ? ' class="on"' : ""}><span><b>${esc(f.name)}</b>` +
    `<small>${esc(f.city)} · ${esc(T(lang, "kiment {d}", { d: fixDay(f.sentAt) }))} · ${esc(T(lang, "megnézte: {n}×", { n: f.views }))}</small>` +
    `<small>${esc(T(lang, "hiba: {what}", { what: fixFault(f, lang) }))}</small></span>${fixStatePill(f, lang)}</a>`;
  const left =
    `<nav class="aq-list fx-list"><div class="aq-cnt">${esc(T(lang, "Javító levél: {n} lead · döntésre vár: {r}", { n: items.length, r: ctx.counts.ready }))}</div>${items.map(row).join("")}</nav>`;
  if (!cur) {
    return layout(T(lang, "Jóváhagyás"), `${CSS}${FIX_CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}<div class="aq-main"><div class="aq-empty">${esc(T(lang, "Nincs javító levél."))}</div></div></div></div>`, { active: "/jovahagyas" });
  }
  const form = (go: boolean) =>
    `<form method="post" action="/jovahagyas/javito/${esc(cur.id)}"><input type="hidden" name="d" value="${go ? "mehet" : "nem"}"><button class="aq-btn ${go ? "aq-yes" : "aq-no"}">${esc(go ? T(lang, "Mehet") : T(lang, "Nem mehet ki"))}</button></form>`;
  const act =
    cur.status === "ready"
      ? `<div class="aq-act">${form(true)}${form(false)}</div>`
      : cur.status === "approved"
        ? `<div class="aq-act"><span class="fx-done go">${esc(T(lang, "Mehet — a levél a következő kiküldési ablakban megy ki (hétköznap 8–17), a küldéskori ellenőrzésekkel."))}</span></div>`
        : cur.status === "sent"
          ? `<div class="aq-act"><span class="fx-done go">${esc(T(lang, "Kiment."))}</span></div>`
          : cur.status === "rejected"
            ? `<div class="aq-act"><span class="fx-done no">${esc(T(lang, "Lezárva — ez a lead nem kap javító levelet."))}</span></div>`
            : `<div class="aq-act"><span class="fx-done no">${esc(cur.status === "skipped" ? T(lang, "Küldéskor kimaradt.") : cur.status === "held" ? T(lang, "Elakadt: a két új terv nem készült el. Az ok alatta áll; a gép naponta magától újrapróbálja (új szöveg érkezésekor azonnal) — teendőd nincs.") : T(lang, "A két új terv még készül."))}</span></div>`;
  const noteLine = cur.note && cur.status !== "ready" && cur.status !== "rejected" ? `<div class="aq-meta">${esc(cur.note)}</div>` : "";
  const review = cur.newPlans.length && !ctx.reviewed && (cur.status === "ready" || cur.status === "approved")
    ? `<div class="fx-warn">${esc(T(lang, "Az új terv szövegét Vera még nem ellenőrizte: „Mehet” után is csak Vera ítélete után megy ki."))}</div>`
    : "";
  const head =
    `<div class="aq-head"><h2>${esc(cur.name)}${cur.city ? ` <span class="aq-city">· ${esc(cur.city)}</span>` : ""}` +
    ` <small class="aq-sub"><a href="/lead/${esc(cur.leadId)}" target="_blank" rel="noopener">${esc(T(lang, "lead lapja"))}</a></small></h2>` +
    `<div class="aq-badges aq-badges--data">${cur.email ? `<span class="aq-pill aq-data">${ic("mail", 12)}${esc(cur.email)}</span>` : ""}` +
    `<span class="aq-pill">${esc(T(lang, "kiment {d}", { d: fixDay(cur.sentAt) }))}</span>` +
    `<span class="aq-pill">${esc(T(lang, "megnézte {n}× · először {d}", { n: cur.views, d: fixDay(cur.firstView) }))}</span></div>` +
    `<div class="fx-why"><b>${esc(T(lang, "Ami rossz volt:"))}</b> ${esc(T(lang, "a nyitókép {what} volt — a régi településkép-választó hibája. Az új tervek a válogatott településképtárból készültek.", { what: fixFault(cur, lang) }))}</div>` +
    review +
    act +
    noteLine +
    `</div>`;
  const tabs = (plans: FixLetterView["oldPlans"], label: string) =>
    `<div class="aq-tabs"><span class="lbl">${esc(label)}</span>${plans
      .map((p, i) => `<button type="button" data-id="${esc(p.id)}"${i === 0 ? ' class="on"' : ""}>${esc(T(lang, "{n}. terv", { n: i + 1 }))} · ${esc(FIX_TEMPLATE_NAMES[p.template ?? ""] ?? p.template ?? "")}</button>`)
      .join("")}</div>`;
  const side = (kind: "old" | "new") => {
    const plans = kind === "old" ? cur.oldPlans : cur.newPlans;
    const h =
      kind === "old"
        ? `<h3>${esc(T(lang, "Régi — kiküldve {d}", { d: fixDay(cur.sentAt) }))} <small>(${esc(T(lang, "{n} terv · hibás nyitókép: {what}", { n: plans.length, what: fixFault(cur, lang) }))})</small></h3>`
        : `<h3>${esc(T(lang, "Új — javított"))} <small>(${esc(T(lang, "{n} terv · mai generátor, a render-kapun átment", { n: plans.length }))})</small></h3>`;
    const first = plans[0];
    return (
      `<div class="fx-side ${kind}${kind === "new" ? " show" : ""}">${h}` +
      (first
        ? `${tabs(plans, kind === "old" ? T(lang, "A kiküldött levélben") : T(lang, "Az új levélben"))}<div class="fx-view"><iframe class="fx-frame" title="${esc(cur.name)}" src="/mock/${esc(first.id)}"></iframe></div>`
        : `<div class="aq-empty">${esc(T(lang, "A két új terv még készül."))}</div>`) +
      `</div>`
    );
  };
  const sw =
    `<div class="fx-sw"><span class="lbl">${esc(T(lang, "Mutasd"))}</span><button type="button" data-ps="old">${esc(T(lang, "Régi"))}</button>` +
    `<button type="button" data-ps="new" class="on">${esc(T(lang, "Új"))}</button></div>`;
  const letter = ctx.letter
    ? `<div class="fx-letter"><h3>${esc(T(lang, "A levél, ahogy kimegy"))}</h3>` +
      `<div class="fx-env"><b>${esc(T(lang, "Feladó:"))}</b> ${esc(ctx.letter.from)} · <b>${esc(T(lang, "Címzett:"))}</b> ${esc(ctx.letter.to)}<br><b>${esc(T(lang, "Tárgy:"))}</b> ${esc(ctx.letter.subject)}</div>` +
      `<div class="fx-body">${esc(ctx.letter.body)}</div>` +
      `<div class="fx-checks">${esc(T(lang, "A link a két új tervet nyitja; a régi link marad, ahogy volt. Küldéskor újra ellenőrizzük: leiratkozott-e (címre is), válaszolt-e bármit, ügyfél vagy próbázó-e, kapott-e már javító levelet; és csak hétköznap 8–17 megy ki."))}</div></div>`
    : "";
  const right = `<div class="aq-main">${head}${sw}<div class="fx-cmp">${side("old")}${side("new")}</div>${letter}</div>`;
  return layout(T(lang, "Jóváhagyás"), `${CSS}${FIX_CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}${right}</div></div>${FIX_SCRIPT}`, {
    active: "/jovahagyas",
  });
}

// ── „Nem-nyitó” tab (nonOpenerReplan.ts): the re-planned non-openers, old and new side by side, Mehet / Nem ──
// The correction letter's pattern (fixLetterPage): the same CSS and switch script.

/** Why the old plan may not go, in the owner's words (the row's reason is the plan gate's operator text). Pure. */
export function nonOpenerReplanWhy(reason: string, lang: string): string {
  if (/régi típusú|kivezetett|retired/i.test(reason)) return T(lang, "A régi terv kivezetett sablonú; a nem-nyitó levél csak a te jóváhagyásod után megy.");
  if (/tulaj|owner/i.test(reason)) return T(lang, "A régi tervet nem te hagytad jóvá; a nem-nyitó levél csak a te jóváhagyásod után megy.");
  return T(lang, "A régi tervet a gépi ellenőrzés tartja; a nem-nyitó levél csak a te jóváhagyásod után megy.");
}

function nonOpenerStatePill(f: NonOpenerReplanView, lang: string): string {
  if (f.letterSentAt) return `<span class="aq-pill go">${esc(T(lang, "Kiment"))}</span>`;
  switch (f.status) {
    case "ready":
      return `<span class="aq-pill wait">${esc(T(lang, "Döntésre vár"))}</span>`;
    case "approved":
      return `<span class="aq-pill go">${esc(T(lang, "Mehet — kiküldésre vár"))}</span>`;
    case "rejected":
      return `<span class="aq-pill no">${esc(T(lang, "Nem megy ki"))}</span>`;
    case "held":
      return `<span class="aq-pill wait">${esc(T(lang, "Elakadt — a gép újrapróbálja"))}</span>`;
    default:
      return `<span class="aq-pill no">${esc(T(lang, "Készül"))}</span>`;
  }
}

export function nonOpenerReplanPage(
  items: readonly NonOpenerReplanView[],
  selected: string | null,
  flash: string,
  ctx: {
    readonly cfg: MessengerConfig;
    readonly waiting: number;
    readonly notSeen: number;
    readonly fix: FixLetterCounts;
    readonly counts: NonOpenerReplanCounts;
    readonly queued?: number;
  },
): string {
  const lang = consoleLang();
  const cur = items.find((i) => i.id === selected) ?? items.find((i) => i.status === "ready") ?? items[0] ?? null;
  const top = pageTop("nonopener", ctx.waiting, ctx.notSeen, ctx.cfg, lang, ctx.fix, -1, ctx.queued ?? -1, ctx.counts);
  const flashHtml = flash ? `<p class="aq-meta">${esc(flash)}</p>` : "";
  const row = (f: NonOpenerReplanView): string =>
    `<a href="/jovahagyas?tab=nemnyito&amp;id=${esc(f.id)}"${cur && cur.id === f.id ? ' class="on"' : ""}><span><b>${esc(f.name)}</b>` +
    `<small>${esc(f.city)} · ${esc(T(lang, "hideg levél {d}", { d: fixDay(f.sentAt) }))}</small></span>${nonOpenerStatePill(f, lang)}</a>`;
  const left =
    `<nav class="aq-list fx-list"><div class="aq-cnt">${esc(T(lang, "Nem-nyitó: {n} lead · döntésre vár: {r}", { n: items.length, r: ctx.counts.ready }))}</div>${items.map(row).join("")}</nav>`;
  if (!cur) {
    return layout(T(lang, "Jóváhagyás"), `${CSS}${FIX_CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}<div class="aq-main"><div class="aq-empty">${esc(T(lang, "Nincs újratervezett nem-nyitó lead."))}</div></div></div></div>`, { active: "/jovahagyas" });
  }
  const form = (d: "mehet" | "regi" | "nem", label: string, cls: string) =>
    `<form method="post" action="/jovahagyas/nemnyito/${esc(cur.id)}"><input type="hidden" name="d" value="${d}"><button class="aq-btn ${cls}">${esc(label)}</button></form>`;
  // owner 2026-12-10: the old plan may go as it is when only his yes held it (not a retired template)
  const oldMayGo = heldOnlyForOwnerYes(cur.reason) && cur.oldPlans.length > 0;
  const hasNew = cur.newPlans.length > 0;
  const act = cur.letterSentAt
    ? `<div class="aq-act"><span class="fx-done go">${esc(T(lang, "Kiment."))}</span></div>`
    : cur.status === "ready"
      ? `<div class="aq-act">${hasNew ? form("mehet", T(lang, "Az új mehet"), "aq-yes") : ""}${oldMayGo ? form("regi", T(lang, "A régi mehet"), hasNew ? "aq-no" : "aq-yes") : ""}${form("nem", T(lang, "Nem"), "aq-no")}</div>`
      : cur.status === "approved"
        ? `<div class="aq-act"><span class="fx-done go">${esc(T(lang, "A nem-nyitó levél a következő kiküldési ablakban megy ki (országonkénti napi kerettel), a küldéskori ellenőrzésekkel."))}</span></div>`
        : cur.status === "rejected"
          ? `<div class="aq-act"><span class="fx-done no">${esc(T(lang, "Lezárva — ez a lead nem kap nem-nyitó levelet."))}</span></div>`
          : `<div class="aq-act"><span class="fx-done no">${esc(cur.status === "held" ? T(lang, "Elakadt: a két új terv nem készült el. Az ok alatta áll; a gép naponta magától újrapróbálja (új szöveg érkezésekor azonnal) — teendőd nincs.") : T(lang, "A két új terv még készül."))}</span></div>`;
  const noteLine = cur.note && cur.status === "held" ? `<div class="aq-meta">${esc(cur.note)}</div>` : "";
  const head =
    `<div class="aq-head"><h2>${esc(cur.name)}${cur.city ? ` <span class="aq-city">· ${esc(cur.city)}</span>` : ""}` +
    ` <small class="aq-sub"><a href="/lead/${esc(cur.leadId)}" target="_blank" rel="noopener">${esc(T(lang, "lead lapja"))}</a></small></h2>` +
    `<div class="aq-badges aq-badges--data">${cur.email ? `<span class="aq-pill aq-data">${ic("mail", 12)}${esc(cur.email)}</span>` : ""}` +
    `<span class="aq-pill">${esc(T(lang, "hideg levél {d}", { d: fixDay(cur.sentAt) }))}</span>` +
    `<span class="aq-pill">${esc(T(lang, "nem nyitotta meg"))}</span></div>` +
    `<div class="fx-why"><b>${esc(T(lang, "Miért:"))}</b> ${esc(nonOpenerReplanWhy(cur.reason, lang))}</div>` +
    noteLine +
    `</div>`;
  const tabs = (plans: NonOpenerReplanView["oldPlans"], label: string) =>
    `<div class="aq-tabs"><span class="lbl">${esc(label)}</span>${plans
      .map((p, i) => `<button type="button" data-id="${esc(p.id)}"${i === 0 ? ' class="on"' : ""}>${esc(T(lang, "{n}. terv", { n: i + 1 }))} · ${esc(FIX_TEMPLATE_NAMES[p.template ?? ""] ?? p.template ?? "")}</button>`)
      .join("")}</div>`;
  const side = (kind: "old" | "new") => {
    const plans = kind === "old" ? cur.oldPlans : cur.newPlans;
    const h =
      kind === "old"
        ? `<h3>${esc(T(lang, "Régi — a hideg levélben"))} <small>(${esc(T(lang, "{n} terv", { n: plans.length }))})</small></h3>`
        : `<h3>${esc(T(lang, "Új"))} <small>(${esc(T(lang, "{n} terv · mai generátor, a render-kapun átment", { n: plans.length }))})</small></h3>`;
    const first = plans[0];
    return (
      `<div class="fx-side ${kind}${(kind === "new") === hasNew ? " show" : ""}">${h}` +
      (first
        ? `${tabs(plans, kind === "old" ? T(lang, "A hideg levélben") : T(lang, "A nem-nyitó levélben"))}<div class="fx-view"><iframe class="fx-frame" title="${esc(cur.name)}" src="/mock/${esc(first.id)}"></iframe></div>`
        : `<div class="aq-empty">${esc(cur.status === "ready" ? T(lang, "Új terv nem készült: a régi terv a mai ellenőrzésen átment, csak a jóváhagyásod hiányzik.") : T(lang, "A két új terv még készül."))}</div>`) +
      `</div>`
    );
  };
  const sw =
    `<div class="fx-sw"><span class="lbl">${esc(T(lang, "Mutasd"))}</span><button type="button" data-ps="old"${hasNew ? "" : ' class="on"'}>${esc(T(lang, "Régi"))}</button>` +
    `<button type="button" data-ps="new"${hasNew ? ' class="on"' : ""}>${esc(T(lang, "Új"))}</button></div>`;
  const right = `<div class="aq-main">${head}${sw}<div class="fx-cmp">${side("old")}${side("new")}</div>${act}</div>`;
  return layout(T(lang, "Jóváhagyás"), `${CSS}${FIX_CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}${right}</div></div>${FIX_SCRIPT}`, {
    active: "/jovahagyas",
  });
}

// ── „Kiküldési sor” tab (owner 2026-12-02): approved, not yet sent — each row can be withdrawn ──

export type QueuedDispatch = {
  readonly leadId: string;
  readonly name: string;
  readonly city: string;
  /** ISO-2 from the lead's own field or its scrape area; "" = unknown. */
  readonly country: string;
  readonly email: string;
  readonly artifactId: string;
  readonly queuedAt: Date;
  /** The row's note: who approved it (or why it was put back on the queue). */
  readonly note: string;
  /** A lost letter put back for one resend (RESEND_NOTE_PREFIX). */
  readonly resend: boolean;
};

/** Every row the dispatcher has not taken yet (status queued); a row being sent is `sending` and is not listed. */
export async function listDispatchQueue(): Promise<QueuedDispatch[]> {
  const rows = await sql<{
    lead_id: string;
    name: string;
    city: string | null;
    country: string | null;
    area_country: string | null;
    email: string | null;
    artifact_id: string;
    queued_at: Date;
    note: string | null;
  }>`
    select d.lead_id, l.name, l.raw->>'city' as city, l.raw->>'country' as country,
           (select sd.country from scrape_run sr join scraper_definition sd on sd.id = sr.scraper_definition_id
             where sr.id = l.scrape_run_id) as area_country,
           l.raw->>'email' as email, d.artifact_id, d.queued_at, d.note
      from outreach_dispatch d
      join lead l on l.id = d.lead_id
     where d.status = 'queued'
     order by (coalesce(d.note, '') not like ${`${RESEND_NOTE_PREFIX}%`}), d.queued_at, d.id
  `.execute(db);
  return rows.rows.map((r) => ({
    leadId: r.lead_id,
    name: r.name,
    city: r.city ?? "",
    country: countryOf({ country: r.country }, r.area_country) ?? "",
    email: r.email ?? "",
    artifactId: r.artifact_id,
    queuedAt: new Date(r.queued_at),
    note: r.note ?? "",
    resend: (r.note ?? "").startsWith(RESEND_NOTE_PREFIX),
  }));
}

/** The tab's count. */
export async function dispatchQueueCount(): Promise<number> {
  const r = await db
    .selectFrom("outreach_dispatch")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("status", "=", "queued")
    .executeTakeFirst();
  return Number(r?.n ?? 0);
}

export function dispatchQueuePage(
  items: readonly QueuedDispatch[],
  selected: string | null,
  flash: string,
  ctx: { readonly cfg: MessengerConfig; readonly waiting: number; readonly notSeen: number; readonly fix: FixLetterCounts; readonly nonopener?: NonOpenerReplanCounts },
): string {
  const lang = consoleLang();
  const cur = items.find((i) => i.leadId === selected) ?? items[0] ?? null;
  const top = pageTop("queue", ctx.waiting, ctx.notSeen, ctx.cfg, lang, ctx.fix, -1, items.length, ctx.nonopener);
  const flashHtml = flash ? `<p class="aq-meta">${esc(flash)}</p>` : "";
  const countries = [...new Set(items.map((i) => i.country))].sort();
  const multi = countries.length > 1;
  const where = (i: QueuedDispatch): string => (multi ? `${i.country || "?"} · ${i.city}` : i.city);
  const row = (i: QueuedDispatch): string =>
    `<a href="/jovahagyas?tab=sor&amp;lead=${esc(i.leadId)}"${cur && cur.leadId === i.leadId ? ' class="on"' : ""}><span><b>${esc(i.name)}</b>` +
    `<small>${esc(where(i))}</small><small>${esc(T(lang, "sorba került: {d}", { d: shortTime(i.queuedAt) }))}</small></span>` +
    (i.resend ? `<span class="aq-pill wait">${esc(T(lang, "újraküldés"))}</span>` : "") +
    `</a>`;
  const left =
    `<nav class="aq-list fx-list"><div class="aq-cnt">${esc(T(lang, "Kiküldési sor"))}: ${items.length}${
      multi ? ` <small class="aq-ccn">${countries.map((c) => `${esc(c || "?")} ${items.filter((i) => i.country === c).length}`).join(" · ")}</small>` : ""
    }</div>${items.map(row).join("")}</nav>`;
  if (!cur) {
    return layout(T(lang, "Jóváhagyás"), `${CSS}${FIX_CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}<div class="aq-main"><div class="aq-empty">${esc(T(lang, "A kiküldési sor üres: minden jóváhagyott megkeresés kiment."))}</div></div></div></div>`, { active: "/jovahagyas" });
  }
  const head =
    `<div class="aq-head"><h2>${esc(cur.name)}${cur.city ? ` <span class="aq-city">· ${esc(cur.city)}</span>` : ""}` +
    ` <small class="aq-sub"><a href="/lead/${esc(cur.leadId)}" target="_blank" rel="noopener">${esc(T(lang, "lead lapja"))}</a></small></h2>` +
    `<div class="aq-badges aq-badges--data">${cur.email ? `<span class="aq-pill aq-data">${ic("mail", 12)}${esc(cur.email)}</span>` : ""}` +
    `<span class="aq-pill">${esc(T(lang, "sorba került: {d}", { d: shortTime(cur.queuedAt) }))}</span>` +
    (cur.resend ? `<span class="aq-pill wait">${esc(T(lang, "újraküldés"))}</span>` : "") +
    `</div>` +
    `<div class="aq-act"><form method="post" action="/jovahagyas/sor/${esc(cur.leadId)}" onsubmit="return confirm(this.dataset.q)" data-q="${esc(T(lang, "Visszavonod? {name} nem kap megkeresést.", { name: cur.name }))}">` +
    `<button class="aq-btn aq-no">${esc(T(lang, "Visszavonás"))}</button></form>` +
    `<span class="aq-meta">${esc(T(lang, "Visszavonás után nem megy ki; a lead lapján később újra sorba tehető."))}</span></div>` +
    (cur.note ? `<div class="aq-meta">${esc(cur.note)}</div>` : "") +
    `</div>`;
  const right = `<div class="aq-main">${head}<div class="fx-side new show"><div class="fx-view"><iframe class="fx-frame" title="${esc(cur.name)}" src="/mock/${esc(cur.artifactId)}"></iframe></div></div></div>`;
  return layout(T(lang, "Jóváhagyás"), `${CSS}${FIX_CSS}<div class="aq-page">${top}${flashHtml}<div class="aq">${left}${right}</div></div>`, {
    active: "/jovahagyas",
  });
}
