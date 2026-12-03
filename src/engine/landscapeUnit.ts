// THE LANDSCAPE UNIT (tájegység) of a point (12-03, owner via the coordinator: „szerintem nem elég részletes a település
// besorolás, hogy jó hero jöjjön” — Beregi Apartman, Tiszaújváros, opened on a hill picture from hundreds of km away). The base
// hero (engine/stock.baseHeroPool) matches a library landscape to a lead by this key FIRST — a picture opens a page only in its
// own unit — and the distance ceiling comes after. The library's pictures carry the same key, computed from their own
// coordinate by this same function (scripts/stock-build.mts), so the two sides can never drift apart.
//
// Hungary: the middle / small landscape units (középtáj / kistáj level — Tisza mente, Borsodi-Mezőség, Bükkalja, Mátra,
// Balaton-felvidék, Őrség, Mecsek, Duna–Tisza köze…). Croatia: Istria, the Kvarner coast and its islands, the northern /
// central / southern Dalmatian coast and their islands apart, Lika–Velebit, Gorski kotar, the Dalmatian hinterland and the
// continental regions. Each unit is drawn by one or more anchor points; a point belongs to the unit of its nearest anchor in
// its own country, within UNIT_MAX_KM (farther: no unit — the base hero then needs a picture very near, see stock.ts).

export type UnitKind = "plain" | "hill" | "lake" | "coast" | "mountain";

export interface LandscapeUnit {
  readonly key: string;
  readonly name: string;
  readonly kind: UnitKind;
  readonly at: readonly (readonly [number, number])[];
}

const U = (key: string, name: string, kind: UnitKind, ...at: [number, number][]): LandscapeUnit => ({ key, name, kind, at });

export const LANDSCAPE_UNITS: Readonly<Record<string, readonly LandscapeUnit[]>> = {
  HU: [
    // the Great Plain (Alföld)
    U("HU-pesti-sik", "Pesti-síkság", "plain", [47.4, 19.3], [47.3, 19.15]),
    U("HU-godollo", "Gödöllői-dombság", "hill", [47.6, 19.4]),
    U("HU-duna-menti-sik", "Duna menti síkság", "plain", [47.1, 19.0], [46.6, 18.95], [46.3, 18.9]),
    U("HU-kiskunsag", "Duna–Tisza köze (Kiskunság)", "plain", [46.9, 19.45], [46.65, 19.65], [46.45, 19.5]),
    U("HU-bacska", "Bácskai-síkvidék", "plain", [46.1, 19.25]),
    U("HU-also-tisza", "Alsó-Tisza-vidék", "plain", [46.3, 20.15], [46.65, 20.2]),
    U("HU-koros-maros", "Körös–Maros köze", "plain", [46.55, 20.95], [46.75, 21.2]),
    U("HU-jaszsag", "Jászság", "plain", [47.5, 19.9]),
    U("HU-kozep-tisza", "Közép-Tisza mente", "plain", [47.15, 20.25], [47.0, 20.1]),
    U("HU-nagykunsag", "Nagykunság", "plain", [47.25, 20.85]),
    U("HU-tisza-to", "Tisza-tó vidéke", "lake", [47.62, 20.7]),
    U("HU-hortobagy", "Hortobágy", "plain", [47.58, 21.15]),
    U("HU-hajdusag", "Hajdúság", "plain", [47.5, 21.5], [47.55, 21.65]),
    U("HU-bihar", "Bihari-sík", "plain", [47.15, 21.65]),
    U("HU-borsodi-mezoseg", "Borsodi-Mezőség és Tisza mente", "plain", [47.85, 20.75], [47.93, 21.05], [47.75, 20.55]),
    U("HU-nyirseg", "Nyírség", "plain", [47.85, 21.9], [47.6, 22.1]),
    U("HU-szatmar-bereg", "Szatmár–Bereg (Felső-Tisza)", "plain", [48.05, 22.55], [48.2, 22.3]),
    U("HU-bodrogkoz", "Bodrogköz és Taktaköz", "plain", [48.25, 21.75], [48.05, 21.3]),
    // the Northern Range
    U("HU-budai-hegyseg", "Budai-hegység és Pilis", "hill", [47.55, 18.9], [47.7, 18.85]),
    U("HU-dunakanyar", "Dunakanyar (Visegrádi-hegység)", "hill", [47.78, 18.98]),
    U("HU-borzsony", "Börzsöny", "hill", [47.93, 18.93]),
    U("HU-cserhat", "Cserhát és Nógrád", "hill", [47.9, 19.5], [48.05, 19.75]),
    U("HU-matra", "Mátra", "hill", [47.87, 20.0]),
    U("HU-matraalja", "Mátraalja", "hill", [47.75, 19.95]),
    U("HU-bukkalja", "Bükkalja", "hill", [47.9, 20.4], [47.95, 20.6]),
    U("HU-bukk", "Bükk", "hill", [48.06, 20.5], [48.1, 20.65]),
    U("HU-sajo-hernad", "Sajó–Hernád vidéke", "hill", [48.15, 20.85], [48.25, 20.65]),
    U("HU-aggtelek-cserehat", "Aggteleki-karszt és Cserehát", "hill", [48.45, 20.55], [48.35, 20.95]),
    U("HU-zemplen", "Zempléni-hegység és Tokaj-Hegyalja", "hill", [48.3, 21.4], [48.13, 21.38], [48.45, 21.55]),
    // Transdanubia
    U("HU-gerecse-vertes", "Gerecse és Vértes", "hill", [47.6, 18.45], [47.4, 18.35]),
    U("HU-mezofold", "Mezőföld és Velencei-tó", "plain", [47.05, 18.6], [47.2, 18.6], [46.8, 18.75]),
    U("HU-bakony", "Bakony", "hill", [47.25, 17.8], [47.3, 17.55]),
    U("HU-balaton", "Balaton és partja", "lake", [46.93, 17.85], [46.83, 17.5], [46.95, 18.05], [46.85, 17.95], [46.77, 17.6], [46.9, 18.15], [46.76, 17.3], [46.88, 17.72]),
    U("HU-balaton-felvidek", "Balaton-felvidék és Káli-medence", "hill", [47.0, 17.75], [46.92, 17.55], [47.02, 17.95]),
    U("HU-keszthely-heviz", "Keszthelyi-hegység és Hévíz", "hill", [46.82, 17.2]),
    U("HU-zalai-dombsag", "Zalai-dombság", "hill", [46.75, 16.9], [46.6, 16.95], [46.9, 16.85]),
    U("HU-orseg-gocsej", "Őrség és Göcsej", "hill", [46.85, 16.4], [46.75, 16.6]),
    U("HU-vas-sik", "Vasi- és Rába menti síkság", "plain", [47.2, 16.75], [47.25, 17.05]),
    U("HU-sopron-koszeg", "Soproni- és Kőszegi-hegység", "hill", [47.68, 16.55], [47.38, 16.53]),
    U("HU-kisalfold", "Kisalföld és Szigetköz", "plain", [47.7, 17.6], [47.8, 17.3], [47.5, 17.5]),
    U("HU-tolnai-dombsag", "Tolnai-dombság és Völgység", "hill", [46.5, 18.4], [46.3, 18.3]),
    U("HU-mecsek", "Mecsek és Villányi-hegység", "hill", [46.13, 18.2], [45.87, 18.4]),
    U("HU-kulso-somogy", "Külső-Somogy", "hill", [46.65, 17.95], [46.6, 17.6]),
    U("HU-zselic-belso-somogy", "Zselic és Belső-Somogy", "hill", [46.3, 17.75], [46.4, 17.35]),
    U("HU-drava-ormansag", "Dráva mente és Ormánság", "plain", [45.85, 17.75], [45.95, 17.3]),
    U("HU-sarkoz", "Sárköz és Szekszárdi-dombság", "plain", [46.3, 18.75]),
  ],
  HR: [
    U("HR-istria", "Isztria", "coast", [45.25, 13.65], [45.08, 13.65], [44.87, 13.85], [45.1, 14.1], [45.3, 13.95]),
    U("HR-kvarner-coast", "Kvarner-part (Opatija–Crikvenica–Novi)", "coast", [45.33, 14.33], [45.18, 14.68], [45.1, 14.85]),
    U("HR-kvarner-islands", "Kvarner-szigetek (Krk, Cres, Lošinj, Rab)", "coast", [45.05, 14.6], [44.95, 14.4], [44.55, 14.45], [44.77, 14.75]),
    U("HR-gorski-kotar", "Gorski kotar", "mountain", [45.4, 14.85], [45.35, 14.65]),
    U("HR-lika-velebit", "Lika és Velebit", "mountain", [44.65, 15.35], [44.85, 15.4], [44.5, 15.6]),
    U("HR-north-dalmatia", "Észak-Dalmácia partja (Zadar–Šibenik)", "coast", [44.12, 15.25], [43.85, 15.6], [43.73, 15.9], [43.58, 15.93]),
    U("HR-north-islands", "Észak-dalmát szigetek (Pag, Ugljan, Dugi otok, Kornati)", "coast", [44.45, 15.05], [44.05, 15.1], [43.9, 15.2], [43.8, 15.3]),
    U("HR-central-dalmatia", "Közép-Dalmácia partja (Trogir–Split–Makarska)", "coast", [43.52, 16.25], [43.51, 16.45], [43.44, 16.7], [43.3, 17.02]),
    U("HR-central-islands", "Közép-dalmát szigetek (Brač, Hvar, Vis, Šolta)", "coast", [43.3, 16.6], [43.17, 16.5], [43.06, 16.18], [43.37, 16.3]),
    U("HR-south-dalmatia", "Dél-Dalmácia partja (Pelješac, Dubrovnik)", "coast", [42.65, 18.09], [42.9, 17.5], [42.95, 17.65]),
    U("HR-south-islands", "Dél-dalmát szigetek (Korčula, Mljet, Lastovo)", "coast", [42.95, 17.0], [42.75, 17.5], [42.75, 16.85]),
    U("HR-zagora", "Dalmát Zagora", "hill", [43.7, 16.4], [43.85, 16.05], [43.4, 17.2]),
    U("HR-karlovac", "Karlovac és Kordun", "hill", [45.45, 15.5]),
    U("HR-zagreb", "Zágráb és környéke", "hill", [45.8, 15.95]),
    U("HR-zagorje", "Hrvatsko zagorje és Međimurje", "hill", [46.05, 15.9], [46.35, 16.45]),
    U("HR-slavonia", "Szlavónia", "plain", [45.4, 18.0], [45.55, 18.7], [45.6, 17.2]),
  ],
};

/** A point farther than this from every anchor of its country has no unit. */
export const UNIT_MAX_KM = 80;

function km(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLon - aLon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** The landscape unit of a point in `country` (ISO 2), or null (an unknown country, or too far from every anchor). */
export function landscapeUnitAt(lat: number, lon: number, country: string | null | undefined): LandscapeUnit | null {
  const units = LANDSCAPE_UNITS[String(country ?? "").trim().toUpperCase()];
  if (!units || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  let best: LandscapeUnit | null = null;
  let bestKm = Infinity;
  for (const u of units) {
    for (const [a, b] of u.at) {
      const d = km(lat, lon, a, b);
      if (d < bestKm) {
        bestKm = d;
        best = u;
      }
    }
  }
  return bestKm <= UNIT_MAX_KM ? best : null;
}
