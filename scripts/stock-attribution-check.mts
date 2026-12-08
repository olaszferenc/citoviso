// THE ATTRIBUTION LIBRARY PICTURES (12-05, owner „Ok nézzük rá tesztet” via the coordinator): CC BY / BY-SA landscapes may
// enter the stock library with `attributionRequired`, behind a run-time switch (CIT_STOCK_ATTRIBUTION), and a page that
// opens on one prints its author and licence at the foot.
//
//   npx tsx scripts/stock-attribution-check.mts
import { readFileSync } from "node:fs";
import { libraryLicence, stockAttributionOf, stockLibrary, stockLibraryAll } from "../src/engine/stock.js";
import { LIBRARY_FLAW_MAX, libraryFlaw, markDuplicateViews, markNotExcellent, notExcellentWhy } from "./stock-hero-regions.mjs";
import { photoKindAvailable } from "../src/media/photoKind.js";

let failed = 0;
function check(label: string, ok: boolean): void {
  console.log(`${ok ? "✓" : "✗"}  ${label}`); // i18n-exempt: operator log
  if (!ok) failed++;
}

check(
  "licenc-kapu: CC0 / közkincs szabad, CC BY / BY-SA szerzői sorral, NC / ND / más soha",
  libraryLicence("CC0") === "free" && libraryLicence("Public domain") === "free" &&
    libraryLicence("CC BY 2.0") === "attribution" && libraryLicence("CC BY-SA 4.0") === "attribution" &&
    libraryLicence("CC BY-SA 3.0 de") === "attribution" && libraryLicence("CC BY 4.0") === "attribution" &&
    libraryLicence("CC BY-NC 2.0") === null && libraryLicence("CC BY-NC-SA 4.0") === null && libraryLicence("CC BY-ND 4.0") === null &&
    libraryLicence("GFDL") === null && libraryLicence("") === null,
);

const prev = process.env.CIT_STOCK_ATTRIBUTION;
delete process.env.CIT_STOCK_ATTRIBUTION;
const all = stockLibraryAll();
const off = stockLibrary();
process.env.CIT_STOCK_ATTRIBUTION = "on";
const on = stockLibrary();
if (prev === undefined) delete process.env.CIT_STOCK_ATTRIBUTION;
else process.env.CIT_STOCK_ATTRIBUTION = prev;
check(
  "kapcsoló: kikapcsolva a szerzői soros kép nincs a tárban, bekapcsolva minden kép benne van",
  off.every((e) => !e.attributionRequired) && off.length === all.filter((e) => !e.attributionRequired).length && on.length === all.length,
);
const attrib = all.filter((e) => e.attributionRequired);
check(
  "minden szerzői soros képnek van licence, licenc-linkje és forrás-oldala (a terv alja ebből írja a sort)",
  attrib.every((e) => e.license && libraryLicence(e.license) === "attribution" && e.licenseUrl && e.pageUrl && stockAttributionOf(`/assets/stock/${e.file}`) != null),
);
check("szabad licencű képnek nincs szerzői sora", all.filter((e) => !e.attributionRequired).every((e) => stockAttributionOf(`/assets/stock/${e.file}`) === null));
const render = readFileSync("src/engine/render.ts", "utf8");
check(
  "a terv alja: „Borítókép: Minta · Fotó: <szerző>, <licenc>” lefordított feliratokkal, licenc-linkkel, ha a nyitókép szerzői soros",
  /stockAttributionOf\(hero\.url\)/.test(render) && /cit-stock-credit/.test(render) && /\$\{T\(data, "Borítókép"\)\}: \$\{T\(data, "Minta"\)\} · \$\{T\(data, "Fotó"\)\}/.test(render) && /rel="noopener license"/.test(render),
);
const build = readFileSync("scripts/stock-build.mts", "utf8");
check(
  "a build: a licenc-kapu a libraryLicence, a szerzői soros kép jelölve, a gyűjtő listája ugyanazon a kapukon megy át",
  /const kind = libraryLicence\(licence\)/.test(build) && /attributionRequired: true/.test(build) && /COMMONS_ALL\[category\]/.test(build) && /scripts\/stock-harvest\.json/.test(build),
);

// THE FLAWED-SCENE RULE (12-06): the scruffy fixtures are refused, no opening library landscape is (needs the CLIP model)
if (photoKindAvailable()) {
  const fx = await Promise.all(["shabby-vineyard.jpg", "shabby-floodplain.jpg"].map(async (f) => (await libraryFlaw(readFileSync(`scripts/fixtures/library-flaw/${f}`)))?.mass ?? null));
  const opening = all.filter((e) => e.category.startsWith("landscape-") && !e.heroBarren);
  const masses = await Promise.all(opening.map(async (e) => (await libraryFlaw(readFileSync(`public/assets/stock/${e.file}`)))?.mass ?? 0));
  const over = opening.filter((_, i) => masses[i]! >= LIBRARY_FLAW_MAX).map((e) => e.file);
  check(
    `hibás-látvány kapu: a két kopott minta (${fx.map((m) => m?.toFixed(2)).join(", ")}) ≥ ${LIBRARY_FLAW_MAX}, a ${opening.length} nyitó tájkép egyike sem${over.length ? ` — átlépi: ${over.join(", ")}` : ""}`,
    fx.every((m) => m != null && m >= LIBRARY_FLAW_MAX) && over.length === 0,
  );
  // one opener per view (12-06): the built library has no two opening landscapes of the same view
  const dup = await markDuplicateViews(all as never);
  check(`egy látvány, egy nyitókép: a tárban nincs két azonos látványú nyitó tájkép${dup.marked ? ` — ${dup.marked} iker` : ""}`, dup.marked === 0);
  // only an excellent landscape opens (12-06, the CLIP probe): the scruffy fixtures are below it, no opening landscape is, and the
  // build applies it
  const weak = await Promise.all(["shabby-vineyard.jpg", "shabby-floodplain.jpg"].map((f) => notExcellentWhy(readFileSync(`scripts/fixtures/library-flaw/${f}`))));
  const notEx = await markNotExcellent(all as never);
  check(
    `kiválóság-szonda: a két kopott minta nem kiváló, a tárban nincs nem kiváló nyitó tájkép${notEx.marked ? ` — ${notEx.marked} ilyen` : ""}, a build futtatja`,
    weak.every((w) => w !== null) && notEx.marked === 0 && /await markNotExcellent\((?:entries|sub)/.test(build),
  );
} else console.log("·  hibás-látvány kapu: nincs CLIP-modell, kihagyva"); // i18n-exempt: operator log

if (failed) {
  console.error(`\n❌ stock-attribution-check: ${failed} ellenőrzés elbukott`); // i18n-exempt: operator log
  process.exit(1);
}
console.log("\n✅ stock-attribution-check: a szerzői soros régiótár-képek kapcsolója, licenc-kapuja és szerzői sora rendben."); // i18n-exempt: operator log
