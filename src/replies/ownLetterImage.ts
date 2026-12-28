// OUR OWN LETTER PICTURE NEVER COMES BACK AS THE LEAD'S PHOTO (brief sajat-kep-visszajon, owner 2026-12-28 „wtf”).
//
// A lead answering our cold mail QUOTES it: the mail client re-attaches the letter's picture — the screenshot of the
// plan's opening (sites/_outreach-shots/<artifactId>-<ts>-v<n>.png, CID-inline) or its frozen copy
// (sites/_outreach-shots/mail/<token>.jpg). The collector posted every reply image as „the lead's own photo”, so the
// re-rendered plan opened on a picture OF ITSELF — the title printed twice over the hero (Marianna Apartman 12-28;
// measured on prod 12-28: all 34 lead_owner_photo rows were our pictures, 32 by their file name, one renamed by
// Outlook „image003.png” with the same bytes, one „image002.jpg” re-encoded and up-scaled to 840 px).
//
// POSITIVE EVIDENCE that a picture is OURS — any one is enough:
//   ① its file name is our shot's name (<uuid>-<unix ts>-v<n>[.card|.mms].(png|jpg)) or the lead's letter-picture name
//      (<prospect token>.jpg);
//   ② its bytes are one of the lead's shot / letter-picture files (sha-256);
//   ③ its PIXELS are one of them: the 64-bit dHash within NEAR_DUP_BITS AND the mean absolute grey difference at
//      64×40 at most OWN_LETTER_MAX_MAD. The dHash alone is NOT proof: the plan's raw hero photo is 6–13 bits from the
//      shot of the page it opens (measured 12-28 on 60 sent plans) — the overlay darkens it evenly. The pixel distance
//      separates them: a mail client's copy of the shot 2.9, the raw hero 11.4 at least (median 30).
// Compared against THIS lead's own pictures only (its plans' shots, its prospects' letter pictures) — bounded, local
// files, no network.

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { db } from "../db/client.js";
import { dHashFromBuffer } from "../generator/photoHash.js";
import { isSamePicture } from "../engine/samePicture.js";

/** The outreach shot store (heroShot.ts SHOT_DIR) and its letter-picture folder (emailOpen.ts MAIL_HERO_DIR). */
const SHOT_DIR = path.resolve(process.cwd(), "sites/_outreach-shots");
const MAIL_DIR = path.join(SHOT_DIR, "mail");

/** Mean absolute grey difference (0–255) at 64×40 at or below which a picture IS our letter picture (measured: copy 2.9, raw hero ≥ 11.4). */
export const OWN_LETTER_MAX_MAD = 6;

/** Our shot's file name: <artifact uuid>-<unix ts>-v<n>[.card|.mms].(png|jpg). */
export const OWN_SHOT_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-\d{6,}-v\d+(?:\.(?:card|mms))?\.(?:png|jpe?g)$/i;

/** ① by the name alone (pure). `tokens`: the lead's prospect tokens (the letter picture is <token>.jpg). */
export function ownLetterNameWhy(name: string | null | undefined, tokens: readonly string[] = []): string | null {
  const n = (name ?? "").trim().split(/[\\/]/).pop() ?? "";
  if (!n) return null;
  if (OWN_SHOT_NAME.test(n)) return "saját levélkép (fájlnév)";
  const stem = n.replace(/\.jpe?g$/i, "");
  if (stem !== n && tokens.includes(stem)) return "saját levélkép (a link kódja a fájlnévben)";
  return null;
}

/** The comparable form of a picture: its dHash and its 64×40 grey pixels. */
export interface LetterPrint {
  readonly dhash: string;
  readonly grey: Buffer;
}

export async function letterPrintOf(buf: Buffer): Promise<LetterPrint> {
  const grey = await sharp(buf).rotate().greyscale().resize(64, 40, { fit: "fill" }).raw().toBuffer();
  return { dhash: await dHashFromBuffer(buf), grey };
}

/** Mean absolute difference of two 64×40 grey buffers. */
export function greyDistance(a: Buffer, b: Buffer): number {
  if (a.length !== b.length || !a.length) return Infinity;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i]! - b[i]!);
  return s / a.length;
}

/** ③ the same picture as one of ours (pure on the prints). */
export function samePixels(a: LetterPrint, b: LetterPrint): boolean {
  return isSamePicture(a.dhash, b.dhash) && greyDistance(a.grey, b.grey) <= OWN_LETTER_MAX_MAD;
}

interface OwnFile {
  readonly file: string;
  readonly sha256: string;
  readonly print: LetterPrint | null;
}

// The shot folder holds tens of thousands of files: listed again only when it changed; one file's
// fingerprint kept while its size and mtime stay.
let listing: { at: number; names: string[] } | null = null;
const fileMemo = new Map<string, { key: string; value: OwnFile }>();

async function shotNames(): Promise<string[]> {
  // the folder's mtime moves with every new shot: the listing is read again only then
  const at = (await stat(SHOT_DIR).catch(() => null))?.mtimeMs ?? 0;
  if (listing && listing.at === at) return listing.names;
  const names = await readdir(SHOT_DIR).catch(() => [] as string[]);
  listing = { at, names };
  return names;
}

async function ownFile(file: string): Promise<OwnFile | null> {
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) return null;
  const key = `${st.size}:${st.mtimeMs}`;
  const hit = fileMemo.get(file);
  if (hit?.key === key) return hit.value;
  const buf = await readFile(file).catch(() => null);
  if (!buf) return null;
  const value: OwnFile = { file, sha256: createHash("sha256").update(buf).digest("hex"), print: await letterPrintOf(buf).catch(() => null) };
  fileMemo.set(file, { key, value });
  return value;
}

/** What the lead was sent by us: its prospect tokens and the files of its letter pictures. */
export async function ownLetterFilesOf(leadId: string): Promise<{ tokens: string[]; files: OwnFile[] }> {
  const [arts, pros] = await Promise.all([
    db.selectFrom("mock_artifact").select("id").where("lead_id", "=", leadId).execute(),
    db.selectFrom("prospect").select("token").where("lead_id", "=", leadId).execute(),
  ]);
  const tokens = pros.map((p) => p.token).filter((t): t is string => !!t);
  const prefixes = arts.map((a) => `${a.id}-`);
  const paths: string[] = [];
  if (prefixes.length) for (const n of await shotNames()) if (prefixes.some((p) => n.startsWith(p)) && /\.(?:png|jpe?g)$/i.test(n)) paths.push(path.join(SHOT_DIR, n));
  for (const t of tokens) if (/^[A-Za-z0-9_-]{16,}$/.test(t)) paths.push(path.join(MAIL_DIR, `${t}.jpg`));
  const files = (await Promise.all(paths.map(ownFile))).filter((f): f is OwnFile => f !== null);
  return { tokens, files };
}

/**
 * Is this picture one we sent the lead (our letter picture, quoted back)? The reason, or null when nothing proves it.
 * `sha256` of the original bytes when known (saves hashing again).
 */
export async function ownLetterImageWhy(a: { leadId: string; name: string | null; data: Buffer; sha256?: string }): Promise<string | null> {
  const own = await ownLetterFilesOf(a.leadId);
  const byName = ownLetterNameWhy(a.name, own.tokens);
  if (byName) return byName;
  const sha = a.sha256 ?? createHash("sha256").update(a.data).digest("hex");
  if (own.files.some((f) => f.sha256 === sha)) return "saját levélkép (bájtra azonos)";
  const prints = own.files.map((f) => f.print).filter((p): p is LetterPrint => p !== null);
  if (!prints.length) return null;
  const mine = await letterPrintOf(a.data).catch(() => null);
  if (mine && prints.some((p) => samePixels(mine, p))) return "saját levélkép (képpontra azonos)";
  return null;
}

/**
 * THE HERO PICKER'S RULE (photoCurate.curateMockPhotos): of the plan's photos (with their dHash), the URLs that are
 * one of the lead's own letter pictures — never a hero, never a slot; the next candidate opens. Only a photo whose
 * dHash is near one of ours is downloaded for the pixel check.
 */
export async function ownLetterPhotoUrls(leadId: string, photos: readonly { url: string; dhash?: string }[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!photos.length) return out;
  const own = await ownLetterFilesOf(leadId);
  const prints = own.files.map((f) => f.print).filter((p): p is LetterPrint => p !== null);
  for (const p of photos) {
    const fileName = decodeURIComponent(p.url.split(/[?#]/)[0]!.split("/").pop() ?? "");
    if (ownLetterNameWhy(fileName, own.tokens)) {
      out.add(p.url);
      continue;
    }
    // a stored upload is on this disk: looked at even when its download (the dHash) failed
    const local = localUpload(p.url);
    if (!local && (!p.dhash || !prints.some((x) => isSamePicture(x.dhash, p.dhash)))) continue;
    const buf = await fetchPicture(p.url);
    const mine = buf ? await letterPrintOf(buf).catch(() => null) : null;
    if (mine && prints.some((x) => samePixels(mine, x))) out.add(p.url);
  }
  return out;
}

/** A plan photo's bytes: a stored upload (/uploads/<tenant>/<file>) from the disk, anything else over the network. */
function localUpload(url: string): string | null {
  const m = /\/uploads\/([0-9a-f-]{36})\/([A-Za-z0-9._-]+)$/.exec(url.split(/[?#]/)[0]!);
  return m ? path.resolve(process.cwd(), "sites", m[1]!, "uploads", m[2]!) : null;
}

async function fetchPicture(url: string): Promise<Buffer | null> {
  const file = localUpload(url);
  if (file) {
    const local = await readFile(file).catch(() => null);
    if (local) return local;
  }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { Accept: "image/*,*/*;q=0.8" } });
    return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}
