// ADR-0021 ① design-token doctrine guard — deterministic, no API (i18n-lint minta).
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t (gate-scope-check méri)
// Every first-party Citoviso surface (console, tenant admin, public homepage) must dress
// EXCLUSIVELY from the central design core (public/assets/ui/citui.css --citui-* tokens):
// a hardcoded colour silently detaches that surface from the core — a skin change would
// leave it behind. This lint scans the surface chain and reports loudly. Exit 1 on violations.
//   npx tsx scripts/design-token-lint.mts
//
// Checks:
//   A) raw colour literal (hex / rgb() / hsl()) outside the allowlist → violation
//   B) var(--X) where X is not citui-* → foreign/undefined namespace → violation
//   C) var(--citui-X) referencing a token NOT defined in citui.css → typo → violation
//
// Escape hatches (both DOCUMENTED, both greppable):
//   - per-file ALLOW entries below, each with a reason (brand-art constants, SVG-attr
//     limitations, engine-side overlays) — extending it is a conscious, reviewed act;
//   - a same-line "token-exempt" marker for one-off cases.

import { readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

/** The doctrine-bound surface chain. citui.css itself is the SOURCE (checked only as
 *  the token registry) — extend this list when a new first-party surface is born. */
const FILES = [
  "public/assets/ui/citui-console.css",
  "public/assets/ui/citui-console-table.css",
  "public/assets/ui/citui-admin.css",
  "public/assets/home/home.css",
  // A süti-hozzájárulás sáv stíluslapja (2026-09-14). Saját felület-elem, amit a
  // szerver közös kimenete MINDEN saját lapunkra kitesz — épp ezért tartozik a
  // lánc alá: nyers hex itt sem születhet.
  "public/assets/runtime/cit-consent.css",
  "public/index.html",
  "src/console/views.ts",
  "src/console/server.ts",
  "src/console/prospectNotice.ts",
  "src/console/planSwitcher.ts",
  "src/console/photoProxy.ts",
  "src/generator/patternBadge.ts",
  // ADR-0323: the mock copy editor (A form + the B bar injected into the mock preview).
  "src/console/copyEditViews.ts",
  // ADR-0336: the scout worksheet (/scout) — its own view file with its own scoped styles.
  "src/console/scoutViews.ts",
  "src/server/adminViews.ts",
  "src/server/public.ts",
  // The homepage renderer (package cards) split out of public.ts, 2026-11-07.
  "src/server/homepage.ts",
  "src/ui/icons.ts",
  // Owner 12-14 (vendég-idézetek): the review-source marks on a generated page — the one engine file with raw colours.
  "src/engine/sourceMarks.ts",
];

const CORE = "public/assets/ui/citui.css";

/** Documented exceptions — value sets per file, each with its WHY. */
const ALLOW: Record<string, { values: string[]; reason: string }> = {
  "src/engine/sourceMarks.ts": {
    values: ["#ffffff", "#dadce0", "#4285f4", "#003580", "#009fe3", "#ff5a5f"],
    reason:
      "a vendég-idézet kártyák FORRÁS-jele (Google / Booking / Airbnb monogram) a forrás SAJÁT színében — a tulaj 12-14-i " +
      "döntése („márkaszínek token-kivétellel”, design-refs/console/vendeg-idezetek): a lap akcentjében a jel nem mondaná " +
      "meg, melyik forráson írt a vendég; SVG-attribútum, a skin tokenjeitől szándékosan független",
  },
  "public/assets/home/home.css": {
    values: [
      "#49d8eb", "#1fb6d6", "#0c6680", // hero orb gradient
      "#183451", "#193e61", // hero/engine sky gradient ends
      "#62cde0", "#9de8f2", "#b6e8d1", "#d9f7fb", "#def8fb", "#dff8fb", "#edf7fa", "#f3f9fb", // showcase art tints
    ],
    reason: "kézzel komponált ARTWORK gradiens-stopok (brand-art konstans, mint a logó — nem skin-elem)",
  },
  "public/assets/runtime/cit-consent.css": {
    values: ["#0a1f36", "#ffffff", "#1fb6d6"],
    reason:
      "var(…, TARTALÉK) — a sáv IDEGEN lapra (generált szállás-oldal) is kikerül, ahol a " +
      "citui.css nincs betöltve, tehát a --citui-* tokenek feloldatlanok: képen mérve a sáv " +
      "HÁTTÉR NÉLKÜL, átlátszóan renderelt. A saját lapjainkon a token nyer, a tartalék csak " +
      "ott él, ahol egyébként semmi sem lenne (ADR-0186 utószál). A három érték a dizájn-mag " +
      "mai --citui-navy-950 / --citui-white / --citui-cyan-500 értéke, azzal szinkronban tartandó.",
  },
  "src/console/views.ts": {
    values: ["#1fb6d6", "#e5484d", "#d29922", "#2fa96b", "#5a6d82"],
    reason: "Leaflet szín-tükrök (SVG-attr, var() nem oldódik fel; a citui.css szemantikus tokenjeivel szinkronban tartandó)",
  },
  "src/generator/patternBadge.ts": {
    values: ["#0a1f36", "#0e2a47", "#35c4e0", "#eaf3f8"],
    reason:
      "az operátori minta-jelölő IDEGEN dokumentumba (a generált mock) injektálódik, ahol a citui.css nincs betöltve és a :root a mock skinjéé — a dizájn-mag négy tokenje ezért a badge gyökerén, scope-olva tükröződik (--pb-*), nem globálisan; értékben a citui.css-szel szinkronban tartandó",
  },
  "src/console/copyEditViews.ts": {
    values: [
      "#0a1f36", "#0e2a47", "#1fb6d6", "#10243a", "#60748b", "#d29922", "#7d5a12", "#e5484d",
      "#b3262b", "#19733f", "#e7f8ef", "#eef7fa", "#10697a", "#2b1d00", "rgba(14,42,71,.28)", "rgba(14,42,71,.14)",
    ],
    reason:
      "a B szöveg-szerkesztő sáv IDEGEN dokumentumba (a generált mock) injektálódik, ahol a citui.css nincs betöltve és a :root a mock skinjéé — a dizájn-mag tokenjei ezért a sáv gyökerén (.cit-ced), scope-olva tükröződnek, ugyanúgy, mint a patternBadge-nél; értékben a citui.css-szel szinkronban tartandó. A #2b1d00 a „kézzel átírva” címke sötét tintája a --citui-warn borostyánon (kontraszt), a két rgba a sáv árnyéka",
  },
  "src/console/photoProxy.ts": {
    values: ["#eef7fa", "#e5484d", "#5a6d82"],
    reason:
      "a „nem tölthető be” helyettesítő kép ÖNÁLLÓ SVG-dokumentumként megy ki egy <img>-be (citui.css nincs betöltve, a var() nem oldódna fel) — a --citui-surface-2 / --citui-bad / --citui-muted tükrei, értékben a maggal szinkronban tartandó",
  },
  "src/console/prospectNotice.ts": {
    values: ["#8a8f98", "#101216", "#35c4e0", "rgba(53,196,224,.35)"],
    reason:
      "/p/ előnézet keretezése: ENGINE-renderelt mock fölé kerül (--cit-* skin, citui.css nélkül) — " +
      "semleges szürkék; a cián a MEGERŐSÍTŐ 'már az Öné' sáv akcentje (pipa + gomb + alsó él), " +
      "értéke a --citui-cyan-400 token MÁSOLATA, nem új szín — a tokent itt a böngésző nem tudná feloldani",
  },
  "src/console/planSwitcher.ts": {
    values: [
      "#101216", "#8a8f98", "#e8e9ec", "#2c323c", "#1a1e25", "#35c4e0",
      "rgba(53,196,224,.35)", "rgba(53,196,224,.7)", "rgba(53,196,224,.45)", "rgba(53,196,224,0)",
    ],
    reason:
      "/p/ több-tervű keretezés (plan-tabs kontraktus): ugyanaz az ENGINE-renderelt mock, citui.css nélkül — " +
      "a keretező sáv semleges szürkéi + a sötét felület két árnyalata (vonal, kártya); a cián a jelölt terv és a " +
      "felvillanás akcentje, értéke a --citui-cyan-400 token MÁSOLATA — a tokent itt a böngésző nem tudná feloldani",
  },
};

/** Neutral overlays (white/black + alpha) are composition tools, not palette drift. */
const NEUTRAL =
  /^(#f{3}|#f{6}|#fff8|#ffffff\w{0,2}|#000|#000000\w{0,2}|rgba?\(\s*255\s*,\s*255\s*,\s*255\b[^)]*\)|rgba?\(\s*0\s*,\s*0\s*,\s*0\b[^)]*\))$/i;

const COLOR_RE = /(?<![\w&-])#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d[\d\s,./%]*\)|hsla?\(\s*\d[\d\s,./%deg]*\)/g;
const VAR_RE = /var\(\s*--([\w-]+)/g;

function stripComments(src: string, file: string): string {
  // Keep line count intact so reported line numbers stay true.
  const blank = (s: string) => s.replace(/[^\n]/g, " ");
  let out = src.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (file.endsWith(".ts") || file.endsWith(".mts")) {
    out = out
      .split("\n")
      .map((l) => l.replace(/^\s*\/\/.*$/, ""))
      .join("\n");
  }
  if (file.endsWith(".html")) out = out.replace(/<!--[\s\S]*?-->/g, blank);
  return out;
}

interface Violation {
  file: string;
  line: number;
  what: string;
  hint: string;
}

const violations: Violation[] = [];

// ── Token registry from the core ──
const coreSrc = await readFile(path.join(ROOT, CORE), "utf8");
const DEFINED = new Set([...coreSrc.matchAll(/--citui-[\w-]+(?=\s*:)/g)].map((m) => m[0]));

for (const file of FILES) {
  let src: string;
  try {
    src = await readFile(path.join(ROOT, file), "utf8");
  } catch {
    continue; // a surface may not exist yet in a branch — absence is not a violation
  }
  const allowed = new Set((ALLOW[file]?.values ?? []).map((v) => v.toLowerCase()));
  const clean = stripComments(src, file);
  const rawLines = src.split("\n");
  const lines = clean.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/token-exempt/.test(rawLines[i]!)) continue;

    // A) raw colour literals
    for (const m of l.matchAll(COLOR_RE)) {
      const val = m[0].replace(/\s+/g, " ").trim();
      if (NEUTRAL.test(val)) continue;
      if (allowed.has(val.toLowerCase())) continue;
      violations.push({
        file,
        line: i + 1,
        what: `nyers szín-literál: ${val}`,
        hint: "használj --citui-* tokent vagy color-mix(in srgb, var(--citui-…) N%, transparent)-et; szándékos kivétel → ALLOW-lista indoklással",
      });
    }

    // B) + C) var() references
    for (const m of l.matchAll(VAR_RE)) {
      const name = `--${m[1]!}`;
      if (!name.startsWith("--citui-")) {
        violations.push({
          file,
          line: i + 1,
          what: `idegen/nem-citui token: var(${name})`,
          hint: "saját felület CSAK --citui-* tokenből öltözhet (a --cit-* az engine skin-világa)",
        });
      } else if (!DEFINED.has(name)) {
        violations.push({
          file,
          line: i + 1,
          what: `NEM LÉTEZŐ token: var(${name})`,
          hint: `nincs definiálva a ${CORE}-ben — elírás, vagy vedd fel a magba`,
        });
      }
    }
  }
}

if (violations.length) {
  console.error(`❌ design-token-lint: ${violations.length} sérülés a vállalati felület-láncban\n`);
  for (const v of violations) console.error(`  ${v.file}:${v.line} — ${v.what}\n    ↳ ${v.hint}`);
  console.error(`\nDoktrína: ADR-0021 ① — minden saját felület a citui.css tokenjeiből öltözik.`);
  process.exit(1);
}
console.log("✅ design-token-lint: a vállalati felület-lánc tiszta (minden szín a dizájn-magból jön).");
