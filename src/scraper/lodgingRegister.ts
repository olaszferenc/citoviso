// THE COUNTRY'S LODGING REGISTER — a general contact (and discovery) source: a country's official, public register of
// short-term lodgings, where each record names the lodging, its address and its holder — and, where the law makes it
// public, the holder's e-mail / phone (PT alap 2026-12-16, owner via the coordinator: „az RNAL új általános
// forrás-típus: ország szállás-regisztere … amit később más ország (pl. IT régiók, ES autonóm közösségek) is használ”).
//
// Why: in Portugal the open web gives a no-site lodging's e-mail almost never (Startpage / FB / IG / TripAdvisor ~0 on a
// 30-lodging sample), the national Alojamento Local register gives it for 23 of 25 found (method validation
// 2026-12-16, ~/rc-briefs/orszag-meres-eur/modszer-pt.md). The register is the source; the lead only has to be tied to
// its record.
//
// A register = an ADAPTER (one per country / region), the rest is shared:
//   · rows()        — the register's open extract (name, address, coordinate, record id, size), read from a local file
//                     the adapter names (downloaded once by `scripts/lodging-register.mts fetch <cc>`), never per lead;
//   · recordUrl()   — the public record page of one id; parseRecord() reads it (holders with their contacts);
//   · idsInText()   — record ids a lodging prints on its own listing („12345/AL”) — the strongest tie;
//   · collectiveHolder() — a holder that is a company (a management office runs many lodgings: marked, not the owner).
// Ties (matchRegisterRows): the record id in the lead's name / listing text; else a record within REGISTER_MATCH_KM whose
// name carries EXACTLY the lead name's distinctive words (contactEvidence.distinctiveNameWords — type, place and common
// words dropped on both sides; one shared word is no tie: Algarve 2026-12-16, up to ~850 records within 1.5 km) — with and
// without the town's words — or, within REGISTER_WHOLE_NAME_KM, exactly its whole name (registerNameKeys, 12-18).
// A record's contact proves the lead (recordProvesLead) when the record names the lodging (the same distinctive words)
// AND its town (locality / parish / municipality = the lead's town), or when a holder's phone is the lead's phone.
// Fetching is polite (RegisterFetcher): ≤ 1 request a second, every page cached, a 403 / 429 stops the run (brake).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { distinctiveNameWords, nameContentWords } from "./contactEvidence.js";
import { FREEMAIL } from "./contactLedger.js";
import { placeKey } from "./settlementGazetteer.js";
import { foldWord } from "../countryLexicon.js";
import { REGISTERS } from "./registers/list.js";
import { REGISTER_DATA_DIR, type LodgingRegisterAdapter, type RegisterRecord, type RegisterRow } from "./registers/common.js";

export * from "./registers/common.js";
import { htmlText, registerIdsInText } from "./registers/common.js";

/** The register of a country (ISO-2), or null — a country without one simply has no such source. */
export function lodgingRegister(country: string | null | undefined): LodgingRegisterAdapter | null {
  const cc = String(country ?? "").trim().toUpperCase();
  return REGISTERS.find((r) => r.country === cc) ?? null;
}
export { REGISTERS, REGISTER_COUNTRIES, hasLodgingRegister } from "./registers/list.js";


// ---- matching ---------------------------------------------------------------------------------------------------

/** A name-tied record farther than this from the lead is another lodging. */
export const REGISTER_MATCH_KM = 1.5;

export function kmBetween(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** The lead as the register matcher needs it. */
export interface RegisterLead {
  readonly name: string;
  readonly city: string;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly phone?: string | null;
  /** Text the lodging itself published (its listings' titles / descriptions), where a record id may stand. */
  readonly text?: string;
  /** The register ids the lead's OWN identity-checked listing page printed (raw.registerIds; portal-page-read). */
  readonly ids?: readonly string[];
}

/**
 * The keys a name is matched by: its content words (contactEvidence.nameContentWords), sorted — for the whole name and
 * for every leading run of its „ - ” / „ | ” / „, ” segments (a Maps / portal title adds the unit: „Casa das Laranjeiras -
 * Family Suite”).
 * A key without a distinctive word (distinctiveNameWords: „Sunny Apartment”) names no particular lodging: no key.
 */
export function nameKeys(name: string, city?: string | null): string[] {
  // the whole name and every leading run of its segments („Uba - Heritage and Wine - Studio with Garden View” →
  // „Uba”, „Uba - Heritage and Wine”, the whole)
  const segs = name.split(/(\s+[-–—|]\s+|\s*\|\s*|,\s+)/);
  const parts = [name];
  for (let i = 1; i <= segs.length; i += 2) parts.push(segs.slice(0, i).join(""));
  const keys = new Set<string>();
  for (const p of parts) {
    if (!p.trim() || !distinctiveNameWords(p, city).length) continue;
    const k = nameContentWords(p, city).sort().join(" ");
    if (k) keys.add(k);
  }
  return [...keys];
}

/** A whole-name tie („=” key) farther than this from the lead is another lodging (measured live 12-18: 0.0–0.3 km). */
export const REGISTER_WHOLE_NAME_KM = 0.3;

const WHOLE_NAME_JOIN = new Set(["the", "and", "of", "de", "da", "do", "das", "dos", "di", "del", "la", "le", "el", "e", "a", "o"]);
function nameParts(name: string): string[] {
  const segs = name.split(/(\s+[-–—|]\s+|\s*\|\s*|,\s+)/);
  const parts = [name];
  for (let i = 1; i <= segs.length; i += 2) parts.push(segs.slice(0, i).join(""));
  return parts.filter((p) => p.trim());
}

/**
 * The keys a register record and a lead are tied by (12-18, PT live: 133 of 2052 untied no-site leads had their record
 * within 1.5 km under another spelling of the same name): nameKeys with the town AND without it — the register's
 * locality is often the hamlet the name itself carries („Monte das Alpenduradas”, locality Alpenduradas: its only
 * distinctive word was dropped as the town's, while the lead, in Zambujeira do Mar, kept it) — and the WHOLE name
 * („=casa d oliveira”: every word, the lodging words kept, only the joining words dropped), which ties a name made of
 * everyday words only („Casa D'Oliveira”, „A Casa da Vila”) to the record of exactly that name — within
 * REGISTER_WHOLE_NAME_KM only (matchRegisterRows). The proof (recordProvesLead) still needs the lead's town.
 */
export function registerNameKeys(name: string, city?: string | null): string[] {
  return [...new Set([...leadNameKeys(name, city), ...nameKeys(name, null)])];
}

/**
 * The LEAD's side of the tie: nameKeys with its town dropped, and the whole name — never the town-less keys: a lead named
 * after its own town („Villa in Melides”, „Vila nova de Milfontes”) would tie every record named after the town (blind
 * sample 12-18: 2 of 20 wrong that way).
 */
export function leadNameKeys(name: string, city?: string | null): string[] {
  const whole = nameParts(name)
    .map((p) => foldWord(p).split(/[^a-z0-9]+/).map(placeKey).filter((w) => w && !WHOLE_NAME_JOIN.has(w)).join(" "))
    // one word is a content-word key's business (nameKeys); a lone „Casa” names nothing
    .filter((k) => k.includes(" "))
    .map((k) => `=${k}`);
  return [...new Set([...nameKeys(name, city), ...whole])];
}

export interface RegisterCandidate {
  readonly row: RegisterRow;
  readonly tie: "id" | "name";
  readonly km: number | null;
}

/** An index of the extract by name key (built once per run). */
export function indexRows(rows: readonly RegisterRow[]): Map<string, RegisterRow[]> {
  const ix = new Map<string, RegisterRow[]>();
  for (const r of rows)
    for (const k of registerNameKeys(r.name, r.locality)) {
      const list = ix.get(k);
      if (list) list.push(r);
      else ix.set(k, [r]);
    }
  return ix;
}

/** The records a lead may be: by its printed record id, else by its exact distinctive name within REGISTER_MATCH_KM. */
export function matchRegisterRows(
  lead: RegisterLead,
  reg: LodgingRegisterAdapter,
  byId: ReadonlyMap<string, RegisterRow>,
  byName: ReadonlyMap<string, readonly RegisterRow[]>,
): RegisterCandidate[] {
  // first the id the lodging prints — on its own listing page (Booking „License number”), in its name or text; the
  // name / place join below is only the fallback (coordinator 2026-12-16: the validation's 23/25 came this way)
  const ids = [...new Set([...(lead.ids ?? []), ...reg.idsInText(`${lead.name}\n${lead.text ?? ""}`)])];
  const out: RegisterCandidate[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    const km = row && row.lat != null && row.lon != null && lead.lat != null && lead.lon != null ? kmBetween(lead.lat, lead.lon, row.lat, row.lon) : null;
    // an id printed in the name but far away (> 25 km) is a typo or another lodging's
    out.push({ row: row ?? emptyRow(id), tie: "id", km });
  }
  const byPrinted = out.filter((c) => c.km == null || c.km <= 25);
  // an id in the open extract is the tie; an id missing from it (a lapsed licence, or an island record the extract
  // lacks) is still read, with the name join after it
  if (byPrinted.some((c) => byId.has(c.row.id))) return byPrinted;
  out.length = 0;
  out.push(...byPrinted);
  const keys = leadNameKeys(lead.name, lead.city);
  if (!keys.length || lead.lat == null || lead.lon == null) return out;
  const seen = new Set<string>(out.map((c) => c.row.id));
  // the content-word keys first (≤ REGISTER_MATCH_KM), then the whole name (≤ REGISTER_WHOLE_NAME_KM)
  for (const whole of [false, true])
    for (const row of keys.filter((k) => k.startsWith("=") === whole).flatMap((k) => byName.get(k) ?? [])) {
      if (row.lat == null || row.lon == null || seen.has(row.id)) continue;
      const km = kmBetween(lead.lat, lead.lon, row.lat, row.lon);
      if (km > (whole ? REGISTER_WHOLE_NAME_KM : REGISTER_MATCH_KM)) continue;
      seen.add(row.id);
      out.push({ row, tie: "name", km });
    }
  return out.sort((a, b) => (a.tie === b.tie ? (a.km ?? 0) - (b.km ?? 0) : a.tie === "id" ? -1 : 1));
}

function emptyRow(id: string): RegisterRow {
  return { id, name: "", lat: null, lon: null, address: "", postcode: "", locality: "", parish: "", municipality: "", region: "", modality: "", guests: null };
}

const digits = (s: string | null | undefined): string => String(s ?? "").replace(/\D+/g, "");
/** The national significant number's last 9 digits (a phone written with or without +351 / 00351). */
const phoneTail = (s: string | null | undefined): string => digits(s).slice(-9);

/** Does the read record prove the lead? Name + town, or a holder's phone = the lead's phone. */
export function recordProvesLead(rec: RegisterRecord, lead: RegisterLead): "listing_id" | "name_town" | "phone" | null {
  if (!rec.found) return null;
  const lp = phoneTail(lead.phone);
  if (lp.length === 9 && rec.holders.some((h) => h.phones.some((p) => phoneTail(p) === lp))) return "phone";
  const town = placeKey(lead.city);
  const places = [rec.locality, rec.parish, rec.municipality].map((p) => placeKey(p)).filter(Boolean);
  const inTown = !!town && places.some((p) => p === town || p.includes(town) || town.includes(p));
  // the lead's own listing page (identity-checked: name + town) prints this record's id, and the record is in its town
  if (inTown && (lead.ids ?? []).includes(rec.id)) return "listing_id";
  const recKeys = new Set(registerNameKeys(rec.name, rec.locality));
  if (!leadNameKeys(lead.name, lead.city).some((k) => recKeys.has(k))) return null;
  return inTown ? "name_town" : null;
}

/**
 * Is a person holder's address the holder's OWN (PT blind sample 12-16: a person holder publishing an agency's mailbox —
 * onboarding@lovelystay.com, vicki@algarveaccommodation.co.uk — is a management office, not the owner): a free
 * provider's mailbox is; a domain only when its name carries a word of the holder's or the lodging's name
 * (info@juanitarodrigues.com for Juanita Rodrigues). Otherwise the address is marked as a manager's, never proven.
 */
export function holderOwnMailbox(email: string, holderName: string, lodgingNames: readonly string[]): boolean {
  const e = email.trim().toLowerCase();
  if (FREEMAIL.test(e)) return true;
  const domain = foldWord(e.split("@")[1] ?? "").split(".")[0]!.replace(/[^a-z0-9]+/g, "");
  if (!domain) return false;
  const words = [holderName, ...lodgingNames].flatMap((n) => foldWord(n).split(/[^a-z0-9]+/)).filter((w) => w.length >= 4);
  return words.some((w) => domain.includes(w));
}

/**
 * The evidence gate's register rule (contactEvidence ②a): `url` is a register's record page → true when the record proves
 * the lead (recordProvesLead) and `email` is a PERSON holder's published address; false when it does not; undefined
 * when the URL is no register's record (the gate's other rules judge it).
 */
export function registerRecordEvidence(url: string, html: string, lead: RegisterLead, email: string): boolean | undefined {
  for (const reg of REGISTERS) {
    const id = reg.recordIdOf(url);
    if (id == null) continue;
    const rec = reg.parseRecord(id, html);
    if (!recordProvesLead(rec, lead)) return false;
    const e = email.trim().toLowerCase();
    return rec.holders.some((h) => !h.collective && h.emails.includes(e) && holderOwnMailbox(e, h.name, [rec.name, lead.name]));
  }
  return undefined;
}

/** What raw.registerIds holds: one id a lead's own listing page printed (portal-page-read). */
export interface StoredRegisterId {
  readonly cc: string;
  readonly id: string;
  /** The listing page it was read on. */
  readonly url: string;
  readonly at: string;
}

/**
 * The register ids a listing page's HTML prints for a lead of `cc` (the country lexicon's `lodgingRegisterIdPatterns`
 * over the page's text) — only from a page that passed the reader's identity gate (the caller's duty).
 */
export function listingRegisterIds(cc: string | null | undefined, html: string, url: string, at: Date): StoredRegisterId[] {
  const c = String(cc ?? "").toUpperCase();
  if (!lodgingRegister(c)) return [];
  return registerIdsInText(c, htmlText(html)).map((id) => ({ cc: c, id, url, at: at.toISOString() }));
}

// ---- polite fetching --------------------------------------------------------------------------------------------

/** The register refused us (403 / 429): the run stops, the next one waits out BRAKE_MS. */
export class RegisterBlocked extends Error {}
const BRAKE_MS = 60 * 60_000;

export class RegisterFetcher {
  private last = 0;
  private readonly brakeFile: string;
  readonly stats = { fetched: 0, cached: 0, refused: 0 };
  constructor(
    private readonly reg: LodgingRegisterAdapter,
    private readonly cacheDir = path.join(REGISTER_DATA_DIR, reg.country.toLowerCase(), "pages"),
    private readonly gapMs = 1100,
    private readonly maxAgeMs = 30 * 864e5,
  ) {
    mkdirSync(this.cacheDir, { recursive: true });
    this.brakeFile = path.join(this.cacheDir, "..", "BRAKE");
  }
  braked(): boolean {
    return existsSync(this.brakeFile) && Date.now() - statSync(this.brakeFile).mtimeMs < BRAKE_MS;
  }
  private file(url: string): string {
    return path.join(this.cacheDir, createHash("sha1").update(url).digest("hex") + ".html");
  }
  /** The cached page only (no request) — the evidence gate reads the record from here. */
  cached(url: string): string | null {
    const f = this.file(url);
    return existsSync(f) ? readFileSync(f, "utf8") : null;
  }
  async record(id: string): Promise<RegisterRecord> {
    const url = this.reg.recordUrl(id);
    const f = this.file(url);
    if (existsSync(f) && Date.now() - statSync(f).mtimeMs < this.maxAgeMs) {
      this.stats.cached++;
      return this.reg.parseRecord(id, readFileSync(f, "utf8"));
    }
    if (this.braked()) throw new RegisterBlocked(`${this.reg.id}: fék (403/429 egy órán belül)`);
    const wait = this.last + this.gapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    const r = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "accept-language": "pt-PT,pt;q=0.9" },
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 403 || r.status === 429) {
      this.stats.refused++;
      writeFileSync(this.brakeFile, `${new Date().toISOString()} ${r.status} ${url}\n`);
      throw new RegisterBlocked(`${this.reg.id}: HTTP ${r.status}`);
    }
    if (!r.ok) throw new Error(`${this.reg.id}: HTTP ${r.status} ${url}`);
    const html = await r.text();
    writeFileSync(f, html);
    this.stats.fetched++;
    return this.reg.parseRecord(id, html);
  }
}

