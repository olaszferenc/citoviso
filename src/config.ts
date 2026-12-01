// Central configuration. Reads from process.env; no external deps.
// Keep this the single source of env access so the rest of the code stays pure.

import { existsSync, readdirSync } from "node:fs";

// Load .env into process.env for local dev (Node built-in, no dotenv package).
// In prod (managed cloud) there is no .env and real env vars are already set —
// hence the guard. This is the single place env is loaded, before any read.
try {
  (process as { loadEnvFile?: (path?: string) => void }).loadEnvFile?.();
} catch {
  // no .env file present — rely on the ambient environment
}

function env(key: string, fallback = ""): string {
  const v = process.env[key];
  return v === undefined || v === "" ? fallback : v;
}

/**
 * Newest installed Playwright-Chromium of the CURRENT user. The old literal
 * default pointed at another user's cache with a version pinned — when that
 * revision was upgraded away, every scrape/screenshot died until CHROMIUM_PATH
 * was hand-set (2026-09-03). Detection over pinning: any installed revision
 * beats a dead path; CHROMIUM_PATH still overrides.
 */
function detectChromium(): string {
  const home = env("HOME", "/root");
  const root = `${home}/.cache/ms-playwright`;
  try {
    const revs = readdirSync(root)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort((a, b) => Number(b.slice("chromium-".length)) - Number(a.slice("chromium-".length)));
    for (const d of revs) {
      const bin = `${root}/${d}/chrome-linux64/chrome`;
      if (existsSync(bin)) return bin;
    }
  } catch {
    // no cache dir — fall through to the empty default (callers fail loudly)
  }
  return "";
}

/**
 * Every Impresszum field the law names (Eker.tv. 4. §) is present. Read directly
 * from env rather than from `config.legalEntity` so this can back the derived
 * `termsUrl` getter without the object referring to itself mid-construction.
 */
export function isLegalEntityComplete(): boolean {
  return LEGAL_ENTITY_KEYS.every((k) => env(k) !== "");
}

/** The env keys that must all be filled for the legal pages to be publishable. */
export const LEGAL_ENTITY_KEYS = [
  "LEGAL_ENTITY_NAME",
  "LEGAL_ENTITY_ADDRESS",
  "LEGAL_ENTITY_REG_NUMBER",
  "LEGAL_ENTITY_TAX_NUMBER",
  "LEGAL_ENTITY_EMAIL",
] as const;

export const config = {
  /** Chromium binary used by Playwright for scraping + screenshotting. */
  chromiumPath: env("CHROMIUM_PATH", detectChromium()),
  /**
   * ADR-0472 depth hero: the depth model (Depth Anything V2 Small, int8 ONNX, 27 MB). Not in git —
   * `npx tsx scripts/depth-model-fetch.mts` downloads it and checks its sha256. Missing file →
   * no depth maps are made and every page keeps its static cover (the feature is inert).
   */
  depthModelPath: env("DEPTH_MODEL_PATH", "models/depth-anything-v2-small-int8.onnx"),
  // Local, free photo classifier (CLIP ViT-B/32 vision encoder, int8) — attraction / document /
  // toilet pictures leave the mock (src/media/photoKind.ts). Not in git: copied to models/ like the
  // depth model (sha256 583fd111…9299, Xenova/clip-vit-base-patch32 onnx/vision_model_quantized.onnx).
  photoKindModelPath: env("PHOTO_KIND_MODEL_PATH", "models/clip-vit-b32-vision-q8.onnx"),
  // Local object detector (YOLOX-tiny COCO, Apache-2.0, sha256 427cc366…70b0f7): cars, people, toilets, beds in a photo.
  photoObjectsModelPath: env("PHOTO_OBJECTS_MODEL_PATH", "models/yolox_tiny.onnx"),
  /**
   * ADR-0472 / ADR-0476: who gets the depth hero (the moving cover) in mock generation.
   *   "all"        — every mock of the three outreach templates (owner 2026-11-24, after the live
   *                  test: „mindenki kapja meg”) — the DEFAULT
   *   "experiment" — the old 50/50 split by lead id (also the legacy DEPTH_HERO_EXPERIMENT=1)
   *   "off"        — no mock gets a depth map
   */
  depthHero: ((): "all" | "experiment" | "off" => {
    const v = env("DEPTH_HERO", "").trim().toLowerCase();
    if (v === "off" || v === "experiment" || v === "all") return v;
    return env("DEPTH_HERO_EXPERIMENT", "") === "1" ? "experiment" : "all";
  })() as "all" | "experiment" | "off",
  /**
   * PostgreSQL connection string. When set (prod/managed cloud) it wins over the
   * per-field `pg` defaults below. Empty locally → the embedded dev cluster is used.
   */
  databaseUrl: env("DATABASE_URL"),
  /** Local dev Postgres defaults (embedded cluster on a unix socket). */
  pg: {
    host: env("PGHOST", "/tmp"),
    port: Number(env("PGPORT", "5433")),
    user: env("PGUSER", "postgres"),
    password: env("PGPASSWORD"),
    database: env("PGDATABASE", "citoviso_dev"),
  },
  /** Outreach email transport (planned). */
  smtpUrl: env("SMTP_URL"),
  outreachFrom: env("OUTREACH_FROM"),
  /**
   * The COLD-OUTREACH LANE (owner, 2026-11-18; src/outreach/coldLane.ts has the why): the cold
   * letter, its non-opener follow-up, the behaviour message and the escalation go out over THIS
   * transport, from THIS mailbox, DKIM-signed with OUR key (the hosting's "DKIM enabled" switch
   * signs nothing — measured 2026-11-18), and every link in them starts with `baseUrl`. Customer
   * mail (login, invoices, booking) stays on SMTP_URL / OUTREACH_FROM. All unset → no lane, the
   * old single-transport behaviour.
   */
  coldOutreach: {
    /** smtp://user:pass@host:587?requireTLS=true of the cold mailbox. */
    smtpUrl: env("COLD_OUTREACH_SMTP_URL"),
    /** `Citoviso <ajanlat@getcitoviso.com>` — a mailbox ON the cold domain (SPF/DKIM/DMARC alignment). */
    from: env("COLD_OUTREACH_FROM"),
    /** https://getcitoviso.com — the links' origin; the edge routes it like the platform host. */
    baseUrl: env("COLD_OUTREACH_BASE_URL"),
    /** DKIM selector (`cit1`) whose public key sits at <selector>._domainkey.<cold domain>. */
    dkimSelector: env("COLD_OUTREACH_DKIM_SELECTOR"),
    /** PEM file of the matching private key (mode 600, outside the repo). */
    dkimKeyFile: env("COLD_OUTREACH_DKIM_KEY_FILE"),
    /**
     * ORSZÁGONKÉNTI POSTAFIÓK (owner 2026-11-30, ADR-0529; src/outreach/countryMailbox.ts): every country's
     * cold letter leaves from a mailbox of its own sender name (ana.kovacic@<cold domain>).
     * `mailboxProvider`: 'mock' (default — dev and the gates: the mailbox is only recorded, no API call)
     * | 'websupport' (prod: the hosting's mailbox API creates it). Like REGISTRAR_PROVIDER: a local run never
     * creates a real mailbox.
     */
    mailboxProvider: env("COLD_MAILBOX_PROVIDER", "mock"),
    /**
     * The secret every country mailbox's password is DERIVED from (HMAC per address — countryMailbox.ts).
     * One env value on the prod box (SMTP) and on the dev box (the replies collector's IMAP); no
     * per-mailbox password is stored anywhere. Rotating it = re-running the provisioning (it re-sets them).
     */
    mailboxKey: env("COLD_MAILBOX_KEY"),
    /** The hosting service id and the cold domain's id under it (the mailbox API's path). */
    mailboxHostingId: env("COLD_MAILBOX_HOSTING_ID"),
    mailboxDomainId: env("COLD_MAILBOX_DOMAIN_ID"),
  },
  /**
   * From address for guest booking mail (approved plan 2026-09-06):
   * foglalas@citoviso.com once the Zoho alias exists. MUST be a verified alias of
   * the SMTP account or Zoho rejects the send — empty falls back to OUTREACH_FROM,
   * so an unset env never breaks booking mail.
   */
  bookingFrom: env("BOOKING_FROM"),
  /**
   * Email delivery adapter (ADR-0022): 'mock' writes messages to outbox/ for local
   * end-to-end testing; 'smtp' sends for real (needs SMTP_URL + a sending domain,
   * a tulaj-external prerequisite). Defaults to 'mock' until creds exist.
   */
  emailProvider: env("EMAIL_PROVIDER", "mock"),
  /**
   * SMS delivery adapter (ADR-0080 ⑦): 'mock' writes to outbox-sms/; 'gammu'
   * enqueues through the GSM modem on this dev box (gammu-smsd-inject → the
   * daemon sends). ⚠️ The SIM is shared with Mineral; prod (no modem) must stay
   * off 'gammu' until the queue→local-relay slice exists.
   */
  smsProvider: env("SMS_PROVIDER", "mock"),
  /**
   * MMS delivery adapter (ADR-0083): 'mock' writes to outbox-mms/; 'cli' runs the
   * proven `sudo mms-send` on THIS Debian box (the modem never leaves it —
   * docs/mms-send.md). ~60–90 s per send, exclusive modem access. 'queue'
   * (ADR-0282, prod) enqueues into mms_outbox; the Debian-box relay
   * (scripts/mms-relay.mts) sends it over the SMS relay's pull/ack secret.
   */
  mmsProvider: env("MMS_PROVIDER", "mock"),
  /**
   * Bearer secret of the SMS-relay pull/ack API (ADR-0080 ⑦): the Debian-box
   * relay drains the prod sms_outbox with it. Empty = the endpoints do not exist.
   */
  smsRelaySecret: env("SMS_RELAY_SECRET"),
  /**
   * gammu-smsd's SQL store on THIS Debian box (ADR-0332): the relays read its
   * outbox/sentitems to learn whether an injected SMS really LEFT the modem — the
   * pair's companion SMS is acked, and the next MMS is pulled, only on that proof.
   * The same database/user as /etc/gammu-smsd-inject.conf. Empty user = the relays
   * cannot verify delivery (the MMS relay then refuses to send).
   */
  gammuDb: {
    host: env("GAMMU_DB_HOST", "localhost"),
    name: env("GAMMU_DB_NAME", "minereal_sms"),
    user: env("GAMMU_DB_USER"),
    password: env("GAMMU_DB_PASSWORD"),
  },
  /**
   * COLD-SMS ALLOWLIST (ADR-0082, owner decision 2026-08-29). Comma-separated
   * phone numbers the outreach SMS may reach; empty = no restriction.
   *
   * Why it exists: the SIM is shared with Mineral, so a lead sees an unfamiliar
   * number and cannot reply "STOP" to a handled inbox — the only opt-out is the
   * link. Until a dedicated number + inbound handling exist, the whole path stays
   * live (so it can be tested end to end) but reaches only these numbers.
   * ⚠️ Applies to the OUTREACH channel only; dunning SMS to paying tenants is a
   * different legal act (existing contract) and is not restricted here.
   */
  outreachSmsAllowlist: env("OUTREACH_SMS_ALLOWLIST", ""),
  /**
   * OWNER TEST PHONES (ADR-0319, owner decision 2026-10-04). Comma-separated numbers
   * the owner tests the mobile channel with. On a lead whose name starts with
   * "[TESZT]" such a number is exempt from the shared-contact gate (it sits on several
   * test leads by design), and OFF the live host also from the number-level opt-out.
   * A real lead carrying the same number gets NO exemption. Unlike the allowlist this
   * restricts nothing — it is safe to set on the live host.
   */
  outreachTestPhones: env("OUTREACH_TEST_PHONES", ""),
  /**
   * Pilot copy of the MOBILE outreach (owner request, 2026-10-05): every cold
   * outreach SMS and MMS that leaves for a lead is sent once more to this number,
   * the mobile twin of EMAIL_BCC. Empty = off, which is the post-pilot state.
   * Only the outreach channel (pair MMS + SMS, standalone SMS) — operator alerts
   * and tenant notices are not copied.
   */
  outreachCopyPhone: env("OUTREACH_COPY_PHONE", ""),
  /**
   * TEMPORARY owner switch (2026-09-30, live funnel test): "1" lifts the mobile send
   * windows — the 8–20 SMS window, the pair head-room rule and the 19:30 MMS pull
   * cutoff — for EVERY number. E-mail windows (escalation reminder) are untouched.
   * Remove the line from .env when the test is over; empty = the normal rules.
   */
  mobileSendWindowOff: env("MOBILE_SEND_WINDOW_OFF", "") === "1",
  /**
   * The free-trial LAPSE notice (src/trial/lapseNotice.ts, migration 0170): "1" sends the letter
   * that tells a trialist their trial ended. Empty (default) = the hourly tick runs it DRY — it
   * only logs who is due, sends nothing and claims nothing — until the owner approves the wording.
   */
  trialLapseNoticeLive: env("TRIAL_LAPSE_NOTICE_LIVE", "") === "1",
  /**
   * The "Ezt az oldalt a Citoviso készítette" credit strip on GENERATED MOCKS (ADR-0318).
   * Owner, 2026-10-04: "a mockok ne generáljanak egyelőre citoviso-s reklámot" — off by
   * default; "1" brings it back. Live tenant pages keep the strip regardless (ADR-0032 ④);
   * the legal demo framing / "Készítette:" identification is NOT this strip and stays.
   * Same switch: the legacy generator paths' "— készült a Citoviso motorral" footer tail
   * (render.ts, renderVaried.ts, aiMock/mockFromCorpus prompts); "Előzetes terv" stays.
   */
  mockCitovisoCredit: env("MOCK_CITOVISO_CREDIT", "") === "1",
  /**
   * The owner's personal number for INTERNAL alerts (ADR-0098: AAM-cap SMS).
   * ⚠️ NOT the modem's own SIM — self-loopback measurably never arrives
   * (ADR-0095 finding). Empty = the alert logs loudly instead of sending.
   */
  ownerAlertPhone: env("OWNER_ALERT_PHONE"),
  /**
   * Daily Google API cost report (ADR-0297, scripts/google-cost-report.mts). Reports,
   * never limits. Project = the Cloud project whose Monitoring is read (shared with MR).
   * Recipient: empty = the console's alert e-mail list (/settings, app_setting alert_email).
   * Threshold: the day is flagged when its list-price estimate exceeds it (USD).
   * Item minimum: a ≥2× item is flagged only from this estimated daily cost (USD).
   */
  /**
   * HARD daily ceiling on mock-generation AI spend, USD (owner ruling 2026-10-04). Sums
   * `mock_artifact.inputs.aiUsage.costUsd` for today's Europe/Budapest day; at or above it
   * every generation entry point refuses (src/ai/dailyCap.ts). Env-only on purpose — not
   * an app_setting, not editable from the console. Kept as the RAW string: a typo must
   * not parse to NaN and silently disable the cap (dailyCap.ts validates it).
   */
  aiDailyCapUsdRaw: env("AI_DAILY_CAP_USD", "20"),
  /**
   * HARD daily ceiling on hero-photo scoring (scoreHeroCandidates), USD (owner ruling
   * 2026-10-31, ADR-0413). Sums today's `ai_spend` rows of that step (Europe/Budapest day);
   * at or above it no new scoring call is made — the caller keeps the cached verdicts and the
   * default photo order. Raw string for the same reason as AI_DAILY_CAP_USD.
   */
  heroScoreDailyCapUsdRaw: env("HERO_SCORE_DAILY_CAP_USD", "5"),
  /**
   * Boot-time language-pack sync (ADR-0036/b): applies Bábel's committed seed to the DB.
   * "0" = boot only MEASURES coverage (read-only). ⛔ Neither mode translates: there is no
   * API translation at all since 2026-10-27 (ADR-0412).
   */
  i18nBootTopup: env("I18N_BOOT_TOPUP", "1") !== "0",
  googleCostProject: env("GOOGLE_COST_PROJECT", "mineralcrm"),
  googleCostReportTo: env("GOOGLE_COST_REPORT_TO"),
  googleCostDailyThresholdUsd: Number(env("GOOGLE_COST_DAILY_THRESHOLD_USD", "20")),
  googleCostItemMinUsd: Number(env("GOOGLE_COST_ITEM_MIN_USD", "1")),
  /**
   * The REAL cost (ADR-0301): the Cloud Billing standard usage cost export in BigQuery
   * (billing account 012AB6-FB8C94-04076D → mineralcrm.billing_export). Empty = the
   * real branch is off, and the report says so. Read-only query, job runs in
   * `googleCostProject`.
   */
  googleBillingExportTable: env(
    "GOOGLE_BILLING_EXPORT_TABLE",
    "mineralcrm.billing_export.gcp_billing_export_v1_012AB6_FB8C94_04076D",
  ),
  googleBillingExportLocation: env("GOOGLE_BILLING_EXPORT_LOCATION", "EU"),
  /**
   * Daily threshold of the REAL cost in the export's currency (USD uses
   * GOOGLE_COST_DAILY_THRESHOLD_USD). Set in the currency itself — no exchange rate
   * is applied anywhere. The defaults are ~20 $ at ~350 Ft / ~0,9 € per dollar.
   */
  googleCostDailyThresholdHuf: Number(env("GOOGLE_COST_DAILY_THRESHOLD_HUF", "7000")),
  googleCostDailyThresholdEur: Number(env("GOOGLE_COST_DAILY_THRESHOLD_EUR", "18")),
  gcloudBin: env("GCLOUD_BIN", `${env("HOME", "/home/citoviso")}/google-cloud-sdk/bin/gcloud`),
  /**
   * ADR-0415 — automatic Search Console submission of every live lodging site.
   * The service-account JSON key (citoviso-search-console@mineralcrm). Empty or missing
   * file = the tick logs "beállításra vár" and sends nothing. ⛔ The REAL Google client
   * runs only on the live host (isLiveHost); dev always uses the recording mock.
   */
  searchConsoleKeyFile: env(
    "SEARCH_CONSOLE_KEY_FILE",
    `${env("HOME", "/home/citoviso")}/.config/citoviso/search-console-sa.json`,
  ),
  /** The ONE Domain property every <slug>.citoviso.com sitemap goes under. */
  searchConsolePlatformProperty: env("SEARCH_CONSOLE_PLATFORM_PROPERTY", "sc-domain:citoviso.com"),
  /** Comma list of Google accounts recorded as co-owners of every property the service
   *  account verifies itself (Site Verification `owners`), so the owner sees them in the
   *  Search Console UI. Empty = the service account alone. */
  searchConsoleOwnerEmails: env("SEARCH_CONSOLE_OWNER_EMAILS"),
  /**
   * Pilot BCC: blind-copy every PLATFORM mail here, so the owner sees what the
   * machine actually sends while the pilot runs (owner request, 2026-08-26).
   * Empty = off, which is the post-pilot state.
   *
   * ⛔ Never applied to "guest" audience mail — a tenant's guest confirmation or
   * review notice carries the GUEST's personal data, and the tenant is its
   * controller. See EmailAudience in email/sender.ts; a gate enforces it.
   */
  emailBcc: env("EMAIL_BCC", ""),
  /** HMAC secret for signed tenant session cookies (ADR-0023). Override in prod. */
  sessionSecret: env("SESSION_SECRET", "cit-dev-session-secret-change-me"),
  /**
   * Public base URL for prospect-facing links (/p/<token>) in outreach drafts.
   * Until public hosting exists this stays empty → the draft gate FLAGs it, so
   * a draft with an unreachable link can never pass as sendable (§C).
   */
  publicBaseUrl: env("PUBLIC_BASE_URL"),
  /**
   * Origin of the PUBLIC website + intake server (homepage, /m/<token> previews).
   * Distinct from publicBaseUrl (the console's /p/ outreach links) while dev runs
   * two ports; in prod both collapse to the one public origin.
   */
  publicSiteUrl: env("PUBLIC_SITE_URL", "http://100.97.188.105:4800"),
  /**
   * Origin of the INTERNAL operator console (cross-link from the public login).
   * Empty → derived from the request host with the console port (dev default).
   */
  consoleUrl: env("CONSOLE_URL"),
  /**
   * Public URL of the ÁSZF (terms of service). The document EXISTS (ADR-0056,
   * served at /aszf on both servers), so this always resolves and the checkout
   * always renders the acceptance row.
   *
   * It was briefly gated on `isLegalEntityComplete()` so a half-filled ÁSZF
   * could not be accepted — but that coupling was wrong twice over: it made the
   * end-to-end (scrape→invoice) run untestable locally, and it was redundant,
   * because the thing it protected against (shipping a hollow document to real
   * buyers) is already refused by deploy-prod.sh GATE 1b, which reads the LIVE
   * .env. Runtime readiness and deploy readiness are separate concerns; only the
   * latter belongs in a gate. An explicit TERMS_URL still wins (e.g. a
   * lawyer-hosted PDF).
   */
  get termsUrl(): string {
    return env("TERMS_URL") || "/aszf";
  },
  /**
   * Send the RFC-2369/8058 List-Unsubscribe headers on cold outreach (ADR-0069).
   *
   * MEASURED 2026-08-25 (six mails to one Gmail mailbox, sender + auth + body held
   * constant): ANY form of the header — https + one-click, https alone, or plain
   * mailto: — tabbed the mail under "Frissítések"; with no header at all it landed
   * in "Elsődleges", even carrying the 318 KB hero screenshot. The embedded image,
   * long assumed to be the culprit, made no difference to the verdict.
   *
   * Default "on" = today's behaviour, so nothing changes until the owner decides.
   * Turning it off never removes the opt-out: the in-body unsubscribe link is in
   * every mail and stays gated by §C.1 (outreachCheck C1 — presence + reachability).
   */
  get outreachListUnsubscribe(): boolean {
    return (env("OUTREACH_LIST_UNSUBSCRIBE", "on") || "on").toLowerCase() !== "off";
  },
  /**
   * Where a PAYING CUSTOMER writes us — the support role, deliberately separate
   * from `outreachSender` below.
   *
   * ⛔ Owner decision, 2026-09-15. Until now the tenant-admin surfaces took their
   * contact address from `outreachSender.email`, i.e. from the COLD-OUTREACH
   * sender identity (§C.2, ADR-0130) — a legally mandated *sender* field, not a
   * support desk. Measured on this config that is a PERSONAL address
   * (olasz.ferenc@…), so a customer who had ALREADY PAID was told to write to a
   * person, while the payment pages next door already printed `info@citoviso.com`
   * hard-coded. Two screens, two answers to one question — the same "one rule,
   * two copies" class this area has produced before. ONE source, every consumer.
   *
   * ⚠️ `legalEntity.email` (Eker.tv. 4. § Impresszum) stays its OWN field on
   * purpose: identifying the provider and answering a support question are
   * different duties, and may need different mailboxes.
   */
  supportEmail: env("SUPPORT_EMAIL") || "info@citoviso.com",
  /**
   * ADR-0442: the PERSON the non-opener follow-up letter is from (visible From + signature).
   * Owner, 2026-11-12: „ne citoviso legyen a látható küldő hanem a nevem … személynév kell”,
   * „első körben mehet a nevem”. Config, never hardcoded (the owner's name is no fixed text);
   * empty = the follow-up sends nothing and says why.
   */
  outreachFollowupSenderName: env("OUTREACH_FOLLOWUP_SENDER_NAME"),
  /** Identifiable outreach sender (§C.2): real person + entity + reply contact. */
  outreachSender: {
    name: env("OUTREACH_SENDER_NAME"),
    company: env("OUTREACH_SENDER_COMPANY"),
    email: env("OUTREACH_SENDER_EMAIL"),
    phone: env("OUTREACH_SENDER_PHONE"),
    /** The named signature's title line ("alapító") — only read when `name` is a person. */
    title: env("OUTREACH_SENDER_TITLE"),
  },
  /**
   * Our own identity as a service provider — the Impresszum (Eker.tv. 4. §) and
   * the data-controller block of every legal page (ADR-0056).
   *
   * NEVER hardcoded in the repo: these are real registry facts about a real
   * business, and §B.17 (no fabricated hard facts) binds us about OURSELVES too
   * — an invented tax number on a public page is worse than a visible gap.
   * Unfilled fields render as `[KITÖLTENDŐ: …]` and `scripts/legal-check.mts`
   * blocks the deploy while any of them is empty.
   */
  legalEntity: {
    /** Legal name of the sole trader / company (NOT the Citoviso brand name). */
    name: env("LEGAL_ENTITY_NAME"),
    /** Registered seat, one line: irányítószám, település, utca házszám. */
    address: env("LEGAL_ENTITY_ADDRESS"),
    /** Sole-trader registry number (egyéni vállalkozói nyilvántartási szám). */
    regNumber: env("LEGAL_ENTITY_REG_NUMBER"),
    /** Hungarian tax number (adószám), e.g. 12345678-1-42. */
    taxNumber: env("LEGAL_ENTITY_TAX_NUMBER"),
    /** ADR-0443: our COMMUNITY VAT number (közösségi adószám, e.g. HU12345678) — printed on
     *  every reverse-charge invoice next to the buyer's. Config only, never in the repo. */
    euVatNumber: env("LEGAL_ENTITY_EU_VAT_NUMBER"),
    /** Contact address for legal notices + data-subject requests. */
    email: env("LEGAL_ENTITY_EMAIL"),
    phone: env("LEGAL_ENTITY_PHONE"),
  },
  /**
   * Barion Pixel azonosító (`BP-XXXXXXXXXX-NN`). A kártyás elfogadóhely
   * jóváhagyásának feltétele — csalásmegelőzésre használja a Barion.
   *
   * ⛔ ÜRESEN A PIXEL NEM TÖLT BE, és a süti-sáv sem jelenik meg. Ez szándékos:
   * a saját oldalunk 2026-09-11-ig MÉRTEN 0 sütit tett le, és pont ezért NINCS
   * süti-sávunk (ADR-0110). Egy azonosító nélküli, mégis megjelenő sáv
   * hozzájárulást kérne olyasmire, ami meg sem történik — ez §B.17-sértés volna.
   *
   * ⚠️ HATÓKÖR: kizárólag a SAJÁT oldalunk (citoviso.com). A generált
   * tenant-oldalakra NEM kerül: ott a vendég nem nálunk fizet, tehát semmi nem
   * indokolná, hogy a szállás látogatóit követő süti kerüljön rájuk.
   */
  barionPixelId: env("BARION_PIXEL_ID"),
  googleMapsApiKey: env("GOOGLE_MAPS_API_KEY"),
  /**
   * ADR-0336 (Q7) — the GENERATOR's own Google key (Places photos/rating/reviews,
   * Street View for the mock). Separate from the scrape key above so the two
   * budgets can be capped and watched apart. Unset → falls back to the old key.
   */
  googleMapsGeneratorKey: env("GOOGLE_MAPS_GENERATOR_KEY", env("GOOGLE_MAPS_API_KEY")),
  /**
   * ADR-0336 (Q7) — the scrape's PAID APIs switch (Places lookup, Street View,
   * Google reviews, Brave / Google CSE web search, the Google Maps source and the
   * console's paid re-enrich / photo buttons). ONLY the literal "on" enables them;
   * unset or anything else = off, i.e. the scrape costs $0 (OSM + Magellan +
   * free portal reads). Guard: scripts/scrape-zero-paid-check.mts.
   */
  scrapePaidApis: env("SCRAPE_PAID_APIS") === "on",
  /**
   * ADR-0241 — the BROWSER key for the admin's pin-drop map (Maps JavaScript API +
   * Geocoding). A SEPARATE key on purpose: it is printed into the page, so it must be
   * HTTP-referrer restricted in the Google console. The server key above is never
   * sent to a browser. Empty → the Elérhetőség screen works without the map.
   */
  googleMapsBrowserKey: env("GOOGLE_MAPS_BROWSER_KEY"),
  /** Programmable Search Engine (CSE) id for the Custom Search JSON API. */
  googleCseId: env("GOOGLE_CSE_ID"),
  /** Brave Search API key — the PRIMARY web-search backend (ADR-0026; the Google
   *  CSE "entire web" mode is being sunset 2027-01-01). */
  braveApiKey: env("BRAVE_API_KEY"),
  /** Every Brave key in failover order: BRAVE_API_KEY first, then BRAVE_API_KEY_2,
   *  _3 … (owner 2026-11-08: a spare key "ha a másik kifogyna"). webSearch switches to
   *  the next one when the current key is out of credit (402), rejected (401/403) or
   *  over its quota (429 with an exhausted window), and retries the same query. */
  /** Keyless browser web search (ADR-0463): the fallback when no Brave key is usable —
   *  headless Chromium on a public results page (Startpage). OFF unless WEB_SEARCH_BROWSER=on
   *  (coordinator 2026-11-22): prod must not start Chromium from the events timer / console
   *  buttons on the 3.7G VPS until Startpage is measured from the Hetzner IP. Dev .env sets "on". */
  webSearchBrowser: env("WEB_SEARCH_BROWSER", "off"),
  /** E-mail search from the PROD box's own IP (ADR-0545, coordinator 2026-12-03): "name town email" on the
   *  country's free engines (lexicon contactSearchEngines: HU google, HR yandex), every found address through
   *  the positive evidence gate. OFF unless CONTACT_SEARCH=on — the owner decides whether the prod IP may
   *  search at all. A per-engine DAILY CAP (CONTACT_SEARCH_CAP_<ENGINE>) and a stop for the day on the first
   *  block keep a Google /sorry/ from reaching the rest of prod's calls. Google 300 (coordinator 2026-12-04; 150
   *  ran out by 03:00 every day), spread over the day's runs by contact-search-run.mts (runShare). */
  contactSearch: env("CONTACT_SEARCH", "off"),
  contactSearchCaps: {
    google: Number(env("CONTACT_SEARCH_CAP_GOOGLE", "300")),
    yandex: Number(env("CONTACT_SEARCH_CAP_YANDEX", "40")),
  } as Record<string, number>,
  /** Of each engine's daily cap, the queries kept for the SECOND phase (contact-search-run.mts): an approval-waiting
   *  lead's unproven address searched as itself ("<address>"), the evidence gate judging the hits (coordinator
   *  2026-12-04: Google 30 for the trial, 50 if ≥15 % proves; 2026-12-07: Yandex 20 of its 40 — the approval-waiting HR
   *  rows stood unsearched while Google's learnt cap was eaten). Not used by the phase → the supply phase's. */
  contactSearchEvidenceCaps: {
    google: Number(env("CONTACT_SEARCH_EVIDENCE_CAP_GOOGLE", "30")),
    yandex: Number(env("CONTACT_SEARCH_EVIDENCE_CAP_YANDEX", "20")),
  } as Record<string, number>,
  /** Persistent browser profile of the e-mail search (Google answers /sorry/ to a fresh profile sooner). */
  contactSearchProfileDir: env("CONTACT_SEARCH_PROFILE_DIR", `${env("HOME", "/tmp")}/.cache/citoviso-contact-search`),
  braveApiKeys: [
    env("BRAVE_API_KEY"),
    ...Array.from({ length: 8 }, (_, i) => env(`BRAVE_API_KEY_${i + 2}`)),
  ].filter((k, i, all) => k !== "" && all.indexOf(k) === i),
  /** Anthropic API key for AI copy generation (the SDK also reads this from env). */
  anthropicApiKey: env("ANTHROPIC_API_KEY"),
  /**
   * Egyedi-domain beszerzés (ADR-0071). Registrar = INWX (a domain megvétele),
   * DNS/TLS = Cloudflare (zóna + NS + automata TLS). MINDKETTŐ alapja 'mock' — a
   * lokál fejlesztés SOHA nem vesz valódi domaint és nem ír éles zónát (pontosan
   * mint EMAIL_PROVIDER / INVOICE_PROVIDER). Élesben env-kapcsoló + kulcsok; a
   * live adapterek kulcs nélkül a konstruktorban dobnak (nincs néma mock-fallback).
   */
  domains: {
    registrarProvider: env("REGISTRAR_PROVIDER", "mock"),
    dnsProvider: env("DNS_PROVIDER", "mock"),
    inwx: {
      user: env("INWX_USER"),
      password: env("INWX_PASSWORD"),
    },
    cloudflare: {
      apiToken: env("CLOUDFLARE_API_TOKEN"),
      accountId: env("CLOUDFLARE_ACCOUNT_ID"),
    },
    /** Websupport = a registrar (ADR-0103). A kulcsok a KÜLÖN Citoviso-fiókhoz tartoznak. */
    websupport: {
      apiKey: env("WEBSUPPORT_API_KEY"),
      apiSecret: env("WEBSUPPORT_API_SECRET"),
      userId: env("WEBSUPPORT_USER_ID"),
      /**
       * A várt domain-tulajdonos neve. A registrar API-n kontakt NEM adható át rendelésenként,
       * ezért a fiók alapértelmezett kontaktja LESZ a tulajdonos — az adapter ehhez méri (ADR-0103 ⑤).
       * Üresen hagyva a vásárlás blokkolt (fail-closed).
       */
      expectedRegistrant: env("WEBSUPPORT_EXPECTED_REGISTRANT"),
    },
    /**
     * HUF/EUR átváltás CSAK az EUR ár-plafon őrhöz (ADR-0103 ④). Szándékosan ALACSONY:
     * alacsony ráta = magasabb számított EUR-ár = a plafon hamarabb fog. Nem könyvelési adat.
     */
    hufPerEur: Number(env("DOMAIN_HUF_PER_EUR", "0")) || 0,
    /** Public IPv4 a megvett domain apex A-rekordja mögé (a kiszolgáló szerver). */
    serverIp: env("DOMAIN_TARGET_IP"),
    /**
     * ADR-XXXX (meglévő domain bekötése): the desk's own sender address. A verified ALIAS of the
     * platform SMTP account (Zoho, citoviso.com) — until the alias exists this stays empty and the
     * desk letters go from the platform sender (support address), never failing at SMTP.
     */
    deskEmail: env("DOMAIN_DESK_EMAIL"),
    /** 32-byte key (base64 or hex) sealing the provider login at rest (secretBox.ts). Empty =
     *  the login form refuses (fail-closed) and the house is alerted; nothing is stored in clear. */
    credKey: env("DOMAIN_CRED_KEY"),
    /** Comma list of DNS providers (Domain Connect host) where OUR template is live — only those
     *  get the one-click path. Empty by default: no provider has it, so it is never offered. */
    domainConnectLive: env("DOMAIN_CONNECT_PROVIDERS"),
  },
} as const;

export type Config = typeof config;
