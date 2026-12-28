"""Adds the latest Brent spot price to data.json. The U.S. Energy Information Administration publishes it, in the public domain,
some days after each trading day, so the app always shows its date. If their file does not answer, the same series is read from
DataHub's copy (public domain dedication). Anything odd changes nothing."""
import csv, datetime, io, json, pathlib, urllib.request

FILE = pathlib.Path(__file__).resolve().parent.parent / "data.json"


def get(url):
    r = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Brief daily prices; github.com/PowerGenerationMur/Breif)"})
    with urllib.request.urlopen(r, timeout=40) as f:
        return f.read()


def eia():
    import xlrd
    book = xlrd.open_workbook(file_contents=get("https://www.eia.gov/dnav/pet/hist_xls/RBRTEd.xls"))
    s = book.sheet_by_name("Data 1")
    rows = [s.row_values(i)[:2] for i in range(3, s.nrows)]
    return [(xlrd.xldate_as_datetime(d, book.datemode).date(), v) for d, v in rows if isinstance(d, float) and isinstance(v, float)]


def datahub():
    t = get("https://datahub.io/core/oil-prices/_r/-/data/brent-daily.csv").decode()
    return [(datetime.date.fromisoformat(r[0]), float(r[1])) for r in list(csv.reader(io.StringIO(t)))[1:] if len(r) > 1 and r[1]]


for source in (eia, datahub):
    try:
        day, price = max(source())
    except Exception as e:
        print(source.__name__, "did not answer:", repr(e)[:200])
        continue
    age = (datetime.date.today() - day).days
    d = json.loads(FILE.read_text())
    old = d["mk"].get("oil")
    if not (10 < price < 400 and 0 <= age < 40):
        print(source.__name__, "gave something odd:", day, price)
        continue
    if old and old[1] >= day.isoformat():
        print("Brent is up to date:", old)
        break
    d["mk"]["oil"] = [round(price, 2), day.isoformat()]
    FILE.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")))
    print("Brent", price, day, "from", source.__name__)
    break
