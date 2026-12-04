#!/usr/bin/env npx tsx
// gate-runner: self-overlap-safe — own url keys (depth-map-check:…), deleted at the end; own PNG names
/**
 * DEPTH MAP guard (ADR-0472 depth hero) — the maps behind the moving cover, and the experiment
 * arm that decides who gets one.
 *
 *   npx tsx scripts/depth-map-check.mts [--self-test]
 *
 *   ① the coin: ~half of 2 000 lead ids land in the depth arm (45–55 %), and the same id always
 *      lands in the same arm (a re-generation never flips a mock between arms)
 *   ② the size rule: 772×1080 (Szamos-Lak, approved) passes; 511×1080 (Vénusz, too soft) and
 *      1600×690 fail
 *   ③ switch "off" (config.depthHero) → arm null and the SAME siteData object back
 *   ④ "experiment": a control-coin lead → 'control', untouched; a depth-coin lead on a non-outreach
 *      template → 'skip:template'; a KEYED Places API cover → 'skip:paid' WITHOUT any fetch (§ cost); a Places CDN cover moves (ADR-0516)
 *   ④b "all" (the default since 2026-11-24, „mindenki kapja meg”): the SAME control-coin lead is
 *      NOT 'control' — it goes on to the cover checks (a Places cover → 'skip:paid'); and with no
 *      DEPTH_HERO / DEPTH_HERO_EXPERIMENT in the env the mode is "all"
 *   ⑤ the worker (only when the model file is installed — scripts/depth-model-fetch.mts): a real
 *      map comes out of a real photo-like image, a PNG at most 768 px wide; the row is cached, and
 *      the second ensureDepthMap for the same photo does NOT ask for the bytes again; a 600×900
 *      photo is recorded 'small' without running the worker
 *   ⑥ the route pattern serves only `/configure/depth/<24 hex>.png` (no path tricks)
 *   ⑦ the motion smear (owner 12-04, media/depthSmear): its motion constants are the runtime's own; a flat map does not
 *      smear; thin near stripes before a far ground (branches before the sky) smear above SMEAR_MAX; 'skip:smear' is a
 *      still-hero arm (the plan goes to the next picture)
 *
 * --self-test: the coin is replaced by "always depth" — ① must go red.
 */
import { readFileSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

import { config } from "../src/config.js";
import { db } from "../src/db/client.js";
import type { SiteData } from "../src/engine/recipe.js";
import { depthCoin, lh3Upsized, withDepthArm } from "../src/generator/depthArm.js";
import { renderedHeroUrl } from "../src/engine/render.js";
import { allowedPhotoSources, isPlacesApiMedia } from "../src/generator/photoTransport.js";
import { textureUrlFor } from "../src/tenant/heroMotion.js";
import { STILL_HERO_ARMS } from "../src/outreach/mockPhotoGate.js";
import { bigEnough, DEPTH_DIR, DEPTH_ROUTE, depthFileOf, depthModelReady, ensureDepthMap } from "../src/media/depthMap.js";

const SELF_TEST = process.argv.includes("--self-test");
let failed = 0;
const ok = (cond: boolean, msg: string): void => {
  console.log(`${cond ? "  ✅" : "  ⛔"} ${msg}`);
  if (!cond) failed++;
};
const mutable = config as { depthHero: "all" | "experiment" | "off" };
const coin = SELF_TEST ? (): boolean => true : depthCoin;

// ① coin
console.log("depth-map-check — kísérleti ág");
const ids = Array.from({ length: 2000 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
const share = ids.filter((id) => coin(id)).length / ids.length;
ok(share >= 0.45 && share <= 0.55, `① a leadek ~fele kerül a térhatás-ágba (${(share * 100).toFixed(1)} %)`);
ok(ids.every((id) => coin(id) === coin(id)), "① ugyanaz a lead mindig ugyanabba az ágba kerül");
if (SELF_TEST) {
  console.log(failed ? "\n✅ ÖNTESZT: az ① pirosra ment, ahogy kell" : "\n⛔ ÖNTESZT: az ① nem ment pirosra");
  process.exit(failed ? 0 : 1);
}

// ② size rule
ok(bigEnough(772, 1080) && !bigEnough(511, 1080) && !bigEnough(1600, 690), "② méret-szabály: 772×1080 mehet, 511×1080 és 1600×690 nem");

// ③ / ④ arms
const depthId = ids.find((id) => depthCoin(id))!;
const controlId = ids.find((id) => !depthCoin(id))!;
const SD = { name: "Teszt", photos: [{ url: "https://example.invalid/depth-map-check/hero.jpg", alt: "" }] } as unknown as SiteData;
const prev = mutable.depthHero;
mutable.depthHero = "off";
const off = await withDepthArm(SD, { leadId: depthId, artifactId: ids[0]!, template: "parallax" });
ok(off.arm === null && off.siteData === SD, "③ kikapcsolt térhatás → nincs ág, a siteData érintetlen");
mutable.depthHero = "experiment";
const ctl = await withDepthArm(SD, { leadId: controlId, artifactId: ids[0]!, template: "parallax" });
ok(ctl.arm === "control" && ctl.siteData === SD, "④ kontroll-ágú lead → 'control', érintetlen");
const tpl = await withDepthArm(SD, { leadId: depthId, artifactId: ids[0]!, template: "fullbleed" });
ok(tpl.arm === "skip:template" && !tpl.siteData.heroDepth, "④ nem kiküldhető sablon → 'skip:template'");
let fetched = false;
const paid = await ensureDepthMap("https://places.googleapis.com/v1/x/media?key=1", async () => {
  fetched = true;
  return null;
});
ok(paid?.ok === false && !paid.ok && paid.skip === "paid" && !fetched, "④ kulcsos Places API-hívás → 'paid', letöltés nélkül");
// ④d THE PLACES CDN PHOTO MOVES (owner 2026-11-29 „csináljunk abból is”, ADR-0516): lh3.googleusercontent.com is no keyed
// call — the arm fetches it like any cover (here the fetcher hands back nothing → 'fetch', NOT 'paid').
const CDN_KEY = "https://lh3.googleusercontent.com/depth-map-check/places-cdn=w1200";
let cdnFetched = false;
const cdn = await ensureDepthMap(CDN_KEY, async () => {
  cdnFetched = true;
  return null;
});
await db.deleteFrom("photo_depth_map").where("url_key", "=", CDN_KEY).execute();
ok(cdnFetched && cdn?.ok === false && !cdn.ok && cdn.skip === "fetch", `④d a Places CDN-képe (lh3.googleusercontent.com) letöltődik és mozoghat — nem 'paid' (kapott: ${cdn && !cdn.ok ? cdn.skip : "ok"})`);
ok(!isPlacesApiMedia(CDN_KEY) && isPlacesApiMedia("https://places.googleapis.com/v1/x/media?key=1") && textureUrlFor(CDN_KEY, ids[0]!) !== null,
  "④d a mock fotó-útja és a bérlői textúra a CDN-képet kiszolgálja, a kulcsos API-hívást nem");
ok(lh3Upsized("https://lh3.googleusercontent.com/grass-cs/AB12=w1200") === "https://lh3.googleusercontent.com/grass-cs/AB12=w2048"
  && lh3Upsized("https://lh3.googleusercontent.com/p/AB12=s4800-w1200") === "https://lh3.googleusercontent.com/p/AB12=w2048"
  && lh3Upsized("https://lh3.googleusercontent.com/p/AB12=w2048") === null && lh3Upsized("https://hovamenjek.hu/x.jpg") === null,
  "④d a kicsinek kért Places CDN-hős ugyanaz a kép =w2048-cal (díjmentes): 16:9-ben 2048×1152, átlépi a 700 px-es padlót");
const depthArmSrc = readFileSync(new URL("../src/generator/depthArm.ts", import.meta.url), "utf8");
ok(/result\.skip === "small" \? lh3Upsized\(first\)/.test(depthArmSrc) && /p\.url === first \? \{ \.\.\.p, url: big \}/.test(depthArmSrc), "④d bekötés: 'small' Places-hősnél a térhatás-ág a nagy címmel próbál, és a hős a nagy címre vált");
const serverSrc = readFileSync(new URL("../src/console/server.ts", import.meta.url), "utf8");
ok(/\|\| isPlacesApiMedia\(source\)\) return send\(res, 404/.test(serverSrc) && !/isPaidPhotoHost\(source\)/.test(serverSrc), "④d bekötés: a /configure/…/photo/ út csak a kulcsos Places-hívást tiltja");
mutable.depthHero = "all";
const PLACES_SD = { name: "Teszt", photos: [{ url: "https://places.googleapis.com/v1/x/media?key=1", alt: "" }] } as unknown as SiteData;
const all = await withDepthArm(PLACES_SD, { leadId: controlId, artifactId: ids[0]!, template: "parallax" });
ok(all.arm === "skip:paid", `④b „mindenki kapja” → a kontroll-érmés lead sem 'control' (kapott: ${all.arm})`);
// ④c THE PICTURE THE PAGE OPENS ON (11-29: 257 town-picture plans opened still — the arm read photos[0], 'skip:no-photo').
// A Places URL as the town picture makes the arm's choice visible without a download: 'skip:paid' = it read the town hero.
const TOWN = { url: "https://places.googleapis.com/v1/town/media?key=1", author: "a", license: "CC BY-SA 4.0", pageUrl: "https://commons.wikimedia.org/x" };
const townOnly = await withDepthArm({ name: "Teszt", photos: [], townPhoto: TOWN } as unknown as SiteData, { leadId: controlId, artifactId: ids[0]!, template: "parallax" });
ok(townOnly.arm === "skip:paid", `④c saját kép nélküli, településképes lap → a térhatás a településképből dolgozik, nem 'skip:no-photo' (kapott: ${townOnly.arm})`);
const townFirst = { name: "Teszt", photos: [{ url: "https://example.invalid/depth-map-check/own.jpg", alt: "" }], townPhoto: TOWN } as unknown as SiteData;
ok(renderedHeroUrl(townFirst) === TOWN.url && renderedHeroUrl(SD) === "https://example.invalid/depth-map-check/hero.jpg",
  "④c a térhatás-ág nyitóképe = a lap nyitóképe (render.renderedHeroUrl: településkép elöl, különben a saját első kép)");
ok(allowedPhotoSources({ siteData: { photos: [], townPhoto: TOWN } }).includes(TOWN.url), "④c a településkép a mock saját fotó-útján is kiszolgálható (a WebGL-textúra azonos eredetű)");
const gateSrc = readFileSync(new URL("../src/outreach/mockRenderGate.ts", import.meta.url), "utf8");
ok(/opts\.depthTemplate && !\/\\bdata-cit-depth="\/\.test\(html\)/.test(gateSrc) && /nincs nyitókép-fotó mozgó nyitóképes sablonon/.test(gateSrc) && /DEPTH_TEMPLATES\.has\(planTemplateOf\(a\.inputs\)/.test(gateSrc),
  "④c a render-kapu megbuktatja a mozdulatlan és a fotó nélküli nyitóképet mozgó nyitóképes sablonon (URL-lel: az újrapróba a következő képet teszi elöl)");
const photoGateSrc = readFileSync(new URL("../src/outreach/mockPhotoGate.ts", import.meta.url), "utf8");
ok(/heroDepthArm', ''\) not in \(\$\{sql\.join\(\[\.\.\.STILL_HERO_ARMS\]\)\}\)/.test(photoGateSrc) && STILL_HERO_ARMS.includes("skip:no-photo") && !STILL_HERO_ARMS.includes("skip:template"),
  "④c a kapun átment, de mozdulatlan nyitóképű terv nem „aktuális”: a meglévő frissítő újrarendereli (nem kézzel)");
mutable.depthHero = prev;
if (!process.env.DEPTH_HERO && !process.env.DEPTH_HERO_EXPERIMENT)
  ok(prev === "all", `④b kapcsoló nélkül az alapállás „all” (kapott: ${prev})`);

// ⑤ worker + cache
const KEY_BIG = "https://example.invalid/depth-map-check/big.jpg";
const KEY_SMALL = "https://example.invalid/depth-map-check/small.jpg";
const cleanup = async (): Promise<void> => {
  await db.deleteFrom("photo_depth_map").where("url_key", "in", [KEY_BIG, KEY_SMALL]).execute();
  await rm(path.join(DEPTH_DIR, depthFileOf(KEY_BIG)), { force: true });
};
await cleanup();
if (!(await depthModelReady())) {
  console.log("  ⏭️  ⑤ a mélységmodell nincs telepítve ezen a gépen (scripts/depth-model-fetch.mts) — a számolás-próba kimarad");
} else {
  console.log("depth-map-check — számolás");
  const photo = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fbfe8"/><stop offset=".55" stop-color="#cfe3f2"/><stop offset=".56" stop-color="#5b7a3a"/><stop offset="1" stop-color="#2f4a1c"/></linearGradient></defs><rect width="1400" height="1000" fill="url(#s)"/><rect x="420" y="380" width="560" height="360" fill="#a85f3c"/><polygon points="380,390 700,200 1020,390" fill="#5a2f22"/><rect x="640" y="560" width="120" height="180" fill="#3a2418"/><rect x="0" y="820" width="1400" height="180" fill="#6b5a44"/></svg>`,
    ),
  )
    .jpeg()
    .toBuffer();
  let asked = 0;
  const first = await ensureDepthMap(KEY_BIG, async () => {
    asked++;
    return photo;
  });
  const png = first?.ok ? await readFile(path.join(DEPTH_DIR, first.map.file)).catch(() => null) : null;
  const meta = png ? await sharp(png).metadata() : null;
  ok(Boolean(first?.ok && png && meta?.format === "png" && (meta.width ?? 0) <= 768), `⑤ valódi mélységkép készült (${meta ? `${meta.width}×${meta.height} PNG` : "nincs"})`);
  const second = await ensureDepthMap(KEY_BIG, async () => {
    asked++;
    return photo;
  });
  ok(Boolean(second?.ok) && asked === 1, `⑤ a második kérés a cache-ből jön, bájtot nem kér (${asked}×)`);
  const small = await sharp({ create: { width: 600, height: 900, channels: 3, background: { r: 90, g: 90, b: 90 } } }).jpeg().toBuffer();
  const s = await ensureDepthMap(KEY_SMALL, async () => small);
  ok(s?.ok === false && !s.ok && s.skip === "small", "⑤ 600×900-as kép → 'small', a számoló nem fut");
}
await cleanup();

// ⑥ route
ok(
  DEPTH_ROUTE.test("/configure/depth/0123456789abcdef01234567.png") &&
    !DEPTH_ROUTE.test("/configure/depth/../x.png") &&
    !DEPTH_ROUTE.test("/configure/depth/0123456789abcdef01234567.png/x") &&
    !DEPTH_ROUTE.test("/configure/depth/0123456789abcdef0123456.png"),
  "⑥ az útvonal csak /configure/depth/<24 hex>.png-t fogad",
);

// ⑦ motion smear
{
  const { SMEAR_MOTION: M, SMEAR_MAX, depthSmear } = await import("../src/media/depthSmear.js");
  const { depthHeroRuntime } = await import("../src/engine/depthHero.js");
  const js = depthHeroRuntime();
  const want = [`2*Math.PI/${M.cycle})*${M.offX}*a`, `2*Math.PI/${M.cycle})*${M.offY.toFixed(3)}*a`, `2*Math.PI/${M.zoomCycle}`, `${M.zoomBase}+${M.zoomAmp}*a+${M.zoomBreath}*a`, `(d-${M.pivot})`, `i<${M.steps}`];
  const missing = want.filter((w) => !js.includes(w));
  ok(!missing.length, `⑦ a mérce mozgás-állandói a futtatóéi (${missing.join(", ") || "mind egyezik"})`);
  const W = 1200;
  const H = 800;
  const stripes = (on: number, off: number, a: number, b: number) => {
    const px = Buffer.alloc(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px[y * W + x] = y < H / 2 && x % (on + off) < on ? a : b;
    return sharp(px, { raw: { width: W, height: H, channels: 1 } });
  };
  const photo = await stripes(6, 10, 20, 230).jpeg().toBuffer();
  const branchy = await stripes(6, 10, 255, 0).resize(768, 512).png().toBuffer();
  const flat = await sharp({ create: { width: 768, height: 512, channels: 3, background: { r: 128, g: 128, b: 128 } } }).png().toBuffer();
  const sFlat = await depthSmear(photo, flat);
  const sBranch = await depthSmear(photo, branchy);
  ok(sFlat === 0, `⑦ egyenletes mélység → nincs elmosódás (${sFlat})`);
  ok(sBranch >= SMEAR_MAX, `⑦ vékony közeli csíkok a távoli ég előtt → elmosódott (${sBranch.toFixed(3)} ≥ ${SMEAR_MAX})`);
  ok(STILL_HERO_ARMS.includes("skip:smear"), "⑦ a 'skip:smear' álló-hős ág (a terv a következő képre megy)");
}

await db.destroy();
if (failed) {
  console.log(`\n⛔ depth-map-check: ${failed} hiba`);
  process.exit(1);
}
console.log("\n✅ depth-map-check: zöld");
