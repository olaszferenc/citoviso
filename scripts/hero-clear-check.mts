// A TERV ELSŐ KÉPERNYŐJE: SEMMI NE ÜLJÖN A FŐKÉPEN (retegek-b, tulaj 2026-12-01 „Réteg: B”).
//
//   npx tsx scripts/hero-clear-check.mts             (minden sablon, 390×844 + 1280×800)
//   npx tsx scripts/hero-clear-check.mts --selftest  (+ PIROS önteszt: a régi rétegek visszarontva)
//   npx tsx scripts/hero-clear-check.mts --only=fullbleed,aurora
//
// MIÉRT: a bella-vendeghaz-3 tervén telefonon az első görgetés után a főkép 39 %-át takarta
// a felső visszaszámláló-csík, a „mintaadatokkal” kártya, az alsó rendelősáv és a Barion-sütisáv
// (mérve 2026-12-01, élesen). A tulaj: „90-es évek pop-up őrülete”. A jóváhagyott terv (B,
// assets/design-refs/prospect-page/first-screen-layers/): a sáv csak a főkép után jön, a
// kedvezmény a sáv „Megrendelem” gombjában, a „mintaadatokkal” közlés egy sor a főkép ALATT,
// a sütikérdés a megrendelő panel nyitásakor (a kártyás fizetés lépése).
//
// AZ ÁLTALÁNOS SZABÁLY (teszt-doktrína §2c — nem egy lead, nem egy sablon): MINDEN sablonon,
// telefonon és asztalin, a főkép LÁTHATÓ területének legfeljebb 12 %-át takarhatja a SAJÁT
// rögzített (fixed/sticky) rétegünk — betöltés után (a régi csík 1,4 mp-re jött) ÉS az első
// görgetés után (ott jött a sütisáv és a kártya). A mérés a böngésző saját találat-vizsgálata
// (elementFromPoint rácson): ami a pontot ténylegesen elfedi, az számít. „Saját” = cit-* osztályú
// vagy azonosítójú gyökér (sáv, csík, kártya, sütisáv, a futtatókörnyezet foglalás-sávja); a
// sablon saját ragadós menüje a honlap dizájnja (az élő oldalon is ott van) — kiírjuk, nem ítéljük.
//
// És a B terv három szerkezeti ígérete, mert a 12 % egy vékony sávot még átengedne:
//   · a sütisáv NINCS kint az első görgetés után, és KINT van, amint a megrendelő panel nyílik;
//   · a „mintaadatokkal” sor a lap FOLYAMÁBAN áll (nem fixed), közvetlenül a főkép után;
//   · a −X% ajánlat a sáv „Megrendelem” gombjában ketyeg, felső csík nincs.
//
// A lap úgy készül, ahogy a konzol a követett vevőnek adja (renderSite → runtime → configurator
// a kérdés-blokkal, próbával és −30% döntés-segítő ajánlattal → keretezés → süti-sáv a fizetésig
// halasztva), útvonal-elfogóval kiszolgálva: nincs szerver, nincs hálózat, nincs DB-lead.
//
// PIROS ÖNTESZT (--selftest): a régi rétegek visszarontva a kiszolgált lapon — a sütisáv újra
// betöltéskor („no-defer”), illetve a felső csík + a fix kártya + a főképre jövő sáv („old-stack”)
// — a 12 %-os szabálynak pirosra kell fordulnia; és a csík-visszarontásnál a szerkezeti is bukik.

process.env.CIT_SHOT = "1"; // no boot self-heal, no AI calls
process.env.EMAIL_PROVIDER = "mock";
process.env.PAYMENT_GATEWAY = "mock";

import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";

import { config } from "../src/config.js";
import { pool } from "./lib/gate-pool.mts";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const SELFTEST = args.includes("--selftest");
const ONLY = ((args.find((a) => a.startsWith("--only=")) ?? "").split("=")[1] ?? "").split(",").filter(Boolean);
const LIMIT_PCT = 12;
const ORIGIN = "http://hero-clear.local";
const OUT = path.join(ROOT, "assets", "Temp", `_hero-clear-${path.basename(ROOT)}`);
const PIX =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8" +
  "//8/AzbAhFVkOEgAAP//Awr/A0f8WlgAAAAASUVORK5CYII=";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

interface Vp { id: "390" | "1280"; width: number; height: number; mobile: boolean }
const VPS: Vp[] = [
  { id: "390", width: 390, height: 844, mobile: true },
  { id: "1280", width: 1280, height: 800, mobile: false },
];
type Sabotage = "none" | "no-defer" | "old-stack";

function chromiumExe(): string {
  const c = [process.env.CHROMIUM_PATH, config.chromiumPath, path.join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1228/chrome-linux64/chrome")]
    .filter((p): p is string => !!p);
  for (const p of c) if (existsSync(p)) return p;
  throw new Error("nincs használható Chromium (CHROMIUM_PATH?)");
}

async function fixture(tpl: string, sabotage: Sabotage): Promise<string> {
  const { renderSite } = await import("../src/engine/render.js");
  const { TEMPLATES } = await import("../src/engine/templates.js");
  const { injectRuntime } = await import("../src/generator/runtime.js");
  const { injectConfigurator } = await import("../src/generator/configurator.js");
  const pn = await import("../src/console/prospectNotice.js");
  const { injectConsent, markAudience } = await import("../src/server/consent.js");
  const data = {
    name: "ELEK-PRÓBA Vendégház",
    tagline: "Szigliget, Balaton",
    intro: "Szigligeten, a várdomb és a strand között, tágas kerttel és nyolc fő számára kényelmes házzal.",
    highlights: ["Teraszos kert, grillsarok", "Strand néhány perc sétára", "Saját parkoló"],
    geo: { lat: 46.8, lon: 17.43 },
    photos: [1, 2, 3, 4, 5, 6].map((i) => ({ url: PIX, alt: `kép ${i}`, provenance: "portal" as const })),
    rooms: [
      { name: "Kétágyas szoba", capacity: "2 fő", note: "Kertre néző.", price: "24 000 Ft / éj", photo: { url: PIX, alt: "szoba" } },
      { name: "Családi szoba", capacity: "4 fő", note: "Két helyiség.", price: "36 000 Ft / éj", photo: { url: PIX, alt: "szoba" } },
    ],
    contact: { email: "a@b.hu", phone: "+36 30 111 2222", address: "Kossuth utca 36, Szigliget, 8264" },
  };
  const recipe = { skin: TEMPLATES[tpl]!.skins[0]!, archetype: "stacked", template: tpl, sections: [] };
  const token = "hWAeKUweNOvCiAAMz6hlqUAA";
  let html = await injectRuntime(renderSite(recipe as never, data as never));
  html = pn.lazyLoadBelowFold(html);
  html = await injectConfigurator(html, "00000000-0000-0000-0000-000000000000", data.name, {
    trial: { enabled: true, days: 14, url: `/p/${token}/trial`, privacyUrl: "/privacy" },
    ask: { url: `/p/${token}/ask`, company: null, contact: { name: "", phone: "", email: "" } },
    // the „döntés-segítő” offer the owner photographed: −30 %, ~70 hours left
    offer: { kind: "escalation", percent: 30, expiresAt: new Date(Date.now() + 70 * 3600_000).toISOString() },
  });
  html = pn.containHorizontalOverflow(html);
  html = pn.injectTrackingNotice(pn.injectTrackingBanner(pn.disableIntroAnimation(html), token), token);
  const res = {};
  markAudience(res, "own");
  html = injectConsent(html, res);
  if (sabotage !== "no-defer") html = pn.deferConsentUntilPayment(html);
  if (sabotage === "old-stack") {
    // the three floating layers of the photographed page, back in the served JS
    let cut = html;
    for (const [from, to] of [
      ["if (pbar) return mountBarOffer(dl);", ""],
      ["hero.parentNode.insertBefore(strip, hero.nextSibling);", 'strip.classList.remove("cit-cfg-editstrip--flow"); document.body.appendChild(strip);'],
      ["var want = !endOn && !inEnd && !plapOverlayOpen() && hb < vh * 0.35;", "var want = !endOn && !inEnd && !plapOverlayOpen();"],
    ] as const) {
      if (!cut.includes(from)) throw new Error(`old-stack: a visszarontás nem talált célt (${from}) — az önteszt vak lenne`);
      cut = cut.replace(from, to);
    }
    html = cut;
  }
  return html;
}

interface Probe {
  heroFound: boolean;
  heroVisiblePct: number; // share of the viewport the hero occupies
  coveredPct: number; // share of the visible hero under a fixed/sticky layer
  coverers: string[];
  templateOwnPct: number; // the template's own sticky chrome over the hero — reported, not judged
  consentUp: boolean;
  topStrip: boolean;
  editFlow: boolean | null; // null = no edit line on the page
  editRightAfterHero: boolean | null;
  barOffer: string | null;
}

/** In-page probe: the same hero finder as the runtime (cit-configurator.js findHeroBlock). */
const PROBE = `(() => {
  let h = document.getElementById("top");
  if (h === document.body || h === document.documentElement) {
    h = null;
    for (let c = document.body.firstElementChild; c; c = c.nextElementSibling) {
      if (/^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT)$/.test(c.tagName)) continue;
      const p = getComputedStyle(c).position;
      if (p === "fixed" || p === "sticky" || p === "absolute") continue;
      if (c.getBoundingClientRect().height >= window.innerHeight * 0.25) { h = c; break; }
    }
  }
  while (h && h.parentElement && h.parentElement !== document.body && !/^(MAIN|ARTICLE)$/.test(h.parentElement.tagName)) h = h.parentElement;
  if (!h) h = document.querySelector("main section, section, header");
  const vw = window.innerWidth, vh = window.innerHeight;
  const out = { heroFound: !!h, heroVisiblePct: 0, coveredPct: 0, templateOwnPct: 0, coverers: [], consentUp: false, topStrip: false, editFlow: null, editRightAfterHero: null, barOffer: null };
  const c = document.getElementById("cit-consent");
  out.consentUp = !!c && getComputedStyle(c).display !== "none" && c.getBoundingClientRect().height > 0;
  const esc = document.querySelector(".cit-cfg-esccard.cit-cfg-on");
  out.topStrip = !!esc;
  const ed = document.querySelector(".cit-cfg-editstrip");
  if (ed && !ed.hidden) {
    out.editFlow = getComputedStyle(ed).position !== "fixed" && getComputedStyle(ed).position !== "sticky";
    out.editRightAfterHero = !!h && (h.nextElementSibling === ed);
  }
  const off = document.querySelector(".cit-pbar .cit-pbar__off");
  out.barOffer = off ? off.textContent.replace(/\\s+/g, " ").trim() : null;
  if (!h) return out;
  const r = h.getBoundingClientRect();
  const top = Math.max(0, r.top), bot = Math.min(vh, r.bottom), l = Math.max(0, r.left), rt = Math.min(vw, r.right);
  if (bot <= top || rt <= l) return out;
  out.heroVisiblePct = Math.round(((bot - top) * (rt - l) * 100) / (vw * vh));
  // the hit's chain up to the hero: a fixed/sticky node on it covers the point (a fixed layer
  // INSIDE the hero covers it too); reaching the hero first means the hero itself shows
  const coverOf = (el) => {
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
      if (n === h) return null;
      const p = getComputedStyle(n).position;
      if (p === "fixed" || p === "sticky") return n;
    }
    return null;
  };
  // OURS = what the console/runtime lays over the plan (every such root carries a cit-* class or
  // id: the bar, the strips, the cards, the consent bar, the runtime-driven booking bar); the
  // template's own chrome (its sticky nav, a booking card) is the site's design and is reported,
  // not judged — the tenant's live site carries it too. cit-tpl-* is the template's body class.
  const ours = (n) => (n.id && /^cit-/.test(n.id)) || [...n.classList].some((c) => /^cit-/.test(c) && !/^cit-tpl-/.test(c));
  let tot = 0, cov = 0, own = 0;
  const names = new Map();
  for (let y = top + 3; y < bot; y += 8) for (let x = l + 3; x < rt; x += 8) {
    tot++;
    const el = document.elementFromPoint(x, y);
    if (!el) continue;
    const f = coverOf(el);
    if (f && !ours(f)) own++;
    if (f && ours(f)) {
      cov++;
      const key = (f.id ? "#" + f.id : "") + (typeof f.className === "string" && f.className ? "." + f.className.trim().split(/\\s+/).slice(0, 2).join(".") : f.tagName.toLowerCase());
      names.set(key, (names.get(key) || 0) + 1);
    }
  }
  out.coveredPct = tot ? Math.round((cov * 1000) / tot) / 10 : 0;
  out.templateOwnPct = tot ? Math.round((own * 1000) / tot) / 10 : 0;
  out.coverers = [...names.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => k + " " + Math.round((n * 100) / tot) + "%");
  return out;
})()`;

interface Run { load: Probe; scrolled: Probe; panelConsent: boolean; panelInfo: Record<string, unknown>; jsErrors: string[] }

async function run(browser: Browser, tpl: string, vp: Vp, sab: Sabotage): Promise<Run> {
  const html = await fixture(tpl, sab);
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1, isMobile: vp.mobile, hasTouch: vp.mobile,
    userAgent: vp.mobile ? IPHONE_UA : undefined, locale: "hu-HU",
  });
  const publicDir = path.join(ROOT, "public");
  await ctx.route(`${ORIGIN}/**`, async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === `/${tpl}`) return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html });
    if (u.pathname.startsWith("/assets/")) {
      const f = path.join(publicDir, u.pathname.replace(/^\/+/, ""));
      if (!f.startsWith(publicDir)) return route.fulfill({ status: 403, body: "" });
      try {
        const body = await readFile(f);
        const ct = f.endsWith(".css") ? "text/css" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
        return route.fulfill({ status: 200, contentType: ct, body });
      } catch {
        return route.fulfill({ status: 404, body: "" });
      }
    }
    // beacons and everything else: an empty OK — nothing leaves the machine
    return route.fulfill({ status: 200, contentType: "text/plain", body: "" });
  });
  // the consent bar only renders with a Pixel id — the fixture page carries the live shape
  const page = await ctx.newPage();
  const jsErrors: string[] = [];
  page.on("pageerror", (e) => jsErrors.push(String(e).slice(0, 200)));
  await page.goto(`${ORIGIN}/${tpl}`, { waitUntil: "load" });
  await page.waitForTimeout(2200); // the old strip came at 1.4 s
  const dir = path.join(OUT, `${tpl}-${sab}`);
  await mkdir(dir, { recursive: true });
  const load = (await page.evaluate(PROBE)) as Probe;
  await page.screenshot({ path: path.join(dir, `${vp.id}-1-betoltes.png`) });
  // the first engagement, as the owner did it: a short scroll (and a tap on the page)
  await page.mouse.wheel(0, 60);
  await page.evaluate("window.scrollBy(0, 60)");
  await page.waitForTimeout(1200);
  const scrolled = (await page.evaluate(PROBE)) as Probe;
  await page.screenshot({ path: path.join(dir, `${vp.id}-2-elso-gorgetes.png`) });
  // the step towards payment: scroll just past the hero (the bar's trigger) — not a fixed share
  // of the page: on a short page that lands in the Citoviso end block, where the bar steps aside
  await page.evaluate(`(() => { const t = document.querySelector(".cit-cfg-editstrip") || document.querySelector("main section, section"); const y = t ? t.getBoundingClientRect().top + window.scrollY : window.innerHeight; window.scrollTo(0, Math.max(0, Math.round(y - window.innerHeight * 0.1))); })()`);
  await page.waitForTimeout(900);
  let panelConsent = false;
  const panelInfo: Record<string, unknown> = { entry: "none" };
  // the bar's „Megrendelem”; on a page too short for the bar (it steps aside in the end block,
  // possibly between our look and our click) the price card's „Megrendelem most” — both are
  // card-payment entries. Tried in that order until the order panel is open.
  const isOpen = async (): Promise<boolean> => (await page.evaluate(`!!document.querySelector(".cit-cfg-panel.cit-cfg-open")`)) as boolean;
  const clickErrs: string[] = [];
  for (const [entry, sel] of [["bar", '.cit-pbar:not(.cit-pbar--off) [data-pbar="order"]'], ["card", ".cit-ask [data-order]"]] as const) {
    if (await isOpen()) break;
    const loc = page.locator(sel).first();
    if (!(await loc.count())) continue;
    // centre it and let the bar settle first: a click while the bar slides can land on the bar
    if (entry === "card") {
      await loc.evaluate((b: Element) => b.scrollIntoView({ block: "center" })).catch(() => {});
      await page.waitForTimeout(700);
    }
    // aurora's price card keeps drifting (a decorative motion — "element is not stable", measured
    // 2026-12-01): the card entry is tapped where it is, without waiting for it to stand still
    await loc.click({ timeout: 3000, force: entry === "card" }).catch((e: unknown) => {
      // the call log names what took the tap (e.g. "<div …> intercepts pointer events")
      const log = String(e).replace(/\u001b\[[0-9;]*m/g, "").split("\n").filter((l) => /intercepts|not stable|not visible|outside of the viewport/.test(l));
      clickErrs.push(`${entry}: ${[...new Set(log.map((l) => l.trim()))].slice(0, 2).join(" / ") || "időtúllépés"}`);
    });
    await page.waitForTimeout(900);
    panelInfo.entry = entry;
  }
  panelConsent = (await page.evaluate(`(() => { const c = document.getElementById("cit-consent"); return !!c && c.getBoundingClientRect().height > 0; })()`)) as boolean;
  panelInfo.open = await isOpen();
  if (clickErrs.length) panelInfo.clickErrs = clickErrs;
  await page.screenshot({ path: path.join(dir, `${vp.id}-3-rendelo-panel.png`) });
  await ctx.close();
  return { load, scrolled, panelConsent, panelInfo, jsErrors };
}

async function main(): Promise<void> {
  if (!/^BP-[A-Za-z0-9]{6,20}-[A-Za-z0-9]{1,4}$/.test(config.barionPixelId)) {
    // without a Pixel id there is no bar at all — the consent legs would be green by absence
    (config as { barionPixelId: string }).barionPixelId = "BP-0000000000-00";
  }
  const { TEMPLATES } = await import("../src/engine/templates.js");
  const tpls = Object.keys(TEMPLATES).filter((t) => !ONLY.length || ONLY.includes(t));
  const browser = await chromium.launch({ executablePath: chromiumExe() });
  let failures = 0;
  const check = (name: string, ok: boolean, detail?: unknown): void => {
    if (ok) console.log(`  ✓ ${name}`);
    else {
      failures++;
      console.error(`  ✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 400)}`}`);
    }
  };
  type Job = { tpl: string; vp: Vp; sab: Sabotage };
  const jobs: Job[] = [];
  for (const tpl of tpls) for (const vp of VPS) jobs.push({ tpl, vp, sab: "none" });
  if (SELFTEST) for (const vp of VPS) for (const sab of ["no-defer", "old-stack"] as const) jobs.push({ tpl: "fullbleed", vp, sab });
  try {
    const settled = await pool(jobs, (j) => run(browser, j.tpl, j.vp, j.sab));
    console.log(`\nŐR — a terv első képernyője: a főkép takarása ≤ ${LIMIT_PCT}% (${tpls.length} sablon × 390/1280)`);
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i]!;
      const s = settled[i]!;
      const label = `${j.tpl} @ ${j.vp.id}`;
      if (j.sab === "none") console.log(`\n${label}`);
      else if (i === jobs.findIndex((x) => x.sab !== "none")) console.log(`\nPIROS ÖNTESZT — a régi rétegek visszarontva (fullbleed)`);
      if (!s.ok) {
        check(`${label} „${j.sab}" — a mérés lefutott`, false, String((s.error as Error)?.stack ?? s.error).slice(0, 300));
        continue;
      }
      const { load, scrolled, panelConsent, panelInfo, jsErrors } = s.value;
      const worst = Math.max(load.coveredPct, scrolled.coveredPct);
      const rule = load.heroFound && worst <= LIMIT_PCT;
      if (j.sab === "none") {
        check(`a rétegeink a főképen: betöltéskor ${load.coveredPct}%, első görgetés után ${scrolled.coveredPct}% (≤ ${LIMIT_PCT}%; a sablon saját sávja ${Math.max(load.templateOwnPct, scrolled.templateOwnPct)}%, nem ítélt)`, rule, { load: load.coverers, scrolled: scrolled.coverers, heroFound: load.heroFound });
        check("sütisáv: az első görgetés után nincs kint, a megrendelő panellel kint van", !load.consentUp && !scrolled.consentUp && panelConsent, { load: load.consentUp, scrolled: scrolled.consentUp, panel: panelConsent, ...panelInfo });
        check("nincs felső ajánlat-csík; a −30% a sáv „Megrendelem” gombjában ketyeg", !load.topStrip && !scrolled.topStrip && /^−30%.* \d\d:\d\d:\d\d$/.test(scrolled.barOffer ?? ""), { strip: scrolled.topStrip, bar: scrolled.barOffer });
        check("„mintaadatokkal” sor a lap folyamában, közvetlenül a főkép után", load.editFlow === true && load.editRightAfterHero === true, { flow: load.editFlow, afterHero: load.editRightAfterHero });
        check("JS-hiba 0", jsErrors.length === 0, jsErrors);
      } else if (j.sab === "no-defer") {
        // the bar back on load: the structural rule goes red on both widths; on the phone (the bar
        // is 13–24 % of the screen there) the 12 % rule too — on 1280 a one-line bar is ~9 %, which
        // is why the structural rule exists at all
        check(`visszarontás „no-defer" @ ${j.vp.id} (sütisáv betöltéskor) → a sütisáv-szabály PIROS`, load.consentUp || scrolled.consentUp);
        if (j.vp.id === "390") check(`visszarontás „no-defer" @ 390 → takarás PIROS (${worst}%)`, !rule, { load: load.coverers });
      } else {
        check(`visszarontás „old-stack" @ ${j.vp.id} (csík + kártya + sáv a főképen) → takarás PIROS (${worst}%)`, !rule, { load: load.coverers, scrolled: scrolled.coverers });
        check(`visszarontás „old-stack" @ ${j.vp.id} → a felső csík szerkezeti szabálya is PIROS`, load.topStrip || scrolled.topStrip);
      }
    }
  } finally {
    await browser.close();
  }
  console.log(failures ? `\n✗ hero-clear-check: ${failures} bukás (képek: ${path.relative(ROOT, OUT)})` : "\n✓ hero-clear-check: a főkép minden sablonon szabad");
  process.exit(failures ? 1 : 0);
}

await main();
