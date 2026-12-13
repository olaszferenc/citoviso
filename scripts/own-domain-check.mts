// gate-runner: land-blocking
// Meglévő domain bekötése (ADR-0608) — the guard of the whole thread, on its own scratch DB.
//
//   ① the provider login is sealed at rest (AES-GCM): round trip, tamper → error, no key → refusal
//   ② a password typed into a message is hidden before it is stored (several languages/forms)
//   ③ recognition: the configurator's cleaning rule, provider / mail / old site, a name nobody
//      holds, a sub-name and the platform address refused
//   ④ the thread end to end: open (start letter with the [DC-] tag, greeting) → login (sealed,
//      never in clear) → relay list / handed → message with a password (hidden + letter) →
//      colleague opens the login (logged) → question → code → „Beállítva” (login DELETED) →
//      DNS not yet here (no certificate name, not live) → DNS here (certificate name) →
//      certificate valid → LIVE (site.custom_domain, live letter)
//   ⑤ no key → the login is refused and nothing is stored
//   ⑥ an e-mail reply with the [DC-] tag joins its thread (once), quoted text cut
//   ⑦ the letters never ask for a password; the desk address is the From when set
//   ⑧ wiring: payment → thread, timer → machine, certificate list, order handler, configurator
//
// Run: npx tsx scripts/own-domain-check.mts        (--self-test: the guard must go RED on sabotage)

import pg from "pg";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SELF_TEST = process.argv.includes("--self-test");
const SCRATCH_BASE = "citoviso_owndomain_check";
const SCRATCH = scratchDbName(SCRATCH_BASE);
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };

let failures = 0;
const check = (label: string, pass: boolean, detail = ""): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✅" : "❌"} ${label}${detail ? ` — ${detail}` : ""}`);
};

process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.PAYMENT_GATEWAY = "mock";
process.env.PUBLIC_BASE_URL = "https://citoviso.test";
process.env.DOMAIN_CRED_KEY = "a".repeat(64);
process.env.DOMAIN_DESK_EMAIL = "domain@citoviso.test";
process.env.DOMAIN_TARGET_IP = "203.0.113.7";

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

const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { config } = await import("../src/config.js");
{
  const where = await sql<{ db: string }>`select current_database() as db`.execute(db);
  if (where.rows[0]?.db !== SCRATCH || config.emailProvider !== "mock") {
    console.error(`⛔ own-domain-check: nem a saját scratch-DB / nem mock levél (${where.rows[0]?.db}, ${config.emailProvider}) — leáll`);
    process.exit(2);
  }
}

const box = await import("../src/domains/secretBox.js");
const own = await import("../src/domains/ownDomain.js");
const mails = await import("../src/email/domainDeskEmail.js");
type ConnectionRow = import("../src/domains/ownDomain.js").ConnectionRow;
type DeskMailer = import("../src/domains/ownDomain.js").DeskMailer;

// Sabotage (self-test): the seal stores clear text and the redaction does nothing.
const seal = SELF_TEST ? (p: string) => p : (p: string, k: string) => box.sealSecret(p, k);
const redact = SELF_TEST ? (t: string) => ({ text: t, hidden: false }) : own.redactSecrets;

try {
  // ── ① ──
  console.log("① a belépés titkosítva");
  const key = process.env.DOMAIN_CRED_KEY!;
  const sealed = seal("titok-123", key);
  check("a lezárt alakban nincs benne a jelszó", !sealed.includes("titok-123"), sealed.slice(0, 24));
  let opened = "";
  try {
    opened = box.openSecret(sealed, key);
  } catch {
    opened = "";
  }
  check("…és visszanyitható", opened === "titok-123");
  let tamperRefused = false;
  try {
    const p = sealed.split(".");
    box.openSecret(`${p[0]}.${p[1]}.${p[2]}.${Buffer.from("x").toString("base64url")}${p[3]}`, key);
  } catch {
    tamperRefused = true;
  }
  check("a meghamisított alakot visszautasítja", tamperRefused);
  let noKey = false;
  try {
    box.sealSecret("x", "");
  } catch (e) {
    noKey = e instanceof box.SecretKeyMissingError;
  }
  check("kulcs nélkül nem tárol (hibát dob)", noKey);

  // ── ② ──
  console.log("② jelszó az üzenetben");
  for (const t of ["a jelszó: titok123", "Jelszavam titok123", "password=hunter2", "lozinka: tajna77", "pw: abc!def"]) {
    const r = redact(t);
    const secret = t.split(/[:= ]+/).pop()!;
    check(`kitakarva: „${t}”`, r.hidden && !r.text.includes(secret), r.text);
  }
  const plain = redact("Jó napot, köszönöm a segítséget!");
  check("sima szöveg érintetlen", !plain.hidden && plain.text === "Jó napot, köszönöm a segítséget!");

  // ── ③ ──
  console.log("③ felismerés");
  const fake: import("../src/domains/ownDomain.js").OwnDomainResolver = {
    ns: async (d) => (d === "balaton-lak.com" ? ["ns51.domaincontrol.com."] : d === "panziosissi.hu" ? ["ns1.rackhost.hu", "ns2.rackhost.hu"] : d === "pelda.hu" ? ["ns1.sajatszerver.hu"] : []),
    mx: async (d) => (d === "balaton-lak.com" ? ["aspmx.l.google.com."] : d === "panziosissi.hu" ? ["mx.rackhost.hu"] : []),
    a: async (d) => (d === "panziosissi.hu" || d === "www.balaton-lak.com" ? ["198.51.100.1"] : []),
    txt: async (n) => (n === "_domainconnect.balaton-lak.com" ? ["api.domainconnect.godaddy.com"] : []),
    availability: async (d) => (d === "szabad-nev-2026.hu" ? "probably_free" : "taken"),
  };
  const b = await own.inspectOwnDomain("https://www.Balaton-Lak.com/", fake);
  check(
    "https://www.Balaton-Lak.com/ → balaton-lak.com, GoDaddy, Google Workspace, van honlap",
    b.ok && b.domain === "balaton-lak.com" && b.provider === "GoDaddy" && b.mail === "Google Workspace" && b.hasSite && b.registered,
    JSON.stringify(b),
  );
  check("Domain Connect csak felismerés: a gyors út nincs felkínálva (lista üres)", b.ok && b.domainConnect === "api.domainconnect.godaddy.com" && !b.oneClick);
  const r = await own.inspectOwnDomain("panziosissi.hu", fake);
  check("panziosissi.hu → Rackhost, a levelezés is ott", r.ok && r.provider === "Rackhost" && r.mail === "Rackhost");
  const f = await own.inspectOwnDomain("szabad-nev-2026.hu", fake);
  check("senki nevén lévő név: nem köthető át", f.ok && !f.registered);
  const sub = await own.inspectOwnDomain("shop.pelda.hu", fake);
  check("al-név: elutasítva", !sub.ok && /teljes domain/.test(sub.reason), JSON.stringify(sub));
  const plat = await own.inspectOwnDomain("sissi.citoviso.com", fake);
  check("a Citoviso-s cím: elutasítva", !plat.ok);
  const bad = await own.inspectOwnDomain("ékezetes.hu", fake);
  check("ékezetes név: a konfigurátor szabálya szerint elutasítva", !bad.ok && /angol betű/.test(bad.reason));

  // ── ④ ──
  console.log("④ a szál végig");
  const stamp = Date.now().toString(36);
  const def = await db.insertInto("scraper_definition").values({ label: `_owndom_${stamp}`, country: "HU", region: "_test", industry: "accommodation", sources: JSON.stringify(["osm"]) } as never).returning("id").executeTakeFirstOrThrow();
  const run = await db.insertInto("scrape_run").values({ scraper_definition_id: def.id, stats: JSON.stringify({}) } as never).returning("id").executeTakeFirstOrThrow();
  const lead = await db.insertInto("lead").values({ scrape_run_id: run.id, name: "_owndom Panzió", raw: JSON.stringify({}) } as never).returning("id").executeTakeFirstOrThrow();
  const t = await db.insertInto("tenant").values({ lead_id: lead.id, display_name: "_owndom Panzió" }).returning("id").executeTakeFirstOrThrow();
  await db.insertInto("site").values({ tenant_id: t.id, preview_token: `pv${stamp}`, status: "live", slug: `owndom${stamp}` } as never).execute();
  await db.insertInto("tenant_user").values({ tenant_id: t.id, username: `od${stamp}`, contact_email: "owner@example.invalid" } as never).execute();

  const sent: { kind: string; to: string; body?: string; c: ConnectionRow }[] = [];
  const mailer: DeskMailer = {
    start: async (c, to) => void sent.push({ kind: "start", to, c }),
    message: async (c, to, body) => void sent.push({ kind: "message", to, body, c }),
    passwordRedacted: async (c, to) => void sent.push({ kind: "redacted", to, c }),
    live: async (c, to) => void sent.push({ kind: "live", to, c }),
  };
  const contacts = { contact: async () => ({ email: "owner@example.invalid", lang: "hu" }) };
  const c = await own.openConnection({ tenantId: t.id, domain: "panziosissi.hu" }, { resolver: fake, mailer, contacts });
  check("megnyílt, belépésre vár, Rackhost", c.status === "awaiting_access" && c.provider === "Rackhost");
  check("indító levél a vevőnek", sent.some((m) => m.kind === "start" && m.to === "owner@example.invalid"));
  let th = await own.threadOf(c.id);
  check("a szálban: rendszer-sor + a kolléga köszöntése (fordítható forrás)", th.length === 2 && th[1]!.author === "colleague" && th[1]!.body.startsWith("§{"));
  let dup = false;
  try {
    await own.openConnection({ tenantId: t.id, domain: "panziosissi.hu" }, { resolver: fake, mailer, contacts });
  } catch (e) {
    dup = e instanceof own.OwnDomainError && e.code === "open_exists";
  }
  check("tenantonként egy nyitott átkötés", dup);

  await own.giveLogin(t.id, { user: "sissi@example.invalid", password: "Titok-Jelszo-77", note: "fő fiók" });
  const row = await db.selectFrom("domain_connection").selectAll().where("id", "=", c.id).executeTakeFirstOrThrow();
  check("belépés: titkosítva, nyílt szöveg sehol a sorban", !!row.cred_enc && !JSON.stringify(row).includes("Titok-Jelszo-77") && row.status === "access_given");
  if (SELF_TEST) {
    // sabotage: the row carries the login in clear
    await db.updateTable("domain_connection").set({ cred_enc: seal(JSON.stringify({ user: "x", password: "Titok-Jelszo-77" }), "") }).where("id", "=", c.id).execute();
    const row2 = await db.selectFrom("domain_connection").select("cred_enc").where("id", "=", c.id).executeTakeFirstOrThrow();
    check("(szabotázs) a sorban nincs nyílt jelszó", !String(row2.cred_enc).includes("Titok-Jelszo-77"));
  }
  let pend = await own.pendingForColleague();
  check("a relé listáján (új vevő-esemény)", pend.some((p) => p.id === c.id));
  await own.markHanded([c.id], new Date(Date.now() + 1000));
  pend = await own.pendingForColleague();
  check("átadás után lekerül a listáról", !pend.some((p) => p.id === c.id));

  await new Promise((r) => setTimeout(r, 1100));
  const msg = await own.tenantMessage(c.id, "Elküldöm: jelszó: masik-titok-88", { mailer, contacts });
  th = await own.threadOf(c.id);
  check("üzenetbe írt jelszó kitakarva tárolva", msg.hidden && !th.some((m) => m.body.includes("masik-titok-88")));
  check("…és erről levél megy", sent.some((m) => m.kind === "redacted"));
  pend = await own.pendingForColleague();
  check("az új üzenettel újra a relé listáján", pend.some((p) => p.id === c.id));

  if (!SELF_TEST) {
    const rev = await own.revealLogin(c.id, "neo");
    check("a kolléga megnyitja a belépést", rev?.password === "Titok-Jelszo-77" && rev.user === "sissi@example.invalid");
    th = await own.threadOf(c.id);
    check("…a megnyitás a szálban naplózva", th.some((m) => m.author === "system" && m.body.includes("megnyitotta")));
  }
  await own.colleagueSay(c.id, "A Rackhost kódot küldött SMS-ben, kérem írja be.", { ask: true, mailer, contacts });
  check("kérdés: állapot „question”, levél a vevőnek", (await own.getConnection(c.id))!.status === "question" && sent.some((m) => m.kind === "message"));
  await own.giveCode(t.id, "123 456");
  const afterCode = await own.getConnection(c.id);
  check("kód: titkosítva, vissza „access_given”", afterCode!.hasCode && afterCode!.status === "access_given");
  await own.markConfigured(c.id, "neo");
  const conf = await db.selectFrom("domain_connection").selectAll().where("id", "=", c.id).executeTakeFirstOrThrow();
  check("„Beállítva”: a belépés és a kód TÖRÖLVE, ellenőrzés indul", conf.cred_enc === null && conf.code_enc === null && conf.status === "verifying" && !!conf.cred_cleared_at);

  const deps = (aIp: string[], tls: boolean) => ({
    a: async () => aIp,
    tlsOk: async () => tls,
    targetIp: () => "203.0.113.7",
    rerender: async () => true,
    alert: async () => true,
    now: () => new Date(),
  });
  await own.runOwnConnections(deps(["198.51.100.1"], false), { mailer, contacts });
  check("a DNS még nem ide mutat: nincs tanúsítvány-név, nem él", !(await own.certificateNames()).includes("panziosissi.hu") && (await own.getConnection(c.id))!.status === "verifying");
  await own.runOwnConnections(deps(["203.0.113.7"], false), { mailer, contacts });
  check("a DNS ide mutat: tanúsítvány-név, még nem él", (await own.certificateNames()).includes("panziosissi.hu") && (await own.getConnection(c.id))!.status === "verifying");
  await own.runOwnConnections(deps(["203.0.113.7"], true), { mailer, contacts });
  const site = await db.selectFrom("site").select(["custom_domain", "custom_domain_status"]).where("tenant_id", "=", t.id).executeTakeFirstOrThrow();
  check("érvényes tanúsítvány: ÉL — site.custom_domain beállítva", site.custom_domain === "panziosissi.hu" && site.custom_domain_status === "live" && (await own.getConnection(c.id))!.status === "live");
  check("…kész-levél a vevőnek", sent.some((m) => m.kind === "live"));

  // ── ⑤ ──
  console.log("⑤ kulcs nélkül");
  const lead2 = await db.insertInto("lead").values({ scrape_run_id: run.id, name: "_owndom 2", raw: JSON.stringify({}) } as never).returning("id").executeTakeFirstOrThrow();
  const t2 = await db.insertInto("tenant").values({ lead_id: lead2.id, display_name: "_owndom 2" }).returning("id").executeTakeFirstOrThrow();
  await db.insertInto("site").values({ tenant_id: t2.id, preview_token: `pv2${stamp}`, status: "live", slug: `owndom2${stamp}` } as never).execute();
  const c2 = await own.openConnection({ tenantId: t2.id, domain: "balaton-lak.com" }, { resolver: fake, mailer: null });
  const saved = config.domains.credKey;
  (config.domains as { credKey: string }).credKey = "";
  let refused = false;
  try {
    await own.giveLogin(t2.id, { user: "u", password: "p-secret-55" });
  } catch (e) {
    refused = e instanceof own.OwnDomainError && e.code === "no_key";
  }
  (config.domains as { credKey: string }).credKey = saved;
  const r2 = await db.selectFrom("domain_connection").select(["cred_enc", "status"]).where("id", "=", c2.id).executeTakeFirstOrThrow();
  check("kulcs nélkül: elutasítva, semmi nem tárolódott", refused && r2.cred_enc === null && r2.status === "awaiting_access");

  // ── ⑥ ──
  console.log("⑥ e-mailes válasz a szálba");
  const { ingestReplies } = await import("../src/replies/store.js");
  const tag = mails.deskTag(c2.id);
  const item = {
    channel: "email" as const,
    key: `own-${stamp}`,
    from: "owner2@example.invalid",
    receivedAt: new Date().toISOString(),
    subject: `Re: Üzenet a(z) balaton-lak.com átkötéséről ${tag}`,
    text: "Rendben, holnap küldöm.\n\nOn Mon, 1 Dec 2026 Citoviso wrote:\n> előző levél",
  };
  const ing = await ingestReplies([item, item]);
  const th2 = await own.threadOf(c2.id);
  const fromMail = th2.filter((m) => m.via === "email");
  check("a [DC-] jelű válasz a szálba került, egyszer", ing.accepted.includes(item.key) && fromMail.length === 1);
  check("…az idézett rész levágva", fromMail[0]?.body === "Rendben, holnap küldöm.", fromMail[0]?.body);

  // ── ⑦ ──
  console.log("⑦ levelek");
  const cc = (await own.getConnection(c2.id))!;
  const letters = [
    mails.buildDeskStartEmail({ to: "x@example.invalid", connectionId: cc.id, domain: cc.domain, provider: "GoDaddy", mail: "Google Workspace", platformHost: cc.platformHost, lang: "hu" }),
    mails.buildDeskMessageEmail({ to: "x@example.invalid", connectionId: cc.id, domain: cc.domain, body: "Kérdés", lang: "hu" }),
    mails.buildDeskPasswordRedactedEmail({ to: "x@example.invalid", connectionId: cc.id, domain: cc.domain, lang: "hu" }),
    mails.buildDeskLiveEmail({ to: "x@example.invalid", connectionId: cc.id, domain: cc.domain, platformHost: cc.platformHost, hadLogin: true, lang: "hu" }),
  ];
  check("minden levél tárgyában a szál jele", letters.every((l) => l.subject.includes(tag)));
  check("egyik levél sem kér jelszót e-mailben", letters.every((l) => !/(küldje|írja|adja meg)[^.]*jelsz/i.test(l.text) || /ne e-mailben/i.test(l.text)));
  check("az indító levél a felületre küld, és kimondja: ne e-mailben", /ne e-mailben/.test(letters[0]!.text) && letters[0]!.text.includes("/admin?tab=webcim"));
  check("a feladó a domain-ügyintéző címe (DOMAIN_DESK_EMAIL)", letters.every((l) => l.fromAddress === "domain@citoviso.test" && l.replyTo === "domain@citoviso.test"));

  // ── ⑧ ──
  console.log("⑧ bekötés");
  const read = (p: string) => readFileSync(p, "utf8");
  check("fizetés után a szál megnyílik (service.ts)", read("src/payment/service.ts").includes("openConnectionForOrder(payment.order_intent_id)"));
  check("a 2 perces időzítő méri (resume-domains.mts)", read("scripts/resume-domains.mts").includes("runOwnConnections()"));
  check("a tanúsítvány-lista tartalmazza (tenant-tls-domains.mts)", read("scripts/tenant-tls-domains.mts").includes('selectFrom("domain_connection")'));
  const srv = read("src/console/server.ts");
  check("a rendelés `own` ága él (nincs csendes átírás aldomainre)", srv.includes('ownDomain ? "own" : "citoviso_sub"') && srv.includes("own_not_registered"));
  const js = read("assets/runtime/cit-configurator.js");
  check("a konfigurátor három lehetőséget kínál", ['data-o="sub"', 'data-o="reg"', 'data-o="own"'].every((s) => js.includes(s)) && js.includes("DOM.ownCheckUrl"));
  check("a bejövő levél a szálhoz megy (store.ts)", read("src/replies/store.ts").includes("connectionByTag"));
} finally {
  await db.destroy();
}

if (SELF_TEST) {
  if (failures < 3) {
    console.error(`\n⛔ own-domain-check --self-test: csak ${failures} állítás ment pirosra a szabotázson — az őr vak.`);
    process.exit(1);
  }
  console.log(`\n✅ own-domain-check --self-test: a szabotázs ${failures} állítást pirosra vitt.`);
  process.exit(0);
} else if (failures > 0) {
  console.error(`\n⛔ own-domain-check: ${failures} hiba`);
  process.exit(1);
} else {
  console.log("\n✅ own-domain-check: minden zöld");
  process.exit(0);
}
