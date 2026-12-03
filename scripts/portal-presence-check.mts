// portal-presence-check — a portál-jelenlét tiszta logikája (ADR-0538): a Booking-oldaltérkép párosítója
// és a tárolt jelek egységes olvasása. DB és hálózat nélkül, < 1 s.
//
// Amit állít (mind mért hibaosztály a 2026-12-02-i mérésből):
//   ① slug: ékezet le, nem-alfanumerikus futás → „-” (a Booking szerint: „Szkíta Panzió” → szkita-panzio)
//   ② oldaltérkép-URL: /hotel/<cc>/<slug>.<nyelv>.html → {CC, slug}; más útvonal → null
//   ③ párosítás: név+település → high; egyedi, többszavas név → medium; közös vagy egyszavas név →
//      ambiguous (a közös névnél nem tudni, MELYIK lead van fent); 4 karakternél rövidebb név soha
//   ④ jel-olvasás: a Maps-weboldal / high adatlap = confirmed, ellenőrzött találat = strong, puszta
//      találat = weak; portálonként a legerősebb; az „onBigPortal” csak medium-tól igaz
//   ⑤ hoszt: címke szerint (danubiushotels.com ≠ hotels.com csapda), a booked.hu a Szállás.hu ikre
//   ⑥ keresési találat: csak a portál ADATLAP-útvonala és csak a szállás nevével (a település- és
//      kategórialap a nevet nem viseli → soha); név+település → high, név → medium
//   ⑦ találati sorrend („név + település”, tulaj 12-03): az első nagy portál helye, a saját oldal helye
//      (portál-cím sosem „saját”); a levél csak Google-találatból, a portál ≤3. helyén, és ha a saját oldal
//      nem előzi meg, állíthat sorrendet
//
//   npx tsx scripts/portal-presence-check.mts
//   npx tsx scripts/portal-presence-check.mts --self-test   (szándékosan rontott elvárásokkal → piros)

import {
  bigPortalOfHost,
  bigPortalPresence,
  bookingSlug,
  bookingUrlOf,
  buildBookingIndex,
  judgeSearchHit,
  matchBookingSlug,
  onBigPortal,
  parseBookingHotelUrl,
  serpPortalAhead,
  summarizeSerp,
} from "../src/scraper/portalPresence.js";

const SELF_TEST = process.argv.includes("--self-test");
let failures = 0;
let total = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  total++;
  const pass = SELF_TEST ? !ok : ok;
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${name}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
}
// In self-test every expectation is inverted: a check that still passes there proves nothing.
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

console.log("① slug");
check("Szkíta Panzió → szkita-panzio", bookingSlug("Szkíta Panzió") === "szkita-panzio", bookingSlug("Szkíta Panzió"));
check("Ő/Ű/ß/đ", bookingSlug("Erdő Öböl Straße Đuro") === "erdo-obol-strasse-duro", bookingSlug("Erdő Öböl Straße Đuro"));
check("szélek és többes jel", bookingSlug("  --Villa  &  Zsófia!! ") === "villa-zsofia", bookingSlug("  --Villa  &  Zsófia!! "));

console.log("② oldaltérkép-URL");
check("hu nyelvű cím", eq(parseBookingHotelUrl("https://www.booking.com/hotel/hu/szkita-panzio.hu.html"), { cc: "HU", slug: "szkita-panzio" }));
check("nyelv nélküli cím", eq(parseBookingHotelUrl("https://www.booking.com/hotel/hr/maritimo.html"), { cc: "HR", slug: "maritimo" }));
check("nem szálloda-útvonal → null", parseBookingHotelUrl("https://www.booking.com/city/hu/budapest.hu.html") === null);
check("idegen hoszt → null", parseBookingHotelUrl("https://www.notbooking.com/hotel/hu/x.hu.html") === null);
const idx = buildBookingIndex(
  [
    "https://www.booking.com/hotel/hu/szkita-panzio.hu.html",
    "https://www.booking.com/hotel/hu/rozsa-vendeghaz-tokaj.hu.html",
    "https://www.booking.com/hotel/hu/napfeny.hu.html",
    "https://www.booking.com/hotel/hu/balatonfured-villa-zsofia.hu.html",
    "https://www.booking.com/hotel/hr/szkita-panzio.hu.html",
  ],
  new Set(["HU"]),
);
check("csak a kért ország kerül az indexbe", idx.size === 1 && idx.get("HU")!.size === 4, [...idx.keys()]);
check("kanonikus tárolt cím", bookingUrlOf("HU", "szkita-panzio") === "https://www.booking.com/hotel/hu/szkita-panzio.html");

console.log("③ párosítás");
const S = idx.get("HU")!;
check("név+település → high", eq(matchBookingSlug({ name: "Rózsa Vendégház", city: "Tokaj" }, S, 1), { slug: "rozsa-vendeghaz-tokaj", band: "high" }));
check("település+név → high", eq(matchBookingSlug({ name: "Villa Zsófia", city: "Balatonfüred" }, S, 3), { slug: "balatonfured-villa-zsofia", band: "high" }));
check("egyedi többszavas név → medium", eq(matchBookingSlug({ name: "Szkíta Panzió", city: "Balatonmáriafürdő" }, S, 1), { slug: "szkita-panzio", band: "medium" }));
check("közös név → ambiguous", matchBookingSlug({ name: "Szkíta Panzió", city: "Siófok" }, S, 2)?.band === "ambiguous");
check("egyszavas név → ambiguous", matchBookingSlug({ name: "Napfény", city: "Hévíz" }, S, 1)?.band === "ambiguous");
check("nincs az oldaltérképen → null", matchBookingSlug({ name: "Hold Vendégház", city: "Eger" }, S, 1) === null);
check("rövid név soha", matchBookingSlug({ name: "Ház", city: null }, new Set(["haz"]), 1) === null);
check("a névben már benne a település → high", matchBookingSlug({ name: "Rózsa Vendégház Tokaj", city: "Tokaj" }, S, 1)?.band === "high");

console.log("④ jel-olvasás");
const raw = {
  website: "https://www.booking.com/hotel/hu/x.hu.html",
  listings: [
    { url: "https://szallas.hu/x-tokaj", title: "x" },
    { url: "https://x-tokaj.booked.hu/", verified: true },
    { url: "https://www.airbnb.hu/rooms/123", title: "x" },
  ],
  portalProfiles: [{ url: "https://x-tokaj.booked.hu/", portalHost: "x-tokaj.booked.hu", matchBand: "medium" }],
};
const p = bigPortalPresence(raw);
check("Maps-weboldal = confirmed", p.get("booking")?.strength === "confirmed", p.get("booking"));
check("Szállás.hu: a legerősebb (ellenőrzött találat = strong)", p.get("szallas")?.strength === "strong", p.get("szallas"));
check("puszta találat = weak", p.get("airbnb")?.strength === "weak", p.get("airbnb"));
check("csak puszta találat → nem onBigPortal", !onBigPortal({ listings: [{ url: "https://www.airbnb.hu/rooms/1" }] }));
check("oldaltérkép medium → onBigPortal", onBigPortal({ portalPresence: { booking: { url: "https://www.booking.com/hotel/hu/a-b.html", band: "medium", via: "sitemap", at: "x" } } }));
check("oldaltérkép ambiguous → nem onBigPortal", !onBigPortal({ portalPresence: { booking: { url: "https://www.booking.com/hotel/hu/a.html", band: "ambiguous", via: "sitemap", at: "x" } } }));
check("üres raw → üres", bigPortalPresence(null).size === 0 && bigPortalPresence({}).size === 0);

console.log("⑤ hoszt");
check("danubiushotels.com nem portál", bigPortalOfHost("www.danubiushotels.com") === null);
check("booking.com aldomain", bigPortalOfHost("secure.booking.com") === "booking");
check("booked.hu = szallas", bigPortalOfHost("x.booked.hu") === "szallas");
check("airbnb országkód", bigPortalOfHost("www.airbnb.co.uk") === "airbnb");
check("szallasbooking.hu nem a Szállás.hu", bigPortalOfHost("szallasbooking.hu") === null);

console.log("⑥ keresési találat");
check("Airbnb szoba, név+település → high", eq(judgeSearchHit({ link: "https://www.airbnb.hu/rooms/123456" }, { coverage: 1, townInText: true }), { portal: "airbnb", url: "https://www.airbnb.hu/rooms/123456", band: "high" }));
check("Szállás.hu adatlap, csak név → medium", judgeSearchHit({ link: "https://szallas.hu/rozsa-vendeghaz-tokaj" }, { coverage: 0.8, townInText: false })?.band === "medium");
check("booked.hu iker → szallas", judgeSearchHit({ link: "https://rozsa-vendeghaz-tokaj.booked.hu/" }, { coverage: 1, townInText: true })?.portal === "szallas");
check("Booking városlap → null", judgeSearchHit({ link: "https://www.booking.com/city/hu/tokaj.hu.html" }, { coverage: 1, townInText: true }) === null);
check("Airbnb településlap → null", judgeSearchHit({ link: "https://www.airbnb.hu/tokaj-hungary/stays" }, { coverage: 1, townInText: true }) === null);
check("gyenge név → null", judgeSearchHit({ link: "https://www.booking.com/hotel/hu/rozsa.hu.html" }, { coverage: 0.4, townInText: true }) === null);
check("fél név település nélkül → null", judgeSearchHit({ link: "https://www.booking.com/hotel/hu/rozsa.hu.html" }, { coverage: 0.5, townInText: false }) === null);
check("nem nagy portál → null", judgeSearchHit({ link: "https://hovamenjek.hu/tokaj/rozsa" }, { coverage: 1, townInText: true }) === null);
check("tárolt keresési jel olvasva", bigPortalPresence({ portalSearch: { hits: [{ portal: "airbnb", url: "https://www.airbnb.hu/rooms/1", band: "high" }] } }).get("airbnb")?.via === "search");

console.log("⑦ találati sorrend");
const serpLinks = ["https://www.booking.com/hotel/hu/laguna.hu.html", "https://szallas.hu/laguna-panzio-szantod", "https://www.laguna-panzio.hu/", "https://maps.google.com/x"];
const s1 = summarizeSerp(serpLinks, "https://laguna-panzio.hu");
check("első nagy portál: Booking #1", eq(s1.firstBig, { portal: "booking", rank: 1 }), s1.firstBig);
check("saját oldal helye: #3 (www nélkül is egyezik)", s1.ownRank === 3, s1.ownRank);
check("hosztok sorrendben, www nélkül", eq(s1.top.slice(0, 2), ["booking.com", "szallas.hu"]), s1.top);
check("portál-cím sosem saját oldal", summarizeSerp(serpLinks, "https://www.booking.com/hotel/hu/laguna.html").ownRank === null);
const G = (firstBig: { portal: "booking" | "szallas" | "airbnb"; rank: number } | null, ownRank: number | null, engine: "google" | "brave" = "google") => ({ engine, query: "q", top: [], firstBig, ownRank });
check("Google, Booking #1 → állítható", eq(serpPortalAhead(G({ portal: "booking", rank: 1 }, null)), { portal: "booking", rank: 1 }));
check("Brave-találatból soha", serpPortalAhead(G({ portal: "booking", rank: 1 }, null, "brave")) === null);
check("a saját oldal előzi → nem", serpPortalAhead(G({ portal: "szallas", rank: 2 }, 1)) === null);
check("4. hely → nem", serpPortalAhead(G({ portal: "airbnb", rank: 4 }, null)) === null);
check("nincs portál → nem", serpPortalAhead(G(null, null)) === null);

if (SELF_TEST) {
  // Inverted run: every assertion must have turned red; one that stayed green proves nothing.
  const stayedGreen = total - failures;
  if (stayedGreen) {
    console.error(`\n⛔ önteszt: ${stayedGreen} állítás ZÖLD maradt rontott elvárással`);
    process.exit(1);
  }
} else if (failures) {
  console.error(`\n⛔ portal-presence-check: ${failures} hiba`);
  process.exit(1);
}
console.log(SELF_TEST ? "\n✅ önteszt: minden állítás pirosra fordult" : "\n✅ portal-presence-check: a portál-jelenlét logikája rendben");
