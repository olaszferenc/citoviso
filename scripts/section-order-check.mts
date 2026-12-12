// gate-runner: land-blocking — a terv szekció-sorrendje (tulaj 2026-12-11)
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t
// THE PLAN'S SECTION ORDER (owner 2026-12-11): ~78 % of the visitors left at the map, and the booking section sat after
// the map and the contact. Owner's decision: booking right after the rooms (one bookable unit: right after the hero) — since
// 12-12 right after the PRICES when the page has them („a foglalás után sokkal vannak az árak”) —, the
// map and the contact at the end, the menus in page order (src/engine/sectionOrder.ts). Rendered on the 18 real outreach
// fixtures (3 templates) as they are (one unit) and with three bookable rooms, and once in the live phase (no change).
//
//   npx tsx scripts/section-order-check.mts

import { readFile } from "node:fs/promises";
import { renderSite } from "../src/engine/render.js";
import { bookableUnits } from "../src/engine/templateKit.js";
import type { Recipe, SiteData } from "../src/engine/recipe.js";

const fx = JSON.parse(await readFile(new URL("./fixtures/mock-render/outreach-templates.json", import.meta.url), "utf8")) as {
  id: string;
  tpl: string;
  recipe: Recipe;
  siteData: SiteData;
}[];
let failed = 0;
const check = (name: string, ok: boolean, detail = ""): void => {
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"}  ${name}${ok || !detail ? "" : ` — ${detail}`}`);
};
const at = (html: string, re: RegExp): number => html.search(re);
const BOOKING = /id="cit-booking"/;
const ROOMS = /data-cit-room-name="|data-cit-module="rooms"/;
const PRICES = /data-cit-module="pricing"/;
const MAP = /data-cit-module="map"/;
const CONTACT = /id="(?:t-contact|cit-contact)"/;
const navOrdered = (html: string): boolean =>
  [...html.matchAll(/<nav\b[^>]*>([\s\S]*?)<\/nav>/g)].every((m) => {
    const inner = m[1]!;
    if (/<(?:div|span)\b/.test(inner)) return true; // a menu with its own CTA column is not a plain link list
    const pos = [...inner.matchAll(/href="#([^"]+)"/g)].map((x) => html.indexOf(`id="${x[1]}"`)).filter((p) => p >= 0);
    return pos.every((p, i) => i === 0 || p >= pos[i - 1]!);
  });

for (const f of fx) {
  const one = renderSite(f.recipe, f.siteData, { phase: "mock" });
  const single = bookableUnits(f.siteData).length <= 1;
  const b = at(one, BOOKING);
  const p = at(one, PRICES);
  // Owner 12-12: with a price section the booking follows it (after the rooms too); without one the 12-11 rule stands
  check(
    `${f.tpl} ${f.id.slice(0, 8)}: ${p >= 0 ? "a Foglalás az Árak után" : single ? "egy egység — a Foglalás a szobák előtt" : "a Foglalás a szobák után"}`,
    b >= 0 && (p >= 0 ? b > p && b > at(one, ROOMS) : single ? b < at(one, ROOMS) : b > at(one, ROOMS)),
  );
  check(`${f.tpl} ${f.id.slice(0, 8)}: a Térkép a Kapcsolat előtt, a Foglalás után`, at(one, MAP) > b && at(one, MAP) < at(one, CONTACT));
  check(`${f.tpl} ${f.id.slice(0, 8)}: a menük az oldal sorrendjében`, navOrdered(one));
  const rooms = [1, 2, 3].map((n) => ({ name: `${n}. apartman`, description: "Apartman", photos: [] }));
  const multi = renderSite(f.recipe, { ...f.siteData, rooms, wholeBand: undefined } as SiteData, { phase: "mock" });
  check(`${f.tpl} ${f.id.slice(0, 8)}: három egység — a Foglalás a szobák${at(multi, PRICES) >= 0 ? " és az Árak" : ""} után`, at(multi, BOOKING) > at(multi, ROOMS) && at(multi, BOOKING) > at(multi, PRICES) && at(multi, BOOKING) < at(multi, MAP));
}
const live = renderSite(fx[0]!.recipe, fx[0]!.siteData, { phase: "live" });
check("élő oldal: a sorrend nem változik (csak a terv)", at(live, BOOKING) < 0 || at(live, BOOKING) > at(live, MAP));

console.log(failed ? `\n✗ section-order-check: ${failed} hiba` : "\n✓ section-order-check: a terv sorrendje rendben");
process.exit(failed ? 1 : 0);
