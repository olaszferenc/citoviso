// HR APPROVAL CHAIN (2026-11-27) — the waiting rows reach the owner's page or are set aside WITH a reason, in a
// SCRATCH database (never the shared dev DB, never production). Nothing is sent, nothing is rendered: the render
// gate's verdicts are seeded as cached verdicts on real files, so the step's note rules are measured exactly.
//
//   ① the photo count: a lead whose „≥5 own photos” came only from material.websiteImages (the site assessment's
//      image count) is a <5 lead now; a mock that SHOWS ≥5 own photos passes the photo rule whatever the count;
//   ② re-plan (mockRefresh.replanUnfitQueue): A · a lead holding ≥5 photos whose plan shows fewer, B · a lead with
//      fewer whose plan carries no town pick → the lead's plans are taken back (rejected, undo data in
//      lead.raw.replan), the row waits with REPLAN_NOTE; a re-planned lead whose NEW plan fails again is set aside
//      (PHOTO_SETASIDE_PREFIX) and not re-planned twice; a fit row, an old-generator plan, a town-pick plan untouched;
//   ③ re-gate (mockRefresh.regateStaleQueue): a plan FAILED on its current file → the row is set aside with the
//      gate's reason (GATE_HOLD_PREFIX); both plans passed on a set-aside row → back to QA_WAIT_NOTE and on the
//      owner's page; a verdict of an OLDER file (refreshed since) is not current — the row stays off the page;
//      countries take turns (FAIR_ORDER): with 3 old HU rows and 1 new HR row and a batch of 2 rows, the HR row is judged.
//
//   ⑤ the Maps gallery gate (ADR-0518): a lead the gallery has to read waits off the page until its read is stamped;
//      a plan made before ≥5 gallery photos is re-planned (even a photo-rule pass, an exhausted row, a once re-planned
//      lead) and the page waits for the new one; a stale heartbeat opens the gate and alerts the house once.
//
//   npx tsx scripts/approval-chain-e2e.mts
import { readFileSync } from "node:fs";
import pg from "pg";
import { execFileSync } from "node:child_process";
import { registerScratchDrop, scratchDbName, sweepStaleScratchDbs } from "./lib/scratch-db.mts";

const SCRATCH_BASE = "citoviso_apchain_e2e";
const SCRATCH = scratchDbName(SCRATCH_BASE);
const PG = { host: process.env.PGHOST ?? "/tmp", port: Number(process.env.PGPORT ?? 5433), user: process.env.PGUSER ?? "postgres" };
process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.I18N_BOOT_TOPUP = "0";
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

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) return realFetch(input, init);
  return new Response("blocked by approval-chain-e2e fence", { status: 599 });
}) as typeof fetch;

const { mkdtempSync, writeFileSync, statSync, utimesSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { refreshCountries } = await import("../src/country.js");
const { RENDER_GATE_VERSION } = await import("../src/outreach/mockRenderGate.js");
const { MOCK_HEROFIX_STAMP, DISPATCH_PHOTOS_OK_SQL, LEAD_OWN_PHOTOS_SQL } = await import("../src/outreach/mockPhotoGate.js");
const { APPROVAL_PENDING_NOTE, GATE_HOLD_PREFIX, PHOTO_SETASIDE_PREFIX, QA_WAIT_NOTE, REPLAN_NOTE } = await import("../src/outreach/mockQaReview.js");
const { replanUnfitQueue, regateStaleQueue, FAIR_ORDER, PAGE_FIRST_ORDER, OFFER_PROGRESS_SQL, gateBacklogOver, pageRejudgePending } = await import("../src/generator/mockRefresh.js");
const { listPendingApprovals } = await import("../src/console/approvalQueue.js");
const { photoKindAvailable } = await import("../src/media/photoKind.js");
const { createFixtureParent } = await import("./lib/fixture-parent.mts");

let fails = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) fails++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
}

// Both countries open the <N branch with the town pick (the prod rows' dispatch_photo_mode, 0155).
await refreshCountries();
const rows = await db.selectFrom("country").select("iso2").where("iso2", "in", ["HU", "HR"]).execute();
const cc2 = rows.some((r) => r.iso2 === "HR") ? "HR" : "HU";
await db.updateTable("country").set({ dispatch_photo_mode: "own_town", dispatch_min_own_photos: 5 } as never).where("iso2", "in", ["HU", "HR"]).execute();
await refreshCountries();

const parent = await createFixtureParent(db as never, "apchain");
const stamp = Date.now().toString(36);
const dir = mkdtempSync(`${tmpdir()}/apchain-`);
const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://example.invalid/${i}.jpg`, provenance: "portal" }));

async function lead(name: string, cc: string, material: Record<string, number>, extra: Record<string, unknown> = {}): Promise<string> {
  const r = await db
    .insertInto("lead")
    .values({ scrape_run_id: parent.runId, name: `${name} ${stamp}`, qualification: "no_site", raw: { country: cc, email: "info@x.example", material, ...extra } } as never)
    .returning("id")
    .executeTakeFirstOrThrow();
  return r.id;
}
type Verdict = "pass" | "fail" | null;
async function plan(leadId: string, o: { template: string; photos: number; town?: boolean; generatedAt?: Date; verdict?: Verdict; staleFile?: boolean }): Promise<string> {
  const file = `${dir}/${leadId}-${o.template}.html`;
  writeFileSync(file, `<!doctype html><title>e2e</title><a href="mailto:info@x.example">info@x.example</a>`); // the contact block carries the letter's address (pageTextFindings)
  const mtime = Math.floor(statSync(file).mtimeMs / 1000);
  const inputs: Record<string, unknown> = {
    recipe: { template: o.template },
    terhatasAt: MOCK_HEROFIX_STAMP,
    review: { verdict: "pass", note: "MEHET (egylépéses): e2e" },
    siteData: { photos: photos(o.photos), ...(o.town ? { townPhoto: { url: "https://example.invalid/town.jpg" } } : {}) },
    ...(o.verdict
      ? {
          renderGate: {
            version: RENDER_GATE_VERSION,
            mtime: o.staleFile ? mtime - 600 : mtime,
            at: new Date().toISOString(),
            verdict: o.verdict,
            slots: 6,
            findings: o.verdict === "fail" ? [{ code: "repeat", detail: "ugyanaz a kép kétszer: a.jpg" }] : [],
          },
        }
      : {}),
  };
  const r = await db
    .insertInto("mock_artifact")
    .values({ lead_id: leadId, status: "approved", path: file, generated_at: o.generatedAt ?? new Date(), inputs } as never)
    .returning("id")
    .executeTakeFirstOrThrow();
  return r.id;
}
async function row(leadId: string, mainId: string, note = APPROVAL_PENDING_NOTE, queuedAt = new Date()): Promise<void> {
  await db.insertInto("outreach_dispatch").values({ lead_id: leadId, artifact_id: mainId, queued_by: "e2e", status: "held", note, queued_at: queuedAt } as never).execute();
}
const noteOf = async (leadId: string) => (await db.selectFrom("outreach_dispatch").select("note").where("lead_id", "=", leadId).executeTakeFirst())?.note ?? "";
const statusesOf = async (leadId: string) => (await db.selectFrom("mock_artifact").select("status").where("lead_id", "=", leadId).execute()).map((m) => m.status);
const photosOk = async (mockId: string) =>
  (await db.selectFrom("mock_artifact as a").innerJoin("lead as l", "l.id", "a.lead_id").select(sql<boolean>`${DISPATCH_PHOTOS_OK_SQL}`.as("ok")).where("a.id", "=", mockId).executeTakeFirst())?.ok === true;

// ── ① the photo count ─────────────────────────────────────────────────────────────────────
console.log("① fotószám");
const phantom = await lead("Fantom Apartman", cc2, { placesPhotos: 0, portalPhotos: 0, websiteImages: 21 });
const phantomMain = await plan(phantom, { template: "wordmark-grow", photos: 0 });
await row(phantom, phantomMain);
const shows = await lead("Mutatós Vila", cc2, { placesPhotos: 0, portalPhotos: 3, websiteImages: 10 });
const showsMain = await plan(shows, { template: "parallax", photos: 6 });
// Since the BASE HERO (ADR-0519, 11-29) a photo-less, town-less plan passes the photo rule ONLY with inputs.baseHero — the
// mark of a plan that walked the whole ladder; this one never tried the town route (the lead was counted „≥5” at plan time).
const ownCount = async (leadId: string) =>
  Number((await db.selectFrom("lead as l").select(sql<number>`${LEAD_OWN_PHOTOS_SQL}`.as("n")).where("l.id", "=", leadId).executeTakeFirst())?.n ?? -1);
check("csak websiteImages miatti „≥5 saját kép”: a lead <5-ös (a honlap képszáma nem számít), a kép nélküli, alap hős jel nélküli mockja nem megy át a fotószabályon", (await ownCount(phantom)) === 0 && !(await photosOk(phantomMain)));
check("a mock 6 saját képet mutat, településkép nélkül → átmegy, bármit mond a lead tárolt száma (3)", await photosOk(showsMain));
{
  // HR tölcsér (11-29): the retry's town-hero way — the own photos stay, the town's judged picture opens the page
  const { TOWN_HERO_FALLBACK } = await import("../src/outreach/mockPhotoGate.js");
  const { TOWN_PICK_THRESHOLD, TOWN_PICK_VERSION } = await import("../src/media/townPick.js");
  const fbLead = await lead("Városképes Nyitás", cc2, { placesPhotos: 0, portalPhotos: 12 });
  const fbMain = await plan(fbLead, { template: "parallax", photos: 8 });
  const setTown = (t: Record<string, unknown>) => db.updateTable("mock_artifact").set({ inputs: sql`jsonb_set(inputs, '{siteData,townPhoto}', ${JSON.stringify(t)}::jsonb)` as never }).where("id", "=", fbMain).execute();
  const pick = { version: TOWN_PICK_VERSION, threshold: TOWN_PICK_THRESHOLD, tier: "town" };
  await setTown({ url: "https://example.invalid/town.jpg", pick });
  // ADR-0546 (12-02): over ≥ min own photos only the „own photos failed as the hero” ways put a town hero (the retry, the
  // opening bar); the own photos are on the page, so the mark is no longer required (the Zsejka rule is the photo-less page)
  check("≥5 saját kép + mai bélyegű településkép-nyitókép jelölés nélkül is átmegy (nyitókép-mérce útja; a saját képek a lapon)", await photosOk(fbMain));
  await setTown({ url: "https://example.invalid/town.jpg", pick, fallback: TOWN_HERO_FALLBACK });
  check("≥5 saját kép + az újrapróba településképes nyitóképe (fallback, mai választó-bélyeg) → átmegy", await photosOk(fbMain));
  await setTown({ url: "https://example.invalid/town.jpg", pick: { ...pick, version: -1 }, fallback: TOWN_HERO_FALLBACK });
  check("…de régi választó-bélyeggel nem (a frissítés újraválaszt)", !(await photosOk(fbMain)));
  await db.updateTable("country").set({ dispatch_photo_mode: "own" } as never).where("iso2", "=", cc2).execute();
  await setTown({ url: "https://example.invalid/town.jpg", pick, fallback: TOWN_HERO_FALLBACK });
  check("…és nem, ha az ország kapcsolója zárva (dispatch_photo_mode = own)", !(await photosOk(fbMain)));
  await db.updateTable("country").set({ dispatch_photo_mode: "own_town" } as never).where("iso2", "=", cc2).execute();
  await db.updateTable("mock_artifact").set({ status: "rejected" } as never).where("id", "=", fbMain).execute();
}

// ── ② re-plan ─────────────────────────────────────────────────────────────────────────────
console.log("② újratervezés");
const late = await lead("Késő Képes Ház", cc2, { placesPhotos: 0, portalPhotos: 40, websiteImages: 10 }, { portalProfiles: [{ url: "https://late.example/", fetchedAt: "2099-01-01T00:00:00Z", photos: [] }] });
const lateMain = await plan(late, { template: "wordmark-grow", photos: 0 });
await row(late, lateMain);
const curated = await lead("Kurált Ház", cc2, { placesPhotos: 0, portalPhotos: 9 });
const curatedMain = await plan(curated, { template: "parallax", photos: 3 });
await row(curated, curatedMain);
const townLate = await lead("Településképes Ház", cc2, { placesPhotos: 0, portalPhotos: 12 });
const townLateMain = await plan(townLate, { template: "parallax", photos: 2, town: true });
await plan(townLate, { template: "gate-opening", photos: 2, town: true });
await row(townLate, townLateMain);
const fit = await lead("Rendben Panzió", cc2, { placesPhotos: 8 });
const fitMain = await plan(fit, { template: "parallax", photos: 8 });
await row(fit, fitMain);
const old = await lead("Régi Generátoros", cc2, { portalPhotos: 20 });
const oldMain = await plan(old, { template: "wordmark-grow", photos: 0, generatedAt: new Date("2026-11-10T10:00:00Z") });
await row(old, oldMain);
// re-planned once on the OWN way (before the measured count existed), its new plan shows 1: the town way is next
const again = await lead("Másodszor Településképpel", cc2, { portalPhotos: 9 }, { replan: { at: "2026-11-27T06:00:00Z", reason: "e2e" } });
await plan(again, { template: "wordmark-grow", photos: 0, generatedAt: new Date("2026-11-27T05:00:00Z") }).then((id) => db.updateTable("mock_artifact").set({ status: "rejected" }).where("id", "=", id).execute());
const againMain = await plan(again, { template: "wordmark-grow", photos: 1, generatedAt: new Date("2026-11-27T07:00:00Z") });
await row(again, againMain);
// both ways tried, the newest plan still has neither → set aside with the reason
const tried = await lead("Mindkét Út Kipróbálva", cc2, { portalPhotos: 9 }, { replan: { at: "2026-11-27T06:00:00Z", routes: ["own", "town"], reason: "e2e" } });
const triedMain = await plan(tried, { template: "wordmark-grow", photos: 0, generatedAt: new Date("2026-11-27T07:00:00Z") });
await row(tried, triedMain);
// set aside yesterday-style („TARTVA (képkapu)” after the own way): revived on the town way
const legacy = await lead("Tegnap Félretett", cc2, { portalPhotos: 7 }, { replan: { at: "2026-11-27T06:00:00Z", reason: "e2e", final: "2026-11-27T08:00:00Z" } });
const legacyMain = await plan(legacy, { template: "parallax", photos: 2, generatedAt: new Date("2026-11-27T07:00:00Z") });
await row(legacy, legacyMain, `${PHOTO_SETASIDE_PREFIX} a lead 7 saját képe helyett a mockon 2 van (min. 5) — újratervezés után is; nem tervezzük újra`);
// set aside the same way, but its plan carries a town pick: measured < 5 → it IS the town way → back to the gate
const legacyTown = await lead("Tegnap Félretett Településképes", cc2, { portalPhotos: 8 }, { replan: { at: "2026-11-27T06:00:00Z", reason: "e2e", final: "2026-11-27T08:00:00Z" } });
const legacyTownMain = await plan(legacyTown, { template: "parallax", photos: 2, town: true, generatedAt: new Date("2026-11-27T07:00:00Z") });
await row(legacyTown, legacyTownMain, `${PHOTO_SETASIDE_PREFIX} a lead 8 saját képe helyett a mockon 2 és településkép van (min. 5) — újratervezés után is; nem tervezzük újra`);

const usableOf = async (id: string) => ((await db.selectFrom("lead").select("raw").where("id", "=", id).executeTakeFirstOrThrow()).raw as { material?: { usablePhotos?: { n?: number; stored?: number } } }).material?.usablePhotos;
const replanOf = async (id: string) => ((await db.selectFrom("lead").select("raw").where("id", "=", id).executeTakeFirstOrThrow()).raw as { replan?: { route?: string; routes?: string[]; reason?: string; rejectedMocks?: string[]; note?: string; final?: string } }).replan;
const p = await replanUnfitQueue();
check("újratervezés: késői kép (saját út), kurált + fantom + egyszer-tervezett + tegnap félretett (településképes út) = 5; mindkét út után 1 félre",
  p.replanned === 5 && p.setAside === 1, JSON.stringify(p));
check("A · a terv UTÁN beolvasott hirdetés (40 kép): saját úton újratervezve, nincs visszamérés (a terv nem mondhat róluk semmit)",
  (await statusesOf(late)).every((s) => s === "rejected") && (await noteOf(late)) === REPLAN_NOTE && (await replanOf(late))?.route === "own" && !(await usableOf(late)), JSON.stringify(await replanOf(late)));
const lr = await replanOf(late);
check("A · visszaállítási adat a lead.raw.replan-ben (ok, a visszavett mockok, a régi jegyzet)",
  !!lr?.reason?.includes("40") && lr?.rejectedMocks?.length === 1 && lr?.note === APPROVAL_PENDING_NOTE, JSON.stringify(lr));
check("MÉRT · 9 tárolt képből a mai terv 3-at mutat → a használható szám 3 (a tárolt 9-hez kötve), és a lead ELSŐRE a településképes útra megy",
  (await usableOf(curated))?.n === 3 && (await usableOf(curated))?.stored === 9 && (await replanOf(curated))?.route === "town" && (await noteOf(curated)) === REPLAN_NOTE,
  JSON.stringify({ u: await usableOf(curated), r: await replanOf(curated) }));
check("MÉRT · a településképes terv (12 tárolt, 2 használható): visszamérve, nem tervezzük újra (a településkép-ág az övé)",
  (await usableOf(townLate))?.n === 2 && (await statusesOf(townLate)).every((s) => s === "approved"));
check("B · a fantom (valójában 0 saját kép, nincs településkép) a településképes útra", (await noteOf(phantom)) === REPLAN_NOTE && (await replanOf(phantom))?.route === "town");
check("a rendben lévő sor érintetlen", (await noteOf(fit)) === APPROVAL_PENDING_NOTE && (await statusesOf(fit))[0] === "approved");
check("a régi generátoros terv érintetlen (nem ennek a szabálynak a dolga)", (await noteOf(old)) === APPROVAL_PENDING_NOTE);
check("a saját úton egyszer újratervezett, 1 képes lead most a településképes utat kapja (nem áll félre)",
  (await noteOf(again)) === REPLAN_NOTE && JSON.stringify((await replanOf(again))?.routes) === JSON.stringify(["own", "town"]), JSON.stringify(await replanOf(again)));
check("mindkét út kipróbálva, az új terv sem jó → TARTVA (képkapu) okkal, „településképes újratervezés után is”",
  (await noteOf(tried)).startsWith(PHOTO_SETASIDE_PREFIX) && (await noteOf(tried)).includes("településképes"), await noteOf(tried));
check("a tegnap félretett (csak saját úton tervezett) lead újra él a településképes úton, a „final” jelölő nélkül (a lánc leveszi a tried-listáról)",
  (await noteOf(legacy)) === REPLAN_NOTE && (await replanOf(legacy))?.route === "town" && !(await replanOf(legacy))?.final, JSON.stringify(await replanOf(legacy)));
check("a tegnap félretett, településképes tervű lead (mért 2 kép) visszakerül a gépi kapu felé, újratervezés nélkül",
  (await noteOf(legacyTown)) === QA_WAIT_NOTE && (await usableOf(legacyTown))?.n === 2 && p.released >= 1 && (await statusesOf(legacyTown)).every((s) => s === "approved"), `${await noteOf(legacyTown)} ${JSON.stringify(p)}`);
const again2 = await replanUnfitQueue();
check("második futás: semmi új (idempotens)", again2.replanned === 0 && again2.setAside === 0 && again2.released === 0, JSON.stringify(again2));

// ── ③ re-gate ─────────────────────────────────────────────────────────────────────────────
console.log("③ render-kapu a várakozó sorokon");
if (!photoKindAvailable()) {
  check("a kép-osztályozó modell elérhető (models/clip-vit-b32-vision-q8.onnx) — nélküle a lépés nem fut", false);
} else {
  const failing = await lead("Bukó Terv", cc2, { placesPhotos: 8 });
  const failMain = await plan(failing, { template: "parallax", photos: 8, verdict: "fail" });
  await plan(failing, { template: "gate-opening", photos: 8, verdict: "pass" });
  await row(failing, failMain, QA_WAIT_NOTE);
  const back = await lead("Visszatérő Terv", cc2, { placesPhotos: 8 });
  const backMain = await plan(back, { template: "parallax", photos: 8, verdict: "pass" });
  await plan(back, { template: "gate-opening", photos: 8, verdict: "pass" });
  await row(back, backMain, `${GATE_HOLD_PREFIX} fő terv: e2e — korábbi bukás`);
  const staleF = await lead("Frissített Terv", cc2, { placesPhotos: 8 });
  const staleMain = await plan(staleF, { template: "parallax", photos: 8, verdict: "pass", staleFile: true });
  await plan(staleF, { template: "gate-opening", photos: 8, verdict: "pass" });
  await row(staleF, staleMain, QA_WAIT_NOTE);
  // judged under budget 0 for renders: only the note rules run on current verdicts (limit 0 = no render)
  const waitPass = await lead("Kapura Váró Kész", cc2, { placesPhotos: 8 });
  const wpMain = await plan(waitPass, { template: "parallax", photos: 8, verdict: "pass" });
  await plan(waitPass, { template: "gate-opening", photos: 8, verdict: "pass" });
  await row(waitPass, wpMain, QA_WAIT_NOTE);
  const g = await regateStaleQueue(120_000, 0);
  check("„gépi kapura vár” sor, mindkét terve átment a jelenlegi fájlon → a jegyzet JÓVÁHAGYÁSRA VÁR (11-29: 32 HR sor a lapon volt, de „kapura várt”)",
    (await noteOf(waitPass)) === APPROVAL_PENDING_NOTE && g.relabeled >= 1, `${await noteOf(waitPass)} ${JSON.stringify(g)}`);
  check("egy RÉGEBBI fájl ítéletével váró sor jegyzete marad (nincs a lapon)", (await noteOf(staleF)) === QA_WAIT_NOTE, await noteOf(staleF));
  check("bukott fő terv (a jelenlegi fájlon) → a sor félretéve a kapu okával", (await noteOf(failing)).startsWith(`${GATE_HOLD_PREFIX} fő terv: ugyanaz a kép kétszer`), await noteOf(failing));
  // HR tölcsér (11-29): the note follows the verdict — the whole chain passed (approved main, both plans passed on their
  // current files) → the row says it is on the owner's page
  check("mindkét terv átment egy félretett soron → a tulaj lapjára (APPROVAL_PENDING_NOTE, a jegyzet követi az ítéletet)", (await noteOf(back)) === APPROVAL_PENDING_NOTE, await noteOf(back));
  check("a lépés visszaadja a félretételből visszatértek számát", g.released >= 1, JSON.stringify(g));
  const page = (await listPendingApprovals()).map((i) => i.leadId);
  check("…és a jóváhagyó lapon van", page.includes(back), page.join(","));
  check("a bukott sor nincs a lapon", !page.includes(failing));
  check("egy RÉGEBBI fájl ítélete (azóta frissült) nem jelenlegi: a sor nincs a lapon, és a lépés megítélendőnek látja",
    !page.includes(staleF) && g.left >= 1, JSON.stringify(g));

  // countries take turns: 3 old HU rows + 1 new HR row, every plan without a verdict; with room for 2 rows
  // the HR row is among them (by queue age alone it would be last)
  if (cc2 === "HR") {
    const hu: string[] = [];
    for (let i = 0; i < 3; i++) {
      const l = await lead(`Régi HU ${i}`, "HU", { placesPhotos: 8 });
      const m = await plan(l, { template: "parallax", photos: 8 });
      await plan(l, { template: "gate-opening", photos: 8 });
      await row(l, m, QA_WAIT_NOTE, new Date(Date.UTC(2026, 10, 1 + i)));
      hu.push(l);
    }
    const hr = await lead("Új HR", "HR", { placesPhotos: 8 });
    const hrMain = await plan(hr, { template: "parallax", photos: 8 });
    await plan(hr, { template: "gate-opening", photos: 8 });
    await row(hr, hrMain, QA_WAIT_NOTE, new Date());
    const seen: string[] = [];
    // the order the step walks (the step's own FAIR_ORDER), without rendering
    const order = await db
      .selectFrom("outreach_dispatch as d")
      .innerJoin("lead as l", "l.id", "d.lead_id")
      .select("d.lead_id as id")
      .where("d.lead_id", "in", [...hu, hr])
      .orderBy(FAIR_ORDER)
      .execute();
    seen.push(...order.slice(0, 2).map((o) => o.id));
    check("országok felváltva: 3 régi HU sor mellett az új HR sor a második helyen (a sor-kor szerint az utolsó lenne)", seen[1] === hr, seen.join(","));

    // after a rule-version / stamp bump: the HU row that WAS on the owner's page (both plans passed under an older
    // version) is judged first inside its country — before the older HU rows that never passed
    const wasOnPage = await lead("Lapon Volt HU", "HU", { placesPhotos: 8 });
    const wm = await plan(wasOnPage, { template: "parallax", photos: 8, verdict: "pass" });
    const wa = await plan(wasOnPage, { template: "gate-opening", photos: 8, verdict: "pass" });
    await db.updateTable("mock_artifact").set({ inputs: sql`jsonb_set(inputs, '{renderGate,version}', '1'::jsonb)` as never }).where("id", "in", [wm, wa]).execute();
    await row(wasOnPage, wm, QA_WAIT_NOTE, new Date());
    const order2 = await db
      .selectFrom("outreach_dispatch as d")
      .innerJoin("lead as l", "l.id", "d.lead_id")
      .select("d.lead_id as id")
      .where("d.lead_id", "in", [...hu, hr, wasOnPage])
      .orderBy(FAIR_ORDER)
      .execute();
    check("bélyeg- / verzió-emelés után a lapon volt sor (régi passz mindkét terven) az országa ELSŐ sora, a régebbi, soha át nem ment sorok előtt",
      order2.filter((o) => o.id !== hr)[0]?.id === wasOnPage, order2.map((o) => o.id.slice(0, 6)).join(","));

    // THE PAGE FIRST, THEN THE COUNTRIES' TURNS (coordinator 11-29): the gate's order — the row that was on the page, then
    // the half-done pairs (main passed, the second plan waits), the countries taking turns inside each tier, then the rest
    const halfHu = await lead("Félkész HU", "HU", { placesPhotos: 8 });
    const hhm = await plan(halfHu, { template: "parallax", photos: 8, verdict: "pass" });
    await plan(halfHu, { template: "gate-opening", photos: 8 });
    await row(halfHu, hhm, QA_WAIT_NOTE, new Date(Date.UTC(2026, 9, 1)));
    const halfHr = await lead("Félkész HR", "HR", { placesPhotos: 8 });
    const hrm = await plan(halfHr, { template: "parallax", photos: 8, verdict: "pass" });
    await plan(halfHr, { template: "gate-opening", photos: 8 });
    await row(halfHr, hrm, QA_WAIT_NOTE, new Date());
    const order3 = (
      await db
        .selectFrom("outreach_dispatch as d")
        .innerJoin("lead as l", "l.id", "d.lead_id")
        .select("d.lead_id as id")
        .where("d.lead_id", "in", [...hu, hr, wasOnPage, halfHu, halfHr])
        .orderBy(PAGE_FIRST_ORDER(OFFER_PROGRESS_SQL))
        .execute()
    ).map((o) => o.id);
    const at = (id: string) => order3.indexOf(id);
    check("kapu-sorrend: elöl a lapon volt sor, utána a két félkész pár (fő terv átment), csak aztán az új sorok",
      at(wasOnPage) === 0 && [1, 2].includes(at(halfHu)) && [1, 2].includes(at(halfHr)), order3.map((o) => o.slice(0, 6)).join(","));
    check("kapu-sorrend: a szinten belül az országok felváltva — a 3 régi HU sor mellett az új HR sor a következő kettő között",
      [3, 4].includes(at(hr)), order3.map((o) => o.slice(0, 6)).join(","));
    // the gate's own queue (the refresh brake): the waiting plans without a verdict on their current file
    const q = await gateBacklogOver(1_000_000);
    check("a kapu sora a verdikt nélküli terveket számolja (a félkész párok 2. terve is benne), és a fék-teszt a küszöb fölött megáll",
      q >= 2 && (await gateBacklogOver(1)) === 2, `sor ${q}`);
  }
}

// ④ the offers that were on the owner's page and wait for their new verdict (the old-stock regeneration yields to them)
console.log("④ lapon volt ajánlatok újraítélése");
{
  const before = await pageRejudgePending();
  const onPage = await lead("Lapon Volt Elavult", cc2, { placesPhotos: 8 });
  const om = await plan(onPage, { template: "parallax", photos: 8, verdict: "pass" });
  const oa = await plan(onPage, { template: "gate-opening", photos: 8, verdict: "pass" });
  await row(onPage, om, QA_WAIT_NOTE);
  check("két passzos, mai verziójú terv: nem vár újraítélésre", (await pageRejudgePending()) === before, `${before} → ${await pageRejudgePending()}`);
  await db.updateTable("mock_artifact").set({ inputs: sql`jsonb_set(inputs, '{renderGate,version}', '1'::jsonb)` as never }).where("id", "=", oa).execute();
  check("verzió-emelés után (az egyik terv régi verziójú passz): újraítélésre vár → a régi állomány újragenerálása enged neki", (await pageRejudgePending()) === before + 1);
}

// ⑤ the Maps gallery gate of the owner's page (ADR-0518, coordinator 12-01): a lead the gallery has to read reaches the
// page only once its read is over — and with a plan made after the gallery's photos; the gate opens when the gallery is down.
console.log("⑤ Maps-galéria kapu");
{
  const { GALLERY_HEARTBEAT_KEY, GALLERY_STALE_HOURS, galleryFillTarget } = await import("../src/outreach/galleryGate.js");
  // the quota floor off (daily quota 0) while the gate itself is measured; the floor has its own case below
  const quota = async (n: number): Promise<void> => {
    await db.updateTable("country").set({ daily_quota: n } as never).where("iso2", "=", cc2).execute();
    await refreshCountries();
  };
  await quota(0);
  const { GATE_EXHAUSTED_PREFIX } = await import("../src/outreach/mockQaReview.js");
  const { runStallWatch } = await import("../src/console/stallWatch.js");
  const ftid = (i: number) => ({ sourceRefs: { magellan: `0x47${i}ab:0x5${i}cd` } });
  const pagePlan = async (leadId: string, photos: number, generatedAt?: Date): Promise<string> => {
    const m = await plan(leadId, { template: "parallax", photos, verdict: "pass", ...(generatedAt ? { generatedAt } : {}) });
    await plan(leadId, { template: "gate-opening", photos, verdict: "pass", ...(generatedAt ? { generatedAt } : {}) });
    return m;
  };
  const galleryAnswer = async (leadId: string, n: number, at: Date): Promise<void> => {
    await db.insertInto("lead_places_cache").values({ lead_id: leadId, result: JSON.stringify({ v: 1, via: "maps_gallery", match: { photoUrls: [] } }), fetched_at: at } as never).execute();
    await db.updateTable("lead").set({ raw: sql`jsonb_set(raw, '{material}', coalesce(raw->'material', '{}'::jsonb) || jsonb_build_object('placesPhotos', ${n}::int, 'placesPhotosAt', ${at.toISOString()}::text, 'galleryAt', ${at.toISOString()}::text, 'galleryResult', 'kep'))` as never }).where("id", "=", leadId).execute();
  };
  const heartbeat = async (at: Date | null): Promise<void> => {
    await db.deleteFrom("app_setting").where("key", "=", GALLERY_HEARTBEAT_KEY).execute();
    if (at) await db.insertInto("app_setting").values({ key: GALLERY_HEARTBEAT_KEY, value: at.toISOString(), updated_at: at } as never).execute();
  };
  const onPage = async () => (await listPendingApprovals()).map((i) => i.leadId);

  const unread = await lead("Galériára Váró", cc2, { placesPhotos: 8 }, ftid(1));
  await row(unread, await pagePlan(unread, 8));
  const noMaps = await lead("Térkép Nélküli", cc2, { placesPhotos: 8 });
  await row(noMaps, await pagePlan(noMaps, 8));
  const partnerOnly = await lead("Csak Partnerképes", cc2, { placesPhotos: 8 }, { ...ftid(2), material: { placesPhotos: 8, galleryAt: new Date().toISOString(), galleryResult: "csak_partner" } });
  await row(partnerOnly, await pagePlan(partnerOnly, 8));
  // the gallery's 14 photos came 1 h AFTER a plan that already passes the photo rule (8 listing photos on the mock)
  const planAt = new Date(Date.now() - 2 * 3_600_000);
  const lateGal = await lead("Késői Galériás", cc2, { portalPhotos: 8 }, ftid(3));
  const lateMain = await pagePlan(lateGal, 8, planAt);
  await row(lateGal, lateMain);
  await galleryAnswer(lateGal, 14, new Date(Date.now() - 3_600_000));
  // the owner approved the plan BEFORE the gallery's photos came: his Mehet stands, no re-plan (prod 12-03: 3 lost)
  const approvedGal = await lead("Jóváhagyott Galériás", cc2, { portalPhotos: 8 }, ftid(9));
  const approvedMain = await pagePlan(approvedGal, 8, planAt);
  await row(approvedGal, approvedMain);
  await db.updateTable("mock_artifact").set({ inputs: sql`inputs || jsonb_build_object('ownerApproval', jsonb_build_object('by', 'e2e', 'at', now()::text, 'mtime', (inputs->'renderGate'->>'mtime')::numeric))` as never }).where("id", "=", approvedMain).execute();
  await galleryAnswer(approvedGal, 14, new Date(Date.now() - 3_600_000));
  // the gallery's photos came after a plan the gate's re-tries gave up on
  const exhausted = await lead("Kimerült Galériás", cc2, { portalPhotos: 0 }, ftid(4));
  await row(exhausted, await plan(exhausted, { template: "parallax", photos: 0, town: true, generatedAt: planAt }), `${GATE_EXHAUSTED_PREFIX} e2e`);
  await galleryAnswer(exhausted, 9, new Date(Date.now() - 3_600_000));
  // re-planned once on the own way before the gallery: the gallery's photos are new evidence, the own way again
  const once = await lead("Egyszer Tervezett Galériás", cc2, { portalPhotos: 2 }, { ...ftid(5), replan: { at: new Date(Date.now() - 3 * 3_600_000).toISOString(), routes: ["own"], reason: "e2e" } });
  await row(once, await plan(once, { template: "parallax", photos: 2, generatedAt: planAt }));
  await galleryAnswer(once, 12, new Date(Date.now() - 3_600_000));
  // few gallery photos (3, below the minimum 5): the town-picture plan stays, the read is over
  const few = await lead("Kevés Galériás", cc2, { portalPhotos: 0 }, ftid(6));
  await row(few, await pagePlan(few, 8, planAt));
  await galleryAnswer(few, 3, new Date(Date.now() - 3_600_000));

  await heartbeat(null);
  let page = await onPage();
  check("nincs szívverés (a galéria sosem írt ide): nincs kapu, a nem olvasott lead is a lapon", page.includes(unread), page.join(","));
  await heartbeat(new Date());
  page = await onPage();
  check("élő galéria: a még nem olvasott (Maps-azonosítós) lead NINCS a lapon — vár, a sora érintetlen", !page.includes(unread) && (await noteOf(unread)) === APPROVAL_PENDING_NOTE);
  check("Maps-azonosító és pin nélküli lead: nem a galéria dolga, a lapon", page.includes(noMaps));
  check("lezárt olvasás (csak partnerkép): a lapon", page.includes(partnerOnly));
  check("a galéria a terv UTÁN ≥5 képet hozott: a régi terv nincs a lapon (akkor sem, ha a fotószabályon átmegy)", !page.includes(lateGal));
  check("a galéria a terv után 3 képet hozott (min. 5 alatt): az olvasás lezárt, a terv marad, a lapon", page.includes(few), page.join(","));
  const rp = await replanUnfitQueue();
  const rpOf = async (id: string) => ((await db.selectFrom("lead").select("raw").where("id", "=", id).executeTakeFirstOrThrow()).raw as { replan?: { route?: string; routes?: string[]; gallery?: string; reason?: string } }).replan;
  check("újratervezés: a fotószabályon átmenő, de a galéria előtti terv visszavéve (saját út, galéria-bélyeggel)",
    (await noteOf(lateGal)) === REPLAN_NOTE && (await statusesOf(lateGal)).every((st) => st === "rejected") && (await rpOf(lateGal))?.route === "own" && !!(await rpOf(lateGal))?.gallery,
    `${await noteOf(lateGal)} ${JSON.stringify(await rpOf(lateGal))} ${JSON.stringify(rp)}`);
  check("a tulaj által a galéria előtt jóváhagyott terv marad (nincs újratervezés, a Mehet nem vész el)",
    (await noteOf(approvedGal)) !== REPLAN_NOTE && (await statusesOf(approvedGal)).every((st) => st !== "rejected"), `${await noteOf(approvedGal)} ${JSON.stringify(await statusesOf(approvedGal))}`);
  check("újratervezés: a kimerült újrapróbájú sor a galéria-képekkel újra sorra kerül", (await noteOf(exhausted)) === REPLAN_NOTE, await noteOf(exhausted));
  check("újratervezés: a saját úton egyszer már tervezett lead a galéria-képekkel újra a saját utat kapja (nem áll félre)",
    (await noteOf(once)) === REPLAN_NOTE && (await rpOf(once))?.route === "own", `${await noteOf(once)} ${JSON.stringify(await rpOf(once))}`);
  check("a kevés galéria-képes lead terve érintetlen", (await noteOf(few)) === APPROVAL_PENDING_NOTE && (await statusesOf(few)).every((st) => st === "approved"));
  const rp2 = await replanUnfitQueue();
  check("második futás: semmi új (a galéria-írásonként egyszer)", rp2.replanned === 0 && rp2.setAside === 0, JSON.stringify(rp2));
  // the new plan after the gallery → on the page
  const fresh = await pagePlan(lateGal, 14);
  await db.updateTable("outreach_dispatch").set({ artifact_id: fresh, note: APPROVAL_PENDING_NOTE } as never).where("lead_id", "=", lateGal).execute();
  page = await onPage();
  check("a galéria után készült új terv a lapon", page.includes(lateGal), page.join(","));

  // THE QUOTA FLOOR (coordinator 12-01, „a kiküldés menjen, ne álljon”): the gate never takes a country's page under its
  // daily quota + 20 %: the best unread rows (page order: the oldest first) top it up, marked; a late plan never does.
  {
    const items = async () => (await listPendingApprovals()).filter((i) => i.country === cc2);
    const settled = (await items()).filter((i) => !i.galleryPending).length;
    const q = settled + 2;
    const target = galleryFillTarget(q);
    const need = target - settled;
    const base = Date.now() - 50 * 3_600_000;
    // a plan older than the gallery's ≥5 photos, the OLDEST row on the page: never a top-up (its re-plan is minutes away)
    const lateTop = await lead("Késői Nem Töltő", cc2, { portalPhotos: 0 }, ftid(7));
    await row(lateTop, await pagePlan(lateTop, 8, planAt), APPROVAL_PENDING_NOTE, new Date(base - 3_600_000));
    await galleryAnswer(lateTop, 11, new Date(Date.now() - 3_600_000));
    const extra: string[] = [];
    for (let i = 0; i < need + 1; i++) {
      const id = await lead(`Töltő ${i}`, cc2, { placesPhotos: 8 }, ftid(10 + i));
      await row(id, await pagePlan(id, 8), APPROVAL_PENDING_NOTE, new Date(base + i * 3_600_000));
      extra.push(id);
    }
    await quota(q);
    const got = await items();
    const pend = got.filter((i) => i.galleryPending).map((i) => i.leadId);
    // `unread` (queued at its creation, i.e. now) is younger than every Töltő row: the oldest `need` Töltő rows fill
    const want = extra.slice(0, need);
    check(`keret-alj: ${cc2} napi kerete ${q} → legalább ${target} sor (+20 %); ${settled} lezárt mellé a ${need} legrégebbi nem olvasott kerül, jelölve`,
      got.length === target && JSON.stringify(pend) === JSON.stringify(want), JSON.stringify({ n: got.length, pend, want }));
    check("keret-alj: a jelölés a lap sorában látszik („galéria még nem futott”)",
      (await listPendingApprovals()).filter((i) => want.includes(i.leadId)).every((i) => i.galleryPending) && !got.some((i) => !i.galleryPending && extra.includes(i.leadId)));
    check("keret-alj: a galéria előtti tervű (késői) sor akkor sem töltő, ha a legrégebbi", !got.some((i) => i.leadId === lateTop));
    check("keret-alj: a keret fölötti nem olvasott sor vár (nincs a lapon)", !got.some((i) => i.leadId === extra[need]) && !got.some((i) => i.leadId === unread));
    await quota(Math.max(0, settled - 1));
    check("keret-alj: ha a lezártak elérik a keretet (+20 %), nincs töltő", (await items()).every((i) => !i.galleryPending));
    // a top-up row the gallery reads with enough photos before the approval: its plan is taken back
    await quota(q);
    await galleryAnswer(want[0]!, 9, new Date());
    const rp3 = await replanUnfitQueue();
    check("keret-alj: a töltő sor terve, ha jóváhagyás előtt képek jönnek, újratervezésre megy (és lekerül a lapról)",
      (await noteOf(want[0]!)) === REPLAN_NOTE && !(await items()).some((i) => i.leadId === want[0]), `${await noteOf(want[0]!)} ${JSON.stringify(rp3)}`);
    for (const id of [lateTop, ...extra]) await db.updateTable("outreach_dispatch").set({ status: "cancelled" } as never).where("lead_id", "=", id).execute();
    await quota(0);
  }

  // the gallery stops writing: after GALLERY_STALE_HOURS the gate opens and the house hears it — once per stop
  await heartbeat(new Date(Date.now() - (GALLERY_STALE_HOURS + 1) * 3_600_000));
  page = await onPage();
  check(`a galéria ${GALLERY_STALE_HOURS} órája nem írt: a kapu nyit, a nem olvasott lead a meglévő tervvel a lapon`, page.includes(unread));
  const sent: string[] = [];
  const deps = { refreshPayment: async () => undefined, gateways: [] as string[], probeAnthropic: async () => null, alert: async (a: { subject: string }) => (sent.push(a.subject), true), registrarReady: async () => null, confirmLinkSeenSince: async () => true };
  const w1 = await runStallWatch(new Date(), deps as never);
  const w2 = await runStallWatch(new Date(), deps as never);
  check("a ház riasztást kap (egyszer a leállásonként)", w1.alerted.gallery === 1 && !w2.alerted.gallery && sent.some((x) => x.includes("Maps-galéria")), JSON.stringify({ w1, w2, sent }));
  await heartbeat(new Date());
  const w3 = await runStallWatch(new Date(), deps as never);
  check("élő szívverésnél nincs riasztás", !w3.alerted.gallery, JSON.stringify(w3));
  await heartbeat(null);
}


// ⑥ THE OWNER'S MEHET STANDS (coordinator 12-03): an approved plan counts as current whatever taste mark it carries
// (weak / barren hero, a stale town pick, a generator version) — no refresh, re-pick, regeneration or retry re-renders it;
// only a broken picture (deadPhotos) does. Prod 12-03: 48 approved plans re-rendered in 6 h, 61 rows back on the page.
console.log("⑥ a tulaj Mehet-je áll");
{
  const { MOCK_CURRENT_GENERATOR_SQL: CUR } = await import("../src/outreach/mockPhotoGate.js");
  const { TOWN_PICK_STALE_SQL, refreshMock } = await import("../src/generator/mockRefresh.js");
  const { secondPlanOf } = await import("../src/outreach/secondPlan.js");
  const { retryFailedPlan } = await import("../src/generator/chainSupply.js");
  const kept = await lead("Jóváhagyott Ízlésjeles", cc2, { portalPhotos: 8 });
  const main = await plan(kept, { template: "parallax", photos: 8, verdict: "fail", town: true });
  const alt = await plan(kept, { template: "gate-opening", photos: 8, verdict: "pass" });
  await row(kept, main);
  // the owner's yes on the file as it is (its mtime = the gate verdict's), or on an older file (stale: `shift` seconds off)
  const approve = async (id: string, extra: Record<string, unknown>, shift = 0) =>
    db.updateTable("mock_artifact").set({ inputs: sql`inputs || ${JSON.stringify(extra)}::jsonb || jsonb_build_object('ownerApproval', jsonb_build_object('by', 'e2e', 'at', now()::text, 'mtime', (inputs->'renderGate'->>'mtime')::numeric - ${shift}))` as never }).where("id", "=", id).execute();
  // taste marks: a weak hero and an old town pick on the main plan, a re-pick mark on the second, an old generator stamp
  await approve(main, { weakOwnHero: true, barrenHero: true, terhatasAt: "2000-01-01" });
  await approve(alt, { townRepickDue: true });
  const flags = async (id: string) =>
    (await sql<{ cur: boolean; stale: boolean }>`select ${CUR} as cur, coalesce(${TOWN_PICK_STALE_SQL}, false) as stale from mock_artifact a where a.id = ${id}`.execute(db)).rows[0]!;
  const f1 = await flags(main);
  check("jóváhagyott terv ízlés-jellel (gyenge/kopár hős, régi bélyeg, régi településkép): aktuális, nem frissítendő", f1.cur && !f1.stale, JSON.stringify(f1));
  const sp = await secondPlanOf(kept, main);
  check("a jóváhagyott 2. terv újraválasztás-jele nem viszi frissítésre", !!sp && sp.current && !sp.townRepickDue, JSON.stringify(sp));
  const mainRow = await db.selectFrom("mock_artifact").select(["id", "lead_id", "path", "inputs", "generated_at"]).where("id", "=", main).executeTakeFirstOrThrow();
  const refused = await refreshMock(mainRow).then(() => "", (e: Error) => e.message);
  check("refreshMock a jóváhagyott, törött kép nélküli tervet nem rendereli újra", /tulaj jóváhagyta/.test(refused), refused);
  const dispatchId = (await db.selectFrom("outreach_dispatch").select("id").where("lead_id", "=", kept).executeTakeFirstOrThrow()).id;
  const retry = await retryFailedPlan(dispatchId, main);
  check("a kapu-újrapróba a jóváhagyott tervet nem tervezi újra", /tulaj jóváhagyta/.test(retry), retry);
  // a STALE stamp (the file changed since the owner's yes — the plan is going back to him): every taste rule runs on it
  const staleLead = await lead("Elavult Jóváhagyású", cc2, { portalPhotos: 8 });
  const staleMain = await plan(staleLead, { template: "parallax", photos: 8, verdict: "pass", town: true });
  await plan(staleLead, { template: "gate-opening", photos: 8, verdict: "pass" });
  await row(staleLead, staleMain);
  await approve(staleMain, { weakOwnHero: true }, 600);
  const f3 = await flags(staleMain);
  check("elavult jóváhagyás (a fájl azóta változott): nem véd — ízlés-jellel nem aktuális, a településkép frissítendő", !f3.cur && f3.stale, JSON.stringify(f3));
  // a broken picture: the plan is no longer current — the refresh takes it
  await db.updateTable("mock_artifact").set({ inputs: sql`inputs || '{"deadPhotos": ["https://example.invalid/3.jpg"]}'::jsonb` as never }).where("id", "=", main).execute();
  const f2 = await flags(main);
  check("törött kép a jóváhagyott terven: már nem aktuális (a frissítés újrarendereli)", !f2.cur, JSON.stringify(f2));
}

// ⑦ ADR-0551 (owner 2026-12-03): a resend held for the owner's decision goes to the chain as a fresh offer, unless measured out
{
  const { releaseResendDecisionHolds } = await import("../src/outreach/autoDispatch.js");
  const HOLD = "TARTVA: újraküldés (Gmail-spam ablak e2e) — csak a tulaj külön döntésére (11-27)";
  const sentAt = new Date(Date.now() - 10 * 86400_000);
  const resendLead = async (name: string, o: { letter?: boolean; bounced?: boolean; view?: boolean; sentProspect?: boolean }) => {
    const id = await lead(name, cc2, { portalPhotos: 8 }, { email: `${name.replace(/\W/g, "").toLowerCase()}${stamp}@x.example` });
    const m = await plan(id, { template: "parallax", photos: 8 });
    await row(id, m, HOLD);
    const pr = await db.insertInto("prospect").values({ lead_id: id, token: `rs-${stamp}-${id.slice(0, 8)}`, contact_email: `${name.replace(/\W/g, "").toLowerCase()}${stamp}@x.example`, ...(o.sentProspect ? { status: "sent", created_at: sentAt } : {}) } as never).returning("id").executeTakeFirstOrThrow();
    if (o.letter !== false)
      await db.insertInto("cold_mail_log").values({ lead_id: id, prospect_id: pr.id, address_key: `k-${id}`, resend: false, sent_at: sentAt, bounced_at: o.bounced ? new Date(sentAt.getTime() + 60_000) : null } as never).execute();
    if (o.view) await db.insertInto("mock_view").values({ prospect_id: pr.id, started_at: new Date(sentAt.getTime() + 3600_000) } as never).execute();
    return id;
  };
  const clean = await resendLead("Spam Tiszta", {});
  const bounced = await resendLead("Spam Visszapattant", { bounced: true });
  const viewed = await resendLead("Spam Megnézte", { view: true });
  const noLetter = await resendLead("Spam Levél Nélkül", { letter: false });
  const preLog = await resendLead("Spam Napló Előtti", { letter: false, sentProspect: true });
  const r = await releaseResendDecisionHolds();
  check("újraküldés-tartás, a levél a napló előtti (prospect: sent): a láncba megy, és a levele a naplóba kerül", (await noteOf(preLog)) === QA_WAIT_NOTE
    && (await db.selectFrom("cold_mail_log").select("source").where("lead_id", "=", preLog).execute()).map((x) => x.source).join() === "backfill", await noteOf(preLog));
  check("újraküldés-tartás, kizárás nélkül: a láncba megy friss ajánlatként (gépi kapura vár)", (await noteOf(clean)) === QA_WAIT_NOTE, await noteOf(clean));
  check("újraküldés-tartás, visszapattant: kizárva okkal", /kizárva — visszapattant/.test(await noteOf(bounced)), await noteOf(bounced));
  check("újraküldés-tartás, a tervet megnyitotta: kizárva (látta, nem spam-eset)", /kizárva — megnyitotta/.test(await noteOf(viewed)), await noteOf(viewed));
  check("újraküldés-tartás, levél nélkül: kizárva", /kizárva — nincs kiküldött levele/.test(await noteOf(noLetter)), await noteOf(noLetter));
  // the twin hold is measured again (ADR-0551): no twin today → back to the chain; a real twin keeps it
  const { releaseStaleTwinHolds } = await import("../src/outreach/autoDispatch.js");
  const TWIN = "TARTVA iker: a közös kontaktra már ment megkeresés (e2e)";
  const shared = `iker${stamp}@x.example`;
  const contactedTwin = await lead("Iker Már Megkeresett", cc2, { portalPhotos: 8 }, { email: shared });
  await db.insertInto("prospect").values({ lead_id: contactedTwin, token: `tw-${stamp}`, contact_email: shared, email_sent_at: new Date() } as never).execute();
  const realTwin = await lead("Iker Valódi", cc2, { portalPhotos: 8 }, { email: shared });
  await row(realTwin, await plan(realTwin, { template: "parallax", photos: 8 }), TWIN);
  const staleTwin = await lead("Iker Elavult", cc2, { portalPhotos: 8 }, { email: `sajat${stamp}@x.example` });
  await row(staleTwin, await plan(staleTwin, { template: "parallax", photos: 8 }), TWIN);
  await releaseStaleTwinHolds();
  check("iker-tartás, ma nincs iker: vissza a láncba (gépi kapura vár)", (await noteOf(staleTwin)) === QA_WAIT_NOTE, await noteOf(staleTwin));
  check("iker-tartás, valódi iker: marad", (await noteOf(realTwin)) === TWIN, await noteOf(realTwin));
  // Production 2026-12-31 (276× in a day): a SAME-SITE twin (no shared contact) is a twin for the release too
  const SITE_TWIN = "TARTVA iker: ugyanerre a honlapra (e2e) már ment megkeresés (e2e)";
  const site = `http://iker${stamp}.example/`;
  const sentSite = await lead("Honlapos Már Megkeresett", cc2, { portalPhotos: 8 }, { email: `elso${stamp}@x.example`, website: `${site}a` });
  await db.insertInto("prospect").values({ lead_id: sentSite, token: `ts-${stamp}`, contact_email: `elso${stamp}@x.example`, email_sent_at: new Date() } as never).execute();
  const siteTwin = await lead("Honlapos Iker", cc2, { portalPhotos: 8 }, { email: `masik${stamp}@x.example`, website: `${site}b` });
  await row(siteTwin, await plan(siteTwin, { template: "parallax", photos: 8 }), SITE_TWIN);
  await releaseStaleTwinHolds();
  check("iker-tartás, ugyanaz a honlap (közös kontakt nélkül): a feloldó is ikernek látja, marad", (await noteOf(siteTwin)) === SITE_TWIN, await noteOf(siteTwin));
  // …and the site rule leaves a row the send claimed lately alone (sendHeldRecently)
  const { sendHeldRecently } = await import("../src/outreach/autoApprove.js");
  await db.updateTable("outreach_dispatch").set({ last_attempt_at: new Date() }).where("lead_id", "=", siteTwin).execute();
  await db.updateTable("outreach_dispatch").set({ last_attempt_at: new Date(Date.now() - 7 * 3600_000) }).where("lead_id", "=", realTwin).execute();
  const cool = await sendHeldRecently([siteTwin, realTwin, staleTwin]);
  check("automata jóváhagyás: a küldés által nemrég tartott sort nem veszi újra, a régebbit és a sosem próbáltat igen", cool.has(siteTwin) && !cool.has(realTwin) && !cool.has(staleTwin), [...cool].join());
  // the send's recipient: an unsent prospect's address the lead no longer carries gives way to the lead's own (dispatchRecipient)
  const { dispatchRecipient } = await import("../src/outreach/autoDispatch.js");
  const moved = await lead("Címcserés", cc2, { portalPhotos: 8 }, { email: `uj${stamp}@x.example` });
  const movedPlan = await plan(moved, { template: "parallax", photos: 8 });
  await db.insertInto("prospect").values({ lead_id: moved, token: `tm-${stamp}`, contact_email: `regi${stamp}@x.example`, mock_artifact_id: movedPlan } as never).execute();
  const rc = await dispatchRecipient(moved, movedPlan);
  const stored = (await db.selectFrom("prospect").select("contact_email").where("lead_id", "=", moved).executeTakeFirst())?.contact_email;
  check("címzett: a lead már nem viseli a régi címet → a lead mostani címe, a még ki nem ment prospect is átírva", rc.contactEmail === `uj${stamp}@x.example` && stored === `uj${stamp}@x.example`, `${rc.contactEmail} / ${stored}`);
  const kept = await lead("Választott Címes", cc2, { portalPhotos: 8 }, { email: `a${stamp}@x.example`, otherEmails: [`b${stamp}@x.example`] });
  const keptPlan = await plan(kept, { template: "parallax", photos: 8 });
  await db.insertInto("prospect").values({ lead_id: kept, token: `tk-${stamp}`, contact_email: `b${stamp}@x.example`, mock_artifact_id: keptPlan } as never).execute();
  check("címzett: a lead egyik mostani címe (a tulaj választása) marad", (await dispatchRecipient(kept, keptPlan)).contactEmail === `b${stamp}@x.example`);
  // ADR-0552: a row taken off the page at the owner's request gets the moment of the take-down, once; before it no plan counts
  const { stampTakedownHolds, takedownSince } = await import("../src/generator/mockRefresh.js");
  const TAKEN = "FŐKÉP: általános stock tájkép — a tulaj kérésére levéve a lapról (2026-12-02), újratervezésre vár";
  const taken = await lead("Levett Főképes", cc2, { portalPhotos: 8 });
  await row(taken, await plan(taken, { template: "parallax", photos: 8 }), TAKEN);
  check("levett sor: a bélyeg előtt nincs ideje (nem léphet a lapra)", takedownSince(TAKEN) === null && takedownSince(QA_WAIT_NOTE) === undefined);
  const stamped = await stampTakedownHolds();
  const n1 = await noteOf(taken);
  const at = takedownSince(n1);
  check("levett sor: a karbantartás egyszer időbélyeget tesz rá", stamped >= 1 && at instanceof Date && Math.abs(at.getTime() - Date.now()) < 120_000 && n1.startsWith(TAKEN), n1);
  await stampTakedownHolds();
  check("levett sor: a bélyeg nem íródik felül", (await noteOf(taken)) === n1, await noteOf(taken));
  const again = await releaseResendDecisionHolds();
  check("a kizárt sor nem kerül újra elő", again.released === 0 && again.excluded === 0 && r.released >= 1, JSON.stringify({ r, again }));
}

// ⑧ ADR-0562 (coordinator 12-04): the send's photo-rule VERSION refusal never vetoes the owner's Mehet on THIS file; a row held on
// one goes back on the send queue. Prod 12-04 09:56–10:08: 9 owner-approved plans stopped at the send after the town picker's
// version rose (v27) — the refresh and the re-plan rightly keep away from them, so nothing ever took them again.
console.log("⑧ fotószabály-verzió nem vétózza a tulaj Mehet-jét");
{
  const { releaseOwnerApprovedPhotoHolds, OWNER_YES_REQUEUE_NOTE } = await import("../src/outreach/autoDispatch.js");
  const held = "e-mail nem ment: a leadnek 0 saját képe van, és a mock nem az aktuális településkép-választással készült — újragenerálandó, így nem mehet ki · mobilüzenet nem indul: e-mail nélkül nem küldünk (tulaj 2026-11-20)";
  const yes = await lead("Mehetelt Régi Településképes", cc2, { portalPhotos: 0 });
  const yesPlan = await plan(yes, { template: "parallax", photos: 0, verdict: "pass", town: true });
  await row(yes, yesPlan, held);
  await db.updateTable("mock_artifact").set({ inputs: sql`inputs || jsonb_build_object('ownerApproval', jsonb_build_object('by', 'e2e', 'at', now()::text, 'mtime', (inputs->'renderGate'->>'mtime')::numeric))` as never }).where("id", "=", yesPlan).execute();
  const no = await lead("Nem Mehetelt Régi Településképes", cc2, { portalPhotos: 0 });
  const noPlan = await plan(no, { template: "parallax", photos: 0, verdict: "pass", town: true });
  await row(no, noPlan, held);
  const stale = await lead("Elavult Mehetű Régi Településképes", cc2, { portalPhotos: 0 });
  const stalePlan = await plan(stale, { template: "parallax", photos: 0, verdict: "pass", town: true });
  await row(stale, stalePlan, held);
  await db.updateTable("mock_artifact").set({ inputs: sql`inputs || jsonb_build_object('ownerApproval', jsonb_build_object('by', 'e2e', 'at', now()::text, 'mtime', (inputs->'renderGate'->>'mtime')::numeric - 600))` as never }).where("id", "=", stalePlan).execute();
  const n = await releaseOwnerApprovedPhotoHolds();
  const st = async (l: string) => (await db.selectFrom("outreach_dispatch").select(["status", "note"]).where("lead_id", "=", l).executeTakeFirstOrThrow());
  const [y, nn, sl] = [await st(yes), await st(no), await st(stale)];
  check("a tulaj Mehet-je ERRE a fájlra: a verzió miatt tartott sor vissza a sorba", y.status === "queued" && y.note === OWNER_YES_REQUEUE_NOTE, JSON.stringify(y));
  check("Mehet nélkül, vagy elavult (azóta változott fájlra szóló) Mehet-tel: marad tartva", nn.status === "held" && sl.status === "held" && n === 1, JSON.stringify({ nn, sl, n }));
  const sb = readFileSync(new URL("../src/outreach/sendBatch.ts", import.meta.url), "utf8");
  check("a küldés két fotószabály-ága a tulaj Mehet-jénél kimarad, a törött-kép ellenőrzés nem",
    (sb.match(/if \(p\.artifactId && !ownerYes\) \{/g) ?? []).length === 2 && /health\.broken/.test(sb) && !/ownerYes[^\n]*health\.broken/.test(sb));
}

await parent.drop();
await db.destroy();
console.log(fails ? `\n✗ ${fails} hiba` : "\n✓ minden ellenőrzés zöld");
process.exit(fails ? 1 : 0);
