-- 0174 APRÓHIRDETÉSI PORTÁLOK = PORTÁL (koordinátor 2026-12-02, a minőségi kolléga 18:17-es mintája: „Vila Agneza” ←
-- block@njuskalo.hr — a Njuškalo apróhirdetési portál rendszercíme, egy botvédelmi oldalról került a leadre).
-- Az apróhirdetési oldalak (HR: Njuškalo, Index oglasi, Oglasnik; HU: Jófogás, ingatlan.com, Maxapró) címe soha nem
-- egy szállás kontaktja, és az oldaluk sem a szállás saját honlapja: a portál-listába kerülnek, amit a kontakt-kapu
-- (foreignMailboxReason → isPortalMailDomain) és a honlap-besorolás (isPortalHost) is olvas.
--
-- ⛔ ADDITÍV: csak hozzáfűz, ha még nincs benne; a meglévő sorrend és a többi ország érintetlen.

UPDATE country
   SET portal_domains = portal_domains || (
         SELECT COALESCE(jsonb_agg(d), '[]'::jsonb)
           FROM jsonb_array_elements_text('["njuskalo.hr", "index.hr", "oglasnik.hr"]'::jsonb) AS d
          WHERE NOT (portal_domains ? d)
       )
 WHERE iso2 = 'HR';

UPDATE country
   SET portal_domains = portal_domains || (
         SELECT COALESCE(jsonb_agg(d), '[]'::jsonb)
           FROM jsonb_array_elements_text('["jofogas.hu", "ingatlan.com", "maxapro.hu"]'::jsonb) AS d
          WHERE NOT (portal_domains ? d)
       )
 WHERE iso2 = 'HU';
