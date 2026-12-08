// ADR-0593 — the trial login in the cold letter (owner 2026-12-08, overriding ADR-0303's „no
// password in an e-mail” and the password-less coded-link entry): the letter carries a
// USERNAME + a TEMPORARY PASSWORD; the first login with them shows ONE screen (the tick, the
// owner's own password, the subdomain name) and only THEN does the trial start and the site
// go live. Owner: „a link sem védettebb, csak bonyolultabb” — whoever holds the letter holds
// the link too; the difference is that the owner LOCKS it by setting a password of their own.
//
// Nothing is stored for the temporary password: it is DERIVED from the prospect's secret token
// (HMAC with the session secret), so the letter, the login check and a re-render of the letter
// always agree, and no table holds a plaintext or a second secret. It is accepted only while
// the lead's trial is still on offer (trialDaysOnOffer: never had a trial, not bought) — the
// first login starts the trial, after which the derived password is dead by construction and
// only the owner's own password opens the admin.
//
//   username        = lead.preview_label (unique among leads + sites, ADR-0330; it is also
//                     the subdomain of the plan link the letter carries)
//   temp password   = word-word-NNNN from HMAC(sessionSecret, "trial-login:v1:" + token)
//   first-login URL = /login/elso/<ticket>, ticket = HMAC-signed prospect id, 60 minutes

import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { checkSubdomainAvailable, isEngineArtifact } from "../conversion/provision.js";
import { labelCandidates } from "../outreach/previewLabel.js";
import { TENANT_LOGIN_URL } from "../server/ownerLogin.js";
import { trialDaysOnOffer } from "./config.js";

// Plain ASCII words: typed from a letter on a phone, no accent may be in doubt.
// prettier-ignore
const WORDS = [
  "alma", "barack", "bodza", "cseresznye", "dio", "eper", "fenyo", "gesztenye",
  "hajnal", "harmat", "hold", "ibolya", "jazmin", "kakukk", "kalasz", "kert",
  "kikelet", "kilato", "korte", "lepke", "levendula", "liget", "malna", "menta",
  "mezo", "napfeny", "narcisz", "orgona", "pacsirta", "patak", "pipacs", "rozsa",
  "rigo", "sudar", "szello", "szilva", "tavasz", "terasz", "tulipan", "volgy",
  "zsalya", "akac", "berek", "csalogany", "delibab", "erdo", "folyo", "forras",
  "galamb", "hegy", "kavics", "kikoto", "lugas", "magnolia", "nyirfa", "omlas",
  "parlag", "sas", "somfa", "tolgy", "udvar", "vadrozsa", "zapor", "zold",
] as const; // i18n-exempt: password word list (data, never a label)

const PURPOSE = "trial-login:v1:";
const TICKET_PURPOSE = "trial-first-login:v1:";
const TICKET_TTL_MS = 60 * 60_000;

function hmac(value: string): Buffer {
  return createHmac("sha256", config.sessionSecret).update(value).digest();
}

/** The temporary password of the letter sent on this prospect (deterministic, never stored). */
export function trialTempPassword(prospectToken: string): string {
  const h = hmac(PURPOSE + prospectToken);
  const a = WORDS[h[0]! % WORDS.length]!;
  let b = WORDS[h[1]! % WORDS.length]!;
  if (b === a) b = WORDS[(h[1]! + 1) % WORDS.length]!;
  const n = 1000 + (h.readUInt16BE(2) % 9000);
  return `${a}-${b}-${n}`;
}

function samePassword(typed: string, expected: string): boolean {
  const x = Buffer.from(typed.trim().toLowerCase());
  const y = Buffer.from(expected);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** What the letter prints: the username, the temporary password and where to log in. */
export interface TrialLoginCard {
  readonly username: string;
  readonly password: string;
  readonly url: string;
}

/** The letter's login card for a prospect — null when the lead has no label (no username). */
export function trialLoginCard(previewLabel: string | null | undefined, prospectToken: string): TrialLoginCard | null {
  if (!previewLabel) return null;
  return { username: previewLabel, password: trialTempPassword(prospectToken), url: TENANT_LOGIN_URL };
}

/** A lead whose temporary login matched: the prospect the letter went out on. */
export interface TrialLoginMatch {
  readonly prospectId: string;
  readonly token: string;
  readonly leadId: string;
}

/**
 * The login form's second door: is this username + password a lead's temporary trial login?
 * Only while the trial is still on offer (a started or bought trial = the temporary password
 * is dead; the owner's own password opens the admin through `authenticate`).
 */
export async function matchTrialLogin(usernameRaw: string, password: string): Promise<TrialLoginMatch | null> {
  const username = usernameRaw.trim().toLowerCase();
  if (!username || !password) return null;
  const lead = await db
    .selectFrom("lead")
    .select(["id"])
    .where(sql<boolean>`lower(preview_label) = ${username}`)
    .executeTakeFirst();
  if (!lead) return null;
  const prospects = await db
    .selectFrom("prospect")
    .select(["id", "token", "mock_artifact_id"])
    .where("lead_id", "=", lead.id)
    .orderBy("created_at", "desc")
    .execute();
  const hit = prospects.find((p) => samePassword(password, trialTempPassword(p.token)));
  if (!hit || !hit.mock_artifact_id) return null;
  const art = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", hit.mock_artifact_id).executeTakeFirst();
  if ((await trialDaysOnOffer(lead.id, isEngineArtifact(art?.inputs))) == null) return null;
  return { prospectId: hit.id, token: hit.token, leadId: lead.id };
}

// ── The first-login ticket: /login/elso/<ticket> (signed prospect id + expiry) ──

export function mintFirstLoginTicket(prospectId: string, now = Date.now()): string {
  const v = `${prospectId}.${now + TICKET_TTL_MS}`;
  return `${Buffer.from(v).toString("base64url")}.${hmac(TICKET_PURPOSE + v).toString("base64url")}`;
}

/** The prospect id of a valid, unexpired ticket — null for a forged or stale one. */
export function redeemFirstLoginTicket(ticket: string, now = Date.now()): string | null {
  const [b64, sig] = String(ticket ?? "").split(".");
  if (!b64 || !sig) return null;
  let v: string;
  try {
    v = Buffer.from(b64, "base64url").toString("utf8");
  } catch {
    return null;
  }
  const want = hmac(TICKET_PURPOSE + v);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const [id, exp] = v.split(".");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id) || !(Number(exp) > now)) return null;
  return id;
}

/** The prospect behind a ticket, while its lead's trial is still on offer. */
export async function firstLoginProspect(ticket: string): Promise<
  { prospectId: string; token: string; leadId: string; email: string | null; leadName: string; address: string | null; previewLabel: string | null; phone: string | null } | null
> {
  const id = redeemFirstLoginTicket(ticket);
  if (!id) return null;
  const p = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "prospect.id as prospectId",
      "prospect.token as token",
      "prospect.lead_id as leadId",
      "prospect.contact_email as email",
      "prospect.mock_artifact_id as artifactId",
      "lead.name as leadName",
      "lead.address as address",
      "lead.preview_label as previewLabel",
      "lead.raw as raw",
    ])
    .where("prospect.id", "=", id)
    .executeTakeFirst();
  if (!p || !p.artifactId) return null;
  const art = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", p.artifactId).executeTakeFirst();
  if ((await trialDaysOnOffer(p.leadId, isEngineArtifact(art?.inputs))) == null) return null;
  const raw = (typeof p.raw === "string" ? JSON.parse(p.raw) : p.raw) as { phone?: unknown } | null;
  return {
    prospectId: p.prospectId,
    token: p.token,
    leadId: p.leadId,
    email: p.email,
    leadName: p.leadName,
    address: p.address,
    previewLabel: p.previewLabel,
    phone: typeof raw?.phone === "string" ? raw.phone : null,
  };
}

/**
 * The subdomain the first-login screen SUGGESTS (owner 2026-12-08: „ami a Google indexáláshoz
 * kedvező”): the lodging's name + its town, the words a guest types („szállásnév + település”,
 * the search we measure, ADR-0563) — when that label is free; else the lead's own preview label
 * (already reserved for it); else the bare name.
 */
export async function suggestedSubdomain(leadId: string, name: string, address: string | null, previewLabel: string | null): Promise<string> {
  const cands = labelCandidates(name, address);
  const withCity = cands[1] && !/-\d+$/.test(cands[1]) ? cands[1] : null;
  for (const c of [withCity, previewLabel, cands[0]]) {
    if (!c) continue;
    if ((await checkSubdomainAvailable(c, leadId)).ok) return c;
  }
  return previewLabel ?? cands[0] ?? "";
}

/**
 * WHICH PLACE an address speaks for (owner 12-08, Leander: the „Elfelejtett jelszó?” letter named „leander-apartman-4”,
 * the Sárvár lead a cold letter once reached by a wrong match, while the person had asked for — and been answered about —
 * the Keszthely „leander-vendeghaz”). The rank, best first:
 *   0 — the address ITSELF asked for this place (a mock request from that address, its preview letter sent);
 *   1 — the address answered about this place (its outreach reply is stored on this lead);
 *   2 — only our cold letter reached the address with this place.
 * When the address named or answered for a place (rank 0/1), only those places count: the cold-only one is the wrong match.
 * Each row is a prospect of the lead carrying the address (the derived password is per prospect); a lead without a cold
 * letter is a candidate only through rank 0/1.
 */
export async function trialLoginRows(ident: string): Promise<{ token: string; email: string | null; artifactId: string | null; leadId: string; name: string; label: string | null; rank: number }[]> {
  const rows = await db
    .selectFrom("prospect")
    .innerJoin("lead", "lead.id", "prospect.lead_id")
    .select([
      "prospect.token as token",
      "prospect.contact_email as email",
      "prospect.mock_artifact_id as artifactId",
      "lead.id as leadId",
      "lead.name as name",
      "lead.preview_label as label",
      sql<number>`case
        when exists (select 1 from mock_request r where r.lead_id = lead.id and r.sent_at is not null and lower(trim(r.contact)) = lower(prospect.contact_email)) then 0
        when exists (select 1 from outreach_reply o where o.lead_id = lead.id and o.channel = 'email' and lower(o.sender) = lower(prospect.contact_email)) then 1
        else 2 end`.as("rank"),
    ])
    .where("prospect.contact_email", "is not", null)
    .where((eb) => eb.or([sql<boolean>`lower(lead.preview_label) = ${ident}`, sql<boolean>`lower(prospect.contact_email) = ${ident}`]))
    .orderBy("rank")
    .orderBy(sql`prospect.email_sent_at desc nulls last`)
    .orderBy("prospect.created_at", "desc")
    .limit(10)
    .execute();
  const cand = rows.map((r) => ({ ...r, rank: Number(r.rank) }));
  if (cand.some((r) => r.rank < 2)) return cand.filter((r) => r.rank < 2).slice(0, 5);
  // rank 2 counts only through a cold letter actually sent to that address (the rule before 12-08)
  const sentLeads = new Set(
    (
      await db
        .selectFrom("prospect")
        .select("lead_id")
        .where("email_sent_at", "is not", null)
        .where("lead_id", "in", cand.length ? cand.map((r) => r.leadId) : ["00000000-0000-0000-0000-000000000000"])
        .where(sql<boolean>`lower(contact_email) in (${sql.join(cand.length ? [...new Set(cand.map((r) => (r.email ?? "").toLowerCase()))] : [""])})`)
        .execute()
    ).map((x) => x.lead_id),
  );
  return cand.filter((r) => sentLeads.has(r.leadId)).slice(0, 5);
}

/**
 * „Elfelejtett jelszó?” for a lead that has no account yet (ADR-0593): the identifier is the letter's
 * username or the address our letter went to; while the trial is on offer, the trial login is mailed
 * again — ONLY to that cold-letter address. Returns the number of letters (for the log only: the page
 * answers the same either way).
 */
export async function sendTrialLoginAgain(identifierRaw: string): Promise<number> {
  const ident = identifierRaw.trim().toLowerCase();
  if (!ident) return 0;
  const rows = await trialLoginRows(ident);
  const { getEmailSender } = await import("../email/sender.js");
  const { buildTrialLoginEmail } = await import("../email/loginEmail.js");
  const { countryConfigSync, countryOfLead } = await import("../country.js");
  const { outreachLangOf } = await import("../outreach/countryOutreach.js");
  const { prepareMailLang } = await import("../i18n/mail.js");
  const seen = new Set<string>();
  let sent = 0;
  for (const r of rows) {
    if (seen.has(r.leadId) || !r.label || !r.email || !r.artifactId) continue;
    seen.add(r.leadId);
    const art = await db.selectFrom("mock_artifact").select("inputs").where("id", "=", r.artifactId).executeTakeFirst();
    const days = await trialDaysOnOffer(r.leadId, isEngineArtifact(art?.inputs));
    if (days == null) continue;
    const lang = await prepareMailLang(outreachLangOf(countryConfigSync(await countryOfLead(r.leadId))) || "hu");
    const card = trialLoginCard(r.label, r.token)!;
    await getEmailSender().send(buildTrialLoginEmail({ to: r.email, siteName: r.name, username: card.username, password: card.password, loginUrl: card.url, days, lang }));
    sent++;
  }
  return sent;
}
