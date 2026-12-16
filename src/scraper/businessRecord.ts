// BUSINESS RECORDS — a general contact source: a PUBLIC record of the business that runs a lodging, published by law,
// read without a login, that names the business and prints its contacts (GR források 2026-12-16, brief
// gr-inditas/C-gorog-forrasok: „egy hiba = egy általános szabály”, országfüggetlenül, a lexikonban országonként be/ki).
//
// Why: in Greece there is no lodging register with contacts (modszer-gr.md: ΜΗΤΕ not public, AADE ΑΜΑ behind TAXISnet),
// yet 17 of 30 no-site lodgings had a findable address — 3 from the company register (ΓΕΜΗ), 2 from Airbnb's EU-DSA
// „business host” block (business name, registry number, e-mail, phone, address — public on the listing page). Both
// are records of the OPERATOR, not search snippets: a record proves the lead when it holds the lead's phone, or names
// the lodging AND its town. Two adapters, one rule:
//   · airbnb_business — the listing pages near the lead's pin (Airbnb's map search; only the cards marked „Business
//                       host” are read — a private host's page has no block), their PROFESSIONAL_HOST_DETAILS section;
//                       any EU country (the DSA makes it public), switched per country in the lexicon;
//   · gemi           — the Greek company register (publicity.businessportal.gr): name autocomplete → company details
//                       (title(s), address, e-mail, phone); a sole proprietor's or a company's record alike.
// Which countries use which: lexicon key `businessRecordSources` (["airbnb_business", "gemi"]); empty = none.
//
// Proof (businessRecordProvesLead): a record phone = the lead's phone (national number, the last 9 digits), or the
// record's business name / trade title carries EXACTLY the lead name's distinctive words AND its address is in the
// lead's town (Greek and Latin spelling folded: placeKey / transliterate). An address is the OWNER's only if it is a
// free provider's mailbox or a domain naming the business / the lodging (lodgingRegister.holderOwnMailbox — an agency
// mailbox is a management office's, marked, never written). The evidence gate reads the same record structurally
// (contactEvidence ②a → businessRecordEvidence), so a later re-judgement needs no second rule.
// Fetching is polite (BusinessRecordFetcher): one host at a time, Airbnb ≥ 6 s and GEMI ≥ 3 s apart, every page cached on the HDD (30 days),
// a 403 / 429 is retried after 1, 3 and 10 minutes, and
// only a refused last retry brakes the source for an hour; no token, no login, no paid API.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { lexList } from "../countryLexicon.js";
import { transliterate } from "../text/translit.js";
import { holderOwnMailbox, kmBetween, nameKeys } from "./lodgingRegister.js";
import { placeKey } from "./settlementGazetteer.js";

// ---- the record --------------------------------------------------------------------------------------------------

export type BusinessSourceId = "airbnb_business" | "gemi";
export const BUSINESS_SOURCES: readonly BusinessSourceId[] = ["airbnb_business", "gemi"];

/** One business record as read. found=false: the page holds no such record (a private host, a removed company). */
export interface BusinessRecord {
  readonly source: BusinessSourceId;
  readonly id: string;
  /** The public page of the record (the evidence's URL). */
  readonly url: string;
  readonly found: boolean;
  /** The registered business name (a person's name for a sole proprietor). */
  readonly businessName: string;
  /** Trade titles / the listing title: the names the lodging is known by. */
  readonly titles: readonly string[];
  readonly address: string;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
  /** The company register's number the record prints (GEMI no. on an Airbnb block; the record's own on GEMI). */
  readonly registryNo: string;
  /** Active (false = the register marks it removed / dissolved: its address is not used). */
  readonly active: boolean;
}

/** What the matcher needs of a lead. */
export interface BusinessLead {
  readonly name: string;
  readonly city: string;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly phone?: string | null;
}

const digits = (s: string | null | undefined): string => String(s ?? "").replace(/\D+/g, "");
/** The last 9 digits of a phone (any country prefix written or not) — the national part the records print. */
export const phoneTail = (s: string | null | undefined): string => digits(s).slice(-9);

/** Name keys over Latin and Greek spellings alike (lodgingRegister.nameKeys over the transliterated text too). */
export function businessNameKeys(name: string, city?: string | null): string[] {
  return [...new Set([...nameKeys(name, city), ...nameKeys(transliterate(name), city ? transliterate(city) : city)])];
}

/** The record's address is in the lead's town (placeKey folds case, accents and the Greek script). */
export function addressInTown(address: string, city: string): boolean {
  const town = placeKey(city);
  if (!town || town.length < 3) return false;
  const parts = address.split(/[,/·]+/).map((p) => placeKey(p.replace(/\b\d{3}\s?\d{2}\b/g, " ").replace(/\d+/g, " "))).filter(Boolean);
  const words = new Set(parts.flatMap((p) => p.split(/\s+/)));
  return parts.some((p) => p === town) || words.has(town) || (town.includes(" ") && parts.some((p) => p.includes(town)));
}

/** Does the read record prove the lead? The lead's phone, or its name and town. */
export function businessRecordProvesLead(rec: BusinessRecord, lead: BusinessLead): "phone" | "name_town" | null {
  if (!rec.found || !rec.active) return null;
  const lp = phoneTail(lead.phone);
  if (lp.length === 9 && rec.phones.some((p) => phoneTail(p) === lp)) return "phone";
  const leadKeys = businessNameKeys(lead.name, lead.city);
  if (!leadKeys.length) return null;
  const recKeys = new Set([rec.businessName, ...rec.titles].flatMap((n) => businessNameKeys(n, lead.city)));
  if (!leadKeys.some((k) => recKeys.has(k))) return null;
  return addressInTown(rec.address, lead.city) ? "name_town" : null;
}

/** The record's addresses that are the OWNER's own (a free provider's, or a domain naming the business / lodging). */
export function ownerMailboxes(rec: BusinessRecord, leadName: string): { own: string[]; agency: string[] } {
  const names = [rec.businessName, ...rec.titles, leadName].flatMap((n) => [n, transliterate(n)]);
  const own: string[] = [];
  const agency: string[] = [];
  for (const e0 of rec.emails) {
    const e = e0.trim().toLowerCase();
    (holderOwnMailbox(e, transliterate(rec.businessName), names) ? own : agency).push(e);
  }
  return { own, agency };
}

// ---- Airbnb: the DSA business block --------------------------------------------------------------------------------

export const AIRBNB_ROOM_RE = /^https?:\/\/(?:[a-z]{2,3}\.)?(?:www\.)?airbnb\.[a-z.]+\/rooms\/(\d{3,25})(?:[/?#]|$)/i;

export function airbnbRoomUrl(id: string): string {
  return `https://www.airbnb.com/rooms/${id}`;
}

const unescapeJson = (s: string): string => {
  try {
    return JSON.parse(`"${s}"`) as string;
  } catch {
    return s.replace(/\\u003c/g, "<").replace(/\\u003e/g, ">").replace(/\\"/g, '"').replace(/\\\//g, "/");
  }
};
const stripTags = (s: string): string => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

/**
 * An Airbnb /rooms/<id> page → its business record: the PROFESSIONAL_HOST_DETAILS_MODAL section's list
 * („Business name: …”, „GEMI number: …”, „Email: …”, „Phone: …”, „Address: …” — the labels are in the page's language;
 * the page is fetched in English). No section = a private host: found=false.
 */
export function parseAirbnbBusiness(id: string, html: string): BusinessRecord {
  const url = airbnbRoomUrl(id);
  // the listing's own name (JSON-LD VacationRental), else the <title> before „ - <type> for Rent in … - Airbnb”
  const ld = /"@type":"VacationRental","identifier":"[^"]*","name":"((?:[^"\\]|\\.)*)"/.exec(html)?.[1];
  const listingName = ld ? stripTags(unescapeJson(ld)) : stripTags(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "").replace(/\s+-\s+[^-]*\s+-\s+Airbnb$/i, "").replace(/\s+-\s+Airbnb$/i, "");
  const at = html.indexOf('"sectionId":"PROFESSIONAL_HOST_DETAILS_MODAL"');
  const empty: BusinessRecord = { source: "airbnb_business", id, url, found: false, businessName: "", titles: listingName ? [listingName] : [], address: "", emails: [], phones: [], registryNo: "", active: true };
  if (at < 0) return empty;
  const m = /"htmlText":"((?:[^"\\]|\\.)*)"/.exec(html.slice(at, at + 6000));
  if (!m) return empty;
  const items = [...unescapeJson(m[1]!).matchAll(/<li>([\s\S]*?)<\/li>/gi)].map((x) => stripTags(x[1]!));
  const field = (re: RegExp): string => items.map((t) => re.exec(t)?.[1]?.trim() ?? "").find(Boolean) ?? "";
  const businessName = field(/^(?:Business name|Επωνυμία[^:]*|Nome[^:]*|Naziv[^:]*|Cégnév)\s*:\s*(.+)$/i);
  const email = items.flatMap((t) => t.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((e) => e.toLowerCase());
  const phone = field(/^(?:Phone|Τηλέφωνο|Telefone|Telefon|Telefonszám)\s*:\s*(.+)$/i);
  const address = field(/^(?:Address|Διεύθυνση|Morada|Endereço|Adresa|Cím)\s*:\s*(.+)$/i);
  const registryNo = field(/(?:number|αριθμός|número|broj|szám)\s*:\s*([0-9][0-9 ./-]{3,})$/i).replace(/\D+/g, "");
  if (!businessName && !email.length && !phone) return empty;
  return { ...empty, found: true, businessName, address, emails: [...new Set(email)], phones: phone ? [phone] : [], registryNo };
}

/** One card of Airbnb's map search. */
export interface AirbnbCard {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly name: string;
  /** The card says „Business host” (only these pages carry a DSA block). */
  readonly business: boolean;
}

/** The cards of an Airbnb /s/homes map-search page (the embedded StaysSearch results). */
export function parseAirbnbSearch(html: string): AirbnbCard[] {
  const out = new Map<string, AirbnbCard>();
  for (const chunk of html.split('"__typename":"StaySearchResult"').slice(1)) {
    const m = /"demandStayListing":\{"__typename":"DemandStayListing","id":"([A-Za-z0-9+/=]+)","location":\{[^{}]*"coordinate":\{[^{}]*"latitude":(-?[\d.]+),"longitude":(-?[\d.]+)\}/.exec(chunk);
    if (!m) continue;
    const id = /:(\d+)$/.exec(Buffer.from(m[1]!, "base64").toString("utf8"))?.[1];
    if (!id) continue;
    const name = unescapeJson(/"localizedStringWithTranslationPreference":"((?:[^"\\]|\\.)*)"/.exec(chunk)?.[1] ?? "");
    const business = /"body":"(?:Business host|Professional host|Επαγγελματίας οικοδεσπότης)"[^{}]*"type":"HOSTINFO"/.test(chunk);
    out.set(id, { id, lat: Number(m[2]), lon: Number(m[3]), name, business });
  }
  return [...out.values()];
}

/** A map-search box: its centre and half-sizes in km. */
export interface SearchBox {
  readonly lat: number;
  readonly lon: number;
  readonly km: number;
}

/** The map-search URL of a box of ±`km` around a point (English, so the card and block labels are English). */
export function airbnbSearchUrl(lat: number, lon: number, km: number): string {
  const dLat = km / 111;
  const dLon = km / (111 * Math.cos((lat * Math.PI) / 180));
  const f = (x: number) => x.toFixed(5);
  return (
    `https://www.airbnb.com/s/homes?ne_lat=${f(lat + dLat)}&ne_lng=${f(lon + dLon)}&sw_lat=${f(lat - dLat)}&sw_lng=${f(lon - dLon)}` +
    `&search_by_map=true&zoom_level=${km <= 0.1 ? 19 : km <= 0.3 ? 18 : 16}&locale=en`
  );
}

/** Airbnb returns at most one page (~18–20 cards) per box and its paging repeats them: a box this full may hide more. */
export const AIRBNB_PAGE_FULL = 17;

/** The four quarters of a box (a full box is searched again in quarters). */
export function quarterBox(b: SearchBox): SearchBox[] {
  const h = b.km / 2;
  const dLat = h / 111;
  const dLon = h / (111 * Math.cos((b.lat * Math.PI) / 180));
  return [
    { lat: b.lat + dLat, lon: b.lon + dLon, km: h },
    { lat: b.lat + dLat, lon: b.lon - dLon, km: h },
    { lat: b.lat - dLat, lon: b.lon + dLon, km: h },
    { lat: b.lat - dLat, lon: b.lon - dLon, km: h },
  ];
}

// ---- GEMI (GR company register) ------------------------------------------------------------------------------------

const GEMI_HOST = "https://publicity.businessportal.gr";
export const GEMI_RECORD_RE = /^https?:\/\/publicity\.businessportal\.gr\/company\/(\d{6,15})(?:[/?#]|$)/i;
export const gemiRecordUrl = (id: string): string => `${GEMI_HOST}/company/${id}`;

/** One autocomplete hit. */
export interface GemiHit {
  readonly id: string;
  readonly title: string;
  readonly holder: string;
  readonly active: boolean;
}

export function parseGemiAutocomplete(json: string): GemiHit[] {
  try {
    const x = JSON.parse(json) as { payload?: { autocomplete?: { arGemi?: number | string; title?: string; co_name?: string; companyStatusId?: number }[] } };
    return (x.payload?.autocomplete ?? [])
      .filter((h) => h.arGemi != null && String(h.arGemi) !== "-1")
      .map((h) => ({ id: String(h.arGemi), title: String(h.title ?? ""), holder: String(h.co_name ?? ""), active: Number(h.companyStatusId ?? 3) === 3 }));
  } catch {
    return [];
  }
}

/** The company/details JSON → its record. */
export function parseGemiDetails(id: string, json: string): BusinessRecord {
  const url = gemiRecordUrl(id);
  const none: BusinessRecord = { source: "gemi", id, url, found: false, businessName: "", titles: [], address: "", emails: [], phones: [], registryNo: id, active: false };
  let p: {
    company?: { name?: string; namei18n?: string; company_address?: string; companyStatus?: { id?: string } };
    moreInfo?: { telephone?: string | null; email?: string | null };
    titles?: { title?: string; titleI18n?: { title?: string }[] }[];
  } | undefined;
  try {
    p = (JSON.parse(json) as { companyInfo?: { payload?: typeof p } }).companyInfo?.payload;
  } catch {
    return none;
  }
  if (!p?.company) return none;
  const titles = (p.titles ?? []).flatMap((t) => [t.title ?? "", ...(t.titleI18n ?? []).map((x) => x.title ?? "")]).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  const emails = String(p.moreInfo?.email ?? "").toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? [];
  const phones = String(p.moreInfo?.telephone ?? "").split(/[,;/]+/).map((s) => s.trim()).filter((s) => digits(s).length >= 9);
  return {
    ...none,
    found: true,
    businessName: String(p.company.name ?? ""),
    titles: [...new Set([...titles, String(p.company.namei18n ?? "")].filter(Boolean))],
    address: String(p.company.company_address ?? ""),
    emails: [...new Set(emails)],
    phones,
    // 3 = Ενεργή (active); a removed / dissolved company's mailbox is not used
    active: String(p.company.companyStatus?.id ?? "") === "3",
  };
}

// ---- countries ----------------------------------------------------------------------------------------------------

/** The business-record sources a country uses (lexicon `businessRecordSources`). */
export function businessSourcesOf(country: string | null | undefined): BusinessSourceId[] {
  return lexList(country, "businessRecordSources").filter((s): s is BusinessSourceId => (BUSINESS_SOURCES as readonly string[]).includes(s));
}

// ---- polite fetching ----------------------------------------------------------------------------------------------

export const BUSINESS_DATA_DIR = process.env.BUSINESS_RECORD_DIR ?? "/mnt/hdd/citoviso/rc-briefs-data/uzleti-adatlap";
const BRAKE_MS = 60 * 60_000;
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

/** A source refused us (403 / 429): the run stops using it; the next run waits out BRAKE_MS. */
export class BusinessSourceBlocked extends Error {}

interface Req {
  readonly url: string;
  readonly body?: string;
}

/**
 * Per source: one request at a time ≥ gapMs apart, every answer cached on disk (maxAgeMs), a 403 / 429 writes the
 * source's BRAKE file. cacheOnly = never touch the network (a measurement replay, a test).
 */
export class BusinessRecordFetcher {
  private last = new Map<BusinessSourceId, number>();
  readonly stats = { fetched: 0, cached: 0, refused: 0, failed: 0 };
  constructor(
    private readonly dir = BUSINESS_DATA_DIR,
    /** ms between two requests to one source (Airbnb answered 429 after ~50 requests 1.5 s apart, 12-16). */
    private readonly gapMs: Readonly<Record<BusinessSourceId, number>> = { airbnb_business: Number(process.env.CEG_AIRBNB_GAP_MS ?? 6000), gemi: Number(process.env.CEG_GEMI_GAP_MS ?? 3000) },
    private readonly maxAgeMs = 30 * 864e5,
    private readonly cacheOnly = false,
    /** The waits before retrying a refused request; refused after the last one = the hour-long brake. */
    private readonly backoffMs: readonly number[] = [60_000, 180_000, 600_000],
  ) {}
  private brakeFile(src: BusinessSourceId): string {
    return path.join(this.dir, src, "BRAKE");
  }
  braked(src: BusinessSourceId): boolean {
    const f = this.brakeFile(src);
    return existsSync(f) && Date.now() - statSync(f).mtimeMs < BRAKE_MS;
  }
  private file(src: BusinessSourceId, r: Req): string {
    return path.join(this.dir, src, "cache", createHash("sha1").update(`${r.url}\n${r.body ?? ""}`).digest("hex"));
  }
  /** Store an answer in the cache (a check's fixture; a replay). */
  put(src: BusinessSourceId, r: Req, text: string): void {
    const f = this.file(src, r);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, text);
  }
  /** The cached answer only (no request). */
  cached(src: BusinessSourceId, r: Req): string | null {
    const f = this.file(src, r);
    return existsSync(f) ? readFileSync(f, "utf8") : null;
  }
  async get(src: BusinessSourceId, r: Req, maxAgeMs = this.maxAgeMs): Promise<string | null> {
    const f = this.file(src, r);
    if (existsSync(f) && Date.now() - statSync(f).mtimeMs < maxAgeMs) {
      this.stats.cached++;
      return readFileSync(f, "utf8");
    }
    if (this.cacheOnly) return existsSync(f) ? readFileSync(f, "utf8") : null;
    if (this.braked(src)) throw new BusinessSourceBlocked(`${src}: fék (403/429 egy órán belül)`);
    // a 429 / 403 is often a short throttle (Airbnb 12-16: a 429, then 200 a few minutes later): back off and retry
    // (BACKOFF_MS), and brake the source for an hour only when every retry is refused
    let res: Response | null = null;
    for (let attempt = 0; ; attempt++) {
      const wait = (this.last.get(src) ?? 0) + this.gapMs[src] - Date.now();
      if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
      this.last.set(src, Date.now());
      try {
        res = await fetch(r.url, {
          method: r.body ? "POST" : "GET",
          headers: {
            "user-agent": UA,
            "accept-language": "en-US,en;q=0.9",
            accept: r.body ? "application/json, text/plain, */*" : "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            ...(r.body ? { "content-type": "application/json" } : {}),
          },
          body: r.body,
          signal: AbortSignal.timeout(30_000),
        });
      } catch {
        this.stats.failed++;
        return null;
      }
      if (res.status !== 403 && res.status !== 429) break;
      this.stats.refused++;
      if (attempt >= this.backoffMs.length) {
        mkdirSync(path.dirname(this.brakeFile(src)), { recursive: true });
        writeFileSync(this.brakeFile(src), `${new Date().toISOString()} ${res.status} ${r.url}\n`);
        throw new BusinessSourceBlocked(`${src}: HTTP ${res.status} (${attempt + 1}×)`);
      }
      await new Promise((ok) => setTimeout(ok, this.backoffMs[attempt]));
    }
    if (!res.ok) {
      this.stats.failed++;
      return null;
    }
    const text = await res.text();
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, text);
    this.stats.fetched++;
    return text;
  }

  static listingReq(id: string): Req {
    return { url: `${airbnbRoomUrl(id)}?locale=en` };
  }
  static gemiReq(id: string): Req {
    return { url: `${GEMI_HOST}/api/company/details`, body: JSON.stringify({ query: { arGEMI: id }, token: null, language: "el" }) };
  }
  async airbnbListing(id: string): Promise<BusinessRecord | null> {
    const html = await this.get("airbnb_business", BusinessRecordFetcher.listingReq(id));
    return html ? parseAirbnbBusiness(id, html) : null;
  }
  /**
   * The cards around a point. Airbnb answers one page per box, so a dense place hides listings (Chania old town
   * 12-16: a ±0.6 km box gave 36 cards and missed the lead's own listing 30 m from its pin; a ±0.06 km box had it):
   * a small box at the pin, split into quarters while full (down to `minKm`), then one wider box for an offset pin.
   * Searches are cached for 7 days.
   */
  async airbnbCards(lat: number, lon: number, innerKm = 0.12, outerKm = 0.45, minKm = 0.03, maxSearches = 6): Promise<AirbnbCard[]> {
    const out = new Map<string, AirbnbCard>();
    const queue: SearchBox[] = [{ lat, lon, km: innerKm }];
    let searches = 0;
    const search = async (b: SearchBox): Promise<number> => {
      searches++;
      const html = await this.get("airbnb_business", { url: airbnbSearchUrl(b.lat, b.lon, b.km) }, 7 * 864e5);
      const cards = html ? parseAirbnbSearch(html) : [];
      for (const c of cards) out.set(c.id, c);
      return cards.length;
    };
    while (queue.length && searches < maxSearches - 1) {
      const b = queue.shift()!;
      if ((await search(b)) >= AIRBNB_PAGE_FULL && b.km / 2 >= minKm) {
        // the quarter holding the pin first
        queue.push(...quarterBox(b).sort((x, y) => Math.hypot(x.lat - lat, x.lon - lon) - Math.hypot(y.lat - lat, y.lon - lon)));
      }
    }
    await search({ lat, lon, km: outerKm });
    return [...out.values()];
  }
  async gemiAutocomplete(term: string): Promise<GemiHit[]> {
    const t = term.trim();
    if (t.length < 3) return [];
    const json = await this.get("gemi", { url: `${GEMI_HOST}/api/autocomplete/${encodeURIComponent(t)}`, body: JSON.stringify({ token: null, language: "el" }) }, 7 * 864e5);
    return json ? parseGemiAutocomplete(json) : [];
  }
  async gemiRecord(id: string): Promise<BusinessRecord | null> {
    const json = await this.get("gemi", BusinessRecordFetcher.gemiReq(id));
    return json ? parseGemiDetails(id, json) : null;
  }
}

// ---- finding a lead's records --------------------------------------------------------------------------------------

/** The farthest business card read (an Airbnb pin may sit off the lodging's Maps pin). */
export const AIRBNB_MAX_KM = 0.6;
/** Business-host cards read per lead at most (nearest first). */
export const AIRBNB_MAX_READS = 8;

/** The words a company-register name search is tried with: the lead name's distinctive words (Latin and Greek). */
export function registerSearchTerms(name: string, city: string): string[] {
  const keys = businessNameKeys(name, city);
  const terms = new Set<string>();
  for (const k of keys) {
    const words = k.split(" ").filter((w) => w.length >= 4);
    if (words.length) terms.add(words.sort((a, b) => b.length - a.length).slice(0, 2).join(" "));
  }
  return [...terms].slice(0, 2);
}

export interface FoundRecord {
  readonly rec: BusinessRecord;
  readonly how: "phone" | "name_town";
  readonly km: number | null;
}

/**
 * The records of a lead's country's sources that PROVE it (each source asked politely, cached). Airbnb: the business
 * cards within AIRBNB_MAX_KM of the pin, nearest first; GEMI: the autocomplete hits of the lead's distinctive name
 * words whose title / holder carries the same words, then their details. A GEMI number an Airbnb block printed is read
 * too (its register record may hold another address of the same business).
 */
export async function findBusinessRecords(
  lead: BusinessLead,
  sources: readonly BusinessSourceId[],
  f: BusinessRecordFetcher,
  seen: { read: number; cards: number; hits: number } = { read: 0, cards: 0, hits: 0 },
): Promise<FoundRecord[]> {
  const out: FoundRecord[] = [];
  const gemiIds = new Set<string>();
  if (sources.includes("airbnb_business") && lead.lat != null && lead.lon != null && !f.braked("airbnb_business")) {
    const cards = (await f.airbnbCards(lead.lat, lead.lon))
      .map((c) => ({ c, km: kmBetween(lead.lat!, lead.lon!, c.lat, c.lon) }))
      .filter((x) => x.c.business && x.km <= AIRBNB_MAX_KM)
      .sort((a, b) => a.km - b.km)
      .slice(0, AIRBNB_MAX_READS);
    seen.cards += cards.length;
    for (const { c, km } of cards) {
      const rec = await f.airbnbListing(c.id);
      seen.read++;
      if (!rec?.found) continue;
      const withTitle: BusinessRecord = { ...rec, titles: [...new Set([...rec.titles, c.name].filter(Boolean))] };
      const how = businessRecordProvesLead(withTitle, lead);
      if (how) {
        out.push({ rec: withTitle, how, km });
        if (withTitle.registryNo && sources.includes("gemi")) gemiIds.add(withTitle.registryNo);
      }
    }
  }
  if (sources.includes("gemi") && !f.braked("gemi")) {
    const leadKeys = new Set(businessNameKeys(lead.name, lead.city));
    for (const term of registerSearchTerms(lead.name, lead.city)) {
      for (const h of await f.gemiAutocomplete(term)) {
        seen.hits++;
        if (!h.active) continue;
        const parts = [h.title, ...h.title.split(/,\s+/), h.holder];
        if (parts.some((p) => businessNameKeys(p, lead.city).some((k) => leadKeys.has(k)))) gemiIds.add(h.id);
      }
    }
    for (const id of [...gemiIds].slice(0, 4)) {
      const rec = await f.gemiRecord(id);
      seen.read++;
      if (!rec?.found) continue;
      const how = businessRecordProvesLead(rec, lead);
      if (how) out.push({ rec, how, km: null });
    }
  }
  return out;
}

// ---- the evidence gate's rule ---------------------------------------------------------------------------------------

/** The source and record id of a business-record page URL, or null. */
export function businessRecordOf(url: string): { source: BusinessSourceId; id: string } | null {
  const a = AIRBNB_ROOM_RE.exec(url);
  if (a) return { source: "airbnb_business", id: a[1]! };
  const g = GEMI_RECORD_RE.exec(url);
  if (g) return { source: "gemi", id: g[1]! };
  return null;
}

let gateFetcher: BusinessRecordFetcher | null = null;
/** The fetcher the evidence gate reads records with (a test / a measurement sets a cache-only one). */
export function setBusinessGateFetcher(f: BusinessRecordFetcher | null): void {
  gateFetcher = f;
}

/**
 * The evidence gate's business-record rule (contactEvidence ②a): `url` is a business record's page (an Airbnb listing
 * with a DSA block, a GEMI company page) → true when the record proves the lead (businessRecordProvesLead) and `email`
 * is the owner's own mailbox on it; false when the record does not prove it; undefined when the URL is no business
 * record, or the record could not be read (the gate's other rules judge it then). The record is read through the
 * polite fetcher (GEMI's page is a script app — its data comes from its JSON endpoint, not from the page's HTML).
 */
export async function businessRecordEvidence(url: string, lead: BusinessLead, email: string): Promise<boolean | undefined> {
  const r = businessRecordOf(url);
  if (!r) return undefined;
  const f = gateFetcher ?? (gateFetcher = new BusinessRecordFetcher(existsSync(path.dirname(BUSINESS_DATA_DIR)) ? BUSINESS_DATA_DIR : path.join(process.env.TMPDIR ?? "/tmp", "citoviso-uzleti-adatlap")));
  let rec: BusinessRecord | null;
  try {
    rec = r.source === "gemi" ? await f.gemiRecord(r.id) : await f.airbnbListing(r.id);
  } catch {
    return undefined;
  }
  if (!rec) return undefined;
  // an Airbnb page without a DSA block is an ordinary listing: the gate's portal rules judge it
  if (!rec.found) return r.source === "gemi" ? false : undefined;
  if (!businessRecordProvesLead(rec, lead)) return false;
  return ownerMailboxes(rec, lead.name).own.includes(email.trim().toLowerCase());
}
