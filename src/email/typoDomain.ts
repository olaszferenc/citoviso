// KNOWN PROVIDER TYPOS (coordinator 11-30: „gmail.hu → gmail.com … csak az ismert szolgáltató-elírásokra,
// és csak ha a domain nem kézbesít”). A lead's address scraped or typed with a misspelt big-provider
// domain bounces (measured 11-30: four „@gmail.hu” among the cold lane's 37 permanent bounces). The fix
// is applied before the letter goes for the listed typo-squatters / mail-less domains (`beforeSend`), else only
// when the domain does not deliver — no MX (or a null MX), or a permanent bounce of the letter — and ONLY for
// the listed misspellings: freemail.hu, citromail.hu and every other real
// provider are never touched.
//
// Measured 2026-11-30 (dig MX): gmail.hu HAS an MX (its mailboxes do not exist → 5.1.1; caught by the
// bounce), gmial.com / hotmial.com have none, gmai.com and gnail.com are typo-squatters that ACCEPT mail
// (the rule as decided does not rewrite them before a bounce).
import { promises as dns } from "node:dns";

/**
 * THE ONE LIST (coordinator 11-30). `beforeSend`: the misspelling is fixed BEFORE the letter goes — a
 * typo-squatter that accepts mail (gmai.com, gnail.com) or a domain without mail would hand the letter to
 * a stranger or lose it („idegennek levelet küldeni rosszabb, mint az elírt címre”). gmail.hu stays on the
 * bounce branch: it is a real Hungarian Google domain with an MX, its mailboxes simply do not exist.
 */
export const TYPO_DOMAINS: Readonly<Record<string, { readonly to: string; readonly beforeSend: boolean }>> = {
  "gmail.hu": { to: "gmail.com", beforeSend: false },
  "gmial.com": { to: "gmail.com", beforeSend: true },
  "gmai.com": { to: "gmail.com", beforeSend: true },
  "gmal.com": { to: "gmail.com", beforeSend: true },
  "gamil.com": { to: "gmail.com", beforeSend: true },
  "gnail.com": { to: "gmail.com", beforeSend: true },
  "gmail.co": { to: "gmail.com", beforeSend: true },
  "gmail.cm": { to: "gmail.com", beforeSend: true },
  "hotmial.com": { to: "hotmail.com", beforeSend: true },
  "hotmal.com": { to: "hotmail.com", beforeSend: true },
  "hotmail.co": { to: "hotmail.com", beforeSend: true },
};

/** The address with its misspelt provider domain corrected, or null (not a listed typo). */
export function typoFixedAddress(addr: string | null | undefined): string | null {
  const t = (addr ?? "").trim();
  const at = t.lastIndexOf("@");
  if (at <= 0) return null;
  const fixed = TYPO_DOMAINS[t.slice(at + 1).toLowerCase()];
  return fixed ? `${t.slice(0, at)}@${fixed.to}` : null;
}

/**
 * Does the domain accept mail at all? No MX record, a null MX („0 .”, RFC 7505) or a domain that
 * does not exist → false. Any other DNS trouble → true: an unknown answer never rewrites an address.
 */
export async function domainDelivers(domain: string): Promise<boolean> {
  try {
    const mx = await dns.resolveMx(domain);
    return mx.some((r) => r.exchange && r.exchange !== ".");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    return !(code === "ENOTFOUND" || code === "ENODATA" || code === "NXDOMAIN");
  }
}

/**
 * The address to use INSTEAD of `addr` before a letter goes, or null: a listed `beforeSend` typo always,
 * any other listed typo (gmail.hu) only when its domain does not deliver (no MX / null MX).
 */
export async function typoFixIfUndeliverable(addr: string | null | undefined): Promise<string | null> {
  const fixed = typoFixedAddress(addr);
  if (!fixed) return null;
  const domain = (addr ?? "").trim().split("@").pop()!.toLowerCase();
  if (TYPO_DOMAINS[domain]?.beforeSend) return fixed;
  return (await domainDelivers(domain)) ? null : fixed;
}
