// Domain-ügyintézés relé Neónak (ADR-XXXX — meglévő domain bekötése). The dev-box side of the
// thread: the live server knows which own-domain threads have news for the colleague (the tenant
// gave a login, a code, a message, or asked for a transfer); Neo lives here, in his RC session.
// Cron, every 2 minutes, from the main tree:
//   */2 * * * * cd /home/citoviso/citoviso && npx tsx scripts/domain-desk-relay.mts >> ~/.claude/domain-desk-relay.log 2>&1
//
// Per thread with news: a task file ~/neo/beerkezo/domain-<domain>-<id8>.md + a prompt typed into
// Neo's tmux; when the prompt went in, the thread is marked handed on the server (one hand-off per
// tenant event). Neo not running → nothing is marked, the next run tries again (and the server's
// 24-hour alert stands behind it). The task file NEVER carries a secret: Neo opens the login on
// the console page (/domain-desk/<id>), on purpose, where it is logged.
//
//   --dry   print what would be handed, change nothing
//   --self-test   the pure parts (task text, tmux lookup) without network

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { config } from "../src/config.js";

const HOME = process.env.HOME ?? "/home/citoviso";
const INBOX = `${HOME}/neo/beerkezo`;
const WATCHDOG = `${HOME}/.claude/rc-watchdog-state.json`;
const BASE = (process.env.SMS_RELAY_URL ?? "").replace(/\/$/, "");
const SECRET = config.smsRelaySecret;
const CONSOLE = (process.env.DOMAIN_DESK_CONSOLE_URL || "https://admin.citoviso.com").replace(/\/$/, "");
const DRY = process.argv.includes("--dry");

export interface PendingItem {
  readonly id: string;
  readonly domain: string;
  readonly status: string;
  readonly at: string;
}

const WHAT: Record<string, string> = {
  awaiting_access: "a vevő írt a szálba (belépés még nincs)",
  access_given: "a vevő megadta a szolgáltatói belépést (vagy a kért kódot / üzenetet)",
  question: "a vevő válaszolt a kérdésünkre",
  transfer_requested: "a vevő inkább ÁTADJA a domaint (nem ad belépést)",
};

export function taskText(it: PendingItem, consoleBase: string): string {
  const url = `${consoleBase}/domain-desk/${it.id}`;
  return (
    `# Domain átkötés — ${it.domain}\n\n` +
    `Mi történt: ${WHAT[it.status] ?? it.status}.\n` +
    `A szál: ${url} (a konzolba a saját fiókoddal, a saját Chrome-odban lépj be).\n\n` +
    `Teendő (RUNBOOK „Domain-ügyintézés” szakasz):\n` +
    `1. Nyisd meg a szálat, olvasd el, mit írt a vevő.\n` +
    `2. Ha van belépés: „Belépés megnyitása” → lépj be a szolgáltatóhoz, a(z) „@” és a „www” A-rekordját állítsd a szerverünk címére ` +
    `(a konzol mutatja), AAAA-t töröld, ha van. Az MX és minden más rekord MARAD. Utána „Beállítva — ellenőrzés indulhat”.\n` +
    `3. Ha a szolgáltató kódot kér (SMS/e-mail): írj a vevőnek a „Küldés kérdésként” gombbal, a vevő nyelvén.\n` +
    `4. Ha a vevő átadja a domaint: írd meg neki a teendőt (a .hu-nál a nyilatkozat), és jelezd a koordinátornak.\n` +
    `⛔ A belépést, a jelszót, a kódot SOHA ne írd fájlba, naplóba, üzenetbe vagy jelentésbe.\n`
  );
}

function load<T>(p: string, empty: T): T {
  try {
    return JSON.parse(readFileSync(p, "utf8")) as T;
  } catch {
    return empty;
  }
}

/** Neo's live RC session → its tmux name (rc-<sid8>), from the watchdog's state. */
export function neoTmux(state: Record<string, unknown> = load(WATCHDOG, {}), has: (n: string) => boolean = tmuxHas): string | null {
  const sessions = (state.sessions ?? state) as Record<string, { title?: string; good_title?: string; retired?: boolean }>;
  for (const [sid, v] of Object.entries(sessions)) {
    const t = `${v?.good_title ?? ""} ${v?.title ?? ""}`;
    if (v && !v.retired && /Neo az Inas/.test(t)) {
      const name = `rc-${sid.slice(0, 8)}`;
      if (has(name)) return name;
    }
  }
  return null;
}

function tmuxHas(name: string): boolean {
  try {
    execFileSync("tmux", ["has-session", "-t", name], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function call(handed: readonly string[]): Promise<PendingItem[]> {
  const r = await fetch(`${BASE}/api/domain-desk/pending`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${SECRET}` },
    body: JSON.stringify({ handed }),
  });
  if (!r.ok) throw new Error(`/api/domain-desk/pending → HTTP ${r.status}`);
  const j = (await r.json()) as { items?: PendingItem[] };
  return Array.isArray(j.items) ? j.items : [];
}

async function main(): Promise<void> {
  if (process.argv.includes("--self-test")) {
    const it = { id: "0e5c2d1a-0000-4000-8000-000000000001", domain: "pelda.hu", status: "access_given", at: "" };
    const t = taskText(it, "https://console.example");
    const fails: string[] = [];
    if (!t.includes("/domain-desk/0e5c2d1a-")) fails.push("a jegy nem hivatkozik a szálra");
    if (/jelsz[oó]\s*:/i.test(t) || t.includes("password")) fails.push("a jegy titkot sugall");
    if (!t.includes("MX")) fails.push("a jegy nem mondja ki, hogy az MX marad");
    const tm = neoTmux({ sessions: { "abcdef1234": { title: "Neo az Inas", retired: false }, "ffff0000aa": { title: "más" } } }, () => true);
    if (tm !== "rc-abcdef12") fails.push(`a tmux-név rossz: ${tm}`);
    if (neoTmux({ sessions: { "abcdef1234": { title: "Neo az Inas", retired: true } } }, () => true) !== null) fails.push("visszavont Neót választott");
    console.log(fails.length ? `SELF-TEST BUKOTT:\n- ${fails.join("\n- ")}` : "SELF-TEST OK (3 jegy-szabály, 2 tmux-eset)");
    process.exit(fails.length ? 1 : 0);
  }
  if (!BASE || !SECRET) {
    console.log("[domain-desk-relay] SMS_RELAY_URL / SMS_RELAY_SECRET nincs beállítva — nincs teendő.");
    return;
  }
  const items = await call([]);
  if (!items.length) return;
  const stamp = new Date().toISOString();
  if (DRY) {
    for (const it of items) console.log(`${stamp} [dry] átadná: ${it.domain} (${it.status})`);
    return;
  }
  const tmux = neoTmux();
  if (!tmux) {
    console.error(`${stamp} [domain-desk-relay] Neo nem fut — ${items.length} szál vár (a következő futás újrapróbálja).`);
    return;
  }
  mkdirSync(INBOX, { recursive: true });
  const done: string[] = [];
  for (const it of items) {
    const file = `${INBOX}/domain-${it.domain.replace(/[^a-z0-9.-]/gi, "_")}-${it.id.slice(0, 8)}.md`;
    writeFileSync(file, taskText(it, CONSOLE));
    const prompt = `Domain-ügyintézés: új vevő-esemény a(z) ${it.domain} átkötésében. A feladat: ${file} — olvasd el és hajtsd végre (RUNBOOK „Domain-ügyintézés”).`;
    try {
      execFileSync("tmux", ["send-keys", "-t", tmux, "-l", prompt]);
      execFileSync("tmux", ["send-keys", "-t", tmux, "Enter"]);
      done.push(it.id);
      console.log(`${stamp} [domain-desk-relay] átadva Neónak: ${it.domain} (${it.status})`);
    } catch (e) {
      console.error(`${stamp} [domain-desk-relay] a tmux-jelzés nem ment (${it.domain}): ${(e as Error).message}`);
    }
  }
  if (done.length) await call(done);
}

await main();
process.exit(0);
