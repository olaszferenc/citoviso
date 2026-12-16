// IS THIS LEAD A LODGING AT ALL, AND IS IT WHERE IT SAYS? (coordinator 2026-12-02, quality
// colleague's report on „Kocsér”: a Maps entry named after a village, pinned in another village —
// Nagybörzsöny —, with no lodging data, sample hero and sample rooms; its plan stood on the owner's
// approval page addressed to the other village's town clerk.)
//
// Two rules, per country (settlement gazetteer + lexicon), read by the owner's approval page
// (listPendingApprovals) and the cold-mail sender (sendBatch) — a lead caught by either is not
// offered and not mailed; nothing is changed on the lead, so a corrected name or city releases it:
//
//   ① BARE TOWN NAME — the name is a settlement's name and nothing else, or that plus
//     administrative words („Kocsér”, „Kecskemét”, „Polgármesteri Hivatal Vácszentlászló”,
//     „Grad Dubrovnik”; lexicon `bareTownAdminWords`). That is a place, not a lodging: the
//     "match" between a Maps pin and a business is not there. A lodging word keeps the name a
//     lodging's („Hotel Visegrád”, „Harkány Panzió”). Measured 2026-12-02 on prod: HU 318, HR 94
//     active leads, every sampled one a town (no lodging among them).
//
//   ② CITY FAR FROM THE PIN — the lead's own city is a settlement whose NEAREST namesake lies more
//     than CITY_PIN_MAX_KM from the lead's Maps point: either the city or the pin is someone
//     else's, and the letter would describe a place the recipient is not. Measured 2026-12-02:
//     HU 21, HR 39 active leads (e.g. „Balatonfüred Luxusapartman” with city Székesfehérvár 49 km
//     from its pin; „Bokros Vendégház”, Aggtelek, pinned 311 km away). 40 km, not less: a Croatian
//     island lead often carries the island's town as its city (Korčula ↔ Blato, 25–31 km).
//     A city or a name the gazetteer does not know is not judged (no gazetteer = no rule).
//
// Not a rule (measured, too noisy to send on): a town word INSIDE a lodging name far from the
// pin — village names are everyday words and first names (Liget, Szarvas, Marina, Balaton): 1 891
// hits, nearly all real lodgings; a town in the address text — Croatian addresses name the
// neighbourhood (Bilo, Varoš, Dolac), a namesake of a village 150 km away.
import { lexList, wordSet } from "../countryLexicon.js";
import { nearestKm, placeKey, settlementByKey } from "./settlementGazetteer.js";
import { asciiFold } from "../text/translit.js";

export const CITY_PIN_MAX_KM = 40;

export interface LodgingMatchLead {
  readonly name: string | null | undefined;
  readonly city?: string | null;
  /** The lead's country (ISO-2) — its gazetteer and its words. */
  readonly country?: string | null;
  readonly lat?: number | null;
  readonly lng?: number | null;
}

/** ① The settlement the name is nothing but (display name), or null. Pure. */
export function bareSettlementName(name: string | null | undefined, country: string | null | undefined): string | null {
  if (!name || !country) return null;
  // Compared in Latin: a Greek name and its Greek admin / lodging words are transliterated alike (ELOT 743),
  // so the [^a-z0-9] split keeps their letters; a Latin name folds exactly as foldWord did.
  const admin = new Set(lexList(country, "bareTownAdminWords").map(asciiFold));
  const words = asciiFold(name)
    .replace(/đ/g, "d")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  // an admin word takes the joining word after it along (lexicon bareTownJoinWords: PT „Município DE Portimão”)
  const join = new Set(lexList(country, "bareTownJoinWords").map(asciiFold));
  const rest = words.filter((w, i) => !admin.has(w) && !(join.has(w) && i > 0 && admin.has(words[i - 1]!)));
  if (!rest.length) return null;
  // A lodging word anywhere makes it a lodging's name, whatever town it names.
  // (typeWords + lodgingMailboxWords: chainTypeWordsGeneric would not do — it lists town names too.)
  const lodging = new Set([...[...wordSet(country, "typeWords")].map(asciiFold), ...lexList(country, "lodgingMailboxWords").map(asciiFold)]);
  if (rest.some((w) => lodging.has(w))) return null;
  // the whole name first: an admin word may be the town's own („Vila Real de Santo António”, „Vila Nova de Gaia”); then
  // the name with its leading admin words (and their joining word) off („Concelho de Vila Real de Santo António”); last
  // every admin word off (as before)
  let lead = 0;
  while (lead < words.length && admin.has(words[lead]!)) lead++;
  if (lead > 0 && lead < words.length && join.has(words[lead]!)) lead++;
  for (const cand of [words, words.slice(lead), rest]) {
    const s = cand.length ? settlementByKey(country, placeKey(cand.join(""))) : null;
    if (s) return s.name;
  }
  return null;
}

/** ② How far the lead's city lies from its pin, when that is beyond CITY_PIN_MAX_KM; else null. Pure. */
export function cityFarFromPin(lead: LodgingMatchLead): { readonly city: string; readonly km: number } | null {
  const { city, country, lat, lng } = lead;
  if (!city || !country || lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const s = settlementByKey(country, placeKey(city));
  if (!s) return null;
  const km = nearestKm(s, [lat, lng]);
  return km > CITY_PIN_MAX_KM ? { city: s.name, km: Math.round(km) } : null;
}

/** Why this lead is not offered / not mailed as a lodging match (Hungarian, operator-facing), or null. */
export function lodgingMatchHold(lead: LodgingMatchLead): string | null {
  const town = bareSettlementName(lead.name, lead.country);
  if (town) {
    return `a lead neve („${lead.name}”) csak egy település neve (${town}), nem szállásé — nincs szállás-egyezés`;
  }
  const far = cityFarFromPin(lead);
  if (far) {
    return `kétes egyezés: a lead települése (${far.city}) ${far.km} km-re van a térképi pontjától — a város vagy a pont másé`;
  }
  return null;
}
