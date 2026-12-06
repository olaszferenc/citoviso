// E-MAIL SEARCH FROM THIS BOX'S IP (ADR-0545, coordinator cit96bd8170 2026-12-03): the e-mail-less leads get a
// "<name>" <town> email query on their country's free engine (lexicon contactSearchEngines: HU google, HR yandex);
// the addresses in the result text and on the result pages go through the SAME positive evidence gate as the
// discoverer (discoverContact → findContactEvidence, ADR-0539), and only a proven address is written, with its
// trace in raw.contactEvidence. Sends nothing.
//
// OFF unless CONTACT_SEARCH=on (the owner decides whether the prod IP may search). Guards, so that a Google block
// cannot reach the rest of prod's calls:
//   - a DAILY CAP per engine (CONTACT_SEARCH_CAP_GOOGLE, default 300 — spread over the day: each run takes its share of what is left, runShare; CONTACT_SEARCH_CAP_YANDEX, default 40), counted
//     from the leads' raw.contactSearchTried markers of the day (Europe/Budapest), so a restart cannot overrun it;
//   - the FIRST BLOCK of an engine stops it for the rest of the day (the marker carries blocked: true);
//   - one query at a time per engine, 40–80 s apart (Google) / 30–60 s (Yandex).
// Order: the e-mail-less TARTVA rows with a finished plan first, then no_site, then outdated; newest first.
// A lead is searched once; an engine error (not a block) is retried the next day.
//
// SECOND PHASE — EVIDENCE (coordinator 2026-12-04, ADR-0539): an owner-approval-waiting lead whose address had its
// web search (contact-evidence-run, Brave) and is still unproven gets ONE query of the engine: the address itself in
// quotes; the hit pages go through findContactEvidence, the same gate. Same process, same browser, same gap, the
// SAME daily counter (raw.contactEvidenceSearchTried markers count beside raw.contactSearchTried) and the same stop
// on a block. Its share of the cap is CONTACT_SEARCH_EVIDENCE_CAP_<ENGINE> (Google 30, the trial); what it does not
// use is the supply phase's. Its own marker, so that a handed-back lead is still the supply phase's to search.
//
// Usage: npx tsx scripts/contact-search-run.mts [--dry] [--limit N] [--secs S]
//   --dry   searches (from the box it runs on!) and judges, writes nothing.
import { sql } from "kysely";
import { config } from "../src/config.js";
import { lexList, lexString } from "../src/countryLexicon.js";
import { CHAIN_WAIT_NOTES, NO_EMAIL_HOLD_NOTE, LEAD_HAS_EMAIL_SQL } from "../src/outreach/mockQaReview.js";
import { isTestLeadName } from "../src/outreach/ownerTestPhone.js";
import {
  emailsOnPage,
  evidenceLeadFromRaw,
  findContactEvidence,
  httpFetcher,
  normEmail,
  placeholderMailbox,
  publicDomainOf,
  type Searcher,
} from "../src/scraper/contactEvidence.js";
import { CONTACT_HOLD_PREFIX } from "../src/outreach/contactHold.js";
import { directorySitesOf, discoverContact, type DiscoverCandidate } from "../src/scraper/contactDiscover.js";
import {
  CONTACT_SEARCH_ENGINES,
  ENGINE_GAP_MS,
  closeContactSearch,
  contactQuery,
  searchContacts,
  type ContactSearchEngine, EMPTY_STREAK_BLOCK, nextEmptyStreak } from "../src/scraper/sources/contactSearch.js";

const argv = process.argv.slice(2);
const arg = (k: string): string | undefined => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : undefined;
};
const dry = argv.includes("--dry");
const LIMIT = Number(arg("--limit") ?? 400);
/** Time budget: the unit runs every 30 min with TimeoutStartSec 1800. */
const SECS = Number(arg("--secs") ?? process.env.CONTACT_SEARCH_SECS ?? 1500);
/** Result pages handed to the gate per lead (beside the lead's own sources). */
const HIT_PAGES = 3;

interface Row {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  iso2: string;
  raw: Record<string, unknown>;
}

/** The first engine of a country's lexicon that this runner knows, or null (the country is not searched). */
export function engineOf(iso2: string): ContactSearchEngine | null {
  for (const e of lexList(iso2, "contactSearchEngines")) if ((CONTACT_SEARCH_ENGINES as readonly string[]).includes(e)) return e as ContactSearchEngine;
  return null;
}

/**
 * The engine a country's lead is searched on in this run: the first of its lexicon engines (contactSearchEngines, in
 * order) that still has budget. Coordinator 2026-12-06: HR is ["google","yandex"], and with Google's learnt cap
 * (29/day, eaten by the evidence phase) its supply searched nothing while Yandex's 40 a day stood unused — an engine
 * whose day is spent falls through to the next one, for every country.
 */
export function engineFor(iso2: string, left: ReadonlyMap<ContactSearchEngine, number>): ContactSearchEngine | null {
  for (const e of lexList(iso2, "contactSearchEngines")) {
    if ((CONTACT_SEARCH_ENGINES as readonly string[]).includes(e) && (left.get(e as ContactSearchEngine) ?? 0) > 0) return e as ContactSearchEngine;
  }
  return null;
}

/** Queries an engine may still run today: its cap minus today's, none after a block today. */
export function budgetLeft(cap: number, usedToday: number, blockedToday: boolean): number {
  if (blockedToday || !Number.isFinite(cap) || cap <= 0) return 0;
  return Math.max(0, cap - usedToday);
}

/**
 * This run's share of an engine's day: what is left, spread evenly over the runs still to come today (the timer
 * fires every RUN_EVERY_MIN, Europe/Budapest day). Without it the whole cap went in the first runs after midnight
 * (prod 2026-12-04: 150/150 by 03:00, the timer idle for the other 21 hours) and a lead that became e-mail-less
 * in the day waited for tomorrow.
 */
export const RUN_EVERY_MIN = 30;
/** At most this many queries in one run, both phases together, however much of the day is left: a run behind
 *  plan does not catch up in a burst (coordinator 2026-12-04: 38 in one run at 22:13); unused cap is lost. */
export const RUN_MAX_QUERIES = 10;
export function runShare(left: number, now: Date, everyMin = RUN_EVERY_MIN): number {
  if (!(left > 0)) return 0;
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(now)
    .split(":")
    .map(Number);
  const runsLeft = Math.max(1, Math.ceil((24 * 60 - ((h ?? 0) * 60 + (m ?? 0))) / everyMin));
  return Math.min(left, Math.ceil(left / runsLeft), RUN_MAX_QUERIES);
}

/** How many days a blocked day lowers the cap, and to what share of that day's queries. */
export const BLOCK_MEMORY_DAYS = 7;
export const BLOCK_CAP_SHARE = 0.8;
/**
 * The day's cap of an engine, learnt from its blocks: the configured cap, but at most 80 % of the queries the
 * engine took on its latest blocked day within the last 7 (the day's queries up to the block — a block ends the
 * day). The engine told us its limit that day; the next days stay under it (coordinator 2026-12-04: prod got a
 * 429 after ~190 Google queries; „a 429 előtti napi darabszám 80%-a legyen a következő napi keret”). `days`:
 * earlier Budapest days (not today), each with its query count and whether it was blocked.
 */
export function learntCap(configCap: number, days: readonly { readonly ageDays: number; readonly n: number; readonly blocked: boolean }[]): number {
  const last = days.filter((d) => d.blocked && d.ageDays >= 1 && d.ageDays <= BLOCK_MEMORY_DAYS).sort((a, b) => a.ageDays - b.ageDays)[0];
  if (!last || !Number.isFinite(configCap)) return configCap;
  return Math.min(configCap, Math.floor(last.n * BLOCK_CAP_SHARE));
}

/**
 * A blocked day's memory, kept apart from the per-lead markers. A marker is the lead's LATEST search, and the
 * blocked lead is searched again the next day — on prod 2026-12-05 04:43 UTC that retry overwrote the only
 * blocked marker of 12-04, the learnt cap (140) fell back to 300, and Google soft-blocked again an hour later.
 * So each run first copies every blocked marker (with that day's query count, counted while the day's markers are
 * still fresh) into raw.contactSearchBlock = { at, engine, n }, which no search overwrites; the history reads both.
 * Pure: the history rows with the remembered blocks merged in (a remembered day is blocked, its n the larger).
 */
export function mergeBlockMemory<T extends { engine: string; age: number; n: number; blocked: boolean }>(
  history: readonly T[],
  blocks: readonly { engine: string; age: number; n: number }[],
): { engine: string; age: number; n: number; blocked: boolean }[] {
  const out = history.map((h) => ({ engine: h.engine, age: h.age, n: h.n, blocked: h.blocked }));
  for (const b of blocks) {
    const h = out.find((x) => x.engine === b.engine && x.age === b.age);
    if (h) {
      h.blocked = true;
      h.n = Math.max(h.n, b.n);
    } else out.push({ engine: b.engine, age: b.age, n: b.n, blocked: true });
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  if (config.contactSearch !== "on") {
    console.log("[contact-search] kikapcsolva (CONTACT_SEARCH=on kapcsolja be) — nem keresek");
    return;
  }
  const { db } = await import("../src/db/client.js");
  const isos = (await sql<{ iso2: string }>`select iso2 from country`.execute(db)).rows.map((r) => r.iso2).filter((c) => engineOf(c));
  if (!isos.length) {
    console.log("[contact-search] egyik ország szótára sem nevez meg keresőt (contactSearchEngines)");
    await db.destroy();
    return;
  }
  // Today's use per engine (Europe/Budapest day), both phases' markers, and whether it was blocked today.
  const used = (
    await sql<{ engine: string; n: number; ev: number; blocked: boolean }>`select engine, count(*)::int as n, count(*) filter (where phase = 'evidence')::int as ev,
          bool_or(blocked) as blocked
        from (select raw->'contactSearchTried'->>'engine' as engine, 'supply' as phase,
                     coalesce((raw->'contactSearchTried'->>'blocked')::boolean, false) as blocked
                from lead where (raw->'contactSearchTried'->>'at')::timestamptz >= (date_trunc('day', now() at time zone 'Europe/Budapest') at time zone 'Europe/Budapest')
              union all
              select raw->'contactEvidenceSearchTried'->>'engine', 'evidence',
                     coalesce((raw->'contactEvidenceSearchTried'->>'blocked')::boolean, false)
                from lead where (raw->'contactEvidenceSearchTried'->>'at')::timestamptz >= (date_trunc('day', now() at time zone 'Europe/Budapest') at time zone 'Europe/Budapest')
                  and raw->'contactEvidenceSearchTried'->>'engine' is not null) x
        group by 1`.execute(db)
  ).rows;
  // Remember every blocked marker before a retry can overwrite it (mergeBlockMemory): n = the engine's queries on
  // the marker's Budapest day, counted now over both phases' markers. Only a newer block replaces a record.
  if (!dry)
    await sql`with b as (
        select id, m->>'engine' as engine, m->>'at' as at from lead,
               lateral (select raw->'contactSearchTried' as m union all select raw->'contactEvidenceSearchTried') x
         where coalesce((m->>'blocked')::boolean, false) and m->>'engine' is not null
           and m->>'at' > coalesce(raw->'contactSearchBlock'->>'at', '')),
      d as (select e, (t::timestamptz at time zone 'Europe/Budapest')::date as day from (
              select raw->'contactSearchTried'->>'engine' as e, raw->'contactSearchTried'->>'at' as t from lead
               where raw->'contactSearchTried'->>'engine' is not null
              union all
              select raw->'contactEvidenceSearchTried'->>'engine', raw->'contactEvidenceSearchTried'->>'at' from lead
               where raw->'contactEvidenceSearchTried'->>'engine' is not null) y)
      update lead l set raw = jsonb_set(l.raw, '{contactSearchBlock}', jsonb_build_object('at', b.at, 'engine', b.engine,
               'n', (select count(*) from d where d.e = b.engine and d.day = (b.at::timestamptz at time zone 'Europe/Budapest')::date)))
        from b where l.id = b.id`.execute(db);
  const remembered = (
    await sql<{ engine: string; age: number; n: number }>`select raw->'contactSearchBlock'->>'engine' as engine,
          ((now() at time zone 'Europe/Budapest')::date - ((raw->'contactSearchBlock'->>'at')::timestamptz at time zone 'Europe/Budapest')::date) as age,
          max((raw->'contactSearchBlock'->>'n')::int) as n
        from lead where raw->'contactSearchBlock'->>'engine' is not null group by 1, 2`.execute(db)
  ).rows.filter((b) => b.age >= 1 && b.age <= BLOCK_MEMORY_DAYS);
  // The earlier days' use per engine (both phases' markers; a lead's marker is its latest search, which is close:
  // a lead is searched once, again only a day after an error) → the cap learnt from the latest blocked day.
  const historyRows = (
    await sql<{ engine: string; age: number; n: number; blocked: boolean }>`select engine, age, count(*)::int as n, bool_or(blocked) as blocked
        from (select raw->'contactSearchTried'->>'engine' as engine, raw->'contactSearchTried'->>'at' as at,
                     coalesce((raw->'contactSearchTried'->>'blocked')::boolean, false) as blocked from lead
               where raw->'contactSearchTried'->>'engine' is not null
              union all
              select raw->'contactEvidenceSearchTried'->>'engine', raw->'contactEvidenceSearchTried'->>'at',
                     coalesce((raw->'contactEvidenceSearchTried'->>'blocked')::boolean, false) from lead
               where raw->'contactEvidenceSearchTried'->>'engine' is not null) x,
             lateral (select ((now() at time zone 'Europe/Budapest')::date - (at::timestamptz at time zone 'Europe/Budapest')::date) as age) a
       where age between 1 and ${BLOCK_MEMORY_DAYS}
       group by engine, age`.execute(db)
  ).rows;
  const history = mergeBlockMemory(historyRows, remembered);
  const caps = new Map<ContactSearchEngine, number>();
  for (const e of CONTACT_SEARCH_ENGINES) {
    caps.set(e, learntCap(config.contactSearchCaps[e] ?? 0, history.filter((h) => h.engine === e).map((h) => ({ ageDays: h.age, n: h.n, blocked: h.blocked }))));
  }
  const left = new Map<ContactSearchEngine, number>();
  const evLeft = new Map<ContactSearchEngine, number>();
  for (const e of CONTACT_SEARCH_ENGINES) {
    const u = used.find((r) => r.engine === e);
    left.set(e, budgetLeft(caps.get(e) ?? 0, u?.n ?? 0, !!u?.blocked));
    evLeft.set(e, Math.min(left.get(e)!, budgetLeft(config.contactSearchEvidenceCaps[e] ?? 0, u?.ev ?? 0, !!u?.blocked)));
  }
  // This run takes only its share of what is left today; both phases come out of it.
  const share = new Map<ContactSearchEngine, number>();
  for (const e of CONTACT_SEARCH_ENGINES) {
    share.set(e, runShare(left.get(e) ?? 0, new Date()));
    evLeft.set(e, Math.min(evLeft.get(e) ?? 0, share.get(e)!));
  }
  // Phase 2's leads: approval-waiting (or approved and queued / held for the contact), address searched on the
  // open web and still unproven, not yet searched as itself on an engine. A public body's or a template address
  // gets no search (contactEvidence.ts).
  const evRows = (
    await sql<Row>`select distinct on (l.id) l.id, l.name, l.lat, l.lng, c.iso2, l.raw
        from outreach_dispatch d
        join lead l on l.id = d.lead_id
        join mock_artifact a on a.id = d.artifact_id
        join country c on (c.iso2 = upper(btrim(l.raw->>'country')) or c.aliases ? upper(btrim(l.raw->>'country')))
       where c.iso2 in (${sql.join(isos)})
         and a.status = 'approved'
         and ((d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)})) or d.status = 'queued'
              or (d.status = 'held' and d.note like ${`${CONTACT_HOLD_PREFIX}%`}))
         and coalesce(btrim(l.raw->>'email'), '') <> ''
         and coalesce(l.raw->'contactEvidence'->>'email', '') <> lower(btrim(l.raw->>'email'))
         and l.raw->'contactEvidenceTried'->>'email' = lower(btrim(l.raw->>'email'))
         -- searched on the open web already — or a CURATOR's address (raw.emailCuratedAt; coordinator 2026-12-04: 390
         -- of 418 unproven waiting addresses, typed with no source): its own exact-address search comes at once.
         and (coalesce((l.raw->'contactEvidenceTried'->>'searched')::boolean, false) or l.raw ? 'emailCuratedAt')
         and coalesce(l.raw->'contactEvidenceSearchTried'->>'email', '') <> lower(btrim(l.raw->>'email'))
       order by l.id`.execute(db)
  ).rows
    // The curated addresses first (the day's few evidence searches go to them), then the rest, stable.
    .sort((a, b) => Number(!!b.raw.emailCuratedAt) - Number(!!a.raw.emailCuratedAt)).filter((r) => !isTestLeadName(r.name) && !publicDomainOf(r.raw.email as string) && !placeholderMailbox(r.raw.email as string));
  const evByEngine = new Map<ContactSearchEngine, Row[]>();
  for (const r of evRows) {
    const e = engineFor(r.iso2, new Map([...evLeft].map(([k, v]) => [k, v - (evByEngine.get(k)?.length ?? 0)])));
    if (!e) continue;
    const list = evByEngine.get(e) ?? [];
    if (list.length < Math.min(evLeft.get(e)!, LIMIT)) list.push(r);
    evByEngine.set(e, list);
  }
  // The supply phase keeps the rest of the day's cap.
  const dayLeft = new Map(left);
  for (const e of CONTACT_SEARCH_ENGINES) left.set(e, Math.max(0, (share.get(e) ?? 0) - (evByEngine.get(e)?.length ?? 0)));
  console.log(
    `[contact-search] mai keret: ${CONTACT_SEARCH_ENGINES.map((e) => `${e} ${dayLeft.get(e)}/${caps.get(e) ?? 0}${caps.get(e) !== (config.contactSearchCaps[e] ?? 0) ? ` (tanult: a legutóbbi tiltásos nap 80%-a; beállítva ${config.contactSearchCaps[e] ?? 0})` : ""} (e futás: ${share.get(e)})`).join(", ")}` +
      ` · bizonyíték-szakasz: ${[...evByEngine].map(([e, l]) => `${e} ${l.length}`).join(", ") || "0"}`,
  );
  let rows = (
    await sql<Row>`select l.id, l.name, l.lat, l.lng, c.iso2, l.raw from lead l
        join country c on (c.iso2 = upper(btrim(l.raw->>'country')) or c.aliases ? upper(btrim(l.raw->>'country')))
       where c.iso2 in (${sql.join(isos)})
         and l.lifecycle_status = 'qualified' and l.contact_block_at is null
         and (coalesce(l.raw->>'websiteStatus', '') in ('none', 'portal_only') or l.qualification = 'outdated')
         and not ${LEAD_HAS_EMAIL_SQL}
         and not exists (select 1 from prospect p where p.lead_id = l.id)
         and (l.raw->'contactSearchTried' is null
              or coalesce((l.raw->'contactSearchTried'->>'blocked')::boolean, false)
              or (l.raw->'contactSearchTried' ? 'error' and (l.raw->'contactSearchTried'->>'at')::timestamptz < now() - interval '1 day'))
       order by (case when exists (select 1 from outreach_dispatch d where d.lead_id = l.id and d.status = 'held' and d.note = ${NO_EMAIL_HOLD_NOTE}) then 0
                      when l.qualification = 'no_site' then 1 else 2 end), l.created_at desc
       limit ${LIMIT * 4}`.execute(db)
  ).rows.filter((r) => !isTestLeadName(r.name));
  const byEngine = new Map<ContactSearchEngine, Row[]>();
  for (const r of rows) {
    const e = engineFor(r.iso2, new Map([...left].map(([k, v]) => [k, Math.min(v, LIMIT) - (byEngine.get(k)?.length ?? 0)])));
    if (!e) continue;
    const list = byEngine.get(e) ?? [];
    if (list.length < Math.min(left.get(e)!, LIMIT)) list.push(r);
    byEngine.set(e, list);
  }
  rows = [...byEngine.values()].flat();
  if (!rows.length && ![...evByEngine.values()].some((l) => l.length)) {
    console.log("[contact-search] nincs keresendő lead (vagy a mai keret elfogyott / blokk)");
    await db.destroy();
    return;
  }
  const websites = (
    await sql<{ leadName: string; website: string | null }>`select name as "leadName", raw->>'website' as website from lead where coalesce(raw->>'website', '') <> ''`.execute(db)
  ).rows;
  const taken = new Set(
    (
      await sql<{ e: string }>`select lower(btrim(raw->>'email')) as e from lead where coalesce(btrim(raw->>'email'), '') <> ''
        union select lower(btrim(oe)) from lead, jsonb_array_elements_text(case when jsonb_typeof(raw->'otherEmails') = 'array' then raw->'otherEmails' else '[]'::jsonb end) oe`.execute(db)
    ).rows.map((r) => r.e),
  );
  const directorySites = directorySitesOf(websites);
  const fetchPage = httpFetcher();
  const until = Date.now() + SECS * 1000;
  const stat = { searched: 0, blocked: 0, errors: 0, proven: 0, written: 0, shared: 0 };
  const evStat = { searched: 0, proven: 0 };
  const blockedNow = new Set<ContactSearchEngine>();
  // Consecutive empty result pages per engine in the supply phase (EMPTY_STREAK_BLOCK = a soft block for the day).
  const emptyStreak = new Map<ContactSearchEngine, number>();
  const softBlock = (engine: ContactSearchEngine, out: Awaited<ReturnType<typeof searchContacts>>): string | null => {
    const n = nextEmptyStreak(emptyStreak.get(engine) ?? 0, out);
    emptyStreak.set(engine, n);
    return n >= EMPTY_STREAK_BLOCK ? `egymás után ${n} üres találati oldal — puha tiltás` : null;
  };

  // One worker per engine: its queries are serialized with the engine's gap; engines run side by side.
  const engines = new Set<ContactSearchEngine>([...byEngine.keys(), ...evByEngine.keys()]);
  await Promise.all(
    [...engines].map(async (engine) => {
      const list = byEngine.get(engine) ?? [];
      for (const row of list) {
        if (Date.now() >= until) break;
        const lead = evidenceLeadFromRaw(row.name, row.lat, row.lng, row.raw);
        const hl = row.iso2.toLowerCase();
        const query = contactQuery(lead.name, lead.city, lexString(row.iso2, "chainKontaktEmailQueryWord") ?? "email");
        const at = new Date().toISOString();
        const out = await searchContacts(engine, query, { hl, gl: row.iso2, locale: `${hl}-${row.iso2}`, consentTexts: lexList(row.iso2, "chainConsentRejectText") });
        stat.searched++;
        if (out.kind === "blocked") {
          stat.blocked++;
          console.log(`⛔ ${engine} BLOKKOL (${out.why}) a(z) ${row.id.slice(0, 8)} leadnél — ma nem keresek vele többet`);
          if (!dry) await sql`update lead set raw = jsonb_set(raw, '{contactSearchTried}', ${JSON.stringify({ at, engine, blocked: true, why: out.why })}::jsonb) where id = ${row.id}`.execute(db);
          blockedNow.add(engine);
          break;
        }
        const soft = softBlock(engine, out);
        if (soft) {
          stat.blocked++;
          console.log(`⛔ ${engine} BLOKKOL (${soft}; utolsó: ${out.kind === "error" ? out.why : out.kind}) a(z) ${row.id.slice(0, 8)} leadnél — ma nem keresek vele többet`);
          if (!dry) await sql`update lead set raw = jsonb_set(raw, '{contactSearchTried}', ${JSON.stringify({ at, engine, blocked: true, why: soft })}::jsonb) where id = ${row.id}`.execute(db);
          blockedNow.add(engine);
          break;
        }
        if (out.kind === "error") {
          stat.errors++;
          console.log(`· ${engine} hiba ${row.id.slice(0, 8)} ${lead.name}: ${out.why}`);
          if (!dry) await sql`update lead set raw = jsonb_set(raw, '{contactSearchTried}', ${JSON.stringify({ at, engine, error: out.why })}::jsonb) where id = ${row.id}`.execute(db);
        } else {
          const extra: DiscoverCandidate[] = [];
          for (const b of out.blocks) for (const e of emailsOnPage(b.text)) extra.push({ email: e, seenIn: `search:${engine}`, ...(b.link ? { url: b.link } : {}) });
          const hits = out.blocks.flatMap((b) => (b.link ? [{ url: b.link }] : [])).slice(0, HIT_PAGES);
          const res = await discoverContact({ ...lead, email: null, listings: [...hits, ...(lead.listings ?? [])] }, fetchPage, directorySites, new Date(), new Set(), extra).catch(
            (e: Error) => (console.error(`hiba ${row.id.slice(0, 8)}: ${e.message}`), null),
          );
          const c = res?.chosen ?? null;
          const isShared = !!c && taken.has(c.email);
          if (c) stat.proven++;
          if (isShared) stat.shared++;
          console.log(
            `${c ? (isShared ? "⚠ közös cím, nem írom" : "✅ igazolt") : "· nincs"} ${row.id.slice(0, 8)} ${lead.name} (${lead.city ?? "-"}) [${engine}]` +
              (c ? ` ${c.email} — ${c.evidence.kind} ${c.evidence.url ?? ""} [${c.seen.seenIn}]` : ` — találat ${out.blocks.length}, jelölt ${res?.candidates.length ?? 0}`),
          );
          const tried = { at, engine, blocks: out.blocks.length, candidates: res?.candidates.length ?? 0, ...(c ? { proven: c.email } : {}), ...(isShared ? { shared: true } : {}) };
          if (!dry) {
            if (c && !isShared) {
              taken.add(c.email);
              const entry = { kind: "email", value: c.email, source: c.seen.seenIn.replace(/^contacts:/, ""), ...(c.evidence.url ? { sourceUrl: c.evidence.url } : {}), accepted: true, firstSeen: at.slice(0, 10) };
              await db.transaction().execute(async (trx) => {
                // Only while the lead still has no address (a curator or another finder may have written one meanwhile).
                const u = await sql`update lead l set raw = jsonb_set(jsonb_set(jsonb_set(jsonb_set(raw, '{contactSearchTried}', ${JSON.stringify(tried)}::jsonb),
                            '{email}', to_jsonb(${c.email}::text)), '{contactEvidence}', ${JSON.stringify(c.evidence)}::jsonb),
                            '{contacts}', (case when jsonb_typeof(raw->'contacts') = 'array' then raw->'contacts' else '[]'::jsonb end) || ${JSON.stringify([entry])}::jsonb)
                      where l.id = ${row.id} and not ${LEAD_HAS_EMAIL_SQL}`.execute(trx);
                if (!Number(u.numAffectedRows ?? 0)) return;
                stat.written++;
                await trx
                  .insertInto("lead_provenance")
                  .values([
                    { lead_id: row.id, field: "email", value: c.email, source: "contact_search", matched_entity: JSON.stringify({ engine, query, url: c.evidence.url ?? null, seenIn: c.seen.seenIn }), confidence: null },
                    { lead_id: row.id, field: "contact_evidence", value: `${c.email} — ${c.evidence.kind}`, source: "contact_evidence", matched_entity: JSON.stringify({ url: c.evidence.url ?? null, kind: c.evidence.kind }), confidence: null },
                  ])
                  .execute();
              });
            } else {
              await sql`update lead set raw = jsonb_set(raw, '{contactSearchTried}', ${JSON.stringify(tried)}::jsonb) where id = ${row.id}`.execute(db);
            }
          }
        }
        await sleep(ENGINE_GAP_MS[engine] * (1 + Math.random()));
      }
      // Phase 2: the evidence queries, after the supply's, on the same tab and gap; never after a block.
      for (const row of evByEngine.get(engine) ?? []) {
        if (Date.now() >= until || blockedNow.has(engine)) break;
        const lead = evidenceLeadFromRaw(row.name, row.lat, row.lng, row.raw);
        const email = normEmail(lead.email);
        const hl = row.iso2.toLowerCase();
        const at = new Date().toISOString();
        let out: Awaited<ReturnType<typeof searchContacts>> | null = null;
        const search: Searcher = async (q) => {
          out = await searchContacts(engine, q, { hl, gl: row.iso2, locale: `${hl}-${row.iso2}`, consentTexts: lexList(row.iso2, "chainConsentRejectText") });
          return out.kind === "ok" ? out.blocks.flatMap((b) => (b.link ? [{ link: b.link, title: "", snippet: b.text }] : [])) : [];
        };
        const ev = await findContactEvidence(lead, fetchPage, search, new Date()).catch((e: Error) => (console.error(`hiba ${row.id.slice(0, 8)}: ${e.message}`), null));
        // An exact address query is often genuinely empty (an unknown mailbox): this phase's empty pages are no
        // soft-block signal, only the supply phase's name queries are.
        const res = out as Awaited<ReturnType<typeof searchContacts>> | null;
        if (res) evStat.searched++;
        if (res?.kind === "blocked") {
          stat.blocked++;
          blockedNow.add(engine);
          console.log(`⛔ ${engine} BLOKKOL (${res.why}) a bizonyíték-szakaszban (${row.id.slice(0, 8)}) — ma nem keresek vele többet`);
        }
        if (ev) evStat.proven++;
        console.log(`${ev ? "✅ igazolt" : "· nincs bizonyíték"} [bizonyíték ${engine}] ${row.id.slice(0, 8)} ${lead.name} (${lead.city ?? "-"}) ${email}${ev ? ` — ${ev.kind} ${ev.url ?? ""}` : ""}`);
        // The marker counts toward the day's cap only when a query ran (engine set).
        const marker = {
          at,
          email,
          engine: res ? engine : null,
          ...(res?.kind === "blocked" ? { blocked: true, why: res.why } : {}),
          ...(res?.kind === "error" ? { error: res.why } : {}),
          ...(ev ? { proven: true } : {}),
        };
        if (!dry) {
          await db.transaction().execute(async (trx) => {
            await sql`update lead set raw = jsonb_set(raw, '{contactEvidenceSearchTried}', ${JSON.stringify(marker)}::jsonb) where id = ${row.id}`.execute(trx);
            if (!ev) return;
            // Only while the address is still the one judged.
            const u = await sql`update lead set raw = jsonb_set(raw, '{contactEvidence}', ${JSON.stringify(ev)}::jsonb)
                  where id = ${row.id} and lower(btrim(raw->>'email')) = ${email}`.execute(trx);
            if (!Number(u.numAffectedRows ?? 0)) return;
            await trx
              .insertInto("lead_provenance")
              .values({ lead_id: row.id, field: "contact_evidence", value: `${ev.email} — ${ev.kind}`, source: "contact_evidence", matched_entity: JSON.stringify({ url: ev.url ?? null, kind: ev.kind, engine }), confidence: null })
              .execute();
          });
        }
        if (res?.kind === "blocked") break;
        if (res) await sleep(ENGINE_GAP_MS[engine] * (1 + Math.random()));
      }
    }),
  );
  await closeContactSearch();
  console.log(`[contact-search] bizonyíték-szakasz: ${evStat.searched} keresés, ${evStat.proven} igazolt cím${dry ? " (dry: írás nélkül)" : ""}`);
  console.log(
    `[contact-search] ${stat.searched} keresés (${stat.blocked} blokk, ${stat.errors} hiba), ${stat.proven} igazolt cím (${stat.shared} közös, nem írva), ${dry ? "dry: írás nélkül" : `${stat.written} beírva`}`,
  );
  await db.destroy();
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
