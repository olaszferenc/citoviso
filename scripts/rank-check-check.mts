/**
 * RANK-CHECK KAPU — a Google-helyezés heti mérése, a javítási szabály és a mért ígéret-mondat (ADR-0563,
 * tulaj 2026-12-04). DB és hálózat nélkül, ~1 s.
 *
 *   npx tsx scripts/rank-check-check.mts               # forrás-bekötés + az önteszt
 *   npx tsx scripts/rank-check-check.mts --self-test   # csak a tiszta szabályok (pozitív + negatív esetek)
 *
 * Amit állít:
 *   ① rang-összegzés: organikus sorrend, a szponzorált / hirdetés-átirányító / kereső-saját sor NEM hely; a saját
 *      oldal bármelyik címén (slug, saját domain, www.) számít; nincs az első 10-ben → null
 *   ② bot-ellenőrzés, üres találat, hiba, kikapcsolt kereső → NINCS tárolás (null), csak az `ok` oldal mérés
 *   ③ a mondat feltétele: mind 1. → „első helyén”; egy 2. → „első három”; egy 4. → kimarad; 15 napos mérés →
 *      kimarad; 0 ügyfél → kimarad; soha nem mért ügyfél → kimarad
 *   ④ a javítási szabály: 1. hely → semmi; hiányzó SEO-pont → újrarenderelés; Search Console-cél → újrabeküldés;
 *      a 2. egymást követő tévesztés → EGY riasztás (a 3.-nál már nem)
 *   ⑤ az AI-mondat: nincs benne település-, ügyfél- vagy terméknév (ChatGPT, Gemini, Copilot…); a dátum benne van;
 *      a gépi kikapcsoló (app_setting) létezik
 *   ⑥ a generátor: a meta description-ben a név és a település, a JSON-LD-ben name + addressLocality + hasMap
 *   ⑦ bekötés (önteszt nélkül): a C-levél p2-je a Cornell-mondat után, a portálos tulaj-levél, a mock-ajánlat,
 *      a PURGE_TABLES, az admin-sor, a timer
 */
// gate-runner: land-blocking — a levél tényállítását (mért ígéret) őrzi
import { readFileSync } from "node:fs";

import {
  auditSeo,
  compactQuery,
  fixActions,
  isRankTestClient,
  organicLinks,
  promiseLevel,
  rankOfSite,
  rankQuery,
  storableResults,
  type SeoAudit,
} from "../src/visibility/rankCheck.js";
import { partnerProofSentences, searchParagraph, CORNELL_BILLBOARD_URL } from "../src/outreach/experimentCopy.js";
import { metaDescription, renderSeoHead, seoTitle } from "../src/engine/seo.js";
import type { SiteData } from "../src/engine/recipe.js";

const SELF_ONLY = process.argv.includes("--self-test");
let fails = 0;
const ok = (cond: boolean, label: string): void => {
  if (cond) console.log(`  ok  ${label}`);
  else {
    fails++;
    console.error(`  ⛔  ${label}`);
  }
};

// ── ① rank summary ─────────────────────────────────────────────────────────────────────────────────────────
const serp = [
  { link: "https://www.googleadservices.com/pagead/aclk?sa=x&adurl=https://szallas.hu/x" },
  { link: "https://szallas.hu/duna-vibe-house-domsod", sponsored: true },
  { link: "https://www.startpage.com/clev?event=x" },
  { link: "https://www.google.com/aclk?sa=l&ai=x" },
  { link: "https://dunavibehouse.hu/" },
  { link: "https://szallas.hu/duna-vibe-house-domsod" },
  { link: "https://hovamenjek.hu/domsod/duna-vibe-house" },
];
const organic = organicLinks(serp);
ok(organic.length === 3 && organic[0] === "https://dunavibehouse.hu/", "① szponzorált + hirdetés-átirányítás + kereső-saját sor kiszűrve (a tulaj képe: hirdetés, utána az oldal = 1.)");
ok(rankOfSite(organic, ["duna-vibe-house.citoviso.com", "dunavibehouse.hu"]).ownRank === 1, "① a saját domain az 1. organikus hely");
ok(rankOfSite(organic, ["duna-vibe-house.citoviso.com", "dunavibehouse.hu"]).firstBig?.portal === "szallas", "① az első nagy portál: Szállás.hu");
ok(rankOfSite(["https://szallas.hu/a", "https://www.dunavibehouse.hu/x"], ["dunavibehouse.hu"]).ownRank === 2, "① www. alakkal is a saját oldal");
ok(rankOfSite(["https://szallas.hu/a", "https://duna-vibe-house.citoviso.com/"], ["duna-vibe-house.citoviso.com"]).ownRank === 2, "① a platform-aldomain is saját cím");
ok(rankOfSite(["https://szallas.hu/a", "https://other.hu/"], ["dunavibehouse.hu"]).ownRank === null, "① nincs a listában → null (nem 0, nem 11)");
ok(rankOfSite(["https://szallas.hu/a"], ["szallas.hu"]).ownRank === null, "① portál-cím soha nem saját oldal");
ok(rankQuery("Duna Vibe House", "Dömsöd") === "Duna Vibe House Dömsöd", "① a keresés: „{név} {település}”");
ok(rankQuery("Hotel Keszthely", "Keszthely") === "Hotel Keszthely", "① a településnevet tartalmazó névhez nem duplázza");
ok(rankQuery("X", null) === null, "① település nélkül nincs keresés");
ok(compactQuery("Duna Vibe House", "Dömsöd") === "dunavibehouse dömsöd", "① másodlagos (egybeírt) keresés: „dunavibehouse dömsöd”");
ok(compactQuery("Napfény", "Siófok") === null, "① egyszavas névnél nincs másodlagos keresés");
ok(!/alt_own_rank|altRank/.test(readFileSync(new URL("../src/visibility/rankCheck.ts", import.meta.url), "utf8").split("export function promiseLevel")[1] ?? ""), "① a mondatot és a javítást a szóközös alak dönti el (a szabályok nem olvassák az egybeírt mérést)");
ok(isRankTestClient("[TESZT] Lovász") && isRankTestClient("ELEK-TESZT Vendégház") && !isRankTestClient("Duna Vibe House"), "① teszt-ügyfél felismerve, valódi nem");

// ── ② nothing stored without a real page ───────────────────────────────────────────────────────────────────
for (const status of ["blocked", "empty", "error", "disabled"] as const) {
  ok(storableResults({ status, results: [] }) === null, `② ${status} → nincs tárolás`);
}
ok(storableResults({ status: "blocked", results: [{ link: "https://a.hu/" }] }) === null, "② bot-ellenőrzés sorokkal is → nincs tárolás");
ok(storableResults({ status: "ok", results: [{ link: "https://www.startpage.com/clev?x" }] }) === null, "② csak nem-organikus sor → nincs tárolás");
ok((storableResults({ status: "ok", results: [{ link: "https://a.hu/" }] }) ?? []).length === 1, "② valódi oldal → tárolható");

// ── ③ the promise ─────────────────────────────────────────────────────────────────────────────────────────
const now = new Date("2026-12-04T12:00:00Z");
const d = (days: number): Date => new Date(now.getTime() - days * 86_400_000);
ok(promiseLevel([{ ownRank: 1, checkedAt: d(1) }, { ownRank: 1, checkedAt: d(3) }], now) === "first", "③ mind 1. → first");
ok(promiseLevel([{ ownRank: 1, checkedAt: d(1) }, { ownRank: 2, checkedAt: d(3) }], now) === "top3", "③ egy 2. → top3");
ok(promiseLevel([{ ownRank: 1, checkedAt: d(1) }, { ownRank: 4, checkedAt: d(3) }], now) === null, "③ egy 4. → kimarad");
ok(promiseLevel([{ ownRank: 1, checkedAt: d(1) }, { ownRank: null, checkedAt: d(3) }], now) === null, "③ egy nincs az első 10-ben → kimarad");
ok(promiseLevel([{ ownRank: 1, checkedAt: d(15) }], now) === null, "③ 15 napos mérés → kimarad");
ok(promiseLevel([{ ownRank: 1, checkedAt: d(14) }], now) === "first", "③ 14 napos mérés még érvényes");
ok(promiseLevel([], now) === null, "③ 0 ügyfél → kimarad");
ok(promiseLevel([{ ownRank: 1, checkedAt: d(1) }, null], now) === null, "③ soha nem mért ügyfél → kimarad");
const first = partnerProofSentences("hu", { rank: "first", ai: false });
const top3 = partnerProofSentences("hu", { rank: "top3", ai: false });
ok(first.includes("a Google első helyén áll") && !first.includes("első három"), "③ first → „első helyén” mondat");
ok(top3.includes("első három találata között van") && !top3.includes("első helyén"), "③ top3 → „első három” mondat");
ok(partnerProofSentences("hu", { rank: null, ai: false }) === "", "③ null → nincs mondat");
ok(partnerProofSentences("hu", null) === "", "③ nincs adat → nincs mondat");
const para = searchParagraph("hu", { portal: "szallas", rank: 1, query: "Duna Vibe House Dömsöd", clientGuests: null, guarantee: null, proof: { rank: "first", ai: true } });
const cornellAt = para.indexOf(CORNELL_BILLBOARD_URL);
ok(cornellAt > 0 && para.indexOf("a Google első helyén áll") > cornellAt, "③ a C-levél p2-jében a Cornell-mondat UTÁN áll");
ok(para.indexOf("mesterséges intelligencia") > para.indexOf("a Google első helyén áll"), "③ az AI-mondat a helyezés-mondat után");

// ── ④ the fix rule ────────────────────────────────────────────────────────────────────────────────────────
const full: SeoAudit = { titleName: true, titleTown: true, descName: true, descTown: true, ldName: true, ldTown: true, ldMap: true };
const lacking: SeoAudit = { ...full, descTown: false };
ok(fixActions({ ownRank: 1, prevMisses: 3, audit: lacking, hasSearchConsoleTarget: true }).length === 0, "④ 1. hely → semmi");
ok(JSON.stringify(fixActions({ ownRank: 2, prevMisses: 0, audit: lacking, hasSearchConsoleTarget: true })) === '["rerender","resubmit"]', "④ 2. hely + hiányzó pont → újrarenderelés + újrabeküldés");
ok(JSON.stringify(fixActions({ ownRank: 2, prevMisses: 0, audit: full, hasSearchConsoleTarget: false })) === "[]", "④ minden pont megvan, nincs SC-cél → nincs lépés, nincs riasztás az 1. tévesztésnél");
ok(fixActions({ ownRank: null, prevMisses: 1, audit: full, hasSearchConsoleTarget: true }).includes("alert"), "④ 2. egymást követő tévesztés → riasztás");
ok(!fixActions({ ownRank: 3, prevMisses: 2, audit: full, hasSearchConsoleTarget: true }).includes("alert"), "④ 3. tévesztés → nem riaszt újra");
ok(fixActions({ ownRank: 2, prevMisses: 0, audit: null, hasSearchConsoleTarget: true }).join() === "resubmit", "④ olvashatatlan lap → nincs vak újrarenderelés");

// ── ⑤ the AI sentence ──────────────────────────────────────────────────────────────────────────────────────
const ai = partnerProofSentences("hu", { rank: null, ai: true });
ok(ai.startsWith("2026 decemberében"), "⑤ az AI-mondat dátummal kezdődik");
const PRODUCTS = /\b(chat\s*gpt|gpt|openai|gemini|copilot|claude|anthropic|perplexity|bard|bing|grok|mistral|llama|meta ai)\b/i;
ok(ai !== "" && !PRODUCTS.test(ai), "⑤ nincs benne terméknév (ChatGPT, Gemini, Copilot…)");
// Any capitalised word after the opening date would be a proper name (a town, a client, a product).
const caps = ai.split(/\s+/).slice(1).filter((w) => /^[A-ZÁÉÍÓÖŐÚÜŰ]/.test(w));
ok(caps.length === 0, `⑤ nincs benne település- vagy ügyfélnév (nagybetűs szó: ${caps.join(", ") || "—"})`);
ok(!/dömsöd|duna vibe/i.test(ai), "⑤ a forrás-eset (Dömsöd, Duna Vibe House) nem szerepel");
ok(partnerProofSentences("hu", { rank: null, ai: false }) === "", "⑤ kikapcsolva → nincs AI-mondat");
// A negative control of the name rule itself: a sentence WITH a town and a product must be caught.
const bad = "2026 decemberében a ChatGPT is a Dömsöd-i ügyfelünket ajánlotta.";
ok(PRODUCTS.test(bad) && bad.split(/\s+/).slice(1).some((w) => /^[A-ZÁÉÍÓÖŐÚÜŰ]/.test(w)), "⑤ negatív kontroll: a név-szabály a rossz mondatot elkapja");

// ── ⑥ the generator ────────────────────────────────────────────────────────────────────────────────────────
const sd = {
  name: "Duna Vibe House",
  tagline: "Pihenés a Duna-parton, saját stéggel.",
  intro: "",
  place: { city: "Dömsöd", country: "HU" },
  photos: [],
  contact: { address: "Dunasor 1." },
  geo: { lat: 47.09, lon: 19.0 },
} as unknown as SiteData;
const desc = metaDescription(sd);
ok(desc.includes("Duna Vibe House") && desc.includes("Dömsöd"), "⑥ a meta description-ben a név és a település (a tagline-ban nem volt)");
const has = metaDescription({ ...sd, tagline: "A Duna Vibe House Dömsöd csendes sarkában." } as SiteData);
ok(has === "A Duna Vibe House Dömsöd csendes sarkában.", "⑥ ha a szöveg már tartalmazza, nem ír elé semmit");
ok(seoTitle(sd) === "Duna Vibe House — Dömsöd", "⑥ a <title> mintája: „Név — Település”");
const head = `<title>${seoTitle(sd)}</title>` + renderSeoHead(sd, "live");
const audit = auditSeo(head, "Duna Vibe House", "Dömsöd");
ok(Object.values(audit).every(Boolean), `⑥ a generált fej mind a 7 pontot teljesíti (${JSON.stringify(audit)})`);
const old = `<title>Duna Vibe House</title><meta name="description" content="Pihenés a Duna-parton.">`;
const oldAudit = auditSeo(old, "Duna Vibe House", "Dömsöd");
ok(!oldAudit.titleTown && !oldAudit.descName && !oldAudit.ldName, "⑥ negatív kontroll: a régi fej hiányait az audit látja");

// ── ⑦ wiring (source) ───────────────────────────────────────────────────────────────────────────────────────
if (!SELF_ONLY) {
  const src = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  ok(/table: "site_rank_check"/.test(src("src/trial/retention.ts")), "⑦ site_rank_check a PURGE_TABLES-ben");
  ok(/searchLetterFor[\s\S]*proof: await cachedPartnerProof\(\)/.test(src("src/outreach/searchProof.ts")), "⑦ a C-levél kapja a partner-bizonyítékot");
  ok(/ownerLetter\([^)]*v\.search \? null : portalProof\)/.test(src("src/outreach/sendBatch.ts")) && /onBigPortal\(p\.leadSearchRaw\)/.test(src("src/outreach/sendBatch.ts")), "⑦ a portálos lead mai tulaj-levele kapja");
  ok(/proof: text/.test(src("src/generator/configurator.ts")) && /CFG\.proof/.test(src("assets/runtime/cit-configurator.js")), "⑦ a mock-ajánlat blokkja kiírja");
  ok(/googleRankRow\(/.test(src("src/server/adminViews.ts")) && /rankLineFor\(/.test(src("src/server/public.ts")), "⑦ az ügyfél-admin Forgalom-sora");
  ok(/"citoviso-rank-check\.timer"/.test(src("deploy/systemd/targets.json")), "⑦ a timer deklarálva");
  ok(/AI_PROOF_SETTING = "ai_proof_sentence"/.test(src("src/outreach/searchProof.ts")) && /--ai-proof/.test(src("scripts/rank-check-tick.mts")), "⑤ az AI-mondat gépi kikapcsolója");
}

if (fails) {
  console.error(`⛔ rank-check-check: ${fails} hiba`);
  process.exit(1);
}
console.log(`✅ rank-check-check: minden állítás rendben${SELF_ONLY ? " (önteszt)" : ""}`);
