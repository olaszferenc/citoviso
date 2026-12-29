// gate-runner: land-blocking — kiküldési minőség: a lánc-utánpótlás szabályai (ADR-0500, tulaj „Mehet” 2026-11-27)
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t (gate-scope-check méri)
//
// The chain feeds itself (src/generator/chainSupply.ts): ① the old-generator stock is regenerated from its own words,
// ③ a ready mock without a row is queued, ⑤ a failed plan re-tries by itself (photos → template → hold, counted).
// Hermetic: the pure rules are run, the wiring is read from the files. No DB, no browser.
import { readFileSync } from "node:fs";
import { collectFallbacks, quietFallbacks, tSync } from "../src/i18n/packs.js";
import { hungarianOnPage } from "../src/generator/mockLanguage.js";
import { chainSupplyEnabled, curatedFieldsOf, GATE_RETRY_LEAD_MAX, GATE_RETRY_PHOTO_MAX, retryPlanFor, SECOND_PLAN_TEMPLATES, SELF_FIX_PHOTO_MAX } from "../src/generator/chainSupply.js";
import os from "node:os";
import { memoryHasRoom, regateConcurrency, REGATE_CONCURRENCY_DEFAULT, REGATE_CONCURRENCY_MAX, REGATE_MIN_FREE_MB } from "../src/generator/mockRefresh.js";
import type { RenderFinding } from "../src/outreach/mockRenderGate.js";
import { renderSkinVars, SKINS } from "../src/engine/skins.js";
import { headingKey, withJoinedCompounds, withTaglineNotEchoingHeadings, withUniqueSectionHeadings } from "../src/engine/render.js";
import { bandCaption } from "../src/engine/templates/parallax.js";
import { isRoomHero, withBestHeroFirst } from "../src/media/photoKind.js";
import { cssRgb, groundContrast, heroLineFix, mergeHeroLines, heroScreenStats, HERO_SCREEN_DARK, HERO_SCREEN_DIM } from "../src/outreach/mockRenderGate.js";
import { contrastRatio, parseHex, TEXT_MIN_CONTRAST } from "../src/engine/palette.js";
import { contactMailtoWhy, roomNamesWhy } from "../src/outreach/mockRenderGate.js";
import { localRoomName, roomNameFault } from "../src/engine/roomNames.js";

let failed = 0;
function check(label: string, ok: boolean): void {
  console.log(`${ok ? "✓" : "✗"}  ${label}`);
  if (!ok) failed++;
}
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const f = (code: RenderFinding["code"], url?: string): RenderFinding => ({ code, detail: `${code} lelet`, ...(url ? { url } : {}) });
const fail = (...findings: RenderFinding[]) => ({ verdict: "fail" as const, findings });
const fresh = { planPhoto: 0, lead: 0, templateLeft: true };

// ⑤ the retry ladder, driven by the finding codes
{
  const r = retryPlanFor(fail(f("repeat", "https://x.hu/a.jpg"), f("subject", "https://x.hu/b.jpg")), fresh);
  check("képlelet (ismétlés / nem szálláskép) → ugyanaz a terv más képkiosztással, a megnevezett képek nélkül", r.step === "photos" && r.step === "photos" && r.exclude.length === 2);
  check("második képes bukás után (a terv képes próbái elfogytak) → a másik sablon", retryPlanFor(fail(f("stock", "https://x.hu/c.jpg")), { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX }).step === "template");
  check("oldal-lelet (kilógó szöveg / üres sáv / üres nyitókép) → nem képcsere, hanem a másik sablon", retryPlanFor(fail(f("overflow"), f("subject", "https://x.hu/d.jpg")), fresh).step === "template" && retryPlanFor(fail(f("gap")), fresh).step === "template");
  check("nincs több sablon → tartva a lelettel", retryPlanFor(fail(f("thin")), { ...fresh, templateLeft: false }).step === "hold");
  check("leadenkénti próbakorlát → tartva (nem pörög)", retryPlanFor(fail(f("repeat", "https://x.hu/a.jpg")), { ...fresh, lead: GATE_RETRY_LEAD_MAX }).step === "hold");
  check("renderelési hiba (a böngésző dőlt el) → nem újrapróba, a kapu méri újra", retryPlanFor(fail(f("render")), fresh).step === "hold");
  check("településkép-nyitókép bukása is képlelet (subject + URL) → képcsere: a galéria következő képe nyit", retryPlanFor(fail(f("subject", "https://upload.wikimedia.org/x.jpg")), fresh).step === "photos" && /sd\.townPhoto = next/.test(read("../src/generator/chainSupply.ts")));
  check("képlelet URL nélkül → nem képcsere (nincs mit kivenni), a másik sablon", retryPlanFor(fail(f("broken")), fresh).step === "template");
  check("átment terv → semmi", retryPlanFor({ verdict: "pass", findings: [] }, fresh).step === "hold");
  // HR tölcsér (11-29): the ladder past the photo tries — mixed findings in one render, the town hero as the last way
  const faint: RenderFinding = { code: "contrast", detail: "a nyitókép címének kiemelt sora halvány", fix: "hero-accent-dark" };
  const heroBad = f("subject", "https://x.hu/hero.jpg");
  const mixed = retryPlanFor(fail(faint, heroBad), { ...fresh, parallax: true, heroFailed: true });
  check("halvány kiemelés + nyitókép-lelet együtt → EGY próbában: a kép ki ÉS a kiemelés átváltva (11-29: 5 HR sor egyszer sem próbált)",
    mixed.step === "photos" && mixed.exclude.length === 1 && mixed.accent === "hero-accent-dark");
  const accentOnly = retryPlanFor(fail(faint), { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX, parallax: true });
  check("csak a halvány kiemelés, a képes próbák elfogytak → a kiemelés-váltás akkor is fut (egyszeri)", accentOnly.step === "photos" && accentOnly.accent === "hero-accent-dark");
  check("…de egyszer: átváltott kiemelés után nem ismétlődik", retryPlanFor(fail(faint), { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX, parallax: true, accentTried: true }).step === "hold");
  const spent = { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX, parallax: true, heroFailed: true };
  check("Parallax, a képes próbák elfogytak, a NYITÓKÉP bukik, a településnek van jóváhagyott képe → településkép a nyitóképen (nem félreáll)",
    retryPlanFor(fail(heroBad), { ...spent, townLeft: true }).step === "town");
  check("…településkép nélkül → tartva az okkal, mint eddig", retryPlanFor(fail(heroBad), spent).step === "hold");
  check("…a leadenkénti próbakorlát után is (az utolsó út egyszer jár)", retryPlanFor(fail(heroBad), { ...spent, lead: GATE_RETRY_LEAD_MAX, townLeft: true }).step === "town");
  check("nem a nyitókép bukik (sávkép) → nincs településképes út", retryPlanFor(fail(f("subject", "https://x.hu/band.jpg")), { ...spent, heroFailed: false, townLeft: true }).step === "hold");
  check("2. terv: előbb a másik sablon, a településkép csak utána", retryPlanFor(fail(heroBad), { ...spent, parallax: false, townLeft: true }).step === "template"
    && retryPlanFor(fail(heroBad), { ...spent, parallax: false, templateLeft: false, townLeft: true }).step === "town");
  const cs = read("../src/generator/chainSupply.ts");
  check("a településképes út megjelöli a településképet (TOWN_HERO_FALLBACK), a saját képek a lapon maradnak, kevés kép → mért szám",
    /fallback: TOWN_HERO_FALLBACK/.test(cs) && /recordUsablePhotos\(plan\.lead_id, keep\)/.test(cs) && /step: "town"/.test(cs));
  check("a már kimerült sor is visszakerül a létrára, de csak új úttal mozdul (különben érintetlen, nem pörög)",
    /d\.note like \$\{`\$\{GATE_EXHAUSTED_PREFIX\}%`\}/.test(cs) && /if \(opts\.exhausted\) return "tartva: nincs új út"/.test(cs));
  check("a frissítés újraválasztáskor megtartja a jelölést és nem a bukott saját képet teszi vissza nyitóképnek",
    /ownPhotos: fb \? \[\] : own/.test(read("../src/generator/mockRefresh.ts")));
}
// 12-09 (áteresztés, the owner's page at 17): the generator's own fixes never run out on the try limits; an exhausted row's
// verdict of an older rule set is judged again
{
  const faint: RenderFinding = { code: "contrast", detail: "a nyitókép címének kiemelt sora halvány", fix: "hero-accent-dark" };
  const spentLead = { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX, lead: GATE_RETRY_LEAD_MAX, parallax: true };
  const sw = retryPlanFor(fail(faint), spentLead);
  check("önjavítás: a kiemelés-váltás a leadenkénti próbakorlát után is fut (egyszeri)", sw.step === "photos" && sw.accent === "hero-accent-dark");
  const nx = retryPlanFor(fail(f("subject", "https://x.hu/hero.jpg")), { ...spentLead, freshNamed: true });
  check("önjavítás: először megnevezett kép a próbakorlátok után is kikerül, a következő jelölt jön", nx.step === "photos" && nx.exclude.length === 1);
  check("…de terv-szintű felső korláttal (SELF_FIX_PHOTO_MAX), utána a régi út (tartás)", retryPlanFor(fail(f("subject", "https://x.hu/hero.jpg")), { ...spentLead, planPhoto: SELF_FIX_PHOTO_MAX, freshNamed: true }).step === "hold");
  check("…és már kivett kép újra-megnevezése nem önjavítás (nem pörög)", retryPlanFor(fail(f("subject", "https://x.hu/hero.jpg")), { ...spentLead, freshNamed: false }).step === "hold");
  check("…adathiány (kevés kép) önjavítással nem mozdul", retryPlanFor(fail(f("thin"), f("subject", "https://x.hu/b.jpg")), { ...spentLead, freshNamed: true }).step === "hold");
  const csx = read("../src/generator/chainSupply.ts");
  check("a létra a terv saját kivett képeihez méri az újdonságot (freshNamed)", /freshNamed: namedPics\.some\(\(u\) => !ownExcluded\.has\(sizelessPhotoKey\(u\)\)\)/.test(csx));
  const mrx = read("../src/generator/mockRefresh.ts");
  const regRows = mrx.slice(mrx.indexOf("function regateRows()"), mrx.indexOf("async function plansGeneratedAfter"));
  check("kimerült sor régi szabályú bukása újramérve: a várakozók után, körönként korláttal, a kapu-fék (gateBacklogOver) nem számolja",
    /const exhausted = await exhaustedRejudgeRows\(\)/.test(mrx) && /\.\.\.todo\.filter\(\(r\) => !r\.newMarket && !r\.fresh\), \.\.\.exhausted\.map\(\(x\) => x\.r\)/.test(mrx)
      && /EXHAUSTED_REJUDGE_PER_FIRING = \d+;/.test(mrx) && !/GATE_EXHAUSTED_PREFIX/.test(regRows.slice(0, regRows.indexOf("execute()"))));
  check("…két átment terv után a kimerült sor a lap felé megy (QA_WAIT / jóváhagyásra vár)", /wasExhausted \? QA_WAIT_NOTE : null/.test(mrx) && /\|\| wasExhausted \|\| \(renderedSince/.test(mrx));
}
// the render gate names the picture of every photo finding (the retry leaves it out)
{
  const gate = read("../src/outreach/mockRenderGate.ts");
  const pushes = gate.split("\n").filter((l) => /findings\.push\(\{ code: "(subject|stock|broken)"/.test(l) && /fileOf\(/.test(l));
  check(`a render-kapu minden kép-lelete (subject / stock / broken, ${pushes.length} hely) megnevezi a kép URL-jét`, pushes.length >= 10 && pushes.every((l) => /url: /.test(l)));
  const mjs = gate.slice(gate.indexOf("const MEASURE_JS = `"), gate.indexOf("})()`;", gate.indexOf("const MEASURE_JS = `")));
  check("a kapu oldalon futó szkriptjében nincs egyszeres \\s / \\d (a template-literál elnyeli: /s+/g minden „s” betűt kivett a mért címekből)", mjs.length > 1000 && !/[^\\]\\[sd]/.test(mjs));
  check("az ismétlés-lelet is megnevezi a képet", /ugyanaz a kép \$\{places\.length\} helyen[\s\S]{0,200}url: places\[0\]!\.u/.test(gate));
}
// ① the words of a plan, never a writer call
{
  check("a terv szövege a copyManual-ból jön (kurátori csomag, író-hívás nélkül)", JSON.stringify(curatedFieldsOf({ copyManual: { tagline: { value: "Csend" }, intro: { value: "Szia" } } })) === JSON.stringify({ tagline: "Csend", intro: "Szia" }) && curatedFieldsOf({}) === null);
  const src = read("../src/generator/chainSupply.ts");
  check("az átvitel csak bájtra azonos copyHash mellett történik", /oh !== nh\) return \{ review: false, approved: false/.test(src));
  check("a régi terv nem törlődik, csak fölérendelt (superseded_by)", /superseded_by:/.test(src) && !/deleteFrom\("mock_artifact"\)/.test(src));
  check("③ csak jóváhagyott + Vera-PASS-os mock kap sort, és az enqueueDispatch kizárásain át", /a\.status", "=", "approved"/.test(src) && /reviewStateOf\(r\.inputs\) !== "pass"/.test(src) && /enqueueDispatch\(/.test(src));
  check("③ a saját-honlap kapu áll (VAN_HONLAP / GYANUS nem kap sort)", /ownSiteCheck'->>'verdict', ''\) in \('NINCS', 'BIZONYTALAN'\)/.test(src));
  check("automata jóváhagyás nincs: a sor a tulaj lapjára vár (held + gépi kapura vár)", !/status: "queued"/.test(src));
}
// switch + pace
{
  check("CHAIN_SUPPLY=off leállítja", !chainSupplyEnabled({ CHAIN_SUPPLY: "off" }) && chainSupplyEnabled({}));
  check("a párhuzamosság kevés szabad memórián 1", regateConcurrency({}, { freeMb: 100, availMb: REGATE_MIN_FREE_MB - 1 }) === 1);
  check("a párhuzamosság a szabad memóriához igazodik (egy mérés ~350 MB)", regateConcurrency({ RENDER_GATE_CONCURRENCY: "8" }, { freeMb: 0, availMb: REGATE_MIN_FREE_MB + 400 }) === 2);
  const idle = { avg1: 0, cores: 8 };
  check("a párhuzamosság szabad gépen magonként egy (2–8; 12-11: 12-vel nem ítélt többet, a CPU a határ), a beállítás felülírja", REGATE_CONCURRENCY_DEFAULT === Math.max(2, Math.min(REGATE_CONCURRENCY_MAX, os.cpus().length)) && regateConcurrency({}, { freeMb: 40000, availMb: 40000 }, { avg1: 0, cores: os.cpus().length }) === REGATE_CONCURRENCY_DEFAULT && regateConcurrency({ RENDER_GATE_CONCURRENCY: "3" }, { freeMb: 4000, availMb: 4000 }, idle) === 3 && regateConcurrency({ RENDER_GATE_CONCURRENCY: "40" }, { freeMb: 40000, availMb: 40000 }, idle) === REGATE_CONCURRENCY_MAX);
  {
    const src = readFileSync(new URL("../src/generator/mockRefresh.ts", import.meta.url), "utf8");
    check("a kapu sorában elöl a friss (új nyitóképes) tervek: ma generált vagy ma újraválasztott településképű fő terv", /\.\.\.todo\.filter\(\(r\) => !r\.newMarket && r\.fresh\), \.\.\.todo\.filter\(\(r\) => !r\.newMarket && !r\.fresh\)/.test(src) && /greatest\(a\.generated_at, coalesce\(\(a\.inputs->>'townRepickAt'\)/.test(src));
  }
  check("túlterhelt gépen (1 perces terhelés > 2,5 × mag) magonként egy", regateConcurrency({ RENDER_GATE_CONCURRENCY: "8" }, { freeMb: 40000, availMb: 40000 }, { avg1: 21, cores: 4 }) === 4 && regateConcurrency({ RENDER_GATE_CONCURRENCY: "8" }, { freeMb: 40000, availMb: 40000 }, { avg1: 15.6, cores: 8 }) === 8);
  {
    // 12-03: the workers queued for the one render slot, each launching its own browser — one worked, seven waited
    const src = readFileSync(new URL("../src/generator/mockRefresh.ts", import.meta.url), "utf8");
    check("kapu-újramérés: a workerek EGY közös böngésző-indításra várnak (nem állnak sorba a render-helyért egyenként)", /launching \?\?= \(async/.test(src) && !/if \(browser\) return browser;\s*release = await acquireRenderSlot\(\)/.test(src));
  }
  check("a nehéz lépés (generálás) kevés memórián kimarad", !memoryHasRoom({ freeMb: 0, availMb: REGATE_MIN_FREE_MB - 1 }) && memoryHasRoom({ freeMb: 0, availMb: REGATE_MIN_FREE_MB }));
  const mr = read("../src/generator/mockRefresh.ts");
  check("⑧ félkész ajánlat elöl, az országok felváltásán belül (FAIR_ORDER: országon belül a lapon volt / félkész (bármely kapu-verzió), a mai passz, aztán a kor)", /partition by \$\{LEAD_COUNTRY_SQL\}, \$\{SENDABLE_SOURCE_FIRST_SQL\} order by \$\{OFFER_PROGRESS_SQL\} desc, \$\{sql`\(select \$\{HALF_DONE_SQL\}\)`\} desc, d\.queued_at/.test(mr) && /renderGate'->>'verdict' = 'pass' and \(hm\.inputs->'renderGate'->>'version'\)::int = \$\{RENDER_GATE_VERSION\}/.test(mr));
  check("⑧ a frissítés és a kapu nem tesz globális kulcsot a FAIR_ORDER elé (az országok felváltva maradnak)", !/qaReview'->>'verdict' = 'pass'\) desc`\)\s*\n?\s*\.orderBy\(FAIR_ORDER\)/.test(mr) && !/m\.inputs->'qaReview'->>'verdict' = 'pass'\) desc/.test(mr));
  check("a kapu-újramérésnek kemény határideje van (keret + türelem után a böngésző zár, a lépés visszatér) és a kiküldő tick folyamata a parancs végén kilép (a 600 s-os systemd-kilövés ellen, 11-27)",
    /REGATE_GRACE_MS/.test(mr) && /Promise\.race\(\[/.test(mr) && /cut = true/.test(mr) && /process\.exit\(process\.exitCode \?\? 0\)/.test(read("./outreach-dispatch.mts")));
  check("⑧ a kiküldhető címforrású sor elöl (SENDABLE_SOURCE_FIRST_SQL: a ház forrás-küszöbe, hiányzó beállításnál minden forrás), az országok felváltása ezen belül",
    /export const SENDABLE_SOURCE_FIRST_SQL = sql<boolean>`\(\$\{sourceRankSql\(sql\.ref\("d\.lead_id"\)\)\} <= coalesce\(\(select btrim\(s\.value\)::int from app_setting s/.test(mr)
      && /where s\.key = \$\{SOURCE_MAX_RANK_SETTING\} and btrim\(s\.value\) ~ '\^-\?\[0-2\]\$'\), 2\)\)`;/.test(mr)
      && /FAIR_ORDER = sql`\$\{REQUESTED_FIRST_SQL\} desc, \$\{SENDABLE_SOURCE_FIRST_SQL\} desc, row_number\(\) over \(partition by \$\{LEAD_COUNTRY_SQL\}, \$\{SENDABLE_SOURCE_FIRST_SQL\}/.test(mr));
  check("⑧ a lánc-utánpótlás lépései is a FAIR_ORDER-t használják", (read("../src/generator/chainSupply.ts").match(/orderBy\(FAIR_ORDER\)/g) ?? []).length >= 2);
  check("a regate közös böngészőt ad a kapunak (nem mérésenként indít)", /renderGateFor\(id, \{ browser: await sharedBrowser\(\) \}\)/.test(read("../src/generator/mockRefresh.ts")));
}
// ⑦ text on a band ≥ 4.5:1 — generator (band tokens from the page's own tokens) and render gate (measured)
{
  const all = Object.values(SKINS);
  let worst = 99;
  for (const sk of all) for (const ac of [undefined, "#6d8fc0", "#966241", "#e8d36a"]) {
    const v = renderSkinVars(sk, ac);
    const g = (k: string) => new RegExp(`${k}: (#[0-9a-f]{6})`).exec(v)?.[1];
    const band = g("--cit-band");
    if (!band) continue;
    for (const k of ["--cit-on-band", "--cit-on-band-soft", "--cit-accent-on-band"]) worst = Math.min(worst, contrastRatio(parseHex(g(k)!)!, parseHex(band)!));
    worst = Math.min(worst, contrastRatio(parseHex(g("--cit-on-accent")!)!, parseHex(g("--cit-accent")!)!));
    worst = Math.min(worst, contrastRatio(parseHex(g("--cit-accent-text")!)!, parseHex(g("--cit-bg")!)!));
  }
  check(`a sáv minden szövege (alap, halk, akcent), a gomb szövege az akcenten és az akcent-címke a lapon ≥ 4.5:1 minden skinen és akcenttel (legrosszabb ${worst.toFixed(2)}, ${all.length} skin)`, worst >= TEXT_MIN_CONTRAST);
  check("a szín igazodik, nem cserélődik fixre (éjkék-arany: a sötét sáv-szöveg árnyalatos, nem fekete)", (() => { const v = renderSkinVars(SKINS["night-azure-gold"]!, "#966241"); const c = /--cit-accent-on-band: (#[0-9a-f]{6})/.exec(v)?.[1]; return !!c && c !== "#000000" && c !== "#ffffff"; })());
  const px = read("../src/engine/templates/parallax.ts");
  check("a Parallax sávjai (alsó ragadós sáv, dokk, menüsáv, vélemények, lábléc) a sáv-tokenekkel festenek", /\.t-mobcta span\{color:var\(--cit-on-band\)/.test(px) && /\.t-mobcta b\{color:var\(--cit-accent-on-band\)/.test(px) && /\.t-foot\{background:var\(--cit-band\);color:var\(--cit-on-band-soft\)/.test(px) && !/var\(--cit-bg\) 92%, #fff\)/.test(px));
  check("a Névből növő gombja nem örökli a tintát (az `a{color:inherit}` a .cit-btn-t kihagyja)", /a:where\(:not\(\.cit-btn\)\)\{color:inherit\}/.test(read("../src/engine/templates/wordmarkGrow.ts")) && !/\na\{color:inherit\}/.test(read("../src/engine/templates/wordmarkGrow.ts")));
  check("a „Minta” címke a mért akcent-szöveg tokennel fest", /\.cit-modsec__minta\{[^}]*color:var\(--cit-accent-text/.test(read("../src/engine/moduleSections.ts")));
  const gate = read("../src/outreach/mockRenderGate.ts");
  check("a kapu a hős alatt megjelenő sávot is méri (lapközépi pillanat)", /const midway = \(await page\.evaluate\(MEASURE_JS\)\)/.test(gate));
  check("a render-kapu méri a kontrasztot (ragadós sáv + h1/h2/gomb, a festett háttérhez) → „contrast” kód, a kapu verziója 16+", /code: "contrast"/.test(gate) && /p === "fixed" \|\| p === "sticky"/.test(gate) && Number(/RENDER_GATE_VERSION = (\d+)/.exec(gate)?.[1]) >= 16);
  check("kontraszt-bukás nem képcsere, hanem a másik sablon (oldal-lelet)", retryPlanFor(fail(f("contrast")), fresh).step === "template");
}
// ⑨ two sections never carry one heading — generator (final page, every template) and render gate
{
  const page = `<section><h2 data-cit-copy="features.title">Ami nálunk vár</h2></section><section><p class="t-eyebrow">Kiemelt</p>\n<h2>Ami nálunk vár</h2></section><section><h2>Ami  nálunk VÁR!</h2></section><h2>Árak</h2>`;
  const out = withUniqueSectionHeadings(page);
  check("a későbbi azonos szakaszcím a szakasz saját felcímét kapja (Anikó: „Ami nálunk vár” → „Kiemelt”), a felcím nem áll kétszer", /<h2>Kiemelt<\/h2>/.test(out) && !/t-eyebrow">Kiemelt/.test(out) && (out.match(/Ami nálunk vár/gi) ?? []).length === 1 && /<h2>Árak<\/h2>/.test(out));
  {
    // ADR-0546 ⑤ (12-02): the same statement in other words — the render gate's repeatsText — is a repeat too
    const hr = withUniqueSectionHeadings(`<section><p class="t-eyebrow">O nama</p><h2>Što nudi apartman</h2></section><section><p class="t-eyebrow">Usluge</p><h2>Što nudimo</h2></section><h2>Lokacija</h2>`, ["Apartman Ivana", "Split"]);
    check("más szavakkal ugyanaz a cím (a kapu repeatsText-je: „Što nudi apartman” ↔ „Što nudimo”) → a későbbi a felcímét kapja; a különböző címek maradnak", /<h2>Usluge<\/h2>/.test(hr) && !/Što nudimo/.test(hr) && /<h2>Lokacija<\/h2>/.test(hr));
  }
  check("normalizált egyezés (kis/nagybetű, írásjel, szóköz)", headingKey("Ami  nálunk VÁR!") === headingKey("Ami nálunk vár"));
  check("a generátor a közös befejező lépésben futtatja (minden sablon)", /withTaglineNotEchoingHeadings\(withUniqueSectionHeadings\(withLongWordBreak\(/.test(read("../src/engine/render.ts")));
  {
    // ADR-0588 (12-07): the tagline is the free line — when it repeats a heading of the final page it leaves; the H1 stays
    const page = `<h1 data-cit-copy="tagline">Így talál meg minket</h1><p class="t-quote" data-cit-copy="tagline">Cserépfaluban, az Arany János úton talál meg minket.</p><h2>Így talál meg minket</h2><h2 data-cit-copy="tagline">Csend a domb tetején.</h2><p data-cit-copy="tagline">Csend a domb tetején.</p>`;
    const out = withTaglineNotEchoingHeadings(page, ["Kövirózsa Vendégház", "Cserépfalu"]);
    check("a címsort visszhangozó tagline lekerül, a nem ismétlő marad, a H1-hez nem nyúl", !/Arany János úton/.test(out) && /Csend a domb tetején/.test(out) && /<h1 [^>]*>Így talál meg minket<\/h1>/.test(out));
  }
  {
    // ADR-0591 (12-07): a compound's hyphen in a heading is no line break (word joiner); text only, body copy untouched
    const out = withJoinedCompounds(`<h2 class="a-b">Az Istállós-kői-barlang <em>Híd-házban.</em></h2><p class="t-quote">Mohos-tavat</p><p>süthet-főzhet</p><h3>2-3 fő</h3>`);
    check("címsorban a kötőjeles szó egyben marad (U+2060), attribútum, törzsszöveg és szám-kötőjel érintetlen", out.includes("Istállós-\u2060kői-\u2060barlang") && out.includes("Híd-\u2060házban") && out.includes("Mohos-\u2060tavat") && out.includes('class="a-b"') && out.includes("<p>süthet-főzhet</p>") && out.includes("2-3 fő"));
    check("a generátor a közös befejező lépésben futtatja", /const noted = withJoinedCompounds\(withTaglineNotEchoingHeadings\(/.test(read("../src/engine/render.ts")));
    const src = read("../src/generator/chainSupply.ts");
    check("a tört szavas bukott (kimerült is) terv egyszer újrarenderelődik a szabállyal, a Mehet előtte kilép", /brokenWordFinding\) && \(plan\.inputs as \{ wordRule\?: string \} \| null\)\?\.wordRule !== WORD_RULE_STAMP/.test(src) && src.indexOf("ownerKeepsLive(plan.inputs") < src.indexOf("wordRule: WORD_RULE_STAMP") && src.indexOf("wordRule: WORD_RULE_STAMP") < src.indexOf('if (opts.exhausted) return "tartva: nincs új út"'));
  }
  check("a kapu két azonos h2-t ismétlésnek vesz, modultól függetlenül", /két szakasz ugyanazzal a címmel/.test(read("../src/outreach/mockRenderGate.ts")) && /tag: el\.classList\.contains\("t-quote"\) \? "caption" : el\.tagName\.toLowerCase\(\)/.test(read("../src/outreach/mockRenderGate.ts")));
}
/** The library-landscape pattern matches a library URL and nothing else (a town or own photo). */
function LIBRARY_RE_OK(cs: string): boolean {
  const m = /const LIBRARY_LANDSCAPE_RE = (\/.+\/);/.exec(cs);
  if (!m) return false;
  const re = new Function(`return ${m[1]}`)() as RegExp;
  return re.test("https://citoviso.com/assets/stock/landscape-coast/landscape-coast-c570ed6ff2c.jpg") && !re.test("https://x/photos/landscape-view.jpg") && !re.test("https://commons/1280px-tihany.jpg");
}
// ⑤ a page with no opening picture (12-04, áteresztés: 239 rows held as an exhausted gate retry): the unit's library picture
// when there is one now, once per picture-source fingerprint; else the row waits for a picture (released when a source changes)
{
  const cs = read("../src/generator/chainSupply.ts");
  const step = cs.slice(cs.indexOf("const noPicture ="), cs.indexOf("const noPicture =") + 2200);
  check("⑤ kép nélküli terv: a tájegység képe újrarenderel, ujjlenyomatonként egyszer", /baseHeroPool\(sdNow/.test(step) && /heroWaitSig !== sig/.test(step) && /refreshMock\(/.test(step));
  check("⑤ kép nélküli terv tájegységi kép nélkül: nyitóképre vár (nem kimerült bukás), a forrás változása visszaengedi", /note: `\$\{REGEN_NO_HERO_NOTE\} \$\{heroMark\(sig\)\} \$\{regenTriedMark\(\)\}`/.test(step) && /\.where\("note", "like", `\$\{REGEN_NO_HERO_NOTE\}%`\)/.test(cs));
  // 12-04 (áteresztés: 147 + 114 rows held as exhausted, never reached): a failed LIBRARY landscape opens the same way; an
  // exhausted row's stale verdict (older gate version) may take it; the rows with no new way do not take the step's places
  check("⑤ bukott könyvtári tájkép (levett / kopár / ismeretlen helyű) is a kép nélküli út: újrarenderelés a mai tárból",
    /const libraryHero = gate\.findings\.some\(\(f\) => typeof f\.url === "string" && LIBRARY_LANDSCAPE_RE\.test\(f\.url\)\)/.test(cs) && /const noPicture = libraryOpens && [^;]*libraryHero/.test(cs)
      && LIBRARY_RE_OK(cs));
  check("⑤ kimerült sor régebbi kapu-verziós bukása: csak a kép nélküli út és a településkép veheti fel, más út nem",
    /const stale = !cached && opts\.exhausted && stored\?\.verdict === "fail"/.test(cs) && /if \(stale && !\(town && heroFailed\)\) return "tartva: nincs új út";\s*const plan5 = stale \? \(\{ step: "town" \} as const\) : retryPlanFor/.test(cs)
      && cs.indexOf("if (stale && !(town") > cs.indexOf("const noPicture ="));
  // 12-14 (GR launch: Villa Iris, Achillion Palace — own photos all refused as an opening, no town picture, held as exhausted
  // with no way): the exhausted own-photo opening falls to the unit's library landscape, else waits for it
  {
    const at = cs.indexOf("if (opts.exhausted && heroFailed && !libraryOpens && !sdNow?.townPhoto && !town)");
    const blk = at > 0 ? cs.slice(at, at + 1800) : "";
    check("⑤ kimerült saját nyitókép, településkép nélkül: a tájegység könyvtári képe nyit (a saját fotók maradnak), ujjlenyomatonként egyszer; kép nélküli tájegységben nyitóképre vár",
      at > cs.indexOf("const noPicture =") && at < cs.indexOf("if (stale && !(town")
        && /heroFallback: "base"/.test(blk) && /baseHeroPool\(sdNow/.test(blk) && /heroWaitSig !== sig/.test(blk)
        && /note: `\$\{REGEN_NO_HERO_NOTE\} \$\{heroMark\(sig\)\} \$\{regenTriedMark\(\)\}`/.test(blk));
  }
  check("⑤ út nélküli kimerült sor nem foglal helyet: nem számít a korlátba, megnézési bélyeget kap, a legrégebben nézett jön előbb",
    /if \(acted \+ inFlight >= limit/.test(cs) && /'retryLookedAt', \$\{new Date\(\)\.toISOString\(\)\}::text, 'retryLookedRule', \$\{LADDER_RULE_STAMP\}/.test(cs) && /a\.exhausted \? a\.looked\.localeCompare\(b\.looked\)/.test(cs) && !/work\.slice\(0, limit\)/.test(cs));
  // 12-09 („48 javítás alatt terv … nem nőnek a jóváhagyandók”): the owner's refused opening picture is a new fact, not a retry
  check("⑤ a tulaj által elutasított nyitókép: tervenként egyszer újrarenderel (kimerült / elavult ítéletnél is), a saját képpróbák újraindulnak",
    /if \(gate\.findings\.some\(\(f\) => OWNER_REFUSED_RE\.test\(f\.detail\)\)\) \{\s*const sig = await refusedSig/.test(cs)
      && /if \(!tried\.has\(sig\)\)/.test(cs) && /refusedHeroSigs: \[\.\.\.tried, sig\]/.test(cs) && /delete inputs\.gateRetry;/.test(cs) && /inputs\.townRepickDue = true;/.test(cs)
      && cs.indexOf("OWNER_REFUSED_RE.test(f.detail))) {") < cs.indexOf("const plans = await db.selectFrom(\"mock_artifact\").select([\"id\", \"inputs\"]).where(\"lead_id\", \"=\", d.lead_id)"));
  check("⑤ mindkét bukott terv sorra kerül (a fő terv kimerülése nem rejti a 2. tervet), a megjelölt leadek kimerült sorai előre",
    /if \(mainFail\) work\.push/.test(cs) && /\n\s*if \(alt && altFail\) work\.push/.test(cs) && /a\.exhausted \? Number\(b\.marked\) - Number\(a\.marked\)/.test(cs));
  {
    const pc = read("../src/generator/photoCurate.ts");
    const th = read("../src/generator/townHero.ts");
    check("a generátor fotólépése a tulaj elutasított nyitóképét nem teszi hősnek, a Többi kép jelöltjeit leveszi; a településválasztó sem nyit vele",
      /refused\(p\.url\) \|\| isOffPagePhoto\(kinds\[i\] \?\? null, true\)/.test(pc) && /if \(refused\(p\.url\) \|\| !passesOwnHeroBar/.test(pc)
        && /refused\(curated\[0\]!\.url\) \|\|/.test(pc) && /ownerRefusedPhotos\(opts\.leadId\)/.test(pc)
        && /if \(!refused\(h\.url\) && !\(await offPage\(h\.url\)\)\) heroes\.push\(h\)/.test(th) && /first && !refused\(first\.url\)/.test(th));
  }
  check("⑤ a kimerült soroknak körönként EXHAUSTED_SHARE hely jár (a friss bukások nem töltik ki mind a 20-at)",
    /const waitingCap = work\.some\(\(w\) => w\.exhausted\) \? Math\.max\(1, limit - Math\.max\(EXHAUSTED_SHARE, Math\.floor\(limit \/ 4\)\)\) : limit;/.test(cs) && /if \(!w\.exhausted && actedWaiting \+ inFlightWaiting >= waitingCap\) continue;/.test(cs) && /export const EXHAUSTED_SHARE = [1-9];/.test(cs));
}
// ⑭ no e-mail → no chain (owner 2026-11-20; coordinator 11-27)
{
  const mr = read("../src/generator/mockRefresh.ts");
  const cs = read("../src/generator/chainSupply.ts");
  const aq = read("../src/console/approvalQueue.ts");
  check("⑭ a frissítés, a kapu és az újratervezés minden lánc-lekérdezése e-mailes leadre szűr", (mr.match(/\.where\(CHAIN_ROWS\)\n\s*\.where\(LEAD_HAS_EMAIL_SQL\)/g) ?? []).length >= 4 && /\.where\(LEAD_HAS_EMAIL_SQL\)/.test(mr.slice(mr.indexOf("export async function replanUnfitQueue"))));
  check("⑭ a lánc-utánpótlás (újragenerálás, újrapróba) e-mailes leadre szűr", (cs.match(/\.where\(WAITING_SQL\)\n\s*\.where\(LEAD_HAS_EMAIL_SQL\)/g) ?? []).length >= 2);
  check("⑭ a jóváhagyó lap csak e-mailes leadet listáz, és a csatornája mindig e-mail", /and \$\{LEAD_HAS_EMAIL_SQL\}/.test(aq) && !/expectedChannel\(presence/.test(aq));
  check("⑭ a söprő lépés: e-mail nélkül → TARTVA, e-maillel → vissza a láncba; mindkét időzítő futtatja", /export async function syncNoEmailHolds/.test(mr) && /syncNoEmailHolds\(\)/.test(read("./outreach-dispatch.mts")) && /syncNoEmailHolds\(\)/.test(read("./chain-supply.mts")));
}
// ⑩–⑬ (coordinator 11-27, the owner's „fill, never drop” principle)
{
  const pt = read("../src/media/photoText.ts");
  check("⑩ dátumbélyeg: a sarkokon második OCR-menet nagyítva, sárgaság-csatornán (R−B), a részleges alak (évszám + elválasztó) csak ott számít", /async function readCornerStamp/.test(pt) && /Math\.min\(img\.data\[i\]!, img\.data\[i \+ 1\]!\) - img\.data\[i \+ 2\]!/.test(pt) && /PARTIAL_DATE_RE\.exec\(text\)/.test(pt) && !/PARTIAL_DATE_RE\.exec\(all\)/.test(pt));
  check("⑪ a sáv felirata mondat (≥ 4 szó), szakaszcímet nem ismétel; nincs mondat → felirat nélkül", bandCaption("Galerija", []) === "" && bandCaption("Fotók a házról", ["Fotók a házról"]) === "" && bandCaption("Csendes reggelek a tó partján, a kertben", ["Galéria"]) !== "" && bandCaption("Vendégek véleménye rólunk itt", ["Vendégek véleménye rólunk itt"]) === "");
  const room = { kind: "ok", label: "a bedroom with a bed", probs: { "a bedroom with a bed": 0.77 }, quality: { long: 1600, short: 1200, luma: 120, lap: 900 } } as never;
  const lake = { kind: "ok", label: "a lake shore", probs: { "a lake shore": 0.6 }, quality: { long: 1600, short: 1200, luma: 120, lap: 900 } } as never;
  check("⑫ szoba csak akkor nyit, ha nincs kültéri / kilátásos jelölt (elsőbbség, nem tiltás)", isRoomHero(room) && !isRoomHero(lake) && withBestHeroFirst(["szoba", "to"], [room, lake])[0] === "to" && withBestHeroFirst(["szoba"], [room])[0] === "szoba");
  const dark = Buffer.alloc(390 * 506, 40);
  const bright = Buffer.alloc(390 * 506, 140);
  check("⑫ a telefonos első képernyő képsávja mérve: sötét → bukás, világos → átmegy", heroScreenStats(dark, 390, 506).midMean < HERO_SCREEN_DARK && heroScreenStats(bright, 390, 506).midMean > HERO_SCREEN_DIM && /a nyitóképernyő telefonon sötét \/ fakó/.test(read("../src/outreach/mockRenderGate.ts")));
  const ms = read("../src/engine/moduleSections.ts");
  check("⑬ a felszereltség-modul mindig feltöltve (forrás → standard tételek, MINTA), üres keret és elhagyás nincs", /function withStandardFill/.test(ms) && !/szándékosan nincs kitalált szolgáltatás/.test(ms) && !/items\.length < SAMPLE_AMENITY_MIN && \(d\.highlights/.test(ms));
  check("⑬ a Parallax-rács és a modul ugyanabból a standard készletből tölt", /GRID_FILL = STANDARD_FACILITY_FILL/.test(read("../src/engine/templates/parallax.ts")) && /STANDARD_FACILITY_FILL/.test(ms));
}
// ⑰ the Parallax is always one of the two plans (owner 11-27, „Parallax ok”)
{
  const cs = read("../src/generator/chainSupply.ts");
  check("⑰ a Parallax terv újrapróbája csak képkiosztás: oldal-lelet vagy elfogyott képpróba → tartás, sablonváltás soha", retryPlanFor(fail(f("overflow")), { ...fresh, parallax: true }).step === "hold" && retryPlanFor(fail(f("repeat", "https://x.hu/a.jpg")), { ...fresh, parallax: true }).step === "photos" && retryPlanFor(fail(f("repeat", "https://x.hu/a.jpg")), { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX, parallax: true }).step === "hold");
  check("⑰ sablont csak a 2. terv cserél, a Kapunyitás és a Névből növő között", /const freeTemplate = isParallax \? null : \(\[\.\.\.SECOND_PLAN_TEMPLATES\]/.test(cs) && SECOND_PLAN_TEMPLATES.has("gate-opening") && SECOND_PLAN_TEMPLATES.has("wordmark-grow") && !SECOND_PLAN_TEMPLATES.has("parallax"));
  check("⑰ az újragenerálás fő terve Parallax, a 2. terv tartaléka sosem Parallax", /const newMain = await generatePlan\(leadId, "parallax", fields, new Set\(\)\)/.test(cs) && /const other = \["wordmark-grow"\]\.find/.test(cs));
  check("⑰ a Parallax nélküli pár Parallaxot kap (az időzítő futtatja), kép nélkül nem próbálja újra", /export async function restoreParallaxQueue/.test(cs) && /parallaxRestore/.test(cs) && /restoreParallaxQueue\(/.test(read("./chain-supply.mts")));
}
// ⑱–㉑ (coordinator 11-27, 3rd round: „tölts, ne hagyj el”)
{
  const tk = read("../src/engine/templateKit.ts");
  check("⑱ a minta-szobablokk nem marad el: a kép nélküli kártya MINTA stock hálószobát kap (5+ fotónál is)", !/rooms\.every\(\(r\) => !r\.photo\)\) return null/.test(tk) && !/rs\.every\(\(r\) => !r\.photo\)/.test(read("../src/engine/moduleSections.ts")) && /a short styled library is topped up from the general one/.test(read("../src/engine/stock.ts")));
  const px = read("../src/engine/templates/parallax.ts");
  check("⑳ a cím doboza sosem keskenyebb a leghosszabb szónál (em-ben, a kicsinyítéssel együtt), a mobil fix méret is a plafonhoz igazodik", /--cit-hero-wmeasure:/.test(tk) && /max-width:max\(var\(--cit-hero-measure,16ch\),var\(--cit-hero-wmeasure,0px\)\)/.test(px) && /\.t-hero h1\{font-size:min\(30px,var\(--cit-hero-cap,999px\)\)\}/.test(px));
  check("⑳ a Névből növő címe is a leghosszabb szóhoz igazodik (vegyes betűs szorzóval)", /export function heroWordFit/.test(tk) && /<h1\$\{heroWordFit\(data\.name\)\}>/.test(read("../src/engine/templates/wordmarkGrow.ts")) && /max-width:max\(12ch,var\(--cit-hero-wmeasure,0px\)\)/.test(read("../src/engine/templates/wordmarkGrow.ts")));
  const pt2 = read("../src/media/photoText.ts");
  check("㉒ feliratos kép: forgatott OCR (0°, ±28°) címke-mintára, minden képen (11-29: nem csak a nyitóképen), a kapu jelez (URL-lel)", /export async function readOverlayLabels/.test(pt2) && /for \(const deg of \[0, 28, -28\]\)/.test(pt2) && /withLetters\(v, dd\.photos\[i\]!\.url\)/.test(read("../src/generator/photoCurate.ts")) && /export async function withLetters[\s\S]{0,400}photoOverlayLabels\(url, bytes, deep\)/.test(read("../src/media/photoKind.ts")) && /feliratos nyitókép/.test(read("../src/outreach/mockRenderGate.ts")));
  check("㉑ a semleges „Galéria” cím a saját képek számán dől el (< 3), nem a lefordított szövegen", /const GALLERY_OWN_MIN = 3;/.test(read("../src/engine/render.ts")) && /if \(ownPhotoCount\(data\) >= GALLERY_OWN_MIN\) return recipe;/.test(read("../src/engine/render.ts")));
}
// 12-08 (Leander): a Google photo's size tail is part of its last path segment — the excluded „=w480-rw” is the page's „=w1200”
{
  const { sizelessPhotoKey: k } = await import("../src/engine/samePicture.js");
  const g = "https://lh3.googleusercontent.com/gps-cs-s/ANWiy9TRh-HJ0OYo";
  check("a kizárt Google-fotó a terv képe akkor is, ha más méret-utótaggal áll (=w1200 / =w480-rw / =s1600-k-no): a létra kizárása nem hagyja a galériában",
    k(g + "=w1200") === k(g + "=w480-rw") && k(g + "=s1600-w800-h600-k-no") === k(g) && k("https://lh3.googleusercontent.com/p/A1=w1200") !== k("https://lh3.googleusercontent.com/p/A2=w1200")
      && k("https://example.com/a=w100") !== k("https://example.com/a"));
}
{
  const ch = read("../src/generator/chainSupply.ts");
  check("hatástalan kizárás (12-08, Leander): ha a kapu csak a terv által már kizárt képeket nevezi meg, a képlépés tervenként egyszer újra fut (bélyeg), a lead-keretbe sem számít",
    /export const EXCLUSION_REDO_STAMP = /.test(ch) && /const exclusionMissed = !stale && own\?\.step === "photos" && namedPics\.length > 0 && namedPics\.every\(\(u\) => ownExcluded\.has\(sizelessPhotoKey\(u\)\)\)/.test(ch)
      && /planPhoto: exclusionMissed \? 0 :/.test(ch) && /lead: exclusionMissed \? leadTries - \(own\?\.n \?\? 0\) : leadTries/.test(ch)
      && /if \(exclusionMissed\) inputs\.exclusionRedo = EXCLUSION_REDO_STAMP;/.test(ch));
}
// QUANTITY (coordinator 11-27 evening): the gate's CPU first
{
  const cs = read("./chain-supply.mts");
  check("a kör saját határideje (12-08, Leander): a lépések a 600 s-os egység-korlát alatti maradékot kapják, a várakozó sorok visszaléptetése a kör elején fut — 02:01 és 10:41 között minden kört a systemd ölt meg az utolsó lépés előtt",
    /const TICK_DEADLINE_MS = 570_000;/.test(cs) && /const ITEM_RESERVE_MS = 180_000;/.test(cs) && /const left = \(ms: number\): number => Math\.max\(0, Math\.min\(ms, TICK_DEADLINE_MS - ITEM_RESERVE_MS - \(Date\.now\(\) - started\)\)\);/.test(cs)
      && cs.indexOf("await releaseFailedRegenerations();") > 0 && cs.indexOf("await releaseFailedRegenerations();") < cs.indexOf("await retryFailedQueue(")
      && /regenerateGainedPhotoPlans\(left\(GAINED_PHOTO_BUDGET_MS\)\)/.test(cs) && /const GAINED_PHOTO_BUDGET_MS = 2 \* 60_000;/.test(cs)
      && /fixLetterStep\(left\(FIX_BUDGET_MS\)\)/.test(cs) && /templatePhotoStep\(left\(TEMPLATE_SWEEP_BUDGET_MS\)/.test(cs));
  check("előszűrő (12-04): a régi terv újragenerálása a fő terv után a lap nyitóképét a render saját függvényével méri — nincs nyitókép → a második terv nem készül, a sor a képforrások ujjlenyomatával vár, és forrás-változáskor magától visszalép",
    (() => { const ch = read("../src/generator/chainSupply.ts"); return /if \(sd && !renderedHeroUrl\(\{ \.\.\.sd, photos: sd\.photos \?\? \[\] \}\)\) \{[\s\S]{0,400}return \{ leadId, ok: false, note: `\$\{REGEN_NO_HERO\} \$\{heroMark\(await heroSourcesSig\(leadId\)\)\}` \};/.test(ch)
      && ch.indexOf("!renderedHeroUrl(") < ch.indexOf("newAlt = await generatePlan(")
      && /export async function releaseHeroWaits[\s\S]{0,900}includes\(heroMark\(sig\)\)\) continue;[\s\S]{0,900}set\(\{ note: QA_WAIT_NOTE \}\)/.test(ch)
      && /\+ \(await releaseHeroWaits\(\)\);/.test(ch)
      && /town_photo_set[\s\S]{0,200}picked_at/.test(ch) && /md5\(raw::text\)/.test(ch)
      // 12-08 (Leander): the curated town library is a picture source too — a deploy that adds a town's curated picture
      // changes the fingerprint, so the waiting row steps back without a town_photo_set write
      && /const cur = lead\.city && country \? curatedTown\(country, townKey\(lead\.city\)\) : null;/.test(ch)
      && /lead\.lon \?\? "-", curated\]\.join\("\|"\)/.test(ch); })());
  check("mennyiség (12-04 „felesleges várakozás nincs”): a fék / forró gép / valódi lap-várás alatt 1 sor; üres kapunál és hűvös gépnél a kapu sorát a fék alatt tartó mennyiség, párhuzamosan",
    /const backlog = await gateWorkBacklog\(\);/.test(cs) && /const pageYield = pending > 0 && backlog > 0;/.test(cs)
      && /const slow = backlog > REGEN_MAX_GATE_BACKLOG \|\| busy >= REGEN_CPU_MAX \|\| pageYield;/.test(cs)
      && /const limit = slow \? 1 : Math\.max\(1, Math\.floor\(\(REGEN_MAX_GATE_BACKLOG - backlog\) \/ 2\)\);/.test(cs)
      && /const parallel = !slow && backlog === 0 \? REGEN_PARALLEL : 1;/.test(cs) && /const REGEN_CPU_MAX = 70;/.test(cs)
      && /concurrency = 1,[\s\S]{0,4000}Promise\.all\(Array\.from\(\{ length: Math\.max\(1, Math\.min\(concurrency/.test(read("../src/generator/chainSupply.ts"))
      && /export async function gateWorkBacklog/.test(read("../src/generator/mockRefresh.ts")));
  const g = read("../src/outreach/mockRenderGate.ts");
  check("mennyiség: a mérő-böngésző nem tölti a Google-térképet (mobil + asztali), a térkép-dobozt az iframe megléte dönti el", (g.match(/maps\\\.google\\\.com\|www\\\.google\\\.com\\\/maps/g) ?? []).length >= 2 && /mapBlank = !\(await page\.\$\("\.cit-map-box iframe\[src\]"\)\)/.test(g));
}
// 12-18 (coordinator, PT): a reviewer-held plan marked for the town re-pick is refreshed — last in the order, not in the brake
{
  const mr = read("../src/generator/mockRefresh.ts");
  check("átnéző-tartás + településkép-újraválasztás: a frissítés felveszi (utolsó szint, a fék nem)",
    /eb\.or\(\[CHAIN_ROWS\(eb\), MOCK_REVIEW_HOLD_STALE_SQL, REVIEW_HOLD_REPICK_SQL(?:, EXHAUSTED_OLD_GENERATOR_SQL)?\]\)/.test(mr) && /or \$\{TOWN_PICK_STALE_SQL\} or \$\{TOWN_REPICK_MARKED_SQL\} or \$\{PAIR_REPICK_DUE_SQL\}/.test(mr)
      && !/when \$\{TOWN_PICK_STALE_SQL\} or \$\{TOWN_REPICK_MARKED_SQL\}/.test(mr));
}
// GATE CAPACITY (coordinator 11-29, 17:4x): the refresh yields to the gate, the gate takes the page first, the room is measured
{
  const mr = read("../src/generator/mockRefresh.ts");
  const od = read("./outreach-dispatch.mts");
  check("kapu-kapacitás: a mock-frissítés a kapu SAJÁT során fékez (gateBacklogOver, nem a frissítést is számoló gateWorkBacklog), > 30 tervnél csak a lap és a félkész sorai",
    /gateQueue = await gateBacklogOver\(Math\.max\(REFRESH_MAX_GATE_BACKLOG, GATE_BEHIND\)\);\s*const pageOnly = gateQueue > REFRESH_MAX_GATE_BACKLOG;\s*const r = await refreshStaleQueue\(budget, undefined, \{ pageOnly \}\);/.test(od) &&
      /export const REFRESH_MAX_GATE_BACKLOG = 30;/.test(mr) && /\$if\(page, \(q\) => q\.where\(sql<boolean>`\(\$\{TOWN_PICK_STALE_SQL\} or \$\{OFFER_PROGRESS_SQL\} >= 1( or \$\{ROOMS_HELD_SQL\})?( or \$\{MOCK_REVIEW_HOLD_STALE_SQL\})?\)`\)\)/.test(mr));
  {
    const csrc = read("../src/generator/chainSupply.ts");
    const { NO_OPENING_PICTURE_RE: re } = await import("../src/generator/chainSupply.js");
    check("nyitókép nélküli lap (12-07): a várakozó út a kapu mindhárom szövegére indul (nincs nyitókép-fotó · szürke sáv · nincs nyitókép: a saját képek a mérce alatt), a terv bélyeget kap a kínálat-számlálónak",
      re.test("nincs nyitókép: a saját képek a mérce alatt, se település-, se tájegység-kép (képre vár)") && re.test("nincs nyitókép-fotó mozgó nyitóképes sablonon") && re.test("szürke sáv") && !re.test("nyitókép a mérce alatt") &&
        /NO_OPENING_PICTURE_RE\.test\(f\.detail\)/.test(csrc) && /const stamp = sdNow \? baseHeroStamp\(sdNow as never\) : \{\};/.test(csrc));
  }
  check("kapu-kapacitás: hosszú kapu-sornál (> 60 ítéletre vár) a söprések 15 s-ot kapnak, a frissítés csak egy lap-kört, a kapu a maradékot",
    /const GATE_BEHIND = 60;/.test(od) && /const gateBehind = gateQueue > GATE_BEHIND;/.test(od) &&
      /behind \|\| gateBehind \? SWEEP_BEHIND_MS : ms/.test(od) && /if \(firstLeft !== 0 && \(behind \|\| !gateBehind\)\) await refreshOnce\(/.test(od));
  check("kapu-kapacitás: a kapu és a frissítés sorrendje: a kérő leadje, aztán a szint (lapon volt → félkész → többi), azon belül az országok felváltva",
    /export const PAGE_FIRST_ORDER = \(tier: RawBuilder<unknown>\) =>\s*sql`\$\{REQUESTED_FIRST_SQL\} desc, \$\{SENDABLE_SOURCE_FIRST_SQL\} desc, \$\{tier\} desc, row_number\(\) over \(partition by \$\{LEAD_COUNTRY_SQL\}, \$\{SENDABLE_SOURCE_FIRST_SQL\}, \$\{tier\}/.test(mr) && /\.orderBy\(PAGE_FIRST_ORDER\(OFFER_PROGRESS_SQL\)\)\s*\.execute\(\);\s*(\}|(\/\/.*\n\s*)*return \(await withoutSendHolds\(rows,)/.test(mr));
  check("kapu-kapacitás: az új audit indításának helye a futás MÉRT átlag-auditja (60–150 s), nem fix 60 s; a lépés kiírja (auditS)",
    /const room = \(\) => Math\.min\(REGATE_ROOM_MAX_MS, Math\.max\(REGATE_RENDER_ROOM_MS, audits \? auditMs \/ audits : 0\)\);/.test(mr) && !/REGATE_RENDER_ROOM_MS > budgetMs/.test(mr) && /auditS:/.test(mr));
  check("kapu-kapacitás: a kapu a futás végéig kap keretet (REGATE_TAIL_MS 30 s)", /const REGATE_TAIL_MS = 30_000;/.test(od));
}
// SEND LANE (coordinator 11-30: one letter every ~9 minutes): the send tick only sends, the upkeep runs in its own unit
{
  const od = read("./outreach-dispatch.mts");
  const tickCase = od.slice(od.indexOf('case "tick": {'), od.indexOf('case "maintain": {'));
  const maintCase = od.slice(od.indexOf('case "maintain": {'), od.indexOf('case "ramp": {'));
  check("küldő sáv: a tick csak küld (nincs benne kapu-újramérés / mock-frissítés / halott-kép / újratervezés), a karbantartás a maintain parancsban",
    tickCase.length > 0 && !/regateStaleQueue|refreshStaleQueue|markDeadPhotoPlans|replanUnfitQueue|syncNoEmailHolds/.test(tickCase)
      && /regateStaleQueue\(/.test(maintCase) && /refreshStaleQueue\(/.test(maintCase) && /markDeadPhotoPlans\(/.test(maintCase));
  const svc = read("../deploy/systemd/citoviso-outreach-maintain.service");
  const targets = read("../deploy/systemd/targets.json");
  check("küldő sáv: a karbantartás saját éles időzítőn fut (citoviso-outreach-maintain), a küldő a valós eltelt időből számolja a részét",
    /outreach-dispatch\.mts maintain/.test(svc) && /"citoviso-outreach-maintain\.timer": \{ "target": "prod" \}/.test(targets)
      && /tickAllowance\(now, settings\.ramp, await sentToday\(\), nowArg \? null : await lastSentTodayAt\(\), countryQuotaSum\(await openQuotaCountries\(\)\)\)/.test(od));
}
// QUANTITY 11-28 (new box): the brake counts the real work; a stale town pick is taken again from the current set
{
  const mr = read("../src/generator/mockRefresh.ts");
  check("mennyiség: a fék csak a valódi munkát számolja (frissítés vagy a fotószabályon átmenő, ítélet nélküli aktuális terv)", /\(\$\{DISPATCH_PHOTOS_OK_SQL\} and coalesce\(\(a\.inputs->'renderGate'->>'version'\)::int, 0\) < 15\)/.test(mr));
  check("mennyiség: az elavult (bélyeg nélküli) településkép-választás frissítésre kerül, és a mai készletből újraválasztódik, naponta egyszer próbálva", /export const TOWN_PICK_STALE_SQL/.test(mr) && /not \$\{MOCK_CURRENT_GENERATOR_SQL\} or \$\{TOWN_PICK_STALE_SQL\}/.test(mr) && /await townPhotosForMock\(/.test(mr) && /townRepickAt/.test(mr));
  check("az eszkalációs utánkövető az elutasító válaszolót is kihagyja (bármely prospect leiratkozása, vagy Poe „elutasító / nem érintett” minősítése)", /export async function leadRejected/.test(read("../src/outreach/escalationFollowup.ts")) && /suggestion_basis\[1\] ilike 'elutasító%'/.test(read("../src/outreach/escalationFollowup.ts")));
}
// the hero title's accent line on its picture (quality colleague 11-28: Horizont, Káma, Napfény)
{
  const g = read("../src/outreach/mockRenderGate.ts");
  const grey = (v: number) => Buffer.alloc(400, v);
  check("a kiemelt sor a mögötte lévő képhez mérve (betűk átlátszók, árnyék nélkül, a háttér világosabb negyede): világos kiemelés világos háttéren bukik, sötéten átmegy", (groundContrast([185, 193, 137], grey(150), "x")?.ratio ?? 9) < 3 && (groundContrast([185, 193, 137], grey(40), "x")?.ratio ?? 0) >= 3);
  check("a kapu a fehér és a sötét tartalék közül a jobban olvashatót írja elő, az újrapróba azzal renderel (kép- és sablonváltás nélkül)",
    heroLineFix({ text: "x", accent: true, ratio: 1.4, white: 3.7, dark: 1.1, where: "" }) === "hero-accent-light" && heroLineFix({ text: "x", accent: true, ratio: 1.4, white: 1.2, dark: 5, where: "" }) === "hero-accent-dark" && /\.heroAccentTone = plan5\.accent === "hero-accent-dark"/.test(read("../src/generator/chainSupply.ts")) && /\.t-hero h1\.t-em-light em\{color:#fff\}/.test(read("../src/engine/templates/parallax.ts")));
  // QA-3 12-06 (Réti dc0453d1, Orgona d8bc3e8d): the title on the desktop too, as the guest scrolls; a veil when no colour reads
  // owner 2026-12-10 „NE LEGYEN SÖTÉTÍTÉS”: the step is a dark letter contour, never a darkening veil over the photo
  check("ha sem a fehér, sem a sötét nem olvasható, vagy a cím sima sora halvány → betűkontúr (heroVeil), sötétítő réteg nélkül, mindhárom engedett sablonban; a kontúros címet a kapu olvashatónak veszi",
    heroLineFix({ text: "x", accent: true, ratio: 1.4, white: 2.1, dark: 1.3, where: "" }) === "hero-veil" && heroLineFix({ text: "x", accent: false, ratio: 2, white: 2, dark: 1, where: "" }) === "hero-veil" &&
    ["parallax", "gateOpening", "wordmarkGrow"].every((t) => { const src = read(`../src/engine/templates/${t}.ts`); return /contourAttr\((data\.heroVeil|true)\)/.test(src) && /heroContourCss\(/.test(src) && !/--veil/.test(src); }) &&
    /closest\("\[data-cit-contour\]"\)/.test(g));
  check("a cím asztalin is mérődik, a telefon már letöltött képeivel, három görgetési helyen",
    /mergeHeroLines\(heroLines, await heroLinesContrast\(desk,/.test(g) && /const body = bodies\.get\(u\);\s*return body \? route\.fulfill/.test(g) && /const offsets = \[0, \.\.\.\(room > 60/.test(g));
  check("az összevonás a rosszabb helyet tartja, a fehér/sötét a két méret minimuma",
    JSON.stringify(mergeHeroLines([{ text: "a", accent: true, ratio: 4, white: 9, dark: 1, where: "m" }], [{ text: "a", accent: true, ratio: 1.5, white: 3.5, dark: 1.2, where: "d" }])) === JSON.stringify([{ text: "a", accent: true, ratio: 1.5, white: 3.5, dark: 1, where: "d" }]));
  {
    const veilOnly = retryPlanFor(fail({ code: "contrast", detail: "halvány", fix: "hero-veil" }), { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX, parallax: true, accentTried: true });
    check("a fedőréteg-lépés egyszeri, a képes próbák után is fut; utána nem ismétlődik",
      veilOnly.step === "photos" && "veil" in veilOnly && veilOnly.veil === true && retryPlanFor(fail({ code: "contrast", detail: "halvány", fix: "hero-veil" }), { ...fresh, planPhoto: GATE_RETRY_PHOTO_MAX, parallax: true, accentTried: true, veilTried: true }).step === "hold");
  }
  check("a color-mix()-ből számolt szín („color(srgb …)”) is olvasható a kapunak", JSON.stringify(cssRgb("color(srgb 0.5 1 0)")?.map(Math.round)) === "[128,255,0]" && JSON.stringify(cssRgb("rgb(1, 2, 3)")) === "[1,2,3]");
}
// wiring
{
  const pt = read("../src/media/photoText.ts");
  check("OCR-worker-készlet: a felirat-olvasás a legkevésbé foglalt workeren fut (nem egy közös szálon), méret magok − 2 (1–6)",
    /export const OCR_WORKERS = Math\.max\(1, Math\.min\(6, [^\n]*os\.cpus\(\)\.length - 2\)\)/.test(pt) && !/getWorker\(/.test(pt) && (pt.match(/withWorker\(/g) ?? []).length >= 3);
}
{
  const tick = read("./chain-supply.mts");
  check("az időzítő futtatja mindhármat (③ sorba · ⑤ újrapróba · ① újragenerálás)", /enqueueReadyWithoutRow\(\)/.test(tick) && /retryFailedQueue\(/.test(tick) && /regenerateOldQueue\(/.test(tick));
  const unit = read("../deploy/systemd/citoviso-chain-supply.service");
  check("saját egység, a kiküldőnél alacsonyabb CPU-súllyal", /chain-supply\.mts tick/.test(unit) && /CPUWeight=10/.test(unit) && /Nice=15/.test(unit));
  check("az időzítő élesre megy (targets.json prod)", /"citoviso-chain-supply\.timer": \{ "target": "prod" \}/.test(read("../deploy/systemd/targets.json")));
  // the lead's own website into its photo set (11-29): the tick reads it, through the operator-link reader, once per lead
  const os = read("../src/scraper/ownSitePhotoStep.ts");
  check("saját honlap képei: az időzítő olvassa (ownSitePhotoStep), a meglévő olvasón át (attachPhotoLinks), leadenként egyszer, a tartott ajánlatot újragenerálja",
    /ownSitePhotoStep\(left\(OWN_SITE_BUDGET_MS\), \(id\) => regenerateRowOrHold\(id\)\)/.test(tick) && /attachPhotoLinks\(c\.id, c\.website\),/.test(os)
      && /l\.raw->'ownSiteRead' is null/.test(os) && /'\{ownSiteRead\}'/.test(os) && /c\.dispatchStatus === "held" \|\| c\.dispatchStatus === "queued"/.test(os) && /coalesce\(d\.status, '-'\) in \('-', 'held', 'queued'\)/.test(os));
  // 12-29 (Production: the firing timed out in every firing for 15 h — one slow own site, read first every time)
  check("saját honlap: a lead az olvasás ELŐTT jelölve, egy olvasás legfeljebb OWN_SITE_ITEM_MAX_MS, utána a következő lead jön",
    os.indexOf("OWN_SITE_CUT_NOTE}` });") > 0 && os.indexOf("OWN_SITE_CUT_NOTE}` });") < os.indexOf("attachPhotoLinks(c.id, c.website),")
      && /Promise\.race\(\[\s*attachPhotoLinks/.test(os) && /OWN_SITE_ITEM_MAX_MS = 120_000/.test(os) && /process\.exit\(process\.exitCode \?\? 0\)/.test(tick));
  check("talált honlap újraítélése: az ítélet nélküli olvasás is bélyeget kap (FOUND_REJUDGE_RETRY_HOURS múlva, legfeljebb FOUND_REJUDGE_MAX_TRIES-szor)",
    /rejudgeTries'\)::int, 0\) < \$\{FOUND_REJUDGE_MAX_TRIES\}/.test(os) && /'\{foundSiteRead,rejudgeTries\}'/.test(os));
  {
    const pq = read("../src/scraper/sources/portals/photoQuality.ts");
    check("képméret-próba: párhuzamosan (PROBE_CONCURRENCY), hívásonként PROBE_BUDGET_MS-on belül; a ki nem mért kép a mérhetetlen szabálya szerint",
      /export const PROBE_CONCURRENCY = 6/.test(pq) && /export const PROBE_BUDGET_MS = 60_000/.test(pq) && /Date\.now\(\) - started < budgetMs/.test(pq) && /sizes\[i\] \?\? dimensionsFromUrl\(p\.url\)/.test(pq));
    const pc = read("../src/generator/photoCurate.ts");
    check("a generátor ugyanazt a képet hagyja ki a nyitásból, amit a kapu elutasít: a lead saját ÉS a közös (más leadnél elutasított) képei",
      /ownerRefusedSharedHeroes\(\)\.catch/.test(pc) && /new Set\(\[\.\.\.own\.keys\(\), \.\.\.shared\.keys\(\)\]\)/.test(pc));
  }
  // coordinator 12-05 (QA-2: own-site leads with a 100 % stock plan on the page): the page and the send wait for the read
  const pg = read("../src/console/approvalQueue.ts");
  const ad = read("../src/outreach/autoDispatch.ts");
  const pgate = read("../src/outreach/mockPhotoGate.ts");
  check("saját honlap: a tulaj lapja és a kiküldés vár az olvasásra (OWN_SITE_PENDING_SQL), a 0 képes olvasás okkal jelölve, a régebbi terv újragenerálva",
    /and not \$\{OWN_SITE_PENDING_SQL\}/.test(pg) && /not exists \(select 1 from lead l, mock_artifact a where l\.id = outreach_dispatch\.lead_id and a\.id = outreach_dispatch\.artifact_id and \$\{OWN_SITE_PENDING_SQL\}\)/.test(ad)
      && /l\.raw->'ownSiteRead' is null/.test(pgate) && /a\.generated_at < \(l\.raw->'ownSiteRead'->>'at'\)::timestamptz/.test(pgate)
      && /l\.raw->'foundSiteRead' is null/.test(pgate) && /!~\* \$\{FREEMAIL\.source\}/.test(pgate) && /'https:\/\/' \|\| split_part/.test(os)
      && /releaseOwnSiteCancels\(\)/.test(read("./chain-supply.mts")) && /d\.status = 'cancelled' and d\.note like/.test(os) && /set status = 'held', note = \$\{QA_WAIT_NOTE\}/.test(os)
      && /OWN_SITE_NO_PHOTO/.test(os) && /ownSiteStaleRows\(OWN_SITE_STALE_PER_FIRING\)/.test(os) && /export async function regenerateRowOrHold/.test(read("../src/generator/chainSupply.ts")));
}
{
  // the candidate query runs (dev DB, read only)
  const { ownSiteCandidates } = await import("../src/scraper/ownSitePhotoStep.js");
  const rows = await ownSiteCandidates(3).then((r) => r, () => null);
  check("saját honlap képei: a jelölt-lekérdezés fut (elavult honlap, e-mail, kevés kép, még nem olvasott)", Array.isArray(rows));
  const { foundSiteCandidates } = await import("../src/scraper/ownSitePhotoStep.js");
  const fr = await foundSiteCandidates(3).then((r) => r, () => null);
  check("talált honlap (VAN_HONLAP): a jelölt-lekérdezés fut", Array.isArray(fr));
  const os2 = read("../src/scraper/ownSitePhotoStep.ts");
  check("talált honlap: csak igazolt azonosság után lesz a lead honlapja (a talált URL nem igazolhatja önmagát), utána értékelés és átminősítés",
    /readOwnSitePhotos\(c\.url, \{ \.\.\.raw, website: undefined, websiteStatus: "none" \}/.test(os2) && /assessWebsite\(c\.url\)/.test(os2) && /qualification: q \}/.test(os2) && /l\.raw->'foundSiteRead' is null/.test(os2)
      && /foundSiteStep\(left\(FOUND_SITE_BUDGET_MS\)\)/.test(read("./chain-supply.mts")));
}

{
  // DEAD PHOTOS LEAVE THE PAGE (11-29, Bodzavirág: 6 empty gallery frames — the portal took 6 of 8 photos down)
  const http = await import("node:http");
  const sharpMod = (await import("sharp")).default;
  const jpg = await sharpMod({ create: { width: 8, height: 8, channels: 3, background: "#888" } }).jpeg().toBuffer();
  const srv = http.createServer((req, res) => {
    if (req.url?.startsWith("/gone")) { res.writeHead(404); res.end("nope"); }
    else if (req.url?.startsWith("/html")) { res.writeHead(200, { "content-type": "text/html" }); res.end("<html>nincs</html>"); }
    else if (req.url?.startsWith("/busy")) { res.writeHead(503); res.end("later"); }
    else if (req.url?.startsWith("/hotlink")) { res.writeHead(403); res.end("no"); }
    else { res.writeHead(200, { "content-type": "image/jpeg" }); res.end(jpg); }
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as { port: number }).port;
  const u = (p: string) => `http://127.0.0.1:${port}/${p}-${Date.now()}.jpg`;
  const { deadPhotoUrls } = await import("../src/generator/photoAlive.js");
  const urls = { gone: u("gone"), html: u("html"), busy: u("busy"), hotlink: u("hotlink"), ok: u("ok") };
  const dead = await deadPhotoUrls(Object.values(urls)).catch(() => null);
  srv.close();
  check("halott kép: a 404 és a kép helyett kapott weboldal halott; az 503, a 403 (hotlink) és az élő kép nem (nem dobunk el képet egy akadáson)",
    !!dead && dead.length === 2 && dead.includes(urls.gone) && dead.includes(urls.html));
  const cur = read("../src/generator/photoCurate.ts");
  const ref = read("../src/generator/mockRefresh.ts");
  const pg = read("../src/outreach/mockPhotoGate.ts");
  const od = read("./outreach-dispatch.mts");
  check("halott kép: generáláskor és minden újrarenderelésnél kiesik (curateMockPhotos), a településkép is (refreshMock)",
    /const dead = new Set\(await deadPhotoUrls\(input\.map/.test(cur) && /input\.filter\(\(p\) => !dead\.has\(p\.url\)\)/.test(cur) && /deadTown\.has\(g\.url\)/.test(ref));
  check("halott kép: a várakozó terv képeit naponta megnézzük, a halottas terv nem aktuális, a frissítő nélküle rendereli újra (a jel lekerül)",
    /not \(coalesce\(a\.inputs, '\{\}'::jsonb\) \? 'deadPhotos'\)/.test(pg) && /await markDeadPhotoPlans\(/.test(od) && /\.\.\.withoutDeadMark\(inputs\)/.test(ref) && /ALIVE_RECHECK_HOURS = 24/.test(ref));
  // 11-29 night (coordinator, f03c1ba1 Villány — the lodging's site took 5 of 6 photos down): the owner's page first, the
  // shrunken plan is taken by the refresh whatever its photo count, and its re-render walks own → town → base hero
  check("halott kép: a tulaj lapjának ajánlatai elöl, tickenként 60 terv, 6 kép egyszerre",
    /orderBy\(sql`\$\{OFFER_PROGRESS_SQL\} desc`\)/.test(ref) && /ALIVE_BATCH = 60/.test(ref) && /ALIVE_CONCURRENCY = 6/.test(read("../src/generator/photoAlive.ts")));
  check("halott kép: a frissítő a halottas és az alap hősös tervet is elviszi (képszámtól függetlenül), a létra: élő saját → település → alap hős",
    /REFRESHABLE_PHOTO_SQL = sql<boolean>`[\s\S]{0,200}\? 'deadPhotos'/.test(ref) && (ref.match(/\.where\(REFRESHABLE_PHOTO_SQL\)/g) ?? []).length === 2
      && /Array\.isArray\(inputs\.deadPhotos\)[\s\S]{0,400}recordUsablePhotos\([\s\S]{0,800}townPhotosForMock\(/.test(ref));
  check("teli-demó (ADR-0557): a frissítő a teli bélyeg előtti tervet képszámtól függetlenül elviszi",
    /REFRESHABLE_PHOTO_SQL = sql<boolean>`[\s\S]{0,120}or coalesce\(\$\{MOCK_ROOMS_STALE_SQL\}, false\)/.test(ref));
  // the plan query runs (dev DB): budget 1 ms, no photo fetched
  const { markDeadPhotoPlans } = await import("../src/generator/mockRefresh.js");
  const q = await markDeadPhotoPlans(1, 1).then((r) => r, (e: Error) => e);
  check(`halott kép: a terv-lekérdezés fut (${q instanceof Error ? q.message.slice(0, 80) : "ok"})`, !(q instanceof Error));
}

{
  // THE BASE HERO (owner 2026-11-29 „ha nincs jó település kép legyen valami alap hero” · „Meg több ilyen általános stock kép”)
  const { renderSite, renderedHeroUrl } = await import("../src/engine/render.js");
  const { landscapeCategory, stockLibrary } = await import("../src/engine/stock.js");
  const base = (o: Record<string, unknown>) => ({ name: "Teszt Vendégház", tagline: "", intro: "Csendes szállás.", photos: [], highlights: [], contact: {}, place: { city: "Kisfalu", country: "HU" }, stockSeed: "lead-0", ...o }) as never;
  const rec = (t: string) => ({ template: t, skin: "warm", archetype: "stacked", sections: [{ kind: "hero" }, { kind: "gallery" }] }) as never;
  let okAll = true;
  const why: string[] = [];
  for (const t of ["parallax", "wordmark-grow", "gate-opening"]) {
    // (a Bakony village with its coordinate: since 12-03 a library landscape opens only in the lead's own landscape unit; since
    // 12-04 a townscape only in its own settlement; since 12-06 only an EXCELLENT one (the CLIP probe) — the Bakony's two
    // CC0 forest views pass it, the Mátra's no longer do)
    const sd = base({ place: { city: "Lovinac", country: "HR" }, geo: { lat: 44.363, lon: 15.531 } }); // rules 12: a judge-passed CC0 view
    const hero = renderedHeroUrl(sd) ?? "";
    const html = renderSite(rec(t), sd, { phase: "mock" });
    const marked = new RegExp(`data-cit-sample="1"[^>]*(?:src="|background-image:url\\(')${hero.replace(/[.]/g, "\\.")}`).test(html);
    const elsewhere = /\/assets\/stock\/landscape-/.test(/data-cit-module="gallery"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "");
    if (!/^\/assets\/stock\/landscape-/.test(hero) || !marked || elsewhere) { okAll = false; why.push(`${t}: ${hero} jelölt=${marked} galériában=${elsewhere}`); }
  }
  check(`alap hős: saját kép és településkép nélkül mindhárom sablon a táj könyvtári képével nyit, MINTA-jelöléssel, más képhelyen nem${why.length ? ` (${why.join("; ")})` : ""}`, okAll);
  check("alap hős: a táj a lead fajtája szerint (tenger / hegy / Balaton / domb / alföld / vidék)",
    landscapeCategory(base({ townStyle: "mediterranean", place: { city: "Brela", country: "HR" } })) === "landscape-coast"
      && landscapeCategory(base({ townStyle: "alpine", place: { city: "Fužine", country: "HR" } })) === "landscape-mountain"
      && landscapeCategory(base({ place: { city: "Makarska", country: "HR" }, geo: { lat: 43.3, lon: 17.0 } })) === "landscape-coast"
      && landscapeCategory(base({ place: { city: "Siófok", country: "HU" } })) === "landscape-balaton"
      && landscapeCategory(base({ place: { city: "Tiszafüred", country: "HU" } })) === "landscape-plain");
  // the re-judging step takes the rows with a plan to judge first (12-02, coordinator: the owner's page empty)
  check("kapu-újramérés: az ítélet nélküli sorok előre (a friss, új nyitóképes tervek legelöl; a régi szabályú kimerültek utánuk), a már ítéltek jegyzet-követése a végén", /const todo = pending\.filter\(\(x\) => x\.todo\)\.map\(\(x\) => x\.r\);\s+(\/\/.*\n\s+)?const rows = \[\.\.\.todo\.filter\(\(r\) => r\.newMarket && r\.fresh\), \.\.\.todo\.filter\(\(r\) => r\.newMarket && !r\.fresh\), \.\.\.todo\.filter\(\(r\) => !r\.newMarket && r\.fresh\), \.\.\.todo\.filter\(\(r\) => !r\.newMarket && !r\.fresh\), \.\.\.exhausted\.map\(\(x\) => x\.r\), \.\.\.pending\.filter\(\(x\) => !x\.todo\)\.map\(\(x\) => x\.r\)\]/.test(read("../src/generator/mockRefresh.ts")));
  // spread: many leads of one landscape unit get several different pictures, as far as the unit's usable pool reaches (12-03)
  const { baseHeroPool: poolOf } = await import("../src/engine/stock.js");
  for (const [unit, o] of [["HU-matra", { place: { city: "Mátrafüred", country: "HU" }, geo: { lat: 47.83, lon: 19.96 } }], ["HR-istria", { townStyle: "mediterranean", place: { city: "Rovinj", country: "HR" }, geo: { lat: 45.08, lon: 13.64 } }], ["HU-tisza-to", { place: { city: "Tiszafüred", country: "HU" }, geo: { lat: 47.62, lon: 20.76 } }]] as const) {
    const pool = poolOf(base(o)).length;
    const got = new Set(Array.from({ length: 40 }, (_, i) => renderedHeroUrl(base({ ...o, stockSeed: `lead-${i}` })) ?? null));
    const pics = [...got].filter(Boolean).length;
    check(`alap hős szórása (${unit}): 40 lead → ${pics} különböző kép (a tájegység használható képei: ${pool}); legalább 4, ha van; üres tájegység → nincs alap hős`, pool === 0 ? pics === 0 : !got.has(null) && pics >= Math.min(4, pool));
  }
  {
    // 12-03 (coordinator): the region first, then the kind; the day's cap per country spreads one picture's openings
    const { leadUnit, baseHeroPool, BASE_HERO_MAX_KM } = await import("../src/engine/stock.js");
    const at = (city: string, country: string, lat: number, lon: number) => base({ place: { city, country }, geo: { lat, lon } });
    const units = [leadUnit(at("Rovinj", "HR", 45.08, 13.64)), leadUnit(at("Krk", "HR", 45.03, 14.57)), leadUnit(at("Makarska", "HR", 43.3, 17.02)), leadUnit(at("Hvar", "HR", 43.17, 16.44)), leadUnit(at("Tiszaújváros", "HU", 47.93, 21.04)), leadUnit(at("Szilvásvárad", "HU", 48.1, 20.39)), leadUnit(at("Eger", "HU", 47.9, 20.37)), leadUnit(at("Gyál", "HU", 47.38, 19.22)), leadUnit(at("Tihany", "HU", 46.91, 17.89))];
    check(`tájegység a koordinátából (${units.join(" ")})`, units.join(" ") === "HR-istria HR-kvarner-islands HR-central-dalmatia HR-central-islands HU-borsodi-mezoseg HU-bukk HU-bukkalja HU-pesti-sik HU-balaton");
    // Beregi Apartman (Tiszaújváros, 12-03): every picture its pool offers is of its own unit and within the ceiling
    const beregi = base({ place: { city: "Tiszaújváros", country: "HU" }, geo: { lat: 47.9348, lon: 21.0433 }, stockSeed: "beregi" });
    const bp = baseHeroPool(beregi);
    const far = (e: { lat?: number; lon?: number }) => e.lat == null || Math.hypot((e.lat - 47.93) * 111, ((e.lon ?? 0) - 21.04) * 75) > BASE_HERO_MAX_KM + 5;
    check(`tájegység kemény: Tiszaújváros alap hőse csak a Borsodi-Mezőségből, ≤${BASE_HERO_MAX_KM} km (${bp.length} jelölt)`, bp.every((e) => e.region === "HU-borsodi-mezoseg" && !far(e)));
    check("tájegység kemény: koordináta nélküli lead nem kap könyvtári tájképet (képre vár)", baseHeroPool(base({ place: { city: "Siófok", country: "HU" }, stockSeed: "nogeo" })).length === 0);
    const lead = base({ place: { city: "Mátrafüred", country: "HU" }, geo: { lat: 47.83, lon: 19.96 }, stockSeed: "cap-1" });
    const first = baseHeroPool(lead)[0]?.file;
    const next = baseHeroPool({ ...lead, baseHeroAvoid: first ? [first] : [] } as never)[0]?.file;
    check("napi korlát: a korlátot elért kép mögé kerül, a következő jelölt nyit", !first || baseHeroPool(lead).length < 2 || (next !== undefined && next !== first));
    const cap = read("../src/generator/baseHeroCap.ts");
    check("napi korlát bekötve: a generátor és a frissítő a render előtt olvassa, a terv a nyitóképét napra bélyegzi, a lista nem tárolódik",
      /BASE_HERO_DAILY_MAX = \d+;/.test(cap) && /count\(distinct a\.lead_id\) >= \$\{BASE_HERO_DAILY_MAX\}/.test(cap)
        && /siteData = await withBaseHeroCap\(siteData, leadId\)/.test(read("../src/generator/generateEngine.ts")) && /siteData: withoutBaseHeroCap\(siteData\)/.test(read("../src/generator/generateEngine.ts")) && /\.\.\.baseHeroStamp\(siteData\)/.test(read("../src/generator/generateEngine.ts"))
        && /siteData = await withBaseHeroCap\(siteData, String\(row\.lead_id\)\)/.test(read("../src/generator/mockRefresh.ts")) && /\.\.\.heroStamp \}/.test(read("../src/generator/mockRefresh.ts")));
  }
  const gen = read("../src/generator/generateEngine.ts");
  const gate = read("../src/outreach/mockRenderGate.ts");
  const pg = read("../src/outreach/mockPhotoGate.ts");
  const arm = read("../src/generator/depthArm.ts");
  const th = read("../src/generator/townHero.ts");
  check("alap hős bekötés: a generátor bármely sablont enged (két terv), a kapu a jelöletlen stock-nyitóképet buktatja, a mozdulatlant a mozgás-szabály, a kiküldés engedi, a térhatás a tár fájljából dolgozik, a település stílusa kép nélkül is jön",
    /const baseHero = !opts\.archetype && photos\.length === 0 && !townPhoto && hasBaseHeroLibrary\(\)/.test(gen) && /noPhotoHero = [^;]*!baseHero/.test(gen)
      && /if \(!heroSlot\?\.sample\) findings\.push\(\{ code: "stock", detail: `jelöletlen mintakép a nyitóképen/.test(gate)
      && /THE BASE HERO[\s\S]{0,1100}a\.inputs->>'baseHero' = 'true' and a\.inputs->'siteData'->'townPhoto' is null[\s\S]{0,300}townGallery' is null\s+or \(a\.inputs->'siteData'->'townGallery'->0->'pick'->>'version'/.test(pg)
      && /\.\.\.\(baseHero \? \{ baseHero: true \} : \{\}\)/.test(gen) && /baseHero: baseHeroMark/.test(read("../src/generator/mockRefresh.ts"))
      && /function coverUrlOf\([\s\S]{0,300}s\.cover && stockUrl\(s\.u\)/.test(gate) && /sameStockFile\(u, heroUrl\)/.test(gate)
      && /if \(stockUrl\(url\)\) return readFile/.test(arm) && /img: stockUrl\(hero\) \? hero :/.test(arm)
      && /return \{ hero: null, gallery: \[\], style: set\.style \}/.test(th));
}

// ── NYELVI KAPU = A KIMENŐ FÁJL (12-04): csak-fordítva sor nem rögzít magyar visszaesést; a régi zászlót a fájl dönti el ──
{
  const outer = collectFallbacks(() => quietFallbacks(() => tSync("hr", "Ez a sor biztosan nincs a horvát csomagban — 12-04 próba")));
  check("csak-fordítva sor (helyiség-kártya, egység-ablak): a hiányzó fordítás NEM kerül a lap visszaesés-listájára, a sor kimarad",
    outer.fallbacks.length === 0 && outer.value.fellBack === true);
  const ka = read("../src/engine/templateKit.ts");
  check("templateKit: a csak-fordítva sorok a csendes keresésen át mennek (nincs T(HU…) összevetés, ami visszaesést rögzít)",
    !/T\(HU,/.test(ka) && (ka.match(/translatedOnly\(\(\) => T\(d, "/g) ?? []).length === 7);
  const html = '<p>Miran prostor &amp; odmor</p><script>tr("Foglalás \\"most\\"")</script><p>Konyha &lt;b&gt;</p>';
  check("fájl-mérés: a magyar forrás a fájlban — szövegként, HTML- és JSON-escape-pel, helyőrzőnél a leghosszabb darabbal — megtalálva; ami nincs benne, nem",
    JSON.stringify(hungarianOnPage(html, ["Nyugodt hálótér a pihenéshez", 'Foglalás "most"', "Konyha <b>", "Konyha <b> {n}"])) === JSON.stringify(['Foglalás "most"', "Konyha <b>", "Konyha <b> {n}"]));
  const ml = read("../src/generator/mockLanguage.ts");
  const ad = read("../src/outreach/autoDispatch.ts");
  check("a régi nyelvi zászló újramérése a fájlon, újrarenderelés NÉLKÜL (a Mehet él), fájl-mtime-onként egyszer; a tartott sor visszamegy, ha az őr-lelet megszűnt",
    /export async function recheckLanguageFlags[\s\S]{0,1500}hungarianOnPage\(await readFile\(abs, "utf8"\), list\)/.test(ml) && !/recheckLanguageFlags[\s\S]{0,2500}(writeFile|renderSite|refreshMock)\(/.test(ml.slice(ml.indexOf("export async function recheckLanguageFlags")))
      && /inputs\.langRecheck\?\.mtime === mtime\) continue;/.test(ml)
      && /export async function releaseVerdictHolds[\s\S]{0,900}ackCoversVerdicts\(verdictAckOf\(r\.inputs\), blocking\)\)\) continue;[\s\S]{0,200}gatedQueueSet\(r\.lead_id, "újra sorba/.test(ad)
      && /await recheckLanguageFlags\(\);[\s\S]{0,200}await releaseVerdictHolds\(\);/.test(read("chain-supply.mts")));
}

// OLDAL-SZÖVEG (koordinátor 12-05: Tenger-szem mailto nélkül, Pavlović lengyel szobanevek HR lapon, Diana / Rasin „(ID: …)”)
{
  const page = (lang: string, names: string[], mail = "") =>
    `<html lang="${lang}"><body>${names.map((n) => `<div data-cit-room-name="${n}">`).join("")}${mail ? `<a href="mailto:${mail}">` : ""}</body></html>`;
  check("szobanévben portál-azonosító → kapu-lelet", /portál-azonosító/.test(roomNamesWhy(page("hr", ["A2+1 (ID: 13172)", "Studio"])) ?? ""));
  check("csupasz portál-kód (A5+1) → kapu-lelet", /portál-kód/.test(roomNamesWhy(page("hr", ["A5+1"])) ?? ""));
  check("lengyel szobanév horvát lapon → kapu-lelet", /más nyelvű/.test(roomNamesWhy(page("hr", ["Apartament 4-osobowy Deluxe Standard z 2 pomieszczeniami sypialnianymi"])) ?? ""));
  check("a lap nyelvén álló / közös szavú név nem lelet (Apartman Deluxe, Studio, Soba 2, Villa Rosa)", roomNamesWhy(page("hr", ["Apartman Deluxe", "Studio", "Soba 2", "Villa Rosa", "Apartman s pogledom na more"])) === null && roomNamesWhy(page("hu", ["Superior kétszemélyes szoba", "Family apartman"])) === null);
  const tn = (t: string) => ({ apartman: "Apartman", "stúdió": "Studio" } as Record<string, string>)[t] ?? "Soba";
  check("a render a portál-azonosítót leveszi, a kódot típus + férőhely névre fordítja", localRoomName("A2+1 (ID: 13172)", "hr", tn) === "Apartman 2+1" && localRoomName("Apartman 1 #44521", "hr", tn) === "Apartman 1");
  check("a render a más nyelvű nevet a lap nyelvén álló típusnévre cseréli, és a kapu utána nem talál hibát", localRoomName("Apartament 4-osobowy Deluxe Family z 2 pomieszczeniami sypialnianymi", "hr", tn) === "Apartman" && localRoomName("Doppelzimmer mit Balkon", "hu", tn) === "Kétszemélyes szoba" && roomNameFault(localRoomName("A2+1 (ID: 13172)", "hr", tn), "hr") === null);
  check("e-mail van, a lapon nincs mailto → kapu-lelet; van mailto → nem", /mailto/.test(contactMailtoWhy(page("hu", []), "recepcio@x.hu") ?? "") && contactMailtoWhy(page("hu", [], "a@x.hu"), "a@x.hu") === null && contactMailtoWhy(page("hu", []), null) === null);
  check("a lap mailto-ja link-maradékos (%20n, záró pont) → kapu-lelet", /hibás/.test(contactMailtoWhy(page("hu", [], "czanekne@freemail.hu%20n"), "czanekne@freemail.hu") ?? "") && /hibás/.test(contactMailtoWhy(page("hu", [], "csanadaradtorontal@gmail.com."), "csanadaradtorontal@gmail.com") ?? ""));
  check("a lap mailto-ja más cím, mint a levélé → kapu-lelet; kis-nagybetű nem számít", /nem az/.test(contactMailtoWhy(page("hu", [], "regi@x.hu"), "uj@x.hu") ?? "") && contactMailtoWhy(page("hu", [], "Info@X.hu"), "info@x.hu") === null);
  check("a levél címe is tisztítva hasonlít (gmail.com. → gmail.com)", contactMailtoWhy(page("hu", [], "a@gmail.com"), "a@gmail.com.") === null);
  const cs = read("../src/generator/chainSupply.ts");
  const gate = read("../src/outreach/mockRenderGate.ts");
  check("az oldal-szöveg a gyorsítótár előtt fut (tárolt pass és queued sor is), a lánc szabályonként egyszer újrarenderel, a kapcsolat a levél címét kapja",
    /pageTextFindings\(a\.lead_id/.test(gate) && /pageTextRule !== PAGE_TEXT_RULE/.test(cs) && /sd\.contact = \{ \.\.\.\(sd\.contact \?\? \{\}\), email: clean \}/.test(cs));
  const ad = read("../src/outreach/autoDispatch.ts");
  check("a kiküldés pillanatában a lap mailto-ja a levél tisztított címe, különben kapu-tartás és újrarenderelés", /contactMailtoWhy\(html, rcpt\.contactEmail\)/.test(ad) && /await preCacheFail\(planId\)/.test(ad) && /cleanEmailAddress\(rcpt\.contactEmail\)/.test(ad));
  check("a választ nem adó oldal-szöveg lelet tartva (nem képcsere, nem sablon)", retryPlanFor(fail(f("text")), fresh).step === "hold");
  // the bookable sample unit (ADR-0553, coordinator 12-05: Tina — a queued, owner-approved plan with a bookable bathroom,
  // its pass from gate v22): checked with the page text before the cache, so a stored pass and a queued row meet it
  check("foglalható minta-helyiség az oldal-szöveg szabályok között (tárolt pass, queued sor), a szabály-bélyeg emelve, a lánc ezeket veszi előre",
    /const sample = sampleUnitBookingWhy\(html\);\s*if \(sample\) out\.push\(\{ code: "text"/.test(gate) && /PAGE_TEXT_RULE = [2-9];/.test(gate)
      && /Number\(b\.text\) - Number\(a\.text\)/.test(cs));
  // ADR-0549 ④ (prod 12-05: 7 owner-Mehet rows held „az újrapróba hibára futott: a tulaj jóváhagyta…”): the text step
  // re-renders an APPROVED plan too — a „text” fail never goes out — so the refresh's owner backstop must let it through
  const mr = read("../src/generator/mockRefresh.ts");
  check("az oldal-szöveg lépés a jóváhagyott tervet is újrarendereli (sendBlockingFix), a hátvéd ezt átengedi, más úton marad",
    /sendBlockingFix: true \}\);\s*await db\.updateTable\("outreach_dispatch"\)\.set\(\{ status: "held", note: QA_WAIT_NOTE \}\)/.test(cs)
      && /if \(!opts\.sendBlockingFix && (?:!opts\.sentPlan && )?\(await ownerKeepsLive\(inputs, row\.path\)\)\) throw/.test(mr)
      && (cs.match(/sendBlockingFix/g) ?? []).length === 1);
  // ADR-0575 (coordinator 12-06): the programs rule re-renders the waiting plans by itself — the owner's page included, first
  // (PAGE_FIRST_ORDER's tier) — never by a hand-run refresh: both renders stamp it, the refresh and the pair's second plan take
  // every plan below it, and the owner's live Mehet stands
  const pg2 = read("../src/outreach/mockPhotoGate.ts");
  const gen2 = read("../src/generator/generateEngine.ts");
  check("programajánló-szabály a láncban: mindkét render bélyegez, a frissítés (a lapon állókat is, elöl) és a pár 2. terve az ez alattiakat veszi, a tulaj Mehet-je marad",
    /MOCK_PROGRAMS_RULE_STAMP = "[^"]+";/.test(pg2) && /programsRuleAt'[\s\S]{0,80}MOCK_PROGRAMS_RULE_STAMP\}\s*and not \$\{MOCK_OWNER_KEPT_SQL\}/.test(pg2)
      && /programsRuleAt: MOCK_PROGRAMS_RULE_STAMP/.test(gen2) && /programsRuleAt: MOCK_PROGRAMS_RULE_STAMP/.test(mr)
      && /or \$\{MOCK_PROGRAMS_STALE_SQL\}\s/.test(mr) && /or \$\{MOCK_PROGRAMS_STALE_SQL\}[^`]*\)`\.as\("due"\)/.test(read("../src/outreach/secondPlan.ts"))
      && /withLeadPrograms\(siteData\)/.test(gen2) && /withLeadPrograms\(siteData\)/.test(mr));
  // Owner 12-11 (sectionOrder.ts): the section-order rule re-renders the waiting plans the same way — booking after the
  // rooms, map and contact last — the owner's page included, never by hand; the owner's live Mehet stands
  check("szekció-sorrend szabály a láncban: mindkét render bélyegez, a frissítés (a lapon állókat is) és a pár 2. terve az ez alattiakat veszi, a tulaj Mehet-je marad",
    /MOCK_ORDER_RULE_STAMP = "[^"]+";/.test(pg2) && /orderRuleAt'[\s\S]{0,80}MOCK_ORDER_RULE_STAMP\}\s*and not \$\{MOCK_OWNER_KEPT_SQL\}/.test(pg2)
      && /orderRuleAt: MOCK_ORDER_RULE_STAMP/.test(gen2) && /orderRuleAt: MOCK_ORDER_RULE_STAMP/.test(mr)
      && /or \$\{MOCK_ORDER_STALE_SQL\}\s/.test(mr) && /or \$\{MOCK_ORDER_STALE_SQL\}[^`]*\)`\.as\("due"\)/.test(read("../src/outreach/secondPlan.ts"))
      && /bookingFirstOrder\(jumped, bookableUnits\(data\)\.length <= 1\)/.test(read("../src/engine/render.ts")));
  // Coordinator 12-15 (GR Raisakis / Stavros): a row the reviewer held is re-rendered once per review stamp by today's engine
  // (the refresh takes it besides the chain rows), both renders stamp it, the pair's second plan comes along, the Mehet stands
  check("átnéző-tartás nem örök: a friss tartást a frissítés bélyegenként egyszer újrarendereli (a félkészekkel egy sorban, a fék alatt is), mindkét render bélyegez, a pár 2. terve jön, a tulaj Mehet-je marad",
    /MOCK_REVIEW_RULE_STAMP = "[^"]+";/.test(pg2) && /reviewRuleAt'[\s\S]{0,80}MOCK_REVIEW_RULE_STAMP\}[\s\S]{0,400}and not \$\{MOCK_OWNER_KEPT_SQL\}/.test(pg2)
      && /reviewRuleAt: MOCK_REVIEW_RULE_STAMP/.test(gen2) && /reviewRuleAt: MOCK_REVIEW_RULE_STAMP/.test(mr)
      && /eb\.or\(\[CHAIN_ROWS\(eb\), MOCK_REVIEW_HOLD_STALE_SQL(?:, REVIEW_HOLD_REPICK_SQL)?(?:, EXHAUSTED_OLD_GENERATOR_SQL)?\]\)/.test(mr) && /or \$\{MOCK_REVIEW_HOLD_STALE_SQL\}\s/.test(mr)
      && /or \$\{MOCK_REVIEW_HOLD_STALE_SQL\}[^`]*\)`\.as\("due"\)/.test(read("../src/outreach/secondPlan.ts"))
      // 12-15: ranked with the half-done and taken under the refresh brake too (an offer at the page's door)
      && /or \$\{ROOMS_HELD_SQL\} or \$\{MOCK_REVIEW_HOLD_STALE_SQL\}\)`\)\)/.test(mr)
      && /else greatest\(\$\{OFFER_PROGRESS_SQL\}, case when \$\{MOCK_REVIEW_HOLD_STALE_SQL\} then 1 else 0 end\) end/.test(mr));
  // Coordinator 12-15: the render gate judges a newly opened market's rows first (the gallery / contact queues' rule)
  check("render-kapu: az új piac (< GATE_NEW_MARKET_N lapra jutott / küldött ajánlat) sorai elöl, a friss nyitóképesek előtt is",
    /export const GATE_NEW_MARKET_N = 30;/.test(mr) && /NEW_MARKET_FIRST_SQL = sql<boolean>`\(coalesce\(\$\{LEAD_COUNTRY_SQL\}, ''\) <> '' and \$\{LEAD_COUNTRY_SQL\} not in \(/.test(mr)
      && /having count\(distinct dm\.lead_id\) >= \$\{GATE_NEW_MARKET_N\}/.test(mr)
      && /const rows = \[\.\.\.todo\.filter\(\(r\) => r\.newMarket && r\.fresh\), \.\.\.todo\.filter\(\(r\) => r\.newMarket && !r\.fresh\)/.test(mr));
  // Owner 12-10 (Zója, engine/render.ts): a Google rating stored without its link renders the Maps place card link; the
  // plans that carry such a rating are re-rendered the same way, never by hand; the owner's live Mehet stands
  check("értékelés-link szabály a láncban: mindkét render bélyegez, a frissítés és a pár 2. terve a link nélküli értékeléses terveket veszi, a tulaj Mehet-je marad",
    /MOCK_RATING_LINK_RULE_STAMP = "[^"]+";/.test(pg2) && /ratingLinkRuleAt'[\s\S]{0,80}MOCK_RATING_LINK_RULE_STAMP\}[\s\S]{0,400}and not \$\{MOCK_OWNER_KEPT_SQL\}/.test(pg2)
      && /ratingLinkRuleAt: MOCK_RATING_LINK_RULE_STAMP/.test(gen2) && /ratingLinkRuleAt: MOCK_RATING_LINK_RULE_STAMP/.test(mr)
      && /or \$\{MOCK_RATING_LINK_STALE_SQL\}\s/.test(mr) && /or \$\{MOCK_RATING_LINK_STALE_SQL\}[^`]*\)`\.as\("due"\)/.test(read("../src/outreach/secondPlan.ts"))
      && /scoutReviewsUrl\(\{ name: data\.name/.test(read("../src/engine/render.ts")));
  // Owner 12-12 (design-refs/console/booking-ertekeles, variant C): the Booking score next to the Google number — a plan
  // whose lead got a Booking reading since it was rendered is re-rendered the same way, never by hand; both renders read
  // the lead's CURRENT reading through the one gate (bookingRatingForSite); the owner's live Mehet stands
  check("Booking- és Airbnb-pontszám szabály a láncban: mindkét render bélyegez és a lead mostani olvasását veszi, a frissítés és a pár 2. terve az azóta olvasott terveket veszi, a tulaj Mehet-je marad",
    /MOCK_BOOKING_RATING_STALE_SQL = sql<boolean>`[\s\S]{0,120}raw->'bookingRating'->>'at'[\s\S]{0,120}bookingRatingAt'[\s\S]{0,300}raw->'airbnbRating'->>'at'[\s\S]{0,120}airbnbRatingAt'[\s\S]{0,300}and not \$\{MOCK_OWNER_KEPT_SQL\}/.test(pg2)
      && /airbnbRatingAt: new Date\(\)\.toISOString\(\)/.test(gen2) && /airbnbRatingAt: new Date\(\)\.toISOString\(\)/.test(mr)
      && /airbnbRatingForSite\(/.test(gen2) && /airbnbRatingForSite\(/.test(mr)
      && /bookingRatingAt: new Date\(\)\.toISOString\(\)/.test(gen2) && /bookingRatingAt: new Date\(\)\.toISOString\(\)/.test(mr)
      && /bookingRatingForSite\(/.test(gen2) && /bookingRatingForSite\(/.test(mr)
      && /or \$\{MOCK_BOOKING_RATING_STALE_SQL\}\)`\)/.test(mr) && /or \$\{MOCK_BOOKING_RATING_STALE_SQL\}\)`\.as\("due"\)/.test(read("../src/outreach/secondPlan.ts")));
}

// Production coordinator 12-13 („gépi kapura vár” 149 → 179): a waiting row the send gate surely holds is left out of the gate,
// so its note must say so (and come back when the hold goes); the refresh never takes a plan refreshMock refuses (the owner's Mehet)
{
  const sh = read("../src/pipeline/sendHolds.ts");
  const mr = read("../src/generator/mockRefresh.ts");
  check("küldés-tartás a láncban: a kapura váró sor a tartás okával félreáll, a tartás megszűntével vissza a kapura (minden karbantartó körben)",
    /export async function syncChainSendHolds\(/.test(sh) && /if \(why\) want = sendHoldChainNote\(why\);\s+else if \(parked\) want = QA_WAIT_NOTE;/.test(sh)
      && /chainSendHolds\(rows\.map/.test(sh) && /syncChainSendHolds\(\)/.test(read("./outreach-dispatch.mts")));
  check("mock-frissítés: a tulaj élő Mehet-es (újra nem renderelhető) terve nem foglal helyet a kör elején",
    /if \(await ownerKeepsLive\(r\.inputs, r\.path\)\) continue;/.test(mr));
}

{
  // coordinator 2026-12-22: an exhausted row on an old generator was taken by no step (154 rows on prod) — the refresh takes it
  const mr = readFileSync(new URL("../src/generator/mockRefresh.ts", import.meta.url), "utf8");
  const body = mr.slice(mr.indexOf("export async function refreshStaleQueue"), mr.indexOf("export const HALF_DONE_SQL"));
  check("⛔ kimerült + régi generátor: a frissítés felveszi (EXHAUSTED_OLD_GENERATOR_SQL), újrarenderel, és a sor a render-kapura vár (QA_WAIT_NOTE)",
    /EXHAUSTED_OLD_GENERATOR_SQL = sql<boolean>`\(d\.status = 'held' and d\.note like \$\{`\$\{GATE_EXHAUSTED_PREFIX\}%`\} and not \$\{MOCK_CURRENT_GENERATOR_SQL\}\)`/.test(mr)
      && /eb\.or\(\[CHAIN_ROWS\(eb\), MOCK_REVIEW_HOLD_STALE_SQL, REVIEW_HOLD_REPICK_SQL, EXHAUSTED_OLD_GENERATOR_SQL\]\)/.test(body)
      && /await refreshMock\(r, \{ backupDir \}\);\s*\/\/[^\n]*\n\s*await db\.updateTable\("outreach_dispatch"\)\.set\(\{ status: "held", note: QA_WAIT_NOTE \}\)/.test(body));
}

{
  // Production 12-27: the 12-26 full disk held 391 rows as exhausted through the retry's catch — a house error is no verdict
  const { HOUSE_ERROR_RE, HOUSE_ERROR_PATTERN, HOUSE_ERROR_RELEASE_NOTE } = await import("../src/generator/chainSupply.js");
  const cs = readFileSync(new URL("../src/generator/chainSupply.ts", import.meta.url), "utf8");
  const house = ['could not extend file "base/130387/131665": No space left on device', "FATAL: the database system is in recovery mode", "Connection terminated unexpectedly", "connect ECONNREFUSED 127.0.0.1:5432"];
  const plan = ["nincs több sablon", "a tulaj jóváhagyta — nem tervezzük újra", "TypeError: cannot read properties of undefined"];
  check("⛔ szerverhiba (teli lemez, induló/leálló adatbázis, megszakadt kapcsolat) nem ítélet a tervről: a felismerő elkapja, a terv saját hibáját nem",
    house.every((m) => HOUSE_ERROR_RE.test(m)) && !plan.some((m) => HOUSE_ERROR_RE.test(m)) && !/[\\[\]{}+*?^$.]/.test(HOUSE_ERROR_PATTERN.replace(/\(|\)|\|/g, "")));
  check("⛔ az újrapróba szerverhibánál nem tart: a catch továbblép, a sor marad, ahol volt",
    /if \(HOUSE_ERROR_RE\.test\(\(e as Error\)\.message\)\) return;\s*await hold\(w\.dispatchId, `\$\{RETRY_ERROR_HEAD\}/.test(cs));
  check("⛔ a szerverhiba miatt kimerültnek tartott sor minden futáskor visszamegy a létra várakozó állapotába (gépi kapu, WAITING_SQL)",
    HOUSE_ERROR_RELEASE_NOTE.startsWith("gépi kapu megfogta:")
      && /export async function retryFailedQueue[\s\S]{0,300}await releaseHouseErrorHolds\(\)/.test(cs)
      && /\.where\("note", "like", `\$\{GATE_EXHAUSTED_PREFIX\} \$\{RETRY_ERROR_HEAD\}%`\)\s*\.where\(sql<boolean>`note ~\* \$\{HOUSE_ERROR_PATTERN\}`\)/.test(cs));
}

{
  // Production 12-28: 105 Parallax rows held on „Vendégek véleménye” ↔ „VendégTeljes vélemény a Google-on” — a quote card's signature
  const gate = readFileSync(new URL("../src/outreach/mockRenderGate.ts", import.meta.url), "utf8");
  check("⛔ a vendég-idézet kártyája (aláírás + forrás-link) kártya: kimarad az ismétlés-szabályból, mint a szoba / egység / program, kapu-verzió 32+",
    /mod: el\.closest\("\[data-cit-quote\]"\) \? "quotes" : modOf\(el\)/.test(gate)
      && /const card = \(mod: string\): boolean => \/\^\(\?:rooms\|poi\|units\|quotes\)\$\/\.test\(mod\);/.test(gate)
      && Number(/RENDER_GATE_VERSION = (\d+);/.exec(gate)?.[1]) >= 32);
  check("⛔ húzható kártyasorban (idézet-körhinta) a képernyőn túli kártya nem „kilógó szöveg”: ott csak a saját dobozából kilógó számít",
    /if \(\(ox === "auto" \|\| ox === "scroll"\) && p\.scrollWidth > p\.clientWidth \+ 1\) \{ scroller = p; break; \}/.test(gate)
      && /if \(scroller\) \{ if \(el\.scrollWidth > r\.width \+ 1\)/.test(gate));
}

{
  // Production 12-28: „a létra 15 sor/10 perc” — sequential re-renders at a fixed cap on a box 30 % idle
  const cs = read("../src/generator/chainSupply.ts");
  const tick = read("chain-supply.mts");
  check("⑤ a létra áteresztése: hűvös gépen RETRY_LIMIT_FAST sor, RETRY_PARALLEL szálon; egy sor két terve egy szálon, egymás után",
    /export const RETRY_LIMIT_FAST = (\d+);/.test(cs) && Number(/export const RETRY_LIMIT_FAST = (\d+);/.exec(cs)![1]) > 20
      && /export const RETRY_PARALLEL = ([2-9]);/.test(cs)
      && /const groupOf = new Map<string, typeof work>\(\);/.test(cs) && /const g = groups\[next\+\+\]!;\s*for \(const w of g\)/.test(cs));
  check("⑤ terhelés-őr: forró gépen (CPU, terhelés/mag, memória) a régi egyszálas lépés; ha futás közben felforrósodik, csak az első szál indít új sort",
    /const cool = retryBusy < RETRY_CPU_MAX && loadavg\(\)\[0\]! < RETRY_LOAD_PER_CORE \* cpus\(\)\.length && memoryHasRoom\(\);/.test(tick)
      && /cool \? RETRY_LIMIT_FAST : 20,\s*cool \? RETRY_PARALLEL : 1,/.test(tick)
      && /if \(k > 0 && !keepGoing\(\)\) return;/.test(cs));
}

console.log(failed ? `\n✗ chain-supply-check: ${failed} hiba` : "\n✓ chain-supply-check: minden szabály zöld");
process.exit(failed ? 1 : 0);
