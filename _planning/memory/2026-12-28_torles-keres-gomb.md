# 2026-12-28 — Törlés-kérés gomb a válasz-kártyán

**Kérés:** Production (brief `~/rc-briefs/torles-keres-gomb.md`, tulaj „Mehet”). 12-25-én a Vízparti Porta kérte a bemutató oldal és a képek törlését + írásos megerősítést; 12-28-án ez kézzel ment élesen. Kézi lépés = kódhiba.

## Elvégezve
- `src/replies/erasure.ts`: `erasureScope` (lead + ikrei), `eraseOnRequest` (mock le, fájlok törölve, cache-sorok törölve, „ne keressük”-jel, a kérő válasz nyitva marad), `erasureConfirmOpen` (egy megerősítő válasz a tiltáson át).
- `migrations/0200_reply_erasure.sql`: `outreach_reply.erasure_at` / `erasure_by` (additív).
- `src/replies/answer.ts`: a `sendAnswer` kivétele; `warmAnswerBox` — a bemelegítő fiókba jött válaszra onnan felelünk (mellék-lelet: a 12-28-i két válasz getcitoviso-s message-id-vel ment).
- Konzol: `POST /replies/<id>/erase` (server.ts), a kártyán „Törlés-kérés” elem a „ne keressük” mintájára + kész-sor + tipp a megerősítéshez (views.ts), `ReplyView.erasure` (store.ts).
- `sharedContactGate.ts`: `contactKeysOf` és `INTERMEDIARY_MIN` exportálva (viselkedés változatlan).

## Mérés (scratch DB)
Két iker (közös telefon, más név/domain) + egy szomszéd: a hatókör csak a két iker; 8 fájl törölve, a szomszédé megmaradt; a mockok `rejected`/NULL; a megerősítés kiment, a második válasz elutasítva; második gombnyomás nem nyúl a megerősítéshez. Playwright: elutasított dialógus → nincs beküldés; elfogadva → kész-sor + szerkesztő; JS-hiba 0, mobil + asztali.

## Nyitott
- A `mock_artifact.inputs` (a terv adat-pillanatképe, kép-URL-ekkel) marad; a `_outreach-shots/_photos` kép-cache URL-hash szerinti, nem leadhez kötött — nem törlődik.
- A dialog-fires-check a piac-lap két vezérlőjén (countriesOpen/Ready) bukik — meglévő, nem ehhez a munkához tartozó hiba.
