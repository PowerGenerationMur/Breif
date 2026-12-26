"""Replays the real bulletins over data.json with the later sessions removed, and compares the result with what is stored."""
import copy, json, sys
import update as u

full = json.loads(u.FILE.read_text())
html = u.get(u.LIST).decode("utf-8", "replace").replace("\\/", "/")
import re
links = {}
for x in re.findall(r"https?://(?:uploads\.)?isc\.gov\.iq/upload/\d{4}/\d{2}/\d{2}/\w+\.pdf", html):
    links["-".join(re.search(r"/(\d{4})/(\d{2})/(\d{2})/", x).groups())] = x
days = [x for x in sorted(links) if full['ses'][0] <= x]
print("bulletins on the page:", days)
raw = {}
for day in days:
    try:
        raw[day] = list(u.lines(u.bulletin(links[day])))
    except Exception as e:
        print(day, "unreadable", e)
bad = 0
for i, day in enumerate(full["ses"]):
    if not i or day not in raw:
        continue
    d = copy.deepcopy(full)
    prev = full["ses"][i - 1]
    d["ses"] = d["ses"][:i]
    d["ix"] = [r for r in d["ix"] if r[0] <= prev]
    d["px"] = {k: [r for r in v if r[0] <= prev] for k, v in d["px"].items()}
    why = u.add(d, day, raw[day], {}, prev)
    want = {k: next((r for r in v if r[0] == day), None) for k, v in full["px"].items()}
    want = {k: r for k, r in want.items() if r}
    got = {k: v[-1] for k, v in d["px"].items() if v and v[-1][0] == day} if not why else {}
    diff = {k: (want.get(k), got.get(k)) for k in set(want) | set(got) if want.get(k) != got.get(k)}
    ix = next(r for r in full["ix"] if r[0] == day)[1]
    print(day, why or "read", "stocks", len(got), "of", len(want), "index", d["ix"][-1][1] if not why else None, "stored", ix, "counts", u.counts(raw[day]), (full.get("day") or {}).get(day))
    for k, v in sorted(diff.items()):
        print("   ", k, "stored", v[0], "read", v[1])
    bad += bool(why)
if "--raw" in sys.argv:
    for q in ("2026-12-15", "2026-12-21", "2026-12-23"):
        print("RAW", q)
        for r in raw[q]:
            print(" ¦ ".join(r))
sys.exit(bool(bad))
