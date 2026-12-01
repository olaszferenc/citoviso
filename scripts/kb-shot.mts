// KB screenshot generator (ADR-0045, §J.26): REPRODUCIBLE, language-parametric
// captures for the knowledge base — the guide images regenerate from the real views
// whenever the UI changes, instead of rotting as hand-made screenshots.
//
// Shoots every admin tab at phone width (the owner's real device) with representative
// fixture data and writes the capture straight into the owning entry's assets/<lang>/.
// Also drops verification shots of the Súgó tab itself into the CWD (not embedded).
// No server, no login: the views are pure functions (shot-module-config minta).
//
//   npx tsx scripts/kb-shot.mts
//   npx tsx scripts/kb-shot.mts --self-test   # csak az ÉP-ŐR piros próbája, NEM fényképez
//   npx tsx scripts/kb-shot.mts --out <dir>   # a képek a <dir> alá (a fa érintetlen)
//   npx tsx scripts/kb-shot.mts --determinism # KÉT futás ideiglenes könyvtárba → pixel-összevetés
//   npx tsx scripts/kb-shot.mts --check-committed  # újragyárt ideiglenesen, és a COMMITOLT
//                                                  # képekkel veti össze (deploy GATE 1c, ADR-0220)
//   npx tsx scripts/kb-shot.mts --check-committed --full  # ugyanez gyorsítótár NÉLKÜL: minden képet újragyárt
//
// ⏱️ VÁLTOZATLAN BEMENET = NINCS ÚJRAGYÁRTÁS (ADR-0432). A --check-committed csak azt a képet
// gyártja újra és veti össze, amelynek valamelyik bemenete (HTML, betöltött fájl, gyártó-kód,
// böngésző, betűk, a commitolt PNG) eltér egy korábbi ZÖLD összevetésétől — a többi bizonyítottan
// ugyanazt adná (determinizmus, ADR-0220). Részletek: scripts/lib/kb-shot-pass.mts.
//
// ⛔ DETERMINIZMUS (2026-09-23, ADR-0220). A súgó-kép frissessége deploy-KAPU, és egy kapu
// csak akkor mondhat igazat, ha ugyanaz a commit MINDIG ugyanazt a képet adja. Mérve nem
// ezt adta: három futásból a `console-lead/source-panel.png` hol mutatta a tartalomra
// festett ragadó fülsor-mondatot, hol nem (7 623 px), a `console-leads/screen.png` táblázat-
// fejléce hol el volt tolva, hol nem (3 417 px), és az `outreach-draft` felső sávja 1–2 px-et
// mozgott — a capture hol előbb, hol később futott, mint a betűtípus/elrendezés beállt.
// Ezért MINDEN felvétel előtt (a `snap()`-ben, az egyetlen felvételi úton) `settle()` fut:
// animáció/átmenet ki, betűtípusok és képek bevárva, a görgetés explicit, az elem-felvételeken
// a ragadó elemek a természetes helyükön (static), majd két képkocka.
//
// ⛔ ÉP-ŐR (2026-09-15, tudásbázis-őr verdikt). Ez a szkript NÉMÁN ki tudta ürí­teni egy
// súgó-kép tartalmát: a `legend.png` 640×2020 / 305 kB-ról 640×126 / 12 kB-ra esett, vagyis
// a teljes oszlop-magyarázat kiesett a súgóból, miközben a képaláírás továbbra is azt írta,
// hogy „a jelmagyarázat kinyitva". Sem a `kb-check`, sem a `kb-freshness` nem fogta meg:
// EGYIK SEM NÉZI, VAN-E TARTALOM A KÉPEN. Ezért minden felvétel után összevetjük a kép
// magasságát az ELŐZŐ változatéval, és a beomlás PIROS.

import { chromium, type Locator, type Page } from "playwright-core";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { config } from "../src/config.js";
// The help pictures show what a REAL owner sees: the production login address, never this dev
// box's IP (tudasbazis-or, 2026-10-15: the Fiók picture said 100.97.188.105:4800/login while the
// entry said citoviso.com/login). Views read it at render time, so setting it here is enough.
(config as { publicSiteUrl: string }).publicSiteUrl = "https://citoviso.com";
import { CARD_VERIFY_AMOUNT_HUF } from "../src/payment/service.js";
import {
  adminDashboard,
  adminFullscreenPage,
  domainSettlementSection,
  type MultilangAdminData,
} from "../src/server/adminViews.js";
import { multilangCatalogView } from "../src/tenant/multilangCard.js";
import { babelSeed, installPack } from "../src/i18n/packs.js";
import type { DomainAdminData } from "../src/domains/domainAdmin.js";
import type { WalletAdminData } from "../src/tenant/wallet.js";
import { moduleSettingsSection } from "../src/server/moduleConfigViews.js";
import { ownerOfferPage } from "../src/server/offerViews.js";
import { bookingSetupPage } from "../src/server/bookingSetupViews.js";
import { overviewSetupStrip, setupTilesSection, setupWizardPage, type WalkItem } from "../src/server/setupWizardViews.js";
import type { SetupState } from "../src/tenant/bookingSetup.js";
import {
  dashboardPage,
  duplicatesPage,
  helpPage,
  leadPage,
  leadsPage,
  outreachDraftPage,
  pricingPage,
  scrapePage,
  settingsPage,
} from "../src/console/views.js";
import { testLogPage } from "../src/console/testLogViews.js";
import { findScenario } from "../src/elek/fkParse.js";
import type { FunnelCounts, FunnelReport, LeadDetail, LeadListRow } from "../src/console/data.js";
import { reportBehaviourPage, reportFunnelPage, reportMockPage } from "../src/console/reportViews.js";
import { DEFAULT_TARGETS, foldMockReport, foldReport, type ProspectFacts, type Visit } from "../src/console/reportData.js";
import { foldTrialReport, type RawTrial } from "../src/console/trialReport.js";
import { reportTrialPage } from "../src/console/trialReportViews.js";
import { behaviorMessagePage } from "../src/console/behaviorMessagePage.js";
import { foldRevenueReport, type RevenueSub } from "../src/console/revenueReport.js";
import { reportRevenuePage } from "../src/console/revenueReportViews.js";
import { attentionOf, domainStats, lifeSteps, type DomainRecord } from "../src/console/domainRegistry.js";
import { domainsPage, parseDomainsQuery } from "../src/console/domainRegistryViews.js";
import type { TenantActivity } from "../src/console/tenantActivityData.js";
import { reportTenantsPage } from "../src/console/tenantActivityViews.js";
import { reportExperimentsPage } from "../src/console/experimentViews.js";
import { verdictOf, type VariantRow } from "../src/console/experimentReport.js";
import { TEMPLATES as RP_TEMPLATES } from "../src/engine/templates.js";
import { inferExitReason, signalsFromEvents } from "../src/analytics/exitReason.js";
import { buildLeadListResult, defaultLeadQuery } from "../src/console/data.js";
import type { PricingSnapshot } from "../src/pricing.js";
import { effectiveModuleConfig } from "../src/moduleConfig.js";
import { loadKbEntries, renderKbBody } from "../src/kb/kb.js";
import { getTenantModules } from "../src/tenant/modules.js";
import { MODULE_CATALOG } from "../src/modules.js";
import { seedAssignment } from "../src/packages.js";
import { positionThreads } from "../src/tenant/messageThreads.js";
import { isUnread } from "../src/tenant/messages.js";
import { MESSAGE_TOPICS, topicOfKind, type MessageTopic } from "../src/tenant/messageTopics.js";
import type { MonthView } from "../src/tenant/availability.js";
import { describeDiff, identical, pixelDiff } from "./lib/png-pixel-diff.mts";
import { fontFileFor, pinNetwork, settle } from "./lib/kb-settle.mts";
import { existsSync } from "node:fs";
import { globalFingerprint, lookup, passDir, prune, resources, shotKey, store, type Res } from "./lib/kb-shot-pass.mts";

const ROOT = path.resolve(import.meta.dirname, "..");
// Language of the shot UI. Today the admin renders Hungarian; when the admin surface
// gets language packs, this drives per-language captures of the same fixtures.
const LANG = process.env.KB_SHOT_LANG ?? "hu";
// 2026-11-26: the admin IS translated (ADR-0067: the site language drives the whole admin),
// so a non-Hungarian capture needs Bábel's committed pack in the render cache — without it
// every T() fell back to Hungarian and KB_SHOT_LANG=hr shot a Hungarian screen.
if (LANG !== "hu") installPack(LANG, babelSeed(LANG));
/** 0074: the pricing shot's year strip is pinned to this year (and "today" to the year before). */
const SHOT_YEAR = 2027;

// ── --out <dir>: a felvételek a <dir> alá mennek, ugyanazzal a relatív úttal ────────
// A fa képei érintetlenek maradnak — ez kell a determinizmus-próbához és a deploy-kapuhoz,
// ami a COMMITOLT képeket veti össze egy friss gyártással (ADR-0220).
const OUT_DIR = (() => {
  const i = process.argv.indexOf("--out");
  if (i < 0) return null;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) {
    console.error("⛔ --out: hiányzik a könyvtár");
    process.exit(2);
  }
  return path.resolve(v);
})();
const MANIFEST = "kb-shot-manifest.json";
/** --out runs only: per captured image its pass-cache key + resources; and the images skipped as unchanged. */
const FP_FILE = "kb-shot-fingerprints.json";
const SKIPPED_FILE = "kb-shot-skipped.json";

/** Only the guide images are committed; the CWD verification shots are not. */
const isEntryAsset = (rel: string): boolean => rel.startsWith("kb/entries/");

interface ShotRun {
  readonly dir: string;
  readonly rels: readonly string[];
  /** Images the child did NOT capture: their inputs equal a past green comparison (pass cache). */
  readonly skipped: readonly string[];
  readonly fps: Readonly<Record<string, { key: string; res: Res[] | null }>>;
}

/**
 * Egy teljes gyártás egy ideiglenes könyvtárba, KÜLÖN folyamatban (friss böngésző, mint egy
 * valódi futás). A kimenetét fájlba fogjuk, és CSAK bukáskor írjuk ki — a néma bukás
 * diagnosztizálhatatlan (`feedback_silenced_failure_costs_hours`), a zöld futás zaja viszont
 * elfedné a lényeget.
 */
async function runInto(label: string, extra: readonly string[] = []): Promise<ShotRun> {
  const dir = await mkdtemp(path.join(tmpdir(), `kbshot-${label}-`));
  const log = path.join(dir, "run.log");
  const self = new URL(import.meta.url).pathname;
  const r = spawnSync("npx", ["tsx", self, "--out", dir, ...extra], {
    cwd: process.cwd(),
    env: process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  await writeFile(log, `${r.stdout ?? ""}\n${r.stderr ?? ""}`, "utf8");
  if (r.status !== 0) {
    console.error(`⛔ kb-shot (${label}) gyártás bukott (rc=${r.status}) — a kimenete:\n`);
    console.error(`${r.stdout ?? ""}\n${r.stderr ?? ""}`);
    process.exit(1);
  }
  const rels = JSON.parse(await readFile(path.join(dir, MANIFEST), "utf8")) as string[];
  const opt = async <T,>(f: string, dflt: T): Promise<T> =>
    existsSync(path.join(dir, f)) ? (JSON.parse(await readFile(path.join(dir, f), "utf8")) as T) : dflt;
  const skipped = await opt<string[]>(SKIPPED_FILE, []);
  const fps = await opt<Record<string, { key: string; res: Res[] | null }>>(FP_FILE, {});
  // ⛔ UTÓ-FELTÉTEL: egy nulla képes gyártás mellett minden összevetés üresen zöld lenne.
  if (![...rels, ...skipped].filter(isEntryAsset).length) {
    console.error(`⛔ kb-shot (${label}): a gyártás NULLA súgó-képet adott — a mérés maga romlott el.`);
    process.exit(1);
  }
  return { dir, rels, skipped, fps };
}

interface Mismatch {
  readonly rel: string;
  readonly what: string;
}

async function compareSets(
  rels: readonly string[],
  left: (rel: string) => string,
  right: (rel: string) => string,
  missingRight: string,
): Promise<Mismatch[]> {
  const out: Mismatch[] = [];
  for (const rel of rels) {
    const r = right(rel);
    const exists = await readFile(r).then(() => true, () => false);
    if (!exists) {
      out.push({ rel, what: missingRight });
      continue;
    }
    const d = await pixelDiff(left(rel), r);
    if (!identical(d)) out.push({ rel, what: describeDiff(d) });
  }
  return out;
}

if (process.argv.includes("--determinism")) {
  // ── --determinism: KÉT független gyártás, pixel-összevetés ────────────────────────
  // Egy kapu, ami a commitolt képet a friss gyártáshoz méri, csak akkor mond igazat, ha
  // a gyártás önmagával egyezik. Ha ez a próba piros, a kapu ZAJRA bukna — előbb ezt javítsd.
  const a = await runInto("a");
  const b = await runInto("b");
  const rels = [...new Set([...a.rels, ...b.rels])].filter(isEntryAsset).sort();
  const bad = await compareSets(
    rels,
    (rel) => path.join(a.dir, rel),
    (rel) => path.join(b.dir, rel),
    "csak az egyik futás gyártotta le",
  );
  console.log(`kb-shot determinizmus: ${rels.length} súgó-kép, két futás összevetve (küszöb: csatornánként >24)`);
  if (bad.length) {
    console.error(`\n⛔ ${bad.length} súgó-kép NEM determinisztikus (futásonként más):`);
    for (const m of bad) console.error(`   ${m.rel}: ${m.what}`);
    console.error(`\n   A két futás képei: ${a.dir} · ${b.dir}`);
    process.exit(1);
  }
  await rm(a.dir, { recursive: true, force: true });
  await rm(b.dir, { recursive: true, force: true });
  console.log(`✅ mind a ${rels.length} kép pixelre azonos a két futásban.`);
  process.exit(0);
}

if (process.argv.includes("--check-committed")) {
  // ── --check-committed: friss gyártás vs. a fában (= a commitban) álló képek ────────
  // A deploy GATE 1c ezt futtatja a CÉL-commit worktree-jében: eltérés = a súgó olyan
  // képet mutat, ami NEM az, amit a kiadott kód renderel — a deploy megáll (ADR-0220).
  const full = process.argv.includes("--full");
  const run = await runInto("check", full ? [] : ["--pass-cache"]);
  const rels = run.rels.filter(isEntryAsset).sort();
  const skipped = run.skipped.filter(isEntryAsset).sort();
  const bad = await compareSets(
    rels,
    (rel) => path.join(run.dir, rel),
    (rel) => path.join(ROOT, rel),
    "a gyártó előállítja, de NINCS commitolva",
  );
  // Store every GREEN comparison — also when another image is red, so the re-run after a fix
  // re-captures only what is still in question.
  const cacheDir = full ? null : passDir(process.cwd());
  if (cacheDir) {
    const red = new Set(bad.map((m) => m.rel));
    for (const rel of rels) {
      const fp = run.fps[rel];
      if (!red.has(rel) && fp?.res) store(cacheDir, fp.key, fp.res, ROOT, rel);
    }
    prune(cacheDir);
  }
  console.log(
    `kb-shot frissesség: ${rels.length} súgó-kép újragyártva és összevetve a commitolt változattal` +
      (full
        ? " (--full: gyorsítótár nélkül)"
        : ` · ${skipped.length} változatlan bemenetű kép a korábbi zöld összevetés alapján (teljes kör: --full)`),
  );
  if (bad.length) {
    console.error(`\n⛔ ${bad.length} súgó-kép ELAVULT (a commitolt kép ≠ amit a kód ma renderel):`);
    for (const m of bad) console.error(`   ${m.rel}: ${m.what}`);
    console.error(
      `\n   A friss képek: ${run.dir}\n` +
        `   Javítás: npx tsx scripts/kb-shot.mts → nézd meg a képeket → commitold, ami változott.`,
    );
    process.exit(1);
  }
  await rm(run.dir, { recursive: true, force: true });
  console.log(`✅ mind a ${rels.length + skipped.length} commitolt súgó-kép friss.`);
  process.exit(0);
}

const session = {
  tenantId: "demo",
  tenantUserId: "demo-user",
  username: "kovacs.jozsef",
  displayName: "Nyugalom Vendégház",
  contactEmail: "kovacs.jozsef@gmail.com",
} as unknown as Parameters<typeof adminDashboard>[0];

// Photos come from the repo's own template thumbnails so the capture needs no
// network and no tenant data — representative, never personal.
const content = {
  name: "Nyugalom Vendégház",
  tagline: "Csend, kert, Balaton",
  intro:
    "Kétszáz méterre a strandtól, saját kerttel és árnyas terasszal várjuk. " +
    "Nálunk a reggeli kakukkfű-illatú, a esték tücsökszóval telnek.",
  highlights: ["Saját parkoló", "Kutyabarát", "Zárt kerékpártároló"],
  photos: [
    { url: "/assets/ui/tpl-organic.jpg", alt: "A kert nyáron", units: ["u1"] },
    { url: "/assets/ui/tpl-editorial.jpg", alt: "", units: [] },
    { url: "/assets/ui/tpl-watercolor.jpg", alt: "A terasz", units: ["u2"] },
  ],
  usingOwnPhotos: true,
  status: "live",
  previewPath: null,
  // ADR-0067: the admin's language is the site's — the shot language must reach it.
  ...(LANG !== "hu" ? { lang: LANG } : {}),
} as unknown as Parameters<typeof adminDashboard>[1];

const units = [
  { id: "u1", name: "Kertre néző apartman" },
  { id: "u2", name: "Padlásszoba" },
];

const modules = await getTenantModules("00000000-0000-0000-0000-000000000000", { region: "hu", currency: "HUF" }).catch(() => null);
// ⛔ Az --out (determinizmus-próba, deploy-kapu) gyártása nem mehet DB nélkül: modul-lista
// nélkül a Modulok-képek ÜRESEK lennének, és a kapu egy környezeti hibát „elavult képnek" mondana.
if (OUT_DIR && !modules) {
  console.error("⛔ kb-shot --out: a modul-katalógus nem olvasható (DB?) — a képek hamisak lennének.");
  process.exit(1);
}

// ⛔ 2026-09-12: a demo tenantnak EGYETLEN aktív fizetős modulja sincs (csak a spine
// „Időpontkérés"), tehát az „Az én moduljaim" lista minden eddigi KB-képen üres volt —
// és az árazás-szakasz képe az „az árban" címkét fotózta volna, miközben a szöveg a
// havi/éves árcímkéről beszél. A fixture-nek BIZONYÍTANIA kell, hogy azt rendereli,
// amiről a szöveg szól (feedback_fixture_must_prove_its_own_path).
// A három modul SZÁNDÉKOSAN az, ami a subscriptionFixture tételsorában áll:
// 3 900 alapdíj + 490 + 690 + 990 = 6 070 Ft/hó = 60 700 Ft/év — a kép így önmagával
// is konzisztens, nem csak a szöveggel.
const OWNED_IN_SHOT = new Set(["gallery", "rooms", "booking"]);
const modulesOwned = modules
  ? {
      ...modules,
      modules: modules.modules.map((m) =>
        OWNED_IN_SHOT.has(m.id) ? { ...m, active: true } : m,
      ),
      totalMonthly:
        modules.baseMonthly +
        modules.modules
          .filter((m) => OWNED_IN_SHOT.has(m.id))
          .reduce((sum, m) => sum + m.priceMonthly, 0),
    }
  : null;

// ADR-0088 §8: the subscription card with the annual-switch savings box — the
// admin-subscription guide's picture. Representative numbers (base 3 900 +
// three modules), monthly cadence so the NEW switch offer is visible.
const subscriptionFixture = {
  status: "active" as const,
  periodEnd: "2026-09-28",
  renewDay: 28,
  nextInvoiceTotal: 6070,
  nextChargeTotal: 6070,
  nextInvoiceItems: [
    { label: "Fotógaléria", price: 490, isNew: false },
    { label: "Szobák és árak", price: 690, isNew: false },
    { label: "Online foglalás", price: 990, isNew: true },
  ],
  payUrl: null,
  cancelAtPeriodEnd: false,
  billingPeriod: "monthly" as const,
  pendingAnnual: false,
  pendingEffectiveDate: null,
  annualTotal: 60700,
  annualSavings: 12140,
  annualFreeMonths: 2,
  // ADR-0088 ⑨: the guide shows the mandate block ON and a live coupon — those
  // are the states the text walks the owner through.
  autoCharge: true,
  coupon: { percent: 25, expiresAt: "2026-11-30" },
};

// The SAME tab, an ANNUAL account — because the two entries document two different
// things on it. admin-subscription needs the MONTHLY cadence (that is the only state
// in which the "switch to annual" savings box exists at all); admin-modules documents
// how a module is PRICED, and on an annual plan the chip carries both periods and the
// summary totals in years. One shared monthly fixture would have left the modules
// guide describing something its own picture does not show
// (assets/design-refs/console/modules-annual-pricing/).
const subscriptionAnnualFixture = {
  ...subscriptionFixture,
  billingPeriod: "annual" as const,
};

// ADR-0224 ④: the frame's subscription card reads a SUMMARY (cadence + the running
// cycle), on every tab. The monthly one matches subscriptionFixture's period end.
const subSummaryFixture = {
  status: "active" as const,
  billingPeriod: "monthly" as const,
  periodStart: "2026-08-28",
  periodEnd: "2026-09-28",
};
const subSummaryAnnualFixture = {
  status: "active" as const,
  billingPeriod: "annual" as const,
  periodStart: "2026-06-28",
  periodEnd: "2027-06-28",
};


// ADR-0110 legal-panel fixture. The registry number is deliberately absent: the
// entry explains the "hiányzó kötelező adat" warning, so the picture must contain it.
// ADR-0226: a Pénztárca fixtúrája — a fixtúra-vendégház Visa-kártyája két
// terheléssel és egy korábbi, lecserélt kártyával, hogy a kép a szócikk minden
// szakaszát mutassa (kártya-kép, címke, „Korábbi kártyák", terhelés-lista).
const walletFixture: WalletAdminData = {
  autoCharge: true,
  card: { brand: "Visa", last4: "4242", expMonth: 8, expYear: 2028, savedOn: "2026-06-28" },
  expiring: false,
  nextChargeOn: "2026-09-28",
  frozen: false,
  charges: [
    { on: "2026-08-28", orderKind: "renewal", billingPeriod: "monthly", amount: 7240, status: "paid" },
    { on: "2026-07-28", orderKind: "renewal", billingPeriod: "monthly", amount: 7240, status: "paid" },
    { on: "2026-06-28", orderKind: "initial", billingPeriod: "monthly", amount: 7240, status: "paid" },
  ],
  history: [{ brand: "MasterCard", last4: "8810", savedOn: "2026-03-10", endedOn: "2026-06-28", reason: "replaced" }],
  verifyAmount: CARD_VERIFY_AMOUNT_HUF, // the product constant, not a second copy (ADR-0228)
  canChangeCard: true,
};

const legalFixture = {
  who: {
    legalName: "Nyugalom Vendégház Kft.",
    address: "8625 Szólád, Kossuth Lajos utca 12.",
    taxNumber: "12345678-2-41",
    regNumber: null,
    ntakId: "SZ26001234",
    email: "info@nyugalomvendeghaz.hu",
    phone: "+36 30 123 4567",
  },
  missing: ["Nyilvántartási szám"],
  privacyUrl: "https://nyugalom-vendeghaz.citoviso.com/adatvedelem",
  imprintUrl: "https://nyugalom-vendeghaz.citoviso.com/impresszum",
};

// ADR-0108: a Forgalom fül képéhez REPREZENTATÍV fixture — az entry a
// „minden N. látogatóból lesz megkeresés" mondatot és a hoszt-bontást is
// elmagyarázza, tehát a képen MINDKETTŐNEK rajta kell lennie.
const trafficFixture = {
  days: 30,
  visitors: 143,
  views: 188,
  contacts: 7,
  fromGooglePct: 61,
  mobilePct: 78,
  hostSplit: { domain: "nyugalomvendeghaz.hu", custom: 96, slug: 47 },
  visitorsPerContact: 20,
  isEmpty: false,
};

// tab id → the KB entry that embeds this capture.
const TAB_TO_ENTRY: readonly [tab: string, entryId: string][] = [
  ["attekintes", "admin-overview"],
  ["szovegek", "admin-texts"],
  ["fotok", "admin-photos"],
  ["modulok", "admin-modules"],
  ["modulok", "admin-subscription"],
  ["dokumentumok", "admin-documents"],
  // ADR-0226: a Pénztárca fül képe a mentett kártyát (maszk, lejárat), a
  // következő terhelést és a terhelés-listát mutatja — a szócikk ezekről beszél.
  ["penztarca", "admin-wallet"],
  ["uzenetek", "admin-messages"],
  ["fiok", "admin-account"],
  ["foglalasok", "admin-bookings"],
  // tervvaltas E: the Kinézet tab — two plans side by side (phone view at 390 px).
  ["kinezet", "admin-look"],
];

// tervvaltas E — the Kinézet tab's fixture: the invented guesthouse's two plans. The real tab
// frames a live render of each plan with the owner's content (/admin/kinezet/elonezet); a KB
// picture must be the same on every run (no template intro animation mid-frame), so the shot
// swaps each frame for a STILL stand-in of that template's first screen, drawn with THIS
// fixture's name, slogan and a stock photo — never another guesthouse's name (tudásbázis-őr,
// 2026-11-16). The entry's caption says the previews are simplified.
const LOOK_PLANS = [
  { n: 1, artifactId: "00000000-0000-4000-8000-0000000000a1", template: "parallax", available: true },
  { n: 2, artifactId: "00000000-0000-4000-8000-0000000000a2", template: "wordmark-grow", available: true },
] as const;
let lookFixture: import("../src/server/planSwitchViews.js").LookView = {
  plans: LOOK_PLANS,
  currentArtifactId: LOOK_PLANS[0].artifactId,
  previousArtifactId: null,
  mode: "trial",
  trialUntil: "2026. 11. 30.",
  siteHref: "https://nyugalom-vendeghaz.citoviso.com",
  dev: null,
  confirm: null,
  big: null,
  done: false,
  undone: null,
  error: null,
};
function lookStandIn(template: string, phone: boolean): string {
  const stock = pathToFileURL(path.join(ROOT, "public/assets/stock")).href;
  // One photo for BOTH plans: on a plan switch the hero photo is kept (photos[0]),
  // so the guide picture must not suggest the owner's photo gets replaced.
  const lake = `${stock}/landscape-balaton/landscape-balaton-15227988.jpg`;
  const name = "Nyugalom Vendégház";
  const tag = "Csend, kert, Balaton";
  const pad = phone ? 28 : 64;
  return template === "wordmark-grow"
    ? `<body style="margin:0;min-height:100vh;background:#f4efe6;color:#2b2a27;font-family:Georgia,serif;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:${phone ? 28 : 36}px;text-align:center">` +
        `<div style="font-size:${phone ? 46 : 92}px;letter-spacing:.02em;line-height:1.05;padding:0 ${pad}px">${name}</div>` +
        `<img src="${lake}" style="width:${phone ? 62 : 34}%;aspect-ratio:4/3;object-fit:cover;border-radius:22px">` +
        `<div style="font-size:${phone ? 22 : 30}px;font-style:italic">${tag}</div></body>`
    : `<body style="margin:0;min-height:100vh;background:#111 url('${lake}') center/cover;color:#fff;font-family:Arial,sans-serif;display:flex;flex-direction:column;justify-content:flex-end;box-sizing:border-box;padding:${pad}px">` +
        `<div style="font-size:${phone ? 44 : 96}px;font-weight:800;text-transform:uppercase;line-height:1;text-shadow:0 2px 18px rgba(0,0,0,.5)">${name}</div>` +
        `<div style="font-size:${phone ? 22 : 32}px;margin:18px 0 ${phone ? 40 : 60}px;text-shadow:0 2px 12px rgba(0,0,0,.6)">${tag}</div></body>`;
}
function lookFrames(html: string): string {
  const attr = (h: string) => h.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return html.replace(
    /<iframe src="\/admin\/kinezet\/elonezet\?a=([0-9a-f-]+)"( width="(\d+)")?/g,
    (_m, id: string, wAttr: string | undefined, w: string | undefined) => {
      const t = LOOK_PLANS.find((p) => p.artifactId === id)?.template ?? "parallax";
      return `<iframe srcdoc="${attr(lookStandIn(t, w === "390"))}"${wAttr ?? ""}`;
    },
  );
}

// ADR-0084 fixtures. Representative, never personal: an invented guesthouse's own
// invoices and our own service notices. The FAILED row is here on purpose — the
// guide explains that state, so the picture has to contain it.
const dt = (s: string): Date => new Date(`${s}T10:00:00Z`);
// ADR-0224 ⑤: the Áttekintés widgets — representative, never personal. The visitor
// series has a zero day on purpose (the sparkline draws it as a baseline stub), and
// the three messages are the mailbox fixture's newest rows (two unread, one read).
const overviewFixture = {
  visitors7: 12,
  visitsByDay: [1, 3, 0, 2, 4, 1, 1],
  messages: [
    { id: "m1", subject: "Utolsó figyelmeztetés — 3 nap múlva felfüggesztés", sentAt: dt("2026-08-29"), unread: true },
    { id: "m2", subject: "Citoviso: a 2026.08.28-i díj még nem érkezett meg.", sentAt: dt("2026-08-29"), unread: true },
    { id: "m3", subject: "Számla — OV-2026-5 (7 240 Ft)", sentAt: dt("2026-08-28"), unread: false },
  ],
};
const documentsFixture = {
  invoices: [
    { id: "f1", itemKey: "subscription" as const, itemPeriod: "monthly" as const,
      invoiceNumber: "OV-2026-5", issuedAt: dt("2026-08-28"), gross: 7240,
      currency: "HUF", status: "issued", vatTreatment: "aam", hasPdf: true,
      periodStart: dt("2026-08-28"), periodEnd: dt("2026-09-27"), year: "2026" },
    { id: "f2", itemKey: "multilang" as const, itemPeriod: "once" as const,
      invoiceNumber: null, issuedAt: dt("2026-08-28"), gross: 14900,
      currency: "HUF", status: "failed", vatTreatment: null, hasPdf: false,
      periodStart: null, periodEnd: null, year: "2026" },
    { id: "f3", itemKey: "subscription_renewal" as const, itemPeriod: "monthly" as const,
      invoiceNumber: "OV-2026-4", issuedAt: dt("2026-07-28"), gross: 7240,
      currency: "HUF", status: "issued", vatTreatment: "aam", hasPdf: true,
      periodStart: dt("2026-07-28"), periodEnd: dt("2026-08-27"), year: "2026" },
  ],
  agreements: [
    { key: "terms", acceptedAt: dt("2026-06-28"), year: "2026", text: null, facts: [] },
    { key: "photo_rights", acceptedAt: dt("2026-06-28"), year: "2026",
      text: "Kijelentem, hogy a honlapon megjelenő képek felhasználására jogosult vagyok.",
      facts: [] },
  ],
  sub: "szamlak",
  year: "mind",
  q: "",
  nextRenewal: dt("2026-09-28"),
};
// ⛔ 2026-09-12: ez a fixture NÉMÁN elavult. Az FK-001 szál a sor-típust kötelező
// `thread` mezővel bővítette, a fixture nem követte, és a `tsc` nem fogta meg, mert a
// tsconfig include-ja csak `src/**/*.ts` — a scripts/ fa LÁTHATATLAN a típusellenőrzőnek.
// Így a kb-shot az Üzenetek fülnél futásidőben elszállt, és onnantól EGYETLEN további
// KB-kép sem generálódott újra: pontosan az a képrothadás, amit a §J frissesség-kör
// megelőzni hivatott. Ezért a szál-pozíciót most a VALÓDI függvény számolja a fixture
// üzeneteiből (ugyanaz, amit az éles út hív) — kézzel írt `thread` blokk újra elavulna.
const messagesFixtureRows = [
    { id: "m1", kind: "dunning" as const, channel: "email" as const,
      subject: "Utolsó figyelmeztetés — 3 nap múlva felfüggesztés",
      bodyText: "Tisztelt Ügyfelünk!\n\nA 2026.08.28-i esedékességű díj még nem érkezett meg.",
      recipient: "kovacs.jozsef@gmail.com", attachmentName: null,
      relatedKind: null, relatedId: null, sentAt: dt("2026-08-29"), readAt: null },
    { id: "m2", kind: "dunning" as const, channel: "sms" as const, subject: null,
      bodyText: "Citoviso: a 2026.08.28-i díj még nem érkezett meg. Rendezés: citoviso.com/admin",
      recipient: "+36 30 123 4567", attachmentName: null,
      relatedKind: null, relatedId: null, sentAt: dt("2026-08-29"), readAt: null },
    { id: "m3", kind: "invoice" as const, channel: "email" as const, subject: "Számla — OV-2026-5 (7 240 Ft)",
      bodyText: "Mellékelten küldjük a 2026.08.28.–2026.09.27. időszakra vonatkozó számlát.",
      recipient: "kovacs.jozsef@gmail.com", attachmentName: "szamla-OV-2026-5.pdf",
      relatedKind: "invoice", relatedId: "f1", sentAt: dt("2026-08-28"), readAt: dt("2026-08-28") },
    { id: "m4", kind: "site_live" as const, channel: "email" as const, subject: "Elkészült a honlapja",
      bodyText: "Gratulálunk! Honlapja elérhető a nyugalom-vendeghaz.citoviso.com címen.",
      recipient: "kovacs.jozsef@gmail.com", attachmentName: null,
      relatedKind: null, relatedId: null, sentAt: dt("2026-06-28"), readAt: dt("2026-06-28") },
    // ⚠️ A „Foglalások" téma-chip 0-t mutatott, pedig az entry-nek EGÉSZ SZAKASZA szól
    // a vendég-érdeklődésről — a súgó-kép nem mutatta azt, amit a szöveg tanít. Az új
    // darabszámok tették láthatóvá ezt a régi rést (feedback_fixture_must_prove_its_own_path).
    { id: "m5", kind: "booking" as const, channel: "email" as const,
      subject: "Foglalási érdeklődés: Tóth Márta, 2026. 09. 20.–2026. 09. 22.",
      bodyText: "Új foglalási érdeklődés érkezett az oldaláról.\n\nNév: Tóth Márta\nÉrkezés: 2026. 09. 20.",
      recipient: "kovacs.jozsef@gmail.com", attachmentName: null,
      relatedKind: "enquiry", relatedId: null, sentAt: dt("2026-08-30"), readAt: dt("2026-08-30") },
];
const messagesThreadPositions = positionThreads(messagesFixtureRows);
const messagesFixture = {
  messages: messagesFixtureRows.map((m) => ({
    ...m,
    thread: messagesThreadPositions.get(m.id)!,
  })),
  // A nav-jelvény száma is a fixture-ből SZÁMOL — a kézzel írt 2 elcsúszott volna,
  // amint a sorok listája változik, és a súgó-kép hazudna egy darabszámot.
  // ⛔ A TERMÉK predikátumával (isUnread), nem egy másolatával: a túlhaladott sor
  // 2026-09-14 óta NEM olvasatlan, és egy súgó-kép, ami a régi szabállyal számol,
  // pont azt a számot tanítaná meg, amit épp javítottunk (kontraktus ②).
  unread: messagesFixtureRows.filter((m) => isUnread(m, messagesThreadPositions.get(m.id))).length,
  // A jóváhagyott „A" terv három független dimenziója (2026-09-13). A számlálók a
  // fixture-ből SZÁMOLNAK, nem kézzel írt konstansok: egy kézzel beírt szám a
  // súgó-képen pontosan úgy néz ki, mint egy valódi darabszám.
  topic: "mind",
  channel: "",
  unreadOnly: false,
  q: "",
  total: messagesFixtureRows.length,
  mindCount: messagesFixtureRows.length,
  topicCounts: MESSAGE_TOPICS.reduce(
    (acc, t) => ({ ...acc, [t]: messagesFixtureRows.filter((m) => topicOfKind(m.kind) === t).length }),
    {} as Record<MessageTopic, number>,
  ),
  channelCounts: {
    email: messagesFixtureRows.filter((m) => m.channel === "email").length,
    sms: messagesFixtureRows.filter((m) => m.channel === "sms").length,
  },
  unreadCount: messagesFixtureRows.filter((m) => isUnread(m, messagesThreadPositions.get(m.id))).length,
  openId: null,
  openThreads: [],
  confirmRead: false,
};

// Representative month for the booking calendar (shot-module-config minta):
// hand-blocked and portal days both present, so the legend is exercised.
function monthFixture(): MonthView {
  const month = "2026-09";
  const manual = new Set([11, 26, 27]);
  // ⛔ 2026-09-09: portál-nap NINCS a fixture-ben. A portál-naptár összekötés felülete
  // ki van kapcsolva (PORTAL_SYNC_UI = false), tehát a tulaj ilyen napot nem tud
  // előállítani — a súgó szövegéből is ezért került ki. Egy képen megmutatni olyan
  // állapotot, amit a szöveg nem magyaráz és a felhasználó nem tud létrehozni, pont az
  // a hiba, amit a tudásbázis-őr ezen a körön elkapott.
  const portal = new Set<number>();
  // A guest booking and a night held by the WHOLE place (ADR-0114): the guide has to
  // show what the owner actually meets, including the day card behind a taken night.
  const booked = new Set([12, 13]);
  const linked = new Set([19, 20]);
  const guest = {
    id: "b1",
    guestName: "Kovács Anna",
    guestEmail: "anna@example.com",
    guestPhone: "+36 30 123 4567",
    from: `${month}-12`,
    to: `${month}-14`,
    nights: 2,
    guests: 2,
    amount: "48 000 Ft",
    message: "Kutyával érkeznénk, ha lehetséges.",
    status: "accepted",
  };
  const cells = Array.from({ length: 30 }, (_, i) => {
    const dom = i + 1;
    const isPortal = portal.has(dom);
    const isBooked = booked.has(dom);
    const isLinked = linked.has(dom);
    const blocked = manual.has(dom) || isPortal || isBooked || isLinked;
    const source = isPortal
      ? ("ical" as const)
      : isBooked
        ? ("booking" as const)
        : isLinked
          ? ("linked" as const)
          : blocked
            ? ("manual" as const)
            : null;
    const detail =
      source === "booking"
        ? { kind: "booking" as const, otherUnitId: "u1", otherUnitName: "Kertre néző apartman", booking: guest }
        : source === "linked"
          ? { kind: "manual" as const, otherUnitId: "u0", otherUnitName: "A szállás egésze" }
          : source === "ical"
            ? { kind: "ical" as const, otherUnitId: "u1", provider: "Booking.com" }
            : source === "manual"
              ? { kind: "manual" as const, otherUnitId: "u1", otherUnitName: "Kertre néző apartman" }
              : null;
    return {
      day: `${month}-${String(dom).padStart(2, "0")}`,
      dom,
      blocked,
      source,
      editable: source === null || source === "manual",
      past: false,
      detail,
    };
  });
  return {
    month,
    label: "2026. szeptember",
    prevMonth: "2026-08",
    nextMonth: "2026-10",
    leadingBlanks: 1,
    cells,
    blockedCount: manual.size + portal.size + booked.size + linked.size,
    importedCount: portal.size,
  };
}

const editorUnits = [
  {
    id: "u0",
    name: "A szállás egésze",
    capacity: 6,
    description: null,
    slug: "a-szallas-egesze",
    amenities: [],
    photoCount: 0,
    isWholeProperty: true,
    // ADR-0392: the whole house is its own unit beside the rooms (card above the grid)
    representsWhole: true,
  },
  {
    id: "u1",
    name: "Kertre néző apartman",
    capacity: 4,
    description: "Tágas, világos apartman a kertre néző terasszal.",
    slug: "kertre-nezo-apartman",
    amenities: ["Saját fürdőszoba", "Erkély", "Klíma"],
    // ADR-0198: a szoba-szerkesztő a HOZZÁRENDELT képekből és a BORÍTÓBÓL dolgozik —
    // a fixture ugyanazt mondja, amit a fenti `content.photos` (egy kép tartozik ide,
    // a másik kettő a képtárban halványan áll). Egy kitalált darabszám itt épp azt a
    // képet adná, amit a termék nem tud előállítani.
    photoCount: 1,
    photoUrls: ["/assets/ui/tpl-organic.jpg"],
    coverUrl: "/assets/ui/tpl-organic.jpg",
  },
  {
    id: "u2",
    name: "Padlásszoba",
    capacity: 2,
    description: null,
    slug: "padlasszoba",
    amenities: [],
    photoCount: 1,
    photoUrls: ["/assets/ui/tpl-watercolor.jpg"],
    coverUrl: "/assets/ui/tpl-watercolor.jpg",
  },
];

// A Foglalások fül fixture-je. A súgó három dolgot magyaráz — döntésre váró kérés,
// elfogadott foglalás és lemondott sor —, ezért mindhárom állapot szerepel benne;
// egy csupa-pending lista pont azt nem mutatná meg, amiről az entry szól.
// A nevek/címek kitaláltak (§J: reprezentatív, sosem személyes adat).
const bookingRequestsFixture = [
  {
    id: "r1", unitName: "Padlásszoba", guestName: "Kovács Anna",
    guestEmail: "anna@example.com", guestPhone: "+36 30 123 4567",
    dateFrom: "2026-09-22", dateTo: "2026-09-24", guests: 2,
    message: "Kutyával érkeznénk, ha lehetséges.", status: "pending", token: "tok1",
    createdAt: dt("2026-09-08"), decidedAt: null, decidedBy: null, decisionNote: null,
    seen: false, quotedTotal: 48000, quotedCurrency: "HUF",
  },
  {
    id: "r2", unitName: "Kertre néző apartman", guestName: "Nagy Péter",
    guestEmail: "peter@example.com", guestPhone: null,
    dateFrom: "2026-09-12", dateTo: "2026-09-14", guests: 2,
    message: null, status: "accepted", token: "tok2",
    createdAt: dt("2026-09-05"), decidedAt: dt("2026-09-06"), decidedBy: "owner",
    decisionNote: null, seen: true, quotedTotal: 52000, quotedCurrency: "HUF",
  },
  {
    id: "r3", unitName: "Padlásszoba", guestName: "Szabó Réka",
    guestEmail: "reka@example.com", guestPhone: null,
    dateFrom: "2026-08-30", dateTo: "2026-08-31", guests: 1,
    message: null, status: "declined", token: "tok3",
    createdAt: dt("2026-08-20"), decidedAt: dt("2026-08-21"), decidedBy: "owner",
    decisionNote: "Aznap zárva tartunk.", seen: true, quotedTotal: null, quotedCurrency: null,
  },
];

const bookingsFixture = {
  units: editorUnits.map((u) => ({ id: u.id, name: u.name })),
  unitId: "u1",
  month: monthFixture(),
  // ⛔ A naptár CSUKVA: nyitva elviszi a teljes telefon-képernyőt, és a fül FŐ munkája —
  // a döntésre váró kérések és a három összegző csempe — lemarad a képről, pedig az entry
  // első két szakasza pont arról szól (tudásbázis-őr, 2026-09-09). Csukva a fejléc-sor
  // úgyis kiírja a hónap összegzését, tehát a naptár sem tűnik el nyomtalanul.
  calendarOpen: false,
  openDay: null,
  openDayBooking: null,
  panel: null,
  requests: bookingRequestsFixture,
  yearAccepted: 7,
};

// Module settings screens → the KB entry that embeds each capture.
function moduleShotHtml(entryId: string): string {
  const common = { canRestore: true, priceMonthly: 990 };
  if (entryId === "admin-modules-booking")
    return moduleSettingsSection("booking", {
      ...common,
      values: effectiveModuleConfig("booking", null, null),
      booking: {
        month: monthFixture(),
        units: editorUnits.map((u) => ({ ...u })),
        unitId: "u1",
        links: [],
        exportUrl: null,
        requests: [
          {
            id: "r1",
            unitName: "Padlásszoba",
            guestName: "Kovács Anna",
            guestEmail: "anna@example.com",
            guestPhone: "+36 30 123 4567",
            dateFrom: "2026-09-10",
            dateTo: "2026-09-12",
            guests: 2,
            message: "Kutyával érkeznénk, ha lehetséges.",
            status: "pending",
            token: "tok1",
          },
        ],
      },
    });
  if (entryId === "admin-modules-amenities")
    return moduleSettingsSection("amenities", {
      ...common,
      // A believable mid-edit state: a few picks + one free line, so the shot
      // shows checked tiles, the chip row and the Egyéb box in one screen.
      values: { items: ["Ingyenes Wi‑Fi", "Medence", "Kert", "Ingyenes parkolás", "házi szörp a teraszon"] },
    });
  if (entryId === "admin-modules-rooms")
    return moduleSettingsSection("rooms", {
      ...common,
      values: effectiveModuleConfig("rooms", null, null),
      units: editorUnits.map((u) => ({ ...u })),
      // Plan F: the screenshot must show what the entry describes — the icon
      // picker with a couple of site-wide picks inherited (greyed) on the card.
      unitAmenities: { active: true, siteSelected: ["Medence", "Ingyenes Wi‑Fi"] },
      // ADR-0198: a KÖZÖS képtár a szerkesztő magja — e nélkül a felugró Képek füle
      // „még nincs kép"-et mutatna, miközben a szócikk a képtárról beszél.
      photoLibrary: (content.photos ?? []) as never,
      // A második kép tárgya: a NYITOTT felugró Képek füle (a `:target` a hash-ből jön).
      roomsView: { openUnitId: "u1", tab: "kep" },
      // The way back to pricing (mirror of pricing-rooms-link): the guide shows the
      // active-module form, "Árak, szezonok szerkesztése".
      newUnit: { pricingActive: true, currency: "HUF", back: "rooms", flash: null },
    });
  if (entryId === "admin-modules-pricing")
    return moduleSettingsSection("pricing", {
      ...common,
      values: effectiveModuleConfig("pricing", null, null),
      pricing: {
        units: editorUnits.map((u) => ({ ...u })),
        currency: "HUF",
        // Said out loud: the screen differs with and without booking, and scripts/ is not
        // type-checked, so a missing field would silently shoot the no-booking state.
        bookingActive: true,
        // The rooms button on top of the screen (approved plan pricing-rooms-link):
        // the guide shows the active-module form, "Szobák, apartmanok szerkesztése".
        roomsActive: true,
        prices: {
          u1: [
            { id: "p1", label: "Alapár", from: null, to: null, amount: 24000, isBase: true },
            { id: "p2", label: "Főszezon", from: "06-15", to: "08-31", amount: 32000, isBase: false },
            // 0074: the year strip is what the entry describes — one season with a
            // year price of its own, one that runs over the year end.
            { id: "p4", label: "Főszezon", from: "06-15", to: "08-31", amount: 35000, isBase: false,
              validFrom: `${SHOT_YEAR}-06-15`, validTo: `${SHOT_YEAR}-08-31`, parentId: "p2" },
            { id: "p5", label: "Holtszezon", from: "11-01", to: "03-01", amount: 18000, isBase: false },
          ],
          // ADR-0393: the whole house gets no price card beside its rooms any more — the
          // "no price" example is a ROOM (the entry's caption already says „egy szoba ár nélkül”).
          u2: [],
        },
        // A fixed day, so the strip's first card (and so the shot) does not drift daily.
        today: `${SHOT_YEAR - 1}-09-23`,
        // ADR-0208 ⑥.2: the whole place has no price yet — the shot shows the state line
        // and the "nem adok meg alapárat" box the entry describes. REQUIRED: the view reads
        // it per unit, and scripts/ is not type-checked.
        status: { u0: "none", u1: "complete", u2: "none" },
        // Approved plan price-where-2: the „Hol látják a vendégek az árait?" box the entry
        // describes. Consistent with the prices above — u1 has seasons, so the page DOES
        // carry the table; the whole place has no price anywhere. REQUIRED for the same
        // reason as `status` (scripts/ is not type-checked; a missing field hides the box).
        siteView: {
          table: true,
          tableBecause: { seasons: true, note: false },
          cards: [
            // Several prices → the card shows the FLOOR with "-tól" (owner ruling 2026-09-22).
            { name: editorUnits[1]!.name, price: "18 000 Ft-tól / éj" },
          ],
          unpriced: [{ id: "u2", name: editorUnits[2]!.name }],
          nowhere: ["u2"],
        },
        // ADR-0378: the "Ellátás" table the entry walks through — reggeli and félpanzió
        // offered with child prices, one room taken off. REQUIRED for the same reason as
        // `status` (scripts/ is not type-checked; without it the table is not drawn).
        meals: {
          setting: {
            base: "none",
            childAge: 12,
            off: ["u2"],
            plans: {
              none: { on: false, price: null, per: "person", child: null, desc: "" },
              bb: { on: true, price: 3500, per: "person", child: 2000, desc: "Svédasztalos reggeli 8 és 10 óra között." },
              hb: { on: true, price: 9000, per: "person", child: 5000, desc: "Reggeli és háromfogásos vacsora, italok nélkül." },
              fb: { on: false, price: null, per: "person", child: null, desc: "" },
            },
          },
          priceIncludes: "Ágynemű, törölköző, takarítás.",
        },
      },
    });
  if (entryId === "admin-modules-programs") {
    // A believable Monday: a gathered pool around a lakeside village, two programs
    // already picked (one rewritten), so the shot shows both lists and the order arrows.
    const ev = (id: string, start: string, name: string, settlement: string, km: number | null, host: string) => ({
      id: `00000000-0000-4000-8000-00000000000${id}`,
      start,
      end: null,
      name,
      settlement,
      distanceKm: km,
      sourceUrl: `https://${host}/programok`,
      sourceHost: host,
    });
    return moduleSettingsSection("poi", {
      ...common,
      values: effectiveModuleConfig("poi", null, null),
      programs: {
        state: "ok",
        pool: [
          ev("1", "2026-09-26", "Szüreti napok", "Révfülöp", null, "revfulop.hu"),
          ev("2", "2026-09-26", "Termelői piac", "Kővágóörs", 3, "kovagoors.hu"),
          ev("3", "2026-09-27", "Családi futónap", "Tapolca", 15, "futonaptar.hu"),
          ev("4", "2026-10-03", "Gasztrofesztivál", "Balatonlelle", 7, "welovebalaton.hu"),
          ev("5", "2026-10-04", "Vezetett túra a Szent György-hegyen", "Kisapáti", 12, "visitbalaton365.hu"),
        ],
        picks: [
          { id: "00000000-0000-4000-8000-000000000001" },
          // ADR-0238: an own program, so the shot shows the "Saját ajánlás" row the entry names.
          {
            id: "own-a1b2c3d4",
            own: { title: "Borkóstoló a teraszunkon", start: "2026-10-02", end: null, place: null, url: null },
            settlement: "Révfülöp",
            distanceKm: null,
            away: false,
          },
          { id: "00000000-0000-4000-8000-000000000004", title: "Murci-fesztivál" },
        ],
        order: "date",
        ownSettlement: "Révfülöp",
        places: [],
        // A fixed day: the card's date rules count from it, the shot must not drift.
        today: "2026-09-26",
      },
    });
  }
  // The review inbox: one review in EACH state, so the capture shows all three badges
  // and every button the entry names ("Döntésre vár" / "Az oldalon" / "Nem került ki").
  if (entryId === "admin-modules-reviews")
    return moduleSettingsSection("reviews", {
      ...common,
      // The module's OWN price, not the shared fixture's 990 (that is booking's).
      priceMonthly: MODULE_CATALOG.find((m) => m.id === "reviews")!.priceMonthly,
      values: effectiveModuleConfig("reviews", null, null),
      reviews: {
        items: [
          { id: "rv1", authorName: "Kovács Anna", rating: 5, body: "Csendes, tiszta, a reggeli házi lekvár külön élmény. Jövőre visszajövünk!",
            stayMonth: "2026-08", unitName: "Kertre néző apartman", status: "pending", verified: false, token: "t1" },
          { id: "rv2", authorName: "Nagy Péter", rating: 4, body: "Kedves fogadtatás, jó elhelyezkedés. A parkolás kicsit szűkös.",
            stayMonth: "2026-07", unitName: "Padlásszoba", status: "published", verified: false, token: "t2" },
          { id: "rv3", authorName: "Teszt Elek", rating: 1, body: "asdasd",
            stayMonth: null, unitName: null, status: "rejected", verified: false, token: "t3" },
        ],
        google: { value: 4.8, count: 37, url: "https://www.google.com/maps" },
      },
    });
  // Generic fields form — the hours module is the representative screen.
  return moduleSettingsSection("hours", {
    ...common,
    values: effectiveModuleConfig("hours", null, null),
  });
}

// ADR-0380: the guided booking setup — the nyugalom-demo rooms, priced, with the guest
// section still open (no tourist-tax answer yet), so the shot shows done sections with their
// answers AND an open one with its questions, exactly what the guide walks through.
const bookingSetupFixture: SetupState = {
  // ADR-0392: „Szobánként" = the rooms AND the whole house, which the guest can book instead
  mode: "both",
  units: [
    { id: "u0", name: "A szállás egésze", cap: 6, whole: true, base: 45000, por: false, seasonalOnly: false, otherRows: 0, seasons: [] },
    { id: "u1", name: "Kertre néző apartman", cap: 4, whole: false, base: 19000, por: false, seasonalOnly: false, otherRows: 0,
      seasons: [{ id: "s1", label: "Főszezon", from: "06-15", to: "08-31", amount: 28000, min: 3 }] },
    { id: "u2", name: "Padlásszoba", cap: 2, whole: false, base: 12000, por: false, seasonalOnly: false, otherRows: 0, seasons: [] },
  ],
  currency: "HUF",
  priceUnit: "per_night",
  seasonalOnly: false,
  minNights: 2,
  maxNights: 14,
  horizon: 12,
  lead: 0,
  taxState: null,
  tax: "",
  includes: "",
  notify: "info@nyugalom.example",
  expiry: 48,
  answered: { unit: true, stay: true, ahead: true, tax: false, includes: false, notify: true },
  accountEmail: "kovacs.anna@example.com",
  blockers: [],
};
const bookingSetupHtml = bookingSetupPage({
  lang: "hu",
  state: bookingSetupFixture,
  links: { rooms: "/admin?tab=modulok&m=rooms", pricing: "/admin?tab=modulok&m=pricing", booking: "/admin?tab=modulok&m=booking#halado" },
  backUrl: "/admin?tab=modulok&m=booking",
  today: "2026-09-23",
});

const MODULE_SHOT_ENTRIES = [
  "admin-modules-amenities",
  "admin-modules-booking",
  "admin-modules-rooms",
  "admin-modules-pricing",
  "admin-modules-programs",
  "admin-modules-reviews",
  "admin-modules-settings",
] as const;

function helpFixture(topic?: string) {
  const entries = loadKbEntries().filter((e) => e.audience === "tenant");
  const open = topic ? (entries.find((e) => e.id === topic) ?? null) : null;
  // Images resolve to the repo files directly so the verification shot shows them.
  const assetBase = open
    ? `${pathToFileURL(path.join(ROOT, "kb/entries", open.id)).href}/`
    : "";
  return {
    topics: entries.map((e) => ({ id: e.id, title: e.title, snippet: e.snippet })),
    open: open
      ? { title: open.title, html: renderKbBody(open.body, assetBase), updated: open.updated }
      : null,
    query: "",
  };
}


// ─────────────────────────────────────────────────────────────────────────────
// ÉP-ŐR: egy súgó-kép ne tudjon NÉMÁN kiürülni
// ─────────────────────────────────────────────────────────────────────────────

/** PNG méret az IHDR-ből (a 16–24. bájt), fájl-olvasás nélküli dekódolás helyett. */
async function pngSize(file: string): Promise<{ w: number; h: number } | null> {
  try {
    const buf = await readFile(file);
    if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  } catch {
    return null;
  }
}

/**
 * Beomlott-e a kép? ⚠️ KÜLÖN FÜGGVÉNY, hogy a `--self-test` MEG TUDJA SZÓLALTATNI a
 * szkript lefényképezése nélkül — egy őr, amit sosem láttunk pirosan, nem bizonyíték.
 *
 * A küszöb NEM „bármilyen csökkenés": egy súgó-kép jogosan rövidül, ha egy sor kikerül a
 * felületről. A NAGYSÁGRENDI esés az, ami tartalom-vesztést jelent — a mért valódi hiba
 * 2020 → 126 px volt (6 %). Ezért: az új magasság a régi HARMADA alatt van, ÉS a régi kép
 * érdemi magasságú volt (különben egy 30 px-es csík 10 px-re zsugorodása is riasztana).
 */
export function captureCollapsed(
  prev: { w: number; h: number } | null,
  next: { w: number; h: number } | null,
): boolean {
  if (!prev || !next) return false;
  return prev.h >= 300 && next.h * 3 < prev.h;
}

interface CaptureStat {
  readonly rel: string;
  readonly prev: { w: number; h: number } | null;
  readonly next: { w: number; h: number } | null;
}
const captures: CaptureStat[] = [];

/**
 * MINDEN felvétel ezen az egy úton megy ki — ez a lényeg. Ha a hat `screenshot()`
 * hívóhely külön-külön írna, egy új hívóhely NÉMÁN kimaradna az ellenőrzésből
 * (`feedback_narrow_recognizer_is_a_false_green`), és a záró összesítő zölden hallgatna.
 */
async function snap(target: Page | Locator, treePath: string): Promise<void> {
  const rel = path.relative(ROOT, treePath);
  // --out: same relative path under the out dir; the tree's image stays the ÉP-ŐR baseline.
  const outPath = OUT_DIR ? path.join(OUT_DIR, rel.startsWith("..") ? path.basename(treePath) : rel) : treePath;
  await mkdir(path.dirname(outPath), { recursive: true });
  await settle(page, target);
  const prev = await pngSize(treePath);
  await target.screenshot({ path: outPath });
  const next = await pngSize(outPath);
  captures.push({ rel, prev, next });
  if (shotNow) {
    fps[rel] = { key: shotNow.key, res: resources(ROOT, shotNow.html, shotReqs, fontSnap, tmp) };
    shotNow = null;
  }
}


// ── --self-test: az ÉP-ŐR piros próbája, fényképezés NÉLKÜL ─────────────────
// Egy őr, amit sosem láttunk pirosan, nem bizonyíték. A teljes kb-shot-futás ehhez
// túl drága (böngésző + ~40 felvétel), ezért a PREDIKÁTUMOT szólaltatjuk meg —
// és pozitív kontroll is van, hogy a „nem omlott be" ág se legyen vakon zöld.
if (process.argv.includes("--self-test")) {
  const cases: ReadonlyArray<{ why: string; prev: { w: number; h: number } | null; next: { w: number; h: number } | null; want: boolean }> = [
    { why: "A VALÓDI hiba: legend.png 2020 → 126 px", prev: { w: 640, h: 2020 }, next: { w: 640, h: 126 }, want: true },
    { why: "beomlás a küszöb alatt (900 → 200)", prev: { w: 640, h: 900 }, next: { w: 640, h: 200 }, want: true },
    { why: "jogos rövidülés (egy sor kikerült): 2020 → 1800", prev: { w: 640, h: 2020 }, next: { w: 640, h: 1800 }, want: false },
    { why: "határeset: pont a harmada, tehát MÉG nem beomlás", prev: { w: 640, h: 900 }, next: { w: 640, h: 300 }, want: false },
    { why: "eleve apró csík zsugorodása nem riaszt (200 → 10)", prev: { w: 640, h: 200 }, next: { w: 640, h: 10 }, want: false },
    { why: "nincs előző kép → nincs mihez mérni", prev: null, next: { w: 640, h: 126 }, want: false },
    { why: "olvashatatlan új kép → nem ez a szabály dolga", prev: { w: 640, h: 2020 }, next: null, want: false },
  ];
  let bad = 0;
  for (const c of cases) {
    const got = captureCollapsed(c.prev, c.next);
    const ok = got === c.want;
    if (!ok) bad++;
    console.log(`  ${ok ? "✅" : "⛔"} ${c.why} → ${got ? "BEOMLOTT" : "rendben"} (várt: ${c.want ? "BEOMLOTT" : "rendben"})`);
  }
  // ⚠️ Nem elég, hogy „minden eset stimmel": ha a predikátum MINDIG false-t adna, a
  // negatív esetek zöldek lennének, és a zöld összesítő elfedné a halott szabályt.
  const firedCount = cases.filter((c) => c.want).length;
  if (!firedCount) {
    console.error("⛔ önteszt: egyetlen PIROS esetet sem tűztünk ki — ez nem próba.");
    process.exit(1);
  }
  if (bad) {
    console.error(`\n❌ kb-shot ép-őr önteszt: ${bad} eset nem a várt eredményt adta.`);
    process.exit(1);
  }
  // ── SZERKEZETI PRÓBA: elkerülheti-e VALAKI az ép-őrt? ─────────────────────
  // ⛔ A predikátum hibátlansága semmit nem ér, ha egy ÚJ felvételi hívóhely megkerüli.
  // Ezért a szkript a SAJÁT forrását méri: pontosan EGY `screenshot({ path: … })`
  // hívás létezhet, és annak a `snap()`-en belül kell lennie. Ez az az állítás, ami a
  // „minden kép ellenőrizve" mondatot igazzá teszi (`feedback_narrow_recognizer_is_a_false_green`).
  const src = await readFile(new URL(import.meta.url), "utf8");
  const sites = [...src.matchAll(/\.screenshot\(\{\s*path:/g)].length;
  const insideSnap = /async function snap\([\s\S]*?await target\.screenshot\(\{ path: outPath \}\);/.test(src);
  if (sites !== 1 || !insideSnap) {
    console.error(
      `\n❌ SZERKEZETI BUKÁS: ${sites} db screenshot-hívóhely van (várt: 1, a snap()-ben; ` +
        `snap-en belül: ${insideSnap}). Egy új felvételi út MEGKERÜLNÉ az ép-őrt, és a ` +
        `záró „egyetlen kép sem omlott be" sor hazudna.`,
    );
    process.exit(1);
  }
  console.log(`  ✅ szerkezeti próba: mind a felvétel EGYETLEN úton megy ki (snap()).`);

  // ── A PIXEL-ÖSSZEVETŐ ÖNKONTROLLJA (ADR-0220) ───────────────────────────────
  // A determinizmus-próba és a deploy-kapu ezen áll: ha VAK (mindig „azonos"), mindkettő
  // zölden hazudik; ha ZAJRA érzékeny, a kapu hamisan bukik. Mindkét irányt kitűzzük,
  // szintetikus képeken (`reference_template_diversity_pixel_gate`: kalibráló pár kell).
  const { default: sharp } = await import("sharp");
  const W = 120, H = 80;
  const base = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) base.set([(i * 7) % 256, (i * 13) % 256, 200, 255], i * 4);
  const png = (raw: Buffer, w = W, h = H): Promise<Buffer> =>
    sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  const patched = Buffer.from(base);
  for (let y = 40; y < 45; y++) for (let x = 30; x < 35; x++) patched.set([0, 0, 0, 255], (y * W + x) * 4);
  const noisy = Buffer.from(base);
  for (let i = 0; i < noisy.length; i += 4) noisy[i] = Math.min(255, noisy[i] + 10);
  const pb = await png(base);
  const pixCases: ReadonlyArray<{ why: string; b: Buffer; want: (d: Awaited<ReturnType<typeof pixelDiff>>) => boolean }> = [
    { why: "önmagával → azonos (kalibráló pár)", b: await png(base), want: (d) => identical(d) },
    { why: "5×5-ös folt → PIROS, pontos bbox (30,40)-(34,44)", b: await png(patched),
      want: (d) => d.changed === 25 && JSON.stringify(d.bbox) === JSON.stringify({ x0: 30, y0: 40, x1: 34, y1: 44 }) },
    { why: "+10 élsimítási zaj → azonos (küszöb alatt)", b: await png(noisy), want: (d) => identical(d) },
    { why: "más méret → PIROS", b: await png(Buffer.alloc(W * (H + 1) * 4, 255), W, H + 1), want: (d) => d.sizeMismatch },
  ];
  let pixBad = 0;
  for (const c of pixCases) {
    const d = await pixelDiff(pb, c.b);
    const ok = c.want(d);
    if (!ok) pixBad++;
    console.log(`  ${ok ? "✅" : "⛔"} pixel-összevető: ${c.why} → ${describeDiff(d)}`);
  }
  if (pixBad) {
    console.error(`\n❌ pixel-összevető önteszt: ${pixBad} eset nem a várt eredményt adta.`);
    process.exit(1);
  }

  // ── A „VÁLTOZATLAN BEMENET" GYORSÍTÓTÁR ÖNKONTROLLJA (ADR-0432) ─────────────────
  // Egy kép CSAK akkor maradhat ki, ha minden bemenete azonos egy zöld összevetésével. Hermetikus
  // próba egy eldobható fában: az azonos bemenet találat (különben a gyorsítás csak költség), és
  // MINDEN egyes bemenet változása újragyártást ad (különben a kapu zölden hazudna).
  {
    const fx = await mkdtemp(path.join(tmpdir(), "kbshot-pass-selftest-"));
    const cache = path.join(fx, "cache");
    const own = path.join(fx, "own");
    const rel = "kb/entries/x/assets/hu/screen.png";
    await mkdir(path.join(fx, "kb/entries/x/assets/hu"), { recursive: true });
    await mkdir(path.join(fx, "public/assets/ui"), { recursive: true });
    await writeFile(path.join(fx, rel), "PNG-v1");
    await writeFile(path.join(fx, "public/assets/ui/a.css"), "body{color:red}");
    const css = `${pathToFileURL(path.join(fx, "public/assets/ui/a.css")).href}?v=1794164351776`;
    const html = `<link rel="stylesheet" href="${css}"><img src="${pathToFileURL(path.join(fx, "public/assets/ui/b.png")).href}">`;
    const reqs = [css, "file:///admin/modules/preview"];
    const noFont = (): string | null => null;
    const res0 = resources(fx, html, reqs, noFont, own)!;
    const key0 = shotKey("G1", fx, rel, html, { fn: "shoot" });
    store(cache, key0, res0, fx, rel);
    const hit = (k: string): boolean => lookup(cache, k, fx, rel);
    const passCases: Array<[string, () => Promise<boolean>, boolean]> = [
      ["azonos bemenet → kimarad (találat)", async () => hit(key0), true],
      ["csak a ?v= gyorsítótár-törő más → kimarad", async () => hit(shotKey("G1", fx, rel, html.replace("1794164351776", "1794164359999"), { fn: "shoot" })), true],
      ["más checkout-útvonal (deploy temp-fa) → kimarad", async () => {
        const fx2 = `${fx}-masik`;
        return shotKey("G1", fx2, rel, html.split(fx).join(fx2), { fn: "shoot" }) === key0;
      }, true],
      ["más HTML → újragyárt", async () => hit(shotKey("G1", fx, rel, html + "<p>x</p>", { fn: "shoot" })), false],
      ["más gyártó/böngésző (globális ujjlenyomat) → újragyárt", async () => hit(shotKey("G2", fx, rel, html, { fn: "shoot" })), false],
      ["más interakció (görgetés) → újragyárt", async () => hit(shotKey("G1", fx, rel, html, { fn: "shoot", scrollTo: "#x" })), false],
      ["a betöltött CSS bájtja változott → újragyárt", async () => {
        await writeFile(path.join(fx, "public/assets/ui/a.css"), "body{color:blue}");
        const r = hit(key0);
        await writeFile(path.join(fx, "public/assets/ui/a.css"), "body{color:red}");
        return r;
      }, false],
      ["a hiányzó (ABSENT) kép megjelent → újragyárt", async () => {
        await writeFile(path.join(fx, "public/assets/ui/b.png"), "IMG");
        const r = hit(key0);
        await rm(path.join(fx, "public/assets/ui/b.png"));
        return r;
      }, false],
      ["a commitolt PNG lecserélve → újragyárt", async () => {
        await writeFile(path.join(fx, rel), "PNG-v2");
        const r = hit(key0);
        await writeFile(path.join(fx, rel), "PNG-v1");
        return r;
      }, false],
      ["nem helyi (hálózati) kérés → nem tárolható", async () => resources(fx, html, [...reqs, "https://example.com/x.js"], noFont, own) !== null, false],
      ["visszaállított bemenet → újra találat", async () => hit(key0), true],
    ];
    let passBad = 0;
    for (const [why, run, want] of passCases) {
      const got = await run();
      if (got !== want) passBad++;
      console.log(`  ${got === want ? "✅" : "⛔"} gyorsítótár: ${why}`);
    }
    await rm(fx, { recursive: true, force: true });
    if (passBad) {
      console.error(`\n❌ gyorsítótár-önteszt: ${passBad} eset nem a várt eredményt adta — a deploy-kapu kihagyhat egy megváltozott képet.`);
      process.exit(1);
    }
  }

  console.log(
    `\n✅ kb-shot ép-őr önteszt: ${cases.length} eset, ebből ${firedCount} PIROSRA ment — ` +
      `a szabály képes megszólalni, a jogos rövidülést átengedi, és a felvételi út nem kerülhető meg.`,
  );
  console.log("ℹ️ Az önteszt NEM fényképezett — a súgó-képek érintetlenek.");
  process.exit(0);
}

const tmp = await mkdtemp(path.join(tmpdir(), "kbshot-"));
const browser = await chromium.launch({ executablePath: config.chromiumPath });
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  deviceScaleFactor: 2,
});
// Google Fonts from the committed snapshot, every other external request refused (ADR-0220).
const netMisses = await pinNetwork(page);

// ── PASS CACHE (ADR-0432, scripts/lib/kb-shot-pass.mts) ──────────────────────────────
// Every shot starts from the SAME page state whether or not earlier shots were skipped: pointer
// parked, storage and cookies empty, the browser cache off (each shot's every load is observed).
const PASS_DIR = OUT_DIR && process.argv.includes("--pass-cache") ? passDir(process.cwd()) : null;
const GLOBAL_FP = OUT_DIR ? globalFingerprint(ROOT, browser.version(), LANG) : null;
await (await page.context().newCDPSession(page)).send("Network.setCacheDisabled", { cacheDisabled: true });
let shotReqs: string[] = [];
page.on("request", (r) => shotReqs.push(r.url()));
const fps: Record<string, { key: string; res: Res[] | null }> = {};
const skippedShots: string[] = [];
let shotNow: { key: string; html: string } | null = null;
const fontSnap = (u: string): string | null => {
  try {
    const f = fontFileFor(u);
    return existsSync(f) ? f : null;
  } catch {
    return null;
  }
};
/** Reset the page state; true = this image's inputs equal a past green comparison → do not capture. */
async function beginShot(html: string, outPath: string, extra: unknown): Promise<boolean> {
  await page.mouse.move(0, 0);
  await page.evaluate("try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}").catch(() => {});
  await page.context().clearCookies();
  shotReqs = [];
  const rel = path.relative(ROOT, outPath);
  shotNow = GLOBAL_FP ? { key: shotKey(GLOBAL_FP, ROOT, rel, html, extra), html } : null;
  if (PASS_DIR && shotNow && isEntryAsset(rel) && lookup(PASS_DIR, shotNow.key, ROOT, rel)) {
    skippedShots.push(rel);
    shotNow = null;
    console.log(`  ↺ ${rel} (változatlan bemenet — korábbi zöld összevetés)`);
    return true;
  }
  return false;
}

// ADR-0429: one setup fixture for every picture that shows it (the walk, the overview strip,
// the Modulok tiles) — a 3-room panzió in the middle of its setup.
const setupIt = (id: string, title: string, st: WalkItem["st"], line: string, extra: Partial<WalkItem> = {}): WalkItem => ({
  id, title, icon: "settings", group: "booking", st, line, lock: null, passed: st === "done" || st === "decl", skipped: false, href: "/admin/beallitas", steps: true, ...extra,
});
const SETUP_ITEMS: WalkItem[] = [
  setupIt("letting", "Hogyan adja ki?", "done", "3 szoba + az egész ház (egyben is kivehető)", { icon: "overview" }),
  setupIt("capacity", "Férőhely", "miss", "0/3 szobának van férőhelye", { icon: "account" }),
  setupIt("pricing", "Árak", "part", "1/3 szobának van ára", { icon: "pricing" }),
  setupIt("calendar", "Naptár-összekötés", "miss", "Még nem mondta meg, hol hirdet még", { icon: "bookings", lock: { why: "Előbb az árak — a foglalás összeget mond.", first: "pricing" } }),
  setupIt("gallery", "Fotók", "opt", "9 bemutató kép · ha szeretné, feltölthet sajátot", { group: "page", icon: "photos" }),
  setupIt("location", "Térkép, megközelítés", "done", "A térkép ezt mutatja: Béke utca 55", { group: "page", icon: "pin" }),
];
const SETUP_GUEST = "A vendég még nem látja, hány fő fér el.";

async function shoot(
  tab: string,
  outPath: string,
  topic?: string,
  moduleSettingsHtml?: string,
  scrollTo?: string,
  /** Webcím tab fixture — adminDashboard renders the domain section from these. */
  domain?: DomainAdminData,
  /** Which cadence the Modulok tab is shot in (see subscriptionAnnualFixture). */
  sub: typeof subscriptionFixture | typeof subscriptionAnnualFixture = subscriptionFixture,
  /** Module view override — the pricing shots need OWNED modules to show a price. */
  mods: typeof modules = modules,
  /** Multilang card fixture — the ADR-0128 tier card is shot from this. */
  multilang?: MultilangAdminData,
  /** Element capture with the card's sticky price bar unpinned (see below). */
  viewportAt?: string,
  /** ADR-0198: a szoba-szerkesztő felugrója `:target`-tel nyílik (nulla JS), tehát a
   *  KÉP is a valódi úton készül — a horgonnyal együtt töltjük be a lapot. */
  hash?: string,
  /** season-datepicker: CLICK this control first (the real way the owner opens the
   *  calendar), and shoot only if `mustShow` then really is visible — a picker that
   *  does not open fails loudly instead of giving a picture of a closed form. */
  clickFirst?: { click: string; mustShow: string },
  /** ADR-0251: the Webcím tab's view state (the review step is shot from this). */
  domainView?: import("../src/server/adminViews.js").DomainViewState,
  /** ADR-XXXX: an open connection of an existing domain (the Webcím tab then shows the thread). */
  ownConnect?: import("../src/server/adminViews.js").OwnConnectView,
): Promise<void> {
  let html = adminDashboard(session, content, {
    ...(multilang ? { multilang } : {}),
    // ADR-0429: the overview strip and the Modulok tiles are on these pictures, as on the real admin.
    ...(tab === "attekintes" ? { setupStrip: overviewSetupStrip({ lang: LANG, items: SETUP_ITEMS, next: SETUP_ITEMS[1]!, guestLine: SETUP_GUEST }) } : {}),
    ...(tab === "modulok" && !moduleSettingsHtml ? { setupTiles: setupTilesSection({ lang: LANG, items: SETUP_ITEMS, guestLine: SETUP_GUEST }) } : {}),
    // ADR-0472: the Fotók picture shows the „Mozgó nyitókép” card the entry walks through —
    // switched ON, the cover as a still (no preview map: a KB picture must be the same on every
    // run, a moving canvas would not be).
    ...(tab === "fotok"
      ? { heroMotion: { kind: "on" as const, wanted: true, cover: content.photos?.[0]?.url ?? "", preview: null, skip: null } }
      : {}),
    tab,
    modules: mods,
    siteUrl: "https://nyugalom-vendeghaz.citoviso.com",
    previewToken: "demo",
    units,
    // ADR-0224: the frame (slug line, subscription card) is on EVERY capture.
    // ⛔ ADR-0220: the card says „még N nap" / „K. hónap" and the message dates say
    // „ma" — all relative to NOW. A pinned clock keeps the same commit → the same picture.
    now: new Date("2026-09-23T10:00:00+02:00"),
    siteSlug: "nyugalom-vendeghaz",
    subSummary: sub.billingPeriod === "annual" ? subSummaryAnnualFixture : subSummaryFixture,
    ...(tab === "attekintes" ? { overview: overviewFixture } : {}),
    ...(moduleSettingsHtml ? { moduleSettingsHtml } : {}),
    ...(tab === "sugo" ? { help: helpFixture(topic) } : {}),
    // ADR-0084: the two document/message tabs need their own fixtures, and the
    // unread badge must show on EVERY capture — it lives in the nav, not the tab.
    ...(tab === "modulok" ? { subscription: sub } : {}),
    // Az Áttekintés súgója a „kifizette, de üres" teendő-sorról is beszél, ezért a
    // KÉPNEK tartalmaznia kell egyet — különben a szöveg olyasmit magyaráz, amit a
    // saját képe nem mutat (ez a hibaosztály vitte el a lapozós súgó-képet is).
    // Az előfizetés is kell hozzá: a sor a fiók ütemében árazza a modult.
    // ⚠️ `rooms`, mert a fixtúra-vendégház ÉPP EZT birtokolja (OWNED_IN_SHOT) ÉS
    // üresíthető. Egy nem-birtokolt modul (pl. poi) üres listát adott volna, és a
    // kép változatlan maradt volna — mérve: 0 px magasság-növekmény, miközben a
    // szöveg már a sorról beszélt.
    ...(tab === "attekintes"
      ? { subscription: sub, paidEmpty: mods.modules.filter((m) => m.id === "rooms") }
      : {}),
    ...(tab === "dokumentumok" ? { documents: documentsFixture } : {}),
    ...(tab === "uzenetek" ? { messages: messagesFixture } : {}),
    ...(tab === "fiok"
        ? { legal: legalFixture, zone: { timeZone: "Europe/Budapest", country: "HU", countryDefault: "Europe/Budapest" } }
        : {}),
    // ADR-0226: a mentett kártya + a következő terhelés összege a subscription
    // kártya szabályából (egy szám, egy forrás) — a fixtúra-vendégház Visa-kártyája.
    ...(tab === "penztarca" ? { wallet: walletFixture, subscription: sub } : {}),
    ...(domain ? { domain, domainView: domainView ?? {} } : {}),
    ...(ownConnect ? { ownConnect } : {}),
    ...(tab === "forgalom" ? { traffic: trafficFixture } : {}),
    // ⛔ 2026-09-09, tudásbázis-őr lelete: a Foglalások fül képe eddig KÉZI capture volt,
    // valós teszt-tenant adataival a képre égve — és mivel semmilyen generátor nem
    // érintette, egy UI-változás SOSEM frissítette (az ADR-0114 csíkos napja már úgy
    // került a szövegbe, hogy a képen nem is látszott). ⚠️ Fixture NÉLKÜL ez a fül az
    // ÜRES állapotot fotózza („a foglalások akkor jelennek meg…"), mert a shot-tenanthoz
    // nincs bekapcsolt Foglalás modul — mérve, az első két próbálkozásomon.
    ...(tab === "foglalasok" ? { bookings: bookingsFixture } : {}),
    ...(tab === "kinezet" ? { look: lookFixture, lookNow: { n: 1, count: LOOK_PLANS.length } } : {}),
    // ADR-0241: the Elérhetőség tab — an invented guesthouse's public contact facts. The
    // map key is blank on purpose: pinNetwork refuses Google anyway, and the picture is
    // the phone/e-mail card (element capture below), which needs no map.
    ...(tab === "elerhetoseg"
      ? {
          contact: {
            facts: { address: "Szőlőhegy utca 12, Balatongyörök", phone: "+36 30 123 4567", email: "info@nyugalom-vendeghaz.hu", geo: { lat: 46.7506, lon: 17.3499 } },
            mapsKey: "",
          },
        }
      : {}),
    unreadMessages: messagesFixture.unread,
  })
    // Design core + fixture photos straight off disk instead of through the server.
    .replaceAll('href="/assets/', `href="${pathToFileURL(path.join(ROOT, "public/assets")).href}/`)
    .replaceAll('src="/assets/', `src="${pathToFileURL(path.join(ROOT, "public/assets")).href}/`);
  if (tab === "kinezet") html = lookFrames(html);
  if (await beginShot(html, outPath, { fn: "shoot", tab, topic, scrollTo, viewportAt, hash, clickFirst })) return;
  const file = path.join(tmp, `${tab}-${topic ?? "x"}-${path.basename(outPath, ".png")}.html`);
  await writeFile(file, html, "utf8");
  await page.goto(pathToFileURL(file).href + (hash ?? ""));
  await page.waitForTimeout(300);
  if (clickFirst) {
    await page.locator(clickFirst.click).first().click();
    await page.mouse.move(0, 0); // no hover highlight left on a day of the picture
    if (!(await page.locator(clickFirst.mustShow).first().isVisible()))
      throw new Error(`kb-shot: a(z) ${clickFirst.click} kattintás után ${clickFirst.mustShow} nem látszik`);
  }
  // A guide image must show what its entry describes — when the subject sits
  // below the fold (the room card's amenity picker), capture THAT element:
  // deterministic, no scroll-timing races.
  // ⚠️ STICKY ELEM MELLETT AZ ELEM-CAPTURE HAZUDIK (2026-09-13): a Többnyelvű kártya
  // mobil ár-sávja `position:sticky;bottom:0`, és egy nála magasabb elem capture-jén a
  // capture aljára tapad — vagyis a kép KÖZEPÉRE, a nyelv-rácsot átvágva, ahol a
  // valóságban soha nincs. Görgetés + viewport-kép sem jó (mérve: a kártya teteje kilóg,
  // az alsó fül-nav elviszi a kép harmadát). A hű megoldás: elem-capture a TELJES
  // kártyáról, a sáv pinelése feloldva — így az a kártya alján, a természetes helyén
  // jelenik meg, a tapadást pedig az entry szövege mondja el.
  if (viewportAt) {
    await mkdir(path.dirname(outPath), { recursive: true });
    await page.addStyleTag({
      content: ".adm-bnav{display:none !important}.adm-mlbar{position:static !important;margin:0 0 14px !important}",
    });
    await snap(page.locator(viewportAt).first(), outPath);
    console.log(`  ✓ ${path.relative(ROOT, outPath)} (elem, sticky feloldva: ${viewportAt})`);
    return;
  }
  if (scrollTo) {
    await mkdir(path.dirname(outPath), { recursive: true });
    // The phone layout pins the tab bar to the bottom of the viewport (.adm-bnav),
    // and it lies ON TOP of an element capture — on the legal panel it covered the
    // two links the guide points at. Hide it for the shot only; the panel itself is
    // captured exactly as it renders.
    await page.addStyleTag({ content: ".adm-bnav{display:none !important}" });
    await snap(page.locator(scrollTo).first(), outPath);
    console.log(`  ✓ ${path.relative(ROOT, outPath)} (elem: ${scrollTo})`);
    return;
  }
  await mkdir(path.dirname(outPath), { recursive: true });
  // Viewport shot, NOT fullPage: a full-page capture paints the fixed bottom nav
  // mid-image, and the guide should show what the owner first sees on the tab.
  await snap(page, outPath);
  console.log(`  ✓ ${path.relative(ROOT, outPath)}`);
}

for (const [tab, entryId] of TAB_TO_ENTRY) {
  await shoot(
    tab,
    path.join(ROOT, "kb/entries", entryId, "assets", LANG, "screen.png"),
    undefined,
    undefined,
    // ⛔ Az Áttekintés KÁRTYÁT lőjük, nem a viewportot: a „kifizette, de üres" teendő-sor
    // magasabb a többinél (ár + magyarázat + két gomb), és 390×844-en a fix alsó navigáció
    // GLIFÁK KÖZEPÉN vágta ketté — a magyarázó mondat és MINDKÉT gomb lemaradt a képről,
    // miközben a szócikk épp azokon vezeti végig a tulajt (tudásbázis-őr verdikt,
    // 2026-09-21: „a kép nem mutatja, amit a szöveg magyaráz").
    // ⚠️ `.adm-card` — MÉRT kompromisszum, nem hanyagság. A 390×844 viewport a
    // „kifizette, de üres" sort glifák közepén vágta ketté (a magyarázat és mindkét
    // gomb lemaradt). A befoglaló `.adm-main__inner` visszahozná a lap fejlécét is, de
    // MÉRVE 2344 px magas — a szkript saját szabálya szerint 2000 px fölött a kép a
    // telefonos súgóban olvashatatlan. A kártya 1644 px, és a szakasz tárgya — a teljes
    // teendő-sor — hiánytalanul rajta van; a fejléc „Oldal megtekintése" gombját a
    // szócikk szövege helyezi el („a lap tetején lévő").
    entryId === "admin-overview" ? ".adm-ov" : undefined,
    undefined,
    // The modules guide is shot on an ANNUAL account so its picture shows the
    // per-module annual conversion and the annual summary it describes.
    entryId === "admin-modules" ? subscriptionAnnualFixture : subscriptionFixture,
    // Mindhárom modul-állapotot mutató entry a BIRTOKOLT készlettel: enélkül az
    // admin-subscription képén három tétel szerepelne a számlán, alatta pedig ÜRES
    // modul-lista, az Áttekintés csempéje meg „0 számlázott"-at írna. A fixture-
    // vendégház három modult vett meg — minden képnek ezt kell mondania.
    ["admin-modules", "admin-subscription", "admin-overview"].includes(entryId)
      ? modulesOwned
      : modules,
  );
}
// ADR-0241: the Elérhetőség guide shows the phone/e-mail card with its live
// "A honlapon így: …" line — the map above it is Google's, never in a KB picture.
await shoot("elerhetoseg", path.join(ROOT, "kb/entries/admin-contact/assets", LANG, "telefon-email.png"), undefined, undefined, "#ct_card");
// tervvaltas E: the Kinézet guide's confirmation step — the sheet the owner meets after „Ezt választom”.
lookFixture = { ...lookFixture, confirm: 2 };
await shoot("kinezet", path.join(ROOT, "kb/entries/admin-look/assets", LANG, "megerosites.png"), undefined, undefined, ".pls-sheet__box");
lookFixture = { ...lookFixture, confirm: null };
// Két KIS kép az admin-modules ÁRAZÁS szakaszához. A fül-képe az ELSŐ képernyőt
// mutatja, az árcímke és a végösszeg viszont jóval a hajtás alatt van — a szöveg
// különben olyasmiről beszélne, amit a saját képe nem mutat meg.
// ⚠️ Az egész kártya capture-je 2000 px fölé nőtt (12 modul-sor): egy ilyen kép a
// telefonos súgóban olvashatatlan. Két szűk elem-capture helyette, éves fiókkal.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries/admin-modules/assets", LANG, "arcimke.png"),
  undefined,
  undefined,
  ".adm-mine__row",
  undefined,
  subscriptionAnnualFixture,
  modulesOwned,
);
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries/admin-modules/assets", LANG, "arak.png"),
  undefined,
  undefined,
  ".adm-sumbar",
  undefined,
  subscriptionAnnualFixture,
  modulesOwned,
);
// ADR-0426: the „Látható / Nem látható" switch — the owned list with ONE module hidden
// (the gallery), so the picture shows both switch states and the hidden row's own sentence.
// Element capture on the list only (`.adm-mine`): the whole card is past 2000 px (see above).
// ⚠️ The supersession is re-derived HERE (tudásbázis-őr FLAG, 2026-11-05): modulesOwned owns
// booking but leaves enquiry un-superseded, so the shot showed a „Mindig látszik" enquiry next
// to a live booking — a state getTenantModules never returns. Real: enquiry is replaced.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries/admin-modules/assets", LANG, "lathatosag.png"),
  undefined,
  undefined,
  ".adm-mine",
  undefined,
  subscriptionAnnualFixture,
  modulesOwned
    ? {
        ...modulesOwned,
        modules: modulesOwned.modules.map((m) =>
          m.id === "gallery" ? { ...m, hidden: true } : m.id === "enquiry" ? { ...m, supersededBy: "booking" } : m,
        ),
      }
    : null,
);
// ADR-0128 / tudásbázis-őr lelete (2026-09-13): a Többnyelvű kártya három sávra épült át
// (sáv-dobozok, régió-fejlécek zászlós csempékkel, sapka-sor, tapadó mobil ár-sáv), az
// entry viszont NULLA képet viselt — pont annál a vásárlásnál, ami 30 000 Ft-ig mér. A
// kép ELEM-capture a kártyára (`#tobbnyelvu`): a viewport-kép a modul-kapcsolók listáját
// fotózná, a kártya ugyanis a fül alján ül.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-multilang", "assets", LANG, "screen.png"),
  undefined,
  undefined,
  undefined,
  undefined,
  subscriptionFixture,
  modules,
  {
    // MÉG NEM VETT állapot: ezt írja le az entry 1-2. lépése (sáv-választás + pipálás).
    // A `multilangCatalogView` a VALÓDI katalógusból épít (29 nyelv, régiók, sávok) —
    // fixture-be másolt nyelvlista némán elavulna a következő bővítésnél.
    ...multilangCatalogView(LANG, "hu"),
    price: 14900,
    count: 3,
    primaryLangName: "magyar",
    state: null,
    generating: false,
    failedError: null,
    langUrls: [],
  },
  "#tobbnyelvu",
);
// ADR-0045 §J.24/§J.26: the domain entry describes the highest-stakes self-serve
// flow the tenant has (real money) and had NO image at all. The suggestion list is
// the step the entry opens with, so that is what the guide shows — rendered from the
// real view via adminDashboard's own domain opts, no view change needed.
// ADR-0251: the FULL current shape (scripts/ is not type-checked — the old fixture
// still carried priceYearly and no `eligible`, so the tab silently rendered its
// "not eligible" branch). All four availability states on one image.
const domainFixture: DomainAdminData = {
  currentHost: "nyugalom-vendeghaz.citoviso.com",
  customDomain: null,
  status: "none",
  error: null,
  failedDomain: null,
  money: null,
  moneyAmount: null,
  activeDomain: null,
  progress: null,
  suggestions: [
    { domain: "nyugalomvendeghaz.hu", availability: "free" },
    { domain: "nyugalom-vendeghaz.hu", availability: "free" },
    { domain: "nyugalomvendeghaz.com", availability: "taken" },
    { domain: "nyugalomvendeghaz.eu", availability: "unknown" },
  ],
  priceMonthly: 1000,
  feeByDomain: { "nyugalomvendeghaz.hu": 1000, "nyugalom-vendeghaz.hu": 1000, "nyugalomvendeghaz.com": 1200, "nyugalomvendeghaz.eu": 1200 },
  feeRange: { min: 1000, max: 1200 },
  listFeeByDomain: { "nyugalomvendeghaz.hu": 1000, "nyugalom-vendeghaz.hu": 1000, "nyugalomvendeghaz.com": 1200, "nyugalomvendeghaz.eu": 1200 },
  listFeeRange: { min: 1000, max: 1200 },
  packageContent: false,
  offeredTlds: [".hu", ".eu", ".com"],
  eligible: true,
  minPackageMonthly: 7000,
  currency: "HUF",
  commitmentMonths: 12,
  mockMode: false,
};
await shoot(
  "webcim",
  path.join(ROOT, "kb/entries", "admin-domain", "assets", LANG, "screen.png"),
  undefined,
  undefined,
  // Element shot: a viewport capture cuts off the "Tovább" button and two of the
  // three availability states — the very things the entry's step 1 instructs on.
  ".adm-card",
  domainFixture,
);
// ADR-0251: the review step — the entry's promise ("only charged once the name is
// yours") lives on THIS screen, so the entry shows it, not only step 1.
await shoot(
  "webcim",
  path.join(ROOT, "kb/entries", "admin-domain", "assets", LANG, "review.png"),
  undefined,
  undefined,
  ".adm-card",
  domainFixture,
  undefined, undefined, undefined, undefined, undefined, undefined,
  { picked: "nyugalomvendeghaz.hu", pickedAvailability: "free" },
);
// ADR-XXXX: connecting an existing domain — the thread waiting for the provider login (the
// entry's „Ha már van saját domainem” part walks through exactly this card).
{
  const at = new Date("2026-12-01T09:12:00Z");
  await shoot(
    "webcim",
    path.join(ROOT, "kb/entries", "admin-domain", "assets", LANG, "own-connect.png"),
    undefined,
    undefined,
    ".adm-card",
    domainFixture,
    undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    {
      c: {
        id: "00000000-0000-4000-8000-00000000dc01", tenantId: "t", siteId: "s", domain: "nyugalomvendeghaz.hu",
        status: "awaiting_access", provider: "Rackhost", mail: "Rackhost", hadSite: true, hasLogin: false, hasCode: false,
        credGivenAt: null, credClearedAt: null, verifyingSince: null, dnsOkAt: null, liveAt: null, createdAt: at,
        platformHost: "nyugalom-vendeghaz.citoviso.com",
      },
      thread: [
        { id: "1", author: "system", via: "ui", body: '§{"t":"Megrendelés: {domain} átkötése","v":{"domain":"nyugalomvendeghaz.hu"}}', at },
        {
          id: "2", author: "colleague", via: "ui", at,
          body: '§{"t":"Jó napot! Én viszem végig ennek a címnek az átkötését: {domain}. A szolgáltatója: {provider}; ehhez a szolgáltatói belépésére lesz szükségem. Kérem, a „Belépés” dobozban adja meg — e-mailben ne küldje.","v":{"domain":"nyugalomvendeghaz.hu","provider":"Rackhost"}}',
        },
      ],
      flash: null,
    },
  );
}
// Elem-fotó: a viewport-kép a hajtásnál elvágja az arány-mondatot és a
// hoszt-bontást — pont azt a kettőt, amit az entry elmagyaráz.
await shoot(
  "forgalom",
  path.join(ROOT, "kb/entries", "admin-traffic", "assets", LANG, "screen.png"),
  undefined,
  undefined,
  ".adm-card",
);
for (const entryId of MODULE_SHOT_ENTRIES) {
  await shoot(
    "modulok",
    path.join(ROOT, "kb/entries", entryId, "assets", LANG, "screen.png"),
    undefined,
    moduleShotHtml(entryId),
    // A foglalás-entry TÖRZSE a naptárról szól (csukható fejléc, jelvény, nap-fajták,
    // jelmagyarázat) — az viszont a hajtás ALATT van, tehát a viewport-kép semmit nem
    // mutatna belőle (tudásbázis-őr, 2026-09-08). Az elem-capture a naptár-kártyát viszi.
    entryId === "admin-modules-booking"
      ? "details#cit-naptar"
      : // ADR-0198: a szoba-entry TÁRGYA a kártyarács, az pedig a 390×844 viewport
        // HAJTÁSA ALATT kezdődik (a modul-fejléc és a magyarázó sáv fölötte ül) —
        // mérve: a viewport-képen egyetlen szoba-kártya sem látszott egészben.
        entryId === "admin-modules-rooms"
        ? ".rs-wrap"
        : // The entry's subject is the review LIST; the Google card sits above it and
          // filled the whole viewport — measured: not one review card in the first shot.
          entryId === "admin-modules-reviews"
          ? ".rv-inbox"
          : // 0074: the pricing entry explains the YEAR STRIP and the season's edit/order
            // controls — both sit below the 390×844 fold, so the whole first unit card goes.
            entryId === "admin-modules-pricing"
            ? ".adm-card:has([data-strip])"
            : undefined,
  );
}
// ADR-0429: the first-login setup walk (full screen) — a 3-room panzió in the middle of it:
// "Hogyan adja ki?" done, the capacity asked per room, the dependants locked with their reason.
{
  const items = SETUP_ITEMS;

  const html = adminFullscreenPage(
    "Beállítás",
    setupWizardPage({
      lang: LANG,
      items,
      step: {
        topicId: "capacity", topicTitle: "Férőhely", index: 0, count: 3, question: "Hány fő fér el: Deluxe Queen szoba?",
        lead: "Az ágyak alapján — pótággyal együtt, ha van.",
        fieldsHtml: '<label class="sw-field"><span>Férőhely (fő)</span><input type="number" name="cap" value="2"></label>',
        kb: "admin-modules-rooms", st: "miss", backLabel: "Vissza: Hogyan adja ki?", pageHref: null, pageLabel: null, last: false, upload: false,
      },
      error: null,
      notice: null,
      preview: "",
      guestLine: "",
    }),
    LANG,
  );
  await shootConsole(html, path.join(ROOT, "kb/entries", "admin-setup-wizard", "assets", LANG, "screen.png"));
}
// ADR-0380: the guided booking setup page — the checklist (done sections with their
// answers, the open one with its questions) and the Segítő opened from the bottom bar.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-booking-setup", "assets", LANG, "screen.png"),
  undefined,
  bookingSetupHtml,
  ".bs-main",
  undefined, undefined, undefined, undefined, undefined, undefined,
  // the real way: the owner taps the section with the missing question
  { click: '.bs-sec[data-s="guest"] .bs-sh', mustShow: '.bs-sec[data-s="guest"].is-open [data-q="tax"]' },
);
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-booking-setup", "assets", LANG, "segito.png"),
  undefined,
  bookingSetupHtml,
  ".bs-chat",
  undefined, undefined, undefined, undefined, undefined, undefined,
  { click: "[data-ask]", mustShow: ".bs-chat.is-open" },
);
// ADR-0208 ⑥.2: the pricing entry's "ha szándékosan nem ad meg árat" section is about
// ONE card — the state line and the box — and both sit below the 390×844 fold of the
// screen shot above. The element capture carries them.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-modules-pricing", "assets", LANG, "nincs-ar.png"),
  undefined,
  moduleShotHtml("admin-modules-pricing"),
  "#ar-u2",
);
// ADR-0378: the "Ellátás" table — the last card of the screen, far below the fold.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-modules-pricing", "assets", LANG, "ellatas.png"),
  undefined,
  moduleShotHtml("admin-modules-pricing"),
  "#ellatas",
);
// Approved plan pricing-rooms-link (2026-09-25): the rooms button sits in the note ABOVE
// the first card — outside both captures above — and the guide's sentence about it
// ("Szobák, apartmanok szerkesztése") needs its own picture.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-modules-pricing", "assets", LANG, "szobak-gomb.png"),
  undefined,
  moduleShotHtml("admin-modules-pricing"),
  ".mcfg-note--act",
);
// Approved plan season-datepicker (2026-09-27): the guide walks the owner through the
// calendar that opens on „Kezdete”, and the one-year calendar under the year strip —
// both open on a click, so both are shot the real way: click, then capture.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-modules-pricing", "assets", LANG, "naptar.png"),
  undefined,
  moduleShotHtml("admin-modules-pricing"),
  ".adm-card:has([data-strip]) .price-new",
  undefined, undefined, undefined, undefined, undefined, undefined,
  { click: '.adm-card:has([data-strip]) [data-sadd] [data-sdp="from"]', mustShow: ".adm-card:has([data-strip]) [data-sadd] [data-scal]" },
);
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-modules-pricing", "assets", LANG, "ev-naptar.png"),
  undefined,
  moduleShotHtml("admin-modules-pricing"),
  ".season-block:has([data-ycal]:not([hidden]))",
  undefined, undefined, undefined, undefined, undefined, undefined,
  { click: ".season-block .ys-days > summary", mustShow: ".season-block [data-ycal]" },
);
// …and the mirror on the rooms screen: the note with the way back to pricing.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-modules-rooms", "assets", LANG, "arak-gomb.png"),
  undefined,
  moduleShotHtml("admin-modules-rooms"),
  ".mcfg-note--act",
);
// ADR-0094 ②: the settlement page (approved plan B) — the SAME representative
// numbers the frozen plan mock uses (12/5/7 months, 8 000 floor, 20 000 buyout),
// so the guide image and the contract tell one story.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-settlement", "assets", LANG, "screen.png"),
  undefined,
  domainSettlementSection(
    {
      domainName: "nyugalomvendeghaz.hu",
      monthsTotal: 12,
      monthsElapsed: 5,
      monthsRemaining: 7,
      penaltyBase: 8000,
      penaltyTotal: 56000,
      buyoutPrice: 20000,
      accessEndDate: "2026-09-28",
      done: null,
      error: null,
    },
    LANG,
  ),
);
// ADR-0198 — a szoba-entry MÁSODIK képe: a megnyitott szerkesztő „Képek" füle, mert a
// szócikk törzse a borítóképről, a feltöltésről és a közös képtárról szól, az pedig a
// rácsról készült képen egyáltalán nem látszik (a felugró alapból csukva van).
// A felugró `:target`-tel nyílik → a kép a VALÓDI úton készül, a horgonnyal.
await shoot(
  "modulok",
  path.join(ROOT, "kb/entries", "admin-modules-rooms", "assets", LANG, "picker.png"),
  undefined,
  moduleShotHtml("admin-modules-rooms"),
  // ⚠️ A felugróból HÁROM van a lapon (egy egységenként), és csak a megcélzott
  // látszik — a puszta `.rs-pop` az ELSŐT (a rejtettet) fogná meg, és a kép 30 mp
  // után némán elhasalna.
  "#szoba-u1 .rs-pop",
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  "#szoba-u1",
);
// Verification-only shots (mobile nav with the Súgó tab + an open guide) — CWD.
await shoot("sugo", path.join(process.cwd(), "kb-shot-sugo-list.png"));
await shoot(
  "fiok",
  path.join(ROOT, "kb/entries", "admin-legal", "assets", LANG, "screen.png"),
  undefined,
  undefined,
  "#jogi-adatok",
);

await shoot("sugo", path.join(process.cwd(), "kb-shot-sugo-open.png"), "admin-photos");

// ── Operator console screens (ADR-0045/e) ───────────────────────────────────
// The console views are pure functions too — representative fixtures, no DB, no
// login. Hungarian only: operator guides do not translate (the console renders
// Hungarian; widen when the console gets language packs).

const fc = (
  prospects: number,
  sent: number,
  opened: number,
  returned: number,
  moduleTouched: number,
  orderIntent: number,
  converted: number,
): FunnelCounts => ({
  prospects,
  sent,
  opened,
  returned,
  moduleTouched,
  orderIntent,
  converted,
  unsubscribed: 0,
  openedOfSent: opened,
  orderIntentOfSent: orderIntent,
});
const funnel: FunnelReport = {
  total: fc(24, 20, 11, 5, 4, 2, 1),
  segments: [
    { segment: "nincs_honlap", ...fc(14, 12, 8, 4, 3, 2, 1) },
    { segment: "elavult_honlap", ...fc(10, 8, 3, 1, 1, 0, 0) },
  ] as unknown as FunnelReport["segments"],
  leadTotals: { players: 419, leads: 111, mocks: 30, approved: 9 },
};

const leadRow = (
  id: string,
  name: string,
  qualification: string,
  city: string,
  photos: number,
  contact: string,
  artifact: { id: string; status: string } | null,
): LeadListRow => ({
  id,
  name,
  qualification,
  matchConfidence: 0.92,
  region: "keszthely",
  regionLabel: "Keszthely és környéke",
  regionKnown: true,
  country: "HU",
  city,
  photos,
  streetView: true,
  material: photos + 1,
  contact,
  lifecycle: "qualified",
  mockArtifact: artifact,
  outreachSentAt: artifact?.status === "approved" ? "2026-08-20T09:00:00Z" : null,
  outreachChannels: artifact?.status === "approved" ? ["email"] : [],
  // A FELMÉRVE oszlop a lista rendezésének alapja („legutóbb felmért elöl"), ezért a
  // fixture NEM adhat minden sorra azonos dátumot: a képen épp az a bizonyítandó, hogy
  // a sorrend látszik. Az id-ből származtatjuk, hogy stabil legyen (se Date.now, se
  // véletlen — a kép reprodukálható), és mégis szóródjon.
  surveyedAt: `2026-09-${String(4 + (id.charCodeAt(id.length - 1) % 9)).padStart(2, "0")}T08:00:00Z`,
});
const leadRows: LeadListRow[] = [
  leadRow("l1", "Nyugalom Vendégház", "no_site", "Keszthely", 11, "email", {
    id: "a1",
    status: "approved",
  }),
  leadRow("l2", "Fenyves Apartman", "no_site", "Hévíz", 6, "email", {
    id: "a2",
    status: "generated",
  }),
  leadRow("l3", "Borostyán Panzió", "outdated", "Gyenesdiás", 4, "sms", null),
];
// A wider stock for the LIST shot: a 3-row fixture proves nothing about a list that shows
// EVERY record in one scrolling table (ADR-0188) — the shot has to look like the real thing
// the entry talks about (tudásbázis-őr, 2026-09-11).
const leadRowsPaged: LeadListRow[] = Array.from({ length: 64 }, (_, i) =>
  leadRow(
    `lp${i}`,
    ["Nyugalom Vendégház", "Fenyves Apartman", "Borostyán Panzió", "Tópart Villa"][i % 4]!,
    i % 3 === 2 ? "outdated" : "no_site",
    ["Keszthely", "Hévíz", "Gyenesdiás", "Vonyarcvashegy"][i % 4]!,
    i % 5,
    ["email", "sms", "voice"][i % 3]!,
    i % 7 === 0 ? { id: `ap${i}`, status: "approved" } : null,
  ),
).map((r, i): LeadListRow => {
  // ADR-0386: a few CLIENT rows, so the shot shows the badge under the name and the filter
  // row's counts are not all zero — a trial (plenty of days, one confirmed booking), a trial
  // about to end with a request the owner has not answered, a subscriber, a lapsed trial.
  const client =
    i === 0 ? { kind: "trial" as const, daysLeft: 9, bookingTotal: 1, bookingPending: 0 }
    : i === 1 ? { kind: "trial" as const, daysLeft: 2, bookingTotal: 1, bookingPending: 1 }
    : i === 4 ? { kind: "paid" as const, daysLeft: null, bookingTotal: 3, bookingPending: 0 }
    : i === 6 ? { kind: "lapsed" as const, daysLeft: -5, bookingTotal: 0, bookingPending: 0 }
    : null;
  return client ? { ...r, client } : r;
});

const leadDetail: LeadDetail = {
  id: "l1",
  name: "Nyugalom Vendégház",
  qualification: "no_site",
  lifecycle: "qualified",
  matchConfidence: 0.92,
  address: "Keszthely, Fő út 12.",
  region: "keszthely",
  raw: {
    country: "HU",
    city: "Keszthely",
    phone: "+36 30 123 4567",
    email: "info@example.com",
  },
  provenance: [
    { field: "name", value: "Nyugalom Vendégház", source: "google_places", confidence: 0.95 },
    { field: "phone", value: "+36 30 123 4567", source: "web_search", confidence: 0.8 },
  ],
  artifacts: [
    {
      id: "a1",
      status: "approved",
      path: "sites/mock/a1/index.html",
      // Representative generation snapshot so the KB shot shows the copy panel
      // AND the "Honnan tudjuk?" source panel (ADR-0106 ⑥) as the operator sees them.
      inputs: {
        template: "fullbleed-glass",
        lang: "hu",
        recipe: {
          sections: [
            { kind: "hero", copy: { lead: "Medence és szauna a csendes kertben" } },
          ],
        },
        siteData: {
          tagline: "Keszthely szívében, mégis nyugalomban",
          intro:
            "A Nyugalom Vendégház zárt kertjében medence és szauna várja a pihenni vágyókat. " +
            "A vendégek visszatérően dicsérik a házigazda kedvességét.",
          highlights: ["Kültéri medence", "Szauna", "Zárt parkoló"],
        },
        marketFactsNamed: ["Medence", "Szauna", "Zárt parkoló"],
        marketMissed: ["kerti grillező"],
        marketAmenityTotal: 6,
        factUnsourced: [],
        sourcePanel: {
          portals: [{ host: "szallasok.hu", band: "high", amenities: 18, photos: 9, descChars: 1240 }],
          guestReviews: { count: 4, sources: ["google_places"] },
          ownerIntro: false,
          photosByProvenance: { portal: 9, places: 3 },
          facts: [
            {
              label: "medence",
              source: "szallasok.hu",
              quote: "a kertben medence és szauna várja vendégeinket",
            },
            {
              label: "szauna",
              source: "szallasok.hu",
              quote: "a kertben medence és szauna várja vendégeinket",
            },
            {
              label: "házigazda kedvessége",
              source: "google_places",
              quote: "a házigazda kedvessége tette igazán különlegessé az ott töltött hétvégét",
            },
            { label: "zárt parkoló", source: "szallasok.hu" },
          ],
        },
      },
      generatedAt: "2026-08-20T08:30:00Z",
      decisions: [
        {
          decision: "approve",
          notes: "Rendben, mehet.",
          decidedBy: "olaszferenc",
          decidedAt: "2026-08-20T09:00:00Z",
        },
      ],
    },
  ],
};

// ADR-0360 (pricing redesign): the fixture carries the per-ending table and the
// "domain as package content" switch — the guide shows the .hu inside the Ajánlott package.
const huPricing: PricingSnapshot = {
  region: "hu",
  currency: "HUF",
  baseMonthly: 3900,
  annualFreeMonths: 2,
  customDomainMonthly: 1000,
  domainMaxPriceEur: 15,
  domainMinCommitmentMonths: 12,
  domainMinPackageMonthly: 0,
  domainBuyoutPrice: 20000,
  pricingConfirmed: true,
  domainFreeInPackage: true,
  ownDomainOffered: true,
  tlds: [
    { tld: ".hu", offered: true, costNet: 1990, costCurrency: "HUF", costMeasuredAt: "2026-10-11T09:30:00.000Z", maxCost: 5000, monthlyFee: 1000, freeInPackage: true },
    { tld: ".eu", offered: false, costNet: 2499, costCurrency: "HUF", costMeasuredAt: "2026-10-11T09:30:00.000Z", maxCost: 5000, monthlyFee: 1000, freeInPackage: false },
  ],
  modulePrices: new Map(MODULE_CATALOG.map((m) => [m.id, m.priceMonthly] as [string, number])),
};
const globalPricing: PricingSnapshot = { ...huPricing, region: "global", currency: "EUR", baseMonthly: 10, customDomainMonthly: 2 };
const kbPackages = new Map([...seedAssignment(), ["domain", "ajanlott"]] as [string, "alap" | "ajanlott" | "teljes"][]);

const scrapeIdle = {
  running: false,
  regionId: null,
  cap: null,
  startedAt: null,
  finishedAt: new Date("2026-08-20T10:00:00Z"),
  exitCode: 0,
  log: ["[scrape] keszthely — 111 szereplő, 42 új lead", "[scrape] kész (exit 0)"],
};
// A futás-lista NÉGY történetet tud elmondani (fut · lefutott · megszakadt ·
// hibára futott), és a súgó mind a négyet magyarázza — ezért a KÉP is mutassa
// mindet. Egy csak-„completed" fixture olyan képet adna, amin a leírás fele nem
// látszik (§J: a súgó a valós gombfeliratokkal vezessen).
const scrapeRuns = [
  {
    id: "r0",
    regionLabel: "Balaton-Kelet",
    status: "running",
    startedAt: new Date("2026-08-21T06:40:00Z"),
    finishedAt: null,
    heartbeatAt: new Date("2026-08-21T06:47:30Z"),
    stats: {
      phase: 'Presence-check: verifying 13 "no own site" leads (domain-guess + geo-verify)…',
    },
    error: null,
  },
  {
    id: "r1",
    regionLabel: "Keszthely és környéke",
    status: "completed",
    startedAt: new Date("2026-08-20T09:00:00Z"),
    finishedAt: new Date("2026-08-20T10:00:00Z"),
    heartbeatAt: new Date("2026-08-20T10:00:00Z"),
    stats: { players: 111, leads: 42 },
    error: null,
  },
  {
    id: "r2",
    regionLabel: "Badacsony",
    status: "failed",
    startedAt: new Date("2026-08-19T08:49:59Z"),
    finishedAt: new Date("2026-08-19T08:52:53Z"),
    heartbeatAt: new Date("2026-08-19T08:52:00Z"),
    stats: { interrupted: true, phase: "Portál-adatlapok olvasása…" },
    // A szöveg SZÓ SZERINT az, amit a reaper ír (persist.ts) — az időpont is az
    // operátor óráján, mint a felette lévő „Indult" cella. Egy fixture, ami más
    // formátumot mutat, a súgóban HAMIS képet ad a termékről.
    error:
      "Megszakadt — A futás 2026. 08. 19. 10:52:00 óta nem adott életjelet, ezért nem fut " +
      "tovább. Ez akkor következik be, ha a folyamatot kívülről állítják le: a scrape a konzol " +
      "gyerekfolyamata, így a konzol újraindítása (deploy, összeomlás, szerver-újraindítás) " +
      "magával viszi. Utolsó fázis: Portál-adatlapok olvasása…",
  },
  {
    id: "r3",
    regionLabel: "Tihany",
    status: "failed",
    startedAt: new Date("2026-08-18T07:10:00Z"),
    finishedAt: new Date("2026-08-18T07:11:20Z"),
    heartbeatAt: new Date("2026-08-18T07:11:20Z"),
    stats: {},
    error: "Places API 403 PERMISSION_DENIED — a kulcs nem jogosult a Places hívásra.",
  },
];

const dupClusters = [
  {
    id: "c1",
    signals: ["phone", "proximity"],
    maxDistanceM: 120,
    pairs: [{ a: "l1", b: "l4" }],
    leads: [
      {
        id: "l1",
        name: "Nyugalom Vendégház",
        city: "Keszthely",
        qualification: "no_site",
        email: "info@example.com",
        phone: "+36 30 123 4567",
        website: null,
      },
      {
        id: "l4",
        name: "Nyugalom Apartman",
        city: "Keszthely",
        qualification: "no_site",
        email: null,
        phone: "+36 30 123 4567",
        website: null,
      },
    ],
  },
];

/**
 * Console page HTML → 390px viewport capture (same pipeline as the admin shots).
 *
 * Two ways to capture below the fold, because two entries need it:
 *  - `hash` — navigate to an anchor first (ADR-0106: the lead page's tab switcher
 *    activates the addressed tab, and the source panel lives on the mocks tab).
 *  - `scrollTo` — capture THAT element instead of the viewport. The pricing screen
 *    needs it: the module-sales switches sit under the price fields, so a viewport
 *    shot ends at the domain block and the guide image would show none of what its
 *    text describes (found by the tudásbázis-őr, 2026-09-07).
 */
async function shootConsole(
  html: string,
  outPath: string,
  hash?: string,
  scrollTo?: string,
  /**
   * KATTINTS erre a vezérlőre a KÉP ELŐTT — és a felvétel csak akkor készül el, ha a
   * felugró tényleg megnyílt.
   *
   * ⛔ MÉRT HIBA (2026-09-15): a `legend.png` a CSUKOTT sávot mutatta, és a teljes
   * oszlop-magyarázat némán kiesett a súgóból — miközben a képaláírás azt írja, hogy „a
   * jelmagyarázat kinyitva". A régi megoldás a SZERVER HTML-jében cserélt sztringet,
   * ami némán nem illeszkedett; a rákövetkező a DOM-on állított `open` attribútumot,
   * ami viszont a gomb megkerülésével hazudhat: egy elromlott nyitó-gomb mellett is
   * szép képet adott volna.
   *
   * ADR-0188 óta a jelmagyarázat FELUGRÓ, a nyitás pedig JS-t futtat — ezért a kép a
   * VALÓDI úton készül: rákattintunk a „?" gombra, mint az operátor. Ha a gomb nem nyit,
   * a felvétel HANGOSAN elhasal, nem üres képet ad.
   */
  clickToOpen?: string,
): Promise<void> {
  const patched = html
    .replaceAll('href="/assets/', `href="${pathToFileURL(path.join(ROOT, "public/assets")).href}/`)
    .replaceAll('src="/assets/', `src="${pathToFileURL(path.join(ROOT, "public/assets")).href}/`);
  if (await beginShot(patched, outPath, { fn: "shootConsole", hash, scrollTo, clickToOpen })) return;
  const file = path.join(tmp, `con-${path.basename(outPath, ".png")}.html`);
  await writeFile(file, patched, "utf8");
  // Optional #hash: the lead page's tab switcher activates the addressed tab,
  // and the shot scrolls the addressed element into view — the KB captures are
  // viewport-height, so without the scroll the panel below the fold is missed
  // (ADR-0106: the source panel lives on the mocks tab).
  await page.goto(pathToFileURL(file).href + (hash ?? ""));
  // Park the pointer: a previous click-to-open shot leaves it over the page, and the
  // next capture then shows a stray :hover state (underlined card text on mock.png).
  await page.mouse.move(0, 0);
  await page.waitForTimeout(300);
  if (clickToOpen) {
    const btn = page.locator(clickToOpen).first();
    if ((await btn.count()) === 0) {
      throw new Error(
        `kb-shot: a(z) "${clickToOpen}" nyitó-vezérlő NINCS a lapon a(z) ` +
          `${path.relative(ROOT, outPath)} felvételéhez — elavult szelektor?`,
      );
    }
    await btn.click();
    await page.waitForTimeout(250);
    // ⛔ A NÉMA KIHAGYÁS A HIBA MAGA: ha a kattintás nem nyitott, azt HANGOSAN mondjuk ki,
    // különben megint egy üres kép kerül a kézikönyvbe.
    if (scrollTo) {
      const shown = await page.locator(scrollTo).first().isVisible();
      if (!shown) {
        throw new Error(
          `kb-shot: a(z) "${clickToOpen}" kattintás UTÁN sem látszik a(z) "${scrollTo}" — ` +
            `a ${path.relative(ROOT, outPath)} üres lenne.`,
        );
      }
    }
    await page.waitForTimeout(150); // az elrendezés álljon be a nyitás után
  }
  await mkdir(path.dirname(outPath), { recursive: true });
  // ⛔ A VÉGTELEN ANIMÁCIÓ MEGÖLI AZ ELEM-FELVÉTELT. A konzolon több végtelen
  // `conPulse` fut (élő-jelző pötty, futó-jelzés); a Playwright elem-capture-je
  // stabil dobozt vár, ezért a mock-fül felvétele 30 s után „element is not
  // stable"-lel HALT MEG (mérve 2026-09-20, a mock-kártyák bevezetése után). A
  // mozgás kikapcsolása nem szépít: a kézikönyvbe úgyis állókép kerül.
  await page.addStyleTag({
    content: "*,*::before,*::after{animation:none !important;transition:none !important}",
  });
  // …és a KETYEGŐ időzítők is. A lead-lap egy `setInterval(tick, 1000)`-rel írja az
  // eltelt-idő számlálót (`data-cit-elapsed`), ami minden másodpercben megváltoztatja
  // a szöveget — az elem-capture ettől VÉGTELENSÉGIG „nem stabil"-t mér. A számláló
  // értéke egy kézikönyv-képen úgysem jelent semmit; a lap többi tartalma áll.
  await page.evaluate(`(() => {
    const top = setInterval(() => {}, 100000);
    for (let i = 0; i <= top; i++) { clearInterval(i); clearTimeout(i); }
  })()`);
  if (hash === "#ls-mocks") {
    // The source panel sits below the fold on the mocks tab — an ELEMENT shot
    // captures exactly the panel. The sticky topbar/tab-bar would overlay the
    // capture region mid-panel, so they are hidden for this one shot.
    await page.addStyleTag({ content: ".con-top,.con-ltabs__bar{visibility:hidden}" });
    await snap(page.locator("#sp-panel"), outPath);
  } else if (scrollTo) {
    // Ugyanaz a csapda, mint a #ls-mocks ágon: az elem-capture a lapot az elemhez
    // görgeti, és a TAPADÓ fejléc/fül-sáv ráúszik a felvételi területre. A legend.png-n
    // ez pont a két új sort (Felmérve, Terület) takarta el — vagyis a kép azt NEM
    // mutatta, amit az entry bizonyítékul hoz rá (tudásbázis-őr, 2026-09-14).
    await page.addStyleTag({ content: ".con-top,.con-ltabs__bar{visibility:hidden}" });
    // ⛔ A LEVÁGOTT ELŐNÉZET MINDIG A VÉGÉT VESZI EL. Ha a felvett elem SAJÁT MAGA görget
    // (a jelmagyarázat-felugró `max-height: 82vh`), az elem-capture csak a látható részt
    // veszi: mérve 16 sorból 8 került a képre — a kézikönyv így olyan képre hivatkozna,
    // amiről a fele hiányzik (`feedback_truncated_preview_hides_the_legal_end`).
    await page.addStyleTag({
      content: `${scrollTo}{max-height:none !important;overflow:visible !important}`,
    });
    await page.waitForTimeout(120);
    await snap(page.locator(scrollTo).first(), outPath);
    console.log(`  ✓ ${path.relative(ROOT, outPath)} (elem: ${scrollTo})`);
    return;
  } else {
    await snap(page, outPath);
  }
  console.log(`  ✓ ${path.relative(ROOT, outPath)}`);
}

const conOut = (entryId: string): string =>
  path.join(ROOT, "kb/entries", entryId, "assets", "hu", "screen.png");
// ADR-0215 / tudásbázis-őr lelete (2026-09-23): the offer page is the flow's main NEW
// screen — the owner types a price there — and the entry had no picture of it. Rendered
// from the REAL view (ownerOfferPage) with a price typed in, in its DEFAULT state (ADR-0267:
// „Mentsem az árlistába is?" unticked, „Csak erre a kérésre."); element shot of the price
// card, because the request card sits above it on a phone.
await shootConsole(
  ownerOfferPage(
    {
      outcome: "open",
      status: "pending",
      token: "kb-demo",
      lang: LANG,
      hostName: "Rózsa Vendégház",
      guestName: "Kiss Anna",
      guestPhone: "+36 30 555 1234",
      guestEmail: "kiss.anna@example.com",
      message: "Két felnőtt, esetleg kiságyat kérnénk. Mennyi lenne?",
      unitName: "Emeleti szoba",
      dateFrom: "2027-06-28",
      dateTo: "2027-07-03",
      nights: 5,
      guests: 2,
      currency: "HUF",
      unitMode: "per_night",
      known: [{ label: "Főszezon", nights: 2, perNight: 32000, from: "2027-07-01", to: "2027-07-03" }],
      missing: ["2027-06-28", "2027-06-29", "2027-06-30"],
      seasons: [{ label: "Főszezon", from: "07-01", to: "08-31", amount: 32000 }],
      today: "2026-09-23",
      expireHours: 48,
    },
    { amount: "26 000" },
  ),
  path.join(ROOT, "kb/entries", "admin-bookings", "assets", LANG, "offer.png"),
  undefined,
  "[data-offer-form]",
);
// Finance chips/hub counters (the dashboard is a hub since the 2026-08-23 redesign).
const finCounts = { docs: 12, open: 3, overdue: 1, partners: 7, aamYearNetHuf: 4_200_000, aamLimitHuf: 18_000_000, aamFxDocs: 0 };
// ADR-0102: the sales badge and the per-module switches must be VISIBLE in the guide
// images — captures taken with the defaults show the feature as if it did not exist,
// and the entry that describes it would point at a picture without it. The fixtures
// mirror the seed (the e-mail module is not sellable) plus a couple of live
// subscriptions, so the "N élő" chip that warns before switching a module off shows too.
const salesDisabled = new Set(["email"]);
const salesLive = new Map([
  ["booking", 3],
  ["gallery", 7],
]);
await shootConsole(
  dashboardPage({ r: funnel, scrapeRunning: false, operatorName: "Ferenc", fin: finCounts, sales: { on: 13, all: 14 }, stale: null, replies: { replies: [], open: 0, total: 0, checked: { sms: null, email: null } }, repliesQuery: { filter: "open", reply: null } }),
  conOut("console-dashboard"),
);
// The handbook's shot must show the list as the operator MEETS it: the default
// filter in force, so the named counts and the honest "Anyag: legalább 1" line are
// on the picture the entry refers to.
await shootConsole(
  leadsPage(buildLeadListResult(leadRowsPaged, defaultLeadQuery()), defaultLeadQuery()),
  conOut("console-leads"),
);
// ⛔ A LAPOZÓ-KÉP MEGSZŰNT (ADR-0188): nincs lapozó, tehát nincs mit lefotózni — és egy
// olyan képernyőelemről szóló kép, ami nem létezik, a kézikönyv legrosszabb fajta hazugsága.
// A jelmagyarázat a VALÓDI úton nyílik: rákattintunk a „?" gombra, és a FELUGRÓ DOBOZÁT
// vesszük (a `.con-legend` maga teljes képernyős, félig átlátszó háttér).
await shootConsole(
  leadsPage(buildLeadListResult(leadRowsPaged, defaultLeadQuery()), defaultLeadQuery()),
  path.join(ROOT, "kb/entries", "console-leads", "assets", "hu", "legend.png"),
  undefined,
  ".con-legend__box",
  "#leadLegendBtn",
);
await shootConsole(leadPage(leadDetail), conOut("console-lead"));
// The "Honnan tudjuk?" source panel (ADR-0106 ⑥) sits on the mocks tab — its own
// capture, referenced by the entry's dedicated section.
//
// ⛔ MÉRT ELAVULÁS (2026-09-20, deploy-kapu KB-verdikt): az ADR-0189 óta a mock-kártyák
// állnak a fül ELEJÉN, a forrás-panel pedig egy CSUKOTT <details> mögé került. A kép így
// a kártya-rácsot mutatta egy „forrás-panel" nevű fájlban, és a puszta `#ls-mocks`
// horgonnyal újragenerálva SEM jött volna elő a panel. Ezért most a VALÓDI úton készül:
// rákattintunk a nyitó sorra, mint az operátor, és a panelre görgetünk. Ha a nyitás nem
// működik, a felvétel HANGOSAN elhasal (a legend.png tanulsága, ADR-0183).
await shootConsole(
  leadPage(leadDetail),
  path.join(ROOT, "kb/entries", "console-lead", "assets", "hu", "source-panel.png"),
  "#ls-mocks",
  "#sp-panel",
  ".con-mkgen > summary",
);
await shootConsole(
  scrapePage(scrapeIdle, scrapeRuns, [{ id: "keszthely", label: "Keszthely és környéke" }]),
  conOut("console-scrape"),
);
// A státusz-szótárt (fut · lefutott · megszakadt · hibára futott) a súgó szövege
// magyarázza — a lap tetejét mutató kép alatt viszont a fele a hajtás alá esik.
// Ezért a futás-lista panelje KÜLÖN képet kap, amin mind a négy sor látszik.
await shootConsole(
  scrapePage(scrapeIdle, scrapeRuns, [{ id: "keszthely", label: "Keszthely és környéke" }]),
  path.join(ROOT, "kb/entries", "console-scrape", "assets", "hu", "runs.png"),
  undefined,
  ".panel:nth-of-type(2)",
);
await shootConsole(duplicatesPage(dupClusters), conOut("console-duplicates"));
// Riport (ADR-0322): synthetic, pilot-shaped facts → the SAME fold the live page uses, so the
// handbook image shows the real cards (six questions, verdict pills, cohorts, diary).
const rpNow = new Date("2026-10-04T10:00:00Z");
const rpSeed = { v: 20261004 };
const rnd = (): number => (rpSeed.v = (rpSeed.v * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const rpVisit = (id: string, at: Date, device: Visit["device"], deep: boolean, panel: boolean, last: number): Visit => {
  const events = [{ type: "open", payload: {}, occurredAt: at }, { type: "scroll", payload: { pct: deep ? 100 : 25 }, occurredAt: new Date(at.getTime() + 20_000) }];
  if (deep) events.push({ type: "module_add", payload: { module: "reviews" }, occurredAt: new Date(at.getTime() + 60_000) });
  if (panel) events.push({ type: "panel_open", payload: {}, occurredAt: new Date(at.getTime() + 90_000) });
  events.push({ type: "dwell_end", payload: { seconds: deep ? 240 : 8 }, occurredAt: new Date(at.getTime() + (deep ? 240_000 : 8_000)) });
  return { id, startedAt: at, device, dwellSeconds: deep ? 240 : 8, maxScroll: deep ? 100 : 25, moduleTouched: deep, presetChanges: deep ? 1 : 0, moduleChanges: deep ? 2 : 0, panelOpened: panel, lastSection: last, events };
};
// Rendelés-panel (README rendeles-panel ④–⑨): a panel visit gets a DETERMINISTIC in-panel
// path from the prospect index — NO rnd() here, that would shift every other fixture value.
// Ordered prospects submit (and go to Barion); the rest stop at a step picked by i.
const rpPanel = (v: Visit, i: number, ordered: boolean): Visit => {
  const k = v.events.findIndex((e) => e.type === "panel_open");
  if (k < 0) return v;
  const t0 = new Date(v.events[k]!.occurredAt).getTime();
  const at = (s: number): Date => new Date(t0 + s * 1000);
  const via = i % 7 === 3 ? "esc" : i % 7 === 5 ? "tab" : "pill";
  const reach = ordered ? 5 : [1, 2, 1, 3, 2, 1, 3, 1, 2][i % 9]!;
  const ev: { type: string; payload: Record<string, unknown>; occurredAt: Date }[] = [{ type: "panel_open", payload: { via }, occurredAt: at(0) }];
  let s = 0;
  const push = (type: string, payload: Record<string, unknown>, dt: number): void => {
    s += dt;
    ev.push({ type, payload, occurredAt: at(s) });
  };
  if (i % 3 === 0) push("module_info", { module: "booking" }, 9);
  if (i % 4 === 1) push("preset_select", { preset: "alap" }, 14);
  if (i % 2 === 0) push("module_add", { module: "booking" }, 11);
  if (i % 5 === 2) push("period_select", { period: "annual" }, 8);
  if (reach >= 2) {
    push("checkout_step", {}, 12);
    if (i % 2 === 1) push("domain_pick", { domain: `mintavendeghaz${i + 1}.hu` }, 20);
    if (i % 6 === 4) push("own_domain_check", {}, 10);
  }
  if (reach >= 3) {
    push("billing_step_open", {}, 15);
    if (i % 4 === 3) push("billing_invalid", { fields: "buyer_zip" }, 25);
  }
  if (reach >= 4) push("order_intent_submitted", { modules: 3, period: "annual" }, 30);
  if (reach >= 5) push("checkout_redirect", { period: "annual" }, 3);
  if (reach < 4 && i % 2 === 1) push("panel_collapse", { seconds: s + 6 }, 6);
  else push("dwell_end", { seconds: v.dwellSeconds, panel_seconds: s + 9 }, 9);
  // The visit's own panel_open/dwell_end are replaced by the panel path above.
  const rest = v.events.filter((e, j) => j < k && e.type !== "dwell_end");
  return { ...v, events: [...rest, ...ev] };
};
const rpFacts: ProspectFacts[] = Array.from({ length: 72 }, (_, i) => {
  const sentAt = new Date(rpNow.getTime() - Math.floor(rnd() * 42) * 86_400_000 - 9 * 3_600_000);
  const device = rnd() < 0.62 ? "mobile" : rnd() < 0.2 ? "tablet" : "desktop";
  const opened = rnd() < 0.55;
  const deep = opened && rnd() < 0.5;
  const ordered = deep && rnd() < 0.3;
  const paid = ordered && rnd() < 0.8;
  const openedAt = opened ? new Date(sentAt.getTime() + rnd() * 30 * 3_600_000) : null;
  const visits: Visit[] = openedAt ? [rpVisit(`v${i}a`, openedAt, device, deep, deep && rnd() < 0.7, deep ? 6 : 2)] : [];
  if (openedAt && rnd() < 0.4) visits.push(rpVisit(`v${i}b`, new Date(openedAt.getTime() + 86_400_000), device, deep, deep, deep ? 7 : 3));
  const orderedAt = ordered ? new Date(openedAt!.getTime() + rnd() * 48 * 3_600_000) : null;
  const paidAt = paid ? new Date(orderedAt!.getTime() + rnd() * 6 * 3_600_000) : null;
  visits.forEach((v, j) => (visits[j] = rpPanel(v, i + j * 4, ordered && j === visits.length - 1)));
  const last = visits[visits.length - 1];
  const verdict = paidAt || !last ? null : inferExitReason(signalsFromEvents(last.events, false));
  return {
    id: `p${i}`, leadId: `l${i}`, leadName: `Minta Vendégház ${i + 1}`, segment: ["nincs_honlap", "0_labnyom", "van_labnyom", "elavult"][i % 4]!,
    channel: ["email", "sms", "email_sms", "mms"][i % 4] as ProspectFacts["channel"], style: "coastal-fresh",
    template: ["gate-opening", "wordmark-grow", "fullbleed", "horizontal", "parallax"][i % 5]!, sentAt, sentHour: 9,
    visits, openedAt, deepAt: deep ? openedAt : null,
    // ADR-0342: a deep non-buyer every 3rd row tries it free — no rnd() call, so the seeded sequence stays put.
    trialedAt: deep && !ordered && i % 3 === 0 ? new Date(openedAt!.getTime() + 20 * 3_600_000) : null,
    orderedAt, paidAt, unsubscribedAt: null,
    escalationShown: visits.length >= 2 && rnd() < 0.5, escalationCta: false, escalationDismiss: false,
    device, exitReason: verdict?.reason ?? null, exitConfidence: verdict?.confidence ?? null,
    stated: !paidAt && opened && rnd() < 0.1 ? "expensive" : null,
    replied: opened && i % 9 === 0,
    // The letter open (email_open, ADR-0462): e-mail sends only, deterministic (no rnd() call, so the
    // seeded sequence stays put) — Gmail opens most, the other clients hide some behind blocked images.
    mailDomain: i % 2 === 0 ? (i % 6 === 0 ? "other" : "gmail") : null,
    mailTracked: i % 2 === 0,
    mailOpenedAt: i % 2 === 0 && (opened || i % 6 === 2) && !(i % 6 === 0 && i % 12 !== 0) ? new Date(sentAt.getTime() + 2 * 3_600_000) : null,
    mailPrefetch: i % 6 === 0 && i % 12 !== 0,
    mailBot: i % 10 === 4,
  };
});
const rpNotes = [{ id: "n1", day: "2026-09-18", text: "Tárgymező csere: személyes megszólítás" }];
const rpData = foldReport(rpFacts, DEFAULT_TARGETS, rpNotes, 30, "segment", rpNow);
await shootConsole(reportFunnelPage(rpData, "2026-10-04"), conOut("console-report"));
await shootConsole(
  reportBehaviourPage(rpData, "inf"),
  path.join(ROOT, "kb/entries", "console-report", "assets", "hu", "behaviour.png"),
);
// The Rendelés-panel (README rendeles-panel): the whole panel as an element shot — its list
// runs far below the fold, and the entry explains every part of it.
await shootConsole(
  reportBehaviourPage(rpData, "inf"),
  path.join(ROOT, "kb/entries", "console-report", "assets", "hu", "order-panel.png"),
  undefined,
  ".rp-op",
);
// The Mock tab (assets/design-refs/console/mock-tab/) has its own entry: the top of the page
// (filters, verdict, the "Minden sablon" card) and the "Mockok" list as an element shot.
const rpMock = reportMockPage(
  foldMockReport(rpFacts, Object.fromEntries(Object.values(RP_TEMPLATES).map((t) => [t.id, t.label])), 0, "all", rpNow),
  { tpl: null, q: "", sort: "score", n: 25 },
);
await shootConsole(rpMock, path.join(ROOT, "kb/entries", "console-report-mock", "assets", "hu", "mock.png"));
await shootConsole(rpMock, path.join(ROOT, "kb/entries", "console-report-mock", "assets", "hu", "mock-list.png"), undefined, "#rpm-list");
// The Próba tab (assets/design-refs/console/proba-riport/, A+B hybrid) has its own entry: the
// top (KPIs + the ladder) and the trial rows. Sample trials, folded without a DB — the same
// stories the frozen plan shows (worked on it · stopped after „Megrendelem” · never logged in…).
{
  const D = 86_400_000;
  const at = (daysAgo: number, h: number, m = 0): Date => {
    const d = new Date(rpNow.getTime() - daysAgo * D);
    d.setUTCHours(h - 2, m, 0, 0);
    return d;
  };
  type A = { at: Date; kind: string; detail: Record<string, unknown> };
  const a = (kind: string, when: Date, detail: Record<string, unknown> = {}): A => ({ at: when, kind, detail });
  const raw = (i: number, name: string, town: string, ago: number, status: "active" | "converted" | "lapsed", activity: A[], extra: Partial<RawTrial> = {}): RawTrial => ({
    trialId: `t${i}`, leadId: `00000000-0000-0000-0000-00000000000${i}`, name, address: `86${i}0 ${town}, Fő u. ${i}.`,
    startedAt: at(ago, 10), status, convertedAt: null, lapsedAt: null, activity, orderSentAt: [], notices: [], ...extra,
  });
  const trials: RawTrial[] = [
    raw(1, "Rózsakert Vendégház", "Siófok", 3, "active", [a("admin_open", at(3, 10, 11)), a("save", at(3, 10, 25), { area: "elerhetoseg" }), a("admin_open", at(1, 9, 2)), a("save", at(1, 9, 15), { area: "szovegek" })]),
    raw(2, "Hársfa Szállás", "Tihany", 5, "converted", [a("admin_open", at(5, 10, 6)), a("save", at(5, 10, 25), { area: "fotok" }), a("site_view", at(5, 10, 40)), a("admin_open", at(4, 8, 10)), a("order_open", at(4, 8, 14), { from: "admin" })], { convertedAt: at(4, 8, 26), orderSentAt: [at(4, 8, 19)] }),
    raw(3, "Kis Rét Apartman", "Balatonmáriafürdő", 9, "active", [a("admin_open", at(9, 10, 11)), a("save", at(9, 10, 30), { area: "szovegek" }), a("admin_open", at(7, 13)), a("save", at(7, 13, 14), { area: "fotok" }), a("admin_open", at(4, 9, 1)), a("site_view", at(4, 9, 10)), a("admin_open", at(1, 21, 30)), a("order_open", at(1, 21, 33), { from: "admin" })]),
    raw(4, "Liliom Vendégház", "Gyenesdiás", 11, "active", [a("login", at(11, 10, 8), { via: "link" }), a("admin_open", at(11, 10, 9)), a("site_view", at(11, 10, 12)), a("admin_open", at(5, 19, 40))]),
    raw(5, "Tölgyfa Ház", "Zalakaros", 12, "active", [a("admin_open", at(12, 10, 58)), a("save", at(12, 11, 10), { area: "szovegek" }), a("admin_open", at(11, 9, 5)), a("save", at(11, 9, 30), { area: "fotok" }), a("site_view", at(11, 9, 41)), a("admin_open", at(8, 21)), a("save", at(8, 21, 12), { area: "modulok" }), a("order_open", at(1, 12, 4), { from: "level" }), a("checkout", at(1, 12, 7), { step: "billing" })], { notices: [{ at: at(1, 7), step: "t3" }] }),
    raw(6, "Fenyves Apartman", "Hévíz", 12, "active", [a("admin_open", at(12, 10, 20)), a("save", at(12, 10, 31), { area: "fotok" })], { notices: [{ at: at(1, 7), step: "t3" }] }),
    raw(7, "Napsugár Panzió", "Keszthely", 12, "active", [], { notices: [{ at: at(1, 7), step: "t3" }] }),
    // ADR-0425: a trialist who has not logged in yet (day 5) next to Napsugár (day 13 → „Elakadt: nem lépett be”).
    raw(8, "Fecske Vendégház", "Balatonboglár", 4, "active", []),
  ];
  const sample = foldTrialReport(trials, at(30, 0), 30, "all", null, rpNow, [], new Set());
  await shootConsole(reportTrialPage(sample), path.join(ROOT, "kb/entries", "console-report-trial", "assets", "hu", "trial.png"));
  await shootConsole(reportTrialPage(sample), path.join(ROOT, "kb/entries", "console-report-trial", "assets", "hu", "trial-list.png"), undefined, "#rp-trials");
  // ADR-0425: the „Hol szakad meg a próba?” panel.
  await shootConsole(reportTrialPage(sample), path.join(ROOT, "kb/entries", "console-report-trial", "assets", "hu", "breaks.png"), undefined, "[data-cit-breaks]");
}
// ADR-0439: CRM „Viselkedés-üzenetek” (assets/design-refs/console/viselkedes-uzenet/, „Konzol-nézet”) — the
// master switch on, three sent messages with different outcomes, one lead held back by a stop rule.
{
  const sent = (h: number, m: number): Date => new Date(Date.UTC(2026, 10, 12, h - 1, m));
  const row = (i: number, name: string, trigger: "return" | "price" | "start", channel: "email" | "sms", h: number, body: string, o: { came?: boolean; asked?: boolean; started?: boolean } = {}) => ({
    leadId: `00000000-0000-0000-0000-0000000001${i}0`, name, trigger, triggerAt: sent(h, 0), channel, sentAt: sent(h, 25), body,
    came: o.came ?? false, asked: o.asked ?? false, started: o.started ?? false, unsub: false,
  });
  const html = behaviorMessagePage({
    settings: { enabled: true, since: sent(9, 0), by: "Ferenc" },
    filter: "all",
    rows: [
      row(1, "Szeged One Apartman", "price", "sms", 14, "Szeged One Apartman: a honlap-terve havi 2 780 Ft-tol indul. Hogy mi van benne es mi nem, itt latja: https://szeged-one-apartman.citoviso.com/?k=ar#ar Citoviso", { came: true, asked: true }),
      row(2, "Zója Apartmanház", "start", "email", 12, "Zója Apartmanház – egy kattintással elindul", { came: true }),
      row(3, "Kristály Apartman", "return", "sms", 10, "Kristaly Apartman: ha a honlap-tervevel kapcsolatban kerdese van, a terv aljan azonnal valaszt kap ra. https://kristaly-apartman.citoviso.com/#kerdes Citoviso"),
    ],
    stopped: [],
    waiting: [],
    flash: null,
  });
  await shootConsole(html, path.join(ROOT, "kb/entries", "console-behavior-message", "assets", "hu", "page.png"));
}
// The Előfizetők tab (assets/design-refs/console/elofizetok-riport/, variant A): the top (five
// numbers + the expected income) and the subscriber table. Sample subscribers folded without a
// DB — one of each state the page explains (sure card, invoice, expiring card, failed charge,
// cancelled at period end, annual).
{
  const D = 86_400_000;
  const day = (n: number): Date => new Date(rpNow.getTime() + n * D);
  const sub = (i: number, name: string, city: string, extra: Partial<RevenueSub>): RevenueSub => ({
    tenantId: `t${i}`, pricingRegion: "hu", currency: "HUF", leadId: `00000000-0000-0000-0000-0000000000${10 + i}`, name, city, test: false, preset: "ajanlott",
    moduleIds: ["gallery", "rooms", "amenities", "location", "reviews", "booking"], period: "monthly", cycleAmount: 5250, monthly: 5250,
    domainFee: 0, firstDiscount: null, lastPaid: { amount: 5250, at: day(-20) }, method: "token",
    card: { brand: "MasterCard", last4: "4821", expMonth: 9, expYear: 2028 }, next: day(10), status: "active", cancelAtEnd: false,
    startedAt: day(-80), cancelledAt: null, frozenAt: null, failedCharges: 0, owed: 0, domain: null, ...extra,
  });
  const subs: RevenueSub[] = [
    sub(1, "Rózsakert Vendégház", "Siófok", { firstDiscount: { list: 5250, paid: 3938, percent: 25, kind: "outreach" }, startedAt: day(-20), domain: { name: "rozsakertvendeghaz.hu", expiresAt: day(150), renews: true, cost: 1990 } }),
    sub(2, "Hársfa Szállás", "Tihany", { method: "invoice", card: null, next: day(16), preset: "alap", moduleIds: ["gallery", "location"], cycleAmount: 2780, monthly: 2780 }),
    sub(3, "Kis Rét Apartman", "Balatonmáriafürdő", { card: { brand: "Visa", last4: "1187", expMonth: 12, expYear: 2026 }, next: day(22), preset: "teljes", cycleAmount: 7000, monthly: 7000 }),
    sub(4, "Liliom Vendégház", "Gyenesdiás", { status: "past_due", next: day(-3), failedCharges: 1, owed: 5250 }),
    sub(5, "Tölgyfa Ház", "Zalakaros", { cancelAtEnd: true, cancelledAt: day(-6), next: day(5) }),
    sub(6, "Fenyves Apartman", "Hévíz", { period: "annual", cycleAmount: 52500, monthly: 4375, next: day(200), startedAt: day(-165) }),
  ];
  const facts = {
    paid: [
      { amount: 21000, currency: "HUF", at: day(-50), test: false }, { amount: 52500, currency: "HUF", at: day(-40), test: false },
      { amount: 18950, currency: "HUF", at: day(-20), test: false }, { amount: 3938, currency: "HUF", at: day(-20), test: false },
    ],
    invoices: [{ status: "issued", currency: "HUF", at: day(-50), test: false }, { status: "issued", currency: "HUF", at: day(-20), test: false }],
    failedCharges: [{ at: day(-3), currency: "HUF", test: false }],
  };
  const sample = foldRevenueReport(subs, facts, [{ name: "Napsugár Panzió", until: day(9) }], 6, false, null, rpNow);
  await shootConsole(reportRevenuePage(sample), path.join(ROOT, "kb/entries", "console-report-revenue", "assets", "hu", "revenue.png"));
  await shootConsole(reportRevenuePage(sample), path.join(ROOT, "kb/entries", "console-report-revenue", "assets", "hu", "revenue-list.png"), undefined, "#rv-subs");
}
// The Domainek page (assets/design-refs/console/domain-nyilvantartas/, approved hybrid): tiles,
// filter chips and the phone cards with the life-path bar. Invented names only — the measured
// records (real customers' domains) must not end up in the guide. One of each state the entry
// explains: running .hu (confirmation step), live, stuck (72 h), lapsing with a renewal problem.
{
  const D = 86_400_000;
  const dNow = new Date("2026-11-04T10:00:00Z");
  const at = (n: number, h = 10): Date => new Date(dNow.getTime() + n * D + (h - 10) * 3_600_000);
  let k = 0;
  const rec = (o: {
    domain: string; status: string; tenant: string; partner: string; stuckStage?: number;
    orderedAt?: Date; paidAt?: Date; boughtAt?: Date; confirmLinkAt?: Date; nsActiveAt?: Date; liveAt?: Date;
    expiresAt: Date; renewProblem?: string; registrarNote?: string;
  }): DomainRecord => {
    k++;
    const id = `00000000-0000-4000-8000-0000000d${String(k).padStart(4, "0")}`;
    const tld = o.domain.slice(o.domain.lastIndexOf("."));
    const daysLeft = Math.floor((o.expiresAt.getTime() - dNow.getTime()) / D);
    const steps = lifeSteps({
      status: o.status, tld, house: false, stuckStage: o.stuckStage ?? 0, orderedAt: o.orderedAt ?? null, paidAt: o.paidAt ?? null,
      boughtAt: o.boughtAt ?? null, confirmLinkAt: o.confirmLinkAt ?? null, registryRecordedAt: null, nsActiveAt: o.nsActiveAt ?? null,
      liveAt: o.liveAt ?? null, bought: !!o.boughtAt,
    });
    const base = { status: o.status, stuckStage: o.stuckStage ?? 0, registrarNote: o.registrarNote ?? null, renewProblem: o.renewProblem ?? null, renewEnd: null, house: false };
    return {
      provisioningId: id, siteId: id, tenantId: id, tenantName: o.tenant, tenantStatus: "active", slug: o.domain.split(".")[0]!.replace(/-/g, ""),
      partnerId: id, partnerName: o.partner, domain: o.domain, tld, house: false, registrar: "websupport",
      registrarRef: o.boughtAt ? String(22900100 + k) : null, serviceRef: null, status: o.status, error: null, orderIntentId: id,
      orderKind: "initial", startedAt: o.orderedAt ?? dNow, steps,
      waitingSince: o.status !== "live" && o.status !== "failed" ? (o.boughtAt ?? null) : null, stuckStage: o.stuckStage ?? 0,
      delayNoticeAt: null, registrarNote: o.registrarNote ?? null, registrarNoteAt: o.registrarNote ? at(-1) : null,
      confirmLinkAt: o.confirmLinkAt ?? null, expiresAt: o.expiresAt, expiryEstimated: false, autoRenew: o.status === "live" ? true : null,
      renewEnd: null, renewCheckedAt: o.status === "live" ? at(0, 5) : null, renewProblem: o.renewProblem ?? null, cover: "package",
      monthlyFee: 0, feeCurrency: "HUF", costNet: 1990, costCurrency: "HUF", attention: attentionOf(base, daysLeft), daysLeft,
    } as DomainRecord;
  };
  const recs: DomainRecord[] = [
    rec({ domain: "rozsakertvendeghaz.hu", status: "dns_pending", tenant: "Rózsakert Vendégház", partner: "Rózsakert Kft.", orderedAt: at(0, 8), paidAt: at(0, 8), boughtAt: at(0, 8), confirmLinkAt: at(0, 9), expiresAt: at(365) }),
    rec({ domain: "harsfaszallas.hu", status: "live", tenant: "Hársfa Szállás", partner: "Hársfa Szállás Bt.", orderedAt: at(-14), paidAt: at(-14), boughtAt: at(-14), nsActiveAt: at(-13), liveAt: at(-13, 11), expiresAt: at(351) }),
    rec({ domain: "sasfeszek-lak.hu", status: "dns_pending", stuckStage: 2, tenant: "Sasfészek Lak", partner: "Kovács Anna", orderedAt: at(-4), paidAt: at(-4), boughtAt: at(-4), registrarNote: "a Nyilvántartó dokumentumot kér", expiresAt: at(361) }),
    rec({ domain: "borostyan-panzio.hu", status: "live", tenant: "Borostyán Panzió", partner: "Borostyán Panzió Kft.", orderedAt: at(-360), boughtAt: at(-360), liveAt: at(-360, 12), expiresAt: at(5), renewProblem: "a regisztrátori egyenleg nem fedezi" }),
  ];
  await shootConsole(domainsPage(recs, domainStats(recs, dNow), parseDomainsQuery(new URL("http://x/domains")), dNow), conOut("console-domains"));
}
// The Tenantok tab (frozen plan 2A): one tenant per verdict the entry explains, invented names.
{
  const D = 86_400_000;
  const tNow = new Date("2026-11-04T10:00:00Z");
  const at = (n: number): Date => new Date(tNow.getTime() - n * D);
  const daily = (pattern: readonly number[]) =>
    Array.from({ length: 30 }, (_, i) => ({ day: at(29 - i).toISOString().slice(0, 10), n: pattern[i % pattern.length]! }));
  const ta = (i: number, name: string, kind: TenantActivity["kind"], verdict: TenantActivity["verdict"], o: {
    age: number; l7: number; l30: number; lastLogin: number | null; save: number | null; v7: number; v30: number; enq: number;
    src: TenantActivity["visitors"]["mainSource"]; pat: readonly number[];
  }): TenantActivity => ({
    tenantId: `00000000-0000-4000-8000-0000000e${String(i).padStart(4, "0")}`, partnerId: null, name, isTest: false, kind,
    createdAt: at(o.age), trialStartedAt: kind === "trial" ? at(o.age) : null, trialUntil: kind === "trial" ? at(o.age - 14) : null,
    ageDays: o.age, hosts: [],
    owner: {
      logins7: o.l7, logins30: o.l30, lastLoginAt: o.lastLogin === null ? null : at(o.lastLogin),
      lastSave: o.save === null ? null : { at: at(o.save), area: "szovegek" }, siteViews30: 0,
      lastLifeAt: o.lastLogin === null ? null : at(Math.min(o.lastLogin, o.save ?? o.lastLogin)),
      events: o.lastLogin === null ? [] : [{ at: at(o.lastLogin), kind: "login", detail: "password" }],
    },
    visitors: {
      v7: o.v7, v30: o.v30, views30: o.v30 + 4, ownViews30: 3, daily: daily(o.pat),
      sources: o.src ? [{ group: o.src, views: o.v30 }] : [], mainSource: o.src, mobilePct: o.v30 ? 68 : null,
    },
    enquiries30: o.enq, verdict,
  });
  const rows: TenantActivity[] = [
    ta(1, "Rózsakert Vendégház", "paying", "active", { age: 40, l7: 3, l30: 9, lastLogin: 1, save: 1, v7: 21, v30: 84, enq: 3, src: "google", pat: [2, 3, 1, 4, 2, 5, 3] }),
    ta(2, "Hársfa Szállás", "paying", "sleeping", { age: 60, l7: 0, l30: 0, lastLogin: 25, save: 26, v7: 6, v30: 31, enq: 1, src: "portal", pat: [1, 0, 2, 1, 1, 0, 1] }),
    ta(3, "Kis Rét Apartman", "trial", "active", { age: 6, l7: 4, l30: 4, lastLogin: 0, save: 0, v7: 5, v30: 5, enq: 0, src: "social", pat: [0, 0, 0, 0, 0, 0, 1] }),
    ta(4, "Liliom Vendégház", "trial", "not_logged_in", { age: 1, l7: 0, l30: 0, lastLogin: null, save: null, v7: 0, v30: 0, enq: 0, src: null, pat: [0] }),
    ta(5, "Fenyves Apartman", "trial", "sleeping", { age: 9, l7: 0, l30: 1, lastLogin: 8, save: null, v7: 1, v30: 2, enq: 0, src: "direct", pat: [0, 0, 1, 0, 0, 0, 0] }),
  ];
  await shootConsole(reportTenantsPage(rows, { f: "active", test: false, sort: "flag", desc: false }, tNow), conOut("console-report-tenants"));
}
// Riport › Kísérletek (ADR-0462, frozen plan design-refs/console/kiserletek/) — a representative week:
// one winning subject, one guard-disabled variant, a running sender test, the rest control-only.
{
  type Dim = VariantRow["dimension"];
  const st = (dimension: Dim, key: string, sends: number, m24: number, mail: number, l24: number, m72: number, l72: number, rep: number, uns: number) => ({
    dimension, key, sends, sentToday: 0, mature72: m72, link72: l72, mature24: m24, link24: l24, mail24: mail, prefetchOnly: 0, replies: rep, unsubs: uns, complaints: 0,
  });
  const vr = (dimension: Dim, key: string, label: string, template: string | null, isControl: boolean, enabled: boolean, share: number | null, stats: ReturnType<typeof st> | null, disabledReason: string | null = null): VariantRow => ({
    dimension, key, label, template, isControl, enabled, disabledReason, stats, shareToday: share,
  });
  const ctl = (d: Dim, label: string) => [vr(d, "control", label, null, true, true, 1, st(d, "control", 900, 810, 294, 107, 689, 107, 25, 8))];
  const groups: [Dim, VariantRow[]][] = [
    ["subject", [
      vr("subject", "control", "Mai tárgy: „{név} – kész honlap”", null, true, true, 0.52, st("subject", "control", 612, 560, 190, 66, 488, 64, 14, 7)),
      vr("subject", "is_this_yours", "Kíváncsiság + „nem az enyém” szűrő", "Ez az Ön szállása? ({name}, {city})", false, true, 0.38, st("subject", "is_this_yours", 288, 250, 104, 41, 201, 43, 11, 1)),
      vr("subject", "we_looked", "„Megnéztük, és készítettünk valamit”", "{name} – megnéztük, és készítettünk valamit", false, false, null, st("subject", "we_looked", 140, 140, 30, 9, 140, 12, 2, 5), "őr: leiratkozás 3,57% > kontroll 1,14% + 0,50 pont (5/140)"),
    ]],
    ["first_line", ctl("first_line", "Mai első sor: „Elkészült a honlapja, nézze meg!”")],
    ["sender", [
      vr("sender", "control", "Mai feladó (COLD_OUTREACH_FROM neve)", null, true, true, 0.61, st("sender", "control", 500, 450, 150, 55, 380, 50, 13, 5)),
      vr("sender", "person", "Személynév (OUTREACH_SENDER_NAME)", null, false, true, 0.39, st("sender", "person", 400, 360, 144, 52, 309, 41, 12, 3)),
    ]],
    ["body_style", ctl("body_style", "Mai képes-dobozos levél (logó, gomb, árdoboz)")],
    ["image", ctl("image", "Hős-képpel")],
    ["price_line", ctl("price_line", "Mai ár: navy árdoboz + kedvezmény")],
  ];
  const dims = groups.map(([dimension, rows]) => ({ dimension, rows, running: rows.filter((r) => r.enabled).length, verdict: verdictOf(rows) }));
  await shootConsole(
    reportExperimentsPage({
      dims,
      kpi: { running: 8, letters: 900, mail24: 294, mature24: 810, capToday: 130 },
      weekly: { from: "2026-11-16", to: "2026-11-23", variants: 8, dimensions: 6, best: { dimension: "subject", label: "Kíváncsiság + „nem az enyém” szűrő", rate: 43 / 201, controlRate: 64 / 488, pBetter: 0.99 }, disabled: 1 },
    }),
    conOut("console-report-experiments"),
  );
}
// The entry documents the sales switches, so the image must SHOW them: capture the
// panel element, not the viewport that stops above the module grid.
await shootConsole(
  pricingPage(huPricing, [huPricing, globalPricing], null, salesDisabled, salesLive, undefined, undefined, undefined, kbPackages),
  conOut("console-pricing"),
  undefined,
  "#pr2-form",
);
// „Országok / Árazás” 5. fázis (0156): the save dialog of a price raise — rendered by the SAME function the
// preview returns (priceChangeSummary), sample: +1 000 Ft on the base fee from 2026-12-26, four subscriptions.
{
  const { priceChangeSummary } = await import("../src/console/priceChangeViews.js");
  const sub = (siteName: string, cycle: "monthly" | "annual", nextCharge: string, first: string, now: number, frozen = false) =>
    ({ subscriptionId: siteName, tenantId: siteName, siteName, frozen, cycle, currency: "HUF", nextCharge, firstNewCharge: first, now, next: now + (cycle === "annual" ? 10000 : 1000), diff: cycle === "annual" ? 10000 : 1000 });
  const im = {
    region: "hu", today: "2026-11-26", raiseFrom: "2026-12-26",
    subs: [sub("Lidó Wellness és Bor Villa", "monthly", "2026-12-10", "2027-01-10", 9210), sub("Napfény Vendégház", "monthly", "2026-12-27", "2026-12-27", 7390), sub("Tó-parti Apartman", "annual", "2027-03-01", "2027-03-01", 73900), sub("Hegyi Kúria", "monthly", "2026-12-15", "2027-01-15", 8100, true)],
    affected: 4, total: 4, frozenAffected: 1, monthlyDelta: 3833,
  };
  const body = priceChangeSummary(im as never, { raise: true, cut: false, earliest: "2026-12-26" });
  const page = pricingPage(huPricing, [huPricing, globalPricing], null, salesDisabled, salesLive, undefined, undefined, undefined, kbPackages)
    .replace('<dialog class="pcs-dlg" id="pcs-dlg"', '<dialog open class="pcs-dlg" id="pcs-dlg" style="position:static;margin:12px auto"')
    .replace('<div id="pcs-body"></div>', `<div id="pcs-body">${body}</div>`)
    .replace('<div class="pcs-from" id="pcs-from" hidden>', '<div class="pcs-from" id="pcs-from">')
    .replace('<input type="date" id="pcs-date" name="effective_from">', '<input type="date" id="pcs-date" name="effective_from" value="2026-12-26" min="2026-12-26">');
  await shootConsole(page, conOut("console-pricing").replace(/screen\.png$/, "price-change.png"), undefined, "#pcs-dlg");
}
// The two panels the guide walks through step by step (ADR-0360): the drag-and-drop
// packages and the own-domain panel with the per-ending table.
for (const [sel, file] of [["#pr2-s-pk", "packages.png"], ["#pr2-s-dom", "domain.png"]] as const) {
  await shootConsole(
    pricingPage(huPricing, [huPricing, globalPricing], null, salesDisabled, salesLive, undefined, undefined, undefined, kbPackages),
    path.join(ROOT, "kb/entries", "console-pricing", "assets", "hu", file),
    undefined,
    sel,
  );
}
await shootConsole(
  settingsPage({ username: "olaszferenc", displayName: "Olasz Ferenc", role: "admin" }),
  conOut("console-settings"),
);
// ORSZÁG-RÉTEG 3/8 (ADR-0460): the „Országok” lap — the matrix (HU open, BG half done, HR met
// but without a row) and the BG editor at its „Megnyitás” step (the readiness list + the shut
// approve button). Fixture readiness: the guide explains exactly these states.
{
  const { blankDraft } = await import("../src/countryRules.js");
  type RdItem = { key: string; state: "ok" | "bad" | "warn"; gating: boolean; title: string; detail: string; pct?: number };
  const rd = (items: RdItem[], approved: boolean) => {
    const complete = items.every((i) => !i.gating || i.state !== "bad");
    return { country: "", hasRow: true, items, complete, approved, open: approved && complete, reasons: [], legal: null };
  };
  const huItems: RdItem[] = [
    { key: "data", state: "ok", gating: true, title: "Ország-adatok", detail: "minden kötelező mező helyes" },
    { key: "prices", state: "ok", gating: true, title: "Ársor és fizetés", detail: "„hu” ár-régió teljes, HUF — a fizetési szolgáltató (barion) fogadja" },
    { key: "wallet", state: "ok", gating: true, title: "Fizetési tárca", detail: "HUF pénztárca megvan (barion)" },
    { key: "babel", state: "ok", gating: true, title: "Nyelvi csomag (Bábel)", detail: "magyar — a forrásnyelv, nincs mit fordítani" },
    { key: "legal", state: "ok", gating: true, title: "Jogi csomag", detail: "hazai csomag — a forrás maga" },
    { key: "holidays", state: "warn", gating: false, title: "Ünnepnapok", detail: "nincs megadva — ma a válasz csak hétvégén áll" },
    { key: "channel", state: "ok", gating: true, title: "Kiküldési csatorna", detail: "e-mail + sms, mms, viber, whatsapp" },
  ];
  const bgItems: RdItem[] = [
    { key: "data", state: "ok", gating: true, title: "Ország-adatok", detail: "minden kötelező mező helyes" },
    { key: "prices", state: "bad", gating: true, title: "Ársor és fizetés", detail: "ár-régió „bg”: hiányzó modulár: gallery, rooms, amenities, pricing" },
    { key: "wallet", state: "bad", gating: true, title: "Fizetési tárca", detail: "nincs EUR pénztárca a barion fiókban — EUR fizetés addig nem fogadható; a tárca nyitása a tulaj döntése" },
    { key: "babel", state: "bad", gating: true, title: "Nyelvi csomag (Bábel)", detail: "bg: 3 978 / 4 000 vevő-oldali felirat lefordítva — Bábelre vár", pct: 99 },
    { key: "legal", state: "ok", gating: true, title: "Jogi csomag", detail: "mind a 227 egység bg nyelven" },
    { key: "holidays", state: "ok", gating: true, title: "Ünnepnapok", detail: "12 nap, 2026 és 2027 lefedve" },
    { key: "channel", state: "ok", gating: true, title: "Kiküldési csatorna", detail: "e-mail — a csak mobilszámos lead TARTVA (nincs mobil-csatorna)" },
  ];
  const hrItems: RdItem[] = [
    { key: "data", state: "bad", gating: true, title: "Ország-adatok", detail: "nincs ország-sor — vedd fel az országot" },
    { key: "prices", state: "bad", gating: true, title: "Ársor és fizetés", detail: "nincs ország-sor" },
    { key: "wallet", state: "bad", gating: true, title: "Fizetési tárca", detail: "nincs ország-sor" },
    { key: "babel", state: "ok", gating: true, title: "Nyelvi csomag (Bábel)", detail: "hr: mind a 4 000 vevő-oldali felirat lefordítva" },
    { key: "legal", state: "ok", gating: true, title: "Jogi csomag", detail: "mind a 227 egység hr nyelven" },
    { key: "holidays", state: "bad", gating: true, title: "Ünnepnapok", detail: "nincs megadva" },
    { key: "channel", state: "bad", gating: true, title: "Kiküldési csatorna", detail: "nincs e-mail csatorna — a megkeresés nem tud kimenni" },
  ];
  const noMarket = { approved: false, approvedBy: null, approvedAt: null, note: null, log: [] };
  const huMarket = { approved: true, approvedBy: "system", approvedAt: new Date("2026-09-08T12:04:00Z"), note: "Hazai piac: a teljes jogi csomag magyar jogra készült.", log: [] };
  const list = [
    { iso: "HU", name: "Magyarország", lang: "hu", currency: "HUF", timeZone: "Europe/Budapest", hasRow: true, home: true, readiness: rd(huItems, true), market: huMarket },
    { iso: "BG", name: "Bulgária", lang: "bg", currency: "EUR", timeZone: "Europe/Sofia", hasRow: true, home: false, readiness: rd(bgItems, false), market: noMarket },
    { iso: "HR", name: "", lang: "", currency: "", timeZone: "", hasRow: false, home: false, readiness: rd(hrItems, false), market: noMarket },
  ];
  // „Országok / Árazás” (orszagok-arazas 1. fázis): the opening table and BG on its „Ország” tab.
  const { hubOverviewPage, hubCountryPage, countryTab } = await import("../src/console/countryHub.js");
  const steps = (o: Record<string, [string, number, number | null]>) =>
    Object.entries(o).map(([key, [state, done, total]]) => ({ key, state, done, total }));
  const huLaunch = { iso2: "HU", open: true, launched: true, reasons: [], start: null, steps: steps({ open: ["ok", 1, 1], areas: ["ok", 20, 20], tiles: ["ok", 20, 20], walk: ["run", 410, 512], leads: ["run", 7379, null], contact: ["run", 5120, 7379], mock: ["run", 2210, 7379], sent: ["run", 1460, 7379] }) };
  const bgLaunch = { iso2: "BG", open: false, launched: false, reasons: [], start: null, steps: steps({ open: ["wait", 0, 1], areas: ["wait", 0, 28], tiles: ["wait", 0, 28], walk: ["wait", 0, 0], leads: ["wait", 0, null], contact: ["wait", 0, 0], mock: ["wait", 0, 0], sent: ["wait", 0, 0] }) };
  const rows = [
    { entry: list[0], region: "hu", pricingGaps: [], status: "home", collecting: "run", sending: "run", leads: 7379, subsActive: 10, subsFrozen: 4, dailyCap: 100, sentToday: 37, launch: huLaunch },
    { entry: list[1], region: "bg", pricingGaps: ["hiányzó modulár: gallery, rooms"], status: "added", collecting: "none", sending: "none", leads: 0, subsActive: 0, subsFrozen: 0, dailyCap: 40, sentToday: 0, launch: bgLaunch },
  ];
  await shootConsole(hubOverviewPage({ ov: { rows, unlisted: ["HR"], dispatchOn: true }, editor: null, notice: null } as never), conOut("console-countries"));
  // 2. fázis (0157): the „Új ország” picker — the world catalog, opened, filtered to the „Bul…” rows.
  await shootConsole(
    hubOverviewPage({ ov: { rows, unlisted: [], dispatchOn: true }, editor: null, notice: null } as never)
      .replace('<dialog class="pick-dlg" id="pick-dlg"', '<dialog open class="pick-dlg" id="pick-dlg" style="position:static;margin:12px auto"'),
    conOut("console-countries").replace(/screen\.png$/, "picker.png"),
    undefined,
    "#pick-dlg",
  );
  const bg = { ...blankDraft("BG"), name: "Bulgária", pricingRegion: "bg", publicHolidays: ["01-01", "03-03", "05-01"] };
  const editor = {
    iso: "BG", isNew: false, draft: bg, errors: {}, touched: [], readiness: rd(bgItems, false), step: "open", sub: "identity",
    dirty: false, home: false, market: noMarket, regions: [{ region: "hu", currency: "HUF", complete: true }, { region: "bg", currency: "EUR", complete: false }],
    providers: ["barion"], now: new Date("2026-11-19T10:00:00Z"),
  };
  const { DISPATCH_DEFAULTS } = await import("../src/country.js");
  const bgCfg = { iso2: "BG", name: "Bulgária", timeZone: "Europe/Sofia", outreachChannels: ["email"], publicHolidays: ["01-01", "03-03", "05-01"], dispatch: DISPATCH_DEFAULTS };
  const bgOut = {
    iso: "BG", cfg: bgCfg, draft: { ...DISPATCH_DEFAULTS, dailyQuota: 40, sendWindowFrom: 8, sendWindowTo: 17 },
    count: { own: 0, town: 0, total: 0 }, dispatchOn: true, autoApproveOn: false, dailyCap: 40, ramp: null, sentToday: 0,
    windowOpenNow: false, firstDay: "2026-11-20",
  };
  await shootConsole(
    hubCountryPage({ row: rows[1], tab: "country", notice: null, editor, editorOpen: false, tabHtml: countryTab(rows[1] as never, editor as never, bgOut as never) } as never),
    conOut("console-countries").replace(/screen\.png$/, "open-step.png"),
  );
  // „Országok / Árazás” 4. fázis (0155): the editable „Kiküldés” tab of HU (today's rules as the row holds them).
  const { outreachTab } = await import("../src/console/countryHub.js");
  const huCfg = { iso2: "HU", name: "Magyarország", timeZone: "Europe/Budapest", outreachChannels: ["email", "sms", "mms", "viber", "whatsapp"], publicHolidays: [], dispatch: { ...DISPATCH_DEFAULTS, photoMode: "own_town" } };
  const huOut = {
    iso: "HU", cfg: huCfg, draft: { ...DISPATCH_DEFAULTS, photoMode: "own_town", dailyQuota: 100, sendWindowFrom: 8, sendWindowTo: 17, guaranteeMonths: 6, guaranteeFreeMonths: 6, trialDays: 60 },
    count: { own: 7792, town: 4096, total: 11888 }, dispatchOn: true, autoApproveOn: false, dailyCap: 100, ramp: { capToday: 100 }, sentToday: 3,
    windowOpenNow: true, firstDay: "2026-11-26",
    // 0185: each later letter's first send day (the per-letter rows); HU signs with its own name.
    letterNext: { nonOpener: "2026-11-26", trial: "2026-11-26", behavior: "2026-11-26", escalation: "2026-11-26" }, effectiveSender: "Nagy Judit",
  };
  // The whole tab (element capture of the form) and the „Mentés…” summary, rendered by the SAME function the
  // live check returns (outSummaryBody) — sample: the daily cap 100 → 120, the modern class moved up.
  await shootConsole(
    hubCountryPage({ row: rows[0], tab: "out", notice: null, editor: { ...editor, iso: "HU", home: true }, editorOpen: false, tabHtml: outreachTab(rows[0] as never, huOut as never) } as never),
    conOut("console-countries").replace(/screen\.png$/, "out-tab.png"),
    undefined,
    "#out-form",
  );
  const { outSummaryBody } = await import("../src/console/countryHub.js");
  const sumHtml = outSummaryBody({
    countNow: { total: 11888 }, count: { own: 7792, town: 4096, total: 11888 }, dailyCap: 120, firstDay: "2026-11-26", days: 100,
    changes: [
      { label: "Honlap szerinti kör", from: "nincs honlap → elavult honlap → modern honlap → besorolatlan", to: "nincs honlap → modern honlap → elavult honlap → besorolatlan" },
      { label: "Napi keret", from: "100", to: "120" },
    ],
    errors: {},
  });
  const sumPage = hubCountryPage({ row: rows[0], tab: "out", notice: null, editor: { ...editor, iso: "HU", home: true }, editorOpen: false,
    tabHtml: outreachTab(rows[0] as never, huOut as never).replace('<div id="out-dlg-b"></div>', `<div id="out-dlg-b">${sumHtml}</div>`).replace('<dialog class="hub-dlg" id="out-dlg"', '<dialog open class="hub-dlg" id="out-dlg" style="position:static;margin:12px 0"') } as never);
  await shootConsole(sumPage, conOut("console-countries").replace(/screen\.png$/, "out-summary.png"), undefined, "#out-dlg");
}
// Test-log journal — rendered from the real FK-000 smoke scenario so the guide
// image regenerates together with the scenario it documents.
{
  const fk000 = findScenario("FK-000");
  if (!fk000) throw new Error("kb-shot: FK-000 hiányzik (elek/scenarios)");
  await shootConsole(
    testLogPage(fk000, {
      currentUser: "olaszferenc",
      viewUser: null,
      save: {
        user: "olaszferenc",
        fkId: fk000.id,
        ts: "2026-09-04T10:12:00.000Z",
        checks: [true, true, false, false, false],
        comments: ["", "A leadek lista rendben; a súgót még nem néztem."],
        summary: "",
      },
      saves: [{ user: "olaszferenc", ts: "2026-09-04T10:12:00.000Z", done: 2, total: 5 }],
    }),
    conOut("console-test-log"),
  );
}
// Outreach draft screen (§C gate + channel picker) — the workflow's legal gate.
await shootConsole(
  outreachDraftPage(
    "p1",
    { leadName: "Nyugalom Vendégház", segment: "nincs_honlap" },
    {
      subject: "Elkészítettük a vendégháza honlap-tervét",
      body:
        "Kedves Vendéglátó!\n\nElkészítettük a Nyugalom Vendégház honlap-tervét — " +
        "egy kattintással megnézheti: https://citoviso.com/p/demo\n\nÜdvözlettel,\nCitoviso",
      link: "https://citoviso.com/p/demo",
    },
    { verdict: "PASS", reasons: [] },
    "info@example.com",
    null,
    {
      sms: { text: "Elkészítettük a honlap-tervét: https://citoviso.com/p/demo — Citoviso" },
      phone: "+36 30 123 4567",
    },
    "l1",
    // ⛔ The guide calls this „a legfelső sor" — a fixture that omits the argument would
    // teach a screen that does not exist (a KB image is only worth what it really shows).
    // The happy path matches the PASS verdict above: every gate green, the mail may go.
    { sendable: true, reason: null, gateBlocked: false, needsConfirm: false, gate: null, reasons: [] },
  ),
  conOut("console-outreach-draft"),
);
// Verification-only: the console Súgó page itself (list state) — CWD.
await shootConsole(
  helpPage({
    operatorTopics: [
      { id: "console-lead", title: "Lead-lap — a munkafolyamat", snippet: "Mock-generálás, kuráció, megkeresés, konverzió" },
    ],
    tenantTopics: [
      { id: "admin-photos", title: "Fotók kezelése — feltöltés, sorrend, nyitókép", snippet: "Saját fotók, sorrend, képaláírás" },
    ],
    open: null,
    query: "",
  }),
  path.join(process.cwd(), "kb-shot-console-help.png"),
);

await browser.close();

// ─────────────────────────────────────────────────────────────────────────────
// ÉP-ŐR — ZÁRÓ MÉRLEG
// ─────────────────────────────────────────────────────────────────────────────
// ⛔ Ez a szakasz azért van a futás VÉGÉN és nem a felvételek közben, mert a
// `kb-shot` egyben MINDENT újragenerál: egy futás közbeni `throw` a képek felét
// frissen, felét régiben hagyná. Itt viszont a bukás visszafordíthatatlanul
// látszik, és a hívó (ember vagy CI) nem hiheti, hogy sikerült.
{
  const collapsed = captures.filter((c) => captureCollapsed(c.prev, c.next));
  const fresh = captures.filter((c) => !c.prev);
  const compared = captures.filter((c) => c.prev && c.next).length;
  const unreadable = captures.filter((c) => !c.next);

  console.log(
    `\nép-őr: ${captures.length} felvétel · ${compared} összevetve az előzővel · ` +
      `${fresh.length} új (nincs mihez mérni)`,
  );
  // ⚠️ Amit KIHAGYUNK, azt HANGOSAN hagyjuk ki — egy néma kihagyás pont úgy néz ki,
  // mint egy sikeres ellenőrzés (`feedback_debug_flag_manufactured_a_false_failure`).
  for (const c of fresh) console.log(`   ℹ️ új kép, nincs összevetés: ${c.rel}`);
  for (const c of unreadable) console.log(`   ⚠️ nem olvasható PNG: ${c.rel}`);

  if (collapsed.length) {
    console.error(`\n⛔ ${collapsed.length} súgó-kép BEOMLOTT — tartalom veszett el:`);
    for (const c of collapsed) {
      console.error(
        `   ${c.rel}: ${c.prev!.w}×${c.prev!.h} → ${c.next!.w}×${c.next!.h} ` +
          `(a magasság ${Math.round((c.next!.h / c.prev!.h) * 100)}%-ra esett)`,
      );
    }
    console.error(
      `\n   Ez pontosan az a hiba, amitől a legend.png 2020→126 px-re esett: a kép a\n` +
        `   CSUKOTT állapotot mutatta, a súgó szövege meg a nyitottat ígérte. Nézd meg a\n` +
        `   képet a szemeddel, mielőtt commitolod — a kb-check és a kb-freshness NEM\n` +
        `   nézi, van-e tartalom a képen.`,
    );
    process.exit(1);
  }
  // ⛔ A hálózat NEM szólhat bele a képbe: egy hiányzó betű csendben rendszer-betűre
  // cserélődik, és a kép a gép/CDN függvénye lesz (ADR-0220).
  if (netMisses.length) {
    console.error(`\n⛔ ${netMisses.length} külső kérés nem a pillanatképből jött (elutasítva):`);
    for (const u of [...new Set(netMisses)]) console.error(`   ${u}`);
    console.error("   Új betű/külső erőforrás a nézetben? → npx tsx scripts/kb-shot-fonts.mts --refresh (és a FONT_CSS_URLS)");
    process.exit(1);
  }
  // ⛔ UTÓ-FELTÉTEL: ha a `snap()` mellett valaki új felvételi utat nyitna, a mérleg
  // NÉMÁN kevesebbet mérne, és ez a zöld sor hazudna.
  if (!captures.length && !skippedShots.length) {
    console.error("⛔ ép-őr: NULLA felvételt mértünk — a mérés maga romlott el.");
    process.exit(1);
  }
  console.log("✅ ép-őr: egyetlen kép sem omlott be.");
}

// ── A PARTNER-SÚGÓ KÉPEI (ADR-0220) ──────────────────────────────────────────
// Külön gyártó (saját scratch-DB + rögzített óra kell hozzá), de EGY paranccsal fut, hogy a
// determinizmus-próba és a deploy-kapu ezt a három képet is lefedje — különben három
// súgó-kép maradna a kapu alatt, amiről a kapu zöld sora hallgat.
const partner = spawnSync(
  "npx",
  ["tsx", path.join(ROOT, "scripts/partner-kb-shot.mts"), ...(OUT_DIR ? ["--out", OUT_DIR] : [])],
  { cwd: process.cwd(), env: process.env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
if (partner.status !== 0) {
  console.error(`⛔ partner-kb-shot bukott (rc=${partner.status}):\n${partner.stdout ?? ""}\n${partner.stderr ?? ""}`);
  process.exit(1);
}
process.stdout.write(partner.stdout ?? "");
if (OUT_DIR) {
  const partnerRels = JSON.parse(
    await readFile(path.join(OUT_DIR, "partner-kb-shot-manifest.json"), "utf8"),
  ) as string[];
  await writeFile(
    path.join(OUT_DIR, MANIFEST),
    JSON.stringify([...captures.map((c) => c.rel), ...partnerRels]),
    "utf8",
  );
  await writeFile(path.join(OUT_DIR, FP_FILE), JSON.stringify(fps), "utf8");
  await writeFile(path.join(OUT_DIR, SKIPPED_FILE), JSON.stringify(skippedShots), "utf8");
}
console.log(`kb-shot: kész (${LANG})`);
