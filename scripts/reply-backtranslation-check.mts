// ACCEPTANCE — the operator answers an another-language conversation in their OWN language, Bábel
// translates it back (0167, plan assets/design-refs/console/valasz-visszaforditas/, owner 2026-11-30:
// „bármilyen nyelvről legyen szó” · „Csak a saját nyelvemen írok választ.”), in a SCRATCH database
// (never the shared dev DB, never production). Nothing is translated by code (ADR-0412): the check
// plays Bábel through layAnswerTranslation / saveTranslation.
//
//   ① Poe's draft unchanged — its original OR Bábel's console-language translation of it — goes out
//      as Poe's original, at once (no ticket);
//   ② a changed text → 'translating' (body empty, the operator's text kept), a second send refused,
//      Bábel's ticket carries it (target = the conversation's language), the dashboard says
//      „Fordításra vár” + „Visszavonom”, the list tag too, Bábel's form only on his account;
//   ③ Bábel's text: wrong language / stale fingerprint / too long SMS refused; a good one inside the
//      lead's window goes out at once (no second approval), outside it waits for the next opening;
//      the sent bubble shows the operator's text + „Ez ment ki · horvát · Bábel fordítása”;
//   ④ „Visszavonom” → a failed send with the operator's text; sending it again goes to Bábel again;
//      a resend of an already translated text uses that translation (no new ticket);
//   ⑤ any language (German here), a same-language conversation, no console language → as before;
//   ⑥ the editor: the console-language text, Poe's original for reference, „Lefordíttatom és
//      elküldöm”; the poll offers the translated draft; the rejecter mark stops a waiting answer.
//   ⑦ Poe's ticket queue: an old reply first collected today (mailbox re-scan) still gets a suggestion.
//   ⑧ 0170: a suggestion Poe has not written SUGGESTION_OVERDUE_MINUTES after its ticket → the dashboard
//      says „elakadt” (not „készül”), the house gets ONE alert listing it, never a second one.
//
//   npx tsx scripts/reply-backtranslation-check.mts
import pg from "pg";
import { execFileSync } from "node:child_process";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SCRATCH_BASE = "citoviso_reply_btr";
const SCRATCH = scratchDbName(SCRATCH_BASE);
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };
process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.I18N_BOOT_TOPUP = "0";
// --shot imports the console server: no boot side effect (shared language packs, AI), no fixed port.
process.env.CIT_SHOT = "1";
process.env.CONSOLE_PORT = "0";
for (const k of ["ANTHROPIC_API_KEY", "GOOGLE_MAPS_API_KEY"]) process.env[k] = "";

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
const { refreshCountries } = await import("../src/country.js");
const tr = await import("../src/replies/translation.js");
const ans = await import("../src/replies/answer.js");
const { getRepliesBlock, getReplySuggestion, repliesNeedingSuggestion, alertOverdueSuggestions, suggestionOverdue, SUGGESTION_OVERDUE_MINUTES } = await import("../src/replies/store.js");
const { repliesBlockHtml } = await import("../src/console/views.js");

let fails = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) fails++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}

// Tuesday 2026-12-01 10:00 in Zagreb / Vienna (inside the answer window); Saturday 12-05 10:00 outside.
const IN = new Date("2026-12-01T09:00:00Z");
const OUT = new Date("2026-12-05T09:00:00Z");

try {
  await refreshCountries();
  const def = async (country: string) =>
    (await db.insertInto("scraper_definition").values({ label: `e2e ${country}`, country, region: "e2e", industry: "lodging" } as never).returning("id").executeTakeFirstOrThrow()).id;
  const run = async (defId: string) =>
    (await db.insertInto("scrape_run").values({ scraper_definition_id: defId } as never).returning("id").executeTakeFirstOrThrow()).id;
  const lead = async (country: string, name: string) =>
    (await db.insertInto("lead").values({ scrape_run_id: await run(await def(country)), name, raw: JSON.stringify({ country }) } as never).returning("id").executeTakeFirstOrThrow()).id;
  for (const [username, lang] of [["anna", "hu"], ["babel", "hu"]] as const)
    await db.insertInto("operator_user").values({ username, display_name: username === "babel" ? "Bábel" : username, password_hash: "x:y", lang } as never).execute();
  let n = 0;
  const reply = async (leadId: string, lang: string | null, channel: "email" | "sms", sug: string | null) =>
    (
      await db
        .insertInto("outreach_reply")
        .values({
          lead_id: leadId,
          channel,
          sender: channel === "email" ? `vendeg${++n}@apartmani-e2e.hr` : `+38591000000${++n}`,
          received_at: new Date(),
          body: "Poštovani, koliko košta?",
          source_key: `e2e-btr-${n}`,
          lang,
          ours_text: "Poštovani, izradili smo prijedlog.",
          suggestion_text: sug,
          suggestion_at: sug ? new Date() : null,
          suggestion_by: sug ? "Poe" : null,
        } as never)
        .returning("id")
        .executeTakeFirstOrThrow()
    ).id;
  const sends = (id: string) => db.selectFrom("outreach_reply_send").selectAll().where("reply_id", "=", id).orderBy("created_at", "desc").execute();
  const HR_SUG = "Poštovana Marija, slike i cijene mijenjate sami, bilo kada.";
  const HU_SUG = "Kedves Marija! A képeket és az árakat Ön módosítja, bármikor.";
  const layHu = (id: string) => tr.saveTranslation(id, { part: "suggestion", lang: "hu", hash: tr.sourceHash(HR_SUG), text: HU_SUG }, "Bábel");
  const hrLead = await lead("HR", "Apartmani Marija (e2e)");

  console.log("① változatlan javaslat");
  const r1 = await reply(hrLead, "hr", "email", HR_SUG);
  await layHu(r1);
  const o1 = await ans.sendAnswer(r1, { text: HU_SUG }, "anna", IN, "hu");
  const s1 = (await sends(r1))[0];
  check("Bábel magyar fordítása változatlanul → Poe horvát eredetije megy ki, azonnal", o1.status === "sent" && s1?.body === HR_SUG && s1?.source_text === null, `${o1.status} ${s1?.body}`);
  const r1b = await reply(hrLead, "hr", "email", HR_SUG);
  const o1b = await ans.sendAnswer(r1b, { text: HR_SUG }, "anna", IN, "hu");
  check("Poe eredetije (a nézet „Elküldöm”-je) → kimegy, fordítás nélkül", o1b.status === "sent" && (await sends(r1b))[0]?.body === HR_SUG);

  console.log("② átírt szöveg → Bábelé");
  const r2 = await reply(hrLead, "hr", "email", HR_SUG);
  await layHu(r2);
  const MINE = "Kedves Marija! Igen, a képeket és az árakat Ön módosítja. Ha kéri, megmutatjuk, hogyan.";
  const o2 = await ans.sendAnswer(r2, { text: MINE }, "anna", IN, "hu");
  const s2 = (await sends(r2))[0];
  check("„translating”, üres body, az operátor szövege megmarad", o2.status === "translating" && s2?.status === "translating" && s2.body === "" && s2.source_text === MINE && s2.source_lang === "hu", `${o2.status}`);
  check("második küldés elutasítva, amíg vár", (await ans.sendAnswer(r2, { text: "más" }, "anna", IN, "hu")).ok === false);
  const owed = (await tr.repliesNeedingTranslation()).find((o) => o.id === r2);
  const it = owed?.items.find((i) => i.part === "answer");
  check("Bábel jegyében: answer → hr, az operátor szövegével, elöl", it?.target === "hr" && it.text === MINE && it.hash === tr.sourceHash(MINE) && owed?.items[0]?.part === "answer");
  const q2 = { filter: "all" as const, reply: r2 };
  const h2 = repliesBlockHtml(await getRepliesBlock(), q2, "hu");
  check("irányítópult: „Fordításra vár” + a szöveg + „Visszavonom”", h2.includes("Fordításra vár") && h2.includes("Ha kéri, megmutatjuk") && h2.includes(`action="/replies/${r2}/untranslate"`));
  check("lista-címke: „Fordításra vár”", /con-rep__tag is-wait">Fordításra vár/.test(h2));
  check("Bábel answer-űrlapja csak az ő fiókján", !h2.includes('name="part" value="answer"') && repliesBlockHtml(await getRepliesBlock(), { ...q2, translateForm: true }, "hu").includes('name="part" value="answer"'));

  console.log("③ Bábel letétele");
  const HR_MINE = "Poštovana Marija, da, slike i cijene mijenjate sami. Ako želite, pokazat ćemo Vam kako.";
  check("rossz nyelv → elutasítva", (await ans.layAnswerTranslation(r2, { lang: "hu", hash: tr.sourceHash(MINE), text: HR_MINE }, IN)) !== null);
  check("elavult ujjlenyomat → elutasítva", (await ans.layAnswerTranslation(r2, { lang: "hr", hash: "0000000000000000", text: HR_MINE }, IN)) !== null);
  check("üres → elutasítva", (await ans.layAnswerTranslation(r2, { lang: "hr", hash: tr.sourceHash(MINE), text: " " }, IN)) !== null);
  const e3 = await ans.layAnswerTranslation(r2, { lang: "hr", hash: tr.sourceHash(MINE), text: HR_MINE }, IN);
  const s3 = (await sends(r2))[0];
  check("jó letétel az ablakban → kiment, újabb jóváhagyás nélkül", e3 === null && s3?.status === "sent" && s3.body === HR_MINE && s3.source_text === MINE, `${e3} ${s3?.status}`);
  check("a jegyből kikerült", !(await tr.repliesNeedingTranslation()).some((o) => o.id === r2 && o.items.some((i) => i.part === "answer")));
  const h3 = repliesBlockHtml(await getRepliesBlock(), q2, "hu");
  check("elküldött buborék: a te szöveged + „Ez ment ki · horvát · Bábel fordítása”", h3.includes("A te szöveged") && h3.includes("Ez ment ki · horvát · Bábel fordítása") && h3.includes("pokazat ćemo"));
  const r3 = await reply(hrLead, "hr", "email", HR_SUG);
  await ans.sendAnswer(r3, { text: MINE }, "anna", IN, "hu");
  await ans.layAnswerTranslation(r3, { lang: "hr", hash: tr.sourceHash(MINE), text: HR_MINE }, OUT);
  const s3b = (await sends(r3))[0];
  check("ablakon kívül → sorban a következő nyitásig", s3b?.status === "scheduled" && !!s3b.scheduled_for && new Date(s3b.scheduled_for as unknown as Date) > OUT, `${s3b?.status}`);
  const r3s = await reply(hrLead, "hr", "sms", null);
  await ans.sendAnswer(r3s, { text: "Rövid magyar SMS." }, "anna", IN, "hu");
  check("túl hosszú SMS-fordítás → elutasítva, a küldés vár tovább", (await ans.layAnswerTranslation(r3s, { lang: "hr", hash: tr.sourceHash("Rövid magyar SMS."), text: "x".repeat(400) }, IN)) !== null && (await sends(r3s))[0]?.status === "translating");

  console.log("④ visszavonás, újraküldés");
  const r4 = await reply(hrLead, "hr", "email", HR_SUG);
  await ans.sendAnswer(r4, { text: MINE }, "anna", IN, "hu");
  check("visszavonás → sikeres", await ans.cancelAnswerTranslation(r4));
  const s4 = (await sends(r4))[0];
  check("failed + a szöveg megmarad", s4?.status === "failed" && s4.source_text === MINE);
  check("a jegyből kikerült", !(await tr.repliesNeedingTranslation()).some((o) => o.id === r4 && o.items.some((i) => i.part === "answer")));
  const h4 = repliesBlockHtml(await getRepliesBlock(), { filter: "all", reply: r4 }, "hu");
  check("újraküldés-űrlap az operátor szövegével", h4.includes(`value="${MINE}"`));
  check("lay a visszavont után → elutasítva", (await ans.layAnswerTranslation(r4, { lang: "hr", hash: tr.sourceHash(MINE), text: HR_MINE }, IN)) !== null);
  check("újraküldés → újra Bábelé", (await ans.sendAnswer(r4, { text: MINE }, "anna", IN, "hu")).status === "translating");
  await db.updateTable("outreach_reply_send").set({ status: "failed", error: "teszt" }).where("reply_id", "=", r2).execute();
  const o4 = await ans.sendAnswer(r2, { text: MINE }, "anna", IN, "hu");
  const s4b = (await sends(r2))[0];
  check("már lefordított szöveg újraküldése → a fordítás megy, nincs új jegy", o4.status === "sent" && s4b?.body === HR_MINE && s4b.source_text === MINE, o4.status);

  console.log("⑤ bármely nyelv, saját nyelv, régi hívás");
  const deLead = await lead("AT", "Haus Seeblick (e2e)");
  const r5 = await reply(deLead, "de", "email", "Sehr geehrte Familie Huber, vielen Dank.");
  const o5 = await ans.sendAnswer(r5, { text: "Tisztelt Huber család! Köszönjük." }, "anna", IN, "hu");
  check("német beszélgetés, magyar szöveg → Bábelé (de)", o5.status === "translating" && (await tr.repliesNeedingTranslation()).some((o) => o.id === r5 && o.items.some((i) => i.part === "answer" && i.target === "de")), o5.status);
  const huLead = await lead("HU", "Villa Eszter (e2e)");
  const r5h = await reply(huLead, "hu", "email", null);
  const o5h = await ans.sendAnswer(r5h, { text: "Köszönjük!" }, "anna", IN, "hu");
  check("magyar beszélgetés → azonnal, fordítás nélkül", o5h.status === "sent" && (await sends(r5h))[0]?.body === "Köszönjük!");
  const r5n = await reply(hrLead, "hr", "email", null);
  check("konzol-nyelv nélküli hívás → a régi viselkedés", (await ans.sendAnswer(r5n, { text: "Bok!" }, "anna", IN)).status === "sent");

  console.log("⑥ szerkesztő, javaslat-lekérés, elutasító-jel");
  const r6 = await reply(hrLead, "hr", "email", HR_SUG);
  await layHu(r6);
  const h6 = repliesBlockHtml(await getRepliesBlock(), { filter: "all", reply: r6 }, "hu");
  const ed = h6.slice(h6.indexOf(`data-rep-ed="${r6}"`));
  check("a szerkesztőben a magyar szöveg, data-tr", ed.includes('data-tr="1"') && ed.slice(0, 4000).includes(`>${HU_SUG}</textarea>`));
  check("mellette Poe horvát eredetije, tájékoztatónak", ed.includes("Poe eredetije · horvát (tájékoztató)") && ed.includes(HR_SUG));
  check("a gomb: „Lefordíttatom és elküldöm”", ed.includes("Lefordíttatom és elküldöm"));
  check("javaslat-lekérés magyarul a magyar konzolnak", (await getReplySuggestion(r6, "hu"))?.text === HU_SUG && (await getReplySuggestion(r6))?.text === HR_SUG);
  const r6b = await reply(hrLead, "hr", "email", HR_SUG);
  check("fordítatlan javaslatnál a lekérés vár (null)", (await getReplySuggestion(r6b, "hu")) === null);
  const { blockLeadContact } = await import("../src/console/partnerMessages.js");
  const blockLead = await lead("HR", "Elutasító (e2e)");
  const r6c = await reply(blockLead, "hr", "email", null);
  await ans.sendAnswer(r6c, { text: "Magyar szöveg." }, "anna", IN, "hu");
  const bl = await blockLeadContact(blockLead, "nem kéri", "anna");
  check("az elutasító-jel a Bábelre váró választ is leállítja", bl.ok && (await sends(r6c))[0]?.status === "failed", JSON.stringify(bl));
  console.log("⑦ Poe jegysora: a későn begyűjtött régi válasz is javaslatot kap");
  const old = new Date(Date.now() - 20 * 86400_000);
  const late = await reply(hrLead, "hr", "email", null);
  await db.updateTable("outreach_reply").set({ received_at: old } as never).where("id", "=", late).execute();
  const stale = await reply(hrLead, "hr", "email", null);
  await db.updateTable("outreach_reply").set({ received_at: old, created_at: old } as never).where("id", "=", stale).execute();
  const queue = (await repliesNeedingSuggestion()).map((x) => x.id);
  check("20 napos, de ma begyűjtött válasz → Poe jegyet kap", queue.includes(late), queue.join(","));
  check("20 napos és 20 napja begyűjtött → nem", !queue.includes(stale));
  console.log("⑧ elakadt javaslat: „elakadt”, egy riasztás");
  const t0 = new Date("2026-12-01T08:00:00Z");
  check("frissen jegyzett → nem elakadt", !suggestionOverdue({ queuedAt: t0, hasSuggestion: false, answered: false }, new Date(t0.getTime() + 5 * 60_000)));
  check(`${SUGGESTION_OVERDUE_MINUTES}+ perc javaslat nélkül → elakadt`, suggestionOverdue({ queuedAt: t0, hasSuggestion: false, answered: false }, new Date(t0.getTime() + (SUGGESTION_OVERDUE_MINUTES + 1) * 60_000)));
  check("javaslattal / megválaszolva → nem elakadt", !suggestionOverdue({ queuedAt: t0, hasSuggestion: true, answered: false }, new Date(t0.getTime() + 86400_000)) && !suggestionOverdue({ queuedAt: t0, hasSuggestion: false, answered: true }, new Date(t0.getTime() + 86400_000)));
  // Received weeks ago, collected 3 hours ago (the Villamandala shape): stuck — counted from collection.
  const stuck = await reply(hrLead, "hr", "email", null);
  const collected = new Date(Date.now() - 3 * 3600_000);
  await db.updateTable("outreach_reply").set({ received_at: old, created_at: collected } as never).where("id", "=", stuck).execute();
  const fresh = await reply(hrLead, "hr", "email", null);
  const mails: { subject: string; text: string }[] = [];
  const sendAlert = async (a: { tag: string; subject: string; text: string }) => (mails.push(a), true);
  const n1 = await alertOverdueSuggestions(sendAlert, (id) => `https://admin.example/?reply=${id}`);
  check("egy riasztó levél, benne az elakadt válasz linkje", mails.length === 1 && mails[0]!.text.includes(stuck) && n1 >= 1, JSON.stringify(mails));
  check("a friss válasz nincs a riasztásban", !mails[0]?.text.includes(fresh));
  await alertOverdueSuggestions(sendAlert, (id) => `https://admin.example/?reply=${id}`);
  check("második kör: nincs új levél ugyanarról", mails.length === 1 || !mails[1]!.text.includes(stuck));
  const failStuck = await reply(hrLead, "hr", "email", null);
  await db.updateTable("outreach_reply").set({ received_at: old, created_at: collected } as never).where("id", "=", failStuck).execute();
  await alertOverdueSuggestions(async () => false, () => null);
  const again: string[] = [];
  await alertOverdueSuggestions(async (a) => (again.push(a.text), true), (id) => `https://admin.example/?reply=${id}`);
  check("elbukott riasztás a következő körben újra megy", again.some((t) => t.includes(failStuck)));
  const blk8 = await getRepliesBlock(500);
  const v8 = blk8.replies.find((x) => x.id === stuck);
  check("a nézetben elakadt, a jegy ideje a begyűjtésé", !!v8?.suggestionOverdue && v8.queuedAt?.getTime() === collected.getTime());
  const h8 = repliesBlockHtml(blk8, { ...q2, reply: stuck }, "hu");
  const p8 = h8.slice(h8.indexOf(`data-rep-view="${stuck}"`), h8.indexOf(`data-rep-view="${stuck}"`) + 1500);
  check("a konzol „elakadt”-at mutat, nem „készül”-t", p8.includes("elakadt") && !p8.includes("készül"), p8.slice(0, 400));
  const hf = repliesBlockHtml(blk8, { ...q2, reply: fresh }, "hu");
  const pf = hf.slice(hf.indexOf(`data-rep-view="${fresh}"`), hf.indexOf(`data-rep-view="${fresh}"`) + 1500);
  check("a friss válasznál marad a „készül”", pf.includes("készül"));

  // --shot: the REAL console of this scratch world in a browser (390px + desktop), clicked through:
  // „Szerkesztem” on a Croatian conversation → the Hungarian text, the button flips to „Lefordíttatom
  // és elküldöm” on a change and back on undo; then the German answer waiting for Bábel and the sent
  // Croatian one. Shots: assets/Temp/ui-btr-*.png (look at them). No JS error allowed.
  if (process.argv.includes("--shot")) {
    const { once } = await import("node:events");
    const { server } = (await import("../src/console/server.js")) as { server: import("node:http").Server };
    if (!server.listening) await once(server, "listening");
    const port = (server.address() as import("node:net").AddressInfo).port;
    const { mintOperatorCookieValue } = await import("../src/auth/operatorAuth.js");
    const anna = await db.selectFrom("operator_user").select("id").where("username", "=", "anna").executeTakeFirstOrThrow();
    const { chromium } = await import("playwright-core");
    const { config } = await import("../src/config.js");
    const browser = await chromium.launch({ executablePath: config.chromiumPath });
    const jsErr: string[] = [];
    for (const vp of [{ tag: "mobile", width: 390, height: 844 }, { tag: "desktop", width: 1440, height: 900 }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      await ctx.addCookies([{ name: "cit_op_session", value: mintOperatorCookieValue(anna.id), url: `http://localhost:${port}` }]);
      const page = await ctx.newPage();
      page.on("pageerror", (e) => jsErr.push(`${vp.tag}: ${e.message}`));
      await page.goto(`http://localhost:${port}/?replies=all&reply=${r6}#replies`, { waitUntil: "networkidle" });
      const panel = page.locator(`[data-rep-p="${r6}"]`);
      await panel.locator(`[data-rep-edit="${r6}"]`).click();
      const form = panel.locator(`[data-rep-ed="${r6}"]`);
      const label = () => form.locator("[data-rep-sendl]").innerText();
      check(`${vp.tag}: szerkesztő nyitva, magyar szöveg`, (await form.locator("textarea").inputValue()) === HU_SUG);
      check(`${vp.tag}: változatlanul „Elküldöm”`, (await label()) === "Elküldöm", await label());
      await form.locator("textarea").fill(`${HU_SUG}\nHa kéri, megmutatjuk, hogyan.`);
      check(`${vp.tag}: átírva → „Lefordíttatom és elküldöm” + a tipp`, (await label()) === "Lefordíttatom és elküldöm" && (await form.locator("[data-rep-trch]").isVisible()), await label());
      await page.screenshot({ path: `assets/Temp/ui-btr-editor-${vp.tag}.png`, fullPage: true });
      await form.locator("textarea").fill(HU_SUG);
      check(`${vp.tag}: vissza az eredetire → „Elküldöm”`, (await label()) === "Elküldöm");
      await form.locator("[data-rep-cancel]").click();
      for (const [id, name] of [[r5, "wait"], [r2, "sent"]] as const) {
        await page.goto(`http://localhost:${port}/?replies=all&reply=${id}#replies`, { waitUntil: "networkidle" });
        await page.screenshot({ path: `assets/Temp/ui-btr-${name}-${vp.tag}.png`, fullPage: true });
      }
      await ctx.close();
    }
    await browser.close();
    check("JS-hiba: 0", jsErr.length === 0, jsErr.join("; "));
    server.close();
  }
} catch (err) {
  fails++;
  console.error(err);
} finally {
  await db.destroy();
}
console.log(fails ? `\n✗ ${fails} hiba` : "\n✓ minden pont zöld");
process.exit(fails ? 1 : 0);
