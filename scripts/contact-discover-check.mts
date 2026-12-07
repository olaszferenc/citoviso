// GUARD: a lead with NO e-mail gets one only when a source shows it AND the positive-evidence gate (ADR-0539)
// proves it is this lodging's, at this place (src/scraper/contactDiscover.ts; coordinator 2026-12-02, brief
// „1772 e-mail nélküli lead”).
// Run: npx tsx scripts/contact-discover-check.mts   (no DB, no network: fake pages + source reading)
//
// Asserts:
//   1. the own website (naming the town) shows info@<its domain> → own_domain / own_site, written;
//   2. two addresses on the own site: the one on the site's domain wins, the other is reported (alsoProven);
//   3. a DIRECTORY is no own site: the website's registrable domain is several leads' website → its address is
//      never proven by that site (tata.kornyeke.hu → info@kornyeke.hu);
//   4. a portal / aggregator „website” (bluepillow) → its info@ is refused by the deny rules, never chosen;
//   5. a same-lodging portal profile page shows a name-bearing gmail → proven; a namesake's profile (other town)
//      is not read as a source;
//   6. a ledger sighting refused earlier (accepted: false) is re-proven by the page, not taken as evidence;
//      an office address on the own site of a town (jegyzo@) is refused;
//   7. a site that names neither the lodging nor its town → nothing proven (the namesake's site);
//   7b. a THIRD PARTY's address is never chosen (dry run on prod 2026-12-02): the portal's own address on its
//      profile page (support@booked.net on x.booked.hu), the web agency's footer address on the own site
//      (hello@vortexpms.com beside the lodging's gmail), another lodging's address on a portal page
//      (info@chiantiapartments.hu for „Napsugár”);
//   7c. a CATALOGUE entry is no own site: a deep page (path/query) on a domain without the lodging's name → its
//      domain's address is the catalogue's (kulcsoshaz.hu/kulcsoshaz.php?sorszam=22003 → info@kulcsoshaz.hu);
//      on such an entry a free mailbox without the lodging's name is the agency's (kartolinatravel.com/?…&objekt=405 →
//      kartolinatravel@gmail.com), one with it stays;
//      a phone number's digits glued before an address („185foglalas@” beside „foglalas@”) are dropped;
//   7d. a portal's brand word is no name: „The Villa Adriatic” (Gradac) is not named by croatian-adriatic.eu's page of
//      Villa Bosac, Gradac (withoutHostWords, contactEvidence.ts — the typed-address gate shares it); a per-lodging
//      subdomain (maris-blace.example-portal.hr) still names its lodging;
//   7e. HANDBACK: the gate's handed-back address is never chosen again; another proven address is;
//   7g. OWN SITE FIRST: an address read on the own site (contact / imprint page, footer) beats every name-built or
//      searched candidate, whatever the evidence kind; an „Impressum” link counts as a contact page;
//   9e. a blocked day is remembered apart from the per-lead markers (raw.contactSearchBlock), so the blocked lead's
//      retry cannot erase it and reset the learnt cap;
//   9. E-MAIL SEARCH (contact-search-run.mts): off unless CONTACT_SEARCH=on; per-engine daily cap, none after a
//      block; the engine per country from the lexicon; a search hit's address passes only through the same gate.
//   8. WIRING: the runner writes raw.email + raw.contactEvidence only while the lead has no address, drops an
//      address found for two leads or carried by another lead, and the evidence unit runs it.
//
// Mutation-verified (2026-12-02), each RED, restored → GREEN:
//   · discoverOwnSite without the directory test → 3 red;
//   · discoverContact without foreignMailboxReason → 6 red (jegyzo@; the aggregator of 4 the gate refuses by itself);
//   · candidates written without findContactEvidence (first candidate wins) → 7 red;
//   · the domain tie-break removed → 1/2 red;
//   · the runner's shared-address drop removed → 8 red;
//   · thirdPartyMailbox → false → every 7b line red;
//   · withoutHostWords → identity → 7d red;
//   · isDeepPage → false → 7c catalogue red (both lines); the glued-digits filter removed → 7c digits red.
import { readFileSync } from "node:fs";
import type { EvidenceLead, Fetcher } from "../src/scraper/contactEvidence.js";
import { directorySitesOf, discoverContact, discoverOwnSite, ownSiteFirst } from "../src/scraper/contactDiscover.js";

let fails = 0;
const ok = (cond: boolean, msg: string): void => {
  console.log(`${cond ? "✓" : "✗"} ${msg}`);
  if (!cond) fails++;
};
const pages = (m: Record<string, string>): Fetcher => async (url) => m[url] ?? null;
const now = new Date("2026-12-02T20:00:00Z");
const none = new Set<string>();
const base = (o: Partial<EvidenceLead>): EvidenceLead => ({ name: "Papoula Vendégház", email: null, city: "Tihany", country: "HU", lat: 46.91, lng: 17.89, ...o });

// 1 + 2
{
  const lead = base({ website: "https://papoula.hu/" });
  const r = await discoverContact(
    lead,
    pages({
      "https://papoula.hu/": `<html><h1>Papoula Vendégház Tihany</h1><a href="/kapcsolat">Kapcsolat</a> papoula.tihany@gmail.com · info@papoula.hu</html>`,
      "https://papoula.hu/kapcsolat": `<p>Írjon: info@papoula.hu</p>`,
    }),
    none,
    now,
  );
  ok(r.chosen?.email === "info@papoula.hu", `1/2 az own site domainjén lévő cím nyer (kapott: ${r.chosen?.email} ${r.chosen?.evidence.kind})`);
  ok(r.alsoProven.includes("papoula.tihany@gmail.com"), "2 a másik igazolt cím jelentve, nem írva");
}
// 3 directory
{
  const dirs = directorySitesOf([
    { leadName: "Wagner Apartman Tata", website: "http://www.tata.kornyeke.hu/wagner-apartman-tata" },
    { leadName: "Öreg-tó Panzió", website: "http://tata.kornyeke.hu/oreg-to" },
    { leadName: "Gerecse Vendégház", website: "http://www.kornyeke.hu/gerecse" },
  ]);
  ok(dirs.has("kornyeke.hu"), "3 a több lead honlapjaként szereplő domain katalógus");
  ok(discoverOwnSite("http://www.tata.kornyeke.hu/wagner-apartman-tata", dirs) === null, "3 katalógus nem saját honlap");
  const lead = base({ name: "Wagner Apartman Tata", city: "Tata", website: "http://www.tata.kornyeke.hu/wagner-apartman-tata" });
  const r = await discoverContact(lead, pages({ "http://www.tata.kornyeke.hu/wagner-apartman-tata": "<h1>Wagner Apartman Tata</h1> info@kornyeke.hu" }), dirs, now);
  ok(r.chosen === null, `3 info@kornyeke.hu nem igazolt (kapott: ${r.chosen?.email})`);
}
// 4 aggregator website
{
  const url = "https://br.bluepillow.com/search/5accdd7b7c00cb17a4a8f36a?dest=bkng&cat=Apartment";
  const lead = base({ name: "OKKER Apartman", city: "Gyula", website: url });
  const r = await discoverContact(lead, pages({ [url]: "<h1>OKKER Apartman Gyula</h1> info@bluepillow.com" }), none, now);
  ok(r.chosen === null, `4 aggregátor címe nem választható (kapott: ${r.chosen?.email})`);
}
// 5 portal profile
{
  const lead = base({
    name: "Napfény Apartman",
    city: "Bogács",
    portalProfiles: [
      { url: "https://portal.example/napfeny-bogacs", title: "Napfény Apartman Bogács", city: "Bogács" },
      { url: "https://portal.example/napfeny-siofok", title: "Napfény Apartman Siófok", city: "Siófok" },
    ],
  });
  const r = await discoverContact(
    lead,
    pages({
      "https://portal.example/napfeny-bogacs": "<h1>Napfény Apartman — Bogács</h1> napfenyapartman.bogacs@gmail.com",
      "https://portal.example/napfeny-siofok": "<h1>Napfény Apartman — Siófok</h1> napfeny.siofok@gmail.com",
    }),
    none,
    now,
  );
  ok(r.chosen?.email === "napfenyapartman.bogacs@gmail.com", `5 az azonos szállás adatlapjáról igazolt (kapott: ${r.chosen?.email} ${r.chosen?.evidence.kind})`);
  ok(!r.candidates.some((c) => c.email === "napfeny.siofok@gmail.com"), "5 a névrokon adatlapja nem forrás");
}
// 6 ledger re-proof + office address
{
  const lead = base({
    name: "Rózsa Vendégház",
    city: "Kocsér",
    website: "https://rozsavendeghaz.hu/",
    contacts: [
      { kind: "email", value: "foglalas@rozsavendeghaz.hu", source: "own_site", accepted: false, rejectedReason: "régi szabály" },
      { kind: "email", value: "jegyzo@kocser.hu", source: "web_snippet", accepted: false },
    ],
  });
  const r = await discoverContact(lead, pages({ "https://rozsavendeghaz.hu/": "<h1>Rózsa Vendégház Kocsér</h1> foglalas@rozsavendeghaz.hu" }), none, now);
  ok(r.chosen?.email === "foglalas@rozsavendeghaz.hu", `6 a napló elutasított sorát az oldal igazolja (kapott: ${r.chosen?.email})`);
  ok(r.refused.some((x) => x.email === "jegyzo@kocser.hu") && r.chosen?.email !== "jegyzo@kocser.hu", "6 hivatali cím elutasítva");
}
// 7 namesake site
{
  const lead = base({ name: "Molnár Panzió", city: "Eger", website: "https://molnar.hu/" });
  const r = await discoverContact(lead, pages({ "https://molnar.hu/": "<h1>Molnár Kft. — Chevrolet márkakereskedés Budapest</h1> chevrolet@molnar.hu" }), none, now);
  ok(r.chosen === null, `7 névrokon oldaláról semmi (kapott: ${r.chosen?.email})`);
}
// 7b third parties
{
  const prof = "https://napsugar-apartman-sarvar.booked.hu/";
  const lead = base({ name: "Napsugár Apartman", city: "Sárvár", portalProfiles: [{ url: prof, title: "Napsugár Apartman Sárvár", city: "Sárvár" }] });
  const r = await discoverContact(lead, pages({ [prof]: "<h1>Napsugár Apartman — Sárvár</h1> Help: support@booked.net" }), none, now);
  ok(r.chosen === null, `7b a portál saját címe a saját oldalán nem a szállásé (kapott: ${r.chosen?.email})`);
  const lead2 = base({ name: "Family Apartman", city: "Eplény", website: "http://www.apartman-family.hu/" });
  const r2 = await discoverContact(
    lead2,
    pages({ "http://www.apartman-family.hu/": "<h1>Family Apartman Eplény</h1> familyapartman.epleny@gmail.com · Foglalási rendszer: hello@vortexpms.com" }),
    none,
    now,
  );
  ok(r2.chosen?.email === "familyapartman.epleny@gmail.com" && !r2.alsoProven.includes("hello@vortexpms.com"), `7b az ügynökség lábléc-címe nem választható (kapott: ${r2.chosen?.email}, más: ${r2.alsoProven.join(",")})`);
  const lst = "https://www.bfp.hu/accommodation/napsugar_apartman/";
  const lead3 = base({ name: "Napsugár", city: "Balatonfüred", listings: [{ url: lst, title: "Napsugár apartman" }] });
  const r3 = await discoverContact(lead3, pages({ [lst]: "<h1>Napsugár apartman, Balatonfüred</h1> info@chiantiapartments.hu" }), none, now);
  ok(r3.chosen === null, `7b másik szállás címe a portál-oldalon nem választható (kapott: ${r3.chosen?.email})`);
}
// 7c catalogue entry + glued digits
{
  const url = "https://www.kulcsoshaz.hu/kulcsoshaz.php?sorszam=22003";
  const lead = base({ name: "Somlyóvári Kulcsosház", city: "Tarján", website: url });
  const r = await discoverContact(lead, pages({ [url]: "<h1>Somlyóvári Kulcsosház, Tarján</h1> info@kulcsoshaz.hu" }), none, now);
  ok(r.chosen === null, `7c katalógus-bejegyzés címe nem a szállásé (kapott: ${r.chosen?.email})`);
  const ag = "https://www.kartolinatravel.com/?l=en&ispis=smjestaj&objekt=405";
  const leadA = base({ name: "Vacation House Bračuta", city: "Pučišća", country: "HR", website: ag });
  const rA = await discoverContact(leadA, pages({ [ag]: "<h1>Vacation House Bračuta — Pučišća</h1> kartolinatravel@gmail.com · bracuta.pucisca@gmail.com" }), none, now);
  ok(rA.chosen?.email === "bracuta.pucisca@gmail.com" && !rA.alsoProven.includes("kartolinatravel@gmail.com"), `7c katalógus-bejegyzésen az iroda gmailje nem választható (kapott: ${rA.chosen?.email}, más: ${rA.alsoProven.join(",")})`);
  const lead2 = base({ name: "Korall Apartman", city: "Balatonfűzfő", website: "http://www.korallapartman.hu/" });
  const r2 = await discoverContact(lead2, pages({ "http://www.korallapartman.hu/": "<h1>Korall Apartman Balatonfűzfő</h1> +36 30 123 4185foglalas@korallapartman.hu · foglalas@korallapartman.hu" }), none, now);
  ok(r2.chosen?.email === "foglalas@korallapartman.hu" && !r2.candidates.some((c) => c.email.startsWith("4185")), `7c a ráragadt számjegyek nélküli cím marad (kapott: ${r2.chosen?.email})`);
}
// 7d portal brand word
{
  const lst = "https://www.croatian-adriatic.eu/accommodation/villa-bosac-gradac.html";
  const lead = base({ name: "The Villa Adriatic", city: "Gradac", country: "HR", listings: [{ url: lst, title: "Villa Bosac" }] });
  const r = await discoverContact(lead, pages({ [lst]: "<title>Croatian Adriatic</title><h1>Villa Bosac, Gradac</h1> jopeko@inet.hr" }), none, now);
  ok(r.chosen === null, `7d a portál márkaszava nem nevezi meg a szállást (kapott: ${r.chosen?.email})`);
  const sub = "https://maris-blace.adriaportal.hr/";
  const lead2 = base({ name: "Apartman Maris", city: "Blace", country: "HR", listings: [{ url: sub, title: "Maris" }] });
  const r2 = await discoverContact(lead2, pages({ [sub]: "<h1>Apartman Maris — Blace</h1> apartmanmaris3@gmail.com" }), none, now);
  ok(r2.chosen?.email === "apartmanmaris3@gmail.com", `7d a szállásonkénti aldomain neve megmarad (kapott: ${r2.chosen?.email})`);
}
// 7f the portal's own free mailbox; a name of lodging-type words only (prod 2026-12-03, two handback replacements)
{
  const lst = "https://szallashirdeto.hu/index.php?view=showad&adid=21824";
  const lead = base({ name: "Krisztina Vendégház", city: "Hajdúszoboszló", listings: [{ url: lst, title: "Krisztina Vendégház" }] });
  const r = await discoverContact(lead, pages({ [lst]: "<h1>Krisztina Vendégház, Hajdúszoboszló</h1> Hirdetés feladás: szallashirdeto@gmail.com" }), none, now);
  ok(r.chosen === null, `7f a portál márkanevét viselő ingyenes postafiók a portálé (kapott: ${r.chosen?.email})`);
  const cat = "https://www.kastelyszallokhotelek.hu/szent-hubertus-kastelyhotel-sobor/index.hu.html";
  const lead2 = base({ name: "Kastélyszálló", city: "Sobor", website: cat });
  const r2 = await discoverContact(lead2, pages({ [cat]: "<h1>Szent Hubertus Kastélyhotel, Sobor</h1> info@kastelyszallokhotelek.hu" }), none, now);
  ok(r2.chosen === null, `7f csak típusszóból álló név („Kastélyszálló”) nem nevez meg katalógus-domaint (kapott: ${r2.chosen?.email})`);
  const { isTypeCompound, namesTheLodging } = await import("../src/scraper/contactEvidence.js");
  const types = new Set(["kastely", "szallo", "vendeghaz"]);
  ok(isTypeCompound("kastelyszallo", types) && !isTypeCompound("krisztinavendeghaz", types) && namesTheLodging("zoldligetvendeghaz", "Zöld Liget Vendégház", "Pécs"), "7f típusszó-összetétel felismerve, valódi név megmarad");
}
// 7e handback exclude
{
  const lead = base({ name: "Papoula Vendégház", website: "https://papoula.hu/" });
  const r = await discoverContact(lead, pages({ "https://papoula.hu/": "<h1>Papoula Vendégház Tihany</h1> info@papoula.hu · papoula.tihany@gmail.com" }), none, now, new Set(["info@papoula.hu"]));
  ok(r.chosen?.email === "papoula.tihany@gmail.com" && !r.candidates.some((c) => c.email === "info@papoula.hu"), `7e a visszaküldött cím nem választható, másik igazolt igen (kapott: ${r.chosen?.email})`);
}
// 7g OWN SITE FIRST (coordinator 2026-12-05, Hotel Mediteran, Zadar): the own site's contact / imprint page address
// beats a name-built or searched candidate; an „Impressum” link is read as a contact page
{
  const lead = base({
    name: "Hotel Mediteran", city: "Zadar", country: "HR", lat: 44.12, lng: 15.23, website: "http://www.mediteran.hr/", address: "Put Matije Gupca 19",
    contacts: [{ kind: "email", value: "info@hotelmediteran-zd.hr", source: "web_snippet", accepted: false, firstSeen: "2026-12-02" }],
  });
  const site = pages({
    "http://www.mediteran.hr/": '<h1>Hotel Mediteran Zadar</h1><a href="/kontakt/">Kontakt</a>',
    "http://www.mediteran.hr/kontakt/": "<h1>Hotel Mediteran</h1> Put Matije Gupca 19, 23000 Zadar · info@mediteran.hr",
  });
  const r = await discoverContact(lead, site, none, now, new Set(), [{ email: "hotelmediteran.zadar@gmail.com", seenIn: "search:google" }]);
  ok(r.chosen?.email === "info@mediteran.hr" && r.chosen.seen.seenIn === "own_site", `7g a saját honlap kapcsolat-oldalának címe nyer a névből képzett / keresőből jött jelölttel szemben (kapott: ${r.chosen?.email} [${r.chosen?.seen.seenIn}])`);
  ok(ownSiteFirst({ email: "a@b.hr", seenIn: "own_site" }) === 0 && ownSiteFirst({ email: "a@b.hr", seenIn: "search:google" }) === 1 && ownSiteFirst({ email: "a@b.hr", seenIn: "contacts:web_snippet" }) === 1, "7g ownSiteFirst: csak a saját oldalon látott cím áll elöl");
  const dr = readFileSync(new URL("../src/scraper/contactDiscover.ts", import.meta.url), "utf8");
  ok(/proven\.sort\(\(a, b\) => \{\s*const o = ownSiteFirst\(a\.seen\) - ownSiteFirst\(b\.seen\);\s*if \(o\) return o;/.test(dr), "7g a választás ELŐSZÖR a saját oldalt nézi, csak utána a bizonyíték fajtáját");
  const de = await discoverContact(
    base({ name: "Haus Alpenblick", city: "Mittenwald", country: "DE", lat: 47.44, lng: 11.26, website: "https://alpenblick-mittenwald.de/" }),
    pages({
      "https://alpenblick-mittenwald.de/": '<h1>Haus Alpenblick Mittenwald</h1><footer><a href="/impressum">Impressum</a></footer>',
      "https://alpenblick-mittenwald.de/impressum": "<h1>Haus Alpenblick</h1> Mittenwald · urlaub@alpenblick-mittenwald.de",
    }),
    none,
    now,
  );
  ok(de.chosen?.email === "urlaub@alpenblick-mittenwald.de", `7g az „Impressum” link kapcsolat-oldalként olvasva (kapott: ${de.chosen?.email})`);
}
// 8 wiring
{
  const run = readFileSync(new URL("./contact-discover-run.mts", import.meta.url), "utf8");
  ok(/'\{email\}'/.test(run) && /'\{contactEvidence\}'/.test(run), "8 a futtató raw.email + raw.contactEvidence-t ír");
  ok(/const guard = hb \? sql`lower\(btrim\(l\.raw->>'email'\)\) = \$\{hb\}` : sql`not \$\{LEAD_HAS_EMAIL_SQL\}`/.test(run) && /where l\.id = \$\{row\.id\} and \$\{guard\}/.test(run), "8 csak cím nélküli (vagy még a visszaküldött címet viselő) leadre ír");
  ok(/contactEvidenceTried'->'handback'->>'email' = lower\(btrim\(l\.raw->>'email'\)\)/.test(run), "8 a kapu visszaküldött leadjeit is felveszi (handback)");
  ok(/count\.get\(c\.email\) \?\? 0\) > 1 \|\| taken\.has\(c\.email\)/.test(run), "8 közös / más leadé cím nem íródik");
  const unit = readFileSync(new URL("../deploy/systemd/citoviso-contact-evidence.service", import.meta.url), "utf8");
  ok(/ExecStart=.*scripts\/contact-discover-run\.mts/.test(unit), "8 az egység futtatja a felfedezőt");
}

// 9 e-mail search from the box's IP
{
  const { budgetLeft, engineOf, engineFor, runShare, learntCap, mergeBlockMemory } = await import("./contact-search-run.mts");
  const { nextEmptyStreak, EMPTY_STREAK_BLOCK, EMPTY_PAGE } = await import("../src/scraper/sources/contactSearch.ts");
  const { externalLink, contactQuery, engineRedirect } = await import("../src/scraper/sources/contactSearch.js");
  const { config } = await import("../src/config.js");
  ok(engineOf("HU") === "google" && engineOf("HR") === "google" && engineOf("AT") === null, `9 a kereső az ország szótárából (HU ${engineOf("HU")}, HR ${engineOf("HR")}, AT ${engineOf("AT")})`);
  {
    // 12-06: a spent engine falls through to the country's next one with budget (HR: google → yandex)
    const m = (g: number, y: number) => new Map([["google", g], ["yandex", y]] as [never, number][]);
    ok(engineFor("HR", m(0, 5)) === "yandex" && engineFor("HR", m(3, 5)) === "google" && engineFor("HU", m(0, 5)) === null && engineFor("HR", m(0, 0)) === null,
      `9b a kimerült kereső helyett a következő kerettel rendelkező (HR 0/5 → ${engineFor("HR", m(0, 5))}, HU 0/5 → ${engineFor("HU", m(0, 5))})`);
  }
  ok(budgetLeft(150, 0, false) === 150 && budgetLeft(150, 140, false) === 10 && budgetLeft(150, 150, false) === 0 && budgetLeft(150, 3, true) === 0 && budgetLeft(0, 0, false) === 0 && budgetLeft(NaN, 0, false) === 0, "9 napi plafon: elfogy, blokk után aznap 0, hiányzó plafon = 0");
  {
    // Budapest is UTC+1 in December: 00:13 local = 23:13Z the day before.
    const at = (iso: string) => new Date(iso);
    const first = runShare(300, at("2026-12-04T23:13:00Z")); // 00:13 Budapest, 48 runs left
    ok(first === 7, "9 napi elosztás: éjfél után az első futás a 300-ból csak 7-et keres (nem mindet)", String(first));
    ok(runShare(140, at("2026-12-05T10:43:00Z")) === 6, "9 napi elosztás: 11:43-kor 140 maradék / 25 futás → 5,6 felfelé 6", String(runShare(140, at("2026-12-05T10:43:00Z"))));
    ok(runShare(150, at("2026-12-05T21:13:00Z")) === 10 && runShare(300, at("2026-12-05T22:43:00Z")) === 10, "9 napi elosztás: lemaradásban sem több futásonként 10-nél (a maradék elvész, nem egyszerre megy ki)", String(runShare(150, at("2026-12-05T21:13:00Z"))));
    ok(runShare(5, at("2026-12-05T22:43:00Z")) === 5, "9 napi elosztás: a nap utolsó futása a teljes maradékot viszi (ha ≤10)", String(runShare(5, at("2026-12-05T22:43:00Z"))));
    ok(runShare(0, at("2026-12-05T10:00:00Z")) === 0 && runShare(1, at("2026-12-05T00:13:00Z")) === 1, "9 napi elosztás: 0 maradék → 0, 1 maradék → 1", "");
    // Simulate a day of runs at :13/:43 with no block: the cap lasts until the evening, not 03:00.
    let left = 300, lastRun = "";
    for (let i = 0; i < 48; i++) {
      const t = new Date(Date.parse("2026-12-04T23:13:00Z") + i * 30 * 60_000);
      const n = runShare(left, t);
      left -= n;
      if (n > 0) lastRun = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(t);
    }
    ok(left <= 10 && lastRun >= "22:00", "9 napi elosztás: a 300 egész nap kitart, az utolsó keresés este van (futásonként ≤10, a maradék legfeljebb egy futásnyi)", `maradék ${left}, utolsó futás ${lastRun}`);
  }
  ok(process.env.CONTACT_SEARCH !== undefined || config.contactSearch === "off", "9 a keresés alapból KI (CONTACT_SEARCH nélkül)");
  const run = readFileSync(new URL("./contact-search-run.mts", import.meta.url), "utf8");
  const mainBody = run.slice(run.indexOf("async function main"));
  ok(mainBody.indexOf('config.contactSearch !== "on"') >= 0 && mainBody.indexOf('config.contactSearch !== "on"') < mainBody.indexOf("searchContacts("), "9 kikapcsolva a futás keresés előtt kilép");
  ok(/kind === "blocked"[\s\S]{0,400}blocked: true[\s\S]{0,200}break;/.test(run), "9 az első blokk leállítja a motort, és a jelölés aznapra lezárja");
  ok(/discoverContact\(/.test(run) && /not \$\{LEAD_HAS_EMAIL_SQL\}`\.execute\(trx\)/.test(run) && /taken\.has\(c\.email\)/.test(run), "9 csak a kapun igazolt, nem közös cím íródik, csak cím nélküli leadre");
  ok(externalLink("https://www.google.com/url?q=https://papoula.hu/&sa=U") === "https://papoula.hu/" && externalLink("https://yandex.com/search/?text=x") === null && externalLink("https://www.booking.com/hotel/hu/x.html") === "https://www.booking.com/hotel/hu/x.html", "9 a találat-link: a kereső saját oldala ki, a /url? burok kibontva");
  // Google's opaque result redirect (prod 2026-12-03: every block linked through it, every query read as "0 results")
  ok(engineRedirect("https://www.google.com/goto?url=CAESZg&gsessionid=x") !== null && engineRedirect("https://www.google.com/search?q=x") === null && engineRedirect("https://papoula.hu/goto") === null, "9 a Google /goto átirányítása felismerve");
  const cs = readFileSync(new URL("../src/scraper/sources/contactSearch.ts", import.meta.url), "utf8");
  ok(/blocks\.push\(\{ link, text: b\.text \}\)/.test(cs) && !/if \(link && b\.text\.trim\(\)\) blocks\.push/.test(cs) && /resolveRedirect\(page, via\)/.test(cs), "9 a link nélküli találat szövege is számít, a /goto linket a 302-ből oldja fel");
  ok(contactQuery('Papoula "Vendégház"', "Tihany", "email") === '"Papoula Vendégház" Tihany email', `9 a lekérdezés: ${contactQuery('Papoula "Vendégház"', "Tihany", "email")}`);
  // a snippet address: the lodging-named free mailbox passes by itself; a stranger's address on a hit page does not
  const lead = base({ name: "Veronika Vendégház", city: "Egerszalók" });
  const r1 = await discoverContact(lead, pages({}), none, now, new Set(), [{ email: "veronikavendeghazegerszalok@gmail.com", seenIn: "search:google", url: "https://www.facebook.com/x" }]);
  ok(r1.chosen?.email === "veronikavendeghazegerszalok@gmail.com", `9 a találati szövegből jött, a szállás nevét viselő cím igazolódik (kapott: ${r1.chosen?.email} ${r1.chosen?.evidence.kind})`);
  const r2 = await discoverContact(
    { ...lead, listings: [{ url: "https://katalogus.example/egerszalok" }] },
    pages({ "https://katalogus.example/egerszalok": "<h1>Szállások Egerszalókon</h1> Napfény Apartman: napfeny.kiado@gmail.com" }),
    none,
    now,
    new Set(),
    [{ email: "napfeny.kiado@gmail.com", seenIn: "search:google", url: "https://katalogus.example/egerszalok" }],
  );
  ok(!r2.chosen, `9 egy találati oldalon álló másik szállás címe nem igazolódik (kapott: ${r2.chosen?.email})`);
  // 9b the evidence phase (coordinator 2026-12-04): same counter, same block stop, its own share of the cap.
  ok(/raw->'contactEvidenceSearchTried'->>'at'/.test(run) && /union all/.test(run), "9b a napi számláló a bizonyíték-szakasz kereséseit is számolja");
  ok(/if \(Date\.now\(\) >= until \|\| blockedNow\.has\(engine\)\) break;/.test(run), "9b blokk után a bizonyíték-szakasz sem keres");
  ok(/findContactEvidence\(lead, fetchPage, search,/.test(run) && /contactEvidenceSearchTried/.test(run), "9b a bizonyíték-szakasz a kontakt-kapun ítél, saját jelölővel");
  ok(/left\.set\(e, Math\.max\(0, \(share\.get\(e\) \?\? 0\) - \(evByEngine\.get\(e\)\?\.length \?\? 0\)\)\)/.test(run), "9b a bizonyíték-szakasz része levonódik az utánpótlás e futásra jutó részéből");
  ok(/evLeft\.set\(e, Math\.min\(evLeft\.get\(e\) \?\? 0, share\.get\(e\)!\)\)/.test(run) && /share\.set\(e, runShare\(left\.get\(e\) \?\? 0, new Date\(\)\)\)/.test(run), "9 napi elosztás: a futás a runShare részét keresi (mindkét szakasz ebből)");
  {
    // A run of empty result pages from the prod IP is a soft block (prod 2026-12-04 21:13: 7 of 8 empty, the same
    // queries gave 9 results from the dev box): the engine stops for the day instead of burning the cap.
    const empty = { kind: "error" as const, why: `${EMPTY_PAGE} · nincs találati lista · /search · „x”` };
    const okPage = { kind: "ok" as const, blocks: [{ link: null, text: "x" }] };
    const other = { kind: "error" as const, why: "HTTP 500" };
    let n = 0;
    for (let i = 0; i < EMPTY_STREAK_BLOCK; i++) n = nextEmptyStreak(n, empty);
    ok(n === EMPTY_STREAK_BLOCK && EMPTY_STREAK_BLOCK === 3, "9c egymás után 3 üres oldal → puha tiltás", String(n));
    ok(nextEmptyStreak(2, okPage) === 0, "9c egy találatos oldal nullázza a sorozatot", "");
    ok(nextEmptyStreak(2, other) === 2, "9c más hiba (HTTP 500) nem üres oldal: nem számít, nem is nulláz", "");
    ok(/const soft = softBlock\(engine, out\);\s*if \(soft\) \{[\s\S]{0,900}blockedNow\.add\(engine\);\s*break;/.test(run), "9c az utánpótlás-szakasz a puha tiltásnál aznapra leáll", "");
    ok(!/softBlock\(engine, res\)/.test(run), "9c a bizonyíték-szakasz (pontos címre keres) üres oldala nem tiltás-jel", "");
    // 9d the cap learnt from a block (coordinator 2026-12-04): 80 % of the latest blocked day, for 7 days.
    ok(learntCap(300, [{ ageDays: 1, n: 190, blocked: true }]) === 152, "9d tegnapi tiltás 190 keresésnél → ma 152 (80%)", String(learntCap(300, [{ ageDays: 1, n: 190, blocked: true }])));
    ok(learntCap(300, [{ ageDays: 2, n: 100, blocked: true }, { ageDays: 1, n: 150, blocked: false }]) === 80, "9d a legutóbbi tiltásos nap számít, a tiszta nap nem emeli vissza 7 napon belül", "");
    ok(learntCap(300, [{ ageDays: 5, n: 400, blocked: true }]) === 300, "9d a tanult keret sosem több a beállítottnál", "");
    ok(learntCap(300, [{ ageDays: 8, n: 100, blocked: true }]) === 300 && learntCap(300, []) === 300, "9d 7 napnál régebbi tiltás / nincs tiltás → a beállított keret", "");
    ok(learntCap(300, [{ ageDays: 3, n: 120, blocked: true }, { ageDays: 1, n: 50, blocked: true }]) === 40, "9d két tiltásos nap közül a frissebb dönt", "");
    ok(/left\.set\(e, budgetLeft\(caps\.get\(e\) \?\? 0, /.test(run), "9d a futtató a tanult keretből számol", "");
    // 9e the blocked day survives the blocked lead's retry (prod 2026-12-05: the retry overwrote the only marker)
    {
      const retried = [{ engine: "google", age: 1, n: 175, blocked: false }];
      const merged = mergeBlockMemory(retried, [{ engine: "google", age: 1, n: 176 }]);
      const cap = learntCap(300, merged.filter((h) => h.engine === "google").map((h) => ({ ageDays: h.age, n: h.n, blocked: h.blocked })));
      ok(cap === 140, "9e a felülírt tiltásjelző után is 140 a keret (a megőrzött tiltásból)", String(cap));
      const only = mergeBlockMemory([], [{ engine: "google", age: 2, n: 23 }]);
      ok(only.length === 1 && only[0]!.blocked && only[0]!.n === 23, "9e a megőrzött tiltás jelző nélkül is tiltásos nap", "");
      const noYandex = mergeBlockMemory([{ engine: "yandex", age: 1, n: 40, blocked: false }], [{ engine: "google", age: 1, n: 50 }]);
      ok(!noYandex.find((h) => h.engine === "yandex")!.blocked, "9e a tiltás csak a saját keresőjét érinti", "");
      ok(/'\{contactSearchBlock\}'/.test(run) && /m->>'at' > coalesce\(raw->'contactSearchBlock'->>'at', ''\)/.test(run), "9e minden futás elején a tiltásjelző a megőrzött tiltásba kerül (csak frissebb írja felül)", "");
      ok(/const history = mergeBlockMemory\(historyRows, remembered\)/.test(run), "9e a tanult keret a megőrzött tiltásokat is olvassa", "");
    }
  }
  ok((config.contactSearchEvidenceCaps.google ?? 0) <= (config.contactSearchCaps.google ?? 0), "9b a bizonyíték-keret a napi plafonon belül van");
  ok((config.contactSearchEvidenceCaps.yandex ?? 0) > 0 && (config.contactSearchEvidenceCaps.yandex ?? 0) < (config.contactSearchCaps.yandex ?? 0), "9b a Yandex is ad bizonyíték-keresést a jóváhagyásra váró soroknak, és marad belőle az utánpótlásnak");
  const unit = readFileSync(new URL("../deploy/systemd/citoviso-contact-search.service", import.meta.url), "utf8");
  ok(/ExecStart=.*scripts\/contact-search-run\.mts/.test(unit), "9 az egység futtatja a keresőt");
}

console.log(fails ? `\n✗ contact-discover-check: ${fails} hiba` : "\n✓ contact-discover-check: minden rendben");
process.exit(fails ? 1 : 0);
