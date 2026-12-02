// The „Hibás” mark on the approval page (approved plan assets/design-refs/console/hibas-jeloles, variant A — the panel
// opens under the decision row and pushes the plan down): the third button, its panel, the undo toast and the
// „Javítás alatt” list under the lead list. The data and the loop: src/outreach/fixMark.ts.

import { esc } from "./views.js";
import { T } from "../i18n/mail.js";
import { ic } from "../ui/icons.js";
import { FIX_CATEGORIES, FIX_MARK_UNDO_SECONDS, type FixMarkCategory, type FixMarkView } from "../outreach/fixMark.js";

/**
 * The registry's Hungarian labels, hints and tags through T() — written out literally so the catalog harvests them
 * (a T(lang, variable) is invisible to scripts/extract-i18n.mts). A string missing here falls back to Hungarian.
 */
function fixTexts(lang: string): Record<string, string> {
  return {
    "Rossz főkép": T(lang, "Rossz főkép"),
    "Rossz / idegen képek": T(lang, "Rossz / idegen képek"),
    "Nem ez a szállás": T(lang, "Nem ez a szállás"),
    "Rossz e-mail / kontakt": T(lang, "Rossz e-mail / kontakt"),
    "Hibás név / cím / adat": T(lang, "Hibás név / cím / adat"),
    "Kitalált vagy hibás szöveg": T(lang, "Kitalált vagy hibás szöveg"),
    "Rossz nyelv / ország": T(lang, "Rossz nyelv / ország"),
    "Megjelenés / elrendezés hibás": T(lang, "Megjelenés / elrendezés hibás"),
    Egyéb: T(lang, "Egyéb"),
    "A terv nyitóképe. Mi a baj vele?": T(lang, "A terv nyitóképe. Mi a baj vele?"),
    "Kattints a rossz képekre (nem kötelező).": T(lang, "Kattints a rossz képekre (nem kötelező)."),
    "A lead nem azonos azzal a szállással, amiről a terv szól.": T(lang, "A lead nem azonos azzal a szállással, amiről a terv szól."),
    "Kattints a rossz címre.": T(lang, "Kattints a rossz címre."),
    "Melyik adat hibás?": T(lang, "Melyik adat hibás?"),
    "Másold ide a hibás mondatot (nem kötelező).": T(lang, "Másold ide a hibás mondatot (nem kötelező)."),
    "Írd le röviden, mi a hiba (kötelező).": T(lang, "Írd le röviden, mi a hiba (kötelező)."),
    "felirat / tábla": T(lang, "felirat / tábla"),
    "nem a szállás": T(lang, "nem a szállás"),
    "ember / arc": T(lang, "ember / arc"),
    "homályos, sötét": T(lang, "homályos, sötét"),
    "rossz kivágás": T(lang, "rossz kivágás"),
    "más szállásé": T(lang, "más szállásé"),
    "nem ide való (étel, logó, térkép)": T(lang, "nem ide való (étel, logó, térkép)"),
    "portál-vízjel": T(lang, "portál-vízjel"),
    ismétlődik: T(lang, "ismétlődik"),
    "másik szállás": T(lang, "másik szállás"),
    "nem szállás (étterem, hivatal…)": T(lang, "nem szállás (étterem, hivatal…)"),
    megszűnt: T(lang, "megszűnt"),
    "csak településnév": T(lang, "csak településnév"),
    "portál / hivatali cím": T(lang, "portál / hivatali cím"),
    "másik szállásé": T(lang, "másik szállásé"),
    "elírt cím": T(lang, "elírt cím"),
    név: T(lang, "név"),
    település: T(lang, "település"),
    cím: T(lang, "cím"),
    telefon: T(lang, "telefon"),
    "szolgáltatás / jellemző": T(lang, "szolgáltatás / jellemző"),
    "kitalált tény": T(lang, "kitalált tény"),
    "túlzó állítás": T(lang, "túlzó állítás"),
    "helyesírás / nyelvtan": T(lang, "helyesírás / nyelvtan"),
    "rossz nyelv": T(lang, "rossz nyelv"),
    "rossz ország / pénznem": T(lang, "rossz ország / pénznem"),
    "mobilon szétesik": T(lang, "mobilon szétesik"),
    "üres vagy félkész szakasz": T(lang, "üres vagy félkész szakasz"),
    "olvashatatlan szöveg": T(lang, "olvashatatlan szöveg"),
    "csúnya / régimódi": T(lang, "csúnya / régimódi"),
  };
}

export function fixCategoryLabel(lang: string, k: string): string {
  const d = FIX_CATEGORIES.find((c) => c.k === k);
  return d ? (fixTexts(lang)[d.label] ?? d.label) : k;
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
.hb-where,.hb-cats,.hb-tags{display:flex;gap:6px;flex-wrap:wrap}
.hb-panel input.hb-cb{position:absolute;opacity:0;width:1px;height:1px;pointer-events:none}
.hb-where label,.hb-tags label{font-size:.78rem;border:1px solid var(--citui-line-strong);background:var(--citui-white);color:var(--citui-ink);border-radius:var(--citui-radius-pill);padding:3px 10px;cursor:pointer;user-select:none}
.hb-where input:checked+label{background:var(--citui-ink);color:var(--citui-white);border-color:var(--citui-ink)}
.hb-tags input:checked+label{background:color-mix(in srgb,var(--citui-warn) 22%,var(--citui-white));border-color:var(--citui-warn-ink);color:var(--citui-warn-ink);font-weight:700}
.hb-cats label{font-size:.84rem;font-weight:600;border:1px solid var(--citui-line-strong);background:var(--citui-white);color:var(--citui-ink);border-radius:var(--citui-radius-sm);padding:7px 11px;cursor:pointer;display:inline-flex;gap:6px;align-items:center;user-select:none}
.hb-cats .bx{width:14px;height:14px;border:1.6px solid var(--citui-line-strong);border-radius:4px;display:inline-grid;place-items:center;flex:none}
.hb-cats .bx svg{display:none}
.hb-cats input:checked+label{border-color:var(--citui-warn-ink);background:color-mix(in srgb,var(--citui-warn) 14%,var(--citui-white));color:var(--citui-warn-ink)}
.hb-cats input:checked+label .bx{background:var(--citui-warn-ink);border-color:var(--citui-warn-ink);color:var(--citui-white)}
.hb-cats input:checked+label .bx svg{display:block}
.hb-panel input.hb-cb:focus-visible+label{outline:2px solid var(--citui-cyan-500);outline-offset:2px}
.hb-dets{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.hb-det{display:none;border:1px solid var(--citui-line);border-left:3px solid var(--citui-warn-ink);border-radius:var(--citui-radius-sm);padding:8px 10px;background:color-mix(in srgb,var(--citui-warn) 4%,var(--citui-white))}
.hb-det>b{display:block;font-size:.86rem;margin-bottom:5px}
.hb-det small{display:block;font-size:.76rem;color:var(--citui-muted);margin:0 0 5px;line-height:1.4}
.hb-det input[type=text],.hb-free textarea{width:100%;box-sizing:border-box;font:inherit;font-size:.84rem;padding:6px 10px;border:1px solid var(--citui-line-strong);border-radius:var(--citui-radius-sm);background:var(--citui-field);color:var(--citui-ink);margin-top:6px}
.hb-det input.bad{border-color:var(--citui-bad-ink);box-shadow:0 0 0 2px color-mix(in srgb,var(--citui-bad-ink) 20%,transparent)}
.hb-thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px;margin-top:2px}
.hb-thumbs label{position:relative;display:block;border:2px solid transparent;border-radius:var(--citui-radius-sm);overflow:hidden;cursor:pointer;background:var(--citui-surface-2);aspect-ratio:4/3}
.hb-thumbs img{width:100%;height:100%;object-fit:cover;display:block}
.hb-thumbs span{position:absolute;left:4px;bottom:4px;font-size:.66rem;font-weight:700;background:color-mix(in srgb,var(--citui-navy-900) 75%,transparent);color:var(--citui-white);padding:1px 6px;border-radius:var(--citui-radius-pill)}
.hb-thumbs i{display:none;position:absolute;top:4px;right:4px;z-index:1;width:20px;height:20px;border-radius:50%;background:var(--citui-bad-ink);color:var(--citui-white);place-items:center}
.hb-thumbs input:checked+label{border-color:var(--citui-bad-ink)}
.hb-thumbs input:checked+label::after{content:"";position:absolute;inset:0;background:color-mix(in srgb,var(--citui-bad-ink) 28%,transparent)}
.hb-thumbs input:checked+label i{display:grid}
.hb-mail{display:inline-flex;gap:6px;align-items:center;font-size:.82rem;font-weight:600;padding:4px 10px;border-radius:var(--citui-radius-pill);border:1px solid var(--citui-line-strong);background:var(--citui-white);color:var(--citui-ink);cursor:pointer}
.hb-det input:checked+label.hb-mail{border-color:var(--citui-bad-ink);color:var(--citui-bad-ink);text-decoration:line-through}
.hb-free{margin-top:10px}
.hb-free textarea{min-height:54px;resize:vertical}
.hb-err{display:flex;gap:6px;align-items:flex-start;margin-top:10px;padding:7px 10px;border-radius:var(--citui-radius-sm);background:color-mix(in srgb,var(--citui-bad-ink) 8%,var(--citui-white));border:1px solid color-mix(in srgb,var(--citui-bad-ink) 40%,var(--citui-white));color:var(--citui-bad-ink);font-size:.84rem;font-weight:600}
.hb-foot{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px}
.aq .aq-btn.hb-send{background:var(--citui-warn-ink);color:var(--citui-white);border:1px solid var(--citui-warn-ink)}
.hb-cancel{font:inherit;font-size:.86rem;background:none;border:0;color:var(--citui-link-ink);cursor:pointer;text-decoration:underline}
.hb-sum{font-size:.78rem;color:var(--citui-muted)}
.hb-how{font-size:.76rem;color:var(--citui-muted);line-height:1.45;margin:10px 0 0;border-top:1px dashed var(--citui-line);padding-top:8px}
${FIX_CATEGORIES.map((c) => `.hb-panel:has(input[name="cat"][value="${c.k}"]:checked) .hb-det[data-det="${c.k}"]{display:block}`).join("\n")}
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
@container (max-width:900px){.aq-main>.hb-panel{order:-3}.aq-bar>.aq-bug{flex:1 1 0;width:auto}.aq-side{position:static}.aq-side:has(.hb-fix) .aq-list{max-height:320px;min-height:0}.hb-fix{max-height:none}.hb-cats label{font-size:.8rem;padding:7px 9px}}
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

/**
 * The panel under the decision row (hidden until „Hibás”): a plain form, so the categories, tags, faulty elements and
 * notes post as fields (fixMark.fixMarkFromForm). The page's filter rides along like on the decision forms.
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
  const where = WHERE.map(
    ([v, l], i) => `<input class="hb-cb" type="radio" name="w" id="hb-w-${v}" value="${v}"${i === 0 ? " checked" : ""}><label for="hb-w-${v}">${esc(T(lang, l))}</label>`,
  ).join("");
  const cats = FIX_CATEGORIES.map(
    (c) => `<input class="hb-cb" type="checkbox" name="cat" id="hb-c-${c.k}" value="${c.k}"><label for="hb-c-${c.k}"><span class="bx">${ic("check", 11)}</span>${esc(tr(c.label))}</label>`,
  ).join("");
  const thumb = (k: string, url: string, i: number, label: string, on: boolean): string =>
    `<input class="hb-cb" type="checkbox" name="i.${k}" id="hb-i-${k}-${i}" value="${esc(url)}"${on ? " checked" : ""}><label for="hb-i-${k}-${i}"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(url)}"><span>${esc(label)}</span><i>${ic("close", 12)}</i></label>`;
  const dets = FIX_CATEGORIES.map((c) => {
    let items = "";
    if (c.items === "hero" && photos.hero) items = `<div class="hb-thumbs">${thumb(c.k, photos.hero, 0, T(lang, "főkép"), true)}</div>`;
    if (c.items === "photos" && photos.photos.length)
      items = `<div class="hb-thumbs">${photos.photos.map((u, i) => thumb(c.k, u, i, u === photos.hero ? T(lang, "főkép") : `${i + 1}.`, false)).join("")}</div>`;
    if (c.items === "email" && lead.email)
      items = `<input class="hb-cb" type="checkbox" name="i.${c.k}" id="hb-i-${c.k}" value="email" checked><label class="hb-mail" for="hb-i-${c.k}">${ic("mail", 12)}${esc(lead.email)}</label>`;
    const tags = c.tags.length
      ? `<div class="hb-tags" style="margin-top:6px">${c.tags
          .map((t, i) => `<input class="hb-cb" type="checkbox" name="t.${c.k}" id="hb-t-${c.k}-${i}" value="${esc(t)}"><label for="hb-t-${c.k}-${i}">${esc(tr(t))}</label>`)
          .join("")}</div>`
      : "";
    const ph = c.needsNote ? T(lang, "Mi a hiba? (kötelező)") : T(lang, "Rövid megjegyzés (nem kötelező)");
    const bad = err === "other" && c.needsNote ? ' class="bad" aria-invalid="true"' : "";
    return `<div class="hb-det" data-det="${c.k}"><b>${esc(tr(c.label))}</b>${c.hint ? `<small>${esc(tr(c.hint))}</small>` : ""}${items}${tags}<input type="text" name="n.${c.k}" maxlength="300" placeholder="${esc(ph)}"${bad}></div>`;
  }).join("");
  const errNone = T(lang, "Jelölj meg legalább egy hiba-kategóriát.");
  const errOther = T(lang, "Az „Egyéb” kategóriához írd le röviden, mi a hiba.");
  const errBox = (k: string, text: string): string =>
    `<div class="hb-err" role="alert" data-err="${k}"${err === k ? "" : " hidden"}>${ic("alert", 14)}<span>${esc(text)}</span></div>`;
  return (
    `<form class="hb-panel" id="hb-panel" method="post" action="/jovahagyas/${esc(lead.leadId)}/hibas"${err ? "" : " hidden"} aria-label="${esc(T(lang, "Hibás jelölés"))}" novalidate>` +
    `<input type="hidden" name="cc" value="${esc(filter.cc)}"><input type="hidden" name="site" value="${esc(filter.site)}"><input type="hidden" name="q" value="${esc(filter.q)}">` +
    `<div class="hb-ph"><h3>${esc(T(lang, "Mi a hiba?"))}</h3><button type="button" class="hb-x" data-hb-close>${ic("close", 12)}${esc(T(lang, "Bezár"))}</button></div>` +
    `<div class="hb-lead">${esc(lead.name)}${lead.city ? ` · ${esc(lead.city)}` : ""} — ${esc(T(lang, "jelöld meg kattintással, több is lehet."))}</div>` +
    `<div class="hb-h4">${esc(T(lang, "Hol látod?"))}</div><div class="hb-where">${where}</div>` +
    `<div class="hb-h4">${esc(T(lang, "Hiba-kategória"))}</div><div class="hb-cats" role="group" aria-label="${esc(T(lang, "Hiba-kategória"))}">${cats}</div>` +
    `<div class="hb-dets">${dets}</div>` +
    `<div class="hb-free"><div class="hb-h4">${esc(T(lang, "Bármi más (nem kötelező)"))}</div><textarea name="free" maxlength="2000" placeholder="${esc(T(lang, "Pl. mit vártál volna helyette"))}"></textarea></div>` +
    errBox("none", errNone) +
    errBox("other", errOther) +
    `<div class="hb-foot"><button class="aq-btn hb-send" data-busy="${esc(T(lang, "Mentés…"))}">${esc(T(lang, "Javításra küldöm"))}</button>` +
    `<button type="button" class="hb-cancel" data-hb-close>${esc(T(lang, "Mégse"))}</button></div>` +
    `<p class="hb-how">${esc(T(lang, "A jelölés a javító sessionhöz megy. Ő általános szabályt ír belőle (nem csak ezt a leadet javítja), utána a lead újragenerálva visszakerül ide jóváhagyásra. Ha szerinte nem szabály-hiba, hanem kizárás (pl. nem szállás), a lead a megfelelő helyre kerül."))}</p>` +
    `</form>`
  );
}

/** The „Javítva” band of a lead back from the fixer (in the lead's head). */
export function fixedBand(lang: string, f: { readonly categories: readonly FixMarkCategory[]; readonly rule: string | null }): string {
  const cats = f.categories.map((c) => fixCategoryLabel(lang, c.k)).join(", ");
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
          return `<div><b>${esc(fixCategoryLabel(lang, c.k))}</b>${tags ? `: ${esc(tags)}` : ""}${pics ? ` · ${esc(T(lang, "{n} kép megjelölve", { n: pics }))}` : ""}${c.items.includes("email") ? ` · ${esc(T(lang, "a cím megjelölve"))}` : ""}${c.note ? ` — „${esc(c.note)}”` : ""}</div>`;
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
        `<div class="cats">${esc(m.categories.map((c) => fixCategoryLabel(lang, c.k)).join(" · "))}</div>` +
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
export function fixToast(lang: string, undo: { readonly id: string; readonly name: string } | null): string {
  if (!undo) return "";
  return (
    `<div class="hb-toast" role="status" data-hb-toast="8"><span>${esc(T(lang, "„{name}” javításra küldve", { name: undo.name }))}</span><span class="t" data-hb-n>8 ${esc(T(lang, "mp"))}</span>` +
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
    function showErr(k){ p.querySelectorAll('[data-err]').forEach(function(x){ x.hidden=x.getAttribute('data-err')!==k; }); }
    p.addEventListener('change',function(e){
      if(e.target.name==='cat' && p.querySelector('input[name="cat"]:checked')){ var n=p.querySelector('[data-err="none"]'); if(n) n.hidden=true; }
    });
    p.addEventListener('input',function(e){
      if(e.target.name==='n.other' && e.target.value.trim()){ e.target.classList.remove('bad'); e.target.removeAttribute('aria-invalid'); var o=p.querySelector('[data-err="other"]'); if(o) o.hidden=true; }
    });
    p.addEventListener('submit',function(e){
      if(!p.querySelector('input[name="cat"]:checked')){ e.preventDefault(); showErr('none'); return; }
      var other=p.querySelector('input[name="cat"][value="other"]:checked'), note=p.querySelector('input[name="n.other"]');
      if(other && note && !note.value.trim()){ e.preventDefault(); showErr('other'); note.classList.add('bad'); note.setAttribute('aria-invalid','true'); note.focus(); return; }
      var s=p.querySelector('.hb-send'); var pg=document.querySelector('.aq-page'); if(pg) pg.classList.add('aq-going');
      document.querySelectorAll('.aq-act button, .hb-send').forEach(function(x){ x.disabled=true; });
      if(s){ s.classList.add('aq-run'); s.textContent=s.getAttribute('data-busy')||s.textContent; }
      var on=document.querySelector('.aq-list a.on'); if(on) on.classList.add('aq-gone');
    });
  }
  var t=document.querySelector('[data-hb-toast]');
  if(t){ var n=Number(t.getAttribute('data-hb-toast'))||8, c=t.querySelector('[data-hb-n]'), unit=c?c.textContent.replace(/^\\d+\\s*/,''):'';
    var iv=setInterval(function(){ n--; if(n<=0){ clearInterval(iv); t.remove(); return; } if(c) c.textContent=n+' '+unit; },1000); }
})();
</script>`;

/** The undo window the server allows (seconds) — re-exported for the route. */
export const UNDO_SECONDS = FIX_MARK_UNDO_SECONDS;
