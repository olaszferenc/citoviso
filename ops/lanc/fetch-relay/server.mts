// FETCH RELAY — the dev-box reader behind the contact gate (src/scraper/fetchRelay.ts; coordinator 2026-12-05, cit96bd8170).
//
// Listens on 127.0.0.1:4791 ONLY; prod reaches it through the reverse SSH tunnel kept by citoviso-fetch-relay-tunnel.service
// (prod 127.0.0.1:4791 → here). One endpoint:
//   GET /fetch?u=<url>   header x-relay-secret: <secret>
//     200 text/plain; charset=utf-8 → the page, decoded by its own charset (html/text, ≤ 2 MB)
//     403 bad secret · 400 refused target · 429 cap · 503 busy · 502 the page did not answer 200 (x-upstream-status)
//   GET /search?q=<query>&n=<rows>&lang=<lang>   header x-relay-secret  (coordinator 2026-12-16)
//     200 application/json {status, results[{title, link, snippet}]} → one browser search through THIS box's own queue
//     (webSearchBrowser.ts; its pause / back-off lives in the dev DB = the dev IP's own block budget); one at a time;
//     ≤ RELAY_SEARCH_DAILY_CAP a day; the rows are judged on prod (portal-presence-search.mts) — this reader decides nothing.
//   GET /health → 200 "ok"
// Rules: GET only towards the page; public addresses only, checked at CONNECT time on every redirect hop (no DNS rebinding
// into the dev box's LAN / Tailscale); per-host and total daily cap (ledger ~/.citoviso/fetch-relay-cap.json); 4 reads at once.
// The text is judged by the gate on prod — this reader decides nothing.
//
// Secret: ~/.config/citoviso/fetch-relay.json {"secret": "..."} (the same value is FETCH_RELAY_SECRET in prod's .env).
// Log + proof of life: ~/.citoviso/fetch-relay.log (one JSON line per read; every 10 minutes an "alive" line, written only when
// the tunnel answers from prod — so the line's mtime proves the whole path).
// STOP: ~/rc-briefs/uj-lanc/STOP-fetch-relay → every read answers 503 (the gate falls back to the old behaviour).
//
//   npx tsx ops/lanc/fetch-relay/server.mts            (systemd-user: ops/lanc/fetch-relay/citoviso-fetch-relay.service)
//   npx tsx ops/lanc/fetch-relay/server.mts --once <url>   (a single read through the same rules, printed; for checks)

import { execFile } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import dns from "node:dns";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import zlib from "node:zlib";
import {
  type CapLedger, RELAY_MAX_BYTES, RELAY_PORT, RELAY_SECRET_HEADER, decodePage, isPublicIp, takeCap, takeSearchCap, targetRefusal,
} from "../../../src/scraper/fetchRelay.js";

const HOME = process.env.HOME ?? "/home/citoviso";
const CONF = `${HOME}/.config/citoviso/fetch-relay.json`;
const LEDGER = `${HOME}/.citoviso/fetch-relay-cap.json`;
const LOG = `${HOME}/.citoviso/fetch-relay.log`;
const STOP = `${HOME}/rc-briefs/uj-lanc/STOP-fetch-relay`;
const UA = "Mozilla/5.0 (X11; Linux x86_64) citoviso-contact-evidence/1.0";
/** The check script runs a private copy on another port (FETCH_RELAY_PORT); production listens on RELAY_PORT. */
const PORT = Number(process.env.FETCH_RELAY_PORT ?? RELAY_PORT);
/** How long one /search may wait for a slot in the dev box's own queue before it answers "busy". */
const SEARCH_WAIT_MS = 180_000;
const MAX_INFLIGHT = 4;
const READ_TIMEOUT_MS = 20_000;
const MAX_HOPS = 5;

mkdirSync(`${HOME}/.citoviso`, { recursive: true });
const log = (o: Record<string, unknown>): void => appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), ...o }) + "\n");

/** dns.lookup that only ever hands public addresses to the socket (checked at connect time → no rebinding). */
const guardedLookup = ((hostname: string, options: dns.LookupOptions, cb: (...a: unknown[]) => void) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err);
    const ok = (addrs as dns.LookupAddress[]).filter((a) => isPublicIp(a.address));
    if (!ok.length) return cb(Object.assign(new Error("nem nyilvános cím"), { code: "ERELAYPRIVATE" }));
    if (options.all) return cb(null, ok);
    return cb(null, ok[0]!.address, ok[0]!.family);
  });
}) as unknown as LookupFunction;

interface Got { status: number; contentType: string; body: Buffer | null; error?: string }

function getOnce(url: string): Promise<Got & { location?: string }> {
  return new Promise((resolve) => {
    const u = new URL(url);
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(u, {
      method: "GET",
      lookup: guardedLookup,
      headers: { "user-agent": UA, accept: "text/html,*/*", "accept-encoding": "gzip, deflate, br" },
      timeout: READ_TIMEOUT_MS,
    }, (res) => {
      const status = res.statusCode ?? 0;
      const contentType = String(res.headers["content-type"] ?? "");
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ status, contentType, body: null, location: new URL(res.headers.location, u).toString() });
      }
      if (status !== 200 || (contentType && !/html|text/i.test(contentType))) {
        res.resume();
        return resolve({ status, contentType, body: null });
      }
      const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
      const stream = enc === "gzip" ? res.pipe(zlib.createGunzip()) : enc === "deflate" ? res.pipe(zlib.createInflate()) : enc === "br" ? res.pipe(zlib.createBrotliDecompress()) : res;
      const chunks: Buffer[] = [];
      let n = 0;
      stream.on("data", (c: Buffer) => {
        if (n >= RELAY_MAX_BYTES) return;
        chunks.push(c);
        n += c.length;
        if (n >= RELAY_MAX_BYTES) { res.destroy(); stream.emit("end"); }
      });
      stream.on("end", () => resolve({ status, contentType, body: Buffer.concat(chunks).subarray(0, RELAY_MAX_BYTES) }));
      stream.on("error", (e: Error) => resolve({ status: 0, contentType, body: null, error: e.message }));
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", (e: NodeJS.ErrnoException) => resolve({ status: 0, contentType: "", body: null, error: e.code ?? e.message }));
    req.end();
  });
}

/** One read under the rules: target check on every hop, redirects followed by hand. */
export async function relayRead(url: string): Promise<Got> {
  let cur = url;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const refused = targetRefusal(cur);
    if (refused) return { status: 0, contentType: "", body: null, error: `cél: ${refused}` };
    const g = await getOnce(cur);
    if (!g.location) return g;
    cur = g.location;
  }
  return { status: 0, contentType: "", body: null, error: "túl sok átirányítás" };
}

function loadSecret(): string {
  try {
    const s = String((JSON.parse(readFileSync(CONF, "utf8")) as { secret?: string }).secret ?? "");
    if (s.length >= 32) return s;
  } catch { /* fall through */ }
  console.error(`[fetch-relay] ⛔ nincs titok (${CONF} {"secret"}, ≥32 karakter) — nem indulok.`);
  process.exit(2);
}

function loadLedger(): CapLedger {
  try { return JSON.parse(readFileSync(LEDGER, "utf8")) as CapLedger; } catch { return { day: "", total: 0, hosts: {} }; }
}

const sameSecret = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** Every 10 minutes: ask /health from PROD's end of the tunnel; an "alive" line only when it answers. */
function heartbeat(): void {
  execFile("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "citoprod", `curl -s -m 10 http://127.0.0.1:${RELAY_PORT}/health`], { timeout: 40_000 }, (err, out) => {
    if (!err && String(out).trim() === "ok") log({ alive: true, tunnel: "ok" });
    else console.error(`[fetch-relay] az alagút nem válaszol élesről: ${err ? err.message.slice(0, 120) : String(out).slice(0, 80)}`);
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "--once") {
    const g = await relayRead(args[1] ?? "");
    console.log(JSON.stringify({ status: g.status, contentType: g.contentType, bytes: g.body?.length ?? 0, error: g.error ?? null }));
    if (g.body) console.log(decodePage(g.body, g.contentType).slice(0, 400));
    return;
  }
  const secret = loadSecret();
  let inflight = 0;
  let searching = false;
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://relay");
    const send = (code: number, body = "", extra: Record<string, string> = {}): void => {
      res.writeHead(code, { "content-type": "text/plain; charset=utf-8", ...extra });
      res.end(body);
    };
    if (req.method !== "GET") return send(405);
    if (u.pathname === "/health") return send(200, "ok");
    if (u.pathname !== "/fetch" && u.pathname !== "/search") return send(404);
    if (!sameSecret(String(req.headers[RELAY_SECRET_HEADER] ?? ""), secret)) return send(403);
    if (existsSync(STOP)) return send(503, "STOP");
    if (u.pathname === "/search") {
      // the dev IP's own browser-search queue (its pause / back-off is this box's, kept in the dev DB): prod's portal survey
      // asks here for the register countries' 5th tier (coordinator 12-16); the rows are judged on prod
      const q = (u.searchParams.get("q") ?? "").trim().slice(0, 300);
      const n = Math.min(30, Math.max(1, Number(u.searchParams.get("n") ?? 10) || 10));
      const lang = (u.searchParams.get("lang") ?? "en").replace(/[^a-z-]/gi, "").slice(0, 10) || "en";
      if (!q) return send(400, "q");
      if (searching) return send(503, "busy");
      const led = loadLedger();
      const cap = takeSearchCap(led, new Date().toISOString().slice(0, 10));
      if (cap) { log({ search: true, cap }); return send(429, cap); }
      writeFileSync(LEDGER, JSON.stringify(led));
      searching = true;
      const t0 = Date.now();
      try {
        const { browserSearchWithStatus } = await import("../../../src/scraper/sources/webSearchBrowser.js");
        const out = await browserSearchWithStatus(q, n, lang, { priority: "portal", maxWaitMs: SEARCH_WAIT_MS });
        log({ search: true, status: out.status, rows: out.results.length, ms: Date.now() - t0 });
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        return void res.end(JSON.stringify({ status: out.status, results: out.results.map((r) => ({ title: r.title, link: r.link, snippet: r.snippet })) }));
      } catch (e) {
        log({ search: true, error: String(e).slice(0, 200) });
        return send(502, "search error");
      } finally {
        searching = false;
      }
    }
    const target = u.searchParams.get("u") ?? "";
    const refused = targetRefusal(target);
    if (refused) { log({ host: null, refused }); return send(400, refused); }
    if (inflight >= MAX_INFLIGHT) return send(503, "busy");
    const led = loadLedger();
    const cap = takeCap(led, target, new Date().toISOString().slice(0, 10));
    if (cap) { log({ host: new URL(target).hostname, cap }); return send(429, cap); }
    writeFileSync(LEDGER, JSON.stringify(led));
    inflight++;
    const t0 = Date.now();
    try {
      const g = await relayRead(target);
      log({ host: new URL(target).hostname, status: g.status, bytes: g.body?.length ?? 0, ms: Date.now() - t0, error: g.error ?? undefined });
      if (g.body) return send(200, decodePage(g.body, g.contentType));
      return send(502, g.error ?? "", { "x-upstream-status": String(g.status) });
    } finally {
      inflight--;
    }
  });
  server.listen(PORT, "127.0.0.1", () => console.log(`[fetch-relay] 127.0.0.1:${PORT}`));
  if (PORT === RELAY_PORT) {
    setTimeout(heartbeat, 60_000);
    setInterval(heartbeat, 10 * 60_000);
  }
}

void main();
