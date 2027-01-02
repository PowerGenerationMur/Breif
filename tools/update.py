"""Adds new sessions to data.json from the Iraqi Securities Commission's daily bulletins, and from nothing else.

Every number must prove itself before it is stored:
  the session     the date is the one printed on the bulletin; weekly and other files on the page are passed over
  the index       close - opening == the points printed, and the opening == the last close we stored
  a price row     close / previous close - 1 == the change % printed
  a stock         its close is the same everywhere it appears, and its previous close is the one we stored
  the totals      the figure at the head of each market == the one at the foot of its table
A bulletin that fails adds nothing. If a session is missing, the gap is marked, so the app never calls
a two-session move a daily one.

Each bulletin holds four markets: the regular market, the second market, companies that have not disclosed,
and unlisted (OTC) companies. The session's headline figures are the regular market's alone, as the Commission
and the exchange report them; the totals of all four are kept beside them. Every price row says its market.
"""
import datetime, io, json, pathlib, re, sys, time, unicodedata, urllib.request

LIST = "https://isc.gov.iq/reports/daily"
FILE = pathlib.Path(__file__).resolve().parent.parent / "data.json"
KEEP = 60
LINK = re.compile(r"https?://(?:uploads\.)?isc\.gov\.iq(/upload/(\d{4})/(\d{2})/(\d{2})/\w+\.pdf)")
NUM = re.compile(r"^-?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^-?\d+(?:\.\d+)?$")
TICK = re.compile(r"^[A-Z]{4}$")

# The labels as the PDF gives them: letters in the order they are drawn, left to right
DATED = "خيراتب"
OPEN, CLOSE, POINTS = "حاتتفلاا", "قلاغلاا", ")هطقن(ريغتلا"
SHARES, VALUE = ["ةلوادتملا", "مهسلاا"], ["لوادتلا", "ةميق"]
TRADED, TRADES = ["ةلوادتملا", "تاكرشلا"], ["تاقفصلا"]
MOVES = ["ةعفترملا"], ["ةضفخنملا"], ["هرقتسملا"]
SUM = ["يلكلا", "عومجم"]
# which market a part of the bulletin is, from the words of its title: 0 regular, 1 second, 2 not disclosed, 3 unlisted (OTC)
KINDS = ((3, "OTC"), (2, "ةحصفملا"), (1, "يناثلا"), (0, "ماظنلا"))


def kind(title):
    t = "".join(title).replace("\u0640", "")
    for k, w in KINDS:
        if w in t:
            return k
    raise ValueError("a market the reader does not know: " + " ".join(title)[:80])


def get(url):
    r = urllib.request.Request(url, headers={"User-Agent": "Brief daily prices (github.com/PowerGenerationMur/Breif)"})
    with urllib.request.urlopen(r, timeout=25) as f:
        return f.read()


def bulletin(path):
    """The Commission lists each file on two of its own hosts, and either can stop answering for a while."""
    last = ""
    for wait in (0, 20, 60):
        time.sleep(wait)
        for host in ("https://isc.gov.iq", "https://uploads.isc.gov.iq"):
            try:
                pdf = get(host + path)
                if pdf[:5] == b"%PDF-":
                    return pdf
                last = "not a PDF"
            except OSError as e:
                last = e
    raise OSError(f"neither host sent it: {last}")


def num(t):
    t = t.replace("%", "").replace("−", "-")
    if t.endswith("-"):
        t = "-" + t[:-1]
    return float(t.replace(",", "")) if NUM.match(t) else None


def lines(pdf):
    """rows of (x, word), top to bottom and left to right"""
    import pdfplumber

    with pdfplumber.open(io.BytesIO(pdf)) as doc:
        for page in doc.pages:
            rows = []
            for w in sorted(page.extract_words(), key=lambda w: (w["top"] + w["bottom"]) / 2):
                y = (w["top"] + w["bottom"]) / 2
                if rows and abs(rows[-1][0] - y) < 3.5:
                    rows[-1][1].append(w)
                else:
                    rows.append([y, [w]])
            for _, ws in rows:
                out = []
                for w in sorted(ws, key=lambda w: w["x0"]):
                    t = unicodedata.normalize("NFKC", w["text"].strip())
                    m = re.fullmatch(r"([\d,.]+)([A-Z]{4})", t)  # a figure printed up against the symbol
                    out += [(w["x0"], m[1]), (w["x1"], m[2])] if m else [(w["x0"], t)]
                yield out


def label(row, words):
    """the number printed just left of a label"""
    ts = [t for _, t in row]
    for i in range(1, len(ts) - len(words) + 1):
        if ts[i:i + len(words)] == words:
            return num(ts[i - 1])
    return None


def first(rows, words):
    return next((v for v in (label(r, words) for r in rows) if v is not None), None)


def split(rows):
    """[(date, rows)] for each market in the file; nothing when it is not a daily bulletin"""
    out = []
    for r in rows:
        ts = [t for _, t in r]
        if DATED in ts and re.fullmatch(r"\d{4}/\d{1,2}/\d{1,2}", ts[0]):
            y, m, d = map(int, ts[0].split("/"))
            out.append((f"{y}-{m:02}-{d:02}", ts, []))
        elif out:
            out[-1][2].append(r)
    return out


def groups(row):
    """each symbol with the numbers printed between it and whatever stands left of it"""
    at = [i for i, (_, t) in enumerate(row) if TICK.match(t)]
    for i in at:
        g, j = [], i - 1
        while j >= 0 and (v := num(row[j][1])) is not None:
            g.append(v)
            j -= 1
        yield row[i][0], row[i][1], g


def market(rows):
    """one market: {symbol: [previous, close]}, {symbol: {'v': value, 'q': shares}}, closes seen, totals"""
    price, act, seen = {}, [], {}
    for r in rows:
        for x, y, g in groups(r):
            if len(g) != 3:
                continue
            a, b, c = g
            if a > 0 and b > 0 and a != b and abs((b / a - 1) * 100 - c) <= 0.06:
                price[y] = (a, b)
                seen.setdefault(y, set()).add(b)
            elif a >= 1 and 0 <= b <= 100 and 0 < c:
                act.append((x, y, a))
                seen.setdefault(y, set()).add(c)
    # two tables side by side, one by value and one by shares: value / shares must come out near the price
    col = {}
    if act:
        mid = (min(x for x, *_ in act) + max(x for x, *_ in act)) / 2
        sides = [{y: a for x, y, a in act if (x > mid) == s} for s in (False, True)]
        both = set(sides[0]) & set(sides[1])
        votes = sum(1 if abs(sides[0][y] / sides[1][y] / max(seen[y]) - 1) < abs(sides[1][y] / sides[0][y] / max(seen[y]) - 1) else -1
                    for y in both if sides[0][y] != sides[1][y])
        if votes:
            for k, s in zip("vq" if votes > 0 else "qv", sides):
                for y, a in s.items():
                    col.setdefault(y, {})[k] = a
    tot = {"q": first(rows, SHARES), "v": first(rows, VALUE), "n": first(rows, TRADES), "t": first(rows, TRADED), "m": [first(rows, w) for w in MOVES]}
    foot = [num(r[i - 1][1]) for r in rows for i in range(1, len(r) - 1) if [t for _, t in r[i:i + 2]] == SUM]
    if tot["v"] not in foot or tot["q"] not in foot:
        raise ValueError("the totals at the head and the foot of a market differ")
    return price, col, seen, tot


def index(rows):
    """[(opening, close)] for ISX60 then ISX15, each proved by the points printed under it"""
    out = []
    for r in rows:
        ts = [t for _, t in r]
        for lab, slot in ((OPEN, "o"), (CLOSE, "c"), (POINTS, "p")):
            if lab in ts and ts.index(lab) and (v := num(ts[ts.index(lab) - 1])) is not None:
                if slot == "o":
                    out.append({})
                if out:
                    out[-1].setdefault(slot, v)
        if len(out) == 2 and len(out[1]) == 3:
            break
    if len(out) != 2 or any(len(o) != 3 or abs(o["c"] - o["o"] - o["p"]) > 0.011 for o in out):
        raise ValueError("the index did not check out")
    return [(o["o"], o["c"]) for o in out]


def add(d, day, parts):
    """adds one session, or raises ValueError and leaves d as it was"""
    if len(parts) < 3 or any(p[0] != day for p in parts):
        raise ValueError("not three markets of one day")
    kinds = [kind(p[1]) for p in parts]
    if kinds[0] != 0 or kinds.count(0) != 1:
        raise ValueError("the regular market is not the first, or not alone")
    (opened, ix), (_, ix15) = index(parts[0][2])
    prev, follows = d["ses"][-1], abs(opened - d["ix"][-1][1]) < 0.011
    eve = str(datetime.date.fromisoformat(day) - datetime.timedelta(1))
    if not follows and eve <= prev:
        raise ValueError(f"opened at {opened} but we stored a close of {d['ix'][-1][1]}")
    new, val, trades, traded, main = {}, 0, 0, 0, None
    for (_, title, rows), k in zip(parts, kinds):
        price, col, seen, tot = market(rows)
        if None in (tot["v"], tot["n"]):
            raise ValueError("a total is missing")
        val, trades = val + tot["v"], trades + tot["n"]
        if k == 3:
            continue  # companies that are not listed on the exchange: in the totals of all markets only
        if tot["t"] is None or None in tot["m"] or sum(tot["m"]) != tot["t"]:
            raise ValueError("rose, fell and unchanged do not add up to the companies traded")
        traded += tot["t"]
        if k == 0:
            main = tot
        for y, cs in seen.items():
            if len(cs) > 1 or y in new:
                raise ValueError(f"{y}: two different closes")
            c, was = max(cs), price.get(y, (0,))[0]
            h = d["px"].get(y)
            if follows and was and h and h[-1][0] == prev and abs(h[-1][1] - was) > 1e-9:
                raise ValueError(f"{y}: previous close {was} but we stored {h[-1][1]}")
            new[y] = [day, c, int(col.get(y, {}).get("v", 0)), int(col.get(y, {}).get("q", 0)), was, k]
    if len(new) < 6:
        raise ValueError(f"only {len(new)} stocks")
    if not follows:
        d["ses"].append(eve)
    for y, r in new.items():
        d["px"][y] = (d["px"].get(y, []) + [r])[-KEEP:]
    d["ses"] = (d["ses"] + [day])[-KEEP:]
    # the regular market's value, trades and companies traded, then the same for all markets
    d["ix"] = (d["ix"] + [[day, ix, ix15, round(main["v"]), int(main["n"]), int(main["t"]), round(val), int(trades), int(traded)]])[-250:]
    d.setdefault("day", {})[day] = [int(m) for m in main["m"]]
    d["day"] = {k: v for k, v in d["day"].items() if k in d["ses"]}


def upgrade(d, found, trouble):
    """Sessions stored before the markets were told apart get the regular market's figures and each price its market,
    read again from their own bulletins. A stored close that the bulletin does not confirm stops it. Returns how many."""
    listed = {up for up, _ in found}
    old = [r[0] for r in d["ix"] if len(r) < 9 and r[0] >= min(listed)]
    if not old:
        return 0
    have = {}
    for up, path in found:
        if old[0] <= up <= old[-1]:
            try:
                parts = split(lines(bulletin(path)))
            except Exception as e:
                trouble.append(f"upgrade {up}: {e}")
                continue
            if parts and parts[0][0] in old:
                have[parts[0][0]] = parts
    done = 0
    for day in old:
        if day not in have:
            continue
        days = [r[0] for r in d["ix"]]
        j = days.index(day)
        if j < 1:
            continue
        prev, kept = days[j - 1], day in d["ses"]  # a session older than the prices we keep has only its index row
        t = {"ses": [x for x in d["ses"] if x <= prev] or [prev], "ix": d["ix"][:j], "px": {k: h for k, v in d["px"].items() if (h := [r for r in v if r[0] <= prev])}, "day": {}}
        try:
            add(t, day, have[day])
        except ValueError as e:
            trouble.append(f"upgrade {day}: {e}")
            continue
        got = {k: v[-1] for k, v in t["px"].items() if v[-1][0] == day} if kept else {}
        held = {k: r for k, v in d["px"].items() for r in v if r[0] == day}
        if set(got) != set(held) or any(got[k][:5] != held[k][:5] for k in got):
            trouble.append(f"upgrade {day}: the bulletin no longer gives the prices we hold, so nothing changed")
            continue
        for k, v in d["px"].items():
            for r in v:
                if r[0] == day:
                    r[5:] = [got[k][5]]
        row = next(r for r in t["ix"] if r[0] == day)
        for j, r in enumerate(d["ix"]):
            if r[0] == day:
                d["ix"][j] = row
        if kept:
            d["day"][day] = t["day"][day]
        done += 1
    return done


def main():
    d = json.loads(FILE.read_text())
    html = get(LIST).decode("utf-8", "replace").replace("\\/", "/")
    found = sorted({(f"{m[2]}-{m[3]}-{m[4]}", m[1]) for m in LINK.finditer(html)})
    if not found:
        sys.exit("::error::No bulletin links on the page. Its layout may have changed.")
    today, trouble, ready = datetime.date.today(), [], {}
    upgraded = upgrade(d, found, trouble)
    if upgraded:
        print("sessions told apart by market:", upgraded)
    for up, path in found:
        if up < d["ses"][-1]:
            continue
        try:
            parts = split(lines(bulletin(path)))
        except Exception as e:
            trouble.append(f"{up}: {e}")
            if isinstance(e, OSError) and (today - datetime.date.fromisoformat(up)).days < 4:
                break  # it may answer next time, and the sessions must go in in order
            continue
        if parts and parts[0][0] > d["ses"][-1]:
            ready[parts[0][0]] = parts
    done = 0
    for day in sorted(ready):
        try:
            add(d, day, ready[day])
            print(day, "added,", sum(h[-1][0] == day for h in d["px"].values()), "stocks")
            done += 1
        except ValueError as e:
            trouble.append(f"{day}: {e}")
    if done or upgraded:
        FILE.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    print("sessions added:", done, "| latest:", d["ses"][-1])
    if (today - datetime.date.fromisoformat(d["ses"][-1])).days > 10:
        trouble.append(f"no new session since {d['ses'][-1]}")
    for t in trouble:
        print("::error::" + t)
    sys.exit(bool(trouble))


if __name__ == "__main__":
    main()
