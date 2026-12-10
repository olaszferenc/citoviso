// NO CAMPAIGN BANNER / BILLBOARD ON A PAGE (quality coordinator 12-06, Illaberek Panzió / Eger: a „FIDESZ-KDNP” banner
// across the street in a stored town picture). Proves, without DB or network:
//   ① the rule (signage.ts) is pure and sane: both label kinds present, no embedding → no claim;
//   ② with the local model (when present): the Eger campaign banner and the Miskolc billboard are refused by the town
//      rule (judgeTownPicture — the picker and the render gate), the library's opening landscapes are not;
//   ③ the wiring: the town rule refuses on the signage mass first, the set gives a marked picture to no page, the chain
//      looks at every stored picture once (markSignagePictures, in the dispatcher) and the plans that show a marked
//      picture lose it (inputs.deadPhotos → the refresh drops the town picture); the owner's Mehet is carried to the new file
//      and, past the machine gate, the offer goes on to the send queue; a sent plan is refreshed on its own link.
//
//   npx tsx scripts/signage-check.mts
// gate-runner: land-blocking
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { clipImageEmbedding, photoKindAvailable } from "../src/media/photoKind.js";
import { SIGNAGE_MAX, signageMass, signageWhy } from "../src/media/signage.js";
import { judgeTownPicture } from "../src/media/townPick.js";
import LABELS from "../src/media/signageLabels.json" with { type: "json" };

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

console.log("① a szabály");
const kinds = new Set((LABELS as unknown as { labels: { kind: string }[] }).labels.map((l) => l.kind));
check("a címkefájlban molinó- és kontraszt-címke is van", kinds.has("banner") && kinds.has("ok"));
check("lenyomat nélkül nincs ítélet", signageWhy(null) === null);
check("a küszöb értelmes (0,3–0,9)", SIGNAGE_MAX >= 0.3 && SIGNAGE_MAX <= 0.9);

console.log("② a helyi modellel");
if (!photoKindAvailable()) console.log("  – nincs helyi CLIP-modell: kihagyva");
else {
  const dir = "scripts/fixtures/signage";
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".jpg"))) {
    const v = await judgeTownPicture(readFileSync(path.join(dir, f)));
    check(`${f}: a településkép-szabály elutasítja molinó miatt`, !!v && !v.ok && /molinó/.test(v.reason ?? ""), v?.reason);
  }
  const land = "public/assets/stock/landscape-coast";
  const files = readdirSync(land).filter((x) => x.endsWith(".jpg")).sort().slice(0, 12);
  let worst = 0;
  for (const f of files) {
    const e = await clipImageEmbedding(readFileSync(path.join(land, f)));
    if (e) worst = Math.max(worst, signageMass(e));
  }
  check(`a tár ${files.length} tengerparti tájképe nem molinós (max ${worst.toFixed(2)})`, worst < SIGNAGE_MAX);
}

console.log("③ a bekötés");
const tp = readFileSync("src/media/townPick.ts", "utf8");
const tc = readFileSync("src/media/townCurated.ts", "utf8");
const mr = readFileSync("src/generator/mockRefresh.ts", "utf8");
const od = readFileSync("scripts/outreach-dispatch.mts", "utf8");
check("a településkép-szabály a molinó-tömeggel kezd", /if \(\(s\.sign \?\? 0\) >= \(proven \? SIGNAGE_MAX \+ PROVEN_SIGN_EXTRA : SIGNAGE_MAX\)\) return/.test(tp) && /sign: \+signageMass\(emb\)/.test(tp));
check("a megjelölt kép a készletből egyik oldalra sem kerül (hős és galéria)", (tc.match(/\.sign\b/g) ?? []).length >= 2);
check("a lánc egyszer minden tárolt képet megnéz, a diszpécser hívja", /export async function markSignagePictures/.test(mr) && /await markSignagePictures\(/.test(od));
check("a molinós képet mutató terv deadPhotos-ba kapja, a frissítés kiveszi", /'deadPhotos', \(select coalesce/.test(mr) && /if \(deadSet\.has\(u\)\) deadTown\.add\(u\)/.test(mr));

check("a tulaj Mehet-je a molinó-cserén átöröklődik, és a kapun átmenve a küldési sorba megy", /inputs\.signageSwap === true \? \"molinó/.test(mr) && /swapWhy && approved \?/.test(mr) && /'signageSwap', true/.test(mr) && /molinó-csere után a kapun átment/.test(mr));
check("a kiküldött terv ugyanazon a linken frissül (a kiküldött-terv frissítő újra esedékesnek veszi)", /'sentRefresh', coalesce\(inputs->'sentRefresh'/.test(mr));

if (failures) {
  console.log(`\nsignage-check: ${failures} hiba`);
  process.exit(1);
}
console.log("\nsignage-check: rendben");
