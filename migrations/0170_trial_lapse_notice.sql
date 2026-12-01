-- 0170 INGYENES PRÓBA — értesítő a lejáratkor (tulaj kérése 2026-11-30: „a gép magától zárja le,
-- és értesítse a próbázót”). Új lépcső a free_trial_notice naplóban:
--   x0 = a próba lejárt, a honlap szünetel — egy levél ('email'), a lezárás után a következő
--        hétköznapi 9–16-os ablakban. A naplósor a küldés ELŐTT foglal (kétszer nem megy ki).
-- A szöveg a tulaj jóváhagyásáig nem megy ki (TRIAL_LAPSE_NOTICE_LIVE, alapból ki).
ALTER TABLE free_trial_notice DROP CONSTRAINT IF EXISTS free_trial_notice_step_check;
ALTER TABLE free_trial_notice
  ADD CONSTRAINT free_trial_notice_step_check
  CHECK (step IN ('t3', 't1', 'p7', 'x0', 'l0', 'l2', 'l4', 'l6', 'l8', 'e4', 'm5', 'h7', 's10'));
