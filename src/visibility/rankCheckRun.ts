// GOOGLE-HELYEZÉS HETI MÉRÉSE — the DB + search side (ADR-0563). The rules are pure in rankCheck.ts; this
// file reads the clients, runs one search per client, stores a SUCCESSFUL measurement and applies the fix rule.
//
//   ⛔ One search per client, through the shared search queue as its FIRST class (ADR-0565: one global hourly
//      budget, backoff after a bot check; Startpage asks for a bot check after ~200–250 queries in a row). A bot check stops the run — nothing is stored for
//      the unsearched clients, the next run (daily timer, a client is due when its latest measurement is older
//      than RANK_RECHECK_DAYS) retries them. An empty page or an error stores nothing either.
//   ⛔ The fix acts only through existing paths: rerenderTenantSnapshot (the generator now emits name + town in
//      the title / description / JSON-LD and the Maps link), the Search Console tick (its target back to
//      pending → it re-submits the sitemap on its next pass) and alertHouse (the house alert path).

import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "kysely";

import { db } from "../db/client.js";
import { PLATFORM_DOMAIN } from "../domains.js";
import { countryConfig, countryOf } from "../country.js";
import { browserSearchOrganic } from "../scraper/sources/webSearchBrowser.js";
import {
  RANK_DEPTH,
  RANK_RECHECK_DAYS,
  RANK_TARGET,
  auditSeo,
  fixActions,
  isRankTestClient,
  rankOfSite,
  compactQuery,
  rankQuery,
  storableResults,
  type FixAction,
  type RankLine,
} from "./rankCheck.js";

/** The pause between two clients' searches (on top of the browser search's own 3 s gap). */
export const RANK_PAUSE_MS = 20_000;
/** The rank check's place in the shared search queue (ADR-0565): first class, and it waits for its slot up to
 *  40 min (the queue's floor is 2 searches/hour = one slot per 30 min). */
const RANK_QUEUE = { priority: "rank", maxWaitMs: 40 * 60_000 } as const;

export interface RankClient {
  readonly siteId: string;
  readonly tenantId: string;
  readonly path: string | null;
  readonly name: string;
  readonly town: string | null;
  readonly country: string | null;
  readonly hosts: string[];
  readonly test: boolean;
  /** A card-less free trial (no subscription): measured weekly too (owner 2026-12-10), but never alerted on and
   *  never part of the letter's promise (searchProof.ts latestClientRanks reads paying clients only). */
  readonly trial: boolean;
  readonly lastCheckedAt: Date | null;
}

/** Every live site with a subscription (paying), with its hosts and its latest measurement time. */
export async function rankClients(): Promise<RankClient[]> {
  const r = await sql<{
    siteId: string;
    tenantId: string;
    path: string | null;
    slug: string | null;
    customDomain: string | null;
    customDomainStatus: string;
    leadName: string | null;
    tenantName: string | null;
    town: string | null;
    country: unknown;
    paying: boolean;
    lastCheckedAt: Date | null;
  }>`
    select s.id as "siteId", s.tenant_id as "tenantId", s.path, s.slug, s.custom_domain as "customDomain",
           s.custom_domain_status as "customDomainStatus", l.name as "leadName", t.display_name as "tenantName",
           l.raw->>'city' as town, l.raw->'country' as country,
           exists(select 1 from subscription x where x.tenant_id = t.id) as paying,
           (select max(c.checked_at) from site_rank_check c where c.site_id = s.id) as "lastCheckedAt"
      from site s
      join tenant t on t.id = s.tenant_id
      left join lead l on l.id = t.lead_id
     where s.status = 'live'
       and (exists(select 1 from subscription x where x.tenant_id = t.id)
            or exists(select 1 from free_trial f where f.tenant_id = t.id and f.status = 'active'))
     order by s.live_at nulls last`.execute(db);
  return r.rows.map((x) => {
    const hosts: string[] = [];
    if (x.slug) hosts.push(`${x.slug.toLowerCase()}.${PLATFORM_DOMAIN}`);
    if (x.customDomain && x.customDomainStatus === "live") hosts.push(x.customDomain.toLowerCase());
    return {
      siteId: x.siteId,
      tenantId: x.tenantId,
      path: x.path,
      name: (x.leadName ?? x.tenantName ?? "").trim(),
      town: x.town,
      country: countryOf({ country: x.country }),
      hosts,
      test: isRankTestClient(x.leadName, x.tenantName),
      trial: !x.paying,
      lastCheckedAt: x.lastCheckedAt ? new Date(x.lastCheckedAt) : null,
    };
  });
}

/** Is the client due for this week's measurement? */
export function isDue(c: Pick<RankClient, "lastCheckedAt">, now: Date): boolean {
  return !c.lastCheckedAt || now.getTime() - c.lastCheckedAt.getTime() >= (RANK_RECHECK_DAYS - 0.5) * 86_400_000;
}

/** The Search Console average position for exactly this query over the last 28 days (impression-weighted), or null. */
export async function gscPosition(siteId: string, query: string): Promise<number | null> {
  const r = await sql<{ p: number | null }>`
    select (sum(position * impressions) / nullif(sum(impressions), 0))::real as p
      from search_console_query
     where site_id = ${siteId} and lower(query) = lower(${query}) and day >= current_date - 28`.execute(db);
  const p = r.rows[0]?.p;
  return p == null ? null : Math.round(Number(p) * 10) / 10;
}

/** How many measurements in a row (newest first) were off the target place. */
async function prevMisses(siteId: string): Promise<number> {
  const rows = await db
    .selectFrom("site_rank_check")
    .select(["own_rank"])
    .where("site_id", "=", siteId)
    .orderBy("checked_at", "desc")
    .limit(5)
    .execute();
  let n = 0;
  for (const r of rows) {
    if (r.own_rank !== null && r.own_rank <= RANK_TARGET) break;
    n++;
  }
  return n;
}

export type ClientOutcome =
  | {
      readonly kind: "measured";
      readonly query: string;
      readonly ownRank: number | null;
      readonly actions: FixAction[];
      readonly gsc: number | null;
      readonly alt: { readonly query: string; readonly ownRank: number | null } | null;
    }
  | { readonly kind: "skipped"; readonly why: string }
  | { readonly kind: "retry"; readonly status: string };

/** One client: search, store, fix. `write` false = search and print only (nothing stored, nothing fixed). */
export async function checkClient(c: RankClient, opts: { write: boolean; alert: (subject: string, text: string) => Promise<unknown> }): Promise<ClientOutcome> {
  const query = rankQuery(c.name, c.town);
  if (!query) return { kind: "skipped", why: "nincs szállásnév vagy település" };
  if (!c.hosts.length) return { kind: "skipped", why: "nincs címe (slug / saját domain)" };
  const cfg = await countryConfig(c.country ?? "HU");
  const outcome = await browserSearchOrganic(query, RANK_DEPTH, cfg?.searchLang ?? "hu", RANK_QUEUE);
  const links = storableResults(outcome);
  if (!links) return { kind: "retry", status: outcome.status };
  const sum = rankOfSite(links, c.hosts);
  const gsc = await gscPosition(c.siteId, query);
  // The secondary search (written together) — information only; a failed one stores nothing for it.
  let alt: { query: string; ownRank: number | null } | null = null;
  const altQ = compactQuery(c.name, c.town);
  if (altQ) {
    await new Promise((r) => setTimeout(r, RANK_PAUSE_MS / 2));
    const altLinks = storableResults(await browserSearchOrganic(altQ, RANK_DEPTH, cfg?.searchLang ?? "hu", RANK_QUEUE));
    if (altLinks) alt = { query: altQ, ownRank: rankOfSite(altLinks, c.hosts).ownRank };
  }

  let audit = null;
  if (c.path && c.town) {
    const html = await readFile(path.resolve(process.cwd(), c.path), "utf8").catch(() => null);
    if (html) audit = auditSeo(html, c.name, c.town);
  }
  const target = await db
    .selectFrom("search_console_target")
    .select(["id"])
    .where("site_id", "=", c.siteId)
    .where("status", "<>", "retired")
    .execute();
  // A trial is fixed the same way (re-render, sitemap re-submit) but never alerted on: a fresh trial site is
  // usually not indexed yet, and the alert is about the paying clients the promise speaks for.
  const actions = fixActions({ ownRank: sum.ownRank, prevMisses: await prevMisses(c.siteId), audit, hasSearchConsoleTarget: target.length > 0 })
    .filter((a) => !(c.trial && a === "alert"));
  if (!opts.write) return { kind: "measured", query, ownRank: sum.ownRank, actions, gsc, alt };

  const done: FixAction[] = [];
  for (const a of actions) {
    try {
      if (a === "rerender") {
        const { rerenderTenantSnapshot } = await import("../tenant/editor.js");
        if (await rerenderTenantSnapshot(c.tenantId, { quietStale: true })) done.push(a);
      } else if (a === "resubmit") {
        // The Search Console tick re-submits a pending target on its next pass (ADR-0415).
        await db
          .updateTable("search_console_target")
          .set({ status: "pending", submitted_hash: null, next_attempt_at: new Date(), updated_at: new Date() })
          .where("site_id", "=", c.siteId)
          .where("status", "<>", "retired")
          .execute();
        done.push(a);
      } else if (a === "alert") {
        await opts.alert(
          `Google-helyezés: „${query}” — a saját oldal két mérés óta nem az első`,
          `A heti mérés (Startpage = Google-találat, organikus sorrend) szerint a(z) ${c.hosts.join(" / ")} oldal ` +
            `${sum.ownRank === null ? `nincs az első ${RANK_DEPTH} találatban` : `a ${sum.ownRank}. helyen áll`} a „${query}” keresésre, ` +
            `és az előző mérésben sem volt első. Előtte: ${sum.top.slice(0, Math.max(0, (sum.ownRank ?? RANK_DEPTH + 1) - 1)).join(", ") || "—"}.\n` +
            `A gép már lépett (oldal újrarenderelése, ha hiányzott valami; sitemap újrabeküldése). ` +
            `Ez a riasztás ugyanerre a sorozatra nem ismétlődik.`,
        );
        done.push(a);
      }
    } catch (e) {
      console.error(`[rank-check] ${c.siteId} ${a} hiba: ${(e as Error).message}`);
    }
  }
  await db
    .insertInto("site_rank_check")
    .values({
      site_id: c.siteId,
      query,
      engine: "google",
      own_rank: sum.ownRank,
      first_big: sum.firstBig ? JSON.stringify(sum.firstBig) : null,
      top: JSON.stringify(sum.top),
      gsc_position: gsc,
      alt_query: alt?.query ?? null,
      alt_own_rank: alt?.ownRank ?? null,
      actions: JSON.stringify(done),
    })
    .execute();
  return { kind: "measured", query, ownRank: sum.ownRank, actions: done, gsc, alt };
}

/** The tenant admin's line: the latest and the previous measurement, or null (never measured). */
export async function rankLineFor(siteId: string): Promise<RankLine | null> {
  const rows = await db
    .selectFrom("site_rank_check")
    .select(["query", "own_rank"])
    .where("site_id", "=", siteId)
    .orderBy("checked_at", "desc")
    .limit(2)
    .execute();
  if (!rows.length) return null;
  return { query: rows[0]!.query, rank: rows[0]!.own_rank, prevRank: rows[1] ? rows[1].own_rank : undefined };
}
