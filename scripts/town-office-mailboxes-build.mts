// BUILD the "mailboxes a settlement's own website publishes" data file of a country
// (src/countryLexicon/townOfficeMailboxes/<iso2>.json), read by publicBodyMailbox.ts: an address the
// town hall's own website lists on its home or contact page is the town's, not a lodging's — even on
// gmail / t-online (coordinator 2026-12-02, after igarphiv@gmail.com — listed on igar.hu beside
// hivatal@igar.hu — and nemesbuk8371@gmail.com — the only address of nemesbuk.hu — stood on lodging
// leads' plans; a curator had typed them in, so no sighting of ours recorded where they came from).
//
// Source: Wikidata "official website" (P856) of every settlement of the country —
//   HU: items with a KSH settlement code (P939); HR: municipalities, towns and the City of Zagreb;
//   GR: the municipalities of Greece (Q1349648); PT: the municipalities of Portugal (Q13217644).
// Pages read per site: the home page and at most MAX_LINKS same-site links whose address or text is
// a contact / office word (CONTACT_WORDS) — never the tourism or lodging pages, where a town lists
// the village's guesthouses with their owners' addresses.
//
// Usage: npx tsx scripts/town-office-mailboxes-build.mts HU|HR|GR|PT [--concurrency 24]
// Network only (Wikidata + the town sites, GET); writes the one data file. Re-run to refresh.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (X11; Linux x86_64) citoviso-town-office-mailboxes/1.0";
const MAX_LINKS = 4;
const TIMEOUT_MS = 12_000;
const CONTACT_WORDS =
  /kapcsolat|elerhetoseg|elérhetőség|impresszum|hivatal|onkormanyzat|önkormányzat|polgarmester|polgármester|kontakt|contact|uprava|opcin|općin|ured|gradonacel|načelnik|nacelnik|επικοινων|epikoinon|δημαρχ|dimarx|dimarch|γραμματεία|grammateia|πρωτόκολλο|protokollo|contactos|câmara|camara|municipio|município|presidente|atendimento/i;

const QUERIES: Record<string, string> = {
  HU: `SELECT ?item ?label ?site WHERE { ?item wdt:P939 ?ksh; wdt:P856 ?site.
       ?item rdfs:label ?label FILTER(lang(?label)="hu") }`,
  HR: `SELECT ?item ?label ?site WHERE { VALUES ?t { wd:Q15105893 wd:Q15832 wd:Q57058 }
       ?item wdt:P31 ?t; wdt:P17 wd:Q224; wdt:P856 ?site.
       ?item rdfs:label ?label FILTER(lang(?label)="hr") }`,
  // GR (2026-12-13): the municipalities of Greece (Kallikratis / Kleisthenis) that publish a site.
  GR: `SELECT ?item ?label ?site WHERE { VALUES ?t { wd:Q1349648 }
       ?item wdt:P31 ?t; wdt:P17 wd:Q41; wdt:P856 ?site.
       ?item rdfs:label ?label FILTER(lang(?label)="el") }`,
  // PT (2026-12-16): the municipalities of Portugal (município de Portugal, Q13217644) that publish a site.
  PT: `SELECT ?item ?label ?site WHERE { VALUES ?t { wd:Q13217644 }
       ?item wdt:P31 ?t; wdt:P17 wd:Q45; wdt:P856 ?site.
       ?item rdfs:label ?label FILTER(lang(?label)="pt") }`,
};

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9-]{1,63})*\.[a-z]{2,24}/gi;
const ASSET_RE = /\.(png|jpe?g|gif|webp|svg|css|js)$/i;

async function get(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, {
      headers: { "user-agent": UA, accept: "text/html,*/*" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) return null;
    const ct = r.headers.get("content-type") ?? "";
    if (ct && !/html|text/i.test(ct)) return null;
    return (await r.text()).slice(0, 2_000_000);
  } catch {
    return null;
  }
}

/** Addresses on a page, de-obfuscated (&#64;, (kukac), [at]) — mailto links and text alike. */
function emailsOf(html: string): string[] {
  const text = html
    .replace(/&#0*64;|&#x0*40;|&commat;/gi, "@")
    .replace(/&#0*46;|&#x0*2e;/gi, ".")
    .replace(/\s*[([{]\s*(kukac|at|et)\s*[)\]}]\s*/gi, "@")
    .replace(/%40/g, "@");
  const out = new Set<string>();
  for (const m of text.matchAll(EMAIL_RE)) {
    const e = m[0].toLowerCase().replace(/^[._%+-]+/, "");
    if (!ASSET_RE.test(e)) out.add(e);
  }
  return [...out];
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function contactLinks(html: string, base: URL): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1]!;
    const text = m[2]!.replace(/<[^>]+>/g, " ");
    if (!CONTACT_WORDS.test(safeDecode(href)) && !CONTACT_WORDS.test(text)) continue;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
    u.hash = "";
    if (!out.includes(u.href) && u.href !== base.href) out.push(u.href);
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}

async function crawl(site: string): Promise<string[]> {
  let base: URL;
  try {
    base = new URL(site);
  } catch {
    return [];
  }
  const home = await get(base.href);
  if (!home) return [];
  const found = new Set(emailsOf(home));
  for (const link of contactLinks(home, base)) {
    const page = await get(link);
    if (page) for (const e of emailsOf(page)) found.add(e);
  }
  return [...found];
}

async function main(): Promise<void> {
  const cc = (process.argv[2] ?? "").toUpperCase();
  const q = QUERIES[cc];
  if (!q) throw new Error(`usage: town-office-mailboxes-build.mts ${Object.keys(QUERIES).join("|")}`);
  const ci = process.argv.indexOf("--concurrency");
  const concurrency = ci > 0 ? Number(process.argv[ci + 1]) || 24 : 24;
  const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { accept: "application/sparql-results+json", "user-agent": UA } });
  if (!res.ok) throw new Error(`Wikidata ${res.status}`);
  const json = (await res.json()) as { results: { bindings: { label: { value: string }; site: { value: string } }[] } };
  const sites = json.results.bindings.map((b) => ({ town: b.label.value, site: b.site.value }));
  console.log(`${cc}: ${sites.length} settlement website(s)`);

  const mailboxes: Record<string, string> = {};
  let i = 0;
  let done = 0;
  let withMail = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (i < sites.length) {
        const s = sites[i++]!;
        const emails = await crawl(s.site);
        if (emails.length) withMail++;
        for (const e of emails) mailboxes[e] ??= s.town;
        if (++done % 200 === 0) console.log(`  ${done}/${sites.length} · ${withMail} with an address`);
      }
    }),
  );
  const sorted = Object.fromEntries(Object.entries(mailboxes).sort(([a], [b]) => a.localeCompare(b)));
  const file = join(ROOT, "src", "countryLexicon", "townOfficeMailboxes", `${cc.toLowerCase()}.json`);
  mkdirSync(dirname(file), { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(
    file,
    JSON.stringify({
      iso2: cc,
      source: `the settlements' official websites (Wikidata P856), home + contact pages; built by scripts/town-office-mailboxes-build.mts ${today}`,
      mailboxes: sorted,
    }) + "\n",
  );
  console.log(`${cc}: ${withMail}/${sites.length} sites with an address, ${Object.keys(sorted).length} address(es) → ${file}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
