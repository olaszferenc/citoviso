// THE RENDER GATE'S REPETITION RULE for a writer's words, before a page is made (ADR-0508). The chain's writer
// (~/rc-briefs/uj-lanc/fo-terv/write.py) asks this after each answer and sends the pairs back for a rewrite — the very
// rule the gate fails a page on (src/text/textOverlap.ts repeatsText), so the writer never needs a copy of it.
//
//   echo '{"fields": {"hero.lead": "…", "intro": "…", …}, "proper": ["<lodging>", "<town>"]}' | npx tsx scripts/text-repeat.mts
//   → {"repeats": [{"a": "hero.lead", "b": "intro (1. mondat)", "textA": "…", "textB": "…"}]}   (exit 0 always; 2 = bad input)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OWNER_ALLOWED_TEMPLATES } from "../src/engine/templates.js";
import { repeatsText } from "../src/text/textOverlap.js";

/** The template files of the allowed outreach templates (id → file name in src/engine/templates/). */
const TEMPLATE_FILE: Record<string, string> = { parallax: "parallax.ts", "gate-opening": "gateOpening.ts", "wordmark-grow": "wordmarkGrow.ts" };

/**
 * The fixed section headings the allowed templates print themselves (`<h2>${T(data, "…")}</h2>`), read from the
 * template sources — measured 11-27: a highlight „Vendég-értékelések a Google-ön” failed the gate against the
 * Kapunyitás heading „Vendégek értékelése”. Read, not listed: a new heading joins by itself.
 */
export function fixedHeadings(): string[] {
  const out = new Set<string>();
  for (const id of OWNER_ALLOWED_TEMPLATES) {
    const f = TEMPLATE_FILE[id];
    if (!f) continue;
    try {
      const src = readFileSync(fileURLToPath(new URL(`../src/engine/templates/${f}`, import.meta.url)), "utf8");
      for (const m of src.matchAll(/<h[1-3][^>]*>\$\{T\(data, "([^"]+)"\)\}/g)) out.add(m[1]!);
    } catch {
      /* a missing template file adds nothing */
    }
  }
  return [...out];
}

/** The visible lines of the main plan's words: every field, the intro and the tagline split into sentences. */
export function linesOf(fields: Record<string, unknown>): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = [];
  for (const [k, v] of Object.entries(fields)) {
    if (k === "hero.accent") continue; // a part of hero.lead by definition
    if (typeof v === "string" && v.trim()) {
      const parts = k === "intro" || k === "tagline" ? v.split(/(?<=[.!?])\s+/).filter((s) => s.trim()) : [v];
      parts.forEach((s, i) => out.push({ key: parts.length > 1 ? `${k} (${i + 1}. mondat)` : k, text: s.trim() }));
    } else if (Array.isArray(v)) {
      v.forEach((s, i) => typeof s === "string" && s.trim() && out.push({ key: `${k}[${i + 1}]`, text: s.trim() }));
    }
  }
  return out;
}

export function repeatPairs(fields: Record<string, unknown>, proper: readonly string[]): { a: string; b: string; textA: string; textB: string }[] {
  const lines = linesOf(fields);
  const pairs: { a: string; b: string; textA: string; textB: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i]!;
      const b = lines[j]!;
      // sentences of one paragraph and items of one list are siblings, not a repeat across the page
      const ka = a.key.split(" (")[0]!.split("[")[0]!;
      const kb = b.key.split(" (")[0]!.split("[")[0]!;
      if (ka === kb) continue;
      // the hero subtitle ↔ intro pair is excepted by the templates' design (mockRenderGate, the same exception)
      if ((ka === "tagline" && kb === "intro") || (ka === "intro" && kb === "tagline")) continue;
      // the highlights are judged against the template's own headings only (below) — measured 11-27: Kamilla's words
      // passed the gate with a highlight repeating the tagline
      if (ka === "highlights" || kb === "highlights") continue;
      if (repeatsText(a.text, b.text, proper)) pairs.push({ a: a.key, b: b.key, textA: a.text, textB: b.text });
    }
  }
  // every line of the words against the template's fixed headings
  for (const l of lines) {
    for (const h of fixedHeadings()) {
      if (repeatsText(l.text, h, proper)) pairs.push({ a: l.key, b: "a sablon saját címe", textA: l.text, textB: h });
    }
  }
  return pairs;
}

/**
 * THE LAST ROUND'S WAY OUT (12-04, measured on prod: the writer gave up on 16–24 leads a day after three rounds of
 * „ismétlődő szöveg” — 33 re-planned offers waited for a main plan for days). A line that repeats an earlier one and is
 * EXPENDABLE leaves the words — the most expendable first: an eyebrow, a section title, the tagline, a highlight, an
 * intro sentence (never the intro's only one); the H1 (hero.lead) never. Repeats until no pair is left or a pair has
 * no expendable line (then the remaining pairs come back and the writer fails as before). The render gate judges the page.
 */
const EXPENDABLE: Record<string, number> = {
  "features.eyebrow": 1,
  "gallery.eyebrow": 1,
  "hero.eyebrow": 2,
  "features.title": 3,
  "gallery.title": 3,
  tagline: 4,
  highlights: 5,
  intro: 6,
};

function sentencesOf(v: string): string[] {
  return v.split(/(?<=[.!?])\s+/).filter((s) => s.trim());
}

/** How expendable a line is (lower = drop first), or undefined when it must stay. */
function rankOf(fields: Record<string, unknown>, key: string): number | undefined {
  const base = key.split(" (")[0]!.split("[")[0]!;
  const r = EXPENDABLE[base];
  if (r === undefined) return undefined;
  if (base === "intro" && sentencesOf(String(fields.intro ?? "")).length < 2) return undefined;
  return r;
}

function withoutLine(fields: Record<string, unknown>, key: string): Record<string, unknown> {
  const out = { ...fields };
  const base = key.split(" (")[0]!.split("[")[0]!;
  const n = Number(/\((\d+)\. mondat\)|\[(\d+)\]/.exec(key)?.slice(1).find(Boolean) ?? 0);
  if ((base === "intro" || base === "tagline") && n > 0) {
    const s = sentencesOf(String(out[base] ?? ""));
    s.splice(n - 1, 1);
    if (s.length) out[base] = s.join(" ");
    else delete out[base];
  } else if (base === "highlights" && n > 0 && Array.isArray(out.highlights)) {
    out.highlights = (out.highlights as unknown[]).filter((_, i) => i !== n - 1);
  } else {
    delete out[base];
  }
  return out;
}

export function resolveRepeats(
  fields: Record<string, unknown>,
  proper: readonly string[],
): { fields: Record<string, unknown>; dropped: string[]; repeats: ReturnType<typeof repeatPairs> } {
  let cur = { ...fields };
  const dropped: string[] = [];
  for (let round = 0; round < 12; round++) {
    const pairs = repeatPairs(cur, proper);
    if (!pairs.length) return { fields: cur, dropped, repeats: [] };
    let pick: { key: string; rank: number } | undefined;
    for (const p of pairs) {
      for (const key of [p.b, p.a]) {
        const rank = rankOf(cur, key);
        if (rank !== undefined && (!pick || rank < pick.rank)) pick = { key, rank };
      }
      if (pick) break;
    }
    if (!pick) return { fields: cur, dropped, repeats: pairs };
    dropped.push(pick.key);
    cur = withoutLine(cur, pick.key);
  }
  return { fields: cur, dropped, repeats: repeatPairs(cur, proper) };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!);
if (isMain) {
  let raw = "";
  for await (const c of process.stdin) raw += c;
  try {
    const j = JSON.parse(raw) as { fields?: Record<string, unknown>; proper?: string[] };
    // --resolve: the writer's last round — the expendable repeating lines leave (resolveRepeats)
    const out = process.argv.includes("--resolve") ? resolveRepeats(j.fields ?? {}, j.proper ?? []) : { repeats: repeatPairs(j.fields ?? {}, j.proper ?? []) };
    process.stdout.write(`${JSON.stringify(out)}\n`);
  } catch (e) {
    process.stderr.write(`hibás bemenet: ${(e as Error).message}\n`); // i18n-exempt: operator log
    process.exit(2);
  }
}
