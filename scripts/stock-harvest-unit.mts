// HARVEST CANDIDATES FOR THE BASE HERO'S LANDSCAPE LIBRARY, PER LANDSCAPE UNIT (12-05, the „nyitóképre vár” rows: a lead
// with no own photo, no town picture and no library landscape in its unit waits off the owner's page — 668 rows on prod
// 12-05, 45 of them in the Hajdúság, where the library held no picture at all).
//
// The library (public/assets/stock, scripts/stock-build.mts) takes only CC0 / public-domain pictures of a KNOWN place
// (engine/stock.baseHeroInReach: the picture's landscape unit = the lead's, within BASE_HERO_MAX_KM). This tool finds such
// candidates on Wikimedia Commons around given points and runs every machine rule the build and the render gate apply, so
// only the survivors reach the contact sheet for the build list:
//   ① Commons geosearch (the file's own GPS) around each point, ② licence CC0 / public domain only (no credit line on a
//   library picture), not a historical work (stock-hero-regions.historicWorkWhy), no forbidden file name (townPick
//   BAD_FILE_NAME — church, station, plaque …), landscape orientation, ≥ 1600 px wide, ③ the GPS point lies in the asked
//   unit (engine/landscapeUnit — the same function the build uses), ④ the picture rules: a landscape (notLandscapeWhy), not
//   grey / hazy / poor (dullLandscapeWhy), not barren rock or a settlement of elsewhere (heroRegions.barrenHeroWhy, the
//   render gate's base-hero call); the townscape mass and the
//   nearest settlement are reported (a townscape binds to its settlement: the build's `town` field). The depth-smear rule
//   (the heaviest model) is left to the build, which runs it on every new library picture.
//
//   nice npx tsx scripts/stock-harvest-unit.mts --unit HU-hajdusag [--country HU] [--deepcat] [--rated-near] [--nature-near] [--points "47.45,21.39;47.53,21.62"]
//        [--names <unit-settlements.json>] [--leads <wait-units.json>] [--radius 10000] [--max 120] [--want n] [--licence free] [--picks scripts/stock-harvest.json] --out <dir>
//
// Writes <dir>/candidates.json (every candidate with its verdict) and <dir>/sheet-<n>.jpg (the survivors, numbered). Reads
// only; nothing enters the library until its title is put in stock-build.mts (PLACES + COMMONS) and the build is run.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { shoreRefusal } from "../src/engine/stock.js";
import { LANDSCAPE_UNITS, landscapeUnitAt } from "../src/engine/landscapeUnit.js";
import { BAD_FILE_NAME, FREE_LICENSE } from "../src/media/townPick.js";
import { barrenHeroWhy } from "../src/media/heroRegions.js";
import { photoKindAvailable } from "../src/media/photoKind.js";
import { closeUpWhy, dullLandscapeWhy, libraryFlawWhy, historicWorkWhy, notExcellentWhy, nearestSettlement, notLandscapeWhy, TONE_FIX_WHY, toneFix, TOWNSCAPE_MIN, townscapeMass } from "./stock-hero-regions.mjs";

const UA = "CitovisoStockBuilder/1.0 (https://citoviso.com; landscape library harvest)";
// THE MACHINE-WIDE WIKIMEDIA GATE (12-05, coordinator: the harvesters together drew 429s): one request per gap across every
// harvester of this box (~/.cache/wm-gate/wmgate.py, flock-ed); after a 429 everybody backs off. Without the gate: no wait.
const WM_GATE = `${process.env.HOME ?? ""}/.cache/wm-gate/wmgate.py`;
function wmGate(backoff = false): void {
  if (existsSync(WM_GATE)) spawnSync(WM_GATE, backoff ? ["backoff"] : [], { stdio: "ignore" });
}
const API = "https://commons.wikimedia.org/w/api.php";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const unit = arg("--unit");
const outDir = arg("--out");
if (!unit || !outDir) {
  console.error("használat: --unit <HU-hajdusag> --out <mappa> [--points …] [--leads …] [--radius m] [--max n]"); // i18n-exempt: operator log
  process.exit(2);
}
const country = (arg("--country") ?? unit.slice(0, 2)).toUpperCase();
const radius = Math.min(10_000, Number(arg("--radius") ?? 10_000));
const max = Number(arg("--max") ?? 120);
// --want n: stop judging new pictures once n survived (the unit has its pictures; the machine time goes to the next unit)
const want = Number(arg("--want") ?? Infinity);
// --licence free: MEASURE ONLY — how many pictures the machine rules would let through if attribution licences (CC BY / BY-SA)
// were allowed too (the owner's open question, 12-05). The library build itself still takes CC0 / public domain only.
const anyFree = arg("--licence") === "free";
// --picks <file>: THE CHAIN'S HAND-OFF — every survivor is merged into the build's harvest list (scripts/stock-harvest.json:
// title → country, place, category), which stock-build.mts fetches and gates again. No person picks; the rules do.
const picksFile = arg("--picks");
const KIND_CATEGORY: Record<string, string> = { plain: "landscape-plain", hill: "landscape-upland", coast: "landscape-coast", mountain: "landscape-mountain", lake: "landscape-balaton" };
mkdirSync(outDir, { recursive: true });

// THE POINTS: the unit's anchors, the asked points and the waiting leads of the unit (deduplicated to one per ~8 km)
const points: { lat: number; lon: number }[] = [];
const def = (LANDSCAPE_UNITS[country] ?? []).find((u) => u.key === unit);
for (const [lat, lon] of def?.at ?? []) points.push({ lat, lon });
for (const p of (arg("--points") ?? "").split(";").filter(Boolean)) {
  const [lat, lon] = p.split(",").map(Number);
  if (Number.isFinite(lat) && Number.isFinite(lon)) points.push({ lat: lat!, lon: lon! });
}
const leadsFile = arg("--leads");
// the unit's waiting leads (their coordinates): a picture is taken only if the water rule lets it open at least one of them
const waiting: { lat: number; lon: number }[] = [];
if (leadsFile) {
  for (const r of JSON.parse(readFileSync(leadsFile, "utf8")) as { u: string; lat: number | null; lon: number | null }[]) {
    if (r.u === unit && r.lat != null && r.lon != null) {
      points.push({ lat: Number(r.lat), lon: Number(r.lon) });
      waiting.push({ lat: Number(r.lat), lon: Number(r.lon) });
    }
  }
}
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const spots: { lat: number; lon: number }[] = [];
for (const p of points) if (!spots.some((s) => km(s, p) < 8)) spots.push(p);

async function getJson(url: string): Promise<unknown> {
  for (let n = 0; n < 8; n++) {
    try {
      wmGate();
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
      if (res.status === 429 || res.status >= 500) {
        if (res.status === 429) wmGate(true);
        await new Promise((r) => setTimeout(r, 15_000 * (n + 1)));
        continue;
      }
      return await res.json();
    } catch {
      await new Promise((r) => setTimeout(r, 10_000 * (n + 1)));
    }
  }
  throw new Error(`Commons: nem válaszol: ${url}`);
}

// ① geosearch
const found = new Map<string, { lat: number; lon: number }>();
for (const s of spots) {
  // a spot the API never answers is skipped, not the whole unit (12-06)
  const j = (await getJson(`${API}?action=query&format=json&list=geosearch&gsnamespace=6&gslimit=500&gsradius=${radius}&gscoord=${s.lat}|${s.lon}`).catch((e: Error) => {
    console.error(`kihagyva: ${e.message.slice(0, 160)}`); // i18n-exempt: operator log
    return {};
  })) as {
    query?: { geosearch?: { title: string; lat: number; lon: number }[] };
  };
  for (const g of j.query?.geosearch ?? []) if (!found.has(g.title)) found.set(g.title, { lat: g.lat, lon: g.lon });
  await new Promise((r) => setTimeout(r, 1000));
}
// ①b THE NAMED SETTLEMENTS (12-08, coordinator: the geosearch alone gave 1 opener of 41 — most Commons files carry no GPS): a
// text search per settlement of the unit's waiting leads (--names <file>: unit → { settlement: [lat, lon] }); a file with
// no GPS of its own is placed at its settlement only if the settlement's name stands in its title or categories (checked
// in ②), so the unit rule below still decides; a file with its own GPS keeps it
const byName = new Map<string, string>();
// the Commons-rated pictures of a settlement (Quality / Featured / Valued — reviewed by people for technique) are looked at
// first: 12-08, of the first 185 plain-search files 1 passed the CLIP gates to the judge
const rated = new Set<string>();
const namesFile = arg("--names");
if (namesFile) {
  const all = JSON.parse(readFileSync(namesFile, "utf8")) as Record<string, Record<string, [number, number]>>;
  for (const [name, [lat, lon]] of Object.entries(all[unit] ?? {})) {
    const rq = encodeURIComponent(`"${name}" filew:>1279 incategory:Quality_images|Featured_pictures_on_Wikimedia_Commons|Valued_images_sorted_by_promotion_date`);
    const rj = (await getJson(`${API}?action=query&format=json&list=search&srnamespace=6&srlimit=100&srsearch=${rq}`).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
    for (const h of rj.query?.search ?? []) {
      rated.add(h.title);
      if (found.has(h.title)) continue;
      found.set(h.title, { lat, lon });
      byName.set(h.title, name);
    }
    await new Promise((r) => setTimeout(r, 1000));
    // 12-08: the plain name search gives the town's streets and signs (Alsó-Tisza: 82 „not a landscape”, 49 signs of 200) —
    // the landscape words go first (marked like the rated ones, looked at before the plain hits)
    const lq = encodeURIComponent(`"${name}" filew:>1279 filetype:bitmap (panorama OR landscape OR sunset OR sunrise OR view OR beach OR coast OR bay OR lake OR river OR hill OR vineyard OR látkép OR panoráma OR táj OR naplemente OR part OR strand OR pogled OR uvala OR plaža OR obala OR zalazak)`);
    for (const offset of [0, 100]) {
      const lj = (await getJson(`${API}?action=query&format=json&list=search&srnamespace=6&srlimit=100&sroffset=${offset}&srsearch=${lq}`).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
      const lh = lj.query?.search ?? [];
      for (const h of lh) {
        rated.add(h.title);
        if (found.has(h.title)) continue;
        found.set(h.title, { lat, lon });
        byName.set(h.title, name);
      }
      await new Promise((r) => setTimeout(r, 1000));
      if (lh.length < 100) break;
    }
    for (const offset of [0, 100]) {
      const q = encodeURIComponent(`"${name}" filew:>1279 filetype:bitmap`);
      const j = (await getJson(`${API}?action=query&format=json&list=search&srnamespace=6&srlimit=100&sroffset=${offset}&srsearch=${q}`).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
      const hits = j.query?.search ?? [];
      for (const h of hits) {
        if (found.has(h.title)) continue;
        found.set(h.title, { lat, lon });
        byName.set(h.title, name);
      }
      await new Promise((r) => setTimeout(r, 1000));
      if (hits.length < 100) break;
    }
  }
}
// ①c THE CATEGORY TREE (12-10, coordinator: a second channel beside Pixabay): --deepcat searches the country's landscape tree
// (deepcategory:"Landscapes of Hungary" / "Landscapes of Croatia") around every spot (nearcoord); such a file must carry its
// own GPS (checked in ②) — the unit rule below decides as for any file
const byDeep = new Set<string>();
if (process.argv.includes("--deepcat")) {
  const tree = arg("--deepcat-category") ?? ({ HU: "Landscapes of Hungary", HR: "Landscapes of Croatia", GR: "Landscapes of Greece" } as Record<string, string>)[country];
  for (const s of tree ? spots : []) {
    for (const offset of [0, 50, 100, 150, 200, 250]) {
      const q = encodeURIComponent(`deepcategory:"${tree}" nearcoord:${Math.round(radius / 1000)}km,${s.lat},${s.lon} filew:>1279 filetype:bitmap`);
      const j = (await getJson(`${API}?action=query&format=json&list=search&srnamespace=6&srlimit=50&sroffset=${offset}&srsearch=${q}`).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
      const hits = j.query?.search ?? [];
      for (const h of hits) {
        if (found.has(h.title)) continue;
        found.set(h.title, { lat: s.lat, lon: s.lon });
        byDeep.add(h.title);
      }
      await new Promise((r) => setTimeout(r, 1000));
      if (hits.length < 50) break;
    }
  }
}
// ①d THE RATED PICTURES AROUND EVERY SPOT (12-13, GR-crete-west: 1 366 geosearch files, the first 60 judged were town streets,
// shop rows and yards — 0 passed in 30 min): --rated-near searches Quality / Featured / Valued images (reviewed by people for
// technique) by coordinate (nearcoord), with no settlement list; such a file must carry its own GPS (checked in ②, as the
// category tree's) and is looked at first. Country-free: the unit rule below still decides.
if (process.argv.includes("--rated-near")) {
  for (const s of spots) {
    for (const offset of [0, 50, 100]) {
      const q = encodeURIComponent(`nearcoord:${Math.round(radius / 1000)}km,${s.lat},${s.lon} filew:>1279 filetype:bitmap incategory:Quality_images|Featured_pictures_on_Wikimedia_Commons|Valued_images_sorted_by_promotion_date`);
      const j = (await getJson(`${API}?action=query&format=json&list=search&srnamespace=6&srlimit=50&sroffset=${offset}&srsearch=${q}`).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
      const hits = j.query?.search ?? [];
      for (const h of hits) {
        rated.add(h.title);
        if (found.has(h.title)) continue;
        found.set(h.title, { lat: s.lat, lon: s.lon });
        byDeep.add(h.title);
      }
      await new Promise((r) => setTimeout(r, 1000));
      if (hits.length < 50) break;
    }
  }
}
// ①e THE SETTLEMENT-FREE LANDSCAPE AROUND EVERY SPOT (12-14, coordinator: „a gyűjtést tereld település nélküli tájra: tengerpart,
// öböl, hegy, szurdok, olajliget, szőlő, tó, rom” — GR-arcadia: 0 of 40, 18 refused because a village shows; the townscape rule
// stays, the SEARCH changes): --nature-near searches files that name such a landscape (in the country's language and in
// English) by coordinate, with no settlement name; such a file must carry its own GPS (checked in ②) and is looked at right
// after the rated ones. Every picture still meets every rule — only what is looked at first changes.
const NATURE_TERMS: Record<string, string[]> = {
  "": ["beach", "bay", "cove", "coast", "gorge", "canyon", "mountain", "olive grove", "vineyard", "lake", "ruins", "archaeological site"],
  GR: ["παραλία", "όρμος", "ακτή", "φαράγγι", "βουνό", "ελαιώνας", "αμπέλι", "λίμνη", "αρχαιολογικός χώρος", "ερείπια"],
  HR: ["plaža", "uvala", "obala", "kanjon", "planina", "maslinik", "vinograd", "jezero", "ruševine"],
  HU: ["strand", "öböl", "szurdok", "hegy", "olajfa", "szőlő", "tó", "rom"],
};
const byNature = new Set<string>();
// a settlement-free landscape lies away from the towns: the circle is wider (the unit rule in ② still drops what lies outside)
const NATURE_RADIUS_KM = Math.max(30, Math.round(radius / 1000));
if (process.argv.includes("--nature-near")) {
  const terms = [...NATURE_TERMS[""]!, ...(NATURE_TERMS[country] ?? [])];
  for (const s of spots) {
    for (const t of terms) {
      const q = encodeURIComponent(`"${t}" nearcoord:${NATURE_RADIUS_KM}km,${s.lat},${s.lon} filew:>1279 filetype:bitmap`);
      const j = (await getJson(`${API}?action=query&format=json&list=search&srnamespace=6&srlimit=50&srsearch=${q}`).catch(() => ({}))) as { query?: { search?: { title: string }[] } };
      for (const h of j.query?.search ?? []) {
        byNature.add(h.title);
        if (found.has(h.title)) continue;
        found.set(h.title, { lat: s.lat, lon: s.lon });
        byDeep.add(h.title);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  console.log(`${unit}: ${byNature.size} táj-szavas fájl a pontok körül`); // i18n-exempt: operator log
}
console.log(`${unit}: ${spots.length} pont, ${found.size} fájl a közelben (kategória-fa ${byDeep.size}, ${byName.size} településnévvel, ${rated.size} minősített)`); // i18n-exempt: operator log

interface Cand {
  title: string;
  lat: number;
  lon: number;
  licence?: string;
  width?: number;
  height?: number;
  thumb?: string;
  pageUrl?: string;
  why?: string;
  townscape?: number | null;
  settlement?: string | null;
  sheet?: number;
  toneFixed?: boolean;
}
const cands: Cand[] = [];
// ② metadata in batches of up to 50 titles AND a bounded URL (12-06, Balaton-felvidék: 50 Cyrillic titles made a URL the
// API never answered and the whole unit died); a batch the API still never answers is skipped, not the unit
const titles = [...found.keys()];
const META = `${API}?action=query&format=json&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1280&titles=`;
const batches: string[][] = [];
for (const t of titles) {
  const last = batches[batches.length - 1];
  const len = (b: string[]) => META.length + b.map((x) => encodeURIComponent(x)).join("|").length;
  if (last && last.length < 50 && len([...last, t]) <= 6000) last.push(t);
  else batches.push([t]);
}
for (const batch of batches) {
  const j = (await getJson(`${META}${batch.map((t) => encodeURIComponent(t)).join("|")}`).catch((e: Error) => {
    console.error(`kihagyva (${batch.length} fájl): ${e.message.slice(0, 160)}`); // i18n-exempt: operator log
    return {};
  })) as { query?: { pages?: Record<string, { title: string; imageinfo?: { thumburl?: string; descriptionurl?: string; width: number; height: number; extmetadata?: Record<string, { value?: string }> }[] }> } };
  for (const p of Object.values(j.query?.pages ?? {})) {
    const ii = p.imageinfo?.[0];
    const at = found.get(p.title)!;
    const c: Cand = { title: p.title.replace(/^File:/, ""), lat: at.lat, lon: at.lon };
    cands.push(c);
    if (!ii) {
      c.why = "nincs képadat";
      continue;
    }
    c.licence = ii.extmetadata?.LicenseShortName?.value ?? "";
    c.width = ii.width;
    c.height = ii.height;
    c.thumb = ii.thumburl;
    c.pageUrl = ii.descriptionurl;
    const cats = ii.extmetadata?.Categories?.value ?? "";
    // ①c: a category-tree file is placed only by its own GPS
    if (byDeep.has(p.title)) {
      const glat = Number(ii.extmetadata?.GPSLatitude?.value);
      const glon = Number(ii.extmetadata?.GPSLongitude?.value);
      if (!(Number.isFinite(glat) && Number.isFinite(glon) && (glat !== 0 || glon !== 0))) {
        c.why = "kategória-fa: nincs saját GPS";
        continue;
      }
      c.lat = glat;
      c.lon = glon;
    }
    // ①b: a named-settlement file takes its own GPS when it has one; without one, the name must stand in its title / categories
    const named = byName.get(p.title);
    if (named) {
      const glat = Number(ii.extmetadata?.GPSLatitude?.value);
      const glon = Number(ii.extmetadata?.GPSLongitude?.value);
      const fold = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (Number.isFinite(glat) && Number.isFinite(glon) && (glat !== 0 || glon !== 0)) {
        c.lat = glat;
        c.lon = glon;
      } else if (!fold(`${p.title} ${cats}`).includes(fold(named))) {
        c.why = `a település neve („${named}”) nincs a címben / kategóriákban`;
        continue;
      }
    }
    if (anyFree ? !FREE_LICENSE.test(c.licence.trim()) : !/^(CC0|Public domain)/i.test(c.licence)) c.why = `${anyFree ? "nem szabad licenc" : "nem CC0 / közkincs"} (${c.licence})`;
    else if (!/\.jpe?g$/i.test(c.title)) c.why = "nem JPEG";
    // ≥ 1280 px (12-10, coordinator: the 1600 px floor was the coordinator's own rule — lifted for Commons as for Pixabay)
    else if (ii.width < 1280 || ii.width < ii.height * 1.2) c.why = `kicsi vagy nem fekvő (${ii.width}×${ii.height})`;
    else if (BAD_FILE_NAME.test(c.title)) c.why = "fájlnév: tiltott téma";
    else if (historicWorkWhy(cats)) c.why = historicWorkWhy(cats)!;
    else if (landscapeUnitAt(c.lat, c.lon, country)?.key !== unit) c.why = `más tájegység (${landscapeUnitAt(c.lat, c.lon, country)?.key ?? "nincs"})`;
  }
  await new Promise((r) => setTimeout(r, 1000));
}
// THE LOOK ORDER (12-05, Alsó-Tisza: 0 of the first 50 — the files nearest the leads are the towns' streets, stations and
// building sites): the titles that name a landscape are judged first, the ones that name a town thing last. Only the
// order changes; every picture is still judged by the same rules.
const LAND_WORD = /l[aá]tk[eé]p|panor[aá]m|t[aá]j|mez[oő]|r[eé]t\b|erd[oő]|foly[oó]|\bt[oó]\b|t[oó]part|holt[aá]g|[aá]rt[eé]r|naplemente|napfelkelte|sz[oő]l[oő]|domb|hegy|kil[aá]t[aá]s|landscape|panorama|view|field|meadow|forest|river|lake|sunset|sunrise|vineyard|hill|valley|landschaft|pogled|uvala|pla[zž]a|otok|polje|[sš]uma|rijeka|jezero|zalazak|more\b|bay|coast|beach|gorge|canyon|cove|cape|island|islet|mountain|peak|lagoon|seaside|shore|cliff|olive|παραλ[ιί]|θ[αά]λασσ|κ[οό]λπ|βουν|φαρ[αά]γγ|ηλιοβασ[ιί]λ|θ[εέ]α\b|ν[ηή]σ|λ[ιί]μν|ακτ[ηή]|ελι[εέ]ς|τοπ[ιί]ο|πανορ[αά]μ/i;
const TOWN_WORD = /utca|\bt[eé]r\b|street|square|station|[aá]llom[aá]s|building|[eé]p[uü]let|h[aá]z\b|house|hotel|bus|tram|car\b|aut[oó]|road|\b[uú]t\b|bridge|h[ií]d|stadion|stadium|interior|museum|m[uú]zeum|plaque|t[aá]bla|monument|szobor|statue|shop|market|church|chapel|monastery|harbou?r|port\b|οδ[οό]ς|πλατε[ιί]α|εκκλησ|να[οό]ς|μοναστ|μουσε[ιί]|σταθμ|κτ[ιί]ριο|ξενοδοχ|λιμ[αά]ν/i;
const lookRank = (c: Cand): number => (rated.has(`File:${c.title}`) ? -4 : 0) + (byNature.has(`File:${c.title}`) ? -3 : 0) + (byDeep.has(`File:${c.title}`) ? -2 : 0) + (LAND_WORD.test(c.title) ? 0 : 1) + (TOWN_WORD.test(c.title) ? 2 : 0);
const open = cands.filter((c) => !c.why).sort((a, b) => lookRank(a) - lookRank(b));
console.log(`${unit}: ${open.length} jelölt a licenc-, név- és helyszűrő után`); // i18n-exempt: operator log
if (!(await photoKindAvailable())) {
  console.error("a CLIP-modell hiányzik: a képszabályok nem futhatnak"); // i18n-exempt: operator log
  process.exit(2);
}

// ④ the picture rules, one download at a time (polite). Every verdict is kept in <dir>/verdicts.json as it is made, so a
// broken run (a dropped connection, a timeout) goes on where it stopped — a picture is never judged twice.
const verdictFile = path.join(outDir, "verdicts.json");
const verdicts: Record<string, { why: string | null; rules?: number; townscape?: number | null; settlement?: string | null; tone?: boolean; toneFixed?: boolean }> = (() => {
  try {
    return JSON.parse(readFileSync(verdictFile, "utf8"));
  } catch {
    return {};
  }
})();
const kept: { c: Cand; buf: Buffer }[] = [];
let looked = 0;
async function download(url: string): Promise<Buffer | null> {
  for (let n = 0; n <= 6; n++) {
    try {
      wmGate();
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
      if (res.status === 429) {
        wmGate(true);
        await new Promise((r) => setTimeout(r, 20_000 * (n + 1)));
        continue;
      }
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch {
      await new Promise((r) => setTimeout(r, 5_000 * (n + 1)));
    }
  }
  return null;
}
// THE VERDICT CACHE'S RULES (12-07: 39 of the 47 picks of 12-06 were cached passes from before the excellence probe — the build
// refused them): a cached PASS counts only under the current rules; a refusal stays (a later rule never lets a refused picture in)
const HARVEST_RULES = 3; // 2: the excellence probe + the water rule (12-06); 3: the hero judge + the defect scan (rules 12, 12-08)
const { JUDGE_VERSION, defectScan, judgeTownCandidates } = await import("../src/media/townJudge.js");
const { heroCrops, heroFocus } = await import("../src/media/heroCrop.js");
/** rules 12: the library's own bar (stock-hero-regions.markJudged) already at the harvest — only a „jó” without a defect is picked. */
async function judgeWhy(raw: Buffer, c: Cand): Promise<string | undefined> {
  const f = await heroFocus(raw, "region").catch(() => null);
  const crops = f ? await heroCrops(raw, f.fx, f.fy).catch(() => null) : null;
  const style = def?.kind === "coast" ? "mediterranean" : def?.kind === "mountain" ? "alpine" : "rural";
  const r = await judgeTownCandidates(String(c.settlement ?? def?.name ?? unit), country, `A régió: ${def?.name ?? unit}.`, [{ id: "k1", buf: raw, title: c.title, ...(crops ? { crops } : {}) }], style as never, { landscape: true });
  const v = r.items[0];
  if (!v) return `bíró: nincs ítélet (${r.error ?? "?"})`;
  if (v.verdict !== "jó") return `bíró v${JUDGE_VERSION}: ${v.verdict} — ${v.reason.slice(0, 140)}`;
  const d = await defectScan(raw);
  if (d.error) return `hibakereső: ${d.error}`;
  return d.flaw ? `hibakereső: ${d.what.slice(0, 140)}` : undefined;
}
/** The whole chain on one picture: the reason it is refused, undefined when it passes, „retry” when a judge did not answer. */
async function evalWhy(c: Cand, raw: Buffer): Promise<string | undefined | "retry"> {
  const buf = await sharp(raw).rotate().resize(1280, 853, { fit: "cover", position: sharp.strategy.attention }).jpeg({ quality: 85 }).toBuffer();
  let why =
    (await notLandscapeWhy(buf)) ??
    (await closeUpWhy(buf)) ??
    (await libraryFlawWhy(buf)) ??
    (await dullLandscapeWhy(buf)) ??
    (await notExcellentWhy(buf, country)) ??
    (await barrenHeroWhy(buf, "landscape", undefined, undefined, { foreign: true }).catch(() => null)) ??
    undefined;
  // THE WATER RULE (12-06, engine/stock.shoreRefusal — a sea picture only ≤ 2 km from the sea, a lake picture only on its own
  // lake, an island's picture only on that island): a picture that would open none of the unit's waiting leads is not taken
  if (!why && waiting.length) {
    const e = { file: c.title, category: KIND_CATEGORY[def?.kind ?? "plain"] ?? "landscape-plain", lat: c.lat, lon: c.lon } as never;
    if (!waiting.some((w) => shoreRefusal({ geo: w }, e) === null)) why = `egy várakozó leadet sem nyitna (${shoreRefusal({ geo: waiting[0]! }, e)})`;
  }
  if (why) return why;
  c.townscape = await townscapeMass(buf);
  c.settlement = nearestSettlement(c.lat, c.lon, country);
  const j = await judgeWhy(raw, c);
  // a judge / scan that did not answer is not a verdict: not cached, a later run judges it again
  if (j && /nincs ítélet|hibakereső: (?:a |az )/.test(j)) {
    process.stdout.write(`… ${c.title}: ${j}\n`);
    return "retry";
  }
  return j;
}
for (const c of open) {
  const cached = verdicts[c.title];
  const known = cached && !(cached.why && TONE_FIX_WHY.test(cached.why) && !cached.tone) && (cached.why || cached.rules === HARVEST_RULES) ? cached : undefined;
  if (known?.why) {
    c.why = known.why;
    continue;
  }
  if ((looked >= max || kept.length >= want) && !known) {
    c.why = "nem nézve (--max)";
    continue;
  }
  if (!known) looked++;
  const raw = await download(c.thumb!);
  await new Promise((r) => setTimeout(r, 1500));
  if (!raw) {
    c.why = "letöltés nem sikerült";
    continue;
  }
  let buf = await sharp(raw).rotate().resize(1280, 853, { fit: "cover", position: sharp.strategy.attention }).jpeg({ quality: 85 }).toBuffer();
  if (known) {
    c.townscape = known.townscape ?? null;
    c.settlement = known.settlement ?? null;
    c.toneFixed = known.toneFixed === true;
    kept.push({ c, buf });
    continue;
  }
  // THE TONE FIX (12-10, coordinator): a picture refused only for haze / greyness gets one automatic correction and meets the
  // whole chain again; the corrected picture is the one the build keeps (picks `toneFixed`)
  let res = await evalWhy(c, raw);
  if (res === "retry") continue;
  if (res && TONE_FIX_WHY.test(res)) {
    const fixed = await toneFix(raw);
    const again = await evalWhy(c, fixed);
    if (again === "retry") continue;
    res = again ? `${again} (tónusjavítva)` : undefined;
    c.toneFixed = true;
    if (!res) buf = await sharp(fixed).resize(1280, 853, { fit: "cover", position: sharp.strategy.attention }).jpeg({ quality: 85 }).toBuffer();
  }
  c.why = res ?? undefined;
  // an UNCALIBRATED country (stock-hero-regions.excellenceProbeFor → null): the picture passed every rule before the probe —
  // it is the calibration sample (scripts/excellence-calibrate.mts reads it from candidates.json), and the refusal is NOT
  // cached: once the country's probe exists the next run judges it again
  if (c.why && /kiválóság-kalibráció/.test(c.why)) continue;
  if (!c.why) {
    kept.push({ c, buf });
    process.stdout.write(`✓ ${c.title}\n`);
  }
  verdicts[c.title] = { why: c.why ?? null, rules: HARVEST_RULES, ...(c.toneFixed ? { tone: true } : {}), ...(c.why ? {} : { townscape: c.townscape ?? null, settlement: c.settlement ?? null, ...(c.toneFixed ? { toneFixed: true } : {}) }) };
  writeFileSync(verdictFile, JSON.stringify(verdicts));
}

// the contact sheet: 4 × 3 per page, numbered, with the townscape mass and the nearest settlement
const W = 400;
const H = 267;
const LABEL = 34;
for (let p = 0; p * 12 < kept.length; p++) {
  const page = kept.slice(p * 12, p * 12 + 12);
  const tiles = await Promise.all(
    page.map(async ({ c, buf }, i) => {
      const n = p * 12 + i + 1;
      c.sheet = n;
      const txt = `${n} · ${(c.licence ?? "").replace(/[<&>]/g, "")} · ${(c.settlement ?? "?").replace(/[<&>]/g, "")} · város ${c.townscape != null ? c.townscape.toFixed(2) : "?"}${(c.townscape ?? 0) >= TOWNSCAPE_MIN ? " (kötött)" : ""}`;
      const label = Buffer.from(`<svg width="${W}" height="${LABEL}"><rect width="100%" height="100%" fill="white"/><text x="6" y="23" font-size="18" font-family="sans-serif">${txt}</text></svg>`);
      const img = await sharp(buf).resize(W, H).toBuffer();
      return { input: await sharp({ create: { width: W, height: H + LABEL, channels: 3, background: "#fff" } }).composite([{ input: img, top: 0, left: 0 }, { input: label, top: H, left: 0 }]).jpeg().toBuffer(), left: (i % 4) * W, top: Math.floor(i / 4) * (H + LABEL) };
    }),
  );
  await sharp({ create: { width: 4 * W, height: 3 * (H + LABEL), channels: 3, background: "#fff" } }).composite(tiles).jpeg({ quality: 80 }).toFile(path.join(outDir, `sheet-${p + 1}.jpg`));
}
if (picksFile) {
  const picks = (() => {
    try {
      return JSON.parse(readFileSync(picksFile, "utf8")) as Record<string, unknown>;
    } catch {
      return {} as Record<string, unknown>;
    }
  })();
  const category = KIND_CATEGORY[def?.kind ?? "plain"] ?? "landscape-plain";
  for (const { c } of kept) picks[c.title] = { country, lat: Number(c.lat.toFixed(4)), lon: Number(c.lon.toFixed(4)), category, unit, licence: c.licence, ...(c.toneFixed ? { toneFixed: true } : {}) };
  writeFileSync(picksFile, JSON.stringify(Object.fromEntries(Object.entries(picks).sort(([a], [b]) => a.localeCompare(b))), null, 1) + "\n");
}
writeFileSync(path.join(outDir, "candidates.json"), JSON.stringify({ unit, country, spots, looked, kept: kept.length, cands }, null, 1));
const reasons = new Map<string, number>();
for (const c of cands) if (c.why) reasons.set(c.why.replace(/\(.*$/, "").trim(), (reasons.get(c.why.replace(/\(.*$/, "").trim()) ?? 0) + 1);
console.log(`${unit}: ${kept.length} kép maradt (${looked} nézve) — elutasítva: ${[...reasons].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([r, n]) => `${r} ${n}`).join(" · ")}`); // i18n-exempt: operator log
process.exit(0);
