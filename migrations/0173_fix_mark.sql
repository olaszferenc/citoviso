-- „HIBÁS” JELÖLÉS A JÓVÁHAGYÓ LAPON (tulaj 2026-12-02: „Rengeteg hibázási tételt látok a jóváhagyandó kiküldéseknél …
-- kattintgatással megjelölni a hiba kategóriákat, okokat? … a dedikált javító session: átnézni és szabályba rögzíteni”;
-- jóváhagyott terv: assets/design-refs/console/hibas-jeloles, A változat).
--
-- fix_mark — a tulaj egy jelölése egy jóváhagyásra váró leadre. A lead a jelöléssel lekerül a lapról (a kiküldési sora
-- FIX_MARK_HOLD_NOTE-tal tartva, src/outreach/fixMark.ts), a dedikált javító session a jelölésből ÁLTALÁNOS szabályt ír
-- (§2c), utána az érintett leadek újraterveződnek, a jelölt lead „Javítva” címkével és a szabály szövegével visszakerül.
-- Ha a javító szerint nem szabály-hiba, hanem kizárás, a lead a megfelelő helyre kerül (outcome).
--
-- status: waiting   = vár (a javító még nem vette fel)
--         rule      = szabály készül (a javító felvette)
--         requeued  = újragenerálva (a lead tervei visszavéve, a lánc újratervezi; a lapon „újra a lapon”, amint visszaért)
--         excluded  = kizárva (nem szabály-hiba; outcome mondja, hová került)
--         done      = lezárva (a tulaj a javított leaden újra döntött)
CREATE TABLE IF NOT EXISTS fix_mark (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES lead(id) ON DELETE CASCADE,
  -- a tulaj által nézett terv (1. terv) és a második terv
  artifact_id uuid REFERENCES mock_artifact(id) ON DELETE SET NULL,
  alt_artifact_id uuid REFERENCES mock_artifact(id) ON DELETE SET NULL,
  -- hol látta: 'plan1' | 'plan2' | 'both' | 'letter'
  seen_in text NOT NULL DEFAULT 'plan1',
  -- [{ "k": "hero", "tags": ["felirat / tábla"], "note": "…", "items": ["<kép-URL>" | "email"] }] — fixMark.ts FIX_CATEGORIES
  categories jsonb NOT NULL,
  free_text text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'waiting',
  -- a javító által írt általános szabály (egy-két mondat, a lapon a „Javítva” sáv mutatja)
  rule_text text,
  -- kizárásnál: hová került és miért
  outcome text,
  marked_by text NOT NULL,
  fixer text,
  -- a lead kiküldési sorának jegyzete a jelölés előtt (visszavonáskor ez áll vissza)
  prev_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  taken_at timestamptz,
  requeued_at timestamptz,
  closed_at timestamptz,
  CONSTRAINT fix_mark_status_check CHECK (status IN ('waiting', 'rule', 'requeued', 'excluded', 'done')),
  CONSTRAINT fix_mark_seen_check CHECK (seen_in IN ('plan1', 'plan2', 'both', 'letter'))
);
CREATE INDEX IF NOT EXISTS fix_mark_lead_idx ON fix_mark (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS fix_mark_open_idx ON fix_mark (status, created_at) WHERE status IN ('waiting', 'rule', 'requeued');
