#!/usr/bin/env python3
"""TZ-PRIO — out/prio-towns.txt for tz-crawl.mjs: the indexed-host towns ranked by how many HR leads with an approved plan
waiting only for a proven address lie in the town or within 12 km of it (prod, read-only). HR-B kontakt-kereső 12-05."""
import json, math, collections, subprocess, os
D = os.environ.get("TZ_OUT", "/home/citoviso/rc-briefs/uj-lanc/kontakt-tz/out") + "/"  # the data lives outside the repo
def q(sql):
    return subprocess.run(["ssh", "citoprod", "cd /tmp && sudo -u citoviso psql -d citoviso -X -A -t -q -f -"], input=sql, capture_output=True, text=True, check=True).stdout.splitlines()
cen = {}
for l in q("select raw->>'city', avg(lat), avg(lng) from lead where upper(raw->>'country')='HR' and lat is not null and coalesce(raw->>'city','')<>'' group by 1 having count(*)>=3;"):
    c, a, b = l.split("|"); cen[c] = (float(a), float(b))
waiting = q("""select distinct l.raw->>'city', l.lat, l.lng from outreach_dispatch d join mock_artifact a on a.id=d.artifact_id join lead l on l.id=d.lead_id
 where a.status='approved' and d.status in ('held','queued') and upper(l.raw->>'country')='HR' and l.lat is not null
   and (coalesce(l.raw->>'email','')='' or lower(btrim(coalesce(l.raw->'contactEvidence'->>'email',''))) <> lower(btrim(l.raw->>'email')));""")
hosts = json.load(open(D + "hosts.json"))
def km(p, r):
    x = (r[1] - p[1]) * math.cos(math.radians((p[0] + r[0]) / 2)); y = r[0] - p[0]; return 111.2 * math.hypot(x, y)
score = collections.Counter()
for l in waiting:
    c, a, b = l.split("|"); p = (float(a), float(b))
    for t, hs in hosts.items():
        if hs and t in cen and (t == c or km(p, cen[t]) <= 12): score[t] += 1
open(D + "prio-towns.txt", "w").write("\n".join(t for t, _ in score.most_common()) + "\n")
print(f"prio: {len(score)} település, élen {score.most_common(5)}")
