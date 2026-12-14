// THE BASE HERO'S LANDSCAPES UNDER THE BARREN-HERO RULE (brief hero-kopar-szikla-vis, 2026-12-01 — the owner on
// /jovahagyas: „Vis településnek a lead ormótlan nagy szikla a hőse. Egy kopár szikla.” — the library's coast landscape
// `landscape-coast-c83500ec984` was a barren karst hilltop). 12-01 17:00 (ADR-0534): + a settlement in a library picture
// (Móricgát opened on another village's wine-cellar row), the scene flaws, a cable, a portrait strip.
//
// Every landscape of the stock library (public/assets/stock/manifest.json, category landscape-*) is measured with the rule
// (src/media/heroRegions.ts, subject „landscape”: no bare rock, a landscape a guest recognises the area by) in the three
// hero views, and the refused ones carry the reason in `heroBarren` — the base hero (engine/stock.stockBaseHero) never
// takes them, the chain's barren-hero look (mockRefresh.markBarrenHeroPlans) re-renders the waiting plans that show one.
// scripts/stock-build.mts runs it after every build, so a new library picture is measured before it can open a page.
//
//   npx tsx scripts/stock-hero-regions.mts            write the marks (only `heroBarren` changes)
//   npx tsx scripts/stock-hero-regions.mts --check    list, write nothing; exit 1 when a mark is missing or stale
// Exit 2 when the CLIP model is missing (nothing can be measured).
import { SIGNAGE_MAX } from "../src/media/signage.js";
import { LANDSCAPE_UNITS, landscapeUnitAt } from "../src/engine/landscapeUnit.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { classifyPhotoBuffer, clipImageEmbedding, photoKindAvailable } from "../src/media/photoKind.js";
import PHOTO_KIND_LABELS from "../src/media/photoKindLabels.json" with { type: "json" };
import FLAW_LABELS from "../src/media/libraryFlawLabels.json" with { type: "json" };
import EXCELLENCE from "../src/media/libraryExcellenceProbe.json" with { type: "json" };
import { scoreTownEmbedding, townJudgeInput } from "../src/media/townPick.js";
import TOWN_LABELS from "../src/media/townPickLabels.json" with { type: "json" };
import { barrenHeroWhy } from "../src/media/heroRegions.js";
import { hazyHeroWhy } from "../src/media/ownHeroFit.js";
import { appealOfBuffer, appealOfEmbedding } from "../src/media/heroAppeal.js";
import sharp from "sharp";
import { readSceneText } from "../src/media/sceneText.js";
import { foreignSignWhy } from "../src/media/foreignSign.js";

const ROOT = path.resolve(process.cwd(), "public/assets/stock");
const MANIFEST = path.join(ROOT, "manifest.json");

interface Entry {
  file: string;
  category: string;
  heroBarren?: string;
  [k: string]: unknown;
}

/**
 * A library landscape's mean saturation under this is a grey / neutral picture (12-03, coordinator, two „Rossz főkép” marks —
 * the owner: „csak egy szürke háttér”). Measured 12-03 on the 29 library landscapes: the grey lake hazes and the washed-out
 * view sat at 0.06–0.13, every coloured landscape at 0.16 or more.
 */
export const LIBRARY_SAT_MIN = 0.15;
/**
 * A library landscape's aesthetic score (heroAppeal) under this never opens a page. Stricter than the own photo's floor
 * (APPEAL_AES_MIN 4.5): a sample picture stands in for the place and must be plainly good. Measured 12-03: the blurred
 * train-window view (Anonymus, Siófok — the second mark) 4.81, every other unmarked landscape 5.06 or more.
 */
export const LIBRARY_AES_MIN = 5.0;
/**
 * BLEAK — a library landscape whose „dull scene” mass (heroAppeal: an empty field, bare ground …) reaches this never opens a
 * page (12-06, coordinator: the Mecsek harvest's dried lake bed passed every rule and only the eye refused it — „gépi
 * szabály fogja meg, ne a szemed”). Measured 12-06: the dried bed 0.96 / 0.99, every opening library landscape 0.91 or less.
 */
export const LIBRARY_DULL_MAX = 0.95;

/** Mean HSV saturation of the picture (0–1), on a 200 px copy. */
export async function meanSaturation(buf: Buffer): Promise<number> {
  const { data } = await sharp(buf).resize(200).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let sat = 0;
  for (let i = 0; i < data.length; i += 3) {
    const mx = Math.max(data[i]!, data[i + 1]!, data[i + 2]!);
    const mn = Math.min(data[i]!, data[i + 1]!, data[i + 2]!);
    sat += mx ? (mx - mn) / mx : 0;
  }
  return sat / (data.length / 3);
}

/**
 * Why a library landscape is too grey, hazy or poor to open a page (Hungarian, operator-facing), or null. The own hero's
 * haze rule (ownHeroFit.hazyHeroWhy), a grey / neutral rule and a library aesthetic floor. Not the appeal's „dull scene”
 * mass: tuned on lodging photos, it refuses a plain wheat field or a mountain meadow as „an empty field” (measured 12-03).
 */
export async function dullLandscapeWhy(buf: Buffer): Promise<string | null> {
  const sat = await meanSaturation(buf);
  if (sat < LIBRARY_SAT_MIN) return `szürke, semleges kép (telítettség ${sat.toFixed(2)} < ${LIBRARY_SAT_MIN})`;
  const hazy = await hazyHeroWhy(buf);
  if (hazy) return hazy;
  const a = await appealOfBuffer(buf);
  if (a && a.aes < LIBRARY_AES_MIN) return `kevéssé vonzó mintakép (esztétika ${a.aes.toFixed(2)} < ${LIBRARY_AES_MIN})`;
  if (a && a.dull >= LIBRARY_DULL_MAX) return `sivár kép (üres mező, csupasz talaj — sivárság ${a.dull.toFixed(2)} ≥ ${LIBRARY_DULL_MAX})`;
  return null;
}

/**
 * LIBRARY ADMISSION — ONLY A LANDSCAPE (12-04, coordinator, §2c: „a gép ítél, nem a szem”): a harvested picture that is not
 * an outdoor view (food, a plate, a bus or train, an interior, a group of people, a map, a postcard or painting, a spa
 * building) never enters the stock library. The judge is the town picker's subject round (media/townPick
 * scoreTownEmbedding: town / landscape / 29 forbidden subjects) on the same CLIP embedding. Not the outdoor pair: it
 * scored plain hill landscapes 0.30–0.43 (measured 12-04).
 * Measured 12-04: the 100 library landscapes (opening and gallery) — all taken (forbidden mass ≤ 0.47, no single forbidden
 * label above 0.18); 268 machine-screened harvest candidates by eye — every food, plate, bus, train, interior, spa hall,
 * crowd, map and coat of arms refused. Paintings and old postcards slip through (artwork mass 0.05–0.26, the library's
 * sunset photo 0.23): historicWorkWhy below refuses them by the file's categories.
 */
export const LIBRARY_BAD_MAX = 0.5;
export const LIBRARY_BAD_LABEL_MAX = 0.25;
const LIBRARY_REFUSED_TOP = new Set(["a thermal spa building"]);

/** Why a picture is not a landscape the library may take (Hungarian, operator-facing), or null. Null too without the model. */
export async function notLandscapeWhy(buf: Buffer): Promise<string | null> {
  const emb = await clipImageEmbedding(await townJudgeInput(buf));
  if (!emb) return null;
  const s = scoreTownEmbedding(emb);
  // 12-06 (quality coordinator, Illaberek / Eger): a campaign banner, a billboard, big lettering never enters the library (signage.ts)
  if ((s.sign ?? 0) >= SIGNAGE_MAX) return `molinó / reklám / nagy felirat a képen (${(s.sign ?? 0).toFixed(2)})`;
  if (s.bad >= LIBRARY_BAD_MAX) return `nem tájkép: ${s.topBad} (tiltott tárgy ${s.bad.toFixed(2)} ≥ ${LIBRARY_BAD_MAX})`;
  if (s.topBadP >= LIBRARY_BAD_LABEL_MAX) return `nem tájkép: ${s.topBad} (${s.topBadP.toFixed(2)} ≥ ${LIBRARY_BAD_LABEL_MAX})`;
  if (LIBRARY_REFUSED_TOP.has(s.top)) return `nem tájkép: ${s.top}`;
  return null;
}

/**
 * NOT A CLOSE-UP (12-05, the attribution harvest's first unit: a single poppy among grasses, a stock site's mark in its corner,
 * passed every landscape rule): the lodging-photo judge (photoKind) names its subject; when that is one of its DETAIL labels
 * (a flower bed close-up, a potted plant, a vase, a plate …) the picture shows a thing, not the area — it never enters the
 * library. Measured 12-05 on the library's landscapes: none has a detail label on top (lake shore, castle, view, street …).
 */
const DETAIL_LABELS = new Set(((PHOTO_KIND_LABELS as unknown as { labels: { kind: string; label: string }[] }).labels ?? []).filter((l) => l.kind === "detail").map((l) => l.label));
export async function closeUpWhy(buf: Buffer): Promise<string | null> {
  const v = await classifyPhotoBuffer(buf).catch(() => null);
  return v && DETAIL_LABELS.has(v.label) ? `közeli részlet, nem tájkép: ${v.label}` : null;
}

/**
 * NOT A FLAWED SCENE (12-06, the attribution harvest): a library landscape must plainly be a good view of the area. The CLIP
 * judge against the library-flaw labels (libraryFlawLabels.json): seven flaw kinds — scruffy vegetation, people at an event,
 * shops and signboards, industrial sheds, power poles, a muddy track, bare winter trees — against fifteen good-landscape
 * scenes (lush forest, vineyard, sea coast, village among fields from the air …). A picture whose flaw mass reaches the bar
 * never enters the library; the reason names the heaviest flaw.
 * Measured 12-06: the 78 opening library landscapes — all ≤ 0.27; the first blind harvest round on the plains (Szatmár,
 * Nyírség, Körös–Maros, 11 machine survivors): seven of the eight the eye calls poor or bad ≥ 0.41 (a goulash festival 1.00,
 * beer kiosks 0.96, a fish pond under a grey sky 0.68, a road with a pylon 0.67, livestock sheds 0.65, a muddy track 0.47,
 * a bare forest 0.41); a scruffy vineyard (fixture) and a rust-coloured floodplain (fixture) refused.
 * Haze and overcast labels were measured and NOT used: they ranked a Rovinj sunset (0.79) and sunny Croatian mountains
 * above the hazy coast that the eye refused.
 */
export const LIBRARY_FLAW_MAX = 0.35;
const FLAWS = (FLAW_LABELS as unknown as { labels: { kind: string; label: string; embed: number[] }[] }).labels;
const FLAW_KIND_HU: Record<string, string> = {
  shabby: "elhanyagolt, kopott növényzet",
  people: "emberek, rendezvény",
  commercial: "üzletsor, cégtáblák",
  industrial: "ipari telep, istálló",
  utility: "villanyoszlop, vezeték",
  track: "sáros dűlőút",
  bare: "kopár, lombtalan fák",
};
/** The flaw mass of an image (0–1, 1 − the good-landscape mass) and its heaviest flaw kind, or null without the model. */
export async function libraryFlaw(buf: Buffer): Promise<{ mass: number; kind: string } | null> {
  const emb = await clipImageEmbedding(buf).catch(() => null);
  if (!emb) return null;
  const n = Math.hypot(...emb) || 1;
  const sim = FLAWS.map((l) => (100 * l.embed.reduce((a, x, i) => a + x * (emb[i] ?? 0), 0)) / n);
  const mx = Math.max(...sim);
  const ex = sim.map((v) => Math.exp(v - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  const byKind = new Map<string, number>();
  FLAWS.forEach((l, i) => byKind.set(l.kind, (byKind.get(l.kind) ?? 0) + ex[i]! / sum));
  const flaws = [...byKind].filter(([k]) => k !== "ok").sort((x, y) => y[1] - x[1]);
  return { mass: 1 - (byKind.get("ok") ?? 0), kind: flaws[0]?.[0] ?? "" };
}
export async function libraryFlawWhy(buf: Buffer): Promise<string | null> {
  const f = await libraryFlaw(buf);
  return f && f.mass >= LIBRARY_FLAW_MAX ? `hibás látvány: ${FLAW_KIND_HU[f.kind] ?? f.kind} (hibatömeg ${f.mass.toFixed(2)} ≥ ${LIBRARY_FLAW_MAX})` : null;
}

/**
 * A Commons file whose categories mark a historical work — a painting, an old postcard or print, a scanned archive photo
 * (PD-old / PD-Art / PD US expiry, artworks, Library of Congress) — is not a present-day photograph of the place and never
 * enters the library. The picture judge cannot tell them apart (12-04: paintings scored 0.05–0.26 on the artwork labels,
 * the library's sunset photo 0.23); the file's categories can. Measured 12-04: the 91 Commons files of the library — 0
 * matches; the 6 paintings and postcards the picture rule let through — all 6 match.
 */
export const HISTORIC_WORK_CATEGORY = /PD-old|PD-Art|PD US|Artworks|paintings|Postcards|Library of Congress|lithograph|engraving|drawings|old maps|photochrom/i;

/** Why a Commons file's categories (extmetadata Categories, „|”-separated) refuse it from the library, or null. */
export function historicWorkWhy(categories: string): string | null {
  const m = HISTORIC_WORK_CATEGORY.exec(categories);
  return m ? `nem mai fénykép: történeti mű (kategória: ${m[0]})` : null;
}

/**
 * A TOWNSCAPE BINDS TO ITS SETTLEMENT (12-04, owner via the coordinator — the Balatonfüred Tagore promenade opened four other
 * Balaton towns' pages): the probability mass of the town picker's townscape labels (a promenade, a harbour with an old town,
 * a historic square, a church, a castle, a street, a skyline, a spa building, a town panorama — not „a beach”, which is open
 * shore). At or above TOWNSCAPE_MIN the picture shows a place of one settlement and opens only that settlement's pages
 * (StockEntry.town). Measured 12-04 on the 61 opening library landscapes: every promenade, pier, harbour, old town and the
 * hotel scored ≥ 0.33 (the hotel 0.332, the Tagore promenade 0.58); open riverbanks and bays scored up to 0.66 too — the
 * threshold binds those as well (a wrong place is worse than a picture fewer: the owner's call, 12-04).
 */
export const TOWNSCAPE_MIN = 0.33;
const TOWNSCAPE_OPEN = new Set(["a beach with clear sea water"]);

/** The townscape mass of a picture (0–1), or null without the model. */
export async function townscapeMass(buf: Buffer): Promise<number | null> {
  const emb = await clipImageEmbedding(await townJudgeInput(buf));
  if (!emb) return null;
  const labels = (TOWN_LABELS as unknown as { labels: { kind: string; label: string; embed: number[] }[] }).labels.filter((l) => !l.kind.startsWith("q"));
  const n = Math.hypot(...emb) || 1;
  const sim = labels.map((l) => (100 * l.embed.reduce((a, x, i) => a + x * (emb[i] ?? 0), 0)) / n);
  const mx = Math.max(...sim);
  const ex = sim.map((v) => Math.exp(v - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  return labels.reduce((a, l, i) => a + (l.kind === "town" && !TOWNSCAPE_OPEN.has(l.label) ? ex[i]! / sum : 0), 0);
}

/**
 * Does the file's TITLE name another place than its GPS? (12-06: „Balaton (200922297).jpeg” — a view over the lake — carried
 * the uploader's default GPS in the Kiskunság and opened six Kiskunság leads' pages.) The title's named places: the
 * landscape units' own names (Balaton, Bakony, Mátra …) and the country's settlements (5+ letters, one point, an unambiguous
 * name). When the title names any and none of them lies in the GPS's own unit, the file has no reliable place: the reason.
 */
export function titledPlaceWhy(title: string, lat: number, lon: number, country: string): string | null {
  const cc = country.toUpperCase();
  const gpsUnit = landscapeUnitAt(lat, lon, cc)?.key;
  if (!gpsUnit) return null;
  const named = new Map<string, string>();
  for (const u of LANDSCAPE_UNITS[cc] ?? []) {
    for (const w of u.name.split(/[\s,()–-]+/)) if (/^\p{Lu}\p{Ll}{4,}$/u.test(w) && !/^(Alsó|Felső|Közép|Külső|Belső|Kis|Nagy)/.test(w)) named.set(w, u.key);
  }
  let rows: (string | number)[][] = [];
  try {
    rows = JSON.parse(readFileSync(`src/countryLexicon/settlements/${cc.toLowerCase()}.json`, "utf8")).settlements;
  } catch {
    rows = [];
  }
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(r[0] as string, (seen.get(r[0] as string) ?? 0) + 1);
  for (const r of rows) {
    const n = r[0] as string;
    if (r.length !== 3 || n.length < 5 || seen.get(n) !== 1 || named.has(n)) continue;
    const k = landscapeUnitAt(r[1] as number, r[2] as number, cc)?.key;
    if (k) named.set(n, k);
  }
  const t = title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "");
  const hits: [string, string][] = [];
  for (const [n, k] of named) if (new RegExp(`(^|[^\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`, "u").test(t)) hits.push([n, k]);
  if (!hits.length || hits.some(([, k]) => k === gpsUnit)) return null;
  return `a fájl címe más helyet nevez (${hits.map(([n]) => n).join(", ")}), mint a GPS-e (${gpsUnit}) — a hely megbízhatatlan`;
}

/** The settlement nearest a point (the Wikidata settlement table of the country), within maxKm, or null. */
export function nearestSettlement(lat: number, lon: number, country: string, maxKm = 8): string | null {
  let rows: (string | number)[][];
  try {
    rows = JSON.parse(readFileSync(`src/countryLexicon/settlements/${country.toLowerCase()}.json`, "utf8")).settlements;
  } catch {
    return null;
  }
  let best: string | null = null;
  let bestKm = maxKm;
  const rad = Math.PI / 180;
  for (const r of rows) {
    for (let i = 1; i + 1 < r.length; i += 2) {
      const la = r[i] as number;
      const lo = r[i + 1] as number;
      const x = (lo - lon) * rad * Math.cos(((la + lat) / 2) * rad);
      const y = (la - lat) * rad;
      const km = Math.hypot(x, y) * 6371;
      if (km < bestKm) {
        bestKm = km;
        best = r[0] as string;
      }
    }
  }
  return best;
}

/** Measure the library's landscapes; returns the entries with `heroBarren` set or cleared, and how many changed. */
export async function markBarrenLandscapes(entries: Entry[], log: (s: string) => void = () => undefined): Promise<{ entries: Entry[]; changed: number; barren: number }> {
  let changed = 0;
  let barren = 0;
  const out: Entry[] = [];
  for (const e of entries) {
    if (!e.category.startsWith("landscape-")) {
      out.push(e);
      continue;
    }
    // a library picture is no place's own picture (`foreign`, 12-01 Móricgát): one that shows a settlement is never a base hero
    const buf = readFileSync(path.join(ROOT, e.file));
    // …and a grey, hazy or poor one (dullLandscapeWhy, 12-03) — the same mark: the base hero never takes it
    const why = (await barrenHeroWhy(buf, e.category === "landscape-coast" ? "coast" : "landscape", undefined, undefined, { foreign: true })) ?? (await dullLandscapeWhy(buf));
    const { heroBarren: was, ...rest } = e;
    const next: Entry = why ? { ...rest, heroBarren: why } : (rest as Entry);
    if ((was ?? null) !== (why ?? null)) changed++;
    if (why) barren++;
    log(`${why ? "✗" : "✓"} ${e.file}${why ? `  — ${why}` : ""}`); // i18n-exempt: operator log
    out.push(next);
  }
  return { entries: out, changed, barren };
}

/**
 * ONE OPENER PER VIEW (12-06, coordinator: „csak a jobbik nyit”): two library landscapes showing the same view — the same
 * village from the same hill, the same forest bridge, the same frozen river bend — would open neighbouring pages with one
 * picture twice. When two opening landscapes' CLIP embeddings reach this cosine, only the one with the higher appeal keeps
 * opening; the other is marked (heroBarren) and stays in the gallery pool.
 * Measured 12-06: the four closest pairs of the library (0.959, 0.944, 0.941, 0.932) are all the same view; the next pairs
 * (≤ 0.928) are different places. The Mecsek harvest's seven frames of one winter panorama: 0.83–0.98.
 */
export const LIBRARY_SAME_VIEW_MIN = 0.93;
export async function markDuplicateViews(entries: Entry[], log: (s: string) => void = () => undefined): Promise<{ entries: Entry[]; marked: number }> {
  const open: { i: number; v: number[]; aes: number }[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (!e.category.startsWith("landscape-") || e.heroBarren) continue;
    const emb = await clipImageEmbedding(readFileSync(path.join(ROOT, e.file))).catch(() => null);
    if (!emb) continue;
    const n = Math.hypot(...emb) || 1;
    open.push({ i, v: Array.from(emb, (x) => x / n), aes: appealOfEmbedding(emb).aes });
  }
  open.sort((a, b) => b.aes - a.aes);
  const kept: typeof open = [];
  const out = [...entries];
  let marked = 0;
  for (const o of open) {
    const twin = kept.find((k) => k.v.reduce((s, x, j) => s + x * o.v[j]!, 0) >= LIBRARY_SAME_VIEW_MIN);
    if (!twin) {
      kept.push(o);
      continue;
    }
    const why = `ugyanaz a látvány, mint ${entries[twin.i]!.file} (az nyit)`;
    out[o.i] = { ...entries[o.i]!, heroBarren: why };
    marked++;
    log(`≡ ${entries[o.i]!.file} — ${why}`); // i18n-exempt: operator log
  }
  return { entries: out, marked };
}


// THE EXCELLENCE PROBE (12-06, coordinator: „a »kiváló« ítéletet a gép hozza” — the owner's rule of 11-23: a lead without its own
// picture opens on an approved, characteristic and EXCELLENT picture; a weak one rather waits). A logistic probe on the CLIP
// image embedding (src/media/libraryExcellenceProbe.json), trained on the library's 74 openers judged blind and checked blind
// on 24 unseen candidates: above the threshold 6 excellent, 0 weak, 0 bad (AUC 0.89). Brightness, saturation, sharpness and
// the aesthetic head did not separate (AUC 0.45–0.61). Recall is ~60 %: an excellent picture may stay out — never a weak one in.
export const EXCELLENCE_PROBE = EXCELLENCE as ExcellenceProbe;
export interface ExcellenceProbe {
  readonly threshold: number;
  readonly bias: number;
  readonly weights: readonly number[];
  readonly country?: string;
  readonly trainedOn?: string;
  readonly blind?: string;
  /** 12-14: the calibration showed the CLIP probe does not separate in this country — the library judge decides alone. */
  readonly judgeOnly?: boolean;
}

// THE PROBE IS PER COUNTRY (12-13, coordinator „a kiválóság-szonda országonként kalibrált legyen” — GR-crete-west: the 12-06
// probe, trained on 74 HU/HR openers, scored Crete's coast -0.8…-1.8 („The coast near Chania” -1.34); 0 of 160 judged passed).
// A country's own calibration lives in src/media/excellenceProbes/<cc>.json (scripts/excellence-calibrate.mts: the library
// judge — subscription, never the API — labels a blind sample of ≥ 24 of the country's candidates, the probe and its threshold
// are fitted on part of it and checked on the rest). HU and HR keep the 12-06 probe and threshold byte for byte
// (scripts/excellence-probe-country-check.mts measures it). Any other country without its file has NO probe: its pictures wait
// („nincs kalibráció”) — a probe of another country's landscapes is not a measurement there.
export const PROBE_DIR = path.resolve(process.cwd(), "src/media/excellenceProbes");
// the 12-06 library's own countries (HU, HR, and its 3 „SI-x” landscapes, all three already barred): the old probe
const LEGACY_PROBE_COUNTRIES = new Set(["HU", "HR", "SI"]);
const probeCache = new Map<string, ExcellenceProbe | null>();
function probeFile(cc: string): ExcellenceProbe | null {
  if (probeCache.has(cc)) return probeCache.get(cc)!;
  const f = path.join(PROBE_DIR, `${cc.toLowerCase()}.json`);
  const probe = existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as ExcellenceProbe) : null;
  probeCache.set(cc, probe);
  return probe;
}
/** The excellence probe of a picture's country; HU / HR / unknown country → the 12-06 probe; an uncalibrated or judge-only
 *  country → null. */
export function excellenceProbeFor(country?: string | null): ExcellenceProbe | null {
  const cc = String(country ?? "").trim().toUpperCase();
  if (!cc || LEGACY_PROBE_COUNTRIES.has(cc)) return EXCELLENCE_PROBE;
  const p = probeFile(cc);
  return p && !p.judgeOnly ? p : null;
}
/** A country whose calibration found the probe does not separate (scripts/excellence-calibrate.mts ⑥): no probe, the library
 *  judge + the defect scan decide every picture. Never HU / HR / SI. */
export function excellenceJudgeOnly(country?: string | null): boolean {
  const cc = String(country ?? "").trim().toUpperCase();
  if (!cc || LEGACY_PROBE_COUNTRIES.has(cc)) return false;
  return probeFile(cc)?.judgeOnly === true;
}
/** The probe's score of a picture's embedding (raw, before normalising — the probe normalises). */
export function excellenceOfEmbedding(emb: ArrayLike<number>, probe: ExcellenceProbe = EXCELLENCE_PROBE): number {
  let n = 0;
  for (let i = 0; i < emb.length; i++) n += emb[i]! * emb[i]!;
  n = Math.sqrt(n) || 1;
  let z = probe.bias;
  for (let i = 0; i < emb.length; i++) z += probe.weights[i]! * (emb[i]! / n);
  return z;
}
/** Why a library landscape is not excellent (below its country's probe threshold), or null; null too without the model. */
export async function notExcellentWhy(buf: Buffer, country?: string | null): Promise<string | null> {
  if (excellenceJudgeOnly(country)) return null; // the library judge (harvest judgeWhy, markJudged) is the whole bar there
  const probe = excellenceProbeFor(country);
  if (!probe) return `nincs ${String(country).toUpperCase()} kiválóság-kalibráció (npx tsx scripts/excellence-calibrate.mts --country ${String(country).toUpperCase()})`;
  const emb = await clipImageEmbedding(buf).catch(() => null);
  if (!emb) return null;
  const s = excellenceOfEmbedding(emb, probe);
  return s < probe.threshold ? `nem kiváló (kiválóság ${s.toFixed(2)} < ${probe.threshold})` : null;
}

/** Marks every opening library landscape below the probe's threshold (heroBarren „nem kiváló …”); the build runs it. */
export async function markNotExcellent(entries: Entry[], log: (s: string) => void = () => undefined): Promise<{ entries: Entry[]; marked: number }> {
  const out = [...entries];
  let marked = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (!e.category.startsWith("landscape-") || e.heroBarren) continue;
    const why = await notExcellentWhy(readFileSync(path.join(ROOT, e.file)), String(e.country ?? e.region ?? "").slice(0, 2) || null);
    if (!why) continue;
    out[i] = { ...e, heroBarren: why };
    marked++;
    log(`▽ ${e.file} — ${why}`); // i18n-exempt: operator log
  }
  return { entries: out, marked };
}

/**
 * ANOTHER BUSINESS'S SIGN ON A LIBRARY LANDSCAPE (quality coordinator 12-07 — media/foreignSign.ts, judged as nobody's
 * picture): a restaurant's, shop's, bank's lettering or a lodging's name across an opening landscape marks it (heroBarren),
 * so no page opens on it. Measured 12-07: 0 of the library's 152 landscapes. Without the scene-text model nothing is marked.
 */
export async function markForeignSigns(entries: Entry[], log: (s: string) => void = () => undefined): Promise<{ entries: Entry[]; marked: number }> {
  const out = [...entries];
  let marked = 0;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (!e.category.startsWith("landscape-") || e.heroBarren) continue;
    const lines = await readSceneText(readFileSync(path.join(ROOT, e.file))).catch(() => null);
    const why = lines ? foreignSignWhy(lines, null) : null;
    if (!why) continue;
    out[i] = { ...e, heroBarren: why };
    marked++;
    log(`▤ ${e.file} — ${why}`); // i18n-exempt: operator log
  }
  return { entries: out, marked };
}

/**
 * THE JUDGE ON THE LIBRARY (rules 12, 12-08): a library landscape may open a page only if the hero judge (media/townJudge.ts,
 * the criteria of LANDSCAPE_JUDGE_VERSION — a crane / scaffolding / sign / cable / industry / grey light is „rossz”) calls its hero crops
 * „jó”. Measured 12-08: of 41 new harvested pictures the CLIP gates let through, a full-size look found 9 good, 13 weak, 19 bad
 * (transmitter masts, open-pit mines, a military helicopter, a tower crane, a campsite of cars). The verdict is stored on the
 * entry (judge / judgeV) and reused while the file (md5) and the criteria version stay; a judge that does not answer leaves the
 * picture unjudged — it is NOT admitted (heroBarren) until a later build judges it. `prior` gives the last manifest's entries
 * (their stored verdict); entries already in it without any verdict (the library before rules 12) are judged only with `all`.
 */
export async function markJudged(entries: Entry[], prior: readonly Entry[], opts: { all?: boolean } = {}, log: (s: string) => void = () => undefined): Promise<{ entries: Entry[]; judged: number; refused: number }> {
  const { LANDSCAPE_JUDGE_VERSION: JUDGE_VERSION, defectScan, judgeTownCandidates } = await import("../src/media/townJudge.js"); // the landscape criteria's own version
  const { heroCrops, heroFocus } = await import("../src/media/heroCrop.js");
  const byMd5 = new Map(prior.map((e) => [String(e.md5 ?? ""), e]));
  const out = [...entries];
  let judged = 0;
  let refused = 0;
  for (let i = 0; i < out.length; i++) {
    const e = out[i]!;
    if (!e.category.startsWith("landscape-") || (e.heroBarren && !String(e.heroBarren).startsWith("bíró:"))) continue;
    const was = byMd5.get(String(e.md5 ?? ""));
    if (was && Number(was.judgeV ?? 0) >= JUDGE_VERSION && was.judge) {
      const j = was.judge as { verdict: string; reason: string };
      out[i] = { ...e, judge: j, judgeV: was.judgeV, ...(j.verdict === "jó" ? {} : { heroBarren: `bíró: ${j.verdict} — ${j.reason}`.slice(0, 220) }) };
      if (j.verdict !== "jó") refused++;
      continue;
    }
    if (was && !was.judgeV && !opts.all) continue;
    const buf = readFileSync(path.join(ROOT, e.file));
    const f = await heroFocus(buf, "region").catch(() => null);
    const crops = f ? await heroCrops(buf, f.fx, f.fy).catch(() => null) : null;
    const unit = typeof e.lat === "number" && typeof e.lon === "number" ? landscapeUnitAt(e.lat, e.lon, String(e.country ?? e.region ?? "").slice(0, 2)) : null;
    const where = String(e.town ?? unit?.name ?? e.region ?? "a régió");
    const style = e.category === "landscape-coast" ? "mediterranean" : e.category === "landscape-mountain" ? "alpine" : "rural";
    const r = await judgeTownCandidates(where, String(e.region ?? "").slice(0, 2), `A régió: ${String(unit?.name ?? e.region ?? "")}.`, [{ id: "k1", buf, title: e.file, ...(crops ? { crops } : {}) }], style as never, { landscape: true });
    const v = r.items[0];
    judged++;
    if (!v) {
      out[i] = { ...e, heroBarren: e.heroBarren ?? `bíró: nincs ítélet (${r.error ?? "?"}) — a következő build újra ítéli` };
      refused++;
      log(`⚖ ${e.file} — nincs ítélet: ${r.error ?? "?"}`); // i18n-exempt: operator log
      continue;
    }
    let judge = { verdict: v.verdict as string, reason: v.reason.slice(0, 200) };
    // the defect scan on full-detail tiles (townJudge.defectScan): a „jó” with a crane / mast / cable / stamp / sign is „rossz”
    if (v.verdict === "jó") {
      const d = await defectScan(buf);
      if (d.error) {
        out[i] = { ...e, heroBarren: e.heroBarren ?? `bíró: hibakereső nem válaszolt (${d.error}) — a következő build újra ítéli` };
        refused++;
        log(`⚖ ${e.file} — hibakereső: ${d.error}`); // i18n-exempt: operator log
        continue;
      }
      if (d.flaw) judge = { verdict: "rossz", reason: `hibakereső: ${d.what}`.slice(0, 200) };
    }
    const { heroBarren: _hb, ...rest } = e;
    out[i] = { ...rest, judge, judgeV: JUDGE_VERSION, ...(judge.verdict === "jó" ? {} : { heroBarren: `bíró: ${judge.verdict} — ${judge.reason}`.slice(0, 220) }) };
    if (judge.verdict !== "jó") refused++;
    log(`⚖ ${e.file} — ${judge.verdict}: ${judge.reason.slice(0, 120)}`); // i18n-exempt: operator log
  }
  return { entries: out, judged, refused };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  if (!photoKindAvailable()) {
    console.error("a képfelismerő modell hiányzik — nincs mérés"); // i18n-exempt: operator log
    process.exit(2);
  }
  if (process.argv.includes("--judge")) {
    // rules 12: the judge over the current manifest (--all: the library before rules 12 too)
    const m = JSON.parse(readFileSync(MANIFEST, "utf8")) as { images: Entry[] } & Record<string, unknown>;
    const prior = process.argv.includes("--prior") ? (JSON.parse(readFileSync(process.argv[process.argv.indexOf("--prior") + 1]!, "utf8")) as { images: Entry[] }).images : m.images;
    const r = await markJudged(m.images, prior, { all: process.argv.includes("--all") }, (s) => console.log(s));
    writeFileSync(MANIFEST, JSON.stringify({ ...m, images: r.entries }, null, 2) + "\n");
    console.log(`⚖ ${r.judged} ítélet · ${r.refused} nem nyithat`); // i18n-exempt: operator log
    process.exit(0);
  }
  const check = process.argv.includes("--check");
  const m = JSON.parse(readFileSync(MANIFEST, "utf8")) as { images: Entry[] } & Record<string, unknown>;
  const r = await markBarrenLandscapes(m.images, (s) => console.log(s));
  const total = m.images.filter((e) => e.category.startsWith("landscape-")).length;
  console.log(`${total} tájkép · ${r.barren} nem lehet alap hős · ${r.changed} jel változna`); // i18n-exempt: operator log
  if (check) process.exit(r.changed ? 1 : 0);
  if (r.changed) writeFileSync(MANIFEST, JSON.stringify({ ...m, images: r.entries }, null, 2) + "\n");
}

/**
 * THE TONE FIX (12-10, Production coordinator — the Pixabay yield: of 158 Balaton candidates 49 fell on „fátyolos, lapos”
 * or „szürke, semleges” alone): a candidate refused ONLY for haze or greyness gets one automatic tone correction and then
 * meets the WHOLE chain again (landscape → close-up → flaw → dull → excellence probe → barren → judge → defect scan). No
 * other refusal is retried; the probe's threshold stays. The fixed file is the one the library keeps (manifest `toneFixed`).
 * The correction: per-channel levels stretched between the 1st and 99th percentile (auto-levels), a gentle local contrast
 * (CLAHE, slope 2 — the haze lift), a mild global contrast and at most +8 % saturation — never a pushed colour.
 */
export const TONE_FIX_WHY = /^(?:szürke, semleges kép|fátyolos, lapos kép)/;
export async function toneFix(buf: Buffer): Promise<Buffer> {
  const base = sharp(buf).rotate();
  const meta = await base.metadata();
  const tile = Math.max(32, Math.round(Math.min(meta.width ?? 1280, meta.height ?? 853) / 8));
  return base
    .normalise({ lower: 1, upper: 99 })
    .clahe({ width: tile, height: tile, maxSlope: 2 })
    .linear(1.05, -0.05 * 128)
    .modulate({ saturation: 1.08 })
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
}
