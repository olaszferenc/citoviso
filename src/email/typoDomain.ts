// KNOWN PROVIDER TYPOS (coordinator 11-30: „gmail.hu → gmail.com … csak az ismert szolgáltató-elírásokra,
// és csak ha a domain nem kézbesít”). A lead's address scraped or typed with a misspelt big-provider
// domain bounces (measured 11-30: four „@gmail.hu” among the cold lane's 37 permanent bounces). The fix
// is applied ONLY when the domain does not deliver — no MX (or a null MX), or a permanent bounce of the
// letter — and ONLY for the listed misspellings: freemail.hu, citromail.hu and every other real
// provider are never touched.
//
// Measured 2026-11-30 (dig MX): gmail.hu HAS an MX (its mailboxes do not exist → 5.1.1; caught by the
// bounce), gmial.com / hotmial.com have none, gmai.com and gnail.com are typo-squatters that ACCEPT mail
// (the rule as decided does not rewrite them before a bounce).
import { promises as dns } from "node:dns";

export const TYPO_DOMAINS: Readonly<Record<string, string>> = {
  "gmail.hu": "gmail.com",
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmail.co": "hotmail.com",
};

/** The address with its misspelt provider domain corrected, or null (not a listed typo). */
export function typoFixedAddress(addr: string | null | undefined): string | null {
  const t = (addr ?? "").trim();
  const at = t.lastIndexOf("@");
  if (at <= 0) return null;
  const fixed = TYPO_DOMAINS[t.slice(at + 1).toLowerCase()];
  return fixed ? `${t.slice(0, at)}@${fixed}` : null;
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

/** The corrected address when `addr` is a listed typo whose domain does not deliver; else null. */
export async function typoFixIfUndeliverable(addr: string | null | undefined): Promise<string | null> {
  const fixed = typoFixedAddress(addr);
  if (!fixed) return null;
  const domain = (addr ?? "").trim().split("@").pop()!.toLowerCase();
  return (await domainDelivers(domain)) ? null : fixed;
}
