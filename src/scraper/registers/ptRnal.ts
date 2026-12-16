// PT — RNAL (Registo Nacional de Estabelecimentos de Alojamento Local, Turismo de Portugal): the register adapter of
// the lodging-register source (../lodgingRegister.ts).
//
//   · open extract: Turismo de Portugal open data „Estabelecimentos de Alojamento Local” (CC-BY-4.0, ~112 000 rows:
//     NrRNAL, name, address, postcode, locality, coordinate, modality, guests) — NO contact column. It covers the
//     MAINLAND only: no Madeira / Azores row (measured 2026-12-16 — the islands' records are reached by the record id
//     a listing prints, e.g. Booking's „License number”).
//   · record page: rnt.turismodeportugal.pt/RNT/RNAL.aspx?nr=<NrRNAL> — a plain GET, no login; the holders („titulares”)
//     with their NIF, name and contacts are published „nos termos do artigo 10º do DL 128/2014”.
import { registerIdsInText } from "./common.js";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { REGISTER_DATA_DIR, htmlText, parseCsv, type LodgingRegisterAdapter, type RegisterHolder, type RegisterRecord, type RegisterRow } from "./common.js";

const DIR = path.join(REGISTER_DATA_DIR, "pt");
const EXTRACT = path.join(DIR, "rnal-alojamento-local.csv");
const RECORD_URL = "https://rnt.turismodeportugal.pt/RNT/RNAL.aspx?nr=";

let rowsMemo: RegisterRow[] | null = null;

/** The extract's rows (read once). A missing file = no rows (the source then ties only by a printed record id). */
function rows(): readonly RegisterRow[] {
  if (rowsMemo) return rowsMemo;
  if (!existsSync(EXTRACT)) return (rowsMemo = []);
  const t = parseCsv(readFileSync(EXTRACT, "utf8"));
  const head = t[0] ?? [];
  const col = (n: string) => head.indexOf(n);
  const c = {
    x: col("X"), y: col("Y"), id: col("NrRNAL"), name: col("Denominacao"), mod: col("Modalidade"), guests: col("NrUtentes"),
    addr: col("Endereco"), pc: col("CodigoPostal"), loc: col("LOCALIDADE"), par: col("Freguesia"), mun: col("Concelho"), reg: col("Distrito"),
  };
  const num = (s: string | undefined) => {
    const v = Number(String(s ?? "").replace(",", "."));
    return Number.isFinite(v) && v !== 0 ? v : null;
  };
  rowsMemo = t.slice(1).flatMap((r) => {
    const id = String(r[c.id] ?? "").trim();
    if (!/^\d+$/.test(id)) return [];
    const g = Number(r[c.guests]);
    return [{
      id, name: (r[c.name] ?? "").trim(), lat: num(r[c.y]), lon: num(r[c.x]), address: (r[c.addr] ?? "").replace(/\s+/g, " ").trim(),
      postcode: (r[c.pc] ?? "").trim(), locality: (r[c.loc] ?? "").trim(), parish: (r[c.par] ?? "").trim(),
      municipality: (r[c.mun] ?? "").trim(), region: (r[c.reg] ?? "").trim(), modality: (r[c.mod] ?? "").trim(),
      guests: Number.isFinite(g) && g > 0 ? g : null,
    }];
  });
  return rowsMemo;
}

/** The value cell of a ShowRecord caption row („Nome do Alojamento” → its value). */
function captionValue(html: string, caption: RegExp): string {
  const re = /<td class="ShowRecord_Caption[^"]*">([\s\S]*?)<\/td>\s*<td class="ShowRecord_Value"[^>]*>([\s\S]*?)<\/td>/g;
  for (const m of html.matchAll(re)) if (caption.test(htmlText(m[1]!))) return htmlText(m[2]!);
  return "";
}

/** The body rows of a TableRecords table by its id suffix, each row's cells as text (and raw). */
function tableRows(html: string, idSuffix: string): { text: string[]; raw: string[] }[] {
  const at = html.indexOf(`_wtTableRecords_${idSuffix}"`);
  if (at < 0) return [];
  const end = html.indexOf("</table>", at);
  const body = html.slice(html.indexOf("<tbody>", at), end < 0 ? undefined : end);
  return [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((tr) => {
    const raw = [...tr[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((td) => td[1]!);
    return { raw, text: raw.map(htmlText) };
  });
}

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,24}/gi;

function parseRecord(id: string, html: string): RegisterRecord {
  const url = RECORD_URL + id;
  const name = captionValue(html, /^Nome do Alojamento$/i);
  const text = htmlText(html);
  const after = (label: string) => new RegExp(`${label}:\\s*([^:]+?)\\s+(?:Freguesia|Concelho|Distrito|Identifica)`, "i").exec(text)?.[1]?.trim() ?? "";
  const locRow = tableRows(html, "Local")[0];
  const loc = locRow?.text ?? [];
  // the location table: Tipo de via · Designação · Porta · Andar · Lado · Código Postal · Localidade Postal · Localidade;
  // its first cell carries the full street („Rua Sacadura Cabral”) in the phone-only span
  const street = htmlText((/HiddenInDesktop">([^<]*)</.exec(locRow?.raw[0] ?? "") ?? [])[1] ?? "") || [loc[0], loc[1]].filter(Boolean).join(" ");
  const address = [street, loc[2] ?? ""].filter(Boolean).join(" ").trim();
  const holders: RegisterHolder[] = tableRows(html, "Titular").flatMap(({ text: t, raw }) => {
    if (t.length < 4) return [];
    const contactHtml = raw[3] ?? "";
    const emails = [...new Set((htmlText(contactHtml).match(EMAIL_RE) ?? []).map((e) => e.toLowerCase()))];
    const phones = [...new Set((htmlText(contactHtml).replace(EMAIL_RE, " ").match(/(?:\+?351[\s.]?)?[29]\d(?:[\s.]?\d){7}/g) ?? []).map((p) => p.replace(/\D+/g, "").slice(-9)))];
    const taxId = t[1]!.replace(/\D+/g, "");
    return [{ role: t[0]!, taxId, name: t[2]!.trim(), emails, phones, collective: collectiveHolder(taxId) }];
  });
  const guests = Number((/Utentes<\/span>[\s\S]*?<\/tr>\s*<tr>\s*<td>\s*<div[^>]*>\s*(\d+)/i.exec(html) ?? [])[1]);
  return {
    id, url, found: name !== "",
    name,
    address,
    postcode: loc[5] ?? "",
    locality: loc[7] ?? loc[6] ?? "",
    parish: after("Freguesia"),
    municipality: after("Concelho"),
    modality: htmlText((/_wtModalidade"[\s\S]*?<div[^>]*>\s*<span[^>]*>Modalidade<\/span><\/div\s*>\s*<div[^>]*>([\s\S]*?)<\/div/i.exec(html) ?? [])[1] ?? ""),
    guests: Number.isFinite(guests) && guests > 0 ? guests : null,
    holders,
  };
}

/** Record ids a listing prints: „12345/AL”, „RNAL 12345”, „Licence number: 12345/AL”, „Nº de registo AL 12345”. */
function idsInText(text: string): string[] {
  return registerIdsInText("PT", text);
}

/** A NIPC of a company / public body / provisional entity (5…, 6…, 9…); a person's NIF starts 1–3 (45 / 7x: others). */
function collectiveHolder(taxId: string): boolean {
  return /^[569]\d{8}$/.test(taxId);
}

export const ptRnalRegister: LodgingRegisterAdapter = {
  id: "rnal",
  country: "PT",
  label: "RNAL — Registo Nacional de Alojamento Local (Turismo de Portugal)",
  extractFile: EXTRACT,
  extractUrl: "https://hub.arcgis.com/api/v3/datasets/4e62eb1977564991bd01e61d7aa8266f_6/downloads/data?format=csv&spatialRefId=4326&where=1%3D1",
  coverageNote: "a nyílt kivonat csak a kontinens (Madeira és az Azori-szigetek sorai hiányoznak; ott csak a hirdetésen kiírt AL-szám visz az adatlapra)",
  rows,
  recordUrl: (id) => RECORD_URL + encodeURIComponent(id),
  recordIdOf: (url) => {
    const m = /^https?:\/\/rnt\.turismodeportugal\.pt\/RNT\/RNAL\.aspx\?(?:[^#]*&)?nr=(\d+)/i.exec(url.trim());
    return m ? String(Number(m[1])) : null;
  },
  parseRecord,
  idsInText,
  collectiveHolder,
};
