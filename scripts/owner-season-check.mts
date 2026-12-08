// ACCEPTANCE — the lead's own opening season from its reply (owner 2026-12-08, Leander Vendégház: „A vendégház
// csak 2027. április 01-től 2027. október 31-ig van nyitva” → the plan shows it). Pure: no DB, no network.
//
//   ① the season read in several languages (month name + day, either order; ordinal points do not split);
//   ② a closing period, a price/booking season, a renovation notice and two different seasons read as nothing;
//   ③ the plan data: the season replaces the hours SAMPLE as a real fact; the page names the months.
//
//   npx tsx scripts/owner-season-check.mts
import { ownerSeasonOf } from "../src/replies/ownerSeason.js";
import { withOwnerPlan } from "../src/generator/ownerPlan.js";
import type { SiteData } from "../src/engine/recipe.js";

let fails = 0;
const ok = (c: boolean, label: string, got?: unknown) => {
  console.log(`${c ? "✓" : "✗ FAIL"}  ${label}${c ? "" : `  → ${JSON.stringify(got)}`}`);
  if (!c) fails++;
};
const season = (t: string) => {
  const s = ownerSeasonOf(t);
  return s ? `${s.from}…${s.until}` : null;
};

// ①
ok(season("Tisztelt Citoviso csapata!\n\nA vendégház csak 2027.április 01-től 2027.október 31-ig van nyitva.\nA honlapjuk nagyon jó.") === "04-01…10-31", "① hu: „2027.április 01-től 2027.október 31-ig van nyitva”", season("A vendégház csak 2027.április 01-től 2027.október 31-ig van nyitva."));
ok(season("We are open from 1 May to 30 September.") === "05-01…09-30", "① en: „open from 1 May to 30 September”");
ok(season("Otvoreni smo od 1. svibnja do 15. listopada.") === "05-01…10-15", "① hr: „od 1. svibnja do 15. listopada”");
ok(season("Wir haben vom 15. März bis 31. Oktober geöffnet.") === "03-15…10-31", "① de: ordinal points do not split the sentence");
ok(season("Nyitvatartásunk: május 1. – szeptember 30.") === "05-01…09-30", "① hu: „Nyitvatartásunk: május 1. – szeptember 30.”", season("Nyitvatartásunk: május 1. – szeptember 30."));
// ②
ok(season("Zárva vagyunk november 1-től március 31-ig.") === null, "② a closing period is not a season");
ok(season("Májusban 3 apartman szabad, június 10-től augusztus 20-ig foglalt.") === null, "② a booked period is not a season");
ok(season("Hotel Lipa and its restaurant are expected to remain closed for 1–2 months from September 1, 2026 due to renovation works.") === null, "② a renovation notice is not a season");
ok(season("Nyitva április 1-től október 31-ig. Később nyitva május 1-től szeptember 30-ig.") === null, "② two different seasons → nothing");
// ③
const sd = { name: "Próba", lang: "hu", hours: undefined } as unknown as SiteData;
const next = withOwnerPlan(sd, { units: null, photos: [], season: { from: "04-01", until: "10-31" } });
ok(next.hours?.openFrom === "04-01" && next.hours?.openUntil === "10-31", "③ the plan data carries the season in the hours module", next.hours);
ok(withOwnerPlan(sd, { units: null, photos: [] }).hours === undefined, "③ no season → the hours module untouched (its sample stays)");

console.log(fails ? `✗ owner-season-check: ${fails} hiba` : "✓ owner-season-check: zöld");
process.exit(fails ? 1 : 0);
