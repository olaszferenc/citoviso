#!/usr/bin/env npx tsx
/**
 * Fetch the scene-text models (foreign-sign rule, quality coordinator 12-07 — src/media/sceneText.ts): PaddleOCR PP-OCRv4
 * text detector (4.7 MB) + PP-OCRv3 English recogniser (9 MB) as ONNX, and the recogniser's character list.
 *
 *   npx tsx scripts/scene-text-model-fetch.mts
 *
 * Not in git (models/ is ignored): downloaded once beside the CLIP model and checked against the pinned sha256, so every
 * machine reads with the exact models the rule was measured on (12-07). Idempotent. Licence: PaddleOCR models Apache-2.0
 * (the ONNX conversions: huggingface.co/SWHL/RapidOCR, Apache-2.0). Without them the rule reads nothing and claims nothing.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../src/config.js";
import { SCENE_TEXT_FILES } from "../src/media/sceneText.js";

export const SCENE_TEXT_MODELS = [
  { file: SCENE_TEXT_FILES.det, url: "https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv4/ch_PP-OCRv4_det_infer.onnx", sha256: "d2a7720d45a54257208b1e13e36a8479894cb74155a5efe29462512d42f49da9" },
  { file: SCENE_TEXT_FILES.rec, url: "https://huggingface.co/SWHL/RapidOCR/resolve/main/PP-OCRv3/en_PP-OCRv3_rec_infer.onnx", sha256: "ef7abd8bd3629ae57ea2c28b425c1bd258a871b93fd2fe7c433946ade9b5d9ea" },
  { file: SCENE_TEXT_FILES.dict, url: "https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/release/2.7/ppocr/utils/en_dict.txt", sha256: "5662df9d2d03f0e8ca0d3b0649d6acbab904b6a14b3d3521463c71c37c668ce3" },
] as const;

const dir = path.resolve(process.cwd(), path.dirname(config.photoKindModelPath));
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
let failed = 0;
for (const m of SCENE_TEXT_MODELS) {
  const target = path.join(dir, m.file);
  const have = await readFile(target).catch(() => null);
  if (have && sha(have) === m.sha256) {
    console.log(`✅ megvan: ${target}`);
    continue;
  }
  console.log(`⬇️  letöltés → ${target}`);
  const res = await fetch(m.url);
  if (!res.ok) {
    console.error(`⛔ letöltés sikertelen: HTTP ${res.status} (${m.url})`);
    failed++;
    continue;
  }
  const body = Buffer.from(await res.arrayBuffer());
  if (sha(body) !== m.sha256) {
    console.error(`⛔ az ellenőrzőösszeg nem egyezik (${sha(body)}) — nem mentem el: ${m.file}`);
    failed++;
    continue;
  }
  await mkdir(dir, { recursive: true });
  await writeFile(`${target}.part`, body);
  await rename(`${target}.part`, target);
  console.log(`✅ kész: ${m.file} (${(body.length / 1048576).toFixed(1)} MB)`);
}
process.exit(failed ? 1 : 0);
