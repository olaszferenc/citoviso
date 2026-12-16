// The shared types and readers of the lodging-register source (lodgingRegister.ts) — apart, so an adapter
// (registers/<cc>*.ts) and the source import them without a cycle.
import { lexList } from "../../countryLexicon.js";

/** Where the registers' data (extracts, page cache) lives — the HDD, not the root disk (feedback: big caches on the HDD). */
export const REGISTER_DATA_DIR = process.env.REGISTER_DATA_DIR ?? "/mnt/hdd/citoviso/rc-briefs-data/orszag-reg";

/** One row of a register's open extract. */
export interface RegisterRow {
  readonly id: string;
  readonly name: string;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly address: string;
  readonly postcode: string;
  readonly locality: string;
  readonly parish: string;
  readonly municipality: string;
  readonly region: string;
  readonly modality: string;
  /** Guests the lodging takes (the register's capacity), null = not stated. */
  readonly guests: number | null;
}

/** A holder of a record (the operator the law names), with the contacts the register publishes. */
export interface RegisterHolder {
  readonly role: string;
  readonly taxId: string;
  readonly name: string;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
  /** A company (not a person): a management office's record — marked, never taken as the owner's own address. */
  readonly collective: boolean;
}

/** One record page as read. found=false: the register has no such record (any more). */
export interface RegisterRecord {
  readonly id: string;
  readonly url: string;
  readonly found: boolean;
  readonly name: string;
  readonly address: string;
  readonly postcode: string;
  readonly locality: string;
  readonly parish: string;
  readonly municipality: string;
  readonly modality: string;
  readonly guests: number | null;
  readonly holders: readonly RegisterHolder[];
}

export interface LodgingRegisterAdapter {
  /** Source key (the chain's health log `src`, the contact source prefix `<id>:<url>`). */
  readonly id: string;
  readonly country: string;
  readonly label: string;
  /** The open extract on disk (the adapter's data file); rows() reads it. */
  readonly extractFile: string;
  /** Where the extract is downloaded from (scripts/lodging-register.mts fetch). */
  readonly extractUrl: string;
  /** What the open extract does NOT cover (a known gap, stated — PT: the islands). */
  readonly coverageNote: string;
  rows(): readonly RegisterRow[];
  recordUrl(id: string): string;
  /** The record id of one of the register's record-page URLs; null = not this register's record page. */
  recordIdOf(url: string): string | null;
  parseRecord(id: string, html: string): RegisterRecord;
  idsInText(text: string): string[];
  collectiveHolder(taxId: string): boolean;
}

// ---- small shared readers ---------------------------------------------------------------------------------------

/** RFC 4180 CSV → rows of fields (quoted fields may hold commas, quotes and line breaks). */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let f = "";
  let q = false;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(f);
      f = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(f);
      f = "";
      if (row.length > 1 || row[0] !== "") out.push(row);
      row = [];
    } else f += c;
  }
  if (f !== "" || row.length) {
    row.push(f);
    out.push(row);
  }
  return out;
}

/** HTML entity-decoded text of a fragment. */
export function htmlText(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[​\s]+/g, " ")
    .trim();
}

/**
 * The lodging-register ids a text prints (a portal listing's „License number: 12345/AL”, a name „… 12345/AL”): the
 * country lexicon's `lodgingRegisterIdPatterns` — regexes whose first group is the id (leading zeros dropped). General:
 * a country whose register has a printed id gets the pattern in its lexicon, no code. No pattern → none.
 */
export function registerIdsInText(cc: string, text: string): string[] {
  const out = new Set<string>();
  for (const src of lexList(cc, "lodgingRegisterIdPatterns")) {
    let re: RegExp;
    try {
      re = new RegExp(src, "giu");
    } catch {
      continue;
    }
    for (const m of text.matchAll(re)) if (m[1]) out.add(/^\d+$/.test(m[1]) ? String(Number(m[1])) : m[1].toUpperCase());
  }
  return [...out];
}
