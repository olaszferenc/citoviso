# deploy/host — az éles gép saját beállítása (GATE 7, 2026-12-30)

Ami nem unit-fájl, hanem a GÉP beállítása (kernel, PID 1, journald, slice-ok, drop-inek), az itt él,
verzióval. A `scripts/deploy-prod.sh` GATE 7-je a cél-commit `files/` fáját 1:1 a gép `/`-ába írja
(csak ami eltér), az `apply.sh` újraindítás nélkül érvénybe teszi, a `verify.sh` pedig FÜGGETLENÜL
méri, hogy érvényben is van. Bármi nem stimmel → a deploy bukik, a servicek nem indulnak újra.
⛔ Élesen kézzel ezeket ne állítsd: a következő deploy visszaírja; a változás ide jön, commitba.

## Miért (mérve 2026-12-29/30, `journalctl -b -1/-2`)

- 12-29 18:13:05 UTC: a journal hirtelen véget ér, 26 mp múlva új boot — kernel-üzenet, leállás,
  OOM nincs. A `kernel.panic = 10` (a képfájlé) mellett ez egy konzolra írt pánik + automatikus
  újraindulás képe (a pánik szövege csak a soros konzolra megy, a journalba nem).
- 12-30 05:58:05 UTC: ugyanígy ér véget, de a gép 2 óra 8 percig állt (ping/ssh/web nélkül), amíg
  kívülről újra nem indították (08:06). Nem volt pánik, tehát semmi nem indította újra.
- Egyik esetben sincs OOM, hung-task, soft lockup vagy I/O-hiba a naplóban; memória-/I/O-történet
  nem volt (a sysstat telepítve, de kikapcsolva). A memória-csúcsok egységenként: outreach-maintain
  4,3–6,2G (page cache-sel), outreach-dispatch 1,8–2,6G, chain-supply 1–1,7G, ssh-s session-szkriptek
  1,8–2,4G — plafon egyiken sem volt. A user.slice 11-26-i CPU/IO-súlya a 11-28-i gépváltáskor elveszett.
- A gyökér-ok a naplóból NEM dönthető el. Ez a beállítás ezért két dolgot csinál: (1) a fagyás ne
  tartson órákig (hang → pánik → 10 mp → újraindulás; PID 1 éhezése → soft watchdog → újraindulás),
  (2) a következőnél legyen bizonyíték (percenkénti `sar`, 30 mp-es journal-írás). Ha a következő
  fagyás előtt a `sar -r`/`sar -B` normális memóriát mutat, a hiba a szolgáltató (Contabo) oldalán van.

## Fájlok

| fájl | mit tesz |
|---|---|
| `etc/sysctl.d/90-citoviso-hang.conf` | oops, soft lockup (40 mp), 5 perces D-állapot → pánik → 10 mp → újraindulás |
| `etc/modules-load.d/citoviso-softdog.conf` | soft watchdog-eszköz (a VPS-en nincs hardveres) |
| `etc/systemd/system.conf.d/90-citoviso-watchdog.conf` | a PID 1 2 percenként pingeli; ha nem tud, újraindul |
| `etc/systemd/journald.conf.d/90-citoviso-sync.conf` | a journal 30 mp-enként lemezre (alap: 5 perc) |
| `etc/systemd/system/user.slice.d/90-citoviso.conf` | az ssh-s munka: CPU/IO-súly 10, MemoryHigh 6G, MemoryMax 8G |
| `etc/systemd/system/citoviso-.service.d/90-citoviso-memory.conf` | minden citoviso-* egység: MemoryMax 8G (előtag-drop-in) |
| `etc/systemd/system/sysstat-collect.timer.d/90-citoviso.conf` | sar-minta percenként |

Kiolvasás egy fagyás után: `journalctl -b -1 -n 200`, `sar -r -f /var/log/sysstat/sa$(date -d yesterday +%d)`
(memória), `sar -B` (lapozás), `sar -q` (terhelés), `sar -d` (lemez).

⚠️ A user.slice plafonja a deploy SAJÁT ssh-parancsaira (npm install, migráció) is vonatkozik: ha a
sessionök ssh-s munkája közben 8G fölé visz, a deploy egy lépése elhasalhat — hangosan, a restart előtt.
Egy régebbi (deploy/host nélküli) commit deployja a gépen lévő beállítást érintetlenül hagyja.
