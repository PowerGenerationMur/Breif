# Brief

The Iraq Stock Exchange on your phone, in Arabic and English: official closing prices, your portfolio, and orders prepared for your licensed broker. A question mark beside a number opens something you can move until it makes sense.

Open it: https://brief-iq.pages.dev/ (send people https://brief-iq.pages.dev/get)  
Android app: [Brief.apk](https://brief-iq.pages.dev/Brief.apk), Android 7 or newer


## Its address on Cloudflare

`.github/workflows/site.yml` copies the app, the prices and `Brief.apk` to a free Cloudflare account after every change and every price update. `/get` is the page to send people: it shows an iPhone or an Android phone its own steps. It needs the repository secret `CLOUDFLARE_API_TOKEN` (Cloudflare Pages: Edit). The first address, on GitHub Pages, stays open and shows people the new one.

## Files

| File | What it is |
|---|---|
| `index.html`, `f/`, `icon.png` | The whole app, its fonts and its icon. `index.html` is minified |
| `site/_worker.js`, `tools/schema.sql`, `wrangler.toml` | The accounts service, its tables, and the name of its database |
| `site/_headers` | Security headers, including the policy that says where the page may load from and send to |
| `tools/test_portfolio.mjs`, `tools/smoke.mjs` | Tests: the portfolio sums, and every page opened in Chrome with the real headers |
| `data.json` | Prices. `.github/workflows/prices.yml` runs `tools/update.py` after every session and adds the new bulletin. To compare what we hold with the bulletins again, run the action by hand and tick *check* |
| `new.json` | Made on every deploy: the last three sessions alone, about 2 KB, so a phone does not download all the prices again |
| `sw.js` | Lets the site open offline |
| `Brief.apk`, `android/` | The same page inside a small Android app, and its source |
| `docs/broker-link.md` | What a broker would provide for a direct link |

### What data.json holds

- `ix`: one row a session: date, ISX60, ISX15, then the **regular market's** value, trades and companies traded, then the same three for all four markets together (regular, second, not disclosed, unlisted). The app shows the regular market's, as the Commission and the exchange report a session. Rows before 13 December 2026 came from IQWealth and have only the first six numbers.
- `day`: rose, fell and unchanged in the regular market.
- `px`: for each share, its sessions: date, close, value, shares, previous close as printed, and its market (0 regular, 1 second, 2 not disclosed). A value or share count of 0 means the bulletin did not print it: the bulletin lists only the most traded.

The first daily run after this change reads the bulletins of the sessions stored in the old form again and adds the missing figures; a close it cannot confirm changes nothing.

GitHub runs the daily update free for a public repository. To run it by hand: Actions, Daily prices, Run workflow. GitHub pauses scheduled runs after 60 days with no commits; the daily commits normally prevent that.

After changing `index.html`, raise `versionCode` in `android/AndroidManifest.xml` and build the app again with the same signing key. New prices need no new app: it downloads them itself.

## Accounts

Accounts are optional and free: a name and a password, no email and no phone number. The password never leaves the phone. Shares, orders and settings are locked on the phone and stored locked in the Cloudflare D1 database `brief-iq-users`, so nobody who opens the database can read them. The recovery code shown at sign-up is the only way back after a forgotten password; nobody can reset it.

The moment the app goes out of sight, everything of the reader's in the phone's storage is replaced by one box locked with the account's own key. Coming back within five minutes to an app that is still running goes on; anything else, and every fresh start, asks for the password. It works with or without internet.

## The About page

Tapping the name opens it. The film in it (`f/film-*.webp`) is the app recorded using itself with example holdings, and is downloaded only when someone opens that card.

## Appearance

Settings, Language and appearance: dark, light or the phone's own setting, six colours, four text sizes, the first page to open, and the parts of the overview with their order. The choices stay on the phone.

## Dictionary and winter

`f/words-*.json` holds most of the dictionary and is downloaded once, when the page is first opened. The snow, the lights and the hat on the logo end by themselves on 21 March 2027.

After every deploy `tools/site.mjs` checks that the service answers. If it prints `BAD api 503`, join the database by hand: Cloudflare, Workers & Pages, brief-iq, Settings, Bindings, add D1 with the name `DB` and the database `brief-iq-users`, then run the action again.

## Data and rights

| What | Source | Right to use it |
|---|---|---|
| Closing prices, values, rises and falls | [Iraqi Securities Commission daily bulletin](https://isc.gov.iq/reports/daily) | Published official document |
| ISX60 before 15 December 2026, dollar, gold | [IQWealth](https://iraqsm.com) open files | Their files say: free to use with attribution |

The dollar and gold are not refreshed for now: IQWealth's site refuses automated readers (HTTP 403) and lets no other site's page read its files, so neither the daily run nor the phone can fetch them. The app shows each with its date. With IQWealth's permission (for the daily run's address, or for `brief-iq.pages.dev` in their CORS header), add `python tools/fx.py` before `tools/update.py` in `prices.yml`.
| Yearly inflation and official rate | World Bank, World Development Indicators | CC BY 4.0 |
| Broker names and numbers | Commission register and the firms' own pages | Public business contacts |
| Practice market | Generated by the app | Our own |
| Alexandria and Vazirmatn fonts | Their project authors | SIL Open Font License 1.1 |

Before charging money or turning on ads, get IQWealth's written confirmation that its open files cover a commercial app: its legal page asks for permission for commercial republishing. The Iraq Stock Exchange's own site allows personal use only, so nothing is taken from it.

Brief does not execute trades, hold money or give advice. Ask a lawyer whether your plans need a licence from the Commission before earning commission on orders.

## Turning on Google ads

1. Use your own domain. Ad networks commonly refuse shared addresses such as `github.io`, and GitHub Pages is not meant for commercial sites.
2. Apply to AdSense with that domain. Put the `ads.txt` file that Google gives you at the root of the domain.
3. Widen the security policy in `site/_headers` for Google's ad addresses (script-src, img-src, frame-src and connect-src: pagead2.googlesyndication.com, googleads.g.doubleclick.net, tpc.googlesyndication.com, www.google.com), or the ads will be blocked.
4. In `index.html`, find `const ADS` and paste the publisher id and the three slot ids. The spaces are already there on the lines between sections, reading "Ads. Will be here..." and away from every buy, sell and answer button, and the Privacy page switches to its ads wording by itself.
5. For visitors from Europe and the UK, turn on Google's consent message in AdSense under Privacy and messaging.
6. The Android app never shows these web ads, because Google requires its own app setup for them: AdMob, or the WebView API for Ads.

## Brief Bot

Switched off in 8.10.0. The button is hidden, and the server's `/api/ask` answers older Android apps with one line saying it is off, without using Workers AI. The Android app in this repository needs building again (`android/build.sh`, same signing key) for it to disappear there too.
