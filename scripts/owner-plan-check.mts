// ACCEPTANCE — a new plan from what the LEAD ITSELF told us (brief 2026-12-01, owner in the Villamandala
// answer: „Szívesen küldünk Önnek új tervet, amelyben már mind az 5 apartman szerepel … ha apartmanonként
// elküldi a saját képeit, azokkal készítjük el”), in a SCRATCH database (never the shared dev DB, never prod).
//
//   ① the unit count from the reply text, in several languages; capacities, ordinals, bedroom counts and
//      two different counts read as nothing (§B.17: no count is better than a wrong one);
//   ② which unit a sent photo belongs to (its file name / the mail's own words);
//   ③ a reply → the lead's owner plan (once; the same count again changes nothing), the backfill reads an
//      older reply by the rule, Poe's feed carries the plan + the lead's link;
//   ④ the lead's photo: stored as its own (provenance owner, under its uploads), a logo-sized picture and a
//      platform reply refused, the same bytes once;
//   ⑤ the plan data: exactly N numbered cards, the lead's photo on its unit, sample pictures on the rest,
//      the portal's room list stepped aside, the lead's photos open the page;
//   ⑥ the dispatcher step re-renders the SENT plan (fake renderer here), a failure is kept and retried;
//   ⑦ the console line: „Új terv a lead adataival”, state, the link;
//   ⑧ the collector's MIME walk: the attached photo kept, the signature logo dropped.
//
//   npx tsx scripts/owner-plan-check.mts
import pg from "pg";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SCRATCH_BASE = "citoviso_owner_plan";
const SCRATCH = scratchDbName(SCRATCH_BASE);
// the worktree's own key on the shared assets/Temp (guard-scratch-scope-check)
const SCOPE = path.basename(process.cwd());
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };
process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.I18N_BOOT_TOPUP = "0";
process.env.PUBLIC_BASE_URL = "https://citoviso.example";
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
const { ownerUnitsOf } = await import("../src/replies/ownerUnits.js");
const op = await import("../src/generator/ownerPlan.js");
const { repliesNeedingSuggestion, getRepliesBlock } = await import("../src/replies/store.js");
const { repliesBlockHtml } = await import("../src/console/views.js");
const { sampleRooms } = await import("../src/engine/templateKit.js");
const { mailImages } = await import("../src/replies/mime.js");

let fails = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) fails++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}
const stored: string[] = [];

try {
  console.log("① egységszám a válaszból");
  const want: [string, number | null, string | null][] = [
    ["Jelenleg 5 apartmannal működő panzió vagyunk, villamandula.hu weboldalunk elérhetősége", 5, "apartment"],
    ["Három apartmanunk van a Balatonnál.", 3, "apartment"],
    ["Nekünk 10 vendégszobánk van", 10, "room"],
    ["We have six self-catering apartments.", 6, "apartment"],
    ["Wir haben 4 Ferienwohnungen und einen Garten.", 4, "apartment"],
    ["Imamo 7 apartmana u Makarskoj.", 7, "apartment"],
    ["Abbiamo 8 camere doppie.", 8, "room"],
    ["Mamy 6 pokoi dla gości.", 6, "room"],
    ["4 fős apartman, 2 hálószobás", null, null],
    ["az 5. apartman a legszebb", null, null],
    ["2 éjszakára kérnénk", null, null],
    ["5 apartman és 3 szoba", null, null],
    ["Egy apartman van.", null, null],
    ["3-room apartment for rent", null, null],
    ["Apartman s 3 spavaće sobe", null, null],
    ["Köszönöm.\n\n2026. nov. 3. Citoviso ezt írta:\n> 12 szobás hotel 12 szoba", null, null],
    ["Wir haben 45 Zimmer", null, null],
  ];
  for (const [text, n, kind] of want) {
    const u = ownerUnitsOf(text);
    check(`„${text.split("\n")[0]!.slice(0, 50)}” → ${n ?? "semmi"}`, (u?.count ?? null) === n && (u?.kind ?? null) === kind, JSON.stringify(u));
  }

  console.log("② melyik egység képe");
  const units: [string | null, string | null, number | null][] = [
    ["Apartman 3.jpg", null, 3],
    ["apt_2.jpeg", null, 2],
    ["szoba-4.png", null, 4],
    ["1_apartman_nappali.jpg", null, 1],
    ["IMG_20261201_1034.jpg", null, null],
    ["IMG_4411.jpg", "A 2. apartman képei", 2],
    ["IMG_4412.jpg", "Az 1. és a 2. apartman képei", null],
  ];
  for (const [name, ctx, n] of units) check(`${name}${ctx ? ` + „${ctx}”` : ""} → ${n ?? "általános"}`, op.unitNoOf(name, ctx) === n, String(op.unitNoOf(name, ctx)));

  console.log("③ válasz → a lead saját terve; Poe jegye");
  await refreshCountries();
  const defId = (await db.insertInto("scraper_definition").values({ label: "e2e HU", country: "HU", region: "e2e", industry: "lodging" } as never).returning("id").executeTakeFirstOrThrow()).id;
  const runId = (await db.insertInto("scrape_run").values({ scraper_definition_id: defId } as never).returning("id").executeTakeFirstOrThrow()).id;
  const lead = async (name: string, label: string | null) =>
    (await db.insertInto("lead").values({ scrape_run_id: runId, name, raw: JSON.stringify({ country: "HU" }), preview_label: label } as never).returning("id").executeTakeFirstOrThrow()).id;
  const leadId = await lead("Villa e2e Panzió", null);
  const siteData = {
    name: "Villa e2e Panzió",
    photos: [{ url: "https://portal.example/a.jpg", alt: "a", provenance: "portal" }, { url: "https://portal.example/b.jpg", alt: "b", provenance: "portal" }],
    rooms: [{ name: "Dupla szoba" }],
    sampleRoomCount: 2,
  };
  const art = (
    await db
      .insertInto("mock_artifact")
      .values({ lead_id: leadId, path: "/tmp/none.html", status: "generated", inputs: JSON.stringify({ recipe: { template: "x" }, siteData }) } as never)
      .returning("id")
      .executeTakeFirstOrThrow()
  ).id;
  const other = (
    await db.insertInto("mock_artifact").values({ lead_id: leadId, path: "/tmp/other.html", status: "generated", inputs: JSON.stringify({ recipe: { template: "x" }, siteData }) } as never).returning("id").executeTakeFirstOrThrow()
  ).id;
  await db.insertInto("prospect").values({ lead_id: leadId, mock_artifact_id: art, token: "tok-e2e-owner-plan", sent_at: new Date() } as never).execute();
  let k = 0;
  const reply = async (l: string, body: string, context: "outreach" | "platform" = "outreach", subject: string | null = null) =>
    (
      await db
        .insertInto("outreach_reply")
        .values({ lead_id: l, channel: "email", sender: `tulaj${++k}@e2e.hu`, received_at: new Date(), body, subject, source_key: `e2e-op-${k}`, lang: "hu", context } as never)
        .returning(["id", "source_key"])
        .executeTakeFirstOrThrow()
    );
  const r1 = await reply(leadId, "Ajánlatuk szimpatikus. Jelenleg 5 apartmannal működő panzió vagyunk.");
  check("a válasz egységszáma → lead_owner_plan", await op.noteOwnerUnits(leadId, r1.id, "Jelenleg 5 apartmannal működő panzió vagyunk."));
  check("ugyanaz a szám újra → nincs változás", !(await op.noteOwnerUnits(leadId, r1.id, "5 apartmannal")));
  const st0 = await op.ownerPlanStatus(leadId);
  check("állapot: 5 apartman, készül, a lead /p/ linkje", st0?.units === 5 && st0.kind === "apartment" && st0.state === "waiting" && st0.link === "https://citoviso.example/p/tok-e2e-owner-plan", JSON.stringify(st0));
  const feed = (await repliesNeedingSuggestion()).find((x) => x.id === r1.id);
  check("Poe jegysorában ott az új terv (szám + link)", feed?.ownerPlan?.units === 5 && !!feed.ownerPlan.link, JSON.stringify(feed?.ownerPlan));
  // the rule reads an older reply too (stored before this rule): the backfill
  const oldLead = await lead("Régi válasz e2e", "regivalasz-e2e");
  await reply(oldLead, "Üdv! Négy apartmanunk van, érdekel az ajánlat.");
  const filled = await op.backfillOwnerUnits();
  const st1 = await op.ownerPlanStatus(oldLead);
  check("a visszaolvasás a régebbi válaszból is kiolvassa", filled >= 1 && st1?.units === 4, `${filled} ${JSON.stringify(st1)}`);
  check("előnézeti címkével a lead saját aldomainje a link (élesen)", st1?.link === "https://regivalasz-e2e.citoviso.com" || st1?.link === null || /\/p\//.test(st1?.link ?? ""), String(st1?.link));

  console.log("④ a lead saját képe");
  const jpeg = async (w: number, h: number, seed: number) =>
    sharp({ create: { width: w, height: h, channels: 3, background: { r: (seed * 37) % 255, g: (seed * 91) % 255, b: (seed * 53) % 255 } } })
      .composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><circle cx="${(seed * 97) % w}" cy="${h / 2}" r="${h / 3}" fill="#fff"/></svg>`) }])
      .jpeg({ quality: 90 })
      .toBuffer();
  const r2 = await reply(leadId, "Küldöm a képeket apartmanonként.", "outreach", "Képek");
  const p3 = await op.addOwnerPhoto({ replyKey: r2.source_key, name: "Apartman 3.jpg", data: await jpeg(1600, 1000, 3) });
  check("„Apartman 3.jpg” → a 3. egység képe", p3.ok && p3.unit === 3, JSON.stringify(p3));
  const pg1 = await op.addOwnerPhoto({ replyKey: r2.source_key, name: "IMG_0001.jpg", data: await jpeg(1600, 1000, 7) });
  check("jelöletlen kép → általános", pg1.ok && pg1.unit === null, JSON.stringify(pg1));
  const again = await op.addOwnerPhoto({ replyKey: r2.source_key, name: "Apartman 3 másolat.jpg", data: await jpeg(1600, 1000, 3) });
  check("ugyanaz a kép újra → egyszer", again.ok && again.reason === "already stored");
  check("logó-méretű kép → kihagyva", !(await op.addOwnerPhoto({ replyKey: r2.source_key, name: "logo.jpg", data: await jpeg(160, 60, 9) })).ok);
  check("nem kép → kihagyva", !(await op.addOwnerPhoto({ replyKey: r2.source_key, name: "x.jpg", data: Buffer.from("nem kép".repeat(9000)) })).ok);
  const plat = await reply(leadId, "Számla kérdés", "platform");
  check("platform-válasz képe nem lead-kép", (await op.addOwnerPhoto({ replyKey: plat.source_key, name: "a.jpg", data: await jpeg(1200, 900, 11) })).reason === "not an outreach reply");
  const rows = await db.selectFrom("lead_owner_photo").selectAll().where("lead_id", "=", leadId).execute();
  for (const r of rows) stored.push(path.resolve(process.cwd(), "sites", leadId));
  check("2 kép a lead uploads-mappájában, /uploads/<lead>/…", rows.length === 2 && rows.every((r) => r.file.startsWith(`/uploads/${leadId}/`)), JSON.stringify(rows.map((r) => r.file)));

  console.log("⑤ a terv adata");
  const owner = await op.ownerPlanOf(leadId);
  const next = op.withOwnerPlan(siteData as never, owner!);
  check("a lead képei nyitják a lapot (owner provenance, abszolút URL)", next.photos[0]?.provenance === "owner" && next.photos[0]!.url.startsWith("https://citoviso.example/uploads/") && next.photos.length === 4);
  check("a portál szobalistája félreáll", !(next as { rooms?: unknown }).rooms);
  const cards = sampleRooms({ ...(next as object), lang: "hu", stock: { cards: true } } as never);
  check("pontosan 5 kártya: 1.–5. apartman", cards.length === 5 && cards.map((c) => c.name).join("|") === "1. apartman|2. apartman|3. apartman|4. apartman|5. apartman", cards.map((c) => c.name).join("|"));
  const own3 = rows.find((r) => r.unit_no === 3)!.file;
  check("a 3. apartmanon a lead „Apartman 3” képe", cards[2]?.photo?.url.endsWith(own3) === true, cards[2]?.photo?.url);
  check("az 1. apartmanon a jelöletlen saját kép, a többin mintakép", cards[0]?.photo?.provenance === "owner" && [1, 3, 4].every((i) => cards[i]?.photo && cards[i]!.photo!.provenance !== "owner"), cards.map((c) => c.photo?.provenance ?? "-").join(","));

  console.log("⑥ újrarenderelés a kiküldő óráján");
  const seen: { id: string; sd: { ownerUnits?: { count: number }; photos: { provenance?: string }[] } }[] = [];
  const fake = (async (row: { id: string; inputs: unknown }) => {
    seen.push({ id: row.id, sd: (row.inputs as { siteData: never }).siteData });
    return {} as never;
  }) as never;
  const o1 = await op.renderDueOwnerPlans(60_000, fake);
  check("a KIKÜLDÖTT terv renderelődött (a párja nem kiküldött → nem)", seen.some((s) => s.id === art) && !seen.some((s) => s.id === other), JSON.stringify(seen.map((s) => s.id)));
  check("ownerUnits 5 + saját kép elöl a renderelő bemenetén", seen.find((s) => s.id === art)?.sd.ownerUnits?.count === 5 && seen.find((s) => s.id === art)?.sd.photos[0]?.provenance === "owner");
  check(`${o1.rendered} terv kész, állapot: elkészült`, o1.rendered >= 1 && (await op.ownerPlanStatus(leadId))?.state === "ready");
  const failLead = await lead("Hibás e2e", null);
  await reply(failLead, "Hat apartmanunk van.");
  await op.backfillOwnerUnits();
  for (let i = 0; i < op.OWNER_PLAN_MAX_TRIES; i++) await op.renderDueOwnerPlans(60_000, fake);
  const sf = await op.ownerPlanStatus(failLead);
  check("terv nélküli lead: hiba rögzítve, a próbák után „elakadt”", sf?.state === "failed" && !!sf.error, JSON.stringify(sf));

  console.log("⑦ konzol");
  const blk = await getRepliesBlock(100);
  const html = repliesBlockHtml(blk, { filter: "all", reply: r1.id }, "hu");
  const at = html.indexOf(`data-rep-owner="${r1.id}"`);
  const box = at >= 0 ? html.slice(at, at + 1500) : "";
  check("„Új terv a lead adataival” · 5 apartman · 2 saját kép · elkészült · link", box.includes("Új terv a lead adataival") && box.includes("5 apartman") && box.includes("2 saját kép") && box.includes("elkészült") && box.includes("https://citoviso.example/p/tok-e2e-owner-plan"), box.slice(0, 600));

  // --shot: the reply panel with the console's own CSS (390px + desktop) → assets/Temp/ui-owner-plan-*.png (look at them).
  if (process.argv.includes("--shot")) {
    const { writeFileSync } = await import("node:fs");
    const { chromium } = await import("playwright-core");
    const { config } = await import("../src/config.js");
    const css = ["citui.css", "citui-console.css"].map((f) => `<link rel="stylesheet" href="file://${path.resolve("public/assets/ui", f)}">`).join("");
    const file = path.resolve(`assets/Temp/ui-owner-plan-${SCOPE}.html`);
    // the stuck render too: one panel ready, one „elakadt”
    const failReply = (await db.selectFrom("outreach_reply").select("id").where("lead_id", "=", failLead).executeTakeFirstOrThrow()).id;
    const hFail = repliesBlockHtml(await getRepliesBlock(100), { filter: "all", reply: failReply }, "hu");
    // only the box (the panel around it opens by script on the real console)
    const boxOf = (h: string, id: string): string => {
      const a = h.indexOf(`<div class="con-rep__sug is-solid" data-rep-owner="${id}"`);
      const v = h.indexOf("data-rep-view=", a);
      return a < 0 ? "" : h.slice(a, h.lastIndexOf("<", v));
    };
    writeFileSync(file, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">${css}<body class="con"><main style="padding:16px;max-width:760px">${boxOf(html, r1.id)}<div style="height:16px"></div>${boxOf(hFail, failReply)}</main></body>`);
    const browser = await chromium.launch({ executablePath: config.chromiumPath });
    const errs: string[] = [];
    for (const [tag, width] of [["mobile", 390], ["desktop", 1280]] as const) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on("pageerror", (e) => errs.push(e.message));
      await page.goto(`file://${file}`);
      const boxes = page.locator("[data-rep-owner]");
      for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).screenshot({ path: `assets/Temp/ui-owner-plan-${SCOPE}-${tag}-${i}.png` });
      await page.close();
    }
    await browser.close();
    check("--shot: JS-hiba 0", errs.length === 0, errs.join("; "));
  }

  console.log("⑦b a saját levélképünk nem lesz a lead képe (brief sajat-kep-visszajon 12-28)");
  {
    const own = await import("../src/replies/ownLetterImage.js");
    const { dHashFromBuffer } = await import("../src/generator/photoHash.js");
    const { curateMockPhotos } = await import("../src/generator/photoCurate.js");
    // the plan's raw opening photo, and the shot of the page it opens (dark overlay + the title over it), as heroShot makes it
    const photo = await jpeg(1600, 1000, 5);
    const title = `<svg width="1216" height="760"><rect width="1216" height="760" fill="#000" fill-opacity="0.45"/><rect y="0" width="1216" height="40" fill="#123"/><text x="60" y="330" font-size="96" font-family="serif" fill="#fff">VILLA E2E PANZIÓ</text><text x="60" y="440" font-size="96" font-family="serif" fill="#9bc">PIHENÉS</text><rect x="60" y="560" width="300" height="60" fill="#2a6f7f"/></svg>`;
    const shot = await sharp(photo).resize(1216, 760, { fit: "cover" }).composite([{ input: Buffer.from(title) }]).png().toBuffer();
    const shotName = `${art}-1794898103-v5.png`;
    const shotFile = path.resolve("sites/_outreach-shots", shotName);
    const { mkdirSync, writeFileSync, existsSync, unlinkSync } = await import("node:fs");
    mkdirSync(path.dirname(shotFile), { recursive: true });
    writeFileSync(shotFile, shot);
    try {
      check("fájlnév-minta: <uuid>-<ts>-v<n>.png → saját", own.ownLetterNameWhy(shotName) !== null && own.ownLetterNameWhy("x/" + `${art}-1794898103-v9.card.jpg`) !== null);
      check("fájlnév: a link kódja.jpg → saját; IMG_0001.jpg → nem", own.ownLetterNameWhy("tok-e2e-owner-plan.jpg", ["tok-e2e-owner-plan"]) !== null && own.ownLetterNameWhy("IMG_0001.jpg", ["tok-e2e-owner-plan"]) === null);
      const r3 = await reply(leadId, "Köszönjük, érdekel!\n\n> idézett levél", "outreach", "Re: terv");
      const n0 = (await db.selectFrom("lead_owner_photo").select("id").where("lead_id", "=", leadId).execute()).length;
      const a1 = await op.addOwnerPhoto({ replyKey: r3.source_key, name: shotName, data: shot });
      check("az idézett levélkép (saját fájlnév) → nem a lead képe", !a1.ok && /own letter/.test(a1.reason ?? ""), JSON.stringify(a1));
      const a2 = await op.addOwnerPhoto({ replyKey: r3.source_key, name: "image003.png", data: shot });
      check("átnevezve, bájtra azonos (Outlook „image003.png”) → nem a lead képe", !a2.ok && /bájtra/.test(a2.reason ?? ""), JSON.stringify(a2));
      const outlook = await sharp(shot).resize(840, 525).jpeg({ quality: 70 }).toBuffer();
      const a3 = await op.addOwnerPhoto({ replyKey: r3.source_key, name: "image002.jpg", data: outlook });
      check("újrakódolva, átméretezve (Outlook „image002.jpg”) → nem a lead képe", !a3.ok && /képpontra/.test(a3.reason ?? ""), JSON.stringify(a3));
      const a4 = await op.addOwnerPhoto({ replyKey: r3.source_key, name: "IMG_2001.jpg", data: photo });
      check("a terv nyitóképének NYERS fotója (felirat nélkül) → a lead képe marad", a4.ok, JSON.stringify(a4));
      const n1 = (await db.selectFrom("lead_owner_photo").select("id").where("lead_id", "=", leadId).execute()).length;
      check("3 levélkép kimaradt, 1 valódi kép bekerült", n1 === n0 + 1, `${n0} → ${n1}`);
      // the rows an older server stored: taken off, the plan due again
      const { getAssetStore } = await import("../src/tenant/assetStore.js");
      const old1 = await getAssetStore().save(leadId, "jpg", await sharp(shot).resize(608, 380).jpeg().toBuffer());
      const old2 = await getAssetStore().save(leadId, "jpg", outlook);
      const shaOf = (b: Buffer) => createHash("sha256").update(b).digest("hex");
      await db.insertInto("lead_owner_photo").values([
        { lead_id: leadId, reply_id: r3.id, unit_no: null, file: old1.url, sha256: shaOf(shot), original_name: shotName, width: 608, height: 380 },
        { lead_id: leadId, reply_id: r3.id, unit_no: null, file: old2.url, sha256: shaOf(outlook), original_name: "image002.jpg", width: 840, height: 525 },
      ] as never).execute();
      await db.updateTable("lead_owner_plan").set({ rendered_at: new Date() } as never).where("lead_id", "=", leadId).execute();
      // the plan an older render made: the screenshot opens it (as on prod)
      const before = op.withOwnerPlan(siteData as never, (await op.ownerPlanOf(leadId))!);
      const d = await op.dropOwnLetterPhotos();
      check("a régi szerver tárolta 2 levélkép levéve, a terv újra esedékes", d.dropped === 2 && d.plans === 1 && (await op.ownerPlanStatus(leadId))?.state === "waiting", JSON.stringify(d));
      check("…a fájljuk is törölve", !existsSync(path.resolve("sites", old1.url.slice("/uploads/".length).replace("/", "/uploads/"))) && !existsSync(path.resolve("sites", old2.url.slice("/uploads/".length).replace("/", "/uploads/"))));
      check("újra futtatva semmit nem vesz le (a valódi képek maradnak)", (await op.dropOwnLetterPhotos()).dropped === 0);
      const after = op.withOwnerPlan(before, (await op.ownerPlanOf(leadId))!);
      const gone = [old1.url, old2.url].map((u) => `https://citoviso.example${u}`);
      check("az előző renderben bent maradt levélkép a lapról is lekerül", before.photos.some((p) => gone.includes(p.url)) && !after.photos.some((p) => gone.includes(p.url)), after.photos.map((p) => p.url).join(" "));
      // THE HERO PICKER: a plan whose first photo is our letter picture opens on the next candidate
      const up = await getAssetStore().save(leadId, "jpg", outlook);
      const upUrl = `https://citoviso.example${up.url}`;
      const marked = await own.ownLetterPhotoUrls(leadId, [
        { url: upUrl, dhash: await dHashFromBuffer(outlook) },
        { url: `https://citoviso.example/uploads/${leadId}/nincs.jpg`, dhash: await dHashFromBuffer(photo) },
      ]);
      check("nyitókép-választó: a levélkép-másolat kiesik, a nyers fotó nem", marked.has(upUrl) && marked.size === 1, JSON.stringify([...marked]));
      const c = await curateMockPhotos([{ url: upUrl }], { leadId }).catch((e) => (console.log(`    (curate: ${(e as Error).message})`), null));
      check("curateMockPhotos: a levélkép nem nyitja a lapot, nem kap helyet", c !== null && !c.photos.some((p) => p.url === upUrl), JSON.stringify(c?.photos.map((p) => p.url)));
      await getAssetStore().remove(leadId, up.url);
    } finally {
      if (existsSync(shotFile)) unlinkSync(shotFile);
    }
  }

  console.log("⑧ a gyűjtő MIME-bejárása");
  // a real photo is noisy (a flat test card compresses below the logo bar)
  const noise = Buffer.alloc(600 * 400 * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
  const photo = await sharp(noise, { raw: { width: 600, height: 400, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
  const logo = Buffer.alloc(3000, 1);
  const mail = [
    "From: Tulaj <tulaj@e2e.hu>",
    "Subject: =?utf-8?Q?K=C3=A9pek?=",
    'Content-Type: multipart/mixed; boundary="XX"',
    "",
    "--XX",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Küldöm a képeket.",
    "--XX",
    'Content-Type: image/jpeg; name="Apartman 2.jpg"',
    "Content-Transfer-Encoding: base64",
    'Content-Disposition: attachment; filename="Apartman 2.jpg"',
    "",
    photo.toString("base64").replace(/(.{76})/g, "$1\r\n"),
    "--XX",
    "Content-Type: image/png",
    "Content-Transfer-Encoding: base64",
    "Content-Disposition: inline",
    "",
    logo.toString("base64"),
    "--XX--",
    "",
  ].join("\r\n");
  const imgs = mailImages(Buffer.from(mail, "latin1"));
  check("1 kép (a csatolt fotó), a logó kimarad", imgs.length === 1 && imgs[0]!.name === "Apartman 2.jpg" && imgs[0]!.data.equals(photo), JSON.stringify(imgs.map((i) => [i.name, i.data.length])));
} catch (err) {
  fails++;
  console.error(err);
} finally {
  for (const d of new Set(stored)) rmSync(d, { recursive: true, force: true });
  await db.destroy();
}
console.log(fails ? `\n✗ ${fails} hiba` : "\n✓ minden pont zöld");
process.exit(fails ? 1 : 0);
