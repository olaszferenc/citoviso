// KAPU — a portálos levél (body_style `kereses`, a tulaj szó szerinti szövege, 2026-12-04, ADR-0566) és a jóváhagyó
// lap portál-jelölése.
//
//   ① célzás: „portal” kapcsolónál csak a nagy portálon közepes vagy erősebb jellel talált lead (weak → mai levél,
//      portál nélkül → mai levél); „all” kapcsolónál mindenki
//   ② a levél PONTOS szövege betűre (köszönés → aláírás), HU ár „Ft-tól”, külföldi pénzjellel „-tól”
//   ③ garancia: 6/3 → a „Kell garancia?” mondatok benne; bármelyik 0 / hiányzik → kimarad
//   ④ §C-kapu PASS; §I — a HTML minden bekezdése a kapuzott szövegben; a Cornell-szavak a kutatásra linkelnek; a mai
//      levél (portal nélkül) változatlan; tárgy és feladó változatlan
//   ⑤ portál-jelvény: weak nem jelenik meg; confirmed/strong/medium igen, URL csak http(s); Google-sorrend csak
//      google motorból
//   ⑦ minta / előnézet / dry-run (nem résztvevő): a célzott lead a portálos levelet kapja, rögzítés nélkül, a küldés képével
// Olvas (ország-tábla), nem ír.
//
//   npx tsx scripts/kereses-letter-check.mts

// The fixture HU lead's sender: the HU row's own name (owner 2026-12-06 — the owner's default no longer signs), via the ADR-0521 env override.
process.env.OUTREACH_FOLLOWUP_SENDER_NAME_HU = "Teszt Feladó";

const { guaranteeSentence, ownerLetter, portalParagraphs, portalPriceSentence, CORNELL_BILLBOARD_URL } = await import("../src/outreach/experimentCopy.js");
const { portalLetterEligible } = await import("../src/outreach/searchProof.js");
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

console.log("① célzás");
const strong = { portalPresence: { booking: { url: "https://www.booking.com/hotel/hu/roze.hu.html", band: "high", via: "sitemap", at: "x" } } };
const medium = { portalProfiles: [{ url: "https://www.szallas.hu/roze", portalHost: "szallas.hu", matchBand: "medium" }] };
const confirmed = { website: "https://www.airbnb.com/rooms/1" };
const searchHit = { portalSearch: { hits: [{ portal: "booking", url: "https://www.booking.com/hotel/hu/x.html", band: "medium" }] } };
const weak = { listings: [{ url: "https://www.airbnb.com/rooms/1", verified: false }], portalProfiles: [{ url: "https://www.szallas.hu/x", portalHost: "szallas.hu", matchBand: "low" }] };
check("Booking (sitemap, erős) → portálos levél", portalLetterEligible(strong, "portal"));
check("Szállás.hu profil, közepes → portálos levél", portalLetterEligible(medium, "portal"));
check("a weboldal maga Airbnb (biztos) → portálos levél", portalLetterEligible(confirmed, "portal"));
check("portál-keresés találat (közepes), Google-lap nélkül → portálos levél", portalLetterEligible(searchHit, "portal"));
check("weak portál → mai levél", !portalLetterEligible(weak, "portal"));
check("portál nélkül → mai levél", !portalLetterEligible({}, "portal") && !portalLetterEligible(null, "portal"));
check("„all” kapcsoló → portál nélkül is portálos levél", portalLetterEligible({}, "all") && portalLetterEligible(null, "all"));

console.log("② a levél pontos szövege");
await loadPricing();
await refreshCountries();
// The HU row's own name wins over the env (ADR-0521): the expected signature is whatever the country resolves to —
// a fixed fixture name cut the letter at „Tisztelt Roz” once the dev HU row got its name (12-07).
const { countrySenderName } = await import("../src/outreach/countrySender.js");
const SENDER = countrySenderName("HU");
if (!SENDER) throw new Error("a HU feladónév üres — a kapu nem tud mérni");
const lang = await prepareMailLang("hu");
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
const price = draft.parts.priceOffer;
const G63 = { months: 6, freeMonths: 3 };
const today = ownerLetter(input as Parameters<typeof renderDraft>[0], draft, lang, "HU", "Tihany");
const c = ownerLetter(input as Parameters<typeof renderDraft>[0], draft, lang, "HU", "Tihany", { guarantee: G63 });
const c0 = ownerLetter(input as Parameters<typeof renderDraft>[0], draft, lang, "HU", "Tihany", { guarantee: null });
check("a levelek összeállnak", Boolean(today && c && c0), { today: !!today, c: !!c, c0: !!c0 });
// THE OWNER'S TEXT, letter for letter (2026-12-04) — only the {…} slots filled. The plain text puts a blank line between
// the lines; the comparison ignores blank lines only.
const OWNER = (link: string, guarantee: boolean) =>
  [
    "Tisztelt Rozé Fogadó!",
    "Elkészítettem a szállása honlapját: teljesen működik, csak Ön látja, és telefonon is kipróbálhatja.",
    link,
    `Tudta, hogy a vendégek többsége a Bookingon talál rá egy szállásra, aztán megkeresi a saját honlapját is? A Cornell Egyetem kutatása szerint a közvetlenül foglalók 75%-a előtte egy foglalóoldalon nézte meg a szállást (${CORNELL_BILLBOARD_URL}).`,
    "Amit kínálunk: kész honlap + kiemelt Google-helyezés + online foglalás + összekötés a portálokkal.",
    "Az elmúlt hónap ügyféladatai alapján: a „szállásnév + település” keresésre első hely a Google-ben, és 1 hónap alatt 8 közvetlen megkeresés, illetve foglalás.",
    ...(guarantee ? ["Kell garancia? Ha 6 hónap alatt egyetlen vendég sem keresi meg a honlapján keresztül, a következő 3 hónapot mi álljuk."] : []),
    `Ha tetszik: havi ${price} Ft-tól, saját honlapcímmel.`,
    "Ha nem Ön a gazda, írjon vissza egy „nem”-et, és nem keresem többet.",
    "Üdvözlettel,",
    SENDER,
  ].join("\n");
const letterPart = (body: string): string => {
  const end = body.indexOf(`\n${SENDER}\n`);
  if (end < 0) return body;
  return body.slice(0, end + SENDER.length + 1).replace(/\n{2,}/g, "\n");
};
if (today && c && c0) {
  check("pontos szöveg (garancia 6/3)", letterPart(c.draft.body) === OWNER(draft.link, true), { got: letterPart(c.draft.body), want: OWNER(draft.link, true) });
  console.log("③ garancia");
  check("garancia 0 / hiányzik → a „Kell garancia?” mondatok kimaradnak, a többi betűre", letterPart(c0.draft.body) === OWNER(draft.link, false), letterPart(c0.draft.body));
  check("garancia 0 hónap → kimarad", guaranteeSentence(lang, { months: 0, freeMonths: 3 }) === "");
  check("garancia 0 ingyen → kimarad", guaranteeSentence(lang, { months: 6, freeMonths: 0 }) === "");
  check("garancia 0 → 3 bekezdés, 6/3 → 4", portalParagraphs(lang, { guarantee: { months: 0, freeMonths: 0 } }).length === 3 && portalParagraphs(lang, { guarantee: G63 }).length === 4);
  check("pénzjeles (külföldi) ár → „-tól”, Ft nélkül", portalPriceSentence(lang, "€29") === "Ha tetszik: havi €29-tól, saját honlapcímmel.");
  check("nincs kedvezmény-mondat (p3) a portálos levélben", c.draft.parts.p3 === "" && !c.draft.body.includes(today.draft.parts.p3 || "\u0000"));
  check("a lábléc a mai (leiratkozás, adatkezelés, azonosítás, apró betű)",
    ["unsubTxt", "legal", "identity", "fine"].every((k) => c.draft.parts[k as "fine"] === today.draft.parts[k as "fine"]));

  console.log("④ §C + §I + a mai levél");
  check("tárgy és feladó változatlan", c.draft.subject === today.draft.subject && c.fromName === today.fromName);
  check("a mai levél (portál nélkül) a régi szöveg", today.draft.body.includes("Akinek nincs saját oldala") && !today.draft.body.includes("Amit kínálunk"));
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
  const paras = c.draft.parts.p2.split(/\n{2,}/).map((x) => x.replace(` (${CORNELL_BILLBOARD_URL})`, ""));
  const missing = paras.filter((x) => !htmlText.includes(x));
  check("§I: a portálos levél minden bekezdése a HTML-ben, külön bekezdésként", missing.length === 0 && paras.length === 4, missing);
  check("a HTML ár-doboza: „Ha tetszik:” + „saját honlapcímmel”", htmlText.includes("Ha tetszik:") && htmlText.includes("saját honlapcímmel"));
  check("a Cornell-szavak a kutatásra linkelnek", html.includes(`href="${CORNELL_BILLBOARD_URL}"`) && !htmlText.includes(`(${CORNELL_BILLBOARD_URL})`));
  check("a 12-03-i „C” levél mondatai nincsenek benne", !c.draft.body.includes("Kipróbáltam") && !c.draft.body.includes("Akinek nincs saját oldala"));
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

// ⑦ THE OWNER'S SAMPLE, THE PREVIEW AND THE DRY-RUN = THE LETTER THAT GOES OUT (owner 12-05: with the switch on „all” every
// lead takes the `kereses` letter, but the sample (`participate: false`) brought the old control letter, without a picture).
// A non-participant targeted lead takes the portal letter without a draw and without a recorded variant; the owner's own
// wording (copyOverride) and the correction letter never do; the preview and the sample attach the send's picture.
console.log("⑦ minta / előnézet / dry-run = a kimenő portálos levél, képpel");
{
  const { readFileSync } = await import("node:fs");
  const { assignVariants, CONTROL_LETTER } = await import("../src/outreach/experiment.js");
  const base = { lang: "hu", leadName: "Rozé Fogadó", city: "Tihany", price: draft.parts.priceList, offerPrice: price, country: "HU", leadId: "lead-minta-1" };
  const enabled = (await db.selectFrom("outreach_variant").select("enabled").where("dimension", "=", "body_style").where("key", "=", "kereses").executeTakeFirst())?.enabled === true;
  const sample = await assignVariants({ ...base, portal: { guarantee: G63 }, participate: false });
  check("nem résztvevő célzott lead (minta, előnézet, dry-run) → portálos levél, sorsolás és rögzítendő változat nélkül",
    enabled ? sample.bodyStyle === "boxed" && sample.portal?.guarantee === G63 && Object.keys(sample.keys).length === 0 && sample.image : sample === CONTROL_LETTER, { enabled, sample });
  const none = await assignVariants({ ...base, portal: null, participate: false });
  check("nem résztvevő, nem célzott lead → a mai (kontroll) levél", none === CONTROL_LETTER);
  const foreignSender = await assignVariants({ ...base, country: "ZZ", portal: { guarantee: G63 }, participate: false });
  check("feladó nélküli ország → a mai levél (mint a küldésnél)", foreignSender === CONTROL_LETTER);
  const sb = readFileSync(new URL("../src/outreach/sendBatch.ts", import.meta.url), "utf8");
  const fn = sb.slice(sb.indexOf("export async function buildOutgoingPreview("), sb.indexOf("export async function sendOutreachMail("));
  const send = sb.slice(sb.indexOf("export async function sendOutreachMail("));
  check("a küldés (minta, dry-run is) a célzott lead portál-adatát adja — a tulaj saját szövegénél és a javító levélnél nem",
    /portal: opts\.fixLetter \|\| override \? null : await portalLetterFor\(p\.leadSearchRaw/.test(send) && !/portal:[^\n]*sampleTo/.test(send));
  check("az előnézet a portál-adatot adja, a tulaj saját szövegénél nem", /portal: override \? null : await portalLetterFor\(p\.leadSearchRaw/.test(fn));
  check("a minta a küldés képét csatolja (ensureHeroShot a sampleTo ága előtt, kép nélkül nem megy)",
    send.indexOf("await ensureHeroShot(p.artifactId)") > 0 && send.indexOf("await ensureHeroShot(p.artifactId)") < send.indexOf("if (opts.sampleTo) {") &&
    /if \(p\.artifactId && variants\.image && !heroShotPath\) \{/.test(send));
  check("az előnézet maga készíti a képet, ha a hívó nem ad (ensureHeroShot), és kép nélkül nem mutat kimenőnek levelet",
    /p\.artifactId \? await ensureHeroShot\(p\.artifactId\)/.test(fn) && /if \(p\.artifactId && c\.variants\.image && !heroShotPath\) return \{ reason/.test(fn) && /heroShotPath,/.test(fn));
  const { variantLabel } = await import("../src/outreach/sendBatch.js");
  check("az előnézet fejléce a nem rögzített portálos levelet is kereses-nek nevezi", variantLabel(sample).startsWith("kereses") || !enabled, variantLabel(sample));
}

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
  const ex = readFileSync(new URL("../src/outreach/experiment.ts", import.meta.url), "utf8");
  check("a célzott lead sorsolás nélkül a portálos levelet kapja (assignVariants: forced kereses)",
    /const forced = dim === "body_style" && portalApplies/.test(ex) && /portalLetterFor\(p\.leadSearchRaw/.test(send) && /portalLetterFor\(p\.leadSearchRaw/.test(fn));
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
