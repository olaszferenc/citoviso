// THE SAME „OWN” PHOTO IN ANOTHER LEAD'S SOURCE (quality coordinator 12-06, QA-3). Proves, without DB or network:
//   ① the match (crossLeadPhoto.crossLeadOf): the same URL under another size, a fingerprint ≤ CROSS_LEAD_BITS apart —
//      not 3 bits (the measured border: two different sunsets) — and the exemptions: a Duplikátumok ruling, the same
//      phone / e-mail / own website, the same street address or the same name in the same town; a portal page is
//      nobody's own website; the owner's test leads neither judge nor are judged;
//   ② the stored plan's photos that count (mockRefresh.slotPhotosOf): the opening own photo, the slot-marked ones;
//   ③ the wiring: the curation gives such a photo no hero and no slot, the refresh drops the owner's kept opening and
//      carries his Mehet on the swap, the sweep marks the waiting and the sent plans (in the dispatcher), the render gate
//      checks the opening before the stored verdict.
//
//   npx tsx scripts/cross-lead-check.mts
// gate-runner: land-blocking
import { readFileSync } from "node:fs";
import {
  addressKey,
  buildCrossLeadIndex,
  CROSS_LEAD_BITS,
  crossLeadOf,
  hashBits,
  nameKey,
  ownMailKey,
  ownSiteKey,
  phoneKey,
  photoUrlKey,
  type LeadIdentity,
} from "../src/generator/crossLeadPhoto.js";
import { slotPhotosOf } from "../src/generator/mockRefresh.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

console.log("① az egyezés és a mentességek");
check("a küszöb a mért határ (2 bit)", CROSS_LEAD_BITS === 2);
check("bitszám: azonos 0, egy bit 1, hibás lenyomat null", hashBits("8be0fc3c9d1d0c00", "8be0fc3c9d1d0c00") === 0 && hashBits("8be0fc3c9d1d0c00", "8be0fc3c9d1d0c01") === 1 && hashBits("x", "8be0fc3c9d1d0c00") === null);
check("telefonkulcs: +36 30 = 06 30", phoneKey("+36 30 989 7746") === phoneKey("06 30 989 7746"));
check("portál-oldal nem saját honlap", ownSiteKey("https://www.booking.com/hotel/hu/x.html") === undefined && ownSiteKey("https://erdofu.hu/okoporta/") === "erdofu.hu");
check("e-mail kulcs kisbetűs", ownMailKey("Info@Pelda.hu") === "info@pelda.hu");
check("cím: „Hősök utca 6” = „Hősök u. 6” (Pellérd)", addressKey("Hősök utca 6", "Pellérd") === addressKey("Hősök u. 6", "Pellérd") && !!addressKey("Hősök u. 6", "Pellérd"));
check("cím: város + irányítószám után is az utca", addressKey("Balatonberény, Árpád u. 9, 8649 Hungary", "Balatonberény") === "balatonbereny|arpad|9");
check("cím: utca nélkül nincs kulcs", addressKey("Balatonberény, 8649 Hungary", "Balatonberény") === undefined);
check("cím: más településen ugyanaz az utca más kulcs", addressKey("Kossuth u. 49", "Balatonlelle") !== addressKey("Kossuth u. 49", "Fonyód"));
check("név: „Erdőfi Major” = „Erdőfi Major vendégház” (Kölked)", nameKey("Erdőfi Major", "Kölked") === nameKey("Erdőfi Major vendégház", "Kölked"));
check("név: csak általános szavakból nincs kulcs", nameKey("Apartman", "Siófok") === undefined && nameKey("Siófok Apartman", "Siófok") === undefined);
check("név: „Happy Apartman Siófok” ≠ „Sunset Villa” (Siófok)", nameKey("Happy Apartman Siófok", "Siófok") !== nameKey("Sunset Villa", "Siófok"));

const H = "8be0fc3c9d1d0c00";
const H2 = "8be0fc3c9d1d0c03"; // 2 bits from H
const H3 = "8be0fc3c9d1d0c07"; // 3 bits from H
const id = (o: Partial<LeadIdentity> = {}): LeadIdentity => ({ test: false, ...o });
const who = new Map<string, LeadIdentity>([
  ["me", id({ phone: phoneKey("06301234567"), place: addressKey("Fő u. 1", "Mikóháza"), name: nameKey("Panoráma Vendégház", "Mikóháza") })],
  ["url", id()],
  ["near", id()],
  ["far", id()],
  ["test", id({ test: true })],
  ["linked", id()],
  ["phone", id({ phone: phoneKey("+36 30 123 4567") })],
  ["addr", id({ place: addressKey("Fő utca 1", "Mikóháza") })],
  ["name", id({ name: nameKey("Panoráma", "Mikóháza") })],
  ["nameElsewhere", id({ name: nameKey("Panoráma Vendégház", "Eger") })],
]);
const ix = buildCrossLeadIndex(
  [
    { lead: "url", url: "https://hovamenjek.hu/upload/places/1_a/fullHd/kep1.jpg" },
    { lead: "near", url: "https://x.example/a.jpg", dhash: H2 },
    { lead: "far", url: "https://x.example/b.jpg", dhash: H3 },
    { lead: "test", url: "https://own.example/t.jpg" },
    { lead: "linked", url: "https://own.example/l.jpg" },
    { lead: "phone", url: "https://own.example/p.jpg" },
    { lead: "addr", url: "https://own.example/d.jpg" },
    { lead: "name", url: "https://own.example/n.jpg" },
    { lead: "nameElsewhere", url: "https://own.example/e.jpg" },
    { lead: "me", url: "https://own.example/mine.jpg", dhash: "0f0f0f0f0f0f0f0f" },
  ],
  who,
  [{ a: "linked", b: "me" }],
);
const of = (url: string, dhash?: string): string | undefined => crossLeadOf(ix, "me", [{ url, ...(dhash ? { dhash } : {}) }]).get(url);
check("ugyanaz az URL más méretben → kétes", of("https://hovamenjek.hu/upload/places/1_a/medium/kep1.jpg") === "url");
check("Google-kép más méretutótaggal ugyanaz", photoUrlKey("https://lh3.googleusercontent.com/gps-cs-s/ABC=w1200") === photoUrlKey("https://lh3.googleusercontent.com/gps-cs-s/ABC=w1600-h900"));
check("lenyomat 2 bit → kétes", of("https://m.example/1.jpg", H) === "near");
{
  const only3 = buildCrossLeadIndex([{ lead: "far", url: "https://x.example/b.jpg", dhash: H3 }], who, []);
  check("lenyomat 3 bit (két különböző naplemente) → nem", hashBits(H, H3) === 3 && crossLeadOf(only3, "me", [{ url: "https://m.example/2.jpg", dhash: H }]).size === 0);
}
check("a saját képe nem kétes", of("https://own.example/mine.jpg", "0f0f0f0f0f0f0f0f") === undefined);
check("a tulaj teszt-leadje nem számít", of("https://own.example/t.jpg") === undefined);
check("Duplikátumok-döntés (same_owner / duplicate) → nem kétes", of("https://own.example/l.jpg") === undefined);
check("azonos telefon → nem kétes", of("https://own.example/p.jpg") === undefined);
check("azonos cím ugyanott → nem kétes", of("https://own.example/d.jpg") === undefined);
check("azonos név ugyanott → nem kétes", of("https://own.example/n.jpg") === undefined);
check("azonos név MÁS településen → kétes", of("https://own.example/e.jpg") === "nameElsewhere");
check("teszt-lead saját terve nem ítélt", crossLeadOf(ix, "test", [{ url: "https://hovamenjek.hu/upload/places/1_a/fullHd/kep1.jpg" }]).size === 0);

console.log("② a tárolt terv számító képei");
const ph = [
  { url: "h" },
  { url: "band", okBand: true },
  { url: "gal" },
  { url: "veh", okBand: true, notCard: true },
  { url: "contact", okContact: true },
];
check("saját nyitókép + a helyjelöltek", JSON.stringify(slotPhotosOf(ph, false).map((p) => p.url)) === JSON.stringify(["h", "band", "contact"]));
check("településkép nyit: az első saját kép nem számít", JSON.stringify(slotPhotosOf(ph, true).map((p) => p.url)) === JSON.stringify(["band", "contact"]));

console.log("③ a bekötés");
const curate = readFileSync("src/generator/photoCurate.ts", "utf8");
check("a kurálás a leadhez kéri a kétes képeket", /crossLeadPhotos\(opts\.leadId, dd\.photos\)/.test(curate));
check("kétes kép nem hős-jelölt", /cross\.has\(p\.url\) \|\| (?:refused\(p\.url\) \|\| )?isOffPagePhoto/.test(curate));
check("kétes kép nem kap helyet (notCard)", /cross\.has\(p\.url\) \? \{ okOpening: false, okBand: false, okContact: false, notCard: true \}/.test(curate));
check("kétes első kép → a nyitókép-létra", /heroBelowBar: curated\.length > 0 && \(cross\.has\(curated\[0\]!\.url\)/.test(curate));
const gen = readFileSync("src/generator/generateEngine.ts", "utf8");
check("a generátor átadja a leadet", /curateMockPhotos\(gated\.photos, \{[^}]*leadId: leadId/.test(gen));
const refresh = readFileSync("src/generator/mockRefresh.ts", "utf8");
check("a frissítő átadja a leadet", /curateMockPhotos\(siteData\.photos as readonly Photo\[\], \{[^}]*leadId: String\(row\.lead_id\)/.test(refresh));
check("a jóváhagyott nyitókép nem marad, ha kétes", /keepLive = keepHero && !c\.crossLead\.has\(keepHero\)/.test(refresh));
check("a Mehet átmegy a csere után (crossLeadSwap)", /inputs\.crossLeadSwap === true \? "másik lead/.test(refresh) && /crossLeadSwap: undefined/.test(refresh));
check("a söprés deadPhotos + crossLeadSwap jelet tesz, a kiküldöttnél a frissítő bélyegét törli", /'crossLeadSwap', true\)/.test(refresh) && /case when \$\{r\.sent\} then jsonb_build_object\('sentRefresh'/.test(refresh));
const disp = readFileSync("scripts/outreach-dispatch.mts", "utf8");
check("a diszpécser futtatja a söprést", /markCrossLeadPlans\(\)/.test(disp));
const gate = readFileSync("src/outreach/mockRenderGate.ts", "utf8");
check("a render-kapu a tárolt ítélet előtt nézi a nyitóképet", /await crossLeadHeroFinding\(a\.lead_id, a\.inputs\)/.test(gate));

if (failures) {
  console.error(`\n✗ cross-lead-check: ${failures} hiba`);
  process.exit(1);
}
console.log("\n✓ cross-lead-check: minden rendben");
