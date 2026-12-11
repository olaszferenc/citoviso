-- 12-11 (owner, via the production coordinator: „mérjünk: mostantól fele - fele menjen országos egyedi név és citoviso.
-- Hátha van eltérés”): the „sender” dimension comes back as a FIXED 50/50 measurement (no Thompson split) with two
-- NEW arms, so the pre-12-06 rows (control = the old lane name, szemelyes …) never mix into the comparison:
--   orszag_nev — the From name is the lead's country's person (the 12-06 rule, today's letter) → the control;
--   citoviso   — the From name is „Citoviso”.
-- Address, signature and body are the same on both arms. The old rows step aside (history stays in the DB).
UPDATE outreach_variant
   SET is_control = false,
       enabled = false,
       disabled_reason = coalesce(disabled_reason, 'nyugdíjazva 12-06 (mindig az ország személyneve); 12-11-től az orszag_nev / citoviso mérés')
 WHERE dimension = 'sender' AND key NOT IN ('orszag_nev', 'citoviso');

INSERT INTO outreach_variant (dimension, key, label, template, is_control, enabled) VALUES
  ('sender', 'orszag_nev', 'Az ország személyneve', NULL, true, true),
  ('sender', 'citoviso',   'Citoviso',              NULL, false, true)
ON CONFLICT (dimension, key) DO NOTHING;
