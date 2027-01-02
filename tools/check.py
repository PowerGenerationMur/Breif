"""Reads the real bulletins again for every session we hold and compares them with data.json. Changes nothing."""
import copy, json, sys
import update as u

full = json.loads(u.FILE.read_text())
html = u.get(u.LIST).decode("utf-8", "replace").replace("\\/", "/")
have, bad = {}, 0
for up, path in sorted({(f"{m[2]}-{m[3]}-{m[4]}", m[1]) for m in u.LINK.finditer(html)}):
    if up >= full["ses"][0]:
        try:
            parts = u.split(u.lines(u.bulletin(path)))
            print(up, path, "session " + parts[0][0] + f", {len(parts)} markets" if parts else "not a daily bulletin")
            if parts:
                have[parts[0][0]] = parts
        except Exception as e:
            print(up, path, "ERROR", e)
            bad += 1
for i, day in enumerate(full["ses"][1:], 1):
    if day not in have:
        print(day, "NO BULLETIN FOUND")
        bad += 1
        continue
    d = copy.deepcopy(full)
    prev = full["ses"][i - 1]
    d["ses"], d["ix"] = d["ses"][:i], [r for r in d["ix"] if r[0] <= prev]
    d["px"] = {k: h for k, v in d["px"].items() if (h := [r for r in v if r[0] <= prev])}
    try:
        u.add(d, day, have[day])
    except ValueError as e:
        print(day, "REFUSED", e)
        bad += 1
        continue
    want = {k: r for k, v in full["px"].items() for r in v if r[0] == day}
    got = {k: v[-1] for k, v in d["px"].items() if v[-1][0] == day}
    ix = next(r for r in full["ix"] if r[0] == day)
    print(day, len(got), "stocks, we hold", len(want), "| index", d["ix"][-1], ix, "|", d["day"][day], full.get("day", {}).get(day))
    for k in sorted(set(want) | set(got)):
        if (want.get(k) or [])[:6] != (got.get(k) or [])[:len((want.get(k) or [])[:6])]:
            print("   ", k, "held", want.get(k), "read", got.get(k))
sys.exit(bool(bad))
