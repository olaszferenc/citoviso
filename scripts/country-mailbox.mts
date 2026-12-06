// ORSZÁGONKÉNTI POSTAFIÓK — létrehozás / ellenőrzés (tulaj 2026-11-30, ADR-0529; src/outreach/countryMailbox.ts).
//
// Minden ország-sorra (vagy a megadottakra) kiírja, melyik postafiók illeti meg (a saját feladónevéből,
// ékezet és cirill betű nélkül), megvan-e, és mit tenne. ALAPBÓL SZÁRAZ: semmit nem hoz létre, semmit nem ír.
// `--go`: létrehozza (a hosting postafiók-API-jával, ha COLD_MAILBOX_PROVIDER=websupport; különben csak
// felírja — mock), a már létezőnek a származtatott jelszót újra beállítja (idempotens), és az ország
// sorába írja (`sender_mailbox`; a régi név postafiókja a `sender_mailbox_old`-ba kerül, olvasva marad).
//
// ⛔ ÉLESI ÍRÁS: a `--go` az éles gépen a hosting API-t hívja és az éles DB-t írja — csak a koordinátor/tulaj
// kifejezett kérésére. Kell hozzá (éles .env): COLD_OUTREACH_FROM + COLD_OUTREACH_SMTP_URL (a hideg domain),
// COLD_MAILBOX_KEY (a jelszavak titka — ugyanaz a dev-gép .env-jében is, a válaszolvasónak),
// COLD_MAILBOX_HOSTING_ID, COLD_MAILBOX_DOMAIN_ID, WEBSUPPORT_API_KEY/_SECRET.
//
// `--fill-name` (tulaj 2026-12-06: „Minden ország saját személynév-specifikus feladóként szerepel … külön generált
// e-mail-címről”): a saját feladónév nélküli ország a gép javaslatát kapja (senderNameBank, az ország nyelvén —
// HU is), a postafiók ebből készül. Száraz módban csak kiírja a javaslatot; `--go` mellett a sorba írja
// (country.sender_name), és utána ugyanebben a futásban létrehozza a postafiókot.
//
// Usage: npx tsx scripts/country-mailbox.mts [--go] [--force] [--fill-name] [HU HR …]
import { config } from "../src/config.js";
import { allCountriesSync, refreshCountries } from "../src/country.js";
import { db } from "../src/db/client.js";
import { countrySenderName } from "../src/outreach/countrySender.js";
import { suggestSenderName } from "../src/outreach/senderNameBank.js";
import { coldMailDomain, expectedMailbox, mailboxRequired, provisionCountryMailbox, replyMailboxes } from "../src/outreach/countryMailbox.js";

const args = process.argv.slice(2);
const GO = args.includes("--go");
const FORCE = args.includes("--force");
const FILL_NAME = args.includes("--fill-name");
const only = args.filter((a) => /^[A-Za-z]{2}$/.test(a)).map((a) => a.toUpperCase());

await refreshCountries();
const domain = coldMailDomain();
const provider = config.coldOutreach.mailboxProvider;
console.log(`hideg domain: ${domain || "— (nincs COLD_OUTREACH_FROM)"} · szolgáltató: ${provider} · ${GO ? "VÉGREHAJTÁS (--go)" : "SZÁRAZ (semmit nem ír; --go hajtja végre)"}`);
if (!domain) {
  console.error("❌ nincs hideg sáv (COLD_OUTREACH_FROM) — postafiók-domain nélkül nincs mit létrehozni.");
  process.exit(2);
}
if (GO && provider === "websupport") {
  const miss = [
    ["COLD_MAILBOX_KEY", config.coldOutreach.mailboxKey],
    ["COLD_MAILBOX_HOSTING_ID", config.coldOutreach.mailboxHostingId],
    ["COLD_MAILBOX_DOMAIN_ID", config.coldOutreach.mailboxDomainId],
    ["COLD_OUTREACH_SMTP_URL", config.coldOutreach.smtpUrl],
  ].filter(([, v]) => !v).map(([k]) => k);
  if (miss.length) {
    console.error(`❌ hiányzik: ${miss.join(", ")}`);
    process.exit(2);
  }
}

let failed = 0;
if (FILL_NAME) {
  for (const c of allCountriesSync().filter((x) => !only.length || only.includes(x.iso2))) {
    if (countrySenderName(c.iso2)) continue;
    const name = suggestSenderName(c.iso2, c.defaultLang);
    if (!name) {
      failed++;
      console.error(`❌ ${c.iso2}: nincs saját feladónév, és a gép nem tud javasolni (${c.defaultLang} nyelv nincs a névtárban) — Országok › Kiküldés › Feladó neve`);
      continue;
    }
    console.log(`${GO ? "✅" : "→"} ${c.iso2}: feladónév ${GO ? "beírva" : "lenne"}: „${name}” → ${expectedMailbox(c.iso2, { iso2: c.iso2, senderName: name }) ?? "—"}`);
    if (GO) await db.updateTable("country").set({ sender_name: name } as never).where("iso2", "=", c.iso2).execute();
  }
  if (GO) await refreshCountries();
}
const rows = allCountriesSync().filter((c) => !only.length || only.includes(c.iso2));
for (const c of rows) {
  const want = expectedMailbox(c.iso2, c);
  const need = mailboxRequired(c.iso2);
  try {
    const r = await provisionCountryMailbox(c.iso2, { dryRun: !GO, force: FORCE });
    const mark = r.status === "skipped" ? (need ? "❌" : "·") : r.status === "planned" ? "→" : "✅";
    if (r.status === "skipped" && need) failed++;
    console.log(`${mark} ${c.iso2} ${c.senderName ?? "(nincs saját név)"} → ${want ?? "—"} · ${r.status} · ${r.detail}${c.senderMailboxOld.length ? ` · régi: ${c.senderMailboxOld.join(", ")}` : ""}`);
  } catch (err) {
    failed++;
    console.error(`❌ ${c.iso2} → ${want ?? "—"}: ${(err as Error).message}`);
  }
}
await refreshCountries();
console.log(`\nválaszolvasó fióklistája (${replyMailboxes().length}): ${replyMailboxes().join(", ") || "—"}`);
if (failed) {
  console.error(`\n❌ ${failed} ország postafiók nélkül marad (nem kész).`);
  process.exit(1);
}
process.exit(0);
