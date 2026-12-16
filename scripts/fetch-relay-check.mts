// gate-runner: land-blocking — biztonság: a dev gép olvasója nem nyúlhat a belső hálózatba, és titok nélkül nem olvas
//
// Gate: the FETCH RELAY (src/scraper/fetchRelay.ts + ops/lanc/fetch-relay/server.mts; coordinator 2026-12-05).
// The dev box reads pages for the prod contact gate after prod was refused (403/429). This pins what must never break:
//   ① only public unicast addresses (no loopback / private / link-local / CGNAT=Tailscale / ULA / multicast);
//   ② only http(s) on default ports, host names (no bare IP, no .local/.ts.net), no credentials, never a bot wall;
//   ③ per-host and total daily cap, reset by day;
//   ④ the prod client is OFF without both env values, and any failure is null (the gate's old behaviour);
//   ⑤ the server itself: /health open, /fetch refuses without the secret (403), refuses a bare IP / bot wall (400),
//      and only GET.
// Offline: no page is read from the internet.

import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isPublicIp, parseRelaySearch, relayFetcher, relaySearcher, takeCap, takeSearchCap, targetRefusal, type CapLedger } from "../src/scraper/fetchRelay.js";

const fails: string[] = [];
const ok = (name: string, cond: boolean): void => { if (!cond) fails.push(name); };

// ①
for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.10", "169.254.169.254", "100.64.0.1",
  "100.97.188.105", "0.0.0.0", "224.0.0.1", "::1", "::", "fd7a:115c:a1e0::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "2001:db8::1"]) {
  ok(`① nem nyilvános cím elfogadva: ${ip}`, !isPublicIp(ip));
}
for (const ip of ["77.216.131.165", "8.8.8.8", "172.32.0.1", "100.128.0.1", "2a01:4f8::1", "::ffff:8.8.8.8"]) ok(`① nyilvános cím elutasítva: ${ip}`, isPublicIp(ip));
ok("① nem IP elfogadva", !isPublicIp("example.com"));

// ②
for (const u of ["ftp://x.hu/", "http://127.0.0.1/", "http://[::1]/", "https://10.0.0.1/", "http://localhost/", "http://router.lan/",
  "http://dev.tail1234.ts.net/", "http://intranet/", "http://user:pw@x.hu/", "http://x.hu:8080/", "https://x.hu:4791/", "not a url",
  "https://x.hu/cdn-cgi/challenge-platform/h/b", "https://www.google.com/sorry/index?continue=x"]) {
  ok(`② tiltott cél átengedve: ${u}`, targetRefusal(u) !== null);
}
for (const u of ["https://szallasszoboszlo.hu/", "http://www.anita-apartmanhaz.hu/", "https://x.hu:443/a?b=c", "http://x.hu:80/"]) ok(`② jó cél elutasítva: ${u}`, targetRefusal(u) === null);

// ③
const led: CapLedger = { day: "", total: 0, hosts: {} };
ok("③ első olvasás", takeCap(led, "https://a.hu/1", "2026-12-05", 2, 3) === null);
ok("③ www. ugyanaz a hoszt", takeCap(led, "https://www.a.hu/2", "2026-12-05", 2, 3) === null);
ok("③ hoszt-plafon nem harap", takeCap(led, "https://a.hu/3", "2026-12-05", 2, 3) !== null);
ok("③ más hoszt mehet", takeCap(led, "https://b.hu/", "2026-12-05", 2, 3) === null);
ok("③ napi plafon nem harap", takeCap(led, "https://c.hu/", "2026-12-05", 2, 3) !== null);
ok("③ új nap nem nulláz", takeCap(led, "https://a.hu/4", "2026-12-06", 2, 3) === null && led.total === 1);
// ③b the dev box's search (coordinator 12-16): a daily search cap of its own; the answer is checked field by field
const sled: CapLedger = { day: "2026-12-16", total: 0, hosts: {} };
ok("③b első keresés", takeSearchCap(sled, "2026-12-16", 2) === null && takeSearchCap(sled, "2026-12-16", 2) === null);
ok("③b keresés-plafon nem harap", takeSearchCap(sled, "2026-12-16", 2) !== null);
ok("③b új nap nem nulláz", takeSearchCap(sled, "2026-12-17", 2) === null && sled.searches === 1);
ok("③b olvasás-nullázás a keresést nem nullázza", (() => { const l: CapLedger = { day: "x", total: 5, hosts: {}, searches: 9 }; takeCap(l, "https://a.hu/", "y"); return l.searches === 0; })());
ok("③b jó válasz", parseRelaySearch({ status: "ok", results: [{ title: "A", link: "https://www.booking.com/hotel/pt/a.html", snippet: "s" }] }).results.length === 1);
ok("③b nem-http link kiesik", parseRelaySearch({ status: "ok", results: [{ title: "A", link: "javascript:alert(1)" }] }).results.length === 0);
ok("③b ismeretlen státusz = hiba", parseRelaySearch({ status: "great", results: [] }).status === "error");
ok("③b hiányzó lista = hiba", parseRelaySearch({ status: "ok" }).status === "error");
ok("③b env nélkül nincs kereső", relaySearcher({}) === null);

// ④ + ⑤
async function run(): Promise<void> {
  ok("④ env nélkül bekapcsolt", relayFetcher({}) === null && relayFetcher({ FETCH_RELAY_URL: "http://127.0.0.1:1" }) === null && relayFetcher({ FETCH_RELAY_SECRET: "x" }) === null);
  const dead = relayFetcher({ FETCH_RELAY_URL: "http://127.0.0.1:9", FETCH_RELAY_SECRET: "x" }, 3000)!;
  ok("④ kiesett relay nem null", (await dead("https://a.hu/")) === null);
  // a fake relay answering 502 / 200
  const fake = http.createServer((req, res) => {
    const good = req.headers["x-relay-secret"] === "s3";
    res.writeHead(good && (req.url ?? "").includes("ok.hu") ? 200 : 502).end(good ? "OLDAL" : "");
  });
  await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
  const port = (fake.address() as { port: number }).port;
  const f = relayFetcher({ FETCH_RELAY_URL: `http://127.0.0.1:${port}/`, FETCH_RELAY_SECRET: "s3" }, 3000)!;
  ok("④ 200 nem adja a szöveget", (await f("https://ok.hu/")) === "OLDAL");
  ok("④ 502 nem null", (await f("https://rossz.hu/")) === null);
  ok("④ nem http cél kiment", (await f("file:///etc/passwd")) === null);
  fake.close();

  // the real server on a private port and HOME
  const home = mkdtempSync(join(tmpdir(), "fetch-relay-check-"));
  mkdirSync(join(home, ".config/citoviso"), { recursive: true });
  const secret = "c".repeat(40);
  writeFileSync(join(home, ".config/citoviso/fetch-relay.json"), JSON.stringify({ secret }));
  const sport = 47000 + Math.floor(Math.random() * 900);
  const child = spawn(process.execPath, ["--import", "tsx", "ops/lanc/fetch-relay/server.mts"], {
    env: { ...process.env, HOME: home, FETCH_RELAY_PORT: String(sport) }, stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const base = `http://127.0.0.1:${sport}`;
    let up = false;
    for (let i = 0; i < 60 && !up; i++) {
      try { up = (await fetch(`${base}/health`)).status === 200; } catch { await new Promise((r) => setTimeout(r, 250)); }
    }
    ok("⑤ a szerver nem indult", up);
    const q = (u: string, s?: string, method = "GET") => fetch(`${base}/fetch?u=${encodeURIComponent(u)}`, { method, headers: s ? { "x-relay-secret": s } : {} }).then((r) => r.status);
    ok("⑤ titok nélkül olvas", (await q("https://a.hu/")) === 403);
    ok("⑤ rossz titokkal olvas", (await q("https://a.hu/", "x".repeat(40))) === 403);
    ok("⑤ IP-célt olvas", (await q("http://127.0.0.1/", secret)) === 400);
    ok("⑤ botvédelmi oldalt olvas", (await q("https://x.hu/cdn-cgi/challenge-platform/x", secret)) === 400);
    ok("⑤ POST-ot elfogad", (await q("https://a.hu/", secret, "POST")) === 405);
  } finally {
    child.kill();
  }
}

await run();
if (fails.length) {
  console.error(`⛔ fetch-relay-check BUKOTT (${fails.length}):\n  ${fails.join("\n  ")}`);
  process.exit(1);
}
console.log("fetch-relay-check: a relay szabályai tartanak (cím, cél, plafon, kliens, szerver)");
