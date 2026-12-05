-- 0182 HÉTVÉGI KIKÜLDÉS PRÓBÁJA (tulaj 2026-12-05, ADR-XXXX).
--
-- A hideg első levél a HU és a HR soron hétvégén is mehet: a sor hétnap-maszkja (send_weekdays,
-- 0155) a hétköznapok mellé a szombatot (32) és a vasárnapot (64) kapja. Ugyanaz az óra
-- (send_window_from/to) és ugyanaz a napi keret (daily_quota: HU 100, HR 50), mint hétköznap; az
-- ünnepnap-kapcsoló (skip_holidays) és a sor ünnepnap-listája változatlan.
--
-- A nem nyitóknak szóló levél és a próba-üzenetek ablaka hétköznap marad (leadClock.mockWindowBlocksIn
-- a sor maszkjából csak a hétfő–péntek biteket olvassa); a viselkedés-üzenet eleve hétköznapi.
--
-- Csak a hétfő–pénteki (31) sort bővíti: ha a konzolon közben más napokat állítottak be, azt nem írja
-- felül. Idempotens. Visszakapcsolás: a konzol Országok › Kiküldés fülén a két nap kivétele.

UPDATE country SET send_weekdays = 127 WHERE iso2 IN ('HU', 'HR') AND send_weekdays = 31;
