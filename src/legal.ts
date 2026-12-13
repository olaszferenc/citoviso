// Deterministic legal texts (03-INVARIANTS §H.22: legal wording is NEVER
// AI-generated at runtime — it lives here, versioned, and the accepted version
// is stamped onto the record that carries the acceptance).

/**
 * §A photo-rights self-declaration, accepted at order submit. Covers the three
 * mandatory elements: possession of rights, warranty, indemnification.
 */
export const PHOTO_RIGHTS_DECLARATION_V1 =
  "Kijelentem, hogy a honlapomon megjelenítendő fényképek tekintetében " +
  "felhasználási joggal rendelkezem, vagy az élesítésig saját, jogtiszta " +
  "képeket töltök fel. Szavatolom, hogy az általam jóváhagyott képek " +
  "felhasználása harmadik személy jogát nem sérti, és vállalom, hogy az ebből " +
  "eredő igények alól a Citoviso-t mentesítem (kártalanítás).";

/**
 * Consumer waiver of the withdrawal right, accepted by 'individual' buyers at
 * order submit (0029).
 *
 * WHY IT IS MANDATORY: we go live immediately on payment, i.e. we begin (and
 * complete) performance inside the 14-day withdrawal window. Under 45/2014.
 * (II. 26.) Korm. r. 29. § (1) a) the consumer only loses the withdrawal right
 * if they gave EXPRESS PRIOR consent to start performance AND acknowledged the
 * forfeiture. Without this record a consumer could withdraw for 14 days after
 * their site was built and demand a full refund.
 *
 * Business ('business') buyers are not consumers — this is NULL for them.
 */
export const WITHDRAWAL_WAIVER_V1 =
  "Kifejezetten kérem és hozzájárulok, hogy a Citoviso a szolgáltatás " +
  "teljesítését — a honlapom elkészítését és élesítését — a 14 napos elállási " +
  "határidő lejárta előtt, a fizetést követően azonnal megkezdje. Tudomásul " +
  "veszem, hogy a szolgáltatás egészének teljesítését követően a 45/2014. " +
  "(II. 26.) Korm. rendelet 29. § (1) bekezdés a) pontja alapján az elállási, " +
  "illetve felmondási jogomat elveszítem.";

/**
 * SHORT summaries of the two long consents, shown as the visible row label at
 * checkout — the full statutory text opens in place behind "Teljes szöveg".
 *
 * ⚠️ THESE DO NOT REPLACE THE STAMPED TEXT. What lands on the order is still
 * `WITHDRAWAL_WAIVER_V1` / `RECURRING_MANDATE_V1` verbatim (§H.22); these exist
 * because the full wordings are 270+ and 390+ characters, and at 390px they
 * pushed the pay button ~900px below the fold — a measured defect: the notice
 * ended MID-SENTENCE at the panel edge ("…a 14 napos"), which is worse than a
 * summary with the whole text one tap away.
 *
 * Each MUST be a complete sentence on its own, and must not soften the meaning:
 * the forfeiture and the automatic charge are named, not implied.
 */
export const WITHDRAWAL_WAIVER_SHORT_V1 =
  "Kérem az azonnali kezdést, és tudomásul veszem, hogy ezzel elveszítem a " +
  "14 napos elállási jogomat.";

export const RECURRING_MANDATE_SHORT_V1 =
  "Hozzájárulok az ismétlődő kártyás fizetéshez: a díjat a fordulónapon " +
  "automatikusan leemeljük.";

/**
 * VAT status shown next to the price. Until this slice the whole purchase path
 * said NOTHING about VAT — the buyer could not tell whether 74 925 Ft was gross
 * or net, on the one screen where that question decides what they owe.
 *
 * ⛔ These must stay tied to the invoice's `vatKey` (src/payment/service.ts:
 * "AAM" normally, "TAM" for reverse charge). ADR-0098 defers the VAT question
 * until size forces it; the DAY the seller leaves AAM the invoice starts issuing
 * a different key, and this sentence has to move with it — that is why it lives
 * here next to the other stamped wordings and NOT inline in the runtime JS.
 */
export const VAT_NOTE_AAM =
  "Az ár ÁFÁ-t nem tartalmaz — a szolgáltató alanyi adómentes (AAM).";

/** Shown once a foreign business buyer enters an EU VAT number (Áfa tv. 37. §). */
export const VAT_NOTE_REVERSE_CHARGE =
  "Az ár ÁFÁ-t nem tartalmaz — közösségi adószámmal a fordított adózás " +
  "szabályai szerint számlázunk; a számot a beküldéskor ellenőrizzük.";

/**
 * ÁSZF + privacy-notice acceptance, accepted by BOTH buyer types (0029).
 *
 * The ÁSZF document now exists (ADR-0056): `ASZF_V1` below, served at /aszf.
 * The configurator still only renders the acceptance row when `config.termsUrl`
 * resolves, which happens once the Impresszum env fields are filled — a
 * tick-box pointing at a document full of `[KITÖLTENDŐ: …]` is worth no more
 * than one pointing at a 404.
 */
export const TERMS_ACCEPTANCE_V1 =
  "Elfogadom a Citoviso Általános Szerződési Feltételeit, és megismertem az " +
  "Adatkezelési tájékoztatót.";

/**
 * ADR-0440 (kerdes-inditas, owner 2026-11-12: „egy mondat a gomb alatt elég”) — the ONE-CLICK
 * trial's click-wrap: the sentence under the „Indítsa el” button stands for BOTH ticks the old
 * trial form had (the ÁSZF and the §A photo declaration). It carries the declaration's three
 * mandatory elements (rights, warranty, indemnification) in the visitor's grammar, and it is
 * stamped onto free_trial (terms_text AND photo_rights_text) as the wording that was accepted.
 * The page shows exactly this text (manifest `trial.clickwrap`), the two document names linked.
 */
export const TRIAL_CLICKWRAP_V1 =
  "Az „Indítsa el” gombbal elfogadja a Citoviso Általános Szerződési Feltételeit, megismerte az " +
  "Adatkezelési tájékoztatót, és kijelenti, hogy a honlapon megjelenítendő fényképek tekintetében " +
  "felhasználási joggal rendelkezik, azok felhasználása harmadik személy jogát nem sérti, és az ebből " +
  "eredő igények alól a Citoviso-t mentesíti.";

/**
 * ADR-0088 ⑨ — recurring card mandate, accepted at checkout ALONGSIDE the ÁSZF.
 *
 * WHY A SEPARATE TICK: the charge is merchant-initiated on a stored credential.
 * Card-scheme rules (and fair-information duty) want the mandate consented to
 * explicitly and evidenced — not buried in a general terms acceptance. Stamped
 * onto the order exactly like §A and the ÁSZF row: the WORDING is recorded, not
 * a reference to it, so a later dispute is answered from that row.
 */
export const RECURRING_MANDATE_V1 =
  "Hozzájárulok az ismétlődő bankkártyás fizetéshez: a fizetési szolgáltató a " +
  "kártyaadataimat ismétlődő fizetéshez tárolja (a Citoviso azokat nem ismeri " +
  "meg), és a Citoviso az esedékes előfizetési díjat a fordulónapon a tárolt " +
  "kártyáról automatikusan leemeli. Tudomásul veszem, hogy a terhelés összege a " +
  "megrendelt csomagom szerint változhat, a terhelés előtt legalább 3 nappal " +
  "e-mailben értesítést kapok, és a megbízást bármikor visszavonhatom az " +
  "adminisztrációs felületen.";

/**
 * Version tag stamped alongside accepted legal text. Bump when the SUBSTANCE of
 * ASZF_V1 changes — a customer is bound by the version they accepted, so an
 * older order's `terms_text` must never be reinterpreted under newer wording
 * (ADR-0056: 🚪 one-way once accepted).
 */
// 1.2 (2026-09-16): Barion acquirer remarks — §1 payment-provider exclusion on
// operated sites, §2 statement descriptor + Apple Pay limitation, §4 exact
// cancellation route. Substance changed → version bumped (ADR-0056).
// 1.3 (2026-09-29): §9 — a custom-domain order only BLOCKS the amount on the card
// (Barion DelayedCapture, ADR-0251); the charge follows a successful registration (ADR-0277).
// 1.4 (2026-10-09): §1 — the card-less free trial (ADR-0342/0344), owner-approved wording; the
// 90-day retention after the trial ends is the owner's retention decision (ADR-0345).
// 1.5 (2026-10-11): §9 — the domain fee is per ending and is part of the package where the
// price list says so (ADR-0360 ②③); the platform address (<név>.citoviso.com) is kept for
// every subscriber, custom domain or not (ADR-0360 ⑤). Wording awaits the owner's approval.
export const ASZF_VERSION = "1.5";
/** Effective date of ASZF_VERSION, shown on the page and in the acceptance record. */
export const ASZF_EFFECTIVE_FROM = "2026-10-11";

/** One numbered chapter of a legal document. `body` entries are paragraphs. */
export interface LegalSection {
  readonly heading: string;
  readonly body: readonly string[];
}

/**
 * ÁSZF — General Terms (Eker.tv. 5. §, Ptk.). DETERMINISTIC per §H.22: this text
 * is authored, versioned and stamped; it is never AI-generated or AI-translated.
 * Another language means another country's LEGAL PACK, not a translation pass.
 *
 * The provider's identity is deliberately absent here — it is rendered from
 * `config.legalEntity` so the registry facts live in the prod .env, not in git.
 *
 * ⚠️ NOT LAWYER-REVIEWED. Covers the statutory duties and encodes the owner's
 * business decisions (ADR-0056 §"üzleti gerinc"); review is required before the
 * first live sale, especially §8 (liability) and §9 (domain transfer).
 */
export const ASZF_V1: readonly LegalSection[] = [
  {
    heading: "1. A szerződés tárgya", // i18n-exempt: legal pack (§H.22)
    body: [
      "A Szolgáltató a Megrendelő vállalkozása számára honlapot állít elő és üzemeltet " +
        "előfizetéses formában, a Megrendelő által megadott és jóváhagyott adatok alapján. " +
        "A szolgáltatás magában foglalja a honlap tárhelyét, a megjelenített tartalom " +
        "szerkeszthetőségét egy önkiszolgáló felületen, valamint a megrendelt kiegészítő " +
        "modulokat.",
      "A szerződés a Megrendelő megrendelésének Szolgáltató általi visszaigazolásával és a " +
        "díj megfizetésével jön létre. A megrendeléskor bemutatott mintaoldal (látványterv) " +
        "és az éles honlap ugyanabból a rendszerből készül: a Megrendelő azt kapja, amit a " +
        "mintán látott.",
      // 1.4 (owner-approved 2026-10-09, ADR-0342/0344): the free trial forms no paid
      // contract — it pauses at the end, and nothing is charged without an explicit order.
      // "a próbaidő végétől számított 90 napig" = the retention decision (ADR-0345), the
      // only deviation from the approved text.
      "Ingyenes próbaidőszak: a Szolgáltató a meghirdetett ideig díjmentesen, fizetési adat " +
        "megadása nélkül biztosítja a szolgáltatást teljes funkcionalitással. A próbaidő végén " +
        "a honlap szünetel, a fiók és az adatok megmaradnak a próbaidő végétől számított " +
        "90 napig; díjat a Szolgáltató csak a Megrendelő kifejezett megrendelése és " +
        "fizetése után számít fel.",
      // 2026-09-16, Barion remark -001/1 (card-scheme rules): the reviewer read the
      // T&C as "builds sites for partners" and asked us to state explicitly that no
      // online payment provider can be wired into the sites offered under these
      // terms. That IS the model (rented, fully operated sites; booking forms
      // forward enquiries and never take money) — so the exclusion is said out loud.
      "A honlapot teljes körűen a Szolgáltató üzemelteti, és azt a Megrendelő a " +
        "szolgáltatás részeként bérli. A kártyatársasági szabályokra tekintettel a " +
        "Szolgáltató által üzemeltetett honlapokba online fizetési szolgáltató (fizetési " +
        "kapu, bankkártyás elfogadás) nem köthető be, és a honlapon közvetlen online " +
        "értékesítés nem folytatható. A honlap külső foglalási vagy értékesítési felületre " +
        "mutató hivatkozást tartalmazhat (például Booking.com); a fizetés ilyenkor minden " +
        "esetben a külső felületen történik. A honlap foglalási és ajánlatkérő űrlapjai " +
        "érdeklődés továbbítására szolgálnak, fizetési funkció nélkül.",
    ],
  },
  {
    heading: "2. Díjak és fizetés", // i18n-exempt: legal pack (§H.22)
    body: [
      "A díjakat a megrendelés pillanatában érvényes, a megrendelői felületen feltüntetett " +
        "árak határozzák meg. Az ár tartalmazza az alapcsomag havi díját és a megrendelt " +
        "modulok díját. Éves előrefizetés esetén a Szolgáltató kedvezményt ad, amelynek " +
        "mértékét a megrendelői felület a megrendelés előtt feltünteti.",
      "A Szolgáltató a díjról a jogszabályoknak megfelelő számlát állít ki elektronikus " +
        "úton, amelyet a Megrendelő elfogad.",
      // 2026-09-09: a fizetési szolgáltatót NÉVVEL kell megneveznie az ÁSZF-nek — ez az
      // elfogadóhely-jóváhagyás kifejezett feltétele, és a mi szövegünk eddig végig
      // névtelenül „a fizetési szolgáltató"-t írt (mérve az ÉLES /aszf-en: 0 említés).
      // Az engedélyszám két független forrásból ellenőrizve, nem emlékezetből.
      "Az online bankkártyás fizetések a Barion rendszerén keresztül valósulnak meg. " +
        "A bankkártya-adatok a Szolgáltatóhoz nem jutnak el: azokat a Megrendelő " +
        "közvetlenül a fizetési szolgáltatónak adja meg, a Szolgáltató csak a tranzakció " +
        "végeredményéről kap tájékoztatást. A szolgáltatást nyújtó Barion Payment Zrt. a " +
        "Magyar Nemzeti Bank felügyelete alatt álló intézmény, engedélyének száma: " +
        // 2026-09-16, Barion remark -003/2: the statement descriptor must be named in
        // the T&C so the buyer recognises the charge on their bank statement.
        "H-EN-I-1064/2013. A bankkártyás fizetéskor a Megrendelő bankszámlakivonatán " +
        "elfogadóhelyként a Barion Payment Zrt. jelenik meg.",
      // ADR-0088 ⑨: recurring card mandate — the MIT charge (ADR-0080 ④) has been
      // running since the token slice, but the customer was never told about it in
      // writing. A stored-credential mandate MUST be disclosed (card-scheme rules +
      // fair-information duty), and it must be revocable by the customer.
      "Ha a Megrendelő a fizetést bankkártyával teljesíti, a fizetési szolgáltató a " +
        "kártyaadatokat ismétlődő fizetéshez tárolja (a Szolgáltató a kártyaadatokat nem " +
        "ismeri meg és nem tárolja). A Megrendelő ezzel hozzájárul ahhoz, hogy a " +
        "Szolgáltató a mindenkori előfizetési díjat a fordulónapon a tárolt kártyáról " +
        "automatikusan leemelje, külön fizetési művelet nélkül. A terhelés összege a " +
        "megrendelt csomagnak megfelelően változhat (modul be- vagy kikapcsolása, " +
        "havi/éves fizetésre váltás); a Szolgáltató a fordulónap előtt legalább 3 nappal " +
        "e-mailben tájékoztat a következő terhelés összegéről és időpontjáról. " +
        // 2026-09-16, Barion remark -003: Apple Pay supports one-time payments only;
        // Barion asked that buyers be informed of the recurring limitation.
        "Apple Pay-jel csak egyszeri fizetés teljesíthető; az ismétlődő fizetéshez " +
        "bankkártya-regisztráció szükséges.",
      "A Megrendelő az ismétlődő fizetési megbízást bármikor, indoklás nélkül " +
        "visszavonhatja a megrendelői felületen. A visszavonás a jövőre nézve hatályos: a " +
        "már teljesített terheléseket nem érinti, és nem szünteti meg a fizetési " +
        "kötelezettséget — ilyenkor a Szolgáltató a további díjakról fizetési linket " +
        "(díjbekérőt) küld, amelyet a Megrendelő maga egyenlít ki.",
      "A Szolgáltató az árait a jövőre nézve módosíthatja; a módosítás a már kifizetett " +
        "időszakot nem érinti, és arról a Szolgáltató a megújulás előtt legalább 15 nappal " +
        "értesítést küld.",
    ],
  },
  {
    heading: "3. Az előfizetés időtartama, megújulás és értesítés", // i18n-exempt: legal pack (§H.22)
    body: [
      "Az előfizetés a megrendelt időszakra (havi vagy éves) szól. A Szolgáltató az " +
        "előfizetés lejárata előtt legalább 15 nappal automatikus értesítést küld a " +
        "Megrendelő megadott e-mail címére arról, hogy az előfizetés lejár, és hogy " +
        "hosszabbítás hiányában a honlapot a lejáratot követően lekapcsolja.",
      "Hosszabbítás hiányában a Szolgáltató a honlapot a lejáratot követően elérhetetlenné " +
        "teszi. Ez nem jelenti a Megrendelő tartalmának azonnali törlését: a Megrendelő a " +
        "lejáratot követő 90 napon belül kérheti az általa feltöltött tartalom (szövegek, " +
        "fényképek) kiadását.",
    ],
  },
  {
    heading: "4. Felmondás", // i18n-exempt: legal pack (§H.22)
    body: [
      // 2026-09-16, Barion remark -003/1: the cancellation clause must name the EXACT
      // route (where to click, which address to write to). The button is real
      // (adminViews "Előfizetés lemondása"; help text: Belépés → Modulok fül). The
      // address is {SUPPORT_EMAIL}, substituted from config.supportEmail at render
      // time — never a hardcoded literal (owner decision 2026-09-15,
      // support-email-check ①: one source for the buyer-facing support address).
      "A Megrendelő az előfizetést bármikor felmondhatja: (a) a megrendelői felületen, a " +
        "citoviso.com/login címen belépve, a „Modulok” fülön az „Előfizetés lemondása” " +
        "gombbal, vagy (b) a Szolgáltató ügyfélszolgálati e-mail-címére " +
        "({SUPPORT_EMAIL}) küldött e-maillel, a honlap megnevezésével. A felmondás a már kifizetett időszak végén (a fordulónapon) lép " +
        "hatályba: a Szolgáltató a honlapot a kifizetett időszak végéig változatlanul " +
        "üzemelteti.",
      "A már megfizetett díj a kifizetett időszakra nem jár vissza, tekintettel arra, hogy " +
        "a Szolgáltató a szolgáltatást erre az időszakra folyamatosan nyújtja. Ez a " +
        "rendelkezés nem érinti a fogyasztónak minősülő Megrendelő elállási jogát (5. pont).",
      "A Szolgáltató a szerződést felmondhatja, ha a Megrendelő a díjfizetéssel 30 napot " +
        "meghaladó késedelembe esik, vagy a honlapon jogszabályba ütköző, illetve harmadik " +
        "személy jogát sértő tartalmat helyez el és azt felszólításra sem távolítja el.",
    ],
  },
  {
    heading: "5. Elállási jog (fogyasztóra vonatkozó rendelkezés)", // i18n-exempt: legal pack (§H.22)
    body: [
      "Ha a Megrendelő fogyasztónak minősül (a szakmája, önálló foglalkozása vagy üzleti " +
        "tevékenysége körén kívül jár el), a 45/2014. (II. 26.) Korm. rendelet alapján a " +
        "szerződéskötéstől számított 14 napon belül indokolás nélkül elállhat a szerződéstől. " +
        "Az elállási jog gyakorlásának módjáról és a mintanyilatkozatról az Elállási " +
        "tájékoztató rendelkezik, amely a jelen ÁSZF elválaszthatatlan része.",
      "A Szolgáltató a szolgáltatás teljesítését — a honlap elkészítését és élesítését — a " +
        "fizetést követően azonnal megkezdi. Ehhez a fogyasztó kifejezett, előzetes " +
        "hozzájárulása szükséges, amelyet a megrendelés során ad meg. A fogyasztó tudomásul " +
        "veszi, hogy a szolgáltatás egészének teljesítését követően a 29. § (1) bekezdés a) " +
        "pontja alapján az elállási jogát elveszíti.",
      "Vállalkozásként eljáró Megrendelőt elállási jog nem illeti meg.",
    ],
  },
  {
    heading: "6. A Megrendelő kötelezettségei és a tartalom", // i18n-exempt: legal pack (§H.22)
    body: [
      "A honlapon megjelenő adatok és fényképek valóságtartalmáért, valamint a fényképek " +
        "felhasználási jogáért a Megrendelő felel. A Megrendelő a megrendeléskor " +
        "nyilatkozik arról, hogy a megjelenítendő fényképek tekintetében felhasználási " +
        "joggal rendelkezik, és a Szolgáltatót az ebből eredő igények alól mentesíti.",
      "A Megrendelő köteles a honlapon feltüntetni a saját tevékenységére vonatkozó, " +
        "jogszabály által előírt tájékoztatásokat. A Szolgáltató ehhez felületet biztosít, " +
        "de e tájékoztatások tartalmáért a Megrendelő felel.",
    ],
  },
  {
    heading: "7. Szerzői jogok", // i18n-exempt: legal pack (§H.22)
    body: [
      "A Megrendelő által készített vagy feltöltött tartalom (szövegek, fényképek) a " +
        "Megrendelő tulajdonában marad. A Megrendelő ezek felhasználására a szolgáltatás " +
        "nyújtásához szükséges mértékű, a szerződés időtartamára szóló engedélyt ad a " +
        "Szolgáltatónak.",
      "A honlap sablonja, dizájn-rendszere, forráskódja és az azt előállító rendszer a " +
        "Szolgáltató szellemi tulajdona. A Megrendelő ezekre az előfizetés időtartamára " +
        "szóló, nem kizárólagos, át nem ruházható felhasználási jogot szerez. A sablon és a " +
        "rendszer nem kizárólagos: a Szolgáltató azt más megrendelői számára is felhasználja.",
    ],
  },
  {
    heading: "8. Felelősség", // i18n-exempt: legal pack (§H.22)
    body: [
      "A Szolgáltató a honlap folyamatos elérhetőségére törekszik, de a szolgáltatás " +
        "természetéből adódóan (harmadik felek infrastruktúrája, karbantartás) a " +
        "megszakításmentes üzemet nem szavatolja.",
      "A Szolgáltató nem vállal felelősséget azért, hogy a honlap a keresőmotorokban " +
        "meghatározott helyezést ér el, illetve hogy a Megrendelő üzleti eredményt ér el. A " +
        "Szolgáltató a technikai feltételeket biztosítja, a találati helyezést a " +
        "keresőmotorok üzemeltetői határozzák meg.",
      "A Szolgáltató kártérítési felelőssége — a szándékosan okozott, valamint az emberi " +
        "életet, testi épséget vagy egészséget megkárosító szerződésszegés kivételével — a " +
        "Megrendelő által az igény keletkezését megelőző 12 hónapban ténylegesen megfizetett " +
        "díj összegére korlátozódik.",
    ],
  },
  {
    heading: "9. Egyedi domain", // i18n-exempt: legal pack (§H.22)
    body: [
      "Ha a Megrendelő egyedi domain nevet igényel a Szolgáltatón keresztül, ezzel " +
        "felhatalmazza a Szolgáltatót, hogy az általa kért domain nevet megvásárolja. A " +
        "domain a megvásárlásakor a Szolgáltató tulajdonába kerül, és a Szolgáltató azt a " +
        "Megrendelő honlapjához rendeli.",
      "Az egyedi domain megrendelésekor a Szolgáltató a fizetési szolgáltatón keresztül a " +
        "díj összegét a Megrendelő bankkártyáján csak zárolja; a zárolás nem terhelés. A " +
        "kártya terhelésére kizárólag a domain sikeres regisztrációját követően kerül sor. Ha " +
        "a domain nem regisztrálható, a Szolgáltató a zárolást feloldja, a Megrendelőt díj " +
        "nem terheli, és a feloldott összeg a kártyakibocsátó bank eljárásától függően " +
        "néhány munkanapon belül válik ismét elérhetővé.",
      "Az egyedi domain igénylése a mindenkori árlistában rögzített minimális elköteleződési " +
        "időszak (hűségidő) vállalását feltételezi; a vállalt hűségidőt a megrendelés rögzíti. " +
        "A domain választható végződéseit és havi díját végződésenként a mindenkori árlista " +
        "határozza meg. Ha a Megrendelő előfizetése az árlista szerint a domaint tartalmazó " +
        "csomag tartalmát lefedi, a domain a csomag részét képezi, és külön díj nem terheli; " +
        "ha az előfizetés később e csomagtartalom alá csökken, a következő számlázási " +
        "időszaktól a domain árlista szerinti havi díja fizetendő. Ha az árlista csomagszintet " +
        "(minimális havi díjat) rögzít, a hűségidő alatt a Megrendelő az előfizetését a " +
        "megrendeléskor vállalt csomagszint alá nem csökkentheti.",
      "A domain tulajdonjoga a Megrendelőre az előfizetés lejártát követő 90. napon száll át, " +
        "de kizárólag akkor, ha a Megrendelő a vállalt hűségidő alatt (a) az eredetileg " +
        "választott csomagjánál nem kisebb értékű csomagra fizetett elő, és (b) a díjakat " +
        "késedelem nélkül, maradéktalanul megfizette. E feltételek nemteljesülése esetén a " +
        "domain a Szolgáltató tulajdonában marad.",
      "A hűségidő alatt az előfizetés rendes felmondással nem szüntethető meg. Ha a Megrendelő " +
        "a hűségidő kitöltése előtt szünteti meg az előfizetését, a hűségidőből hátralévő " +
        "hónapokra eső, a vállalt csomagszint szerinti díjat kötbérként köteles megfizetni. " +
        "A domain tulajdonjogát ebben az esetben — választása szerint — a mindenkori árlistában " +
        "rögzített vételár egyidejű megfizetésével szerezheti meg, és a domaint szabadon " +
        "elviheti; e választás hiányában a domain a Szolgáltató tulajdonában marad. A " +
        "tulajdonjog átszállásának minden esetben feltétele a kötbér és valamennyi díj " +
        "maradéktalan megfizetése.",
      "A Szolgáltató a domaint a fenti időszak alatt a Megrendelő honlapján kívül más célra " +
        "nem használja, és harmadik személyre nem ruházza át.",
      "Platform-cím: a Megrendelő honlapja — egyedi domain mellett is — az előfizetés teljes " +
        "időtartama alatt elérhető a Szolgáltató domainjének egy, a Megrendelő által választott " +
        "vagy jóváhagyott aldomainjén (név.citoviso.com). A platform-cím az előfizetés része, " +
        "külön díj nem terheli, és nem mondható le.",
    ],
  },
  {
    heading: "10. Adatvédelem", // i18n-exempt: legal pack (§H.22)
    body: [
      "A Szolgáltató a személyes adatokat az Adatkezelési tájékoztatóban foglaltak szerint " +
        "kezeli.",
      "A Megrendelő honlapján keresztül a Megrendelő látogatóitól (például foglalási vagy " +
        "ajánlatkérési űrlapon) érkező személyes adatok tekintetében a Megrendelő az " +
        "adatkezelő, a Szolgáltató pedig adatfeldolgozó. E viszonyra az Adatfeldolgozási " +
        "feltételek (GDPR 28. cikk) irányadók, amelyek a jelen ÁSZF elválaszthatatlan részét " +
        "képezik.",
    ],
  },
  {
    heading: "11. Az ÁSZF módosítása", // i18n-exempt: legal pack (§H.22)
    body: [
      "A Szolgáltató a jelen ÁSZF-et módosíthatja. A módosításról a Megrendelőt a " +
        "hatálybalépés előtt legalább 15 nappal, e-mailben értesíti. A Megrendelőre az a " +
        "verzió irányadó, amelyet elfogadott, a módosítás hatálybalépéséig.",
      "Ha a Megrendelő a módosítást nem fogadja el, az előfizetést a hatálybalépés napjára " +
        "felmondhatja.",
    ],
  },
  {
    heading: "12. Jogviták", // i18n-exempt: legal pack (§H.22)
    body: [
      "A szerződésre a magyar jog irányadó. A felek a jogvitákat elsősorban egyeztetéssel " +
        "rendezik.",
      "Fogyasztónak minősülő Megrendelő panaszával a lakóhelye szerint illetékes békéltető " +
        "testülethez fordulhat. A Szolgáltató elérhetőségeit az Impresszum tartalmazza.",
    ],
  },
];

/**
 * Withdrawal notice (45/2014. Korm. r. 1-2. melléklet). MANDATORY for consumer
 * ('individual') buyers: `WITHDRAWAL_WAIVER_V1` above is only VALID if the
 * consumer received this information beforehand — the waiver does not stand on
 * its own. Under-calling this was the biggest gap found in the ADR-0056 audit.
 */
export const WITHDRAWAL_NOTICE_V1: readonly LegalSection[] = [
  {
    heading: "Kit illet meg az elállási jog?", // i18n-exempt: legal pack (§H.22)
    body: [
      "Az elállási jog a fogyasztót illeti meg, azaz azt a természetes személyt, aki a " +
        "szakmája, önálló foglalkozása vagy üzleti tevékenysége körén kívül jár el. Ha a " +
        "honlapot vállalkozása számára rendeli meg, Ön nem minősül fogyasztónak, és elállási " +
        "jog nem illeti meg.",
    ],
  },
  {
    heading: "Az elállási jog gyakorlása", // i18n-exempt: legal pack (§H.22)
    body: [
      "Ön a szerződés megkötésének napjától számított 14 napon belül jogosult indokolás " +
        "nélkül elállni a szerződéstől.",
      "Ha elállási jogával élni kíván, elállási szándékát tartalmazó egyértelmű " +
        "nyilatkozatát köteles eljuttatni a Szolgáltatóhoz az Impresszumban megadott postai " +
        "vagy e-mail címre. Ebből a célból felhasználhatja az alábbi mintanyilatkozatot is. " +
        "Ön határidőben gyakorolja elállási jogát, ha a 14 napos határidő lejárta előtt " +
        "elküldi elállási nyilatkozatát.",
    ],
  },
  {
    heading: "Az elállás joghatásai", // i18n-exempt: legal pack (§H.22)
    body: [
      "Ha Ön eláll a szerződéstől, a Szolgáltató haladéktalanul, de legkésőbb az elállásról " +
        "való tudomásszerzéstől számított 14 napon belül visszatéríti az Ön által teljesített " +
        "ellenszolgáltatást. A visszatérítés során a Szolgáltató az eredeti ügylet során " +
        "alkalmazott fizetési móddal egyező fizetési módot alkalmaz; e visszatérítési mód " +
        "alkalmazásából kifolyólag Önt semmilyen többletköltség nem terheli.",
      "Ha Ön kérte, hogy a teljesítés az elállási határidőn belül kezdődjön meg, Ön köteles " +
        "megtéríteni a Szolgáltató ésszerű költségeit, azaz az elállás közléséig arányosan " +
        "teljesített szolgáltatás ellenértékét.",
      "⚠️ Ön az elállási jogát elveszíti, ha a szolgáltatás egészét a Szolgáltató az Ön " +
        "kifejezett, előzetes hozzájárulásával teljesítette, és Ön tudomásul vette, hogy a " +
        "teljesítés megkezdését követően az elállási jogát elveszíti. A honlap élesítése " +
        "ilyen teljes teljesítésnek minősül.",
    ],
  },
  {
    heading: "Elállási mintanyilatkozat", // i18n-exempt: legal pack (§H.22)
    body: [
      "Címzett: a Szolgáltató (az Impresszumban megadott név és cím).",
      "Alulírott kijelentem, hogy gyakorlom elállási jogomat az alábbi szolgáltatás " +
        "nyújtására irányuló szerződés tekintetében: …",
      "Szerződéskötés időpontja: …",
      "A fogyasztó neve: …",
      "A fogyasztó címe: …",
      "A fogyasztó aláírása (kizárólag papíron tett nyilatkozat esetén): …",
      "Kelt: …",
    ],
  },
];

/**
 * VENDÉG-GARANCIA FELTÉTELEI (ADR-0560, tulaj 2026-12-03) — a SEPARATE document, not an ÁSZF chapter: the ÁSZF
 * version is part of LEGAL_PACK_BASE, and bumping it would make every foreign pack stale (the live HR market would
 * shut until Bábel re-translates). This document lives only where the country offers the guarantee
 * (country.guarantee_months > 0); a foreign pack must carry it only there (legalPack.ts legalSources).
 * Parametric: {MONTHS} and {FREE_MONTHS} are the country's numbers (the HU page prints them; a country page keeps
 * them as `{{months}}` / `{{freeMonths}}` translation placeholders). Deterministic, §H.22 — Hungarian only now.
 * The owner's words it encodes: „mi mérjük … ha a rendszer azt mutatja hogy: elküldték az érdeklődést / foglalást” ·
 * „Nem jóváírás kell, hanem x darab hónap ingyen”.
 * ⚠️ NOT LAWYER-REVIEWED (like the ÁSZF).
 */
export const GUARANTEE_TERMS_VERSION = "1.0";
export const GUARANTEE_TERMS_EFFECTIVE_FROM = "2026-12-03";
export const GUARANTEE_TERMS_V1: readonly LegalSection[] = [
  {
    heading: "1. A garancia", // i18n-exempt: legal pack (§H.22)
    body: [
      "Ha a fizetős előfizetés első napjától számított {MONTHS} hónap (garancia-idő) alatt a Megrendelő " +
        "honlapján egyetlen vendég sem küld foglalási kérést vagy érdeklődést, a Szolgáltató a következő " +
        "{FREE_MONTHS} hónapra nem számláz előfizetési díjat.",
    ],
  },
  {
    heading: "2. A mérés", // i18n-exempt: legal pack (§H.22)
    body: [
      "A vendég-megkeresést a Szolgáltató rendszere méri. A garancia teljesül, ha a rendszer szerint a " +
        "garancia-idő alatt legalább egy vendég elküldte a honlapon az érdeklődést vagy a foglalási kérést.",
      "A mérés csak a honlapon elküldött érdeklődést és foglalási kérést számolja; a más úton (telefonon, " +
        "e-mailben, foglalási portálon) érkező megkeresés nem számít bele.",
    ],
  },
  {
    heading: "3. Az ingyen hónapok", // i18n-exempt: legal pack (§H.22)
    body: [
      "Ha a garancia nem teljesül, a garancia-idő vége utáni első megújuláskor az előfizetés {FREE_MONTHS} " +
        "hónappal díj nélkül meghosszabbodik: erre az időszakra a Szolgáltató nem állít ki díjbekérőt és nem " +
        "terheli a bankkártyát. Ez nem jóváírás és nem visszatérítés, hanem díjmentes időszak.",
      "Éves előfizetésnél az ingyen hónapok a már kifizetett év után következnek. Az ingyen időszak után az " +
        "előfizetés a díjszabás szerinti díjjal folytatódik. Az ingyen hónapokról a Szolgáltató e-mailben " +
        "értesíti a Megrendelőt.",
    ],
  },
  {
    heading: "4. Kit illet meg", // i18n-exempt: legal pack (§H.22)
    body: [
      "A garancia azt a Megrendelőt illeti meg, akinek a szállása olyan országban van, ahol a Szolgáltató a " +
        "fizetős előfizetés kezdetekor garanciát vállalt. Az akkor érvényes számok kötnek: a Szolgáltató " +
        "későbbi változtatása a már megkezdett előfizetést nem érinti.",
      "A garancia előfizetőnként egyszer jár. Ha az előfizetés a garancia-idő vége utáni első megújulás előtt " +
        "megszűnik (lemondás vagy díjtartozás miatt), a garancia nem jár.",
    ],
  },
  {
    heading: "5. Viszony az ÁSZF-hez", // i18n-exempt: legal pack (§H.22)
    body: [
      "A jelen feltételek az Általános Szerződési Feltételeket egészítik ki; amit nem szabályoznak, arra az " +
        "ÁSZF az irányadó.",
    ],
  },
];

/**
 * Data-processing terms (GDPR 28. cikk) — annex to the ÁSZF. This is the one the
 * ADR-0056 audit found most often skipped: on the TENANT's site the visitor's
 * data (booking/enquiry forms) is controlled by the tenant, and WE process it.
 * Article 28 (3) requires that relationship to be in a written contract, and
 * names the eight points below as mandatory content.
 */
export const DPA_V1: readonly LegalSection[] = [
  {
    heading: "1. A felek szerepe", // i18n-exempt: legal pack (§H.22)
    body: [
      "A Megrendelő honlapján keresztül a látogatóktól érkező személyes adatok (például " +
        "foglalási vagy ajánlatkérési űrlap adatai, a látogató által beküldött vélemény) " +
        "tekintetében a Megrendelő az ADATKEZELŐ, a Szolgáltató pedig ADATFELDOLGOZÓ.",
      "A Szolgáltató ezeket az adatokat kizárólag a Megrendelő írásbeli utasítása szerint " +
        "kezeli. A jelen feltételek és az ÁSZF a Megrendelő dokumentált utasításának " +
        "minősülnek.",
    ],
  },
  {
    heading: "2. Az adatkezelés tárgya és időtartama", // i18n-exempt: legal pack (§H.22)
    body: [
      "Tárgya: a Megrendelő honlapjának üzemeltetése és a honlapon keresztül beérkező " +
        "megkeresések továbbítása, tárolása. Időtartama: a szerződés hatálya, valamint az " +
        "azt követő, az ÁSZF 3. pontja szerinti megőrzési idő.",
      "Az érintettek köre: a Megrendelő honlapjának látogatói, érdeklődői és vendégei. " +
        "A kezelt adatok típusa: a látogató által az űrlapon megadott név, elérhetőség és " +
        "üzenet, valamint a beküldés technikai adatai.",
    ],
  },
  {
    heading: "3. A Szolgáltató (adatfeldolgozó) kötelezettségei", // i18n-exempt: legal pack (§H.22)
    body: [
      "a) Az adatokat kizárólag a Megrendelő dokumentált utasítása alapján kezeli.",
      "b) Biztosítja, hogy az adatokhoz hozzáférő személyeket titoktartási kötelezettség " +
        "terheli.",
      "c) Megteszi a GDPR 32. cikke szerinti technikai és szervezési intézkedéseket " +
        "(hozzáférés-korlátozás, titkosított átvitel, mentés).",
      "d) További adatfeldolgozót csak a Megrendelő általános felhatalmazása alapján vesz " +
        "igénybe; a Megrendelő a jelen feltételek elfogadásával e felhatalmazást megadja. " +
        "A Szolgáltató a további adatfeldolgozók személyében bekövetkező változásról " +
        "előzetesen tájékoztat, és a Megrendelő ez ellen kifogással élhet.",
      "e) A Megrendelőt — a lehetőségeihez mérten — segíti az érintetti kérelmek " +
        "teljesítésében.",
      "f) Segíti a Megrendelőt az adatvédelmi incidensek kezelésében, és az incidensről a " +
        "tudomásszerzést követően indokolatlan késedelem nélkül tájékoztatja.",
      "g) A szerződés megszűnése után a Megrendelő döntése szerint törli vagy visszaadja az " +
        "adatokat, kivéve ha jogszabály a tárolást előírja.",
      "h) A Megrendelő rendelkezésére bocsátja az e kötelezettségek igazolásához szükséges " +
        "információkat, és lehetővé teszi az ellenőrzést.",
    ],
  },
  {
    heading: "4. Igénybe vett további adatfeldolgozók", // i18n-exempt: legal pack (§H.22)
    body: [
      "A szolgáltatás nyújtásához a Szolgáltató tárhely- és infrastruktúra-szolgáltatót, " +
        "e-mail-továbbító szolgáltatót, valamint fizetési és számlázási szolgáltatót vesz " +
        "igénybe. Ezek aktuális listáját és székhelyét a Szolgáltató kérésre megadja.",
      "Az adatokat a Szolgáltató az Európai Gazdasági Térségen belül tárolja.",
    ],
  },
];

/**
 * Subscriber + billing chapters of the privacy notice (GDPR 13.). These EXTEND
 * the outreach chapters already rendered by `privacyPage` rather than forming a
 * second notice: one controller with several purposes owes ONE notice, and two
 * competing privacy pages is itself a compliance defect.
 *
 * The outreach chapters cover GDPR 14. (data obtained from public sources); the
 * chapters below cover data the customer gives us directly.
 */
export const PRIVACY_CUSTOMER_V1: readonly LegalSection[] = [
  {
    heading: "Ügyfélkapcsolat és szerződés teljesítése", // i18n-exempt: legal pack (§H.22)
    body: [
      "Megrendeléskor a következő adatokat kezeljük: kapcsolattartó neve, e-mail címe és " +
        "telefonszáma, a vállalkozás neve, székhelye és adószáma, valamint a megrendelt " +
        "csomag adatai. Cél: a szerződés megkötése és teljesítése, a honlap elkészítése és " +
        "üzemeltetése, valamint a kapcsolattartás. Jogalap: a szerződés teljesítése " +
        "(GDPR 6. cikk (1) b)).",
      "Megőrzés: a szerződés megszűnését követő 5 évig (a polgári jogi elévülési idő), " +
        "kivéve a számviteli bizonylatokat, amelyekre az alábbi pont irányadó.",
    ],
  },
  {
    heading: "Számlázás és könyvelés", // i18n-exempt: legal pack (§H.22)
    body: [
      "A kiállított számlák adatait (vevő neve, címe, adószáma, a szolgáltatás megnevezése " +
        "és ellenértéke) jogi kötelezettség teljesítése érdekében kezeljük. Jogalap: " +
        "GDPR 6. cikk (1) c), a számvitelről szóló 2000. évi C. törvény 169. § (2) bekezdése " +
        "alapján. Megőrzés: a bizonylat kiállításától számított 8 év. Ezt az adatkezelést " +
        "törlési kérelemmel nem lehet megszüntetni, mert jogszabály írja elő.",
      // A GDPR 13. cikk (1) e) az adatok CÍMZETTJEIT kéri — egy meg nem nevezett
      // „fizetési szolgáltató" ennek nem tesz eleget, és az elfogadóhely-jóváhagyás is
      // megköveteli a megnevezést. Mérve az ÉLES /adatvedelem-en: 0 említés.
      // ⚠️ A Barion a kártyaadatok tekintetében NEM a mi adatfeldolgozónk, hanem SAJÁT
      // JOGÁN eljáró, önálló adatkezelő (pénzforgalmi engedélye és a rá vonatkozó
      // jogszabályok alapján rendelkezik az adatokkal). Adatfeldolgozónak nevezni
      // jogilag hibás volna — az első változatomban pontosan ez a hiba volt benne.
      "A számlázáshoz számlázó szolgáltatót veszünk igénybe. A bankkártyás fizetést a " +
        "Barion Payment Zrt. (1117 Budapest, Irinyi József utca 4–20., B épület 2. emelet; " +
        "Cg. 01-10-048552) bonyolítja. A bankkártya adatait NEM ismerjük meg és nem " +
        "tároljuk: azokat Ön közvetlenül a Barion rendszerében adja meg, mi csak a " +
        "tranzakció végeredményéről kapunk tájékoztatást. A Barion ezeket az adatokat " +
        "saját jogán, önálló adatkezelőként, a saját adatkezelési tájékoztatója szerint " +
        "kezeli — a fizetéskor az ő felületén tájékozódhat róla.",
    ],
  },
  {
    // 2026-09-11: a Barion Pixel az ELSŐ követő szkriptünk. Eddig az oldalunk MÉRTEN
    // 0 sütit tett le, és pont ezért nem volt süti-sávunk (ADR-0110). A Pixel a kártyás
    // elfogadóhely jóváhagyásának feltétele, a jóváhagyási lista pedig kifejezetten
    // megköveteli, hogy erről a tájékoztató szóljon. A hozzájárulás-kötöttség nem
    // marketing-mondat: a Pixel a kódban is CSAK az „Elfogadom" után tölt be.
    heading: "Sütik és a fizetési csalásmegelőzés (Barion Pixel)", // i18n-exempt: legal pack (§H.22)
    body: [
      "A honlapunk alapállapotban NEM helyez el sütit: sem elemzési, sem hirdetési " + // i18n-exempt: legal pack (§H.22)
        "célút. A bankkártyás fizetés biztonságához a fizetési szolgáltatónk " +
        "csalásmegelőző megoldást (Barion Pixel) alkalmaz, amely sütit és hasonló " +
        "azonosítót helyezhet el az Ön eszközén.",
      "Ezt CSAK az Ön kifejezett hozzájárulásával indítjuk el: a honlap alján megjelenő " + // i18n-exempt: legal pack (§H.22)
        "sávon Ön dönt. Amíg nem járul hozzá — vagy ha a „Csak a szükségeseket” " +
        "lehetőséget választja —, a Pixel nem töltődik be, és emiatt süti sem kerül az " +
        "eszközére. A honlap ettől ugyanúgy használható. Jogalap: az Ön hozzájárulása " +
        "(GDPR 6. cikk (1) a)), amelyet bármikor visszavonhat a böngészője tárolt " +
        "adatainak törlésével — ezután újra megkérdezzük.",
      "Az így kezelt adatokat a Barion Payment Zrt. saját jogán, önálló adatkezelőként " + // i18n-exempt: legal pack (§H.22)
        "kezeli, csalásmegelőzési és kockázatelemzési célból; a részleteket az ő " +
        "adatkezelési tájékoztatója tartalmazza. A választását a böngészője helyi " +
        "tárolójában jegyezzük meg, hogy ne kérdezzünk rá minden alkalommal — " +
        "ehhez nem használunk sütit.",
      "A megrendelőink számára készített honlapokra ez NEM kerül ki: ott a vendég nem " + // i18n-exempt: legal pack (§H.22)
        "nálunk fizet, ezért azokat az oldalakat a csalásmegelőző mérés nem érinti.",
    ],
  },
  {
    heading: "Belépés a szerkesztő felületre", // i18n-exempt: legal pack (§H.22)
    body: [
      "A honlap szerkesztéséhez felhasználónevet és jelszót tartunk nyilván. A jelszót nem " +
        "tároljuk olvasható formában. A belépéshez technikailag szükséges sütit használunk, " +
        "amely a bejelentkezett állapot fenntartását szolgálja — ehhez az elektronikus " +
        "hírközlési szabályok szerint nem szükséges hozzájárulás, mert a szolgáltatás " +
        "nyújtásához elengedhetetlen. Elemzési vagy hirdetési célú sütit nem használunk.",
    ],
  },
  {
    heading: "A honlapján keresztül érkező adatok — ki miért felel", // i18n-exempt: legal pack (§H.22)
    body: [
      "Az Ön honlapjának látogatóitól érkező adatok (például foglalási vagy ajánlatkérési " +
        "űrlap) tekintetében ADATKEZELŐ Ön, mi pedig ADATFELDOLGOZÓ vagyunk: ezeket az " +
        "adatokat kizárólag az Ön utasítása szerint, az Ön nevében kezeljük. A részleteket " +
        "az Adatfeldolgozási feltételek (GDPR 28. cikk) tartalmazzák, amelyek az ÁSZF részét " +
        "képezik.",
    ],
  },
  {
    // Owner ruling 2026-09-01: the map renders immediately instead of behind a
    // click-to-load consent facade. That moves the disclosure here, where it belongs —
    // the visitor must be told who receives their data and when, and a grey box on the
    // page was never the right place to say it.
    heading: "Térkép a honlapján (Google Maps beágyazás)", // i18n-exempt: legal pack (§H.22)
    body: [
      "Az Ön honlapjának „Megközelítés” szakasza a szálláshely pontos helyét Google Maps " +
        "beágyazott térképen jeleníti meg, hogy a vendég megtalálja Önt. A térkép a " +
        "látogató böngészőjében az oldal megnyitásakor betöltődik.",
      "Ezzel a látogató IP-címe és böngésző-adatai a Google Ireland Limited (Gordon House, " +
        "Barrow Street, Dublin 4, Írország) felé továbbításra kerülnek, amely ezeket saját " +
        "adatkezelőként kezeli. A Google adatkezeléséről a policies.google.com/privacy " +
        "címen tájékozódhat.",
      "Az adatkezelés jogalapja a szálláshely elérhetőségének bemutatásához fűződő jogos " +
        "érdek (GDPR 6. cikk (1) f)). Ha Ön a saját honlapján nem kívánja a beágyazott " +
        "térképet használni, kérésére eltávolítjuk; a cím és az útvonaltervezési link " +
        "beágyazás nélkül is megmarad.",
    ],
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// ADR-0110 — THE TENANT'S OWN LEGAL PAGES (/adatvedelem, /impresszum)
//
// Everything above this line is OUR legal pack (Citoviso as the seller). What
// follows is the ACCOMMODATION's legal pack, published on the accommodation's
// own host: there the tenant is the controller and we are the processor
// (PRIVACY_CUSTOMER_V1 "A honlapján keresztül érkező adatok" says exactly that).
//
// Same doctrine as above (§H.22): authored, versioned, never AI-translated.
// The difference is that these pages carry the TENANT's registry facts, which
// live in the database and are frequently incomplete — so the structure is data
// aware: a null value renders as a LOUD "— nincs megadva —", never as a guess
// and never as a silently dropped row (ADR-0110 ⑥).
// ─────────────────────────────────────────────────────────────────────────────

/** Version of the tenant-side legal texts, shown on the page. */
export const TENANT_LEGAL_VERSION = "1.0";
/** Effective date of TENANT_LEGAL_VERSION. */
export const TENANT_LEGAL_EFFECTIVE_FROM = "2026-09-08";

/**
 * The accommodation's registry facts, as far as we hold them. `null` means WE DO
 * NOT KNOW — distinct from an empty string, and never to be papered over.
 */
export interface TenantLegalIdentity {
  /** Legal name (business) or the private person's name — Eker.tv. 4. § a). */
  readonly legalName: string | null;
  /** Registered seat / address — Eker.tv. 4. § a). */
  readonly address: string | null;
  /** HU adószám, e.g. '12345678-2-41'. */
  readonly taxNumber: string | null;
  /** Cégjegyzékszám or the sole trader's registry number — Eker.tv. 4. § c). */
  readonly regNumber: string | null;
  /** NTAK accommodation id — sector specific, not required by Eker.tv. */
  readonly ntakId: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  /** ORSZÁG-RÉTEG 3/7: the country's local registry items (`tenant_legal.local_fields`),
   *  keyed by LocalLegalField.id. Absent for a Hungarian tenant. */
  readonly local?: Readonly<Record<string, string | null>>;
}

/** Our own identity as the hosting/website provider, shown on the tenant's imprint. */
export interface HostingProviderIdentity {
  readonly name: string;
  readonly address: string | null;
  readonly email: string;
  readonly site: string;
  /** Shown only where the country pack makes the host's phone statutory (FR LCEN). */
  readonly phone?: string | null;
}

/** A block inside a tenant legal section. The renderer turns these into HTML. */
export type TenantLegalBlock =
  | { readonly kind: "p"; readonly text: string }
  | { readonly kind: "ul"; readonly items: readonly string[] }
  /** Definition rows; a null value renders as the loud missing-data marker. */
  | { readonly kind: "dl"; readonly rows: readonly { readonly term: string; readonly value: string | null }[] }
  | { readonly kind: "table"; readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] };

export interface TenantLegalSection {
  /** Stable anchor id — the table of contents links here. */
  readonly id: string;
  readonly heading: string;
  readonly blocks: readonly TenantLegalBlock[];
}

/**
 * The "Röviden" box (ADR-0110 ②). Plain language, above the legal text.
 *
 * ⚠️ THIS IS A COMMITMENT, NOT A SLOGAN. The first line states that the site sets
 * no cookies. That is true and measured today (0 cookies on a full page load, the
 * embedded map writes neither cookie nor localStorage). The moment any analytics
 * or advertising cookie lands on a generated site, this line becomes a lie AND the
 * consent question reopens — `scripts/legal-check.mts` fails the build if a known
 * tracker shows up in the engine output.
 */
export const TENANT_PRIVACY_TLDR: readonly string[] = [
  "Nem használunk sütit — sem elemzőt, sem hirdetésit.", // i18n-exempt: legal pack (§H.22)
  // Honesty over slogan: we DO count visits (ADR-0108). Saying only "no cookies"
  // would be technically true and practically misleading.
  "A látogatottságot süti nélkül, a saját kiszolgálónkon mérjük — számláló, nem profil.", // i18n-exempt: legal pack (§H.22)
  "Nem adjuk el az adatait, és nem használjuk hirdetésre.", // i18n-exempt: legal pack (§H.22)
  "A foglaláshoz megadott adatokat a kérés megválaszolására használjuk.", // i18n-exempt: legal pack (§H.22)
  "A véleménye csak az Ön külön hozzájárulásával jelenik meg — bármikor visszavonhatja.", // i18n-exempt: legal pack (§H.22)
];

/**
 * Privacy notice for the accommodation's own site (GDPR 13.).
 *
 * The controller is the ACCOMMODATION, not us: the visitor's booking enquiry is
 * the tenant's data, we only carry it. The retention figures follow the tenant's
 * own contract logic (a booking that turns into a stay produces accounting
 * records with a statutory 8 year life).
 */
export function tenantPrivacySections(
  who: TenantLegalIdentity,
  host: HostingProviderIdentity,
): readonly TenantLegalSection[] {
  return [
    {
      id: "adatkezelo",
      heading: "Ki kezeli az adatait?", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "dl",
          rows: [
            { term: "Adatkezelő", value: who.legalName }, // i18n-exempt: legal pack (§H.22)
            { term: "Székhely", value: who.address }, // i18n-exempt: legal pack (§H.22)
            { term: "Adószám", value: who.taxNumber }, // i18n-exempt: legal pack (§H.22)
            { term: "E-mail", value: who.email }, // i18n-exempt: legal pack (§H.22)
            { term: "Telefon", value: who.phone }, // i18n-exempt: legal pack (§H.22)
          ],
        },
      ],
    },
    {
      id: "adatok",
      heading: "Milyen adatot, mire és meddig?", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "table",
          head: ["Mikor", "Milyen adat", "Miért (jogalap)", "Meddig"], // i18n-exempt: legal pack (§H.22)
          rows: [
            [
              "Foglalási kérés", // i18n-exempt: legal pack (§H.22)
              "név, e-mail cím, telefonszám, érkezés–távozás időpontja, üzenet", // i18n-exempt: legal pack (§H.22)
              "a kérés megválaszolása és a szerződés előkészítése — GDPR 6. cikk (1) b)", // i18n-exempt: legal pack (§H.22)
              "12 hónap; ha foglalás lesz belőle, a számviteli bizonylatokat 8 évig " + // i18n-exempt: legal pack (§H.22)
                "(2000. évi C. törvény 169. §)",
            ],
            [
              "Vélemény", // i18n-exempt: legal pack (§H.22)
              "az Ön neve és a vélemény szövege", // i18n-exempt: legal pack (§H.22)
              "az Ön hozzájárulása — GDPR 6. cikk (1) a)", // i18n-exempt: legal pack (§H.22)
              "a hozzájárulás visszavonásáig", // i18n-exempt: legal pack (§H.22)
            ],
          ],
        },
        {
          kind: "p",
          text:
            "Az adatok megadása önkéntes, de a foglalási kérés megválaszolásához a név és " + // i18n-exempt: legal pack (§H.22)
            "legalább egy elérhetőség szükséges. Automatizált döntéshozatalt és profilalkotást " +
            "nem végzünk.",
        },
      ],
    },
    {
      id: "tovabbitas",
      heading: "Kihez kerülhet még?", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "p",
          text:
            `A honlapot a ${host.name} üzemelteti, amely adatfeldolgozóként jár el: ` + // i18n-exempt: legal pack (§H.22)
            "tárhelyet biztosít, és a honlapon keresztül érkező kéréseket továbbítja a " +
            "szálláshely részére. Az adatokat kizárólag a szálláshely utasítása szerint kezeli. " +
            "A közöttünk lévő adatfeldolgozói szerződés a GDPR 28. cikkének felel meg.",
        },
        {
          kind: "p",
          text:
            "Ezen kívül adatait nem adjuk át harmadik félnek, nem adjuk el és nem használjuk " + // i18n-exempt: legal pack (§H.22)
            "hirdetési célra. Hatóság megkeresése esetén a jogszabály által előírt körben " +
            "adunk tájékoztatást.",
        },
      ],
    },
    {
      id: "sutik",
      heading: "Sütik", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "p",
          text:
            "A honlap látogatásához nem használunk sütit: sem elemzési, sem hirdetési célút. " + // i18n-exempt: legal pack (§H.22)
            "A szálláshely szerkesztői belépéséhez tartozik egy technikailag szükséges süti, " +
            "amely a bejelentkezett állapotot tartja fenn — ez a honlap látogatóját nem érinti, " +
            "és az elektronikus hírközlési szabályok szerint nem hozzájárulás-köteles.",
        },
        {
          kind: "p",
          text:
            "Ha ez a jövőben megváltozik, arról előzetesen tájékoztatjuk, és ahol a jogszabály " + // i18n-exempt: legal pack (§H.22)
            "megköveteli, előzetes hozzájárulást kérünk.",
        },
      ],
    },
    {
      // ADR-0108 ② states in so many words: "az adatkezelési tájékoztatóba be kell
      // kerülnie — ezt nem ugorjuk át". This is that section. It is also why the
      // cookie chapter above can stay true: the measurement is server-side, so it
      // needs no cookie and no client script.
      id: "latogatottsag",
      heading: "Látogatottság mérése", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "p",
          text:
            "Azt, hogy hányan nyitják meg a honlapot, a saját kiszolgálónkon mérjük — külső " + // i18n-exempt: legal pack (§H.22)
            "elemző szolgáltatás, süti és a böngészőben futó mérőkód nélkül. A szálláshely " +
            "ebből azt látja, hányan találták meg és milyen eszközről.",
        },
        {
          kind: "ul",
          items: [
            "Amit rögzítünk: az oldalletöltés időpontja, a megnyitott honlap címe, az " + // i18n-exempt: legal pack (§H.22)
              "eszköz típusa (mobil vagy asztali), és annak az oldalnak a NEVE, ahonnan " +
              "érkezett (például „google.com”).",
            "Amit NEM rögzítünk: az IP-címét, a keresőbe beírt kifejezést, a teljes " + // i18n-exempt: legal pack (§H.22)
              "hivatkozó címet, és semmilyen sütit nem helyezünk el.",
            "A látogatók megkülönböztetése egy napon belül forgó, visszafejthetetlen " + // i18n-exempt: legal pack (§H.22)
              "azonosítóval történik: ez a nap végén elveszíti a kapcsolatot Önnel, így a " +
              "korábbi adatok statisztikaként, személyhez nem köthető formában maradnak meg. " +
              "Ez számláló, nem profil — az Ön böngészését napokon át nem követi.",
          ],
        },
        {
          kind: "p",
          text:
            "Az adatkezelés célja a szálláshely érdeklődésének mérése, jogalapja a szolgáltatás " + // i18n-exempt: legal pack (§H.22)
            "működtetéséhez és fejlesztéséhez fűződő jogos érdek (GDPR 6. cikk (1) f)). " +
            "A mérés ellen a fenti elérhetőségeken tiltakozhat.",
        },
      ],
    },
    {
      id: "beagyazott",
      heading: "Beágyazott térkép és betűtípusok", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "p",
          text:
            "A „Megközelítés” szakaszban a Google Maps beágyazott térképe jelenik meg, a " + // i18n-exempt: legal pack (§H.22)
            "honlap betűtípusait pedig a Google Fonts szolgáltatás szolgálja ki. Mindkettőt a " +
            "Google Ireland Limited (Gordon House, Barrow Street, Dublin 4, Írország) " +
            "üzemelteti.",
        },
        {
          kind: "p",
          text:
            "A megjelenítéskor az Ön IP-címe és böngésző-adatai a Google felé továbbításra " + // i18n-exempt: legal pack (§H.22)
            "kerülnek — ez a térkép és a betűtípusok megjelenítéséhez elkerülhetetlen. " +
            "Jogalap: a szálláshely bemutatásához fűződő jogos érdek (GDPR 6. cikk (1) f)). " +
            "A Google adatkezeléséről a policies.google.com/privacy címen tájékozódhat.",
        },
        {
          kind: "p",
          text:
            "Ha nem szeretné, hogy ezek betöltődjenek, a böngészője adatvédelmi " + // i18n-exempt: legal pack (§H.22)
            "beállításaival letilthatja a beágyazott tartalmakat. A szálláshely címe és az " +
            "útvonaltervezési link a térkép nélkül is elérhető marad.",
        },
      ],
    },
    {
      id: "jogai",
      heading: "Az Ön jogai", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "ul",
          items: [
            "tájékoztatás és hozzáférés a kezelt adatokhoz;", // i18n-exempt: legal pack (§H.22)
            "helyesbítés, törlés, az adatkezelés korlátozása;", // i18n-exempt: legal pack (§H.22)
            "adathordozhatóság, valamint tiltakozás a jogos érdeken alapuló adatkezelés ellen;", // i18n-exempt: legal pack (§H.22)
            "hozzájáruláson alapuló adatkezelésnél a hozzájárulás bármikor visszavonható " + // i18n-exempt: legal pack (§H.22)
              "(a visszavonás a korábbi kezelés jogszerűségét nem érinti).",
          ],
        },
        {
          kind: "p",
          text:
            "Kérését a fenti elérhetőségeken jelezheti; legkésőbb 30 napon belül válaszolunk. " + // i18n-exempt: legal pack (§H.22)
            "Panasszal a Nemzeti Adatvédelmi és Információszabadság Hatósághoz (NAIH) fordulhat " +
            "(1055 Budapest, Falk Miksa utca 9-11., ugyfelszolgalat@naih.hu, naih.hu), " +
            "illetve bírósághoz.",
        },
      ],
    },
  ];
}

/**
 * Imprint for the accommodation's own site (Eker.tv. 4. §).
 *
 * The hosting provider block is a legal expectation for a website that is
 * operated by someone other than its owner, and it is also honest: the visitor
 * should know who to reach if the site itself misbehaves.
 */
export function tenantImprintSections(
  who: TenantLegalIdentity,
  host: HostingProviderIdentity,
  /** Decides which rows are STATUTORY here; without it we assume the stricter case. */
  buyerType: "individual" | "business" | null = "business",
  /** ORSZÁG-RÉTEG 3/7: the country's mandatory local imprint items (data, not if-chains). */
  local: CountryLegalLocal = NO_LOCAL_ITEMS,
): readonly TenantLegalSection[] {
  // The loud "— nincs megadva —" marker belongs to STATUTORY rows only.
  //
  // The first version shouted on every empty row, including NTAK and (for a private
  // person) the registry number — neither of which the law requires. That published
  // a "look what is missing" notice on the accommodation's own imprint for data it
  // never owed, which damages the tenant instead of protecting the visitor. An
  // optional row that is empty is simply not shown; a REQUIRED row that is empty is
  // shown loudly, and the admin panel warns about the same set (ADR-0110 ⑥).
  const required = new Set(missingImprintFields({ ...who, legalName: null, address: null,
    taxNumber: null, regNumber: null, email: null, local: {} }, buyerType, local));
  const optionalRow = (term: string, value: string | null) =>
    value ? [{ term, value }] : [];
  const taxLabel = local.taxIdLabel ?? "Adószám"; // i18n-exempt: legal pack (§H.22)
  // ORSZÁG-RÉTEG 3/7: the country's own registry items (IT CIN, PT AL-szám…). A required one
  // that is empty shows the loud marker; an optional empty one is not shown (same rule as above).
  const localRows = local.fields
    .filter((f) => f.where.includes("imprint"))
    .flatMap((f) => {
      const v = localValue(who, f);
      return required.has(f.label) || v ? [{ term: f.label, value: v }] : [];
    });
  return [
    {
      id: "szolgaltato",
      heading: "A szolgáltató", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "dl",
          rows: [
            { term: "Név", value: who.legalName }, // i18n-exempt: legal pack (§H.22)
            { term: "Székhely", value: who.address }, // i18n-exempt: legal pack (§H.22)
            ...(required.has(taxLabel) || who.taxNumber
              ? [{ term: taxLabel, value: who.taxNumber }]
              : []),
            ...(required.has("Nyilvántartási szám") || who.regNumber
              ? [{ term: "Nyilvántartási szám", value: who.regNumber }] // i18n-exempt: legal pack (§H.22)
              : []),
            // NTAK is sector guidance, never statutory → shown only when filled in.
            ...(local.ntak === false ? [] : optionalRow("Szálláshely-azonosító (NTAK)", who.ntakId)), // i18n-exempt: legal pack (§H.22)
            ...localRows,
            { term: "E-mail", value: who.email }, // i18n-exempt: legal pack (§H.22)
            // A phone number is not required by Eker.tv. 4. § either.
            ...optionalRow("Telefon", who.phone), // i18n-exempt: legal pack (§H.22)
          ],
        },
      ],
    },
    {
      id: "tarhely",
      heading: "Tárhely- és honlapszolgáltató", // i18n-exempt: legal pack (§H.22)
      blocks: [
        {
          kind: "dl",
          rows: [
            { term: "Név", value: host.name }, // i18n-exempt: legal pack (§H.22)
            // FR (LCEN 6. cikk III.): the host's address and phone are statutory → a missing
            // one shows the marker there; elsewhere they are shown only when we hold them.
            ...(host.address || local.hostContactRequired ? [{ term: "Székhely", value: host.address }] : []), // i18n-exempt: legal pack (§H.22)
            ...(local.hostContactRequired ? [{ term: "Telefon", value: host.phone ?? null }] : []), // i18n-exempt: legal pack (§H.22)
            { term: "E-mail", value: host.email }, // i18n-exempt: legal pack (§H.22)
            { term: "Honlap", value: host.site }, // i18n-exempt: legal pack (§H.22)
          ],
        },
      ],
    },
  ];
}

/** The loud marker for a registry fact we do not hold (ADR-0110 ⑥). */
export const TENANT_LEGAL_MISSING = "— nincs megadva —"; // i18n-exempt: legal pack (§H.22)

/**
 * Which imprint fields are REQUIRED by Eker.tv. 4. §. A business also owes its
 * registry number; a private person does not have one, so the caller passes the
 * buyer type. NTAK is sector guidance, not a statutory imprint item — it is
 * offered but never blocks.
 */
export function missingImprintFields(
  who: TenantLegalIdentity,
  buyerType: "individual" | "business" | null,
  /** ORSZÁG-RÉTEG 3/7: the country's mandatory local items; none for the Hungarian pack. */
  local: CountryLegalLocal = NO_LOCAL_ITEMS,
): readonly string[] {
  const missing: string[] = [];
  if (!who.legalName) missing.push("Név"); // i18n-exempt: legal pack (§H.22)
  if (!who.address) missing.push("Székhely"); // i18n-exempt: legal pack (§H.22)
  if (!who.email) missing.push("E-mail"); // i18n-exempt: legal pack (§H.22)
  const taxLabel = local.taxIdLabel ?? "Adószám"; // i18n-exempt: legal pack (§H.22)
  if (!who.taxNumber && (local.taxIdRequired === "always" || buyerType === "business")) missing.push(taxLabel);
  if (buyerType === "business") {
    if (!who.regNumber) missing.push("Nyilvántartási szám"); // i18n-exempt: legal pack (§H.22)
  }
  for (const f of local.fields) {
    const owed = f.required === "always" || (f.required === "business" && buyerType === "business");
    if (owed && !localValue(who, f)) missing.push(f.label);
  }
  return missing;
}

// ─────────────────────────────────────────────────────────────────────────────
// ORSZÁG-RÉTEG 3/7 (ADR-0458) — the COUNTRY legal pack's own data.
//
// Lawyer's position (owner, 2026-11-18): today's texts, placed IN THE COUNTRY'S LANGUAGE,
// allow business in that country until the lawyer comments further. So a country's pack is
// THIS Hungarian wording translated by Bábel (src/i18n/babel/legal/<CC>.json, src/legalPack.ts),
// content identical — statute references are NOT "localised" by the translation — plus the
// mandatory LOCAL items below. Those are DATA (one entry per country), never language ifs.
// ─────────────────────────────────────────────────────────────────────────────

/** One mandatory local registry item a country's accommodation must publish. */
export interface LocalLegalField {
  /** Key in `tenant_legal.local_fields` and the admin form field name (`local_<id>`). */
  readonly id: string;
  /** Hungarian SOURCE wording; the country's pack carries the translation. */
  readonly label: string;
  /** When the imprint owes it: always, only for a business buyer, or never (shown if filled). */
  readonly required: "always" | "business" | "no";
  /** Where it is published: the imprint page and/or the standing strip on EVERY page. */
  readonly where: readonly ("imprint" | "strip")[];
  readonly kind: "text" | "url";
  /** A value that is right for every tenant of the country (PT complaints-book address). */
  readonly default?: string;
}

/** A country's mandatory local legal items. */
export interface CountryLegalLocal {
  /** The tax-id row's label (Hungarian source) when it is not the HU „Adószám”. */
  readonly taxIdLabel?: string;
  /** Who owes the tax id on the imprint; the Hungarian rule (business only) when unset. */
  readonly taxIdRequired?: "always" | "business";
  /** 3/10: the offline check digit of the tax id (billing/taxId.ts nationalTaxIdProblem). NEMZETKÖZI C:
   *  a country with a check also lets a BUSINESS buyer order with this id instead of an EU VAT
   *  number (owner 2026-11-22) — billing/buyer.ts reads it from here, the configurator shows the field. */
  readonly taxIdCheck?: "hr_oib" | "it_piva_cf" | "es_nif" | "pt_nif" | "fr_siren" | "bg_eik" | "gr_afm";
  /** false = the HU NTAK row is not offered (it is a Hungarian register). Unset = HU behaviour. */
  readonly ntak?: boolean;
  readonly fields: readonly LocalLegalField[];
  /** FR (LCEN 6. cikk III.): the host's address and phone are statutory on the imprint. */
  readonly hostContactRequired?: boolean;
  /** OUR consumer dispute body (FR médiateur, PT RAL): its value comes from config
   *  (`envKey`); while empty, the country's CONSUMER route is closed, the business one is not. */
  readonly consumerAdr?: { readonly envKey: string; readonly label: string };
}

/** The Hungarian pack: no local items beyond the Eker.tv. rows above. */
export const NO_LOCAL_ITEMS: CountryLegalLocal = { fields: [] };

/** PT: the national online complaints book — the same address for every accommodation. */
export const PT_COMPLAINTS_BOOK_URL = "https://www.livroreclamacoes.pt/Inicio/";

/**
 * The mandatory local items per country (brief 3/7, the six first-round countries). Every
 * label is the Hungarian SOURCE (Bábel translates it with the rest of the pack). A country
 * that is not listed has none — but its pack is not complete either until it is defined:
 * `legalLocalDefined()` is part of the market gate.
 */
export const LEGAL_LOCAL: Readonly<Record<string, CountryLegalLocal>> = {
  HU: NO_LOCAL_ITEMS,
  IT: {
    taxIdLabel: "Olasz adószám (Partita IVA)", // i18n-exempt: legal pack (§H.22)
    taxIdRequired: "business",
    taxIdCheck: "it_piva_cf",
    ntak: false,
    fields: [
      { id: "cin", label: "Nemzeti szálláshely-azonosító (CIN)", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
      { id: "cir", label: "Regionális szálláshely-azonosító (CIR)", required: "no", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
    ],
  },
  ES: {
    taxIdLabel: "Spanyol adóazonosító (NIF)", // i18n-exempt: legal pack (§H.22)
    taxIdRequired: "always",
    taxIdCheck: "es_nif",
    ntak: false,
    fields: [
      { id: "nrua", label: "Országos egységes nyilvántartási szám (NRUA)", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
      { id: "reg_tur", label: "Regionális turisztikai nyilvántartási szám", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
    ],
  },
  PT: {
    taxIdLabel: "Portugál adóazonosító (NIF)", // i18n-exempt: legal pack (§H.22)
    taxIdRequired: "always",
    taxIdCheck: "pt_nif",
    ntak: false,
    fields: [
      { id: "al", label: "Helyi szálláshely nyilvántartási száma (AL)", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
      { id: "complaints_book", label: "Online panaszkönyv (Livro de Reclamações)", required: "always", where: ["imprint", "strip"], kind: "url", default: PT_COMPLAINTS_BOOK_URL }, // i18n-exempt: legal pack (§H.22)
      { id: "adr_entity", label: "Alternatív fogyasztói vitarendező szerv", required: "always", where: ["imprint"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
    ],
    consumerAdr: { envKey: "LEGAL_ADR_PT", label: "Alternatív fogyasztói vitarendezés (RAL)" }, // i18n-exempt: legal pack (§H.22)
  },
  FR: {
    taxIdLabel: "Francia cégazonosító (SIREN)", // i18n-exempt: legal pack (§H.22)
    taxIdRequired: "business",
    taxIdCheck: "fr_siren",
    ntak: false,
    hostContactRequired: true,
    fields: [
      { id: "fr_reg", label: "Szálláshely bejelentési száma (numéro d’enregistrement)", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
    ],
    consumerAdr: { envKey: "LEGAL_ADR_FR", label: "Fogyasztói ombudsman (médiateur de la consommation)" }, // i18n-exempt: legal pack (§H.22)
  },
  BG: {
    taxIdLabel: "Bolgár cégazonosító (ЕИК)", // i18n-exempt: legal pack (§H.22)
    taxIdRequired: "business",
    taxIdCheck: "bg_eik",
    ntak: false,
    fields: [
      { id: "bg_reg", label: "Kategorizálási / nyilvántartási szám (Nemzeti Turisztikai Nyilvántartás)", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
    ],
  },
  HR: {
    taxIdLabel: "Horvát személyi azonosító szám (OIB)", // i18n-exempt: legal pack (§H.22)
    taxIdRequired: "always",
    taxIdCheck: "hr_oib",
    ntak: false,
    fields: [
      { id: "hr_cat", label: "Kategorizálási határozat száma", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
    ],
  },
  // GR (GR alap 2026-12-13): the ΑΦΜ (every host has one — the AADE register of short-term lets and the ΕΟΤ/ΜΗΤΕ
  // hotel register both key on it) and the lodging's own registry number on every listing: ΑΜΑ for a short-term let
  // (ν. 4446/2016 άρθ. 111, the number every platform shows), ΜΗΤΕ for a hotel / rooms-to-let business (ΕΟΤ).
  GR: {
    taxIdLabel: "Görög adóazonosító szám (ΑΦΜ)", // i18n-exempt: legal pack (§H.22)
    taxIdRequired: "always",
    taxIdCheck: "gr_afm",
    ntak: false,
    fields: [
      { id: "gr_ama", label: "Szálláshely nyilvántartási száma (ΑΜΑ / ΜΗΤΕ)", required: "always", where: ["imprint", "strip"], kind: "text" }, // i18n-exempt: legal pack (§H.22)
    ],
  },
};

/** The country's local items; the empty set for an unlisted country (the gate checks definedness). */
export function legalLocalFor(country: string | null | undefined): CountryLegalLocal {
  return LEGAL_LOCAL[(country ?? "").trim().toUpperCase()] ?? NO_LOCAL_ITEMS;
}

/**
 * Is the country's local-item schema defined at all? Part of the pack's completeness.
 * `CIT_LEGAL_LOCAL_FIXTURE` (comma list) is TEST-only: scripts/lib/legal-pack-fixture.mts sets
 * it for the test countries it opens (CZ, RO, XA…) as "defined, no local items" — in its own
 * process. Production never sets it (country-layer-check ⑪ measures .env).
 */
export function legalLocalDefined(country: string | null | undefined): boolean {
  const cc = (country ?? "").trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(LEGAL_LOCAL, cc)) return true;
  const fixture = (process.env.CIT_LEGAL_LOCAL_FIXTURE ?? "").split(",").map((x) => x.trim().toUpperCase());
  return /^[A-Z]{2}$/.test(cc) && fixture.includes(cc);
}

/** A local item's published value: what the tenant entered, else the country-wide default. */
export function localValue(who: TenantLegalIdentity, f: LocalLegalField): string | null {
  const v = (who.local?.[f.id] ?? "").trim();
  return v || f.default || null;
}

// ── The legal sentences of the OUTREACH surfaces, written once (brief 3/7 ④) ──
// They moved here from prospectNotice.ts / draft.ts / the unsubscribe page so the country
// pack can enumerate and translate them; the Hungarian wording is unchanged byte for byte.

/** WHY we were allowed to contact them at all (the tracked page's footer and bar). */
export const OUTREACH_LEGAL_BASIS_V1 =
  "Ezt az előnézetet személyre szabottan Önnek készítettük, " + // i18n-exempt: legal pack (§H.22)
  "mert vállalkozása nyilvánosan elérhető adatai alapján úgy láttuk, a szolgáltatásunk hasznos " +
  "lehet Önnek (jogos érdekű megkeresés — Grt. 6. § / GDPR 6. cikk (1) f)).";

/** WHAT we record while they look. */
export const OUTREACH_TRACKING_NOTICE_V1 =
  "A megtekintés adatai (megnyitás, görgetés, kipróbált elemek) rögzülnek, hogy az ajánlatot " + // i18n-exempt: legal pack (§H.22)
  "az igényeihez igazíthassuk.";

/** The letter's own legal line, followed by the privacy-notice link. */
export const OUTREACH_LETTER_LEGAL_V1 =
  "Ezt a levelet azért kapta, mert vállalkozása nyilvánosan elérhető adatai alapján úgy láttuk, a szolgáltatásunk hasznos lehet Önnek (jogos érdek — Grt. 6. § / GDPR 6. cikk (1) f)). Adatkezelési tájékoztató:"; // i18n-exempt: legal pack (§H.22)

/** The unsubscribe page (confirmation + done), one wording per line. */
export const UNSUBSCRIBE_TEXT_V1 = {
  title: "Leiratkozás", // i18n-exempt: legal pack (§H.22)
  confirm:
    "Ha leiratkozik, ezzel az ajánlattal nem keressük többé, és a megtekintési adatok rögzítését leállítjuk. A honlap-tervet ezután is megnézheti.", // i18n-exempt: legal pack (§H.22)
  button: "Leiratkozom", // i18n-exempt: legal pack (§H.22)
  back: "Mégsem — vissza a tervhez", // i18n-exempt: legal pack (§H.22)
  doneTitle: "Leiratkozva", // i18n-exempt: legal pack (§H.22)
  doneHeading: "Leiratkozott", // i18n-exempt: legal pack (§H.22)
  done:
    "Nem keressük többé ezzel az ajánlattal, és a megtekintési adatok rögzítését " + // i18n-exempt: legal pack (§H.22)
    "leállítottuk. Ha mégis érdekli a saját weboldala, írjon nekünk bátran.",
} as const;

/** The payment-provider cookie bar on our own pages (cit-consent.js), one wording per line. */
export const COOKIE_BAR_TEXT_V1 = {
  text:
    "A biztonságos kártyás fizetéshez a fizetési szolgáltatónk (Barion) csalásmegelőző sütiket használna. Enélkül az oldal ugyanúgy működik.", // i18n-exempt: legal pack (§H.22)
  privacy: "Adatkezelési tájékoztató", // i18n-exempt: legal pack (§H.22)
  no: "Csak a szükségeseket", // i18n-exempt: legal pack (§H.22)
  yes: "Elfogadom", // i18n-exempt: legal pack (§H.22)
  label: "Süti-hozzájárulás", // i18n-exempt: legal pack (§H.22)
} as const;
