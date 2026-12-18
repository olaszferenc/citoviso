// GUARD: the own-site gate's host kinds (src/scraper/ownSiteHit.ts — coordinator 12-18, ADR-0037).
// Run: npx tsx scripts/own-site-hit-check.mts
// A public body's page, a known portal, a directory's lodging-named subdomain never make a lead GYANÚS; a site
// builder's subdomain, an institution's own lodging page and a lodging's own domain stay "own" (a wrong "not own"
// would mail a lodging that has a site). Fixtures: real prod GYANÚS urls (12-18).
import { ownSiteHitKind, splitHost } from "../src/scraper/ownSiteHit.js";

let bad = 0;
const check = (label: string, ok: boolean): void => {
  console.log(`${ok ? "✓" : "✗"}  ${label}`);
  if (!ok) bad++;
};
const k = (url: string, name: string): string => ownSiteHitKind(url, name).kind;

check("① önkormányzati turisztikai katalógus = közintézmény (PT cm-*.pt, HU gov.hu)",
  k("https://turismo.cm-odemira.pt/pages/836?poi_id=878", "Dias Distintos") === "public_body"
    && k("https://turismo.cm-santiagocacem.pt/alojamento-santiago-do-cacem/", "Monte da Rocha") === "public_body"
    && k("https://oroksegnapok.gov.hu/helyszin/2314", "Vámosi csárda") === "public_body");
check("② intézmény saját szálláshelye és a lead nevét viselő közintézményi host SAJÁT marad",
  k("http://www.baksayszallashely.ref.hu/", "Baksay Sándor Református Ifjúsági Szállás") === "own"
    && k("https://www.anp.hu/szallas", "Aggteleki Szálló") === "own");
check("③ ismert portál, a portál generált aldomainje is (pai.pt, hotels-in-hungary.net)",
  k("https://primaveraresidencial.pai.pt/", "Alojamento Residêncial Primavera") === "portal"
    && k("https://villa-nova.hotels-in-hungary.net/hu/", "Villa Nova") === "portal"
    && k("https://visitsolta.com/en/accommodation/66", "Apartmani Matea") === "portal");
check("④ szálláskatalógus lead-nevű aldomainje (hotelsalgarve.net, splithotelsweb.com, villawww.com)",
  k("https://carloss-beach-hostel.hotelsalgarve.net/en/", "Carlos Beach Guest House") === "listing_subdomain"
    && k("https://palmaroomsbb.splithotelsweb.com/en/", "Palma Rooms B&B") === "listing_subdomain"
    && k("https://villapavlin.villawww.com/", "Villa Pavlin") === "listing_subdomain");
check("⑤ ADR-0037: honlapépítő aldomainje SAJÁT (wix, site123, webnode, jimdo, Google Sites, eatbu, hotelizator)",
  ["https://casaazul.wixsite.com/home", "https://casaazul.site123.me/", "https://casa-azul.webnode.pt/", "https://casaazul.jimdosite.com/",
    "https://sites.google.com/view/casaazul", "https://casaazul.eatbu.com/", "https://casaazul.hotelizator.com/"]
    .every((u) => k(u, "Casa Azul") === "own"));
check("⑥ a lead saját domainje és a települése nevű domain SAJÁT marad",
  k("https://donamariahotel.pt/", "Dona Maria Bed And Breakfast") === "own" && k("https://www.odeceixe.pt/", "Casa Odeceixe") === "own"
    && k("https://hotel.alpenduradas.pt/", "Alpenduradas") === "own");
check("⑦ a regisztrálható címke kétszintű országkódnál (com.hr, co.uk)",
  splitHost("www.a.b.com.hr")?.reg === "b" && splitHost("a.b.co.uk")?.sub.join(".") === "a" && splitHost("x.pt")?.sub.length === 0);

if (bad) {
  console.error(`\n⛔ own-site-hit-check: ${bad} ellenőrzés bukott.`);
  process.exit(1);
}
console.log("\n✅ own-site-hit-check: közintézmény, portál és katalógus-aldomain nem honlap-gyanú; honlapépítő és saját domain saját marad.");
