// Meglévő domain bekötése (ADR-0608 — az ADR-0020 `own` ágának megvalósítása; terv:
// assets/design-refs/console/meglevo-domain/, tulaj 2026-12-01 „Domain: ok mehet”).
//
// The buyer already owns a domain (and often runs an old site and mail on it). We do NOT buy
// anything: the connection is a support THREAD, carried by the digital colleague (Neo):
//
//   awaiting_access ──(login given / transfer asked)──▶ access_given | transfer_requested
//        ▲                                                   │  colleague asks (2FA code …)
//        └──────────── question ◀─────────────────────────────┘
//   access_given / transfer_requested ──(colleague: „beállítva”)──▶ verifying ──(A record + TLS)──▶ live
//
// Rules this file keeps (owner + brief, 2026-12-01):
//  • the provider login is given ONLY on the Webcím tab, sealed at rest (secretBox, DOMAIN_CRED_KEY)
//    and deleted when the setup is done; e-mail never asks for it, and a password that arrives
//    in a message (UI or e-mail) is hidden before it is stored;
//  • only the site's address records change (apex + www A) — the mail (MX) is never touched;
//  • the one-click (Domain Connect) path is offered ONLY for a provider listed in
//    DOMAIN_CONNECT_PROVIDERS (none today): the screen promises nothing that does not work;
//  • the live switch is made by the MACHINE from measurement (A record = our server, a valid
//    certificate), never by a click.

import { promises as dnsp } from "node:dns";
import { connect as tlsConnect } from "node:tls";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { config } from "../config.js";
import { normalizeCustomDomain, checkAvailability, PLATFORM_DOMAIN } from "../domains.js";
import { sealSecret, openSecret, SecretKeyMissingError } from "./secretBox.js";
import type { DomainConnectionStatus } from "../db/schema.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Recognition — who keeps the name, where the mail is, is there a site.
// ─────────────────────────────────────────────────────────────────────────────

/** Name-server / mail-exchanger host fragments → the provider's name as the buyer knows it. */
const PROVIDERS: readonly (readonly [RegExp, string])[] = [
  [/rackhost/, "Rackhost"],
  [/tarhelypark/, "Tárhelypark"],
  [/dotroll/, "DotRoll"],
  [/websupport/, "Websupport"],
  [/mhosting/, "mhosting"],
  [/nethely/, "Nethely"],
  [/forpsi/, "Forpsi"],
  [/versanus/, "Versanus"],
  [/szerverplex|webonic/, "Webonic"],
  [/(^|\.)cloudflare\.com$/, "Cloudflare"],
  [/domaincontrol\.com$|godaddy/, "GoDaddy"],
  [/registrar-servers\.com$|namecheap/, "Namecheap"],
  [/hostinger|dns-parking\.com$/, "Hostinger"],
  [/(^|\.)ovh\.(net|com)$|ovh\.ca$/, "OVHcloud"],
  [/ui-dns\.|ionos/, "IONOS"],
  [/awsdns/, "Amazon Route 53"],
  [/azure-dns/, "Microsoft Azure"],
  [/googledomains|squarespacedns|squarespace/, "Squarespace"],
  [/wixdns|wix\.com$/, "Wix"],
  [/one\.com$/, "one.com"],
  [/digitalocean/, "DigitalOcean"],
  [/hetzner/, "Hetzner"],
  [/contabo/, "Contabo"],
];

const MAIL_PROVIDERS: readonly (readonly [RegExp, string])[] = [
  [/google\.com$|googlemail\.com$/, "Google Workspace"],
  [/outlook\.com$|office365|microsoft/, "Microsoft 365"],
  [/zoho/, "Zoho Mail"],
  [/protonmail|proton\.me/, "Proton Mail"],
];

/** The registrable part of a host name („ns1.sajatszerver.hu.” → „sajatszerver.hu”). */
function baseOf(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, "");
  const p = h.split(".");
  return p.length <= 2 ? h : p.slice(-2).join(".");
}

export function providerOfHosts(hosts: readonly string[], table = PROVIDERS): string | null {
  const hs = hosts.map((h) => h.toLowerCase().replace(/\.$/, "")).filter(Boolean);
  for (const h of hs) for (const [re, name] of table) if (re.test(h)) return name;
  return hs.length ? baseOf(hs[0]!) : null;
}

export function mailProviderOf(mx: readonly string[]): string | null {
  if (!mx.length) return null;
  const hs = mx.map((h) => h.toLowerCase().replace(/\.$/, ""));
  for (const h of hs) for (const [re, name] of MAIL_PROVIDERS) if (re.test(h)) return name;
  return providerOfHosts(hs);
}

export interface OwnDomainResolver {
  ns(domain: string): Promise<string[]>;
  mx(domain: string): Promise<string[]>;
  a(domain: string): Promise<string[]>;
  txt(name: string): Promise<string[]>;
  /** Registry view when DNS says nothing (domains.ts checkAvailability). */
  availability(domain: string): Promise<"taken" | "probably_free" | "unknown">;
}

const DNS_MISS = new Set(["ENOTFOUND", "ENODATA", "NXDOMAIN", "ESERVFAIL"]);
async function quiet<T>(p: Promise<T>, empty: T): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (DNS_MISS.has((e as { code?: string }).code ?? "")) return empty;
    throw e;
  }
}

export const realResolver: OwnDomainResolver = {
  ns: (d) => quiet(dnsp.resolveNs(d), [] as string[]),
  mx: async (d) => (await quiet(dnsp.resolveMx(d), [] as { exchange: string }[])).map((r) => r.exchange),
  a: (d) => quiet(dnsp.resolve4(d), [] as string[]),
  txt: async (n) => (await quiet(dnsp.resolveTxt(n), [] as string[][])).map((r) => r.join("")),
  availability: (d) => checkAvailability(d),
};

export interface OwnDomainInspection {
  readonly ok: true;
  readonly domain: string;
  /** true = someone holds the name (it can be connected); false = nobody (offer to buy it). */
  readonly registered: boolean;
  readonly nameservers: readonly string[];
  /** The DNS host as the buyer knows it (Rackhost, GoDaddy …) — null when the name has no NS. */
  readonly provider: string | null;
  /** Where the mail is handled; null = no MX (no mail on the name). */
  readonly mail: string | null;
  /** An address record exists on the apex or www — an old site the new one replaces. */
  readonly hasSite: boolean;
  /** The provider's Domain Connect host (recognition only). */
  readonly domainConnect: string | null;
  /** The one-click path is open: the host is in DOMAIN_CONNECT_PROVIDERS. */
  readonly oneClick: boolean;
}
export type OwnDomainCheck = OwnDomainInspection | { readonly ok: false; readonly reason: string };

export function domainConnectLiveHosts(): string[] {
  return config.domains.domainConnectLive
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Recognise a typed domain. The cleaning is the configurator's own rule (normalizeCustomDomain);
 * a platform address is refused (it is already ours); a sub-name (shop.pelda.hu) is refused —
 * only the name itself can be connected.
 */
export async function inspectOwnDomain(raw: string, r: OwnDomainResolver = realResolver): Promise<OwnDomainCheck> {
  const n = normalizeCustomDomain(raw);
  if (!n.ok || !n.domain) return { ok: false, reason: n.reason ?? "Nem használható domain név" };
  const domain: string = n.domain;
  if (domain === PLATFORM_DOMAIN || domain.endsWith(`.${PLATFORM_DOMAIN}`)) {
    return { ok: false, reason: "Ez a Citoviso-s cím — azt nem kell átkötni" };
  }
  const ns = await r.ns(domain);
  if (!ns.length && domain.split(".").length > 2) {
    const parent = domain.split(".").slice(1).join(".");
    if ((await r.ns(parent)).length) return { ok: false, reason: "Csak a teljes domain köthető át (például: pelda.hu)" };
  }
  let registered = ns.length > 0;
  if (!registered) registered = (await r.availability(domain)) === "taken";
  const [mx, a, aw, dc] = await Promise.all([
    registered ? r.mx(domain) : Promise.resolve([] as string[]),
    registered ? r.a(domain) : Promise.resolve([] as string[]),
    registered ? r.a(`www.${domain}`) : Promise.resolve([] as string[]),
    registered ? r.txt(`_domainconnect.${domain}`) : Promise.resolve([] as string[]),
  ]);
  const dcHost = dc.map((s) => s.trim().toLowerCase()).find((s) => /^[a-z0-9.-]+$/.test(s)) ?? null;
  return {
    ok: true,
    domain,
    registered,
    nameservers: ns.map((h) => h.toLowerCase().replace(/\.$/, "")),
    provider: ns.length ? providerOfHosts(ns) : null,
    mail: mailProviderOf(mx),
    hasSite: a.length > 0 || aw.length > 0,
    domainConnect: dcHost,
    oneClick: !!dcHost && domainConnectLiveHosts().includes(dcHost),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Secrets in messages — a password typed into the thread is hidden before storing.
// ─────────────────────────────────────────────────────────────────────────────

const SECRET_WORD = /(jelsz\p{L}*|password|passwort|kennwort|lozinka|lozinku|heslo|parola|contrase\p{L}a|mot de passe|senha|haslo|hasło|pw|pwd)(\s*[:=]\s*|\s+(?:is|ist|je|=|:|ez|az)?\s*)(\S+)/giu;

/** Hide password-looking values. Returns the safe text and whether anything was hidden. */
export function redactSecrets(text: string): { readonly text: string; readonly hidden: boolean } {
  let hidden = false;
  const out = String(text).replace(SECRET_WORD, (_m, w: string, sep: string) => {
    hidden = true;
    return `${w}${sep}••••••`;
  });
  return { text: out, hidden };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. The thread — rows, messages, the colleague's and the buyer's moves.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * An AUTOMATIC thread line (system / the colleague's canned text) is stored as its Hungarian
 * SOURCE + variables, never as finished Hungarian prose: the Webcím tab shows it in the tenant's
 * language (§B.18 — `threadText` runs it through the real T()). Named `T` on purpose, so the
 * catalog extractor harvests these sources like every other T(…) call.
 */
const AUTO = "auto" as const;
function T(_auto: typeof AUTO, hu: string, vars: Record<string, string> = {}): string {
  return "§" + JSON.stringify({ t: hu, v: vars });
}

export { threadText } from "./ownDomainText.js";

export const OPEN_STATUSES: readonly DomainConnectionStatus[] = [
  "awaiting_access",
  "access_given",
  "question",
  "transfer_requested",
  "verifying",
];

export interface DeskMailer {
  start(c: ConnectionRow, to: string, lang: string | undefined): Promise<void>;
  message(c: ConnectionRow, to: string, body: string, lang: string | undefined): Promise<void>;
  passwordRedacted(c: ConnectionRow, to: string, lang: string | undefined): Promise<void>;
  live(c: ConnectionRow, to: string, lang: string | undefined, hadLogin: boolean): Promise<void>;
}

export interface ConnectionRow {
  readonly id: string;
  readonly tenantId: string;
  readonly siteId: string;
  readonly domain: string;
  readonly status: DomainConnectionStatus;
  readonly provider: string | null;
  readonly mail: string | null;
  readonly hadSite: boolean | null;
  readonly hasLogin: boolean;
  readonly hasCode: boolean;
  readonly credGivenAt: Date | null;
  readonly credClearedAt: Date | null;
  readonly verifyingSince: Date | null;
  readonly dnsOkAt: Date | null;
  readonly liveAt: Date | null;
  readonly createdAt: Date;
  readonly platformHost: string | null;
}

const ROW_COLS = [
  "domain_connection.id as id",
  "domain_connection.tenant_id as tenantId",
  "domain_connection.site_id as siteId",
  "domain_connection.domain as domain",
  "domain_connection.status as status",
  "domain_connection.dns_provider as provider",
  "domain_connection.mail_provider as mail",
  "domain_connection.had_site as hadSite",
  "domain_connection.cred_enc as credEnc",
  "domain_connection.code_enc as codeEnc",
  "domain_connection.cred_given_at as credGivenAt",
  "domain_connection.cred_cleared_at as credClearedAt",
  "domain_connection.verifying_since as verifyingSince",
  "domain_connection.dns_ok_at as dnsOkAt",
  "domain_connection.live_at as liveAt",
  "domain_connection.created_at as createdAt",
  "site.slug as slug",
] as const;

function toRow(r: {
  id: string; tenantId: string; siteId: string; domain: string; status: DomainConnectionStatus;
  provider: string | null; mail: string | null; hadSite: boolean | null; credEnc: string | null; codeEnc: string | null;
  credGivenAt: Date | null; credClearedAt: Date | null; verifyingSince: Date | null; dnsOkAt: Date | null;
  liveAt: Date | null; createdAt: Date; slug: string | null;
}): ConnectionRow {
  return {
    id: r.id, tenantId: r.tenantId, siteId: r.siteId, domain: r.domain, status: r.status,
    provider: r.provider, mail: r.mail, hadSite: r.hadSite,
    hasLogin: !!r.credEnc, hasCode: !!r.codeEnc,
    credGivenAt: r.credGivenAt, credClearedAt: r.credClearedAt, verifyingSince: r.verifyingSince,
    dnsOkAt: r.dnsOkAt, liveAt: r.liveAt, createdAt: r.createdAt,
    platformHost: r.slug ? `${r.slug}.${PLATFORM_DOMAIN}` : null,
  };
}

function rowQuery() {
  return db
    .selectFrom("domain_connection")
    .innerJoin("site", "site.id", "domain_connection.site_id")
    .select([...ROW_COLS]);
}

export async function getConnection(id: string): Promise<ConnectionRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = await rowQuery().where("domain_connection.id", "=", id).executeTakeFirst();
  return r ? toRow(r as unknown as Parameters<typeof toRow>[0]) : null;
}

/** The tenant's connection on the Webcím tab: the open one, else the latest live one. */
export async function connectionForTenant(tenantId: string): Promise<ConnectionRow | null> {
  const r = await rowQuery()
    .where("domain_connection.tenant_id", "=", tenantId)
    .where("domain_connection.status", "!=", "cancelled")
    .orderBy(sql`(domain_connection.status = 'live')`)
    .orderBy("domain_connection.created_at", "desc")
    .executeTakeFirst();
  return r ? toRow(r as unknown as Parameters<typeof toRow>[0]) : null;
}

/** The connection a desk letter's subject tag points at. */
export async function connectionByTag(tag8: string): Promise<ConnectionRow | null> {
  if (!/^[0-9a-f]{8}$/.test(tag8)) return null;
  const r = await rowQuery()
    .where(sql<boolean>`replace(domain_connection.id::text, '-', '') like ${tag8 + "%"}`)
    .orderBy("domain_connection.created_at", "desc")
    .executeTakeFirst();
  return r ? toRow(r as unknown as Parameters<typeof toRow>[0]) : null;
}

export interface ThreadMessage {
  readonly id: string;
  readonly author: "tenant" | "colleague" | "system";
  readonly via: "ui" | "email";
  readonly body: string;
  readonly at: Date;
}

export async function threadOf(connectionId: string): Promise<ThreadMessage[]> {
  const rows = await db
    .selectFrom("domain_connection_message")
    .select(["id", "author", "via", "body", "created_at"])
    .where("connection_id", "=", connectionId)
    .orderBy("created_at", "asc")
    .orderBy("id", "asc")
    .execute();
  return rows.map((r) => ({ id: r.id, author: r.author, via: r.via, body: r.body, at: new Date(r.created_at as unknown as string) }));
}

async function addMessage(
  connectionId: string,
  author: "tenant" | "colleague" | "system",
  body: string,
  via: "ui" | "email" = "ui",
  sourceKey: string | null = null,
): Promise<boolean> {
  const r = await db
    .insertInto("domain_connection_message")
    .values({ connection_id: connectionId, author, via, body: body.slice(0, 8000), source_key: sourceKey })
    .onConflict((oc) => oc.column("source_key").doNothing())
    .returning("id")
    .executeTakeFirst();
  return !!r;
}

async function touch(id: string, set: Record<string, unknown>): Promise<void> {
  await db
    .updateTable("domain_connection")
    .set({ ...set, updated_at: new Date() } as never)
    .where("id", "=", id)
    .execute();
}

/** The tenant's contact address and language (for the desk letters). */
export interface DeskContactDeps {
  contact(tenantId: string): Promise<{ readonly email: string | null; readonly lang: string | undefined }>;
}

/** The colleague's automatic first line in a new thread (the start letter says the same). */
export function greetingText(provider: string | null, domain: string): string {
  return provider
    ? T(AUTO, "Jó napot! Én viszem végig ennek a címnek az átkötését: {domain}. A szolgáltatója: {provider}; ehhez a szolgáltatói belépésére lesz szükségem. Kérem, a „Belépés” dobozban adja meg — e-mailben ne küldje.", { domain, provider })
    : T(AUTO, "Jó napot! Én viszem végig ennek a címnek az átkötését: {domain}. Kérem, a „Belépés” dobozban adja meg a domain-szolgáltatója belépését — e-mailben ne küldje.", { domain });
}

export class OwnDomainError extends Error {
  constructor(readonly code: "invalid" | "not_registered" | "open_exists" | "no_site" | "state" | "no_key" | "not_found", message?: string) {
    super(message ?? code);
  }
}

/**
 * Open a connection (from a paid order, or from the Webcím tab). Idempotent per order; one open
 * connection per tenant (the unique index). The start letter goes out once, here.
 */
export async function openConnection(
  input: { readonly tenantId: string; readonly domain: string; readonly orderIntentId?: string | null },
  deps: { readonly resolver?: OwnDomainResolver; readonly mailer?: DeskMailer | null; readonly contacts?: DeskContactDeps } = {},
): Promise<ConnectionRow> {
  if (input.orderIntentId) {
    const prev = await db.selectFrom("domain_connection").select("id").where("order_intent_id", "=", input.orderIntentId).executeTakeFirst();
    if (prev) return (await getConnection(prev.id))!;
  }
  const open = await db
    .selectFrom("domain_connection")
    .select("id")
    .where("tenant_id", "=", input.tenantId)
    .where("status", "in", [...OPEN_STATUSES])
    .executeTakeFirst();
  if (open) throw new OwnDomainError("open_exists");
  const site = await db.selectFrom("site").select(["id"]).where("tenant_id", "=", input.tenantId).executeTakeFirst();
  if (!site) throw new OwnDomainError("no_site");
  const ins = await inspectOwnDomain(input.domain, deps.resolver ?? realResolver);
  if (!ins.ok) throw new OwnDomainError("invalid", ins.reason);
  if (!ins.registered) throw new OwnDomainError("not_registered");
  const row = await db
    .insertInto("domain_connection")
    .values({
      tenant_id: input.tenantId,
      site_id: site.id,
      order_intent_id: input.orderIntentId ?? null,
      domain: ins.domain,
      dns_provider: ins.provider,
      nameservers: [...ins.nameservers],
      mail_provider: ins.mail,
      had_site: ins.hasSite,
      domain_connect: ins.domainConnect,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  await addMessage(row.id, "system", T(AUTO, "Megrendelés: {domain} átkötése", { domain: ins.domain }));
  await addMessage(row.id, "colleague", greetingText(ins.provider, ins.domain));
  const c = (await getConnection(row.id))!;
  const mailer = deps.mailer === undefined ? await realMailer() : deps.mailer;
  if (mailer) {
    const who = await (deps.contacts ?? realContacts).contact(input.tenantId);
    if (who.email) await mailer.start(c, who.email, who.lang).catch((e) => console.error(`[own-domain] indító levél hiba: ${(e as Error).message}`));
  }
  console.log(`[own-domain] ÚJ átkötés ${ins.domain} (tenant ${input.tenantId}, kezeli: ${ins.provider ?? "?"}, levelezés: ${ins.mail ?? "nincs"})`);
  return c;
}

/**
 * A paid order with domain_type 'own' → open its connection (called after activation). Null when
 * the order carries no own domain. Never throws into the payment path.
 */
export async function openConnectionForOrder(orderIntentId: string): Promise<ConnectionRow | null> {
  try {
    const order = await db
      .selectFrom("order_intent")
      .select(["tenant_id", "domain_type", "domain_name"])
      .where("id", "=", orderIntentId)
      .executeTakeFirst();
    if (!order || order.domain_type !== "own" || !order.domain_name) return null;
    let tenantId = order.tenant_id;
    if (!tenantId) {
      const t = await db
        .selectFrom("order_intent")
        .innerJoin("prospect", "prospect.id", "order_intent.prospect_id")
        .innerJoin("tenant", "tenant.lead_id", "prospect.lead_id")
        .select("tenant.id as id")
        .where("order_intent.id", "=", orderIntentId)
        .executeTakeFirst();
      tenantId = t?.id ?? null;
    }
    if (!tenantId) return null;
    return await openConnection({ tenantId, domain: order.domain_name, orderIntentId });
  } catch (e) {
    console.error(`[own-domain] az átkötés nem nyílt meg (order ${orderIntentId}): ${(e as Error).message}`);
    try {
      const { alertHouse } = await import("../console/houseAlert.js");
      await alertHouse({
        tag: "own-domain",
        subject: "Meglévő domain bekötése: az átkötés nem indult el",
        text: `A(z) ${orderIntentId} rendelés saját (meglévő) domainnel jött, de a szál nem nyílt meg: ${(e as Error).message}`,
      });
    } catch {
      // the log line above is the trace
    }
    return null;
  }
}

async function openForTenant(tenantId: string): Promise<{ id: string; status: DomainConnectionStatus } | undefined> {
  return db
    .selectFrom("domain_connection")
    .select(["id", "status"])
    .where("tenant_id", "=", tenantId)
    .where("status", "in", [...OPEN_STATUSES])
    .executeTakeFirst();
}

/** The buyer gives the provider login (Webcím tab only). Sealed; the colleague is told. */
export async function giveLogin(
  tenantId: string,
  input: { readonly user: string; readonly password: string; readonly note?: string },
): Promise<void> {
  const c = await openForTenant(tenantId);
  if (!c) throw new OwnDomainError("not_found");
  if (!["awaiting_access", "access_given", "question"].includes(c.status)) throw new OwnDomainError("state");
  const user = input.user.trim().slice(0, 300);
  if (!user || !input.password) throw new OwnDomainError("invalid", "A felhasználónév és a jelszó is kell");
  let sealed: string;
  try {
    sealed = sealSecret(JSON.stringify({ user, password: input.password.slice(0, 500), note: (input.note ?? "").slice(0, 500) }), config.domains.credKey);
  } catch (e) {
    if (e instanceof SecretKeyMissingError) throw new OwnDomainError("no_key");
    throw e;
  }
  const now = new Date();
  await touch(c.id, { cred_enc: sealed, cred_given_at: now, cred_cleared_at: null, status: "access_given", tenant_event_at: now });
  await addMessage(c.id, "system", T(AUTO, "Belépés megadva (titkosítva)"));
}

/** The buyer types the one-time code the provider sent (2FA). Sealed, used once. */
export async function giveCode(tenantId: string, code: string): Promise<void> {
  const c = await openForTenant(tenantId);
  if (!c) throw new OwnDomainError("not_found");
  const digits = String(code).replace(/\s+/g, "").slice(0, 12);
  if (!/^[0-9A-Za-z]{4,12}$/.test(digits)) throw new OwnDomainError("invalid", "A kód 4–12 számjegy vagy betű");
  let sealed: string;
  try {
    sealed = sealSecret(digits, config.domains.credKey);
  } catch (e) {
    if (e instanceof SecretKeyMissingError) throw new OwnDomainError("no_key");
    throw e;
  }
  const now = new Date();
  await touch(c.id, { code_enc: sealed, status: c.status === "question" ? "access_given" : c.status, tenant_event_at: now });
  await addMessage(c.id, "system", T(AUTO, "Kód megadva"));
}

/** The buyer prefers to hand the name over (no login): the colleague arranges the transfer. */
export async function requestTransfer(tenantId: string): Promise<void> {
  const c = await openForTenant(tenantId);
  if (!c) throw new OwnDomainError("not_found");
  if (c.status === "verifying") throw new OwnDomainError("state");
  const now = new Date();
  await touch(c.id, { status: "transfer_requested", tenant_event_at: now });
  await addMessage(c.id, "tenant", T(AUTO, "Inkább átadom a domaint a Citoviso-nak."));
}

/**
 * A message of the buyer (Webcím tab or e-mail). A password in it is hidden before storing, and
 * the buyer is told (thread + letter) that it is not used.
 */
export async function tenantMessage(
  connectionId: string,
  text: string,
  opts: { readonly via?: "ui" | "email"; readonly sourceKey?: string | null; readonly mailer?: DeskMailer | null; readonly contacts?: DeskContactDeps } = {},
): Promise<{ readonly stored: boolean; readonly hidden: boolean }> {
  const body = String(text).trim();
  if (!body) return { stored: false, hidden: false };
  const red = redactSecrets(body);
  const stored = await addMessage(connectionId, "tenant", red.text, opts.via ?? "ui", opts.sourceKey ?? null);
  if (!stored) return { stored: false, hidden: red.hidden };
  await touch(connectionId, { tenant_event_at: new Date() });
  if (red.hidden) {
    await addMessage(
      connectionId,
      "colleague",
      T(AUTO, "Úgy tűnik, jelszót írt üzenetbe — kitakartuk, és nem használjuk. Kérem, a „Belépés” dobozban adja meg."),
    );
    const c = await getConnection(connectionId);
    const mailer = opts.mailer === undefined ? await realMailer() : opts.mailer;
    if (c && mailer) {
      const who = await (opts.contacts ?? realContacts).contact(c.tenantId);
      if (who.email) await mailer.passwordRedacted(c, who.email, who.lang).catch(() => undefined);
    }
  }
  return { stored: true, hidden: red.hidden };
}

/** The tenant's own thread message, resolved from the tenant (Webcím tab). */
export async function tenantMessageForTenant(tenantId: string, text: string): Promise<{ readonly stored: boolean; readonly hidden: boolean }> {
  const c = await connectionForTenant(tenantId);
  if (!c || c.status === "cancelled") throw new OwnDomainError("not_found");
  return tenantMessage(c.id, text, { via: "ui" });
}

// ── the colleague (console /domain-desk) ─────────────────────────────────────

export interface RevealedLogin {
  readonly user: string;
  readonly password: string;
  readonly note: string;
  readonly code: string | null;
}

/** Open the sealed login (and code) for the colleague. Logged in the thread; the code is spent. */
export async function revealLogin(connectionId: string, who: string): Promise<RevealedLogin | null> {
  const r = await db.selectFrom("domain_connection").select(["cred_enc", "code_enc"]).where("id", "=", connectionId).executeTakeFirst();
  if (!r?.cred_enc && !r?.code_enc) return null;
  const login = r.cred_enc ? (JSON.parse(openSecret(r.cred_enc, config.domains.credKey)) as { user: string; password: string; note?: string }) : null;
  const code = r.code_enc ? openSecret(r.code_enc, config.domains.credKey) : null;
  if (r.code_enc) await touch(connectionId, { code_enc: null });
  await addMessage(connectionId, "system", T(AUTO, "A belépést munkatársunk megnyitotta"));
  console.log(`[own-domain] belépés megnyitva: ${connectionId} (${who})`);
  return { user: login?.user ?? "", password: login?.password ?? "", note: login?.note ?? "", code };
}

/** A colleague message: into the thread AND to the buyer's mailbox. `ask` = we wait for the buyer. */
export async function colleagueSay(
  connectionId: string,
  text: string,
  opts: { readonly ask?: boolean; readonly mailer?: DeskMailer | null; readonly contacts?: DeskContactDeps } = {},
): Promise<void> {
  const body = String(text).trim();
  if (!body) return;
  const c = await getConnection(connectionId);
  if (!c) throw new OwnDomainError("not_found");
  await addMessage(connectionId, "colleague", body);
  if (opts.ask && OPEN_STATUSES.includes(c.status) && c.status !== "verifying") await touch(connectionId, { status: "question" });
  const mailer = opts.mailer === undefined ? await realMailer() : opts.mailer;
  if (mailer) {
    const who = await (opts.contacts ?? realContacts).contact(c.tenantId);
    if (who.email) {
      await mailer.message(c, who.email, body, who.lang);
      await db
        .updateTable("domain_connection_message")
        .set({ mailed_at: new Date() })
        .where("connection_id", "=", connectionId)
        .where("author", "=", "colleague")
        .where("mailed_at", "is", null)
        .execute();
    }
  }
}

/**
 * The colleague set the records (or the transfer is through): the login is DELETED now, and the
 * machine takes over — DNS, certificate, live switch (runOwnConnections).
 */
export async function markConfigured(connectionId: string, who: string): Promise<void> {
  const c = await getConnection(connectionId);
  if (!c) throw new OwnDomainError("not_found");
  if (!["awaiting_access", "access_given", "question", "transfer_requested"].includes(c.status)) throw new OwnDomainError("state");
  const now = new Date();
  await touch(connectionId, {
    status: "verifying",
    verifying_since: now,
    cred_enc: null,
    code_enc: null,
    cred_cleared_at: c.hasLogin ? now : null,
  });
  await addMessage(connectionId, "system", c.hasLogin ? T(AUTO, "Beállítás kész — a belépését töröltük") : T(AUTO, "Beállítás kész"));
  console.log(`[own-domain] beállítva: ${c.domain} (${who}) → ellenőrzés`);
}

export async function cancelConnection(connectionId: string, who: string, reason: string): Promise<void> {
  const c = await getConnection(connectionId);
  if (!c) throw new OwnDomainError("not_found");
  if (c.status === "live" || c.status === "cancelled") throw new OwnDomainError("state");
  await touch(connectionId, { status: "cancelled", cred_enc: null, code_enc: null, cred_cleared_at: c.hasLogin ? new Date() : null });
  await addMessage(connectionId, "system", T(AUTO, "Lezárva élesítés nélkül"));
  if (reason) await addMessage(connectionId, "colleague", reason);
  console.log(`[own-domain] lezárva: ${c.domain} (${who})`);
}

/** The relay's list: connections where the buyer did something the colleague has not seen. */
export async function pendingForColleague(): Promise<{ id: string; domain: string; status: DomainConnectionStatus; tenantEventAt: Date }[]> {
  const rows = await db
    .selectFrom("domain_connection")
    .select(["id", "domain", "status", "tenant_event_at", "handed_at"])
    .where("status", "in", ["awaiting_access", "access_given", "question", "transfer_requested"])
    .where("tenant_event_at", "is not", null)
    .where((eb) => eb.or([eb("handed_at", "is", null), eb("handed_at", "<", eb.ref("tenant_event_at"))]))
    .orderBy("tenant_event_at", "asc")
    .execute();
  return rows.map((r) => ({ id: r.id, domain: r.domain, status: r.status, tenantEventAt: r.tenant_event_at! }));
}

export async function markHanded(ids: readonly string[], at = new Date()): Promise<void> {
  if (!ids.length) return;
  await db.updateTable("domain_connection").set({ handed_at: at }).where("id", "in", [...ids]).execute();
}

export async function nameserversOf(id: string): Promise<string[]> {
  const r = await db.selectFrom("domain_connection").select("nameservers").where("id", "=", id).executeTakeFirst();
  return r?.nameservers ?? [];
}

export async function listConnections(): Promise<ConnectionRow[]> {
  const rows = await rowQuery().orderBy(sql`(domain_connection.status in ('live','cancelled'))`).orderBy("domain_connection.created_at", "desc").limit(200).execute();
  return rows.map((r) => toRow(r as unknown as Parameters<typeof toRow>[0]));
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. The machine — measure, go live, alert.
// ─────────────────────────────────────────────────────────────────────────────

export interface LiveCheckDeps {
  /** Apex A records. */
  a(domain: string): Promise<string[]>;
  /** A valid certificate is served for the name. */
  tlsOk(domain: string): Promise<boolean>;
  targetIp(): string;
  rerender(tenantId: string): Promise<unknown>;
  alert(subject: string, text: string): Promise<unknown>;
  now(): Date;
}

export function tlsOk(domain: string): Promise<boolean> {
  return new Promise((resolve) => {
    const s = tlsConnect({ host: domain, port: 443, servername: domain, timeout: 8000, rejectUnauthorized: true }, () => {
      const ok = s.authorized;
      s.destroy();
      resolve(ok);
    });
    s.on("error", () => {
      s.destroy();
      resolve(false);
    });
    s.on("timeout", () => {
      s.destroy();
      resolve(false);
    });
  });
}

const realLiveDeps: LiveCheckDeps = {
  a: (d) => realResolver.a(d),
  tlsOk,
  targetIp: () => config.domains.serverIp.trim(),
  rerender: async (t) => (await import("../tenant/editor.js")).rerenderTenantSnapshot(t, { as: "live" }),
  alert: async (subject, text) => (await import("../console/houseAlert.js")).alertHouse({ tag: "own-domain", subject, text }),
  now: () => new Date(),
};

const STUCK_MS = 24 * 3600_000;

/**
 * One pass (the 2-minute domain timer): verifying rows are measured (A record = our server →
 * the certificate job may issue; valid certificate → LIVE), and a thread waiting over 24 h is
 * reported to the house once.
 */
export async function runOwnConnections(
  deps: LiveCheckDeps = realLiveDeps,
  mailDeps: { readonly mailer?: DeskMailer | null; readonly contacts?: DeskContactDeps } = {},
): Promise<{ domain: string; status: string }[]> {
  const out: { domain: string; status: string }[] = [];
  const rows = await db
    .selectFrom("domain_connection")
    .select(["id", "domain", "status", "tenant_id", "site_id", "dns_ok_at", "created_at", "tenant_event_at", "verifying_since", "alerted_at", "cred_cleared_at"])
    .where("status", "in", [...OPEN_STATUSES])
    .execute();
  const now = deps.now();
  const ip = deps.targetIp();
  for (const r of rows) {
    if (r.status === "verifying") {
      if (!ip) {
        out.push({ domain: r.domain, status: "verifying (nincs DOMAIN_TARGET_IP)" });
      } else {
        const a = await deps.a(r.domain).catch(() => [] as string[]);
        const pointed = a.includes(ip);
        if (pointed && !r.dns_ok_at) await touch(r.id, { dns_ok_at: now });
        if (!pointed && r.dns_ok_at) await touch(r.id, { dns_ok_at: null });
        if (pointed && (await deps.tlsOk(r.domain))) {
          await goLive(r.id, deps, mailDeps);
          out.push({ domain: r.domain, status: "live" });
          continue;
        }
        out.push({ domain: r.domain, status: pointed ? "verifying (tanúsítványra vár)" : "verifying (a cím még nem ide mutat)" });
      }
    } else {
      out.push({ domain: r.domain, status: r.status });
    }
    const since = (r.status === "verifying" ? r.verifying_since : r.tenant_event_at ?? r.created_at) as Date | null;
    if (!r.alerted_at && since && now.getTime() - new Date(since).getTime() > STUCK_MS) {
      await deps
        .alert(
          `Meglévő domain bekötése 24 órája áll: ${r.domain}`,
          `A(z) ${r.domain} átkötése 24 órája ebben az állapotban van: ${r.status}. Konzol: /domain-desk/${r.id}`,
        )
        .catch(() => undefined);
      await touch(r.id, { alerted_at: now });
    }
  }
  return out;
}

async function goLive(
  id: string,
  deps: LiveCheckDeps,
  mailDeps: { readonly mailer?: DeskMailer | null; readonly contacts?: DeskContactDeps },
): Promise<void> {
  const c = await getConnection(id);
  if (!c) return;
  const now = deps.now();
  await db
    .updateTable("site")
    .set({ custom_domain: c.domain, custom_domain_status: "live" })
    .where("id", "=", c.siteId)
    .execute();
  await touch(id, { status: "live", live_at: now, cred_enc: null, code_enc: null });
  await addMessage(id, "system", T(AUTO, "A honlap az új címen él"));
  await deps.rerender(c.tenantId).catch((e) => console.error(`[own-domain] újrarenderelés hiba: ${(e as Error).message}`));
  const mailer = mailDeps.mailer === undefined ? await realMailer() : mailDeps.mailer;
  if (mailer) {
    const who = await (mailDeps.contacts ?? realContacts).contact(c.tenantId);
    if (who.email) await mailer.live(c, who.email, who.lang, !!c.credClearedAt || !!c.credGivenAt).catch(() => undefined);
  }
  console.log(`[own-domain] ÉL: ${c.domain}`);
}

/** Names the certificate job must cover: verifying rows whose A record already points here. */
export async function certificateNames(): Promise<string[]> {
  const rows = await db
    .selectFrom("domain_connection")
    .select("domain")
    .where("status", "=", "verifying")
    .where("dns_ok_at", "is not", null)
    .execute();
  return rows.map((r) => r.domain.toLowerCase());
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Real mailer + contacts (lazy: the e-mail layer pulls the i18n packs).
// ─────────────────────────────────────────────────────────────────────────────

export const realContacts: DeskContactDeps = {
  async contact(tenantId) {
    const u = await db
      .selectFrom("tenant_user")
      .select(["contact_email"])
      .where("tenant_id", "=", tenantId)
      .where("contact_email", "is not", null)
      .executeTakeFirst();
    const { langForTenant, prepareMailLang } = await import("../i18n/mail.js");
    const lang = await prepareMailLang(await langForTenant(tenantId));
    return { email: u?.contact_email ?? null, lang };
  },
};

async function realMailer(): Promise<DeskMailer> {
  const m = await import("../email/domainDeskEmail.js");
  const { getEmailSender } = await import("../email/sender.js");
  const { logTenantMessage } = await import("../tenant/messages.js");
  const send = async (c: ConnectionRow, msg: Awaited<ReturnType<typeof m.buildDeskMessageEmail>>) => {
    await getEmailSender().send(msg);
    await logTenantMessage({
      tenantId: c.tenantId,
      channel: "email",
      kind: "domain",
      subject: msg.subject,
      bodyText: msg.text,
      recipient: msg.to,
      relatedKind: "domain_connection",
      relatedId: c.id,
    });
  };
  return {
    start: (c, to, lang) =>
      send(c, m.buildDeskStartEmail({ to, connectionId: c.id, domain: c.domain, provider: c.provider, mail: c.mail, platformHost: c.platformHost, lang })),
    message: (c, to, body, lang) => send(c, m.buildDeskMessageEmail({ to, connectionId: c.id, domain: c.domain, body, lang })),
    passwordRedacted: (c, to, lang) => send(c, m.buildDeskPasswordRedactedEmail({ to, connectionId: c.id, domain: c.domain, lang })),
    live: (c, to, lang, hadLogin) =>
      send(c, m.buildDeskLiveEmail({ to, connectionId: c.id, domain: c.domain, platformHost: c.platformHost, hadLogin, lang })),
  };
}
