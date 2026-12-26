import copy, json, update as u
full = json.load(open("tools/full.json"))
def cut(day):
    d = copy.deepcopy(full); d["ses"] = [s for s in d["ses"] if s <= day]; d["ix"] = [r for r in d["ix"] if r[0] <= day]
    d["px"] = {k: h for k, v in d["px"].items() if (h := [r for r in v if r[0] <= day])}; return d
html = u.get(u.LIST).decode("utf-8", "replace").replace("\\/", "/")
P = {}
for m in u.LINK.finditer(html):
    k = f"{m[2]}-{m[3]}-{m[4]}"
    if k in ("2026-12-22", "2026-12-23") and k not in P: P[k] = u.split(u.lines(u.bulletin(m[1])))
d = cut("2026-12-20"); u.add(d, "2026-12-22", P["2026-12-22"]); print("GAP marks:", d["ses"][-3:], d["ix"][-1])
def no(name, d, day):
    a = json.dumps(d)
    try: u.add(d, day, P[day]); print("GAP", name, "ACCEPTED - WRONG")
    except ValueError as e: print("GAP", name, "refused:", e, "| untouched", json.dumps(d) == a)
d = cut("2026-12-22"); d["ix"][-1][1] += .5; no("wrong index", d, "2026-12-23")
d = cut("2026-12-22"); d["px"]["HTVM"][-1][1] += .1; no("wrong previous close", d, "2026-12-23")
d = cut("2026-12-22"); q = copy.deepcopy(P["2026-12-23"]); keep = P["2026-12-23"]
P["2026-12-23"] = q[:2]; no("missing market", d, "2026-12-23")
for r in q[0][2]:
    for i, (x, t) in enumerate(r):
        if t == "397,581,131": r[i] = (x, "397,581,132"); break
    else: continue
    break
P["2026-12-23"] = q; no("changed total", d, "2026-12-23")
