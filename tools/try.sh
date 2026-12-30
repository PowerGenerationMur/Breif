for u in 'https://api.worldbank.org/v2/country/IRQ/indicator/NY.GDP.MKTP.CD?format=json&mrnev=6&per_page=6' 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD'; do echo "== $u"; curl -s -m 15 -w ' [%{http_code} %{time_total}s]' "$u" | cut -c1-500; echo; done
node tools/try.mjs "" 3,4,7,8,9,10,12,13,14,15,16,20
