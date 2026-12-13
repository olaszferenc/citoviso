// THE EXCELLENCE PROBE'S THRESHOLD, MEASURED (12-10, Production coordinator: 2 openers in 1.5 h at 0.38 — „a küszöböt MÉRÉSSEL
// kalibráljuk, nem találomra”). On a random sample of the harvested candidates (the Pixabay harvest's cached API answers,
// placed by their own tags exactly as the harvester places them, and — when given — Commons candidate lists) every picture
// meets the library chain up to the probe (landscape → close-up → flaw → dull, with the tone fix's one retry); its probe
// score is recorded; every picture at or above the lowest asked threshold then meets the rest (barren → hero judge → defect
// scan). Nothing enters the library: the output is a count per threshold and unit, the score distribution, and one contact
// sheet for the coordinator's blind look (random pictures of the band that PASSED the judge and the defect scan).
// The water rule needs the waiting leads' points and is not applied here (the build and the page apply it).
//
//   nice npx tsx scripts/stock-probe-calibrate.mts --api <dir>[,<dir>] [--commons <candidates.json>,…] --n 400
//        --thresholds 0.38,0.35,0.32,0.30 --out <dir> --sheet assets/design-refs/_drafts/szonda-kalibracio.html
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { LANDSCAPE_UNITS } from "../src/engine/landscapeUnit.js";
import { barrenHeroWhy } from "../src/media/heroRegions.js";
import { clipImageEmbedding } from "../src/media/photoKind.js";
import { placeOf, type Hit } from "./pixabay-place.mjs";
import { closeUpWhy, dullLandscapeWhy, excellenceOfEmbedding, excellenceProbeFor, libraryFlawWhy, nearestSettlement, notLandscapeWhy, TONE_FIX_WHY, toneFix, townscapeMass } from "./stock-hero-regions.mjs";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const outDir = arg("--out")!;
const sheetFile = arg("--sheet") ?? "assets/design-refs/_drafts/szonda-kalibracio.html";
const N = Number(arg("--n") ?? 400);
const TH = (arg("--thresholds") ?? "0.38,0.35,0.32,0.30").split(",").map(Number).sort((a, b) => b - a);
const LOW = Math.min(...TH);
mkdirSync(outDir, { recursive: true });

interface Cand {
  key: string;
  url: string;
  page: string;
  unit: string;
  cc: string;
  lat: number;
  lon: number;
  place: string;
  source: "pixabay" | "commons";
}
const cands = new Map<string, Cand>();
for (const dir of (arg("--api") ?? "").split(",").filter(Boolean)) {
  for (const f of readdirSync(dir)) {
    for (const h of (JSON.parse(readFileSync(path.join(dir, f), "utf8")).hits ?? []) as Hit[]) {
      const key = `pixabay:${h.id}`;
      if (cands.has(key) || h.imageWidth < 1280 || h.imageWidth < h.imageHeight * 1.2) continue;
      for (const cc of ["HU", "HR"]) {
        const p = placeOf(h, cc);
        if (typeof p === "string") continue;
        cands.set(key, { key, url: h.largeImageURL, page: h.pageURL, unit: p.unit, cc, lat: p.lat, lon: p.lon, place: p.place, source: "pixabay" });
        break;
      }
    }
  }
}
for (const f of (arg("--commons") ?? "").split(",").filter(Boolean)) {
  if (!existsSync(f)) continue;
  const j = JSON.parse(readFileSync(f, "utf8")) as { unit: string; country: string; cands: { title: string; lat: number; lon: number; thumb?: string; pageUrl?: string; why?: string }[] };
  for (const c of j.cands) {
    // only the candidates the licence / name / place filter let through (the picture rules are measured here)
    if (!c.thumb || (c.why && !/^(nem kiváló|nem nézve|fátyolos|szürke|bíró|hibakereső|kevéssé|sivár|nem tájkép|közeli|minta-képen|molinó|hibás|nem felismerhető)/.test(c.why))) continue;
    cands.set(c.title, { key: c.title, url: c.thumb, page: c.pageUrl ?? "", unit: j.unit, cc: j.country, lat: c.lat, lon: c.lon, place: c.title, source: "commons" });
  }
}
// a seeded shuffle: the same sample on a re-run (the result file below makes a re-run resume)
let seed = 20261210;
const rnd = (): number => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const all = [...cands.values()].sort((a, b) => a.key.localeCompare(b.key));
for (let i = all.length - 1; i > 0; i--) {
  const j = Math.floor(rnd() * (i + 1));
  [all[i], all[j]] = [all[j]!, all[i]!];
}
const sample = all.slice(0, N);
console.log(`jelölt: ${cands.size} (Pixabay ${[...cands.values()].filter((c) => c.source === "pixabay").length}), minta: ${sample.length}`); // i18n-exempt: operator log

interface Res {
  pre: string | null;
  score?: number;
  toned?: boolean;
  rest?: string | null;
}
const resFile = path.join(outDir, "results.json");
const res: Record<string, Res> = existsSync(resFile) ? JSON.parse(readFileSync(resFile, "utf8")) : {};
const thumbs = path.join(outDir, "thumbs");
mkdirSync(thumbs, { recursive: true });
const { defectScan, judgeTownCandidates } = await import("../src/media/townJudge.js");
const { heroCrops, heroFocus } = await import("../src/media/heroCrop.js");

async function download(url: string): Promise<Buffer | null> {
  for (let n = 0; n < 4; n++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "CitovisoStockBuilder/1.0 (https://citoviso.com; landscape library)" }, signal: AbortSignal.timeout(60_000) });
      if (r.status === 429) {
        await new Promise((x) => setTimeout(x, 20_000 * (n + 1)));
        continue;
      }
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    } catch {
      await new Promise((x) => setTimeout(x, 5_000));
    }
  }
  return null;
}
const small = (raw: Buffer): Promise<Buffer> => sharp(raw).rotate().resize(1280, 853, { fit: "cover", position: sharp.strategy.attention }).jpeg({ quality: 85 }).toBuffer();
const preWhy = async (buf: Buffer): Promise<string | null> => (await notLandscapeWhy(buf)) ?? (await closeUpWhy(buf)) ?? (await libraryFlawWhy(buf)) ?? (await dullLandscapeWhy(buf));

let done = 0;
for (const c of sample) {
  const known = res[c.key];
  if (known && (known.pre || known.score == null || known.score < LOW || known.rest !== undefined)) continue;
  const raw0 = await download(c.url);
  if (!raw0) continue;
  let raw = raw0;
  let r: Res = known ?? { pre: null };
  if (!known) {
    let buf = await small(raw);
    let pre = await preWhy(buf);
    if (pre && TONE_FIX_WHY.test(pre)) {
      raw = await toneFix(raw0);
      buf = await small(raw);
      pre = await preWhy(buf);
      r.toned = true;
    }
    r.pre = pre;
    if (!pre) {
      const emb = await clipImageEmbedding(buf).catch(() => null);
      r.score = emb ? Number(excellenceOfEmbedding(emb, excellenceProbeFor(c.cc) ?? undefined).toFixed(4)) : undefined;
    }
  } else if (known.toned) raw = await toneFix(raw0);
  if (!r.pre && r.score != null && r.score >= LOW) {
    const buf = await small(raw);
    await sharp(buf).resize(960, 640).jpeg({ quality: 78 }).toFile(path.join(thumbs, `${c.key.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 80)}.jpg`));
    const def = (LANDSCAPE_UNITS[c.cc] ?? []).find((u) => u.key === c.unit);
    let rest: string | null = await barrenHeroWhy(buf, "landscape", undefined, undefined, { foreign: true }).catch(() => null);
    if (!rest) {
      const f = await heroFocus(raw, "region").catch(() => null);
      const crops = f ? await heroCrops(raw, f.fx, f.fy).catch(() => null) : null;
      const style = def?.kind === "coast" ? "mediterranean" : def?.kind === "mountain" ? "alpine" : "rural";
      const town = (await townscapeMass(buf)) != null ? nearestSettlement(c.lat, c.lon, c.cc) : null;
      const j = await judgeTownCandidates(String(town ?? def?.name ?? c.unit), c.cc, `A régió: ${def?.name ?? c.unit}.`, [{ id: "k1", buf: raw, title: c.place, ...(crops ? { crops } : {}) }], style as never, { landscape: true });
      const v = j.items[0];
      if (!v) continue; // no verdict: a re-run asks again
      if (v.verdict !== "jó") rest = `bíró: ${v.verdict} — ${v.reason.slice(0, 120)}`;
      else {
        const d = await defectScan(raw);
        if (d.error) continue;
        if (d.flaw) rest = `hibakereső: ${d.what.slice(0, 120)}`;
      }
    }
    r.rest = rest;
  }
  res[c.key] = r;
  writeFileSync(resFile, JSON.stringify(res));
  if (++done % 25 === 0) console.log(`… ${done} kép`); // i18n-exempt: operator log
}

// ── the counts ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const measured = sample.filter((c) => res[c.key]);
const reached = measured.filter((c) => !res[c.key]!.pre && res[c.key]!.score != null);
const bins = [-Infinity, 0, 0.1, 0.2, 0.25, 0.3, 0.32, 0.35, 0.38, 0.45, 0.6, Infinity];
const hist = bins.slice(0, -1).map((lo, i) => ({ band: `${lo === -Infinity ? "<" : lo.toFixed(2)}–${bins[i + 1] === Infinity ? "" : bins[i + 1]!.toFixed(2)}`, n: reached.filter((c) => res[c.key]!.score! >= lo && res[c.key]!.score! < bins[i + 1]!).length }));
const pass = (c: Cand, th: number): boolean => !res[c.key]!.pre && (res[c.key]!.score ?? -9) >= th && res[c.key]!.rest === null;
const units = [...new Set(measured.map((c) => c.unit))].sort();
const perUnit = units.map((u) => ({ unit: u, measured: measured.filter((c) => c.unit === u).length, ...Object.fromEntries(TH.map((t) => [t.toFixed(2), measured.filter((c) => c.unit === u && pass(c, t)).length])) }));
const totals = Object.fromEntries(TH.map((t) => [t.toFixed(2), measured.filter((c) => pass(c, t)).length]));
const preReasons = new Map<string, number>();
for (const c of measured) if (res[c.key]!.pre) preReasons.set(res[c.key]!.pre!.replace(/[(:].*$/, "").trim(), (preReasons.get(res[c.key]!.pre!.replace(/[(:].*$/, "").trim()) ?? 0) + 1);
const restReasons = new Map<string, number>();
for (const c of measured) if (res[c.key]!.rest) restReasons.set(res[c.key]!.rest!.replace(/ —.*$/, "").trim(), (restReasons.get(res[c.key]!.rest!.replace(/ —.*$/, "").trim()) ?? 0) + 1);
const summary = { at: new Date().toISOString(), candidates: cands.size, sample: sample.length, measured: measured.length, reachedProbe: reached.length, toned: measured.filter((c) => res[c.key]!.toned).length, hist, totals, perUnit, preReasons: Object.fromEntries(preReasons), restReasons: Object.fromEntries(restReasons) };
writeFileSync(path.join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify({ measured: summary.measured, reachedProbe: summary.reachedProbe, hist, totals, restReasons: summary.restReasons }, null, 1)); // i18n-exempt: operator log

// ── the contact sheet: random pictures of the band [LOW, max threshold) that passed the judge and the defect scan ─────────
const top = Math.max(...TH);
const band = measured.filter((c) => !res[c.key]!.pre && res[c.key]!.score! >= LOW && res[c.key]!.score! < top && res[c.key]!.rest === null);
const pick = band.slice(0, 30);
const esc = (s: string): string => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const cards = pick
  .map((c, i) => {
    const f = path.join(thumbs, `${c.key.replace(/[^a-zA-Z0-9]+/g, "_").slice(0, 80)}.jpg`);
    const b64 = existsSync(f) ? readFileSync(f).toString("base64") : "";
    const r = res[c.key]!;
    return `<figure><img src="data:image/jpeg;base64,${b64}" alt=""><figcaption><b>${i + 1}.</b> szonda ${r.score!.toFixed(2)} · ${esc(c.unit)} · ${esc(c.place)}${r.toned ? " · tónusjavítva" : ""} · <a href="${esc(c.page)}" target="_blank" rel="noopener">${c.source}</a></figcaption></figure>`;
  })
  .join("\n");
const rows = perUnit.map((u) => `<tr><td>${esc(u.unit)}</td><td>${u.measured}</td>${TH.map((t) => `<td>${(u as Record<string, unknown>)[t.toFixed(2)]}</td>`).join("")}</tr>`).join("");
mkdirSync(path.dirname(sheetFile), { recursive: true });
writeFileSync(
  sheetFile,
  `<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Szonda-kalibráció ${new Date().toISOString().slice(0, 10)}</title>
<style>body{font:15px/1.45 system-ui,sans-serif;margin:16px;background:#f6f6f4;color:#222}h1{font-size:20px}table{border-collapse:collapse;margin:8px 0 18px}td,th{border:1px solid #ccc;padding:3px 8px;text-align:right}td:first-child{text-align:left}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:14px}figure{margin:0;background:#fff;border:1px solid #ddd}figure img{width:100%;display:block;aspect-ratio:3/2;object-fit:cover}figcaption{padding:6px 8px;font-size:14px}</style></head><body>
<h1>Szonda-kalibráció — a ${LOW.toFixed(2)}–${top.toFixed(2)} sáv, a bírón és a hibakeresőn ÁTMENT képek</h1>
<p>Minta: ${measured.length} véletlen jelölt (${cands.size} helyhez kötött közül). A szondáig jutott: ${reached.length}. Átmenne a teljes láncon (kopár-szabály + bíró + hibakereső; a part-szabály a lapon dől el): ${TH.map((t) => `${t.toFixed(2)}-nél <b>${totals[t.toFixed(2)]}</b>`).join(" · ")}.
A sávban átment: ${band.length} kép${band.length > 30 ? ", ebből 30 véletlen látszik" : ""}. Minden kép a mostani 0,38-as küszöb ALATT van: ezeket a mai szabály nem engedi a tárba.</p>
<table><tr><th>tájegység</th><th>minta</th>${TH.map((t) => `<th>≥${t.toFixed(2)}</th>`).join("")}</tr>${rows}</table>
<div class="grid">${cards || "<p>A sávban egy kép sem ment át a bírón és a hibakeresőn.</p>"}</div></body></html>\n`,
);
console.log(`kontaktlap: ${sheetFile} (${pick.length} kép, a sávban ${band.length})`); // i18n-exempt: operator log
process.exit(0);
