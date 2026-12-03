// KÖZVETLEN-VENDÉG GARANCIA kapu (ADR-0560, tulaj 2026-12-03).
//
//   npx tsx scripts/guarantee-check.mts --self-test   → the pure rules only (no database)
//   npx tsx scripts/guarantee-check.mts               → the pure rules + the wiring in the source (no database)
//
// ① the pure rules (src/guaranteeRules.ts): the window from the paid start, „0 contacts → free”, „1 contact →
//    none”, once per tenant, a country with the guarantee off → nothing;
// ② the wiring the rules depend on (source reads): the renewal asks the guarantee BEFORE it prices (an
//    already-minted order still wins), the subscription enrols it only when it is BORN, the terms are a separate
//    document (ASZF_V1 / ASZF_VERSION untouched by it) that a foreign pack must carry only where the guarantee is
//    on, the 0176 migration defaults every country to off and HU to 6/6 with a named status CONSTRAINT, and the
//    trial purge counts the new table.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { addIsoMonths, decideGuarantee, guaranteeTermsOf, guaranteeWindow, renewalAction, type GuaranteeState } from "../src/guaranteeRules.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fails: string[] = [];
let n = 0;
const check = (name: string, ok: boolean, got?: unknown): void => {
  n++;
  if (!ok) fails.push(`${name}${got === undefined ? "" : ` — kapott: ${JSON.stringify(got)}`}`);
};

// ── ① pure ──────────────────────────────────────────────────────────────────────────────────────
// Off in a country: either number 0 → no guarantee.
check("kikapcsolt ország (0/0) → nincs garancia", guaranteeTermsOf({ guaranteeMonths: 0, guaranteeFreeMonths: 0 }) === null);
check("csak idő, ingyen hónap nélkül → nincs garancia", guaranteeTermsOf({ guaranteeMonths: 6, guaranteeFreeMonths: 0 }) === null);
check("csak ingyen hónap, idő nélkül → nincs garancia", guaranteeTermsOf({ guaranteeMonths: 0, guaranteeFreeMonths: 4 }) === null);
check("nincs ország-sor → nincs garancia", guaranteeTermsOf(null) === null);
const on = guaranteeTermsOf({ guaranteeMonths: 12, guaranteeFreeMonths: 4 });
check("bekapcsolt ország (12/4) → 12 hónap, 4 ingyen", on?.windowMonths === 12 && on?.freeMonths === 4, on);

// The window: [anchor, anchor + months).
const w = guaranteeWindow("2027-01-10", 6);
check("ablak: 2027-01-10 + 6 hó → [2027-01-10, 2027-07-10)", w.start === "2027-01-10" && w.end === "2027-07-10", w);
check("ablak: év határ (2027-09-15 + 6 → 2028-03-15)", guaranteeWindow("2027-09-15", 6).end === "2028-03-15");
check("ablak: hónap-túlcsordulás a megújulással azonos (01-31 + 1 → 03-03)", addIsoMonths("2027-01-31", 1) === "2027-03-03");

// The decision.
check("0 megkeresés → ingyen hónapok", decideGuarantee(0) === "free");
check("1 megkeresés → nincs ingyen hónap", decideGuarantee(1) === "met");
check("sok megkeresés → nincs ingyen hónap", decideGuarantee(17) === "met");

// The renewal's action.
const pending: GuaranteeState = { status: "pending", windowEnd: "2027-07-10", freeMonths: 6, appliedAt: null };
check("nincs garancia-sor → a megújulás normál", renewalAction(null, "2027-07-10").kind === "wait");
check("ablak közben (havi, 06-10) → normál számlázás", renewalAction(pending, "2027-06-10").kind === "wait");
check("ablak vége napján induló periódus → döntés", renewalAction(pending, "2027-07-10").kind === "decide");
check("éves: az ablak évközben zárult, a következő év elején → döntés", renewalAction({ ...pending, windowEnd: "2027-07-10" }, "2028-01-10").kind === "decide");
const free = renewalAction({ ...pending, status: "free" }, "2027-07-10");
check(
  "nem jött megkeresés → [periódus kezdete, +6 hó) ingyen",
  free.kind === "free" && free.from === "2027-07-10" && free.until === "2028-01-10",
  free,
);
const freeAnnual = renewalAction({ status: "free", windowEnd: "2027-07-10", freeMonths: 4, appliedAt: null }, "2028-01-10");
check(
  "éves: a kifizetett év után 4 hónap ingyen (2028-01-10 → 2028-05-10)",
  freeAnnual.kind === "free" && freeAnnual.from === "2028-01-10" && freeAnnual.until === "2028-05-10",
  freeAnnual,
);
check("jött megkeresés (met) → normál számlázás", renewalAction({ ...pending, status: "met" }, "2027-07-10").kind === "none");
check(
  "egyszeriség: már alkalmazott ingyen hónapok → a következő megújulás normál",
  renewalAction({ ...pending, status: "free", appliedAt: "2027-07-07T10:00:00Z" }, "2028-01-10").kind === "none",
);
check(
  "egyszeriség: a met után évekkel később sincs ingyen hónap",
  renewalAction({ ...pending, status: "met" }, "2030-01-10").kind === "none",
);

// ── ② wiring (source reads) ─────────────────────────────────────────────────────────────────────
if (!process.argv.includes("--self-test")) {
  const src = (p: string): string => readFileSync(path.join(ROOT, p), "utf8");

  const billing = src("src/payment/billing.ts");
  const fn = billing.slice(billing.indexOf("async function findOrCreateRenewalOrder"));
  const iExisting = fn.indexOf('.where("renewal_period_start", "=", periodStart)');
  const iGuarantee = fn.indexOf("takeGuaranteeFreePeriod(");
  const iPrice = fn.indexOf("computeAnnualAt(");
  check("számlázás: a garancia a meglévő rendelés UTÁN, az árazás ELŐTT kérdeződik", iExisting > 0 && iGuarantee > iExisting && iPrice > iGuarantee);
  check("számlázás: ingyen periódusnál nincs rendelés (return null)", /if \(free\) \{[\s\S]{0,400}?return null;/.test(fn));

  const subscription = src("src/payment/subscription.ts");
  check("előfizetés: a garancia csak a SZÜLETÉSKOR íródik (returning + if (born))", /const born = await db[\s\S]*?\.returning\("id"\)[\s\S]*?if \(born\) \{[\s\S]*?enrollGuarantee\(tenantId\)/.test(subscription));

  const guarantee = src("src/guarantee.ts");
  check("mérés: booking_request + site_guest_contact (booking|enquiry)", /from booking_request/.test(guarantee) && /from site_guest_contact/.test(guarantee) && /'booking', 'enquiry'/.test(guarantee));
  check("egyszeriség a DB-ben: az ingyen hónapot csak applied_at IS NULL sor kapja", /\.where\("applied_at", "is", null\)/.test(guarantee));

  const legal = src("src/legal.ts");
  check("feltétel: külön dokumentum (GUARANTEE_TERMS_V1), {MONTHS}/{FREE_MONTHS} paraméterrel", /export const GUARANTEE_TERMS_V1/.test(legal) && /\{MONTHS\}/.test(legal) && /\{FREE_MONTHS\}/.test(legal));
  const aszfBlock = legal.slice(legal.indexOf("export const ASZF_V1"), legal.indexOf("export const WITHDRAWAL_NOTICE_V1"));
  check("az ÁSZF szövege nem hivatkozik a garanciára (az ÁSZF-verzió nem mozdul)", !/garancia/i.test(aszfBlock));
  check("feltétel: a rendszer méri — „elküldte az érdeklődést vagy a foglalási kérést”", /elküldte a honlapon az érdeklődést vagy a foglalási kérést/.test(legal));
  check("feltétel: nem jóváírás", /nem jóváírás/.test(legal));

  const pack = src("src/legalPack.ts");
  check("jogi csomag: a garancia-dokumentum csak bekapcsolt garanciánál kell (guaranteeOffered)", /guaranteeOffered\(cc\)/.test(pack) && /pageSources\(cc, guarantee\)/.test(pack));

  const mig = src("migrations/0176_guest_guarantee.sql");
  check("migráció: alapból 0/0 (kikapcsolva)", /guarantee_months integer NOT NULL DEFAULT 0/.test(mig) && /guarantee_free_months integer NOT NULL DEFAULT 0/.test(mig));
  check("migráció: HU 6/6", /SET guarantee_months = 6, guarantee_free_months = 6[\s\S]*?iso2 = 'HU'/.test(mig));
  check("migráció: tenantonként egy sor (UNIQUE)", /tenant_id\s+uuid NOT NULL UNIQUE/.test(mig));
  check("migráció: nevesített status CONSTRAINT (nem inline CHECK)", /CONSTRAINT tenant_guarantee_status_check CHECK \(status IN/.test(mig) && !/status\s+text NOT NULL[^,\n]*CHECK/.test(mig));

  const retention = src("src/trial/retention.ts");
  check("próba-törlés: a tenant_guarantee a PURGE_TABLES-ben", /table: "tenant_guarantee"/.test(retention));
}

if (fails.length) {
  console.error(`[guarantee-check] ${fails.length}/${n} HIBA:\n  ✗ ${fails.join("\n  ✗ ")}`); // i18n-exempt: operátori napló
  process.exit(1);
}
console.log(`[guarantee-check] OK ${n}`); // i18n-exempt: operátori napló
