# 2026-12-02 · Cím nélküli kész tervű leadek — kontakt-felfedezés bizonyítékkal (cit97b73b2b)

Brief: `~/rc-briefs/email-nelkuli-1772-20261202.md` (koordinátor `cit96bd8170`). Döntés: ADR-0545.

## Elvégezve
- Éles mérés (csak olvasva): 1772 TARTVA sor, bontás országra, honlapra, telefonra, portálra; a repón kívüli kontaktkereső utolsó ítélete leadenként (out/*/run-*/<id8>.json).
- `src/scraper/contactDiscover.ts`: címjelöltek a lead saját forrásaiból → tiltószabályok → ADR-0539 `findContactEvidence` → harmadik fél / katalógus / közös cím / ráragadt szám szűrése.
- `scripts/contact-discover-run.mts`: éles futtató (a contact-evidence egység 2. ExecStart-ja), `--from-file` száraz mód exportált sorokra.
- `contactEvidence.ts`: `withoutHostWords` — harmadik fél oldalán a domain szavai nem nevezik meg a szállást (Villa Adriatic).
- Őr: `scripts/contact-discover-check.mts` (pre-commit), mutációval igazolva.

## Mérés
- TARTVA-sor: 21 beírható, 20 közös (nem írva), 1731 nincs forrás-cím / nem igazolt.
- Vak minta 1+2 (1400 új lead): 35 találat — 29 jó, 4 gyenge, 2 rossz (szabály lett belőlük).

## Nyitott
- A hozam alacsony: a honlap nélküli 1029 leadnél nincs e-mailt mutató forrás; a külső kereső webes keresése üres (12-02 este), a tömeges futás governor-akadásban (6/kör). Ez a repón kívüli lánc dolga (`uj-lanc/kontakt`).
- A kartolina-szabály (katalógus-bejegyzésen ingyenes postafiók) új vak mintán még nincs igazolva.
