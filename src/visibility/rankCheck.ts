// GOOGLE-HELYEZÉS HETI MÉRÉSE — the pure rules (owner 2026-12-04, ADR-XXXX; brief
// google-helyezes-heti-meres-igeret-20261204).
//
// The owner's frame: a guest picks a lodging on a portal, then types „{name} {town}” into Google to find it
// directly. Our partners' own site should be the FIRST ORGANIC result for that search — a sponsored ad above
// it is not a place (owner 13:44: „nekem első hely”, his screenshot: one Szallas.hu ad, then dunavibehouse.hu).
// The Search Console average position (2.1 for „duna vibe house”) misleads and is only stored beside it.
//
//   ① organicLinks / rankOfSite — the organic order and the own site's rank (any of its hosts: the platform
//      subdomain and the custom domain).
//   ② storableResults — only a real results page is a measurement: a bot check, an empty page, an error or a
//      disabled search store NOTHING (the next run retries; "not found" is never invented from "could not look").
//   ③ promiseLevel — the letter's measured promise: every live paying client 1st → "first", every one 1–3 →
//      "top3", else null; at least one client, and the latest measurement of each at most 14 days old.
//   ④ auditSeo + fixActions — the automatic fix when the own site is not 1st: what the page lacks (name and town
//      in the <title>, the meta description and the LodgingBusiness JSON-LD; a Google Maps link in the JSON-LD)
//      → re-render the live snapshot (the generator now emits all of them, src/engine/seo.ts); a Search Console
//      target → re-submit the sitemap; the 2nd consecutive miss → one house alert.
// Everything here is pure (no DB, no network) — scripts/rank-check-check.mts --self-test pins it.

import { bigPortalOfHost, type BigPortal } from "../scraper/portalPresence.js";
import type { BrowserSearchStatus } from "../scraper/sources/webSearchBrowser.js";

/** The promise sentence needs a measurement at most this old (brief: „14 napnál nem régebbi”). */
export const RANK_PROMISE_MAX_AGE_DAYS = 14;
/** A site is measured again when its latest stored measurement is older than this (weekly). */
export const RANK_RECHECK_DAYS = 7;
/** The rank the fix rule works toward (owner 13:44: the 1st organic place). */
export const RANK_TARGET = 1;
/** How many organic results are read (Google's first page). */
export const RANK_DEPTH = 10;

/**
 * A client the rank promise does not speak for: a "[TESZT]" lead (isTestLeadName's mark) or the Elek park's
 * fixture lodging („ELEK-TESZT Vendégház”, src/elek/park.ts). Pure.
 */
export function isRankTestClient(...names: readonly (string | null | undefined)[]): boolean {
  return names.some((n) => /^\s*\[TESZT\]/.test(n ?? "") || /^\s*ELEK-TESZT\b/.test(n ?? ""));
}

/** The guest's search: „{name} {town}”, the town left off when the name already carries it. */
export function rankQuery(name: string, town: string | null | undefined): string | null {
  const n = (name ?? "").replace(/\s+/g, " ").trim();
  const t = (town ?? "").replace(/\s+/g, " ").trim();
  if (!n || !t) return null;
  return n.toLowerCase().includes(t.toLowerCase()) ? n : `${n} ${t}`;
}

/**
 * The SECONDARY search: the name written together + town („dunavibehouse dömsöd”, the owner's own typing). Stored
 * beside the main one for information; it never decides the promise or the fix (the guest types the real name).
 * Null when the name is one word (the two searches would be the same).
 */
export function compactQuery(name: string, town: string | null | undefined): string | null {
  const main = rankQuery(name, town);
  if (!main) return null;
  const n = name.replace(/\s+/g, " ").trim();
  if (!n.includes(" ")) return null;
  const t = (town ?? "").replace(/\s+/g, " ").trim();
  const joined = n.replace(/\s+/g, "").toLowerCase();
  return main === n ? joined : `${joined} ${t.toLowerCase()}`;
}

const bareHost = (h: string): string => h.trim().toLowerCase().replace(/^www\./, "").replace(/\.$/, "");

function hostOf(url: string): string | null {
  try {
    return bareHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

/** Hosts that are never an organic result: the engine's own pages and Google's ad redirects. */
const NON_ORGANIC_HOST = /(^|\.)(startpage\.com|googleadservices\.com|doubleclick\.net|googlesyndication\.com)$/;
const AD_PATH = /^\/(aclk|pagead)\b/;

/**
 * The organic links of a results page, in order. A row marked sponsored, an ad redirect (Google's /aclk,
 * googleadservices) or a link back to the engine is dropped — it is not a place on the page.
 */
export function organicLinks(rows: readonly { readonly link: string; readonly sponsored?: boolean }[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (r.sponsored) continue;
    let u: URL;
    try {
      u = new URL(r.link);
    } catch {
      continue;
    }
    const h = bareHost(u.hostname);
    if (NON_ORGANIC_HOST.test(h) || (/(^|\.)google\.[a-z.]+$/.test(h) && AD_PATH.test(u.pathname))) continue;
    out.push(r.link);
  }
  return out;
}

export interface RankSummary {
  /** The organic hosts in order, at most RANK_DEPTH. */
  readonly top: string[];
  /** 1-based organic rank of the own site, null = not in the first RANK_DEPTH. */
  readonly ownRank: number | null;
  /** The first big-portal result. */
  readonly firstBig: { readonly portal: BigPortal; readonly rank: number } | null;
}

/** The own site's organic rank among `links` (already organic). `ownHosts` = every host the site answers on. */
export function rankOfSite(links: readonly string[], ownHosts: readonly string[]): RankSummary {
  const own = ownHosts.map(bareHost).filter((h) => h && !bigPortalOfHost(h));
  const top = links
    .map(hostOf)
    .filter((h): h is string => !!h)
    .slice(0, RANK_DEPTH);
  let ownRank: number | null = null;
  let firstBig: RankSummary["firstBig"] = null;
  top.forEach((h, i) => {
    const p = bigPortalOfHost(h);
    if (p && !firstBig) firstBig = { portal: p, rank: i + 1 };
    if (ownRank === null && own.some((o) => h === o || h.endsWith(`.${o}`))) ownRank = i + 1;
  });
  return { top, ownRank, firstBig };
}

/** ② The rows to store, or null: only an `ok` page with at least one organic row is a measurement. */
export function storableResults<R extends { readonly link: string; readonly sponsored?: boolean }>(
  outcome: { readonly status: BrowserSearchStatus; readonly results: readonly R[] },
): string[] | null {
  if (outcome.status !== "ok") return null;
  const links = organicLinks(outcome.results);
  return links.length ? links : null;
}

/** One client's latest stored measurement, as the promise rule reads it. */
export interface LatestRank {
  readonly ownRank: number | null;
  readonly checkedAt: Date;
}

/**
 * ③ The measured promise for the letter and the offer: "first" when every client stands 1st, "top3" when every
 * one stands 1–3, else null. `latest` = one entry per live paying non-test client — a client never measured is
 * passed as null and keeps the sentence out (the promise speaks for EVERY partner). No client → null.
 */
export function promiseLevel(latest: readonly (LatestRank | null)[], now: Date = new Date()): "first" | "top3" | null {
  if (!latest.length) return null;
  const maxAge = RANK_PROMISE_MAX_AGE_DAYS * 86_400_000;
  let allFirst = true;
  for (const r of latest) {
    if (!r || r.ownRank === null || r.ownRank > 3) return null;
    if (now.getTime() - r.checkedAt.getTime() > maxAge) return null;
    if (r.ownRank !== 1) allFirst = false;
  }
  return allFirst ? "first" : "top3";
}

// ── ④ the automatic fix ─────────────────────────────────────────────────────────────────────────────────────

/** What the live page says about the lodging, read from its HTML (auditSeo). */
export interface SeoAudit {
  readonly titleName: boolean;
  readonly titleTown: boolean;
  readonly descName: boolean;
  readonly descTown: boolean;
  readonly ldName: boolean;
  readonly ldTown: boolean;
  readonly ldMap: boolean;
}

const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** Read the page's <title>, meta description and business JSON-LD against the lodging's name and town. Pure. */
export function auditSeo(html: string, name: string, town: string): SeoAudit {
  const n = fold(name);
  const t = fold(town);
  const has = (s: string | null | undefined, w: string): boolean => !!w && !!s && fold(s).includes(w);
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const desc = /<meta\s+name="description"\s+content="([^"]*)"/i.exec(html)?.[1] ?? "";
  let ldName = false;
  let ldTown = false;
  let ldMap = false;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    let node: Record<string, unknown>;
    try {
      node = JSON.parse(m[1]!.replace(/\\u003c/gi, "<")) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (typeof node.name !== "string" || !node.address) continue;
    ldName = ldName || has(node.name, n);
    const loc = (node.address as { addressLocality?: unknown }).addressLocality;
    ldTown = ldTown || (typeof loc === "string" && has(loc, t));
    ldMap = ldMap || (typeof node.hasMap === "string" && /^https:\/\/(www\.)?google\.[a-z.]+\/maps/.test(node.hasMap));
  }
  return { titleName: has(title, n), titleTown: has(title, t), descName: has(desc, n), descTown: has(desc, t), ldName, ldTown, ldMap };
}

/** What the gép does after one measurement. */
export type FixAction = "rerender" | "resubmit" | "alert";

/**
 * The fix rule (one rule for every client, never a per-client swap — CLAUDE.md §2c):
 *  - own site 1st → nothing;
 *  - otherwise: the page lacks any of the audited points → re-render the live snapshot (the generator emits them);
 *    a Search Console target exists → re-submit the sitemap;
 *  - the 2nd consecutive measurement off the 1st place → one house alert (not again while the streak goes on —
 *    `prevMisses` = how many measurements in a row before this one were off the 1st place).
 */
export function fixActions(input: {
  readonly ownRank: number | null;
  readonly prevMisses: number;
  readonly audit: SeoAudit | null;
  readonly hasSearchConsoleTarget: boolean;
}): FixAction[] {
  if (input.ownRank !== null && input.ownRank <= RANK_TARGET) return [];
  const out: FixAction[] = [];
  if (input.audit && Object.values(input.audit).some((v) => !v)) out.push("rerender");
  if (input.hasSearchConsoleTarget) out.push("resubmit");
  if (input.prevMisses === 1) out.push("alert");
  return out;
}

/** The admin line's numbers: this week's and the previous measurement's rank (null = not in the first 10). */
export interface RankLine {
  readonly query: string;
  readonly rank: number | null;
  readonly prevRank: number | null | undefined;
}
