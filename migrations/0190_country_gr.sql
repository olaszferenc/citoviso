-- 0190 ÚJ ORSZÁG: GÖRÖGORSZÁG (tulaj 2026-12-13: az új EUR-ország Görögország, teljes automatán 1000 megkeresés —
-- mérés ~/rc-briefs/orszag-meres-eur/eredmeny.md; brief gr-inditas/A-gorog-alap). A HR minta (0142, ADR-0461).
--
-- ① The GR country row with its real master data (ADR-0437: a new country = a new row, no code):
--    · EUR (euro area since 2001), Greek (el), Europe/Athens, area bbox = the whole country incl. Gavdos (S),
--      Othonoi (W), Evros (N) and Kastellorizo (E).
--    · Phone: +30, NO trunk prefix, every number 10 digits (landlines 2x, mobiles 69x) → generic plan, NSN 10–10,
--      mobile prefix 69 (src/text/phoneCountry.ts).
--    · Search keywords MEASURED on Google Maps (the chain's maps_crawl, Chania 2026-12-13, new lodgings per word in
--      this order): ενοικιαζόμενα δωμάτια 99 · βίλα 116 · ξενώνας 103 · διαμερίσματα 92 · studios 86 · καταλύματα 81 ·
--      apartments 69 · rooms to let 53 · villa 50 · guest house 18 · hotel 21 — 791 lodgings together. ξενοδοχείο
--      added 3 after „hotel” and is left out. Greek first (the Maps UI is Greek: browser locale el-GR, hl=el).
--    · Area bbox = the 13 regions' OSM boundaries (ISO3166-2 GR-A…M, measured 2026-12-13).
--    · Local portals: the national listing / directory portals (the cross-border aggregators stay in code as the
--      GLOBAL list, src/scraper/qualify.ts) + the classifieds (xe.gr, spitogatos.gr — 0174 rule: a classifieds
--      address is never a lodging's contact). The ranked list from scripts/country-portal-rank.mts --search is a
--      later additive migration (the script needs this row).
--    · Own-site TLDs .gr + .com. Invoice language 'en': Számlázz.hu has no Greek szamlaNyelve (the PT rule, 0150).
--    · Public holidays 2026 + 2027 from the automatic source (Nager.Date, src/holidaySource.ts — the yearly top-up
--      keeps adding the next year, so the movable Orthodox Easter is never computed by us): 01-01, 01-06, Clean
--      Monday, 03-25, Good Friday, Easter Sunday + Monday, 05-01, Pentecost + Whit Monday, 08-15, 10-28, 12-25,
--      12-26. Orthodox Easter 2026-04-12, 2027-05-02. (When 05-01 falls in Holy Week the government moves Labour
--      Day by decree — not in the source; the console row takes such a day as it comes.)
--    · Channel e-mail ONLY (owner 2026-11-19: no foreign SMS/MMS provider), send window 8–17 local time, the HR
--      row's dispatch rules (40 a day, every weekday, non-opener follow-up on, escalation on).
--    · Tourist tax 'none': the Greek climate resilience fee (τέλος ανθεκτικότητας στην κλιματική κρίση) is per
--      night but its amount depends on the season and the category of the unit — no single national rule a site
--      could state (the 0150 reasoning).
--    · Sender: Μαρία Παπαδοπούλου from the el bank (src/outreach/senderNameBank.ts); her mailbox
--      maria.papadopoulou@<cold domain> is created by the machine (country.sender_mailbox, ADR-0529), never here.
-- ② The 'gr' pricing region (EUR, minor units) EMPTY and UNCONFIRMED — what the console's „+ Új ár-régió” creates.
--    ⛔ No price here: the prices are the LAST step of the Greek start (a separate, later migration).
--
-- ⛔ The market stays SHUT: no `market` row (not approved), no price sheet → the readiness reports the gaps.
-- ⛔ ADDITIVE ONLY: inserts with ON CONFLICT DO NOTHING — a row the owner already edited is kept.
INSERT INTO pricing_config (
  region, currency, base_monthly, annual_free_months, custom_domain_monthly, pricing_confirmed,
  domain_min_package_monthly, domain_buyout_price, minor_units, updated_at
) VALUES ('gr', 'EUR', 0, 0, 0, false, 0, 0, true, now())
ON CONFLICT (region) DO NOTHING;

INSERT INTO country (
  iso2, name, aliases,
  default_lang, time_zone, currency, pricing_region, area_bbox,
  search_keywords, portal_domains, own_site_tlds,
  search_lang, search_region, browser_locale, accept_language,
  dial_code, trunk_prefix, mobile_prefixes, phone_plan, phone_nsn_min, phone_nsn_max,
  outreach_channels, send_window_from, send_window_to, daily_quota,
  invoice_lang, legal_pack, payment_provider, tourist_tax_model, public_holidays,
  holiday_source, holiday_fetched_at,
  send_weekdays, nonopener_on, nonopener_daily_cap, escalation_followup,
  sender_name
) VALUES (
  'GR', 'Görögország',
  '["ΕΛΛΑΔΑ", "ΕΛΛΑΣ", "ΕΛΛΗΝΙΚΗ ΔΗΜΟΚΡΑΤΙΑ", "GREECE", "HELLAS", "ELLADA", "HELLENIC REPUBLIC", "GÖRÖGORSZÁG", "GOROGORSZAG", "GRIECHENLAND"]'::jsonb,
  'el', 'Europe/Athens', 'EUR', 'gr', '[34.70, 19.10, 41.76, 29.70]'::jsonb,
  '{"accommodation": ["ενοικιαζόμενα δωμάτια", "βίλα", "ξενώνας", "διαμερίσματα", "studios", "καταλύματα", "apartments", "rooms to let", "villa", "guest house", "hotel"]}'::jsonb,
  '["greeka.com", "travelling.gr", "xo.gr", "vrisko.gr", "visitgreece.gr", "greekhotels.gr", "crete.gr", "xe.gr", "spitogatos.gr"]'::jsonb,
  '["gr", "com"]'::jsonb,
  'el', 'GR', 'el-GR', 'el,en;q=0.6',
  '30', '', '["69"]'::jsonb, 'generic', 10, 10,
  '["email"]'::jsonb, 8, 17, 40,
  'en', 'el', 'barion', 'none',
  '[
    "2026-01-01", "2026-01-06", "2026-02-23", "2026-03-25", "2026-04-10", "2026-04-12", "2026-04-13",
    "2026-05-01", "2026-05-31", "2026-06-01", "2026-08-15", "2026-10-28", "2026-12-25", "2026-12-26",
    "2027-01-01", "2027-01-06", "2027-03-15", "2027-03-25", "2027-04-30", "2027-05-01", "2027-05-02",
    "2027-05-03", "2027-06-20", "2027-06-21", "2027-08-15", "2027-10-28", "2027-12-25", "2027-12-26"
  ]'::jsonb,
  'Nager.Date (date.nager.at)', now(),
  127, true, 40, true,
  'Μαρία Παπαδοπούλου'
)
ON CONFLICT (iso2) DO NOTHING;
