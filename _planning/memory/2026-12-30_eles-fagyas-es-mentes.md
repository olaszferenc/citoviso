# 2026-12-30 — Éles fagyás (12-29/30) + éjszakai mentés javítása

**Session:** `cit4cd0aaed` (SUB, Production-koordinátor briefje: `~/rc-briefs/eles-fagyas-mentes.md`)

## Mérve (csak olvasás az élesen)
- `journalctl --list-boots`: -2 vége 12-29 18:13:05, -1 indul 18:13:31 (26 mp: pánik + `kernel.panic=10`, a pánik szövege csak a soros konzolra megy); -1 vége 12-30 05:58:05, boot 0 08:06:14 (2 ó 08 perc állás, külső reset).
- Kernel-napló mindkét boot végén üres (nincs OOM, hung task, soft lockup, I/O-hiba). sysstat telepítve, de kikapcsolva → nincs memória-történet.
- Unit-csúcsok (page cache-sel): outreach-maintain 4,3–6,2G, dispatch 1,8–2,6G, chain-supply 1–1,7G, ssh-s session-szkriptek 1,8–2,4G; plafon sehol. user.slice CPU/IO-súly: `[not set]` (a 11-26-i kézi beállítás a gépváltáskor elveszett).
- `citoviso-offer-followup` failed: 12-29 07:00 UTC óta munkaidőben mindig 10 perces időtúllépés (nem-nyitó levél lépése, eligible 2791, N+1 lekérdezés) — önálló hiba.
- Mentés: `TimeoutStartSec=1800` (kézzel telepített unit) ölte meg a sites/ rsync-et 12-16 óta minden éjjel (SIGTERM/„Broken pipe”); 12-15 a pg_restore-ellenőrzés közben halt meg. A félkész-takarítás a szkript végén volt → 16 félkész, 12-30 03:08 tele a /mnt/hdd.

## Elvégezve
- `deploy/host/` (files + apply.sh + verify.sh + README) és `scripts/deploy-prod.sh` GATE 7 (terv a dry-runban, telepítés + független visszamérés a restart előtt). ADR-0620.
- `scripts/backup-pull.sh`: félkész-takarítás az elején, folytatás a legújabb félkészből, ssh ServerAlive, rsync --partial/--timeout + 4 próba, éles oldalon nice/ionice, helyőr.
- `deploy/systemd/citoviso-backup.{service,timer}` a repóba (dev), TimeoutStartSec 6 óra.

## Nyitott
- Élesítés: a koordinátor deployja viszi ki (GATE 7 első futása mind a 7 fájlt „új”-ként teszi fel, `daemon-reexec`-kel).
- `citoviso-offer-followup` időtúllépés (nem-nyitó lépés): külön javítás kell (a lépés a tick végére / időkeret / a jelölt-lista N+1 lekérdezéseinek kötegelése).
