// Replies collector (ADR-0339) — reads the replies to our outreach where they land,
// on THIS Debian box, and posts them to the host that owns the leads:
//   --sms    the GSM modem's gammu `inbox` (shared with MineREAL)  → every 60 s
//   --email  the Zoho mailbox (INBOX + the Sent folder)            → every 120 s
// Both READ-ONLY (contract: assets/design-refs/console/valaszok/README.md): the gammu
// `Processed` flag is never written; IMAP is EXAMINE + UID SEARCH + BODY.PEEK only.
//
// The SERVER decides what is a reply (src/replies/store.ts matchReply): a sender we
// never reached out to is dropped there, not stored. This side only filters the
// obvious non-replies (our own BCC copies, bounces, DMARC reports, auto-replies) and
// keeps a small state file so a message is posted once, not every minute.
//
// Runs from the MAIN tree via citoviso-replies-{sms,email}.timer. Env (main-tree .env):
//   SMS_RELAY_URL / SMS_RELAY_SECRET — the same host + bearer as the SMS relay;
//   GAMMU_DB_USER / GAMMU_DB_PASSWORD — the gammu SQL store (--sms);
//   REPLIES_IMAP_URL > REGISTRY_IMAP_URL > SMTP_URL — the mailbox (--email).
// A failed POST leaves the state untouched: the next tick re-sends the same batch.
//
// Poe's tickets (ADR-0340): the ingest answer lists the open replies that still have no
// suggestion; for each, ONE ticket file goes to ~/poe/beerkezo/ (never rewritten — a file
// that exists is skipped). The link is the server's own console URL when it knows it,
// else REPLIES_CONSOLE_URL (default: the prod console).
//
// Poe's samples (owner 2026-11-28, 0162): the ingest answer also carries the answers that went out
// (with Poe's suggestion beside each) whenever something new went out since the file's mark; the
// collector rewrites ~/poe/mintak/kikuldott-valaszok.md from it (src/replies/sampleFile.ts).
//
//   tsx scripts/replies-collect.mts --sms|--email [--dry]

import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config } from "../src/config.js";
import { assembleInbox, oursBefore, readInbox, readSent } from "../src/replies/gammu.js";
import { coldImapCreds, ImapReader, imapCreds, imapDate, imapQuote, notAReply, parseInternalDate, replyFolders, type ImapCreds } from "../src/replies/imap.js";
import { mailImages, parseMail, stripQuoted, type MailImage } from "../src/replies/mime.js";
import { mailboxPassword } from "../src/outreach/countryMailbox.js";
import { parseBounce } from "../src/replies/bounce.js";
import { renderSampleFile, sampleMarkOf } from "../src/replies/sampleFile.js";
import type { SentReplySample } from "../src/replies/store.js";

const args = process.argv.slice(2);
const MODE = args.includes("--sms") ? "sms" : args.includes("--email") ? "email" : null;
const DRY = args.includes("--dry");
/**
 * Owner 2026-11-30: a one-off look-back — every reply folder of every mailbox is re-read from this many
 * days ago (the server is idempotent on the key, and never touches an operator's mark). Without it a
 * folder seen for the first time reaches back REPLY_FIRST_DAYS.
 */
const SINCE_ARG = args.indexOf("--since-days");
const SINCE_DAYS = SINCE_ARG >= 0 ? Math.max(1, Math.min(365, Number(args[SINCE_ARG + 1]) || 30)) : 0;
const BASE = (process.env.SMS_RELAY_URL ?? "").replace(/\/$/, "");
const SECRET = config.smsRelaySecret;
const STATE_DIR = process.env.REPLIES_STATE_DIR || path.join(os.homedir(), ".claude");
const DAY = 86_400;
const BATCH = 40;

if (!MODE) {
  console.error("használat: tsx scripts/replies-collect.mts --sms|--email [--dry]");
  process.exit(2);
}
if (!DRY && (!BASE || !SECRET)) {
  console.log(`[replies-${MODE}] SMS_RELAY_URL / SMS_RELAY_SECRET nincs beállítva — nincs teendő.`);
  process.exit(0);
}

interface Item {
  channel: "sms" | "email";
  key: string;
  from: string;
  fromName?: string | null;
  receivedAt: string;
  subject?: string | null;
  text: string;
  ours?: { at?: string | null; subject?: string | null; text?: string | null; to?: string[] } | null;
  /** 0168: the mailbox (its IMAP account) the reply arrived in, and whether that is the cold lane's. */
  mailbox?: string | null;
  coldLane?: boolean;
  /** ADR-XXXX: the Message-IDs the reply names (In-Reply-To + References). */
  refs?: string[];
}

interface NeedsSuggestion {
  id: string;
  lead: string;
  leadId: string;
  channel: "sms" | "email";
  sender: string;
  body: string;
  receivedAt: string;
  url?: string | null;
  /** ADR-0455: the conversation's language (the lead's); null = its country has no row. */
  lang?: string | null;
  /** The SMS sign-off in that language. */
  signature?: string;
  /** NEMZETKÖZI B: the lead's zone (its country row); absent/null = Budapest only. */
  timeZone?: string | null;
  /** 0171: the new plan from the lead's own facts (unit count / its photos); absent = none (or an older server). */
  ownerPlan?: { units: number | null; kind: "apartment" | "room" | null; evidence: string | null; photos: number; state: "waiting" | "ready" | "failed"; link: string | null } | null;
}

/** Plan orszag-szuro-forditas ⑫: a conversation Bábel still owes translations for (ADR-0412). */
interface NeedsTranslation {
  id: string;
  lead: string;
  leadId: string;
  channel: string;
  lang: string;
  receivedAt: string;
  url?: string | null;
  items: { part: "body" | "ours" | "outreach" | "suggestion" | "answer"; target: string; hash: string; text: string }[];
}

interface IngestReply {
  accepted: string[];
  dropped: number;
  answered: number;
  needsSuggestion: NeedsSuggestion[];
  needsTranslation: NeedsTranslation[];
  /** Owner 2026-11-28: the answers that went out (Poe's samples); items null = nothing new since our mark. */
  sentSamples: { mark: string; items: SentReplySample[] | null } | null;
  /** 11-30: what the server did with the posted bounces (resent / no other address / refused; sender-side spam blocks). */
  bounces?: { resent: number; noAddress: number; refused: number; senderBlock?: { requeued: number; refused: number; switchedOff: boolean } } | null;
  /** The bounce rule the server applies (absent = 1: it reads every permanent failure as the address's). */
  bounceRule?: number;
  /** 0168: the reply rule the server applies (absent = 1: outreach senders only, INBOX only). */
  replyRule?: number;
  /** ADR-0529: every country mailbox (current + earlier names); absent = an older server. */
  mailboxes?: string[];
}

async function post(body: { items: Item[]; checked: string[]; answered?: { key: string; at: string }[]; samplesMark?: string | null; bounces?: { address: string; status: string; at: string; diagnostic: string | null; messageId?: string | null }[] }): Promise<IngestReply> {
  if (DRY) {
    console.log(JSON.stringify(body, null, 2));
    return { accepted: body.items.map((i) => i.key), dropped: 0, answered: 0, needsSuggestion: [], needsTranslation: [], sentSamples: null, bounceRule: BOUNCE_RULE, replyRule: REPLY_RULE };
  }
  const resp = await fetch(`${BASE}/api/replies/ingest`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
    body: JSON.stringify(body),
  });
  if (!resp.ok) throw new Error(`/api/replies/ingest → HTTP ${resp.status}`);
  const r = (await resp.json()) as Partial<IngestReply>;
  return {
    accepted: r.accepted ?? [],
    dropped: Number(r.dropped ?? 0),
    answered: Number(r.answered ?? 0),
    needsSuggestion: Array.isArray(r.needsSuggestion) ? r.needsSuggestion : [],
    needsTranslation: Array.isArray(r.needsTranslation) ? r.needsTranslation : [],
    sentSamples: r.sentSamples && typeof r.sentSamples.mark === "string" ? r.sentSamples : null,
    bounces: r.bounces ?? null,
    bounceRule: Number(r.bounceRule ?? 1),
    replyRule: Number(r.replyRule ?? 1),
    ...(Array.isArray(r.mailboxes) ? { mailboxes: r.mailboxes.filter((m): m is string => typeof m === "string") } : {}),
  };
}

/** Post in batches (the endpoint's body cap); `checked` rides on the last one. */
async function postAll(items: Item[], checked: string[], answered: { key: string; at: string }[] = []): Promise<IngestReply> {
  const out: IngestReply = { accepted: [], dropped: 0, answered: 0, needsSuggestion: [], needsTranslation: [], sentSamples: null };
  const samplesMark = currentSampleMark();
  for (let i = 0; i < items.length || i === 0; i += BATCH) {
    const last = i + BATCH >= items.length;
    const r = await post({ items: items.slice(i, i + BATCH), checked: last ? checked : [], answered: last ? answered : [], samplesMark });
    out.accepted.push(...r.accepted);
    out.dropped += r.dropped;
    out.answered += r.answered;
    out.needsSuggestion = r.needsSuggestion;
    out.needsTranslation = r.needsTranslation;
    out.sentSamples = r.sentSamples;
    out.bounceRule = r.bounceRule;
    out.replyRule = r.replyRule;
    if (r.mailboxes) out.mailboxes = r.mailboxes;
  }
  // ADR-0529: the server's list of country mailboxes, kept for the next mailbox round (and the next tick).
  if (out.mailboxes && !DRY) saveState(MAILBOX_LIST, { at: new Date().toISOString(), mailboxes: out.mailboxes });
  await writePoeTickets(out.needsSuggestion);
  writePoeSamples(out.sentSamples);
  await writeBabelTickets(out.needsTranslation);
  return out;
}

// ── 0171: the lead's own photos (reply attachments) ─────────────────────────────────
/** One photo per request (the server normalises and judges it); a failure is logged, never stops the round. */
async function postPhotos(photosOf: Map<string, MailImage[]>, accepted: Set<string>): Promise<void> {
  for (const [key, images] of photosOf) {
    if (!accepted.has(key)) continue;
    for (const img of images) {
      if (DRY) {
        console.log(`[replies-${MODE}] (dry) kép: ${key} · ${img.name ?? "névtelen"} · ${img.data.length} B`);
        continue;
      }
      try {
        const resp = await fetch(`${BASE}/api/replies/photos`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
          body: JSON.stringify({ key, name: img.name, data: img.data.toString("base64") }),
        });
        const j = (await resp.json().catch(() => ({}))) as { ok?: boolean; reason?: string; unit?: number | null };
        // an older server (404) simply has no such route yet: the next mail brings the photos after the deploy
        if (resp.ok) console.log(`[replies-${MODE}] kép ${img.name ?? "névtelen"} → ${j.ok ? `a lead saját képe${j.unit ? ` (${j.unit}. egység)` : ""}` : `kihagyva: ${j.reason ?? "?"}`}`);
        else console.log(`[replies-${MODE}] kép ${img.name ?? "névtelen"} → HTTP ${resp.status}`);
      } catch (e) {
        console.error(`[replies-${MODE}] kép feltöltése elhasalt (${img.name ?? "névtelen"}): ${(e as Error).message}`);
      }
    }
  }
}

// ── Poe's tickets ────────────────────────────────────────────────────────────────

const POE_INBOX = process.env.POE_INBOX_DIR || path.join(os.homedir(), "poe", "beerkezo");
const CONSOLE = (process.env.REPLIES_CONSOLE_URL || "https://admin.citoviso.com").replace(/\/$/, "");

/** Budapest calendar day of an ISO instant, YYYY-MM-DD. */
const bpDay = (iso: string): string => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Budapest" });

/** One ticket per reply that still needs a suggestion — written once, never overwritten. */
function poeTicket(n: NeedsSuggestion, consoleBase: string): { name: string; body: string } {
  const name = `${bpDay(n.receivedAt)}-${n.leadId.slice(0, 8)}-valasz-${n.id.slice(0, 8)}.md`;
  const url = n.url || `${consoleBase}/?reply=${encodeURIComponent(n.id)}#replies`;
  const ch = n.channel === "sms" ? "SMS" : "e-mail";
  // The operator box reads Budapest; a foreign lead's own local time rides beside it (NEMZETKÖZI B).
  // country-layer-check ALLOW: operator-facing ticket stamp (Poe works on the Budapest box).
  const at = new Date(n.receivedAt).toLocaleString("hu-HU", { timeZone: "Europe/Budapest" }) +
    (n.timeZone && n.timeZone !== "Europe/Budapest"
      ? ` (a lead helyi ideje: ${new Date(n.receivedAt).toLocaleString("hu-HU", { timeZone: n.timeZone })}, ${n.timeZone})`
      : "");
  const foreign = Boolean(n.lang && n.lang !== "hu");
  const sig = n.signature || "A Citoviso csapata";
  // ADR-0455: a non-Hungarian conversation says its language — Poe answers in it. A Hungarian
  // ticket stays as it was (no extra line).
  const langLine =
    n.lang === null
      ? `- ⛔ A lead országa nincs az ország-rétegben — a nyelv ismeretlen: ne írj javaslatot, jelezd a koordinátornak.\n`
      : n.lang && n.lang !== "hu"
        ? `- Nyelv: **${n.lang}** — a javaslatot EZEN a nyelven írod (a lead nyelve), magázó/udvarias formában.\n`
        : "";
  // 0171 (brief 2026-12-01): the lead told us its unit count / sent its photos → its plan is re-rendered
  // with them on the SAME link it already has; the answer offers that link (sent only with the owner's yes).
  const op = n.ownerPlan;
  const opKind = op?.kind === "room" ? "szoba" : "apartman";
  const ownerLine = op
    ? `- 🆕 Új terv a lead saját adataival: ${[op.units ? `${op.units} ${opKind} (a válaszából: „${op.evidence ?? ""}”)` : null, op.photos ? `${op.photos} saját kép` : null].filter(Boolean).join(" · ")}` +
      ` — ${op.state === "ready" ? "elkészült" : op.state === "failed" ? "⛔ az újrarenderelés elakadt, linket NE írj, jelezd a koordinátornak" : "készül (pár percen belül kész)"}.` +
      (op.link && op.state !== "failed" ? ` A link (ugyanaz, amit a lead már kapott): ${op.link} — a javaslatba ezt írd: a frissített terv ezen a linken nézhető meg.` : "") +
      `\n`
    : "";
  const body =
    `# Válasz-javaslat — ${n.lead}\n\n` +
    `- Válasz a konzolon: ${url}\n` +
    `- Csatorna: ${ch} · feladó: ${n.sender} · érkezett: ${at}\n` +
    langLine +
    ownerLine +
    `\n` +
    `## A beérkezett szöveg\n\n` +
    n.body.split("\n").map((l) => `> ${l}`).join("\n") +
    `\n\n## Szabályok (RUNBOOK „Válasz-javaslat”)\n\n` +
    `- A javaslatot a konzolon, a válasz alatti lenyíló javaslat-űrlapon teszed le, a poe fiókkal. KÜLDENI TILOS — az operátor küldi.\n` +
    `- Forrás nélkül tényt nem írsz (a lead Forrás-csomagja és a beszélgetés a forrás).\n` +
    `- Árat CSAK az élő árlistából (a konzol árazás-lapja — pricing_config), soha emlékezetből.\n` +
    (n.channel === "sms"
      ? `- SMS: legfeljebb 5 rész (a konzol számolja), aláírás: „${sig}”.\n`
      : foreign
        ? `- E-mail: a tárgy „Re: …” (a lead nyelvén szokásos alakban), aláírás: a lead nyelvén szokásos udvarias zárás (a „Üdvözlettel,” megfelelője) + a megkeresés-levél márka-aláírása (konfigból — a mi korábbi levelünk alján látod).\n`
        : `- E-mail: a tárgy „Re: …”, aláírás: „Üdvözlettel,” + a megkeresés-levél márka-aláírása (konfigból — a mi korábbi levelünk alján látod).\n`) +
    (foreign ? `- Magázol (a lead nyelvének udvarias formája); személynév aláírásként soha.\n` : `- Magázol; személynév aláírásként soha.\n`) +
    // NEMZETKÖZI B (tulaj 2026-11-22): the refusal is recognised in ANY language. The mark itself is
    // language-independent — „elutasító/nem érintett” (RUNBOOK §6b), whatever the reply's language; „ne keressük” stays the owner's.
    (foreign
      ? `- ⛔ Elutasító / nem érintett (bármely nyelven: pl. hr „ne, hvala”, „ne zanima me”, „nemojte me više kontaktirati”, „nisam vlasnik”): a „mire alapoztam” mező ELSŐ sora pontosan „elutasító/nem érintett — a tulaj dönt” (magyarul, bármely nyelvű a válasz; RUNBOOK §6b), és a javaslat csak udvarias tudomásulvétel a lead nyelvén — ajánlat, ár, link nélkül. A „ne keressük” gombot a tulaj nyomja meg.\n`
      : "") +
    `- A „mire alapoztam” mezőbe soronként írd, honnan vetted (pl. „árazás: élő árlista”).\n`;
  return { name, body };
}

async function writePoeTickets(list: NeedsSuggestion[]): Promise<void> {
  if (!list.length) return;
  if (DRY) {
    for (const n of list) console.log(`[replies-${MODE}] (dry) Poe-jegy: ${poeTicket(n, CONSOLE).name}`);
    return;
  }
  if (!fs.existsSync(POE_INBOX)) return;
  let made = 0;
  for (const n of list) {
    const t = poeTicket(n, CONSOLE);
    try {
      fs.writeFileSync(path.join(POE_INBOX, t.name), t.body, { flag: "wx" });
      made++;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
  if (made) console.log(`[replies-${MODE}] ${made} új Poe-jegy a ${POE_INBOX}-ban.`);
}

// ── Poe's sample file (owner 2026-11-28) ─────────────────────────────────────────────────

const POE_SAMPLES = process.env.POE_SAMPLES_FILE || path.join(os.homedir(), "poe", "mintak", "kikuldott-valaszok.md");

function currentSampleMark(): string | null {
  try {
    return sampleMarkOf(fs.readFileSync(POE_SAMPLES, "utf8"));
  } catch {
    return null;
  }
}

/** Rewrites the file only when the server sent items (something new went out since our mark). */
function writePoeSamples(s: IngestReply["sentSamples"]): void {
  if (!s?.items) return;
  const poeHome = path.dirname(path.dirname(POE_SAMPLES));
  if (!fs.existsSync(poeHome)) return;
  const md = renderSampleFile(s.mark, s.items);
  if (DRY) {
    console.log(`[replies-${MODE}] (dry) Poe-minták: ${s.items.length} → ${POE_SAMPLES}`);
    return;
  }
  fs.mkdirSync(path.dirname(POE_SAMPLES), { recursive: true });
  const tmp = `${POE_SAMPLES}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, md);
  fs.renameSync(tmp, POE_SAMPLES);
  console.log(`[replies-${MODE}] Poe-minták frissítve: ${s.items.length} kiment válasz → ${POE_SAMPLES}`);
}

// ── Bábel's translation tickets (plan orszag-szuro-forditas ⑫, ADR-0412) ─────────────────

const BABEL_INBOX = process.env.BABEL_INBOX_DIR || path.join(os.homedir(), "babel", "beerkezo");

const PART_NAME: Record<NeedsTranslation["items"][number]["part"], string> = {
  body: "a bejövő üzenet",
  ours: "a kiküldött megkeresés",
  outreach: "a kiküldött megkeresés (messenger-kísérőszöveg)",
  suggestion: "Poe javasolt válasza",
  answer: "AZ OPERÁTOR VÁLASZA — EZ MEGY KI a szállásadónak",
};

/**
 * One ticket per conversation and per SET of owed parts: the name carries a fingerprint of the
 * (part, target, source-hash) list, so a new part (Poe's suggestion lands) or a changed source
 * makes a new ticket, an unchanged one is never rewritten.
 */
function babelTicket(n: NeedsTranslation, consoleBase: string): { name: string; body: string } {
  const fp = createHash("sha256").update(n.items.map((i) => `${i.part}:${i.target}:${i.hash}`).sort().join("|")).digest("hex").slice(0, 8);
  const name = `${bpDay(n.receivedAt)}-forditas-${n.id.slice(0, 8)}-${fp}.md`;
  const url = n.url || `${consoleBase}/?reply=${encodeURIComponent(n.id)}#replies`;
  const body =
    `# Fordítás — ${n.lead} (beszélgetés nyelve: ${n.lang})\n\n` +
    `- Konzol: ${url}\n` +
    `- A fordítást a konzolon, a beszélgetés alatti „Fordítás letétele (Bábel)” lenyílóban teszed le, a babel fiókkal — részenként és célnyelvenként egy űrlap.\n` +
    `- Az operátor ezt olvassa a saját konzol-nyelvén; hűen fordíts, semmit ne tegyél hozzá és ne hagyj el (név, szám, ár, link marad, ahogy van). Az eredeti szöveg a fordítás alatt mindig látszik.\n` +
    `- Ha az űrlap „a forrás-szöveg közben megváltozott” hibát ad: egy újabb jegy jön a friss szöveggel, azt fordítsd.\n\n` +
    n.items
      .map((i) => `## ${PART_NAME[i.part]} → ${i.target} (ujjlenyomat ${i.hash})\n\n` + i.text.split("\n").map((l) => `> ${l}`).join("\n"))
      .join("\n\n") +
    // 0167 (plan valasz-visszaforditas): the operator wrote in their own language; this translation leaves.
    (n.items.some((i) => i.part === "answer")
      ? `\n\n---\n**Az operátor válasza ELSŐBBSÉGES:** a küldés rád vár, a fordításod a beszélgetés nyelvén (${n.lang}) MEGY KI a szállásadónak, ` +
        `tulaj-jóváhagyás nélkül. Természetes, udvarias szöveg legyen (magázás, a megkeresés hangján); semmit ne tegyél hozzá, ne hagyj el (név, szám, ár, link marad). ` +
        `Ha a szöveg már a célnyelven van, tedd le változatlanul. Űrlap: „Fordítás letétele (Bábel)” → „Az operátor válasza → …”. ` +
        `Ha „a forrás-szöveg közben megváltozott” vagy „nem vár fordítás” hibát kapsz: az operátor visszavonta, nincs teendő.`
      : "") +
    `\n`;
  return { name, body };
}

async function writeBabelTickets(list: NeedsTranslation[]): Promise<void> {
  if (!list.length) return;
  if (DRY) {
    for (const n of list) console.log(`[replies-${MODE}] (dry) Bábel-jegy: ${babelTicket(n, CONSOLE).name}`);
    return;
  }
  if (!fs.existsSync(BABEL_INBOX)) return;
  let made = 0;
  for (const n of list) {
    const t = babelTicket(n, CONSOLE);
    try {
      fs.writeFileSync(path.join(BABEL_INBOX, t.name), t.body, { flag: "wx" });
      made++;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
  if (made) console.log(`[replies-${MODE}] ${made} új Bábel-jegy a ${BABEL_INBOX}-ban.`);
}

function loadState<T>(file: string, empty: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return empty;
  }
}

function saveState(file: string, s: unknown): void {
  if (DRY) return;
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
  fs.renameSync(tmp, file);
}

const hash = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 16);

// ── SMS ──────────────────────────────────────────────────────────────────────────

interface SmsState {
  /** key → hash of what was last posted (a late part changes the text → re-post). */
  posted: Record<string, string>;
}

async function collectSms(): Promise<void> {
  if (!config.gammuDb.user) {
    console.log("[replies-sms] GAMMU_DB_USER nincs beállítva — nincs teendő.");
    return;
  }
  const file = path.join(STATE_DIR, "citoviso-replies-sms.json");
  const state = loadState<SmsState>(file, { posted: {} });
  const now = Math.floor(Date.now() / 1000);
  const msgs = assembleInbox(await readInbox(config.gammuDb, now - 30 * DAY), now);
  const fresh = msgs.filter((m) => state.posted[m.key] !== hash(m.text));
  const sent = fresh.length ? await readSent(config.gammuDb, [...new Set(fresh.map((m) => m.from))], now - 90 * DAY) : [];
  const items: Item[] = fresh.map((m) => {
    const ours = oursBefore(sent, m.from, Math.floor(Date.parse(m.receivedAt) / 1000));
    return { channel: "sms", key: m.key, from: m.from, receivedAt: m.receivedAt, text: m.text, ours: ours ? { at: ours.at, text: ours.text } : null };
  });
  const r = await postAll(items, ["sms"]);
  // Posted once is enough whether stored or dropped; forget what fell out of the window.
  const live = new Set(msgs.map((m) => m.key));
  const posted: Record<string, string> = {};
  for (const [k, v] of Object.entries(state.posted)) if (live.has(k)) posted[k] = v;
  for (const m of fresh) posted[m.key] = hash(m.text);
  saveState(file, { posted });
  console.log(`[replies-sms] ${msgs.length} üzenet a 30 napban, ${items.length} új → ${r.accepted.length} válasz, ${r.dropped} nem lead.`);
}

// ── E-mail ───────────────────────────────────────────────────────────────────────

interface PendingReply {
  key: string;
  address: string;
  receivedAt: string;
}

interface FolderMark {
  uidValidity: number;
  lastUid: number;
}

interface EmailState {
  /** INBOX's mark (kept at the top level: the state files written before 11-30 carry it here). */
  uidValidity: number;
  lastUid: number;
  /** 0168: the server's reply rule as last seen (it answers every post); 2 = it takes platform replies. */
  serverReplyRule?: number;
  /** 0168: the rule the one-off look-back was made under (REPLY_RULE = done). */
  replyRule?: number;
  /** 11-30: the marks of the other reply folders (Junk, Zoho's Notification / Newsletter, Trash, …), by IMAP name. */
  folders?: Record<string, FolderMark>;
  /** 11-30: the last UID the bounce scan looked at (its own mark: 0 = look back 14 days once). */
  bounceUid?: number;
  /** The bounce reading rule the mark was made under; a newer rule (BOUNCE_RULE) re-reads the 14 days once. */
  bounceRule?: number;
  /** Accepted, not yet answered replies: watched in the Sent folder for 30 days. */
  pending: PendingReply[];
}

const REPLY_FIRST_DAYS = 14;
/** 0168: the reply rule this collector reads under — every folder, platform replies welcome. */
const REPLY_RULE = 3;
/** The one-off look-back once the server applies REPLY_RULE (owner 2026-11-30: „nézzük át … ami mégis megérkezett”). */
const LOOKBACK_DAYS = 35;
const SENT_FALLBACK = "Elk&APw-ld&APY-tt";
/** The bounce reading rule (2 = 11-30: the Diagnostic-Code rides along, the server tells sender blocks apart). */
const BOUNCE_RULE = 3;
const BOUNCE_BATCH = 200;
// Names a mailbox may use for its Sent folder when it does not flag it \Sent (modified UTF-7 as LISTed).
const SENT_NAMES = /^(INBOX[./])?(Sent|Sent Items|Sent Messages|Elk&APw-ld&APY-tt)$/i;
/**
 * The mailbox's Sent folder, or null when it has none. The cold lane's hosting mailbox (Websupport) has
 * no \Sent flag and no Zoho-style „Elküldött” folder: the old fixed fallback made EXAMINE fail, the whole
 * round threw before saveState, and no cold-lane reply was collected from 2026-11-19 to 11-22 (measured:
 * 2 872 failed rounds in citoviso-replies-email.log). Without a Sent folder the replies are still collected;
 * only the "which letter did it answer" lookup and the Sent-folder auto-answer detection are skipped.
 */
async function sentFolder(imap: ImapReader): Promise<string | null> {
  const all = await imap.list();
  return all.find((f) => /\\Sent\b/i.test(f.flags))?.name ?? all.find((f) => SENT_NAMES.test(f.name))?.name ?? null;
}


/** One mailbox, one state file: the platform mailbox and the cold lane's each keep their own UIDs. */
async function collectEmail(creds: ImapCreds, stateName: string, coldLane = false): Promise<void> {
  const file = path.join(STATE_DIR, stateName);
  const state = loadState<EmailState>(file, { uidValidity: 0, lastUid: 0, pending: [] });
  const imap = new ImapReader(creds);
  await imap.open();
  try {
    // What each reply answers: its In-Reply-To in the Sent folder (looked up after the reply folders are read).
    const sent = await sentFolder(imap);
    // Until the SERVER applies the new rule (it says so in every answer) only INBOX is read, as before: an
    // older server would drop a platform reply and the folder marks would move past it for good. The first
    // round under a server at REPLY_RULE re-reads every folder LOOKBACK_DAYS back, once (idempotent there).
    const serverReady = (state.serverReplyRule ?? 1) >= REPLY_RULE;
    const lookback = SINCE_DAYS || (serverReady && (state.replyRule ?? 1) < REPLY_RULE ? LOOKBACK_DAYS : 0);
    const folderList = serverReady || SINCE_DAYS ? replyFolders(await imap.list(), sent) : ["INBOX"];
    const since = new Date(Date.now() - 14 * DAY * 1000);
    const marks: Record<string, FolderMark> = { ...(state.folders ?? {}), INBOX: { uidValidity: state.uidValidity, lastUid: state.lastUid } };
    const nextMarks: Record<string, FolderMark> = {};
    const mails: { uid: number; folder: string; validity: number; at: Date | null; mail: ReturnType<typeof parseMail>; images: MailImage[] }[] = [];
    let newCount = 0;
    let validity = state.uidValidity;
    for (const folder of folderList) {
      const fv = await imap.examine(folder);
      if (folder.toUpperCase() === "INBOX") validity = fv;
      const m = marks[folder.toUpperCase() === "INBOX" ? "INBOX" : folder];
      const fresh = lookback > 0 || !m || fv !== m.uidValidity || !m.lastUid;
      const from = new Date(Date.now() - (lookback || REPLY_FIRST_DAYS) * DAY * 1000);
      const uids = (await imap.uidSearch(fresh ? `SINCE ${imapDate(from)}` : `UID ${m!.lastUid + 1}:*`)).filter((u) => fresh || u > m!.lastUid);
      // A look-back re-read never moves a mark backwards; a new UIDVALIDITY starts the folder over.
      nextMarks[folder.toUpperCase() === "INBOX" ? "INBOX" : folder] = { uidValidity: fv, lastUid: Math.max(m && fv === m.uidValidity ? m.lastUid : 0, ...uids) };
      newCount += uids.length;
      // Headers first: the inbox is mostly our own BCC copies — those bodies are not fetched.
      const heads = await imap.uidFetch(uids, "(UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT AUTO-SUBMITTED X-AUTOREPLY X-AUTORESPOND PRECEDENCE)])");
      const wanted = heads
        .filter((h) => {
          const p = parseMail(Buffer.concat([h.literals[0] ?? Buffer.alloc(0), Buffer.from("\r\n")]));
          return p.from.address && !notAReply(p.from.address, p.subject, p.autoSubmitted, creds);
        })
        .map((h) => h.uid);
      for (const f of await imap.uidFetch(wanted, "(UID INTERNALDATE BODY.PEEK[])"))
        mails.push({ uid: f.uid, folder, validity: fv, at: parseInternalDate(f.internalDate), mail: parseMail(f.literals[0] ?? Buffer.alloc(0)), images: mailImages(f.literals[0] ?? Buffer.alloc(0)) });
    }
    if (lookback) console.log(`[replies-email] ${stateName}: visszamenőleges olvasás ${lookback} napra, ${folderList.length} mappa (${folderList.join(", ")})`);
    if (sent) await imap.examine(sent);
    else console.log(`[replies-email] ${stateName}: nincs Elküldött mappa — a válaszok bejönnek, a „melyik levelünkre” párosítás kimarad.`);
    const items: Item[] = [];
    // 0171: the photos a reply carries, by its key — posted once the reply itself is accepted.
    const photosOf = new Map<string, MailImage[]>();
    for (const { uid, folder, validity: fv, at, mail, images } of mails) {
      const text = stripQuoted(mail.text);
      if (!text) continue;
      let ours: Item["ours"] = null;
      if (sent && mail.inReplyTo) {
        const hit = await imap.uidSearch(`HEADER Message-ID ${imapQuote(mail.inReplyTo)}`);
        if (hit.length) {
          const [o] = await imap.uidFetch([hit[hit.length - 1]!], "(UID INTERNALDATE BODY.PEEK[])");
          if (o) {
            const om = parseMail(o.literals[0] ?? Buffer.alloc(0));
            const oat = om.date ?? parseInternalDate(o.internalDate);
            // `to`: whom OUR letter went to — a reply from another address of the same business
            // (a forward, a colleague) still belongs to that lead (11-30: two such replies were dropped).
            const to = [...new Set([...om.to.toLowerCase().matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g)].map((x) => x[0]))].slice(0, 10);
            ours = { at: oat ? oat.toISOString() : null, subject: om.subject || null, text: om.text.replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500) || null, to };
          }
        }
      }
      const receivedAt = (at ?? mail.date ?? new Date()).toISOString();
      // A mail with no Message-ID keeps its INBOX key as it was; another folder's UID is its own.
      const itemKey = `email:${mail.messageId || (folder.toUpperCase() === "INBOX" ? `uid:${fv}:${uid}` : `uid:${folder}:${fv}:${uid}`)}`;
      if (images.length) photosOf.set(itemKey, images);
      items.push({
        channel: "email",
        key: itemKey,
        from: mail.from.address,
        fromName: mail.from.name,
        receivedAt,
        subject: mail.subject || null,
        text,
        ours,
        mailbox: creds.user.toLowerCase(),
        coldLane,
        refs: [...new Set([mail.inReplyTo, ...mail.references].filter((x) => !!x))].slice(0, 20),
      });
    }

    // Auto-answered: a mail went from the Sent folder to that address after the reply.
    const cutoff = Date.now() - 30 * DAY * 1000;
    const pending = state.pending.filter((p) => Date.parse(p.receivedAt) > cutoff);
    const answered: { key: string; at: string }[] = [];
    for (const p of sent ? pending : []) {
      const recv = new Date(p.receivedAt);
      const hit = await imap.uidSearch(`TO ${imapQuote(p.address)} SINCE ${imapDate(recv)}`);
      if (!hit.length) continue;
      const dates = (await imap.uidFetch(hit, "(UID INTERNALDATE)")).map((f) => parseInternalDate(f.internalDate)).filter((d): d is Date => !!d && d > recv);
      if (dates.length) answered.push({ key: p.key, at: new Date(Math.min(...dates.map((d) => d.getTime()))).toISOString() });
    }

    const r = await postAll(items, ["email"], answered);
    await postPhotos(photosOf, new Set(r.accepted));
    const done = new Set(answered.map((a) => a.key));
    const accepted = new Set(r.accepted);
    const nextPending = pending.filter((p) => !done.has(p.key) && !accepted.has(p.key));
    const watched = new Set(nextPending.map((p) => p.key));
    for (const it of items) if (accepted.has(it.key) && !done.has(it.key) && !watched.has(it.key)) nextPending.push({ key: it.key, address: it.from, receivedAt: it.receivedAt });
    // 11-30 (coordinator): a permanent bounce means the lead never got the letter — the server re-queues the
    // same outreach to a corrected address (outreach/bounceResend.ts). Own scan and mark, INBOX again.
    await imap.examine("INBOX");
    // A changed reading rule re-reads the 14 days once (11-30: the sender-side spam blocks the old rule
    // read as address failures) — but only once the SERVER applies it (it says so in every reply): the
    // collector here updates on land, the server on deploy, and an old server would take a sender block
    // for the address's failure. Until then the sender blocks are held back, and the re-read after the
    // deploy brings them. The server is idempotent on what it already handled.
    const serverRule = r.bounceRule ?? 1;
    const ruleNow = serverRule >= BOUNCE_RULE ? BOUNCE_RULE : (state.bounceRule ?? 1);
    const reread = serverRule >= BOUNCE_RULE && (state.bounceRule ?? 1) < BOUNCE_RULE;
    const bounceUid = validity === state.uidValidity && !reread ? (state.bounceUid ?? 0) : 0;
    const bUids = (await imap.uidSearch(bounceUid ? `UID ${bounceUid + 1}:*` : `SINCE ${imapDate(since)}`)).filter((u) => !bounceUid || u > bounceUid);
    const bHeads = bUids.length ? await imap.uidFetch(bUids, "(UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM)])") : [];
    const daemon = bHeads
      .filter((h) => /^(mailer-daemon|postmaster)@/i.test(parseMail(Buffer.concat([h.literals[0] ?? Buffer.alloc(0), Buffer.from("\r\n")])).from.address ?? ""))
      .map((h) => h.uid);
    const bounces: { address: string; status: string; at: string; diagnostic: string | null; messageId?: string | null }[] = [];
    let heldBlocks = 0;
    for (const f of daemon.length ? await imap.uidFetch(daemon, "(UID INTERNALDATE BODY.PEEK[])") : []) {
      const at = parseInternalDate(f.internalDate) ?? new Date();
      const b = parseBounce((f.literals[0] ?? Buffer.alloc(0)).toString("utf8"), at);
      // A sender block in the PLATFORM mailbox is neither the address's failure nor the cold lane's signal.
      if (b && b.senderBlock && !coldLane) console.log(`[replies-email] ${stateName}: feladó-oldali elutasítás (${b.status}) ${b.address} — nem a cím hibája, nem küldjük be`);
      else if (b && b.senderBlock && serverRule < BOUNCE_RULE) heldBlocks++;
      else if (b) bounces.push({ address: b.address, status: b.status, at: b.at.toISOString(), diagnostic: b.diagnostic, messageId: b.messageId ?? null });
    }
    if (heldBlocks) console.log(`[replies-email] ${stateName}: ${heldBlocks} feladó-oldali spam-elutasítás visszatartva — a szerver még nem ismeri a szabályt (deploy után újraolvassuk)`);
    // In batches: the ingest reads at most 500 per call, and a re-read of 14 days must not lose the newest.
    for (let i = 0; i < bounces.length; i += BOUNCE_BATCH) {
      const part = bounces.slice(i, i + BOUNCE_BATCH);
      const br = DRY ? null : await post({ items: [], checked: [], bounces: part });
      console.log(`[replies-email] ${stateName}: ${part.length} visszapattanás → ${JSON.stringify(br?.bounces ?? null)}`);
    }
    const { INBOX: inboxMark, ...otherMarks } = nextMarks;
    saveState(file, { uidValidity: inboxMark?.uidValidity ?? validity, lastUid: inboxMark?.lastUid ?? state.lastUid, folders: otherMarks, serverReplyRule: r.replyRule ?? 1, replyRule: lookback && serverReady ? REPLY_RULE : (state.replyRule ?? 1), pending: nextPending, bounceUid: Math.max(bounceUid, ...bUids), bounceRule: ruleNow });
    console.log(`[replies-email] ${stateName}: ${folderList.length} mappa, ${newCount} új levél, ${items.length} jelölt → ${r.accepted.length} válasz, ${r.dropped} nem lead; ${r.answered} automatikusan megválaszolva.`);
  } finally {
    await imap.close();
  }
}

// ── ADR-0529: the country mailboxes ─────────────────────────────────────────────────────────────

const MAILBOX_LIST = path.join(STATE_DIR, "citoviso-replies-mailboxes.json");

/**
 * The IMAP logins of the country mailboxes: the list the server last gave, each on the cold lane's IMAP
 * host, with its derived password (COLD_MAILBOX_KEY — countryMailbox.ts). Without the key: none, said once.
 */
function countryMailboxesToRead(cold: ImapCreds | null): ImapCreds[] {
  const list = loadState<{ at?: string; mailboxes: string[] }>(MAILBOX_LIST, { mailboxes: [] }).mailboxes;
  const boxes = list.map((m) => m.trim().toLowerCase()).filter((m) => m.includes("@") && m !== cold?.user.toLowerCase());
  if (!boxes.length) return [];
  if (!config.coldOutreach.mailboxKey) {
    console.log(`[replies-email] ${boxes.length} országos postafiók van, de COLD_MAILBOX_KEY nincs beállítva — nem olvasható (${boxes.join(", ")}).`);
    return [];
  }
  const host = cold?.host || process.env.COLD_MAILBOX_IMAP_HOST || "imap.websupport.hu";
  return boxes.map((user) => ({ host, user, pass: mailboxPassword(user) }));
}

try {
  if (MODE === "sms") await collectSms();
  else {
    const creds = imapCreds();
    if (!creds) console.log("[replies-email] nincs IMAP-hitelesítő (REPLIES_IMAP_URL / SMTP_URL) — nincs teendő.");
    else await collectEmail(creds, "citoviso-replies-email.json");
    // The cold lane's mailbox (ADR-0459): replies to getcitoviso.com letters land there.
    const cold = coldImapCreds();
    if (cold) await collectEmail(cold, "citoviso-replies-email-cold.json", true);
    // ADR-0529 (owner 2026-11-30): every country's own mailbox — the current ones and those of earlier names
    // (the server lists them in each ingest answer). One mailbox failing never stops the others.
    for (const box of countryMailboxesToRead(cold)) {
      try {
        await collectEmail(box, `citoviso-replies-email-${box.user.replace(/[^a-z0-9.@-]/gi, "_")}.json`, true);
      } catch (err) {
        console.error(`[replies-email] ${box.user}: hiba (a következő kör újrapróbálja): ${(err as Error).message}`);
      }
    }
  }
} catch (err) {
  // Network / mailbox trouble: one line, the next tick retries (the state did not move).
  console.error(`[replies-${MODE}] hiba (a következő kör újrapróbálja): ${(err as Error).message}`);
}
process.exit(0);
