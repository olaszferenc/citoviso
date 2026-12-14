// „Országok / Árazás” 4. fázis (0155; terv assets/design-refs/console/orszagok-arazas/ ⑪): the country's
// DISPATCH RULES as the „Kiküldés” tab edits them — the form → a draft, its validation, the count of the
// leads that qualify under it („holnaptól ennyi lead felel meg”), and the write. One truth: the count uses
// the same SQL pieces the dispatcher's claim uses (mockPhotoGate, the site class), parametrised by the draft.
import { sql } from "kysely";
import {
  countryConfig,
  DISPATCH_RULE_KEYS,
  DISPATCH_SITES,
  LETTER_KINDS,
  refreshCountries,
  type CountryConfig,
  type CountryDispatch,
  type DispatchSite,
  type LetterKind,
} from "./country.js";
import { COUNTRY_CHANNELS } from "./countryRules.js";
import { db } from "./db/client.js";
import { LEAD_COUNTRY_SQL } from "./db/leadCountrySql.js";
import { T } from "./i18n/mail.js";
import { LEAD_OWN_PHOTOS_SQL } from "./outreach/mockPhotoGate.js";
import { countrySenderName } from "./outreach/countrySender.js";

/** What the tab edits: the dispatch rules plus the existing row columns it owns (quota, window, guarantee). */
export interface DispatchDraft extends CountryDispatch {
  readonly dailyQuota: number;
  readonly sendWindowFrom: number;
  readonly sendWindowTo: number;
  /** 0176 (ADR-0560): the direct-guest guarantee the offer makes in this country (0 = none). */
  readonly guaranteeMonths: number;
  readonly guaranteeFreeMonths: number;
  /** 0186 (ADR-0593): the free trial's length in days in this country. */
  readonly trialDays: number;
}

/** The admin's bounds of the guarantee (the 0176 CHECKs say the same). */
export const GUARANTEE_MONTHS_MAX = 36;
export const GUARANTEE_FREE_MONTHS_MAX = 24;
/** The admin's bounds of the trial length (the 0186 CHECK says the same). */
export const TRIAL_DAYS_MIN = 1;
export const TRIAL_DAYS_MAX = 90;
/** A country row from before 0186 (no column) shows this — the column's default, 2 months. */
export const TRIAL_DAYS_DEFAULT = 60;

export type DispatchErrors = Partial<Record<"minOwnPhotos" | "sites" | "channels" | "dailyQuota" | "window" | "weekdays" | `days_${LetterKind}` | "nonOpener" | "rules" | "senderName" | "guarantee" | "trialDays", string>>;

/** A day mask from the form's checked day bits (unknown values are dropped). */
const maskOf = (vals: readonly string[]): number => vals.reduce((m, v) => (/^(1|2|4|8|16|32|64)$/.test(v) ? m | Number(v) : m), 0);

export function draftOfConfig(c: CountryConfig): DispatchDraft {
  return {
    ...c.dispatch,
    dailyQuota: c.dailyQuota,
    sendWindowFrom: c.sendWindowFrom,
    sendWindowTo: c.sendWindowTo,
    guaranteeMonths: c.guaranteeMonths,
    guaranteeFreeMonths: c.guaranteeFreeMonths,
    trialDays: c.trialDays ?? TRIAL_DAYS_DEFAULT,
  };
}

const int = (v: string | null, def: number): number => (v !== null && /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : v === null ? def : NaN);

/** The tab's form → a draft (unknown values stay visible as NaN / filtered, the validation names them). */
export function draftFromDispatchForm(form: URLSearchParams, base: DispatchDraft): DispatchDraft {
  const sites = form.getAll("sites").filter((s): s is DispatchSite => (DISPATCH_SITES as readonly string[]).includes(s));
  const channels = form.getAll("channels").filter((c) => (COUNTRY_CHANNELS as readonly string[]).includes(c));
  const weekdays = maskOf(form.getAll("weekdays"));
  // 0185: each later letter's days; a form without a letter's field (an older page) keeps the stored days.
  const letterDays = Object.fromEntries(
    LETTER_KINDS.map((k) => [k, form.has(`days_${k}_sent`) ? maskOf(form.getAll(`days_${k}`)) : base.letterDays[k]]),
  ) as unknown as CountryDispatch["letterDays"];
  const rule = (k: string): boolean => form.get(`rule_${k}`) === "1";
  return {
    minOwnPhotos: int(form.get("minOwnPhotos"), base.minOwnPhotos),
    photoMode: form.get("photoMode") === "own_town" ? "own_town" : "own",
    stockOk: form.get("stockOk") === "1",
    sites,
    channels,
    approval: form.get("approval") === "auto" ? "auto" : "owner",
    rules: Object.fromEntries(DISPATCH_RULE_KEYS.map((k) => [k, rule(k)])) as CountryDispatch["rules"],
    weekdays,
    letterDays,
    skipHolidays: form.get("skipHolidays") === "1",
    nonOpener: {
      on: form.get("nonOpenerOn") === "1",
      days: int(form.get("nonOpenerDays"), base.nonOpener.days),
      count: 1,
      dailyCap: int(form.get("nonOpenerCap"), base.nonOpener.dailyCap),
    },
    escalationFollowup: form.get("escalationFollowup") === "1",
    dailyQuota: int(form.get("dailyQuota"), base.dailyQuota),
    sendWindowFrom: int(form.get("windowFrom"), base.sendWindowFrom),
    sendWindowTo: int(form.get("windowTo"), base.sendWindowTo),
    guaranteeMonths: int(form.get("guaranteeMonths"), base.guaranteeMonths),
    guaranteeFreeMonths: int(form.get("guaranteeFreeMonths"), base.guaranteeFreeMonths),
    trialDays: int(form.get("trialDays"), base.trialDays),
  };
}

/** field → console-language error; {} = it may be saved. */
export function validateDispatch(d: DispatchDraft, cfg: CountryConfig, lang = "hu"): DispatchErrors {
  const e: DispatchErrors = {};
  if (!Number.isInteger(d.minOwnPhotos) || d.minOwnPhotos < 1 || d.minOwnPhotos > 20) e.minOwnPhotos = T(lang, "1 és 20 közötti egész szám.");
  if (!d.sites.length) e.sites = T(lang, "Legalább egy kör kell — különben semmi nem megy ki.");
  if (!d.channels.length) e.channels = T(lang, "Legalább egy csatorna kell.");
  else if (d.channels.some((c) => !cfg.outreachChannels.includes(c))) e.channels = T(lang, "Csak az országban élő csatorna kapcsolható be (az ország adatai között).");
  else if (!d.channels.includes("email")) e.channels = T(lang, "Az e-mail nem kapcsolható ki: a kiküldő ma csak e-mailt küld (tulaj 2026-11-20).");
  if (!Number.isInteger(d.dailyQuota) || d.dailyQuota < 0 || d.dailyQuota > 5000) e.dailyQuota = T(lang, "0 és 5000 közötti egész szám.");
  if (
    !Number.isInteger(d.sendWindowFrom) || !Number.isInteger(d.sendWindowTo) ||
    d.sendWindowFrom < 0 || d.sendWindowTo > 24 || d.sendWindowFrom >= d.sendWindowTo
  ) e.window = T(lang, "Órák 0–24 között, a kezdés korábbi a zárásnál.");
  if (!d.weekdays) e.weekdays = T(lang, "Legalább egy nap kell — különben ez a levél soha nem megy ki.");
  for (const k of LETTER_KINDS) if (!d.letterDays[k]) e[`days_${k}`] = T(lang, "Legalább egy nap kell — különben ez a levél soha nem megy ki.");
  if (!Number.isInteger(d.nonOpener.days) || d.nonOpener.days < 1 || d.nonOpener.days > 90) e.nonOpener = T(lang, "A késleltetés 1 és 90 nap között.");
  else if (!Number.isInteger(d.nonOpener.dailyCap) || d.nonOpener.dailyCap < 0 || d.nonOpener.dailyCap > 5000) e.nonOpener = T(lang, "A napi keret 0 és 5000 között.");
  // ADR-0521 (owner 2026-11-30): without a sender of its own a foreign country's sending cannot be switched on —
  // the name is entered on the country's data editor (Megkeresés step), never borrowed from HU.
  if (!countrySenderName(cfg.iso2) && (d.dailyQuota > 0 || d.nonOpener.on)) {
    e.senderName = T(lang, "Nincs saját feladónév — a kiküldés nem kapcsolható be. Add meg az ország adatainál (Megkeresés › Feladó neve).");
  }
  // ADR-0529 (coordinator 2026-11-30): a missing country mailbox does NOT block the switch — the letter goes from
  // the lane's box meanwhile (sender.ts resolveSendFrom), the readiness is yellow and the house is alerted.
  // ADR-0560 (tulaj 2026-12-03): the guarantee is on (both numbers > 0) or off (both 0) — a window without free
  // months, or free months without a window, promises nothing the terms page could state.
  if (
    !Number.isInteger(d.guaranteeMonths) || d.guaranteeMonths < 0 || d.guaranteeMonths > GUARANTEE_MONTHS_MAX ||
    !Number.isInteger(d.guaranteeFreeMonths) || d.guaranteeFreeMonths < 0 || d.guaranteeFreeMonths > GUARANTEE_FREE_MONTHS_MAX
  ) e.guarantee = T(lang, "Az idő 0 és {a}, az ingyen hónap 0 és {b} közötti egész szám.", { a: GUARANTEE_MONTHS_MAX, b: GUARANTEE_FREE_MONTHS_MAX });
  else if ((d.guaranteeMonths > 0) !== (d.guaranteeFreeMonths > 0)) e.guarantee = T(lang, "Mindkettő 0 (nincs garancia), vagy mindkettő legalább 1.");
  if (!Number.isInteger(d.trialDays) || d.trialDays < TRIAL_DAYS_MIN || d.trialDays > TRIAL_DAYS_MAX) {
    e.trialDays = T(lang, "A próba hossza {a} és {b} nap közötti egész szám.", { a: TRIAL_DAYS_MIN, b: TRIAL_DAYS_MAX });
  }
  if (!d.rules.noMailNoSend) e.rules = T(lang, "Az „e-mail cím nélkül nem küldünk” szabály nem kapcsolható ki: a kiküldőben nincs mobil-ág (tulaj 2026-11-20).");
  return e;
}

/** The leads of the country that qualify under `d` NOW (not yet contacted, not blocked, with an e-mail). */
export interface DispatchCount {
  readonly own: number;
  readonly town: number;
  readonly total: number;
}

/**
 * The count the tab shows („holnaptól ennyi lead felel meg”) — the claim's own pieces: own photos
 * (mockPhotoGate.LEAD_OWN_PHOTOS_SQL) against the draft's minimum, the <N branch only in own_town mode,
 * the site class among the draft's classes, an e-mail address (no e-mail = no send, 11-20). The mock,
 * render and quality gates filter on top (the tab says so).
 */
export async function countEligible(iso: string, d: Pick<DispatchDraft, "minOwnPhotos" | "photoMode" | "sites">): Promise<DispatchCount> {
  return countFromHistogram(await eligibleHistogram(iso), d);
}

/** One cell of the eligible histogram: the leads of one site class with exactly `own` own photos. */
export interface EligibleCell {
  readonly site: string;
  readonly own: number;
  readonly n: number;
}

/**
 * The emailed, not blocked, not yet contacted leads of a country, counted per site class × own photo
 * count — EVERY draft's count folds from it (countFromHistogram), so the console counts the country ONCE
 * (a full pass over `lead`, 1,5–4 s in production, 2026-12-14) in its background snapshot, and the live
 * check of the „Kiküldés” form answers any minimum / photo mode / site set at once.
 */
export async function eligibleHistogram(iso: string): Promise<EligibleCell[]> {
  const r = await sql<{ site: string; own: number | null; n: string }>`
    select x.site, x.own, count(*) as n from (
      select (case
               when l.qualification = 'no_site' or l.raw->>'websiteStatus' in ('none', 'portal_only') then 'no_site'
               when l.qualification = 'outdated' then 'outdated'
               when l.qualification = 'modern' then 'modern'
               else 'unclassified' end) as site,
             ${LEAD_OWN_PHOTOS_SQL} as own
        from lead l
       where ${LEAD_COUNTRY_SQL} = ${iso}
         and l.contact_block_at is null
         and l.lifecycle_status not in ('disqualified','terminated')
         and (btrim(coalesce(l.raw->>'email','')) <> ''
              or (jsonb_typeof(l.raw->'otherEmails') = 'array'
                  and exists (select 1 from jsonb_array_elements_text(l.raw->'otherEmails') e where btrim(e) <> '')))
         and not exists (select 1 from prospect p where p.lead_id = l.id
               and (p.email_sent_at is not null or p.sms_sent_at is not null or p.mms_sent_at is not null))
    ) x group by x.site, x.own`.execute(db);
  // A NULL photo count is neither >= nor < any minimum in SQL — it never counted; it does not here either.
  return r.rows.filter((x) => x.own != null).map((x) => ({ site: x.site, own: Number(x.own), n: Number(x.n) }));
}

/** A draft's count from the histogram (the same claim as the per-draft query it replaces). */
export function countFromHistogram(h: readonly EligibleCell[], d: Pick<DispatchDraft, "minOwnPhotos" | "photoMode" | "sites">): DispatchCount {
  const sites = new Set(d.sites);
  let own = 0;
  let few = 0;
  for (const c of h) {
    if (!sites.has(c.site as (typeof d.sites)[number])) continue;
    if (c.own >= d.minOwnPhotos) own += c.n;
    else few += c.n;
  }
  const town = d.photoMode === "own_town" ? few : 0;
  return { own, town, total: own + town };
}

/** The console name of a later letter (the „Kiküldés” tab's row label). */
export function letterName(lang: string, k: LetterKind): string {
  return k === "nonOpener"
    ? T(lang, "Nem nyitóknak szóló levél")
    : k === "trial"
      ? T(lang, "Próba-levelek")
      : k === "behavior"
        ? T(lang, "Viselkedés-üzenet")
        : T(lang, "Eszkalációs emlékeztető");
}

/** The changes of a draft against the stored row, as operator-language lines „Most → Új”. */
export function dispatchChanges(a: DispatchDraft, b: DispatchDraft, lang = "hu"): { label: string; from: string; to: string }[] {
  const onOff = (v: boolean): string => (v ? T(lang, "be") : T(lang, "ki"));
  const site = (x: string): string =>
    x === "no_site" ? T(lang, "nincs honlap") : x === "outdated" ? T(lang, "elavult honlap") : x === "modern" ? T(lang, "modern honlap") : T(lang, "besorolatlan");
  const chan = (x: string): string => (x === "email" ? T(lang, "E-mail") : x === "whatsapp" ? T(lang, "WhatsApp") : x === "viber" ? T(lang, "Viber") : x.toUpperCase());
  const days = (m: number): string =>
    [T(lang, "H"), T(lang, "K"), T(lang, "Sze"), T(lang, "Cs"), T(lang, "P"), T(lang, "Szo"), T(lang, "V")].filter((_, i) => m & (1 << i)).join(" ") || "—";
  const rows: [string, string, string][] = [
    [T(lang, "Minimum saját kép"), String(a.minOwnPhotos), String(b.minOwnPhotos)],
    [T(lang, "Milyen lead mehet"), a.photoMode === "own" ? T(lang, "csak saját képes") : T(lang, "saját + településképes"), b.photoMode === "own" ? T(lang, "csak saját képes") : T(lang, "saját + településképes")],
    [T(lang, "MINTA-kép galéria-/szobahelyen"), onOff(a.stockOk), onOff(b.stockOk)],
    [T(lang, "Honlap szerinti kör"), a.sites.map(site).join(" → ") || "—", b.sites.map(site).join(" → ") || "—"],
    [T(lang, "Csatornák"), a.channels.map(chan).join(" → ") || "—", b.channels.map(chan).join(" → ") || "—"],
    [T(lang, "Napi keret"), String(a.dailyQuota), String(b.dailyQuota)],
    [T(lang, "Jóváhagyás"), a.approval === "auto" ? T(lang, "Automata") : T(lang, "Tulaj-jóváhagyás"), b.approval === "auto" ? T(lang, "Automata") : T(lang, "Tulaj-jóváhagyás")],
    ...DISPATCH_RULE_KEYS.map((k): [string, string, string] => [`${T(lang, "Feltétel")}: ${k}`, onOff(a.rules[k]), onOff(b.rules[k])]),
    [T(lang, "Napok: hideg első levél"), days(a.weekdays), days(b.weekdays)],
    ...LETTER_KINDS.map((k): [string, string, string] => [`${T(lang, "Napok")}: ${letterName(lang, k)}`, days(a.letterDays[k]), days(b.letterDays[k])]),
    [T(lang, "Órák"), `${a.sendWindowFrom}–${a.sendWindowTo}`, `${b.sendWindowFrom}–${b.sendWindowTo}`],
    [T(lang, "Ünnepnapon szünet"), onOff(a.skipHolidays), onOff(b.skipHolidays)],
    [T(lang, "Nem-nyitó levél"), onOff(a.nonOpener.on), onOff(b.nonOpener.on)],
    [T(lang, "Nem-nyitó késleltetés (nap)"), String(a.nonOpener.days), String(b.nonOpener.days)],
    [T(lang, "Nem-nyitó napi keret"), String(a.nonOpener.dailyCap), String(b.nonOpener.dailyCap)],
    [T(lang, "Eszkalációs levél"), onOff(a.escalationFollowup), onOff(b.escalationFollowup)],
    [T(lang, "Garancia: ennyi hónap alatt"), String(a.guaranteeMonths), String(b.guaranteeMonths)],
    [T(lang, "Garancia: ingyen hónap"), String(a.guaranteeFreeMonths), String(b.guaranteeFreeMonths)],
    [T(lang, "Ingyenes próba (nap)"), String(a.trialDays), String(b.trialDays)],
  ];
  return rows.filter(([, x, y]) => x !== y).map(([label, from, to]) => ({ label, from, to }));
}

/** Write the draft to the row (validated by the caller) and refresh the snapshot. */
export async function saveDispatch(iso: string, d: DispatchDraft): Promise<void> {
  await db
    .updateTable("country")
    .set({
      dispatch_min_own_photos: d.minOwnPhotos,
      dispatch_photo_mode: d.photoMode,
      dispatch_stock_ok: d.stockOk,
      dispatch_sites: JSON.stringify(d.sites) as never,
      dispatch_channels: JSON.stringify(d.channels) as never,
      dispatch_approval: d.approval,
      dispatch_rules: JSON.stringify(d.rules) as never,
      send_weekdays: d.weekdays,
      nonopener_weekdays: d.letterDays.nonOpener,
      trial_weekdays: d.letterDays.trial,
      behavior_weekdays: d.letterDays.behavior,
      escalation_weekdays: d.letterDays.escalation,
      skip_holidays: d.skipHolidays,
      nonopener_on: d.nonOpener.on,
      nonopener_days: d.nonOpener.days,
      nonopener_daily_cap: d.nonOpener.dailyCap,
      escalation_followup: d.escalationFollowup,
      daily_quota: d.dailyQuota,
      send_window_from: d.sendWindowFrom,
      send_window_to: d.sendWindowTo,
      guarantee_months: d.guaranteeMonths,
      guarantee_free_months: d.guaranteeFreeMonths,
      trial_days: d.trialDays,
      updated_at: new Date(),
    })
    .where("iso2", "=", iso)
    .execute();
  await refreshCountries();
}

/** The stored row's draft (null = no row). */
export async function storedDispatch(iso: string): Promise<{ cfg: CountryConfig; draft: DispatchDraft } | null> {
  const cfg = await countryConfig(iso);
  return cfg ? { cfg, draft: draftOfConfig(cfg) } : null;
}
