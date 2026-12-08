# Building Appartri (for Mozilla's review)

How to build an exact copy of the Firefox package submitted to addons.mozilla.org from this source tree.

## Requirements

| | Version | Install |
|---|---|---|
| Operating system | Linux x86_64 (built on Debian 13; any recent Linux, macOS also works) | — |
| Node.js | 22, at least 22.12 (packages built with 22.23) | `nvm install 22` with [nvm](https://github.com/nvm-sh/nvm), or https://nodejs.org/en/download |
| npm | 10 (comes with Node.js 22; built with 10.9) | — |
| curl, bash | any | only for the script's nvm install, when Node.js is missing |

Network access is needed once, for `npm ci` (packages from the npm registry, versions locked in `package-lock.json`).

## Build, in one command

From the root of this source tree:

```bash
bash scripts/build-for-review.sh
```

The script checks Node.js (and installs Node.js 22 with nvm if it is missing or too old), then runs the steps below.

## Build, step by step

```bash
nvm install 22 && nvm use 22   # or any Node.js 22.12+ already installed
npm ci                         # dependencies exactly as locked
npm run zip                    # wxt zip -b firefox: build + zip
```

Output:

- `.output/firefox-mv3/`: the files of the package (`manifest.json`, `background.js`, `content-scripts/`, `chunks/`, `assets/`…);
- `.output/appartri-<version>-firefox.zip`: the same files, zipped (the submitted package).

To check: unzip the submitted package into a folder and run `diff -r <that folder> .output/firefox-mv3` — no difference.

## What the build does

- [WXT](https://wxt.dev) (`wxt.config.ts`) runs [Vite](https://vite.dev): TypeScript from `src/` is transpiled, bundled and minified; nothing is obfuscated. Third-party code comes from npm: `maplibre-gl` (settings map), the Space Grotesk font (`@fontsource-variable/space-grotesk`) and WXT's own helpers (`wxt`, `@wxt-dev/storage`).
- `scripts/lib/badge-messages.mjs` (a Vite plugin) keeps only the badge texts of `src/locales/*.json` for the content scripts.
- `src/public/` is copied as is: icon and translations of the manifest.
- City data (rail network, stations, shops, noise / vibe / density maps as PNG grids) is not in the extension: it is downloaded at run time from the project's website (`website/data/v1/`, same repository) and checked against its manifest (SHA-256). The scripts that prepared it are in `scripts/` (`build-transit-network.mjs`, `build-stations*.mjs`, `build-shops.mjs`, `build-noise.mjs`, `build-vibe.mjs`, `build-density.mjs`, `build-data-manifest.mjs`), with their sources listed in `README.md` and `NOTICE.md`; they are not part of the build. `WXT_BUNDLED_DATA=1 npm run build` makes a test build with the data inside (`/data/`), used by the E2E tests.

Tests (not needed to build): `npm test` (unit), `npm run test:e2e` (Firefox, Selenium).
