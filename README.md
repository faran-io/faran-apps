# Faran Games & Apps

Support and privacy pages for Faran, LLC's games and apps, served by GitHub Pages at https://faran-io.github.io/faran-apps/.

The root `index.html` is a studio hub with category filters for all 12 titles. Every title has a support page and a privacy policy. Every page carries the Faran, LLC, Charlotte, NC legal footer and the info@faran.io contact address.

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

- `style.css`: shared dark-slate and warm-editorial stylesheet for every page.
- `site.js`: local script for the category filters on the hub.
- `favicon.svg` and `og-card.svg`: local brand assets with no external requests.
- `sitemap.xml`, `robots.txt`, `404.html` and `.nojekyll`: GitHub Pages support files.
- `scripts/validate-site.mjs`: zero-dependency Node validator for links, directories, headings, footers, sitemap XML, HTML structure and brand assets.

## Checks

Run the validator from the repo root:

```sh
node scripts/validate-site.mjs
```

It also runs under the Node test runner:

```sh
node --test scripts/validate-site.mjs
```

Plain HTML, one stylesheet and one small local script: no build, no npm dependencies, no fonts or scripts from other sites, no analytics.
