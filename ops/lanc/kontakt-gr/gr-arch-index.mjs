#!/usr/bin/env node
// GR-ARCH-INDEX — the Greek yellow pages' lodging cards, read from the PUBLIC Wayback Machine copy (web.archive.org),
// never from the live site (vrisko.gr / xo.gr answer 403 to this box and to prod — Cloudflare / Akamai, 2026-12-13).
//
// Why (GR launch, Ferenc 12-14: the no-site Greek lodgings must be reached by e-mail): Greece has no national host list
// like falusiturizmus.eu (HU) or the tourist boards (HR); the yellow pages' category pages (one per category × town)
// carry each lodging's name, town, phones and e-mail as schema.org itemprops. The archive is free and public.
//
// Rule (no lead-, town- or file-specific step):
//   list   — the archive's CDX index of the lodging categories (CATS), status 200, one row per address (urlkey).
//   read   — each address's LATEST copy (web/<now>id_/ → the closest snapshot, raw), cached for 30 days.
//   card   — every listing block with an itemprop name: name, locality, address, telephones, mailto addresses.
// Output: $GR_OUT/cards.jsonl {src, ts, name, town, addr, phones[last 8 digits], emails[]} — the match step reads it.
//
// Usage: node ops/lanc/kontakt-gr/gr-arch-index.mjs [--max N]
import { mkdirSync, existsSync, readFileSync, writeFileSync, statSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { spawnSync } from "node:child_process";

const OUT = process.env.GR_OUT ?? path.join(process.env.HOME, "rc-briefs/gr-inditas/B-out/arch");
const CATS = (process.env.GR_CATS ?? "enoikiazomena-domatia,ksenones,paradosiakoi-ksenones,studios,ksenodoxeia,diamoni,epiplomena-diamerismata,enoikiazomena-diamerismata,biles,agrotouristika-katalymata").split(",");
const HOSTS = ["vrisko.gr/dir/"];
const GAP_MS = Number(process.env.GR_GAP_MS ?? 5000);
const CACHE_MS = 30 * 864e5;
const argv = process.argv.slice(2);
const MAX = argv.includes("--max") ? Number(argv[argv.indexOf("--max") + 1]) : 1e9;
mkdirSync(path.join(OUT, "pages"), { recursive: true });

let last = 0;
// curl, not fetch: the archive answers Node's fetch with 429 even at one request a minute while curl from the same
// box gets the page (measured 2026-12-14) — so the reader shells out to curl.
function curl(url) {
  const r = spawnSync("curl", ["-sL", "-m", "90", "-A", "citoviso-research/1.0 (archive reader)", "-w", "\n%{http_code} %{url_effective}", url], { encoding: "utf8", maxBuffer: 64 << 20 });
  const out = r.stdout ?? "";
  const i = out.lastIndexOf("\n");
  const [code, eff] = out.slice(i + 1).split(" ");
  return { status: Number(code) || 0, url: eff || url, text: out.slice(0, i) };
}
async function get(url, tries = 4) {
  for (let t = 0; t < tries; t++) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const r = curl(url);
    if (r.status >= 200 && r.status < 300) return { url: r.url, text: r.text };
    if (r.status === 404) return null;
    // the archive refuses connections for a while when read too fast (12-14: curl exit 7 after ~50 pages) → back off
    await new Promise((r) => setTimeout(r, 60000 * (t + 1)));
  }
  return null;
}

// ---- list ----------------------------------------------------------------------------------------------------
const rows = new Map(); // original (normalised) → original
for (const host of HOSTS)
  for (const cat of CATS) {
    const f = path.join(OUT, `cdx-${cat}.txt`);
    let txt = existsSync(f) && Date.now() - statSync(f).mtimeMs < CACHE_MS ? readFileSync(f, "utf8") : null;
    if (!txt || /<html/i.test(txt)) {
      const r = await get(`http://web.archive.org/cdx/search/cdx?url=${host}${cat}/&matchType=prefix&filter=statuscode:200&collapse=urlkey&fl=timestamp,original&limit=50000`, 4);
      txt = r && !/<html/i.test(r.text) ? r.text : "";
      if (txt) writeFileSync(f, txt);
    }
    for (const l of txt.split("\n")) {
      const orig = l.split(" ")[1];
      if (!orig) continue;
      const k = orig.replace(/^https?:\/\/(www\.)?/, "").replace(/[#].*$/, "").toLowerCase();
      if (!rows.has(k)) rows.set(k, orig);
    }
    console.error(`${cat}: ${rows.size} addresses so far`);
  }

// ---- read + card ---------------------------------------------------------------------------------------------
const attr = (s, re) => (s.match(re)?.[1] ?? "").replace(/\s+/g, " ").trim();
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
function cards(html) {
  const out = [];
  const parts = html.split(/<meta itemprop="name" content="/i).slice(1);
  for (const p of parts) {
    const name = decode(p.slice(0, p.indexOf('"')));
    const block = p.slice(0, 12000);
    const town = attr(block, /itemprop="addressLocality" content="([^"]*)"/i);
    const addr = attr(block, /class="AdvAddress"[^>]*>\s*([^<]*)/i);
    const phones = [...block.matchAll(/itemprop="telephone"[^>]*>\s*([^<]*)</gi)].map((m) => m[1].replace(/\D/g, "")).filter((d) => d.length >= 8).map((d) => d.slice(-8));
    const emails = [...new Set([...block.matchAll(/mailto:([^"'?\s<>]+)/gi)].map((m) => decodeURIComponent(m[1]).trim().toLowerCase()))];
    if (name) out.push({ name, town, addr: decode(addr), phones: [...new Set(phones)], emails });
  }
  return out;
}

const CARDS = path.join(OUT, "cards.jsonl");
const seen = new Set(existsSync(CARDS) ? readFileSync(CARDS, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).src) : []);
let n = 0, pages = 0, withEmail = 0, failed = 0;
for (const orig of rows.values()) {
  if (n++ >= MAX) break;
  const f = path.join(OUT, "pages", createHash("sha1").update(orig).digest("hex") + ".html");
  let page;
  if (existsSync(f) && Date.now() - statSync(f).mtimeMs < CACHE_MS) page = JSON.parse(readFileSync(f, "utf8"));
  else {
    const r = await get(`http://web.archive.org/web/2027id_/${orig}`);
    if (!r) { failed++; if (n % 25 === 0) console.error(`${n}/${rows.size} pages, ${withEmail} cards with e-mail, ${failed} failed`); continue; } // never cached
    page = { url: r.url, text: r.text };
    writeFileSync(f, JSON.stringify(page));
  }
  if (!page.text) continue;
  pages++;
  const src = page.url.replace("id_/", "/");
  if (seen.has(src)) continue;
  seen.add(src);
  const ts = (src.match(/\/web\/(\d{8})/) ?? [])[1] ?? "";
  for (const c of cards(page.text)) {
    if (c.emails.length) withEmail++;
    appendFileSync(CARDS, JSON.stringify({ src, ts, ...c }) + "\n");
  }
  if (n % 25 === 0) console.error(`${n}/${rows.size} pages, ${withEmail} cards with e-mail, ${failed} failed`);
}
console.log(`addresses ${rows.size} · read ${pages} · failed ${failed} · cards with e-mail ${withEmail} → ${CARDS}`);
