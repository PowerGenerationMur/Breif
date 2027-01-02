"""Prints the title words of each market in the last few daily bulletins, to see how the Commission names them."""
import update as u
html = u.get(u.LIST).decode("utf-8", "replace").replace("\\/", "/")
for up, path in sorted({(f"{m[2]}-{m[3]}-{m[4]}", m[1]) for m in u.LINK.finditer(html)})[-3:]:
    parts = u.split(u.lines(u.bulletin(path)))
    print(up, len(parts), "markets")
    for day, title, rows in parts:
        print("  ", day, "|", " ".join(title)[:300], "| rows", len(rows))
        for r in rows[:6]:
            print("       ", " ".join(t for _, t in r)[:200])
