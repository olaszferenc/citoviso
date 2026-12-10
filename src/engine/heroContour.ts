// THE TITLE CONTOUR (owner 2026-12-10: „NE LEGYEN SÖTÉTÍTÉS… ha nem olvasható a betű, kontúr legyen sötét”).
// When the render gate measures a hero title line faint on its photo (siteData.heroVeil — the flag keeps its old name), the
// letters get a dark contour instead of a darkening veil over the whole photo: the picture stays as bright as it is. The
// hero element carries data-cit-contour; the render gate (heroLinesContrast) counts a contoured title as legible.

/** The contour colour for light (white) letters on a photo. */
const DARK = "rgba(8,10,12,.92)";

/** A crisp 1.5 px ring plus a soft halo, as text-shadow (paints under the letter, never over it). */
export function contourShadow(c: string = DARK): string {
  const r = "1.5px";
  return [
    `-${r} -${r} 0 ${c}`, `${r} -${r} 0 ${c}`, `-${r} ${r} 0 ${c}`, `${r} ${r} 0 ${c}`,
    `0 -${r} 0 ${c}`, `0 ${r} 0 ${c}`, `-${r} 0 0 ${c}`, `${r} 0 0 ${c}`,
    `0 0 4px ${c}`, `0 2px 16px rgba(0,0,0,.45)`,
  ].join(",");
}

/** CSS for one template: `hero` is the hero element's selector; `colour` the contour (dark for light letters). */
export function heroContourCss(hero: string, colour: string = DARK): string {
  const sh = contourShadow(colour);
  // the title, its lead line and the hero's plain text lines (the sub line under the title)
  const parts = [`h1`, `h1 *`, `[data-cit-copy="hero.lead"]`, `[data-cit-copy="hero.lead"] *`, `p:not(:has(a))`];
  // links over the photo (menu, the outlined button): a softer ring, the same reason
  const soft = contourShadow("rgba(8,10,12,.7)");
  return `${parts.map((x) => `${hero}[data-cit-contour] ${x}`).join(",")}{text-shadow:${sh} !important}` +
    `${hero}[data-cit-contour] a{text-shadow:${soft}}`;
}

/** The hero element's attribute when the contour is on. */
export const contourAttr = (on: boolean | undefined): string => (on ? " data-cit-contour" : "");
