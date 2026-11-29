-- ADR-0515 (Modulok és díjak „B” + 7 napos modul-kipróbálás, tulaj 2026-11-29): a paying tenant
-- may switch ONE not-owned module on for 7 days, once per module, free of charge.
--
-- module_entitlement.try_until — set while the row is on BY A TRY (not bought): the module renders,
--   isBilledModule() keeps it off every invoice, and the hourly tick switches it off at this
--   instant unless the tenant kept it (a paid upsell clears the column).
-- module_try — one row per (tenant, module) EVER: the "once per module" rule is the unique key,
--   and the row carries the reminder stamp (the letter one day before the end) and the outcome.
-- Additive only: one nullable column and one new table.

ALTER TABLE module_entitlement ADD COLUMN IF NOT EXISTS try_until timestamptz;

CREATE TABLE IF NOT EXISTS module_try (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module      text NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  try_until   timestamptz NOT NULL,
  reminded_at timestamptz,
  ended_at    timestamptz,
  outcome     text CHECK (outcome IN ('kept', 'stopped', 'expired')),
  UNIQUE (tenant_id, module)
);

CREATE INDEX IF NOT EXISTS module_try_open_idx ON module_try (try_until) WHERE ended_at IS NULL;
