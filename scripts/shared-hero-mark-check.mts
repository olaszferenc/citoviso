// One refused picture, every plan that opens on it (owner 12-13, ADR-0609 — src/outreach/fixMark.ts markSharedHeroFollowers,
// src/outreach/refusedHero.ts ownerRefusedSharedHeroes): which „Főkép” marks carry to the other plans of the picture, how a
// stored plan's opening is read, and that the render gate and the undo are wired. Pure, no DB.
import { readFileSync } from "node:fs";
import { followerNote, planOpeningUrl, sharedHeroPart, type FixMarkCategory } from "../src/outreach/fixMark.js";
import { pictureFileKey, refusedSharedFromMarks } from "../src/outreach/refusedHero.js";

let fails = 0;
const ok = (name: string, cond: boolean) => {
  console.log(`${cond ? "✓" : "✗"} ${name}`); // i18n-exempt: check output
  if (!cond) fails++;
};
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const hero = (reasons: string[] | undefined, items: string[]): FixMarkCategory => ({ k: "hero", tags: [], ...(reasons ? { reasons } : {}), note: "", items }) as FixMarkCategory;
const TOWN = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Tokaj_latkep.jpg";
const LIB = "/assets/stock/landscape-upland/landscape-upland-0a1b2c3d.jpg";

console.log("① melyik jelölés visz magával más terveket"); // i18n-exempt: check output
ok("gagyi településkép → visz", sharedHeroPart([hero(["hero.appeal"], [TOWN])])?.items[0] === TOWN);
ok("nem ez a hely + könyvtári kép → visz", sharedHeroPart([hero(["hero.region"], [LIB])])?.items[0] === LIB);
ok("csak kivágás → visz, csak kivágásként (a kép marad)", sharedHeroPart([hero(["hero.crop"], [TOWN])])?.reasons?.join() === "hero.crop");
ok("csak olvashatatlan cím → nem visz (a lap hibája)", sharedHeroPart([hero(["hero.contrast"], [TOWN])]) === null);
ok("kép nincs bejelölve → nem visz", sharedHeroPart([hero(["hero.appeal"], [])]) === null);
ok("régi, ok nélküli jelölés → nem visz", sharedHeroPart([hero(undefined, [TOWN])]) === null);
ok("más rész (szöveg) → nem visz", sharedHeroPart([{ k: "text", tags: [], reasons: ["text.overclaim"], note: "", items: [] } as FixMarkCategory]) === null);
const mixed = sharedHeroPart([hero(["hero.crop", "hero.dark"], [TOWN])]);
ok("vegyes okból a képre és a kivágásra szólók mennek tovább", !!mixed && mixed.reasons?.join() === "hero.crop,hero.dark");

console.log("② egy tárolt terv nyitóképe (mint a panelen)"); // i18n-exempt: check output
ok("településkép elöl", planOpeningUrl({ town: TOWN, photo: "https://x/own.jpg", baseHero: "landscape-upland/landscape-upland-0a1b2c3d.jpg" }) === TOWN);
ok("saját fotó a könyvtári előtt", planOpeningUrl({ town: null, photo: "https://x/own.jpg", baseHero: "a/b.jpg" }) === "https://x/own.jpg");
ok("könyvtári kép utoljára", planOpeningUrl({ town: null, photo: null, baseHero: "landscape-upland/landscape-upland-0a1b2c3d.jpg" }) === LIB);
ok("ugyanaz a kép más méretben = egy kulcs", pictureFileKey("https://lh3.googleusercontent.com/p/AF1QipX=w1600-h1066") === pictureFileKey("https://lh3.googleusercontent.com/p/AF1QipX=w800-h600"));

console.log("③ a még nem a lapon lévő tervek: a render-kapu"); // i18n-exempt: check output
const at = new Date("2026-12-13T10:00:00Z");
const map = refusedSharedFromMarks([
  { categories: [hero(["hero.appeal"], [TOWN])], created_at: at },
  { categories: [hero(["hero.crop"], ["https://x/crop.jpg"])], created_at: at },
  { categories: JSON.stringify([hero(["hero.contrast"], ["https://x/title.jpg"])]), created_at: at },
]);
ok("a gagyinak jelölt településkép minden leadnél kiesik", map.has(pictureFileKey(TOWN)));
ok("kivágás / cím miatt jelölt kép nem esik ki", !map.has("crop.jpg") && !map.has("title.jpg"));
const gate = read("../src/outreach/mockRenderGate.ts");
ok("a render-kapu a gyorsítótár előtt olvassa", /ownerRefusedSharedHeroes/.test(gate) && /getRefusedShared/.test(gate));

console.log("④ jelölés, visszavonás, lap"); // i18n-exempt: check output
const fm = read("../src/outreach/fixMark.ts");
ok("a jelölés a tranzakcióban viszi a többi tervet", /await markSharedHeroFollowers\(tx, leadId, ins\.id/.test(fm));
ok("a visszavonás a velük ment terveket is visszahozza", /jelölés \$\{id\}\)\./.test(fm) && /followers/.test(fm));
const id = "11111111-2222-3333-4444-555555555555";
ok("a követő jelölés szövege a tulaj jelölésére mutat", followerNote(id, "Rózsa Vendégház").endsWith(`(jelölés ${id}).`));
const srv = read("../src/console/server.ts");
ok("a lap a velük ment leadeket is leveszi", /sharedHeroFollowers\(id\)/.test(srv) && /for \(const l of gone\) dropFromPending\(l\)/.test(srv));

console.log(fails ? `\n${fails} hiba` : "\nminden zöld"); // i18n-exempt: check output
process.exit(fails ? 1 : 0);
