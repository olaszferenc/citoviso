// THE SAME "OWN" PHOTO IN ANOTHER LEAD'S SOURCE (quality coordinator 12-06, QA-3 — reported on Panoráma Vendégház /
// Remetei Vendégház, Mikóháza). A photo taken from the lead's own source (its site, a portal page, its Maps entry) that
// ANOTHER lead's source carries too — the same URL, or the same picture under another URL — is of doubtful attribution:
// a portal mixed two houses up, a neighbour's photo landed on the wrong Maps entry, an agency put one picture on all its
// houses. Such a photo never opens a plan and never fills a section slot (band, contact, feature card) on EITHER lead's
// plan; it may stay in the gallery. Exempt: the two leads are proven to be one owner — a Duplikátumok ruling
// (lead_link same_owner / duplicate, the existing rule of sharedContactGate) or the same phone / e-mail / own website —
// or one PLACE listed twice: the same street address in the same town, or the same name in the same town (the blind look
// of 12-06: of the 17 lead pairs the sweep found, 11 were one house in two rows — „Anna Üdülőház” twice in Balatonberény,
// „Erdőfi Major” / „Erdőfi Major vendégház”, „Lila Central” / „Lelle Centrál” at Kossuth u. 49 — the photo is the place's).
//
// THE MATCH, measured 12-06 on prod (read-only, the 145 675 photos of the live plans, 33 232 fingerprints):
//   · the same URL (sizelessPhotoKey: the size segment of a portal's path does not make another picture),
//   · or a dHash (photoHash.ts) at most CROSS_LEAD_BITS apart. Looked at by eye: 0–2 bits were the same picture every
//     time; from 3 bits two different sunsets over the sea matched, at 5–7 a sauna in Mikóháza matched a Croatian
//     apartment. The generator's own NEAR_DUP_BITS (12) is for the photos of ONE lead, not for 70 000 pictures of 5 850.
//
// WHERE (one predicate, three places): the generator's curation (photoCurate.curateMockPhotos — no hero, no slot),
// the stored plans (mockRefresh.markCrossLeadPlans — the waiting and the sent plans showing such a photo are
// re-rendered, the owner's Mehet carried as with the banner swap), and the render gate (the opening, mockRenderGate).
//
// The index is built from the live plans (mock_artifact, not rejected) once per CROSS_LEAD_TTL_MS per process (~1 s on
// prod). A lead without a plan yet is not in it: its photos meet the rule when its first plan is made.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { sizelessPhotoKey } from "../engine/samePicture.js";
import { isTestLeadName } from "../outreach/ownerTestPhone.js";
import { isPortalHost, isPortalMailDomain } from "../scraper/qualify.js";

/** dHash bits at most which two photos of two leads are the same picture (see the measurement above). */
export const CROSS_LEAD_BITS = 2;
/** The rule's version: a stored plan looked at under an older one is looked at again (mockRefresh.markCrossLeadPlans). */
export const CROSS_LEAD_RULES = 1;
/** How long a process keeps the index. */
export const CROSS_LEAD_TTL_MS = 15 * 60_000;

/** One lead's identity for the same-owner exemption. */
export interface LeadIdentity {
  readonly test: boolean;
  readonly phone?: string;
  readonly email?: string;
  readonly site?: string;
  /** town + street + house number (addressKey). */
  readonly place?: string;
  /** town + the name without its generic words (nameKey). */
  readonly name?: string;
}

/** The photos of every live plan, by URL and by fingerprint, with the leads that carry them. */
export interface CrossLeadIndex {
  readonly byUrl: ReadonlyMap<string, ReadonlySet<string>>;
  readonly hashes: readonly string[];
  readonly hashLeads: readonly ReadonlySet<string>[];
  /**
   * 4 chunks of 16 bits: two hashes ≤ CROSS_LEAD_BITS (2) apart differ in at most 2 chunks, so among ANY 3 chunks at
   * least one is equal — the 3 smallest buckets of a hash hold every candidate. (8-bit bands were tried first: the
   * low-texture pictures crowd a few byte values, a sweep of the 18 215 plans took 100 s on prod.)
   */
  readonly bands: readonly ReadonlyMap<string, readonly number[]>[];
  readonly who: ReadonlyMap<string, LeadIdentity>;
  /** "a|b" (both orders) of the lead pairs a Duplikátumok ruling made one owner. */
  readonly linked: ReadonlySet<string>;
}

/** A photo's URL key: the portal size segment (sizelessPhotoKey) and a Google photo's size suffix („=w1200-h800”) off. Pure. */
export function photoUrlKey(url: string): string {
  return sizelessPhotoKey(url).replace(/=[swh]\d[\w-]*$/, "");
}

/** The last 9 digits of a phone (06 / +36 / 0036 prefixes fall away), or undefined. Pure. */
export function phoneKey(raw: unknown): string | undefined {
  const d = String(raw ?? "").replace(/\D/g, "");
  return d.length >= 8 ? d.slice(-9) : undefined;
}

/** The lead's own website host (a portal page is nobody's own site), or undefined. Pure apart from the portal list. */
export function ownSiteKey(raw: unknown): string | undefined {
  const s = String(raw ?? "").trim();
  if (!s) return undefined;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (isPortalHost(u.href)) return undefined;
    return u.hostname.toLowerCase().replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
}

/** The lead's e-mail when it is not a portal's mailbox, or undefined. */
export function ownMailKey(raw: unknown): string | undefined {
  const m = String(raw ?? "").trim().toLowerCase();
  const at = m.lastIndexOf("@");
  if (at < 1 || isPortalMailDomain(m.slice(at + 1))) return undefined;
  return m;
}

/** Lower case, no accents, letters and digits only as space-separated words. Pure. */
export function fold(raw: unknown): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * The street address as a key: town + the street's first word + the house number („Hősök utca 6” = „Hősök u. 6”,
 * „Balatonberény, Árpád u. 9, 8649 Hungary” → balatonbereny|arpad|9). Undefined without a town or a numbered street. Pure.
 */
export function addressKey(address: unknown, city: unknown): string | undefined {
  const town = fold(city);
  if (!town) return undefined;
  for (const seg of String(address ?? "").split(",")) {
    const words = fold(seg).split(" ").filter(Boolean);
    // a postal code opening the segment („8649 Balatonberény”) is not a street
    while (words.length && /^\d{4,5}$/.test(words[0]!)) words.shift();
    const at = words.findIndex((w, i) => i > 0 && /^\d{1,4}$/.test(w));
    if (at < 1 || /^\d/.test(words[0]!) || words[0] === town) continue;
    return `${town}|${words[0]}|${words[at]}`;
  }
  return undefined;
}

/** The generic words of a lodging's name (the languages the chain serves) — what is left names the house. */
const GENERIC_NAME_WORDS = new Set(
  "apartman apartmanok apartmanhaz apartment apartments apartmani apartmaji apartma vendeghaz vendeghazak udulohaz udulo panzio penzion pension villa vila vile nyaralo haz haza house home holiday guest guesthouse rooms room sobe soba szallas szallashely lak lakas studio studios deluxe luxury residence resort b es and the a az kuca kucica casa".split(" "),
);

/** Town + the name's own words („Erdőfi Major vendégház”, Kölked → kolked|erdofi major). Undefined when nothing is left. Pure. */
export function nameKey(name: unknown, city: unknown): string | undefined {
  const town = fold(city);
  if (!town) return undefined;
  const townWords = new Set(town.split(" "));
  const core = fold(String(name ?? "").replace(/^\s*\[TESZT\]/, ""))
    .split(" ")
    .filter((w) => w && !GENERIC_NAME_WORDS.has(w) && !townWords.has(w) && !/^\d+$/.test(w));
  return core.length ? `${town}|${core.join(" ")}` : undefined;
}

/**
 * Are the two leads one owner (same phone, e-mail or own website) or one place listed twice (same street address, or the
 * same name in the same town)? Pure.
 */
export function sameOwnerByContact(a: LeadIdentity | undefined, b: LeadIdentity | undefined): boolean {
  if (!a || !b) return false;
  return (
    (!!a.phone && a.phone === b.phone) ||
    (!!a.email && a.email === b.email) ||
    (!!a.site && a.site === b.site) ||
    (!!a.place && a.place === b.place) ||
    (!!a.name && a.name === b.name)
  );
}

function popcount(v: bigint): number {
  let n = 0;
  while (v) {
    v &= v - 1n;
    n++;
  }
  return n;
}

/** Bits between two 16-hex dHashes, or null when either is not one. Pure. */
export function hashBits(a: string | undefined, b: string | undefined): number | null {
  if (!a || !b || !/^[0-9a-f]{16}$/i.test(a) || !/^[0-9a-f]{16}$/i.test(b)) return null;
  return popcount(BigInt(`0x${a}`) ^ BigInt(`0x${b}`));
}

/** The index of a list of (lead, url, dhash) rows. Pure — the check builds it from fixtures. */
export function buildCrossLeadIndex(
  rows: readonly { readonly lead: string; readonly url: string; readonly dhash?: string | null }[],
  who: ReadonlyMap<string, LeadIdentity>,
  links: readonly { readonly a: string; readonly b: string }[],
): CrossLeadIndex {
  const byUrl = new Map<string, Set<string>>();
  const hashAt = new Map<string, number>();
  const hashes: string[] = [];
  const hashLeads: Set<string>[] = [];
  for (const r of rows) {
    const k = photoUrlKey(r.url);
    (byUrl.get(k) ?? byUrl.set(k, new Set()).get(k)!).add(r.lead);
    const h = r.dhash && /^[0-9a-f]{16}$/i.test(r.dhash) ? r.dhash.toLowerCase() : null;
    if (!h) continue;
    let i = hashAt.get(h);
    if (i === undefined) {
      i = hashes.push(h) - 1;
      hashAt.set(h, i);
      hashLeads.push(new Set());
    }
    hashLeads[i]!.add(r.lead);
  }
  const bands = Array.from({ length: 4 }, () => new Map<string, number[]>());
  hashes.forEach((h, i) => {
    for (let b = 0; b < 4; b++) {
      const key = h.slice(b * 4, b * 4 + 4);
      const m = bands[b]!;
      (m.get(key) ?? m.set(key, []).get(key)!).push(i);
    }
  });
  const linked = new Set<string>();
  for (const l of links) {
    linked.add(`${l.a}|${l.b}`);
    linked.add(`${l.b}|${l.a}`);
  }
  return { byUrl, hashes, hashLeads, bands, who, linked };
}

/**
 * Which of the lead's photos another lead's source carries too: URL → the other lead's id (the first one found). The
 * same-owner pairs and the owner's test leads ([TESZT], a copy of a real lead by design) do not count; a test lead's own
 * plan is not judged at all. Pure.
 */
export function crossLeadOf(
  ix: CrossLeadIndex,
  leadId: string,
  photos: readonly { readonly url: string; readonly dhash?: string | null }[],
): Map<string, string> {
  const out = new Map<string, string>();
  const me = ix.who.get(leadId);
  if (me?.test) return out;
  const counts = (other: string): boolean =>
    other !== leadId && !ix.linked.has(`${leadId}|${other}`) && !ix.who.get(other)?.test && !sameOwnerByContact(me, ix.who.get(other));
  for (const p of photos) {
    let hit: string | undefined;
    for (const l of ix.byUrl.get(photoUrlKey(p.url)) ?? []) if (counts(l)) { hit = l; break; }
    const h = p.dhash && /^[0-9a-f]{16}$/i.test(p.dhash) ? p.dhash.toLowerCase() : null;
    if (!hit && h) {
      const seen = new Set<number>();
      const buckets = [0, 1, 2, 3].map((b) => ix.bands[b]!.get(h.slice(b * 4, b * 4 + 4)) ?? []).sort((x, y) => x.length - y.length).slice(0, 3);
      for (const bucket of buckets) {
        if (hit) break;
        for (const i of bucket) {
          if (seen.has(i)) continue;
          seen.add(i);
          if ((hashBits(h, ix.hashes[i]) ?? 99) > CROSS_LEAD_BITS) continue;
          for (const l of ix.hashLeads[i]!) if (counts(l)) { hit = l; break; }
          if (hit) break;
        }
      }
    }
    if (hit) out.set(p.url, hit);
  }
  return out;
}

let cache: { at: number; ix: Promise<CrossLeadIndex> } | null = null;

/** The index of the live plans' photos (cached CROSS_LEAD_TTL_MS per process). Read-only. */
export function crossLeadIndex(): Promise<CrossLeadIndex> {
  if (cache && Date.now() - cache.at < CROSS_LEAD_TTL_MS) return cache.ix;
  const ix = (async () => {
    const photos = await sql<{ lead: string; url: string; dhash: string | null }>`
      select distinct a.lead_id::text as lead, e.p->>'url' as url, e.p->>'dhash' as dhash
        from mock_artifact a
        cross join lateral jsonb_array_elements(case when jsonb_typeof(a.inputs->'siteData'->'photos') = 'array'
                                                     then a.inputs->'siteData'->'photos' else '[]'::jsonb end) as e(p)
       where a.status <> 'rejected' and a.lead_id is not null and e.p->>'url' is not null`.execute(db);
    const leads = await sql<{ id: string; name: string | null; phone: string | null; email: string | null; website: string | null; address: string | null; city: string | null }>`
      select l.id::text as id, l.name, l.raw->>'phone' as phone, coalesce(l.raw->>'email', l.raw->>'contactEmail') as email,
             l.raw->>'website' as website, l.raw->>'address' as address, l.raw->>'city' as city
        from lead l where exists (select 1 from mock_artifact a where a.lead_id = l.id and a.status <> 'rejected')`.execute(db);
    const links = await sql<{ a: string; b: string }>`
      select lead_a::text as a, lead_b::text as b from lead_link where verdict in ('same_owner', 'duplicate')`.execute(db);
    const who = new Map<string, LeadIdentity>();
    for (const l of leads.rows) {
      who.set(l.id, {
        test: isTestLeadName(l.name),
        phone: phoneKey(l.phone),
        email: ownMailKey(l.email),
        site: ownSiteKey(l.website),
        place: addressKey(l.address, l.city),
        name: nameKey(l.name, l.city),
      });
    }
    return buildCrossLeadIndex(photos.rows, who, links.rows);
  })();
  cache = { at: Date.now(), ix };
  ix.catch(() => {
    if (cache?.ix === ix) cache = null;
  });
  return ix;
}

/** The lead's photos another lead's source carries too (URL → other lead id); empty on any read error. */
export async function crossLeadPhotos(leadId: string, photos: readonly { readonly url: string; readonly dhash?: string | null }[]): Promise<Map<string, string>> {
  if (!leadId || !photos.length) return new Map();
  const ix = await crossLeadIndex().catch(() => null);
  return ix ? crossLeadOf(ix, leadId, photos) : new Map();
}

/** The operator-facing reason. Pure. */
export function crossLeadWhy(otherLeadId: string): string {
  return `a kép egy másik lead forrásában is szerepel (${otherLeadId.slice(0, 8)}) — kétes, kié`;
}
