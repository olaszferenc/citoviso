// Knowledge-base doctrine gate (ADR-0045, 03-INVARIANTS §J).
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t (gate-scope-check méri)
//
// Default (lint) mode — wired into pre-commit NOW: structural validity of every
// kb/entries/<slug>/entry.hu.md (frontmatter fields, anchor grammar + global
// uniqueness, non-placeholder body, resolvable in-repo image refs, no external
// image URLs — §J.26).
//
// --coverage mode — goes into pre-commit together with the UI-anchor slice
// (ADR-0045 slice ②); until the views carry data-kb-anchor attributes it is red
// BY DESIGN: bijection between data-kb-anchor attributes in the admin views and
// KB entry anchors, plus the five admin tabs are mandatory coverage.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { KB_CATEGORIES, kbCategory } from "../src/kb/kbCategories.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENTRIES_DIR = join(ROOT, "kb", "entries");
// ADR-0045/e: view sources are grouped by audience — an entry's label-drift and
// coverage checks run against ITS OWN surface only. A single merged corpus would
// go false-green when a tenant label happens to appear in console source (or vice
// versa) — the guard must measure what matters.
const VIEW_GROUPS = {
  tenant: [
    "src/server/adminViews.ts",
    "src/server/moduleConfigViews.ts",
    // The portal-calendar tutorial in the booking card (approved plan 2026-11-04).
    "src/server/portalGuide.ts",
    // Approved plan 2026-09-06: the Foglalások tab is its own view file — a new
    // surface file MUST enter this list (feedback_guard_scope_is_the_doctrine).
    "src/server/bookingViews.ts",
    // ADR-0380: the guided booking setup page — its own view file (its words, incl. the
    // client script's `L` strings, are T() calls here).
    "src/server/bookingSetupViews.ts",
    // ADR-0429: the setup walk, the module tiles and the overview strip — own view files
    // (the questions live in setupSteps.ts, the topic titles/status lines in moduleSetup.ts).
    "src/server/setupWizardViews.ts",
    "src/server/setupSteps.ts",
    "src/tenant/moduleSetup.ts",
    // Booking-offer (2026-09-23): the owner's offer page is its own view file, reached
    // from the Foglalások tab and the owner's mail — its labels are quoted by the KB.
    "src/server/offerViews.ts",
    // ADR-0241: the Elérhetőség tab + the Térkép screen's place card — own view file.
    "src/server/contactViews.ts",
    // tervvaltas E: the Kinézet tab (plan switcher) — own view file.
    "src/server/planSwitchViews.ts",
    // Module-settings field labels ("Hová küldjük a foglalási kéréseket?" …) are
    // DEFINED here and rendered verbatim on the tenant admin — corpus member.
    "src/moduleConfig.ts",
    // ADR-0089: the module preview is a tenant-facing surface of its own — its
    // "MINTA…" marker is a label the KB entry quotes, so it belongs in the corpus.
    "src/server/modulePreview.ts",
    // Elek FK-001 E1: the INVOICE ITEM names („Többnyelvű honlap — egyszeri
    // generálási díj”) are defined here and rendered verbatim on the Dokumentumok
    // row, so the handbook quotes them. A copy-bearing file MUST be in the corpus,
    // or the KB could quote a label the list stopped showing.
    "src/billing/invoiceItem.ts",
    // Elek FK-001 E2: the „Miről szól" chip labels („Foglalások", „Számlázás", „A
    // honlapom", „Fiók") are DEFINED here and rendered verbatim on the Üzenetek
    // filter bar, so the handbook quotes them. A copy-bearing file MUST be in the
    // corpus, or the KB could walk the owner to a chip the tab stopped showing.
    "src/tenant/messageTopics.ts",
    // The accommodation time-zone picker (ADR-0290): ONE renderer shared by the Fiók tab
    // and the console lead page — its labels („Időzóna mentése", „Vissza az ország
    // alapértékére" …) live HERE, so it is a corpus member of BOTH audiences.
    "src/tenant/zonePicker.ts",
  ],
  operator: [
    "src/console/views.ts",
    // Owner 2026-11-13 (plan design-refs/console/csatorna-megnyitas/): the dashboard's
    // „Megnyitás csatornánként” card is its own view file — the dashboard entry quotes it.
    "src/console/openChannelsViews.ts",
    // ADR-0290: the shared time-zone picker (see the tenant list).
    "src/tenant/zonePicker.ts",
    "src/console/nav.ts",
    // Lead-list column labels and column MEANINGS live here (one registry shared by
    // the view, the data layer and the label guard). A new copy-bearing file MUST
    // enter this list, or the handbook could quote a header the console stopped
    // rendering (feedback_guard_scope_is_the_doctrine).
    "src/console/leadFilters.ts",
    // Poe curator surface (Forrás-csomag tab + curated-copy form): its labels live HERE,
    // the lead page only mounts it — the handbook quotes them.
    "src/console/curatorViews.ts",
    "src/console/partnerViews.ts",
    // Partner sheet A — Fülek (2026-11-03): header, Figyelendő, editor, Előfizetés, Domain.
    "src/console/partnerProfileViews.ts",
    "src/console/partnerMessageViews.ts",
    // The document-type catalog: the "Vevői számla"/"Szállítói számla" labels the
    // views render live HERE (single source shared with the register route).
    "src/console/partnerData.ts",
    // Test-log journal (Elek-rend) — its own view file, so its own corpus slot
    // (feedback_guard_scope_is_the_doctrine: a new surface file MUST enter the list).
    "src/console/testLogViews.ts",
    // Riport-modul (ADR-0322): a Tölcsér és a Viselkedés lap feliratai — saját nézet-fájl,
    // saját korpusz-hely (feedback_guard_scope_is_the_doctrine).
    "src/console/reportViews.ts",
    // ADR-0407: the Riport „Próba” tab is its own view file — its labels are quoted by the KB.
    "src/console/trialReportViews.ts",
    // ADR-0510: the conversion tree's words (its section left the Tölcsér page, owner 2026-12-01).
    "src/console/conversionTree.ts",
    // ADR-0439: CRM „Viselkedés-üzenetek” page (frozen plan: design-refs/console/viselkedes-uzenet/) — own view file.
    "src/console/behaviorMessagePage.ts",
    // Riport „Előfizetők” tab (frozen plan: design-refs/console/elofizetok-riport/) — own view file.
    "src/console/revenueReportViews.ts",
    // Domainek page (approved hybrid, design-refs/console/domain-nyilvantartas/) — own view file.
    "src/console/domainRegistryViews.ts",
    // Riport „Tenantok” tab + the partner sheet's Aktivitás block (frozen plans 1A/2A).
    "src/console/tenantActivityViews.ts",
    "src/console/experimentViews.ts",
    // ADR-0360: the redesigned Árazás page — its new panels (Csomagok, Modulok, Saját domain,
    // the overview, the save bar) are rendered HERE; views.ts only assembles them.
    "src/console/pricingPage.ts",
    // ADR-0323: the mock copy hand edit (A form on the card + the B preview editor bar) —
    // its labels („Eredeti visszaállítása”, „Szöveg szerkesztése” …) live HERE.
    "src/console/copyEditViews.ts",
    // A kép-proxy OPERÁTORNAK SZÓLÓ mondatokat ír ki („nincs kép”, „Ez a kép már nincs
    // meg a forrásnál…”), amiket a kézikönyv idéz — tehát korpusz-tag. Egy új felület-
    // fájl, ami feliratot renderel, KÖTELEZŐEN belép a listába.
    "src/console/photoProxy.ts",
    // ADR-0430: the owner's approval page (/jovahagyas, two tabs: „Jóváhagyásra vár”,
    // „Messengeren nem nézte meg”) and its text panel render their labels HERE.
    "src/console/approvalQueue.ts",
    // ADR-0537: the „Hibás” mark (button, panel, „Javítás alatt” list) on the approval page — its own view file.
    "src/console/fixMarkViews.ts",
    "src/console/approvalCopy.ts",
    // A KÖVETETT ELŐNÉZET keretezése és jogi lábazata („Ez egy honlap-terv az Ön
    // szállásáról.”, „Miért kaptam?”, „Leiratkozás”). Nem az operátor KÉPERNYŐJE, de az
    // operátor kézikönyve idézi — mert a kiküldés előtt tudnia kell, mit fog látni a
    // lead, és mert egy ilyen felirat átírása némán elavulttá tenné a súgót
    // (feedback_label_change_breaks_its_quoters). A címke-drift őr csak akkor tudja
    // megvédeni, ha a fájl a korpuszban van.
    "src/console/prospectNotice.ts",
    // ORSZÁG-RÉTEG 3/7 (ADR-0458): the unsubscribe page's wording („Leiratkozom”…) moved into
    // the legal pack — its source lives HERE, prospectNotice.ts only prints it.
    "src/legal.ts",
    // ORSZÁG-RÉTEG 3/8 (ADR-0460): the „Országok” lap (frozen plan design-refs/console/orszagok/) —
    // its labels live in its own view file, the readiness item titles in the readiness module.
    "src/console/countryViews.ts",
    // „Országok / Árazás” (orszagok-arazas 1. fázis): the merged lap's table, tabs and Kiküldés tab.
    "src/console/countryHub.ts",
    // 0185 (ADR-0576): the Kiküldés tab's letter-row names and its summary labels (letterName, dispatchChanges).
    "src/countryDispatch.ts",
    // „Országok / Árazás” 5. fázis: the price save dialog (summary + start date).
    "src/console/priceChangeViews.ts",
    "src/countryReadiness.ts",
    // ADR-0336: the scout worksheet (/scout) — its labels („Felvétel”, „Csempe lezárása” …)
    // live in its own view file, so the handbook quotes THEM.
    "src/console/scoutViews.ts",
    // ADR-0342/0344/0345: the free-trial WATCH alert subjects („a lejárt próba nem szünetelt
    // …”) and its „Mi a baj” / „Teendő” lines are operator copy the console-free-trial entry
    // quotes — an alert reworded must turn this gate red until the handbook follows.
    "src/trial/watch.ts",
  ],
} as const;
type Audience = keyof typeof VIEW_GROUPS;
const REQUIRED_ANCHORS: Record<Audience, readonly string[]> = {
  tenant: ["admin.overview", "admin.texts", "admin.photos", "admin.modules", "admin.account"],
  operator: [
    "console.dashboard",
    "console.leads",
    "console.lead",
    "console.scrape",
    "console.duplicates",
    "console.report",
    "console.report_mock",
    "console.report_trial",
    "console.pricing",
    "console.settings",
    "console.outreach_draft",
    "console.test_log",
    "console.scout",
    "console.countries",
  ],
};
const REQUIRED_FIELDS = ["id", "title", "audience", "category", "anchors", "updated"];
const AUDIENCES = new Set(["tenant", "operator"]);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ANCHOR_RE = /^[a-z]+(?:\.[a-z0-9_]+)+$/;
// A body below this is a stub, not a guide — a placeholder entry would turn the
// coverage gate green while leaving the owner without help (§J.24).
const MIN_BODY_CHARS = 400;

const coverage = process.argv.includes("--coverage");
// ADR-0594 (owner 2026-12-06: „NEM ÉRDEKEL BAZDMEG A SÚGÓ!!!!! … hetente egyszer Súgó
// reconciliation”): the guide never stops a commit, a land or a deploy. --advisory = the findings
// are printed, the exit code stays 0; only the weekly run (ops/sugo/heti.sh) acts on them.
const advisory = process.argv.includes("--advisory");
let failures = 0;
function bad(msg: string): void {
  console.error(`  🔴 ${msg}`);
  failures++;
}

function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } | null {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: m[2] };
}

// §J.24 label-drift corpus: a claim written as **„Label”** in an entry asserts that
// the UI shows that exact label — checked against the raw view sources, so renaming
// a button turns this gate red until the guide follows in the same commit. Plain
// „quotes” without bold are free prose (examples, labels living outside the views).
const readGroup = (files: readonly string[]): string =>
  files
    .map((rel) => {
      const p = join(ROOT, rel);
      return existsSync(p) ? readFileSync(p, "utf8") : "";
    })
    .join("\n");
// Labels wrap across lines both in entries and in concatenated view strings —
// compare whitespace-normalized on both sides.
const normWs = (s: string): string => s.replace(/\s+/g, " ");
const viewSources: Record<Audience, string> = {
  tenant: readGroup(VIEW_GROUPS.tenant),
  operator: readGroup(VIEW_GROUPS.operator),
};
const corpora: Record<Audience, string> = {
  tenant: normWs(viewSources.tenant),
  operator: normWs(viewSources.operator),
};

const anchorOwner = new Map<string, string>();
// Which surface an anchor belongs to — coverage matches anchors against the view
// group of the OWNING entry's audience (ADR-0045/e).
const anchorAudience = new Map<string, Audience>();
const slugs = existsSync(ENTRIES_DIR)
  ? readdirSync(ENTRIES_DIR).filter((d) => statSync(join(ENTRIES_DIR, d)).isDirectory())
  : [];
if (!slugs.length) bad("kb/entries/ üres vagy hiányzik — legalább egy entry kell (§J.24)");

for (const slug of slugs) {
  const dir = join(ENTRIES_DIR, slug);
  if (!SLUG_RE.test(slug)) {
    bad(`${slug}: a slug nem angol kebab-case ([a-z0-9-], struktúra-rendelet)`);
    continue;
  }
  const srcPath = join(dir, "entry.hu.md");
  if (!existsSync(srcPath)) {
    bad(`${slug}: hiányzik az entry.hu.md (a magyar forrás az igazság)`);
    continue;
  }
  const parsed = parseFrontmatter(readFileSync(srcPath, "utf8"));
  if (!parsed) {
    bad(`${slug}: nincs frontmatter (--- blokk) az entry.hu.md elején`);
    continue;
  }
  const { meta, body } = parsed;
  for (const field of REQUIRED_FIELDS) if (!meta[field]) bad(`${slug}: hiányzó frontmatter-mező: ${field}`);
  if (meta.id && meta.id !== slug) bad(`${slug}: id ("${meta.id}") ≠ mappa-név`);
  if (meta.audience && !AUDIENCES.has(meta.audience)) bad(`${slug}: audience "${meta.audience}" (tenant|operator)`);
  // A kategória ADAT, és a súgó ebből csoportosít. Egy elgépelt vagy hiányzó érték
  // némán egy „egyéb" kupacot szülne — ezért ismeretlen értékre is bukunk, és azt is
  // nézzük, hogy a kategória UGYANANNAK az olvasó-körnek szól-e, mint a cikk.
  if (meta.category) {
    const cat = kbCategory(meta.category);
    if (!cat) {
      bad(`${slug}: ismeretlen category "${meta.category}" — a választható értékek: ` +
          KB_CATEGORIES.map((c) => c.id).join(", "));
    } else if (meta.audience && cat.audience !== meta.audience) {
      bad(`${slug}: a category "${meta.category}" a(z) ${cat.audience} körhöz tartozik, a cikk viszont ${meta.audience}`);
    }
  }
  if (meta.updated && !/^\d{4}-\d{2}-\d{2}$/.test(meta.updated)) bad(`${slug}: updated nem YYYY-MM-DD`);
  const audience: Audience = meta.audience === "operator" ? "operator" : "tenant";
  const anchors = (meta.anchors ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  if (meta.anchors !== undefined && !anchors.length) bad(`${slug}: legalább egy anchor kell`);
  for (const anchor of anchors) {
    if (!ANCHOR_RE.test(anchor)) bad(`${slug}: anchor "${anchor}" nem pont-szeparált angol azonosító`);
    const owner = anchorOwner.get(anchor);
    if (owner) bad(`${slug}: anchor "${anchor}" már a(z) "${owner}" entryé (duplikátum)`);
    else {
      anchorOwner.set(anchor, slug);
      anchorAudience.set(anchor, audience);
    }
  }
  if (body.replace(/\s+/g, " ").trim().length < MIN_BODY_CHARS)
    bad(`${slug}: a törzs ${body.trim().length} karakter — placeholder-gyanús (< ${MIN_BODY_CHARS})`);
  for (const m of body.matchAll(/\*\*„([^”]+)”\*\*/g)) {
    const label = normWs(m[1]!);
    if (!corpora[audience].includes(label))
      bad(`${slug}: a **„${label}”** felirat nincs a(z) ${audience} felületen (label-drift, §J.24)`);
  }
  for (const img of body.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
    const ref = img[1].split(/\s/)[0];
    if (/^https?:/i.test(ref)) {
      bad(`${slug}: külső képhivatkozás (${ref}) — a screenshot a repóban él (§J.26)`);
      continue;
    }
    if (!existsSync(join(dir, ref))) bad(`${slug}: törött képhivatkozás: ${ref}`);
  }
}

if (coverage) {
  for (const audience of Object.keys(VIEW_GROUPS) as Audience[]) {
    // Anchors appear in the views either as literal attributes or through the
    // helpLink("…") helper (where the attribute itself is a template variable).
    const viewAnchors = new Set<string>();
    for (const m of viewSources[audience].matchAll(/data-kb-anchor="([^"]+)"/g))
      if (!m[1]!.includes("${")) viewAnchors.add(m[1]!);
    // The helper may take FURTHER arguments (ADR-0067 added the reader's language),
    // so match the ANCHOR and let anything else follow. An over-tight regex here
    // reports "this help is unreachable" for help that is demonstrably on screen —
    // a guard that fails on a call-signature change is measuring the wrong thing.
    for (const m of viewSources[audience].matchAll(/helpLink\("([^"]+)"\s*[,)]/g))
      viewAnchors.add(m[1]!);
    // ⛔ A HORGONY LÁTHATATLAN. Ez a kapu évekig zölden állt a Pénzügy ÖT képernyőjén
    // (Partnerek · Partner-lap · Új partner · Bizonylatok · Új bizonylat), ahol a
    // `data-kb-anchor` egy néma `<div class="panel">`-en ült — súgó-ikon SEHOL. A
    // lefedettség tehát azt mérte, hogy létezik-e ATTRIBÚTUM, nem azt, hogy az
    // operátor el tud-e jutni a súgóhoz (ADR-0045 B) minden szekcióra ígéri).
    // A szabály: a horgonyt egy KATTINTHATÓ elem viselje — `helpLink()` (ami `<a>`-t
    // ad) vagy kézzel írt `<a … data-kb-anchor=…>` (bookingViews / moduleConfigViews:
    // ott szöveges súgó-link a hordozó). Konténeren (div/section/…) nem elég.
    for (const m of viewSources[audience].matchAll(/<([a-z][a-z0-9]*)\b[^>]*?data-kb-anchor="([^"]+)"/g)) {
      const [, tag, anchor] = m;
      if (tag !== "a" && !anchor!.includes("${"))
        bad(
          `coverage(${audience}): a "${anchor}" horgony egy <${tag}> elemen ül, nem kattintható <a>-n — ` +
            `a lefedettség zöld lenne, de a felhasználónak NINCS súgó-ikonja (§J.24). ` +
            `Használj helpLink("${anchor}")-t a képernyő fejlécében.`,
        );
    }
    for (const req of REQUIRED_ANCHORS[audience])
      if (!viewAnchors.has(req))
        bad(`coverage(${audience}): kötelező horgony nélkül a view-kban: ${req}`);
    for (const anchor of viewAnchors)
      if (!anchorOwner.has(anchor))
        bad(`coverage(${audience}): a view-beli "${anchor}" horgonyhoz nincs KB-entry (§J.24)`);
      else if (anchorAudience.get(anchor) !== audience)
        bad(
          `coverage(${audience}): a "${anchor}" horgony a(z) ${anchorAudience.get(anchor)} audience entryjéé — rossz felületen van kint`,
        );
    for (const [anchor, slug] of anchorOwner)
      if (anchorAudience.get(anchor) === audience && !viewAnchors.has(anchor))
        bad(
          `coverage(${audience}): a(z) "${slug}" entry "${anchor}" horgonya nincs kint a felületen — elérhetetlen súgó`,
        );
  }
}

if (failures) {
  console.error(`\nkb-check: 🔴 ${failures} hiba${coverage ? " (--coverage)" : ""}`);
  if (advisory) {
    console.log(`kb-check: ${failures} súgó-eltérés — nem blokkol, a heti súgó-egyeztetés viszi (ADR-0594)`);
    process.exit(0);
  }
  process.exit(1);
}
console.log(`kb-check: 🟢 ${slugs.length} entry, ${anchorOwner.size} anchor rendben${coverage ? " (+coverage)" : ""}`);
