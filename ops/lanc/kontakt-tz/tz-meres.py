#!/usr/bin/env python3
"""TZ-MÉRÉS — the tourist-board step per county (lead region): towns with HR leads, towns with a verified host, hosts,
hosts walked, pages with an address, and the step's live writes (apply logs: op source / op data, ok).
Reads out/town-region.txt (prod, read-only: city|region|leads) — refreshed when older than a day. HR-B 12-05."""
import json, os, glob, collections, subprocess, time
D = os.environ.get("TZ_OUT", "/home/citoviso/rc-briefs/uj-lanc/kontakt-tz/out") + "/"  # the data lives outside the repo
TR = D + "town-region.txt"
if not os.path.exists(TR) or time.time() - os.path.getmtime(TR) > 86400:
    out = subprocess.run(["ssh", "citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"],
                         input="select raw->>'city', mode() within group (order by raw->>'region'), count(*) from lead where upper(raw->>'country')='HR' and coalesce(raw->>'city','')<>'' group by 1;",
                         capture_output=True, text=True, check=True).stdout
    open(TR, "w").write(out)
NAMES = {"terulet-hr-13": "Zadar", "terulet-hr-15": "Šibenik-Knin", "terulet-hr-17": "Split-Dalmácia", "terulet-hr-19": "Dubrovnik-Neretva",
         "terulet-hr-18": "Isztria", "terulet-hr-08": "Tengermellék-Hegyvidék", "terulet-hr-09": "Lika-Zengg"}
region = {}
leads = collections.Counter()
for l in open(TR):
    p = l.rstrip("\n").split("|")
    if len(p) == 3:
        region[p[0]] = p[1]; leads[p[1]] += int(p[2])
hosts = json.load(open(D + "hosts.json"))
state = json.load(open(D + "crawl-state.json")) if os.path.exists(D + "crawl-state.json") else {}
row = collections.defaultdict(lambda: collections.Counter())
for t, r in region.items():
    row[r]["towns"] += 1
for t, hs in hosts.items():
    r = region.get(t, "?")
    row[r]["probed"] += 1
    if hs: row[r]["with_host"] += 1
    for h in hs:
        row[r]["hosts"] += 1
        st = state.get(h["host"])
        if st:
            row[r]["walked"] += 1
            row[r]["pages_with_email"] += st.get("kept", 0)
# live writes of this step (its own run dirs + the HR-A finder run it took over for slice B)
ok = collections.Counter()
for f in glob.glob(D + "**/*.apply-log.jsonl", recursive=True):
    for l in open(f):
        try:
            w = json.loads(l)
        except ValueError:
            continue
        if w.get("go") and w.get("ok"):
            ok[w.get("op", "?")] += 1
print("megye | település (lead) | próbált | hosttal | host | bejárt | címes oldal")
for r, c in sorted(row.items(), key=lambda x: -leads[x[0]]):
    print(f"{NAMES.get(r, r)} | {c['towns']} ({leads[r]}) | {c['probed']} | {c['with_host']} | {c['hosts']} | {c['walked']} | {c['pages_with_email']}")
print(f"élesen beírva (ok): {dict(ok)}")
