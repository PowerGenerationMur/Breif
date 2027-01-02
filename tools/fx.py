"""Not run for now: IQWealth refuses automated readers (see the README). Adds the dollar (parallel market and the Central Bank's rate to banks) and 21-carat gold to data.json, from IQWealth's open files.
Their site sends no permission for a browser on another address to read them, so the phone cannot fetch them itself:
the daily run fetches them here instead. Anything odd changes nothing. Every figure keeps its own date."""
import datetime, json, pathlib, urllib.request

FILE = pathlib.Path(__file__).resolve().parent.parent / "data.json"


def get(url):
    r = urllib.request.Request(url, headers={"User-Agent": "Brief daily prices (github.com/PowerGenerationMur/Breif)", "Accept": "application/json"})
    with urllib.request.urlopen(r, timeout=30) as f:
        return json.loads(f.read())


def day(s):
    s = str(s or "")[:10].replace("/", "-")
    try:
        d = datetime.date.fromisoformat(s)
    except ValueError:
        return None
    return s if 0 <= (datetime.date.today() - d).days < 400 else None


d = json.loads(FILE.read_text())
mk, was = d.setdefault("mk", {}), json.dumps(d.get("mk"), sort_keys=True)
try:
    f = get("https://iraqsm.com/data/fx.json")
    p, at = (f.get("parallel") or {}), day(f.get("asOf"))
    v = float(p.get("sell") or p.get("buy") or 0)
    if 500 < v < 5000 and at and (not mk.get("usd") or at >= mk["usd"][1]):
        mk["usd"] = [round(v), at]
    o = f.get("official") or {}
    c, at = float(o.get("cbi") or 0), day(o.get("confirmed"))
    if 500 < c < 5000 and at:
        mk["cbi"] = [round(c), at]
except Exception as e:
    print("dollar: nothing changed:", repr(e)[:200])
try:
    g = get("https://iraqsm.com/data/gold.json")
    at = day(g.get("asOf"))
    k = next((x for x in g.get("gramByCarat") or [] if str(x.get("karat", x.get("carat"))) == "21"), None)
    v = float((k or {}).get("iqd") or 0)
    if 1e4 < v < 1e7 and at and (not mk.get("g21") or at >= mk["g21"][1]):
        mk["g21"] = [round(v), at]
except Exception as e:
    print("gold: nothing changed:", repr(e)[:200])
if json.dumps(mk, sort_keys=True) != was:
    FILE.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
print("dollar", mk.get("usd"), "official", mk.get("cbi"), "gold 21", mk.get("g21"))
