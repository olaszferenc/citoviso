// A PLAN AS ONE SELF-CONTAINED FILE, WITH ITS MOVING HERO (12-14, owner on the GR dev trial: „a tervekben nincs anim”).
//
// Why: a mock's pictures and its depth map are RELATIVE, same-origin URLs (/configure/<artifact>/photo/<h>,
// /configure/depth/<h>.png — generator/depthArm.mockTextureUrl: WebGL reads a same-origin texture). Served by the console
// the hero moves (the render gate measures that page). Opened as a FILE (a dev plan handed over for a look — a dev plan has
// no public link) those URLs do not resolve: no photo, no depth map, the WebGL layer gives up and the hero stands still.
// The 4 GR trial plans of 12-13 reached the owner exactly so.
//
// What it does, with no person in the loop:
//   ① fetches the plan's page from the console (/configure/<artifact>, the dev cookie for a dev console);
//   ② every relative /configure/… resource (src, srcset, CSS url(), data-* attributes, JS strings) becomes a data: URI —
//      a photo re-encoded as JPEG (≤ 1600 px wide, stepping down until the file is ≤ 1 MB), the depth map, the runtime's
//      CSS / JS / fonts as they are;
//   ③ MEASURES the file as the owner opens it (file://, Playwright, 390 px): no failed request, and on a moving-hero plan
//      (data-cit-depth on the page) the depth layer must start (canvas.cit-depth) and two frames of the hero must differ. A still hero or a missing picture: exit 3, no file.
//
//   npx tsx scripts/mock-standalone.mts --out <dir> [--base http://127.0.0.1:4600] [--cookies <netscape cookie file>] <artifact id>…
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { chromium } from "playwright-core";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const outDir = arg("--out");
const base = (arg("--base") ?? "http://127.0.0.1:4600").replace(/\/$/, "");
const cookieFile = arg("--cookies");
const flags = new Set(["--out", "--base", "--cookies"]);
const ids = process.argv.slice(2).filter((a, i, all) => !a.startsWith("--") && !flags.has(all[i - 1] ?? ""));
if (!outDir || !ids.length) {
  console.error("használat: --out <mappa> [--base http://127.0.0.1:4600] [--cookies <sütifájl>] <artifact-id>…"); // i18n-exempt: operator log
  process.exit(2);
}
const cookies = cookieFile
  ? readFileSync(cookieFile, "utf8")
      .split("\n")
      .map((l) => l.replace(/^#HttpOnly_/, ""))
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => l.split("\t"))
      .filter((p) => p.length >= 7)
      .map((p) => ({ name: p[5]!, value: p[6]!.trim() }))
  : [];
const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
const get = async (url: string): Promise<Response> => fetch(url, { headers: cookieHeader ? { cookie: cookieHeader } : {}, signal: AbortSignal.timeout(60_000) });

/** Every root-relative console reference in a text (a photo, the depth map, the runtime's CSS / JS / fonts). */
const REF = /(?<=["'(\s,=])\/(?:configure|assets)\/[^"'()\s,<>]+/g;
const cache = new Map<string, string | null>();
// the session manager shows a file only up to ~1 MB (12-11: a 5.9 MB mock never appeared): the photos step down until it fits
const MAX_BYTES = 1_000_000;
const STEPS = [
  { width: 1600, quality: 78 },
  { width: 1280, quality: 70 },
  { width: 1080, quality: 62 },
  { width: 900, quality: 55 },
];
let step = STEPS[0]!;
/** A relative console resource as a data: URI (a photo smaller, a depth map byte for byte, a stylesheet with its own
 *  references inlined in turn). */
async function dataUri(rel: string): Promise<string | null> {
  if (cache.has(rel)) return cache.get(rel)!;
  const res = await get(base + rel).catch(() => null);
  let out: string | null = null;
  if (res?.ok) {
    const buf = Buffer.from(await res.arrayBuffer());
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
    if (/\/depth\//.test(rel) || type === "image/png" || type === "image/svg+xml" || type.startsWith("font/")) out = `data:${type || "image/png"};base64,${buf.toString("base64")}`;
    else if (type.startsWith("image/")) {
      const jpg = await sharp(buf).rotate().resize({ width: step.width, withoutEnlargement: true }).jpeg({ quality: step.quality }).toBuffer();
      out = `data:image/jpeg;base64,${jpg.toString("base64")}`;
    } else if (type === "text/css") {
      const css = await inline(buf.toString("utf8"), []);
      out = `data:text/css;base64,${Buffer.from(css).toString("base64")}`;
    } else out = `data:${type || "application/octet-stream"};base64,${buf.toString("base64")}`;
  }
  cache.set(rel, out);
  return out;
}
/** The text with every reference inlined; the ones that did not come are listed in `missing`. */
async function inline(text: string, missing: string[]): Promise<string> {
  const refs = [...new Set(text.match(REF) ?? [])].sort((a, b) => b.length - a.length);
  for (const rel of refs) {
    const d = await dataUri(rel);
    if (!d) missing.push(rel);
    else text = text.split(rel).join(d);
  }
  return text;
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
let failed = 0;
for (const id of ids) {
  const res = await get(`${base}/configure/${id}`).catch(() => null);
  if (!res?.ok) {
    console.log(`⛔ ${id}: a lap nem jön (${res?.status ?? "nincs válasz"})`); // i18n-exempt: operator log
    failed++;
    continue;
  }
  let html = await res.text();
  // ② every root-relative console resource
  const refCount = new Set(html.match(REF) ?? []).size;
  const page0 = html;
  let missing: string[] = [];
  for (const st of STEPS) {
    step = st;
    cache.clear();
    missing = [];
    html = await inline(page0, missing);
    if (Buffer.byteLength(html) <= MAX_BYTES) break;
  }
  const name = `${id.slice(0, 8)}.html`;
  const file = path.resolve(outDir, name);
  writeFileSync(file, html);
  // ③ the measurement: the file as the owner opens it
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const bad: string[] = [];
  page.on("requestfailed", (r) => bad.push(r.url().slice(0, 100)));
  await page.goto(pathToFileURL(file).href, { waitUntil: "load", timeout: 60_000 });
  const moving = await page.evaluate(() => !!document.querySelector("[data-cit-depth]"));
  // the depth runtime (engine/depthHero) inserts canvas.cit-depth only once BOTH textures loaded (a hero with its own settle
  // animation — wordmark-grow — later): no canvas = a still hero, whatever else on the page moves (12-14: the wordmark's own
  // growth changed 30 % of the frame on a file whose picture never loaded)
  const drawn = moving ? await page.waitForSelector("canvas.cit-depth", { timeout: 15_000 }).then(() => true, () => false) : false;
  await page.waitForTimeout(3000);
  const clip = { x: 0, y: 0, width: 390, height: 500 };
  const a = await page.screenshot({ clip });
  await page.mouse.move(300, 220);
  await page.waitForTimeout(1500);
  const b = await page.screenshot({ clip });
  await ctx.close();
  const [pa, pb] = await Promise.all([sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer()]);
  let diff = 0;
  for (let i = 0; i < Math.min(pa.length, pb.length); i += 3) if (Math.abs(pa[i]! - pb[i]!) + Math.abs(pa[i + 1]! - pb[i + 1]!) + Math.abs(pa[i + 2]! - pb[i + 2]!) > 24) diff++;
  const share = diff / (pa.length / 3);
  const kb = Math.round(Buffer.byteLength(html) / 1024);
  const why = Buffer.byteLength(html) > MAX_BYTES
    ? `${kb} KB a legkisebb képekkel is (a sessionkezelő ~1 MB-ig mutat)`
    : missing.length
    ? `${missing.length} erőforrás nem jött: ${missing[0]}`
    : bad.length
      ? `a fájlban ${bad.length} kérés bukik: ${bad[0]}`
      : moving && !drawn
        ? "a nyitókép nem mozdul (a mélység-réteg nem indult el)"
        : moving && share < 0.01
        ? `a nyitókép nem mozdul (${(share * 100).toFixed(2)}% változott)`
        : null;
  if (why) {
    console.log(`⛔ ${id}: ${why}`); // i18n-exempt: operator log
    rmSync(file, { force: true });
    failed++;
    continue;
  }
  console.log(`✓ ${file} · ${kb} KB · ${refCount} beágyazva · ${moving ? `mozgó nyitókép (${(share * 100).toFixed(1)}% változott)` : "álló sablon"}`); // i18n-exempt: operator log
}
await browser.close();
process.exit(failed ? 3 : 0);
