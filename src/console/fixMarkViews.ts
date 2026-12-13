// The „Hibás” mark on the approval page (approved plans assets/design-refs/console/hibas-jeloles, variant A — the panel
// opens under the decision row and pushes the plan down — and assets/design-refs/console/hibas-reszek, 12-03: the part
// first, then its short reason, then a line): the third button, its panel, the undo toast and the „Javítás alatt” list
// under the lead list. The data and the loop: src/outreach/fixMark.ts.

import { esc } from "./views.js";
import { T } from "../i18n/mail.js";
import { ic } from "../ui/icons.js";
import { FIX_MARK_UNDO_SECONDS, FIX_PARTS, LEGACY_FIX_LABELS, OTHER_ROUTE, type FixMarkCategory, type FixMarkView } from "../outreach/fixMark.js";

/**
 * The registry's Hungarian labels, hints, reasons and routes through T() — written out literally so the catalog harvests
 * them (a T(lang, variable) is invisible to scripts/extract-i18n.mts). A string missing here falls back to Hungarian.
 */
function fixTexts(lang: string): Record<string, string> {
  return {
    Főkép: T(lang, "Főkép"),
    "Többi kép": T(lang, "Többi kép"),
    "Szállás / szobák": T(lang, "Szállás / szobák"),
    Szöveg: T(lang, "Szöveg"),
    "Címzett / e-mail": T(lang, "Címzett / e-mail"),
    Egyéb: T(lang, "Egyéb"),
    "A terv nyitóképe — az első kép, amit a vendég lát.": T(lang, "A terv nyitóképe — az első kép, amit a vendég lát."),
    "Galéria és a széles sávképek. Koppints a rossz képekre (nem kötelező).": T(lang, "Galéria és a széles sávképek. Koppints a rossz képekre (nem kötelező)."),
    "A szobák, szállás-típusok szekciója.": T(lang, "A szobák, szállás-típusok szekciója."),
    "A terv mondatai. Ide másolhatod a hibás mondatot.": T(lang, "A terv mondatai. Ide másolhatod a hibás mondatot."),
    "Kinek menne a levél.": T(lang, "Kinek menne a levél."),
    "Írd le röviden, mi a hiba (kötelező).": T(lang, "Írd le röviden, mi a hiba (kötelező)."),
    "nem ez a hely": T(lang, "nem ez a hely"),
    "gagyi, csúnya kép": T(lang, "gagyi, csúnya kép"),
    "sötét, szürke, üres": T(lang, "sötét, szürke, üres"),
    "rossz kivágás": T(lang, "rossz kivágás"),
    "felirat, tábla vagy ember a képen": T(lang, "felirat, tábla vagy ember a képen"),
    "elmosódik a mozgástól": T(lang, "elmosódik a mozgástól"),
    "Render-kapu · mozgás-elmosódás mérce (a térhatású borító szétcsúszik-e)": T(lang, "Render-kapu · mozgás-elmosódás mérce (a térhatású borító szétcsúszik-e)"),
    "más szállásé": T(lang, "más szállásé"),
    "nem ide való (étel, logó, térkép, hirdetés)": T(lang, "nem ide való (étel, logó, térkép, hirdetés)"),
    "csúnya, gagyi, régimódi kép": T(lang, "csúnya, gagyi, régimódi kép"),
    "felirat, vízjel a képen": T(lang, "felirat, vízjel a képen"),
    "ugyanaz a kép többször": T(lang, "ugyanaz a kép többször"),
    "üres vagy félkész („minta”)": T(lang, "üres vagy félkész („minta”)"),
    "rossz szoba-adat (férőhely, ár, szobaszám)": T(lang, "rossz szoba-adat (férőhely, ár, szobaszám)"),
    "rossz szobakép": T(lang, "rossz szobakép"),
    "kitalált tény": T(lang, "kitalált tény"),
    "túlzó állítás": T(lang, "túlzó állítás"),
    "rossz nyelv vagy ország": T(lang, "rossz nyelv vagy ország"),
    "hibás név, cím, telefon": T(lang, "hibás név, cím, telefon"),
    "helyesírás, nyelvtan": T(lang, "helyesírás, nyelvtan"),
    "nem a szállás címe": T(lang, "nem a szállás címe"),
    "portál vagy hivatali cím": T(lang, "portál vagy hivatali cím"),
    "elírt cím": T(lang, "elírt cím"),
    "nem ez a szállás (rossz lead)": T(lang, "nem ez a szállás (rossz lead)"),
    "Hős-állomás · tájegység / régió-szabály (a kép a lead településéhez, tájához illik-e)": T(lang, "Hős-állomás · tájegység / régió-szabály (a kép a lead településéhez, tájához illik-e)"),
    "Hős-állomás · vonzerő-mérce (a gép rangsora + „gagyi jelenet” címke)": T(lang, "Hős-állomás · vonzerő-mérce (a gép rangsora + „gagyi jelenet” címke)"),
    "Render-kapu · betöltés- és fényerő-mérce (a kép tényleg megjelenik-e)": T(lang, "Render-kapu · betöltés- és fényerő-mérce (a kép tényleg megjelenik-e)"),
    "Hős-állomás · telefonos kivágás-szabály (a kép mely része látszik mobilon)": T(lang, "Hős-állomás · telefonos kivágás-szabály (a kép mely része látszik mobilon)"),
    "Kép-szűrő · felirat- és személy-felismerés": T(lang, "Kép-szűrő · felirat- és személy-felismerés"),
    "Kép-állomás · forrás-egyezés (a kép a szállás saját oldaláról / galériájából jön-e)": T(lang, "Kép-állomás · forrás-egyezés (a kép a szállás saját oldaláról / galériájából jön-e)"),
    "Kép-szűrő · képfajta-szabály (mi kerülhet a lapra)": T(lang, "Kép-szűrő · képfajta-szabály (mi kerülhet a lapra)"),
    "Kép-szűrő · vonzerő-mérce a galéria- és sávképekre": T(lang, "Kép-szűrő · vonzerő-mérce a galéria- és sávképekre"),
    "Kép-szűrő · felirat- és vízjel-felismerés": T(lang, "Kép-szűrő · felirat- és vízjel-felismerés"),
    "Render-kapu · ismétlés-szabály": T(lang, "Render-kapu · ismétlés-szabály"),
    "Terv-állomás · szakasz-töltés szabály (adat nélkül nem marad üres szekció)": T(lang, "Terv-állomás · szakasz-töltés szabály (adat nélkül nem marad üres szekció)"),
    "Adat-állomás · forrás-szabály (csak forrásolt szám)": T(lang, "Adat-állomás · forrás-szabály (csak forrásolt szám)"),
    "Kép-szűrő · szoba-kép szabály (a szobához illő saját kép)": T(lang, "Kép-szűrő · szoba-kép szabály (a szobához illő saját kép)"),
    "Szöveg-állomás · tényhűség-kapu (minden állításnak forrása kell)": T(lang, "Szöveg-állomás · tényhűség-kapu (minden állításnak forrása kell)"),
    "Szöveg-állomás · tényhűség-kapu (vélemény nem lesz tény)": T(lang, "Szöveg-állomás · tényhűség-kapu (vélemény nem lesz tény)"),
    "Szöveg-állomás · ország- és nyelv-szabály (Bábel)": T(lang, "Szöveg-állomás · ország- és nyelv-szabály (Bábel)"),
    "Adat-állomás · lead-adat szabály": T(lang, "Adat-állomás · lead-adat szabály"),
    "Szöveg-állomás · nyelvi kapu": T(lang, "Szöveg-állomás · nyelvi kapu"),
    "Kontakt-állomás · pozitív bizonyíték szabály (a cím a szállás saját forrásából)": T(lang, "Kontakt-állomás · pozitív bizonyíték szabály (a cím a szállás saját forrásából)"),
    "Kontakt-állomás · forrás-kizárás (portál / aggregátor / hivatal)": T(lang, "Kontakt-állomás · forrás-kizárás (portál / aggregátor / hivatal)"),
    "Kontakt-állomás · cím-ellenőrzés": T(lang, "Kontakt-állomás · cím-ellenőrzés"),
    "Egyezés-kapu · lead–szállás azonosság; ha nem szállás: kizárás": T(lang, "Egyezés-kapu · lead–szállás azonosság; ha nem szállás: kizárás"),
    "Javító · kézi besorolás (a szöveg alapján egy fenti állomáshoz)": T(lang, "Javító · kézi besorolás (a szöveg alapján egy fenti állomáshoz)"),
    "olvashatatlan cím a képen": T(lang, "olvashatatlan cím a képen"),
    "Render-kapu · cím-kontraszt mérce (a nyitókép címe olvasható-e a fotón)": T(lang, "Render-kapu · cím-kontraszt mérce (a nyitókép címe olvasható-e a fotón)"),
    "helyiség foglalható, vagy téves „csak egyben kiadó”": T(lang, "helyiség foglalható, vagy téves „csak egyben kiadó”"),
    "Terv-állomás · kiadó-egység szabály (helyiség-kártyán nincs foglalás-gomb és ár)": T(lang, "Terv-állomás · kiadó-egység szabály (helyiség-kártyán nincs foglalás-gomb és ár)"),
    "nincs elérhetőség a lapon": T(lang, "nincs elérhetőség a lapon"),
    "Render-kapu · kontakt-blokk szabály (a lapon ott a levél címe)": T(lang, "Render-kapu · kontakt-blokk szabály (a lapon ott a levél címe)"),
    // the labels of the marks made before the parts (12-03): their list rows keep them
    "Rossz főkép": T(lang, "Rossz főkép"),
    "Rossz / idegen képek": T(lang, "Rossz / idegen képek"),
    "Nem ez a szállás": T(lang, "Nem ez a szállás"),
    "Rossz e-mail / kontakt": T(lang, "Rossz e-mail / kontakt"),
    "Hibás név / cím / adat": T(lang, "Hibás név / cím / adat"),
    "Kitalált vagy hibás szöveg": T(lang, "Kitalált vagy hibás szöveg"),
    "Rossz nyelv / ország": T(lang, "Rossz nyelv / ország"),
    "Megjelenés / elrendezés hibás": T(lang, "Megjelenés / elrendezés hibás"),
    "felirat / tábla": T(lang, "felirat / tábla"),
    "nem a szállás": T(lang, "nem a szállás"),
    "ember / arc": T(lang, "ember / arc"),
    "homályos, sötét": T(lang, "homályos, sötét"),
    "nem ide való (étel, logó, térkép)": T(lang, "nem ide való (étel, logó, térkép)"),
    "portál-vízjel": T(lang, "portál-vízjel"),
    ismétlődik: T(lang, "ismétlődik"),
    "másik szállás": T(lang, "másik szállás"),
    "nem szállás (étterem, hivatal…)": T(lang, "nem szállás (étterem, hivatal…)"),
    megszűnt: T(lang, "megszűnt"),
    "csak településnév": T(lang, "csak településnév"),
    "portál / hivatali cím": T(lang, "portál / hivatali cím"),
    "másik szállásé": T(lang, "másik szállásé"),
    név: T(lang, "név"),
    település: T(lang, "település"),
    cím: T(lang, "cím"),
    telefon: T(lang, "telefon"),
    "szolgáltatás / jellemző": T(lang, "szolgáltatás / jellemző"),
    "helyesírás / nyelvtan": T(lang, "helyesírás / nyelvtan"),
    "rossz nyelv": T(lang, "rossz nyelv"),
    "rossz ország / pénznem": T(lang, "rossz ország / pénznem"),
    "mobilon szétesik": T(lang, "mobilon szétesik"),
    "üres vagy félkész szakasz": T(lang, "üres vagy félkész szakasz"),
    "olvashatatlan szöveg": T(lang, "olvashatatlan szöveg"),
    "csúnya / régimódi": T(lang, "csúnya / régimódi"),
  };
}

/** A stored category's label: the part's on a mark with reason codes, the old category's on a mark made before the parts. */
export function fixCategoryLabel(lang: string, c: Pick<FixMarkCategory, "k" | "reasons">): string {
  const src = c.reasons ? FIX_PARTS.find((p) => p.k === c.k)?.label : LEGACY_FIX_LABELS[c.k] ?? FIX_PARTS.find((p) => p.k === c.k)?.label;
  return src ? (fixTexts(lang)[src] ?? src) : c.k;
}

export const MARK_CSS = `<style>
.aq .aq-btn.aq-bug{background:color-mix(in srgb,var(--citui-warn) 16%,var(--citui-white));color:var(--citui-warn-ink);border:1px solid color-mix(in srgb,var(--citui-warn) 65%,var(--citui-white));display:inline-flex;gap:6px;align-items:center;justify-content:center}
.aq .aq-btn.aq-bug[aria-expanded="true"]{background:var(--citui-warn-ink);color:var(--citui-white);border-color:var(--citui-warn-ink)}
.hb-fixed{display:flex;gap:8px;align-items:flex-start;font-size:.82rem;line-height:1.45;margin-top:8px;padding:7px 10px;border-radius:var(--citui-radius-sm);background:var(--citui-ok-soft);border:1px solid color-mix(in srgb,var(--citui-ok-ink) 30%,var(--citui-white))}
.hb-fixed b{color:var(--citui-ok-ink)}
.hb-fixed svg{flex:none;margin-top:2px;color:var(--citui-ok-ink)}
.aq-pill.fixd{color:var(--citui-ok-ink);border-color:color-mix(in srgb,var(--citui-ok-ink) 40%,var(--citui-white));background:var(--citui-ok-soft)}
/* (0,2,1) beats the console's .con form { display: inline } */
.aq-page form.hb-panel{display:block}
.hb-panel{background:var(--citui-white);border:1px solid color-mix(in srgb,var(--citui-warn) 60%,var(--citui-white));border-top:3px solid var(--citui-warn);border-radius:var(--citui-radius-sm);padding:12px 14px;margin:0 0 10px;box-shadow:var(--citui-shadow-sm)}
.hb-ph{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.hb-ph h3{margin:0;font-size:1rem}
.hb-ph .hb-x{margin-left:auto}
.hb-x{font:inherit;font-size:.8rem;background:none;border:0;color:var(--citui-muted);cursor:pointer;display:inline-flex;gap:4px;align-items:center}
.hb-lead{font-size:.8rem;color:var(--citui-muted);margin:2px 0 8px}
.hb-h4{font-size:.68rem;letter-spacing:.06em;text-transform:uppercase;color:var(--citui-muted);margin:10px 0 5px;font-weight:700}
.hb-where,.hb-tags{display:flex;gap:6px;flex-wrap:wrap}
.hb-panel input.hb-cb{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.hb-where label,.hb-tags label{font-size:.82rem;border:1px solid var(--citui-line-strong);background:var(--citui-white);color:var(--citui-ink);border-radius:var(--citui-radius-pill);padding:5px 11px;cursor:pointer;user-select:none}
.hb-where input:checked+label{background:var(--citui-navy-900);color:var(--citui-white);border-color:var(--citui-navy-900)}
.hb-tags input:checked+label{background:var(--citui-warn-ink);border-color:var(--citui-warn-ink);color:var(--citui-white)}
.hb-sub{font-size:.8rem;color:var(--citui-muted);margin:2px 0 6px}
.hb-tiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
.hb-tiles label{display:flex;flex-direction:column;gap:6px;border:1.5px solid var(--citui-line-strong);border-radius:var(--citui-radius);background:var(--citui-white);padding:10px;cursor:pointer;color:var(--citui-ink);min-height:70px;user-select:none}
.hb-tiles label svg{color:var(--citui-muted)}
.hb-tiles label b{font-size:.88rem}
.hb-tiles input:checked+label{border-color:var(--citui-warn-ink);background:color-mix(in srgb,var(--citui-warn) 10%,var(--citui-white))}
.hb-tiles input:checked+label svg{color:var(--citui-warn-ink)}
.hb-panel input.hb-cb:focus-visible+label{outline:2px solid var(--citui-cyan-500);outline-offset:2px}
.hb-boxes{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}
.hb-box{display:none;border:1px solid color-mix(in srgb,var(--citui-warn) 45%,var(--citui-line));border-left:4px solid var(--citui-warn-ink);border-radius:var(--citui-radius-sm);padding:10px;background:color-mix(in srgb,var(--citui-warn) 4%,var(--citui-white))}
.hb-box.bad{border-color:var(--citui-bad-ink);border-left-color:var(--citui-bad-ink)}
.hb-box>b{display:block;font-size:.92rem}
.hb-box small{display:block;font-size:.78rem;color:var(--citui-muted);margin:2px 0 8px;line-height:1.4}
.hb-route{margin:6px 0 0;padding:0;list-style:none;font-size:.74rem;color:var(--citui-muted)}
.hb-route li{display:none;margin-top:3px}
.hb-route li::before{content:"→ ";color:var(--citui-warn-ink)}
.hb-route li.always{display:block}
.hb-box input[type=text]{width:100%;box-sizing:border-box;font:inherit;font-size:.86rem;padding:7px 10px;border:1px solid var(--citui-line-strong);border-radius:var(--citui-radius-sm);background:var(--citui-field);color:var(--citui-ink);margin-top:8px}
.hb-box input.bad{border-color:var(--citui-bad-ink);box-shadow:0 0 0 2px color-mix(in srgb,var(--citui-bad-ink) 20%,transparent)}
.hb-thumbs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
.hb-thumbs label{position:relative;display:block;width:76px;height:56px;border:2px solid transparent;border-radius:var(--citui-radius-sm);overflow:hidden;cursor:pointer;background:var(--citui-surface-2)}
.hb-thumbs img{width:100%;height:100%;object-fit:cover;display:block}
.hb-thumbs span{position:absolute;left:3px;bottom:2px;font-size:.66rem;font-weight:700;background:color-mix(in srgb,var(--citui-navy-900) 75%,transparent);color:var(--citui-white);padding:0 5px;border-radius:var(--citui-radius-pill)}
.hb-thumbs i{display:none;position:absolute;top:2px;right:2px;z-index:1;width:18px;height:18px;border-radius:50%;background:var(--citui-bad-ink);color:var(--citui-white);place-items:center}
.hb-thumbs input:checked+label{border-color:var(--citui-bad-ink)}
.hb-thumbs input:checked+label i{display:grid}
.hb-mail{display:inline-flex;gap:6px;align-items:center;font-size:.84rem;font-weight:600;padding:5px 12px;margin-bottom:8px;border-radius:var(--citui-radius-pill);border:1.5px solid var(--citui-line-strong);background:var(--citui-white);color:var(--citui-ink);cursor:pointer}
.hb-box input:checked+label.hb-mail{border-color:var(--citui-bad-ink);color:var(--citui-bad-ink);text-decoration:line-through}
.hb-err{display:flex;gap:6px;align-items:flex-start;margin-top:10px;padding:7px 10px;border-radius:var(--citui-radius-sm);background:color-mix(in srgb,var(--citui-bad-ink) 8%,var(--citui-white));border:1px solid color-mix(in srgb,var(--citui-bad-ink) 40%,var(--citui-white));color:var(--citui-bad-ink);font-size:.84rem;font-weight:600}
.hb-foot{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px}
.aq .aq-btn.hb-send{background:var(--citui-warn-ink);color:var(--citui-white);border:1px solid var(--citui-warn-ink)}
.hb-cancel{font:inherit;font-size:.86rem;background:none;border:0;color:var(--citui-link-ink);cursor:pointer;text-decoration:underline}
.hb-sum{font-size:.78rem;color:var(--citui-muted)}
.hb-how{font-size:.76rem;color:var(--citui-muted);line-height:1.45;margin:10px 0 0;border-top:1px dashed var(--citui-line);padding-top:8px}
${FIX_PARTS.map((c) => `.hb-panel:has(input[name="cat"][value="${c.k}"]:checked) .hb-box[data-part="${c.k}"]{display:block}`).join("\n")}
${FIX_PARTS.flatMap((c) => c.reasons.map((r) => `.hb-box:has(input[value="${r.code}"]:checked) li[data-r="${r.code}"]{display:block}`)).join("\n")}
.hb-toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:60;display:flex;gap:12px;align-items:center;background:var(--citui-navy-900);color:var(--citui-white);padding:10px 14px;border-radius:var(--citui-radius-sm);box-shadow:var(--citui-shadow-md);font-size:.88rem;width:min(460px,calc(100vw - 24px));box-sizing:border-box}
.hb-toast>span:first-child{flex:1}
.hb-toast form{margin:0}
.hb-toast button{font:inherit;font-weight:700;font-size:.86rem;background:var(--citui-white);color:var(--citui-navy-900);border:0;border-radius:var(--citui-radius-pill);padding:4px 12px;cursor:pointer;white-space:nowrap}
.hb-toast .t{opacity:.7;font-variant-numeric:tabular-nums}
.aq-side{display:flex;flex-direction:column;gap:10px;position:sticky;top:10px;min-width:0}
.aq-side .aq-list{position:static}
.aq-side:has(.hb-fix) .aq-list{max-height:calc(100vh - 380px);min-height:220px}
.hb-fix{background:var(--citui-white);border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);max-height:340px;overflow:auto}
.hb-fix>header{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:9px 12px;border-bottom:1px solid var(--citui-line);font-size:.8rem;font-weight:700}
.hb-fix>header .n{font-size:.72rem;padding:1px 8px;border-radius:var(--citui-radius-pill);background:color-mix(in srgb,var(--citui-warn) 30%,var(--citui-white));color:var(--citui-warn-ink)}
.hb-fix>header small{flex:1 1 100%;font-weight:400;color:var(--citui-muted)}
.hb-fix:target{box-shadow:0 0 0 3px color-mix(in srgb,var(--citui-warn) 45%,transparent)}
.hb-it{border-bottom:1px solid var(--citui-line);padding:8px 12px}
.hb-it:last-child{border-bottom:0}
.hb-it summary{list-style:none;cursor:pointer}
.hb-it summary::-webkit-details-marker{display:none}
.hb-it .r1{display:flex;gap:8px;justify-content:space-between;align-items:baseline}
.hb-it b{font-size:.86rem}
.hb-it .when{font-size:.72rem;color:var(--citui-muted);white-space:nowrap}
.hb-it .cats{font-size:.76rem;color:var(--citui-warn-ink);margin:2px 0 5px}
.hb-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px}
.hb-steps i{height:4px;border-radius:3px;background:var(--citui-line)}
.hb-steps i.on{background:var(--citui-cyan-500)}
.hb-it .st{font-size:.74rem;color:var(--citui-muted);margin-top:3px;display:flex;justify-content:space-between;gap:6px}
.hb-it .st b{font-size:.74rem;color:var(--citui-ink)}
.hb-it.ex .hb-steps i{background:var(--citui-line-strong)}
.hb-it.ex .st b{color:var(--citui-muted)}
.hb-it.done{opacity:.6}
.hb-more{font-size:.78rem;line-height:1.45;margin-top:6px;padding:6px 8px;background:var(--citui-surface-2);border-radius:var(--citui-radius-sm)}
.hb-more div{margin:2px 0}
@container (max-width:900px){.aq-main>.hb-panel{order:-3}.aq-bar>.aq-bug{flex:1 1 0;width:auto}.aq-side{position:static}.aq-side:has(.hb-fix) .aq-list{max-height:320px;min-height:0}.hb-fix{max-height:none}.hb-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.hb-boxes{grid-template-columns:1fr}}
</style>`;

const WHERE: readonly (readonly [string, string])[] = [
  ["plan1", "1. terv"],
  ["plan2", "2. terv"],
  ["both", "Mindkét terv"],
  ["letter", "Levél"],
];

/** The third button of the decision row. */
export function fixButton(lang: string): string {
  return `<button type="button" class="aq-btn aq-bug" aria-expanded="false" aria-controls="hb-panel">${ic("alert", 15)}${esc(T(lang, "Hibás"))}</button>`;
}

const PART_ICON: Record<string, string> = { hero: "preview", photos: "photos", rooms: "bookings", text: "texts", contact: "mail", other: "help" };

/**
 * The panel under the decision row (hidden until „Hibás”): a plain form, so the parts, their reason codes, the faulty
 * elements and the lines post as fields (fixMark.fixMarkFromForm). The page's filter rides along like on the decision
 * forms. `err`: the server's refusal of a mark sent without the page's script — none · other · reason:<part>.
 */
export function fixPanel(
  lang: string,
  lead: { readonly leadId: string; readonly name: string; readonly city: string; readonly email: string },
  photos: { readonly hero: string | null; readonly photos: readonly string[] },
  filter: { readonly cc: string; readonly site: string; readonly q: string },
  err: string,
): string {
  const tx = fixTexts(lang);
  const tr = (s: string): string => tx[s] ?? s;
  const errPart = err.startsWith("reason:") ? err.slice(7) : err === "other" ? "other" : "";
  const where = WHERE.map(
    ([v, l], i) => `<input class="hb-cb" type="radio" name="w" id="hb-w-${v}" value="${v}"${i === 0 ? " checked" : ""}><label for="hb-w-${v}">${esc(T(lang, l))}</label>`,
  ).join("");
  const tiles = FIX_PARTS.map(
    (c) =>
      `<input class="hb-cb" type="checkbox" name="cat" id="hb-c-${c.k}" value="${c.k}"${errPart === c.k ? " checked" : ""}><label for="hb-c-${c.k}">${ic(PART_ICON[c.k] ?? "help", 22)}<b>${esc(tr(c.label))}</b></label>`,
  ).join("");
  const thumb = (k: string, url: string, i: number, label: string, on: boolean): string =>
    `<input class="hb-cb" type="checkbox" name="i.${k}" id="hb-i-${k}-${i}" value="${esc(url)}"${on ? " checked" : ""}><label for="hb-i-${k}-${i}"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(url)}"><span>${esc(label)}</span><i>${ic("close", 12)}</i></label>`;
  const boxes = FIX_PARTS.map((c) => {
    let items = "";
    if (c.items === "hero" && photos.hero) items = `<div class="hb-thumbs">${thumb(c.k, photos.hero, 0, T(lang, "főkép"), true)}</div>`;
    if (c.items === "photos") {
      const rest = photos.photos.filter((u) => u !== photos.hero);
      if (rest.length) items = `<div class="hb-thumbs">${rest.map((u, i) => thumb(c.k, u, i, `${i + 2}.`, false)).join("")}</div>`;
    }
    if (c.items === "email" && lead.email)
      items = `<input class="hb-cb" type="checkbox" name="i.${c.k}" id="hb-i-${c.k}" value="email" checked><label class="hb-mail" for="hb-i-${c.k}">${ic("mail", 12)}${esc(lead.email)}</label>`;
    const reasons = c.reasons.length
      ? `<div class="hb-tags">${c.reasons
          .map((r, i) => `<input class="hb-cb" type="checkbox" name="r.${c.k}" id="hb-r-${c.k}-${i}" value="${esc(r.code)}"><label for="hb-r-${c.k}-${i}">${esc(tr(r.label))}</label>`)
          .join("")}</div>`
      : "";
    const route = `<ul class="hb-route">${c.reasons.map((r) => `<li data-r="${esc(r.code)}">${esc(tr(r.route))}</li>`).join("")}${c.k === "other" ? `<li class="always">${esc(tr(OTHER_ROUTE))}</li>` : ""}</ul>`;
    const ph = c.needsNote ? T(lang, "Mi a hiba? (kötelező)") : T(lang, "Egy sor, ha kell (nem kötelező)");
    const bad = errPart === c.k;
    return (
      `<div class="hb-box${bad ? " bad" : ""}" data-part="${c.k}"${c.needsNote ? ' data-need="1"' : ""}><b>${esc(tr(c.label))}</b><small>${esc(tr(c.hint))}</small>${items}${reasons}${route}` +
      `<input type="text" name="n.${c.k}" maxlength="200" placeholder="${esc(ph)}"${bad ? ' class="bad" aria-invalid="true"' : ""}></div>`
    );
  }).join("");
  const errText = (k: string): string =>
    k === "none"
      ? T(lang, "Válaszd ki, melyik részen van a hiba.")
      : k === "other"
        ? T(lang, "Egyéb: írd le röviden, mi a hiba.")
        : T(lang, "{part}: válassz okot, vagy írj egy sort.", { part: tr(FIX_PARTS.find((x) => x.k === errPart)?.label ?? "") });
  return (
    `<form class="hb-panel" id="hb-panel" method="post" action="/jovahagyas/${esc(lead.leadId)}/hibas"${err ? "" : " hidden"} aria-label="${esc(T(lang, "Hibás jelölés"))}" novalidate>` +
    `<input type="hidden" name="cc" value="${esc(filter.cc)}"><input type="hidden" name="site" value="${esc(filter.site)}"><input type="hidden" name="q" value="${esc(filter.q)}">` +
    `<div class="hb-ph"><h3>${esc(T(lang, "Mi a hiba?"))}</h3></div>` +
    `<div class="hb-sub">${esc(lead.name)}${lead.city ? ` · ${esc(lead.city)}` : ""} — ${esc(T(lang, "Előbb válaszd ki, hol van, aztán miért rossz. Több rész is lehet."))}</div>` +
    `<div class="hb-h4">${esc(T(lang, "Hol látod?"))}</div><div class="hb-where">${where}</div>` +
    `<div class="hb-h4">${esc(T(lang, "Melyik részen?"))}</div><div class="hb-tiles" role="group" aria-label="${esc(T(lang, "Melyik részen?"))}">${tiles}</div>` +
    `<div class="hb-boxes">${boxes}</div>` +
    `<div class="hb-err" role="alert" data-err${err ? "" : " hidden"}>${ic("alert", 14)}<span>${esc(err ? errText(err.startsWith("reason:") ? "reason" : err) : "")}</span></div>` +
    `<template data-err-texts data-none="${esc(errText("none"))}" data-other="${esc(errText("other"))}" data-reason="${esc(T(lang, "{part}: válassz okot, vagy írj egy sort."))}"></template>` +
    `<div class="hb-foot"><button class="aq-btn hb-send" data-busy="${esc(T(lang, "Mentés…"))}">${esc(T(lang, "Javításra küldöm"))}</button>` +
    `<button type="button" class="hb-cancel" data-hb-close>${esc(T(lang, "Mégse"))}</button><span class="hb-sum" data-hb-sum data-unit="${esc(T(lang, "rész megjelölve"))}"></span></div>` +
    `<p class="hb-how">${esc(T(lang, "A jelölés a javító sessionhöz megy. Ő általános szabályt ír belőle (nem csak ezt a leadet javítja), utána a lead újragenerálva visszakerül ide — de csak akkor, ha a gép megmérte, hogy a jelölt hiba megszűnt."))}</p>` +
    `</form>`
  );
}

/** The „Javítva” band of a lead back from the fixer (in the lead's head). */
export function fixedBand(lang: string, f: { readonly categories: readonly FixMarkCategory[]; readonly rule: string | null }): string {
  const cats = f.categories.map((c) => fixCategoryLabel(lang, c)).join(", ");
  return (
    `<div class="hb-fixed">${ic("check", 14)}<div><b>${esc(T(lang, "Javítás után újra a lapon."))}</b> ${esc(T(lang, "Jelölted: {cats}.", { cats }))}` +
    (f.rule ? ` ${esc(T(lang, "Szabály:"))} ${esc(f.rule)}` : "") +
    `</div></div>`
  );
}

export function fixedPill(lang: string): string {
  return `<span class="aq-pill fixd">${ic("check", 11)}${esc(T(lang, "Javítva"))}</span>`;
}

function when(d: Date, lang: string): string {
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const today = new Date();
  const same = d.toDateString() === today.toDateString();
  return same ? T(lang, "ma {t}", { t: hm }) : `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, "0")}. ${hm}`;
}

/** The „Javítás alatt” list under the lead list (open marks, and the excluded / closed ones of the last 3 days). */
export function fixList(lang: string, marks: readonly FixMarkView[]): string {
  if (!marks.length) return "";
  const open = marks.filter((m) => m.status === "waiting" || m.status === "rule" || m.status === "requeued").length;
  const stepOf: Record<FixMarkView["status"], number> = { waiting: 0, rule: 1, requeued: 2, back: 3, done: 3, excluded: -1 };
  const label: Record<FixMarkView["status"], string> = {
    waiting: T(lang, "vár"),
    rule: T(lang, "szabály készül"),
    requeued: T(lang, "újragenerálva"),
    back: T(lang, "újra a lapon"),
    done: T(lang, "lezárva"),
    excluded: T(lang, "kizárva"),
  };
  const seen: Record<string, string> = { plan1: T(lang, "1. terv"), plan2: T(lang, "2. terv"), both: T(lang, "Mindkét terv"), letter: T(lang, "Levél") };
  const items = marks
    .map((m) => {
      const n = stepOf[m.status];
      const ex = m.status === "excluded";
      let steps = "";
      for (let s = 0; s < 4; s++) steps += `<i${!ex && s <= n ? ' class="on"' : ""}></i>`;
      const tx = fixTexts(lang);
      const det = m.categories
        .map((c) => {
          const tags = c.tags.map((t) => tx[t] ?? t).join(", ");
          const pics = c.items.filter((x) => x !== "email").length;
          return `<div><b>${esc(fixCategoryLabel(lang, c))}</b>${tags ? `: ${esc(tags)}` : ""}${pics ? ` · ${esc(T(lang, "{n} kép megjelölve", { n: pics }))}` : ""}${c.items.includes("email") ? ` · ${esc(T(lang, "a cím megjelölve"))}` : ""}${c.note ? ` — „${esc(c.note)}”` : ""}</div>`;
        })
        .join("");
      const more =
        `<div><b>${esc(T(lang, "Hol:"))}</b> ${esc(seen[m.seenIn] ?? m.seenIn)}</div>${det}` +
        (m.freeText ? `<div><b>${esc(T(lang, "Megjegyzés:"))}</b> „${esc(m.freeText)}”</div>` : "") +
        (ex && m.outcome ? `<div><b>${esc(T(lang, "A javító:"))}</b> ${esc(m.outcome)}</div>` : "") +
        (!ex && m.rule ? `<div><b>${esc(T(lang, "Szabály:"))}</b> ${esc(m.rule)}</div>` : "");
      const left = ex ? T(lang, "nem szabály-hiba") : T(lang, "{n}/4 lépés", { n: Math.min(4, n + 1) });
      return (
        `<details class="hb-it${ex ? " ex" : ""}${m.status === "back" || m.status === "done" ? " done" : ""}"><summary>` +
        `<div class="r1"><b>${esc(m.name)}</b><span class="when">${esc(when(m.createdAt, lang))}</span></div>` +
        `<div class="cats">${esc(m.categories.map((c) => fixCategoryLabel(lang, c)).join(" · "))}</div>` +
        `<div class="hb-steps">${steps}</div><div class="st"><span>${esc(left)}</span><b>${esc(label[m.status])}</b></div></summary>` +
        `<div class="hb-more">${more}</div></details>`
      );
    })
    .join("");
  return (
    `<section class="hb-fix" id="hb-fix" aria-live="polite"><header>${esc(T(lang, "Javítás alatt"))} <span class="n">${open}</span>` +
    `<small>${esc(T(lang, "a javító session dolgozik rajtuk"))}</small></header>${items}</section>`
  );
}

/** The toast after a mark: „javításra küldve”, with an undo for a few seconds. */
export function fixToast(lang: string, undo: { readonly id: string; readonly name: string; readonly also?: number } | null): string {
  if (!undo) return "";
  // owner 12-13: the other waiting plans that open on the same refused picture went with it (fixMark.markSharedHeroFollowers)
  const also = undo.also ? ` ${T(lang, "+ {n} további terv ugyanezzel a nyitóképpel", { n: String(undo.also) })}` : "";
  return (
    `<div class="hb-toast" role="status" data-hb-toast="8"><span>${esc(T(lang, "„{name}” javításra küldve", { name: undo.name }) + also)}</span><span class="t" data-hb-n>8 ${esc(T(lang, "mp"))}</span>` +
    `<form method="post" action="/jovahagyas/hibas/${esc(undo.id)}/vissza"><button>${esc(T(lang, "Visszavonás"))}</button></form></div>`
  );
}

/** The panel's script: open / close, the plan tab sets „Hol látod?”, the checks before sending, Esc, the undo countdown. */
export const MARK_SCRIPT = `<script>
(function(){
  var btn=document.querySelector('.aq-bug'), p=document.getElementById('hb-panel');
  function setOpen(on){ if(!p||!btn) return; p.hidden=!on; btn.setAttribute('aria-expanded', on?'true':'false');
    if(on){ var any=p.querySelector('input[name="cat"]:checked');
      if(!any){ var t=document.querySelector('.aq-tabs button.on[data-g="plan"]'), w='plan1';
        if(t){ if(t.getAttribute('data-mail')) w='letter'; else if(t!==document.querySelector('.aq-tabs button[data-g="plan"]')) w='plan2'; }
        var r=p.querySelector('input[name="w"][value="'+w+'"]'); if(r) r.checked=true; }
      var f=p.querySelector('input[name="cat"]'); if(f) f.focus({preventScroll:true}); p.scrollIntoView({block:'nearest'}); }
    else btn.focus(); }
  if(btn&&p){
    if(!p.hidden) btn.setAttribute('aria-expanded','true');
    btn.addEventListener('click',function(){ setOpen(p.hidden); });
    p.querySelectorAll('[data-hb-close]').forEach(function(b){ b.addEventListener('click',function(){ setOpen(false); }); });
    document.addEventListener('keydown',function(e){ if(e.key==='Escape' && !p.hidden) setOpen(false); });
    var box=p.querySelector('[data-err]'), texts=p.querySelector('[data-err-texts]'), sum=p.querySelector('[data-hb-sum]');
    function showErr(msg){ if(!box) return; box.hidden=!msg; var sp=box.querySelector('span'); if(sp) sp.textContent=msg||''; }
    function count(){ var n=p.querySelectorAll('input[name="cat"]:checked').length; if(sum) sum.textContent=n?(n+' '+(sum.getAttribute('data-unit')||'')).trim():''; }
    // the part's box clears its red as soon as it says something
    function clearBox(b){ b.classList.remove('bad'); var i=b.querySelector('input[type=text]'); if(i){ i.classList.remove('bad'); i.removeAttribute('aria-invalid'); } }
    p.addEventListener('change',function(e){ var b=e.target.closest('.hb-box'); if(b) clearBox(b); if(e.target.name==='cat') count(); showErr(''); });
    p.addEventListener('input',function(e){ var b=e.target.closest('.hb-box'); if(b && e.target.value.trim()) clearBox(b); });
    p.addEventListener('submit',function(e){
      var parts=[].slice.call(p.querySelectorAll('input[name="cat"]:checked')).map(function(x){ return x.value; });
      if(!parts.length){ e.preventDefault(); showErr(texts.getAttribute('data-none')); return; }
      var msgs=[], first=null;
      parts.forEach(function(k){ var b=p.querySelector('.hb-box[data-part="'+k+'"]'); if(!b) return;
        var line=b.querySelector('input[type=text]'), said=line && line.value.trim(), why=b.querySelector('input[name="r.'+k+'"]:checked');
        var need=b.getAttribute('data-need')==='1';
        if(need ? !said : (!why && !said)){ b.classList.add('bad'); if(line){ line.classList.add('bad'); line.setAttribute('aria-invalid','true'); if(!first) first=line; }
          msgs.push(need ? texts.getAttribute('data-other') : texts.getAttribute('data-reason').replace('{part}', b.querySelector('b').textContent)); } });
      if(msgs.length){ e.preventDefault(); showErr(msgs.join(' ')); if(first) first.focus(); return; }
      var s=p.querySelector('.hb-send'); var pg=document.querySelector('.aq-page'); if(pg) pg.classList.add('aq-going');
      document.querySelectorAll('.aq-act button, .hb-send').forEach(function(x){ x.disabled=true; });
      if(s){ s.classList.add('aq-run'); s.textContent=s.getAttribute('data-busy')||s.textContent; }
      var on=document.querySelector('.aq-list a.on'); if(on) on.classList.add('aq-gone');
    });
    count();
  }
  var t=document.querySelector('[data-hb-toast]');
  if(t){ var n=Number(t.getAttribute('data-hb-toast'))||8, c=t.querySelector('[data-hb-n]'), unit=c?c.textContent.replace(/^\\d+\\s*/,''):'';
    var iv=setInterval(function(){ n--; if(n<=0){ clearInterval(iv); t.remove(); return; } if(c) c.textContent=n+' '+unit; },1000); }
})();
</script>`;

/** The undo window the server allows (seconds) — re-exported for the route. */
export const UNDO_SECONDS = FIX_MARK_UNDO_SECONDS;
