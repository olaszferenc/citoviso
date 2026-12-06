// gate-runner: land-blocking — tartalmi kapu: kód nélküli (kitalálható) lead-link nem mehet ki (tulaj 2026-12-06, ADR-0578)
// gate-scope: no-docs — kód-kapu: a kód-zárlata nem olvas MEMORY.md-t és _planning/-t
//
// LEAD-LINK KÓD-ŐR (ADR-0578, az ADR-0330 ① felülírása).
//
// Tulaj, 2026-12-06: „aldomain.citoviso.com, mert mögötte egy kitalálhatatlan egyedi kód. Csak akkor
// működik az aldomain.citoviso.com, hogyha megrendeli az oldalt … Vagy hogyha próbázik." A csupasz
// https://<címke>.citoviso.com link a szállás nevéből kitalálható volt — bárki megnyithatta a tervet,
// miközben a levél azt mondja, senki más nem látja.
//
// MIT MÉR (bukik, ha bármelyik nem teljesül):
//   ① A link-építő (previewLink) a platformon MINDIG `https://<címke>.citoviso.com/<kód>`-ot ad; kód
//      nélkül nem ad címke-hostot (a /p/ tartalékot pedig a kapu elutasítja).
//   ② MINDEN küldési út valódi renderelője — hideg levél, SMS, pár-SMS (MMS mellé), messenger-felirat,
//      nem-nyitó levél, próbaidős kampány-levél, viselkedés-levél horgonyai — éles alap-URL-lel és
//      címkével kódos linket ad, és a szövegben/HTML-ben nincs csupasz címke-host.
//   ③ A §C-kapu (checkOutreachDraft / checkOutreachSms) a kód nélküli linket elutasítja.
//   ④ Statikus: az src/-ben senki nem rak össze `https://${…}.citoviso.com` alakú csupasz hostot a
//      kijelölt (élő tenant-site) helyeken kívül — a lead-link csak a previewLink-ből jöhet.
//
// --self-test: a detektor pirosra megy-e (a régi, kód nélküli alakot elkapja).
//
// Usage: npx tsx scripts/lead-link-code-check.mts [--self-test]

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// Production link shape, set BEFORE config is imported.
process.env.PUBLIC_BASE_URL = "https://citoviso.com";
process.env.EMAIL_PROVIDER = process.env.EMAIL_PROVIDER || "mock";
process.env.SMS_PROVIDER = process.env.SMS_PROVIDER || "mock";

const selfTest = process.argv.includes("--self-test");

const { loadPricing } = await import("../src/pricing.js");
const { previewLink } = await import("../src/outreach/previewLabel.js");
const { leadLinkHasCode } = await import("../src/console/prospectPath.js");
const { renderDraft, renderSmsDraft, renderPairSmsDraft } = await import("../src/outreach/draft.js");
const { renderMessengerCaption } = await import("../src/outreach/messengerCaption.js");
const { renderNonOpenerLetter } = await import("../src/email/nonOpenerEmail.js");
const { renderTrialCampaignLetter } = await import("../src/email/trialCampaignEmail.js");
const { anchoredLink, BEHAVIOR_ANCHOR } = await import("../src/outreach/behaviorMessageCopy.js");
const { senderParts } = await import("../src/outreach/draft.js");

let failed = 0;
const say = (ok: boolean, what: string, detail?: unknown): void => {
  if (ok) console.log(`  ✓ ${what}`);
  else {
    failed++;
    console.error(`  ✗ ${what}${detail === undefined ? "" : `\n      ${String(detail).slice(0, 400)}`}`);
  }
};

const LABEL = "orteszt-apartman";
const TOKEN = "abcdefghijklmnopqrstuvwx";
/** A bare preview host in a text: `https://<label>.citoviso.com` NOT followed by `/<code>`. */
const BARE_HOST = /https?:\/\/(?!www\.|admin\.)[a-z0-9][a-z0-9-]*\.citoviso\.com(?![a-z0-9.-]|\/[A-Za-z0-9_-]{16,})/g;

function bareHostsIn(text: string): string[] {
  return [...text.matchAll(BARE_HOST)].map((m) => m[0]);
}

await loadPricing();

// ── ① the builder ─────────────────────────────────────────────────────────────
console.log("① link-építő");
const built = previewLink(LABEL, TOKEN, "https://citoviso.com");
say(built === `https://${LABEL}.citoviso.com/${TOKEN}`, "a platformon <címke>.citoviso.com/<kód>", built);
say(previewLink(LABEL, "", "https://citoviso.com") === null, "kód nélkül nincs aldomain-link (soha csupasz host)");
say(previewLink(LABEL, "x", "https://citoviso.com") === null, "hibás kóddal sincs aldomain-link");
{
  // …and the /p/ fallback with a too-short code is refused by the gate predicate.
  const d = renderDraft({ ...({} as object), leadName: "Őrteszt Apartman", region: "", qualification: null, segment: "nincs_honlap", rating: null, token: "x", lang: "hu", planCount: 1, trialDays: 14, country: "HU", previewLabel: LABEL } as Parameters<typeof renderDraft>[0]);
  say(!d.link.includes(`${LABEL}.citoviso.com`) && !leadLinkHasCode(d.link), "hibás kóddal a levél nem kap címke-hostot, és a kapu kód nélkülinek méri", d.link);
}

// ── ② every send path ─────────────────────────────────────────────────────────
console.log("② küldési utak");
const input = {
  leadName: "Őrteszt Apartman", region: "", qualification: null, segment: "nincs_honlap", rating: null,
  token: TOKEN, lang: "hu", planCount: 1, trialDays: 14, country: "HU", previewLabel: LABEL,
} as Parameters<typeof renderDraft>[0];

const cold = renderDraft(input);
const paths: { name: string; link: string; texts: string[] }[] = [];
paths.push({ name: "hideg levél", link: cold.link, texts: [cold.body, cold.html ?? "", cold.subject] });
const sms = renderSmsDraft(input);
paths.push({ name: "SMS", link: sms.link, texts: [sms.text] });
const pair = renderPairSmsDraft(input);
paths.push({ name: "pár-SMS (MMS mellé)", link: pair.link, texts: [pair.text] });
const msgr = renderMessengerCaption(input);
paths.push({ name: "messenger-felirat", link: msgr.link, texts: [msgr.text] });
const links = { cta: cold.link, unsub: cold.unsubscribeLink, privacy: cold.privacyLink };
const non = renderNonOpenerLetter({
  lang: "hu", leadName: input.leadName, planCount: 1, trialDays: 14, senderName: "Őrszem Feladó",
  cold: {
    priceList: cold.parts.priceList, priceOffer: cold.parts.priceOffer, percent: cold.parts.percent, sigCo: cold.parts.sigCo,
    sigMail: cold.parts.sigMail, fine: cold.parts.fine, unsubTxt: cold.parts.unsubTxt, legal: cold.parts.legal, identity: cold.parts.identity,
  },
  links,
});
paths.push({ name: "nem-nyitó levél", link: links.cta, texts: [non.body, non.html ?? ""] });
const trial = renderTrialCampaignLetter({
  lang: "hu", leadName: input.leadName, sentIso: "2026-12-06", days: 14, host: `${LABEL}.citoviso.com`, retentionDays: 30,
  coupon: null, sender: senderParts("HU"), identity: cold.parts.identity, country: "HU", packageTld: null, links,
});
// The trial letter names the lead's LIVE trial site host as text — legitimate (the site is live).
paths.push({ name: "próbaidős kampány-levél", link: links.cta, texts: [trial.body.replaceAll(`${LABEL}.citoviso.com`, "")] });
for (const trigger of Object.keys(BEHAVIOR_ANCHOR) as (keyof typeof BEHAVIOR_ANCHOR)[]) {
  const l = anchoredLink(cold.link, trigger);
  paths.push({ name: `viselkedés-levél (${trigger})`, link: l, texts: [l] });
}

for (const p of paths) {
  say(leadLinkHasCode(p.link), `${p.name}: a link kódos`, p.link);
  const bare = p.texts.flatMap(bareHostsIn);
  say(bare.length === 0, `${p.name}: a szövegben nincs csupasz címke-host`, bare.join(" "));
}

// ── ③ the §C gate refuses a code-less link ────────────────────────────────────
console.log("③ §C-kapu");
const gateSrc = readFileSync(path.resolve("src/outreach/outreachCheck.ts"), "utf8");
say(/leadLinkHasCode\(draft\.link\)/.test(gateSrc), "a levél-kapu méri a kódot (checkOutreachDraft)");
say(/leadLinkHasCode\(sms\.link\)/.test(gateSrc), "az SMS-kapu méri a kódot (checkOutreachSms)");
say(!leadLinkHasCode(`https://${LABEL}.citoviso.com`), "a csupasz címke-host kód nélkülinek számít");
say(!leadLinkHasCode(`https://${LABEL}.citoviso.com/`), "…perjellel is");

// ── ④ static: no hand-built bare platform host outside the live-site places ──
console.log("④ statikus");
/** Places that build a LIVE TENANT SITE's host (never a lead link) — each with its reason. */
const ALLOW: Record<string, string> = {
  "src/domains.ts": "siteUrl: élő tenant-site címe",
  "src/tenant/editor.ts": "a tenant SAJÁT élő oldalának címe az admin-szerkesztőben",
  "src/console/domainRegistryViews.ts": "domain-nyilvántartás: élő site slug-hostja",
  "src/outreach/previewLabel.ts": "previewLink — AZ egyetlen lead-link-építő (kóddal)",
};
const HAND_BUILT = /`https?:\/\/\$\{[^}`]+\}\.(?:\$\{PLATFORM_DOMAIN\}|citoviso\.com)(?:`|\/?\$\{|\/`)/g;
function walk(dir: string, out: string[]): string[] {
  for (const e of readdirSync(dir)) {
    const f = path.join(dir, e);
    if (statSync(f).isDirectory()) walk(f, out);
    else if (f.endsWith(".ts")) out.push(f);
  }
  return out;
}
const offenders: string[] = [];
for (const f of walk("src", [])) {
  const rel = f.split(path.sep).join("/");
  if (ALLOW[rel]) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    if (HAND_BUILT.test(l)) offenders.push(`${rel}:${i + 1}: ${l.trim()}`);
    HAND_BUILT.lastIndex = 0;
  });
}
say(offenders.length === 0, "nincs kézzel összerakott <x>.citoviso.com host a kijelölt helyeken kívül", offenders.join("\n      "));

// ── self-test: the detector must catch the old, code-less shape ──────────────
if (selfTest) {
  console.log("self-test");
  const oldLink = `https://${LABEL}.citoviso.com`;
  const caughtLink = !leadLinkHasCode(oldLink);
  const caughtText = bareHostsIn(`Nézze meg: ${oldLink}?e köszönöm`).length === 1;
  const caughtStatic = HAND_BUILT.test("  return `https://${label}.${PLATFORM_DOMAIN}`;");
  HAND_BUILT.lastIndex = 0;
  if (!caughtLink || !caughtText || !caughtStatic) {
    console.error(`⛔ self-test: a detektor NEM ment pirosra (link ${caughtLink}, szöveg ${caughtText}, statikus ${caughtStatic})`);
    process.exit(1);
  }
  console.log("  ✓ a régi, kód nélküli alakot mindhárom detektor elkapja");
}

console.log(failed ? `\n⛔ lead-link-code-check: ${failed} bukás` : "\n✅ lead-link-code-check: minden küldési út kódos linket ad");
process.exit(failed ? 1 : 0);
