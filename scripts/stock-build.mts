// Builds the local stock-photo library the MOCK uses to fill missing image slots
// (owner ruling 2026-11-07: „ha már hero kép van, stock fotókkal töltsük fel a hiányzókat”).
//
//   npx tsx scripts/stock-build.mts [--authors <file.json>] [--only <category>] [--commons-only] [--refetch]
//
// Source: Pexels (Pexels License — free for commercial use, no attribution required), fetched
// straight from the images.pexels.com CDN, NO API key. Every file is:
//   ① cropped to 3:2 and scaled to 1600 px wide,
//   ② CLEAN — no watermark (owner „C”, 2026-11-09, ADR-0436, plan
//      assets/design-refs/tenant-site/varos-hero/; it overrides the 2026-11-07 burned-in
//      „MINTA” stamp). The mock marks them with ONE line under the gallery instead (render.ts).
//   ③ JPEG-encoded to ~200 KB.
// The manifest (public/assets/stock/manifest.json) records per file: source URL, page URL,
// author, licence, md5 of the published file and dHashes of the published AND the clean
// source picture. The md5/dHash list is the tenant uploader's blocklist (src/engine/stock.ts):
// a stock picture can never become a tenant asset. Fingerprints of files a rebuild replaced
// (e.g. the 2026-11-07 watermarked set) move to `retired` and stay on the blocklist.
//
// The selection below was reviewed by eye (no person, no text, no watermark, no brand, fits a
// Hungarian countryside lodging) on 2026-11-07. Re-running is idempotent per file.

import { landscapeUnitAt } from "../src/engine/landscapeUnit.js";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import { dHashFromBuffer } from "../src/generator/photoHash.js";
import { libraryLicence, RETIRED_KINDS } from "../src/engine/stock.js";
import { photoSmearWhy } from "../src/media/depthSmear.js";
import { markWater } from "./stock-water.mjs";
import { toneFix } from "./stock-hero-regions.mjs";
import { closeUpWhy, historicWorkWhy, libraryFlawWhy, markBarrenLandscapes, markDuplicateViews, markForeignSigns, markJudged, markNotExcellent, nearestSettlement, notLandscapeWhy, titledPlaceWhy, TOWNSCAPE_MIN, townscapeMass } from "./stock-hero-regions.mjs";

const ROOT = path.resolve(process.cwd(), "public/assets/stock");
const MANIFEST = path.join(ROOT, "manifest.json");
const WIDTH = 1600;
/** A library landscape's original must be at least this wide. */
// 12-10 (Production coordinator): 1280 px — the 1600 px floor was the coordinator's rule, lifted for Commons as for Pixabay;
// the frame stays 1600 × 1067
const LIBRARY_NATIVE_MIN = 1280;
const HEIGHT = 1067;
const TARGET_BYTES = 210_000;

/** Reviewed Pexels photo ids per category. */
const SELECTION: Record<string, readonly number[]> = {
  "bedroom-rustic": [14465274, 15692775, 262048, 5002329, 7765002, 1743229, 6510425, 6752295, 30708776, 5825584],
  "bedroom-modern": [19836844, 5998132, 19899089, 4177628, 5461582, 6186819, 6289053, 7031207, 12289356, 7055757, 8186507, 37192232],
  bathroom: [7005268, 7614405, 6316060, 7005460, 8089093, 30767882, 30708774, 3620234, 6957082, 35527001, 19776463, 10099090],
  kitchen: [10153052, 7167993, 4713242, 26571201, 19857237, 19345426, 7535076, 7031214],
  living: [5825398, 4846106, 12285892, 5998040, 6636320, 7746949, 7746106, 7174392, 17181934, 28345539],
  terrace: [17418139, 18023659, 32573453, 7487005, 5967865, 8559656, 26894082],
  breakfast: [38166921, 18762746, 25781659, 2930966, 18535645, 2662875, 6666647],
  "landscape-balaton": [15227988, 2091351, 29202983, 29006673, 15872275],
  "landscape-hills": [168066, 32578076, 25225795, 18312864],
  "landscape-plain": [1095831, 64102],
  "landscape-village": [20597613, 33943997],
};

/**
 * Reviewed Wikimedia Commons files per category — CC0 / public domain only (no attribution owed; the manifest still keeps
 * author and page). Owner 2026-11-29 („Meg több ilyen általános stock kép”, ADR-0519): the base hero's landscapes per
 * kind — sea coast and mountains (Croatia), Balaton, hills, plain, countryside — several each, so leads are spread.
 * Picked 2026-11-29: CC0 / PD search per kind, the local classifier's filter (no person, vehicle, lettering, dark
 * picture), then by eye on a contact sheet (a view of the land, no building close-up, no season extremes).
 */
// THE PLACE OF A LANDSCAPE (12-03, owner via the coordinator — Beregi Apartman, Tiszaújváros, opened on a hill picture from
// hundreds of km away): a library landscape opens a page only in its own landscape unit (engine/landscapeUnit.ts) and within
// the distance ceiling (engine/stock.baseHeroInReach). The picture's place: the Commons file's own GPS when it has one, else
// the place this table names (the town or landmark in the file's title / the source page). Key: the Commons title or the Pexels
// id. A landscape with no known place gets no unit tag and never opens a page (an unknown place is a far place).
const PLACES: Record<string, { country: string; lat?: number; lon?: number }> = {
  // the older library (where the source names the place)
  "15227988": { country: "HU", lat: 46.85, lon: 17.72 }, // pexels „lake-balaton”: the lake itself
  "Balaton (200922297).jpeg": { country: "HU", lat: 46.85, lon: 17.72 },
  "Brela BW 2024-10-02 17-52-04.jpg": { country: "HR", lat: 43.37, lon: 16.93 },
  "Komić and Borovnik in Velebit 20250915 HDR.jpg": { country: "HR", lat: 44.53, lon: 15.48 },
  "20250915 093011 HDR.jpg": { country: "HR" },
  "20250915 093018 HDR.jpg": { country: "HR" },
  "Vaganski vrh 20250915 160701 HDR.jpg": { country: "HR", lat: 44.53, lon: 15.51 },
  "Premuziceva staza.jpg": { country: "HR", lat: 44.78, lon: 15.0 },
  "Upper Kolpa Valley, view from Borovska gora's cliff 01.jpg": { country: "SI", lat: 45.52, lon: 14.84 },
  "Upper Kolpa Valley, view from Borovska gora's cliff 02.jpg": { country: "SI", lat: 45.52, lon: 14.84 },
  "Sveta Gora (Male Gospe), view from Osilnica.jpg": { country: "SI", lat: 45.53, lon: 14.7 },
  // 12-03 — Istria
  "Rovinj–Distant view-02.jpg": { country: "HR" },
  "Fažana 2025.jpg": { country: "HR" },
  "Vrsar–Distant view-01.jpg": { country: "HR" },
  "Rovinj–Distant view-03.jpg": { country: "HR" },
  "Croatia - Rovinj.jpg": { country: "HR", lat: 45.081, lon: 13.638 },
  "Rovinj (35366293692).jpg": { country: "HR", lat: 45.081, lon: 13.638 },
  "Poreč –Distant view- 01.jpg": { country: "HR" },
  "Rovinj, Croatia (49546907616).jpg": { country: "HR", lat: 45.081, lon: 13.638 },
  "Novigrad gore.jpg": { country: "HR", lat: 45.316, lon: 13.562 },
  "Faro di Poreč.JPG": { country: "HR", lat: 45.227, lon: 13.595 },
  // Kvarner
  "View to Vela Luka (Baška) 1.jpg": { country: "HR" },
  "Town Omišalj on Krk from Forticina.jpg": { country: "HR" },
  "Rovenska, otok Lošinj - luka.2.jpg": { country: "HR", lat: 44.535, lon: 14.505 },
  "View to Vela Luka (Baška) 2.jpg": { country: "HR" },
  "Rab kostel.jpg": { country: "HR", lat: 44.757, lon: 14.76 },
  "Veli Lošinj.2.jpg": { country: "HR", lat: 44.522, lon: 14.502 },
  "Na obrázku je panorama Loparu.jpg": { country: "HR", lat: 44.83, lon: 14.73 },
  "Baška, Croatia (Unsplash zp73rrNGoyw).jpg": { country: "HR" },
  "1 02 Lovran, first evening (27569037597).jpg": { country: "HR", lat: 45.292, lon: 14.274 },
  // Dalmatia
  "Trogir, Croatia (Unsplash).jpg": { country: "HR" },
  "Ol City of Korcula (Unsplash).jpg": { country: "HR" },
  "Primošten Croatia.jpg": { country: "HR" },
  "Kathedrale von Trogir Turmblick 03.jpg": { country: "HR", lat: 43.516, lon: 16.251 },
  "Trogir Panorama 01.jpg": { country: "HR", lat: 43.516, lon: 16.251 },
  "Otok Korčula, plaža Žrnovo.2.jpg": { country: "HR", lat: 42.94, lon: 17.11 },
  "Korčula - plaža Luka korčulanska.(2).jpg": { country: "HR", lat: 42.955, lon: 17.13 },
  "Port of Trogir.jpg": { country: "HR", lat: 43.516, lon: 16.251 },
  "Čara, otok Korčula - Čarsko polje.jpg": { country: "HR", lat: 42.94, lon: 16.92 },
  "Otok Korčula - plaža Kneže.3.jpg": { country: "HR", lat: 42.98, lon: 17.05 },
  // Balaton
  "Balatonlelle, Balaton, 95.jpg": { country: "HU", lat: 46.786, lon: 17.68 },
  "Balatonlelle, Balaton, 73.jpg": { country: "HU", lat: 46.786, lon: 17.68 },
  "Balatonlelle, Balaton, 56.jpg": { country: "HU", lat: 46.786, lon: 17.68 },
  "Balatonlelle, Balaton, 166.jpg": { country: "HU", lat: 46.786, lon: 17.68 },
  "Balatonfüred kikötő 11.jpg": { country: "HU", lat: 46.958, lon: 17.89 },
  "Balatonfüred Tihanyból.jpg": { country: "HU" },
  "Balatonfüred kikötő2.jpg": { country: "HU", lat: 46.958, lon: 17.89 },
  "Balatonfüred Vitorlás tér 5.jpg": { country: "HU", lat: 46.958, lon: 17.89 },
  // the hill country (Mátra, Börzsöny, Zemplén, Zselic) and the countryside
  "Szokolya, 20.jpg": { country: "HU", lat: 47.87, lon: 18.99 },
  "Királyrét.jpg": { country: "HU", lat: 47.89, lon: 18.98 },
  "View of Kékestető from Galyatető.jpg": { country: "HU", lat: 47.92, lon: 19.92 },
  "TV-torony Kékestető.jpg": { country: "HU", lat: 47.87, lon: 20.01 },
  "Grand Hotel Galya, view towards the Kékestető.jpg": { country: "HU", lat: 47.92, lon: 19.92 },
  "Grand Hotel Galya, view from the hotel.jpg": { country: "HU", lat: 47.92, lon: 19.92 },
  "Erdőhorváti Tokaj Hegyalja Zemplén.jpg": { country: "HU" },
  "Erdőhorváti 5.jpg": { country: "HU" },
  "Erdőhorváti.jpg": { country: "HU", lat: 48.31, lon: 21.43 },
  "Kilátás a regéci várból.jpg": { country: "HU" },
  "A Petörke-völgy látképe.jpg": { country: "HU" },
  "Castellum Hotel Hollókő, kilátás, ZOZ 2388-HDR.jpg": { country: "HU", lat: 47.996, lon: 19.592 },
  // 12-03 harvest by landscape unit (CC0, the file's own GPS): Dalmatia, the Lower Tisza, the Zala valley, the Danube plain
  "Sérénité (Croatie) (31256884181).jpg": { country: "HR", lat: 43.5899, lon: 15.9191 },
  "20250921 110825 HDR.jpg": { country: "HR", lat: 44.0064, lon: 15.0448 },
  "20250921 130459 HDR.jpg": { country: "HR", lat: 43.983, lon: 15.0991 },
  "20250919 131558 HDR.jpg": { country: "HR", lat: 44.1113, lon: 14.9356 },
  "20250921 110031 HDR.jpg": { country: "HR", lat: 44.0074, lon: 15.0443 },
  "20250922 143605 HDR.jpg": { country: "HR", lat: 43.8834, lon: 15.1696 },
  "Pogled na Danče.jpg": { country: "HR", lat: 42.6451, lon: 18.0922 },
  "20230920 094138 September 2023 in Croatia.jpg": { country: "HR", lat: 42.6425, lon: 18.1221 },
  "The hills around Dubrovnik, Croatia (28192060460).jpg": { country: "HR", lat: 42.6491, lon: 18.1117 },
  "Poppies at a lake.jpg": { country: "HU", lat: 46.1838, lon: 20.5252 },
  "Jankó Péter - Keselyű - Sió panóráma.jpg": { country: "HU", lat: 46.3332, lon: 18.8427 },
  "Zalaszentgrót, Zalaszentgróti I. számú halastó - 2019. 08. 19.jpg": { country: "HU", lat: 46.9431, lon: 17.0864 },
  // 12-04 second harvest by landscape unit (CC0): the file's own GPS, or (geo „place”) the settlement its Commons category names
  "Igrane - panoramski pogled.jpg": { country: "HR", lat: 43.196, lon: 17.139 },
  "Kasjuni Beach - Split - Croatia 2023 04.jpg": { country: "HR", lat: 43.512, lon: 16.44 },
  "Sukošan Croatia 13.jpg": { country: "HR", lat: 44.046, lon: 15.315 },
  "Zadar in 2023 08.jpg": { country: "HR", lat: 44.117, lon: 15.235 },
  "Slano.jpg": { country: "HR", lat: 42.7868, lon: 17.8805 },
  "A Secluded Cove Of Rocky limestone coast along The Šetalište Rat (Rat Peninsula Promenade), in Cavtat, Croatia, heavily shaded by overhanging Aleppo pine trees. (2016).jpg": { country: "HR", lat: 42.581, lon: 18.218 },
  "Baja, 1.jpg": { country: "HU", lat: 46.183, lon: 18.954 },
  "Duna-völgyi-főcsatorna, Baja.jpg": { country: "HU", lat: 46.183, lon: 18.954 },
  "Győr, Mosoni-Duna holtág, 21.jpg": { country: "HU", lat: 47.6995, lon: 17.6265 },
  "Győr, Mosoni-Duna holtág, 24.jpg": { country: "HU", lat: 47.6976, lon: 17.6247 },
  "Győr, Mosoni-Duna holtág, 37.jpg": { country: "HU", lat: 47.7009, lon: 17.6283 },
  "Győr, kilátás a Pinnyédi hídról, 2.jpg": { country: "HU", lat: 47.6924, lon: 17.6176 },
  "Duna Szentendre.JPG": { country: "HU", lat: 47.6706, lon: 19.0793 },
  "Bakonynána, 23.jpg": { country: "HU", lat: 47.2709, lon: 17.9808 },
  "Bakonynána, 46.jpg": { country: "HU", lat: 47.2709, lon: 17.9887 },
  "Bakonynána, 47.jpg": { country: "HU", lat: 47.2709, lon: 17.9887 },
  "Bakonynána, 48.jpg": { country: "HU", lat: 47.2709, lon: 17.9887 },
  "Balatonboglár, Balaton, 197.jpg": { country: "HU", lat: 46.7797, lon: 17.6483 },
  "Balatonboglár, Balaton, 198.jpg": { country: "HU", lat: 46.7797, lon: 17.6483 },
  "Balatonlelle, Balaton, 135.jpg": { country: "HU", lat: 46.7897, lon: 17.6868 },
  "Balatonlelle, Balaton, 140.jpg": { country: "HU", lat: 46.7955, lon: 17.7106 },
};
// FRAMING EXCEPTIONS (12-03): a source whose edge holds what a hero must not show is cut before the 3:2 frame
// (cutBottom: the share of the height dropped from the bottom), and a very wide panorama is framed on its centre
// instead of the attention point (which picks the busiest edge of a reed panorama).
const FRAME: Record<string, { cutBottom?: number; centre?: boolean }> = {
  "20230920 094138 September 2023 in Croatia.jpg": { cutBottom: 0.22 }, // road and guard rail along the bottom
  "Jankó Péter - Keselyű - Sió panóráma.jpg": { centre: true },
  "The hills around Dubrovnik, Croatia (28192060460).jpg": { centre: true },
};
type CommonsPick = string;
const COMMONS: Record<string, readonly CommonsPick[]> = {
  "landscape-coast": [
    "Antipaxos island from sea 20210603.jpg",
    "Muschelzucht in Ston.JPG",
    "Lighthouse Tajer.jpg",
    "20250921 110031 HDR.jpg",
    "Mala Proversa sur l'île de Dugi otok.jpg",
    "Brela BW 2024-10-02 17-52-04.jpg",
    // 12-03 (coordinator: the library per landscape unit) — CC0 / PD, picked by eye from a placename search
    "Rovinj–Distant view-02.jpg",
    "Fažana 2025.jpg",
    "Vrsar–Distant view-01.jpg",
    "Rovinj–Distant view-03.jpg",
    "Croatia - Rovinj.jpg",
    "Rovinj (35366293692).jpg",
    "Poreč –Distant view- 01.jpg",
    "Rovinj, Croatia (49546907616).jpg",
    "Novigrad gore.jpg",
    "Faro di Poreč.JPG",
    "View to Vela Luka (Baška) 1.jpg",
    "Town Omišalj on Krk from Forticina.jpg",
    "Rovenska, otok Lošinj - luka.2.jpg",
    "View to Vela Luka (Baška) 2.jpg",
    "Rab kostel.jpg",
    "Veli Lošinj.2.jpg",
    "Na obrázku je panorama Loparu.jpg",
    "Baška, Croatia (Unsplash zp73rrNGoyw).jpg",
    "1 02 Lovran, first evening (27569037597).jpg",
    "Trogir, Croatia (Unsplash).jpg",
    "Ol City of Korcula (Unsplash).jpg",
    "Primošten Croatia.jpg",
    "Kathedrale von Trogir Turmblick 03.jpg",
    "Trogir Panorama 01.jpg",
    "Otok Korčula, plaža Žrnovo.2.jpg",
    "Korčula - plaža Luka korčulanska.(2).jpg",
    "Port of Trogir.jpg",
    "Čara, otok Korčula - Čarsko polje.jpg",
    "Otok Korčula - plaža Kneže.3.jpg",
    // 12-03 harvest by landscape unit (CC0, own GPS)
    "Sérénité (Croatie) (31256884181).jpg",
    "20250921 110825 HDR.jpg",
    "20250921 130459 HDR.jpg",
    "20250919 131558 HDR.jpg",
    "20250922 143605 HDR.jpg",
    "Pogled na Danče.jpg",
    "20230920 094138 September 2023 in Croatia.jpg",
    "The hills around Dubrovnik, Croatia (28192060460).jpg",
    "Igrane - panoramski pogled.jpg",
    "Kasjuni Beach - Split - Croatia 2023 04.jpg",
    "Sukošan Croatia 13.jpg",
    "Zadar in 2023 08.jpg",
    "Slano.jpg",
    "A Secluded Cove Of Rocky limestone coast along The Šetalište Rat (Rat Peninsula Promenade), in Cavtat, Croatia, heavily shaded by overhanging Aleppo pine trees. (2016).jpg",
  ],
  "landscape-mountain": [
    "Komić and Borovnik in Velebit 20250915 HDR.jpg",
    "20250915 093011 HDR.jpg",
    "20250915 093018 HDR.jpg",
    "Vaganski vrh 20250915 160701 HDR.jpg",
    "Premuziceva staza.jpg",
    "Upper Kolpa Valley, view from Borovska gora's cliff 01.jpg",
    "Upper Kolpa Valley, view from Borovska gora's cliff 02.jpg",
    "Sveta Gora (Male Gospe), view from Osilnica.jpg",
  ],
  "landscape-balaton": [
    // 12-05: the open lake from the south shore, no town in the frame (CC0, unit harvest by GPS) — the Balaton had no neutral opening picture left
    "Balatonboglár, Balaton, 197.jpg",
    "Balatonboglár, Balaton, 198.jpg",
    "Balatonlelle, Balaton, 135.jpg",
    "Balatonlelle, Balaton, 140.jpg",
    "Balaton (200922297).jpeg",
    "Mountain in the Badacsony mountain range.jpg",
    "Balatonlelle, Balaton, 95.jpg",
    "Balatonlelle, Balaton, 73.jpg",
    "Balatonlelle, Balaton, 56.jpg",
    "Balatonlelle, Balaton, 166.jpg",
    "Balatonfüred kikötő 11.jpg",
    "Balatonfüred Tihanyból.jpg",
    "Balatonfüred kikötő2.jpg",
    "Balatonfüred Vitorlás tér 5.jpg",
  ],
  "landscape-hills": ["Háromhuta, Óhuta látképe.JPG", "Háromhuta, Pálos-forrás 01.JPG"],
  "landscape-upland": [
    // 12-06: the Bakony (no library picture, 14 plans waiting) — the Gaja gorge forest at Bakonynána (CC0, unit harvest by GPS)
    "Bakonynána, 23.jpg",
    "Bakonynána, 46.jpg",
    "Bakonynána, 47.jpg",
    "Bakonynána, 48.jpg",
    "Szokolya, 20.jpg",
    "Királyrét.jpg",
    "View of Kékestető from Galyatető.jpg",
    "TV-torony Kékestető.jpg",
    "Grand Hotel Galya, view towards the Kékestető.jpg",
    "Grand Hotel Galya, view from the hotel.jpg",
    "Erdőhorváti Tokaj Hegyalja Zemplén.jpg",
    "Erdőhorváti 5.jpg",
    "Erdőhorváti.jpg",
    "Kilátás a regéci várból.jpg",
    "A Petörke-völgy látképe.jpg",
  ],
  "landscape-plain": ["Hungary In Tisza (170600219).jpeg", "Poppies at a lake.jpg", "Jankó Péter - Keselyű - Sió panóráma.jpg", "Zalaszentgrót, Zalaszentgróti I. számú halastó - 2019. 08. 19.jpg", "Baja, 1.jpg", "Duna-völgyi-főcsatorna, Baja.jpg", "Győr, Mosoni-Duna holtág, 21.jpg", "Győr, Mosoni-Duna holtág, 24.jpg", "Győr, Mosoni-Duna holtág, 37.jpg", "Győr, kilátás a Pinnyédi hídról, 2.jpg", "Duna Szentendre.JPG"],
  "landscape-village": ["SZENTENDRE-SKANZEN001.JPG", "SZENTENDRE-SKANZEN004.JPG", "Vineyard in Hrvatsko Zagorje 2013.jpg", "Castellum Hotel Hollókő, kilátás, ZOZ 2388-HDR.jpg"],
};

// OWNER-REFUSED LANDSCAPES (12-03 — the coordinator took 51 offers off the owner's page at the owner's word: „ez egy nagyon
// komoly strukturális hiba”; note „FŐKÉP: ismétlődő, régióhoz nem illő stock tájkép”): these never open a page again, with
// or without the landscape-unit rule (StockEntry.heroBarren — the base hero, the render gate and the waiting plans' re-look).
const OWNER_REFUSED: Record<string, string> = {
  "landscape-plain/landscape-plain-64102.jpg": "a tulaj levette: ismétlődő, régióhoz nem illő tájkép (2026-12-03)",
  "landscape-coast/landscape-coast-c41c10fecb7.jpg": "a tulaj levette: ismétlődő, régióhoz nem illő tájkép (2026-12-03)",
  "landscape-balaton/landscape-balaton-cd550b7896f.jpg": "a tulaj levette: ismétlődő, régióhoz nem illő tájkép (2026-12-03)",
  // 12-04 (owner via the coordinator, 8 offers off the page): the picture smears in the depth motion
  "landscape-balaton/landscape-balaton-15227988.jpg": "a tulaj levette: a mélységi mozgásban elmosódik (2026-12-04)",
  // 12-04 (owner via the coordinator, 10:42 and 12:41): the Tagore promenade of Balatonfüred taken off every page; the plain
  // waterside with reeds banned outright („megtiltom ennek a képnek a további használatát”)
  "landscape-balaton/landscape-balaton-c5e0cc3da71.jpg": "a tulaj levette: más település felismerhető képe (2026-12-04)",
  "landscape-plain/landscape-plain-c296e98e10f.jpg": "a tulaj megtiltotta a további használatát (2026-12-04)",
};

// THE HARVEST LIST (12-05, coordinator: the chain picks, no person — scripts/stock-harvest-unit.mts --picks): Commons files
// that passed the harvester's machine rules for a landscape unit, with their own GPS point. Each joins its category's Commons
// list and the PLACES table here, and is fetched and gated again like any listed file. A harvested file the build refuses
// (licence, historical work, not a landscape) is skipped with its reason — the run goes on.
const HARVEST_FILE = path.resolve(process.cwd(), "scripts/stock-harvest.json");
const HARVEST: Record<string, { country: string; lat: number; lon: number; category: string; toneFixed?: boolean }> = existsSync(HARVEST_FILE) ? JSON.parse(readFileSync(HARVEST_FILE, "utf8")) : {};
const HARVESTED = new Set(Object.keys(HARVEST));
const COMMONS_ALL: Record<string, readonly CommonsPick[]> = { ...COMMONS };
for (const [title, h] of Object.entries(HARVEST)) {
  if (!h.category.startsWith("landscape-") || RETIRED_KINDS.has(h.category as never)) continue;
  if (!(COMMONS_ALL[h.category] ?? []).includes(title)) COMMONS_ALL[h.category] = [...(COMMONS_ALL[h.category] ?? []), title];
  PLACES[title] ??= { country: h.country, lat: h.lat, lon: h.lon };
}

// THE PIXABAY FALLBACK (12-10, coordinator — brief nyitokep-utanpotlas-20261210; scripts/stock-harvest-pixabay.mts --picks):
// Pixabay pictures placed by their own tags (a settlement or landmark of one landscape unit), key „pixabay:<id>”. The API gives
// 1280 px (the coordinator: enough); the licence is the Pixabay Content License (no credit owed — engine/stock.libraryLicence).
// Fetched and gated like a Commons file: every picture rule below, the judge, the water rule.
const PIXABAY_FILE = path.resolve(process.cwd(), "scripts/stock-harvest-pixabay.json");
const PIXABAY: Record<string, { country: string; lat: number; lon: number; category: string; toneFixed?: boolean }> = existsSync(PIXABAY_FILE) ? JSON.parse(readFileSync(PIXABAY_FILE, "utf8")) : {};
/** A Pixabay library picture's original must be at least this wide: the API's large size. */
const PIXABAY_NATIVE_MIN = 1280;
for (const [key, h] of Object.entries(PIXABAY)) PLACES[key] ??= { country: h.country, lat: h.lat, lon: h.lon };
function pixabayKey(): string | null {
  if (process.env.PIXABAY_KEY) return process.env.PIXABAY_KEY.trim();
  const f = path.join(process.env.HOME ?? "", ".config/citoviso/pixabay");
  return existsSync(f) ? (/^api_key:\s*(\S+)/m.exec(readFileSync(f, "utf8"))?.[1] ?? null) : null;
}

/** The place key of a manifest entry: its Commons title, „pixabay:<id>” or its Pexels id. */
function placeKeyOf(e: { pageUrl: string }): string {
  const c = /commons\.wikimedia\.org\/wiki\/File:(.+)$/.exec(e.pageUrl);
  if (c) return decodeURIComponent(c[1]!).replace(/_/g, " ");
  const px = /^https:\/\/pixabay\.com\/.*-(\d+)\/?$/.exec(e.pageUrl);
  if (px) return `pixabay:${px[1]}`;
  return /-(\d+)\/?$/.exec(e.pageUrl)?.[1] ?? "";
}
/** The entry with its place: the source's GPS (kept) or the PLACES table's point, and the unit key computed from it. */
function placed<T extends { pageUrl: string; category: string; lat?: number; lon?: number }>(e: T): T & { region?: string } {
  if (!e.category.startsWith("landscape-")) return e;
  const { region: _r, ...rest } = e as T & { region?: string };
  const p = PLACES[placeKeyOf(e)];
  if (!p) return rest as T;
  const lat = rest.lat ?? p.lat;
  const lon = rest.lon ?? p.lon;
  if (lat == null || lon == null) return rest as T;
  // the title names another place than the GPS (12-06, „Balaton (200922297).jpeg” at the uploader's Kiskunság default): no
  // reliable place — never opens a page (stock-hero-regions.titledPlaceWhy)
  const titled = titledPlaceWhy(placeKeyOf(e), lat, lon, p.country);
  if (titled) {
    console.log(`⚑ ${e.category}: ${placeKeyOf(e)} — ${titled}`); // i18n-exempt: build log
    return { ...rest, lat, lon, heroBarren: titled } as T & { region?: string };
  }
  const unit = landscapeUnitAt(lat, lon, p.country);
  return { ...rest, lat, lon, region: unit?.key ?? `${p.country}-x` } as T & { region?: string };
}

export interface StockManifestEntry {
  readonly file: string;
  readonly category: string;
  readonly sourceUrl: string;
  readonly pageUrl: string;
  readonly author: string | null;
  readonly authorUrl: string | null;
  readonly license: string;
  readonly licenseUrl: string;
  readonly md5: string;
  readonly dhash: string;
  readonly sourceDhash: string;
  readonly bytes: number;
  readonly region?: string;
  readonly lat?: number;
  readonly lon?: number;
  readonly town?: string;
  readonly attributionRequired?: boolean;
  /** The harvest's automatic tone correction made it pass (12-10, stock-hero-regions.toneFix): the corrected file is kept. */
  readonly toneFixed?: boolean;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type AuthorRow = { photographer?: string | null; username?: string | null; pageUrl?: string | null };
const authorsFile = arg("--authors");
const authors: Record<string, AuthorRow> = authorsFile ? JSON.parse(readFileSync(authorsFile, "utf8")) : {};
const only = arg("--only");
const commonsOnly = process.argv.includes("--commons-only");
const refetch = process.argv.includes("--refetch");
// --incremental (12-08, coordinator: hourly land + deploy while the harvest runs — a full build took 2.5 h): the picture rules
// run only on the files that are new or changed (md5) since the last manifest; an unchanged file keeps its stored verdicts.
// A new RULE needs a full build (without the flag).
const incremental = process.argv.includes("--incremental");

const previous: StockManifestEntry[] = existsSync(MANIFEST)
  ? (JSON.parse(readFileSync(MANIFEST, "utf8")).images as StockManifestEntry[])
  : [];
const prevByFile = new Map(previous.map((e) => [e.file, e]));
// 12-02 (owner, ADR-0543): a retired picture (manifest `retired[].file`) and a retired kind (stock.RETIRED_KINDS — the
// forest hillside) never come back with a rebuild: they are skipped before the download.
const retiredFiles = new Set(
  existsSync(MANIFEST) ? (((JSON.parse(readFileSync(MANIFEST, "utf8")).retired as { file?: string }[] | undefined) ?? []).map((r) => r.file).filter(Boolean) as string[]) : [],
);

/** The Commons file's GPS (extmetadata GPSLatitude / GPSLongitude), when it has one. */
function gpsOf(m: Record<string, { value?: string }> | undefined): { lat?: number; lon?: number } {
  const lat = Number(m?.GPSLatitude?.value);
  const lon = Number(m?.GPSLongitude?.value);
  return Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0) ? { lat: +lat.toFixed(4), lon: +lon.toFixed(4) } : {};
}

async function encode(img: sharp.Sharp): Promise<Buffer> {
  let out = Buffer.alloc(0);
  for (const q of [80, 74, 68, 62, 56, 50, 44]) {
    out = await img.clone().jpeg({ quality: q, mozjpeg: true, progressive: true }).toBuffer();
    if (out.length <= TARGET_BYTES) break;
  }
  // a dense forest stays over the size even at the lowest quality (12-06, the Bakony gorge: 277–311 KB at q44): the frame
  // steps down in width, the 3:2 kept, at a middle quality — never a heavier file than the library's ceiling
  for (const w of [1400, 1200, 1000]) {
    if (out.length <= TARGET_BYTES) break;
    out = await img.clone().resize(w, Math.round((w * 2) / 3), { fit: "cover" }).jpeg({ quality: 62, mozjpeg: true, progressive: true }).toBuffer();
  }
  return out;
}

const entries: StockManifestEntry[] = [];
const categories = [...new Set([...Object.keys(SELECTION), ...Object.keys(COMMONS_ALL), ...Object.values(PIXABAY).map((h) => h.category).filter((c) => c.startsWith("landscape-"))])];
for (const category of categories) {
  if (RETIRED_KINDS.has(category as never)) continue;
  // --commons-only: the Pexels files of the category stay as built (no re-download), only the Commons list is (re)built
  const ids = commonsOnly ? [] : SELECTION[category] ?? [];
  if (commonsOnly && (!only || only === category)) entries.push(...previous.filter((e) => e.category === category && !e.pageUrl.includes("commons.wikimedia.org") && !e.pageUrl.includes("pixabay.com")));
  if (only && only !== category) {
    entries.push(...previous.filter((e) => e.category === category));
    continue;
  }
  mkdirSync(path.join(ROOT, category), { recursive: true });
  for (const id of ids) {
    const file = `${category}/${category}-${id}.jpg`;
    if (retiredFiles.has(file)) continue;
    const sourceUrl = `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=2400`;
    const res = await fetch(sourceUrl);
    if (!res.ok) throw new Error(`${file}: ${res.status} ${sourceUrl}`);
    const src = Buffer.from(await res.arrayBuffer());
    const framed = await sharp(src)
      .rotate()
      .resize(WIDTH, HEIGHT, { fit: "cover", position: sharp.strategy.attention })
      .toBuffer();
    const out = await encode(sharp(framed));
    const notLandscape = category.startsWith("landscape-") ? await notLandscapeWhy(out) : null;
    if (notLandscape) {
      console.log(`✗ ${file} nem kerül a tárba — ${notLandscape}`); // i18n-exempt: operator log
      continue;
    }
    const prev = prevByFile.get(file);
    // --incremental: an unchanged Pexels file keeps its stored entry — with every verdict the markers gave it (12-10: the fresh
    // entry dropped them, and 7 refused pictures — grey lakes, a townscape, a desktop sky — showed as openable)
    if (incremental && prev && prev.md5 === createHash("md5").update(out).digest("hex")) {
      entries.push(prev);
      continue;
    }
    writeFileSync(path.join(ROOT, file), out);
    const a = authors[String(id)] ?? {};
    const author = a.photographer ?? prev?.author ?? null;
    const username = a.username ?? null;
    entries.push({
      file,
      category,
      sourceUrl,
      pageUrl: a.pageUrl ?? prev?.pageUrl ?? `https://www.pexels.com/photo/${id}/`,
      author,
      authorUrl: username ? `https://www.pexels.com/@${username.replace(/^@/, "")}/` : (prev?.authorUrl ?? null),
      license: "Pexels License (free for commercial use, no attribution required)",
      licenseUrl: "https://www.pexels.com/license/",
      md5: createHash("md5").update(out).digest("hex"),
      dhash: await dHashFromBuffer(out),
      sourceDhash: await dHashFromBuffer(framed),
      bytes: out.length,
    });
    console.log(`${file}  ${(out.length / 1024).toFixed(0)} KB  ${author ?? "—"}`);
  }
  for (const title of COMMONS_ALL[category] ?? []) {
    if (retiredFiles.has(`${category}/${category}-c${createHash("sha1").update(title).digest("hex").slice(0, 10)}.jpg`)) continue;
    // a file already built (on disk and in the manifest) is kept as it is — no re-download (Wikimedia 429s a long list);
    // --refetch builds every listed file again
    const builtFile = `${category}/${category}-c${createHash("sha1").update(title).digest("hex").slice(0, 10)}.jpg`;
    const built = prevByFile.get(builtFile);
    if (built && !refetch && existsSync(path.join(ROOT, builtFile))) {
      const nl = category.startsWith("landscape-") ? await notLandscapeWhy(readFileSync(path.join(ROOT, builtFile))) : null;
      if (nl) {
        console.log(`✗ ${builtFile} kimarad a tárból — ${nl}`); // i18n-exempt: operator log
        continue;
      }
      entries.push(built);
      continue;
    }
    const api =
      `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=2400` +
      `&titles=${encodeURIComponent(`File:${title}`)}`;
    // the API too answers a burst with a plain-text „too many requests” (12-05): back off and ask again
    let infoRes = await fetch(api, { headers: { "User-Agent": "citoviso-stock-build/1.0" } });
    for (let n = 1; (infoRes.status === 429 || !(infoRes.headers.get("content-type") ?? "").includes("json")) && n <= 10; n++) {
      await new Promise((r) => setTimeout(r, 15000 * n));
      infoRes = await fetch(api, { headers: { "User-Agent": "citoviso-stock-build/1.0" } });
    }
    const info = (await infoRes.json()) as {
      query?: { pages?: Record<string, { imageinfo?: { thumburl?: string; url?: string; descriptionurl?: string; width?: number; extmetadata?: Record<string, { value?: string }> }[] }> };
    };
    const ii = Object.values(info.query?.pages ?? {})[0]?.imageinfo?.[0];
    if (!ii?.thumburl) {
      if (HARVESTED.has(title)) {
        console.log(`✗ ${title} nem kerül a tárba — nincs ilyen fájl`); // i18n-exempt: operator log
        continue;
      }
      throw new Error(`Commons: nincs ilyen fájl: ${title}`);
    }
    const licence = ii.extmetadata?.LicenseShortName?.value ?? "";
    // ⛔ CC0 / public domain, or CC BY / BY-SA with the credit line (libraryLicence); NC / ND / anything else never
    const kind = libraryLicence(licence);
    if (!kind) {
      if (HARVESTED.has(title)) {
        console.log(`✗ ${title} nem kerül a tárba — licenc: ${licence}`); // i18n-exempt: operator log
        continue;
      }
      throw new Error(`Commons: nem CC0 / közkincs / CC BY(-SA) (${licence}): ${title}`);
    }
    // NATIVE ≥ 1600 PX (12-06, coordinator: an opener must be excellent on the wide desktop hero too; an upscaled picture is
    // not): a landscape whose original is narrower than the library frame never enters. Measured 12-06: the 143 Commons
    // landscapes of the library — all ≥ 1600 px; 12-10 the floor is 1280 px (coordinator).
    if (category.startsWith("landscape-") && (ii.width ?? 0) < LIBRARY_NATIVE_MIN) {
      console.log(`✗ ${title} nem kerül a tárba — kicsi az eredeti (${ii.width ?? "?"} px < ${LIBRARY_NATIVE_MIN})`); // i18n-exempt: operator log
      continue;
    }
    // a painting, an old postcard or an archive scan is no photograph of the place today (12-04)
    const historic = historicWorkWhy(ii.extmetadata?.Categories?.value ?? "");
    if (historic) {
      console.log(`✗ ${title} nem kerül a tárba — ${historic}`); // i18n-exempt: operator log
      continue;
    }
    // Wikimedia answers 429 to a burst: back off and try again (polite, one file at a time)
    let res = await fetch(ii.thumburl, { headers: { "User-Agent": "citoviso-stock-build/1.0" } });
    for (let n = 1; res.status === 429 && n <= 10; n++) {
      await new Promise((r) => setTimeout(r, 30_000 * n));
      res = await fetch(ii.thumburl, { headers: { "User-Agent": "citoviso-stock-build/1.0" } });
    }
    if (!res.ok) throw new Error(`${title}: ${res.status} ${ii.thumburl}`);
    await new Promise((r) => setTimeout(r, 3000));
    const src = Buffer.from(await res.arrayBuffer());
    const fr = FRAME[title] ?? {};
    // the harvest passed it only after the tone fix (12-10): the library keeps the corrected picture
    const toned = HARVEST[title]?.toneFixed === true;
    let base = await sharp(toned ? await toneFix(src) : src).rotate().toBuffer();
    if (fr.cutBottom) {
      const meta = await sharp(base).metadata();
      base = await sharp(base).extract({ left: 0, top: 0, width: meta.width!, height: Math.round(meta.height! * (1 - fr.cutBottom)) }).toBuffer();
    }
    const framed = await sharp(base).resize(WIDTH, HEIGHT, { fit: "cover", position: fr.centre ? "centre" : sharp.strategy.attention }).toBuffer();
    const out = await encode(sharp(framed));
    const slug = createHash("sha1").update(title).digest("hex").slice(0, 10);
    const file = `${category}/${category}-c${slug}.jpg`;
    // only a landscape enters the library (12-04, stock-hero-regions.notLandscapeWhy)
    const notLandscape = category.startsWith("landscape-") ? ((await notLandscapeWhy(out)) ?? (await closeUpWhy(out)) ?? (await libraryFlawWhy(out))) : null;
    if (notLandscape) {
      console.log(`✗ ${title} nem kerül a tárba — ${notLandscape}`); // i18n-exempt: operator log
      continue;
    }
    writeFileSync(path.join(ROOT, file), out);
    const author = (ii.extmetadata?.Artist?.value ?? "").replace(/<[^>]+>/g, "").trim() || null;
    entries.push({
      file,
      category,
      sourceUrl: ii.url ?? ii.thumburl,
      pageUrl: ii.descriptionurl ?? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(title)}`,
      author,
      authorUrl: null,
      license: licence,
      licenseUrl: ii.extmetadata?.LicenseUrl?.value ?? (kind === "free" ? "https://creativecommons.org/publicdomain/zero/1.0/" : "https://creativecommons.org/licenses/"),
      ...(kind === "attribution" ? { attributionRequired: true } : {}),
      ...(toned ? { toneFixed: true } : {}),
      md5: createHash("md5").update(out).digest("hex"),
      dhash: await dHashFromBuffer(out),
      sourceDhash: await dHashFromBuffer(framed),
      bytes: out.length,
      ...gpsOf(ii.extmetadata),
    });
    console.log(`${file}  ${(out.length / 1024).toFixed(0)} KB  ${author ?? "—"}  (${licence})`);
  }
  // the Pixabay fallback's pictures of this category (12-10)
  const pxKeys = Object.entries(PIXABAY).filter(([, h]) => h.category === category).map(([k]) => k);
  const pxApiKey = pxKeys.length ? pixabayKey() : null;
  if (pxKeys.length && !pxApiKey) console.log(`✗ ${category}: ${pxKeys.length} Pixabay-kép kimarad — nincs Pixabay-kulcs`); // i18n-exempt: operator log
  for (const key of pxApiKey ? pxKeys : []) {
    const id = key.slice("pixabay:".length);
    // the name ends in hex like every library file (12-10: „-p<id>” missed the library-file pattern in eleven readers —
    // the cap, the stamp, the refresh, the render gate — so a Pixabay opener was not known as a library picture); „f” + the id
    const file = `${category}/${category}-f${id}.jpg`;
    if (retiredFiles.has(file)) continue;
    const built = prevByFile.get(file);
    if (built && !refetch && existsSync(path.join(ROOT, file)) && Boolean(built.toneFixed) === Boolean(PIXABAY[key]!.toneFixed)) {
      entries.push(built);
      continue;
    }
    let hit: { pageURL: string; largeImageURL: string; imageWidth: number; imageHeight: number; user: string; user_id: number } | undefined;
    for (let n = 0; n < 5 && !hit; n++) {
      const r = await fetch(`https://pixabay.com/api/?key=${pxApiKey}&id=${encodeURIComponent(id)}`).catch(() => null);
      if (r?.status === 429) {
        await new Promise((res) => setTimeout(res, 30_000 * (n + 1)));
        continue;
      }
      if (!r?.ok) break;
      hit = ((await r.json()) as { hits?: (typeof hit)[] }).hits?.[0];
      break;
    }
    if (!hit) {
      console.log(`✗ ${key} nem kerül a tárba — nincs ilyen kép (Pixabay)`); // i18n-exempt: operator log
      continue;
    }
    if (hit.imageWidth < PIXABAY_NATIVE_MIN || hit.imageWidth < hit.imageHeight * 1.2) {
      console.log(`✗ ${key} nem kerül a tárba — kicsi vagy nem fekvő (${hit.imageWidth}×${hit.imageHeight})`); // i18n-exempt: operator log
      continue;
    }
    const res = await fetch(hit.largeImageURL).catch(() => null);
    if (!res?.ok) {
      console.log(`✗ ${key} nem kerül a tárba — letöltés: ${res?.status ?? "hiba"}`); // i18n-exempt: operator log
      continue;
    }
    await new Promise((r) => setTimeout(r, 700));
    const src0 = Buffer.from(await res.arrayBuffer());
    const pxToned = PIXABAY[key]!.toneFixed === true;
    const src = pxToned ? await toneFix(src0) : src0;
    const framed = await sharp(src).rotate().resize(WIDTH, HEIGHT, { fit: "cover", position: sharp.strategy.attention }).toBuffer();
    const out = await encode(sharp(framed));
    const notLandscape = (await notLandscapeWhy(out)) ?? (await closeUpWhy(out)) ?? (await libraryFlawWhy(out));
    if (notLandscape) {
      console.log(`✗ ${key} nem kerül a tárba — ${notLandscape}`); // i18n-exempt: operator log
      continue;
    }
    writeFileSync(path.join(ROOT, file), out);
    entries.push({
      file,
      category,
      sourceUrl: hit.largeImageURL,
      pageUrl: hit.pageURL,
      author: hit.user || null,
      authorUrl: hit.user ? `https://pixabay.com/users/${hit.user}-${hit.user_id}/` : null,
      license: "Pixabay Content License",
      licenseUrl: "https://pixabay.com/service/license-summary/",
      md5: createHash("md5").update(out).digest("hex"),
      dhash: await dHashFromBuffer(out),
      sourceDhash: await dHashFromBuffer(framed),
      bytes: out.length,
      lat: PIXABAY[key]!.lat,
      lon: PIXABAY[key]!.lon,
      ...(pxToned ? { toneFixed: true } : {}),
    });
    console.log(`${file}  ${(out.length / 1024).toFixed(0)} KB  ${hit.user || "—"}  (Pixabay)`);
  }
}

// Replaced files keep their fingerprints on the uploader's blocklist (src/engine/stock.ts).
const previousRetired: { md5: string; dhash: string }[] = existsSync(MANIFEST)
  ? ((JSON.parse(readFileSync(MANIFEST, "utf8")).retired as { md5: string; dhash: string }[] | undefined) ?? [])
  : [];
const liveMd5 = new Set(entries.map((e) => e.md5));
const retired = [
  ...previousRetired,
  ...previous.filter((e) => !liveMd5.has(e.md5)).map((e) => ({ md5: e.md5, dhash: e.dhash })),
].filter((r, i, all) => all.findIndex((x) => x.md5 === r.md5) === i);

// Brief hero-kopar-szikla-vis (2026-12-01): every landscape is measured with the barren-hero rule before it can open a page
// (scripts/stock-hero-regions.mts — the refused ones carry `heroBarren`, the base hero never takes them).
const prevMd5 = new Map(previous.map((e) => [e.file, e.md5] as const));
const stable = (e: { file: string; md5: string }): boolean => incremental && prevMd5.get(e.file) === e.md5;
/** Runs a marker on the fresh entries only (--incremental) and puts them back in place; without the flag on all. */
async function onFresh<T extends { file: string; md5: string }>(all: T[], fn: (sub: T[]) => Promise<T[]>): Promise<T[]> {
  const at = all.map((e, i) => [e, i] as const).filter(([e]) => !stable(e));
  if (!at.length) return all;
  const sub = await fn(at.map(([e]) => e));
  const out = [...all];
  at.forEach(([, i], k) => (out[i] = sub[k]!));
  return out;
}
const marked = await onFresh(entries, async (sub) => (await markBarrenLandscapes(sub as never, (s) => console.log(s))).entries as unknown as typeof entries);
// every landscape's place and landscape unit (12-03 — PLACES above)
entries.splice(0, entries.length, ...marked.map((e) => placed(e)).map((e) => (OWNER_REFUSED[e.file] ? { ...e, heroBarren: OWNER_REFUSED[e.file] } : e)));
// a townscape opens only its own settlement's pages (12-04, stock-hero-regions.townscapeMass → StockEntry.town)
for (let i = 0; i < entries.length; i++) {
  const e = entries[i]! as StockManifestEntry & { town?: string; heroBarren?: string };
  if (!e.category.startsWith("landscape-") || stable(e)) continue;
  const { town: _t, ...rest } = e;
  const buf = readFileSync(path.join(ROOT, e.file));
  // the depth motion smears it (12-04, owner: landscape-balaton-15227988 „a depth-mozgásban nagyon elmosódik”; the measure is
  // media/depthSmear.ts, the hero shader's CPU copy): such a picture never opens a page
  if (!rest.heroBarren) {
    const smear = await photoSmearWhy(buf);
    if (smear) {
      rest.heroBarren = smear;
      console.log(`≈ ${e.file}: ${smear}`); // i18n-exempt: operator log
    }
  }
  const mass = await townscapeMass(buf);
  if (mass == null || mass < TOWNSCAPE_MIN) {
    entries[i] = rest as StockManifestEntry;
    continue;
  }
  const country = /^([A-Z]{2})-/.exec(e.region ?? "")?.[1];
  const town = e.lat != null && e.lon != null && country ? nearestSettlement(e.lat, e.lon, country) : null;
  entries[i] = (town ? { ...rest, town } : { ...rest, heroBarren: rest.heroBarren ?? `felismerhető helyszín (településkép ${mass.toFixed(2)}), a település ismeretlen` }) as StockManifestEntry;
  console.log(`⌂ ${e.file} → ${town ?? "ismeretlen település"} (településkép ${mass.toFixed(2)})`); // i18n-exempt: operator log
}

// only an EXCELLENT landscape opens (12-06, the owner's rule of 11-23 made a machine rule — stock-hero-regions.markNotExcellent,
// the CLIP probe checked blind: above its threshold 6 excellent · 0 weak · 0 bad of 24 unseen)
entries.splice(0, entries.length, ...(await onFresh(entries, async (sub) => (await markNotExcellent(sub as never, (s) => console.log(s))).entries as unknown as typeof entries)));
// no other business's sign on an opener (12-07, stock-hero-regions.markForeignSigns — media/foreignSign.ts)
entries.splice(0, entries.length, ...(await onFresh(entries, async (sub) => (await markForeignSigns(sub as never, (s) => console.log(s))).entries as unknown as typeof entries)));
// one opener per view (12-06, stock-hero-regions.markDuplicateViews): the lower-appeal twin of a same-view pair is marked
entries.splice(0, entries.length, ...((await markDuplicateViews(entries as never, (s) => console.log(s))).entries as unknown as typeof entries));
// the hero judge (rules 12, 12-08, stock-hero-regions.markJudged): only a landscape the judge calls „jó” opens a page
entries.splice(0, entries.length, ...((await markJudged(entries as never, previous as never, {}, (s) => console.log(s))).entries as unknown as typeof entries));
// the water share (12-06, scripts/stock-water.mts): with the picture's own coordinate it makes a sea / lake picture — the water rule
// (engine/stock.shoreRefusal: a sea picture only by the sea, a lake picture only on its lake's shore, an island's only on that island)
entries.splice(0, entries.length, ...(await onFresh(entries, async (sub) => (await markWater(sub as never, (s) => console.log(s))).entries as unknown as typeof entries)));

writeFileSync(
  MANIFEST,
  JSON.stringify(
    {
      note:
        "Mock-only illustration photos (clean; the mock prints one sample note under the gallery). A hero ONLY as the " +
        "base hero's landscape (ADR-0519: „MINTA”-marked, moving, no own photo and no town picture). " +
        "NEVER on a live/tenant site (src/engine/stock.ts gates). `retired`: fingerprints of replaced files, still " +
        "refused by the tenant uploader. Built by scripts/stock-build.mts.",
      builtAt: new Date().toISOString().slice(0, 10),
      images: entries,
      retired,
    },
    null,
    2,
  ) + "\n",
);
console.log(`${entries.length} kép → ${path.relative(process.cwd(), MANIFEST)}`);
