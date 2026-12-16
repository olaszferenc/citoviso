// The countries' lodging registers — ONE list. Light on purpose (no contact-gate imports): the portal steps
// (scripts/portal-presence-search.mts, src/scraper/portalPageRead.ts) ask only "has this country a register?" — there
// the lodging's own portal listing is the way to its register record (the printed licence number), so the listing is
// searched and read for e-mail-less leads too (coordinator 2026-12-16, PT).
import type { LodgingRegisterAdapter } from "./common.js";
import { ptRnalRegister } from "./ptRnal.js";

export const REGISTERS: readonly LodgingRegisterAdapter[] = [ptRnalRegister];

/** ISO-2 codes of the countries with a lodging register. */
export const REGISTER_COUNTRIES: readonly string[] = REGISTERS.map((r) => r.country);

/** Has this country (ISO-2, any case) a lodging register? */
export function hasLodgingRegister(country: unknown): boolean {
  return REGISTER_COUNTRIES.includes(String(country ?? "").trim().toUpperCase());
}
