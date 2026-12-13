// ORSZÁGONKÉNTI FELADÓ-POSTAFIÓK (owner 2026-11-30: „Ok” — ADR-0529, the continuation of ADR-0521).
//
// Every country's cold letter leaves from a mailbox of ITS OWN sender's name on the cold domain:
// `Ana Kovačić` → ana.kovacic@getcitoviso.com, `Мария Иванова` → maria.ivanova@… (no accents, no Cyrillic:
// transliterated). The From DISPLAY name stays the original spelling (countrySender.ts).
//
// ONE rule, every path:
//   · the expected mailbox = transliterated local part of the country's OWN name (the row's sender_name,
//     else the emergency env OUTREACH_FOLLOWUP_SENDER_NAME_<CC>; never the home default — the owner's name
//     never becomes a mailbox) @ the cold lane's domain;
//   · the mailbox COUNTS only once the machine created it (country.sender_mailbox, written after the API
//     said success) AND it is the expected one — a renamed country is not ready until its new mailbox exists;
//   · on the cold lane a foreign country without its mailbox (not created yet, renamed, or the COLD_MAILBOX_*
//     env missing) KEEPS SENDING from the lane's box (COLD_OUTREACH_FROM, the display name still the country's
//     own) — coordinator 2026-11-30: any deploy must be safe before the provisioning ran. The house gets an
//     alert (once per country per Budapest day) and the readiness is YELLOW; never the owner's mailbox;
//   · HU without an own row name keeps today's lane mailbox (COLD_OUTREACH_FROM);
//   · without a cold lane (dev boxes, the test suites) there is no mailbox notion: everything as before.
//
// Passwords are NEVER stored: each mailbox's password is derived from one secret (COLD_MAILBOX_KEY,
// HMAC per address) — the prod box needs it to send, the dev box's replies collector to read.
// Renaming → a NEW mailbox; the old one is kept (sender_mailbox_old) and its replies are still read.
import { createHmac } from "node:crypto";
import { sql } from "kysely";
import { config } from "../config.js";
import { allCountriesSync, countryConfigSync, refreshCountries, resolveCountryCode, type CountryConfig } from "../country.js";
import { envSenderName, sameSenderName, SENDER_HOME_COUNTRY } from "./countrySender.js";
import { budapestIsoDay } from "../text/budapestTime.js";
import { transliterate } from "../text/translit.js";

/** Local parts the machine never creates (role boxes, the lane's own box). */
export const RESERVED_MAILBOX_LOCALS: ReadonlySet<string> = new Set([
  "ajanlat", "info", "admin", "postmaster", "abuse", "hostmaster", "webmaster", "noreply", "no-reply",
  "support", "foglalas", "mailer-daemon", "root", "dmarc",
]);

const norm = (s: string | null | undefined): string => (s ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();

/** The bare address of `Name <a@b>` or `a@b`, lower-cased ("" when none). */
export function bareMailbox(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  const m = /<([^>]+)>/.exec(s);
  const a = (m ? m[1]! : s).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) ? a : "";
}

/** The cold lane's domain (getcitoviso.com) — "" when the lane has no sender. */
export function coldMailDomain(): string {
  return bareMailbox(config.coldOutreach.from).split("@")[1] ?? "";
}

/** The cold lane is on: own transport AND own sender (coldLane.ts coldLaneActive, without the import cycle). */
function laneOn(): boolean {
  return Boolean(config.coldOutreach.smtpUrl && config.coldOutreach.from);
}

// Cyrillic (BG/RU/UK/SR/MK — the Bulgarian Streamlined System for BG's own letters, the common Latin
// reading for the rest), Greek, and the Latin letters NFD does not decompose.
const TRANSLIT: Readonly<Record<string, string>> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht",
  ъ: "a", ь: "y", ю: "yu", я: "ya", ё: "yo", ы: "y", э: "e", є: "ye", і: "i", ї: "yi", ґ: "g", ђ: "dj",
  ј: "j", љ: "lj", њ: "nj", ћ: "c", џ: "dz", ѓ: "gj", ќ: "kj", ѕ: "dz",
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m", ν: "n",
  ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
  ß: "ss", æ: "ae", ø: "o", œ: "oe", đ: "d", ł: "l", ð: "d", þ: "th", ı: "i", ħ: "h", ŀ: "l",
};

/**
 * The mailbox local part of a person's name: lower-case ASCII, accents dropped, Cyrillic/Greek
 * transliterated, words joined by dots (`Ana Kovačić` → `ana.kovacic`, `Мария Иванова` → `maria.ivanova`).
 * "" when nothing usable is left.
 */
export function mailboxLocalPart(name: string | null | undefined): string {
  // Bulgarian Streamlined System: a word-final „-ия” is „-ia” (Мария → Maria), not „-iya”.
  const lower0 = norm(name).toLowerCase().replace(/ия(?=$|[^\p{L}])/gu, "ia");
  // Greek goes through the ONE ELOT 743 transliteration (digraphs: Παπαδοπούλου → papadopoulou,
  // not the letter-by-letter papadopoyloy); Cyrillic and Latin are unchanged by it here.
  const lower = /[\u0370-\u03ff]/.test(lower0) ? transliterate(lower0).toLowerCase() : lower0;
  let out = "";
  for (const ch of lower) out += TRANSLIT[ch] ?? ch;
  out = out.normalize("NFD").replace(/\p{M}/gu, "");
  out = out.replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").replace(/\.{2,}/g, ".");
  return out.slice(0, 48).replace(/\.+$/, "");
}

/** The country's OWN sender name (row → env; never the home default) — what its mailbox is named after. */
export function ownSenderNameOf(cfg: Pick<CountryConfig, "iso2" | "senderName"> | null, iso: string): string {
  const own = norm(cfg?.senderName) || envSenderName(iso);
  if (!own) return "";
  // A row holding the owner's own name by mistake counts as none, in every country (countrySender.ts).
  if (sameSenderName(own, config.outreachFollowupSenderName)) return "";
  return own;
}

/** The mailbox address a country SHOULD have now; null = none (no own name, no cold domain, unusable name). */
export function expectedMailbox(country: string | null | undefined, cfgIn?: Pick<CountryConfig, "iso2" | "senderName"> | null): string | null {
  const iso = resolveCountryCode(country) ?? norm(country).toUpperCase();
  const domain = coldMailDomain();
  if (!iso || !domain) return null;
  const cfg = cfgIn === undefined ? countryConfigSync(iso) : cfgIn;
  const local = mailboxLocalPart(ownSenderNameOf(cfg, iso));
  if (!local || RESERVED_MAILBOX_LOCALS.has(local)) return null;
  return `${local}@${domain}`;
}

/**
 * Does this country need a mailbox of its own before it may send? Every country on the cold lane — HU too
 * (owner 2026-12-06: „Külön generált e-mail-címről, amit figyelünk megállás nélkül”). No country given counts
 * as HU (an offline sample of a Hungarian lead).
 */
export function mailboxRequired(country: string | null | undefined): boolean {
  void SENDER_HOME_COUNTRY;
  return laneOn();
}

/**
 * The country's own sending mailbox: the CREATED one, only while it is the expected one, and only while
 * the secret its password derives from is set (without it the box cannot log in).
 * null = none — the letter goes from the lane's box (mailboxFallback), HU keeps the lane box anyway.
 */
export function countryMailbox(country: string | null | undefined, cfgIn?: CountryConfig | null): string | null {
  if (!laneOn() || !config.coldOutreach.mailboxKey) return null;
  const iso = resolveCountryCode(country) ?? norm(country).toUpperCase();
  if (!iso) return null;
  const cfg = cfgIn === undefined ? countryConfigSync(iso) : cfgIn;
  const made = cfg?.senderMailbox ?? null;
  const want = expectedMailbox(iso, cfg);
  return made && want && made === want ? made : null;
}

/** Ready as far as the mailbox goes: not required, or created and current. */
export function mailboxReady(country: string | null | undefined, cfgIn?: CountryConfig | null): boolean {
  return !mailboxRequired(country) || countryMailbox(country, cfgIn) !== null;
}

/** A letter on the cold lane whose country has no ready mailbox — it is NOT sent (owner 2026-12-06). */
export function mailboxFallback(country: string | null | undefined, cfgIn?: CountryConfig | null): boolean {
  return mailboxRequired(country) && countryMailbox(country, cfgIn) === null;
}

/** Why a country's own mailbox is not in use (operator language). */
export function mailboxMissingReason(country: string | null | undefined): string {
  const iso = (resolveCountryCode(country) ?? norm(country)).toUpperCase();
  const want = expectedMailbox(iso);
  const made = countryConfigSync(iso)?.senderMailbox ?? null;
  if (!config.coldOutreach.mailboxKey) return `a COLD_MAILBOX_KEY (és a COLD_MAILBOX_* beállítások) hiányzik a gépről — a(z) ${iso} postafiókja (${want ?? "—"}) nem használható`; // i18n-exempt: operátori kimenet
  if (!want) return `a(z) ${iso} országnak nincs saját feladóneve, így postafiókja sem (Országok › Kiküldés › Feladó neve)`; // i18n-exempt: operátori kimenet
  if (made && made !== want) return `a(z) ${iso} feladóneve megváltozott — az új postafiók (${want}) még nem készült el (npx tsx scripts/country-mailbox.mts --go)`; // i18n-exempt: operátori kimenet
  return `a(z) ${iso} országnak még nincs postafiókja (${want}) — létrehozás: npx tsx scripts/country-mailbox.mts --go`; // i18n-exempt: operátori kimenet
}

// ── Fallback alert ──────────────────────────────────────────────────────────────────────────────
// A foreign letter that left from the lane's box tells the house — once per country per Budapest day
// (house_alert_once claim; an in-process memo spares the DB on every letter). Only the LIVE host alerts:
// a dev box or a gate with a simulated lane must never mail the real recipients.

/** Where a fallback is reported; the gate swaps it to count without a DB or a mail. */
export type MailboxFallbackSink = (iso: string, reason: string, day: string) => Promise<void>;

const realFallbackSink: MailboxFallbackSink = async (iso, reason, day) => {
  const { isLiveHost } = await import("../invoicing/keyGuard.js");
  if (!isLiveHost(config.publicBaseUrl ?? "")) {
    console.warn(`[country-mailbox] ${iso}: a levél a közös hideg fiókról ment (${reason}) — nem éles gép, riasztás nincs`);
    return;
  }
  const { claimOnce } = await import("../console/stallWatch.js");
  if (!(await claimOnce(`mailbox-fallback:${iso}:${day}`, "mailbox-fallback"))) return;
  // Self-healing (owner 2026-12-01: no manual step): the machine tries to make the missing mailbox right away;
  // the next letter then leaves from it. The alert says what happened either way.
  const made = await ensureCountryMailbox(iso);
  const healed = countryMailbox(iso) !== null;
  const { alertHouse } = await import("../console/houseAlert.js");
  await alertHouse({
    tag: "mailbox-fallback",
    subject: healed
      ? `Citoviso: ${iso} — egy hideg levél nem ment ki (nem volt saját postafiók); a gép most létrehozta` // i18n-exempt: house alert (operator)
      : `Citoviso: ${iso} — a hideg levél nem megy ki, nincs saját postafiók`, // i18n-exempt: house alert (operator)
    text:
      `A(z) ${iso} ország hideg levele ma NEM ment ki: saját postafiók nélkül az ország nem küld ` + // i18n-exempt: house alert (operator)
      `(tulaj 2026-12-06 — a közös fiók nem helyettesíti).\n\nOk: ${reason}\n\n` + // i18n-exempt: house alert (operator)
      (healed
        ? `A gép a riasztás előtt létrehozta a fiókot (${countryMailbox(iso)}) — a következő levél már onnan megy, teendő nincs.` // i18n-exempt: house alert (operator)
        : `Az automatikus létrehozás nem sikerült (${made?.detail ?? "—"}). Teendő: az ország feladóneve (Országok › Kiküldés), az éles .env COLD_MAILBOX_* beállításai, majd \`npx tsx scripts/country-mailbox.mts --go\`. ` + // i18n-exempt: house alert (operator)
          `Addig az ország levele nem megy ki; ez a riasztás országonként naponta egyszer jön.`), // i18n-exempt: house alert (operator)
  });
};

let fallbackSink: MailboxFallbackSink = realFallbackSink;
const fallbackNoted = new Set<string>();

/** Swap the fallback sink (null = the real one); also forgets the in-process memo. */
export function setMailboxFallbackSink(sink: MailboxFallbackSink | null): void {
  fallbackSink = sink ?? realFallbackSink;
  fallbackNoted.clear();
}

/** Report one fallback letter. Fire-and-forget: never throws, never delays the send. */
export function noteMailboxFallback(country: string): void {
  const iso = (resolveCountryCode(country) ?? norm(country)).toUpperCase();
  const day = budapestIsoDay(new Date()); // the house's own day (the alert dedupe), not a customer clock
  const key = `${iso}:${day}`;
  if (fallbackNoted.has(key)) return;
  fallbackNoted.add(key);
  let reason = "";
  try {
    reason = mailboxMissingReason(iso);
  } catch {
    reason = "—";
  }
  fallbackSink(iso, reason, day).catch((err: unknown) => {
    fallbackNoted.delete(key);
    console.error(`[country-mailbox] ${iso}: a riasztás nem ment ki: ${(err as Error).message}`); // i18n-exempt: operátori kimenet
  });
}

/** Every country mailbox the replies collector reads: the current ones and those of earlier names. */
export function replyMailboxes(rows: readonly Pick<CountryConfig, "senderMailbox" | "senderMailboxOld">[] = allCountriesSync()): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    for (const a of [r.senderMailbox, ...(r.senderMailboxOld ?? [])]) {
      const b = bareMailbox(a);
      if (b) out.add(b);
    }
  }
  return [...out].sort();
}

/** Is `address` one of the cold domain's mailboxes (the lane box or a country's)? */
export function isColdDomainMailbox(address: string | null | undefined): boolean {
  const a = bareMailbox(address);
  const d = coldMailDomain();
  return Boolean(a && d && a.endsWith(`@${d}`));
}

// ── Passwords: derived, never stored ─────────────────────────────────────────────────────────────

const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** The password of one country mailbox: HMAC-SHA256(COLD_MAILBOX_KEY, address) → 24 base-62 chars + fixed classes. */
export function mailboxPassword(address: string, key: string = config.coldOutreach.mailboxKey): string {
  if (!key) throw new Error("COLD_MAILBOX_KEY nincs beállítva — az országos postafiók jelszava ebből származik."); // i18n-exempt: operátori kimenet
  const mac = createHmac("sha256", key).update(bareMailbox(address) || address.trim().toLowerCase()).digest();
  let s = "";
  for (let i = 0; i < 24; i++) s += B62[mac[i]! % 62];
  return `Cv7-${s}`;
}

/** host/port of the cold lane's SMTP (the country mailboxes live on the same hosting). */
export function coldSmtpEndpoint(): { host: string; port: number } | null {
  try {
    const u = new URL(config.coldOutreach.smtpUrl);
    return u.hostname ? { host: u.hostname, port: Number(u.port || (u.protocol === "smtps:" ? 465 : 587)) } : null;
  } catch {
    return null;
  }
}

/** The nodemailer transport options of one country mailbox (same host as the lane, own login). */
export function mailboxSmtpOptions(address: string): { host: string; port: number; secure: boolean; requireTLS: boolean; auth: { user: string; pass: string } } {
  const ep = coldSmtpEndpoint();
  if (!ep) throw new Error("COLD_OUTREACH_SMTP_URL nincs beállítva — az országos postafiók a hideg sáv szerverén él."); // i18n-exempt: operátori kimenet
  return { host: ep.host, port: ep.port, secure: ep.port === 465, requireTLS: ep.port !== 465, auth: { user: bareMailbox(address), pass: mailboxPassword(address) } };
}

// ── Provisioning ────────────────────────────────────────────────────────────────────────────────

export interface MailboxApi {
  /** Every mailbox of the hosting: address → id. */
  list(): Promise<Map<string, string>>;
  create(local: string, password: string, note: string): Promise<void>;
  setPassword(id: string, password: string): Promise<void>;
}

/** The hosting's mailbox API (rest.websupport.hu v1, HMAC-SHA1 signed). Measured 2026-11-30: hosting 26458344. */
export function hostingMailboxApi(): MailboxApi {
  const ws = config.domains.websupport;
  const hid = config.coldOutreach.mailboxHostingId;
  const did = config.coldOutreach.mailboxDomainId;
  if (!ws.apiKey || !ws.apiSecret) throw new Error("WEBSUPPORT_API_KEY / WEBSUPPORT_API_SECRET hiányzik."); // i18n-exempt: operátori kimenet
  if (!hid || !did) throw new Error("COLD_MAILBOX_HOSTING_ID / COLD_MAILBOX_DOMAIN_ID hiányzik."); // i18n-exempt: operátori kimenet
  const user = ws.userId || "self";
  const call = async (method: "GET" | "POST", path: string, body?: unknown): Promise<Record<string, unknown>> => {
    const ts = Math.floor(Date.now() / 1000);
    // The signed path never carries the query string (measured 2026-09-06 — websupport-probe.mts).
    const sig = createHmac("sha1", ws.apiSecret).update(`${method} ${path.split("?")[0]} ${ts}`).digest("hex");
    const resp = await fetch(`https://rest.websupport.hu${path}`, {
      method,
      headers: {
        authorization: `Basic ${Buffer.from(`${ws.apiKey}:${sig}`).toString("base64")}`,
        date: new Date(ts * 1000).toUTCString(),
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) throw new Error(`${method} ${path.split("?")[0]} → HTTP ${resp.status} ${JSON.stringify(json).slice(0, 200)}`);
    // Validation failures answer 200 with status:"error" (the API's documented shape).
    if (method === "POST" && json.status !== "success") throw new Error(`${path} → ${JSON.stringify(json.errors ?? json).slice(0, 300)}`);
    return json;
  };
  return {
    async list() {
      const out = new Map<string, string>();
      for (let page = 1; page <= 20; page++) {
        const r = await call("GET", `/v1/user/${user}/hosting/${hid}/mailbox?page=${page}&pagesize=100`);
        const items = Array.isArray(r.items) ? (r.items as { id?: unknown; email?: unknown; deleted?: unknown }[]) : [];
        for (const it of items) if (!it.deleted && typeof it.email === "string") out.set(it.email.toLowerCase(), String(it.id));
        if (items.length < 100) break;
      }
      return out;
    },
    async create(local, password, note) {
      // countryCheck=false: the prod VPS logs in from outside the default SK/CZ/HU/AT list (reference memory).
      await call("POST", `/v1/user/${user}/hosting/${hid}/domain/${did}/mailbox`, { email: local, password, countryCheck: false, note });
    },
    async setPassword(id, password) {
      await call("POST", `/v1/user/${user}/hosting/${hid}/domain/${did}/mailbox/${id}`, { password, countryCheck: false });
    },
  };
}

export interface ProvisionResult {
  readonly country: string;
  /** created = new mailbox · updated = existed, password re-set · recorded = mock (no API) · unchanged = already current · skipped = nothing to do / cannot */
  readonly status: "created" | "updated" | "recorded" | "unchanged" | "skipped" | "planned";
  readonly address: string | null;
  readonly detail: string;
}

/**
 * Make the country's mailbox exist and record it. Idempotent: an existing mailbox gets the derived
 * password again (so the send and the collector can always log in), a current record is left alone.
 * `dryRun` plans only. Provider 'mock' records without an API call (dev / gates).
 */
export async function provisionCountryMailbox(
  country: string,
  opts: { readonly dryRun?: boolean; readonly api?: MailboxApi | null; readonly force?: boolean } = {},
): Promise<ProvisionResult> {
  const iso = (resolveCountryCode(country) ?? country).toUpperCase();
  const cfg = countryConfigSync(iso);
  if (!cfg) return { country: iso, status: "skipped", address: null, detail: "nincs ilyen ország-sor" }; // i18n-exempt: operátori kimenet
  const want = expectedMailbox(iso, cfg);
  if (!want) {
    return { country: iso, status: "skipped", address: null, detail: coldMailDomain() ? "nincs saját feladónév (vagy a név nem adható postafióknak)" : "nincs hideg sáv (COLD_OUTREACH_FROM) — nincs postafiók-domain" }; // i18n-exempt: operátori kimenet
  }
  if (cfg.senderMailbox === want && !opts.force) return { country: iso, status: "unchanged", address: want, detail: "már megvan" }; // i18n-exempt: operátori kimenet
  const mock = config.coldOutreach.mailboxProvider !== "websupport" && !opts.api;
  if (opts.dryRun) return { country: iso, status: "planned", address: want, detail: mock ? "mock: csak felírná" : "létrehozná / jelszót állítana, majd felírná" }; // i18n-exempt: operátori kimenet
  let status: ProvisionResult["status"] = "recorded";
  if (!mock) {
    const api = opts.api ?? hostingMailboxApi();
    const pass = mailboxPassword(want);
    const existing = (await api.list()).get(want);
    if (existing) {
      await api.setPassword(existing, pass);
      status = "updated";
    } else {
      await api.create(want.split("@")[0]!, pass, `Citoviso ${iso} cold outreach sender (${cfg.senderName ?? ""})`.slice(0, 200));
      status = "created";
    }
  }
  const { db } = await import("../db/client.js");
  const prev = cfg.senderMailbox;
  const old = [...new Set([...(cfg.senderMailboxOld ?? []), ...(prev && prev !== want ? [prev] : [])])].filter((a) => a !== want);
  await db
    .updateTable("country")
    .set({ sender_mailbox: want, sender_mailbox_old: sql`${old}::text[]`, updated_at: sql`now()` } as never)
    .where("iso2", "=", iso)
    .execute();
  await refreshCountries();
  return { country: iso, status, address: want, detail: prev && prev !== want ? `új név → új fiók; a régi (${prev}) olvasva marad` : "kész" }; // i18n-exempt: operátori kimenet
}

/**
 * The new-country flow's hook (countryStore.saveCountry): after a save, the mailbox of the (new) name is
 * made. Never throws — a failure leaves the country NOT ready, and readiness says why.
 */
export async function ensureCountryMailbox(country: string): Promise<ProvisionResult | null> {
  if (!mailboxRequired(country) && !expectedMailbox(country)) return null;
  try {
    return await provisionCountryMailbox(country);
  } catch (err) {
    console.error(`[country-mailbox] ${country}: ${(err as Error).message}`);
    return { country, status: "skipped", address: null, detail: (err as Error).message.slice(0, 200) };
  }
}
