// „TÖRLÉS-KÉRÉS” ON THE REPLY CARD (Ferenc „Mehet” 2026-12-28, brief torles-keres-gomb).
//
// WHY: on 2026-12-25 a lead (Vízparti Porta) wrote: delete the demo page and our photos, confirm it in writing, never
// contact us again. There was no button for it, so it was done by hand on prod (12-28) — a manual step is a code bug.
//
// ONE STEP, from the reply that asked for it:
//   ① the lead AND its twins (the same lodging under another lead — see erasureScope) lose every mock: status
//     'rejected', path NULL → the /p/<token> link answers 404 (getProspectByToken returns null on an empty path);
//   ② the mock HTML files, their outreach shots (sites/_outreach-shots/<artifactId>-*.png), the letter pictures
//     (sites/_outreach-shots/mail/<token>.jpg) and the refresh backups (sites/_mock-refresh-backup/<artifactId>.html.gz)
//     are deleted from the disk;
//   ③ the leads' lead_places_cache and lead_hero_override rows are deleted;
//   ④ every lead of the scope gets the „ne keressük” mark (blockLeadContact, ADR-0421): nothing more goes to it;
//   ⑤ the reply records erasure_at / erasure_by and stays OPEN (unanswered): the written confirmation is still owed.
//
// THE ONE EXCEPTION to the block: the confirmation. The operator writes it (the button sends nothing by itself), and
// sendAnswer lets exactly ONE answer of THIS reply through the block — the first one created after erasure_at that is
// not a failed send (erasureConfirmOpen). After it went (or while it waits for its window / Bábel), nothing else does.
// The block runs BEFORE the confirmation exists, so blockLeadContact's cancel of waiting sends cannot touch it.

import { existsSync, readdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import { sql } from "kysely";
import { db } from "../db/client.js";
import { blockLeadContact } from "../console/partnerMessages.js";
import { contactKeysOf, INTERMEDIARY_MIN, nameTownTwinKey } from "../outreach/sharedContactGate.js";
import { siteTwinKey } from "../scraper/dedupe.js";
import type { QualifiedLead } from "../scraper/types.js";
import { normalizeEmail } from "../email/address.js";

/** The block reason written on every lead of the scope (stored data, shown verbatim on the console). */
export const ERASURE_BLOCK_REASON = "Törlés-kérés: bemutató oldal és képek törölve, több megkeresés nincs"; // i18n-exempt: stored operator note (like the typed block reasons)

const parseRaw = (raw: unknown): QualifiedLead => (typeof raw === "string" ? JSON.parse(raw) : (raw ?? {})) as QualifiedLead;

/** The same-lodging keys of a lead: its own-site domain and its name-in-town (sharedContactGate's twin rule). */
function lodgingKeys(raw: QualifiedLead, name: string): string[] {
  const r = raw as QualifiedLead & { website?: string | null; city?: string | null; country?: string | null };
  const site = siteTwinKey(r.website ?? null);
  const nt = nameTownTwinKey(name, r.city ?? null, r.country ?? null);
  return [...(site ? [`s:${site}`] : []), ...(nt ? [`n:${nt}`] : [])];
}

/**
 * THE SCOPE of one deletion request: the lead itself plus every other lead that is the same lodging or the same owner —
 *   · a human ruled the pair duplicate / same_owner on the Duplikátumok page;
 *   · the same own-site domain or the same name in the same town (the twin rule of the send gate);
 *   · the same e-mail address or phone number (lead record, accepted ledger entries, the prospects' mailed address) —
 *     unless that value sits on INTERMEDIARY_MIN or more leads (a portal's / agency's, not the owner's).
 * A pair ruled `unrelated` is never in it. Every lifecycle status counts: an inactive twin's mock link still opens.
 * Measured on the 12-28 case: Waterside Cottage ↔ Vízparti Porta share the phone, no ruling, different site keys.
 */
export async function erasureScope(leadId: string): Promise<string[]> {
  const me = await db.selectFrom("lead").select(["id", "name", "raw"]).where("id", "=", leadId).executeTakeFirst();
  if (!me) return [];
  const links = await db
    .selectFrom("lead_link")
    .select(["lead_a", "lead_b", "verdict"])
    .where((eb) => eb.or([eb("lead_a", "=", leadId), eb("lead_b", "=", leadId)]))
    .execute();
  const apart = new Set(links.filter((l) => l.verdict === "unrelated").map((l) => (l.lead_a === leadId ? l.lead_b : l.lead_a)));
  const out = new Set<string>([leadId]);
  for (const l of links) if (l.verdict !== "unrelated") out.add(l.lead_a === leadId ? l.lead_b : l.lead_a);

  const myRaw = parseRaw(me.raw);
  const myLodging = new Set(lodgingKeys(myRaw, me.name));
  const myProspectMails = await db.selectFrom("prospect").select("contact_email").where("lead_id", "=", leadId).execute();
  const mailKey = (v: string | null | undefined): string | null => {
    const e = normalizeEmail(String(v ?? ""));
    return e.includes("@") ? e : null;
  };
  const myContacts = new Set<string>([
    ...[...contactKeysOf(myRaw, "email")].map((k) => `e:${k}`),
    ...[...contactKeysOf(myRaw, "phone")].map((k) => `p:${k}`),
    ...myProspectMails.map((p) => mailKey(p.contact_email)).filter((k): k is string => !!k).map((k) => `e:${k}`),
  ]);
  if (!myLodging.size && !myContacts.size) return [...out];

  // One pass over the stock: who carries one of my keys. A contact on many leads is an intermediary's.
  const prospectMails = new Map<string, string[]>();
  for (const p of await db.selectFrom("prospect").select(["lead_id", "contact_email"]).where("contact_email", "is not", null).execute()) {
    const k = mailKey(p.contact_email);
    if (k && myContacts.has(`e:${k}`)) (prospectMails.get(p.lead_id) ?? prospectMails.set(p.lead_id, []).get(p.lead_id)!).push(`e:${k}`);
  }
  const holders = new Map<string, Set<string>>(); // contact key → leads holding it
  const lodgingTwins = new Set<string>();
  for (const r of await db.selectFrom("lead").select(["id", "name", "raw"]).where("id", "!=", leadId).execute()) {
    const raw = parseRaw(r.raw);
    if (myLodging.size && lodgingKeys(raw, r.name).some((k) => myLodging.has(k))) lodgingTwins.add(r.id);
    if (!myContacts.size) continue;
    const keys = new Set<string>([
      ...[...contactKeysOf(raw, "email")].map((k) => `e:${k}`),
      ...[...contactKeysOf(raw, "phone")].map((k) => `p:${k}`),
      ...(prospectMails.get(r.id) ?? []),
    ]);
    for (const k of keys) if (myContacts.has(k)) (holders.get(k) ?? holders.set(k, new Set()).get(k)!).add(r.id);
  }
  for (const id of lodgingTwins) out.add(id);
  for (const ids of holders.values()) if (ids.size + 1 < INTERMEDIARY_MIN) for (const id of ids) out.add(id);
  for (const id of apart) out.delete(id);
  out.add(leadId);
  return [...out];
}

/** The files of one artifact on disk (relative to the app's cwd, never outside it). */
function artifactFiles(cwd: string, artifactId: string, artifactPath: string | null): string[] {
  const files: string[] = [];
  const inside = (p: string): boolean => p.startsWith(cwd + path.sep);
  if (artifactPath && !/^[a-z]+:\/\//i.test(artifactPath)) {
    const abs = path.resolve(cwd, artifactPath);
    if (inside(abs) && /\.html?$/i.test(abs)) files.push(abs);
  }
  const shots = path.resolve(cwd, "sites/_outreach-shots");
  try {
    for (const f of readdirSync(shots)) if (f.startsWith(`${artifactId}-`) && f.endsWith(".png")) files.push(path.join(shots, f));
  } catch {
    /* no shot folder on this box */
  }
  files.push(path.resolve(cwd, "sites/_mock-refresh-backup", `${artifactId}.html.gz`));
  return files;
}

export interface ErasureResult {
  readonly ok: boolean;
  readonly problem?: string;
  /** The leads of the scope (the asking lead first). */
  readonly leads: readonly string[];
  /** Mocks taken off (their /p/ link now 404s). */
  readonly artifacts: number;
  /** Files deleted from the disk. */
  readonly files: number;
}

/**
 * The button: ①–⑤ for the lead behind `replyId`. Idempotent — a second press finds nothing left to delete and
 * leaves the first erasure stamp. The confirmation is NOT sent here.
 */
export async function eraseOnRequest(replyId: string, by: string, cwd: string = process.cwd()): Promise<ErasureResult> {
  const reply = await db.selectFrom("outreach_reply").select(["id", "lead_id", "answered_at"]).where("id", "=", replyId).executeTakeFirst();
  if (!reply) return { ok: false, problem: "Nincs ilyen válasz.", leads: [], artifacts: 0, files: 0 }; // i18n-exempt: shown through the notice detail, like the block's problems
  const leads = await erasureScope(reply.lead_id);
  const ordered = [reply.lead_id, ...leads.filter((l) => l !== reply.lead_id)];
  const root = path.resolve(cwd);

  // ① + ③ in one transaction; the file list is read inside it, the files go after the commit.
  const { arts, tokens } = await db.transaction().execute(async (tx) => {
    const arts = await tx.selectFrom("mock_artifact").select(["id", "path"]).where("lead_id", "in", ordered).execute();
    const tokens = await tx.selectFrom("prospect").select("token").where("lead_id", "in", ordered).execute();
    if (arts.length)
      await tx
        .updateTable("mock_artifact")
        .set({ status: "rejected", path: null })
        .where("id", "in", arts.map((a) => a.id))
        .execute();
    await tx.deleteFrom("lead_places_cache").where("lead_id", "in", ordered).execute();
    await tx.deleteFrom("lead_hero_override").where("lead_id", "in", ordered).execute();
    return { arts, tokens };
  });

  // ②
  const files = [
    ...arts.flatMap((a) => artifactFiles(root, a.id, a.path)),
    ...tokens.map((t) => path.resolve(root, "sites/_outreach-shots/mail", `${t.token}.jpg`)),
  ];
  let removed = 0;
  for (const f of new Set(files)) {
    if (!existsSync(f)) continue;
    try {
      unlinkSync(f);
      removed++;
    } catch (e) {
      console.error(`[erasure] nem törölhető: ${f} (${(e as Error).message})`); // i18n-exempt: operator log
    }
  }

  // ④ — blockLeadContact also closes the leads' open replies; ⑤ re-opens the asking one (the confirmation is owed).
  // A lead already marked keeps its mark and reason — and a second block would cancel a confirmation already waiting.
  const marked = new Set(
    (await db.selectFrom("lead").select("id").where("id", "in", ordered).where("contact_block_at", "is not", null).execute()).map((l) => l.id),
  );
  for (const id of ordered) {
    if (marked.has(id)) continue;
    const r = await blockLeadContact(id, ERASURE_BLOCK_REASON, by);
    if (!r.ok) return { ok: false, problem: r.problem ?? "", leads: ordered, artifacts: arts.length, files: removed };
  }
  await db
    .updateTable("outreach_reply")
    .set({
      erasure_at: sql`coalesce(erasure_at, now())`,
      erasure_by: sql`coalesce(erasure_by, ${by.slice(0, 200)})`,
      ...(reply.answered_at ? {} : { answered_at: null, answered_by: null }),
      updated_at: sql`now()`,
    })
    .where("id", "=", replyId)
    .execute();
  console.log(`[erasure] ${replyId} · ${by} · ${ordered.length} lead · ${arts.length} mock · ${removed} fájl`); // i18n-exempt: operator log
  return { ok: true, leads: ordered, artifacts: arts.length, files: removed };
}

/**
 * May the written confirmation still go out on this reply? Yes while the erasure is recorded and no answer of this reply
 * was created since (a failed one does not count — the operator may try again). The one exception to the block.
 */
export async function erasureConfirmOpen(replyId: string): Promise<boolean> {
  const r = await db.selectFrom("outreach_reply").select("erasure_at").where("id", "=", replyId).executeTakeFirst();
  if (!r?.erasure_at) return false;
  const used = await db
    .selectFrom("outreach_reply_send")
    .select("id")
    .where("reply_id", "=", replyId)
    .where(sql<boolean>`created_at >= ${r.erasure_at as unknown as Date}`)
    .where("status", "!=", "failed")
    .executeTakeFirst();
  return !used;
}
