// The machine repairs a lead's TOWN that a postcode got glued to (Production coordinator 2026-12-13: „Bol 21420”,
// „Gyula 5700” — the Maps address of some HU / HR lodgings puts the postcode AFTER the town, and the old split kept it
// in the town field). The discovery cuts it since then for HR (countryLexicon chainFelderitoCityPostcodeAfter); this
// step fixes what was stored before, in the chain's own upkeep (outreach-dispatch.mts maintain).
//
// ONE general rule, no list and no lead id: the trailing token of the lead's town field comes off when
//   · it has the shape of the country's postcode (countryLexicon `chainPostcodeRegex`; HU 4 digits, HR 5), never
//     starting with 0 (no HU / HR postcode does; a „0406” after a village is a parcel number), AND
//   · what remains is EXACTLY one known settlement of the country (src/countryLexicon/settlements/<iso2>.json).
// Anything else (no gazetteer, no postcode shape, „Makád Gyála sor 2069”, „Promenádna 2480”) stays byte for byte.
//
// Only lead.raw.city changes (the former value goes to raw.cityPostcodeRepair). A plan already rendered keeps what it
// showed, a letter / link already sent is untouched: the next render of the lead reads the repaired town.
import { sql } from "kysely";
import { db } from "../db/client.js";
import { lexString } from "../countryLexicon.js";
import { placeKey, settlementByKey } from "./settlementGazetteer.js";

const postcodeRe = new Map<string, RegExp | null>();

function postcodeOf(iso: string): RegExp | null {
  if (!postcodeRe.has(iso)) {
    const pc = lexString(iso, "chainPostcodeRegex");
    postcodeRe.set(iso, pc ? new RegExp(`^(?:${pc})$`) : null);
  }
  return postcodeRe.get(iso) ?? null;
}

/**
 * The town without its trailing postcode, or null when the rule does not apply (the field stays as it is).
 * „Bol 21420” (HR) → „Bol”; „Gyula 5700” (HU) → „Gyula”; „Makád Gyála sor 2069” → null; „Hercegszántó 0406” → null.
 */
export function townWithoutTrailingPostcode(city: string | null | undefined, country: string | null | undefined): string | null {
  const iso = (country ?? "").trim().toUpperCase();
  if (!city || !/^[A-Z]{2}$/.test(iso)) return null;
  const re = postcodeOf(iso);
  if (!re) return null;
  const m = /^(.*?)[\s,]+(\d+)\s*$/u.exec(city);
  if (!m) return null;
  const rest = m[1].replace(/[\s,]+$/u, "").trim();
  const code = m[2];
  if (!rest || code.startsWith("0") || !re.test(code)) return null;
  const key = placeKey(rest);
  if (!key || !settlementByKey(iso, key)) return null;
  return rest;
}

export interface CityPostcodeRepair {
  readonly looked: number;
  readonly fixed: number;
}

/** Postgres pre-filter: a town field ending in a separator + 4–5 digits (the TypeScript rule above decides). */
const CANDIDATE_SQL = "[[:space:],][0-9]{4,5}[[:space:]]*$";

export async function repairCityPostcodes(opts: { dryRun?: boolean } = {}): Promise<CityPostcodeRepair & { readonly changes: readonly { id: string; country: string; from: string; to: string }[] }> {
  const rows = await db
    .selectFrom("lead")
    .select(["id", sql<string>`raw->>'city'`.as("city"), sql<string | null>`raw->>'country'`.as("country")])
    .where(sql<boolean>`raw->>'city' ~ ${CANDIDATE_SQL}`)
    .execute();
  const changes: { id: string; country: string; from: string; to: string }[] = [];
  for (const r of rows) {
    const to = townWithoutTrailingPostcode(r.city, r.country);
    if (to === null || to === r.city) continue;
    changes.push({ id: r.id, country: (r.country ?? "").toUpperCase(), from: r.city, to });
    if (opts.dryRun) continue;
    const patch = { city: to, cityPostcodeRepair: { from: r.city, at: new Date().toISOString() } };
    await db
      .updateTable("lead")
      .set({ raw: sql`coalesce(raw, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb` })
      .where("id", "=", r.id)
      // only the value the rule judged (a concurrent writer's new town is left to the next firing)
      .where(sql<boolean>`raw->>'city' = ${r.city}`)
      .execute();
  }
  return { looked: rows.length, fixed: changes.length, changes };
}
