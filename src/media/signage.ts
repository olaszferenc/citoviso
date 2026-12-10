// SIGNAGE OVER A PICTURE — a political / election / advertising banner, a billboard, placards, big lettering
// (quality coordinator 12-06, Illaberek Panzió, Eger: the band picture „Ha Egerbe utazik…” — a Wikimedia street photo of
// Jókai utca — carried a „Habis László · FIDESZ-KDNP” campaign banner across the street. A reputation risk: no page of
// ours ever shows a party's or anyone's advertising).
//
// HOW: the production CLIP model (photoKind.clipImageEmbedding, local ONNX, $0) scored against signageLabels.json —
// banner / billboard / placard labels against the town and landscape scenes a picture should be. The banner mass
// (softmax at logit scale 100) decides. Tesseract was tried first (12-06): the eng fast model reads NOTHING of the Eger
// banner, not even cropped to the banner alone, so OCR cannot carry this rule.
//
// WHERE (one predicate, every slot that shows a picture not taken by the lodging):
//   · the town picker and the render gate's town rule (townPick.townVerdict → judgeTownPicture),
//   · the stored town sets: the chain's look (mockRefresh.markSignagePictures) marks a stored picture (TownPick.sign),
//     the set gives it to no page (townCurated.townHeroesOnly), the plans that show it are re-rendered,
//   · the library landscapes (stock-hero-regions libraryFlawWhy).
import LABELS from "./signageLabels.json" with { type: "json" };

interface Label {
  readonly kind: string;
  readonly label: string;
  readonly embed: readonly number[];
}
const L = (LABELS as unknown as { labels: Label[] }).labels;

/**
 * The banner mass from which a picture shows signage. Measured 12-06 on the 3 053 stored town and library pictures
 * (prod, read-only) + the Eger banner (0.89): see SIGNAGE_MEASURE.
 */
export const SIGNAGE_MAX = 0.5;
/** The measurement behind SIGNAGE_MAX (for the operator and the check). */
export const SIGNAGE_MEASURE = "12-06: Eger FIDESZ-KDNP molinó 0,89";

/** The banner mass of a CLIP image embedding (0–1). Pure. */
export function signageMass(emb: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < emb.length; i++) n += emb[i]! * emb[i]!;
  n = Math.sqrt(n) || 1;
  const sim = L.map((l) => {
    let s = 0;
    for (let i = 0; i < l.embed.length; i++) s += l.embed[i]! * (emb[i] ?? 0);
    return (100 * s) / n;
  });
  const mx = Math.max(...sim);
  const ex = sim.map((s) => Math.exp(s - mx));
  const sum = ex.reduce((a, b) => a + b, 0);
  return L.reduce((a, l, i) => a + (l.kind === "banner" ? ex[i]! / sum : 0), 0);
}

/** The operator-facing reason, or null when the picture shows no signage. Pure. */
export function signageWhy(emb: ArrayLike<number> | null | undefined, max = SIGNAGE_MAX): string | null {
  if (!emb) return null;
  const m = signageMass(emb);
  return m >= max ? `molinó / reklám / nagy felirat a képen (${m.toFixed(2)})` : null;
}
