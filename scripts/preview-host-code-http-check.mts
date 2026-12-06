// gate-runner: land-blocking — tartalmi kapu: a lead terve csak kóddal nyílik a címke-hoston (tulaj 2026-12-06, ADR-XXXX)
//
// ELŐNÉZETI HOST HTTP-ŐR (ADR-XXXX, az ADR-0330 ① felülírása).
//
// Tulaj, 2026-12-06: „aldomain.citoviso.com, mert mögötte egy kitalálhatatlan egyedi kód. Csak akkor
// működik az aldomain.citoviso.com, hogyha megrendeli az oldalt … Vagy hogyha próbázik."
//
// ÉLŐ MÉRÉS a valódi public és konzol szerveren (in-process, efemer port, saját fixtúra):
//   · csupasz `<címke>.citoviso.com/` (nem rendelt, nem próbázó)  → 404 „nem érhető el", noindex
//   · rossz kód `<címke>.citoviso.com/<rossz>`                     → UGYANAZ a lap, bájtra
//   · nem létező címke, `/` és kóddal                               → UGYANAZ a lap, bájtra
//   · MÁSIK lead kódja ezen a címkén                                → UGYANAZ a lap
//   · jó kód `<címke>.citoviso.com/<kód>`                           → 200, a terv (noindex)
//   · próbázó lead (élő site a címkén) csupasz hostja               → 200, az oldala
//   · rendelt lead (élő site a címkén) csupasz hostja               → 200, az oldala
//   · a rendelt lead régi kódos linkje                               → 200 (a konzol /p/ lapja)
// --table: a mérési táblázatot is kiírja (a koordinátornak).
//
// Usage: npx tsx scripts/preview-host-code-http-check.mts [--table]
process.env.CIT_SHOT = "1";
process.env.PUBLIC_PORT = "0";
process.env.CONSOLE_PORT = "0";
process.env.EMAIL_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.MMS_PROVIDER = "mock";
process.env.PAYMENT_GATEWAY = "mock";
process.env.REGISTRAR_PROVIDER = "mock";
process.env.DNS_PROVIDER = "mock";

import http from "node:http";
import { once } from "node:events";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

const TABLE = process.argv.includes("--table");
let failed = 0;
function check(label: string, ok: boolean, detail = ""): void {
  console.log(`  ${ok ? "✅" : "⛔"} ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
}

const { server: pub } = (await import("../src/server/public.js")) as { server: http.Server };
const { server: con } = (await import("../src/console/server.js")) as { server: http.Server };
const { db, pool } = await import("../src/db/client.js");
const { sql } = await import("kysely");
for (const s of [pub, con]) if (!s.listening) await once(s, "listening");
const portOf = (s: http.Server): number => (s.address() as { port: number }).port;
process.env.CONSOLE_PORT = String(portOf(con));

interface Reply { status: number; body: string; robots: string }
function get(host: string, p: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: portOf(pub), path: p, method: "GET", headers: { Host: host } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), robots: String(res.headers["x-robots-tag"] ?? "") }),
      );
    });
    req.on("error", reject);
    req.end();
  });
}

const { createFixtureParent } = await import("./lib/fixture-parent.mts");
const parent = await createFixtureParent(db as never, "pvcode");
const stamp = `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
const DIR = path.resolve(process.cwd(), "sites", `_pvcode-${stamp}`);
const MOCK = path.join(DIR, "mock.html");
const SITE = path.join(DIR, "site", "index.html");
const tok = (): string => randomBytes(18).toString("base64url");

async function lead(label: string, name: string): Promise<{ leadId: string; token: string }> {
  const l = await db
    .insertInto("lead")
    .values({ scrape_run_id: parent.runId, name, raw: sql`'{}'::jsonb`, preview_label: label } as never)
    .returning("id")
    .executeTakeFirstOrThrow();
  const art = await db
    .insertInto("mock_artifact")
    .values({ lead_id: l.id, path: MOCK, status: "approved", inputs: sql`'{}'::jsonb` } as never)
    .returning("id")
    .executeTakeFirstOrThrow();
  const token = tok();
  await db
    .insertInto("prospect")
    .values({ lead_id: l.id, token, mock_artifact_id: art.id, sent_at: new Date(), status: "sent" } as never)
    .execute();
  return { leadId: l.id, token };
}

async function liveSite(leadId: string, slug: string, name: string): Promise<string> {
  const t = await db.insertInto("tenant").values({ lead_id: leadId, display_name: name } as never).returning("id").executeTakeFirstOrThrow();
  await db
    .insertInto("site")
    .values({ tenant_id: t.id, slug, status: "live", path: SITE, preview_token: tok() } as never)
    .execute();
  return t.id;
}

const rows: string[][] = [];
try {
  await mkdir(path.dirname(SITE), { recursive: true });
  await writeFile(MOCK, `<!doctype html><html><head><title>pvcode terv</title></head><body><h1>PVCODE-TERV-${stamp}</h1></body></html>`);
  await writeFile(SITE, `<!doctype html><html><head><title>pvcode oldal</title></head><body><h1>PVCODE-OLDAL-${stamp}</h1></body></html>`);

  const plain = `pvcode${stamp}a`;
  const trialL = `pvcode${stamp}t`;
  const orderL = `pvcode${stamp}r`;
  const unknown = `pvcode${stamp}x`;
  const a = await lead(plain, "Pvcode Sima");
  const b = await lead(`pvcode${stamp}b`, "Pvcode Másik");
  const t = await lead(trialL, "Pvcode Próba");
  const r = await lead(orderL, "Pvcode Rendelt");
  const tTenant = await liveSite(t.leadId, trialL, "Pvcode Próba");
  await db
    .insertInto("free_trial")
    .values({
      lead_id: t.leadId, tenant_id: tTenant, contact_name: "Pvcode", contact_email: "pvcode@example.invalid",
      terms_accepted_at: new Date(), terms_text: "-", photo_rights_declared_at: new Date(), photo_rights_text: "-",
      trial_until: new Date(Date.now() + 14 * 86400_000),
    } as never)
    .execute();
  await liveSite(r.leadId, orderL, "Pvcode Rendelt");

  const H = (l: string): string => `${l}.citoviso.com`;
  const bare = await get(H(plain), "/");
  const wrong = await get(H(plain), `/${tok()}`);
  const other = await get(H(plain), `/${b.token}`);
  const unkBare = await get(H(unknown), "/");
  const unkCode = await get(H(unknown), `/${a.token}`);
  const good = await get(H(plain), `/${a.token}`);
  const goodE = await get(H(plain), `/${a.token}?e`);
  const trialBare = await get(H(trialL), "/");
  const orderBare = await get(H(orderL), "/");
  const orderCode = await get(H(orderL), `/${r.token}`);

  const unavailable = (x: Reply): boolean => x.status === 404 && x.body === bare.body && /noindex/.test(x.robots);
  check("csupasz host (nem rendelt, nem próbázó) → 404, noindex, nincs terv", bare.status === 404 && /noindex/.test(bare.robots) && !bare.body.includes("PVCODE-TERV"), `${bare.status} ${bare.robots}`);
  check("…a lap szövege „nem érhető el”", /nem érhető el/.test(bare.body));
  check("rossz kód → bájtra ugyanaz a lap", unavailable(wrong), `${wrong.status}`);
  check("másik lead kódja ezen a címkén → ugyanaz a lap", unavailable(other), `${other.status}`);
  check("nem létező címke, csupasz → ugyanaz a lap (nem árulja el, létezik-e a címke)", unavailable(unkBare), `${unkBare.status}`);
  check("nem létező címke, valódi kóddal → ugyanaz a lap", unavailable(unkCode), `${unkCode.status}`);
  check("jó kód → 200, a terv, noindex", good.status === 200 && good.body.includes(`PVCODE-TERV-${stamp}`) && /noindex/.test(good.robots), `${good.status} ${good.robots}`);
  check("jó kód csatornajellel (?e) → 200, a terv", goodE.status === 200 && goodE.body.includes(`PVCODE-TERV-${stamp}`), `${goodE.status}`);
  check("próbázó csupasz hostja → 200, az oldala", trialBare.status === 200 && trialBare.body.includes(`PVCODE-OLDAL-${stamp}`), `${trialBare.status}`);
  check("rendelt csupasz hostja → 200, az oldala", orderBare.status === 200 && orderBare.body.includes(`PVCODE-OLDAL-${stamp}`), `${orderBare.status}`);
  check("rendelt régi kódos linkje → 200 (a konzol /p/ lapja)", orderCode.status === 200, `${orderCode.status}`);

  const what = (x: Reply): string =>
    x.body.includes("PVCODE-TERV") ? "a terv" : x.body.includes("PVCODE-OLDAL") ? "az élő oldal" : x.body === bare.body ? "„nem érhető el” lap" : x.body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  rows.push(
    ["csupasz host, nem rendelt/nem próbázó", "/", String(bare.status), what(bare), bare.robots],
    ["rossz kód", "/<rossz kód>", String(wrong.status), what(wrong), wrong.robots],
    ["másik lead kódja", "/<más lead kódja>", String(other.status), what(other), other.robots],
    ["nem létező címke", "/", String(unkBare.status), what(unkBare), unkBare.robots],
    ["nem létező címke, valódi kóddal", "/<kód>", String(unkCode.status), what(unkCode), unkCode.robots],
    ["jó kód", "/<kód>", String(good.status), what(good), good.robots],
    ["jó kód + ?e", "/<kód>?e", String(goodE.status), what(goodE), goodE.robots],
    ["próbázó, csupasz host", "/", String(trialBare.status), what(trialBare), trialBare.robots || "—"],
    ["rendelt, csupasz host", "/", String(orderBare.status), what(orderBare), orderBare.robots || "—"],
    ["rendelt, régi kódos link", "/<kód>", String(orderCode.status), what(orderCode), orderCode.robots],
  );
} finally {
  await parent.drop();
  await rm(DIR, { recursive: true, force: true });
  pub.close();
  con.close();
  await pool.end();
}

if (TABLE) {
  console.log("\n| eset | út | HTTP | mit mutat | x-robots-tag |\n|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.join(" | ")} |`);
}
console.log(failed ? `\n⛔ preview-host-code-http-check: ${failed} bukás` : "\n✅ preview-host-code-http-check: a terv csak kóddal nyílik");
process.exit(failed ? 1 : 0);
