// gate-runner: land-blocking — kiküldési minőség (tulaj 2026-11-24: a három sablon renderelve, mielőtt bármi landol vagy élesre megy)
// THE THREE OUTREACH TEMPLATES, RENDERED AND JUDGED BEFORE ANY LAND OR DEPLOY (owner 2026-11-24).
//
// WHY: on 11-24 the photo fix was tested on 78 PARALLAX mocks only and went live while gate-opening
// and wordmark-grow still showed the hero again in their gallery. Nothing in land or deploy rendered
// a single mock, so a broken template could only be caught by the owner asking for a test letter.
// („Hogy mehetett ki élesre az, amelyik mindig tartalmazza a legalapvetőbb hibát?”)
//
// WHAT: 18 real mocks (6 per template: parallax · gate-opening · wordmark-grow, 5–24 own photos,
// contact details replaced) are rendered through the CURRENT engine and judged by the same rendered
// quality gate the send uses (src/outreach/mockRenderGate.ts auditMockFile). Any repeated picture,
// stock image, picture that is not the lodging, or text cut on a phone fails it.
// A photo the portal no longer serves ("broken") is the portal's change, not the code's — reported,
// not failed. Fixture: scripts/fixtures/mock-render/outreach-templates.json (refresh with a newer
// set when a template changes on purpose).
//
//   npx tsx scripts/mock-render-fixtures-check.mts

import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Recipe, SiteData } from "../src/engine/recipe.js";
import { renderMockMeasured } from "../src/generator/mockLanguage.js";
import { curateMockPhotos } from "../src/generator/photoCurate.js";
import { DEFAULT_MIN_OWN_PHOTOS } from "../src/outreach/mockPhotoGate.js";
import { gatePhotoOf } from "../src/engine/templates/gateOpening.js";
import { photoKindAvailable } from "../src/media/photoKind.js";
import { auditMockFile } from "../src/outreach/mockRenderGate.js";
import { stockBaseHero, stockLandscapePlaced } from "../src/engine/stock.js";

interface Fixture {
  readonly id: string;
  readonly tpl: string;
  readonly name: string;
  readonly recipe: Recipe;
  readonly siteData: SiteData;
}

const fixtures = JSON.parse(
  await readFile(new URL("./fixtures/mock-render/outreach-templates.json", import.meta.url), "utf8"),
) as Fixture[];
const templates = new Set(fixtures.map((f) => f.tpl));
for (const t of ["parallax", "gate-opening", "wordmark-grow"]) {
  if (!templates.has(t)) {
    console.error(`⛔ mock-render-fixtures-check: a mintakészletből hiányzik a(z) ${t} sablon`);
    process.exit(1);
  }
}
if (!photoKindAvailable()) {
  console.error("⛔ mock-render-fixtures-check: a képfelismerő modell hiányzik (config.photoKindModelPath) — a kapu nem ítélhet nélküle");
  process.exit(1);
}

// MOCK_FIXTURES_KEEP=<dir> keeps the rendered pages there, for looking at them with one's own eyes.
const keep = process.env.MOCK_FIXTURES_KEEP;
const dir = keep ? path.resolve(keep) : await mkdtemp(path.join(os.tmpdir(), "cit-mock-fixtures-"));
if (keep) await mkdir(dir, { recursive: true });
let failed = 0;
let skipped = 0;
// ONE DATE FOR EVERY RUN (12-03, coordinator: GATE 1d failed once and passed once on 73eb78bc — the sample calendar's taken
// nights move with today, so the judged page changed by the day): the pages are judged at a fixed clock.
const FIXED_NOW = new Date("2026-06-10T09:00:00Z");
try {
  for (const f of fixtures) {
    // The generator's own photo step (dedup · not-the-lodging off · best hero first) — the check
    // renders what a lead would get today, not the order stored when the fixture was taken.
    let siteData = f.siteData;
    let heroNote = "";
    if ((siteData.photos?.length ?? 0) > 0) {
      const c = await curateMockPhotos(siteData.photos as readonly { url: string }[]);
      siteData = { ...siteData, photos: c.photos as SiteData["photos"] };
      if (c.heroMoved) heroNote = "  (nyitókép cserélve)";
      // THE OPENING BAR (owner 11-30, Galagonya — ADR „Nyitókép-mérce”): no own photo passes it → the generator's ladder;
      // the fixture has no town picture set, so the base hero opens (siteData.ownHeroBelowBar, render.withBaseHero).
      if (c.heroBelowBar && !siteData.townPhoto) {
        siteData = { ...siteData, ownHeroBelowBar: true };
        heroNote += `  (alap hős: ${c.heroBarWhy})`;
        // …and a kind with no spreadable library landscape gives no base hero (12-02, owner via the coordinator, ADR-0543):
        // the render gate holds such a plan — it never goes out, not a code failure
        // …and since 12-03 a library landscape of unknown place opens no page (the render gate: no region tag) — the plan waits
        const bh = stockBaseHero(siteData, "x");
        if (bh && !stockLandscapePlaced(bh.url)) {
          skipped++;
          console.log(`⏭  ${f.tpl.padEnd(13)} ${f.name}  — egyik saját kép sem nyithat (${c.heroBarWhy}), az alap hős helye ismeretlen (régió-címke nélkül): képre vár`);
          continue;
        }
        if (!bh) {
          skipped++;
          console.log(`⏭  ${f.tpl.padEnd(13)} ${f.name}  — egyik saját kép sem nyithat (${c.heroBarWhy}), településkép nincs a mintában, a tájegységéhez nincs tájkép: képre vár`);
          continue;
        }
      }
      // Fewer good own photos than the send chain asks for → this lead never goes out (the chain's
      // MOCK_OWN_PHOTOS_OK_SQL holds it): not a code failure, said out loud (2026-11-25: bathrooms off
      // the page left Vörösmarty tér with 4).
      if (c.photos.length < DEFAULT_MIN_OWN_PHOTOS) {
        skipped++;
        console.log(`⏭  ${f.tpl.padEnd(13)} ${f.name}  — ${c.photos.length} jó saját kép marad (< ${DEFAULT_MIN_OWN_PHOTOS}): kiesik a kiküldésből, nem renderelem`);
        continue;
      }
      if (f.tpl === "gate-opening") {
        // Recomputed like the generator does — never the stored one (it may be today's hero).
        const pick = gatePhotoOf(c.photos as never);
        const { gatePhoto: _stale, ...noGate } = siteData;
        siteData = (pick ? { ...noGate, gatePhoto: pick } : noGate) as SiteData;
      }
    }
    const { html } = await renderMockMeasured(f.recipe, siteData, { phase: "mock" });
    const file = path.join(dir, `${f.tpl}-${f.id}.html`);
    await writeFile(file, html);
    let r = await auditMockFile(file, { gallery: [] }, { fixedNow: FIXED_NOW });
    // A FIXABLE finding (a hero title line too faint on this photo) is answered by the chain itself: the retry re-renders
    // with the measured accent tone (chainSupply.retryFailedPlan → siteData.heroAccentTone) and, for a line no tone can
    // carry, the stronger veil (siteData.heroVeil — once). The check walks the same ladder — what a lead gets after the
    // chain, not before it.
    let fixedSd: SiteData = siteData;
    for (let round = 0; round < 2; round++) {
      const fixable = r.findings.length > 0 && r.findings.every((x) => x.fix);
      if (!fixable) break;
      const accent = r.findings.find((x) => x.fix === "hero-accent-dark" || x.fix === "hero-accent-light")?.fix;
      const veil = r.findings.some((x) => x.fix === "hero-veil") && !(fixedSd as { heroVeil?: boolean }).heroVeil;
      const tone = accent === "hero-accent-dark" ? "dark" : accent === "hero-accent-light" ? "light" : null;
      if (!veil && (!tone || (fixedSd as { heroAccentTone?: string }).heroAccentTone === tone)) break;
      fixedSd = { ...fixedSd, ...(tone ? { heroAccentTone: tone } : {}), ...(veil ? { heroVeil: true } : {}) } as SiteData;
      const { html: fixedHtml } = await renderMockMeasured(f.recipe, fixedSd, { phase: "mock" });
      await writeFile(file, fixedHtml);
      r = await auditMockFile(file, { gallery: [] }, { fixedNow: FIXED_NOW });
      if (tone) heroNote += `  (kiemelt sor ${tone === "dark" ? "sötétre" : "fehérre"} váltva — a lánc újrapróbája)`;
      if (veil) heroNote += "  (erősebb fedőréteg a cím alatt — a lánc újrapróbája)";
    }
    const blocking = r.findings.filter((x) => x.code !== "broken");
    const broken = r.findings.length - blocking.length;
    if (blocking.length) failed++;
    console.log(`${blocking.length ? "✗" : "✓"}  ${f.tpl.padEnd(13)} ${f.name}${heroNote}${broken ? `  (${broken} portál-kép nem tölt be — nem kód-hiba)` : ""}`);
    for (const x of blocking) console.log(`      ${x.code}: ${x.detail}`);
  }
} finally {
  if (!keep) await rm(dir, { recursive: true, force: true });
}

if (failed) {
  console.error(`⛔ mock-render-fixtures-check: ${failed}/${fixtures.length} minta-mock elbukott a renderelt minőségkapun — ez a kód nem mehet ki`);
  process.exit(1);
}
console.log(`✅ mock-render-fixtures-check: mind a ${fixtures.length - skipped} minta-mock (3 sablon) tiszta — nincs ismétlődő, stock, nem szállás-kép, nincs levágott szöveg.${skipped ? ` (${skipped} minta kiesik a kiküldésből: kevés jó saját kép)` : ""}`);
process.exit(0);
