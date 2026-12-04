// THE PORTAL LETTER'S INPUTS (body_style `kereses`, owner 2026-12-04, ADR-XXXX; experimentCopy.portalParagraphs).
//
//   ① WHO gets it — one switch, PORTAL_LETTER_TARGET (app setting, no deploy needed):
//      "portal" (default) = the lead the survey found on a big portal (Booking, Szállás.hu, Airbnb) at medium or
//      stronger (portalPresence.onBigPortal — confirmed / strong / medium; weak does not count; a Google page is not
//      required); "all" = every lead. Everyone else gets today's letter unchanged.
//   ② the country's guarantee (country.guarantee_months / guarantee_free_months — the /garancia terms read the same):
//      the sentence only when both are > 0.
// The client sentence is fixed text (coordinator 12-04: no measurement gate) — nothing to read for it.
// The ADR-0563 partner proof (cachedPartnerProof) stays: today's letter to a portal lead that is not translated.

import { sql } from "kysely";
import { db } from "../db/client.js";
import { countryConfigSync } from "../country.js";
import { onBigPortal } from "../scraper/portalPresence.js";
import type { PartnerProof, PortalLetter } from "./experimentCopy.js";
import { isRankTestClient, promiseLevel, type LatestRank } from "../visibility/rankCheck.js";
import { getSetting } from "../console/appSettings.js";

/** The country's guarantee, or null (fields absent before the guarantee migration, or either one 0). */
export function guaranteeOf(country: string | null | undefined): PortalLetter["guarantee"] {
  const cfg = countryConfigSync(country) as { guaranteeMonths?: unknown; guaranteeFreeMonths?: unknown } | null;
  const months = Number(cfg?.guaranteeMonths ?? 0);
  const freeMonths = Number(cfg?.guaranteeFreeMonths ?? 0);
  return months > 0 && freeMonths > 0 ? { months, freeMonths } : null;
}

// ── ADR-0563: the partners' Google rank promise + the dated AI sentence ─────────────────────────────────────

/**
 * THE AI SENTENCE (coordinator citbc5ac2c7, owner 2026-12-04: „MINDENKÉPP, de nem kell dömsöd-re fókuszálni”):
 * „2026 decemberében a mesterséges intelligencia is elsőként ügyfelünket ajánlotta a településén, a saját honlapjával,
 * nem a portál oldalával.” (owner: no product name in it — „ChatGPT-t vegyük ki, nem kell”). NOT a machine measurement — the owner's screenshot of 2026-12-04 (ChatGPT, „szállás Dömsöd” → the
 * Duna Vibe House first, with the dunavibehouse.hu link ahead of Szállás.hu). So the sentence keeps its date and
 * states no present-tense general truth. Switch: `enabled` here; the MACHINE off-switch is the app setting
 * AI_PROOF_SETTING = "off" (`npx tsx scripts/rank-check-tick.mts --ai-proof off`), no deploy needed.
 */
export const AI_PROOF = {
  enabled: true,
  sourceDate: "2026-12-04",
  source: "a tulaj képernyőképe 2026-12-04: ChatGPT „szállás Dömsöd” → Duna Vibe House (dunavibehouse.hu) a Szállás.hu előtt",
} as const;
export const AI_PROOF_SETTING = "ai_proof_sentence";

/** Is the AI sentence on? The constant AND the app setting (anything but "off"); a failed read = off. */
export async function aiProofOn(): Promise<boolean> {
  if (!AI_PROOF.enabled) return false;
  try {
    return (await getSetting(AI_PROOF_SETTING))?.trim().toLowerCase() !== "off";
  } catch {
    return false;
  }
}

/**
 * The live paying non-test clients the rank promise speaks for (paying = a subscription, as for ②), each with its
 * latest stored rank measurement (null = never measured → the promise is left out).
 */
export async function latestClientRanks(): Promise<(LatestRank | null)[]> {
  const rows = await sql<{ siteId: string; leadName: string | null; tenantName: string | null; ownRank: number | null; checkedAt: Date | null }>`
    select s.id as "siteId", l.name as "leadName", t.display_name as "tenantName", r.own_rank as "ownRank", r.checked_at as "checkedAt"
      from site s
      join tenant t on t.id = s.tenant_id
      left join lead l on l.id = t.lead_id
      left join lateral (select own_rank, checked_at from site_rank_check c where c.site_id = s.id order by c.checked_at desc limit 1) r on true
     where s.status = 'live' and exists(select 1 from subscription x where x.tenant_id = t.id)`.execute(db);
  return rows.rows
    .filter((r) => !isRankTestClient(r.leadName, r.tenantName))
    .map((r) => (r.checkedAt ? { ownRank: r.ownRank, checkedAt: new Date(r.checkedAt) } : null));
}

/** The partner proof for every letter / offer — read once, kept 10 minutes; a failed read says nothing. */
let proofCache: { at: number; v: PartnerProof } | null = null;
export async function cachedPartnerProof(): Promise<PartnerProof> {
  if (proofCache && Date.now() - proofCache.at < 10 * 60_000) return proofCache.v;
  let rank: PartnerProof["rank"] = null;
  try {
    rank = promiseLevel(await latestClientRanks());
  } catch (e) {
    console.error(`[rank-proof] az ügyfelek Google-helyezése nem olvasható: ${(e as Error).message}`);
  }
  proofCache = { at: Date.now(), v: { rank, ai: await aiProofOn() } };
  return proofCache.v;
}

/** ① The switch: who gets the portal letter. Anything but "all" = the portal leads only; a failed read = portal. */
export const PORTAL_LETTER_TARGET = "portal_letter_target";
export type PortalLetterTarget = "portal" | "all";
export async function portalLetterTarget(): Promise<PortalLetterTarget> {
  try {
    return (await getSetting(PORTAL_LETTER_TARGET))?.trim().toLowerCase() === "all" ? "all" : "portal";
  } catch {
    return "portal";
  }
}

/** Pure: does this lead get the portal letter under `target`? */
export function portalLetterEligible(raw: Record<string, unknown> | null | undefined, target: PortalLetterTarget): boolean {
  return target === "all" || onBigPortal(raw);
}

/** The portal letter's inputs for one lead, or null (not targeted → today's letter). */
export async function portalLetterFor(raw: Record<string, unknown> | null | undefined, country: string | null | undefined): Promise<PortalLetter | null> {
  if (!portalLetterEligible(raw, await portalLetterTarget())) return null;
  return { guarantee: guaranteeOf(country) };
}
