// ŐR: a Booking-pontszám a „Vendégek véleménye” kártyában — a jóváhagyott C változat szerint, mind a sablonon.
//
// A TERV (tulaj 2026-12-12, assets/design-refs/console/booking-ertekeles/): a Booking-pontszám a Google-szám mellé,
// UGYANABBA a kártyába; amelyiknek több értékelése van, az a fő szám, a másik egy kis linkes címke. Mindkét link új
// lapon, rel="noopener nofollow"; szöveges minősítés nincs, csak a szám.
//
// Amit ítél, minden sablonon (mock fázis):
//   ① Booking több értékeléssel → a Booking a fő szám („/ 10” + „vendég értékelte a Bookingon”), a Google a címkében;
//   ② Google több értékeléssel → a Google a fő szám, a Booking a címkében („Booking.com” + „/ 10”);
//   ③ mindkét esetben: a Booking-link PONTOSAN egyszer, a Google-vélemény link PONTOSAN egyszer (rating-once, ADR-0057 ②),
//      minden Booking-link target="_blank" + rel="noopener nofollow";
//   ④ a mock-küszöb alatti Booking-szám (7,6 / 10) NEM jelenik meg;
//   ⑤ Booking-szám nélkül a kártya bájtra a régi (a Google-kártya nem változott);
//   ⑥ A LINK A VÉLEMÉNYEKRE NYÍLIK (tulaj 12-14: „ha rákattint: tud nyitni mint a google értékelés?”, élőben mérve):
//      a kapu (bookingRatingForSite) a property-lap `#tab-reviews` horgonyát adja (asztali vélemény-panel), és minden
//      Booking-link `data-cit-mobile-href`-ben viszi a mobil lap `#reviews-block-mobile` horgonyát, a kártyában a cserélő
//      szkripttel (a Booking a mobil lapot böngésző-azonosító szerint adja).
//
//   ⑦ AIRBNB HARMADIK FORRÁSKÉNT (tulaj 12-14, B változat): a legtöbb értékelésű forrás a fő szám — az Airbnb fő számként
//      becsületes csillagokkal („4,9” + a ház csillagszabálya, mint a Google-nál) és „vendég értékelte az Airbnb-n” sorral; a többi forrás címkeként
//      EGY sorban (cit-rvc__pills); az Airbnb-link PONTOSAN egyszer, új lapon, noopener nofollow, a /reviews oldalra;
//      a mock-küszöb alatti Airbnb-szám (3,9 / 5) NEM jelenik meg.
//
//   npx tsx scripts/booking-rating-check.mts              # zöld futás
//   npx tsx scripts/booking-rating-check.mts --self-test  # PIROS kontroll: a Booking-link kétszer a lapon

import { bookingMobileReviewsUrl } from "../src/engine/moduleSections.js";
import { honestStars } from "../src/engine/rating.js";
import type { Recipe, SiteData } from "../src/engine/recipe.js";
import { bookingRatingForSite } from "../src/scraper/bookingRating.js";
import { airbnbRatingForSite } from "../src/scraper/portalPageRead.js";
import { renderSite } from "../src/engine/render.js";
import { TEMPLATES } from "../src/engine/templates.js";

const SELF_TEST = process.argv.includes("--self-test");

const G_URL = "https://search.google.com/local/reviews?placeid=ChIJbooking-rating-check";
const B_URL = "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.html#tab-reviews";
const B_MOBILE = "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.html#reviews-block-mobile";
const PHOTO = (i: number) => ({ url: `https://booking-rating.test/p${i}.png`, alt: `fotó ${i}`, provenance: "owner" as const });

const base: SiteData = {
  name: "Nyugalom Vendégház",
  tagline: "Csend a domb alatt",
  intro: "Csendes utca végén álló vendégház, saját udvarral és árnyas kerttel.",
  highlights: ["Saját parkoló az udvarban"],
  photos: [0, 1, 2, 3, 4, 5].map(PHOTO),
  stats: [{ value: "4,6", label: "Google-értékelés · 12 vélemény", icon: "star" }],
  rating: { value: 4.6, count: 12, url: G_URL },
  contact: { email: "a@b.hu", phone: "+36 30 111 2222", address: "Fő utca 12." },
} as SiteData;

const SUBJECTS = [
  { key: "booking-fő", d: { ...base, bookingRating: { value: 9.4, count: 46, url: B_URL } } as SiteData, bookingMain: true },
  // A template whose own section already states the Google number with its link (walk-through, gate-opening) gets the
  // Booking score alone in the card — the big number there, whatever the counts (the Google number is said once, above).
  { key: "google-fő", d: { ...base, bookingRating: { value: 9.4, count: 5, url: B_URL } } as SiteData, bookingMain: false },
];
const A_URL = "https://www.airbnb.com/rooms/49554406/reviews";
const THREE = [
  { key: "airbnb-fő", d: { ...base, bookingRating: { value: 9.4, count: 46, url: B_URL }, airbnbRating: { value: 4.9, count: 60, url: A_URL } } as SiteData, airbnbMain: true },
  { key: "booking-fő+airbnb", d: { ...base, bookingRating: { value: 9.4, count: 46, url: B_URL }, airbnbRating: { value: 4.9, count: 19, url: A_URL } } as SiteData, airbnbMain: false },
];
const AB_LOW = { ...base, airbnbRating: { value: 3.9, count: 60, url: A_URL } } as SiteData;
const LOW = { ...base, bookingRating: { value: 7.6, count: 46, url: B_URL } } as SiteData;

const recipe = (t: string): Recipe => ({ template: t, skin: "", archetype: "", sections: [] });
// A guest-quote card's „Teljes vélemény a …-on” link (owner 12-14, design-refs/console/vendeg-idezetek) attributes the
// quoted words, it does not restate the score — scripts/guest-quotes-check.mts guards those; the score's links are counted here.
const noScripts = (html: string): string =>
  html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<figure class="cit-gq__q[\s\S]*?<\/figure>/g, " ");
const hrefs = (html: string, url: string): number => noScripts(html).split(`href="${url.replace(/&/g, "&amp;")}"`).length - 1;
const card = (html: string): string => /<section[^>]*data-cit-module="reviews-pending"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";

const fails: string[] = [];
for (const t of Object.keys(TEMPLATES)) {
  for (const s of SUBJECTS) {
    let html = renderSite(recipe(t), s.d, { phase: "mock" });
    if (SELF_TEST) html = html.replace("</body>", `<a href="${B_URL}">x</a></body>`);
    const c = card(html);
    const nb = hrefs(html, B_URL);
    const ng = hrefs(html, G_URL);
    if (nb !== 1) fails.push(`${t} (${s.key}): ${nb}× a Booking-link — pontosan 1 kell`);
    if (ng !== 1) fails.push(`${t} (${s.key}): ${ng}× a Google-vélemény link — pontosan 1 kell`);
    if (!c.includes(`href="${B_URL}"`)) fails.push(`${t} (${s.key}): a Booking-link nem a „Vendégek véleménye” kártyában áll`);
    for (const a of noScripts(html).match(new RegExp(`<a [^>]*href="${B_URL.replace(/[.?]/g, "\\$&")}"[^>]*>`, "g")) ?? []) {
      if (!a.includes(`target="_blank"`) || !a.includes(`rel="noopener nofollow"`)) fails.push(`${t} (${s.key}): Booking-link új lap / noopener nofollow nélkül`);
    }
    // ⑥ the phone's anchor on every Booking link, and the script that swaps it in
    for (const a of noScripts(html).match(/<a [^>]*href="https:\/\/www\.booking\.com[^"]*"[^>]*>/g) ?? []) {
      if (!a.includes(`data-cit-mobile-href="${B_MOBILE}"`)) fails.push(`${t} (${s.key}): Booking-link mobil vélemény-horgony nélkül`);
    }
    if (!c.includes("<script data-cit-mobile-href>")) fails.push(`${t} (${s.key}): a mobil-horgony szkript hiányzik a kártyából`);
    const sc = noScripts(c); // the score's own links, without the quote cards
    const bookingBig = /class="cit-rvc__num">9,4<\/span><span class="cit-rvc__of">\/ 10/.test(sc);
    const googleInCard = sc.includes(`href="${G_URL}"`);
    if (!googleInCard && !bookingBig) fails.push(`${t} (${s.key}): a Google-szám a sablon saját szakaszában áll, a Booking nem fő szám a kártyában`);
    if (googleInCard && s.bookingMain !== bookingBig) fails.push(`${t} (${s.key}): a fő szám nem a több értékelésű forrás`);
    if (googleInCard && !s.bookingMain && !/class="cit-rvc__pill" href="https:\/\/www\.booking\.com/.test(sc)) fails.push(`${t} (${s.key}): a Booking-címke hiányzik`);
    // the score only (the review form below rates with its own labelled options)
    const score = /class="cit-rvc__score[\s\S]*?(?=class="cit-rvc__acts"|class="cit-rvc__wr"|<\/section>)/.exec(c)?.[0] ?? "";
    if (/Kiváló|Fantasztikus|Superb|Exceptional/i.test(score)) fails.push(`${t} (${s.key}): szöveges minősítés a kártyában`);
  }
  // ⑦ Airbnb as the third source
  for (const s of THREE) {
    const html = renderSite(recipe(t), s.d, { phase: "mock" });
    const c = card(html);
    const na = hrefs(html, A_URL);
    if (na !== 1) fails.push(`${t} (${s.key}): ${na}× az Airbnb-link — pontosan 1 kell`);
    if (hrefs(html, B_URL) !== 1) fails.push(`${t} (${s.key}): a Booking-link nem pontosan egyszer`);
    for (const a of noScripts(html).match(/<a [^>]*href="https:\/\/www\.airbnb\.com[^"]*"[^>]*>/g) ?? []) {
      if (!a.includes(`target="_blank"`) || !a.includes(`rel="noopener nofollow"`)) fails.push(`${t} (${s.key}): Airbnb-link új lap / noopener nofollow nélkül`);
    }
    const airbnbBig = new RegExp(
      `<span class="cit-rvc__logo">Airbnb</span><div class="cit-rvc__row"><span class="cit-rvc__num">4,9</span>` +
        `<span class="cit-rvc__stars"[^>]*>(?:<svg class="on"[^>]*>[\\s\\S]*?</svg>){${honestStars({ rating: { value: 4.9 } })}}</span>`,
    ).test(c);
    if (s.airbnbMain !== airbnbBig) fails.push(`${t} (${s.key}): az Airbnb ${s.airbnbMain ? "nem" : "mégis"} fő szám (csillaggal)`);
    if (s.airbnbMain && !c.includes("vendég értékelte az Airbnb-n")) fails.push(`${t} (${s.key}): a fő Airbnb-szám alól hiányzik a „vendég értékelte az Airbnb-n” sor`);
    if (!s.airbnbMain && !/class="cit-rvc__pill" href="https:\/\/www\.airbnb\.com[^>]*><span class="cit-rvc__logo">Airbnb<\/span><span class="cit-rvc__pv"><b>4,9<\/b> ★/.test(c)) fails.push(`${t} (${s.key}): az Airbnb-címke (csillaggal) hiányzik`);
    if (noScripts(c).includes(`href="${G_URL}"`) && !c.includes(`class="cit-rvc__pills"`)) fails.push(`${t} (${s.key}): a két címke nem egy sorban (cit-rvc__pills)`);
  }
  if (hrefs(renderSite(recipe(t), AB_LOW, { phase: "mock" }), A_URL) !== 0) fails.push(`${t}: a küszöb alatti Airbnb-szám (3,9 / 5) megjelent a mockon`);
  const low = renderSite(recipe(t), LOW, { phase: "mock" });
  if (hrefs(low, B_URL) !== 0) fails.push(`${t}: a küszöb alatti Booking-szám (7,6 / 10) megjelent a mockon`);
  if (card(low) !== card(renderSite(recipe(t), base, { phase: "mock" }))) fails.push(`${t}: Booking-szám nélkül a kártya megváltozott`);
}

// ⑥ the gate gives the reviews anchor, whatever language suffix / fragment the stored URL had
{
  const now = new Date();
  const raw = {
    portalPresence: { booking: { url: "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.hu.html", band: "high" } },
    bookingRating: { value: 9.4, count: 46, scale: 10, url: "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.html", at: now.toISOString(), via: "page" },
  };
  const g = bookingRatingForSite(raw, now);
  if (g?.url !== B_URL) fails.push(`kapu: a Booking-link nem a vélemény-horgony (${g?.url ?? "nincs"} ≠ ${B_URL})`);
  const ab = airbnbRatingForSite({
    portalPresence: { airbnb: { url: "https://www.airbnb.hu/rooms/49554406?source_impression_id=x", band: "high" } },
    airbnbRating: { value: 4.9, count: 19, scale: 5, url: "https://www.airbnb.com/rooms/49554406", at: now.toISOString(), via: "page" },
  }, now);
  if (ab?.url !== A_URL) fails.push(`kapu: az Airbnb-link nem a /reviews oldal (${ab?.url ?? "nincs"} ≠ ${A_URL})`);
  if (bookingMobileReviewsUrl(B_URL) !== B_MOBILE) fails.push(`mobil horgony: ${bookingMobileReviewsUrl(B_URL)} ≠ ${B_MOBILE}`);
}

if (SELF_TEST) {
  const caught = fails.filter((f) => f.includes("Booking-link —")).length;
  const ok = caught === Object.keys(TEMPLATES).length * SUBJECTS.length;
  console.log(ok ? `✅ PIROS KONTROLL: a kétszeres Booking-linket mind a ${caught} esetben elkapta` : `⛔ PIROS KONTROLL: csak ${caught} bukás`);
  process.exit(ok ? 0 : 1);
}
if (fails.length) {
  console.log(`⛔ ${fails.length} hiba:\n  ` + fails.join("\n  "));
  process.exit(1);
}
console.log(`✅ Booking + Airbnb pontszám a C/B változat szerint: ${Object.keys(TEMPLATES).length} sablon × ${SUBJECTS.length + THREE.length + 2} alany`);
process.exit(0);
