// ORSZÁGONKÉNTI FELADÓNÉV (tulaj 2026-11-30, ADR-0521 — az ADR-0442 kiegészítése): the PERSON a personal
// letter is from, per country. Owner: „Minden országban az adott országhoz tartozó névvel legyen az
// aláírás … egy magyar, teljesen ismeretlen [név] … teljesen bizalmatlanságot fog okozni.”
//
// ONE rule, every path (the owner's letter, the personal variant, the sender dimension, the non-opener
// letter — their From, signature and body all take this name):
//   ① the country row's `sender_name` (0166, edited on Országok › Kiküldés);
//   ② the emergency env `OUTREACH_FOLLOWUP_SENDER_NAME_<CC>` (the 11-30 SOS switch; it also covers a
//      DB before 0166);
//   ③ nothing else: owner 2026-12-06 („Minden ország saját személynév-specifikus feladóként szerepel”) — HU
//      too has a person of its own; the configured default (OUTREACH_FOLLOWUP_SENDER_NAME, the owner's own
//      name) is no sender any more, it is only what no letter may carry.
// A country without a name of its own gets "": it does not send, and the send path says why
// (senderMissingReason). A name that IS the owner's (typed by mistake) counts as none.
import { config } from "../config.js";
import { countryConfigSync, resolveCountryCode } from "../country.js";

/**
 * THE SENDER-NAME MEASUREMENT (owner 2026-12-11: „mérjünk: mostantól fele - fele menjen országos egyedi név és
 * citoviso. Hátha van eltérés”): every cold letter's From NAME is one of two arms, drawn 50/50 once per lead and
 * recorded (outreach_send_variant, dimension „sender”) so every later letter to that lead wears the same name:
 *   orszag_nev — the country's person (countrySenderName; the 12-06 rule);
 *   citoviso   — the brand, BRAND_SENDER_NAME.
 * The address (the country's mailbox), the signature and the text are the same on both arms.
 */
export const SENDER_ARMS = ["orszag_nev", "citoviso"] as const;
export type SenderArm = (typeof SENDER_ARMS)[number];
export const BRAND_SENDER_NAME = "Citoviso";

export function isSenderArm(v: unknown): v is SenderArm {
  return typeof v === "string" && (SENDER_ARMS as readonly string[]).includes(v);
}

/** The market whose letters the default (the owner's) name signs. */
export const SENDER_HOME_COUNTRY = "HU";

const norm = (s: string | null | undefined): string => (s ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();

/** Two names are the same person's (case, spacing and accents of the same letters aside). */
export function sameSenderName(a: string | null | undefined, b: string | null | undefined): boolean {
  const k = (s: string | null | undefined): string => norm(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return k(a) !== "" && k(a) === k(b);
}

/**
 * The pure rule (the guard feeds it every row): row → env override. Owner 2026-12-06 („Minden ország saját
 * személynév-specifikus feladóként szerepel”): HU too — the configured default (the owner's own name) never
 * signs a letter any more; a name equal to it counts as none, in every country.
 */
export function resolveSenderName(input: {
  readonly country: string | null | undefined;
  readonly rowName: string | null | undefined;
  readonly envName: string | null | undefined;
  readonly homeDefault: string | null | undefined;
}): string {
  const own = norm(input.rowName) || norm(input.envName);
  if (!own || sameSenderName(own, input.homeDefault)) return "";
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
  // No country = an offline sample of a Hungarian lead (DraftInput.country's own reading) → the HU row.
  const cc = resolveCountryCode(country) ?? (norm(country) || SENDER_HOME_COUNTRY);
  return resolveSenderName({
    country: cc,
    rowName: countryConfigSync(cc)?.senderName ?? null,
    envName: envSenderName(cc),
    homeDefault: config.outreachFollowupSenderName,
  });
}

/** The owner's own configured name (OUTREACH_FOLLOWUP_SENDER_NAME) — what no letter may carry as its sender. */
export function homeSenderName(): string {
  return norm(config.outreachFollowupSenderName);
}

/** Why a personal letter cannot be built for `country` (operator language, the send path's skip reason). */
export function senderMissingReason(country: string | null | undefined): string {
  const cc = norm(country).toUpperCase() || SENDER_HOME_COUNTRY;
  return `a(z) ${cc} országnak nincs saját feladóneve (Országok › Kiküldés › Feladó neve) — név nélkül az ország nem küld, a tulaj neve egyik levélbe sem kerül (tulaj 2026-12-06)`; // i18n-exempt: operátori kimenet
}
