// Kysely table types — the compile-time mirror of migrations/*.sql.
// Source of truth is the SQL; keep this in sync when a migration changes shape.
// Scores/coords are `number` because their columns are DOUBLE PRECISION (not
// NUMERIC), so node-postgres returns them as JS numbers, not strings.

import type { ColumnType, Generated, JSONColumnType } from "kysely";

/** timestamptz — read as Date, written as Date or ISO string. */
type Timestamp = ColumnType<Date, Date | string, Date | string>;

/** Nullable jsonb — object|null on read, JSON string|null on write. */
type NullableJson = ColumnType<
  Record<string, unknown> | null,
  string | null,
  string | null
>;

export interface ScraperDefinitionTable {
  id: Generated<string>;
  label: string;
  country: string;
  region: string;
  city: string | null;
  industry: string;
  /** Enabled source ids, e.g. ["osm","google_places"]. */
  sources: JSONColumnType<string[]>;
  /** Max leads to keep per run; null = uncapped. */
  lead_cap: number | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface ScrapeRunTable {
  id: Generated<string>;
  scraper_definition_id: string;
  status: Generated<"pending" | "running" | "completed" | "failed">;
  started_at: Timestamp | null;
  finished_at: Timestamp | null;
  /** Last life sign from the running process (0066) — a 'running' row whose heart
   *  stopped is an INTERRUPTED run, not a working one. NULL on pre-0066 runs. */
  heartbeat_at: Timestamp | null;
  stats: JSONColumnType<Record<string, unknown>>;
  /** Estimated external API cost of the run (currency-agnostic). */
  cost_estimate: number | null;
  error: string | null;
  created_at: Generated<Timestamp>;
  /** The job's own description, written by run.ts at start (0159, src/scraper/jobSpec.ts) —
   *  what the worker's resumer (src/worker/resume.ts) starts again after an interruption. NULL on older runs. */
  job: JSONColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
  /** When the resumer took the interrupted run in hand (0159); NULL = still waiting. */
  resumed_at: Timestamp | null;
}

/** The separate worker's job queue (0159, src/worker/). The console only enqueues and reads. */
export interface WorkJobTable {
  id: Generated<string>;
  kind: "scrape" | "scout" | "generate" | "recopy";
  payload: JSONColumnType<Record<string, unknown>>;
  dedupe_key: string | null;
  status: Generated<"queued" | "running" | "done" | "failed" | "interrupted">;
  attempts: Generated<number>;
  enqueued_by: string | null;
  created_at: Generated<Timestamp>;
  started_at: Timestamp | null;
  finished_at: Timestamp | null;
  heartbeat_at: Timestamp | null;
  exit_code: number | null;
  error: string | null;
  log: JSONColumnType<string[], string | undefined, string>;
  /** 0164: the job's live state for the console (stage, done/total, artifacts, outcome). */
  progress: ColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
}

/** The worker's life sign (0159) — what the deploy's GATE 4 measures after the restart. */
export interface WorkerStateTable {
  name: string;
  pid: number;
  code_sha: string | null;
  started_at: Timestamp;
  beat_at: Timestamp;
  draining: Generated<boolean>;
  current_job: string | null;
}

export interface LeadTable {
  id: Generated<string>;
  scrape_run_id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  address: string | null;
  category: string | null;
  /** Website qualification — the core lead filter. */
  qualification: "no_site" | "outdated" | "modern" | "unknown" | null;
  /**
   * Owner-confirmed lead lifecycle state (PROCESS.md canonical list). State 0
   * (scraping) is run-level; a lead starts at 'qualified' (state 1). Transitions
   * are a later, process-driven slice.
   */
  lifecycle_status: Generated<
    | "qualified"
    | "mock_curation"
    | "outreach"
    | "conversion"
    | "subscription"
    | "activation"
    | "modification"
    | "terminated"
    | "disqualified"
  >;
  /** Composite lead priority/value 0..1 (computed later; null until scored). */
  weight: number | null;
  /** A4 lead-level entity-match confidence 0..1. */
  match_confidence: number | null;
  /** Full raw payload from the sources (audit + reprocessing). */
  raw: JSONColumnType<Record<string, unknown>>;
  created_at: Generated<Timestamp>;
  /**
   * The lead's own preview subdomain label (0090, ADR-0330): the outreach link is
   * `https://<label>.citoviso.com`, which opens the lead's LIVE prospect page. Assigned
   * once (it is in a sent message), released (NULL) when the buyer chooses another address.
   */
  preview_label: string | null;
  /**
   * 0123 (ADR-0421): „Elutasító / nem érintett — ne keressük”, set from the Válaszok panel with
   * a reason. While set, nothing goes to this lead's tenant/partner from the console (manual
   * messages and reply-answers alike). Deliberately NOT „has replied” — paying customers reply too.
   */
  contact_block_at: Timestamp | null;
  /** 0155: the contact chain checked this lead's mobile presence (replaces /opt/citoviso/checked-ids.txt). */
  contact_checked_at: Generated<Timestamp | null>;
  contact_block_reason: string | null;
  contact_block_by: string | null;
}

export interface LeadProvenanceTable {
  id: Generated<string>;
  lead_id: string;
  /** Which item this provenance is for: photo|phone|website|review|name|… */
  field: string;
  value: string | null;
  /** Origin adapter: osm|google_places|web_search|… */
  source: string;
  /** { name, placeId, distanceMeters, nameSimilarity, … } */
  matched_entity: NullableJson;
  confidence: number | null;
  observed_at: Generated<Timestamp>;
}

export interface MockArtifactTable {
  id: Generated<string>;
  lead_id: string;
  /** File path or URL of the generated mock. */
  path: string | null;
  status: Generated<"generated" | "approved" | "rejected" | "sent">;
  /** Snapshot of the data that fed generation. */
  inputs: JSONColumnType<Record<string, unknown>>;
  generated_at: Generated<Timestamp>;
}

export interface CuratorDecisionTable {
  id: Generated<string>;
  mock_artifact_id: string;
  decision: "approve" | "reject";
  notes: string | null;
  /** Curator identity: the operator's username since 0089 (lead-lastedit plan ⑤);
   *  older rows hold the hard-coded "console", which the card shows as "nem rögzített". */
  decided_by: string | null;
  decided_at: Generated<Timestamp>;
}

// --- Pilot instrumentation (migration 0003) — the behavioral-data spine. ---

export interface ProspectTable {
  id: Generated<string>;
  lead_id: string;
  mock_artifact_id: string | null;
  /** Opaque token in the tracked outreach link (/p/<token>). */
  token: string;
  /** Segment hypothesis: nincs_honlap | 0_labnyom | van_labnyom | elavult. */
  segment: string | null;
  contact_email: string | null;
  status: Generated<
    | "created"
    | "sent"
    | "opened"
    | "engaged"
    | "order_intent"
    | "converted"
    | "lost"
  >;
  created_at: Generated<Timestamp>;
  /**
   * FIRST TOUCH on any channel (0009) — the H1 funnel base. The per-channel
   * re-send guards do NOT key on this (0042): an SMS must not close the e-mail
   * channel. Read it as "was this prospect contacted at all", nothing more.
   */
  sent_at: Timestamp | null;
  /** ADR-0082 (0042): e-mail channel one-shot stamp — this is what blocks a re-mail. */
  email_sent_at: Timestamp | null;
  /** ADR-0082 (0042): SMS channel one-shot stamp — this is what blocks a re-SMS.
   *  In the ADR-0083 pair it is the CLOSING act (companion SMS after the MMS). */
  sms_sent_at: Timestamp | null;
  /** ADR-0083 (0043): MMS act stamp = the mobile pair's CLAIM. Set without
   *  sms_sent_at it means a broken pair (the SMS half may be retried). */
  mms_sent_at: Timestamp | null;
  /** GDPR/Grt. opt-out (0009): no further outreach AND no further tracking.
   *  Its MOVEMENT (both directions) is audited in prospect_optout_log (0053). */
  unsubscribed_at: Timestamp | null;
  /** ADR-0112 (0058): automatic repair of a broken pair. Count of AUTOMATIC
   *  attempts (the operator's manual retry button does not consume any). */
  sms_retry_count: Generated<number>;
  /** ADR-0112 (0058): when the last automatic attempt ran — drives the backoff. */
  sms_retry_last_at: Timestamp | null;
  /** ADR-0112 (0058): when the give-up alert reached the operator. Doubles as the
   *  "stop trying" marker, so the alert fires exactly once per broken pair. */
  sms_retry_alert_at: Timestamp | null;
  /**
   * When the operator archived this tracked link (0068). NULL = not archived.
   *
   * ⛔ The LIVE link is DERIVED, never stored: it is the lead's most recently created
   * NOT-archived prospect. An `is_live` flag would be a second truth to maintain on
   * every insert; this column only records the fact that actually happened.
   * Archiving is NOT deletion — the `/p/<token>` address keeps opening (the lead may
   * already have it), it simply stops being the live one. Reversible.
   */
  archived_at: Timestamp | null;
}

/**
 * Audit trail of `prospect.unsubscribed_at` movement (migration 0053). The opt-out
 * belongs to the PERSON, so lifting it is only lawful on the person's own request —
 * this table is the evidence of who did it, when, and on what ground.
 */
export interface ProspectOptoutLogTable {
  id: Generated<string>;
  prospect_id: string;
  /** unsubscribe = the recipient clicked; resubscribe = an operator revoked it. */
  action: "unsubscribe" | "resubscribe";
  /** Free-text actor: "lead" for the self-service click, else the operator username. */
  actor: string;
  /** Mandatory for 'resubscribe' (enforced in the app), null for 'unsubscribe'. */
  reason: string | null;
  created_at: Generated<Timestamp>;
}

/**
 * The ALTERNATIVE plans attached to one tracked link (0071, contract:
 * assets/design-refs/prospect-page/plan-tabs/). Plan 1 is NOT here — it stays
 * prospect.mock_artifact_id (the approved mock, the letter's image); this table
 * holds plans 2 and 3 only, so a single-plan link is untouched by construction.
 */
export interface ProspectVariantTable {
  prospect_id: string;
  mock_artifact_id: string;
  /** The plan's number as the lead sees it: 2 or 3. */
  position: number;
  created_at: Generated<Timestamp>;
}

export interface MockViewTable {
  id: Generated<string>;
  prospect_id: string;
  started_at: Generated<Timestamp>;
  /** LEGACY raw User-Agent. ADR-0322 ③ (0087): new writes leave it NULL; the
   *  backfill extracts device/os/browser from it once, then clears it. */
  user_agent: string | null;
  /** LEGACY full referrer. ADR-0322 ③ (0087): new writes leave it NULL —
   *  only `referrer_host` is stored (ADR-0108 shape). */
  referrer: string | null;
  /** ADR-0322 ③ (0087): device class extracted from the UA (src/analytics/userAgent.ts). */
  device: "mobile" | "tablet" | "desktop" | "bot" | "unknown" | null;
  /** iOS | Android | Windows | macOS | Linux | egyéb */
  os: string | null;
  /** Safari | Chrome | Firefox | Edge | Samsung | egyéb */
  browser: string | null;
  /** Referrer hostname only (ADR-0108), never the path or query. */
  referrer_host: string | null;
  /** 0132: the channel letter the opened link carried (src/outreach/openVia.ts); NULL = untagged
   *  link (sends before 0132, a typed or forwarded address) — the report infers, never guesses here. */
  open_via: "email" | "sms" | "messenger" | "whatsapp" | "followup" | "behavior" | null;
}

/** ADR-0322 ④/B (0087): the SPOKEN exit reason — one-tap micro-survey answer.
 *  One answer per view per source (enforced in the app). */
export interface ProspectFeedbackTable {
  id: Generated<string>;
  prospect_id: string;
  mock_view_id: string | null;
  /** 0101 (ADR-0348): 'trial_mail' = the retroactive trial letter's "mi tartja vissza?" buttons. */
  source: "escalation_dismiss" | "unsubscribe" | "reminder_link" | "trial_mail";
  reason: "expensive" | "not_now" | "distrust" | "have_site" | "other";
  /** Free text, only with reason 'other'; ≤300 chars. */
  text: string | null;
  /** Time of the FIRST answer for this key (prospect, source, view). */
  created_at: Generated<Timestamp>;
  /** 0102 (ADR-0350): set when a later answer overwrote the stored one; null = never changed. */
  updated_at: Timestamp | null;
}

/** ADR-0322 (0087): the owner's pilot-log note — a dated marker on the report chart. */
export interface ReportNoteTable {
  id: Generated<string>;
  day: ColumnType<Date, Date | string, Date | string>;
  /** ≤80 chars, non-empty. */
  text: string;
  created_by: string | null;
  created_at: Generated<Timestamp>;
}

/** ADR-0510 (0163): who works on which lever of the conversion tree — written by
 *  scripts/conversion-task.mts, read by the Riport → Tölcsér tree section. */
export interface ConversionTaskTable {
  id: Generated<string>;
  /** Tree transition the lever acts on, "a-b" (e.g. "6-7"). */
  node: string;
  /** src/console/conversionTree.ts lever id. */
  lever_id: string;
  owner: string;
  started_at: ColumnType<Date, Date | string | undefined, Date | string>;
  /** Parent rate before the lever started, percent; null = blind spot. */
  before_rate: ColumnType<string | null, number | string | null | undefined, number | string | null>;
  status: Generated<"open" | "closed">;
  closed_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
  note: string | null;
  created_by: string | null;
  created_at: Generated<Timestamp>;
}

/** ADR-0322 ⑧ (0087): verdict targets, operator-editable. Seeded: open_rate 40,
 *  return_rate 30, deep_rate 20, order_rate 4, paid_rate 75, first_open_hours 24.
 *  `target` is numeric → node-postgres reads it as a STRING. */
export interface ReportTargetTable {
  metric: string;
  target: ColumnType<string, number | string, number | string>;
  updated_at: Generated<Timestamp>;
}

export interface MockEventTable {
  id: Generated<string>;
  mock_view_id: string;
  /** open | scroll | dwell | module_add | module_remove | order_intent_start | … */
  type: string;
  payload: JSONColumnType<Record<string, unknown>>;
  occurred_at: Generated<Timestamp>;
}

/** ADR-0108: first-party page views on the LIVE tenant site. No cookies, no raw IP. */
export interface SiteVisitTable {
  id: Generated<string>;
  tenant_id: string;
  site_id: string;
  occurred_at: Generated<Timestamp>;
  /** The host the request arrived on — slug host or the tenant's own domain. */
  host: string;
  /** 'slug' | 'custom' */
  host_kind: string;
  /** Bare referrer hostname ("google.com"), NULL = direct. Never the full URL. */
  referrer: string | null;
  /** 'mobile' | 'desktop' */
  device: string;
  /** Daily-rotating salted fingerprint — a counter, never a profile. */
  visitor_hash: string;
  /** Crawler hit: stored, but excluded from every figure shown to the customer. */
  is_bot: Generated<boolean>;
}

export interface OrderIntentTable {
  id: Generated<string>;
  prospect_id: string;
  /** Amount in the MINOR unit of `currency` (HUF: the forint). */
  price: number | null;
  /** 0135 (ADR-0443): the pricing region every price of this order came from. Required on
   *  insert ON PURPOSE (the DB default only describes the pre-0135 HU rows): a new insert
   *  site that forgot it is a compile error, not a silent HU order. */
  pricing_region: string;
  /** 0135: ISO 4217 currency of every amount of this order (= the region's). */
  currency: string;
  /** Chosen billing cadence (0005). Annual prepay = 2 months free. */
  billing_period: Generated<"monthly" | "annual">;
  /** Chosen module ids. */
  modules: JSONColumnType<string[]>;
  status: Generated<"started" | "submitted" | "abandoned">;
  created_at: Generated<Timestamp>;
  submitted_at: Timestamp | null;
  /** 0137 (tervvaltas A): the PLAN the order bought — the artifact the paid activation
   *  converts. NULL = pre-0137 / no plan → activation uses prospect.mock_artifact_id. */
  plan_artifact_id: Generated<string | null>;
  /** ADR-0322 ⑤ (0087): the preset chosen at submit; 'egyedi' = the module list
   *  matches no preset. NULL = order captured before 0087 or not a configurator order. */
  preset: "alap" | "ajanlott" | "teljes" | "egyedi" | null;
  /** Domain choice (0008, ADR-0020). Default = platform subdomain. */
  domain_type: Generated<"citoviso_sub" | "citoviso_registered" | "own">;
  /** Chosen host: full domain (custom/own) or the subdomain host. */
  domain_name: string | null;
  /** 0106 (Elek B5): the platform label chosen NEXT TO a custom domain (`<label>.citoviso.com`);
   *  the activation renames the site to it. NULL = no explicit choice. */
  platform_label: Generated<string | null>;
  /** Commitment (months) implied by the domain choice (operator-set; ADR-0093: 12). */
  commitment_months: number | null;
  /** ADR-0094 ④: package floor (monthly, HUF) frozen at order for a free-domain
   *  commitment; NULL = no floor (paid-fee domain / non-domain orders). */
  committed_min_monthly: number | null;
  /** §A photo-rights self-declaration at order (0015): when + the exact wording accepted. */
  photo_rights_declared_at: Timestamp | null;
  photo_rights_text: string | null;

  // ── Billing identity (0029) — WHO is buying, captured at order time and
  // immutable. Before this the invoice buyer was fabricated from lead.name +
  // a regex-split Maps address + a hardcoded NULL tax number.
  /** 'individual' = consumer (withdrawal right); 'business' = adószám required. */
  buyer_type: "individual" | "business" | null;
  /** LEGAL name (cégnév / teljes név) — never the marketing name. */
  buyer_name: string | null;
  /** HU adószám normalised as 8-1-2, e.g. '12345678-2-41'. */
  buyer_tax_number: string | null;
  /** EU VAT (közösségi adószám), e.g. 'PL1234567890'. */
  buyer_eu_vat_number: string | null;
  /** 0148 (3/10): a national tax id that is not a VAT number (HR OIB). Never on the invoice. */
  buyer_national_tax_id: Generated<string | null>;
  /** ISO 3166-1 alpha-2. */
  buyer_country: string | null;
  buyer_zip: string | null;
  buyer_city: string | null;
  buyer_address: string | null;
  buyer_email: string | null;
  /** 'reverse_charge' requires a business buyer + EU VAT + VIES 'valid' (DB-enforced). */
  vat_treatment: "aam" | "reverse_charge" | null;
  /** Evidence of the VIES check; 'not_checked' = HU domestic (checksum is authoritative). */
  buyer_vies_status: "valid" | "invalid" | "unavailable" | "not_checked" | null;
  buyer_vies_checked_at: Timestamp | null;
  /** Legal name as VIES returned it — a mismatch is an operator signal, not a reject. */
  buyer_vies_name: string | null;
  /** ÁSZF acceptance (both buyer types): when + the exact wording. */
  terms_accepted_at: Timestamp | null;
  terms_text: string | null;
  /** Consumer waiver of the 14-day withdrawal right (45/2014.); 'individual' only. */
  withdrawal_waiver_at: Timestamp | null;
  withdrawal_waiver_text: string | null;
  /** 0141 (ország-réteg 3/7): the legal pack of the accepted wordings — <country>/<lang>/<version>. */
  legal_pack: string | null;
  /**
   * 'initial' = the conversion checkout (no tenant yet — it is born from the
   * payment). 'upsell' = an existing tenant adding modules (0033); `modules`
   * then holds ONLY the newly added ones, because that is what is being paid for.
   */
  kind: Generated<
    | "initial"
    | "upsell"
    | "multilang"
    | "domain_upgrade"
    | "renewal"
    | "domain_settlement"
    /** ADR-0226: kártya-csere hitelesítő fizetés — vásárlás nélkül, a tokenért. */
    | "card_update"
  >;
  /** ADR-0080: the period a kind='renewal' order covers (invoice line + the
   *  timer's cycle↔order identity). NULL on every other kind. */
  renewal_period_start: Timestamp | null;
  renewal_period_end: Timestamp | null;
  /** The tenant being extended; set for 'upsell'/'multilang' (DB-enforced pairing). */
  tenant_id: string | null;
  /**
   * Billing e-mail recipients the buyer entered at checkout (0032) — a SNAPSHOT of
   * what they asked for at contract time. The live recipient list is
   * partner_contact(kind='billing'), created from this at payment.
   */
  billing_emails: string[] | null;
  /** ADR-0088 ⑨: recurring-card mandate consent stamped at checkout (0047).
   *  NULL on pre-0047 orders — absence is honest, never back-filled. */
  recurring_consent_at: Timestamp | null;
  recurring_consent_text: string | null;
  /** ADR-0094 ② (0050): on a 'domain_settlement' order — whether the leaver
   *  takes the domain (buyout included in `price`). NULL on every other kind. */
  settlement_take_domain: boolean | null;
  /** ADR-0088: the offer this order's price was discounted by (NULL = list price). */
  offer_id: string | null;
  /** Undiscounted total at order time; set only when an offer was applied. */
  list_price: number | null;
  /** ADR-0100 (0053): the custom domain's yearly fee inside `price` — its own
   *  invoice line. On 'initial' (year 1) and on the renewal whose period holds
   *  the domain anniversary (year 2+). NULL/0 = none due or waived (ADR-0093). */
  domain_fee: number | null;
  /** (0069) Mikor indított a tulaj utoljára KÉZI terhelés-újrapróbát ezen az orderen.
   *  Egyszerre várakozási idő és ATOMI birtokbavétel: a claim egyetlen feltételes
   *  UPDATE, tehát két párhuzamos kattintásból pontosan az egyik nyer.
   *  ⛔ A próbálkozások SZÁMA nincs tárolva — az levezetett (a `pay_url IS NULL`
   *  payment sorok ezen az orderen), különben két igazság lenne belőle. */
  manual_charge_at: Timestamp | null;
}

// --- Offer layer (migration 0045, ADR-0088) — list price + discounts. ---

/**
 * A single discount grant. Bound to a prospect (outreach/escalation, applies at
 * the conversion checkout) or a tenant (coupon, applies at the next purchase).
 * Discounts never stack: resolution picks the one largest active percent.
 */
export interface OfferTable {
  id: Generated<string>;
  kind: "outreach" | "escalation" | "coupon" | "campaign";
  prospect_id: string | null;
  tenant_id: string | null;
  percent: number;
  /** 'initial' = conversion checkout; 'purchase' = tenant purchases (modules). */
  scope: Generated<"initial" | "purchase">;
  expires_at: Timestamp | null;
  max_uses: Generated<number>;
  used_count: Generated<number>;
  /** Escalation follow-up mail stamp (§4b): sent once, never re-sent. */
  followup_sent_at: Timestamp | null;
  note: string | null;
  created_at: Generated<Timestamp>;
}

// --- Partner registry (migration 0032) — the accounting counterparty. ---

/**
 * One counterparty, customer and/or supplier. SHARED across the company group
 * (no legal_entity_id — one Hetzner, one tax number). Our own customer's partner
 * row is born AT PAYMENT from the 0029 billing declaration, which is the first
 * moment a legal name and tax number exist.
 */
export interface PartnerTable {
  id: Generated<string>;
  /** LEGAL name — never the lead's marketing name (see ADR-0055). */
  name: string;
  is_customer: Generated<boolean>;
  is_supplier: Generated<boolean>;
  tax_number: string | null;
  eu_vat_number: string | null;
  registration_no: string | null;
  country: Generated<string>;
  zip: string | null;
  city: string | null;
  address: string | null;
  /** Company-level contact. Invoice recipients live in partner_contact, not here. */
  email: string | null;
  phone: string | null;
  /** 0035: a szöveges mező eldobva — a bankszámlák a partner_bank_account táblában élnek
   * (egy partnernek több is lehet, pontosan egy alapértelmezettel). */
  note: string | null;
  /** Set for our own customers; null for suppliers (who are not tenants). */
  tenant_id: string | null;
  active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  updated_at: Generated<Timestamp>;
  updated_by: string | null;
}

/**
 * A contact person/address at a partner. 'billing' rows are the recipients of
 * invoices, invoice notices and proforma requests — there may be SEVERAL
 * (accountant + owner + office), which is why this is a table and not a column.
 */
export interface PartnerContactTable {
  id: Generated<string>;
  partner_id: string;
  kind: Generated<"billing" | "general" | "technical" | "legal">;
  name: string | null;
  email: string | null;
  phone: string | null;
  /** The main recipient within its role; the rest are copied. One per role. */
  is_primary: Generated<boolean>;
  note: string | null;
  active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  created_by: string | null;
  updated_at: Generated<Timestamp>;
  updated_by: string | null;
}

// --- Conversion (migration 0004) — the Mock→Site plane-switch spine (ADR-0014). ---

export interface TenantTable {
  id: Generated<string>;
  /** The lead this tenant converted from (one tenant per lead). */
  lead_id: string;
  display_name: string;
  status: Generated<"active" | "suspended" | "closed">;
  created_at: Generated<Timestamp>;
  /** 0082 (ADR-0290): the accommodation's IANA time zone — its "today", deadlines and shown times. */
  time_zone: Generated<string>;
}

export interface ModuleEntitlementTable {
  id: Generated<string>;
  tenant_id: string;
  /** Module id from 05-MODULES.md (gallery|booking|enquiry|reviews|map|…). */
  module: string;
  active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  /** ADR-0080 ③: cancellation takes effect at the period end, not instantly. */
  cancel_at_period_end: Generated<boolean>;
  cancelled_at: Timestamp | null;
  /** ADR-0080 ②: mid-cycle addition awaiting its first renewal invoice —
   *  legitimately active though unpaid; cleared by the renewal that bills it. */
  awaiting_first_charge: Generated<boolean>;
  /** 0097 (ADR-0342): granted by the free trial, not bought. Cleared by the paid
   *  reconciliation on what the buyer paid for; the rest is switched off there. */
  trial_grant: Generated<boolean>;
  /** 0126: hidden from the GUEST page by the owner (still owned and billed). NULL = shown. */
  hidden_at: Timestamp | null;
  /** 0126: who hid it (tenant user id / operator), for the audit trail. */
  hidden_by: string | null;
  /** 0165 (ADR-0515): on BY A 7-DAY TRY until this instant — not bought, never billed;
   *  the hourly tick switches it off then. NULL = not a try (bought, trial grant, or off). */
  try_until: Timestamp | null;
}

/** 0165 (ADR-0515): one row per (tenant, module) EVER — the "once per module" try rule,
 *  the reminder stamp and the outcome. */
export interface ModuleTryTable {
  id: Generated<string>;
  tenant_id: string;
  module: string;
  started_at: Generated<Timestamp>;
  try_until: Timestamp;
  reminded_at: Timestamp | null;
  ended_at: Timestamp | null;
  outcome: "kept" | "stopped" | "expired" | null;
}

/** 0097 (ADR-0342): the card-less free trial — one per lead. A trialling tenant has
 *  NO subscription row, so the billing tick cannot mint an invoice or dunning for it. */
export interface FreeTrialTable {
  id: Generated<string>;
  lead_id: string;
  prospect_id: string | null;
  /** NULL while provisioning is in flight (a re-submit resumes it). */
  tenant_id: string | null;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  terms_accepted_at: Timestamp;
  terms_text: string;
  photo_rights_declared_at: Timestamp;
  photo_rights_text: string;
  /** 0141 (ország-réteg 3/7): the legal pack of the accepted wordings — <country>/<lang>/<version>. */
  legal_pack: string | null;
  started_at: Generated<Date>;
  trial_until: Timestamp;
  coupon_offer_id: string | null;
  /** 0103 (ADR-0354): the continuation offer pinned at start — valid to the trial's last day. */
  offer_id: string | null;
  status: Generated<"active" | "converted" | "lapsed" | "purged">;
  converted_at: Timestamp | null;
  lapsed_at: Timestamp | null;
  /** 0099: the lapsed trial's data was deleted after the 90-day retention (tenant_id → NULL). */
  purged_at: Timestamp | null;
  /** 0099: what the purge deleted — row counts per table, slug, files; never the content. */
  purge_report: NullableJson;
  created_at: Generated<Timestamp>;
}

/** 0101 (ADR-0348): the retroactive trial letter's one-shot log — one row per lead (a mail,
 *  an SMS or an operator exclusion), and (channel, address_key) unique per address. */
export interface TrialCampaignTable {
  id: Generated<string>;
  lead_id: string;
  prospect_id: string | null;
  channel: "email" | "sms" | "excluded";
  /** recipientKey(email) for mail, E.164 for SMS; NULL only for an exclusion. */
  address_key: string | null;
  status: Generated<"claimed" | "sent" | "excluded">;
  /** The operator's exclusion reason, or a send detail. */
  note: string | null;
  created_at: Generated<Timestamp>;
  sent_at: Timestamp | null;
}

/** 0134 (ADR-0439): the behaviour message — ONE automatic message per lead (variant A), sent when
 *  the lead acts on the plan page; (channel, address_key) unique per address. */
export interface BehaviorMessageTable {
  id: Generated<string>;
  lead_id: string;
  prospect_id: string | null;
  /** return = came back to the plan · price = opened „Árak és rendelés” · start = pressed the trial button, did not send it. */
  trigger: "return" | "price" | "start";
  trigger_at: Timestamp;
  channel: "email" | "sms";
  /** recipientKey(email) for mail, E.164 for SMS. */
  address_key: string;
  status: Generated<"claimed" | "sent">;
  detail: string | null;
  /** The text that went out (SMS, or the mail's subject + plain text). */
  body: string | null;
  created_at: Generated<Timestamp>;
  sent_at: Timestamp | null;
}

/** 0135 (ADR-0442): the non-opener follow-up letter — one send per lead and per address. */
export interface NonopenerFollowupTable {
  id: Generated<string>;
  lead_id: string;
  prospect_id: string | null;
  /** recipientKey(email) of the address the letter went to. */
  address_key: string;
  status: Generated<"claimed" | "sent">;
  /** The send detail (provider:id). */
  note: string | null;
  created_at: Generated<Timestamp>;
  sent_at: Timestamp | null;
}

/** 0115 (ADR-0405): the automatic outreach go list — one row per lead, sent by the prod
 *  timer through the send-all gates (src/outreach/autoDispatch.ts). */
/** 0161 — the one-off correction letter per lead (src/outreach/fixLetter.ts). */
export interface FixLetterTable {
  id: Generated<string>;
  lead_id: string;
  old_prospect_id: string;
  rule: string;
  matched: string;
  status: Generated<"selected" | "ready" | "held" | "approved" | "sent" | "rejected" | "skipped">;
  prospect_id: string | null;
  main_id: string | null;
  alt_id: string | null;
  note: string | null;
  tries: Generated<number>;
  decided_by: string | null;
  decided_at: Timestamp | null;
  sent_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

/** 0187 — the non-opener re-plan (nonOpenerReplan.ts): two new plans onto the owner's page, once per lead. */
export interface NonopenerReplanTable {
  id: Generated<string>;
  lead_id: string;
  old_prospect_id: string;
  reason: string;
  status: Generated<"selected" | "ready" | "held" | "approved" | "rejected">;
  prospect_id: string | null;
  main_id: string | null;
  alt_id: string | null;
  note: string | null;
  tries: Generated<number>;
  decided_by: string | null;
  decided_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface OutreachDispatchTable {
  id: Generated<string>;
  lead_id: string;
  artifact_id: string;
  prospect_id: string | null;
  status: Generated<"queued" | "sending" | "sent" | "held" | "skipped" | "cancelled">;
  queued_by: string;
  queued_at: Generated<Timestamp>;
  attempts: Generated<number>;
  last_attempt_at: Timestamp | null;
  note: string | null;
  sent_at: Timestamp | null;
  /** 0127: the owner's own wording for this lead's first outreach (src/outreach/copyOverride.ts); null = machine text. */
  copy_override: JSONColumnType<Record<string, unknown> | null, string | null, string | null>;
  /** 0140 (ADR-0437/3-5): the lead's country the dispatcher claimed the row for; NULL = an older (Hungarian) row. */
  country: string | null;
}

// --- Subscription (migration 0039) — the tenant billing cycle (ADR-0080). ---

/** ADR-0344 (0098): the trial's T−3 / T−1 warning log — one row per trial, step and
 *  channel; the unique key is the never-twice guard. */
export interface FreeTrialNoticeTable {
  id: Generated<string>;
  free_trial_id: string;
  /** t3 / t1 = before the trial ends (0098); p7 = 7 days before the retention purge (0099); x0 = the lapse notice (0170). */
  /** l0 = start SMS, l2/l4/l6/l8 = login reminders on trial day 2/4/6/8 (0121). */
  /** e4 = red console flag, m5 = live-site MMS, h7 = helper letter, s10 = stalled (0125, ADR-0425). */
  step: "t3" | "t1" | "p7" | "x0" | "l0" | "l2" | "l4" | "l6" | "l8" | "e4" | "m5" | "h7" | "s10";
  /** 'mark' = a console signal, nothing was sent (0125). */
  channel: "email" | "sms" | "mms" | "mark";
  status: Generated<"claimed" | "sent" | "failed" | "skipped">;
  detail: string | null;
  created_at: Generated<Timestamp>;
}

/** 0100: the operator alert ledger for stuck free trials (src/trial/watch.ts) — one row per
 *  (trial, kind, ref); the unique key is the alert-once guard. A claim whose alert could not
 *  go out (no recipient, every channel failed) is deleted, so the next tick retries. */
export interface FreeTrialAlertTable {
  id: Generated<string>;
  free_trial_id: string;
  kind: "lapse_overdue" | "notice_failed" | "site_not_live" | "continuation_stuck" | "login_not_sent";
  /** The offending record (notice id / payment id) where a trial can have several; else ''. */
  ref: Generated<string>;
  status: Generated<"claimed" | "sent">;
  detail: string | null;
  created_at: Generated<Timestamp>;
}

/** One subscription per tenant, one renewal day: every monthly module folds into
 *  this common cycle (one charge, one invoice per period). Renewals run through
 *  the existing spine as order_intent kind='renewal'. */
export interface SubscriptionTable {
  id: Generated<string>;
  tenant_id: string;
  /** 0135 (ADR-0443): the region/currency the customer bought in — renewals, upsells,
   *  module changes price from HERE, never a default. Required on insert on purpose. */
  pricing_region: string;
  currency: string;
  billing_period: Generated<"monthly" | "annual">;
  /** ADR-0088 §8: billing period the NEXT renewal should bill (monthly→annual
   *  switch armed by the tenant); NULL = no change. Cleared by the renewal
   *  payment that applied it — the paid period is never touched, no proration. */
  pending_period: "annual" | "monthly" | null;
  /** Renewal day derives from this: the date of the first paid payment. */
  anchor_date: Timestamp;
  current_period_start: Timestamp;
  /** The next renewal due date (T in the dunning ladder). */
  current_period_end: Timestamp;
  status: Generated<"active" | "past_due" | "frozen" | "cancelled">;
  /** 'invoice' = díjbekérő + pay-link (pilot default); 'token' = Barion auto-charge. */
  payment_method: Generated<"invoice" | "token">;
  /** Barion RecurrenceId once InitiateRecurrence ran (slice ⑤); NULL until then. */
  recurrence_token: string | null;
  /** 0040: the initiating payment's card-scheme TraceId — replayed on every MIT
   *  charge (3DS); without it the issuer declines. */
  recurrence_trace_id: string | null;
  /** ADR-0226 (0076): the stored card's MASK for the Pénztárca — brand, last 4,
   *  expiry, when it became the mandate. The full PAN never reaches us; NULL on a
   *  pre-0076 token until its next charge/renewal reports the card. */
  card_brand: string | null;
  card_last4: string | null;
  card_exp_month: number | null;
  card_exp_year: number | null;
  card_saved_at: Timestamp | null;
  cancel_at_period_end: Generated<boolean>;
  cancelled_at: Timestamp | null;
  frozen_at: Timestamp | null;
  /** When a freeze was LIFTED by payment (0063). frozen_at is cleared by that very
   *  event, so it cannot carry the news — and a silent return is what the owner
   *  actually complained about (ADR-0080 ⑥). */
  restored_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

/** 0041: remote SMS queue — the sender environment enqueues (SMS_PROVIDER=queue),
 *  the Debian-box relay drains it onto the GSM modem via the pull/ack API. */
export interface SmsOutboxTable {
  id: Generated<string>;
  to_phone: string;
  body: string;
  status: Generated<"queued" | "sending" | "sent" | "failed">;
  attempts: Generated<number>;
  last_error: string | null;
  created_at: Generated<Timestamp>;
  pulled_at: Timestamp | null;
  sent_at: Timestamp | null;
}

/** 0081 (ADR-0282): the remote MMS queue — prod enqueues (MMS_PROVIDER=queue),
 *  the Debian-box relay drains it onto the modem. A stale 'sending' becomes
 *  'unknown' (never auto-resent: a cold MMS twice is worse than a human decision). */
export interface MmsOutboxTable {
  id: Generated<string>;
  prospect_id: string | null;
  /** 0125 (ADR-0425): the trial's day-5 live-site MMS — the ack starts its companion SMS. */
  free_trial_id: Generated<string | null>;
  to_phone: string;
  subject: string;
  image: Buffer;
  status: Generated<"queued" | "sending" | "sent" | "failed" | "unknown">;
  attempts: Generated<number>;
  last_error: string | null;
  message_id: string | null;
  created_at: Generated<Timestamp>;
  pulled_at: Timestamp | null;
  sent_at: Timestamp | null;
  alerted_at: Timestamp | null;
  /** 0129 (ADR-0430): the image's caption on Viber/WhatsApp (the companion SMS text); NULL = MMS only. */
  messenger_text: string | null;
  /** 0129: where it actually went — set by the ack. */
  channel: "mms" | "viber" | "whatsapp" | null;
  /** 0129: the lead's Viber last-seen line read just before the send. */
  peer_seen_before: string | null;
  /** 0129: the messenger receipt read back from the chat. */
  receipt: "sent" | "delivered" | "read" | null;
  delivered_at: Timestamp | null;
  read_at: Timestamp | null;
  /** 0129: the last-seen line at the latest check, and that check's time. */
  peer_seen_last: string | null;
  checked_at: Timestamp | null;
  /** 0130: this row is the MMS+SMS fallback of that messenger row (owner's „Mehet MMS + SMS-ben is”). */
  fallback_of: string | null;
  /** 0130, on the messenger row: the owner's decision on the "not seen" tab. */
  fallback_decision: "send" | "skip" | null;
  fallback_decided_at: Timestamp | null;
  fallback_decided_by: string | null;
  /** 0131: 'whatsapp' = the automatic WhatsApp follow-up of an unseen Viber outreach (never an MMS). */
  force_channel: "whatsapp" | null;
}

/** 0130 (ADR-0430): Viber / WhatsApp presence of a number, read on the S10 without sending. */
export interface MessengerPresenceTable {
  phone: string;
  whatsapp: "yes" | "no" | "unknown";
  viber: "yes" | "no" | "unknown";
  viber_seen: string | null;
  viber_age_days: number | null;
  checked_at: Timestamp;
}

/** 0051+0052 (ADR-0098): AAM-cap alert stamp — exactly ONE send per (year,
 *  tier%, channel) triple however often the daily billing tick fires; a new
 *  year resets naturally. Per-channel (dunning_event style): a failed email
 *  retries without re-sending the SMS. */
/** ADR-0414: one row per paid payment — whoever inserts it sends the owner's
 *  "payment arrived" alert (the gateway callback repeats). Renewals wait for the
 *  daily digest (digest_at). */
export interface PaymentAlertTable {
  payment_id: string;
  kind: string;
  created_at: Generated<Timestamp>;
  sent_at: Timestamp | null;
  digest_at: Timestamp | null;
}

export interface AamAlertTable {
  year: number;
  /** Threshold percent signalled: 80 (warn) or 100 (cap crossed). */
  tier: number;
  channel: Generated<"sms" | "email">;
  sent_at: Generated<Timestamp>;
}

/** 0108 (ADR-0374): every SMS decision of the house alert — the noise filter reads it
 *  (same key at most once per 6 h, at most 4 alert SMS per hour, the held-back count rides
 *  on the next one). The e-mail goes out regardless.
 *  0109 (ADR-0376): 'night' = held by the 22–07 quiet hours, 'night_digested' = counted
 *  into the morning digest SMS. */
export interface HouseAlertSmsTable {
  id: Generated<string>;
  tag: string;
  dedupe_key: string;
  status: "sent" | "suppressed" | "failed" | "night" | "night_digested";
  subject: string;
  created_at: Generated<Timestamp>;
}

/** 0108 (ADR-0374): "one incident = one alert" — the stall sweep claims the key BEFORE
 *  alerting and releases it when no channel carried the alert. */
export interface HouseAlertOnceTable {
  key: string;
  tag: string;
  created_at: Generated<Timestamp>;
}

/** 0052 (ADR-0098/c): platform-level key-value settings edited on the console
 *  /settings page. The matching env var (if any) is the fallback; the DB value
 *  overrides it without a deploy. Keys so far: 'alert_phone', 'alert_email'. */
export interface AppSettingTable {
  key: string;
  value: string;
  updated_at: Generated<Timestamp>;
}

/** 0044 (ADR-0084): what we told THIS tenant — the source of the admin's Üzenetek
 *  tab. Distinct from sms_outbox (delivery queue) and dunning_event (audit trail
 *  of which ladder step fired): this one carries subject + body + read state, i.e.
 *  the tenant's own point of view. Only tenant-bound messages land here — cold
 *  outreach never does (the recipient is not a customer yet). */
export interface TenantMessageTable {
  id: Generated<string>;
  tenant_id: string;
  channel: "email" | "sms";
  kind:
    | "credentials"
    | "invoice"
    | "site_live"
    | "domain"
    | "multilang"
    | "booking"
    | "review"
    | "dunning"
    /** ADR-0108: havi forgalmi kimutatás. */
    | "traffic"
    /** 0071: heti programajánló a tulajnak (új programok, kiválasztás-figyelmeztetés). */
    | "programs"
    | "other";
  /** NULL for SMS (no subject) — the view then titles it from the body's first line. */
  subject: string | null;
  body_text: string;
  /** The address as known AT SEND TIME; a later contact-email change must not rewrite it. */
  recipient: string;
  /** Attachment NAME only — the invoice PDF stays in invoice.pdf_base64 (one document, one home). */
  attachment_name: string | null;
  /** Optional anchor to the record that triggered it (e.g. 'invoice' + invoice.id), so the
   *  view can deep-link to the Dokumentumok tab. Not an FK: several tables qualify. */
  related_kind: string | null;
  related_id: string | null;
  sent_at: Generated<Timestamp>;
  read_at: Timestamp | null;
}

/** 0056 (ADR-0110): the accommodation's PUBLISHED legal identity — what its own
 *  imprint and privacy notice show. Seeded from the buyer data at first edit, then
 *  owned by the tenant: a change on the invoice must not silently rewrite the
 *  published imprint (and a registry number is never asked for at checkout).
 *  Every field is nullable on purpose — a missing fact renders as a loud
 *  "— nincs megadva —", never as a guess. */
export interface TenantLegalTable {
  tenant_id: string;
  legal_name: string | null;
  address: string | null;
  tax_number: string | null;
  reg_number: string | null;
  ntak_id: string | null;
  email: string | null;
  phone: string | null;
  /** 0141 (ország-réteg 3/7): the country's mandatory local imprint items, LEGAL_LOCAL id → value. */
  local_fields: Generated<Record<string, string | null>>;
  /** Generated<Date>, not Generated<Timestamp>: the nested ColumnType makes the
   *  insert side unassignable from a plain Date (see module_price for the same shape). */
  updated_at: Generated<Date>;
}

/** 0057 (ADR-0111): per-COUNTRY legal-pack status. The key is the country, not the
 *  language: Austria and Germany share a language but not a legal system. Only
 *  'approved' opens a gate — every other value (and a missing row) keeps it shut. */
export interface MarketTable {
  country: string;
  legal_status: Generated<string>;
  approved_by: string | null;
  approved_at: Date | null;
  note: string | null;
  updated_at: Generated<Date>;
}

/** 0133 (ADR-0437): the COUNTRY LAYER — one master-data row per country, picked by the
 *  lead's coordinate (raw.country). No row = the caller fails closed. Read through
 *  src/country.ts (countryConfig / countryConfigSync), never directly. */
export interface CountryTable {
  iso2: string;
  name: string;
  aliases: JSONColumnType<string[]>;
  default_lang: string;
  time_zone: string;
  currency: string;
  pricing_region: string;
  area_bbox: JSONColumnType<[number, number, number, number]>;
  search_keywords: JSONColumnType<Record<string, string[]>>;
  portal_domains: JSONColumnType<string[]>;
  own_site_tlds: JSONColumnType<string[]>;
  search_lang: string;
  search_region: string;
  browser_locale: string;
  accept_language: string;
  dial_code: string;
  trunk_prefix: string;
  mobile_prefixes: JSONColumnType<string[]>;
  phone_plan: Generated<string>;
  phone_nsn_min: number;
  phone_nsn_max: number;
  outreach_channels: JSONColumnType<string[]>;
  send_window_from: number;
  send_window_to: number;
  daily_quota: number;
  invoice_lang: string;
  legal_pack: string;
  /** 0135: the payment gateway that charges this country's buyers (today: 'barion'). */
  payment_provider: Generated<string>;
  tourist_tax_model: Generated<string>;
  /** 0139: public holidays, "MM-DD" (every year) | "YYYY-MM-DD" (once); the reply-answer window is shut on them. */
  public_holidays: Generated<string[]>;
  /** 0155 („Országok / Árazás” 4. fázis): the dispatch rules of the country (today's values as defaults). */
  dispatch_min_own_photos: Generated<number>;
  dispatch_photo_mode: Generated<string>;
  dispatch_stock_ok: Generated<boolean>;
  dispatch_sites: Generated<JSONColumnType<string[]>>;
  dispatch_channels: Generated<JSONColumnType<string[]>>;
  dispatch_approval: Generated<string>;
  dispatch_rules: Generated<JSONColumnType<Record<string, boolean>>>;
  send_weekdays: Generated<number>;
  /** 0185: the send days of the other letters (same bits as send_weekdays). */
  nonopener_weekdays: Generated<number>;
  trial_weekdays: Generated<number>;
  behavior_weekdays: Generated<number>;
  escalation_weekdays: Generated<number>;
  skip_holidays: Generated<boolean>;
  nonopener_on: Generated<boolean>;
  nonopener_days: Generated<number>;
  nonopener_count: Generated<number>;
  nonopener_daily_cap: Generated<number>;
  escalation_followup: Generated<boolean>;
  /** 0193: the site auto-approval waits until the owner ruled on this many of the country's plans (0 = never waits). */
  site_auto_after: Generated<number>;
  /** 0194: the lead qualifications whose plans may reach the owner's page / go out unapproved by him (null = all). */
  plan_qualifications: Generated<JSONColumnType<string[]> | null>;
  /** 0157 („Országok / Árazás” 2. fázis): the lifecycle — Indulás time, Szünetel time and who paused. */
  launched_at: Generated<Date | null>;
  paused_at: Generated<Date | null>;
  paused_by: Generated<string | null>;
  /** 0158: where the public holidays came from (e.g. Nager.Date) and when they were last fetched. */
  holiday_source: Generated<string | null>;
  holiday_fetched_at: Generated<Date | null>;
  /** 0166: the personal letter's sender name in this country (NULL: HU → the configured default, elsewhere none). */
  sender_name: Generated<string | null>;
  /** 0169: the country's own cold mailbox (full address), written by the provisioning after the API created it; NULL = none. */
  sender_mailbox: Generated<string | null>;
  /** 0169: the mailboxes of earlier names — still read by the replies collector. */
  sender_mailbox_old: Generated<string[]>;
  /** 0176 (ADR-0560): the direct-guest guarantee — within this many months at least one guest contact must come
   *  (0 = no guarantee in the country), else this many months are not billed. */
  guarantee_months: Generated<number>;
  guarantee_free_months: Generated<number>;
  /** 0186 (ADR-0593, owner 2026-12-08): the free trial's length in days in this country (1–90, default 60 = 2 months). */
  trial_days: Generated<number>;
  updated_at: Generated<Date>;
}

/** 0176 (ADR-0560): one per tenant — the direct-guest guarantee the paid subscription was born with (the country's
 *  values and the terms version then), the measurement's decision and the free months the renewal applied. */
export interface TenantGuaranteeTable {
  id: Generated<string>;
  tenant_id: string;
  subscription_id: string | null;
  country: string;
  window_months: number;
  free_months: number;
  terms_version: string;
  window_start: string;
  window_end: string;
  status: Generated<"pending" | "met" | "free">;
  contacts: number | null;
  decided_at: Timestamp | null;
  free_from: string | null;
  free_until: string | null;
  applied_at: Timestamp | null;
  notified_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

/** 0057: append-only record of market decisions — who opened a market, when, on what
 *  ground. A status column says where we are; this says how we got there. */
export interface MarketLogTable {
  id: Generated<string>;
  country: string;
  action: string;
  actor: string;
  reason: string;
  created_at: Generated<Date>;
}

/** Append-only dunning log per cycle (= renewal order): which step went out on
 *  which channel, when — the daily timer's idempotence truth (ADR-0080 ⑤). */
export interface DunningEventTable {
  id: Generated<string>;
  subscription_id: string;
  order_intent_id: string;
  step:
    | "pre_notice"
    | "charge"
    | "reminder"
    | "final_warning"
    | "freeze"
    | "cancel";
  channel: "email" | "sms" | "system";
  sent_at: Generated<Timestamp>;
}

/** 0138 (tervvaltas E): one row per owner plan switch — report + „Visszavonás” (= switch back to `from`). */
export interface SitePlanSwitchTable {
  id: Generated<string>;
  site_id: string;
  from_artifact_id: string | null;
  to_artifact_id: string | null;
  at: Generated<Timestamp>;
  /** 'tenant_user:<id>' from the admin, else a script / operator name. */
  actor: string;
}

export interface SiteTable {
  id: Generated<string>;
  tenant_id: string;
  /** The approved mock this site was provisioned from (lineage). */
  source_artifact_id: string | null;
  /** Site state machine (ADR-0014): provisioned = private preview; live = public. */
  status: Generated<
    "draft" | "provisioned" | "live" | "suspended" | "deactivated"
  >;
  /** Server-side snapshot path (sites/<tenant_id>/index.html). */
  path: string | null;
  /** Opaque token for the private preview URL (/site/<preview_token>). */
  preview_token: string;
  /** Platform subdomain label — the live site is public on <slug>.citoviso.com (0017). */
  slug: string | null;
  /** The tenant's own domain once registered through us (ADR-0020); NULL until then. */
  custom_domain: string | null;
  /** ADR-0071: custom-domain beszerzés állapotgépe; custom_domain CSAK 'live'-nál élesedik. */
  custom_domain_status: Generated<
    | "none"
    | "pending"
    | "registering"
    | "registered"
    | "dns_pending"
    | "tls_pending"
    /** 0106: the name is bought (and paid), the DNS/TLS setup is being retried. */
    | "setup_retry"
    | "live"
    | "failed"
  >;
  /** The registrar's ORDER reference of the purchase (ADR-0020 §4). */
  registrar_ref: string | null;
  /** 0114: end of the domain's registration period — read from the registrar by the daily
   *  renewal sync (until its first run: purchase + 1 year). Separate from the commitment. */
  domain_expires_at: Timestamp | null;
  /** 0114: the registrar's SERVICE id — the auto-renew switch lives on it. */
  registrar_service_ref: string | null;
  /** 0114: the auto-renew switch as MEASURED at the registrar (not the wanted state). */
  domain_auto_renew: boolean | null;
  /** 0114 (owner 2026-10-25): set when the subscription ended — no renewal past this
   *  expiry. NULL = paying tenant, we renew. */
  domain_renew_end: Timestamp | null;
  /** 0114: the renewal sync's last run on this row, and what it found (NULL = fine). */
  domain_renew_checked_at: Timestamp | null;
  domain_renew_problem: string | null;
  /** Last beszerzés error (diagnostics + the tenant-admin state indicator). */
  domain_provision_error: string | null;
  provisioned_at: Generated<Timestamp>;
  /** Set when flipped to public 'live' (payment gate); null while private. */
  live_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  /** Tenant-owned content overrides (0011); NULL → use the artifact's siteData. */
  edited_site_data: NullableJson;
  /** 0075 (ADR-0208 ⑥.4): when the hourly tick first saw an undeclared price gap;
   *  NULL = none. Cleared when the gap closes (the episode ends). */
  price_gap_since: Timestamp | null;
  /** 0075: when the last weekly price-gap reminder went out (claimed conditionally). */
  price_gap_reminded_at: Timestamp | null;
}

// --- Tenant auth (migration 0011, ADR-0023) — data-plane magic-link login. ---
export interface TenantUserTable {
  id: Generated<string>;
  tenant_id: string;
  /** Stable login identifier issued from the business name (0013). */
  username: string;
  /** Changeable communication email (0013, was `email`). */
  contact_email: string;
  role: Generated<string>;
  /** scrypt hash "salt:hex" of the issued password (0012). */
  password_hash: string | null;
  created_at: Generated<Timestamp>;
  last_login_at: Timestamp | null;
  /** 0085 (Elek T-3): when the OWNER chose their password; NULL = only the unsent
   *  placeholder. A session cookie issued before it is refused (tenantAuth). */
  password_set_at: Timestamp | null;
}

/** Control-plane (internal console) login — separate realm from tenant_user (ADR-0021). */
export interface OperatorUserTable {
  id: Generated<string>;
  username: string;
  display_name: string;
  /** Prepared for the deferred granular RBAC (superadmin now). */
  role: Generated<string>;
  /** scrypt hash "salt:hex". */
  password_hash: string;
  /** ADR-0067 ③ (0037): the console language of THIS operator — the setting
   *  belongs to the person, not the installation. */
  lang: Generated<string>;
  created_at: Generated<Timestamp>;
  last_login_at: Timestamp | null;
  /** ADR-0363 (0106): a console session issued before this moment is void —
   *  set by a password change or reset. NULL = no cut yet. */
  sessions_valid_from: Timestamp | null;
}

export interface LoginTokenTable {
  id: Generated<string>;
  tenant_user_id: string;
  /** 0085: SHA-256 hex of the one-time password-link token (never the token). */
  token: string;
  expires_at: Timestamp;
  used_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

// --- Payment (migration 0006) — the pilot pay-link record (Slice 2). ---
export interface PaymentTable {
  id: Generated<string>;
  order_intent_id: string;
  amount: number;
  currency: Generated<string>;
  period: "monthly" | "annual";
  gateway: Generated<string>;
  /** Gateway payment reference (Barion PaymentId; mock: own ref). */
  gateway_ref: string | null;
  pay_url: string | null;
  /** ADR-0251 (0077): `reserved` = the gateway holds the amount while the domain is
   *  being registered; `released` = the hold was given back (nothing charged). */
  status: Generated<"pending" | "paid" | "failed" | "cancelled" | "reserved" | "released" | "refunded">;
  /** ADR-0498 (0159): the money went back to the card (payment/refund.ts). */
  refunded_at: Timestamp | null;
  /** ADR-0498 (0159): the refunded amount, minor unit of `currency`. */
  refund_amount: number | null;
  /** ADR-0498 (0159): the provider's refund reference (Barion: the refund transaction id). */
  refund_ref: string | null;
  /** ADR-0251 (0077): this pay-link asked for a HOLD (Reservation), not a charge. */
  reservation: Generated<boolean>;
  /** ADR-0226 (0076): this pay-link asked the gateway to store a token — the
   *  webhook reads the FACT from here, not from the order kind (an upsell paid
   *  "with another card" and a card_update both initiate). */
  initiates_recurrence: Generated<boolean>;
  created_at: Generated<Timestamp>;
  paid_at: Timestamp | null;
}

/** ADR-0226 (0076): a tenant's former stored cards (mask only) — replaced or
 *  revoked; the Pénztárca "Korábbi kártyák" list. */
export interface SavedCardHistoryTable {
  id: Generated<string>;
  tenant_id: string;
  card_brand: string | null;
  card_last4: string | null;
  card_exp_month: number | null;
  card_exp_year: number | null;
  saved_at: Timestamp;
  ended_at: Generated<Timestamp>;
  end_reason: "replaced" | "revoked";
  created_at: Generated<Timestamp>;
}

// --- Invoice (migration 0007) — the financial end of the loop (Slice 3). ---
export interface InvoiceTable {
  id: Generated<string>;
  payment_id: string;
  provider: string;
  invoice_number: string | null;
  /** Számlázz.hu áfakulcs; 'AAM' = alanyi adómentes (VAT-exempt). vat PER invoice. */
  vat_key: Generated<string>;
  vat_rate: Generated<number>;
  net: number;
  gross: number;
  currency: Generated<string>;
  status: Generated<"issued" | "failed" | "storno" | "cancelled">;
  error: string | null;
  issued_at: Generated<Timestamp>;
  // ── Document (0030): keep the bizonylat, not just its number. ──
  /** Issued PDF as base64; null when the provider returned none (e.g. mock). */
  pdf_base64: string | null;
  fulfillment_date: Timestamp | null;
  due_date: Timestamp | null;
  /** Tax treatment this document was issued under (mirrors order_intent). */
  vat_treatment: "aam" | "reverse_charge" | null;
  /** Storno/correction chain: the invoice this one cancels or amends. */
  cancels_invoice_id: string | null;
  /** 0135: the MNB rate (HUF per unit) a non-HUF invoice was issued with; NULL for HUF. */
  fx_rate: string | null;
  fx_date: Timestamp | null;
  /** 0135: the buyer facts the tax counters (AAM, OSS, A60) group by. */
  buyer_country: string | null;
  buyer_type: string | null;
  buyer_eu_vat_number: string | null;
}

// --- Self-serve auto-mock intake (migration 0010, ADR-0022). ---
export interface MockRequestTable {
  id: Generated<string>;
  /** Opaque token for the emailed preview URL (/m/<token>). */
  token: string;
  business_name: string;
  town: string;
  business_type: string | null;
  /** Email or phone the mock is sent to. */
  contact: string;
  /** Optional Google Maps / own-site link for a precise resolve. */
  maps_link: string | null;
  /** Exact location the visitor picked on the map (primary resolve input). */
  lat: number | null;
  lon: number | null;
  status: Generated<
    "received" | "resolving" | "generating" | "sent" | "needs_review" | "failed"
  >;
  lead_id: string | null;
  artifact_id: string | null;
  /** A4 match confidence of the resolved place (drives gated-auto). */
  match_confidence: number | null;
  /** Guardian outcome flags / send record. */
  flags: JSONColumnType<string[]>;
  error: string | null;
  created_at: Generated<Timestamp>;
  processed_at: Timestamp | null;
  sent_at: Timestamp | null;
}

export interface SchemaMigrationsTable {
  name: string;
  applied_at: Generated<Timestamp>;
}

// --- Operator-editable pricing (migration 0016; region-keyed in 0020). ---
/**
 * One pricing row per market region (PK = region slug, e.g. 'hu', 'global').
 * 'global' is the fallback pricelist. `currency` is ISO 4217 ('HUF' | 'EUR');
 * amounts are integers in that currency's minor-free major unit (no fractional Ft/€).
 */
export interface PricingConfigTable {
  region: string;
  currency: string;
  base_monthly: number;
  annual_free_months: number;
  /** ADR-0109 ①: custom domain fee per MONTH (row currency), flat — no free tier. */
  custom_domain_monthly: number;
  /** ADR-0093: purchase-cost cap for the registrar buy — ALWAYS EUR (guards OUR cost). */
  domain_max_price_eur: Generated<number>;
  /** ADR-0093: minimum subscription commitment implied by a custom domain (months). */
  domain_min_commitment_months: Generated<number>;
  /** ADR-0109 ②/⑧: minimum monthly package LIST total to be ALLOWED a custom
   *  domain (discounts excluded). Not a waiver threshold — an entry condition. */
  domain_min_package_monthly: Generated<number>;
  /** ADR-0094: the domain's defined purchase price in the early-exit settlement. */
  domain_buyout_price: Generated<number>;
  pricing_confirmed: Generated<boolean>;
  /** ADR-0360 ②: the domain counts as package content (no monthly fee) where a package
   *  carries it AND the TLD is marked free-in-package. Off = the ADR-0109 behaviour. */
  domain_free_in_package: Generated<boolean>;
  /** 0171: the market offers „connect your existing domain” (ADR-0608). */
  own_domain_offered: Generated<boolean>;
  /** 0135: false = a row written before 0135, in MAJOR units (the loader scales it). */
  minor_units: Generated<boolean>;
  updated_at: Timestamp;
}

/** ADR-0360 ①: module → the LOWEST tier that carries it (higher tiers inherit). The
 *  'domain' pseudo-module may sit here too. Empty table = the code seed (PRESETS). */
export interface PackageModuleTable {
  module_id: string;
  tier: "alap" | "ajanlott" | "teljes";
  updated_at: Generated<Timestamp>;
}

/** ADR-0360 ③: per market, the domain endings we offer and what they cost / earn. */
export interface DomainTldTable {
  region: string;
  /** Leading dot, lowercase letters only (".hu"). */
  tld: string;
  offered: Generated<boolean>;
  /** Measured NET yearly purchase price in `cost_currency`; NULL = never measured. */
  cost_net: number | null;
  cost_currency: Generated<string>;
  cost_measured_at: Timestamp | null;
  /** Purchase-cost cap (NET, `cost_currency`) the registrar buy must stay under. */
  max_cost: number;
  /** Monthly fee (row currency of the market) when the domain is NOT package content. */
  monthly_fee: number;
  free_in_package: Generated<boolean>;
  /** 0135: false = a row written before 0135, in MAJOR units (the loader scales it). */
  minor_units: Generated<boolean>;
  sort: Generated<number>;
  updated_at: Generated<Timestamp>;
}

/** Per-module monthly add-on price (HUF). */
export interface ModulePriceTable {
  module_id: string;
  price_monthly: number;
  updated_at: Timestamp;
}

/** 0135: a non-HU region's module add-on prices (minor units of the region's currency). */
export interface ModulePriceRegionTable {
  region: string;
  module_id: string;
  price_monthly: number;
  updated_at: Timestamp;
}

/** 0135: MNB official daily rate — tax counters + foreign-currency invoices only. */
export interface FxRateTable {
  rate_date: string;
  currency: string;
  huf_per_unit: string;
  source: Generated<string>;
  fetched_at: Generated<Timestamp>;
}

/** Operator-editable scrape area (0018): a WGS84 bbox the scraper queries. */
export interface RegionTable {
  /** URL-safe slug, stable (scrape_run rows reference it). */
  id: string;
  label: string;
  south: number;
  west: number;
  north: number;
  east: number;
  /** Circle model (0019): center + radius; the bbox above is derived from these. */
  center_lat: number | null;
  center_lon: number | null;
  radius_km: number | null;
  country: Generated<string>;
  /** Inactive = kept for history, not offered on the scrape launcher. */
  active: Generated<boolean>;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

export interface LanguagePackTable {
  /** BCP-47 primary subtag ("pl", "de"…) — one pack per language (ADR-0036). */
  lang: string;
  /** Map: Hungarian source string → translated string. */
  strings: JSONColumnType<Record<string, string>>;
  status: Generated<"generated" | "approved">;
  generated_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

/** ADR-0045 ③ (§J.25): document-level KB translation — one row per (entry, lang).
 *  source_hash pins the Hungarian source version; a mismatch means stale → the
 *  ensure layer regenerates. */
export interface KbTranslationTable {
  entry_id: string;
  lang: string;
  /** sha256 of the Hungarian source (title + body) this translation was made from. */
  source_hash: string;
  title: string;
  body_md: string;
  generated_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

/**
 * Curator verdicts on suspected duplicate lead pairs (0022). The pair key is
 * order-independent: callers must store the smaller uuid in lead_a.
 */
export interface LeadLinkTable {
  lead_a: string;
  lead_b: string;
  verdict: "duplicate" | "same_owner" | "unrelated";
  kept_id: string | null;
  signal: string | null;
  note: string | null;
  decided_at: Generated<Timestamp>;
}

/**
 * Per-module settings for a site (0023, ADR-0044). A PRICED module must be
 * configurable — the field schema, defaults and version migrations live in
 * MODULE_CONFIG_REGISTRY (src/moduleConfig.ts).
 * Keyed on SITE (a setting belongs to a rendered page), while module_entitlement
 * stays tenant-scoped (that one is billing).
 */
/** ADR-0356 (0104): a site's former platform slugs. The old host 301s to the site's
 *  current address, and the label stays held forever (a freed label would later show
 *  ANOTHER lodging's site under an address already printed in sent mails). */
export interface SiteSlugAliasTable {
  slug: string;
  site_id: string;
  created_at: Generated<Timestamp>;
}

export interface SiteModuleConfigTable {
  site_id: string;
  module: string;
  /** Schema version this JSON conforms to; migrated forward on read. */
  version: number;
  config: JSONColumnType<Record<string, unknown>>;
  updated_at: Generated<Timestamp>;
  updated_by: string | null;
}

/** ADR-0429 (0128): where the owner stands in the setup questions — never the module status itself. */
export interface SiteSetupProgressTable {
  site_id: string;
  /** Registry topic id, or "_welcome" for the first-login walk. */
  item: string;
  step: Generated<number>;
  /** Insert/update as JSON text (the JSONColumnType convention); omitted on insert = {}. */
  draft: ColumnType<Record<string, unknown>, string | undefined, string>;
  skipped_at: Timestamp | null;
  hidden_at: Timestamp | null;
  completed_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
}

/** Append-only trail so an owner can ask for the previous settings back (0023). */
export interface SiteModuleConfigHistoryTable {
  id: Generated<number>;
  site_id: string;
  module: string;
  version: number;
  config: JSONColumnType<Record<string, unknown>>;
  replaced_at: Generated<Timestamp>;
  updated_by: string | null;
}

/**
 * A bookable UNIT of a site (0024): a room, an apartment, or the whole place.
 * Availability, portal calendars and booking requests all hang off a unit —
 * a four-apartment guesthouse is four units under one site and one subscription.
 * Every site gets a default unit so a single-unit owner never meets the concept.
 */
export interface SiteUnitTable {
  id: Generated<string>;
  site_id: string;
  name: string;
  /** Guests that fit; null = not stated (never guessed, §B.17). */
  capacity: number | null;
  description: string | null;
  /** Subpage address (0026). Stored, not derived: a URL that changed on rename
   *  would break every link and indexed result pointing at it. */
  slug: ColumnType<string | null, string | null | undefined, string | null>;
  /** This unit's own amenities, owner's words (0026). Site-wide ones stay on the
   *  amenities module. Has a DB default, so it may be omitted on insert. */
  amenities: ColumnType<string[], string | undefined, string>;
  /** "Csak a felsorolt időszakokban adom ki" (0028). false = open all year, seasons
   *  only refine price/minimum — the behaviour every existing unit already had. */
  seasonal_only: Generated<boolean>;
  /** ADR-0114 — this unit IS the whole place ("A szállás egésze"). At most one per
   *  site (partial unique index, 0059). Booking it takes every other unit off the
   *  market for those nights, and any booked room takes IT off the market. */
  is_whole_property: Generated<boolean>;
  /** 0075 (ADR-0208 ⑥.2): "nem adok meg árat" — where this unit has no price row,
   *  the owner quotes each guest individually. A DECISION, not a gap: no to-do row,
   *  no reminder, and the page lists the unit as "Egyedi ajánlat alapján". */
  price_on_request: Generated<boolean>;
  /** 0078 (ADR-0256): this unit IS the place itself, not a room — durable, unlike
   *  `is_whole_property`, which says whether it is LET as one. Represents-whole and
   *  not let as one → hidden from the guest (units.ts `isGuestVisibleUnit`). */
  represents_whole: Generated<boolean>;
  /** 0079 (ADR-0257): the place is let ONLY as one — this (whole-property) unit is the one
   *  thing a guest can book; every other unit is a room shown for presentation, never booked
   *  and never asked for a price. Only ever true together with `is_whole_property` (CHECK). */
  whole_only: Generated<boolean>;
  sort_order: Generated<number>;
  created_at: Generated<Timestamp>;
}

/**
 * Prices per UNIT (0025). An owner prices a room/apartment, not an abstract season,
 * so this shares availability's key. Seasons are recurring 'MM-DD' ranges; a row with
 * both dates NULL is the unit's base price.
 */
export interface UnitPriceTable {
  id: Generated<string>;
  unit_id: string;
  label: string | null;
  date_from: string | null;
  date_to: string | null;
  /** Whole currency units; the currency is a per-site pricing-module setting. */
  amount: number;
  /** 0138: the exact amount when it has a fraction (45,50 €); NULL = `amount` is exact. pg numeric → string. */
  amount_exact: Generated<string | null>;
  /** Minimum stay inside this season (0028). NULL → the module's site-wide minNights. */
  min_nights: number | null;
  sort_order: Generated<number>;
  created_at: Generated<Timestamp>;
  /** 0072: year-bound validity window (inclusive). Both NULL = recurring/timeless, as before. */
  valid_from: string | null;
  valid_to: string | null;
  /** 0072: the pre-expiry reminder went out (one per window). */
  expiry_notified_at: Timestamp | null;
  /** 0074: the recurring season this row is ONE YEAR's price of. NULL = not a year price. */
  parent_id: string | null;
  /** 0074: which year's occurrence the end-of-season question already went out for. */
  season_nudged_year: number | null;
}

/** Non-bookable days of a UNIT. Absent row = free (0024). */
export interface AvailabilityDayTable {
  unit_id: string;
  /** date — kept as an ISO 'YYYY-MM-DD' string, no timezone games. */
  day: string;
  state: "blocked" | "booked";
  /** 'manual' | 'booking:<request_id>' | 'ical:<calendar_link_id>'. */
  source: Generated<string>;
}

/** Guest booking requests awaiting the owner's one-tap verdict (0024). */
export interface BookingRequestTable {
  id: Generated<string>;
  site_id: string;
  unit_id: string;
  /** 0111 (ADR-0393): EVERY unit of the request, in the guest's order; [1] = unit_id.
   *  Filled by a trigger when an insert leaves it out (a one-unit request). */
  unit_ids: Generated<string[]>;
  guest_name: string;
  guest_email: string;
  guest_phone: string | null;
  date_from: string;
  date_to: string;
  guests: Generated<number>;
  message: string | null;
  status: Generated<"pending" | "offered" | "accepted" | "declined" | "expired" | "cancelled">;
  /** Single-use token behind the ACCEPT/DECLINE links in the owner's e-mail. */
  action_token: string;
  decided_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  /** 0051: when the owner first saw it in the Foglalások tab (NULL → nav badge). */
  seen_at: Timestamp | null;
  /** 0051: the verdict's word to the guest — quoted in their e-mail. */
  decision_note: string | null;
  /** 0051: who ended it — owner verdict, guest cancel link, overlap auto-decline, expiry. */
  decided_by: "owner" | "guest" | "auto" | "system" | null;
  /** 0052: total quoted from the price list IN FORCE AT REQUEST TIME (frozen). */
  quoted_total: number | null;
  /** 0138: the exact total when it has a fraction; NULL = `quoted_total` is exact. pg numeric → string. */
  quoted_total_exact: Generated<string | null>;
  quoted_currency: string | null;
  /** 0052: breakdown lines the mails/UI render verbatim (no recompute). */
  quoted_lines: JSONColumnType<
    {
      label: string;
      nights: number;
      per_night: number;
      guests: number;
      sum: number;
      /** 0110: a meal line (ADR-0378); absent = the stay itself. */
      kind?: "meal";
    }[]
  > | null;
  /** 0084 (Elek V-3): on-site tourist tax per person per night in force at request time;
   *  0 = the owner declared none; null = not given (or an older row). */
  quoted_tax_per_person_night: number | null;
  /** 0138: the exact tax when it has a fraction (1,50 €); NULL = the integer is exact. */
  quoted_tax_exact: Generated<string | null>;
  /** 0072: when the owner sent a price offer (status 'offered'); expiry derives from it. */
  offered_at: Timestamp | null;
  /** 0072: the GUEST's single-use key to accept the offer — never the owner's action_token. */
  offer_token: string | null;
  /** 0080 (ADR-0267): where the offer's price went — 'request' (this request only),
   *  'dates' (the asked nights, into the price list), 'base' (timeless base); null = not an
   *  offer, or an offer from before the choice existed. */
  offer_saved_as: "request" | "dates" | "base" | null;
  /** 0110 (ADR-0378): the meal plan the guest chose ('none'|'bb'|'hb'|'fb'), frozen with the
   *  request; null = no meal setting at request time (or not offered for this unit). */
  meal_plan: "none" | "bb" | "hb" | "fb" | null;
  /** 0110: how many of `guests` are children (under the owner's child-price age); null = not asked. */
  children: number | null;
}

/** Portal calendar links per UNIT; both directions close the double-booking loop (0024). */
export interface CalendarLinkTable {
  id: Generated<string>;
  unit_id: string;
  direction: "import" | "export";
  provider: string;
  url: string | null;
  feed_token: string | null;
  last_sync_at: Timestamp | null;
  last_error: string | null;
  last_day_count: number | null;
  created_at: Generated<Timestamp>;
  /** 0106 (K7): the last SUCCESSFUL sync — the failing card says when that was. */
  last_ok_at: Timestamp | null;
  /** 0106 (K7): start of the current unbroken failure streak; NULL = healthy. */
  failing_since: Timestamp | null;
  /** 0106 (K7): the owner was mailed about the lasting failure (once, until it heals). */
  failure_notified_at: Timestamp | null;
  /** 0106 (A5): the parser's warnings from the last successful sync. */
  last_warnings: JSONColumnType<string[]> | null;
  /** 0106 (A4): a link that had brought days returned an EMPTY calendar — this many were released. */
  emptied_from: number | null;
}

/** 0106 (K7): the per-link sync log — the code keeps the last 10 runs. */
export interface CalendarSyncRunTable {
  id: Generated<string>;
  link_id: string;
  at: Generated<Timestamp>;
  ok: boolean;
  day_count: number | null;
  error: string | null;
  ms: number | null;
}

/** 0106 (K1): a portal night that an ACCEPTED booking of ours already holds. */
export interface CalendarConflictTable {
  link_id: string;
  day: string;
  /** 'booking:<request_id>' — our claim on the night. */
  holder: string;
  first_seen_at: Generated<Timestamp>;
  notified_at: Timestamp | null;
}

/**
 * The Google rating as a NUMBER (0027). The review texts are deliberately absent:
 * Places content may not be stored, and fetching it per page view costs more than
 * the module sells for. An average and a count are facts, and resolve already
 * fetches them once per lead — so the badge is free and the text stays at Google.
 */
export interface SitePlaceRatingTable {
  site_id: string;
  place_id: string;
  rating: number | null;
  user_rating_count: number | null;
  /** A4 confidence of the resolve. Below threshold the badge is withheld: a
   *  false-positive match would show the neighbour's stars here (ADR-0043). */
  match_confidence: number | null;
  fetched_at: Generated<Timestamp>;
}

/** 0060: per-photo hero suitability, keyed by the query-less URL (photoKey()).
 *  Pixel size says nothing about SUBJECT — a 1200px outhouse shot passed every
 *  size/URL gate and became a hero. This caches what the vision pass saw. */
/** 0153 (ADR-0479): the town's picked photos for leads with no / few own photos (media/townPhotoSet.ts). */
export interface TownPhotoSetTable {
  country: string;
  city_key: string;
  city: string;
  lat: number | null;
  lon: number | null;
  version: number;
  threshold: string;
  tier: "town" | "land" | "region" | "none";
  style: "mediterranean" | "alpine" | "rural" | "urban";
  heroes: JSONColumnType<unknown[]>;
  gallery: JSONColumnType<unknown[]>;
  stats: JSONColumnType<Record<string, unknown>>;
  trigger: string;
  picked_at: Generated<Timestamp>;
}

/** 0152 (ADR-0472 depth hero): one depth map per photo URL (photoKey), the PNG under sites/_depth/. */
export interface PhotoDepthMapTable {
  url_key: string;
  /** PNG file name under sites/_depth/; null when none was made (skip_reason says why). */
  file: string | null;
  src_width: number | null;
  src_height: number | null;
  /** Depth spread 0–1; small = a flat picture with nothing to move. */
  spread: number | null;
  /** 'small' | 'flat' | 'fetch' | 'compute' | 'paid'; null = usable. */
  skip_reason: string | null;
  model: string;
  computed_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

export interface PhotoHeroScoreTable {
  url_key: string;
  subject: string;
  /** 0–100 hero suitability; the photo ordering reads this. */
  score: number;
  reason: string | null;
  /**
   * 0070 (§A.2): carries a FOREIGN ownership watermark. Orthogonal to `subject` — a
   * watermarked photo can still be a perfect exterior shot; it just cannot go LIVE.
   * Nullable only for rows written before the column existed; the reader filters on
   * `model = CACHE_MODEL`, so a pre-`v3-watermark` row is never loaded at all.
   */
  watermarked: boolean | null;
  model: string;
  scored_at: Generated<Timestamp>;
}

/** 0071: OSM settlement cache — the gathering unit of the weekly program recommender
 *  (owner ruling 2026-09-23: settlement-keyed, so overlapping tenant circles pay once). */
export interface SettlementTable {
  osm_id: string;
  name: string;
  lat: number;
  lon: number;
  /** NULL = OSM carries no `population` tag. Not zero: the threshold skips it, the
   *  tenant's own settlement is included regardless. */
  population: number | null;
  country: Generated<string>;
  refreshed_at: Generated<Timestamp>;
}

/** 0124: a circle the OSM settlement cache was fetched for. The weekly gathering trusts the
 *  cache only when one fresh fetch covers its whole circle (Siófok was missing, 2026-11-04). */
export interface SettlementCoverTable {
  id: Generated<string>;
  lat: number;
  lon: number;
  radius_km: number;
  fetched_at: Generated<Timestamp>;
}

/** 0071: one weekly gathering run for one settlement — cost and yield, measured. */
export interface EventGatherRunTable {
  id: Generated<string>;
  settlement_osm_id: string;
  started_at: Generated<Timestamp>;
  finished_at: Timestamp | null;
  /** running | done | failed */
  status: Generated<string>;
  queries: Generated<number>;
  pages: Generated<number>;
  in_tokens: Generated<number>;
  out_tokens: Generated<number>;
  cost_usd: Generated<string>;
  extracted: Generated<number>;
  kept: Generated<number>;
  drops: Generated<Record<string, number>>;
  error: string | null;
}

/** 0071: a gathered program that passed every gate. `settlement_osm_id` is where the
 *  EVENT is, not the settlement whose query found it. */
export interface LocalEventTable {
  id: Generated<string>;
  settlement_osm_id: string;
  name: string;
  start_date: string;
  end_date: string | null;
  place_name: string | null;
  source_url: string;
  via: "jsonld" | "llm";
  dedup_key: string;
  first_seen_at: Generated<Timestamp>;
  last_seen_at: Generated<Timestamp>;
}

/** 0061: the operator's hero pick for a lead. Overrides heroPick's score ordering and
 *  SURVIVES re-generation — a decision a human already made must not be re-asked
 *  every time the mock is rebuilt (owner ruling, 2026-09-09). */
export interface LeadHeroOverrideTable {
  lead_id: string;
  url: string;
  actor: string;
  created_at: Generated<Timestamp>;
}

/** 0089: who did what on which tab of the lead page (approved plan:
 *  assets/design-refs/console/lead-lastedit/). Written at REQUEST time; no back-filled rows. */
export interface LeadActivityTable {
  id: Generated<string>;
  lead_id: string;
  tab: LeadActivityTab;
  /** Machine key, e.g. "mock.generate" — the label lives in the console (src/console/leadActivity.ts). */
  action: string;
  actor_kind: "operator" | "owner" | "system";
  operator_id: string | null;
  /** Display-name snapshot at the time of the action (an operator's username). */
  actor_label: string | null;
  /** mock_artifact / prospect / order_intent id, when the action has a subject. */
  subject_id: string | null;
  at: Generated<Timestamp>;
}

/** 0117 — what the owner does in their own admin (ADR-0407, Próba riport). One log for every
 *  tenant; the trial report reads it through free_trial.tenant_id + the trial's window. */
export interface TenantActivityTable {
  id: Generated<string>;
  tenant_id: string;
  kind: TenantActivityKind;
  /** login: {via} · save: {area} · order_open: {from} · checkout: {step}. */
  detail: JSONColumnType<Record<string, unknown>>;
  occurred_at: Generated<Timestamp>;
}

export type TenantActivityKind = "login" | "admin_open" | "save" | "site_view" | "order_open" | "checkout";

export type LeadActivityTab =
  | "ls-data"
  | "ls-mocks"
  | "ls-outreach"
  | "ls-orders"
  | "ls-photos"
  | "ls-contacts"
  | "ls-admin";

/** 0083: the lead's Places answer, paid for ONCE and kept without expiry (owner ruling,
 *  2026-10-01). Shape and re-ask rule: src/generator/placesCache.ts. */
export interface LeadPlacesCacheTable {
  lead_id: string;
  result: JSONColumnType<Record<string, unknown>>;
  fetched_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0091: every paid Place Details answer, written the moment it arrives and kept without
 *  expiry (ADR-0293) — a dead scrape never pays for the same place twice. NULL raw = the
 *  place is gone (404). Reader/writer: src/scraper/knownPlaces.ts. */
export interface PlacesDetailCacheTable {
  place_id: string;
  raw: JSONColumnType<Record<string, unknown> | null, string | null, string | null>;
  fetched_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0091: the source phase's full result for a run — a later start on the same definition
 *  resumes from here without a Google call (src/scraper/persist.ts). */
export interface ScrapeCheckpointTable {
  scrape_run_id: string;
  raw: JSONColumnType<unknown[], string, string>;
  warnings: JSONColumnType<string[], string | undefined, string>;
  created_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0092: one row per AI translation call (UI-string pack / KB entry) — the translation
 *  meter outside a mock run. Historical since ADR-0412 (no API translation, writer removed).
 *  cost_usd NULL = unpriced model. */
export interface TranslationSpendTable {
  id: Generated<string>;
  at: ColumnType<Date, Date | string | undefined, Date | string>;
  host: string;
  process: string;
  trigger: string;
  step: string;
  lang: string;
  model: string;
  input_tokens: ColumnType<number, number | undefined, number>;
  output_tokens: ColumnType<number, number | undefined, number>;
  cost_usd: ColumnType<string | null, number | null | undefined, number | null>;
}

/** 0118: one row per metered Anthropic call outside (and inside) a mock run (ADR-0413).
 *  The hero-scoring daily cap sums these. Writer/reader: src/ai/spend.ts. */
export interface AiSpendTable {
  id: Generated<string>;
  at: ColumnType<Date, Date | string | undefined, Date | string>;
  host: string;
  process: string;
  step: string;
  model: string;
  input_tokens: ColumnType<number, number | undefined, number>;
  output_tokens: ColumnType<number, number | undefined, number>;
  cost_usd: ColumnType<string | null, number | null | undefined, number | null>;
}

/** 0119 (ADR-0415): a Search Console property the service account verified/added.
 *  Writer: src/visibility/searchConsoleTick.ts (custom) + scripts/search-console-setup.mts (platform). */
export interface SearchConsolePropertyTable {
  property: string;
  kind: "platform" | "custom";
  verify_token: string | null;
  txt_written_at: Timestamp | null;
  verified_at: Timestamp | null;
  added_at: Timestamp | null;
  last_error: string | null;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0119 (ADR-0415): one row per (live site, address) to keep submitted to Google. */
export interface SearchConsoleTargetTable {
  id: Generated<string>;
  site_id: string;
  kind: "platform" | "custom";
  host: string;
  property: string;
  sitemap_url: string;
  status: Generated<"pending" | "submitted" | "retired">;
  submitted_hash: string | null;
  submitted_at: Timestamp | null;
  attempts: Generated<number>;
  next_attempt_at: ColumnType<Date, Date | string | undefined, Date | string>;
  checked_at: Timestamp | null;
  last_error: string | null;
  alerted_at: Timestamp | null;
  created_at: ColumnType<Date, Date | string | undefined, Date | string>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0119 (ADR-0415): append-only log of every external call of the submission. */
export interface SearchConsoleEventTable {
  id: Generated<string>;
  at: ColumnType<Date, Date | string | undefined, Date | string>;
  target_id: string | null;
  property: string | null;
  action: string;
  ok: boolean;
  http_status: number | null;
  detail: string | null;
  live: boolean;
}

/** 0175: one guest booking request / enquiry on a live site and where the guest came from (the referrer
 *  host of that visitor's first page today; 'direct' when none). Writer: src/analytics/guestContact.ts. */
export interface SiteGuestContactTable {
  id: Generated<string>;
  site_id: string;
  kind: "booking" | "enquiry";
  source: string;
  booking_request_id: string | null;
  created_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0178 (ADR-0563): one SUCCESSFUL weekly Google rank measurement of a live paying site for
 *  „{name} {town}” — the organic rank of the own site (sponsored results are not a place), who stands
 *  ahead, the Search Console average position beside it, and what the fix rule did.
 *  Writer: scripts/rank-check-tick.mts; rules: src/visibility/rankCheck.ts. */
/** 0179: the shared browser-search queue's state, one row per engine (ADR-0565). Writer: src/scraper/searchQueueDb.ts. */
export interface SearchQueueStateTable {
  engine: string;
  /** src/scraper/searchQueue.ts QueueState (normalizeState reads it back defensively). */
  state: ColumnType<unknown, string | undefined, string>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0179: one closed clock hour of the browser-search queue (searches, results, blocks, rate). */
export interface SearchQueueHourTable {
  engine: string;
  hour_start: ColumnType<Date, Date | string, Date | string>;
  searches: number;
  ok: number;
  empty: number;
  blocks: number;
  errors: number;
  rate: number;
  paused_until: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
}

export interface SiteRankCheckTable {
  id: Generated<string>;
  site_id: string;
  query: string;
  engine: "google";
  /** 1-based organic rank of the own site in the first 10, null = not in them. */
  own_rank: number | null;
  first_big: ColumnType<{ portal: string; rank: number } | null, string | null, string | null>;
  /** The organic hosts in order (www. off), at most 10. */
  top: ColumnType<string[], string | undefined, string>;
  gsc_position: number | null;
  /** SECONDARY measurement: the name written together + town („dunavibehouse dömsöd”) — stored for information
   *  only; the promise and the fix rule read query / own_rank alone. Null = not measured (one-word name, or no page). */
  alt_query: string | null;
  alt_own_rank: number | null;
  /** The fix rule's actions after this measurement (rankCheck.ts FixAction). */
  actions: ColumnType<string[], string | undefined, string>;
  checked_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0175: Search Console search analytics per site · day · query. Writer: src/visibility/searchConsoleQueries.ts. */
export interface SearchConsoleQueryTable {
  site_id: string;
  property: string;
  day: ColumnType<string, string, string>;
  query: string;
  clicks: number;
  impressions: number;
  position: number;
  fetched_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0109: one row per AI call a TENANT made (ADR-0380 — the booking-setup helper). The
 *  per-site daily limit counts these BEFORE a call; the cost is USD (ADR-0085).
 *  Writer/reader: src/ai/bookingHelper.ts. The question text is NOT stored. */
export interface TenantAiCallTable {
  id: Generated<string>;
  site_id: string;
  feature: string;
  model: string;
  input_tokens: ColumnType<number, number | undefined, number>;
  output_tokens: ColumnType<number, number | undefined, number>;
  cost_usd: ColumnType<string | null, number | null | undefined, number | null>;
  ok: ColumnType<boolean, boolean | undefined, boolean>;
  created_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0093: the scout worksheet's tile grid (ADR-0336, `/scout`) — a region's box cut into
 *  ~10 × 11 km tiles; a saturated tile splits into four children in its place.
 *  Reader/writer: src/scout/store.ts. */
export interface ScoutTileTable {
  id: Generated<string>;
  region: string;
  parent_id: string | null;
  idx: number;
  grid_row: number;
  grid_col: number;
  label: string;
  south: number;
  west: number;
  north: number;
  east: number;
  state: ColumnType<
    "todo" | "work" | "sat" | "split" | "done" | "out",
    "todo" | "work" | "sat" | "split" | "done" | "out" | undefined,
    "todo" | "work" | "sat" | "split" | "done" | "out"
  >;
  /** {keyword: hit count | null} — JSON string on write. */
  kw: JSONColumnType<Record<string, number | null>, string | undefined, string>;
  closed_at: Timestamp | null;
  scrape_run_id: string | null;
  created_at: ColumnType<Date, Date | string | undefined, Date | string>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0093: one Maps place on the scout worksheet — every field saved on change (ADR-0331). */
export interface ScoutPlaceTable {
  id: Generated<string>;
  tile_id: string;
  region: string;
  name: string;
  lat: number;
  lon: number;
  ftid: string | null;
  link: string;
  status: ColumnType<
    "known" | "new" | "proc" | "lead" | "nolead",
    "known" | "new" | "proc" | "lead" | "nolead" | undefined,
    "known" | "new" | "proc" | "lead" | "nolead"
  >;
  known_lead_id: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  website: string | null;
  photo_count: number | null;
  rating: number | null;
  rating_count: number | null;
  found_links: string | null;
  verdict: "none" | "own" | "unsure" | null;
  /** 0095: the Maps panel's category as shown (optional, worksheet-only). */
  category: string | null;
  lead_id: string | null;
  created_at: ColumnType<Date, Date | string | undefined, Date | string>;
  updated_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** First-party guest reviews — ours to store, moderate and display (0027). */
export interface SiteReviewTable {
  id: Generated<string>;
  site_id: string;
  /** Which unit; null = the place as a whole. */
  unit_id: string | null;
  author_name: string;
  /** Only to tell the guest it went live; never rendered. */
  author_email: string | null;
  rating: number;
  body: string;
  /** 'YYYY-MM' of the stay, guest-supplied; never invented (§B.17). */
  stay_month: string | null;
  status: Generated<"pending" | "published" | "rejected">;
  /** Single-use token behind the PUBLISH/REJECT links in the owner's e-mail. */
  action_token: string;
  /** Prepared for the "igazolt vendég" mark; nullable so the open form works. */
  booking_request_id: string | null;
  verified: Generated<boolean>;
  decided_at: Timestamp | null;
  /** When the guest's thank-you mail went out; null = never. Sent at most once
   *  (claimed by a conditional UPDATE before sending — migration 0073). */
  thanked_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

/** The full database shape passed to Kysely<Database>. */

// --- SZÁMVITELI BIZONYLAT-TÖRZS (0031) — minden bizonylat, iránytól és országtól függetlenül.
// Közös audit-konvenció MINDEN itteni táblán: created_at/created_by/updated_at/updated_by.
// A *_by nullable (a rendszer által gyártott bizonylatnak nincs embere) és SET NULL — operátor
// törlése soha nem semmisíthet meg számviteli nyomvonalat.
// Pénz: `string`, mert a numeric-et a node-postgres stringként adja vissza (a float kerekítési
// hibát halmozna — könyvelésben elfogadhatatlan). Számolás előtt konvertálj tudatosan.

/** Közös audit-oszlopok — minden 0031-es tábla viseli. */
interface AuditColumns {
  created_at: Generated<Timestamp>;
  created_by: string | null;
  updated_at: Generated<Timestamp>;
  updated_by: string | null;
}

/** Jogi entitás = a könyvek gazdája (cégcsoport-tag). A bizonylat-sorszám ENTITÁSONKÉNT fut. */
export interface LegalEntityTable extends AuditColumns {
  id: Generated<string>;
  code: string;
  name: string;
  legal_form: string | null;
  tax_number: string | null;
  eu_vat_number: string | null;
  registration_no: string | null;
  country: Generated<string>;
  zip: string | null;
  city: string | null;
  address: string | null;
  /** Alapértelmezett áfakulcs a KIMENŐ bizonylatain ('AAM' ev-nél, '27' áfás kft-nél). */
  default_vat_key: string | null;
  /** Beszámoló-pénznem; devizás bizonylat MNB-árfolyamon számolható át (rátát NEM tárolunk). */
  accounting_currency: Generated<string>;
  active: Generated<boolean>;
}


export interface PartnerBankAccountTable extends AuditColumns {
  id: Generated<string>;
  partner_id: string;
  account_no: string;
  bank_name: string | null;
  currency: string | null;
  /** Partnerenként legfeljebb egy (részleges unique index). */
  is_default: Generated<boolean>;
  active: Generated<boolean>;
}


/** Ami entitásonként ELTÉR ugyanannál a partnernél (a közös törzs ára). */
export interface PartnerEntitySettingTable extends AuditColumns {
  id: Generated<string>;
  partner_id: string;
  legal_entity_id: string;
  /** Fizetési határidő NAPOKBAN — ebből számoljuk a bizonylat due_date-jét. */
  payment_terms_days: number | null;
  gl_account_id: string | null;
  cost_type_id: string | null;
  cost_center_id: string | null;
  note: string | null;
}

/** A könyvelési dimenziók azonos alakúak; mind nullable a bizonylaton. */
interface DimensionTable extends AuditColumns {
  id: Generated<string>;
  code: string;
  name: string;
  active: Generated<boolean>;
}
export interface GlAccountTable extends DimensionTable {}
export interface CostCenterTable extends DimensionTable {}
export interface ProfitCenterTable extends DimensionTable {}
export interface CostTypeTable extends DimensionTable {}
export interface DocumentCategoryTable extends DimensionTable {}

/** Bankszámla — az ENTITÁSÉ. A gateway-egyenleg (Barion) is ide tartozik egyeztetés szempontjából. */
export interface BankAccountTable extends AuditColumns {
  id: Generated<string>;
  legal_entity_id: string;
  label: string;
  account_no: string | null;
  bank_name: string | null;
  currency: Generated<string>;
  kind: Generated<"bank" | "gateway" | "cash">;
  active: Generated<boolean>;
}

/** A BIZONYLAT. Önálló számviteli entitás; a fizetés csak egy lehetséges kapcsolata. */
export interface AccountingDocumentTable extends AuditColumns {
  id: Generated<string>;
  legal_entity_id: string;
  /** Belső sorszám, entitásonként külön sorozat (nem globális). */
  internal_no: number;
  /** Csoporton belüli bizonylat — konszolidációnál kiszűrendő. */
  intra_group: Generated<boolean>;
  /** 'outgoing' = vevői/bevétel, 'incoming' = szállítói/költség. */
  direction: "outgoing" | "incoming";
  doc_type: Generated<"invoice" | "proforma" | "receipt" | "storno" | "correction" | "credit_note">;
  partner_id: string | null;
  /** A bizonylaton szereplő szám (a miénk kimenőnél, a partneré bejövőnél). */
  document_number: string | null;
  issue_date: Timestamp;
  fulfillment_date: Timestamp | null;
  due_date: Timestamp | null;
  period_start: Timestamp | null;
  period_end: Timestamp | null;
  net: Generated<string>;
  vat: Generated<string>;
  gross: Generated<string>;
  /** A bizonylat SAJÁT devizaneme (ISO 4217); árfolyamot nem tárolunk. */
  currency: Generated<string>;
  /** Nem országfüggő enum: 'AAM'/'TAM'/'27' és külföldi kulcsok egyaránt. */
  vat_treatment: string | null;
  approved: Generated<boolean>;
  approved_at: Timestamp | null;
  approved_by: string | null;
  paid: Generated<boolean>;
  paid_at: Timestamp | null;
  booked: Generated<boolean>;
  booked_at: Timestamp | null;
  booked_by: string | null;
  is_cash: Generated<boolean>;
  bank_account_id: string | null;
  bank_account_text: string | null;
  gl_account_id: string | null;
  cost_center_id: string | null;
  profit_center_id: string | null;
  cost_type_id: string | null;
  category_id: string | null;
  /** A bizonylat KÉPE: fájl-útvonal a bizonylat-tárban, nem blob. */
  document_file: string | null;
  document_mime: string | null;
  document_sha256: string | null;
  source: Generated<"system" | "imported" | "manual">;
  provider: string | null;
  provider_ref: string | null;
  /** Nullable + SET NULL: a bizonylat TÚLÉLI a fizetés törlését. */
  payment_id: string | null;
  /** Sztornó/helyesbítő lánc: melyik bizonylatot érvényteleníti vagy módosítja. */
  corrects_document_id: string | null;
  status: Generated<"draft" | "active" | "void">;
  /** ADR-0414: the system invoice this row mirrors (source='system'); unique when set. */
  invoice_id: Generated<string | null>;
  note: string | null;
}

export interface AccountingDocumentLineTable extends AuditColumns {
  id: Generated<string>;
  document_id: string;
  line_no: number;
  description: string;
  quantity: Generated<string>;
  unit: Generated<string>;
  unit_net: Generated<string>;
  /** Az áfakulcs KÓDJA ahogy a bizonylaton áll; nem enum (országonként más a készlet). */
  vat_key: string | null;
  vat_rate: string | null;
  net: Generated<string>;
  vat: Generated<string>;
  gross: Generated<string>;
  gl_account_id: string | null;
  cost_type_id: string | null;
  cost_center_id: string | null;
  note: string | null;
}

/** ADR-0063 (0036): a site's CURRENT paid translation state — the 3 paid target
 *  languages + the content hash the paid generation ran on. 'stale' = the tenant
 *  changed content since; the served translations still show the last PAID state. */
export interface SiteMultilangTable {
  site_id: string;
  languages: string[];
  status: Generated<"active" | "stale">;
  content_hash: string;
  generated_at: Generated<Timestamp>;
  /** When the stale notification went out (one mail per stale episode). */
  notified_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
}

/** ADR-0063 (0036): append-only multilang generation lifecycle — one row per
 *  purchase attempt; order_intent (kind='multilang') is the money truth. */
export interface MultilangGenerationTable {
  id: Generated<string>;
  site_id: string;
  tenant_id: string;
  order_intent_id: string | null;
  languages: string[];
  content_hash: string;
  status: Generated<"pending_payment" | "paid" | "generating" | "done" | "failed">;
  error: string | null;
  created_at: Generated<Timestamp>;
  finished_at: Timestamp | null;
  /** ADR-0118 (0062): életjel a FUTÓ generálástól — a lassú futás ≠ halott futás. */
  heartbeat_at: Timestamp | null;
  /** Elhasznált AUTOMATA próbálkozások (a kézi újraindítás nem fogyaszt belőle). */
  attempts: Generated<number>;
  /** Mikor ment ki az operátor-riasztás; egyben a „feladtuk" jelölő. */
  alert_at: Timestamp | null;
  /** ADR-0128 (0066): MELYIK csomagot vették. A nyelvek számából NEM vezethető le —
   *  a Bővített sávban 4 nyelvet is lehet venni. A nyugta ezt a nevet mondja. */
  tier: Generated<"alap" | "bovitett" | "teljes">;
}

/** ADR-0071 (0038): append-only domain beszerzés lifecycle — one row per purchase
 *  attempt; order_intent (kind='initial'|'domain_upgrade') is the money truth, this
 *  is the beszerzés (INWX + Cloudflare) truth. */
/** 0171 (ADR-0608): connecting the buyer's EXISTING domain — a support thread, not a purchase. */
export type DomainConnectionStatus =
  | "awaiting_access"
  | "access_given"
  | "question"
  | "transfer_requested"
  | "verifying"
  | "live"
  | "cancelled";
export interface DomainConnectionTable {
  id: Generated<string>;
  tenant_id: string;
  site_id: string;
  order_intent_id: string | null;
  domain: string;
  status: Generated<DomainConnectionStatus>;
  dns_provider: string | null;
  nameservers: string[] | null;
  mail_provider: string | null;
  had_site: boolean | null;
  domain_connect: string | null;
  /** AES-256-GCM sealed provider login (secretBox.ts); cleared when the setup is done. */
  cred_enc: string | null;
  cred_given_at: Timestamp | null;
  cred_cleared_at: Timestamp | null;
  code_enc: string | null;
  handed_at: Timestamp | null;
  tenant_event_at: Timestamp | null;
  verifying_since: Timestamp | null;
  dns_ok_at: Timestamp | null;
  live_at: Timestamp | null;
  alerted_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}
export interface DomainConnectionMessageTable {
  id: Generated<string>;
  connection_id: string;
  author: "tenant" | "colleague" | "system";
  via: Generated<"ui" | "email">;
  body: string;
  source_key: string | null;
  mailed_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

export interface DomainProvisioningTable {
  id: Generated<string>;
  site_id: string;
  tenant_id: string;
  order_intent_id: string | null;
  domain: string;
  status: Generated<
    | "pending"
    | "registering"
    | "registered"
    | "dns_pending"
    | "tls_pending"
    /** 0106: the name is bought (and paid), the DNS/TLS setup is being retried. */
    | "setup_retry"
    | "live"
    | "failed"
  >;
  registrar_ref: string | null;
  error: string | null;
  created_at: Generated<Timestamp>;
  finished_at: Timestamp | null;
  /** 0107 (ÚJ-K1): since when the setup waits for NS delegation / the certificate. */
  waiting_since: Timestamp | null;
  /** 0107: stuck-setup escalation sent — 0 none, 1 = 24 h operator alert, 2 = 72 h alert + tenant mail. */
  stuck_stage: Generated<number>;
  /** 0107: the tenant got the "setup takes longer" mail (setup_retry or the 72 h step) — once. */
  delay_notice_at: Timestamp | null;  /** 0112: when the NS delegation went active (dns_pending → tls_pending) — for .hu the registry's approval. */
  ns_active_at: Timestamp | null;
  /** 0113: the registrar's HUMAN mail about this name (support asked for something) — set by the mailbox watcher. */
  registrar_note: string | null;
  registrar_note_at: Timestamp | null;
  /** 0113: the tenant's "we bought your name" letter went out (once per row). */
  bought_notice_at: Timestamp | null;
  /** 0122: the .hu registry's confirmation-link mail for this name (first seen) — the prod mailbox watcher. */
  confirm_link_at: Timestamp | null;
  /** 0122: the registry's „adatok rögzítése” notice — the confirmation went through. */
  registry_recorded_at: Timestamp | null;
}

/** 0094 (ADR-0339): a reply to our outreach, collected read-only from the dev box's
 *  gammu inbox / Zoho INBOX and matched to a lead server-side. */
export interface OutreachReplyTable {
  id: Generated<string>;
  /** 'sms:<lowest gammu inbox ID>' | 'email:<Message-ID>' — the idempotency key. */
  source_key: string;
  /** 0129 (ADR-0430): + 'viber' | 'whatsapp' — a messenger reply joins the same flow. */
  channel: "sms" | "email" | "viber" | "whatsapp";
  lead_id: string;
  prospect_id: string | null;
  /** E.164 number or lower-cased e-mail address. */
  sender: string;
  sender_name: string | null;
  received_at: Timestamp;
  subject: string | null;
  /** The reply's own text: multipart SMS joined, quoted mail tail cut. */
  body: string;
  /** What it answered — our sent message, when the collector found it. */
  ours_at: Timestamp | null;
  ours_subject: string | null;
  ours_text: string | null;
  answered_at: Timestamp | null;
  /** Operator display name, or 'postafiók' when set from the Sent folder. */
  answered_by: string | null;
  /** 0200: „Törlés-kérés” done from this reply (src/replies/erasure.ts) — when and by whom; null = never. While set and no
   *  answer has left since, sendAnswer lets ONE answer (the written confirmation) through the lead's block. */
  erasure_at: Timestamp | null;
  erasure_by: string | null;
  /** Last manual undo — after it the Sent-folder automation never re-marks. */
  answer_undone_at: Timestamp | null;
  /** 0096: Poe's suggested answer (ADR-0340) — text, subject (mail), who, when, what it rests on. */
  suggestion_text: string | null;
  suggestion_subject: string | null;
  suggestion_by: string | null;
  suggestion_at: Timestamp | null;
  suggestion_basis: Generated<string[]>;
  /** 0139: the conversation's language — the lead's country default_lang at ingest; null = no country row. */
  lang: string | null;
  /** 0168: the mailbox of ours the reply arrived in (lower-cased address); null = SMS / messenger / older row. */
  mailbox: string | null;
  /** 0168: 'outreach' = an answer to our outreach; 'platform' = to a system mail we sent the tenant / trialist / buyer. */
  context: Generated<"outreach" | "platform">;
  /** 0170: when the house was alerted that Poe's suggestion is overdue (once per reply); null = not alerted. */
  suggestion_overdue_alerted_at: Timestamp | null;
  created_at: Generated<Timestamp>;
  updated_at: Generated<Timestamp>;
}

/** 0171: what the lead itself said about its place (its reply) — the plan re-renders to follow it. */
export interface LeadOwnerPlanTable {
  lead_id: string;
  unit_count: number | null;
  unit_kind: "apartment" | "room" | null;
  evidence: string | null;
  reply_id: string | null;
  changed_at: Generated<Timestamp>;
  rendered_at: Timestamp | null;
  render_error: string | null;
  render_tries: Generated<number>;
  /** 0186: the opening season the lead stated ('MM-DD'), and the sentence it came from. */
  open_from: string | null;
  open_until: string | null;
  season_evidence: string | null;
}

/** 0171: a photo the lead sent us (a reply attachment) — provenance „owner”; unit_no = which unit (1-based), null = general. */
export interface LeadOwnerPhotoTable {
  id: Generated<string>;
  lead_id: string;
  reply_id: string | null;
  unit_no: number | null;
  file: string;
  sha256: string;
  original_name: string | null;
  width: number | null;
  height: number | null;
  created_at: Generated<Timestamp>;
}

/** 0134 (ADR-0440): a question typed into the lead page's free-question field. */
export interface ProspectQuestionTable {
  id: Generated<string>;
  prospect_id: string;
  view_id: string | null;
  text: string;
  /** The ready answer it matched ('ar', 'koltseg', …, 'smalltalk'); null = unmatched. */
  category: string | null;
  /** Unmatched and sent to the owner's approval queue (outreach_reply 'page:<id>'). */
  recorded: Generated<boolean>;
  reply_id: string | null;
  own_view: Generated<boolean>;
  created_at: Generated<Timestamp>;
}

/** 0096: one operator send of an answer (ADR-0340) — a failed one is retried as a new row. */
/** Bábel's translation of one part of a reply conversation into one console language (0154). */
export interface OutreachReplyTranslationTable {
  id: Generated<string>;
  reply_id: string;
  /** body · ours · outreach · suggestion */
  part: "body" | "ours" | "outreach" | "suggestion";
  target_lang: string;
  /** sha256(source)[0..16] — valid only while the source text is unchanged. */
  source_hash: string;
  text: string;
  translated_by: string;
  created_at: Generated<Timestamp>;
}

export interface OutreachReplySendTable {
  id: Generated<string>;
  reply_id: string;
  channel: "sms" | "email" | "viber" | "whatsapp";
  to_addr: string;
  subject: string | null;
  body: string;
  /** 0167: 'translating' = the operator wrote in their own language, Bábel owes the lead-language text (body ''). */
  status: "translating" | "scheduled" | "queued" | "sent" | "failed";
  scheduled_for: Timestamp | null;
  sent_by: string;
  parts: number | null;
  sms_outbox_id: string | null;
  message_id: string | null;
  error: string | null;
  created_at: Generated<Timestamp>;
  sent_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
  /** 0162: Poe's suggestion as it stood when this answer was sent (NULL = none / before 0162) — his sample. */
  suggestion_text: string | null;
  suggestion_subject: string | null;
  suggestion_by: string | null;
  suggestion_basis: Generated<string[]>;
  /** 0167: the operator's own text in their console language when Bábel translated it (NULL = body is it). */
  source_text: string | null;
  source_lang: string | null;
}

/**
 * 0123 (ADR-0421): the partner sheet's own messages — a manual send from the „Üzenetváltások” tab
 * (out), or a mail/SMS from the partner's or a contact's address that was not an outreach reply (in).
 */
export interface PartnerMessageTable {
  id: Generated<string>;
  partner_id: string;
  direction: "in" | "out";
  channel: "email" | "sms";
  /** Recipient (out) or sender (in): lower-cased e-mail or E.164. */
  address: string;
  subject: string | null;
  body: string;
  status: "scheduled" | "queued" | "sent" | "failed" | "received";
  scheduled_for: Timestamp | null;
  sms_outbox_id: string | null;
  /** The mirror row in the tenant's own inbox — the thread skips it. */
  tenant_message_id: string | null;
  message_id: string | null;
  source_key: string | null;
  error: string | null;
  sent_by: string | null;
  created_at: Generated<Timestamp>;
  /** out: when it left; in: when it arrived. */
  sent_at: Timestamp | null;
  updated_at: Generated<Timestamp>;
}

/** 0094: when the collector last looked at each source (the freshness line). */
export interface OutreachReplyPollTable {
  channel: "sms" | "email" | "viber" | "whatsapp";
  checked_at: Timestamp;
}

// --- Experiment engine (migration 0143) — the cold letter's variants and its opens. ---

/** 0144 (2026-11-22): + "price_line" — the price in the letter (today's box / a plain sentence / none). */
export type ExperimentDimension = "subject" | "first_line" | "sender" | "body_style" | "image" | "price_line";

/** 0143: the cold letter's variant catalog; the control row of a dimension is today's letter (no text). */
export interface OutreachVariantTable {
  dimension: ExperimentDimension;
  key: string;
  label: string;
  /** Wording with {name} / {city} placeholders (subject, first_line); null = control / structural. */
  template: string | null;
  is_control: Generated<boolean>;
  enabled: Generated<boolean>;
  disabled_reason: string | null;
  disabled_at: Timestamp | null;
  created_at: Generated<Timestamp>;
}

/** 0143: which variant of each dimension a cold letter went out with (one letter per prospect). */
export interface OutreachSendVariantTable {
  prospect_id: string;
  dimension: ExperimentDimension;
  variant_key: string;
  /** The letter's send instant (the e-mail claim's `now`), written by the send path. */
  sent_at: Timestamp;
}

/**
 * 0172: every cold letter that left, kept for good (the prospect's e-mail stamp is lifted when a letter did not
 * arrive; this row stays). The one-letter-a-day guard, the one-resend rule and the DSN pairing read it
 * (outreach/coldMailLog.ts).
 */
export interface ColdMailLogTable {
  id: Generated<string>;
  lead_id: string;
  prospect_id: string;
  /** recipientKey() of the address the letter went to. */
  address_key: string;
  /** The outgoing Message-ID (<…@…>); NULL until the send returns, and on backfilled rows. */
  message_id: string | null;
  /** Sent after an earlier letter of the same lead (a resend). */
  resend: Generated<boolean>;
  /** Defaults to now(); a plain Date / string on insert (the send claim's `now`). */
  sent_at: ColumnType<Date, Date | string | undefined, Date | string>;
  /** The permanent DSN that answered this letter (one DSN counts once). */
  bounced_at: Timestamp | null;
  bounce_status: string | null;
  source: Generated<"send" | "backfill">;
  /** 0198: the warm-up box the letter left from (warmSender.ts); null = the lane's own box. */
  sender_box: string | null;
}

/** 0195: the arm of one letter of an A/B split (Production 2026-12-15, src/outreach/letterArm.ts). */
export interface LetterAbArmTable {
  id: Generated<string>;
  experiment: string;
  arm: "a" | "b" | "c" | "d";
  lead_id: string;
  prospect_id: string;
  cold_mail_log_id: string | null;
  sent_at: ColumnType<Date, Date | string | undefined, Date | string>;
}

/** 0173: the owner's „Hibás” mark on a lead of the approval page (src/outreach/fixMark.ts). */
export interface FixMarkTable {
  id: Generated<string>;
  lead_id: string;
  artifact_id: string | null;
  alt_artifact_id: string | null;
  seen_in: Generated<"plan1" | "plan2" | "both" | "letter">;
  /** FixMarkCategory[] (fixMark.ts) as JSON. */
  categories: unknown;
  free_text: Generated<string>;
  status: Generated<"waiting" | "rule" | "requeued" | "excluded" | "done">;
  rule_text: string | null;
  outcome: string | null;
  marked_by: string;
  fixer: string | null;
  prev_note: string | null;
  created_at: Generated<Timestamp>;
  taken_at: Timestamp | null;
  requeued_at: Timestamp | null;
  closed_at: Timestamp | null;
}

/** 0182 (ADR-0573): the quality colleague's blind verdict on a lead's two plans, bound to the plan files (mtime). */
export interface QaVerdictTable {
  id: Generated<string>;
  lead_id: string;
  artifact_id: string;
  alt_artifact_id: string | null;
  main_mtime: number;
  alt_mtime: number | null;
  /** 0184: SHA-256 of the two plan files at the verdict — a re-render with the same bytes keeps the verdict fresh. */
  main_sha: string | null;
  alt_sha: string | null;
  verdict: "go" | "fix";
  seen_in: Generated<"plan1" | "plan2" | "both" | "letter">;
  /** FixMarkCategory[] (fixMark.ts) as JSON — the same parts and reason codes as the owner's „Hibás” mark. */
  categories: Generated<unknown>;
  free_text: Generated<string>;
  judged_by: string;
  created_at: Generated<Timestamp>;
}

/** 0143: one fetch of the cold letter's hero image (mail open without a pixel); no raw UA / IP. */
export interface EmailOpenTable {
  id: Generated<string>;
  prospect_id: string;
  at: Generated<Timestamp>;
  kind: "open" | "proxy_prefetch" | "bot";
  client: string;
  own: Generated<boolean>;
}

/** 0156 („Országok / Árazás” 5. fázis): a scheduled price change of a region (raise: dated, noticed; cut: now). */
export interface PriceChangeTable {
  id: Generated<string>;
  region: string;
  kind: "raise" | "cut";
  effective_from: string;
  old: JSONColumnType<Record<string, unknown>>;
  new: JSONColumnType<Record<string, unknown>>;
  created_by: string;
  created_at: Generated<Date>;
  notice_sent_at: Date | null;
  applied_at: Date | null;
  cancelled_at: Date | null;
}

/** 0156: the notice letter of a raise, once per subscription. */
export interface PriceChangeNoticeTable {
  price_change_id: string;
  subscription_id: string;
  first_new_charge: string | null;
  sent_to: string | null;
  sent_at: Generated<Date>;
}

export interface Database {
  tenant_guarantee: TenantGuaranteeTable;
  lead_owner_plan: LeadOwnerPlanTable;
  lead_owner_photo: LeadOwnerPhotoTable;
  messenger_presence: MessengerPresenceTable;
  region: RegionTable;
  outreach_reply: OutreachReplyTable;
  prospect_question: ProspectQuestionTable;
  outreach_reply_poll: OutreachReplyPollTable;
  outreach_reply_send: OutreachReplySendTable;
  outreach_reply_translation: OutreachReplyTranslationTable;
  partner_message: PartnerMessageTable;
  scraper_definition: ScraperDefinitionTable;
  scrape_run: ScrapeRunTable;
  work_job: WorkJobTable;
  worker_state: WorkerStateTable;
  lead: LeadTable;
  lead_provenance: LeadProvenanceTable;
  mock_artifact: MockArtifactTable;
  curator_decision: CuratorDecisionTable;
  prospect: ProspectTable;
  prospect_optout_log: ProspectOptoutLogTable;
  prospect_variant: ProspectVariantTable;
  mock_view: MockViewTable;
  mock_event: MockEventTable;
  prospect_feedback: ProspectFeedbackTable;
  report_note: ReportNoteTable;
  report_target: ReportTargetTable;
  conversion_task: ConversionTaskTable;
  site_visit: SiteVisitTable;
  order_intent: OrderIntentTable;
  offer: OfferTable;
  tenant: TenantTable;
  module_entitlement: ModuleEntitlementTable;
  module_try: ModuleTryTable;
  free_trial: FreeTrialTable;
  free_trial_notice: FreeTrialNoticeTable;
  domain_connection: DomainConnectionTable;
  domain_connection_message: DomainConnectionMessageTable;
  free_trial_alert: FreeTrialAlertTable;
  trial_campaign: TrialCampaignTable;
  behavior_message: BehaviorMessageTable;
  nonopener_followup: NonopenerFollowupTable;
  outreach_dispatch: OutreachDispatchTable;
  fix_letter: FixLetterTable;
  nonopener_replan: NonopenerReplanTable;
  outreach_variant: OutreachVariantTable;
  outreach_send_variant: OutreachSendVariantTable;
  cold_mail_log: ColdMailLogTable;
  letter_ab_arm: LetterAbArmTable;
  fix_mark: FixMarkTable;
  qa_verdict: QaVerdictTable;
  email_open: EmailOpenTable;
  subscription: SubscriptionTable;
  dunning_event: DunningEventTable;
  sms_outbox: SmsOutboxTable;
  mms_outbox: MmsOutboxTable;
  aam_alert: AamAlertTable;
  payment_alert: PaymentAlertTable;
  app_setting: AppSettingTable;
  tenant_message: TenantMessageTable;
  tenant_legal: TenantLegalTable;
  market: MarketTable;
  market_log: MarketLogTable;
  country: CountryTable;
  price_change: PriceChangeTable;
  price_change_notice: PriceChangeNoticeTable;
  site: SiteTable;
  site_plan_switch: SitePlanSwitchTable;
  site_slug_alias: SiteSlugAliasTable;
  payment: PaymentTable;
  saved_card_history: SavedCardHistoryTable;
  invoice: InvoiceTable;
  partner: PartnerTable;
  partner_contact: PartnerContactTable;
  mock_request: MockRequestTable;
  tenant_user: TenantUserTable;
  operator_user: OperatorUserTable;
  login_token: LoginTokenTable;
  pricing_config: PricingConfigTable;
  module_price: ModulePriceTable;
  module_price_region: ModulePriceRegionTable;
  fx_rate: FxRateTable;
  package_module: PackageModuleTable;
  domain_tld: DomainTldTable;
  schema_migrations: SchemaMigrationsTable;
  language_pack: LanguagePackTable;
  kb_translation: KbTranslationTable;
  lead_link: LeadLinkTable;
  site_module_config: SiteModuleConfigTable;
  site_setup_progress: SiteSetupProgressTable;
  site_module_config_history: SiteModuleConfigHistoryTable;
  site_unit: SiteUnitTable;
  unit_price: UnitPriceTable;
  availability_day: AvailabilityDayTable;
  booking_request: BookingRequestTable;
  calendar_link: CalendarLinkTable;
  calendar_sync_run: CalendarSyncRunTable;
  calendar_conflict: CalendarConflictTable;
  site_place_rating: SitePlaceRatingTable;
  photo_hero_score: PhotoHeroScoreTable;
  photo_depth_map: PhotoDepthMapTable;
  town_photo_set: TownPhotoSetTable;
  settlement: SettlementTable;
  settlement_cover: SettlementCoverTable;
  event_gather_run: EventGatherRunTable;
  local_event: LocalEventTable;
  lead_hero_override: LeadHeroOverrideTable;
  lead_activity: LeadActivityTable;
  tenant_activity: TenantActivityTable;
  lead_places_cache: LeadPlacesCacheTable;
  places_detail_cache: PlacesDetailCacheTable;
  scrape_checkpoint: ScrapeCheckpointTable;
  translation_spend: TranslationSpendTable;
  ai_spend: AiSpendTable;
  search_console_property: SearchConsolePropertyTable;
  search_console_target: SearchConsoleTargetTable;
  search_console_event: SearchConsoleEventTable;
  search_console_query: SearchConsoleQueryTable;
  site_rank_check: SiteRankCheckTable;
  search_queue_state: SearchQueueStateTable;
  search_queue_hour: SearchQueueHourTable;
  site_guest_contact: SiteGuestContactTable;
  tenant_ai_call: TenantAiCallTable;
  scout_tile: ScoutTileTable;
  scout_place: ScoutPlaceTable;
  site_review: SiteReviewTable;
  legal_entity: LegalEntityTable;
  partner_bank_account: PartnerBankAccountTable;
  partner_entity_setting: PartnerEntitySettingTable;
  gl_account: GlAccountTable;
  cost_center: CostCenterTable;
  profit_center: ProfitCenterTable;
  cost_type: CostTypeTable;
  document_category: DocumentCategoryTable;
  bank_account: BankAccountTable;
  accounting_document: AccountingDocumentTable;
  accounting_document_line: AccountingDocumentLineTable;
  site_multilang: SiteMultilangTable;
  multilang_generation: MultilangGenerationTable;
  domain_provisioning: DomainProvisioningTable;
  house_alert_sms: HouseAlertSmsTable;
  house_alert_once: HouseAlertOnceTable;
}
