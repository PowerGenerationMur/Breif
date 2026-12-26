import re, socket, time, urllib.request
import update as u
t0 = time.time()
say = lambda *a: print(f"{time.time()-t0:6.1f}s", *a, flush=True)
html = u.get(u.LIST).decode("utf-8", "replace").replace("\\/", "/")
L = re.findall(r"https?://(?:uploads\.)?isc\.gov\.iq/upload/\d{4}/\d{2}/\d{2}/\w+\.pdf", html)
say(len(L), "on main host:", sum("//isc" in x for x in L), "newest there:", max(x[27:37] for x in L if "//isc" in x))
for h in ("isc.gov.iq", "uploads.isc.gov.iq"):
    try: say(h, sorted({a[4][0] for a in socket.getaddrinfo(h, 443)}))
    except Exception as e: say(h, e)
    for p in (443, 80):
        try:
            s = socket.create_connection((h, p), 12); s.close(); say("  port", p, "open")
        except Exception as e: say("  port", p, e)
new = [x for x in L if "/2026/12/23/" in x][:1]
for x in new + [x.replace("uploads.", "") for x in new] + [max(x for x in L if "//isc" in x)]:
    try:
        r = urllib.request.urlopen(urllib.request.Request(x, headers={"User-Agent": "Brief daily prices (github.com/PowerGenerationMur/Breif)"}), timeout=25)
        b = r.read(); say(x, r.status, r.headers.get("content-type"), len(b), b[:5])
    except Exception as e: say(x, e)
