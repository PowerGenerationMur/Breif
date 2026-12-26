import io, re, sys, time, urllib.request
import update as u
t0 = time.time()
say = lambda *a: print(f"{time.time()-t0:6.1f}s", *a, flush=True)
html = u.get(u.LIST).decode("utf-8", "replace").replace("\\/", "/"); say("list", len(html))
L = sorted(set(re.findall(r"https?://(?:uploads\.)?isc\.gov\.iq/upload/\d{4}/\d{2}/\d{2}/\w+\.pdf", html)))
say(len(L), L)
import pdfplumber
for x in L[-2:]:
    try:
        b = u.get(x)
    except Exception as e:
        say("download failed", x, e); continue
    say("got", x, len(b), b[:8])
    with pdfplumber.open(io.BytesIO(b)) as doc:
        say("pages", len(doc.pages))
        for p in doc.pages:
            say("objects", {k: len(v) for k, v in p.objects.items()})
            w = p.extract_words(); say("words", len(w))
