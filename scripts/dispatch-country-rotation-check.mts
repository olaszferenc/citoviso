// The countries take turns in the outreach queue (coordinator 11-30: 22 owner-approved Croatian rows
// waited since 11-26 with Croatia's window open and 0 of its 50 sent — the older Hungarian rows won
// every claim). Proves, without DB or network, on the claim's own ordering (rotateByCountry):
//   ① two countries queued, the OLDER rows all one country's → the other country gets a send on the
//      same day, on the very first firing;
//   ② over a day bounded by the shared domain ramp (100) the countries share it in proportion to
//      their own caps (HU 100, HR 50 → ~2:1), neither starves, neither exceeds its cap;
//   ③ within a country the given order (rank → queued_at) holds; a test lead stays first;
//   ④ runDispatchTick claims through rotateByCountry with the per-country fill (structural);
//   ⑤ owner 2026-11-30 („a visszapattantakkal kezdjük”): the ÚJRAKÜLDÉS rows lead the claim order, and
//      rotateByCountry keeps them first within their own country; the day's floor is the open
//      countries' quota sum (HU 100 + HR 50 = 150), the home market gets the rest after the others.
//
//   npx tsx scripts/dispatch-country-rotation-check.mts
import { readFileSync } from "node:fs";
import { starvedWarmBoxes, warmStarvedStep, WARM_STARVED_AFTER_MS, brakeStopsLaneOnly, mergeDispatchSettings, dispatchRowStatus, isWindowHoldNote, homeRampCap, dayCapOf, parseDayMax, parseSourceMaxRank, RESEND_NOTE_PREFIX, rotateByCountry, shareDayMax } from "../src/outreach/autoDispatch.js";
import { parseResendFillWindow } from "../src/outreach/resendFill.js";
import { isSeedMailbox, seedTargets } from "../src/outreach/seedMailboxes.js";
import { buildOpenTable, byExpectedOpen, estimateOpen, recipientType } from "../src/outreach/openEstimate.js";
import { warmLinkProblem, warmLinkUrls } from "../src/outreach/warmSender.js";
import { parseWarmPlan, warmBoxFor, warmBoxes, warmCapOn } from "../src/outreach/warmSender.js";
import type { CountryConfig } from "../src/country.js";

let failures = 0;
const check = (label: string, pass: boolean, detail?: unknown): void => {
  if (!pass) failures++;
  console.log(`  ${pass ? "✓" : "✗"} ${label}${pass || detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`);
};

interface Row {
  readonly id: string;
  readonly c: string | null;
  readonly test?: boolean;
}

// The claim's SQL order: every HU row older than every HR row (HU queued since 11-12, HR since 11-26).
const queue: Row[] = [
  ...Array.from({ length: 289 }, (_, i) => ({ id: `hu${i}`, c: "HU" })),
  ...Array.from({ length: 22 }, (_, i) => ({ id: `hr${i}`, c: "HR" })),
];
const caps: Record<string, number> = { HU: 100, HR: 50 };
const RAMP = 100;

console.log("① a régebbi sor az egyik országé — a másik is kap küldést ugyanazon a napon");
{
  const fill = new Map([["HU", 4 / 100], ["HR", 0]]);
  const first = rotateByCountry(queue, (r) => r.c, (r) => Boolean(r.test), fill)[0];
  check("az első claim a lemaradt ország (HR 0/50) sora, nem a régebbi HU sor", first?.c === "HR", first);
}

console.log("② egy nap a közös domain-kereten (100): arányos osztás, egyik sem éhezik");
{
  const sent: Record<string, number> = { HU: 0, HR: 0 };
  const left = [...queue];
  for (let tick = 0; tick < 400 && sent.HU! + sent.HR! < RAMP; tick++) {
    const fill = new Map<string, number>();
    for (const c of Object.keys(caps)) if (sent[c]! < caps[c]!) fill.set(c, sent[c]! / caps[c]!);
    const pick = rotateByCountry(left, (r) => r.c, () => false, fill).find((r) => r.c && fill.has(r.c));
    if (!pick) break;
    left.splice(left.indexOf(pick), 1);
    sent[pick.c!]!++;
  }
  check("a HR a saját sorát (22) mind megkapja a napon", sent.HR === 22, sent);
  check("a HU a maradékot viszi, a keret (100) betelik", sent.HU === 78 && sent.HU! + sent.HR! === RAMP, sent);
  // With a longer HR queue the split follows the caps (2:1).
  const big: Row[] = [...Array.from({ length: 300 }, (_, i) => ({ id: `hu${i}`, c: "HU" })), ...Array.from({ length: 300 }, (_, i) => ({ id: `hr${i}`, c: "HR" }))];
  const s2: Record<string, number> = { HU: 0, HR: 0 };
  for (let tick = 0; tick < 400 && s2.HU! + s2.HR! < RAMP; tick++) {
    const fill = new Map<string, number>();
    for (const c of Object.keys(caps)) if (s2[c]! < caps[c]!) fill.set(c, s2[c]! / caps[c]!);
    const pick = rotateByCountry(big, (r) => r.c, () => false, fill).find((r) => r.c && fill.has(r.c));
    if (!pick) break;
    big.splice(big.indexOf(pick), 1);
    s2[pick.c!]!++;
  }
  check("hosszú HR-sorral a megosztás a keretek arányában (HU ~67, HR ~33)", Math.abs(s2.HU! - 67) <= 1 && Math.abs(s2.HR! - 33) <= 1, s2);
}

console.log("③ országon belül a sorrend marad, a teszt-lead elöl");
{
  const rows: Row[] = [{ id: "hu-a", c: "HU" }, { id: "hr-a", c: "HR" }, { id: "hu-b", c: "HU" }, { id: "hr-b", c: "HR" }, { id: "t", c: "HU", test: true }];
  const out = rotateByCountry(rows, (r) => r.c, (r) => Boolean(r.test), new Map([["HU", 0.5], ["HR", 0.1]])).map((r) => r.id);
  check("teszt → HR (rangsorban) → HU (rangsorban)", JSON.stringify(out) === JSON.stringify(["t", "hr-a", "hr-b", "hu-a", "hu-b"]), out);
}

console.log("④ bekötés");
{
  const src = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  check("a tick a rotateByCountry-n át claimel, az országok kitöltöttségével (fill = sent / cap)",
    /for \(const cand of rotateByCountry\(rows, isoOf, \(r\) => isTestLeadName\(r\.lead_name\), fill\)\)/.test(src) && /fill\.set\(cfg\.iso2, sent \/ cap\)/.test(src));
}

console.log("⑤ az újraküldések elöl (minden országban), a napi keret az országkeretek összege");
{
  // The SQL order puts the resend rows first (RESEND_FIRST); rotateByCountry then interleaves the countries.
  const rows: (Row & { note?: string })[] = [
    { id: "hu-re", c: "HU", note: `${RESEND_NOTE_PREFIX} (visszapattant)` },
    { id: "hr-re", c: "HR", note: `${RESEND_NOTE_PREFIX} (visszapattant)` },
    { id: "hu-a", c: "HU" },
    { id: "hr-a", c: "HR" },
  ];
  const out = rotateByCountry(rows, (r) => r.c, () => false, new Map([["HU", 0.2], ["HR", 0.1]])).map((r) => r.id);
  check("HR (lemaradt): előbb az újraküldés, aztán a többi; HU ugyanígy", JSON.stringify(out) === JSON.stringify(["hr-re", "hr-a", "hu-re", "hu-a"]), out);
  const src = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  const claim = src.slice(src.indexOf("const claimed = await db.transaction()"));
  check("a claim-SQL az ÚJRAKÜLDÉS-sorokat a rangsor (DISPATCH_PRIORITY) ELÉ teszi, a teszt-lead mögé",
    /\.orderBy\(RESEND_FIRST\)\s*\.orderBy\(DISPATCH_SOURCE_RANK\)\s*\.orderBy\(DISPATCH_PRIORITY\)/.test(claim) && claim.indexOf("[TESZT]") < claim.indexOf(".orderBy(RESEND_FIRST)"));
  // Ferenc 2026-12-15: the best address source first, the portal's address last; an even pace through the window.
  check("a claim-SQL a címforrás szerint rendez (saját honlap / névegyezéses postafiók elöl, portál a végén)",
    /when coalesce\(l\.raw->'contactEvidence'->>'kind', ''\) in \('own_site', 'own_domain', 'named_mailbox', 'named_site'\) then 0/.test(src) &&
      /when coalesce\(l\.raw->'contactEvidence'->>'kind', ''\) = 'portal' then 2/.test(src));
  const { pacedAllowance } = await import("../src/outreach/autoDispatch.js");
  check("egyenletes ütem: 8–17 között 50-es keret — 8:00-kor 1, 12:30-kor 25, 16:59-kor 50, ablakon kívül 0 / teljes",
    pacedAllowance(50, 8 * 60, 8, 17) === 1 && pacedAllowance(50, 12 * 60 + 29, 8, 17) === 25 && pacedAllowance(50, 16 * 60 + 59, 8, 17) === 50 &&
      pacedAllowance(50, 7 * 60, 8, 17) === 0 && pacedAllowance(50, 18 * 60, 8, 17) === 50 && pacedAllowance(0, 600, 8, 17) === 0,
    [pacedAllowance(50, 480, 8, 17), pacedAllowance(50, 749, 8, 17), pacedAllowance(50, 1019, 8, 17)].join(","));
  check("az ütem a nyitott országokat szűri (openCountries: pacedAllowance a keret-ellenőrzés után)",
    /if \(sent >= pacedAllowance\(cap, minutesIn\(now, cfg\.timeZone\), hours\.fromHour, hours\.toHour\)\) continue;/.test(src));
  check("RESEND_FIRST = a jegyzet ÚJRAKÜLDÉS-sel kezdődik", /RESEND_FIRST = sql<boolean>`\(coalesce\(outreach_dispatch\.note, ''\) not like \$\{`\$\{RESEND_NOTE_PREFIX\}%`\}\)`/.test(src));
  const open = [{ iso2: "HU", dailyQuota: 100 }, { iso2: "HR", dailyQuota: 50 }] as unknown as CountryConfig[];
  const held = { startDay: "2026-11-19", startCap: 100, growthPct: 30, maxCap: 3000, holdCap: 100 };
  const now = new Date("2026-11-30T10:00:00Z");
  check("tartás 100 mellett a napi keret 150 (HU 100 + HR 50)", dayCapOf(held, now, open) === 150, dayCapOf(held, now, open));
  check("a hazai keret a többi ország kvótája utáni maradék (150 − 50 = 100), nem eszi meg a HR részét", homeRampCap(held, now, open) === 100, homeRampCap(held, now, open));
  // A day on the 150 floor with a long HR queue: HU 100, HR 50.
  const big: Row[] = [...Array.from({ length: 300 }, (_, i) => ({ id: `hu${i}`, c: "HU" })), ...Array.from({ length: 300 }, (_, i) => ({ id: `hr${i}`, c: "HR" }))];
  const s3: Record<string, number> = { HU: 0, HR: 0 };
  const day = dayCapOf(held, now, open);
  for (let tick = 0; tick < 400 && s3.HU! + s3.HR! < day; tick++) {
    const fill = new Map<string, number>();
    for (const c of Object.keys(caps)) if (s3[c]! < caps[c]!) fill.set(c, s3[c]! / caps[c]!);
    const pick = rotateByCountry(big, (r) => r.c, () => false, fill).find((r) => r.c && fill.has(r.c));
    if (!pick) break;
    big.splice(big.indexOf(pick), 1);
    s3[pick.c!]!++;
  }
  check("egy nap a 150-es kereten: HU 100, HR 50 — nem áll meg 100-nál", s3.HU === 100 && s3.HR === 50, s3);
  // 12-01: the brake released the hold and the ramp had grown to 2 330 — the day stays 150, HU stays 100.
  const released = { ...held, holdCap: null };
  const dec1 = new Date("2026-12-01T08:00:00Z");
  check("12-01: feloldott fék + 2 330-ra nőtt ramp mellett is 150 a nap, a HU 100", dayCapOf(released, dec1, open) === 150 && homeRampCap(released, dec1, open) === 100, [dayCapOf(released, dec1, open), homeRampCap(released, dec1, open)]);
  // Resend rows of one country do not starve the other: HU resends first in SQL order, HR still alternates by fill.
  const q: (Row & { note?: string })[] = [
    ...Array.from({ length: 70 }, (_, i) => ({ id: `hu-re${i}`, c: "HU", note: RESEND_NOTE_PREFIX })),
    ...Array.from({ length: 100 }, (_, i) => ({ id: `hu${i}`, c: "HU" })),
    ...Array.from({ length: 30 }, (_, i) => ({ id: `hr${i}`, c: "HR" })),
  ];
  const s4: Record<string, number> = { HU: 0, HR: 0 };
  const firstTen: string[] = [];
  for (let tick = 0; tick < 400 && s4.HU! + s4.HR! < 150; tick++) {
    const fill = new Map<string, number>();
    for (const c of Object.keys(caps)) if (s4[c]! < caps[c]!) fill.set(c, s4[c]! / caps[c]!);
    const pick = rotateByCountry(q, (r) => r.c, () => false, fill).find((r) => r.c && fill.has(r.c));
    if (!pick) break;
    q.splice(q.indexOf(pick), 1);
    s4[pick.c!]!++;
    if (firstTen.length < 10) firstTen.push(pick.id);
  }
  check("70 HU-újraküldés mellett is váltakoznak az országok (az első 10-ben HR is van), a HR a saját 30-át megkapja",
    firstTen.some((id) => id.startsWith("hr")) && firstTen.some((id) => id.startsWith("hu-re")) && s4.HR === 30, { firstTen, s4 });
}

{
  // Ferenc 2026-12-15 evening: the day's house limit and the source floor are SETTINGS (not a number in the code).
  check("napi keret-beállítás: '10' → 10, '' / 'x' / '-3' → nincs korlát", parseDayMax("10") === 10 && parseDayMax(" 30 ") === 30 && parseDayMax("") === null && parseDayMax("x") === null && parseDayMax("-3") === null && parseDayMax(null) === null);
  const sh = shareDayMax(new Map([["HU", 50], ["HR", 25]]), 10);
  check("10-es keret HU 50 / HR 25 arányában: HU 7 + HR 3 = 10", sh.get("HU") === 7 && sh.get("HR") === 3, [...sh]);
  const sh2 = shareDayMax(new Map([["HU", 100], ["HR", 50], ["BG", 40], ["IT", 40], ["ES", 40], ["PT", 40], ["FR", 40]]), 10);
  check("10-es keret hét országra: összesen pontosan 10", [...sh2.values()].reduce((a, b) => a + b, 0) === 10, [...sh2]);
  const sh3 = shareDayMax(new Map([["HU", 5], ["HR", 3]]), 30);
  check("a keret nem emel: a 30-as korlát alatt az országok saját kerete marad (5 + 3)", sh3.get("HU") === 5 && sh3.get("HR") === 3, [...sh3]);
  check("címforrás-küszöb: '0' → 0, '-1' → -1, '3' / 'a' / '' → nincs szűrés", parseSourceMaxRank("0") === 0 && parseSourceMaxRank("-1") === -1 && parseSourceMaxRank("3") === null && parseSourceMaxRank("a") === null && parseSourceMaxRank("") === null);
  const w = parseResendFillWindow("2026-12-07..2026-12-13");
  check("újraküldő feltöltés ablaka: '2026-12-07..2026-12-13' érvényes; üres / fordított = KI", w?.from === "2026-12-07" && w?.to === "2026-12-13" && parseResendFillWindow("") === null && parseResendFillWindow("2026-12-13..2026-12-07") === null && parseResendFillWindow(null) === null);
  const src = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  check("bekötés: a napi korlát és a címforrás-küszöb a beállításból jön, az újraküldések a keretbe számítanak, a feltöltés csak friss sor híján fut",
    /parseDayMax\(await getSetting\(DAY_MAX_SETTING\)\)/.test(src) && /parseSourceMaxRank\(await getSetting\(SOURCE_MAX_RANK_SETTING\)\)/.test(src) &&
    /sentTodayIn\(cfg\)\) \+ \(await resendsTodayIn\(cfg\)\)/.test(src) && /sentToday\(\)\) \+ \(await resendsToday\(\)\)/.test(src) &&
    /if \(!claimed\) \{[\s\S]{0,400}resendFillTick\(/.test(src) && /DISPATCH_SOURCE_RANK\} <= \$\{sourceMaxRank\}/.test(src));
}

{
  // Ferenc 2026-12-15: HU from citoviso.hu, the rest from citoviso.eu, 10 a day, +10 a week for 2 weeks, best sources only.
  const plan = parseWarmPlan(JSON.stringify({ on: true, start: "2026-12-16", base: 10, step: 10, weeks: 2, boxes: { HU: "ajanlat@citoviso.hu", "*": "ajanlat@citoviso.eu" } }));
  check("bemelegítés: a terv érvényes, HU → citoviso.hu, HR / IT → citoviso.eu", warmBoxFor(plan, "HU") === "ajanlat@citoviso.hu" && warmBoxFor(plan, "HR") === "ajanlat@citoviso.eu" && warmBoxFor(plan, "it") === "ajanlat@citoviso.eu" && warmBoxes(plan).length === 2);
  check("bemelegítés KI: hiányzó / on:false / hibás beállítás = nincs terv", parseWarmPlan("") === null && parseWarmPlan(null) === null && parseWarmPlan(JSON.stringify({ on: false, start: "2026-12-16", base: 10, boxes: { "*": "ajanlat@citoviso.eu" } })) === null && parseWarmPlan("{") === null);
  check("⛔ citoviso.com-os bemelegítő fiók soha (a terv érvénytelen)", parseWarmPlan(JSON.stringify({ on: true, start: "2026-12-16", base: 10, boxes: { HU: "ajanlat@citoviso.com" } })) === null && parseWarmPlan(JSON.stringify({ on: true, start: "2026-12-16", base: 10, boxes: { HU: "a@x.citoviso.com" } })) === null);
  const caps = ["2026-12-15", "2026-12-16", "2026-12-22", "2026-12-23", "2026-12-30", "2027-01-20"].map((d) => warmCapOn(plan!, d));
  check("bemelegítő keret: indulás előtt 0, az 1. héten 10, a 2.-on 20, utána 30 marad", JSON.stringify(caps) === JSON.stringify([0, 10, 10, 20, 30, 30]), caps);
  const src = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  const snd = readFileSync(new URL("../src/email/sender.ts", import.meta.url), "utf8");
  check("bekötés: csak a legjobb címforrás (rang ≤ 0) megy bemelegítő fiókról, a fiók külön keretben, a sáv keretéből kivonva",
    /Number\(r\.src_rank\) <= 0 && iso != null && warmOpen\.has\(iso\)/.test(src) && /- \(warm \? await warmSentTodayIn\(cfg\) : 0\)/.test(src) && /resendsToday\(\)\) - warmTotal/.test(src) && /senderBox: claimed\.senderBox/.test(src));
  check("bekötés: a bemelegítő fiók saját belépéssel, a SAJÁT domainjével aláírva küld (DKIM d=), citoviso.com-ról soha",
    /domainName \}/.test(snd) && /mailboxSmtpOptions\(address\)/.test(snd) && /domainName === "citoviso\.com"/.test(snd) && /const lane = warm/.test(snd));
}

{
  const src = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  const aq = readFileSync(new URL("../src/console/approvalQueue.ts", import.meta.url), "utf8");
  // 2026-12-15 prod: over every country row the 10 went HU 3 + HR 1 + 1 each to five unapproved markets.
  check("a napi korlát csak a jóváhagyott piacok között oszlik (openQuotaCountries), nem minden ország-sor között",
    /const shareBase = quotaOpen\.length \? quotaOpen : allCountriesSync\(\);/.test(src) && /shareBase\.map\(/.test(src));
  const sh = shareDayMax(new Map([["HU", 50], ["HR", 25], ["GR", 0]]), 10);
  check("élesi keretekkel (HU 50 / HR 25 / GR 0) a 10 = HU 7 + HR 3 + GR 0", sh.get("HU") === 7 && sh.get("HR") === 3 && sh.get("GR") === 0, [...sh]);
  check("a tulaj jóváhagyó lapja a kiküldés címforrás-rangja szerint rendez (ugyanaz a függvény), rangon belül a régi rend",
    /order by \$\{sourceRankSql\(sql\.ref\("d\.lead_id"\)\)\}, \(coalesce\(l\.raw->'contactEvidence'->>'kind', ''\) = 'requested'\) desc, \(l\.qualification = 'no_site'\) desc, d\.queued_at asc/.test(aq) &&
    /export const DISPATCH_SOURCE_RANK = sourceRankSql\(sql\.ref\("outreach_dispatch\.lead_id"\)\);/.test(src));
}

{
  // Production 2026-12-15: the seeds come from ONE list, by key; a typed address never becomes a test recipient.
  const thrown = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };
  check("vetőfiókok: sc1,sc2 → citoviso.sc1@ / citoviso.sc2@; all = 7 cím (a tulaj munkahelyi és gmailes címe is)", JSON.stringify(seedTargets("sc1,sc2")) === JSON.stringify(["citoviso.sc1@gmail.com", "citoviso.sc2@gmail.com"]) && seedTargets("all").length === 7 && seedTargets("ferenc")[0] === "olasz.ferenc@minerallog.hu" && seedTargets("fgmail")[0] === "olaszferenc@gmail.com");
  check("⛔ kézzel beírt cím (sc1.citoviso@gmail.com) és ismeretlen kulcs (sc3) → hiba, nem megy levél", thrown(() => seedTargets("sc1.citoviso@gmail.com")) && thrown(() => seedTargets("sc3")) && thrown(() => seedTargets("")) && !isSeedMailbox("sc2.citoviso@gmail.com"));
}

{
  // Production 2026-12-15: a window hold is never final — 33 fresh approved rows fell out of the queue after 17:00.
  const hu = "e-mail nem ment: mock-megkeresés csak Magyarország munkanapjain 8:00–17:00 (Europe/Budapest) között megy ki (ott most 17:05) — legközelebb 2026-12-16T07:00:00.000Z";
  const bp = "mock-megkeresés csak hétköznap 8:00–17:00 (Budapest) között megy ki (most szombat 10:00) — a következő hétköznap 8:00-tól indítható";
  check("ablak-tartás felismerve (ország-ablak és budapesti ablak), más tartás nem", isWindowHoldNote(hu) && isWindowHoldNote(bp) && !isWindowHoldNote("e-mail nem ment: a(z) freemail.hu postafiókjai gyakran megszűnnek") && !isWindowHoldNote(null));
  check("⛔ az ablak-tartás sosem végleges: held/skipped ablak-okkal → queued; más ok marad; a kiment sor marad sent",
    dispatchRowStatus("held", hu) === "queued" && dispatchRowStatus("skipped", bp) === "queued" && dispatchRowStatus("held", "minőségkapu") === "held" && dispatchRowStatus("sent", hu) === "sent");
  const src = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  check("bekötés: a kör eleje visszateszi a tartott ablak-sorokat, és MINDKÉT írási út (kör, levél-felezés) a dispatchRowStatus-t írja",
    /await requeueWindowHeld\(\)/.test(src) && (src.match(/const rowStatus = dispatchRowStatus\(result\.status, result\.note\);/g) ?? []).length === 2 && (src.match(/status: rowStatus,/g) ?? []).length === 2);
}

{
  // Owner via Production 2026-12-16: the warm boxes take their candidates by EXPECTED OPEN, measured per segment
  // (recipient type × source) from our own letters, a small segment pulled toward its parent; no rate in the code.
  const rows: { address: string; kind: string | null; opened: boolean }[] = [];
  const put = (address: string, kind: string, n: number, opens: number): void => {
    for (let i = 0; i < n; i++) rows.push({ address, kind, opened: i < opens });
  };
  // the shape of the 12-01..12-12 base (prod, read-only, 2026-12-16)
  put("a@gmail.com", "own_site", 120, 44); put("a@gmail.com", "named_mailbox", 400, 140); put("a@gmail.com", "portal", 60, 13);
  put("a@panzio.hu", "own_site", 90, 30); put("a@panzio.hu", "own_domain", 60, 11); put("a@panzio.hu", "portal", 40, 8);
  put("a@freemail.hu", "named_mailbox", 50, 11); put("a@freemail.hu", "portal", 37, 6);
  put("a@gmail.com", "named_site", 2, 2); // a tiny cell that opened twice
  const t = buildOpenTable(rows);
  const e = (a: string, k: string): number => estimateOpen(t, a, k);
  check("címzett-típus: gmail / saját domain / egyéb ingyenes", recipientType("X@Gmail.com") === "gmail" && recipientType("info@panzio.hu") === "own_domain" && recipientType("x@freemail.hu") === "free" && recipientType("x@t-com.hr") === "free");
  check("a becslés a mért arányt követi: gmail+saját honlap > saját domain+saját honlap > ingyenes+portál; portál a gmailen is a végén",
    e("x@gmail.com", "own_site") > e("x@hotel.hu", "own_site") && e("x@hotel.hu", "own_site") > e("x@freemail.hu", "portal") && e("x@gmail.com", "portal") < e("x@gmail.com", "named_mailbox"));
  check("kis szegmens a szülő átlagára húzva: 2 levél / 2 megnyitás nem 100 %, és nem előzi meg a nagy gmail+saját honlap cellát",
    e("x@gmail.com", "named_site") < 0.6 && e("x@gmail.com", "named_site") > 0.2);
  const cands = [{ a: "x@freemail.hu", k: "portal" }, { a: "x@hotel.hu", k: "own_domain" }, { a: "x@gmail.com", k: "own_site" }, { a: "y@hotel.hu", k: "own_domain" }];
  const order = byExpectedOpen(cands, (c) => e(c.a, c.k));
  check("rendezés: várható megnyitás szerint csökkenő, egyenlőnél az eredeti sorrend", order[0] === cands[2] && order[1] === cands[1] && order[2] === cands[3] && order[3] === cands[0]);
  check("üres alap → 0 (nincs beégetett arány)", estimateOpen(buildOpenTable([]), "x@gmail.com", "own_site") === 0);
  const est = readFileSync(new URL("../src/outreach/openEstimate.ts", import.meta.url), "utf8").replace(/\/\/.*$/gm, "");
  check("⛔ kódban nincs beégetett arány (0,xx vagy % szám) az openEstimate-ben", !/\b0\.\d+\b|\d+\s*%/.test(est));
  const ad = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  check("bekötés: a bemelegítő jelöltek byExpectedOpen(…estimateOpen…) szerint, a sáv nem ad fiókot",
    /byExpectedOpen\(ok, \(r\) => estimateOpen\(table,/.test(ad) && /const box: string \| null = null;/.test(ad));
}

{
  // Owner via Production 2026-12-16 night: (3) day_max = 0 stops the getcitoviso.com lane, never the warm-up boxes;
  // (4) the midnight cold brake judges the lane and stops only the lane — the warm-up boxes keep sending.
  const ad = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  const cr = readFileSync(new URL("../src/outreach/coldRamp.ts", import.meta.url), "utf8");
  check("fék: enabled=false + stoppedBy=brake + bemelegítő terv → csak a sáv áll; kézi KI vagy terv nélkül minden áll",
    brakeStopsLaneOnly({ enabled: false, stoppedBy: "brake" }, true) && !brakeStopsLaneOnly({ enabled: false }, true) && !brakeStopsLaneOnly({ enabled: false, stoppedBy: "brake" }, false) && !brakeStopsLaneOnly({ enabled: true }, true));
  check("kapcsoló írása: az enabled írása stoppedBy nélkül törli a fék-jelet (a kézi KI mindent leállít)",
    mergeDispatchSettings({ enabled: false, stoppedBy: "brake" }, { enabled: true }).stoppedBy === undefined && mergeDispatchSettings({ enabled: true }, { enabled: false }).stoppedBy === undefined && mergeDispatchSettings({ enabled: true }, { enabled: false, stoppedBy: "brake" }).stoppedBy === "brake");
  check("⛔ bekötés: a fék csak a sávot állítja le (stoppedBy brake mindkét ágon), és csak a sáv leveleit méri (LANE_LETTER_SQL a nézés- és a megnyitás-alapban)",
    (cr.match(/enabled: false, stoppedBy: "brake" as const/g) ?? []).length === 2 && (cr.match(/and \$\{LANE_LETTER_SQL\}/g) ?? []).length === 2 && /wb\.sender_box is not null/.test(cr));
  check("⛔ bekötés: a tick KI-ága átengedi a fék-leállítást, ha a bemelegítés be van kapcsolva; a sáv ekkor zárva, a bemelegítő jelöltek a zárt sáv mellett is mennek",
    (ad.match(/!brakeStopsLaneOnly\(settings, warm/g) ?? []).length === 2 && /if \(!settings\.enabled && !opts\.force\) closed = \{ kind: "window"/.test(ad) && /if \(warmOpen\.size && !rows\.some/.test(ad));
  check("⛔ day_max=0: a sáv kerete 0 (zárva), a bemelegítő fiók saját kerete ettől független (warmOpen a day_max nélkül számol)",
    /const cap = dayMax == null \? rampDay : Math\.min\(dayMax, rampDay\);/.test(ad) && /warmCapOn\(warm\.plan, budapestIsoDay\(now\)\)/.test(ad) && /if \(warm && box && \(warm\.sent\.get\(box\) \?\? 0\) < pacedAllowance\(warmCapOn/.test(ad));
  check("bemelegítő fiók csak jóváhagyott piacra (a „*” fiók GR-re és a jóváhagyatlan sorokra nem küld)", /const approved = !settings\.ramp \|\| quotaOpen\.some\(\(q\) => q\.iso2 === cfg\.iso2\);/.test(ad) && /const box = warm && approved \? warmBoxFor/.test(ad));
}

{
  // Owner 2026-12-16 night: every own-domain link of a warm-up letter opens with 200, no redirect; the root may redirect.
  const body = 'Terv: https://citoviso.eu/p/villa-pavlinka/aWihuKdZ59fi-03o7t7NPCAC?e <img src="https://citoviso.eu/p/aWihuKdZ59fi-03o7t7NPCAC/kep.jpg"> <a href="https://citoviso.eu">citoviso.eu</a> https://citoviso.eu/privacy?l=hr&amp;x=1 https://ecommons.cornell.edu/a';
  const urls = warmLinkUrls([body], "https://citoviso.eu");
  check("kapu-linkek: a saját domain minden útvonala, a gyökér és a külső nem; a /p/ címek saját nézetként (?sajat=1 — nem számít megnyitásnak/nézésnek)",
    JSON.stringify(urls) === JSON.stringify(["https://citoviso.eu/p/aWihuKdZ59fi-03o7t7NPCAC/kep.jpg?sajat=1", "https://citoviso.eu/p/villa-pavlinka/aWihuKdZ59fi-03o7t7NPCAC?sajat=1", "https://citoviso.eu/privacy?l=hr&x=1"]), urls);
  const ok = await warmLinkProblem([body], "https://citoviso.eu", async () => 200);
  const redir = await warmLinkProblem([body], "https://citoviso.eu", async (u) => (u.includes("/privacy") ? 301 : 200));
  const none = await warmLinkProblem(["nincs link"], "https://citoviso.eu", async () => 200);
  check("⛔ kapu: minden saját domainos link 200 → mehet; egy átirányítás (301) vagy link nélküli levél → nem megy ki", ok === null && redir !== null && /privacy.*301/.test(redir) && none !== null);
  const sb = readFileSync(new URL("../src/outreach/sendBatch.ts", import.meta.url), "utf8");
  check("bekötés: a bemelegítő levél küldése előtt a link-kapu fut (warmLinkProblem a saját hosttal)", /const why = await warmLinkProblem\(\[msg\.text, msg\.html \?\? ""\], linkHost\);/.test(sb));
}

{
  // Production 2026-12-17: the .eu box sent 11 on a 10 day — its 10th letter bounced, and the box count skipped bounced letters.
  const ws = readFileSync(new URL("../src/outreach/warmSender.ts", import.meta.url), "utf8");
  const body = ws.slice(ws.indexOf("export async function warmSentToday()"), ws.indexOf("export async function warmSentTodayIn"));
  check("⛔ bemelegítő fiók napi kerete: a visszapattant levél is beleszámít (a fiók nem küld helyette újat)", body.includes("c.sender_box is not null") && !/bounced_at/.test(body));
}

{
  // Coordinator 2026-12-22: the .hu box sent 3 of 10 and stopped — no candidate; a box with room and no candidate says so.
  const wo = new Map([["HU", "ajanlat@citoviso.hu"], ["HR", "ajanlat@citoviso.eu"], ["GR", "ajanlat@citoviso.eu"]]);
  const st = starvedWarmBoxes(wo, new Set(["GR"]));
  check("kifogyott bemelegítő fiók: a HU fiók jelölt nélkül → jelzés; a „*” fiók, ha bármely országában van jelölt, nem", st.size === 1 && JSON.stringify(st.get("ajanlat@citoviso.hu")) === '["HU"]' && starvedWarmBoxes(wo, new Set()).size === 2);
  const ad = readFileSync(new URL("../src/outreach/autoDispatch.ts", import.meta.url), "utf8");
  // Production 2026-12-31: one held row ate every tick (the warm boxes sent 0 for a day) — a held / skipped row does not end the tick
  check("bekötés: a küldés által tartott / kihagyott sor után a kör a következő sorral folytatódik (korláttal)", /for \(let tries = 0; ; tries\+\+\)/.test(ad) && /\(rowStatus === "held" \|\| rowStatus === "skipped"\) && tries \+ 1 < TICK_MAX_CLAIMS && Date\.now\(\) - tickStarted < TICK_CLAIM_BUDGET_MS/.test(ad) && /return last \?\? closed \?\? \{ kind: "empty" \}/.test(ad));
  check("bekötés: a bemelegítő menet a jelöltes országokat gyűjti, a tick után a riasztó napi egyszer fut fiókonként", /for \(const r of ok\) warmCandIsos\.add/.test(ad) && /if \(warmCandIsos && tries === 0\) await warmStarvedAlert\(now, warmOpen, warmCandIsos\)/.test(ad) && /warmStarvedStep\(state, new Set\(starved\.keys\(\)\), warmOpen, day, now\)/.test(ad));
  // 2026-12-24: at 07:00 only the GR window was open → the .eu box was "starved" for an hour; a dry spell must last 90 min
  const box = "ajanlat@citoviso.eu", t0 = new Date("2026-12-24T06:00:00Z"), day = "2026-12-24";
  const open1 = new Map([["GR", box]]);
  const a = warmStarvedStep({}, new Set([box]), open1, day, t0);
  check("kifogyás: az első száraz ütem még nem riaszt, csak a kezdetét jegyzi", a.due.length === 0 && a.next[`${box}@since`] === t0.toISOString());
  const b = warmStarvedStep(a.next, new Set(), new Map([["GR", box], ["HR", box]]), day, new Date(t0.getTime() + 60 * 60_000));
  check("kifogyás: ha közben jelölt lett, a száraz szakasz törlődik", b.due.length === 0 && !(`${box}@since` in b.next));
  const c = warmStarvedStep(a.next, new Set([box]), open1, day, new Date(t0.getTime() + WARM_STARVED_AFTER_MS));
  check("kifogyás: 90 perc szárazság után riaszt, és a napot bejegyzi", c.due.length === 1 && c.next[box] === day);
  const d = warmStarvedStep(c.next, new Set([box]), open1, day, new Date(t0.getTime() + 3 * WARM_STARVED_AFTER_MS));
  check("kifogyás: naponta fiókonként egyszer", d.due.length === 0);
}

if (failures) {
  console.error(`\n⛔ dispatch-country-rotation-check: ${failures} bukás — egy ország kiéheztetheti a másikat a kiküldési sorban.`);
  process.exit(1);
}
console.log("\n✅ dispatch-country-rotation-check: az országok felváltva kapnak sort, a lemaradt ország elöl, a keretek arányában.");
