-- ÚJ TERV A LEAD SAJÁT ADATÁVAL (brief 2026-12-01, tulaj a Villamandala-válaszban: „Szívesen küldünk Önnek
-- új tervet, amelyben már mind az 5 apartman szerepel … ha apartmanonként elküldi a saját képeit, azokkal
-- készítjük el”). A lead válaszából gépi szabály olvassa ki az egységszámot (src/replies/ownerUnits.ts), a
-- válasz képcsatolmányai a lead SAJÁT képei (provenance: owner); a lead elküldött terve ezekkel újrarenderelődik
-- (src/generator/ownerPlan.ts, a kiküldő időzítő óráján), és az új terv linkje Poe jegyébe és a konzolra kerül.
--
-- lead_owner_plan — leadenként egy sor: amit a lead maga mondott a szállásáról, és hogy a terv követi-e már.
--   changed_at > rendered_at (vagy rendered_at NULL) = újrarenderelésre vár.
CREATE TABLE IF NOT EXISTS lead_owner_plan (
  lead_id uuid PRIMARY KEY REFERENCES lead(id) ON DELETE CASCADE,
  unit_count int CHECK (unit_count IS NULL OR unit_count BETWEEN 2 AND 20),
  unit_kind text CHECK (unit_kind IS NULL OR unit_kind IN ('apartment', 'room')),
  -- a válasz szavai, amiből a szám jött (a terv Forrás-nyoma)
  evidence text,
  reply_id uuid REFERENCES outreach_reply(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  rendered_at timestamptz,
  -- az utolsó újrarenderelés eredménye (hiba szövege, vagy NULL ha rendben)
  render_error text,
  render_tries int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS lead_owner_plan_due_idx ON lead_owner_plan (changed_at) WHERE rendered_at IS NULL;

-- lead_owner_photo — a lead által küldött kép (válasz-csatolmány). unit_no: melyik egységé (1-től), NULL = általános.
CREATE TABLE IF NOT EXISTS lead_owner_photo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES lead(id) ON DELETE CASCADE,
  reply_id uuid REFERENCES outreach_reply(id) ON DELETE SET NULL,
  unit_no int CHECK (unit_no IS NULL OR unit_no BETWEEN 1 AND 20),
  file text NOT NULL,
  sha256 text NOT NULL,
  original_name text,
  width int,
  height int,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lead_id, sha256)
);
CREATE INDEX IF NOT EXISTS lead_owner_photo_lead_idx ON lead_owner_photo (lead_id, created_at);
