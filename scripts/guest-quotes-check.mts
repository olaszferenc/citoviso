// ŐR: vendég-idézetek a „Vendégek véleménye” kártyában — a befagyasztott terv szerint, mind a sablonon.
//
// A TERV (tulaj 12-14, assets/design-refs/console/vendeg-idezetek/README.md): B lapozós sor + Kártya kiemelés, vegyes
// forrás. A MEGKERESÉS TERVÉN (mock) a Booking / Airbnb vendég szó szerint áll, ha az oldal-olvasó az igazolt hirdetésről
// eltárolta a véleményeit (tulaj 12-16, ADR-0614 kiegészítés); a többi forrás MINTA-jelölt, a Google-é mindig — a szállás
// valódi Google-szövege a terven SOHA. Az előfizető oldalán minden forrás szó szerint (a Google-é 30 napos szabállyal).
//
// Amit mér:
//   ① a válogató: csak pozitív (≥ 4/5, ≥ 8/10, pontszám nélkül soha); forrásonként ≤ 2, egyetlen forrásnál ≤ 3;
//      összesen ≤ 6; forráson belül a legfrissebb elöl; a források váltakoznak; a rövidítés „[…]”-val jelölt;
//   ② mock, minden sablonon: a tárolt VALÓDI szöveg nem jelenik meg, a kártyák mintaként jelöltek (pill + jegyzet);
//      csak Google → 3 kártya; Google + Booking → 4, váltakozva; a linkek új lapon, noopener nofollow, a Booking-link
//      viszi a mobil vélemény-horgonyt;
//   ③ előfizetői lap: a valódi szöveg szó szerint, Minta-jel nélkül, keresztnév · hónap; idézet nélkül nincs sor és
//      nincs kiemelés (a kártya a régi);
//   ④ a tárolt adat: a 30 napnál régebbi Google-készlet kiesik; Booking-vélemény csak igazolt Booking-pontszám mellett;
//   ⑤ mock, valódi portál-vélemény: a Booking / Airbnb idézet szó szerint, Minta-jel nélkül, elöl; a Google minta marad;
//      a kártyán nem álló forrás valódi idézete nem jelenik meg; csak negatív portál-vélemény → a forrás mintája marad;
//   ⑥ az olvasó: a Booking-oldal featuredReviews-a (pont, dátum, név, ország, nyelv, a pozitív szöveg) — a kisebb
//      oldal-változaton a kártyák (név, zászló, szöveg; „...” → „[…]”), pont nélkül csak ≥ 8/10-es szállás-pont mellett, a
//      kártyán saját pont nélkül; az Airbnb saját
//      vélemény-válaszának EREDETI szövege (a gépi fordítás soha); tárolás csak igazolt, nem egység-oldalról.
//
//   npx tsx scripts/guest-quotes-check.mts              # zöld futás
//   npx tsx scripts/guest-quotes-check.mts --self-test  # PIROS kontroll: a mock a valódi idézeteket kapja

import type { Recipe, SiteData } from "../src/engine/recipe.js";
import { renderSite } from "../src/engine/render.js";
import { TEMPLATES } from "../src/engine/templates.js";
import { type GuestQuote, pickGuestQuotes, shortenQuote } from "../src/engine/guestQuotes.js";
import { moduleSectionGroups } from "../src/engine/moduleSections.js";
import { guestQuotesFromRaw } from "../src/reviews/guestQuotes.js";
import { parseAirbnbReviews, parseBookingReviews, portalGuestQuotes, storedReviews, type PageReading } from "../src/scraper/portalPageRead.js";

const SELF_TEST = process.argv.includes("--self-test");
const G_URL = "https://search.google.com/local/reviews?placeid=ChIJguest-quotes-check";
const B_URL = "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.html#tab-reviews";
const PHOTO = (i: number) => ({ url: `https://guest-quotes.test/p${i}.png`, alt: `fotó ${i}`, provenance: "owner" as const });
const REAL = "Valódi vendégszöveg a kertről és a csendről, amit a mock soha nem mutathat meg.";

const q = (source: GuestQuote["source"], rating: number, at: string, text = `${source} ${at} — elég hosszú szöveg a vendégtől.`): GuestQuote => ({
  source, rating, at, text, scale: source === "booking" ? 10 : 5, url: source === "booking" ? B_URL : G_URL, author: "Anna Kovács",
});

const fails: string[] = [];
const expect = (ok: boolean, msg: string): void => {
  if (!ok) fails.push(msg);
};

// ① the picking rule
{
  const g = [q("google", 5, "2026-01-01"), q("google", 4, "2026-03-01"), q("google", 5, "2026-02-01"), q("google", 5, "2026-04-01"), q("google", 3, "2026-05-01")];
  const one = pickGuestQuotes(g);
  expect(one.length === 3, `① egy forrás: ${one.length} kártya — 3 kell`);
  expect(one.map((x) => x.at).join() === "2026-04-01,2026-03-01,2026-02-01", `① a legfrissebb pozitív elöl, a 3/5 kiesik: ${one.map((x) => x.at).join()}`);
  const b = [q("booking", 9, "2026-06-01"), q("booking", 7, "2026-07-01"), q("booking", 8, "2026-05-01"), q("booking", 10, "2026-01-01")];
  const a = [q("airbnb", 5, "2026-02-01"), q("airbnb", 5, "2026-01-01"), q("airbnb", 4, "2025-01-01")];
  const mix = pickGuestQuotes([...g, ...b, ...a]);
  expect(mix.length === 6, `① három forrás: ${mix.length} kártya — 6 kell`);
  expect(mix.map((x) => x.source[0]).join("") === "bgabga", `① váltakozás, a legfrissebb forrás elöl: ${mix.map((x) => x.source[0]).join("")}`);
  expect(!mix.some((x) => x.source === "booking" && (x.rating ?? 0) < 8), "① 8/10 alatti Booking-vélemény a sorban");
  const noScore = pickGuestQuotes([{ ...q("google", 5, "2026-01-01"), rating: undefined }]);
  expect(noScore.length === 0, "① pontszám nélküli vélemény a sorban (nem igazolhatóan pozitív)");
  expect(pickGuestQuotes([q("google", 5, "2026-01-01", "Szuper!")]).length === 0, "① a 30 karakternél rövidebb szöveg a sorban");
  const long = "szó ".repeat(120).trim();
  const cut = shortenQuote(long);
  expect(cut.endsWith(" […]") && long.startsWith(cut.slice(0, -4)), "① a rövidítés nem szó szerinti eleje + „[…]”");
  expect(shortenQuote("Rövid, pontos szöveg.") === "Rövid, pontos szöveg.", "① a rövid szöveg nem szó szerint maradt");
}

// ②–③ rendered, every template
const base: SiteData = {
  name: "Nyugalom Vendégház",
  tagline: "Csend a domb alatt",
  intro: "Csendes utca végén álló vendégház, saját udvarral és árnyas kerttel.",
  highlights: ["Saját parkoló az udvarban"],
  photos: [0, 1, 2, 3, 4, 5].map(PHOTO),
  stats: [{ value: "4,6", label: "Google-értékelés · 82 vélemény", icon: "star" }],
  rating: { value: 4.6, count: 82, url: G_URL },
  contact: { email: "a@b.hu", phone: "+36 30 111 2222", address: "Fő utca 12." },
} as SiteData;
const realQuotes: GuestQuote[] = [{ ...q("google", 5, "2026-11-10", REAL), author: "Sándor Kiss" }];
const recipe = (t: string): Recipe => ({ template: t, skin: "", archetype: "", sections: [] });
const section = (html: string): string => /<section[^>]*data-cit-module="reviews-pending"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
const cards = (s: string): string[] => s.match(/<figure class="cit-gq__q[\s\S]*?<\/figure>/g) ?? [];

let rendered = 0;
let aTemplate = "";
for (const t of Object.keys(TEMPLATES)) {
  // ② mock: the stored real words are on the data, the plan must still show samples only
  const mockG = renderSite(recipe(t), { ...base, guestQuotes: realQuotes }, { phase: "mock" });
  const sec = section(mockG);
  if (!sec) continue; // the template shows real first-party reviews elsewhere — no pending card to judge
  rendered++;
  aTemplate ||= t;
  let mockSec = sec;
  if (SELF_TEST) {
    // PIROS KONTROLL: what a mock would show if the phase rule were dropped — the real quotes.
    const { groups } = moduleSectionGroups({ ...base, guestQuotes: realQuotes }, { demo: true, sampleQuotes: false });
    mockSec = groups.trust ?? "";
  }
  expect(!mockSec.includes(REAL.slice(0, 30)), `${t} (mock): a szállás VALÓDI idézete a megkeresés tervén`);
  const mc = cards(mockSec);
  expect(mc.length === 3, `${t} (mock, csak Google): ${mc.length} kártya — 3 kell`);
  expect(mc.every((c) => c.includes("cit-gq__q--sample") && c.includes("cit-modsec__minta")), `${t} (mock): Minta-jel nélküli idézet-kártya`);
  expect(mockSec.includes("cit-rvc--quotes"), `${t} (mock): a kártya kiemelés nélkül`);
  for (const a of mockSec.match(/<figure class="cit-gq__q[\s\S]*?<\/figure>/g)?.join("").match(/<a [^>]*>/g) ?? []) {
    expect(a.includes(`target="_blank"`) && a.includes(`rel="noopener nofollow"`), `${t} (mock): idézet-link új lap / noopener nofollow nélkül`);
  }
  if (SELF_TEST) continue;

  const mockGB = section(renderSite(recipe(t), { ...base, bookingRating: { value: 9.4, count: 46, url: B_URL } }, { phase: "mock" }));
  const order = cards(mockGB).map((c) => /data-cit-quote="(\w)/.exec(c)?.[1] ?? "?").join("");
  expect(/^(gbgb|bgbg)$/.test(order), `${t} (mock, Google + Booking): ${order} — 4 kártya váltakozva kell`);
  for (const c of cards(mockGB).filter((c) => c.includes(`data-cit-quote="booking"`))) {
    expect(c.includes(`data-cit-mobile-href="https://www.booking.com/hotel/hu/nyugalom-vendeghaz.html#reviews-block-mobile"`), `${t} (mock): Booking-idézet mobil horgony nélkül`);
  }

  const mockGBA = section(renderSite(recipe(t), {
    ...base,
    bookingRating: { value: 9.4, count: 46, url: B_URL },
    airbnbRating: { value: 4.9, count: 30, url: "https://www.airbnb.com/rooms/123/reviews" },
  }, { phase: "mock" }));
  const order3 = cards(mockGBA).map((c) => /data-cit-quote="(\w)/.exec(c)?.[1] ?? "?").join("");
  expect(order3.length === 6 && new Set(order3.slice(0, 3)).size === 3 && order3.slice(0, 3) === order3.slice(3), `${t} (mock, mindhárom): ${order3} — 6 kártya váltakozva kell`);

  // ⑤ mock with the stored Booking / Airbnb guests (owner 12-16): real portal words verbatim, Google still a sample
  const A_URL = "https://www.airbnb.com/rooms/123/reviews";
  const BK_REAL = "Valódi Booking-vendég szövege a reggeliről és a csendes kertről, szó szerint.";
  const AB_REAL = "Real Airbnb guest words about the terrace and the quiet street, verbatim.";
  const portalQuotes: GuestQuote[] = [
    { source: "booking", scale: 10, rating: 10, text: BK_REAL, author: "Orsolya", at: "2025-06-01T00:00:00Z", url: B_URL },
    { source: "booking", scale: 10, rating: 9, text: `${BK_REAL} Második.`, author: "Edina", at: "2025-05-01T00:00:00Z", url: B_URL },
    { source: "booking", scale: 10, rating: 6, text: `${BK_REAL} Negatív.`, author: "Gábor", at: "2025-07-01T00:00:00Z", url: B_URL },
    { source: "airbnb", scale: 5, rating: 5, text: AB_REAL, author: "Rafa", at: "2025-09-06T00:00:00Z", url: A_URL },
  ];
  const withPortal = { ...base, bookingRating: { value: 9.4, count: 46, url: B_URL }, airbnbRating: { value: 4.9, count: 30, url: A_URL }, guestQuotes: realQuotes, portalQuotes };
  const mockReal = section(renderSite(recipe(t), withPortal, { phase: "mock" }));
  const rc = cards(mockReal);
  const realCards = rc.filter((c) => !c.includes("cit-gq__q--sample"));
  expect(rc.length === 5, `${t} (mock, valódi portál): ${rc.length} kártya — 5 kell (2 Booking + 1 Airbnb valódi, 2 Google-minta)`);
  expect(realCards.length === 3 && realCards.some((c) => c.includes(BK_REAL)) && realCards.some((c) => c.includes(AB_REAL)), `${t} (mock, valódi portál): a Booking / Airbnb vendég szövege nem szó szerint áll (${realCards.length} valódi kártya)`);
  expect(!realCards.some((c) => c.includes("cit-modsec__minta")), `${t} (mock, valódi portál): Minta-jel a valódi idézeten`);
  expect(!rc.some((c) => c.includes("Negatív.")), `${t} (mock, valódi portál): a 8/10 alatti Booking-vélemény a sorban`);
  expect(rc.filter((c) => c.includes(`data-cit-quote="google"`)).every((c) => c.includes("cit-gq__q--sample")), `${t} (mock): valódi Google-idézet a terven`);
  expect(!mockReal.includes(REAL.slice(0, 30)), `${t} (mock, valódi portál): a szállás VALÓDI Google-idézete a megkeresés tervén`);
  expect(rc.slice(0, 2).every((c) => !c.includes("cit-gq__q--sample")), `${t} (mock, valódi portál): a valódi idézetek nem elöl állnak`);
  expect(realCards.some((c) => /<span>Orsolya · 2025\. június<\/span>/.test(c)), `${t} (mock, valódi portál): nem „keresztnév · hónap” az aláírás`);
  expect(realCards.filter((c) => c.includes(`data-cit-quote="airbnb"`)).every((c) => c.includes(`href="${A_URL}"`)), `${t} (mock): az Airbnb-idézet nem a hirdetés vélemény-oldalára mutat`);
  const noAb = cards(section(renderSite(recipe(t), { ...withPortal, airbnbRating: undefined }, { phase: "mock" })));
  expect(!noAb.some((c) => c.includes(AB_REAL)), `${t} (mock): Airbnb-idézet Airbnb-pontszám nélkül (a forrás nincs a kártyán)`);
  const onlyNeg = cards(section(renderSite(recipe(t), { ...withPortal, portalQuotes: [portalQuotes[2]!] }, { phase: "mock" })));
  expect(onlyNeg.filter((c) => c.includes(`data-cit-quote="booking"`)).every((c) => c.includes("cit-gq__q--sample")), `${t} (mock): csak negatív Booking-vélemény mellett nem a minta áll`);

  // ③ subscriber's page
  const live = { ...base, googleRating: { value: 4.6, count: 82, url: G_URL } } as SiteData;
  const liveSec = section(renderSite(recipe(t), { ...live, guestQuotes: realQuotes }, { phase: "live" }));
  const lc = cards(liveSec);
  expect(lc.length === 1 && lc[0]!.includes(REAL), `${t} (élő): a valódi idézet nem szó szerint áll a kártyában`);
  expect(!lc.some((c) => c.includes("cit-modsec__minta")), `${t} (élő): Minta-jel a valódi idézeten`);
  expect(lc.some((c) => /<span>Sándor · 2026\. november<\/span>/.test(c)), `${t} (élő): nem „keresztnév · hónap” az aláírás`);
  const bare = section(renderSite(recipe(t), live, { phase: "live" }));
  expect(!bare.includes("data-cit-quotes") && !bare.includes("cit-rvc--quotes"), `${t} (élő, idézet nélkül): idézet-sor vagy kiemelés`);
  const neg = section(renderSite(recipe(t), { ...live, guestQuotes: [q("google", 2, "2026-11-01", REAL)] }, { phase: "live" }));
  expect(!neg.includes("data-cit-quotes"), `${t} (élő): negatív vélemény a sorban`);
}
expect(rendered > 0, "egyetlen sablon sem renderelt „Vendégek véleménye” kártyát");

// ④ the stored readings
{
  const now = new Date("2026-12-14T12:00:00Z");
  const fresh = "2026-12-01T00:00:00Z";
  const raw = (fetchedAt: string): Record<string, unknown> => ({
    sourceRefs: { google_places: "ChIJx" },
    guestReviews: [{ source: "google_places", text: REAL, rating: 5, author: "Sándor Kiss", publishedAt: "2026-11-10", fetchedAt }],
    guestReviewsFetchedAt: fetchedAt,
    bookingReviews: [{ source: "booking.com", text: REAL, rating: 9, author: "Nóra", publishedAt: "2026-10-01", fetchedAt }],
  });
  expect(guestQuotesFromRaw(raw(fresh), now).filter((x) => x.source === "google").length === 1, "④ a friss Google-készlet nem jut a lapra");
  expect(guestQuotesFromRaw(raw("2026-11-01T00:00:00Z"), now).length === 0, "④ a 30 napnál régebbi Google-készlet a lapon");
  expect(!guestQuotesFromRaw(raw(fresh), now).some((x) => x.source === "booking"), "④ Booking-vélemény igazolt Booking-pontszám nélkül");
  const withBk = {
    ...raw(fresh),
    portalPresence: { booking: { url: "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.hu.html", band: "high" } },
    bookingRating: { value: 9.4, count: 46, scale: 10, url: "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.html", at: fresh, via: "page" },
  };
  const bq = guestQuotesFromRaw(withBk, now).find((x) => x.source === "booking");
  expect(bq?.url === B_URL && bq.scale === 10, "④ a Booking-vélemény nem a szállás Booking vélemény-oldalára mutat");
}

// ⑥ the reader: Booking featuredReviews, Airbnb's own reviews answer (original text), stored only off a proven page
{
  const fr = (id: number, score: number, positive: string | null, extra: Record<string, unknown> = {}) => ({
    __typename: "PropertyFeaturedReview", reviewId: id, reviewScore: score, reviewedDate: 1782923885,
    guestDetails: { username: "Orsolya", countryCode: "hu", anonymous: false },
    textDetails: { title: "Nagyszerű", positiveText: positive, negativeText: "Nem volt ilyen.", lang: "hu" }, ...extra,
  });
  const html = `<script type="application/json">{"x":{"featuredReviews":[{"__ref":"FeaturedReview:1"}]},` +
    `"y":{"featuredReviews":${JSON.stringify([fr(1, 9, "Rugalmas, a bőséges reggeli \"kérésre\" be volt készítve [a] hűtőbe."), fr(2, 10, null), fr(1, 9, "dupla"), fr(3, 10, "Csend.", { guestDetails: { username: "X", anonymous: true, countryCode: "de" } })])}}}</script>`;
  const br = parseBookingReviews(html);
  expect(br.length === 2, `⑥ Booking: ${br.length} vélemény — 2 kell (szöveg nélküli és ismételt kiesik)`);
  expect(br[0]?.text === 'Rugalmas, a bőséges reggeli "kérésre" be volt készítve [a] hűtőbe.' && br[0].rating === 9 && br[0].author === "Orsolya" && br[0].country === "hu" && br[0].lang === "hu" && br[0].at === "2026-07-01T16:38:05.000Z", `⑥ Booking: a vélemény mezői hibásak: ${JSON.stringify(br[0])}`);
  expect(br[1]?.author === undefined && br[1]?.country === "de", "⑥ Booking: névtelen vendég neve a tárolt véleményben");
  const gql = { data: { presentation: { stayProductDetailPage: { reviews: { reviews: [
    { comments: "Fin de semana marabilloso,<br/>esta casa está perfectamente equipada.", language: "gl", createdAt: "2026-09-06T13:57:21Z", rating: 5, reviewer: { firstName: "Rafa", deleted: false },
      localizedReview: { comments: "Csodálatos hétvége, ez a ház tökéletesen fel van szerelve." } },
    { comments: "", rating: 5 },
  ] } } } } };
  const ar = parseAirbnbReviews(gql);
  expect(ar.length === 1 && ar[0]!.text === "Fin de semana marabilloso, esta casa está perfectamente equipada." && ar[0]!.lang === "gl" && ar[0]!.author === "Rafa" && ar[0]!.rating === 5, `⑥ Airbnb: nem az eredeti szöveg / mezők: ${JSON.stringify(ar)}`);
  expect(!JSON.stringify(ar).includes("Csodálatos"), "⑥ Airbnb: a gépi fordítás került a tárolt véleménybe");
  const page = { reviews: br } as unknown as PageReading;
  const at = new Date("2026-12-16T10:00:00Z");
  expect(storedReviews("booking", page, { ok: true }, at).length === 2, "⑥ igazolt oldal véleményei nem tárolódnak");
  expect(storedReviews("booking", page, { ok: false }, at).length === 0, "⑥ azonosság-bukásnál vélemény tárolódik");
  expect(storedReviews("booking", page, { ok: true, unit: true }, at).length === 0, "⑥ egység-oldal véleményei tárolódnak");
  const rawOk = {
    portalPresence: { booking: { url: "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.hu.html", band: "high" } },
    bookingRating: { value: 9.4, count: 46, scale: 10, url: "https://www.booking.com/hotel/hu/nyugalom-vendeghaz.html", at: "2026-12-10T00:00:00Z", via: "page" },
    bookingReviews: storedReviews("booking", page, { ok: true }, at),
  };
  expect(portalGuestQuotes(rawOk, at).length === 2, "⑥ a tárolt Booking-vélemények nem jutnak a tervre");
  // the smaller page variant: only the rendered cards (Booking's own „guests loved” pick, no score, no date)
  const cardHtml = (name: string, flag: string, text: string) =>
    `<div data-testid="featuredreview"><div data-testid="featuredreview-avatar"><h4>${name}</h4><img src="https://t-cf.bstatic.com/images-flags/${flag}.png"><span>X</span></div>` +
    `<div data-testid="featuredreview-text"><div><blockquote class="b"><span>„</span><span>${text}</span><span>”</span></blockquote></div></div></div>`;
  const cards2 = parseBookingReviews(cardHtml("Nikoletta", "Hu", "Nagyon jó helyen van, a tó közelében. Jól megközelíthető.") +
    cardHtml("Dóra", "De", "Kedves és segítőkész volt a szállásadó, a reggeli mivel nem voltunk sokan mellette egy étteremben volt,..."));
  expect(cards2.length === 2 && cards2[0]!.author === "Nikoletta" && cards2[0]!.country === "hu" && cards2[0]!.rating === undefined && cards2[0]!.curated === true, `⑥ Booking-kártyák: ${JSON.stringify(cards2[0])}`);
  expect(cards2[1]?.text === "Kedves és segítőkész volt a szállásadó, a reggeli mivel nem voltunk sokan mellette egy étteremben volt […]", `⑥ Booking-kártya vágása nem „[…]”: ${cards2[1]?.text}`);
  const rawCards = { ...rawOk, bookingReviews: storedReviews("booking", { reviews: cards2 } as unknown as PageReading, { ok: true }, at) };
  expect(portalGuestQuotes(rawCards, at).length === 2, "⑥ a Booking saját válogatása (pont nélkül) ≥ 8/10 mellett nem jut a tervre");
  expect(portalGuestQuotes({ ...rawCards, bookingRating: { ...rawOk.bookingRating, value: 7.6 } }, at).length === 0, "⑥ pont nélküli Booking-vélemény 8/10 alatti szállás-pont mellett a tervre jut");
  expect(portalGuestQuotes({ ...rawCards, bookingReviews: [{ source: "booking.com", text: "Pont és válogatás-jel nélküli vélemény a szállásról.", fetchedAt: at.toISOString() }] }, at).length === 0, "⑥ pont nélküli, nem válogatott vélemény a tervre jut");
  const curatedRow = section(renderSite(recipe(aTemplate), { ...base, bookingRating: { value: 9.4, count: 46, url: B_URL }, portalQuotes: portalGuestQuotes(rawCards, at) }, { phase: "mock" }));
  const cc = cards(curatedRow).filter((c) => c.includes("Nikoletta"));
  expect(cc.length === 1 && !cc[0]!.includes("cit-gq__score"), "⑥ a pont nélküli válogatott idézet kártyáján kitalált pont áll (vagy nincs a sorban)");
  expect(portalGuestQuotes({ ...rawOk, bookingRating: { ...rawOk.bookingRating, url: "https://www.booking.com/hotel/hu/masik-haz.html" } }, at).length === 0, "⑥ másik hirdetés pontszáma mellett a vélemények a tervre jutnak");
}

if (SELF_TEST) {
  const caught = fails.filter((f) => f.includes("VALÓDI idézete")).length;
  const ok = rendered > 0 && caught === rendered;
  console.log(ok ? `✅ PIROS KONTROLL: a valódi idézetet a mockon mind a ${caught} sablonon elkapta` : `⛔ PIROS KONTROLL: ${caught}/${rendered} bukás`);
  process.exit(ok ? 0 : 1);
}
if (fails.length) {
  console.log(`⛔ ${fails.length} hiba:\n  ` + fails.slice(0, 40).join("\n  "));
  process.exit(1);
}
console.log(`✅ vendég-idézetek a befagyasztott terv szerint: ${rendered} sablon (terv: Google = MINTA, Booking / Airbnb szó szerint ha tárolt; élő = szó szerinti) + válogató + olvasó + tárolt adat`);
process.exit(0);
