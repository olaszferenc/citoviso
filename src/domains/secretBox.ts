// Sealing a short secret at rest (ADR-0608: the buyer's DNS-provider login for connecting an
// existing domain). AES-256-GCM with a random 12-byte nonce; the output is one printable string
// `v1.<nonce>.<tag>.<ciphertext>` (base64url). The key comes from config (DOMAIN_CRED_KEY) and
// is never derived from anything stored next to the data.
//
// Fail-closed: without a usable key `sealSecret` THROWS — a caller must not fall back to storing
// the secret in clear. `openSecret` throws on a wrong key or tampered text (the GCM tag).

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export class SecretKeyMissingError extends Error {
  constructor() {
    super("secret key missing or malformed (need 32 bytes, base64 or hex)");
  }
}

/** Parse a 32-byte key given as hex (64 chars) or base64/base64url. Null when unusable. */
export function parseSecretKey(raw: string | null | undefined): Buffer | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (/^[0-9a-fA-F]{64}$/.test(s)) return Buffer.from(s, "hex");
  try {
    const b = Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
    return b.length === 32 ? b : null;
  } catch {
    return null;
  }
}

const b64u = (b: Buffer): string => b.toString("base64url");

export function sealSecret(plain: string, keyRaw: string | null | undefined): string {
  const key = parseSecretKey(keyRaw);
  if (!key) throw new SecretKeyMissingError();
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, nonce);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${b64u(nonce)}.${b64u(c.getAuthTag())}.${b64u(ct)}`;
}

export function openSecret(sealed: string, keyRaw: string | null | undefined): string {
  const key = parseSecretKey(keyRaw);
  if (!key) throw new SecretKeyMissingError();
  const parts = String(sealed).split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("not a sealed secret");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1]!, "base64url"));
  d.setAuthTag(Buffer.from(parts[2]!, "base64url"));
  return Buffer.concat([d.update(Buffer.from(parts[3]!, "base64url")), d.final()]).toString("utf8");
}
