// ADR-0593 (owner 2026-12-08) — the first login with the letter's temporary password: the
// one screen (subdomain + own password + tick) and its submit, which starts the trial on the
// chosen address with the owner's own password. The routes live in src/server/public.ts
// (/login → matchTrialLogin → /login/elso/<ticket>); this module holds the logic, so the
// public server only sends what it gets back.

import { MIN_PASSWORD_LENGTH } from "../auth/passwordLink.js";
import { checkSubdomainAvailable } from "../conversion/provision.js";
import { countryConfig, countryOfLead } from "../country.js";
import { db } from "../db/client.js";
import { RESERVED_SLUGS } from "../domains.js";
import { T } from "../i18n/mail.js";
import { TRIAL_CLICKWRAP_V1 } from "../legal.js";
import { countryLegalPack } from "../legalPackCountry.js";
import { firstLoginPage, firstLoginResponsibility, type FirstLoginErrors, type FirstLoginView } from "../server/adminViews.js";
import { trialDaysForLead } from "./config.js";
import { startTrial, trialPhoneRequired, type TrialError } from "./start.js";
import { firstLoginProspect, suggestedSubdomain } from "./trialLogin.js";

export type FirstLoginOutcome =
  | { readonly kind: "page"; readonly status: number; readonly html: string }
  /** The trial started: log this owner in and send them to the admin. */
  | { readonly kind: "started"; readonly tenantUserId: string }
  /** The ticket is stale / forged, or the trial is no longer on offer → the login page. */
  | { readonly kind: "dead" };

async function viewOf(ticket: string, lang: string, posted: URLSearchParams | null): Promise<FirstLoginView | null> {
  const p = await firstLoginProspect(ticket);
  if (!p) return null;
  const iso = await countryOfLead(p.leadId);
  const row = await countryConfig(iso);
  const pack = await countryLegalPack(iso);
  return {
    ticket,
    siteName: p.leadName,
    days: await trialDaysForLead(p.leadId),
    sub: posted?.get("sub")?.trim() ?? (await suggestedSubdomain(p.leadId, p.leadName, p.address, p.previewLabel)),
    name: posted?.get("name")?.trim() ?? "",
    phone: posted?.get("phone")?.trim() ?? p.phone ?? "",
    phoneRequired: trialPhoneRequired(row),
    email: p.email ?? "",
    clickwrap: pack ? pack.t(TRIAL_CLICKWRAP_V1) : TRIAL_CLICKWRAP_V1,
  };
}

/** GET /login/elso/<ticket>. */
export async function firstLoginGet(ticket: string, lang: string): Promise<FirstLoginOutcome> {
  const v = await viewOf(ticket, lang, null);
  if (!v) return { kind: "dead" };
  return { kind: "page", status: 200, html: firstLoginPage(v, lang) };
}

function startErrorText(lang: string, e: TrialError): FirstLoginErrors {
  switch (e) {
    case "invalid_name":
      return { name: T(lang, "Adja meg a nevét.") };
    case "invalid_phone":
      return { phone: T(lang, "Ellenőrizze a telefonszámot.") };
    case "terms_required":
    case "photo_rights_required":
      return { terms: T(lang, "A próba indításához pipálja be a nyilatkozatot.") };
    case "in_progress":
      return { start: T(lang, "A próba indítása már folyamatban van. Próbálja újra egy perc múlva.") };
    default:
      return { start: T(lang, "A próbát most nem sikerült elindítani. Munkatársunk értesítést kapott, hamarosan jelentkezünk.") };
  }
}

/** The refusal of checkSubdomainAvailable in the reader's language (its own texts are Hungarian literals). */
function subReason(lang: string, normalized: string): string {
  if (!normalized) return T(lang, "Adjon meg legalább egy betűt vagy számot.");
  if (normalized.length < 3) return T(lang, "Legalább 3 karakter kell.");
  if (RESERVED_SLUGS.has(normalized)) return T(lang, "Ez a név fenntartott.");
  return T(lang, "Ez az aldomain már foglalt.");
}

/** POST /login/elso/<ticket>: validate, start the trial on the chosen subdomain with the owner's password. */
export async function firstLoginPost(ticket: string, lang: string, form: URLSearchParams): Promise<FirstLoginOutcome> {
  const v = await viewOf(ticket, lang, form);
  if (!v) return { kind: "dead" };
  const p = await firstLoginProspect(ticket);
  if (!p) return { kind: "dead" };
  const errors: FirstLoginErrors = {};
  const pw = form.get("password") ?? "";
  if (pw.length < MIN_PASSWORD_LENGTH) errors.password = T(lang, "Legalább 8 karakter.");
  else if (pw !== (form.get("password2") ?? "")) errors.password = T(lang, "A két jelszó nem egyezik.");
  const sub = await checkSubdomainAvailable(v.sub, p.leadId);
  if (!sub.ok) errors.sub = subReason(lang, sub.normalized);
  if (form.get("terms") !== "1") errors.terms = T(lang, "A próba indításához pipálja be a nyilatkozatot.");
  if (!v.email) errors.start = T(lang, "A próbát most nem sikerült elindítani. Munkatársunk értesítést kapott, hamarosan jelentkezünk.");
  const page = (e: FirstLoginErrors, status = 400): FirstLoginOutcome => ({
    kind: "page",
    status,
    html: firstLoginPage({ ...v, sub: sub.normalized || v.sub }, lang, e),
  });
  if (Object.keys(errors).length) return page(errors);

  const r = await startTrial(p.token, {
    name: v.name,
    email: v.email,
    phone: v.phone,
    aszfAccepted: true,
    photoRightsAccepted: true,
    clickwrap: true,
    preferredSlug: sub.normalized,
    ownerPassword: pw,
    ownerResponsibility: firstLoginResponsibility(lang),
  });
  if (!r.ok) return page(startErrorText(lang, r.error), r.error === "invalid_name" || r.error === "invalid_phone" ? 400 : 409);
  const user = await db
    .selectFrom("tenant_user")
    .select("id")
    .where("tenant_id", "=", r.tenantId)
    .orderBy("created_at", "asc")
    .executeTakeFirst();
  if (!user) return page({ start: T(lang, "A próbát most nem sikerült elindítani. Munkatársunk értesítést kapott, hamarosan jelentkezünk.") }, 500);
  return { kind: "started", tenantUserId: user.id };
}
