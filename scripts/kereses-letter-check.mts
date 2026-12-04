// KAPU — a „C” portálos levél (body_style `kereses`, tulaj 2026-12-03) és a jóváhagyó lap portál-jelölése.
//
//   ① jogosultság: csak Google-motoros, első háromban portált mutató, saját oldal által meg nem előzött mérés
//      (Brave → nem, 4. hely → nem, saját oldal előzi → nem, nincs mérés → nem)
//   ② a bekezdés PONTOS szövege mindhárom portálra, 1. és 2. helyre (a tulaj szövege, ragokkal)
//   ③ szám-mondat: < 3 vagy hiányzó → kimarad; ≥ 3 → benne; garancia: bármelyik 0 / hiányzik → kimarad
//   ④ a tulaj levele: csak a p2 más (köszönés, horog, ár, „nem Ön a gazda” változatlan); a §C-kapu átengedi;
//      §I — a HTML minden mondata a kapuzott szövegben van, a Cornell-szavak a kutatásra linkelnek
//   ⑤ portál-jelvény: weak nem jelenik meg; confirmed/strong/medium igen, URL csak http(s); Google-sorrend csak
//      google motorból
// Olvas (ország-tábla), nem ír.
//
//   npx tsx scripts/kereses-letter-check.mts

process.env.OUTREACH_FOLLOWUP_SENDER_NAME ||= "Teszt Feladó";

const { clientGuestsSentence, guaranteeSentence, ownerLetter, searchParagraph, CORNELL_BILLBOARD_URL } = await import("../src/outreach/experimentCopy.js");
const { searchOfRaw } = await import("../src/outreach/searchProof.js");
const { portalMarksOf, serpMarkOf, safeHttpUrl } = await import("../src/console/portalMark.js");
const { renderDraft } = await import("../src/outreach/draft.js");
const { buildOutreachEmail } = await import("../src/email/outreachEmail.js");
const { checkOutreachDraft } = await import("../src/outreach/outreachCheck.js");
const { loadPricing } = await import("../src/pricing.js");
const { prepareMailLang } = await import("../src/i18n/mail.js");
const { refreshCountries } = await import("../src/country.js");
const { db } = await import("../src/db/client.js");

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${detail === undefined ? "" : `\n      ${JSON.stringify(detail).slice(0, 900)}`}`);
  }
}

type Serp = { engine: "google" | "brave"; query: string; top: string[]; firstBig: { portal: "booking" | "szallas" | "airbnb"; rank: number } | null; ownRank: number | null };
const rawOf = (serp: Serp | null) => ({ portalSearch: serp ? { at: "2026-12-03", backend: "browser", hits: [], serp } : undefined });
const g = (portal: "booking" | "szallas" | "airbnb", rank: number, ownRank: number | null = null): Serp => ({
  engine: "google",
  query: "Rozé Fogadó Tihany",
  top: [],
  firstBig: { portal, rank },
  ownRank,
});

console.log("① jogosultság");
check("Google, Booking az 1. → jogosult", JSON.stringify(searchOfRaw(rawOf(g("booking", 1)))) === JSON.stringify({ portal: "booking", rank: 1, query: "Rozé Fogadó Tihany" }));
check("Google, 3. hely → jogosult", searchOfRaw(rawOf(g("szallas", 3)))?.rank === 3);
check("Brave → NEM", searchOfRaw(rawOf({ ...g("booking", 1), engine: "brave" })) === null);
check("4. hely → NEM", searchOfRaw(rawOf(g("booking", 4))) === null);
check("saját oldal előzi (1. a saját, 2. a portál) → NEM", searchOfRaw(rawOf(g("booking", 2, 1))) === null);
check("saját oldal utána (portál 1., saját 2.) → jogosult", searchOfRaw(rawOf(g("booking", 1, 2)))?.portal === "booking");
check("nincs mérés → NEM", searchOfRaw(rawOf(null)) === null && searchOfRaw(null) === null && searchOfRaw({}) === null);
check("nincs portál a lapon → NEM", searchOfRaw(rawOf({ ...g("booking", 1), firstBig: null })) === null);

console.log("② a bekezdés szövege");
await loadPricing();
await refreshCountries();
const lang = await prepareMailLang("hu");
const C = `A Cornell Egyetem kutatása szerint a közvetlenül foglalók 75%-a előtte egy foglalóoldalon nézte meg a szállást (${CORNELL_BILLBOARD_URL}).`;
const TAIL = "A saját honlappal erre a keresésre az Ön oldala is megjelenik, és aki ott foglal, az után nincs jutalék.";
const want = (first: string, loc: string): string =>
  `Kipróbáltam: ha ma valaki beírja a Google-be, hogy „Rozé Fogadó Tihany”, ${first}. Aki onnan foglal, annak a foglalása után Ön jutalékot fizet. ` +
  `Pedig a vendégek nagy része pont így keres: ${loc} kiválasztja a szállást, aztán a nevére rákeresve a saját oldalát keresi. ${C} ${TAIL}`;
const para = (portal: "booking" | "szallas" | "airbnb", rank: number, clientGuests: number | null = null, guarantee: { months: number; freeMonths: number } | null = null) =>
  searchParagraph(lang, { portal, rank, query: "Rozé Fogadó Tihany", clientGuests, guarantee });
const cases: [string, "booking" | "szallas" | "airbnb", number, string, string][] = [
  ["Booking 1.", "booking", 1, "az első találat a Booking", "a Bookingon"],
  ["Szállás.hu 1.", "szallas", 1, "az első találat a Szállás.hu", "a Szállás.hu-n"],
  ["Airbnb 1.", "airbnb", 1, "az első találat az Airbnb", "az Airbnb-n"],
  ["Booking 2.", "booking", 2, "az első találatok között a Booking áll", "a Bookingon"],
  ["Szállás.hu 3.", "szallas", 3, "az első találatok között a Szállás.hu áll", "a Szállás.hu-n"],
  ["Airbnb 2.", "airbnb", 2, "az első találatok között az Airbnb áll", "az Airbnb-n"],
];
for (const [name, portal, rank, first, loc] of cases) {
  const got = para(portal, rank);
  check(`pontos szöveg: ${name}`, got === want(first, loc), { got, want: want(first, loc) });
}

console.log("③ szám- és garancia-mondat");
const NUM = "Legutóbbi ügyfelünk honlapján az első hónapban 8 vendég küldött foglalási kérést.";
const GAR = "Ha 6 hónap alatt egyetlen vendég sem keresi meg a honlapján keresztül, a következő 6 hónapot mi álljuk.";
check("szám 8 → benne, a Cornell-mondat után", para("booking", 1, 8).includes(`${C} ${NUM} ${TAIL}`));
check("szám 2 → kimarad", !para("booking", 1, 2).includes("Legutóbbi ügyfelünk") && clientGuestsSentence(lang, 2) === "");
check("szám 3 → benne (a küszöb)", clientGuestsSentence(lang, 3).includes(" 3 vendég"));
check("szám hiányzik → kimarad", clientGuestsSentence(lang, null) === "" && clientGuestsSentence(lang, Number.NaN) === "");
check("garancia 6/6 → a bekezdés végén", para("booking", 1, null, { months: 6, freeMonths: 6 }).endsWith(`${TAIL} ${GAR}`));
check("garancia 0 hónap → kimarad", guaranteeSentence(lang, { months: 0, freeMonths: 6 }) === "");
check("garancia 0 ingyen → kimarad", guaranteeSentence(lang, { months: 6, freeMonths: 0 }) === "");
check("garancia nincs → kimarad", guaranteeSentence(lang, null) === "" && !para("booking", 1).includes("mi álljuk"));

console.log("④ a tulaj levele (csak a p2 más) + §C + §I");
const input = {
  leadName: "Rozé Fogadó",
  region: "Balaton-felvidék",
  qualification: null,
  segment: "nincs_honlap",
  rating: { value: 4.7, count: 91 },
  token: "abcdefghijklmnopqrstuvwx",
  lang,
  planCount: 1,
} as const;
const draft = renderDraft(input as Parameters<typeof renderDraft>[0]);
const today = ownerLetter(input as Parameters<typeof renderDraft>[0], draft, lang, "HU", "Tihany");
const search = { portal: "booking" as const, rank: 1, query: "Rozé Fogadó Tihany", clientGuests: 8, guarantee: { months: 6, freeMonths: 6 } };
const c = ownerLetter(input as Parameters<typeof renderDraft>[0], draft, lang, "HU", "Tihany", search);
check("mindkét levél összeáll", Boolean(today && c), { today: !!today, c: !!c });
if (today && c) {
  const keys = Object.keys(today.draft.parts) as (keyof typeof today.draft.parts)[];
  const diff = keys.filter((k) => JSON.stringify(today.draft.parts[k]) !== JSON.stringify(c.draft.parts[k]));
  check("csak a p2 különbözik", JSON.stringify(diff) === JSON.stringify(["p2"]), diff);
  check("a p2 a mért bekezdés", c.draft.parts.p2 === searchParagraph(lang, search));
  check("tárgy és feladó változatlan", c.draft.subject === today.draft.subject && c.fromName === today.fromName);
  const gate = checkOutreachDraft(c.draft, input.leadName, lang);
  check("§C-kapu: PASS", gate.verdict === "PASS", gate.reasons);
  const mail = buildOutreachEmail(c.draft, "teszt@example.com", { lang, heroShotPath: "assets/design-refs/console/outreach-mail/hero.png", openVia: "e", owner: c.layout, fromName: c.fromName, bodyStyle: "boxed" });
  const html = mail.html ?? "";
  const plain = (s: string) =>
    s
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ");
  const htmlText = plain(html);
  const sentences = c.draft.parts.p2.replace(` (${CORNELL_BILLBOARD_URL})`, "").split(/(?<=\.)\s+/);
  const missing = sentences.filter((x) => !htmlText.includes(x));
  check("§I: a p2 minden mondata a HTML-ben", missing.length === 0, missing);
  check("§I: a p2 a kapuzott szövegben (text)", mail.text.includes(c.draft.parts.p2.slice(0, 80)));
  check("a Cornell-szavak a kutatásra linkelnek", html.includes(`href="${CORNELL_BILLBOARD_URL}"`) && !htmlText.includes(`(${CORNELL_BILLBOARD_URL})`));
  check("a régi Cornell-bekezdés nincs a C levélben", !c.draft.body.includes("Tudta, hogy a vendégek többsége"));
}

console.log("⑤ portál-jelvény a jóváhagyó lapon");
const raw = {
  website: null,
  portalProfiles: [{ url: "https://www.szallas.hu/roze-fogado-tihany", portalHost: "szallas.hu", matchBand: "medium" }],
  listings: [{ url: "https://www.airbnb.com/rooms/1", verified: false }],
  portalPresence: { booking: { url: "https://www.booking.com/hotel/hu/roze.hu.html", band: "high", via: "sitemap", at: "x" } },
};
const marks = portalMarksOf(raw);
check("weak (nem igazolt Airbnb) nem jelenik meg", !marks.some((m) => m.portal === "airbnb"), marks);
check("Booking erős, Szállás.hu közepes, sorrendben", JSON.stringify(marks.map((m) => `${m.portal}:${m.strength}`)) === JSON.stringify(["booking:strong", "szallas:medium"]), marks);
check("a weboldal maga a Booking → biztos", portalMarksOf({ website: "https://www.booking.com/hotel/hu/x.html" })[0]?.strength === "confirmed");
check("nem http(s) URL nem kerül href-be", safeHttpUrl("javascript:alert(1)") === null && safeHttpUrl("https://booking.com/x") === "https://booking.com/x");
check("nincs jel → üres", portalMarksOf({}).length === 0 && portalMarksOf(null).length === 0);
check("Google-sorrend: google → látszik", JSON.stringify(serpMarkOf(rawOf(g("booking", 2)))) === JSON.stringify({ portal: "booking", rank: 2 }));
check("Google-sorrend: Brave → nem", serpMarkOf(rawOf({ ...g("booking", 1), engine: "brave" })) === null);
check("Google-sorrend: nincs portál → nem", serpMarkOf(rawOf({ ...g("booking", 1), firstBig: null })) === null);

await db.destroy();
// ⑥ THE APPROVAL PAGE'S „Levél” TAB = the letter the send builds (owner 12-04 13:06: the preview showed the OLD draft, and a
// Croatian letter's button / price box in Hungarian). The route builds it with buildOutgoingPreview — the owner's letter in
// the lead's language — never the old draft; and buildOutgoingPreview builds the owner's letter with the lead's language.
console.log("⑥ a jóváhagyó lap „Levél” előnézete = a kimenő levél");
{
  const { readFileSync } = await import("node:fs");
  const srv = readFileSync(new URL("../src/console/server.ts", import.meta.url), "utf8");
  const at = srv.indexOf("/email-preview$/i.exec(path)");
  const route = srv.slice(at, srv.indexOf("// GET /prospect/:id/hero.png", at));
  check("az előnézet útja a buildOutgoingPreview-t hívja, régi vázlatot (buildDraftForProspect / d.draft) nem renderel",
    at > 0 && /buildOutgoingPreview\(/.test(route) && !/buildDraftForProspect|buildOutreachEmail\(d\.draft/.test(route));
  const sb = readFileSync(new URL("../src/outreach/sendBatch.ts", import.meta.url), "utf8");
  const fn = sb.slice(sb.indexOf("export async function buildOutgoingPreview("), sb.indexOf("export async function sendOutreachMail("));
  check("a buildOutgoingPreview ugyanazt a változatot sorsolja (leadId) és ugyanazzal az összeállítóval és levél-opciókkal épít, mint a küldés",
    /assignVariants\(/.test(fn) && /leadId: p\.leadId/.test(fn) && /composeOutgoingLetter\(/.test(fn) && /outgoingMailOptions\(/.test(fn) && !/buildOutreachEmail\(d\.draft/.test(fn));
  const send = sb.slice(sb.indexOf("export async function sendOutreachMail("));
  check("a küldés is a lead saját sorsolásával (leadId), a közös összeállítóval és levél-opciókkal dolgozik",
    /leadId: p\.leadId/.test(send) && /composeOutgoingLetter\(d, p\.leadCity/.test(send) && /outgoingMailOptions\(d, composed/.test(send));
  check("az előnézet fejléce megnevezi a kimenő változatot", /Változat: \$\{escHtml\(variant\)\}/.test(srv));
  const { pickVariantFor } = await import("../src/outreach/experiment.js");
  const shares = { control: 0.7, kereses: 0.3 };
  const ids = Array.from({ length: 4000 }, (_, i) => `lead-${i}-${(i * 2654435761) % 1000003}`);
  const first = ids.map((id) => pickVariantFor(id, "body_style", shares, ["control", "kereses"]));
  const again = ids.map((id) => pickVariantFor(id, "body_style", shares, ["control", "kereses"]));
  const share = first.filter((k) => k === "kereses").length / ids.length;
  check("a lead változata determinisztikus (ugyanaz a lead → ugyanaz a változat)", first.every((k, i) => k === again[i]));
  check("a leadek között a nap arányában oszlik (30% ± 3 pont)", Math.abs(share - 0.3) < 0.03, share);
  check("nem alkalmazható változatot soha nem kap", ids.every((id) => pickVariantFor(id, "body_style", shares, ["control"]) === "control"));
}

console.log(failures ? `\n✗ ${failures} hiba` : "\n✓ minden rendben");
process.exit(failures ? 1 : 0);
