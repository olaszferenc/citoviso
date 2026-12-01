# 2026-12-01 — Meglévő domain bekötése: harmadik domain-opció (citb27f0115)

**Brief:** `~/rc-briefs/meglevo-domain-bekotes-20261201.md` · koordinátor cit96bd8170 · ADR-XXXX · terv `assets/design-refs/console/meglevo-domain/`.

## Elvégezve
- Terv-kör (§2b): egy mock-fájl, 4 képernyő, A/B elrendezés, mobil/asztali; tulaj: A, 0 Ft hűség nélkül, a hozzáférés-sorrend jó, a `domain@` postafiók mehet.
- Konfigurátor: a Cím lépés három soros lista; a harmadik sor felismeri a meglévő domaint (`/configure/<id>/own-domain-check`). A régi „Kérem a saját címet” pipa megszűnt (a sor kiválasztása dönt).
- Szerver: a rendelés `own` ága (újrafelismerés, 409 senkié / nem kínált / hibás névre), 0 díj, nincs hűség; fizetés után `openConnectionForOrder`; az aktiváló levél „átkötés alatt” mondata.
- Webcím fül: nyitott szálnál az átkötés-nézet; különben a vételi folyamat alatt a „Van már domainje / honlapja?” belépő.
- Konzol `/domain-desk`, relé `scripts/domain-desk-relay.mts`, Neo RUNBOOK §11, KB `admin-domain` „Ha már van saját domainem (vagy honlapom)”.
- Őr `scripts/own-domain-check.mts` (land-blocking); a két régi böngészős kapu (package-domain-badge, proba-c-checkout) az új listához igazítva.

## Módosított / új fájlok
migrations/0189_own_domain_connection.sql · src/domains/{ownDomain,ownDomainText,secretBox}.ts · src/email/domainDeskEmail.ts ·
src/console/domainDeskViews.ts · src/console/{server,pricingPage}.ts · src/server/{public,adminViews}.ts · src/payment/{service,activationMail}.ts ·
src/email/activationEmail.ts · src/replies/store.ts · src/pricing.ts · src/config.ts · src/db/schema.ts · src/generator/configurator.ts ·
assets/runtime/cit-configurator.{js,css} · scripts/{own-domain-check,domain-desk-relay,resume-domains,tenant-tls-domains,package-domain-badge-check,proba-c-checkout-check}.mts ·
hooks/pre-commit · kb/entries/admin-domain/entry.hu.md · neo/charter/RUNBOOK.md · assets/design-refs/console/meglevo-domain/ · i18n katalógus.

## Nyitott
- Éles `.env`: `DOMAIN_CRED_KEY`; Zoho-alias `domain@citoviso.com` (kolléga/kód), utána `DOMAIN_DESK_EMAIL`.
- Dev-gép cron: `*/2 * * * * cd /home/citoviso/citoviso && npx tsx scripts/domain-desk-relay.mts >> ~/.claude/domain-desk-relay.log 2>&1` (a fő fa ff után).
- Domain Connect gyors út: a szolgáltatóknál sablon-bejegyzés kell; addig a lista üres, a felület nem kínálja.
- Fordítás: az új feliratok Bábelre várnak (addig magyar fallback).
- A dev DB-re a 0186 (eredetileg 0171; 12-13 visszahozáskor 0189-re számozva) kézzel felkerült (additív).

## 2026-12-13 — visszahozás a mainre
A 12-07-i reset után a munka sosem került fel; a patchből (`~/rc-briefs/torolt-citb27f0115-20261213.patch`, 1. commit) a mai mainre illesztve.
Átírva: migráció `0186_own_domain_connection` → `0189_own_domain_connection` (a 0186–0188 a mainen foglalt; a dev DB-n a táblák 12-01 óta megvannak, a 0189 `IF NOT EXISTS` miatt idempotens); az ADR vissza helyőrzőre (`XXXX`), a 0592-t a mainen más viseli; a katalógus/DECISIONS/INDEX újragenerálva; a MEMORY.md-ből kivéve egy elavult, a patch által visszahozott sor. Új: a konfigurátor „Tovább” gombja zárt állapotban halványabb (`.cit-cfg-next:disabled`), mert a meglévő domain felismeréséig zárva van, de aktívnak látszott. Élesen NINCS.
