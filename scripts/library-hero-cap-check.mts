// gate-runner: land-blocking — kiküldési minőség: a könyvtári nyitókép plafonja + a tulaj által elutasított tárkép (tulaj 2026-12-06)
// THE LIBRARY PICTURE'S CEILING + THE OWNER'S REFUSED LIBRARY PICTURES (owner 12-06, Vitamin K73, Boldogkőváralja: „ez már
// 10000000000000000000000 jön a kép, majdnem olyan szar mint a balaton, a régióra ezt a települést adja be állandóan”).
// Proves, without DB or network:
//   ① the ceiling (baseHeroCap.libraryHeroOverCap): one picture keeps at most 3 live leads, never two of one settlement; the
//      owner's live Mehet keeps its picture and counts; the order is queue → page → fresh, the earlier first;
//   ② the render (stock.baseHeroPool + SiteData.baseHeroBan): a banned picture never opens; with every picture of the unit
//      banned the lead has no base hero (it waits — no other unit's, no weaker one) and its stamp names the unit (baseHeroWait);
//   ③ the refusal (refusedHero.refusedLibraryFromMarks): a „Főkép” mark with a picture reason refuses the library picture the
//      plan opened on (ticked, or the plan's stamp when not re-rendered since) for every lead; a ticked own photo, a re-rendered
//      plan, a title-contrast-only mark refuse no library picture;
//   ④ the wiring: the renders take the ban, the stored plan drops it, the dispatcher marks the stored plans, the render gate
//      fails a plan on a refused library picture before the cache, the owner's panel shows the library hero; the waiting leads
//      get a new picture in order (coordinator 12-06), the hourly waiting count per unit is logged, an unused picture comes first.
//
//   npx tsx scripts/library-hero-cap-check.mts
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SiteData } from "../src/engine/recipe.js";
import { baseHeroPool, leadUnit, stockBaseHero, stockLibrary } from "../src/engine/stock.js";
import { refusedLibraryFromMarks } from "../src/outreach/refusedHero.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(path.resolve(here, rel), "utf8");

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

const { libraryHeroOverCap, baseHeroStamp, LIBRARY_HERO_LIVE_MAX } = await import("../src/generator/baseHeroCap.js");

console.log("① a plafon (libraryHeroOverCap)");
{
  const F = "landscape-upland/landscape-upland-cc512c7070e.jpg";
  const u = (leadId: string, town: string, tier: number, at: number, kept = false) => ({ planId: `p-${leadId}`, leadId, file: F, town, tier, kept, at });
  // the QA count of 12-06: ≥ 6 pages, 4 settlements
  const uses = [
    u("a", "erdohorvati", 1, 1),
    u("b", "boldogkovaralja", 1, 2),
    u("c", "boldogkovaralja", 1, 3),
    u("d", "satoraljaujhely", 1, 4),
    u("e", "satoraljaujhely", 1, 5),
    u("f", "telkibanya", 1, 6),
  ];
  const over = libraryHeroOverCap(uses, 3);
  check("legfeljebb 3 élő terv tartja a képet (a fixture plafonja 3; az élő plafon 12-08 óta 6)", uses.length - over.size === 3, [...over.keys()]);
  check("egy településen soha kétszer (Boldogkőváralja 2., Sátoraljaújhely 2. kiesik)", over.has("c") && over.has("e"), [...over.keys()]);
  check("a plafon fölötti (Telkibánya, 4. település) is kiesik", over.has("f"));
  check("az első három, különböző településen, tartja", !over.has("a") && !over.has("b") && !over.has("d"));
  check("az ok kimondja a települést / a plafont", /ugyanezen a településen/.test(over.get("c")!.why) && /már 3 élő terv/.test(over.get("f")!.why), [over.get("c"), over.get("f")]);
  // the queue before the page, the page before a fresh plan
  const ord = libraryHeroOverCap([u("x", "t1", 2, 1), u("y", "t2", 1, 9), u("z", "t3", 0, 9), u("w", "t4", 1, 10)], 3);
  check("sorrend: kiküldési sor → tulaj-lap → friss terv (a friss esik ki)", ord.has("x") && ord.size === 1, [...ord.keys()]);
  // the owner's live Mehet stands and counts
  const kept = libraryHeroOverCap([u("k1", "t1", 1, 9, true), u("k2", "t1", 1, 9, true), u("n1", "t2", 0, 1), u("n2", "t3", 0, 2), u("n3", "t4", 0, 3)], 3);
  check("a tulaj élő Mehet-je tartja a képét (akkor is, ha egy településen kettő), és beleszámít", !kept.has("k1") && !kept.has("k2") && kept.has("n2") && kept.has("n3") && !kept.has("n1"), [...kept.keys()]);
  // a lead's two plans count once
  const pair = libraryHeroOverCap([u("a", "t1", 1, 1), { ...u("a", "t1", 1, 2), planId: "p-a2" }, u("b", "t2", 1, 3), u("c", "t3", 1, 4)], 3);
  check("egy lead két terve egynek számít", pair.size === 0, [...pair.keys()]);
}

console.log("② a választó (baseHeroPool + baseHeroBan)");
{
  const lib = stockLibrary().filter((e) => e.category.startsWith("landscape-") && e.region && e.lat != null && !e.town && !e.heroBarren);
  check("a könyvtárban van helyhez kötött tájkép", lib.length > 0, lib.length);
  const e = lib[0];
  if (e) {
    const lead = (salt: string, extra: Partial<SiteData> = {}): SiteData =>
      ({ name: `Teszt ${salt}`, stockSeed: `seed-${salt}`, place: { city: "Tesztfalu", country: e.region!.slice(0, 2) }, geo: { lat: e.lat!, lon: e.lon! }, photos: [], ...extra }) as unknown as SiteData;
    const pool = baseHeroPool(lead("1"));
    check("a lead a saját tájegysége képét kapja", pool.length > 0 && pool.every((p) => p.region === leadUnit(lead("1")) || !leadUnit(lead("1"))), pool.map((p) => p.region));
    const first = pool[0]!.file;
    const banned = baseHeroPool(lead("1", { baseHeroBan: [first] }));
    check("a tiltott kép nem nyit, a tájegység következő képe jön", !banned.some((p) => p.file === first) && (pool.length < 2 || banned[0]?.file === pool[1]!.file), banned.map((p) => p.file).slice(0, 3));
    const all = pool.map((p) => p.file);
    const none = lead("1", { baseHeroBan: all });
    check("minden kép tiltva → nincs alap hős (a lead vár, más tájegység képe nem jön)", stockBaseHero(none, "x") === undefined && baseHeroPool(none).length === 0);
    check("…a tiltás nélküli kínálat megvan (ignoreBan) — a várakozás oka a plafon", baseHeroPool(none, undefined, { ignoreBan: true }).length === pool.length);
    const st = baseHeroStamp(none);
    check("a várakozó terv bélyege a tájegységet nevezi (kínálat-jelzés)", typeof st.baseHeroWait === "string" && st.baseHeroWait.length > 0 && !st.baseHeroFile, st);
    const okStamp = baseHeroStamp(lead("1"));
    check("a nyitó terv bélyege a képet nevezi, várakozás nélkül", okStamp.baseHeroFile === first && okStamp.baseHeroWait === undefined, okStamp);
  }
}

console.log("③ a tulaj elutasítása (refusedLibraryFromMarks)");
{
  const F = "landscape-upland/landscape-upland-cc512c7070e.jpg";
  const G = "landscape-balaton/landscape-balaton-c848732008d.jpg";
  const mark = (id: string, cats: unknown, at = "2026-12-06T13:40:00Z", seen = "both") => ({ categories: cats, artifact_id: `${id}-1`, alt_artifact_id: `${id}-2`, seen_in: seen, created_at: at });
  const plan = (id: string, file: string | null, gen = "2026-12-06T11:28:00Z", mtime: string | null = null) => ({ id, generated_at: gen, file, mtime });
  const hero = (reasons: string[], items: string[] = []) => [{ k: "hero", tags: reasons, reasons, items }];
  const plans = [plan("m1-1", F), plan("m1-2", F), plan("m2-1", G, "2026-12-01T00:00:00Z", String(Date.parse("2026-12-07T00:00:00Z") / 1000)), plan("m2-2", null), plan("m3-1", G), plan("m3-2", G), plan("m4-1", G), plan("m4-2", G)];
  const out = refusedLibraryFromMarks(
    [
      mark("m1", hero(["hero.region"])), // the Vitamin K73 mark: no picture ticked, the plan opened on F
      mark("m2", hero(["hero.appeal"])), // re-rendered after the mark: no claim on G
      mark("m3", hero(["hero.appeal"], ["https://hovamenjek.hu/upload/x/fullHd/heviz-5.jpg"])), // an own photo ticked
      mark("m4", hero(["hero.contrast"])), // the title's contrast — not the picture
    ],
    plans,
  );
  check("„nem ez a hely” jelölés a tárképes terven → a kép minden leadnél kiesik", out.has(F), [...out.keys()]);
  check("a jelölés után újrarenderelt terv képe nem esik ki (nem azt látta a tulaj)", !out.has(G) || false, [...out.keys()]);
  check("a bepipált saját fotó nem tárkép-tiltás; a cím-kontraszt sem", out.size === 1, [...out.keys()]);
  const ticked = refusedLibraryFromMarks([mark("m5", hero(["hero.dark"], [`/assets/stock/${G}`]))], []);
  check("a panelen bepipált tárkép (12-06 óta látszik) kiesik", ticked.has(G), [...ticked.keys()]);
  check("az ok kimondja, hogy minden leadnél", /minden leadnél/.test(out.get(F) ?? ""), out.get(F));
}

console.log("④ a bekötés");
{
  const gen = read("../src/generator/generateEngine.ts");
  const ref = read("../src/generator/mockRefresh.ts");
  const cap = read("../src/generator/baseHeroCap.ts");
  check("új terv és újrarenderelés is a tiltással renderel (withBaseHeroCap → baseHeroBan)", /withBaseHeroCap\(siteData, leadId\)/.test(gen) && /withBaseHeroCap\(siteData, String\(row\.lead_id\)\)/.test(ref) && /baseHeroBan: ban/.test(cap));
  check("a tárolt terv nem viszi a tiltólistát", /baseHeroBan: _b/.test(cap));
  check("a diszpécser minden körben jelöli a tárolt terveket (markLibraryHeroPlans → barrenHero → újrarenderelés)", /markLibraryHeroPlans\(\)/.test(read("./outreach-dispatch.mts")) && /barrenHero: why/.test(cap));
  check("a render-kapu a gyorsítótár előtt bukatja az elutasított tárképes tervet", /ownerRefusedLibraryHeroes/.test(read("../src/outreach/mockRenderGate.ts")));
  check("a tulaj panelje a tárképet is mutatja (a jelölés megnevezi)", /baseHeroFile'`\.as\("baseHero"\)/.test(read("../src/outreach/fixMark.ts")));
  check("a tulaj élő Mehet-je áll (ADR-0549): a söprés nem jelöli", /if \(u\.kept\)/.test(cap));
  check("a várakozók sorrendben kapják az új tárképet (küldhető forrás → sor → lap → friss, korábbi előbb; csak annyi, amennyi befér)", /order by 4 desc, 5, coalesce\(to_timestamp/.test(cap) && /after\.push\(/.test(cap) && /LIBRARY_WAKE_WHY/.test(cap));
  check("óránkénti várakozó-számláló tájegységenként (diszpécser → out/library-hero-wait.jsonl)", /logLibraryHeroWaitHourly\(\)/.test(read("./outreach-dispatch.mts")) && /55 \* 60_000/.test(cap));
  check("a szórás: a más élő terven nyitó kép a még nem használt mögé kerül", /libraryHeroUsed\(uses, leadId\)/.test(cap));
}

console.log("⑤ a településkép plafonja (koordinátor 12-06, QA-3: Komiža — 6 terv egy légifotón)");
{
  const { townHeroBan, markTownHeroPlans: _m, TOWN_HERO_LIVE_MAX } = await import("../src/generator/baseHeroCap.js");
  const { shareTownSet } = await import("../src/media/townPhotoSet.js");
  const A = "https://commons.wikimedia.org/wiki/File:Aerial_view_of_Komiza.jpg";
  const B = "https://commons.wikimedia.org/wiki/File:Komiza_harbour.jpg";
  const u = (leadId: string, file: string, tier: number, at: number, kept = false) => ({ planId: `p-${leadId}`, leadId, file, town: "komiza", tier, kept, at });
  const uses = [u("l1", A, 1, 1), u("l2", A, 1, 2), u("l3", A, 2, 3), u("l4", A, 2, 4), u("l5", A, 2, 5, true), u("l6", A, 2, 6)];
  const over = libraryHeroOverCap(uses, TOWN_HERO_LIVE_MAX, { oneLeadPerTown: false, label: "településkép-nyitókép" });
  check("a településkép plafonja 3 (a tárképé 12-08 óta 6)", TOWN_HERO_LIVE_MAX === 3 && LIBRARY_HERO_LIVE_MAX === 6);
  check("egy településen belül nem érvényes az „egy lead településenként” szabály: az első 3 marad (+ a Mehet)", !over.has("l1") && !over.has("l2") && !over.has("l5") && over.has("l3") && over.has("l4") && over.has("l6"), [...over.keys()]);
  check("a tulaj élő Mehet-je marad és beszámít", !over.has("l5"));
  const ban = townHeroBan(uses.slice(0, 3), "l9");
  check("3 másik élő terv után a kép tiltott, a saját terv nem számít", ban.has(A) && !townHeroBan(uses.slice(0, 3), "l1").has(A));
  const pick = (url: string, pageUrl: string) => ({ url, pageUrl, title: pageUrl, author: "x", license: "CC BY-SA 4.0", tier: "town", score: 0.9, bucket: "townscape" }) as never;
  const set = { country: "HR", cityKey: "komiza", city: "Komiža", version: 9, threshold: "t", tier: "town", style: "sea", heroes: [pick("https://u/a.jpg", A), pick("https://u/b.jpg", B)], gallery: [] } as never;
  check("a lead a település KÖVETKEZŐ kiváló képét kapja, ha az övé a plafonon", shareTownSet(set, 0, 6, new Set([A])).hero?.pageUrl === B);
  check("minden kép a plafonon → nincs településkép (tájegységi tárkép, különben vár)", shareTownSet(set, 1, 6, new Set([A, B])).hero === null);
  check("plafon nélkül a régi szórás (slot szerint)", shareTownSet(set, 1).hero?.pageUrl === B);
  check("a generátor olvasója a tiltással osztja (townHero → townHeroBan)", /townHeroBan\(uses, input\.leadId, TOWN_HERO_LIVE_MAX, await leadSendable\(input\.leadId\)\)/.test(read("../src/generator/townHero.ts")));
  check("a diszpécser a tárolt terveket is jelöli (markTownHeroPlans → barrenHero + townRepickDue)", /markTownHeroPlans\(\)/.test(read("./outreach-dispatch.mts")) && /barrenHero: why, townRepickDue: true/.test(read("../src/generator/baseHeroCap.ts")));
}

console.log("⑥ a küldhető forrású lead elöl (Production 2027-01-01: a .hu bemelegítő 0/20 — a sor 22 sora a forrás-padló alatt)");
{
  const { townHeroBan, libraryHeroBan, countsAgainst, lastLogAt, sendableWaitByUnit, logLibraryHeroWaitHourly: _l } = await import("../src/generator/baseHeroCap.js");
  const F = "landscape-upland/landscape-upland-cc512c7070e.jpg";
  const u = (leadId: string, town: string, tier: number, at: number, sendable: boolean, kept = false) => ({ planId: `p-${leadId}`, leadId, file: F, town, tier, kept, at, sendable });
  // three queued leads below the floor hold the picture; a sendable chain lead competes
  const over = libraryHeroOverCap([u("q1", "t1", 0, 1, false), u("q2", "t2", 0, 2, false), u("q3", "t3", 0, 3, false), u("s1", "t4", 1, 9, true)], 3);
  check("plafon: a küldhető (lánc) lead megelőzi a forrás-padló alatti (sorban álló) leadet", !over.has("s1") && over.has("q3") && over.size === 1, [...over.keys()]);
  const town = libraryHeroOverCap([u("q1", "t1", 0, 1, false), u("s1", "t1", 1, 9, true)], 3);
  check("egy település helye is a küldhetőé", !town.has("s1") && town.has("q1"), [...town.keys()]);
  const kept = libraryHeroOverCap([u("k1", "t1", 2, 9, false, true), u("s1", "t2", 1, 1, true), u("s2", "t3", 1, 2, true), u("s3", "t4", 1, 3, true)], 3);
  check("a tulaj élő Mehet-je továbbra is első (akkor is, ha padló alatti)", !kept.has("k1") && kept.has("s3"), [...kept.keys()]);
  const legacy = libraryHeroOverCap([{ planId: "p-x", leadId: "x", file: F, town: "t1", tier: 1, kept: false, at: 1 }, u("y", "t2", 1, 9, true)], 1);
  check("jelölés nélküli (régi) használat küldhetőnek számít — a régi sorrend marad", legacy.has("y") && !legacy.has("x"), [...legacy.keys()]);
  check("tiltás-oldal: padló alatti lead nem tart helyet a küldhető ellen, a Mehet igen", !countsAgainst({ kept: false, sendable: false }, true) && countsAgainst({ kept: true, sendable: false }, true) && countsAgainst({ kept: false, sendable: false }, false) && countsAgainst({ kept: false }, true));
  const A = "https://commons.wikimedia.org/wiki/File:Siofok.jpg";
  const tu = [1, 2, 3].map((i) => ({ planId: `p${i}`, leadId: `l${i}`, file: A, town: "siofok", tier: 0, kept: false, at: i, sendable: false }));
  check("településkép: 3 padló alatti terv mellett a küldhető leadnek nyit, a padló alattinak nem", !townHeroBan(tu, "s", 3, true).has(A) && townHeroBan(tu, "n", 3, false).has(A) && townHeroBan(tu, "n").has(A));
  const lib = await libraryHeroBan({ place: { city: "Nowhere" } } as never, "s", { uses: [1, 2, 3, 4, 5, 6].map((i) => ({ ...u(`q${i}`, `t${i}`, 0, i, false) })), refused: new Map(), sendable: true });
  const libN = await libraryHeroBan({ place: { city: "Nowhere" } } as never, "n", { uses: [1, 2, 3, 4, 5, 6].map((i) => ({ ...u(`q${i}`, `t${i}`, 0, i, false) })), refused: new Map(), sendable: false });
  check("tárkép: 6 padló alatti terv mellett a küldhetőnek nem tiltott, a padló alattinak igen", !lib.includes(F) && libN.includes(F), { lib, libN });
  const dep = read("../src/generator/baseHeroCap.ts");
  check("a küldhetőség a kiküldés saját forrás-rangja + a ház padlója (egy szabály)", /sourceRankSql\(leadId\)/.test(dep) && /SOURCE_MAX_RANK_SETTING/.test(dep) && /'\^-\?\[0-2\]\$'\), 2\)\)/.test(dep));
  check("óránkénti számláló: a csonka utolsó sor nem állítja le (az előtte lévő ép sor számít)",
    lastLogAt(`{"at":"2026-12-26T00:33:46.823Z"}\n{"at":"2026-12-26T07:3`) === Date.parse("2026-12-26T00:33:46.823Z") && Number.isNaN(lastLogAt("{\"at\":")) && Number.isNaN(lastLogAt("")));
  check("a számláló új sora a csonka után saját sorban kezdődik", /\$\{torn \? "\\n" : ""\}/.test(dep));
  const sw = sendableWaitByUnit([{ unit: "HU-balaton", why: "none", island: "", n: 10, sendable: 4 }, { unit: "HU-balaton", why: "cap", island: "", n: 3, sendable: 2 }, { unit: "HU-bukk", why: "none", island: "", n: 30, sendable: 0 }, { unit: "HU-matra", why: "none", island: "", n: 2, sendable: 7 }]);
  check("küldhető várakozók tájegységenként, a legtöbb elöl (a gyűjtő első célja)", JSON.stringify(sw) === JSON.stringify({ "HU-matra": 7, "HU-balaton": 6 }), sw);
}

if (failures) {
  console.error(`\n✗ ${failures} hiba`);
  process.exit(1);
}
console.log("\n✓ minden rendben");
process.exit(0);
