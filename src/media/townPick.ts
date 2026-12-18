// TOWN PHOTO PICKER — the pictures of a lead's TOWN for a mock without (enough) own photos
// (owner 2026-11-25, approved plan assets/design-refs/console/kepnelkuli-hero/, ADR-0479).
//
// Country-agnostic, automatic, no human curation, $0:
//   SOURCE  Wikimedia Commons only, free licences only (CC0 / CC BY / CC BY-SA / public domain);
//           licence, author and file page are kept and printed. Hot-linked from Wikimedia's CDN.
//   TIERS   ① the town: its Wikidata item (exact name, ≤ 25 km, most sitelinks) — image P18, the
//             Commons category tree (P373), title / full-text / Quality-image searches;
//           ② the landscape around the coordinate (Commons geosearch at the centre and 4 rings
//             ~12 km out) — ONLY a picture taken in the lead's OWN country (decided from the
//             picture's coordinate; no coordinate → not taken);
//           ③ the administrative region (Wikidata P131 chain, 2 levels; a whole country excluded).
//   JUDGE   the production CLIP model (media/photoKind.ts, local ONNX) — ONE embedding per photo,
//           scored against townPickLabels.json: round 1 = subject (town / landscape / 29 forbidden
//           subjects) + quality; round 2 = five yes/no questions (outdoors, wide, a view not a road,
//           not a sports ground, daylight) + the GPS rule (≤ 15 km from the town when the file has one).
//           Thresholds „Laza” (T 0.50 · Q 0.40 · B 0.25) — the second round does the strictness.
//   OUTPUT  3–6 hero candidates (shared out among the town's leads) and 4–6 LOCAL gallery pictures
//           (beach, main square, sight, landscape — round-robin), plus the sample-room STYLE of the
//           place (coast → mediterranean, mountains → alpine, city → urban, else rural).
//
// Measured on the 22-town plan sample (2026-11-24): 18 own town picture, 3 fallback, 1 none.

import sharp from "sharp";
import { dHashFromBuffer } from "../generator/photoHash.js";
import { hashDistance, NEAR_DUP_BITS } from "../engine/samePicture.js";
import { reverseGeocode } from "../scraper/enrichGeo.js";
import { namesTown } from "../generator/townPhoto.js";
import { classifyPhotoBuffer, clipImageEmbedding, clipImageEmbeddingCached, peopleMass, PEOPLE_OFF_PAGE, photoKindAvailable } from "./photoKind.js";
import LABELS from "./townPickLabels.json" with { type: "json" };
import { defectScan, JUDGE_VERSION, judgeTownCandidates, type JudgeItem, type JudgeVerdict } from "./townJudge.js";
import { graveSubject, personNamedTitle, townHeroRefusal } from "./townCurated.js";
import { cropBlamed, framedPicture, heroCrops, heroFocus, heroFocusAlternative } from "./heroCrop.js";
import { barrenHeroWhy } from "./heroRegions.js";
import { islandAt, shoreMapLoaded } from "../engine/shore.js";
import { SIGNAGE_MAX, signageMass } from "./signage.js";
import { countryLexicon, lexList } from "../countryLexicon.js";

/** Bump when the labels, the rules or the thresholds change: the send gate refuses an older pick. */
export const TOWN_PICK_VERSION = 6;
/**
 * THE CROP RULES (2026-11-29, brief hr-telepuleskep-minoseg — Makarska's hero showed the Biokovo rock face), stored with
 * the set (stats.rules): the judge rules on the HERO CROP a guest sees (heroCrop.ts — wide desktop band + phone screen, at
 * the focus point that shows the most of the place, kept as focusX / focusY and used by the page), with the place's
 * character (coast / mountains / city / countryside) in the criteria; never a framed picture; the landscape around
 * ≤ 15 km, the region ≤ 60 km.
 * ⛔ NOT a TOWN_PICK_VERSION bump: the send gate refuses an older version, and 4 019 waiting HU rows (+ 52 HR, measured
 * 11-29 on prod) carry a v6 town hero — a bump would strand them all at once. An older set stays valid; the chain upgrades
 * the sets of the waiting plans town by town (scripts/town-photo-gather.mts --upgrade) and marks those plans for the
 * re-pick (mock_artifact.inputs.townRepickDue → mockRefresh), so a bad crop is replaced, a good page is not held.
 */
// ⛔ NOT bumped for the 12-01 scene rules (ADR-0534 — Siófok's water tower, a cable, a run-down facade; ADR-0533 ⑤): they
// reach the sets through the picker (heroRegions before the judge) and the waiting-plan look (mockRefresh.markBarrenHeroPlans
// marks a failing set hero and sends only that set back to the upgrade lane, like a set of a city with a base hero whose
// population is not stored yet) — a bump would re-judge every set at once.
// 8 (12-05): a town with fewer than HEROES_WANT hero candidates after the first 60 town pictures has the rest judged too (TOWN_EXTRA_PASSES) — the upgrade
// lane re-picks only the sets that came out empty with pictures left unscored (scripts/town-photo-gather.mts)
// 12 (12-08): the judge refuses a crane / scaffolding / big sign anywhere in a crop and sees bigger crops (townJudge v8,
// JUDGE_VERSION); a set's hero judged under older criteria is judged again (prior) — the lane re-picks only such sets
// 13 (12-10, owner via the Production coordinator: „Ha tuti, hogy adott település van a képen, akkor fölőlem az összes lead is
// lehet nyitóképnek ugyanaz” — Szeged / Debrecen / Siófok had no opening picture): a PROVEN picture of the town (its Commons
// category tree, its Wikipedia articles' pictures, Wikidata P18 — Cand.proven) is not refused for a named building's facade,
// for not being a wide view or for the building's own lettering (only an advertising banner); the category tree is read up to
// 500 files, the articles' pictures are a source, the judge goes on longer; a proven hero has no live-plan ceiling
export const TOWN_PICK_RULES = 14;
/** Rules 8: more passes of 60 town pictures while the town has given no hero. */
export const TOWN_EXTRA_PASSES = 3;
/** Rules 9: the most judge calls one tier of one town takes before it gives up (a runaway bound — the candidates run out first). */
export const TOWN_JUDGE_CALLS_MAX = 12;
/** Rules 13: the judge budget while a tier has fewer than PROVEN_GOOD_MIN good heroes (coordinator 12-11: 60 calls, 360 pictures). */
export const TOWN_JUDGE_CALLS_GROWN = 60;
export const PROVEN_GOOD_MIN = 3;
/** Rules 13: a view word in a file title — ranked before the plain pictures for the judge. */
const VIEW_TITLE = /panoram|látkép|latkep|légifotó|legifoto|aerial|skyline|látvány|view|kilátás|pogled|veduta|ansicht|tisza|duna|danube|dunav|drava|dráva|balaton|part|shore|riva|obala|folyó|river|rijek|tér\b|square|trg|platz|promenad|sétány|setany|harbou?r|luka/i;
/** Rules 13: CLIP's suspicion under the refusal bar — a sports ground, a grave, a statue, a plaque somewhat likely. */
const suspicious = (s: TownScores): boolean => s.topBadP >= BAD_MAX / 2 || (s.x.sport ?? 1) < 0.7;
/** Rules 8: a coordinate-search picture this near the town's centre competes as a picture of the town (own-settlement checked). */
export const TOWN_CORE_KM = 4;
/** A town of at least this many people is a CITY: its page opens on a townscape — a library landscape never (render gate). */
export const CITY_POPULATION_MIN = 50_000;

/**
 * A town's population from its Wikidata item (P1082, the largest stated value; 0 = none stated), null when Wikidata does not
 * answer. One request — the waiting-plan look fills a set picked before the population was stored, without a re-pick.
 */
export async function wikidataPopulation(id: string): Promise<number | null> {
  if (!/^Q\d+$/.test(id)) return null;
  try {
    const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${id}&props=claims&format=json`, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return null;
    const it = ((await r.json()) as { entities?: Record<string, unknown> }).entities?.[id];
    const pops = claim(it, "P1082").map((v: any) => Number(String(v?.amount ?? "").replace(/^\+/, ""))).filter((x: number) => Number.isFinite(x) && x > 0);
    return pops.length ? Math.max(...pops) : 0;
  } catch {
    return null;
  }
}
/** The approved threshold variant (owner 2026-11-25: „Laza” + the second round). */
export const TOWN_PICK_THRESHOLD = "laza";
const T_MIN = 0.5;
const Q_MIN = 0.4;
const BAD_MAX = 0.25;

const UA = "CitovisoMockBot/1.0 (https://citoviso.com)";
const TIMEOUT_MS = 20000;
const HERO_MIN_W = 1600;
/** rules 12: the judge's crops are cut from this wide a file (960 px hid a distant crane — 12-08). */
const JUDGE_SRC_PX = 1280;
const HERO_MIN_RATIO = 1.3;
const GALLERY_MIN_W = 1200;
const GALLERY_MIN_RATIO = 1.2;
const TOWN_MAX_KM = 15;
/** Crop rules (TOWN_PICK_RULES 7): a landscape „around” the town is taken within this distance of it (measured 11-29: the hero of Uble (Lastovo)
 *  was Smokvica on Korčula, 20.7 km across the sea; Pasadur's a framed Zavalatica, 18.7 km). */
export const LAND_MAX_KM = 15;
/** Crop rules: a region picture WITH a coordinate is taken within this distance (Okrug Donji's hero was Baška on Krk, 200 km —
 *  a beach category under a namesake of the region's place). Without a coordinate the region item still vouches. */
export const REGION_MAX_KM = 60;
const WIKIDATA_MAX_KM = 25;
export const HEROES_MAX = 6;
export const HEROES_WANT = 3;
export const GALLERY_MAX = 6;
export const GALLERY_WANT = 4;

export type TownTier = "town" | "land" | "region";
export type TownStyle = "mediterranean" | "alpine" | "rural" | "urban";
export type GalleryBucket = "strand" | "square" | "sight" | "landscape";

/** One picked picture, as stored in town_photo_set and printed on the page. */
export interface TownPick {
  /** Hot-linked Wikimedia thumbnail (1920 px for a hero when the file is that wide, else 1280 px). */
  readonly url: string;
  readonly title: string;
  readonly pageUrl: string;
  readonly author: string;
  readonly license: string;
  readonly licenseUrl?: string;
  readonly tier: TownTier;
  /** Rank score (0.6 × subject + 0.4 × quality + bonuses). */
  readonly score: number;
  /** Distance of the file's GPS from the town centre, when the file has one. */
  readonly km?: number;
  /** rules 10 (coordinator 12-06): the file's own GPS (Commons), when it has one — the island rule reads it. */
  readonly lat?: number;
  readonly lon?: number;
  readonly bucket: GalleryBucket;
  readonly dhash?: string;
  /** May stand as the hero (≥ 1600 px, ≥ 1.3:1)? Gallery pictures may be smaller. */
  readonly heroOk: boolean;
  /** rules 13: proven to be of the town (category tree / article / P18, own-settlement checked) — no live-plan ceiling. */
  readonly proven?: boolean;
  /** v6: the final judge's verdict on this picture (media/townJudge.ts), when it was judged. */
  readonly judge?: { readonly verdict: JudgeVerdict; readonly reason: string };
  /** rules 12: the judge criteria version (townJudge.JUDGE_VERSION) of `judge` — an older one is judged again. */
  readonly judgeV?: number;
  /** Crop rules: the hero crop's focus point (CSS object-position x / y, 0–100; heroCrop.heroFocus) — the crop the judge saw. */
  readonly focusX?: number;
  readonly focusY?: number;
  /**
   * Brief hero-kopar-szikla-vis (2026-12-01): set by the chain's barren-hero look (mockRefresh.markBarrenHeroPlans) when the
   * picture, measured as the hero a page shows, is bare rock or a mountain face over a town strip (heroRegions.ts) — the
   * reason. Such a picture no longer opens a page (townCurated.townHeroesOnly drops it from the heroes at read time).
   */
  readonly barren?: string;
}

export interface TownPickInput {
  readonly city: string;
  /** ISO-2 of the lead's country. */
  readonly country: string;
  readonly lat: number;
  readonly lon: number;
  /** Wikipedia/Wikidata language of the country („hu”, „hr”…). */
  readonly lang: string;
  /**
   * rules 10 (coordinator 12-06, the town picture's ceiling — one town picture opens at most 3 live plans): how many excellent
   * heroes the town needs — ⌈its live leads / 3⌉. The judge does not stop at the first excellent picture of a tier, it goes on
   * until this many (or the candidates run out). Absent = 1 (one excellent hero is enough).
   */
  readonly heroesWant?: number;
  /** rules 12: heroes of the town's set judged under an older criteria version — they go back to the judge first. */
  readonly prior?: readonly { readonly title: string; readonly tier: TownTier; readonly proven?: boolean }[];
}

export interface TownPickStats {
  /** The crop rules the set was judged under (TOWN_PICK_RULES; absent = before 2026-11-29, the whole picture). */
  rules?: number;
  apiCalls: number;
  bytes: number;
  clipRuns: number;
  candidates: number;
  seconds: number;
  judgeCalls?: number;
  judgeCostUsd?: number;
  judgeError?: string;
  /** A SOURCE did not answer (Wikimedia / Wikidata error or outage, Nominatim refusal): the pick is „not known”, not „no
   *  good picture” — the caller must not store an empty result or set the leads aside (cit660f125d review, 2026-11-29). */
  sourceError?: string;
  /** The town's population (Wikidata P1082, the largest stated value) — a city opens on a townscape (CITY_POPULATION_MIN). */
  population?: number;
  rejected: Record<string, number>;
}

export interface TownPickResult {
  readonly tier: TownTier | "none";
  readonly heroes: readonly TownPick[];
  readonly gallery: readonly TownPick[];
  readonly style: TownStyle;
  readonly wikidata?: string;
  readonly stats: TownPickStats;
}

/** Round-1 + round-2 scores of one picture. */
export interface TownScores {
  readonly town: number;
  readonly land: number;
  readonly bad: number;
  readonly q: number;
  readonly top: string;
  readonly topKind: string;
  readonly topBad: string;
  readonly topBadP: number;
  readonly bucket: GalleryBucket;
  /** Round-2 pair probabilities: outdoor, wide, view, day, sport, sky. */
  readonly x: Readonly<Record<string, number>>;
  /** v7: the probability mass of the hill and mountain labels (HILL_LABELS). */
  readonly hill?: number;
  /** v7: the probability mass of the person labels (PEOPLE_TOWN_LABELS). */
  readonly people?: number;
  /** 12-06: the banner / billboard / big-lettering mass (signage.signageMass). */
  readonly sign?: number;
}

interface Label {
  readonly label: string;
  readonly kind: string;
  readonly embed: readonly number[];
}
interface Pair {
  readonly key: string;
  readonly yesEmbed: readonly number[];
  readonly noEmbed: readonly number[];
}
const L = LABELS as unknown as { labels: Label[]; pairs: Pair[] };

const BUCKET_OF: Record<string, GalleryBucket> = {
  "a lake shore with a promenade": "strand",
  "a harbour with boats and an old town by the sea": "strand",
  "a beach with clear sea water": "strand",
  "a calm lake landscape": "strand",
  "a sea coast with mountains": "strand",
  "a historic town square with old buildings": "square",
  "a sunny street with historic houses": "square",
  "a city skyline": "square",
  "a scenic panorama of a town": "square",
  "an aerial view of a town": "square",
  "a small village in the countryside seen from above": "square",
  "a beautiful church in a town centre": "sight",
  "a castle on a hill": "sight",
  "a thermal spa building": "sight",
  "a river flowing through a town": "sight",
};

const dot = (a: readonly number[], b: Float32Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * (b[i] ?? 0);
  return s;
};

/** Score a CLIP image embedding against the town labels (both rounds). Pure. */
export function scoreTownEmbedding(emb: Float32Array): TownScores {
  const n = Math.hypot(...emb) || 1;
  const sim = L.labels.map((l) => (100 * dot(l.embed, emb)) / n);
  const subj = L.labels.map((l, i) => ({ l, i })).filter((x) => !x.l.kind.startsWith("q"));
  const mx = Math.max(...subj.map((x) => sim[x.i]!));
  const ex = subj.map((x) => Math.exp(sim[x.i]! - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  const prob = new Map(subj.map((x, k) => [x.i, ex[k]! / sum]));
  const mass = (kind: string): number => subj.reduce((a, x) => a + (x.l.kind === kind ? prob.get(x.i)! : 0), 0);
  const top = subj.reduce((b, x) => (prob.get(x.i)! > prob.get(b.i)! ? x : b), subj[0]!);
  const bads = subj.filter((x) => x.l.kind === "bad");
  const topBad = bads.reduce((b, x) => (prob.get(x.i)! > prob.get(b.i)! ? x : b), bads[0]!);
  const goods = subj.filter((x) => x.l.kind === "town" || x.l.kind === "land");
  const topGood = goods.reduce((b, x) => (prob.get(x.i)! > prob.get(b.i)! ? x : b), goods[0]!);
  const qg = sim[L.labels.findIndex((l) => l.kind === "qgood")]!;
  const qb = sim[L.labels.findIndex((l) => l.kind === "qbad")]!;
  const x: Record<string, number> = {};
  for (const p of L.pairs) {
    const sa = (100 * dot(p.yesEmbed, emb)) / n;
    const sb = (100 * dot(p.noEmbed, emb)) / n;
    x[p.key] = +(1 / (1 + Math.exp(sb - sa))).toFixed(3);
  }
  return {
    town: +mass("town").toFixed(3),
    land: +mass("land").toFixed(3),
    bad: +mass("bad").toFixed(3),
    q: +(1 / (1 + Math.exp(-(qg - qb)))).toFixed(3),
    top: top.l.label,
    topKind: top.l.kind,
    topBad: topBad.l.label,
    topBadP: +prob.get(topBad.i)!.toFixed(3),
    bucket: BUCKET_OF[topGood.l.label] ?? "landscape",
    x,
    hill: +subj.reduce((a, q) => a + (HILL_LABELS.has(q.l.label) ? prob.get(q.i)! : 0), 0).toFixed(3),
    people: +subj.reduce((a, q) => a + (PEOPLE_TOWN_LABELS.has(q.l.label) ? prob.get(q.i)! : 0), 0).toFixed(3),
    sign: +signageMass(emb).toFixed(3),
  };
}

/**
 * v7 (coordinator 11-29, Kamensko → a street of Ohrid, North Macedonia): without a coordinate a file vouches for the
 * town only by its TITLE, or by a category that IS the town („Kamensko”, „Kamensko (Split-Dalmatia County)”,
 * „Kamensko, Croatia”) — a category that merely contains the name (a namesake church, a street, a district) does not.
 */
export function namesTownInFile(title: string, cats: string, city: string): boolean {
  if (namesTown(title.replace(/^File:/, ""), city)) return true;
  const want = fold(city).trim();
  return cats
    .split(" | ")
    .map((c) => fold(c).replace(/\s*\(.*\)\s*$/, "").replace(/,.*$/, "").trim())
    .some((c) => c === want);
}

/** Is the file in the town's own Commons category, or in a „… in <it>” / „… of <it>” one? */
export function inTownCategory(cats: string, townCats: readonly string[]): boolean {
  const want = townCats.map((c) => fold(c).trim());
  return cats.split(" | ").some((c) => {
    const f = fold(c).trim();
    return want.some((w) => f === w || f.endsWith(` in ${w}`) || f.endsWith(` of ${w}`) || new RegExp(`^${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} in \\d{4}$`).test(f));
  });
}

/** Commons categories of a person's picture (a portrait, people, a named man / woman) — never a town picture. */
const PERSON_CATS = /\bportraits?\b|portrait photographs|\bpeople\b|\bpersons?\b|\b(?:men|women)\b|\bselfies?\b|porträt|personen|portré|emberek|ljudi|osobe|portret/i;

/**
 * v7 A PERSON IS NO TOWN PICTURE (coordinator 11-29, Gyula: the film producer Gyula Trebitsch before a rape field).
 * By the file alone: a person category, or the town's name glued into a person's name in the title. The picker
 * adds the people detector (photoKind.peopleMass) on the pictures it keeps.
 */
export function personRefusal(title: string, cats: string, city: string): string | null {
  if (cats.split(" | ").some((c) => PERSON_CATS.test(c))) return "személy-kategória";
  if (personNamedTitle(title.replace(/^File:/, ""), city)) return "a cím személynév";
  return null;
}

/** v7 person mass from which a town picture is a person's picture (11-29: the Trebitsch portrait 0.033; 40 town heroes ≤ 0.004). */
export const TOWN_PEOPLE_MAX = 0.02;
/** The town labels of a person as the subject (their mass is TownScores.people). */
const PEOPLE_TOWN_LABELS = new Set(["a portrait of a person", "a group of people"]);

/** The CLIP labels of hill and mountain country (their probability mass is TownScores.hill). */
const HILL_LABELS = new Set(["a mountain landscape", "rolling hills countryside", "a forest landscape", "a castle on a hill", "vineyards on a hillside", "a sea coast with mountains"]);
/** v7 hill picture: this much hill-and-mountain mass (calibrated 11-29, see townHillRefusal). */
export const HILL_PICTURE_MIN = 0.5;
/** v7 flat town: the ground rises less than this within FLAT_RING_KM of the town (SRTM 90 m). */
export const FLAT_RELIEF_M = 50;
const FLAT_RING_KM = 3;

/**
 * v7 A FLAT TOWN NEVER OPENS WITH MOUNTAINS (coordinator 11-29: Rakamaz, a Tisza-side town, got the Zemplén hills
 * from the Kopasz-hegy, 4 km off). Pure: flat = the town's relief (townIsFlat), the picture's hill mass from CLIP.
 */
export function townHillRefusal(s: Pick<TownScores, "hill"> | null | undefined, flat: boolean | null): string | null {
  if (flat !== true || !s || s.hill === undefined) return null;
  return s.hill >= HILL_PICTURE_MIN ? `hegyi tájkép síkvidéki településen (${s.hill.toFixed(2)})` : null;
}

const flatMemo = new Map<string, boolean | null>();
/**
 * Is the town flat: the SRTM height at its point and 8 points FLAT_RING_KM around (one OpenTopoData call, free,
 * ≤ 1 req/s; cached per ~1 km cell). Null = unknown (no answer) — never refuses then.
 */
export async function townIsFlat(lat: number, lon: number): Promise<boolean | null> {
  const key = `${lat.toFixed(2)}|${lon.toFixed(2)}`;
  if (flatMemo.has(key)) return flatMemo.get(key)!;
  const dLat = FLAT_RING_KM / 111;
  const dLon = FLAT_RING_KM / (111 * Math.cos((lat * Math.PI) / 180));
  const pts = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]].map(([a, b]) => `${(lat + a! * dLat).toFixed(5)},${(lon + b! * dLon).toFixed(5)}`);
  let flat: boolean | null = null;
  for (let i = 0; i < 3 && flat === null; i++) {
    const wait = slotAfter(topoSlot);
    if (wait > 0) await sleep(wait);
    try {
      const r = await fetch(`https://api.opentopodata.org/v1/srtm90m?locations=${pts.join("|")}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.ok) {
        const hs = (((await r.json()) as { results?: { elevation?: number | null }[] }).results ?? []).map((x) => Number(x.elevation)).filter(Number.isFinite);
        if (hs.length >= 5) flat = Math.max(...hs) - Math.min(...hs) < FLAT_RELIEF_M;
      } else if (r.status !== 429 && r.status < 500) break;
    } catch {
      // next try
    }
    if (flat === null) await sleep(2000);
  }
  flatMemo.set(key, flat);
  return flat;
}
/**
 * ≤ 1 request / s per service, also for towns picked in parallel (12-17, town-photo-gather --parallel): a caller RESERVES the
 * next free slot before it sleeps — two callers never wake for the same moment.
 */
const topoSlot = { last: 0 };
const geocodeSlot = { last: 0 };
function slotAfter(slot: { last: number }, gapMs = 1100): number {
  const at = Math.max(Date.now(), slot.last + gapMs);
  slot.last = at;
  return at - Date.now();
}

/** v7: a landscape whose camera stands this much above the town looks out from a hill, not at the town. */
export const HILLTOP_RISE_M = 150;

/** SRTM heights of points (one OpenTopoData call, ≤ 100 points, ≤ 1 req/s); null where unknown. */
export async function heightsAt(points: readonly { lat: number; lon: number }[]): Promise<(number | null)[]> {
  if (!points.length) return [];
  for (let i = 0; i < 3; i++) {
    const wait = slotAfter(topoSlot);
    if (wait > 0) await sleep(wait);
    try {
      const r = await fetch(`https://api.opentopodata.org/v1/srtm90m?locations=${points.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join("|")}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (r.ok) {
        const res = ((await r.json()) as { results?: { elevation?: number | null }[] }).results ?? [];
        return points.map((_, k) => (Number.isFinite(Number(res[k]?.elevation)) && res[k]?.elevation !== null ? Number(res[k]!.elevation) : null));
      }
      if (r.status !== 429 && r.status < 500) break;
    } catch {
      // next try
    }
    await sleep(2000);
  }
  return points.map(() => null);
}

/**
 * v7 THE VIEW FROM A HILL IS NOT THE TOWN (coordinator 11-29, Rakamaz: three „landscape around” heroes taken on the
 * Kopasz-hegy 4 km off, looking at the Zemplén hills — the camera ~400 m above a Tisza-side town). Pure.
 */
export function hilltopRefusal(townM: number | null, cameraM: number | null): string | null {
  if (townM === null || cameraM === null) return null;
  return cameraM - townM >= HILLTOP_RISE_M ? `hegyről készült kép (${Math.round(cameraM - townM)} m-rel a település fölött)` : null;
}

/**
 * The approved rule („Laza” + round 2). `km` = the file's GPS distance from the town (undefined = no GPS).
 * Returns null when accepted, else the Hungarian, operator-facing reason.
 */
export function townVerdict(s: TownScores, tier: TownTier, km?: number, opts: { readonly proven?: boolean } = {}): string | null {
  const proven = opts.proven === true && tier === "town";
  // 12-06 (quality coordinator, Illaberek / Eger: a FIDESZ-KDNP campaign banner across the street): a political, election or
  // advertising banner, a billboard, big lettering — never on a page, whatever else the picture shows (signage.ts)
  // rules 13: on a PROVEN picture of the town a building's own name is no banner — only a much stronger sign mass refuses it
  // (the defect scan still refuses an advertising sign anywhere in the crops)
  if ((s.sign ?? 0) >= (proven ? SIGNAGE_MAX + PROVEN_SIGN_EXTRA : SIGNAGE_MAX)) return `molinó / reklám / nagy felirat a képen (${(s.sign ?? 0).toFixed(2)})`;
  if (s.topKind === "bad") return `CLIP: ${s.top}`;
  // v7 (coordinator 11-29, Gyula: a portrait before a rape field passed as „meadows”): a person as the subject.
  if ((s.people ?? 0) >= TOWN_PEOPLE_MAX) return `ember a fő tárgy (${(s.people ?? 0).toFixed(3)})`;
  if (s.topBadP >= BAD_MAX) return `CLIP tiltott téma: ${s.topBad} (${s.topBadP.toFixed(2)})`;
  if (tier !== "town" && (s.land <= s.town || s.town >= 0.3)) return "tartalékban csak táj mehet";
  if (tier === "town" && km !== undefined && km > TOWN_MAX_KM) return `máshol készült: ${km.toFixed(1)} km-re`;
  const x = s.x;
  if ((x.sky ?? 1) < 0.5) return "belső tér";
  // rules 13: a proven picture of the town need not be a wide view (the church, the bridge, the square); the defect scan
  // still refuses a road full of cars, a wire, a crane
  if (!proven && (x.view ?? 1) < 0.3) return "nem látkép (út, autó, vezeték)";
  if ((x.sport ?? 1) < 0.5) return "sportpálya / játszótér";
  if ((x.wide ?? 1) < 0.5) return "közeli részlet";
  if ((x.day ?? 1) < 0.4) return "sötét / alkonyi";
  // v2 (coordinator 2026-11-25, Fertőrákos: the Községháza with its lettering as the hero).
  // rules 13: the facade rule stays for a nameless building only — a proven picture of the town shows its landmark
  if (!proven && (x.facade ?? 1) < 0.5) return "egyetlen (feliratos) épület homlokzata";
  // v3 (blind run of 20 unseen towns, 2026-11-25: a thatched house, a tree-top walkway, a roof against the sky —
  // pictures a guest would take for the lodging itself): never a single ordinary house, roof or structure up close.
  if (!proven && (x.house ?? 1) < 0.5) return "egyetlen ház / tető / szerkezet közelről";
  const subject = tier === "town" ? s.town + s.land : s.land;
  if (subject < T_MIN) return `gyenge téma-pont ${subject.toFixed(2)}`;
  if (s.q < Q_MIN) return `gyenge minőség ${s.q.toFixed(2)}`;
  return null;
}

/** rules 13: how much more sign mass a PROVEN picture of the town may carry (its own name, a church's inscription). */
export const PROVEN_SIGN_EXTRA = 0.15;

/** The width the picker judges every candidate at (Commons' 330 px thumbnail, `thumb330`). */
export const TOWN_JUDGE_WIDTH = 330;

/**
 * THE SAME INPUT FOR THE SAME RULE (HR approval chain, 2026-11-27): the picker scores Commons' 330 px thumbnail;
 * the render gate re-judged the page's 1280 px file whenever the thumbnail fetch failed — and CLIP reads the two
 * sizes differently near its thresholds (measured: Kreuze im Sonnenschein 330 px ok / 1280 px „sötét / alkonyi”,
 * Tučepi-Podstup 330 px ok / 1280 px „a grave or cemetery”; ~9 of the 18 HR rows the gate set aside in the blind
 * run of 10:50). A wider picture is scaled to the picker's width first, locally ($0); a thumbnail-sized one is
 * judged as it is, so the picker's own verdicts do not move.
 */
export async function townJudgeInput(buf: Buffer): Promise<Buffer> {
  try {
    const img = sharp(buf, { failOn: "none" });
    const m = await img.metadata();
    if (!m.width || m.width <= TOWN_JUDGE_WIDTH) return buf;
    return await img.rotate().resize({ width: TOWN_JUDGE_WIDTH }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    return buf;
  }
}

/**
 * Judge picture bytes as a town hero with the approved rule — the render gate re-judges the page's
 * town hero with it. Null = the model is missing (the caller decides; the send gate refuses).
 */
export async function judgeTownPicture(
  buf: Buffer,
  tier: TownTier = "town",
  asHero = false,
  opts: { readonly proven?: boolean } = {},
): Promise<{ ok: boolean; reason: string | null; scores: TownScores } | null> {
  const emb = await clipImageEmbedding(await townJudgeInput(buf));
  if (!emb) return null;
  const scores = scoreTownEmbedding(emb);
  // rules 13: a proven picture of the town is judged by the same proven rule that picked it (townVerdict / heroView)
  const proven = opts.proven === true;
  const reason = townVerdict(scores, tier, undefined, { proven }) ?? (asHero && !heroView(scores, tier, proven) ? "a nyitókép-padló alatt (felülnézet, fakó, tető közelről vagy sima vidék)" : null);
  return { ok: reason === null, reason, scores };
}

// ── network ──────────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** MediaWiki error codes that mean „busy, ask again later” — never a verdict on the request. */
export const MEDIAWIKI_BUSY = /^(?:cirrussearch-too-busy-error|maxlag|ratelimited|readonly|internal_api_error_DBQueryTimeoutError)$/;
/** How many times a busy answer is asked again (4 + 8 + 16 + 32 s = 1 min at most per request). */
export const BUSY_RETRIES = 4;
let BUSY_BACKOFF_MS = 4000;
/** Test hook: the busy back-off base (0 in the check). */
export function setBusyBackoffForTest(ms: number): void {
  BUSY_BACKOFF_MS = ms;
}

class Net {
  readonly stats: TownPickStats = { rules: TOWN_PICK_RULES, apiCalls: 0, bytes: 0, clipRuns: 0, candidates: 0, seconds: 0, rejected: {} };

  async json(url: string): Promise<any> {
    let busy = 0;
    for (let i = 0; i < 4; i++) {
      this.stats.apiCalls++;
      try {
        const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (r.ok) {
          const t = await r.text();
          this.stats.bytes += t.length;
          const j = JSON.parse(t);
          // MediaWiki answers a bad parameter (a wrong language code…) with 200 and an error object: not „no result”
          if (j && typeof j === "object" && "error" in j) {
            const code = String((j as { error?: { code?: string } }).error?.code ?? "error");
            // …but a BUSY answer is no verdict (12-05, telepkep.log: Commons' „cirrussearch-too-busy-error” dropped about half
            // the towns of every run — 3 of 6 at 15:56 and at 16:44, each retried only an hour later): back off and ask again
            if (MEDIAWIKI_BUSY.test(code) && busy < BUSY_RETRIES) {
              await sleep(BUSY_BACKOFF_MS * 2 ** busy++);
              i--; // a busy answer does not use up one of the network tries
              continue;
            }
            this.stats.sourceError ??= `${new URL(url).host}: ${code}`;
            return null;
          }
          return j;
        }
        if (r.status === 429 || r.status >= 500) await sleep(4000 * (i + 1));
        else {
          this.stats.sourceError ??= `${new URL(url).host}: HTTP ${r.status}`;
          return null;
        }
      } catch {
        await sleep(1500 * (i + 1));
      }
    }
    this.stats.sourceError ??= `${new URL(url).host}: nem válaszolt`;
    return null;
  }

  async buf(url: string): Promise<Buffer | null> {
    for (let i = 0; i < 4; i++) {
      try {
        const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (r.ok) {
          const b = Buffer.from(await r.arrayBuffer());
          this.stats.bytes += b.length;
          return b;
        }
        if (r.status === 429 || r.status >= 500) await sleep(4000 * (i + 1));
        else return null;
      } catch {
        await sleep(1500 * (i + 1));
      }
    }
    return null;
  }

  commons(p: Record<string, string>): Promise<any> {
    return this.json("https://commons.wikimedia.org/w/api.php?" + new URLSearchParams({ format: "json", formatversion: "2", ...p }).toString());
  }

  wikidata(p: Record<string, string>): Promise<any> {
    return this.json("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ format: "json", formatversion: "2", ...p }).toString());
  }

  reject(reason: string): void {
    const k = reason.replace(/[\d.]+( km)?/g, "").replace(/\(.*\)/, "").trim();
    this.stats.rejected[k] = (this.stats.rejected[k] ?? 0) + 1;
  }
}

/** Test hook: one JSON request through the picker's network layer (its answer and its stats). */
export async function townPickJsonForTest(url: string): Promise<{ answer: unknown; stats: TownPickStats }> {
  const net = new Net();
  return { answer: await net.json(url), stats: net.stats };
}

const plain = (h: string | undefined): string =>
  (h ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Free licences only (the short names Commons prints). */
export const FREE_LICENSE = /^(?:cc[ -]?by(?:[ -]sa)?(?:[ -]\d(?:\.\d)?)?(?:[ -][a-z]{2,})?|cc0(?:[ -]1\.0)?|public domain|pd(?:[ -].*)?)$/i;
/** File names of forbidden subjects (many languages — the files are named by their uploaders). */
export const BAD_FILE_NAME =
  /c[ií]mer|coat[ _-]?of[ _-]?arms|wappen|\bgrb\b|zastava|flag|\bmap\b|térkép|karta|locator|location|logo|montage|collage|kollázs|cemetery|temető|groblje|friedhof|grave|interior|belső|unutra|statue|szobor|\bkip\b|portrait|\bbust\b|plaque|tábla|ploča|train|vonat|vlak|locomotive|mozdony|\bbus\b|busz|\btram\b|^File:ISS\d|astronaut|view of earth|station|állomás|kolodvor|bahnhof|stadium|night|éjszak|\bnoć|nacht|hotel|hostel|guest ?house|alojamento|albergue|pousada|\bresort\b|\bb ?& ?b\b|bed and breakfast|apartm|szálló|panzió|pension|vendégház|\bsign\b|községház|polgármester|városház|rathaus|gemeindeamt|zgrada op[cć]ine|op[cć]inska zgrada|hivatal|town hall|city hall|fortepan/i;

interface Cand {
  readonly title: string;
  readonly tier: TownTier;
  readonly origin: string;
  readonly w: number;
  readonly h: number;
  readonly thumb330: string;
  readonly pageUrl: string;
  readonly license: string;
  readonly licenseUrl?: string;
  readonly author: string;
  readonly lat?: number;
  readonly lon?: number;
  readonly quality: boolean;
  /** rules 11: an upright file wide enough for the hero (≥ HERO_MIN_W) — a hero candidate through its crops, never a gallery picture */
  readonly upright?: boolean;
  /** The file's (visible) category names, joined — the „does it name the town?” test. */
  readonly cats: string;
  /** rules 13: proven to be of the town by its SOURCE — the town's Commons category tree, its Wikipedia articles, Wikidata P18. */
  readonly proven?: boolean;
}

const INFO: Record<string, string> = {
  prop: "imageinfo|categories|coordinates",
  iiprop: "url|size|mime|extmetadata",
  iiurlwidth: "330",
  clshow: "!hidden",
  cllimit: "max",
  colimit: "max",
};
const QUALITY_CATS = /^Category:(Quality images|Featured pictures|Valued images)/;

/** A Commons page → a candidate, or null with the rejection counted (hard filters, no download). */
function toCand(net: Net, p: any, tier: TownTier, origin: string): Cand | null {
  const ii = p?.imageinfo?.[0];
  if (!ii) return null;
  const md = ii.extmetadata ?? {};
  const license = plain(md.LicenseShortName?.value);
  const fail = (r: string): null => {
    net.reject(r);
    return null;
  };
  if (ii.mime !== "image/jpeg") return fail("nem JPEG");
  if (!FREE_LICENSE.test(license)) return fail("nem szabad licenc");
  if (BAD_FILE_NAME.test(p.title)) return fail("fájlnév: tiltott téma");
  // 12-15 (coordinator; a Greek gallery showed a tholos tomb): a grave / tomb / cemetery named in the title or in one of
  // the file's categories (townCurated.GRAVE_SUBJECT — „Tholos tomb of X 04.jpg” is also filed under „Tholos tombs in …”)
  if (graveSubject(p.title)) return fail("fájlnév: sír / temető");
  if (graveSubject((p.categories ?? []).map((c: { title: string }) => c.title).join(" | "))) return fail("kategória: sír / temető");
  if (ii.width < GALLERY_MIN_W) return fail("kicsi");
  // rules 11 (coordinator 12-07: 17–23 % of Eger / Kecskemét / Mezőkövesd fell here — the castle, the minaret, the main square
  // shot upright): an upright picture whose OWN width already reaches the hero's (≥ HERO_MIN_W) is kept as a hero candidate —
  // the page shows it cropped at its focus point, and the judge rules on exactly those crops (heroCrop.heroCrops), as for any
  // other picture; a narrower upright one still leaves
  const upright = ii.width < ii.height * GALLERY_MIN_RATIO;
  if (upright && ii.width < HERO_MIN_W) return fail("nem fekvő");
  if (!ii.thumburl || !/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//.test(ii.thumburl)) return fail("nincs bélyegkép");
  const co = p.coordinates?.[0];
  const lat = co ? Number(co.lat) : Number(plain(md.GPSLatitude?.value));
  const lon = co ? Number(co.lon) : Number(plain(md.GPSLongitude?.value));
  const author = plain(md.Artist?.value) || "Wikimedia Commons";
  const licenseUrl = plain(md.LicenseUrl?.value);
  return {
    title: p.title,
    tier,
    origin,
    w: ii.width,
    h: ii.height,
    thumb330: String(ii.thumburl).replace(/\?.*$/, ""),
    pageUrl: ii.descriptionurl,
    license,
    ...(/^https?:\/\//.test(licenseUrl) ? { licenseUrl } : {}),
    author: author.length > 80 ? `${author.slice(0, 77)}…` : author,
    ...(Number.isFinite(lat) && Number.isFinite(lon) && (lat !== 0 || lon !== 0) ? { lat, lon } : {}),
    quality: (p.categories ?? []).some((c: { title: string }) => QUALITY_CATS.test(c.title)),
    ...(upright ? { upright: true } : {}),
    cats: (p.categories ?? []).map((c: { title: string }) => c.title.replace(/^Category:/, "")).join(" | "),
  };
}

/**
 * The place phrases of a file title („Lisboa (22538803755).jpg” → „Lisboa”; „Praia da Ursa, Portugal (3639798682).jpg” →
 * „Praia da Ursa”, „Portugal”): the parts between , . ; ( ) – -, the dates, numbers and the extension off, each a capitalised
 * phrase of 1–5 words. Exported for the check.
 */
export function titlePlacePhrases(title: string): string[] {
  const bare = title.replace(/^File:/, "").replace(/\.[a-z0-9]{3,4}$/i, "").replace(/\([^()]*\)/g, " ").replace(/_/g, " ");
  const out: string[] = [];
  for (const part of bare.split(/\s*[,.;:–]\s*|\s+-\s+/)) {
    const p = part.replace(/\b\d[\d\s-]*\b/g, " ").replace(/[-–]+(?=\s|$)/g, " ").replace(/\b(?:IMG|DSC|DSCF|DSCN|P)\b/gi, " ").replace(/\s+/g, " ").trim();
    const words = p.split(" ").filter(Boolean);
    if (!words.length || words.length > 5 || !/^\p{Lu}/u.test(p) || p.replace(/[^\p{L}]/gu, "").length < 4) continue;
    out.push(p);
  }
  return out;
}

/**
 * 12-18 (coordinator, PT: 16 of 66 held plans showed another place — „Lisboa (…).jpg” filed under Grândola, „Praia da Ursa,
 * Portugal” geotagged by mistake near Zambujeira, a Spanish „Sierra Salvada” for the Portuguese Salvada): a picture whose
 * title does not name the town but names a place Wikidata knows only farther than NAMED_FAR_KM from the town is that place's
 * picture, whatever its source or coordinate says. A phrase that is the town's country or a region of it (lexicon
 * chainCountryNames / chainNameRegionNames) or an area with a capital (P36: a country, a district) proves nothing.
 * Returns the far place's phrase, or null.
 */
export async function namesElsewhere(
  net: Pick<Net, "wikidata">,
  t: { readonly city: string; readonly country: string; readonly lat: number; readonly lon: number; readonly lang: string },
  title: string,
  opts: { readonly placedNear?: boolean } = {},
): Promise<string | null> {
  if (namesTown(title.replace(/^File:/, ""), t.city)) return null;
  const skip = new Set(
    [
      ...(((countryLexicon(t.country)?.chainCountryNames as Record<string, string[]> | undefined)?.[t.country.toUpperCase()]) ?? []),
      ...lexList(t.country, "chainNameRegionNames"),
    ].map((x) => fold(x)),
  );
  for (const ph of titlePlacePhrases(title)) {
    const f = fold(ph);
    if (skip.has(f)) continue;
    const s = await net.wikidata({ action: "wbsearchentities", search: ph, language: t.lang, uselang: t.lang, type: "item", limit: "10" });
    const hits = (s?.search ?? []) as any[];
    // the item's LABEL only — an alias match is weak (blind HU run 12-18: „Sólyomvár” is an alias of the village Doba, the
    // castle above Solymár shares the name; „Domonkos templom” an alias of a Sopron church)
    const exact = hits.filter((x) => fold(x.label ?? "") === f).map((x) => x.id as string);
    if (!exact.length) continue;
    // a longer name that starts with the phrase counts as near too („Zambujeira” → Zambujeira do Mar), and so does an alias
    // match („Egri vár” is an alias of Eger vára in Eger; a replica labelled „egri vár” stands in Pilisborosjenő)
    const longer = hits.filter((x) => fold(x.label ?? "").startsWith(`${f} `) || (fold(x.label ?? "") !== f && fold(x.match?.text ?? "") === f)).map((x) => x.id as string);
    const e = await net.wikidata({ action: "wbgetentities", ids: [...new Set([...exact, ...longer])].slice(0, 20).join("|"), props: "claims" });
    let near = false;
    const farAt: { lat: number; lon: number }[] = [];
    // a watercourse's name („Guadiana river”): its coordinate is a mouth or a source, the river runs past the town too
    if (exact.some((id) => { const it = e?.entities?.[id]; return it && (claim(it, "P403").length || claim(it, "P885").length || claim(it, "P2043").length); })) continue;
    for (const id of [...exact, ...longer]) {
      const it = e?.entities?.[id];
      // an area with a capital (a country, a district) proves nothing
      if (!it || claim(it, "P36").length || claim(it, "P403").length || claim(it, "P885").length || claim(it, "P2043").length) continue;
      const co = claim(it, "P625")[0];
      if (!co || typeof co.latitude !== "number") continue;
      const at = { lat: co.latitude, lon: co.longitude };
      if (kmBetween(t, at) <= NAMED_FAR_KM) near = true;
      // only a place of the town's OWN country counts as „elsewhere” (blind HR run 12-18: „Beach view”, „Wybrzeże” — Polish
      // for coast — matched foreign items; a foreign place's picture is the country rule's and the coordinate rule's)
      else if (exact.includes(id) && (await countryIso(net, claim(it, "P17")[0]?.id)) === t.country.toUpperCase()) farAt.push(at);
    }
    if (near || !farAt.length) continue;
    // a name places in different parts of the world share („Estrela”: a Lisbon parish, a Brazilian town — and the Moura parish
    // Wikidata has under another label) proves nothing for a picture placed near the town or proven by its source
    const spots: { lat: number; lon: number }[] = [];
    for (const id of exact) {
      const it = e?.entities?.[id];
      const co = it && !claim(it, "P36").length ? claim(it, "P625")[0] : null;
      if (co && typeof co.latitude === "number" && !spots.some((g) => kmBetween(g, { lat: co.latitude, lon: co.longitude }) <= NAMED_FAR_KM)) spots.push({ lat: co.latitude, lon: co.longitude });
    }
    if (opts.placedNear && spots.length > 1) continue;
    // a common name („Sunset Beach”): its places lie scattered — ≥ 4 groups farther than NAMED_FAR_KM from each other
    const groups: { lat: number; lon: number }[] = [];
    for (const a of farAt) if (!groups.some((g) => kmBetween(g, a) <= NAMED_FAR_KM)) groups.push(a);
    if (groups.length >= 4) continue;
    return ph;
  }
  return null;
}
const countryIsoMemo = new Map<string, string | null>();
/** ISO-2 of a Wikidata country item (P297), cached. */
async function countryIso(net: Pick<Net, "wikidata">, qid: string | undefined): Promise<string | null> {
  if (!qid) return null;
  if (countryIsoMemo.has(qid)) return countryIsoMemo.get(qid)!;
  const e = await net.wikidata({ action: "wbgetentities", ids: qid, props: "claims" });
  const iso = claim(e?.entities?.[qid], "P297")[0];
  const v = typeof iso === "string" ? iso.toUpperCase() : null;
  countryIsoMemo.set(qid, v);
  return v;
}
/** A place a file title names is „elsewhere” only farther than this from the town (a reservoir, a parish of the area is near). */
export const NAMED_FAR_KM = 45;

const claim = (it: any, p: string): any[] => (it?.claims?.[p] ?? []).map((c: any) => c.mainsnak?.datavalue?.value).filter(Boolean);

async function wikidataTown(net: Net, t: TownPickInput): Promise<{ id: string; it: any } | null> {
  const s = await net.wikidata({ action: "wbsearchentities", search: t.city, language: t.lang, uselang: t.lang, type: "item", limit: "10" });
  const hits: any[] = s?.search ?? [];
  if (!hits.length) return null;
  const norm = (x: string | undefined) => (x ?? "").toLocaleLowerCase();
  const exact = new Set(hits.filter((x) => norm(x.label) === norm(t.city) || norm(x.match?.text) === norm(t.city)).map((x) => x.id as string));
  const e = await net.wikidata({ action: "wbgetentities", ids: hits.map((x) => x.id).join("|"), props: "claims|sitelinks" });
  let best: { id: string; it: any; links: number } | null = null;
  for (const h of hits) {
    const it = e?.entities?.[h.id];
    const co = claim(it, "P625")[0];
    if (!co || !exact.has(h.id)) continue;
    if (kmBetween(t, { lat: co.latitude, lon: co.longitude }) > WIKIDATA_MAX_KM) continue;
    const links = Object.keys(it.sitelinks ?? {}).length;
    if (!best || links > best.links) best = { id: h.id, it, links };
  }
  return best ? { id: best.id, it: best.it } : null;
}

const PRIOR_ORIGIN = "korábbi hős (újra a bíró elé)";
async function byTitles(net: Net, titles: string[], tier: TownTier, origin: string): Promise<Cand[]> {
  if (!titles.length) return [];
  const r = await net.commons({ action: "query", titles: titles.map((x) => `File:${x}`).join("|"), ...INFO });
  return (r?.query?.pages ?? []).map((p: any) => toCand(net, p, tier, origin)).filter(Boolean);
}
async function bySearch(net: Net, q: string, tier: TownTier, origin: string, limit = 50, offset = 0, page?: { more: boolean }): Promise<Cand[]> {
  const r = await net.commons({ action: "query", generator: "search", gsrnamespace: "6", gsrlimit: String(limit), gsrsearch: q, ...(offset ? { gsroffset: String(offset) } : {}), ...INFO });
  // rules 13: whether the search has a next page (the raw hits, before the hard filters drop any)
  if (page) page.more = r?.continue?.gsroffset !== undefined;
  return (r?.query?.pages ?? []).map((p: any) => toCand(net, p, tier, origin)).filter(Boolean);
}
/** rules 13: the pictures the town's Wikipedia articles show (local language, English, German) — Commons files only. */
async function articlePictures(net: Net, it: any): Promise<Cand[]> {
  const titles = new Set<string>();
  for (const [site, link] of Object.entries((it?.sitelinks ?? {}) as Record<string, { title?: string }>)) {
    const lang = /^(hu|hr|en|de)wiki$/.exec(site)?.[1];
    if (!lang || !link?.title) continue;
    const j = await net.json(`https://${lang}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=images&imlimit=max&titles=${encodeURIComponent(link.title)}`).catch(() => null);
    for (const im of (j?.query?.pages?.[0]?.images ?? []) as { title: string }[]) {
      const name = im.title.replace(/^[^:]+:/, "");
      if (/\.jpe?g$/i.test(name)) titles.add(name);
    }
  }
  const out: Cand[] = [];
  const list = [...titles];
  for (let i = 0; i < list.length; i += 40) out.push(...(await byTitles(net, list.slice(i, i + 40), "town", "Wikipédia-cikk képe")));
  return out;
}
async function byGeo(net: Net, lat: number, lon: number, tier: TownTier, origin: string): Promise<Cand[]> {
  // Commons geosearch caps the radius at 10 km and (with extmetadata) the page count at 50.
  const r = await net.commons({ action: "query", generator: "geosearch", ggsnamespace: "6", ggscoord: `${lat}|${lon}`, ggsradius: "10000", ggslimit: "50", ...INFO });
  return (r?.query?.pages ?? []).map((p: any) => toCand(net, p, tier, origin)).filter(Boolean);
}

// ── the lead's own country for a fallback picture ─────────────────────────────

const countryMemo = new Map<string, string | null>();

/** ISO-2 country of a point (Nominatim, OSM's own service: ≤ 1 req/s, cached per ~5 km cell). */
export async function countryAtPoint(lat: number, lon: number): Promise<string | null> {
  const key = `${lat.toFixed(2)}|${lon.toFixed(2)}`;
  if (countryMemo.has(key)) return countryMemo.get(key)!;
  const wait = slotAfter(geocodeSlot);
  if (wait > 0) await sleep(wait);
  const cc = (await reverseGeocode(lat, lon).catch(() => ({ country: undefined }))).country ?? null;
  // an unanswered lookup is not remembered (a Nominatim 403 / 429 must not stick as „another country”)
  if (cc) countryMemo.set(key, cc);
  return cc;
}

/** The settlement a point lies in (Nominatim zoom 14: city / town / village / municipality), ≤ 1 req/s, cached. */
const settlementMemo = new Map<string, string | null>();
export async function settlementAtPoint(lat: number, lon: number): Promise<string | null> {
  const key = `${lat.toFixed(3)}|${lon.toFixed(3)}`;
  if (settlementMemo.has(key)) return settlementMemo.get(key)!;
  const wait = slotAfter(geocodeSlot);
  if (wait > 0) await sleep(wait);
  let name: string | null = null;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat=${lat}&lon=${lon}`, {
      headers: { "User-Agent": "citoviso-scraper/0.1 (+https://github.com/olaszferenc/citoviso)", Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (r.ok) {
      const a = ((await r.json()) as { address?: Record<string, string> }).address ?? {};
      name = a.city ?? a.town ?? a.village ?? a.municipality ?? null;
    }
  } catch {
    name = null;
  }
  settlementMemo.set(key, name);
  return name;
}

/**
 * Does a SETTLEMENT of this name lie within `km` of the point, in the given country (Nominatim search, OSM's
 * own service: ≤ 1 req/s, cached)? The town-name check of the town-picture step (2026-11-26): a city field
 * holding an address fragment („Ajtó”, „277-es számú ajtó”, „Ntak: Sz…”) names no settlement there.
 * null = the service did not answer (unknown — the caller must not act on it).
 */
const namedMemo = new Map<string, boolean | null>();
export async function settlementNamed(name: string, country: string, lat: number, lon: number, km = 25): Promise<boolean | null> {
  const key = `${country}|${fold(name)}|${lat.toFixed(2)}|${lon.toFixed(2)}`;
  if (namedMemo.has(key)) return namedMemo.get(key)!;
  if (!name.trim()) return false;
  const wait = slotAfter(geocodeSlot);
  if (wait > 0) await sleep(wait);
  let hit: boolean | null = null;
  try {
    const q = new URLSearchParams({ format: "jsonv2", q: name, countrycodes: country.toLowerCase(), featureType: "settlement", limit: "10" });
    const r = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, {
      headers: { "User-Agent": "citoviso-scraper/0.1 (+https://github.com/olaszferenc/citoviso)", Accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (r.ok) {
      const rows = (await r.json()) as { lat: string; lon: string }[];
      hit = rows.some((x) => kmBetween({ lat, lon }, { lat: Number(x.lat), lon: Number(x.lon) }) <= km);
    }
  } catch {
    hit = null;
  }
  if (hit !== null) namedMemo.set(key, hit);
  return hit;
}

const fold = (x: string): string => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// ── the style of the place (which sample rooms fit) ───────────────────────────

const OVERPASS_HOSTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

/** The sample-room style of a town alone (the backfill's --restyle): its Wikidata item, then the rule below. */
export async function townStyleOf(t: TownPickInput, wikidataId?: string): Promise<TownStyle> {
  const net = new Net();
  let it: any = null;
  if (wikidataId) it = (await net.wikidata({ action: "wbgetentities", ids: wikidataId, props: "claims" }))?.entities?.[wikidataId] ?? null;
  return styleOf(net, t, it, []);
}

async function styleOf(net: Net, t: TownPickInput, wd: any, accepted: readonly { s: TownScores; c: Cand }[]): Promise<TownStyle> {
  // Coast: an OSM coastline within 5 km (Overpass, free; four public instances, three rounds — on 2026-11-25 two timed out and one answered HTML). No answer
  // → not called a coast: a guess from the pictures took the Danube for a harbour (Budapest, 2026-11-25).
  // First the town's own Wikidata item: „located in or next to body of water” (P206) naming a sea, a bay,
  // a gulf, a strait or an ocean (Makarska → Adriatic Sea, a sea). Overpass only when Wikidata says nothing.
  const SEA_CLASSES = new Set(["Q165", "Q9430", "Q39594", "Q1322134", "Q37901", "Q1210", "Q166620", "Q31615"]);
  const waters = claim(wd, "P206").map((v: { id?: string }) => v.id).filter(Boolean) as string[];
  if (waters.length) {
    const e = await net.wikidata({ action: "wbgetentities", ids: waters.slice(0, 10).join("|"), props: "claims" });
    for (const id of waters) {
      if (claim(e?.entities?.[id], "P31").some((c: { id?: string }) => c.id && SEA_CLASSES.has(c.id))) return "mediterranean";
    }
  }
  let coast = false;
  const q = `[out:json][timeout:25];way["natural"="coastline"](around:5000,${t.lat},${t.lon});out ids 1;`;
  outer: for (const host of [...OVERPASS_HOSTS, ...OVERPASS_HOSTS, ...OVERPASS_HOSTS]) {
    for (let i = 0; i < 1; i++) {
      try {
        net.stats.apiCalls++;
        const r = await fetch(host, {
          method: "POST",
          headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(q),
          signal: AbortSignal.timeout(15000),
        });
        if (r.ok) {
          coast = (((await r.json()) as { elements?: unknown[] }).elements ?? []).length > 0;
          break outer;
        }
      } catch {
        // next try
      }
      await sleep(3000);
    }
  }
  void accepted;
  if (coast) return "mediterranean";
  const amount = (v: any): number => Number(String(v?.amount ?? "").replace(/^\+/, ""));
  let elevation = claim(wd, "P2044").map(amount).find((x) => Number.isFinite(x));
  if (elevation === undefined) {
    // No elevation on Wikidata (Mátraszentimre, ~700 m): the free OpenTopoData SRTM answer for the point.
    net.stats.apiCalls++;
    // the elevation is only a style hint: its outage is no „source failed” for the pick
    const srcErr = net.stats.sourceError;
    const j = await net.json(`https://api.opentopodata.org/v1/srtm90m?locations=${t.lat},${t.lon}`).catch(() => null);
    net.stats.sourceError = srcErr;
    const e = Number(j?.results?.[0]?.elevation);
    if (Number.isFinite(e)) elevation = e;
  }
  if (elevation !== undefined && elevation >= 600) return "alpine";
  const pops = claim(wd, "P1082").map(amount).filter((x) => Number.isFinite(x));
  const population = pops.length ? Math.max(...pops) : undefined;
  if (population !== undefined && population >= 20000) return "urban";
  return "rural";
}

// ── the pick ─────────────────────────────────────────────────────────────────

function rankOf(s: TownScores, c: Cand): number {
  const subject = c.tier === "town" ? s.town + s.land : s.land;
  return 0.6 * subject + 0.4 * s.q + (c.quality ? 0.1 : 0) + (c.origin === "wikidata P18" ? 0.05 : 0) + brightBonus(s);
}

/** v2: a grey, overcast, washed-out picture goes back in the rank (Hegykő, 2026-11-25) — never out. */
export function brightBonus(s: TownScores): number {
  // v3: a frame of mostly empty sky goes back too (blind run 2026-11-25) — never out.
  return 0.25 * ((s.x.bright ?? 1) - 1) + 0.2 * ((s.x.skyfill ?? 1) - 1);
}

/**
 * v2: may this picture OPEN the page? A top-down, map-like aerial reads as no townscape (Sopron,
 * 2026-11-25) — it may stay in the gallery; an oblique aerial panorama (Primošten) opens fine.
 */
export function heroView(s: TownScores, tier: TownTier = "town", proven = false): boolean {
  // rules 13: a proven picture of the town (its landmark up close) needs no aerial view and no wide-view floor — only the
  // dullness floor; the judge and the defect scan decide the rest
  if (proven && tier === "town") return (s.x.bright ?? 1) >= 0.05;
  return (s.x.aerial ?? 1) >= 0.3 && heroQuality(s, tier);
}

/** Plain countryside a hero must not be (v4): its best label is one of these and the town is hardly in it. */
const PLAIN_LAND = new Set(["a forest landscape", "green meadows and fields", "a wheat field under blue sky", "rolling hills countryside"]);

/**
 * v4 QUALITY FLOOR for the hero, calibrated on the two blind runs of 2026-11-25 (33 judged heroes, good / weak /
 * bad): a view at all (view ≥ 0.45 — the railway building of Dunaszekcső was 0.43, the lowest good one 0.46);
 * not a roof or tower top against the sky (roof ≥ 0.35 — Salomvár 0.34, the lowest good 0.39); not plain
 * countryside (a forest, a meadow, a wheat field, rolling hills with the town under 0.2 — 11 of the 20 weak
 * heroes, 1 of the 14 good). Below the floor no hero: the landscape around, the region, else no letter.
 */
export function heroQuality(s: TownScores, tier: TownTier = "town"): boolean {
  if ((s.x.view ?? 1) < 0.45) return false;
  if ((s.x.roof ?? 1) < 0.35) return false;
  // v5 dullness floor (3 blind runs, 54 judged heroes): CLIP „bright” under 0.05 — 2 weak, no good one lost.
  if ((s.x.bright ?? 1) < 0.05) return false;
  // Plain countryside never stands for the TOWN; as the landscape AROUND or of the region it may — when it is
  // bright and good (v5, coordinator 2026-11-25: a page must go on with the area's landscape, not a blank hero).
  if (PLAIN_LAND.has(s.top) && s.town < 0.2) return tier !== "town" && (s.x.bright ?? 1) >= 0.5 && s.q >= 0.6;
  return true;
}

/** The hot-link URL at a Wikimedia standard thumbnail width (960 / 1280 / 1920 — 1600 answers 400). */
function sizedUrl(c: Cand, hero: boolean): string {
  const w = hero && c.w >= 1920 ? 1920 : 1280;
  return c.thumb330.replace(/\/330px-/, `/${w}px-`);
}

/** Two pictures closer than this (dHash bits) are the same view — kept well above the send gate's own
 *  near-duplicate bar (samePicture.NEAR_DUP_BITS), since the gate hashes the page-size file, not the 330 px
 *  thumbnail (Balatonboglár, 2026-11-25: two shots of one series failed the gate as „the same picture”). */
const SAME_VIEW_BITS = NEAR_DUP_BITS + 6;

/**
 * Pick the town's pictures. Never throws for a network gap (fewer candidates → a lower tier or
 * „none”); throws only when the CLIP model is missing (nothing can be judged).
 */
export async function pickTownPhotos(t: TownPickInput): Promise<TownPickResult> {
  if (!photoKindAvailable()) throw new Error("a képfelismerő modell hiányzik ezen a gépen — a településkép nem választható");
  const t0 = Date.now();
  const net = new Net();
  // diagnostics only (TOWN_TRACE=1): stage timings on stderr
  const trace = (what: string): void => {
    if (process.env.TOWN_TRACE) process.stderr.write(`[town ${t.city} +${Math.round((Date.now() - t0) / 1000)}s] ${what} · cand ${net.stats.candidates} · clip ${net.stats.clipRuns} · api ${net.stats.apiCalls} · judge ${net.stats.judgeCalls ?? 0}\n`);
  };
  const accepted: { c: Cand; s: TownScores; rank: number; km?: number; dhash?: string; buf: Buffer; verdict?: JudgeItem; focus?: { fx: number; fy: number }; altFocus?: { fx: number; fy: number }; altTried?: boolean }[] = [];
  const seen = new Set<string>();

  // the candidates past a pass's cap wait here (rules 8): a town whose first pass gave no hero has them judged too
  const deferred: Cand[] = [];
  const byQuality = (a: Cand, b: Cand): number =>
    Number(b.origin === PRIOR_ORIGIN) - Number(a.origin === PRIOR_ORIGIN) || Number(b.origin === "wikidata P18") - Number(a.origin === "wikidata P18") || Number(Boolean(b.proven)) - Number(Boolean(a.proven)) || Number(b.quality) - Number(a.quality);
  const judge = async (cands: Cand[], max: number): Promise<void> => {
    const fresh = cands.filter((c) => !seen.has(c.title));
    for (const c of fresh) seen.add(c.title);
    fresh.sort(byQuality);
    net.stats.candidates += fresh.length;
    deferred.push(...fresh.slice(max));
    await scoreAll(fresh.slice(0, max));
  };
  const judgeDeferred = async (tier: TownTier, max: number): Promise<number> => {
    const mine = deferred.filter((c) => c.tier === tier).sort(byQuality).slice(0, max);
    for (const c of mine) deferred.splice(deferred.indexOf(c), 1);
    await scoreAll(mine);
    return mine.length;
  };
  const scoreAll = async (take: Cand[]): Promise<void> => {
    // Downloads 4 at a time, CLIP one by one.
    for (let i = 0; i < take.length; i += 4) {
      const bufs = await Promise.all(take.slice(i, i + 4).map((c) => net.buf(c.thumb330)));
      for (let k = 0; k < bufs.length; k++) {
        const c = take[i + k]!;
        const b = bufs[k];
        if (!b) {
          net.reject("letöltés sikertelen");
          continue;
        }
        // Crop rules: a passe-partout / scanned margin is no hero and no gallery picture (heroCrop.framedPicture)
        if (await framedPicture(b)) {
          net.reject("keretezett kép");
          continue;
        }
        const emb = await clipImageEmbeddingCached(b);
        net.stats.clipRuns++;
        if (!emb) {
          net.reject("olvashatatlan");
          continue;
        }
        const s = scoreTownEmbedding(emb);
        const km = c.lat !== undefined && c.lon !== undefined ? +kmBetween(t, { lat: c.lat, lon: c.lon }).toFixed(1) : undefined;
        // 12-18: a landscape „of the area” is only one whose coordinate puts it there (a coordinate-less file found by the
        // town's NAME may show a namesake anywhere — the Spanish Sierra Salvada for the Portuguese Salvada)
        const far = c.tier === "land" && km === undefined ? "a környék tája koordináta nélkül" : c.tier === "land" && km !== undefined && km > LAND_MAX_KM ? `a környék tája túl messze: ${km.toFixed(1)} km` : c.tier === "region" && km !== undefined && km > REGION_MAX_KM ? `a régió képe túl messze: ${km.toFixed(1)} km` : null;
        const why = far ?? townVerdict(s, c.tier, km, { proven: c.proven === true });
        if (why) {
          net.reject(process.env.TOWN_TRACE && c.proven ? `[bizonyított] ${why}` : why);
          continue;
        }
        const dhash = await dHashFromBuffer(b).catch(() => undefined);
        accepted.push({ c, s, rank: rankOf(s, c), buf: b, ...(km !== undefined ? { km } : {}), ...(dhash ? { dhash } : {}) });
      }
      await sleep(150);
    }
  };

  // ① the town
  const wd = await wikidataTown(net, t);
  const c1: Cand[] = [];
  const proven = (cs: Cand[]): Cand[] => cs.map((c) => ({ ...c, proven: true }));
  if (wd) {
    c1.push(...proven(await byTitles(net, claim(wd.it, "P18"), "town", "wikidata P18")));
    const cat = claim(wd.it, "P373")[0];
    if (cat) {
      // rules 13: THE TOWN'S OWN CATEGORY TREE, read deep — the rated pictures (Quality / Featured / Valued) first, then the
      // tree page by page up to 500 files (12-10: Szeged's first 50 were Fortepan scans and street signs; a city holds thousands)
      c1.push(...proven(await bySearch(net, `deepcat:"${cat}" (incategory:"Quality_images" OR incategory:"Featured_pictures_on_Wikimedia_Commons" OR incategory:"Valued_images_sorted_by_promotion_date") filew:>1199 filetype:bitmap`, "town", "Commons-kategória (minősített)")));
      let got = 0;
      for (let off = 0; off < 500; off += 50) {
        const page = { more: false };
        const r = await bySearch(net, `deepcat:"${cat}" filew:>1199 filetype:bitmap`, "town", "Commons-kategória", 50, off, page);
        c1.push(...proven(r));
        got += r.length;
        if (!page.more) break;
      }
      if (!got) c1.push(...proven(await bySearch(net, `incategory:"${cat}" filew:>1199 filetype:bitmap`, "town", "Commons-kategória")));
    }
    // rules 13: THE TOWN'S WIKIPEDIA ARTICLES — every picture they show (not only the infobox one), in the local, English and
    // German editions; a picture an article about the town shows is a picture of the town
    c1.push(...proven(await articlePictures(net, wd.it)));
  }
  // rules 12: the set's earlier heroes (an older judge) are judged again first, under today's criteria
  const priorOf = (tier: TownTier): string[] => (t.prior ?? []).filter((p) => p.tier === tier).map((p) => p.title.replace(/^File:/, ""));
  const provenPrior = new Set((t.prior ?? []).filter((p) => p.proven).map((p) => p.title.replace(/^File:/, "")));
  c1.push(...(await byTitles(net, priorOf("town"), "town", PRIOR_ORIGIN)).map((c) => (provenPrior.has(c.title.replace(/^File:/, "")) ? { ...c, proven: true } : c)));
  deferred.push(...(await byTitles(net, priorOf("land"), "land", PRIOR_ORIGIN)), ...(await byTitles(net, priorOf("region"), "region", PRIOR_ORIGIN)));
  c1.push(...(await bySearch(net, `intitle:"${t.city}" filew:>1199 filetype:bitmap`, "town", "címkeresés")));
  c1.push(...(await bySearch(net, `"${t.city}" filew:>1199 filetype:bitmap`, "town", "szövegkeresés")));
  c1.push(...(await bySearch(net, `"${t.city}" incategory:"Quality_images"`, "town", "minőségi kép (QI)")));
  trace(`források: ${c1.length} jelölt (${c1.filter((c) => c.proven).length} bizonyított)`);
  // rules 13: the first pass scores up to 200 town pictures (CLIP runs locally; the proven ones first)
  await judge(c1, 200);
  trace(`első kör: ${accepted.length} elfogadva`);

  // v4 THE TOWN'S OWN PICTURE (coordinator 2026-11-25: 4 of 17 HR-checked heroes showed the NEXT village, inside
  // the 15 km GPS bar): a town-tier picture stays „the town” only when its coordinate falls in the lead's own
  // settlement (Nominatim, the OSM boundary — country-agnostic), or — without a coordinate — its title or
  // categories name the town. Else it may only stand as a LANDSCAPE of the area (the fallback rule, „környéke”).
  const townCats = claim(wd?.it, "P373").filter((x): x is string => typeof x === "string");
  const ownTown = async (from: number): Promise<void> => {
  for (let i = accepted.length - 1; i >= from; i--) {
    const a = accepted[i]!;
    if (personRefusal(a.c.title, a.c.cats, t.city)) {
      net.reject("személy képe");
      accepted.splice(i, 1);
      continue;
    }
    if (a.c.tier !== "region") {
      const elsewhere = await namesElsewhere(net, t, a.c.title, { placedNear: (a.km !== undefined && a.km <= LAND_MAX_KM) || a.c.proven === true });
      if (elsewhere) {
        net.reject(`a fájlcím másik helyet nevez meg`);
        if (process.env.TOWN_TRACE) trace(`  ✗ ${a.c.title}: „${elsewhere}” messze van`);
        accepted.splice(i, 1);
        continue;
      }
    }
    if (a.c.tier !== "town") continue;
    let own: boolean;
    if (a.c.lat !== undefined && a.c.lon !== undefined) {
      // v7 THE LEAD'S COUNTRY (coordinator 11-29): a namesake settlement across a border is not the town.
      const cc = await countryAtPoint(a.c.lat, a.c.lon);
      if (cc && cc !== t.country.toUpperCase()) {
        net.reject("más ország képe");
        accepted.splice(i, 1);
        continue;
      }
      const at = await settlementAtPoint(a.c.lat, a.c.lon);
      own = at === null ? namesTownInFile(a.c.title, a.c.cats, t.city) : fold(at) === fold(t.city) || namesTown(at, t.city);
    } else {
      // v7b (blind run 11-29: „Sv.Bogorodica-Kamensko-Ohrid.jpg” still opened Kamensko): without a coordinate the
      // town's OWN Commons category (Wikidata P373) decides when the town has one — the file in it or in a
      // „… in / of <it>” category; the title alone does not (a namesake church across a border names it too).
      // no own category to check against → only a category that IS the town vouches (the title alone never)
      own = townCats.length ? inTownCategory(a.c.cats, townCats) : namesTownInFile("", a.c.cats, t.city);
    }
    if (own) {
      // rules 13 (coordinator 12-10, rule 2): a picture whose own coordinate falls in the town, or whose title / category
      // names it, IS the town's picture — proven like the category's and the article's (12-11 Siófok: the Sió-canal barge,
      // „… 2019 Siófok.jpg”, came from the text search and fell on the landmark rule meant for nameless places)
      if (!a.c.proven) accepted[i] = { ...a, c: { ...a.c, proven: true } };
      continue;
    }
    const asLand: Cand = { ...a.c, tier: "land", proven: false };
    // 12-18: not the town and no coordinate → not „the area” either (it may be a namesake anywhere)
    // (a title naming the town does not do: „Sierra salvada.jpg” names Salvada, „… Santa Cruz de Tenerife …” Santa Cruz)
    const why = a.km === undefined ? "koordináta nélkül" : a.km > LAND_MAX_KM ? "messze" : townVerdict(a.s, "land", a.km);
    if (why) {
      net.reject("másik település képe");
      accepted.splice(i, 1);
    } else {
      accepted[i] = { ...a, c: asLand, rank: rankOf(a.s, asLand) };
    }
  }
  };
  await ownTown(0);
  trace(`saját település: ${accepted.length}`);

  const heroCount = () => accepted.filter((a) => a.c.w >= HERO_MIN_W && a.c.w >= a.c.h * HERO_MIN_RATIO && heroView(a.s, a.c.tier)).length;


  // ② the landscape around — ONLY when the town itself gave fewer than HEROES_WANT good heroes (coordinator
  // 2026-11-25, speed: the geosearch rings were ~40 % of a town's time and rarely changed the pick).
  let landDone = false;
  const collectLand = async (): Promise<void> => {
  if (landDone) return;
  landDone = true;
  const c2: Cand[] = [];
  const rings: [number, number][] = [[0, 0], [0.11, 0], [-0.11, 0], [0, 0.16], [0, -0.16]];
  for (const [dl, dg] of rings) c2.push(...(await byGeo(net, t.lat + dl, t.lon + dg, "land", dl || dg ? "környék ~12 km" : "környék 0–10 km")));
  // Own country only, from the picture's coordinate (a coordinate-less fallback picture is not taken).
  const own: Cand[] = [];
  for (const c of c2) {
    if (c.lat === undefined || c.lon === undefined) {
      net.reject("tartalék: nincs koordináta");
      continue;
    }
    // rules 8: a picture taken in the town's core is a candidate picture OF the town (a city's own streets and squares
    // are found by the coordinate search, not by its name) — the own-settlement check below confirms it or makes it
    // a landscape of the area again
    own.push(kmBetween(t, { lat: c.lat, lon: c.lon }) <= TOWN_CORE_KM ? { ...c, tier: "town" } : c);
  }
  const before = accepted.length;
  await judge(own, 60);
  // The country check runs only on the accepted ones (few) — Nominatim is a shared service.
  for (let i = accepted.length - 1; i >= before; i--) {
    const a = accepted[i]!;
    const cc = await countryAtPoint(a.c.lat!, a.c.lon!);
    if (cc !== t.country.toUpperCase()) {
      // no answer = unknown: the picture is not taken, and the pick is marked „source failed” (not „no good picture”)
      if (cc === null) net.stats.sourceError ??= "nominatim: az ország nem állapítható meg";
      net.reject(cc === null ? "tartalék: az ország nem ismert" : "tartalék: másik ország");
      accepted.splice(i, 1);
    }
  }
  await ownTown(before);
  };
  if (heroCount() < HEROES_WANT) await collectLand();

  // rules 8 (12-05, coordinator: owner-approved plans of Debrecen, Szeged, Miskolc and Kaposvár waited with no opening
  // picture — a city takes no library landscape, and their sets had 0 heroes with 66–115 town pictures never scored, the
  // pass judged the first 60 by quality only; the few CLIP let through, the final judge refused): while the town gives fewer
  // than HEROES_WANT hero candidates, the next town pictures are judged too, up to TOWN_EXTRA_PASSES more passes of the same
  // size, before the region is looked at
  for (let pass = 0; pass < TOWN_EXTRA_PASSES && heroCount() < HEROES_WANT; pass++) {
    const from = accepted.length;
    if (!(await judgeDeferred("town", 60))) break;
    await ownTown(from);
  }

  // ③ the region — only when no hero has turned up yet (and again when the judge found no good one, below).
  let regionDone = false;
  const collectRegion = async (): Promise<void> => {
  if (regionDone || !wd) return;
  regionDone = true;
  {
    const c3: Cand[] = [];
    let it = wd.it;
    for (let lvl = 0; lvl < 2 && it; lvl++) {
      const pid = claim(it, "P131")[0]?.id;
      if (!pid) break;
      const e = await net.wikidata({ action: "wbgetentities", ids: pid, props: "claims" });
      it = e?.entities?.[pid];
      if (!it || claim(it, "P297").length) break; // a whole country is too broad for „the region”
      c3.push(...(await byTitles(net, claim(it, "P18"), "region", `régió ${pid}`)));
      const cat = claim(it, "P373")[0];
      if (cat) {
        c3.push(...(await bySearch(net, `incategory:"${cat}" filew:>1599 filetype:bitmap`, "region", `régió-kategória ${pid}`, 30)));
        // v5: the region's LANDSCAPES across its whole category tree (a village with no picture of its own still
        // gets its area's best view — coordinator 2026-11-25, Fajsz / Biharugra / Csólyospálos).
        c3.push(...(await bySearch(net, `deepcat:"${cat}" (landscape OR panorama OR látkép OR táj OR krajolik OR Landschaft) filew:>1599 filetype:bitmap`, "region", `régió-tájkép ${pid}`, 50)));
      }
    }
    const before3 = accepted.length;
    await judge(c3, 60);
    for (let i = accepted.length - 1; i >= before3; i--) {
      const a = accepted[i]!;
      if (a.c.lat === undefined || a.c.lon === undefined) continue; // the region item itself vouches for it
      const cc = await countryAtPoint(a.c.lat, a.c.lon);
      if (cc !== t.country.toUpperCase()) {
        if (cc === null) net.stats.sourceError ??= "nominatim: az ország nem állapítható meg";
        net.reject(cc === null ? "tartalék: az ország nem ismert" : "tartalék: másik ország");
        accepted.splice(i, 1);
      }
    }
  }
  };
  if (heroCount() === 0) await collectRegion();

  // Order: the town before the landscape before the region, by rank inside a tier.
  const tierRank: Record<TownTier, number> = { town: 0, land: 1, region: 2 };
  let distinct: typeof accepted = [];
  // RULES 10 — THE ISLAND RULE (coordinator 12-06, the library's rule f07bf940b, engine/shore.ts): a picture taken on an island
  // stands only for that island's town, an island town takes only its own island's pictures (a mainland view of the Zadar
  // waterfront is not Iž's; Komiža's set must not open with Hvar). Measured on the file's own GPS; a file without one keeps
  // its place (a town-tier picture is named for the town). No shore map on disk: no claim.
  const townIsland = shoreMapLoaded() ? islandAt(t.lat, t.lon) : null;
  const islandOff = new Set<object>();
  const islandCheck = (): void => {
    if (!shoreMapLoaded()) return;
    for (let i = accepted.length - 1; i >= 0; i--) {
      const a = accepted[i]!;
      if (a.c.lat === undefined || a.c.lon === undefined || islandOff.has(a)) continue;
      if (islandAt(a.c.lat, a.c.lon) !== townIsland) {
        islandOff.add(a);
        net.reject(townIsland ? "szigeti település, a kép nem a szigetén készült" : "szigeten készült kép, a település nem azon a szigeten van");
        accepted.splice(i, 1);
      }
    }
  };
  const rebuild = (): void => {
    islandCheck();
    accepted.sort((a, b) => tierRank[a.c.tier] - tierRank[b.c.tier] || b.rank - a.rank);
    // One view once: a near-identical picture (same dHash within SAME_VIEW_BITS) of a better one leaves.
    distinct = [];
    for (const a of accepted) {
      const twin = distinct.some((d) => {
        const dist = a.dhash && d.dhash ? hashDistance(a.dhash, d.dhash) : null;
        return dist !== null && dist <= SAME_VIEW_BITS;
      });
      if (!twin) distinct.push(a);
    }
  };
  rebuild();
  const heroSized = (a: (typeof accepted)[number]): boolean => a.c.w >= HERO_MIN_W && (a.c.w >= a.c.h * HERO_MIN_RATIO || a.c.upright === true) && heroView(a.s, a.c.tier, a.c.proven === true);

  // v6 THE FINAL JUDGE (media/townJudge.ts, coordinator 2026-11-25): CLIP pre-filters, a subscription `claude -p`
  // image verdict decides — tier by tier (the town, then the landscape around, then the region), the CLIP top 6 of
  // a tier in ONE call. Only „jó” may open a page; no „jó” in any tier → no hero → the lead gets no letter.
  // Crop rules: the place's character (coast / mountains / city / countryside) goes into the judge's criteria — it is known
  // before the judge now (Overpass / Wikidata, the same rule as before).
  const style = await styleOf(net, t, wd?.it, accepted);
  const pops = claim(wd?.it, "P1082").map((v: any) => Number(String(v?.amount ?? "").replace(/^\+/, ""))).filter((x: number) => Number.isFinite(x) && x > 0);
  // always stored (0 = not stated): the waiting-plan look sends a set without the key back for a re-pick once, never again
  net.stats.population = pops.length ? Math.max(...pops) : 0;
  const judged = new Set<TownTier>();
  // v7: the town's relief, asked once when a hero pool is first judged (townIsFlat).
  let flat: boolean | null | undefined;
  const goodOf = async (tier: TownTier): Promise<(typeof accepted)[number][]> => {
    // Only a picture that shows the town itself may open its page (townCurated.townHeroRefusal, coordinator 11-29).
    if (flat === undefined) flat = await townIsFlat(t.lat, t.lon);
    let pool = distinct.filter((a) => a.c.tier === tier && heroSized(a) && !townHillRefusal(a.s, flat ?? null) && !townHeroRefusal({ url: a.c.pageUrl, title: a.c.title.replace(/^File:/, ""), tier: a.c.tier, ...(a.km !== undefined ? { km: a.km } : {}) }, t.city));
    // diagnostics only (TOWN_JUDGE_LOG): the hero funnel of the tier — how many candidates each hero bar keeps
    if (process.env.TOWN_JUDGE_LOG) {
      const tierAll = distinct.filter((a) => a.c.tier === tier);
      const wide = tierAll.filter((a) => a.c.w >= HERO_MIN_W && a.c.w >= a.c.h * HERO_MIN_RATIO);
      const aerial = wide.filter((a) => (a.s.x.aerial ?? 1) >= 0.3);
      const quality = aerial.filter((a) => heroQuality(a.s, a.c.tier));
      const { appendFileSync } = await import("node:fs");
      appendFileSync(process.env.TOWN_JUDGE_LOG, `${JSON.stringify({ town: t.city, funnel: tier, all: tierAll.length, wide: wide.length, aerial: aerial.length, quality: quality.length, pool: pool.length, notWideTitles: tierAll.filter((a) => !wide.includes(a)).slice(0, 8).map((a) => `${a.c.title.slice(5, 60)} ${a.c.w}x${a.c.h}`), lowAerial: wide.filter((a) => !aerial.includes(a)).slice(0, 10).map((a) => `${a.c.title.slice(5, 60)} a=${(a.s.x.aerial ?? 0).toFixed(2)} v=${(a.s.x.view ?? 0).toFixed(2)}`) })}\n`);
    }
    if (tier !== "town") {
      // v7: a landscape taken high above the town (hilltopRefusal) — one height call for the town and the cameras
      const cams = pool.slice(0, 12).filter((a) => a.c.lat !== undefined && a.c.lon !== undefined);
      const hs = await heightsAt([{ lat: t.lat, lon: t.lon }, ...cams.map((a) => ({ lat: a.c.lat!, lon: a.c.lon! }))]);
      const out = new Set(cams.filter((a, k) => {
        const why = hilltopRefusal(hs[0] ?? null, hs[k + 1] ?? null);
        if (why) net.reject("hegyről készült kép");
        return why !== null;
      }));
      pool = pool.filter((a) => !out.has(a));
    }
    // rules 8: a tier is judged again only on pictures the judge has not seen (the extra town passes, below)
    const kept = pool.filter((a) => a.verdict?.verdict === "jó");
    pool = judged.has(tier) ? pool.filter((a) => !a.verdict) : pool;
    // rules 13: one call judges either proven pictures of the town (PROVEN_RULE) or the others — the proven ones first
    if (tier === "town" && pool.some((a) => a.c.proven)) pool = pool.filter((a) => a.c.proven);
    // rules 13 (Szeged trial 12-11: the proven pool led with upright files — the band shows 28 % of them, the frame rule refuses
    // them without a judge, a whole call spent): the landscape-format pictures first, an upright one only when they run out
    // and (coordinator 12-11) the order before the judge: the Commons' rated pictures (Quality / Featured / Valued), then the
    // pictures of the town's Wikipedia articles, then a view word in the title (panorama, skyline, river bank, square), then
    // the rest; a picture CLIP found suspicious (a sports ground, a grave, a statue, a plaque — under the refusal bar) last
    const tierKey = (a: (typeof pool)[number]): number =>
      (a.c.upright ? 8 : 0) + (suspicious(a.s) ? 4 : 0) + (a.c.quality ? 0 : a.c.origin === "Wikipédia-cikk képe" ? 1 : VIEW_TITLE.test(a.c.title) ? 2 : 3);
    pool = pool.map((a, i) => ({ a, i, k: tierKey(a) })).sort((x, y) => x.k - y.k || x.i - y.i).map((x) => x.a);
    pool = pool.slice(0, 6);
    const provenCall = tier === "town" && pool.length > 0 && pool.every((a) => a.c.proven);
    if (!pool.length) return kept;
    judged.add(tier);
    const note = tier === "town" ? "A képek a település saját képei." : tier === "land" ? "A képek a település KÖRNYÉKÉNEK tájképei (a lapon „a környék tája” felirattal jelennek meg)." : "A képek a település RÉGIÓJÁNAK tájképei.";
    // CROP RULES — THE CROP THE GUEST SEES (heroCrop.ts): each candidate at its best focus point, as the wide desktop band and
    // the phone screen, from the 960 px file (the 330 px thumbnail is too small for a phone crop); the judge rules on
    // these two crops. A file that does not download keeps the whole thumbnail (judged as before, default focus).
    const items: { id: string; buf: Buffer; title: string; crops?: { wide: Buffer; screen: Buffer; phone: Buffer } }[] = [];
    // BARE ROCK / A MOUNTAIN FACE NEVER OPENS (brief hero-kopar-szikla-vis, 2026-12-01 — heroRegions.ts): the share of the
    // three crops that is the town, water, green, mountain, sky or bare rock, measured on CLIP tiles ($0). A candidate the
    // rule refuses is „gyenge” without a judge call; the judge sees only the rest.
    const barren = new Map<number, string>();
    for (let i = 0; i < pool.length; i++) {
      const a = pool[i]!;
      const big = await net.buf(a.c.thumb330.replace(/\/330px-/, `/${JUDGE_SRC_PX}px-`));
      // a crop variant (rules 9) is judged at its own focus point
      const f = a.altFocus ?? (big ? await heroFocus(big, a.c.tier).catch(() => null) : null);
      if (big && f) {
        a.focus = { fx: f.fx, fy: f.fy };
        const why = await barrenHeroWhy(big, a.c.tier === "town" ? "town" : style === "mediterranean" ? "coast" : "landscape", f.fx, f.fy, { proven: a.c.proven === true && a.c.tier === "town" }).catch(() => null);
        if (why) {
          barren.set(i, why);
          continue;
        }
        const crops = await heroCrops(big, f.fx, f.fy).catch(() => null);
        items.push({ id: `k${i + 1}`, buf: a.buf, title: a.c.title, ...(crops ? { crops } : {}) });
      } else {
        items.push({ id: `k${i + 1}`, buf: a.buf, title: a.c.title });
      }
    }
    const r = await judgeTownCandidates(t.city, t.country, note, items, style, { proven: provenCall });
    net.stats.judgeCostUsd = +((net.stats.judgeCostUsd ?? 0) + r.costUsd).toFixed(4);
    net.stats.judgeCalls = (net.stats.judgeCalls ?? 0) + 1;
    if (r.error) net.stats.judgeError = r.error;
    pool.forEach((a, i) => {
      const why = barren.get(i);
      if (why) {
        trace(`  ${tier}${a.c.proven ? "*" : ""} kopár: ${a.c.title.slice(5, 70)} — ${why.slice(0, 120)}`);
        a.verdict = { id: `k${i + 1}`, verdict: "gyenge", reason: why };
        // rules 13 (Szeged trial 12-11: the same upright files came back every call): a portrait's band is a strip at any
        // focus point — no other crop is tried
        if (/^álló \/ keskeny kép/.test(why)) a.altTried = true;
        net.reject("kopár szikla / hegy uralja");
        return;
      }
      const v = r.items.find((x) => x.id === `k${i + 1}`);
      if (v) a.verdict = v;
      trace(`  ${tier}${a.c.proven ? "*" : ""} ${v?.verdict ?? "-"}: ${a.c.title.slice(5, 70)} — ${(v?.reason ?? "").slice(0, 140)}`);
      net.reject(`bíró: ${v?.verdict ?? "nincs ítélet"}`);
    });
    // rules 12: THE DEFECT SCAN — a „jó” is scanned on full-detail tiles (townJudge.defectScan); a crane / mast / cable / sign /
    // stamp anywhere makes it „rossz”; a scan that does not answer keeps the picture out of this pass (no unchecked hero)
    for (const a of pool) {
      if (a.verdict?.verdict !== "jó") continue;
      const big = await net.buf(a.c.thumb330.replace(/\/330px-/, `/${JUDGE_SRC_PX}px-`));
      const d = big ? await defectScan(big, { town: a.c.proven === true && a.c.tier === "town" }) : { flaw: false, what: "", error: "letöltés sikertelen" };
      if (d.error || d.flaw) {
        a.verdict = { ...a.verdict, verdict: d.error ? "gyenge" : "rossz", reason: d.error ? `hibakereső nem válaszolt: ${d.error}` : `hibakereső: ${d.what}` };
        net.reject(d.error ? "hibakereső: nincs válasz" : "hibakereső: tiltott tárgy");
        trace(`  hibakereső → ${a.verdict.verdict}: ${a.c.title.slice(5, 70)} — ${a.verdict.reason.slice(0, 120)}`);
      }
    }
    // RULES 9 — THE CROP AS A VARIANT (coordinator 12-06): a picture the judge called „gyenge” for its CROP (the band or the
    // phone frame, the foreground — cropBlamed) is judged once more at another focus point (heroFocusAlternative) before
    // it is given up; the judge's bar is the same. Once per picture.
    for (const a of pool) {
      if (a.altTried || a.verdict?.verdict !== "gyenge" || !a.focus || !cropBlamed(a.verdict.reason)) continue;
      a.altTried = true;
      const big = await net.buf(a.c.thumb330.replace(/\/330px-/, `/${JUDGE_SRC_PX}px-`));
      const alt = big ? await heroFocusAlternative(big, a.c.tier, a.focus).catch(() => null) : null;
      if (!alt) continue;
      a.altFocus = { fx: alt.fx, fy: alt.fy };
      a.focus = a.altFocus;
      delete a.verdict;
      net.reject("más vágással újra a bíró elé");
    }
    return [...kept, ...pool.filter((a) => a.verdict?.verdict === "jó")];
  };
  // does a tier still hold a hero-sized, allowed picture the judge has not seen? (the same filter as goodOf's pool)
  const unjudgedLeft = (tier: TownTier): boolean =>
    distinct.some((a) => a.c.tier === tier && !a.verdict && heroSized(a) && !townHillRefusal(a.s, flat ?? null) && !townHeroRefusal({ url: a.c.pageUrl, title: a.c.title.replace(/^File:/, ""), tier: a.c.tier, ...(a.km !== undefined ? { km: a.km } : {}) }, t.city));
  // RULES 9 (coordinator 12-06: „mielőtt egy település üresen marad, a bíró a pontozatlan jelölteket is pontozza, kötegekben,
  // amíg a jelöltek el nem fogynak”) — EVERY tier (the town, the landscape around, the region): the judge first takes the
  // tier's next scored, unjudged pictures (6 a call — the old loop stopped as soon as no UNSCORED town picture was left, though
  // scored ones beyond the first 6 had never been judged, and the land / region tiers were judged once), and only then are the
  // tier's next 60 scored; until both run out (TOWN_JUDGE_CALLS_MAX bounds a runaway, never a normal town). Measured 12-06:
  // all 459 waiting rows' towns held an empty current set; Hajdúszoboszló with 40 land / region pictures never scored.
  const ownCountryFrom = async (from: number): Promise<void> => {
    for (let i = accepted.length - 1; i >= from; i--) {
      const a = accepted[i]!;
      if (a.c.lat === undefined || a.c.lon === undefined) continue;
      const cc = await countryAtPoint(a.c.lat, a.c.lon);
      if (cc !== t.country.toUpperCase()) {
        if (cc === null) net.stats.sourceError ??= "nominatim: az ország nem állapítható meg";
        net.reject(cc === null ? "tartalék: az ország nem ismert" : "tartalék: másik ország");
        accepted.splice(i, 1);
      }
    }
  };
  // rules 10: the judge goes on until the town has heroesWant excellent heroes in the tier (or the candidates run out)
  const want = Math.max(1, Math.floor(t.heroesWant ?? 1));
  // rules 11 (coordinator 12-07: the ceiling dropped owner-page plans in Budapest, Kecskemét, Eger — Budapest's whole pool was
  // 214 pictures, every search read its first 50 hits only): when the town's candidates run out short of `want`, the NEXT
  // pages of its searches and targeted searches (views, panoramas, aerials, the Commons' rated pictures) bring more town
  // candidates — scored, the town rule, the judge exactly as the first ones (the bar unchanged), one search at a time.
  const townCat = claim(wd?.it, "P373")[0] as string | undefined;
  const viewWords = "(panorama OR panoráma OR látkép OR skyline OR aerial OR légifotó OR view OR kilátás OR pogled OR veduta OR Ansicht)";
  const townExtras: [string, number][] = [
    ...(townCat ? ([[`deepcat:"${townCat}" ${viewWords} filew:>1599 filetype:bitmap`, 0], [`deepcat:"${townCat}" filew:>1599 filetype:bitmap`, 50], [`deepcat:"${townCat}" filew:>1599 filetype:bitmap`, 100], [`deepcat:"${townCat}" ${viewWords} filew:>1599 filetype:bitmap`, 50]] as [string, number][]) : []),
    [`"${t.city}" ${viewWords} filew:>1599 filetype:bitmap`, 0],
    [`"${t.city}" (incategory:"Valued_images" OR incategory:"Featured_pictures" OR incategory:"Quality_images") filew:>1599`, 0],
    [`intitle:"${t.city}" filew:>1599 filetype:bitmap`, 50],
    [`intitle:"${t.city}" filew:>1599 filetype:bitmap`, 100],
  ];
  const moreTown = async (): Promise<boolean> => {
    while (townExtras.length) {
      const [q, off] = townExtras.shift()!;
      const fresh = (await bySearch(net, q, "town", "további városkép", 50, off)).filter((c) => !seen.has(c.title));
      if (!fresh.length) continue;
      for (const c of fresh) seen.add(c.title);
      net.stats.candidates += fresh.length;
      deferred.push(...fresh);
      return true;
    }
    return false;
  };
  const exhaust = async (tier: TownTier): Promise<(typeof accepted)[number][]> => {
    let g = await goodOf(tier);
    // rules 13 (coordinator 12-11): while the tier has fewer than PROVEN_GOOD_MIN good heroes the judge budget grows past
    // TOWN_JUDGE_CALLS_MAX, up to TOWN_JUDGE_CALLS_GROWN calls (the candidates run out first in a small town)
    const budget = (): number => (g.length < PROVEN_GOOD_MIN ? TOWN_JUDGE_CALLS_GROWN : TOWN_JUDGE_CALLS_MAX + Math.ceil(want / 2));
    // rules 13: a PROVEN hero has no live-plan ceiling, so PROVEN_GOOD_MIN proven heroes serve every lead of the town
    const enough = (): boolean => g.length >= want || (g.filter((a) => a.c.proven).length >= PROVEN_GOOD_MIN);
    for (let calls = 1; calls < budget() && !enough(); calls++) {
      if (!unjudgedLeft(tier)) {
        const from = accepted.length;
        if (!deferred.some((c) => c.tier === tier) && !(tier === "town" && (await moreTown()))) break;
        if (!(await judgeDeferred(tier, 60))) break;
        if (tier !== "town") await ownCountryFrom(from);
        if (tier !== "region") await ownTown(from);
        rebuild();
        if (!unjudgedLeft(tier)) continue;
      }
      g = await goodOf(tier);
    }
    return g;
  };
  trace("bíró indul");
  let good = await exhaust("town");
  trace(`bíró kész: ${good.length} jó`);
  if (!good.length) {
    await collectLand();
    rebuild();
    good = await exhaust("land");
  }
  if (!good.length) {
    await collectRegion();
    rebuild();
    good = await exhaust("region");
  }

  const toPick = (a: (typeof accepted)[number], hero: boolean): TownPick => ({
    url: sizedUrl(a.c, hero),
    title: a.c.title.replace(/^File:/, ""),
    pageUrl: a.c.pageUrl,
    author: a.c.author,
    license: a.c.license,
    ...(a.c.licenseUrl ? { licenseUrl: a.c.licenseUrl } : {}),
    tier: a.c.tier,
    score: +a.rank.toFixed(3),
    ...(a.km !== undefined ? { km: a.km } : {}),
    ...(a.c.lat !== undefined && a.c.lon !== undefined ? { lat: +a.c.lat.toFixed(5), lon: +a.c.lon.toFixed(5) } : {}),
    bucket: a.s.bucket,
    ...(a.dhash ? { dhash: a.dhash } : {}),
    heroOk: hero && a.verdict?.verdict === "jó",
    ...(a.c.proven && a.c.tier === "town" ? { proven: true } : {}),
    ...(a.verdict ? { judge: { verdict: a.verdict.verdict, reason: a.verdict.reason.slice(0, 200) }, judgeV: JUDGE_VERSION } : {}),
    ...(a.focus ? { focusX: a.focus.fx, focusY: a.focus.fy } : {}),
  });

  // v7: a picture whose main subject is a person (the people detector, photoKind.peopleMass) never stands for the
  // town, hero or gallery (coordinator 11-29, Gyula); asked only for the pictures that may be kept.
  const personMemo = new Map<object, boolean>();
  const showsPerson = async (a: (typeof accepted)[number]): Promise<boolean> => {
    if (!personMemo.has(a)) {
      const v = await classifyPhotoBuffer(a.buf).catch(() => null);
      personMemo.set(a, v != null && peopleMass(v) >= PEOPLE_OFF_PAGE);
      if (personMemo.get(a)) net.reject("ember a fő tárgy");
    }
    return personMemo.get(a)!;
  };
  // v7b (coordinator 11-29: Doboz in Gyula's gallery; blind run: „Mindszentkálla07” at Gyulakeszi, „View from Kopasz
  // Hill, Tokaj” at Rakamaz): a landscape taken in ANOTHER settlement whose title names that settlement is that
  // settlement's picture — never the town's, hero or gallery.
  const otherMemo = new Map<object, boolean>();
  let townHeight: number | null | undefined;
  const namesOtherSettlement = async (a: (typeof accepted)[number]): Promise<boolean> => {
    if (a.c.tier === "town" || a.c.lat === undefined || a.c.lon === undefined) return false;
    if (!otherMemo.has(a)) {
      const at = await settlementAtPoint(a.c.lat, a.c.lon).catch(() => null);
      let other = at != null && fold(at) !== fold(t.city) && !namesTown(at, t.city) && namesTown(a.c.title.replace(/^File:/, ""), at);
      if (other) net.reject("másik település nevét viseli");
      else {
        // the view from a hill high above the town (hilltopRefusal) leaves the gallery too
        if (townHeight === undefined) townHeight = (await heightsAt([{ lat: t.lat, lon: t.lon }]))[0] ?? null;
        const cam = townHeight === null ? null : ((await heightsAt([{ lat: a.c.lat, lon: a.c.lon }]))[0] ?? null);
        other = hilltopRefusal(townHeight, cam) !== null;
        if (other) net.reject("hegyről készült kép");
      }
      otherMemo.set(a, other);
    }
    return otherMemo.get(a)!;
  };
  const withoutPeople = async (list: (typeof accepted)[number][]): Promise<(typeof accepted)[number][]> => {
    const out: (typeof accepted)[number][] = [];
    for (const a of list) if (!(await showsPerson(a)) && !(await namesOtherSettlement(a))) out.push(a);
    return out;
  };
  // Heroes: ONLY the judge's „jó” pictures, in rank order (one tier — the first that had a good one).
  const heroPool = await withoutPeople(good);
  const heroes: typeof accepted = [];
  // At most 3 of one kind (5 harbour views of Makarska would make its leads' pages look alike).
  for (const a of heroPool) {
    if (heroes.length >= Math.max(HEROES_MAX, want)) break;
    if (heroes.length >= HEROES_WANT && a.c.tier !== heroes[0]!.c.tier) break;
    if (heroes.filter((h) => h.s.bucket === a.s.bucket).length >= 3 && heroPool.some((o) => !heroes.includes(o) && o !== a && o.c.tier === a.c.tier && heroes.filter((h) => h.s.bucket === o.s.bucket).length < 3)) continue;
    heroes.push(a);
  }
  // Gallery: the rest of the town and its landscape (never the region), round-robin over the buckets.
  // A picture the judge called „rossz” (it would pass for the lodging, a sign, a station…) stays off the gallery too.
  // v7: the gallery obeys the town rule too (townHeroRefusal: the next village's picture is not this town's).
  const rest = await withoutPeople(
    distinct.filter((a) => !heroes.includes(a) && !a.c.upright && a.c.tier !== "region" && a.verdict?.verdict !== "rossz" && !townHeroRefusal({ url: a.c.pageUrl, title: a.c.title.replace(/^File:/, ""), tier: a.c.tier, ...(a.km !== undefined ? { km: a.km } : {}) }, t.city)),
  );
  const order: GalleryBucket[] = ["strand", "square", "sight", "landscape"];
  const byBucket = new Map(order.map((b) => [b, rest.filter((a) => a.s.bucket === b)]));
  const gallery: typeof accepted = [];
  for (let round = 0; gallery.length < GALLERY_MAX && round < GALLERY_MAX; round++) {
    let added = false;
    for (const b of order) {
      const a = byBucket.get(b)![round];
      if (a && gallery.length < GALLERY_MAX) {
        gallery.push(a);
        added = true;
      }
    }
    if (!added) break;
  }

  for (const _ of deferred) net.reject("nem pontozva (keret)");
  net.stats.seconds = Math.round((Date.now() - t0) / 1000);
  return {
    tier: heroes[0]?.c.tier ?? "none",
    heroes: heroes.map((a) => toPick(a, true)),
    gallery: gallery.map((a) => toPick(a, false)),
    style,
    ...(wd ? { wikidata: wd.id } : {}),
    stats: net.stats,
  };
}

/**
 * Re-screen a STORED set under the current rules without searching again (v1 → v2, 2026-11-25): each picture's
 * 330 px thumbnail is judged anew; the rejected leave, heroes are re-chosen (hero-sized, a view not a map)
 * and re-ranked with the brightness bonus, the rest fills the gallery round-robin. Network: one thumbnail
 * per picture (~12 per town).
 */
export async function rescreenTownPicks(
  heroes: readonly TownPick[],
  gallery: readonly TownPick[],
): Promise<{ heroes: TownPick[]; gallery: TownPick[]; dropped: { title: string; why: string }[] }> {
  const net = new Net();
  const kept: { p: TownPick; s: TownScores; score: number; hero: boolean }[] = [];
  const dropped: { title: string; why: string }[] = [];
  for (const p of [...heroes, ...gallery]) {
    if (BAD_FILE_NAME.test(`File:${p.title}`) || graveSubject(p.title)) {
      dropped.push({ title: p.title, why: "fájlnév: tiltott téma" });
      continue;
    }
    const b = await net.buf(p.url.replace(/\/(?:960|1280|1920)px-/, "/330px-"));
    const emb = b ? await clipImageEmbedding(b) : null;
    if (!emb) {
      kept.push({ p, s: null as never, score: p.score, hero: p.heroOk });
      continue;
    }
    const s = scoreTownEmbedding(emb);
    const why = townVerdict(s, p.tier, p.km);
    if (why) {
      dropped.push({ title: p.title, why });
      continue;
    }
    const wasHeroSized = heroes.includes(p) || p.heroOk;
    kept.push({ p, s, score: p.score + brightBonus(s), hero: wasHeroSized && heroView(s, p.tier) });
    await sleep(100);
  }
  const tierRank: Record<TownTier, number> = { town: 0, land: 1, region: 2 };
  kept.sort((a, b) => tierRank[a.p.tier] - tierRank[b.p.tier] || b.score - a.score);
  const newHeroes: typeof kept = [];
  for (const k of kept.filter((x) => x.hero)) {
    if (newHeroes.length >= HEROES_MAX) break;
    if (newHeroes.length >= HEROES_WANT && k.p.tier !== newHeroes[0]!.p.tier) break;
    newHeroes.push(k);
  }
  const rest = kept.filter((k) => !newHeroes.includes(k) && k.p.tier !== "region");
  const order: GalleryBucket[] = ["strand", "square", "sight", "landscape"];
  const newGallery: typeof kept = [];
  for (let round = 0; newGallery.length < GALLERY_MAX && round < GALLERY_MAX; round++) {
    let added = false;
    for (const bk of order) {
      const k = rest.filter((x) => x.p.bucket === bk)[round];
      if (k && newGallery.length < GALLERY_MAX) {
        newGallery.push(k);
        added = true;
      }
    }
    if (!added) break;
  }
  const out = (k: (typeof kept)[number], hero: boolean): TownPick => ({ ...k.p, score: +k.score.toFixed(3), heroOk: hero });
  return { heroes: newHeroes.map((k) => out(k, true)), gallery: newGallery.map((k) => out(k, k.hero)), dropped };
}
