// stock-fill-check — the mock's stock illustrations (owner rulings 2026-11-07, plan
// assets/design-refs/tenant-site/stock-fill/, engine/stock.ts) keep every hard rule:
//
//   ① stock ONLY in the gallery and on room cards — never the hero, about, band or contact picture;
//   ② never a STORED photo — the live photo policy, the tenant asset store and the uploader's
//      md5/dHash bar all refuse it; the render-time fill shows on the live / trial page too, with
//      the same sample note (owner 2026-11-16: „Ki mondta, hogy vegye ki bárki is a teszt fotókat!?”);
//   ③ nothing on the page claims anything about it (alt „Illusztráció”, no subject/bedroom);
//   ④ it never enters the stored photo list (the counts stay the lodging's own);
//   ⑤ deterministic per lead, no picture twice; the gallery's own photos come first;
//   ⑥ a lead with NO own photo gets the typographic hero over a regional landscape, no empty
//      „about” frame — and no stock interior as its cover;
//   ⑨ …unless it has a TOWN photo (owner „C” 2026-11-09, ADR-0436, plan
//      assets/design-refs/tenant-site/varos-hero/): then the town is the hero, credited at the
//      foot, the gallery is filled, one sample note sits under it — on the live page as well (owner 11-16).
//
//   npx tsx scripts/stock-fill-check.mts        (exit 1 on any failure)

import { readFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import type { Photo, Recipe, SiteData } from "../src/engine/recipe.js";
import { isLiveSafePhoto, applyLivePhotoPolicy } from "../src/engine/photoPolicy.js";
import { renderSite } from "../src/engine/render.js";
import { namesTown, pickGeoPhoto, type CommonsInfo } from "../src/generator/townPhoto.js";
import {
  STOCK_GALLERY_MIN,
  isStockBytes,
  isStockDhash,
  isStockPhoto,
  RETIRED_KINDS,
  landscapeCategory,
  stockBaseHero,
  stockGallery,
  stockGalleryCategories,
  libraryLicence,
  stockLibrary,
  stockStyle,
} from "../src/engine/stock.js";
import { TEMPLATES } from "../src/engine/templates.js";
import { dHashFromBuffer } from "../src/generator/photoHash.js";
import { StockAssetRefused, getAssetStore } from "../src/tenant/assetStore.js";
import { extractImageRefs } from "../src/outreach/mockPhotoHealth.js";

let failed = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failed++;
    console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 400)}`}`);
  }
}

const own = (i: number, extra: Partial<Photo> = {}): Photo => ({
  url: `https://stock-check.test/own-${i}.jpg`,
  alt: `Saját fotó ${i}`,
  provenance: "portal",
  subject: i === 0 ? "exterior" : "interior",
  bedroom: false,
  ...extra,
});

function lead(n: number, over: Partial<SiteData> = {}): SiteData {
  return {
    name: "Nyugalom Vendégház",
    tagline: "Csend a domb alatt",
    intro: "Csendes utca végén álló vendégház, saját udvarral és árnyas kerttel.",
    highlights: ["Saját parkoló az udvarban", "Kutyabarát szállás"],
    photos: Array.from({ length: n }, (_, i) => own(i)),
    contact: { email: "a@b.hu", phone: "+36 30 111 2222", address: "Fő utca 12." },
    place: { city: "Köveskál", country: "HU" },
    stockSeed: "0f8b1c2e-0000-4000-8000-000000000001",
    ...over,
  } as SiteData;
}
const recipe = (t: string): Recipe => ({ template: t, skin: "", archetype: "stacked", sections: [] });

const STOCK_RE = /\/assets\/stock\/[a-z-]+\/[a-z0-9-]+\.jpg/g;
/** The page without the gallery modules, the room cards and the lightbox list — where stock may NOT be. */
function outsideAllowed(html: string): string {
  let out = html.replace(/<script type="application\/json" data-cit-photos>[\s\S]*?<\/script>/g, "");
  // Room cards (roomShell) and their details; the gallery module containers.
  for (const marker of ['data-cit-module="gallery"', 'data-cit-module="rooms"', "cit-room__open", "cit-rmore"]) {
    let i = out.indexOf(marker);
    while (i >= 0) {
      const open = out.lastIndexOf("<", i);
      const tag = /^<([a-z0-9]+)/i.exec(out.slice(open))?.[1] ?? "div";
      // Cut to the matching close tag (depth-counted).
      let depth = 0;
      const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
      re.lastIndex = open;
      let end = out.length;
      for (let m = re.exec(out); m; m = re.exec(out)) {
        depth += m[1] ? -1 : 1;
        if (depth === 0) {
          end = m.index + m[0].length;
          break;
        }
      }
      out = out.slice(0, open) + out.slice(end);
      i = out.indexOf(marker);
    }
  }
  return out;
}
/** The page's opening picture: the first image in the body (an <img> or a background-image). */
const heroSrc = (html: string): string | null => {
  const body = html.slice(Math.max(0, html.indexOf("<body")));
  const tagged = /data-cit-hero-img[^>]*\bsrc="([^"]+)"/.exec(body)?.[1];
  if (tagged) return tagged;
  const m = /<img[^>]*\bsrc="([^"]+)"|background-image:\s*url\(['"]?([^'")]+)/.exec(body);
  return m ? (m[1] ?? m[2] ?? null) : null;
};
const jsonLdImages = (html: string): string[] => {
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return [];
  const imgs = (m[1]!.match(/"image":\s*\[[^\]]*\]|"image":\s*"[^"]*"/g) ?? []).join(" ");
  return imgs.match(/https?:[^"]+|\/assets\/[^"]+/g) ?? [];
};

console.log("① library + manifest");
const lib = stockLibrary();
check("a manifest legalább 70 képet sorol", lib.length >= 70, lib.length);
const cats = new Set(lib.map((e) => e.category));
for (const c of ["bedroom-rustic", "bedroom-modern", "bathroom", "kitchen", "living", "terrace", "breakfast", "landscape-balaton", "landscape-plain", "landscape-village", "landscape-coast", "landscape-mountain"])
  check(`kategória megvan: ${c}`, cats.has(c as never));
const manifest = JSON.parse(readFileSync("public/assets/stock/manifest.json", "utf8")).images as { file: string; author: string | null; license: string; sourceUrl: string; bytes: number }[];
// Pexels, or (ADR-0519, the base-hero landscapes) Wikimedia Commons — CC0 / public domain, or (12-05 owner test) CC BY / BY-SA
// only when marked attributionRequired with its licence link (the page prints the credit; the switch keeps it off prod) — never NC / ND
check("minden képnek van szerzője, licence és forrás-URL-je (Pexels, Pixabay, vagy Commons CC0 / közkincs, vagy CC BY / BY-SA szerzői-sor jelöléssel)", manifest.every((e) => {
  const x = e as { pageUrl?: string; attributionRequired?: boolean; licenseUrl?: string };
  if (!e.author || !e.license) return false;
  if (e.sourceUrl.startsWith("https://images.pexels.com/")) return true;
  // the Pixabay fallback (12-10, coordinator): a pixabay.com page, the Pixabay Content License, no credit line
  if (/^https:\/\/pixabay\.com\//.test(x.pageUrl ?? "")) return /^https:\/\/(cdn\.)?pixabay\.com\//.test(e.sourceUrl) && e.license === "Pixabay Content License" && libraryLicence(e.license) === "free" && !x.attributionRequired;
  if (!e.sourceUrl.startsWith("https://upload.wikimedia.org/") || !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(x.pageUrl ?? "")) return false;
  const kind = libraryLicence(e.license);
  return kind === "free" ? !x.attributionRequired : kind === "attribution" && x.attributionRequired === true && !!x.licenseUrl;
}));
// 12-02 (owner, ADR-0543): the forest hill is a retired kind — none of its pictures in the library, none on disk
check("az erdős domb fajta kivezetve: egy képe sincs a könyvtárban", RETIRED_KINDS.has("landscape-hills") && !lib.some((e) => e.category === "landscape-hills") && !manifest.some((e) => e.file.startsWith("landscape-hills/")));
check("minden kép ≤ 260 KB", manifest.every((e) => e.bytes <= 260_000), manifest.filter((e) => e.bytes > 260_000).map((e) => e.file));

console.log("② style / categories / region");
check("vendégház → rusztikus", stockStyle(lead(2)) === "rustic");
check("„Strand Apartman Keszthely” → modern", stockStyle(lead(2, { name: "Strand Apartman Keszthely" })) === "modern");
check("név nélküli típus, apartman-kiadás → modern", stockStyle(lead(2, { name: "Napfény", sampleUnitKind: "apartments" })) === "modern");
check("reggeli-kép CSAK forrás-jelre", !stockGalleryCategories(lead(1), true).includes("breakfast"));
check("„házi reggeli” → reggeli-kép jöhet", stockGalleryCategories(lead(1, { highlights: ["Házi reggeli a tornácon"] }), true).includes("breakfast"));
check("saját hálókép van → a galéria nem kér stock hálót", !stockGalleryCategories(lead(1), false).some((c) => c.startsWith("bedroom")));
check("Köveskál → domb- és erdővidék", landscapeCategory(lead(0)) === "landscape-upland");
check("hegyvidéki lead (Köveskál): nincs alap hős — más fajta tájképe sem lép a kivezetett domb helyére", stockBaseHero(lead(0), "x") === undefined);
check("Balatonfüred → Balaton", landscapeCategory(lead(0, { place: { city: "Balatonfüred" } })) === "landscape-balaton");
check("Hortobágy → alföld", landscapeCategory(lead(0, { place: { city: "Hortobágy" } })) === "landscape-plain");
check("ismeretlen falu → általános vidék", landscapeCategory(lead(0, { place: { city: "Kisapáti" } })) === "landscape-village");

console.log("③ gallery fill rules");
const g2 = stockGallery(lead(2), true, "Illusztráció");
check(`2 saját kép → ${STOCK_GALLERY_MIN - 2} illusztráció`, g2.length === STOCK_GALLERY_MIN - 2, g2.length);
check("az illusztráció jelölt: stock + generated + alt „Illusztráció”, subject/bedroom nélkül", g2.every((p) => p.stock && p.provenance === "generated" && p.alt === "Illusztráció" && p.subject === undefined && p.bedroom === undefined));
check("0 saját kép → nincs galéria-illusztráció (a stock nem lehet borító)", stockGallery(lead(0), true, "x").length === 0);
check(`${STOCK_GALLERY_MIN} saját kép → nincs illusztráció`, stockGallery(lead(STOCK_GALLERY_MIN), true, "x").length === 0);
check("determinisztikus (ugyanaz a lead → ugyanazok a képek)", JSON.stringify(stockGallery(lead(2), true, "x")) === JSON.stringify(stockGallery(lead(2), true, "x")));
{
  // 12-03 render gate „ugyanaz a kép 2 helyen (rooms, gallery)”: a picture the room cards / windows show is never picked again.
  const all = stockGallery(lead(2), true, "x");
  const taken = all.slice(0, 2).map((p) => p.url);
  const g = stockGallery(lead(2), true, "x", 0, false, taken);
  check("a kártyán / ablakban álló illusztráció a galériában nem jön újra", g.length === all.length && !g.some((p) => taken.includes(p.url)), g.map((p) => p.url));
}
check("másik lead → más sorrend", JSON.stringify(stockGallery(lead(2), true, "x")) !== JSON.stringify(stockGallery(lead(2, { stockSeed: "another-lead" }), true, "x")));

console.log("④ rendered mock, every template — stock only in the gallery and on room cards");
for (const t of Object.keys(TEMPLATES)) {
  const d = lead(2);
  const html = renderSite(recipe(t), d, { phase: "mock" });
  const all = html.match(STOCK_RE) ?? [];
  const leak = outsideAllowed(html).match(STOCK_RE) ?? [];
  const hero = heroSrc(html);
  check(`${t}: van illusztráció a lapon`, all.length > 0, all.length);
  check(`${t}: illusztráció CSAK galériában / szobakártyán`, leak.length === 0, leak);
  check(`${t}: a hero a saját kép`, !hero || !hero.includes("/assets/stock/"), hero);
  check(`${t}: a JSON-LD image-ben nincs illusztráció`, !jsonLdImages(html).some((u) => u.includes("/assets/stock/")));
  check(`${t}: a tárolt photos érintetlen (2 saját)`, d.photos.length === 2 && !d.photos.some((p) => isStockPhoto(p)));
  // Each picture once on the page (the lightbox list repeats the gallery by design).
  const visible = html.replace(/<script type="application\/json" data-cit-photos>[\s\S]*?<\/script>/g, "");
  const imgSrcs = [...visible.matchAll(/<img[^>]*\bsrc="(\/assets\/stock\/[^"]+)"/g)].map((m) => m[1]!);
  const counts = new Map<string, number>();
  for (const u of imgSrcs) counts.set(u, (counts.get(u) ?? 0) + 1);
  const dup = [...counts].filter(([, n]) => n > 1);
  // Templates that repeat their own gallery (a marquee/loop) double every picture alike; a
  // DIFFERENT picture appearing twice in one place would be the defect — so the rule is: no stock
  // picture more often than the lodging's own first gallery photo.
  const ownRepeat = (visible.match(/https:\/\/stock-check\.test\/own-1\.jpg/g) ?? []).length || 1;
  check(`${t}: nincs ismétlődő illusztráció`, dup.every(([, n]) => n <= ownRepeat), dup);
}

console.log("⑤ own photos lead the gallery (galleryOrder templates)");
{
  // 3 own photos: #0 is the hero, #1 the about picture, #2 is seen nowhere else → it opens the gallery.
  const html = renderSite(recipe("wordmark-grow"), lead(3), { phase: "mock" });
  const gal = /data-cit-module="gallery"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  const firstStock = gal.search(/\/assets\/stock\//);
  const unseen = gal.indexOf("stock-check.test/own-2");
  check("wordmark-grow: a még nem látott saját kép a galéria elején, előbb mint az illusztráció", unseen >= 0 && firstStock > unseen, { unseen, firstStock });
}

console.log("⑥ no own photo, no town picture → the BASE HERO (owner 2026-11-29, ADR-0519): a landscape of the kind, „MINTA”, no empty about frame");
{
  // (Zirc — the Bakony, with its coordinate: since 12-03 the base hero is of the lead's landscape unit; since 12-04 a townscape
  // opens only its own settlement; since 12-06 only an EXCELLENT landscape opens (the CLIP probe) — the Bakony's two CC0
  // forest views pass it, the Mátra's no longer do; since 12-08 (rules 12) only a landscape the hero judge + the defect scan
  // passed opens — the Bakony's views did not; the lead moved to Lovinac in Lika-Velebit, whose CC0 Velebit view passed)
  const html = renderSite(recipe("wordmark-grow"), lead(0, { place: { city: "Lovinac", country: "HR" }, geo: { lat: 44.363, lon: 15.531 } }), { phase: "mock" });
  check("alap hős: a nyitókép a táj könyvtári képe (Lovinac → Lika-Velebit), MINTA-jelöléssel", /data-cit-hero-img data-cit-sample="1" src="\/assets\/stock\/landscape-(?:upland|mountain)\//.test(html));
  check("az alap hős tájkép, nem belső tér", !/data-cit-hero-img[^>]*src="\/assets\/stock\/(?:bedroom|bathroom|kitchen|living|terrace|breakfast)/.test(html));
  check("a név a heróban", /<h1[^>]*>[\s\S]{0,200}Nyugalom Vendégház/.test(html));
  check("nincs „rólunk” kép: az alap hős csak nyitókép (nem kerül más képhelyre)", !/class="w-fig"[^>]*>[\s\S]{0,200}\/assets\/stock\/landscape-/.test(html));
  check("a szobakártya hálószoba-illusztrációt visel", /alt="Illusztráció — [^"]+"[^>]*>|src="\/assets\/stock\/bedroom-/.test(html));
  // ADR-0519 ⑦ (blind run 11-29: 5 pictures on such a page): it fills like a town page — MINTA gallery, the landscape not again
  const gal = /data-cit-module="gallery"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
  check("az alap hősös lap településlapként töltődik: MINTA-illusztrációk a galériában, a táj nincs köztük", /\/assets\/stock\//.test(gal) && !/\/assets\/stock\/landscape-/.test(gal));
  check("egyetlen üres ikonos képkeret sincs a lapon (cit-fill)", !html.includes('class="cit-fill"'), (html.match(/class="cit-fill" role="img" aria-label="[^"]*"/g) ?? []).slice(0, 3));
}

console.log("⑦ never stored as the lodging's photo; the sample fill shows live too (owner 2026-11-16)");
{
  const stockPhoto: Photo = { url: "/assets/stock/bathroom/bathroom-7005268.jpg", alt: "x", provenance: "generated", stock: true };
  const flagless: Photo = { url: "https://citoviso.com/assets/stock/bathroom/bathroom-7005268.jpg", alt: "x", provenance: "owner" };
  check("isLiveSafePhoto: stock → NEM, nyilatkozattal sem", !isLiveSafePhoto(stockPhoto, true));
  check("isLiveSafePhoto: jelző nélkül, URL alapján is NEM", !isLiveSafePhoto(flagless, true));
  const d = lead(2, { photos: [own(0), stockPhoto, own(1)], rooms: [{ name: "1. szoba", photo: stockPhoto }] });
  const pol = applyLivePhotoPolicy(d, true);
  check("applyLivePhotoPolicy: a stock kikerül a galériából és a szobáról", !pol.photos.some(isStockPhoto) && !pol.rooms?.[0]?.photo);
  for (const t of ["parallax", "gate-opening", "wordmark-grow"]) {
    const live = renderSite(recipe(t), lead(2, { photos: [own(0), stockPhoto, own(1)] }), { phase: "live" });
    check(`${t} LIVE: a tárolt stock nem hero`, !(heroSrc(live) ?? "").includes("/assets/stock/"), heroSrc(live));
    check(`${t} LIVE: a mintakép a galériában, a minta-felirattal`, /\/assets\/stock\//.test(live) && live.split("Néhány kép minta: a helyükre a szállás saját fotói kerülnek.").length === 2);
  }
  const mockWithStored = renderSite(recipe("parallax"), lead(2, { photos: [stockPhoto, own(0), own(1)] }), { phase: "mock" });
  check("egy tárolt stock-kép a MOCKON sem lehet hero", !(heroSrc(mockWithStored) ?? "").includes("/assets/stock/"));
}

console.log("⑧ uploader / asset store bar");
{
  const file = path.join("public/assets/stock", lib[0]!.file);
  const buf = readFileSync(file);
  check("a könyvtári fájl bájtra → tiltott (md5)", isStockBytes(buf));
  const reenc = await sharp(buf).resize(1200).jpeg({ quality: 70 }).toBuffer();
  check("átméretezett, újrakódolt másolat → tiltott (dHash)", isStockDhash(await dHashFromBuffer(reenc)));
  const other = await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 30, g: 120, b: 60 } } })
    .composite([{ input: Buffer.from('<svg width="800" height="600"><circle cx="300" cy="260" r="180" fill="white"/></svg>') }])
    .jpeg()
    .toBuffer();
  check("egy saját (nem könyvtári) kép → átmegy", !isStockBytes(other) && !isStockDhash(await dHashFromBuffer(other)));
  let refused = false;
  try {
    await getAssetStore().save("stock-fill-check", "jpg", buf);
  } catch (e) {
    refused = e instanceof StockAssetRefused;
  }
  check("assetStore.save: a könyvtári fájlt NEM menti (StockAssetRefused)", refused);
  // Every library file, not just the first: md5 + own dHash.
  const misses: string[] = [];
  for (const e of lib) {
    const b = readFileSync(path.join("public/assets/stock", e.file));
    if (!isStockBytes(b) || !isStockDhash(await dHashFromBuffer(b))) misses.push(e.file);
  }
  check("a könyvtár MINDEN fájlja a tiltólistán", misses.length === 0, misses);
}

console.log("⑨ no own photo + town photo → the town is the hero, credited; one sample note");
{
  const town = {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/x/xx/Koveskal.jpg/1600px-Koveskal.jpg",
    city: "Köveskál",
    pageUrl: "https://commons.wikimedia.org/wiki/File:Koveskal.jpg",
    author: "Teszt Fotós",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
  };
  const NOTE = "Néhány kép minta: a helyükre a szállás saját fotói kerülnek.";
  for (const t of ["parallax", "gate-opening", "wordmark-grow"]) {
    const d = lead(0, { townPhoto: town });
    const html = renderSite(recipe(t), d, { phase: "mock" });
    const gal = /data-cit-module="gallery"/.test(html);
    check(`${t}: a hero a település fotója`, (heroSrc(html) ?? "").includes("Koveskal.jpg") || (t === "wordmark-grow" && html.includes("Koveskal.jpg") && !html.includes("w-hero--type")), heroSrc(html));
    check(`${t}: forrásmegjelölés (szerző, Wikimedia Commons, licenc) a lap alján`, /class="cit-town-credit"[^>]*>[^<]*Köveskál[\s\S]*?Teszt Fotós<\/a>, Wikimedia Commons, <a[^>]*>CC BY-SA 4\.0<\/a><\/p>/.test(html));
    check(`${t}: a galériában mintakép`, gal && /\/assets\/stock\//.test(html));
    check(`${t}: EGY minta-felirat, a galéria után`, html.split(NOTE).length === 2 && html.indexOf(NOTE) > html.indexOf('data-cit-module="gallery"'));
    check(`${t}: a tárolt photos érintetlen (üres)`, d.photos.length === 0);
    check(`${t}: a kapu nem „kép nélküli”-nek látja (a településfotó kép-hivatkozás)`, extractImageRefs(html).some((r) => r.url.includes("Koveskal.jpg")));
    const live = renderSite(recipe(t), d, { phase: "live" });
    check(`${t} LIVE: a településfotó, a forrás-sor és a minta-felirat is ott van (tulaj 11-16)`, live.includes("Koveskal.jpg") && live.includes("cit-town-credit") && live.split("Néhány kép minta: a helyükre a szállás saját fotói kerülnek.").length === 2);
  }
  // Plan kepnelkuli-hero ⑨ (ADR-0479, 2026-11-25): a few-photo lead's stored town photo means the generator
  // judged its own first photo no outside view — the town opens the page, the own photos follow, each once,
  // credited. (Before 2026-11-25 the generator stored a town photo only for a lead with no own photo.)
  const own2 = renderSite(recipe("parallax"), lead(2, { townPhoto: town }), { phase: "mock" });
  check("kevés saját képnél a tárolt településfotó a hero, forrásmegjelöléssel", (heroSrc(own2) ?? "").includes("Koveskal.jpg") && own2.includes("cit-town-credit"));
  check("…és a saját képek is a lapon maradnak", own2.includes("own-1") || own2.includes("own1") || extractImageRefs(own2).length >= 3);
  // Without a stored town photo the own photo stays the hero (the generator's choice for an outside view).
  const own3 = renderSite(recipe("parallax"), lead(2), { phase: "mock" });
  check("településfotó nélkül a saját kép a hero", !own3.includes("Koveskal.jpg") && !own3.includes("cit-town-credit"));
  // 1–5 own photos: the stock is clean, so the same one note marks it.
  const thin = renderSite(recipe("parallax"), lead(2), { phase: "mock" });
  check("1–5 saját képnél is EGY minta-felirat a galéria alatt", thin.split(NOTE).length === 2);
  check("0 kép, településfotó nélkül: marad a betűs hero (2026-11-07)", renderSite(recipe("wordmark-grow"), lead(0), { phase: "mock" }).includes("w-hero--type"));
}

console.log("⑩ the replaced (watermarked) set stays on the uploader's blocklist");
{
  const m = JSON.parse(readFileSync("public/assets/stock/manifest.json", "utf8")) as { retired?: { md5: string; dhash: string }[] };
  const retired = m.retired ?? [];
  check("a manifest őrzi a lecserélt fájlok ujjlenyomatát", retired.length > 0, retired.length);
  check("egy lecserélt fájl dHash-e tiltott", retired.length > 0 && isStockDhash(retired[0]!.dhash));
}

console.log("⑪ the geosearch town photo must NAME the lead's town — never the next village (2026-11-19)");
{
  const hit = (title: string, meta: Record<string, string> = {}): CommonsInfo => ({
    title: `File:${title}`,
    width: 1920,
    height: 1080,
    mime: "image/jpeg",
    thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/x/xx/${encodeURIComponent(title)}/1600px-x.jpg`,
    descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
    extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: "Teszt" }, ...Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, { value: v }])) },
  });
  // The three measured cases: the nearest geotagged photo named the NEXT village.
  check("Ordacsehi: a lengyeltóti fotó nem az övé", pickGeoPhoto([hit("Lengyeltóti, 8693 Hungary - panoramio.jpg", { Categories: "Lengyeltóti" })], "Ordacsehi") === null);
  check("Jásd: a szápári fotó nem az övé", pickGeoPhoto([hit("Szápár, Veszprém County.jpg", { ImageDescription: "Szápár látképe" })], "Jásd") === null);
  check("Tés: a bakonynánai fotó nem az övé", pickGeoPhoto([hit("Bakonynána, Hungary - panoramio (5).jpg")], "Tés") === null);
  // …and the town's own photo, even farther down the list, is taken.
  const ord = pickGeoPhoto([hit("Lengyeltóti, 8693 Hungary - panoramio.jpg"), hit("Ordacsehi, református templom.jpg")], "Ordacsehi");
  check("Ordacsehi: a saját nevét viselő fotó jön a szomszédé helyett", (ord?.pageUrl ?? "").includes("Ordacsehi"), ord?.pageUrl);
  check("Jásd: a leírásban nevezett fotó elfogadva", pickGeoPhoto([hit("DSC_0412.jpg", { ImageDescription: "A jásdi Szent Anna-kápolna" })], "Jásd") !== null);
  check("Tés: a kategóriában nevezett fotó elfogadva", pickGeoPhoto([hit("IMG_2201.jpg", { Categories: "Tés|Windmills in Veszprém County" })], "Tés") !== null);
  check("Tés: „tési” (melléknév) a leírásban elfogadva", namesTown("A tési szélmalmok", "Tés"));
  check("Tés: a „teszt” szó nem a település", !namesTown("teszt kép", "Tés"));
  check("Recsk nem illeszkedik Mátraderecskére (szó eleje)", !namesTown("Mátraderecske, főtér", "Recsk") && !namesTown("Recsk BZmot 335", "Mátraderecske"));
  check("hosszú név ragozva elfogadva („Ordacsehiben”)", namesTown("Nyár Ordacsehiben", "Ordacsehi"));
  check("utcás település-mező: „Mátraderecske Arany János utca 66”", namesTown("Mátraderecske látkép", "Mátraderecske Arany János utca 66"));
  check("vesszős település-mező: „Pécsley, Klára-puszta”", namesTown("Pécsley, református templom", "Pécsley, Klára-puszta") && !namesTown("Pécsely, templom", "Pécsley, Klára-puszta"));
}

// ⑩ the console serves every picture the mock may use (owner 2026-11-29: empty „UZORAK” slots in the approval
//    preview on admin.citoviso.com — nginx sends /assets/ there to the console, which knew only one stock level).
{
  const { readdirSync, statSync } = await import("node:fs");
  const { consolePublicAsset } = await import("../src/console/publicAssets.js");
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const f = path.join(d, n); return statSync(f).isDirectory() ? walk(f) : [f]; });
  const pics = walk("public/assets/stock").filter((f) => /\.(jpe?g|png|webp|svg)$/i.test(f));
  const missing = pics.filter((f) => consolePublicAsset("/" + path.relative("public", f).split(path.sep).join("/")) === null);
  check(`konzol: a stock-tár minden képét kiszolgálja (${pics.length} kép, a stílusos szobatár is)`, missing.length === 0, missing.slice(0, 3).join(" · "));
  check("konzol: stock/styled/mediterranean/<fájl> kiszolgálva", consolePublicAsset("/assets/stock/styled/mediterranean/bedroom-0c9f98cb71e1.jpg") !== null);
  check("konzol: ui/ és runtime/ marad", consolePublicAsset("/assets/ui/citui.css") !== null && consolePublicAsset("/assets/runtime/x.js") !== null);
  for (const bad of ["/assets/stock/../../.env", "/assets/stock/styled/../../../package.json", "/assets/stock/%2e%2e/x.jpg", "/assets/vendor/x.js", "/assets/stock/a/b/c/d.jpg", "/assets/stock/x.jpg"])
    check(`konzol: nem szolgál ki: ${bad}`, consolePublicAsset(bad) === null);
}

console.log(failed ? `\n✗ ${failed} hiba` : "\n✓ stock-fill-check: minden rendben");
process.exit(failed ? 1 : 0);
