// DEAD PHOTOS LEAVE THE PAGE (quality colleague 11-29, Bodzavirág Vendégház, Tiszafüred: 6 empty frames in the gallery —
// hovamenjek.hu took 6 of the 8 photos down, each a real 404; lake-balaton.com the same kind: Happy Boglár, Dorka).
//
// A photo is DEAD when its source says so for certain: 404 / 410, or an HTML page where the picture was
// (console/photoProxy.fetchPhoto's "notfound" / "nonimage"). A timeout, a 5xx, a 403 (hotlink rule — the transport's
// business) is NOT dead: it is tried again on the next look, never dropped on a hiccup.
//
// Where it acts:
//   · at generation and every re-render — photoCurate.curateMockPhotos drops a dead photo before anything is picked;
//   · on the waiting stock — mockRefresh.markDeadPhotoPlans looks at a waiting plan's photos once a day; a plan with a
//     dead photo is no longer current (inputs.deadPhotos, mockPhotoGate.MOCK_CURRENT_GENERATOR_SQL), the refresher
//     re-renders it without them and the slots fill from what is left (own photos, else the MINTA library).
// The render gate fails a frame that does not load (mockRenderGate „nem töltődik be”) — the last word.
import { fetchPhoto } from "../console/photoProxy.js";
import { isPlacesApiMedia } from "./photoTransport.js";

/** Does the source say for certain that this photo is gone? */
export function isDeadPhotoVerdict(v: { readonly ok: boolean; readonly failure?: string | null }): boolean {
  return !v.ok && (v.failure === "notfound" || v.failure === "nonimage");
}

/** How many photos are fetched at once (3 until 11-29 night: the waiting stock's daily look did not keep up). */
const ALIVE_CONCURRENCY = 6;

/** The dead ones of these photo URLs (ALIVE_CONCURRENCY at a time; a keyed Places call or a non-http address is never fetched). */
export async function deadPhotoUrls(urls: readonly string[]): Promise<string[]> {
  const look = [...new Set(urls)].filter((u) => /^https?:\/\//i.test(u) && !isPlacesApiMedia(u));
  const dead: string[] = [];
  for (let i = 0; i < look.length; i += ALIVE_CONCURRENCY) {
    const part = look.slice(i, i + ALIVE_CONCURRENCY);
    const got = await Promise.all(part.map((u) => fetchPhoto(u).catch(() => null)));
    got.forEach((g, k) => {
      if (g && isDeadPhotoVerdict(g)) dead.push(part[k]!);
    });
  }
  return dead;
}
