// Renders the generated tables of the production-line doctrine from src/pipeline/registry.ts.
//   npx tsx scripts/futoszalag-doc.mts build   — rewrites the block in ops/lanc/DOKTRINA.md
//   npx tsx scripts/futoszalag-doc.mts check   — exit 1 when the block is stale
import { readFileSync, writeFileSync } from "node:fs";
import { DOC_PATH, withTables } from "../src/pipeline/doc.js";

const mode = process.argv[2] ?? "check";
const md = readFileSync(DOC_PATH, "utf8");
const next = withTables(md);
if (mode === "build") {
  if (next !== md) writeFileSync(DOC_PATH, next);
  console.log(next === md ? "futoszalag-doc: friss" : `futoszalag-doc: ${DOC_PATH} frissítve`);
} else if (next !== md) {
  console.error(`futoszalag-doc: ${DOC_PATH} generált blokkja ELAVULT — npx tsx scripts/futoszalag-doc.mts build`);
  process.exit(1);
} else console.log("futoszalag-doc: friss");
