// The standing-rule router of the owner's „Hibás” marks (src/outreach/fixMark.ts standingRuleOf): which marks the chain
// re-queues by itself, and that every rule text it writes names a live ADR (ruleTextWhyNot). Pure, no DB.
import { GENERAL_REPLAN_RULE, HERO_STANDING_RULE, STANDING_RULES, generalReplanFits, ruleTextWhyNot, standingRuleOf, type FixMarkCategory } from "../src/outreach/fixMark.js";

let fails = 0;
const ok = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`); // i18n-exempt: check output
  if (!cond) fails++;
};
const cat = (k: FixMarkCategory["k"], reasons: string[] | undefined, tags: string[] = [], note = "", items: string[] = []): FixMarkCategory =>
  ({ k, tags, ...(reasons ? { reasons } : {}), note, items }) as FixMarkCategory;

for (const [code, t] of Object.entries(STANDING_RULES)) ok(`${code}: élő ADR-t nevez`, ruleTextWhyNot(t) === null);
ok("alap hős-szabály: élő ADR", ruleTextWhyNot(HERO_STANDING_RULE) === null);

const motion = standingRuleOf([cat("hero", ["hero.motion"])]);
ok("hero.motion → tiltás + mozgás-mérce", !!motion && motion.includes("ADR-0561") && motion.includes("ADR-0472"));
const crop = standingRuleOf([cat("hero", ["hero.crop"])]);
ok("csak kivágás → nem tilt, kivágás-szabály", !!crop && !crop.includes("ADR-0561") && crop.includes("ADR-0542"));
ok("régi kivágás-címke → kivágás-szabály", standingRuleOf([cat("hero", undefined, ["rossz kivágás"])])?.includes("ADR-0542") === true);
ok("régi hős-jelölés ok nélkül → tiltás", standingRuleOf([cat("hero", undefined, [], "Csak egy szürke kép a hero")]) === HERO_STANDING_RULE);
ok("hős csak megjegyzéssel → tiltás", standingRuleOf([cat("hero", [], [], "nem illik")]) === HERO_STANDING_RULE);
ok("hős + többi kép → kézi", standingRuleOf([cat("hero", ["hero.appeal"]), cat("photos", ["photos.ugly"])]) === null);
ok("szöveg → kézi", standingRuleOf([cat("text", ["text.overclaim"])]) === null);
ok("kontakt → kézi", standingRuleOf([cat("contact", ["contact.portal"])]) === null);
ok("egyéb → kézi", standingRuleOf([cat("other", [], [], "valami")]) === null);
ok("rooms.empty → helyiség-szabály", standingRuleOf([cat("rooms", ["rooms.empty"])])?.includes("ADR-0553") === true);
ok("rooms.data → kézi", standingRuleOf([cat("rooms", ["rooms.data"])]) === null);
ok("régi Megjelenés: üres szakasz → helyiség-szabály", standingRuleOf([cat("look", undefined, ["üres vagy félkész szakasz"])])?.includes("ADR-0553") === true);
ok("régi Megjelenés egyedül → kézi", standingRuleOf([cat("look", undefined, ["csúnya / régimódi"])]) === null);
ok("régi Megjelenés hős mellett → hős-szabály", standingRuleOf([cat("hero", undefined, ["homályos, sötét"]), cat("look", undefined, ["csúnya / régimódi"])])?.includes("ADR-0548") === true);
ok("üres jelölés → kézi", standingRuleOf([]) === null);
const multi = standingRuleOf([cat("hero", ["hero.appeal", "hero.region"])]) ?? "";
ok("több ok → minden szabály egyszer", multi.split("ADR-0561").length === 2 && multi.includes("ADR-0548") && multi.includes("ADR-0558"));

// 12-09: a mark no standing rule covers is re-planned in general after a day — except the addressee (a new plan does not answer it)
ok("általános újratervezés: szöveg / régi Megjelenés / többi kép / egyéb igen", [[cat("text", ["text.overclaim"])], [cat("look", undefined, ["csúnya / régimódi"])], [cat("hero", ["hero.appeal"]), cat("photos", ["photos.ugly"])], [cat("other", [], [], "valami")]].every((c) => generalReplanFits(c)));
ok("általános újratervezés: címzett-rész nem, üres jelölés nem", !generalReplanFits([cat("hero", ["hero.appeal"]), cat("contact", ["contact.portal"])]) && !generalReplanFits([]));
// the land numbers the ADR (ADR-0597 before it): from then the text must name a live one
ok("általános újratervezés szövege élő ADR-t nevez (land előtt: helyőrző)", GENERAL_REPLAN_RULE.includes("ADR-0597") || ruleTextWhyNot(GENERAL_REPLAN_RULE) === null);

console.log(fails ? `\n${fails} hiba` : "\nminden zöld"); // i18n-exempt: check output
process.exit(fails ? 1 : 0);
