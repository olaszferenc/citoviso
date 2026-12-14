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

// ── Receiver refusals and dead-mailbox domains (brief megnyitas-zuhanas-20261214, measured on prod) ──────────────
// 12-07..12-14: 45 cold letters bounced (4.6%; 12-13/14 ~6%, Gmail tolerates ~2%). Three patterns, all in our own
// cold_mail_log:
//   · citromail.hu 16 letters → 14 bounced: its mail system (mailcore, also indamail.hu) refuses our relay's IP
//     („listing 5.7.1”), and the next day's letter to the same address / domain bounced again (6 such repeats);
//   · a 5.7.x content/policy refusal of an ADDRESS was retried next day and refused again (pension-gradina.de,
//     boutiquehotelcenter.hu);
//   · old Hungarian mailbox providers delete unused mailboxes: 12-01..12-14 an address there found by NAME or on a
//     portal bounced for good 8/30 (freemail.hu) and 8/26 (citromail.hu), one on the lead's OWN site 0/9; Gmail
//     0.5–1.7% from every source. Measured per domain from our own log, so a new such provider is caught too.
// No SMTP RCPT probe: port 25 is closed both on the dev host and on prod (measured 12-14), and from the sending
// relay it would count as harvesting.

/** A refusal by the receiver of OUR sending side: the relay's IP listed, or a 5.7.x policy/content refusal. */
export const RECEIVER_REFUSAL_SQL_RE = "(listing|^5\\.7\\.)";
/** A receiver that refused our relay: no letter to that domain / mail-host group for this many days… */
export const DOMAIN_REFUSAL_DAYS = 14;
/** …once it did so at least this often (one stray refusal must not close Gmail for two weeks). */
export const DOMAIN_REFUSAL_MIN = 2;
/** An address that refused a letter (5.7.x): not mailed again for this many days. */
export const ADDRESS_REFUSAL_DAYS = 30;
/** Dead-mailbox domain: over this window, at least MIN letters and at least RATE hard bounces. */
export const DEAD_DOMAIN_DAYS = 90;
export const DEAD_DOMAIN_MIN = 5;
export const DEAD_DOMAIN_RATE = 0.2;
/** The evidence kinds that show the address is in use TODAY (the lead's own site / domain, or the lead asked). */
export const FRESH_EVIDENCE: ReadonlySet<string> = new Set(["own_site", "own_domain", "requested"]);

/** The mail-host group of a domain: the registrable tail (last two labels) of its preferred MX, or the domain itself. */
export function mailGroupOf(domain: string, mx: readonly { exchange: string; priority: number }[]): string {
  const best = [...mx].filter((x) => x.exchange && x.exchange !== ".").sort((a, b) => a.priority - b.priority)[0];
  if (!best) return domain;
  return best.exchange.toLowerCase().replace(/\.$/, "").split(".").slice(-2).join(".");
}

const groupCache = new Map<string, Promise<string>>();
/** mailGroupOf over DNS, cached per process; DNS trouble → the domain alone (never blocks by itself). */
export function mailGroup(domain: string, r: Pick<Resolver, "resolveMx"> = resolver): Promise<string> {
  const d = domain.trim().toLowerCase();
  let hit = groupCache.get(d);
  if (!hit) {
    hit = r.resolveMx(d).then((mx) => mailGroupOf(d, mx), () => d);
    groupCache.set(d, hit);
  }
  return hit;
}

export interface DeliverySignals {
  /** A 5.7.x / listing refusal of THIS address within ADDRESS_REFUSAL_DAYS. */
  readonly addressRefusal: { status: string; at: Date } | null;
  /** Relay-IP refusals („listing”) within DOMAIN_REFUSAL_DAYS: refused domain → count, last status and day. */
  readonly refusedDomains: ReadonlyMap<string, { status: string; at: Date; n: number }>;
  /** This domain's letters (send path, addresses without fresh evidence) and their hard bounces within DEAD_DOMAIN_DAYS. */
  readonly domainLetters: number;
  readonly domainHardBounces: number;
  /** The lead's stored contact evidence kind for this address (contactEvidence.kind), or null. */
  readonly evidenceKind: string | null;
}

/**
 * Pure: the receiver-side verdict from the signals. `groupOf` maps a domain to its mail-host group, so one
 * refusal by mailcore (citromail.hu) also holds indamail.hu.
 */
export async function receiverVerdict(domain: string, sig: DeliverySignals, groupOf: (d: string) => Promise<string>): Promise<string | null> {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  if (sig.addressRefusal) {
    return `ez a cím ${day(sig.addressRefusal.at)}-n elutasította a levelünket (${sig.addressRefusal.status}) — ${ADDRESS_REFUSAL_DAYS} napig nem küldünk rá újra`; // i18n-exempt: operátori ok
  }
  const d = domain.toLowerCase();
  if (sig.refusedDomains.size) {
    const g = await groupOf(d);
    let n = 0;
    let last: { rd: string; status: string; at: Date } | null = null;
    for (const [rd, r] of sig.refusedDomains) {
      if (rd !== d && (await groupOf(rd)) !== g) continue;
      n += r.n;
      if (!last || r.at > last.at) last = { rd, status: r.status, at: r.at };
    }
    if (last && n >= DOMAIN_REFUSAL_MIN) {
      const via = last.rd === d ? "" : ` (ugyanaz a levelezőszerver: ${g}, mint a(z) ${last.rd})`;
      return `a(z) ${d} levelezőrendszere${via} ${DOMAIN_REFUSAL_DAYS} nap alatt ${n}× elutasította a küldőnket, utoljára ${day(last.at)}-n (${last.status}) — ${DOMAIN_REFUSAL_DAYS} napig nem küldünk oda`; // i18n-exempt: operátori ok
    }
  }
  if (sig.domainLetters >= DEAD_DOMAIN_MIN && sig.domainHardBounces / sig.domainLetters >= DEAD_DOMAIN_RATE && !FRESH_EVIDENCE.has(sig.evidenceKind ?? "")) {
    const pct = Math.round((100 * sig.domainHardBounces) / sig.domainLetters);
    return `a(z) ${d} postafiókjai gyakran megszűntek (${DEAD_DOMAIN_DAYS} nap: ${sig.domainHardBounces}/${sig.domainLetters} = ${pct}% végleges visszapattanás), a cím pedig nem a szállás saját honlapjáról igazolt (${sig.evidenceKind ?? "nincs forrás"}) — nem küldjük`; // i18n-exempt: operátori ok
  }
  return null;
}

/** The signals from cold_mail_log (+ the lead's evidence), as of `now`. */
export async function deliverySignals(email: string, leadId: string | null, now: Date = new Date()): Promise<DeliverySignals> {
  const key = recipientKey(email);
  const domain = (key ?? email).split("@").pop()?.toLowerCase() ?? "";
  const ms = 86_400_000;
  const addr = key
    ? await db
        .selectFrom("cold_mail_log")
        .select(["bounce_status", "bounced_at"])
        .where("address_key", "=", key)
        .where("bounced_at", ">", new Date(now.getTime() - ADDRESS_REFUSAL_DAYS * ms))
        .where("bounced_at", "<", now)
        .where(sql<boolean>`coalesce(bounce_status, '') ~ ${RECEIVER_REFUSAL_SQL_RE}`)
        .orderBy("bounced_at", "desc")
        .limit(1)
        .executeTakeFirst()
    : undefined;
  // A content/policy refusal (5.7.x without „listing”) speaks for the address; a listing for the whole mail system.
  const refused = await sql<{ d: string; status: string; at: Date; n: number }>`
    select split_part(address_key, '@', 2) as d, (array_agg(bounce_status order by bounced_at desc))[1] as status,
           max(bounced_at) as at, count(*)::int as n
      from cold_mail_log
     where bounced_at > ${new Date(now.getTime() - DOMAIN_REFUSAL_DAYS * ms)} and bounced_at < ${now}
       and coalesce(bounce_status, '') ~ 'listing'
     group by 1`.execute(db);
  // Only letters of the send path (the 0172 backfill rows never had their DSNs matched) to addresses WITHOUT fresh
  // evidence: the domain's own-site addresses are alive, the name/portal-found ones are what dies (measured 12-14).
  const stats = await sql<{ n: number; b: number }>`
    select count(*)::int as n, count(*) filter (where coalesce(c.bounce_status, '') ~ ${HARD_BOUNCE_SQL_RE} and c.bounced_at < ${now})::int as b
      from cold_mail_log c
      left join lead l on l.id = c.lead_id
     where split_part(c.address_key, '@', 2) = ${domain} and c.source = 'send'
       and coalesce(l.raw->'contactEvidence'->>'kind', '') not in ('own_site', 'own_domain', 'requested')
       and c.sent_at > ${new Date(now.getTime() - DEAD_DOMAIN_DAYS * ms)} and c.sent_at < ${now}`.execute(db);
  const ev = leadId
    ? await sql<{ k: string | null; e: string | null }>`select raw->'contactEvidence'->>'kind' as k, raw->'contactEvidence'->>'email' as e from lead where id = ${leadId}`.execute(db)
    : null;
  const evRow = ev?.rows[0];
  const evidenceKind = evRow?.k && key && recipientKey(evRow.e ?? "") === key ? evRow.k : null;
  return {
    addressRefusal: addr?.bounced_at ? { status: String(addr.bounce_status), at: new Date(addr.bounced_at as unknown as string) } : null,
    refusedDomains: new Map(refused.rows.map((r) => [r.d, { status: r.status, at: new Date(r.at), n: Number(r.n) }])),
    domainLetters: Number(stats.rows[0]?.n ?? 0),
    domainHardBounces: Number(stats.rows[0]?.b ?? 0),
    evidenceKind,
  };
}

/** Why the cold letter must not go to `email` (no mail domain / an earlier hard bounce / a receiver refusal / a dead-mailbox domain), or null. */
export async function undeliverableReason(email: string, leadId: string | null = null): Promise<string | null> {
  const bounced = await hardBounceOf(email);
  if (bounced) {
    return `erre a címre korábban végleges visszapattanás jött (${bounced.status}, ${bounced.at.toISOString().slice(0, 10)}) — a cím nem létezik, soha többé nem küldünk rá`; // i18n-exempt: operátori ok
  }
  const domain = email.trim().split("@").pop() ?? "";
  const v = await mailDomainVerdict(domain);
  if (v.kind === "none") return `${v.why} — a levél nem mehet ki`; // i18n-exempt: operátori ok
  if (v.kind === "unknown") console.warn(`[deliverable] ${domain}: ${v.why} — a levél megy (ismeretlen ≠ ítélet)`); // i18n-exempt: operátori napló
  return receiverVerdict(domain, await deliverySignals(email, leadId), (d) => mailGroup(d));
}
