// ADR-0593 — the trial login in the cold letter (owner 2026-12-08): username + TEMPORARY password in the
// letter; the first login shows ONE screen (subdomain with the Google suggestion, own password, tick) and
// only then does the trial start — 2 months (country.trial_days), on the chosen address.
//
// Drives the REAL console + public servers in-process on a scratch DB:
//   ① the temporary password is derived (word-word-NNNN), stable, different per prospect;
//   ② the cold letter (owner's letter) prints the owner's sentence + username + password + login, in the
//      plain text AND the HTML; the draft's trial length is the country's (60);
//   ③ the plan page's manifest sends every trial entry to the login (trial.loginUrl, username pre-filled);
//   ④ a wrong password → 401, nothing written; the temporary one → the first-login ticket, still nothing;
//   ⑤ the first-login screen: the suggested name-town subdomain, the Google note, the tick, „Indítsa el”;
//   ⑥ refusals (short / mismatched password, no tick, a taken subdomain) → 400, no trial;
//   ⑦ the valid submit → the trial runs 60 days, the site is live on the chosen subdomain, the owner's own
//      password is set, the responsibility sentence is stamped, the owner is logged in (→ /admin?elso=1);
//   ⑧ the temporary password is dead afterwards; the e-mail + own password and the subdomain + own password log in;
//   ⑨ a forged ticket → /login;
//   ⑩ „Elfelejtett jelszó?” for a lead with no account → the trial login mailed again, only to the letter's address;
//      ⑩b the address that itself asked for a place gets THAT place's login, not a cold-only wrong match (owner 12-08);
//   ⑪ the country's trial length is the one the offer names (trial_days 45 → 45).
//
// Run: npx tsx scripts/trial-login-check.mts      (not a pre-commit gate)

import pg from "pg";
import http from "node:http";
import { once } from "node:events";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SCRATCH_BASE = "citoviso_trial_login";
const SCRATCH = scratchDbName(SCRATCH_BASE);
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };

let failures = 0;
const check = (label: string, pass: boolean, detail = ""): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "PASS" : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.INVOICE_PROVIDER = "mock";
process.env.PAYMENT_GATEWAY = "mock";
process.env.PUBLIC_BASE_URL = "https://citoviso.test";
process.env.PUBLIC_SITE_URL = "https://citoviso.test";
delete process.env.ELEK_RUN;

async function admin(q: string): Promise<void> {
  const c = new pg.Client({ ...PG, database: "postgres" });
  await c.connect();
  await c.query(q);
  await c.end();
}
await sweepStaleScratchDbs(PG, SCRATCH_BASE);
registerScratchDrop(PG, SCRATCH);
await admin(`DROP DATABASE IF EXISTS ${SCRATCH}`);
await admin(`CREATE DATABASE ${SCRATCH}`);
execFileSync("npx", ["tsx", "src/db/migrate.ts"], { env: { ...process.env, PGDATABASE: SCRATCH, DATABASE_URL: "" }, stdio: "pipe" });
process.env.PGDATABASE = SCRATCH;
process.env.DATABASE_URL = "";
process.env.CIT_SHOT = "1";
process.env.CONSOLE_PORT = "0";
process.env.PUBLIC_PORT = "0";

const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { config } = await import("../src/config.js");
{
  const where = await sql<{ db: string }>`select current_database() as db`.execute(db);
  if (where.rows[0]?.db !== SCRATCH || config.emailProvider !== "mock" || config.smsProvider !== "mock") {
    console.error(`⛔ trial-login-check: nem izolált (DB=${where.rows[0]?.db}, e-mail=${config.emailProvider}, SMS=${config.smsProvider}) — leáll`);
    process.exit(2);
  }
}
const { overrideFreeTrialConfigInProcess, trialDaysOnOffer } = await import("../src/trial/config.js");
const { refreshCountries } = await import("../src/country.js");
const { trialTempPassword, mintFirstLoginTicket } = await import("../src/trial/trialLogin.js");
const { TRIAL_CLICKWRAP_V1 } = await import("../src/legal.js");
type SiteData = import("../src/engine/recipe.js").SiteData;
type Recipe = import("../src/engine/recipe.js").Recipe;

const stamp = Date.now().toString(36);
// TL_SHOTS=<dir>: also screenshot the plan page, the first-login screen and the letter (390 px + 1280 px).
const SHOTS = process.env.TL_SHOTS ?? "";
async function shoot(name: string, url: string | null, html?: string): Promise<void> {
  if (!SHOTS) return;
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: config.chromiumPath });
  try {
    for (const [w, tag] of [[390, "mobil"], [1280, "asztali"]] as const) {
      const pg2 = await browser.newPage({ viewport: { width: w, height: 900 } });
      if (url) await pg2.goto(url, { waitUntil: "networkidle" });
      else await pg2.setContent(html ?? "", { waitUntil: "networkidle" });
      await pg2.waitForTimeout(1200);
      await pg2.screenshot({ path: path.join(SHOTS, `${name}-${tag}.png`), fullPage: !url || name !== "terv" });
      await pg2.close();
    }
  } finally {
    await browser.close();
  }
}
const SITE = {
  name: `Tl${stamp} Panzió`,
  tagline: "Csend a domb alatt",
  intro: "Csendes utca végén álló panzió, saját udvarral.",
  highlights: ["Saját parkoló", "Kert"],
  photos: [{ url: "/uploads/tl-a.jpg", alt: "kert", provenance: "owner", kind: "hero" }],
  contact: { email: "info@example.com", phone: "+36 30 123 4567", address: "8360 Keszthely, Fő utca 1." },
  geo: { lat: 46.7655, lon: 17.2418 },
} as unknown as SiteData;
const RECIPE = { template: "parallax", skin: "", archetype: "", sections: [] } as unknown as Recipe;

const tenants: string[] = [];
const mockFiles: string[] = [];
const outboxBefore = new Set<string>(await readdir(path.resolve("outbox")).catch(() => [] as string[]));
let closeServers: (() => void) | null = null;

try {
  overrideFreeTrialConfigInProcess({ enabled: true, days: 14 });
  await db.insertInto("market").values({ country: "HU", legal_status: "approved" } as never)
    .onConflict((oc) => oc.column("country").doUpdateSet({ legal_status: "approved" } as never)).execute();
  // The owner's letter needs the country's personal sender (experimentCopy.ts personalSenderName).
  await db.updateTable("country").set({ sender_name: "Teszt Feladó" } as never).where("iso2", "=", "HU").execute();
  await refreshCountries();
  const def = await db.insertInto("scraper_definition")
    .values({ label: `_tl_${stamp}`, country: "HU", region: "_test", industry: "accommodation", sources: JSON.stringify(["osm"]) })
    .returning("id").executeTakeFirstOrThrow();
  const run = await db.insertInto("scrape_run").values({ scraper_definition_id: def.id, stats: JSON.stringify({}) }).returning("id").executeTakeFirstOrThrow();
  async function fixtureLead(tag: string): Promise<{ leadId: string; token: string; prospectId: string; label: string; email: string }> {
    const label = `tl${stamp}${tag}`;
    const email = `tl-${stamp}-${tag}@example.invalid`;
    const lead = await db.insertInto("lead")
      .values({ scrape_run_id: run.id, name: `Tl${stamp}${tag} Panzió`, address: "8360 Keszthely, Fő utca 1.", lat: 46.7655, lng: 17.2418, preview_label: label, raw: JSON.stringify({ phone: "+36 30 765 4321" }) } as never)
      .returning("id").executeTakeFirstOrThrow();
    const rel = `sites/_tl_${stamp}${tag}.html`;
    const art = await db.insertInto("mock_artifact")
      .values({ lead_id: lead.id, path: rel, status: "approved", inputs: JSON.stringify({ engine: "composition", recipe: RECIPE, siteData: SITE }) } as never)
      .returning("id").executeTakeFirstOrThrow();
    const abs = path.resolve(process.cwd(), rel);
    // TL_SHOTS: a real engine mock as the plan, so the plan page's line can be seen on a real hero.
    await writeFile(abs, SHOTS && tag === "a" ? await readFile(path.resolve("mock-krisztina-vendeghaz-parallax-323efdcd.html"), "utf8") : "<!doctype html><html><head><title>t</title></head><body><main>mock</main></body></html>");
    mockFiles.push(abs);
    const token = `tltrial${stamp}${tag}xxxxxxxxxx`.replace(/[^A-Za-z0-9_-]/g, "");
    const pr = await db.insertInto("prospect")
      .values({ lead_id: lead.id, mock_artifact_id: art.id, token, status: "sent", sent_at: new Date(), email_sent_at: new Date(), contact_email: email } as never)
      .returning("id").executeTakeFirstOrThrow();
    return { leadId: lead.id, token, prospectId: pr.id, label, email };
  }
  const a = await fixtureLead("a");
  const b = await fixtureLead("b");

  console.log("① az ideiglenes jelszó");
  const pwA = trialTempPassword(a.token);
  check("szó-szó-NNNN alak, stabil", /^[a-z]+-[a-z]+-\d{4}$/.test(pwA) && pwA === trialTempPassword(a.token), pwA);
  check("prospectenként más", pwA !== trialTempPassword(b.token));

  console.log("② a hideg levél");
  const { buildDraftForProspect } = await import("../src/outreach/draft.js");
  const { ownerLetter } = await import("../src/outreach/experimentCopy.js");
  const { buildOutreachEmail } = await import("../src/email/outreachEmail.js");
  const built = await buildDraftForProspect(a.prospectId);
  check("a levél próba-hossza az országé (60 nap)", built?.input.trialDays === 60, String(built?.input.trialDays));
  check("a levélben a belépő: felhasználónév = címke, jelszó = a származtatott", built?.input.trialLogin?.username === a.label && built?.input.trialLogin?.password === pwA);
  const o = built ? ownerLetter(built.input, built.draft, built.lang, "HU", "Keszthely", null, null) : null;
  const body = o?.draft.body ?? "";
  check("a sima szövegben a tulaj mondata + 3 sor",
    body.includes("Amennyiben az Ön szállása, ezzel a felhasználónévvel és jelszóval belépve 60 napig ingyenesen módosíthatja az adatait próbaként:") &&
      body.includes(`Felhasználónév: ${a.label}`) && body.includes(`Jelszó: ${pwA}`) && body.includes("Belépés: https://citoviso.com/login"),
    o ? "" : "ownerLetter null");
  const mail = o ? buildOutreachEmail(o.draft, a.email, { lang: built!.lang, bodyStyle: "boxed", owner: o.layout }) : null;
  check("a HTML-ben is ott a felhasználónév és a jelszó", !!mail?.html && mail.html.includes(a.label) && mail.html.includes(pwA));
  await shoot("level", null, mail?.html ?? "");

  const { server: consoleServer } = (await import("../src/console/server.js")) as { server: http.Server };
  if (!consoleServer.listening) await once(consoleServer, "listening");
  const { server: publicServer } = (await import("../src/server/public.js")) as { server: http.Server };
  if (!publicServer.listening) await once(publicServer, "listening");
  closeServers = () => {
    for (const s of [consoleServer, publicServer]) { s.closeAllConnections(); s.close(); }
  };
  const cport = (consoleServer.address() as { port: number }).port;
  const pport = (publicServer.address() as { port: number }).port;
  const cGet = (p: string) => fetch(`http://127.0.0.1:${cport}${p}`, { redirect: "manual" });
  const pGet = (p: string, cookie?: string) => fetch(`http://127.0.0.1:${pport}${p}`, { redirect: "manual", headers: cookie ? { cookie } : {} });
  const pPost = (p: string, f: Record<string, string>) =>
    fetch(`http://127.0.0.1:${pport}${p}`, {
      method: "POST", redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(f).toString(),
    });
  const trialRow = (leadId: string) => db.selectFrom("free_trial").selectAll().where("lead_id", "=", leadId).executeTakeFirst();

  console.log("③ a terv lapja a belépésre visz");
  const page = await (await cGet(`/p/${a.token}`)).text();
  check("manifest trial.loginUrl = …/login?u=<címke>", page.includes(`"loginUrl":"https://citoviso.com/login?u=${a.label}"`));
  if (SHOTS) {
    // Scrolled so the line under the hero is in view.
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ executablePath: config.chromiumPath });
    for (const [w, tag] of [[390, "mobil"], [1280, "asztali"]] as const) {
      const pg2 = await browser.newPage({ viewport: { width: w, height: 900 } });
      await pg2.goto(`http://127.0.0.1:${cport}/p/${a.token}`, { waitUntil: "networkidle" });
      await pg2.waitForTimeout(1500);
      await pg2.evaluate(() => document.querySelector(".cit-cfg-editstrip")?.scrollIntoView({ block: "center" }));
      await pg2.waitForTimeout(600);
      await pg2.screenshot({ path: path.join(SHOTS, `terv-${tag}.png`) });
      await pg2.close();
    }
    await browser.close();
  }

  console.log("④ belépés az ideiglenes jelszóval");
  const wrong = await pPost("/login", { username: a.label, password: "rossz-jelszo-1234" });
  check("rossz jelszó → 401, nincs próba", wrong.status === 401 && !(await trialRow(a.leadId)), String(wrong.status));
  const ok = await pPost("/login", { username: a.label.toUpperCase(), password: pwA });
  const ticketPath = ok.headers.get("location") ?? "";
  check("az ideiglenes jelszó → 303 /login/elso/<jegy>", [302, 303].includes(ok.status) && /^\/login\/elso\/[A-Za-z0-9_.-]{20,}$/.test(ticketPath), `${ok.status} ${ticketPath}`);
  check("…és még semmi nem jött létre", !(await trialRow(a.leadId)));

  console.log("⑤ az első belépés képernyője");
  const fl = await pGet(ticketPath);
  const flHtml = await fl.text();
  check("200, a javasolt cím = név-település", fl.status === 200 && flHtml.includes(`value="tl${stamp}a-panzio-keszthely"`), String(fl.status));
  check("…a Google-javaslat, a pipa (felelősség + ÁSZF), „Indítsa el”",
    flHtml.includes("a Google a „szállásnév + település” keresésre") && flHtml.includes("a szállás az enyém") && flHtml.includes("Általános Szerződési Feltételeit") && flHtml.includes("Indítsa el"));
  check("…a próba hossza 60 nap a szövegben", flHtml.includes("60 napig ingyen"));
  await shoot("elso-belepes", `http://127.0.0.1:${pport}${ticketPath}`);

  console.log("⑥ elutasítások");
  const good = { sub: `tl${stamp}-sajat`, name: "Teszt Elek", phone: "+36 30 765 4321", password: "kilatas-a-tora-2026", password2: "kilatas-a-tora-2026", terms: "1" };
  const short = await pPost(ticketPath, { ...good, password: "rovid", password2: "rovid" });
  check("rövid jelszó → 400, nincs próba", short.status === 400 && !(await trialRow(a.leadId)), String(short.status));
  const mism = await pPost(ticketPath, { ...good, password2: "masik-jelszo-2026" });
  check("eltérő jelszó → 400", mism.status === 400 && !(await trialRow(a.leadId)), String(mism.status));
  const noTick = await pPost(ticketPath, { ...good, terms: "" });
  check("pipa nélkül → 400", noTick.status === 400 && !(await trialRow(a.leadId)), String(noTick.status));
  const taken = await pPost(ticketPath, { ...good, sub: b.label });
  check("más lead címe → 400 „foglalt”", taken.status === 400 && (await taken.text()).includes("foglalt") && !(await trialRow(a.leadId)), String(taken.status));

  console.log("⑦ indítás");
  const go = await pPost(ticketPath, good);
  const cookie = (go.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  check("→ 303 /admin?elso=1 + cit_session", [302, 303].includes(go.status) && go.headers.get("location") === "/admin?elso=1" && cookie.startsWith("cit_session="), `${go.status} ${go.headers.get("location")}`);
  const tr = await trialRow(a.leadId);
  if (tr?.tenant_id) tenants.push(tr.tenant_id);
  const days = tr ? Math.round((new Date(tr.trial_until as unknown as string).getTime() - new Date(tr.started_at as unknown as string).getTime()) / 86_400_000) : 0;
  check("free_trial active, 60 napos", tr?.status === "active" && days === 60, `${tr?.status} ${days}`);
  check("a pecsét: ÁSZF-mondat + felelősség", !!tr && tr.terms_text.startsWith(TRIAL_CLICKWRAP_V1) && tr.terms_text.includes("a szállás az enyém"));
  const site = tr?.tenant_id ? await db.selectFrom("site").select(["slug", "status"]).where("tenant_id", "=", tr.tenant_id).executeTakeFirst() : undefined;
  check("az oldal élő, a választott címen", site?.status === "live" && site.slug === good.sub, `${site?.status} ${site?.slug}`);
  const user = tr?.tenant_id ? await db.selectFrom("tenant_user").select(["username", "password_set_at", "contact_email"]).where("tenant_id", "=", tr.tenant_id).executeTakeFirst() : undefined;
  check("a tulaj saját jelszava beállítva, felhasználónév = a cím", !!user?.password_set_at && user.username === good.sub && user.contact_email === a.email, `${user?.username}`);
  const adm = await pGet("/admin", cookie);
  check("az admin a sütivel megnyílik", adm.status === 200, String(adm.status));

  console.log("⑧ utána");
  const dead = await pPost("/login", { username: a.label, password: pwA });
  check("az ideiglenes jelszó halott → 401", dead.status === 401, String(dead.status));
  const byMail = await pPost("/login", { username: a.email, password: good.password });
  check("e-mail + saját jelszó → belép", [302, 303].includes(byMail.status) && byMail.headers.get("location") === "/admin?elso=1", String(byMail.status));
  const bySub = await pPost("/login", { username: good.sub, password: good.password });
  check("cím + saját jelszó → belép", [302, 303].includes(bySub.status), String(bySub.status));
  const replay = await pGet(ticketPath);
  check("a régi jegy már nem nyit képernyőt (→ /login)", [302, 303].includes(replay.status) && replay.headers.get("location") === "/login", String(replay.status));

  console.log("⑨ hamis jegy");
  const forged = mintFirstLoginTicket(b.prospectId).replace(/.$/, (c) => (c === "A" ? "B" : "A"));
  const fg = await pGet(`/login/elso/${forged}`);
  check("hamis aláírás → /login", [302, 303].includes(fg.status) && fg.headers.get("location") === "/login", String(fg.status));

  console.log("⑩ Elfelejtett jelszó — fiók nélküli lead");
  const help = await pPost("/login/help", { identifier: b.label });
  await new Promise((r) => setTimeout(r, 300));
  const newFiles = (await readdir(path.resolve("outbox"))).filter((f) => !outboxBefore.has(f) && f.includes(`tl-${stamp}-b`));
  const letter = newFiles[0] ? await readFile(path.resolve("outbox", newFiles[0]), "utf8") : "";
  check("a belépő újra kiment a levél címére, benne a jelszó", help.status === 200 && newFiles.length === 1 && letter.includes(trialTempPassword(b.token)), `${help.status} ${newFiles.length}`);

  console.log("⑩b a cím a SAJÁT szállását kapja (tulaj 12-08, Leander: a sárvári „-4” helyett a keszthelyi vendégház)");
  // The address got a cold letter for lead b; it itself asked for another place (a mock request from that address,
  // preview sent) → the resend names THAT place, never the cold-only one.
  const c = await fixtureLead("c");
  await db.updateTable("prospect").set({ contact_email: b.email, email_sent_at: null, sent_at: null } as never).where("id", "=", c.prospectId).execute();
  await db.insertInto("mock_request")
    .values({ token: `tlmr${stamp}`, business_name: "Tl kért szállás", town: "Keszthely", contact: b.email, status: "sent", lead_id: c.leadId, sent_at: new Date() } as never)
    .execute();
  const { trialLoginRows } = await import("../src/trial/trialLogin.js");
  const ranked = await trialLoginRows(b.email.toLowerCase());
  check("a kért szállás az egyetlen jelölt", ranked.length === 1 && ranked[0]!.label === c.label, ranked.map((r) => `${r.label}/r${r.rank}`).join(", "));
  const before2 = new Set(await readdir(path.resolve("outbox")));
  const help2 = await pPost("/login/help", { identifier: b.email });
  await new Promise((r) => setTimeout(r, 300));
  const files2 = (await readdir(path.resolve("outbox"))).filter((f) => !before2.has(f) && f.includes(`tl-${stamp}-b`));
  const letter2 = files2[0] ? await readFile(path.resolve("outbox", files2[0]), "utf8") : "";
  check("a levélben a kért szállás neve és jelszava, nem a hideg levélé", help2.status === 200 && files2.length === 1 && letter2.includes(c.label) && !letter2.includes(b.label) && letter2.includes(trialTempPassword(c.token)), `${help2.status} ${files2.length}`);
  check("hideg levél nélküli, nem kért szállás nem jelölt (a régi szabály)", (await trialLoginRows(`tl-${stamp}-nincs@example.invalid`)).length === 0);

  console.log("⑪ ország-sor");
  await db.updateTable("country").set({ trial_days: 45 } as never).where("iso2", "=", "HU").execute();
  await refreshCountries();
  check("trial_days 45 → az ajánlat 45 nap", (await trialDaysOnOffer(b.leadId, true)) === 45);
} catch (e) {
  failures++;
  console.error("HIBA:", e);
} finally {
  closeServers?.();
  for (const t of tenants) await rm(path.resolve(process.cwd(), "sites", t), { recursive: true, force: true }).catch(() => undefined);
  for (const f of mockFiles) await rm(f, { force: true }).catch(() => undefined);
  for (const f of await readdir(path.resolve("outbox")).catch(() => [] as string[])) {
    if (!outboxBefore.has(f) && f.includes(`tl-${stamp}`)) await rm(path.resolve("outbox", f), { force: true }).catch(() => undefined);
  }
  await db.destroy().catch(() => undefined);
}
console.log(failures ? `\n❌ trial-login-check: ${failures} hiba` : "\n✅ trial-login-check: minden zöld");
process.exit(failures ? 1 : 0);
