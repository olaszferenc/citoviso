// Weekend send trial — the comparison (owner 2026-12-05, ADR-XXXX): the cold first letters split by the
// day they went out (weekend / weekday, in the lead's country zone), each measured over a 7-day window
// after its send: mail open, link open (a human mock_view from the e-mail), reply, trial. Only letters
// whose 7 days have passed count in the rates; the younger ones are listed as „még érik”.
//
//   npx tsx scripts/weekend-trial-report.mts [--since YYYY-MM-DD] [--json]
// READ ONLY (no writes). On prod: esbuild + ssh citoprod … node --import tsx --input-type=module - (cwd /opt/citoviso/app).
//
// No marker column: the split is computed from prospect.email_sent_at and the country row's zone, so the
// weekday letters sent before the trial are the comparison base as they stand.

import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { emailDeliveredSql } from "../src/outreach/delivered.js";
import { LEAD_COUNTRY_SQL } from "../src/db/leadCountrySql.js";
import { countryConfigSync, refreshCountries } from "../src/country.js";
import { sendDayKind, foldWeekendTrial, type WeekendTrialRow } from "../src/outreach/weekendTrial.js";

const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const since = arg("--since") ?? "2026-11-07";
const now = new Date();
await refreshCountries();

const r = await sql<{ country: string; sent_at: Date; mail7: boolean; link7: boolean; reply7: boolean; trial7: boolean }>`
  select ${LEAD_COUNTRY_SQL} as country, p.email_sent_at as sent_at,
    exists (select 1 from email_open o where o.prospect_id = p.id and o.kind = 'open' and not o.own
              and o.at between p.email_sent_at and p.email_sent_at + interval '7 days') as mail7,
    exists (select 1 from mock_view v where v.prospect_id = p.id and coalesce(v.device, '') <> 'bot' and v.open_via = 'email'
              and v.started_at between p.email_sent_at and p.email_sent_at + interval '7 days') as link7,
    exists (select 1 from outreach_reply x where x.prospect_id = p.id and x.context = 'outreach'
              and x.received_at between p.email_sent_at and p.email_sent_at + interval '7 days') as reply7,
    exists (select 1 from free_trial t where t.prospect_id = p.id and (t.tenant_id is not null or t.purged_at is not null)
              and t.started_at between p.email_sent_at and p.email_sent_at + interval '7 days') as trial7
  from prospect p join lead l on l.id = p.lead_id
  where p.email_sent_at >= ${since}::date and ${emailDeliveredSql("p")}
`.execute(db);

const rows: WeekendTrialRow[] = r.rows.map((x) => {
  const tz = countryConfigSync(x.country)?.timeZone ?? "Europe/Budapest";
  const sentAt = new Date(x.sent_at);
  return {
    country: x.country,
    kind: sendDayKind(sentAt, tz),
    mature: now.getTime() - sentAt.getTime() >= 7 * 86_400_000,
    mail: x.mail7, link: x.link7, reply: x.reply7, trial: x.trial7,
  };
});
const out = foldWeekendTrial(rows);
if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ since, at: now.toISOString(), ...out }));
} else {
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "–");
  console.log(`hétvégi próba — első hideg levél, 7 napos ablak, ${since} óta (${now.toISOString().slice(0, 16)} UTC)`);
  for (const [cc, g] of Object.entries(out.byCountry)) {
    for (const k of ["hétvége", "hétköznap"] as const) {
      const s = g[k];
      console.log(`${cc} ${k}: kiment ${s.sent} · érett ${s.mature} · nyitás ${pct(s.mail, s.mature)} · link ${pct(s.link, s.mature)} · válasz ${pct(s.reply, s.mature)} · próba ${pct(s.trial, s.mature)} · még érik ${s.sent - s.mature}`);
    }
  }
}
await db.destroy();
