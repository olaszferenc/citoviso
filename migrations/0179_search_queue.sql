-- 0179 KÖZÖS BÖNGÉSZŐS KERESŐSOR (ADR-XXXX, brief kereso-sor-adagolas-20261204): minden böngészős (Startpage =
-- Google-találat) keresés EGY közös, adagolt soron megy át, hogy az éles szerver IP-jét ne tiltsák ki (mérve
-- 2026-12-03/04: a portál-felmérés hozama 136, 148, 5, 6, 0, 0 volt a 150-es körökben, a heti helyezés-mérés
-- „timeout”-ot kapott). A sor állapota egyetlen sorban él, döntésenként zárolva (SELECT … FOR UPDATE), így
-- minden folyamat ugyanazt a keretet látja. A szabályok tiszták: src/scraper/searchQueue.ts.
--   search_queue_state.state = {rate, nextSlotAt, pausedUntil, level, lastBlockAt, lastGrowAt, lastOkAt, sinceAt,
--                               dryAlertedFor, waiters:{rank|normal|portal: ms}, hour:{start, searches, ok, …}}
--   search_queue_hour        = óránként egy lezárt összesítő (hozam, tiltás, ütem) — a mérés és a riasztás alapja.
-- Író/olvasó: src/scraper/searchQueueDb.ts; állapot: npx tsx scripts/search-queue-check.mts --status.
CREATE TABLE IF NOT EXISTS search_queue_state (
  engine     text PRIMARY KEY,
  state      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS search_queue_hour (
  engine       text NOT NULL,
  hour_start   timestamptz NOT NULL,
  searches     integer NOT NULL DEFAULT 0,
  ok           integer NOT NULL DEFAULT 0,
  empty        integer NOT NULL DEFAULT 0,
  blocks       integer NOT NULL DEFAULT 0,
  errors       integer NOT NULL DEFAULT 0,
  rate         real NOT NULL,
  paused_until timestamptz NULL,
  PRIMARY KEY (engine, hour_start)
);
