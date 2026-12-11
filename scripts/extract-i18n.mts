// ADR-0036 catalog extractor: collects every T(d, "…") / tr("…") source string from the
// template sources + client runtime JS into src/i18n/catalog.json. The catalog is the
// coverage contract the pack guard (ensureLanguagePack) checks translations against.
//   npx tsx scripts/extract-i18n.mts
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

// ⛔ ONE list, imported by BOTH guards (extractor + lint). It used to be two
// copies, and the drift between them silently dropped every module-section label
// (ADR-0044) from the catalog. ADR-0067 hit the same class of bug one level up:
// the whole MAIL chain was in neither list, so every customer letter shipped
// hardcoded Hungarian while both guards stayed green. A file added to the
// doctrine now joins both guards or neither.
import { I18N_SOURCES as SOURCES } from "./i18n-sources.mjs";

/**
 * ⛔⛔ THE EXTRACTOR AND THE LINT ASK TWO DIFFERENT QUESTIONS — and sharing ONE
 * list conflated them (ADR-0157 utókör, mérve 2026-09-14).
 *
 *   LINT      „does this file contain UNWRAPPED customer text?"  → curated list.
 *             Judgment call: `public.ts` also holds 46 literals of OUR OWN
 *             Hungarian marketing landing, whose translation is a separate,
 *             unmade decision. Widening the lint there would force that decision
 *             by accident (feedback_widening_a_shared_list_needs_per_consumer_decision).
 *   EXTRACTOR „is every WRAPPED string in the catalogue?"        → EVERYWHERE.
 *             Wrapping a string in `T()` IS the declaration that it is
 *             customer-facing and translatable. There is no such thing as a
 *             wrapped string that must stay out of the pack — so the harvest has
 *             no business having a file list at all.
 *
 * Measured before the change: 46 wrapped literals in 7 files never reached any
 * language pack, because their FILE was not on the shared list. A German tenant's
 * guest read them in Hungarian, with every gate green — among them the whole
 * suspended-site page, the booking-enquiry errors and a customer traffic email.
 * The catalogue's `--check` freshness gate now closes this class for good: a newly
 * wrapped string anywhere under src/ makes the committed catalogue stale, and the
 * commit stops.
 */
async function tsFilesUnder(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await tsFilesUnder(p)));
    else if (e.name.endsWith(".ts") || e.name.endsWith(".mts")) out.push(p);
  }
  return out;
}

/**
 * Bábel (ADR-0411): WHERE a string is shown decides how it is translated — the same
 * "Foglalás" is a button for an operator, a menu item for a guest, a subject line in a
 * mail. The catalogue stays a flat list (the coverage contract); this sidecar maps each
 * string to the SURFACES its sources belong to, so the translator gets the context the
 * old 40-string blind batches never had. Coarse by design: a surface is an audience +
 * register, not a file path (paths would churn the sidecar on every refactor).
 */
export function surfaceOf(rel: string): string {
  const base = path.basename(rel);
  // ORSZÁG-RÉTEG 3/8 (ADR-0460): two files sit in the "wrong" folder for their audience. The
  // prospect frame and the plan switcher are served BY the console but read by the LEAD
  // (magázó: „Miért kaptam?”, „Ez még nem élő oldal.”); the mock photo check lives under
  // outreach but speaks to the OPERATOR (tegező: „Generáld újra a mockot”). The buyer-side
  // language measure (src/i18n/packs.ts buyerCatalog) and Bábel's exports read these tags.
  if (rel === "src/console/prospectNotice.ts" || rel === "src/console/planSwitcher.ts") return "megkereses";
  if (rel === "src/outreach/mockPhotoHealth.ts") return "konzol";
  // The country-row rules and the readiness texts speak only on the „Országok” lap (operator).
  if (rel === "src/countryRules.ts" || rel === "src/countryReadiness.ts") return "konzol";
  if (rel.startsWith("src/console/") || rel === "src/auth/operatorAuth.ts") return "konzol";
  // The citoviso.com homepage's client texts reach the visitor through src/server/homepage.ts
  // (window.CIT_HOME) — the same audience as the server file that ships them.
  if (rel === "public/assets/home/home.js") return surfaceOf("src/server/homepage.ts");
  if (/sms/i.test(base) || rel.startsWith("src/sms/")) return "sms";
  if (rel.startsWith("src/outreach/")) return "megkereses";
  if (rel.startsWith("src/email/") || /(?:Mail|Email|mail)\.ts$/.test(base) || rel === "src/i18n/mail.ts") return "level";
  if (
    rel.startsWith("src/engine/") ||
    rel.startsWith("src/generator/") ||
    rel.startsWith("src/booking/") ||
    /^src\/server\/(?:bookingViews|offerViews|suspendedPage|consent|legalViews|contactViews|edgeRoutes|public)\.ts$/.test(rel) ||
    /^assets\/runtime\/cit-(?:runtime|configurator|offer-video)\.js$/.test(rel)
  )
    return "honlap";
  if (
    /^src\/(?:server|tenant|kb|billing|payment|trial|reviews|domains|invoicing|auth)\//.test(rel) ||
    rel.startsWith("assets/runtime/")
  )
    return "admin";
  return "egyeb";
}

/**
 * A file whose folder does not decide its audience ("egyeb": src/countryDispatch.ts,
 * src/scout/rules.ts, src/text/currencyName.ts …) takes the surfaces of the files that import
 * it directly (Bábel 2026-11-26: the 43 „Kiküldés” labels of countryDispatch.ts read as
 * "egyeb", so the buyer-side measure counted operator text as a gap on every non-console
 * language). A general rule instead of a file list: a new country/helper module is placed by
 * whoever renders it. Importers that are "egyeb" themselves are skipped (one level only — a
 * guess about a guess is not evidence); no classified importer → stays "egyeb", which the
 * buyer-side measure COUNTS (unknown audience = assume a buyer sees it).
 */
async function importerSurfaces(files: readonly string[]): Promise<Map<string, string>> {
  const importers = new Map<string, Set<string>>();
  const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*)"(\.{1,2}\/[^"]+)\.js"/g;
  for (const file of files) {
    if (!file.endsWith(".ts")) continue;
    const from = path.relative(ROOT, file);
    const surface = surfaceOf(from);
    if (surface === "egyeb") continue;
    const src = await readFile(file, "utf8").catch(() => "");
    for (const m of src.matchAll(IMPORT_RE)) {
      const target = path.relative(ROOT, path.resolve(path.dirname(file), `${m[1]}.ts`));
      let set = importers.get(target);
      if (!set) importers.set(target, (set = new Set()));
      set.add(surface);
    }
  }
  const out = new Map<string, string>();
  for (const [target, set] of importers) out.set(target, [...set].flatMap((x) => x.split("+")).filter((v, i, a) => a.indexOf(v) === i).sort().join("+"));
  return out;
}

/** Buyer-side strings inside src/console/views.ts (Bábel ticket 37db994c, 2026-11-18). */
const BUYER_STRINGS_IN_CONSOLE: readonly string[] = [
  "5. Az Ön jogai.",
  "A honlapja már az Öné, ezért most nem indítottunk fizetést és nem terheltük meg a kártyáját.",
  "Az Ön oldala: {name}",
  "Erre a második terhelésre nem állítottunk ki számlát. Munkatársunk értesítést kapott, és felveszi Önnel a kapcsolatot a visszautalásról.",
  "Ez a fizetés egy már rendezett rendelésre érkezett — valószínűleg két ablakban nyitotta meg a fizetést. Az első fizetése érvényes, a honlapja az Öné.",
  "Ha Ön a megrendelőnk",
  "Nem indítottunk fizetést, és nem terheltük meg a kártyáját. Szóltunk a kollégánknak, aki felveszi Önnel a kapcsolatot.",
];

async function main(): Promise<void> {
  // SOURCES still carries the non-src entries (client runtime JS); everything
  // under src/ is harvested wholesale, list or no list.
  const files = [
    ...SOURCES.map((f) => path.join(ROOT, f)).filter((f) => !f.startsWith(path.join(ROOT, "src") + path.sep)),
    ...(await tsFilesUnder(path.join(ROOT, "src"))),
  ];
  const found = new Set<string>();
  const surfaces = new Map<string, Set<string>>();
  const note = (hu: string, surface: string): void => {
    found.add(hu);
    let set = surfaces.get(hu);
    if (!set) surfaces.set(hu, (set = new Set()));
    set.add(surface);
  };
  // T(x, "…") / T(x(), "…") in TS templates; tr("…") in client JS. Double-quoted
  // only (the contract).
  // ⚠️ The lang argument may be a CALL, not just an identifier: `T(consoleLang(),
  //    "A mentés nem sikerült:")` was invisible to BOTH guards — the lint reported
  //    it as an UNWRAPPED literal (it is wrapped) and the harvest skipped it. One
  //    occurrence today; the point is that the shape was unrepresentable.
  const RE =
    /\b(?:T\(\s*[a-zA-Z_$][\w$]*(?:\.[\w$]+)*(?:\([^()]*\))?\s*,|trn?\()\s*"((?:[^"\\]|\\.)+)"/g;
  const byImporter = await importerSurfaces(files);
  for (const file of files) {
    const src = await readFile(file, "utf8").catch(() => "");
    const rel = path.relative(ROOT, file);
    const own = surfaceOf(rel);
    const surface = own === "egyeb" ? (byImporter.get(rel) ?? own) : own;
    for (const m of src.matchAll(RE)) {
      const hu = JSON.parse(`"${m[1]}"`); // unescape via JSON
      for (const one of surface.split("+")) note(hu, one);
    }
  }

  // DATA REGISTRIES (ADR-0067 ②). The module catalog and the module-config schema
  // hold customer-facing LABELS as plain data, and the views render them through
  // T(lang, m.label) — a dynamic argument the T()-scan above cannot see. So the
  // labels are HARVESTED here by field name instead. Discovered by the pseudo-locale
  // guard: a Polish tenant's module list read "Nyitvatartás, érkezés".
  // `why` (2026-11-25, Bábel): a module's requirement sentence (modules.ts requires[].why) is
  // shown through T(lang, r.why) on the Modulok tab and the setup wizard.
  // These files are NOT in the lint's list on purpose: their literals are DATA and
  // must stay literal — wrapping them would break the harvest.
  const DATA_FIELDS = /\b(?:label|publicLabel|publicDesc|help|note|placeholder|suffix|currencySuffix|why):\s*"((?:[^"\\]|\\.)+)"/g;
  const DATA_FILES = [
    "src/modules.ts",
    "src/moduleConfig.ts",
    // Amenity catalogue (plan F): 70 item + 10 category labels, T(lang, a.label)
    // with a dynamic argument — same harvest-by-field-name as the module registry.
    "src/tenant/amenityCatalog.ts",
    // Súgó-kategóriák (2026-09-12): a csoport-feliratot a TENANT is olvassa a saját
    // admin Súgó fülén, a nézet pedig dinamikusan fordítja: T(lang, c.label). Betakarítás
    // nélkül egy lengyel tenant magyar csoportcímeket látna, minden kapu zölden.
    "src/kb/kbCategories.ts",
    // iCal sync (2026-11-26): SYNC_MSG is stored in calendar_link.last_error as the Hungarian
    // source and translated where it is shown (T(lang, l.lastError) on the module page, the
    // lasting-failure mail and the setup wizard) — a Croatian owner read it in Hungarian.
    "src/booking/sync.ts",
  ];
  for (const rel of DATA_FILES) {
    const src = await readFile(path.join(ROOT, rel), "utf8").catch(() => "");
    // Registry labels show on the owner's admin AND (publicLabel/publicDesc) on the site.
    const surface = rel === "src/kb/kbCategories.ts" || rel === "src/booking/sync.ts" ? "admin" : "admin+honlap";
    const add = (hu: string): void => {
      for (const s of surface.split("+")) note(hu, s);
    };
    for (const m of src.matchAll(DATA_FIELDS)) add(JSON.parse(`"${m[1]}"`));
    // The plain string maps (e.g. GROUP_LABELS: offer: "Amit bemutat").
    for (const m of src.matchAll(/^\s*[a-z][\w]*:\s*"([^"\\]{3,})",\s*$/gm)) {
      add(JSON.parse(`"${m[1]}"`));
    }
  }
  // ADR-0515 (Modulok és díjak „B”): the inline „Részletek” copy — arrays of plain sentences,
  // rendered through T(lang, …) on the Modulok tab. Every string literal of the file is copy.
  {
    const src = await readFile(path.join(ROOT, "src/moduleDetails.ts"), "utf8").catch(() => "");
    for (const m of src.matchAll(/"((?:[^"\\]|\\.){3,})"/g)) note(JSON.parse(`"${m[1]}"`), "admin");
  }
  // ORSZÁG-RÉTEG 3/8 (ADR-0460): buyer-facing strings rendered from the console's big view
  // module (the pay-result page, the lead's own-page alt text, the prospect privacy notice) —
  // the file is mostly operator text, so these few are named one by one. Only strings the
  // harvest actually found are tagged (a renamed source string drops out, never invents one).
  for (const hu of BUYER_STRINGS_IN_CONSOLE) if (found.has(hu)) note(hu, "honlap");
  const catalog = [...found].sort((a, b) => a.localeCompare(b, "hu"));
  const out = path.join(ROOT, "src/i18n/catalog.json");
  const next = JSON.stringify(catalog, null, 2) + "\n";
  const ctxOut = path.join(ROOT, "src/i18n/catalog-context.json");
  const ctx: Record<string, string> = {};
  for (const hu of catalog) ctx[hu] = [...(surfaces.get(hu) ?? [])].sort().join("+");
  const nextCtx = JSON.stringify(ctx, null, 0).replace(/","/g, '",\n"') + "\n";
  // --check: verify the committed catalog matches the sources (pre-commit freshness gate) —
  // a stale catalog would let new strings ship untranslated (silent Hungarian on foreign pages).
  if (process.argv.includes("--check")) {
    const current = await readFile(out, "utf8").catch(() => "");
    const currentCtx = await readFile(ctxOut, "utf8").catch(() => "");
    if (current !== next || currentCtx !== nextCtx) {
      console.error("⛔ i18n-katalógus ELAVULT — futtasd: npx tsx scripts/extract-i18n.mts, és addold a src/i18n/catalog.json-t és a catalog-context.json-t.");
      process.exit(1);
    }
    console.log(`✅ i18n-katalógus friss (${catalog.length} string).`);
    return;
  }
  await writeFile(out, next, "utf8");
  await writeFile(ctxOut, nextCtx, "utf8");
  console.log(`catalog: ${catalog.length} string → ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) await main();
