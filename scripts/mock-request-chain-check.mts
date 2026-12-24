// gate-runner: land-blocking — tartalmi kapu (a főoldali kérés a rendes láncon megy, nincs külön levél; tulaj 2026-12-07)
// mock-request-chain-check — a homepage request is ONE MORE LEAD INPUT (owner 2026-12-07: „minden úgy megy mintha lead
// megkeresés lenne! ugyanaz a folyamat mindenben”). Land-blocking.
//   ① no direct „ready” mail: the intake sends nothing (no email sender, no mockRequestEmail), deliverInboundMock is a no-op
//   ② the outreach queue takes a requested lead like any other (no mock_request refusal in enqueueDispatch)
//   ③ the typed address is a verified contact: contactEvidence kind `requested` passes the contradiction gate (its own
//      defects still hold it), and an earlier outreach to ANOTHER lead on it does not hold this lead (twin rule)
//   ④ the request is matched to the lead we hold (same name + same town), not turned into a second lead
//   ⑤ the waiting requests of the retired branch are handed over by the chain-supply tick
//
//   npx tsx scripts/mock-request-chain-check.mts
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const src = (f: string): string => readFileSync(path.join(root, f), "utf8");
let failed = 0;
const say = (ok: boolean, name: string, detail?: unknown): void => {
  if (!ok) failed++;
  console.log(`${ok ? "✅" : "❌"} ${name}${ok || detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 300)}`}`);
};

// ①
const intake = src("src/intake/mockRequest.ts");
say(!/getEmailSender|mockRequestEmail|buildMockReadyEmail/.test(intake), "① a kérés-bemenet nem küld levelet (nincs levélküldő, nincs külön „kész” levél)");
say(!existsSync(path.join(root, "src/email/mockRequestEmail.ts")), "① a külön „Kész az ingyenes előnézete” levél nincs a kódban");
const { deliverInboundMock, matchExistingLead } = await import("../src/intake/mockRequest.js");
say((await deliverInboundMock("00000000-0000-0000-0000-000000000000")) === "lead_chain", "① a régi deliverInboundMock semmit nem küld (régi hívónak)");
say(!/deliverInboundMock/.test(src("src/console/server.ts")), "① a Vera-PASS nem küld a kérőnek külön levelet");

// ②
const ad = src("src/outreach/autoDispatch.ts");
const at = ad.indexOf("export async function enqueueDispatch");
const enq = ad.slice(at, ad.indexOf("\n}\n", at));
say(at > 0 && !/mock_request/.test(enq), "② a kiküldési sor a kérő leadjét is felveszi (nincs mock_request-kivétel)");

// ③
const { contradictionHold } = await import("../src/scraper/contactEvidence.js");
const lead = { name: "Leander Vendégház", city: "Keszthely", country: "HU" };
const req = (email: string) => ({ email, kind: "requested", at: "2026-12-07T00:00:00Z" });
say(contradictionHold("leanderhaz21@gmail.com", lead, req("leanderhaz21@gmail.com")) === null, "③ a kérő maga adta címe igazolt kontakt");
say(contradictionHold("info@gmial.com", lead, req("info@gmial.com")) !== null, "③ a cím saját hibája (elgépelt szolgáltató) továbbra is tartja");
const { twinAlreadyContacted } = await import("../src/outreach/sharedContactGate.js");
const raw = { name: "Leander Vendégház", email: "leanderhaz21@gmail.com", contactEvidence: req("leanderhaz21@gmail.com") } as never;
const other = [{ id: "other", name: "Leander Apartman", raw: { name: "Leander Apartman", email: "leanderhaz21@gmail.com" }, email: "leanderhaz21@gmail.com", createdAt: new Date() }];
say((await twinAlreadyContacted("00000000-0000-0000-0000-000000000001", raw, undefined, other)) === null, "③ egy MÁSIK leadnek (rossz egyezés) korábban kiment levél nem tartja a kérő saját leadjét");
const rawPlain = { name: "Leander Vendégház", email: "leanderhaz21@gmail.com" } as never;
say((await twinAlreadyContacted("00000000-0000-0000-0000-000000000001", rawPlain, undefined, other)) !== null, "③ kérés nélkül az iker-szabály változatlan (közös címre egy megkeresés)");
say(/contactEvidence'->>'kind' = 'requested'/.test(src("src/outreach/sharedContactGate.ts")), "③ az oldal iker-tartása is enged a kérő saját címének");

// ④
const { db } = await import("../src/db/client.js");
const { sql } = await import("kysely");
const { normalizeName } = await import("../src/scraper/dedupe.js");
const sample = await db
  .selectFrom("lead")
  .select(["id", "name", sql<string | null>`raw->>'city'`.as("city")])
  .where(sql<boolean>`coalesce(raw->>'city','') <> '' and length(name) > 8 and name ~ '^[A-Za-z ]+$'`)
  .orderBy("created_at", "asc")
  .limit(1)
  .executeTakeFirst();
if (sample) {
  const got = await matchExistingLead({ name: sample.name.toUpperCase(), town: sample.city });
  const gotRow = got ? await db.selectFrom("lead").select("name").where("id", "=", got).executeTakeFirst() : null;
  say(!!gotRow && normalizeName(gotRow.name) === normalizeName(sample.name), "④ azonos név (kis/nagybetűtől függetlenül) + azonos település → a meglévő lead", { sample, got });
  say((await matchExistingLead({ name: sample.name, town: "Nemlétező Falu 12345" })) === null, "④ más település, pont nélkül → nem ugyanaz a lead");
  const prefilter = intake.slice(intake.indexOf("export async function matchExistingLead"), intake.indexOf("export async function attachRequestContact"));
  say(/words\.map\(/.test(prefilter) && !/\[0\] \?\? ""/.test(prefilter), "④ az előszűrés a név MINDEN szavára megy (egy gyakori szó — „vendégház” — ezrével hoz régebbi leadet, a meglévő kiesne)");
} else {
  console.log("  ⚠️  KIMARAD ④: nincs lead a dev DB-ben");
}

// ⑤
say(/handOverPendingRequests/.test(src("scripts/chain-supply.mts")), "⑤ a lánc-utánpótlás átadja a régi ágon várakozó kéréseket");
const hand = intake.slice(intake.indexOf("export async function handOverPendingRequests"));
say(/flags \? \$\{CURATOR_QUEUE_FLAG\} and not flags \? \$\{LEAD_CHAIN_FLAG\}/.test(hand) && !/sent_at/.test(hand.slice(0, hand.indexOf("for (const r"))),
  "⑤ a régi ág MÁR KIKÜLDÖTT kérése is átkerül (egyszer: a lead_chain jel után nem)");
const proc = intake.slice(intake.indexOf("export async function processMockRequest"));
say(proc.indexOf("matchExistingLead(") > 0 && proc.indexOf("matchExistingLead(") < proc.indexOf("req.lead_id"),
  "⑤ a meglévő lead elsőbb a régi ág által gyártott új leadnél (tárolt lead_id)");

// ⑥ the request's lead reaches the owner's page: its found site is read whatever its area id, and its photoless plans are
//    made again once its own photos arrive (coordinator 12-07, Leander — general rules, every lead)
const os = src("src/scraper/ownSitePhotoStep.ts");
const fstep = os.slice(os.indexOf("export async function foundSiteStep"));
say(!/markFound\(c\.id, \{ at, url: c\.url, proven: false, note: `ismeretlen régió/.test(fstep) && /FOUND_REGION_RETRY_NOTE/.test(os),
  "⑥ a talált honlapot ismeretlen terület-azonosítójú lead is olvassa (a régi „ismeretlen régió” jelűek újra)");
const csup = src("src/generator/chainSupply.ts");
say(/export async function regenerateGainedPhotoPlans/.test(csup) && /ownerApprovalLiveOf\("oa"\)/.test(csup.slice(csup.indexOf("export async function regenerateGainedPhotoPlans"))),
  "⑥ a saját kép nélkül készült terv a beérkezett saját képekkel újra készül (tulaj által jóváhagyott soha)");
say(/regenerateGainedPhotoPlans\(/.test(src("scripts/chain-supply.mts")), "⑥ a lánc-utánpótlás köre futtatja");
// ⑦ the requester's lead first in every queue (owner 2026-12-07: „soron kívül”)
const mrf = src("src/generator/mockRefresh.ts");
say(/export const FAIR_ORDER = sql`\$\{REQUESTED_FIRST_SQL\} desc/.test(mrf) && /sql`\$\{REQUESTED_FIRST_SQL\} desc, (?:\$\{SENDABLE_SOURCE_FIRST_SQL\} desc, )?\$\{tier\} desc/.test(mrf), "⑦ a lánc sorai (újragenerálás, kapu) a kérő leadjével kezdenek");
say(/'requested' then -1000/.test(ad), "⑦ a reggeli kiküldés a kérő leadjével kezd");
// Ferenc 2026-12-15: the page orders by the dispatch's contact-source rank first (sourceRankSql: 'requested' = -1, the
// lowest), then by the earlier keys — the requester's lead stays first either way.
say(/order by (\$\{sourceRankSql\(sql\.ref\("d\.lead_id"\)\)\}, )?\(coalesce\(l\.raw->'contactEvidence'->>'kind', ''\) = 'requested'\) desc/.test(src("src/console/approvalQueue.ts")) &&
  /= 'requested' then -1\n/.test(src("src/outreach/autoDispatch.ts")), "⑦ a tulaj lapján a kérő leadje elöl");

await db.destroy();
if (failed) {
  console.error(`\n❌ mock-request-chain-check: ${failed} hiba — a főoldali kérés nem a rendes láncon megy (tulaj 2026-12-07)`);
  process.exit(1);
}
console.log("\n✅ mock-request-chain-check: a főoldali kérés lead-bemenet, a rendes lánc viszi");
