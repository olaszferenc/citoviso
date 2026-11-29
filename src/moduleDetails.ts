// ADR-XXXX (Modulok és díjak „B”, approved plan assets/design-refs/tenant-admin/modulok-dijak §4):
// the inline „Részletek” of a buyable module — WHAT the owner gets, WHAT they must set up, and
// roughly how long that takes. The owner (2026-11-29): „Nincs leírás konkrétan … semmi.”
//
// ⛔ §B.17: every line describes what the module DOES on any tenant's page, never this tenant's
// data, and only what the code actually does (the setup lines name the real fields of
// src/moduleConfig.ts). Hungarian source; the views render each through T(lang, …) and the i18n
// harvest (scripts/extract-i18n.mts) collects every string literal of this file for Bábel.
// A module without an entry shows its catalog publicDesc only.

export interface ModuleDetail {
  /** „Mit kap” — 3–4 concrete points. */
  readonly gives: readonly string[];
  /** „Mit kell Önnek beállítania” — one sentence. */
  readonly setup: string;
  /** Rough minutes the setup takes; 0 = nothing to do. */
  readonly minutes: number;
}

export const MODULE_DETAILS: Readonly<Record<string, ModuleDetail>> = {
  gallery: {
    gives: [
      "Fotógaléria a szállásról az oldalán, nagy, jó minőségű képekkel",
      "Koppintásra nagyban, lapozva is megnézhetők",
      "Ön választja meg, hány kép látszódjon, és cserélheti őket",
    ],
    setup: "Nincs teendő: a meglévő fotóiból azonnal összeáll.",
    minutes: 0,
  },
  rooms: {
    gives: [
      "Szobánként, apartmanonként külön kártya: fotó, férőhely, rövid leírás",
      "A vendég összeveti, melyik egység kell neki",
      "Érdeklődésnél és foglalásnál a vendég egységet választ",
    ],
    setup: "Egységenként megadja a férőhelyet és a rövid leírást, a fotókat a meglévőkből választja.",
    minutes: 10,
  },
  amenities: {
    gives: [
      "Ikonos lista arról, amit a vendég kap: Wi‑Fi, parkolás, klíma, konyha és a többi",
      "A vendég első pillantásra látja, megvan-e, ami neki fontos",
      "Bármikor bővítheti vagy szűkítheti",
    ],
    setup: "Kipipálja a listából, ami a szálláson megvan.",
    minutes: 3,
  },
  pricing: {
    gives: [
      "Ártábla szezononként, áttekinthetően",
      "Megadhatja, mire vonatkozik az ár: éjszakára, főre és éjszakára vagy a teljes tartózkodásra",
      "Megjegyzés az árakhoz: ellátás, felárak, kedvezmények",
    ],
    setup: "Megadja a szezonokat és az árakat; bármikor módosíthatja.",
    minutes: 10,
  },
  location: {
    gives: [
      "Térkép a szállás pontos helyével",
      "Rövid leírás arról, hogyan találnak oda",
      "Parkolási tudnivaló a vendégnek",
    ],
    setup: "A címet a meglévő adataiból töltjük ki; a megközelítést és a parkolást Ön írhatja le.",
    minutes: 2,
  },
  hours: {
    gives: [
      "Érkezés és távozás ideje egy helyen",
      "Megjegyzés a kulcsátadásról vagy a házirendről",
      "Kevesebb telefonos kérdés arról, mikor jöhet a vendég",
    ],
    setup: "Megadja, mettől meddig lehet érkezni és meddig kell távozni.",
    minutes: 2,
  },
  usp: {
    gives: [
      "3–4 rövid érv kiemelve: miért éppen az Ön szállását válasszák",
      "Ami megkülönbözteti a környék többi szállásától",
      "Ön bármikor átírhatja",
    ],
    setup: "Megírja vagy átnézi az érveket.",
    minutes: 5,
  },
  reviews: {
    gives: [
      "Valódi vendégvélemények az oldalon",
      "A Google-értékelés csillagai, ha bekapcsolja",
      "A vendégek az oldalon is írhatnak véleményt",
    ],
    setup: "Kiválasztja, hány vélemény jelenjen meg, és hová kéri az értesítést.",
    minutes: 2,
  },
  poi: {
    gives: [
      "Hetente frissülő helyi programok: fesztiválok, vásárok, koncertek",
      "Mi gyűjtjük össze minden héten",
      "Ön választja ki, melyik jelenjen meg az oldalán",
    ],
    setup: "Kiválasztja, mely programok jelenjenek meg az oldalán.",
    minutes: 5,
  },
  booking: {
    gives: [
      "Foglalási naptár az oldalán: a vendég a szabad napokra küld foglalást",
      "Az ár a dátumokból és az Árak modulból számolódik",
      "Naptár-összekötés a foglalási portálokkal: ami ott foglalt, itt is lezár",
      "Minden foglalási kérésről e-mailt kap",
    ],
    setup: "Megadja a foglalási szabályokat (legrövidebb, leghosszabb foglalás), és bemásolja a portálok naptár-linkjét.",
    minutes: 15,
  },
};

export function moduleDetail(id: string): ModuleDetail | null {
  return MODULE_DETAILS[id] ?? null;
}
