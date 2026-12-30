// GUARD: a lead reaches the owner's approval page only with POSITIVE evidence that its e-mail is THIS
// lodging's, at THIS place (ADR-0539, coordinator 2026-12-02 — the owner's direction after a day of
// per-report deny rules: Kocsér, Igar, Nemesbük, Várvölgy, Ecséd, Klára).
// Run: npx tsx scripts/contact-evidence-check.mts   (no DB, no network: fake pages + source reading)
//
// Asserts:
//   1. stored evidence: the address's domain is the own website's; the ledger saw it on the own site or
//      the Maps card; a portal profile of the SAME lodging (name + town / ≤1 km) carries it — and not:
//      a freemail address beside a website, a rejected sighting, a namesake's profile far away;
//   2. page reads: the own website (naming the lodging or its town) shows it → own_site; a namesake's
//      site that names neither → nothing; a listing page that shows it and names the lodging AND its
//      town → portal, one that does not name the town → nothing;
//   3. the open web: the address carries the lodging's name and a page showing it names the town →
//      named_web; the Klára case (klaravendeghazkisleta@ on a Kisléta page, lead in Somlóvásárhely) →
//      nothing; a curator-typed office address without any source (jegyzo@kocser.hu) → nothing;
//   4. evidence binds to the address: a changed e-mail has none;
//   4b. NOT LOOKED AT = NOT HELD (prod 2026-12-02: the first deploy held every lead with no stored
//      evidence and the owner's page showed 0): contactUnproven only after the runner tried the
//      CURRENT address; the runner's first pass is every never-looked-at lead (the backfill);
//   5. WIRING: listPendingApprovals filters on contactUnproven; the runner writes contactEvidence;
//      its timer is a prod timer and runs the runner.
//
// Mutation-verified (2026-12-02), each RED, restored → GREEN:
//   · (owner 2026-12-07: the page no longer filters on the evidence — only the send does)
//   · profileIsSameLodging without the place test → the far namesake's profile red;
//   · the own-site "names the lodging or its town" test dropped → the namesake's site red;
//   · namesTheTown → true in the web step → Klára red;
//   · the own-site "names the lodging or its town" test dropped → chevrolet@molnar.hu red;
//   · the town-named-address rule (townNotLodgingMailbox) dropped → informaciospont.paks@ red;
//   · contactUnproven without the "tried this address" test (= the 12-02 deploy) → 4b red;
//   · namedMailboxEvidence without the free-provider / lodging-domain test → bfnp.hu red;
//   · namedMailboxEvidence without foreignMailboxReason → Klára red;
//   · distinctiveNameWords without the nameCommonWords filter → mariasplace2@ / villasweetdreams5@ red;
//   · namedMailboxEvidence without the two-words-or-town test → ljubica@ / laurabanyasz95@ red;
//   · namedMailboxEvidence without the provider-country test → ivanamarija@freemail.hu red;
//   · isStreetName not read by namesTheLodging → „Dákó utca” red;
//   · isBotWallUrl → false → every 4d line red.
import { readFileSync } from "node:fs";
import {
  findContactEvidence,
  contactUnproven,
  namedMailboxEvidence,
  isStreetName,
  namesTheLodging,
  NAMED_MAILBOX_RULE,
  placeNameWords,
  tradeMailboxWord,
  foreignTypeWithStranger,
  isPlaceWord,
  hasContactEvidence,
  storedEvidence,
  ownWebsite,
  domainNamesLodging,
  evidenceLeadFromRaw,
  CONTRA_RULE,
  contradictingMailbox,
  otherTypeMailbox,
  contradictionHold,
  publicDomainOf,
  placeholderMailbox,
  namedDomainOf,
  singleEverydayName,
  addressConflict,
  namedAsLodging,
  postalAddresses,
  ADDRESS_RULE,
  type EvidenceLead,
  type Fetcher,
  type Searcher,
} from "../src/scraper/contactEvidence.js";
import { foreignMailboxReason } from "../src/scraper/foreignMailbox.js";
import { curatorSourceUrl } from "../src/console/data.js";
import { CONTACT_HOLD_PREFIX, contactHoldDecision, contactSendHold } from "../src/outreach/contactHold.js";
import { cleanEmailAddress, validEmailSyntax, lookalikeProviderDomain, collectiveLodgingDomain, mailboxDefect, otherSettlementNamed, withoutHostWords, namesTheTown, givenNameOnly, labelledAddressElsewhere, townPageTies } from "../src/scraper/contactEvidence.js";
import { classifyWebsite, isBotWallUrl, ownSiteSightingIsForeign } from "../src/scraper/qualify.js";

const ROOT = new URL("..", import.meta.url).pathname;
const fails: string[] = [];
{
  // coordinator 12-06: the town gallery's mailbox off its own site never proves a lodging (Vaszary Secret Nest)
  const m = await import("../src/scraper/contactEvidence.js");
  if (m.institutionMailbox("vaszarygaleria@furedkult.hu", { name: "Vaszary Secret Nest" }) === null) fails.push("a galéria / kulturális intézmény postafiókja nem ismerszik fel");
  if (m.institutionMailbox("info@galeriapanzio.hu", { name: "Galéria Panzió" }) !== null) fails.push("a nevében galériát viselő szállás címe intézménynek számít");
  // WEBMAKER_RULE: the web designer's address on the own site (Villa Olga, webarba@gmail.com, coordinator 12-07).
  const olga = { name: "Apartments Villa Olga", city: "Janjići" };
  const olgaHtml = `<head><meta name="author" content="WebArba.hr" /></head><body><h1>Villa Olga</h1> apartments Janjići
    <div>villa olga @ 2009 ::: realisation <a href="mailto:webarba@gmail.com">weBARba</a> ::: valid XHTML</div></body>`;
  if (!m.webmakerAddress(olgaHtml, "webarba@gmail.com", olga)) fails.push("a honlapkészítő címe (realisation + meta author) a saját oldalon nem ismerszik fel");
  if (!m.webmakerAddress(`<p>Kontakt: villa@olga.hr</p><footer>Izrada: <a href="mailto:studio.pixel@gmail.com">Pixel</a></footer>`, "studio.pixel@gmail.com", olga)) fails.push("a láblécbeli „Izrada:” készítő-cím nem ismerszik fel");
  if (!m.webmakerAddress(`<meta name="generator" content="Pixelmedia CMS"><p>info: pixelmedia.web@gmail.com</p>`, "pixelmedia.web@gmail.com", olga)) fails.push("a meta generatorhoz illő cím nem ismerszik fel");
  if (m.webmakerAddress(`<meta name="author" content="Villa Olga"><p>Kontakt: <a href="mailto:villaolga@gmail.com">villaolga@gmail.com</a></p><footer>Design by Pixel</footer>`, "villaolga@gmail.com", olga)) fails.push("a szállás nevét viselő cím készítőnek számít");
  const sobol = { name: "Kuća Sobol", city: "Kočičin" };
  if (!m.webmakerAddress(`<p>Kontakt: <a href="mailto:marko@email.com">x</a></p><footer>© 2015 Sobol &amp; <a href="mailto:marko@crospot.net">CroSpot</a></footer>`, "marko@crospot.net", sobol, "http://www.sobol.hr/")) fails.push("a „© … & ügynökség” lábléc-kredit címe nem ismerszik fel");
  if (m.webmakerAddress(`<footer>© 2015 Kuća Sobol · <a href="mailto:info@sobol.hr">info@sobol.hr</a></footer>`, "info@sobol.hr", sobol, "http://www.sobol.hr/")) fails.push("a saját domainű © melletti cím készítőnek számít");
  if (m.webmakerAddress(`<footer>© 2020 Ivan Marić, <a href="mailto:ivan.maric@gmail.com">ivan.maric@gmail.com</a></footer>`, "ivan.maric@gmail.com", sobol, "http://www.sobol.hr/")) fails.push("a © melletti freemail tulaj-cím készítőnek számít");
  if (m.webmakerAddress(`<meta name="author" content="Kovács Márta"><p>Elérhetőség: kovacs.marta@gmail.com</p><footer>Készítette: Pixel Studio</footer>`, "kovacs.marta@gmail.com", { name: "Márta Vendégház", city: "Tihany" })) fails.push("a saját oldalát aláíró tulaj címe készítőnek számít");
  const v = { name: "Vaszary Secret Nest", city: "Balatonfüred", country: "HU", address: "Vaszary Gábor u. 18", email: "vaszarygaleria@example.hu", website: "https://vaszarygaleria.hu/",
    contacts: [{ kind: "email", value: "vaszarygaleria@example.hu", source: "curator", sourceUrl: "https://vaszarygaleria.hu/", accepted: true }] };
  if (m.storedEvidence(v as never, new Date())) fails.push("a saját oldali naplósor oldal-olvasás nélkül igazol");
}
{
  // coordinator 12-06: a name-bearing mailbox off a trade section's page (a café, a winery) proves only with the lead's
  // phone or street and a lodging word there (Caffe bar Škor ✗, OPG „Rubin” ✓); a curator-revoked address never
  // comes back from the ledger
  const m = await import("../src/scraper/contactEvidence.js");
  const d = await import("../src/scraper/contactDiscover.js");
  if (!m.tradeSectionPage("https://www.tz-komiza.hr/gdje-jesti/caffe-bar-skor") || !m.tradeSectionPage("https://visitjelsa.hr/hr/Gastronomija-Vino/opg-rubin/")) fails.push("a vendéglátó-/termelőlap nem ismerszik fel");
  if (m.tradeSectionPage("https://www.tz-komiza.hr/smjestaj/apartman-skor") || m.tradeSectionPage("https://barbara-apartmani.hr/") || m.tradeSectionPage("https://www.solin-info.com/smjestaj-i-gastronomija/smjestaj/apartman-julie")) fails.push("szállás- vagy saját oldal vendéglátólapnak számít");
  const cafe = "Caffe bar Škor Adresa: Škor ulica 9, Komiža Mobitel: 00 385(0)95 901 3507 Email: skorkomiza@gmail.com";
  const skor = { name: "Apartman Škor", city: "Komiža", country: "HR", phone: "+385998648513", address: "Ul. Petrićova Stroda 1", email: "skorkomiza@gmail.com",
    contacts: [{ kind: "email", value: "skorkomiza@gmail.com", source: "curator", sourceUrl: "https://www.tz-komiza.hr/gdje-jesti/caffe-bar-skor", accepted: true }] };
  if (await m.findContactEvidence(skor as never, async (u: string) => (u.includes("caffe-bar-skor") ? cafe : null), null, new Date(), {})) fails.push("a kávézó lapjáról jött névre szóló postafiók igazol (Škor)");
  const opg = "OPG Rubin, Jelsa. Obitelj se bavi i turizmom, točnije pružanjem usluga smještaja. Tel: +385 91 588 1007 rubin@st.t-com.hr";
  const rubin = { name: "Rubin Jelsa", city: "Jelsa", country: "HR", phone: "+385915881007", email: "rubin@st.t-com.hr", portalProfiles: [{ url: "https://visitjelsa.hr/hr/Gastronomija-Vino/opg-rubin/", city: "Jelsa", title: "OPG Rubin" }],
    contacts: [{ kind: "email", value: "rubin@st.t-com.hr", source: "curator", sourceUrl: "https://visitjelsa.hr/hr/Gastronomija-Vino/opg-rubin/", accepted: true }] };
  const ev = await m.findContactEvidence(rubin as never, async (u: string) => (u.includes("opg-rubin") ? opg : null), null, new Date(), {});
  if (ev && ev.tradeRule !== m.TRADE_RULE) fails.push("a bizonyíték nem viseli a vendéglátólap-szabály számát");
  if (!d.revokedEmails({ contacts: [{ kind: "email", value: "skorkomiza@gmail.com", source: "curator", accepted: false, revokedAt: "2026-12-06" }] } as never).has("skorkomiza@gmail.com")) fails.push("a kurátor által levett cím nem ismerszik fel");
  if (!d.revokedEmails({ email: "", emailCuratedAt: "2026-12-06T20:05:05Z", contacts: [{ kind: "email", value: "x@gmail.com", source: "curator", accepted: true, firstSeen: "2026-12-05T10:00:00Z" }] } as never).has("x@gmail.com")) fails.push("a kurátori döntés előtt látott, a leadről levett cím nem számít visszavontnak");
  if (d.revokedEmails({ email: "x@gmail.com", emailCuratedAt: "2026-12-06T20:05:05Z", contacts: [{ kind: "email", value: "x@gmail.com", source: "curator", accepted: true, firstSeen: "2026-12-05T10:00:00Z" }] } as never).size) fails.push("a lead mai címe visszavontnak számít");
  const data = (await import("node:fs")).readFileSync(new URL("../src/console/data.ts", import.meta.url), "utf8");
  if (!/revokedAt: now\.toISOString\(\)/.test(data)) fails.push("a kurátori mentés nem jelöli a levett címet a naplóban");
}
{
  // coordinator 12-06: a person-named Maps point (no review, no website, a hotel-like or no category) proves only off a
  // page showing a lodging — „Kívés András” (Parád, a craft workshop's mailbox)
  const m = await import("../src/scraper/contactEvidence.js");
  const point = { category: "Szálloda", rating: null, ratingCount: 0, website: null };
  if (!m.personNamedPoint({ name: "Kívés András", city: "Parád", country: "HU", mapsPoint: point })) fails.push("a személynevű pont nem ismerszik fel (Kívés András)");
  if (m.personNamedPoint({ name: "Kívés András", city: "Parád", country: "HU", mapsPoint: { ...point, ratingCount: 12, rating: 4.6 } })) fails.push("az értékelt pont személynevűnek számít");
  if (m.personNamedPoint({ name: "Kovács Vendégház", city: "Eger", country: "HU", mapsPoint: point })) fails.push("a szállásszót viselő név személynévnek számít");
  if (m.personNamedPoint({ name: "Kívés András", city: "Parád", country: "HU", mapsPoint: { ...point, category: "Vendégház" } })) fails.push("a vendégház kategóriájú pont személynevűnek számít");
  const kives = { name: "Kívés András", city: "Parád", country: "HU", email: "kives.manufaktura@gmail.com", mapsPoint: point };
  if (await m.findContactEvidence(kives as never, async () => null, null, new Date(), {})) fails.push("a személynevű pont címe a név alapján igazol");
  const shop = "Kívés András kézműves műhely, Parád. Fafaragás, ajándéktárgyak. kives.manufaktura@gmail.com";
  if (await m.findContactEvidence({ ...kives, website: "https://kives-manufaktura.hu/" } as never, async (u: string) => (u.includes("kives") ? shop : null), null, new Date(), {})) fails.push("a személynevű pont címe szállás-jel nélküli oldalról igazol");
  const run = (await import("node:fs")).readFileSync(new URL("./contact-evidence-run.mts", import.meta.url), "utf8");
  if (!/personRejudge\.has\(r\.id\)/.test(run) || !/mapsPoint: await mapsPointOf\(r\.id\)/.test(run)) fails.push("a futtató nem nézi újra a személynevű pontok tárolt bizonyítékát");
}
{
  // cit97b73b2b 12-06: a portal's / listing service's own mailbox (support@booked.net on a booked.hu listing) never proves
  const m = await import("../src/scraper/contactEvidence.js");
  for (const bad of ["support@booked.net", "info@booking.com"]) if (!m.portalMailbox(bad)) fails.push(`a portál saját címe nem ismerve: ${bad}`);
  if (m.portalMailbox("info@bookedapartman.hu") || m.portalMailbox("kovacs@gmail.com")) fails.push("a szállás saját címe portál-címnek számít");
  const noe = { name: "Noé bárkája Vendégház", city: "Nagyrákos", country: "HU", email: "support@booked.net", portalProfiles: [{ url: "https://noe-barkaja-vendeghaz-nagyrakos.booked.hu/", city: "Nagyrákos", title: "Noé bárkája Vendégház" }] };
  if (await m.findContactEvidence(noe as never, async () => "Noé bárkája Vendégház, Nagyrákos, Fő u. 1. Kapcsolat: support@booked.net", null, new Date(), {})) fails.push("a portál saját címe portál-bizonyítékkal igazol");
  if (!m.staleEvidenceWhy("support@booked.net", { email: "support@booked.net", kind: "portal", addrRule: 99 })) fails.push("a kapu átengedi a portál saját címét tárolt bizonyítékkal");
}
{
  // prod 12-06: a news portal on the address's domain is no own site (kontakt@danica.hr); the end or a slip of a name
  // word in a mailbox is no other lodging (vendeghazmira@ ← LaMira)
  const m = await import("../src/scraper/contactEvidence.js");
  const dan = { name: "Apartmani Danica Omiš", city: "Omiš", country: "HR", email: "kontakt@danica.hr" };
  const news = "Danica | Vijesti, komentari, analize. Omiš: novi hotel na rivi otvara se u svibnju. Split, Zagreb, sport, kultura. Kontakt: kontakt@danica.hr";
  if (await m.findContactEvidence(dan as never, async (u: string) => (u.includes("danica.hr") ? news : null), null, new Date(), {})) fails.push("a cím domainjén álló hírportál saját oldalként igazol");
  if (m.contradictingMailbox("vendeghazmira@gmail.com", { name: "LaMira Apartment", city: "Hajdúszoboszló", country: "HU" })) fails.push("a név végét viselő postafiók más szállásnak számít (LaMira)");
  if (m.contradictingMailbox("ruttkaivendeghaz@gmail.com", { name: "Nadins Guesthouse", city: "Székesfehérvár", country: "HU" }) !== "ruttkai") fails.push("a más szállás nevét viselő postafiók már nem ellentmondás (Ruttkai)");
  const run = (await import("node:fs")).readFileSync(new URL("./contact-evidence-run.mts", import.meta.url), "utf8");
  if (!/order by \$\{ownerReady\('w'\)\} desc/.test(run)) fails.push("a futtató nem a tulaj lapjára kész sorokkal kezd");
}
{
  // coordinator 12-06: the portal hid every contact (hovamenjek: a call-back form) — the address read off it stands, dated
  const m = await import("../src/scraper/contactEvidence.js");
  const hun = { name: "Apartmanház Hunyadi", city: "Makó", country: "HU", address: "Hunyadi u. 6", phone: "+36205208953", email: "kovacsne.joli@gmail.com" };
  const url = "https://hovamenjek.hu/mako/apartman-hunyadi";
  const hidden = "<h1>Apartman Hunyadi – szállás, Makó</h1> 6900 Makó, Hunyadi u. 6. <form><input name='name' placeholder='Név'><input name='phone' placeholder='Telefonszám'></form> Visszahívást kérek";
  const other = hidden + " Kapcsolat: masvalaki@gmail.com";
  const notHers = "<h1>Napsugár Apartman – Szeged</h1> 6720 Szeged, Kárász u. 9. <form><input name='phone'></form>";
  if (!m.portalHidesContact(hidden, hun)) fails.push("a minden kontaktot elrejtő portál-adatlap nem ismerve");
  if (m.portalHidesContact(other, hun)) fails.push("a másik e-mailt mutató lap elrejtettnek számít");
  if (m.portalHidesContact(notHers, hun)) fails.push("más szállás kontakt nélküli lapja elrejtettnek számít");
  const at0 = "2026-12-05T21:07:20Z";
  const page = (h: string | null) => async (u: string) => (u === url ? h : null);
  const rev = { ...hun, portalProfiles: [{ url, city: "Makó", title: "Apartman Hunyadi" }], revokedPortal: { email: hun.email, url, at: at0 } };
  const kept = await m.findContactEvidence(rev as never, page(hidden), null, new Date(), {});
  if (kept?.kind !== "portal" || kept.hidden !== at0 || kept.at !== at0) fails.push(`a visszavont, elrejtett portál-kontakt nem marad igazolt a régi bélyeggel: ${JSON.stringify(kept)}`);
  if (await m.findContactEvidence(rev as never, page(other), null, new Date(), {})) fails.push("a másik e-mailt mutató lap mellett a régi portál-bizonyíték marad");
  if (await m.findContactEvidence(rev as never, page(null), null, new Date(), {})) fails.push("az eltűnt (404) lap mellett a régi portál-bizonyíték marad");
  const stored = { ...hun, portalProfiles: rev.portalProfiles, contactEvidence: { email: hun.email, kind: "portal", url, at: at0, addrRule: 5 } };
  const again = await m.findContactEvidence(stored as never, page(hidden), null, new Date(), {});
  if (again?.hidden !== at0) fails.push(`a tárolt portál-bizonyíték az elrejtett lap újraolvasásakor elesik: ${JSON.stringify(again)}`);
  const dl = { name: "Room Dioklecijan", city: "Split", country: "HR", address: "Reića ul. 8", phone: "+385924122651", email: "dioklecijan@dlhv.hr", revokedPortal: { email: "dioklecijan@dlhv.hr", url: "https://dlhv.hr/contact-us/", at: at0 } };
  if (await m.findContactEvidence(dl as never, async () => "<h1>Hotel Dioklecijan</h1> Room Dioklecijan Split <form></form>", null, new Date(), {})) fails.push("egy nem portál-adatlap (szállodacsoport kapcsolati oldala) elrejtett kontaktként visszahozza a címet");
  // prod 12-06: the lead's street on a portal card outweighs another phone; a script name (szallas.php) and a slug word
  // that starts the name („nelly” for „Nellys”) are no other lodging's slug
  if (m.foreignSlug("http://www.szallashelyajanlo.hu/szallas.php?szallas=3952&telep=Gyula&nev=Aranka+Apartman", { name: "Aranka Apartman", city: "Gyula" })) fails.push("a szallas.php fájlnév idegen adatlapnak számít");
  if (m.foreignSlug("https://balaton-szallas.hu/nelly-s-apartman", { name: "Nellys", city: "Balatonföldvár" })) fails.push("a „nelly-s-apartman” idegen adatlapnak számít a Nellys-nek");
  if (!m.foreignSlug("https://tripingguide.com/view-hotel?guesthouse-tea-croatia", { name: "Room Dioklecijan", city: "Split" })) fails.push("a más szállást nevező slug már nem idegen");
  const pohl = { name: "Pohl Ház", city: "Csopak", country: "HU", address: "Berekháti u. 33", phone: "+36205739738", email: "takacs1126@freemail.hu", portalProfiles: [{ url: "https://szallas.613.hu/szallaseredmeny.php?id=242", city: "Csopak", title: "Pohl Ház" }] };
  const pohlEv = await m.findContactEvidence(pohl as never, async (u: string) => (u.includes("613.hu") ? "Pohl Ház - Vendégház Magyarország, 8229 Csopak, Berekháti u. 33. Telefonszám: 30 627-53-86 E-mail cím: takacs1126@freemail.hu Szolgáltatások" : null), null, new Date(), {});
  if (pohlEv?.kind !== "portal") fails.push(`a lead utcáját és címét mutató portál-lap más telefonnal nem igazol: ${JSON.stringify(pohlEv)}`);
  const run = (await import("node:fs")).readFileSync(new URL("./contact-evidence-run.mts", import.meta.url), "utf8");
  if (!/contactEvidenceRevoked/.test(run) || !/staleHidden\('w'\)/.test(run) || !/portál elrejtette, igazolva/.test(run)) fails.push("a futtató nem őrzi meg / nem nézi újra a visszavont portál-bizonyítékot");
}
{
  // prod 12-06: the no-read own_domain form must read the site — sastohotel.hu (3200 Gyöngyös-Sástó) for „Sástó”, Budapest
  const m = await import("../src/scraper/contactEvidence.js");
  const sasto = { name: "Sástó", city: "Budapest", country: "HU", address: "Mészáros u. 18", email: "info@sastohotel.hu", website: "https://sastohotel.hu/" };
  let back = "";
  const ev = await m.findContactEvidence(sasto as never, async () => "<title>Sástó Hotel</title> Szálloda a Mátrában. 3200 Gyöngyös-Sástó, Sástói út 2. info@sastohotel.hu Szobák, foglalás", null, new Date(), { onDomainElsewhere: (_u: string, t: string) => { back = t; } });
  if (ev) fails.push(`a más településben álló saját oldal olvasás nélküli own_domain-nal igazol: ${ev.kind}`);
  if (!back) fails.push("a más településben álló saját oldal leadjét a futtató nem kapja vissza");
  if (!m.mailboxNamesLodging("veszpremvolgyikuria@gmail.com", { name: "Veszprémvölgyi Kúria", city: "Veszprém" })) fails.push("a településnévvel kezdődő saját név (Veszprémvölgyi) postafiókja nem köt");
}
{
  // QA-3 12-06: „Parádóhuta Apartman” (Parád) — a name of the town-part only: no mailbox ties it
  const m = await import("../src/scraper/contactEvidence.js");
  if (m.mailboxNamesLodging("woodhouseparadohuta@gmail.com", { name: "Parádóhuta Apartman", city: "Parád" })) fails.push("a csak településrész-nevű szállás (Parádóhuta) postafiókja név alapján köt");
  if (!m.mailboxNamesLodging("csuszka.vendeghaz@gmail.com", { name: "Csuszka vendégház", city: "Tiszafüred" })) fails.push("a saját névszót viselő postafiók nem köt (Csuszka)");
}
{
  // QA-2 12-06: the address's source page names another settlement (Studio-apartman-Dubrava-Zagreb for Podstrana)
  const m = await import("../src/scraper/contactEvidence.js");
  const src = (url: string, name: string, city: string, email: string, country = "HR") => m.sourceNamesElsewhere({ name, email, city, country, contacts: [{ kind: "email", value: email, source: "curator", accepted: true, sourceUrl: url }] as never });
  if (src("https://www.facebook.com/p/Studio-apartman-Dubrava-Zagreb-61554427558680/", "Apartmani Dubrava", "Podstrana - Grbavac", "dubrava.apartman@gmail.com") !== "Zagreb") fails.push("a más települést nevező forrás (FB …-Zagreb) nem ellentmondás");
  if (src("https://www.facebook.com/p/Apartmani-Dubrava-Podstrana-615544/", "Apartmani Dubrava", "Podstrana - Grbavac", "dubrava.apartman@gmail.com")) fails.push("a lead települését nevező forrás ellentmondás");
  if (src("https://www.facebook.com/JovicPag/", "Apartmani Jović", "Mali Lošinj", "zmjovic@gmail.com") !== "Pag") fails.push("az egybeírt (camelCase) településnév a forrásban nem ellentmondás (JovicPag)");
  if (src("https://split-apartments.com/kontakt", "Apartmani Dubrava", "Podstrana", "dubrava.apartman@gmail.com")) fails.push("a forrás DOMAINJÉBEN álló közeli város ellentmondás");
  if (src("http://www.balatoni-villa.hu/balaton-nyaralo-szallas-kapcsolat.html", "Balatoni nyaraló, szállás - Balatonfenyves", "Budapest", "x@y.hu", "HU")) fails.push("a név szavából (balatoni) származó útvonal-szó településnek számít");
  const ev = await m.findContactEvidence({ name: "Apartmani Dubrava", city: "Podstrana - Grbavac", country: "HR", email: "dubrava.apartman@gmail.com", contacts: [{ kind: "email", value: "dubrava.apartman@gmail.com", source: "curator", accepted: true, sourceUrl: "https://www.facebook.com/p/Studio-apartman-Dubrava-Zagreb-61554427558680/" }] } as never, async () => null, null, new Date(), {});
  if (ev) fails.push(`a más települést nevező forrás címe igazol: ${ev.kind}`);
}
{
  // QA-2 12-06: marica_topic@ for „Apartmani Marić” — the name word must stand whole in the mailbox
  const m = await import("../src/scraper/contactEvidence.js");
  const mar = { name: "Apartmani Marić", city: "Baška Voda" };
  if (m.mailboxNamesLodging("marica_topic@hotmail.com", mar)) fails.push("a névtöredék (marica ≠ marić) név alapján köt");
  for (const ok of ["villamaric@gmail.com", "maric.apartmani@gmail.com", "josipmaric@gmail.com", "maric123@gmail.com", "apartmanimaric@gmail.com"]) if (!m.mailboxNamesLodging(ok, mar)) fails.push(`a szállás nevét egész szóként viselő postafiók nem köt: ${ok}`);
}
{
  // QA-2 12-06: harkany.cz (ThermalTravel) as „Fasor üdülő”'s own domain
  const m = await import("../src/scraper/contactEvidence.js");
  const tt = "ThermalTravel info@harkany.cz · TIP Boutique Hotel Divina **** · Xavin Hotel **** · Apartman Lili · Nové apartmany Bozsak · Hotel Aracs · Fasor üdülő, Bartók Béla utca 2";
  if (!m.multiLodgingPage(tt, { name: "Fasor üdülő" })) fails.push("a több szállást kínáló közvetítő oldala nem ismerve");
  if (m.multiLodgingPage("HOTEL family – Balatonföldvár. A Hotel Family a Balaton-part egyik legcsaládiasabb hangulatú szállodája. A 3 csillagos szállodánk a családosoknak. Kedves Vendégeink! Szállodánkban ingyenes. Sommer Pension in Balatonföldvár. Das Hotel Family", { name: "Hotel Family" })) fails.push("a szálloda saját oldala (kisbetűs folyó szöveg a típusszó mellett) közvetítőnek számít");
  if (m.multiLodgingPage("Napfény Apartmanház · Apartman Rózsa · Apartman Levendula · Apartman Pipacs · foglalás", { name: "Napfény Apartmanház" })) fails.push("a szállás saját egységeit felsoroló oldala közvetítőnek számít");
  const ev = await m.findContactEvidence({ name: "Fasor üdülő", city: "Harkány", country: "HU", address: "Bartók Béla utca 2", phone: "+36309272985", email: "info@harkany.cz", website: "https://harkany.cz/" } as never, async () => tt, null, new Date(), {});
  if (ev && (ev.kind === "own_domain" || ev.kind === "own_site")) fails.push(`a közvetítő domainje saját oldalként igazol: ${ev.kind}`);
}
{
  // QA-3 12-06: „Meggyes Vendégház”, Nyírmeggyes ← ph.meggyes@gmail.com on the village's site
  const m = await import("../src/scraper/contactEvidence.js");
  if (!m.nameOnlyTownPart("Meggyes Vendégház", "Nyírmeggyes") || m.nameOnlyTownPart("Klára Vendégház", "Somlóvásárhely")) fails.push("a település nevének részét viselő név rosszul ismerve");
  if (m.mailboxNamesLodging("meggyesvendeghaz@gmail.com", { name: "Meggyes Vendégház", city: "Nyírmeggyes" })) fails.push("a település-részt viselő postafiók név alapján köt");
  if (!m.tradeMailboxWord("ph.meggyes@gmail.com", { name: "Meggyes Vendégház", city: "Nyírmeggyes" })) fails.push("a hivatali (ph.) postafiók nem más tevékenységű");
  // (QA-1 12-13: a parking company's and an aerial fitter's mailbox; the lead's own town is no trade word)
  if (m.tradeMailboxWord("zalakarosparkolas@gmail.com", { name: "Klára Apartmanház", city: "Hajdúszoboszló" }) !== "parkolas") fails.push("a parkoló-cég címe (zalakarosparkolas@) nem más tevékenységű");
  if (m.tradeMailboxWord("antennaszoboszlo@gmail.com", { name: "MIMI Apartments", city: "Hajdúszoboszló" }) !== "antenna") fails.push("az antennás cím (antennaszoboszlo@) nem más tevékenységű");
  if (m.tradeMailboxWord("apartmannyiregyhaza@gmail.com", { name: "Silk Apartman", city: "Nyíregyháza" })) fails.push("a lead saját településének neve (Nyíregyháza ⊃ egyház) más tevékenységnek számít");
}
{
  // QA-3 12-06: „Sástó” (Budapest, Mészáros u. 18) ← sastohotel.hu, „3200 Gyöngyös-Sástó, Farkas u. 4.”
  const m = await import("../src/scraper/contactEvidence.js");
  const page = "Sástó Hotel · szálloda · 88 km-re Budapesttől · Elérhetőség 3200 Gyöngyös-Sástó, Farkas u. 4. · info@sastohotel.hu";
  const lead = { name: "Sástó", city: "Budapest", country: "HU", address: "Mészáros u. 18", email: "info@sastohotel.hu", website: "https://sastohotel.hu/" };
  if (!m.ownSiteElsewhere(page, lead)) fails.push("a saját oldal más települést adó postacíme nem ellentmondás");
  if (m.ownSiteElsewhere("Sástó Hotel · 1012 Budapest, Mészáros u. 18 · 3200 Gyöngyös iroda", lead)) fails.push("a lead saját címét is mutató oldal ellentmondásnak számít");
  const away: string[] = [];
  const ev = await m.findContactEvidence(lead as never, async () => page, null, new Date(), { onDomainElsewhere: (_u: string, t: string) => away.push(t) });
  if (ev || !away.length) fails.push(`a más településű saját oldal igazol, vagy nem jelez (${ev?.kind ?? "-"}, ${away.join(",")})`);
}
{
  // QA-1/2/3 2026-12-06: street / bay names, a contradicting phone, another house's slug, an affiliate guide
  const m = await import("../src/scraper/contactEvidence.js");
  const dozsa = { name: "Dózsa Vendégház", city: "Balatonboglár", country: "HU", address: "Balatonboglár, 8630 Hungary", email: "lagunaboglar@gmail.com" } as never;
  if (m.townPageTies("Kék Lagúna Apartmanház · apartman szállás · 8630 Balatonboglár, Dózsa György u. 149 · lagunaboglar@gmail.com", dozsa)) fails.push("az utcanév (Dózsa György u.) név-egyezésként köt");
  if (!m.townPageTies("Dózsa Vendégház · szállás · Balatonboglár · lagunaboglar@gmail.com", dozsa)) fails.push("a teljes név utca és telefon nélküli leadnél sem köt");
  if (!m.withoutStreetNames("Dózsa György u. 149").includes("u. 149") || m.withoutStreetNames("Dózsa György u. 149").includes("dozsa")) fails.push("az utcanév kivágása hibás");
  const vela = { name: "Vila Vela Stina", city: "Zastražišće", country: "HR", address: "Vela Stiniva BB", phone: "+385957901864", email: "karmen.zencic85@gmail.com" };
  if (!m.phoneContradicts("Apartmani Šer Zane, Zastražišće 77 · +385 91 765 8205 · karmen.zencic85@gmail.com", vela.email, vela.phone)) fails.push("a cím melletti eltérő telefon nem ellentmondás");
  if (m.phoneContradicts("Vila Vela Stina · +385 95 790 1864 · karmen.zencic85@gmail.com", vela.email, vela.phone)) fails.push("a lead saját telefonja ellentmondásnak számít");
  if (!m.foreignSlug("https://tripingguide.com/view-hotel?guesthouse-tea-croatia", { name: "Room Dioklecijan", city: "Split" })) fails.push("az idegen szállásnevű adatlap-slug nem ismerve");
  if (m.foreignSlug("https://visitjelsa.hr/hr/smjestajna-jedinica/villa-barbaric/", { name: "Villa Barbarić", city: "Jelsa" })) fails.push("a lead saját adatlap-slugja idegennek számít");
  if (!m.affiliateGuidePage('<a href="https://www.booking.com/a">1</a><a href="https://booking.com/b">2</a><a href="https://www.booking.com/c">3</a>')) fails.push("az affiliate kalauz-oldal saját oldalnak számít");
}
{
  // every stale rule of pass 1 must also be in the waiting set (prod 12-06: staleTie was not)
  const rs = readFileSync(new URL("./contact-evidence-run.mts", import.meta.url), "utf8");
  const w = rs.slice(rs.indexOf("const waiting = "), rs.indexOf("// Pass 1:"));
  for (const k of ["staleNamed", "staleContra", "staleAddr", "isStalePublic", "staleTie", "staleList", "AGENCY_SQL_RE"]) if (!w.includes(k)) fails.push(`a futtató várakozó-halmaza nem veszi fel a(z) ${k} sorait`);
}
{
  // coordinator 12-06 (QA-1/2/3): the page and the send take only an evidence of today's rules; the never-looked-at is held
  const m = await import("../src/scraper/contactEvidence.js");
  if (!m.staleEvidenceWhy("f@gmail.com", { email: "f@gmail.com", kind: "named_mailbox", rule: 4 })) fails.push("a régi névszabályú bizonyíték aktuálisnak számít");
  if (m.staleEvidenceWhy("f@gmail.com", { email: "f@gmail.com", kind: "named_mailbox", rule: m.NAMED_MAILBOX_RULE, crossRule: m.CROSS_TOWN_RULE })) fails.push("a mai névszabályú bizonyíték réginek számít");
  // CROSS_TOWN_RULE (coordinator 12-07, Leander): a name evidence not set against the other settlements is held.
  if (!m.staleEvidenceWhy("f@gmail.com", { email: "f@gmail.com", kind: "named_mailbox", rule: m.NAMED_MAILBOX_RULE }, "send")) fails.push("a más településű leadekkel össze nem vetett név-alapú bizonyíték kimehet");
  // …held at the send only: the owner's page keeps it (12-07: every unstamped row would have left the page at once).
  if (m.staleEvidenceWhy("f@gmail.com", { email: "f@gmail.com", kind: "named_mailbox", rule: m.NAMED_MAILBOX_RULE })) fails.push("a más-település bélyeg hiánya a tulaj lapjáról is leveszi a sort");
  // NAMED_MAILBOX_RULE 12 (QA-1 12-30): a region the lead is not in — no name evidence (the Vinkovci DolceVita ← istria.…@).
  if (m.namedMailboxEvidence({ name: "DolceVita", city: "Vinkovci", country: "HR", lat: 45.288, lng: 18.805, email: "istria.dolcevita@gmail.com" } as never, "2026-12-30T00:00:00Z")) fails.push("istria.dolcevita@ (Vinkovci) névegyezéssel igazolt");
  if (!m.namedMailboxEvidence({ name: "DolceVita", city: "Poreč", country: "HR", lat: 45.227, lng: 13.595, email: "istria.dolcevita@gmail.com" } as never, "2026-12-30T00:00:00Z")) fails.push("istria.dolcevita@ (Poreč, saját táj) nem igazolt");
  // NAMED_MAILBOX_RULE 11 (QA-1 12-28): another country's town in the address — no name evidence (the Chania Agave Suites).
  if (m.namedMailboxEvidence({ name: "Agave Suites Szeged", city: "Szeged", country: "HU", lat: 46.2578, lng: 20.142, email: "agavesuiteschania@gmail.com" } as never, "2026-12-28T00:00:00Z")) fails.push("agavesuiteschania@ (Szeged) névegyezéssel igazolt");
  if (!m.namedMailboxEvidence({ name: "Agave Suites Szeged", city: "Szeged", country: "HU", lat: 46.2578, lng: 20.142, email: "agavesuitesszeged@gmail.com" } as never, "2026-12-28T00:00:00Z")) fails.push("agavesuitesszeged@ (Szeged, saját település) nem igazolt");
  // NAMED_MAILBOX_RULE 10 (12-12): a domain of its own never goes by the name it shares; a free provider's still does.
  {
    const orban = { name: "Orbán Apartman", city: "Kővágóörs", email: "orbanviktor@orbanviktor.hu", country: "HU" };
    const at = new Date().toISOString();
    if (m.namedMailboxEvidence(orban as never, at)) fails.push("saját domain (orbanviktor.hu) a névegyezésből név-alapú bizonyítékot kap");
    if (m.namedMailboxEvidence({ ...orban, email: "chevrolet@molnar.hu", name: "Molnár Panzió", city: "Kemence" } as never, at)) fails.push("idegen cég domainje (molnar.hu) a névegyezésből név-alapú bizonyítékot kap");
    if (!m.namedMailboxEvidence({ ...orban, email: "orbanapartman.kovagoors@gmail.com" } as never, at)) fails.push("a szállás nevét viselő gmail-cím nem kap név-alapú bizonyítékot");
  }
  {
    const sarvar = { name: "Leander Apartman", city: "Sárvár", address: "Markusovszky u. 15", email: "leanderhaz21@gmail.com", country: "HU" };
    const keszthely = { name: "Leander Vendégház", city: "Keszthely", address: "Nyárfa u. 21" };
    const at = new Date().toISOString();
    if (!m.crossTownWhy({ ...sarvar, crossTown: { sameEmail: [], namesakes: [keszthely] } })) fails.push("a névrokon keszthelyi házszámát viselő cím (leanderhaz21@) a sárvári leadet igazolja");
    if (m.namedMailboxEvidence({ ...sarvar, crossTown: { sameEmail: [], namesakes: [keszthely] } } as never, at)) fails.push("a névrokon házszámát viselő cím név-alapú bizonyítékot kap");
    if (m.crossTownWhy({ ...sarvar, address: "Nyárfa u. 21", city: "Keszthely", name: "Leander Vendégház", crossTown: { sameEmail: [], namesakes: [{ ...sarvar }] } })) fails.push("a saját házszámát viselő cím más településű ütközésnek számít");
    if (m.crossTownWhy({ ...sarvar, email: "leanderhaz@gmail.com", crossTown: { sameEmail: [], namesakes: [keszthely] } })) fails.push("házszám nélküli névegyezés más településű ütközésnek számít (névrokon egyedül nem elég)");
    if (m.crossTownWhy({ ...sarvar, email: "leanderhaz77@gmail.com", crossTown: { sameEmail: [], namesakes: [keszthely] } })) fails.push("a senki házszámával nem egyező szám (évszám, egység) ütközésnek számít");
    if (m.crossTownWhy({ ...sarvar, address: null, crossTown: { sameEmail: [], namesakes: [keszthely] } })) fails.push("házszám nélküli lead ütközést kap a címbeli számra");
    if (!m.crossTownWhy({ ...sarvar, email: "malometterembaja@gmail.com", name: "Malom Loft Apartman", city: "Veszprém", crossTown: { sameEmail: [{ name: "Malom Panzió", city: "Baja" }], namesakes: [] } })) fails.push("egy más településű lead címe a név alapján itt igazol");
    if (m.crossTownWhy({ ...sarvar, crossTown: { sameEmail: [{ name: "Leander Apartman", city: "Sárvár" }], namesakes: [] } })) fails.push("az ugyanazon településű másik sor (ismétlés) ütközésnek számít");
    // the same lodging under its neighbour's name (Villa Leonore: Omiš / Duće, ~5 km) is no other place
    if (m.crossTownWhy({ ...sarvar, name: "Villa Leonore", city: "Omiš", email: "villa.leonore@gmail.com", lat: 43.444, lng: 16.689, crossTown: { sameEmail: [{ name: "Villa Leonore", city: "Duće", lat: 43.432, lng: 16.638 }], namesakes: [] } })) fails.push("a szomszéd településnéven álló ugyanazon szállás ütközésnek számít");
    if (!m.crossTownWhy({ ...sarvar, lat: 47.253, lng: 16.935, crossTown: { sameEmail: [], namesakes: [{ ...keszthely, lat: 46.768, lng: 17.243 }] } })) fails.push("a 60 km-re lévő névrokon házszáma koordinátákkal nem számít ütközésnek");
    const ok = m.namedMailboxEvidence({ ...sarvar, email: "leanderapartman.sarvar@gmail.com", crossTown: { sameEmail: [], namesakes: [keszthely] } } as never, at);
    if (!ok || ok.crossRule !== m.CROSS_TOWN_RULE) fails.push("az ütközés nélküli név-alapú bizonyíték nem kapja meg a más-település bélyeget");
    if (m.namedMailboxEvidence({ ...sarvar, email: "leanderapartman.sarvar@gmail.com" } as never, at)?.crossRule) fails.push("össze nem vetett név-alapú bizonyíték más-település bélyeget kap");
  }
  if (!m.staleEvidenceWhy("i@x.hu", { email: "i@x.hu", kind: "own_site" })) fails.push("a saját-oldal kötés előtti bizonyíték aktuálisnak számít");
  if (m.staleEvidenceWhy("i@x.hu", { email: "i@x.hu", kind: "maps" })) fails.push("a Maps-bizonyíték réginek számít");
  const aq = readFileSync(new URL("../src/console/approvalQueue.ts", import.meta.url), "utf8");
  // Owner 2026-12-07 („Szarok a kontakt igazolásra”): the owner's page does NOT filter on the evidence; the send does.
  if (/hasContactEvidence\(|staleEvidenceWhy\(|contradictionHold\(/.test(aq)) fails.push("a tulaj lapja megint a kontakt-bizonyítékra szűr (tulaj 12-07: csak a küldés nézi)");
  const ch = readFileSync(new URL("../src/outreach/contactHold.ts", import.meta.url), "utf8");
  if (!/return staleEvidenceWhy\(email, r\.evidence, "send"\);/.test(ch)) fails.push("a kiküldés régi szabályú bizonyítékkal is küld");
  const rs = readFileSync(new URL("./contact-evidence-run.mts", import.meta.url), "utf8");
  if (!/n\?\.kind === "named_mailbox" && normEmail\(n\.email\) === normEmail\(r\.raw\.email as string\) && Number\(n\.rule \?\? 1\) < NAMED_MAILBOX_RULE\) return true;/.test(rs)) fails.push("a futtató a régi név-bizonyítékot nem ítéli újra minden esetben");
  // CROSS_TOWN_RULE wiring: the page and the send read crossRule; the runner's pre-pass and every judgement look the other leads up.
  const ad = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  if (!/crossRule: l\.ev_cross/.test(ad)) fails.push("a kiküldés nem nézi a más-település bélyeget");
  if (!/crossTown: await crossTownOf\(r\.id, withPortal\)/.test(rs) || !/crossTownWhy\(\{ \.\.\.lead, crossTown: await crossTownOf\(r\.id, lead\) \}\)/.test(rs) || !/crossRejudge\.has\(r\.id\)\) return true/.test(rs)) fails.push("a futtató nem veti össze a név-alapú bizonyítékot a más településű leadekkel");
  // …and the rows the gates hold for it REACH the runner (12-07: held, never selected — they would stick for good).
  if (!/or \$\{staleCross\('l'\)\} or \$\{staleSite\('l'\)\} or \$\{onCatalogue\('l'\)\}/.test(rs)) fails.push("a kapu által tartott (más-település / saját-oldal / katalógus) sor nem jut el a futtatóig");
  // NAMED_SITE_RULE: held until judged, judged again by the runner; the page and the send read siteRule.
  if (m.staleEvidenceWhy("h@t-online.hu", { email: "h@t-online.hu", kind: "named_site" })) fails.push("a named_site bélyeg hiánya a tulaj lapjáról is leveszi a sort");
  if (m.staleEvidenceWhy("p@gmail.com", { email: "p@gmail.com", kind: "portal", addrRule: 6 })) fails.push("a 7. címszabály bélyegének hiánya tartja a sort");
  if (!/return staleEvidenceWhy\(email, r\.evidence, "send"\);/.test(ch) || !/siteRule: l\.ev_site \}, "send"\)/.test(ad)) fails.push("a küldés nem a küldési szigorral nézi a bélyeget");
  if (!m.staleEvidenceWhy("h@t-online.hu", { email: "h@t-online.hu", kind: "named_site" }, "send")) fails.push("a saját-oldal-más-cím szabály előtti named_site bizonyíték aktuálisnak számít");
  if (m.staleEvidenceWhy("h@t-online.hu", { email: "h@t-online.hu", kind: "named_site", siteRule: m.NAMED_SITE_RULE })) fails.push("a mai named_site bizonyíték réginek számít");
  if (!/siteRule: l\.ev_site/.test(ad) || !/or \$\{staleSite\('w'\)\}/.test(rs)) fails.push("a named_site bélyeget a kiküldés / a futtató nem nézi");
  // catalogue sites: the runner builds them from the whole table and passes them into every judgement.
  if (!/catalogueMail: onCatalogueSite\(withPortal\.email, withPortal\.website, await catalogueSet\(\)\)/.test(rs)) fails.push("a futtató nem adja át a katalógus-oldalakat az ítéletnek");
}
{
  const m = await import("../src/scraper/contactEvidence.js");
  // HR street forms (HR-B 12-07, Apartman Maja, Pula): a bare „Tršćanska ul. 13” is a street; a third party's page
  // naming another house ties no longer by the name alone.
  const pa = m.leadPostalAddress("Tršćanska ul. 13", "Pula");
  if (!pa || pa.street !== "trscanska" || pa.numbers[0] !== 13) fails.push("a horvát utótagos cím nem utca");
  if (!m.leadPostalAddress("Drače 20", "Dubrovnik")) fails.push("a horvát utcaszó nélküli cím nem utca");
  if (m.leadPostalAddress(" 21480", "Vela Luka") || m.leadPostalAddress("Glavica II 2C", "Rab")) fails.push("irányítószám / római számos név utcának számít");
  const maja = { name: "Apartman Maja", city: "Pula", address: "Tršćanska ul. 13", email: "sn.kolic@gmail.com", country: "HR" };
  if (m.townPageTies("Apartman Margareta 2+1 / Apartman Maja 4+2 · A Borik 11 · Pula · smještaj · sn.kolic@gmail.com", maja as never)) fails.push("a másik ház lapja név alapján köti az utcás horvát leadet");
  if (!m.showsLeadAddress("Adresa: Tršćanska 13, 52100 Pula", maja)) fails.push("a saját horvát utca+házszám nem köt");
  if (m.showsLeadAddress("Tršćanska 31, Pula", maja)) fails.push("más házszám köt");
  if (!m.showsLeadAddress("Olaf Wendlandt - Apartmani - Karbuni - SMJEŠTAJ", { name: "Wendlandt Apartments", city: "Blato", address: "Karbuni 80" })) fails.push("a házszám nélkül mutatott saját utca nem köt");
  if (m.showsLeadAddress("Apartmani Tustica · Tustica 15, 23206 Sukošan", { name: "Apartmani Tustica", city: "Sukošan", address: "Tustica 57" })) fails.push("a szállás névszava utcaként köt");
  if (m.showsLeadAddress("Vendégház, Petőfi u. 30, Siófok", { name: "Rózsa Vendégház", city: "Siófok", address: "Petőfi u. 7" })) fails.push("magyar cím házszám nélkül köt");
}
{
  const m = await import("../src/scraper/contactEvidence.js");
  // Template domain (coordinator 12-07: info@contact.com) — never a provider's subdomain.
  if (!m.placeholderMailbox("info@contact.com") || !m.placeholderMailbox("a@yoursite.com")) fails.push("a sablon-domainű cím nem sablon");
  if (m.placeholderMailbox("x@email.t-com.hr") || m.placeholderMailbox("x@email.cz") || m.placeholderMailbox("info@contactapartman.hr")) fails.push("valódi szolgáltató / szállás címe sablonnak számít");
  // Catalogue sites (coordinator 12-07): ≥5 leads, ≥3 settlements, no lead's name; a one-town operator and a provider stay out.
  const src = (u: string, towns: string[]) => towns.map((c, i) => ({ leadId: `${u}${i}`, name: `Villa ${["Rosa", "Mia", "Ana", "Lea", "Iva"][i]}`, city: c, url: `https://www.${u}/x/${i}` }));
  const cat = m.catalogueSites([...src("katalog-pelda.cz", ["Vela Luka", "Split", "Pula", "Rab", "Hvar"]), ...src("furdo-pelda.hu", ["Cegléd", "Cegléd", "Cegléd", "Cegléd", "Cegléd"]), ...src("t-online.hu", ["A", "B", "C", "D", "E"]), ...src("negy-pelda.hr", ["A", "B", "C", "D"])]);
  if (!cat.has("katalog-pelda.cz") || cat.size !== 1) fails.push(`a katalógus-oldal szabály rosszul válogat (${[...cat].join(", ")})`);
  if (!m.onCatalogueSite("info@katalog-pelda.cz", null, cat) || m.onCatalogueSite("info@katalog-pelda.cz", "https://katalog-pelda.cz/", cat)) fails.push("a katalógus saját címe igazol, vagy az üzemeltető saját honlapú címe kiesik");
  const at = new Date();
  const ev = await m.findContactEvidence({ name: "Villa Rosa", city: "Vela Luka", country: "HR", email: "info@katalog-pelda.cz", catalogueMail: true } as never, async () => "<p>Villa Rosa Vela Luka info@katalog-pelda.cz</p>", null, at, {});
  if (ev) fails.push("a katalógus-oldal saját postafiókja igazolt");
  // The own site showing ANOTHER address (QA-3 12-07, Hajós Ház): the name match does not prove, the site's address is the candidate.
  const w = "http://www.hajos-pelda.eu/";
  const hj = { name: "Hajós Ház", city: "Szeged", country: "HU", address: "Kis-Tisza u. 9", phone: "+36205401098", website: w, email: "hajos.iroda@t-online.hu" };
  let other = "";
  const e1 = await m.findContactEvidence(hj as never, (async (u: string) => (u === w ? `<h1>Hajós Ház</h1> vendégház Szeged, Kis-Tisza u. 9 · szállás · <a href="mailto:magdolna.pakaski@gmail.com">írjon</a>` : null)) as never, null, at, { onOwnSiteOther: (_u: string, x: string) => (other = x) });
  if (e1 || other !== "magdolna.pakaski@gmail.com") fails.push("a saját oldal más címe mellett a név szerinti cím igazolt");
  const e2 = await m.findContactEvidence(hj as never, (async (u: string) => (u === w ? `<h1>Hajós Ház</h1> vendégház Szeged, Kis-Tisza u. 9 · szállás` : null)) as never, null, at, {});
  if (e2?.kind !== "named_site" || e2.siteRule !== m.NAMED_SITE_RULE) fails.push("más cím nélkül a named_site nem igazol, vagy nincs bélyege");
  const e3 = await m.findContactEvidence(hj as never, (async (u: string) => (u === w ? `<h1>Hajós Ház</h1> vendégház Szeged, Kis-Tisza u. 9 · szállás · domain@gweb-pelda.hu czanekne@gmail.hu` : null)) as never, null, at, {});
  if (e3?.kind !== "named_site") fails.push("tárhely-szerep / hibás cím a saját oldalon elveszi a named_site bizonyítékot");
}
{
  // the 403 / 429 relay: asked only after a refusal, its text judged unchanged; a relay giving nothing = refused
  const m = await import("../src/scraper/contactEvidence.js");
  const http = await import("node:http");
  const srv = http.createServer((q, res) => { res.statusCode = q.url === "/ok" ? 200 : 403; res.setHeader("content-type", "text/html"); res.end("direct"); });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  const port = (srv.address() as { port: number }).port;
  const asked: string[] = []; const blocked: string[] = [];
  const f = m.httpFetcher(3000, (u) => blocked.push(u), async (u) => { asked.push(u); return u.endsWith("/a") ? "via relay" : null; });
  const ok = await f(`http://127.0.0.1:${port}/ok`); const a = await f(`http://127.0.0.1:${port}/a`); const b = await f(`http://127.0.0.1:${port}/b`);
  srv.close();
  if (ok !== "direct" || a !== "via relay" || b !== null || asked.length !== 2 || blocked.length !== 1) fails.push(`a 403-relay bekötése hibás: ${JSON.stringify({ ok, a, b, asked: asked.length, blocked: blocked.length })}`);
  const rs = readFileSync(new URL("./contact-evidence-run.mts", import.meta.url), "utf8");
  if (!/httpFetcher\(12_000, \(u\) => blocked\.add\(u\), relay \?\? undefined\)/.test(rs)) fails.push("a futtató nem köti be a relayt");
  if (!/Pass 3 — UPSTREAM/.test(rs) || !/not exists \(select 1 from outreach_dispatch d where d\.lead_id = l\.id\)/.test(rs)) fails.push("a futtató nem nézi a tervre jogosult, még nem nézett leadeket");
}
{
  // QA-2 12-05: „Pannonia Vintage Apartment” (Pannonia u. 44) — a pension fund's site on a guessed domain is not its own
  const m = await import("../src/scraper/contactEvidence.js");
  const fund = "<h1>Pannónia Nyugdíjpénztár</h1> Budapest · Ügyfélszolgálat · kuldott@pannonianyp.hu · 1134 Budapest, Váci út 23";
  const pv = await m.findContactEvidence({ name: "Pannonia Vintage Apartment", city: "Budapest", country: "HU", address: "Pannonia Utca 44", email: "kuldott@pannonianyp.hu", website: "https://pannonianyp.hu/" } as never, async () => fund, null, new Date(), {});
  if (pv) fails.push(`a nyugdíjpénztár oldala a szállás saját oldalaként igazol: ${pv.kind}`);
  const real = "<h1>Pannonia Vintage Apartment</h1> Budapest, Pannonia u. 44 · apartman foglalás · info@pannoniavintage.hu";
  const ok = await m.findContactEvidence({ name: "Pannonia Vintage Apartment", city: "Budapest", country: "HU", address: "Pannonia Utca 44", email: "info@pannoniavintage.hu", website: "https://pannoniavintage.hu/" } as never, async () => real, null, new Date(), {});
  if (!ok) fails.push("a szállás valódi saját oldala (szállás-szó + cím + teljes név) nem igazol");
  if (!m.showsLeadPhone("Tel: +36 30 243 7843", "+36302437843") || m.showsLeadPhone("Tel: 06 1 234 5678", "+36302437843")) fails.push("a telefon-egyezés hibás");
}
{
  // kontakt-kereső HU 12-05: a city's aggregator (budapest.com) or a collective domain as the website is no lodging's own
  const m = await import("../src/scraper/contactEvidence.js");
  if (m.ownWebsite("https://budapest.com/") || m.ownWebsite("https://www.hostels.hu/x") || !m.ownWebsite("https://budagardenapartment.hu/")) fails.push("gyűjtő- vagy helynév-domain a lead saját honlapjának számít");
  const bg = await m.findContactEvidence({ name: "Buda Garden Apartment", city: "Budapest", country: "HU", email: "info@budapest.com", website: "https://budapest.com/" } as never, async () => "Budapest.com — Buda Garden Apartment Budapest, info@budapest.com", null, new Date(), {});
  if (bg) fails.push(`a városi gyűjtőoldal címe igazolja a leadet: ${bg.kind}`);
}
{
  // QA-2 12-05: „Okit”, Vodice — an Interhome house named after a hill took an athletics club's address.
  const m = await import("../src/scraper/contactEvidence.js");
  if (!m.bareSingleName("Okit", "Vodice") || m.bareSingleName("Villa Okit", "Vodice") || m.bareSingleName("Apartmani Versi", "Tučepi")) fails.push("az egyszavas, típusszó nélküli név rosszul ismerve");
  if (m.organisationPage("ATLETSKI KLUB OKIT-VODICE · Kontakt · ak.okit.vodice@gmail.com", { name: "Okit" }) == null) fails.push("az atlétikai klub oldala nem szervezeti oldal");
  if (m.organisationPage("Apartmani Klub · smještaj Vodice · rezervacija", { name: "Apartmani Klub" })) fails.push("a szállás nevében álló szó szervezetnek számít");
  if (!m.agencyLead({ website: "https://www.interhome.cz/HR4400.205.1?partnerid=IH1000229" }) || m.agencyLead({ website: "https://villa-okit.hr/" })) fails.push("az ügynökségi nyaraló rosszul ismerve");
  const okit = await m.findContactEvidence(
    { name: "Okit", city: "Vodice", country: "HR", email: "ak.okit.vodice@gmail.com", website: "https://www.interhome.cz/HR4400.205.1", contacts: [{ kind: "email", value: "ak.okit.vodice@gmail.com", source: "curator", sourceUrl: "https://akokit-vodice.com/kontakt", accepted: true }] } as never,
    async () => "ATLETSKI KLUB OKIT-VODICE · Okit Vodice · ak.okit.vodice@gmail.com", null, new Date(), {},
  );
  if (okit) fails.push(`az Okit (Interhome) leadet a klub címe igazolja: ${okit.kind}`);
}
{
  const m = await import("../src/scraper/contactEvidence.js");
  // the lodging's own domain's /kontakt is its own contact page (not a portal's)
  const mar = await m.findContactEvidence(
    { name: "Apartman Marinero Sibenik", city: "Šibenik", country: "HR", email: "renatalf47@gmail.com", contacts: [{ kind: "email", value: "renatalf47@gmail.com", source: "curator", sourceUrl: "https://www.apartmanmarinerosibenik.com/kontakt/", accepted: true }] } as never,
    async (u) => (u === "https://www.apartmanmarinerosibenik.com/kontakt/" ? `<h1>Apartman Marinero</h1> Šibenik apartman smještaj — renatalf47@gmail.com` : null), null, new Date(), {},
  );
  if (!mar) fails.push("a szállás saját domainjének /kontakt oldala nem igazol");
  // an own page listing other businesses' addresses gives none of them
  const guide = `<h1>balaton parti apartmanok</h1> Zamárdi szállás apartman — Éttermek: Fűzfa Grillkert info@fuzfagrillkert.hu · Hausmann hausmannresturant@t-online.hu · Paprika Csárda info@paprikacsarda.eu · Sáfrány info@safranyvolgy.hu`;
  const piz = await m.findContactEvidence({ name: "balaton parti apartmanok", city: "Zamárdi", country: "HU", email: "info@fuzfagrillkert.hu", website: "http://www.balatonpartiapartmanok.hu/ettermek" } as never, async (u) => (u.includes("balatonpartiapartmanok") ? guide : null), null, new Date(), {});
  if (piz) fails.push(`az ajánló lista (más vállalkozások címei) saját kontaktnak számít: ${piz.kind}`);
}
{
  // coordinator 12-05: the own site's own-domain address wins over a portal's freemail (Apartman Balaton).
  const m = await import("../src/scraper/contactEvidence.js");
  const pages: Record<string, string> = {
    "https://apartman-balaton.eu/": `<h1>Apartman Balaton</h1> Balatonlelle szállás apartman <a href="/kapcsolat">Kapcsolat</a>`,
    "https://apartman-balaton.eu/kapcsolat": `Apartman Balaton, Balatonlelle — info@apartman-balaton.eu`,
    "https://www.zimmerinfo.hu/x": `Apartman Balaton Balatonlelle szállás zsoltkruppai@gmail.com Rákóczi u. 5`,
  };
  let other = "";
  const ev = await m.findContactEvidence(
    { name: "Apartman Balaton", city: "Balatonlelle", country: "HU", email: "zsoltkruppai@gmail.com", website: "https://apartman-balaton.eu/", listings: [{ url: "https://www.zimmerinfo.hu/x" }] } as never,
    async (u) => pages[u] ?? null, null, new Date(), { onOwnSiteOther: (_u, x) => (other = x) },
  );
  if (ev || other !== "info@apartman-balaton.eu") fails.push(`a saját honlap saját-domaines címe nem nyer a portálos freemail előtt (${ev?.kind ?? "-"}, ${other})`);
  const rn2 = readFileSync(new URL("./contact-evidence-run.mts", import.meta.url), "utf8");
  if (!/KEEP_ON_BLOCK_KINDS: ReadonlySet<string> = new Set\(\["own_site", "maps"\]\)/.test(rn2)) fails.push("olvasatlan portál/web bizonyíték megmarad");
}
{
  const m = await import("../src/scraper/contactEvidence.js");
  const paula = { name: "Apartmani Paula", city: "Milna", country: "hr", address: "", email: "filipicjosipa@gmail.com" } as Parameters<typeof m.townPageTies>[1];
  if (!m.townPageTies("Apartman Paula · Milna · filipicjosipa@gmail.com · smještaj rezervacija", paula)) fails.push("„Apartman Paula” (ragozott típusszóval) nem köti az Apartmani Paulát");
}
{
  // 12-05 evening: coordinator (Frank) and HR-B (frame town, place words, a site's contact page).
  const m = await import("../src/scraper/contactEvidence.js");
  if (m.mailboxOtherSettlement("frankveszpremvarsany", { name: "Frank vendégház", city: "Kővágóörs", country: "hu" }) == null) fails.push("frankveszpremvarsany@ más települést nevez, nem látszik");
  if (m.mailboxOtherSettlement("pitypangtarkany", { name: "Pitypang Apartman", city: "Felsőtárkány", country: "hu" }) != null) fails.push("pitypangtarkany@ (Felsőtárkány) más településnek számít");
  if (m.mailboxOtherSettlement("mindoljevickovacickatija", { name: "Apartments Kovačić", city: "Hvar", country: "hr" }) != null) fails.push("a név szava (Kovačić) más településnek számít");
  const frame = "Makarska rivijera · Brela · Smještaj · " + "x ".repeat(200) + "Villa Daniela · Novak Mate · Obala 5, Brela · daniela@gmail.com";
  if (m.townNearAddress(frame, { name: "Daniela", city: "Makarska" }, "daniela@gmail.com")) fails.push("a fejléc régió-neve (Makarska rivijera) a lead településének számít");
  if (!m.townNearAddress(frame, { name: "Villa Daniela", city: "Brela" }, "daniela@gmail.com")) fails.push("a cím melletti település nem számít");
  if (!m.siteContactPage("https://visitdrasnice.com/kontakt") || !m.siteContactPage("https://x.hr/en/contact.htm") || m.siteContactPage("https://brela.com/pikolo/contact.htm")) fails.push("a portál saját kapcsolati oldala rosszul ismerve");
  if (m.distinctiveNameWords("Hotel Croatia", "Baška Voda").length || m.distinctiveNameWords("Dalmatia luxury villas", "Split").includes("dalmatia") || m.distinctiveNameWords("Villa Ivy Brac Island", "Selca").some((w) => w === "brac" || w === "island")) fails.push("ország-/régió-/szigetnév megkülönböztető névszó maradt");
}
{
  // HR-B 2026-12-05: kosovic-apartmani.com — a template mailto under another visible address.
  const { emailsOnPage, placeholderMailbox } = await import("../src/scraper/contactEvidence.js");
  const pg = emailsOnPage(`<a href="mailto:info@webmail.com">dalsi.kosovic@gmail.com</a>`);
  if (pg.includes("info@webmail.com") || !pg.includes("dalsi.kosovic@gmail.com")) fails.push(`a sablon-mailto (más látható címmel) számít az oldalon: ${pg.join(",")}`);
  if (!emailsOnPage(`<a href="mailto:a@x.hu">a@x.hu</a>`).includes("a@x.hu") || !emailsOnPage(`<a href="mailto:a@x.hu">Írjon nekünk</a>`).includes("a@x.hu")) fails.push("a rendes mailto elveszett");
  if (!placeholderMailbox("info@webmail.com")) fails.push("info@webmail.com nem sablon-helyőrző");
}
{
  // HR-A 2026-12-05: tz-milna.hr Amare apartments (owner „Ime: Renata”, Kargadur 3, Bobovišće) for „Apartman Renata”, Supetar.
  const amare = "Amare apartments · Ime: Renata · Prezime: Silić · Adresa kapaciteta: Kargadur 3, Bobovišće · silic.renata@gmail.com · smještaj · Ambulanta Supetar 2 km";
  const renata = { name: "Apartman Renata", city: "Supetar", country: "hr", address: "Put Barba Maškova 5", email: "silic.renata@gmail.com" } as Parameters<typeof townPageTies>[1];
  if (!givenNameOnly("Apartman Renata", "Supetar")) fails.push("a csak keresztnevű név (Apartman Renata) nem givenNameOnly");
  if (givenNameOnly("Villa Esperansa", "Brela")) fails.push("Villa Esperansa givenNameOnly lett");
  if (!/^Bobovišć/.test(labelledAddressElsewhere(amare, renata) ?? "")) fails.push(`a címke más települést ad, de nem látszik (${labelledAddressElsewhere(amare, renata)})`);
  if (townPageTies(amare, renata)) fails.push("a tz-milna.hr Amare-lap köti az Apartman Renatát");
  const own = "Apartman Renata · Adresa: Put Barba Maškova 5, Supetar · silic.renata@gmail.com · rezervacija";
  if (labelledAddressElsewhere(own, renata) || !townPageTies(own, renata)) fails.push("a lead saját címét mutató lap nem köt");
  const esp = { name: "Apartmani Esperansa", city: "Brela", country: "hr", address: "Biskupa Biankovića 5", email: "sumic.roko92@gmail.com" } as Parameters<typeof townPageTies>[1];
  if (labelledAddressElsewhere("Villa Esperansa · Adresa: Biskupa Biankovića 5, Brela · sumic.roko92@gmail.com", esp)) fails.push("a saját településű címke máshol-nak számít");
}
{
  // A town's own tourist board keeps the town: brela.hr names Brela (HR-B 2026-12-05, Villa Esperansa).
  const tz = withoutHostWords("Villa Esperansa, Biskupa Biankovića 5, Brela, e-mail", "https://brela.hr/sumic-mare-villa-esperansa", "Brela");
  if (!namesTheTown(tz, "Brela")) fails.push("a település nevű TZ-domain (brela.hr) kiveszi a lead városát a szövegből");
  const tz2 = withoutHostWords("Apartmani Ivo, Lastovo", "https://www.tz-lastovo.hr/smjestaj", "Lastovo");
  if (!namesTheTown(tz2, "Lastovo")) fails.push("tz-lastovo.hr kiveszi a lead városát");
  // A portal brand that is not the lead's town still goes (Villa Bosac · croatian-adriatic.eu).
  if (/adriatic/i.test(withoutHostWords("The Villa Adriatic, Gradac", "https://croatian-adriatic.eu/x", "Gradac"))) fails.push("a portál márkaneve megmaradt a szövegben");
  if (/brela/i.test(withoutHostWords("Villa Brela, Makarska", "https://brela.hr/x", "Makarska"))) fails.push("más település domainje megmaradt (Makarska lead, brela.hr)");
}
const now = new Date("2026-12-02T15:00:00Z");
const pages = (m: Record<string, string>): Fetcher => async (u) => m[u] ?? null;
const noPages: Fetcher = async () => null;
const base: EvidenceLead = { name: "Klára Vendégház", email: "", city: "Somlóvásárhely", country: "HU", lat: 47.1167, lng: 17.3667 };

// 1. Stored.
const kh = "https://www.klaravendeghaz.hu/";
if ((await findContactEvidence({ ...base, email: "info@klaravendeghaz.hu", website: kh }, pages({ [kh]: "<h1>Klára Vendégház Somlóvásárhely</h1>" }), null, now))?.kind !== "own_domain") {
  fails.push("a saját honlap domainjén álló cím nem igazolt");
}
// A stranger's site stored as the lead's website (prod: molnar.hu, a car dealer's, chevrolet@molnar.hu).
// CONTRA_RULE 4 (2026-12-04): a domain named after the lodging is no evidence without a page naming the town.
if (storedEvidence({ name: "HÉDER Apartmanok", email: "apartman1@hederapartman.hu", city: "Balatonfenyves", country: "HU", website: "http://hederapartman.hu/" }, now)) {
  fails.push("a szállásról elnevezett saját domain (hederapartman.hu) oldal-olvasás nélkül igazolt (4. szabály)");
}
const mh = "https://molnar.hu/";
if (await findContactEvidence({ name: "Molnár panzió", email: "chevrolet@molnar.hu", city: "Kemence", country: "HU", website: mh }, pages({ [mh]: "<h1>Molnár Kft.</h1> Családi vállalkozásunkat Molnár János alapította — márkaszerviz, Budapest" }), null, now)) {
  fails.push("idegen honlap domainjén álló cím igazolt (chevrolet@molnar.hu)");
}
// ③ on the own site: the address carries the name, the site names the lodging and the town.
const mc = "https://manci-apartman-siofok.webnode.hu/";
const manci = { name: "Manci Apartman", email: "manci.apartman@t-online.hu", city: "Siófok", country: "HU", website: mc };
if ((await findContactEvidence(manci, pages({ [mc]: "<h1>Manci Apartman</h1> Siófok, Petőfi sétány" }), null, now))?.kind !== "named_site") {
  fails.push("a szállás nevét viselő cím a saját (szállást és települést megnevező) honlap mellett nem igazolt");
}
// …but another trade's address never by its name on the own site (mjenjacnica.dioklecijan@ for „Room Dioklecijan”).
const rd = "https://room-dioklecijan.com/";
const room = { name: "Room Dioklecijan", email: "mjenjacnica.dioklecijan@gmail.com", city: "Split", country: "HR", website: rd };
if (await findContactEvidence(room, pages({ [rd]: "<h1>Room Dioklecijan</h1> Split, Reića ul. 8 — apartment, rooms" }), null, now)) {
  fails.push("más tevékenységű cím a saját honlap mellett névegyezéssel igazolt (named_site)");
}
if ((await findContactEvidence(room, pages({ [rd]: "<h1>Room Dioklecijan</h1> Split, Reića ul. 8 — contact: mjenjacnica.dioklecijan@gmail.com" }), null, now))?.kind !== "own_site") {
  fails.push("a saját honlapon kiírt más tevékenységű cím nem igazolt");
}
// WEBMAKER_RULE: the designer's address in the own site's footer is no own-site evidence (Villa Olga, 12-07).
if (await findContactEvidence({ ...room, email: "webarba@gmail.com" }, pages({ [rd]: `<meta name="author" content="WebArba.hr"><h1>Room Dioklecijan</h1> Split, Reića ul. 8 — apartment, rooms <div>realisation <a href="mailto:webarba@gmail.com">weBARba</a></div>` }), null, now)) {
  fails.push("a honlapkészítő láblécbeli címe saját oldali bizonyíték lett");
}
if (await findContactEvidence({ ...manci, email: "kovacs.bela@t-online.hu" }, pages({ [mc]: "<h1>Manci Apartman</h1> Siófok" }), null, now)) {
  fails.push("névtelen magáncím a honlap mellett igazolt");
}
if (storedEvidence({ ...base, email: "klara@gmail.com", website: "https://www.klaravendeghaz.hu/" }, now)) fails.push("ingyenes cím a honlap mellett igazoltnak számított");
if (storedEvidence({ ...base, email: "info@booking.com", website: "https://www.booking.com/hotel/hu/klara.html" }, now)) fails.push("portál-domain saját honlapnak számított");
const ledger = (accepted: boolean, source: string): EvidenceLead => ({
  ...base,
  website: kh,
  email: "klara.somlo@gmail.com",
  contacts: [{ kind: "email", value: "klara.somlo@gmail.com", source, accepted }],
});
if (storedEvidence(ledger(true, "own_site"), now)?.kind !== "own_site") fails.push("a kontakt-napló saját-honlapos találata nem igazolt");
if (storedEvidence({ ...ledger(true, "own_site"), website: undefined }, now)) fails.push("honlap nélküli saját-honlapos napló-sor igazolt (nincs szállást megnevező oldal)");
if (storedEvidence(ledger(true, "places"), now)?.kind !== "maps") fails.push("a Maps-kártya címe nem igazolt");
if (storedEvidence(ledger(false, "own_site"), now)) fails.push("elutasított napló-bejegyzés igazolt");
if (storedEvidence({ name: "Molnár panzió", email: "chevrolet@molnar.hu", city: "Kemence", country: "HU", website: "https://molnar.hu/", contacts: [{ kind: "email", value: "chevrolet@molnar.hu", source: "own_site", accepted: true }] }, now)) {
  fails.push("a napló „saját honlapos” bejegyzése egy idegen honlapról magában igazolt (chevrolet@molnar.hu)");
}
const profile = (title: string, city: string, lat: number, lon: number): EvidenceLead => ({
  ...base,
  email: "klara.somlo@gmail.com",
  portalProfiles: [{ url: "https://portal.example/klara", title, city, lat, lon, email: "klara.somlo@gmail.com" }],
});
if (storedEvidence(profile("Klára Vendégház – Somlóvásárhely", "Somlóvásárhely", 47.1168, 17.3668), now)?.kind !== "portal") {
  fails.push("ugyanannak a szállásnak a portál-adatlapja nem igazolt");
}
if (storedEvidence(profile("Klára Vendégház", "Kisléta", 47.85, 22.17), now)) fails.push("a távoli névrokon portál-adatlapja igazolt");
if (storedEvidence(profile("Napfény Apartman", "Somlóvásárhely", 47.1168, 17.3668), now)) fails.push("más szállás adatlapja igazolt");

// 2. Page reads.
const site = "https://klara-somlo.hu/";
const own = await findContactEvidence(
  { ...base, email: "foglalas@gmail.com", website: site },
  pages({ [site]: `<h1>Klára Vendégház</h1><p>Somlóvásárhely, Fő u. 1.</p><a href="/kapcsolat">Kapcsolat</a>`, [`${site}kapcsolat`]: `<p>foglalas (kukac) gmail.com</p>` }),
  null,
  now,
);
if (own?.kind !== "own_site") fails.push(`a saját honlap kapcsolat-oldalán álló cím nem igazolt (${JSON.stringify(own)})`);
const namesake = await findContactEvidence(
  { ...base, email: "foglalas@gmail.com", website: site },
  pages({ [site]: `<h1>Rózsa Panzió</h1><p>Kisléta</p><p>foglalas@gmail.com</p>` }),
  null,
  now,
);
if (namesake) fails.push("egy névrokon (más szállás, más település) honlapja igazolt");
const listing = "https://szallas.example/klara";
const lst = (html: string) =>
  // An organisation's domain: the name-bearing mailbox rule (④) does not cover it, so this measures ②.
  findContactEvidence({ ...base, email: "klara@somlo-tura.hu", listings: [{ url: listing, title: "Klára" }] }, pages({ [listing]: html }), null, now);
if ((await lst(`<h1>Klára Vendégház</h1> Somlóvásárhely — klara@somlo-tura.hu`))?.kind !== "portal") fails.push("a szállás portál-oldala (név + település) nem igazolt");
if (await lst(`<h1>Klára Vendégház</h1> Kisléta — klara@somlo-tura.hu`)) fails.push("a portál-oldal más településsel igazolt");

// 3. The open web.
const web = (html: string): Searcher => async () => [{ link: "https://web.example/p", title: "", snippet: "" }];
const webPage = (html: string): Fetcher => async (u) => (u === "https://web.example/p" ? html : null);
// An organisation's domain (④ does not cover it), so this measures ③ on the open web.
const named = await findContactEvidence({ ...base, email: "klaravendeghaz@somlo-tura.hu" }, webPage(`Somlóvásárhely szállások: klaravendeghaz@somlo-tura.hu`), web(""), now);
if (named?.kind !== "named_web") fails.push("a szállás nevét viselő cím a település oldalán nem igazolt");
const klara = await findContactEvidence(
  { ...base, email: "klaravendeghazkisleta@gmail.com" },
  webPage(`Klára Vendégház Kisléta, Petőfi u. 2 — klaravendeghazkisleta@gmail.com`),
  web(""),
  now,
);
if (klara) fails.push("a kislétai névrokon címe (Klára) igazolt a somlóvásárhelyi leadre");
const kocser = await findContactEvidence({ name: "Kocsér", email: "jegyzo@kocser.hu", city: "Nagybörzsöny", country: "HU" }, noPages, null, now);
if (kocser) fails.push("forrásnyom nélküli (kurátor által beírt) cím igazolt");

// The town's tourist point on a portal / web page naming the lodging: not the lodging's (prod: Paks).
const paksPage = "https://web.example/p";
const paks = await findContactEvidence(
  { name: "Elnöki Szállás", email: "informaciospont.paks@gmail.com", city: "Paks", country: "HU", listings: [{ url: paksPage }] },
  webPage(`Paks szállások — Elnöki Szállás, érdeklődni: informaciospont.paks@gmail.com`),
  web(""),
  now,
);
if (paks) fails.push("a település információs pontjának címe (informaciospont.paks@) egy harmadik fél oldaláról igazolt");

// 4. Binds to the address.
if (hasContactEvidence({ email: "uj@gmail.com", evidenceEmail: "regi@gmail.com" })) fails.push("a megváltozott címre a régi bizonyíték érvényes maradt");
if (!hasContactEvidence({ email: " Klara@Gmail.com ", evidenceEmail: "klara@gmail.com" })) fails.push("a bizonyíték a kis-/nagybetű miatt elveszett");

// 4a. ④ The name-bearing mailbox (coordinator 2026-12-02, B with the tightening): on a free provider's or
//     a lodging-named domain, past every deny rule — enough with no page; an organisation's domain never.
const nb = (name: string, email: string, city: string, country = "HU"): string | null =>
  namedMailboxEvidence({ name, email, city, country }, now.toISOString())?.kind ?? null;
if (nb("Börzsöny Aranya Vendégház", "borzsonyaranya29@gmail.com", "Nagybörzsöny") !== "named_mailbox") fails.push("a szállás nevét (két szavát) viselő gmail nem elég");
if (nb("Kakasszéki Öko Tanya", "kakasszeki.okotanya@freemail.hu", "Székkutas") !== "named_mailbox") fails.push("a szállás nevét viselő hazai freemail nem elég");
// CONTRA_RULE 4 (2026-12-04): the lodging-named domain's name alone no longer proves (a namesake elsewhere may own it).
if (nb("Szilva Kert Vendégház", "info@szilvakertvendeghaz.hu", "Pécs")) fails.push("a szállás nevét viselő saját domain neve maga igazolt (4. szabály)");
if (nb("Kistó Panzió", "kistopanzio.orfu@gmail.com", "Orfű") !== "named_mailbox") fails.push("egy névszó a településsel (kistopanzio.orfu@) nem elég");
// One own word with no town: a first name or an everyday word is anyone's (coordinator 2026-12-02).
if (nb("Apartmani Ljubica", "ljubica@gmail.com", "Baćina", "HR")) fails.push("egyetlen keresztnév (ljubica@) elég lett");
// Rule 3: ONE distinctive word is enough (not everyday, not a lodging word, 4+ letters, not a bare given name).
if (nb("Galamb Vendégház", "galamb1970@gmail.com", "Vonyarcvashegy") !== "named_mailbox") fails.push("egy megkülönböztető névszó (galamb1970@) nem elég");
if (nb("Laura apartman", "laurabanyasz95@gmail.com", "Balatonmáriafürdő")) fails.push("csupasz keresztnév (laurabanyasz95@) elég lett");
if (nb("Bella Apartman", "bellapizzahb@gmail.com", "Szeged")) fails.push("csupasz keresztnév (bellapizzahb@) elég lett");
if (nb("Viola Apartman", "viola.apartman@gmail.com", "Siófok") !== "named_mailbox") fails.push("keresztnév + a név szállásszava (viola.apartman@) nem elég");
if (nb("Pimpó Vendégház", "pimpovendeghaz@gmail.com", "Baj") !== "named_mailbox") fails.push("a teljes név (pimpovendeghaz@: név + a neve szállásszava) nem elég");
// Another country's free provider (freemail.hu on a Croatian lodging) is not the lodging's.
if (nb("Kuća Ivana Marija", "ivanamarija@freemail.hu", "Zadar", "HR")) fails.push("más ország ingyenes levelezője (freemail.hu egy horvát szálláson) elég lett");
if (nb("Kuća Ivana Marija", "ivanamarija@gmail.com", "Zadar", "HR") !== "named_mailbox") fails.push("a gmail országfüggetlen, mégsem elég");
if (nb("Tapolcai Barlang Apartman", "tavasbarlang@bfnp.hu", "Tapolca")) fails.push("szervezeti domain (bfnp.hu) a név miatt elég lett");
if (nb("Klára Vendégház", "klaravendeghazkisleta@gmail.com", "Somlóvásárhely")) fails.push("a másik település szállásának gmailje (Klára) a név miatt elég lett");
if (nb("Elnöki Szállás", "informaciospont.paks@gmail.com", "Paks")) fails.push("a település információs pontja a név miatt elég lett");
if (nb("Estella Villa", "villa.blanka.rogoznica@gmail.com", "Rogoznica", "HR")) fails.push("egy MÁSIK szállás neve (villa.blanka.rogoznica@) elég lett az Estella Villára");
if (nb("Apartmani Vekic", "giuseppe.hvar1@gmail.com", "Zaostrog", "HR")) fails.push("más hely, más név (giuseppe.hvar1@) elég lett az Apartmani Vekicre");
if (nb("Molnár panzió", "chevrolet@molnar.hu", "Szeged")) fails.push("chevrolet@molnar.hu a név miatt elég lett");
// An everyday word of the name is never its only match (lexicon nameCommonWords; prod 2026-12-02).
if (nb("Loyal Hidden Place", "mariasplace2@gmail.com", "Korčula", "HR")) fails.push("a „place” köznév egyedül elég lett (mariasplace2@ → Loyal Hidden Place)");
if (nb("Villa Sweet Holiday Slime", "villasweetdreams5@gmail.com", "Slime", "HR")) fails.push("a „sweet” köznév egyedül elég lett (villasweetdreams5@ → Villa Sweet Holiday)");
if (nb("Sunny Garden Apartman", "sunnygardenapartman@gmail.com", "Siófok") !== "named_mailbox") fails.push("a csupa köznévből álló név a teljes névvel sem illeszkedik");
if (nb("Loyal Hidden Place", "loyalhiddenplace@gmail.com", "Korčula", "HR") !== "named_mailbox") fails.push("a köznév mellett álló sajátos szó (loyal) nem illeszkedik");
// A name of everyday words only: every one of them, two or more, or one with the town; no room-type suffix.
if (nb("Zöld Liget Vendégház - Two-Bedroom House", "zoldligetvendeghaz@gmail.com", "Balatonfenyves") !== "named_mailbox") fails.push("a csupa köznévből álló név (Zöld Liget) a szobatípus-utótag miatt nem illeszkedik");
// …but ONE everyday word, even with the town, is no name match (coordinator 2026-12-05: otthon@pannonmento.hu → „Otthon”).
if (nb("Tisno Central apartments", "tisnocentral@gmail.com", "Tisno", "HR")) fails.push("egyetlen köznév a településsel (tisnocentral@) elég lett");
if (nb("Golden vendégház", "goldenstarbull@gmail.com", "Balatonszabadi")) fails.push("egyetlen köznév település nélkül (goldenstarbull@) elég lett");

// 4c. A street address as the name is no lodging's name (coordinator 2026-12-02: „Dákó utca” ← ferenc.dako@h36.hu).
if (!isStreetName("Dákó utca") || !isStreetName("Ulica kralja Zvonimira 12")) fails.push("az utcanév szállásnévnek számít");
if (isStreetName("Obala Apartments") || isStreetName("Napsor Vendégház") || isStreetName("Ház a Sor végén")) fails.push("szállásszót viselő név utcanévnek számít");
if (namesTheLodging("ferenc.dako", "Dákó utca", "Kecskemét")) fails.push("a „Dákó utca” névre illeszkedett a ferenc.dako@ cím");

// 4d. A bot wall (perfdrive, datadome, cloudflare challenge, /sorry/ …) is no website, and an address read off it
//     is no contact and no evidence (coordinator 2026-12-02: „Vila Agneza” ← block@njuskalo.hr via perfdrive).
const wall = "https://validate.perfdrive.com/9423d1/?ssa=d6ff&ssc=http%3A%2F%2Fwww.njuskalo.hr%2Fprivatni-smjestaj%2Fvila-agneza&ssk=block@njuskalo.hr";
for (const u of [wall, "https://geo.captcha-delivery.com/captcha/?initialCid=x", "https://example.hr/cdn-cgi/challenge-platform/h/b/orchestrate", "https://www.google.com/sorry/index?continue=x"]) {
  if (!isBotWallUrl(u)) fails.push(`a botvédelmi oldal nem ismerszik fel: ${u}`);
  if (classifyWebsite(u) !== "none") fails.push(`a botvédelmi oldal honlapnak számít: ${u}`);
}
for (const u of ["https://villa-agneza.hr/", "https://www.apartmani-captain.hr/kontakt", "https://sorry-apartments.com/"]) if (isBotWallUrl(u)) fails.push(`rendes oldal botvédelminek számít: ${u}`);
if (!foreignMailboxReason("block@agneza-mail.hr", { name: "Vila Agneza", city: "Sveti Filip i Jakov", country: "HR", website: wall.replace("block@njuskalo.hr", "block@agneza-mail.hr") })) fails.push("a botvédelmi oldal URL-jéből vett cím kontaktnak számít");
if (ownWebsite(wall)) fails.push("a botvédelmi oldal saját honlapnak számít");
if (storedEvidence({ name: "Vila Agneza Rogoznica", email: "vilaagnezarogoznica@gmail.com", city: "Rogoznica", country: "HR", contacts: [{ kind: "email", value: "vilaagnezarogoznica@gmail.com", source: "places", sourceUrl: wall, accepted: true }] }, now)) fails.push("a botvédelmi oldalról vett cím bizonyíték lett");

// 4e. Domain and source-object evidence (coordinator 2026-12-02 night, prod: of 389 unproven waiting leads,
//     19 had the own website's domain, 71 an own domain no one read; 441 leads carried their address on
//     their own OSM object / Maps card).
//   · same domain, the page does not load → the domain's name must name the lodging;
const eg = "https://www.egreskert.hu/";
//     CONTRA_RULE 4 (2026-12-04): …unless the domain is named after the lodging — then a page must name the town.
if (await findContactEvidence({ name: "Egres Kert Vendégház", email: "info@egreskert.hu", city: "Balinka", country: "HU", website: eg }, noPages, null, now)) {
  fails.push("a névből képzett domainen álló cím (egreskert.hu) be nem töltő honlappal igazolt (4. szabály)");
}
const sz = "https://www.szoboszlo.com/";
if (await findContactEvidence({ name: "Apartman szoboszló", email: "anita@szoboszlo.com", city: "Hajdúszoboszló", country: "HU", website: sz }, noPages, null, now)) {
  fails.push("a település nevét viselő domain (szoboszlo.com) betöltés nélkül igazolt");
}
//   · same domain, a real page that speaks of lodging → own_domain (the town need not be named);
//     but a collective domain of lodging words only (hostels.hu — coordinator 2026-12-05) never (mailboxDefect).
const hb = "http://www.hostels.hu/";
if (await findContactEvidence({ name: "Hostel Bánki", email: "info@hostels.hu", city: "Budapest", country: "HU", website: hb }, pages({ [hb]: "<h1>Hostels in Budapest</h1> Olcsó szállás, hostel szobák, foglalás online, reggeli" }), null, now)) {
  fails.push("a gyűjtő-domain (hostels.hu) címe igazolt");
}
const kb = "http://www.rozsahostel.hu/";
// (OWN_SITE_TIE_RULE, QA-2 12-05: the page must also show THIS lodging — its address, phone or whole name)
if (await findContactEvidence({ name: "Hostel Bánki", email: "info@rozsahostel.hu", city: "Budapest", country: "HU", website: kb }, pages({ [kb]: "<h1>Rózsa Hostel</h1> Olcsó szállás, hostel szobák, foglalás online, reggeli" }), null, now)) {
  fails.push("a honlap domainjén álló cím egy másik szállás oldalán (a lead címe, telefonja, teljes neve nélkül) igazolt");
}
if ((await findContactEvidence({ name: "Hostel Bánki", email: "info@rozsahostel.hu", city: "Budapest", country: "HU", address: "Bánki Donát u. 3", website: kb }, pages({ [kb]: "<h1>Rózsa Hostel</h1> Olcsó szállás, hostel szobák, foglalás online, reggeli — Budapest, Bánki Donát u. 3" }), null, now))?.kind !== "own_domain") {
  fails.push("a honlap domainjén álló cím a szállásról szóló honlap mellett nem igazolt");
}
// (OWN_SITE_TIE_RULE 9, QA-1 12-13: a whole name is every non-type word of it — „Tisza Hotel” is not „Tisza Kuckó”)
const th = "https://tiszahotel.hu/";
if (await findContactEvidence({ name: "Tisza Kuckó", email: "szobak@tiszahotel.hu", city: "Szeged", country: "HU" }, pages({ [th]: "<h1>Tisza Hotel</h1> Szálloda Szeged belvárosában, szobák, foglalás online, reggeli" }), null, now)) {
  fails.push("a névrokon szálloda domainje (Tisza Hotel ← Tisza Kuckó) igazolt");
}
//   · the address's own domain read as the site: names the lodging AND the town → own_domain;
const cv = "https://centralvendeghaz.hu/";
// (one everyday word — „Central” — needs the lead's own street there: ADDRESS_RULE 2)
const central = { name: "Central Lodge Székesfehérvár", email: "recepcio@centralvendeghaz.hu", city: "Székesfehérvár", address: "Arany János u. 14", country: "HU", website: "https://www.booking.com/hotel/hu/central-lodge.html" };
if ((await findContactEvidence(central, pages({ [cv]: "<h1>Central Lodge</h1> Vendégház Székesfehérvár belvárosában, Arany János utca 14." }), null, now))?.kind !== "own_domain") {
  fails.push("a cím saját domainje (centralvendeghaz.hu), ami a szállást és a települést megnevezi, nem igazolt");
}
if (await findContactEvidence({ ...central, city: "Győr" }, pages({ [cv]: "<h1>Central Lodge</h1> Vendégház Székesfehérvár belvárosában" }), null, now)) {
  fails.push("a cím domainje a település megnevezése nélkül is igazolt");
}
//   · not: an ISP's mail domain, a national park's, a bare given name (annagrandhotel.hu for „Anna Vendégház”);
const visited: string[] = [];
const spy: Fetcher = async (u) => { visited.push(u); return "<h1>Dublin Fogadó</h1> Szentgotthárd szállás"; };
if (await findContactEvidence({ name: "Dublin Fogadó", email: "dublinhotel@sztgnet.hu", city: "Szentgotthárd", country: "HU" }, spy, null, now)) fails.push("az internetszolgáltató levelezőjén (sztgnet.hu) álló cím igazolt");
if (visited.some((u) => u.includes("sztgnet"))) fails.push("a szolgáltatói levelező domainjét (sztgnet.hu) honlapként olvasta");
const ag = "https://annagrandhotel.hu/";
if (await findContactEvidence({ name: "Anna Vendégház", email: "reservation@annagrandhotel.hu", city: "Balatonfüred", country: "HU" }, pages({ [ag]: "<h1>Anna Grand Hotel</h1> Balatonfüred, szálloda" }), null, now)) {
  fails.push("a csupasz keresztnevet viselő domain (annagrandhotel.hu) az „Anna Vendégház” címe lett");
}
if (!domainNamesLodging("majorkatiszafured.hu", { name: "Majorka - Two-Bedroom Apartment", city: "Tiszafüred" })) fails.push("a majorkatiszafured.hu nem viseli a „Majorka” nevet");
if (domainNamesLodging("ohb.hu", { name: "Sporthotel 2002 Kft.", city: "Zalakaros" })) fails.push("az ohb.hu a szállás nevét viseli");
if (domainNamesLodging("cerovacke-spilje.hr", { name: "Sobe-rooms-zimmer Cerovac", city: "Gračac", country: "HR" })) fails.push("a település nevét viselő domain (cerovacke-spilje.hr, a barlangok oldala) a szállás nevét viseli");
//   · the lead's own OSM object / Maps card carried this very address → maps; another address → nothing.
const osmLead = { name: "Napsugár Vendégház", email: "napsugar.kati@gmail.com", city: "Tihany", country: "HU", sourceKind: "osm", sourceEmail: "Napsugar.Kati@gmail.com " };
if (storedEvidence(osmLead, now)?.kind !== "maps") fails.push("a lead saját OSM-objektumán álló cím nem igazolt");
if (storedEvidence({ ...osmLead, email: "masik@gmail.com" }, now)) fails.push("a saját OSM-objektum egy MÁSIK címet is igazolt");
if (storedEvidence({ ...osmLead, sourceKind: "inbound_request" }, now)) fails.push("nem forrás-objektumról (inbound_request) jött cím igazolt");
if (evidenceLeadFromRaw("x", null, null, { email: "a@b.hu", sources: ["osm"], scrapedContact: { email: "a@b.hu" } }).sourceEmail !== "a@b.hu") fails.push("az evidenceLeadFromRaw nem adja át a forrás-objektum címét");

// 4f. A free mailbox carrying ANOTHER lodging's name contradicts the lead (coordinator 2026-12-03: „Nadins
//     Guesthouse” ← ruttkaivendeghaz@gmail.com; Estella ↔ Blanka of 12-02): only a source-tied evidence (own site,
//     own portal page, own OSM object / Maps card) admits it; the gates hold it looked-at or not.
const nadins = { name: "Nadins Guesthouse", city: "Székesfehérvár", country: "HU" };
if (contradictingMailbox("ruttkaivendeghaz@gmail.com", nadins) !== "ruttkai") fails.push("a ruttkaivendeghaz@ a „Nadins Guesthouse”-nál nem ellentmondó");
for (const [e, lead] of [
  ["kucamazzini@gmail.com", { name: "Lika holiday home Mazini", city: "Mazin", country: "HR" }],
  ["marszelinavilla@gmail.com", { name: "Gondalapos 65 vendégház", city: "Békésszentandrás", country: "HU" }],
  ["cactus.apartment@gmail.com", { name: "Agave Suites Szeged", city: "Szeged", country: "HU" }],
  // A given name beside a type word is a lodging name too (coordinator 2026-12-03).
  ["apartmanikazimir@gmail.com", { name: "Apartmani Mia Šolta", city: "Nečujam", country: "HR" }],
  ["apartmanilona@gmail.com", { name: "Hajdúszoboszlói Apartmanok", city: "Hajdúszoboszló", country: "HU" }],
  ["laciapartman.zalakaros@gmail.com", { name: "Bíró Apartman", city: "Zalakaros", country: "HU" }],
] as const) if (!contradictingMailbox(e, lead)) fails.push(`ellentmondó cím nem ismerszik fel: ${e} („${lead.name}”)`);
for (const [e, lead] of [
  ["apartmani.tonko330kneze@gmail.com", { name: "Apartmani Tonko", city: "Korčula", country: "HR" }],
  ["luxapartments.gyoparos@gmail.com", { name: "Lux apartments", city: "Orosháza", country: "HU" }],
  ["siopenthouse22@gmail.com", { name: "Penthouse Apartman", city: "Hajdúszoboszló", country: "HU" }],
  ["aranyapartman.info@gmail.com", { name: "Aranytó Apartman", city: "Siófok", country: "HU" }],
  ["zsofiszallas@gmail.com", { name: "Zsófia Vendégház", city: "Jászszentandrás", country: "HU" }],
  ["kazimir.horvat@gmail.com", { name: "Apartmani Mia Šolta", city: "Nečujam", country: "HR" }],
  ["apartmanikazimir@gmail.com", { name: "Apartmani Kažimir", city: "Nečujam", country: "HR" }],
  ["laciapartman.zalakaros@gmail.com", { name: "Laci Apartman", city: "Zalakaros", country: "HU" }],
  ["freerooms.tata@gmail.com", { name: "Wagner Apartman", city: "Tata", country: "HU" }],
  ["csobaiistvancsaba@gmail.com", { name: "Still Panzió", city: "Kisvárda", country: "HU" }],
  ["info@ruttkaivendeghaz.hu", nadins],
] as const) if (contradictingMailbox(e, lead)) fails.push(`nem ellentmondó cím ellentmondónak számít: ${e} („${lead.name}”) — ${contradictingMailbox(e, lead)}`);
//   · the gates: held without evidence AND without a look (an owner-approved queue row); a source-tied evidence admits it.
{
  const goga = { name: "Apartmani Goga", city: "Murter", country: "HR" };
  if (!contradictionHold("info@travel-tourist.com", goga, { email: "info@travel-tourist.com", kind: "portal", url: "https://travel-tourist.com/accommodation/goga-apartmani-murter" })) fails.push("a forrás-portál saját domainjén álló cím (portál-bizonyítékkal) átmegy");
  if (contradictionHold("goga.murter@gmail.com", goga, { email: "goga.murter@gmail.com", kind: "portal", url: "https://travel-tourist.com/accommodation/goga-apartmani-murter" })) fails.push("a portál-lapon álló freemail tulaj-cím tartva");
  if (contradictionHold("info@apartmani-goga.hr", goga, { email: "info@apartmani-goga.hr", kind: "portal", url: "https://apartmani-goga.hr/en/contact" })) fails.push("a szállás nevét viselő domain saját lapja (portálként olvasva) tartva");
}
if (!contradictionHold("ruttkaivendeghaz@gmail.com", nadins, null)) fails.push("a kapu a meg nem nézett ellentmondó címet átengedi");
if (contradictionHold("ruttkaivendeghaz@gmail.com", nadins, { email: "ruttkaivendeghaz@gmail.com", kind: "own_site" })) fails.push("a saját honlapon álló ellentmondó cím is tartva");
if (!contradictionHold("ruttkaivendeghaz@gmail.com", nadins, { email: "ruttkaivendeghaz@gmail.com", kind: "named_web" })) fails.push("névegyezés-bizonyíték (named_web) átengedi az ellentmondó címet");
//   · CONTRA_RULE 2: a page naming the address's OTHER lodging is that lodging's („Apartmani Kažimir” on visitsolta.com
//     verified apartmanikazimir@ for „Apartmani Mia Šolta” — the island „Šolta” named it); old portal evidence is not believed.
{
  const mia = { name: "Apartmani Mia Šolta", city: "Nečujam", country: "HR", lat: null, lng: null, website: null, email: "apartmanikazimir@gmail.com" } as unknown as EvidenceLead;
  const vs = "https://visitsolta.com/en/accommodation/317";
  const viaWeb = await findContactEvidence(mia, pages({ [vs]: "Discover Šolta · Apartmani Kažimir · Ulica zašćitka 17 Nečujam apartmanikazimir@gmail.com" }), async () => [{ title: "Apartmani Kažimir", link: vs, snippet: "" }], now);
  if (viaWeb) fails.push(`a másik szállás oldala igazolta az ellentmondó címet (${viaWeb.kind})`);
  const own = await findContactEvidence({ ...mia, website: "https://apartmani-mia.hr/" } as EvidenceLead, pages({ "https://apartmani-mia.hr/": "Apartmani Mia Šolta · Nečujam · apartmanikazimir@gmail.com" }), null, now);
  if (own?.kind !== "own_site" || own.contraRule !== CONTRA_RULE) fails.push("a saját honlap nem igazolja az ellentmondó címet, vagy nincs rajta a szabály-változat");
  if (!contradictionHold(mia.email, mia, { email: mia.email, kind: "portal" })) fails.push("a régi szabállyal talált portál-bizonyíték átengedi az ellentmondó címet");
  if (contradictionHold(mia.email, mia, { email: mia.email, kind: "portal", contraRule: CONTRA_RULE })) fails.push("a mostani szabállyal talált portál-bizonyíték nem engedi át");
}
//   · no name-match evidence for it: the own site names the lodging and the town, the address is not on it.
const ns = "https://nadins.hu/";
if (await findContactEvidence({ ...nadins, email: "ruttkaivendeghaz@gmail.com", website: ns }, pages({ [ns]: "<h1>Nadins Guesthouse</h1> Székesfehérvár vendégház" }), null, now)) fails.push("az ellentmondó cím névegyezésből igazolt");
if ((await findContactEvidence({ ...nadins, email: "ruttkaivendeghaz@gmail.com", website: ns }, pages({ [ns]: "<h1>Nadins Guesthouse</h1> Székesfehérvár vendégház ruttkaivendeghaz@gmail.com" }), null, now))?.kind !== "own_site") fails.push("a saját honlapon álló ellentmondó cím nem igazolt");

// 4g. A sighting „read off the own site” whose page is an aggregator's / portal's / a bot wall is a stranger's
//     (prod 2026-12-03: four guests' gmail addresses off a freecancellations.com/search page on „Tamás Apartmanház”,
//     98 rows held as twins): never accepted, never evidence, never a twin key — whenever it was written.
const fc = "https://www.freecancellations.com/search/F2giQ1NcFnYAXFIBVVhYTQ8KVxsyRlRC?lat=46.8505&lng=17.88207&language=en";
if (!ownSiteSightingIsForeign({ source: "own_site", sourceUrl: fc })) fails.push("az aggregátor-oldalról olvasott cím saját-oldalas kontaktnak számít");
if (!ownSiteSightingIsForeign({ source: "own_site", sourceUrl: "https://www.booking.com/hotel/hu/tamas.html" })) fails.push("a portál-bejegyzésről olvasott cím saját-oldalas kontaktnak számít");
if (ownSiteSightingIsForeign({ source: "own_site", sourceUrl: "https://tamasapartmanhaz.hu/kapcsolat" })) fails.push("a valódi saját oldal címe idegennek számít");
if (ownSiteSightingIsForeign({ source: "osm", sourceUrl: fc })) fails.push("nem saját-oldalas forrást is idegennek vett");
{
  const tamas = { name: "Tamás Apartmanház", city: "Balatonfüred", country: "HU", lat: null, lng: null, email: "tamasapartmanhaz@gmail.com", website: fc,
    contacts: [{ kind: "email", value: "tamasapartmanhaz@gmail.com", source: "own_site", sourceUrl: fc, accepted: true }] } as unknown as EvidenceLead;
  if (storedEvidence(tamas, now)) fails.push("az aggregátor-oldalon látott cím tárolt bizonyíték lett");
}

// 4g2. The supply's Facebook row (source „facebook” + the matched page) is no evidence by itself (coordinator
//      2026-12-04: positive evidence only): its page is READ — address + lodging + town on it; a login wall gives none.
{
  const fbLead = (src: string, url: string) =>
    ({ name: "Rozmaring Vendégház", city: "Tokaj", country: "HU", lat: null, lng: null, email: "kissanna77@gmail.com", website: null,
      contacts: [{ kind: "email", value: "kissanna77@gmail.com", source: src, sourceUrl: url, accepted: true }] }) as unknown as EvidenceLead;
  const fu = "https://www.facebook.com/rozmaringtokaj/about";
  if (storedEvidence(fbLead("facebook", fu), now)) fails.push("az FB-sor oldal-olvasás nélkül bizonyíték (storedEvidence)");
  if (await findContactEvidence(fbLead("facebook", fu), noPages, null, now)) fails.push("az olvashatatlan (bejelentkezési falas) FB-oldal igazolt");
  const fr = await findContactEvidence(fbLead("facebook", fu), pages({ [fu]: "Rozmaring Vendégház · Tokaj · kissanna77@gmail.com" }), null, now);
  if (fr?.kind !== "portal" || fr.url !== fu) fails.push(`az elolvasott FB-oldal (cím + szállás + település) nem igazol: ${JSON.stringify(fr)}`);
  if (await findContactEvidence(fbLead("facebook", fu), pages({ [fu]: "Rozmaring Vendégház · Tokaj · írjon üzenetet" }), null, now)) fails.push("a címet nem mutató FB-oldal igazolt");
}

// 4h. An owner-approved row (queued, a resend too) with an unproven or contradicting address is held with the
//     reason; once the lead's address is proven it goes back to the queue with its own earlier note (coordinator
//     2026-12-03: the owner's Mehet is for the lead; prod: „Margitka Faház” ← meggyesipanzio@, a resend row).
{
  const base = { name: "Margitka Faház", city: "Vásárosnamény", country: "HU" };
  const resend = "ÚJRAKÜLDÉS (nem kézbesült: a cím nem létezik)";
  const contra = contactHoldDecision({ ...base, status: "queued", note: resend, email: "meggyesipanzio@citromail.hu", evidence: null, triedEmail: null });
  if (contra?.to !== "held" || !contra.note.startsWith(CONTACT_HOLD_PREFIX) || !contra.note.endsWith(resend)) fails.push("a sorban álló, ellentmondó című jóváhagyott sor nincs tartva (vagy elveszett a régi megjegyzése)");
  const unproven = contactHoldDecision({ ...base, status: "queued", note: "tulaj jóváhagyta", email: "kovacsne1960@gmail.com", evidence: null, triedEmail: "kovacsne1960@gmail.com" });
  if (unproven?.to !== "held") fails.push("a sorban álló, nem igazolt kontaktú sor nincs tartva");
  if (contactHoldDecision({ ...base, status: "queued", note: "tulaj jóváhagyta", email: "kovacsne1960@gmail.com", evidence: null, triedEmail: null })) fails.push("a még meg nem nézett sorban álló sort is tartja (előbb a futtató nézze meg)");
  const back = contactHoldDecision({ ...base, status: "held", note: contra?.note ?? "", email: "margitkafahaz@gmail.com", evidence: { email: "margitkafahaz@gmail.com", kind: "named_mailbox", rule: NAMED_MAILBOX_RULE, crossRule: 1 }, triedEmail: null });
  if (back?.to !== "queued" || back.note !== resend) fails.push("az igazolt új címmel a tartott sor nem áll vissza a régi megjegyzésével");
  if (contactHoldDecision({ ...base, status: "held", note: contra?.note ?? "", email: "margitkafahaz@gmail.com", evidence: null, triedEmail: null })) fails.push("a még meg nem nézett új címmel a tartott sor visszaáll");
  if (contactHoldDecision({ ...base, status: "held", note: "JÓVÁHAGYÁSRA VÁR (egylépéses átnéző: MEHET)", email: "margitkafahaz@gmail.com", evidence: { email: "margitkafahaz@gmail.com", kind: "named_mailbox" }, triedEmail: null })) fails.push("nem kontakt-tartott sort is a sorba enged");
}

// 4i. An address on a public body's domain — a state's, a municipality's, an office's mail server, a settlement's
//     own domain — is proven only by its own site, its portal page or its Maps card, never by a name match and never
//     by a page of a public body's own site (coordinator 2026-12-04: „Sóstó Apartman”, Székesfehérvár ←
//     sosto@szekesfehervar.hu, named_web off turizmus.szekesfehervar.hu/sosto — the town's mailbox).
{
  for (const e of ["sosto@szekesfehervar.hu", "kulcsoshaz@morahalom.hu", "info@dubrovnik.hr", "titkarsag@ph.pecs.hu", "szallas@valami.gov.hu"]) {
    if (!publicDomainOf(e)) fails.push(`hivatali / település-domain nem ismerszik fel: ${e}`);
  }
  for (const e of ["sostoapartman@gmail.com", "info@sostoapartman.hu", "recepcio@centralvendeghaz.hu", "info@hotelszekesfehervar.hu"]) {
    if (publicDomainOf(e)) fails.push(`nem hivatali domain hivatalinak számít: ${e} (${publicDomainOf(e)})`);
  }
  const sosto = { name: "Sóstó Apartman", city: "Székesfehérvár", country: "HU", lat: null, lng: null, website: null, email: "sosto@szekesfehervar.hu" } as unknown as EvidenceLead;
  const town = "https://turizmus.szekesfehervar.hu/sosto";
  const viaTown = await findContactEvidence(sosto, pages({ [town]: "Sóstó Apartman Székesfehérvár szállás sosto@szekesfehervar.hu" }), async () => [{ title: "Sóstó", link: town, snippet: "" }], now);
  if (viaTown) fails.push(`a település saját oldala / névegyezés igazolta a hivatali-domain címet (${viaTown.kind})`);
  const viaListing = await findContactEvidence({ ...sosto, listings: [{ url: town }] } as unknown as EvidenceLead, pages({ [town]: "Sóstó Apartman Székesfehérvár sosto@szekesfehervar.hu" }), null, now);
  if (viaListing) fails.push("a település saját oldalán álló listázás igazolta a hivatali-domain címet");
  const own = "https://sostoapartman.hu/";
  const viaOwn = await findContactEvidence({ ...sosto, website: own } as EvidenceLead, pages({ [own]: "Sóstó Apartman Székesfehérvár apartman kiadó sosto@szekesfehervar.hu" }), null, now);
  if (viaOwn?.kind !== "own_site" || viaOwn.contraRule !== CONTRA_RULE) fails.push("a szállás saját honlapja nem igazolja a hivatali-domain címet, vagy nincs rajta a szabály-változat");
  //   · the gates: no evidence, a name match, an older own_site, or own_domain → held; current source-tied → passes.
  for (const ev of [null, { email: sosto.email, kind: "named_web" }, { email: sosto.email, kind: "named_mailbox", contraRule: CONTRA_RULE }, { email: sosto.email, kind: "own_domain", contraRule: CONTRA_RULE }, { email: sosto.email, kind: "own_site" }]) {
    if (!contradictionHold(sosto.email, sosto, ev)) fails.push(`a kapu átengedi a hivatali-domain címet ezzel: ${JSON.stringify(ev)}`);
  }
  for (const kind of ["own_site", "portal", "maps"]) {
    if (contradictionHold(sosto.email, sosto, { email: sosto.email, kind, contraRule: CONTRA_RULE })) fails.push(`a kapu a mostani szabállyal talált ${kind} bizonyítékot sem hiszi el`);
  }
  if (contradictionHold("info@sostoapartman.hu", sosto, { email: "info@sostoapartman.hu", kind: "own_domain", contraRule: CONTRA_RULE })) fails.push("a saját domainű cím is tartva");
  //   · public institutions (coordinator 2026-12-04: tavasbarlang@bfnp.hu on „Tapolcai Barlang Apartman”).
  for (const e of ["tavasbarlang@bfnp.hu", "info@dinpi.hu", "titkarsag@jamuzeum.hu", "x@elte.hu", "info@sulinet.hu", "plebania@plebania-tihany.hu", "info@np-plitvicka-jezera.hr", "ured@unizg.hr", "x@skole.hr", "a@b.edu"]) {
    if (!publicDomainOf(e)) fails.push(`közintézményi domain nem ismerszik fel: ${e}`);
  }
  for (const e of ["reception@museumhotel.hu", "szallas@uni-hotel.hu", "info@lovasiskola.hu", "info@barlangapartman.hu", "diving@skola-ronjenja.hr", "info@villakatolik.hr"]) {
    if (publicDomainOf(e)) fails.push(`nem közintézményi domain annak számít: ${e} (${publicDomainOf(e)})`);
  }
  const tapolca = { name: "Tapolcai Barlang Apartman", city: "Tapolca", country: "HU" };
  if (!contradictionHold("tavasbarlang@bfnp.hu", tapolca, { email: "tavasbarlang@bfnp.hu", kind: "named_mailbox", rule: NAMED_MAILBOX_RULE } as never)) fails.push("a nemzeti park címét névegyezés átengedi");
}

// 4j. A theme's template address is never a contact and never evidence, even off the own site (coordinator
//     2026-12-04: „Little Sea House”, Tkon ← contact@yourmail.com).
{
  for (const e of ["contact@yourmail.com", "info@yourdomain.hu", "your.email@gmail.com", "name@mail.com", "email@email.com", "user@domain.com", "ime@mydomain.hr", "azonemailcime@gmail.com", "onemailcime@freemail.hu", "vasa.email@net.hr", "primjer@gmail.com", "youremailaddress@x.hr", "mail@gmail.com", "minta1@gmail.com"]) {
    if (!placeholderMailbox(e)) fails.push(`sablon-helyőrző cím nem ismerszik fel: ${e}`);
    if (!foreignMailboxReason(e)) fails.push(`sablon-helyőrző cím kontaktnak számít: ${e}`);
  }
  for (const e of ["mail.kovacs@gmail.com", "mail@helesfavendeghaz.hu", "mintavendeghaz@gmail.com", "nameday@gmail.com", "apartmanibuco@email.t-com.hr", "littleseahouse@gmail.com", "info@littleseahouse.hr", "younes@gmail.com", "emailhaz@gmail.com", "x@example.invalid"]) {
    if (placeholderMailbox(e)) fails.push(`valódi cím sablonnak számít: ${e}`);
  }
  const lsh = { name: "Little Sea House", city: "Tkon", country: "HR", lat: null, lng: null, email: "contact@yourmail.com", website: "https://littleseahouse.com/" } as unknown as EvidenceLead;
  if (await findContactEvidence(lsh, pages({ "https://littleseahouse.com/": "Little Sea House Tkon apartments contact@yourmail.com" }), null, now)) fails.push("a saját honlapon maradt sablon-cím bizonyíték lett");
  if (!contradictionHold(lsh.email, lsh, { email: lsh.email, kind: "own_site", contraRule: CONTRA_RULE })) fails.push("a kapu átengedi a sablon-címet own_site bizonyítékkal");
  if (contactHoldDecision({ status: "queued", note: "x", name: lsh.name, city: "Tkon", country: "HR", email: lsh.email, evidence: { email: lsh.email, kind: "own_site" }, triedEmail: null })?.to !== "held") fails.push("a sorban álló sablon-című sor nincs tartva");
}

// 4k. Name-match rule 4 (coordinator 2026-12-04: „Palermo Kert Vendégház”, Dabas ← aliceroompalermo@gmail.com).
{
  const palermo = { name: "Palermo Kert Vendégház", city: "Dabas", country: "HU", email: "aliceroompalermo@gmail.com" };
  if (namedMailboxEvidence(palermo, now.toISOString())) fails.push("az idegen típusszavas, idegen szót viselő cím névegyezésből igazolt (aliceroompalermo@)");
  if (!foreignTypeWithStranger("aliceroompalermo@gmail.com", palermo)) fails.push("(a) nem ismeri fel: room + alice");
  if (namedMailboxEvidence({ ...palermo, email: "palermo@gmail.com" }, now.toISOString())) fails.push("(b) egy helynév egymagában igazol (palermo@)");
  if (!namedMailboxEvidence({ ...palermo, email: "palermokertvendeghaz@gmail.com" }, now.toISOString())) fails.push("a teljes nevet viselő cím nem igazolt");
  // The owners' own, measured on prod: a surname that is also a village, a Croatian lead's „rooms”, the lead's own type word.
  for (const [email, lead] of [
    ["szekelyfogado@gmail.com", { name: "Székely Vendégház Csaroda", city: "Csaroda", country: "HU" }],
    ["residencebiocic@gmail.com", { name: "Apartments Biočić", city: "Korčula", country: "HR" }],
    ["m16balaton@gmail.com", { name: "M16 - Balaton apartman", city: "Siófok", country: "HU" }],
    ["roomsmarija@gmail.com", { name: "Rooms Marija", city: "Split", country: "HR" }],
    ["sunnyhouse.kovacs@gmail.com", { name: "Sunny House Kovács", city: "Siófok", country: "HU" }],
  ] as const) if (foreignTypeWithStranger(email, lead) || isPlaceWord(email.split("@")[0]!)) fails.push(`a tulaj saját címét a 4. szabály elveti: ${email}`);
}

// 4l. Another lodging TYPE under a shared brand (coordinator 2026-12-04: „Helikon Terasz Apartman” and „Helikon Terrace
//     Susanne Apartment”, Keszthely ← info@hotelhelikon.hu — the Hotel Helikon's): contradicting, source-tied only.
{
  const terasz = { name: "Helikon Terasz Apartman", city: "Keszthely", country: "HU" };
  for (const [e, lead] of [
    ["info@hotelhelikon.hu", terasz],
    ["info@hotelhelikon.hu", { name: "Helikon Terrace Susanne Apartment", city: "Keszthely", country: "HU" }],
    ["reservation@annagrandhotel.hu", { name: "Anna Vendégház", city: "Balatonfüred", country: "HU" }],
    ["hotelkovacs@t-online.hu", { name: "Kovács nyaraló", city: "Vásárosnamény", country: "HU" }],
  ] as const) if (!otherTypeMailbox(e, lead) || !contradictingMailbox(e, lead)) fails.push(`más szállástípus közös márkanéven nem ellentmondó: ${e} („${lead.name}”)`);
  // The lead itself, the same class, a type-less name, two shared words, and a panzió (neutral) stay the lead's.
  for (const [e, lead] of [
    ["info@hotelhelikon.hu", { name: "Helikon Hotel", city: "Keszthely", country: "HU" }],
    ["info@wolfhotel.hu", { name: "Wolf panzió", city: "Sárvár", country: "HU" }],
    ["info@helikonterasz-hotel.hu", terasz],
    ["info@helikonapartman.hu", terasz],
    ["villaana@gmail.com", { name: "Apartmani Ana", city: "Split", country: "HR" }],
    ["info@hotelhelikon.hu", { name: "Helikon", city: "Keszthely", country: "HU" }],
  ] as const) if (otherTypeMailbox(e, lead)) fails.push(`a saját cím más szállástípusnak számít: ${e} („${lead.name}”)`);
  const ev = { email: "info@hotelhelikon.hu" };
  if (!contradictionHold(ev.email, terasz, { ...ev, kind: "named_mailbox" })) fails.push("a kapu névegyezéssel átengedi a más típusú szállás címét");
  if (!contradictionHold(ev.email, terasz, { ...ev, kind: "own_domain", contraRule: 2 })) fails.push("a kapu a régi szabállyal talált own_domain bizonyítékot elhiszi");
  if (contradictionHold(ev.email, terasz, { ...ev, kind: "own_site", contraRule: CONTRA_RULE })) fails.push("a saját oldalán álló cím is tartva");
  //   · its own domain read as the lodging's site is no evidence for it.
  const t = { ...terasz, lat: null, lng: null, email: "info@hotelhelikon.hu", website: null } as unknown as EvidenceLead;
  if (await findContactEvidence(t, pages({ "https://hotelhelikon.hu/": "Hotel Helikon Keszthely — Helikon szálloda a Balaton partján" }), null, now)) fails.push("a más típusú szállás saját domainje igazolta a címet");
}

// 4m. A domain named after the lodging (coordinator 2026-12-04, CONTRA_RULE 4: „Borostyán Vendégház” Répáshuta ←
//     info@borostyan-panzio.hu, whose site is the Debrecen „Borostyán Szálláshely”): the name is no evidence; only a
//     page naming the lead's TOWN ties it.
{
  const bor = { name: "Borostyán Vendégház", city: "Répáshuta", country: "HU" };
  const be = "info@borostyan-panzio.hu";
  if (namedDomainOf(be, bor) !== "borostyan-panzio.hu") fails.push("a szállás nevéből képzett domain nem ismert fel (borostyan-panzio.hu)");
  for (const e of ["borostyan@gmail.com", "borostyan@freemail.hu", "info@ohb.hu", "polgarmester@repashuta.hu"]) if (namedDomainOf(e, bor)) fails.push(`nem névből képzett domain annak számít: ${e}`);
  if (namedMailboxEvidence({ ...bor, email: be }, now.toISOString())) fails.push("a névből képzett domain neve maga igazolta a címet (named_mailbox)");
  //   · the gates: name-match kinds and pre-rule-4 own_domain / own_site are held; source-tied ones pass.
  //     (a pre-rule-4 own_site / own_domain stays believed by the gates: the runner judges it again — wiring below.)
  for (const ev of [null, { email: be, kind: "named_mailbox", rule: 4 }, { email: be, kind: "named_site" }, { email: "masik@gmail.com", kind: "portal" }]) {
    if (!contradictionHold(be, bor, ev)) fails.push(`a kapu átengedi a névből képzett domaint ezzel: ${JSON.stringify(ev)}`);
  }
  for (const ev of [{ email: be, kind: "portal" }, { email: be, kind: "maps" }, { email: be, kind: "named_web" }, { email: be, kind: "own_domain", contraRule: CONTRA_RULE }, { email: be, kind: "own_site", contraRule: CONTRA_RULE }, { email: be, kind: "own_domain" }]) {
    if (contradictionHold(be, bor, ev)) fails.push(`a kapu tartja a településhez kötött bizonyítékú címet: ${JSON.stringify(ev)}`);
  }
  //   · a contradicting address's rule-3 evidence stays believed (rule 4 changed nothing there).
  const terasz = { name: "Helikon Terasz Apartman", city: "Keszthely", country: "HU" };
  if (contradictionHold("info@hotelhelikon.hu", terasz, { email: "info@hotelhelikon.hu", kind: "own_site", contraRule: 3 })) fails.push("a 3. szabállyal igazolt ellentmondó cím a 4. bevezetésével tartva lett");
  //   · the runner: the domain's site naming the lodging but ANOTHER town is no evidence; naming the town is.
  const debrecen = "<title>Borostyán Szálláshely Debrecen</title> Borostyán panzió szállás Debrecen, Nagyerdő — info@borostyan-panzio.hu";
  const lead = { ...bor, lat: null, lng: null, email: be, website: "http://www.bukkiszallasok.hu/" } as unknown as EvidenceLead;
  if (await findContactEvidence(lead, pages({ "https://borostyan-panzio.hu/": debrecen }), null, now)) fails.push("a másik település névrokon honlapja igazolta a címet (Debrecen ← Répáshuta)");
  const ok = await findContactEvidence(lead, pages({ "https://borostyan-panzio.hu/": "<h1>Borostyán Vendégház</h1> Répáshuta, Bánya-hegy — info@borostyan-panzio.hu" }), null, now);
  if (ok?.kind !== "own_domain" || Number(ok?.contraRule) !== CONTRA_RULE) fails.push(`a települést megnevező saját domain nem igazolt 4. szabállyal: ${JSON.stringify(ok)}`);
  //   · the lead's own stored website on that domain: a namesake page elsewhere showing the address is no evidence.
  const own = { ...lead, website: "https://borostyan-panzio.hu/" } as unknown as EvidenceLead;
  if (await findContactEvidence(own, pages({ "https://borostyan-panzio.hu/": debrecen }), null, now)) fails.push("a saját honlapként tárolt, másik települést nevező névrokon oldal igazolta a címet");
  if (storedEvidence(own, now)) fails.push("oldal-olvasás nélkül igazolt a névből képzett domain (storedEvidence)");
  //   · the open web: a page naming the town still ties it (named_web), one naming only another town does not.
  const search: Searcher = async () => [{ link: "https://x.example/a", title: "", snippet: "" }];
  const web = await findContactEvidence(lead, pages({ "https://x.example/a": "Borostyán Vendégház, Répáshuta — info@borostyan-panzio.hu" }), search, now);
  if (web?.kind !== "named_web") fails.push(`a települést megnevező webes oldal nem igazolja a névből képzett domaint: ${JSON.stringify(web)}`);
  //   · the stored website a dead deep link on the same domain: its root is read (boutiquehotelcenter.hu/en/impressum/).
  const deep = { ...lead, website: "https://borostyan-panzio.hu/en/impressum/" } as unknown as EvidenceLead;
  if ((await findContactEvidence(deep, pages({ "https://borostyan-panzio.hu/": "<h1>Borostyán Vendégház</h1> Répáshuta" }), null, now))?.kind !== "own_domain") fails.push("a be nem töltő mélylinkű honlap domain-gyökere nem olvasva");
  //   · a portal's room-type suffix in the name is no word the own page must carry (horizond.hu).
  const hz = { name: "HorizOND Vendégház - Four-Bedroom House", city: "Szerencs", country: "HU", lat: null, lng: null, email: "info@horizond.hu", website: null } as unknown as EvidenceLead;
  if ((await findContactEvidence(hz, pages({ "https://horizond.hu/": "HorizOND Vendégház — pihenés Szerencs mellett" }), null, now))?.kind !== "own_domain") fails.push("a portál szobatípus-utótagja miatt a saját domain nem igazolt (horizond.hu)");
  const rs = readFileSync(`${ROOT}scripts/contact-evidence-run.mts`, "utf8");
  //   · CONTRA_RULE 5: a page that refuses us (403 to the prod IP) decides nothing. The lead's own website on the
  //     address's domain vouches then only when it came from its own Maps / OSM card (scrapedContact.website).
  const nf = "http://notafaeger.hu/";
  const nota = { name: "Nótafa Vendégház Eger", city: "Eger", country: "HU", lat: null, lng: null, email: "info@notafaeger.hu", website: nf, sourceKind: "magellan", sourceWebsite: nf } as unknown as EvidenceLead;
  const refused = { isBlocked: (u: string) => u.includes("notafaeger.hu") };
  const nv = await findContactEvidence(nota, noPages, null, now, refused);
  if (nv?.kind !== "own_domain" || !nv.unread) fails.push(`a Maps-adatlapról jött, elutasító saját honlap nem igazol (Nótafa): ${JSON.stringify(nv)}`);
  if (await findContactEvidence({ ...nota, sourceWebsite: null, sourceKind: "magellan" } as EvidenceLead, noPages, null, now, refused)) fails.push("a nem független forrásból jött (kontaktkeresés / névből képzett) honlap elutasítva igazolt");
  if (await findContactEvidence(nota, noPages, null, now)) fails.push("a be nem töltő (nem elutasító, halott) honlap igazolt");
  if (await findContactEvidence({ ...nota, sourceKind: "magellan" } as EvidenceLead, pages({ [nf]: "<h1>Nótafa Vendégház</h1> Debrecen" }), null, now, refused)) fails.push("a másik települést nevező, betöltő oldal igazolt");
  if (await findContactEvidence({ ...lead, sourceKind: "magellan", sourceWebsite: "http://www.bukkiszallasok.hu/" } as EvidenceLead, noPages, null, now, { isBlocked: () => true })) fails.push("a Borostyán elutasító oldallal igazolt");
  //   · the vak minta's wrong addresses stay out with every refusal too (another town on the loaded page).
  for (const [name, city, e, page] of [
    ["Fehér galamb apartman - Two-Bedroom Apartment", "Gyál", "info@feher-galamb-vendeghaz.hu", "A Tolmácson található Fehér Galamb Vendégház honlapja"],
    ["Kiskakas Panzió", "Tótvázsony", "kiskakas@kiskakasetterem.hu", "Kiskakas Étterem – Étterem Székesfehérvár"],
    ["Edina House Apartment", "Balatonboglár", "info@edinavendeghaz.hu", "Edina Vendégház – Mosonmagyaróváron"],
  ] as const) {
    const d = e.slice(e.indexOf("@") + 1);
    const l = { name, city, country: "HU", lat: null, lng: null, email: e, website: null } as unknown as EvidenceLead;
    if (await findContactEvidence(l, pages({ [`https://${d}/`]: page }), null, now, { isBlocked: () => false })) fails.push(`a vak minta rossz címe igazolt: ${e}`);
  }
  //   · the runner: keeps only an evidence that SAW the address on a refused page; judges portal / maps not again.
  // (coordinator 12-05: an unread third party's page keeps nothing — only the lodging's own site and the Maps card)
  if (!/KEEP_ON_BLOCK_KINDS: ReadonlySet<string> = new Set\(\["own_site", "maps"\]\)/.test(rs)) fails.push("a futtató név-alapú vagy harmadik féltől való bizonyítékot is megtart elutasító oldalnál");
  if (!/tradeMailboxWord\(r\.email, \{ name: r\.name, city: r\.city \}\)/.test(rs) || !/: trade\n\s+\? \{ at: nowIso, email, reason: `a cím egy más tevékenységű cím/.test(rs)) fails.push("a futtató a névegyezéses más tevékenységű címet nem ítéli újra / nem adja vissza az utánpótlásnak");
  if (!/NAMED_DOMAIN_REJUDGE_KINDS: ReadonlySet<string> = new Set\(\["own_site", "own_domain", "named_mailbox", "named_site"\]\)/.test(rs)) fails.push("a futtató a portál-bizonyítékot is újraítéli a településszabállyal");
  if (!/or \$\{staleTried\('w'\)\}/.test(rs) || !/contra: CONTRA_RULE,/.test(rs)) fails.push("a 4. szabállyal tévesen visszavont, bizonyíték nélküli leadet a futtató nem nézi újra");
  //   · regression: a name-bearing free mailbox still proves by its name.
  if (namedMailboxEvidence({ name: "Pimpó Vendégház", email: "pimpovendeghaz@gmail.com", city: "Baj", country: "HU" }, now.toISOString())?.kind !== "named_mailbox") fails.push("a névviselő ingyenes postafiók már nem igazol");
  //   · wiring: the runner judges a domain-named address's stored evidence again.
  if (!/\(named && NAMED_DOMAIN_REJUDGE_KINDS\.has\(ev\?\.kind \?\? ""\)\)/.test(rs) || !/'own_site', 'named_mailbox'/.test(rs)) fails.push("a futtató nem értékeli újra a névből képzett domain régi bizonyítékát");
}

// 4n. A curator's source (coordinator 2026-12-04: 390 of 418 unproven waiting addresses were curated with no
//     source): the page the curator saw the address on is read — it must show it AND name the lodging and its town.
{
  const pv = "https://szallas.example/tata/platanos";
  const cur = (url: string) => ({
    name: "Platános Apartman Tata - Two-Bedroom Apartment", city: "Tata", country: "HU", lat: null, lng: null,
    email: "szotyori.robi@gmail.com", website: null,
    contacts: [{ kind: "email", value: "szotyori.robi@gmail.com", source: "curator", sourceUrl: url, accepted: true }],
  }) as unknown as EvidenceLead;
  const okPage = "<h1>Platános Apartman</h1> Tata, Fekete út — kapcsolat: szotyori.robi@gmail.com";
  const v = await findContactEvidence(cur(pv), pages({ [pv]: okPage }), null, now);
  if (v?.kind !== "portal" || v.url !== pv) fails.push(`a kurátor forrás-oldala (cím + szállás + település) nem igazol: ${JSON.stringify(v)}`);
  if (await findContactEvidence(cur(pv), pages({ [pv]: "<h1>Platános Apartman</h1> Tata — írjon nekünk" }), null, now)) fails.push("a címet nem mutató kurátor-forrás igazolt");
  if (await findContactEvidence(cur(pv), pages({ [pv]: "<h1>Platános Apartman</h1> Győr — szotyori.robi@gmail.com" }), null, now)) fails.push("a másik települést nevező kurátor-forrás igazolt");
  const fb = "https://www.facebook.com/platanosapartmantata";
  if (await findContactEvidence(cur(fb), noPages, null, now)) fails.push("a kurátor által megadott, olvashatatlan FB-oldal igazolt");
  if (await findContactEvidence({ ...cur(pv), contacts: [] } as EvidenceLead, pages({ [pv]: okPage }), null, now)) fails.push("forrás nélküli kurátori cím igazolt");
  //   · the console: curatorSourceUrl + the ledger row; the evidence search takes curated addresses at once, first.
  if (curatorSourceUrl(" https://x.hu/a ") !== "https://x.hu/a" || curatorSourceUrl("javascript:alert(1)") || curatorSourceUrl("nem link")) fails.push("a kurátori forrás-URL ellenőrzése hibás");
  const dataSrc = readFileSync(`${ROOT}src/console/data.ts`, "utf8");
  if (!/source: "curator", sourceUrl: src, accepted: true/.test(dataSrc)) fails.push("a konzol nem írja ledger-sorba a kurátor forrását");
  if (!/emailSource: form\.get\("emailSource"\)/.test(readFileSync(`${ROOT}src/console/serv` + `er.ts`, "utf8"))) fails.push("a konzol mentése nem veszi át a forrás-URL-t");
  const srch = readFileSync(`${ROOT}scripts/contact-search-run.mts`, "utf8");
  if (!/or l\.raw \? 'emailCuratedAt'\)/.test(srch) || !/Number\(!!b\.raw\.emailCuratedAt\) - Number\(!!a\.raw\.emailCuratedAt\)/.test(srch)) fails.push("a bizonyíték-keresés nem veszi előre a kurátori címeket");
}

// 4p. One everyday word is no name; the town alone ties nothing (coordinator 2026-12-05: „Otthon”, Kaposvár, Petőfi
//     u. 7-9 ← otthon@pannonmento.hu off the Pannon Mentő care home's page, Füredi u. 53).
{
  const otthon = { name: "Otthon", email: "otthon@pannonmento.hu", city: "Kaposvár", address: "Petőfi u. 7-9", country: "HU", website: null } as EvidenceLead;
  if (!singleEverydayName("Otthon", "Kaposvár") || !singleEverydayName("Otthon Apartman", "Kaposvár") || !singleEverydayName("Fészek Vendégház", "Eger")) fails.push("az egyetlen hétköznapi szóból álló név nem ismert fel");
  if (singleEverydayName("Sunny Garden Apartman", "Siófok") || singleEverydayName("Nótafa Vendégház Eger", "Eger")) fails.push("két köznév / sajátos szó is egyszavas hétköznapi névnek számít");
  if (nb("Otthon", "otthon@pannonmento.hu", "Kaposvár") || nb("Otthon Apartman", "otthonapartman@gmail.com", "Kaposvár")) fails.push("az „otthon” név a címben névegyezésnek számít");
  const care = "<h1>Pannon Mentő</h1> Idősek otthona — 7400 Kaposvár, Füredi u. 53. Kapcsolat: otthon@pannonmento.hu";
  if ((await findContactEvidence(otthon, webPage(care), web(""), now))) fails.push("az idősotthon oldala (más utca) igazolta az „Otthon” címét");
  if (!contradictionHold(otthon.email, otthon, { email: otthon.email, kind: "named_web" })) fails.push("a kapu átengedi az egyszavas köznévre tárolt named_web bizonyítékot");
  //   · the address rule: another address of the town rejects; the lead's own street ties; else the name AS a lodging.
  const pa = postalAddresses("7400 Kaposvár, Füredi u. 53. és Fő utca 3/A, illetve ulica Kralja Tomislava 5");
  if (!pa.some((a) => a.street === "furedi" && a.numbers.includes(53)) || !pa.some((a) => a.street === "fo" && a.numbers.includes(3)) || !pa.some((a) => a.street === "tomislava")) fails.push(`a postacímek kinyerése hibás: ${JSON.stringify(pa)}`);
  const lead = { address: "Petőfi u. 7-9", city: "Kaposvár" };
  if (!addressConflict(care, lead)) fails.push("a település más utcája nem ellentmondás");
  if (addressConflict("Kaposvár, Petőfi utca 8 — szállás", lead)) fails.push("a lead saját címe (tartományon belül) ellentmondásnak számít");
  if (!addressConflict("Kaposvár, Petőfi utca 21", lead)) fails.push("ugyanaz az utca más házszámmal nem ellentmondás");
  if (addressConflict("Portál Kft., 1051 Budapest, Váci út 1", lead)) fails.push("a portál más településen álló székhelye ellentmondásnak számít");
  if (addressConflict(care, { address: null, city: "Kaposvár" })) fails.push("ismeretlen lead-címnél ellentmondást jelez");
  if (addressConflict("Pátyod, Kossuth u. 106 — Csillagház", { address: "Kossuth Lajos u. 106", city: "Pátyod" }) || addressConflict("9022 Győr, Újkapu u. 29.", { address: "Új Kapu u. 29", city: "Győr" }) || addressConflict("Recsk, Ady Endre utca 8", { address: "Ady u. 8-b", city: "Recsk" })) fails.push("a többszavas / egybeírt utcanév ellentmondásnak számít");
  if (addressConflict("8630 Balatonboglár Hunyadi J. út 29.", { address: "Hunyadi u. 29", city: "Balatonboglár" }) || addressConflict("Balatonalmádi, Kazinczy F. utca 10.", { address: "Kazinczy u. 10", city: "Balatonalmádi" })) fails.push("a monogramos utcanév (Hunyadi J. út) ellentmondásnak számít");
  if (!namedAsLodging("kamp „Adriana” Glavičine 9", "Kamp Adriana", "Tkon") || !namedAsLodging("Haus Fillum - Balatonboglár", "Fillum Apartman", "Balatonboglár")) fails.push("a kamp / haus szó mellett álló név nem számít szállásnak");
  //   · a town's list of lodgings: the others' addresses, far from the address and the name, are no conflict.
  const list = `Balatonmáriafürdő magánszállások. Viola Apartman, Balatonmáriafürdő, Viola u. 4. ${"x ".repeat(200)} Kaposi-lak — kaposi@gmail.com, szállás`;
  if (addressConflict(list, { address: "Árpád u. 14", city: "Balatonmáriafürdő", email: "kaposi@gmail.com", name: "Kaposi-lak" })) fails.push("a település szálláslistáján álló MÁS szállás címe ellentmondásnak számít");
  if (!singleEverydayName("Blue Apartman", "Makó") || singleEverydayName("Villa Ana", "Bol") || singleEverydayName("Panoramic Art Apartment", "Pécs")) fails.push("az egyszavas köznév-név felismerése hibás (Villa Ana / Panoramic Art)");
  if (!namedAsLodging("Nótafa Vendégház — szobák, foglalás", "Nótafa Vendégház Eger", "Eger") || namedAsLodging("A Nótafa dalkör fellépése a művelődési házban volt tavaly ősszel, ahol sokan voltak jelen és hallgatták a dalokat", "Nótafa Vendégház Eger", "Eger")) fails.push("a szállásként nevezés felismerése hibás");
  //   · the open web: a page naming the town and the lodging but not as a lodging, no street → not tied; with the street → tied.
  const nf = { name: "Nótafa Vendégház Eger", email: "kjanos77@gmail.com", city: "Eger", address: "Kossuth utca 4", country: "HU", website: null } as EvidenceLead;
  if (await findContactEvidence(nf, webPage("Eger városi hírek. A Nótafa dalkör tagjai idén is ott voltak a fesztiválon, a sok érdeklődő mellett: kjanos77@gmail.com"), web(""), now)) fails.push("a település + név (szállásként nem nevezve, utca nélkül) igazolt");
  if ((await findContactEvidence(nf, webPage("Eger, Kossuth utca 4. Nótafa Vendégház: kjanos77@gmail.com"), web(""), now))?.kind !== "portal") fails.push("a lead utcáját mutató oldal nem igazol");
  // (QA-3 12-06, third-party name rule: a lead with a street is tied by the name only together with its street or phone)
  if (await findContactEvidence(nf, webPage("Nótafa Vendégház Eger — szállás, foglalás: kjanos77@gmail.com"), web(""), now)) fails.push("utcás leadnél a név-egyezés utca és telefon nélkül igazol");
  if ((await findContactEvidence({ ...nf, address: null } as EvidenceLead, webPage("Nótafa Vendégház Eger — szállás, foglalás: kjanos77@gmail.com"), web(""), now))?.kind !== "portal") fails.push("utca és telefon nélküli leadnél a teljes név nem igazol");
  if (await findContactEvidence(nf, webPage("Nótafa Vendégház Eger, Dobó tér 9 — szállás: kjanos77@gmail.com"), web(""), now)) fails.push("a település más címét mutató oldal igazolt");
  //   · a stored page evidence of an older rule: its page is read again, no search; stamped with ADDRESS_RULE.
  const pu = "https://web.example/old";
  const stored = { ...otthon, contactEvidence: { email: otthon.email, kind: "named_web", url: pu, at: "2026-12-03T00:00:00Z" } } as EvidenceLead;
  if (await findContactEvidence(stored, pages({ [pu]: care }), null, now)) fails.push("a tárolt oldal újraolvasva is igazol (más utca)");
  const nfStored = { ...nf, contactEvidence: { email: nf.email, kind: "portal", url: pu, at: "2026-12-03T00:00:00Z" } } as EvidenceLead;
  const again = await findContactEvidence(nfStored, pages({ [pu]: "Nótafa Vendégház Eger, Kossuth utca 4 — szállás: kjanos77@gmail.com" }), null, now);
  if (again?.kind !== "portal" || again.addrRule !== ADDRESS_RULE) fails.push(`a tárolt oldal újraolvasása nem igazol a mostani szabállyal: ${JSON.stringify(again)}`);
  //   · a conflicting postal address is reported (the runner hands the lead back at once, the lead's address untouched).
  const seenConf: string[] = [];
  await findContactEvidence(nfStored, pages({ [pu]: "Nótafa Vendégház Eger, Dobó tér 9 — szállás: kjanos77@gmail.com" }), null, now, { onAddressConflict: (u) => seenConf.push(u) });
  if (seenConf[0] !== pu) fails.push("a más postacímet mutató oldal nem jelentődik a futtatónak");
  const run = readFileSync(`${ROOT}scripts/contact-evidence-run.mts`, "utf8");
  if (!/conflicts\.length\s*\?\s*\{ at: nowIso, email, reason:/.test(run)) fails.push("a futtató a címeltérésnél nem ad azonnali handbacket");
  if (!/staleAddr\('w'\)/.test(run) || !/addrRule: ADDRESS_RULE, unread: true/.test(run)) fails.push("a futtató nem ítéli újra a régi címszabályú oldal-bizonyítékot");
  //   · ADDRESS_RULE 2 — the address's own domain read as the site (coordinator 2026-12-05): recepcio@centralvendeghaz.hu
  //     is the Central Lodge's (Arany János u. 14), not the „Central Studio Apartment”'s (Mészöly Géza u. 10). Per lead.
  if (ADDRESS_RULE < 2) fails.push("ADDRESS_RULE < 2: a cím saját domainjén olvasott oldal nem esik a címszabály alá");
  const cvh = "https://centralvendeghaz.hu/";
  const cvhPage = "<h1>Central Lodge</h1> <h2>Central Studio Apartment</h2> Szobák, foglalás. 8000 Székesfehérvár Arany János utca 14. recepcio@centralvendeghaz.hu";
  const studio = { name: "Central Studio Apartment", email: "recepcio@centralvendeghaz.hu", city: "Székesfehérvár", address: "Mészöly Géza utca 10.", country: "HU", website: null } as EvidenceLead;
  const lodge = { name: "Central Lodge", email: "recepcio@centralvendeghaz.hu", city: "Székesfehérvár", address: "Arany János u. 14", country: "HU", website: null } as EvidenceLead;
  const cvConf: string[] = [];
  if (await findContactEvidence(studio, pages({ [cvh]: cvhPage }), null, now, { onAddressConflict: (u) => cvConf.push(u) })) fails.push("a más postacímet adó saját-domain oldal igazolja a Central Studio címét");
  if (cvConf[0] !== cvh) fails.push("a saját-domain oldal címeltérése nem jelentődik a futtatónak");
  if ((await findContactEvidence(lodge, pages({ [cvh]: cvhPage }), null, now))?.kind !== "own_domain") fails.push("a lead utcáját mutató saját-domain oldal nem igazolja a Central Lodge címét");
  //     the real page says „Centrál Vendégház”: the lead's own street and house number tie it; another lead's do not.
  const cvhReal = "Centrál Vendégház Székesfehérvár +36 20 519 2318 8000 Székesfehérvár Arany János utca 14. Szobafoglalás recepcio@centralvendeghaz.hu";
  if ((await findContactEvidence(lodge, pages({ [cvh]: cvhReal }), null, now))?.kind !== "own_domain") fails.push("a lead utcáját és házszámát mutató saját-domain oldal (Centrál Vendégház) nem köti a Central Lodge címét");
  if (await findContactEvidence(studio, pages({ [cvh]: cvhReal }), null, now)) fails.push("a Centrál Vendégház oldala a Central Studio címét köti");
  if (await findContactEvidence({ ...lodge, address: "Arany János u." } as EvidenceLead, pages({ [cvh]: cvhReal.replace("Arany János utca 14.", "Arany János utca") }), null, now)) fails.push("házszám nélküli utca-egyezés a név nélkül is köt");
  //     one everyday word („Central”) and no street on the page: the name proves nothing.
  const cvhBare = "<h1>Central Lodge</h1> Székesfehérvár — szobák, foglalás. recepcio@centralvendeghaz.hu";
  if (await findContactEvidence(lodge, pages({ [cvh]: cvhBare }), null, now)) fails.push("egyszavas köznév-név, utca nélkül, a saját-domain oldalon igazol");
  //     the gates hold a stored own_domain of such a name until it is judged again, and let it go after.
  if (!contradictionHold(studio.email, studio, { email: studio.email, kind: "own_domain", contraRule: CONTRA_RULE })) fails.push("a kapu átengedi a régi szabállyal igazolt Central Studio címét");
  if (contradictionHold(lodge.email, lodge, { email: lodge.email, kind: "own_domain", contraRule: CONTRA_RULE, addrRule: ADDRESS_RULE })) fails.push("a kapu tartja az újraítélt Central Lodge címét");
  if (contradictionHold("info@hederapartman.hu", { name: "HÉDER Apartmanok", city: "Eger" }, { email: "info@hederapartman.hu", kind: "own_domain", contraRule: CONTRA_RULE })) fails.push("a kapu a jellegzetes nevű saját-domaines címet is tartja");
  if (addressConflict("Kapcsolat: 3994 Bózsva, Lónyai út 22 — Örömvölgy Vendégház", { address: "Lónyay útca 22", city: "Bózsva", email: "foglalas@oromvolgyvendeghaz.eu", name: "Örömvölgy Vendégház" })) fails.push("a régies -y / -i írásmód (Lónyay = Lónyai) címeltérésnek számít");
  if (!/function addrStale/.test(run) || !/readOwnDomain/.test(run)) fails.push("a futtató nem ítéli újra a cím saját domainjén olvasott régi bizonyítékot");
}

// 4o. A street's / the town's word is no mark, another trade's address goes by a source only (coordinator 2026-12-05:
//     „Zárda utcai Apartman”, Kaposvár ← zardadental@gmail.com, a Zárda utca dental surgery's).
{
  const at = now.toISOString();
  const z = { name: "Zárda utcai Apartman", city: "Kaposvár", country: "HU", lat: null, lng: null, email: "zardadental@gmail.com", website: null } as unknown as EvidenceLead;
  if (namedMailboxEvidence(z, at)) fails.push("(a/b) a zardadental@ névegyezésből igazolt");
  if (namedMailboxEvidence({ ...z, email: "zardaapartman@gmail.com" } as EvidenceLead, at)) fails.push("(a) az utcanév egymagában igazol (zardaapartman@)");
  if (!contradictionHold(z.email, z, { email: z.email, kind: "named_mailbox" })) fails.push("(a/b) a kapu átengedi a régi névegyezéses zardadental@-ot");
  if (!contradictionHold(z.email, z, { email: z.email, kind: "named_web" })) fails.push("(b) a más tevékenységű cím névegyezéses webes találattal átmegy");
  // A portal listing a trade's address is the trade's ad (coordinator 2026-12-05: improbau.projekt@ for „Retron Villa”).
  if (!contradictionHold(z.email, z, { email: z.email, kind: "portal" })) fails.push("(b) a portál-lapon álló más tevékenységű cím átmegy");
  if (contradictionHold(z.email, z, { email: z.email, kind: "own_site" })) fails.push("(b) a saját oldalon álló más tevékenységű cím is tartva");
  if (!contradictionHold("zardaapartman@gmail.com", z, { email: "zardaapartman@gmail.com", kind: "named_mailbox" })) fails.push("(a) a kapu átengedi az utcanévvel egyező régi bizonyítékot");
  const kv = { name: "Kaposvári Vendégház", city: "Kaposvár", country: "HU", lat: null, lng: null, email: "kaposvari@gmail.com", website: null } as unknown as EvidenceLead;
  if (namedMailboxEvidence(kv, at)) fails.push("(a) a település mellékneve egymagában igazol (kaposvari@)");
  if (!placeNameWords("Egri Csillag Apartman", "Eger").has("egri") || placeNameWords("Egri Csillag Apartman", "Eger").has("csillag")) fails.push("(a) a település melléknevét (egri) nem ismeri fel, vagy a szállás nevét is elveszi");
  if (placeNameWords("Szőlős Vendégház Zamárdi", "Zamárdi").size) fails.push("(a) a -i végű település (Zamárdi) nevéből hamis melléknevet képez");
  if (!placeNameWords("Apartmani Ulica Matije Gupca", "Split").has("matije")) fails.push("(a) a horvát utcanevet nem ismeri fel");
  // The lodging's own name stays a mark: a distinctive word beside the street's is still enough.
  if (namedMailboxEvidence({ ...z, name: "Pimpó Apartman Zárda utca", email: "pimpoapartman@gmail.com" } as EvidenceLead, at)?.kind !== "named_mailbox") fails.push("(a) a szállás saját neve elveszett az utcanév mellett");
  for (const [e, w] of [["kovacsbt@gmail.com", "bt"], ["info@kissandraskft.hu", "kft"], ["info@autoszervizkaposvar.hu", "autoszerviz"], ["drkiss.fogaszat@gmail.com", "fogaszat"], ["stomatolog.ana@gmail.com", "stomatolog"], ["mjenjacnica.dioklecijan@gmail.com", "mjenjacnica"], ["frizerski.salon.ivana@gmail.com", "frizerski"], ["info@trgovina-mara.hr", "trgovina"], ["ljekarna.split@gmail.com", "ljekarna"]] as const) {
    if (tradeMailboxWord(e, { name: "Napsugár Vendégház" }) !== w) fails.push(`(b) a más tevékenységű címet nem ismeri fel: ${e}`);
  }
  for (const e of ["abtour@gmail.com", "salona.apartmani@gmail.com", "lawn@gmail.com", "ev.kiss@gmail.com", "napsugarvendeghaz@gmail.com"]) {
    if (tradeMailboxWord(e, { name: "Napsugár Vendégház" })) fails.push(`(b) ártatlan címet más tevékenységűnek lát: ${e}`);
  }
  // The lodging's own company: a company form beside its DISTINCTIVE word on a free mailbox (coordinator 2026-12-05).
  if (tradeMailboxWord("perle.vin11kft@gmail.com", { name: "Perle Vendégház", city: "Kesztölc" })) fails.push("(b) a szállás megkülönböztető nevét viselő kft-s cím is csak forrással mehet");
  if (namedMailboxEvidence({ name: "Perle Vendégház", city: "Kesztölc", country: "HU", lat: null, lng: null, email: "perle.vin11kft@gmail.com", website: null } as unknown as EvidenceLead, at)?.kind !== "named_mailbox") fails.push("(b) a perle.vin11kft@ névegyezéssel nem igazol");
  for (const [e, n, c] of [["csaladipanziokft@gmail.com", "Családi Panzió Cigánd", "Cigánd"], ["apartmancentrumkft@gmail.com", "Centrum Apartman", "Nagykálló"], ["hunyadivendeghaz@unikornkft.hu", "Hunyadi Vendégház", "Dunaföldvár"], ["zardaapartmankft@gmail.com", "Zárda utcai Apartman", "Kaposvár"], ["perledental@gmail.com", "Perle Vendégház", "Kesztölc"], ["szinvahouseinvestkft@gmail.com", "Szinva Apartman", "Miskolc"]] as const) {
    if (!tradeMailboxWord(e, { name: n, city: c })) fails.push(`(b) általános / utcanév / idegen domain / más szakma mellett a cég-cím forrás nélkül mehet: ${e}`);
  }
  if (tradeMailboxWord("info@dentalapartman.hu", { name: "Dental Apartman" })) fails.push("(b) a szállás saját nevében álló szó is tiltott");
  // Croatian trade words (lexicon, with or without diacritics): another trade's address beside the lodging's name needs a source.
  const dio = { name: "Room Dioklecijan", city: "Split", country: "HR", lat: null, lng: null, email: "mjenjacnica.dioklecijan@gmail.com", website: null } as unknown as EvidenceLead;
  if (namedMailboxEvidence(dio, at)) fails.push("(b) a pénzváltó címe (mjenjacnica.dioklecijan@) névegyezéssel igazol");
  if (!contradictionHold(dio.email, dio, { email: dio.email, kind: "named_mailbox", rule: 5 } as never)) fails.push("(b) a kapu átengedi a régi névegyezéses mjenjacnica.dioklecijan@-ot");
  if (contradictionHold(dio.email, dio, { email: dio.email, kind: "own_site" })) fails.push("(b) a saját oldalon álló pénzváltó-cím is tartva");
  if (tradeMailboxWord("mjenjačnica.split@gmail.com", { name: "Vila Ana" }) !== "mjenjacnica") fails.push("(b) ékezetes szakmaszót nem ismeri fel");
  if (tradeMailboxWord("roomdioklecijan@gmail.com", { name: "Room Dioklecijan", city: "Split" })) fails.push("(b) a szállás saját címét más tevékenységűnek látja");
  if (NAMED_MAILBOX_RULE < 6) fails.push("a névviselő szabály változata nem lépett (a régi bizonyítékot a futtató nem ítéli újra)");
}

// 4b. Not looked at = not held.


if (!contactUnproven({ email: "A@gmail.com ", evidenceEmail: null, triedEmail: "a@gmail.com" })) fails.push("a megnézett, bizonyíték nélküli cím a lapon maradt");
if (contactUnproven({ email: "a@gmail.com", evidenceEmail: "a@gmail.com", triedEmail: "a@gmail.com" })) fails.push("az igazolt cím kiesik a lapról");

// 5. Wiring.
const src = (p: string): string => readFileSync(`${ROOT}${p}`, "utf8");
for (const [file, re] of [
  ["src/outreach/sharedContactGate.ts", /c\.accepted && !ownSiteSightingIsForeign\(c\)/],
  ["src/scraper/enrichContact.ts", /ownSiteSightingIsForeign\(\{ source: "own_site", sourceUrl: l\.website \}\)/],
] as const) if (!re.test(src(file))) fails.push(`az idegen-oldalas kontakt-szabály nincs bekötve: ${file}`);
// The two places a wall entered by (the repo's own presence probe and own-site contact reader) skip it.
const presenceSrc = src("src/scraper/enrichPresence.ts");
if (!/if \(isBotWallUrl\(r\.finalUrl\)\) continue;/.test(presenceSrc)) fails.push("a honlap-kereső (enrichPresence) a botvédelmi oldalra vivő átirányítást honlapnak veszi");
const contactSrc = src("src/scraper/enrichContact.ts");
if (!/foreignDomains\.size >= 3 \? rawSiteEmails\.filter/.test(contactSrc)) fails.push("a saját-oldal kontaktolvasó más vállalkozások listájáról (3+ idegen domain) is vesz címet");
if (!/const rawSiteEmails =\s+isBotWallUrl\(l\.website\) \|\|/.test(contactSrc) || /l\.assessment\?\.emails\?\.find|\(l\.assessment\?\.emails \?\? \[\]\)\.(map|filter)/.test(contactSrc)) fails.push("a saját-oldal kontaktolvasó (enrichContact) botvédelmi oldalról is vesz címet");
// Classified-ads portals (Njuškalo, Jófogás …) are portals: their address is never a contact (migration 0174).
const mig = src("migrations/0174_classifieds_portal_domains.sql");
for (const d of ["njuskalo.hr", "index.hr", "jofogas.hu", "ingatlan.com"]) if (!mig.includes(`"${d}"`)) fails.push(`az apróhirdetési portál (${d}) nincs a portál-listában`);
const queue = src("src/console/approvalQueue.ts");
const qBody = queue.slice(queue.indexOf("export async function listPendingApprovals"), queue.indexOf("// ── The waiting list, cached"));
// Owner 2026-12-07: the page offers a finished plan without contact evidence (the send still holds it).
if (/hasContactEvidence\(/.test(qBody)) fails.push("a jóváhagyó lap (listPendingApprovals) megint kontakt-bizonyítékot kér (tulaj 12-07)");
const runner = src("scripts/contact-evidence-run.mts");
if (!/jsonb_set\(raw, '\{contactEvidence\}'/.test(runner) || !/findContactEvidence\(/.test(runner)) fails.push("a futtató nem írja a bizonyítékot");
// Hand-back (futószalag rule 2): after HANDBACK_AFTER looks the lead goes to the supply with the address it
// is about, and the retry pass skips it; a new address (pass 1) or a rule change brings it back.
for (const [file, re] of [
  ["src/outreach/autoDispatch.ts", /if \(contradictionHold\(l\.email,/],
  ["src/outreach/sharedContactGate.ts", /const contra = self \? contradictionHold\(value, self,/],
  ["scripts/contact-evidence-run.mts", /const foreignName = contradictingMailbox\(email, lead\)/],
  ["scripts/contact-evidence-run.mts", /or \$\{staleContra\('w'\)\}/],
  ["scripts/contact-evidence-run.mts", /or d\.status = 'queued'/],
  ["scripts/contact-evidence-run.mts", /const d = contactHoldDecision\(/],
  ["scripts/contact-evidence-run.mts", /\.filter\(\(r\) => publicDomainOf\(r\.email\) \|\| placeholderMailbox\(r\.email\)\)/],
  ["scripts/contact-evidence-run.mts", /or \$\{isStalePublic\('w'\)\}/],
  ["src/outreach/autoDispatch.ts", /contraRule: l\.ev_contra/],
  ["src/outreach/sharedContactGate.ts", /contraRule: self\.evidence_contra/],
  // Hand-back only after the address had its web search; a handed-back, never-searched lead still gets it, first.
  ["scripts/contact-evidence-run.mts", /looks >= HANDBACK_AFTER && \(searched \|\| searchedBefore \|\| !searchOn\)/],
  ["scripts/contact-evidence-run.mts", /or \(\$\{searchOn\} and coalesce\(\(w\.raw->'contactEvidenceTried'->>'searched'\)::boolean, false\) = false\)\)\n/],
] as const) if (!re.test(src(file))) fails.push(`az ellentmondó-cím kapu nincs bekötve: ${file}`);
if (
  !/HANDBACK_AFTER/.test(runner) ||
  !/handback\?: \{ at: string; reason: string; email: string \}/.test(runner) ||
  !/\{ at: nowIso, email, reason: handbackReason\(/.test(runner) ||
  !/coalesce\(w\.raw->'contactEvidenceTried'->'handback'->>'email', ''\) <> lower\(btrim\(w\.raw->>'email'\)\)/.test(runner)
) {
  fails.push("a futtató nem küldi vissza az utánpótlásnak a sokadszor sikertelen leadet, vagy az újrapróba nem hagyja ki");
}
// The backfill pass: every never-looked-at lead, with no count limit.
const pass1 = runner.slice(runner.indexOf("// Pass 1: never looked at"), runner.indexOf("// Pass 2: looked at"));
if (!/contactEvidenceTried'->>'email', ''\) <> lower/.test(pass1) || /limit \$\{/.test(pass1)) fails.push("a futtató első köre nem az összes még nem nézett lead (backfill)");
// A name-bearing mailbox judged by an older rule is judged again, and taken back when it no longer holds.
if (!/staleNamed\('w'\)/.test(pass1) || !/raw - 'contactEvidence'/.test(runner)) fails.push("a futtató nem értékeli újra (és nem vonja vissza) a régi szabállyal mentett névviselő bizonyítékot");
// …and a look without evidence by an older rule is looked at again (rule 3 loosened rule 2): the look carries its rule.
if (!/contactEvidenceTried'->>'rule'/.test(runner) || !/rule: NAMED_MAILBOX_RULE[,\s}]/.test(runner)) fails.push("a régebbi szabállyal sikertelenül megnézett leadet a futtató nem nézi újra");
if (namedMailboxEvidence({ name: "Pimpó Vendégház", email: "pimpovendeghaz@gmail.com", city: "Baj", country: "HU" }, now.toISOString())?.rule !== NAMED_MAILBOX_RULE) fails.push("a névviselő bizonyíték nem viseli a szabály változatát");
if (!/"citoviso-contact-evidence\.timer": \{ "target": "prod" \}/.test(src("deploy/systemd/targets.json"))) fails.push("az időzítő nincs élesre jelölve (targets.json)");
if (!/scripts\/contact-evidence-run\.mts/.test(src("deploy/systemd/citoviso-contact-evidence.service"))) fails.push("az egység nem a futtatót indítja");

// 4q. The queued rows (coordinator 2026-12-05, the queue 112 → 178 with wrong recipients): the address's own defects,
//     another place's domain, a trade on a portal — and the gate at the moment of sending / on every way onto the queue.
{
  // 7) a link's residue: cleaned, then strictly valid; as stored, never valid, never proven, never mailed.
  if (cleanEmailAddress("czanekne@freemail.hu%20n") !== "czanekne@freemail.hu") fails.push("a cím végi URL-szemét nem tisztul le");
  for (const [a, b] of [["hello@csendeskert.hu\u200b", "hello@csendeskert.hu"], ["kismokusapartman@gmail.com\\", "kismokusapartman@gmail.com"], ["revfulopitabor@gmail.comlinks", "revfulopitabor@gmail.com"], ["%20info@adamvendeghaz.hu%20", "info@adamvendeghaz.hu"], ["in%66%6f@nyerges%68%6ftel%2ehu", "info@nyergeshotel.hu"]] as const) if (cleanEmailAddress(a) !== b) fails.push(`a cím nem tisztul: ${a} → ${cleanEmailAddress(a)}`);
  if (validEmailSyntax("czanekne@freemail.hu%20n") || !validEmailSyntax("czanekne@freemail.hu") || validEmailSyntax("a..b@x.hu") || validEmailSyntax("a@b@x.hu") || validEmailSyntax("a b@x.hu")) fails.push("a szigorú e-mail-formátum hibás");
  const cz = { name: "Czanek Apartman", email: "czanekne@freemail.hu%20n", city: "Komárom", country: "HU", website: "https://www.komaromiapartman.fw.hu/" } as EvidenceLead;
  if (await findContactEvidence(cz, pages({ [cz.website!]: "Czanek Apartman Komárom czanekne@freemail.hu%20n" }), null, now)) fails.push("a hibás formátumú cím igazolt");
  if (!contradictionHold(cz.email, cz, { email: cz.email, kind: "own_site" })) fails.push("a kapu átengedi a hibás formátumú címet");
  // 2) a misspelt provider: gmail.hu, gmial.com, gmail.co, hotmial.com, freemail.com — never gmail.com, citromail.hu, hotmail.de.
  for (const e of ["a@gmail.hu", "a@gmial.com", "a@gmail.co", "a@hotmial.com", "a@freemail.com", "a@gmaill.com"]) if (!lookalikeProviderDomain(e)) fails.push(`elgépelt szolgáltató nem felismert: ${e}`);
  for (const e of ["a@gmail.com", "a@citromail.hu", "a@hotmail.de", "a@freemail.hu", "a@gmx.net", "a@t-online.hu", "a@outlook.hu", "a@mail.com", "a@email.com", "a@mail.ohb.hu", "a@freemail.sulinet.hu"]) if (lookalikeProviderDomain(e)) fails.push(`valódi szolgáltató elgépeltnek látva: ${e}`);
  const sw = { name: "Sweet Home Apartman", email: "shomeapartman@gmail.hu", city: "Szilvásvárad", country: "HU", website: "https://shomeapartman.hu/" } as EvidenceLead;
  if (await findContactEvidence(sw, pages({ [sw.website!]: "Sweet Home Apartman Szilvásvárad shomeapartman@gmail.hu" }), null, now)) fails.push("az elgépelt szolgáltató-domain címe a saját oldalon igazolt");
  if (!contradictionHold(sw.email, sw, { email: sw.email, kind: "own_site" })) fails.push("a kapu átengedi az elgépelt szolgáltató-domain címét");
  // 5) a collective lodging domain: hostels.hu, szallas.hu; a lodging's own (kalinahostel.hu, apartmanok-balaton.hu) not.
  if (!collectiveLodgingDomain("info@hostels.hu") || !collectiveLodgingDomain("info@szallas.hu")) fails.push("a gyűjtő-domain nem felismert");
  if (collectiveLodgingDomain("info@kalinahostel.hu") || collectiveLodgingDomain("info@apartmanok-balaton.hu") || collectiveLodgingDomain("info@tanya360.hu") || collectiveLodgingDomain("x@gmail.com")) fails.push("saját domain gyűjtőnek látva");
  // 3) a trade on a portal: improbau.projekt@ (projekt, bau) — the lodging's own source only.
  const rv = { name: "Retron Villa", email: "improbau.projekt@gmail.com", city: "Miskolc", address: "Balogh Ádám u. 18", country: "HU", website: null } as EvidenceLead;
  if (tradeMailboxWord(rv.email, rv) !== "projekt") fails.push("a „projekt” szakmaszó nem felismert");
  if (!contradictionHold(rv.email, rv, { email: rv.email, kind: "portal", contraRule: CONTRA_RULE, addrRule: ADDRESS_RULE })) fails.push("a portál-lapos szakmaszavas cím átmegy");
  const rvu = "https://munkasszallok.example/miskolc-12-szoba";
  if (await findContactEvidence({ ...rv, contactEvidence: { email: rv.email, kind: "portal", url: rvu, at: "2026-12-05T00:00:00Z" } } as EvidenceLead, pages({ [rvu]: "Retron Villa — munkásszálló, szobák, Miskolc, Balogh Ádám u. 18. Email: improbau.projekt@gmail.com" }), null, now)) fails.push("a portál igazolja a szakmaszavas címet");
  // 6) the address's own domain is another place's now: no portal page proves it, the runner is told.
  const bo = { name: "Borostyán Vendégház", email: "info@borostyan-panzio.hu", city: "Répáshuta", address: "Bánya-hegy", country: "HU", website: null } as EvidenceLead;
  const bp = "https://www.iranymagyarorszag.example/borostyan_panzio/";
  const away: string[] = [];
  const boRes = await findContactEvidence({ ...bo, contactEvidence: { email: bo.email, kind: "named_web", url: bp, at: "2026-12-05T00:00:00Z" } } as EvidenceLead, pages({
    "https://borostyan-panzio.hu/": "<h1>Borostyán Szálláshely Debrecen</h1> Szobatípusaink, árak, foglalás. Kapcsolat: info@borostyan-szallashely.hu",
    [bp]: "Répáshuta szállás — Borostyán Panzió, Cím: 3559 Répáshuta, Bánya-hegy 1, Email: info@borostyan-panzio.hu",
  }), null, now, { onDomainElsewhere: (u, t) => away.push(`${u} ${t}`) });
  if (boRes) fails.push(`a máshová költözött domain címét a portál igazolja: ${JSON.stringify(boRes)}`);
  if (!away.length || !/Debrecen/.test(away[0]!)) fails.push("a domain máshol-léte nem jelentődik a futtatónak");
  if (otherSettlementNamed("Borostyán Szálláshely Répáshuta", { city: "Répáshuta", country: "HU" })) fails.push("a lead települése más településnek számít");
  if (otherSettlementNamed(`Villa Pavlinka — Familienurlaub in Kroatien. ${"Text ".repeat(80)} Ihre Familie Klanac & das gesamte Team`, { city: "Posedarje", country: "HR" })) fails.push("egy családnév (Klanac) a lap végén településnek számít");
  if (otherSettlementNamed(`Borostyán Vendégház — szobák. ${"szöveg ".repeat(80)} Cím: 4032 Debrecen, Fő u. 1.`, { city: "Répáshuta", country: "HU" }) !== "Debrecen") fails.push("az irányítószám utáni település nem számít");
  // 1) Central Studio: the gate holds the stored rule-1 evidence (ADDRESS_RULE).
  const cs = { name: "Central Studio Apartment", city: "Székesfehérvár", country: "HU", email: "recepcio@centralvendeghaz.hu", triedEmail: null };
  if (!contactSendHold({ ...cs, evidence: { email: cs.email, kind: "own_domain" } })) fails.push("a kiküldési kapu átengedi a Central Studio régi bizonyítékát");
  // The send gate: never looked at = not mailed; a proven, current one goes; a portal page judged by an older rule waits.
  const ok = { name: "Nótafa Vendégház", city: "Eger", country: "HU", email: "notafa@gmail.com", triedEmail: null };
  if (!contactSendHold({ ...ok, evidence: null })) fails.push("a kiküldési kapu átengedi a még nem nézett címet");
  if (contactSendHold({ ...ok, evidence: { email: ok.email, kind: "portal", contraRule: CONTRA_RULE, addrRule: ADDRESS_RULE } })) fails.push("a kiküldési kapu tartja az igazolt, mai szabályú címet");
  if (!contactSendHold({ ...ok, evidence: { email: ok.email, kind: "portal", addrRule: 1 } })) fails.push("a kiküldési kapu átengedi a régebbi címszabályú portál-bizonyítékot");
  if (contactHoldDecision({ status: "held", note: `${CONTACT_HOLD_PREFIX}x ⟨előtte⟩ tulaj jóváhagyta`, ...ok, evidence: { email: ok.email, kind: "portal", addrRule: 1 } })) fails.push("a régebbi szabályú bizonyíték kiengedi a tartott sort");
  // Wiring: the send and every way onto the queue go through the gate.
  const ad = src("src/outreach/autoDispatch.ts");
  if (!/const gate = await contactSendHoldOf\(/.test(ad)) fails.push("a kiküldés nem hívja élőben a kontakt-kaput");
  const fillers = (ad.match(/gatedQueueSet\(r\.lead_id|gatedQueueSet\(leadId/g) ?? []).length;
  if (fillers < 4) fails.push(`a sorba töltő utak nem mind a kapun át mennek (${fillers})`);
  if (!/gatedQueueSet\(leadId, `\$\{APPROVED_NOTE\}/.test(src("src/console/approvalQueue.ts"))) fails.push("a tulaj Mehet-je nem a kapun át teszi sorba a leadet");
  if (/status: "queued"[^\n]*SHARED_PHONE_REQUEUE_NOTE|status: "queued", attempts: 0, note: OWNER_YES_REQUEUE_NOTE/.test(ad)) fails.push("kapu nélküli sorba töltés maradt");
  const rn = src("scripts/contact-evidence-run.mts");
  if (!/or \$\{staleStamp\('w'\)\}/.test(rn) || !/if \(stampStale\(r\.raw\)\) return true;/.test(rn) || !/addr: ADDRESS_RULE,/.test(rn)) fails.push("a régebbi szabállyal, bizonyíték nélkül nézett lead nem jön vissza (staleStamp)");
  if (!/or \$\{staleSource\('w'\)\}/.test(rn) || !/sources: sourceUrlsOf\(r\.raw, email\)/.test(rn)) fails.push("az új kurátor-forrás a visszaküldött leadet nem hozza vissza (staleSource)");
  if (!/if \(addrOnly\) restamp\.push\(r\.id\);/.test(rn)) fails.push("a régi ellentmondó-szabályú portál-bizonyíték nem bélyegződik át a címszabállyal");
  if (!/mailboxDefect\(lead\.email\)/.test(rn) || !/onDomainElsewhere/.test(rn) || !/cleanEmailAddress\(r\.email\)/.test(rn)) fails.push("a futtató nem ad vissza hibás / máshol lévő címet, vagy nem normalizál");
  void mailboxDefect;
}

if (fails.length) {
  console.error(`[contact-evidence-check] PIROS (${fails.length}):\n  · ${fails.join("\n  · ")}`);
  process.exit(1);
}
console.log("[contact-evidence-check] zöld: tárolt, honlap, portál, web, címhez kötés, bekötés");
