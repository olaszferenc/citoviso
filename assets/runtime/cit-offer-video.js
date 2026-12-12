/* cit-offer-video.js — the „Mit kap?” animated offer video on the lead's plan page (ADR-0605).
 *
 * Frozen design: assets/design-refs/console/ajanlat-video/ (owner-approved 2026-12-11). The story
 * is the owner's own (12-10): the guest finds the place on Booking by searching the TOWN, likes it,
 * opens a new tab, searches „<name> <town>”, finds the lead's OWN site, books there; the calendar
 * closes the nights on the portals too and the other way round; the commission stays; „Próbálja ki!”.
 *
 * Everything shown is THIS plan's own data — no AI, no per-lead render, zero token cost:
 *   name / town / suggested domain / opener screenshot url   ← CFG.offerVideo (server, configurator.ts)
 *   photos                                                    ← the plan's own <img>s on this page
 *   the booking calendar                                      ← a live CLONE of this page's .cit-book month
 *   sample price + currency                                   ← the booking slot's data-cit-currency
 *
 * Measurement (owner 12-11: „hányan nézik végig, mikor zárják be, hol zárják be”): every step goes
 * into the page's existing mock_event stream through the configurator's track() — video_open,
 * video_scene, video_end, video_close, video_pause, video_seek, video_replay, video_sound, video_cta.
 * An opted-out visitor (?sajat=1) has no CFG.track, so nothing is sent (ADR-0327).
 *
 * Wiring: cit-configurator.js sets window.CIT_VIDEO_HOST (track, tr, trn, openOrder, openLaunch,
 * cfg, trialDays) and calls CitOfferVideo.init() — whichever of the two scripts runs first.
 */
var CitOfferVideo = (function () {
  "use strict";

  var H = null; // the configurator bridge
  var inited = false;

  /** Mirror of cit-runtime.js DEMO_SAMPLE (the booking widget's sample nightly price per currency). */
  var DEMO_SAMPLE = { HUF: 24000, EUR: 60, CZK: 1500, PLN: 260, RON: 300, BGN: 120 };
  var NIGHTS = 3;
  var COMMISSION = 0.15; // Booking's usual base commission
  var PER_YEAR = 30;
  var SPEED = 1.5;

  function tr(s) { return H && H.tr ? H.tr(s) : s; }
  function trn(s, n) { return (H && H.trn ? H.trn(s, n) : s).replace("{n}", String(n)); }
  function track(type, payload) { try { if (H && H.track) H.track(type, payload || {}); } catch (e) { /* never break the page */ } }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function lang() { return document.documentElement.lang || "hu"; }
  function money(n, ccy) {
    var M = window.CitMoney;
    if (M && M.formatMoney) return M.formatMoney(n, ccy, lang());
    return String(Math.round(n)) + " " + ccy;
  }
  function slug(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function dayLabel(iso, opts) {
    try {
      return new Date(iso + "T00:00:00Z").toLocaleDateString(lang(), Object.assign({ timeZone: "UTC" }, opts));
    } catch (e) {
      return iso;
    }
  }

  // ── data off the page ──────────────────────────────────────────────────────────────────────────
  /** The plan's own photos: big <img>s outside our own overlays, in page order, de-duplicated. */
  function pagePhotos() {
    var out = [];
    var seen = {};
    var imgs = document.querySelectorAll("img");
    for (var i = 0; i < imgs.length && out.length < 8; i++) {
      var im = imgs[i];
      if (im.closest && im.closest(".cit-pbar, .cit-cfg, .cit-ask, [data-cit-configurator], #cit-booking")) continue;
      var src = im.currentSrc || im.src || "";
      if (!src || /^data:/.test(src) || /\.svg(\?|$)/.test(src)) continue;
      // a picture that failed to load (an expired portal link) is no picture: grey is worse than none
      if (im.complete && !im.naturalWidth) continue;
      var w = im.naturalWidth || im.width || 0;
      if (w && w < 300) continue;
      if (seen[src]) continue;
      seen[src] = true;
      out.push(src);
    }
    return out;
  }

  /** The booking widget's month elements, its currency and a free 6-day run (two portal nights,
   *  then our guest's three nights and the departure) — null when the page has no booking calendar. */
  function bookingData() {
    var months = document.querySelectorAll("#cit-booking .cit-book__month, .cit-book .cit-book__month");
    if (!months.length) return null;
    var slot = document.querySelector("[data-cit-currency]");
    var ccy = ((slot && slot.getAttribute("data-cit-currency")) || "HUF").toUpperCase();
    function run(strict) {
      for (var m = 0; m < months.length; m++) {
        var days = months[m].querySelectorAll("button.cit-book__day[data-day]");
        for (var i = 0; i + 6 < days.length; i++) {
          var ok = true;
          for (var k = 0; k < 7; k++) {
            var d = days[i + k];
            var off = d.disabled && !/cit-book__day--busy/.test(d.className);
            if (off || (strict && k < 6 && /cit-book__day--busy/.test(d.className))) { ok = false; break; }
          }
          if (ok) return { month: months[m], start: i };
        }
      }
      return null;
    }
    var r = run(true) || run(false);
    if (!r) return null;
    var btns = r.month.querySelectorAll("button.cit-book__day[data-day]");
    var iso = [];
    for (var j = 0; j < 7; j++) iso.push(btns[r.start + j].getAttribute("data-day"));
    return { month: r.month, iso: iso, ccy: ccy, night: DEMO_SAMPLE[ccy] || DEMO_SAMPLE.EUR };
  }

  /** The page's own booking-widget style rules, so the cloned calendar looks exactly like the plan's. */
  function bookingCss() {
    var out = [];
    function walk(rules) {
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        var txt = r.cssText || "";
        if (txt.indexOf("cit-book") >= 0) out.push(txt);
      }
    }
    for (var s = 0; s < document.styleSheets.length; s++) {
      try {
        walk(document.styleSheets[s].cssRules || []);
      } catch (e) {
        /* a cross-origin sheet cannot be read — skip it */
      }
    }
    return out.join("\n");
  }

  // ── styles (inside the shadow root; the page cannot touch them, they cannot touch the page) ────
  // Third-party look-alikes (Booking blue, Google grey) are the portals' own colours, not ours.
  var CSS = [
    ":host{all:initial}",
    ".vroot{--cv-ink:#0f1720;--cv-ink2:#46525e;--cv-acc:#e07a12;--cv-cyan:#1fb8cf;--cv-bk:#003b95;--cv-bk2:#006ce4;--cv-ok:#1c9d5b;",
    "  position:fixed;inset:0;z-index:2147483600;container-type:inline-size;container-name:dev;display:none;",
    "  font-family:system-ui,-apple-system,\"Segoe UI\",Roboto,sans-serif;color:var(--cv-ink);-webkit-text-size-adjust:100%}",
    ".vroot.on{display:block}",
    "*{box-sizing:border-box}",
    ".ovl{position:absolute;inset:0;background:rgba(8,14,20,.72);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}",
    ".pwrap{position:absolute;left:50%;top:50%;width:var(--W);height:var(--H);transform:translate(-50%,-50%) scale(var(--s));transform-origin:center}",
    ".pslot{width:100%;height:100%}",
    ".x{position:absolute;top:-14px;right:-14px;z-index:9;width:36px;height:36px;border-radius:50%;border:0;background:#fff;color:#0f1720;",
    "   font-size:20px;line-height:1;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.3)}",
    ".player{position:relative;width:100%;height:100%;background:#1d2631;border-radius:18px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.35);user-select:none;-webkit-user-select:none}",
    "@container dev (max-width:600px){.x{left:10px;right:auto;top:14px;width:34px;height:34px;font-size:18px}.bkr .th{flex-basis:72px;height:54px}}",
    ".segs{position:absolute;top:4px;left:12px;right:12px;z-index:6;display:flex;gap:4px;padding:6px 0;cursor:pointer}",
    ".segs span{flex:1;height:5px;border-radius:3px;background:rgba(255,255,255,.22);overflow:hidden}",
    ".segs:hover span{height:8px;margin-top:-1.5px}",
    ".segs span i{display:block;height:100%;width:0;background:#fff}",
    ".cap{position:absolute;left:0;right:0;bottom:0;z-index:6;padding:12px 20px 16px;background:#fff;text-align:center}",
    ".cap .k{display:inline-block;font-size:12px;font-weight:700;letter-spacing:.12em;color:var(--cv-acc);text-transform:uppercase}",
    ".cap .t{font-size:24px;font-weight:800;line-height:1.2;margin-top:2px}",
    ".study{position:absolute;left:20px;right:20px;bottom:16px;display:flex;align-items:center;gap:14px;background:#0d1a24;color:#fff;border-radius:12px;padding:12px 16px;",
    "  box-shadow:0 10px 30px rgba(0,0,0,.25);opacity:0;transform:translateY(12px);transition:all .5s}",
    ".study.on{opacity:1;transform:none}",
    ".study b{font-size:34px;line-height:1;color:#ffb35c;flex:none}",
    ".study span{font-size:14px;line-height:1.35}",
    "@container dev (max-width:600px){.study{left:10px;right:10px;bottom:10px;padding:10px 12px;gap:10px}.study b{font-size:26px}.study span{font-size:12.5px}}",
    ".ctl{position:absolute;right:12px;top:22px;z-index:7;display:flex;gap:6px}",
    ".ctl button{width:34px;height:34px;border-radius:50%;border:0;background:rgba(255,255,255,.9);cursor:pointer;display:grid;place-items:center;padding:0}",
    ".ctl button.off{background:rgba(255,255,255,.6);animation:sndp 1.6s ease-in-out 3}",
    "@keyframes sndp{50%{box-shadow:0 0 0 6px rgba(255,255,255,.25)}}",
    ".ctl svg{width:14px;height:14px}",
    ".sndhint{display:none;align-self:center;background:#fff;color:#0f1720;font-size:12px;font-weight:700;border-radius:999px;padding:8px 12px;text-decoration:none;white-space:nowrap}",
    ".sndhint.on{display:inline-block}",
    ".scene{position:absolute;inset:0;padding:44px 24px 96px;display:flex;align-items:center;justify-content:center;opacity:0;transform:scale(.98);transition:opacity .5s,transform .5s;pointer-events:none}",
    ".scene.on{opacity:1;transform:none}",
    ".cur{position:absolute;z-index:8;width:22px;height:22px;left:50%;top:50%;transition:left 1.2s cubic-bezier(.5,0,.2,1),top 1.2s cubic-bezier(.5,0,.2,1),opacity .3s;opacity:0;pointer-events:none}",
    ".cur.on{opacity:1}",
    ".cur svg{width:22px;height:22px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))}",
    ".cur.tap::after{content:\"\";position:absolute;left:-10px;top:-10px;width:40px;height:40px;border-radius:50%;border:3px solid var(--cv-acc);animation:tap .5s ease-out}",
    "@keyframes tap{from{transform:scale(.3);opacity:1}to{transform:scale(1.2);opacity:0}}",
    "@container dev (max-width:600px){.scene{padding:70px 14px 120px}.cap .t{font-size:20px}.ctl{top:18px}}",
    /* browser frame */
    ".bw{position:absolute;left:24px;right:24px;top:42px;bottom:calc(var(--caph,92px) + 2px);z-index:2;background:#fff;border-radius:12px;overflow:hidden;",
    "  box-shadow:0 10px 34px rgba(0,0,0,.16);display:flex;flex-direction:column;opacity:0;transition:opacity .4s}",
    ".bw.on{opacity:1}",
    ".tabs{display:flex;align-items:flex-end;gap:4px;background:#c9d0d8;padding:6px 8px 0}",
    ".tabs::before{content:\"\";flex:none;width:46px;height:12px;margin:0 6px 9px 4px;background:radial-gradient(circle at 6px 6px,#ff5f57 5px,transparent 5.5px),radial-gradient(circle at 23px 6px,#febc2e 5px,transparent 5.5px),radial-gradient(circle at 40px 6px,#28c840 5px,transparent 5.5px)}",
    ".tab{display:flex;align-items:center;gap:6px;max-width:180px;padding:6px 12px;border-radius:8px 8px 0 0;font-size:12px;color:#444;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".tab.act{background:#fff;color:#111;font-weight:600}",
    ".tab .fv{width:12px;height:12px;border-radius:3px;flex:none}",
    ".tab.t2{display:none}.tab.t2.on{display:flex;animation:tabin .35s}",
    "@keyframes tabin{from{max-width:0;padding-left:0;padding-right:0}}",
    ".tab.nt{font-size:16px;padding:2px 10px;color:#555}",
    ".urlb{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid #e6e8eb}",
    ".urlb span{flex:1;background:#f1f3f4;border-radius:999px;padding:5px 12px;font-size:12px;color:#333;white-space:nowrap;overflow:hidden}",
    ".vp{position:relative;flex:1;overflow:hidden}",
    ".pg{position:absolute;inset:0;overflow:hidden;background:#fff;visibility:hidden;z-index:1}",
    ".pg.on{visibility:visible;z-index:2}",
    "@container dev (max-width:600px){.bw{left:10px;right:10px;top:62px}.tab{max-width:110px;padding:6px 8px}}",
    /* booking search + detail */
    ".bkh{background:var(--cv-bk);color:#fff;padding:12px 16px}",
    ".bkh .lg{font-weight:800;font-size:17px;margin-bottom:10px}",
    ".bks{display:flex;gap:6px}",
    ".bks .in{flex:1;background:#fff;color:#111;border:3px solid #ffb700;border-radius:6px;padding:7px 10px;font-size:15px;min-height:38px}",
    ".bks .go{background:var(--cv-bk2);border:3px solid #ffb700;border-radius:6px;padding:7px 12px;font-weight:700;font-size:14px}",
    ".typ2::after{content:\"\";display:inline-block;width:2px;height:1em;background:#333;vertical-align:-2px;margin-left:1px;animation:bl 1s steps(1) infinite}",
    "@keyframes bl{50%{opacity:0}}",
    ".bkl{padding:10px 14px;display:grid;gap:8px}",
    ".bkr{display:flex;gap:10px;border:1px solid #e3e6ea;border-radius:8px;padding:8px;opacity:0;transform:translateY(6px);transition:all .35s}",
    ".bkl.on .bkr{opacity:1;transform:none}",
    ".bkr .th{flex:0 0 84px;height:64px;border-radius:6px;background:#cfd5dc center/cover}",
    ".bkr h4{margin:2px 0;color:var(--cv-bk2);font-size:15px}",
    ".bkr .lo{font-size:12px;color:#555}",
    ".bkr .bt{display:inline-block;margin-top:6px;background:var(--cv-bk2);color:#fff;border-radius:5px;padding:3px 8px;font-size:12px;font-weight:600}",
    ".bkr.hit{border-color:var(--cv-bk2);background:#eef4ff}",
    ".bdh{display:flex;align-items:center;justify-content:space-between;padding:10px 14px}",
    ".bdh h4{margin:0;font-size:18px;color:#111}",
    ".bdh .lo{font-size:12px;color:#555}",
    ".hrt2{width:36px;height:36px;border-radius:50%;border:1px solid #ddd;display:grid;place-items:center;flex:none}",
    ".hrt2 svg{width:18px;height:18px;fill:none;stroke:#333;stroke-width:2;transition:all .3s}",
    ".hrt2.on svg{fill:#e0263f;stroke:#e0263f;transform:scale(1.3)}",
    ".scrl{transition:transform 2.2s cubic-bezier(.45,0,.25,1);padding-bottom:14px}",
    ".scrl.scr{transform:translateY(var(--scr,-260px))}",
    ".gal{padding:0 14px;display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);grid-auto-rows:110px;gap:6px}",
    ".gal div{border-radius:6px;background:#ccc center/cover;min-width:0}",
    ".gal div:first-child{grid-row:span 2}",
    ".info{padding:12px 14px 0}",
    ".info .sk{height:10px;border-radius:5px;background:#e3e7ec;margin:8px 0}",
    /* google */
    ".gg{padding:22px 20px}",
    ".gg .lg{font-size:26px;font-weight:700;color:#5f6368;letter-spacing:-.02em;margin-bottom:12px}",
    ".gg .box{display:flex;align-items:center;gap:10px;border:1px solid #dfe1e5;border-radius:999px;padding:9px 16px;font-size:16px;box-shadow:0 1px 6px rgba(32,33,36,.18)}",
    ".gg .box svg{width:16px;height:16px;flex:none;stroke:#666;fill:none;stroke-width:2}",
    ".res{margin-top:14px;display:grid;gap:8px}",
    ".r{padding:8px 10px;border-radius:8px;opacity:0;transform:translateY(8px);transition:all .4s;border:2px solid transparent}",
    ".res.on .r{opacity:1;transform:none}",
    ".res.on .r:nth-child(2){transition-delay:.15s}",
    ".r .u{font-size:12px;color:#4d5156}",
    ".r .h{font-size:18px;color:#1a0dab;font-weight:500}",
    ".r .d{font-size:13px;color:var(--cv-ink2)}",
    ".r.hit{border-color:var(--cv-acc);background:#fff6ec}",
    "@container dev (max-width:600px){.gg .lg{font-size:22px}.gg .box{font-size:13px}.r .h{font-size:16px}}",
    /* booking-portal calendar strip */
    ".bcal{padding:6px 14px}",
    ".bcal .mo{font-weight:700;font-size:14px;margin-bottom:8px;text-transform:capitalize}",
    ".bdays{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}",
    ".bdays span{position:relative;text-align:center;padding:14px 0 18px;border-radius:6px;background:#e9f3ea;color:#1c6b33;font-weight:600;font-size:15px;transition:all .35s}",
    ".bdays span::after{content:attr(data-f);position:absolute;left:0;right:0;bottom:3px;font-size:10px;font-weight:500}",
    ".bdays span.tk{background:#fde8e8;color:#b42318;transform:scale(1.06)}",
    ".bdays span.tk::after{content:attr(data-t)}",
    ".sync{margin-top:12px;display:flex;align-items:center;gap:8px;font-size:13px;color:var(--cv-ink2);opacity:0;transition:opacity .3s}",
    ".sync.on{opacity:1}",
    ".sync .sp{width:14px;height:14px;border-radius:50%;border:2px solid var(--cv-bk2);border-top-color:transparent;animation:spin .8s linear infinite;flex:none}",
    ".sync.done .sp{animation:none;border-color:var(--cv-ok);background:var(--cv-ok)}",
    "@keyframes spin{to{transform:rotate(360deg)}}",
    ".nbk{margin-top:14px;display:inline-flex;flex-direction:column;gap:2px;background:var(--cv-bk);color:#fff;border-radius:10px;padding:10px 14px;font-size:13px;opacity:0;transform:translateY(10px);transition:all .4s}",
    ".nbk b{font-size:14px}",
    ".nbk.on{opacity:1;transform:none}",
    /* the own site: opener, then the plan's real booking calendar */
    ".sn{background:#0d1a24;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:10px 14px;font-size:12px;letter-spacing:.14em;font-weight:700;text-transform:uppercase}",
    ".kw{position:absolute;left:0;right:0;top:0;transition:transform 1.2s cubic-bezier(.45,0,.25,1)}",
    ".op{position:relative;background:#0d1a24}",
    ".op img{display:block;width:100%}",
    ".sh{position:relative;height:var(--oph,300px);background:#888 center/cover}",
    ".sh::after{content:\"\";position:absolute;inset:0;background:linear-gradient(transparent 35%,rgba(0,0,0,.55))}",
    ".sh .tx{position:absolute;left:16px;bottom:16px;z-index:1;color:#fff}",
    ".sh .tx b{display:block;font-size:30px;line-height:1.05}",
    ".sh .tx span{font-size:14px}",
    ".kb{padding:16px 14px 24px;background:#f4f5f7}",
    ".kcard{background:#fff;border-radius:12px;padding:12px;box-shadow:0 6px 24px rgba(0,0,0,.08)}",
    ".kfoot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;font-size:14px;color:var(--cv-ink2)}",
    ".kfoot b{color:var(--cv-ink)}",
    ".kfoot .kn{opacity:0;transition:opacity .3s}.kfoot .kn.on{opacity:1}",
    ".kfoot .cit-book__submit{width:auto;margin:0;flex:none}",
    ".bok{position:absolute;left:16px;right:16px;top:16px;z-index:5;background:#e8f6ee;color:#11603a;border-radius:10px;padding:12px 14px;font-weight:700;font-size:15px;",
    "  box-shadow:0 8px 24px rgba(0,0,0,.18);opacity:0;transform:translateY(-10px);transition:all .4s}",
    ".bok.on{opacity:1;transform:none}",
    ".kcal{font-family:var(--cv-font,inherit)}",
    ".kcal .cit-book__month{margin:0}",
    ".kcal button{pointer-events:none}",
    "@container dev (max-width:600px){.sh .tx b{font-size:24px}.kfoot{flex-direction:column;align-items:stretch}.kfoot .cit-book__submit{width:100%}}",
    /* savings */
    ".cm{width:min(640px,100%);display:grid;grid-template-columns:1fr 1fr;gap:14px}",
    ".cm .c{background:#fff;border-radius:14px;padding:18px;box-shadow:0 8px 30px rgba(0,0,0,.1);opacity:0;transform:translateY(10px);transition:all .5s}",
    ".cm.on .c{opacity:1;transform:none}.cm.on .c:nth-child(2){transition-delay:.8s}",
    ".cm .who{font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}",
    ".cm .c:first-child .who{color:var(--cv-bk)}",
    ".cm .c:nth-child(2) .who{color:var(--cv-acc)}",
    ".cm .ex{font-size:13px;color:var(--cv-ink2);margin:8px 0 10px}",
    ".cm .big{font-size:38px;font-weight:800;letter-spacing:-.02em}",
    ".cm .c:first-child .big{color:var(--cv-ink2)}",
    ".cm .c:nth-child(2) .big{color:var(--cv-ok)}",
    ".cm .sm{font-size:13px;color:var(--cv-ink2)}",
    ".cm .yr{grid-column:1/-1;text-align:center;font-size:16px;color:#fff;opacity:0;transition:opacity .5s 1.8s}",
    ".cm .yr b{color:#5fe09a}",
    ".cm.on .yr{opacity:1}",
    "@container dev (max-width:600px){.cm{grid-template-columns:1fr}.cm .big{font-size:30px}}",
    /* final */
    ".rd{text-align:center;width:min(620px,100%)}",
    ".rd .mini{width:220px;margin:0 auto 18px;border-radius:12px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.18);background:#fff}",
    ".rd .mini .hh{height:110px;background:#999 center/cover}",
    ".rd .mini .ln{height:8px;background:#e6e9ec;margin:10px 12px;border-radius:4px}",
    ".rd .mini .ln.s{width:60%}",
    ".ck{list-style:none;margin:0 auto 16px;padding:0;display:grid;gap:10px;text-align:left;width:max-content;max-width:100%}",
    ".ck li{display:flex;align-items:center;gap:10px;font-size:18px;font-weight:700;color:#fff;opacity:0;transform:translateX(-10px);transition:all .45s}",
    ".ck li.on{opacity:1;transform:none}",
    ".ck i{flex:none;width:26px;height:26px;border-radius:50%;background:var(--cv-ok);position:relative}",
    ".ck i::after{content:\"\";position:absolute;left:9px;top:5px;width:6px;height:11px;border:solid #fff;border-width:0 3px 3px 0;transform:rotate(45deg)}",
    "@container dev (max-width:600px){.ck li{font-size:16px}.rd .mini{width:180px}.rd .mini .hh{height:80px}}",
    ".rd .cta{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:6px}",
    ".rd .cta button{border:0;border-radius:999px;padding:11px 18px;font:700 15px/1.2 inherit;cursor:pointer}",
    ".rd .cta .a1{background:var(--cv-cyan);color:#062a30}",
    ".rd .cta .a2{background:#0d1a24;color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}",
    ".scene.s6.on{pointer-events:auto}",
  ].join("\n");

  var SVG = {
    pause: '<svg viewBox="0 0 14 14"><rect x="2" y="1" width="3.5" height="12" rx="1"/><rect x="8.5" y="1" width="3.5" height="12" rx="1"/></svg>',
    play: '<svg viewBox="0 0 14 14"><path d="M3 1.5l9.5 5.5L3 12.5z"/></svg>',
    spkOn: '<svg viewBox="0 0 14 14"><path d="M1.5 5h2.5l3-2.5v9L4 9H1.5z"/><path d="M9.2 4.6a3.4 3.4 0 0 1 0 4.8M11 3a5.6 5.6 0 0 1 0 8" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round"/></svg>',
    spkOff: '<svg viewBox="0 0 14 14"><path d="M1.5 5h2.5l3-2.5v9L4 9H1.5z"/><path d="M9 5l4 4M13 5l-4 4" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round"/></svg>',
    replay: '<svg viewBox="0 0 14 14" fill="none" stroke="#000" stroke-width="2"><path d="M2 7a5 5 0 1 0 1.5-3.5M2 1v3h3"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-10-9.3C.4 8.4 2.3 4.5 6 4.5c2.3 0 3.6 1.3 4.5 2.6.9-1.3 2.2-2.6 4.5-2.6 3.7 0 5.6 3.9 4 7.2C19.5 16.4 12 21 12 21z"/></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    cursor: '<svg viewBox="0 0 24 24"><path d="M4 2l15 9-7 1.5L9 20z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>',
  };

  /** Competitor rows on the Booking result list: neutral stock rooms (public/assets/stock), never another lead. */
  /** The lead's own row / opener when none of the page's photos loads (none of the competitor rows uses it). */
  var FALLBACK = "/assets/stock/bedroom-modern/bedroom-modern-12289356.jpg";
  var STOCK = [
    "/assets/stock/bedroom-modern/bedroom-modern-19836844.jpg",
    "/assets/stock/terrace/terrace-17418139.jpg",
    "/assets/stock/living/living-28345539.jpg",
    "/assets/stock/bedroom-rustic/bedroom-rustic-14465274.jpg",
    "/assets/stock/terrace/terrace-26894082.jpg",
  ];

  // ── the music (CC0: „City Sunshine”, Kevin MacLeod, FreePD — owner's pick 2026-12-11) ──────────
  function makeMusic(src) {
    var el = null;
    var want = true;
    var fade = null;
    function ensure() {
      if (!el && src) {
        el = new Audio();
        el.loop = true;
        el.preload = "auto";
        el.src = src;
      }
      return el;
    }
    function play() {
      if (!want || !ensure()) return;
      clearInterval(fade);
      el.volume = 0.7;
      var p = el.play();
      if (p && p.catch) p.catch(function () {});
    }
    return {
      play: play,
      pause: function () { if (el) el.pause(); },
      fadeOut: function () {
        if (!el || el.paused) return;
        clearInterval(fade);
        var v = el.volume;
        fade = setInterval(function () {
          v -= 0.05;
          if (v <= 0) { clearInterval(fade); el.pause(); el.volume = 0.7; } else el.volume = v;
        }, 120);
      },
      stop: function () { clearInterval(fade); if (el) { el.pause(); try { el.currentTime = 0; } catch (e) { /* not loaded */ } } },
      seek: function (sec) {
        if (!el) return;
        try { el.currentTime = isFinite(el.duration) && el.duration > 0 ? sec % el.duration : 0; } catch (e) { /* not loaded */ }
      },
      toggle: function () { want = !want; if (want) play(); else if (el) el.pause(); return want; },
      get audible() { return want && !!el && !el.paused; },
      get want() { return want; },
    };
  }

  // ── the player ─────────────────────────────────────────────────────────────────────────────────
  function sceneList() {
    return [
      { t: tr("A vendég a Bookingon keres — megtetszik neki a szállása"), dur: 10800 },
      { t: tr("Új lapon rákeres a nevére, és megtalálja a saját oldalát"), dur: 9000 },
      { t: tr("A saját oldalán foglal, közvetlenül Önnél"), dur: 10000 },
      { t: tr("A foglalási portálokon (pl. Booking) is automatikusan lezárulnak a napok"), dur: 7000 },
      { t: tr("A jutalék Önnél marad"), dur: 4600 },
      { t: tr("Próbálja ki!"), dur: 7500, last: true },
    ].map(function (s) { s.dur *= SPEED; return s; });
  }

  function template(D) {
    var photos = D.photos;
    var hero = photos[0] || FALLBACK;
    // a photo link may still fail after the check (a lazy image not tried yet): the neutral
    // picture underneath shows through instead of a grey box
    function bg(u) { return "background-image:url('" + esc(u) + "'),url('" + FALLBACK + "')"; }
    var rivals = [tr("Panzió a központban"), tr("Kertes vendégház"), tr("Belvárosi apartman"), tr("Csendes apartman"), tr("Családi vendégház")];
    var free = tr("Szabad helyek");
    function row(name, img, me) {
      return '<div class="bkr"' + (me ? ' data-k="bkme"' : "") + '><span class="th" style="' + bg(img) + '"></span><div><h4>' +
        esc(name) + '</h4><div class="lo">' + esc(D.town) + '</div><span class="bt">' + esc(free) + "</span></div></div>";
    }
    var list = row(rivals[0], STOCK[0]) + row(rivals[1], STOCK[1]) + row(rivals[2], STOCK[2]) + row(D.name, hero, true) +
      row(rivals[3], STOCK[3]) + row(rivals[4], STOCK[4]);
    var gal = "";
    for (var g = 0; g < 6; g++) gal += '<div style="' + bg(photos[g % Math.max(1, photos.length)] || hero) + '"></div>';
    var strip = "";
    for (var d = 0; d < 7; d++) {
      strip += '<span data-f="' + esc(tr("szabad")) + '" data-t="' + esc(tr("foglalt")) + '">' + esc(dayLabel(D.iso[d], { day: "numeric" }).replace(/\.$/, "")) + "</span>";
    }
    var monthName = dayLabel(D.iso[0], { month: "long" });
    var portalRange = dayLabel(D.iso[0], { month: "short", day: "numeric" }) + " – " + dayLabel(D.iso[1], { month: "short", day: "numeric" }) +
      " · " + trn("{n} éj", 2);
    // the desktop screenshot only on the desktop stage; a phone sees the main photo with the name
    var opener = D.thumb && window.innerWidth > 600
      ? '<div class="op"><img data-k="opimg" alt="" src="' + esc(D.thumb) + '"></div>'
      : '<div class="op"><div class="sh" style="' + bg(hero) + '"><div class="tx"><b>' + esc(D.name) + "</b><span>" + esc(D.town) + "</span></div></div></div>";
    var segs = "";
    for (var s = 0; s < 6; s++) segs += "<span><i></i></span>";
    var cta = (D.trialDays ? '<button type="button" class="a1" data-act="cta" data-kind="trial">' + esc(trn("Kipróbálom {n} napig ingyen", D.trialDays)) + "</button>" : "") +
      '<button type="button" class="a2" data-act="cta" data-kind="order">' + esc(tr("Megrendelem")) + "</button>";
    return '<div class="player">' +
      '<div class="segs">' + segs + "</div>" +
      '<div class="ctl">' +
      '<button type="button" data-act="pause" aria-label="' + esc(tr("Szünet")) + '">' + SVG.pause + "</button>" +
      '<a class="sndhint" data-k="sndhint" target="_blank" rel="noopener">' + esc(tr("Hanggal: új lapon")) + " ↗</a>" +
      '<button type="button" data-act="snd" aria-label="' + esc(tr("Hang")) + '">' + SVG.spkOn + "</button>" +
      '<button type="button" data-act="replay" aria-label="' + esc(tr("Újra")) + '">' + SVG.replay + "</button>" +
      "</div>" +
      '<div class="bw" data-k="bw">' +
      '<div class="tabs"><span class="tab act" data-k="tab1"><span class="fv" style="background:var(--cv-bk)"></span>Booking.com</span>' + // i18n-exempt: brand
      '<span class="tab t2" data-k="tab2"><span class="fv" style="background:#9aa0a6"></span><span data-k="tab2t"></span></span><span class="tab nt" data-k="newtab">+</span></div>' +
      '<div class="urlb"><span data-k="url"></span></div>' +
      '<div class="vp">' +
      '<div class="pg" data-k="pgBs"><div class="bkh"><div class="lg">Booking.com</div><div class="bks"><span class="in"><span class="typ2" data-k="bq"></span></span><span class="go">' + // i18n-exempt: brand
      esc(tr("Keresés")) + '</span></div></div><div class="bkl" data-k="bkl">' + list + "</div></div>" +
      '<div class="pg" data-k="pgBd"><div class="scrl" data-k="scrl"><div class="bdh"><div><h4>' + esc(D.name) + '</h4><div class="lo">' + esc(D.town) +
      '</div></div><span class="hrt2" data-k="heart">' + SVG.heart + '</span></div><div class="gal">' + gal +
      '</div><div class="info"><div class="sk" style="width:80%"></div><div class="sk" style="width:65%"></div><div class="sk" style="width:72%"></div><div class="sk" style="width:40%"></div></div></div></div>' +
      '<div class="pg" data-k="pgG"><div class="gg"><div class="lg">Google</div>' + // i18n-exempt: brand
      '<div class="box">' + SVG.search + '<span class="typ2" data-k="gq"></span></div><div class="res" data-k="res">' +
      '<div class="r" data-k="hit"><div class="u">' + esc(D.domain) + '</div><div class="h">' + esc(D.name) + " — " + esc(D.town) + '</div><div class="d">' +
      esc(tr("Foglaljon közvetlenül a szállásadónál.")) + "</div></div>" +
      '<div class="r"><div class="u">booking.com</div><div class="h">' + esc(D.name) + ", " + esc(D.town) + '</div><div class="d">' + // i18n-exempt: brand
      esc(tr("Szabad helyek és árak…")) + "</div></div></div>" +
      '<div class="study" data-k="study"><b>75%</b><span>' +
      esc(tr("A Cornell Egyetem kutatása szerint a közvetlenül foglalók 75%-a előtte egy foglalóoldalon nézte meg a szállást.")) + "</span></div></div></div>" +
      '<div class="pg" data-k="pgK"><div class="kw" data-k="kw">' + opener +
      '<div class="kb" data-k="kb"><div class="kcard"><div class="kcal cit-book" data-k="kcal"></div><div class="kfoot"><span class="kn" data-k="kn">' +
      esc(trn("{n} éjszaka", NIGHTS)) + " · <b>" + esc(money(NIGHTS * D.night, D.ccy)) + '</b></span><button type="button" class="cit-book__submit" data-k="kgo">' +
      esc(tr("Foglalási kérés elküldése")) + "</button></div></div></div></div>" +
      '<div class="bok" data-k="bok">' + esc(tr("Foglalási kérés elküldve — a szállásadó visszaigazolja.")) + "</div></div>" +
      '<div class="pg" data-k="pgBc"><div class="bdh"><div><h4>' + esc(D.name) + '</h4><div class="lo">' + esc(D.town) + " · " + esc(tr("szabad napok")) +
      '</div></div><span class="hrt2 on">' + SVG.heart + '</span></div><div class="bcal"><div class="mo">' + esc(monthName) + '</div><div class="bdays" data-k="bdays">' + strip +
      '</div><div class="sync" data-k="sync"><span class="sp"></span>' + esc(tr("Naptár frissítve a saját oldalról")) + "</div>" +
      '<div class="nbk" data-k="nbk"><b>' + esc(tr("Új foglalás a Bookingon")) + "</b>" + esc(portalRange) + "</div></div></div>" +
      '<div class="pg" data-k="pgOc"><div class="sn">' + esc(D.name) + '</div><div class="kb"><div class="kcard"><div class="kcal cit-book" data-k="ocal"></div>' +
      '<div class="sync" data-k="osync"><span class="sp"></span>' + esc(tr("Lezárva a Booking-foglalás alapján")) + "</div></div></div></div>" +
      "</div></div>" +
      '<div class="scene s1"></div><div class="scene s2"></div><div class="scene s3"></div><div class="scene s4"></div>' +
      '<div class="scene s5"><div class="cm" data-k="cm">' +
      '<div class="c"><div class="who">' + esc(tr("Bookingon foglalt")) + '</div><div class="ex">' +
      esc(trn("{n} éj", NIGHTS) + " · " + money(NIGHTS * D.night, D.ccy) + " · " + tr("15% jutalék") + ": −" + money(NIGHTS * D.night * COMMISSION, D.ccy)) +
      '</div><div class="sm">' + esc(tr("Önnél marad")) + '</div><div class="big" data-k="n1"></div></div>' +
      '<div class="c"><div class="who">' + esc(tr("Saját oldalon foglalt")) + '</div><div class="ex">' +
      esc(trn("{n} éj", NIGHTS) + " · " + money(NIGHTS * D.night, D.ccy) + " · " + tr("jutalék nélkül")) +
      '</div><div class="sm">' + esc(tr("Önnél marad")) + '</div><div class="big" data-k="n3"></div></div>' +
      '<div class="yr">' + esc(tr("Évi 30 ilyen foglalásnál:")) + ' <b data-k="n2"></b> ' + esc(tr("marad Önnél.")) + "</div></div></div>" +
      '<div class="scene s6"><div class="rd"><div class="mini"><div class="hh" style="' + bg(hero) + '"></div><div class="ln"></div><div class="ln s"></div></div>' +
      '<ul class="ck" data-k="ck"><li><i></i>' + esc(tr("Az oldala kész")) + "</li><li><i></i>" + esc(tr("Ha módosítana, pár kattintással testre szabhatja")) +
      "</li><li><i></i>" + esc(tr("Már a próba alatt feltesszük a Google-találatok közé")) + "</li></ul>" +
      '<div class="cta">' + cta + "</div></div></div>" +
      '<div class="cur" data-k="cur">' + SVG.cursor + "</div>" +
      '<div class="cap"><div class="k" data-k="capk"></div><div class="t" data-k="capt"></div></div>' +
      "</div>";
  }

  function makePlayer(root, D, music, ev) {
    var SCENES = sceneList();
    var TOTAL = SCENES.reduce(function (a, s) { return a + s.dur; }, 0);
    function q(k) { return root.querySelector('[data-k="' + k + '"]'); }
    var scenes = Array.prototype.slice.call(root.querySelectorAll(".scene"));
    var segs = Array.prototype.slice.call(root.querySelectorAll(".segs i"));
    var cur = q("cur");
    var t = 0, last = null, raf = 0, paused = false, done = {}, scene = -1, seeking = false;

    // the plan's real calendar, cloned twice (own-site booking, own-site after the portal booking)
    function cloneMonth(box) {
      var m = D.month.cloneNode(true);
      Array.prototype.forEach.call(m.querySelectorAll(".cit-book__day"), function (b) {
        b.className = b.className.replace(/\s*cit-book__day--(?:sel|range|out|short)\b/g, "");
        b.removeAttribute("id");
      });
      box.innerHTML = '<div class="cit-book__cal"><div class="cit-book__months"></div></div>';
      box.querySelector(".cit-book__months").appendChild(m);
      return m;
    }
    function dayIn(m, i) { return m.querySelector('[data-day="' + D.iso[i] + '"]'); }
    function setDay(m, i, cls, on) { var b = dayIn(m, i); if (b) b.classList.toggle(cls, on); }

    function at(el, sx, sy) {
      if (!el) return;
      var r = root.getBoundingClientRect(), e = el.getBoundingClientRect(), k = r.width / root.offsetWidth || 1;
      cur.style.left = (e.left - r.left + e.width * sx) / k + "px";
      cur.style.top = (e.top - r.top + e.height * sy) / k + "px";
      cur.classList.add("on");
    }
    function tap() { cur.classList.remove("tap"); void cur.offsetWidth; cur.classList.add("tap"); }
    function scaleK() { var r = root.getBoundingClientRect(); return r.width / root.offsetWidth || 1; }
    /** Scroll the own-site page (pgK) so that `el` sits at `frac` of the visible height. */
    function scrollKTo(el, frac) {
      var vp = q("pgK"), kw = q("kw"), k = scaleK();
      var top = (el.getBoundingClientRect().top - kw.getBoundingClientRect().top) / k;
      var max = Math.max(0, kw.offsetHeight - vp.clientHeight);
      kw.style.transform = "translateY(" + -Math.max(0, Math.min(max, top - vp.clientHeight * frac)) + "px)";
    }

    var S = [], base = 0;
    function add(ms, fn) { S.push([base + ms * SPEED, S.length, fn]); }
    function page(k) { ["pgBs", "pgBd", "pgG", "pgK", "pgBc", "pgOc"].forEach(function (x) { q(x).classList.toggle("on", x === k); }); }
    function typeInto(key, text, t0, per) {
      for (var i = 1; i <= text.length; i++) (function (n) { add(t0 + n * per, function () { q(key).textContent = text.slice(0, n); }); })(i);
    }
    var bookUrl = "booking.com/hotel/" + (slug(D.name) || "") ; // i18n-exempt: url
    var km = null, om = null;
    // scene 1 — Booking: search the town, open the place, flick through, heart
    add(0, function () { show(0); page("pgBs"); });
    typeInto("bq", D.town, 300, Math.max(40, Math.min(90, 1000 / Math.max(1, D.town.length))));
    add(1400, function () { q("bkl").classList.add("on"); });
    add(2000, function () {
      var pg = q("pgBs"), k = scaleK();
      var ov = Math.max(0, (q("bkme").getBoundingClientRect().top - pg.getBoundingClientRect().top) / k - pg.clientHeight * 0.38);
      Array.prototype.forEach.call(pg.children, function (c) { c.style.transition = "transform 1.3s cubic-bezier(.45,0,.25,1)"; c.style.transform = "translateY(" + -ov + "px)"; });
    });
    add(3500, function () { at(q("bkme"), 0.3, 0.5); });
    add(4300, function () { tap(); q("bkme").classList.add("hit"); });
    add(4900, function () { page("pgBd"); q("url").textContent = bookUrl; cur.classList.remove("on"); });
    add(5500, function () {
      var sc = q("scrl"), vp = sc.parentElement;
      sc.style.setProperty("--scr", -Math.min(Math.max(0, sc.scrollHeight - vp.clientHeight), vp.clientHeight * 0.55) + "px");
      sc.classList.add("scr");
    });
    add(7200, function () { q("scrl").classList.remove("scr"); });
    add(8500, function () { at(q("heart"), 0.5, 0.6); });
    add(9400, function () { tap(); q("heart").classList.add("on"); });
    base += SCENES[0].dur;
    // scene 2 — new tab, Google, name + town
    add(0, function () { show(1); at(q("newtab"), 0.5, 0.6); });
    add(800, function () { tap(); q("tab1").classList.remove("act"); q("tab2").classList.add("on", "act"); q("url").textContent = "google.com"; page("pgG"); });
    var query = D.name + " " + D.town;
    typeInto("gq", query, 1100, Math.max(30, Math.min(55, 1600 / Math.max(1, query.length))));
    add(2900, function () { q("res").classList.add("on"); });
    add(3500, function () { q("study").classList.add("on"); });
    add(6600, function () { at(q("hit"), 0.35, 0.55); });
    add(7500, function () { tap(); q("hit").classList.add("hit"); });
    base += SCENES[1].dur;
    // scene 3 — the own site: opener, scroll to the plan's real calendar, pick 3 nights, send
    add(0, function () {
      show(2); page("pgK"); q("tab2t").textContent = D.name; q("url").textContent = D.domain; cur.classList.remove("on");
      km = cloneMonth(q("kcal"));
      q("kw").style.transition = "none"; q("kw").style.transform = ""; void q("kw").offsetWidth; q("kw").style.transition = "";
    });
    add(1600, function () { scrollKTo(q("kb"), 0.02); });
    add(3300, function () { at(dayIn(km, 2), 0.5, 0.5); });
    add(4300, function () { tap(); setDay(km, 2, "cit-book__day--sel", true); });
    add(4600, function () { at(dayIn(km, 5), 0.5, 0.5); });
    add(5600, function () {
      tap(); setDay(km, 5, "cit-book__day--sel", true); setDay(km, 3, "cit-book__day--range", true); setDay(km, 4, "cit-book__day--range", true);
      q("kn").classList.add("on");
    });
    add(6100, function () { cur.classList.remove("on"); scrollKTo(q("kgo"), 0.6); });
    add(7100, function () { at(q("kgo"), 0.5, 0.5); });
    add(8100, function () { tap(); q("bok").classList.add("on"); });
    base += SCENES[2].dur;
    // scene 4 — back on the Booking tab: the same nights close by themselves; then the other way round
    add(0, function () { show(3); cur.classList.remove("on"); });
    add(400, function () { q("tab2").classList.remove("act"); q("tab1").classList.add("act"); q("url").textContent = bookUrl; page("pgBc"); });
    add(1100, function () { q("sync").classList.add("on"); });
    add(2000, function () { var b = q("bdays").children; [2, 3, 4].forEach(function (i, n) { setTimeout(function () { b[i].classList.add("tk"); }, n * 180); }); });
    add(2700, function () { q("sync").classList.add("done"); });
    add(2900, function () { caption(tr("És ha a portálon foglalnak, a saját oldalán is lezárul — nincs dupla adminisztráció")); });
    add(3200, function () { var b = q("bdays").children; [0, 1].forEach(function (i, n) { setTimeout(function () { b[i].classList.add("tk"); }, n * 180); }); q("nbk").classList.add("on"); });
    add(4400, function () {
      q("tab1").classList.remove("act"); q("tab2").classList.add("act"); q("url").textContent = D.domain; page("pgOc");
      om = cloneMonth(q("ocal"));
      [2, 3, 4].forEach(function (i) { setDay(om, i, "cit-book__day--busy", true); });
    });
    add(4800, function () { q("osync").classList.add("on"); });
    add(5300, function () {
      [0, 1].forEach(function (i, n) { setTimeout(function () { setDay(om, i, "cit-book__day--busy", true); setDay(om, i, "cit-book__day--portal", true); }, n * 180); });
      q("osync").classList.add("done");
    });
    base += SCENES[3].dur;
    // scene 5 — the commission stays
    var total = NIGHTS * D.night;
    add(0, function () {
      show(4); cur.classList.remove("on"); q("cm").classList.add("on");
      count(q("n1"), total * (1 - COMMISSION)); setTimeout(function () { count(q("n3"), total); }, 800);
    });
    add(1900, function () { count(q("n2"), total * COMMISSION * PER_YEAR); });
    base += SCENES[4].dur;
    // scene 6 — „Próbálja ki!”
    add(0, function () { show(5); });
    [0, 1, 2].forEach(function (i) { add(700 + i * 1100, function () { q("ck").children[i].classList.add("on"); }); });
    S.sort(function (a, b) { return a[0] - b[0]; });

    function count(el, to) {
      if (seeking) { el.textContent = money(to, D.ccy); return; }
      var t0 = performance.now();
      function step(now) {
        var p = Math.min(1, (now - t0) / 1200);
        el.textContent = money(to * (1 - Math.pow(1 - p, 3)), D.ccy);
        if (p < 1) requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    }
    function caption(text) {
      q("capt").textContent = text;
      root.style.setProperty("--caph", q("capt").parentElement.offsetHeight + "px");
    }
    function show(i) {
      scenes.forEach(function (s, j) { s.classList.toggle("on", j === i && i >= 4); });
      q("bw").classList.toggle("on", i < 4);
      q("capk").textContent = SCENES[i].last ? "" : i + 1 + " / " + (SCENES.length - 1);
      caption(SCENES[i].t);
      scene = i;
      if (!seeking) ev.scene(i + 1);
    }
    function reset() {
      t = 0; done = {};
      q("heart").classList.remove("on"); q("bq").textContent = ""; q("gq").textContent = "";
      q("bkl").classList.remove("on");
      Array.prototype.forEach.call(q("pgBs").children, function (c) { c.style.transition = "none"; c.style.transform = ""; });
      q("scrl").classList.remove("scr"); q("bkme").classList.remove("hit");
      q("res").classList.remove("on"); q("study").classList.remove("on"); q("hit").classList.remove("hit");
      q("tab1").classList.add("act"); q("tab2").classList.remove("on", "act"); q("tab2t").textContent = tr("Új lap"); q("url").textContent = "booking.com"; // i18n-exempt: url
      Array.prototype.forEach.call(q("ck").children, function (c) { c.classList.remove("on"); });
      q("sync").classList.remove("on", "done"); Array.prototype.forEach.call(q("bdays").children, function (d) { d.classList.remove("tk"); });
      q("nbk").classList.remove("on"); q("osync").classList.remove("on", "done");
      q("kn").classList.remove("on"); q("bok").classList.remove("on"); q("kcal").innerHTML = ""; q("ocal").innerHTML = "";
      q("cm").classList.remove("on"); q("n1").textContent = money(0, D.ccy); q("n3").textContent = money(0, D.ccy); q("n2").textContent = money(0, D.ccy);
      cur.classList.remove("on");
    }
    function frame(now) {
      if (last == null) last = now;
      if (!paused) t += now - last;
      last = now;
      for (var i = 0; i < S.length; i++) if (S[i][0] <= t && !done[S[i][1]]) { done[S[i][1]] = 1; S[i][2](); }
      var acc = 0;
      SCENES.forEach(function (s, j) { segs[j].style.width = Math.max(0, Math.min(1, (t - acc) / s.dur)) * 100 + "%"; acc += s.dur; });
      if (t >= TOTAL && !root.dataset.ended) { paused = true; t = TOTAL; root.dataset.ended = "1"; syncBtn(); music.fadeOut(); ev.end(); }
      raf = requestAnimationFrame(frame);
    }
    function syncSnd() {
      var b = root.querySelector('[data-act="snd"]'), on = music.audible;
      b.innerHTML = on ? SVG.spkOn : SVG.spkOff;
      b.setAttribute("aria-label", on ? tr("Hang kikapcsolása") : tr("Hang bekapcsolása"));
      b.classList.toggle("off", !on);
    }
    function syncBtn() {
      var b = root.querySelector('[data-act="pause"]'), p = paused || !!root.dataset.ended;
      b.innerHTML = p ? SVG.play : SVG.pause;
      b.setAttribute("aria-label", p ? tr("Lejátszás") : tr("Szünet"));
    }
    function seek(to) {
      reset(); delete root.dataset.ended; t = Math.max(0, Math.min(TOTAL - 1, to)); music.seek(t / 1000);
      seeking = true;
      for (var i = 0; i < S.length; i++) if (S[i][0] <= t) { done[S[i][1]] = 1; S[i][2](); }
      seeking = false;
      ev.scene(scene + 1); // a forward jump counts as reaching that scene (video_seek tells it was a jump)
    }
    root.querySelector(".segs").addEventListener("click", function (e) {
      e.stopPropagation();
      var spans = root.querySelectorAll(".segs span"), acc = 0, from = t;
      for (var i = 0; i < spans.length; i++) {
        var r = spans[i].getBoundingClientRect();
        if (e.clientX <= r.right + 2 || i === spans.length - 1) {
          seek(acc + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * SCENES[i].dur);
          syncBtn();
          ev.seek(from, t);
          return;
        }
        acc += SCENES[i].dur;
      }
    });
    root.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-act]") : null;
      if (!b) return;
      var a = b.getAttribute("data-act");
      if (a === "pause") {
        if (root.dataset.ended) { seek(0); paused = false; ev.replay(); }
        else { paused = !paused; ev.pause(paused); }
        syncBtn();
        if (paused) music.pause(); else music.play();
        setTimeout(syncSnd, 300);
      } else if (a === "snd") {
        if (music.audible) music.toggle(); else if (!music.want) music.toggle(); else music.play();
        setTimeout(function () { syncSnd(); ev.sound(music.audible); }, 600);
      } else if (a === "replay") {
        seek(0); paused = false; syncBtn(); music.play(); setTimeout(syncSnd, 300); ev.replay();
      } else if (a === "cta") {
        ev.cta(b.getAttribute("data-kind"));
      }
    });
    reset();
    var framed = false;
    try { framed = window.top !== window.self; } catch (e) { framed = true; }
    if (framed) { var h = q("sndhint"); h.href = location.href; h.classList.add("on"); }
    return {
      start: function () {
        reset(); paused = false; last = null; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
        music.seek(0); music.play(); setTimeout(syncSnd, 400);
      },
      destroy: function () { cancelAnimationFrame(raf); music.stop(); root.remove(); },
      get t() { return t; },
      get scene() { return scene + 1; },
      get ended() { return !!root.dataset.ended; },
    };
  }

  // ── the overlay, the owner-bar button, auto-open and the measurement ──────────────────────────
  var BASE = null, D = null, vroot = null, slot = null, player = null, music = null, openVia = null, maxScene = 0, openedAt = 0;
  var AUTO_KEY = "cit-offer-video:auto:" + location.pathname.split("/")[2];

  function fit() {
    var vw = window.innerWidth, vh = window.innerHeight, w = vroot.querySelector(".pwrap"), W, Hh, s;
    if (vw <= 600) { W = 390; s = (vw - 16) / W; Hh = (vh - 16) / s; }
    else { W = 960; Hh = 540; s = Math.min((vw - 80) / W, (vh - 60) / Hh); }
    w.style.setProperty("--W", W + "px"); w.style.setProperty("--H", Hh + "px"); w.style.setProperty("--s", String(s));
  }
  var ev = {
    scene: function (n) { if (n > maxScene) { maxScene = n; track("video_scene", { n: n }); } },
    end: function () { track("video_end", { s: secs() }); },
    pause: function (on) { track("video_pause", { on: on, n: player ? player.scene : 0, s: pos() }); },
    seek: function (from, to) { track("video_seek", { from: Math.round(from / 1000), to: Math.round(to / 1000) }); },
    replay: function () { track("video_replay", {}); },
    sound: function (on) { track("video_sound", { on: on }); },
    cta: function (kind) {
      track("video_cta", { kind: kind, s: pos() });
      close("cta");
      if (kind === "trial" && H.openLaunch) H.openLaunch("video");
      else if (H.openOrder) H.openOrder("video");
    },
  };
  function secs() { return Math.round((Date.now() - openedAt) / 1000); }
  function pos() { return player ? Math.round(player.t / 1000) : 0; }

  function open(via) {
    if (!BASE || player) return;
    // the calendar is rendered by the page's booking widget after load: read it at open time
    var bd = bookingData();
    if (!bd) return;
    D = Object.assign({}, BASE, { photos: pagePhotos(), month: bd.month, iso: bd.iso, ccy: bd.ccy, night: bd.night });
    openVia = via;
    maxScene = 0;
    openedAt = Date.now();
    vroot.classList.add("on");
    fit();
    document.documentElement.style.overflow = "hidden";
    var tmp = document.createElement("div");
    tmp.innerHTML = template(D);
    var node = tmp.firstChild;
    slot.appendChild(node);
    if (!music) music = makeMusic(D.music);
    track("video_open", { via: via });
    player = makePlayer(node, D, music, ev);
    player.start();
  }
  function close(how) {
    if (!player) return;
    track("video_close", { via: how, n: player.scene, max: maxScene, t: pos(), s: secs(), ended: player.ended });
    vroot.classList.remove("on");
    document.documentElement.style.overflow = "";
    player.destroy();
    player = null;
  }

  function mountButton(btn) {
    btn.innerHTML = '<i><svg viewBox="0 0 12 12"><path d="M2 1l9 5-9 5z" fill="currentColor"/></svg></i><span>' + esc(tr("Mit kap?")) +
      "<small>" + esc(tr("1 perc")) + "</small></span>";
    btn.classList.add("cit-pbar__vid--pulse");
    btn.hidden = false;
    var bar = btn.closest ? btn.closest(".cit-pbar") : null;
    if (bar) bar.classList.add("cit-pbar--vid");
  }

  function init(host) {
    if (inited || !host || !host.cfg) return;
    H = host;
    // no booking module or no town: no story to tell — no button, no auto-open
    if (!document.querySelector('#cit-booking, [data-cit-module="booking"]') || !host.cfg.name || !host.cfg.town) return;
    inited = true;
    BASE = {
      name: String(host.cfg.name),
      town: String(host.cfg.town),
      domain: String(host.cfg.domain || ""),
      thumb: host.cfg.thumb || null,
      music: host.cfg.music || "",
      trialDays: host.trialDays || 0,
    };
    var hostEl = document.createElement("div");
    hostEl.setAttribute("data-cit-offer-video", "");
    document.body.appendChild(hostEl);
    var sh = hostEl.attachShadow({ mode: "open" });
    sh.innerHTML = "<style>" + CSS + "\n" + bookingCss() + "</style>" +
      '<div class="vroot"><div class="ovl"><div class="pwrap"><button type="button" class="x" aria-label="' + esc(tr("Bezár")) + '">×</button><div class="pslot"></div></div></div></div>';
    vroot = sh.querySelector(".vroot");
    slot = sh.querySelector(".pslot");
    // the calendar clone inherits the page's font, like the widget it copies
    vroot.querySelector(".pwrap").style.setProperty("--cv-font", getComputedStyle(document.body).fontFamily);
    sh.querySelector(".x").addEventListener("click", function () { close("x"); });
    vroot.addEventListener("click", function (e) { if (e.target === vroot.querySelector(".ovl")) close("backdrop"); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && player) close("esc"); });
    window.addEventListener("resize", function () { if (player) fit(); });
    window.addEventListener("pagehide", function () { if (player) close("leave"); });
    document.addEventListener("visibilitychange", function () {
      if (player && document.visibilityState === "hidden") track("video_hidden", { n: player.scene, t: pos() });
    });
    // Auto-open once per tab, AFTER the booking section (owner 12-12: „túl gyorsan jön fel… a foglalási rész után kéne”):
    // when the booking section's END has reached the upper half of the screen (read through — also when it closes the
    // page and cannot scroll off), and never in the first 20 s on the page —
    // by then the visitor has seen the rooms, the prices and the calendar the video explains. The button is there all along.
    var auto = false, t0 = Date.now();
    try { auto = !sessionStorage.getItem(AUTO_KEY); } catch (e) { auto = true; }
    var past = function () {
      var b = document.getElementById("cit-booking");
      // no booking section on the page: the old reading depth (~1.2 screens) stands in for it
      return b ? b.getBoundingClientRect().bottom < window.innerHeight * 0.5 : window.scrollY > window.innerHeight * 1.2;
    };
    if (auto) {
      var onScroll = function () {
        if (Date.now() - t0 >= 20000 && past()) {
          window.removeEventListener("scroll", onScroll);
          try { sessionStorage.setItem(AUTO_KEY, "1"); } catch (e) { /* private mode */ }
          if (!player && !document.documentElement.classList.contains("cit-cfg-is-open")) open("auto");
        }
      };
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    if (host.button) mountButton(host.button);
  }

  if (window.CIT_VIDEO_HOST) init(window.CIT_VIDEO_HOST);
  return {
    init: init,
    open: function (via) { open(via || "button"); },
    close: function () { close("api"); },
    get ready() { return inited; },
    mountButton: mountButton,
  };
})();
