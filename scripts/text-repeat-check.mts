// AZ ÍRÓ ISMÉTLÉS-KIÚTJA — ŐR (12-04, ADR-0557 kísérő javítás).
//
// Élesen mérve 12-04: a lánc szövegírója (~/rc-briefs/uj-lanc/fo-terv/write.py) naponta 16–24 leadet adott fel
// „HIBA ismétlődő szöveg három kör után” hibával; az újratervezett ajánlatok közül 33 napokig várt fő tervre.
// A harmadik kör után a scripts/text-repeat.mts --resolve a feláldozható ismétlő sort (szemöldök, szekciócím, alcím,
// kiemelés, bevezető-mondat — a bevezető egyetlen mondata és a H1 soha) kiveszi; ami így sem oldható, visszamegy.
//
// Mit mér: ① a leggyakoribb élesi párok (bevezető ↔ szekciócím, H1 ↔ alcím, H1 ↔ bevezető 2. mondata) feloldódnak,
// a maradék szöveg ismétlésmentes; ② a H1 és a bevezető egyetlen mondata sosem tűnik el (ha csak ezek ismétlik
// egymást, a pár visszajön); ③ ismétlés nélkül semmi nem változik; ④ a CLI --resolve ugyanezt adja.
import { execFileSync } from "node:child_process";
import { repeatPairs, resolveRepeats } from "./text-repeat.mts";

let fail = 0;
const check = (name: string, ok: boolean, info?: unknown): void => {
  console.log(`${ok ? "✓" : "✗"}  ${name}${ok ? "" : ` — ${JSON.stringify(info)}`}`);
  if (!ok) fail++;
};

const H1 = "Csendes vendégház a Balaton partján";
{
  const f = { "hero.lead": H1, intro: "A kertben grillezni is lehet. Csendes vendégház a Balaton partján, közel a strandhoz.", "features.title": "Csendes vendégház a Balaton partján", tagline: "Pihenés a kertben" };
  const r = resolveRepeats(f, []);
  check("① bevezető 2. mondata ↔ H1 és szekciócím ↔ H1: feloldva, a H1 marad", r.repeats.length === 0 && r.fields["hero.lead"] === H1 && repeatPairs(r.fields, []).length === 0, r);
  check("① a bevezető első (nem ismétlő) mondata megmarad", String(r.fields.intro ?? "").startsWith("A kertben grillezni"), r.fields);
}
{
  const f = { "hero.lead": H1, tagline: "Csendes vendégház a Balaton partján, várjuk!", intro: "Tágas kert, grill." };
  const r = resolveRepeats(f, []);
  check("① H1 ↔ alcím: az alcím megy", r.repeats.length === 0 && !("tagline" in r.fields) && r.fields["hero.lead"] === H1, r);
}
{
  const f = { "hero.lead": H1, intro: "Csendes vendégház a Balaton partján." };
  const r = resolveRepeats(f, []);
  check("② a H1 és a bevezető egyetlen mondata nem tűnik el — a pár visszajön", r.repeats.length > 0 && r.fields.intro === f.intro && r.fields["hero.lead"] === H1, r);
}
{
  const f = { "hero.lead": H1, intro: "Tágas kert, grill, csend.", "features.title": "Ami nálunk vár" };
  const r = resolveRepeats(f, []);
  check("③ ismétlés nélkül nincs változás", r.dropped.length === 0 && JSON.stringify(r.fields) === JSON.stringify(f), r);
}
{
  const inp = JSON.stringify({ fields: { "hero.lead": H1, "features.title": H1 }, proper: [] });
  const out = JSON.parse(execFileSync("npx", ["tsx", "scripts/text-repeat.mts", "--resolve"], { input: inp, encoding: "utf8" })) as { fields: Record<string, unknown>; repeats: unknown[] };
  check("④ CLI --resolve: a szekciócím megy, nincs maradék", out.repeats.length === 0 && !("features.title" in out.fields), out);
}
process.exit(fail ? 1 : 0);
