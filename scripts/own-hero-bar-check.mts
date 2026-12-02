// THE OPENING BAR FOR THE LODGING'S OWN PHOTO (owner 11-30, coordinator: Galagonya Vendégház, Bogyoszló — a dark,
// lace-curtained room opened the page while the town's picture was far more professional). Proves, without DB or
// network, on the rule itself (photoKind.ownHeroBarWhy) and its wiring:
//   ① outside views (house, garden / terrace, pool, hot tub, pergola) pass; rooms, kitchens, curtains, dark or blurred
//      photos do not — the Galagonya hero's measured verdict included;
//   ② the ladder: the curation puts a passing own photo first, else flags heroBelowBar; the generator and the refresh
//      then take the town's picture, else the base hero (ownHeroBelowBar → render.withBaseHero); the render gate fails a
//      below-bar own hero; the waiting plans are marked once (markWeakHeroPlans) and re-rendered, the owner's page first.
//
//   npx tsx scripts/own-hero-bar-check.mts
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { HAZE_LC90_MIN, hazyHeroWhy, topLocalContrast } from "../src/media/ownHeroFit.js";
import { focusXOfBuffer, ownHeroBarWhy, passesOwnHeroBar, type PhotoKind } from "../src/media/photoKind.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

const kind = (probs: Record<string, number>, q: Partial<{ luma: number; lap: number; long: number; short: number }> = {}): PhotoKind => {
  const [label, score] = Object.entries(probs).sort((a, b) => b[1] - a[1])[0]!;
  return { kind: "ok", label, score, sight: 0, never: 0, ok: 0.9, probs, quality: { long: 1600, short: 1067, luma: 130, lap: 600, top: 150, ...q } };
};

console.log("① a mérce");
check("ház kívülről, napos → mehet", passesOwnHeroBar(kind({ "the outside of a house": 0.7, "a garden with a terrace": 0.1 })));
check("kert / terasz → mehet", passesOwnHeroBar(kind({ "a garden with a terrace": 0.55, "a balcony with a table and chairs": 0.2 })));
check("medence → mehet", passesOwnHeroBar(kind({ "a swimming pool": 0.6, "the outside of a house": 0.1 })));
check("dézsa a kertben → mehet", passesOwnHeroBar(kind({ "a wooden barrel sauna": 0.5, "a garden with a terrace": 0.2 })));
check("Galagonya nyitóképe (erkély-asztal 0,32 · étkezőasztal 0,21 · szobabelső 0,13, fényerő 94) → NEM",
  !passesOwnHeroBar(kind({ "a balcony with a table and chairs": 0.32, "a dining table": 0.21, "a hotel room interior": 0.13, "a living room": 0.05 }, { luma: 93.5, lap: 376 })),
  ownHeroBarWhy(kind({ "a balcony with a table and chairs": 0.32, "a dining table": 0.21, "a hotel room interior": 0.13 }, { luma: 93.5, lap: 376 })));
check("hálószoba → NEM", !passesOwnHeroBar(kind({ "a bedroom with a bed": 0.6, "a hotel room interior": 0.3 })));
check("nappali → NEM", !passesOwnHeroBar(kind({ "a living room": 0.7, "a hotel room interior": 0.2 })));
check("függöny az ablak előtt → NEM", !passesOwnHeroBar(kind({ "a curtain in front of a window": 0.4, "the outside of a house": 0.3 })));
check("sötét homlokzat (fényerő 70) → NEM, „sötét”", /sötét/.test(ownHeroBarWhy(kind({ "the outside of a house": 0.8 }, { luma: 70 })) ?? ""));
check("napos homlokzat mély kék éggel (fényerő 82) → mehet (mérve 11-30: jó képek)", passesOwnHeroBar(kind({ "the outside of a house": 0.8 }, { luma: 82 })));
check("homályos (élesség 60) → NEM, „homályos”", /homályos/.test(ownHeroBarWhy(kind({ "the outside of a house": 0.8 }, { lap: 60 })) ?? ""));
check("ítélet nélkül → NEM (nincs állítás: a kurátor nem dönt helyette)", !passesOwnHeroBar(null));

console.log("②a a megjelenítés (render.renderedHeroUrl — a mozgó nyitókép is ebből készül)");
{
  const { renderedHeroUrl } = await import("../src/engine/render.js");
  const base = { name: "Teszt Vendégház", city: "Szántód", lang: "hu", place: { city: "Szántód", country: "HU" }, photos: [{ url: "https://example.com/szoba.jpg", alt: "szoba" }], stockSeed: "own-hero-bar" } as never;
  check("mérce feletti saját kép → a saját kép nyit", renderedHeroUrl(base) === "https://example.com/szoba.jpg", renderedHeroUrl(base));
  const below = renderedHeroUrl({ ...(base as object), ownHeroBelowBar: true } as never);
  check("mérce alatt, településkép nélkül → az alap hős (stock táj) nyit", typeof below === "string" && below.startsWith("/assets/stock/landscape-"), below);
  // 12-02 (ADR-XXXX): a kind with no spreadable library landscape (a plain village) gives no base hero — the render gate holds it
  const village = renderedHeroUrl({ ...(base as object), city: "Bogyoszló", place: { city: "Bogyoszló", country: "HU" }, ownHeroBelowBar: true } as never);
  check("mérce alatt, településkép nélkül, szórható tartalék tájkép nélkül (falu) → nincs alap hős", !String(village ?? "").startsWith("/assets/stock/"), village);
  const town = renderedHeroUrl({ ...(base as object), ownHeroBelowBar: true, townPhoto: { url: "https://upload.wikimedia.org/t.jpg" } } as never);
  check("mérce alatt, településképpel → a település képe nyit", town === "https://upload.wikimedia.org/t.jpg", town);
}

{
  // the templates' photo allotment (parallax): the base hero standing first opens, every own photo stays in the pool
  const { allotPhotos } = await import("../src/engine/templateKit.js");
  const base = { url: "/assets/stock/landscape-village/x.jpg", alt: "minta", baseHero: true };
  const own = [{ url: "https://example.com/a.jpg", alt: "a" }, { url: "https://example.com/b.jpg", alt: "b" }];
  const plan = allotPhotos({ name: "T", city: "X", lang: "hu", photos: [base, ...own], rooms: [{ name: "Szoba", photo: undefined }] } as never, { minGallery: 0, maxGallery: 6, maxRows: 0 });
  check("sablon-kiosztás: az elöl álló alap hős nyit, a saját képek mind a lapon maradnak",
    plan.hero?.url === base.url && own.every((o) => [plan.bandA, plan.bandB, plan.contact, ...plan.gallery, ...plan.rows].some((p) => p?.url === o.url)), { hero: plan.hero?.url, gallery: plan.gallery.map((p) => p.url) });
}

console.log("② a létra bekötése");
const rd = (u: string): string => readFileSync(new URL(u, import.meta.url), "utf8");
const cur = rd("../src/generator/photoCurate.ts");
const gen = rd("../src/generator/generateEngine.ts");
const ref = rd("../src/generator/mockRefresh.ts");
const ren = rd("../src/engine/render.ts");
const gate = rd("../src/outreach/mockRenderGate.ts");
const pg = rd("../src/outreach/mockPhotoGate.ts");
const th = rd("../src/generator/townHero.ts");
const od = rd("./outreach-dispatch.mts");
check("válogatás: a mércén átmenő saját kép kerül előre, különben heroBelowBar (ítélet nélkül nincs állítás)",
  // 12-01 (ADR-0534): the bar AND the hero views (ownHeroFit.ownHeroViewWhy) — the best photo passing both goes first
  /if \(pinned\[0\] && !\(await passesAll\(pinned\[0\]\)\)\)/.test(cur) && /if \(!passesOwnHeroBar\(kindAt\(p\)\)\) return false;/.test(cur) && /heroBelowBar: curated\.length > 0 && verdictOf\(curated\[0\]!\) != null && \(!passesOwnHeroBar\(heroOf\(curated\[0\]!\)\) \|\| heroView !== null\)/.test(cur));
check("generátor: mérce alatt a település képe, ha az sincs: alap hős (ownHeroBelowBar)",
  /\|\| photoSet\.heroBelowBar\) && !opts\.archetype/.test(gen) && /photoSet\.heroBelowBar && photos\.length > 0 && !townPhoto \? \{ ownHeroBelowBar: true \}/.test(gen));
check("település-létra: a saját nyitókép a mércével marad (passesOwnHeroBar)", /ownHeroStays = Boolean\(v && passesOwnHeroBar\(v\)/.test(th));
check("megjelenítés: ownHeroBelowBar + nincs településkép → alap hős elöl, a saját képek utána",
  /const belowBar = data\.ownHeroBelowBar === true && !data\.townPhoto;/.test(ren) && /photos: \[hero, \.\.\.data\.photos\]/.test(ren));
check("frissítő: ugyanaz a létra, a jel lekerül", /if \(c\.heroBelowBar && !sdb\.townPhoto\)/.test(ref) && /weakOwnHero: _w/.test(ref));
check("várakozó tervek: egyszer megnézve, a tulaj lapja elöl; mérce alatt nem aktuális, a frissítő viszi",
  /export async function markWeakHeroPlans/.test(ref) && /\? 'weakOwnHero'/.test(pg) && /coalesce\(a\.inputs, '\{\}'::jsonb\) \? 'weakOwnHero'/.test(ref) && /await markWeakHeroPlans\(/.test(od)
    && /markWeakHeroPlans[\s\S]{0,2000}orderBy\(sql`\$\{OFFER_PROGRESS_SQL\} desc`\)/.test(ref));
check("render-kapu: a mérce alatti saját nyitókép bukás", /a saját nyitókép a nyitókép-mérce alatt/.test(gate) && /hv && ownHeroBarWhy\(hv\)/.test(gate));

// ③ THE HAZY, FLAT PICTURE (owner's mark 12-02, ADR-0540): even the most contrasted parts are soft → it does not open the page.
console.log("③ a fátyolos, lapos kép");
const pic = async (amp: number): Promise<Buffer> => {
  // a 512×384 grey picture: a mid-grey veil with a stripe pattern of the given amplitude (the texture a forest or a facade gives)
  const w = 512;
  const h = 384;
  const px = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * w + x] = Math.max(0, Math.min(255, Math.round(140 + amp * Math.sin((x + 3 * y) / 3))));
  return sharp(px, { raw: { width: w, height: h, channels: 1 } }).jpeg({ quality: 95 }).toBuffer();
};
const veiled = await pic(18);
const crisp = await pic(80);
check(`fátyolos (helyi kontraszt < ${HAZE_LC90_MIN}) → NEM, „fátyolos”`, /fátyolos/.test((await hazyHeroWhy(veiled)) ?? ""), await topLocalContrast(veiled));
check("éles, kontrasztos → mehet", (await hazyHeroWhy(crisp)) === null, await topLocalContrast(crisp));
const fit = readFileSync("src/media/ownHeroFit.ts", "utf8");
check("a nézet-szabály a párát is kéri (ownHeroViewWhy → hazyHeroWhy), a gyorsítótár verziózott", /await hazyHeroWhy\(buf\)/.test(fit) && /OWN_HERO_VIEW_RULES = 2;/.test(fit) && /\$\{HAZE_LC90_MIN\}/.test(fit));
check("a várakozó tervek újranézik (HERO_BAR_RULES ≥ 3)", /HERO_BAR_RULES = [3-9];/.test(readFileSync("src/generator/mockRefresh.ts", "utf8")));

// ④ THE PHONE CROP (owner's mark 12-02, Nyírfás Motel „rossz kivágás”, ADR-0542): the centre stays unless it is empty.
console.log("④ a mobil-kivágás");
const scene = async (left: number, centre: number): Promise<Buffer> => {
  // a 1200×900 picture: stripes of amplitude `left` on the left fifth, `centre` in the middle fifth, flat elsewhere
  const w = 1200;
  const h = 900;
  const px = Buffer.alloc(w * h, 140);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const amp = x < w / 5 ? left : x >= (2 * w) / 5 && x < (3 * w) / 5 ? centre : 0;
      if (amp) px[y * w + x] = Math.max(0, Math.min(255, Math.round(140 + amp * Math.sin((x + y) / 2))));
    }
  }
  return sharp(px, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
};
check("zsúfolt bal szél, részletes közép → középen marad (a fészer nem viszi el)", (await focusXOfBuffer(await scene(90, 85))) === 50, await focusXOfBuffer(await scene(90, 85)));
check("zsúfolt bal szél, üres közép → a kivágás a részlet felé megy", ((await focusXOfBuffer(await scene(90, 0))) ?? 50) < 50, await focusXOfBuffer(await scene(90, 0)));
check("a várakozó tervek a régi fókuszt újraveszik (REFOCUS_MIN, photoFocusX v2)", /Math\.abs\(now - was\) >= REFOCUS_MIN/.test(readFileSync("src/generator/mockRefresh.ts", "utf8")) && /focus-v2\|/.test(readFileSync("src/media/photoKind.ts", "utf8")));

if (failures) {
  console.error(`\n⛔ own-hero-bar-check: ${failures} bukás.`);
  process.exit(1);
}
console.log("\n✅ own-hero-bar-check: saját kép csak kívülről, világosan, élesen, fátyol nélkül nyit; különben a település képe vagy az alap hős.");
