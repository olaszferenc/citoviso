/* Citoviso module runtime (UI-CONTRACT §B, ADR-0011). Framework-free.
 *
 * Hydrates module slots regardless of the archetype's markup:
 *   <section data-cit-module="booking" data-cit-variant="bar|card"
 *            data-cit-name="Villa Salve" data-cit-email="info@...">…</section>
 *
 * One runtime, one behaviour per module type (registry). The slot markup is
 * authored per-archetype (LLM, in-skin); the runtime attaches behaviour + (for
 * complex modules like booking) renders a token-themed widget into the slot.
 * Behaviour is written ONCE and works in every archetype — the O(modul), not
 * O(archetípus × modul) principle. See _planning/DOMAIN/06-UI-CONTRACT.md.
 *
 * Honesty (mock stage): the booking widget composes an ENQUIRY / booking-request
 * (dates + guests + message) — it never claims live availability, price, or
 * payment. Live booking = post-conversion (Level 4).
 */
(function () {
  "use strict";

  /* DEV slug-path base (/t/<slug>, public.ts DEV_SLUG_PATH): the live widget's
   * absolute /api calls miss the tenant context there — measured 2026-09-06, the
   * guest booking flow was untestable locally (the demo path masked it). On the
   * real tenant host the match is empty and NOTHING changes. */
  var API_BASE = (location.pathname.match(/^\/t\/[^/]+/) || [""])[0];

  /* ADR-0036: buyer-facing strings resolve through the server-injected pack
   * (window.CIT_I18N). Hungarian pages carry no map → tr() is identity. */
  function tr(s) { var m = window.CIT_I18N; return (m && m[s]) || s; }
  // 3/10 (Elek HR: „1 noći”, „2 osoba”): the plural-aware lookup — a translation value of the
  // form "plural:one=…;few=…;other=…" (src/i18n/packs.ts selectPlural) gives the form for the
  // count `n` under Intl.PluralRules of the page's language; a plain value is returned as is.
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

  var SVG_CAL =
    '<svg viewBox="0 0 24 24" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9h18M8 2.5v4M16 2.5v4"/></svg>';
  var SVG_X =
    '<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M6 6l12 12M18 6L6 18"/></svg>';
  var SVG_CHEV =
    '<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M15 5l-7 7 7 7"/></svg>';
  // the shared icon set's "menu" glyph (src/ui/icons.ts) — the phone menu button
  var SVG_MENU =
    '<svg viewBox="0 0 24 24" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  var SVG_SYNC =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/></svg>';
  var SVG_CHECK =
    '<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7"/></svg>';
  var SVG_PIN =
    '<svg viewBox="0 0 24 24" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>';

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* ADR-0450 (ADR-0290): "today" is the ACCOMMODATION's day — the booking slot carries its
   * zone (data-cit-tz). Without it (an older page, the mock) the old UTC day stands. */
  function todayISO() {
    var d = new Date();
    var slot = document.querySelector("[data-cit-tz]");
    var tz = slot && slot.getAttribute("data-cit-tz");
    if (tz) {
      try {
        var p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
        var g = function (t) { for (var i = 0; i < p.length; i++) if (p[i].type === t) return p[i].value; return ""; };
        return g("year") + "-" + g("month") + "-" + g("day");
      } catch (e) { /* unknown zone → the UTC day below */ }
    }
    return d.toISOString().slice(0, 10);
  }

  /**
   * Page scroll lock, shared by every overlay.
   *
   * Overlays STACK: the room popover opens the full-size viewer on top of itself. Each
   * one clearing the lock on its own way out handed scrolling back to a page the guest
   * still could not reach — so the lock asks the DOM who is up, not who just left.
   */
  function syncScrollLock() {
    var up = document.querySelector(".cit-lb[data-open], .cit-rd[data-open]");
    document.documentElement.style.overflow = up ? "hidden" : "";
  }

  var registry = {};

  /** Register a module handler: fn(slot) mounts behaviour/UI into the slot. */
  function register(type, fn) {
    registry[type] = fn;
  }

  // ── real BOOKING request (ADR-0044) ─────────────────────────────────────────
  // Mounted only when the owner bought the booking module; the same slot otherwise
  // carries the enquiry CTA ("ha van foglalás, akkor nincs érdeklődés").
  //
  // Free days are FETCHED, never baked into the page: the live site is a static
  // snapshot, so an inlined calendar would keep offering nights already gone.
  // We deliberately do NOT ship a custom date-picker: native <input type="date">
  // gives every phone its own familiar picker, and the taken-night check runs on
  // change with a plain sentence. A bespoke calendar would be more to learn and
  // more to break, for no gain to a guest who just wants two dates.
  function mountRequest(slot) {
    var units = [];
    try {
      units = JSON.parse(slot.getAttribute("data-cit-units") || "[]");
    } catch (e) {
      units = [];
    }
    if (!units.length) return;
    // ADR-0059 ④ — DEMO mode on the mock: the SAME widget, clickable end to end,
    // but it never fetches availability and never submits anywhere. A module the
    // lead cannot try is a module we cannot sell (ADR-0015); a demo that quietly
    // POSTs is worse (§B.17) — so the sample state is explicit (MINTA ribbon).
    var demo = slot.hasAttribute("data-cit-demo");
    // 3/10: the calendar-sync portals of the page's country (data-cit-portals, src/country.ts
    // calendarSyncPortals); no attribute = the Hungarian list, as before.
    function demoPortals() {
      try {
        var list = JSON.parse(slot.getAttribute("data-cit-portals") || "null");
        if (Array.isArray(list) && list.length) return list;
      } catch (e) {
        /* fall through to the Hungarian list */
      }
      return ["Booking.com", "Szállás.hu", "Airbnb"]; // i18n-exempt: portal brand names
    }
    var minN = Number(slot.getAttribute("data-cit-min-nights") || 1);
    var maxN = Number(slot.getAttribute("data-cit-max-nights") || 30);
    var horizon = Number(slot.getAttribute("data-cit-horizon") || 12);
    var leadDays = Number(slot.getAttribute("data-cit-lead-days") || 0);
    var ownerNote = slot.getAttribute("data-cit-note") || "";
    /* ⛔ KONTRAKTUS ④ (design-refs/tenant-site/booking-price-clarity, tulaj 2026-09-14):
     * az idegenforgalmi adót és azt, hogy mi van az árban, a SZÁLLÁSADÓ adja meg.
     * Hiányzó attribútum → 0 / üres → a lap NEM SZÁMOL összeget, csak kimondja, hogy a
     * helyszínen IFA fizetendő. Kitalált szám sehol (§B.17). */
    /* ⛔ HÁROM ÁLLAPOT (KB-őr FLAG, 2026-09-14): az attribútum HIÁNYA azt jelenti,
     * hogy nem tudjuk; a "0" azt, hogy a szállásadó KIMONDTA, hogy nincs IFA. A kettő
     * összemosása azt eredményezte, hogy egy IFA-mentes szállás lapja is azt állította
     * — kikapcsolhatatlanul —, hogy a helyszínen idegenforgalmi adó fizetendő. */
    var ifaRaw = slot.getAttribute("data-cit-ifa");
    var ifaDeclared = ifaRaw !== null && ifaRaw !== "";
    var ifaPerPersonNight = ifaDeclared ? Number(ifaRaw) || 0 : 0;
    /* ADR-0450 (country row tourist_tax_model): "none" = the lodging's country has no
     * tourist-tax rule we may state. Then an undeclared tax is not mentioned, and a declared
     * amount is itemised for every guest, without the Hungarian under-18 exemption. Absent
     * attribute = the Hungarian rule, exactly as before. */
    var taxRuleNone = slot.getAttribute("data-cit-tax-rule") === "none";
    var priceIncludes = slot.getAttribute("data-cit-includes") || "";
    /* ADR-0378 — meal plans (approved plan tenant-admin/ellatas, B ⑧). The server hands the
     * plans a guest can choose (base first, names and price texts already in the page's
     * language); the lines below mirror src/tenant/meals.ts `mealLines`, and the server
     * recomputes them at submit — this is the guest's preview, never the frozen figure. */
    var meals = null;
    try { meals = JSON.parse(slot.getAttribute("data-cit-meals") || "null"); } catch (e) { meals = null; }
    var kids = 0;
    /* What the guest ASKED for with the steppers (Elek 10-17, Kati): a narrower room choice
     * clamps the counts to its beds, and a wider one must give them back — 9 guests became
     * 2 on one small room and stayed 2 when every room was ticked again. */
    var wantGuests = 0, wantKids = 0;
    var hostEmail = slot.getAttribute("data-cit-email") || "";
    var hostPhone = slot.getAttribute("data-cit-phone") || "";

    function shift(iso, days) {
      var d = new Date(iso + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    }
    var earliest = shift(todayISO(), leadDays);
    var latest = (function () {
      var d = new Date(todayISO() + "T00:00:00Z");
      d.setUTCMonth(d.getUTCMonth() + horizon);
      return d.toISOString().slice(0, 10);
    })();

    /* ADR-0393 (approved plan tenant-site/multi-room „B”, owner 2026-10-16): with several
     * rooms the guest picks the DATES first, then ticks the rooms that are free for the whole
     * stay — one request, the owner confirms it as one. The calendar closes a night only when
     * NO room is free; the whole place is no separate offer beside its rooms any more. */
    var multi = units.length > 1;
    var unitPicker = multi
      ? '<div class="cit-book__field cit-book__field--wide cit-book__rooms" data-cit-roomsf><span class="cit-book__label">' +
        tr("Melyik szobákat foglalná?") + "</span>" +
        '<div class="cit-book__roomlist" data-cit-roomlist></div></div>'
      : (units[0].wholeOnly
          // ADR-0257 (contract whole-only ⑪): the house is the one thing to book — say so.
          ? '<div class="cit-book__field cit-book__only"><span class="cit-book__label">' + tr("Amit foglal") + "</span>" +
            '<p class="cit-book__onlyname"><b>' + esc(units[0].name) + "</b>" +
            (units[0].capacity ? " · " + trn("legfeljebb {n} fő", units[0].capacity).replace("{n}", units[0].capacity) : "") +
            "<br><span>" + tr("A teljes ház — a szobák külön nem foglalhatók.") + "</span></p></div>"
          : "") +
        '<input type="hidden" name="unit" value="' + esc(units[0].id) + '">';

    // ── LAYOUT (owner decree 2026-08-23: "milyen gagyi az elrendezése") ────────
    // Two columns where there is room: the CALENDAR leads on the left (it is the
    // reason this module sells — the guest sees free nights at a glance), and a
    // compact request panel sits on the right. The date inputs are no longer two
    // fat native fields fighting the calendar for attention: they are a slim
    // summary strip UNDER the calendar (still real <input type=date>, so the
    // keyboard/screen-reader path and the OS picker survive), and the picked range
    // is what the strip shows. Everything is one card, no floating islands.
    var form = document.createElement("form");
    form.className = "cit-book cit-book--request";
    form.setAttribute("novalidate", "");
    form.innerHTML =
      '<p class="cit-book__title">' + SVG_CAL + "<span>" + tr("Foglalás") + "</span>" +
      (demo ? '<span class="cit-book__demo">' + tr("MINTA — kipróbálható") + "</span>" : "") +
      "</p>" +
      // ADR-0361 (plan „portal-sync” A): on the SAMPLE widget only — the reader of a
      // mock is the owner, and his hesitation is "egy második naptár a portálom
      // mellett". Never on a live page: a guest has no use for it. Calendar only,
      // the price stays on the portal — the sentence says so (§B.17).
      (demo
        ? '<div class="cit-book__sync"><span class="cit-book__synct">' + SVG_SYNC + "<span>" + tr("Naptára szinkronban:") + "</span></span>" +
          demoPortals().map(
            function (p) { return '<span class="cit-book__ptag">' + esc(p) + "</span>"; }).join("") +
          '<span class="cit-book__syncs">' + tr("Ami a portálon foglalt, itt is lezár — és fordítva. Nem kell két naptárat vezetnie; az árat a portálon továbbra is Ön állítja.") + "</span></div>"
        : "") +
      '<div class="cit-book__cols">' +
      '<div class="cit-book__calcol">' +
      '<div class="cit-book__cal"></div>' +
      '<div class="cit-book__dates">' +
      '<label class="cit-book__date"><span class="cit-book__label">' + tr("Érkezés") + "</span>" +
      '<input class="cit-book__dinput" type="date" id="cit-from" name="from" min="' +
      earliest + '" max="' + latest + '"></label>' +
      '<span class="cit-book__arrow" aria-hidden="true">→</span>' +
      '<label class="cit-book__date"><span class="cit-book__label">' + tr("Távozás") + "</span>" +
      '<input class="cit-book__dinput" type="date" id="cit-to" name="to" min="' +
      earliest + '" max="' + latest + '"></label>' +
      '<span class="cit-book__nights" data-nights></span>' +
      '<div class="cit-book__quote" data-quote></div>' +
      "</div>" +
      // Three facts about the PROCESS (never a claim about the property, §B.17):
      // they answer the guest's real hesitation at the decision point, and they are
      // the module's own sales argument — direct booking, no platform commission.
      '<ul class="cit-book__trust">' +
      [
        tr("Közvetlenül a szállásadónál — nincs közvetítői jutalék"),
        tr("A szállásadó személyesen igazolja vissza"),
        tr("Fizetés a helyszínen"),
      ]
        .map(function (t, i) {
          // The 2nd fact is the one the QUOTE path changes (setAskMode swaps it).
          return "<li>" + SVG_CHECK + "<span" + (i === 1 ? " data-cit-trust-confirm" : "") + ">" + t + "</span></li>";
        })
        .join("") +
      "</ul></div>" +
      '<div class="cit-book__formcol"><div class="cit-book__fields">' +
      unitPicker +
      '<div class="cit-book__field"><label class="cit-book__label">' + tr("Vendégek") + "</label>" +
      '<div class="cit-book__stepper" role="group" aria-label="' + tr("Vendégek száma") + '">' +
      '<button class="cit-book__step" type="button" data-step="-1" aria-label="' + tr("kevesebb") + '">−</button>' +
      '<span class="cit-book__count" data-guests>2</span>' +
      '<button class="cit-book__step" type="button" data-step="1" aria-label="' + tr("több") + '">+</button>' +
      "</div>" +
      '<p class="cit-book__mdesc" data-cit-capnote hidden></p></div>' +
      '<div class="cit-book__field" data-cit-kidsf><label class="cit-book__label">' + tr("Ebből gyermek") +
      ' <span data-cit-kidage></span></label>' +
      '<div class="cit-book__stepper" role="group" aria-label="' + tr("Gyermekek száma") + '">' +
      '<button class="cit-book__step" type="button" data-kstep="-1" aria-label="' + tr("kevesebb") + '">−</button>' +
      '<span class="cit-book__count" data-kids>0</span>' +
      '<button class="cit-book__step" type="button" data-kstep="1" aria-label="' + tr("több") + '">+</button>' +
      "</div></div>" +
      '<div class="cit-book__field" data-cit-mealf hidden><label class="cit-book__label" for="cit-meal">' + tr("Ellátás") + "</label>" +
      '<select class="cit-book__input" id="cit-meal" name="meal"></select>' +
      '<p class="cit-book__mdesc" data-cit-mdesc></p>' +
      '<p class="cit-book__mdesc" data-cit-mnone hidden>' + tr("Ehhez a szálláshoz nem kérhető ellátás.") + "</p></div>" +
      '<div class="cit-book__field"><label class="cit-book__label" for="cit-name">' + tr("Az Ön neve") +
      '</label><input class="cit-book__input" id="cit-name" name="name" autocomplete="name"></div>' +
      '<div class="cit-book__field"><label class="cit-book__label" for="cit-email">' + tr("E-mail cím") +
      '</label><input class="cit-book__input" id="cit-email" name="email" type="email" autocomplete="email"></div>' +
      '<div class="cit-book__field"><label class="cit-book__label" for="cit-phone">' + tr("Telefon") +
      '</label><input class="cit-book__input" id="cit-phone" name="phone" type="tel" autocomplete="tel"></div>' +
      '<div class="cit-book__field"><label class="cit-book__label" for="cit-msg">' +
      tr("Üzenet (nem kötelező)") + '</label><textarea class="cit-book__input" id="cit-msg" name="message" rows="2"></textarea></div>' +
      "</div>" +
      '<button class="cit-book__submit" type="submit">' + tr("Foglalási kérés elküldése") + "</button>" +
      '<p class="cit-book__note">' +
      (demo
        ? tr("Minta — nyugodtan próbálja ki, innen semmi nem kerül elküldésre. Az éles oldalon a kérés közvetlenül a szállásadóhoz érkezik.")
        : tr("A foglalás akkor válik véglegessé, ha a szállásadó visszaigazolja. A fizetés a helyszínen történik.") +
          (ownerNote ? " " + esc(ownerNote) : "")) +
      "</p>" +
      // ADR-0110 ⑤: a SENTENCE, not a tick-box. The legal basis of a booking enquiry
      // is preparing a contract (GDPR 6(1)(b)); an "I accept" box would state consent,
      // which is the wrong basis and cannot be withdrawn without killing the booking.
      // Omitted on the mock: a cold lead has no legal pages to link to (ADR-0110 ⑦).
      (demo
        ? ""
        : '<p class="cit-book__note cit-book__note--legal">' +
          tr("A megadott adatait a kérés megválaszolására használjuk.") +
          ' <a href="/adatvedelem">' + tr("Adatkezelési tájékoztató") + "</a></p>") +
      "</div></div>";

    slot.textContent = "";
    slot.appendChild(form);

    var note = form.querySelector(".cit-book__note");
    var baseNote = note.innerHTML;
    var submit = form.querySelector(".cit-book__submit");
    /* KONTRAKTUS ③–④ (design-refs/tenant-site/quote-request, tulaj 2026-09-22: „C").
     * Ha a tartózkodásra nem áll össze ár, a lap NEM foglalást ígér: a gomb árajánlatot
     * kér, ÉS az alatta álló mondat is átíródik. ⛔ A kettő EGYÜTT vált — különben a
     * gomb árajánlatot mond, az ígéret meg a foglalás véglegesedéséről és a helyszíni
     * fizetésről beszél, vagyis a lap két dolgot állít egy képernyőn. */
    var bookLabel = submit.textContent;
    /* A mondat, amit a validáció visszaállít, ha nincs hiba — az ÁLLAPOTTAL mozog. */
    var restNote = baseNote;
    var askLabel = tr("Árajánlatot kérek");
    /* Elek (Myrna Haus, 2026-09-28, vendeg-arajanlat-doboz.png): in quote mode the tick still
     * said "A szállásadó személyesen igazolja vissza" — but a quote is not confirmed by the
     * host; it becomes a booking when the GUEST accepts the offer. "Fizetés a helyszínen"
     * stays true: an accepted offer is confirmed with the same on-site payment. */
    var trustConfirm = form.querySelector("[data-cit-trust-confirm]");
    var bookTrust = tr("A szállásadó személyesen igazolja vissza");
    var askTrust = tr("Az ajánlat elfogadásáról Ön dönt");
    var askNote = tr("A szállásadó árajánlattal válaszol. A foglalás akkor válik véglegessé, ha Ön az ajánlatot elfogadja.");
    var askMode = false;
    function setAskMode(on) {
      if (on === askMode) return;
      askMode = on;
      submit.textContent = on ? askLabel : bookLabel;
      submit.setAttribute("data-cit-mode", on ? "ask" : "book");
      if (trustConfirm) trustConfirm.textContent = on ? askTrust : bookTrust;
      /* ⛔ MÉRT SAJÁT HIBA (2026-09-22, a shot-booking-form őre fogta meg): ez eleinte
       * KÖZVETLENÜL írt a `note` elembe — csakhogy az elem KÖZÖS: a `say()` ugyanide
       * teszi a validációs hibát („ezek a napok foglaltak"), hiba nélkül pedig az
       * alap-mondatot állítja vissza. Így az árajánlat-mód letörölte az élő hibaüzenetet,
       * a hiba elmúltával viszont a FOGLALÁSI ígéret jött vissza — ár nélküli kérésre.
       * Ezért az ÁLLAPOT az alap-mondatot cseréli, és a `say()` azt olvassa vissza. */
      restNote = !demo && on ? esc(askNote) : baseNote;
      /* A demó-lap saját jegyzetét nem bántjuk: ott a mondat arról szól, hogy innen
       * semmi nem megy el — igazabb állítás, mint bármelyik ígéretünk. */
      /* ADR-0393: nor over the "tick a room" hint — leaving the quote mode by unticking every
       * room printed the BOOKING promise under a disabled button (quote-request-check, 10-16). */
      if (!note.classList.contains("cit-book__note--err") && !needRoom()) note.innerHTML = restNote;
    }
    var countEl = form.querySelector("[data-guests]");
    var guests = 2;
    var blocked = {};
    var portalDays = {}; // demo only: sample portal-booked nights (ADR-0361)
    var pricing = null; // {currency, unit, rows} — live price list from the availability API
    var seasonMins = []; // Elek F-2: [{from,to,validFrom,validTo,min}] — the seasons' own minimum stays
    /* ADR-0393: per room — {blocked, portal, pricing, mins} — and the rooms the guest ticked. */
    var byUnit = {};
    var picked = {};
    /* Rooms the last date change unticked (busy on the new dates) — said in the list until
     * the guest touches the ticks again (Elek 10-17: a silent untick left the old ceiling). */
    var dropped = [];
    function pickedUnits() { return units.filter(function (u) { return !!picked[u.id]; }); }

    form.querySelectorAll(".cit-book__step[data-step]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        guests = Math.min(capOf(), Math.max(1, guests + Number(btn.getAttribute("data-step"))));
        wantGuests = guests;
        syncCap();
        syncMeals(); // a child is one of the guests: the child count follows the head count
        // per_person_night pricing: the total follows the guest count live
        var qa = form.from.value, qb = form.to.value;
        renderQuote(qa, qb, qa && qb ? nights(qa, qb) : 0);
      });
    });

    /* ADR-0389 (Elek F-1, 2026-10-14: a 7-person request reached a 4-person house and the
     * owner was warned nowhere): the head count stops at the chosen unit's capacity, and the
     * server refuses past it with the same number. A unit without a capacity keeps the old
     * ceiling of 20 — no invented limit (§B.17). */
    /* ADR-0393: several rooms hold their summed capacity; a room without one lifts the
     * ceiling (the server's rule, requests.ts). Nothing ticked yet → the old ceiling. */
    function capRaw() {
      if (!multi) return Number(unitObj().capacity) || 0;
      var ps = pickedUnits();
      if (!ps.length || ps.some(function (u) { return !(Number(u.capacity) > 0); })) return 0;
      return ps.reduce(function (t, u) { return t + Number(u.capacity); }, 0);
    }
    function capOf() {
      var c = capRaw();
      return c > 0 ? Math.min(20, c) : 20;
    }
    function syncCap() {
      var cap = capOf(), capped = capRaw() > 0;
      if (wantGuests > guests) guests = wantGuests;
      if (guests > cap) guests = cap;
      countEl.textContent = String(guests);
      var plus = form.querySelector(".cit-book__step[data-step='1']");
      if (plus) plus.disabled = guests >= cap;
      var cn = form.querySelector("[data-cit-capnote]");
      cn.hidden = !(capped && guests >= cap);
      cn.textContent = cn.hidden
        ? ""
        : (multi && pickedUnits().length > 1
          ? trn("A kiválasztott szobákba legfeljebb {n} vendég foglalhat.", cap)
          : trn("Ide legfeljebb {n} vendég foglalhat.", cap)).replace("{n}", cap);
    }

    /* ── ADR-0378 meal plans ─────────────────────────────────────────────── */
    /* ADR-0393 (owner 2026-10-17, „2: igen”): meals go with the rooms the owner offers them
     * in — a ticked room without meals no longer takes them from the others. Twin of
     * requestMealLines (requests.ts). */
    function fedRooms() {
      if (!(meals && meals.plans && meals.off)) return [];
      var us = multi && pickedUnits().length ? pickedUnits() : units.filter(function (u) { return u.id === currentUnit(); });
      return us.filter(function (u) { return meals.off.indexOf(u.id) < 0; });
    }
    function unfedRooms() {
      if (!multi || !meals || !meals.off) return [];
      return pickedUnits().filter(function (u) { return meals.off.indexOf(u.id) >= 0; });
    }
    function mealsHere() { return fedRooms().length > 0; }
    function mealPlan(id) {
      var hit = null;
      ((meals && meals.plans) || []).forEach(function (p) { if (p.id === id) hit = p; });
      return hit;
    }
    function chosenMeal() {
      var sel = form.querySelector("#cit-meal");
      return sel && sel.value ? sel.value : meals ? meals.base : "";
    }
    function kidPriced(p) { return !!(meals && meals.childAge && p && p.per === "person" && typeof p.child === "number"); }
    function asksKids() {
      return mealsHere() && ((meals && meals.plans) || []).some(function (p) { return p.id !== meals.base && kidPriced(p); });
    }
    /* Mirrors mealLines() in src/tenant/meals.ts: nothing for the base (it is in the price);
     * per room one line; per person adults and children on separate lines. */
    function mealLinesFor(n) {
      if (!mealsHere() || !(n > 0)) return [];
      var id = chosenMeal();
      if (id === meals.base) return [];
      var p = mealPlan(id);
      if (!p || !p.price) return [];
      var fed = fedRooms(), all = !unfedRooms().length;
      var names = fed.map(function (u) { return u.name; }).join(", ");
      var named = function (label) { return all ? label : tr("{name} ({rooms})").replace("{name}", label).replace("{rooms}", names); };
      var rooms = multi ? Math.max(1, fed.length) : 1;
      if (p.per === "room") {
        return multi && pickedUnits().length > 1
          ? [{ label: all ? tr("{name}, {n} szobára").replace("{name}", p.name).replace("{n}", rooms) : named(p.name), n: n, per: p.price * rooms, guests: 1, sum: n * p.price * rooms }]
          : [{ label: p.name, n: n, per: p.price, guests: 1, sum: n * p.price }];
      }
      // Some ticked room takes no meals: at most the beds of the rooms that do eat.
      var beds = fed.some(function (u) { return !(Number(u.capacity) > 0); }) ? Infinity
        : fed.reduce(function (t, u) { return t + Number(u.capacity); }, 0);
      var g = all ? guests : Math.max(1, Math.min(guests, beds));
      var k = kidPriced(p) ? Math.min(kids, g - 1) : 0;
      var ad = g - k;
      var out = [{ label: named(p.name), n: n, per: p.price, guests: ad, sum: n * ad * p.price }];
      if (k > 0) out.push({ label: named(tr("{name}, gyermek").replace("{name}", p.name)), n: n, per: p.child, guests: k, sum: n * k * p.child });
      return out;
    }
    /* ADR-0388 (owner 2026-10-14): the child count is ALWAYS asked — the owner needs to know,
     * and the under-18 tourist-tax exemption rests on it. With the owner's child price it
     * counts to his age ("(N éves korig)", the meal lines follow it); without one the
     * label is "(18 év alatt)" and only the tax follows it. Twin: countedChildAge (meals.ts). */
    function kidAge() { return asksKids() ? Number(meals.childAge) : 17; }
    function syncKids() {
      if (wantKids > kids) kids = wantKids;
      if (kids > guests - 1) kids = Math.max(0, guests - 1);
      form.querySelector("[data-kids]").textContent = String(kids);
      form.querySelector("[data-cit-kidage]").textContent = asksKids()
        ? trn("({n} éves korig)", meals.childAge).replace("{n}", meals.childAge)
        : tr("(18 év alatt)");
    }
    function syncMeals() {
      var f = form.querySelector("[data-cit-mealf]");
      syncKids();
      if (!f || !meals || !meals.plans || !meals.plans.length) return;
      var here = mealsHere();
      var sel = form.querySelector("#cit-meal");
      var choice = meals.plans.length > 1;
      f.hidden = false;
      sel.hidden = !here || !choice;
      if (!sel.options.length) {
        sel.innerHTML = meals.plans.map(function (p) {
          return '<option value="' + esc(p.id) + '">' + esc(p.name) + " — " + esc(p.priceText) + "</option>";
        }).join("");
        sel.value = meals.base;
      }
      var p = mealPlan(chosenMeal());
      var d = form.querySelector("[data-cit-mdesc]");
      d.textContent = here ? (choice ? (p && p.desc) || "" : (p ? p.name + " — " + p.priceText + (p.desc ? ". " + p.desc : "") : "")) : "";
      /* Elek 10-13 T-6: the chosen plan's child price, under the picker — a closed <select>
       * cuts a longer option text, and the page's "Ellátás" section is far from the form. */
      if (here && p && p.childText) d.textContent += (d.textContent ? " · " : "") + p.childText;
      var unfed = here ? unfedRooms() : [];
      if (unfed.length) {
        d.textContent += (d.textContent ? " · " : "") +
          tr("Ehhez nem kérhető ellátás: {rooms}.").replace("{rooms}", unfed.map(function (u) { return u.name; }).join(", "));
      }
      d.hidden = !d.textContent;
      var none = form.querySelector("[data-cit-mnone]");
      none.hidden = here;
      // Several ticked rooms, none with meals: name them — "ehhez a szálláshoz" read as the house.
      if (!here && multi) {
        var ps = pickedUnits();
        none.textContent = ps.length
          ? tr("Ehhez nem kérhető ellátás: {rooms}.").replace("{rooms}", ps.map(function (u) { return u.name; }).join(", "))
          : tr("Ehhez a szálláshoz nem kérhető ellátás.");
      }
    }
    form.querySelectorAll("[data-kstep]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        kids = Math.min(Math.max(0, guests - 1), Math.max(0, kids + Number(btn.getAttribute("data-kstep"))));
        wantKids = kids;
        syncMeals();
        var qa = form.from.value, qb = form.to.value;
        renderQuote(qa, qb, qa && qb ? nights(qa, qb) : 0);
      });
    });
    (function () {
      var sel = form.querySelector("#cit-meal");
      if (sel) sel.addEventListener("change", function () {
        syncMeals();
        var qa = form.from.value, qb = form.to.value;
        renderQuote(qa, qb, qa && qb ? nights(qa, qb) : 0);
      });
    })();

    /* Stay price at booking time (owner decree 2026-09-06): seasonal row wins per
     * night, else base; ANY unpriced night → no quote at all (§B.17: better no
     * number than a wrong one). Mirrors the server's quoteStayFrom — the server
     * recomputes and FREEZES the quote at submit; this is the guest's preview. */
    /* ⛔ `seasonCovers` used to live here as a SECOND implementation of the rule that
     * decides which price row a night falls under — the server had its own, and
     * nothing compared them. It is now cit-season.cjs, require()d by the server and
     * inlined above for the browser, so what the guest READS and what gets FROZEN
     * onto the request are the same bytes. The local wrapper is gone rather than
     * kept as a one-line forwarder: a function nobody calls reads as a live path.
     */
    /* ⛔ This used to group with a NON-BREAKING space and print "Ft" for anything
     * that was not EUR — while the SERVER rendered the very same quote through
     * src/tenant/prices.ts with a plain space (measured 2026-09-14). One rule now,
     * and scripts/money-format-check.mts proves this copy equals the TS one. */
    function money(amount, currency) {
      /* ADR-0452 (0138 tizedes szobaár): a fraction prints in the currency's own decimals
       * ("45,50 €"), like src/tenant/prices.ts formatAmount; a whole amount — every forint —
       * is formatMoney exactly as before. */
      var lang = document.documentElement.lang || "hu";
      var d = CitMoney.minorDigits(currency) || 0;
      var n = Number(amount);
      if (!d || n === Math.round(n)) return CitMoney.formatMoney(amount, currency, lang);
      return CitMoney.formatMinor(Math.round(n * Math.pow(10, d)), currency, lang);
    }
    /* The amount as MARKUP: one element that cannot break inside itself. The string
     * keeps its plain spaces (ADR-0162 ⑤ — the separator is U+0020 everywhere; an
     * NBSP shipped once and broke 28 literal expectations plus GSM-7 SMS), so the
     * line-break rule is the stylesheet's: `.cit-amt{white-space:nowrap}`. Measured
     * 2026-09-27 on the phone's step-2 summary bar: "…(minta-ár) 72 000 Ft" wrapped
     * before "Ft" — the number and its unit on two lines. Every amount the widget
     * writes into HTML goes through this, not just that bar. */
    function moneyHtml(amount, currency) {
      return '<span class="cit-amt">' + money(amount, currency) + "</span>";
    }
    /* ADR-0393: several rooms cost the sum of their own prices, each line named by its room.
     * Per-person pricing over several rooms needs the head count PER ROOM, which is not
     * asked — no number then; the owner answers with an offer (the server's rule). */
    /* ADR-0393 (owner 2026-10-17, „2: igen”): a room without a price no longer hides the
     * others' — the known rooms are itemised, the open ones listed in `open` (the owner prices
     * them in the offer). Every room open → null (the plain quote request). Per-person and
     * per-stay lists cannot be split by room: all open, as the server's multiOfferSplit. */
    function quoteFor(a, b) {
      if (!multi) return quoteForPricing(a, b, pricing);
      var ps = pickedUnits();
      if (!ps.length) return null;
      var lines = [], total = 0, open = [];
      for (var i = 0; i < ps.length; i++) {
        var pr = (byUnit[ps[i].id] || {}).pricing;
        if (ps.length > 1 && pr && pr.unit !== "per_night") return null;
        var q = quoteForPricing(a, b, pr);
        if (!q) { open.push(ps[i].name); continue; }
        if (q.perStay) q.lines = [{ label: tr("a teljes tartózkodásra"), per: q.total, n: 1, sum: q.total, guests: 1 }];
        q.lines.forEach(function (l) { if (ps.length > 1) l.label = ps[i].name + " — " + l.label; lines.push(l); });
        total += q.total;
      }
      if (!lines.length) return null;
      return { total: total, lines: lines, perStay: false, open: open };
    }
    function quoteForPricing(a, b, pricing) {
      if (!pricing || !pricing.rows || !pricing.rows.length) return null;
      var lines = [], d = new Date(a + "T00:00:00Z"), end = Date.parse(b + "T00:00:00Z");
      var guests = pricing.unit === "per_person_night"
        ? Math.max(1, Number((form.querySelector("[data-guests]") || {}).textContent || form.guests && form.guests.value || 1))
        : 1;
      while (d.getTime() < end) {
        /* Row selection is shared too, not just the range test: "which row wins
         * tonight" is the question that would let the screen and the invoice
         * disagree. The endpoint ships `base`; the server calls the same helper
         * with its own `isBase`. */
        var hit = CitSeason.rowFor(pricing.rows, d.toISOString().slice(0, 10), function (r) { return !!r.base; });
        if (!hit) return null;
        var last = lines[lines.length - 1];
        var label = hit.base ? tr("Alapár") : hit.label;
        if (last && last.label === label && last.per === hit.amount) last.n++;
        else lines.push({ label: label, per: hit.amount, n: 1 });
        d.setUTCDate(d.getUTCDate() + 1);
      }
      if (pricing.unit === "per_stay") {
        return { total: lines[0].per, lines: [], perStay: true };
      }
      var total = 0;
      lines.forEach(function (l) { l.sum = l.per * l.n * guests; l.guests = guests; total += l.sum; });
      return { total: total, lines: lines, perStay: false };
    }
    /* The on-site tax box — ONE markup for the price panel and the receipt (Elek V-3,
     * approved plan m1-elek-javitasok ④: the panel said it, the receipt dropped it).
     * Declared 0 → nothing (an IFA-free place is not told it levies one); not declared →
     * the fact without a number (§B.17); an amount → itemised. */
    /* Elek 10-13 T-3: a guest under 18 pays no tourist tax (Htv. 31. § a)). The children the
     * guest counted with the stepper are left out of the sum; the sentence says the rule and
     * what the sum did with it — it never claims more than the figure (a 15-year-old counted
     * as an adult is still IN the sum, so the sentence says that one is exempt too). */
    function taxPayers(g, k) { return taxRuleNone ? Math.max(1, g) : Math.max(1, g - Math.max(0, Math.min(k || 0, g - 1))); }
    function minorsHtml() {
      var age = kidAge();
      if (!age) return tr("A 18 év alatti vendég mentes az adó alól; a fenti összeg minden vendéggel számol.");
      if (age >= 17) return tr("A 18 év alatti vendég mentes az adó alól: a gyermekként megadott vendégeket nem számoltuk bele.");
      return tr("A 18 év alatti vendég mentes az adó alól: a gyermekként megadott vendégeket nem számoltuk bele, és a {from}–17 évesek után sem kell megfizetni.")
        .replace("{from}", String(age + 1));
    }
    function onSiteHtml(declared, per, g, n, cur) {
      if (declared && !per) return "";
      if (!per && taxRuleNone) return "";
      if (!per) {
        return '<div class="cit-book__later">' +
          tr("A szállásdíjon felül a helyszínen idegenforgalmi adó fizetendő — az összegéről a szállásadó tájékoztatja.") +
          "</div>";
      }
      return '<div class="cit-book__later"><b>' + tr("A helyszínen fizetendő ezen felül:") + "</b><br>" +
        // escape the SENTENCE first, then drop the amount markup into its slots
        esc(tr("Idegenforgalmi adó — {per} / fő / éj × {g} fő × {n} éj = {sum}"))
          .replace("{per}", moneyHtml(per, cur))
          .replace("{g}", esc(String(g)))
          .replace("{n}", esc(String(n)))
          .replace("{sum}", moneyHtml(per * g * n, cur)) +
        "<br>" + tr("Ezt a szállásadó szedi be, nem része a szállásdíjnak.") +
        (taxRuleNone ? "" : "<br>" + esc(minorsHtml())) + "</div>";
    }
    function renderQuote(a, b, n) {
      var el = form.querySelector("[data-quote]");
      if (!el) return;
      /* Nincs még kiválasztott tartózkodás: nem tudunk se árat, se ár-hiányt állítani.
       * A doboz üres, a gomb marad a foglalásnál — az árajánlat-mód ÁLLÍTÁS, nem
       * alapértelmezés. */
      if (!(n > 0)) { el.innerHTML = ""; el.classList.remove("cit-book__quote--ask"); setAskMode(false); return; }
      /* Elek FK-008 H3 (2026-09-24): on BOOKED (or otherwise unbookable) nights the
       * box said "egyedi árat ad", the button "Árajánlatot kérek", and the note
       * "már foglaltak" — three answers to one question. The range's problem is
       * the only message; no price and no quote path until it is fixed. */
      if (problem() || needRoom()) { el.innerHTML = ""; el.classList.remove("cit-book__quote--ask"); setAskMode(false); return; }
      var q = quoteFor(a, b);
      /* ⛔ KONTRAKTUS ①–③: ez a pont eddig NÉMÁN kiürítette a dobozt. Mérve (valódi
       * böngésző, 2026-09-22): asztalon üres lyuk maradt a dátum-sáv alatt, mobilon
       * összecsukódott — a vendég pedig változatlanul megnyomhatta a „Foglalási kérés
       * elküldése" gombot, anélkül hogy valaha árat látott volna.
       *
       * A kiváltó SZÁNDÉKOSAN a meglévő predikátum: a `quoteFor` akkor ad null-t, ha a
       * tartózkodás BÁRMELYIK éjszakájára nincs sor — tehát a mód dátum-szintű, és egy
       * részlegesen árazott időszakra is életbe lép, nem csak az árazatlan egységre. */
      if (!q) {
        el.innerHTML =
          '<div class="cit-book__ask">' +
          "<b>" + tr("Erre az időszakra a szállásadó egyedi árat ad.") + "</b>" +
          "<span>" + tr("Küldje el a kérését, és a szállásadó árajánlattal válaszol.") + "</span>" +
          '<span class="cit-book__ask-sub">' +
          tr("Az elküldéssel még nem vállal fizetési kötelezettséget.") + "</span></div>";
        el.classList.add("cit-book__quote--ask");
        setAskMode(true);
        return;
      }
      var cur = pricing.currency;
      var mls = mealLinesFor(n);
      /* ADR-0393 (owner 2026-10-17): some ticked room has no price. The known rooms (and the
       * meals) are itemised with their subtotal, the open rooms are named, and the request
       * stays a quote request — the final sum is the owner's offer. */
      var open = q.open || [];
      if (open.length) {
        var part = q.lines.concat(mls).map(function (l) {
          return '<span class="cit-book__qline">' + esc(l.label) + ": " +
            trn("{n} éj", l.n).replace("{n}", l.n) + " × " + moneyHtml(l.per, cur) +
            (l.guests > 1 ? " × " + trn("{n} fő", l.guests).replace("{n}", l.guests) : "") +
            " = " + moneyHtml(l.sum, cur) + "</span>";
        }).join("") +
          open.map(function (name) {
            return '<span class="cit-book__qline">' + esc(name) + ": " + tr("egyedi ár") + "</span>";
          }).join("");
        el.innerHTML =
          '<span class="cit-book__qh">' + tr("Az ár") + " — " + esc(huDay(a)) + " → " + esc(huDay(b)) + "</span>" +
          part +
          '<span class="cit-book__qtotal">' + tr("Az ismert rész") + " <b>" + moneyHtml(q.total + mls.reduce(function (t, l) { return t + l.sum; }, 0), cur) + "</b></span>" +
          // the on-site tax is a fact about the stay, not about the price — said here too
          onSiteHtml(ifaDeclared, ifaPerPersonNight, taxPayers(guests, kids), n, cur) +
          '<div class="cit-book__ask cit-book__ask--part">' +
          "<b>" + esc(tr("{rooms}: az árat a szállásadó adja meg.").replace("{rooms}", open.join(", "))) + "</b>" +
          "<span>" + tr("Küldje el a kérését: a szállásadó árajánlattal válaszol, abban lesz a végösszeg.") + "</span>" +
          '<span class="cit-book__ask-sub">' + tr("Az elküldéssel még nem vállal fizetési kötelezettséget.") + "</span></div>";
        el.classList.add("cit-book__quote--ask");
        setAskMode(true);
        return;
      }
      el.classList.remove("cit-book__quote--ask");
      setAskMode(false);
      var mealSum = mls.reduce(function (t, l) { return t + l.sum; }, 0);
      var rows = q.lines.concat(mls).map(function (l) {
        return '<span class="cit-book__qline">' + esc(l.label) + ": " +
          trn("{n} éj", l.n).replace("{n}", l.n) + " × " + moneyHtml(l.per, cur) +
          (l.guests > 1 ? " × " + trn("{n} fő", l.guests).replace("{n}", l.guests) : "") +
          " = " + moneyHtml(l.sum, cur) + "</span>";
      }).join("");
      /* ⛔ KONTRAKTUS ①–④ (booking-price-clarity, tulaj 2026-09-14: „A — nyitott
       * bontás"). Mérve a régi lapon: az ár EGYETLEN szám volt magyarázat nélkül
       * („Összesen: 96 000 Ft"), és sehol nem derült ki, hogy az IFA vagy a takarítás
       * benne van-e. Az ALAP („a létszám nem befolyásolja") pedig CSAK a beadás UTÁNI
       * nyugtán jelent meg — vagyis a vendég azután tudta meg, hogy már elküldte.
       *
       * Amit itt kötünk: a bontás mindig nyitva · az alap a beadás ELŐTT kimondva ·
       * a helyszínen fizetendő KÜLÖN dobozban · és kitalált szám SEHOL. */
      // DEMO: the basis line names the sample too — the price list it explains is per_night
      // (demoPricing), and a sentence starting "Az ár…" between two "minta-ár" labels was the
      // weakest point of the box (tenyhuseg-or, 2026-09-26).
      // ADR-0393: on a multi-room sample the sample price is a ROOM's — never "a TELJES SZÁLLÁSRA".
      var basis = demo && multi
        ? trn("A minta-ár szobánként, éjszakánként értendő — a létszám nem befolyásolja (jelenleg {n} fő).", guests)
        : demo
        ? trn("A minta-ár a TELJES SZÁLLÁSRA szól éjszakánként — a létszám nem befolyásolja (jelenleg {n} fő).", guests)
        : multi && pickedUnits().length > 1
        ? trn("Az ár szobánként, éjszakánként értendő — a létszám nem befolyásolja (jelenleg {n} fő).", guests)
        : q.perStay
        ? trn("Az ár a TELJES TARTÓZKODÁSRA szól — a létszám nem befolyásolja (jelenleg {n} fő).", guests)
        : pricing.unit === "per_person_night"
          ? trn("Az ár SZEMÉLYENKÉNT és éjszakánként értendő — {n} fővel számolva.", guests)
          : wholeUnit()
            ? trn("Az ár a TELJES SZÁLLÁSRA szól éjszakánként — a létszám nem befolyásolja (jelenleg {n} fő).", guests)
            /* Elek V-2 (approved plan m1-elek-javitasok ③): a ROOM's price is the room's —
             * "a TELJES SZÁLLÁSRA" stood under every room's quote. The unit is named. */
            : trn("Az ár a szoba egészére szól éjszakánként („{unit}”) — a létszám nem befolyásolja (jelenleg {n} fő).", guests)
              .replace("{unit}", unitName());
      var included = priceIncludes
        ? '<span class="cit-book__qrow"><span>' + esc(priceIncludes) + "</span><b>" +
          tr("benne van") + "</b></span>"
        : "";
      // ADR-0378 ⑧: the meal basis is said before sending, and a base that includes a meal
      // reads as a row "benne van" — the guest sees what the price already covers.
      var mealNow = mealsHere() ? mealPlan(chosenMeal()) : null;
      var mealBasis = mls.length
        ? (mealNow && mealNow.per === "room"
          ? tr("Az ellátás felára a szobára szól — a létszám nem befolyásolja.")
          : tr("Az ellátás felára személyenként számít."))
        : "";
      var baseMeal = mealNow && meals.base !== "none" && mealNow.id === meals.base
        ? '<span class="cit-book__qrow"><span>' + esc(mealNow.name) + "</span><b>" + tr("benne van") + "</b></span>"
        : "";
      // A helyszíni tétel: ÖSSZEG csak akkor, ha a szállásadó megadta.
      // Nyilatkozott ÉS nulla → a lap nem is említi az IFA-t: az IFA-mentes szállásról
      // állítani, hogy adót szed, ugyanolyan valótlanság, mint kitalált összeget írni.
      // DEMO: the tax line would be a claim about the property (does it levy IFA?) that
      // nobody made — the mock says what the live page does here, and who fills it.
      var onSite = demo
        ? '<div class="cit-book__later">' +
          tr("Az éles oldalon itt jelenik meg, ami a helyszínen fizetendő (pl. idegenforgalmi adó) — az összeget Ön adja meg.") +
          "</div>"
        : onSiteHtml(ifaDeclared, ifaPerPersonNight, taxPayers(guests, kids), n, cur);
      /* DEMO (§B.17): the sample figure is named as such where the number is read — the
       * heading, the total line (which the phone's step-2 summary bar mirrors verbatim) and
       * one sentence about what stands here on the live page. Not a footnote. */
      el.innerHTML =
        '<span class="cit-book__qh">' + (demo ? tr("Minta-ár") : tr("Az ár")) + " — " + esc(huDay(a)) + " → " + esc(huDay(b)) + "</span>" +
        rows +
        '<span class="cit-book__qbasis">' + esc(basis.replace("{n}", String(guests))) + (mealBasis ? " " + esc(mealBasis) : "") + "</span>" +
        baseMeal +
        included +
        '<span class="cit-book__qtotal">' + (demo ? tr("Összesen a szállásért (minta-ár)") : tr("Összesen a szállásért")) + " <b>" + moneyHtml(q.total + mealSum, cur) + "</b></span>" +
        (demo
          ? '<span class="cit-book__qsample">' +
            tr("Ez minta-ár, nem az Ön szállásának ára — az éles oldalon itt a saját árlistája jelenik meg, éjszakánkénti bontásban.") +
            "</span>"
          : "") +
        onSite;
    }
    /* The guest's RECEIPT after sending (Elek FK-007, 2026-09-11): the old reply was
     * one sentence — "Elküldtük a kérését. A szállásadó hamarosan visszaigazolja." —
     * for a 64 000 Ft request. No dates, no nights, no headcount, no price, no
     * reference, no word about the 48-hour clock already running on the owner's
     * side, and no mention of WHERE the answer goes. Every figure below comes from
     * the server's frozen quote (`summary`), never from a second client-side
     * computation: the receipt must show the number that is ON the request. */
    /* Elek 10-13 T-7: the letters' words — "3 fő, ebből 1 gyermek" (requests.ts `headcount`). */
    function headcount(g, k) {
      return k ? trn("{n} fő, ebből {k} gyermek", g).replace("{n}", g).replace("{k}", k) : trn("{n} fő", g).replace("{n}", g);
    }
    function huDay(iso) {
      /* ORSZÁG-RÉTEG 3/9 (Elek HR): a foreign page writes the day in ITS language's order
       * („20. 11. 2026.” in hr); Hungarian keeps its own spelling byte for byte. */
      var dl = document.documentElement.lang || "hu";
      if (dl !== "hu" && !/^hu-/.test(dl)) {
        try {
          return new Intl.DateTimeFormat(dl, { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" })
            .format(new Date(iso.slice(0, 10) + "T00:00:00Z"));
        } catch (e) { /* unknown locale: the Hungarian spelling below */ }
      }
      return iso.slice(0, 4) + ". " + iso.slice(5, 7) + ". " + iso.slice(8, 10) + ".";
    }
    function receiptHtml(s) {
      var cur = s.currency || "HUF";
      var rows = (s.lines || []).map(function (l) {
        return '<span class="cit-book__qline">' + esc(l.label) + ": " +
          trn("{n} éj", l.nights).replace("{n}", l.nights) + " × " + moneyHtml(l.perNight, cur) +
          (l.guests > 1 ? " × " + trn("{n} fő", l.guests).replace("{n}", l.guests) : "") +
          " = " + moneyHtml(l.sum, cur) + "</span>";
      }).join("");
      var facts =
        '<span class="cit-book__rrow"><span>' + tr("Időszak") + "</span><b>" +
          esc(huDay(s.dateFrom)) + " — " + esc(huDay(s.dateTo)) + "</b></span>" +
        '<span class="cit-book__rrow"><span>' + tr("Éjszakák") + "</span><b>" +
          esc(trn("{n} éj", s.nights).replace("{n}", s.nights)) + "</b></span>" +
        '<span class="cit-book__rrow"><span>' + tr("Létszám") + "</span><b>" +
          esc(headcount(s.guests, s.children || 0)) + "</b></span>" +
        (s.unitName
          ? '<span class="cit-book__rrow cit-book__rrow--text"><span>' + (multi && pickedUnits().length > 1 ? tr("Szobák") : tr("Egység")) + "</span><b>" + esc(s.unitName) + "</b></span>"
          : "") +
        '<span class="cit-book__rrow"><span>' + tr("Hivatkozás") + "</span><b>" + esc(s.ref) + "</b></span>";
      // §B.17: an unpriced stay prints NO total — silence beats a confident zero.
      var total = s.total
        ? rows + '<span class="cit-book__qtotal">' + tr("Összesen:") + " <b>" + moneyHtml(s.total, cur) + "</b></span>" +
          // Elek V-3: the on-site tax the panel showed, frozen by the server with the request.
          onSiteHtml(s.touristTaxPerPersonNight !== undefined, s.touristTaxPerPersonNight || 0, taxPayers(s.guests, s.children || 0), s.nights, cur)
        : "";
      // The deadline is the module's real setting, not a hard-coded 48.
      var when = s.expireHours
        ? trn("A szállásadó legkésőbb {n} órán belül válaszol. Ha addig nem dönt, a kérés lejár, és erről is e-mailt küldünk Önnek.", s.expireHours)
            .replace("{n}", s.expireHours)
        : tr("A szállásadó személyesen igazolja vissza. Amint döntött, azonnal e-mailt küldünk.");
      /* ⛔ KONTRAKTUS ⑤: a nyugta TEENDŐT ad, nem csak kódot — de CSAK azt ígérheti,
       * ami LÉTEZIK. Mérve a kódban (2026-09-14): állapot-lap NINCS, és a
       * `/foglalas/<token>/lemondom` link CSAK visszaigazolt foglalást mond le
       * (`cancelRequest`: status !== "accepted" → elutasít). Ezért a lemondó linket a
       * VISSZAIGAZOLÁSHOZ kötve említjük, a függő kérés visszavonására pedig a
       * szállásadó elérhetőségét adjuk — az tényleg működik. */
      var reach = hostEmail
        ? tr("írjon a szállásadónak: {email}").replace("{email}", hostEmail)
        : hostPhone
          ? tr("hívja a szállásadót: {phone}").replace("{phone}", hostPhone)
          : tr("keresse a szállásadót a honlapon megadott elérhetőségen");
      /* Elek FK-008 H4 (2026-09-24): the QUOTE request got the booking's receipt —
       * "ha visszaigazolja, lemondó linket kap" — without a word about the price
       * that is actually coming. `total` is null exactly when no price applied
       * (the server's own quote-vs-book predicate), so the two receipts split here. */
      var isQuote = !s.total;
      var steps = isQuote
        ? "<li>" + esc(tr("A szállásadó árajánlattal válaszol. A foglalás akkor válik véglegessé, ha Ön az ajánlatot elfogadja.")) + "</li>" +
          "<li>" +
          esc(tr("A választ erre a címre küldjük: {email}").replace("{email}", s.guestEmail)) +
          ". " + tr("Ha nem érkezik meg, nézze meg a levélszemét mappát is.") + "</li>" +
          "<li>" + tr("Az elküldéssel még nem vállal fizetési kötelezettséget.") + "</li>" +
          "<li>" + esc(tr("Meggondolta magát addig? Nem baj — {reach}, és visszavonja a kérést.").replace("{reach}", reach)) + "</li>"
        : "<li>" + esc(when) + "</li>" +
          "<li>" +
          esc(tr("A választ erre a címre küldjük: {email}").replace("{email}", s.guestEmail)) +
          ". " + tr("Ha nem érkezik meg, nézze meg a levélszemét mappát is.") + "</li>" +
          "<li>" + tr("Ha visszaigazolja, a levélben kap egy lemondó linket is — azzal bármikor lemondhatja.") + "</li>" +
          "<li>" + esc(tr("Meggondolta magát addig? Nem baj — {reach}, és visszavonja a kérést.").replace("{reach}", reach)) + "</li>";
      return '<div class="cit-book cit-book--done"><p class="cit-book__title">' + SVG_CAL +
        "<span>" + (isQuote ? tr("Elküldtük az árajánlat-kérését") : tr("Elküldtük a kérését")) + "</span></p>" +
        '<p class="cit-book__note">' +
        (isQuote
          ? tr("Ez még nem foglalás — a szállásadó előbb árat ad, és az Ön elfogadásával válik véglegessé.")
          : tr("A foglalás még nem végleges — ez egy kérés, amit a szállásadónak vissza kell igazolnia.")) +
        "</p>" +
        '<div class="cit-book__receipt">' + facts + total + "</div>" +
        '<p class="cit-book__steph">' + tr("Mi a következő lépés?") + "</p>" +
        '<ol class="cit-book__steps">' + steps + "</ol>" + homeLinkHtml() + "</div>";
    }
    /* The receipt is the END of the guest's task, and on a phone it sits ~10 000 px
     * below the top with nothing on the card that leads anywhere (owner, 2026-09-27:
     * "innen meg nem lehet visszamenni a főoldalra"). The brand in the header does
     * jump to #top, but nothing tells the guest it is a link. On a unit subpage
     * (/apartman/<slug>, also /<lang>/apartman/<slug>) the home is the site root of
     * that language, not this page's top. "#top" also works on templates without an
     * element of that id: the HTML spec scrolls to the document top for it. */
    function homeHref() {
      var m = /^(.*\/)apartman\/[^/]*$/.exec(location.pathname);
      return m ? m[1] : "#top";
    }
    function homeLinkHtml() {
      return '<p class="cit-book__homep"><a class="cit-book__home" href="' + esc(homeHref()) + '">' +
        tr("Vissza a kezdőlapra") + "</a></p>";
    }
    /* Bring the reply the guest just earned onto the screen. Called by BOTH the live
     * and the demo branch — the demo replaces the same tall form with the same short
     * card, so it loses the guest in exactly the same way. `block:"start"` (not
     * "center"): the card's headline is the sentence that matters, and centring a
     * short card on a tall phone can still push the headline off the top. */
    function showReceipt() {
      var done = slot.querySelector(".cit-book--done");
      if (!done || !done.scrollIntoView) return;
      var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      done.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
      // Screen readers get the same jump: the form they were in no longer exists.
      done.setAttribute("tabindex", "-1");
      if (done.focus) done.focus({ preventScroll: true });
    }
    function currentUnit() {
      // ADR-0393: several rooms — the first ticked one stands for "the" unit (meals, currency).
      if (multi) { var ps = pickedUnits(); return ps.length ? ps[0].id : units[0].id; }
      var sel = form.querySelector('[name="unit"]');
      return sel ? sel.value : units[0].id;
    }
    function unitObj() {
      var id = currentUnit(), hit = units[0];
      units.forEach(function (u) { if (u.id === id) hit = u; });
      return hit || {};
    }
    function wholeUnit() { return !!unitObj().whole; }
    function unitName() { return unitObj().name || ""; }
    /** Deterministic, clearly-marked SAMPLE availability for the demo widget: a few
     *  taken ranges relative to today, different per unit so switching units visibly
     *  changes the calendar. Never a claim about the real property (the whole widget
     *  is MINTA-labelled and the legend says "minta-foglaltság"). */
    /** The SAMPLE nights shown as "a portálon foglalták" (ADR-0361): the middle band of
     *  demoBlocked, so the owner sees a portal booking closing a night on his own page. */
    function demoPortal(unitId) {
      var idx = 0;
      units.forEach(function (u, i) { if (u.id === unitId) idx = i; });
      var b = {};
      for (var i = 0; i < 2; i++) b[shift(todayISO(), 16 + idx * 2 + i)] = true;
      return b;
    }
    function demoBlocked(unitId) {
      var idx = 0;
      units.forEach(function (u, i) { if (u.id === unitId) idx = i; });
      var b = {};
      [[6 + idx * 3, 3], [16 + idx * 2, 2], [26, 2]].forEach(function (r) {
        for (var i = 0; i < r[1]; i++) b[shift(todayISO(), r[0] + i)] = true;
      });
      return b;
    }
    /** Deterministic, clearly-marked SAMPLE price list for the demo widget (owner,
     *  2026-09-26: "legyen minta ár"). Without a price list the runtime fell into the
     *  QUOTE path (setAskMode, ADR-0215 "C"): the button said "Árajánlatot kérek" while the
     *  sample receipt spoke of a booking the owner confirms — two processes on one screen.
     *  With a sample list the try-out walks the BOOKING path the module actually sells:
     *  price box → total → "Foglalási kérés elküldése" → booking receipt. A different round
     *  figure per unit, so switching units visibly changes the price. §B.17 / ADR-0061: this
     *  is NOT a claim about the property — renderQuote labels it "minta-ár" at the box, at
     *  the total and in a sentence that says the live page shows the owner's own list. */
    /* ORSZÁG-RÉTEG 3/9 (Elek HR): the sample is in the PAGE's currency (data-cit-currency, the
     * lead country's — set by the generator on a foreign mock), with a round figure that is
     * plausible in it; no attribute = the Hungarian sample, byte for byte. */
    var demoCcy = (slot.getAttribute("data-cit-currency") || "HUF").toUpperCase();
    var DEMO_SAMPLE = { HUF: [24000, 4000], EUR: [60, 10], CZK: [1500, 250], PLN: [260, 40], RON: [300, 50], BGN: [120, 20] };
    function demoPricing(unitId) {
      var idx = 0;
      units.forEach(function (u, i) { if (u.id === unitId) idx = i; });
      var s = DEMO_SAMPLE[demoCcy] || DEMO_SAMPLE.EUR;
      return { currency: demoCcy, unit: "per_night", rows: [{ base: true, amount: s[0] + idx * s[1] }] };
    }
    /* ADR-0393: every room's calendar and price list, then the guest-facing calendar: a
     * night is closed only when NO room is free. */
    function mergeRooms() {
      blocked = {};
      portalDays = {};
      var first = true;
      units.forEach(function (u) {
        var b = (byUnit[u.id] || {}).blocked || {};
        if (first) { Object.keys(b).forEach(function (d) { blocked[d] = true; }); first = false; }
        else Object.keys(blocked).forEach(function (d) { if (!b[d]) delete blocked[d]; });
      });
      Object.keys(blocked).forEach(function (d) {
        if (units.every(function (u) { return ((byUnit[u.id] || {}).portal || {})[d]; })) portalDays[d] = true;
      });
      var ps = pickedUnits();
      pricing = (byUnit[(ps[0] || units[0]).id] || {}).pricing || null;
      seasonMins = [];
      ps.forEach(function (u) { seasonMins = seasonMins.concat((byUnit[u.id] || {}).mins || []); });
    }
    function loadRooms() {
      if (demo) {
        units.forEach(function (u) {
          byUnit[u.id] = { blocked: demoBlocked(u.id), portal: demoPortal(u.id), pricing: demoPricing(u.id), mins: [] };
        });
        mergeRooms();
        validate();
        renderCal();
        return;
      }
      var left = units.length;
      units.forEach(function (u) {
        fetch(API_BASE + "/api/foglaltsag/" + encodeURIComponent(u.id), { credentials: "omit" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            if (!j || !j.blocked) return;
            var b = {};
            j.blocked.forEach(function (d) { b[d] = true; });
            byUnit[u.id] = { blocked: b, portal: {}, pricing: j.pricing || null, mins: j.mins || [] };
          })
          .catch(function () { /* unreachable: do NOT block the guest — accept re-checks */ })
          .then(function () {
            if (--left) return;
            mergeRooms();
            validate();
            renderCal();
          });
      });
    }
    /* Each room against the chosen stay: free for every night? */
    function roomFree(id, a, b) {
      var bl = (byUnit[id] || {}).blocked || {};
      for (var d = a; d < b; d = shift(d, 1)) if (bl[d]) return false;
      return true;
    }
    function renderRooms() {
      var list = form.querySelector("[data-cit-roomlist]");
      if (!list) return;
      var a = form.from.value, b = form.to.value, stay = a && b && nights(a, b) > 0;
      if (!stay) {
        list.innerHTML = '<p class="cit-book__mdesc">' + tr("Előbb válassza ki a napokat — utána megmutatjuk, melyik szoba szabad.") + "</p>";
        return;
      }
      var free = units.filter(function (u) { return roomFree(u.id, a, b); });
      var act = document.activeElement, keep = act && list.contains(act)
        ? (act.getAttribute("data-cit-room-pick") !== null ? act.value : act.hasAttribute("data-cit-room-all") ? "*all" : null)
        : null;
      // A ticked room the new dates made busy is unticked — the request can only hold free rooms.
      // The ceiling, the meals and the price follow at once, and the list says which went.
      // A range the widget itself rejects (too long, mid-typing) unticks nothing.
      var gone = problem() ? [] : units.filter(function (u) { return picked[u.id] && !roomFree(u.id, a, b); });
      // The notice holds while the room is busy on the shown dates — free again, it goes
      // (Elek 10-17: back on the old dates the room read free under "az új napokon foglalt").
      dropped = dropped.filter(function (u) { return !roomFree(u.id, a, b); });
      if (gone.length) {
        gone.forEach(function (u) { delete picked[u.id]; });
        dropped = dropped.concat(gone);
        mergeRooms();
        syncCap();
        syncMeals();
        validate();
      }
      list.innerHTML = units.map(function (u) {
        var ok = roomFree(u.id, a, b);
        var q = ok ? quoteForPricing(a, b, (byUnit[u.id] || {}).pricing) : null;
        var price = !ok ? "" : q
          ? "<b>" + moneyHtml(q.total, ((byUnit[u.id] || {}).pricing || {}).currency || "HUF") + "</b>" + esc(trn("{n} éj", nights(a, b)).replace("{n}", nights(a, b)))
          : "<b>" + tr("egyedi ár") + "</b>";
        return '<label class="cit-book__room' + (ok ? "" : " is-off") + '">' +
          '<input type="checkbox" value="' + esc(u.id) + '" data-cit-room-pick' + (picked[u.id] ? " checked" : "") + (ok ? "" : " disabled") + ">" +
          '<span class="cit-book__roomn">' + esc(u.name) + "</span>" +
          '<span class="cit-book__roomp">' + price + "</span>" +
          '<span class="cit-book__roomc">' + (u.capacity ? esc(trn("{n} fő", u.capacity).replace("{n}", u.capacity)) : "") + "</span>" +
          (ok ? "" : '<span class="cit-book__roomx">' + tr("Erre az időszakra foglalt") + "</span>") +
          "</label>";
      }).join("") +
      (dropped.length
        ? '<p class="cit-book__mdesc cit-book__roomgone" role="status">' +
          esc(tr("Levettük a jelölést: {names} — az új napokon foglalt.").replace("{names}", dropped.map(function (u) { return u.name; }).join(", "))) + "</p>"
        : "") +
      (free.length > 1
        ? '<button type="button" class="cit-book__roomall" data-cit-room-all>' +
          esc(free.every(function (u) { return picked[u.id]; })
            ? tr("Jelölések törlése")
            : free.length === units.length
              ? trn("Mind a {n} szobát kérem (az egész ház)", free.length).replace("{n}", free.length)
              : trn("Mind a {n} szabad szobát kérem", free.length).replace("{n}", free.length)) +
          "</button>"
        : "");
      // The list is rebuilt on every change: the keyboard focus goes back where it was.
      if (keep) {
        var back = keep === "*all" ? list.querySelector("[data-cit-room-all]") : list.querySelector('[data-cit-room-pick][value="' + keep + '"]');
        if (back && back.focus) back.focus({ preventScroll: true });
      }
    }
    function roomsChanged() {
      dropped = [];
      mergeRooms();
      syncCap();
      syncMeals();
      validate();
      renderCal();
    }
    function loadAvailability() {
      if (multi) return loadRooms();
      blocked = {};
      if (demo) {
        blocked = demoBlocked(currentUnit());
        portalDays = demoPortal(currentUnit());
        pricing = demoPricing(currentUnit());
        seasonMins = [];
        validate();
        renderCal();
        return;
      }
      fetch(API_BASE + "/api/foglaltsag/" + encodeURIComponent(currentUnit()), { credentials: "omit" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          if (!j || !j.blocked) return;
          j.blocked.forEach(function (d) { blocked[d] = true; });
          pricing = j.pricing || null;
          seasonMins = j.mins || [];
          validate();
          renderCal();
        })
        .catch(function () {
          // Availability unreachable: do NOT block the guest. The owner's decision
          // is the real gate, and acceptance re-checks the nights anyway.
        });
    }
    var roomList = form.querySelector("[data-cit-roomlist]");
    if (roomList) {
      roomList.addEventListener("change", function (e) {
        var cb = e.target.closest && e.target.closest("[data-cit-room-pick]");
        if (!cb) return;
        if (cb.checked) picked[cb.value] = true;
        else delete picked[cb.value];
        roomsChanged();
      });
      roomList.addEventListener("click", function (e) {
        if (!(e.target.closest && e.target.closest("[data-cit-room-all]"))) return;
        var a = form.from.value, b = form.to.value;
        var free = units.filter(function (u) { return roomFree(u.id, a, b); });
        var all = free.every(function (u) { return picked[u.id]; });
        free.forEach(function (u) { if (all) delete picked[u.id]; else picked[u.id] = true; });
        roomsChanged();
      });
      /* A room card's „Foglalás” ticks that room (carryUnitToBooking sends the event). */
      roomList.addEventListener("cit:pickroom", function (e) {
        var id = e.detail, a = form.from.value, b = form.to.value;
        if (!units.some(function (u) { return u.id === id; })) return;
        if (a && b && !roomFree(id, a, b)) return;
        picked[id] = true;
        roomsChanged();
      });
    }
    syncMeals();
    syncCap(); // a one-person room opens on 1 guest, not the default 2

    function say(msg, bad) {
      // `restNote`, nem `baseNote`: árajánlat-módban a hiba elmúltával sem térhet
      // vissza a foglalási ígéret (lásd setAskMode).
      note.innerHTML = msg ? esc(msg) : restNote;
      note.classList.toggle("cit-book__note--err", !!bad);
    }
    /* Elek F-6: several errors, one per line. */
    function sayAll(msgs) {
      note.innerHTML = msgs.map(esc).join("<br>");
      note.classList.add("cit-book__note--err");
    }
    ["name", "email", "phone"].forEach(function (n) {
      form[n].addEventListener("input", function () { form[n].removeAttribute("aria-invalid"); });
    });
    function nights(a, b) {
      return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
    }
    /* Elek F-2 (2026-10-14): the minimum stay was only said after submit, and a season's own
     * minimum never reached the widget. Mirrors seasonRulesFor + stayRuleErrors (requests.ts):
     * per NIGHT the first season (owner order) covering it decides; the stay needs the
     * strictest of them; when no night falls in a season with a minimum, the site-wide one. */
    function minFor(a, b) {
      var strictest = 0, d = a;
      while (d < b) {
        var hit = null;
        for (var i = 0; i < seasonMins.length && !hit; i++) {
          var r = seasonMins[i];
          if (CitSeason.inWindow(r, d) && CitSeason.covers(r.from, r.to, CitSeason.monthDayOf(d))) hit = r;
        }
        if (hit && hit.min && hit.min > strictest) strictest = hit.min;
        d = shift(d, 1);
      }
      return strictest || minN;
    }
    /** Returns an owner-language problem, or "" when the range is bookable. */
    function problem() {
      var a = form.from.value, b = form.to.value;
      if (!a || !b) return "";
      /* Elek FK-008 Z3 (2026-09-24): a typed PAST arrival slipped past the input's
       * `min` and the widget answered "egyedi árat ad" (no price row for the past)
       * — the guest learnt only from the server, after filling everything. Same
       * sentence the server sends, said first. */
      var minFrom = form.from.getAttribute("min");
      if (minFrom && a < minFrom) return tr("A legkorábbi foglalható érkezés: {date}.").replace("{date}", huDay(minFrom).replace(/\.$/, ""));
      var n = nights(a, b);
      if (n < 1) return tr("A távozás legyen későbbi az érkezésnél.");
      var minHere = minFor(a, b);
      if (n < minHere) return trn("Legalább {n} éjszakára lehet foglalni.", minHere).replace("{n}", minHere);
      if (n > maxN) return trn("Legfeljebb {n} éjszakára lehet foglalni.", maxN).replace("{n}", maxN);
      for (var i = 0; i < n; i++) {
        if (blocked[shift(a, i)]) return tr("Sajnos ezek a napok már foglaltak. Válasszon másik időpontot.");
      }
      return "";
    }
    /* ADR-0393: dates chosen, no room ticked yet — not an error, the next step. */
    function needRoom() {
      return multi && !!form.from.value && !!form.to.value && !pickedUnits().length;
    }
    function validate() {
      var p = problem();
      if (!p && needRoom()) {
        say(tr("Jelöljön ki legalább egy szobát."), false);
        submit.disabled = true;
        return false;
      }
      say(p, !!p);
      submit.disabled = !!p;
      return !p;
    }
    form.from.addEventListener("change", validate);
    form.to.addEventListener("change", validate);

    // ── visible availability calendar (owner decree 2026-08-23) ───────────────
    // The guest must SEE which nights are taken per unit, not learn it from an
    // error sentence after picking. The calendar shows only the owner-managed
    // busy DATES (the endpoint sends nothing personal), and tapping two free
    // days fills the same date inputs — which stay as the accessible fallback.
    // Model unchanged: this is a REQUEST; the owner confirms every booking.
    var LANG = document.documentElement.lang || "hu";
    var calWrap = form.querySelector(".cit-book__cal");
    var nightsEl = form.querySelector("[data-nights]");
    var calBase = 0; // month offset of the left month
    /* The last month must be reachable as the LEFT month on a phone, where it is the only one
     * shown; on desktop two are shown, so the left one stops one earlier. */
    function shownMonths() {
      return window.matchMedia && window.matchMedia("(max-width: 559px)").matches ? 1 : 2;
    }
    function maxBaseNow() { return Math.max(0, horizon - shownMonths()); }

    function dowHeads() {
      // Monday-first narrow weekday letters in the page language (2026-01-05 is a Monday).
      var h = "";
      for (var i = 0; i < 7; i++) {
        var d = new Date(Date.UTC(2026, 0, 5 + i));
        h += '<span class="cit-book__dow">' +
          esc(d.toLocaleDateString(LANG, { weekday: "narrow", timeZone: "UTC" })) + "</span>";
      }
      return h;
    }
    /* Every night of [from, to) is free — `to` itself is the departure, not a night. */
    function nightsFree(from, to) {
      for (var i = 0; shift(from, i) < to; i++) {
        if (blocked[shift(from, i)]) return false;
      }
      return true;
    }
    function monthHtml(mOffset) {
      var now = new Date(todayISO() + "T00:00:00Z");
      var first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + mOffset, 1));
      var y = first.getUTCFullYear(), m = first.getUTCMonth();
      var label = first.toLocaleDateString(LANG, { year: "numeric", month: "long", timeZone: "UTC" });
      var daysIn = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      var lead = (first.getUTCDay() + 6) % 7;
      var a = form.from.value, b = form.to.value;
      var cells = "";
      for (var i = 0; i < lead; i++) cells += "<span></span>";
      for (var day = 1; day <= daysIn; day++) {
        var isoDay = y + "-" + String(m + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
        var busy = !!blocked[isoDay];
        var viaPortal = demo && busy && !!portalDays[isoDay];
        var off = isoDay < earliest || isoDay > latest;
        // Elek 2026-10-11 K5: the DEPARTURE day is not a night of the stay — the first
        // night of someone else's booking is a valid checkout day (same-day turnover; the
        // server already accepts it). Once an arrival is picked, a busy day stays tappable
        // as the departure when every night before it is free.
        var out = busy && a && !b && isoDay > a && nightsFree(a, isoDay);
        // Elek F-2: after the arrival, a departure that would make the stay too short is not
        // offered — the guest sees the minimum while choosing, not after submitting.
        var shortMin = a && !b && isoDay > a ? minFor(a, isoDay) : 0;
        var short = shortMin > 0 && nights(a, isoDay) < shortMin;
        if (short) out = false;
        var cls = "cit-book__day" +
          (short ? " cit-book__day--short" : "") +
          (busy ? " cit-book__day--busy" : "") +
          (out ? " cit-book__day--out" : "") +
          (viaPortal ? " cit-book__day--portal" : "") +
          (a && isoDay === a ? " cit-book__day--sel" : "") +
          (b && isoDay === b ? " cit-book__day--sel" : "") +
          (a && b && isoDay > a && isoDay < b ? " cit-book__day--range" : "");
        cells += '<button type="button" class="' + cls + '" data-day="' + isoDay + '"' +
          ((busy && !out) || off || short ? " disabled" : "") +
          ' aria-label="' + isoDay + (busy ? " — " + (viaPortal ? tr("a portálon foglalták") : tr("foglalt")) : "") +
          (short && !busy ? ", " + trn("legalább {n} éjszaka", shortMin).replace("{n}", shortMin) : "") +
          (out ? ", " + tr("távozási napnak választható") : "") + '">' + day + "</button>";
      }
      return '<div class="cit-book__month"><p class="cit-book__mlabel">' + esc(label) + "</p>" +
        '<div class="cit-book__mgrid">' + dowHeads() + cells + "</div></div>";
    }
    function renderCal() {
      calWrap.innerHTML =
        '<div class="cit-book__calhead">' +
        '<button type="button" class="cit-book__calnav" data-calnav="-1" aria-label="' + tr("Előző hónap") + '"' +
        (calBase <= 0 ? " disabled" : "") + ">" + SVG_CHEV + "</button>" +
        '<span class="cit-book__callabel">' + tr("Válassza ki az érkezés és a távozás napját") + "</span>" +
        '<button type="button" class="cit-book__calnav cit-book__calnav--next" data-calnav="1" aria-label="' + tr("Következő hónap") + '"' +
        (calBase >= maxBaseNow() ? " disabled" : "") + ">" + SVG_CHEV + "</button>" +
        "</div>" +
        '<div class="cit-book__months">' + monthHtml(calBase) + monthHtml(calBase + 1) + "</div>" +
        '<div class="cit-book__legend">' +
        '<span class="cit-book__lg cit-book__lg--free"></span>' + tr("szabad") +
        '<span class="cit-book__lg cit-book__lg--busy"></span>' + tr("foglalt") +
        (demo ? '<span class="cit-book__lg cit-book__lg--portal"></span>' + tr("a portálon foglalták") : "") +
        (demo ? " · " + tr("minta-foglaltság") : "") +
        "</div>";
      // The nights counter turns two dates into the thing the guest actually
      // pictures ("3 éjszaka"), right where the range is shown.
      if (nightsEl) {
        var a = form.from.value, b = form.to.value;
        var n = a && b ? nights(a, b) : 0;
        // Elek F-2: between the two taps the strip says the minimum for this arrival.
        var minA = a && !b ? minFor(a, shift(a, 1)) : 0;
        nightsEl.textContent = n > 0
          ? trn("{n} éjszaka", n).replace("{n}", n)
          : minA > 1 ? trn("legalább {n} éjszaka", minA).replace("{n}", minA) : "";
        if (multi) renderRooms();
        renderQuote(a, b, n);
      }
    }
    calWrap.addEventListener("click", function (e) {
      var nav = e.target.closest("[data-calnav]");
      if (nav && !nav.disabled) {
        calBase = Math.min(maxBaseNow(), Math.max(0, calBase + Number(nav.getAttribute("data-calnav"))));
        renderCal();
        return;
      }
      var btn = e.target.closest("[data-day]");
      if (!btn || btn.disabled) return;
      var day = btn.getAttribute("data-day");
      var a = form.from.value, b = form.to.value;
      if (!a || (a && b) || day <= a) {
        form.from.value = day;
        form.to.value = "";
      } else {
        form.to.value = day;
      }
      validate();
      renderCal();
    });
    /* Elek FK-008 E3 (2026-09-24): a date typed into the field left the calendar
     * on the opening months, so the busy day the note complained about was never
     * in view. Only a TYPED date snaps the calendar — a nav click keeps the month
     * the guest paged to. */
    function snapCalTo(iso) {
      if (!iso) return;
      var now = new Date(todayISO() + "T00:00:00Z"), d = new Date(iso + "T00:00:00Z");
      var off = (d.getUTCFullYear() - now.getUTCFullYear()) * 12 + (d.getUTCMonth() - now.getUTCMonth());
      /* Elek (Myrna Haus, 2026-09-28, vendeg-foglalt-napok.png): on a phone only ONE month is
       * shown (cit-modules.css hides the second under 560 px), so "already in view" must not
       * count the hidden second month — an October date typed in September stayed hidden. */
      if (off < calBase || off > calBase + shownMonths() - 1) calBase = Math.min(maxBaseNow(), Math.max(0, off));
    }
    form.from.addEventListener("change", function () { snapCalTo(form.from.value); renderCal(); });
    form.to.addEventListener("change", function () { snapCalTo(form.to.value); renderCal(); });
    renderCal();
    loadAvailability();

    // ── PHONE: TWO STEPS (owner's choice "B", 2026-09-26; contract:
    //    design-refs/tenant-site/booking-mobile-two-step/README.md). Measured on 38 mocks:
    //    the error sentence sat ~750px under the date strip and the price ~700px from the
    //    send button — a guest on a phone never saw them together. Step 1 = calendar + dates
    //    + status + price + one "go" button; step 2 = a summary strip + the fields + send.
    //    Desktop keeps the approved two-column layout: the CSS scopes all of this to
    //    narrow widths, and the DOM below is inert there (hidden).
    var calcol = form.querySelector(".cit-book__calcol");
    var formcol = form.querySelector(".cit-book__formcol");
    var status = document.createElement("p");
    status.className = "cit-book__status";
    status.setAttribute("role", "status");
    status.hidden = true;
    form.querySelector(".cit-book__dates").insertAdjacentElement("afterend", status);
    var go = document.createElement("button");
    go.type = "button";
    go.className = "cit-book__go";
    calcol.appendChild(go);
    var sum = document.createElement("div");
    sum.className = "cit-book__sum";
    formcol.insertAdjacentElement("afterbegin", sum);
    /* KONTRAKTUS ② (booking-unit-default): on a phone the unit picker LEADS step 1, above
     * the calendar — the busy nights and the price both depend on it, so it has to be
     * chosen before the dates. Measured before: 0×0 in step 1, visible only in step 2,
     * after the guest had picked dates on another unit's calendar. The same element
     * MOVES (one <select>, one name="unit", one change listener); on a wide screen it
     * returns to its place in the form column. The width is the stylesheet's two-step
     * breakpoint, so the picker and the steps can never disagree about "phone". */
    var unitField = roomList && roomList.closest(".cit-book__field");
    var unitHome = unitField && unitField.parentNode;
    var phoneMq = window.matchMedia ? window.matchMedia("(max-width: 559px)") : null;
    function placeUnit() {
      if (!unitField) return;
      if (phoneMq && phoneMq.matches) {
        // ADR-0393: the rooms follow the dates (plan B) — after the calendar, before the price.
        if (roomList) {
          var qb = form.querySelector("[data-quote]");
          if (unitField.nextSibling !== qb) qb.parentNode.insertBefore(unitField, qb);
        } else if (unitField.parentNode !== calcol) calcol.insertBefore(unitField, calcol.firstChild);
      } else if (unitField.parentNode !== unitHome) {
        unitHome.insertBefore(unitField, unitHome.firstChild);
      }
    }
    placeUnit();
    if (phoneMq) {
      if (phoneMq.addEventListener) phoneMq.addEventListener("change", placeUnit);
      else if (phoneMq.addListener) phoneMq.addListener(placeUnit);
    }
    function syncSteps() {
      var a = form.from.value, b = form.to.value;
      // The widget's own sentence, mirrored beside the dates — one source, one rule (say()).
      var err = note.classList.contains("cit-book__note--err");
      status.textContent = err ? note.textContent : "";
      status.hidden = !err;
      var n = nightsEl ? nightsEl.textContent : "";
      /* Elek 10-17 (Józsi): a dimmed button that did nothing on a tap left the guest
       * stuck — with no room ticked it stays live and leads to the list instead. */
      go.disabled = !(a && b) || err;
      go.textContent = err
        ? tr("Javítsa a dátumot a folytatáshoz")
        : needRoom()
        ? tr("Jelöljön ki legalább egy szobát")
        : a && b
          ? trn("Tovább a kérés adataihoz ({n})", n).replace("{n}", n)
          : tr("Válassza ki a napokat a naptárban");
      var q = form.querySelector("[data-quote]");
      // ADR-0393: a PARTIAL quote (a room without a price) keeps its lines and subtotal.
      var ask = q && q.querySelector(".cit-book__ask:not(.cit-book__ask--part)");
      var part = q && q.querySelector(".cit-book__ask--part");
      var tot = q && q.querySelector(".cit-book__qtotal");
      /* Elek V-3: the on-site tax line rides into the phone's step-2 summary too, and it
       * follows the guest stepper below it (the stepper re-renders the quote box). */
      var later = !demo && !ask && q && q.querySelector(".cit-book__later");
      /* Elek 10-13 V-1: the bar is ITEMISED like the desktop box — a meal surcharge that
       * only shows up as a bigger number is a number the guest cannot check. */
      var qlines = !ask && q ? q.querySelectorAll(".cit-book__qline") : [];
      var itemised = "";
      for (var qi = 0; qi < qlines.length; qi++) itemised += '<span class="cit-book__sumline">' + qlines[qi].innerHTML + "</span>";
      /* KONTRAKTUS ③ (booking-unit-default): with several units the summary names the one
       * the request is for — the picker is no longer on this step to say it. */
      var unitName = "";
      if (multi) unitName = pickedUnits().map(function (u) { return u.name; }).join(", ");
      sum.innerHTML = a && b
        ? (unitName ? '<span class="cit-book__sumunit">' + esc(unitName) + "</span>" : "") +
          "<b>" + esc(huDay(a)) + " → " + esc(huDay(b)) + " · " + esc(n) + "</b>" +
          itemised +
          // the total line is mirrored as MARKUP (not textContent): the amount keeps its .cit-amt element
          '<span class="cit-book__sumtotal">' + (ask ? tr("Egyedi ár — a szállásadó árajánlattal válaszol") : tot ? tot.innerHTML : "") + "</span>" +
          (part ? '<span class="cit-book__sumline">' + esc(part.querySelector("b").textContent) + "</span>" : "") +
          (later ? '<span class="cit-book__sumtax">' + later.innerHTML + "</span>" : "") +
          '<button type="button" class="cit-book__edit">' + tr("Módosítom a napokat") + "</button>"
        : "";
    }
    new MutationObserver(syncSteps).observe(note, { childList: true, characterData: true, subtree: true, attributes: true });
    /* Elek 10-13 V-1 (BLOCKER): the summary bar mirrors the quote box, but it only
     * re-synced on the steppers' clicks and the dates — the meal <select> re-rendered the
     * box and left the bar on the stay-only total (68 000 shown, 90 500 sent). The bar now
     * follows the BOX itself: whatever re-renders the quote, the bar re-reads it. */
    var quoteBox = form.querySelector("[data-quote]");
    if (quoteBox) new MutationObserver(syncSteps).observe(quoteBox, { childList: true, characterData: true, subtree: true });
    form.from.addEventListener("change", syncSteps);
    form.to.addEventListener("change", syncSteps);
    calWrap.addEventListener("click", function () { setTimeout(syncSteps, 0); });
    if (roomList) roomList.addEventListener("change", function () { setTimeout(syncSteps, 0); });
    if (roomList) roomList.addEventListener("click", function () { setTimeout(syncSteps, 0); });
    form.querySelectorAll(".cit-book__step").forEach(function (btn) { btn.addEventListener("click", function () { setTimeout(syncSteps, 0); }); });
    /* Elek 10-17 (Józsi, 390 px): after the second date tap nothing on the screen said that a
     * room comes next — the list sat below the fold. On a phone the list is brought into
     * view, its first free tick focused. */
    function leadToRooms() {
      if (!unitField || !needRoom() || !(phoneMq && phoneMq.matches)) return;
      unitField.scrollIntoView({ block: "center", behavior: "smooth" });
      var cb = unitField.querySelector("[data-cit-room-pick]:not([disabled])");
      if (cb && cb.focus) cb.focus({ preventScroll: true });
      // A visible answer even when the list is already in view (Elek 10-17, Józsi).
      unitField.classList.add("cit-book__rooms--nudge");
      setTimeout(function () { unitField.classList.remove("cit-book__rooms--nudge"); }, 1800);
    }
    calWrap.addEventListener("click", function (e) {
      if (e.target.closest("[data-day]") && form.from.value && form.to.value) setTimeout(leadToRooms, 0);
    });
    go.addEventListener("click", function () {
      if (go.disabled) return;
      if (needRoom()) return leadToRooms();
      form.classList.add("cit-book--step2");
      syncSteps();
      formcol.scrollIntoView({ block: "start" });
      var first = formcol.querySelector("select, input");
      if (first && first.focus) first.focus({ preventScroll: true });
    });
    sum.addEventListener("click", function (e) {
      if (!e.target.closest(".cit-book__edit")) return;
      form.classList.remove("cit-book--step2");
      calWrap.scrollIntoView({ block: "start" });
    });
    syncSteps();

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!validate()) return;
      if (!form.from.value || !form.to.value) return say(tr("Adja meg az érkezés és a távozás napját."), true);
      if (demo) {
        // The full experience minus the send: the lead sees exactly what their guest
        // would see, and nothing leaves the page (no endpoint exists for it anyway).
        /* ⛔ INVARIÁNS (tulaj, 2026-09-26): a küldő gomb és a próba-nyugta EGY folyamatról
         * beszél. Mérve előtte: a gomb „Árajánlatot kérek", a nyugta „amikor a vendége
         * foglal… Ön igazolja vissza" — egy képernyőn két folyamat. A minta-árlista a
         * foglalás-utat játssza; ha az árajánlat-mód mégis előáll (askMode), a nyugta is
         * arról szól — a kettőt UGYANAZ az állapot vezérli, nem két külön felirat.
         * Őr: scripts/mock-booking-sample-check.mts (ültetett eltérés → piros). */
        var qa = form.from.value, qb = form.to.value, qn = nights(qa, qb);
        var dq = askMode ? null : quoteFor(qa, qb);
        var unitName = "";
        units.forEach(function (u) { if (u.id === currentUnit()) unitName = u.name; });
        if (multi) unitName = pickedUnits().map(function (u) { return u.name; }).join(", ");
        function rrow(label, value) {
          return '<span class="cit-book__rrow"><span>' + label + "</span><b>" + esc(value) + "</b></span>";
        }
        var facts =
          '<div class="cit-book__receipt">' +
          rrow(tr("Időszak"), huDay(qa) + " — " + huDay(qb)) +
          rrow(tr("Éjszakák"), trn("{n} éj", qn).replace("{n}", qn)) +
          rrow(tr("Létszám"), headcount(guests, kids)) +
          (unitName ? rrow(multi && pickedUnits().length > 1 ? tr("Szobák") : tr("Egység"), unitName) : "") +
          (dq
            ? '<span class="cit-book__qtotal">' + tr("Összesen (minta-ár):") + " <b>" + moneyHtml(dq.total, pricing.currency) + "</b></span>"
            : "") +
          "</div>";
        slot.innerHTML =
          '<div class="cit-book cit-book--done" data-cit-done="' + (askMode ? "ask" : "book") + '"><p class="cit-book__title">' + SVG_CAL +
          "<span>" + (askMode ? tr("Így néz ki, amikor a vendége árajánlatot kér") : tr("Így néz ki, amikor a vendége foglal")) + "</span></p>" +
          '<p class="cit-book__note">' +
          (askMode
            ? tr("Ez kipróbálás volt — nem küldtünk el semmit. Az éles oldalon a kérés e-mailben Önhöz érkezik, és Ön árajánlattal válaszol.")
            : tr("Ez kipróbálás volt — nem küldtünk el semmit. Az éles oldalon a kérés e-mailben Önhöz érkezik, és Ön igazolja vissza.")) +
          "</p>" + facts + "</div>";
        showReceipt();
        return;
      }
      /* Elek F-6 (2026-10-14): one error at a time, and the field it was about was not
       * marked — the guest fixed the name, sent, then learnt about the phone. Every missing
       * field is said at once, marked (aria-invalid + the error ring), and the first one
       * gets the focus. The marks clear as the guest types. */
      var bad = [];
      if (!form.name.value.trim()) bad.push([form.name, tr("Kérjük, adja meg a nevét.")]);
      if (!form.email.value.trim()) bad.push([form.email, tr("Kérjük, adja meg az e-mail címét.")]);
      else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.value.trim())) bad.push([form.email, tr("Kérjük, adjon meg egy érvényes e-mail címet.")]);
      // Phone is required (owner decree): the owner often needs to ask something
      // before confirming, and an unanswered e-mail kills the booking. The server
      // enforces the same rule — this only spares the guest a round-trip.
      if (form.phone.value.replace(/\D/g, "").length < 6) {
        bad.push([form.phone, tr("Kérjük, adja meg a telefonszámát — a visszaigazoláshoz szükség lehet rá.")]);
      }
      [form.name, form.email, form.phone].forEach(function (f) { f.removeAttribute("aria-invalid"); });
      if (bad.length) {
        bad.forEach(function (b) { b[0].setAttribute("aria-invalid", "true"); });
        sayAll(bad.map(function (b) { return b[1]; }));
        bad[0][0].focus();
        return;
      }

      submit.disabled = true;
      say(tr("Küldés…"), false);
      var body = new URLSearchParams({
        from: form.from.value,
        to: form.to.value,
        guests: String(guests),
        // ADR-0378: the server recomputes the meal lines from its own setting.
        meal: mealsHere() ? chosenMeal() : "",
        children: String(kids),
        name: form.name.value,
        email: form.email.value,
        phone: form.phone.value,
        message: form.message.value,
      });
      // ADR-0393: `unit` repeated, one per ticked room, in the owner's order.
      (multi ? pickedUnits().map(function (u) { return u.id; }) : [currentUnit()]).forEach(function (id) {
        body.append("unit", id);
      });
      fetch(API_BASE + "/api/foglalas", {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: body.toString(),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (out) {
          if (out.ok && out.j && out.j.ok) {
            // Replace the form: the guest is done, and a lingering form invites a
            // second identical request. An older server that sends no `summary`
            // still gets a working (if terse) reply — never a blank slot.
            slot.innerHTML = out.j.summary
              ? receiptHtml(out.j.summary)
              : '<div class="cit-book cit-book--done"><p class="cit-book__title">' + SVG_CAL +
                "<span>" + tr("Elküldtük a kérését") + "</span></p>" +
                '<p class="cit-book__note">' +
                tr("A szállásadó személyesen igazolja vissza. Amint döntött, azonnal e-mailt küldünk.") +
                "</p>" + homeLinkHtml() + "</div>";
            // ⛔ MÉRVE (B8, 2026-09-14): the receipt REPLACES a tall form with a short
            // card, so everything above it moves up while the scroll position stays —
            // on a page that has anything under the booking card (every real site has a
            // footer) the receipt landed 678 px ABOVE the viewport at 390 px, 35 px at
            // 1280 px. The guest paid attention, pressed send, and saw the next section:
            // no confirmation, no error, nothing. A short test page hides this, because
            // the document shrinks and the browser CLAMPS the scroll back into view.
            showReceipt();
            return;
          }
          submit.disabled = false;
          // Elek F-6: every server error, not just the first one.
          sayAll(out.j && out.j.errors && out.j.errors.length ? out.j.errors : [tr("Nem sikerült elküldeni. Kérjük, próbálja újra.")]);
        })
        .catch(function () {
          submit.disabled = false;
          say(tr("Nem sikerült elküldeni. Kérjük, próbálja újra."), true);
        });
    });
  }

  // ── booking / enquiry module ────────────────────────────────────────────────
  register("booking", function mountBooking(slot) {
    // ADR-0062: the slim jump-band stays static — the full widget lives in #cit-booking.
    if (slot.getAttribute("data-cit-variant") === "cta") return;
    if (slot.getAttribute("data-cit-variant") === "request") return mountRequest(slot);
    // Approved contract (owner "B", 2026-09-08 — design-refs/tenant-site/enquiry-card):
    // compact start (dates + guests), the contact block opens after a valid date
    // pair, submit is a REAL server call (POST /api/erdeklodes) — never mailto
    // (measured dead end: no mail client, no contact data collected).
    var variant = slot.getAttribute("data-cit-variant") === "bar" ? "bar" : "card";
    var title = slot.getAttribute("data-cit-title") || tr("Foglalási igény");
    var demo = slot.getAttribute("data-cit-demo") === "1";

    var form = document.createElement("form");
    form.className = "cit-book cit-book--" + variant;
    form.setAttribute("novalidate", "");
    form.innerHTML =
      '<p class="cit-book__title">' + SVG_CAL + "<span>" + esc(title) + "</span></p>" +
      '<div class="cit-book__fields">' +
      '<div class="cit-book__field"><label class="cit-book__label">' + tr("Érkezés") + "</label>" +
      '<input class="cit-book__input" type="date" name="checkin" min="' + todayISO() + '"></div>' +
      '<div class="cit-book__field"><label class="cit-book__label">' + tr("Távozás") + "</label>" +
      '<input class="cit-book__input" type="date" name="checkout" min="' + todayISO() + '"></div>' +
      '<div class="cit-book__field"><label class="cit-book__label">' + tr("Vendégek") + "</label>" +
      '<div class="cit-book__stepper" role="group" aria-label="' + tr("Vendégek száma") + '">' +
      '<button class="cit-book__step" type="button" data-step="-1" aria-label="' + tr("kevesebb") + '">−</button>' +
      '<span class="cit-book__count" data-guests>2</span>' +
      '<button class="cit-book__step" type="button" data-step="1" aria-label="' + tr("több") + '">+</button>' +
      "</div></div></div>" +
      '<div class="cit-book__fields" data-contact hidden>' +
      '<div class="cit-book__field"><label class="cit-book__label">' + tr("Az Ön neve") + "</label>" +
      '<input class="cit-book__input" type="text" name="name" autocomplete="name"></div>' +
      '<div class="cit-book__field"><label class="cit-book__label">' + tr("E-mail cím") + "</label>" +
      '<input class="cit-book__input" type="email" name="email" autocomplete="email"></div>' +
      '<div class="cit-book__field"><label class="cit-book__label">' + tr("Telefon (e-mail helyett is jó)") + "</label>" +
      '<input class="cit-book__input" type="tel" name="phone" autocomplete="tel"></div>' +
      "</div>" +
      '<button class="cit-book__submit" type="submit">' + tr("Érdeklődés küldése") + "</button>" +
      '<p class="cit-book__note">' + tr("Előzetes érdeklődés — nem végleges foglalás. A szállásadó hamarosan válaszol Önnek.") + "</p>" +
      // The legal line lives OUTSIDE the status note: the status text replaces the
      // note on every step, and the data-use sentence must not vanish exactly when
      // the guest is asked for personal data (ADR-0110).
      '<p class="cit-book__note cit-book__note--legal">' + tr("A megadott adatait a kérés megválaszolására használjuk.") +
      ' <a href="' + API_BASE + '/adatvedelem">' + tr("Adatkezelési tájékoztató") + "</a></p>";

    // keep any author-provided fallback markup out; replace slot contents
    slot.textContent = "";
    slot.appendChild(form);

    var countEl = form.querySelector("[data-guests]");
    var note = form.querySelector(".cit-book__note");
    var noteHome = note.innerHTML;
    var contact = form.querySelector("[data-contact]");
    var submit = form.querySelector(".cit-book__submit");
    var guests = 2;

    function say(msg, isErr) {
      note.classList.toggle("cit-book__note--err", !!isErr);
      if (msg === null) note.innerHTML = noteHome;
      else note.textContent = msg;
    }

    form.querySelectorAll(".cit-book__step").forEach(function (btn) {
      btn.addEventListener("click", function () {
        guests = Math.min(20, Math.max(1, guests + Number(btn.getAttribute("data-step"))));
        countEl.textContent = String(guests);
      });
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var ci = form.checkin.value;
      var co = form.checkout.value;
      if (!ci) return say(tr("Adja meg az érkezés napját."), true);
      if (!co) return say(tr("Adja meg a távozás napját."), true);
      if (co <= ci) return say(tr("A távozás legyen későbbi az érkezésnél."), true);
      if (contact.hidden) {
        // Contract step 1: valid dates first, then the card asks who to answer.
        contact.hidden = false;
        say(tr("Már csak az elérhetősége hiányzik, hogy a szállásadó válaszolni tudjon."), false);
        form.name.focus();
        return;
      }
      if (!form.name.value.trim()) return say(tr("Kérjük, adja meg a nevét."), true);
      var em = form.email.value.trim();
      var ph = form.phone.value.replace(/\D/g, "");
      if (!em && !ph) {
        return say(tr("Adjon meg e-mail címet vagy telefonszámot — enélkül a szállásadó nem tud válaszolni."), true);
      }
      if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) {
        return say(tr("Kérjük, adjon meg egy érvényes e-mail címet."), true);
      }
      if (!em && ph.length < 8) return say(tr("A telefonszám túl rövid."), true);

      function done(titleText, noteText) {
        slot.innerHTML =
          '<div class="cit-book cit-book--' + variant + ' cit-book--done"><p class="cit-book__title">' + SVG_CAL +
          "<span>" + titleText + "</span></p>" +
          '<p class="cit-book__note">' + noteText + "</p></div>";
      }
      if (demo) {
        // Mock / tenant preview: the full experience minus the send.
        done(
          tr("Így néz ki, amikor a vendége érdeklődik"),
          tr("Ez kipróbálás volt — nem küldtünk el semmit. Az éles oldalon az érdeklődés e-mailben Önhöz érkezik, és Ön válaszol a vendégnek.")
        );
        return;
      }
      submit.disabled = true;
      say(tr("Küldés…"), false);
      var body = new URLSearchParams({
        from: ci,
        to: co,
        guests: String(guests),
        name: form.name.value,
        email: form.email.value,
        phone: form.phone.value,
      });
      fetch(API_BASE + "/api/erdeklodes", {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: body.toString(),
      })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (out) {
          if (out.ok && out.j && out.j.ok) {
            done(
              tr("Köszönjük! Az érdeklődését elküldtük a szállásadónak"),
              tr("A szállásadó a megadott elérhetőségén jelentkezik — jellemzően még aznap.")
            );
            return;
          }
          submit.disabled = false;
          var errs = out.j && out.j.errors && out.j.errors.length ? out.j.errors[0] : tr("Nem sikerült elküldeni. Kérjük, próbálja újra.");
          say(errs, true);
        })
        .catch(function () {
          submit.disabled = false;
          say(tr("Nem sikerült elküldeni. Kérjük, próbálja újra."), true);
        });
    });
  });

  // ── per-room price switcher (owner decree 2026-08-23) ───────────────────────
  // With several rooms a stacked list of price tables asks the guest to hunt for
  // the one they care about. The runtime turns the room names into tabs and shows
  // one table at a time. Progressive enhancement: without JS every block stays
  // visible under its heading, so no price is ever hidden behind a script.
  register("pricing", function mountPricing(slot) {
    var wrap = slot.querySelector(".cit-price");
    if (!wrap || wrap.querySelector(".cit-price__tabs")) return;
    var units = [].slice.call(wrap.querySelectorAll(".cit-price__unit"));
    if (units.length < 2) return; // one room needs no switcher

    var tabs = document.createElement("div");
    tabs.className = "cit-price__tabs";
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", tr("Válasszon szobát"));

    function select(i) {
      units.forEach(function (u, idx) { u.hidden = idx !== i; });
      [].slice.call(tabs.children).forEach(function (b, idx) {
        b.setAttribute("aria-selected", idx === i ? "true" : "false");
        b.tabIndex = idx === i ? 0 : -1;
      });
    }

    units.forEach(function (u, i) {
      var name = u.getAttribute("data-cit-unit") ||
        (u.querySelector(".cit-price__name") || {}).textContent || String(i + 1);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "cit-price__tab";
      b.setAttribute("role", "tab");
      b.textContent = name;
      b.addEventListener("click", function () { select(i); });
      b.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        e.preventDefault();
        var next = (i + (e.key === "ArrowRight" ? 1 : units.length - 1)) % units.length;
        select(next);
        tabs.children[next].focus();
      });
      tabs.appendChild(b);
    });

    wrap.classList.add("cit-price--tabbed");
    wrap.insertBefore(tabs, wrap.firstChild);
    select(0);
  });

  // ── gallery lightbox module ─────────────────────────────────────────────────
  // Progressive enhancement (UI-CONTRACT §B): the gallery markup is authored
  // in-skin by the generator (real photos in a mosaic/bento/carousel). The slot
  // carries data-cit-module="gallery"; this handler ATTACHES a lightbox on top of
  // the existing <img>s — it never replaces content, so the photos stay visible
  // without JS (no empty band). One shared overlay serves every gallery on the
  // page. Honesty: it only magnifies the real photos already present.
  var lb = null; // singleton overlay, lazily built on first open

  function ensureLightbox() {
    if (lb) return lb;
    var root = document.createElement("div");
    root.className = "cit-lb";
    root.setAttribute("aria-hidden", "true");
    root.innerHTML =
      '<div class="cit-lb__scrim" data-lb="close"></div>' +
      '<button class="cit-lb__btn cit-lb__btn--close" type="button" data-lb="close" aria-label="' + tr("Bezárás") + '">' + SVG_X + "</button>" +
      '<button class="cit-lb__btn cit-lb__btn--prev" type="button" data-lb="prev" aria-label="' + tr("Előző kép") + '">' + SVG_CHEV + "</button>" +
      '<button class="cit-lb__btn cit-lb__btn--next" type="button" data-lb="next" aria-label="' + tr("Következő kép") + '">' + SVG_CHEV + "</button>" +
      '<figure class="cit-lb__stage" role="dialog" aria-modal="true" aria-label="' + tr("Galéria — nagyított kép") + '">' +
      '<img class="cit-lb__img" alt="">' +
      '<figcaption class="cit-lb__cap"></figcaption>' +
      "</figure>" +
      '<span class="cit-lb__count" aria-hidden="true"></span>';
    document.body.appendChild(root);

    var imgEl = root.querySelector(".cit-lb__img");
    var capEl = root.querySelector(".cit-lb__cap");
    var countEl = root.querySelector(".cit-lb__count");
    var state = { items: [], i: 0, opener: null };

    function show() {
      var it = state.items[state.i];
      if (!it) return;
      imgEl.src = it.src;
      imgEl.alt = it.alt;
      capEl.textContent = it.alt;
      capEl.style.display = it.alt ? "" : "none";
      countEl.textContent = state.i + 1 + " / " + state.items.length;
      var many = state.items.length > 1;
      root.querySelector(".cit-lb__btn--prev").style.display = many ? "" : "none";
      root.querySelector(".cit-lb__btn--next").style.display = many ? "" : "none";
      countEl.style.display = many ? "" : "none";
    }
    function open(items, i, opener) {
      state.items = items;
      state.i = i;
      state.opener = opener || null;
      show();
      root.setAttribute("data-open", "");
      root.setAttribute("aria-hidden", "false");
      syncScrollLock();
      root.querySelector(".cit-lb__btn--close").focus();
    }
    function close() {
      root.removeAttribute("data-open");
      root.setAttribute("aria-hidden", "true");
      syncScrollLock();
      imgEl.src = "";
      if (state.opener && state.opener.focus) state.opener.focus();
    }
    function step(d) {
      if (state.items.length < 2) return;
      state.i = (state.i + d + state.items.length) % state.items.length;
      show();
    }

    root.addEventListener("click", function (e) {
      var t = e.target.closest("[data-lb]");
      if (!t) return;
      var a = t.getAttribute("data-lb");
      if (a === "close") close();
      else if (a === "prev") step(-1);
      else if (a === "next") step(1);
    });
    document.addEventListener("keydown", function (e) {
      if (!root.hasAttribute("data-open")) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
    });

    lb = { open: open };
    return lb;
  }

  var photoList; // undefined = not read yet, null = the page carries none
  function sitePhotoList() {
    if (photoList !== undefined) return photoList;
    photoList = null;
    var el = document.querySelector("script[data-cit-photos]");
    if (!el) return photoList;
    try {
      var arr = JSON.parse(el.textContent || "[]");
      if (Array.isArray(arr) && arr.length) {
        photoList = arr
          .filter(function (p) { return p && typeof p.src === "string" && p.src; })
          .map(function (p) { return { src: p.src, alt: typeof p.alt === "string" ? p.alt : "" }; });
      }
    } catch (e) { photoList = null; }
    return photoList;
  }
  function indexOfSrc(list, src) {
    if (!src) return -1;
    for (var k = 0; k < list.length; k++) if (list[k].src === src) return k;
    return -1;
  }

  register("gallery", function mountGallery(slot) {
    var imgs = [].slice.call(slot.querySelectorAll("img"));
    if (!imgs.length) return; // nothing to enhance — leave the in-skin markup as is
    var own = imgs.map(function (im) {
      return { src: im.getAttribute("data-cit-full") || im.currentSrc || im.src, alt: im.getAttribute("alt") || "" };
    });
    // The page's FULL photo list (render.ts withGalleryPhotoList): the grid shows what the
    // design holds, the lightbox pages through every photo in the tenant's order. A photo
    // not on that list (or an older page without it) falls back to the slot's own photos.
    var all = sitePhotoList();
    function openAt(im, idx) {
      var at = all ? indexOfSrc(all, im.getAttribute("src")) : -1;
      if (at >= 0) ensureLightbox().open(all, at, im);
      else ensureLightbox().open(own, idx, im);
    }
    imgs.forEach(function (im, idx) {
      im.setAttribute("tabindex", "0");
      im.setAttribute("role", "button");
      if (!im.getAttribute("aria-label")) im.setAttribute("aria-label", (im.alt || tr("Kép")) + " — " + tr("nagyítás"));
      im.style.cursor = "zoom-in";
      // The tap is taken on the FIGURE when there is one: templates draw hover washes and
      // captions over the picture (fullbleed's ::after), and a tap that lands on those never
      // reached the <img> listener — the lightbox was dead on a phone (FK-010, 2026-09-26).
      var tap = im.parentElement && im.parentElement.tagName === "FIGURE" ? im.parentElement : im;
      tap.addEventListener("click", function () { openAt(im, idx); });
      im.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openAt(im, idx); }
      });
    });
    mountGalleryStrip(slot);
    mountGalleryExpand(slot);
  });

  // ── gallery: every photo reachable (contract design-refs/tenant-site/gallery-cap) ──
  // The slot holds EVERY photo (the lightbox above pages through all); these two
  // enhance how the page SHOWS them. Each sets [data-on] on its own box: the CSS keys
  // on it, so without JS the strip stays a native swipe row and the expander shows
  // every card — no dead arrows, no photo out of reach.
  function ownOrInside(slot, sel) { return slot.matches(sel) ? slot : slot.querySelector(sel); }

  function wirePager(box, count, go) {
    var pv = box.querySelector("[data-cit-gprev]"), nx = box.querySelector("[data-cit-gnext]"), ct = box.querySelector("[data-cit-gcount]");
    if (!pv || !nx || !ct) return null;
    pv.addEventListener("click", function () { go(-1); });
    nx.addEventListener("click", function () { go(1); });
    var pager = box.querySelector("[data-cit-gpager]");
    if (pager) pager.hidden = false;
    return function show(i, atEnd) {
      ct.textContent = (i + 1) + " / " + count;
      pv.disabled = i === 0;
      nx.disabled = atEnd;
    };
  }

  // organic C — one swipeable row; arrows + „1 / N”, first/last arrow disabled at the ends.
  function mountGalleryStrip(slot) {
    var box = ownOrInside(slot, "[data-cit-gstrip]");
    var track = box && box.querySelector("[data-cit-gtrack]");
    if (!track) return;
    var items = [].slice.call(track.children);
    if (items.length < 2) return;
    function at() {
      var x = track.scrollLeft, best = 0, d = 1e9, base = items[0].offsetLeft;
      items.forEach(function (it, i) { var dd = Math.abs(it.offsetLeft - base - x); if (dd < d) { d = dd; best = i; } });
      return best;
    }
    function atEnd() { return track.scrollLeft + track.clientWidth >= track.scrollWidth - 4; }
    var show = wirePager(box, items.length, function (k) {
      var i = Math.max(0, Math.min(items.length - 1, at() + k));
      track.scrollTo({ left: items[i].offsetLeft - items[0].offsetLeft, behavior: "smooth" });
    });
    if (!show) return;
    function upd() { var end = atEnd(); show(end ? items.length - 1 : at(), end); }
    track.addEventListener("scroll", upd, { passive: true });
    window.addEventListener("resize", upd, { passive: true });
    box.setAttribute("data-on", "");
    upd();
  }

  // claymorphism C — the first cards show; the button opens the rest IN PLACE (no popup).
  function mountGalleryExpand(slot) {
    if (!slot.hasAttribute("data-cit-gexpandable") || !slot.id) return;
    var btn = document.querySelector('[data-cit-gexpand="' + slot.id + '"]');
    if (!btn) return;
    slot.setAttribute("data-on", "");
    btn.hidden = false;
    btn.addEventListener("click", function () {
      var open = !slot.hasAttribute("data-open");
      if (open) slot.setAttribute("data-open", ""); else slot.removeAttribute("data-open");
      btn.setAttribute("aria-expanded", String(open));
      btn.textContent = btn.getAttribute(open ? "data-less" : "data-more");
      if (!open) (slot.closest("section") || slot).scrollIntoView({ block: "start" });
    });
  }

  // ── room details popover (module: rooms) ────────────────────────────────────
  // APPROVED PLAN, variant B (owner, 2026-09-21). Contract + reference implementation:
  // assets/design-refs/tenant-site/rooms-card/{README.md,plan.html}.
  //
  // Progressive enhancement, the mountGallery way: the card markup is authored in-skin
  // by each template and is NEVER replaced. Every card carries a <details> with the
  // same content the popover shows, so without JS the guest opens it ON the card and
  // loses nothing; the card itself stays a real <a> to /apartman/<slug>, which is the
  // SEO entry point the popover must not cost us.
  //
  // ONE popover for the whole page, themed only from --cit-* → in-skin everywhere.
  var rd = null; // singleton, lazily built on first open

  /** Lift a card's <details> into a plain object, then take it out of the card.
   *  REMOVING it is deliberate: a collapsed <details> leaves text nodes with zero line
   *  boxes on the card, which the room-card overflow guard calls a defect — rightly. */
  function readRoomData(slot, shell, idx) {
    var det = slot.querySelector('[data-cit-roomdata="' + idx + '"]');
    var cover = shell.querySelector("img");
    var photos = [];
    if (cover) photos.push({ src: cover.getAttribute("data-cit-full") || cover.currentSrc || cover.src, alt: cover.alt || "" });
    var desc = "", empty = "", amHtml = "", amCount = 0, heading = "", priceNote = "";
    if (det) {
      det.querySelectorAll(".cit-rmore__ph img").forEach(function (im) {
        photos.push({ src: im.getAttribute("data-cit-full") || im.getAttribute("src"), alt: im.alt || "" });
      });
      var dEl = det.querySelector(".cit-rmore__desc");
      if (dEl) desc = dEl.textContent || "";
      var eEl = det.querySelector(".cit-rmore__empty");
      if (eEl) empty = eEl.textContent || "";
      var pnEl = det.querySelector(".cit-rmore__pricenote");
      if (pnEl) priceNote = pnEl.textContent || "";
      var hEl = det.querySelector(".cit-rmore__h");
      if (hEl) heading = hEl.textContent || "";
      var amEl = det.querySelector(".cit-rmore__am");
      if (amEl) { amHtml = amEl.innerHTML; amCount = amEl.children.length; }
      det.remove();
    }
    return {
      name: shell.getAttribute("data-cit-room-name") || "",
      cap: shell.getAttribute("data-cit-room-cap") || "",
      price: shell.getAttribute("data-cit-room-price") || "",
      whole: shell.getAttribute("data-cit-room-whole") === "1",
      // whole-unit-band: "Mind a N egység egyben" — the band states it, the popover repeats it.
      wholeAll: (shell.closest(".cit-wholeband") || shell).getAttribute("data-cit-whole-all") || "",
      wholeOnly: Boolean(shell.closest('.cit-wholeband[data-cit-whole-mode="main"]')),
      sample: shell.getAttribute("data-cit-room-sample") === "1",
      // ADR-0257: a room shown for presentation — the place is let only as one.
      show: shell.getAttribute("data-cit-room-show") === "1",
      unitId: shell.getAttribute("data-cit-room-unit") || "",
      photos: photos,
      desc: desc,
      empty: empty,
      heading: heading,
      priceNote: priceNote,
      amHtml: amHtml,
      amCount: amCount,
      href: shell.getAttribute("href") || "",
    };
  }

  function ensureRoomPopover() {
    if (rd) return rd;
    var root = document.createElement("div");
    root.className = "cit-rd";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-hidden", "true");
    root.innerHTML =
      '<div class="cit-rd__veil" data-rd="close"></div>' +
      '<div class="cit-rd__panel">' +
      '<button class="cit-rd__x" type="button" data-rd="close" aria-label="' + tr("Bezárás") + '">&times;</button>' +
      '<div class="cit-rd__body">' +
      '<div class="cit-rd__gal">' +
      '<div class="cit-rd__stage">' +
      '<div class="cit-rd__track"></div>' +
      '<button class="cit-rd__nav cit-rd__nav--prev" type="button" data-rd="prev" aria-label="' + tr("Előző kép") + '">&#8249;</button>' +
      '<button class="cit-rd__nav cit-rd__nav--next" type="button" data-rd="next" aria-label="' + tr("Következő kép") + '">&#8250;</button>' +
      '<span class="cit-rd__count"></span>' +
      '<button class="cit-rd__zoom" type="button" data-rd="zoom" aria-label="' + tr("Nagyítás") + '" title="' + tr("Nagyítás") + '">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button>' +
      "</div>" +
      '<div class="cit-rd__dots" aria-hidden="true"></div>' +
      '<div class="cit-rd__thumbs"></div>' +
      "</div>" +
      '<div class="cit-rd__txt">' +
      '<div class="cit-rd__brow"></div>' +
      "<h3></h3>" +
      '<p class="cit-rd__cap"></p>' +
      '<p class="cit-rd__price"></p>' +
      '<p class="cit-rd__pricenote"></p>' +
      '<p class="cit-rd__desc"></p>' +
      '<div class="cit-rd__amwrap"></div>' +
      '<p class="cit-rd__empty"></p>' +
      "</div>" +
      "</div>" +
      '<div class="cit-rd__cta"></div>' +
      "</div>";
    document.body.appendChild(root);

    var q = function (s) { return root.querySelector(s); };
    var track = q(".cit-rd__track"), thumbs = q(".cit-rd__thumbs"), count = q(".cit-rd__count"), dots = q(".cit-rd__dots");
    var state = { room: null, i: 0, opener: null };
    /** The picture on screen now (the lightbox opens from it). */
    function curImg() { var f = track.children[state.i]; return f ? f.querySelector("img") : null; }

    /* ⭐ PLAN szoba-galeria A (owner, 2026-12-04): the picture is NEVER cropped. Each
       photo sits whole (object-fit: contain) on a blurred copy of itself, in a native
       scroll-snap track — a phone swipes it, the arrows / thumbs / keys scroll it.
       The scroll position is the single source of the current index. */
    function slide(p, n) {
      var f = document.createElement("div");
      f.className = "cit-rd__ph";
      var bg = document.createElement("div");
      bg.className = "cit-rd__phbg";
      // ⛔ No `$` replacement patterns anywhere in this file: the server splices it into the
      // page with String.replace, which expands `$&` — measured 2026-12-04, it broke the page.
      bg.style.backgroundImage = 'url("' + String(p.src).replace(/["\\]/g, function (c) { return "\\" + c; }) + '")';
      var im = document.createElement("img");
      im.className = "cit-rd__img";
      im.src = p.src; im.alt = p.alt || "";
      if (n > 0) im.loading = "lazy";
      f.appendChild(bg); f.appendChild(im);
      return f;
    }
    function paint() {
      var ph = state.room ? state.room.photos : [];
      count.textContent = state.i + 1 + " / " + ph.length;
      Array.prototype.forEach.call(thumbs.children, function (b, n) {
        b.setAttribute("aria-current", n === state.i ? "true" : "false");
      });
      Array.prototype.forEach.call(dots.children, function (d, n) {
        if (n === state.i) d.setAttribute("data-on", ""); else d.removeAttribute("data-on");
      });
    }
    track.addEventListener("scroll", function () {
      var w = track.clientWidth, n = track.children.length;
      if (!w || !n) return;
      var i = Math.max(0, Math.min(n - 1, Math.round(track.scrollLeft / w)));
      if (i !== state.i) { state.i = i; paint(); }
    }, { passive: true });

    /** ⛔ Paint the step, and hide EVERY dead control when there is a single photo.
     *  Measured: 3 of 4 units have exactly one photo, so this is the base case; and
     *  `hidden` alone is not enough because display:flex beats it (CSS repeats it). */
    function show(i, instant) {
      var ph = state.room ? state.room.photos : [];
      // ⛔ NO PHOTO → NO PHOTO BOX. Measured 2026-09-28 (FK-014, "A szállás egésze"):
      // the early return left the stage as a black box with two live arrows, and a
      // second open painted the previous unit's placeholder — a frame that promises a
      // picture the unit does not have. The whole gallery stands down instead.
      var none = !ph.length;
      q(".cit-rd__gal").hidden = none;
      if (none) root.setAttribute("data-nophoto", "");
      else root.removeAttribute("data-nophoto");
      if (none) { track.innerHTML = ""; return; }
      state.i = (i + ph.length) % ph.length;
      var many = ph.length > 1;
      count.hidden = !many;                 // "1 / 1" is noise, not information
      thumbs.hidden = !many;
      dots.hidden = !many;
      q(".cit-rd__nav--prev").hidden = !many;
      q(".cit-rd__nav--next").hidden = !many;
      track.scrollTo({ left: state.i * track.clientWidth, behavior: instant ? "auto" : "smooth" });
      paint();
    }

    function open(room, opener) {
      state.room = room;
      state.opener = opener || null;
      // ADR-0257 (contract whole-only ⑩): a presentation room belongs to the house, which is
      // the one thing to book — the popover says so and its button books the HOUSE.
      var house = room.show ? document.querySelector('.cit-wholeband[data-cit-whole-mode="main"] [data-cit-room-unit]') : null;
      var houseName = house ? house.getAttribute("data-cit-room-name") || "" : "";
      var housePriced = Boolean(house && house.getAttribute("data-cit-room-price"));
      q(".cit-rd__brow").textContent = (room.sample ? tr("MINTA") + " · " : "") +
        (room.whole ? (room.wholeOnly ? tr("Csak egyben kiadó") : tr("Egyben is kiadó")) : room.show ? tr("A ház része") : tr("Apartman"));
      q("h3").textContent = room.name;
      var cap = q(".cit-rd__cap");
      var capTxt = room.whole && room.wholeAll ? (room.cap ? room.cap + " · " : "") + room.wholeAll : room.cap;
      cap.textContent = capTxt; cap.hidden = !capTxt;
      // ⛔ whole-unit-band: a whole place without a price says so — the booking box will
      // answer with a quote request on it, and the popover must not promise otherwise.
      var quoteOnly = room.whole && !room.price;
      var pr = q(".cit-rd__price");
      pr.textContent = quoteOnly
        ? tr("Egyedi ár — a szállásadó árajánlattal válaszol.")
        : room.show && houseName
          ? tr("Ez a szoba külön nem foglalható — {name} csak egyben kiadó.").replace("{name}", houseName)
          : room.price;
      pr.hidden = !pr.textContent;
      // ⛔ Csak PADLÓ-árnál („24 000 Ft-tól"), és csak ha a lap tud is ajánlatot adni —
      // a szerver dönti el, itt már csak átvesszük. Egy árnál a mondat hazugság volna.
      var pn = q(".cit-rd__pricenote");
      pn.textContent = room.priceNote; pn.hidden = !room.priceNote;
      var de = q(".cit-rd__desc");
      de.textContent = room.desc; de.hidden = !room.desc;
      // ⛔ ADR-0181: no heading without items — an empty amenity box is a claim.
      var wrap = q(".cit-rd__amwrap");
      wrap.innerHTML = room.amCount
        ? '<p class="cit-rd__h4">' + esc(room.heading || tr("Amit ez az egység kínál")) + "</p>" +
          '<ul class="cit-rd__am">' + room.amHtml + "</ul>"
        : "";
      var em = q(".cit-rd__empty");
      em.textContent = room.empty; em.hidden = !room.empty;
      // The CTA is the page's own enquiry/booking anchor — the popover never invents a
      // second process (ADR-0048: one word, one slot for the whole page).
      // ⛔ WHICHEVER ANCHOR ACTUALLY EXISTS. The server rewrites #cit-enquiry to
      // #cit-booking when the booking module is on, but that rewrite only touches
      // SERVER-rendered HTML — this CTA is built here, so a hard-coded #cit-enquiry
      // would have pointed at nothing on exactly the pages that sell booking.
      var target = document.querySelector("#cit-booking") ? "#cit-booking" : "#cit-enquiry";
      var ctaUnit = house ? house.getAttribute("data-cit-room-unit") : room.unitId;
      var ctaText = house
        ? (housePriced ? tr("Az egész ház foglalása") : tr("Árajánlat az egész házra"))
        : quoteOnly ? tr("Árajánlatot kérek") : tr("Foglalás");
      q(".cit-rd__cta").innerHTML =
        '<a href="' + target + '"' +
        (ctaUnit ? ' data-cit-room-unit="' + esc(ctaUnit) + '"' : "") +
        ' data-rd-cta>' + esc(ctaText) + "</a>";
      track.innerHTML = "";
      dots.innerHTML = "";
      thumbs.innerHTML = "";
      room.photos.forEach(function (p, n) {
        track.appendChild(slide(p, n));
        dots.appendChild(document.createElement("i"));
        var b = document.createElement("button");
        b.type = "button";
        var im = document.createElement("img");
        im.src = p.src; im.alt = "";
        b.appendChild(im);
        b.addEventListener("click", function () { show(n); });
        thumbs.appendChild(b);
      });
      // Open FIRST, then show: a display:none track has no width to scroll to.
      root.setAttribute("data-open", "");
      root.setAttribute("aria-hidden", "false");
      show(0, true);
      syncScrollLock();
      q(".cit-rd__x").focus();
    }

    function close() {
      root.removeAttribute("data-open");
      root.setAttribute("aria-hidden", "true");
      syncScrollLock();
      track.innerHTML = "";
      if (state.opener && state.opener.focus) state.opener.focus(); // back to its card
      state.opener = null;
    }

    root.addEventListener("click", function (e) {
      // ⛔ A CTA ZÁRJA A FELUGRÓT. Nélküle a vendég leugrik a foglalás-szekcióra, de a
      // fátyol és a görgetés-zár fent marad — a lap halottnak látszik.
      if (e.target.closest("[data-rd-cta]")) { close(); return; }
      var t = e.target.closest("[data-rd]");
      if (t) {
        var a = t.getAttribute("data-rd");
        if (a === "close") close();
        else if (a === "prev") show(state.i - 1);
        else if (a === "next") show(state.i + 1);
        else if (a === "zoom" && state.room && state.room.photos.length) ensureLightbox().open(state.room.photos, state.i, curImg());
        return;
      }
      // The big photo opens FULL SIZE, in the shared lightbox — one layer above.
      if (e.target.closest(".cit-rd__stage") && state.room && state.room.photos.length) {
        ensureLightbox().open(state.room.photos, state.i, curImg());
      }
    });

    document.addEventListener("keydown", function (e) {
      if (!root.hasAttribute("data-open")) return;
      // ⛔ ESC PEELS ONE LAYER. While the full-size viewer is up it owns the key: it
      // closes, and the popover stays open. Only the second ESC closes the popover.
      // (The lightbox is built lazily, so its own listener may be registered after
      // this one — the check is on the DOM, not on listener order.)
      if (document.querySelector(".cit-lb[data-open]")) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowLeft") show(state.i - 1);
      else if (e.key === "ArrowRight") show(state.i + 1);
    });

    rd = { open: open };
    return rd;
  }

  register("rooms", function mountRoomDetails(slot) {
    // ⚠️ ONLY the card shells carry the DATA. A room can have SEVERAL openers (the card
    // itself, plus a "Részletek" button next to Foglalás), so treating every
    // [data-cit-room] as a card would build two entries for one room and hand the next
    // room's photos to the wrong unit. The INDEX in the attribute is the key; position
    // in the DOM is not.
    var shells = [].slice.call(slot.querySelectorAll(".cit-room__open[data-cit-room]"));
    if (!shells.length) return; // nothing anchored — leave the in-skin markup as is
    // Tell the page JS is on, so the no-JS <details> stands down even for the brief
    // moment before we take them out.
    document.documentElement.classList.add("cit-rooms-js");
    var rooms = {};
    shells.forEach(function (sh) {
      var idx = sh.getAttribute("data-cit-room");
      rooms[idx] = readRoomData(slot, sh, idx);
    });

    function fire(trigger) {
      var room = rooms[trigger.getAttribute("data-cit-room")];
      if (room) ensureRoomPopover().open(room, trigger);
    }

    /**
     * ⛔⛔ THE JUMP MUST CARRY WHICH ROOM.
     *
     * Measured 2026-09-22: clicking "Foglalás" on the SECOND room card DID jump to the
     * booking section — and left the unit selector on the FIRST unit. The guest then set
     * dates against the wrong unit's calendar, read the wrong unit's quote, and
     * `unit: currentUnit()` would submit the wrong unit: the owner receives a booking
     * request for a room nobody asked for. The anchor carried no room at all.
     *
     * ADR-0393: the widget's ROOM LIST ticks the card's room (a `cit:pickroom` event) —
     * the calendar, the price rows and the submit all follow the ticked rooms. (Without JS
     * there is no booking widget at all, so this is inherently a JS-side step.)
     */
    function carryUnitToBooking(anchor) {
      var card = anchor.closest("article, li, tr, figure, .cit-whole, .cit-modsec__item");
      var holder = anchor.getAttribute("data-cit-room-unit")
        ? anchor
        : card
          ? card.querySelector("[data-cit-room-unit]")
          : null;
      var unitId = holder && holder.getAttribute("data-cit-room-unit");
      if (!unitId) return;
      // ⛔ THE BOOKING WIDGET'S OWN LIST, by its marker — never the first name="unit" on
      // the page. Measured 2026-09-28 (Három Huszár): the review form ("Hol szállt meg
      // nálunk?") sits ABOVE the widget and also has a name="unit" select, so every card's
      // "Foglalás" set the REVIEW form's unit and left the widget on its default.
      var rl = document.querySelector("[data-cit-roomlist]");
      if (rl) {
        var ev;
        try { ev = new CustomEvent("cit:pickroom", { detail: unitId }); } catch (err) { ev = null; }
        if (ev) rl.dispatchEvent(ev);
      }
    }
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest('a[href="#cit-booking"], a[href="#cit-enquiry"]');
      if (a) carryUnitToBooking(a);
    });

    slot.addEventListener("click", function (e) {
      var t = e.target.closest("[data-cit-room]");
      if (!t || !slot.contains(t)) return;
      // ⛔ The anchor stays a REAL link: only our interception stops the navigation, and
      // only for a plain left click. Ctrl/⌘/shift/middle-click must still open the
      // unit's own page — that page is the reason the <a> exists at all (ADR-0041).
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      fire(t);
    });
    slot.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var t = e.target.closest('[data-cit-room][role="button"]');
      if (!t || !slot.contains(t)) return;
      e.preventDefault();
      fire(t);
    });
  });

  // ── map / location module ───────────────────────────────────────────────────
  // Progressive enhancement + privacy: the in-skin location block (address +
  // directions link) is authored by the generator and stays as-is (visible,
  // functional without JS — no empty band). If the slot carries a real
  // data-cit-query (address or "lat,lng"), the runtime APPENDS a click-to-load
  // facade; the Google embed iframe is only fetched after the user opts in
  // (GDPR-aware). The query is the lead's REAL location — nothing fabricated.
  register("map", function mountMap(slot) {
    var q = slot.getAttribute("data-cit-query");
    // The generator now renders the embed itself (server-side, works without JS —
    // owner ruling 2026-09-01). Nothing to mount when the frame is already there;
    // this branch only remains for older snapshots that carry the facade markup.
    if (!q || slot.querySelector(".cit-map") || slot.querySelector(".cit-map__frame")) return;

    var box = document.createElement("div");
    box.className = "cit-map";
    var facade = document.createElement("button");
    facade.type = "button";
    facade.className = "cit-map__load";
    facade.innerHTML = SVG_PIN + "<span>" + tr("Térkép betöltése") + "</span>";
    box.appendChild(facade);
    // Inside the section's measured column when there is one (the shared module
    // block), so the map aligns with the heading instead of going full-bleed.
    (slot.querySelector(".cit-modsec__in") || slot).appendChild(box);

    facade.addEventListener("click", function () {
      var frame = document.createElement("iframe");
      frame.className = "cit-map__frame";
      frame.setAttribute("loading", "lazy");
      frame.setAttribute("title", tr("Térkép — megközelítés"));
      frame.setAttribute("referrerpolicy", "no-referrer-when-downgrade");
      frame.setAttribute("allowfullscreen", "");
      frame.src = "https://maps.google.com/maps?q=" + encodeURIComponent(q) + "&output=embed";
      box.textContent = "";
      box.appendChild(frame);
    });
  });

  // ── reviews carousel module ─────────────────────────────────────────────────
  // Honesty: shows ONLY the real review cards the generator authored in-skin (no
  // fabrication). Enhancement: a [data-cit-track] of ≥2 cards becomes a snap
  // carousel with prev/next + dots. Without JS the track is a scrollable/stacked
  // list of the same cards (no empty band). No track or <2 cards → no-op.
  register("reviews", function mountReviews(slot) {
    var track = slot.querySelector("[data-cit-track]");
    if (!track) return;
    var slides = [].slice.call(track.children);
    if (slides.length < 2 || slot.querySelector(".cit-rev__nav")) return;

    track.classList.add("cit-rev__track");
    slides.forEach(function (s) { s.classList.add("cit-rev__slide"); });

    function slideStep() {
      var r = slides[0].getBoundingClientRect();
      var gap = parseFloat(getComputedStyle(track).columnGap || getComputedStyle(track).gap || "0") || 0;
      return r.width + gap;
    }
    function activeIndex() {
      return Math.round(track.scrollLeft / slideStep());
    }

    var nav = document.createElement("div");
    nav.className = "cit-rev__nav";
    var prev = document.createElement("button");
    prev.type = "button"; prev.className = "cit-rev__btn cit-rev__btn--prev";
    prev.setAttribute("aria-label", tr("Előző vélemény")); prev.innerHTML = SVG_CHEV;
    var next = document.createElement("button");
    next.type = "button"; next.className = "cit-rev__btn cit-rev__btn--next";
    next.setAttribute("aria-label", tr("Következő vélemény")); next.innerHTML = SVG_CHEV;
    var dots = document.createElement("div");
    dots.className = "cit-rev__dots";
    var dotEls = slides.map(function (_, idx) {
      var d = document.createElement("button");
      d.type = "button"; d.className = "cit-rev__dot";
      d.setAttribute("aria-label", idx + 1 + ". " + tr("vélemény"));
      d.addEventListener("click", function () { track.scrollTo({ left: idx * slideStep(), behavior: "smooth" }); });
      dots.appendChild(d);
      return d;
    });
    nav.appendChild(prev); nav.appendChild(dots); nav.appendChild(next);
    track.parentNode.insertBefore(nav, track.nextSibling);

    function go(d) { track.scrollBy({ left: d * slideStep(), behavior: "smooth" }); }
    prev.addEventListener("click", function () { go(-1); });
    next.addEventListener("click", function () { go(1); });

    function sync() {
      var i = Math.max(0, Math.min(slides.length - 1, activeIndex()));
      dotEls.forEach(function (d, idx) { d.setAttribute("aria-current", idx === i ? "true" : "false"); });
    }
    track.addEventListener("scroll", function () {
      window.requestAnimationFrame(sync);
    });
    sync();
  });

  // ── scroll-reveal (standard behaviour, not per-archetype) ───────────────────
  // Archetypes gate their entrance-hidden state behind `html.cit-anim` and mark
  // elements `.reveal` (revealed by adding `.in`). The RUNTIME owns the reveal so
  // no archetype ships its own observer — otherwise a design that forgets the
  // IntersectionObserver leaves .reveal content permanently opacity:0 when JS is
  // on. Without JS, `cit-anim` is never added → content is visible (no empty band).
  // Auto-tag engine primitives as reveal targets so the whole page comes alive without each
  // primitive shipping its own hook (ADR-0018 motion layer). Grid children are staggered via
  // --cit-i (CSS turns it into a transition-delay); standalone blocks reveal on their own.
  function autoReveal() {
    var CONTAINERS =
      ".cit-stat-row,.cit-amenity-grid,.cit-feature-grid,.cit-room-grid," +
      ".cit-review-grid,.cit-gallery-grid,.cit-gallery-cols,.cit-show-list";
    document.querySelectorAll(CONTAINERS).forEach(function (c) {
      var i = 0;
      Array.prototype.forEach.call(c.children, function (child) {
        if (child.classList.contains("cit-reveal")) return;
        child.classList.add("cit-reveal");
        child.style.setProperty("--cit-i", i++);
      });
    });
    document
      .querySelectorAll(".cit-hero-inner,.cit-section-title,.cit-intro,.cit-enquiry-inner")
      .forEach(function (el) { el.classList.add("cit-reveal"); });
  }

  function initReveal() {
    autoReveal();
    var els = document.querySelectorAll(".reveal,[data-cit-reveal],.cit-reveal");
    if (!els.length) return;
    document.documentElement.classList.add("cit-anim"); // defensive: also set here
    if (!("IntersectionObserver" in window)) {
      // no IO → just show (add both the legacy and the engine "revealed" classes)
      els.forEach(function (el) { el.classList.add("in"); el.classList.add("cit-in"); });
      return;
    }
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            e.target.classList.add("cit-in");
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -6% 0px" }
    );
    els.forEach(function (el) { io.observe(el); });
  }

  function hydrate(root) {
    var scope = root || document;
    scope.querySelectorAll("[data-cit-module]").forEach(function (slot) {
      if (slot.hasAttribute("data-cit-ready")) return;
      var type = slot.getAttribute("data-cit-module");
      var fn = registry[type];
      if (!fn) return;
      slot.setAttribute("data-cit-ready", "");
      try {
        fn(slot);
      } catch (err) {
        if (window.console) console.warn("[cit] module hydrate failed:", type, err);
      }
    });
  }

  window.CitModules = { register: register, hydrate: hydrate };

  // ── review popup (owner request 2026-08-23) ─────────────────────────────────
  // Google forbids embedding its pages in an iframe, so a true in-page modal is not
  // possible: the honest "minipopup" is a small BROWSER window on desktop, opened
  // next to the site so the visitor never loses the page. On a phone (or if the
  // popup is blocked) the plain target="_blank" link does its job untouched.
  function initReviewPopup() {
    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest('[data-cit-popup="reviews"]');
      if (!a || !a.href) return;
      if (window.innerWidth < 760) return; // phone: let the normal new tab happen
      var w = 520, h = Math.min(760, Math.round(window.innerHeight * 0.86));
      var left = Math.max(0, (window.screenX || 0) + window.outerWidth - w - 40);
      var top = Math.max(0, (window.screenY || 0) + 60);
      var win = window.open(
        a.href, "cit-reviews",
        "width=" + w + ",height=" + h + ",left=" + left + ",top=" + top +
        ",noopener,noreferrer,scrollbars=yes,resizable=yes"
      );
      if (win) e.preventDefault(); // blocked? then the link's own behaviour stands
    });
  }

  // ── "Én is írok" (decision B, design-refs/tenant-site/reviews-card) ──────────
  // The review form sits under the Google card, closed; the button opens it in place.
  // Server-side the button is `hidden` and the form open, so without JS the guest
  // still has a working form — the runtime only folds it once it can unfold it again.
  function initReviewWrite() {
    document.querySelectorAll("[data-cit-rev-open]").forEach(function (btn) {
      var box = document.getElementById(btn.getAttribute("data-cit-rev-open"));
      if (!box) return;
      box.hidden = true;
      btn.hidden = false;
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-controls", box.id);
      btn.addEventListener("click", function () {
        var open = box.hidden;
        box.hidden = !open;
        btn.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) {
          var f = box.querySelector("input,select,textarea");
          if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } }
          box.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
    });
  }

  // ── SAMPLE-photo watermark (owner decree 2026-08-23) ────────────────────────
  // A room card whose photo stands for a room we do not know about must SAY SO on
  // the picture. Without it the lead reads the invented room as a claim ("nálam
  // nincs is apartman — ez nem az én szállásom") and writes the whole mock off.
  // Drawn once here for all 16 templates: the renderer only flags the <img>.
  function markSamplePhotos() {
    document.querySelectorAll("img[data-cit-sample-photo]").forEach(function (img) {
      if (img.getAttribute("data-cit-wm")) return;
      img.setAttribute("data-cit-wm", "1");
      // WRAP the image rather than marking its parent: in a table row the parent is
      // the whole cell, and the band spread across it, covering the room name
      // (measured on `transit`, 2026-08-24). A tight wrapper puts the mark exactly
      // on the picture in every template.
      var parent = img.parentElement;
      if (!parent) return;
      // Did the picture FILL its frame's height before we touched it? ONLY then may the
      // wrapper claim height:100%. Claiming it blind is what made the band swallow the
      // card again: in a column-flex room card the parent's height is the whole card,
      // so the rotated band spilled over the room name (measured on 19 templates,
      // 2026-09-13 — the very thing the tight wrapper existed to prevent).
      // The measurement must happen BEFORE the wrap: the wrap is what changes it.
      var pb = parent.getBoundingClientRect(), ib = img.getBoundingClientRect();
      var filled = ib.height > 0 && Math.abs(ib.height - pb.height) < 1.5;
      var wrap = document.createElement("span");
      wrap.className = "cit-wmwrap";
      if (filled) wrap.setAttribute("data-cit-wmfill", "1");
      parent.insertBefore(wrap, img);
      wrap.appendChild(img);
      // The mark goes inside a clip layer that ends exactly where the photo ends — so it
      // can never reach past the picture and onto the room name, whatever corner it takes.
      // The clip wraps the MARK, never the image, so a template that rotates its own photo
      // is not cropped by us.
      var clip = document.createElement("span");
      clip.className = "cit-wmclip";
      clip.setAttribute("aria-hidden", "true");
      // A tiny picture (the transit row thumbnail is 50×36 on a phone) cannot hold a
      // padded pill — it would be clipped to a stub, which is a defect, not a mark.
      var narrow = ib.width > 0 && ib.width < 120;
      var band = document.createElement("span");
      band.setAttribute("aria-hidden", "true");
      band.textContent = tr("MINTA");
      clip.appendChild(band);
      wrap.appendChild(clip);
      // WHICH CORNER: measured, not assumed. The approved pill is OPAQUE — unlike the old
      // translucent wash it does not let anything through — and templates draw their own
      // labels on the picture (horizontal's chapter number sits at top-left, watercolor's
      // capacity tag over the photo). Dropping the pill on a fixed corner would bury one.
      //
      // ⚠️ GEOMETRY, NOT elementFromPoint: the rooms section is far below the fold when this
      // runs, and a hit test off-screen returns null — it would answer "free" for every
      // corner and we would never know. (That exact blind spot is what made the FIRST
      // version of the room-card guard report green on the reported bug.)
      var obstacles = [];
      var kids = parent.querySelectorAll("*");
      for (var k = 0; k < kids.length; k++) {
        var el = kids[k];
        if (el === img || el === wrap || wrap.contains(el)) continue;
        var kr = el.getBoundingClientRect();
        if (!kr.width || !kr.height) continue;
        // Only what actually lies OVER the picture can be buried by the pill.
        if (kr.right > ib.left && kr.left < ib.right && kr.bottom > ib.top && kr.top < ib.bottom) {
          obstacles.push(kr);
          // ⛔ AND IT MUST STAY ON TOP. The wrapper is position:relative, and it comes
          // AFTER these labels in the DOM — so merely wrapping the image promoted the
          // PHOTO above them in paint order. Measured on `horizontal`: the chapter number
          // ("1. fejezet"), drawn by the template onto the picture, vanished under it.
          // Our mark never outranks what the template drew on the picture, so we lift
          // them back above our layer (the clip sits at z-index 3).
          var ec = getComputedStyle(el);
          if (ec.position === "static") el.style.position = "relative";
          var z = parseInt(ec.zIndex, 10);
          if (!(z > 3)) el.style.zIndex = "4";
        }
      }
      var corners = ["", "cit-wm--right", "cit-wm--bottom", "cit-wm--bottom cit-wm--right"];
      for (var c = 0; c < corners.length; c++) {
        band.className = "cit-wm" + (narrow ? " cit-wm--sm" : "") + (corners[c] ? " " + corners[c] : "");
        var r = band.getBoundingClientRect();
        var clash = false;
        for (var o = 0; o < obstacles.length; o++) {
          var ob = obstacles[o];
          if (r.right > ob.left && r.left < ob.right && r.bottom > ob.top && r.top < ob.bottom) {
            clash = true;
            break;
          }
        }
        // Free corner → keep it. Every corner taken → the last one stands, and the guard
        // reports the collision; a silent overlap would be the worse outcome.
        if (!clash) break;
      }
    });
  }

  // ── ADR-0061: mock demo forms (newsletter, review) — try-able, never submitted ─
  // A form stamped data-cit-demo carries its own honest confirmation message; the
  // submit is swallowed and the message replaces the form. Nothing leaves the page,
  // and no endpoint is hit (on a mock there is nothing real behind it anyway).
  function initDemoForms() {
    document.addEventListener("submit", function (e) {
      var f = e.target;
      if (!f || !f.getAttribute || f.getAttribute("data-cit-demo") == null) return;
      e.preventDefault();
      var msg = f.getAttribute("data-cit-demo") ||
        tr("Ez kipróbálás volt — az éles oldalon innen elindulna a folyamat.");
      var p = document.createElement("p");
      p.className = "cit-modsec__note";
      p.style.margin = "0";
      p.textContent = msg;
      f.replaceWith(p);
    });
  }

  // ── Mock program sample (owner's choice C, 2026-09-23): the rows carry their offset
  // from the VIEWING day (data-d, data-len). The server printed them from the render
  // day; a lead opens the mock weeks later, and an expired date is the worst first
  // impression — so the dates follow today. Formatting mirrors programsSampleBlock().
  function shiftSampleDates() {
    var sec = document.querySelectorAll("[data-cit-ev-shift]");
    if (!sec.length) return;
    var lang = document.documentElement.lang || "hu";
    function fmt(o) {
      o.timeZone = "UTC";
      try { return new Intl.DateTimeFormat(lang, o); } catch (e) { return new Intl.DateTimeFormat("hu", o); }
    }
    var mon = fmt({ month: "short" }), dm = fmt({ month: "short", day: "numeric" }), wd = fmt({ weekday: "long" });
    var t = new Date();
    var base = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate(), 12);
    function at(n) { return new Date(base + n * 864e5); }
    Array.prototype.forEach.call(sec, function (s) {
      Array.prototype.forEach.call(s.querySelectorAll(".cit-ev__row[data-d]"), function (li) {
        var d = +li.getAttribute("data-d"), len = li.getAttribute("data-len"), day = at(d);
        var b = li.querySelector(".cit-ev__date b"), m = li.querySelector(".cit-ev__date span");
        var w = li.querySelector(".cit-ev__when");
        if (b) b.textContent = String(day.getUTCDate());
        if (m) m.textContent = mon.format(day);
        if (w) w.textContent = len ? dm.format(day) + " – " + dm.format(at(d + +len)) : wd.format(day);
      });
    });
  }

  // ── A lead plan's real programs are a render-day snapshot (src/events/leadPrograms.ts, coordinator 12-06): a row
  // whose last day (data-cit-ev-end) has passed by the day the plan is opened is dropped, and with none left the
  // section turns into the marked sample its <template class="cit-ev__fallback"> carries. Tenant pages have neither.
  function dropExpiredPrograms() {
    var sec = document.querySelectorAll("[data-cit-ev-snapshot]");
    if (!sec.length) return;
    var t = new Date();
    var today = t.getFullYear() + "-" + ("0" + (t.getMonth() + 1)).slice(-2) + "-" + ("0" + t.getDate()).slice(-2);
    Array.prototype.forEach.call(sec, function (s) {
      var rows = s.querySelectorAll(".cit-ev__row[data-cit-ev-end]");
      var left = 0;
      Array.prototype.forEach.call(rows, function (li) {
        if (li.getAttribute("data-cit-ev-end") < today) li.parentNode.removeChild(li);
        else left++;
      });
      var tpl = s.querySelector("template.cit-ev__fallback");
      if (left > 0 || !tpl || !tpl.content) return;
      var inner = s.querySelector(".cit-modsec__in");
      if (!inner) return;
      Array.prototype.forEach.call(inner.querySelectorAll(".cit-ev__lead, .cit-ev__toggle, .cit-ev__list, .cit-ev__more"), function (el) {
        el.parentNode.removeChild(el);
      });
      var frag = tpl.content.cloneNode(true), pill = frag.querySelector(".cit-modsec__minta"), h2 = inner.querySelector("h2");
      if (pill && h2) h2.appendChild(pill);
      inner.appendChild(frag);
      s.removeChild(tpl);
      s.removeAttribute("data-cit-ev-snapshot");
    });
  }

  // ── Dev-only: the live review form posts to an absolute /api/velemeny. On the
  // /t/<slug>/ dev path that lands on the platform host (405), so the guest's
  // review could never be measured there; on a real tenant host API_BASE is ""
  // and this is a no-op. Same rule the booking widget applies to /api/foglalas.
  function initLiveFormBase() {
    if (!API_BASE) return;
    var forms = document.querySelectorAll("form.cit-rev-f:not([data-cit-demo])");
    for (var i = 0; i < forms.length; i++) {
      var a = forms[i].getAttribute("action") || "";
      if (a.charAt(0) === "/" && a.indexOf(API_BASE) !== 0) forms[i].setAttribute("action", API_BASE + a);
    }
  }

  // ── phone chrome: menu button + booking bar + sticky CTAs (ADR-0253, design-refs/
  //    tenant-site/mobile-chrome-B). ONE behaviour for every template — the templates only
  //    MARK their parts: the fixed phone booking bar [data-cit-mobbar], the nav whose links
  //    the phone menu lists [data-cit-navsrc] (else the masthead's .cit-mast-links), and a
  //    nav that already works on a phone [data-cit-ownnav] (no menu button there).
  //
  //  The owner's rule (2026-09-27, verbatim in the ADR): "amint elérjük a foglalási részt,
  //  tűnjön el ez a sáv". A guest picked her dates and then tapped the bar's "Foglalás",
  //  which stayed on screen the whole way, to send — it only jumps back up. So while ANY
  //  of the booking (or enquiry-form) block is on screen, no sticky booking button shows
  //  anywhere: not the phone bar, not a sticky header's CTA, not a sticky dock. The only
  //  booking button in view there is the block's own submit.
  function initPhoneChrome() {
    var root = document.documentElement;
    var book = document.getElementById("cit-booking");
    var enq = document.getElementById("cit-enquiry");
    // The block is the one holding the FORM: #cit-booking, else an enquiry section that
    // carries a form. A CTA-only #cit-enquiry band is not "the block" — it is a CTA itself.
    var block = book || (enq && enq.querySelector("form, [data-cit-module='booking'][data-cit-variant='bar']") ? enq : null);
    var bar = document.querySelector("[data-cit-mobbar]");
    var h1 = document.querySelector("h1");
    var hero = h1 ? (h1.closest("header, section") || h1) : null;
    var st = { hero: !!hero, block: false, menu: false };

    function positioned(el) {
      for (var e = el; e && e !== document.body; e = e.parentElement) {
        var p = getComputedStyle(e).position;
        if (p === "fixed" || p === "sticky") return e;
      }
      return null;
    }
    // Which booking buttons ride on something sticky? Measured, not declared: a header
    // that sticks only on desktop (card-sidebar's card) or a dock that sticks only above
    // 700px must be caught where — and only where — it sticks. Re-measured on resize.
    var sticky = [];
    function classify() {
      sticky.forEach(function (s) {
        s.target.classList.remove("cit-away");
        s.a.removeAttribute("data-cit-topcta");
      });
      sticky = [];
      var as = document.querySelectorAll('a[href="#cit-booking"], a[href="#cit-enquiry"]');
      for (var i = 0; i < as.length; i++) {
        var a = as[i];
        // [data-cit-secnav]: a section index (Parallax side dots) — its booking dot is the
        // place in the list, not a button, and must stay at the block it marks.
        if (a.closest("form, #cit-booking, #cit-pmenu, [data-cit-secnav]")) continue;
        var p = positioned(a);
        if (!p) continue;
        // A sticky enquiry DOCK hides as a whole (an empty band would remain otherwise);
        // a CTA inside a header hides alone — the header's name and links stay.
        var dock = p.id === "cit-enquiry" || p.closest("#cit-enquiry") || p.querySelector("#cit-enquiry") ? p : null;
        var s = { a: a, target: dock || a };
        if (!a.closest("[data-cit-mobbar]") && p.getBoundingClientRect().top < window.innerHeight / 2) {
          a.setAttribute("data-cit-topcta", "");
          p.setAttribute("data-cit-topbar", "");
        }
        sticky.push(s);
      }
      sync();
    }
    function sync() {
      sticky.forEach(function (s) { s.target.classList.toggle("cit-away", st.block); });
      if (bar) bar.classList.toggle("cit-mobbar--on", !st.hero && !st.block && !st.menu);
    }
    // The bar waits for the end of the hero only where the hero carries its OWN booking
    // button (one booking button at a time). A hero without one (card-sidebar's mosaic,
    // tilted-gallery's name) would otherwise leave the first screen with no way to book.
    var heroCta = hero && [].some.call(hero.querySelectorAll('a[href="#cit-booking"], a[href="#cit-enquiry"]'), function (a) {
      return !positioned(a) && a.offsetParent !== null;
    });
    if (!heroCta) { hero = null; st.hero = false; }
    if ("IntersectionObserver" in window) {
      if (hero) new IntersectionObserver(function (es) { st.hero = es[es.length - 1].isIntersecting; sync(); }).observe(hero);
      if (block) new IntersectionObserver(function (es) { st.block = es[es.length - 1].isIntersecting; sync(); }).observe(block);
    }
    classify();
    window.addEventListener("resize", classify);

    // ── the phone menu (art templates without a working phone nav) ──
    if (!/\bcit-tpl-/.test(document.body.className) || document.querySelector("[data-cit-ownnav]")) return;
    var src = document.querySelector("[data-cit-navsrc]") || document.querySelector(".cit-mast-links");
    if (!src) return;
    var items = "", bookItem = "", seen = {};
    var links = src.querySelectorAll('a[href^="#"]');
    for (var j = 0; j < links.length; j++) {
      var href = links[j].getAttribute("href"), label = (links[j].textContent || "").trim();
      if (!label || href === "#" || href === "#top" || seen[href]) continue;
      seen[href] = 1;
      var li = '<li><a href="' + esc(href) + '">' + esc(label) + "</a></li>";
      if (href === "#cit-booking" || href === "#cit-enquiry") bookItem = '<li class="cit-pmenu__book"><a class="cit-pmenu__cta" href="' + esc(href) + '">' + esc(label) + "</a></li>";
      else items += li;
    }
    if (!items) return;
    // the header's own booking button (outside the link list: card-sidebar) is the last row
    if (!bookItem) {
      var host = src.closest("header, nav, .cit-mast");
      var cta = host && host.querySelector('a[href="#cit-booking"], a[href="#cit-enquiry"]');
      if (cta && (cta.textContent || "").trim()) {
        bookItem = '<li class="cit-pmenu__book"><a class="cit-pmenu__cta" href="' + esc(cta.getAttribute("href")) + '">' + esc(cta.textContent.trim()) + "</a></li>";
      }
    }
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cit-pmenu-btn";
    btn.setAttribute("aria-controls", "cit-pmenu");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", tr("Menü"));
    btn.innerHTML = '<span class="cit-pmenu-btn__open">' + SVG_MENU + '</span><span class="cit-pmenu-btn__close">' + SVG_X + "</span>";
    var scrim = document.createElement("div");
    scrim.className = "cit-pmenu-scrim";
    scrim.hidden = true;
    var menu = document.createElement("nav");
    menu.id = "cit-pmenu";
    menu.className = "cit-pmenu";
    menu.setAttribute("aria-label", tr("Menü"));
    menu.hidden = true;
    menu.innerHTML = "<ul>" + items + bookItem + "</ul>";
    document.body.appendChild(scrim);
    document.body.appendChild(menu);
    document.body.appendChild(btn);
    root.classList.add("cit-pnav");
    // The sent mock opens with the lead's framing bar ON TOP of the page (in flow, it
    // scrolls away) — no layer may paint over it (prospect-framing-check). The button
    // waits under it while it is on screen.
    var framing = document.querySelector("[data-cit-framing]");
    if (framing) {
      var place = function () {
        var b = framing.getBoundingClientRect().bottom;
        root.style.setProperty("--cit-pmenu-top", Math.max(12, Math.round(b + 8)) + "px");
      };
      place();
      window.addEventListener("scroll", place, { passive: true });
      window.addEventListener("resize", place);
    }
    function set(open) {
      menu.hidden = !open;
      scrim.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      btn.setAttribute("aria-label", open ? tr("Menü bezárása") : tr("Menü"));
      root.classList.toggle("cit-pnav--open", open);
      st.menu = open;
      sync();
      if (open) { var f = menu.querySelector("a"); if (f) f.focus({ preventScroll: true }); }
    }
    btn.addEventListener("click", function (e) { e.stopPropagation(); set(menu.hidden); });
    scrim.addEventListener("click", function () { set(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !menu.hidden) { set(false); btn.focus(); } });
    document.addEventListener("click", function (e) { if (!menu.hidden && !menu.contains(e.target)) set(false); });
    // a chosen item closes the menu; the anchor's own jump then lands under the sticky
    // bar (scroll-margin-top: --cit-stick, cit-modules.css)
    menu.addEventListener("click", function (e) { if (e.target.closest("a")) set(false); });
  }

  // ── sticky-bar clearance for anchor jumps (cit-modules.css: scroll-margin-top) ──
  // Which bars WILL sit at the top when the guest jumps? A fixed bar at the top, and a
  // sticky one whose computed `top` is (near) 0 — measured without scrolling, so a nav
  // that only sticks after 275px (editorial) still counts. Re-measured on resize:
  // orientation changes the bar's height.
  function initStickClearance() {
    function measure() {
      var h = 0, all = document.body.getElementsByTagName("*");
      for (var i = 0; i < all.length; i++) {
        var el = all[i], cs = getComputedStyle(el);
        if (cs.position !== "fixed" && cs.position !== "sticky") continue;
        // NOT skipped for opacity:0 / pointer-events:none: the "scrolled app bar" family
        // (cinematic, aurora, dark-luxury, fullbleed, horizontal…) is invisible at the top
        // and fades in on scroll — which is exactly when a jump lands under it (measured:
        // --cit-stick was 8px on 11 templates whose bar is 66–83px once scrolled).
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        var top = parseFloat(cs.top);
        if (!(top <= 20)) continue; // aurora's floating bar sits at top:14px
        var r = el.getBoundingClientRect();
        if (r.width < window.innerWidth * 0.6 || r.height <= 0 || r.height > window.innerHeight * 0.4) continue;
        if (r.height + top > h) h = r.height + top;
      }
      document.documentElement.style.setProperty("--cit-stick", Math.ceil(h + 8) + "px");
    }
    measure();
    window.addEventListener("resize", measure);
  }

  /* tervvaltas E (B 2.4): the owner can switch the site between its plans, and every template
   * names its in-page anchors its own way (parallax t-*, horizontal h-*, gate-opening ko-*,
   * wordmark-grow cit-*). A guest's saved „…#t-gallery” link would land at the top of the new
   * plan — so a hash that names NO element on this page is mapped to the same topic's anchor
   * that DOES exist here. A hash that exists is never touched. */
  var ANCHOR_ALIAS = [
    ["t-about", "ko-about", "cit-about"],
    ["t-book", "cit-booking"],
    ["t-contact", "h-contact", "cit-contact"],
    ["t-gallery", "h-gallery", "ko-gallery", "ko-galgrid", "t-showcase"],
    ["t-reviews", "h-reviews", "ko-reviews"],
    ["h-rooms", "cit-rooms"],
    ["t-services", "h-services", "t-features"],
    ["h-faq", "ko-faq"]
  ];
  function initAnchorAlias() {
    function follow() {
      var id = decodeURIComponent((location.hash || "").slice(1));
      if (!id || document.getElementById(id)) return;
      for (var g = 0; g < ANCHOR_ALIAS.length; g++) {
        if (ANCHOR_ALIAS[g].indexOf(id) < 0) continue;
        for (var k = 0; k < ANCHOR_ALIAS[g].length; k++) {
          var el = document.getElementById(ANCHOR_ALIAS[g][k]);
          if (el) { el.scrollIntoView(); return; }
        }
      }
    }
    follow();
    window.addEventListener("hashchange", follow);
  }

  function boot() { initAnchorAlias(); initStickClearance(); hydrate(); initPhoneChrome(); initReveal(); initDemoForms(); initLiveFormBase(); markSamplePhotos(); initReviewPopup(); initReviewWrite(); dropExpiredPrograms(); shiftSampleDates(); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
