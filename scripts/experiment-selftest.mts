// KÍSÉRLET-MOTOR önteszt (ADR-0462 kiserlet-motor-hideg-megkereses, brief kiserlet-motor-20261121 ⑤).
//
// Fixes the rules that decide who gets which letter and what counts as an open — so a later
// tweak cannot quietly reshuffle the split or start counting Apple's prefetch as readers:
//   ① the split is deterministic from its seed, sums to 1, and favours the better arm;
//   ② the floor: every enabled variant keeps ≥ floorPct of the cap (exploration never stops);
//   ③ the pick: the variant furthest below its share of today's cap; a non-applicable one never;
//   ④ the guard: ≥ minSends and unsubscribe > the control's rate + unsubMargin (no baseline below
//      minSends control letters), or a complaint → disable; the control only alerts (controlAlertVerdict);
//   ⑤ the open classifier: Gmail proxy = open, Apple prefetch ≠ open, bots excluded;
//   ⑥ the letter: today's letter is unchanged with no options; the remote hero drops the CID
//      attachment; the plain layout has no price box / button; the first line and the From name
//      follow the variant; the owner's pilot copy marks the hero URL (own-view);
//   ⑦ the §C gate catches a misleading variant subject on the FINISHED letter.
// Pure — no DB writes, no network.
//
//   npx tsx scripts/experiment-selftest.mts

import {
  allocateDimension,
  applyFloor,
  guardVerdict,
  controlAlertVerdict,
  pickVariant,
  renderTemplate,
  rngOf,
  seedOf,
  thompsonShares,
  DEFAULT_EXPERIMENT,
  COMPLAINT_PATTERN,
  chooseSenderArm,
  senderArmDraw,
} from "../src/outreach/experiment.js";
import { classifyMailFetch, RE_MAIL_HERO, tooSoonAfterSend } from "../src/outreach/emailOpen.js";
import { renderDraft } from "../src/outreach/draft.js";
import { buildOutreachEmail, HERO_CID } from "../src/email/outreachEmail.js";
import { checkOutreachDraft } from "../src/outreach/outreachCheck.js";
import { markOwnViewLinks } from "../src/console/prospectPath.js";
import { getPackageAssignment, getTlds, loadPricing, overridePricingStateInProcess } from "../src/pricing.js";
import { DOMAIN_PSEUDO_MODULE } from "../src/packages.js";
import { lastWeek, verdictOf, pBetter, type VariantRow } from "../src/console/experimentReport.js";
import { weeklyText, weekEndDay } from "../src/console/experimentViews.js";
import { composeBody } from "../src/outreach/draft.js";
import { composePersonalBody, CORNELL_BILLBOARD_URL, personalParts, priceSentence, subjectIsThisYours } from "../src/outreach/experimentCopy.js";
import { prepareMailLang } from "../src/i18n/mail.js";

let failures = 0;
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}${detail === undefined ? "" : `\n      ${JSON.stringify(detail).slice(0, 600)}`}`);
  }
}
const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
const near = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) <= eps;

console.log("① osztás");
{
  const arms = [
    { key: "control", trials: 500, successes: 60 },
    { key: "b", trials: 500, successes: 110 },
  ];
  const a1 = allocateDimension(arms, 10, "2026-11-23:subject");
  const a2 = allocateDimension(arms, 10, "2026-11-23:subject");
  check("ugyanabból a magból ugyanaz az osztás", JSON.stringify(a1) === JSON.stringify(a2), { a1, a2 });
  check("az osztás összege 1", near(sum(a1), 1), a1);
  const raw = thompsonShares(arms, rngOf(seedOf("x")));
  check("a jobb kar (22% vs 12%) P(best) > 0,95", raw.b > 0.95, raw);
  check("padlóval a gyengébb pontosan 10%-ot kap", near(a1.control, 0.1), a1);
  const fresh = thompsonShares([{ key: "a", trials: 0, successes: 0 }, { key: "b", trials: 0, successes: 0 }], rngOf(1));
  check("adat nélkül nagyjából fele-fele (0,4–0,6)", fresh.a > 0.4 && fresh.a < 0.6, fresh);
  const single = allocateDimension([{ key: "control", trials: 10, successes: 1 }], 10, "d");
  check("egyetlen engedélyezett változat = a teljes keret", near(single.control, 1), single);
  check("rossz siker-szám (több siker, mint próba) nem dob hibát", sum(thompsonShares([{ key: "a", trials: 3, successes: 9 }, { key: "b", trials: 3, successes: 0 }], rngOf(2))) > 0.99);
}

console.log("② padló");
{
  const f = applyFloor({ a: 0.98, b: 0.01, c: 0.01 }, 0.1);
  check("[0,98 0,01 0,01] → [0,8 0,1 0,1]", near(f.a, 0.8) && near(f.b, 0.1) && near(f.c, 0.1), f);
  const many = applyFloor(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, i === 0 ? 1 : 0])), 0.1);
  check("12 változatnál a 10% nem tartható → egyenlő osztás", Object.values(many).every((v) => near(v, 1 / 12)), many);
  const ok = applyFloor({ a: 0.5, b: 0.3, c: 0.2 }, 0.1);
  check("ha mind a padló fölött van, nem változik", near(ok.a, 0.5) && near(ok.b, 0.3) && near(ok.c, 0.2), ok);
  const cascade = applyFloor({ a: 0.9, b: 0.06, c: 0.04 }, 0.1);
  check("lépcsőzetes emelés után is mind ≥ 10% és összeg 1", Object.values(cascade).every((v) => v >= 0.1 - 1e-9) && near(sum(cascade), 1), cascade);
}

console.log("③ választás");
{
  const shares = { control: 0.7, b: 0.3 };
  check("a lemaradó kap (10-es keret, 7/2 → b)", pickVariant(shares, { control: 7, b: 2 }, 10, ["control", "b"]) === "b");
  check("a lemaradó kap (6/3 → control)", pickVariant(shares, { control: 6, b: 3 }, 10, ["control", "b"]) === "control");
  check("nem alkalmazható változat sosem (b nem alkalmazható → control)", pickVariant(shares, { control: 9, b: 0 }, 10, ["control"]) === "control");
  check("üres alkalmazható lista → null", pickVariant(shares, {}, 10, []) === null);
  check("döntetlennél a nagyobb részesedés", pickVariant({ a: 0.5, b: 0.5 }, {}, 10, ["b", "a"]) === "a");
  // A 40-es napon a 70/30 osztás valóban ~28/12 lesz.
  const got: Record<string, number> = { control: 0, b: 0 };
  for (let i = 0; i < 40; i++) got[pickVariant(shares, got, 40, ["control", "b"]) as string]++;
  check("40 levélből 28 kontroll + 12 b", got.control === 28 && got.b === 12, got);
}

console.log("④ őr");
{
  const cfg = DEFAULT_EXPERIMENT;
  const ctl = { sends: 1000, unsubs: 12, complaints: 0 }; // the measured 1.2% baseline
  check("relatív: 100 levél, 1 leiratkozás (1%) a 1,2%-os kontroll mellett → marad", guardVerdict({ sends: 100, unsubs: 1, complaints: 0 }, cfg, ctl) === null);
  check("relatív: 200 levél, 4 leiratkozás (2%) > 1,2% + 0,5 pont → kikapcsol", guardVerdict({ sends: 200, unsubs: 4, complaints: 0 }, cfg, ctl) !== null);
  check("relatív: 1000 levél, 17 (1,7%) = határ → marad (nem nagyobb)", guardVerdict({ sends: 1000, unsubs: 17, complaints: 0 }, cfg, ctl) === null);
  check("99 levél, 5 leiratkozás → még nem ítél (min. 100)", guardVerdict({ sends: 99, unsubs: 5, complaints: 0 }, cfg, ctl) === null);
  check("a kontrollnak <100 levele van → a leiratkozás-szabály nem ítél", guardVerdict({ sends: 300, unsubs: 30, complaints: 0 }, cfg, { sends: 50, unsubs: 0, complaints: 0 }) === null);
  check("kontroll-adat nélkül → nem ítél", guardVerdict({ sends: 300, unsubs: 30, complaints: 0 }, cfg, null) === null);
  check("1 panasz-jel → kikapcsol, levélszámtól és kontrolltól függetlenül", guardVerdict({ sends: 3, unsubs: 0, complaints: 1 }, cfg, null) !== null);
  check("kontroll 1,2% → nem riaszt (riasztás > 2%)", controlAlertVerdict(ctl, cfg) === null);
  check("kontroll 2,5% → riaszt", controlAlertVerdict({ sends: 400, unsubs: 10, complaints: 0 }, cfg) !== null);
  check("panasz-minta: „ez spam, ne zaklassanak”", COMPLAINT_PATTERN.test("Ez spam, ne zaklassanak"));
  check("panasz-minta nem jelez egy sima elutasításra", !COMPLAINT_PATTERN.test("Köszönöm, nem érdekel, van honlapunk."));
  check("panasz-minta: a ránk tett panasz jelez (panaszt teszek · panasszal élek · bejelentést teszek · NAIH)", ["Panaszt teszek a hatóságnál.", "Panasszal élek az önök levele miatt", "Bejelentést teszek, ha nem hagyják abba", "Továbbítom a NAIH-nak", "Panaszt nyújtok be!"].every((t) => COMPLAINT_PATTERN.test(t)));
  check("panasz-minta: a saját testi/élethelyzeti panasz és a „nem panaszkodhatunk” nem jelez (11-26 gyászos válasz)", ["Elnézést, hogy a panaszaimmal terheltem.", "Sok a panaszom mostanában, beteg vagyok.", "Nem panaszkodhatunk, telt házunk van.", "A vendégeknek sosem volt panasza."].every((t) => !COMPLAINT_PATTERN.test(t)));
}

console.log("⑤ levélnyitás-osztályozás");
{
  const gmail = "Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)";
  check("Gmail képproxy = nyitás", JSON.stringify(classifyMailFetch(gmail, "66.249.84.1")) === JSON.stringify({ kind: "open", client: "gmail_proxy" }));
  const appleUa = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
  check("Apple Mail előtöltés (Mac WebKit UA) ≠ nyitás", classifyMailFetch(appleUa, "203.0.113.5").kind === "proxy_prefetch");
  check("Apple IP-blokk (17/8) ≠ nyitás", classifyMailFetch("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15", "17.58.6.1").kind === "proxy_prefetch");
  check("IPv4-mapped Apple IP ≠ nyitás", classifyMailFetch("x", "::ffff:17.1.2.3").kind === "proxy_prefetch");
  check("csupasz „Mozilla/5.0” ≠ nyitás", classifyMailFetch("Mozilla/5.0", null).kind === "proxy_prefetch");
  check("Googlebot = bot", classifyMailFetch("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", null).kind === "bot");
  check("WhatsApp link-előnézet = bot (a mock_view lista)", classifyMailFetch("WhatsApp/2.23.20.0 A", null).kind === "bot");
  check("üres UA = bot", classifyMailFetch("", null).kind === "bot");
  check("iOS Mail (MPP nélkül) = nyitás", classifyMailFetch("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", "84.2.3.4").kind === "open");
  check("Outlook asztali = nyitás", classifyMailFetch("Microsoft Office/16.0 (Windows NT 10.0; Microsoft Outlook 16.0.17126; Pro)", "84.2.3.4").kind === "open");
  check("Yahoo proxy = nyitás", classifyMailFetch("YahooMailProxy; https://help.yahoo.com/kb/yahoo-mail-proxy-SLN28749.html", null).client === "yahoo_proxy");
  const scanUa = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edge/12.246 Mozilla/5.0";
  check("Gmail kézbesítési szűrő (Google IP, böngésző-UA) = bot", classifyMailFetch(scanUa, "66.249.92.34").kind === "bot");
  check("Gmail-content-sampling = bot (IP nélkül is)", classifyMailFetch("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Gmail-content-sampling", null).kind === "bot");
  check("ugyanez a UA nem-Google IP-ről = nyitás", classifyMailFetch(scanUa, "84.2.3.4").kind === "open");
  check("Gmail proxy 8 mp-cel a küldés után = túl korai", tooSoonAfterSend(new Date("2026-11-23T08:13:28Z"), new Date("2026-11-23T08:13:36Z")));
  check("Gmail proxy 5 perccel a küldés után = valós", !tooSoonAfterSend(new Date("2026-11-23T08:13:28Z"), new Date("2026-11-23T08:18:28Z")));
  check("küldési idő nélkül → nem dob el", !tooSoonAfterSend(null, new Date()));
  check("útvonal-minta: /p/<token>/kep.jpg", RE_MAIL_HERO.test("/p/abcdefghijklmnopqrstuvwx/kep.jpg") && !RE_MAIL_HERO.test("/p/short/kep.jpg"));
}

console.log("⑥ a levél");
{
  check("sablon: hiányzó város → nem alkalmazható", renderTemplate("{city}: a {name}", { name: "Rozé", city: "" }) === null);
  check("sablon: kitöltve", renderTemplate("Ez az Ön szállása? ({name}, {city})", { name: "Rozé Fogadó", city: "Tihany" }) === "Ez az Ön szállása? (Rozé Fogadó, Tihany)");

  await loadPricing();
  const lang = await prepareMailLang("hu");
  const token = "abcdefghijklmnopqrstuvwx";
  const draft = renderDraft({
    leadName: "Rozé Fogadó",
    region: "Balaton-felvidék",
    qualification: null,
    segment: "nincs_honlap",
    rating: { value: 4.7, count: 91 },
    token,
    lang,
    planCount: 1,
  });
  const shot = "assets/design-refs/console/outreach-mail/hero.png";
  const control = buildOutreachEmail(draft, "teszt@example.com", { lang, heroShotPath: shot, openVia: "e" });
  check("kontroll: CID-kép, mai első sor, nincs fromName", Boolean(control.html?.includes(`cid:${HERO_CID}`)) && Boolean(control.html?.includes("Elkészült a honlapja, nézze meg!")) && control.fromName === undefined);
  check("kontroll: a hős-kép csatolmány", Boolean(control.attachments?.some((a) => a.cid === HERO_CID)));

  const heroUrl = `https://getcitoviso.com/p/${token}/kep.jpg`;
  const remote = buildOutreachEmail(draft, "teszt@example.com", { lang, heroShotPath: shot, openVia: "e", heroUrl });
  check("távoli kép: az URL a HTML-ben, nincs CID", Boolean(remote.html?.includes(heroUrl)) && !remote.html?.includes(`cid:${HERO_CID}`));
  check("távoli kép: nincs hős-kép csatolmány", !remote.attachments?.some((a) => a.cid === HERO_CID));
  check("távoli kép: alt-szöveg és a gomb megmarad", Boolean(remote.html?.includes('alt="A honlap nyitóképe"')) && Boolean(remote.html?.includes("Megnézem a honlapot")));
  check("távoli kép: a szöveg-rész (text/plain) változatlan", remote.text === control.text);

  const plain = buildOutreachEmail(draft, "teszt@example.com", { lang, heroShotPath: shot, openVia: "e", bodyStyle: "plain", heroUrl });
  check("sima: nincs árdoboz, nincs gomb", !plain.html?.includes("#0a1f36") && !plain.html?.includes("Megnézem a honlapot"));
  check("sima: az ár mondatként benne (p3)", Boolean(plain.html?.includes(draft.parts.p3.slice(0, 30))));
  check("sima: ugyanaz a kapuzott szöveg (text/plain azonos)", plain.text === control.text);
  check("sima: nincs logó/aláírás-kép csatolmány", !(plain.attachments ?? []).length);
  check("sima: leiratkozás + adatkezelés + cégazonosítás", Boolean(plain.html?.includes(draft.unsubscribeLink)) && Boolean(plain.html?.includes(draft.privacyLink)) && Boolean(plain.html?.includes(draft.parts.identity.slice(0, 20))));

  const none = buildOutreachEmail(draft, "teszt@example.com", { lang, heroShotPath: shot, noImage: true });
  check("kép nélkül: se CID, se kép", !none.html?.includes(`cid:${HERO_CID}`) && !none.html?.includes("kep.jpg") && !none.attachments?.some((a) => a.cid === HERO_CID));

  const varied = buildOutreachEmail({ ...draft, subject: "Kérdés a Rozé Fogadó gazdájának" }, "teszt@example.com", {
    lang,
    firstLine: "Elkészítettük a Rozé Fogadó honlapját, csak Ön látja:",
    fromName: "Minta Név",
  });
  check("változat: tárgy, első sor, feladó-név", varied.subject === "Kérdés a Rozé Fogadó gazdájának" && Boolean(varied.html?.includes("csak Ön látja:")) && varied.fromName === "Minta Név");

  const own = markOwnViewLinks(remote.html ?? "");
  check("pilot-másolat: a kép URL-je ?sajat=1 jelet kap (nem számít nyitásnak)", own.includes(`${heroUrl}?sajat=1`));
  check("pilot-másolat: kétszer futtatva sem duplázza", markOwnViewLinks(own).split("kep.jpg?sajat=1").length === own.split("kep.jpg?sajat=1").length);

  console.log("⑦ a §C-kapu a KÉSZ levelen");
  const base = checkOutreachDraft(draft, "Rozé Fogadó", lang, { country: "HU", approved: true });
  const bad = checkOutreachDraft({ ...draft, subject: "Rozé Fogadó – élő már a honlapja" }, "Rozé Fogadó", lang, { country: "HU", approved: true });
  const badLine = checkOutreachDraft(
    { ...draft, body: `Elkészült az új honlapja!\n\n${draft.body}` },
    "Rozé Fogadó",
    lang,
    { country: "HU", approved: true },
  );
  check("a félrevezető tárgy-változat FLAG (a kapu a tárgyat is nézi)", bad.verdict === "FLAG" && bad.reasons.some((r) => r.startsWith("FÉLREVEZETÉS")), bad.reasons);
  check("a félrevezető első sor FLAG (a kapu az első sort is nézi)", badLine.verdict === "FLAG" && badLine.reasons.some((r) => r.startsWith("FÉLREVEZETÉS")), badLine.reasons);
  check("a kontroll-levél ugyanazzal a kapuval nem kap FÉLREVEZETÉS-t", !base.reasons.some((r) => r.startsWith("FÉLREVEZETÉS")), base.reasons);
}

console.log("⑧ riport: ítélet, hétfői sor, hét-határ");
{
  const st = (key: string, m72: number, l72: number) => ({ dimension: "subject" as const, key, sends: m72, sentToday: 0, mature72: m72, link72: l72, mature24: m72, link24: 0, mail24: 0, prefetchOnly: 0, replies: 0, unsubs: 0, complaints: 0 });
  const vr = (key: string, isControl: boolean, enabled: boolean, s: ReturnType<typeof st> | null): VariantRow => ({ dimension: "subject", key, label: key, template: null, isControl, enabled, disabledReason: null, stats: s, shareToday: null });
  check("egy futó változat → idle", verdictOf([vr("control", true, true, st("control", 500, 60)), vr("b", false, false, null)]).kind === "idle");
  const win = verdictOf([vr("control", true, true, st("control", 500, 60)), vr("b", false, true, st("b", 200, 40))]);
  check("a jobb jelölt (20% vs 12%) → win", win.kind === "win" && win.leader.key === "b");
  check("kevés érett levél (29) → nem lehet vezető → hold", verdictOf([vr("control", true, true, st("control", 500, 60)), vr("b", false, true, st("b", 29, 20))]).kind === "hold");
  check("a kontroll a jobb → hold", verdictOf([vr("control", true, true, st("control", 500, 90)), vr("b", false, true, st("b", 200, 20))]).kind === "hold");
  check("P(jobb) 20% vs 12% nagy mintán > 0,95", pBetter({ s: 40, n: 200 }, { s: 60, n: 500 }, "x") > 0.95);
  // 2026-11-22 is a Sunday → the last completed week is 11-09 … 11-15; on Monday 11-23 it is 11-16 … 11-22.
  const sun = lastWeek(new Date("2026-11-22T10:00:00Z"));
  const mon = lastWeek(new Date("2026-11-23T07:00:00Z"));
  check("vasárnap: a múlt hét 11-09 → 11-16 (kizáró)", sun.from === "2026-11-09" && sun.to === "2026-11-16", sun);
  check("hétfő reggel már az új hét: 11-16 → 11-23", mon.from === "2026-11-16" && mon.to === "2026-11-23", mon);
  check("a kijelzett utolsó nap vasárnap (11-22)", weekEndDay({ ...mon, variants: 0, dimensions: 0, best: null, disabled: 0 }) === "2026-11-22");
  const empty = weeklyText({ ...mon, variants: 0, dimensions: 0, best: null, disabled: 0 }, "hu");
  check("adat nélkül kimondja, hogy nem futott kísérlet", empty.includes("nem ment ki"), empty);
  const full = weeklyText({ ...mon, variants: 3, dimensions: 2, best: { dimension: "subject", label: "B", rate: 0.2, controlRate: 0.12, pBetter: 0.97 }, disabled: 1 }, "hu");
  check("teljes sor: darabszám, legjobb, esély, kikapcsolt", full.includes("3 változat") && full.includes("„B”") && full.includes("97%") && full.includes("Kikapcsolva: 1"), full);
}

console.log("⑨ ár-sor dimenzió");
{
  await loadPricing();
  const lang = await prepareMailLang("hu");
  const d = renderDraft({ leadName: "Rozé Fogadó", region: "", qualification: null, segment: "nincs_honlap", rating: null, token: "abcdefghijklmnopqrstuvwx", lang, planCount: 1 });
  const links = { cta: d.link, unsub: d.unsubscribeLink, privacy: d.privacyLink };
  const noneParts = { ...d.parts, p3: "", fine: "" };
  const none = { ...d, parts: noneParts, body: composeBody(noneParts, links, lang) };
  const mNone = buildOutreachEmail(none, "teszt@example.com", { lang, noPriceBox: true });
  check("ár nélkül: nincs árdoboz, nincs ár-mondat, nincs kedvezmény-lábjegyzet", !mNone.html?.includes("#0a1f36") && !mNone.text.includes(d.parts.p3) && !mNone.text.includes(d.parts.fine));
  check("ár nélkül: nincs dupla üres sor a szövegben", !/\n\n\n/.test(none.body));
  const noneGate = checkOutreachDraft(none, "Rozé Fogadó", lang, { country: "HU", approved: true });
  check("ár nélkül: a §C-kapu átengedi (ugyanúgy, mint a kontrollt)", noneGate.verdict === "PASS", noneGate.reasons);
  const sentence = renderTemplate("Havi {price} forinttól.", { name: "x", price: d.parts.priceList }) ?? "";
  const sParts = { ...d.parts, p3: sentence, fine: "" };
  const sLetter = { ...d, parts: sParts, body: composeBody(sParts, links, lang) };
  const mS = buildOutreachEmail(sLetter, "teszt@example.com", { lang, noPriceBox: true });
  check("ár-mondat: a mondat bekezdésként a HTML-ben és a szövegben, doboz nélkül", Boolean(mS.html?.includes(sentence)) && mS.text.includes(sentence) && !mS.html?.includes("#0a1f36"));
  check("ár-mondat sablon: {price} kitöltve", sentence.startsWith("Havi ") && !sentence.includes("{"));
  const ctl = buildOutreachEmail(d, "teszt@example.com", { lang });
  check("kontroll: a mai árdoboz és ár-mondat változatlan", Boolean(ctl.html?.includes("#0a1f36")) && ctl.text.includes(d.parts.p3) && ctl.text.includes(d.parts.fine));
}

console.log("⑩ személyes levél — a tulaj végleges szövege (kikapcsolt változatok, 2026-11-22)");
{
  const lang = await prepareMailLang("hu");
  check("tárgy településsel", subjectIsThisYours(lang, "Piszkeri Vendégház", "Cece") === "Ez az Ön szállása? (Piszkeri Vendégház, Cece)");
  check("tárgy település nélkül", subjectIsThisYours(lang, "Piszkeri Vendégház", "  ") === "Ez az Ön szállása? (Piszkeri Vendégház)");
  // ADR-0498: the „.hu” rides along only when the domain is the CHEAPEST package's content (pinned here,
  // not read from the shared DB's live composition).
  {
    const live = getPackageAssignment();
    const withDom = new Map([...live].filter(([id]) => id !== DOMAIN_PSEUDO_MODULE));
    withDom.set(DOMAIN_PSEUDO_MODULE, "alap");
    const huFree = getTlds("hu").map((t) => (t.tld === ".hu" ? { ...t, offered: true, freeInPackage: true } : t));
    overridePricingStateInProcess({ assignment: withDom, region: "hu", tlds: huFree, domainFreeInPackage: true });
    check("ár-mondat HU: saját .hu címmel (a domain az Alap csomag tartalma)", priceSentence(lang, "3 660", "HU") === "Ha tetszik: havi 3 660 Ft-tól, saját .hu címmel.");
    const noDom = new Map([...live].filter(([id]) => id !== DOMAIN_PSEUDO_MODULE));
    overridePricingStateInProcess({ assignment: noDom, region: "hu", tlds: huFree, domainFreeInPackage: true });
    check("ár-mondat HU: a domain egyik csomagban sincs → nincs .hu-ígéret", priceSentence(lang, "3 660", "HU") === "Ha tetszik: havi 3 660 Ft-tól, saját címmel.");
    const highDom = new Map(noDom);
    highDom.set(DOMAIN_PSEUDO_MODULE, "teljes");
    overridePricingStateInProcess({ assignment: highDom, region: "hu", tlds: huFree, domainFreeInPackage: true });
    check("ár-mondat HU: a domain csak a Teljesben → a legolcsóbb árhoz nincs .hu-ígéret", priceSentence(lang, "3 660", "HU") === "Ha tetszik: havi 3 660 Ft-tól, saját címmel.");
    overridePricingStateInProcess(null);
    await loadPricing();
  }
  check("ár-mondat nem-HU: „saját címmel” (nincs .hu)", priceSentence(lang, "3 660", "HR") === "Ha tetszik: havi 3 660 Ft-tól, saját címmel.");
  const input = { leadName: "Piszkeri Vendégház", region: "", qualification: null, segment: "nincs_honlap", rating: { value: 4.8, count: 15 }, token: "abcdefghijklmnopqrstuvwx", lang, planCount: 1, trialDays: 14 } as Parameters<typeof personalParts>[0];
  const base = renderDraft(input);
  const links = { cta: base.link, unsub: base.unsubscribeLink, privacy: base.privacyLink };
  const parts = personalParts(input, base, priceSentence(lang, base.parts.priceOffer, "HU"), "Kovács Anna");
  const body = composePersonalBody(parts, links, lang);
  const order = [
    "Tisztelt Piszkeri Vendégház!",
    "Elkészítettem a szállása honlapját: teljesen működik, csak Ön látja, és telefonon is kipróbálhatja.",
    base.link,
    "Tudta, hogy a vendégek többsége a Bookingon talál rá",
    `(${CORNELL_BILLBOARD_URL})`,
    "annál ezek a vendégek a Bookingon foglalnak, jutalékkal.",
    "Ha tetszik: havi ",
    "Ha nem Ön a gazda, írjon vissza egy „nem”-et, és nem keresem többet.",
    "Üdvözlettel,\nKovács Anna\n",
    base.unsubscribeLink,
    base.privacyLink,
    parts.identity,
  ];
  const idx = order.map((x) => body.indexOf(x));
  check("a tulaj szövege a jóváhagyott sorrendben, mind benne", idx.every((v, k) => v >= 0 && (k === 0 || v > idx[k - 1])), idx);
  check("kiesett: csillag-mondat, „kollégám”, próba-mondat, kedvezmény-lábjegyzet, „még nem nyilvános”", !/csillagos|kollégám|ingyen használhatja|még nem nyilvános/.test(body) && !body.includes(base.parts.fine));
  check("az aláírás csak a név (nincs „Citoviso · host” sor)", !body.includes("Citoviso ·"));
  check("a forrás-URL nyersen, rövidítés nélkül", body.includes(CORNELL_BILLBOARD_URL));
  const letter = { ...base, subject: subjectIsThisYours(lang, "Piszkeri Vendégház", "Cece"), parts, body };
  const m = buildOutreachEmail(letter, "teszt@example.com", { lang, bodyStyle: "personal", heroShotPath: "assets/design-refs/console/outreach-mail/hero.png", fromName: "Kovács Anna" });
  check("HTML: se logó, se gomb, se árdoboz; a kép megvan; csak a kép a csatolmány", !m.html?.includes("Megnézem a honlapot") && !m.html?.includes("#0a1f36") && Boolean(m.html?.includes(`cid:${HERO_CID}`)) && (m.attachments ?? []).every((a) => a.cid === HERO_CID));
  check("HTML: a forrás-link kattintható", Boolean(m.html?.includes(`<a href="${CORNELL_BILLBOARD_URL}"`)));
  check("HTML: a szöveges rész a kapuzott törzs (§I-őr nem dob)", m.text === body);
  const firstText = (m.html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  check("az első látható szöveg a megszólítás (nincs felső sor)", firstText.startsWith("Tisztelt Piszkeri Vendégház!") && !m.html?.includes("Elkészült a honlapja, nézze meg!"), firstText.slice(0, 80));
  const today = personalParts(input, base, undefined, "Kovács Anna");
  check("mai ár a személyes levélben: a mai ár-mondat + a kedvezmény-lábjegyzet marad", today.p3 === base.parts.p3 && today.fine === base.parts.fine);
  // Owner 2026-11-22: „csak Ön látja” IS the §A framing of the personal letter (the link is not public).
  const g = checkOutreachDraft(letter, "Piszkeri Vendégház", lang, { country: "HU", approved: true });
  check("§C a kész személyes levélen: PASS (a keretezés: „csak Ön látja”)", g.verdict === "PASS", g.reasons);
  const noFrame = { ...letter, body: letter.body.replace("csak Ön látja, ", "") };
  check("§C: „csak Ön látja” nélkül KERETEZÉS-FLAG (a kapu él)", checkOutreachDraft(noFrame, "Piszkeri Vendégház", lang, { country: "HU", approved: true }).reasons.some((r) => r.startsWith("KERETEZÉS")));
  check("nincs „az Öné” reklámfordulat", !/az Öné/.test(body));
}

console.log("⑪ a személyes levél horvátul a §C kapun (HR dev-próba 2026-11-23)");
{
  // The translated hook („… vidite je samo Vi …”) is the framing of the foreign letter: before the fix
  // every non-Hungarian owner's letter failed KERETEZÉS, so no foreign cold letter could go out.
  const lang = await prepareMailLang("hr");
  const input = { leadName: "Apartmani Tonkita", region: "", qualification: null, segment: "nincs_honlap", rating: null, token: "abcdefghijklmnopqrstuvwx", lang, planCount: 1, trialDays: 14 } as Parameters<typeof personalParts>[0];
  const base = renderDraft(input);
  const links = { cta: base.link, unsub: base.unsubscribeLink, privacy: base.privacyLink };
  const parts = personalParts(input, base, priceSentence(lang, base.parts.priceOffer, "HR"), "Kovács Anna");
  const letter = { ...base, subject: subjectIsThisYours(lang, "Apartmani Tonkita", "Makarska"), parts, body: composePersonalBody(parts, links, lang) };
  const g = checkOutreachDraft(letter, "Apartmani Tonkita", lang, { country: "HR", approved: true });
  check("HR: a horvát személyes levél nem KERETEZÉS-FLAG", !g.reasons.some((r) => r.startsWith("KERETEZÉS")), g.reasons);
  const hook = parts.hook;
  const noFrame = { ...letter, body: letter.body.replace(hook, "") };
  check("HR: a horog nélkül KERETEZÉS-FLAG (a kapu él)", checkOutreachDraft(noFrame, "Apartmani Tonkita", lang, { country: "HR", approved: true }).reasons.some((r) => r.startsWith("KERETEZÉS")));
}

// The sender-name measurement (owner 12-11): a FIXED 50/50 per lead, stable, recorded arm wins, a lead written
// before the measurement stays out, an arm switched off by hand → the other carries every lead.
{
  const both = ["orszag_nev", "citoviso"];
  let b = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) if (senderArmDraw(`lead-${i}-${(i * 2654435761) >>> 0}`) === "citoviso") b++;
  check(`sender: a sorsolás ~50/50 (${b}/${N})`, Math.abs(b / N - 0.5) < 0.015, b);
  check("sender: ugyanaz a lead mindig ugyanazt az ágat kapja", senderArmDraw("abc") === senderArmDraw("abc"));
  const id = "11111111-2222-3333-4444-555555555555";
  check("sender: friss lead → a sorsolás", chooseSenderArm({ leadId: id, recorded: null, earlierLetter: false, enabled: both }) === senderArmDraw(id));
  check("sender: rögzített ág elsőbbséget kap", chooseSenderArm({ leadId: id, recorded: "citoviso", earlierLetter: true, enabled: ["orszag_nev"] }) === "citoviso");
  check("sender: régi (nem mért) rögzítés nem ág", chooseSenderArm({ leadId: id, recorded: "control", earlierLetter: true, enabled: both }) === null);
  check("sender: a mérés előtt már írt lead kimarad (ország személyneve, nem rögzítve)", chooseSenderArm({ leadId: id, recorded: null, earlierLetter: true, enabled: both }) === null);
  check("sender: kézzel kikapcsolt Citoviso → mindenki az ország nevével", chooseSenderArm({ leadId: id, recorded: null, earlierLetter: false, enabled: ["orszag_nev"] }) === "orszag_nev");
  check("sender: egyik ág sem él → nincs mérés", chooseSenderArm({ leadId: id, recorded: null, earlierLetter: false, enabled: [] }) === null);
}

if (failures) {
  console.error(`\n✗ experiment-selftest: ${failures} hiba`);
  process.exit(1);
}
console.log("\n✓ experiment-selftest: minden rendben");
process.exit(0);
