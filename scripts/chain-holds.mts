// The send gate's sure holds for a list of leads (src/pipeline/sendHolds.ts) — the dev chain's filter before the main
// plan, the second plan and the one-pass review (~/rc-briefs/uj-lanc/lanc.sh, ops/lanc/DOKTRINA.md). Read only.
//
//   tsx scripts/chain-holds.mts < ids.txt      # stdin: one lead per line, the id first ("<id>" or "<id>|…")
//                                              # stdout: "<id>|<reason>" for each held lead; stderr: "chain-holds <n>/<m>"
import { readFileSync } from "node:fs";
import { db } from "../src/db/client.js";
import { chainSendHolds } from "../src/pipeline/sendHolds.js";

const ids = readFileSync(0, "utf8")
  .split("\n")
  .map((l) => l.split("|")[0]!.trim())
  .filter((id) => /^[0-9a-f-]{36}$/i.test(id));
try {
  const holds = await chainSendHolds(ids);
  for (const [id, why] of holds) console.log(`${id}|${why.replace(/[\r\n|]+/g, " ")}`);
  console.error(`chain-holds ${holds.size}/${new Set(ids).size}`);
} finally {
  await db.destroy();
}
