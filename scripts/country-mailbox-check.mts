// gate-runner: land-blocking — tartalmi kapu (nem HU hideg levél az ország saját postafiókjáról, annak hiányában a közös hideg fiókról riasztással — soha a tulajéról; tulaj + koordinátor 2026-11-30)
// ORSZÁGONKÉNTI POSTAFIÓK ŐR (tulaj 2026-11-30: „Ok” — ADR-0529, az ADR-0521 folytatása; §2c: automata szabály).
//
// MIT MÉR. Az ország-réteg MINDEN sorára (+ egy sor nélküli, név nélküli országra):
//   · a várt postafiók: a saját feladónév átírva (ékezet, cirill nélkül) @ a hideg domain; HU saját név nélkül: nincs;
//   · a hideg levél (a valódi renderelővel: renderDraft → senderParts aláírás) és a küldő From-szabálya
//     (sender.ts resolveSendFrom — ezzel küld az SMTP-adapter és ír a mock): a hideg levél From-ja = a sáv BEJÁRATOTT
//     fiókja (ajanlat@), a kijelzett név az ország személye, az aláírás e-mailje is a sáv-fiók (ADR-0604, mérve
//     2026-12-11: friss Gmailben a 12-07-i nagy.judit@ → SPAM, ugyanaz a levél az ajanlat@-ról → Elsődleges; a név
//     nem számít, a postafiók igen); az ország postafiókja a válaszolvasásé; SOHA nem a tulaj személyes postafiókja;
//   · postafiók nélkül (még nincs létrehozva, átnevezés után, vagy hiányzik a COLD_MAILBOX_* env) a levél NEM áll
//     le: a közös hideg fiókról megy (soha nem a tulajéról), a ház országonként naponta EGY riasztást kap, a
//     készenlét SÁRGA (nem piros), a Kiküldés kerete és a nem-nyitó levél bekapcsolható (koordinátor 2026-11-30);
//   · a válaszolvasó fióklistája (replyMailboxes): minden ország mostani ÉS régi postafiókja;
//   · a válasz ugyanabból a fiókból megy, ahová jött (answerMailbox); a platform-/válaszlevél feladója
//     semleges (nincs benne a tulaj neve, se a címben, se a kijelzett névben);
//   · bekötés: minden hideg-levél-építő hívás a src/-ben átadja az országot.
// A létrehozott állapotot MEMÓRIÁBAN szimulálja (az ország-pillanatkép objektumain) — a DB-be nem ír.
// A legrosszabb esettel fut: OUTREACH_FROM = a tulaj személyes postafiókja (őrszem-névvel; a tulaj neve a repóba nem kerül).
//
// --self-test: a detektor pirosra tud-e menni (a régi, ország nélküli szabállyal minden levél az ajanlat@-ról menne).
//
// Usage: npx tsx scripts/country-mailbox-check.mts [--self-test]

const HOME_SENTINEL = "Őrszem Hazai Személy";
process.env.OUTREACH_FOLLOWUP_SENDER_NAME = HOME_SENTINEL;
process.env.OUTREACH_FROM = `${HOME_SENTINEL} <orszem.hazai@citoviso.com>`;
process.env.OUTREACH_SENDER_EMAIL = "orszem.hazai@citoviso.com";
process.env.COLD_OUTREACH_FROM = "Citoviso <ajanlat@cold-gate.test>";
process.env.COLD_OUTREACH_SMTP_URL = "smtp://ajanlat%40cold-gate.test:x@smtp.cold-gate.test:587";
process.env.COLD_OUTREACH_DKIM_SELECTOR = "";
process.env.COLD_OUTREACH_DKIM_KEY_FILE = "";
process.env.COLD_MAILBOX_KEY = "gate-only-key";
process.env.COLD_MAILBOX_PROVIDER = "mock";
process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = process.env.SMS_PROVIDER || "mock";
for (const k of Object.keys(process.env)) if (k.startsWith("OUTREACH_FOLLOWUP_SENDER_NAME_")) delete process.env[k];

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const selfTest = process.argv.includes("--self-test");
const { allCountriesSync, refreshCountries } = await import("../src/country.js");
const { prepareMailLang } = await import("../src/i18n/mail.js");
const { loadPricing } = await import("../src/pricing.js");
const { renderDraft } = await import("../src/outreach/draft.js");
const mb = await import("../src/outreach/countryMailbox.js");
const { resolveSendFrom, platformFrom, carriesHomePersonName, coldDisplayName } = await import("../src/email/sender.js");
const { answerMailbox } = await import("../src/replies/answer.js");
const { countryReadiness } = await import("../src/countryReadiness.js");
const { draftFromConfig, blankDraft } = await import("../src/countryRules.js");
const { validateDispatch } = await import("../src/countryDispatch.js");
const { buildBehaviorMail } = await import("../src/outreach/behaviorMessageCopy.js");
const { buildTrialHelperEmail } = await import("../src/email/loginEmail.js");

let failed = 0;
const say = (ok: boolean, what: string, detail?: unknown): void => {
  if (ok) console.log(`✅ ${what}`);
  else {
    failed++;
    console.error(`❌ ${what}${detail === undefined ? "" : `\n     ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
  }
};
const LANE = "ajanlat@cold-gate.test";
// Fallback alerts land here (never the DB, never a mail).
const alerts: string[] = [];
mb.setMailboxFallbackSink(async (iso) => {
  alerts.push(iso);
});
const cfgMut = (await import("../src/config.js")).config.coldOutreach as { mailboxKey: string };
const OWNER_BOX = "orszem.hazai@citoviso.com";

/** The From of a cold letter to `cc` (null = the send refuses). */
function coldFrom(cc: string | null): string | null {
  try {
    return resolveSendFrom({ lane: "cold", country: cc }, true).address;
  } catch {
    return null;
  }
}

/** Put a mailbox into the in-memory row (what the provisioning writes) — never the DB. */
function simulate(iso: string, mailbox: string | null, old: string[] = []): void {
  const row = allCountriesSync().find((c) => c.iso2 === iso) as unknown as { senderMailbox: string | null; senderMailboxOld: string[] } | undefined;
  if (row) {
    row.senderMailbox = mailbox;
    row.senderMailboxOld = old;
  }
}

await loadPricing();
await refreshCountries();

// ① Transliteration (pure).
const tr: [string, string][] = [
  ["Ana Kovačić", "ana.kovacic"], ["Мария Иванова", "maria.ivanova"], ["Lucía Martínez", "lucia.martinez"],
  ["Camille Laurent", "camille.laurent"], ["Giulia Rossi", "giulia.rossi"], ["Ana Ferreira", "ana.ferreira"],
  ["Łucja Ślęzak-Ørsted", "lucja.slezak.orsted"], ["Jürgen Groß", "jurgen.gross"], ["Đurđa Šimić", "durda.simic"],
];
for (const [name, want] of tr) say(mb.mailboxLocalPart(name) === want, `átírás: „${name}” → ${want}`, mb.mailboxLocalPart(name));

if (selfTest) {
  // The OLD rule (2026-12-06..12-11): the cold letter FROM the country's fresh box — the detector must see it red.
  const hr = allCountriesSync().find((c) => c.iso2 === "HR");
  if (hr) {
    simulate("HR", mb.expectedMailbox("HR", hr));
    const old = mb.countryMailbox("HR");
    say(old !== null && old !== LANE, "régi szabály (12-06..12-11): From = az ország friss fiókja — a kapu ezt pirosnak látja (From ≠ a sáv-fiók)", old);
    say(coldFrom("HR") === LANE, "a mostani szabály a sáv-fiókot adja (a detektor zöldje)", coldFrom("HR"));
  }
  say(carriesHomePersonName(process.env.OUTREACH_FROM!), "a detektor elkapja a tulaj nevét a feladóban");
  say(carriesHomePersonName("Citoviso <orszem.hazai@citoviso.com>"), "… a címben is (kijelzett név nélkül)");
  say(!carriesHomePersonName("Citoviso <info@citoviso.com>"), "… a semleges címet nem jelöli");
} else {
  const rows = allCountriesSync();
  say(rows.some((c) => c.iso2 === "HU"), "az ország-rétegben van HU sor");

  // ② Every row: expected mailbox, readiness without / with it, the letter's From, the signature.
  // Owner 2026-12-06 („Minden ország saját személynév-specifikus feladóként szerepel … külön generált
  // e-mail-címről”): HU is no exception — no name or no mailbox → the letter does NOT go (never the shared box).
  const hu = rows.find((c) => c.iso2 === "HU") as unknown as { senderName: string | null } | undefined;
  if (hu && !hu.senderName) {
    say(mb.expectedMailbox("HU") === null, "HU saját név nélkül: nincs postafiók (a tulaj neve soha nem lesz postafiók)", mb.expectedMailbox("HU"));
    say(coldFrom("HU") === null && coldFrom(null) === null, "HU név nélkül: a hideg levél NEM megy ki (a közös fiók nem helyettesíti)", coldFrom("HU"));
    let threw = "";
    try { coldDisplayName({ lane: "cold", country: "HU", fromName: "Citoviso" }, true); } catch (e) { threw = (e as Error).message; }
    say(/feladóneve/.test(threw), "HU név nélkül: a feladó-név szabály is megállítja a levelet", threw);
    hu.senderName = "Nagy Judit"; // the gate's in-memory HU row gets a name like the provisioning gives it — never the DB
  }
  for (const c of rows) {
    const home = c.iso2 === "HU";
    const want = mb.expectedMailbox(c.iso2, c);
    say(Boolean(want && want.endsWith("@cold-gate.test") && !/[^a-z0-9.@-]/.test(want)), `${c.iso2}: várt postafiók ${want} (ékezet/cirill nélkül, a hideg domainen)`, want);
    // Without a created mailbox: the send REFUSES (owner 12-06), the house is alerted once, the readiness is YELLOW.
    simulate(c.iso2, null);
    const rNo = await countryReadiness(c.iso2, { lang: "hu", draft: draftFromConfig(c) });
    const chNo = rNo.items.find((i) => i.key === "channel");
    say(chNo?.state === "warn", `${c.iso2} postafiók nélkül: a kiküldési csatorna SÁRGA (a levél áll, a rendelés nem)`, chNo);
    mb.setMailboxFallbackSink(async (iso) => { alerts.push(iso); });
    alerts.length = 0;
    const fb = (() => { try { return resolveSendFrom({ lane: "cold", country: c.iso2 }, true); } catch { return null; } })();
    coldFrom(c.iso2);
    await new Promise((r) => setTimeout(r, 0));
    say(fb === null, `${c.iso2} postafiók nélkül: a hideg levél NEM megy ki (sem a közös, sem a tulaj fiókjáról)`, fb);
    say(alerts.filter((a) => a === c.iso2).length === 1, `${c.iso2} postafiók nélkül: a ház EGY riasztást kap (két levélre is egyet), a gép létrehozza a fiókot`, alerts);
    // The env missing (COLD_MAILBOX_KEY): even a created mailbox cannot log in → refused, with an alert.
    simulate(c.iso2, want);
    const key = cfgMut.mailboxKey;
    cfgMut.mailboxKey = "";
    mb.setMailboxFallbackSink(async (iso) => { alerts.push(iso); });
    alerts.length = 0;
    const fbEnv = (() => { try { return resolveSendFrom({ lane: "cold", country: c.iso2 }, true); } catch { return null; } })();
    await new Promise((r) => setTimeout(r, 0));
    const rEnv = await countryReadiness(c.iso2, { lang: "hu", draft: draftFromConfig(c) });
    // An answer meant to leave from the country box (answerMailbox) in a process without the key: the lane's box, not a failed login.
    const ansEnv = resolveSendFrom({ lane: "cold", country: c.iso2, fromAddress: want! }, true);
    cfgMut.mailboxKey = key;
    say(fbEnv === null && alerts.includes(c.iso2), `${c.iso2} env nélkül (COLD_MAILBOX_KEY): a levél nem megy ki, riasztással`, { fbEnv, alerts });
    say(rEnv.items.find((i) => i.key === "channel")?.state === "warn", `${c.iso2} env nélkül: a kiküldési csatorna SÁRGA`);
    say(ansEnv.address === LANE && ansEnv.via === "fallback", `${c.iso2} env nélkül: a válasz a közös hideg fiókról megy (nem bukik el a belépésen)`, ansEnv);
    simulate(c.iso2, null);
    // Created: ready, From = the lane's seasoned box, the signature names it too, never the country's fresh box nor the owner's.
    simulate(c.iso2, want);
    const rYes = await countryReadiness(c.iso2, { lang: "hu", draft: draftFromConfig(c) });
    const chYes = rYes.items.find((i) => i.key === "channel");
    say(chYes?.state !== "bad", `${c.iso2} postafiókkal: a kiküldési csatorna nem piros a postafiók miatt`, chYes);
    const from = coldFrom(c.iso2);
    say(from === LANE && from !== want, `${c.iso2}: a hideg levél From-ja = a bejáratott sáv-fiók (${LANE}), nem az ország friss fiókja`, from);
    let shown = "";
    try { shown = coldDisplayName({ lane: "cold", country: c.iso2, fromName: "Citoviso" }, true) ?? ""; } catch { /* no name */ }
    say(Boolean(shown) && shown !== "Citoviso", `${c.iso2}: a kijelzett név az ország személye (${shown})`, shown);
    say(from !== OWNER_BOX && !carriesHomePersonName(from ?? ""), `${c.iso2}: a From nem a tulaj fiókja`, from);
    const lang = await prepareMailLang(c.defaultLang);
    const d = renderDraft({ leadName: "Őrteszt Apartman", region: "", qualification: null, segment: "nincs_honlap", rating: null, token: "abcdefghijklmnopqrstuvwx", lang, planCount: 1, trialDays: 14, country: c.iso2 } as Parameters<typeof renderDraft>[0]);
    say(d.parts.sigMail.startsWith(LANE), `${c.iso2}: a levél aláírásának válaszcíme = a sáv-fiók (a From)`, d.parts.sigMail);
    say(!d.body.includes(OWNER_BOX) && !d.body.includes(want!), `${c.iso2}: a levél törzsében nincs más feladó-cím (sem a tulajé, sem az ország friss fiókja)`);
    const beh = buildBehaviorMail({ lang, leadName: "Őrteszt", trigger: "price", link: "https://x.test/p", priceList: null, trialDays: null, planCount: 1, to: "a@b.test", trialHost: null, unsubscribeLink: "https://x.test/u", privacyLink: "https://x.test/pr", identity: "Őr Kft.", helperName: null, fromName: "Őr", country: c.iso2 } as never);
    const behFrom = resolveSendFrom(beh.message, true);
    say(behFrom.address === LANE, `${c.iso2}: a viselkedés-levél is a sáv-fiókról`, behFrom);
    // Owner 2026-12-06 („minden levél” from the country's watched mailbox): the trial helper letter too.
    const helper = buildTrialHelperEmail({ to: "a@b.test", username: "u", setPasswordUrl: "https://x.test/j", loginUrl: "https://x.test/l", siteName: "Őr Ház", contactName: null, daysLive: 6, daysLeft: 8, trialUntilIso: "2026-12-20", heroHeading: null, helperName: "Őr", fromName: "Őr", lang, country: c.iso2 });
    const helperFrom = resolveSendFrom(helper, true);
    say(helperFrom.address === LANE && (helper.html ?? "").includes(LANE) && !(helper.html ?? "").includes(want!), `${c.iso2}: a próbázói (7. napi) levél is a sáv-fiókról, az aláírás válaszcíme is az`, helperFrom);
    // Rename: a new mailbox is due; until it exists the country is not ready; the old one stays read.
    if (!home) {
      const renamed = { ...c, senderName: "Petra Novak" };
      const want2 = mb.expectedMailbox(c.iso2, renamed);
      say(want2 !== want && !mb.mailboxReady(c.iso2, renamed as typeof c) && mb.mailboxFallback(c.iso2, renamed as typeof c), `${c.iso2} átnevezve: új postafiók kell (${want2}), addig nem küld`);
      const after = { ...renamed, senderMailbox: want2, senderMailboxOld: [want!] };
      say(mb.replyMailboxes([after]).includes(want!) && mb.replyMailboxes([after]).includes(want2!), `${c.iso2} átnevezve: a válaszolvasó a régi és az új fiókot is olvassa`);
    }
    // The answer leaves from the mailbox the reply came to.
    say(answerMailbox(want) === want, `${c.iso2}: a válasz a(z) ${want} fiókból megy vissza`);
    // The display name: whatever the builder passed (a brand, an old experiment variant), the cold letter shows
    // the country's person (owner 12-06) — the platform letter keeps the builder's.
    const own = c.iso2 === "HU" ? "Nagy Judit" : c.senderName;
    say(coldDisplayName({ lane: "cold", country: c.iso2, fromName: "Citoviso" }, true) === own, `${c.iso2}: a hideg levél kijelzett feladója mindig az ország személyneve („${own}”), nem a márka / kísérleti név`);
    say(coldDisplayName({ fromName: "Citoviso" }, true) === "Citoviso", `${c.iso2}: a platform-levél neve érintetlen`);
  }

  // ③ A foreign country without a row: no name → no mailbox; never the owner's box, readiness red for the NAME (ADR-0521).
  const deFrom = coldFrom("DE");
  say(mb.expectedMailbox("DE") === null && deFrom !== OWNER_BOX && !carriesHomePersonName(deFrom ?? ""), "DE (sor és név nélkül): nincs postafiók, a levél sosem a tulaj fiókjáról", deFrom);
  const rDe0 = await countryReadiness("DE", { lang: "hu", draft: { ...blankDraft("DE"), senderName: "" } });
  say(rDe0.items.find((i) => i.key === "channel")?.state === "bad", "DE név nélkül: a csatorna PIROS (saját feladónév kell — ADR-0521)");
  const rDe = await countryReadiness("DE", { lang: "hu", draft: { ...blankDraft("DE"), senderName: "Lena Schmidt" } });
  say(rDe.items.find((i) => i.key === "channel")?.state === "warn", "DE névvel, de postafiók nélkül: a csatorna SÁRGA (a levél áll, riasztás + a gép létrehozza)");

  // ④ The replies collector's list: every row's current and old mailboxes.
  const list = mb.replyMailboxes();
  const missing = allCountriesSync().flatMap((c) => [c.senderMailbox, ...c.senderMailboxOld]).filter((a): a is string => Boolean(a)).filter((a) => !list.includes(a));
  say(list.length > 0 && !missing.length, `a válaszolvasó fióklistája minden ország-postafiókot tartalmaz (${list.length})`, missing);
  say(answerMailbox(LANE) === LANE && answerMailbox("info@citoviso.com") === null && answerMailbox(null) === null, "válasz: a hideg fiókba jött → onnan; a platform-fiókba jött → a platform-fiókból");

  // ⑤ Neutral platform sender (answers, customer mail): never the owner's personal mailbox / name.
  const pf = platformFrom();
  say(!carriesHomePersonName(pf) && pf.includes("info@citoviso.com"), `a platform-feladó semleges: ${pf}`, pf);
  const plat = resolveSendFrom({}, true);
  say(plat.address === "info@citoviso.com" && plat.via === "platform", "platform-levél From-ja: info@citoviso.com (nem a tulaj postafiókja)", plat);
  say(resolveSendFrom({ fromAddress: "foglalas@citoviso.com" }, true).address === "foglalas@citoviso.com", "a beállított platform-alias (foglalas@) marad");
  say(resolveSendFrom({ fromAddress: OWNER_BOX }, true).address !== OWNER_BOX, "a tulaj postafiókja platform-aliasként sem kerül feladónak");

  // ⑥ Wiring: every cold-letter builder call in src/ passes the country (a forgotten one would send from ajanlat@).
  const files: string[] = [];
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith(".ts")) files.push(p);
    }
  };
  walk("src");
  const unwired: string[] = [];
  for (const f of files) {
    if (f.startsWith(path.join("src", "console"))) continue; // previews (never sent)
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\b(buildOutreachEmail|buildNonOpenerEmail|buildBehaviorMail|buildTrialHelperEmail)\(/g)) {
      const at = m.index ?? 0;
      if (/function\s+$/.test(src.slice(Math.max(0, at - 10), at))) continue;
      const call = src.slice(at, at + 1400);
      if (!/\bcountry\s*[:,]/.test(call)) unwired.push(`${f}:${src.slice(0, at).split("\n").length} ${m[1]}`);
    }
  }
  say(!unwired.length, "minden hideg-levél-építő hívás átadja az országot", unwired);

  // ⑦ New-country flow (owner 2026-12-01: „a folyamatnak új ország nyitása … részének kell lennie”): saving,
  // opening and resuming a country each make its mailbox — no manual step; a fallback letter retries it too.
  const fnBody = (file: string, fn: string): string => {
    const src = readFileSync(file, "utf8");
    const at = src.indexOf(`export async function ${fn}(`);
    if (at < 0) return "";
    const next = src.indexOf("\nexport ", at + 10);
    return src.slice(at, next < 0 ? undefined : next);
  };
  for (const [file, fn] of [["src/countryStore.ts", "saveCountry"], ["src/countryLifecycle.ts", "launchCountry"], ["src/countryLifecycle.ts", "resumeCountry"]] as const) {
    say(/ensureCountryMailbox\(/.test(fnBody(file, fn)), `új ország folyamata: ${fn} (${file}) létrehozza a postafiókot (ensureCountryMailbox)`);
  }
  const sinkSrc = readFileSync("src/outreach/countryMailbox.ts", "utf8");
  const sinkAt = sinkSrc.indexOf("const realFallbackSink");
  say(sinkAt > 0 && /ensureCountryMailbox\(/.test(sinkSrc.slice(sinkAt, sinkSrc.indexOf("\n};", sinkAt))), "közös fiókról ment levél után a gép (éles gépen) megpróbálja létrehozni a hiányzó postafiókot");
}

if (failed) {
  console.error(`\n❌ country-mailbox-check: ${failed} hiba — országos postafiók / semleges feladó (tulaj 2026-11-30)`);
  process.exit(1);
}
console.log(`\n✅ country-mailbox-check${selfTest ? " --self-test" : ""}: rendben`);
process.exit(0);
