// Futószalag mérőlap (ADR-0547) — per station of the production line: waiting (queue), arrived
// today, moved on today, sent back today (by reason), stuck (> 24 h without a move), and the
// station's daily target. Station 6 is the REAL listPendingApprovals() per country (not a copied
// SQL); station 7 is today's send per country against its daily cap (dispatchStatus()).
//
// READ ONLY: the whole DB session runs with default_transaction_read_only=on (PGOPTIONS, set
// before the pool is created) — the first query proves it and the script aborts otherwise. Safe
// against production (owner rule: prod read = free, prod write = never without a ruling).
//
// Run (prod — the owner's page reads the mock files' mtimes, so it must run on the box):
//   ssh citoprod 'cd /opt/citoviso/app && sudo -u citoviso npx tsx scripts/futoszalag.mts'
// Before this script is deployed, the same file through stdin (nothing is written on the box):
//   npx esbuild scripts/futoszalag.mts --format=esm --log-level=warning | sed 's#"\.\./src/#"./src/#g' \
//     | ssh citoprod 'cd /opt/citoviso/app && sudo -u citoviso node --import tsx --input-type=module -'
//   (tsx does not transpile TypeScript read from stdin; the box's own tsx loader resolves ./src/*.js → .ts)
// Flags: --json (machine-readable only) · --stuck-list (the stuck items' lead ids + reasons in the JSON)
//        --helyi (the DEV half only, no DB: cron-run log freshness, contact source health, crontab
//        drift — run it on the dev machine; the prod run carries the DB half of the coverage)
//
// COVERAGE (futószalag doctrine, ops/lanc/DOKTRINA.md): after the stations, every
// source × country × area and every scheduled run of src/pipeline/registry.ts — red when it never
// ran, is older than its limit, or is a known gap (live: false). Both halves in one go (dev):
//   bash ops/lanc/meres.sh   (before the deploy the prod half is piped by ops/lanc/prod-bundle.mjs)
//
// Proxies (there is no updated_at on outreach_dispatch or lead): a row's „since” is its
// queued_at (rewritten when the chain re-queues it) or last_attempt_at, whichever is later; the
// per-station JSON stamps (contactEvidence.at, contactEvidenceTried.at, material.galleryAt,
// inputs.renderGate.at, inputs.ownerApproval.at, fix_mark.created_at) are used where they exist.

export {}; // module (top-level await, also when piped through stdin)

process.env.PGOPTIONS = `${process.env.PGOPTIONS ?? ""} -c default_transaction_read_only=on`.trim();

const COV = await import("../src/pipeline/coverage.js");
if (process.argv.includes("--helyi")) {
  // DEV half only — no DB connection is opened at all.
  const local = COV.measureLocal();
  const cells = COV.evaluate(COV.expectedCells(), null, local.cells).filter((c) => COV.kindOf(c.source) === "forras");
  const runs = COV.evaluateRuns(local, null).filter((r) => r.where === "dev-cron" || r.where === "dev-service" || r.where === "manual");
  printCoverage({ cells, runs, crontab: local.crontab }, process.argv.includes("--json"));
  process.exit(0);
}

const { sql } = await import("kysely");
const { db } = await import("../src/db/client.js");
const { LEAD_COUNTRY_SQL } = await import("../src/db/leadCountrySql.js");
const Q = await import("../src/outreach/mockQaReview.js");
const { GALLERY_SETTLED_SQL, GALLERY_READ_SQL, GALLERY_NOT_APPLICABLE_SQL, GALLERY_LATE_SQL } = await import("../src/outreach/galleryGate.js");
const { DISPATCH_PHOTOS_OK_SQL, MOCK_CURRENT_GENERATOR_SQL } = await import("../src/outreach/mockPhotoGate.js");
const { HERO_HOLD_PREFIX, ROOMS_HOLD_PREFIX } = await import("../src/generator/mockRefresh.js");
const { FIX_MARK_HOLD_NOTE } = await import("../src/outreach/fixMark.js");
const { UNDELIVERED_NOTE_PREFIX } = await import("../src/outreach/delivered.js");
const { dispatchStatus } = await import("../src/outreach/autoDispatch.js");
const { listPendingApprovals } = await import("../src/console/approvalQueue.js");
const { countryConfigSync } = await import("../src/country.js");

const ARGS = new Set(process.argv.slice(2));
const JSON_ONLY = ARGS.has("--json");
const STUCK_LIST = ARGS.has("--stuck-list");
/** The common goal (ADR-0547 rule 1): ≥150 approvable plans on the owner's page every morning. */
const DAY_TARGET = 150;
const STUCK_MS = 24 * 3600_000;
const HOUSE_TZ = "Europe/Budapest";

const ro = await sql<{ transaction_read_only: string }>`show transaction_read_only`.execute(db);
if (ro.rows[0]?.transaction_read_only !== "on") {
  console.error("futoszalag: a DB-kapcsolat nem csak-olvasó — leállok, semmit nem kérdeztem le.");
  await db.destroy();
  process.exit(3);
}

const dayStart = (
  await sql<{ t: Date }>`select (date_trunc('day', now() at time zone ${HOUSE_TZ}) at time zone ${HOUSE_TZ}) as t`.execute(db)
).rows[0]!.t;
const now = Date.now();
const isToday = (d: Date | string | null | undefined): boolean => !!d && new Date(d).getTime() >= dayStart.getTime();
const isStuck = (d: Date | string | null | undefined): boolean => !!d && now - new Date(d).getTime() > STUCK_MS;

type Station = {
  readonly no: string;
  readonly name: string;
  readonly owner: string;
  /** Waiting at this station now. */
  waiting: number;
  arrivedToday: number;
  movedOnToday: number;
  sentBackToday: number;
  sentBackReasons: Record<string, number>;
  stuck: number;
  stuckReasons: Record<string, number>;
  readonly target: number;
  /** What the target is measured on: the station's output today, or the queue it must keep full. */
  readonly targetOn: "movedOnToday" | "waiting";
  byCountry?: Record<string, { waiting: number; movedOnToday: number; target: number }>;
  extra?: Record<string, number | string>;
  stuckItems?: { leadId: string; reason: string; since: string }[];
  /** Waiting rows no effort drains — every source already tried (a new source does): shown on their own line, never
   *  counted in `stuck` (the stall guard alerts on a rising stuck count). */
  exhausted?: Record<string, number>;
  /** Rows moved on with a reason that is not this station's work (12-13: the send gate's hold on a chain row) — own line, not stuck. */
  parked?: Record<string, number>;
};

const station = (no: string, name: string, owner: string, target: number, targetOn: Station["targetOn"] = "movedOnToday"): Station => ({
  no, name, owner, waiting: 0, arrivedToday: 0, movedOnToday: 0, sentBackToday: 0, sentBackReasons: {}, stuck: 0, stuckReasons: {}, target, targetOn,
});
const bump = (m: Record<string, number>, k: string, n = 1): void => {
  m[k] = (m[k] ?? 0) + n;
};
/** A note's reason, short: the part before the first „ — ” / „ · ” (the operator suffix and the details go). */
const reasonOf = (note: string | null): string => {
  const n = (note ?? "").replace(/\s+/g, " ").trim();
  if (!n) return "(nincs ok)";
  const exhausted = n.startsWith(Q.GATE_EXHAUSTED_PREFIX);
  const body = exhausted ? n.slice(Q.GATE_EXHAUSTED_PREFIX.length).trim() : n;
  // the detail after a colon / in brackets (counts, quoted text) splits one rule into many buckets — dropped
  const cut = body.split(/ — | · /)[0]!.replace(/\s*\(.*$/, "").replace(/:\s*[„"\d].*$/, "").trim();
  return (exhausted ? "kimerült: " : "") + (cut.length > 60 ? cut.slice(0, 57) + "…" : cut);
};
const stuckAt = (s: Station, leadId: string, reason: string, since: Date | string | null): void => {
  s.stuck++;
  bump(s.stuckReasons, reason);
  if (STUCK_LIST) (s.stuckItems ??= []).push({ leadId, reason, since: since ? new Date(since).toISOString() : "" });
};

const S1 = station("1", "Felderítés", "citfbdcee94", DAY_TARGET);
const S2 = station("2", "Kontakt", "cit97b73b2b", DAY_TARGET);
const S3 = station("3", "Képek", "citfbdcee94", DAY_TARGET);
const S4 = station("4", "Terv", "cit617c72bb + citfbdcee94", DAY_TARGET);
const S5 = station("5", "Gépi kapu", "citfbdcee94", DAY_TARGET);
const S6 = station("6", "Tulaj (lap)", "a tulaj", DAY_TARGET, "waiting");
const S7 = station("7", "Kiküldés", "automata · cit2fe66e73", 0);
const SFIX = station("↺", "Javítás", "citfbdcee94", 0);

// ── 1 Felderítés: new leads (house day) and the discovery runs ─────────────────────────────────
{
  const r = (
    await sql<{ today: string; lodging_today: string; stale_runs: string; running: string }>`
      select (select count(*) from lead where created_at >= ${dayStart}) as today,
             (select count(*) from lead where created_at >= ${dayStart} and qualification in ('no_site','outdated')) as lodging_today,
             (select count(*) from scrape_run where status = 'running' and coalesce(heartbeat_at, started_at, created_at) < now() - interval '24 hours') as stale_runs,
             (select count(*) from scrape_run where status = 'running') as running`.execute(db)
  ).rows[0]!;
  S1.arrivedToday = Number(r.today);
  // the line's input is a lodging WITHOUT a modern site (no_site / outdated) — the others never enter it
  S1.movedOnToday = Number(r.lodging_today);
  S1.sentBackToday = 0;
  S1.waiting = Number(r.running);
  if (Number(r.stale_runs)) {
    S1.stuck = Number(r.stale_runs);
    S1.stuckReasons["futás 24 órája szívverés nélkül"] = Number(r.stale_runs);
  }
  S1.extra = { "ma modern / ismeretlen honlap (nem lép tovább)": S1.arrivedToday - S1.movedOnToday, "futó felderítés": S1.waiting };
}

// ── the chain rows (outreach_dispatch), one read, classified in code ───────────────────────────
type Row = {
  lead_id: string;
  status: string;
  note: string | null;
  queued_at: Date;
  last_attempt_at: Date | null;
  sent_at: Date | null;
  country: string | null;
  has_email: boolean;
  email: string | null;
  evidence_email: string | null;
  evidence_at: string | null;
  tried_email: string | null;
  tried_at: string | null;
  tried_rule: string | null;
  discover_at: string | null;
  search_at: string | null;
  handback_email: string | null;
  handback_at: string | null;
  gallery_settled: boolean;
  gallery_late: boolean;
  photos_ok: boolean;
  generator_ok: boolean;
  plan_approved: boolean;
  gallery_read: boolean;
  gallery_na: boolean;
  gallery_at: string | null;
  gallery_result: string | null;
  gate_verdict: string | null;
  gate_at: string | null;
  gate_codes: string | null;
  owner_at: string | null;
  generated_at: Date | null;
};
const rows = (
  await sql<Row>`
    select d.lead_id, d.status, d.note, d.queued_at, d.last_attempt_at, d.sent_at,
           coalesce(d.country, ${LEAD_COUNTRY_SQL}) as country,
           ${Q.LEAD_HAS_EMAIL_SQL} as has_email,
           lower(btrim(l.raw->>'email')) as email,
           l.raw->'contactEvidence'->>'email' as evidence_email,
           l.raw->'contactEvidence'->>'at' as evidence_at,
           l.raw->'contactEvidenceTried'->>'email' as tried_email,
           l.raw->'contactEvidenceTried'->>'at' as tried_at,
           l.raw->'contactEvidenceTried'->>'rule' as tried_rule,
           l.raw->'contactDiscoverTried'->>'at' as discover_at,
           l.raw->'contactSearchTried'->>'at' as search_at,
           lower(btrim(l.raw->'contactEvidenceTried'->'handback'->>'email')) as handback_email,
           l.raw->'contactEvidenceTried'->'handback'->>'at' as handback_at,
           ${GALLERY_SETTLED_SQL} as gallery_settled,
           ${GALLERY_LATE_SQL} as gallery_late,
           coalesce(${DISPATCH_PHOTOS_OK_SQL}, false) as photos_ok,
           coalesce(${MOCK_CURRENT_GENERATOR_SQL}, false) as generator_ok,
           coalesce(a.status = 'approved', false) as plan_approved,
           ${GALLERY_READ_SQL} as gallery_read,
           ${GALLERY_NOT_APPLICABLE_SQL} as gallery_na,
           l.raw->'material'->>'galleryAt' as gallery_at,
           l.raw->'material'->>'galleryResult' as gallery_result,
           a.inputs->'renderGate'->>'verdict' as gate_verdict,
           a.inputs->'renderGate'->>'at' as gate_at,
           (select string_agg(distinct f->>'code', ',') from jsonb_array_elements(coalesce(a.inputs->'renderGate'->'findings','[]'::jsonb)) f) as gate_codes,
           a.inputs->'ownerApproval'->>'at' as owner_at,
           a.generated_at
      from outreach_dispatch d
      join lead l on l.id = d.lead_id
      left join mock_artifact a on a.id = d.artifact_id
     where ltrim(l.name) not like '[TESZT]%'`.execute(db)
).rows;

const since = (r: Row): Date => (r.last_attempt_at && r.last_attempt_at > r.queued_at ? r.last_attempt_at : r.queued_at);
const startsAny = (n: string, ps: readonly string[]): boolean => ps.some((p) => n.startsWith(p));
const CHAIN = new Set(Q.CHAIN_WAIT_NOTES);
const PLAN_NOTES = [Q.REPLAN_NOTE, HERO_HOLD_PREFIX, ROOMS_HOLD_PREFIX, "lánc-utánpótlás:", "a második terv", "nincs második terv", "2. terv", Q.QA_HOLD_PREFIX, "kép-kapu:", "TARTVA (tartott-javítás)"];

for (const r of rows) {
  const note = r.note ?? "";
  const held = r.status === "held";
  const s = since(r);
  const proven = !!r.email && r.evidence_email === r.email;
  const triedNoProof = !!r.email && r.tried_email === r.email && !proven;

  // 2 Kontakt — moved on: proven today; sent back: tried today without proof (by the rule that refused)
  if (proven && isToday(r.evidence_at)) S2.movedOnToday++;
  if (triedNoProof && isToday(r.tried_at)) {
    S2.sentBackToday++;
    bump(S2.sentBackReasons, r.tried_rule ? `szabály ${r.tried_rule}` : "nincs bizonyíték");
  }
  if (held && note === Q.NO_EMAIL_HOLD_NOTE) {
    S2.waiting++;
    if (isToday(r.queued_at)) S2.arrivedToday++;
    // The no-e-mail supply: contact-discover-run (ADR-0545, pages only, no periodic re-look) stamps contactDiscoverTried;
    // the dev-side web searchers (Google pool, mass search, registers) stamp contactSearchTried through the console. Until
    // 12-10 only the first counted, so 1630 rows every searcher had already tried read as „24 órája nem keresett” and the
    // stall guard kept restarting the station. Now: no searcher looked → stuck (the supply's job); every one looked and
    // none found a provable address → exhausted: its own line, not in the stuck count (only a new source drains it).
    if (!r.discover_at) stuckAt(S2, r.lead_id, "e-mail nélkül, a címfelfedezés (ADR-0545) még nem nézte", s);
    else if (!r.search_at) { if (isStuck(s)) stuckAt(S2, r.lead_id, "e-mail nélkül, egyik kereső sem nézte (24 órája vár)", s); }
    else bump((S2.exhausted ??= {}), "e-mail nélkül, minden kereső nézte, nincs igazolt cím");
    continue;
  }
  if (held && CHAIN.has(note) && r.has_email && !proven) {
    S2.waiting++;
    // contact-evidence-run retries every 24 h (RETRY_HOURS) — older = nobody looked again
    // A handed-back address (the gate looked twice without evidence) is not retried by age: it went to the no-e-mail
    // supply (contact-discover-run). Once that looked after the handback and found no other proven address, the row is
    // exhausted (12-11: 280 of the 459 „nem próbált újra” rows were these) — its own line, not in the stuck count.
    const handedBack = !!r.handback_email && r.handback_email === r.email;
    if (triedNoProof && handedBack && r.discover_at && r.handback_at && r.discover_at >= r.handback_at)
      bump((S2.exhausted ??= {}), "nem igazolt, visszaküldve, a címkereső sem talált másikat");
    // contact-evidence-run looks only at rows whose plan is approved (12-15: 2 of the 10 „nem próbált újra” had a plan still
    // „generated” — they wait for the plan, not for a contact retry)
    else if (triedNoProof && r.plan_approved && isStuck(r.tried_at)) stuckAt(S2, r.lead_id, "nem igazolt, 24 órája nem próbált újra", r.tried_at);
  }

  // 3 Képek — the gallery read of the chain's leads
  if (isToday(r.gallery_at)) {
    if (r.gallery_result === "kep") S3.movedOnToday++;
    else {
      S3.sentBackToday++;
      bump(S3.sentBackReasons, r.gallery_result || "ismeretlen");
    }
  }
  if (held && (CHAIN.has(note) || note === Q.REPLAN_NOTE) && !r.gallery_na && !r.gallery_read) {
    S3.waiting++;
    if (isToday(r.queued_at)) S3.arrivedToday++;
    if (isStuck(s)) stuckAt(S3, r.lead_id, "a galéria 24 órája nem olvasta", s);
  }
  if (held && note.startsWith(Q.PHOTO_SETASIDE_PREFIX)) {
    S3.waiting++;
    if (isStuck(s)) stuckAt(S3, r.lead_id, "képkapu: kevés saját kép", s);
  }

  // 4 Terv — rows waiting for a (re)plan
  if (held && !CHAIN.has(note) && startsAny(note, PLAN_NOTES)) {
    S4.waiting++;
    if (isToday(r.queued_at)) S4.arrivedToday++;
    if (isStuck(s)) stuckAt(S4, r.lead_id, reasonOf(note), s);
  }
  if (r.generated_at && isToday(r.generated_at)) S4.movedOnToday++;

  // 5 Gépi kapu — waiting for the render verdict; sent back = held by the gate; exhausted = stuck by definition
  if (held && (note === Q.QA_WAIT_NOTE || note === Q.QA_WAIT_NOTE_LEGACY)) {
    S5.waiting++;
    if (isToday(r.queued_at)) S5.arrivedToday++;
    // judged within the last 24 h = the gate is working on it (one plan passed, the other is pending)
    if (isStuck(s) && (!r.gate_at || isStuck(r.gate_at))) stuckAt(S5, r.lead_id, "24 órája nincs ítélet", r.gate_at ?? s);
  }
  if (isToday(r.gate_at)) {
    if (r.gate_verdict === "pass") S5.movedOnToday++;
    else if (r.gate_verdict === "fail") {
      S5.sentBackToday++;
      for (const c of (r.gate_codes || "ismeretlen").split(",")) bump(S5.sentBackReasons, c);
    }
  }
  if (held && note.startsWith(Q.GATE_HOLD_PREFIX) && isStuck(s)) stuckAt(S5, r.lead_id, "gépi kapu megfogta, 24 órája nem tervezték újra", s);
  if (held && note.startsWith(Q.GATE_EXHAUSTED_PREFIX)) stuckAt(S5, r.lead_id, reasonOf(note), s);
  // 12-13: a chain row the send gate surely holds (sendHolds.syncChainSendHolds) — moved on with its reason, not stuck at the gate
  if (held && note.startsWith(Q.SEND_HOLD_CHAIN_PREFIX)) bump((S5.parked ??= {}), reasonOf(note.slice(Q.SEND_HOLD_CHAIN_PREFIX.length)));

  // 6 Tulaj — moved on: the owner's „Mehet” today (stamped on the plan)
  if (isToday(r.owner_at)) S6.movedOnToday++;
  if (held && note === Q.OWNER_STALE_NOTE && isStuck(s)) stuckAt(S6, r.lead_id, "a jóváhagyás óta változott, újra kell", s);

  // ↺ Javítás — „Hibás” rows waiting for the rule
  if (held && note === FIX_MARK_HOLD_NOTE) {
    SFIX.waiting++;
    if (isStuck(s)) stuckAt(SFIX, r.lead_id, "Hibás, 24 órája nincs szabály", s);
  }

  // 7 Kiküldés — the queue, the dispatcher's holds today, the stuck queue
  if (r.status === "queued") {
    S7.waiting++;
    if (isToday(r.queued_at)) S7.arrivedToday++;
  }
  if (r.status === "sending" && now - s.getTime() > 3600_000) stuckAt(S7, r.lead_id, "küldés közben 1 órája áll", s);
  if (r.status === "sent" && note.startsWith(UNDELIVERED_NOTE_PREFIX) && isToday(r.sent_at)) {
    S7.sentBackToday++;
    bump(S7.sentBackReasons, "visszapattant");
  }
  if (held && isToday(r.last_attempt_at) && !CHAIN.has(note) && !startsAny(note, [...PLAN_NOTES, Q.GATE_HOLD_PREFIX, Q.GATE_EXHAUSTED_PREFIX, Q.NO_EMAIL_HOLD_NOTE, FIX_MARK_HOLD_NOTE])) {
    S7.sentBackToday++;
    bump(S7.sentBackReasons, reasonOf(note));
  }
}
S2.arrivedToday += S1.movedOnToday;

// ↺ fix marks today
{
  const f = (await sql<{ today: string; requeued: string }>`
    select count(*) filter (where created_at >= ${dayStart}) as today,
           count(*) filter (where requeued_at >= ${dayStart}) as requeued from fix_mark`.execute(db)).rows[0]!;
  SFIX.arrivedToday = Number(f.today);
  SFIX.movedOnToday = Number(f.requeued);
  S6.sentBackToday = Number(f.today);
  if (S6.sentBackToday) S6.sentBackReasons["Hibás"] = S6.sentBackToday;
}

// ── 6 Tulaj: the REAL owner's page, per country ─────────────────────────────────────────────────
const pending = await listPendingApprovals();
const ds = await dispatchStatus();
const capOf = new Map(ds.byCountry.map((b) => [b.country, b]));
S6.byCountry = {};
for (const p of pending) {
  const cc = p.country || "??";
  const e = (S6.byCountry[cc] ??= { waiting: 0, movedOnToday: 0, target: 0 });
  e.waiting++;
  if (isToday(p.queuedAt)) S6.arrivedToday++;
  if (isStuck(p.queuedAt)) stuckAt(S6, p.leadId, "24 óránál régebb óta a lapon", p.queuedAt);
}
S6.waiting = pending.length;
// Why a row carrying the owner's-page note is NOT on the page: the first failing filter, in the
// order listPendingApprovals() applies them (the per-row JS checks are lumped into the last bucket).
const onPage = new Set(pending.map((p) => p.leadId));
const offPage: Record<string, number> = {};
const chainPassRows = rows.filter((r) => r.status === "held" && r.note === Q.APPROVAL_PENDING_NOTE);
for (const r of chainPassRows) {
  if (onPage.has(r.lead_id)) continue;
  const proven = !!r.email && r.evidence_email === r.email;
  const why = !r.plan_approved
    ? "a terv nincs jóváhagyva"
    : !r.has_email
      ? "nincs e-mail"
      : !r.photos_ok
        ? "kevés saját kép a tervben"
        : !r.generator_ok
          ? "régi generátorral készült terv"
          : !r.gallery_settled && r.gallery_late
            ? "a galéria új képei után újratervezésre vár"
            : !!r.email && r.tried_email === r.email && !proven
              ? "kontakt nem igazolt (ADR-0539)"
              : "egyéb soros szűrő (render-ítélet / közös cím / nem szállás-egyezés / 2. terv)";
  bump(offPage, why);
}
S6.extra = { "jóváhagyásra vár jegyzet": chainPassRows.length, "ebből a lapon": pending.length };
(S6 as Station & { offPage?: Record<string, number> }).offPage = offPage;

// ── 7 Kiküldés: today's send vs the daily cap per country ──────────────────────────────────────
S7.byCountry = {};
let capSum = 0;
/** A market sends only when it was launched and is not paused (country.launched_at / paused_at). */
const sending = (iso: string): boolean => {
  const c = countryConfigSync(iso);
  return !!c?.launchedAt && !c.pausedAt;
};
for (const b of ds.byCountry) {
  if (!sending(b.country) && !b.sentToday) continue;
  S7.byCountry[b.country] = { waiting: 0, movedOnToday: b.sentToday, target: b.cap };
  capSum += b.cap;
  S7.movedOnToday += b.sentToday;
}
for (const r of rows) if (r.status === "queued") {
  const cc = r.country ?? "??";
  (S7.byCountry[cc] ??= { waiting: 0, movedOnToday: 0, target: capOf.get(cc)?.cap ?? 0 }).waiting++;
}
(S7 as { target: number }).target = capSum;
// the owner's page target follows the send quota (per country: its cap; total ≥ DAY_TARGET)
for (const [cc, e] of Object.entries(S6.byCountry)) e.target = capOf.get(cc)?.cap ?? 0;
for (const b of ds.byCountry) if (b.cap && sending(b.country) && !S6.byCountry[b.country]) S6.byCountry[b.country] = { waiting: 0, movedOnToday: 0, target: b.cap };
S7.extra = { "automata kiküldés": ds.settings.enabled ? "be" : "KI" };

const stations = [S1, S2, S3, S4, S5, S6, S7, SFIX];
const below = (s: Station): boolean => s.target > 0 && (s.targetOn === "waiting" ? s.waiting : s.movedOnToday) < s.target;
// ── coverage: the DB half here (prod), the dev half too when this machine carries it ──
const { CompiledQuery } = await import("kysely");
const covDb = await COV.measureDb(async (text, params = []) => (await db.executeQuery(CompiledQuery.raw(text, params))).rows as Record<string, unknown>[]);
const covLocal = COV.hasLocalHalf() ? COV.measureLocal() : null;
const coverage = {
  cells: COV.evaluate(COV.expectedCells(), covDb.cells, covLocal?.cells ?? null),
  runs: COV.evaluateRuns(covLocal, Object.values(covDb.units).some((v) => v !== null) ? covDb.units : null),
  crontab: covLocal?.crontab ?? { checked: false, missing: [], extra: [] },
};
const out = {
  measuredAt: new Date().toISOString(),
  dayStart: dayStart.toISOString(),
  readOnly: true,
  dayTarget: DAY_TARGET,
  stations: stations.map((s) => ({ ...s, belowTarget: below(s) })),
  coverage,
};

if (JSON_ONLY) {
  console.log(JSON.stringify(out, null, 2));
} else {
  const pad = (v: string | number, w: number): string => String(v).padStart(w);
  const top = (m: Record<string, number>, k = 3): string =>
    Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, k).map(([r, n]) => `${r} ${n}`).join(" · ");
  console.log(`Futószalag — ${new Date().toLocaleString("hu-HU", { timeZone: HOUSE_TZ })} (csak olvasva)`);
  console.log(`${"#".padEnd(2)} ${"állomás".padEnd(12)} ${pad("vár", 6)} ${pad("bejött", 7)} ${pad("tovább", 7)} ${pad("vissza", 7)} ${pad("elakadt", 8)} ${pad("cél", 5)}`);
  for (const s of stations) {
    const flag = below(s) ? " ◀ CÉL ALATT" : "";
    console.log(`${s.no.padEnd(2)} ${s.name.padEnd(12)} ${pad(s.waiting, 6)} ${pad(s.arrivedToday, 7)} ${pad(s.movedOnToday, 7)} ${pad(s.sentBackToday, 7)} ${pad(s.stuck, 8)} ${pad(s.target || "–", 5)}${flag}`);
    if (s.sentBackToday) console.log(`     vissza: ${top(s.sentBackReasons)}`);
    if (s.stuck) console.log(`     elakadt: ${top(s.stuckReasons)}`);
    if (s.exhausted && Object.keys(s.exhausted).length) console.log(`     kimerült (nem elakadt, csak új forrás fogyasztja): ${top(s.exhausted)}`);
    if (s.parked && Object.keys(s.parked).length) console.log(`     küldés-tartás miatt félretéve ${Object.values(s.parked).reduce((a, b) => a + b, 0)} (nem elakadt; a tartás megszűntével vissza a kapura): ${top(s.parked)}`);
    const off = (s as Station & { offPage?: Record<string, number> }).offPage;
    if (off && Object.keys(off).length) console.log(`     a jegyzet ellenére NINCS a lapon ${Object.values(off).reduce((a, b) => a + b, 0)}: ${top(off, 7)}`);
    if (s.byCountry) console.log(`     ország: ${Object.entries(s.byCountry).map(([c, e]) => `${c} ${s.no === "6" ? e.waiting : e.movedOnToday}/${e.target}${s.no === "7" ? ` (sor ${e.waiting})` : ""}`).join(" · ")}`);
  }
  printCoverage(coverage, false);
  console.log("\nJSON: --json");
}
await db.destroy();

type Coverage = {
  cells: ReturnType<typeof COV.evaluate>;
  runs: ReturnType<typeof COV.evaluateRuns>;
  crontab: { checked: boolean; missing: string[]; extra: string[] };
};
/** The coverage block: counts, then every RED cell / run grouped (a green cell is not printed). */
function printCoverage(c: Coverage, json: boolean): void {
  if (json) { console.log(JSON.stringify({ measuredAt: new Date().toISOString(), coverage: c }, null, 2)); return; }
  const redCells = c.cells.filter((x) => x.red);
  const redRuns = c.runs.filter((x) => x.red);
  const unmeasured = c.cells.filter((x) => !x.measured).length;
  console.log(`\nLefedettség — forrás × ország × terület: ${c.cells.length} cella, PIROS ${redCells.length}` +
    `${unmeasured ? ` (nem mérve ezen a gépen: ${unmeasured})` : ""} · futások: ${c.runs.length}, PIROS ${redRuns.length}`);
  const groups = new Map<string, typeof redCells>();
  for (const x of redCells) {
    const k = `${x.station} ${x.label} · ${x.country} · ${x.why}`;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  for (const [k, xs] of groups) {
    const areas = xs.map((x) => x.area === x.country ? "" : x.area.replace(/^(megye|terulet-[a-z]{2})-/, "")).filter(Boolean);
    console.log(`  ✖ ${k}${areas.length ? ` — ${areas.length} terület: ${areas.join(" ")}` : ""}`);
  }
  for (const r of redRuns) console.log(`  ✖ futás ${r.station} ${r.id} (${r.where}, gazda ${r.owner}): ${r.why}`);
  if (c.crontab.checked && (c.crontab.missing.length || c.crontab.extra.length))
    console.log(`  ✖ crontab eltér az ops/lanc/crontab.txt-től — hiányzik: ${c.crontab.missing.join(", ") || "—"} · leíratlan sor: ${c.crontab.extra.length}`);
  for (const l of c.crontab.extra) console.log(`      ${l}`);
}
