"""Temporary: saves the daily bulletins since 13 December 2026, to test the reader on real files."""
import pathlib, update as u
out = pathlib.Path("pdfs"); out.mkdir(exist_ok=True)
html = u.get(u.LIST).decode("utf-8", "replace").replace("\\/", "/")
for up, path in sorted({(f"{m[2]}-{m[3]}-{m[4]}", m[1]) for m in u.LINK.finditer(html)}):
    if up >= "2026-12-13":
        (out / f"{up}-{path.rsplit('/', 1)[1]}").write_bytes(u.bulletin(path))
        print("saved", up, path)
