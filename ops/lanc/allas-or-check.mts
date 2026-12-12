// Check of the allas-or decisions (ops/lanc/allasOr.ts) on synthetic histories: npx tsx ops/lanc/allas-or-check.mts

import { strict as assert } from "node:assert";
import { alertKey, appendHistory, COORDINATOR, decide, decideDisk, due, ownerSessions, paneIdle, paneWedged, reasonCount, supplyNoEffect, type Measurement, type Station } from "./allasOr.js";

const T0 = Date.parse("2026-12-05T12:00:00Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const st = (page: number, stuck: Record<string, number> = {}): Station[] => [
  { no: "2", name: "Kontakt", owner: "cit74042cf5 + cit97b73b2b", waiting: 100, stuck: stuck["2"] ?? 100 },
  { no: "4", name: "Terv", owner: "cit1d37b0be + cit36a0a5b8", waiting: 50, stuck: stuck["4"] ?? 50 },
  { no: "6", name: "Tulaj (lap)", owner: "a tulaj", waiting: page, stuck: stuck["6"] ?? 0, byCountry: { HU: { waiting: page }, HR: { waiting: 0 } } },
  { no: "7", name: "Kiküldés", owner: "automata · cit2fe66e73", waiting: 10, stuck: 0 },
];
const ok = (min: number, page: number, stuck?: Record<string, number>): Measurement => ({ at: at(min), ok: true, dayTarget: 150, stations: st(page, stuck) });
const keys = (h: Measurement[], min: number) => decide(h, new Date(T0 + min * 60_000)).map((a) => a.key).sort();

assert.deepEqual(ownerSessions("cit74042cf5 + cit97b73b2b"), ["cit74042cf5", "cit97b73b2b"]);
assert.deepEqual(ownerSessions("a tulaj"), [], "the business owner is never a target");
assert.deepEqual(ownerSessions("automata · cit2fe66e73"), ["cit2fe66e73"]);

// (a) page flat below target for 2 h → alert; the growing station's owners come along
const flat = [ok(0, 1, { "2": 100 }), ok(30, 1, { "2": 103 }), ok(60, 1, { "2": 110 }), ok(90, 1, { "2": 112 }), ok(120, 1, { "2": 120 })];
const a = decide(flat, new Date(T0 + 120 * 60_000)).find((x) => x.key === "page")!;
assert.ok(a, "page stall alerts");
assert.deepEqual(a.to, [COORDINATOR, "cit74042cf5", "cit97b73b2b"]);
// not yet 2 h of history → no page alert
assert.ok(!keys(flat.slice(0, 4), 90).includes("page"));
// the page grew once in the window → no alert
assert.ok(!keys([ok(0, 1), ok(30, 1), ok(60, 4), ok(90, 4), ok(120, 4)], 120).includes("page"));
// at or above the target → no alert
assert.ok(!keys([ok(0, 160), ok(60, 160), ok(120, 160)], 120).includes("page"));
// ADR-0606: plans keep leaving a small page (the site auto-approval) → no alert; a flat „tovább” and a flat page → alert
const mv = (min: number, page: number, moved: number): Measurement => ({ at: at(min), ok: true, dayTarget: 150, stations: st(page).map((x) => (x.no === "6" ? { ...x, movedOnToday: moved } : x)) });
assert.ok(!keys([mv(0, 4, 300), mv(30, 4, 300), mv(60, 4, 320), mv(90, 4, 320), mv(120, 4, 320)], 120).includes("page"), "page outflow is movement");
assert.ok(keys([mv(0, 4, 320), mv(30, 4, 320), mv(60, 4, 320), mv(90, 4, 320), mv(120, 4, 320)], 120).includes("page"), "flat outflow still alerts");
assert.ok(keys([mv(0, 4, 320), mv(30, 4, 320), mv(60, 4, 0), mv(90, 4, 0), mv(120, 4, 0)], 120).includes("page"), "the midnight reset is not movement");
// the owner emptied the page (165 → 0) and it stays at 0 for 2 h → it is a stall (the page must refill)
assert.ok(keys([ok(0, 0), ok(60, 0), ok(120, 0)], 120).includes("page"));

// (b) stuck rose twice in a row → coordinator + owners; a rise under 5 items is noise
const b = decide([ok(0, 200, { "4": 50 }), ok(30, 200, { "4": 60 }), ok(60, 200, { "4": 70 })], new Date(T0 + 60 * 60_000));
assert.deepEqual(b.map((x) => x.key), ["stuck:4"]);
assert.deepEqual(b[0].to, [COORDINATOR, "cit1d37b0be", "cit36a0a5b8"]);
assert.deepEqual(keys([ok(0, 200, { "4": 50 }), ok(30, 200, { "4": 53 }), ok(60, 200, { "4": 56 })], 60), []);
assert.deepEqual(keys([ok(0, 200, { "4": 50 }), ok(30, 200, { "4": 60 }), ok(60, 200, { "4": 60 })], 60), []);
// station 6 (the owner's page) never raises a stuck alert: a filling page reads as rising stuck (old queue times)
assert.deepEqual(keys([ok(0, 200, { "6": 0 }), ok(30, 200, { "6": 10 }), ok(60, 200, { "6": 20 })], 60), []);

// (c) heartbeat: two failed measurements in a row, or no good one for 90 min
const fail = (min: number): Measurement => ({ at: at(min), ok: false, error: "ssh: timeout" });
assert.deepEqual(keys([ok(0, 200), fail(30)], 30), []);
assert.deepEqual(keys([ok(0, 200), fail(30), fail(60)], 60), ["measure"]);
assert.deepEqual(keys([ok(0, 200), fail(100)], 100), ["measure"]);

// rate limit: same key at most hourly, per recipient
const al = [{ key: "page", to: [COORDINATOR, "cit74042cf5"], text: "x" }];
assert.equal(due(al, { [alertKey("page", COORDINATOR)]: at(0), [alertKey("page", "cit74042cf5")]: at(0) }, new Date(T0 + 30 * 60_000)).length, 0);
assert.deepEqual(due(al, { [alertKey("page", COORDINATOR)]: at(0) }, new Date(T0 + 30 * 60_000))[0].to, ["cit74042cf5"], "a recipient not yet reached is still due");
assert.equal(due(al, { [alertKey("page", COORDINATOR)]: at(0) }, new Date(T0 + 60 * 60_000))[0].to.length, 2);

// never type into a working session
assert.equal(paneIdle("idle", 0), true);
assert.equal(paneIdle("busy", 10 * 60_000), false);
assert.equal(paneIdle("shell", 10 * 60_000), false, "a long tool call is work, however still the transcript");
assert.equal(paneIdle(undefined, 3 * 60_000), true);
assert.equal(paneIdle(undefined, 60_000), false);
assert.equal(paneIdle(undefined, null), false);

// history keeps 6 hours
const h = appendHistory([ok(0, 1), ok(300, 1)], ok(400, 1), new Date(T0 + 400 * 60_000));
assert.deepEqual(h.map((x) => x.at), [at(300), at(400)]);

// (d) supply: a listed stuck reason grows over 2 h → a supply alert carrying its supplier (the runner restarts / wakes it)
const sup = (min: number, n: number): Measurement => ({ at: at(min), ok: true, dayTarget: 150, stations: [
  { no: "4", name: "Terv", owner: "cit1d37b0be", waiting: n + 5, stuck: n + 5, stuckReasons: { "lánc-utánpótlás: nyitóképre vár": n, "új fő tervre vár": 5 } },
  { no: "6", name: "Tulaj (lap)", owner: "a tulaj", waiting: 200, stuck: 0 },
] });
assert.equal(reasonCount(sup(0, 82), "nyitóképre vár"), 82);
const sa = decide([sup(0, 1200), sup(60, 1240), sup(120, 1290)], new Date(T0 + 120 * 60_000)).find((x) => x.key.startsWith("supply:"));
assert.ok(sa?.supplier && sa.supplier.tree === "cit617c72bb", "a growing hero wait acts on the hero gatherer");
assert.ok(decide([sup(0, 1200), sup(60, 1203), sup(120, 1205)], new Date(T0 + 120 * 60_000)).some((x) => x.key.startsWith("supply:")), "a flat queue is stalled too");
assert.ok(!decide([sup(0, 1200), sup(60, 1100), sup(120, 1000)], new Date(T0 + 120 * 60_000)).some((x) => x.key.startsWith("supply:")), "a draining queue is left alone");
assert.ok(!decide([sup(0, 10), sup(60, 12), sup(120, 15)], new Date(T0 + 120 * 60_000)).some((x) => x.key.startsWith("supply:")), "a handful is not worth a wake");
assert.ok(!decide([sup(0, 1200), sup(60, 1300)], new Date(T0 + 60 * 60_000)).some((x) => x.key.startsWith("supply:")), "under 2 h of history no supply alert");
// a big queue's steady growth alerts the station too (12-09: 598 → 1455, never alerted under the 5 % step rule)
assert.ok(decide([sup(0, 1200), sup(60, 1240), sup(120, 1290)], new Date(T0 + 120 * 60_000)).some((x) => x.key === "stuck:4"));
// the effect check: still growing 2 h after the action → the coordinator must step in
assert.equal(supplyNoEffect(undefined, new Date(T0), 999), false);
assert.equal(supplyNoEffect({ at: at(0), count: 1290 }, new Date(T0 + 60 * 60_000), 1400), false, "too early");
assert.equal(supplyNoEffect({ at: at(0), count: 1290 }, new Date(T0 + 120 * 60_000), 1400), true);
assert.equal(supplyNoEffect({ at: at(0), count: 1290 }, new Date(T0 + 120 * 60_000), 1100), false, "it took");
// a wedged supplier pane: an API error on screen, or still for an hour
assert.equal(paneWedged("∷ API Error: Connection lost mid-response.", 5 * 60_000), true);
assert.equal(paneWedged("❯ ", 61 * 60_000), true);
assert.equal(paneWedged("❯ ", 10 * 60_000), false);

// disk (lemez-gc state): below 5 GB after the clean-up → coordinator; a stale state (dead GC) → coordinator; else nothing
const G = 1024 ** 3;
const nowD = new Date(T0);
assert.deepEqual(decideDisk(null, nowD), []);
assert.deepEqual(decideDisk({ at: at(-30), filesystems: [{ path: "/home/citoviso", free: 12 * G }] }, nowD), []);
const low = decideDisk({ at: at(-30), filesystems: [{ path: "/home/citoviso", free: 3 * G }, { path: "/mnt/hdd", free: 300 * G }] }, nowD);
assert.equal(low.length, 1);
assert.equal(low[0].key, "disk");
assert.deepEqual(low[0].to, [COORDINATOR]);
assert.match(low[0].text, /\/home\/citoviso 3\.0 GB szabad/);
assert.ok(!low[0].text.includes("/mnt/hdd"));
assert.equal(decideDisk({ at: at(-4 * 60), filesystems: [{ path: "/", free: 50 * G }] }, nowD)[0]?.key, "disk-gc");

console.log("allas-or-check: OK");
