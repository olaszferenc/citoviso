// gate-runner: land-blocking — tartalmi kapu (a külföldi levélben nem lehet a magyar feladónév, tulaj 2026-11-30)
// ORSZÁGONKÉNTI FELADÓNÉV ŐR (tulaj 2026-11-30, ADR-0521 — az ADR-0442 kiegészítése; §2c: automata szabály).
//
// Tulaj: „Minden országban az adott országhoz tartozó névvel legyen az aláírás … egy magyar, teljesen
// ismeretlen [név] … teljesen bizalmatlanságot fog okozni.” A 11-30-i SOS-javítás után egy név nélküli
// ország (pl. DE) VISSZAESETT a magyar névre — ez az őr azt méri, hogy ez soha többé ne történhessen.
//
// MIT MÉR. Az ország-réteg MINDEN sorára (+ egy sor nélküli, név nélküli országra) legyártja a levél
// minden útját a valódi renderelőkkel, az ország nyelvén:
//   · a tulaj levele (ownerLetter: From, aláírás, törzs, HTML) · a személyes változat (personalParts +
//     composePersonalBody) · a feladó-dimenzió (senderNameOf: szemelyes / person / person_brand) ·
//   · a nem-nyitó levél (renderNonOpenerLetter: From, aláírás, törzs) · a próbaidős kampány-levél és a
//     hideg levél aláírása (senderParts → senderSignature).
// Bukik, ha egy nem HU levélben (From, aláírás, törzs, HTML) a HU feladó neve szerepel. A legrosszabb
// esetet futtatja: a HU alapnév és az OUTREACH_SENDER_NAME is ugyanaz a SZEMÉLY (egy őrszem-név — a tulaj
// neve a repóba nem kerül). A név nélküli külföldi országnál a személyes levél NEM épülhet (null), és a
// kiküldés oka megnevezi az országot.
//
// ③ (tulaj 2026-12-06, „Kiss Eszter” ment ki a viselkedés-üzenetben): a src/ alatt nincs nyelvenkénti persona-név
// (helperPersona / helperName() / helperFromName()); a viselkedés-üzenet és a próbázói levél countrySenderName-ből ír alá.
//
// --self-test: a detektor pirosra tud-e menni (a régi, visszaeső szabállyal gyártott levelet elkapja).
//
// Usage: npx tsx scripts/country-sender-name-check.mts [--self-test]

// The worst case, set BEFORE config is imported: the default AND the identity sender are one person.
const HOME_SENTINEL = "Őrszem Hazai Személy";
const LOCAL_SENTINEL = "Lokalna Probna Osoba";
process.env.OUTREACH_FOLLOWUP_SENDER_NAME = HOME_SENTINEL;
process.env.OUTREACH_SENDER_NAME = HOME_SENTINEL;
process.env.EMAIL_PROVIDER = process.env.EMAIL_PROVIDER || "mock";
process.env.SMS_PROVIDER = process.env.SMS_PROVIDER || "mock";

const selfTest = process.argv.includes("--self-test");

const { allCountriesSync } = await import("../src/country.js");
const { prepareMailLang } = await import("../src/i18n/mail.js");
const { loadPricing } = await import("../src/pricing.js");
const { renderDraft, senderParts } = await import("../src/outreach/draft.js");
const { ownerLetter, personalParts, composePersonalBody, personalSenderName } = await import("../src/outreach/experimentCopy.js");
const { senderNameOf } = await import("../src/outreach/experiment.js");
const { renderNonOpenerLetter } = await import("../src/email/nonOpenerEmail.js");
const { renderTrialCampaignLetter } = await import("../src/email/trialCampaignEmail.js");
const { senderSignature, signatureText } = await import("../src/email/signature.js");
const { resolveSenderName, senderMissingReason, SENDER_HOME_COUNTRY } = await import("../src/outreach/countrySender.js");

let failed = 0;
const say = (ok: boolean, what: string, detail?: unknown): void => {
  if (ok) console.log(`✅ ${what}`);
  else {
    failed++;
    console.error(`❌ ${what}${detail === undefined ? "" : `\n     ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
};

/** Accent- and case-blind: „Őrszem Hazai Személy” is found as „ORSZEM HAZAI SZEMELY” too. */
const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/gu, " ").toLowerCase();
/** The places of one letter that carry the home name ([] = clean). */
function homeNameIn(fields: Readonly<Record<string, string | null | undefined>>): string[] {
  const needle = fold(HOME_SENTINEL);
  return Object.entries(fields).filter(([, v]) => v && fold(v).includes(needle)).map(([k]) => k);
}

await loadPricing();

/** Every letter path of one country, as the send paths build them. */
async function lettersOf(cc: string, lang: string, sender: string): Promise<{ path: string; fields: Record<string, string | null | undefined> }[]> {
  const input = {
    leadName: "Őrteszt Apartman", region: "", qualification: null, segment: "nincs_honlap", rating: null,
    token: "abcdefghijklmnopqrstuvwx", lang, planCount: 1, trialDays: 14, country: cc,
  } as Parameters<typeof renderDraft>[0];
  const base = renderDraft(input);
  const out: { path: string; fields: Record<string, string | null | undefined> }[] = [];
  const cold = senderSignature(base.parts, lang, "Üdvözlettel,", undefined);
  out.push({ path: "hideg levél aláírása (senderParts)", fields: { sigName: base.parts.sigName, signature: signatureText(cold), body: base.body } });
  const owner = ownerLetter(input, base, lang, cc, "Őrváros");
  if (sender) {
    say(owner !== null, `${cc}: a tulaj levele felépül a(z) ${cc} nevével`);
    if (owner) out.push({ path: "a tulaj levele", fields: { from: owner.fromName, sigName: owner.draft.parts.sigName, body: owner.draft.body, subject: owner.draft.subject } });
    const pp = personalParts(input, base, undefined, personalSenderName(cc));
    const links = { cta: base.link, unsub: base.unsubscribeLink, privacy: base.privacyLink };
    out.push({ path: "személyes változat", fields: { sigName: pp.sigName, body: composePersonalBody(pp, links, lang) } });
    const non = renderNonOpenerLetter({
      lang, leadName: input.leadName, planCount: 1, trialDays: 14, senderName: personalSenderName(cc),
      cold: { priceList: base.parts.priceList, priceOffer: base.parts.priceOffer, percent: base.parts.percent, sigCo: base.parts.sigCo, sigMail: base.parts.sigMail, fine: base.parts.fine, unsubTxt: base.parts.unsubTxt, legal: base.parts.legal, identity: base.parts.identity },
      links: { cta: base.link, unsub: base.unsubscribeLink, privacy: base.privacyLink },
    });
    out.push({ path: "nem-nyitó levél", fields: { from: non.fromName, sigName: non.parts.sigName, body: non.body, preheader: non.preheader } });
  } else {
    say(owner === null, `${cc}: név nélkül a tulaj levele NEM épül (nincs magyar név helyette)`, owner?.fromName);
  }
  const trial = renderTrialCampaignLetter({
    lang, leadName: input.leadName, sentIso: "2026-11-30", days: 14, host: "orteszt.citoviso.com", retentionDays: 30,
    coupon: null, sender: senderParts(cc), identity: base.parts.identity, country: cc, packageTld: null,
    links: { cta: base.link, unsub: base.unsubscribeLink, privacy: base.privacyLink },
  });
  out.push({ path: "próbaidős kampány-levél", fields: { sigName: trial.parts.sigName, signature: signatureText(senderSignature(trial.parts, lang, trial.parts.regards, undefined)), body: trial.body } });
  for (const k of ["szemelyes", "person", "person_brand"]) out.push({ path: `feladó-dimenzió: ${k}`, fields: { from: senderNameOf(k, cc) ?? "" } });
  return out;
}

/** ADR-0521 ② (owner 11-30: „új ország felvételénél ez ne forduljon legközelebb elő”): adding a country. */
async function newCountryRules(): Promise<void> {
  const { blankDraft, validateCountryDraft } = await import("../src/countryRules.js");
  const { countryReadiness } = await import("../src/countryReadiness.js");
  const { suggestSenderName } = await import("../src/outreach/senderNameBank.js");
  const ctx = { lang: "hu", regions: ["ro"], providers: ["barion"] };
  const probe = blankDraft("RO");
  say(probe.senderName !== "" && !homeNameIn({ s: probe.senderName }).length, `új próbaország (RO): a gép előre kitölti a helyi nevet („${probe.senderName}”)`);
  say(!validateCountryDraft(probe, ctx).senderName, "új próbaország a javasolt névvel: a feladónév rendben");
  say(Boolean(validateCountryDraft({ ...probe, senderName: "" }, ctx).senderName), "új próbaország név nélkül: a mentés BUKIK (kötelező)");
  say(Boolean(validateCountryDraft({ ...probe, senderName: HOME_SENTINEL }, ctx).senderName), "új próbaország a magyar névvel: a mentés BUKIK");
  say(Boolean(validateCountryDraft({ ...probe, senderName: "Citoviso" }, ctx).senderName), "új próbaország márkanévvel: a mentés BUKIK (személynév kell)");
  // Owner 2026-12-06: HU too — a person of its own, never the owner's name.
  // The HU row stays savable without a name (its validity opens the home market — orders never stop); the letter does not go.
  say(!validateCountryDraft({ ...blankDraft("HU"), senderName: "" }, ctx).senderName, "HU név nélkül menthető (a hazai piac nem zárul be), de levél nem megy ki — a küldés ellenőrzi");
  say(Boolean(validateCountryDraft({ ...blankDraft("HU"), senderName: HOME_SENTINEL }, ctx).senderName), "HU a tulaj nevével: a mentés BUKIK");
  const rNo = await countryReadiness("RO", { lang: "hu", draft: { ...probe, senderName: "" } });
  const rYes = await countryReadiness("RO", { lang: "hu", draft: probe });
  const ch = (r: typeof rNo) => r.items.find((i) => i.key === "channel");
  say(ch(rNo)?.state === "bad" && !rNo.complete, "készenlét név nélkül: a kiküldési csatorna PIROS, az ország nincs kész", ch(rNo));
  say(ch(rYes)?.state !== "bad", "készenlét a helyi névvel: a csatorna nem piros a név miatt", ch(rYes));
  // Every EU/EEA language the console offers gets a suggestion of its own language (never the home name).
  const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "NO", "IS"];
  const miss = EU.filter((cc) => { const d = blankDraft(cc); return !d.senderName || homeNameIn({ s: d.senderName }).length > 0; });
  say(!miss.length, "minden EU/EGT-országnak van helyi javaslata", miss);
  const huName = suggestSenderName("HU", "hu");
  say(/^\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+$/u.test(huName) && !homeNameIn({ s: huName }).length, `HU-ra a tár magyar nevet javasol, családnév elöl („${huName}”), nem a tulajét`);
}

if (selfTest) {
  // ① the rule table (pure): row → env; the owner's name never (owner 2026-12-06: HU too).
  const r = (country: string, rowName: string | null, envName: string | null) => resolveSenderName({ country, rowName, envName, homeDefault: HOME_SENTINEL });
  say(r("HU", null, null) === "", "HU sor név nélkül → üres (nem a tulaj neve; tulaj 12-06)");
  say(r("HU", HOME_SENTINEL, null) === "", "HU soron a tulaj neve → nem számít névnek");
  say(r("HU", "Kiss Éva", null) === "Kiss Éva", "HU sor saját névvel → a sor neve");
  say(r("HR", "Ana Kovačić", "Más Név") === "Ana Kovačić", "a sor neve előbb jön az env-felülírásnál");
  say(r("HR", null, "Ana Kovačić") === "Ana Kovačić", "env-vészkapcsoló a sor helyett (migráció előtti DB)");
  say(r("DE", null, null) === "", "név nélküli külföldi ország → üres, NEM a magyar név");
  say(r("DE", "ŐRSZEM hazai szemely", null) === "", "a magyar név tévedésből a külföldi soron → nem számít névnek");
  say(r("", null, null) === "", "ország nélkül (offline HU-minta) → üres, nem a tulaj neve");
  say(senderMissingReason("DE").includes("DE"), "a kiküldés oka megnevezi az országot");
  // ② the detector catches the OLD behaviour: a foreign letter built with the home name.
  const lang = await prepareMailLang("hr");
  const input = { leadName: "Őrteszt Apartman", region: "", qualification: null, segment: "nincs_honlap", rating: null, token: "abcdefghijklmnopqrstuvwx", lang, planCount: 1, trialDays: 14, country: "HR" } as Parameters<typeof renderDraft>[0];
  const base = renderDraft(input);
  const pp = personalParts(input, base, undefined, HOME_SENTINEL);
  const body = composePersonalBody(pp, { cta: base.link, unsub: base.unsubscribeLink, privacy: base.privacyLink }, lang);
  say(homeNameIn({ from: HOME_SENTINEL, body }).length === 2, "a detektor elkapja a magyar nevet a From-ban ÉS a törzsben (piros tud lenni)");
  say(homeNameIn({ body: body.replace(HOME_SENTINEL, HOME_SENTINEL.toUpperCase()) }).length === 1, "nagybetűs alakban is elkapja");
} else {
  await newCountryRules();
  const rows = allCountriesSync();
  say(rows.some((c) => c.iso2 === SENDER_HOME_COUNTRY), "az ország-rétegben van HU sor");
  // Every row + one foreign country without a row (and so without a name): the 11-30 hole.
  const cases = [...rows.map((c) => ({ cc: c.iso2, lang: c.defaultLang })), { cc: "DE", lang: "de" }].filter(
    (x, i, a) => a.findIndex((y) => y.cc === x.cc) === i,
  );
  for (const { cc, lang: want } of cases) {
    const lang = await prepareMailLang(want);
    const sender = personalSenderName(cc);
    // Owner 2026-12-06: HU is no exception — the owner's configured name never signs, in any country.
    say(!homeNameIn({ sender }).length, `${cc}: a feladó ${sender ? `„${sender}”` : "üres (nincs személyes levél)"} — nem a tulaj neve`);
    const judge = async (label: string, name: string): Promise<void> => {
      for (const l of await lettersOf(cc, lang, name)) {
        const hits = homeNameIn(l.fields);
        say(!hits.length, `${cc}${label} · ${l.path}: nincs benne a magyar név`, hits.length ? `a magyar név itt: ${hits.join(", ")}` : undefined);
      }
    };
    await judge("", sender);
    if (!sender) {
      // The same country WITH a name of its own (a DB before 0166 has none): via the emergency env switch.
      const key = `OUTREACH_FOLLOWUP_SENDER_NAME_${cc}`;
      process.env[key] = LOCAL_SENTINEL;
      say(personalSenderName(cc) === LOCAL_SENTINEL, `${cc} (helyi próbanévvel): a feladó a helyi név`);
      await judge(" (helyi próbanévvel)", LOCAL_SENTINEL);
      delete process.env[key];
    }
  }
}

// ③ No per-language persona on any send path (owner 2026-12-06: the behaviour message went out as „Kiss Eszter”;
// coordinator: „ha bármely küldési útban beégetett személynév vagy helperName()/helperFromName() hívás marad”).
// Every lead/customer letter takes the name from countrySenderName (the country row) — scanned over src/.
{
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const path = await import("node:path");
  const root = path.resolve(import.meta.dirname, "..", "src");
  const files: string[] = [];
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts")) files.push(p);
    }
  };
  walk(root);
  // A persona source: the old module, its name table or its calls (a property named helperName is the signature
  // slot the caller fills — not a source).
  const PERSONA = /helperPersona|HELPER_NAMES|\bhelperFromName\s*\(|(?<![.\w])helperName\s*\(/;
  const scan = (text: string): boolean => PERSONA.test(text.replace(/^\s*(\/\/|\*).*$/gm, ""));
  const hits = files.filter((f) => scan(readFileSync(f, "utf8"))).map((f) => path.relative(root, f));
  say(!hits.length, "③ nincs nyelvenkénti persona-név a kódban (helperPersona / helperName() / helperFromName())", hits.join(", "));
  say(scan('import { helperName } from "../trial/helperPersona.js";\nconst n = helperName(lang);'), "③ a persona-kereső a régi hívást elkapja (önteszt)");
  const src = (rel: string): string => readFileSync(path.join(root, rel), "utf8");
  say(/countrySenderName\(/.test(src("outreach/behaviorMessage.ts")), "③ viselkedés-üzenet: a név countrySenderName-ből");
  say(/countrySenderName\(cfg\.iso2\)/.test(src("trial/escalation.ts")), "③ próbázói (7. napi) levél: a név countrySenderName-ből");
}

// ④ THE SEND POINT (owner 2026-12-07: the self-service preview letter left as „Citoviso <info@…>”): every
// platform mail to a lead or a customer becomes the recipient's country's person from the lane's box (ADR-XXXX) —
// measured on the send function itself (personalizeMessage, wrapped around every adapter), so a NEW letter type
// with no country of its own is covered too. Mail to us (party: "house") and guest mail stay as they are.
{
  const snd = await import("../src/email/sender.js");
  process.env.OUTREACH_FOLLOWUP_SENDER_NAME_HR = "Ana Kovačić";
  process.env.OUTREACH_FOLLOWUP_SENDER_NAME_HU = "Teszt Hazai";
  snd.setRecipientCountryResolver(async (a) => (a === "lead-hr@x.test" ? "HR" : a === "tenant-hu@x.test" ? "HU" : null));
  snd.setRecipientSenderArmResolver(async () => null);
  const plain = { audience: "platform" as const, subject: "s", text: "t", fromName: "Citoviso" };
  const hr = await snd.personalizeMessage({ ...plain, to: "lead-hr@x.test" });
  say(hr.lane === "cold" && hr.country === "HR" && snd.coldDisplayName(hr, true) === "Ana Kovačić", "④ új levéltípus ország nélkül, HR lead címzettel → az ország személyneve, a hideg sáv (a bejáratott sáv-fiókról, ADR-XXXX)", hr);
  const hu = await snd.personalizeMessage({ ...plain, to: "tenant-hu@x.test" });
  const { countrySenderName: csn } = await import("../src/outreach/countrySender.js");
  say(hu.country === "HU" && !!csn("HU") && snd.coldDisplayName(hu, true) === csn("HU"), "④ vevő (tenant) címzett → ugyanígy, az ország neve", hu);
  const own = await snd.personalizeMessage({ ...plain, to: "x@y.test", country: "HR" });
  say(own.lane === "cold" && own.country === "HR", "④ az építő által adott ország a címzett nélkül is érvényes", own);
  const house = await snd.personalizeMessage({ ...plain, to: "lead-hr@x.test", party: "house" });
  say(house.lane === undefined && house.country === undefined, "④ házon belüli levél (party: house) érintetlen", house);
  const guest = await snd.personalizeMessage({ audience: "guest", subject: "s", text: "t", to: "lead-hr@x.test" });
  say(guest.lane === undefined, "④ vendég-levél (a tenant vendégeinek) érintetlen", guest);
  const nobody = await snd.personalizeMessage({ ...plain, to: "nobody@x.test" });
  say(nobody.lane === undefined, "④ nem lead / nem vevő címzett érintetlen", nobody);
  delete process.env.OUTREACH_FOLLOWUP_SENDER_NAME_HU;
  delete process.env.OUTREACH_FOLLOWUP_SENDER_NAME_HR;
  let threw = "";
  const prevHuRow = allCountriesSync().find((c) => c.iso2 === "HU") as unknown as { senderName: string | null } | undefined;
  const keep = prevHuRow?.senderName ?? null;
  if (prevHuRow) prevHuRow.senderName = null;
  try { snd.coldDisplayName(await snd.personalizeMessage({ ...plain, to: "tenant-hu@x.test" }), true); } catch (e) { threw = (e as Error).message; }
  if (prevHuRow) prevHuRow.senderName = keep;
  say(/feladóneve/.test(threw), "④ az ország neve nélkül a lead-/vevő-levél NEM megy ki (a márka nem helyettesíti)", threw);
  snd.setRecipientCountryResolver(null);
  // Wiring: every adapter is wrapped; no other transport exists.
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const path = await import("node:path");
  const root = path.resolve(import.meta.dirname, "..", "src");
  const senderSrc = readFileSync(path.join(root, "email", "sender.ts"), "utf8");
  const get = senderSrc.slice(senderSrc.indexOf("export function getEmailSender"));
  say((get.match(/new PersonalSender\(/g) ?? []).length >= 2, "④ a getEmailSender minden ágon a PersonalSender-rel kezd (smtp és mock)");
  const files: string[] = [];
  const walk = (d: string): void => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".ts")) files.push(p); } };
  walk(root);
  const bypass = files.filter((f) => !f.endsWith(path.join("email", "sender.ts"))).filter((f) => {
    const t = readFileSync(f, "utf8");
    return /from "nodemailer"|implements EmailSender|new (Smtp|Mock)EmailSender\(/.test(t);
  }).map((f) => path.relative(root, f));
  say(!bypass.length, "④ nincs a küldési ponton kívüli levélküldő (nodemailer / saját EmailSender)", bypass);
}

// ⑤ THE SENDER-NAME MEASUREMENT (owner 2026-12-11: „mostantól fele - fele menjen országos egyedi név és citoviso”):
// the lead's arm decides the From NAME only; a later letter with no arm of its own takes the lead's recorded arm at
// the send point; nothing recorded → the country's person, as before.
{
  const snd = await import("../src/email/sender.js");
  process.env.OUTREACH_FOLLOWUP_SENDER_NAME_HR = "Ana Kovačić";
  snd.setRecipientCountryResolver(async (a) => (a.endsWith("@hr.test") ? "HR" : null));
  snd.setRecipientSenderArmResolver(async (a) => (a === "b@hr.test" ? "citoviso" : a === "a@hr.test" ? "orszag_nev" : null));
  const cold = { audience: "platform" as const, subject: "s", text: "t", lane: "cold" as const, country: "HR" };
  say(snd.coldDisplayName({ ...cold, senderArm: "citoviso" }, true) === "Citoviso", "⑤ „citoviso” ág → a feladó neve Citoviso");
  say(snd.coldDisplayName({ ...cold, senderArm: "orszag_nev" }, true) === "Ana Kovačić", "⑤ „orszag_nev” ág → az ország személyneve");
  say(snd.coldDisplayName({ ...cold, fromName: "Citoviso" }, true) === "Ana Kovačić", "⑤ ág nélkül → az ország személyneve (a builder neve nem számít)");
  const fb = await snd.personalizeMessage({ ...cold, to: "b@hr.test" });
  say(fb.senderArm === "citoviso" && snd.coldDisplayName(fb, true) === "Citoviso", "⑤ követő levél a B-s leadnek → a rögzített ág, Citoviso", fb);
  const fa = await snd.personalizeMessage({ ...cold, to: "a@hr.test" });
  say(snd.coldDisplayName(fa, true) === "Ana Kovačić", "⑤ követő levél az A-s leadnek → az ország személyneve", fa);
  const plainB = await snd.personalizeMessage({ audience: "platform", subject: "s", text: "t", to: "b@hr.test" });
  say(plainB.lane === "cold" && snd.coldDisplayName(plainB, true) === "Citoviso", "⑤ ország nélküli platform-levél a B-s leadnek → hideg sáv + Citoviso", plainB);
  const own = await snd.personalizeMessage({ ...cold, to: "b@hr.test", senderArm: "orszag_nev" });
  say(own.senderArm === "orszag_nev", "⑤ a levél saját ága (az első levél) nem íródik felül", own);
  const none = await snd.personalizeMessage({ ...cold, to: "new@hr.test" });
  say(none.senderArm === undefined && snd.coldDisplayName(none, true) === "Ana Kovačić", "⑤ rögzített ág nélkül → az ország személyneve", none);
  const house = await snd.personalizeMessage({ ...cold, to: "b@hr.test", party: "house" });
  say(house.senderArm === undefined, "⑤ házon belüli levél nem kap ágat", house);
  snd.setRecipientSenderArmResolver(async () => { throw new Error("db down"); });
  const err = await snd.personalizeMessage({ ...cold, to: "b@hr.test" });
  say(err.senderArm === undefined && snd.coldDisplayName(err, true) === "Ana Kovačić", "⑤ az ág-olvasás hibája → az ország személyneve, a levél megy", err);
  snd.setRecipientSenderArmResolver(null);
  snd.setRecipientCountryResolver(null);
  delete process.env.OUTREACH_FOLLOWUP_SENDER_NAME_HR;
}

if (failed) {
  console.error(`\n❌ country-sender-name-check: ${failed} hiba — levélben a tulaj neve / nem az ország személyneve (tulaj 2026-11-30, 12-06)`);
  process.exit(1);
}
console.log(`\n✅ country-sender-name-check${selfTest ? " --self-test" : ""}: rendben`);
process.exit(0);
