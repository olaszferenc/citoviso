// THE TITLE CONTOUR (owner 2026-12-10: „NE LEGYEN SÖTÉTÍTÉS… ha nem olvasható a betű, kontúr legyen sötét”).
// When the render gate measures a hero title line faint on its photo (siteData.heroVeil — the flag keeps its old name), the
// letters get a dark contour instead of a darkening veil over the whole photo: the picture stays as bright as it is. The
// hero element carries data-cit-contour; the render gate (heroLinesContrast) counts a contoured title as legible.

/** The contour colour for light (white) letters on a photo. */
const DARK = "rgba(8,10,12,.92)";

/**
 * A soft dark halo under the letters, as text-shadow (owner 2026-12-10, second round: the 1.5 px ring made the letters
 * „gusztustalan”, blackened — no hard ring, no offset copies; only a close shadow and a wide soft glow).
 */
export function contourShadow(c: string = DARK): string {
  if (c === DARK) return "0 1px 2px rgba(0,0,0,.5),0 0 10px rgba(0,0,0,.35),0 2px 24px rgba(0,0,0,.35)";
  // a page-ground halo under ink letters (the Kapunyitás): the same shape in the given colour
  const m = (a: number) => `color-mix(in srgb,${c} ${a}%,transparent)`;
  return `0 1px 2px ${m(60)},0 0 10px ${m(45)},0 2px 24px ${m(45)}`;
}

/** CSS for one template: `hero` is the hero element's selector; `colour` the contour (dark for light letters). */
export function heroContourCss(hero: string, colour: string = DARK): string {
  const sh = contourShadow(colour);
  // the title, its lead line and the hero's plain text lines (the sub line under the title)
  const parts = [`h1`, `h1 *`, `[data-cit-copy="hero.lead"]`, `[data-cit-copy="hero.lead"] *`, `p:not(:has(a))`];
  // the buttons keep their own look (a shadow under a button label smeared it — owner 12-10)
  return `${parts.map((x) => `${hero}[data-cit-contour] ${x}`).join(",")}{text-shadow:${sh} !important}`;
}

/** The hero element's attribute when the contour is on. */
export const contourAttr = (on: boolean | undefined): string => (on ? " data-cit-contour" : "");
