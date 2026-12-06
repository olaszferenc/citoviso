// ADR-0044 END-TO-END guard: does a module's saved setting actually REACH THE PAGE?
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t (gate-scope-check méri)
//
// WHY THIS EXISTS, bluntly: module-config-lint only proves a settings SCREEN exists.
// That is not the promise. The promise is that what the owner types shows up on the
// site. Between the two sat a gap where a tenant could fill in the amenities, press
// save, and nothing changed — worse than the original bug, because it LOOKED like it
// worked. The lint was green throughout.
//
// Same failure mode as ADR-0043 (every guard green on a wrong result) and as the
// `rooms` case. So the rule here is: assert on the RENDERED HTML, never on the
// existence of a form.
//
// For each priced module we set a distinctive value and require it to appear in the
// output of renderSite() across EVERY art template — a module that only renders in
// one skin is not delivered.
//
//   npx tsx scripts/module-render-check.mts

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { renderSite } from "../src/engine/render.js";
import { TEMPLATES } from "../src/engine/templates.js";
import { ARCHETYPES } from "../src/engine/archetypes.js";
import { SKINS } from "../src/engine/skins.js";
import { SAMPLE_REVIEWS } from "../src/engine/primitives.js";
import { MODULE_CATALOG } from "../src/modules.js";
import { decorateWithLanguages } from "../src/tenant/multilangCore.js";
import type { Recipe, SiteData } from "../src/engine/recipe.js";

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown): void {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name}${detail === undefined ? "" : ` — ${detail}`}`);
  }
}

const BASE: SiteData = {
  name: "Nyugalom Vendégház",
  tagline: "Csend, kert, Balaton",
  intro: "Kétszáz méterre a strandtól, saját kerttel és árnyas terasszal.",
  highlights: ["Saját parkoló", "Kutyabarát"],
  photos: [
    { url: "/uploads/a.jpg", alt: "kert", provenance: "owner" },
    { url: "/uploads/b.jpg", alt: "szoba", provenance: "owner" },
  ],
  contact: { email: "info@example.com", phone: "+36 30 123 4567", address: "Fő utca 1." },
} as unknown as SiteData;

/**
 * Per module: a config-shaped patch on SiteData plus a NEEDLE that can only appear
 * if that setting was rendered. The needles are deliberately odd strings so a
 * coincidental match is impossible.
 */
const CASES: Record<string, { patch: Partial<SiteData>; needle: string }> = {
  amenities: {
    patch: { amenities: ["Ingyenes wifi", "Zsindelyes kerékpártároló"] } as Partial<SiteData>,
    needle: "Zsindelyes kerékpártároló",
  },
  hours: {
    patch: {
      hours: { checkInFrom: "15:30", checkInTo: "20:00", checkOutUntil: "09:45", note: "" },
    } as Partial<SiteData>,
    needle: "15:30",
  },
  usp: {
    patch: { usp: ["Kétperces séta a nádasig"] } as Partial<SiteData>,
    needle: "Kétperces séta a nádasig",
  },
  // ADR-0214: the weekly program recommender renders PROGRAMS (title + date + place +
  // source), not typed place lines. A program without a source would not render (§B.17),
  // so the fixture carries one.
  poi: {
    patch: {
      poi: [
        {
          title: "Zsindelyes szüreti felvonulás",
          start: "2026-09-26",
          end: null,
          settlement: "Révfülöp",
          distanceKm: null,
          sourceUrl: "https://example.com/programok",
          sourceHost: "example.com",
        },
      ],
      poiArea: "Révfülöp",
    } as Partial<SiteData>,
    needle: "Zsindelyes szüreti felvonulás",
  },
  // Prices hang off the UNIT (ADR-0044/c): the needle is the season label of a
  // specific room, so a flat table that lost the unit could not satisfy it.
  pricing: {
    patch: {
      pricing: {
        currency: "HUF",
        unit: "per_night",
        note: "Az ár tartalmazza az idegenforgalmi adót.",
        units: [
          {
            name: "Kertre néző apartman",
            base: 19000,
            seasons: [{ label: "Nyárközépi főszezon", from: "06-15", to: "08-31", amount: 28000 }],
          },
        ],
      },
    } as Partial<SiteData>,
    needle: "Nyárközépi főszezon",
  },
  // Gallery: what the owner controls is the ORDER (photos[0] is the cover in every
  // template) and how many appear. The needle is the FIRST photo's url, so a
  // template that ignored the order and picked some other image would fail here.
  gallery: {
    patch: {
      photos: [
        { url: "/uploads/valasztott-nyitokep.jpg", alt: "Nyitókép", provenance: "owner" },
        { url: "/uploads/masodik.jpg", alt: "Második", provenance: "owner" },
      ],
    } as Partial<SiteData>,
    needle: "/uploads/valasztott-nyitokep.jpg",
  },
  // The rooms module renders the owner's UNITS (site_unit) — no longer exempt.
  rooms: {
    patch: {
      rooms: [{ name: "Zsindelyes padlásszoba", capacity: "2 fő", price: "19 000 Ft / éj" }],
    } as Partial<SiteData>,
    needle: "Zsindelyes padlásszoba",
  },
  location: {
    patch: {
      location: { showMap: true, approachNote: "A templomnál jobbra.", parkingNote: "Udvari parkoló" },
    } as Partial<SiteData>,
    needle: "A templomnál jobbra.",
  },
  newsletter: {
    patch: {
      newsletter: { title: "Maradjunk kapcsolatban", subtitle: "Évente néhány levél." },
    } as Partial<SiteData>,
    needle: "Évente néhány levél.",
  },
  // ADR-0046 — no longer exempt. The old exemption ("valós vélemény-adat kell hozzá")
  // described the DATA gap, not a reason the render could not be measured; once the
  // first-party layer existed the exemption was just a blind spot with a note on it.
  reviews: {
    patch: {
      reviews: [
        { quote: "A tornácon reggeliztünk, és senki nem sürgetett.", author: "Kovács Anna" },
      ],
    } as Partial<SiteData>,
    needle: "A tornácon reggeliztünk, és senki nem sürgetett.",
  },
};

// ⛔ A POLCRÓL LEVETT modul nem mérhető ezen az állításon: nincs oldal-szekciója,
// mert szándékosan nem renderel (src/modules.ts › `retired`). A kivétel a KATALÓGUSBÓL
// származik, nem kézi listából — így egy visszakapcsolás automatikusan visszahozza a
// mérés alá, és egy újabb levétel sem felejtődik el itt.
const retired = MODULE_CATALOG.filter((m) => m.retired).map((m) => m.id);
const priced = MODULE_CATALOG.filter((m) => m.priceMonthly > 0 && !m.retired).map((m) => m.id);
if (retired.length) {
  console.log(`  – levéve a polcról (nem renderel, szándékosan): ${retired.join(", ")}\n`);
}
const templateIds = Object.keys(TEMPLATES);

console.log(`Modul-konfig → renderelt oldal (${templateIds.length} sablon):\n`);

for (const id of priced) {
  const c = CASES[id];
  if (!c) {
    // Modules whose delivery is proven elsewhere get an explicit exemption with a
    // reason — silence here would be exactly the blind spot this script exists for.
    const EXEMPT: Record<string, string> = {
      booking: "külön mérve: module-config-check + shot-booking-form",
      email: "postafiók-szolgáltatás, nem oldal-szekció",
      // Not a SiteData section: the paid delivery is the language LAYER —
      // asserted for real a few blocks lower (nyelvváltó + hreflang a renderen).
      multilang: "külön mérve lent: nyelvváltó/hreflang-dekoráció assert",
    };
    if (EXEMPT[id]) {
      console.log(`  – ${id}: kihagyva (${EXEMPT[id]})`);
      continue;
    }
    failures++;
    console.error(`  ✗ ${id}: NINCS renderelés-ellenőrzés és nincs indokolt kivétel sem.`);
    continue;
  }

  const data = { ...BASE, ...c.patch } as SiteData;
  const missing: string[] = [];
  for (const t of templateIds) {
    const recipe: Recipe = { template: t, skin: "", archetype: "", sections: [] };
    let html = "";
    try {
      html = renderSite(recipe, data, { phase: "live" });
    } catch (err) {
      missing.push(`${t}(hiba: ${(err as Error).message.slice(0, 40)})`);
      continue;
    }
    if (!html.includes(c.needle)) missing.push(t);
  }
  check(
    `${id}: a beállított érték megjelenik az oldalon`,
    missing.length === 0,
    missing.length ? `hiányzik ${missing.length}/${templateIds.length} sablonból: ${missing.slice(0, 4).join(", ")}` : undefined,
  );
}

// ── ADR-0063: the multilang module's delivery reaches the page ──────────────
// Its "render" is not a SiteData section but the language layer: the guest must
// SEE the way to the paid language versions (switcher) and the crawlers must get
// the hreflang alternates. Asserted on a real template render + decoration —
// deleting the decoration call or the widget makes this red.
{
  const recipe: Recipe = { template: templateIds[0]!, skin: "", archetype: "", sections: [] };
  const html = decorateWithLanguages(renderSite(recipe, BASE as SiteData, { phase: "live" }), {
    current: "hu",
    primaryLang: "hu",
    languages: ["de", "en", "pl"],
    baseUrl: "https://pelda.citoviso.com",
  });
  const missing = [
    ['href="/de/"', "de-link"],
    ['hreflang="de"', "hreflang"],
    ['data-cit-module="multilang"', "widget-horgony"],
    ['hreflang="x-default"', "x-default"],
  ].filter(([needle]) => !html.includes(needle!));
  check(
    "multilang: a nyelvváltó + hreflang rákerül a renderelt oldalra",
    missing.length === 0,
    missing.length ? missing.map(([, l]) => l).join(", ") : undefined,
  );
}

// ── ADR-0048: no invented guest quotes, on EITHER render path ───────────────
// What shipped: an empty review section was filled with SAMPLE_REVIEWS — three made-up
// quotes signed "Péter" and "a Kovács család", on a real business's page, directly under
// that business's real Google average (4,9 · 143). It read as three of those 143. The
// sample marker existed but sat ~1200 characters lower, off-screen while reading.
//
// Measured on BOTH paths deliberately: the fix first landed only in the 16 art templates,
// and all 11 composition archetypes were still fabricating. A guard that watches one path
// would have gone green on a half-done fix.
{
  const lead = {
    ...BASE,
    reviews: undefined,
    rating: { value: 4.9, count: 143 },
  } as unknown as SiteData;

  const fabricating: string[] = [];
  for (const t of templateIds) {
    const html = renderSite({ template: t, skin: "", archetype: "", sections: [] }, lead, {
      phase: "mock",
    });
    if (SAMPLE_REVIEWS.some((r) => html.includes(r.quote))) fabricating.push(`template:${t}`);
  }
  const skin = Object.keys(SKINS)[0]!;
  for (const a of Object.keys(ARCHETYPES)) {
    const html = renderSite(
      { skin, archetype: a, sections: [{ kind: "hero" }, { kind: "reviews" }] },
      lead,
      { phase: "mock" },
    );
    if (SAMPLE_REVIEWS.some((r) => html.includes(r.quote))) fabricating.push(`archetype:${a}`);
  }
  check(
    "⭐⭐ KITALÁLT vendégvélemény sehol nem kerül ki (16 sablon + 11 archetípus)",
    fabricating.length === 0,
    fabricating.slice(0, 6),
  );

  // The honest replacement must actually be there — otherwise "no fabrication" could
  // be won by simply deleting the section, and the module would vanish from the mock.
  const missingHonest = templateIds.filter((t) => {
    const html = renderSite({ template: t, skin: "", archetype: "", sections: [] }, lead, {
      phase: "mock",
    });
    return !html.includes('data-cit-module="reviews-pending"') || !html.includes("143");
  });
  check(
    "helyette a VALÓS Google-szám + őszinte mondat áll ott",
    missingHonest.length === 0,
    missingHonest.slice(0, 5),
  );
}

// The rooms fallback must never DOUBLE-print: 9 templates render the units
// themselves, 7 do not, and the shared block fills only the gap. A duplicated room
// list would look like a bug to the guest and to the owner.
{
  const data = { ...BASE, ...CASES.rooms!.patch } as SiteData;
  /**
   * A LÁTHATÓ szövegben számolunk, nem a nyers HTML-ben.
   *
   * ⚠️ A nyers számlálás ATTRIBÚTUMOKAT is beleszámolt: az `alt`-ot mindig (ezért volt a
   * küszöb „> 2", vagyis egy attribútum-példány eleve elnézve), és 2026-09-21-től a
   * szoba-kártya `data-cit-room-name`-jét is — amitől NÉGY hibátlan sablon pirosra ment.
   * Egy adat-attribútum nem „kétszer kiírt szoba-lista". A tag-eket kivágva a küszöb
   * visszaszigorodik 1-re: a VENDÉG EGYSZER látja a nevet, és a mérés is ezt kérdezi.
   */
  const visible = (html: string): string => html.replace(/<[^>]*>/g, " ");
  const countVisible = (html: string): number =>
    visible(html).split(CASES.rooms!.needle).length - 1;

  const dupes: string[] = [];
  let sample = "";
  for (const t of templateIds) {
    const html = renderSite({ template: t, skin: "", archetype: "", sections: [] }, data, {
      phase: "live",
    });
    if (!sample) sample = html;
    const anchors = html.split('data-cit-module="rooms"').length - 1;
    const names = countVisible(html);
    if (anchors > 1 || names > 1) dupes.push(`${t}(horgony:${anchors}, név:${names})`);
  }
  check(
    "a szoba-lista nem jelenik meg kétszer egyik sablonban sem",
    dupes.length === 0,
    dupes.slice(0, 4).join(", "),
  );
  // ⭐ NEGATÍV KONTROLL a mérőre magára: egy SZÁNDÉKOSAN megduplázott szoba-szekciót a
  // szigorított számlálásnak meg KELL fognia. Enélkül a lazítás észrevétlenül vakká
  // tehetné a kaput pont arra, amiről szól.
  const doubled = sample + sample;
  check(
    "⭐ a duplikátum-mérő ÖNMAGA is bizonyít (megduplázott lap → piros)",
    countVisible(doubled) > 1 && doubled.split('data-cit-module="rooms"').length - 1 > 1,
    `megduplázva: név=${countVisible(doubled)}`,
  );
}

// ── ADR-0058: a missing photo is a DESIGNED fill, never an empty grey box ────
// Owner report 2026-08-23: photoless sample-room cards showed empty boxes, and expired
// Google Places URLs surfaced as the alt text ("N. kép") — bare numbers at the gallery.
{
  // (a) Source rule: any template that renders its OWN room image slot (`r.photo`) must
  // also theme the empty case with photoFill — otherwise it falls back to an empty box.
  const dir = path.join(path.resolve(import.meta.dirname, ".."), "src/engine/templates");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".ts"));
  const emptyBox: string[] = [];
  for (const f of files) {
    const src = await readFile(path.join(dir, f), "utf8");
    if (src.includes("r.photo") && !src.includes("photoFill(")) emptyBox.push(f.replace(/\.ts$/, ""));
  }
  check(
    "⭐⭐ üres szoba-kép SEHOL — a fotó nélküli slot dizájnos kitöltést kap (photoFill)",
    emptyBox.length === 0,
    emptyBox.slice(0, 6),
  );

  // (b) Render rule: every page ships the broken-image runtime, so a dead photo URL is
  // swapped for the designed fill instead of showing the alt text (the "1,2,3,4" bug).
  const noRuntime = templateIds.filter((t) => {
    const html = renderSite({ template: t, skin: "", archetype: "", sections: [] }, BASE, {
      phase: "mock",
    });
    return !html.includes("data-cit-filled");
  });
  check(
    "⭐⭐ minden oldal viszi a törött-kép futásidejű kitöltőt (nincs alt-szám a galériában)",
    noRuntime.length === 0,
    noRuntime.slice(0, 6),
  );
}

// ── The mock's program sample (ADR-0300, owner's decision 2026-10-02 — overrides
// ADR-0218 ②③): the lead sees program TYPES with NO date and NO weekday, so nothing on
// the page reads as an event someone could turn up to; the section carries the same
// "Minta" pill as every other sample section. Still no invented place, distance or
// source (§B.17 / ADR-0061). Coordinator 12-06: and NO line promising dates and sources above rows that have neither
// (it read "a következő két hét valós eseményeit Zamárdi 30 km-es körzetéből, dátummal és forrással").
{
  const lead = { ...BASE, place: { city: "Zamárdi" } } as unknown as SiteData;
  const DATEY = /\b(jan|febr?|márc|ápr|máj|jún|júl|aug|szept|okt|nov|dec)\.|hétfő|kedd|szerda|csütörtök|péntek|szombat|vasárnap/i;
  const bad: string[] = [];
  for (const t of templateIds) {
    const html = renderSite({ template: t, skin: "", archetype: "", sections: [] }, lead, { phase: "mock" });
    const m = /<section[^>]*data-cit-module="poi"[\s\S]*?<\/section>/.exec(html);
    const sec = m?.[0] ?? "";
    const text = sec.replace(/<[^>]*>/g, " ");
    const rowsText = (/<ol class="cit-ev__list">[\s\S]*?<\/ol>/.exec(sec)?.[0] ?? "").replace(/<[^>]*>/g, " ");
    const why = [
      !sec && "nincs poi-szekció",
      (sec.match(/class="cit-ev__row/g)?.length ?? 0) !== 10 && "nem 10 sor",
      !/<h2>[^<]*<span class="cit-modsec__minta">/.test(sec) && "nincs Minta-pirula a címen",
      /class="cit-ev__(date|when)"|data-cit-ev-shift|data-d="/.test(sec) && "dátum a mintán",
      DATEY.test(rowsText) && "hónap/nap a sorokban",
      /Forrás|Helyben|\d\s*km\b/.test(rowsText + text) && "kitalált forrás/távolság",
      /dátummal|forrással|km-es körzet|két hét/i.test(text) && "dátumot/forrást ígérő felirat a minta fölött",
    ].filter(Boolean);
    if (why.length) bad.push(`${t}(${why.join(",")})`);
  }
  check(
    "⭐⭐ a mock programajánló-mintája kitöltött, Minta-pirulás, DÁTUM NÉLKÜLI, és NEM talál ki helyet/távolságot/forrást",
    bad.length === 0,
    bad.slice(0, 4).join(" · "),
  );
}

// ── A lead plan's REAL programs (src/events/leadPrograms.ts, coordinator 12-06): the gathered events around the lead
// render as the A block with date + source; every row carries its last day for the runtime, and the marked sample
// rides along inert in a <template> (shown once every row has expired). A tenant page has neither.
{
  const { leadProgramRows } = await import("../src/events/leadProgramRows.js");
  const at = { lat: 46.9, lon: 17.9, city: "Zamárdi" };
  const ev = (id: string, settlement: string, dLat: number, start: string, src = "https://example.org/e") =>
    ({ id, name: `Esemény ${id}`, start, end: null, settlement, lat: at.lat + dLat, lon: at.lon, sourceUrl: src });
  const events = [
    ev("far", "Messze", 0.4, "2026-12-07"), // ~44 km: outside the circle
    ev("nosrc", "Siófok", 0.05, "2026-12-07", ""), // no source: never a row
    ev("own", "Zamárdi", 0.03, "2026-12-09"),
    ...Array.from({ length: 11 }, (_, i) => ev(`n${i}`, `Falu${i}`, 0.02 * (i + 2), `2026-12-${String(8 + (i % 5)).padStart(2, "0")}`)),
  ];
  const { rows, area } = leadProgramRows(events, at, { radiusKm: 30, max: 10 });
  const own = rows.find((r) => r.settlement === "Zamárdi");
  check(
    "⭐⭐ a lead-terv valós programjai: csak a 30 km-es körből, csak forrással, a saját település „Helyben”, a 10 legközelebbi, dátum szerint",
    rows.length === 10 && !rows.some((r) => r.settlement === "Messze" || !r.sourceUrl) && own?.distanceKm === null &&
      area === "Zamárdi" && !rows.some((r) => r.title === "Esemény n10") &&
      rows.every((r, i) => i === 0 || rows[i - 1]!.start <= r.start),
    JSON.stringify({ n: rows.length, area, own: own?.distanceKm, titles: rows.map((r) => r.title) }),
  );
  const t0 = templateIds[0]!;
  const snap = renderSite({ template: t0, skin: "", archetype: "", sections: [] },
    { ...BASE, place: { city: "Zamárdi" }, poi: rows, poiArea: area, poiSnapshot: true } as unknown as SiteData, { phase: "mock" });
  const live = renderSite({ template: t0, skin: "", archetype: "", sections: [] },
    { ...BASE, place: { city: "Zamárdi" }, poi: rows, poiArea: area } as unknown as SiteData, { phase: "live" });
  const sec = /<section[^>]*data-cit-module="poi"[\s\S]*?<\/section>/.exec(snap)?.[0] ?? "";
  const shown = sec.replace(/<template[\s\S]*?<\/template>/, "");
  const tpl = /<template class="cit-ev__fallback">([\s\S]*?)<\/template>/.exec(sec)?.[1] ?? "";
  check(
    "⭐⭐ a lead-terv valós programsora dátummal + forrással, lejárat-jellel; a Minta-tartalék csak <template>-ben; élesen egyik sincs",
    /data-cit-ev-snapshot/.test(sec) && (shown.match(/data-cit-ev-end="2026-12-\d\d"/g)?.length ?? 0) === 10 &&
      (shown.match(/class="cit-ev__date"/g)?.length ?? 0) === 10 && /Forrás:/.test(shown) && !/cit-modsec__minta/.test(shown) &&
      (tpl.match(/cit-ev__row--type/g)?.length ?? 0) === 10 && /cit-modsec__minta/.test(tpl) &&
      !/data-cit-ev-end|data-cit-ev-snapshot|cit-ev__fallback/.test(live),
    `snapshot=${/data-cit-ev-snapshot/.test(sec)} end=${shown.match(/data-cit-ev-end="2026-12-\d\d"/g)?.length} date=${shown.match(/class="cit-ev__date"/g)?.length} src=${/Forrás:/.test(shown)} pill=${/cit-modsec__minta/.test(shown)} tplRows=${tpl.match(/cit-ev__row--type/g)?.length} tplPill=${/cit-modsec__minta/.test(tpl)} live-leak=${/data-cit-ev-end|data-cit-ev-snapshot|cit-ev__fallback/.test(live)}`,
  );
}

if (failures) {
  console.error(
    `\n⛔ module-render-check: ${failures} modul beállítása NEM jut el az oldalra. ` +
      `Amit a tulaj beír és elment, annak látszania kell.`,
  );
  process.exit(1);
}
console.log("\n✅ module-render-check: minden felárazott modul beállítása eljut a renderelt oldalra.");
