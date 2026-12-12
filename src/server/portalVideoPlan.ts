// The narrated portal-calendar videos' script (recorded by scripts/portal-guide/record.mts),
// in the reader's language: every caption and title card goes through T(), so Bábel translates
// it with the rest of the admin and the recorder can make the video in any language
// (tulaj 2026-12-12: „minden országra megfelelő hang”). The step captions are the SAME strings
// as the module page's step-by-step guide (src/server/portalGuide.ts) — one translation each.
//
// Portal steps: real screenshot + focus regions in NATIVE px [x, y, w, h], each with its own caption.
// `k`: "t" title card · "c" Citoviso-admin action (open/copy/paste/done) · "p" portal screenshot.
import { T } from "../i18n/mail.js";

export interface VideoFocus {
  readonly r: readonly number[];
  readonly t: string;
}
export interface VideoStep {
  readonly k: "t" | "c" | "p";
  readonly act?: "open" | "copy" | "paste" | "done";
  readonly kicker?: string;
  readonly h?: string;
  readonly s?: string;
  readonly path?: string;
  readonly say?: string;
  readonly ms?: number;
  readonly img?: string;
  readonly src?: string;
  readonly cap?: string;
  readonly foci?: readonly VideoFocus[];
}

/** The recorder's on-screen labels (the portal screenshot player), in the reader's language. */
export function portalVideoLabels(lang: string): { step: (n: number) => string; onPortal: (portal: string) => string; imgSource: (source: string) => string } {
  return {
    step: (n) => T(lang, "{n}. lépés", { n }),
    onPortal: (portal) => T(lang, "{portal} oldalán", { portal }),
    imgSource: (source) => T(lang, "kép: {source}", { source }),
  };
}

export function portalVideoPlan(lang: string): Readonly<Record<string, readonly VideoStep[]>> {
  return {
  "Booking.com": [ // i18n-exempt: portal brand names (keys)
    { k: "t", kicker: T(lang, "Bemutató · kb. 2 perc"), h: T(lang, "A Booking.com és a Citoviso naptárának összekötése"), s: T(lang, "Két linket cserél ki: a Bookingét ide, a Citovisóét oda. Minden szobát külön.") },

    { k: "c", act: "open", cap: T(lang, "A Citoviso-adminban: Modulok › Online foglalás › „Hirdeti máshol is?” — itt a Booking.com kártyája. Minden szobát külön kell összekötni.") },
    { k: "c", act: "copy", cap: T(lang, "Először másolja ki a SAJÁT naptár-linkjét: a 2. lépésnél nyomja meg a „Másolás” gombot.") },
    { k: "t", kicker: T(lang, "Át a Booking.com-ra"), h: T(lang, "A kimásolt linkkel menjen át a Booking.com extranetre"), path: T(lang, "Rates & Availability › Sync calendars"), say: T(lang, "Felül: Árak és elérhetőség, majd naptár-szinkronizálás"), ms: 5500 },
    { k: "p", img: "booking-01-menu-rates-availability-sync-calendars-appartman.webp", src: T(lang, "appartman.hu súgó"),
      cap: T(lang, "Most lépjen be a Booking.com extranetre (admin.booking.com)."),
      foci: [
        { r: [152, 56, 214, 72], t: T(lang, "Felül a menüsorban: „Árak és elérhetőség” (angolul: Rates & Availability). Kattintson rá.") },
        { r: [228, 259, 262, 31], t: T(lang, "A lenyíló listában: „naptár-szinkronizálás” (Sync calendars).") } ] },
    { k: "p", img: "booking-07-attekintes-add-calendar-connection-plum.webp", src: T(lang, "Plum Guide súgó"),
      cap: T(lang, "Megnyílik a naptár-szinkronizálás oldala. Itt minden szobának külön sora van."),
      foci: [ { r: [211, 372, 199, 36], t: T(lang, "A szoba neve alatt: „Add calendar connection” (új naptárkapcsolat). Kattintson rá.") } ] },
    { k: "p", img: "booking-10-import-kitoltve-appartman.webp", src: T(lang, "appartman.hu súgó"),
      cap: T(lang, "1. lépés a Bookingon: Import calendar — ide jön a Citovisóból másolt link."),
      foci: [
        { r: [152, 488, 1124, 64], t: T(lang, "Ebbe a mezőbe illessze be a Citovisóból másolt linket (jobb klikk › Beillesztés, vagy Ctrl+V).") },
        { r: [152, 630, 1124, 67], t: T(lang, "Calendar name: adjon neki nevet, például „honlap”.") },
        { r: [152, 738, 166, 66], t: T(lang, "Majd „Next step” (következő lépés).") } ] },
    { k: "p", img: "booking-16-export-link-copy-link-plum.webp", src: T(lang, "Plum Guide súgó"),
      cap: T(lang, "2. lépés a Bookingon: Export calendar — a Booking megmutatja a SAJÁT naptár-linkjét."),
      foci: [
        { r: [243, 478, 642, 87], t: T(lang, "Nyomja meg a „Copy link” gombot — ezt a linket viszi át a Citovisóba.") },
        { r: [243, 640, 69, 37], t: T(lang, "Végül „Done” (kész).") } ] },
    { k: "t", kicker: T(lang, "Vissza a Citovisóba"), h: T(lang, "A Booking linkjével menjen vissza a Citoviso-adminba"), path: T(lang, "Modulok › Online foglalás › Hirdeti máshol is?"), ms: 5500 },
    { k: "c", act: "paste", cap: T(lang, "Vissza a Citovisóba: illessze be a Booking linkjét az 1. lépés mezőjébe, és nyomja meg az „Összekötés” gombot.") },
    { k: "c", act: "done", cap: T(lang, "Kész: „Összekötve”. Látszik, mikor frissült, és hány foglalt napot hoztunk át. A Booking kétóránként néz ránk; az „Import now” gombbal azonnal is frissítheti."), ms: 7000 },
    { k: "t", kicker: T(lang, "Több szoba?"), h: T(lang, "Ismételje meg a lépéseket a többi szobájára is"), s: T(lang, "Minden szobának saját linkje van a portálon és a Citovisóban is."), ms: 5000 },
  ],
  "Szállás.hu": [
    { k: "t", kicker: T(lang, "Bemutató · kb. 2 perc"), h: T(lang, "A Szállás.hu és a Citoviso naptárának összekötése"), s: T(lang, "Két linket cserél ki: a Szállás.hu-ét ide, a Citovisóét oda. Minden szobát külön.") },

    { k: "t", kicker: T(lang, "A Szállás.hu adminban"), h: T(lang, "Itt találja a naptár-linket"), path: T(lang, "Admin › Árak és kapacitás › Naptár szinkron (iCal)"), ms: 5500 },
    { k: "p", img: "szallas-01-naptar-szinkron-oldal-naptar-exportalasa-gomb-szallaskeres.webp", src: T(lang, "szallaskeres.hu blog (Appartman-felvétel)"),
      cap: T(lang, "Lépjen be a Szállás.hu adminba."),
      foci: [
        { r: [0, 280, 315, 58], t: T(lang, "Bal oldali menü: „Árak és kapacitás”.") },
        { r: [0, 840, 315, 55], t: T(lang, "Alatta, a lista alján: „Naptár szinkron (iCal)”.") },
        { r: [344, 180, 488, 60], t: T(lang, "Felül a szoba neve. Ha több szobája van, itt válassza ki, melyiket köti össze — minden szobának saját linkje van.") },
        { r: [856, 273, 266, 72], t: T(lang, "Kattintson a „Naptár exportálása” gombra.") } ] },
    { k: "p", img: "szallas-02-naptar-exportalasa-popup-link-appartman.webp", src: T(lang, "appartman.hu súgó"),
      cap: T(lang, "Felugrik a Szállás.hu naptár-linkje."),
      foci: [ { r: [106, 220, 888, 53], t: T(lang, "Jelölje ki az egész linket, és másolja ki (jobb klikk › Másolás, vagy Ctrl+C).") } ] },
    { k: "t", kicker: T(lang, "Át a Citovisóba"), h: T(lang, "A kimásolt linkkel menjen át a Citoviso-adminba"), path: T(lang, "Modulok › Online foglalás › Hirdeti máshol is?"), ms: 5500 },
    { k: "c", act: "paste", cap: T(lang, "A Citoviso-adminban, a Szállás.hu kártyáján: illessze be az 1. lépés mezőjébe, és nyomja meg az „Összekötés” gombot.") },
    { k: "c", act: "copy", cap: T(lang, "Ugyanott, a 2. lépésnél: „Másolás” — ezt a linket kapja meg a Szállás.hu.") },
    { k: "t", kicker: T(lang, "Vissza a Szállás.hu-ra"), h: T(lang, "A Citoviso linkjével menjen vissza a Szállás.hu adminba"), path: T(lang, "Árak és kapacitás › Naptár szinkron (iCal) › Naptár importálása"), ms: 5500 },
    { k: "p", img: "szallas-03-naptar-szinkron-oldal-naptar-importalasa-gomb-appartman.webp", src: T(lang, "appartman.hu súgó"),
      cap: T(lang, "Vissza a Szállás.hu-ra, ugyanarra az oldalra (Naptár szinkron)."),
      foci: [ { r: [726, 342, 296, 60], t: T(lang, "Most a „Naptár importálása” gombra kattintson.") } ] },
    { k: "p", img: "szallas-04-uj-naptar-importalasa-popup-siker-appartman.webp", src: T(lang, "appartman.hu súgó"),
      cap: T(lang, "Felugrik az „Új naptár importálása” ablak."),
      foci: [
        { r: [152, 432, 886, 53], t: T(lang, "„Naptár linkje”: ide illessze be a Citovisóból másolt linket.") },
        { r: [152, 562, 886, 52], t: T(lang, "„Nevezd el a naptárat”: például „honlap”.") },
        { r: [152, 650, 150, 51], t: T(lang, "Végül „Importálás”. A zöld sáv jelzi, hogy sikerült.") } ] },
    { k: "c", act: "done", cap: T(lang, "Kész: a Citoviso-kártyán „Összekötve”, és látszik, hány foglalt napot hoztunk át. Ha másik szobája is van, azt is ugyanígy, külön kösse össze."), ms: 7000 },
    { k: "t", kicker: T(lang, "Több szoba?"), h: T(lang, "Ismételje meg a lépéseket a többi szobájára is"), s: T(lang, "Minden szobának saját linkje van a portálon és a Citovisóban is."), ms: 5000 },
  ],
  "Airbnb": [
    { k: "t", kicker: T(lang, "Bemutató · kb. 2 perc"), h: T(lang, "Az Airbnb és a Citoviso naptárának összekötése"), s: T(lang, "Két linket cserél ki: az Airbnb-ét ide, a Citovisóét oda. Minden hirdetést külön.") },

    { k: "c", act: "open", cap: T(lang, "A Citoviso-adminban: Modulok › Online foglalás › „Hirdeti máshol is?” — itt az Airbnb kártyája.") },
    { k: "c", act: "copy", cap: T(lang, "Először másolja ki a SAJÁT naptár-linkjét: a 2. lépésnél nyomja meg a „Másolás” gombot.") },
    { k: "t", kicker: T(lang, "Át az Airbnb-re"), h: T(lang, "A kimásolt linkkel menjen át az Airbnb-re (vendéglátó mód)"), path: T(lang, "Naptár › Foglalhatóság › Naptárak bekötése"), ms: 5500 },
    { k: "p", img: "airbnb-01-naptar-foglalhatosag-panel-rentalninja.webp", src: T(lang, "Rental Ninja súgó"),
      cap: T(lang, "Lépjen be az Airbnb-re, vendéglátó (host) módban."),
      foci: [
        { r: [362, 3, 36, 22], t: T(lang, "Felül: „Naptár” (Calendar). Ha több hirdetése van, válassza ki a megfelelőt.") },
        { r: [716, 40, 40, 18], t: T(lang, "Jobb oldalt: „Foglalhatóság” (Availability) fül.") },
        { r: [690, 372, 137, 14], t: T(lang, "A panel aljára görgetve: „Naptárak bekötése” (Connect calendars).") } ] },
    { k: "p", img: "airbnb-02-connect-calendars-rentalninja.webp", src: T(lang, "Rental Ninja súgó"),
      cap: T(lang, "Naptárak bekötése:"),
      foci: [ { r: [8, 122, 288, 58], t: T(lang, "Válassza: „Csatlakozás egy másik webhelyhez” (Connect to another website).") } ] },
    { k: "p", img: "airbnb-03-connect-to-another-website-step1-link-rentalninja.webp", src: T(lang, "Rental Ninja súgó"),
      cap: T(lang, "Két lépés jelenik meg: az Airbnb linkje ki, a Citovisóé be."),
      foci: [
        { r: [18, 262, 288, 60], t: T(lang, "1. lépés: „Másolás” (Copy) — ez az Airbnb naptár-linkje, ezt viszi át a Citovisóba.") },
        { r: [18, 440, 288, 100], t: T(lang, "2. lépés: ide illessze be a Citovisóból másolt linket, és adjon nevet (pl. „honlap”).") },
        { r: [18, 562, 288, 43], t: T(lang, "Végül „Naptár hozzáadása” (Add calendar).") } ] },
    { k: "t", kicker: T(lang, "Vissza a Citovisóba"), h: T(lang, "Az Airbnb linkjével menjen vissza a Citoviso-adminba"), path: T(lang, "Modulok › Online foglalás › Hirdeti máshol is?"), ms: 5500 },
    { k: "c", act: "paste", cap: T(lang, "Vissza a Citovisóba: illessze be az Airbnb linkjét az 1. lépés mezőjébe, és nyomja meg az „Összekötés” gombot.") },
    { k: "c", act: "done", cap: T(lang, "Kész: „Összekötve”. Látszik, mikor frissült, és hány foglalt napot hoztunk át."), ms: 7000 },
    { k: "t", kicker: T(lang, "Több szoba?"), h: T(lang, "Ismételje meg a lépéseket a többi szobájára is"), s: T(lang, "Minden szobának saját linkje van a portálon és a Citovisóban is."), ms: 5000 },
  ],
};
}
