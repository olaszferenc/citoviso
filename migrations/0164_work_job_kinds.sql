-- ADR-0513 (tulaj 2026-11-28: minden hosszú munka a dolgozóba): the work queue (0159, ADR-0497)
-- carries every long job kind of the console, not only the felderítés / scrape.
--   generate — a lead's mock generation (unit = one template; the artifact id is derived from
--              the job + template, so a resumed unit overwrites its own file and never makes a
--              second mock);
--   recopy   — the text-only rewrite of one mock (file and DB switch together: temp file, DB
--              commit carrying the html hash, rename; a resume finishes a pending rename).
-- `progress` is the job's live state for the console (stage, done/total, artifact ids, outcome).
-- Additive only: a wider CHECK and one nullable column.

ALTER TABLE work_job DROP CONSTRAINT IF EXISTS work_job_kind_check;
ALTER TABLE work_job ADD CONSTRAINT work_job_kind_check CHECK (kind IN ('scrape', 'scout', 'generate', 'recopy'));
ALTER TABLE work_job ADD COLUMN IF NOT EXISTS progress jsonb;

-- The console reads „the latest job of this lead / of this mock” on every lead page.
CREATE INDEX IF NOT EXISTS work_job_subject_idx ON work_job ((payload->>'lead'), created_at DESC) WHERE kind IN ('generate', 'recopy');
CREATE INDEX IF NOT EXISTS work_job_artifact_idx ON work_job ((payload->>'artifact'), created_at DESC) WHERE kind = 'recopy';
