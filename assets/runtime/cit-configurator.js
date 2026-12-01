/* Citoviso PROSPECT CONFIGURATOR runtime (ADR-0015) — framework-free.
 *
 * The visible sell: the prospect opens their pre-payment preview, assembles the
 * module package on a live overlay, and sees it immediately — BEFORE paying.
 *
 * Two kinds of module toggle:
 *   - PRESENT (a real module already in the mock, anchored by data-cit-module):
 *     toggling shows/hides the real section live.
 *   - SAMPLE (a catalog module NOT in the mock): toggling injects a clearly-marked
 *     "MINTA" block into #cit-cfg-samplezone (§B.17 phase boundary). Sample state
 *     is representative, never real data, and NEVER copied to the public live site.
 *
 * Config is read from <script type="application/json" data-cit-configurator>,
 * injected server-side by src/generator/configurator.ts. The backbone (enquiry)
 * is locked on — we never let a prospect remove their own contact path.
 */
(function () {
  "use strict";

  var cfgEl = document.querySelector("script[data-cit-configurator]");
  if (!cfgEl) return;
  var CFG;
  try {
    CFG = JSON.parse(cfgEl.textContent || "{}");
  } catch (e) {
    return;
  }
  var MODULES = CFG.modules || [];
  if (!MODULES.length) return;

  // ADR-0036: buyer-facing strings resolve through the manifest-carried pack
  // (CFG.i18n, injected server-side). Hungarian → empty map → tr() is identity.
  var I18N = (CFG && CFG.i18n) || {};
  function tr(s) { return I18N[s] || s; }
  // NEMZETKÖZI C (Bábel, 3/10): the plural-aware lookup — the same rule as cit-runtime.js trn():
  // a translation value "plural:one=…;few=…;other=…" gives the form for `n` under the page
  // language's Intl.PluralRules; a plain value (every Hungarian string) is returned as is.
  function trn(s, n) {
    var v = tr(s);
    if (v.indexOf("plural:") !== 0) return v;
    var forms = {};
    v.slice(7).split(";").forEach(function (part) {
      var i = part.indexOf("=");
      if (i > 0) forms[part.slice(0, i).trim()] = part.slice(i + 1);
    });
    if (forms.other == null) return v;
    var cat = "other";
    try {
      cat = new Intl.PluralRules(document.documentElement.lang || "hu").select(Number(n));
    } catch (e) {
      cat = "other";
    }
    return forms[cat] != null ? forms[cat] : forms.other;
  }

  // ── instrumentation (PILOT.md §3) — only on the tracked /p/<token> route ────
  // Fire-and-forget beacons; measurement must never break the page. No cookies:
  // the identity is the outreach token, the session is the server-issued viewId.
  var TRACK = CFG.track || null;
  // ADR-0407 (Próba riport): the trial continuation (/p/<t>/folytatas) carries no mock
  // tracking — the visitor is a customer. It reports only that the owner opened the order
  // (on the first human sign, like ADR-0291: mail scanners fetch the link too) and the
  // checkout's steps, so the report can say where an order stopped.
  var TRIAL_TRACK = CFG.trialTrack || null;
  var TRIAL_STEPS = { billing_step_open: 1, billing_invalid: 1, order_intent_submitted: 1, order_send_failed: 1 };
  function trialBeacon(type) {
    if (!TRIAL_TRACK) return;
    try {
      var body = JSON.stringify({ type: type, from: TRIAL_TRACK.from || null });
      if (navigator.sendBeacon) {
        navigator.sendBeacon(TRIAL_TRACK.url, new Blob([body], { type: "application/json" }));
      } else {
        fetch(TRIAL_TRACK.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: body,
          keepalive: true,
        }).catch(function () {});
      }
    } catch (e) {
      /* measurement must never break the page */
    }
  }
  if (TRIAL_TRACK) {
    var trialOpened = false;
    var trialOpen = function () {
      if (trialOpened) return;
      trialOpened = true;
      trialBeacon("order_open");
    };
    ["scroll", "wheel", "touchstart", "pointerdown", "keydown"].forEach(function (ev) {
      window.addEventListener(ev, trialOpen, { passive: true, once: true });
    });
    var trialVisible = 0;
    var trialTimer = setInterval(function () {
      if (trialOpened) return clearInterval(trialTimer);
      if (document.visibilityState !== "visible") return;
      trialVisible += 1;
      if (trialVisible >= 5) {
        clearInterval(trialTimer);
        trialOpen();
      }
    }, 1000);
  }
  // ADR-0291 (owner's ruling B, 2026-10-01): the server-side GET records NOTHING — mail-link
  // scanners and link previews fetch the page without a person. The visit is recorded HERE,
  // on the first human sign (scroll, wheel, touch, pointer, key) or after 5 s of a visible
  // tab; until the server answers with the viewId, events wait in a small queue.
  var VIEW_ID = null;
  var pending = [];
  function track(type, payload) {
    if (TRIAL_TRACK && TRIAL_STEPS[type]) trialBeacon(type);
    if (!TRACK) return;
    if (!VIEW_ID) {
      if (pending.length < 50) pending.push([type, payload]);
      return;
    }
    try {
      var body = JSON.stringify({ viewId: VIEW_ID, type: type, payload: payload || {} });
      if (navigator.sendBeacon) {
        navigator.sendBeacon(TRACK.url, new Blob([body], { type: "application/json" }));
      } else {
        fetch(TRACK.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: body,
          keepalive: true,
        }).catch(function () {});
      }
    } catch (e) {
      /* measurement must never break the page */
    }
  }
  var viewSent = false;
  var mounted = false;
  /* cit-cfg-openvia-start — 0132: the outreach link's channel letter (?e mail · ?s SMS · ?m
   * Viber/WhatsApp · ?w WhatsApp follow-up · ?f non-opener follow-up letter · ?b behaviour message, src/outreach/openVia.ts). Read ONCE at load, sent
   * with the view, then taken off the address bar: a forwarded link must not credit the
   * channel the lead got it on. */
  var OPEN_VIA = (function () {
    try {
      var qs = new URLSearchParams(window.location.search);
      var tags = ["e", "s", "m", "w", "f", "b"];
      for (var i = 0; i < tags.length; i++) {
        if (qs.has(tags[i]) && qs.get(tags[i]) === "") {
          qs.delete(tags[i]);
          var rest = qs.toString();
          if (window.history && history.replaceState) {
            history.replaceState(history.state, "", window.location.pathname + (rest ? "?" + rest : "") + window.location.hash);
          }
          return tags[i];
        }
      }
    } catch (_e) {
      /* measurement must never break the page */
    }
    return "";
  })();
  /* cit-cfg-openvia-end */
  function registerView() {
    if (!TRACK || viewSent) return;
    viewSent = true;
    try {
      fetch(TRACK.viewUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Elek3 B2: the trial campaign mail's visit (forras=proba) mints no escalation offer.
        body: JSON.stringify({ referrer: document.referrer || "", forras: pageForras(), via: OPEN_VIA }),
        keepalive: true,
      })
        .then(function (r) {
          return r.status === 200 ? r.json() : null;
        })
        .then(function (j) {
          if (!j || !j.viewId) return;
          VIEW_ID = j.viewId;
          var q = pending;
          pending = [];
          q.forEach(function (e) {
            track(e[0], e[1]);
          });
          /* cit-cfg-trialfx-fbrace-start — Elek 10-12 A-új-1: the offer bar was dismissed
           * before this answer arrived; the survey it asked for comes now, not never. */
          if (fbWanted) mountFeedbackCard(fbWanted);
          /* cit-cfg-trialfx-fbrace-end */
          // The nth visit may have just minted the escalation offer (the server decides):
          // show it now — the same card and price the old server-side render showed.
          if (j.offer && !sameOffer(OFFER, j.offer)) {
            OFFER = j.offer;
            if (mounted) {
              updateSummary();
              mountEscalationCard();
            }
          }
        })
        .catch(function () {});
    } catch (e) {
      /* measurement must never break the page */
    }
  }
  function pageForras() {
    try {
      return new URLSearchParams(window.location.search).get("forras") || "";
    } catch (_e) {
      return "";
    }
  }
  function sameOffer(a, b) {
    return !!a && !!b && a.kind === b.kind && a.percent === b.percent && a.expiresAt === b.expiresAt;
  }
  // ── ADR-0322 ②: section bookkeeping shared by the observer and the checkout ────
  var seenSec = {};
  var lastSection = null;
  var SEC_TAIL = 0; // the panel/checkout steps are indexed after the page's sections
  function sectionSeen(id, idx) {
    if (!TRACK || !id) return;
    lastSection = id;
    if (seenSec[id]) return;
    seenSec[id] = true;
    track("section_seen", { id: id, idx: idx });
  }
  // Set by the panel wiring below; null until then (and on pages without a panel).
  var checkoutStep = function () {
    return null;
  };
  // Order panel time (riport: rendeles-panel README ③): wall-clock seconds of the
  // CURRENT open stint, 0 while the panel is closed. Set by open(), reset by
  // collapse()/close(); dwell_end reads it without resetting.
  var panelOpenedAt = 0;
  function panelSeconds() {
    return panelOpenedAt ? Math.round((Date.now() - panelOpenedAt) / 1000) : 0;
  }
  if (TRACK) {
    ["scroll", "wheel", "touchstart", "pointerdown", "keydown"].forEach(function (ev) {
      window.addEventListener(ev, registerView, { passive: true, once: true });
    });
    var visibleSec = 0;
    var visTimer = setInterval(function () {
      if (viewSent) return clearInterval(visTimer);
      if (document.visibilityState !== "visible") return;
      visibleSec += 1;
      if (visibleSec >= 5) {
        clearInterval(visTimer);
        registerView();
      }
    }, 1000);
    // Scroll-depth milestones (each fired once) — the engagement signal.
    var fired = {};
    window.addEventListener(
      "scroll",
      function () {
        var doc = document.documentElement;
        var max = doc.scrollHeight - window.innerHeight;
        if (max <= 0) return;
        var pct = Math.round((window.scrollY / max) * 100);
        [25, 50, 75, 100].forEach(function (m) {
          if (pct >= m && !fired[m]) {
            fired[m] = true;
            track("scroll", { pct: m });
          }
        });
      },
      { passive: true },
    );
    // Dwell heartbeat every 15s while the tab is visible (capped at 10 min).
    var dwell = 0;
    var beat = setInterval(function () {
      if (document.visibilityState !== "visible") return;
      dwell += 15;
      track("dwell", { seconds: dwell });
      if (dwell >= 600) clearInterval(beat);
    }, 15000);
    // Real visible time (ms), independent of the 15 s heartbeat: a 7 s glance used to
    // report 0 s, because the heartbeat had not ticked yet.
    var visMs = 0;
    var visSince = document.visibilityState === "visible" ? Date.now() : 0;
    function visibleSeconds() {
      return Math.round((visMs + (visSince ? Date.now() - visSince : 0)) / 1000);
    }
    // Final dwell on leave (sendBeacon survives unload). ADR-0322 ②: it also carries
    // WHERE the visit ended — the last section seen and, with the panel open, the
    // checkout step — which is what the report's exit map reads.
    //
    // ⛔ pagehide ALONE LOST THE END OF MOST MOBILE VISITS (measured 2026-11-11, prod,
    // last 30 days: 140 of 351 mobile visits had no dwell_end). On iOS/Android the
    // visitor switches app or locks the phone — the page is never unloaded, so pagehide
    // never fires, and the OS later kills the tab silently. `visibilitychange → hidden`
    // is the last event a mobile page reliably gets, so the end is sent THERE; a return
    // re-arms it, and the next leave sends a later end (readers take the max).
    var endSent = false;
    function sendEnd() {
      if (endSent) return;
      endSent = true;
      track("dwell_end", {
        seconds: Math.max(dwell, visibleSeconds()),
        last_section: lastSection,
        last_step: checkoutStep(),
        panel_seconds: panelSeconds(),
      });
    }
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        if (visSince) visMs += Date.now() - visSince;
        visSince = 0;
        sendEnd();
      } else if (document.visibilityState === "visible") {
        if (!visSince) visSince = Date.now();
        endSent = false;
      }
    });
    window.addEventListener("pagehide", sendEnd);
    // ADR-0322 ②: section visibility — each section ONCE per visit, at 50 % in view.
    // A section = the hero, every top-level `data-cit-module` hook and every template
    // section with a `t-…` id; the order index is the DOM order. The panel and the
    // two checkout steps report themselves (sectionSeen below) when they open.
    if (typeof IntersectionObserver === "function") {
      try {
        var secEls = [];
        document.querySelectorAll("#top, [data-cit-module], section[id^='t-']").forEach(function (n) {
          // Nested hooks (a CTA bar inside a section) are part of their section.
          var up = n.parentElement && n.parentElement.closest("[data-cit-module], section[id^='t-'], #top");
          if (!up) secEls.push(n);
        });
        var secIo = new IntersectionObserver(
          function (entries) {
            entries.forEach(function (en) {
              if (!en.isIntersecting) return;
              var n = en.target;
              sectionSeen(n.getAttribute("data-cit-sec"), Number(n.getAttribute("data-cit-sec-idx")));
              secIo.unobserve(n);
            });
          },
          { threshold: 0.5 },
        );
        secEls.forEach(function (n, i) {
          var id =
            n.id === "top"
              ? "hero"
              : n.getAttribute("data-cit-module") || String(n.id || "").replace(/^t-/, "") || "section";
          n.setAttribute("data-cit-sec", id);
          n.setAttribute("data-cit-sec-idx", String(i));
          secIo.observe(n);
        });
        SEC_TAIL = secEls.length;
      } catch (e) {
        /* measurement must never break the page */
      }
    }
    // ADR-0322 ②: one client_error per visit — the message only (≤120 chars), never
    // the page content, the URL or anything the visitor typed.
    var errSent = false;
    function clientError(msg) {
      if (errSent) return;
      errSent = true;
      track("client_error", { msg: String(msg || "error").replace(/\s+/g, " ").slice(0, 120) });
    }
    window.addEventListener("error", function (e) {
      clientError(e && e.message);
    });
    window.addEventListener("unhandledrejection", function (e) {
      var r = e && e.reason;
      clientError(r && r.message ? r.message : "unhandledrejection");
    });
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(html) {
    var t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  // ── icons (no emoji — design doctrine) ──────────────────────────────────────
  var I = {
    sync:
      '<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/></svg>',
    gear:
      '<svg viewBox="0 0 24 24" stroke-width="1.6"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M4.5 12h-2M21.5 12h-2M6 6l1.5 1.5M16.5 16.5 18 18M18 6l-1.5 1.5M7.5 16.5 6 18"/></svg>',
    spark:
      '<svg viewBox="0 0 24 24" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6zM18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/></svg>',
    x: '<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    globe:
      '<svg viewBox="0 0 24 24" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 2.5 15.3 0 18M12 3c-2.5 2.7-2.5 15.3 0 18"/></svg>',
    chev:
      '<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    chevR:
      '<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    image:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4 17l5-5 4 4 3-3 4 4"/></svg>',
    star:
      '<svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 18.9 6.1 21.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>',
    bed:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><path d="M3 18v-8h12a4 4 0 0 1 4 4v4M3 14h18M3 18v2M21 18v2M6 10V7h5v3"/></svg>',
    wifi:
      '<svg viewBox="0 0 24 24" stroke-width="1.5" stroke-linecap="round"><path d="M5 12.5a10 10 0 0 1 14 0M8 15.5a6 6 0 0 1 8 0"/><circle cx="12" cy="18.5" r="1"/></svg>',
    tag:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><path d="M3 12V4h8l9 9-8 8z"/><circle cx="7.5" cy="7.5" r="1.4"/></svg>',
    // ⭐ A közös ikonkészlet `link` ikonja (src/ui/icons.ts) — SZÓ SZERINT ugyanaz a
    // path, hogy az „együtt jár" pirula a lead-oldali kosárban és a tulaj Modulok
    // fülén egyazon kézjegyet viselje (ADR-0192 · module-dependency kontraktus).
    link:
      '<svg viewBox="0 0 24 24" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/>' +
      '<path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
    pin:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>',
    clock:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    check:
      '<svg viewBox="0 0 24 24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5 11-11"/></svg>',
    mail:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
    cal:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9h18M8 2.5v4M16 2.5v4"/></svg>',
    mountain:
      '<svg viewBox="0 0 24 24" stroke-width="1.5"><path d="M3 19l6-10 4 6 2-3 6 7z"/><circle cx="8" cy="6.5" r="1.4"/></svg>',
    info:
      '<svg viewBox="0 0 24 24" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/></svg>',
    eye:
      '<svg viewBox="0 0 24 24" stroke-width="1.6"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>',
    // ⭐ The shared set's `gift` (src/ui/icons.ts) — the SAME paths, so the free-trial
    // pill (ADR-0342) and any console surface wear one mark. The solid knot is the cyan
    // accent; here it reads the runtime's own mirror of --citui-cyan-500 (citui.css is not
    // loaded on the mock page).
    gift:
      '<svg viewBox="0 0 24 24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="4" y="10.5" width="16" height="10" rx="2.2"/><rect x="3" y="7" width="18" height="3.5" rx="1.4"/>' +
      '<path d="M12 7v13.5"/><path d="M12 7C10.6 4.2 7.4 3.6 7.1 5.6 6.9 7 9.4 7 12 7zM12 7c1.4-2.8 4.6-3.4 4.9-1.4.2 1.4-2.3 1.4-4.9 1.4z"/>' +
      '<circle class="cit-cfg-gdot" cx="12" cy="7" r="1.7"/></svg>',
    // Fact rows of the trial form: a ticked circle (true now) and a paused circle (day n+1).
    okc:
      '<svg viewBox="0 0 24 24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 5-5.5"/></svg>',
    pausec:
      '<svg viewBox="0 0 24 24" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7M14 8.5v7"/></svg>',
  };

  function stars(n) {
    var s = "";
    for (var i = 0; i < 5; i++) s += I.star;
    return '<span class="cit-cfg-stars" aria-label="' + n + " / 5" + '">' + s + "</span>";
  }
  function tiles(n, icon) {
    var s = "";
    for (var i = 0; i < n; i++) s += '<div class="cit-cfg-tile">' + icon + "</div>";
    return '<div class="cit-cfg-grid">' + s + "</div>";
  }

  // ── SAMPLE library — honest, clearly representative, no real data (§B.17) ────
  // Each entry: { title, caption, body }. `caption` states plainly it's a sample.
  var SAMPLES = {
    gallery: {
      title: tr("Galéria"),
      caption: tr("Így jelennének meg a valódi fotóid — a te képeiddel töltjük fel."),
      body: tiles(6, I.image),
    },
    rooms: {
      title: tr("Szobák / apartmanok"),
      caption: tr("Minta-szobakártyák — a saját szobáid, áraid és fotóid kerülnek ide."),
      body:
        '<div class="cit-cfg-grid">' +
        [1, 2, 3]
          .map(function () {
            return (
              '<div class="cit-cfg-card"><div class="cit-cfg-tile" style="aspect-ratio:3/2;margin-bottom:.6rem">' +
              I.bed +
              "</div><p><b>" + tr("Szoba neve") + "</b></p><p class=\"cit-cfg-muted\">" + tr("2 fő · minta leírás") + "</p></div>"
            );
          })
          .join("") +
        "</div>",
    },
    amenities: {
      title: tr("Felszereltség"),
      caption: tr("Minta-lista — a tényleges szolgáltatásaidat jelöljük be."),
      body:
        '<div class="cit-cfg-grid" style="grid-template-columns:repeat(auto-fill,minmax(130px,1fr))">' +
        [
          [I.wifi, tr("Ingyen Wi‑Fi")],
          [I.check, tr("Parkolás")],
          [I.check, tr("Reggeli")],
          [I.check, tr("Klíma")],
          [I.check, tr("Kisállat")],
          [I.check, tr("Terasz")],
        ]
          .map(function (a) {
            return (
              '<div class="cit-cfg-card" style="display:flex;align-items:center;gap:.6rem">' +
              '<span style="width:22px;height:22px;display:inline-block;color:var(--cit-accent,#b5122e)">' +
              a[0] +
              "</span><span>" +
              a[1] +
              "</span></div>"
            );
          })
          .join("") +
        "</div>",
    },
    pricing: {
      title: tr("Árak / szezonok"),
      caption: tr("Minta-ártábla — a saját szezonáraidat állítjuk be (nem valós árak)."),
      body:
        '<div class="cit-cfg-rows">' +
        [
          [tr("Főszezon"), tr("— Ft / éj")],
          [tr("Elő- és utószezon"), tr("— Ft / éj")],
          [tr("Téli időszak"), tr("— Ft / éj")],
        ]
          .map(function (r) {
            return (
              '<div class="cit-cfg-lineitem"><span>' +
              r[0] +
              '</span><span class="cit-cfg-muted">' +
              r[1] +
              "</span></div>"
            );
          })
          .join("") +
        "</div>",
    },
    location: {
      title: tr("Térkép / megközelítés"),
      caption: tr("Interaktív térkép a pontos címeddel — kattintásra tölt (adatvédelem)."),
      body:
        '<div class="cit-cfg-tile" style="aspect-ratio:16/6">' +
        I.pin +
        "</div>",
    },
    booking: {
      title: tr("Foglalás"),
      caption: tr("Élő foglalási naptár — élesítés utáni felár-modul (közvetlen foglalás, jutalék nélkül)."),
      body:
        '<div class="cit-cfg-card" style="display:flex;align-items:center;gap:.7rem">' +
        '<span style="width:24px;height:24px;display:inline-block;color:var(--cit-accent,#b5122e)">' +
        I.cal +
        "</span><span>" + tr("Dátumválasztó + azonnali visszaigazolás (minta)") + "</span></div>",
    },
    hours: {
      title: tr("Nyitvatartás / be-kijelentkezés"),
      caption: tr("Minta-időpontok — a saját be- és kijelentkezési rended kerül ide."),
      body:
        '<div class="cit-cfg-rows">' +
        [
          [tr("Bejelentkezés"), tr("14:00-től")],
          [tr("Kijelentkezés"), tr("10:00-ig")],
          [tr("Recepció"), tr("minta időpont")],
        ]
          .map(function (r) {
            return (
              '<div class="cit-cfg-lineitem"><span style="display:flex;align-items:center;gap:.5rem">' +
              '<span style="width:18px;height:18px;display:inline-block;color:var(--cit-accent,#b5122e)">' +
              I.clock +
              "</span>" +
              r[0] +
              '</span><span class="cit-cfg-muted">' +
              r[1] +
              "</span></div>"
            );
          })
          .join("") +
        "</div>",
    },
    usp: {
      title: tr("„Miért mi” — előnyök"),
      caption: tr("Minta-előnyök — a valódi megkülönböztető erősségeidet emeljük ki."),
      body:
        '<div class="cit-cfg-grid">' +
        [tr("Csendes, mégis központi"), tr("Saját parkoló"), tr("Személyes vendéglátás")]
          .map(function (t) {
            return (
              '<div class="cit-cfg-card"><span style="width:24px;height:24px;display:inline-block;color:var(--cit-accent,#b5122e)">' +
              I.check +
              "</span><p><b>" +
              t +
              "</b></p><p class=\"cit-cfg-muted\">" + tr("Minta indoklás — a te szavaiddal.") + "</p></div>"
            );
          })
          .join("") +
        "</div>",
    },
    reviews: {
      title: tr("Vélemények"),
      caption: tr("Ide kerülnek a valódi vendégértékeléseid — most minta-szöveg."),
      body:
        '<div class="cit-cfg-grid">' +
        [
          [tr("Kiváló hely, visszatérünk!"), tr("Vendég · minta")],
          [tr("Tiszta, csendes, kedves fogadtatás."), tr("Vendég · minta")],
        ]
          .map(function (r) {
            return (
              '<div class="cit-cfg-card">' +
              stars(5) +
              "<p>„" +
              r[0] +
              '"</p><p class="cit-cfg-muted">' +
              r[1] +
              "</p></div>"
            );
          })
          .join("") +
        "</div>",
    },
    poi: {
      title: tr("Heti programajánló"),
      // The old caption promised "we compile the nearby sights and distances" — a
      // promise nothing delivered. This one states what the module actually does,
      // and the sample rows mirror the real output shape: programme + date + distance.
      caption: tr("Minta — minden héten automatikusan összegyűjtjük a környék programjait."),
      body:
        '<div class="cit-cfg-rows">' +
        [
          [tr("Falunap, szüreti felvonulás"), tr("szept. 26. · helyben")],
          [tr("Termelői és kézműves vásár"), tr("okt. 3. · 7 km")],
          [tr("Terepfutás, amatőr verseny"), tr("okt. 3. · 12 km")],
        ]
          .map(function (r) {
            return (
              '<div class="cit-cfg-lineitem"><span style="display:flex;align-items:center;gap:.5rem">' +
              '<span style="width:18px;height:18px;display:inline-block;color:var(--cit-accent,#b5122e)">' +
              I.mountain +
              "</span>" +
              r[0] +
              '</span><span class="cit-cfg-muted">' +
              r[1] +
              "</span></div>"
            );
          })
          .join("") +
        "</div>",
    },
    newsletter: {
      title: tr("Hírlevél"),
      caption: tr("Visszatérő vendégek elérése — minta feliratkozó-mező."),
      body:
        '<div class="cit-cfg-card" style="display:flex;gap:.6rem;flex-wrap:wrap;align-items:center">' +
        '<span style="width:22px;height:22px;display:inline-block;color:var(--cit-accent,#b5122e)">' +
        I.mail +
        '</span><span class="cit-cfg-muted">' + tr("e-mail cím…") + "</span>" +
        '<span style="margin-left:auto;padding:.4rem .9rem;border-radius:var(--cit-radius,10px);background:var(--cit-accent,#b5122e);color:var(--cit-on-accent,#fff);font-size:.85rem">' + tr("Feliratkozom") + "</span></div>",
    },
    enquiry: {
      title: tr("Érdeklődés"),
      caption: tr("Közvetlen érdeklődés-űrlap — a vendég dátumot, létszámot, üzenetet küld."),
      body:
        '<div class="cit-cfg-card" style="display:flex;align-items:center;gap:.7rem">' +
        '<span style="width:24px;height:24px;display:inline-block;color:var(--cit-accent,#b5122e)">' +
        I.mail +
        "</span><span>" + tr("Érdeklődés-űrlap (minta) — nincs közvetítői jutalék.") + "</span></div>",
    },
  };

  function sampleBlock(mod) {
    var s = SAMPLES[mod.id];
    if (!s) {
      s = { title: mod.label, caption: tr("Minta-előnézet — a saját adataiddal töltjük fel."), body: "" };
    }
    var node = el(
      '<section class="cit-cfg-sample" data-cit-sample="' +
        esc(mod.id) +
        '">' +
        '<span class="cit-cfg-sample__ribbon">' +
        I.check +
        tr("MINTA") +
        "</span>" +
        "<h3>" +
        esc(s.title) +
        '</h3><p class="cit-cfg-sample__cap">' +
        esc(s.caption) +
        "</p>" +
        s.body +
        "</section>"
    );
    return node;
  }

  // ── DOM anchors ─────────────────────────────────────────────────────────────
  function presentSection(mod) {
    if (!mod.domType) return null;
    var anchor = document.querySelector('[data-cit-module="' + mod.domType + '"]');
    if (!anchor) return null;
    return anchor.closest("section") || anchor;
  }
  // Every anchor a module owns: a module can have several page states (reviews
  // renders as real quotes, as the pending block, or as the collection form).
  function anchorsOf(mod) {
    var a = [];
    if (mod.domType) a.push(mod.domType);
    (mod.domTypesAlso || []).forEach(function (t) { a.push(t); });
    return a;
  }
  // ALL matching sections, not just the first: booking has a slim jump-band AND the
  // full closing section (ADR-0062) — the toggle must move both together.
  function presentSectionsAll(mod) {
    var out = [];
    anchorsOf(mod).forEach(function (t) {
      document.querySelectorAll('[data-cit-module="' + t + '"]').forEach(function (a) {
        var sec = a.closest("section") || a;
        if (out.indexOf(sec) < 0) out.push(sec);
      });
    });
    return out;
  }
  /**
   * A section can be the surface of SEVERAL modules (ADR-0059 weaves amenities + usp
   * into the same native selling-points section). It stays visible while ANY selected
   * module points at it — otherwise switching one off would hide content the prospect
   * still pays for. This is what makes every toggle VISIBLY do something (§I): the
   * owner switched packages and the page did not move, which reads as a con.
   */
  function anchorWanted(anchor) {
    for (var i = 0; i < MODULES.length; i++) {
      var m = MODULES[i];
      if (selected[m.id] && anchorsOf(m).indexOf(anchor) >= 0) return true;
    }
    return false;
  }
  /**
   * ⛔ The CALLING surfaces must follow the booking module (owner 2026-08-25).
   *
   * Hiding the booking section was not enough: the hero band and every nav button
   * still read "Foglalás / Szabad időpontok megtekintése" in a package WITHOUT
   * booking, and pointed at a section that no longer existed. Offering what the
   * buyer is not paying for is a con, so the band's title, the button label and
   * every link that targets the booking section switch with the module. Without
   * booking the page falls back to the enquiry wording — the backbone that is
   * always included (ADR-0048: one process per page).
   */
  var CTA = CFG.cta || null;
  function applyBookingCta(on) {
    if (!CTA) return; // old artifact: leave the server-rendered wording alone
    var want = on ? CTA.booking : CTA.enquiry;
    var other = on ? CTA.enquiry : CTA.booking;
    var bar = document.getElementById("cit-enquiry");
    if (bar) {
      var t = bar.querySelector(".cit-enquiry-bar-title");
      if (t) t.textContent = want.title;
      var btn = bar.querySelector("a.cit-btn, .cit-btn");
      if (btn) {
        btn.textContent = want.button;
        if (btn.tagName === "A") btn.setAttribute("href", want.href);
      }
    }
    // Nav / hero / sticky links that point at the booking section.
    var sel = 'a[href="' + other.href + '"], a[href="' + want.href + '"]';
    document.querySelectorAll(sel).forEach(function (a) {
      if (bar && bar.contains(a)) return; // handled above
      a.setAttribute("href", want.href);
      var txt = (a.textContent || "").trim();
      if (txt === other.title || txt === want.title || /foglal|érdeklőd/i.test(txt)) a.textContent = want.title;
    });
    syncNavLinks();
  }

  /**
   * What a switched-off module takes with it — the SAME rule as the live cut (render.ts
   * stampCutScope + stripModuleAnchor), read from the server's stamp, never re-derived
   * here: an element stamped `data-cit-cut="self"` sits in a section with content of its
   * own, so it goes alone; otherwise its <section> goes too, unless another (still shown)
   * module lives in it. The mock used to take the whole section every time: on
   * gate-opening / walk-through "Alap" hid the intro and its "A ház" link with the usp
   * box, while the live page kept both (owner 2026-10-04: „egységesítsd”).
   */
  function cutSurface(a, t) {
    var sec = a.closest("section");
    if (!sec || sec === a || a.getAttribute("data-cit-cut") === "self") return a;
    var own = sec.getAttribute("data-cit-module");
    if (own && own !== t) return a;
    var others = sec.querySelectorAll("[data-cit-module]");
    for (var i = 0; i < others.length; i++) {
      var o = others[i];
      if (o === a || a.contains(o) || o.contains(a)) continue;
      if (o.getAttribute("data-cit-module") === t) continue; // goes with this toggle
      if (!o.closest("[data-cit-cfgoff]")) return a;
    }
    return sec;
  }
  function setOff(el, off) {
    el.style.display = off ? "none" : "";
    if (off) el.setAttribute("data-cit-cfgoff", "");
    else el.removeAttribute("data-cit-cfgoff");
  }

  function refreshSections(mod) {
    anchorsOf(mod).forEach(function (t) {
      var want = anchorWanted(t);
      document.querySelectorAll('[data-cit-module="' + t + '"]').forEach(function (a) {
        if (!want) {
          if (a.__citCut) return; // already off
          a.__citCut = cutSurface(a, t);
          setOff(a.__citCut, true);
          return;
        }
        if (a.__citCut) setOff(a.__citCut, false);
        a.__citCut = null;
        // The section may have gone with ANOTHER module's cut (it was the last one shown
        // in it): it comes back with this one, and that other module goes back to
        // leaving alone.
        // Only a section cut by a NESTED module's toggle comes back: one hidden as the
        // surface of its own module (booking's #cit-booking, holding the enquiry form)
        // stays with that module.
        var sec = a.closest("section");
        if (sec && sec !== a && sec.hasAttribute("data-cit-cfgoff") && sec.__citCut !== sec) {
          var by = [].filter.call(sec.querySelectorAll("[data-cit-module]"), function (o) {
            return o.__citCut === sec;
          });
          if (by.length) {
            setOff(sec, false);
            by.forEach(function (o) {
              o.__citCut = o;
              setOff(o, true);
            });
          }
        }
      });
    });
    syncNavLinks();
  }

  /**
   * ⛔ A link may not point at a section the package does not include (owner
   * 2026-10-04: „a sticky headerekben csak azok a modulok szerepelnek, amelyek
   * elérhetőek”). Hiding the section left every link to it behind — the masthead,
   * the scrolled bar, the side dots and the phone menu (which copies the masthead
   * at boot) kept "Vélemények" / "Szobák" after the "Alap" package dropped them:
   * measured on 21 of 21 templates. The live page cuts those links server-side
   * (render.ts stripModuleAnchor); this is the same rule for the mock, reversible
   * because the toggle is. Only links we hid are ever shown again.
   */
  function syncNavLinks() {
    document.querySelectorAll('a[href^="#"]').forEach(function (a) {
      if (a.closest(".cit-cfg-panel")) return;
      var id = (a.getAttribute("href") || "").slice(1);
      var t = id ? document.getElementById(id) : null;
      if (!t) return;
      var host = a.closest("#cit-pmenu li") || a;
      var off = !!t.closest("[data-cit-cfgoff]");
      if (off === host.hasAttribute("data-cit-navoff")) return;
      if (off) {
        host.setAttribute("data-cit-navoff", host.style.display);
        host.style.display = "none";
      } else {
        host.style.display = host.getAttribute("data-cit-navoff");
        host.removeAttribute("data-cit-navoff");
      }
    });
  }

  // ── where a sample belongs (ADR-0047) ───────────────────────────────────────
  // Same four groups the engine uses server-side (moduleSections.ts). A sample must
  // appear WHERE the real module will appear after purchase — otherwise the mock is
  // not the thing we are selling.
  var SLOT_OF = {
    rooms: "showcase",
    pricing: "showcase",
    amenities: "showcase",
    usp: "showcase",
    gallery: "showcase",
    reviews: "trust",
    hours: "practical",
    location: "practical",
    poi: "practical",
    newsletter: "closing",
    booking: "closing",
    enquiry: "closing",
    email: "closing",
  };

  /** The template's named place for this module, if it has one. */
  function slotFor(mod) {
    var name = SLOT_OF[mod.id];
    return name ? document.querySelector('[data-cit-slot="' + name + '"]') : null;
  }

  // ── one content type ONCE (ADR-0059) ────────────────────────────────────────
  // The renderer stamps <body data-cit-native="…"> with the content types the
  // template's OWN sections already demonstrate (measured, not assumed). A generic
  // sample card next to a native section of the same type is exactly the
  // "duplikáció, oda vannak baszva a végére" the owner rejected twice — the native
  // section IS the demo, so no second block is injected for these. Old artifacts
  // without the stamp keep the previous behaviour.
  var NATIVE_TYPE_OF = {
    amenities: "selling-points",
    usp: "selling-points",
    rooms: "rooms",
    gallery: "gallery",
    reviews: "reviews",
    // ADR-0061 mock all-in: these render server-side as native-styled (marked-
    // sample) sections, so the stamp lists them and no generic card is injected.
    hours: "hours",
    pricing: "pricing",
    poi: "poi",
    newsletter: "newsletter",
    location: "map",
    booking: "booking",
  };
  // Modules with no page surface at all (mailbox service): a sample card would be
  // an empty ribbon — the panel row and its price do the selling.
  var NO_SAMPLE = { email: true };
  function nativelyDemoed(mod) {
    if (NO_SAMPLE[mod.id]) return true;
    var t = NATIVE_TYPE_OF[mod.id];
    if (!t) return false;
    var stamp = document.body.getAttribute("data-cit-native") || "";
    return (" " + stamp + " ").indexOf(" " + t + " ") >= 0;
  }

  // THE PAGE footer — not the first <footer> in the document.
  //
  // 12 of the 16 templates mark a review's author line with <footer> inside a
  // <blockquote>, so `querySelector("footer")` returned a quote's byline and the
  // entire module offer was injected INSIDE a review card: measured 295–530px wide
  // instead of full width. That is the "one strip on the left" the owner saw.
  // Walk backwards and skip any footer nested in quote/figure/article markup.
  function pageFooter() {
    var all = document.querySelectorAll("footer");
    for (var i = all.length - 1; i >= 0; i--) {
      if (!all[i].closest("blockquote, figure, article, .cit-cfg-sample")) return all[i];
    }
    return null;
  }

  // Fallback zone for artifacts generated BEFORE slot markers existed (already-sent
  // mocks still have to work) and for any module whose slot the template omits.
  function ensureSampleZone() {
    var z = document.getElementById("cit-cfg-samplezone");
    if (z) return z;
    z = el(
      '<div id="cit-cfg-samplezone"><p class="cit-cfg-samplezone-head">' +
        tr("Bővíthető modulok — élő előnézet (minta). Vétellel a te adataiddal töltjük fel; a nyilvános oldalra minta-tartalom soha nem kerül.") +
        "</p></div>"
    );
    var footer = pageFooter();
    if (footer && footer.parentNode) footer.parentNode.insertBefore(z, footer);
    else document.body.appendChild(z);
    return z;
  }

  // ── state ───────────────────────────────────────────────────────────────────
  // ALL-IN anchoring (2026-07-16): every module starts ON — the prospect first
  // sees the FULL, rich version ("Íme az új oldala"), then trims DOWN to the
  // package they'll pay for (losing what they saw drives the upsell).
  //
  // FIXED (ADR-0047): the samples used to be withheld until the first panel open,
  // so "we show everything up front" simply did not happen — the lead opened the
  // link and saw a page with two of the twelve modules on it. Only fiddling with a
  // toggle brought the rest in. Now they are placed on first paint, which is what
  // ALL-IN was supposed to mean.
  var selected = {};
  MODULES.forEach(function (m) {
    selected[m.id] = true;
  });
  var samplesRevealed = false;
  function revealSamples() {
    if (samplesRevealed) return;
    samplesRevealed = true;
    MODULES.forEach(function (m) {
      if (!m.present && selected[m.id]) applyModule(m, true);
    });
  }

  function applyModule(mod, on) {
    if (mod.id === "booking") applyBookingCta(on);
    if (mod.present) {
      // Shared-surface aware: the section follows the OR of every module that owns
      // its anchor, not just this one (amenities + usp share one native section).
      refreshSections(mod);
      return;
    }
    var existing = document.querySelector('[data-cit-sample="' + mod.id + '"]');
    if (!on) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    // ADR-0059: the page's native section already demonstrates this content type —
    // a second, generic block of the same type is forbidden, so nothing to inject.
    if (nativelyDemoed(mod)) return;
    // Preferred: the template's own named place, so the sample sits where the real
    // module will sit after purchase. Fallback: the collector zone (old artifacts).
    var slot = slotFor(mod);
    if (slot) slot.appendChild(sampleBlock(mod));
    else ensureSampleZone().appendChild(sampleBlock(mod));
  }

  // ── panel UI (preset-first, plain owner language) ───────────────────────────
  // A non-tech owner picks ONE package in one click; the detailed 12-toggle view
  // hides behind "Testre szabom". No jargon (publicLabel only), formal "Ön" tone.
  var GROUPS = CFG.groups || {};
  var PRESETS = CFG.presets || [];
  var GROUP_ORDER = ["offer", "reach", "extra"];
  var rowsById = {};
  /** ADR-0192: a soronkénti magyarázó sáv (a `data-dep-why` lead-oldali párja). */
  var railById = {};

  // ── pricing (base + Σ selected module; annual = 12 − freeMonths) ─────────────
  var PRICING = CFG.pricing || { base: 0, annualFreeMonths: 0, currency: "HUF" };
  // The name of the thing being bought (approved contract: checkout-item-block).
  // Trimmed, and EMPTY means empty — the pay screen then omits the heading rather
  // than inventing a name (§B.17).
  var PRODUCT_NAME = ((CFG.product && CFG.product.name) || "").trim();
  // ADR-0088: the prospect's single best ACTIVE offer (server-resolved, never
  // stacked). Display-only here — the server recomputes and stamps the charged
  // amount; but what we SHOW must equal what will be charged (§B.17).
  var OFFER = PRICING.offer || null;
  /** The offer's one name, as the server resolved it (offerLabel). A missing label
   *  (an old cached page) says only what is certain — never a guessed origin. */
  function offerName() {
    return OFFER && OFFER.label ? OFFER.label : tr("Kedvezmény");
  }
  // Mirrors src/payment/offers.ts applyOffer(): floor, never overcharge.
  function offerPrice(n) {
    return OFFER ? Math.floor((n * (100 - OFFER.percent)) / 100) : n;
  }
  function offerDeadline() {
    return OFFER && OFFER.expiresAt ? new Date(OFFER.expiresAt) : null;
  }
  function offerDeadlineText() {
    var d = offerDeadline();
    if (!d) return "";
    try {
      return (
        d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
        " " +
        d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
      );
    } catch (e) {
      return d.toISOString().slice(0, 16).replace("T", " ");
    }
  }
  /** proba-C: the trial discount ends with a DAY (the trial's last), not a minute — "okt. 23-ig". */
  function offerDayText() {
    var d = offerDeadline();
    if (!d) return "";
    try {
      return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }).replace(/\.$/, "");
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }
  // MONTHLY is the default (ADR-0211, owner 2026-09-23 — overrides the 2026-08-23
  // annual decree): the entry price is the smaller number, and the annual deal is
  // advertised by the badge on its card instead (contract: design-refs/console/period-badge).
  // proba-C: on the trialist's checkout annual is the recommended choice (the trial % rides the first YEAR).
  var period = CFG.continuation ? "annual" : "monthly"; // "monthly" | "annual"
  var priceById = {};
  MODULES.forEach(function (m) {
    priceById[m.id] = m.price || 0;
  });
  /* The checkout reprices on every click, so the browser formats — through the
   * same rule as the server (assets/runtime/cit-money.js). Before this it glued
   * PRICING.currency on raw, and the server sent the literal string "Ft", so an
   * EUR-region buyer would have paid in € and read "Ft". */
  // ADR-0450: every amount in the manifest is a MINOR-unit integer of PRICING.currency (HUF:
  // the forint itself; EUR/RON: cents) — summed as integers, formatted with the currency's
  // own decimal rule.
  function fmt(n) {
    return CitMoney.formatMinor(n, PRICING.currency, document.documentElement.lang || "hu");
  }
  /** Minor → major for the Barion Pixel, which takes amounts in the currency's MAJOR unit. */
  function pxAmt(n) {
    var d = CitMoney.minorDigits(PRICING.currency) || 0;
    return d ? n / Math.pow(10, d) : n;
  }
  // Shared-slot rule (tulaj, 2026-08-21): a selected module can REPLACE another
  // ("ha van foglalás, akkor nincs érdeklődés"). The replaced one does not render
  // and must not be charged — billing for a section the page cannot show would be
  // selling nothing. `set` maps id → truthy for the selection being priced.
  function supersededIn(id, set) {
    for (var i = 0; i < MODULES.length; i++) {
      var m = MODULES[i];
      if (!m.supersedes || m.supersedes.indexOf(id) < 0) continue;
      if (set[m.id] || (m.spine && m.present)) return m.id;
    }
    return null;
  }
  function countsToward(m, set) {
    return !!set[m.id] && !supersededIn(m.id, set);
  }

  // ── ADR-0192 ④.1 · jóváhagyott kontraktus: design-refs/console/module-dependency
  //
  // A LÁNC (booking → pricing → rooms) eddig ott állt, ahol a tulaj MÁR bent van
  // (Modulok fül, megújítás-sweep), és pont ott hiányzott, ahol a pénz ELŐSZÖR
  // mozdul: a lead megvehette az Online foglalást Árak nélkül, kifizette, és a
  // konverzió pontosan azt élesítette — naptár, ami nem tud árat mondani.
  //
  // ⭐ Miért a KLIENS az elsődleges út (és nem a szerver): a fizetendő összeg és a
  // fizetés-megerősítő MIND a kiválasztott halmazon iterál, tehát ha a kosár
  // bepipálja a párját, a helyes ár MAGÁTÓL következik. Néma szerver-oldali
  // hozzávételnél a vevő 990-et látna és 2 170-et fizetne. A szerver-kapu ettől
  // még áll (kézzel gyártott POST) — csak nem ő az elsődleges út.
  //
  // ⛔ A magyarázat a KATALÓGUSBÓL jön (`why`), nem itt fogalmazva: ugyanaz a
  // mondat hat képernyőn jelenik meg, két példány két igazság volna
  // (feedback_one_rule_two_copies). ⛔ Nyers katalógus-id SOHA nem kerül a
  // képernyőre (kontraktus §4) — a `labelOf` üres sztringet ad, nem az id-t.
  var REQ = {};
  MODULES.forEach(function (m) {
    REQ[m.id] = (m.requires || []).slice();
  });
  /**
   * Amit a vevő SAJÁT KEZŰLEG választott — nem a függőség hozta be.
   * ⭐ Induláskor MINDEN igaz, mert az ALL-IN horgony a vevő kiinduló választása
   * (a teljes oldalt látja, és onnan nyes vissza). Ha ezek nem számítanának
   * sajátkezűnek, az első kikapcsolás a §5 visszavétellel KIÜRÍTENÉ a kosarat.
   */
  var selfPicked = {};
  MODULES.forEach(function (m) {
    selfPicked[m.id] = true;
  });
  /**
   * Sorok, ahol a vevő MEGPRÓBÁLTA levenni a fogott modult — ott a magyarázat
   * attól kezdve kint marad.
   *
   * ⭐ Miért nem mindig látszik: a tulaj Modulok fülén a sajátkezűleg választott
   * (vagy kifizetett) sor NEM visel pirulát és sávot — ott a levételi kísérlet
   * nyit FELUGRÓT, és az mondja el, mi tartja. A lead-keretben felugró helyett a
   * sor szólal meg, de UGYANABBAN a pillanatban. Különben az ALL-IN nyitókép két
   * cián sávval indulna olyasmiről, amit a vevő még nem is próbált.
   */
  var depRevealed = {};
  function setOf(ids) {
    var s = {};
    ids.forEach(function (i) {
      s[i] = true;
    });
    return s;
  }
  function selectedIds() {
    return MODULES.filter(function (m) {
      return selected[m.id];
    }).map(function (m) {
      return m.id;
    });
  }
  function defOf(id) {
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].id === id) return MODULES[i];
    return null;
  }
  /** ⛔ Sosem az id: egy ismeretlen id-re inkább NINCS felirat, mint gépi kód. */
  function labelOf(id) {
    var d = defOf(id);
    return d ? d.label : "";
  }
  function priceOf(id) {
    return priceById[id] || 0;
  }
  /**
   * A halmaz + minden KÖTELEZŐ párja, tranzitívan — fix-pont, hogy a hármas lánc
   * végig lefusson. ⛔ Kiváltott modul NEM támaszt követelményt: nem mutat
   * szekciót, tehát a párjáért fizettetni semmiért fizettetés volna. Ugyanaz a
   * szűrés, amit a szerver `renderableModules()`-a végez — különben a kosár olyan
   * halmazt pipálna be, amit a szerver utána elutasít.
   */
  function depClosure(ids) {
    var out = ids.slice();
    for (var g = 0; g <= MODULES.length; g++) {
      var set = setOf(out);
      var add = false;
      out.slice().forEach(function (id) {
        if (supersededIn(id, set)) return;
        (REQ[id] || []).forEach(function (r) {
          if (out.indexOf(r.id) < 0) {
            out.push(r.id);
            add = true;
          }
        });
      });
      if (!add) break;
    }
    return out;
  }
  /** A bekapcsolt modulok, amelyek IGÉNYLIK `id`-t — ők blokkolják a levételét. */
  function dependentsOf(id) {
    var ids = selectedIds();
    var set = setOf(ids);
    return ids.filter(function (x) {
      return (
        x !== id &&
        !supersededIn(x, set) &&
        (REQ[x] || []).some(function (r) {
          return r.id === id;
        })
      );
    });
  }
  /** A `drv → id` él indoklása a katalógusból (a MAGA indoka, nem a vezérlőé). */
  function whyOf(drv, id) {
    var rs = REQ[drv] || [];
    for (var i = 0; i < rs.length; i++) if (rs[i].id === id) return rs[i].why || "";
    return "";
  }
  function monthlyTotal() {
    var t = PRICING.base;
    MODULES.forEach(function (m) {
      if (countsToward(m, selected)) t += priceById[m.id];
    });
    return t;
  }
  function annualTotal() {
    return monthlyTotal() * (12 - PRICING.annualFreeMonths);
  }
  function presetMonthly(p) {
    var set = {};
    (p.modules || []).forEach(function (id) {
      set[id] = true;
    });
    var t = PRICING.base;
    MODULES.forEach(function (m) {
      if (countsToward(m, set)) t += priceById[m.id];
    });
    return t;
  }
  /**
   * The package card's LIST price in the CURRENTLY SELECTED cycle (ADR-0164 ③).
   *
   * ⛔ Measured 2026-09-15 on the shipped panel: the annual cycle is preselected
   * (`period` starts as "annual"), yet the cards read "9 500 Ft/hó" while the
   * summary two blocks below said "95 000 Ft / év" — a TEN-fold gap on one
   * screen, and the buyer was in fact charged 71 250 Ft that day. Worse, the
   * card price was computed ONCE at build time, so the cycle switch — which sits
   * in the very same footer as the cards — never moved it at all.
   *
   * One row, ONE unit: the annual card shows the annual figure. Never a monthly
   * number under an annual label, and never two divisors on one line.
   */
  function presetTotal(p) {
    var m = presetMonthly(p);
    return period === "annual" ? m * (12 - PRICING.annualFreeMonths) : m;
  }

  // ── Barion Pixel (Full) — a vásárlás lépései ────────────────────────────────
  //
  // ⛔ EGY SZABÁLY, EGY PÉLDÁNY: a fizetendő összeg képlete eddig KIZÁRÓLAG a
  // beküldő törzsében élt. A Pixel ugyanezt az összeget küldi (a Barion ebből
  // dönti el, kockázatos-e a tranzakció), és egy második példány két igazságot
  // adna ugyanarra a vásárlásra. Ezért a képlet ide került, és a beküldés is
  // INNEN veszi.
  function payableTotal() {
    return (
      offerPrice(period === "annual" ? annualTotal() : monthlyTotal()) +
      // ADR-0109: a ciklus viszi a díjat — éves rendelésen 12 hónap.
      (domainType === "citoviso_registered" && domainEligible()
        ? domainFeeMonthly() * (period === "annual" ? 12 : 1)
        : 0)
    );
  }
  /** A ciklus szorzója és egysége — egy sor, egy mértékegység.
   *  ⚠️ A `unit` GÉPI mező a Barion API felé (nem képernyő-felirat), ezért
   *  angol és fordítatlan: a vevő nyelvétől független, összehasonlítható érték. */
  function pxCycle() {
    return period === "annual"
      ? { mult: 12 - PRICING.annualFreeMonths, unit: "year" }
      : { mult: 1, unit: "month" };
  }
  /** A csomag neve. Üres terméknév mellett a szolgáltatás általános neve áll —
   *  kitalált szállás-nevet nem írunk a mérésbe sem (§B.17). */
  function pxProductName() {
    return (CFG.product && CFG.product.name) || tr("Citoviso előfizetés");
  }
  /**
   * A kosár tételei. ⚠️ A tételek a LISTAÁRAT viselik (ez az, amit a vevő a
   * soron LÁT), a kedvezmény pedig az egészre vonatkozik — ezért a `revenue` a
   * TÉNYLEGESEN fizetendő összeg, és ajánlat esetén kevesebb, mint a tételek
   * összege. A különbséget a `coupon` mező nevezi meg, hogy ne rejtett eltérés
   * legyen. (Tételenként kerekítve az összeg nem adná ki a terhelést — az lenne
   * a „két osztó egy soron" csapda.)
   */
  function pxContents() {
    var c = pxCycle();
    var items = [
      {
        id: "base",
        contentType: "Product",
        name: pxProductName(),
        unit: c.unit,
        unitPrice: pxAmt(PRICING.base * c.mult),
        totalItemPrice: pxAmt(PRICING.base * c.mult),
        currency: PRICING.currency,
        quantity: 1,
      },
    ];
    MODULES.forEach(function (m) {
      if (!countsToward(m, selected) || !priceById[m.id]) return;
      items.push(pxItem(m));
    });
    if (domainType === "citoviso_registered" && domainEligible()) {
      var d = domainFeeMonthly() * (period === "annual" ? 12 : 1);
      items.push({
        id: "domain",
        contentType: "Product",
        name: domainName || tr("Saját domain"),
        unit: c.unit,
        unitPrice: pxAmt(d),
        totalItemPrice: pxAmt(d),
        currency: PRICING.currency,
        quantity: 1,
      });
    }
    return items;
  }
  /** Egyetlen modul-tétel — ugyanabban az egységben, mint a kosár többi sora. */
  function pxItem(mod) {
    var c = pxCycle();
    var p = (priceById[mod.id] || 0) * c.mult;
    return {
      id: mod.id,
      contentType: "Product",
      name: mod.label,
      unit: c.unit,
      unitPrice: pxAmt(p),
      totalItemPrice: pxAmt(p),
      currency: PRICING.currency,
      quantity: 1,
    };
  }
  /** A közös boríték: ami minden pénztár-eseményen azonos. */
  function pxCart(step) {
    var o = {
      contents: pxContents(),
      step: step,
      revenue: pxAmt(payableTotal()),
      currency: PRICING.currency,
    };
    if (OFFER) o.coupon = OFFER.kind || "offer";
    return o;
  }
  /** A Pixel hívása — a hozzájárulás-kapu a cit-consent.js-ben van, nem itt. */
  function px(name, data) {
    if (typeof window.citPixel === "function") window.citPixel(name, data);
  }

  /**
   * Barion Pixel (Full) kötelező #2: setEncryptedEmail — ott sül el, ahol e-mail-cím
   * került beírásra (docs.barion.com/SetEncryptedEmail; ez volt az egyik ok, amiért a
   * Barion 2026-09-18-án Starterre fokozta az elfogadóhelyet). Kisbetűsítve megy, a
   * SHA-1 hash-t a bp.js számolja; érvénytelen alakot a bp hibával dobna, ezért ITT
   * szűrünk. Ugyanaz a cím laponként egyszer megy ki — a blur/submit ismétlődik, az
   * azonosító nem változik tőle.
   */
  var pxEmailSent = {};
  function pxEmail(raw) {
    var v = (raw || "").trim().toLowerCase();
    if (!v || pxEmailSent[v]) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return;
    pxEmailSent[v] = true;
    px("setEncryptedEmail", v);
  }
  // Delegált figyelő: a számlázási lépés újra-renderelését is túléli (a mező
  // DOM-csomópontja cserélődhet, a `data-f` attribútum a stabil horog).
  // ⛔ NEM `name`: a bField() mezőinek nincs name-je. 2026-09-22 és 09-24 között
  // ez az ág HALOTT volt (`t.name === "buyer_email"`), a cím CSAK a Fizetek-
  // kattintáskor ment ki — a Barion bírálója beírta, nem fizetett, és a
  // setEncryptedEmail sosem jelent meg nála (-001-es észrevétel).
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t && t.getAttribute && t.getAttribute("data-f") === "buyer_email") pxEmail(t.value);
  });

  // See-the-change feedback: after ANY toggle-on (present OR sample) the page
  // scrolls to the affected section and flashes an accent outline on it — the
  // prospect must SEE what their choice did (the whole sell is the live preview).
  function targetSection(mod) {
    if (mod.present) return presentSection(mod);
    var zone = document.getElementById("cit-cfg-samplezone");
    return zone ? zone.querySelector('[data-cit-sample="' + mod.id + '"]') : null;
  }
  var flashTimer = null;
  function revealChange(mod) {
    var sec = targetSection(mod);
    if (!sec) return;
    // Keep the section clear of the mobile bottom sheet / panel edge.
    sec.style.scrollMarginTop = "12vh";
    if (sec.scrollIntoView) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    document.querySelectorAll(".cit-cfg-flash").forEach(function (n) {
      n.classList.remove("cit-cfg-flash");
    });
    void sec.offsetWidth; // restart the outline animation
    sec.classList.add("cit-cfg-flash");
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(function () {
      sec.classList.remove("cit-cfg-flash");
    }, 2600);
  }
  function setRow(mod, on) {
    var r = rowsById[mod.id];
    if (!r) return;
    if (!(mod.spine && mod.present)) r.setAttribute("aria-pressed", on ? "true" : "false");
    // ⛔ The tag must follow the STATE, not just the manifest (owner 2026-08-25):
    // The "on the page" label sat next to a switched-OFF booking module, flatly
    // contradicting both the switch and the page itself. That label means the module
    // IS on the page — so when it is not, the tag has to say so.
    var tagEl = r.querySelector(".cit-cfg-tag");
    if (!tagEl || supersededIn(mod.id, selected)) return; // the replaced-state label is owned by refreshSuperseded
    if (mod.spine && mod.present) return; // backbone keeps its included-in-price label
    if (on) {
      tagEl.className = mod.present ? "cit-cfg-tag on" : "cit-cfg-tag sample";
      tagEl.textContent = mod.present ? tr("megvan") : tr("minta");
    } else {
      tagEl.className = "cit-cfg-tag off";
      tagEl.textContent = tr("nincs az oldalon");
    }
  }
  function setActivePreset(id) {
    panel.querySelectorAll(".cit-cfg-preset").forEach(function (b) {
      b.classList.toggle("cit-cfg-preset--on", b.getAttribute("data-preset") === id);
    });
  }
  function markCustom() {
    setActivePreset("__custom__");
  }

  // Repaint rows whose replaced-state just changed, so "kiváltva" appears/disappears
  // the moment the replacing module is switched. The row itself stays in place —
  // the prospect must still SEE the module they know about, just visibly inactive.
  function refreshSuperseded(ids) {
    (ids || []).forEach(function (id) {
      var r = rowsById[id];
      if (!r) return;
      var replaced = !!supersededIn(id, selected);
      r.classList.toggle("cit-cfg-replaced", replaced);
      r.classList.toggle("cit-cfg-locked", replaced);
      r.setAttribute("tabindex", replaced ? "-1" : "0");
      // BOTH directions. Only the "replaced" branch existed, so a row that STOPPED
      // being replaced kept the replaced-label and its off state — the owner saw the
      // enquiry row marked as replaced in a package with no booking at all
      // (2026-08-25). A label that survives its own reason is a lie about the offer.
      r.setAttribute("aria-pressed", replaced ? "false" : selected[id] ? "true" : "false");
      var tagEl = r.querySelector(".cit-cfg-tag");
      var def = MODULES.filter(function (m) { return m.id === id; })[0];
      if (tagEl) {
        if (replaced) {
          tagEl.className = "cit-cfg-tag off";
          tagEl.textContent = tr("kiváltva");
        } else if (!selected[id]) {
          tagEl.className = "cit-cfg-tag off";
          tagEl.textContent = tr("nincs az oldalon");
        } else if (def && def.present) {
          tagEl.className = "cit-cfg-tag on";
          tagEl.textContent = tr("megvan");
        } else {
          tagEl.className = "cit-cfg-tag sample";
          tagEl.textContent = tr("minta");
        }
      }
      var priceEl = r.querySelector(".cit-cfg-price");
      if (priceEl) priceEl.textContent = replaced ? "" : tr("az árban");
    });
  }

  /**
   * ADR-0192 · a sorok FÜGGŐSÉGI állapota — egy helyen, a kiválasztásból
   * levezetve, minden újraszámoláskor. Két, egymást kizáró szerep:
   *
   *   · a sort egy bekapcsolt modul IGÉNYLI → zárolt + „együtt jár" pirula (csak
   *     ha a függőség hozta be) + a sáv megmondja, KI igényli és MIÉRT;
   *   · a sor maga a VEZÉRLŐ, ami behozott másokat → a sáv a CSOPORTOSÍTOTT árat
   *     mondja. A lead-keretben nincs terv-sáv (a tulaj Modulok fülén az viszi
   *     ezt a szerepet), ezért a „mennyiért" a vezérlő sorára kerül.
   *
   * ⛔ Az INDOKLÁS így is CSAK EGYSZER hangzik el (a függő soron) — a C változat
   * állítása pont az, hogy egy képernyő ne mondja kétszer ugyanazt.
   */
  function syncDeps() {
    MODULES.forEach(function (m) {
      var r = rowsById[m.id];
      var rail = railById[m.id];
      if (!r) return;
      var pill = r.querySelector(".cit-cfg-deptag");
      var drivers = selected[m.id] ? dependentsOf(m.id) : [];
      var heldBy = drivers.length > 0;
      // Zárolva, amíg egy bekapcsolt modul igényli (kontraktus §6: blokkol, nem
      // kaszkádol). A `cit-cfg-locked` a MEGLÉVŐ idióma — a gerinc és a kiváltott
      // sorok is ezt viselik —, így a vevő ugyanazt a vizuális nyelvet olvassa.
      //
      // ⛔ EZT A MEGLÉVŐ ŐR TALÁLTA MEG: a `configurator-placement-check` §I
      // állítása („nincs néma modul") a `.cit-cfg-locked`-ot NEM viselő sorokat
      // kapcsolgatja végig, és azt várja, hogy a lap változzon. A fogott sor
      // szemantikailag zárolt volt, de a DOM-ban nem mondta ki — az őr tehát nem
      // egy fixture-sodródást jelzett, hanem valódi következetlenséget a kódomban.
      //
      // ⚠️ ADDITÍVAN: a kiváltott (refreshSuperseded) és a gerinc-sorok zárolása
      // NEM a mi okunkból van, ezért csak a sajátunkat vehetjük vissza.
      var supersededNow = !!supersededIn(m.id, selected);
      r.classList.toggle("cit-cfg-dep", heldBy);
      if (heldBy) r.classList.add("cit-cfg-locked");
      else if (!supersededNow && !(m.spine && m.present)) r.classList.remove("cit-cfg-locked");
      if (pill) {
        // ⛔ A pirula CSAK akkor, ha a modult a FÜGGŐSÉG hozta be: egy sajátkezű
        // választásra ráírni, hogy „együtt jár", hamis állítás volna.
        if (heldBy && !selfPicked[m.id]) pill.removeAttribute("hidden");
        else pill.setAttribute("hidden", "");
      }
      if (!rail) return;
      var txt = "";
      if (heldBy && (!selfPicked[m.id] || depRevealed[m.id])) {
        // ⛔ Az ÉL saját indoklása, nem a vezérlő modulé: a `booking → pricing` és
        // a `pricing → rooms` KÉT külön mondat (a terv-kör első változata a
        // vezérlőét írta ki mindkettőre, és a második élen üres sztring lett).
        var d0 = drivers[0];
        txt = labelOf(d0) + " — " + tr("ehhez jár.") + " " + tr(whyOf(d0, m.id));
      } else if (!heldBy && selected[m.id]) {
        var brought = depClosure([m.id]).filter(function (id) {
          return id !== m.id && selected[id] && !selfPicked[id];
        });
        if (brought.length) {
          var total = priceOf(m.id);
          var parts = brought.map(function (id) {
            total += priceOf(id);
            return labelOf(id) + " +" + fmt(priceOf(id));
          });
          // ⚠️ EGY SOR, EGY MÉRTÉKEGYSÉG: a tételek és az összeg egyaránt HAVI —
          // a sor-árak is azok. Az éves ciklusban a fejléc-összeg évesen beszél,
          // de ez a mondat kimondja a saját egységét, nem hagyja kitalálni.
          txt =
            tr("Ehhez jár:") +
            " " +
            parts.join(" · ") +
            " — " +
            tr("együtt {s} / hó").replace("{s}", fmt(total));
        }
      }
      if (txt) {
        rail.querySelector("span").textContent = txt;
        rail.removeAttribute("hidden");
      } else {
        rail.setAttribute("hidden", "");
      }
    });
  }

  var nudgeTimer = null;
  /**
   * A vevő egy ZÁROLT sort érintett meg. ⛔ Néma elutasítás tilos: a kapcsoló,
   * ami nem mozdul és nem mond semmit, hibának látszik. Megmutatjuk, MIT kell
   * előbb levennie — azt a sort villantjuk fel, ami fogja.
   */
  function nudgeDeps(ids) {
    var rows = (ids || [])
      .map(function (id) {
        return rowsById[id];
      })
      .filter(Boolean);
    if (!rows.length) return;
    if (nudgeTimer) clearTimeout(nudgeTimer);
    rows.forEach(function (x) {
      x.classList.remove("cit-cfg-nudge");
    });
    void rows[0].offsetWidth; // restart the flash
    rows.forEach(function (x) {
      x.classList.add("cit-cfg-nudge");
    });
    nudgeTimer = setTimeout(function () {
      rows.forEach(function (x) {
        x.classList.remove("cit-cfg-nudge");
      });
    }, 1600);
  }

  function row(mod) {
    var on = selected[mod.id];
    // Replaced by another selected module (they share a slot): locked off, unpriced,
    // and the reason is shown — silently dropping it would look like a glitch.
    var replacer = supersededIn(mod.id, selected);
    var locked = (mod.spine && mod.present) || !!replacer;
    var tag = replacer
      ? '<span class="cit-cfg-tag off">' + tr("kiváltva") + "</span>"
      : mod.present
        ? '<span class="cit-cfg-tag on">' + tr("megvan") + "</span>"
        : '<span class="cit-cfg-tag sample">' + tr("minta") + "</span>";
    var r = el(
      '<div class="cit-cfg-row' +
        (locked ? " cit-cfg-locked" : "") +
        (replacer ? " cit-cfg-replaced" : "") +
        '" role="button" tabindex="' +
        (locked ? "-1" : "0") +
        '" aria-pressed="' +
        (on && !replacer ? "true" : "false") +
        '" data-id="' +
        esc(mod.id) +
        '">' +
        // ⛔ A név és a pirula EGY tördelhető dobozban. A pirula a nyers flex-sorban
        // 82 px-es oszlopba préselte a modulnevet (mérve, 390 px-en ÉS asztalin is)
        // — pontosan az a csapda, amit a jóváhagyott kontraktus külön kiköt. Így a
        // pirula szűk helyen a NÉV ALÁ kerül (a kontraktus mobil-szabálya), és a
        // névoszlop megtartja a szélességét.
        '<span class="cit-cfg-name">' +
        '<span class="cit-cfg-label">' +
        esc(tr(mod.label)) + // 3/10 (Elek HR: the „Prilagodit ću” rows in Hungarian)
        "</span>" +
        // ⭐ Kontraktus §2 (C változat): a SOR mondja meg MIT. A pirula csak akkor
        // látszik, ha a modult a FÜGGŐSÉG hozta be — egy sajátkezű választás nem
        // „együtt jár". A láthatóságot a syncDeps() kapcsolja.
        '<span class="cit-cfg-deptag" hidden>' + I.link + "<span>" + tr("együtt jár") + "</span></span>" +
        "</span>" +
        tag +
        '<span class="cit-cfg-price">' +
        (replacer ? "" : mod.price ? "+" + fmt(mod.price) : mod.spine ? tr("az árban") : "") +
        "</span>" +
        '<span class="cit-cfg-sw" aria-hidden="true"></span>' +
        "</div>"
    );
    rowsById[mod.id] = r;
    var wrap = el('<div class="cit-cfg-rowbox"></div>');
    wrap.appendChild(r);
    // ADR-0361 (plan „portal-sync” A): what comes WITH the module, visible without the
    // (i) — the lead's real hesitation is "egy második naptár", and the answer belongs
    // under the row. Its OWN line right after the row (inside the name column it
    // overlapped the (i) and the tag at 390 px — measured); hidden while the row is off.
    if (mod.incl) {
      wrap.appendChild(
        el(
          '<div class="cit-cfg-incl"><span class="cit-cfg-incl__t">' + I.sync + "<span>" + esc(tr(mod.incl.label)) + "</span></span>" +
            mod.incl.tags.map(function (t) { return '<span class="cit-cfg-incl__tag">' + esc(t) + "</span>"; }).join("") +
            "</div>"
        )
      );
    }
    // A magyarázó sáv SAJÁT sorban, a kapcsoló-sor ALATT. ⛔ Nem a flex-sorba:
    // 100%-os szélességgel a nevet szűk oszlopba préselné és kilógna a kártyából
    // (a terv-körben mérve, a jóváhagyott kontraktus külön kiköti).
    var rail = el('<div class="cit-cfg-deprail" hidden>' + I.link + "<span></span></div>");
    wrap.appendChild(rail);
    railById[mod.id] = rail;
    // Info disclosure: a plain one-liner about what the module DOES + a
    // "show me on the page" jump — the ask behind the icon (2026-08-19).
    if (mod.desc) {
      var infoBtn = el(
        '<button class="cit-cfg-inf" type="button" aria-expanded="false" aria-label="' +
          tr("Mi ez?") +
          '">' +
          I.info +
          "</button>"
      );
      r.insertBefore(infoBtn, r.querySelector(".cit-cfg-tag"));
      var descEl = el(
        '<div class="cit-cfg-desc" hidden><p>' +
          esc(tr(mod.desc)) +
          "</p>" +
          '<button class="cit-cfg-see" type="button">' +
          I.eye +
          "<span>" + tr("Megnézem az oldalon") + "</span></button></div>"
      );
      wrap.appendChild(descEl);
      infoBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        var opening = descEl.hasAttribute("hidden");
        if (opening) {
          descEl.removeAttribute("hidden");
          infoBtn.setAttribute("aria-expanded", "true");
          track("module_info", { module: mod.id });
        } else {
          descEl.setAttribute("hidden", "");
          infoBtn.setAttribute("aria-expanded", "false");
        }
      });
      descEl.querySelector(".cit-cfg-see").addEventListener("click", function (e) {
        e.stopPropagation();
        // If the module is off, seeing it means turning it on first.
        if (!selected[mod.id] && !locked) {
          toggle();
        } else {
          // Phone bottom-sheet covers most of the page — slide it away for the
          // full view; the edge tab brings the panel (and the state) back.
          if (window.matchMedia && window.matchMedia("(max-width: 560px)").matches) collapse();
          revealChange(mod);
        }
        track("module_see", { module: mod.id });
      });
    }
    if (locked) return wrap;
    function toggle() {
      var next = !selected[mod.id];
      // ⛔ ADR-0192 ④.2 · kontraktus §6: amíg egy bekapcsolt modul IGÉNYLI, ez a
      // sor nem vehető le. BLOKKOL, nem kaszkádol — a vevő döntse el, mit ad fel.
      if (!next) {
        var held = dependentsOf(mod.id);
        if (held.length) {
          // A magyarázat ITT szólal meg (a felugró szerepe a lead-keretben), és
          // kint is marad: a vevő ne legyen kénytelen újra nekifutni, hogy lássa.
          depRevealed[mod.id] = true;
          syncDeps();
          nudgeDeps(held);
          return;
        }
      }
      // ⭐ KÉT FÁZIS, és ez a lényeg (ugyanaz az ok, mint az applyPreset-nél): a
      // festés a `selected` térképből olvas, ezért előbb a TELJES kiválasztásnak
      // rendeződnie kell. Egy félig frissített térképből festve a lánc közepe
      // rossz állapotot kapna.
      var before = setOf(selectedIds());
      // ── 1. FÁZIS — a kiválasztás rendeződik, DOM-hoz még nem nyúlunk ─────────
      selected[mod.id] = next;
      selfPicked[mod.id] = next;
      if (next) {
        // A kötelező párjai VELE jönnek be, tranzitívan — és a soruk kimondja,
        // miért. Így a fizetendő összeg (ami a kiválasztott halmazon iterál) már
        // a helyes árat adja: a „990 a képernyőn, 2 170 a terhelésen" meg sem
        // születik.
        depClosure([mod.id]).forEach(function (id) {
          if (selected[id]) return;
          selected[id] = true;
          selfPicked[id] = false; // a függőség hozta — ő viseli a pirulát
        });
      } else {
        // §5 — a vezérlő kikapcsolása VISSZAVESZI, amit behozott. KEEP = a
        // sajátkezűleg választottak (+ a gerinc) zárványa; ami ezen kívül esik,
        // azért a vevő nem fizethet, mert sosem választotta.
        var keep = setOf(
          depClosure(
            selectedIds().filter(function (x) {
              var d = defOf(x);
              return selfPicked[x] || !!(d && d.spine);
            }),
          ),
        );
        selectedIds().forEach(function (id) {
          if (!keep[id]) selected[id] = false;
        });
      }
      // ── 2. FÁZIS — minden MEGVÁLTOZOTT sort a rendezett állapotból festünk ───
      MODULES.forEach(function (m2) {
        if (!!before[m2.id] === !!selected[m2.id]) return;
        applyModule(m2, selected[m2.id]);
        setRow(m2, selected[m2.id]); // the tag follows the state (see setRow)
        // Toggling a module that REPLACES another (booking → enquiry) changes the
        // other row too, so refresh the affected rows rather than only this one.
        if (m2.supersedes) refreshSuperseded(m2.supersedes);
        track(selected[m2.id] ? "module_add" : "module_remove", { module: m2.id });
        // Barion Pixel (Full): a kosár mozgása. A tétel ugyanabból a függvényből
        // épül, mint a pénztár-események sorai — nem külön kiszámolva. ⛔ A
        // függőség-modul IS tétel: a kosár-esemény különben kevesebbet jelentene
        // a kapunak, mint amit a vevő valójában fizet.
        px(selected[m2.id] ? "addToCart" : "removeFromCart", pxItem(m2));
      });
      r.setAttribute("aria-pressed", next ? "true" : "false");
      if (next) revealChange(mod); // see-the-change feedback (present + sample)
      markCustom();
      updateSummary();
    }
    r.addEventListener("click", function (e) {
      // Inner buttons (info) handle themselves.
      if (e.target && e.target.closest && e.target.closest(".cit-cfg-inf")) return;
      toggle();
    });
    r.addEventListener("keydown", function (e) {
      if (e.target !== r) return; // Enter on the inner info button stays there
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
    return wrap;
  }

  /**
   * Switch packages — in TWO PHASES, and that ordering is the whole point.
   *
   * The bug it fixes (owner report, twice): switching between the three packages
   * changed the price but not the page — "mintha egymást kioltanák". Cause: this
   * used to PAINT each module (applyModule) and only THEN record its new state, so
   * every paint read a half-updated `selected` map. Since a section follows the OR
   * of every module that owns its anchor, a stale map keeps sections the new package
   * dropped and withholds the ones it adds.
   *
   * So: settle the entire selection first, then paint from the settled state.
   */
  function applyPreset(p) {
    var set = {};
    p.modules.forEach(function (id) {
      set[id] = true;
    });
    // PHASE 1 — the whole selection, no DOM touched yet.
    MODULES.forEach(function (m) {
      selected[m.id] = !!set[m.id] || !!(m.spine && m.present); // backbone always on
      // A csomag tételei a vevő SAJÁT választásai — egy kattintással, de kimondva.
      selfPicked[m.id] = selected[m.id];
    });
    // ADR-0192: a csomag kötelező párjai is bejönnek. A katalógus-lint állítja,
    // hogy MINDEN preset érvényes (a `module_sales_disabled` szimulálásával is),
    // tehát ez ma nem tesz hozzá semmit — de fail-closed: ha egy jövőbeli csomag
    // mégis sértene, a kosár nem küldene be olyan halmazt, amit a szerver-kapu
    // utána elutasít.
    depClosure(selectedIds()).forEach(function (id) {
      if (selected[id]) return;
      selected[id] = true;
      selfPicked[id] = false;
    });
    // PHASE 2 — paint every module from the settled state.
    MODULES.forEach(function (m) {
      applyModule(m, selected[m.id]);
      setRow(m, selected[m.id]);
    });
    // Replacement rows (booking → enquiry) repaint last: their label depends on
    // what else ended up selected.
    MODULES.forEach(function (m) {
      if (m.supersedes) refreshSuperseded(m.supersedes);
    });
    setActivePreset(p.id);
    updateSummary();
  }

  // ── domain step (ADR-0020) ──────────────────────────────────────────────────
  // Default = platform subdomain (in the price, zero friction). Custom domain
  // through us = yearly fee + minimum 24-month subscription commitment; we offer
  // free-sounding candidates with a PRELIMINARY availability check (server-side).
  var DOM = CFG.domain || null;
  var domainType = "citoviso_sub"; // "citoviso_sub" | "citoviso_registered" | "own"
  var setDomainType = function () {}; // wired with the domain step (below)
  var domainName = DOM ? DOM.sub : null;
  var domainListLoaded = false;
  // ADR-0032: buyer-chosen platform subdomain state.
  var subHost = DOM ? DOM.sub : null; // last VALID chosen host (label + base)
  var subOk = true; // is the current subdomain label available?
  var cfgStep = 1; // ADR-0395: 1 = package, 2 = address, 3 = pay
  var prepareAddress = function () {}; // wired with the address step (below)
  /** ADR-0395: „Tovább” waits while the address step is still finding or editing a name. */
  function refreshNext() {
    var b = panel.querySelector(".cit-cfg-next");
    // Without any name on offer (the registrar did not answer) the platform address carries
    // the order — the buyer is never stuck on this step.
    if (b) b.disabled = cfgStep === 2 && (addrLoading || (addrEditing && !!addrCand) || (addrMode === "own" && !domainName));
  }

  // ADR-0109, mirrored from pricing.ts. Two separate questions now:
  //   (a) MAY this package have a custom domain at all — the entry threshold,
  //   (b) what it costs — a flat monthly fee, the same for everyone.
  // ⛔ (a) is judged on the LIST total (monthlyTotal()), never on the offer price:
  // a temporary discount must not buy a lasting entitlement (owner: "kedvezmények
  // nélkül"). An old manifest without minPackageMonthly degrades to "not offered".
  //
  // ADR-0360 (mirrored from pricing.ts): the fee is per ENDING (DOM.tlds), and it is 0 when
  // the selection covers the lowest domain-carrying package (DOM.pkgModules — null when the
  // market does not offer the domain as package content) and the ending is marked
  // free-in-package. A threshold of 0 means "no threshold", not "not offered".
  function domainTldOf(name) {
    if (!DOM || !DOM.tlds || !name) return null;
    var d = String(name).trim().toLowerCase();
    var best = null;
    DOM.tlds.forEach(function (t) {
      if (d.length > t.tld.length && d.slice(-t.tld.length) === t.tld && (!best || t.tld.length > best.tld.length)) best = t;
    });
    return best;
  }
  function domainIsPackage() {
    if (!DOM || !DOM.pkgModules) return false;
    return DOM.pkgModules.every(function (id) { return !!selected[id]; });
  }
  function domainEligible() {
    if (!DOM || (DOM.tlds && !DOM.tlds.length)) return false;
    if (!(DOM.minPackageMonthly > 0)) return true;
    return monthlyTotal() >= DOM.minPackageMonthly || domainIsPackage();
  }
  /**
   * Frozen plan design-refs/console/package-domain-badge (owner 2026-10-12 „B”, DYNAMIC): the
   * endings that make the own address FREE as package content. Empty when the market switch is
   * off (DOM.pkgModules null) or no ending is marked „Csomagban ingyen” — then there is no badge,
   * no lead line and no „benne” anywhere: everything below reads only this, never a constant.
   */
  function freePkgTlds() {
    if (!DOM || !DOM.pkgModules || !DOM.tlds) return [];
    return DOM.tlds.filter(function (t) { return t.freeInPackage; }).map(function (t) { return t.tld; });
  }
  /** Does this preset's module list cover the domain-carrying set (and is any ending free)? */
  function presetCarriesDomain(p) {
    if (!freePkgTlds().length) return false;
    var have = {};
    (p.modules || []).forEach(function (id) { have[id] = true; });
    return DOM.pkgModules.every(function (id) { return !!have[id]; });
  }
  function domainBadgeText() {
    return tr("+ saját {tld} cím").replace("{tld}", freePkgTlds().join("/"));
  }
  function domainFeeMonthly() {
    if (!DOM) return 0;
    var t = (domainType === "citoviso_registered" && domainTldOf(domainName)) || (DOM.tlds && DOM.tlds[0]) || null;
    if (!t) return DOM.customMonthly || 0;
    return t.freeInPackage && domainIsPackage() ? 0 : t.monthly;
  }
  /**
   * How much more the buyer must add to reach the entry threshold.
   *
   * ⛔ It used to also PICK the modules and a button turned them on. The owner
   * killed that (2026-09-08): "Írja ki, hogy még minimum X forint értékben
   * válasszon a modulok közül." Two reasons it was wrong: the card never named
   * what it was about to switch on, and the picker sorted by DESCENDING price,
   * so it added 2 370 Ft where 2 150 Ft would do — while its own comment claimed
   * "cheapest-first". What the buyer buys is the buyer's choice.
   */
  function domainGap() {
    return Math.max(0, (DOM ? DOM.minPackageMonthly : 0) - monthlyTotal());
  }

  /**
   * ADR-0395 (frozen plan design-refs/console/rendeles-egyszerusitett, owner 2026-10-19 „A”):
   * the address step offers ONE registrar-verified free own name — pre-selected when the
   * selection carries it as package content, behind „Kérem a saját címet” otherwise. The
   * platform address is never a choice: it is a fixed line that follows the chosen name's
   * label. The commitment terms live in the „Feltételek” popup (read from the live /pricing
   * values), not as standing text on the panel — the fixed sentences contradicted each other
   * every time the settings moved.
   */
  var addrCand = null; // { domain, availability } — the one name on offer
  var addrWant = false; // does the order carry the own name
  var addrWantTouched = false; // the buyer flipped the switch or typed a name — never overridden
  var addrEditing = false;
  var addrLoading = false;
  // ADR-XXXX (frozen plan design-refs/console/meglevo-domain, owner 2026-12-01 „A”): the address
  // step is a list of THREE options — platform address · new own name · „I already have a domain
  // / site — connect it”. null = not chosen by the buyer: follows the package (own name when it
  // is package content). The third option carries the recognised EXISTING domain.
  var addrMode = null; // null | "sub" | "reg" | "own"
  var ownCand = null; // { domain, registered, provider, mail, hasSite } — the recognised existing domain
  var baseHost = subHost; // the platform address without an own name (the trial's, if renamed)
  var subFollowLabel = null; // label the platform address was last derived from
  var subFollowSeq = 0;
  function addrIncluded() {
    var t = addrCand ? domainTldOf(addrCand.domain) : null;
    return freePkgTlds().length > 0 && domainIsPackage() && (!t || t.freeInPackage);
  }
  function refreshDomainTerms() {
    if (!DOM) return;
    var okE = domainEligible();
    if (!addrWantTouched) addrWant = addrIncluded();
    var reg = okE && addrWant && !!addrCand && addrMode !== "own";
    var own = !reg && addrMode === "own" && !!DOM.ownOffered;
    var ownOk = own && !!ownCand && ownCand.registered;
    domainType = reg ? "citoviso_registered" : own ? "own" : "citoviso_sub";
    if (reg) followSubLabel(addrCand.domain);
    else if (ownOk) followSubLabel(ownCand.domain);
    else {
      subFollowLabel = null;
      subHost = baseHost;
    }
    domainName = reg ? addrCand.domain : own ? (ownOk ? ownCand.domain : null) : subHost;
    paintAddress();
    refreshNext();
  }
  /** The platform address takes the own name's label (owner: „a választott címet próbáljuk
   *  ráilleszteni a citoviso-s címre is”); a taken label falls back to „<label>-szallas”, then
   *  to the address the site has now. The server re-checks it at order time (ADR-0032). */
  function followSubLabel(domain) {
    var label = String(domain).split(".")[0];
    if (!DOM.subCheckUrl || label === subFollowLabel) return;
    subFollowLabel = label;
    var seq = ++subFollowSeq;
    var tryLabel = function (l, next) {
      fetch(DOM.subCheckUrl + "?label=" + encodeURIComponent(l))
        .then(function (r) {
          return r.json();
        })
        .then(function (j) {
          if (seq !== subFollowSeq) return;
          if (j && j.ok) {
            subHost = j.host;
            paintAddress();
          } else next();
        })
        .catch(function () {
          if (seq === subFollowSeq) next();
        });
    };
    tryLabel(label, function () {
      tryLabel(label + "-szallas", function () {
        subHost = baseHost;
        paintAddress();
      });
    });
  }
  function paintAddress() {
    var sec = panel.querySelector(".cit-cfg-dsec");
    if (!sec) return;
    var okE = domainEligible();
    var inc = addrIncluded();
    var reg = domainType === "citoviso_registered";
    var own = domainType === "own";
    var lead = sec.querySelector(".cit-cfg-alead");
    var card = sec.querySelector(".cit-cfg-dcard");
    var mode = reg ? "reg" : own ? "own" : "sub";
    Array.prototype.forEach.call(sec.querySelectorAll(".cit-cfg-aopt"), function (o) {
      var on = o.getAttribute("data-o") === mode;
      o.classList.toggle("cit-cfg-aopt--on", on);
      var r = o.querySelector(".cit-cfg-aopt__h");
      if (r) r.setAttribute("aria-checked", on ? "true" : "false");
    });
    var regRow = sec.querySelector('.cit-cfg-aopt[data-o="reg"]');
    var ownRow = sec.querySelector('.cit-cfg-aopt[data-o="own"]');
    if (ownRow) ownRow.hidden = !DOM.ownOffered;
    var subHostEl = sec.querySelector(".cit-cfg-aopt__host");
    if (subHostEl) subHostEl.textContent = (own || reg ? baseHost : subHost) || "";
    if (regRow) {
      var tldName = (freePkgTlds()[0] || (DOM.tlds && DOM.tlds[0] && DOM.tlds[0].tld) || "").replace(/^\./, ".");
      regRow.querySelector(".cit-cfg-aopt__t").textContent = tr("Új saját {tld} cím").replace("{tld}", tldName);
      var rp = regRow.querySelector(".cit-cfg-aopt__p");
      regRow.classList.toggle("cit-cfg-aopt--off", !okE);
      if (!okE) {
        rp.className = "cit-cfg-aopt__p";
        rp.textContent = DOM.minPackageMonthly > 0
          ? tr("Saját címet legalább {min}/hó csomaghoz kérhet; az oldala most a citoviso-s címen indul.").replace("{min}", fmt(DOM.minPackageMonthly))
          : tr("Ezen a piacon most nem kínáljuk");
      } else {
        var ct = addrCand ? domainTldOf(addrCand.domain) : null;
        var cfee = ct ? (ct.freeInPackage && domainIsPackage() ? 0 : ct.monthly) : DOM.customMonthly || 0;
        rp.className = "cit-cfg-aopt__p" + (cfee ? " cit-cfg-aopt__p--fee" : "");
        rp.textContent =
          (cfee === 0 ? tr("benne a csomagban") : "+" + fmt(cfee) + tr("/hó")) +
          " · " + tr("{months} hónap hűség").replace("{months}", String(DOM.minCommitmentMonths));
      }
    }
    if (!okE) {
      lead.textContent = "";
    } else {
      lead.textContent = inc
        ? tr("A csomagjához saját {tld} cím jár. Ezt a szabad nevet foglaltuk le Önnek:").replace("{tld}", freePkgTlds().join("/"))
        : tr("Saját címet is kérhet az oldalához. Ez a név szabad:");
    }
    var nameEl = card.querySelector(".cit-cfg-dcard__name");
    var stEl = card.querySelector(".cit-cfg-dcard__st");
    if (addrLoading) {
      nameEl.textContent = tr("Szabad név keresése…");
      stEl.innerHTML = "";
    } else if (addrCand) {
      nameEl.textContent = addrCand.domain;
      var t = domainTldOf(addrCand.domain);
      var fee = t ? (t.freeInPackage && domainIsPackage() ? 0 : t.monthly) : DOM.customMonthly || 0;
      stEl.innerHTML =
        '<span class="cit-cfg-dok">' + I.check + esc(addrCand.availability === "free" ? tr("szabad") : tr("ellenőrizzük")) + "</span>" +
        (fee === 0
          ? '<span class="cit-cfg-dok">' + esc(tr("benne a csomagban · {p}").replace("{p}", fmt(0))) /* 3/10: „0 Ft” on a euro page */ + "</span>"
          : '<span class="cit-cfg-dfee">+' + esc(fmt(fee)) + esc(tr("/hó")) + "</span>");
    } else {
      nameEl.textContent = "";
      stEl.textContent = tr("Most nem találtunk szabad nevet — adjon meg egyet lent.");
    }
    card.classList.toggle("cit-cfg-dcard--off", !reg);
    var edit = card.querySelector(".cit-cfg-dedit");
    edit.hidden = !addrEditing;
    var openBtn = card.querySelector(".cit-cfg-dedit__open");
    openBtn.textContent = addrEditing ? tr("Maradok ennél") : tr("Másik nevet szeretnék");
    // An older backend without the check endpoint cannot verify a typed name — no field then.
    openBtn.hidden = (addrEditing && !addrCand) || !DOM.checkUrl;
    var line = sec.querySelector(".cit-cfg-dsubline");
    var hostB = "<b>" + esc(subHost || "") + "</b>";
    line.innerHTML = reg
      ? tr("Mindig megmarad a citoviso-s cím is: {host} — a saját címre irányít.").replace("{host}", hostB)
      : own
        ? ownCand && ownCand.hasSite
          ? tr("Amíg az átkötés tart, az új honlap a {host} címen már él. A régi honlapja addig változatlanul megy, és az átkötés pillanatában cserélődik.").replace("{host}", hostB)
          : tr("Amíg az átkötés tart, az új honlap a {host} címen már él.").replace("{host}", hostB)
        : tr("Az oldala ezen a címen érhető el: {host}").replace("{host}", hostB);
    paintOwnOut();
    // ADR-0356: on the trialist's checkout the once-free rename stays for the case with no own name.
    var ren = sec.querySelector(".cit-cfg-ren");
    if (ren) ren.hidden = reg || own;
    line.hidden = !!ren && !reg && !own;
  }
  /** ADR-XXXX: the third option's result — what the machine recognised about the existing domain. */
  function paintOwnOut() {
    var out = panel.querySelector(".cit-cfg-oown__out");
    if (!out) return;
    if (!ownCand) return;
    var c = ownCand;
    if (!c.registered) {
      out.className = "cit-cfg-oown__out";
      out.innerHTML =
        "<p>" + esc(tr("{domain} még senkié — ezt nem tudjuk átkötni, mert nincs kitől.").replace("{domain}", c.domain)) + "</p>" +
        (domainEligible() && domainTldOf(c.domain)
          ? '<button type="button" class="cit-cfg-oown__buy" data-domain="' + esc(c.domain) + '">' + esc(tr("Új saját cím ezzel a névvel")) + "</button>"
          : "");
      return;
    }
    var row = function (k, v) {
      return "<dt>" + esc(k) + "</dt><dd>" + v + "</dd>";
    };
    var you = c.oneClick
      ? tr("Egy jóváhagyó kattintás a szolgáltatójánál (fizetés után kérjük).")
      : tr("Fizetés után a Webcím fülön megadja a szolgáltatói belépését, a többit mi intézzük.");
    out.className = "cit-cfg-oown__out cit-cfg-oown__out--ok";
    out.innerHTML =
      '<span class="cit-cfg-dok">' + I.check + esc(tr("Megtaláltuk")) + "</span><dl>" +
      row(tr("Cím"), "<b>" + esc(c.domain) + "</b>") +
      row(tr("Kezeli"), esc(c.provider || tr("ismeretlen szolgáltató"))) +
      row(tr("Levelezés"), c.mail ? esc(c.mail) + " — " + esc(tr("nem nyúlunk hozzá")) : esc(tr("nincs"))) +
      row(tr("Mostani honlap"), c.hasSite ? esc(tr("van — az új honlap váltja")) : esc(tr("nincs"))) +
      row(tr("Önnek"), esc(you)) +
      "</dl>";
  }
  /** The „Feltételek” popup: today's /pricing values, nothing written into the panel. */
  function domainTermsHtml() {
    var months = String(DOM.minCommitmentMonths);
    var t = (addrCand && domainTldOf(addrCand.domain)) || (DOM.tlds && DOM.tlds[0]) || null;
    var outside = t ? t.monthly : DOM.customMonthly || 0;
    var inc = addrIncluded();
    var noFloor = !(DOM.minPackageMonthly > 0);
    var buyout = DOM.buyoutPrice > 0 ? fmt(DOM.buyoutPrice) : null;
    var rows = [
      [tr("Díj"), inc ? tr("a csomag része ({p})").replace("{p}", fmt(0)) : fmt(outside) + tr("/hó")],
      [tr("Hűségidő"), tr("{months} hónap").replace("{months}", months)],
      [tr("Utána"), tr("a név vételár nélkül az Öné, ha lemond")],
      [
        tr("Korábbi lemondás"),
        (noFloor ? "" : tr("a hátralévő hónapok díja fizetendő; ")) +
          (buyout ? tr("ha a nevet elviszi, a vételára {price}").replace("{price}", buyout) : tr("ha a nevet elviszi, a vételára fizetendő")),
      ],
    ];
    if (inc) rows.push([tr("Kisebb csomagnál"), tr("a név díja {price}/hó").replace("{price}", fmt(outside))]);
    return (
      '<div class="cit-cfg-dpop__box" role="document"><h4>' + esc(tr("A saját cím feltételei")) + "</h4><dl>" +
      rows.map(function (r) {
        return "<dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd>";
      }).join("") +
      "</dl><p>" + esc(tr("Ezek a ma érvényes feltételek; a megrendeléskor rögzülnek.")) + "</p>" +
      '<button type="button" class="cit-cfg-dpop__ok">' + esc(tr("Rendben")) + "</button></div>"
    );
  }

  /** ADR-0356: the trial site's address + the once-free change (contract proba-c/4a). */
  function renameBlockHtml() {
    return (
      '<div class="cit-cfg-ren">' +
      '<div class="cit-cfg-ren__now"><span class="cit-cfg-ren__host">' + esc(DOM.subLabel + DOM.subBase) + "</span>" +
      '<span class="cit-cfg-ren__free">' + tr("Ingyen megváltoztatható") + "</span></div>" +
      '<p class="cit-cfg-ren__when">' +
      (CONT.lapsed
        ? tr("A próba véget ért: a folytatáskor most egyszer, ingyen választhat másik címet. A cím ezután marad.")
        : tr("A próba alatt megrendelve most egyszer, ingyen választhat másik címet. A cím ezután marad.")) +
      "</p>" +
      '<div class="cit-cfg-ren__edit" hidden>' +
      '<label class="cit-cfg-ren__lbl">' + tr("Új cím") +
      '<span class="cit-cfg-sub__in"><input class="cit-cfg-ren__in" type="text" spellcheck="false" ' +
      'autocapitalize="off" autocorrect="off" maxlength="80" placeholder="' + esc(tr("pl. zamardi-udulo")) + '">' +
      '<span class="cit-cfg-sub__base">' + esc(DOM.subBase) + "</span></span></label>" +
      '<p class="cit-cfg-ren__msg" aria-live="polite"></p>' +
      '<div class="cit-cfg-ren__acts">' +
      '<button type="button" class="cit-cfg-ren__apply">' + tr("Ezt választom") + "</button>" +
      '<button type="button" class="cit-cfg-ren__cancel">' + tr("Marad a mostani") + "</button></div></div>" +
      '<div class="cit-cfg-ren__acts cit-cfg-ren__openrow">' +
      '<button type="button" class="cit-cfg-ren__open">' + tr("Megváltoztatom a címet") + "</button></div>" +
      '<div class="cit-cfg-ren__fate" hidden></div>' +
      "</div>"
    );
  }

  function domainSectionHtml() {
    if (!DOM) return "";
    var optHead = function (o, title, sub, price) {
      return (
        '<div class="cit-cfg-aopt__h" role="radio" tabindex="0" aria-checked="false" data-pick="' + o + '">' +
        '<span class="cit-cfg-aopt__r"></span><span class="cit-cfg-aopt__x">' +
        '<span class="cit-cfg-aopt__t">' + esc(title) + "</span>" +
        '<span class="cit-cfg-aopt__s">' + esc(sub) + "</span>" +
        '<span class="cit-cfg-aopt__p">' + esc(price) + "</span></span></div>"
      );
    };
    return (
      '<div class="cit-cfg-dsec">' +
      '<p class="cit-cfg-atop">' + esc(tr("Három lehetőség közül választhat. Később is átválthat a Webcím fülön.")) + "</p>" +
      '<div class="cit-cfg-aopts" role="radiogroup" aria-label="' + esc(tr("Cím")) + '">' +
      '<div class="cit-cfg-aopt" data-o="sub">' +
      optHead("sub", tr("Citoviso-s cím"), tr("Azonnal él, nincs vele teendő."), tr("benne a csomagban")) +
      '<div class="cit-cfg-aopt__b"><div class="cit-cfg-aopt__host"></div></div></div>' +
      '<div class="cit-cfg-aopt" data-o="reg">' +
      optHead("reg", tr("Új saját cím"), tr("Mi vesszük meg és állítjuk be az Ön nevére szóló címet."), "") +
      '<div class="cit-cfg-aopt__b">' +
      '<p class="cit-cfg-alead"></p>' +
      '<div class="cit-cfg-dcard">' +
      '<div class="cit-cfg-dcard__name"></div>' +
      '<div class="cit-cfg-dcard__st"></div>' +
      // Own name (tulaj, 2026-08-21) — ONE field, an explicit check, one alternative on a taken name.
      '<div class="cit-cfg-dedit" hidden>' +
      '<div class="cit-cfg-own__row">' +
      '<input class="cit-cfg-own__in" type="text" spellcheck="false" autocapitalize="off" ' +
      'autocorrect="off" inputmode="url" placeholder="' + esc(tr("pelda") + ((DOM && DOM.tlds && DOM.tlds[0] && DOM.tlds[0].tld) || ".hu")) + '" aria-label="' + tr("Saját domain név") + '">' +
      '<button class="cit-cfg-own__btn" type="button">' + tr("Ellenőrzés") + "</button>" +
      "</div>" +
      '<p class="cit-cfg-own__status" aria-live="polite"></p>' +
      "</div>" +
      '<div class="cit-cfg-dlinks">' +
      '<button type="button" class="cit-cfg-dedit__open">' + tr("Másik nevet szeretnék") + "</button>" +
      '<button type="button" class="cit-cfg-dterms__open">' + tr("Feltételek") + "</button>" +
      "</div></div></div></div>" +
      '<div class="cit-cfg-aopt" data-o="own"' + (DOM.ownOffered ? "" : " hidden") + ">" +
      optHead("own", tr("Van már domainem / honlapom — átkötném"), tr("A meglévő címére tesszük az új honlapot. A levelezése nem változik."), tr("díjmentes · hűségidő nélkül")) +
      '<div class="cit-cfg-aopt__b">' +
      '<label class="cit-cfg-oown__lbl" for="cit-cfg-oown-in">' + esc(tr("Melyik címen fut most a honlapja (vagy melyik domain az Öné)?")) + "</label>" +
      '<div class="cit-cfg-own__row">' +
      '<input id="cit-cfg-oown-in" class="cit-cfg-own__in cit-cfg-oown__in" type="text" spellcheck="false" autocapitalize="off" ' +
      'autocorrect="off" inputmode="url" placeholder="' + esc(tr("pelda") + ((DOM.tlds && DOM.tlds[0] && DOM.tlds[0].tld) || ".hu")) + '">' +
      '<button class="cit-cfg-own__btn cit-cfg-oown__btn" type="button">' + tr("Ellenőrzés") + "</button>" +
      "</div>" +
      '<div class="cit-cfg-oown__out" aria-live="polite"></div>' +
      "</div></div>" +
      "</div>" +
      '<p class="cit-cfg-dsubline"></p>' +
      (CONT ? renameBlockHtml() : "") +
      '<div class="cit-cfg-dpop" role="dialog" aria-modal="true" aria-label="' + tr("Feltételek") + '" hidden></div>' +
      "</div>"
    );
  }

  var scrim = el('<div class="cit-cfg-scrim"></div>');
  /* ADR-0408 (frozen plan: assets/design-refs/prospect-page/arak-gomb/, variant B): the
   * pill answers "mennyibe kerül?" itself — the cheapest package's MONTHLY LIST price, the
   * same figure its card shows on the monthly cycle. Never the one-off offer price (that is
   * the first payment, not what it costs), never a typed-in number. No package or no price
   * → no second line, the label stands alone. */
  var launchFrom = PRESETS.reduce(function (min, p) {
    var m = presetMonthly(p);
    return m > 0 && (min === null || m < min) ? m : min;
  }, null);
  var launchFromText = launchFrom === null ? "" : tr("havi {price}-tól").replace("{price}", fmt(launchFrom));
  var launch = el(
    '<button class="cit-cfg-launch' + (launchFromText ? " cit-cfg-launch--from" : "") + '" type="button" aria-label="' +
      esc(tr("Árak és rendelés") + (launchFromText ? " — " + launchFromText : "")) + '">' +
      I.spark +
      '<span class="cit-cfg-launch__lbl">' + esc(tr("Árak és rendelés")) +
      (launchFromText ? '<small class="cit-cfg-launch__from">' + esc(launchFromText) + "</small>" : "") +
      "</span>" +
      // package-domain-badge B: the pill names the free own address when ANY package carries it.
      (PRESETS.some(presetCarriesDomain) ? '<em class="cit-cfg-launch__tag">' + esc(domainBadgeText()) + "</em>" : "") +
      "</button>"
  );
  // ── ADR-0342: the free-trial entry beside the order pill (frozen plan:
  // assets/design-refs/prospect-page/proba-gomb/, variant B) ─────────────────────
  // ONE unit with the order pill: left = trial, right = order, one row. Two fixed
  // buttons moved in lockstep rather than one wrapper, because the order pill itself must
  // stay the fixed `.cit-cfg-launch` every guard taps and measures. No manifest entry (the
  // trial is off, the lead had one, or this is the operator preview) → no trial pill, and
  // the order pill stands alone exactly as before (README 5).
  var TRIAL =
    CFG.trial && CFG.trial.enabled && CFG.trial.url && Number(CFG.trial.days) >= 1 ? CFG.trial : null;
  var TRIAL_DAYS = TRIAL ? Math.round(Number(TRIAL.days)) : 0;
  // ADR-0593: the lead's letter carried the trial login → every trial entry opens the login page.
  var TRIAL_LOGIN = TRIAL && typeof TRIAL.loginUrl === "string" && /^https?:\/\//.test(TRIAL.loginUrl) ? TRIAL.loginUrl : "";
  // ADR-0440 (kerdes-inditas): the price card + questions block's facts (cold lead page only),
  // and the visitor's package pick (set up with the block below; null until then).
  var ASK = CFG.ask && typeof CFG.ask === "object" ? CFG.ask : null;
  // p-lap-vegleges: the link's plans (number, address, picture) — see the block near mount().
  // The cold lead page only (the ask block's page — never /folytatas or /configure).
  var PLANS = ASK && !CFG.continuation && CFG.plans && CFG.plans.list && CFG.plans.list.length >= 2 ? CFG.plans : null;
  var PICK = { plan: PLANS ? Number(PLANS.current) || 1 : 1, sel: 0 };
  var PICK_KEY = PLANS ? "cit-plan-pick:" + String(PLANS.key || "") : "";
  function planOf(n) {
    if (!PLANS) return null;
    for (var i = 0; i < PLANS.list.length; i++) if (Number(PLANS.list[i].n) === n) return PLANS.list[i];
    return null;
  }
  (function () {
    if (!PLANS) return;
    var v = 0;
    try {
      v = Number(window.sessionStorage.getItem(PICK_KEY) || 0);
    } catch (e) {
      v = 0;
    }
    if (planOf(v)) PICK.sel = v;
  })();
  var SEL = null;
  // proba-C: the trial campaign mail's links (trialCampaignEmail.ts) — `forras=proba` on both,
  // `proba=nyit` on the "try it" button.
  var PAGE_QS = (function () {
    try {
      return new URLSearchParams(window.location.search);
    } catch (_e) {
      return null;
    }
  })();
  var FROM_TRIAL_MAIL = !!PAGE_QS && PAGE_QS.get("forras") === "proba";
  var OPEN_TRIAL_ON_LOAD = !!PAGE_QS && PAGE_QS.get("proba") === "nyit";
  /** Every trial label carries the operator-set length (README 6) — never a literal number. */
  function trialN(s) {
    return String(s).split("{n}").join(String(TRIAL_DAYS));
  }
  var trialPill = null;
  if (TRIAL) {
    trialPill = el('<button class="cit-cfg-trialpill" type="button">' + I.gift + "<span></span></button>");
    // Owner 2026-11-05: „{n} nap ingyen” (and „{n} napig ingyen”) reads as the usual SaaS trial —
    // card first, pay when the days run out. Ours asks for nothing and charges nothing, and THAT
    // is what the pill says; the day count lives on the trial sheet it opens.
    // Two lines, like the order pill beside it („Árak és rendelés” + „havi … Ft-tól”, the shared
    // .cit-cfg-launch__from style), at EVERY width: the one-line „Próbálja ki ingyen, bankkártya
    // nélkül” (346–414 px) covered the title in the landscape-phone corner stack and the
    // card-sidebar card on the desktop (mock-trial-overlay-check ⑪, measured 2026-11-05).
    var trialLbl = trialPill.querySelector("span");
    trialLbl.className = "cit-cfg-launch__lbl";
    trialLbl.innerHTML =
      esc(tr("Ingyenes próba")) + '<small class="cit-cfg-launch__from">' + esc(tr("bankkártya nélkül")) + "</small>";
    trialPill.setAttribute("aria-label", tr("Próbálja ki ingyen, bankkártya nélkül"));
    trialPill.classList.add("cit-cfg-trialpill--two");
    trialPill.hidden = true; // follows the order pill — shown at mount
    launch.classList.add("cit-cfg-launch--pair");
  }
  var trialSheetOpen = false;
  // The browse-step header. On the trialist's continue-and-pay page (/p/<t>/folytatas,
  // CFG.continuation) "Ez az Ön leendő weboldala … Most nem fizet semmit" is false: the
  // site is already theirs and paying is why they came (Elek, 2026-10-09).
  function browseHead() {
    return CFG.continuation ? tr("Az Ön honlapja — folytatás") : tr("Válasszon csomagot");
  }
  /** proba-C: the trial's checkout facts (server-side, ContinuationInfo) or null. */
  var CONT = CFG.continuation && typeof CFG.continuation === "object" ? CFG.continuation : null;
  function browseSub() {
    if (CONT && CONT.lapsed) return tr("Válassza ki, mit kapcsoljunk vissza. Fizetni a következő lépésben fog.");
    return CFG.continuation
      ? tr("Válassza ki, mit tartson meg — azonnal látja. Fizetni a következő lépésben fog.")
      : tr("Válassza ki, mit mutasson — azonnal látja. Most nem fizet semmit.");
  }
  /** The trial pill follows the order pill's visibility; an open trial form hides both. */
  function syncTrialPill() {
    if (!trialPill) return;
    trialPill.hidden = launch.hidden || trialSheetOpen;
    trialPill.classList.toggle("cit-cfg-in", launch.classList.contains("cit-cfg-in"));
  }
  var panel = el(
    // ADR-0395: the trial continuation keeps its step-1 period switch + savings box (proba-c).
    '<aside class="cit-cfg-panel' + (CONT ? " cit-cfg-panel--cont" : "") + '" role="dialog" aria-label="' + tr("Az Ön oldala") + '">' +
      // Protruding edge tab: collapse/expand without losing the configuration.
      // ⛔ `title` as well as `aria-label`: measured (2026-09-14) the tab carried a
      // bare chevron with NO visible text and NO title, so a sighted mouse user got
      // no hover hint and no label at all — only a screen reader was told what it
      // does. (Whether it should also carry a VISIBLE label is a layout decision
      // and is left to the plan round.)
      '<button class="cit-cfg-handle" type="button" title="' + esc(tr("Panel elrejtése / megnyitása")) +
      '" aria-label="' + tr("Panel elrejtése / megnyitása") + '">' +
      I.chevR +
      "</button>" +
      '<div class="cit-cfg-head">' +
      // ADR-0395: three steps, one decision per screen — back arrow, title, progress.
      '<button class="cit-cfg-hback" type="button" hidden aria-label="' + tr("Vissza") + '">' + I.chevR + "</button>" +
      "<h2>" + esc(browseHead()) + "</h2>" +
      "<p>" + esc(browseSub()) + "</p>" +
      '<div class="cit-cfg-prog" aria-hidden="true"><i></i><i></i><i></i></div>' +
      '<span class="cit-cfg-progtxt"></span>' +
      '<button class="cit-cfg-close" type="button" aria-label="' + tr("Bezárás") + '">' +
      I.x +
      "</button></div>" +
      '<div class="cit-cfg-body">' +
      // proba-C: a lapsed trial is said FIRST — the site is paused, the price is the list price.
      (CONT && CONT.lapsed ? '<p class="cit-cfg-cnote cit-cfg-cnote--lapsed"></p>' : "") +
      '<div class="cit-cfg-q">' + tr("Milyen legyen az oldala?") + "</div>" +
      '<div class="cit-cfg-presets"></div>' +
      // Open by DEFAULT (tulaj, 2026-08-21): the prospect must see the itemised
      // switches and the price moving with them without hunting for a disclosure.
      // The button stays as the collapse control for anyone who wants it out of
      // the way; the preset cards above remain the one-click path.
      // Its own surface (tulaj, 2026-08-21): the itemised area is a DIFFERENT kind of
      // choice from the package cards above it (one-click package vs. switch-by-switch),
      // so it reads as its own workbench instead of a run-on list.
      '<div class="cit-cfg-custombox">' +
      // ADR-0395: CLOSED by default now — the switch list behind „Testre szabom” is the
      // optional path; on a phone the open list was ~1 700 px in a ~320 px window.
      '<button class="cit-cfg-customize" type="button" aria-expanded="false">' +
      // The item COUNT rides on the header, exactly as the preset cards carry
      // "Mit tartalmaz? (N szekció)". Elek FK-005a H-2: on a short viewport the panel
      // body was cut off right under this box's first group label, so the offer read as
      // an empty package — "nulla tétel, nincs rádiógombja és ára sem". The list was in
      // fact 12 rows long, below the fold of the body's own scroll. A number on the
      // header answers "is there anything in here?" even when nothing below it is
      // visible; it is written from the rendered rows, never from a separate tally.
      '<span class="cit-cfg-customize__txt"><b>' + tr("Testre szabom") + "</b>" +
      '<span class="cit-cfg-customize__n"></span>' +
      "<span>" + tr("Egyedi csomag — tételesen kiválasztom, mely szekciók jelenjenek meg") + "</span></span>" +
      '<span class="cit-cfg-chev" aria-hidden="true">' +
      I.chev +
      "</span></button>" +
      '<div class="cit-cfg-detail" hidden></div>' +
      "</div>" +
      // proba-C: what happens to the modules left out (trial) / that the trial ended (lapsed).
      // In the scrolling body, not the pinned foot: on a phone every foot line is a line
      // less of the package list.
      (CONT && !CONT.lapsed ? '<p class="cit-cfg-cnote"></p>' : "") +
      domainSectionHtml() +
      "</div>" +
      // Scroll cue: the body is a scroll container inside a fixed panel, and on a
      // 900 px screen the second step's taller footer squeezes it to ~280 px. Cut with
      // no cue, the content simply ENDS to the eye. Sits between the body and the foot
      // (zero-height wrapper), so it never scrolls away with the content.
      '<div class="cit-cfg-cuewrap"><div class="cit-cfg-scrollcue" hidden aria-hidden="true">' +
      I.chev +
      "</div></div>" +
      // Three-step footer (contract: design-refs/console/order-two-step, variant B,
      // owner 2026-09-26 — overrides period-toggle-step1 ①②):
      //   step 1 = packages + modules own the sheet; the foot is ONE row — a small
      //            Havi|Éves switch, the running total and "Tovább";
      //   step 2 = the money decision takes the sheet: Havi/Éves cards FIRST, the
      //            "MOST FIZETENDŐ" card, VAT, next charge, §A declaration;
      //   step 3 = WHO is buying (0029) + pay button (full surface).
      // Measured defect this replaces (owner's phone, 2026-09-26): the pinned money
      // block filled the 74vh bottom sheet and left ONE row of the package list.
      '<div class="cit-cfg-foot">' +
      // The step-2 region. It is the ONLY scroller on step 2; the action row
      // (.cit-cfg-step2) stays pinned under it. On the pay step the sum/VAT/next
      // charge still ride here (mobile: above the form; desktop: placeSummary()
      // moves them into the action column and back).
      '<div class="cit-cfg-s2scroll">' +
      '<div class="cit-cfg-s2top">' +
      '<button class="cit-cfg-back" type="button">' +
      I.chevR +
      "<span>" + tr("Vissza a csomagokhoz") + "</span></button>" +
      '<div class="cit-cfg-recap"><span>' + tr("Választott csomag") + "</span><b></b></div>" +
      '<p class="cit-cfg-q2">' + tr("Milyen gyakran fizet?") + "</p>" +
      // The big period cards (contract period-badge: badge, green frame, "áráért"
      // line) — the FIRST thing step 2 shows.
      '<div class="cit-cfg-permat" role="group" aria-label="' + tr("Fizetési gyakoriság") + '">' +
      // The badge and the gain line are filled by syncAnnualBadge() — the saving is
      // in forints and follows the selected sections (contract: period-badge ②⑤).
      '<button class="cit-cfg-popt cit-cfg-popt--on" type="button" data-period="monthly">' +
      '<span class="cit-cfg-popt__t">' + tr("Havi") + "</span>" +
      '<span class="cit-cfg-popt__s">' + tr("rugalmas, bármikor") + "</span></button>" +
      '<button class="cit-cfg-popt cit-cfg-popt--deal" type="button" data-period="annual">' +
      '<span class="cit-cfg-popt__badge" hidden></span>' +
      '<span class="cit-cfg-popt__t">' + tr("Éves") + "</span>" +
      '<span class="cit-cfg-popt__s cit-cfg-popt__gain">' + tr("a legjobb ár") + "</span></button>" +
      "</div>" +
      "</div>" + // /.cit-cfg-s2top
      '<p class="cit-cfg-sum"></p>' +
      // Contract ⑥: until this slice the whole purchase path said NOTHING about
      // VAT, on the one screen where "gross or net?" decides what the buyer owes.
      // The text comes from the manifest so it moves with the invoice's vatKey
      // (AAM today, ADR-0098) instead of being hardcoded in this runtime.
      '<p class="cit-cfg-vatnote"></p>' +
      // Contract ⑦: the STANDING obligation, said before the money moves — not
      // only in the confirmation afterwards.
      '<p class="cit-cfg-nextcharge"></p>' +
      // ⛔ No inline `display` here: an inline style beats the stylesheet, so the pay
      // step's `.cit-cfg-panel--billing .cit-cfg-s2decl {display:none}` lost, and the
      // five-line declaration stayed on the pay screen — measured at 360×780 it left
      // the billing form a 24 px window under the consents (B thread, 2026-09-26).
      '<label class="cit-cfg-note cit-cfg-s2decl">' +
      '<input class="cit-cfg-rights" type="checkbox" style="margin-top:3px;flex:0 0 auto">' +
      // §A: the label is the EXACT server-stamped wording (single source via manifest).
      '<span class="cit-cfg-rights-text"></span></label>' +
      "</div>" + // /.cit-cfg-s2scroll
      // Measured, never assumed: the step-2 region scrolls on a short phone (the
      // §A declaration is five lines), and a cut with no cue reads as the end.
      '<div class="cit-cfg-cuewrap cit-cfg-cuewrap--s2"><div class="cit-cfg-scrollcue cit-cfg-s2cue" hidden aria-hidden="true">' +
      I.chev +
      "</div></div>" +
      // Step 1's single row. The small switch carries the same `cit-cfg-popt` class
      // and `data-period` as the cards, so ONE handler and ONE `period` state drive
      // all three switches (see syncPeriodButtons) — the "/ hó" or "/ év" beside the
      // total is never without its switch (period-toggle-step1's intent, kept small).
      '<div class="cit-cfg-s1bar">' +
      '<div class="cit-cfg-ppill" role="group" aria-label="' + tr("Fizetési gyakoriság") + '">' +
      '<button class="cit-cfg-popt cit-cfg-popt--on" type="button" data-period="monthly">' + tr("Havi") + "</button>" +
      '<button class="cit-cfg-popt" type="button" data-period="annual">' + tr("Éves") +
      ' <span class="cit-cfg-ppill__g"></span>' +
      // proba-C: the first fee carries the trial % — on annual that is the whole first year.
      (CONT ? ' <em class="cit-cfg-rec">' + tr("ajánlott") + "</em>" : "") +
      "</button>" +
      "</div>" +
      '<div class="cit-cfg-mini">' +
      '<div class="cit-cfg-mini__tot"><small>' + tr("Összesen") + "</small>" +
      '<b class="cit-cfg-mini__amt"></b>' +
      '<span class="cit-cfg-mini__offer"></span></div>' +
      '<button class="cit-cfg-next" type="button">' + tr("Tovább") +
      I.chevR +
      "</button>" +
      "</div>" +
      "</div>" + // /.cit-cfg-s1bar
      (CONT ? '<div class="cit-cfg-tsavebox"></div>' : "") +
      '<div class="cit-cfg-step2" hidden>' +
      '<button class="cit-cfg-submit" type="button" disabled>' + tr("Tovább a számlázási adatokhoz") + I.chevR + "</button>" +
      // proba-C: the trialist's site already runs and they already have a login — the
      // prospect's "élesítjük … elküldjük a belépőt" would promise what they have (Elek Ú2).
      '<p class="cit-cfg-note">' +
      (CONT
        ? CONT.lapsed
          ? tr("Ez még nem fizetés. A következő lépésben megadja a számlázási adatokat, majd a biztonságos fizetéshez visszük. A fizetés után a honlap azonnal visszakapcsol, ugyanazzal a felhasználónévvel és jelszóval lép be; a számlát e-mailben küldjük.")
          : tr("Ez még nem fizetés. A következő lépésben megadja a számlázási adatokat, majd a biztonságos fizetéshez visszük. A fizetés után a honlapja változatlanul fut tovább, ugyanazzal a felhasználónévvel és jelszóval lép be; a számlát e-mailben küldjük.")
        : tr("Ez még nem fizetés. A következő lépésben megadja a számlázási adatokat, majd a biztonságos fizetéshez visszük; a fizetés után az oldalt automatikusan élesítjük, és e-mailben elküldjük a belépőt.")) +
      "</p>" +
      "</div>" +
      billingStepHtml() +
      "</div>" +
      "</aside>"
  );

  // ── step 3: WHO is buying (0029) ────────────────────────────────────────────
  // A mandatory checkout step is a conversion risk, so it is built to be a
  // CONFIRMATION, not a form-fill: everything we can infer from the lead is
  // pre-filled, and for an EU company VIES supplies the legal name. It sits
  // AFTER the buy decision so browsing stays frictionless.
  function bField(key, label, opts) {
    opts = opts || {};
    return (
      '<label class="cit-cfg-f' + (opts.cls ? " " + opts.cls : "") + '"' +
      (opts.hidden ? " hidden" : "") +
      ' data-fw="' + key + '">' +
      "<span>" + esc(label) + "</span>" +
      '<input class="cit-cfg-i" data-f="' + key + '" type="' + (opts.type || "text") + '"' +
      ' value="' + esc(opts.value || "") + '"' +
      (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : "") +
      (opts.mode ? ' inputmode="' + opts.mode + '"' : "") +
      ' autocomplete="' + (opts.auto || "off") + '">' +
      '<em class="cit-cfg-err" data-e="' + key + '"></em>' +
      "</label>"
    );
  }

  /** NEMZETKÖZI C: the national tax id a business of `cc` may order with (null = none). */
  function natId(cc) {
    var m = (CFG.billing || {}).nationalIds || {};
    return cc && m[cc] ? m[cc] : null;
  }
  function natIdLabel(cc) {
    var n = natId(cc);
    var check = n ? n.check : "hr_oib";
    if (check === "it_piva_cf") return tr("Partita IVA vagy codice fiscale (olasz adóazonosító)");
    if (check === "es_nif") return tr("NIF (spanyol adóazonosító)");
    if (check === "pt_nif") return tr("NIF (portugál adóazonosító)");
    if (check === "fr_siren") return tr("SIREN (francia cégazonosító)");
    if (check === "bg_eik") return tr("ЕИК (bolgár cégazonosító)");
    return tr("OIB (horvát adóazonosító)");
  }
  function natIdExample(cc) {
    var n = natId(cc);
    return n ? n.example : "69435151530";
  }
  function natIdMode(cc) {
    var n = natId(cc);
    return n && (n.check === "it_piva_cf" || n.check === "es_nif") ? "text" : "numeric";
  }

  function billingStepHtml() {
    var B = CFG.billing || {};
    var pf = B.prefill || {};
    var list = B.countries && B.countries.length ? B.countries : [{ code: "HU", label: tr("Magyarország") }];
    // NEMZETKÖZI C: no known country → the buyer chooses (an empty first option the server
    // refuses), never a silent Hungary. The server sends the lead's country wherever it knows it.
    var home = pf.country || "";
    // 3/10 (Elek HR: 27 Hungarian country names in a Croatian order form): a non-Hungarian page
    // names the countries in ITS language (Intl.DisplayNames; VIES' EL is ISO GR), the buyer's
    // own country first, the rest in that language's order. Hungarian page: the list as sent.
    var pageLang = (document.documentElement.lang || "hu").slice(0, 2);
    if (pageLang !== "hu") {
      try {
        var dn = new Intl.DisplayNames([pageLang], { type: "region" });
        list = list.map(function (c) {
          return { code: c.code, label: dn.of(c.code === "EL" ? "GR" : c.code) || c.label };
        });
        list.sort(function (a, b) {
          if (a.code === home) return -1;
          if (b.code === home) return 1;
          return a.label.localeCompare(b.label, pageLang);
        });
      } catch (e) {
        /* no Intl region names → the list as sent */
      }
    }
    var opts = (home ? "" : '<option value="" selected>—</option>') + list
      .map(function (c) {
        return (
          '<option value="' + esc(c.code) + '"' + (c.code === home ? " selected" : "") + ">" +
          esc(c.label) + "</option>"
        );
      })
      .join("");
    // ── the approved plan: assets/design-refs/configurator/checkout-fullscreen ──
    // The billing step leaves the 440px drawer and takes the whole surface, split
    // into THREE zones so the decision can never scroll away:
    //   .cit-cfg-co-bar    — fixed top bar (back + title + step)
    //   .cit-cfg-co-scroll — the ONLY scrolling region (the billing form)
    //   .cit-cfg-co-act    — consents + pay button, pinned, never scrollable
    // Measured defect this replaces: one scroll box 276px tall holding 1284px of
    // content, with all three mandatory consents and the pay button off screen at
    // 390px AND at desktop 900px.
    return (
      '<div class="cit-cfg-step3" hidden>' +
      '<div class="cit-cfg-co-bar">' +
      '<button class="cit-cfg-back3" type="button">' + I.chevR +
      "<span>" + tr("Vissza a tervhez") + "</span></button>" +
      '<span class="cit-cfg-co-title">' + tr("Fizetés") + "</span>" +
      '<span class="cit-cfg-co-step">' + tr("3/3 lépés") + "</span>" +
      "</div>" +
      // The zone is the positioning context; the scroller is its only child, and
      // the scroll cue below is pinned to the ZONE (see the note by the cue).
      '<div class="cit-cfg-co-zone">' +
      '<div class="cit-cfg-co-scroll">' +
      // ⭐ THE ITEM BOX — approved contract:
      //    assets/design-refs/configurator/checkout-item-block/README.md
      //
      // ⛔ This block was ALREADY APPROVED on 2026-09-11 (the parent contract,
      // ../checkout-fullscreen/plan.html, draws it at lines 215–220) and was
      // never built. Measured 2026-09-14 on the rendered panel: the billing step
      // read `mentionsSiteName: false` — the buyer typed a card number on a
      // screen that never named the property, the product or the cycle. Nothing
      // caught it, because contract-drift-check pins quoted LABELS and this
      // block's content is DATA, not a literal. The `cit-cfg-item*` hooks below
      // are therefore BOUND ANCHORS in the README, and checkout-item-block-check
      // measures the rendered panel.
      //
      // ⛔ The name is printed only when we HAVE it: with an empty product.name
      // the heading is omitted rather than filled with something plausible
      // (§B.17 — less, never false).
      '<div class="cit-cfg-item">' +
      '<span class="cit-cfg-item-eyebrow">' + tr("Amit megrendel") + "</span>" +
      (PRODUCT_NAME ? '<h3 class="cit-cfg-item-name">' + esc(PRODUCT_NAME) + "</h3>" : "") +
      '<p class="cit-cfg-item-sub"></p>' +
      '<div class="cit-cfg-item-line cit-cfg-item-list"><span></span><span></span></div>' +
      '<div class="cit-cfg-item-line cit-cfg-item-disc" hidden><span></span><span></span></div>' +
      // ADR-0395: the pay step names the address too — the address step is out of sight here.
      '<div class="cit-cfg-item-line cit-cfg-item-addr"><span>' + tr("Cím") + "</span><span></span></div>" +
      // The Havi/Éves switch sits WHERE THE DECISION IS MADE. It carries the same
      // `cit-cfg-popt` class and `data-period` attribute as the module-step
      // switch, so ONE handler and ONE `period` state drive both — a second copy
      // of the rule would put two truths on one screen.
      '<div class="cit-cfg-period3" role="group" aria-label="' + esc(tr("Fizetési ütem")) + '">' +
      '<button class="cit-cfg-popt" type="button" data-period="monthly">' +
      tr("Havi") + "<small>" + tr("rugalmas, bármikor") + "</small></button>" +
      '<button class="cit-cfg-popt" type="button" data-period="annual">' +
      tr("Éves") + "<small>" +
      trn("{n} hónap ingyen", String(PRICING.annualFreeMonths)).replace("{n}", String(PRICING.annualFreeMonths)) +
      "</small></button>" +
      "</div>" +
      "</div>" +
      '<p class="cit-cfg-bill-lead">' + tr("Kinek állítsuk ki a számlát?") + "</p>" +
      // The primary choice gets the full surface (two large tap targets), not a
      // pair of small radios — it drives which fields are even legal below.
      '<div class="cit-cfg-btype" role="radiogroup">' +
      '<button class="cit-cfg-bt cit-cfg-bt--on" type="button" data-btype="individual" role="radio" aria-checked="true">' +
      tr("Magánszemélyként") + "</button>" +
      '<button class="cit-cfg-bt" type="button" data-btype="business" role="radio" aria-checked="false">' +
      tr("Cégként vagy egyéni vállalkozóként") + "</button>" +
      "</div>" +
      '<em class="cit-cfg-err" data-e="buyer_type"></em>' +
      '<div class="cit-cfg-bgrid">' +
      // T-4: the example shows the Hungarian order — the greeting uses the name
      // exactly as typed, so the hint is where the order gets decided.
      bField("buyer_name", tr("Teljes név"), {
        auto: "name", cls: "cit-cfg-f--wide", placeholder: tr("pl. Olasz-Balogh Viktória"),
      }) +
      '<label class="cit-cfg-f cit-cfg-f--wide" data-fw="buyer_country"><span>' + tr("Ország") + "</span>" +
      '<select class="cit-cfg-i" data-f="buyer_country">' + opts + "</select>" +
      '<em class="cit-cfg-err" data-e="buyer_country"></em></label>' +
      bField("buyer_tax_number", tr("Adószám"), {
        hidden: true, mode: "numeric", placeholder: "12345678-2-41", cls: "cit-cfg-f--wide",
      }) +
      // 3/10 (Elek HR): a Croatian business is identified by its OIB (checked offline, ISO 7064
      // MOD 11,10 — billing/taxId.ts); its community VAT number is optional (many obrt are
      // outside VAT). NEMZETKÖZI C: the same field for every country whose legal schema names a
      // national id (IT, ES, PT, FR, BG — CFG.billing.nationalIds); label + example follow the country.
      bField("buyer_national_tax_id", natIdLabel(home), {
        hidden: true, mode: natIdMode(home), placeholder: natIdExample(home), cls: "cit-cfg-f--wide",
      }) +
      bField("buyer_eu_vat_number", tr("Közösségi adószám"), {
        hidden: true, placeholder: home === "HR" ? "HR69435151530" : "DE123456789", cls: "cit-cfg-f--wide",
      }) +
      bField("buyer_zip", tr("Irányítószám"), { value: pf.zip, mode: "numeric", auto: "postal-code" }) +
      bField("buyer_city", tr("Település"), { value: pf.city, auto: "address-level2" }) +
      bField("buyer_address", tr("Utca, házszám"), {
        value: pf.address, auto: "street-address", cls: "cit-cfg-f--wide",
      }) +
      // Elek F-1: an adószám typed into the address/city/name field — asked about
      // and moved with one tap (the server refuses it there anyway).
      '<div class="cit-cfg-taxhint cit-cfg-f--wide" data-taxhint hidden></div>' +
      bField("buyer_email", tr("Számlázási e-mail"), {
        value: pf.email, type: "email", auto: "email", cls: "cit-cfg-f--wide",
      }) +
      // Further billing recipients (0032). Optional and free-form on purpose: the
      // buyer typically wants their accountant copied, and typing one field with
      // commas beats an add-another-row widget on a 390px screen. The server
      // splits and validates; a bad address is reported, never dropped.
      bField("billing_emails", tr("További számlázási címek (nem kötelező)"), {
        type: "text", auto: "off", cls: "cit-cfg-f--wide",
        placeholder: tr("könyvelő@pelda.hu, iroda@pelda.hu"),
      }) +
      "</div>" +
      '<p class="cit-cfg-note cit-cfg-billnote"></p>' +
      "</div>" + // /.cit-cfg-co-scroll
      // ⭐ scroll affordance (contract ③): MEASURED, never assumed. The form above
      // is the only scrolling region; the buyer must know there is more of it.
      //
      // ⛔ It lives OUTSIDE the scroller, pinned to the zone, with its space
      // RESERVED by the scroller's bottom padding. As a sticky child INSIDE the
      // scroller it floated over whatever happened to be at the bottom edge —
      // measured 2026-09-14 at 390px, once the item box was added it landed
      // squarely on the Havi/Éves switch, i.e. it covered the one control the
      // approved contract puts at the decision point.
      '<div class="cit-cfg-co-hint" hidden aria-hidden="true">' +
      I.chev + "<span>" + tr("görgessen — még van adat") + "</span></div>" +
      "</div>" + // /.cit-cfg-co-zone
      // ── the decision block: pinned, never scrollable ─────────────────────────
      '<div class="cit-cfg-co-act">' +
      // Consumer waiver — shown ONLY for the individual branch, because only a
      // consumer has a withdrawal right to waive.
      // The VISIBLE line is a short, COMPLETE sentence; the statutory wording (the
      // one we stamp) opens in place. Measured defect: the full notice ran past the
      // panel's edge and ended mid-sentence on "…a 14 napos".
      '<label class="cit-cfg-note cit-cfg-consent" data-c="withdrawal">' +
      '<input class="cit-cfg-waiver" type="checkbox">' +
      '<span><span class="cit-cfg-waiver-short"></span>' +
      '<button class="cit-cfg-more" type="button" data-more="withdrawal">' + tr("Teljes szöveg") + "</button>" +
      "</span></label>" +
      '<div class="cit-cfg-full" data-full="withdrawal" hidden><span class="cit-cfg-waiver-text"></span></div>' +
      '<em class="cit-cfg-err" data-e="withdrawal_waiver"></em>' +
      // ÁSZF row appears only when a real document exists to accept.
      (B.termsUrl
        ? '<label class="cit-cfg-note cit-cfg-consent" data-c="terms">' +
          '<input class="cit-cfg-terms" type="checkbox">' +
          '<span>' + esc(B.termsText || "") +
          ' <a class="cit-cfg-more" href="' + esc(B.termsUrl) + '" target="_blank" rel="noopener">' + tr("Megnyitom") + "</a></span></label>" +
          '<em class="cit-cfg-err" data-e="terms_accepted"></em>'
        : "") +
      // ADR-0088 ⑨ (approved B plan): the recurring-card mandate is DISCLOSED
      // before payment and consented to on its own row — the charge is
      // merchant-initiated on a stored credential, so it may not ride along
      // inside a general terms tick.
      '<label class="cit-cfg-note cit-cfg-consent" data-c="recurring">' +
      '<input class="cit-cfg-recurring" type="checkbox">' +
      '<span><span class="cit-cfg-recurring-short"></span>' +
      '<button class="cit-cfg-more" type="button" data-more="recurring">' + tr("Teljes szöveg") + "</button>" +
      "</span></label>" +
      '<div class="cit-cfg-full" data-full="recurring" hidden><span class="cit-cfg-recurring-text"></span></div>' +
      '<em class="cit-cfg-err" data-e="recurring_consent"></em>' +
      // A Barion Smart Payment Banner a fizetési képernyőn KÖTELEZŐ (a jóváhagyás
      // előfeltétele), és a hivatalos útmutató szerint GÖRGETÉS NÉLKÜL látszania
      // kell — ezért közvetlenül a fizetés-gomb fölött áll, nem a lap alján.
      // Világos változat: ez a panel világos hátterű. A képet NEM nyújtjuk és nem
      // vágjuk (max-width + auto magasság), ahogy az útmutató előírja.
      // ⛔ BEÁGYAZOTT SVG, nem külső URL. Ha a kép nem töltene be, a törött-kép
      // kitöltőnk (photoFill) egy 170px magas blokká alakítja — az pedig KITOLJA
      // a Fizetéshez gombot és elfogja a kattintást. A kapu ezt élesen elkapta
      // (billing-checkout-check trial-click). Beágyazva nem tud 404-elni.
      '<span class="cit-cfg-paylogos" role="img" aria-label="' +
      esc(tr("Elfogadott fizetési módok: Barion, Mastercard, VISA, Apple Pay, Google Pay")) +
      '">' + (window.CIT_PAY_BANNER || "") + "</span>" +
      // ⭐ Disabled until every visible consent is ticked (contract ⑨). The label
      // names the amount: the button and the big number must say the same thing.
      '<button class="cit-cfg-pay" type="button" disabled>' + tr("Fizetek") + "</button>" +
      // The refusal must be READABLE — a disabled button with no reason is a
      // silent dead end. The counter is updated by syncConsents().
      '<p class="cit-cfg-note cit-cfg-paynote" aria-live="polite"></p>' +
      "</div>" + // /.cit-cfg-co-act
      "</div>"
    );
  }

  // ── "there is more below" (Elek FK-005a H-2) ────────────────────────────────
  // The panel body scrolls inside a fixed panel, and the footer grows on step 2, so on
  // a 900 px screen the body can shrink to ~280 px. The cut then landed right under a
  // group label, and the box read as an EMPTY package: the buyer had no way to know
  // twelve rows were sitting below the fold. The cue appears only while something
  // really is out of sight, and is recomputed on scroll, resize and step change.
  var bodyEl = panel.querySelector(".cit-cfg-body");
  var scrollCue = panel.querySelector(".cit-cfg-scrollcue");
  var s2Scroll = panel.querySelector(".cit-cfg-s2scroll");
  var s2Cue = panel.querySelector(".cit-cfg-s2cue");
  function cueFor(box, cue) {
    if (!box || !cue) return;
    cue.hidden = box.scrollHeight - box.clientHeight - box.scrollTop <= 8;
  }
  function syncMoreCue() {
    cueFor(bodyEl, scrollCue);
    // Only step 2 makes the region a scroller; elsewhere it must stay silent.
    if (s2Cue) {
      if (panel.classList.contains("cit-cfg-panel--s2")) cueFor(s2Scroll, s2Cue);
      else s2Cue.hidden = true;
    }
  }
  if (bodyEl) bodyEl.addEventListener("scroll", syncMoreCue, { passive: true });
  if (s2Scroll) s2Scroll.addEventListener("scroll", syncMoreCue, { passive: true });
  window.addEventListener("resize", syncMoreCue);

  // step 1 ⇄ step 2 wiring (the choice itself is kept across steps).
  // Step 2 is a PANEL state (`cit-cfg-panel--s2`): the package list leaves the
  // sheet and the money decision gets its room (contract order-two-step ②).
  var nextBtn = panel.querySelector(".cit-cfg-next");
  var step2El = panel.querySelector(".cit-cfg-step2");
  function showStep2(on) {
    panel.classList.toggle("cit-cfg-panel--s2", !!on);
    if (on) {
      nextBtn.setAttribute("hidden", "");
      step2El.removeAttribute("hidden");
      syncRecap();
      if (s2Scroll) s2Scroll.scrollTop = 0;
    } else {
      step2El.setAttribute("hidden", "");
      nextBtn.removeAttribute("hidden");
    }
    setStrap(on ? "choose" : false);
    // The sheet changes height with the step; measure once it has settled.
    syncMoreCue();
    setTimeout(syncMoreCue, 60);
  }
  // ADR-0395: „Tovább” walks package → address → pay; the old money step (period cards +
  // §A declaration) is folded into the pay step, so showStep2 is no longer reached.
  var hBack = panel.querySelector(".cit-cfg-hback");
  function syncProgress() {
    var names = [PLANS ? tr("Terv és csomag") : tr("Csomag"), tr("Cím"), tr("Fizetés")];
    panel.querySelectorAll(".cit-cfg-prog i").forEach(function (b, i) {
      b.classList.toggle("cit-cfg-on", i < cfgStep);
    });
    var t = panel.querySelector(".cit-cfg-progtxt");
    if (t) t.textContent = trn("{n}. / 3 — {step}", String(cfgStep)).replace("{n}", String(cfgStep)).replace("{step}", names[cfgStep - 1]);
    if (hBack) hBack.hidden = cfgStep !== 2;
  }
  function goStep(n) {
    if (n === 3) return openBilling();
    if (step3El && !step3El.hasAttribute("hidden")) {
      step3El.setAttribute("hidden", "");
      panel.classList.remove("cit-cfg-panel--billing");
      placeSummary();
    }
    cfgStep = n;
    panel.classList.toggle("cit-cfg-panel--addr", n === 2);
    setStrap(n === 2 ? "addr" : false);
    if (n === 2) prepareAddress();
    if (bodyEl) bodyEl.scrollTop = 0;
    syncProgress();
    refreshNext();
    syncMoreCue();
    setTimeout(syncMoreCue, 60);
  }
  nextBtn.addEventListener("click", function () {
    if (cfgStep === 1) {
      goStep(2);
      track("checkout_step", {});
    } else goStep(3);
  });
  if (hBack) hBack.addEventListener("click", function () {
    goStep(cfgStep - 1);
  });
  panel.querySelector(".cit-cfg-back").addEventListener("click", function () {
    showStep2(false);
  });
  /** ADR-0395: the pay step's address line — the own name, or the platform address. */
  function syncItemAddr() {
    var v = panel.querySelector(".cit-cfg-item-addr span + span");
    if (v) v.textContent = (domainType === "citoviso_registered" || domainType === "own" ? domainName : subHost) || "";
  }
  /** Step 2's first line names what was chosen on step 1 — the list is out of
   *  sight there, so the buyer must not have to go back to remember it. */
  function syncRecap() {
    var b = panel.querySelector(".cit-cfg-recap b");
    if (!b) return;
    var on = panel.querySelector(".cit-cfg-preset--on");
    var id = on ? on.getAttribute("data-preset") : null;
    var p = PRESETS.filter(function (x) {
      return x.id === id;
    })[0];
    var n = MODULES.filter(function (m) {
      return selected[m.id];
    }).length;
    b.textContent = (p ? tr(p.label) : tr("Egyedi")) + " · " + trn("{n} szekció", String(n)).replace("{n}", String(n));
  }

  // ── step 3 state + wiring (0029) ────────────────────────────────────────────
  var step3El = panel.querySelector(".cit-cfg-step3");
  // ADR-0322 ②: the checkout step the visitor is on, for dwell_end — null while the
  // panel is closed. package = step 1, choose = step 2, billing = step 3, payment =
  // handed off to the gateway.
  var redirectingToPay = false;
  checkoutStep = function () {
    if (redirectingToPay) return "payment";
    if (!panel.classList.contains("cit-cfg-open")) return null;
    if (step3El && !step3El.hasAttribute("hidden")) return "billing";
    // ADR-0395: the address step takes the old step 2's slot in the funnel reports.
    if (panel.classList.contains("cit-cfg-panel--s2") || cfgStep === 2) return "choose";
    return "package";
  };
  var buyerType = "individual";
  var waiverBox = panel.querySelector(".cit-cfg-waiver");
  var termsBox = panel.querySelector(".cit-cfg-terms");
  var recurringBox = panel.querySelector(".cit-cfg-recurring");
  var payBtn = panel.querySelector(".cit-cfg-pay");
  var billNote = panel.querySelector(".cit-cfg-billnote");

  // §H.22 single-source: the consumer reads the EXACT wording we stamp on the
  // order. That FULL text now lives one tap away behind "Teljes szöveg"; the
  // visible row carries the short, complete-sentence summary (contract ⑧).
  panel.querySelector(".cit-cfg-waiver-text").textContent =
    (CFG.billing && CFG.billing.withdrawalText) || "";
  panel.querySelector(".cit-cfg-recurring-text").textContent =
    (CFG.billing && CFG.billing.recurringText) || "";
  // ⛔ Fall back to the FULL wording, never to an empty row: a consent with no
  // label is a consent the buyer cannot give informedly.
  panel.querySelector(".cit-cfg-waiver-short").textContent =
    (CFG.billing && (CFG.billing.withdrawalShort || CFG.billing.withdrawalText)) || "";
  panel.querySelector(".cit-cfg-recurring-short").textContent =
    (CFG.billing && (CFG.billing.recurringShort || CFG.billing.recurringText)) || "";

  // "Teljes szöveg" opens the statutory wording IN PLACE (not a new page, and
  // never truncated). The toggle re-labels itself so its state is readable.
  panel.querySelectorAll(".cit-cfg-more[data-more]").forEach(function (b) {
    b.addEventListener("click", function (e) {
      // The button sits inside a <label>; without this the click would toggle
      // the checkbox it is nested in — consent by accident.
      e.preventDefault();
      e.stopPropagation();
      var box = panel.querySelector('.cit-cfg-full[data-full="' + b.getAttribute("data-more") + '"]');
      if (!box) return;
      var open = box.hasAttribute("hidden");
      if (open) box.removeAttribute("hidden");
      else box.setAttribute("hidden", "");
      b.textContent = open ? tr("Bezárom") : tr("Teljes szöveg");
      syncScrollHint();
    });
  });

  var payNote = panel.querySelector(".cit-cfg-paynote");
  var actEl = panel.querySelector(".cit-cfg-co-act");
  var coScroll = panel.querySelector(".cit-cfg-co-scroll");
  var coHint = panel.querySelector(".cit-cfg-co-hint");

  /** The consent rows that are actually ON SCREEN for this buyer type. */
  function visibleConsents() {
    var out = [];
    panel.querySelectorAll(".cit-cfg-co-act .cit-cfg-consent").forEach(function (r) {
      if (!r.hasAttribute("hidden")) out.push(r);
    });
    return out;
  }

  /**
   * ⭐ Contract ⑨: the pay button is refused until every visible consent is
   * ticked, and the refusal SAYS WHY with a count. Until this slice only the
   * recurring row was gated client-side and only AFTER the click; the other two
   * bounced off the server, which on a phone happened below the fold.
   */
  function syncConsents() {
    var rows = visibleConsents();
    var on = 0;
    rows.forEach(function (r) {
      var i = r.querySelector('input[type="checkbox"]');
      if (i && i.checked) on++;
    });
    var all = on >= rows.length;
    payBtn.disabled = !all;
    payNote.textContent = all
      ? tr("Biztonságos fizetés a Barionnál.")
      : trn("A folytatáshoz mind a {n} sort be kell jelölnie ({on}/{n}).", rows.length)
          .replace(/\{n\}/g, String(rows.length))
          .replace("{on}", String(on));
    if (all) {
      rows.forEach(function (r) { r.classList.remove("cit-cfg-consent--bad"); });
      var ce = panel.querySelector('.cit-cfg-err[data-e="consents"]');
      if (ce) ce.textContent = "";
    }
  }

  /**
   * ADR-0247: a portrait phone pays in ONE scrolling column whenever the pinned
   * layout cannot give the form a usable window. Owner, 2026-09-27, on a phone in
   * a browser tab (~390×690): "nem lehet görgetni, kitakar mindent, a lead nem
   * tud vásárolni". Measured: the sum card + VAT + next charge (~180 px) above,
   * the consents + pay block (~300 px) below, and the billing form got 24 px —
   * with the "görgessen" pill sitting in those 24 px. At 360×640 the pay button
   * was below the screen edge. The approved one-view layout (checkout-fullscreen
   * ②) only fits a tall screen, so it is DECIDED BY MEASUREMENT, not by a
   * breakpoint: the form window the pinned layout would leave is computed, and
   * under FOLD_BELOW px the step folds into the ADR-0243 column (same CSS as the
   * short-viewport branch). The gap between the two thresholds is hysteresis —
   * the hint band exists only in the pinned state, so one threshold would flip
   * back and forth on every resize at the boundary.
   */
  function syncFold() {
    if (!coScroll) return;
    var billing = panel.classList.contains("cit-cfg-panel--billing");
    var wide = !!(wideMq && wideMq.matches);
    if (!billing || wide) {
      panel.classList.remove("cit-cfg-panel--fold");
      return;
    }
    // ADR-0395 ⑤: a phone pays in ONE scrolling column, always — with the §A declaration
    // among the consents the pinned block alone took half the screen and left the form a
    // 230 px window under a „görgessen” pill (measured 390×844, 2026-10-19).
    panel.classList.add("cit-cfg-panel--fold");
  }
  window.addEventListener("resize", function () {
    syncScrollHint();
  });

  /** Contract ③: the affordance is MEASURED, and it disappears at the bottom. */
  function syncScrollHint() {
    syncFold();
    if (!coScroll || !coHint) return;
    var more = coScroll.scrollHeight - coScroll.clientHeight - coScroll.scrollTop > 4;
    if (more) coHint.removeAttribute("hidden");
    else coHint.setAttribute("hidden", "");
  }
  if (coScroll) coScroll.addEventListener("scroll", syncScrollHint);

  /**
   * Desktop puts the money and the decision in a STANDING right-hand column, so
   * the total has to travel from the foot into the action block. Mobile keeps it
   * pinned above the scrolling form, exactly as the approved plan draws it.
   * Driven by matchMedia rather than a one-off read: the buyer may rotate.
   */
  var wideMq = window.matchMedia ? window.matchMedia("(min-width: 900px)") : null;
  function placeSummary() {
    // Looked up here rather than closed over: `sumEl` is declared further down
    // this IIFE, so a hoisted reference would be undefined on the first call.
    var foot = panel.querySelector(".cit-cfg-foot");
    if (!actEl || !foot) return;
    var wide = !!(wideMq && wideMq.matches);
    // The three travel TOGETHER: a total without its VAT status and its next
    // charge is exactly the half-truth this slice exists to remove.
    var block = [".cit-cfg-sum", ".cit-cfg-vatnote", ".cit-cfg-nextcharge"]
      .map(function (s) { return panel.querySelector(s); })
      .filter(Boolean);
    block.forEach(function (el, i) {
      if (wide) {
        // Keep the authored order (sum → vat → next) inside the action block.
        if (i === 0) actEl.insertBefore(el, actEl.firstChild);
        else actEl.insertBefore(el, block[i - 1].nextSibling);
      } else {
        // ADR-0395: on a phone the pay step is ONE scroll — the total travels into the form
        // column right under the item box (authored order kept), never a second pinned block.
        var item = coScroll && coScroll.querySelector(".cit-cfg-item");
        if (item) coScroll.insertBefore(el, i === 0 ? item.nextSibling : block[i - 1].nextSibling);
      }
    });
    syncScrollHint();
  }
  if (wideMq) {
    if (wideMq.addEventListener) wideMq.addEventListener("change", placeSummary);
    else if (wideMq.addListener) wideMq.addListener(placeSummary);
  }

  function bInput(key) {
    return panel.querySelector('.cit-cfg-i[data-f="' + key + '"]');
  }
  function showField(key, on) {
    var el = panel.querySelector('[data-fw="' + key + '"]');
    if (!el) return;
    if (on) el.removeAttribute("hidden");
    else el.setAttribute("hidden", "");
  }
  function clearErrors() {
    panel.querySelectorAll(".cit-cfg-err").forEach(function (e) {
      e.textContent = "";
    });
    panel.querySelectorAll(".cit-cfg-f--bad").forEach(function (e) {
      e.classList.remove("cit-cfg-f--bad");
    });
  }
  function showErrors(fields) {
    var first = null;
    Object.keys(fields || {}).forEach(function (k) {
      var e = panel.querySelector('.cit-cfg-err[data-e="' + k + '"]');
      if (e) {
        e.textContent = fields[k];
        var wrap = panel.querySelector('[data-fw="' + k + '"]');
        if (wrap) wrap.classList.add("cit-cfg-f--bad");
        if (!first) first = wrap || e;
      }
    });
    if (first && first.scrollIntoView) first.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  /** Which fields are legal depends on buyer type AND country (HU vs other EU). */
  function syncBillingFields() {
    var country = (bInput("buyer_country") || {}).value || "";
    var isBusiness = buyerType === "business";
    showField("buyer_tax_number", isBusiness && country === "HU");
    var hasNat = !!natId(country);
    showField("buyer_national_tax_id", isBusiness && hasNat);
    showField("buyer_eu_vat_number", isBusiness && country !== "HU");
    var natLabel = panel.querySelector('[data-fw="buyer_national_tax_id"] span');
    if (natLabel && hasNat) natLabel.textContent = natIdLabel(country);
    var natInput = bInput("buyer_national_tax_id");
    if (natInput && hasNat) {
      natInput.setAttribute("placeholder", natIdExample(country));
      natInput.setAttribute("inputmode", natIdMode(country));
    }
    var vatLabel = panel.querySelector('[data-fw="buyer_eu_vat_number"] span');
    if (vatLabel) {
      vatLabel.textContent = hasNat ? tr("Közösségi adószám (ha van)") : tr("Közösségi adószám");
    }
    var vatGiven = !!((bInput("buyer_eu_vat_number") || {}).value || "").trim();
    // A national-id country without a VAT number: no VIES, no reverse charge — the AAM sentence (billing/buyer.ts).
    var reverse = isBusiness && country !== "HU" && (!hasNat || vatGiven);
    var nameLabel = panel.querySelector('[data-fw="buyer_name"] span');
    if (nameLabel) {
      nameLabel.textContent = isBusiness ? tr("Cégnév vagy egyéni vállalkozó neve") : tr("Teljes név");
    }
    // Only a consumer has a withdrawal right to waive.
    var consent = panel.querySelector('[data-c="withdrawal"]');
    if (consent) {
      if (isBusiness) {
        consent.setAttribute("hidden", "");
        // Clear it too: a hidden-but-ticked box would stamp a consumer waiver
        // onto a company order, and would also miscount the gate below.
        var wb = consent.querySelector('input[type="checkbox"]');
        if (wb) wb.checked = false;
        var wf = panel.querySelector('.cit-cfg-full[data-full="withdrawal"]');
        if (wf) wf.setAttribute("hidden", "");
      } else consent.removeAttribute("hidden");
    }
    billNote.textContent = isBusiness && country !== "HU" && (!hasNat || vatGiven)
      ? tr("A közösségi adószámot a beküldéskor a VIES-ben ellenőrizzük.")
      : "";
    // §B.17: the VAT sentence must match what the invoice will actually carry —
    // reverse charge for a foreign business, AAM otherwise (payment/service.ts).
    var vat = panel.querySelector(".cit-cfg-vatnote");
    if (vat) {
      var B2 = CFG.billing || {};
      vat.textContent = (reverse ? B2.vatNoteReverse : B2.vatNote) || "";
    }
    // The consent COUNT changes with the buyer type (3 → 2), so the gate and its
    // note must be recomputed here, not only on a tick.
    syncConsents();
    syncScrollHint();
  }

  /**
   * Elek F-1: a VALID Hungarian adószám inside free text. MIRRORS
   * src/billing/taxId.ts findHuTaxNumberInText — the server is the authority (it
   * refuses the order); this copy only lets us ASK before the buyer submits. Kept
   * in step by scripts/billing-taxid-in-address-check.mts (parity on vectors).
   */
  function huTaxInText(text) {
    var re = /(?<!\d)\d{8}-?\d-?\d{2}(?!\d)/g, m;
    while ((m = re.exec(String(text || "")))) {
      var d = m[0].replace(/\D/g, "");
      var w = [9, 7, 3, 1, 9, 7, 3], s = 0;
      for (var i = 0; i < 7; i++) s += Number(d[i]) * w[i];
      var county = Number(d.slice(9, 11));
      if ((10 - (s % 10)) % 10 === Number(d[7]) && "12345".indexOf(d[8]) > -1 &&
          ((county >= 2 && county <= 44) || county === 51)) {
        return { raw: m[0], norm: d.slice(0, 8) + "-" + d.slice(8, 9) + "-" + d.slice(9, 11) };
      }
    }
    return null;
  }
  function selectBuyerType(t) {
    var btn = panel.querySelector('.cit-cfg-bt[data-btype="' + t + '"]');
    if (btn && btn.getAttribute("aria-checked") !== "true") btn.click();
  }
  function syncTaxHint() {
    var box = panel.querySelector("[data-taxhint]");
    if (!box) return;
    var country = (bInput("buyer_country") || {}).value || "";
    var keys = ["buyer_address", "buyer_city", "buyer_name"], hit = null;
    if (country === "HU") {
      for (var i = 0; i < keys.length && !hit; i++) {
        var f = bInput(keys[i]);
        hit = f ? huTaxInText(f.value) : null;
      }
    }
    if (!hit) {
      box.setAttribute("hidden", "");
      box.innerHTML = "";
      return;
    }
    box.innerHTML =
      "<span>" + esc(tr("Ez egy adószámnak tűnik: {tax}. A címbe nem kerülhet, mert így a számlán is a címben állna.").replace("{tax}", hit.norm)) + "</span>" +
      '<button type="button" class="cit-cfg-taxmove">' + esc(tr("Áthelyezem az Adószám mezőbe")) + "</button>";
    box.removeAttribute("hidden");
    box.querySelector(".cit-cfg-taxmove").addEventListener("click", function () {
      keys.forEach(function (k) {
        var f = bInput(k);
        if (f) f.value = f.value.split(hit.raw).join("").replace(/\s{2,}/g, " ").replace(/[\s,;]+$/, "").trim();
      });
      selectBuyerType("business");
      var tax = bInput("buyer_tax_number");
      if (tax) {
        tax.value = hit.norm;
        tax.focus();
      }
      syncTaxHint();
      track("tax_moved_from_address", {});
    });
  }
  // Delegated: the billing fields may be (re)built after this runs.
  panel.addEventListener("input", function (e) {
    var k = e.target && e.target.getAttribute && e.target.getAttribute("data-f");
    if (k === "buyer_address" || k === "buyer_city" || k === "buyer_name") syncTaxHint();
    // 3/10: HR — whether a VAT number is typed decides the VIES note and the VAT sentence.
    if (k === "buyer_eu_vat_number") syncBillingFields();
  });

  panel.querySelectorAll(".cit-cfg-bt").forEach(function (b) {
    b.addEventListener("click", function () {
      buyerType = b.getAttribute("data-btype") || "individual";
      panel.querySelectorAll(".cit-cfg-bt").forEach(function (x) {
        var on = x === b;
        x.classList.toggle("cit-cfg-bt--on", on);
        x.setAttribute("aria-checked", on ? "true" : "false");
      });
      clearErrors();
      syncBillingFields();
      track("buyer_type_select", { buyer_type: buyerType });
    });
  });
  var countrySel = bInput("buyer_country");
  if (countrySel) countrySel.addEventListener("change", syncBillingFields);
  // Every consent tick re-runs the gate (delegated: the ÁSZF row only exists when
  // a real document does, so binding per-box would silently skip it).
  if (actEl) actEl.addEventListener("change", syncConsents);
  syncBillingFields();

  /**
   * The header strap, step-aware (contract ④). On the paying screen it names the
   * charge; on step 2 ("choose") it names what comes next — still no charge, and it
   * says so; while browsing the promise is TRUE and stays.
   */
  function setStrap(paying) {
    var h = panel.querySelector(".cit-cfg-head h2");
    var p = panel.querySelector(".cit-cfg-head p");
    if (!h || !p) return;
    panel.querySelector(".cit-cfg-head").classList.toggle("cit-cfg-head--charge", paying === true);
    if (paying === "addr") {
      h.textContent = tr("Az oldal címe");
      p.textContent = tr("Ezen a címen lesz elérhető az elkészült oldala.");
    } else if (paying === "choose") {
      h.textContent = tr("Fizetés módja");
      p.textContent = tr("Még nem fizet — a következő lépésben adja meg a számlázási adatokat.");
    } else if (paying) {
      h.textContent = tr("Fizetés");
      // The amount is repeated here on purpose: the sentence that warns about the
      // charge should name it, not point vaguely at a number further down.
      p.innerHTML =
        tr("A {b} gomb valódi kártyaterhelést indít").replace("{b}", "<b>" + esc(tr("Fizetek")) + "</b>") +
        ' — <b class="cit-cfg-strap-amt"></b>.';
      syncStrapAmount();
    } else {
      h.textContent = browseHead();
      p.textContent = browseSub();
    }
  }

  panel.querySelector(".cit-cfg-back3").addEventListener("click", function () {
    // ADR-0395: back to the address step, not to the package list
    goStep(2);
  });

  // billing-period toggle (monthly | annual)
  //
  // ⭐ TWO places carry this switch — the module step and the pay step (approved
  // contract: checkout-item-block ⑤, "the switch belongs where the decision is
  // made"). They share this ONE handler and this ONE `period` variable on
  // purpose: a second copy of the rule is how two different truths end up on one
  // screen, which is a mistake this codebase has already paid for.
  //
  // ⛔ The pressed state is therefore synced BY VALUE, not by identity. With
  // `x === b` only the clicked button lit up, so switching on the pay step left
  // the module step's switch showing the OLD cycle — one state, two disagreeing
  // indicators.
  panel.querySelectorAll(".cit-cfg-popt").forEach(function (b) {
    b.addEventListener("click", function () {
      period = b.getAttribute("data-period") || "monthly";
      syncPeriodButtons();
      updateSummary();
      track("period_select", { period: period });
    });
  });
  /** What the free months are worth: the monthly LIST total × free months. The
   *  domain fee is excluded — the free months discount our service, never the
   *  pass-through registrar cost (ADR-0109 ⑥, ADR-0211 ②). */
  function annualSaving() {
    return monthlyTotal() * PRICING.annualFreeMonths;
  }
  /** Contract period-badge ②⑤: the annual card advertises the saving in forints. */
  function syncAnnualBadge() {
    var free = PRICING.annualFreeMonths;
    var badge = panel.querySelector(".cit-cfg-popt__badge");
    var gain = panel.querySelector(".cit-cfg-popt__gain");
    if (!badge || !gain) return;
    if (!(free > 0)) {
      // No free months → nothing to advertise; never a "0 hó ingyen" badge.
      badge.hidden = true;
      gain.textContent = tr("a legjobb ár");
      return;
    }
    badge.hidden = false;
    badge.textContent =
      "−" + fmt(annualSaving()) + " · " + trn("{n} hó ingyen", String(free)).replace("{n}", String(free));
    var domOn = !!DOM && domainType === "citoviso_registered" && domainEligible();
    var yearly = annualTotal() + (domOn ? domainFeeMonthly() * 12 : 0);
    var paid = tr("{paid} hónap áráért 12")
      .replace("{paid}", String(12 - free));
    gain.innerHTML =
      '<span class="cit-cfg-gain-n">' + esc(paid) + "</span>" +
      // The wide form is the contract's own wording (period-badge ⑤: "{12−n} hónap
      // áráért 12 — {éves ár}/év"). An extra "hónap" here pushed it to 213 px in a
      // 172 px card and it broke onto two lines on every desktop (owner, 2026-09-26).
      '<span class="cit-cfg-gain-w">' + esc(paid + " — ") +
      // the amount never breaks inside the number ("95 / 000 Ft")
      '<span class="cit-cfg-gain-amt">' + esc(fmt(yearly) + tr("/év")) + "</span></span>";
  }
  /**
   * proba-C (contract 1-vasarlas A): what the first fee saves. Annual — the free months AND
   * the trial % on the first year, added up; monthly — honestly "only the first month",
   * with the way to annual. A lapsed trial (list price) keeps only the annual nudge.
   */
  // Elek3 A5: the savings breakdown folds on a narrow panel; the visitor's own open/close
  // survives the re-renders (every price change rebuilds the box).
  var tsaveOpen = false;
  function tsaveFold() {
    // The panel may still be hidden (0 wide) at the first render — then the window decides.
    return (panel.clientWidth || window.innerWidth || 0) < 560;
  }
  panel.addEventListener(
    "toggle",
    function (e) {
      if (e.target && e.target.classList && e.target.classList.contains("cit-cfg-tsave--fold")) tsaveOpen = e.target.open;
    },
    true,
  );
  function trialSaveHtml() {
    if (!CONT) return "";
    var m = monthlyTotal();
    var y = annualTotal();
    var free = m * 12 - y;
    var yOff = OFFER ? y - offerPrice(y) : 0;
    var row = function (k, v, cls) {
      return '<div class="cit-cfg-tsave__r' + (cls || "") + '"><span>' + esc(k) + "</span><span>" + esc(v) + "</span></div>";
    };
    if (period === "annual") {
      if (!OFFER) return "";
      var rows =
        row(tr("12 havi díj listaáron"), fmt(m * 12)) +
        (free > 0 ? row(trn("Éves fizetés: {n} hónap ingyen", String(PRICING.annualFreeMonths)).replace("{n}", String(PRICING.annualFreeMonths)), "−" + fmt(free)) : "") +
        row(tr("{name} (−{p}%) az első évre").replace("{name}", offerName()).replace("{p}", String(OFFER.percent)), "−" + fmt(yOff));
      // Elek3 A5: on a phone the sticky foot (period + total + offer line + four rows) took
      // half the screen and left one and a half package cards to choose from. There the
      // breakdown folds under its sum — one tap away, nothing removed; wide screens keep it open.
      if (tsaveFold()) {
        return (
          '<details class="cit-cfg-tsave cit-cfg-tsave--fold"' + (tsaveOpen ? " open" : "") + ">" +
          '<summary class="cit-cfg-tsave__r cit-cfg-tsave__r--sum"><span>' + esc(tr("Megtakarítás az első évben")) +
          "</span><span>−" + esc(fmt(free + yOff)) + I.chev + "</span></summary>" +
          rows +
          "</details>"
        );
      }
      return (
        '<div class="cit-cfg-tsave">' +
        rows +
        row(tr("Megtakarítás az első évben"), "−" + fmt(free + yOff), " cit-cfg-tsave__r--sum") +
        "</div>"
      );
    }
    var text = OFFER
      ? tr("Havi fizetésnél a −{p}% csak az első hónapra jár (−{a}). Évesen az első évben −{y}.")
          .replace("{p}", String(OFFER.percent))
          .replace("{a}", fmt(m - offerPrice(m)))
          .replace("{y}", fmt(free + yOff))
      : free > 0
        ? trn("Évesen {n} hónap ingyen (−{a}).", String(PRICING.annualFreeMonths)).replace("{n}", String(PRICING.annualFreeMonths)).replace("{a}", fmt(free))
        : "";
    if (!text) return "";
    return (
      '<div class="cit-cfg-tnudge">' + esc(text) +
      ' <button type="button" class="cit-cfg-toannual">' + tr("Évesre váltok") + "</button></div>"
    );
  }
  function syncTrialBoxes() {
    if (!CONT) return;
    var box = panel.querySelector(".cit-cfg-tsavebox");
    if (box) box.innerHTML = trialSaveHtml();
    var note = panel.querySelector(".cit-cfg-cnote");
    if (note) {
      note.textContent = CONT.lapsed
        ? tr("Az ingyenes próba {d}-ig tartott, a honlap szünetel. A díj a listaár; a fizetés után a honlap azonnal visszakapcsol.").replace("{d}", huDay(CONT.trialEndIso).replace(/\.$/, ""))
        : tr("Amit most nem választ ki, az is bekapcsolva marad a próba végéig ({d}), csak utána kapcsol ki.").replace("{d}", huDay(CONT.trialEndIso));
    }
  }
  // "Évesre váltok" — the same switch as the period buttons (ONE handler, ONE state).
  panel.addEventListener("click", function (e) {
    var t = e.target && e.target.closest ? e.target.closest(".cit-cfg-toannual") : null;
    if (!t) return;
    var ab = panel.querySelector('.cit-cfg-popt[data-period="annual"]');
    if (ab) ab.click();
  });
  function syncPeriodButtons() {
    panel.querySelectorAll(".cit-cfg-popt").forEach(function (x) {
      var on = x.getAttribute("data-period") === period;
      x.classList.toggle("cit-cfg-popt--on", on);
      x.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  // preset cards (div+role so the contents-disclosure button can nest validly)
  var presetsEl = panel.querySelector(".cit-cfg-presets");
  // What a package contains was invisible (owner report, 2026-08-19): every
  // card now discloses its full module checklist — included vs not included.
  function presetListHtml(p) {
    var set = {};
    (p.modules || []).forEach(function (id) {
      set[id] = true;
    });
    var rows = MODULES.map(function (m) {
      var inc = !!set[m.id] || !!(m.spine && m.present);
      return (
        '<span class="cit-cfg-pli' +
        (inc ? "" : " cit-cfg-pli--off") +
        '">' +
        (inc ? I.check : I.x) +
        "<span>" +
        esc(tr(m.label)) + // 3/10 (Elek HR: the „Što sadrži?” list in Hungarian)
        "</span></span>"
      );
    });
    // ADR-0366 (Elek 10-11 K1): when the market sells the domain AS PACKAGE CONTENT (ADR-0360,
    // DOM.pkgModules), the card's list says so — one more row of the same kind, ticked on the
    // packages that cover it. Before, only the address step two screens later showed „a csomag
    // része”, so the campaign's point (the buyer's own .hu address with the package) stayed invisible.
    // Not drawn when the domain is not package content (then it is a paid extra, as before).
    var pkgTlds = DOM && DOM.pkgModules && DOM.tlds
      ? DOM.tlds.filter(function (t) { return t.freeInPackage; }).map(function (t) { return t.tld; })
      : [];
    if (pkgTlds.length) {
      var dInc = DOM.pkgModules.every(function (id) { return !!set[id]; });
      rows.push(
        '<span class="cit-cfg-pli' +
          (dInc ? "" : " cit-cfg-pli--off") +
          '" data-pli="domain">' +
          (dInc ? I.check : I.x) +
          "<span>" +
          esc(tr("Saját domainnév") + " (" + pkgTlds.join(", ") + ")") +
          "</span></span>",
      );
    }
    return rows.join("");
  }
  PRESETS.forEach(function (p) {
    var count = (p.modules || []).length;
    var b = el(
      '<div class="cit-cfg-preset" role="button" tabindex="0" data-preset="' +
        esc(p.id) +
        '">' +
        // package-domain-badge B: only on a package that carries the own address FREE.
        (presetCarriesDomain(p) ? '<span class="cit-cfg-preset__dbadge">' + I.globe + esc(domainBadgeText()) + "</span>" : "") +
        '<span class="cit-cfg-preset__dot" aria-hidden="true"></span>' +
        '<span class="cit-cfg-preset__txt"><b>' +
        esc(tr(p.label)) +
        '</b><span class="cit-cfg-preset__note">' +
        esc(tr(p.note)) +
        "</span>" +
        '<button class="cit-cfg-preset__more" type="button" aria-expanded="false">' +
        trn("Mit tartalmaz? ({n} szekció)", String(count)).replace("{n}", String(count)) +
        '<span class="cit-cfg-chev" aria-hidden="true">' +
        I.chev +
        "</span></button></span>" +
        // Filled by syncPresetPrices() — NOT baked in here. Rendered once at
        // build time it could never follow the cycle switch standing right below
        // it (ADR-0164 ③).
        '<span class="cit-cfg-preset__price"></span>' +
        '<span class="cit-cfg-preset__list" hidden>' +
        presetListHtml(p) +
        "</span></div>"
    );
    function choose() {
      applyPreset(p);
      track("preset_select", { preset: p.id });
    }
    b.addEventListener("click", function (e) {
      if (e.target && e.target.closest && e.target.closest(".cit-cfg-preset__more")) return;
      choose();
    });
    b.addEventListener("keydown", function (e) {
      if (e.target !== b) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        choose();
      }
    });
    var moreBtn = b.querySelector(".cit-cfg-preset__more");
    var listEl = b.querySelector(".cit-cfg-preset__list");
    moreBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var opening = listEl.hasAttribute("hidden");
      if (opening) {
        listEl.removeAttribute("hidden");
        moreBtn.setAttribute("aria-expanded", "true");
        track("preset_info", { preset: p.id });
      } else {
        listEl.setAttribute("hidden", "");
        moreBtn.setAttribute("aria-expanded", "false");
      }
    });
    presetsEl.appendChild(b);
  });

  // detailed (grouped) toggles, hidden behind "Testre szabom"
  var detail = panel.querySelector(".cit-cfg-detail");
  GROUP_ORDER.forEach(function (g) {
    var mods = MODULES.filter(function (m) {
      return m.group === g;
    });
    if (!mods.length) return;
    detail.appendChild(el('<div class="cit-cfg-group">' + esc(tr(GROUPS[g] || g)) /* 3/10 */ + "</div>"));
    mods.forEach(function (m) {
      detail.appendChild(row(m));
    });
  });

  var customizeBtn = panel.querySelector(".cit-cfg-customize");

  // WHAT THE HEADER CLAIMS IS COUNTED FROM WHAT WAS RENDERED (Elek FK-005a H-2).
  // The number is read off the rows that actually exist, so the label cannot promise a
  // list the box does not have — and if there are no rows at all, the box is not a
  // package the buyer can open into nothing: it is removed.
  var detailRows = detail.querySelectorAll(".cit-cfg-rowbox").length;
  var customBox = panel.querySelector(".cit-cfg-custombox");
  if (!detailRows) {
    customBox.hidden = true;
  } else {
    panel.querySelector(".cit-cfg-customize__n").textContent = trn("{n} szekció", String(detailRows)).replace("{n}", String(detailRows),
    );
  }

  customizeBtn.addEventListener("click", function () {
    var opening = detail.hasAttribute("hidden");
    if (opening) {
      detail.removeAttribute("hidden");
      customizeBtn.setAttribute("aria-expanded", "true");
    } else {
      detail.setAttribute("hidden", "");
      customizeBtn.setAttribute("aria-expanded", "false");
    }
    syncMoreCue();
  });

  // ADR-0395: the address step's wiring (only when the manifest carries the domain step).
  if (DOM) {
    var dsec = panel.querySelector(".cit-cfg-dsec");
    var ownIn = panel.querySelector(".cit-cfg-dedit .cit-cfg-own__in");
    var ownBtn = panel.querySelector(".cit-cfg-dedit .cit-cfg-own__btn");
    var ownStatus = panel.querySelector(".cit-cfg-own__status");
    var dpop = panel.querySelector(".cit-cfg-dpop");
    // ADR-0251: the verdict is the REGISTRAR's own answer. Only "free" is offered unasked;
    // "unknown" (no answer) is kept for a name the buyer TYPED, confirmed at order time.
    function blocked(av) {
      return av === "taken" || av === "unavailable";
    }
    /** The one name on offer: the first registrar-free suggestion, an ending that is package
     *  content first when the selection carries one. */
    function bestSuggestion(list) {
      var free = list.filter(function (x) {
        return x.availability === "free" && domainTldOf(x.domain);
      });
      var inPkg = free.filter(function (x) {
        return domainTldOf(x.domain).freeInPackage;
      });
      return (freePkgTlds().length && inPkg[0]) || free[0] || null;
    }
    prepareAddress = function () {
      if (domainListLoaded || !DOM.suggestUrl) return;
      domainListLoaded = true;
      addrLoading = true;
      refreshDomainTerms();
      // A registrar that does not answer in 8 s must not hold the step: no name is offered.
      Promise.race([
        fetch(DOM.suggestUrl).then(function (r) {
          return r.json();
        }),
        new Promise(function (_, no) {
          setTimeout(no, 8000);
        }),
      ])
        .then(function (j) {
          return (j && j.suggestions) || [];
        })
        .catch(function () {
          return [];
        })
        .then(function (list) {
          var best = bestSuggestion(list);
          addrLoading = false;
          if (best) {
            addrCand = { domain: best.domain, availability: best.availability };
            track("domain_pick", { domain: best.domain, auto: true });
          } else addrEditing = !!DOM.checkUrl;
          refreshDomainTerms();
          updateSummary();
        });
    };
    setDomainType = function (type) {
      addrWant = type === "citoviso_registered";
      addrMode = type === "own" ? "own" : addrWant ? "reg" : "sub";
      addrWantTouched = true;
      refreshDomainTerms();
    };
    function setOwnStatus(cls, html) {
      ownStatus.className = "cit-cfg-own__status" + (cls ? " cit-cfg-own__status--" + cls : "");
      ownStatus.innerHTML = html;
    }
    function takeName(domain, availability) {
      addrCand = { domain: domain, availability: availability };
      addrMode = "reg";
      addrWant = true;
      addrWantTouched = true;
      addrEditing = false;
      setOwnStatus("", "");
      refreshDomainTerms();
      updateSummary();
      track("own_domain_pick", { domain: domain });
    }
    function checkName(name) {
      return fetch(DOM.checkUrl + "?name=" + encodeURIComponent(name)).then(function (r) {
        return r.json();
      });
    }
    var ownBusy = false;
    // Deliberately a BUTTON, not a debounced auto-check: each verdict is a registrar round
    // trip, and a half-typed "pel", "pelda", "pelda.h" would flash "foglalt" at an unfinished name.
    function checkOwn() {
      var name = ownIn.value.trim();
      if (!name) {
        setOwnStatus("bad", esc(tr("Adjon meg egy domain nevet")));
        return;
      }
      if (ownBusy) return;
      ownBusy = true;
      ownBtn.disabled = true;
      setOwnStatus("wait", esc(tr("Ellenőrzés…")));
      track("own_domain_check", {});
      checkName(name)
        .then(function (j) {
          if (!j || !j.ok) {
            setOwnStatus("bad", esc((j && j.reason) || tr("Nem használható domain név")));
            return;
          }
          ownIn.value = j.domain; // the cleaned form we actually checked
          if (!blocked(j.availability)) return takeName(j.domain, j.availability);
          // Taken: ONE alternative, never a list (owner, 2026-10-19).
          var parts = j.domain.split(".");
          var alt = parts[0] + "szallas." + parts.slice(1).join(".");
          return checkName(alt)
            .catch(function () {
              return null;
            })
            .then(function (a) {
              if (a && a.ok && a.availability === "free") {
                setOwnStatus(
                  "bad",
                  esc(tr("{name} foglalt. Ez szabad:").replace("{name}", j.domain)) +
                    ' <button type="button" class="cit-cfg-dalt" data-domain="' + esc(a.domain) + '">' + esc(a.domain) + "</button>",
                );
              } else {
                setOwnStatus("bad", esc(j.domain + " — " + (j.availability === "taken" ? tr("Foglalt") : tr("Nálunk nem igényelhető"))));
              }
            });
        })
        .catch(function () {
          setOwnStatus("bad", esc(tr("Most nem tudtuk ellenőrizni — próbálja újra.")));
        })
        .then(function () {
          ownBusy = false;
          ownBtn.disabled = false;
        });
    }
    ownBtn.addEventListener("click", checkOwn);
    ownIn.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        checkOwn();
      }
    });
    ownIn.addEventListener("input", function () {
      if (ownStatus.textContent) setOwnStatus("", "");
    });
    // ⛔ DELEGATED on the section: the status line is re-rendered, so a listener on the
    // alternative's own button would sit on a detached node.
    dsec.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      var alt = t.closest(".cit-cfg-dalt");
      if (alt) return takeName(alt.getAttribute("data-domain"), "free");
      if (t.closest(".cit-cfg-dedit__open")) {
        addrEditing = !addrEditing;
        setOwnStatus("", "");
        if (addrEditing) ownIn.value = "";
        refreshDomainTerms();
        if (addrEditing) ownIn.focus();
        return;
      }
      if (t.closest(".cit-cfg-dterms__open")) {
        dpop.innerHTML = domainTermsHtml();
        dpop.hidden = false;
        track("domain_terms_open", {});
        return;
      }
      if (t === dpop || t.closest(".cit-cfg-dpop__ok")) dpop.hidden = true;
    });
    // ADR-XXXX: the three-option list. A row's head picks it (click / Enter / Space).
    function pickMode(o) {
      if (o === "reg" && !domainEligible()) return;
      addrMode = o;
      addrWant = o === "reg" && !!addrCand;
      addrWantTouched = true;
      if (o === "reg" && !addrCand) addrEditing = !!DOM.checkUrl;
      track("domain_select", { choice: o === "reg" ? "custom" : o === "own" ? "own" : "sub" });
      refreshDomainTerms();
      updateSummary();
      if (o === "own" && oownIn && !ownCand) oownIn.focus();
    }
    dsec.addEventListener("click", function (e) {
      var h = e.target && e.target.closest ? e.target.closest(".cit-cfg-aopt__h") : null;
      if (h) pickMode(h.getAttribute("data-pick"));
      var buy = e.target && e.target.closest ? e.target.closest(".cit-cfg-oown__buy") : null;
      if (buy) {
        // A name nobody holds: offered as a NEW own name through the registrar check.
        pickMode("reg");
        addrEditing = true;
        ownIn.value = buy.getAttribute("data-domain");
        refreshDomainTerms();
        checkOwn();
      }
    });
    dsec.addEventListener("keydown", function (e) {
      var h = e.target && e.target.closest ? e.target.closest(".cit-cfg-aopt__h") : null;
      if (h && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        pickMode(h.getAttribute("data-pick"));
      }
    });
    var oownIn = panel.querySelector(".cit-cfg-oown__in");
    var oownBtn = panel.querySelector(".cit-cfg-oown__btn");
    var oownBusy = false;
    function oownStatus(cls, text) {
      var out = panel.querySelector(".cit-cfg-oown__out");
      out.className = "cit-cfg-oown__out" + (cls ? " cit-cfg-oown__out--" + cls : "");
      out.textContent = text;
    }
    // Recognition of the existing domain — an explicit button (DNS + registry round trips).
    function checkExisting() {
      var name = oownIn.value.trim();
      if (!name) return oownStatus("bad", tr("Adjon meg egy domain nevet"));
      if (oownBusy || !DOM.ownCheckUrl) return;
      oownBusy = true;
      oownBtn.disabled = true;
      ownCand = null;
      refreshDomainTerms();
      oownStatus("wait", tr("Megnézzük, kié a név és ki kezeli…"));
      track("own_existing_check", {});
      fetch(DOM.ownCheckUrl + "?name=" + encodeURIComponent(name))
        .then(function (r) {
          return r.json();
        })
        .then(function (j) {
          if (!j || !j.ok) return oownStatus("bad", (j && j.reason) || tr("Nem használható domain név"));
          oownIn.value = j.domain; // the cleaned form we actually checked
          ownCand = { domain: j.domain, registered: !!j.registered, provider: j.provider || null, mail: j.mail || null, hasSite: !!j.hasSite, oneClick: !!j.oneClick };
          addrMode = "own";
          addrWantTouched = true;
          refreshDomainTerms();
          updateSummary();
        })
        .catch(function () {
          oownStatus("bad", tr("Most nem tudtuk ellenőrizni — próbálja újra."));
        })
        .then(function () {
          oownBusy = false;
          oownBtn.disabled = false;
        });
    }
    if (oownBtn) {
      oownBtn.addEventListener("click", checkExisting);
      oownIn.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          checkExisting();
        }
      });
      oownIn.addEventListener("input", function () {
        if (ownCand) {
          ownCand = null;
          oownStatus("", "");
          refreshDomainTerms();
          updateSummary();
        }
      });
    }

    // ADR-0356: the rename block. The typed label is only a CANDIDATE until "Ezt választom";
    // the order carries the committed one (subHost/domainName), so a half-typed name never
    // reaches the order. The check is the same server rule (checkSubdomainAvailable: the
    // buyer's own former names are free for them, every other site's are taken).
    var ren = panel.querySelector(".cit-cfg-ren");
    if (ren && DOM.subCheckUrl) {
      var renOrig = DOM.subLabel;
      var renIn = ren.querySelector(".cit-cfg-ren__in");
      var renMsg = ren.querySelector(".cit-cfg-ren__msg");
      var renEdit = ren.querySelector(".cit-cfg-ren__edit");
      var renOpenRow = ren.querySelector(".cit-cfg-ren__openrow");
      var renOpen = ren.querySelector(".cit-cfg-ren__open");
      var renFate = ren.querySelector(".cit-cfg-ren__fate");
      var renHostEl = ren.querySelector(".cit-cfg-ren__host");
      var renCand = null; // last server verdict for the typed label
      var renTimer = null;
      var renSeq = 0;
      var renApply = ren.querySelector(".cit-cfg-ren__apply");
      var renMsgSet = function (cls, text) {
        renMsg.className = "cit-cfg-ren__msg" + (cls ? " cit-cfg-ren__msg--" + cls : "");
        renMsg.textContent = text;
        // Elek3 A4: a refused label (taken / reserved / too short) cannot be chosen — the
        // button says so instead of looking live and doing nothing.
        renApply.disabled = cls === "bad" && !!renCand && !renCand.ok;
      };
      var renCurrent = function () {
        return (subHost || renOrig + DOM.subBase).replace(DOM.subBase, "");
      };
      var renPaint = function () {
        var cur = renCurrent();
        renHostEl.textContent = cur + DOM.subBase;
        var changed = cur !== renOrig;
        renOpen.textContent = changed ? tr("Másik címet választok") : tr("Megváltoztatom a címet");
        renFate.hidden = !changed;
        if (changed) {
          renFate.innerHTML =
            "<b>" + esc(tr("Új cím: {host}").replace("{host}", cur + DOM.subBase)) + "</b><ul>" +
            "<li>" + esc(tr("A régi cím ({old}) örökre az újra irányít, és senki más nem kaphatja meg. A már kiküldött levelek, a névjegyre vagy a Google-profilba beírt cím tovább működik.").replace("{old}", renOrig + DOM.subBase)) + "</li>" +
            "<li>" + esc(tr("A honlap tartalma, a foglalások és a belépés nem változik.")) + "</li>" +
            "<li>" + esc(CONT.lapsed ? tr("Az új cím a folytatással, a fizetés után él.") : tr("Az új cím a megrendeléskor él.")) + "</li></ul>";
        }
      };
      var renCheck = function () {
        var label = renIn.value.trim();
        var seq = ++renSeq;
        if (!label) {
          renCand = null;
          renMsgSet("", "");
          return;
        }
        renMsgSet("wait", tr("Ellenőrzés…"));
        fetch(DOM.subCheckUrl + "?label=" + encodeURIComponent(label))
          .then(function (r) {
            return r.json();
          })
          .then(function (j) {
            if (seq !== renSeq) return; // a later keystroke owns the message
            renCand = j;
            if (j && j.ok && j.normalized === renCurrent()) renMsgSet("", tr("Ez a mostani cím."));
            else if (j && j.ok) renMsgSet("ok", tr("Szabad:") + " " + j.host);
            else renMsgSet("bad", ((j && j.reason) || tr("Nem választható")) + (j && j.normalized ? " (" + j.normalized + ")" : ""));
          })
          .catch(function () {
            if (seq !== renSeq) return;
            renCand = null;
            renMsgSet("bad", tr("Most nem tudtuk ellenőrizni — próbálja újra."));
          });
      };
      renIn.addEventListener("input", function () {
        if (renTimer) clearTimeout(renTimer);
        renCand = null;
        renApply.disabled = false;
        renTimer = setTimeout(renCheck, 350);
      });
      renIn.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          ren.querySelector(".cit-cfg-ren__apply").click();
        }
      });
      renOpen.addEventListener("click", function () {
        renEdit.hidden = false;
        renOpenRow.hidden = true;
        renIn.value = "";
        renCand = null;
        renMsgSet("", "");
        renIn.focus();
      });
      ren.querySelector(".cit-cfg-ren__cancel").addEventListener("click", function () {
        renEdit.hidden = true;
        renOpenRow.hidden = false;
        renPaint();
      });
      ren.querySelector(".cit-cfg-ren__apply").addEventListener("click", function () {
        if (!renIn.value.trim()) {
          renMsgSet("bad", tr("Adjon meg legalább egy betűt vagy számot."));
          return;
        }
        // The verdict must belong to what is in the box now; otherwise check first.
        if (!renCand) {
          if (renTimer) clearTimeout(renTimer);
          renCheck();
          return;
        }
        if (!renCand.ok) return;
        subHost = renCand.host;
        baseHost = subHost;
        if (domainType === "citoviso_sub") domainName = subHost;
        subOk = true;
        paintAddress();
        renEdit.hidden = true;
        renOpenRow.hidden = false;
        renPaint();
        track("subdomain_rename", { changed: renCurrent() !== renOrig });
      });
      renPaint();
    }

  }

  var sumEl = panel.querySelector(".cit-cfg-sum");
  // Price-change feedback: the running total is always on screen, but a silent
  // number swap is easy to miss while the eye is on the switch. Every change
  // pulses the total and names the difference for a beat ("+490 Ft/hó"), so the
  // prospect connects THIS switch to THAT amount.
  var lastMonthly = null;
  var deltaTimer = null;
  function deltaHtml(diff) {
    var sign = diff > 0 ? "+" : "−";
    return (
      '<span class="cit-cfg-delta cit-cfg-delta--' +
      (diff > 0 ? "up" : "down") +
      '">' +
      sign +
      fmt(Math.abs(diff)) +
      tr("/hó") +
      "</span>"
    );
  }
  // ADR-0088 price card (approved plan: assets/design-refs/console/offer-ui):
  // struck list total on top, the PAYABLE amount big, then the offer line and
  // the always-stated validity — single transaction, renewal at list price.
  /**
   * ⛔ `flatAmount` = a fee that is NEVER discounted (the custom domain, ADR-0109 ⑥).
   * It must ride INSIDE the totals, not hang under them: the shipped version left
   * the domain out of the big number, so a buyer paying 6 430 Ft read 5 430 Ft in
   * the largest type on the screen (owner, 2026-09-08). The approved contract
   * (design-refs/configurator/domain-monthly) always had it in the total.
   */
  function offerCardHtml(listAmount, perLabel, permoHtml, flatAmount) {
    // Elek L-2: the name comes from the SERVER (offerLabel, one place) — the left
    // item block and this card print the same words for the same offer.
    // A2 (Elek 10-11): ONE form of the name on every surface — „<name> (−X%)” (the invoice mail's).
    var l3 = tr("{name} (−{p}%) az első díjból").replace("{name}", offerName()).replace("{p}", String(OFFER.percent));
    if (CONT && offerDeadline()) {
      // proba-C: ONE discount, ONE deadline — the trial's last day.
      l3 += " · " + tr("érvényes {d}-ig, a próba végéig").replace("{d}", offerDayText());
    } else if (OFFER.kind === "escalation" && offerDeadline()) {
      l3 += " · " + tr("érvényes {d}-ig").replace("{d}", offerDeadlineText());
    }
    var flat = flatAmount || 0;
    var firstCharge = offerPrice(listAmount) + flat;
    var recurring = listAmount + flat;
    // proba-C: what the "first fee" is — the first YEAR on annual, only the first MONTH on monthly.
    var l4 = CONT
      ? period === "annual"
        ? tr("Az első díjra szól, ami évesnél az első év. Utána {price} / év (továbbra is {n} hónap ingyen).")
            .replace("{price}", fmt(recurring))
            .replace("{n}", String(PRICING.annualFreeMonths))
        : tr("Havi fizetésnél csak az első hónapra szól. Utána {price} / hó.").replace("{price}", fmt(recurring))
      : tr("Egyszeri kedvezmény — utána {price} {per} a díj.")
          .replace("{price}", fmt(recurring))
          .replace("{per}", perLabel.trim());
    return (
      '<span class="cit-cfg-off-l1">' + tr("Most fizetendő") +
      ' <s class="cit-cfg-off-list">' + fmt(recurring) + "</s></span>" +
      // ADR-0498: a "[TESZT]" lead's card shows the amount really charged (syncStrapAmount's rule).
      '<b>' + fmt(window.CIT_TEST_CHARGE && typeof window.CIT_TEST_CHARGE[PRICING.currency] === "number" ? window.CIT_TEST_CHARGE[PRICING.currency] : firstCharge) + "</b> " + perLabel + " " + permoHtml +
      // ⛔ The discount is ONE-OFF; saying only the discounted figure under a
      // "/ hó" label reads as the standing price. Name what comes after it.
      '<span class="cit-cfg-off-l3' + (OFFER.kind === "escalation" ? " cit-cfg-off-l3--hot" : "") + '">' + l3 + "</span>" +
      // perLabel is " / hó" | " / év" — join with a space so it does not read "Ft/ hó"
      '<span class="cit-cfg-off-l4">' + esc(l4) + "</span>"
    );
  }
  /**
   * What the card is charged RIGHT NOW, in the currently selected cycle — the
   * single figure the strap, the pay button and the price card must all agree on.
   * Mirrors the amount posted as `price` in the order payload below (offer-priced
   * service + the never-discounted domain fee for the whole cycle, ADR-0109 ⑥).
   */
  /** currentCharge() at list price — the amount the step-2 card strikes through. */
  function listCharge() {
    var domOn = !!DOM && domainType === "citoviso_registered" && domainEligible();
    var domMonthly = domOn ? domainFeeMonthly() : 0;
    return period === "annual" ? annualTotal() + domMonthly * 12 : monthlyTotal() + domMonthly;
  }
  function currentCharge() {
    var domOn = !!DOM && domainType === "citoviso_registered" && domainEligible();
    var domMonthly = domOn ? domainFeeMonthly() : 0;
    return period === "annual"
      ? offerPrice(annualTotal()) + domMonthly * 12
      : offerPrice(monthlyTotal()) + domMonthly;
  }

  /**
   * Step 1's one-row total (contract order-two-step ①). It shows the SAME figure
   * as the step-2 card — currentCharge(), what the card is charged first — so the
   * two steps cannot disagree. With an offer the line under it says the discount
   * is on the FIRST fee only; the card on step 2 carries the full offer wording.
   * The change pulse lives here too: on step 1 this row is the total the eye is on.
   */
  var miniAmt = panel.querySelector(".cit-cfg-mini__amt");
  var miniOffer = panel.querySelector(".cit-cfg-mini__offer");
  var miniDeltaTimer = null;
  function syncMini(diff) {
    if (!miniAmt) return;
    // L3-2 (contract order-step1-offer, owner „B” 2026-10-03): with an offer, step 1 strikes the
    // SAME list amount the step-2 card strikes, so the two steps cannot name two savings.
    // Owner 2026-10-21: the struck list price and the payable sum used to share one size and
    // one line, so the figure actually charged "melted into" the bar. The payable sum and its
    // unit now ride in their own `.cit-cfg-mini__due` span — the bar's largest, boldest element
    // (CSS) — while the struck list price stays small and faint before it. The `<s>` and the
    // digit order are untouched: the guards read `.cit-cfg-mini__amt s` and the text's numbers.
    miniAmt.innerHTML =
      (OFFER ? "<s>" + esc(fmt(listCharge())) + "</s> " : "") +
      '<span class="cit-cfg-mini__due">' + esc(fmt(currentCharge())) +
      " <small>" + esc(period === "annual" ? tr("/ év") : tr("/ hó")) + "</small></span>";
    // No change chip under an offer: its green „−2 325 Ft/hó” read as the saving (Elek L3-2).
    if (diff && !OFFER) {
      miniAmt.innerHTML += deltaHtml(diff);
      if (miniDeltaTimer) clearTimeout(miniDeltaTimer);
      miniDeltaTimer = setTimeout(function () {
        var d = miniAmt.querySelector(".cit-cfg-delta");
        if (d) d.classList.add("cit-cfg-delta--out");
      }, 2200);
    }
    if (miniOffer && CONT && OFFER) {
      // proba-C (contract 1-vasarlas A): the deadline rides in the price line — no ribbon.
      miniOffer.textContent =
        (period === "annual"
          ? tr("{name} (−{p}%) az első évre · a próba végéig, {d}-ig")
          : tr("{name} (−{p}%) — csak az első hónapra · a próba végéig, {d}-ig"))
          .replace("{name}", offerName())
          .replace("{p}", String(OFFER.percent))
          .replace("{d}", offerDayText());
    } else if (miniOffer) {
      miniOffer.textContent = OFFER
        ? tr("{name} (−{p}%) −{amount} az első díjból")
            .replace("{name}", offerName())
            .replace("{p}", String(OFFER.percent))
            .replace("{amount}", fmt(listCharge() - currentCharge())) +
          (offerDeadline() ? " · " + tr("érvényes {d}-ig").replace("{d}", offerDeadlineText()) : "")
        : "";
    }
    // The small switch's "−n hó": nothing to advertise when there are no free months
    // (period-badge ②: never a zero).
    var g = panel.querySelector(".cit-cfg-ppill__g");
    if (g) {
      var free = PRICING.annualFreeMonths;
      g.textContent = free > 0 ? trn("−{n} hó", String(free)).replace("{n}", String(free)) : "";
    }
  }

  /**
   * Keeps the strap's amount and the pay button's label on the SAME number as the
   * price card. ⛔ A button reading "Fizetéshez" next to a big number was how the
   * two could drift apart unnoticed; naming the sum on the button makes any future
   * divergence visible on the screen itself.
   */
  function syncStrapAmount() {
    // ADR-0498: a "[TESZT]" lead's card is charged the provider minimum (configurator.ts injects it only
    // for such a lead) — the strap and the button name THAT amount, the note keeps the list figure.
    var tc = window.CIT_TEST_CHARGE && window.CIT_TEST_CHARGE[PRICING.currency];
    var amt = fmt(typeof tc === "number" ? tc : currentCharge());
    var s = panel.querySelector(".cit-cfg-strap-amt");
    if (s) s.textContent = amt;
    if (payBtn && !payBtn.getAttribute("data-busy")) {
      payBtn.textContent = tr("Fizetek") + " — " + amt;
    }
    if (typeof tc === "number" && payBtn) {
      var note = panel.querySelector(".cit-cfg-testnote");
      if (!note) {
        note = document.createElement("p");
        note.className = "cit-cfg-testnote";
        payBtn.parentNode.insertBefore(note, payBtn.nextSibling);
      }
      note.textContent = "[TESZT] — terhelés: " + fmt(tc) + ", listaár: " + fmt(currentCharge()); // i18n-exempt: the owner's own test marker, shown only on a [TESZT] lead's page
    }
  }

  /**
   * Contract ⑦ — the standing obligation, stated BEFORE the money moves.
   *
   * The renewal amount is the LIST total (any offer is one-off, ADR-0088) plus
   * the never-discounted domain fee.
   *
   * ⛔ THE DATE IS NOT OURS TO GUESS. This used to print the anniversary of
   * TODAY, reasoning that the server anchors the cycle on `paid_at` and payment
   * follows within minutes. That holds only for a FIRST-EVER purchase:
   * `ensureSubscriptionForOrder` inserts onConflict-doNothing, so a buyer whose
   * tenant already runs a cycle keeps the original anniversary and this purchase
   * joins it (ADR-0080 ①/②). Measured 2026-09-13 (Elek FK-005a H-1): the promise
   * here read 2027. 09. 13. and the confirmation, three clicks later, 2027. 09. 10.
   * — three days apart on the same automatic card charge. CFG.renewal is the
   * server's answer from the one definition both screens now read; only when it
   * is absent (no cycle yet) does today's anniversary become the truthful
   * answer, and the sentence then names that basis out loud.
   */
  /**
   * The item box on the pay step (approved contract: checkout-item-block).
   *
   * Contract ③④⑦: the product sentence names the CYCLE, the list price line
   * names the cycle too, the discount line is a separate row — and there is NO
   * discount row when there is no offer (a "−0 Ft" line is noise that reads like
   * a broken calculation).
   *
   * The figures come from the SAME functions the headline card uses
   * (annualTotal/monthlyTotal + offerPrice), not from a second calculation: the
   * box must not be able to disagree with the number above it.
   */
  /**
   * The package cards' prices, in the currently selected cycle (ADR-0164 ③).
   *
   * Driven from the SAME recompute as everything else, so a cycle switch or a
   * module toggle can never leave a card advertising the other cycle's figure.
   * The `<small>` unit is rebuilt with the number — a stale suffix under a fresh
   * amount is the same lie in the other direction.
   */
  function syncPresetPrices() {
    panel.querySelectorAll(".cit-cfg-preset").forEach(function (el) {
      var id = el.getAttribute("data-preset");
      var p = null;
      PRESETS.forEach(function (x) { if (x.id === id) p = x; });
      var slot = el.querySelector(".cit-cfg-preset__price");
      if (!p || !slot) return;
      // With an offer the card shows what the buyer PAYS by default, the list
      // price struck above it — the same pair the summary below prints (order-step1-offer ①).
      // Owner 2026-10-07: the discount was only visible down in the summary.
      var list = presetTotal(p);
      slot.textContent = "";
      if (OFFER && offerPrice(list) < list) {
        var was = document.createElement("s");
        was.textContent = fmt(list);
        slot.appendChild(was);
      }
      slot.appendChild(document.createTextNode(fmt(offerPrice(list))));
      var unit = document.createElement("small");
      unit.textContent = period === "annual" ? tr("/év") : tr("/hó");
      slot.appendChild(unit);
      // The offer is ONE-OFF (ADR-0088): a bare "7 125 Ft/hó" would read as the
      // lasting price. Owner 2026-10-07: name it on the card too, not only below.
      if (OFFER && offerPrice(list) < list) {
        var first = document.createElement("span");
        first.className = "cit-cfg-preset__first";
        first.textContent = tr("első díj");
        slot.appendChild(first);
      }
    });
  }

  function syncItemBlock() {
    var sub = panel.querySelector(".cit-cfg-item-sub");
    if (!sub) return;
    var annual = period === "annual";
    sub.textContent = annual
      ? trn("Citoviso honlap — éves előfizetés (12 hónap, ebből {n} hónap ingyen).", String(PRICING.annualFreeMonths))
          .replace("{n}", String(PRICING.annualFreeMonths))
      : tr("Citoviso honlap — havi előfizetés (bármikor lemondható).");

    var list = annual ? annualTotal() : monthlyTotal();
    var per = annual ? tr("/ év").trim() : tr("/ hó").trim();
    var lineEl = panel.querySelector(".cit-cfg-item-list");
    lineEl.children[0].textContent = annual ? tr("Éves listaár") : tr("Havi listaár");
    lineEl.children[1].textContent = fmt(list) + " " + per;

    var discEl = panel.querySelector(".cit-cfg-item-disc");
    var off = list - offerPrice(list);
    if (OFFER && off > 0) {
      discEl.children[0].textContent = offerName() + " (−" + String(OFFER.percent) + "%)";
      discEl.children[1].textContent = "−" + fmt(off);
      discEl.removeAttribute("hidden");
    } else {
      discEl.setAttribute("hidden", "");
    }
  }

  function syncNextCharge() {
    var el = panel.querySelector(".cit-cfg-nextcharge");
    if (!el) return;
    var RN = CFG.renewal || {};
    var domOn = !!DOM && domainType === "citoviso_registered" && domainEligible();
    // The tenant's EXISTING domain wins: it is already on the renewal invoice,
    // and adding the one being configured on top would bill the name twice.
    var domMonthly = RN.domainMonthly || (domOn ? domainFeeMonthly() : 0);
    var months = period === "annual" ? 12 : 1;
    // ⛔ The domain fee is NOT discounted by the free months — that discount is on
    // OUR service, never on the pass-through registrar cost (ADR-0109 ⑥), which is
    // why it is multiplied separately here instead of riding annualTotal().
    var mod = renewalModulesMonthly();
    var listTotal =
      period === "annual" ? mod * (12 - PRICING.annualFreeMonths) + domMonthly * 12 : mod + domMonthly;
    var anchor = RN.date || null;
    var date, sentence;
    if (anchor) {
      date = huDay(anchor);
      sentence = tr("A következő terhelés meglévő előfizetése fordulónapján, {date}: {amount} {per}, automatikusan.");
    } else if (CONT && !CONT.lapsed) {
      // ADR-0354 ⓐ (subscription.ts): paid during the trial, the paid period starts the day
      // AFTER the trial's last day — the free days left are kept.
      date = huDay(isoAddMonths(CONT.paidStartIso, months));
      sentence =
        (CONT.freeDaysLeft > 0
          ? tr("A fizetett időszak a próba vége után indul ({start}) — a hátralévő {n} ingyen nap megmarad.")
          : tr("A fizetett időszak a próba vége után indul ({start})."))
          .replace("{start}", huDay(CONT.paidStartIso))
          .replace("{n}", String(CONT.freeDaysLeft)) +
        " " +
        tr("A következő terhelés {date}: {amount} {per}, automatikusan.");
    } else {
      var d = new Date();
      d.setMonth(d.getMonth() + months);
      date = ymdLabel(d.getFullYear(), d.getMonth() + 1, d.getDate());
      sentence = tr("A következő terhelés a mai fizetéstől számítva {date}: {amount} {per}, automatikusan.");
    }
    el.textContent = sentence
      .replace("{date}", date)
      .replace("{amount}", fmt(listTotal))
      .replace("{per}", period === "annual" ? tr("/ év").trim() : tr("/ hó").trim());
  }

  /**
   * The MONTHLY module side of the next renewal invoice.
   *
   * ⛔ What the buyer ticks is only part of it. A tenant who already has a cycle
   * renews EVERYTHING monthly they hold (ADR-0080 ①), so the modules they already
   * pay for count even when left unticked here — the confirmation prices them,
   * and until this existed the two screens disagreed on the amount exactly the
   * way they disagreed on the date (Elek FK-005a H-1).
   *
   * ⭐ The union goes through the SAME countsToward() the cart uses — one
   * predicate, not a second copy. (The Modulok tab already showed what two copies
   * cost: 60 700 Ft and 53 800 Ft for the same invoice, on one screen.)
   * `otherModulesMonthly` is the server's sum of what the tenant owns that this
   * configurator does not even list, and therefore cannot price.
   */
  function renewalModulesMonthly() {
    var RN = CFG.renewal || {};
    var set = {};
    MODULES.forEach(function (m) {
      if (selected[m.id]) set[m.id] = true;
    });
    (RN.ownedModuleIds || []).forEach(function (id) {
      set[id] = true;
    });
    var t = PRICING.base;
    MODULES.forEach(function (m) {
      if (countsToward(m, set)) t += priceById[m.id];
    });
    return t + (RN.otherModulesMonthly || 0);
  }

  /** `2027-09-10` → `2027. 09. 10.` — the client twin of src/text/day.ts.
   *  A pure string transform on purpose: routing a calendar day through Date()
   *  parses it as UTC midnight and prints the previous day west of Greenwich. */
  function huDay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return m ? ymdLabel(+m[1], +m[2], +m[3]) : iso;
  }
  /** 3/10 (Elek HR: „2026. 12. 22.” on a Croatian pay step): a calendar day in the page's
   *  language — the Hungarian page keeps `2026. 12. 22.` byte for byte (src/text/day.ts twin). */
  function ymdLabel(y, mo, d) {
    var pl = (document.documentElement.lang || "hu").slice(0, 2);
    if (pl === "hu") return y + ". " + pad2(mo) + ". " + pad2(d) + ".";
    try {
      return new Intl.DateTimeFormat(pl, { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" })
        .format(new Date(Date.UTC(y, mo - 1, d)));
    } catch (e) {
      return y + ". " + pad2(mo) + ". " + pad2(d) + ".";
    }
  }
  /** `2026-10-24` + 1 → `2026-11-24` (day clamped to the month's end), a pure calendar step. */
  function isoAddMonths(iso, k) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m) return iso;
    var y = +m[1], mo = +m[2] - 1 + k, d = +m[3];
    y += Math.floor(mo / 12);
    mo = ((mo % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return y + "-" + pad2(mo + 1) + "-" + pad2(Math.min(d, last));
  }
  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function updateSummary() {
    if (PLANS) plapSyncOrder();
    // ⭐ EGY TORKOLAT: a függőségi sor-állapot minden újraszámoláskor frissül, így
    // nem lehet elfelejteni egy új beavatkozási pontnál (csomagváltás, visszavétel,
    // kiváltás). Idempotens — a ciklus- és domain-váltás is bátran hívhatja.
    syncDeps();
    var n = 0;
    MODULES.forEach(function (m) {
      if (selected[m.id]) n++;
    });
    // ADR-0109 ⑥: the custom domain is a flat, never-discounted fee — but it IS
    // part of what the buyer pays, so it belongs INSIDE the headline figure. The
    // annual cycle carries 12 months of it (the free months are a discount on OUR
    // service and never touch the pass-through registrar cost).
    var domOn = !!DOM && domainType === "citoviso_registered" && domainEligible();
    var domMonthly = domOn ? domainFeeMonthly() : 0;
    var nowMonthly = offerPrice(monthlyTotal()) + domMonthly;
    var diff = lastMonthly === null ? 0 : nowMonthly - lastMonthly;
    lastMonthly = nowMonthly;
    sumEl.classList.toggle("cit-cfg-sum--offer", !!OFFER);
    if (period === "annual") {
      var a = annualTotal();
      var domA = domMonthly * 12;
      var permoA =
        '<span class="cit-cfg-permo">(' + fmt((offerPrice(a) + domA) / 12) + tr("/hó") + " · " +
        trn("{n} hónap ingyen", String(PRICING.annualFreeMonths)).replace("{n}", String(PRICING.annualFreeMonths)) + ")</span>";
      sumEl.innerHTML = OFFER
        ? offerCardHtml(a, tr("/ év"), permoA, domA)
        : '<b>' + fmt(a + domA) + "</b> " + tr("/ év") + " " + permoA;
      // Contract period-badge ⑥: the saving named in forints once the deal is chosen.
      if (CONT && OFFER) {
        sumEl.innerHTML += trialSaveHtml();
      } else if (PRICING.annualFreeMonths > 0) {
        sumEl.innerHTML +=
          '<span class="cit-cfg-save">' +
          tr("{amount} megtakarítás a havi fizetéshez képest").replace("{amount}", fmt(annualSaving())) +
          "</span>";
      }
    } else {
      var m0 = monthlyTotal();
      var permoM =
        '<span class="cit-cfg-permo">· ' + trn("{n} szekció", String(n)).replace("{n}", String(n)) + "</span>";
      sumEl.innerHTML = OFFER
        ? offerCardHtml(m0, tr("/ hó"), permoM, domMonthly)
        : '<b>' + fmt(m0 + domMonthly) + "</b> " + tr("/ hó") + " " + permoM;
      if (CONT) sumEl.innerHTML += trialSaveHtml();
    }
    // proba-C: after the trial the price is the list price — said once, where the price is.
    if (CONT && CONT.lapsed && CONT.hadOffer && !OFFER) {
      sumEl.innerHTML +=
        '<span class="cit-cfg-off-l4">' + esc(tr("Listaár — a próba-kedvezmény a próba végével lejárt.")) + "</span>";
    }
    if (diff) {
      sumEl.innerHTML += deltaHtml(diff);
      sumEl.classList.remove("cit-cfg-sum--bump");
      void sumEl.offsetWidth; // restart the pulse
      sumEl.classList.add("cit-cfg-sum--bump");
      if (deltaTimer) clearTimeout(deltaTimer);
      deltaTimer = setTimeout(function () {
        var d = sumEl.querySelector(".cit-cfg-delta");
        if (d) d.classList.add("cit-cfg-delta--out");
        sumEl.classList.remove("cit-cfg-sum--bump");
      }, 2200);
    }
    // The domain is now INSIDE the total above; this line is the BREAKDOWN, so the
    // buyer can see which part of the figure is the name and that it is never
    // discounted. "+ saját cím" would read as an extra on top of the total again.
    if (domOn) {
      var dFee = domainFeeMonthly();
      sumEl.innerHTML +=
        '<span class="cit-cfg-domfee">' +
        (dFee === 0 ? tr("saját cím: a csomag része") : tr("ebből saját cím") + " " + fmt(dFee) + tr("/hó")) +
        (domainName ? " (" + esc(domainName) + ")" : "") +
        " · " +
        tr("{months} hó hűségidő").replace("{months}", String(DOM.minCommitmentMonths)) +
        (OFFER ? " · " + tr("kedvezmény nélkül") : "") +
        "</span>";
    } else if (DOM && freePkgTlds().length && domainIsPackage() && domainEligible()) {
      // package-domain-badge B: the platform address is chosen, but this selection carries the
      // own address free — the footer says so (it is a choice left on the table, not a charge).
      sumEl.innerHTML +=
        '<span class="cit-cfg-domfee cit-cfg-domfee--inc">' +
        esc(tr("saját {tld} cím választható — {p}").replace("{tld}", freePkgTlds().join("/")).replace("{p}", fmt(0))) +
        "</span>";
    }
    refreshDomainTerms();
    // ⛔ The strap and the button carry the same figure as the card — recomputed
    // on every change, so a module toggle or a period switch cannot leave the pay
    // button advertising a stale amount.
    syncStrapAmount();
    syncMini(diff);
    syncTrialBoxes();
    syncNextCharge();
    // …and so does the item box: contract ⑦ — switching the cycle must not leave
    // a single number on screen that belongs to the other one.
    syncItemBlock();
    // …and the package cards: they sit in the SAME footer as the cycle switch,
    // so a card still showing the other cycle is a contradiction the buyer can
    // see in one glance (ADR-0164 ③).
    syncPresetPrices();
    syncPeriodButtons();
    syncAnnualBadge();
    // The card's height moves with the offer/domain lines; on desktop it lives
    // inside the pinned action block, so the scroll affordance has to follow.
    syncScrollHint();
  }

  // default = the ALL-IN preset ("Teljes"): everything on (matches anchoring). K1 (Elek 10-11):
  // a trialist continuing preselects the package the trial RAN on — „mit tartson meg” must
  // not arrive with modules the trial never had already ticked.
  var contPreset =
    CONT && CONT.preset
      ? PRESETS.filter(function (pr) {
          return pr.id === CONT.preset;
        })[0]
      : null;
  // ⛔ applyPreset, not just the highlight: the ticked modules (and so the price) must follow,
  // or the card says „Ajánlott” while the total charges „Teljes” (measured on the first cut).
  if (contPreset) applyPreset(contPreset);
  else setActivePreset(PRESETS.length ? PRESETS[0].id : "teljes");
  // ADR-0515 §7 (Modulok és díjak „B”, próba alatt): the trialist picked the package AND the
  // modules on top of it in the admin — those arrive ticked too, with their hard requirements,
  // painted the way a hand toggle paints them (two phases: settle the selection, then the DOM).
  if (CONT && CONT.extra && CONT.extra.length) {
    var contBefore = setOf(selectedIds());
    CONT.extra.forEach(function (id) {
      if (defOf(id) && !selected[id]) {
        selected[id] = true;
        selfPicked[id] = true;
      }
    });
    depClosure(selectedIds()).forEach(function (id) {
      if (selected[id]) return;
      selected[id] = true;
      selfPicked[id] = false;
    });
    MODULES.forEach(function (m2) {
      if (!!contBefore[m2.id] === !!selected[m2.id]) return;
      applyModule(m2, selected[m2.id]);
      setRow(m2, selected[m2.id]);
      if (m2.supersedes) refreshSuperseded(m2.supersedes);
    });
    markCustom();
  }
  updateSummary();
  // The phone menu is built by cit-runtime.js at ITS boot, which may come after a
  // selection restored above — re-check the links once the page has settled.
  window.addEventListener("load", syncNavLinks);

  // `via` = where the panel was opened from (rendeles-panel README ①): "pill" = the
  // order button, "esc" = the escalation offer's button, "tab" = the edge tab,
  // "trial" = the order link under the free-trial form (ADR-0342).
  function open(via) {
    revealSamples(); // first open = the "all-in" reveal (full package visible)
    panel.classList.add("cit-cfg-open");
    panel.classList.add("cit-cfg-seen"); // the edge tab lives from now on
    panel.classList.remove("cit-cfg-collapsed");
    scrim.classList.add("cit-cfg-open");
    // ADR-0395: an open panel is never covered — the offer bar steps aside (its line is in the foot).
    document.documentElement.classList.add("cit-cfg-is-open");
    syncProgress();
    launch.hidden = true;
    syncTrialPill();
    syncFbCard();
    // "trial" = the order link at the foot of the free-trial form (ADR-0342 measurement).
    track("panel_open", { via: via === "esc" || via === "tab" || via === "trial" ? via : "pill" });
    if (!panelOpenedAt) panelOpenedAt = Date.now();
    sectionSeen("panel", SEC_TAIL);
    // The body only has measurable geometry once the panel is on stage.
    setTimeout(syncMoreCue, 340);
    if (via === "esc") escPanelOpen = true;
    // retegek-b (jog-provenance-or ②): on the plan page the payment provider's cookie question
    // waits for the step towards card payment — THIS panel is that step (every card checkout
    // starts in it); cit-consent.js asks only if the visitor has not decided yet.
    if (typeof window.citConsentAsk === "function") window.citConsentAsk();
  }
  // Collapse = slide away, the configuration survives; close (X) = reset the tab.
  // ⛔ BOTH bring the order pill back (owner, 2026-09-26: "ennek mindig láthatónak kell
  // lennie"). Collapse used to hide it and leave only the edge tab — a bare chevron
  // that nobody reads as "this is where you order" — so a lead who swiped the sheet
  // away lost the buy entry for good. The pill reopens the SAME configuration; the
  // edge tab is hidden while collapsed (CSS), because on a phone it sat under the pill.
  // Plan: assets/design-refs/prospect-page/order-pill/ (ADR-0242).
  function collapse() {
    panel.classList.remove("cit-cfg-open");
    document.documentElement.classList.remove("cit-cfg-is-open");
    panel.classList.add("cit-cfg-collapsed");
    scrim.classList.remove("cit-cfg-open");
    launch.hidden = false;
    syncTrialPill();
    syncFbCard();
    if (armPillAvoidance) setTimeout(placeLaunch, 0);
    track("panel_collapse", { seconds: panelSeconds() });
    panelOpenedAt = 0;
    escPanelGone();
  }
  function close() {
    panel.classList.remove("cit-cfg-open");
    document.documentElement.classList.remove("cit-cfg-is-open");
    panel.classList.remove("cit-cfg-seen");
    panel.classList.remove("cit-cfg-collapsed");
    scrim.classList.remove("cit-cfg-open");
    launch.hidden = false;
    syncTrialPill();
    syncFbCard();
    if (armPillAvoidance) setTimeout(placeLaunch, 0);
    // The X reset the tab: measured apart from the collapse (README ②).
    if (panelOpenedAt) track("panel_close", { seconds: panelSeconds() });
    panelOpenedAt = 0;
    escPanelGone();
  }
  launch.addEventListener("click", function () {
    // ADR-0440 ⑨: on the ask page the left pill is „Mennyibe kerül?” → the price card.
    if (launch.classList.contains("cit-cfg-launch--ask")) toPriceCard();
    else open("pill");
  });
  scrim.addEventListener("click", collapse);
  panel.querySelector(".cit-cfg-close").addEventListener("click", close);
  panel.querySelector(".cit-cfg-handle").addEventListener("click", function () {
    if (panel.classList.contains("cit-cfg-open")) collapse();
    else open("tab");
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && panel.classList.contains("cit-cfg-open")) collapse();
  });

  // ── ADR-0342: the free-trial form (frozen plan prospect-page/proba-gomb/, README 7–12) ──
  // Phone: a bottom sheet; desktop: a centred dialog. Built on the first open. The server
  // records the success itself (`trial_start` on this visit) — the page never writes a
  // success event, so a start is never counted twice.
  // EMAIL_RE mirrors src/tenant/contact.ts; the phone rule is the server's own
  // (window.CIT_PHONE_NORM = src/text/phone.ts PHONE_NORM_JS, injected with this runtime).
  var TRIAL_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  // ADR-0498: an e-mail-only country never gets an SMS (configurator.ts phoneScriptForArtifact) — the
  // trial's phone is optional there, and the form promises no SMS / no "we'll call you here".
  var PHONE_OPTIONAL = window.CIT_TRIAL_PHONE_OPTIONAL === true;
  var trialNorm =
    typeof window.CIT_PHONE_NORM === "function"
      ? window.CIT_PHONE_NORM
      : function (raw) {
          // no client mirror on the page → the server decides; never block a plausible number
          var v = String(raw || "").trim();
          return v ? v : null;
        };
  /** "+36301234567" → "+36 30 123 4567" (src/tenant/contact.ts printing rule). */
  function trialPretty(e) {
    // NEMZETKÖZI C: a non-Hungarian lead's page prints in its country's shape.
    if (typeof window.CIT_PHONE_PRETTY === "function") return window.CIT_PHONE_PRETTY(e);
    if (String(e).indexOf("+36") !== 0) return e;
    var n = e.slice(3);
    if (n[0] === "1") return "+36 1 " + n.slice(1, 4) + " " + n.slice(4);
    var r = n.slice(2);
    return "+36 " + n.slice(0, 2) + " " + r.slice(0, 3) + " " + r.slice(3);
  }
  function trialDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return ymdLabel(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  var tSheet = null;
  var tScrim = null;
  var tOpenedAt = 0;
  var tVia = "sticky";
  var tLastFocus = null;
  var tDone = false;
  var tStartedPlan = 0; // p-lap-vegleges: the plan the trial was started from (the „elküldtük” line)
  var tSending = false;

  /** The ÁSZF tick's label: the STAMPED wording (startTrial stores TERMS_ACCEPTANCE_V1),
   *  verbatim — its two document names become the links, as at the checkout. */
  function trialTermsHtml(text) {
    var B = CFG.billing || {};
    var html = esc(text);
    function link(phrase, href, fallbackLabel) {
      if (!href) return;
      var a = '<a href="' + esc(href) + '" target="_blank" rel="noopener">';
      var at = html.indexOf(esc(phrase));
      if (at >= 0) html = html.slice(0, at) + a + esc(phrase) + "</a>" + html.slice(at + esc(phrase).length);
      else html += " " + a + esc(fallbackLabel) + "</a>";
    }
    link("Általános Szerződési Feltételeit", B.termsUrl || null, tr("ÁSZF")); // i18n-exempt: matches the legal wording above
    link("Adatkezelési tájékoztatót", TRIAL.privacyUrl || null, tr("Adatkezelési tájékoztató")); // i18n-exempt: matches the legal wording above
    return html;
  }

  /**
   * The foot line. proba-C (ADR-0354, contract proba-c/2 (c) A): the trial does NOT cost the
   * discount — the very same offer holds to the trial's end (pinTrialOffer), so the line says
   * that in ONE sentence instead of "a próbával nem adódik össze" (three discounts at once).
   */
  // Elek3 B2: the percent the form last PRINTED — sent with the start, so the trial records
  // exactly the discount the lead read (0 = the form named none).
  var trialShownPct = 0;
  function trialAltText() {
    var pct = OFFER && Number(OFFER.percent) > 0 ? Math.round(Number(OFFER.percent)) : 0;
    trialShownPct = pct;
    if (!pct) return tr("Inkább most rendelné meg?");
    return tr("−{p}% az első díjból, ha a próba végéig megrendeli (a próba indításától {n} nap). Egy kedvezmény, utána a listaár érvényes.")
      .replace("{p}", String(pct))
      .replace("{n}", String(TRIAL_DAYS));
  }

  /**
   * ADR-0364 (B1, Elek 10-11): what the trial GIVES, from the manifest (trial/package.ts —
   * the same list startTrial grants). No `pkg` = every module, the „minden funkció” line is
   * true; otherwise the configured package's name and its modules, nothing more.
   */
  function trialWhatLine() {
    var pkg = TRIAL && TRIAL.pkg && TRIAL.pkg.modules && TRIAL.pkg.modules.length ? TRIAL.pkg : null;
    if (!pkg) return trialN(trn("{n} napig minden funkció: foglalási naptár, szobák, árak, galéria, vélemények, programajánló", TRIAL_DAYS));
    var list = pkg.modules
      .map(function (m) {
        return tr(m.label);
      })
      .join(" · ");
    return (
      pkg.label
        ? trialN(trn("{n} napig a próba csomagja ({pkg}): {list}", TRIAL_DAYS)).replace("{pkg}", tr(pkg.label))
        : trialN(trn("{n} napig a próbában: {list}", TRIAL_DAYS))
    ).replace("{list}", list);
  }

  function buildTrialSheet() {
    // ADR-0440 (kerdes-inditas ⑦, owner 2026-11-12): the ONE-CLICK start. The contact comes
    // prefilled (CFG.ask.contact) and is only shown — „Módosítom” opens the three fields; the
    // two ticks are gone, ONE sentence under the button (TRIAL_CLICKWRAP_V1, stamped verbatim)
    // stands for the ÁSZF and the §A photo declaration.
    tScrim = el('<div class="cit-cfg-tscrim" hidden></div>');
    tSheet = el(
      '<div class="cit-cfg-tsheet" role="dialog" aria-modal="true" aria-labelledby="cit-cfg-th" hidden>' +
        '<button class="cit-cfg-tx" type="button" aria-label="' + esc(tr("Bezárás")) + '">' + I.x + "</button>" +
        '<div class="cit-cfg-tbody" data-t="form">' +
        '<p class="cit-cfg-tkick">' + I.gift + "<span>" + esc(tr("Ingyenes próba")) + "</span></p>" +
        '<h3 class="cit-cfg-th" id="cit-cfg-th">' + esc(launchTitle()) + "</h3>" +
        '<p class="cit-cfg-tsub">' + esc(tr("Egy gombnyomás, és az oldal azonnal él.")) + "</p>" +
        (PLANS ? '<div class="cit-pk-tpick"></div>' : "") +
        '<p class="cit-cfg-taddr">' + I.globe + "<b>" + esc(TRIAL.sub || "") + "</b></p>" +
        '<ul class="cit-cfg-tfacts">' +
        "<li>" + I.okc + "<span>" + esc(trialN(trn("{n} napig ingyen, bankkártya nélkül", TRIAL_DAYS))) + "</span></li>" +
        "<li>" + I.okc + "<span>" + esc(tr("Úgy indul, ahogy most látja: nincs mit beállítania")) + "</span></li>" +
        "<li>" + I.okc + "<span>" + esc(tr("A vendégek érdeklődése közvetlenül Önhöz érkezik, jutalék nélkül")) + "</span></li>" +
        '<li class="cit-cfg-tpause">' + I.pausec + "<span>" +
        esc(trialN(trn("A {n}. nap után az oldal szünetel: nem terhelünk semmit, az adatai megmaradnak. Folytatni megrendeléssel lehet.", TRIAL_DAYS))) +
        "</span></li>" +
        "</ul>" +
        '<div class="cit-cfg-tpkg"></div>' +
        '<form class="cit-cfg-tform" novalidate>' +
        '<div class="cit-cfg-tcontact"><p class="cit-cfg-tcrow"><span class="cit-cfg-tcto"></span>' +
        '<button class="cit-cfg-tedit" type="button" aria-expanded="false">' + esc(tr("Módosítom")) + "</button></p>" +
        '<div class="cit-cfg-tfields" hidden>' +
        '<label class="cit-cfg-tf"><span class="cit-cfg-tl">' + esc(tr("Az Ön neve")) + "</span>" +
        '<input class="cit-cfg-tin" name="name" autocomplete="name" aria-describedby="cit-cfg-te-name">' +
        '<em class="cit-cfg-terr" id="cit-cfg-te-name" data-e="name"></em></label>' +
        '<label class="cit-cfg-tf"><span class="cit-cfg-tl">' + esc(tr("Telefonszám")) + "</span>" +
        '<input class="cit-cfg-tin" name="phone" type="tel" inputmode="tel" autocomplete="tel" ' +
        'placeholder="' + esc(window.CIT_PHONE_EXAMPLE || "06 30 123 4567") + '" aria-describedby="cit-cfg-te-phone">' +
        (PHONE_OPTIONAL ? "" : '<small class="cit-cfg-thint">' + esc(tr("A próba vége előtt itt is szólunk.")) + "</small>") +
        '<em class="cit-cfg-terr" id="cit-cfg-te-phone" data-e="phone"></em></label>' +
        '<label class="cit-cfg-tf"><span class="cit-cfg-tl">' + esc(tr("E-mail-cím")) + "</span>" +
        '<input class="cit-cfg-tin" name="email" type="email" inputmode="email" autocomplete="email" ' +
        'autocapitalize="off" spellcheck="false" aria-describedby="cit-cfg-te-email">' +
        '<small class="cit-cfg-thint">' + esc(tr("Ide küldjük a belépés linkjét.")) + "</small>" +
        '<em class="cit-cfg-terr" id="cit-cfg-te-email" data-e="email"></em></label>' +
        "</div></div>" +
        '<button class="cit-cfg-tsubmit" type="submit"><span class="cit-cfg-tspin" aria-hidden="true"></span>' +
        '<span class="cit-cfg-tlbl"></span><small class="cit-cfg-tsmall"></small></button>' +
        '<p class="cit-cfg-tsenderr" role="alert" hidden></p>' +
        "</form>" +
        '<p class="cit-cfg-talt"><span></span></p>' +
        '<button class="cit-cfg-tlink" type="button">' + esc(tr("Inkább most megrendelem, próba nélkül")) + "</button>" +
        '<p class="cit-cfg-tlegal"></p>' +
        "</div>" +
        '<div class="cit-cfg-tbody cit-cfg-tok" data-t="ok" hidden tabindex="-1">' +
        '<div class="cit-cfg-tokico">' + I.okc + "</div>" +
        '<h3 class="cit-cfg-th cit-cfg-tokh"></h3>' +
        '<p class="cit-cfg-toklive"></p>' +
        '<p class="cit-cfg-tokmail"></p>' +
        '<p class="cit-cfg-tokdates"></p>' +
        (PHONE_OPTIONAL ? "" : '<p class="cit-cfg-tnote cit-cfg-tokwarn">' +
        esc(tr("A lejárat előtt 3 nappal és 1 nappal e-mailben és SMS-ben is szólunk.")) + "</p>") +
        '<button class="cit-cfg-tghost" type="button">' + esc(tr("Rendben")) + "</button>" +
        "</div>" +
        "</div>",
    );
    // ⑦ the click-wrap: the stamped sentence, its two document names linked (as the old tick did).
    tSheet.querySelector(".cit-cfg-tlegal").innerHTML = trialTermsHtml(
      TRIAL.clickwrap ||
        "Az „Indítsa el” gombbal elfogadja a Citoviso Általános Szerződési Feltételeit, megismerte az Adatkezelési tájékoztatót, és kijelenti, hogy a honlapon megjelenítendő fényképek tekintetében felhasználási joggal rendelkezik, azok felhasználása harmadik személy jogát nem sérti, és az ebből eredő igények alól a Citoviso-t mentesíti.", // i18n-exempt: legal wording (TRIAL_CLICKWRAP_V1) — country LEGAL pack scope
    );
    tSheet.querySelector(".cit-cfg-tlbl").textContent = tr("Indítsa el");
    tSheet.querySelector(".cit-cfg-tsmall").textContent = trialN(trn("{n} nap ingyen · kártya nélkül", TRIAL_DAYS));
    document.body.appendChild(tScrim);
    document.body.appendChild(tSheet);
    plapRender();

    var form = tSheet.querySelector(".cit-cfg-tform");
    var fName = form.querySelector('[name="name"]');
    var fEmail = form.querySelector('[name="email"]');
    var fPhone = form.querySelector('[name="phone"]');
    var fieldsBox = form.querySelector(".cit-cfg-tfields");
    var editBtn = form.querySelector(".cit-cfg-tedit");
    var submit = form.querySelector(".cit-cfg-tsubmit");
    var sendErr = form.querySelector(".cit-cfg-tsenderr");
    // Elek N-1 (2026-10-14): the outreach mail went to this address, and the checkout already
    // prefills it (CFG.billing.prefill, from the prospect) — the trial form asked for it again.
    // ADR-0440: the one-click start's prefill (CFG.ask.contact: business name, the lead's
    // mobile, the outreach address); the old checkout prefill stays the e-mail's fallback.
    var ASKC = (ASK && ASK.contact) || {};
    var pfMail = ASKC.email || ((CFG.billing || {}).prefill || {}).email || "";
    if (pfMail && !fEmail.value) fEmail.value = pfMail;
    if (ASKC.name && !fName.value) fName.value = ASKC.name;
    if (ASKC.phone && !fPhone.value) fPhone.value = ASKC.phone;
    var FIELD = { name: fName, email: fEmail, phone: fPhone };
    /** The contact line shown instead of the fields: „Az értesítéseket ide küldjük: … · …”. */
    function syncContactLine() {
      var to = form.querySelector(".cit-cfg-tcto");
      to.textContent = "";
      to.appendChild(document.createTextNode(tr("Az értesítéseket ide küldjük:") + " "));
      var b = document.createElement("b");
      b.textContent = [fPhone.value.trim(), fEmail.value.trim()].filter(Boolean).join(" · ") || tr("még nincs megadva");
      to.appendChild(b);
    }
    function openFields() {
      fieldsBox.hidden = false;
      editBtn.hidden = true;
      editBtn.setAttribute("aria-expanded", "true");
    }
    editBtn.addEventListener("click", function () {
      openFields();
      track("launch_edit_contact", {});
      setTimeout(function () {
        fPhone.focus({ preventScroll: false });
      }, 20);
    });
    syncContactLine();
    // A missing or unusable prefill: the fields are open from the start (nothing to confirm).
    if (fName.value.trim().length < 2 || !TRIAL_EMAIL_RE.test(fEmail.value.trim()) || (!trialNorm(fPhone.value.trim()) && !(PHONE_OPTIONAL && !fPhone.value.trim()))) openFields();
    syncLaunchSheet = function () {
      syncContactLine();
      tSheet.querySelector(".cit-cfg-tpkg").innerHTML = launchPkgHtml();
    };
    var MSG = {
      name: tr("Kérjük, írja be a nevét."),
      emailEmpty: tr("Az e-mail-cím kell: ide küldjük a belépés linkjét."),
      email: tr("Ez nem tűnik e-mail-címnek. Pl.: nev@gmail.com"),
      phoneEmpty: tr("A telefonszám kell: a próba vége előtt SMS-ben is szólunk."),
      phone: window.CIT_PHONE_EXAMPLE
        ? tr("Ezt a számot nem tudjuk értelmezni. Így írja: {pelda}").replace("{pelda}", window.CIT_PHONE_EXAMPLE)
        : tr("Ezt a számot nem tudjuk értelmezni. Így írja: 06 30 123 4567"),
    };
    function setErr(key, msg) {
      var e = form.querySelector('[data-e="' + key + '"]');
      if (e) e.textContent = msg || "";
      var f = FIELD[key];
      if (f && f.type !== "checkbox") f.setAttribute("aria-invalid", msg ? "true" : "false");
    }
    // ⛔ README 9: a blur that hands the focus to the submit button stays QUIET. Measured
    // at 390 px: a message appearing there pushed the button down between press and
    // release, and the tap was lost. The submit checks every field anyway.
    function toSubmit(e) {
      return e.relatedTarget === submit;
    }
    fPhone.addEventListener("blur", function (e) {
      if (toSubmit(e) || tSending) return;
      var v = fPhone.value.trim();
      if (!v) return;
      var n = trialNorm(v);
      if (n) {
        fPhone.value = trialPretty(n);
        setErr("phone", "");
      } else setErr("phone", MSG.phone);
    });
    fEmail.addEventListener("blur", function (e) {
      if (toSubmit(e) || tSending) return;
      var v = fEmail.value.trim().toLowerCase();
      fEmail.value = v;
      if (v && !TRIAL_EMAIL_RE.test(v)) setErr("email", MSG.email);
      else if (v) setErr("email", "");
    });
    fName.addEventListener("blur", function (e) {
      if (toSubmit(e) || tSending) return;
      if (fName.value.trim().replace(/\s+/g, " ").length >= 2) setErr("name", "");
    });

    function lock(on) {
      tSending = on;
      submit.disabled = on;
      submit.classList.toggle("cit-cfg-tsending", on);
      submit.querySelector(".cit-cfg-tlbl").textContent = on
        ? tr("Indítjuk a próbát…")
        : tr("Indítsa el");
      [fName, fEmail, fPhone].forEach(function (f) {
        f.disabled = on;
      });
    }
    function failSend(status, code) {
      lock(false);
      track("trial_send_failed", { status: status, error: code });
      var field = {
        invalid_name: ["name", MSG.name],
        invalid_email: ["email", MSG.email],
        invalid_phone: ["phone", MSG.phone],
      }[code];
      if (field) {
        openFields();
        setErr(field[0], field[1]);
        FIELD[field[0]].focus();
        return;
      }
      var SENT = {
        trial_used: tr("Ehhez a szálláshoz már indult egy ingyenes próba — szállásonként egy jár. Folytatni megrendeléssel lehet."),
        already_owned: tr("Ehhez a szálláshoz már tartozik megrendelt oldal, ezért próbát nem indítunk."),
        in_progress: tr("A próbája éppen most indul. Várjon egy percet, és küldje el újra — akkor megmutatjuk, hová ment a belépés linkje."),
        disabled: tr("Az ingyenes próba most nem indítható. A megrendelés továbbra is elérhető."),
        market_not_approved: tr("A szállás országában az ingyenes próba még nem indítható."),
        not_found: tr("Ez a link már nem érvényes, ezért innen nem indítható próba."),
        // ADR-0364 (B2): this plan cannot become a live trial site (nothing was created; the
        // operator was alerted server-side) — say so, and that ordering still works.
        not_available: tr("Ehhez a tervhez most nem indítható ingyenes próba. Szóltunk a kollégáinknak, hamarosan jelentkezünk. A megrendelés továbbra is elérhető."),
      };
      sendErr.textContent =
        SENT[code] || tr("Most nem sikerült elindítani a próbát. Amit beírt, megmaradt — próbálja újra egy perc múlva.");
      sendErr.hidden = false;
    }
    function showOk(j, email) {
      tDone = true;
      var ok = tSheet.querySelector('[data-t="ok"]');
      var mail = ok.querySelector(".cit-cfg-tokmail");
      var dates = ok.querySelector(".cit-cfg-tokdates");
      var until = trialDate(j.trialUntil);
      mail.textContent = "";
      dates.textContent = "";
      var live = ok.querySelector(".cit-cfg-toklive");
      live.textContent = "";
      var was = ok.querySelector(".cit-pk-tokplan");
      if (was) was.parentNode.removeChild(was);
      if (PLANS) {
        live.parentNode.insertBefore(
          el('<p class="cit-pk-tokplan"><span class="cit-pk-osimg">' + thumbHtml(tStartedPlan || pickN()) + "</span><span>" +
            esc(tr("Ezzel a tervvel indult:")) + " <b>" + esc(planLbl(tStartedPlan || pickN())) + "</b></span></p>"),
          live.nextSibling,
        );
      }
      if (j.siteUrl) {
        live.appendChild(document.createTextNode(tr("Az oldala él:") + " "));
        var a = document.createElement("a");
        a.href = j.siteUrl;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = String(j.siteUrl).replace(/^https?:\/\//, "").replace(/\/$/, "");
        live.appendChild(a);
      }
      if (j.loginSentTo) {
        ok.querySelector(".cit-cfg-tokh").textContent = tr("A hozzáférést elküldtük");
        mail.appendChild(document.createTextNode(tr("A belépés linkjét erre a címre küldtük:") + " "));
        var b = document.createElement("b");
        b.textContent = j.loginSentTo;
        mail.appendChild(b);
        mail.appendChild(
          document.createTextNode(
            ". " + tr("Ha pár percen belül nem érkezik meg, nézze meg a Promóciók vagy a Spam mappát is."),
          ),
        );
      } else if (j.existing) {
        // The trial already ran from an earlier submit: nothing was sent now (§B.17).
        ok.querySelector(".cit-cfg-tokh").textContent = tr("A próbája már fut");
        mail.textContent = tr("A belépés linkjét a próba indításakor küldtük el, az akkor megadott e-mail-címre. Ha nem találja, nézze meg a Promóciók vagy a Spam mappát is.");
      } else {
        // Started, but the login letter did not go out (the server logs it for a manual resend).
        ok.querySelector(".cit-cfg-tokh").textContent = tr("A próba elindult");
        mail.appendChild(
          document.createTextNode(tr("A belépés linkjét most nem tudtuk automatikusan elküldeni. Munkatársunk elküldi erre a címre:") + " "),
        );
        var b2 = document.createElement("b");
        b2.textContent = email;
        mail.appendChild(b2);
      }
      if (until) {
        dates.appendChild(
          document.createTextNode((j.existing ? tr("A próba eddig tart:") : tr("A próba ma indul, és eddig tart:")) + " "),
        );
        var bu = document.createElement("b");
        bu.textContent = until;
        dates.appendChild(bu);
      }
      tSheet.querySelector('[data-t="form"]').hidden = true;
      ok.hidden = false;
      tSheet.scrollTop = 0;
      ok.focus({ preventScroll: true });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (tSending) return;
      var bad = [];
      var nv = fName.value.trim().replace(/\s+/g, " ");
      fName.value = nv;
      if (nv.length < 2) {
        setErr("name", MSG.name);
        bad.push("name");
      } else setErr("name", "");
      var mv = fEmail.value.trim().toLowerCase();
      fEmail.value = mv;
      if (!mv) {
        setErr("email", MSG.emailEmpty);
        bad.push("email");
      } else if (!TRIAL_EMAIL_RE.test(mv)) {
        setErr("email", MSG.email);
        bad.push("email");
      } else setErr("email", "");
      var pv = fPhone.value.trim();
      var pn = pv ? trialNorm(pv) : null;
      if (!pv && PHONE_OPTIONAL) {
        setErr("phone", "");
      } else if (!pv) {
        setErr("phone", MSG.phoneEmpty);
        bad.push("phone");
      } else if (!pn) {
        setErr("phone", MSG.phone);
        bad.push("phone");
      } else {
        fPhone.value = trialPretty(pn);
        setErr("phone", "");
      }
      if (bad.length) {
        openFields();
        track("trial_invalid", { fields: bad });
        FIELD[bad[0]].focus();
        return;
      }
      sendErr.hidden = true;
      lock(true);
      track("trial_submit", { via: tVia });
      var body = JSON.stringify({
        name: nv,
        email: mv,
        phone: pn,
        aszfAccepted: true,
        photoRightsAccepted: true,
        viewId: VIEW_ID,
        offerPercent: trialShownPct,
        // ADR-0440 ③/⑦: the picked set (only when the visitor touched the picker) + the click-wrap.
        modules: SEL.touched ? SEL.modules.slice() : undefined,
        clickwrap: true,
        // p-lap-vegleges: the PICKED plan (the server checks it is this link's own plan)
        plan: pickBody(),
      });
      tStartedPlan = pickN();
      track("launch_go", { pkg: SEL.touched ? selTier() : null, via: tVia });
      fetch(TRIAL.url, { method: "POST", headers: { "content-type": "application/json" }, body: body })
        .then(function (r) {
          return r
            .json()
            .catch(function () {
              return null;
            })
            .then(function (j) {
              return { status: r.status, j: j };
            });
        })
        .then(function (res) {
          if (res.j && res.j.ok === true && res.status === 200) {
            lock(false);
            showOk(res.j, mv);
            return;
          }
          failSend(res.status, (res.j && res.j.error) || (res.status >= 500 ? "server" : "unknown"));
        })
        .catch(function () {
          failSend(0, "network");
        });
    });

    tSheet.querySelector(".cit-cfg-tx").addEventListener("click", function () {
      closeTrial(false);
    });
    tScrim.addEventListener("click", function () {
      closeTrial(false);
    });
    tSheet.querySelector(".cit-cfg-tghost").addEventListener("click", function () {
      closeTrial(true);
    });
    tSheet.querySelector(".cit-cfg-tlink").addEventListener("click", function () {
      closeTrial(true);
      // ADR-0440 ④: the same launch, paid at once — the order panel with the picked set.
      openOrder("trial");
    });
  }

  function openTrial(via) {
    if (!TRIAL) return;
    if (!tSheet) buildTrialSheet();
    if (!tSheet.hidden) return;
    tLastFocus = document.activeElement;
    if (!tDone) {
      // A fresh look at the form: stale messages go, what was typed stays.
      tSheet.querySelectorAll(".cit-cfg-terr").forEach(function (e) {
        e.textContent = "";
      });
      tSheet.querySelector(".cit-cfg-tsenderr").hidden = true;
      tSheet.querySelector(".cit-cfg-talt span").textContent = trialAltText();
      syncLaunchSheet();
    }
    trialSheetOpen = true;
    launch.hidden = true;
    syncTrialPill();
    syncFbCard();
    tScrim.hidden = false;
    tSheet.hidden = false;
    tSheet.scrollTop = 0;
    tOpenedAt = Date.now();
    tVia = via;
    track("trial_open", { via: via });
    setTimeout(function () {
      var f = tDone ? tSheet.querySelector('[data-t="ok"]') : tSheet.querySelector(".cit-cfg-tsubmit");
      if (f) f.focus({ preventScroll: true });
    }, 30);
  }
  /** `silent` = no trial_close (after a success, or when the form hands over to the order panel). */
  function closeTrial(silent) {
    if (!tSheet || tSheet.hidden) return;
    /* cit-cfg-trialfx-live-start */
    // Elek2 #11/#12: after a started trial THIS address already serves the live state (the
    // preview subdomain → the live trial site; /p/<t> → the "már az Öné" framing). Leaving
    // the modal for the old page kept "Ez még nem élő oldal" and the „14 nap ingyen” pill
    // on screen until a manual reload — so closing the success modal (Rendben, ×, Esc, the
    // scrim) reloads the page instead of revealing the plan underneath. The modal stays up
    // until the new page arrives.
    if (tDone) {
      try {
        location.reload();
        return;
      } catch (e) {
        /* a page that cannot reload falls back to the plain close below */
      }
    }
    /* cit-cfg-trialfx-live-end */
    tSheet.hidden = true;
    tScrim.hidden = true;
    trialSheetOpen = false;
    if (!silent && !tDone) track("trial_close", { seconds: Math.round((Date.now() - tOpenedAt) / 1000) });
    launch.hidden = panel.classList.contains("cit-cfg-open");
    syncTrialPill();
    syncFbCard();
    if (armPillAvoidance) setTimeout(placeLaunch, 0);
    if (tLastFocus && tLastFocus.focus && tLastFocus.isConnected) tLastFocus.focus({ preventScroll: true });
  }
  if (trialPill) {
    trialPill.addEventListener("click", function () {
      if (TRIAL_LOGIN) {
        window.location.href = TRIAL_LOGIN;
        return;
      }
      openTrial("sticky");
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && tSheet && !tSheet.hidden) closeTrial(false);
    });
  }

  // ── a drag on the panel scrolls the PANEL, never the page behind it ──────────
  // Owner, 2026-09-26, on a phone: "nem a vásárlási szekció gördül, hanem a honlap
  // maga". Measured (scripts/cfg-sheet-scroll-check.mts, raw touch events): a drag on
  // the sheet's head or footer moved the page ~320 px, and a drag at the end of the
  // list chained to the page. A touchmove is swallowed unless some scroller between
  // the finger and the panel can still move that way; the scroller itself keeps
  // native scrolling (and CSS overscroll-behavior:contain stops the chain mid-fling).
  // ⛔ Not a page scroll-lock: the page next to / above the panel still scrolls under
  // the finger, and revealChange() still scrolls it to the toggled section (the
  // see-the-change preview is the whole sell).
  var touchY = null;
  var touchX = null;
  function canScrollFrom(node, dy) {
    for (var n = node; n && n.nodeType === 1; n = n.parentNode) {
      var oy = getComputedStyle(n).overflowY;
      if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) {
        // dy > 0: the finger moves down → the content wants to scroll up
        if (dy > 0 ? n.scrollTop > 0 : n.scrollTop + n.clientHeight < n.scrollHeight - 1) return true;
      }
      if (n === panel) break;
    }
    return false;
  }
  panel.addEventListener(
    "touchstart",
    function (e) {
      touchY = e.touches.length === 1 ? e.touches[0].clientY : null;
      touchX = touchY === null ? null : e.touches[0].clientX;
    },
    { passive: true },
  );
  panel.addEventListener(
    "touchmove",
    function (e) {
      if (touchY === null || e.touches.length !== 1) return; // pinch-zoom stays native
      var y = e.touches[0].clientY;
      var x = e.touches[0].clientX;
      var dy = y - touchY;
      var dx = x - touchX;
      touchY = y;
      touchX = x;
      if (!dy || Math.abs(dx) > Math.abs(dy)) return; // sideways swipes are not ours
      if (!canScrollFrom(e.target, dy) && e.cancelable) e.preventDefault();
    },
    { passive: false },
  );

  // ── submit ──────────────────────────────────────────────────────────────────
  var submitBtn = panel.querySelector(".cit-cfg-submit");
  // §A photo-rights declaration gates the submit (server re-checks the flag).
  var rightsBox = panel.querySelector(".cit-cfg-rights");
  panel.querySelector(".cit-cfg-rights-text").textContent =
    CFG.photoRightsText ||
    "Kijelentem, hogy a honlapomon megjelenítendő képekre felhasználási joggal rendelkezem; szavatosságot és kártalanítást vállalok."; // i18n-exempt: §A legal wording — country LEGAL pack scope
  // ADR-0395: the §A declaration is the pay step's FIRST consent row — one screen holds every
  // tick, and syncConsents() counts it with the others (the server re-checks the flag).
  var rightsRow = panel.querySelector(".cit-cfg-s2decl");
  if (rightsRow && actEl) {
    rightsRow.classList.add("cit-cfg-consent");
    rightsRow.setAttribute("data-c", "rights");
    actEl.insertBefore(rightsRow, actEl.firstChild);
    actEl.insertBefore(el('<em class="cit-cfg-err" data-e="photo_rights_declared"></em>'), rightsRow.nextSibling);
  }
  rightsBox.addEventListener("change", function () {
    if (rightsBox.checked) track("photo_rights_declared", {});
  });
  submitBtn.addEventListener("click", openBilling);
  // Address → pay: the order is NOT sent yet. We must know who is buying
  // before a pay-link exists, because the invoice is due the moment they pay.
  function openBilling() {
    cfgStep = 3;
    panel.classList.remove("cit-cfg-panel--addr");
    syncProgress();
    syncItemAddr();
    step2El.setAttribute("hidden", "");
    step3El.removeAttribute("hidden");
    panel.classList.remove("cit-cfg-panel--s2");
    // The module list is done with by now; give the billing form the whole panel
    // so its pay button cannot land below an unscrollable fold (the foot is
    // deliberately flex:0 0 auto and a full form does not fit there).
    panel.classList.add("cit-cfg-panel--billing");
    // ⭐ Contract ④: the header may never contradict the button beneath it.
    // "Most nem fizet semmit" was true while browsing and a LIE here — measured,
    // it sat 120px above "MOST FIZETENDŐ 74 925 Ft / év" on the step whose button
    // charges the card. From here the strap says what the button does.
    setStrap(true);
    placeSummary();
    syncConsents();
    syncScrollHint();
    // A folded step (ADR-0247) scrolls the PANEL: arrive at its top, not wherever
    // step 2 left it.
    panel.scrollTop = 0;
    track("billing_step_open", {});
    sectionSeen("billing", SEC_TAIL + 1);
    var firstEmpty = ["buyer_name", "buyer_zip", "buyer_city", "buyer_address", "buyer_email"]
      .map(bInput)
      .filter(function (i) {
        return i && !i.value;
      })[0];
    // ⛔ preventScroll: focusing the first empty field scrolled the form region,
    // and the buyer ARRIVED on the paying screen already scrolled past its own
    // heading ("Kinek állítsuk ki a számlát?" and the buyer-type buttons were
    // off the top). Caught on the screenshot; every DOM measurement was green.
    if (firstEmpty && firstEmpty.focus) {
      try {
        firstEmpty.focus({ preventScroll: true });
      } catch (e) {
        firstEmpty.focus();
      }
    }
  }

  payBtn.addEventListener("click", function () {
    var chosen = MODULES.filter(function (m) {
      return selected[m.id];
    }).map(function (m) {
      return m.id;
    });
    clearErrors();
    // ADR-0088 ⑨: refuse locally with a VISIBLE reason instead of bouncing off
    // the server gate — the buyer must see which row is missing. The button is
    // already disabled until every row is ticked (syncConsents), so this is the
    // belt to that braces: a programmatic click must not slip past the gate.
    var missing = visibleConsents().filter(function (r) {
      var i = r.querySelector('input[type="checkbox"]');
      return !i || !i.checked;
    });
    if (missing.length) {
      missing.forEach(function (r) { r.classList.add("cit-cfg-consent--bad"); });
      syncConsents();
      return;
    }
    payBtn.disabled = true;
    payBtn.setAttribute("data-busy", "1");
    payBtn.textContent = tr("Ellenőrzés…");
    track("order_intent_submitted", {
      modules: chosen.length,
      period: period,
      domain_type: domainType,
      buyer_type: buyerType,
    });
    // Barion Pixel (Full): előbb az e-mail-azonosító — az ELŐTÖLTÖTT (sosem
    // szerkesztett) cím esetét a change-figyelő nem látja, ez az ág igen; a
    // pxEmail dedupe-ja miatt a kétszer-út nem küld kétszer.
    pxEmail(val("buyer_email"));
    // Barion Pixel (Full): a pénztár INDULÁSA — az első lépés a sorban.
    px("initiateCheckout", pxCart(1));
    var url = CFG.requestUrl;
    if (!url) {
      showThanks(chosen);
      return;
    }
    function val(k) {
      var i = bInput(k);
      return i ? i.value.trim() : "";
    }
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        // p-lap-vegleges: the PICKED plan (absent on a single-plan page; the server checks it)
        plan: PLANS ? pickN() : undefined,
        modules: chosen,
        // ADR-0322 ⑤: the preset card that is on (null = none matches → "egyedi"
        // server-side, which re-derives it from the module list anyway).
        preset: (function () {
          var on = panel.querySelector(".cit-cfg-preset--on");
          return on ? on.getAttribute("data-preset") : null;
        })(),
        billing_period: period,
        // Display-only figure for the tamper check; with an offer the payable
        // (discounted) amount is what the buyer saw (ADR-0088). The domain fee
        // rides on top undiscounted, same as the server's charge (ADR-0093).
        // ⭐ Egy forrás: ugyanaz a `payableTotal()`, amit a Barion Pixel küld —
        // a képlet (kedvezmény + ciklus szerinti domain-díj, ADR-0093/0109) ott
        // olvasható. Két példányban két igazság lenne ugyanarra a vásárlásra.
        price: payableTotal(),
        domain_type: domainType,
        domain_name: domainName,
        // Elek B5 (ADR-0360 ⑤): the platform address chosen NEXT TO a custom domain — its
        // own field, since domain_name is the custom domain then.
        platform_label:
          (domainType === "citoviso_registered" || domainType === "own") && subHost && DOM ? subHost.replace(DOM.subBase, "") : null,
        photo_rights_declared: rightsBox.checked === true,
        // 0029 billing identity — the server re-validates all of it.
        buyer_type: buyerType,
        buyer_name: val("buyer_name"),
        buyer_country: val("buyer_country"),
        buyer_tax_number: val("buyer_tax_number"),
        buyer_eu_vat_number: val("buyer_eu_vat_number"),
        buyer_national_tax_id: val("buyer_national_tax_id"),
        buyer_zip: val("buyer_zip"),
        buyer_city: val("buyer_city"),
        buyer_address: val("buyer_address"),
        buyer_email: val("buyer_email"),
        billing_emails: val("billing_emails"),
        withdrawal_waiver: !!(waiverBox && waiverBox.checked),
        terms_accepted: !!(termsBox && termsBox.checked),
        recurring_consent: !!(recurringBox && recurringBox.checked),
      }),
    })
      .then(function (r) {
        return r.json().catch(function () {
          return {};
        });
      })
      .then(function (data) {
        // Automatic hand-off to checkout: the server issues the pay-link with the
        // order, so the buyer goes straight to payment (pay → webhook → go-live).
        if (data && data.payUrl) {
          track("checkout_redirect", { period: period });
          redirectingToPay = true;
          sectionSeen("payment", SEC_TAIL + 2);
          // Barion Pixel (Full): a fizetési mód kiválasztva, átadás a kapunak.
          // ⚠️ A `paymentMethod` GÉPI érték, nem felirat. Innen már a Barion
          // oldala jön: ez az UTOLSÓ esemény, amit a mi lapunk küldeni tud.
          var pay = pxCart(2);
          pay.paymentMethod = "card";
          px("addPaymentInfo", pay);
          window.location.href = data.payUrl;
          return;
        }
        // Per-field validation failure: show WHICH field is wrong and let them
        // fix it in place — never a dead end, never a silent "thanks".
        if (data && data.error === "recurring_consent_required") {
          // Restore the gate, not just the label: re-enabling unconditionally
          // would leave a live pay button on a form whose consents may have been
          // cleared by a buyer-type switch in the meantime.
          payBtn.removeAttribute("data-busy");
          syncStrapAmount();
          syncConsents();
          showErrors({ recurring_consent: tr("A folytatáshoz hozzá kell járulnia az ismétlődő kártyás fizetéshez.") });
          return;
        }
        if (data && data.error === "billing_details_invalid") {
          // Restore the gate, not just the label: re-enabling unconditionally
          // would leave a live pay button on a form whose consents may have been
          // cleared by a buyer-type switch in the meantime.
          payBtn.removeAttribute("data-busy");
          syncStrapAmount();
          syncConsents();
          showErrors(data.fields);
          track("billing_invalid", { fields: Object.keys(data.fields || {}).join(",") });
          return;
        }
        // ALREADY A CUSTOMER (2026-09-20). Reachable from a STALE TAB: once the
        // lead owns a site the page stops rendering this panel at all, but a form
        // opened BEFORE the purchase can still be submitted. It must not fall
        // through to showThanks() — that says "Megkaptuk a rendelését", which
        // would tell a customer a second order exists when the server took none.
        if (data && data.error === "already_owned") {
          payBtn.removeAttribute("data-busy");
          showOwned(data);
          return;
        }
        // ADR-0192 — a szerver-kapu elutasította a halmazt (kötelező pár nélkül
        // érkezett). ⛔ Ide ma csak ELAVULT FÜLBŐL lehet eljutni — a kosár bepipálja
        // a párját, és a futás kiszolgáláskor injektálódik, tehát a régi mock-link
        // is a mai kosarat kapja —, de ág nélkül a kérés némán a showThanks()-re
        // esne, ami „Megkaptuk a rendelését"-et mond egy rendelésre, amit a szerver
        // NEM vett fel. Ehelyett: bepipáljuk a hiányzót (a sora maga megmondja,
        // miért jár), visszavisszük a tervhez, és kimondjuk, hogy fizetés nem indult.
        if (data && data.error === "module_dependency_unmet") {
          payBtn.removeAttribute("data-busy");
          var added = [];
          (data.missing || []).forEach(function (id) {
            if (selected[id]) return;
            var d = defOf(id);
            if (!d) return; // ismeretlen id-t nem pipálunk be és nem is írunk ki
            selected[id] = true;
            selfPicked[id] = false;
            added.push(id);
            applyModule(d, true);
            setRow(d, true);
            if (d.supersedes) refreshSuperseded(d.supersedes);
            px("addToCart", pxItem(d));
          });
          markCustom();
          updateSummary();
          syncStrapAmount();
          syncConsents();
          // A döntés a terv-lépésen születik, és az ÚJ összeg is ott látszik.
          goStep(1); // ADR-0395: the package step is where modules are added
          showDepNotice(
            added
              .map(function (id) {
                return labelOf(id);
              })
              .filter(Boolean),
          );
          nudgeDeps(added);
          track("module_dependency_unmet", { missing: (data.missing || []).join(",") });
          return;
        }
        // ADR-0366 (Elek 10-11 B1) — a szerver NEM rögzítette a rendelést, mert a
        // fizetendő összeg vagy a cím nem az lett volna, amit a vevő lát. Régen ilyenkor
        // csendben az ingyenes címre állt, és kevesebbet/mást terhelt, mint a gomb
        // felirata. Most: a panel átáll arra, amit a szerver ad (ingyenes cím, ill. a
        // friss ajánlat), visszavisszük a tervhez, és kimondjuk, hogy fizetés nem indult —
        // a vevő a gombon már az ÚJ összeget látja, és újra dönt.
        if (data && (data.error === "domain_refused" || data.error === "price_changed")) {
          payBtn.removeAttribute("data-busy");
          var why;
          if (data.error === "domain_refused") {
            setDomainType("citoviso_sub");
            why =
              String(data.reason || "").indexOf("own_") === 0
                ? tr("A meglévő domaint most nem tudtuk átkötésre felvenni, ezért az ingyenes címet állítottuk be. A Webcím fülön később átköthető.")
                : data.reason === "no_name"
                ? tr("A saját domainnévhez nem választott ki nevet, ezért az ingyenes címet állítottuk be.")
                : data.reason === "tld_not_offered"
                  ? tr("Ezt a domain-végződést nem tudjuk regisztrálni, ezért az ingyenes címet állítottuk be.")
                  : tr("A választott csomaghoz nem jár saját domainnév, ezért az ingyenes címet állítottuk be.");
          } else {
            if (data.offer && typeof data.offer.percent === "number") {
              OFFER = {
                kind: data.offer.kind,
                percent: data.offer.percent,
                expiresAt: data.offer.expiresAt || null,
                label: (OFFER && OFFER.kind === data.offer.kind && OFFER.label) || (OFFER && OFFER.label) || "",
              };
            } else {
              OFFER = null;
            }
            why = tr("Az ár időközben megváltozott.");
          }
          updateSummary();
          syncStrapAmount();
          syncConsents();
          goStep(data.error === "domain_refused" ? 2 : 1); // ADR-0395: back where it is decided
          showRefusedNotice(
            why +
              " " +
              (payableTotal() === data.price
                ? tr("Az új fizetendő összeg: {p}.").replace("{p}", fmt(data.price))
                : ""),
          );
          track(data.error, { reason: data.reason || "" });
          return;
        }
        // ⛔ "Megkaptuk a rendelését" ONLY on the server's own confirmation: the
        // order row exists and the house has been alerted (payLinkAlert.ts).
        // Measured 2026-09-25: a click that landed while the console restarted got
        // a proxy 502 (not JSON → {}), fell through to showThanks(), and told the
        // buyer a colleague would call — while NO order was recorded and NO alert
        // went out, so nobody ever would. Anything unconfirmed is a failed send.
        if (data && data.ok === true && data.pending === true) {
          showThanks(chosen);
          return;
        }
        showSendFailed(data && data.error ? String(data.error) : "no_confirmation");
      })
      .catch(function () {
        showSendFailed("network");
      });
  });

  // The failed-send branch (2026-09-25). The server did NOT confirm the order, so
  // the screen may not claim one exists. What is true: nothing was charged,
  // nothing was recorded, and the form is still filled in — one more click
  // retries it. The buyer stays on the same step; no data is lost.
  function showSendFailed(reason) {
    payBtn.removeAttribute("data-busy");
    syncStrapAmount();
    syncConsents();
    var foot = panel.querySelector(".cit-cfg-foot");
    if (!foot) return;
    var n = foot.querySelector(".cit-cfg-sendfail");
    if (!n) {
      n = el('<p class="cit-cfg-depwarn cit-cfg-sendfail" role="alert"></p>');
      foot.insertBefore(n, foot.firstChild);
    }
    n.textContent =
      tr("Nem sikerült elküldeni a rendelését.") +
      " " +
      tr("Semmit nem rögzítettünk, és nem terheltük meg a kártyáját. Az adatai megmaradtak: nyomja meg újra a fizetés gombját.");
    track("order_send_failed", { reason: reason });
  }

  // The no-pay-link branch. ⛔ It used to promise "we'll e-mail you the pay-link" —
  // measured 2026-09-13, NO code sends such a mail, so the buyer was told a comforting
  // falsehood and left in a dead end with money in hand. What IS true: the order is
  // recorded, and the server has just alerted a human (console/payLinkAlert.ts). The
  // screen may claim exactly that much and not a word more (§B.17).
  /**
   * ADR-0192 — a visszautasítás MEGMONDJA, mi történt és mi NEM történt. A két
   * dolog, aminek igaznak kell lennie ezen a képernyőn: hogy semmit nem
   * terheltünk (a vevő első félelme egy megszakadt pénztárnál), és hogy mit tegyen
   * most. A MIÉRT nem ide kerül — az a modul sorában áll, a katalógus mondatával.
   */
  function showDepNotice(names) {
    var foot = panel.querySelector(".cit-cfg-foot");
    if (!foot) return;
    var n = foot.querySelector(".cit-cfg-depwarn");
    if (!n) {
      n = el('<p class="cit-cfg-depwarn" role="status"></p>');
      foot.insertBefore(n, foot.firstChild);
    }
    n.textContent =
      (names.length
        ? tr("A választásához kötelezően jár még: {m} — bepipáltuk.").replace(
            "{m}",
            names.join(", "),
          )
        : tr("A választása hiányos volt, ezért nem tudtuk rögzíteni.")) +
      " " +
      tr("Fizetést most nem indítottunk, és nem terheltük meg a kártyáját. Nézze meg az új összeget, és küldje be újra.");
  }

  /** ADR-0366 — ugyanaz a minta, mint a showDepNotice: mi történt, és hogy semmit nem terheltünk. */
  function showRefusedNotice(what) {
    var foot = panel.querySelector(".cit-cfg-foot");
    if (!foot) return;
    var n = foot.querySelector(".cit-cfg-depwarn");
    if (!n) {
      n = el('<p class="cit-cfg-depwarn" role="status"></p>');
      foot.insertBefore(n, foot.firstChild);
    }
    n.textContent =
      what.trim() +
      " " +
      tr("Fizetést most nem indítottunk, és nem terheltük meg a kártyáját. Nézze meg az új összeget, és küldje be újra.");
  }

  function showThanks(chosen) {
    var foot = panel.querySelector(".cit-cfg-foot");
    foot.innerHTML =
      '<p class="cit-cfg-sum"><b>' + tr("Megkaptuk a rendelését.") + "</b> " +
      trn("A választását ({n} szekció) rögzítettük, de a fizetést most nem tudtuk elindítani. Kollégánk átnézi és felveszi Önnel a kapcsolatot — ekkor kap egy fizetési linket, és a fizetés után élesítjük az oldalt.", String(chosen.length))
        .replace("{n}", String(chosen.length)) +
      "</p>" +
      '<p class="cit-cfg-note">' +
      tr("Most nem terheltük meg a kártyáját, és semmire nem kötelezi. A megmutatott mintákat az Ön valódi adataival töltjük fel — a kész oldalra minta-tartalom soha nem kerül.") +
      "</p>";
  }

  // The already-a-customer branch. Two things must be true on this screen: that
  // NOTHING was charged (the buyer's first fear on seeing a checkout they
  // thought they had completed), and where they can actually get in.
  function showOwned(data) {
    var foot = panel.querySelector(".cit-cfg-foot");
    var where =
      data && data.loginUrl
        ? '<p class="cit-cfg-note"><a href="' +
          String(data.loginUrl).replace(/"/g, "&quot;") +
          '">' +
          tr("Belépés a kezelőfelületre") +
          "</a></p>"
        : "";
    foot.innerHTML =
      '<p class="cit-cfg-sum"><b>' +
      tr("Ezt már megrendelte.") +
      "</b> " +
      tr("A honlapja már az Öné, ezért most nem indítottunk fizetést és nem terheltük meg a kártyáját. A szövegeit és a képeit a kezelőfelületen szerkesztheti.") +
      "</p>" +
      where;
  }

  // ── ADR-0088 escalation offer — a one-line STRIP on top (frozen plan: design-refs/console/
  // escalation-topbar, owner 2026-10-12 „A”; it replaced the offer-ui centred card + veil and
  // the mobile bottom card that hid the order pills). Live countdown; the CTA opens the panel;
  // the × only hides the strip — the offer itself stays alive (the server row governs) and keeps
  // showing in the price card, with its full explanation.
  var escMounted = false;
  function mountEscalationCard() {
    if (escMounted) return;
    if (!OFFER || OFFER.kind !== "escalation") return;
    // proba-C (contract proba-c/2 (c) A): who came from the trial mail came to TRY — no
    // pop-up decision card over that; the form's one line names the same offer.
    if (FROM_TRIAL_MAIL) return;
    // …nor on the trialist's own checkout: there the pinned offer IS the trial discount
    // (proba-C 1-vasarlas A — its deadline rides in the price line, no card, no ribbon).
    if (CONT) return;
    // ADR-0112: an opted-out visitor sees the price the server will charge, but
    // we do not push — no decision card over the page they came back to by choice.
    if (PRICING.offerQuiet) return;
    var dl = offerDeadline();
    if (!dl || dl.getTime() <= Date.now()) return;
    escMounted = true;
    // retegek-b (owner 2026-12-01 „Réteg: B”, plan: design-refs/prospect-page/first-screen-layers/):
    // on the plan page with the floating bar NOTHING floats over the first screen — the offer
    // rides in the bar's „Megrendelem” button (the bar arrives after the hero), not a top strip.
    if (pbar) return mountBarOffer(dl);
    var card = el(
      '<div class="cit-cfg-esccard" role="region" aria-label="' + tr("Döntés-segítő ajánlat") + '">' +
        '<b class="cit-cfg-escpct">−' + OFFER.percent + "%</b>" +
        '<div class="cit-cfg-esctxt"><b>' + tr("Szeretnénk segíteni a döntésben") + "</b>" +
        '<span class="cit-cfg-escsh">' + tr("az első díjból") + "</span>" +
        '<span><span class="cit-cfg-esclong">' + tr("az első havi vagy éves díjból · a megújulás listaáron") + " · </span>" +
        tr("még") + ' <span class="cit-cfg-esccd"></span></span></div>' +
        '<button class="cit-cfg-escgo" type="button"><span class="cit-cfg-escl">' + tr("Megrendelem a kedvezménnyel") +
        '</span><span class="cit-cfg-escs">' + tr("Megrendelem") + "</span></button>" +
        '<button class="cit-cfg-esclater" type="button" aria-label="' + tr("Bezárás — most még gondolkodom") + '">' + I.x + "</button>" +
      "</div>",
    );
    var cdEl = card.querySelector(".cit-cfg-esccd");
    var cdTimer = null;
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    function cdTick() {
      var s = Math.floor((dl.getTime() - Date.now()) / 1000);
      if (s <= 0) {
        // Expired mid-session: the deal is over — drop it EVERYWHERE at once,
        // or the price card would promise what the server no longer charges.
        if (cdTimer) clearInterval(cdTimer);
        hide();
        OFFER = null;
        updateSummary();
        return;
      }
      cdEl.textContent = pad(Math.floor(s / 3600)) + ":" + pad(Math.floor((s % 3600) / 60)) + ":" + pad(s % 60);
    }
    // Elek 10-12 N5: the edit strip (ADR-0335) also slides in at the top — on a phone it lay
    // half under this bar and the two dark/white layers ran into one. While the bar is up it
    // publishes its lower edge, and the strip stacks below it (CSS --citui-esc-h).
    function publishEscH(on) {
      var root = document.documentElement;
      if (!on) return root.style.removeProperty("--citui-esc-h");
      var r = card.getBoundingClientRect();
      root.style.setProperty("--citui-esc-h", Math.round(r.height + (parseFloat(getComputedStyle(card).top) || 0) + 8) + "px");
    }
    function hide() {
      card.classList.remove("cit-cfg-on");
      publishEscH(false);
    }
    card.querySelector(".cit-cfg-esclater").addEventListener("click", function () {
      track("escalation_dismiss", {});
      hide();
      mountFeedbackCard("escalation_dismiss");
    });
    card.querySelector(".cit-cfg-escgo").addEventListener("click", function () {
      track("escalation_cta", {});
      hide();
      open("esc");
    });
    document.body.appendChild(card);
    cdTick();
    cdTimer = setInterval(cdTick, 1000);
    // After a short beat — the wow (the page itself) lands first.
    setTimeout(function () {
      card.classList.add("cit-cfg-on");
      publishEscH(true);
      track("escalation_shown", {});
    }, 1400);
    window.addEventListener("resize", function () {
      if (card.classList.contains("cit-cfg-on")) publishEscH(true);
    });
  }

  // ── retegek-b: the escalation offer IN the floating bar ─────────────────────────────────
  // The bar's „Megrendelem” carries „−X% · még HH:MM:SS” in its small line while the offer
  // lives. Its tap is the offer's CTA (escalation_cta, panel via "esc"); the bar coming on
  // screen with the offer is escalation_shown; closing the panel the offer opened, without
  // ordering, is the dismissal (escalation_dismiss) — that is what the old strip's × meant,
  // and it still brings the one-tap survey.
  var escBarOn = false;
  var escShownSent = false;
  var escPanelOpen = false;
  var escDismissSent = false;
  function mountBarOffer(dl) {
    var btn = pbar.querySelector('[data-pbar="order"]');
    if (!btn) return;
    var small = btn.querySelector("small");
    var restore = small ? small.textContent : null;
    if (!small) {
      small = document.createElement("small");
      btn.appendChild(small);
    }
    small.classList.add("cit-pbar__off");
    small.textContent = "";
    var pct = document.createElement("b");
    pct.textContent = "−" + OFFER.percent + "%";
    var cd = document.createElement("span");
    cd.className = "cit-pbar__cd";
    var mg = document.createElement("span");
    mg.className = "cit-pbar__mg"; // „· még” — dropped on a narrow bar (CSS), the clock stays
    mg.textContent = " · " + tr("még");
    small.appendChild(pct);
    small.appendChild(mg);
    small.appendChild(document.createTextNode(" "));
    small.appendChild(cd);
    escBarOn = true;
    var timer = null;
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    function tick() {
      var s = Math.floor((dl.getTime() - Date.now()) / 1000);
      if (s <= 0) {
        // Expired mid-session: the deal is over everywhere at once (the price card too).
        if (timer) clearInterval(timer);
        escBarOn = false;
        small.classList.remove("cit-pbar__off");
        if (restore === null) small.parentNode.removeChild(small);
        else small.textContent = restore;
        OFFER = null;
        updateSummary();
        return;
      }
      cd.textContent = pad(Math.floor(s / 3600)) + ":" + pad(Math.floor((s % 3600) / 60)) + ":" + pad(s % 60);
    }
    tick();
    timer = setInterval(tick, 1000);
    plapSync();
  }
  /** The bar came on screen: the offer was SHOWN (once per page). */
  function escBarShown() {
    if (!escBarOn || escShownSent) return;
    escShownSent = true;
    track("escalation_shown", {});
  }
  /** The panel the offer opened went away without an order: the offer was dismissed (once). */
  function escPanelGone() {
    if (!escPanelOpen) return;
    escPanelOpen = false;
    if (escDismissSent || !escBarOn) return;
    escDismissSent = true;
    track("escalation_dismiss", {});
    mountFeedbackCard("escalation_dismiss");
  }

  /**
   * ADR-0322 ④/B — the one-tap micro-survey (riport README 19), shown AFTER the
   * escalation offer is dismissed. Owner, 2026-10-12 (Elek K-új-1): a SMALL one-line bar at
   * the bottom, never over the order pills — the question and a ×; the options open on a
   * tap (contract: assets/design-refs/prospect-page/survey-bar/). No veil: the page stays
   * usable under it. "Elküldöm" is disabled until an option is chosen; the text field
   * opens only for "Más…". The answer goes to /p/:token/feedback with the viewId; the
   * server keeps one answer per view per source.
   */
  var fbMounted = false;
  var fbCard = null;
  // Elek 10-12 A-új-1: the offer bar can be up (server-side offer) and dismissed BEFORE
  // /view has answered with the viewId the answer needs — the survey then waits for it.
  var fbWanted = null;
  /**
   * Elek2 Ú3: the survey card steps aside while the trial form or its success modal is
   * open — and stays aside after a started trial. Two dialogs at once, one of them asking
   * why the person did NOT do what they are doing right now, was the photographed state.
   */
  function syncFbCard() {
    /* cit-cfg-trialfx-held-start */
    // Elek 10-12 (re-run): …and while the order panel is open — on a phone the bar sat over
    // the third package card's name and price.
    if (fbCard) fbCard.classList.toggle("cit-cfg-fb--held", trialSheetOpen || tDone || panel.classList.contains("cit-cfg-open"));
    /* cit-cfg-trialfx-held-end */
  }
  function mountFeedbackCard(source) {
    if (fbMounted || !TRACK || !TRACK.feedbackUrl) return;
    if (!VIEW_ID) {
      fbWanted = source;
      return;
    }
    fbMounted = true;
    fbWanted = null;
    var opts = [
      ["expensive", tr("Drágának találom")],
      ["not_now", tr("Most nem időszerű")],
      ["distrust", tr("Nem bízom benne, vagy nem értem")],
      ["have_site", tr("Van már honlapom, nem kell")],
      ["other", tr("Más…")],
    ];
    var card = el(
      '<div class="cit-cfg-fb" role="region" aria-label="' + esc(tr("Mi tartotta vissza?")) + '">' +
        '<div class="cit-cfg-fb__bar">' +
        '<button type="button" class="cit-cfg-fb__open" aria-expanded="false">' +
        '<span class="cit-cfg-fb__q"><b>' + esc(tr("Mi tartotta vissza?")) + "</b> " +
        '<span class="cit-cfg-fb__more">' + esc(tr("Egy koppintás, segít jobbat kínálnunk.")) + "</span></span>" +
        '<span class="cit-cfg-fb__chev">' + I.chev + "</span>" +
        "</button>" +
        '<button type="button" class="cit-cfg-fb__x" aria-label="' + esc(tr("Bezárás")) + '">' + I.x + "</button>" +
        "</div>" +
        '<div class="cit-cfg-fb__body">' +
        '<div class="cit-cfg-fb__opts">' +
        opts
          .map(function (o) {
            return '<button type="button" aria-pressed="false" data-r="' + o[0] + '">' + esc(o[1]) + "</button>";
          })
          .join("") +
        "</div>" +
        '<textarea class="cit-cfg-fb__txt" maxlength="300" placeholder="' +
        esc(tr("Írja le röviden (nem kötelező)")) + '" aria-label="' + esc(tr("Más…")) + '"></textarea>' +
        '<div class="cit-cfg-fb__foot">' +
        '<button type="button" class="cit-cfg-fb__send" disabled>' + esc(tr("Elküldöm")) + "</button>" +
        '<button type="button" class="cit-cfg-fb__skip">' + esc(tr("Inkább nem")) + "</button>" +
        "</div>" +
        "</div>" +
        '<p class="cit-cfg-fb__done" hidden></p>' +
      "</div>",
    );
    var pick = null;
    var txt = card.querySelector(".cit-cfg-fb__txt");
    var send = card.querySelector(".cit-cfg-fb__send");
    var openBtn = card.querySelector(".cit-cfg-fb__open");
    openBtn.addEventListener("click", function () {
      var on = !card.classList.contains("cit-cfg-fb--open");
      card.classList.toggle("cit-cfg-fb--open", on);
      openBtn.setAttribute("aria-expanded", on ? "true" : "false");
    });
    card.querySelector(".cit-cfg-fb__x").addEventListener("click", function () {
      card.classList.remove("cit-cfg-on");
    });
    card.querySelector(".cit-cfg-fb__opts").addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("button") : null;
      if (!b) return;
      pick = b.getAttribute("data-r");
      card.querySelectorAll(".cit-cfg-fb__opts button").forEach(function (x) {
        x.setAttribute("aria-pressed", x === b ? "true" : "false");
      });
      card.classList.toggle("cit-cfg-fb--other", pick === "other");
      send.disabled = false;
    });
    function finish(msg) {
      card.classList.add("cit-cfg-fb--done");
      var d = card.querySelector(".cit-cfg-fb__done");
      d.textContent = msg;
      d.removeAttribute("hidden");
      setTimeout(function () {
        card.classList.remove("cit-cfg-on");
      }, 4000);
    }
    send.addEventListener("click", function () {
      if (!pick) return;
      try {
        fetch(TRACK.feedbackUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            source: source,
            reason: pick,
            text: pick === "other" ? txt.value : null,
            view: VIEW_ID,
          }),
          keepalive: true,
        }).catch(function () {});
      } catch (e) {
        /* the answer is a courtesy — it must never break the page */
      }
      finish(tr("Köszönjük — a válasz csak ehhez a megkereséshez kapcsolódik, nevet nem kérünk."));
    });
    card.querySelector(".cit-cfg-fb__skip").addEventListener("click", function () {
      finish(tr("Rendben, nem kérdezzük többet."));
    });
    document.body.appendChild(card);
    fbCard = card;
    syncFbCard();
    if (placeFbHook) placeFbHook();
    setTimeout(function () {
      card.classList.add("cit-cfg-on");
    }, 450);
  }

  /**
   * Collision avoidance for the invite pill, armed at mount.
   *
   * Declared OUTSIDE the block below on purpose: the guard's red self-test removes that
   * block from the served JS, and a page must still run afterwards — it then simply has
   * no avoidance, which is exactly the state being proven broken.
   */
  var armPillAvoidance = null;
  /** The survey bar's placement (defined inside the avoidance block, which may be cut). */
  var placeFbHook = null;

  /* cit-cfg-avoid-start — THE PILL MUST NOT SIT ON A PRIMARY ACTION.
   *
   * Elek FK-004b H-3, measured 2026-09-13 on the page a real lead was sent: the invite
   * pill (fixed, bottom-centre, 24 px up) landed exactly on the hero's primary CTA. The
   * "SZABAD IDŐPONTOT KÉREK" label was cut in half and the two identical green shapes
   * read as one control. Nothing could have caught it earlier — the DOM is complete, the
   * pill floats correctly, and it is hittable; only the geometry is wrong, and it is
   * wrong differently on every template, every viewport and every scroll position. No
   * single static offset is right everywhere, so the offset is MEASURED, not chosen.
   *
   * WHERE IT SITS (owner, 2026-09-26 — "a Foglalás-sáv fölé tedd"): the pill's lower
   * edge rests just ABOVE the highest layer fixed to the bottom of the screen — a
   * template's booking bar, the consent bar — and nowhere else. It used to sweep upward
   * past EVERY primary control in its column, in-flow ones included, so on dark-luxury at
   * 390 px it climbed over the hero's buttons and parked on the intro text, jumping
   * again at every scroll step (plan round, 2026-09-26).
   *
   * An in-flow control under that spot is still never buried (FK-004b H-3 stands): the
   * pill first changes SIDE (phone: right → left; desktop: centre → right → left), and
   * only when every side is taken does it fall back to the old upward sweep. A bare text
   * link does NOT count as a primary action — a footer full of them would walk the pill
   * to the ceiling; only a control carrying its own fill or frame, and big enough to be a
   * button, is worth stepping around.
   *
   * Guard: scripts/lead-page-surface-check.mts ② — occlusion measured independently with
   * elementFromPoint, and red-tested by stripping this very block out of the served JS.
   */
  var AVOID_GAP = 10; // breathing space between the pill and a control
  var launchBase = null; // the CSS offset for this breakpoint, in px

  /** Controls that share the pill's column and would be buried by it. */
  function blockingRects(pillRect) {
    var out = [];
    var all = document.querySelectorAll("a, button, [role=button]");
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      // ⛔ `.cit-cfg` alone does NOT match our own chrome: the pill's class is
      // `cit-cfg-launch`, so the pill counted ITSELF as an obstacle and fled from its
      // own shadow — measured on transit/390px, it climbed to 41 % of the screen
      // height and hovered over the intro text. Match the whole namespace.
      if (node.closest('[class*="cit-cfg"]')) continue; // our own chrome
      var r = node.getBoundingClientRect();
      if (r.width < 100 || r.height < 32) continue; // too small to be a primary action
      if (r.bottom <= 0 || r.top >= window.innerHeight) continue; // off screen
      if (r.right <= pillRect.left || r.left >= pillRect.right) continue; // another column
      var cs = getComputedStyle(node);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") continue;
      var filled =
        !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage !== "none";
      var bordered =
        parseFloat(cs.borderTopWidth) >= 1 ||
        parseFloat(cs.borderBottomWidth) >= 1 ||
        parseFloat(cs.borderLeftWidth) >= 1;
      if (!filled && !bordered) continue; // a plain text link is not a primary action
      out.push(r);
    }
    return out;
  }

  /** The consent bar's published height right now (0 when it is not on the page). */
  function consentH() {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--citui-consent-h")) || 0;
  }

  /** Top edge of the highest visible layer fixed to the bottom of the screen (or vh). */
  function fixedBottomTop() {
    var vh = window.innerHeight;
    var top = vh;
    var nodes = document.querySelectorAll("body > *, body > * > *, body > * > * > *");
    for (var k = 0; k < nodes.length; k++) {
      var fb = nodes[k];
      if (fb === launch || (fb.closest && fb.closest('[class*="cit-cfg"]'))) continue;
      if (fb.closest && fb.closest(".cit-pbar")) continue; // p-lap-vegleges: the bar never counts itself
      var fcs = getComputedStyle(fb);
      if (fcs.position !== "fixed" || fcs.display === "none" || fcs.visibility === "hidden") continue;
      if (parseFloat(fcs.opacity) === 0) continue;
      var fr = fb.getBoundingClientRect();
      if (fr.height < 8 || fr.height > vh * 0.4 || fr.width < 40) continue;
      // Anchored to the bottom: its lower edge reaches the last 40 px of the screen — or of
      // the consent bar's top, because a template's booking bar STACKS on the consent bar
      // (bottom: var(--citui-consent-h)). Measured 2026-09-26 (lead-mobile-check fixture,
      // consent 125 px): with the screen edge alone the bar was not seen and the pill sat
      // ON it instead of above it.
      if (fr.bottom > vh + 2 || fr.bottom < vh - consentH() - 40) continue;
      if (fr.top < top) top = fr.top;
    }
    return top;
  }

  // Horizontal slots, in order of preference. '' = the CSS default for the breakpoint
  // (phone: right corner; desktop: centre).
  // ADR-0342 ④: with the trial pill beside it the PAIR is the unit. On a phone the pair
  // spans the width, so there is no other side — only the upward sweep is left.
  var PAIR_GAP_PHONE = 8;
  var PAIR_GAP_DESK = 10;
  var PAIR_EDGE_PHONE = 12;
  function isPhone() {
    return window.matchMedia("(max-width:560px)").matches;
  }
  /* cit-cfg-trialfx-pillspot-start
   * Owner's ruling „A” (2026-09-29, given after the pilot 2026-10-13): on a phone held
   * sideways (844×390) the pill pair sat bottom-centre — on the hero's title or intro even
   * at rest, because the narrow-screen rules (≤560 px) do not apply there and the desktop
   * centre slot does. A low landscape screen takes the right corner instead (the CSS gives
   * it the phone-sized pills under the same query) — the right one only: on the left the
   * pair landed on editorial's nav row („A ház”); a taken corner means the upward step. */
  var LANDSCAPE_PHONE = "(max-height:500px) and (orientation:landscape) and (min-width:561px)";
  function isLandscapePhone() {
    return window.matchMedia(LANDSCAPE_PHONE).matches;
  }
  /* …and held upright, the consent bar lifts the pair by its own height — measured on the
   * real Laguna Panzió arch-frames page, from 784 to 661 px, right onto the hero title. While
   * the bar is up, the title and the lines beside it count as obstacles like a button does:
   * the pair steps above them (never below — that is the bar). Without the bar nothing
   * changes. Sideways the title is an obstacle at all times: the corner pair is ~370 px
   * wide, so a hero button row under it (cinematic, transit, fullbleed at 844×390) or the
   * consent bar (dark-luxury) lifted it onto the end of the intro line. The text LINES are measured,
   * not the block: a paragraph's box spans the column even where its words end. */
  function heroTitleRects(box) {
    var out = [];
    var sideways = isLandscapePhone();
    var heads = document.querySelectorAll("h1");
    for (var i = 0; i < heads.length; i++) {
      var h1 = heads[i];
      if (h1.closest('[class*="cit-cfg"]') || h1.closest("#cit-consent")) continue;
      var group = [h1];
      for (var sib = h1.nextElementSibling; sib; sib = sib.nextElementSibling) {
        if (sib.tagName === "P") group.push(sib);
        // A short line of plain words under the title counts too — card-sidebar's meta row
        // („4,7 · 134 értékelés · Erzsébet utca 23, …”) is a DIV, and with the consent bar the
        // pair settled on the address (mock-trial-overlay-check ⑪, measured 2026-11-12 at
        // 1536×864). Only text: a sibling holding a control, an image or a long block is not.
        else if (
          !sib.querySelector("a, button, input, select, textarea, img, video, iframe") &&
          (sib.textContent || "").replace(/\s+/g, " ").trim().length <= 160
        ) group.push(sib);
      }
      for (var g = 0; g < group.length; g++) {
        var cs = getComputedStyle(group[g]);
        if (cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity) === 0) continue;
        // Text nodes only: a range over the whole element also returns the boxes of its
        // block-level children (gate-opening's title spans are 785 px wide for 288 px of word).
        var walk = document.createTreeWalker(group[g], NodeFilter.SHOW_TEXT);
        for (var tn = walk.nextNode(); tn; tn = walk.nextNode()) {
          if (!/\S/.test(tn.nodeValue || "")) continue;
          var range = document.createRange();
          range.selectNodeContents(tn);
          var lines = range.getClientRects();
          for (var l = 0; l < lines.length; l++) {
            var r = lines[l];
            if (r.width < 2 || r.height < 4 || r.bottom <= 0 || r.top >= window.innerHeight) continue;
            if (r.right <= box.left || r.left >= box.right) continue;
            // The line box carries the leading above and below the glyphs, and clashAt adds
            // AVOID_GAP on top: a 50 px title ending 4 px into the corner column then lifted
            // the pair to the menu button (aurora, claymorphism at 844×390). What must stay
            // readable is the words: ~10 % leading off each side, and a small gap to the glyphs
            // instead of AVOID_GAP (clashAt's arithmetic holds for an inverted box too) — 6 px
            // upright (only photo above the title; 3 px read as touching on dark-luxury), 3 px
            // sideways, where the menu button above sets the ceiling.
            var trim = r.height * 0.1 + (AVOID_GAP - (sideways ? 3 : 6));
            out.push({ left: r.left, right: r.right, top: r.top + trim, bottom: r.bottom - trim });
          }
        }
      }
    }
    return out;
  }
  /* cit-cfg-trialfx-pillspot-end */
  /* cit-cfg-trialfx-pillcard-start
   * A sidebar card's titles on the FIRST screen are titles too (Elek, 2026-10-14, L-1): at
   * 1366×900 card-sidebar's booking card starts at the bottom of the screen, and the pair at
   * rest sat on its name („[TESZT” hidden) — on the fixture, on the booking slot's „Foglalás”.
   * The card's titles = its first block of words (the name / rating line) and its headings
   * (h1–h4, a `…title` class); its fields and body text are not. Only while the page is at its
   * top: counted at any scroll position, the pair would climb with the card as it scrolls up
   * and then drop back (every other heading passes under the floating pair while scrolling,
   * by design). Recognised by the `aside` element, not a template class. */
  /* Every visible line of words on the first screen inside the pair's column (our own chrome
   * and the consent bar excluded) — used only while climbing off a sidebar card (L-1). */
  function textLineRects(box) {
    var out = [];
    var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (var n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!/\S/.test(n.nodeValue || "")) continue;
      var pe = n.parentElement;
      if (!pe || pe.closest('[class*="cit-cfg"], #cit-consent, script, style, noscript')) continue;
      var range = document.createRange();
      range.selectNodeContents(n);
      var rs = range.getClientRects();
      for (var i = 0; i < rs.length; i++) {
        var r = rs[i];
        if (r.width < 2 || r.height < 4 || r.bottom <= 0 || r.top >= window.innerHeight) continue;
        if (r.right <= box.left || r.left >= box.right) continue;
        var trim = r.height * 0.1;
        out.push({ left: r.left, right: r.right, top: r.top + trim, bottom: r.bottom - trim });
      }
    }
    return out;
  }
  function sideCardTitleRects(box) {
    var out = [];
    if ((window.scrollY || document.documentElement.scrollTop || 0) > 4) return out;
    var asides = document.querySelectorAll("aside, [role=complementary]");
    for (var i = 0; i < asides.length; i++) {
      var aside = asides[i];
      if (aside.closest('[class*="cit-cfg"]') || aside.closest("#cit-consent")) continue;
      var ar = aside.getBoundingClientRect();
      if (ar.width === 0 || ar.bottom <= 0 || ar.top >= window.innerHeight) continue;
      var titles = [].slice.call(aside.querySelectorAll('h1, h2, h3, h4, [class*="title"]'));
      var walk = document.createTreeWalker(aside, NodeFilter.SHOW_TEXT);
      for (var tn = walk.nextNode(); tn; tn = walk.nextNode()) {
        if (!/\S/.test(tn.nodeValue || "")) continue;
        var pe = tn.parentElement;
        if (!pe || pe.getClientRects().length === 0) continue;
        // the nearest block around the first visible words (a rated card's star line counts)
        titles.push(pe.closest("h1, h2, h3, h4, p, div, figcaption") || pe);
        break;
      }
      // Elek L-1, 2nd round (2026-10-14, 1366): with the title kept clear, the pair stepped up
      // onto the card's STAR line („3,8 · 293 vélemény”) — the line above the title. The card's
      // whole top band is the obstacle now: from the card's top edge to the bottom of its
      // lowest title line, across the card's width (stars, name, heading and the gaps between).
      var card = aside.firstElementChild && aside.firstElementChild.getBoundingClientRect().height > 0
        ? aside.firstElementChild.getBoundingClientRect()
        : ar;
      var bandBottom = -1;
      for (var t = 0; t < titles.length; t++) {
        var tcs = getComputedStyle(titles[t]);
        if (tcs.visibility === "hidden" || tcs.display === "none" || parseFloat(tcs.opacity) === 0) continue;
        var tw = document.createTreeWalker(titles[t], NodeFilter.SHOW_TEXT);
        for (var n = tw.nextNode(); n; n = tw.nextNode()) {
          if (!/\S/.test(n.nodeValue || "")) continue;
          var range = document.createRange();
          range.selectNodeContents(n);
          var lines = range.getClientRects();
          for (var l = 0; l < lines.length; l++) {
            var r = lines[l];
            if (r.width < 2 || r.height < 4 || r.bottom <= 0 || r.top >= window.innerHeight) continue;
            // the band runs only over the card's top — a heading far down the card is not „top”
            if (r.top - card.top > window.innerHeight * 0.5) continue;
            var trim = r.height * 0.1 + (AVOID_GAP - 6);
            if (r.bottom - trim > bandBottom) bandBottom = r.bottom - trim;
          }
        }
      }
      if (bandBottom > card.top && card.right > box.left && card.left < box.right) {
        out.push({ left: card.left, right: card.right, top: Math.max(0, card.top), bottom: bandBottom });
      }
    }
    return out;
  }
  /* cit-cfg-trialfx-pillcard-end */
  /* cit-cfg-trialfx-pilldots-start
   * A slideshow's indicator row is a control too, but blockingRects never sees it: each
   * member is a word-less button under 100 px (cinematic: three 4 px bars, 44 px tap
   * targets), and on every screen size the pair rested on them (ADR-0382's closing note).
   * A row = ≥ 2 visible, word-less sibling controls of ≤ 60 px; its union box is the obstacle. */
  function indicatorRects(box) {
    var rows = [];
    var parents = [];
    var all = document.querySelectorAll("button, [role=button], [role=tab], a");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.closest('[class*="cit-cfg"]') || el.closest("#cit-consent")) continue;
      if (/\S/.test(el.textContent || "") || el.querySelector("img, svg")) continue;
      var r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.width > 60 || r.height > 60) continue;
      if (r.bottom <= 0 || r.top >= window.innerHeight) continue;
      var cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") continue;
      var k = parents.indexOf(el.parentElement);
      if (k < 0) {
        parents.push(el.parentElement);
        rows.push({ n: 1, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      } else {
        var u = rows[k];
        u.n++;
        u.left = Math.min(u.left, r.left);
        u.right = Math.max(u.right, r.right);
        u.top = Math.min(u.top, r.top);
        u.bottom = Math.max(u.bottom, r.bottom);
      }
    }
    var out = [];
    for (var j = 0; j < rows.length; j++) {
      var q = rows[j];
      if (q.n < 2 || q.right <= box.left || q.left >= box.right) continue;
      out.push({ left: q.left, right: q.right, top: q.top, bottom: q.bottom });
    }
    return out;
  }
  /* cit-cfg-trialfx-pilldots-end */
  /** The pair's control obstacles: the primary buttons and the slideshow indicators. */
  function pillControls(box) {
    var rects = blockingRects(box);
    /* cit-cfg-trialfx-pilldotcall-start */
    rects = rects.concat(indicatorRects(box));
    /* cit-cfg-trialfx-pilldotcall-end */
    return rects;
  }
  function pillObstacles(box) {
    var rects = pillControls(box);
    /* cit-cfg-trialfx-pillcall-start */
    rects = rects.concat(heroTitleRects(box));
    /* cit-cfg-trialfx-pillcall-end */
    return rects;
  }
  function pairOn() {
    return !!trialPill && !trialPill.hidden && trialPill.isConnected;
  }
  /* cit-cfg-dock-start
   * ADR-0396 (owner, 2026-10-19, „A”): on an upright phone the pill(s) no longer float over
   * the page looking for a free spot — they rest on a solid strip docked to the bottom of the
   * screen (above the consent bar and a template's booking bar). Floating, the pair climbed
   * over the hero title, and with the consent bar onto the tagline under the name (owner's
   * phone, [TESZT] Rebeka Panzió on fullbleed). The strip buries no word: what scrolls under
   * it scrolls out again, and the page's last block pads itself clear (--citui-cfg-clear).
   * Sideways and on a desktop nothing changes. */
  var DOCK_PAD = 10;
  var dock = null;
  function isDocked() {
    return isPhone() && !isLandscapePhone();
  }
  function launchShown() {
    return !launch.hidden && launch.classList.contains("cit-cfg-in") && !document.documentElement.classList.contains("cit-cfg-is-open");
  }
  function syncDock(on, bottomEdge, h) {
    if (!on || !launchShown()) {
      if (dock) dock.hidden = true;
      return;
    }
    if (!dock) {
      dock = document.createElement("div");
      dock.className = "cit-cfg-dock";
      dock.setAttribute("aria-hidden", "true");
      document.body.appendChild(dock);
    }
    dock.hidden = false;
    dock.style.bottom = Math.round(window.innerHeight - bottomEdge) + "px";
    dock.style.height = Math.round(h + 2 * DOCK_PAD) + "px";
  }
  /* cit-cfg-dock-end */
  function sideSlots() {
    if (pairOn() && isPhone()) return [""];
    /* cit-cfg-trialfx-pillside-start */
    if (isLandscapePhone()) return ["r"];
    /* cit-cfg-trialfx-pillside-end */
    return isPhone() ? ["", "l"] : ["", "r", "l"];
  }
  function setSide(side) {
    launch.classList.toggle("cit-cfg-launch--r", side === "r");
    launch.classList.toggle("cit-cfg-launch--l", side === "l");
  }
  function slotRect(side, w) {
    var vw = document.documentElement.clientWidth;
    var phone = isPhone();
    if (pairOn() && phone) return { left: PAIR_EDGE_PHONE, right: PAIR_EDGE_PHONE + w };
    var m = phone ? 16 : 24;
    var left = side === "l" ? m : side === "r" || (side === "" && phone) ? vw - m - w : (vw - w) / 2;
    return { left: left, right: left + w };
  }
  /**
   * The pair's members at their final widths, left = trial, right = order. Phone: the pair
   * fills the width between the 12 px edges and the spare width is shared between the two
   * (README 1); desktop: natural widths, 10 px apart. Returns the pair's total width.
   */
  function pairLayout() {
    trialPill.style.removeProperty("width");
    launch.style.removeProperty("width");
    var wt = trialPill.offsetWidth;
    var wl = launch.offsetWidth;
    /* cit-cfg-trialfx-pillstack-start
     * Landscape phone: side by side the pair is ~370 px wide, and on a 390 px tall screen
     * the hero's button row reaches under the corner on most templates — the pair then
     * climbed to the header (measured 2026-10-13 at 844×390: 8 of 21 templates at rest, 12 with the consent bar). Stacked,
     * trial on top, it is one ~195 px column that fits beside the row. Same widths, so it
     * reads as one unit. */
    if (isLandscapePhone()) {
      var ws = Math.max(wt, wl);
      trialPill.style.width = ws + "px";
      launch.style.width = ws + "px";
      return { wt: ws, wl: ws, gap: 6, w: ws, stacked: true };
    }
    /* cit-cfg-trialfx-pillstack-end */
    if (!isPhone()) return { wt: wt, wl: wl, gap: PAIR_GAP_DESK, w: wt + PAIR_GAP_DESK + wl };
    var avail = document.documentElement.clientWidth - 2 * PAIR_EDGE_PHONE - PAIR_GAP_PHONE;
    var spare = avail - wt - wl;
    if (spare > 0) {
      wt += Math.floor(spare / 2);
      wl = avail - wt;
    } else if (spare < 0) {
      // Narrower than both labels (a 320 px screen, a long translation): shrink both in
      // proportion — the labels end in an ellipsis (CSS), the pair never leaves the screen
      // and never breaks into two rows.
      wt = Math.floor((avail * wt) / (wt + wl));
      wl = avail - wt;
    }
    trialPill.style.width = wt + "px";
    launch.style.width = wl + "px";
    return { wt: wt, wl: wl, gap: PAIR_GAP_PHONE, w: wt + PAIR_GAP_PHONE + wl };
  }
  function clashAt(rects, bottomY, h) {
    var clash = null;
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (r.top - AVOID_GAP < bottomY && r.bottom + AVOID_GAP > bottomY - h) {
        if (!clash || r.top < clash.top) clash = r;
      }
    }
    return clash;
  }

  /** Union of an element's visible text lines, or null when it has no words (an icon). */
  function textExtent(el) {
    var walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    var u = null;
    for (var tn = walk.nextNode(); tn; tn = walk.nextNode()) {
      if (!/\S/.test(tn.nodeValue || "")) continue;
      var range = document.createRange();
      range.selectNodeContents(tn);
      var rs = range.getClientRects();
      for (var k = 0; k < rs.length; k++) {
        var q = rs[k];
        if (q.width < 1) continue;
        u = u
          ? { left: Math.min(u.left, q.left), right: Math.max(u.right, q.right), top: Math.min(u.top, q.top), bottom: Math.max(u.bottom, q.bottom) }
          : { left: q.left, right: q.right, top: q.top, bottom: q.bottom };
      }
    }
    return u;
  }

  /** The highest top edge the pair may climb to in a column: below the framing bar and the
   * header's own controls (logo link, menu button, nav) — never onto them. Their box
   * bottom − 2 px, not + AVOID_GAP: sideways the round menu button sits right above the
   * title (aurora, claymorphism at 844×390); a gap sent the pair back onto the intro, and
   * the box's last 2 px at the pair's edge are outside the painted circle. */
  function pillCeiling(left, right) {
    var ceil = 8;
    var fr = document.querySelector("[data-cit-framing]");
    if (fr) {
      var r0 = fr.getBoundingClientRect();
      if (r0.bottom > 0 && r0.height > 0) ceil = Math.max(ceil, r0.bottom + 2);
    }
    var vh = window.innerHeight;
    var all = document.querySelectorAll("a, button, [role=button]");
    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (node.closest('[class*="cit-cfg"]') || node.closest("#cit-consent")) continue;
      var r = node.getBoundingClientRect();
      if (r.width < 24 || r.height < 24 || r.top >= vh * 0.3 || r.bottom <= 0) continue;
      var cs = getComputedStyle(node);
      if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") continue;
      // Only what is really on top: the framing bar's folded „Miért kaptam?” body keeps its
      // links in the layout under the masthead (claymorphism at 844×390).
      var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !node.contains(hit)) continue;
      // A text link counts where its words are: the masthead name link is a 730 px box
      // around 185 px of name, and its empty right end is no control.
      var ext = textExtent(node) || r;
      if (ext.right <= left || ext.left >= right) continue;
      ceil = Math.max(ceil, ext.bottom - 2);
    }
    return ceil;
  }

  /**
   * ② an in-flow obstacle under the resting spot → try the other side(s); ③ every side
   * taken → the upward sweep on the first side, or on a side the hero title does not reach
   * into when that one needs a smaller lift (ADR-0383). For the pair the tested box is the UNION of
   * both pills: it moves together or not at all. `withTitle` adds the hero title's words
   * to the obstacles; such a spot is only `ok` when nothing is left under it and it stays
   * below the header.
   */
  function findSpot(withTitle, bottomY, slots, w, h) {
    var obstacles = withTitle ? pillObstacles : pillControls;
    for (var si = 0; si < slots.length; si++) {
      var sr = slotRect(slots[si], w);
      var pr = { left: sr.left, right: sr.right, top: bottomY - h, bottom: bottomY };
      if (!clashAt(obstacles(pr), bottomY, h)) return { side: slots[si], bottomY: bottomY, ok: true };
    }
    function sweep(side, bottomY) {
      var dr = slotRect(side, w);
      var rects = obstacles({ left: dr.left, right: dr.right, top: 0, bottom: window.innerHeight });
      var floor = withTitle ? pillCeiling(dr.left, dr.right) : 8;
      var ok = true;
      for (var step = 0; step < 8; step++) {
        var clash = clashAt(rects, bottomY, h);
        if (!clash) break;
        var lifted = clash.top - AVOID_GAP;
        // Climbing off the top of the screen (or onto the header) would hide the buy entry or
        // the site's own controls — stay on stage and accept the last position.
        if (lifted - h < floor) {
          ok = false;
          if (withTitle) {
            // A few pixels short of the header (claymorphism sideways: the menu button sits
            // right above the title): rest ON the limit when that only eats into the title's
            // gap (≤ 6 px) and buries no control — otherwise give the title-aware search up.
            var atLimit = floor + h;
            if (atLimit <= bottomY && !clashAt(pillControls({ left: dr.left, right: dr.right, top: 0, bottom: window.innerHeight }), atLimit, h)) {
              var depth = 0;
              for (var ri = 0; ri < rects.length; ri++) {
                var rr = rects[ri];
                depth = Math.max(depth, Math.min(atLimit, rr.bottom + AVOID_GAP) - Math.max(atLimit - h, rr.top - AVOID_GAP));
              }
              if (depth <= 6) return { side: side, bottomY: atLimit, ok: true };
            }
          }
          break;
        }
        bottomY = lifted;
      }
      if (ok && clashAt(rects, bottomY, h)) ok = false;
      return { side: side, bottomY: bottomY, ok: ok };
    }
    var first = sweep(slots[0], bottomY); // '' everywhere but a landscape phone, where it is the right corner
    /* cit-cfg-trialfx-pillsweep-start
     * Every side taken: another side wins when the hero title does not reach into its column
     * at all and it needs a smaller lift. Cinematic at 1280×800 with the consent bar: the
     * indicator row blocks the right corner, and the centre sweep lifted the pair right
     * beside „Balatonnál”, while just above the indicators on the right the photo was empty.
     * A column the title reaches into stays out (measured on fullbleed, horizontal, artdeco:
     * the smallest lift there squeezed the pair beside the title or the intro line). */
    if (withTitle) {
      for (var sj = 1; sj < slots.length; sj++) {
        var col = slotRect(slots[sj], w);
        if (heroTitleRects({ left: col.left, right: col.right, top: 0, bottom: window.innerHeight }).length) continue;
        var other = sweep(slots[sj], bottomY);
        if (other.ok && (!first.ok || other.bottomY > first.bottomY)) first = other;
      }
    }
    /* cit-cfg-trialfx-pillsweep-end */
    return first;
  }

  function placeLaunch() {
    if (launch.hidden || !launch.classList.contains("cit-cfg-in")) {
      syncDock(false);
      return;
    }
    if (launchBase === null) {
      // The CSS offset WITHOUT the consent bar: the bar is added live below, because since
      // 2026-09-26 it may appear AFTER the pill (deferred to the first scroll on the tracked
      // page) — a base measured once, with or without it, went stale the moment the bar
      // came or went, and the bar then lay on the pill (measured: the tap was intercepted).
      launch.style.removeProperty("bottom");
      launchBase = (parseFloat(getComputedStyle(launch).bottom) || 16) - consentH();
    }
    var pair = pairOn();
    var pl = pair ? pairLayout() : null;
    var h = pair ? Math.max(launch.offsetHeight, trialPill.offsetHeight) : launch.offsetHeight;
    if (pl && pl.stacked) h = launch.offsetHeight + pl.gap + trialPill.offsetHeight;
    var w = pair ? pl.w : launch.offsetWidth;
    // ① rest just above the bottom-fixed stack (booking bar, consent bar)
    var bottomY = Math.min(
      window.innerHeight - (launchBase + consentH()),
      fixedBottomTop() - AVOID_GAP,
    );
    var slots = sideSlots();
    var docked = isDocked();
    var dockEdge = Math.min(window.innerHeight - consentH(), fixedBottomTop());
    var side = "";
    if (docked) {
      bottomY = dockEdge - DOCK_PAD;
    } else {
    /* cit-cfg-trialfx-pilltwo-start
     * Owner via the coordinator (2026-10-13, „csináld úgy, hogy jó legyen”): the hero title
     * and its intro are obstacles everywhere — upright without the consent bar and on a
     * desktop too, not only sideways / under the bar. But a spot above the title must not be
     * bought with the header or a hero button: if the title-aware search ends there (or
     * still on something), the pair keeps the spot the button-only rule gives (ADR-0242 ④). */
    var spot = findSpot(true, bottomY, slots, w, h);
    if (!spot.ok) spot = findSpot(false, bottomY, slots, w, h);
    /* cit-cfg-trialfx-pilltwo-end */
    if (!spot) spot = findSpot(false, bottomY, slots, w, h);
    side = spot.side;
    bottomY = spot.bottomY;
    /* cit-cfg-trialfx-pillcardcall-start
     * A first-screen sidebar card title under the chosen spot: the pair steps UP in the same
     * column, just above the title — not to another side (measured on card-sidebar: the left
     * corner sat on the intro paragraph, the right one on the card's own fields). Only when the
     * lifted spot is free of every other obstacle and stays below the header; otherwise the
     * spot stays as it was. Nothing else moves: without such a title no rect is returned. */
    var cbox = slotRect(side, w);
    cbox = { left: cbox.left, right: cbox.right, top: 0, bottom: window.innerHeight };
    var cards = sideCardTitleRects(cbox);
    if (cards.length && clashAt(cards, bottomY, h)) {
      // Elek L-1 2nd round: stepping up off the card, the pair landed on the hero's meta line
      // (the address) — on the way up EVERY line of words counts, so it stops on a free spot.
      var climb = cards.concat(textLineRects(cbox));
      var cy = bottomY;
      for (var cs2 = 0; cs2 < 12; cs2++) {
        var ch = clashAt(climb, cy, h);
        if (!ch) break;
        cy = ch.top - AVOID_GAP;
      }
      if (
        !clashAt(climb, cy, h) &&
        !clashAt(pillObstacles(cbox), cy, h) &&
        cy - h >= pillCeiling(cbox.left, cbox.right)
      ) bottomY = cy;
    }
    /* cit-cfg-trialfx-pillcardcall-end */
    }
    syncDock(docked, dockEdge, h);
    var pillBottom = Math.round(window.innerHeight - bottomY) + "px";
    if (pair) {
      // Both members get exact pixels: one shared bottom edge, the pair's left from the
      // chosen slot, trial first. The side classes stay off — they belong to the lone pill.
      setSide("");
      var at = slotRect(side, w).left;
      trialPill.style.left = Math.round(at) + "px";
      trialPill.style.right = "auto";
      launch.style.left = Math.round(pl.stacked ? at : at + pl.wt + pl.gap) + "px";
      launch.style.right = "auto";
      trialPill.style.bottom = pillBottom;
      // landscape stack: the trial pill rides on top of the order pill
      if (pl.stacked) trialPill.style.bottom = Math.round(window.innerHeight - bottomY + launch.offsetHeight + pl.gap) + "px";
    } else {
      launch.style.removeProperty("left");
      launch.style.removeProperty("right");
      setSide(side);
    }
    launch.style.bottom = pillBottom;
    // Publish how much of the viewport's bottom the pill AND everything it climbed
    // over (a template's fixed booking bar, the consent bar) really take, so the
    // page's last in-flow block — the legal footer with the opt-out — can pad
    // itself clear of the stack. Measured 2026-09-26 (Elek FK-009, 38 pages at
    // 390 px): consent 160 px + fixed CTA 80 px + pill 90 px sat ON the footer's
    // link line on every template; the way out was unreachable without dismissing
    // the consent question first. The value is geometry the runtime already knows;
    // the footer reads it as `--citui-cfg-clear` (prospectNotice.ts), falling back to
    // the consent height alone when this script never ran.
    // …and not only the pill's own top: a template's fixed bottom bar can be TALLER than
    // the button the pill climbed over (its text wraps beside the button — measured at
    // 360 px on cinematic), so the footer must clear the highest edge of every fixed
    // layer that sits on the bottom of the screen.
    var clearTop = docked ? bottomY - h - DOCK_PAD : bottomY - h;
    var vh = window.innerHeight;
    var fixedBottom = document.querySelectorAll("body > *, body > * > *, body > * > * > *");
    for (var k = 0; k < fixedBottom.length; k++) {
      var fb = fixedBottom[k];
      if (fb === launch || fb === trialPill || (fb.closest && fb.closest('[class*="cit-cfg"]'))) continue;
      var fcs = getComputedStyle(fb);
      if (fcs.position !== "fixed" || fcs.display === "none" || fcs.visibility === "hidden") continue;
      var fr = fb.getBoundingClientRect();
      if (fr.height < 8 || fr.height > vh * 0.4 || fr.bottom < vh - 4 - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--citui-consent-h")) || 0) - 200) continue;
      if (fr.bottom <= vh + 2 && fr.top < clearTop) clearTop = fr.top;
    }
    document.documentElement.style.setProperty(
      "--citui-cfg-clear",
      Math.max(0, Math.round(vh - clearTop + 12)) + "px",
    );
    if (placeFbHook) placeFbHook();
  }

  /**
   * The survey bar (Elek 10-12, re-run of K-new-1): its CSS rests it just above the pills, but
   * on the LEFT on a desktop — measured at 1280×800, the closed bar lay 96 % over the hero's
   * own „FOGLALÁS” / „FEDEZZE FEL” buttons. Same rule as the pill: a primary control under
   * the spot → the other side (desktop: right, above the pills), and only then upward.
   * Tested on the CLOSED bar's height — the opened bar is the person's own choice.
   */
  function placeFb() {
    if (!fbCard) return;
    fbCard.style.removeProperty("bottom");
    fbCard.style.removeProperty("left");
    fbCard.style.removeProperty("right");
    var vh = window.innerHeight;
    var vw = document.documentElement.clientWidth;
    var bottomY = vh - (parseFloat(getComputedStyle(fbCard).bottom) || 0);
    var barEl = fbCard.querySelector(".cit-cfg-fb__bar");
    var h = barEl && barEl.offsetHeight ? barEl.offsetHeight + 0 : fbCard.offsetHeight;
    var w = fbCard.offsetWidth;
    var m = isPhone() ? 12 : 18;
    var sides = isPhone() ? ["l"] : ["l", "r"];
    var side = null;
    for (var i = 0; i < sides.length; i++) {
      var left = sides[i] === "l" ? m : vw - m - w;
      var box = { left: left, right: left + w, top: bottomY - h, bottom: bottomY };
      if (!clashAt(blockingRects(box), bottomY, h)) {
        side = sides[i];
        break;
      }
    }
    if (side === null) {
      side = "l";
      var rects = blockingRects({ left: m, right: m + w, top: 0, bottom: vh });
      for (var step = 0; step < 8; step++) {
        var clash = clashAt(rects, bottomY, h);
        if (!clash) break;
        var lifted = clash.top - AVOID_GAP;
        if (lifted - h < 60) break; // never under the top bar / off the screen
        bottomY = lifted;
      }
    }
    fbCard.style.bottom = Math.round(vh - bottomY) + "px";
    if (side === "r") {
      fbCard.style.left = "auto";
      fbCard.style.right = m + "px";
    }
  }
  /* cit-cfg-trialfx-fbplace-start */
  placeFbHook = placeFb;
  /* cit-cfg-trialfx-fbplace-end */

  var placeQueued = 0;
  function schedulePlace() {
    if (placeQueued) return;
    placeQueued = setTimeout(function () {
      placeQueued = 0;
      placeLaunch();
    }, 120);
  }

  armPillAvoidance = function () {
    // ⏱ MEASURE ONLY AFTER THE REVEAL HAS PAINTED — never in the same tick as it.
    // placeLaunch() forces a layout and reads computed styles; called synchronously from
    // showPill() it delayed the pill's fade-in by ~350 ms on aurora's 10 400 px page,
    // enough to fail configurator-float-check, which asks whether the buy entry is
    // visible 700 ms after the scroll. Measured 2026-09-14, not guessed.
    requestAnimationFrame(function () {
      setTimeout(placeLaunch, 0);
    });
    // What is under the pill changes with the scroll position, with the breakpoint, and
    // once more when late images finish loading and the layout settles.
    window.addEventListener("scroll", schedulePlace, { passive: true });
    window.addEventListener("resize", function () {
      launchBase = null; // the CSS offset differs per breakpoint
      schedulePlace();
    });
    window.addEventListener("load", schedulePlace);
    // The docked strip follows the pill: hidden, faded out or under the open panel → gone.
    if (window.MutationObserver) {
      new MutationObserver(schedulePlace).observe(launch, { attributes: true, attributeFilter: ["hidden", "class"] });
    }
    // The phone booking bar SLIDES in and out (ADR-0253: an IO callback toggles it after the
    // hero, 0,28 s transform) — neither a scroll nor a resize. Measured 2026-09-29
    // (lead-mobile-check at rest, loaded machine): when the scroll stopped before the bar
    // arrived, the pill stayed ON the bar for good. Re-place once its slide has ended.
    document.addEventListener(
      "transitionend",
      function (e) {
        if (e.target && e.target.matches && e.target.matches("[data-cit-mobbar]")) schedulePlace();
      },
      true,
    );
    // The consent bar arriving or leaving changes what is under the pill — and it is
    // not a resize. Watch the body for it.
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var m = 0; m < muts.length; m++) {
          var nodes = [].slice.call(muts[m].addedNodes).concat([].slice.call(muts[m].removedNodes));
          for (var n = 0; n < nodes.length; n++) {
            if (nodes[n] && nodes[n].id === "cit-consent") return schedulePlace();
          }
        }
      }).observe(document.body, { childList: true });
    }
    setTimeout(placeLaunch, 900);
    /* cit-cfg-trialfx-recheck-start
     * Elek2 #20: a layout that changes WITHOUT a scroll or a resize left the pair where the
     * previous layout put it. Measured 2026-10-10 on the real Üdülő tábor page: a capture
     * turned the fixed layers static for a moment, the pair re-placed in that state, and
     * when the layout came back it sat in the centre ON „GALÉRIA” for good — no event says
     * "styles were restored", and a late web font or a template script is just as silent.
     * So the spot is re-checked at a slow beat while the pill is on stage and the tab is
     * visible: one pass over the buttons in its column, no motion when nothing changed. */
    setInterval(function () {
      if (document.hidden || launch.hidden || !launch.classList.contains("cit-cfg-in")) return;
      placeLaunch();
    }, 1500);
    /* cit-cfg-trialfx-recheck-end */
  };
  /* cit-cfg-avoid-end */

  /**
   * The order pill must never wear the mock's own button colour (owner, 2026-09-26:
   * "a színe a mock gombjával egyezik — kurvára nem feltűnő"). It used to be
   * `--cit-accent`, i.e. exactly the template's CTA colour, so it read as one more of
   * the site's buttons. Now it is the platform cyan — and when the template's accent is
   * itself within 45° of cyan on the colour wheel (claymorphism, wordmark-grow), violet.
   * Approved variant "B" of the plan round (assets/design-refs/prospect-page/order-pill/).
   */
  var CYAN_HUE = 191; // --citui-cyan-500 #1fb6d6
  function hueOf(hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    if (d < 0.08) return null; // achromatic accent: cannot clash with cyan
    var hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh *= 60;
    return hh < 0 ? hh + 360 : hh;
  }
  function pickLaunchColour() {
    var ah = hueOf(getComputedStyle(document.documentElement).getPropertyValue("--cit-accent"));
    var near = ah !== null && Math.min(Math.abs(ah - CYAN_HUE), 360 - Math.abs(ah - CYAN_HUE)) < 45;
    launch.classList.toggle("cit-cfg-launch--alt", near);
  }

  // ── ADR-0335 editability strip (assets/design-refs/prospect-page/edit-strip/) ──
  // The lead sees sample rooms/prices and may not realise everything is theirs to
  // change after ordering. retegek-b (owner 2026-12-01 „Réteg: B”, plan:
  // assets/design-refs/prospect-page/first-screen-layers/): the sentence is a LINE in the
  // page right under the hero — never a card floating over it (it used to slide in at the
  // top and cover the plan's first screen together with the offer strip and the cookie bar).
  // A dismissal is remembered per artifact (memory-only when storage is blocked).
  // The owned-lead branch does not get this runtime.
  function mountEditStrip() {
    var key = "cit-edit-strip-closed:" + (CFG.artifactId || "");
    var closedMem = false;
    function isClosed() {
      if (closedMem) return true;
      try {
        return window.localStorage.getItem(key) === "1";
      } catch (e) {
        return false;
      }
    }
    if (isClosed()) return;
    var hero = findHeroBlock();
    if (!hero || !hero.parentNode) return;
    var strip = el(
      '<div class="cit-cfg-editstrip cit-cfg-editstrip--flow cit-cfg-on" role="note">' +
        '<div class="cit-cfg-editstrip__in">' +
        '<svg class="cit-cfg-editstrip__pen" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>' +
        '<circle class="cit-cfg-editstrip__dot" cx="20" cy="20" r="2.6"/></svg>' +
        "<span></span>" +
        '<button class="cit-cfg-editstrip__x" type="button"></button>' +
        "</div></div>",
    );
    var txt = strip.querySelector("span");
    if (TRIAL_LOGIN) {
      // ADR-0593 (owner 2026-12-08): the letter carries a username + temporary password — the
      // trial starts at the first login, so the line says exactly that and opens the login.
      txt.appendChild(document.createTextNode(tr("Ez az Ön szállásának terve, mintaadatokkal.") + " "));
      var bl = document.createElement("b");
      bl.textContent = trialN(tr("A levélben kapott felhasználónévvel és jelszóval belépve {n} napig ingyenesen módosíthatja az adatait próbaként."));
      txt.appendChild(bl);
      txt.appendChild(document.createTextNode(" "));
      var go = document.createElement("a");
      go.className = "cit-cfg-editstrip__go";
      go.href = TRIAL_LOGIN;
      go.textContent = tr("Belépés");
      txt.appendChild(go);
    } else {
      txt.appendChild(document.createTextNode(tr("Ez egy terv mintaadatokkal.") + " "));
      var b = document.createElement("b");
      b.textContent = tr("Megrendelés után mindent Ön szerkeszt:");
      txt.appendChild(b);
      txt.appendChild(document.createTextNode(" " + tr("képeket, szobákat, szövegeket, árakat.")));
    }
    var x = strip.querySelector("button");
    x.setAttribute("aria-label", tr("Bezárás"));
    x.innerHTML = I.x;
    hero.parentNode.insertBefore(strip, hero.nextSibling);
    x.addEventListener("click", function () {
      closedMem = true;
      try {
        window.localStorage.setItem(key, "1");
      } catch (e) {
        /* private mode: remembered for this page only */
      }
      strip.hidden = true;
    });
  }
  /**
   * The plan's hero = the top-level block the plan's #top lives in (walked up to a child of
   * <body>, <main> or <article>); without #top, the first section/header. One finder for the
   * floating bar (it arrives when this block has scrolled away) and the edit line (under it).
   */
  function findHeroBlock() {
    var h = document.getElementById("top");
    // #top on <body> itself (card-sidebar) names no block: then the first in-flow child of
    // <body> that is at least a quarter screen tall (a sticky header is skipped) — measured
    // 2026-12-01: walking up from <body> returned <html>, the edit line could not be placed and
    // the floating bar never arrived (its trigger is this block's bottom).
    if (h === document.body || h === document.documentElement) {
      h = null;
      var vh = window.innerHeight || document.documentElement.clientHeight;
      for (var c = document.body.firstElementChild; c; c = c.nextElementSibling) {
        if (/^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT)$/.test(c.tagName)) continue;
        var p = getComputedStyle(c).position;
        if (p === "fixed" || p === "sticky" || p === "absolute") continue;
        if (c.getBoundingClientRect().height >= vh * 0.25) {
          h = c;
          break;
        }
      }
    }
    while (h && h.parentElement && h.parentElement !== document.body && !/^(MAIN|ARTICLE)$/.test(h.parentElement.tagName)) {
      h = h.parentElement;
    }
    return h || document.querySelector("main section, section, header");
  }

  // ── ADR-0440: price card + „Kérdése van?” + packages sheet (frozen plan:
  // assets/design-refs/prospect-page/kerdes-inditas/, the owner's T2, 2026-11-12) ──────────────
  // A block after the hero: the price card (ONE main button „Indítsa el”, two secondary
  // entries — „Megrendelem most, próba nélkül” and „Csomagok és modulok”), the ready
  // questions as an accordion, and ONE free-question field. Every answer is assembled HERE
  // from the manifest's facts (prices, presets, the trial, the provider) — no LLM, no API call
  // per visit. The free field matches a ready answer by keywords; a question it cannot match
  // goes to POST /p/<t>/ask, which records it for the OWNER (nothing is answered outward
  // automatically, ADR-0440 ⑥).
  // Anchors other surfaces link to (viselkedes-uzenet): #ar (the card), #kerdes (the questions),
  // #inditas (opens the one-click start), ?k=<category> (opens that ready answer).
  var ASK_ON = !!ASK && !CFG.continuation;
  var ASK_LIMITS = { maxLen: 300, minGapSec: 4, perDay: 100 };
  var askBox = null;

  /** Presets smallest → largest (the manifest lists the all-in one first). */
  var TIERS = PRESETS.slice().sort(function (a, b) {
    return (a.modules || []).length - (b.modules || []).length;
  });
  var ALL_IN = PRESETS.length ? PRESETS[0] : null;
  function idsPrice(ids) {
    return presetMonthly({ modules: ids });
  }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (b.indexOf(a[i]) < 0) return false;
    return true;
  }
  /** The ids that count for a set: priced and switchable (the spine is always there). */
  function sellIds(ids) {
    return ids.filter(function (id) {
      var d = defOf(id);
      return d && !d.spine;
    });
  }
  // SEL: the visitor's own pick. untouched = the default path, no extra decision: the start
  // runs on the configured set and the payment link offers the package then.
  if (!SEL) SEL = { touched: false, modules: ALL_IN ? ALL_IN.modules.slice() : [] };
  function selTier() {
    var mine = sellIds(SEL.modules);
    for (var i = 0; i < TIERS.length; i++) if (sameSet(sellIds(TIERS[i].modules || []), mine)) return TIERS[i].id;
    return "egyedi";
  }
  function tierById(id) {
    for (var i = 0; i < TIERS.length; i++) if (TIERS[i].id === id) return TIERS[i];
    return null;
  }
  function selLabel() {
    var t = tierById(selTier());
    return t ? tr(t.label) : tr("Egyedi összeállítás");
  }
  function selPrice() {
    return idsPrice(SEL.modules);
  }
  /** Hungarian article before a name („a Melinda Apartman”, „az Öreg Pajta”); other languages: none. */
  function artOf(name) {
    var lang = (document.documentElement.lang || "hu").slice(0, 2);
    if (lang !== "hu") return "";
    return /^[aáeéiíoóöőuúüű]/i.test(String(name || "").trim()) ? "az" : "a";
  }
  function launchTitle() {
    var name = (CFG.product && CFG.product.name) || "";
    return tr("Indítsa el {art} {name} honlapját")
      .replace("{art}", artOf(name))
      .replace("{name}", name)
      .replace(/\s+/g, " ")
      .trim();
  }
  /** The launch sheet's package line: the pick, or „ráér” (nothing to decide now). */
  function launchPkgHtml() {
    if (SEL.touched) {
      return (
        "<p><span>" + esc(tr("Csomag:")) + " <b>" + esc(selLabel()) + "</b> · " + esc(fmt(selPrice())) + esc(tr("/hó")) + "</span>" +
        "<small>" + esc(tr("A próba ezzel fut, a fizetési linken ez lesz kijelölve.")) + "</small></p>"
      );
    }
    return (
      "<p><span>" + esc(tr("Csomag:")) + " <b>" + esc(tr("ráér")) + "</b></span>" +
      "<small>" + esc(trialWhatLine()) + ". " + esc(tr("Csomagot a fizetési linken választ.")) + "</small></p>"
    );
  }
  var syncLaunchSheet = function () {};

  /** „Megrendelem most, próba nélkül”: the order panel, with the picked set already ticked. */
  function openOrder(via) {
    if (SEL.touched) {
      var t = tierById(selTier());
      applyPreset(t || { id: "__custom__", modules: SEL.modules.slice() });
    }
    track("order_open", { from: via });
    // panel_open.via keeps its four values (report chips): the launch sheet's link = "trial",
    // the card / packages sheet = the order entry ("pill"); order_open.from tells them apart.
    open(via === "trial" ? "trial" : via === "esc" ? "esc" : "pill");
  }
  function openLaunch(via) {
    if (TRIAL_LOGIN) {
      window.location.href = TRIAL_LOGIN;
      return;
    }
    if (TRIAL) openTrial(via);
    else openOrder(via);
  }

  // ── the ready answers (one category = one fact-built answer) ──
  var OFFER_PCT = OFFER && Number(OFFER.percent) > 0 ? Math.round(Number(OFFER.percent)) : 0;
  function ftm(n) {
    return esc(fmt(n)) + esc(tr("/hó"));
  }
  function smallestTier() {
    return TIERS.length ? TIERS[0] : null;
  }
  function domainInEvery() {
    return TIERS.length > 0 && TIERS.every(function (p) {
      return presetCarriesDomain(p);
    });
  }
  function onceFrom() {
    var min = null;
    MODULES.forEach(function (m) {
      if (m.billing === "once" && m.price > 0 && (min === null || m.price < min)) min = m.price;
    });
    return min;
  }
  function lastTrialDay() {
    var d = new Date();
    d.setDate(d.getDate() + TRIAL_DAYS - 1);
    return d;
  }
  function dayText(d) {
    try {
      return d.toLocaleDateString(document.documentElement.lang || "hu", { month: "long", day: "numeric" });
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }
  var QA = [
    {
      id: "ar",
      q: tr("Mennyibe kerül?"),
      kw: ["mennyibe", "mennyi", "ara ", " ar ", "arak", "araz", "kerul", "dij", "havidij", "forint", " ft", "fizetni", "osszeg"],
      html: function () {
        var small = smallestTier();
        var shown = SEL.touched ? selPrice() : ALL_IN ? idsPrice(ALL_IN.modules) : PRICING.base;
        var out =
          "<p>" + esc(SEL.touched ? tr("Az Ön választása") : tr("Az oldal, ahogy most látja")) + " (<b>" +
          esc(SEL.touched ? selLabel() : ALL_IN ? tr(ALL_IN.label) : "") + "</b>): <b>" + ftm(shown) + "</b>." +
          (small ? " " + esc(tr("A legkisebb csomag ({pkg}):").replace("{pkg}", tr(small.label))) + " <b>" + ftm(idsPrice(small.modules)) + "</b>." : "") +
          "</p>";
        if (OFFER_PCT) out += "<p>" + esc(tr("Az első díjból −{p}% kedvezmény jár.").replace("{p}", String(OFFER_PCT))) + "</p>";
        if (PRICING.annualFreeMonths > 0)
          out += "<p>" + esc(tr("Éves fizetésnél {m} hónap ingyen.").replace("{m}", String(PRICING.annualFreeMonths))) + "</p>";
        if (TRIAL) out += "<p>" + esc(trialN(trn("Most nem kell csomagot választania: az oldal {n} napig ingyen fut élesben, a csomagot a próba végén választja ki.", TRIAL_DAYS))) + "</p>";
        return out;
      },
    },
    {
      id: "koltseg",
      q: tr("Van további költség?"),
      kw: ["tovabbi", "rejtett", "fenntart", "uzemelte", "tarhely", "plusz", "extra", "egyeb kolts", "koltseg", "evente", "egyszeri"],
      html: function () {
        var once = onceFrom();
        return (
          "<p><b>" + esc(tr("Nincs.")) + "</b> " + esc(tr("Nincs beállítási díj, nincs külön tárhely- vagy üzemeltetési díj.")) +
          (domainInEvery() ? " " + esc(tr("A saját domain minden csomagban benne van.")) : "") + "</p>" +
          "<p>" + esc(tr("Amit fizet, az a havi (vagy éves) díj.")) +
          (once ? " " + esc(tr("Külön tétel csak az, amit külön kér, például a többnyelvű oldal egyszeri díja ({price}-tól).").replace("{price}", fmt(once))) : "") +
          "</p>" +
          (TRIAL ? "<p>" + esc(trialN(trn("A {n} napos próba alatt semmit nem fizet, bankkártyát sem kérünk.", TRIAL_DAYS))) + "</p>" : "")
        );
      },
    },
    {
      id: "benne",
      q: tr("Mi van benne?"),
      kw: ["mi van benne", "mit tartalmaz", "tartalmaz", "funkci", "modul", "mit kapok", "mit tud", "foglalas", "naptar", "csomag"],
      html: function () {
        var out = ALL_IN ? "<p>" + esc(tr("Amit most lát, az {art} {pkg} csomag. A csomagok egymásra épülnek:").replace("{art}", artOf(tr(ALL_IN.label))).replace("{pkg}", tr(ALL_IN.label)).replace(/\s+/g, " ")) + "</p>" : "";
        var prev = [];
        TIERS.forEach(function (t, i) {
          var add = (t.modules || []).filter(function (id) {
            var d = defOf(id);
            return d && prev.indexOf(id) < 0 && !d.spine;
          });
          out +=
            '<div class="cit-ask__tier"><p class="cit-ask__tierh"><b>' + esc(tr(t.label)) + "</b><span>" + ftm(idsPrice(t.modules)) + "</span></p><ul>" +
            (i ? '<li class="cit-ask__prev">' + esc(tr("Minden az előző csomagból ({pkg}), és:").replace("{pkg}", tr(TIERS[i - 1].label))) + "</li>" : "") +
            add.map(function (id) {
              return "<li>" + esc(tr(labelOf(id))) + "</li>";
            }).join("") +
            "</ul></div>";
          prev = prev.concat(t.modules || []);
        });
        return out;
      },
    },
    {
      id: "utana",
      q: tr("Mi lesz a próba után?"),
      kw: ["utana", "proba vege", "14 nap", "lejar", "letelik", "probaido", "ingyenes idoszak", "proba utan"],
      html: function () {
        if (!TRIAL) return "<p>" + esc(tr("Ehhez az oldalhoz most nem indítható ingyenes próba; a megrendelés után azonnal él.")) + "</p>";
        return (
          "<p>" + esc(tr("Ha ma elindítja, az oldal {date} végéig ingyen fut élesben.").replace("{date}", dayText(lastTrialDay()))) + " " +
          esc(tr("A vége előtt 3 nappal és 1 nappal SMS-ben és e-mailben küldünk egy fizetési linket: ott választ csomagot, és kártyával fizet.")) + "</p>" +
          "<p>" + esc(tr("Ha nem fizet, az oldal szünetel. Semmit nem terhelünk, nem jön számla, és nem kell lemondania. Az adatai megmaradnak, ha később mégis folytatná.")) + "</p>"
        );
      },
    },
    {
      id: "lemond",
      q: tr("Lemondható?"),
      kw: ["lemond", "felmond", "kotelez", "huseg", "szerzodes", "kilep", "megszuntet", "le lehet mondani"],
      html: function () {
        var min = DOM && Number(DOM.minCommitmentMonths) > 0 ? Math.round(Number(DOM.minCommitmentMonths)) : 0;
        return (
          "<p><b>" + esc(tr("Igen.")) + "</b> " + esc(tr("A kezelőfelületen az „Előfizetés lemondása” résznél mondhatja le. A lemondás a már kifizetett időszak végén lép életbe, addig az oldal változatlanul működik.")) + "</p>" +
          (min ? "<p>" + esc(tr("Ha általunk regisztrált saját domaint kér, arra {m} hónap vállalás vonatkozik; ezt a megrendelésnél külön látja.").replace("{m}", String(min))) + "</p>" : "") +
          (TRIAL ? "<p>" + esc(tr("A próba alatt nincs mit lemondani: ha nem fizet, az oldal magától szünetel.")) + "</p>" : "")
        );
      },
    },
    {
      id: "kik",
      q: tr("Kik Önök? Miért kaptam?"),
      kw: ["kik", "ki maguk", "kicsoda", "ceg", "adoszam", "honnan", "miert kaptam", "ki kuldte", "mi ez", "csalas", "atveres", "megbizhat", "valodi"],
      html: function () {
        var c = ASK && ASK.company;
        return (
          "<p>" + esc(tr("A Citoviso szállásoknak készít honlapot. Ezt a tervet senki nem rendelte meg Ön helyett: a térképen és a szállásportálokon nyilvánosan elérhető adatai alapján mi készítettük el, hogy lássa, hogyan nézne ki.")) + "</p>" +
          (c
            ? '<dl class="cit-ask__co"><dt>' + esc(tr("Szolgáltató")) + "</dt><dd>" + esc(c.name) + "</dd><dt>" + esc(tr("Cím")) + "</dt><dd>" + esc(c.address) +
              "</dd><dt>" + esc(tr("Nyilvántartási szám")) + "</dt><dd>" + esc(c.regNumber) + "</dd><dt>" + esc(tr("Adószám")) + "</dt><dd>" + esc(c.taxNumber) +
              "</dd><dt>" + esc(tr("E-mail")) + "</dt><dd>" + esc(c.email) + "</dd></dl>"
            : "") +
          '<p class="cit-ask__small">' + esc(tr("Mi soha nem kérünk jelszót vagy bankkártya-adatot SMS-ben vagy e-mailben.")) + "</p>"
        );
      },
    },
    {
      id: "nemkerem",
      q: tr("Mi történik, ha nem kérem?"),
      kw: ["ha nem kerem", "ha nem kell", "nem rendeltem", "nem rendelt", "kotelezettseg", "ha nem fizetek", "nem kerem"],
      html: function () {
        return (
          "<p><b>" + esc(tr("Semmi.")) + "</b> " + esc(tr("Nem kell lemondania, nem terhelünk, nem jön számla. A terv megnézése semmire nem kötelez.")) + "</p>" +
          "<p>" + esc(tr("Ha nem szeretne több üzenetet tőlünk, a lap alján a „Leiratkozás” linkkel jelezheti.")) + "</p>"
        );
      },
    },
    {
      id: "beallit",
      q: tr("Kell valamit beállítanom?"),
      kw: ["beallit", "szerkeszt", "modosit", "kep", "szoveg", "csere", "kicserel", "atir", "javit", "sajat foto", "mit kell tennem", "dolgom"],
      html: function () {
        return (
          "<p><b>" + esc(tr("Nem.")) + "</b> " + esc(tr("Az oldal úgy indul el, ahogy most látja, a saját címén. Nincs mit beállítania ahhoz, hogy működjön.")) + "</p>" +
          "<p>" + esc(tr("Ha később képet, szöveget vagy árat cserélne, azt a kezelőfelületen teheti meg, de ez nem feltétel. A vendégek érdeklődése a kezdetektől közvetlenül Önhöz érkezik.")) + "</p>"
        );
      },
    },
    {
      id: "telefon",
      q: tr("Felhívnának?"),
      hidden: true,
      kw: ["visszahiv", "hivjon", "hivjanak", "felhiv", "telefonal", "beszelni", "beszelhet", "hivhat"],
      html: function () {
        return "<p>" + esc(tr("Telefonos ügyintézés nincs, de nem is kell rá várnia: a leggyakoribb kérdésekre itt azonnal megkapja a választ. Ha a kérdése nincs a listában, írja be: rögzítjük, és a válaszaink bővülnek vele.")) + "</p>";
      },
    },
  ];
  function qaById(id) {
    for (var i = 0; i < QA.length; i++) if (QA[i].id === id) return QA[i];
    return null;
  }
  function askNorm(s) {
    return " " + String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim() + " ";
  }
  /** The best-matching ready answer's id (keyword table; a leading/trailing space = word edge), or null. */
  function matchQuestion(text) {
    var t = askNorm(text);
    var best = null;
    var bestScore = 0;
    QA.forEach(function (q) {
      var score = 0;
      q.kw.forEach(function (kw) {
        var key = (/^\s/.test(kw) ? " " : "") + askNorm(kw).trim() + (/\s$/.test(kw) ? " " : "");
        if (t.indexOf(key) >= 0) score++;
      });
      if (score > bestScore) {
        best = q.id;
        bestScore = score;
      }
    });
    return best;
  }
  var SMALLTALK = [
    { re: /^ (koszon|kosz|koszi|thx|thanks)/, a: tr("Szívesen! Ha más kérdése van, írja be nyugodtan.") },
    { re: /^ (szia|hello|helo|jo napot|udv|udvozlom|jo reggelt|jo estet) /, a: tr("Jó napot! Írja be a kérdését, vagy válasszon a fenti kérdések közül.") },
  ];
  // Mirrors src/replies/pageQuestion.ts URLISH (the server decides; this only spares a round trip).
  var URLISH = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(hu|com|net|org|eu|info|io|ru|de|at|sk|ro|co|me|ly|xyz|top|online|site|shop)\b|[^\s@]+@[^\s@]+\.[a-z]{2,}|(\+?\d[\d\s\-/().]{7,}\d))/i;

  function askCardHtml() {
    var small = smallestTier();
    var p = selPrice();
    var head = SEL.touched
      ? esc(tr("Az Ön választása:")) + " " + esc(selLabel()) + ' <button type="button" class="cit-ask__reset">' + esc(tr("Alaphelyzet")) + "</button>"
      : esc(tr("Ahogy most látja"));
    return (
      '<h2 class="cit-ask__lbl" id="cit-ask-h">' + head + "</h2>" +
      '<p class="cit-ask__price"><b class="cit-ask__big">' + esc(fmt(p)) + '</b><span class="cit-ask__per">' + esc(tr("/ hó")) + "</span></p>" +
      (OFFER_PCT ? '<p class="cit-ask__first">' + esc(tr("Az első díj:")) + " <b>" + esc(fmt(offerPrice(p))) + "</b> (−" + OFFER_PCT + "%)</p>" : "") +
      '<p class="cit-ask__min">' +
      esc(SEL.touched ? tr("A csomag a próbába és a fizetési linkbe is így megy.") : small ? tr("A legkisebb csomag havi {price}.").replace("{price}", fmt(idsPrice(small.modules))) : "") +
      "</p>" +
      '<ul class="cit-ask__facts">' +
      (TRIAL ? "<li>" + I.okc + "<span>" + esc(trialN(trn("{n} napig ingyen fut élesben, bankkártya nélkül", TRIAL_DAYS))) + "</span></li>" : "") +
      "<li>" + I.okc + "<span>" + esc(tr("Nincs beállítási díj, nincs külön tárhelydíj")) + "</span></li>" +
      (TRIAL
        ? "<li>" + I.okc + "<span>" + esc(tr("A próba végén semmi nem terhelődik automatikusan")) + "</span></li>"
        : PRICING.annualFreeMonths > 0
          ? "<li>" + I.okc + "<span>" + esc(tr("Éves fizetésnél {m} hónap ingyen.").replace("{m}", String(PRICING.annualFreeMonths))) + "</span></li>"
          : "") +
      "</ul>" +
      (TRIAL
        ? '<button type="button" class="cit-ask__go" data-go="card"><span>' + esc(tr("Indítsa el")) + "</span><small>" + esc(trialN(trn("{n} nap ingyen · kártya nélkül", TRIAL_DAYS))) + "</small></button>" +
          // p-lap-vegleges: an EQUAL, framed second button (owner: „le ne vedd a rendelési lehetőséget”)
          '<button type="button" class="cit-ask__alt cit-ask__alt--eq" data-order="card">' + esc(tr("Megrendelem most")) +
          "<small>" + esc(tr("próba nélkül")) + "</small></button>"
        : '<button type="button" class="cit-ask__go" data-order="card"><span>' + esc(tr("Megrendelem")) + "</span><small>" + esc(tr("bankkártyával, a fizetés után azonnal él")) + "</small></button>") +
      '<button type="button" class="cit-ask__pk">' + esc(tr("Csomagok és modulok")) + I.chev + "</button>"
    );
  }
  function renderCard() {
    if (!askBox) return;
    askBox.querySelector(".cit-ask__card").innerHTML = askCardHtml();
    var open = askBox.querySelector("details[open][data-q='ar']");
    if (open) open.querySelector(".cit-ask__ans").innerHTML = answerHtml("ar");
    plapDecorateCard();
  }
  function answerHtml(id) {
    var q = qaById(id);
    return (
      q.html() +
      (TRIAL
        ? '<p class="cit-ask__then"><button type="button" class="cit-ask__go cit-ask__go--sm" data-go="ans-' + id + '">' + esc(tr("Indítsa el")) + "</button><span>" +
          esc(trialN(trn("{n} nap ingyen, kártya nélkül", TRIAL_DAYS))) + "</span></p>"
        : "")
    );
  }
  function askSectionHtml() {
    return (
      '<div class="cit-ask__in">' +
      '<div class="cit-ask__cardcol"><p class="cit-ask__kick">' + esc(tr("Az Ön honlapja")) + '</p><div class="cit-ask__card" aria-labelledby="cit-ask-h"></div></div>' +
      '<div class="cit-ask__faq" id="kerdes"><h2 class="cit-ask__h">' + esc(tr("Kérdése van?")) + "</h2>" +
      '<p class="cit-ask__sub">' + esc(tr("Azonnal válaszolunk, a terv adataiból és a mai árlistából.")) + "</p>" +
      '<div class="cit-ask__list">' +
      QA.filter(function (q) {
        return !q.hidden;
      }).map(function (q) {
        return '<details data-q="' + q.id + '"><summary>' + esc(q.q) + '</summary><div class="cit-ask__ans"></div></details>';
      }).join("") +
      "</div>" +
      '<form class="cit-ask__form" autocomplete="off" novalidate><label class="cit-ask__sr" for="cit-ask-in">' + esc(tr("Saját kérdés")) + "</label>" +
      '<input id="cit-ask-in" maxlength="' + (ASK_LIMITS.maxLen + 50) + '" placeholder="' + esc(tr("Más kérdése van? Írja be…")) + '">' +
      '<button type="submit">' + esc(tr("Kérdezem")) + "</button></form>" +
      '<p class="cit-ask__meta"><span class="cit-ask__hint" aria-live="polite"></span><span class="cit-ask__cnt"></span></p>' +
      '<div class="cit-ask__res" aria-live="polite"></div>' +
      "</div></div>"
    );
  }
  function openQ(id, via) {
    var d = askBox && askBox.querySelector('details[data-q="' + id + '"]');
    if (!d) return;
    d.setAttribute("data-via", via || "faq");
    d.open = true;
    setTimeout(function () {
      try {
        d.scrollIntoView({ block: "nearest", behavior: "smooth" });
      } catch (e) {
        d.scrollIntoView();
      }
    }, 30);
  }
  function topChips() {
    return ["ar", "koltseg", "utana"]
      .map(function (id) {
        return '<button type="button" class="cit-ask__chip" data-chip="' + id + '">' + esc(qaById(id).q) + "</button>";
      })
      .join("");
  }

  function mountAsk() {
    if (!ASK_ON || askBox) return;
    askBox = el('<section class="cit-ask" id="ar" aria-label="' + esc(tr("Árak és kérdések")) + '"></section>');
    askBox.innerHTML = askSectionHtml();
    // p-lap-vegleges (ADR-0453, supersedes kerdes-inditas ①'s „after the hero”): the block comes
    // AFTER the whole plan, in the Citoviso end block, and the floating bar replaces the pills.
    plapMount();
    renderCard();
    var list = askBox.querySelector(".cit-ask__list");
    list.querySelectorAll("details").forEach(function (d) {
      d.addEventListener("toggle", function () {
        if (!d.open) return;
        var id = d.getAttribute("data-q");
        d.querySelector(".cit-ask__ans").innerHTML = answerHtml(id);
        track("ask_q", { q: id, via: d.getAttribute("data-via") || "faq" });
        d.removeAttribute("data-via");
        list.querySelectorAll("details").forEach(function (o) {
          if (o !== d) o.open = false;
        });
      });
    });
    askBox.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target.closest("button") : null;
      if (!t || !askBox.contains(t)) return;
      if (t.hasAttribute("data-go")) openLaunch(t.getAttribute("data-go"));
      else if (t.hasAttribute("data-order")) openOrder("card");
      else if (t.classList.contains("cit-ask__pk")) openPkg("card");
      else if (t.classList.contains("cit-ask__reset")) {
        SEL.touched = false;
        SEL.modules = ALL_IN ? ALL_IN.modules.slice() : [];
        track("pkg_reset", {});
        renderCard();
      } else if (t.hasAttribute("data-chip")) openQ(t.getAttribute("data-chip"), "chip");
    });
    wireAskField();
    // The pill pair steps aside while the card itself is on screen (its own button is the way).
    if (typeof IntersectionObserver === "function") {
      try {
        var cardIo = new IntersectionObserver(
          function (en) {
            var on = en[0] && en[0].isIntersecting;
            document.documentElement.classList.toggle("cit-ask-cardon", !!on);
            if (on) sectionSeen("ar", SEC_TAIL + 3);
          },
          { threshold: 0.35 },
        );
        cardIo.observe(askBox.querySelector(".cit-ask__card"));
      } catch (e) {
        /* the pills simply stay */
      }
    }
    // Deep links: ?k=<category> opens that ready answer (the owner-approved reply links here),
    // #inditas opens the one-click start, #ar / #kerdes are plain anchors.
    var k = PAGE_QS ? PAGE_QS.get("k") : null;
    var hash = String(window.location.hash || "");
    if (k && qaById(k) && !qaById(k).hidden) setTimeout(function () {
      openQ(k, "link");
    }, 60);
    else if (hash === "#ar" || hash === "#kerdes") setTimeout(function () {
      var tgt = document.getElementById(hash.slice(1));
      if (tgt) tgt.scrollIntoView();
    }, 60);
    if (hash === "#inditas") setTimeout(function () {
      openLaunch("link");
    }, 0);
    window.addEventListener("hashchange", function () {
      if (window.location.hash === "#inditas") openLaunch("link");
    });
  }

  // ── the ONE free-question field ──
  function wireAskField() {
    var form = askBox.querySelector(".cit-ask__form");
    var inp = form.querySelector("input");
    var btn = form.querySelector("button");
    var hint = askBox.querySelector(".cit-ask__hint");
    var cnt = askBox.querySelector(".cit-ask__cnt");
    var res = askBox.querySelector(".cit-ask__res");
    var lastAt = 0;
    var lastNorm = "";
    var dayCount = 0;
    var sending = false;
    var closed = false; // the day / IP ceiling: the field stays shut, the ready answers work
    function updCnt() {
      var n = inp.value.trim().length;
      cnt.textContent = n ? n + " / " + ASK_LIMITS.maxLen : "";
      cnt.classList.toggle("cit-ask__over", n > ASK_LIMITS.maxLen);
    }
    function say(html) {
      res.innerHTML = '<div class="cit-ask__say">' + html + "</div>";
    }
    function lockFor(sec) {
      inp.disabled = true;
      btn.disabled = true;
      var left = sec;
      hint.textContent = trn("Egy pillanat… {n} mp", String(left)).replace("{n}", String(left));
      var iv = setInterval(function () {
        left--;
        if (left <= 0) {
          clearInterval(iv);
          if (closed) return;
          inp.disabled = false;
          btn.disabled = false;
          hint.textContent = "";
          inp.focus({ preventScroll: true });
        } else if (!closed) hint.textContent = trn("Egy pillanat… {n} mp", String(left)).replace("{n}", String(left));
      }, 1000);
    }
    function closeForDay(msg) {
      closed = true;
      hint.textContent = "";
      say(esc(msg));
      inp.disabled = true;
      btn.disabled = true;
      inp.placeholder = tr("Mára lezárva — válasszon a fenti kérdések közül");
    }
    function post(text, cat) {
      if (!ASK.url) return Promise.resolve(null);
      return fetch(ASK.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: text, category: cat, viewId: VIEW_ID }),
      })
        .then(function (r) {
          return r.json().catch(function () {
            return null;
          });
        })
        .catch(function () {
          return null;
        });
    }
    function blocked(code, wait) {
      track("ask_blocked", { code: code });
      if (code === "long") {
        hint.textContent = trn("Legfeljebb {n} karakter. Írja meg röviden, mire kíváncsi.", String(ASK_LIMITS.maxLen)).replace("{n}", String(ASK_LIMITS.maxLen));
        cnt.classList.add("cit-ask__over");
      } else if (code === "gap") lockFor(wait || ASK_LIMITS.minGapSec);
      else if (code === "dup") {
        hint.textContent = tr("Erre az imént válaszoltunk, fent nyitva látja.");
        inp.value = "";
        updCnt();
      } else if (code === "link") {
        say(esc(tr("Biztonsági okból linket, e-mail-címet vagy telefonszámot nem fogadunk a kérdésben. Írja meg szavakkal, mire kíváncsi.")));
      } else if (code === "day") {
        closeForDay(trn("Mára elérte a {n} kérdést. A fenti kérdésekre továbbra is azonnal válaszolunk, holnap újra írhat.", String(ASK_LIMITS.perDay)).replace("{n}", String(ASK_LIMITS.perDay)));
      } else if (code === "ip") {
        closeForDay(tr("Most túl sok kérdés érkezik erről a hálózatról. A fenti kérdésekre addig is válaszolunk, később újra írhat."));
      }
    }
    function send() {
      if (sending) return;
      var text = inp.value.replace(/\s+/g, " ").trim();
      hint.textContent = "";
      if (!text) return inp.focus();
      if (text.length > ASK_LIMITS.maxLen) return blocked("long");
      if (dayCount >= ASK_LIMITS.perDay) return blocked("day");
      var ago = (Date.now() - lastAt) / 1000;
      if (lastAt && ago < ASK_LIMITS.minGapSec) return blocked("gap", Math.ceil(ASK_LIMITS.minGapSec - ago));
      var n = askNorm(text);
      if (n === lastNorm) return blocked("dup");
      if (URLISH.test(text)) return blocked("link");
      var small = null;
      SMALLTALK.forEach(function (s) {
        if (!small && s.re.test(n)) small = s.a;
      });
      var cat = small ? "smalltalk" : matchQuestion(text);
      lastAt = Date.now();
      lastNorm = n;
      dayCount++;
      sending = true;
      inp.value = "";
      updCnt();
      track("ask_free", { q: cat || null });
      // A matched answer shows at once; the server call only stores it (and enforces the limits).
      if (cat && cat !== "smalltalk") {
        res.innerHTML = '<p class="cit-ask__echo">„' + esc(text) + "”</p>";
        openQ(cat, "text");
      } else if (small) say(esc(small));
      post(text, cat).then(function (j) {
        sending = false;
        if (j && j.ok === false && j.error) {
          if (j.error === "gap" || j.error === "day" || j.error === "ip" || j.error === "dup" || j.error === "long" || j.error === "link") blocked(j.error, j.wait);
          return;
        }
        if (cat) return;
        if (j && j.ok && j.capped) {
          say(esc(tr("Erre most nem tudunk pontos választ adni. Ma már több kérdést rögzítettünk Öntől, ezt nem tudjuk felvenni. A leggyakoribb kérdések:")) + '<span class="cit-ask__chips">' + topChips() + "</span>");
        } else {
          say(
            "<b>" + esc(tr("Erre most nem tudunk pontos választ adni.")) + "</b> " +
              esc(tr("Rögzítettük a kérdését, és a válaszaink bővülnek vele. Addig ezek segíthetnek:")) +
              '<span class="cit-ask__chips">' + topChips() + "</span>",
          );
        }
      });
      lockFor(ASK_LIMITS.minGapSec);
    }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      send();
    });
    inp.addEventListener("input", function () {
      updCnt();
      if (!cnt.classList.contains("cit-ask__over")) hint.textContent = "";
    });
    updCnt();
  }

  // ── „Csomagok és modulok” — the separate sheet (T2) ──
  var pkgScrim = null;
  var pkgSheet = null;
  var pkgTune = false;
  function pkgModules() {
    // Every module some package carries, grouped by the smallest package that has it.
    var seen = {};
    var out = [];
    TIERS.forEach(function (t, i) {
      (t.modules || []).forEach(function (id) {
        var d = defOf(id);
        if (!d || seen[id]) return;
        seen[id] = true;
        out.push({ d: d, tier: i, lock: i === 0 || !!d.spine });
      });
    });
    return out;
  }
  function pkgTot() {
    return '<p class="cit-ask__tot"><span>' + esc(selLabel()) + "</span><b>" + ftm(selPrice()) + "</b></p>";
  }
  function pkgHtml(msg) {
    var cur = SEL.touched ? selTier() : ALL_IN ? ALL_IN.id : null;
    var prev = [];
    var cards = TIERS.map(function (t, i) {
      var add = (t.modules || []).filter(function (id) {
        var d = defOf(id);
        return d && prev.indexOf(id) < 0 && !d.spine;
      });
      prev = prev.concat(t.modules || []);
      return (
        '<button type="button" class="cit-ask__tcard" data-tier="' + esc(t.id) + '" aria-pressed="' + (cur === t.id) + '">' +
        '<span class="cit-ask__th"><b>' + esc(tr(t.label)) + "</b><span>" + ftm(idsPrice(t.modules)) + "</span></span>" +
        (ALL_IN && t.id === ALL_IN.id ? '<em class="cit-ask__badge">' + esc(tr("Ahogy most látja")) + "</em>" : "") +
        "<ul>" + (i ? '<li class="cit-ask__prev">' + esc(tr("Minden az előző csomagból ({pkg}), és:").replace("{pkg}", tr(TIERS[i - 1].label))) + "</li>" : "") +
        add.map(function (id) {
          return "<li>" + esc(tr(labelOf(id))) + "</li>";
        }).join("") +
        "</ul></button>"
      );
    }).join("");
    var mods = "";
    if (pkgTune) {
      var last = -1;
      mods = '<ul class="cit-ask__mods">';
      pkgModules().forEach(function (x) {
        if (x.tier !== last) {
          last = x.tier;
          mods += '<li class="cit-ask__grp">' + esc(x.tier === 0 ? tr("{pkg} — mindig benne").replace("{pkg}", tr(TIERS[0].label)) : tr("{pkg} csomagban").replace("{pkg}", tr(TIERS[x.tier].label))) + "</li>";
        }
        var on = SEL.modules.indexOf(x.d.id) >= 0;
        mods +=
          '<li class="' + (x.lock ? "cit-ask__lock" : "") + '"><label><input type="checkbox" data-mod="' + esc(x.d.id) + '"' + (on || x.lock ? " checked" : "") + (x.lock ? " disabled" : "") + ">" +
          "<span>" + esc(tr(x.d.label)) + '</span><span class="cit-ask__pr">' + (priceOf(x.d.id) ? "+" + esc(fmt(priceOf(x.d.id))) : esc(tr("benne"))) + "</span></label></li>";
      });
      mods += '</ul><p class="cit-ask__dep" aria-live="polite">' + esc(msg || "") + "</p>";
    }
    return (
      '<button class="cit-cfg-tx" type="button" data-pk="close" aria-label="' + esc(tr("Bezárás")) + '">' + I.x + "</button>" +
      '<div class="cit-cfg-tbody"><h3 class="cit-ask__sh" id="cit-ask-pkh">' + esc(tr("Csomagok és modulok")) + "</h3>" +
      '<p class="cit-ask__ss">' + esc(tr("Nem kötelező. Ha nem választ, a próba úgy indul, ahogy most látja, és csomagot a fizetési linken választ.")) + "</p>" +
      '<div class="cit-ask__tcards">' + cards + "</div>" +
      '<button type="button" class="cit-ask__tune" data-pk="tune" aria-expanded="' + pkgTune + '">' + esc(pkgTune ? tr("Modulok elrejtése") : tr("Testre szabom modulonként")) + "</button>" +
      mods + pkgTot() +
      '<div class="cit-ask__acts"><button type="button" class="cit-ask__ghost" data-pk="close">' + esc(tr("Kész, vissza")) + "</button>" +
      (TRIAL
        ? '<button type="button" class="cit-ask__go" data-pk="go"><span>' + esc(tr("Indítsa el ezzel")) + "</span><small>" + esc(trialN(trn("{n} nap ingyen · kártya nélkül", TRIAL_DAYS))) + "</small></button>"
        : '<button type="button" class="cit-ask__go" data-pk="order"><span>' + esc(tr("Megrendelem ezzel")) + "</span></button>") +
      "</div></div>"
    );
  }
  function drawPkg(msg) {
    pkgSheet.innerHTML = pkgHtml(msg);
    renderCard();
  }
  function closePkg() {
    if (!pkgSheet || pkgSheet.hidden) return;
    pkgSheet.hidden = true;
    pkgScrim.hidden = true;
    document.documentElement.classList.remove("cit-ask-pkopen");
  }
  function openPkg(via) {
    if (!pkgSheet) {
      pkgScrim = el('<div class="cit-cfg-tscrim cit-ask-pkscrim" hidden></div>');
      pkgSheet = el('<div class="cit-cfg-tsheet cit-ask-pk" role="dialog" aria-modal="true" aria-labelledby="cit-ask-pkh" hidden></div>');
      document.body.appendChild(pkgScrim);
      document.body.appendChild(pkgSheet);
      pkgScrim.addEventListener("click", closePkg);
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") closePkg();
      });
      pkgSheet.addEventListener("click", function (e) {
        var b = e.target.closest ? e.target.closest("button") : null;
        if (!b) return;
        var tier = b.getAttribute("data-tier");
        var act = b.getAttribute("data-pk");
        if (tier) {
          var t = tierById(tier);
          SEL.modules = depClosure((t.modules || []).slice());
          SEL.touched = true;
          track("pkg_tier", { tier: tier });
          drawPkg("");
        } else if (act === "tune") {
          pkgTune = !pkgTune;
          drawPkg("");
        } else if (act === "close") closePkg();
        else if (act === "go") {
          closePkg();
          openLaunch("pkg");
        } else if (act === "order") {
          closePkg();
          openOrder("pkg");
        }
      });
      pkgSheet.addEventListener("change", function (e) {
        var cb = e.target;
        if (!cb || !cb.hasAttribute || !cb.hasAttribute("data-mod")) return;
        var id = cb.getAttribute("data-mod");
        var mods = SEL.modules.slice();
        var msg = "";
        if (cb.checked) {
          if (mods.indexOf(id) < 0) mods.push(id);
          var closed = depClosure(mods);
          var added = closed.filter(function (x) {
            return mods.indexOf(x) < 0;
          });
          if (added.length) {
            msg = (whyOf(id, added[0]) || tr("Ehhez kell: {mods}. Bekapcsoltuk.")).replace(
              "{mods}",
              added.map(function (x) {
                return tr(labelOf(x));
              }).join(", "),
            );
          }
          mods = closed;
        } else {
          mods = mods.filter(function (x) {
            return x !== id;
          });
          // What needs it goes too (never a set the checkout would refuse), said aloud.
          var gone = [];
          for (var g = 0; g <= MODULES.length; g++) {
            var set = setOf(mods);
            var drop = mods.filter(function (x) {
              return !supersededIn(x, set) && (REQ[x] || []).some(function (r) {
                return mods.indexOf(r.id) < 0;
              });
            });
            if (!drop.length) break;
            gone = gone.concat(drop);
            mods = mods.filter(function (x) {
              return drop.indexOf(x) < 0;
            });
          }
          if (gone.length)
            msg = tr("Nélküle ez sem működik, ezért ezt is kikapcsoltuk: {mods}.").replace(
              "{mods}",
              gone.map(function (x) {
                return tr(labelOf(x));
              }).join(", "),
            );
        }
        SEL.modules = mods;
        SEL.touched = true;
        track("pkg_module", { id: id, on: !!cb.checked });
        drawPkg(msg);
      });
    }
    drawPkg("");
    pkgScrim.hidden = false;
    pkgSheet.hidden = false;
    pkgSheet.scrollTop = 0;
    document.documentElement.classList.add("cit-ask-pkopen");
    track("pkg_open", { via: via || "card" });
    var f = pkgSheet.querySelector(".cit-ask__tcard[aria-pressed='true']") || pkgSheet.querySelector(".cit-ask__tcard");
    if (f) f.focus({ preventScroll: true });
  }

  // ── the pill pair's new roles (frozen plan ⑨): left „Mennyibe kerül?” → the card,
  // right „Indítsa el” → the one-click start. Without a trial the order pill stays as it was.
  if (ASK_ON && trialPill) {
    var lLbl = launch.querySelector(".cit-cfg-launch__lbl");
    if (lLbl) {
      lLbl.innerHTML = esc(tr("Mennyibe kerül?")) + (launchFromText ? '<small class="cit-cfg-launch__from">' + esc(launchFromText) + "</small>" : "");
    }
    var lTag = launch.querySelector(".cit-cfg-launch__tag");
    if (lTag) lTag.parentNode.removeChild(lTag);
    launch.setAttribute("aria-label", tr("Mennyibe kerül?") + (launchFromText ? " — " + launchFromText : ""));
    launch.classList.add("cit-cfg-launch--ask");
    document.documentElement.classList.add("cit-ask-page");
    var tLbl = trialPill.querySelector(".cit-cfg-launch__lbl");
    tLbl.innerHTML = esc(trialN(trn("Kipróbálom {n} napig ingyen", TRIAL_DAYS)));
    trialPill.setAttribute("aria-label", trialN(trn("Indítsa el az oldalát: {n} napig ingyen, bankkártya nélkül", TRIAL_DAYS)));
  }
  /** The left pill on the ask page: to the card, not the panel (the card holds the order entry). */
  function toPriceCard() {
    var c = askBox && askBox.querySelector(".cit-ask__card");
    if (!c) return open("pill");
    track("price_open", { via: "pill" });
    try {
      askBox.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      askBox.scrollIntoView();
    }
  }


  // ── p-lap-vegleges (ADR-0453, frozen plan assets/design-refs/prospect-page/p-lap-vegleges/) ──
  // The cold lead page (ASK_ON): the plan runs through UNDISTURBED; the price card + „Kérdése
  // van?” come AFTER the whole plan behind an „A honlap-terv vége” seam, in a light Citoviso
  // block; a floating bar („Kérdése van?” · „Megrendelem” · „Indítsa el · N. terv”) replaces the
  // pill pair and appears only once the hero has left the screen. A multi-plan link gets plan
  // preview cards in three places:
  //   · the end block — a click on ANOTHER plan loads that plan at the TOP (owner, 2026-11-16),
  //     so there the picked plan is always the one on screen;
  //   · the launch sheet and the order panel — the card picks IN PLACE (no reload); when the
  //     pick differs from the plan on screen one line says so, „Megnézem” loads it.
  // The trial and the order POST carry the picked plan (`plan`); the server takes it from the
  // request, checked against the link's own plan set (server.ts, ADR-0449's routes).
  /** The picked plan: the explicit pick, else the plan on screen. */
  function pickN() {
    return PICK.sel || PICK.plan;
  }
  function storePick(n) {
    PICK.sel = n;
    try {
      window.sessionStorage.setItem(PICK_KEY, String(n));
    } catch (e) {
      /* the pick lives for this page only */
    }
  }
  /** What the POST carries: the picked plan's number, or nothing on a single-plan page. */
  function pickBody() {
    return PLANS ? pickN() : undefined;
  }
  function planLbl(n) {
    return trn("{n}. terv", String(n)).replace("{n}", String(n));
  }
  /** Hungarian article before an ordinal numeral (az 1., a 2.); other languages: none. */
  function numArt(n) {
    var lang = (document.documentElement.lang || "hu").slice(0, 2);
    if (lang !== "hu") return "";
    return n === 1 || n === 5 ? "az" : "a";
  }
  function squash(s) {
    return String(s).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
  }
  function planGo(n, fromEnd) {
    var p = planOf(n);
    if (!p) return;
    if (fromEnd) storePick(n);
    track("plan_view_click", { plan: n, from: fromEnd ? "end" : "mismatch" });
    window.location.href = p.href;
  }
  var EYE =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>';
  var TICK =
    '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function thumbHtml(n) {
    var p = planOf(n);
    return p && p.thumb
      ? '<img alt="" loading="lazy" src="' + esc(p.thumb) + '">'
      : '<span class="cit-pk-noimg">' + esc(planLbl(n)) + "</span>";
  }
  function mismatchHtml() {
    var s = pickN();
    if (s === PICK.plan) return "";
    return (
      '<div class="cit-pk-mm" role="status"><span>' +
      esc(
        squash(
          tr("A lapon most {art} {n}. tervet látja, de {art2} {m}. terv van kiválasztva.")
            .replace("{art}", numArt(PICK.plan))
            .replace("{n}", String(PICK.plan))
            .replace("{art2}", numArt(s))
            .replace("{m}", String(s)),
        ),
      ) +
      '</span><button type="button" data-pk-view="' + s + '">' + EYE + esc(tr("Megnézem")) + "</button></div>"
    );
  }
  function cardsHtml(scope) {
    var s = pickN();
    var h = '<div class="cit-pk-cards" role="radiogroup" aria-label="' + esc(tr("Melyik terv legyen?")) + '">';
    PLANS.list.forEach(function (p) {
      var n = Number(p.n);
      var cur = n === PICK.plan;
      h +=
        '<div class="cit-pk-cw"><button type="button" class="cit-pk-card" role="radio" aria-checked="' + (n === s) +
        '" data-pk-pick="' + n + '" data-pk-scope="' + scope + '">' +
        '<span class="cit-pk-img">' + thumbHtml(n) + "</span>" +
        '<span class="cit-pk-badge">' + TICK + esc(tr("Kiválasztva")) + "</span>" +
        '<span class="cit-pk-meta"><span class="cit-pk-radio">' + TICK + "</span><b>" + esc(planLbl(n)) + "</b>" +
        "<em>" + (cur ? esc(tr("ezt nézi")) : "") + "</em></span></button>" +
        (cur
          ? '<span class="cit-pk-view cit-pk-view--cur">' + esc(tr("a lapon most ez látható")) + "</span>"
          : '<button type="button" class="cit-pk-view" data-pk-view="' + n + '"' + (scope === "end" ? ' data-pk-end="1"' : "") + ">" +
            EYE + esc(scope === "end" ? tr("Megnézem teljes méretben") : tr("Megnézem")) + "</button>") +
        "</div>";
    });
    return h + "</div>";
  }
  var pend = null; // the Citoviso end block
  var pbar = null; // the floating bar
  function presetOnName() {
    var on = panel.querySelector(".cit-cfg-preset--on");
    var id = on ? on.getAttribute("data-preset") : null;
    var p = PRESETS.filter(function (x) {
      return x.id === id;
    })[0];
    return p ? tr(p.label) : tr("Egyedi");
  }
  /** Every place that names the picked plan. */
  function plapRender() {
    var s = pickN();
    if (PLANS) {
      var ep = pend && pend.querySelector(".cit-pk-endcards");
      if (ep) ep.innerHTML = cardsHtml("end");
      var tp = tSheet && tSheet.querySelector(".cit-pk-tpick");
      if (tp) tp.innerHTML = '<p class="cit-pk-q">' + esc(tr("Melyik tervvel induljon?")) + "</p>" + mismatchHtml() + cardsHtml("trial");
      var op = panel.querySelector(".cit-pk-opick");
      if (op) op.innerHTML = '<p class="cit-pk-q">' + esc(tr("1. Melyik tervet rendeli meg?")) + "</p>" + mismatchHtml() + cardsHtml("order");
      var cp = askBox && askBox.querySelector(".cit-pk-cardplan");
      if (cp) {
        cp.querySelector(".cit-pk-cpimg").innerHTML = thumbHtml(s);
        cp.querySelector("b").textContent = planLbl(s);
      }
      plapSyncOrder();
    }
    var go = askBox && askBox.querySelector(".cit-ask__card .cit-ask__go[data-go] small");
    if (go) go.textContent = (PLANS ? planLbl(s) + " · " : "") + trialN(trn("{n} nap ingyen · kártya nélkül", TRIAL_DAYS));
    var ts = tSheet && tSheet.querySelector(".cit-cfg-tsmall");
    if (ts) ts.textContent = (PLANS ? planLbl(s) + " · " : "") + trialN(trn("{n} nap ingyen · kártya nélkül", TRIAL_DAYS));
    var alt = askBox && askBox.querySelector(".cit-ask__card .cit-ask__alt small");
    if (alt) alt.textContent = (PLANS ? planLbl(s) + " · " : "") + tr("próba nélkül");
    var bg = pbar && pbar.querySelector('[data-pbar="go"]');
    if (bg) {
      // Owner 2026-12-09: „Indítsa el” said nothing about WHAT starts — the button names the free trial itself.
      bg.innerHTML = esc(trialN(trn("Kipróbálom {n} napig ingyen", TRIAL_DAYS))) + (PLANS ? "<small>" + esc(planLbl(s)) + "</small>" : "");
    }
  }
  function plapSyncOrder() {
    if (!PLANS) return;
    var s = pickN();
    var sum = panel.querySelector(".cit-pk-osum");
    if (sum) {
      var k = s + "|" + presetOnName();
      if (sum.getAttribute("data-k") !== k) {
        sum.setAttribute("data-k", k);
        sum.innerHTML = '<span class="cit-pk-osimg">' + thumbHtml(s) + "</span><span>" + esc(tr("Ezt rendeli meg:")) + " <b>" + esc(planLbl(s) + " · " + presetOnName()) + "</b></span>";
      }
    }
    var line = panel.querySelector(".cit-pk-oline span:last-child");
    if (line) line.textContent = planLbl(s);
  }
  var pkToastT = 0;
  function pkToast(msg) {
    var t = document.querySelector(".cit-pk-toast");
    if (!t) {
      t = el('<div class="cit-pk-toast" role="status" aria-live="polite"></div>');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("cit-pk-toast--on");
    clearTimeout(pkToastT);
    pkToastT = setTimeout(function () {
      t.classList.remove("cit-pk-toast--on");
    }, 2200);
  }
  /** Clicks on any plan card / „Megnézem” / „Csere”, wherever they sit (end block, sheet, panel, card). */
  function plapClick(e) {
    var t = e.target && e.target.closest ? e.target.closest("[data-pk-pick],[data-pk-view],[data-pk-tocards]") : null;
    if (!t) return;
    if (t.hasAttribute("data-pk-tocards")) {
      var pk = pend && pend.querySelector(".cit-pk-pick");
      if (pk) {
        try {
          pk.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (er) {
          pk.scrollIntoView();
        }
      }
      return;
    }
    if (t.hasAttribute("data-pk-view")) {
      planGo(Number(t.getAttribute("data-pk-view")), t.hasAttribute("data-pk-end"));
      return;
    }
    var n = Number(t.getAttribute("data-pk-pick"));
    var scope = t.getAttribute("data-pk-scope");
    if (scope === "end" && n !== PICK.plan) {
      planGo(n, true);
      return;
    }
    if (n === pickN() && PICK.sel) return;
    storePick(n);
    track("plan_pick", { plan: n, where: scope });
    plapRender();
    pkToast(squash(tr("Kiválasztva: {art} {n}. terv").replace("{art}", numArt(n)).replace("{n}", String(n))));
  }
  /** The price card's top row: the picked plan + „Csere” (to the cards). Re-added on every card render. */
  function plapDecorateCard() {
    if (!askBox) return;
    var card = askBox.querySelector(".cit-ask__card");
    if (PLANS && !card.querySelector(".cit-pk-cardplan")) {
      card.insertBefore(
        el(
          '<div class="cit-pk-cardplan"><span class="cit-pk-cpimg"></span><span class="cit-pk-cptx">' + esc(tr("Az Ön választása")) +
            '<b></b></span><button type="button" data-pk-tocards>' + esc(tr("Csere")) + "</button></div>",
        ),
        card.firstChild,
      );
    }
    plapRender();
  }

  /** The plan's own fixed / sticky chrome — measured, never a template class list. */
  var asideMarked = [];
  function markAside() {
    asideMarked.forEach(function (n) {
      n.removeAttribute("data-cit-aside");
    });
    asideMarked = [];
    var nodes = document.querySelectorAll("body > *, body > * > *, body > * > * > *, body > * > * > * > *");
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n === pend || n === pbar || (pend && pend.contains(n)) || (pbar && pbar.contains(n))) continue;
      if (n.id === "cit-consent" || n.closest("#cit-consent") || n.id === "cit-plans") continue;
      if (n.closest('[class*="cit-cfg"]') && !n.closest(".cit-cfg-editstrip")) continue; // our sheets/panel/survey
      if (/^(SCRIPT|STYLE|LINK|META|TEMPLATE)$/.test(n.tagName)) continue;
      var cs = getComputedStyle(n);
      if (cs.position !== "fixed" && cs.position !== "sticky") continue;
      if (cs.display === "none") continue;
      n.setAttribute("data-cit-aside", "");
      asideMarked.push(n);
    }
  }
  function plapOverlayOpen() {
    var h = document.documentElement.classList;
    return h.contains("cit-cfg-is-open") || h.contains("cit-ask-pkopen") || !!(tSheet && !tSheet.hidden);
  }
  var heroEl = null;
  var endOn = false;
  var inEnd = false;
  function plapSync() {
    if (!pend) return;
    var vh = window.innerHeight;
    var nowIn = pend.getBoundingClientRect().top < vh * 0.5;
    if (nowIn !== inEnd) {
      inEnd = nowIn;
      if (inEnd) markAside();
      document.documentElement.classList.toggle("cit-pend-in", inEnd);
    }
    if (!pbar) return;
    var hb = heroEl ? heroEl.getBoundingClientRect().bottom : 0;
    var want = !endOn && !inEnd && !plapOverlayOpen() && hb < vh * 0.35;
    var off = consentH();
    if (want) {
      var top = fixedBottomTop();
      off = Math.max(off, vh - top);
    }
    pbar.style.bottom = Math.max(0, Math.round(off)) + "px";
    var was = !pbar.classList.contains("cit-pbar--off");
    pbar.classList.toggle("cit-pbar--off", !want);
    if (want) escBarShown();
    // the survey bar steps around the bar's buttons (blockingRects sees them): re-place it on a change
    if (was !== want && placeFbHook) setTimeout(placeFbHook, 320);
    pbar.setAttribute("aria-hidden", want ? "false" : "true");
    pbar.querySelectorAll("button").forEach(function (b) {
      b.tabIndex = want ? 0 : -1;
    });
  }
  var plapQueued = 0;
  function plapSchedule() {
    if (plapQueued) return;
    plapQueued = setTimeout(function () {
      plapQueued = 0;
      plapSync();
    }, 60);
  }
  /** Moves the price card + questions behind the plan and wraps them in the Citoviso block. */
  function plapMountEnd() {
    var name = (CFG.product && CFG.product.name) || "";
    var count = PLANS ? PLANS.list.length : 1;
    var sub = PLANS
      ? squash(
          (count >= 3 ? tr("Mindhárom {art} {name} adataiból és képeiből készült.") : tr("Mindkettő {art} {name} adataiból és képeiből készült."))
            .replace("{art}", artOf(name))
            .replace("{name}", name),
        ) +
        " " + tr("Egy másik tervre kattintva betöltjük, a lap tetejétől.") +
        (PLANS.samePrice ? " " + tr("Az ár ugyanaz, és később is cserélheti.") : " " + tr("Később is cserélheti."))
      : "";
    pend = el(
      '<section class="cit-pend" aria-label="' + esc(tr("Citoviso — ár, kérdések és indítás")) + '">' +
        '<div class="cit-pend__seam">' + esc(tr("A honlap-terv vége")) + "</div>" +
        '<div class="cit-pend__head"><span class="cit-pend__logo">citoviso<i></i></span><p>' +
        esc(tr("Ez már nem a honlap része — a Citoviso ajánlata.")) + "</p>" +
        // ADR-0563: the partners' measured Google rank (+ the dated AI sentence), translated on the server.
        (CFG.proof ? '<p class="cit-pend__proof">' + esc(CFG.proof) + "</p>" : "") +
        "</div>" +
        (PLANS
          ? '<div class="cit-pk-pick" id="cit-tervek"><h2>' + esc(tr("Melyik terv legyen?")) + '</h2><p class="cit-pk-sub">' + esc(sub) +
            '</p><div class="cit-pk-endcards"></div></div>'
          : "") +
        "</section>",
    );
    // After the WHOLE plan: right before the configurator's manifest (injected at the end of the
    // plan's body), so the framing footer appended after it stays the page's last word.
    var mf = document.querySelector("body > script[data-cit-configurator]");
    if (mf) document.body.insertBefore(pend, mf);
    else document.body.appendChild(pend);
    pend.appendChild(askBox);
  }
  function plapMountBar() {
    pbar = el(
      '<div class="cit-pbar cit-pbar--off" role="region" aria-label="' + esc(tr("Indítás és megrendelés")) + '"><div class="cit-pbar__in">' +
        '<span class="cit-pbar__txt">' + esc(tr("Tetszik a terv?")) + "</span>" +
        // ADR-0605: the „Mit kap?” offer video takes this place once cit-offer-video.js accepts the page
        (CFG.offerVideo ? '<button type="button" class="cit-pbar__vid" data-pbar="vid" hidden></button>' : "") +
        '<button type="button" class="cit-pbar__ask" data-pbar="ask">' + esc(tr("Kérdése van?")) + "</button>" +
        (TRIAL
          ? '<button type="button" class="cit-pbar__b cit-pbar__b--order" data-pbar="order">' + esc(tr("Megrendelem")) +
            (launchFromText ? "<small>" + esc(launchFromText) + "</small>" : "") + "</button>" +
            '<button type="button" class="cit-pbar__b cit-pbar__b--go" data-pbar="go"></button>'
          : '<button type="button" class="cit-pbar__b cit-pbar__b--go" data-pbar="order">' + esc(tr("Megrendelem")) +
            (launchFromText ? "<small>" + esc(launchFromText) + "</small>" : "") + "</button>") +
        "</div></div>",
    );
    document.body.appendChild(pbar);
    // ADR-0605: the bridge the offer video runs on — the page's own beacon, strings and order/trial entries.
    if (CFG.offerVideo) {
      window.CIT_VIDEO_HOST = {
        cfg: CFG.offerVideo,
        track: track,
        tr: tr,
        trn: trn,
        openOrder: openOrder,
        openLaunch: openLaunch,
        trialDays: TRIAL ? TRIAL_DAYS : 0,
        button: pbar.querySelector('[data-pbar="vid"]'),
      };
      if (window.CitOfferVideo) window.CitOfferVideo.init(window.CIT_VIDEO_HOST);
    }
    pbar.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-pbar]") : null;
      if (!b) return;
      var a = b.getAttribute("data-pbar");
      if (a === "vid") {
        if (window.CitOfferVideo) window.CitOfferVideo.open("button");
        return;
      }
      if (a === "go") openLaunch("bar");
      else if (a === "order") {
        // retegek-b: while the offer rides in the bar, its tap is the offer's CTA
        if (escBarOn) {
          track("escalation_cta", {});
          openOrder("esc");
        } else openOrder("bar");
      }
      else if (a === "ask") {
        track("price_open", { via: "bar" });
        var k = document.getElementById("kerdes");
        if (!k) return;
        try {
          k.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (er) {
          k.scrollIntoView();
        }
        setTimeout(function () {
          var f = k.querySelector("summary");
          if (f) f.focus({ preventScroll: true });
        }, 700);
      }
      setTimeout(plapSync, 60);
    });
  }
  /** The order panel: plan cards as step 1, the package question becomes step 2, a summary line. */
  function plapDecoratePanel() {
    if (!PLANS) return;
    var q = panel.querySelector(".cit-cfg-body > .cit-cfg-q");
    if (q && !panel.querySelector(".cit-pk-opick")) {
      q.parentNode.insertBefore(el('<div class="cit-pk-opick"></div>'), q);
      q.textContent = tr("2. Milyen legyen az oldala?");
    }
    var bar = panel.querySelector(".cit-cfg-s1bar");
    if (bar && !panel.querySelector(".cit-pk-osum")) bar.parentNode.insertBefore(el('<div class="cit-pk-osum"></div>'), bar);
    var item = panel.querySelector(".cit-cfg-item-list");
    if (item && !panel.querySelector(".cit-pk-oline")) {
      item.parentNode.insertBefore(el('<div class="cit-cfg-item-line cit-pk-oline"><span>' + esc(tr("Terv")) + "</span><span></span></div>"), item);
    }
  }
  function plapMount() {
    if (!ASK_ON || !askBox) return;
    document.documentElement.classList.add("cit-plap");
    plapMountEnd();
    // Exit map (owner 12-11: „nem a térkép a vége!”): the Citoviso block's parts after the plan
    // report themselves like the plan's sections — the seam, the plan picker, the questions
    // (the price card reports "ar" from its own observer). Indexed after the panel/checkout steps.
    if (typeof IntersectionObserver === "function") {
      try {
        var pendParts = [
          ["terv_vege", pend.querySelector(".cit-pend__seam"), 4],
          ["tervek", pend.querySelector(".cit-pk-pick"), 5],
          ["kerdes", askBox.querySelector(".cit-ask__faq"), 6],
        ];
        var pendIo = new IntersectionObserver(
          function (entries) {
            entries.forEach(function (en) {
              if (!en.isIntersecting) return;
              var n = en.target;
              sectionSeen(n.getAttribute("data-cit-pend"), SEC_TAIL + Number(n.getAttribute("data-cit-pend-idx")));
              pendIo.unobserve(n);
            });
          },
          // a tall block (the questions on a phone) never shows half of itself: its top crossing
          // the lower 40 % of the screen counts
          { rootMargin: "0px 0px -40% 0px" },
        );
        pendParts.forEach(function (x) {
          if (!x[1]) return;
          x[1].setAttribute("data-cit-pend", x[0]);
          x[1].setAttribute("data-cit-pend-idx", String(x[2]));
          pendIo.observe(x[1]);
        });
      } catch (e) {
        /* measurement must never break the page */
      }
    }
    plapMountBar();
    plapDecoratePanel();
    plapDecorateCard();
    document.addEventListener("click", plapClick);
    // The hero = the top-level block the plan's #top lives in (mountAsk's old anchor); without
    // one, the first section.
    heroEl = findHeroBlock();
    if (typeof IntersectionObserver === "function") {
      try {
        new IntersectionObserver(
          function (en) {
            endOn = !!(en[0] && en[0].isIntersecting);
            plapSync();
          },
          { rootMargin: "0px 0px -15% 0px" },
        ).observe(pend);
      } catch (e) {
        endOn = false;
      }
    }
    window.addEventListener("scroll", plapSchedule, { passive: true });
    window.addEventListener("resize", function () {
      plapRender();
      plapSchedule();
    });
    document.addEventListener(
      "click",
      function () {
        setTimeout(plapSync, 80);
        setTimeout(plapSync, 450);
      },
      true,
    );
    // the consent bar and a template's booking bar come and go without an event of ours
    setInterval(plapSync, 700);
    plapSync();
  }

  // ── mount ───────────────────────────────────────────────────────────────────
  function mount() {
    // ALL-IN on first paint (ADR-0047): the lead must SEE the full package in the
    // very first screenful — that is the whole premise of "here is your new site,
    // now trim it". Withholding the samples until a panel open meant the offer was
    // invisible to anyone who did not start fiddling.
    revealSamples();
    mountAsk();
    document.body.appendChild(scrim);
    document.body.appendChild(panel);
    document.body.appendChild(launch);
    if (trialPill) {
      document.body.insertBefore(trialPill, launch);
      syncTrialPill(); // on stage but transparent until showPill() slides both in
    }
    mountEscalationCard();
    mountEditStrip();
    mounted = true;
    // proba-C: the trial mail's "Kipróbálom … ingyen" button lands with the form open.
    if (OPEN_TRIAL_ON_LOAD && TRIAL && !TRIAL_LOGIN) {
      setTimeout(function () {
        openTrial("mail");
      }, 0);
    }
    // Barion Pixel (Full): ez a lap TERMÉK-lap — az ajánlat a saját csomagjával
    // itt áll a vevő előtt. A `contentView` a `cit-consent.js`-ből lap-szinten is
    // elmegy (contentType: "Page"); ez a TERMÉKET nevezi meg, a Barion kötelező
    // mezőivel (id, contentType, name, unitPrice, unit, currency, quantity).
    var pxC = pxCycle();
    px("contentView", {
      contentType: "Product",
      id: "base",
      name: pxProductName(),
      unit: pxC.unit,
      unitPrice: pxAmt(PRICING.base * pxC.mult),
      currency: PRICING.currency,
      quantity: 1,
    });
    // The order pill is on stage from the start (owner, 2026-09-26: "ennek mindig
    // láthatónak kell lennie") — a 0.3 s slide-in, not the old 2.6 s / first-scroll wait,
    // during which a lead who read the first screen had no buy entry at all.
    pickLaunchColour();
    if (launch.classList.contains("cit-cfg-launch--alt")) document.documentElement.classList.add("cit-ask-alt");
    var pillShown = false;
    function showPill() {
      if (pillShown) return;
      pillShown = true;
      launch.classList.add("cit-cfg-in");
      syncTrialPill();
      if (armPillAvoidance) armPillAvoidance();
    }
    setTimeout(showPill, 300);
    window.addEventListener(
      "scroll",
      function () {
        if (window.scrollY > window.innerHeight * 0.28) showPill();
      },
      { passive: true },
    );
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
