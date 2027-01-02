# Faran Games & Apps

Support and privacy pages for Faran, LLC's games and apps, served by GitHub Pages at https://faran-io.github.io/faran-apps/.

The root `index.html` is a studio hub with category filters for all 12 titles. Every title has a support page and a privacy policy. Every page carries the Faran, LLC, Charlotte, NC legal footer and the info@faran.io contact address. Every privacy policy states the same strictly anonymous counts policy, and the hub says the same about this site.

## Titles

- `ashmark/`: Ashmark's support page (the stores' Support URL).
- `ashmark/privacy/`: Ashmark's privacy policy, from `game/docs/PRIVACY.md` in `freshdrops/ashmark`. Change it there first.
- `blaster-island/`: Blaster Island's support page (the stores' Support URL).
- `blaster-island/privacy/`: Blaster Island's privacy policy, from the game's repo. Change it there first.
- `forms-of-torture/`: Forms of Torture's support page (the stores' Support URL).
- `forms-of-torture/privacy/`: Forms of Torture's privacy policy, from the game's repo. Change it there first.
- `gridluck/`: Gridluck's support page (the stores' Support URL).
- `gridluck/privacy/`: Gridluck's privacy policy, from `docs/PRIVACY.md` in the `freshdrops/gridluck` repo. Change it there first.
- `grudgewing/`: Grudgewing's support page (the stores' Support URL).
- `grudgewing/privacy/`: Grudgewing's privacy policy, generated from `docs/PRIVACY.md` in the game's repo (freshdrops/wickdeep). Change it there first.
- `wickdeep/` and `wickdeep/privacy/`: redirects to the Grudgewing pages (the game was renamed on 2026-10-10).
- `overdub/`: OVERDUB's support page (the stores' Support URL).
- `overdub/privacy/`: OVERDUB's privacy policy, from `docs/PRIVACY.md` in the `freshdrops/overdub` repo. Change it there first.
- `touchdown-dash/`: Touchdown Dash's support page (the stores' Support URL).
- `touchdown-dash/privacy/`: Touchdown Dash's privacy policy, from `docs/PRIVACY.md` in `epyc:~/src/touchdown-dash`. Change it there first.
- `zero-bars/`: Zero Bars' support page (the stores' Support URL).
- `zero-bars/privacy/`: Zero Bars' privacy policy, from `docs/PRIVACY.md` in the `freshdrops/zero-bars` repo. Change it there first.
- `letter-ride/`: Letter Ride's support page (the stores' Support URL).
- `letter-ride/privacy/`: Letter Ride's privacy policy, from `docs/PRIVACY.md` in the `freshdrops/letter-ride` repo. Change it there first.
- `quad-clash/`: Quad Clash's support page (the stores' Support URL).
- `quad-clash/privacy/`: Quad Clash's privacy policy, from the game's repo. Change it there first.
- `marble-relay/`: Marble Relay's support page (the stores' Support URL).
- `marble-relay/privacy/`: Marble Relay's privacy policy, from `docs/marbles/PRIVACY.md` in the `freshdrops/sort-sprint` repo. Change it there first.
- `picture-night/`: Picture Night's support page (the stores' Support URL).
- `picture-night/privacy/`: Picture Night's privacy policy, from `docs/PRIVACY.md` in `rog:~/src/picture-night`. Change it there first.

## Site files

- `style.css`: shared dark-slate and warm-editorial stylesheet for every page, including the counts panel on the privacy policies.
- `site.js`: local script for the category filters on the hub.
- `telemetry.js`: local module for the site's own strictly anonymous counts (see below).
- `telemetry-sdk.js`: the shared Faran telemetry SDK, vendored from `faran-telemetry/sdk/faran-telemetry.js` at commit `54298d2`. Its header lists the one local fix, the same one the games carry: `failedCurrentLevel` remembers the level that just failed, so a quit on another level is not counted as an abandon and a hidden page followed by `pagehide` counts one abandon, not two. Keep it in step with upstream and update the `SDK_SHA256` pin in `scripts/validate-telemetry.mjs` when you re-vendor.
- `favicon.svg` and `og-card.svg`: local brand assets with no external requests.
- `sitemap.xml`, `robots.txt`, `404.html` and `.nojekyll`: GitHub Pages support files.
- `scripts/validate-site.mjs`: zero-dependency Node validator for links, directories, headings, footers, sitemap XML, HTML structure and brand assets.
- `scripts/validate-telemetry.mjs`: Node tests for the counts wiring and for the published policy on every page.

## Anonymous counts

Every page loads `telemetry.js`, which sends strictly anonymous aggregate counts to Faran's own collector at `https://telemetry.faran.io/v1/events` with the shared event schema (`docs/SCHEMA.md` in `faran-telemetry`).

What is counted:

- `open`: that the site opened, with the day, the first day this browser opened it, whether this is the first open that day, and the load time.
- `screen`: one label per page (`hub`, `ashmark`, `ashmark_privacy`, `not_found`, `redirect_wickdeep` and so on).
- `feature`: which hub filter tab was used (`filter_games`, `filter_support` and so on), which support, privacy or jump link was clicked, and support email clicks.
- `frustration`: a 404 visit, errors counted by type (`typeerror`, `runtime_error`), and a burst of five quick taps in one spot.
- `session`: one per page visit, with its length. The module ends it once, so a hidden tab followed by `pagehide` counts one session, not two.

What is never sent: no account, name, email address, user ID, device or advertising ID, cookie, location, stored IP address, URL query string, form text or anything a visitor typed. `telemetry.js` only ever passes labels from its fixed lists, so `?email=` in a URL, an unknown link target or an error message cannot become a payload field. Every string in a payload is a safe slug (`^[a-z0-9_-]{1,40}$`), a UTC day or an enum from the schema.

On the device: the SDK keeps `ft_faran-apps_first_day`, `ft_faran-apps_last_open` and `ft_faran-apps_queue` in localStorage. Nothing else, and no cookies.

When it is off: on `localhost`, `127.0.0.1`, `[::1]` and `file://` pages the module writes nothing to storage, attaches no listeners and makes no request. A local check can turn it on with `window.FARAN_APPS_TELEMETRY = true`, or override any SDK option with `window.FARAN_APPS_TELEMETRY = { enabled, endpoint, fetchFn, nowFn, storage }`. `window.FaranAppsTelemetry` exposes `pending()`, `flush()`, `endSession()` and `client`.

Fail silent: offline, blocked, or before the collector is live, a send throws nothing, the queue waits on the device (at most 150 events, 20 per batch) and the page is unaffected.

CSP: GitHub Pages sends no response headers, so this repo ships no CSP and keeps zero external assets. A host that adds one must allow `connect-src 'self' https://telemetry.faran.io` (the line the games carry) and keep `script-src 'self'` for `site.js` and `telemetry.js`.

Before the counts go live: `faran-apps` needs adding to `ALLOWED_APPS` and `https://faran-io.github.io` to the CORS origins in `faran-telemetry` (`src/events.ts`). Until then the collector answers 400 for the app and the SDK drops the batch silently.

## Checks

Run the validators from the repo root:

```sh
node scripts/validate-site.mjs
node --test scripts/validate-telemetry.mjs
```

Both also run under the Node test runner together:

```sh
node --test scripts/validate-site.mjs scripts/validate-telemetry.mjs
```

Plain HTML, one stylesheet and two small local scripts: no build, no npm dependencies, no fonts or scripts from other sites, no ads and no third-party trackers. Just first-party anonymous counts.
