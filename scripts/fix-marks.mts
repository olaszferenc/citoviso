// THE FIXER'S TOOL for the owner's „Hibás” marks (ADR-0537; the loop: src/outreach/fixMark.ts).
//
// The dedicated fixer session reads the open marks as packages, writes a GENERAL rule for each fault kind
// (CLAUDE.md §2c: never a lead-specific fix — no hand edit of a lead, no photo swap; proven blind on ≥20 unseen
// samples), then re-queues the marked lead together with every other lead the rule touches, or excludes the lead
// when it is not a rule fault at all. The owner sees every step on the approval page („Javítás alatt”).
//
//   npx tsx scripts/fix-marks.mts pending [--json] [--all]     the open marks (vár · szabály készül), oldest first
//   npx tsx scripts/fix-marks.mts take <mark> [--by <name>]    vár → szabály készül
//   npx tsx scripts/fix-marks.mts rule <mark> "<rule text>"    the general rule, one or two sentences (the owner reads it)
//   npx tsx scripts/fix-marks.mts requeue <mark> [--also <lead,lead,…>] [--also-file <file>]
//                                                              re-plan the marked lead + the leads the rule touches
//   npx tsx scripts/fix-marks.mts exclude <mark> "<outcome>" [--disqualify]
//                                                              not a rule fault: the row is cancelled (the lead disqualified)
//
// <mark> = the mark's id or its first 8 characters. Nothing here sends anything.

import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { db } from "../src/db/client.js";
import { excludeFixMark, fixPackages, requeueFixMark, ruleTextWhyNot, setFixRule, takeFixMark } from "../src/outreach/fixMark.js";

const args = process.argv.slice(2);
const cmd = args[0] ?? "";
const flag = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? "") : null;
};

async function resolve(ref: string | undefined): Promise<string> {
  if (!ref || !/^[0-9a-f-]{8,36}$/i.test(ref)) throw new Error("adj meg egy jelölés-azonosítót (teljes vagy az első 8 karaktere)");
  const rows = await db.selectFrom("fix_mark").select("id").where(sql<boolean>`id::text like ${`${ref.toLowerCase()}%`}`).execute();
  if (rows.length !== 1) throw new Error(rows.length ? `a(z) „${ref}” több jelölésre illik` : `nincs „${ref}” jelölés`);
  return rows[0]!.id;
}

async function main(): Promise<number> {
  if (cmd === "pending") {
    const all = args.includes("--all");
    const pk = await fixPackages(all ? ["waiting", "rule", "requeued", "excluded", "done"] : ["waiting", "rule"]);
    if (args.includes("--json")) {
      console.log(JSON.stringify(pk, null, 2));
      return 0;
    }
    if (!pk.length) console.log("Nincs nyitott jelölés.");
    for (const p of pk) {
      console.log(`\n■ ${p.markId.slice(0, 8)} · ${p.status} · ${p.markedAt.slice(0, 16).replace("T", " ")} · ${p.markedBy} · hol: ${p.seenIn}`);
      console.log(`  lead ${p.lead.id} — ${p.lead.name}, ${p.lead.city} (${p.lead.country || "?"}) · ${p.lead.email} · ${p.lead.qualification}${p.lead.website ? ` · ${p.lead.website}` : ""}`);
      for (const c of p.categories)
        console.log(
          `  • ${c.label}${c.tags.length ? `: ${c.tags.join(", ")}` : ""}${c.reasons?.length ? ` [${c.reasons.join(" ")}]` : ""}${c.note ? ` — „${c.note}”` : ""}` +
            `${c.routes.length ? `\n      → ${c.routes.join("\n      → ")}` : ""}${c.items.length ? `\n      elem: ${c.items.join("  ")}` : ""}`,
        );
      if (p.freeText) console.log(`  megjegyzés: „${p.freeText}”`);
      for (const pl of p.plans) console.log(`  terv ${pl.id} ${pl.template ?? ""} ${pl.path ?? ""} (konzol: ${pl.link})`);
      if (p.rule) console.log(`  szabály: ${p.rule}`);
    }
    return 0;
  }
  if (cmd === "take") {
    const id = await resolve(args[1]);
    const ok = await takeFixMark(id, flag("--by") || "javító session");
    console.log(ok ? `${id.slice(0, 8)}: szabály készül` : `${id.slice(0, 8)}: nem „vár” állapotú, nem vettem fel`);
    return ok ? 0 : 2;
  }
  if (cmd === "rule") {
    const id = await resolve(args[1]);
    const text = args.slice(2).join(" ");
    const why = ruleTextWhyNot(text);
    const ok = !why && (await setFixRule(id, text));
    console.log(ok ? `${id.slice(0, 8)}: szabály rögzítve` : why ? `a szabály nem rögzíthető: ${why}` : "a szabály legalább 10 karakter, és csak nyitott jelölésre írható");
    return ok ? 0 : 2;
  }
  if (cmd === "requeue") {
    const id = await resolve(args[1]);
    const also = [
      ...(flag("--also") ?? "").split(","),
      ...(flag("--also-file") ? readFileSync(flag("--also-file")!, "utf8").split(/\s+/) : []),
    ]
      .map((s) => s.trim())
      .filter((s) => /^[0-9a-f-]{36}$/i.test(s));
    const r = await requeueFixMark(id, also);
    if (!r.ok) {
      console.error(`${id.slice(0, 8)}: ${r.error}`);
      return 2;
    }
    console.log(`${id.slice(0, 8)}: újragenerálásra — a jelölt lead + ${r.others} további lead (${also.length} megadva) a lánc újratervezésére vár`);
    return 0;
  }
  if (cmd === "exclude") {
    const id = await resolve(args[1]);
    const outcome = args.slice(2).filter((a) => a !== "--disqualify").join(" ");
    const r = await excludeFixMark(id, outcome, args.includes("--disqualify"));
    if (!r.ok) {
      console.error(`${id.slice(0, 8)}: ${r.error}`);
      return 2;
    }
    console.log(`${id.slice(0, 8)}: kizárva`);
    return 0;
  }
  console.error("használat: npx tsx scripts/fix-marks.mts pending [--json] [--all] | take <mark> | rule <mark> \"<szabály>\" | requeue <mark> [--also <lead,…>] [--also-file <fájl>] | exclude <mark> \"<indok>\" [--disqualify]");
  return 1;
}

main()
  .then(async (c) => {
    await db.destroy();
    process.exit(c);
  })
  .catch(async (e) => {
    console.error(e instanceof Error ? e.message : e);
    await db.destroy();
    process.exit(1);
  });
