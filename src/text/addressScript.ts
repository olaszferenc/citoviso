/**
 * THE ADDRESS WRITTEN TWICE, IN TWO SCRIPTS (GR 2. dev-próba, coordinator 12-13: „általános szabály, vak méréssel”).
 *
 * A Maps card of a non-Latin-script country often joins the Latin and the native form of the same street:
 * „Platia Mitropoleos - Kalinikou, Καλλινίκου Σαρπάκη” (Kalinikou = Καλλινίκου). The reviewer held both plans of the
 * lead on it („duplázott, kevert írásmódú cím”). The rule: when an address has native-script parts (Greek, Cyrillic) AND
 * Latin parts, and a Latin part REPEATS a native part (at least half of its words are native words transliterated), the
 * Latin parts go and the native ones stay — with the parts that carry no letters (house number, postcode). An address
 * in one script, or a mixed one with no repeated word, is returned unchanged (nothing certain to fix).
 * Pure; Latin-script countries are never touched (no native part).
 */
import { asciiFold } from "./translit.js";

const NATIVE = /[Ͱ-Ͽἀ-῿Ѐ-ӿ]/u;
const LATIN = /[A-Za-zÀ-ɏ]/u;
/** The parts of an address: comma, or a spaced dash („A - B”); a hyphen inside a word stays. */
const PART = /\s*,\s*|\s+[-–]\s+/u;

type Script = "native" | "latin" | "none";
/** A part's script = the script of MOST of its letters (blind measurement 12-13: „Gabor Aron utca 45 дом” is a Latin
 *  part with one stray Cyrillic word — a „has any native letter” test kept it and dropped the proper „Gábor Áron u. 45”). */
function scriptOf(part: string): Script {
  const native = [...part].filter((c) => NATIVE.test(c)).length;
  const latin = [...part].filter((c) => LATIN.test(c)).length;
  if (!native && !latin) return "none";
  return native > latin ? "native" : "latin";
}

/** A word's comparison key: ASCII, letters only, a doubled letter written once (Καλλινίκου → kalinikou = Kalinikou). */
function key(word: string): string {
  return asciiFold(word).replace(/[^a-z]/g, "").replace(/(.)\1+/g, "$1");
}

function words(part: string): string[] {
  return part
    .split(/[\s./]+/u)
    .map(key)
    .filter((w) => w.length >= 4);
}

/** Two keys name the same word: equal, or one is the other with at most one letter more or different. */
function same(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** The address with a Latin repeat of its native-script part dropped; unchanged when there is nothing certain to drop. */
export function tidyMixedScriptAddress(address: string): string {
  const parts = address
    .split(PART)
    .map((p) => p.trim())
    .filter(Boolean);
  const native = parts.filter((p) => scriptOf(p) === "native");
  const latin = parts.filter((p) => scriptOf(p) === "latin");
  if (!native.length || !latin.length) return address;
  const nativeWords = native.flatMap(words);
  // Only the Latin parts that THEMSELVES repeat a native part go (blind measurement 12-13: dropping every Latin part took
  // the street off „7 Nick. Karafa str, Chania, 731 34, Χανιά 731 34” — only „Chania” repeats „Χανιά”).
  // …and a part repeats only when MORE THAN HALF of its words are native words transliterated (blind GR sample 12-13: „Naxos
  // island Saint george beach, Νάξος …” shares one word with the town — it is a description, the beach would be lost;
  // fresh blind sample 12-14: „Anthousas Parga, Πάργα …” is the village + the town — half is not a repeat, the village stays)
  const repeat = (p: string): boolean => {
    const ws = words(p);
    const hit = ws.filter((w) => nativeWords.some((n) => same(w, n))).length;
    return hit > 0 && hit * 2 > ws.length;
  };
  if (!latin.some(repeat)) return address;
  const kept = parts.filter((p) => !(scriptOf(p) === "latin" && repeat(p)));
  // a letterless part (postcode, number) another kept part already carries goes with them („731 34” ⊂ „Χανιά 731 34”)
  const lettered = kept.filter((p) => scriptOf(p) !== "none");
  return kept
    .filter((p) => scriptOf(p) !== "none" || !lettered.some((q) => q.replace(/\s+/g, " ").includes(p.replace(/\s+/g, " "))))
    .join(", ");
}
