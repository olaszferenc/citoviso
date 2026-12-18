// ŐR: a Booking / Airbnb oldal-olvasó tiszta része (ADR-0610, tulaj 2026-12-14: a Booking-oldal olvasása feloldva, a
// szállás saját képei a terv elsődleges forrása; az Airbnb is). Hermetikus: kitalált, minimális lapokon méri a szabályt.
//
//   ① Booking-lap: JSON-LD pontszám (10-es skála) + a `hotelPhotos` galéria `highres_url`-je (max1280x900), méret a doboz szerint;
//   ② Airbnb-lap: JSON-LD pontszám (5-ös skála, ratingCount), CSAK a saját Hosting-<id> képek, im_w=1200, más hirdetésé soha;
//   ③ AZONOSSÁG (§B.17): tétel-kulcs + név-fedés ≥ 0,8 + település — bármelyik bukik → nincs se pont, se kép (miss: identity);
//      a Booking JSON-LD-je az utcát az addressLocality-be teszi, a település a streetAddress-ben / címben is elfogadott;
//   ③b egység-oldal („… 2”, „… IV.”, „(2. szoba)”): képek igen, pontszám nem (miss: unit); a lead nevében álló település
//      nem számít a név-fedésbe (a települést külön igazoljuk) — vak minta 12-14;
//   ④ fal: kis / WAF-jelölős lap = fal (a futás leáll); hirdetés nélküli nagy lap (törölt szállás) NEM fal;
//   ⑤ képsorrend: az igazolt Booking-profil a portál-profilok élén, utána az Airbnb, a kurátorra váró soha nem előre;
//   ⑥ a portál saját képtárhelye (bstatic.com / muscache.com) nem „idegen domain”, más CDN továbbra is az;
//   ⑦ a vélemény-linkek: Booking `#tab-reviews` (+ mobil `#reviews-block-mobile`), Airbnb `/rooms/<id>/reviews`;
//   ⑧ esedékesség: nincs olvasás / más hirdetésé / 30 napnál régebbi → esedékes; friss → nem.
//   ⑪ munkalista: lapozás az esedékes oldalakig (nem fix ablak), a regiszteres ország e-mail nélküli leadje előre.
//
//   npx tsx scripts/portal-page-read-check.mts              # zöld futás
//   npx tsx scripts/portal-page-read-check.mts --self-test  # PIROS kontroll: idegen tétel-kulcsú lap → az azonosságnak bukni kell

import { readFileSync } from "node:fs";
import { judgePhoto } from "../src/scraper/sources/portals/photoQuality.js";
import { bookingRatingForSite } from "../src/scraper/bookingRating.js";
import { galleryOrder } from "../src/scraper/portalPhotos.js";
import {
  airbnbRatingForSite,
  brandWithoutTown,
  brandWithoutUnit,
  leadListingUrl,
  judgePageIdentity,
  parseAirbnbPage,
  parseBookingPage,
  profileOfPage,
  readingDue,
  memAvailableMb,
  pageReadLoadMax,
  storedReading,
  townNamed,
  unitPage,
} from "../src/scraper/portalPageRead.js";

const SELF_TEST = process.argv.includes("--self-test");
const fails: string[] = [];
const expect = (cond: boolean, what: string): void => {
  if (!cond) fails.push(what);
};
const pad = "<!-- " + "x".repeat(40_000) + " -->";

// ① Booking
const B_URL = "https://www.booking.com/hotel/hu/ica-vendeghaz-sutto.html";
const bookingHtml = (url: string, name: string, street: string) =>
  `<html><head><title>${name}, Süttő (updated prices 2027)</title>` +
  `<script type="application/ld+json">${JSON.stringify({
    "@type": "Hotel", name, url,
    address: { "@type": "PostalAddress", addressLocality: "Rákóczi út 59", streetAddress: street },
    aggregateRating: { "@type": "AggregateRating", ratingValue: 9.6, bestRating: 10, reviewCount: 49 },
  })}</script></head><body>${pad}<script>var x = { hotelPhotos: [
{
id: '309136994',
large_url: 'https://cf.bstatic.com/xdata/images/hotel/max1024x768/309136994.jpg?k=a&o=&hp=1',
highres_url: 'https://cf.bstatic.com/xdata/images/hotel/max1280x900/309136994.jpg?k=a&o=&hp=1'
,grid: { photo_width: 4032, photo_height: 3024, }
}
,
{
id: '337529597',
large_url: 'https://cf.bstatic.com/xdata/images/hotel/max1024x768/337529597.jpg?k=b&o=&hp=1',
highres_url: 'https://cf.bstatic.com/xdata/images/hotel/max1280x900/337529597.jpg?k=b&o=&hp=1'
,grid: { photo_width: 3024, photo_height: 4032, }
}
] };</script></body></html>`;
const bk = parseBookingPage(bookingHtml(B_URL, "Ica Vendégház", "2543 Süttő, Rákóczi út 59, Hungary"), `${B_URL}?label=x`);
expect(!bk.challenge, "① Booking: a valódi lap falnak minősült");
expect(bk.key === "/hotel/hu/ica-vendeghaz-sutto", `① Booking: tétel-kulcs ${bk.key}`);
expect(bk.rating?.value === 9.6 && bk.rating.count === 49, `① Booking: pontszám ${JSON.stringify(bk.rating)}`);
expect(bk.photos.length === 2 && bk.photos.every((p) => p.url.includes("/max1280x900/")), "① Booking: a galéria nem a highres (max1280x900) képekből áll");
expect(bk.photos[0]?.width === 1200 && bk.photos[0]?.height === 900, `① Booking: fekvő kép mérete ${bk.photos[0]?.width}×${bk.photos[0]?.height} (1200×900 kell)`);
expect(bk.photos[1]?.width === 675 && bk.photos[1]?.height === 900, `① Booking: álló kép mérete ${bk.photos[1]?.width}×${bk.photos[1]?.height} (675×900 kell)`);

// ② Airbnb
const A_URL = "https://www.airbnb.com/rooms/1535984305315759107";
const abHtml = `<html><head><title>Airbnb</title><script type="application/ld+json">${JSON.stringify({
  "@type": "VacationRental", name: "BorászPorta KisHáz a villányi szőlőhegyen",
  image: ["https://a0.muscache.com/im/pictures/hosting/Hosting-1535984305315759107/original/aaa-1.jpeg"],
  address: { addressLocality: "Villány" },
  aggregateRating: { "@type": "AggregateRating", ratingValue: 4.93, ratingCount: "8" },
})}</script></head><body>${pad}
"https://a0.muscache.com/im/pictures/hosting/Hosting-1535984305315759107/original/bbb-2.jpeg"
"https://a0.muscache.com/im/pictures/hosting/Hosting-999999999/original/foreign-3.jpeg"
"https://a0.muscache.com/im/pictures/AirbnbPlatformAssets/AirbnbPlatformAssets-x/original/icon.png"
</body></html>`;
const ab = parseAirbnbPage(abHtml, `https://www.airbnb.hu/rooms/1535984305315759107?source=x`);
expect(ab.key === "/rooms/1535984305315759107", `② Airbnb: tétel-kulcs ${ab.key}`);
expect(ab.rating?.value === 4.9 && ab.rating.count === 8, `② Airbnb: pontszám ${JSON.stringify(ab.rating)}`);
expect(ab.photos.length === 2 && ab.photos.every((p) => p.url.includes("Hosting-1535984305315759107") && p.url.endsWith("?im_w=1200")), `② Airbnb: képek ${JSON.stringify(ab.photos.map((p) => p.url))}`);

// ③ identity
const lead = { name: "Ica Vendégház", city: "Süttő", country: "HU" };
expect(judgePageIdentity(lead, bk, B_URL).ok, "③ a saját lap azonossága bukott");
const foreignKey = parseBookingPage(bookingHtml("https://www.booking.com/hotel/hu/ica-vendeghaz-masik.html", "Ica Vendégház", "2543 Süttő"), "https://www.booking.com/hotel/hu/ica-vendeghaz-masik.html");
const fk = judgePageIdentity(lead, foreignKey, B_URL);
if (SELF_TEST) expect(fk.ok, "③ PIROS KONTROLL: idegen tétel-kulcs");
else expect(!fk.ok, "③ idegen tétel-kulcsú lap átment az azonosságon");
expect(!judgePageIdentity(lead, parseBookingPage(bookingHtml(B_URL, "Rózsa Apartman", "2543 Süttő"), B_URL), B_URL).ok, "③ más nevű lap átment");
expect(!judgePageIdentity({ ...lead, city: "Tata" }, bk, B_URL).ok, "③ más település átment");
expect(!judgePageIdentity({ name: "BorászPorta", city: "Siklós", country: "HU" }, ab, A_URL).ok, "③ Airbnb: más település átment");
expect(judgePageIdentity({ name: "BorászPorta KisHáz", city: "Villány", country: "HU" }, ab, A_URL).ok, "③ Airbnb: a saját hirdetés bukott");
const at = new Date("2026-12-14T10:00:00Z");
const miss = storedReading("booking", B_URL, foreignKey, { ok: false }, at) as { value: unknown; miss?: string };
expect(miss.value === null && miss.miss === "identity", "③ azonosság-bukás nem miss: identity");
expect(profileOfPage("booking", bk, 1, at)?.matchBand === "high", "③ az igazolt profil nem high sávú");

// ③b unit pages and the town inside the lead's name
expect(unitPage("Apartmani Rosanda", "Petrčane", "Apartmani Rosanda 2"), "③b „Apartmani Rosanda 2” nem egység-oldal");
expect(unitPage("Matild Apartmanház", "Siófok", "Matild Apartmanház IV."), "③b „Matild Apartmanház IV.” nem egység-oldal");
expect(unitPage("Habermayer Vendégház", "Kaposvár", "Habermayer Vendégház (2. szoba)"), "③b „(2. szoba)” nem egység-oldal");
expect(!unitPage("VRG 2 Exkluzív Apartman", "Debrecen", "VRG 2 Exkluzív Apartman"), "③b a lead saját nevében álló szám egység-oldalnak látszott");
expect(!unitPage("Valéria Vendégház", "Balatonboglár", "Valéria Vendégház Balatonboglár (8 fő)"), "③b „(8 fő)” egység-oldalnak látszott");
expect(!unitPage("Villa Sun Garden", "Milna", "Villa Sun Garden - 4 csillagos villa medencével"), "③b „4 csillagos” egység-oldalnak látszott");
expect(unitPage("Apartments Arbanasic", "Hvar", "Apartment S. Arbanasic  HVAR 1"), "③b „… HVAR 1” nem egység-oldal");
expect(unitPage("Villa Nina Makarska", "Makarska", "Villa Nina 1 Makarska"), "③b „Villa Nina 1 Makarska” nem egység-oldal");
expect(!unitPage("Villa Vitrenik", "Cista Velika", "Villa Vitrenik, Cista Velika, Makarska-Imotski"), "③b a régió-név egység-oldalnak látszott");
const unitMiss = storedReading("booking", B_URL, bk, { ok: true, unit: true }, at) as { value: unknown; miss?: string };
expect(unitMiss.value === null && unitMiss.miss === "unit", "③b egység-oldal pontszáma átment");
expect(brandWithoutTown("Viktória Vendégház Eplény", "Eplény") === "Viktória Vendégház", `③b település a névben: ${brandWithoutTown("Viktória Vendégház Eplény", "Eplény")}`);
expect(brandWithoutTown("Eplény", "Eplény") === "Eplény", "③b a csak-település név elfogyott");
// ③c the Maps card's room-type suffix (PT blind sample 12-16): the house's name is what the page names; a brand's own
// second part stays
expect(brandWithoutUnit("Quinta da Galeira - Two-Bedroom House") === "Quinta da Galeira", `③c egység-utótag: ${brandWithoutUnit("Quinta da Galeira - Two-Bedroom House")}`);
expect(brandWithoutUnit("Casa das Conchas - Double Room") === "Casa das Conchas", "③c Double Room utótag maradt");
expect(brandWithoutUnit("Uba - Heritage and Wine - Studio with Garden View") === "Uba - Heritage and Wine", "③c a márka második része elveszett");
expect(brandWithoutUnit("Villa Rosa - Sea View") === "Villa Rosa - Sea View", "③c nem szobatípus-utótag is lekerült");
expect(
  judgePageIdentity({ name: "Viktória Vendégház Eplény", city: "Eplény", country: "HU" },
    parseBookingPage(bookingHtml("https://www.booking.com/hotel/hu/viktoria.html", "Viktória Vendégház", "8413 Eplény, Fő u. 1"), "https://www.booking.com/hotel/hu/viktoria.html"),
    "https://www.booking.com/hotel/hu/viktoria.html").ok,
  "③b „Viktória Vendégház Eplény” a saját lapján bukott",
);

expect(townNamed("Zemunik Gornji", "ulica V 62, 23222 Gornji Zemunik, Croatia"), "③b fordított szórendű település bukott");
expect(!townNamed("Škabrnja", "Prožurska luka 15a, 20224 Prožura, Croatia"), "③b más település (Prožura ≠ Škabrnja) átment");
expect(!townNamed("Okrug Gornji", "Ante Starčevića 4 D, 21220 Trogir, Croatia"), "③b szomszéd település átment");

// ⑨ the load ceiling scales with the cores (coordinator 12-14: a fixed 6 stopped every run on the 8-core prod box)
expect(pageReadLoadMax(undefined, 8) === 16, `⑨ 8 magon a plafon ${pageReadLoadMax(undefined, 8)} ≠ 16`);
expect(pageReadLoadMax("", 4) === 8, "⑨ üres LOADMAX nem a 2×mag");
expect(pageReadLoadMax("abc", 4) === 8 && pageReadLoadMax("0", 4) === 8, "⑨ hibás LOADMAX nem a 2×mag");
expect(pageReadLoadMax("30", 8) === 30, "⑨ a kifejezett LOADMAX nem érvényesült");
expect(memAvailableMb("MemTotal:       24000000 kB\nMemFree:  1000000 kB\nMemAvailable:   15569380 kB\n") === 15204, "⑨ MemAvailable rosszul olvasva");
expect(memAvailableMb("MemFree: 1 kB") === null, "⑨ MemAvailable nélkül nem null");

// ④ wall
expect(parseBookingPage("<html><body>challenge</body></html>", B_URL).challenge, "④ a kis fal-lap nem minősült falnak");
expect(!parseBookingPage(`<html><head><title>Search</title></head><body>${pad}</body></html>`, "https://www.booking.com/searchresults.html").challenge, "④ a hirdetés nélküli nagy lap falnak minősült");

// ⑤ gallery order
const order = galleryOrder([
  { portal: "hovamenjek", matchBand: "high", needsReview: false, url: "h" },
  { portal: "airbnb", matchBand: "high", needsReview: false, url: "a" },
  { portal: "booking_com", matchBand: "medium", needsReview: true, url: "bm" },
  { portal: "booking_com", matchBand: "high", needsReview: false, url: "b" },
]).map((p) => p.url).join(",");
expect(order === "b,a,h,bm", `⑤ képsorrend: ${order} (b,a,h,bm kell)`);

// ⑥ CDN
expect(judgePhoto({ url: bk.photos[0]!.url, portalHost: "booking.com", width: 1200, height: 900, vouched: true, provenance: "portal" }).usable, "⑥ a bstatic.com kép idegen domainnek minősült");
expect(judgePhoto({ url: ab.photos[0]!.url, portalHost: "airbnb.com", vouched: true, provenance: "portal" }).usable, "⑥ a muscache.com kép idegen domainnek minősült");
expect(!judgePhoto({ url: "https://ads.example.net/banner-photo.jpg", portalHost: "booking.com", provenance: "portal" }).usable, "⑥ idegen CDN képe átment");

// ⑦ review links
const now = new Date();
const raw = {
  portalPresence: { booking: { url: B_URL, band: "high" } },
  website: A_URL,
  bookingRating: { value: 9.6, count: 49, scale: 10, url: B_URL, at: now.toISOString(), via: "page" },
  airbnbRating: { value: 4.9, count: 8, scale: 5, url: A_URL, at: now.toISOString(), via: "page" },
};
expect(bookingRatingForSite(raw, now)?.url === `${B_URL}#tab-reviews`, `⑦ Booking-link: ${bookingRatingForSite(raw, now)?.url}`);
expect(airbnbRatingForSite(raw, now)?.url === `${A_URL}/reviews`, `⑦ Airbnb-link: ${airbnbRatingForSite(raw, now)?.url}`);

// ⑧ due
expect(!readingDue("booking", { ...raw, bookingReviews: [] }, now), "⑧ friss olvasás esedékesnek látszik");
expect(readingDue("booking", raw, now), "⑧ a vélemények tárolása előtti, pontszámos olvasás nem esedékes (tulaj 12-16: egyszer újraolvasandó)");
expect(!readingDue("booking", { ...raw, bookingRating: { ...raw.bookingRating, value: null, count: null, miss: "identity" } }, now), "⑧ friss, bukott olvasás vélemény-mező nélkül esedékes");
expect(readingDue("booking", { ...raw, bookingRating: { ...raw.bookingRating, at: "2026-01-01T00:00:00Z" } }, now), "⑧ régi olvasás nem esedékes");
expect(readingDue("booking", { ...raw, bookingRating: { ...raw.bookingRating, url: "https://www.booking.com/hotel/hu/masik.html" } }, now), "⑧ más hirdetés olvasása nem esedékes");
// ⑨ a register country reads the search's Booking hit too (coordinator 12-16); elsewhere only the sitemap hit
const hit = { portalSearch: { hits: [{ portal: "booking", url: "https://www.booking.com/hotel/pt/casa-papoilas.pt-pt.html", band: "medium" }] } };
expect(leadListingUrl("booking", { country: "PT", ...hit }) === "https://www.booking.com/hotel/pt/casa-papoilas.pt-pt.html", "⑨ PT: a keresési Booking-találat nem olvasandó");
expect(leadListingUrl("booking", { country: "HU", ...hit }) === null, "⑨ HU: a keresési találat olvasandó lett (nincs regisztere)");
expect(leadListingUrl("booking", { country: "PT", portalSearch: { hits: [{ portal: "booking", url: "https://www.booking.com/searchresults.html?ss=x", band: "high" }] } }) === null, "⑨ PT: kereső-oldal olvasandó lett");
expect(leadListingUrl("booking", { country: "PT", portalSearch: { hits: [{ portal: "booking", url: "https://www.booking.com/hotel/pt/x.html", band: "weak" }] } }) === null, "⑨ PT: gyenge találat olvasandó lett");

// ⑩ Booking's own name lookup (coordinator 12-16: the page without a search engine) — the coordinate is the identity
{
  const { parseAutocomplete, pickSuggestion, pageOfCards, suggestDue } = await import("../src/scraper/bookingSuggest.js");
  const ans = { data: { autoCompleteSuggestions: { results: [
    { destination: { destId: "472328", destType: "HOTEL", countryCode: "pt", latitude: 37.46695, longitude: -8.73142 }, displayInfo: { title: "Monte da Choça", subTitle: "São Teotónio" } },
    { destination: { destId: "-2167", destType: "CITY", countryCode: "pt", latitude: 37.5, longitude: -8.7 }, displayInfo: { title: "Odemira" } },
    { destination: { destId: "999", destType: "HOTEL", countryCode: "pt", latitude: 38.7, longitude: -9.1 }, displayInfo: { title: "Monte da Choça Lisboa" } },
  ] } } };
  const sugs = parseAutocomplete(ans);
  expect(sugs.length === 2 && sugs.every((x) => x.countryCode === "PT"), `⑩ a kiegészítő szállásai rosszul olvasva: ${sugs.length}`);
  const lead = { name: "Monte da Choça", lat: 37.46697, lng: -8.73140, country: "PT" };
  expect(pickSuggestion(lead, sugs)?.s.destId === "472328", "⑩ a lead helyén álló szállás nem lett kiválasztva");
  expect(pickSuggestion({ ...lead, lat: 37.6, lng: -8.6 }, sugs) === null, "⑩ 17 km-re álló azonos nevű szállás elfogadva");
  expect(pickSuggestion({ ...lead, name: "Casa Azul" }, sugs) === null, "⑩ a szomszédos, más nevű szállás elfogadva");
  expect(pickSuggestion({ ...lead, lat: null }, sugs) === null, "⑩ koordináta nélkül elfogadva");
  expect(pickSuggestion({ ...lead, country: "ES" }, sugs) === null, "⑩ más ország szállása elfogadva");
  const twin = [...sugs, { ...sugs[0]!, destId: "472329" }];
  expect(pickSuggestion(lead, twin) === null, "⑩ két jelölt a lead helyén — kétes, mégis választott");
  const cards = [
    { title: "Monte da Choça", href: "https://www.booking.com/hotel/pt/monte-da-choassa.en-gb.html?aid=1&dest_id=472328" },
    { title: "Casa Alentejana", href: "https://www.booking.com/hotel/pt/casa-alentejana.en-gb.html" },
  ];
  expect(pageOfCards(cards, "Monte da Choça") === "https://www.booking.com/hotel/pt/monte-da-choassa.html", `⑩ a lista kártyájából rossz oldal: ${pageOfCards(cards, "Monte da Choça")}`);
  expect(pageOfCards(cards.slice(1), "Monte da Choça") === null, "⑩ más nevű kártya oldala elfogadva");
  expect(leadListingUrl("booking", { portalSuggest: { booking: { url: "https://www.booking.com/hotel/pt/monte-da-choassa.html" }, at: now.toISOString() } }) === "https://www.booking.com/hotel/pt/monte-da-choassa.html", "⑩ a kiegészítő oldala nem olvasandó");
  expect(!suggestDue({ portalSuggest: { booking: null, at: now.toISOString() } }, now) && suggestDue({}, now), "⑩ esedékesség rossz");
}

// ⑪ the work list (12-18, measured live: a fixed LIMIT × 4 row window held 1174 not-due rows of 1200, the reader read 0–3
// pages a run while 5748 leads were due): rows are taken page by page until LIMIT due pages, and in a register country a
// lead without an e-mail comes first within its priority (its page's licence number is its contact source)
{
  const src = readFileSync("scripts/portal-page-read.mts", "utf8");
  expect(/for \(let offset = 0; pages < LIMIT; offset \+= BATCH\)/.test(src) && /limit \$\{batch\} offset \$\{offset\}/.test(src), "⑪ a munkalista fix ablakból jön (nem lapoz az esedékes oldalakig)");
  expect(!/limit \$\{LIMIT \* 4\}/.test(src), "⑪ a fix LIMIT × 4 ablak visszakerült");
  expect(/btrim\(coalesce\(l\.raw->>'email', ''\)\) = '' then 0 else 1 end/.test(src), "⑪ a regiszteres ország e-mail nélküli leadje nem kerül előre");
}

if (SELF_TEST) {
  const caught = fails.some((f) => f.includes("PIROS KONTROLL"));
  console.log(caught ? "✅ PIROS KONTROLL: az idegen tétel-kulcsú lapot az azonosság elutasította" : "⛔ PIROS KONTROLL: az idegen lap átment");
  process.exit(caught ? 0 : 1);
}
if (fails.length) {
  console.log(`⛔ ${fails.length} hiba:\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log("✅ portál-oldal olvasó: elemzés, azonosság, fal, képsorrend, CDN, vélemény-linkek, esedékesség, munkalista");
