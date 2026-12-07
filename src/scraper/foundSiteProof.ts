// A FOUND SITE IS THE LEAD'S OWN ONLY ON PROOF (coordinator 2026-12-05, Pannonia Vintage Apartment → pannonianyp.hu,
// a pension fund: the domain came from the lead's e-mail, and „Pannonia” in the domain plus the town on the page
// passed as identity). A domain the house FOUND (not the lead's stored website) — from the e-mail domain, the
// honlapcheck verdict (ownSiteCheck) or the presence check's domain guess — is the lead's own site only if the page
//   (1) carries a LODGING signal (the country lexicons' type / lodging words, or a booking / room word), AND
//   (2) names THIS lead by a hard identifier: its phone (in its country's plan), its street WITH the house number,
//       or its FULL name as one phrase.
// A single name word, a street name without the number or the town is never enough. Pure (no network).

import { sql } from "kysely";
import { hasLodgingWord } from "./contactEvidence.js";
import { phoneKey } from "./sources/portalListing.js";
import { textOf } from "./sources/portals/extract.js";

type PhoneRules = Parameters<typeof phoneKey>[1];

/** Bumped when the rule changes: stored proofs of an older rule are judged again (rejudgeFoundSites).
 *  4 (12-07): a one-word full name proves the site only with the lead's town on the page (Leander → a Pákozd namesake). */
export const FOUND_SITE_RULE = 4;

const fold = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[đ]/g, "d").replace(/[^a-z0-9]+/g, " ").trim();

/** Booking / room words beside the lexicons' lodging words (the same list the contact gate uses). */
const BOOKING_WORDS = ["szallas", "foglal", "szoba", "booking", "book now", "room", "accommodation", "smjestaj", "rezerv", "unterkunft", "zimmer", "nocenje", "apartman", "apartment", "sobe"];

export interface FoundSiteLead {
  readonly name: string;
  readonly phone?: string | null;
  readonly address?: string | null;
}

/** The lead's street (its longest word of ≥ 4 letters) and house number, both on the page. */
export function streetWithNumberOn(hay: string, address: string | null | undefined): boolean {
  const a = fold(address ?? "");
  const num = /\b(\d{1,4}[a-z]?)\b/.exec(a)?.[1];
  const street = a.replace(/\d.*$/, "").split(" ").filter((w) => w.length >= 4).sort((x, y) => y.length - x.length)[0];
  if (!num || !street) return false;
  // the number within 40 characters after the street (a street name alone, or a number elsewhere, is not the address)
  for (const m of hay.matchAll(new RegExp(`\\b${street}`, "g"))) {
    const win = hay.slice(m.index ?? 0, (m.index ?? 0) + street.length + 40);
    if (new RegExp(`\\b${num}\\b`).test(win)) return true;
  }
  return false;
}

const CONTACT_LINK = /kapcsolat|elerhetoseg|kontakt|contact|impressum|impresszum|about|rolunk|o-nama|onama|uber-uns/i;

/** Up to `max` same-host links of a page that look like its contact / about page (where the phone and address live). */
export function contactLinks(html: string, pageUrl: string, max = 2): string[] {
  let host: string;
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let abs: URL;
    try {
      abs = new URL(m[1]!, pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(abs.protocol) || abs.hostname.replace(/^www\./, "") !== host) continue;
    const label = fold(textOf(m[2] ?? ""));
    if (!CONTACT_LINK.test(abs.pathname) && !CONTACT_LINK.test(label)) continue;
    const u = abs.toString().split("#")[0]!;
    if (u === pageUrl.split("#")[0] || out.includes(u)) continue;
    out.push(u);
    if (out.length >= max) break;
  }
  return out;
}

// The lodging-type words of a name: spelt many ways, they say nothing of WHICH lodging — the full-name phrase is the name
// without them (the same list as the honlapcheck's azonossag.py, cit97b73b2b 2026-12-06: one rule on all three paths).
const TYPE_WORDS = new Set(
  ("apartman apartmanok apartmanhaz apartment apartments apartmani apartma vendeghaz panzio panzi hotel szalloda szallas villa vila vily " +
    "kuca haz house home holiday guesthouse guest b bnb room rooms sobe studio lakas udulo kulcsoshaz ferienhaus ferienwohnung pension " +
    "pansion penzion camp kemping es and i u a az the").split(" "),
);

/** VAN = the lead's own site · BIZONYTALAN = a lodging page that does not show WHOSE · NINCS = not a lodging page · null = unreadable. */
export type FoundSiteVerdict = "VAN" | "BIZONYTALAN" | "NINCS";

export interface FoundSiteJudgement {
  readonly verdict: FoundSiteVerdict | null;
  readonly why: string;
}

/** A page shorter than this in visible letters proves nothing (an empty / script-only shell). */
export const MIN_READABLE = 300;

/**
 * The common rule (foundSiteStep, presence domain guess, honlapcheck): a readable lodging page, AND the lead's phone, its
 * street with the house number, its full name as a phrase (type words dropped on both sides; ≥ 2 words or one ≥ 6
 * letters), or a domain that spells the full name while the page names the town. Structured data counts (the tags are
 * stripped, not the scripts), the readable floor counts only the visible words.
 */
export function judgeFoundSite(html: string, lead: FoundSiteLead & { readonly city?: string | null }, loc: PhoneRules, url = ""): FoundSiteJudgement {
  const visible = fold(textOf(html));
  if (visible.replace(/ /g, "").length < MIN_READABLE) return { verdict: null, why: "nem olvasható (üres / csak szkript)" };
  const all = fold(html.replace(/<[^>]+>/g, " "));
  if (!hasLodgingWord(all) && !BOOKING_WORDS.some((w) => all.includes(w))) return { verdict: "NINCS", why: "az oldalon nincs szállás-jel (szállás / szoba / foglalás)" };
  const key = phoneKey(lead.phone ?? undefined, loc);
  if (key !== undefined && html.replace(/\D/g, "").includes(key)) return { verdict: "VAN", why: "telefon" };
  if (streetWithNumberOn(all, lead.address)) return { verdict: "VAN", why: "utcacím házszámmal" };
  const cityWords = new Set(fold(lead.city ?? "").split(" ").filter(Boolean));
  const head = (lead.name ?? "").split(/ - |\/\/|\(|,|\|/)[0] ?? "";
  const words = fold(head).split(" ").filter((w) => w && !TYPE_WORDS.has(w) && !cityWords.has(w));
  const phrase = words.join(" ");
  const tt = ` ${all.split(" ").filter((w) => !TYPE_WORDS.has(w)).join(" ")} `;
  // ONE WORD IS A NAME MANY HOUSES SHARE (coordinator 12-07, Leander Vendégház, Keszthely: leandervendeghaz.hu is the
  // LeAnder Vendégház of Pákozd — „leander” alone matched it): a one-word name proves the site only with the lead's town on
  // the page; two or more words stand as before.
  const town0 = fold(lead.city ?? "");
  const townOnPage = town0 !== "" && ` ${all} `.includes(` ${town0} `);
  if (words.length && (words.length >= 2 || (words[0]!.length >= 6 && townOnPage)) && tt.includes(` ${phrase} `)) return { verdict: "VAN", why: "teljes név" };
  let label = "";
  try {
    const host = new URL(url).hostname.replace(/^www\d?\./, "");
    label = host.slice(0, host.lastIndexOf(".")).replace(/[^a-z0-9]/g, "");
  } catch {
    label = "";
  }
  const glued = words.join("");
  const town = fold(lead.city ?? "");
  if (label && glued.length >= 5 && label.includes(glued) && town && ` ${all} `.includes(` ${town} `)) return { verdict: "VAN", why: "domain = teljes név + település" };
  return { verdict: "BIZONYTALAN", why: "az oldalon nincs a lead telefonja, házszámos címe vagy teljes neve" };
}

/** Why a found page is NOT the lead's own site, or null when it is (judgeFoundSite says VAN). */
export function foundSiteUnproven(html: string, lead: FoundSiteLead & { readonly city?: string | null }, loc: PhoneRules, url = ""): string | null {
  const j = judgeFoundSite(html, lead, loc, url);
  return j.verdict === "VAN" ? null : j.why;
}

/**
 * SQL (alias `l`): a „no site” lead whose own site is UNCERTAIN — a lodging page found from its own pointer (e-mail domain,
 * listing card, OSM tag), not shown whose: the honlapcheck's ownSiteCheck or this step's foundSiteRead says BIZONYTALAN
 * (coordinator 2026-12-06). Such a lead is supplied like any other, goes last in the send order (as a modern one) and its
 * letter never claims „no site” (the van_labnyom observation).
 */
export const SITE_UNCERTAIN_SQL = sql<boolean>`(l.qualification = 'no_site' and (coalesce(l.raw->'ownSiteCheck'->>'verdict', '') = 'BIZONYTALAN'
  or coalesce(l.raw->'foundSiteRead'->>'verdict', '') = 'BIZONYTALAN'))`;

/** The same on a lead row read in code. */
export function siteUncertain(qualification: string | null, raw: unknown): boolean {
  const r = (typeof raw === "string" ? JSON.parse(raw) : raw) as { ownSiteCheck?: { verdict?: string }; foundSiteRead?: { verdict?: string } } | null;
  return qualification === "no_site" && (r?.ownSiteCheck?.verdict === "BIZONYTALAN" || r?.foundSiteRead?.verdict === "BIZONYTALAN");
}
