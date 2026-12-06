// The generated half of the production-line doctrine (ops/lanc/DOKTRINA.md): the station,
// run and source tables are rendered from src/pipeline/registry.ts between two markers, so the prose
// and the registry can never disagree. Build: npx tsx scripts/futoszalag-doc.mts build
// (the land-blocking scripts/futoszalag-doctrine-check.mts fails when the block is stale).

import { RUNS, SOURCES, STATIONS, NOT_PIPELINE_TIMERS } from "./registry.js";

export const DOC_PATH = "ops/lanc/DOKTRINA.md";
export const BEGIN = "<!-- futoszalag:generalt:eleje — kézzel ne szerkeszd: npx tsx scripts/futoszalag-doc.mts build -->";
export const END = "<!-- futoszalag:generalt:vege -->";

const cell = (v: string): string => v.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function renderTables(): string {
  const L: string[] = [];
  L.push("### Állomások", "", "| # | állomás | bemenet | kimenet | gazda | mérőszám | visszaküldés |", "|---|---|---|---|---|---|---|");
  for (const s of STATIONS)
    L.push(`| ${s.no} | ${cell(s.name)} | ${cell(s.input)} | ${cell(s.output)} | ${s.owners.join(", ")} | ${cell(s.metric)} | ${cell(s.sendBack.join("; "))} |`);
  L.push("", "### Futások (hol, mikor, mi, milyen őrrel)", "");
  const whereLabel = { "dev-cron": "dev gép · cron (ops/lanc/crontab.txt)", "dev-service": "dev gép · systemd --user szolgáltatás (ops/lanc/…/<id>.service)", "prod-timer": "éles · systemd-időzítő (deploy/systemd/)", "prod-service": "éles · systemd-szolgáltatás", manual: "kézi session-futás (cron nélkül)" } as const;
  for (const where of ["dev-cron", "dev-service", "prod-timer", "prod-service", "manual"] as const) {
    const rows = RUNS.filter((r) => r.where === where);
    if (!rows.length) continue;
    L.push(`#### ${whereLabel[where]}`, "", "| id | áll. | ütem | belépő → lánc | ír | őrök · szálak | STOP | gazda | repóban | állapot |", "|---|---|---|---|---|---|---|---|---|---|");
    for (const r of rows)
      L.push(`| ${r.id} | ${r.station} | \`${r.schedule}\` | ${cell(`${r.entry} — ${r.chain}`)} | ${cell(r.writes)} | ${cell(`${r.guards} · ${r.threads}`)} | ${cell(r.stop ?? "—")} | ${r.owner} | ${r.inRepo ? "igen" : "**NEM**"} | ${r.status}${r.note ? ` — ${cell(r.note)}` : ""} |`);
    L.push("");
  }
  L.push("### Források országonként és területenként", "", "| forrás | áll. | mérés | piros, ha régebbi | ország → területek · éles? | futtatja |", "|---|---|---|---|---|---|");
  for (const s of SOURCES) {
    const m = s.measure;
    const how = m.kind === "scraper" ? `scrape-futás (${m.key})${m.scoutLinkHost ? ` + a lánc scout-helyei (${m.scoutLinkHost})` : ""}` : m.kind === "forras" ? `forrás-napló (${m.key})` : m.kind === "gallery" ? "galéria-bélyeg" : `egység (${m.unit})`;
    const cc = Object.entries(s.countries)
      .map(([c, v]) => `${c}: ${v.areas === "lexicon" ? "minden megye (szótár)" : v.areas === "country" ? "egész ország" : v.areas.join(", ")} · ${v.live ? "éles" : "**NEM ÉLES**"}${v.note ? ` (${v.note})` : ""}`)
      .join("<br>");
    L.push(`| ${cell(s.label)} | ${s.station} | ${how} | ${s.maxAgeH} h | ${cell(cc)} | ${s.runBy.join(", ") || "—"} |`);
  }
  L.push("", `A lánchoz NEM tartozó éles időzítők: ${NOT_PIPELINE_TIMERS.join(", ")}.`);
  return L.join("\n");
}

/** The document with its generated block replaced (throws when the markers are missing). */
export function withTables(md: string): string {
  const a = md.indexOf(BEGIN);
  const b = md.indexOf(END);
  if (a < 0 || b < a) throw new Error(`${DOC_PATH}: a generált blokk jelölői hiányoznak (${BEGIN} … ${END})`);
  return `${md.slice(0, a + BEGIN.length)}\n\n${renderTables()}\n\n${md.slice(b)}`;
}
