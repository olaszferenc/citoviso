// A LETTER NEVER GOES TO AN ADDRESS THAT CANNOT RECEIVE IT (brief kezbesites-fek-20261209 ②, owner „mehet,
// mindhármat”). Measured on prod 2026-12-09: ~10% of the day's cold letters bounce (cold_mail_log: 5.1.1 the
// mailbox does not exist, 5.0.0, 5.4.4 no route to the domain), and every hard bounce counts against the
// sending domain's reputation — the open rate fell 49% → 15% (Gmail) in the same week. Two free checks, right
// before the send (sendOutreachMail):
//   1. the DOMAIN accepts mail: an MX record (not the null MX „0 .”, RFC 7505), or — without MX — an A/AAAA
//      record (RFC 5321 §5.1 implicit MX). A domain that does not exist, or has neither → not sent. A DNS
//      answer that is neither (timeout, SERVFAIL) never blocks: an unknown is not a verdict.
//   2. the ADDRESS never hard-bounced before: a cold letter to the same recipientKey answered by a permanent
//      address/route DSN (HARD_BOUNCE_RE) closes it for good. A sender-side refusal (5.7.x, „listing …”: our
//      provider's IP on a blocklist) or a full mailbox (5.2.2) is not the address's fault and does not.
// ⛔ No SMTP RCPT probe: the probe itself is a connection from our sending infrastructure that many receivers
// count as address harvesting — it would harm the reputation it is meant to protect. No paid verifier (brief).
import { Resolver } from "node:dns/promises";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { recipientKey } from "../email/address.js";

/** The DSN statuses that mean the ADDRESS (or its domain's route) does not exist — never mailed again. */
export const HARD_BOUNCE_RE = /^5\.(1\.\d+|0\.0|4\.4)$/;
/** The same rule in SQL (cold_mail_log.bounce_status) — the two must agree. */
const HARD_BOUNCE_SQL_RE = "^5\\.(1\\.[0-9]+|0\\.0|4\\.4)$";

export type DomainVerdict = { readonly kind: "ok" } | { readonly kind: "none"; readonly why: string } | { readonly kind: "unknown"; readonly why: string };

const resolver = new Resolver({ timeout: 4000, tries: 2 });

const NO_SUCH = new Set(["ENOTFOUND", "NXDOMAIN"]);
const NO_DATA = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN"]);

/** Does the domain accept mail (MX, or A/AAAA without MX)? DNS trouble → unknown (the letter goes). */
export async function mailDomainVerdict(domain: string, r: Pick<Resolver, "resolveMx" | "resolve4" | "resolve6"> = resolver): Promise<DomainVerdict> {
  const d = domain.trim().toLowerCase().replace(/\.$/, "");
  if (!d || !d.includes(".")) return { kind: "none", why: `érvénytelen domain (${domain})` }; // i18n-exempt: operátori ok
  try {
    const mx = await r.resolveMx(d);
    const real = mx.filter((x) => x.exchange && x.exchange !== ".");
    if (real.length) return { kind: "ok" };
    if (mx.length) return { kind: "none", why: `a(z) ${d} domain kifejezetten nem fogad levelet (null MX)` }; // i18n-exempt: operátori ok
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? "";
    if (NO_SUCH.has(code)) return { kind: "none", why: `a(z) ${d} domain nem létezik (DNS: ${code})` }; // i18n-exempt: operátori ok
    if (!NO_DATA.has(code)) return { kind: "unknown", why: `MX-lekérdezés: ${code || (e as Error).message}` };
  }
  // No MX: the implicit MX is the domain's own address record.
  for (const look of [() => r.resolve4(d), () => r.resolve6(d)]) {
    try {
      if ((await look()).length) return { kind: "ok" };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (!NO_DATA.has(code)) return { kind: "unknown", why: `A-lekérdezés: ${code || (e as Error).message}` };
    }
  }
  return { kind: "none", why: `a(z) ${d} domainnek nincs levelezőszervere (sem MX, sem A rekord)` }; // i18n-exempt: operátori ok
}

/** The earlier hard bounce of this address (recipientKey), if any: its status and day. */
export async function hardBounceOf(email: string): Promise<{ status: string; at: Date } | null> {
  const key = recipientKey(email);
  if (!key) return null;
  const row = await db
    .selectFrom("cold_mail_log")
    .select(["bounce_status", "bounced_at"])
    .where("address_key", "=", key)
    .where("bounced_at", "is not", null)
    .where(sql<boolean>`coalesce(bounce_status, '') ~ ${HARD_BOUNCE_SQL_RE}`)
    .orderBy("bounced_at", "desc")
    .limit(1)
    .executeTakeFirst();
  return row?.bounced_at ? { status: String(row.bounce_status), at: new Date(row.bounced_at as unknown as string) } : null;
}

/** Why the cold letter must not go to `email` (no mail domain / an earlier hard bounce), or null. */
export async function undeliverableReason(email: string): Promise<string | null> {
  const bounced = await hardBounceOf(email);
  if (bounced) {
    return `erre a címre korábban végleges visszapattanás jött (${bounced.status}, ${bounced.at.toISOString().slice(0, 10)}) — a cím nem létezik, soha többé nem küldünk rá`; // i18n-exempt: operátori ok
  }
  const domain = email.trim().split("@").pop() ?? "";
  const v = await mailDomainVerdict(domain);
  if (v.kind === "none") return `${v.why} — a levél nem mehet ki`; // i18n-exempt: operátori ok
  if (v.kind === "unknown") console.warn(`[deliverable] ${domain}: ${v.why} — a levél megy (ismeretlen ≠ ítélet)`); // i18n-exempt: operátori napló
  return null;
}
