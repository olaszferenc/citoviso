/**
 * GOOGLE-HELYEZÉS HETI MÉRÉSE (tulaj 2026-12-04, ADR-0563) — citoviso-rank-check.timer futtatja 4 óránként, de egy
 * ügyfél csak akkor kerül sorra, ha a legutóbbi SIKERES mérése 7 napnál régebbi (= heti mérés; a bot-ellenőrzés
 * vagy üres találat miatt kimaradt ügyfelet a következő futás újrapróbálja).
 *
 * Minden élő, fizetős (előfizetéses) és próbás (aktív ingyenes próba, tulaj 2026-12-10), nem teszt ügyfélre EGY keresés: „{szállásnév} {település}” a böngészős
 * keresővel (Startpage = Google-találat). A saját oldal ORGANIKUS helye (szponzorált hirdetés nem hely) + ki áll
 * előtte + a Search Console átlagpozíciója → site_rank_check. Ha a saját oldal nem az első: javítási szabály
 * (src/visibility/rankCheck.ts fixActions) — újrarenderelés, ha az oldalból hiányzik a név/település/Térkép-link,
 * sitemap-újrabeküldés, és a 2. egymást követő tévesztésnél egy riasztás a ház-riasztási úton.
 *
 *   (alap, READ-ONLY)     kiírja, kik esedékesek; nem keres, nem ír.
 *   --go                  keres, tárol, javít, riaszt.
 *   --search              keres és kiírja az eredményt, de NEM tárol és nem javít (próba).
 *   --site <uuid>         csak ez az oldal (esedékességtől függetlenül).
 *   --include-test        a teszt-ügyfeleket is (dev-próbához).
 *   --ai-proof off|on     a levél AI-mondatának gépi kapcsolója (app_setting ai_proof_sentence), és kilép.
 *
 * Kilépés: 0 = a futás lefutott (a kimaradt ügyfél újrapróbálódik), 1 = maga a futás hasalt el (→ OnFailure-levél).
 */
import { db } from "../src/db/client.js";
import { refreshCountries } from "../src/country.js";
import { alertHouse } from "../src/console/houseAlert.js";
import { setSetting } from "../src/console/appSettings.js";
import { AI_PROOF_SETTING } from "../src/outreach/searchProof.js";
import { RANK_PAUSE_MS, checkClient, isDue, rankClients } from "../src/visibility/rankCheckRun.js";

const argv = process.argv.slice(2);
const argOf = (k: string): string | null => {
  const i = argv.indexOf(k);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
};
const GO = argv.includes("--go");
const SEARCH = GO || argv.includes("--search");
const ONLY = argOf("--site");
const INCLUDE_TEST = argv.includes("--include-test");
const stamp = (): string => new Date().toISOString();

let code = 0;
try {
  const ai = argOf("--ai-proof");
  if (ai) {
    if (ai !== "on" && ai !== "off") throw new Error("--ai-proof on|off");
    await setSetting(AI_PROOF_SETTING, ai);
    console.log(`[${stamp()}] rank-check: az AI-mondat kapcsolója → ${ai}`);
  } else {
    await refreshCountries();
    const now = new Date();
    const all = await rankClients();
    const todo = all.filter((c) => (ONLY ? c.siteId === ONLY : isDue(c, now)) && (INCLUDE_TEST || ONLY || !c.test));
    console.log(
      `[${stamp()}] rank-check: ${all.length} élő oldal (${all.filter((c) => c.trial).length} próbás) · esedékes ${todo.length}` +
        (SEARCH ? (GO ? "" : " (PRÓBA: keres, nem ír)") : " (READ-ONLY: nem keresek; --go / --search)"),
    );
    if (!SEARCH) {
      for (const c of todo) console.log(`  ${c.siteId} · „${c.name} ${c.town ?? "?"}” · ${c.hosts.join(", ")}${c.test ? " · TESZT" : ""}${c.trial ? " · PRÓBA" : ""}`);
    } else {
      let i = 0;
      for (const c of todo) {
        if (i++ > 0) await new Promise((r) => setTimeout(r, RANK_PAUSE_MS));
        const o = await checkClient(c, { write: GO, alert: (subject, text) => alertHouse({ tag: "rank-check", subject, text }) });
        if (o.kind === "measured") {
          console.log(
            `  ✓ „${o.query}” → ${o.ownRank === null ? "nincs az első 10-ben" : `${o.ownRank}. hely`}` +
              ` · GSC ${o.gsc ?? "—"} · lépés: ${o.actions.join(", ") || "—"}` +
              (o.alt ? ` · egybeírva „${o.alt.query}” → ${o.alt.ownRank === null ? "nincs az első 10-ben" : `${o.alt.ownRank}.`} (csak tájékoztató)` : ""),
          );
        } else if (o.kind === "skipped") {
          console.log(`  – ${c.siteId}: kihagyva (${o.why})`);
        } else {
          console.log(`  ↻ ${c.siteId}: nincs mérés (${o.status}) — a következő futás újrapróbálja`);
          if (o.status === "blocked" || o.status === "busy" || o.status === "disabled") {
            const why =
              o.status === "blocked"
                ? "bot-ellenőrzést kért, vagy a közös keresősor szünetel"
                : o.status === "busy"
                  ? "a közös keresősor nem adott helyet a várakozási időn belül"
                  : "ki van kapcsolva (WEB_SEARCH_BROWSER=on kell)";
            console.log(`  ⛔ a kereső ${why} — a futás itt megáll`);
            break;
          }
        }
      }
    }
  }
} catch (e) {
  console.error(`[${stamp()}] rank-check HIBA: ${(e as Error).stack ?? e}`);
  code = 1;
}
await db.destroy();
process.exit(code);
