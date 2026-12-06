## ADR-0583 — Másik lead forrásában is szereplő „saját” kép nem hős és nem szakaszkép (2026-12-06)

**Kérés:** minőség-koordinátor (QA-3), 2026-12-06. A bejelentett példa: Panoráma Vendégház és Remetei Vendégház, Mikóháza.

**Döntés**

1. **A szabály.** Előfordul, hogy a lead forrásából jövő, nem tárbeli fotó egy MÁSIK lead forrásában is szerepel.
   - **Egyezésnek számít:** azonos URL (a portál méretszegmense és a Google-kép méretutótagja nélkül), vagy legfeljebb 2 bit dHash-eltérés.
   - **Következmény:** a tulajdonítás kétes, ezért a kép egyik lead tervén sem lehet nyitókép (hős), és nem kerülhet szakasz-helyre (sáv, kapcsolat, jellemző-kártya). A galériában maradhat, a végén.
   - Ha a kétes kép lenne a nyitókép, a meglévő nyitókép-létra lép: településkép, majd alap hős.
2. **Mentesség.**
   - A két lead igazoltan azonos gazdáé:
     - Duplikátumok-döntés (`lead_link` same_owner / duplicate — a meglévő szabály);
     - vagy azonos telefon, e-mail vagy saját honlap. Portál-oldal nem számít saját honlapnak, portál-postafiók nem számít e-mailnek.
   - Vagy egy hely szerepel kétszer: azonos utca és házszám ugyanabban a településben, vagy azonos névmag ugyanabban a településben.
   - A tulaj teszt-leadjei (`[TESZT]`) nem számítanak.
3. **Hol fut ugyanaz a predikátum** (`src/generator/crossLeadPhoto.ts`):
   - **A generátor és a frissítő kurálásában** (`photoCurate.curateMockPhotos`, `leadId`): a kétes kép nem hős-jelölt, nem kap helyjelet (`notCard`). A tulaj jóváhagyott nyitóképe sem marad meg, ha kétes.
   - **A tárolt terveken** (`mockRefresh.markCrossLeadPlans`, a diszpécserben, ~óránként, napló: `sites/_outreach-shots/_crosslead-sweep.jsonl`). Két csoportot néz:
     - minden várakozó tervet (a tulaj lapján állókat is);
     - minden kiküldött linkhez tartozó tervet.

     Ha a nyitó vagy helyjelölt kép kétes: `deadPhotos` + `crossLeadSwap` jelet kap, és a frissítő újrarendereli, a lapon állókat elöl. A kiküldött terv ugyanazon a linken cserélődik, új megkeresés nélkül.
   - **A render-kapuban:** a kész terv saját nyitóképét a tárolt ítélet előtt is nézi (`preCacheFailOf`).
4. **A tulaj Mehet-je marad** (mint a molinónál, ADR-0579): a csere után a terv újra átmegy a gépi kapun, és utána újabb jóváhagyás nélkül a sorba megy. Ha a kapun nem megy át, visszaesik a tulaj lapjára.

**Mérés** (éles, csak olvasva, 2026-12-06)

- **A küszöb** (szemmel nézve): 0–2 bitnél mindig ugyanaz a kép volt. 3 bitnél már két különböző naplemente egyezett, 5–7 bitnél egy mikóházi szauna egy horvát apartmannal. Ezért nem a lead-en belüli `NEAR_DUP_BITS` (12) használható.
- **Előtte, a teljes élő állomány:** 5 857 lead, 145 675 fotó. A szabály 4 lead-párt (8 lead, 16 fotó) talál:
  - balatoni naplemente: Happy Apartman Siófok és Sunset Villa;
  - csopaki szőlő: Csopaki Apartman és Villa Dalilla;
  - bresti légifotó és öböl: AnRi és Villa Nadalina;
  - a „Hotel Platán Zamárdi” reklámképe: Nóra nyaraló (Ábrahámhegy) és Bella Villa (Balatonberény).
- **Érintett tervek:** 18 211 várakozó vagy kiküldött tervből 7, mind nyitóképpel:
  - a lapon 0, tulaj-jóváhagyással 2, várakozó 2, kiküldött 5.
  - A Hotel Platán-kép két kiküldött terv nyitóképe.
- **A mentesség nélkül** (csak 2 bit) 188 pár lenne. A cím- és névmentesség 9 párt ment meg, mind ugyanaz a ház két sorban, például „Anna Üdülőház” kétszer Balatonberényben, vagy „Erdőfi Major” és „Erdőfi Major vendégház”.
- **Vak minta, 25 pár, szemmel:**

  | Csoport | Pár | Helyes |
  |---|---|---|
  | tiltott | 4 (a teljes sokaság) | 4 |
  | cím- vagy névmentes | 9 (a teljes sokaság) | 9 |
  | elérhetőség-mentes | 12 (véletlen minta) | 12 |

  Téves tiltás 0/4, téves mentesség 0/21.
- **A bejelentett mikóházi példa nem ilyen.** A Remetei sávképe (két hálószoba) a Remetei saját honlapjáról jön (remeteielmenybirtok.hu, webnode CDN). A két lead terveiben nincs közös kép: a legkisebb hash-távolság 19, a nyers forrásokban sincs közös URL.
- **Utána:** a deploy után a söprés naplójából (`_crosslead-sweep.jsonl`) olvasható ki. A várt érték 0 jelölt.

**Kapu:** `scripts/cross-lead-check.mts` (land-blocking, pre-commit).

**Korlát:** egy lead, amelynek még nincs terve, nincs benne az indexben. A képei az első tervénél találkoznak a szabállyal.
