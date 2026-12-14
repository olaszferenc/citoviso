// THE EXCELLENCE PROBE PER COUNTRY — measured (12-13, coordinator: „a HU/HR szonda és küszöb nem változhat, ezt mérd is”).
//   ① HU, HR (and the library's SI-x landscapes, and a picture with no country) get the 12-06 probe — the very object of
//      src/media/libraryExcellenceProbe.json, threshold / bias / weights unchanged;
//   ② every HU / HR / SI / country-less landscape of the library gets the SAME verdict with its country as without
//      (notExcellentWhy(buf, cc) === notExcellentWhy(buf)) — the library's marks do not move;
//   ③ a country with no calibration file has NO probe: its picture waits („nincs XX kiválóság-kalibráció”), it is never judged
//      by another country's probe;
//   ④ every calibration file present (src/media/excellenceProbes/<cc>.json) is a complete probe of its own country, with its
//      blind line (scripts/excellence-calibrate.mts writes one only after a blind check with no gyenge / rossz above it).
//
//   npx tsx scripts/excellence-probe-country-check.mts [--quick]   (--quick: ② on 40 landscapes instead of all)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import LEGACY from "../src/media/libraryExcellenceProbe.json" with { type: "json" };
import { photoKindAvailable } from "../src/media/photoKind.js";
import { EXCELLENCE_PROBE, excellenceJudgeOnly, excellenceProbeFor, notExcellentWhy, PROBE_DIR } from "./stock-hero-regions.mjs";

let bad = 0;
const check = (name: string, ok: boolean, detail = ""): void => {
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${ok || !detail ? "" : ` — ${detail}`}`);
  if (!ok) bad++;
};

// ①
const legacy = LEGACY as { threshold: number; bias: number; weights: number[] };
for (const cc of ["HU", "HR", "SI", "hu", "", null, undefined]) check(`①  ${JSON.stringify(cc)} → a 12-06 szonda`, excellenceProbeFor(cc) === EXCELLENCE_PROBE);
check("①  a 12-06 szonda küszöbe, eltolása, súlyai változatlanok", EXCELLENCE_PROBE.threshold === legacy.threshold && EXCELLENCE_PROBE.bias === legacy.bias && JSON.stringify(EXCELLENCE_PROBE.weights) === JSON.stringify(legacy.weights) && legacy.threshold === 0.3823);

// ③
const why = await notExcellentWhy(Buffer.alloc(0), "XX");
check("③  kalibrálatlan ország: nincs szonda, a kép vár", excellenceProbeFor("XX") === null && /^nincs XX kiválóság-kalibráció/.test(String(why)), String(why));

// ④
for (const f of existsSync(PROBE_DIR) ? readdirSync(PROBE_DIR).filter((x) => x.endsWith(".json")) : []) {
  const cc = f.slice(0, -5).toUpperCase();
  const p = JSON.parse(readFileSync(path.join(PROBE_DIR, f), "utf8")) as { country?: string; threshold?: number; bias?: number; weights?: number[]; blind?: string; trainedOn?: string; judgeOnly?: boolean };
  if (p.judgeOnly) {
    // ⑥ judge-only: the calibration's measured line, no probe, the probe step lets the picture on to the judge
    check(`④  ${f}: ${cc} csak bíró, mért sorral`, p.country === cc && !!p.blind && !!p.trainedOn && excellenceProbeFor(cc) === null && excellenceJudgeOnly(cc) && (await notExcellentWhy(Buffer.alloc(0), cc)) === null);
  } else check(`④  ${f}: teljes ${cc}-szonda, vak sorral`, p.country === cc && Number.isFinite(p.threshold) && Number.isFinite(p.bias) && p.weights?.length === legacy.weights.length && !!p.blind && excellenceProbeFor(cc)?.threshold === p.threshold);
  check(`④  ${f}: nem HU / HR / SI`, !["HU", "HR", "SI"].includes(cc));
}

// ②
if (!photoKindAvailable()) {
  console.log("  – ② kihagyva: nincs CLIP-modell"); // i18n-exempt: operator log
} else {
  const man = JSON.parse(readFileSync("public/assets/stock/manifest.json", "utf8")) as { images: { file: string; category: string; region?: string | null; country?: string | null }[] };
  // ② is about the 12-06 library's own countries (header): HU / HR / SI / country-less. A country with its own calibration —
  // or a judge-only one (GR, 12-14) — gets a different verdict with its country BY DESIGN; ③ / ④ cover those.
  const legacyCc = new Set(["", "HU", "HR", "SI"]);
  let land = man.images.filter((e) => e.category.startsWith("landscape-") && legacyCc.has(String(e.country ?? e.region ?? "").slice(0, 2).toUpperCase()));
  if (process.argv.includes("--quick")) land = land.filter((_, i) => i % Math.max(1, Math.floor(land.length / 40)) === 0);
  let same = 0;
  const diff: string[] = [];
  for (const e of land) {
    const cc = String(e.country ?? e.region ?? "").slice(0, 2);
    const buf = readFileSync(path.join("public/assets/stock", e.file));
    const a = await notExcellentWhy(buf);
    const b = await notExcellentWhy(buf, cc || null);
    if (a === b) same++;
    else diff.push(`${e.file}: ${a} ≠ ${b}`);
  }
  check(`②  a tár ${land.length} tájképe ugyanazt az ítéletet kapja országgal, mint anélkül`, diff.length === 0, diff.slice(0, 3).join(" | "));
}

console.log(bad ? `⛔ excellence-probe-country-check: ${bad} hiba` : "✅ excellence-probe-country-check: zöld"); // i18n-exempt: operator log
process.exit(bad ? 1 : 0);
