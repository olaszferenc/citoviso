// The quality colleague's tool (owner 2026-11-25, src/outreach/mockQaReview.ts).
//
// ⛔ SINCE 2026-11-26 EVENING (owner, ADR-0495) THE COLLEAGUE IS A RULE FINDER, NOT A PER-ITEM GATE: the
// owner's page and the dispatcher ask the machine render gate and the owner's yes; a colleague's `pass` is
// not needed, a `fail` on the current file still holds that one mock. The day's work is a SAMPLE:
//
//   npx tsx scripts/qa-review.mts sample [--n 12] [--shard k/n]  → a random sample of the gate-PASSED, waiting
//                                                            mocks (what the owner will see), with screenshots
//   npx tsx scripts/qa-review.mts note <artifactId> "<hiba-fajta> — <hol>"   → a NON-blocking finding: the fault
//                                                            KIND (the rule candidate) and where it shows
//   npx tsx scripts/qa-review.mts findings [--since 24h]    → fault kinds across mocks, most frequent first;
//                                                            a kind on ≥2 mocks = a rule for the gate/generator
//   (seen the same kind on two mocks? STOP sampling, report the kind to the coordinator — do not fail 80 more)
//
// The old per-item queue stays for the hero pick and for holding a plainly broken page:
//   npx tsx scripts/qa-review.mts queue [--limit 5]      → the next mocks to look at, with screenshots
//   npx tsx scripts/qa-review.mts shots <artifactId>      → screenshots of one mock
//   npx tsx scripts/qa-review.mts pass <artifactId> "<what you checked>"
//   npx tsx scripts/qa-review.mts fail <artifactId> "<what is wrong, where>"
//   npx tsx scripts/qa-review.mts status                  → counts
//   npx tsx scripts/qa-review.mts heroes <artifactId>     → the hero candidates as one numbered contact sheet
//   npx tsx scripts/qa-review.mts hero <artifactId> <n> "<why>" → YOUR hero choice: pinned to the lead, both
//                                                            plans re-rendered by the pipeline, then review them
//
// THE HERO IS THE COLLEAGUE'S PICK (owner 2026-11-25: „hogy tudja megítélni … mi a legjobb wow hatású kép?”
// → the colleague's eye, not a formula): the machine leaves out what can never open a page (kitchen,
// bathroom, close-up, dark, blurred, small); the colleague picks the most striking of the rest — a sunset
// over the lake is a fine hero, the house need not show. The queue asks for the pick before the review.
//
// `queue` lists the queued dispatch rows in send order (DISPATCH_PRIORITY) that the dispatcher would
// claim but for the look: ≥5 own photos, current generator, no valid review yet. Before shooting it
// runs the machine render gate — a mock that fails it needs regeneration, not eyes, and is listed
// apart. Screenshots land in sites/_qa-review/<artifactId>/: the opening at 3 moments of its
// animation, the page screen by screen at 390 px, and the letter's picture.
import { mkdir, readFile, copyFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { sql } from "kysely";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { config } from "../src/config.js";
import { db } from "../src/db/client.js";
import { DISPATCH_PRIORITY } from "../src/outreach/autoDispatch.js";
import { ensureHeroShot } from "../src/outreach/heroShot.js";
import { DISPATCH_PHOTOS_OK_SQL, MOCK_CURRENT_GENERATOR_SQL } from "../src/outreach/mockPhotoGate.js";
import { secondPlanOf } from "../src/outreach/secondPlan.js";
import { CHAIN_WAIT_NOTES, QA_HOLD_PREFIX, QA_REVIEW_KEY, QA_WAIT_NOTE, faultTally, qaReviewState, recordQaFinding, recordQaReview } from "../src/outreach/mockQaReview.js";
import { cachedRenderGate, stockOkFor } from "../src/outreach/mockRenderGate.js";
import { renderGateFor, renderGateReason } from "../src/outreach/mockRenderGate.js";
import { PORTAL_USER_AGENT } from "../src/scraper/sources/portals/politeness.js";
import { classifyPhotoUrl, fitsHero } from "../src/media/photoKind.js";
import { getHeroPin, setHeroPin } from "../src/generator/heroOverride.js";
import { refreshMock } from "../src/generator/mockRefresh.js";
import { DEPTH_DIR } from "../src/media/depthMap.js";

const OUT = path.resolve(process.cwd(), "sites/_qa-review");
const BY = process.env.QA_REVIEWER ?? "minőségi kolléga";
const MAX_SCREENS = 16;
/** Moments of the opening animation to shoot (wordmark-grow cycles photos for ~5 s, the gate splits at 0.45–4 s). */
const OPENING_MS = [1200, 3000, 5500] as const;
/** THE MOVING COVER, AS THE LEAD SEES IT (quality coordinator 2026-12-06: the owner marked „elmosódik a mozgástól” 34 times,
 *  the colleagues never — every one of the 34 was a depth cover). The depth hero's two textures are same-origin console
 *  routes (/configure/depth/<sha24>.png, /configure/<artifact>/photo/<sha24>); under file:// they never loaded, so the
 *  shots showed the STILL photo and the motion was invisible to the colleague. Now they are served (the map from
 *  DEPTH_DIR, the photo through the console), and two more frames are shot at the motion's far points: the 14 s cycle
 *  runs at speed 1.5 (engine/depthHero.ts), so the sideways offset peaks ~2.3 s and ~7 s after the cover starts. */
const MOTION_MS = [7000, 9400] as const;
const CONSOLE_BASE = process.env.CITOVISO_CONSOLE_BASE ?? `http://127.0.0.1:${process.env.CONSOLE_PORT ?? "4600"}`;
/** Below this grey-level spread (0–255) the 390 px opening shows no picture — „szürke a telefonon, nincs nyitókép”. */
const BLANK_HERO_STDEV = 6;

/** Placeholder for a picture the sampler could not fetch in time — a tool artefact, not a fault of the mock. */
const SAMPLER_TIMEOUT_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#d9d4cc"/>' +
  '<text x="400" y="250" font-family="sans-serif" font-size="34" text-anchor="middle" fill="#5a5148">mintavevő: a kép nem töltődött be (időtúllépés)</text></svg>';

/** Screenshot dirs untouched this long are deleted: `shots <id>` remakes them on demand (2026-12-26: 5 000 dirs, 48 GB,
 *  filled the live disk and stopped Postgres — 1.1 GB a day was never pruned). */
export const QA_SHOT_KEEP_DAYS = 3;
let pruned = false;
async function pruneOldShots(keepDir: string): Promise<void> {
  if (pruned) return;
  pruned = true;
  const cutoff = Date.now() - QA_SHOT_KEEP_DAYS * 86400_000;
  let names: string[];
  try { names = await readdir(OUT); } catch { return; }
  let n = 0;
  for (const name of names) {
    const d = path.join(OUT, name);
    if (d === keepDir) continue;
    try {
      const st = await stat(d);
      if (st.isDirectory() && st.mtimeMs < cutoff) { await rm(d, { recursive: true, force: true }); n++; }
    } catch { /* vanished */ }
  }
  if (n) console.log(`(régi képernyőképek törölve: ${n} mappa, ${QA_SHOT_KEEP_DAYS} napnál régebbiek)`);
}

async function shots(artifactId: string): Promise<string[]> {
  await pruneOldShots(path.join(OUT, artifactId));
  const a = await db.selectFrom("mock_artifact").select(["path"]).where("id", "=", artifactId).executeTakeFirst();
  if (!a?.path) throw new Error("a mockhoz nincs fájl");
  const dir = path.join(OUT, artifactId);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const files: string[] = [];
  let depthNote = "";
  let blankNote = "";
  const browser = await chromium.launch({ executablePath: config.chromiumPath });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await page.route("**/*", async (route) => {
      const url = route.request().url();
      if (route.request().resourceType() !== "image") return route.continue();
      const depth = /^file:\/\/\/configure\/depth\/([0-9a-f]{24})\.png$/i.exec(url);
      if (depth) {
        const png = await readFile(path.join(DEPTH_DIR, `${depth[1]!.toLowerCase()}.png`)).catch(() => null);
        return png ? route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: png }) : route.abort();
      }
      if (/^file:\/\/\/configure\/[0-9a-f-]{36}\/photo\/[0-9a-f]{24}$/i.test(url)) {
        try {
          const r = await fetch(`${CONSOLE_BASE}${url.slice("file://".length)}`, { signal: AbortSignal.timeout(20000) });
          if (!r.ok) return await route.abort();
          return await route.fulfill({ status: 200, contentType: r.headers.get("content-type") ?? "image/jpeg", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(await r.arrayBuffer()) });
        } catch {
          return route.abort().catch(() => undefined);
        }
      }
      if (url.startsWith("file:///assets/")) {
        const pub = path.resolve(process.cwd(), "public") + path.sep;
        const abs = path.resolve(pub, decodeURIComponent(url.slice("file:///".length)));
        if (!abs.startsWith(pub)) return route.abort();
        return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: await readFile(abs).catch(() => Buffer.alloc(0)) });
      }
      if (/^https?:/.test(url)) {
        // The body read can time out too (quality colleague 11-27 12:18: an uncaught TimeoutError from the route
        // handler ended the whole sample) — any failure here aborts this one image, never the run.
        try {
          const r = await fetch(url, { headers: { "user-agent": PORTAL_USER_AGENT }, signal: AbortSignal.timeout(20000) });
          if (!r.ok) return await route.abort();
          return await route.fulfill({ status: 200, contentType: r.headers.get("content-type") ?? "image/jpeg", body: Buffer.from(await r.arrayBuffer()) });
        } catch {
          // A picture the SAMPLER dropped (timeout on a loaded box) must not look like a broken mock (quality colleague
          // 11-27: empty frames on Reljic whose 9 photos all answer 200 live) — it gets a labelled placeholder.
          return route.fulfill({ status: 200, contentType: "image/svg+xml", body: SAMPLER_TIMEOUT_SVG }).catch(() => undefined);
        }
      }
      return route.continue();
    });
    await page.goto(`file://${path.resolve(process.cwd(), a.path)}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    // The opening animation, as the lead sees it (wordmark-grow cycles photos, gate-opening splits).
    for (const [i, ms] of OPENING_MS.entries()) {
      await page.waitForTimeout(i === 0 ? ms : ms - OPENING_MS[i - 1]!);
      const f = path.join(dir, `0${i + 1}-nyitas-${ms}ms.png`);
      await page.screenshot({ path: f });
      files.push(f);
    }
    // the moving cover: is it running, and how does it look at the motion's far points
    for (const [i, ms] of MOTION_MS.entries()) {
      await page.waitForTimeout(ms - (i === 0 ? OPENING_MS[OPENING_MS.length - 1]! : MOTION_MS[i - 1]!));
      const f = path.join(dir, `0${OPENING_MS.length + i + 1}-mozgas-${ms}ms.png`);
      await page.screenshot({ path: f });
      files.push(f);
    }
    depthNote = (await page.evaluate(() => !!document.querySelector("[data-cit-depth]")))
      ? (await page.evaluate(() => !!document.querySelector("canvas")))
        ? "térhatású nyitókép: FUT — a 04/05-mozgas képkockák a mozgás két szélső pontján (elmosódás, hullámos csík, kettőzés → hero.motion)"
        : "⚠ térhatású nyitókép: a mozgás NEM indult el a mintavevőben (textúra nem töltődött) — a mozgást így nem látod"
      : "a nyitókép álló (nincs térhatás)";
    // the page screens show the still photo again: a running WebGL loop makes every later screenshot wait for a frame
    // (software GL on a loaded box timed the screens out, measured 12-06 at load 170)
    await page.evaluate(() => document.querySelectorAll("canvas").forEach((c) => c.remove()));
    await page.evaluate(() => window.scrollTo(0, 0));
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    const screens = Math.min(MAX_SCREENS, Math.ceil(height / 844));
    for (let s = 0; s < screens; s++) {
      await page.evaluate((y) => window.scrollTo(0, y), s * 844);
      await page.waitForTimeout(700);
      const f = path.join(dir, `${String(s + 10)}-kepernyo-${s + 1}.png`);
      await page.screenshot({ path: f });
      files.push(f);
    }
    if (Math.ceil(height / 844) > MAX_SCREENS) files.push(`(az oldal ${Math.ceil(height / 844)} képernyő; az első ${MAX_SCREENS} készült el)`);
  } finally {
    await browser.close();
  }
  // „szürke a telefonon, nincs nyitókép”: the top of the 390 px opening (last opening frame) without any picture in it
  const lastOpening = files.filter((f) => f.includes("-nyitas-")).at(-1);
  if (lastOpening) {
    const st = await sharp(lastOpening).extract({ left: 0, top: 0, width: 390, height: 520 }).greyscale().stats().catch(() => null);
    const sd = st?.channels[0]?.stdev;
    if (sd != null && sd < BLANK_HERO_STDEV) blankNote = `⚠ a 390 px-es nyitókép SZÜRKE/ÜRES (szórás ${sd.toFixed(1)}) → hero.dark „szürke a telefonon, nincs nyitókép”`;
  }
  const letter = await ensureHeroShot(artifactId).catch(() => null);
  let letterFile: string | null = null;
  if (letter) {
    letterFile = path.join(dir, `99-level-kepe${path.extname(letter)}`);
    await copyFile(letter, letterFile);
  }
  // Contact sheets — what the colleague Reads (2–3 images per mock instead of ~20); the single
  // screens stay beside them for a closer look.
  const sheets: string[] = [];
  const opening = files.filter((f) => f.includes("-nyitas-") || f.includes("-mozgas-"));
  const top = [...opening, ...(letterFile ? [letterFile] : [])];
  sheets.push(await sheet(top, path.join(dir, "A-nyitas-es-level.png"), 640, top.length));
  const screens = files.filter((f) => f.includes("-kepernyo-"));
  for (let i = 0; i < screens.length; i += 8) {
    sheets.push(await sheet(screens.slice(i, i + 8), path.join(dir, `B-oldal-${i / 8 + 1}.png`), 500, 4));
  }
  if (!letterFile) sheets.push("⛔ a levél képe nem készült el — ez önmagában nem-jóváhagyás");
  if (depthNote) sheets.push(depthNote);
  if (blankNote) sheets.push(blankNote);
  const note = files.find((f) => f.startsWith("("));
  if (note) sheets.push(note);
  return sheets;
}

/** Tile images left to right, `perRow` per row, each scaled to `h` px high, 8 px gaps. */
async function sheet(inputs: string[], out: string, h: number, perRow: number): Promise<string> {
  const tiles = await Promise.all(inputs.map(async (f) => {
    const b = await sharp(f).resize({ height: h }).png().toBuffer();
    const m = await sharp(b).metadata();
    return { b, w: m.width ?? 0 };
  }));
  const rows: (typeof tiles)[] = [];
  for (let i = 0; i < tiles.length; i += perRow) rows.push(tiles.slice(i, i + perRow));
  const width = Math.max(1, ...rows.map((r) => r.reduce((a, t) => a + t.w + 8, 8)));
  const height = rows.length * (h + 8) + 8;
  const comps: sharp.OverlayOptions[] = [];
  rows.forEach((r, ri) => {
    let x = 8;
    for (const t of r) {
      comps.push({ input: t.b, left: x, top: 8 + ri * (h + 8) });
      x += t.w + 8;
    }
  });
  await sharp({ create: { width, height, channels: 3, background: "#777777" } }).composite(comps).png().toFile(out);
  return out;
}


const HERO_PICK_PREFIX = "minőségi kolléga";

/** The hero candidates of a mock, in a stable order (the pick refers to their numbers). */
async function heroCandidates(artifactId: string): Promise<{ leadId: string; urls: string[] }> {
  const a = await db.selectFrom("mock_artifact").select(["lead_id", "inputs"]).where("id", "=", artifactId).executeTakeFirst();
  if (!a) throw new Error("nincs ilyen mock");
  const photos = (((a.inputs as { siteData?: { photos?: { url: string; stock?: boolean }[] } } | null)?.siteData?.photos) ?? []).filter((p) => !p.stock);
  const urls: string[] = [];
  for (const p of photos) {
    const v = await classifyPhotoUrl(p.url);
    // The gate's own hero rule (photoKind.fitsHero, 11-27): a photo the gate would refuse — or one without a
    // verdict — is no candidate, since the pin only stands when it passes (photoCurate).
    // (size: isHeroCandidate → heroSized, 1000 × 700 px — the moving cover's floor, 11-26)
    if (!fitsHero(v)) continue;
    urls.push(p.url);
  }
  // A STABLE numbering (11-26, quality colleague 4, Várlak: after a pick the pinned photo moved to place 1, and a
  // second pick by the old sheet's number chose another photo) — by URL, independent of the current hero.
  urls.sort();
  return { leadId: a.lead_id, urls };
}

async function heroes(artifactId: string): Promise<void> {
  const { urls } = await heroCandidates(artifactId);
  if (!urls.length) {
    console.log("⛔ nincs nyitóképnek alkalmas fotó (minden kép konyha/fürdő/közeli/sötét/kicsi) — ez a mock így nem mehet ki: fail");
    return;
  }
  const dir = path.join(OUT, artifactId);
  await pruneOldShots(dir);
  await mkdir(dir, { recursive: true });
  const tiles: string[] = [];
  for (const [i, u] of urls.entries()) {
    const r = await fetch(u, { headers: { "user-agent": PORTAL_USER_AGENT } }).catch(() => null);
    if (!r?.ok) continue;
    const img = await sharp(Buffer.from(await r.arrayBuffer())).rotate().resize({ height: 360 }).png().toBuffer();
    const m = await sharp(img).metadata();
    const label = Buffer.from(`<svg width="${m.width}" height="360"><rect x="0" y="0" width="64" height="52" fill="#000" fill-opacity=".75"/><text x="32" y="38" font-size="34" font-family="sans-serif" font-weight="700" fill="#fff" text-anchor="middle">${i + 1}</text></svg>`);
    const f = path.join(dir, `H-${String(i + 1).padStart(2, "0")}.png`);
    await sharp(img).composite([{ input: label, left: 0, top: 0 }]).toFile(f);
    tiles.push(f);
    console.log(`  ${i + 1}: ${u.split(/[?#]/)[0]!.split("/").pop()}`);
  }
  for (let i = 0; i < tiles.length; i += 6) console.log(await sheet(tiles.slice(i, i + 6), path.join(dir, `H-nyitokep-jeloltek-${i / 6 + 1}.png`), 360, 3));
  console.log(`\nVálaszd a legütősebbet (wow): qa-review.mts hero ${artifactId} <szám> "<miért>"`);
}

async function hero(artifactId: string, n: number, why: string): Promise<void> {
  const { leadId, urls } = await heroCandidates(artifactId);
  const url = urls[n - 1];
  if (!url) throw new Error(`nincs ${n}. jelölt (1–${urls.length})`);
  await setHeroPin(leadId, url, `${HERO_PICK_PREFIX}: ${why.trim() || "wow"}`.slice(0, 300));
  // The pipeline re-renders BOTH plans with the pinned hero (generator/mockRefresh.ts) — the colleague then
  // reviews the new files (the old reviews are stale by mtime).
  const plans = [artifactId];
  const alt = await secondPlanOf(leadId, artifactId);
  if (alt) plans.push(alt.id);
  for (const id of plans) {
    const row = await db.selectFrom("mock_artifact").select(["id", "lead_id", "path", "inputs", "generated_at"]).where("id", "=", id).executeTakeFirst();
    if (row) await refreshMock(row, { backupDir: path.resolve(process.cwd(), "sites/_mock-refresh-backup") });
  }
  console.log(`✅ nyitókép rögzítve (${n}. jelölt), ${plans.length} terv újrarenderelve — most nézd át őket: shots <id>`);
}

async function queue(limit: number, half: "0-7" | "8-f" | null = null, shard: { k: number; n: number } | null = null): Promise<void> {
  const rows = await db
    .selectFrom("outreach_dispatch")
    .innerJoin("mock_artifact as a", "a.id", "outreach_dispatch.artifact_id")
    .innerJoin("lead as l", "l.id", "outreach_dispatch.lead_id")
    .select(["outreach_dispatch.artifact_id as artifactId", "outreach_dispatch.lead_id as leadId", "l.name as name", "a.inputs as inputs"])
    // Queued rows, and rows already on the owner's page whose mock changed since the pass (stale → look again).
    .where((eb) => eb.or([
      eb("outreach_dispatch.status", "=", "queued"),
      eb.and([eb("outreach_dispatch.status", "=", "held"), eb("outreach_dispatch.note", "in", [...CHAIN_WAIT_NOTES])]),
    ]))
    .where(DISPATCH_PHOTOS_OK_SQL)
    .where(MOCK_CURRENT_GENERATOR_SQL)
    // A HALF-DONE OFFER FIRST (owner 2026-11-26: „ha megvan egy leadnek az egyik terve, akkor a másikkal folytassuk”):
    // a lead one of whose plans the colleague already passed goes to the front — its other plan finishes the offer.
    .orderBy(sql`exists (select 1 from mock_artifact m where m.lead_id = outreach_dispatch.lead_id and m.inputs->'qaReview'->>'verdict' = 'pass') desc`)
    .orderBy(DISPATCH_PRIORITY)
    .orderBy("outreach_dispatch.queued_at")
    .limit(limit * 12)
    .execute();
  let shown = 0;
  // Two colleagues share the queue (owner 2026-11-26: „LEGYEN MÁSODIK KOLLÉGA”): --half 0-7 | 8-f keeps each to the
  // rows whose MAIN plan id starts with its half — no row is rendered or judged twice.
  // --shard k/n (more colleagues, owner 2026-11-26: „a 25 is nagyon kevés”): the main plan id's first hex digit mod n.
  const inHalf = (id: string): boolean =>
    shard ? parseInt(id[0] ?? "0", 16) % shard.n === shard.k - 1 : !half || (/^[0-7]/i.test(id) ? half === "0-7" : half === "8-f");
  for (const r of rows) {
    if (shown >= limit) break;
    if (!inHalf(r.artifactId)) continue;
    // Both plans of the offer (owner 2026-11-25: „Csak az hagyható jóvá, ahol van második terv is.”) —
    // the second plan once the folyamat refreshed it with the current generator.
    // The hero first — the colleague's pick (owner 2026-11-25).
    const pin = await getHeroPin(r.leadId).catch(() => null);
    if (!pin?.actor.startsWith(HERO_PICK_PREFIX)) {
      // No fit hero at all (sized, no kitchen/bath/person/vehicle/dark) → the row leaves the colleagues' queue on its
      // own, held with a reason (11-26, colleagues 3 and 4: Napsugár, Csomor-lak, Vörösmarty came back ⭐ forever).
      const { urls: cand } = await heroCandidates(r.artifactId).catch(() => ({ urls: [] as string[] }));
      if (!cand.length) {
        await db.updateTable("outreach_dispatch").set({ status: "held", note: `${QA_HOLD_PREFIX} nincs mozgatható, alkalmas nyitókép (≥ 1000×700, nem konyha/fürdő/ember/jármű/sötét)` })
          .where("artifact_id", "=", r.artifactId).where("status", "in", ["queued", "held"]).execute();
        console.log(`\n⏸ ${r.artifactId} · ${r.name} — nincs alkalmas nyitókép, kivéve a sorból (tartva)`);
        continue;
      }
      if (shown >= limit) break;
      shown++;
      console.log(`\n⭐ ${r.artifactId} · ${r.name} — előbb a nyitókép: qa-review.mts heroes ${r.artifactId}`);
      continue;
    }
    const alt = await secondPlanOf(r.leadId, r.artifactId);
    const plans: { id: string; label: string }[] = [{ id: r.artifactId, label: "1. terv" }];
    if (alt?.current) plans.push({ id: alt.id, label: "2. terv" });
    else if (!alt) console.log(`\n⏭ ${r.name} — nincs második terv, a megkeresés így nem mehet ki (nem a te dolgod)`);
    for (const pl of plans) {
      if (shown >= limit) break;
      const st = await qaReviewState(pl.id);
      if (st.state === "pass" || st.state === "fail") continue;
      const gate = await renderGateFor(pl.id);
      if (gate.verdict === "fail") {
        console.log(`\n⛔ ${pl.id} · ${r.name} (${pl.label}) — a gépi kapu megfogta, újragenerálás kell (nem a te dolgod): ${renderGateReason(gate)}`);
        continue;
      }
      shown++;
      console.log(`\n▶ ${pl.id} · ${r.name} (${pl.label})${st.state === "stale" ? " (újra: a mock az előző átnézés óta változott)" : ""}`);
      for (const f of await shots(pl.id)) console.log(`   ${f}`);
    }
  }
  if (!shown) console.log("Nincs átnézendő mock a sorban.");
}

/**
 * A RANDOM SAMPLE of what the owner will see (owner 2026-11-26): waiting rows whose main plan is current,
 * photo-gated and PASSED by the machine render gate on its current file, not yet looked at by a colleague.
 * The colleague Reads the sheets and records fault KINDS (`note`), not verdicts — unless the page is plainly
 * broken, then `fail`. `--shard k/n` splits the sample between colleagues by the main plan id.
 */
async function sample(n: number, shard: { k: number; n: number } | null): Promise<void> {
  const rows = await db
    .selectFrom("outreach_dispatch")
    .innerJoin("mock_artifact as a", "a.id", "outreach_dispatch.artifact_id")
    .innerJoin("lead as l", "l.id", "outreach_dispatch.lead_id")
    .select(["outreach_dispatch.artifact_id as artifactId", "outreach_dispatch.lead_id as leadId", "l.name as name", "a.inputs as inputs", "a.path as path"])
    .where((eb) => eb.or([
      eb("outreach_dispatch.status", "=", "queued"),
      eb.and([eb("outreach_dispatch.status", "=", "held"), eb("outreach_dispatch.note", "in", [...CHAIN_WAIT_NOTES])]),
    ]))
    .where(DISPATCH_PHOTOS_OK_SQL)
    .where(MOCK_CURRENT_GENERATOR_SQL)
    .where(sql<boolean>`a.inputs->'renderGate'->>'verdict' = 'pass'`)
    // Not looked at on THIS file: no review, or a review of an earlier render (quality colleague 2026-11-27: the
    // re-rendered mocks of earlier flags were never offered again, so no one could check that a rule took).
    .orderBy(sql`random()`)
    .limit(n * 6)
    .execute();
  const mine = (id: string): boolean => !shard || parseInt(id[0] ?? "0", 16) % shard.n === shard.k - 1;
  let shown = 0;
  for (const r of rows) {
    if (shown >= n) break;
    if (!mine(r.artifactId)) continue;
    // The cached verdict must belong to the CURRENT file and rule version — else the gate has not judged this file yet.
    let mtime = 0;
    try {
      mtime = Math.floor((await stat(path.resolve(process.cwd(), r.path ?? ""))).mtimeMs / 1000);
    } catch {
      continue;
    }
    if (cachedRenderGate(r.inputs, mtime, await stockOkFor(r.artifactId), r.path)?.verdict !== "pass") continue;
    const seen = await qaReviewState(r.artifactId);
    if (seen.state === "pass" || seen.state === "fail") continue;
    // One stuck mock (a 60 s goto on a loaded box, quality colleague 11-27: Jázmin) must not end the whole sample.
    let sheets: string[];
    try {
      sheets = await shots(r.artifactId);
    } catch (e) {
      console.log(`\n⏭ ${r.artifactId} · ${r.name} — kihagyva, a képek nem készültek el (${String((e as Error)?.message ?? e).split("\n")[0]!.slice(0, 120)})`);
      continue;
    }
    shown++;
    const alt = await secondPlanOf(r.leadId, r.artifactId);
    console.log(`\n▶ ${r.artifactId} · ${r.name} (1. terv${alt?.current ? `; 2. terv: ${alt.id}` : "; 2. terv még nincs"})${seen.state === "stale" ? ` — ÚJRA: korábbi ítélet („${seen.review.note.slice(0, 80)}”) egy régebbi renderre szólt, nézd meg, a szabály megfogta-e` : ""}`);
    for (const f of sheets) console.log(`   ${f}`);
  }
  if (!shown) console.log("Nincs mintázható mock: a gépi kapu még nem engedett át átnézetlen, aktuális mockot.");
  else console.log(`\n${shown} mock. Hiba-fajtát így rögzíts: qa-review.mts note <id> "<hiba-fajta> — <hol>"; összesítés: qa-review.mts findings`);
}

async function findings(sinceArg: string | undefined): Promise<void> {
  const m = /^(\d+)(h|d)$/.exec(sinceArg ?? "24h");
  const hours = m ? Number(m[1]) * (m[2] === "d" ? 24 : 1) : 24;
  const since = new Date(Date.now() - hours * 3600_000);
  const t = await faultTally(since);
  if (!t.length) {
    console.log(`Nincs rögzített hiba-fajta az utolsó ${hours} órában.`);
    return;
  }
  console.log(`Hiba-fajták az utolsó ${hours} órában (mock · lead · példák) — ≥2 mock = szabály-jelölt:`);
  for (const f of t) console.log(`  ${f.mocks >= 2 ? "⚑" : " "} ${String(f.mocks).padStart(3)} · ${String(f.leads).padStart(3)} · ${f.kind}  (${f.examples.join(", ")})`);
}

async function status(): Promise<void> {
  const r = await db
    .selectFrom("outreach_dispatch")
    .innerJoin("mock_artifact as a", "a.id", "outreach_dispatch.artifact_id")
    .select([
      sql<string>`coalesce(a.inputs->${QA_REVIEW_KEY}->>'verdict', 'nincs')`.as("v"),
      sql<number>`count(*)::int`.as("n"),
    ])
    .where("outreach_dispatch.status", "=", "queued")
    .groupBy("v")
    .execute();
  console.log("Sorban (queued) a kolléga ítélete szerint:", Object.fromEntries(r.map((x) => [x.v, x.n])));
}

const [cmd, arg, ...rest] = process.argv.slice(2);
try {
  if (cmd === "queue") {
    const li = process.argv.indexOf("--limit");
    const hi = process.argv.indexOf("--half");
    const half = hi > 0 && (process.argv[hi + 1] === "0-7" || process.argv[hi + 1] === "8-f") ? (process.argv[hi + 1] as "0-7" | "8-f") : null;
    const si = process.argv.indexOf("--shard");
    const sm = si > 0 ? /^(\d+)\/(\d+)$/.exec(process.argv[si + 1] ?? "") : null;
    const shard = sm && Number(sm[1]) >= 1 && Number(sm[1]) <= Number(sm[2]) && Number(sm[2]) <= 16 ? { k: Number(sm[1]), n: Number(sm[2]) } : null;
    await queue(li > 0 ? Math.max(1, Number(process.argv[li + 1]) || 5) : 5, half, shard);
  } else if (cmd === "shots" && arg) {
    for (const f of await shots(arg)) console.log(f);
  } else if ((cmd === "pass" || cmd === "fail") && arg) {
    const r = await recordQaReview(arg, cmd, rest.join(" "), BY);
    if (!r.ok) {
      console.error(`⛔ ${r.error}`);
      process.exitCode = 1;
    } else {
      console.log(`✅ ${cmd === "pass" ? "rendben (a passz nem feltétel: a gépi kapu és a tulaj dönt)" : "NEM mehet ki — ez a mock tartva"}: ${arg}${r.held ? ` · ${r.held} sor visszatartva` : ""}${r.requeued ? ` · ${r.requeued} sor a tulaj lapja felé` : ""}`);
    }
  } else if (cmd === "heroes" && arg) {
    await heroes(arg);
  } else if (cmd === "hero" && arg && rest[0]) {
    await hero(arg, Number(rest[0]), rest.slice(1).join(" "));
  } else if (cmd === "sample") {
    const ni = process.argv.indexOf("--n");
    const si = process.argv.indexOf("--shard");
    const sm = si > 0 ? /^(\d+)\/(\d+)$/.exec(process.argv[si + 1] ?? "") : null;
    const shard = sm && Number(sm[1]) >= 1 && Number(sm[1]) <= Number(sm[2]) && Number(sm[2]) <= 16 ? { k: Number(sm[1]), n: Number(sm[2]) } : null;
    await sample(ni > 0 ? Math.max(1, Math.min(40, Number(process.argv[ni + 1]) || 12)) : 12, shard);
  } else if (cmd === "note" && arg) {
    const text = rest.join(" ");
    const [category, ...where] = text.split(/\s+—\s+|\s+-\s+/);
    const r = await recordQaFinding(arg, category ?? "", where.join(" — "), BY);
    if (!r.ok) {
      console.error(`⛔ ${r.error}`);
      process.exitCode = 1;
    } else console.log(`✅ hiba-fajta rögzítve (${r.total}. ezen a mockon), semmi nincs visszatartva — összesítés: qa-review.mts findings`);
  } else if (cmd === "findings") {
    const si = process.argv.indexOf("--since");
    await findings(si > 0 ? process.argv[si + 1] : undefined);
  } else if (cmd === "status") {
    await status();
  } else {
    console.error('Használat: qa-review.mts sample [--n 12] [--shard k/n] | note <id> "<hiba-fajta> — <hol>" | findings [--since 24h] | queue [--limit N] [--half 0-7|8-f | --shard k/n] | shots <id> | pass <id> "<mit néztél>" | fail <id> "<mi a baj>" | status | heroes <id> | hero <id> <n> "<miért>"');
    process.exitCode = 2;
  }
} finally {
  await db.destroy();
}
