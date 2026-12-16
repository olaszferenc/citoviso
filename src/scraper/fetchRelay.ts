// FETCH RELAY — the contact gate's second reader, on the dev box (coordinator 2026-12-05, cit96bd8170).
//
// Why: many Hungarian hosts (and the Google) refuse the prod IP with 403 / 429 (CONTRA_RULE 5). Measured 2026-12-05: of 40
// source pages the gate's own code proves from the dev box, prod reads 15 — 23 answer 403 — so ~60% of the addresses the
// chain finds can never be proven on prod. The dev box reads them.
//
// How: the dev box keeps a reverse SSH tunnel to prod (prod 127.0.0.1:4791 → dev 127.0.0.1:4791) and runs a GET-only reader
// behind it (ops/lanc/fetch-relay/server.mts). The gate asks it ONLY after its own read was refused (403 / 429); the text it
// returns is judged by the gate's code unchanged. Relay down / not configured / over its cap → null = the old behaviour
// (the page did not answer, no evidence).
//
// This module holds both halves' pure parts: the prod client (relayFetcher) and the dev reader's rules (target check,
// per-host daily cap, charset decoding), so the check script tests exactly what runs.

import { isIP } from "node:net";
import { isBotWallUrl } from "./qualify.js";

/** The gate's page reader shape (src/scraper/contactEvidence.ts `Fetcher`). */
export type RelayFetcher = (url: string) => Promise<string | null>;

export const RELAY_PORT = 4791;
export const RELAY_SECRET_HEADER = "x-relay-secret";
/** The answer body cap — the gate's own reader keeps 2 MB, too. */
export const RELAY_MAX_BYTES = 2_000_000;
/** Page reads per host per day (a host is not hammered from the dev box either). */
export const RELAY_HOST_DAILY_CAP = 40;
/** Page reads per day in all (the dev box's IP is the chain's search IP, too). */
export const RELAY_DAILY_CAP = 3000;

/**
 * The prod client: null when FETCH_RELAY_URL / FETCH_RELAY_SECRET is not set (the relay is not armed → old behaviour).
 * Any failure (tunnel down, refused, cap, non-200) → null; never throws.
 */
export function relayFetcher(env: NodeJS.ProcessEnv = process.env, timeoutMs = 30_000): RelayFetcher | null {
  const base = (env.FETCH_RELAY_URL ?? "").replace(/\/$/, "");
  const secret = env.FETCH_RELAY_SECRET ?? "";
  if (!base || !secret) return null;
  return async (url) => {
    if (!/^https?:\/\//i.test(url)) return null;
    try {
      const r = await fetch(`${base}/fetch?u=${encodeURIComponent(url)}`, {
        method: "GET",
        headers: { [RELAY_SECRET_HEADER]: secret },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (r.status !== 200) return null;
      return await r.text();
    } catch {
      return null;
    }
  };
}

/** One search through the dev box (GET /search): the dev IP's own browser-search queue, its own block budget. */
export interface RelaySearchResult {
  readonly status: "ok" | "empty" | "blocked" | "busy" | "error" | "disabled";
  readonly results: readonly { readonly title: string; readonly link: string; readonly snippet: string }[];
}
export type RelaySearcher = (query: string, num: number, searchLang: string) => Promise<RelaySearchResult>;
/** Searches through the relay per day (the dev queue paces itself; this only bounds a runaway caller). */
export const RELAY_SEARCH_DAILY_CAP = 400;

/**
 * The prod client of the dev box's search (coordinator 2026-12-16: "a dev gép saját IP-jén egy második böngészős keresősor
 * a regiszteres országok 5. sorára … az eredmény az élesre megy ugyanazon a kapun — külön IP = külön tiltás-keret").
 * The results are judged on prod by the caller's own code. Not configured → null; any failure → status "error" (never throws).
 */
export function relaySearcher(env: NodeJS.ProcessEnv = process.env, timeoutMs = 240_000): RelaySearcher | null {
  const base = (env.FETCH_RELAY_URL ?? "").replace(/\/$/, "");
  const secret = env.FETCH_RELAY_SECRET ?? "";
  if (!base || !secret) return null;
  return async (query, num, searchLang) => {
    try {
      const qs = new URLSearchParams({ q: query, n: String(num), lang: searchLang });
      const r = await fetch(`${base}/search?${qs}`, { method: "GET", headers: { [RELAY_SECRET_HEADER]: secret }, signal: AbortSignal.timeout(timeoutMs) });
      if (r.status === 429) return { status: "busy", results: [] };
      if (r.status === 503) return { status: "busy", results: [] };
      if (r.status !== 200) return { status: "error", results: [] };
      return parseRelaySearch(await r.json());
    } catch {
      return { status: "error", results: [] };
    }
  };
}

/** The relay's answer, checked field by field (a malformed answer is an error, not an empty search). */
export function parseRelaySearch(j: unknown): RelaySearchResult {
  const o = j as { status?: unknown; results?: unknown };
  const statuses = ["ok", "empty", "blocked", "busy", "error", "disabled"] as const;
  const status = statuses.find((x) => x === o?.status);
  if (!status || !Array.isArray(o.results)) return { status: "error", results: [] };
  const results = (o.results as { title?: unknown; link?: unknown; snippet?: unknown }[])
    .filter((x) => typeof x?.link === "string" && /^https?:\/\//i.test(x.link))
    .map((x) => ({ title: String(x.title ?? ""), link: String(x.link), snippet: String(x.snippet ?? "") }));
  return { status, results };
}

/** The day's search count, and whether one more fits (the ledger's `searches` field). */
export function takeSearchCap(led: CapLedger, day: string, cap = RELAY_SEARCH_DAILY_CAP): string | null {
  if (led.day !== day) { led.day = day; led.total = 0; led.hosts = {}; led.searches = 0; }
  if ((led.searches ?? 0) >= cap) return `napi keresés-plafon (${cap})`;
  led.searches = (led.searches ?? 0) + 1;
  return null;
}

/** A literal IP the reader may connect to: public unicast only (no loopback, private, link-local, CGNAT/Tailscale, multicast …). */
export function isPublicIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const p = ip.split(".").map(Number);
    const [a, b] = [p[0]!, p[1]!];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT — Tailscale lives here
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 192 && b === 0 && (p[2] === 0 || p[2] === 2)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    if (a === 198 && b === 51 && p[2] === 100) return false;
    if (a === 203 && b === 0 && p[2] === 113) return false;
    return true;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return isPublicIp(mapped[1]!);
    if (s === "::" || s === "::1") return false;
    // Global unicast is 2000::/3 only; fc00::/7 (Tailscale fd7a:…), fe80::/10, ff00::/8 and the rest are not.
    const first = parseInt(s.split(":")[0] || "0", 16);
    if (!(first >= 0x2000 && first <= 0x3fff)) return false;
    if (s.startsWith("2001:db8:") || s.startsWith("2001:0db8:")) return false;
    return true;
  }
  return false;
}

/**
 * The target rule before any DNS, on the first URL AND every redirect hop: http(s), default ports, a host name (not a bare
 * IP), no credentials, and never a bot-protection / captcha page (isBotWallUrl — a challenge that answers 200 is not the
 * page; cit74042cf5 2026-12-05). Null = allowed.
 */
export function targetRefusal(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "hibás URL";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "csak http/https";
  if (u.username || u.password) return "hitelesítő adat az URL-ben";
  if (u.port && !((u.protocol === "http:" && u.port === "80") || (u.protocol === "https:" && u.port === "443"))) return "nem alapértelmezett port";
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) return "IP-cím, nem hosztnév";
  if (isBotWallUrl(u.toString())) return "botvédelmi oldal";
  if (!host.includes(".") || /\.(local|localhost|internal|lan|home|ts\.net)$/i.test(host) || /^localhost$/i.test(host)) return "nem nyilvános hosztnév";
  return null;
}

/** The registrable-ish key the per-host cap counts by (www. dropped). */
export const hostKey = (url: string): string => new URL(url).hostname.toLowerCase().replace(/^www\./, "");

/** The cap ledger of one day: { day, total, hosts }. */
export interface CapLedger { day: string; total: number; hosts: Record<string, number>; searches?: number }

/** Takes one read from the ledger (a new day resets it). Returns the refusal, or null when the read may go. */
export function takeCap(led: CapLedger, url: string, day: string, hostCap = RELAY_HOST_DAILY_CAP, dayCap = RELAY_DAILY_CAP): string | null {
  if (led.day !== day) { led.day = day; led.total = 0; led.hosts = {}; led.searches = 0; }
  const h = hostKey(url);
  if (led.total >= dayCap) return "napi plafon";
  if ((led.hosts[h] ?? 0) >= hostCap) return "hoszt napi plafonja";
  led.total += 1;
  led.hosts[h] = (led.hosts[h] ?? 0) + 1;
  return null;
}

/** Decodes a page by its own charset (header, else <meta>), like the gate's reader. */
export function decodePage(buf: Buffer, contentType: string): string {
  const head = buf.subarray(0, 4096).toString("latin1");
  const cs = (/charset=["']?([a-z0-9_-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([a-z0-9_-]+)/i.exec(head)?.[1] ?? "utf-8").toLowerCase();
  try {
    return new TextDecoder(cs).decode(buf);
  } catch {
    return new TextDecoder("utf-8").decode(buf);
  }
}
