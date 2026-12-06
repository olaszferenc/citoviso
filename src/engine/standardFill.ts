// The STANDARD FILL of a mock's facility list — which catalogue items may top up a sample list, for THIS lodging.
//
// Owner 11-27 („a mock terv, szakasz nem maradhat üres”): a sample facility section is topped up, never dropped. The
// QA blind benchmark (12-06: 271 of 386 failed verdicts, text.invented) found the Parallax „Amit kínálunk” grid showing
// the fill (wifi, kitchen, parking, terrace) WITHOUT a sample mark — the guest reads it as this house's offer. The rule
// (coordinator citbc687ce9, 12-06):
//   1. a fill item always carries the MINTA/UZORAK mark (the caller renders it — standardFill only decides WHAT);
//   2. a fill item the lodging's TYPE contradicts never shows, mark or not: a fully equipped kitchen at a hotel, a
//      room-letting panzió, an inn, a lodging with a restaurant in its name, a camp site; a camp site neither gets the
//      room comforts (air conditioning, TV, fridge, coffee maker);
//   3. a fill item the source DENIES (sampleAmenityDeny — „Háziállat nem engedélyezett”, „nincs parkoló”) never shows.
// A false hit only removes a sample item (the next fill item takes its place) — it never adds a claim.

import { STANDARD_FACILITY_FILL } from "./amenityIcon.js";
import type { SiteData } from "./recipe.js";

function fold(s: string): string {
  return s.toLocaleLowerCase("hu").normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** A lodging type that lets ROOMS (no guest kitchen of its own): hotel, panzió, fogadó, motel, hostel (HU/HR/DE/EN).
 *  „hotel” / „szálloda” / „szálló” also as the end of a compound (Borhotel, Kastélyszálloda, Turistaszálló). */
const ROOM_LETTING = /hotel|szalloda|szallo(?![a-z])|(?<![a-z])(?:panzio|pansion|pension|penzion|fogado|motel|hostel|prenociste|gasthof|garni)(?![a-z])/;
/** A restaurant in the lodging's own name („Réti Panzió, Vendéglő”, „Konoba …”). */
const RESTAURANT = /(?<![a-z])(?:etterem|vendeglo|csarda|restaurant|restoran|konoba|gostionica|bisztro)(?![a-z])/;
/** A camp site. */
const CAMPING = /(?<![a-z])(?:kemping|camping|campsite|kamp|autokamp|glamping|stellplatz|camper|lakoauto)(?![a-z])/;

/** sampleAmenityDeny keys (sampleFromSource.SAMPLE_AMENITY_TYPES) → the catalogue items they deny. */
const DENY_TO_CATALOGUE: Readonly<Record<string, readonly string[]>> = {
  wifi: ["wifi"],
  parking: ["free_parking"],
  ac: ["air_conditioning"],
  terrace: ["terrace", "garden"],
};

/** Catalogue items the lodging's type contradicts as a sample fill (rule 2). */
export function typeDeniedFill(d: Pick<SiteData, "name" | "sampleUnitKind">): Set<string> {
  const name = fold(d.name ?? "");
  const out = new Set<string>();
  const camping = CAMPING.test(name);
  if (camping || ROOM_LETTING.test(name) || RESTAURANT.test(name) || d.sampleUnitKind === "rooms") out.add("full_kitchen");
  if (camping) for (const k of ["air_conditioning", "flat_tv", "fridge", "coffee_maker"]) out.add(k);
  return out;
}

/** The catalogue ids that may top up THIS lodging's sample facility list, in fill order (rules 2–3). */
export function standardFillFor(d: Pick<SiteData, "name" | "sampleUnitKind" | "sampleAmenityDeny">): string[] {
  const no = typeDeniedFill(d);
  for (const key of d.sampleAmenityDeny ?? []) for (const k of DENY_TO_CATALOGUE[key] ?? []) no.add(k);
  return STANDARD_FACILITY_FILL.filter((k) => !no.has(k));
}
