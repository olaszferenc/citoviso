-- 0182 A MINŐSÉGÜGYES KOLLÉGA ÍTÉLETE — VAK BENCHMARK (tulaj 2026-12-05: „Egy minőségügyi szakértő kolléga emberi szemmel
-- nézze meg a jóváhagyandó megkereséseket, és hasonlítsuk össze azzal, hogy én mit csinálok vele. … Csak azok jöhetnek
-- hozzám, amelyeket így már megmértünk.” → „Igen, egyetértek, mehet!”; ADR-XXXX).
--
-- qa_verdict — a minőségügyes kolléga egy ítélete egy jóváhagyásra váró lead KÉT tervére (amit a tulaj is látni fog).
-- Az ítélet a két terv-FÁJLHOZ kötődik (mtime, mint a tulaj jóváhagyása és a render-kapu gyorsítótára): ha bármelyik
-- terv újrarenderelődik vagy a második terv kicserélődik, az ítélet elévül, és a lead visszakerül a QA sorába.
-- A tulaj lapján az ítélet NEM látszik (vak mérés); a QA nem látja a tulaj döntését (a sorában csak döntetlen lead van).
-- A Hibás ítélet NEM tartja a sort és nem megy a javítóhoz: a tulaj ugyanúgy megkapja, az eltérést a riport méri.
--
-- verdict: go  = Mehet
--          fix = Hibás (categories: ugyanaz a FixMarkCategory[] alak és okkód-lista, mint a tulaj fix_mark-jában)
--
-- ⛔ ADDITÍV: új tábla, meglévőhöz nem nyúl.
CREATE TABLE IF NOT EXISTS qa_verdict (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES lead(id) ON DELETE CASCADE,
  -- a lead 1. terve (a kiküldési sor artifact_id-je) és a második terv, ahogy a tulaj lapja mutatná
  artifact_id uuid NOT NULL REFERENCES mock_artifact(id) ON DELETE CASCADE,
  alt_artifact_id uuid REFERENCES mock_artifact(id) ON DELETE SET NULL,
  -- a két terv-fájl mtime-ja (másodperc) az ítélet pillanatában — ehhez kötődik az ítélet frissessége
  main_mtime bigint NOT NULL,
  alt_mtime bigint,
  verdict text NOT NULL,
  seen_in text NOT NULL DEFAULT 'plan1',
  -- [{ "k": "hero", "tags": ["…"], "reasons": ["hero.region"], "note": "…", "items": [] }] — fixMark.ts FIX_PARTS
  categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  free_text text NOT NULL DEFAULT '',
  judged_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT qa_verdict_verdict_check CHECK (verdict IN ('go', 'fix')),
  CONSTRAINT qa_verdict_seen_check CHECK (seen_in IN ('plan1', 'plan2', 'both', 'letter')),
  CONSTRAINT qa_verdict_fix_has_category CHECK (verdict = 'go' OR jsonb_array_length(categories) > 0)
);
CREATE INDEX IF NOT EXISTS qa_verdict_lead_idx ON qa_verdict (lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS qa_verdict_artifact_idx ON qa_verdict (artifact_id, created_at DESC);
CREATE INDEX IF NOT EXISTS qa_verdict_day_idx ON qa_verdict (created_at);
