// THE LANDSCAPE UNIT (tájegység) of a point (12-03, owner via the coordinator: „szerintem nem elég részletes a település
// besorolás, hogy jó hero jöjjön” — Beregi Apartman, Tiszaújváros, opened on a hill picture from hundreds of km away). The base
// hero (engine/stock.baseHeroPool) matches a library landscape to a lead by this key FIRST — a picture opens a page only in its
// own unit — and the distance ceiling comes after. The library's pictures carry the same key, computed from their own
// coordinate by this same function (scripts/stock-build.mts), so the two sides can never drift apart.
//
// Hungary: the middle / small landscape units (középtáj / kistáj level — Tisza mente, Borsodi-Mezőség, Bükkalja, Mátra,
// Balaton-felvidék, Őrség, Mecsek, Duna–Tisza köze…). Croatia: Istria, the Kvarner coast and its islands, the northern /
// central / southern Dalmatian coast and their islands apart, Lika–Velebit, Gorski kotar, the Dalmatian hinterland and the
// continental regions. Greece: the island groups, the coasts by their gulfs, the mountain lodging country and the plains.
// Each unit is drawn by one or more anchor points; a point belongs to the unit of its nearest anchor in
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
  // Greece (GR alap 2026-12-13): the islands by their groups, the coasts by their gulfs, the mountain lodging country (Zagori,
  // Parnassos, Arcadia, Western Macedonia) and the plains apart — a Cretan beach never opens a Pelion or Meteora page.
  GR: [
    U("GR-crete-west", "Nyugat-Kréta (Chania, Rethymno)", "coast", [35.51, 24.02], [35.37, 24.47], [35.24, 23.68], [35.49, 23.65], [35.2, 24.08]),
    U("GR-crete-east", "Közép- és Kelet-Kréta (Heraklion, Lasithi)", "coast", [35.34, 25.13], [35.19, 25.72], [35.01, 25.74], [35.2, 26.1], [35.0, 24.8], [35.32, 25.4]),
    U("GR-cyclades", "Kükládok", "coast", [36.42, 25.43], [37.45, 25.33], [37.1, 25.38], [37.08, 25.15], [36.73, 24.42], [37.44, 24.94], [37.54, 25.16], [36.73, 25.28], [36.83, 25.9], [37.84, 24.94], [36.97, 24.71]),
    U("GR-dodecanese", "Dodekanészosz (Rodosz, Kósz, Kárpathosz)", "coast", [36.43, 28.22], [36.09, 28.09], [36.89, 27.29], [36.95, 26.98], [35.5, 27.21], [37.32, 26.55], [37.15, 26.85], [36.61, 27.84]),
    U("GR-north-aegean", "Észak-égei szigetek (Leszbosz, Hiosz, Szamosz, Ikaria, Limnosz)", "coast", [39.1, 26.55], [39.37, 26.17], [38.37, 26.13], [37.75, 26.98], [37.6, 26.2], [39.87, 25.06]),
    U("GR-ionian-north", "Korfu és Paxi", "coast", [39.62, 19.92], [39.75, 19.73], [39.45, 20.0], [39.2, 20.18]),
    U("GR-ionian-south", "Déli Jón-szigetek (Lefkada, Kefalonia, Ithaka, Zakynthosz)", "coast", [38.83, 20.71], [38.71, 20.71], [38.18, 20.49], [38.37, 20.72], [37.78, 20.9], [37.65, 20.85]),
    U("GR-sporades", "Szporádok (Szkiathosz, Szkopelosz, Alonniszosz, Szkirosz)", "coast", [39.16, 23.49], [39.12, 23.73], [39.15, 23.86], [38.9, 24.56]),
    U("GR-pelion", "Pélion és Volosz", "coast", [39.36, 22.94], [39.4, 23.05], [39.38, 23.17], [39.15, 23.25]),
    U("GR-halkidiki", "Halkidiki (Kassandra, Sithonia)", "coast", [40.0, 23.42], [39.95, 23.53], [40.24, 23.28], [40.03, 23.82], [40.09, 23.98], [40.33, 23.98]),
    U("GR-thessaloniki", "Szaloniki és környéke", "coast", [40.64, 22.94], [40.55, 22.98]),
    U("GR-olympus-pieria", "Olümposz és a pieriai part", "coast", [40.27, 22.6], [40.1, 22.5], [40.17, 22.55]),
    U("GR-kavala-thrace-coast", "Kavala, Thászosz és a trák part", "coast", [40.94, 24.41], [40.78, 24.71], [40.72, 24.6], [40.86, 24.7], [40.85, 25.87], [40.47, 25.52]),
    U("GR-attica", "Athén és az attikai part", "coast", [37.98, 23.73], [37.82, 23.77], [37.65, 24.02], [38.02, 24.0]),
    U("GR-saronic", "Szaróni-szigetek (Égina, Hidra, Porosz, Szpéce)", "coast", [37.75, 23.43], [37.35, 23.47], [37.5, 23.45], [37.27, 23.15]),
    U("GR-argolida", "Argolisz (Nafplio, Tolo, Ermioni)", "coast", [37.57, 22.8], [37.52, 22.86], [37.38, 23.25]),
    U("GR-messinia-mani", "Messzénia és Mani (Kalamata, Pilosz, Sztupa)", "coast", [37.04, 22.11], [36.91, 21.7], [36.85, 22.26], [36.67, 22.38], [37.25, 21.67]),
    U("GR-laconia", "Lakónia (Monemvaszia, Githio, Elafonisszosz)", "coast", [36.69, 23.06], [36.76, 22.57], [36.47, 22.97], [37.07, 22.43]),
    U("GR-arcadia", "Arkádia hegyvidéke", "mountain", [37.51, 22.37], [37.6, 22.04], [37.4, 22.0]),
    U("GR-corinth-achaea", "Korinthoszi-öböl déli partja (Korinthosz, Patra, Kalavrita)", "coast", [37.94, 22.93], [38.25, 21.74], [38.08, 22.63], [38.02, 22.11]),
    U("GR-elis", "Élisz partja (Olümpia, Killini)", "coast", [37.64, 21.63], [37.89, 21.12], [37.67, 21.44]),
    U("GR-aetolia", "Etólia–Akarnania (Nafpaktosz, Meszolongi)", "coast", [38.39, 21.83], [38.37, 21.43], [38.53, 21.08]),
    U("GR-epirus-coast", "Epiruszi part (Parga, Szivota, Preveza)", "coast", [39.29, 20.4], [39.42, 20.24], [38.96, 20.75], [39.18, 20.48]),
    U("GR-zagori", "Zagori, Ioannina és Mecovo", "mountain", [39.67, 20.85], [39.87, 20.75], [39.97, 20.72], [39.75, 21.18]),
    U("GR-thessaly-meteora", "Thesszália síkja és a Meteorák", "plain", [39.72, 21.63], [39.64, 22.42], [39.36, 21.92], [39.55, 21.77], [39.25, 21.75]),
    U("GR-parnassos", "Parnasszosz és Delphoi (Arahova)", "mountain", [38.48, 22.58], [38.48, 22.5], [38.53, 22.6]),
    U("GR-evia", "Euboia", "coast", [38.46, 23.6], [38.94, 23.05], [38.77, 23.32], [38.02, 24.42]),
    U("GR-central-greece", "Közép-Görögország belseje (Lamia, Karpeníszi)", "mountain", [38.9, 22.43], [38.91, 21.79]),
    U("GR-west-macedonia", "Nyugat-Makedónia (Kasztoria, Preszpa, Florina)", "mountain", [40.52, 21.27], [40.78, 21.41], [40.78, 21.08], [40.3, 21.79]),
    U("GR-central-macedonia", "Közép-Makedónia belseje (Edessza, Naousza, Kerkini)", "hill", [40.8, 22.05], [40.63, 22.07], [41.2, 23.13], [40.99, 22.87]),
    U("GR-thrace-rhodope", "Rodope és Trákia belseje", "hill", [41.12, 25.4], [41.14, 24.89], [41.2, 26.3]),
  ],
  // Portugal (PT alap 2026-12-16): the Algarve in its three coasts and its hills apart, the wild south-west coast (Costa
  // Vicentina) and the Alentejo coast apart from the Alentejo plain, Lisbon / Sintra–Cascais / Setúbal–Arrábida, the Oeste
  // surf coast, the centre coast, the schist villages and the Serra da Estrela, the Douro valley, the Minho coast and hills,
  // Peneda-Gerês, Trás-os-Montes, and the islands by group — an Algarve beach never opens a Douro or Estrela page.
  PT: [
    U("PT-algarve-west", "Nyugat-Algarve (Lagos, Portimão, Sagres)", "coast", [37.1, -8.67], [37.14, -8.54], [37.01, -8.94], [37.09, -8.36]),
    U("PT-algarve-central", "Közép-Algarve (Albufeira, Vilamoura, Faro)", "coast", [37.09, -8.25], [37.07, -8.12], [37.02, -7.93], [37.08, -8.0]),
    U("PT-algarve-east", "Kelet-Algarve (Olhão, Tavira, Vila Real de Santo António)", "coast", [37.03, -7.84], [37.13, -7.65], [37.19, -7.42]),
    U("PT-algarve-hills", "Az algarvei hegyvidék (Monchique, Caldeirão)", "mountain", [37.32, -8.56], [37.25, -8.0], [37.3, -7.8]),
    U("PT-costa-vicentina", "Délnyugati part — Costa Vicentina (Aljezur, Odeceixe, Milfontes)", "coast", [37.32, -8.8], [37.44, -8.79], [37.73, -8.78], [37.58, -8.79]),
    U("PT-alentejo-coast", "Alentejói part (Comporta, Melides, Sines)", "coast", [38.38, -8.78], [38.15, -8.78], [37.96, -8.86], [38.48, -8.9]),
    U("PT-alentejo", "Alentejo síksága (Évora, Beja, Monsaraz, Mértola)", "plain", [38.57, -7.91], [38.02, -7.86], [38.44, -7.38], [37.64, -7.66], [38.88, -7.16], [38.29, -7.5]),
    U("PT-alto-alentejo", "Észak-Alentejo hegyei (Marvão, Castelo de Vide, Portalegre)", "hill", [39.39, -7.38], [39.29, -7.43], [39.42, -7.37]),
    U("PT-setubal-arrabida", "Setúbal, Arrábida és Sesimbra", "coast", [38.52, -8.89], [38.44, -9.1], [38.48, -9.0]),
    U("PT-lisbon", "Lisszabon és a Tejo torkolata", "coast", [38.72, -9.14], [38.64, -9.24], [38.69, -9.21]),
    U("PT-sintra-cascais", "Sintra és Cascais", "coast", [38.8, -9.39], [38.7, -9.42], [38.78, -9.49]),
    U("PT-oeste-coast", "Nyugati part (Ericeira, Peniche, Óbidos, Nazaré)", "coast", [38.96, -9.42], [39.12, -9.38], [39.36, -9.38], [39.36, -9.16], [39.6, -9.07]),
    U("PT-ribatejo", "Ribatejo és a Tejo völgye (Santarém, Tomar)", "plain", [39.24, -8.68], [39.6, -8.41], [39.46, -8.2]),
    U("PT-leiria-aire", "Leiria, Fátima és a Serra de Aire", "hill", [39.74, -8.81], [39.63, -8.67], [39.55, -8.8]),
    U("PT-centre-coast", "Közép-part (Figueira da Foz, Aveiro, Costa Nova)", "coast", [40.15, -8.86], [40.64, -8.65], [40.61, -8.75], [39.84, -8.97]),
    U("PT-coimbra-bucaco", "Coimbra és a Buçaco", "hill", [40.21, -8.43], [40.37, -8.37]),
    U("PT-schist-villages", "Közép-Portugália palafalvai (Lousã, Zêzere)", "mountain", [40.11, -8.25], [40.04, -7.88], [39.93, -8.15]),
    U("PT-serra-estrela", "Serra da Estrela (Seia, Manteigas, Covilhã, Guarda)", "mountain", [40.32, -7.61], [40.4, -7.54], [40.28, -7.5], [40.53, -7.27], [40.36, -7.7]),
    U("PT-beira-interior", "Belső-Beira (Castelo Branco, Monsanto, Idanha)", "hill", [39.82, -7.49], [40.04, -7.11], [39.92, -7.24]),
    U("PT-viseu-dao", "Viseu és a Dão vidéke", "hill", [40.66, -7.91], [40.53, -8.08]),
    U("PT-douro", "Douro völgye (Peso da Régua, Pinhão, Lamego)", "hill", [41.16, -7.79], [41.19, -7.55], [41.1, -7.3], [41.1, -7.81], [41.15, -8.05]),
    U("PT-porto", "Porto és a part (Gaia, Matosinhos, Vila do Conde)", "coast", [41.15, -8.61], [41.18, -8.69], [41.01, -8.64], [41.38, -8.76]),
    U("PT-minho-coast", "Minho partja (Viana do Castelo, Esposende, Caminha)", "coast", [41.69, -8.83], [41.53, -8.78], [41.87, -8.84]),
    U("PT-minho", "Minho dombvidéke (Braga, Guimarães, Ponte de Lima)", "hill", [41.55, -8.42], [41.44, -8.29], [41.77, -8.58], [41.84, -8.41]),
    U("PT-geres", "Peneda-Gerês", "mountain", [41.73, -8.15], [41.81, -8.16], [41.97, -8.21]),
    U("PT-tras-os-montes", "Trás-os-Montes (Vila Real, Chaves, Bragança, Montesinho)", "mountain", [41.3, -7.74], [41.74, -7.47], [41.81, -6.76], [41.5, -6.97], [41.13, -7.0]),
    U("PT-madeira", "Madeira", "coast", [32.65, -16.91], [32.74, -17.2], [32.82, -17.1], [32.73, -16.73], [32.85, -16.93]),
    U("PT-porto-santo", "Porto Santo", "coast", [33.07, -16.34]),
    U("PT-azores-east", "Azori-szigetek — São Miguel és Santa Maria", "coast", [37.74, -25.67], [37.77, -25.32], [37.86, -25.79], [37.71, -25.45], [36.97, -25.1]),
    U("PT-azores-central", "Azori-szigetek — középső csoport (Terceira, Pico, Faial, São Jorge, Graciosa)", "coast", [38.66, -27.22], [38.53, -28.63], [38.47, -28.4], [38.67, -28.05], [39.05, -28.0]),
    U("PT-azores-west", "Azori-szigetek — Flores és Corvo", "coast", [39.45, -31.13], [39.7, -31.1]),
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
