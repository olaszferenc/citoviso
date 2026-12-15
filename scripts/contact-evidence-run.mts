// Find POSITIVE EVIDENCE for the contact of every lead waiting for the owner's approval page
// (src/scraper/contactEvidence.ts, ADR-0539). Run by citoviso-contact-evidence.timer every 20 min.
//
// Picks the leads whose plan waits in the approval chain (outreach_dispatch held with a chain-wait
// note, the plan approved, an e-mail on the lead) and whose CURRENT e-mail has no evidence yet, in two
// passes:
//   1. BACKFILL — every lead never looked at for its current address, and every lead whose stored
//      evidence is a name-bearing mailbox judged by an older rule (NAMED_MAILBOX_RULE; taken back when
//      it no longer holds), no web search, 8 at a time, no
//      count limit (a time budget, BACKFILL_SECS; the next run goes on). The approval page holds a lead
//      back only once it was looked at (contactUnproven), so this pass is what switches the gate on, lead
//      by lead — prod 2026-12-02: the first deploy held every lead with no stored evidence, the page
//      showed 0. The first run after a deploy (GATE 6 starts the timer) is the backfill.
//   2. RETRY — at most LIMIT leads whose last look is older than RETRY_HOURS, or (while the run has
//      web searches left) not yet searched, one at a time.
// For each: stored evidence, the own
// website, the same lodging's portal pages, and — at most CONTACT_EVIDENCE_SEARCHES per run, once
// per address — the open web for the exact address. Found → raw.contactEvidence + a lead_provenance
// row (field contact_evidence); not found → raw.contactEvidenceTried. Sends nothing; the approval page
// holds a lead back only once it was looked at without evidence (contactUnproven).
//
// --backfill: pass 1 only (by hand, e.g. right after a deploy).
//
// Usage: npx tsx scripts/contact-evidence-run.mts [--dry] [--backfill] [--limit N]
import { agencyLead } from "../src/scraper/contactEvidence.js";
import { relayFetcher } from "../src/scraper/fetchRelay.js";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { APPROVAL_PENDING_NOTE, CHAIN_WAIT_NOTES } from "../src/outreach/mockQaReview.js";
import { isTestLeadName } from "../src/outreach/ownerTestPhone.js";
import { CONTACT_HOLD_PREFIX, contactHoldDecision, type ContactHoldRow } from "../src/outreach/contactHold.js";
import { FREEMAIL } from "../src/scraper/contactLedger.js";
import { isPortalHost } from "../src/scraper/qualify.js";
import {
  CONTRA_RULE,
  contradictingMailbox,
  evidenceLeadFromRaw,
  foreignCountryDomain,
  findContactEvidence,
  httpFetcher,
  NAMED_MAILBOX_LOOSENED,
  NAMED_MAILBOX_RULE,
  namedDomainOf,
  hostOf,
  siteOf,
  normEmail,
  ownWebsite,
  placeholderMailbox,
  publicDomainOf,
  RETRY_HOURS,
  tradeMailboxWord,
  ADDRESS_RULE,
  OWN_SITE_TIE_RULE,
  HIDDEN_RULE,
  PERSON_RULE,
  personNamedPoint,
  TRADE_RULE,
  tradeSectionPage,
  type MapsPoint,
  CROSS_TOWN_RULE,
  crossTownWhy,
  leadPostalAddress,
  postalAddresses,
  NAMED_SITE_RULE,
  catalogueSites,
  onCatalogueSite,
  crossTownNameWords,
  mailboxHouseNumber,
  type CrossTown,
  cleanEmailAddress,
  validEmailSyntax,
  mailboxDefect,
  domainNamesLodging,
  type ContactEvidence,
  type Searcher,
} from "../src/scraper/contactEvidence.js";
import { webSearch, webSearchAvailable } from "../src/scraper/sources/webSearch.js";

const dry = process.argv.includes("--dry");
const backfill = process.argv.includes("--backfill");
const li = process.argv.indexOf("--limit");
const LIMIT = li > 0 ? Number(process.argv[li + 1]) : Number(process.env.CONTACT_EVIDENCE_LIMIT ?? 40);
const SEARCHES = Number(process.env.CONTACT_EVIDENCE_SEARCHES ?? 8);
/**
 * After this many looks at the same address without evidence — and once it had its one web search (prod
 * 2026-12-03: 303 of the first 344 hand-backs were never searched, the search verifies ~25%) — the lead is HANDED BACK to the contact
 * station's supply (futószalag rule 2, coordinator 2026-12-02 night): raw.contactEvidenceTried.handback
 * = { at, reason, email }. The retry pass skips it (prod 2026-12-02: 40 retries a run verified 0–2 — the
 * same search over the same address); cit97b73b2b's discoverer (scripts/contact-discover-run.mts) looks
 * for ANOTHER address of the lodging, and a new address is judged by pass 1 at once. Never a final note:
 * a new address, or a rule change (staleNamed), brings the lead back.
 */
const HANDBACK_AFTER = Number(process.env.CONTACT_EVIDENCE_HANDBACK_AFTER ?? 2);
/** Pass 3 (upstream): the run ends its looks this long after its start (the unit's TimeoutStartSec is 900 s). */
const RUN_SECS = Number(process.env.CONTACT_EVIDENCE_RUN_SECS ?? 780);
/** Pass 3: at most this many upstream leads a run. */
const UPSTREAM_LIMIT = Number(process.env.CONTACT_EVIDENCE_UPSTREAM_LIMIT ?? 600);
/** Pass 1's time budget: the unit's TimeoutStartSec is 900 s, pass 2 needs the rest. */
const BACKFILL_SECS = Number(process.env.CONTACT_EVIDENCE_BACKFILL_SECS ?? 600);

/**
 * Judged by an older name-bearing-mailbox rule (SQL, on alias `a`): a stored named_mailbox evidence (it may no
 * longer hold), or a look without evidence (it may hold now — rule 3 loosened rule 2, which had taken back 135).
 */
const staleNamed = (a: string) =>
  sql`((coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'kind', '') = 'named_mailbox'
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidence'->>'rule')::int, 1) < ${NAMED_MAILBOX_RULE}
        and ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email')))
    or (coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email', '') <> lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and ${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'rule')::int, 1) < ${NAMED_MAILBOX_LOOSENED}))`;

// A contradicting address's evidence judged by an older contradiction rule (CONTRA_RULE): judged again in pass 1
// (kept only for a contradicting address — the JS filter below; a page naming the OTHER lodging no longer counts; rule 3:
// another lodging type under a shared brand, whatever the evidence's kind).
// Rule 4: own_site too — a domain-named address shown on its own (namesake's) site is judged again.
const STALE_CONTRA_KINDS: ReadonlySet<string> = new Set(["portal", "own_domain", "own_site", "named_mailbox", "named_web", "named_site"]);
const staleContra = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'kind', '') in ('portal', 'own_domain', 'own_site', 'named_mailbox', 'named_web', 'named_site')
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidence'->>'contraRule')::int, 1) < ${CONTRA_RULE}
        and ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email')))`;

// ADDRESS_RULE (coordinator 2026-12-05: otthon@pannonmento.hu): a third party's page evidence (portal / named_web) judged
// before the address rule is judged again — its stored page is read again (findEvidence), no search spent on it.
// Rule 2 (recepcio@centralvendeghaz.hu on „Central Studio Apartment”): an own_domain evidence judged before it comes back
// too — in JS only the one read off the lead's website (the address's own domain as the site); one read on the lead's
// own website is stamped with the rule unread (rule 2 changed nothing there; the gates hold a single everyday name's
// until then: contradictionHold). Portal / named_web: rule 1 is enough.
// Rule 3 (borostyan-panzio.hu → Debrecen): a portal / named_web evidence of an address on a domain naming the lodging
// is judged again (its domain's home is read); any other one judged before it is stamped unread.
const RESTAMP_KINDS: ReadonlySet<string> = new Set(["own_domain", "portal", "named_web"]);
const staleAddr = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'kind', '') in ('portal', 'named_web', 'own_domain')
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidence'->>'addrRule')::int, 0) < ${ADDRESS_RULE}
        and ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email')))`;
/** Does a stored evidence come back under the address rule (staleAddr, with its JS part)? */
function addrStale(ev: { email?: string; kind?: string; url?: string; addrRule?: number } | undefined, raw: Record<string, unknown>, who: { name: string; city?: string | null; country?: string | null }): boolean {
  if (!ev || normEmail(ev.email) !== normEmail(raw.email as string)) return false;
  const rule = Number(ev.addrRule ?? 0);
  if (rule >= ADDRESS_RULE) return false;
  const email = normEmail(raw.email as string);
  const domain = email.slice(email.lastIndexOf("@") + 1);
  if (["portal", "named_web"].includes(ev.kind ?? "")) {
    // Rule 1 not yet applied: the page is read again; rule 3: only for a domain naming the lodging.
    // Rule 4: every third party's page is read again (townNearAddress, siteContactPage, the labelled address).
    // Rule 6: every third party's page is read again (the third-party name rule, townPageTies).
    // Rule 7: only a lead whose own address is in a bare form (leadPostalAddress, not postalAddresses) — the rest is stamped.
    if (rule >= 6) return !postalAddresses((raw.address as string) ?? "").length && !!leadPostalAddress(raw.address as string, (raw.city as string) ?? null);
    return rule < 6 || (!FREEMAIL.test(`@${domain}`) && !publicDomainOf(email) && domainNamesLodging(domain, who as Parameters<typeof domainNamesLodging>[1], false, true));
  }
  // (own_domain: rule 7 changed nothing there — stamped)
  if (ev.kind !== "own_domain" || rule >= 6) return false;
  const site = ownWebsite(raw.website as string | null, who.name) ? siteOf(hostOf(raw.website as string)) : "";
  return !!ev.url && siteOf(hostOf(ev.url)) !== site;
}

// CROSS_TOWN_RULE: a named_mailbox evidence not yet set against the other settlements' leads (the gates hold it, so it
// must reach the runner's pre-pass — 12-07: it was held but never selected).
const staleCross = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'kind', '') = 'named_mailbox'
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidence'->>'crossRule')::int, 0) < ${CROSS_TOWN_RULE}
        and ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email')))`;
// NAMED_SITE_RULE (QA-3 12-07, Hajós Ház): a named_site evidence judged before the own site's other address was looked at.
const staleSite = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'kind', '') = 'named_site'
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidence'->>'siteRule')::int, 0) < ${NAMED_SITE_RULE}
        and ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email')))`;

// CONTRA_RULE 5: a domain-named address's evidence of these kinds is judged again by the town rule (not portal / maps / named_web).
const NAMED_DOMAIN_REJUDGE_KINDS: ReadonlySet<string> = new Set(["own_site", "own_domain", "named_mailbox", "named_site"]);
// On a refused page (403 / 5xx / timeout) a stored evidence that SAW the address stays; a name-based one never
// (coordinator 2026-12-04: named_mailbox, named_site, own_domain — its no-read form cannot be told apart — do not).
// A third party's page (portal, named_web) that refuses us proves nothing any more — an unread page is no evidence
// (coordinator 2026-12-05: Apartman Balaton's portal evidence stood unread while the address was gone from the page).
const KEEP_ON_BLOCK_KINDS: ReadonlySet<string> = new Set(["own_site", "maps"]);
// A look without evidence judged by an older contradiction rule (SQL candidates; kept for domain-named addresses in JS).
const staleTried = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email', '') <> lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and ${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'contra')::int, 1) < ${CONTRA_RULE})`;

// A curator / Facebook source page for the current address that the last look did not read (HR-A 2026-12-05: a handed
// back, searched lead never came back when the console brought a new source URL for the same address, so the saved
// source was dead). The look records the source URLs it had (contactEvidenceTried.sources); a look before that field
// counts a source first seen on or after its day.
const staleSource = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email', '') <> lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and ${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(${sql.ref(`${a}.raw`)}->'contacts') = 'array' then ${sql.ref(`${a}.raw`)}->'contacts' else '[]'::jsonb end) c
                     where c->>'kind' = 'email' and c->>'source' in ('curator', 'facebook') and coalesce(c->>'sourceUrl', '') <> ''
                       and lower(btrim(c->>'value')) = lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
                       and case when ${sql.ref(`${a}.raw`)}->'contactEvidenceTried' ? 'sources'
                                then not (${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->'sources' ? (c->>'sourceUrl'))
                                else coalesce(c->>'firstSeen', '') >= left(${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'at', 10) end))`;

/** The curator / Facebook source URLs a look had for the address (staleSource). */
function sourceUrlsOf(raw: Record<string, unknown>, email: string): string[] {
  const cs = Array.isArray(raw.contacts) ? (raw.contacts as { kind?: string; source?: string; sourceUrl?: string; value?: string }[]) : [];
  return [...new Set(cs.filter((c) => c.kind === "email" && (c.source === "curator" || c.source === "facebook") && !!c.sourceUrl && normEmail(c.value) === email).map((c) => c.sourceUrl!))];
}

// A look WITHOUT evidence made under an older rule set (the name, contradiction or address rule's version — a handed-back
// lead too): looked at again, oldest first, as many as the run's time budget takes (cit97b73b2b 2026-12-05: 315 waiting
// leads judged at rule 3–5 never came back; today's code proves ~60% of them by the name alone, dev 89 of 150).
const staleStamp = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email', '') <> lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and ${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and (coalesce((${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'rule')::int, 1) < ${NAMED_MAILBOX_RULE}
             or coalesce((${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'contra')::int, 1) < ${CONTRA_RULE}
             or coalesce((${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'addr')::int, 0) < ${ADDRESS_RULE}))`;
// An own_site evidence read off a page that listed three or more other domains' addresses (the ledger shows them):
// judged again under the list rule (foreignAddressList, coordinator 12-05).
const staleList = (a: string) =>
  sql`(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'kind' = 'own_site'
        and ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidence'->>'listRule')::int, 0) < 1
        and (select count(distinct lower(split_part(c->>'value', '@', 2))) from jsonb_array_elements(case when jsonb_typeof(${sql.ref(`${a}.raw`)}->'contacts') = 'array' then ${sql.ref(`${a}.raw`)}->'contacts' else '[]'::jsonb end) c
              where c->>'kind' = 'email' and c->>'source' = 'own_site' and c->>'sourceUrl' = ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'url') >= 3)`;
// An own_site / own_domain evidence judged before the own-site tie (OWN_SITE_TIE_RULE: lodging words AND the lead's
// address, phone or whole name on the site — QA-2 12-05, pannonianyp.hu) is judged again.
// coalesce: with no contactEvidence the test is NULL, and `not NULL` dropped every row from the retry pass (prod 12-11:
// „ismétlés: 0 lead” in every run since the rule came in, 459 rows unretried for 2–5 days)
const staleTie = (a: string) =>
  sql`coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'kind' in ('own_site', 'own_domain')
        and ${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email' = lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidence'->>'tieRule')::int, 0) < ${OWN_SITE_TIE_RULE}, false)`;
// The agencies' listing hosts (contactEvidence.agencyLead) for the SQL pre-filter; the JS test decides.
const AGENCY_SQL_RE = "(interhome|novasol|e-?domizil|belvilla|casamundo|dansommer|atraveo|holidu|hometogo|fewo-direkt|vrbo|homeaway|tuivillas|villaforyou)\\.";
/** The last portal evidence of this address in the ledger, if a take-back of it followed (HIDDEN_RULE). */
async function revokedPortalFromLedger(leadId: string, email: string): Promise<{ email: string; url: string | null; at: string } | null> {
  if (!email.includes("@")) return null;
  const rows = (
    await sql<{ value: string; at: Date; m: unknown }>`select value, observed_at as at, matched_entity as m from lead_provenance
      where lead_id = ${leadId} and source = 'contact_evidence' and (value like ${`${email} — portal%`} or value like ${`${email} — visszavonva (portal%`})
      order by observed_at desc limit 20`.execute(db)
  ).rows;
  if (!rows.length || !rows[0]!.value.includes("visszavonva")) return null;
  const read = rows.find((x) => !x.value.includes("visszavonva"));
  if (!read) return null;
  const m = typeof read.m === "string" ? (JSON.parse(read.m) as { url?: string }) : ((read.m ?? {}) as { url?: string });
  return { email, url: m.url ?? null, at: new Date(read.at).toISOString() };
}
// A look without evidence after a portal evidence was taken back, not yet judged by the hidden-contact rule (HIDDEN_RULE).
const staleHidden = (a: string) =>
  sql`(coalesce(${sql.ref(`${a}.raw`)}->'contactEvidence'->>'email', '') <> lower(btrim(${sql.ref(`${a}.raw`)}->>'email'))
        and coalesce((${sql.ref(`${a}.raw`)}->'contactEvidenceTried'->>'hidden')::int, 0) < ${HIDDEN_RULE}
        and exists (select 1 from lead_provenance p where p.lead_id = ${sql.ref(`${a}.id`)} and p.source = 'contact_evidence'
                      and p.value like lower(btrim(${sql.ref(`${a}.raw`)}->>'email')) || ' — visszavonva (portal%'))`;
/** The Maps point the lead was found as (scout_place), for the person-named rule (personNamedPoint). */
async function mapsPointOf(leadId: string): Promise<MapsPoint | null> {
  const r = (
    await sql<{ category: string | null; rating: number | null; rating_count: number | null; website: string | null }>`select category, rating, rating_count, website
      from scout_place where lead_id = ${leadId} order by updated_at desc limit 1`.execute(db)
  ).rows[0];
  return r ? { category: r.category, rating: r.rating, ratingCount: r.rating_count, website: r.website } : null;
}
/**
 * The other leads the address may belong to (CROSS_TOWN_RULE): those whose raw.email or evidence is this address, and —
 * for a house-numbered address (leanderhaz21@) — the leads whose name carries every name word the address does. The
 * settlement comparison is crossTownWhy's.
 */
let byEmail: Promise<Map<string, { id: string; name: string; city: string | null; address: string | null; lat: number | null; lng: number | null }[]>> | null = null;
/** Every lead by its address and its evidence's address — read once per run (a per-lead scan of the table is slow). */
function leadsByEmail(): Promise<Map<string, { id: string; name: string; city: string | null; address: string | null; lat: number | null; lng: number | null }[]>> {
  byEmail ??= (async () => {
    const m = new Map<string, { id: string; name: string; city: string | null; address: string | null; lat: number | null; lng: number | null }[]>();
    const rows = (
      await sql<{ id: string; name: string; city: string | null; address: string | null; lat: number | null; lng: number | null; email: string | null; ev: string | null }>`select id, name, lat, lng,
          raw->>'city' as city, raw->>'address' as address, lower(btrim(raw->>'email')) as email, raw->'contactEvidence'->>'email' as ev
        from lead where coalesce(raw->>'email', '') <> '' or coalesce(raw->'contactEvidence'->>'email', '') <> ''`.execute(db)
    ).rows;
    for (const r of rows) for (const k of new Set([r.email, normEmail(r.ev)].filter(Boolean) as string[])) m.set(k, [...(m.get(k) ?? []), r]);
    return m;
  })();
  return byEmail;
}
let catalogue: Promise<Set<string>> | null = null;
/** The catalogue sites (catalogueSites) of the whole lead table: every evidence page and every ledger row's source — read once per run. */
function catalogueSet(): Promise<Set<string>> {
  catalogue ??= (async () => {
    const rows = (
      await sql<{ id: string; name: string; city: string | null; url: string | null }>`select id, name, raw->>'city' as city, raw->'contactEvidence'->>'url' as url from lead
          where coalesce(raw->'contactEvidence'->>'url', '') <> ''
        union all
        select l.id, l.name, l.raw->>'city', c->>'sourceUrl' from lead l, jsonb_array_elements(case when jsonb_typeof(l.raw->'contacts') = 'array' then l.raw->'contacts' else '[]'::jsonb end) c
          where coalesce(c->>'sourceUrl', '') <> ''`.execute(db)
    ).rows;
    const sites = catalogueSites(rows.filter((r) => r.url && !isPortalHost(r.url)).map((r) => ({ leadId: r.id, name: r.name, city: r.city, url: r.url! })));
    console.log(`[contact-evidence] katalógus-oldal (≥5 lead, ≥3 település, egyik nevét sem viseli): ${sites.size}`);
    return sites;
  })();
  return catalogue;
}
async function crossTownOf(leadId: string, lead: { readonly name: string; readonly city?: string | null; readonly email?: string | null }): Promise<CrossTown> {
  const e = normEmail(lead.email);
  if (!e) return { sameEmail: [], namesakes: [] };
  const sameEmail = ((await leadsByEmail()).get(e) ?? []).filter((x) => x.id !== leadId);
  const words = mailboxHouseNumber(e) ? crossTownNameWords(e, { name: lead.name, city: lead.city ?? null }) : [];
  const namesakes = words.length
    ? (
        await sql<{ name: string; city: string | null; address: string | null; lat: number | null; lng: number | null }>`select name, raw->>'city' as city, raw->>'address' as address, lat, lng from lead
          where id <> ${leadId} and ${sql.join(words.map((w) => sql`translate(lower(name), 'áàâäãéèêëíìîïóòôöõőúùûüűýčćšžđ', 'aaaaaeeeeiiiiooooooouuuuuyccszd') like ${`%${w}%`}`), sql` and `)}`.execute(db)
      ).rows
    : [];
  return { sameEmail, namesakes };
}
/** The row waits only for its contact on the way to the owner's page (the reviewer said MEHET): judged first. */
const ownerReady = (a: string) =>
  sql`exists (select 1 from outreach_dispatch d2 where d2.lead_id = ${sql.ref(`${a}.id`)} and d2.status = 'held' and d2.note = ${APPROVAL_PENDING_NOTE})`;
/** JS twin of staleStamp. */
function stampStale(raw: Record<string, unknown>): boolean {
  const t = raw.contactEvidenceTried as { email?: string; rule?: number; contra?: number; addr?: number } | undefined;
  const ev = raw.contactEvidence as { email?: string } | undefined;
  const email = normEmail(raw.email as string);
  if (!t || normEmail(t.email) !== email || (ev && normEmail(ev.email) === email)) return false;
  return Number(t.rule ?? 1) < NAMED_MAILBOX_RULE || Number(t.contra ?? 1) < CONTRA_RULE || Number(t.addr ?? 0) < ADDRESS_RULE;
}

/** JS twin of staleSource for a row already looked at for its current address. */
function newSource(raw: Record<string, unknown>): boolean {
  const email = normEmail(raw.email as string);
  const t = raw.contactEvidenceTried as { at?: string; sources?: string[] } | undefined;
  const cs = Array.isArray(raw.contacts) ? (raw.contacts as { kind?: string; source?: string; sourceUrl?: string; value?: string; firstSeen?: string }[]) : [];
  return cs.some(
    (c) =>
      c.kind === "email" && (c.source === "curator" || c.source === "facebook") && !!c.sourceUrl && normEmail(c.value) === email &&
      (Array.isArray(t?.sources) ? !t!.sources.includes(c.sourceUrl) : (c.firstSeen ?? "") >= (t?.at ?? "").slice(0, 10)),
  );
}

interface Row {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  raw: Record<string, unknown>;
}

/** Why no evidence was found — for the supply's discoverer and the operator (Hungarian). */
function handbackReason(lead: ReturnType<typeof evidenceLeadFromRaw>, searched: boolean): string {
  // Another country's domain than the lead's (foreignCountryDomain): a personal mailbox abroad may be the owner's, so it
  // had its looks and its search like any other before it comes here.
  const foreignTld = foreignCountryDomain(lead.email, lead.country, lead.website);
  if (foreignTld) return `a cím más ország domainjén van (.${foreignTld}), a szállás ${lead.country ?? "-"}-beli, és ${HANDBACK_AFTER} nézés után sem köti forrás hozzá`;
  const domain = lead.email.slice(lead.email.lastIndexOf("@") + 1);
  const free = FREEMAIL.test(`@${domain}`);
  const site = ownWebsite(lead.website, lead.name);
  const parts = [
    `kontakt nem igazolt ${HANDBACK_AFTER} nézés után`,
    free ? "ingyenes postafiók a szállás neve nélkül" : "saját domain, amit sem a honlap, sem a domain neve nem köt a szálláshoz",
    site ? "a saját honlapon nem szerepel" : "nincs saját honlap (portál vagy semmi)",
    searched ? "a nyílt weben sem található" : "webes keresés még nem volt",
  ];
  return parts.join("; ");
}

async function main(): Promise<void> {
  const runStart = Date.now();
  // The 403 / 429 relay (fetchRelay.ts): null without its env — the page is then refused as before.
  const relay = relayFetcher();
  const searchOn = SEARCHES > 0 && webSearchAvailable();
  // A public-body domain's address (publicDomainOf) whose stored evidence was judged before that rule (no
  // contraRule), or a template address's (placeholderMailbox — never evidence): judged again in pass 1 — kept only on its own site, portal page or Maps card, else taken back.
  // The domain test is the gazetteer's, so the candidates (a few columns) are filtered here, not in SQL.
  const stalePublic = (
    await sql<{ id: string; email: string }>`
      select distinct l.id, lower(btrim(l.raw->>'email')) as email
        from outreach_dispatch d
        join lead l on l.id = d.lead_id
        join mock_artifact a on a.id = d.artifact_id
       where ((d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)}))
              or d.status = 'queued'
              or (d.status = 'held' and d.note like ${`${CONTACT_HOLD_PREFIX}%`}))
         and a.status = 'approved'
         and l.raw->'contactEvidence'->>'email' = lower(btrim(l.raw->>'email'))
         and coalesce((l.raw->'contactEvidence'->>'contraRule')::int, 1) < ${CONTRA_RULE}`.execute(db)
  ).rows.filter((r) => publicDomainOf(r.email) || placeholderMailbox(r.email)).map((r) => r.id);
  // Another trade's address (tradeMailboxWord: mjenjacnica, dental …) whose stored evidence is only a name match
  // (named_mailbox / named_site / named_web — the gate holds it): judged again in pass 1, then handed back at once
  // (coordinator 2026-12-05: mjenjacnica.dioklecijan@ sat on a named_site evidence). The words are the lexicons'.
  stalePublic.push(
    ...(
      await sql<{ id: string; email: string; name: string; city: string | null }>`
        select distinct l.id, lower(btrim(l.raw->>'email')) as email, coalesce(l.raw->>'name', l.name) as name, l.raw->>'city' as city
          from outreach_dispatch d
          join lead l on l.id = d.lead_id
          join mock_artifact a on a.id = d.artifact_id
         where ((d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)}))
                or d.status = 'queued'
                or (d.status = 'held' and d.note like ${`${CONTACT_HOLD_PREFIX}%`}))
           and a.status = 'approved'
           and l.raw->'contactEvidence'->>'email' = lower(btrim(l.raw->>'email'))
           and l.raw->'contactEvidence'->>'kind' in ('named_mailbox', 'named_site', 'named_web', 'portal')`.execute(db)
    ).rows
      .filter((r) => !stalePublic.includes(r.id) && tradeMailboxWord(r.email, { name: r.name, city: r.city }))
      .map((r) => r.id),
  );
  // An address with a defect of its own (mailboxDefect: not well-formed, a misspelt provider, a collective lodging
  // domain — coordinator 2026-12-05), whatever its stored evidence: judged again, then handed back at once. One that only
  // carries a link's residue („…@freemail.hu%20n”) is cleaned first (cleanEmailAddress) — a machine rule, the lead keeps
  // the address it was found with, written well.
  const defectRows = (
    await sql<{ id: string; email: string }>`
      select distinct l.id, btrim(l.raw->>'email') as email
        from outreach_dispatch d
        join lead l on l.id = d.lead_id
        join mock_artifact a on a.id = d.artifact_id
       where ((d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)}))
              or d.status = 'queued'
              or (d.status = 'held' and d.note like ${`${CONTACT_HOLD_PREFIX}%`}))
         and a.status = 'approved'
         and coalesce(btrim(l.raw->>'email'), '') <> ''`.execute(db)
  ).rows.filter((r) => !!mailboxDefect(r.email));
  for (const r of defectRows) {
    const clean = cleanEmailAddress(r.email);
    if (clean !== r.email && validEmailSyntax(clean) && !mailboxDefect(clean)) {
      console.log(`· cím normalizálva ${r.id.slice(0, 8)} ${r.email} → ${clean}`);
      if (!dry) {
        await sql`update lead set raw = raw || ${JSON.stringify({ email: clean })}::jsonb where id = ${r.id} and btrim(raw->>'email') = ${r.email}`.execute(db);
        await sql`update prospect set contact_email = ${clean} where lead_id = ${r.id} and email_sent_at is null and btrim(contact_email) = ${r.email}`.execute(db);
      }
      continue;
    }
    if (!stalePublic.includes(r.id)) stalePublic.push(r.id);
  }
  // An address on another country's domain than the lead's (foreignCountryDomain, QA-1 2026-12-12: West City Apartman,
  // Budapest ← info@westcity-apartments.gr) without a current evidence: judged now (the page holds it meanwhile, sharedContactGate),
  // handed back after its looks unless a source ties it. One already handed back for this address is not taken again.
  stalePublic.push(
    ...(
      await sql<{ id: string; email: string; country: string | null; website: string | null }>`
        select distinct l.id, lower(btrim(l.raw->>'email')) as email, l.raw->>'country' as country, l.raw->>'website' as website
          from outreach_dispatch d
          join lead l on l.id = d.lead_id
          join mock_artifact a on a.id = d.artifact_id
         where ((d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)}))
                or d.status = 'queued'
                or (d.status = 'held' and d.note like ${`${CONTACT_HOLD_PREFIX}%`}))
           and a.status = 'approved'
           and coalesce(btrim(l.raw->>'email'), '') <> ''
           and coalesce(l.raw->'contactEvidence'->>'email', '') <> lower(btrim(l.raw->>'email'))
           and coalesce(lower(l.raw->'contactEvidenceTried'->'handback'->>'email'), '') <> lower(btrim(l.raw->>'email'))`.execute(db)
    ).rows
      .filter((r) => !stalePublic.includes(r.id) && foreignCountryDomain(r.email, r.country, r.website))
      .map((r) => r.id),
  );
  const isStalePublic = (a: string) =>
    stalePublic.length ? sql`${sql.ref(`${a}.id`)} in (${sql.join(stalePublic)})` : sql`false`;
  // The rows on the owner's page / in the queue whose proven address is on a catalogue site's domain (catalogueSites).
  const catalogueIds = await (async () => {
    const cat = await catalogueSet();
    if (!cat.size) return [] as string[];
    return (
      await sql<{ id: string; email: string; website: string | null }>`select distinct l.id, lower(btrim(l.raw->>'email')) as email, l.raw->>'website' as website
          from outreach_dispatch d join lead l on l.id = d.lead_id
         where d.status in ('held', 'queued') and l.raw->'contactEvidence'->>'email' = lower(btrim(l.raw->>'email'))`.execute(db)
    ).rows.filter((r) => onCatalogueSite(r.email, r.website, cat)).map((r) => r.id);
  })();
  const onCatalogue = (a: string) => (catalogueIds.length ? sql`${sql.ref(`${a}.id`)} in (${sql.join(catalogueIds)})` : sql`false`);
  const waiting = sql`
        select distinct on (l.id) l.id, l.name, l.lat, l.lng, l.raw
          from outreach_dispatch d
          join lead l on l.id = d.lead_id
          join mock_artifact a on a.id = d.artifact_id
         where ((d.status = 'held' and d.note in (${sql.join(CHAIN_WAIT_NOTES)}))
                -- an approved row on its way, or held here for its contact (contactHold.ts)
                or d.status = 'queued'
                or (d.status = 'held' and d.note like ${`${CONTACT_HOLD_PREFIX}%`}))
           and a.status = 'approved'
           and coalesce(btrim(l.raw->>'email'), '') <> ''
           and (coalesce(l.raw->'contactEvidence'->>'email', '') <> lower(btrim(l.raw->>'email'))
                or ${staleNamed('l')} or ${staleContra('l')} or ${staleAddr('l')} or ${isStalePublic('l')}
                -- every rule's stale evidence must REACH pass 1 (prod 12-06: the own-site tie's, the list rule's and the
                -- agency's were selected in pass 1 but never here — 41 queued own-site evidences stayed unjudged)
                or ${staleTie('l')} or ${staleList('l')} or ${staleHidden('l')}
                or ${staleCross('l')} or ${staleSite('l')} or ${onCatalogue('l')}
                or (coalesce(l.raw->'contactEvidence'->>'kind', 'maps') <> 'maps' and l.raw->>'website' ~* ${AGENCY_SQL_RE}))
         order by l.id`;
  // Pass 1: never looked at for the current address, or a name-bearing mailbox judged by an older rule.
  // own_domain evidence on the lead's own website, judged before ADDRESS_RULE 2: stamped with it, no page read.
  const restamp: string[] = [];
  // A current evidence judged before PERSON_RULE / TRADE_RULE: a person-named point's comes back (its page must show a
  // lodging), so does one resting on a trade section's page (a café's, a winery's — Apartman Škor 12-06); any other is
  // stamped with the rules, no page read.
  const personRejudge = new Set<string>();
  {
    const stalePerson = (
      await sql<Row>`select * from (${waiting}) w
        where coalesce(w.raw->'contactEvidence'->>'email', '') = lower(btrim(w.raw->>'email'))
          and (coalesce((w.raw->'contactEvidence'->>'personRule')::int, 0) < ${PERSON_RULE}
               or coalesce((w.raw->'contactEvidence'->>'tradeRule')::int, 0) < ${TRADE_RULE})`.execute(db)
    ).rows;
    const stampOnly: string[] = [];
    for (const r of stalePerson) {
      const who = { name: (r.raw.name as string) || r.name, city: r.raw.city as string, country: r.raw.country as string, mapsPoint: await mapsPointOf(r.id) };
      const ev = r.raw.contactEvidence as { email?: string; url?: string; kind?: string } | undefined;
      const e = normEmail(ev?.email);
      const srcs = (Array.isArray(r.raw.contacts) ? (r.raw.contacts as { kind?: string; value?: string; sourceUrl?: string }[]) : [])
        .filter((c) => c.kind === "email" && normEmail(c.value) === e && c.sourceUrl).map((c) => c.sourceUrl!);
      const trade = ev?.kind === "own_site" || ev?.kind === "own_domain" ? false : ev?.url ? tradeSectionPage(ev.url) : srcs.length > 0 && srcs.every((u) => tradeSectionPage(u));
      (personNamedPoint(who) || trade ? personRejudge.add(r.id) : stampOnly.push(r.id));
    }
    if (stalePerson.length) console.log(`[contact-evidence] személynév-/vendéglátólap-szabály ${PERSON_RULE}/${TRADE_RULE}: ${personRejudge.size} bizonyíték újranézve, ${stampOnly.length} olvasás nélkül átbélyegezve`);
    if (stampOnly.length && !dry)
      await sql`update lead set raw = jsonb_set(jsonb_set(raw, '{contactEvidence,personRule}', ${String(PERSON_RULE)}::jsonb), '{contactEvidence,tradeRule}', ${String(TRADE_RULE)}::jsonb) where id in (${sql.join(stampOnly)})`.execute(db);
  }
  // CROSS_TOWN_RULE pre-pass: a name evidence not yet set against the other settlements' leads is judged from the DB
  // alone — no page read; only a hit is judged again in full (and handed back), the rest is stamped (coordinator 12-07).
  const crossRejudge = new Set<string>();
  {
    const staleCross = (
      await sql<Row>`select * from (${waiting}) w
        where w.raw->'contactEvidence'->>'kind' = 'named_mailbox'
          and coalesce(w.raw->'contactEvidence'->>'email', '') = lower(btrim(w.raw->>'email'))
          and coalesce((w.raw->'contactEvidence'->>'crossRule')::int, 0) < ${CROSS_TOWN_RULE}`.execute(db)
    ).rows;
    const stampOnly: string[] = [];
    for (const r of staleCross) {
      const lead = evidenceLeadFromRaw(r.name, r.lat, r.lng, r.raw);
      const why = crossTownWhy({ ...lead, crossTown: await crossTownOf(r.id, lead) });
      if (why) {
        crossRejudge.add(r.id);
        console.log(`[contact-evidence] más településű ütközés ${r.id.slice(0, 8)} ${lead.name} (${lead.city ?? "-"}): ${why}`);
      } else stampOnly.push(r.id);
    }
    if (staleCross.length) console.log(`[contact-evidence] más-település szabály ${CROSS_TOWN_RULE}: ${crossRejudge.size} név-alapú bizonyíték újranézve, ${stampOnly.length} olvasás nélkül átbélyegezve`);
    if (stampOnly.length && !dry)
      await sql`update lead set raw = jsonb_set(raw, '{contactEvidence,crossRule}', ${String(CROSS_TOWN_RULE)}::jsonb) where id in (${sql.join(stampOnly)})`.execute(db);
  }
  // Catalogue pre-pass: an evidence for an address on a catalogue site's domain is judged again (and handed back) —
  // from the DB alone, no page read for the others (coordinator 12-07).
  for (const id of catalogueIds) {
    crossRejudge.add(id);
    console.log(`[contact-evidence] katalógus-oldal saját címe ${id.slice(0, 8)}: a futtató újraítéli`);
  }
  // the waiting rows whose portal evidence was taken back and are not yet judged by the hidden-contact rule
  const hiddenCandidates = new Set((await sql<{ id: string }>`select w.id from (${waiting}) w where ${staleHidden('w')}`.execute(db)).rows.map((x) => x.id));
  if (hiddenCandidates.size) console.log(`[contact-evidence] elrejtett portál-kontakt szabály: ${hiddenCandidates.size} visszavont portál-bizonyíték újranézve`);
  const fresh = (
    await sql<Row>`select * from (${waiting}) w
      where coalesce(w.raw->'contactEvidenceTried'->>'email', '') <> lower(btrim(w.raw->>'email'))
         or ${staleTried('w')}
         or ${staleSource('w')}
         or ${staleStamp('w')}
         or ${staleList('w')}
         or ${staleTie('w')}
         or ${staleHidden('w')}
         or ${personRejudge.size ? sql`w.id in (${sql.join([...personRejudge])})` : sql`false`}
         or ${crossRejudge.size ? sql`w.id in (${sql.join([...crossRejudge])})` : sql`false`}
         or ${staleSite('w')}
         or (coalesce(w.raw->'contactEvidence'->>'kind', 'maps') <> 'maps' and w.raw->>'website' ~* ${AGENCY_SQL_RE})
         or ${staleNamed('w')}
         or ${staleContra('w')}
         or ${staleAddr('w')}
         or ${isStalePublic('w')}
      -- every row here is on the owner's page or in the queue, held until judged by today's rules (staleEvidenceWhy): the
      -- never-looked-at and the older name evidence first (a name judgement reads no page), the look-again of a page
      -- without evidence under an older rule set last, the oldest look first (coordinator 12-06)
      -- (a row ready for the owner's page — the reviewer's MEHET, held only for its contact — before every other one,
      -- coordinator 12-06: 371 such rows stood off the page)
      order by ${ownerReady('w')} desc, ${staleStamp('w')} asc, (w.raw->'contactEvidenceTried'->>'at') asc nulls first`.execute(db)
  ).rows.filter((r) => !isTestLeadName(r.name)).filter((r) => {
    // A person-named point's evidence judged before PERSON_RULE comes back.
    if (personRejudge.has(r.id)) return true;
    // …and a name evidence another settlement's lead claims (CROSS_TOWN_RULE).
    if (crossRejudge.has(r.id)) return true;
    // …and a named_site evidence judged before the own site's other address was looked at (NAMED_SITE_RULE).
    { const t = r.raw.contactEvidence as { kind?: string; email?: string; siteRule?: number } | undefined;
      if (t?.kind === "named_site" && normEmail(t.email) === normEmail(r.raw.email as string) && Number(t.siteRule ?? 0) < NAMED_SITE_RULE) return true; }
    // Only the contradicting addresses' stale portal evidence comes back (staleContra); any other stays.
    const ev = r.raw.contactEvidence as { email?: string; kind?: string; contraRule?: number } | undefined;
    const onlyContra =
      !!ev && normEmail(ev.email) === normEmail(r.raw.email as string) && STALE_CONTRA_KINDS.has(ev.kind ?? "") && Number(ev.contraRule ?? 1) < CONTRA_RULE;
    const who = { name: (r.raw.name as string) || r.name, city: r.raw.city as string, country: r.raw.country as string };
    const named = !!namedDomainOf(r.raw.email as string, who);
    // A look without evidence judged by an older contradiction rule comes back only for a domain-named address
    // (CONTRA_RULE 5: rule 4 took back right addresses whose page refused the prod IP).
    const tried = r.raw.contactEvidenceTried as { email?: string; contra?: number } | undefined;
    const fresh1 = normEmail(tried?.email) !== normEmail(r.raw.email as string);
    const onlyTried = !fresh1 && !(!!ev && normEmail(ev.email) === normEmail(r.raw.email as string)) && Number(tried?.contra ?? 1) < CONTRA_RULE;
    // A name evidence of an older name rule always comes back (staleNamed) — whatever the contradiction stamp says
    // (QA-3 12-06: „Frank”'s rule-4 evidence had no contraRule, onlyContra dropped it, 116 queued rows never judged again).
    { const n = r.raw.contactEvidence as { kind?: string; email?: string; rule?: number } | undefined;
      if (n?.kind === "named_mailbox" && normEmail(n.email) === normEmail(r.raw.email as string) && Number(n.rule ?? 1) < NAMED_MAILBOX_RULE) return true; }
    // An agency's holiday home's evidence other than its own card comes back (agencyLead, QA-2 12-05).
    const evA = r.raw.contactEvidence as { email?: string; kind?: string } | undefined;
    if (evA && evA.kind !== "maps" && normEmail(evA.email) === normEmail(r.raw.email as string) && agencyLead({ website: r.raw.website as string | null })) return true;
    // A look without evidence under an older rule set comes back (staleStamp).
    if (stampStale(r.raw)) return true;
    // …and one after a portal take-back, for the hidden-contact rule (staleHidden: the SQL selected it).
    { const tr = r.raw.contactEvidenceTried as { email?: string; hidden?: number } | undefined;
      const evH = r.raw.contactEvidence as { email?: string } | undefined;
      if (normEmail(evH?.email) !== normEmail(r.raw.email as string) && Number(tr?.hidden ?? 0) < HIDDEN_RULE && hiddenCandidates.has(r.id)) return true; }
    // An own_site evidence off a page listing other businesses' addresses comes back (staleList).
    if ((r.raw.contactEvidence as { kind?: string; listRule?: number } | undefined)?.kind === "own_site" && Number((r.raw.contactEvidence as { listRule?: number }).listRule ?? 0) < 1) {
      const evu = (r.raw.contactEvidence as { url?: string }).url;
      const cs = Array.isArray(r.raw.contacts) ? (r.raw.contacts as { kind?: string; source?: string; sourceUrl?: string; value?: string }[]) : [];
      if (new Set(cs.filter((c) => c.kind === "email" && c.source === "own_site" && c.sourceUrl === evu).map((c) => (c.value ?? "").split("@")[1]?.toLowerCase())).size >= 3) return true;
    }
    // An own_site / own_domain evidence judged before the own-site tie comes back (staleTie).
    { const t = r.raw.contactEvidence as { kind?: string; email?: string; tieRule?: number } | undefined;
      if (t && (t.kind === "own_site" || t.kind === "own_domain") && normEmail(t.email) === normEmail(r.raw.email as string) && Number(t.tieRule ?? 0) < OWN_SITE_TIE_RULE) return true; }
    // A source page the last look did not read comes back (staleSource).
    if (!fresh1 && !(!!ev && normEmail(ev.email) === normEmail(r.raw.email as string)) && newSource(r.raw)) return true;
    // A page evidence judged before the address rule comes back (staleAddr).
    if (addrStale(ev as Parameters<typeof addrStale>[0], r.raw, who)) return true;
    // An own_domain evidence that came in only by the SQL part of staleAddr, and its JS part does not bring back, stays.
    const evOwn = ev as { email?: string; kind?: string; addrRule?: number } | undefined;
    // Stamped with the rule whatever else brings it back (an older contradiction rule's portal evidence too — prod
    // 2026-12-05 12:47: 23 freemail portal rows stayed rule 1 and the send gate held them).
    const addrOnly = !!evOwn && normEmail(evOwn.email) === normEmail(r.raw.email as string) && RESTAMP_KINDS.has(evOwn.kind ?? "") && Number(evOwn.addrRule ?? 0) < ADDRESS_RULE;
    if (addrOnly) restamp.push(r.id);
    if (addrOnly && !onlyContra && !stalePublic.includes(r.id)) return false;
    if (onlyTried && !onlyContra) return named || stalePublic.includes(r.id);
    // …and a domain-named address's (namedDomainOf, CONTRA_RULE 4) — its name-based or own-site / own-domain evidence;
    // a portal page or Maps card showing the address is not the town rule's business.
    return (
      !onlyContra ||
      stalePublic.includes(r.id) ||
      !!contradictingMailbox(r.raw.email as string, who) ||
      (named && NAMED_DOMAIN_REJUDGE_KINDS.has(ev?.kind ?? ""))
    );
  });
  if (restamp.length) {
    console.log(`[contact-evidence] címszabály ${ADDRESS_RULE}: ${restamp.length} bizonyíték olvasás nélkül átbélyegezve (a szabály változása nem érinti)`);
    if (!dry)
      await sql`update lead set raw = jsonb_set(raw, '{contactEvidence,addrRule}', ${String(ADDRESS_RULE)}::jsonb)
                 where id in (${sql.join(restamp)}) and raw->'contactEvidence'->>'kind' in ('own_domain', 'portal', 'named_web')`.execute(db);
  }
  // Pass 2: looked at, due again (a lead pass 1 takes — staleTried — is not looked at twice).
  const freshIds = new Set(fresh.map((r) => r.id));
  const due = backfill
    ? []
    : (
        await sql<Row>`select * from (${waiting}) w
          where coalesce(w.raw->'contactEvidenceTried'->>'email', '') = lower(btrim(w.raw->>'email'))
            and not coalesce(${staleNamed('w')}, false)
            and not coalesce(${staleContra('w')}, false)
            and not coalesce(${staleAddr('w')}, false)
            and not coalesce(${isStalePublic('w')}, false)
            and not coalesce(${staleSource('w')}, false)
            and not coalesce(${staleStamp('w')}, false)
            and not coalesce(${staleList('w')}, false)
            and not coalesce(${staleTie('w')}, false)
            and not coalesce(${staleHidden('w')}, false)
            -- pass 1's rows are left out before the limit, not after it (a limit filled by them would leave this pass empty)
            and ${freshIds.size ? sql`w.id not in (${sql.join([...freshIds])})` : sql`true`}
            and (
              -- not handed back: due by age, or not searched yet;
              (coalesce(w.raw->'contactEvidenceTried'->'handback'->>'email', '') <> lower(btrim(w.raw->>'email'))
                and ((w.raw->'contactEvidenceTried'->>'at')::timestamptz < now() - make_interval(hours => ${RETRY_HOURS})
                     or (${searchOn} and coalesce((w.raw->'contactEvidenceTried'->>'searched')::boolean, false) = false)))
              -- handed back before its web search (prod 12-03: 303 of 344): it still gets its one search.
              or (${searchOn} and coalesce((w.raw->'contactEvidenceTried'->>'searched')::boolean, false) = false))
          -- The rows due by age first, oldest first (prod 12-15: the never-searched rows ready for the owner's page matched the
          -- „not searched yet” branch in every run, so the same ~40 were looked at again every 20 minutes — 3–9 times in 3
          -- hours — and 10 rows due by age waited 1–9 days behind them); then the run's few searches go to the addresses
          -- never searched.
          order by ((w.raw->'contactEvidenceTried'->>'at')::timestamptz < now() - make_interval(hours => ${RETRY_HOURS})) desc,
                   ${ownerReady('w')} desc,
                   coalesce((w.raw->'contactEvidenceTried'->>'searched')::boolean, false) asc,
                   (w.raw->'contactEvidenceTried'->>'at') asc
          limit ${LIMIT}`.execute(db)
      ).rows.filter((r) => !isTestLeadName(r.name) && !freshIds.has(r.id));

  let searchesLeft = 0;
  let found = 0;
  let handedBack = 0;
  let next = 0;
  const one = async (r: Row): Promise<void> => {
    const base = evidenceLeadFromRaw(r.name, r.lat, r.lng, r.raw);
    // A portal evidence taken back before contactEvidenceRevoked was kept: its page and read date from the ledger.
    const withPortal = base.revokedPortal ? base : { ...base, revokedPortal: await revokedPortalFromLedger(r.id, normEmail(base.email)) };
    // …and the Maps point it was found as, for the person-named rule (personNamedPoint).
    // …and the other settlements' leads the address may belong to (CROSS_TOWN_RULE).
    const lead = { ...withPortal, mapsPoint: await mapsPointOf(r.id), crossTown: await crossTownOf(r.id, withPortal), catalogueMail: onCatalogueSite(withPortal.email, withPortal.website, await catalogueSet()) };
    const email = normEmail(lead.email);
    const tried = r.raw.contactEvidenceTried as
      | { email?: string; searched?: boolean; looks?: number; handback?: { at: string; reason: string; email: string } }
      | undefined;
    const searchedBefore = normEmail(tried?.email) === email && !!tried?.searched;
    // The open web once per address: a search that found nothing will not find it tomorrow either.
    let searched = false;
    const search: Searcher | null =
      searchesLeft > 0 && !searchedBefore
        ? async (q, lang) => {
            searched = true;
            searchesLeft--;
            return webSearch(q, undefined, undefined, 5, lang);
          }
        : null;
    // Per lead: which URLs refused us (CONTRA_RULE 5) — a refused page decides nothing.
    const blocked = new Set<string>();
    const fetchPage = httpFetcher(12_000, (u) => blocked.add(u), relay ?? undefined);
    const conflicts: string[] = [];
    let elsewhere: { url: string; town: string } | null = null;
    let ownOther: { url: string; email: string } | null = null;
    const ev: ContactEvidence | null = await findContactEvidence(lead, fetchPage, search, new Date(), {
      isBlocked: (u) => blocked.has(u),
      onAddressConflict: (u) => conflicts.push(u),
      onDomainElsewhere: (url, town) => (elsewhere = { url, town }),
      onOwnSiteOther: (url, other) => (ownOther = { url, email: other }),
    });
    // No evidence, but the deciding site (the address's own domain or the lead's website) refused us: a stored evidence
    // that SAW the address stays, stamped with the current rule (not judged again every run).
    const oldEv = r.raw.contactEvidence as ContactEvidence | undefined;
    const sitesOf = new Set([namedDomainOf(email, lead), ownWebsite(lead.website, lead.name) ? siteOf(hostOf(ownWebsite(lead.website, lead.name))) : null].filter(Boolean));
    // …or the page a stored page evidence came from refused us when read again (ADDRESS_RULE).
    const refused = [...blocked].some((u) => sitesOf.has(siteOf(hostOf(u))) || (!!oldEv?.url && u === oldEv.url));
    // An own_domain evidence read off the address's own domain (not the lead's website, not the no-read form) SAW the
    // page: refused when read again under ADDRESS_RULE 2, it stays too.
    const readOwnDomain =
      oldEv?.kind === "own_domain" && !oldEv.unread && !!oldEv.url && blocked.has(oldEv.url) && siteOf(hostOf(oldEv.url)) !== (ownWebsite(lead.website, lead.name) ? siteOf(hostOf(ownWebsite(lead.website, lead.name))) : "");
    if (!ev && refused && oldEv && normEmail(oldEv.email) === email && (KEEP_ON_BLOCK_KINDS.has(oldEv.kind) || readOwnDomain)) {
      console.log(`· olvashatatlan (elutasított oldal), a régi bizonyíték marad ${r.id.slice(0, 8)} ${lead.name} ${email} — ${oldEv.kind}`);
      if (!dry) await sql`update lead set raw = jsonb_set(raw, '{contactEvidence}', ${JSON.stringify({ ...oldEv, contraRule: CONTRA_RULE, addrRule: ADDRESS_RULE, unread: true, tieRule: OWN_SITE_TIE_RULE })}::jsonb) where id = ${r.id}`.execute(db);
      return;
    }
    console.log(`${ev ? "✅ igazolt" : "· nincs bizonyíték"} ${r.id.slice(0, 8)} ${lead.name} (${lead.city ?? "-"}) ${email}${ev ? ` — ${ev.kind} ${ev.url ?? ""}` : searched ? " (webes kereséssel)" : ""}`);
    if (ev) found++;
    if (dry) return;
    if (ev) {
      await db.transaction().execute(async (trx) => {
        // an own_site evidence judged under the list rule is stamped (staleList)
        await sql`update lead set raw = jsonb_set(raw, '{contactEvidence}', ${JSON.stringify(ev.kind === "own_site" || ev.kind === "own_domain" ? { ...ev, ...(ev.kind === "own_site" ? { listRule: 1 } : {}), tieRule: OWN_SITE_TIE_RULE } : ev)}::jsonb) where id = ${r.id}`.execute(trx);
        await trx
          .insertInto("lead_provenance")
          .values({
            lead_id: r.id,
            field: "contact_evidence",
            value: `${ev.email} — ${ev.kind}${ev.hidden ? ` (portál elrejtette, igazolva ${ev.hidden.slice(0, 10)})` : ""}`,
            source: "contact_evidence",
            matched_entity: JSON.stringify({ url: ev.url ?? null, kind: ev.kind }),
            confidence: null,
          })
          .execute();
      });
    } else {
      const nowIso = new Date().toISOString();
      const sameAddress = normEmail(tried?.email) === email;
      const looks = (sameAddress ? (tried?.looks ?? 1) : 0) + 1;
      const keptHandback = sameAddress && normEmail(tried?.handback?.email) === email ? tried!.handback : undefined;
      // An address carrying ANOTHER lodging's name goes back at once: no retry will tie it to this lead.
      const foreignName = contradictingMailbox(email, lead);
      // So does an address on a public body's domain: no web search is spent on it (publicDomainOf).
      const pubDomain = publicDomainOf(email);
      // A domain named after the lodging whose evidence the town rule no longer bears (CONTRA_RULE 4).
      const namedDom = namedDomainOf(email, lead);
      // A template address goes back at once as well: nothing will ever prove it (placeholderMailbox).
      const placeholder = placeholderMailbox(email);
      // And another trade's address (tradeMailboxWord): only its own site / portal page / Maps card ties it, the
      // supply looks for the lodging's own address now.
      const trade = tradeMailboxWord(email, lead);
      // The address itself is defective (mailboxDefect) — not well-formed, a misspelt provider, a collective domain.
      const defect = mailboxDefect(lead.email);
      const away = elsewhere as { url: string; town: string } | null;
      // An address another settlement's lead claims goes back at once too (CROSS_TOWN_RULE).
      const crossTown = crossTownWhy(lead);
      // A catalogue site's own mailbox goes back at once (catalogueSites).
      const catalogueMail = !!lead.catalogueMail;
      const ownAddr = ownOther as { url: string; email: string } | null;
      const handback =
        keptHandback ??
        (defect
          ? { at: nowIso, email, reason: `a cím ${defect}` }
          : ownAddr
            ? { at: nowIso, email, reason: `a szállás saját honlapja (${ownAddr.url}) más címet ad: ${ownAddr.email}` }
          : away
            ? { at: nowIso, email, reason: `a cím domainjének saját oldala (${away.url}) ma egy másik helyé (${away.town}), nem ${lead.city ?? "a lead"} településé` }
          : crossTown
            ? { at: nowIso, email, reason: crossTown }
          : catalogueMail
            ? { at: nowIso, email, reason: "a cím egy szálláskatalógus saját postafiókja (az oldala sok, különböző településű szállás forrása), nem a szállásé" }
          : foreignName
          ? { at: nowIso, email, reason: `a cím egy másik szállás nevét viseli („${foreignName}”), és semmilyen forrás nem köti ehhez a leadhez` }
          : placeholder
            ? { at: nowIso, email, reason: "a cím egy sablon-helyőrző (a honlap mintájában maradt), nem a szállás kontaktja" }
          : pubDomain
            ? { at: nowIso, email, reason: `a cím ${pubDomain} van, és sem a szállás saját oldala, sem a portál-lapja nem mutatja` }
          : trade
            ? { at: nowIso, email, reason: `a cím egy más tevékenységű cím („${trade}”), és sem a szállás saját oldala, sem a portál-lapja nem mutatja` }
          : // The page showing the address gives another postal address in the town (ADDRESS_RULE): another place's
            // address, or the lead's own address is off — either way the supply looks for another address now; the
            // lead's address is never rewritten here (coordinator 2026-12-05).
            conflicts.length
            ? { at: nowIso, email, reason: `a címet mutató oldal (${conflicts[0]}) a településen más postacímet ad, mint a leadé (${lead.address ?? "-"})` }
          : // …otherwise only after the address had its one web search (searches ~25% of these: prod 12-02/03, 39 of
            //   ~153), unless the open web is off.
            looks >= HANDBACK_AFTER && (searched || searchedBefore || !searchOn)
            ? { at: nowIso, email, reason: handbackReason(lead, searched || searchedBefore) }
            : undefined);
      const t = {
        email,
        at: nowIso,
        searched: searched || searchedBefore,
        rule: NAMED_MAILBOX_RULE,
        contra: CONTRA_RULE,
        addr: ADDRESS_RULE,
        hidden: HIDDEN_RULE,
        looks,
        sources: sourceUrlsOf(r.raw, email),
        ...(handback ? { handback } : {}),
      };
      if (handback && !keptHandback) handedBack++;
      const old = r.raw.contactEvidence as { email?: string; kind?: string } | undefined;
      const takeBack = !!old && normEmail(old.email) === email;
      await db.transaction().execute(async (trx) => {
        // A stored evidence that the current rule no longer bears is taken back: the lead is „kontakt nem igazolt”.
        // a taken-back portal evidence is kept aside (contactEvidenceRevoked): its portal may later hide the contact (HIDDEN_RULE)
        const keep = takeBack && old?.kind === "portal" ? JSON.stringify(old) : null;
        await sql`update lead set raw = jsonb_set(case when ${keep}::jsonb is null then raw - 'contactEvidence' else jsonb_set(raw - 'contactEvidence', '{contactEvidenceRevoked}', ${keep}::jsonb) end, '{contactEvidenceTried}', ${JSON.stringify(t)}::jsonb) where id = ${r.id}`.execute(trx);
        if (takeBack) {
          await trx
            .insertInto("lead_provenance")
            .values({
              lead_id: r.id,
              field: "contact_evidence",
              value: `${email} — visszavonva (${old?.kind ?? "?"}, ${pubDomain ? `a cím ${pubDomain} van, a hivatali-domain szabály nem igazolja` : namedDom && !foreignName ? `a cím domainje (${namedDom}) a szállás nevéből van, és egy oldal sem köti a településhez (ellentmondó-cím ${CONTRA_RULE}. szabály)` : `a szabály ${old?.kind === "portal" ? `ellentmondó-cím ${CONTRA_RULE}.` : `${NAMED_MAILBOX_RULE}.`} változata nem igazolja`})`,
              source: "contact_evidence",
              matched_entity: null,
              confidence: null,
            })
            .execute();
        }
      });
    }
  };
  // Pass 1: no search, 8 at a time, within the time budget.
  const until = Date.now() + BACKFILL_SECS * 1000;
  let done1 = 0;
  await Promise.all(
    Array.from({ length: Math.min(8, fresh.length) }, async () => {
      while (next < fresh.length && Date.now() < until) {
        await one(fresh[next++]!);
        done1++;
      }
    }),
  );
  const found1 = found;
  console.log(`[contact-evidence] backfill: ${done1}/${fresh.length} nem nézett vagy újraértékelendő lead, ${found1} igazolt${done1 < fresh.length ? " (időkeret, a következő kör folytatja)" : ""}`);
  // Pass 2: one at a time, the run's web searches.
  searchesLeft = searchOn ? SEARCHES : 0;
  for (const r of due) await one(r);
  console.log(`[contact-evidence] ismétlés: ${due.length} lead, ${found - found1} igazolt${dry ? " (dry: írás nélkül)" : ""}`);
  // Pass 3 — UPSTREAM (coordinator 12-06, kontakt-kereső HU blind sample: 46 of 60 new leads would be proven now, never
  // looked at — the runner saw only the approved rows): every lead with a path to a plan (the chain's own entry rule:
  // enqueueReadyWithoutRow) whose current address was never looked at, those nearest the page first (an approved plan,
  // then a generated one, then none; no_site before outdated). No web search; within what is left of the run's time.
  const upstream = backfill
    ? []
    : (
        await sql<Row>`
          select l.id, l.name, l.lat, l.lng, l.raw
            from lead l
           where l.qualification in ('no_site', 'outdated')
             and l.lifecycle_status <> 'disqualified'
             and l.contact_block_at is null
             and coalesce(btrim(l.raw->>'email'), '') <> ''
             and (l.qualification <> 'no_site' or coalesce(l.raw->'ownSiteCheck'->>'verdict', '') = 'NINCS')
             and not exists (select 1 from outreach_dispatch d where d.lead_id = l.id)
             and coalesce(l.raw->'contactEvidence'->>'email', '') <> lower(btrim(l.raw->>'email'))
             and coalesce(l.raw->'contactEvidenceTried'->>'email', '') <> lower(btrim(l.raw->>'email'))
           order by (select max(case a.status when 'approved' then 2 when 'generated' then 1 else 0 end) from mock_artifact a where a.lead_id = l.id) desc nulls last,
                    (l.qualification = 'no_site') desc, l.id
           limit ${UPSTREAM_LIMIT}`.execute(db)
      ).rows.filter((r) => !isTestLeadName(r.name));
  searchesLeft = 0;
  const found2 = found;
  const until3 = runStart + RUN_SECS * 1000;
  let next3 = 0;
  let done3 = 0;
  await Promise.all(
    Array.from({ length: Math.min(8, upstream.length) }, async () => {
      while (next3 < upstream.length && Date.now() < until3) {
        await one(upstream[next3++]!);
        done3++;
      }
    }),
  );
  console.log(`[contact-evidence] tervre jogosult, még nem nézett lead: ${done3}/${upstream.length}, ${found - found2} igazolt${done3 < upstream.length ? " (időkeret, a következő kör folytatja)" : ""}`);
  console.log(`[contact-evidence] visszaküldve az utánpótlásnak (handback): ${handedBack}`);
  // The owner-approved rows: held while the address is unproven, back in the queue once it is (contactHold.ts).
  const rows = (
    await sql<{ id: string; status: string; note: string | null; name: string; city: string | null; country: string | null; email: string | null; ev: ContactHoldRow["evidence"]; tried: string | null }>`
      select d.id, d.status, d.note, l.name, l.raw->>'city' as city, l.raw->>'country' as country, l.raw->>'email' as email,
             l.raw->'contactEvidence' as ev, l.raw->'contactEvidenceTried'->>'email' as tried
        from outreach_dispatch d join lead l on l.id = d.lead_id
       where d.status = 'queued' or (d.status = 'held' and d.note like ${`${CONTACT_HOLD_PREFIX}%`})`.execute(db)
  ).rows.filter((r) => !isTestLeadName(r.name));
  let held = 0;
  let released = 0;
  for (const r of rows) {
    const d = contactHoldDecision({ ...r, evidence: r.ev, triedEmail: r.tried });
    if (!d) continue;
    if (d.to === "held") held++;
    else released++;
    if (dry) continue;
    await db.updateTable("outreach_dispatch").set({ status: d.to, note: d.note }).where("id", "=", r.id).where("status", "=", r.status).execute();
  }
  console.log(`[contact-evidence] jóváhagyott sor kontakt miatt tartva: ${held}, igazolt címmel visszaállt a sorba: ${released}${dry ? " (dry)" : ""}`);
  await db.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
