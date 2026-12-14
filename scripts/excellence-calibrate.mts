// A COUNTRY'S OWN EXCELLENCE PROBE (12-13, coordinator: „a kiválóság-szonda országonként kalibrált legyen; új országnál a
// tár-bíró ítéljen vakon egy ≥ 24 elemes mintán, abból jön az ország szondája és küszöbe”).
//
// Why: the 12-06 probe (src/media/libraryExcellenceProbe.json) was fitted on 74 HU/HR library openers; on Crete's coast it gave
// -0.8…-1.8 („The coast near Chania” -1.34) and 0 of 160 judged Commons pictures passed. A country without its own probe has
// none (scripts/stock-hero-regions.excellenceProbeFor → null): its harvest stops before the probe and lists those pictures in
// candidates.json („nincs <CC> kiválóság-kalibráció”) — that list is this tool's sample.
//
// What it does, with no person in the loop:
//   ① the sample: every candidate of the given harvest runs that passed the rules before the probe (landscape, close-up, flaw,
//      dull — with the tone fix the harvest applied), one per title, shuffled by a fixed hash;
//   ② the label: the LIBRARY JUDGE (media/townJudge.judgeTownCandidates, { landscape: true } — the same call the harvest and
//      stock-hero-regions.markJudged make; a SUBSCRIPTION `claude -p`, never API credit) calls each picture jó / gyenge / rossz;
//      a picture the judge does not answer is left out (never guessed);
//   ③ the split: the BLIND part (≥ 24, --blind) is put aside before anything is fitted;
//   ④ the fit: a logistic probe on the L2-normalised CLIP embedding (as the 12-06 probe: L2 1e-3, 400 full-batch steps), jó vs
//      the rest; the threshold is the lowest score above every non-„jó” picture's OUT-OF-FOLD score (5 folds), so the
//      threshold is never fitted on the scores it is judged by;
//   ⑤ the blind check: the probe scores the blind part — above the threshold there must be ≥ 1 „jó” and NO gyenge / rossz
//      (the 12-06 bar: „never a weak one in”). Only then is src/media/excellenceProbes/<cc>.json written; otherwise the
//      report says why and nothing is written (exit 3).
//   ⑥ JUDGE-ONLY (12-14, GR: 120 judged, 11 jó, blind AUC 0.64 — the CLIP probe does not tell a good Greek opener from a weak
//      one): when the sample was big enough but the probe does NOT SEPARATE (④/⑤ fail), --write records the country as
//      judge-only ({ judgeOnly: true } in the same file): the harvest skips the probe and the library judge + the defect scan
//      (the bar every picture meets anyway) decide every candidate. Slower (one subscription judge call per picture), never
//      laxer: a picture enters only as „jó” without a defect. Too small a sample is not that — it still writes nothing.
//
//   nice npx tsx scripts/excellence-calibrate.mts --country GR --runs <harvest out dir>[,<dir>…] [--blind 24] [--cache <dir>]
//        [--write]   (without --write: the report only)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { LANDSCAPE_UNITS } from "../src/engine/landscapeUnit.js";
import { clipImageEmbedding } from "../src/media/photoKind.js";
import { excellenceOfEmbedding, PROBE_DIR, toneFix, type ExcellenceProbe } from "./stock-hero-regions.mjs";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const country = (arg("--country") ?? "").toUpperCase();
const runs = (arg("--runs") ?? "").split(",").filter(Boolean);
const BLIND = Math.max(24, Number(arg("--blind") ?? 24));
const write = process.argv.includes("--write");
if (!/^[A-Z]{2}$/.test(country) || !runs.length) {
  console.error("használat: --country <CC> --runs <gyűjtő-mappa>[,…] [--blind 24] [--cache <mappa>] [--write]"); // i18n-exempt: operator log
  process.exit(2);
}
if (["HU", "HR", "SI"].includes(country)) {
  console.error(`${country}: a 12-06 szonda országa — nem kalibrálható újra ezzel az eszközzel`); // i18n-exempt: operator log
  process.exit(2);
}
const cacheDir = arg("--cache") ?? path.join(runs[0]!, "..", `kalibracio-${country.toLowerCase()}`);
mkdirSync(cacheDir, { recursive: true });
const UA = "CitovisoStockBuilder/1.0 (https://citoviso.com; landscape library calibration)";

// ① the sample
interface Item { title: string; thumb: string; unit: string; lat: number; lon: number; toned: boolean; settlement?: string | null }
const items = new Map<string, Item>();
for (const dir of runs) {
  const f = path.join(dir, "candidates.json");
  if (!existsSync(f)) continue;
  const j = JSON.parse(readFileSync(f, "utf8")) as { unit: string; country: string; cands: { title: string; thumb?: string; lat: number; lon: number; why?: string; settlement?: string | null }[] };
  if (String(j.country).toUpperCase() !== country) continue;
  for (const c of j.cands) {
    if (!c.thumb || !c.why || !/kiválóság-kalibráció/.test(c.why) || items.has(c.title)) continue;
    items.set(c.title, { title: c.title, thumb: c.thumb, unit: j.unit, lat: c.lat, lon: c.lon, toned: /tónusjavítva/.test(c.why), settlement: c.settlement ?? null });
  }
}
const hashOf = (s: string): string => createHash("sha1").update(s).digest("hex");
const sample = [...items.values()].sort((a, b) => hashOf(a.title).localeCompare(hashOf(b.title)));
console.log(`${country}: ${sample.length} kalibrációs jelölt ${runs.length} gyűjtésből`); // i18n-exempt: operator log

async function download(url: string): Promise<Buffer | null> {
  for (let n = 0; n < 5; n++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60_000) });
      if (res.status === 429) {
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

// ② the label (cached per title: a re-run never asks the judge twice)
const labelFile = path.join(cacheDir, "labels.json");
const labels: Record<string, { verdict: string; reason: string }> = existsSync(labelFile) ? JSON.parse(readFileSync(labelFile, "utf8")) : {};
const { judgeTownCandidates } = await import("../src/media/townJudge.js");
const { heroCrops, heroFocus } = await import("../src/media/heroCrop.js");
interface Row { item: Item; label: "jó" | "gyenge" | "rossz"; emb: Float32Array }
const rows: Row[] = [];
for (const it of sample) {
  const file = path.join(cacheDir, `${hashOf(it.title).slice(0, 16)}.jpg`);
  let raw: Buffer | null = existsSync(file) ? readFileSync(file) : null;
  if (!raw) {
    const got = await download(it.thumb);
    if (!got) continue;
    raw = it.toned ? await toneFix(got) : got;
    writeFileSync(file, raw);
    await new Promise((r) => setTimeout(r, 1500));
  }
  const buf = await sharp(raw).rotate().resize(1280, 853, { fit: "cover", position: sharp.strategy.attention }).jpeg({ quality: 85 }).toBuffer();
  if (!labels[it.title]) {
    const def = (LANDSCAPE_UNITS[country] ?? []).find((u) => u.key === it.unit);
    const f = await heroFocus(raw, "region").catch(() => null);
    const crops = f ? await heroCrops(raw, f.fx, f.fy).catch(() => null) : null;
    const style = def?.kind === "coast" ? "mediterranean" : def?.kind === "mountain" ? "alpine" : "rural";
    const r = await judgeTownCandidates(String(it.settlement ?? def?.name ?? it.unit), country, `A régió: ${def?.name ?? it.unit}.`, [{ id: "k1", buf: raw, title: it.title, ...(crops ? { crops } : {}) }], style as never, { landscape: true });
    const v = r.items[0];
    if (!v) {
      console.log(`… ${it.title}: a bíró nem ítélt (${r.error ?? "?"}) — kimarad`); // i18n-exempt: operator log
      continue;
    }
    labels[it.title] = { verdict: v.verdict, reason: v.reason.slice(0, 200) };
    writeFileSync(labelFile, JSON.stringify(labels, null, 1));
    console.log(`⚖ ${v.verdict.padEnd(6)} ${it.unit} · ${it.title}`); // i18n-exempt: operator log
  }
  const emb = await clipImageEmbedding(buf);
  if (!emb) {
    console.error("a CLIP-modell hiányzik"); // i18n-exempt: operator log
    process.exit(2);
  }
  const verdict = labels[it.title]!.verdict;
  rows.push({ item: it, label: verdict === "jó" ? "jó" : verdict === "rossz" ? "rossz" : "gyenge", emb });
}
const count = (rs: Row[]): string => `${rs.filter((r) => r.label === "jó").length} jó · ${rs.filter((r) => r.label === "gyenge").length} gyenge · ${rs.filter((r) => r.label === "rossz").length} rossz`;
console.log(`megítélve: ${rows.length} (${count(rows)})`); // i18n-exempt: operator log

// ③ the split — the blind part first, by the same fixed order
const blind = rows.slice(0, BLIND);
const train = rows.slice(BLIND);
const fail = (why: string, noSeparation = false): never => {
  console.log(`⛔ ${country}: nincs szonda — ${why}`); // i18n-exempt: operator log
  writeFileSync(path.join(cacheDir, "report.json"), JSON.stringify({ country, ok: false, why, blind: count(blind), train: count(train) }, null, 1));
  // ⑥ the probe does not separate on an adequate sample → the country is judged by the library judge alone
  if (noSeparation && write) {
    mkdirSync(PROBE_DIR, { recursive: true });
    const f = path.join(PROBE_DIR, `${country.toLowerCase()}.json`);
    const day = new Date().toISOString().slice(0, 10);
    writeFileSync(f, JSON.stringify({ country, judgeOnly: true, blind: `${day}: ${why}`, trainedOn: `${day}: ${rows.length} ${country} candidates labelled by the library judge (${count(rows)}) — the CLIP probe does not separate, the judge decides every picture` }) + "\n");
    console.log(`✓ ${country}: ${f} (csak bíró)`); // i18n-exempt: operator log
    process.exit(0);
  }
  process.exit(3);
};
if (blind.length < BLIND) fail(`kevés megítélt kép a vak részhez (${blind.length} < ${BLIND})`);
if (train.filter((r) => r.label === "jó").length < 4 || train.filter((r) => r.label !== "jó").length < 4) fail(`a tanító rész kevés (${count(train)}) — több gyűjtés kell (--max nagyobb, több tájegység)`);

// ④ the fit
const norm = (e: Float32Array): number[] => {
  let n = 0;
  for (const v of e) n += v * v;
  n = Math.sqrt(n) || 1;
  return Array.from(e, (v) => v / n);
};
function fit(rs: Row[]): { bias: number; weights: number[] } {
  const X = rs.map((r) => norm(r.emb));
  const y = rs.map((r) => (r.label === "jó" ? 1 : 0));
  const d = X[0]!.length;
  const w = new Array<number>(d).fill(0);
  let b = 0;
  const lr = 2;
  const l2 = 1e-3;
  for (let step = 0; step < 400; step++) {
    const gw = new Array<number>(d).fill(0);
    let gb = 0;
    for (let i = 0; i < X.length; i++) {
      let z = b;
      for (let k = 0; k < d; k++) z += w[k]! * X[i]![k]!;
      const err = 1 / (1 + Math.exp(-z)) - y[i]!;
      gb += err;
      for (let k = 0; k < d; k++) gw[k]! += err * X[i]![k]!;
    }
    b -= (lr * gb) / X.length;
    for (let k = 0; k < d; k++) w[k] = w[k]! - lr * (gw[k]! / X.length + l2 * w[k]!);
  }
  return { bias: b, weights: w };
}
const scoreWith = (p: { bias: number; weights: number[] }, r: Row): number => excellenceOfEmbedding(r.emb, { threshold: 0, ...p });
// out-of-fold scores (5 folds) → the threshold
const oof = new Map<Row, number>();
for (let k = 0; k < 5; k++) {
  const test = train.filter((_, i) => i % 5 === k);
  const p = fit(train.filter((_, i) => i % 5 !== k));
  for (const r of test) oof.set(r, scoreWith(p, r));
}
const negMax = Math.max(...train.filter((r) => r.label !== "jó").map((r) => oof.get(r)!));
const threshold = Number((negMax + 1e-4).toFixed(4));
const posAbove = train.filter((r) => r.label === "jó" && oof.get(r)! >= threshold).length;
if (!posAbove) fail(`a tanító részen egy „jó” sem kerül a küszöb fölé (${threshold}) — a szonda nem választ el`, true);
const probe = fit(train);

// ⑤ the blind check
const scored = blind.map((r) => ({ r, s: scoreWith(probe, r) }));
const above = scored.filter((x) => x.s >= threshold).map((x) => x.r);
const auc = (() => {
  const pos = scored.filter((x) => x.r.label === "jó");
  const neg = scored.filter((x) => x.r.label !== "jó");
  if (!pos.length || !neg.length) return NaN;
  let w = 0;
  for (const p of pos) for (const n of neg) w += p.s > n.s ? 1 : p.s === n.s ? 0.5 : 0;
  return w / (pos.length * neg.length);
})();
const blindLine = `${new Date().toISOString().slice(0, 10)}: ${blind.length} nem látott ${country}-jelölt (${new Set(blind.map((r) => r.item.unit)).size} tájegység; ${count(blind)}) — a küszöb fölött ${above.length}: ${count(above)}; AUC ${Number.isFinite(auc) ? auc.toFixed(2) : "–"}`;
console.log(`vak: ${blindLine}`); // i18n-exempt: operator log
if (!above.some((r) => r.label === "jó")) fail(`a vak részen egy „jó” sem kerül a küszöb fölé — ${blindLine}`, true);
if (above.some((r) => r.label !== "jó")) fail(`a vak részen gyenge / rossz kerülne a küszöb fölé — ${blindLine}`, true);

const out: ExcellenceProbe & Record<string, unknown> = {
  model: "clip-vit-b32-vision-q8 (models/clip-vit-b32-vision-q8.onnx), L2-normalised image embedding",
  kind: `logistic probe: excellent library opener vs weak / bad — ${country}`,
  country,
  trainedOn: `${new Date().toISOString().slice(0, 10)}: ${train.length} ${country} candidates labelled by the library judge (${count(train)}); L2 1e-3, 400 steps; threshold = lowest score above every non-„jó” out-of-fold score (5 folds)`,
  threshold,
  blind: blindLine,
  bias: Number(probe.bias.toFixed(6)),
  weights: probe.weights.map((v) => Number(v.toFixed(6))),
};
writeFileSync(path.join(cacheDir, "report.json"), JSON.stringify({ country, ok: true, threshold, trainedOn: out.trainedOn, blind: blindLine }, null, 1));
if (!write) {
  console.log(`✓ ${country}: a szonda kész lenne (küszöb ${threshold}) — írás: --write`); // i18n-exempt: operator log
  process.exit(0);
}
mkdirSync(PROBE_DIR, { recursive: true });
writeFileSync(path.join(PROBE_DIR, `${country.toLowerCase()}.json`), JSON.stringify(out) + "\n");
console.log(`✓ ${country}: ${path.join(PROBE_DIR, `${country.toLowerCase()}.json`)} (küszöb ${threshold})`); // i18n-exempt: operator log
