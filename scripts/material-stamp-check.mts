// ŐR: a lead anyag-mérése (buildMaterial) nem dobja el a lánc bélyegeit.
//
// A LELET (2026-12-07, élesen mérve): a saját-oldal / sablon / fotólink lépés a `material`-t nulláról építette újra, és
// eldobta a Maps-galéria bélyegét (galleryAt / galleryResult — src/outreach/galleryGate.ts) és a galéria tárolt
// képszámát (placesPhotos + placesPhotosAt). A már elolvasott lead sora így „a galéria 24 órája nem olvasta” jelzéssel
// állt, a galéria pedig egyszer elolvasott kártyát nem nyit újra. Élesen 50 képes lead placesPhotosAt-ja is elveszett.
//
//   npx tsx scripts/material-stamp-check.mts

import { buildMaterial } from "../src/scraper/enrichMaterial.js";
import type { QualifiedLead } from "../src/scraper/types.js";

const fails: string[] = [];
const ok = (cond: boolean, msg: string): void => {
  if (!cond) fails.push(msg);
};

const prev = { placesPhotos: 12, placesPhotosAt: "2026-12-03T19:25:55Z", galleryAt: "2026-12-03T19:30:00Z", galleryResult: "kep", usablePhotos: 9, websiteImages: 0, streetView: false, totalImages: 12, hasAnyImage: true };
const lead = { photoCount: 3, material: prev } as unknown as QualifiedLead;
const m = buildMaterial(lead, false) as unknown as Record<string, unknown>;
ok(m.galleryAt === prev.galleryAt, "① a galleryAt elveszett");
ok(m.galleryResult === "kep", "① a galleryResult elveszett");
ok(m.placesPhotosAt === prev.placesPhotosAt, "① a placesPhotosAt elveszett");
ok(m.usablePhotos === 9, "① a usablePhotos elveszett");
ok(m.placesPhotos === 12, `② a galéria tárolt képszáma (12) helyett ${String(m.placesPhotos)}`);
ok(m.totalImages === 12, `② a totalImages a galéria képeivel számol (12), nem ${String(m.totalImages)}`);

// a galéria bélyege nélkül a Places-szám dönt (régi viselkedés), a bélyeg nem keletkezik
const bare = buildMaterial({ photoCount: 3, material: { placesPhotos: 12 } } as unknown as QualifiedLead, true) as unknown as Record<string, unknown>;
ok(bare.placesPhotos === 3 && bare.totalImages === 4, `③ bélyeg nélkül a Places-szám dönt: ${String(bare.placesPhotos)} / ${String(bare.totalImages)}`);
ok(!("galleryAt" in bare) && !("placesPhotosAt" in bare), "③ bélyeg nélküli anyagba bélyeg került");

// csak-lezárás (kép nélküli olvasás): a bélyeg megmarad, a képszám nem nő
const settled = buildMaterial({ photoCount: 0, material: { galleryAt: "2026-12-03T19:30:00Z", galleryResult: "csak_partner" } } as unknown as QualifiedLead, false) as unknown as Record<string, unknown>;
ok(settled.galleryResult === "csak_partner" && settled.placesPhotos === 0, "④ a kép nélküli lezárás bélyege elveszett vagy képszám keletkezett");

// ⑤ a már elveszett bélyeg a tárolt galéria-válaszból áll vissza (maps-card-photos.mts --heal), kézi írás nélkül
const mcp = (await import("node:fs")).readFileSync(new URL("./maps-card-photos.mts", import.meta.url), "utf8");
ok(/const HEAL = process\.argv\.includes\("--heal"\)/.test(mcp), "⑤ a --heal mód hiányzik");
ok(/pc\.result->>'via' = 'maps_gallery'/.test(mcp) && /greatest\(coalesce\(\(raw->'material'->>'placesPhotos'\)::int, 0\), \$\{r\.n\}::int\)/.test(mcp), "⑤ a gyógyítás nem a tárolt galéria-válaszból számol, vagy csökkentheti a képszámot");
ok(/'galleryAt', coalesce\(raw->'material'->>'galleryAt'/.test(mcp), "⑤ a gyógyítás felülírná a meglévő bélyeget");

if (fails.length) {
  console.log(`⛔ material-stamp-check: ${fails.length} hiba:\n  ${fails.join("\n  ")}`);
  process.exit(1);
}
console.log("✅ material-stamp-check: az anyag-mérés megtartja a galéria bélyegét és tárolt képszámát");
