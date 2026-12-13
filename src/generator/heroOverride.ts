// OPERÁTORI NYITÓKÉP-VÁLASZTÁS (jóváhagyott terv: assets/design-refs/console/hero-override/).
//
// A motor választja a nyitóképet (heroPick.ts). A gép ítélete JAVASLAT — a döntés az emberé:
// a kurátor néha többet tud a leadről, mint amennyi a képen látszik.
//
// Két dolgot csinál ez a modul, és mind a kettő KELL:
//  ① Megjegyzi a választást a LEADHEZ kötve (0061), tehát túléli az újragenerálást. Ha az
//    artefaktumon ülne, minden új sablon/újraírt szöveg eldobná, és a kurátor újra meg újra
//    ugyanazt a kattintást csinálná.
//  ② ÚJRARENDERELI a már meglévő mockot. A mentés önmagában NEM publikálás: a mock statikus
//    pillanatkép, a DB-írástól a lead pontosan ugyanazt látná, mint eddig. A felület ezt ki
//    is mondja ("Újrarenderelem a mockot az új nyitóképpel…"), mert a néma írás hazugság.
//
// ⛔ AI-hívás NINCS benne. A szöveg, a paletta, a sablon, a szekció-sorrend érintetlen — csak
// a fotó-sorrend változik, tehát ez ingyen van és nem kockáztat új, nem-verifikált állítást.

import { writeFile } from "node:fs/promises";
import { db } from "../db/client.js";
import type { Recipe, SiteData } from "../engine/recipe.js";
import { renderSite } from "../engine/render.js";
import { getDisabledModules, sampleDenyKeys } from "../moduleSales.js";
import { injectRuntime } from "./runtime.js";
import { checkDesign } from "./designCheck.js";
import {
  dropNeverShown,
  judgeHero,
  orderPhotosForHero,
  photoUrlKey,
  healthAdjustCachedScores,
  readCachedScores,
  scoreHeroCandidates,
} from "./heroPick.js";
import { withDepthArm } from "./depthArm.js";
import { secureMockPhotos } from "./photoTransport.js";
import { loadPack } from "../i18n/packs.js";
import { isAttachedAsAlternative } from "../outreach/planSet.js";

/** A lead operátori nyitókép-választása, ha van. */
export async function getHeroPin(leadId: string): Promise<{ url: string; actor: string } | null> {
  const row = await db
    .selectFrom("lead_hero_override")
    .select(["url", "actor"])
    .where("lead_id", "=", leadId)
    .executeTakeFirst();
  return row ?? null;
}

export async function setHeroPin(leadId: string, url: string, actor: string): Promise<void> {
  await db
    .insertInto("lead_hero_override")
    .values({ lead_id: leadId, url, actor })
    .onConflict((oc) => oc.column("lead_id").doUpdateSet({ url, actor, created_at: new Date() }))
    .execute();
}

export async function clearHeroPin(leadId: string): Promise<void> {
  await db.deleteFrom("lead_hero_override").where("lead_id", "=", leadId).execute();
}

/**
 * A kiválasztott képet előre emeli, a többi sorrendjét változatlanul hagyja.
 *
 * Az egyeztetés query-string NÉLKÜLI kulcson megy: a Places-fotók URL-je aláírt és lejár,
 * tehát a nyers string-egyezés egy újragenerálás után elveszítené a választást — pontosan
 * azt, aminek túl kellene élnie.
 */
export function applyHeroPin<T extends { url: string }>(photos: readonly T[], pinnedUrl: string | null): T[] {
  if (!pinnedUrl) return [...photos];
  const key = photoUrlKey(pinnedUrl);
  const at = photos.findIndex((p) => photoUrlKey(p.url) === key);
  if (at <= 0) return [...photos]; // nincs a készletben, vagy már ő az első
  return [photos[at]!, ...photos.slice(0, at), ...photos.slice(at + 1)];
}

export interface RepointResult {
  readonly ok: boolean;
  readonly message: string;
}

/**
 * Átteszi a mock nyitóképét a megadott fotóra (vagy vissza a gépi választásra), és
 * ÚJRARENDERELI a mock HTML-t. A recept, a szöveg és a paletta érintetlen.
 */
export async function repointHero(
  artifactId: string,
  url: string | null,
  actor: string,
): Promise<RepointResult> {
  const row = await db
    .selectFrom("mock_artifact")
    .select(["id", "lead_id", "path", "inputs", "status"])
    .where("id", "=", artifactId)
    .executeTakeFirst();
  if (!row) return { ok: false, message: "Nincs ilyen mock." };
  if (!row.path) return { ok: false, message: "Ehhez a mockhoz nincs fájl — generálj újat." };

  // §I: amit MEGAJÁNLOTTUNK, azt kapja. Egy élő prospect-link mögötti mock be van fagyasztva
  // — a lap átrendezése a lead alatt pontosan az a csali-csere, amit az invariáns tilt.
  const offered = await db
    .selectFrom("prospect")
    .select("id")
    .where("mock_artifact_id", "=", artifactId)
    .executeTakeFirst();
  // …and the same freeze for a plan 2/3 of a multi-plan link (plan-tabs).
  if (offered || (await isAttachedAsAlternative(artifactId))) {
    return {
      ok: false,
      message:
        "Ez a mock már ki lett ajánlva a leadnek — a nyitóképét nem cseréljük ki alatta. " +
        "A választást elmentettük: a következő generálás már ezzel készül.",
    };
  }
  return rerenderArtifactWithHero(row, url, actor);
}

/**
 * A pillanatkép újrarenderelése az adott (vagy a gépi) nyitóképpel — az `offered`-őr
 * NÉLKÜL. A `repointHero` hívja az őr után; a dev-eszköz (`scripts/rerender-mock.mts
 * --rehero`) közvetlenül, miután maga bizonyította, hogy a mock linkje SOSEM ment ki
 * (egy létrehozott, de el nem küldött követett link nem „megajánlás” — §I a KIKÜLDÖTT
 * lapot fagyasztja). Tenant-oldalon nem fut.
 */
export async function rerenderArtifactWithHero(
  row: { id: string; lead_id: string; path: string | null; inputs: unknown },
  url: string | null,
  actor: string,
): Promise<RepointResult> {
  if (!row.path) return { ok: false, message: "Ehhez a mockhoz nincs fájl — generálj újat." };
  const artifactId = row.id;
  const inputs = (row.inputs ?? {}) as Record<string, unknown>;
  const recipe = inputs.recipe as Recipe | undefined;
  const siteData = inputs.siteData as SiteData | undefined;
  if (!recipe || !siteData) {
    return { ok: false, message: "Ez a mock régi formátumú (nincs eltárolt recept) — generálj újat." };
  }

  // A pillanatkép fotó-listája régebbi lehet a szűrésnél: ami `ad_banner`, az itt is kiesik,
  // különben az operátor egy újrarendezéssel visszaírná a bannert a lapra (0060/§B.17).
  const storedPhotos = siteData.photos ?? [];
  const photos = dropNeverShown(storedPhotos, await readCachedScores(storedPhotos.map((p) => p.url))).kept;
  if (url && !photos.some((p) => photoUrlKey(p.url) === photoUrlKey(url))) {
    return { ok: false, message: "Ez a kép nincs benne ebben a mockban — generálj újat vele." };
  }

  // A cache-elt ítéletek (ingyen) — kellenek az új hero verdiktjéhez, ÉS a visszaálláshoz.
  // Előtte a KÉPMINŐSÉG utólagos levonása a régi sorokon (photoHealth.ts): a fél-fekete
  // fotó 92-je csak így nem ugrik vissza a lap tetejére egy visszaálláskor.
  await healthAdjustCachedScores(photos.map((p) => p.url)).catch(() => undefined);
  const scores = await scoreHeroCandidates(photos, siteData.name ?? "").catch(() => new Map());
  // ⚠️ MÉRT HIBA (2026-09-09, az őr fogta meg): a visszavonás nem elég a jelölés törléséhez.
  // Az előző választás a MENTETT fotó-sorrendet is átrendezte (a mock pillanatkép, a
  // sorrend maga az adat), így a `null` "hagyd, ahogy van" lett volna — és a kézzel
  // felhozott kép ott maradt a lap tetején, miközben a felület azt állította, hogy
  // visszaállt a gépi választás. Visszaálláskor tehát ÚJRA a motor szabálya rendez.
  const nextPhotos = url
    ? applyHeroPin(photos, url)
    : orderPhotosForHero(photos, scores);
  // ADR-0472: a mock that was in the depth-hero experiment keeps its place in it — the new cover
  // gets its own depth map (or a skip reason); a stale map would only sit inert in the data.
  const { heroDepth: _staleDepth, ...withoutDepth } = siteData;
  const inExperiment = typeof inputs.heroDepthArm === "string";
  const depth = inExperiment
    ? await withDepthArm({ ...withoutDepth, photos: nextPhotos }, { leadId: row.lead_id, artifactId, template: recipe.template })
    : null;
  const nextData: SiteData = depth ? depth.siteData : { ...siteData, photos: nextPhotos };
  // GR dev-próba 2026-12-13: renderSite's T() reads the pack CACHE only — a cold process (rerender-mock --rehero, a
  // freshly started console before its first foreign render) rendered a Greek plan's chrome in Hungarian („Foglalás”,
  // „A ház”). The pack is loaded first, as renderMockMeasured does; Hungarian needs none.
  if (nextData.lang && nextData.lang !== "hu") await loadPack(nextData.lang).catch(() => null);
  const html = await injectRuntime(
    renderSite(recipe, nextData, { sampleDeny: sampleDenyKeys(await getDisabledModules()) }),
    nextData.lang,
  );
  // http-s fotó a https-es mockon nem jelenik meg (ADR-0341): https-emelés vagy saját proxy.
  const secured = await secureMockPhotos(html, String(row.id), (nextData.photos ?? []).map((p) => p.url), row.lead_id);
  await writeFile(row.path, secured.html, "utf8");

  // Az ÚJ nyitókép ítélete kerül a panelre. Ha nincs verdikt (mert az operátor olyan
  // képet választott, amit nem néztünk meg), a judgeHero "error"-t ad: a mi hiányunk
  // nem lelet a fotóról.
  const verdict = judgeHero(nextPhotos[0]?.url, scores);
  const design = checkDesign(html);

  await db
    .updateTable("mock_artifact")
    .set({
      inputs: {
        ...inputs,
        siteData: nextData as unknown as Record<string, unknown>,
        designVerdict: design.verdict,
        designReason: design.reason ?? null,
        heroVerdict: verdict.verdict,
        heroReason: verdict.reason,
        heroSubject: verdict.subject,
        heroScore: verdict.score,
        // Audit: a lapon a "miért ez a kép?" kérdésre egy NÉV álljon, ne egy anonim sor.
        heroPinnedBy: url ? actor : null,
        ...(depth?.arm ? { heroDepthArm: depth.arm } : {}),
      } as never,
    })
    .where("id", "=", artifactId)
    .execute();

  return {
    ok: true,
    message: url
      ? "Kész — a mock már az új nyitóképpel van renderelve."
      : "Kész — visszaállt a gépi választás, a mock újrarenderelve.",
  };
}
