/**
 * Mock section order — booking after the prices, map and contact at the end (owner 2026-12-11, 12-12).
 *
 * Measured on the live behaviour report: ~78 % of the visitors left the plan at the map, and the
 * full booking section (calendar, portal sync, no commission) sat AFTER the map and the contact
 * block, so most of them never saw the one thing the plan sells. Owner's decision: the booking
 * section goes right after the rooms (with one bookable unit: right after the hero), the map and
 * the contact close the page, and the top menu follows the page's order.
 *
 * Every template puts the shared booking section in its `closing` slot and writes its own menu,
 * so this runs ONCE on the finished page instead of in 21 templates (template no. 22 gets it too).
 * Pure string surgery on the rendered HTML: a page whose landmarks are missing is left as it is.
 */

/** End index of the element opened at `open` (the matching close tag), -1 if unbalanced. */
function elementEnd(html: string, open: number, tag: string): number {
  const re = new RegExp(`<${tag}\\b|</${tag}\\s*>`, "gi");
  re.lastIndex = open;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return -1;
}

/** The [start, end) span of the first element matched by `re` (its tag is the first capture group). */
function spanOf(html: string, re: RegExp): { start: number; end: number } | null {
  const m = re.exec(html);
  if (!m) return null;
  const end = elementEnd(html, m.index, m[1]!);
  return end < 0 ? null : { start: m.index, end };
}

/** The outermost <section> that contains index `at` (null when it sits in none). */
function outermostSection(html: string, at: number): { start: number; end: number } | null {
  const re = /<section\b/gi;
  for (let m = re.exec(html); m && m.index < at; m = re.exec(html)) {
    const end = elementEnd(html, m.index, "section");
    if (end > at) return { start: m.index, end };
  }
  return null;
}

const BOOKING_RE = /<(section) class="cit-modsec" id="cit-booking"[^>]*>/;
const MAP_RE = /<(section)\b[^>]*data-cit-module="map"[^>]*>/;
const CONTACT_RE = /<(section|footer|div)\b[^>]*\bid="(?:t-contact|cit-contact)"[^>]*>/;
const HERO_TOP_RE = /<(section|header|div)\b[^>]*\bid="top"[^>]*>/;
// Templates without id="top" (wordmark-grow, arch-frames…): the first block whose class names a hero.
const HERO_CLASS_RE = /<(section|header)\b[^>]*\bclass="[^"]*\b[a-z]+-hero\b(?!-)[^"]*"[^>]*>/;
const ENQUIRY_BAR_RE = /<(section) id="cit-enquiry"[^>]*>/;

/** The hero's [start, end) span (id="top", else the first block whose class names a hero); null without one. */
export function heroSpan(html: string): { start: number; end: number } | null {
  return spanOf(html, HERO_TOP_RE) ?? spanOf(html, HERO_CLASS_RE);
}

/**
 * Where the booking section goes. Owner 2026-12-12 („Most nézem, hogy a foglalás után sokkal vannak az árak… Szerintem
 * nem”): the calendar right after the hero came before the guest knew what and at what price — so it follows the PRICES
 * (the seasons table), which follow the rooms and the facilities; a page without a price section keeps the 12-11 rule.
 */
function bookingAnchor(html: string, singleUnit: boolean): number {
  const prices = html.search(/data-cit-module="pricing"/);
  const priceSec = prices >= 0 ? outermostSection(html, prices) : null;
  if (priceSec) return priceSec.end;
  const card = html.search(/data-cit-room-name="|data-cit-module="rooms"/);
  if (!singleUnit) {
    const sec = card >= 0 ? outermostSection(html, card) : null;
    if (sec) return sec.end;
  }
  const hero = heroSpan(html);
  if (!hero) return -1;
  // The slim "free dates" bar between the hero and the rooms stays first: it is the hero's own call to action.
  const bar = spanOf(html, ENQUIRY_BAR_RE);
  if (bar && bar.start >= hero.end && (card < 0 || bar.end <= card)) {
    // A template may hold the bar in a wrapper of its own (parallax: the dark `t-dock`) — the booking section goes
    // after that wrapper, never inside it (measured 12-11: the heading sat dark on dark inside the dock).
    return outermostWrapper(html, bar, hero.end, card < 0 ? html.length : card);
  }
  return hero.end;
}

/** End of the outermost <div>/<section> around `inner` that starts after `from` and ends before `limit` (else inner's end). */
function outermostWrapper(html: string, inner: { start: number; end: number }, from: number, limit: number): number {
  const re = /<(div|section)\b/gi;
  re.lastIndex = from;
  for (let m = re.exec(html); m && m.index <= inner.start; m = re.exec(html)) {
    const end = elementEnd(html, m.index, m[1]!);
    if (end >= inner.end && end <= limit) return end;
  }
  return inner.end;
}

/** Move the [start, end) block to `to` (an index in the same string, outside the block). */
function move(html: string, span: { start: number; end: number }, to: number): string {
  const block = html.slice(span.start, span.end);
  if (to >= span.start && to <= span.end) return html;
  if (to < span.start) return html.slice(0, to) + block + html.slice(to, span.start) + html.slice(span.end);
  return html.slice(0, span.start) + html.slice(span.end, to) + block + html.slice(to);
}

/** Order every <nav>'s in-page links by where their target sits on the page (a nav of plain links only). */
export function navInPageOrder(html: string): string {
  const pos = (id: string): number => html.indexOf(`id="${id}"`);
  return html.replace(/(<nav\b[^>]*>)([\s\S]*?)(<\/nav>)/g, (whole, open: string, inner: string, close: string) => {
    const itemRe = /\s*(?:<li\b[^>]*>\s*)?<a\b[^>]*\bhref="#([^"]+)"[^>]*>[\s\S]*?<\/a>(?:\s*<\/li>)?/y;
    const items: { text: string; at: number; i: number }[] = [];
    let last = 0;
    for (let m = itemRe.exec(inner); m; m = itemRe.exec(inner)) {
      const at = pos(m[1]!);
      if (at < 0) return whole;
      items.push({ text: m[0], at, i: items.length });
      last = itemRe.lastIndex;
    }
    if (items.length < 2 || inner.slice(last).trim() !== "") return whole;
    const sorted = [...items].sort((a, b) => a.at - b.at || a.i - b.i);
    if (sorted.every((s, k) => s === items[k])) return whole;
    return open + sorted.map((s) => s.text).join("") + inner.slice(last) + close;
  });
}

/**
 * The mock's reading order: booking after the prices (no price section: after the rooms, one unit: after the hero), the map right
 * before the contact block, and the menus in page order.
 */
export function bookingFirstOrder(html: string, singleUnit: boolean): string {
  let out = html;
  const booking = spanOf(out, BOOKING_RE);
  if (booking) {
    const to = bookingAnchor(out, singleUnit);
    if (to >= 0 && to < booking.start) out = move(out, booking, to);
  }
  const map = spanOf(out, MAP_RE);
  const contact = spanOf(out, CONTACT_RE);
  if (map && contact && map.end <= contact.start) out = move(out, map, contact.start);
  return navInPageOrder(out);
}
