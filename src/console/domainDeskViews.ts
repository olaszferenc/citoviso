// Domain-ügyintézés — the console desk of „connect an existing domain” (ADR-XXXX).
//
// The digital colleague (Neo, his own console account in his own Chrome) — or any operator —
// works the threads here: the list, one thread with its recognition data, the sealed login
// (opened on purpose, logged in the thread), the reply box (goes to the tenant by e-mail too),
// and the three moves: „Kérdés” (we wait for the tenant), „Beállítva” (the login is deleted,
// the machine measures and goes live), „Lezárás”.

import { esc, layout } from "./views.js";
import { T } from "../i18n/mail.js";
import { consoleLang } from "./i18nCtx.js";
import { threadText } from "../domains/ownDomainText.js";
import type { ConnectionRow, RevealedLogin, ThreadMessage } from "../domains/ownDomain.js";

function statusText(s: string): string {
  const lang = consoleLang();
  switch (s) {
    case "awaiting_access":
      return T(lang, "Belépésre vár");
    case "access_given":
      return T(lang, "Belépés megadva — rajtunk a sor");
    case "question":
      return T(lang, "Kérdeztünk — a vevőre vár");
    case "transfer_requested":
      return T(lang, "Átvételt kért — rajtunk a sor");
    case "verifying":
      return T(lang, "Beállítva — ellenőrzés (DNS, tanúsítvány)");
    case "live":
      return T(lang, "Él");
    case "cancelled":
      return T(lang, "Lezárva");
    default:
      return s;
  }
}

const fmt = (d: Date | null): string =>
  d ? new Intl.DateTimeFormat("hu-HU", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Budapest" }).format(new Date(d)) : "—";

const STYLE = `<style>
.dd-list{width:100%;border-collapse:collapse;font-size:.9rem}
.dd-list th,.dd-list td{padding:8px 10px;border-bottom:1px solid var(--citui-line);text-align:left;vertical-align:top}
.dd-list a{font-weight:600}
.dd-st{display:inline-block;font-size:.75rem;font-weight:700;padding:2px 8px;border-radius:var(--citui-radius-pill);background:var(--citui-surface-2)}
.dd-st.is-us{background:color-mix(in srgb,var(--citui-warn) 22%,transparent)}
.dd-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:16px;align-items:start}
@media (max-width:900px){.dd-grid{grid-template-columns:minmax(0,1fr)}}
.dd-card{border:1px solid var(--citui-line);border-radius:var(--citui-radius-sm);padding:14px;background:var(--citui-panel)}
.dd-card h3{margin:0 0 8px;font-size:1rem}
.dd-dl{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0;font-size:.9rem}
.dd-dl dt{color:var(--citui-muted)}.dd-dl dd{margin:0;overflow-wrap:anywhere}
.dd-thread{display:flex;flex-direction:column;gap:8px;max-height:520px;overflow:auto;margin-bottom:10px}
.dd-msg{border-radius:12px;padding:8px 11px;font-size:.88rem;max-width:92%;overflow-wrap:anywhere}
.dd-msg small{display:block;color:var(--citui-muted);font-size:.72rem}
.dd-msg.is-tenant{background:var(--citui-surface-2);align-self:flex-start}
.dd-msg.is-colleague{background:color-mix(in srgb,var(--citui-cyan-500) 14%,transparent);align-self:flex-end}
.dd-sys{align-self:center;font-size:.75rem;color:var(--citui-muted)}
.dd-form textarea{width:100%;box-sizing:border-box;font:inherit;padding:8px 10px;border:1px solid var(--citui-line-strong);border-radius:10px}
.dd-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.dd-secret{font-family:ui-monospace,monospace;background:var(--citui-surface-2);padding:10px;border-radius:10px;white-space:pre-wrap;overflow-wrap:anywhere}
.dd-note{font-size:.82rem;color:var(--citui-muted)}
</style>`;

export function domainDeskListPage(rows: readonly ConnectionRow[]): string {
  const lang = consoleLang();
  const us = new Set(["access_given", "transfer_requested"]);
  const body =
    STYLE +
    `<h1>${T(lang, "Domain-ügyintézés")}</h1>` +
    `<p class="dd-note">${T(lang, "Meglévő domainek átkötése. Az átkötést Neo viszi; a „rajtunk a sor” állapotú szálakhoz a vevő adott valamit.")}</p>` +
    (rows.length
      ? `<table class="dd-list"><thead><tr><th>${T(lang, "Domain")}</th><th>${T(lang, "Állapot")}</th><th>${T(lang, "Kezeli")}</th><th>${T(lang, "Indult")}</th></tr></thead><tbody>` +
        rows
          .map(
            (r) =>
              `<tr><td><a href="/domain-desk/${esc(r.id)}">${esc(r.domain)}</a></td>` +
              `<td><span class="dd-st${us.has(r.status) ? " is-us" : ""}">${esc(statusText(r.status))}</span></td>` +
              `<td>${esc(r.provider ?? "—")}</td><td>${esc(fmt(r.createdAt))}</td></tr>`,
          )
          .join("") +
        `</tbody></table>`
      : `<p>${T(lang, "Még nincs átkötés.")}</p>`);
  return layout(T(lang, "Domain-ügyintézés"), body, { active: "/domains" });
}

export function domainDeskDetailPage(
  c: ConnectionRow,
  thread: readonly ThreadMessage[],
  extra: { readonly nameservers: readonly string[]; readonly targetIp?: string; readonly secret?: RevealedLogin | null; readonly notice?: string | null },
): string {
  const lang = consoleLang();
  const open = !["live", "cancelled", "verifying"].includes(c.status);
  const tr = (hu: string, vars?: Record<string, string>) => T(lang, hu, vars);
  const who = (a: string) => (a === "tenant" ? T(lang, "Vevő") : T(lang, "Mi"));
  const secret = extra.secret
    ? `<div class="dd-card"><h3>${T(lang, "Belépés (csak most látszik)")}</h3><div class="dd-secret">` +
      `${esc(T(lang, "Felhasználó"))}: ${esc(extra.secret.user || "—")}\n${esc(T(lang, "Jelszó"))}: ${esc(extra.secret.password || "—")}` +
      (extra.secret.note ? `\n${esc(T(lang, "Megjegyzés"))}: ${esc(extra.secret.note)}` : "") +
      (extra.secret.code ? `\n${esc(T(lang, "Kód"))}: ${esc(extra.secret.code)}` : "") +
      `</div><p class="dd-note">${T(lang, "Ne írd le, ne másold üzenetbe vagy naplóba. A „Beállítva” gomb törli.")}</p></div>`
    : "";
  const body =
    STYLE +
    `<p><a href="/domain-desk">← ${T(lang, "Domain-ügyintézés")}</a></p>` +
    `<h1>${esc(c.domain)} <span class="dd-st">${esc(statusText(c.status))}</span></h1>` +
    (extra.notice ? `<p class="dd-note"><b>${esc(extra.notice)}</b></p>` : "") +
    `<div class="dd-grid"><div>` +
    `<div class="dd-card"><h3>${T(lang, "Felismerés")}</h3><dl class="dd-dl">` +
    `<dt>${T(lang, "Kezeli")}</dt><dd>${esc(c.provider ?? "—")}</dd>` +
    `<dt>${T(lang, "Névszerverek")}</dt><dd>${esc(extra.nameservers.join(", ") || "—")}</dd>` +
    `<dt>${T(lang, "Levelezés")}</dt><dd>${esc(c.mail ?? T(lang, "nincs"))}</dd>` +
    `<dt>${T(lang, "Régi honlap")}</dt><dd>${c.hadSite ? T(lang, "van") : T(lang, "nincs")}</dd>` +
    `<dt>${T(lang, "Platform-cím")}</dt><dd>${esc(c.platformHost ?? "—")}</dd>` +
    `<dt>${T(lang, "Belépés")}</dt><dd>${c.hasLogin ? T(lang, "megadva (titkosítva)") : c.credClearedAt ? T(lang, "törölve") : T(lang, "nincs")}${c.hasCode ? " · " + T(lang, "kód vár") : ""}</dd>` +
    `<dt>${T(lang, "A szerverünk címe (A-rekord)")}</dt><dd><b>${esc(extra.targetIp || T(lang, "nincs beállítva (DOMAIN_TARGET_IP)"))}</b></dd>` +
    `<dt>${T(lang, "DNS ide mutat")}</dt><dd>${esc(fmt(c.dnsOkAt))}</dd>` +
    `</dl>` +
    `<p class="dd-note">${T(lang, "A feladat: a szolgáltatónál a „@” (gyökér) és a „www” A-rekordját a szerverünk címére állítani (AAAA-t törölni, ha van). Az MX és minden más rekord MARAD.")}</p></div>` +
    secret +
    (open && (c.hasLogin || c.hasCode) && !extra.secret
      ? `<form method="POST" action="/domain-desk/${esc(c.id)}/reveal"><button class="citui-btn" type="submit">${T(lang, "Belépés megnyitása")}</button></form>`
      : "") +
    (open
      ? `<div class="dd-acts">` +
        `<form method="POST" action="/domain-desk/${esc(c.id)}/configured"><button class="citui-btn citui-btn--primary" type="submit">${T(lang, "Beállítva — ellenőrzés indulhat")}</button></form>` +
        `<form method="POST" action="/domain-desk/${esc(c.id)}/cancel" onsubmit="return confirm('${esc(T(lang, "Biztosan lezárod élesítés nélkül?"))}')">` +
        `<input type="hidden" name="reason" value=""><button class="citui-btn" type="submit">${T(lang, "Lezárás")}</button></form></div>`
      : "") +
    `</div><div class="dd-card"><h3>${T(lang, "Szál")}</h3><div class="dd-thread">` +
    thread
      .map((m) =>
        m.author === "system"
          ? `<div class="dd-sys">${esc(threadText(m.body, tr))} · ${esc(fmt(m.at))}</div>`
          : `<div class="dd-msg is-${m.author}"><small>${esc(who(m.author))} · ${esc(fmt(m.at))}${m.via === "email" ? " · e-mail" : ""}</small>${esc(threadText(m.body, tr)).replace(/\n/g, "<br>")}</div>`,
      )
      .join("") +
    `</div>` +
    (c.status !== "cancelled"
      ? `<form class="dd-form" method="POST" action="/domain-desk/${esc(c.id)}/say">` +
        `<textarea name="text" rows="4" required placeholder="${esc(T(lang, "Üzenet a vevőnek — a vevő nyelvén; a felületen és e-mailben is megkapja"))}"></textarea>` +
        `<div class="dd-acts"><button class="citui-btn" name="ask" value="0" type="submit">${T(lang, "Küldés")}</button>` +
        `<button class="citui-btn" name="ask" value="1" type="submit">${T(lang, "Küldés kérdésként (a vevőre várunk)")}</button></div></form>`
      : "") +
    `</div></div>`;
  return layout(T(lang, "Domain-ügyintézés"), body, { active: "/domains" });
}
