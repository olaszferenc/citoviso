// ANOTHER BUSINESS'S SIGN NEVER OPENS A PAGE (quality coordinator 12-07, after the own-opening restore's blind sample: a city
// apartment would have opened on the ground-floor „CENTRAL ÉTTEREM” facade). A restaurant's, a shop's, a bank's lettering, or
// another lodging's name across the opening picture — own photo or library picture — is not this lodging's welcome.
//
// HOW: the scene text (sceneText.readSceneText: PaddleOCR detector + English recogniser, local ONNX, $0) is read once per
// picture URL and cached; the judgement (foreignSignWhy, pure) runs per lead against its name:
//   · a NON-LODGING business word (étterem / restaurant / restoran, kávézó / cafe / kavana, pizzeria, bank, gyógyszertár /
//     ljekarna, bolt / shop / market …) on big lettering → foreign, unless that very word is in the lead's own name
//     („Konoba & Rooms Marija” may show its KONOBA sign);
//     — and none at all when the lead's own name names a business (its own café's / wine bar's sign); a hotel's
//     or pension's own restaurant / bar / café sign is its own (a hosting word in its name);
//   · a LODGING word (hotel, villa, apartman, panzió, hostel …) → foreign unless another word of the same sign is one of
//     the lead's own name words (Villa Aquamarine's own name on its facade stays); descriptive words („4 bedroom villa”)
//     name nobody.
// The English recogniser drops accents and misreads curved letters („ÉTTEREM” → „ETTEREM”, „HTTREM”): a word ≥ 5 letters
// matches its lexicon entry at one edit; a short word (bar, pub, bank) must match exactly and be read surely.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readSceneText, sceneTextAvailable, type SceneTextLine } from "./sceneText.js";

/** The rule's version (cached readings are per SCENE_TEXT_VERSION; a judgement change bumps this). */
export const FOREIGN_SIGN_RULES = 1;
/** The reader's version in the per-URL cache key (a model / reading change bumps it). */
const SCENE_TEXT_VERSION = 1;
/** Lettering lower than this share of the picture's height is a plaque or a menu, not a sign over the place. */
export const SIGN_MIN_H = 0.015;
/** A long word read at least this surely (the recogniser's mean confidence) may count at one edit. */
export const SIGN_MIN_SCORE = 0.4;
/** A short word (≤ 4 letters) counts only exact and read at least this surely. */
export const SIGN_SHORT_SCORE = 0.85;

/** Business words that are not a lodging (folded, accent-free; HU, HR, EN, DE, IT). */
export const NON_LODGING_WORDS: readonly string[] = [
  "etterem", "vendeglo", "kavezo", "cukraszda", "pizzeria", "pizza", "bisztro", "bistro", "restaurant", "restoran", "ristorante",
  "trattoria", "taverna", "konoba", "kavana", "caffe", "cafe", "coffee", "gostionica", "pivnica", "slasticarna", "buregdzinica",
  "grill", "burger", "kebab", "gyros", "pekara", "bakery", "pekseg", "bank", "banka", "bankomat", "atm", "patika", "gyogyszertar",
  "ljekarna", "apoteka", "pharmacy", "apotheke", "market", "supermarket", "trgovina", "shop", "bolt", "dohany", "trafik", "tabak",
  "trafika", "kiosk", "butik", "boutique", "fodrasz", "frizerski", "salon", "benzinkut", "casino", "kaszino", "bar", "pub", "diszkont",
  "spar", "tesco", "lidl", "aldi", "penny", "konzum", "studenac", "tommy", "plodine",
  // a travel agency's name / watermark over the picture (Villa Nera, 12-07: „Prominens Tourist Agency · Copyright”)
  "agency", "agencija", "agencia", "agentur", "utazasi", "copyright",
];
/** Lodging words — another lodging's name when the sign's other words are not this lead's. */
export const LODGING_WORDS: readonly string[] = [
  "hotel", "hostel", "motel", "villa", "vila", "apartman", "apartmani", "apartments", "apartment", "panzio", "pension", "penzion",
  "pansion", "vendeghaz", "camping", "kamp", "sobe", "zimmer", "rooms", "resort",
];
/** Food-and-drink words: a hotel's / pension's own restaurant, bar or café (István Király Szálloda, 12-07: its „ÉTTEREM”). */
const FOOD_WORDS = new Set(["etterem", "vendeglo", "kavezo", "cukraszda", "pizzeria", "pizza", "bisztro", "bistro", "restaurant", "restoran", "ristorante", "trattoria", "taverna", "konoba", "kavana", "caffe", "cafe", "coffee", "gostionica", "pivnica", "grill", "bar", "pub"]);
/** Lead-name words of a lodging that keeps its own restaurant / bar (food words on its pictures are its own). */
const HOSTING_WORDS = new Set(["hotel", "szalloda", "hotelu", "resort", "panzio", "pension", "penzion", "pansion", "motel", "fogado", "kuria", "csarda", "gasthof", "gasthaus", "inn", "wellness", "spa"]);
/** Words that describe a place, not name it (a portal's overlay „4 bedroom villa” on Aurora Borealis' own photo, 12-07). */
const DESCRIPTIVE = new Set(["bedroom", "bedrooms", "bed", "beds", "bathroom", "bathrooms", "room", "rooms", "person", "persons", "people", "guests", "sea", "view", "seaview", "pool", "private", "heated", "luxury", "modern", "new", "family", "holiday", "with", "near", "beach", "center", "centre", "star", "stars", "garden", "terrace", "balcony", "jacuzzi", "sauna", "for", "rent", "sale", "free", "wifi", "parking", "kiado", "eladao", "iznajmljuje", "prodaje"]);
/** Sign words that name nobody (a welcome mat, a direction): never an own-name proof, never a business. */
const NEUTRAL = new Set(["welcome", "dobrodosli", "willkommen", "benvenuti", "udvozoljuk", "info", "open", "exit", "entrance", "parking", "reception", "recepcio", "recepcija", "the", "and", "und"]);
/** Words of a lead's name that do not identify it (crossLeadPhoto's generic list, plus the lodging words above). */
const GENERIC = new Set([...LODGING_WORDS, "apartmanok", "apartmanhaz", "apartma", "apartmaji", "vendeghazak", "udulohaz", "udulo", "haz", "haza", "house", "home", "holiday", "guest", "guesthouse", "room", "soba", "szallas", "szallashely", "lak", "lakas", "studio", "studios", "deluxe", "luxury", "residence", "kuca", "kucica", "casa", "es"]);

/** Accent-free lower-case (ÉTTEREM → etterem, Šibenik → sibenik). Pure. */
export function foldSign(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đ]/g, "d").replace(/[Đ]/g, "D").replace(/ß/g, "ss").toLowerCase();
}
function words(s: string): string[] {
  return foldSign(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
}
/** Levenshtein distance ≤ 1. Pure. */
function nearOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) (i++, j++);
    else {
      if (++edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else (i++, j++);
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
/** The lexicon entry a read word stands for, or undefined. Pure. */
function lexiconHit(w: string, score: number, lexicon: readonly string[]): string | undefined {
  for (const e of lexicon) {
    if (e.length <= 4 ? w === e && score >= SIGN_SHORT_SCORE : score >= SIGN_MIN_SCORE && nearOne(w, e)) return e;
  }
  return undefined;
}

/**
 * Why the opening picture's lettering is another business's (pure), or null. `leadName` null = a library / town picture:
 * no name is ours, every business or lodging sign is foreign.
 */
export function foreignSignWhy(lines: readonly SceneTextLine[], leadName: string | null): string | null {
  const nameWords = leadName ? words(leadName) : [];
  const own = new Set(nameWords);
  const ownCore = nameWords.filter((w) => w.length >= 3 && !GENERIC.has(w) && !NEUTRAL.has(w));
  // THE LEAD'S OWN BUSINESS ON THE PICTURE (Füredi Kávézó és Apartman, 12-07: its „Cukrászda és Kávézó” sign): a lead whose
  // name holds a business word owns the business signs on its pictures
  // …and a lead whose name itself names a business (a compound counts: „Myrtus Borbár és Vendégház” — bor·bár — and its
  // „WINE SHOP&BAR” sign, 12-07) owns the business signs on its pictures: only another lodging's name stays foreign
  const nameBiz = nameWords.some((w) => NON_LODGING_WORDS.some((b) => b.length >= 3 && (w === b || (w.length > b.length && w.endsWith(b)))) || lexiconHit(w, 1, NON_LODGING_WORDS));
  const hosting = nameWords.some((w) => HOSTING_WORDS.has(w));
  for (const l of lines) {
    if (l.h < SIGN_MIN_H) continue;
    const ws = words(l.text).filter((w) => !NEUTRAL.has(w));
    for (const w of ws) {
      const biz = lexiconHit(w, l.score, NON_LODGING_WORDS);
      if (biz && !nameBiz && !(hosting && FOOD_WORDS.has(biz)) && ![...own].some((o) => o === biz || (biz.length > 4 && nearOne(o, biz)))) return `idegen üzlet felirata a nyitóképen („${l.text}” — ${biz})`;
      const lodge = lexiconHit(w, l.score, LODGING_WORDS);
      if (lodge) {
        const rest = ws.filter((x) => x !== w && x.length >= 3 && !DESCRIPTIVE.has(x) && !/^\d+$/.test(x));
        const ours = rest.some((x) => ownCore.some((o) => o === x || (o.length > 4 && nearOne(o, x))));
        if (!ours && rest.length) return `más szállás neve a nyitóképen („${l.text}”)`;
      }
    }
  }
  return null;
}

const CACHE_DIR = path.resolve(process.cwd(), "sites/_outreach-shots/_scenetext");

/** The scene text of a picture, read once per URL (cached on disk). Null: no model / no bytes / `cachedOnly` and not read yet. */
export async function sceneTextOfUrl(url: string, bytes?: Buffer, cachedOnly = false): Promise<SceneTextLine[] | null> {
  const file = path.join(CACHE_DIR, `${createHash("sha1").update(`${SCENE_TEXT_VERSION}|${url}`).digest("hex")}.json`);
  try {
    return (JSON.parse(await readFile(file, "utf8")) as { l: SceneTextLine[] }).l;
  } catch {
    // not read yet
  }
  if (cachedOnly || !sceneTextAvailable()) return null;
  let buf = bytes;
  if (!buf) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) return null;
      buf = Buffer.from(await res.arrayBuffer());
    } catch {
      return null;
    }
  }
  const l = await readSceneText(buf).catch(() => null);
  if (l == null) return null;
  await mkdir(CACHE_DIR, { recursive: true }).catch(() => undefined);
  await writeFile(file, JSON.stringify({ l })).catch(() => undefined);
  return l;
}

/** The whole rule on a picture URL for a lead (null leadName: a library / town picture). Null = no foreign sign / unknown. */
export async function foreignSignOfUrl(url: string, leadName: string | null, bytes?: Buffer, cachedOnly = false): Promise<string | null> {
  const l = await sceneTextOfUrl(url, bytes, cachedOnly);
  return l ? foreignSignWhy(l, leadName) : null;
}
