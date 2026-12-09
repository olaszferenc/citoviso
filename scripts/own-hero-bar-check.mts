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
import { APPEAL_AES_MIN, APPEAL_DULL_MAX, APPEAL_RULES, appealOfEmbedding, appealRank, appealWhy } from "../src/media/heroAppeal.js";
import APPEAL_LABELS from "../src/media/heroAppealLabels.json" with { type: "json" };
import { isAppealWhy, OWNER_APPROVED_ROW_NOTE } from "../src/generator/mockRefresh.js";
import { OWNER_APPROVED_NOTE } from "../src/outreach/sharedContactGate.js";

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
  const base = { name: "Teszt Vendégház", city: "Bogyoszló", lang: "hu", photos: [{ url: "https://example.com/szoba.jpg", alt: "szoba" }], stockSeed: "own-hero-bar" } as never;
  check("mérce feletti saját kép → a saját kép nyit", renderedHeroUrl(base) === "https://example.com/szoba.jpg", renderedHeroUrl(base));
  // since 12-03 the base hero is of the lead's own landscape unit (engine/landscapeUnit.ts) — a Mátra lead with its coordinate
  // (since 12-04 a townscape opens only its own settlement; since 12-06 only an EXCELLENT landscape (the CLIP probe) — the
  // Bakony's two CC0 forest views pass it, the Mátra's no longer do)
  const below = renderedHeroUrl({ ...(base as object), city: "Lovinac", place: { city: "Lovinac", country: "HR" }, geo: { lat: 44.363, lon: 15.531 }, ownHeroBelowBar: true } as never);
  check("mérce alatt, településkép nélkül → az alap hős (a tájegység stock tájképe) nyit", typeof below === "string" && below.startsWith("/assets/stock/landscape-"), below);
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
  // 12-02: the machine's photos are ranked by appeal first; the colleague's passing pin stays (/if (pinned[0] && !(colleaguePin …/)
  /if \(pinned\[0\] && !\(colleaguePin && \(await passesAll\(pinned\[0\]\)\)\)\)/.test(cur) && /for \(const p of byAppeal\) \{\s*if \(await passesAll\(p\)\)/.test(cur) && /if \((?:refused\(p\.url\) \|\| )?!passesOwnHeroBar\(kindAt\(p\)\)\) return false;/.test(cur) && /heroBelowBar: curated\.length > 0 && (?:\(cross\.has\(curated\[0\]!\.url\) \|\| (?:refused\(curated\[0\]!\.url\) \|\| )?\()?verdictOf\(curated\[0\]!\) != null && \(!passesOwnHeroBar\(heroOf\(curated\[0\]!\)\) \|\| heroView !== null\)/.test(cur));
check("generátor: mérce alatt a település képe, ha az sincs: alap hős (ownHeroBelowBar)",
  /\|\| photoSet\.heroBelowBar\) && !opts\.archetype/.test(gen) && /photoSet\.heroBelowBar && photos\.length > 0 && !townPhoto \? \{ ownHeroBelowBar: true \}/.test(gen));
check("település-létra: a saját nyitókép a mércével marad (passesOwnHeroBar)", /ownHeroStays = Boolean\(v && passesOwnHeroBar\(v\)/.test(th) || (/if \(!\(v && passesOwnHeroBar\(v\) && \(v\.quality\?\.long \?\? 0\) >= OWN_HERO_MIN_PX\)\) return false;/.test(th) && /await ownHeroKeepsOpening\(first\.url\)/.test(th)));
check("megjelenítés: ownHeroBelowBar + nincs településkép → alap hős elöl, a saját képek utána",
  /const belowBar = data\.ownHeroBelowBar === true && !data\.townPhoto;/.test(ren) && /photos: \[hero, \.\.\.data\.photos\]/.test(ren));
check("frissítő: ugyanaz a létra, a jel lekerül", /if \(c\.heroBelowBar && !sdb\.townPhoto( && !keep(?:Hero|Live))?\)/.test(ref) && /weakOwnHero: _w/.test(ref));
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
check("a nézet-szabály a párát is kéri (ownHeroViewWhy → hazyHeroWhy), a gyorsítótár verziózott", /await hazyHeroWhy\(buf\)/.test(fit) && /OWN_HERO_VIEW_RULES = [2-9];/.test(fit) && /\$\{HAZE_LC90_MIN\}/.test(fit));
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

// ⑤ THE APPEAL (owner 12-02: „nagyon gagyi lett a főkép”, 24 marks): a dull scene or an unattractive photograph never
// opens; among the passing photos the most inviting one does (aesthetic + inviting-scene mass), not the portal's first.
console.log("⑤ a vonzerő");
const labelEmb = (label: string): number[] => (APPEAL_LABELS as unknown as { labels: { label: string; embed: number[] }[] }).labels.find((l) => l.label === label)!.embed;
const wall = appealOfEmbedding(labelEmb("the plain wall of a house"));
const terrace = appealOfEmbedding(labelEmb("a cozy terrace with garden furniture"));
check(`„a ház csupasz fala” → gagyi jelenet (≥ ${APPEAL_DULL_MAX})`, wall.dull >= APPEAL_DULL_MAX && /gagyi/.test(appealWhy(wall) ?? ""), wall);
check("„hangulatos terasz kerti bútorral” → nem gagyi", terrace.dull < APPEAL_DULL_MAX, terrace);
// THE VIEW FROM THE PORCH (owner's mark 12-03, Mandala: a porch railing over the lawn, the lodging not in the picture —
// it ranked first by aesthetics): the porch-view scene counts as dull, so such a photo ranks below the lodging's own scenes
const porch = appealOfEmbedding(labelEmb("a garden seen from a porch"));
const rail = appealOfEmbedding(labelEmb("balusters of a porch railing in front of a garden"));
check("„kert a tornácról nézve” / „tornác-korlát a kert előtt” → gagyi jelenet (a szállás nem látszik)", porch.dull >= APPEAL_DULL_MAX && rail.dull >= APPEAL_DULL_MAX, { porch, rail });
check("a vonzerő-gyorsítótár új címkekészlettel újramér (APPEAL_RULES ≥ 3, HERO_BAR_RULES ≥ 6)", APPEAL_RULES >= 3 && /HERO_BAR_RULES = ([6-9]|\d\d);/.test(readFileSync("src/generator/mockRefresh.ts", "utf8")));
check(`esztétika ${APPEAL_AES_MIN} alatt → NEM, „kevéssé vonzó”`, /kevéssé vonzó/.test(appealWhy({ aes: APPEAL_AES_MIN - 0.3, wow: 1, dull: 0, top: "x" }) ?? ""));
check("esztétika a küszöbön, nem gagyi → mehet", appealWhy({ aes: APPEAL_AES_MIN + 0.1, wow: 1, dull: 0, top: "x" }) === null);
check("nincs mérés (nincs modell) → nincs állítás", appealWhy(null) === null);
check("a rangsor: jobb esztétika előbb, a hívogató jelenet fél súllyal", appealRank({ aes: 6.6, wow: 0, dull: 0, top: "" }) > appealRank({ aes: 6.2, wow: 0.6, dull: 0, top: "" }) && appealRank({ aes: 6.2, wow: 1, dull: 0, top: "" }) > appealRank({ aes: 6.4, wow: 0, dull: 0, top: "" }));
const curate = readFileSync("src/generator/photoCurate.ts", "utf8");
check("a nézet-szabály a vonzerőt is kéri (ownHeroViewWhy → appealWhy), a gyorsítótár verziózott", /appealWhy\(await appealOfBuffer\(buf\)\)/.test(fit) && /a\$\{APPEAL_RULES\}/.test(fit));
check("a választó a vonzerő szerint rangsorol, a kolléga kézi választása marad", /appealRank\(a\)/.test(curate) && /colleaguePin/.test(curate) && !/byScore/.test(curate));
check("a várakozó tervek újranézik (HERO_BAR_RULES ≥ 5)", /HERO_BAR_RULES = [5-9];/.test(readFileSync("src/generator/mockRefresh.ts", "utf8")));
const mr = readFileSync("src/generator/mockRefresh.ts", "utf8");
check("a tulaj lapján lévő ajánlatot az újranézés nem veszi le (csak a jelölt / nem lapon lévő terv renderelődik újra)",
  /if \(why && r\.onPage\) \{/.test(mr) && /ON_PAGE_UNMARKED_SQL\.as\("onPage"\)/.test(mr) && /fix_mark fm/.test(mr));
check("a tulaj által jóváhagyott (Mehet), sorban álló ajánlat terveit a hős-újranézés nem jelöli — az elavult jóváhagyásút igen",
  /\.where\(OFFER_OWNER_APPROVED_SQL, "=", false\)/.test(mr) && /d\.status = 'queued' and d\.note like \$\{OWNER_APPROVED_ROW_NOTE/.test(mr)
  // the page writes the same note: a literal, or (since 12-09) the shared constant of the same value (sharedContactGate)
  && (readFileSync("src/console/approvalQueue.ts", "utf8").includes(`const APPROVED_NOTE = "${OWNER_APPROVED_ROW_NOTE}"`)
    || (readFileSync("src/console/approvalQueue.ts", "utf8").includes("const APPROVED_NOTE = OWNER_APPROVED_NOTE;") && OWNER_APPROVED_NOTE === OWNER_APPROVED_ROW_NOTE)));
check("vonzerő-okok felismerése (a régi szabályok okai nem)", isAppealWhy("gagyi, semmitmondó látvány (x; 0.95 ≥ 0.8)") && isAppealWhy("kevéssé vonzó fotó (esztétika 4.20 < 4.5)") && isAppealWhy("van vonzóbb saját kép (6.80 > 6.10)") && !isAppealWhy("sötét (fényerő 70)") && !isAppealWhy("rossz kivágás: a mobil-nézet fókusza 20 → 50"));

if (failures) {
  console.error(`\n⛔ own-hero-bar-check: ${failures} bukás.`);
  process.exit(1);
}
console.log("\n✅ own-hero-bar-check: saját kép csak kívülről, világosan, élesen, fátyol nélkül, vonzó látványként nyit, a legvonzóbb előbb; különben a település képe vagy az alap hős.");
