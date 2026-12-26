"""Adds new sessions to data.json from the Iraqi Securities Commission's daily bulletins.

Every number must prove itself before it is stored:
  a price row     change % printed in the bulletin == close / previous close - 1
  a stock         the previous close must equal the close we stored for the session before, when we have it
  the index       the opening value must equal the last ISX60 close we stored
A bulletin that fails adds no prices. The session is still marked, with its index value when the second
source has it, so the next bulletin can be checked and the app never calls a two-session move a daily one.
"""
import collections, io, json, pathlib, re, sys, time, unicodedata, urllib.request

LIST = "https://isc.gov.iq/reports/daily"
TOTALS = "https://iraqsm.com/data/index.json"  # IQWealth, free to use with attribution: session totals only
FILE = pathlib.Path(__file__).resolve().parent.parent / "data.json"
KEEP = 60
NUM = re.compile(r"^-?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^-?\d+(?:\.\d+)?$")
TICK = re.compile(r"^[A-Z]{4}$")


def get(url):
    r = urllib.request.Request(url, headers={"User-Agent": "Brief daily prices (github.com/PowerGenerationMur/Breif)"})
    with urllib.request.urlopen(r, timeout=25) as f:
        return f.read()


def bulletin(url):
    """The Commission lists each file on two of its own hosts, and either can stop answering for a while."""
    path = url.split("isc.gov.iq", 1)[1]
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
                yield [w["text"].strip() for w in sorted(ws, key=lambda w: w["x0"])]


def groups(words):
    """numbers that belong to each ticker: the ones between it and the next ticker, in either direction"""
    at = [i for i, t in enumerate(words) if TICK.match(t)]
    for k, i in enumerate(at):
        left = [num(t) for t in words[(at[k - 1] + 1 if k else 0):i]]
        right = [num(t) for t in words[i + 1:(at[k + 1] if k + 1 < len(at) else len(words))]]
        yield words[i], [v for v in left[::-1] if v is not None], [v for v in right if v is not None]


def parse(rows):
    price, act = {}, collections.defaultdict(list)
    flat = []
    for ws in rows:
        flat += [v for v in map(num, ws) if v is not None]
        for y, *sides in groups(ws):
            for g in sides:
                if len(g) < 3:
                    continue
                a, b, c = g[:3]
                if a > 0 and b > 0 and a != b and abs((b / a - 1) * 100 - c) <= 0.06:
                    price[y] = (a, b)
                elif a >= 1 and 0 <= b <= 100 and 0 < c < 5000 and a > c:
                    act[y].append((a, c))
                else:
                    continue
                break
    return price, act, flat


def index(flat, last):
    """ISX60 opens where it closed; its points and percent must agree with the close"""
    s = {round(v, 2) for v in flat}
    if round(last, 2) not in s:
        return None
    ok = [c for c in s if abs(c / last - 1) < 0.12 and c != round(last, 2)
          and any(abs(abs(c - last) - abs(p)) < 0.011 for p in s) and any(abs(abs(c / last - 1) * 100 - abs(p)) < 0.011 for p in s)]
    return ok[0] if len(ok) == 1 else None


def counts(rows):
    """rose, fell and unchanged, one figure for each of the three regular markets, added up"""
    out = []
    for label in ("المرتفعة", "المنخفضة", "المستقر"):
        got = []
        for ws in rows:
            for i, t in enumerate(ws):
                u = unicodedata.normalize("NFKC", t)
                if label not in u and label not in u[::-1]:
                    continue
                m = re.search(r"\d+", u) or next((re.fullmatch(r"\d+", ws[j]) for j in (i - 1, i + 1) if 0 <= j < len(ws) and ws[j].isdigit()), None)
                if m:
                    got.append(int(m[0]))
        if len(got) < 3:
            return None
        out.append(sum(got[:3]))
    return out


def totals():
    try:
        return {str(x["date"])[:10]: x for x in json.loads(get(TOTALS))["sessions"]}
    except Exception as e:
        print("::notice::session totals not available:", e)
        return {}


def add(d, day, rows, tot, before):
    price, act, flat = parse(rows)
    if len(price) < 4 or len(act) < 6:
        return f"too few rows ({len(price)} prices, {len(act)} active)"
    follows = before == d["ses"][-1]
    opening = d["ix"][-1][1] if d["ix"][-1][0] == before else float((tot.get(before) or {}).get("isx60") or 0)
    ix = index(flat, opening) if opening else None
    if ix is None:
        return "ISX60 did not check out"
    prev, new = d["ses"][-1], {}
    for y in set(price) | set(act):
        close = price[y][1] if y in price else act[y][0][1]
        if any(abs(c - close) > 1e-9 for _, c in act[y]):
            return f"{y}: two different closes"
        h = d["px"].get(y)
        if follows and h and h[-1][0] == prev and y in price and abs(h[-1][1] - price[y][0]) > 1e-9:
            return f"{y}: previous close {price[y][0]} but we stored {h[-1][1]}"
        big = sorted({a for a, _ in act[y]})
        fit = min(((abs(a / b / close - 1), a, b) for a in big for b in big if a != b), default=(1, 0, 0))
        val, qty = fit[1:] if fit[0] < 0.25 else (0, 0)
        new[y] = [day, close, int(val), int(qty), price[y][0] if y in price else 0]
    for y, r in new.items():
        d["px"].setdefault(y, []).append(r)
        d["px"][y] = d["px"][y][-KEEP:]
    d["ses"] = (d["ses"] + [day])[-KEEP:]
    t = tot.get(day) or {}
    if abs(float(t.get("isx60") or 0) - ix) > 0.011:
        t = {}  # the two sources disagree about the session: keep the bulletin, leave the totals out
    d["ix"] = (d["ix"] + [[day, ix, t.get("isx15") or 0, round(t.get("valueIqd") or 0), t.get("trades") or 0, t.get("traded") or 0]])[-250:]
    n = counts(rows)
    if n and t and sum(n) == t.get("traded"):
        d.setdefault("day", {})[day] = n
    return ""


def main():
    d = json.loads(FILE.read_text())
    html = get(LIST).decode("utf-8", "replace")
    links = {}
    for u in re.findall(r"https?://(?:uploads\.)?isc\.gov\.iq/upload/\d{4}/\d{2}/\d{2}/\w+\.pdf", html.replace("\\/", "/")):
        links["-".join(re.search(r"/(\d{4})/(\d{2})/(\d{2})/", u).groups())] = u
    if not links:
        sys.exit("No bulletin links on the page. Its layout may have changed.")
    done, tot = 0, totals()
    days = sorted(links)
    for day in [x for x in days if x > d["ses"][-1]]:
        i = days.index(day)
        try:
            why = add(d, day, list(lines(bulletin(links[day]))), tot, days[i - 1] if i else d["ses"][-1])
        except Exception as e:
            why = f"could not be read ({e})"
        if why:
            t = tot.get(day)
            print(f"::warning::{day}: no prices added, {why}")
            if not t:
                break  # nothing to mark it with; try again next time
            d["ses"] = (d["ses"] + [day])[-KEEP:]
            d["ix"] = (d["ix"] + [[day, t["isx60"], t.get("isx15") or 0, round(t.get("valueIqd") or 0), t.get("trades") or 0, t.get("traded") or 0]])[-250:]
        else:
            print(day, "added")
        done += 1
    if done:
        FILE.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    print("sessions:", done)


if __name__ == "__main__":
    main()
