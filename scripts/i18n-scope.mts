// DERIVED i18n scope guard (ADR-0070 ②) — the list is no longer the doctrine.
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t (gate-scope-check méri)
//
// ⛔ WHY: the doctrine used to reach exactly as far as a HAND-KEPT file list, and
// that failed twice the same way: a file that builds customer text simply never
// got listed, every gate stayed green, and the miss surfaced only by luck or by
// the owner's own eyes. The last hole was src/outreach/draft.ts — the ENTIRE
// cold-outreach subject+body, 0 T() calls, masked only by the ADR-0036 country
// gate happening to keep every recipient Hungarian.
//
// WHAT THIS DOES: it DERIVES which files can put text in front of a customer,
// from the import graph — no human memory involved:
//
//   seed   = every file that imports the mail adapter (src/email/sender.js),
//            i.e. everything that can actually SEND;
//   scope  = the seeds plus their transitive imports (text is typically built in
//            a helper the sender-caller imports — draft.ts is exactly that);
//   flag   = scope ∩ { files containing Hungarian-looking string literals } that
//            are NEITHER on I18N_SOURCES NOR a justified exception.
//
// The hand lists remain, but demoted: I18N_SOURCES says "wrapped and harvested",
// EXCEPTIONS says "deliberately not translated, and here is why". A NEW file that
// feeds the mail path with Hungarian text is caught the moment it exists.
//
//   npx tsx scripts/i18n-scope.mts            — the gate
//   npx tsx scripts/i18n-scope.mts --self-test — red self-test (must detect)

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { I18N_SOURCES } from "./i18n-sources.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

/**
 * Files inside the derived scope that hold Hungarian text ON PURPOSE, each with
 * the reason it is exempt. Every entry is a hole — keep it short and justified.
 */
const EXCEPTIONS: Readonly<Record<string, string>> = {
  // Legal wording is a per-country LEGAL pack (§B.18, ADR-0067 ②): a mistranslated
  // ÁSZF is a liability, not a UI bug. Never machine translation.
  "src/legal.ts": "jogi szöveg — országonkénti JOGI csomag, nem gépi fordítás",
  // HR dev-próba 2026-11-23: booking/requests.ts imports DEFAULT_UNIT_NAME to translate it for the guest
  // (shownUnitName). The literal is a STORED identifier (the whole-place unit's DB name), never printed as is.
  // 2026-12-05: the behaviour message (outreach/behaviorMessage.ts) asks sentLinkFresh() before it calls a lead back
  // to the page (ADR-0570 freshness gate). The refresher's Hungarian literals are refresh-ladder reasons for the
  // coordinator's list and logs — the gate answers a boolean, no string of it reaches a letter.
  "src/generator/sentPlanRefresh.ts": "a régi tervek frissítőjének operátori okai/naplói — a viselkedés-üzenet csak a boolean kapuját (sentLinkFresh) hívja",
  "src/tenant/units.ts": "tárolt egység-azonosító („A szállás egésze” a site_unit.name-ben) — kiírásnál shownUnitName / unitLabel fordítja",
  // ADR-0450 (ország-réteg 3/2): the guest letter's tax row asks the lodging's country
  // (tenant/siteCountry.ts → country.ts), and the inbound request reads its pin's country
  // (intake/mockRequest.ts → scraper/enrichGeo.ts). Their Hungarian literals are operator
  // errors and logs (a fatal boot error, a progress line) — none reaches a customer.
  // ADR-0563: the configurator (mock offer) now reads the partner proof from searchProof.ts. Its Hungarian
  // literals are operator logs and the AI sentence's SOURCE note (AI_PROOF.source) — the letter/offer text
  // itself is built with T() in experimentCopy.ts (partnerProofSentences).
  "src/outreach/searchProof.ts": "operátori napló + az AI-mondat forrás-jegyzete — a vevő-szöveg T()-vel az experimentCopy.ts-ben",
  "src/country.ts": "operátori hiba-/naplószöveg (az ország-réteg nem olvasható) — vevőhöz nem jut",
  "src/scraper/enrichGeo.ts": "operátori napló (Nominatim-dúsítás folyamatjelzése) — vevőhöz nem jut",
  // NEMZETKÖZI B: the lead-clock's Hungarian literals are the operator-facing reasons a follow-up
  // waits (dispatch note, CLI, run summary) — never a text of a letter or SMS.
  "src/outreach/leadClock.ts": "operátori ok (miért vár az utánkövető) — vevőhöz nem jut",
  // 2026-11-24: the rendered-mock quality gate's Hungarian literals are the operator-facing reasons
  // a send is skipped (dispatch note, send log, CLI report) — never a text of a letter or a page.
  "src/outreach/mockRenderGate.ts": "operátori ok (miért bukott a renderelt mock a minőségkapun) — vevőhöz nem jut",
  "src/outreach/mockQaReview.ts": "operátori ok (a minőségi kolléga ítélete / hiánya a kiküldés előtt) — vevőhöz nem jut",
  // ADR-0462 kísérlet-motor: the Hungarian literals are the guard's house alert (alertHouse → the
  // operator's mailbox) and logs. The variant WORDING a lead reads is not in this file: it is the
  // catalog row (outreach_variant.template), used for Hungarian letters ONLY (assignVariants gives a
  // foreign letter the control), and the sender variant is the configured person name + the brand.
  "src/outreach/experiment.ts": "operátori riasztás/napló (kísérlet-őr) — a vevő-szöveg a katalógusból jön, csak magyar levélre",
  // ORSZÁG-RÉTEG 3/7 (ADR-0458): the market gate's REASONS (why a country is shut) are operator
  // text — the console log and the coming „Országok” lap; the legal pack's own texts live in the
  // country packs (legalPack.ts), never in these lines. None reaches a customer.
  "src/markets.ts": "operátori ok-szöveg (miért zárt egy piac) — vevőhöz nem jut",
  "src/legalPack.ts": "operátori ok-/naplószöveg a csomag teljességéről; a jogi szöveg az országcsomagban — vevőhöz nem jut",
  "src/legalPackCountry.ts": "a jogi csomag ország-réteges olvasója (operátori szöveg nincs benne) — vevőhöz nem jut",
  // DATA registries: their literals are harvested BY FIELD NAME (extract-i18n) and
  // translated at render time via T(lang, m.label). Wrapping them here would break
  // the harvest (ADR-0067 ②).
  "src/modules.ts": "adat-regiszter — mezőnév szerinti betakarítás fordítja",
  "src/moduleConfig.ts": "adat-regiszter — mezőnév szerinti betakarítás fordítja",
  "src/domains.ts": "adat-regiszter (domain-ajánló szótöve) — nem levél-szöveg",
  // ADR-0344 C2: the long-date helpers. The Hungarian month/weekday names ARE the hu
  // branch of a formatter; every other pack goes through Intl in the reader's locale.
  // ADR-0443: the money path's operator-facing texts — the OSS alert goes to the OWNER
  // (Hungarian operator), the tax-counter reasons and the region errors are operator log /
  // console lines; none of them reaches a buyer.
  "src/console/ossAlert.ts": "operátori riasztás (tulajnak, magyarul) — nem vevő-szöveg",
  "src/billing/taxCounters.ts": "adó-számláló indoklása — operátori napló/riasztás, nem vevő-szöveg",
  "src/payment/orderRegion.ts": "régió-feloldás hibaüzenete — operátori napló, nem vevő-szöveg",
  "src/text/day.ts": "dátum-formázó — a magyar hónap/nap nevek a hu-ág, más nyelv Intl-en",
  // ADR-0344: the trial lapse/notice runner and its wired senders — operator log lines
  // and ledger details only; the letter's wording lives in src/email/trialEmail.ts.
  "src/trial/expiry.ts": "operátori napló + ledger-részlet; a levél szövege trialEmail.ts",
  "src/trial/notices.ts": "operátori hibaüzenet a ledgerbe; a levél szövege trialEmail.ts",
  "src/trial/loginReminders.ts": "operátori hibaüzenet a ledgerbe; a levél és az SMS szövege loginEmail.ts",
  // ADR-0425: the escalation runner — ledger details + operator log; the letter / SMS wording lives
  // in loginEmail.ts, the MMS band in liveShot.ts (T()); the ASCII MMS subject is HU-only by channel.
  "src/trial/escalation.ts": "operátori hibaüzenet a ledgerbe + ASCII MMS-tárgy; a levél és az SMS szövege loginEmail.ts",
  // The MMS adapter: its error strings are operator-facing results (ledger / console), never sent.
  "src/mms/sender.ts": "operátori hibaüzenet (küldés eredménye) — sosem megy ki a vevőnek",
  "src/trial/retention.ts": "operátori napló + ledger-részlet (törlés-jelentés, megtagadás oka); a törlés-levél szövege trialEmail.ts",
  // The free-trial watch (0100): its e-mail + SMS go to the OPERATOR (getAlertRecipients),
  // like payLinkAlert / multilangResume — never to the trialist.
  "src/trial/watch.ts": "belső tulaj-riasztás (elakadt ingyenes próba) — a címzett az operátor, nem vevő",
  // ADR-0340: the dashboard answer. The letter's subject and body are the OPERATOR's own
  // text (typed or Poe's suggestion, in the lead's language) — nothing is composed here;
  // the Hungarian literals are operator-facing outcomes / validation messages.
  "src/replies/answer.ts": "operátor írta levél-szöveg; a magyar literálok operátori hiba-/állapot-üzenetek",
  // ADR-0421: the partner sheet's manual e-mail/SMS — the operator types the letter; the Hungarian
  // literals are console-only states, validation and guard reasons. store.ts reaches the sender
  // only through the lazy inbound hand-off to partnerMessages (no outgoing text of its own).
  "src/console/partnerMessages.ts": "operátor írta levél-szöveg; a magyar literálok operátori állapot-/hiba-üzenetek",
  "src/replies/store.ts": "csak a bejövő átadás miatt ér el a küldőig (partnerMessages); saját kimenő szöveg nincs",
  "src/replies/answerRules.ts": "operátori validációs üzenetek; a levélbe nem kerül komponált szöveg",
  "src/replies/translation.ts": "csak az answer.ts importja miatt ér el a küldőig (0167); a magyar literálok Bábel letételének operátori hibaüzenetei, levélbe nem kerülnek",
  // ADR-0287: az eszkalációs emlékeztető (escalationFollowup.ts) innen veszi a küldési
  // ablak ÓRÁIT és a budapesti falióra-számítást. A fájl magyar literáljai operátori/relé
  // napló-okok (mmsPullBlocks) — levélbe egyik sem kerül.
  "src/sms/sendWindow.ts": "küldési ablak (órák + Budapest-idő) — a magyar literálok operátori napló-okok, levélbe nem kerülnek",
  // 2026-09-27: a foglalási levél innen veszi az elérhetőség-szabályt (effectiveContact,
  // displayPhone). A fájl magyar literáljai a CONTACT_ERRORS admin-űrlap hibakulcsai,
  // amiket a nézet T()-vel fordít — levélbe egyik sem kerül.
  "src/tenant/contact.ts": "admin-űrlap hibakulcsok (a nézet T()-vel fordítja) — levélbe nem kerül",
  // Operator-only pipeline reporting: reasons shown in the CONSOLE RUN REPORT,
  // never sent to the recipient (the mail body comes from draft.ts).
  "src/outreach/sendBatch.ts": "operátor-riport (skip-okok) — a címzett sosem látja",
  // ADR-0348: the retroactive trial campaign pulls these into the mail graph. Their Hungarian
  // is operator-facing (gate reasons, slug words, the Elek park's fixed lead name) — the
  // letter's and the SMS's wording come from trialCampaignEmail.ts (I18N_SOURCES).
  "src/outreach/sendOutreachSms.ts": "hideg SMS kapu-láncának operátori okai — a kampány-SMS szövege trialCampaignEmail.ts",
  "src/conversion/provision.ts": "aldomain-tervezés (slug) + operátori okok — a levélbe csak a slug kerül, szöveg nem",
  "src/elek/park.ts": "az Elek teszt-park lead-nevének konstansa — teszt-lead felismerés, levélbe nem kerül",
  // A generáláskori őr-verdiktek megnevezése és indok-sora a KONZOL képernyőjén jelenik
  // meg (piszkozat-lap piros csík + a küldés-megerősítő felugró). A levél törzse a
  // draft.ts-ből jön; ide egyetlen betű sem jut el a címzetthez. A felugró SAJÁT feliratai
  // a views.ts-ben T()-vel készülnek — ez a fájl csak magát a leletet nevezi meg.
  "src/outreach/mockVerdictGate.ts": "őr-verdikt megnevezése/indoka — operátor/kurátor látja, a levélbe nem kerül",
  "src/outreach/sharedContactGate.ts": "közös-elérhetőség kapu indoka — az operátor látja a konzolon, a levélbe nem kerül",
  "src/scraper/lodgingMatch.ts": "szállás-egyezés kapu indoka (csak-településnév / város messze a ponttól) — a küldés kihagyási oka, az operátor látja a konzolon, a levélbe nem kerül",
  "src/outreach/outreachCheck.ts": "§C-kapu indoklásai — operátori verdikt-szöveg",
  "src/generator/provenanceCheck.ts": "§A-kapu verdikt-indoklásai — operátor/kurátor látja",
  "src/scraper/persist.ts": "scrape-összegző a konzol futás-riportjában — operátor látja",
  // ADR-0080: az SMS törzse KÉSZRE FORDÍTVA érkezik (billingEmail.ts, T()); ez a
  // fájl csak a kézbesítés kimenetelét naplózza az operátornak.
  "src/sms/sender.ts": "SMS-transzport — magyar szöveg csak operátor-napló, a törzs T()-ből jön",
  "src/sms/encoding.ts": "SMS-kódolás (GSM-7 ábécé, szeletszám, ékezet-lehajtás) — nincs benne felirat, a törzs T()-ből jön",
  // ADR-0095 ④: az Elek-küldés-őr hibaüzenete fejlesztő/operátor-napló — címzetthez
  // soha nem jut (pont az a dolga, hogy a levél NE menjen ki).
  "src/email/sender.ts": "levél-transzport — az Elek-őr/blokk-napló magyarja operátornak szól, a levél-törzs a hívóból jön",
  "src/payment/service.ts": "webhook-diszpécser — magyar szöveg csak operátor-napló (console.*)",
  // A vendég-levél .ics melléklete miatt került a levél-gráfba (2026-09-06): az
  // egyetlen magyarja a portál-FEED „Foglalt" default-SUMMARY-je — azt a Booking.com
  // gépe olvassa, nem a vendég; a vendég-eseményt a hívó a szállás NEVÉVEL tölti.
  // ADR-0367 (Elek 2026-10-11): a portál-szinkron levelei (syncMail.ts) TÍPUST importálnak innen,
  // ettől került a levél-gráfba. A magyarja az admin-naptár hónapnevei + a portál-név tárolt
  // értéke (calendar_link.provider) — levélbe egyik sem kerül, a levél szövege syncMail.ts-é.
  "src/tenant/availability.ts": "admin-naptár hónapnevek + tárolt portál-név; a levélbe csak típus-import, a levél szövege syncMail.ts",
  "src/booking/ical.ts": "iCal-réteg — a „Foglalt” default a portál-feedé (gépi fogyasztó), a vendég-ICS SUMMARY-je adat",
  // ADR-0094 ②: a settlement pay-link levél diszpécsere. Külön modul PONT azért,
  // hogy a public.ts ne váljon levél-seeddé; a vevő-szöveg a domainEmail.ts-ből
  // (I18N_SOURCES) jön, itt csak operátor-napló magyar.
  "src/domains/settlementNotify.ts":
    "levél-diszpécser — magyar szöveg csak operátor-napló; a levél-törzs a domainEmail.ts-ből jön",
  // ADR-0098/b+c: az AAM-limit riasztás címzettje MAGA A TULAJ/operátor (belső
  // üzemi levél+SMS a konzol /settings címzettjeire), nem vevő — §B.18 hatókörén
  // kívül; a magyar itt a levél-törzs SZÁNDÉKOSAN.
  "src/console/aamAlert.ts": "belső tulaj-riasztás (AAM-keret) — a címzett az operátor, nem vevő",
  // 2026-09-13: a megrekedt rendelés (vevő megrendelt, de pay-linket nem kapott)
  // riasztása ugyanaz a fajta belső üzemi levél+SMS, mint az AAM-riasztás — a
  // címzett a TULAJ a konzol /settings címzettjein. A VEVŐ-nek szánt mondat nem itt
  // születik, hanem a konfigurátor futtatójában, tr()-rel.
  "src/console/payLinkAlert.ts": "belső tulaj-riasztás (megrekedt rendelés) — a címzett az operátor, nem vevő",
  // 2026-09-29: a ház-riasztás (elhasalt időzítő / foglalási levél / fizetési webhook) —
  // ugyanaz a fajta belső üzemi levél, a címzett az app_setting.alert_email (a TULAJ),
  // vevőhöz vagy vendéghez ez a szöveg soha nem jut el.
  "src/outreach/ownCopyDigest.ts": "a tulaj belső másolat-összesítője a hideg levelekről (2026-11-30) — a címzett a tulaj (EMAIL_BCC), nem vevő",
  // 2026-12-01 (ADR-0532): the one-letter-a-day guard's house alert and the operator notes / reasons of the cold-letter log.
  "src/outreach/delivered.ts": "a kiküldési-sor jegyzetének magyar előtagjai (VISSZAPATTANT …) és a kézbesítés SQL-je — operátori jelölés, a leadhez nem kerül",
  "src/outreach/addressDeliverable.ts": "a küldés előtti cím-ellenőrzés operátori oka (nincs MX/A, korábbi végleges visszapattanás) — a kiküldési sor jegyzetébe kerül, a leadhez soha",
  "src/outreach/coldMailLog.ts": "operátori napló, kiküldési-sor jegyzet és ház-riasztás (napi egy-levél őr) — a címzett az operátor, a leadhez nem kerül",
  "src/console/houseAlert.ts": "belső tulaj-riasztás (időzítő / foglalási levél / webhook hiba) — a címzett az operátor, nem vevő",
  "src/console/paymentAlert.ts": "belső tulaj-riasztás (sikeres fizetés, ADR-0414) — a címzett az operátor, nem vevő",
  "src/billing/invoiceMirror.ts": "belső bizonylat-tükör (invoice → accounting_document, ADR-0414) — megjegyzés-szövege a konzol könyvelési sora, nem vevő-szöveg",
  "src/invoicing/keyGuard.ts": "a houseAlert az isLiveHost-ért importálja (ADR-0279); magyar szövege a dev-számlázást letiltó operátor-hibaüzenet — levélbe nem kerül",
  // ADR-0112: a törött mobil-pár feladás-riasztása ugyanaz a fajta belső üzemi
  // levél+SMS, mint az AAM-riasztás — a címzett a TULAJ, nem a lead. A leadnek
  // szánt SMS-törzs nem itt születik, hanem a draft.ts renderPairSmsDraft-jában
  // (I18N_SOURCES), ide csak a riasztás és az operátor-napló magyarja kerül.
  "src/outreach/pairRepair.ts": "belső tulaj-riasztás (törött pár) — a címzett az operátor; a lead SMS-e a draft.ts-ből jön",
  // ADR-0103 / 2026-09-09: a .hu Nyilvántartó megerősítő linkjéről szóló riasztás.
  // A címzett a TULAJ saját postafiókja és telefonja (getAlertRecipients), vevőhöz
  // vagy leadhez ez a szöveg soha nem jut el — és nem is fordítandó: a hivatkozott
  // felület (cfm.drr.hu) maga is magyar.
  "src/domains/registryConfirmWatch.ts":
    "belső tulaj-riasztás (.hu megerősítő link) — a címzett a tulaj, vevőhöz sosem jut el",
  // A pár-javítás húzta be a levél-gráfba (a riasztás importálja az SMS-felét): a
  // magyarja operátornak szóló művelet-visszajelzés a konzol piszkozat-oldalán
  // („a páros küldése elindult", kapu-indoklások) — a leadnek menő szöveg a
  // renderPairSmsDraft-ból származik, T()-vel.
  "src/outreach/sendOutreachPair.ts": "operátori művelet-visszajelzés + kapu-indoklás — a lead SMS-e a draft.ts-ből jön",
  // The owner's own wording (approval page): its Hungarian literals are the save-refusal
  // reasons shown to the operator; the lead's text is composeBody/renderPairSmsDraft (T())
  // or the owner's own typed text, never a literal of this file.
  "src/outreach/copyOverride.ts": "operátori mentés-elutasítási indok — a lead szövege a draft.ts-ből (T()) vagy a tulaj saját szövege",
  // A riasztás húzta be a levél-gráfba; a magyarja konzol-felirat/riport, levél-törzsbe
  // nem folyik (az aamAlert.ts a saját szövegét építi).
  "src/console/partnerData.ts": "konzol-adatréteg — magyarja operátor-felirat, levél-törzsbe nem folyik",
  "src/intake/mockRequest.ts":
    "a minta-igénylő űrlap válaszai a PUBLIKUS honlapon élnek — az ma egynyelvű magyar (§B.18 post-pilot adósság, ott konvertálandó)",
  // ADR-0118: az elakadt, KIFIZETETT generálás feladás-riasztása — ugyanaz a fajta
  // belső üzemi levél+SMS, mint az AAM- és a pár-riasztás: a címzett a TULAJ/operátor
  // (getAlertRecipients), vevőhöz ez a szöveg soha nem jut el. A VEVŐNEK szóló
  // mondatok a kártyán születnek (adminViews.ts, T()-vel), nem itt.
  "src/tenant/multilangResume.ts":
    "belső tulaj-riasztás (elakadt nyelv-generálás) — a címzett az operátor; a vevő szövege a kártyán, T()-vel",
  // ADR-0192: a modul-függőség kiértékelője. A magyarja kétféle, és egyik sem
  // vevő-szöveg: (a) belső operátor-riasztás a visszatartott lemondásról (címzett =
  // az üzemeltető, a multilangResume mintájára), (b) a tulajnak szánt `why` mondat
  // NEM itt születik — az a katalógusból jön (src/modules.ts, szintén adat-regiszter
  // kivétel), ez a fájl csak TOVÁBBADJA. Ha itt fogalmaznánk, az lenne a második
  // igazság ugyanarra a mondatra (feedback_one_rule_two_copies).
  "src/tenant/moduleRequirements.ts":
    "belső operátor-riasztás (visszatartott lemondás) — a tulajnak szóló mondat a katalógusból jön, itt csak átfolyik",
  // A figyelő húzta be a levél-gráfba (a riasztás importálja a futtatót): a magyarja
  // az AI-fordító RENDSZER-PROMPTJA és operátor-napló — levél-törzsbe nem folyik.
  "src/tenant/multilangGenerate.ts":
    "fordítás-motor — magyarja a fordító rendszer-promptja és operátor-napló, levél-törzsbe nem folyik",
  "src/i18n/lang.ts": "LANG_NAME adat-térkép — a langNameLocalized fordítja literál T()-kkel",
  "src/i18n/packs.ts":
    "az AI-fordító PROMPTJA magyar (a fordítás utasítása) — modell-bemenet, sosem vevő-szöveg",
  // ADR-0078: a domain-beszerzés állapotgépe. A magyar szövegei KIVÉTEL NÉLKÜL
  // naplóüzenetek és dobott hibák (operátor/diagnosztika); a tenantnak szóló szöveg a
  // domainEmail.ts-ben él, ami RAJTA VAN az I18N_SOURCES listán.
  "src/domains/provisionDomain.ts":
    "beszerzés-napló és dobott hibák — operátor látja; a tenant-szöveg a domainEmail.ts-ben van",
  // ADR-0360: a végződésenkénti vétel-plafon — ugyanaz a helyzet, mint a provisionDomain.ts-nél:
  // a magyar szövegek a dobott CostCapRefusal üzenetei (beszerzés-napló, operátor látja).
  "src/domains/costCap.ts":
    "vétel-plafon dobott hibái — beszerzés-napló, operátor látja; a tenant-szöveg a domainEmail.ts-ben van",
  // ADR-0360: a tldRowErrors() magyar sorai a /pricing POST elutasításának NAPLÓ-okai
  // (console.warn); az operátornak a T()-burkolt redirect-üzenet szól, vevőhöz sosem jut.
  "src/pricing.ts":
    "végződés-tábla validáció naplóokai — console.warn, operátori; vevőhöz nem jut",
  // A tenant-tartalom szerkesztője: a „Férőhely" / „fő" a SiteData-ba írt FORRÁS-string
  // (a kulcs maga a magyar szöveg, §B.18) — a vendég-oldalon a string-kulcsú fordítás
  // (ADR-0063 multilang) fordítja, ugyanaz a minta, mint a fenti adat-regisztereknél.
  // A scope-ba a domain-átköltöztetés re-renderelése (rerenderTenantSnapshot) hozta be.
  // proba-C: trialDiscount() brought it onto the mail path (notices → trialEmail). Its only
  // Hungarian literals are offer.note values — the operator's audit line in the console,
  // never a buyer-facing text (the mails print the percent and the date, nothing else).
  "src/trial/offer.ts": "offer.note operátori jegyzet (konzol) — vevő-felirat nincs benne",
  "src/tenant/editor.ts":
    "SiteData forrás-stringek (Férőhely/fő) — string-kulcsú fordítás fordítja, mint az adat-regisztereket",
};

const HU = /[áéíóöőúüűÁÉÍÓÖŐÚÜŰ]/;
const SENDER = "src/email/sender.ts";

/** All .ts sources under src/, relative paths. */
async function listSources(): Promise<string[]> {
  const out: string[] = [];
  async function walk(dir: string): Promise<void> {
    for (const e of await readdir(path.join(ROOT, dir), { withFileTypes: true })) {
      if (e.isDirectory()) await walk(path.join(dir, e.name));
      else if (e.name.endsWith(".ts") && !e.name.endsWith(".d.ts"))
        out.push(path.join(dir, e.name));
    }
  }
  await walk("src");
  return out;
}

/** file → the src/ files it imports (relative import specifiers resolved). */
function importsOf(rel: string, src: string): string[] {
  const dir = path.dirname(rel);
  const out: string[] = [];
  for (const m of src.matchAll(/from\s+"(\.[^"]+)"/g)) {
    let spec = m[1]!;
    spec = spec.replace(/\.js$/, ".ts");
    if (!spec.endsWith(".ts")) spec += ".ts";
    out.push(path.normalize(path.join(dir, spec)));
  }
  return out;
}

/** Does this file contain a customer-suspicious Hungarian literal?
 *  (Comments, operator logs and i18n-exempt lines are ignored — same contract
 *  as i18n-lint; T()-wrapped strings are FINE, they are the goal.) */
function hasBareHungarian(src: string): boolean {
  // Strip WHOLE console.<x>(...) calls first, paren-balanced: operator logs often
  // span lines (`console.error(\n  "…"\n)`), and a line-scoped skip missed them —
  // measured: three files flagged purely for their own log strings.
  let out = "";
  let i = 0;
  while (i < src.length) {
    const m = /console\.(log|error|warn)\s*\(/.exec(src.slice(i));
    if (!m) {
      out += src.slice(i);
      break;
    }
    out += src.slice(i, i + m.index);
    let j = i + m.index + m[0].length;
    let depth = 1;
    while (j < src.length && depth > 0) {
      if (src[j] === "(") depth++;
      else if (src[j] === ")") depth--;
      j++;
    }
    i = j;
  }
  src = out;
  for (let line of src.split("\n")) {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
    if (/i18n-exempt/.test(line)) continue;
    line = line
      .replace(/\bT\(\s*[a-zA-Z_$][\w$]*(?:\.[\w$]+)*\s*,\s*"(?:[^"\\]|\\.)*"/g, "T(_)")
      .replace(/\btr\(\s*"(?:[^"\\]|\\.)*"\s*\)/g, "tr(_)")
      .replace(/\btrn\(\s*"(?:[^"\\]|\\.)*"\s*,/g, "trn(_,") // 3/10: the plural-aware lookup;
    for (const m of line.matchAll(/"((?:[^"\\]|\\.)+)"|`([^`]*)`/g)) {
      const text = (m[1] ?? m[2] ?? "").replace(/\$\{[^}]*\}/g, "");
      if (HU.test(text)) return true;
    }
  }
  return false;
}

async function main(): Promise<void> {
  const files = await listSources();
  const sources = new Map<string, string>();
  for (const f of files) sources.set(f, await readFile(path.join(ROOT, f), "utf8"));

  const graph = new Map<string, string[]>();
  for (const [f, src] of sources) graph.set(f, importsOf(f, src).filter((i) => sources.has(i)));

  // Seeds: everything that imports the mail adapter — everything that can SEND.
  const seeds = files.filter((f) => graph.get(f)!.includes(SENDER));

  // Scope: the seeds, their DIRECT imports, and the mail builders' own imports.
  //
  // Deliberately NOT the full transitive closure. Measured on this repo: the full
  // closure is 94 files and drags in 30+ Hungarian-text files that never write a
  // mail (scraper prompts, guard verdicts, auth notes) — and a guard that cries
  // on 37 files gets an exception list nobody reads, which is how hand-lists
  // died in the first place. Every REAL text producer sits within one import of
  // a sender-caller (all five mail builders and draft.ts do); a deeper helper
  // would surface the moment a builder imports it, because builders are in scope.
  const scope = new Set<string>(seeds);
  for (const f of seeds) for (const dep of graph.get(f) ?? []) scope.add(dep);
  for (const f of files)
    if (f.startsWith("src/email/")) {
      scope.add(f);
      for (const dep of graph.get(f) ?? []) scope.add(dep);
    }

  const listed = new Set(I18N_SOURCES);
  const offenders = [...scope]
    .filter((f) => hasBareHungarian(sources.get(f)!))
    .filter((f) => !listed.has(f) && !(f in EXCEPTIONS));

  const selfTest = process.argv.includes("--self-test");
  if (selfTest) {
    // RED: with the lists blanked, the detector MUST fire — and the historical
    // hole (draft.ts) MUST be inside the derived scope. If either fails, the
    // guard is measuring nothing.
    const bare = [...scope].filter((f) => hasBareHungarian(sources.get(f)!));
    const ok = bare.length > 0 && scope.has("src/outreach/draft.ts");
    console.log(
      ok
        ? `✅ önteszt: a levezetett hatókör él (${scope.size} fájl, ebből ${bare.length} magyar-szöveges; draft.ts benne)`
        : `⛔ önteszt: a levezetés NEM talál (scope=${scope.size}, magyar=${bare.length}) — az őr vak`,
    );
    process.exit(ok ? 0 : 1);
  }

  if (offenders.length) {
    console.error(
      `⛔ i18n-scope: ${offenders.length} fájl ér el a levél-adapterig MAGYAR szöveggel úgy,\n` +
        `   hogy se az I18N_SOURCES listán, se az indokolt kivételek közt nincs (ADR-0070):`,
    );
    for (const f of offenders) console.error(`   · ${f}`);
    console.error(
      `   → vagy T()-burkolás + felvétel a scripts/i18n-sources.mjs listára,\n` +
        `   → vagy INDOKOLT kivétel a scripts/i18n-scope.mts EXCEPTIONS térképébe.`,
    );
    process.exit(1);
  }
  console.log(
    `✅ i18n-scope: a levél-útvonal levezetett hatóköre (${scope.size} fájl) lefedett — ` +
      `minden magyar-szöveges fájl listázott vagy indokolt kivétel.`,
  );
}

await main();
