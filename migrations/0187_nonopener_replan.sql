-- 12-08 (owner, via the production coordinator — ADR-0596 follow-up): the non-opener letter links only a plan the
-- OWNER approved, never a retired template. A non-opener whose live plan is not such gets two NEW plans by today's
-- generator onto the owner's page (nonOpenerReplan.ts); the letter goes only after his „Mehet”. This table is the log
-- that makes it once per lead: the rule selects into it, the plans are made onto it, the owner decides on it.
CREATE TABLE IF NOT EXISTS nonopener_replan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL UNIQUE REFERENCES lead(id) ON DELETE CASCADE,
  -- the live prospect at selection (its plans are the „old” side of the comparison; its link the lead holds)
  old_prospect_id uuid NOT NULL REFERENCES prospect(id) ON DELETE CASCADE,
  -- why the plan gate held the old plan (retired template / no owner approval)
  reason text NOT NULL,
  -- selected → (plans made) ready → approved (Mehet: new prospect = live link) | rejected (Nem: no non-opener letter);
  -- held = the machine could not make the plans (retried daily)
  status text NOT NULL DEFAULT 'selected' CHECK (status IN ('selected', 'ready', 'held', 'approved', 'rejected')),
  -- the new prospect (own token, own link) made at „Mehet”, carrying the two new plans
  prospect_id uuid NULL REFERENCES prospect(id) ON DELETE SET NULL,
  main_id uuid NULL REFERENCES mock_artifact(id) ON DELETE SET NULL,
  alt_id uuid NULL REFERENCES mock_artifact(id) ON DELETE SET NULL,
  note text NULL,
  tries int NOT NULL DEFAULT 0,
  decided_by text NULL,
  decided_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nonopener_replan_status_idx ON nonopener_replan (status);
