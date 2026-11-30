// ORSZÁGONKÉNTI FELADÓNÉV (tulaj 2026-11-30, ADR-0521 — az ADR-0442 kiegészítése): the PERSON a personal
// letter is from, per country. Owner: „Minden országban az adott országhoz tartozó névvel legyen az
// aláírás … egy magyar, teljesen ismeretlen [név] … teljesen bizalmatlanságot fog okozni.”
//
// ONE rule, every path (the owner's letter, the personal variant, the sender dimension, the non-opener
// letter — their From, signature and body all take this name):
//   ① the country row's `sender_name` (0166, edited on Országok › Kiküldés);
//   ② the emergency env `OUTREACH_FOLLOWUP_SENDER_NAME_<CC>` (the 11-30 SOS switch; it also covers a
//      DB before 0166);
//   ③ ONLY the home market falls back to the configured default (OUTREACH_FOLLOWUP_SENDER_NAME — the
//      owner's own name, config, never in the repo).
// A foreign country without a name of its own gets "" — never the home name: the personal letter then
// does not apply there and the send path says why (senderMissingReason). A foreign name that IS the
// home name (typed by mistake) counts as none.
import { config } from "../config.js";
import { countryConfigSync, resolveCountryCode } from "../country.js";

/** The market whose letters the default (the owner's) name signs. */
export const SENDER_HOME_COUNTRY = "HU";

const norm = (s: string | null | undefined): string => (s ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();

/** Two names are the same person's (case, spacing and accents of the same letters aside). */
export function sameSenderName(a: string | null | undefined, b: string | null | undefined): boolean {
  const k = (s: string | null | undefined): string => norm(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return k(a) !== "" && k(a) === k(b);
}

/** The pure rule (the guard feeds it every row): row → env override → (home only) default. */
export function resolveSenderName(input: {
  readonly country: string | null | undefined;
  readonly rowName: string | null | undefined;
  readonly envName: string | null | undefined;
  readonly homeDefault: string | null | undefined;
}): string {
  const cc = norm(input.country).toUpperCase();
  // No country = an offline sample of a Hungarian lead (DraftInput.country's own reading).
  const home = cc === "" || cc === SENDER_HOME_COUNTRY;
  const own = norm(input.rowName) || norm(input.envName);
  const homeName = norm(input.homeDefault);
  if (home) return own || homeName;
  if (!own || sameSenderName(own, homeName)) return "";
  return own;
}

/** The country is the home market (or none given — an offline sample of a Hungarian lead). */
export function isHomeSenderCountry(country: string | null | undefined): boolean {
  const cc = resolveCountryCode(country) ?? norm(country).toUpperCase();
  return cc === "" || cc === SENDER_HOME_COUNTRY;
}

/** The emergency env override of one country (`OUTREACH_FOLLOWUP_SENDER_NAME_<CC>`), "" = none. */
export function envSenderName(country: string | null | undefined): string {
  const cc = norm(country).toUpperCase();
  return /^[A-Z]{2}$/.test(cc) ? norm(process.env[`OUTREACH_FOLLOWUP_SENDER_NAME_${cc}`]) : "";
}

/** The personal sender of a letter to `country`; "" → the personal letter does not apply there. */
export function countrySenderName(country: string | null | undefined): string {
  // An alias („HRVATSKA”) reads as its ISO; an unknown code stays itself — foreign, so it fails closed.
  const cc = resolveCountryCode(country) ?? norm(country);
  return resolveSenderName({
    country: cc,
    rowName: countryConfigSync(cc)?.senderName ?? null,
    envName: envSenderName(cc),
    homeDefault: config.outreachFollowupSenderName,
  });
}

/** The home market's name (the default) — what a foreign letter must never carry. */
export function homeSenderName(): string {
  return norm(countrySenderName(SENDER_HOME_COUNTRY));
}

/** Why a personal letter cannot be built for `country` (operator language, the send path's skip reason). */
export function senderMissingReason(country: string | null | undefined): string {
  const cc = norm(country).toUpperCase();
  if (!cc || cc === SENDER_HOME_COUNTRY) {
    return "nincs beállítva a személyes feladónév (OUTREACH_FOLLOWUP_SENDER_NAME, vagy Országok › Kiküldés › Feladó neve)"; // i18n-exempt: operátori kimenet
  }
  return `a(z) ${cc} országnak nincs saját feladóneve (Országok › Kiküldés › Feladó neve) — a magyar név külföldi levélbe nem kerülhet (tulaj 2026-11-30)`; // i18n-exempt: operátori kimenet
}
