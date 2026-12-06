# 2026-12-06 — Lead-link kitalálhatatlan kóddal (cit03809783, SUB → citf3c80cf2)

**Feladat:** a tulaj 12-06-i leállítása után (kiküldés KI 13:26) minden lead-link `<címke>.citoviso.com/<kód>`; a csupasz címke csak rendelt/próbázó leadnél nyit. ADR-0578 (az ADR-0330 ① és ③ felülírása).

**Elvégezve:**
- `previewLink(label, token, base)` — kód kötelező, kód nélkül dob; minden küldési út ebből (draft.ts levél+SMS, ownerPlan.leadPlanLink).
- public.ts: `/<kód>` a címke-hoston → a `/p/<token>` lap helyben (rendelt/próbázó hoston is); `/`, rossz kód, idegen kód, ismeretlen címke → ugyanaz a 404 „nem érhető el” lap (noindex, no-store); a többi út címke-lekérdezés nélkül, mindenhol egyformán.
- prospectPath.ts: `leadLinkHasCode()` + a `?sajat=1` jelölő a kódos alakra; outreachCheck.ts: `LINK_NO_CODE` a levél- és az SMS-kapuban.
- Őrök: `scripts/lead-link-code-check.mts` (land-blocking, `--self-test`), `scripts/preview-host-code-http-check.mts` (in-process szerverek, `--table`).

**Mérés (élesen, olvasva):** címkés, kiküldött, nem rendelt, nem próbázó: 3649; csupasz linket kaphatott ~2030 (levél 11-26 óta 813, SMS/MMS 1217, sms_outbox-ban igazoltan 968 címke). Rendelt/próbázó a címkén: 8.

**Nyitott:** élesítés (cit96bd8170-bb), a kiküldés visszakapcsolása (citf3c80cf2).
