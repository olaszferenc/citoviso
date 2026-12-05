// CONTACT HOLD OF AN APPROVED ROW (ADR-0539, coordinator 2026-12-03): a row the owner already said Mehet to
// (status 'queued', a resend included) whose address is not proven (contactUnproven) or carries another
// lodging's name (contradictionHold) is not mailed: the evidence runner puts it on hold with the reason. The
// owner's Mehet is for the LEAD and is not lost — once the lead's address is proven (a new one the supply found,
// or the same one verified), the row goes back to the queue with its own earlier note (a resend stays a resend;
// the plan did not change, so the owner's approval of it lives on, ADR-0549 — the send still checks it).
// Pure: the runner (scripts/contact-evidence-run.mts) reads the rows and writes the decisions.

import { ADDRESS_RULE, contactUnproven, contradictionHold, hasContactEvidence, normEmail } from "../scraper/contactEvidence.js";
import { isReservedTestMailbox } from "../scraper/foreignMailbox.js";

/** The note prefix of a row held here — the runner releases ONLY these. */
export const CONTACT_HOLD_PREFIX = "KONTAKT-TARTÁS: ";
/** Between the hold's reason and the row's own earlier note (restored on release). */
export const CONTACT_HOLD_BEFORE = " ⟨előtte⟩ ";

export interface ContactHoldRow {
  readonly status: string;
  readonly note: string | null;
  readonly name: string;
  readonly city: string | null;
  readonly country: string | null;
  readonly email: string | null;
  readonly evidence: { readonly email?: string | null; readonly kind?: string | null; readonly contraRule?: number | string | null; readonly addrRule?: number | string | null } | null;
  readonly triedEmail: string | null;
}

/** Why this lead's address may not be mailed now (Hungarian), or null. */
export function contactHoldReason(r: Omit<ContactHoldRow, "status" | "note">): string | null {
  const email = (r.email ?? "").trim();
  if (!email) return "nincs e-mail-cím";
  if (isReservedTestMailbox(email)) return null;
  if (contactUnproven({ email, evidenceEmail: r.evidence?.email ?? null, triedEmail: r.triedEmail })) {
    return `a(z) ${email.toLowerCase()} nem igazolt kontakt — másik címet keresünk`;
  }
  const contra = contradictionHold(email, { name: r.name, city: r.city, country: r.country }, r.evidence);
  if (contra) return contra;
  // A page evidence judged by an older address rule (ADDRESS_RULE): not mailed until the runner judged it by today's
  // (coordinator 2026-12-05: the send judges by the rules of the moment — the Borostyán's portal page was rule 1's).
  const ev = r.evidence;
  if (ev && normEmail(ev.email) === normEmail(email) && ["portal", "named_web", "own_domain"].includes(ev.kind ?? "") && Number(ev.addrRule ?? 0) < ADDRESS_RULE) {
    return `a(z) ${email.toLowerCase()} bizonyítéka régebbi címszabállyal készült — a futtató a mai szabállyal újraítéli`;
  }
  return null;
}

/**
 * The SEND's and every queue filler's contact gate (coordinator 2026-12-05: „a queued sor is a kapu alá tartozik”):
 * today's rules (contactHoldReason), and the address PROVEN — one never looked at is not mailed either. A row it stops
 * goes the hold way (contactHoldDecisionNote → KONTAKT-TARTÁS), and the runner puts it back once proven.
 */
export function contactSendHold(r: Omit<ContactHoldRow, "status" | "note">): string | null {
  const reason = contactHoldReason(r);
  if (reason) return reason;
  const email = (r.email ?? "").trim();
  if (isReservedTestMailbox(email)) return null;
  if (!hasContactEvidence({ email, evidenceEmail: r.evidence?.email ?? null })) return `a(z) ${email.toLowerCase()} még nem igazolt kontakt — a futtató megnézi`;
  return null;
}

/** The note of a row the contact gate holds (the runner releases ONLY these), its earlier note kept for the release. */
export function contactHoldNote(reason: string, earlier: string | null): string {
  return `${CONTACT_HOLD_PREFIX}${reason}; a tulaj Mehet-je él: igazolt címmel a sor magától visszaáll (ADR-0539)${CONTACT_HOLD_BEFORE}${earlier ?? ""}`.slice(0, 1000);
}

/** What to do with a queued row or a row held here: hold it (new note), release it (restored note), or nothing. */
export function contactHoldDecision(r: ContactHoldRow): { readonly to: "held" | "queued"; readonly note: string } | null {
  const reason = contactHoldReason(r);
  const note = r.note ?? "";
  if (r.status === "queued") {
    // A row never looked at is not held (contactUnproven): the runner looks at it first.
    if (!reason || reason === "nincs e-mail-cím") return null;
    return { to: "held", note: contactHoldNote(reason, note) };
  }
  // Released only on a PROVEN address: a new one not looked at yet is not unproven, but not proven either.
  const proven = hasContactEvidence({ email: r.email, evidenceEmail: r.evidence?.email ?? null }) || isReservedTestMailbox(r.email);
  if (r.status === "held" && note.startsWith(CONTACT_HOLD_PREFIX) && !reason && proven) {
    const i = note.indexOf(CONTACT_HOLD_BEFORE);
    const before = i >= 0 ? note.slice(i + CONTACT_HOLD_BEFORE.length) : "";
    return { to: "queued", note: (before || "tulaj jóváhagyta · igazolt címmel újra a sorban (ADR-0539)").slice(0, 1000) };
  }
  return null;
}
