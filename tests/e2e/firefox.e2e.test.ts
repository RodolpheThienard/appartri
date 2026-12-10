/**
 * Firefox E2E tests: loads the built extension (`npm run build`) into a headless Firefox
 * driven by Selenium/geckodriver.
 * Environment variables: FIREFOX_BIN (Firefox binary), HEADLESS=0 to watch the browser.
 *
 * Recent Firefox versions forbid WebDriver from navigating to moz-extension:// URLs
 * (`driver.get` → UnsupportedOperationError). So we reuse the settings tab the extension
 * opens on install, and reload it from the page itself.
 *
 * Portal pages: the anonymized fixtures of tests/fixtures/<site>/ are served by a local HTTP
 * server, and Firefox resolves the portal host name (www.seloger.com) to it, so the real
 * content script runs on them without touching the live site.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { Builder, By, Key, until, type WebDriver } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { Command } from 'selenium-webdriver/lib/command.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import en from '../../src/locales/en.json';
import fr from '../../src/locales/fr.json';
import { isochroneKey, parseIsochrone } from '../../src/lib/isochrone';
import { districtKey } from '../../src/lib/locate';
import { parseSettingsFile } from '../../src/lib/settings-file';
import { GECKO_ID } from '../../wxt.config';

const OUTPUT_DIR = resolve(import.meta.dirname, '../../.output');
// Forced internal UUID, so the moz-extension:// URL is known in advance.
const EXTENSION_UUID = randomUUID();
const OPTIONS_URL = `moz-extension://${EXTENSION_UUID}/options.html`;
const ADVANCED_URL = `moz-extension://${EXTENSION_UUID}/advanced.html`;
// Firefox saves downloads (settings export) here without asking.
const DOWNLOAD_DIR = mkdtempSync(resolve(tmpdir(), 'appartri-e2e-'));

/** The unpacked Firefox build (`npm run build`), checked to be the current version. */
function findFirefoxBuild(): string {
  const dir = resolve(OUTPUT_DIR, 'firefox-mv3');
  const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'));
  let built: string | undefined;
  try {
    built = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')).version;
  } catch {
    // Not built yet.
  }
  if (built !== version) throw new Error(`Firefox build ${version} not found: run \`npm run build\` first.`);
  return dir;
}

/**
 * Installs the extension temporarily from its unpacked folder. Installed from an .xpi
 * (Selenium's installAddon), Firefox cannot load content scripts ("Unable to load script").
 */
async function installFromDirectory(driver: WebDriver, dir: string): Promise<void> {
  await driver.execute(new Command('install addon').setParameter('path', dir).setParameter('temporary', true));
}

/** Finds the settings tab among the open tabs and switches to it. */
async function switchToOptionsTab(driver: WebDriver): Promise<boolean> {
  for (const handle of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(handle);
    if ((await driver.getCurrentUrl()) === OPTIONS_URL) return true;
  }
  return false;
}

async function bodyData(driver: WebDriver, name: string): Promise<string | null> {
  return driver.findElement(By.css('body')).getAttribute(`data-${name}`);
}

async function waitForMap(driver: WebDriver): Promise<string | null> {
  await driver.wait(async () => {
    try {
      return (await bodyData(driver, 'map-state')) !== null;
    } catch {
      // Page is reloading: the old <body> is gone.
      return false;
    }
  }, 30_000);
  return bodyData(driver, 'map-state');
}

/** Opens the advanced settings page (backup, tuning) in the current tab. */
async function openAdvanced(driver: WebDriver): Promise<void> {
  await driver.get(ADVANCED_URL);
  await driver.wait(async () => (await bodyData(driver, 'advanced-ready')) === '1', 10_000);
}

/** Back to the settings page in the current tab. */
async function openOptions(driver: WebDriver): Promise<void> {
  await driver.get(OPTIONS_URL);
  await waitForMap(driver);
}

/** Reloads the current settings page and waits for the new map. */
async function reloadOptions(driver: WebDriver): Promise<void> {
  // Clear the marker so the old document is not mistaken for the new one.
  await driver.executeScript('delete document.body.dataset.mapState; location.reload();');
  await waitForMap(driver);
}

/**
 * Serves the anonymized fixtures (never raw/): tests/fixtures/<site>/*.html, the site being
 * chosen from the host name the page was requested on (www.seloger.com, www.leboncoin.fr, www.bienici.com).
 */
async function startFixtureServer(): Promise<Server> {
  const dirs: Record<string, string> = {
    'www.seloger.com': resolve(import.meta.dirname, '../fixtures/seloger'),
    'www.leboncoin.fr': resolve(import.meta.dirname, '../fixtures/leboncoin'),
    'www.bienici.com': resolve(import.meta.dirname, '../fixtures/bienici'),
  };
  const server = createServer((req, res) => {
    const dir = dirs[(req.headers.host ?? '').split(':')[0]!];
    const name = (req.url ?? '/').split('?')[0]!.replace(/^\/+/, '');
    if (!dir || !/^[\w-]+\.html$/.test(name)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const html = readFileSync(resolve(dir, name));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return server;
}

/** Writes part of the profile from an extension page (the settings tab). */
async function patchStoredProfile(driver: WebDriver, patch: Record<string, unknown>): Promise<void> {
  const result = await driver.executeAsyncScript(
    `const [patch, done] = arguments;
     browser.storage.local.get('profile')
       .then((r) => browser.storage.local.set({ profile: { ...(r.profile ?? {}), ...patch } }))
       .then(() => done('ok'), (e) => done(String(e)));`,
    patch,
  );
  if (result !== 'ok') throw new Error(`could not write the profile: ${result}`);
}

/** Answers of the online sources (CORE-03), written in advance from an extension page: no live API. */
async function seedApiCache(driver: WebDriver, entries: Record<string, unknown>): Promise<void> {
  const at = Date.now();
  const cache = Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, { at, value }]));
  const result = await driver.executeAsyncScript(
    `const [cache, done] = arguments;
     browser.storage.local.get('apiCache')
       .then(({ apiCache }) => browser.storage.local.set({ apiCache: { ...apiCache, ...cache } }))
       .then(() => done('ok'), (e) => done(String(e)));`,
    cache,
  );
  if (result !== 'ok') throw new Error(`could not write the API cache: ${result}`);
}

async function readStoredProfile(driver: WebDriver): Promise<any> {
  return driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    browser.storage.local.get('profile').then((r) => done(r.profile ?? null), (e) => done({ error: String(e) }));
  `);
}

describe('Extension on Firefox', () => {
  let driver: WebDriver;
  let optionsTabOpened = false;
  let optionsHandle = '';
  let fixtures: Server;
  let fixturesBase = '';
  let leboncoinBase = '';
  let bieniciBase = '';

  beforeAll(async () => {
    const options = new firefox.Options()
      .setPreference('extensions.webextensions.uuids', JSON.stringify({ [GECKO_ID]: EXTENSION_UUID }))
      // Deterministic browser language: "auto" must resolve to English.
      .setPreference('intl.locale.requested', 'en-US')
      .setPreference('intl.accept_languages', 'en-US')
      // CI runners have no GPU: allow WebGL on the software renderer (MapLibre needs WebGL).
      .setPreference('webgl.force-enabled', true)
      .setPreference('webgl.disabled', false)
      // Portal host names resolve to the local fixture server, over plain HTTP. The geocoding
      // service resolves locally too: unreachable, so the tests never depend on the network.
      .setPreference('network.dns.localDomains', 'www.seloger.com,www.leboncoin.fr,www.bienici.com,data.geopf.fr,data.ademe.fr,georisques.gouv.fr,apicarto.ign.fr,app.dvf.etalab.gouv.fr,prim.iledefrance-mobilites.fr')
      .setPreference('dom.security.https_first', false)
      .setPreference('dom.security.https_only_mode', false)
      .setPreference('network.stricttransportsecurity.preloadlist', false)
      .setPreference('browser.download.folderList', 2)
      .setPreference('browser.download.dir', DOWNLOAD_DIR)
      .setPreference('browser.download.useDownloadDir', true)
      .setPreference('browser.download.always_ask_before_handling_new_types', false);
    if (process.env.HEADLESS !== '0') options.addArguments('-headless');
    if (process.env.FIREFOX_BIN) options.setBinary(process.env.FIREFOX_BIN);

    fixtures = await startFixtureServer();
    fixturesBase = `http://www.seloger.com:${(fixtures.address() as AddressInfo).port}`;
    leboncoinBase = `http://www.leboncoin.fr:${(fixtures.address() as AddressInfo).port}`;
    bieniciBase = `http://www.bienici.com:${(fixtures.address() as AddressInfo).port}`;

    // Recent Firefox versions refuse to drive moz-extension:// pages (privileged context)
    // unless geckodriver runs with --allow-system-access.
    const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
    driver = await new Builder()
      .forBrowser('firefox')
      .setFirefoxOptions(options)
      .setFirefoxService(service)
      .build();
    await installFromDirectory(driver, findFirefoxBuild());
    // Firefox sometimes reuses the initial blank tab: search every tab.
    optionsTabOpened = await driver
      .wait(() => switchToOptionsTab(driver), 10_000)
      .then(() => true, () => false);
    optionsHandle = await driver.getWindowHandle();
  });

  afterAll(async () => {
    await driver?.quit();
    fixtures?.close();
  });

  it('opens the settings page on install', () => {
    expect(optionsTabOpened).toBe(true);
  });

  it('asks for the city on first run, then keeps it', async () => {
    await waitForMap(driver);
    expect(await driver.findElement(By.id('city-welcome')).isDisplayed()).toBe(true);
    // Paris / Île-de-France, and the ten V2 cities, coming soon.
    expect(await driver.findElements(By.css('#welcome-cities .welcome-city'))).toHaveLength(11);
    expect(await driver.findElement(By.css('.welcome-city[data-city="lyon"]')).isEnabled()).toBe(false);
    await driver.executeScript('delete document.body.dataset.mapState;');
    await driver.findElement(By.css('.welcome-city[data-city="paris"]')).click();
    // The page reloads in the chosen city.
    await waitForMap(driver);
    expect(await bodyData(driver, 'city')).toBe('paris');
    expect(await driver.findElement(By.id('city-welcome')).isDisplayed()).toBe(false);
    expect(await driver.findElement(By.id('city-select')).getAttribute('value')).toBe('paris');
    expect((await readStoredProfile(driver))?.city).toBe('paris');
  });

  it('shows the IGN map on the settings page', async () => {
    // The tab may still be loading: wait for the map first.
    const state = await waitForMap(driver);
    expect(state, `map failed: ${await bodyData(driver, 'map-error')}`).toBe('ready');
    expect(await driver.getTitle()).toContain('Appartri');
    await driver.findElement(By.css('#map canvas.maplibregl-canvas'));
    const attribution = await driver.findElement(By.css('.maplibregl-ctrl-attrib'));
    expect(await attribution.getAttribute('textContent')).toContain('IGN');
  });

  it('remembers the map view across reloads', async () => {
    await waitForMap(driver);
    const zoomBefore = Number(await bodyData(driver, 'map-zoom'));

    await driver.findElement(By.css('.maplibregl-ctrl-zoom-in')).click();
    await driver.wait(async () => {
      const zoom = (await readStoredProfile(driver))?.mapView?.zoom;
      return typeof zoom === 'number' && zoom > zoomBefore + 0.5;
    }, 10_000);
    const saved: number = (await readStoredProfile(driver)).mapView.zoom;

    await reloadOptions(driver);
    // The reopened map starts at the saved zoom.
    expect(Number(await bodyData(driver, 'map-zoom'))).toBeCloseTo(saved, 2);
  });

  it('is in English by default and switches language live, persisted across reloads', async () => {
    const subtitle = () => driver.findElement(By.css('.subtitle')).getText();
    const select = () => driver.findElement(By.css('#language-select'));

    await waitForMap(driver);
    expect(await select().getAttribute('value')).toBe('auto');
    expect(await subtitle()).toBe(en['options.subtitle']);

    await driver.findElement(By.css('#language-select option[value="fr"]')).click();
    expect(await subtitle()).toBe(fr['options.subtitle']);
    expect(await driver.findElement(By.css('html')).getAttribute('lang')).toBe('fr');
    expect(await driver.findElement(By.css('#language-select option[value="auto"]')).getText()).toBe(
      fr['options.languageAuto'],
    );
    await driver.wait(async () => (await readStoredProfile(driver))?.language === 'fr', 10_000);

    await reloadOptions(driver);
    expect(await select().getAttribute('value')).toBe('fr');
    expect(await subtitle()).toBe(fr['options.subtitle']);
    expect(await driver.getTitle()).toBe(fr['options.pageTitle']);
  });

  describe('section menu', () => {
    const body = (name: string) => driver.findElement(By.css(`#section-${name}-body`));
    const chip = (name: string) => driver.findElement(By.css(`#section-menu .menu-chip[data-section="${name}"]`));

    it('lists every section, all open by default', async () => {
      await waitForMap(driver);
      const chips = await driver.findElements(By.css('#section-menu .menu-chip'));
      const names = await Promise.all(chips.map((c) => c.getAttribute('data-section')));
      expect(names).toEqual(['places', 'zones', 'criteria', 'shops', 'neighborhood', 'thresholds', 'placements', 'feedback']);
      for (const c of chips) expect(await c.getAttribute('aria-pressed')).toBe('true');
    });

    it('closes a section from its header and remembers it after a reload', async () => {
      await driver.findElement(By.css('#section-zones .section-toggle')).click();
      expect(await body('zones').isDisplayed()).toBe(false);
      expect(await chip('zones').getAttribute('aria-pressed')).toBe('false');
      await driver.wait(async () => {
        const ui = await driver.executeAsyncScript('const d = arguments[0]; browser.storage.local.get("ui").then((r) => d(r.ui))');
        return JSON.stringify(ui) === JSON.stringify({ collapsed: ['zones'] });
      }, 10_000);
      await reloadOptions(driver);
      await driver.wait(async () => (await chip('zones').getAttribute('aria-pressed')) === 'false', 10_000);
      expect(await body('zones').isDisplayed()).toBe(false);
      expect(await body('places').isDisplayed()).toBe(true);
    });

    it('opens and closes sections from the menu', async () => {
      await chip('zones').click();
      expect(await body('zones').isDisplayed()).toBe(true);
      await chip('feedback').click();
      expect(await body('feedback').isDisplayed()).toBe(false);
      await chip('feedback').click();
      expect(await body('feedback').isDisplayed()).toBe(true);
      // Leave every section open for the next tests.
      for (const name of ['places', 'zones', 'criteria', 'shops', 'neighborhood', 'thresholds', 'placements', 'feedback']) {
        expect(await chip(name).getAttribute('aria-pressed')).toBe('true');
      }
    });
  });

  it('shows the extension version and the feedback links', async () => {
    const version = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8')).version as string;
    expect(await driver.findElement(By.css('#app-version')).getText()).toBe(`v${version}`);
    const href = async (kind: string) => (await driver.findElement(By.css(`a[data-feedback="${kind}"]`)).getAttribute('href')) ?? '';
    expect(await href('idea')).toMatch(new RegExp(`^https://appartri\\.unimplemented\\.fr/feedback/\\?type=idea&version=${version.replaceAll('.', '\\.')}&browser=Firefox`));
    expect(await href('bug')).toContain('type=bug');
    // Share: no share sheet in Firefox on Linux → the link is copied (or shown to copy by hand).
    const share = await driver.findElement(By.css('#share-extension'));
    await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', share);
    await share.click();
    const status = await driver.wait(until.elementLocated(By.css('#share-status:not([hidden])')), 10_000);
    // The page is in French at this point of the suite (language test above).
    const expected = [en, fr].flatMap((m) => [m['options.feedback.copied'], m['options.feedback.copyThis'].replace('{url}', 'https://appartri.unimplemented.fr/')]);
    expect(expected).toContain(await status.getText());
    if (process.env.SHOT_FEEDBACK) writeFileSync(process.env.SHOT_FEEDBACK, await driver.takeScreenshot(), 'base64');
  });

  it('guides the first run: site access, a place, criteria, the portals; hidden on demand and remembered', async () => {
    await waitForMap(driver);
    const state = await bodyData(driver, 'site-permission');
    expect(['granted', 'missing']).toContain(state);
    const hidden = async (css: string) => (await driver.findElement(By.css(css)).getAttribute('hidden')) !== null;
    // Nothing set up yet: the guide is open, the access step ticked only once granted.
    expect(await bodyData(driver, 'guide')).toBe('open');
    expect(await hidden('#guide')).toBe(false);
    expect(((await driver.findElement(By.css('#guide [data-step="access"]')).getAttribute('class')) ?? '').includes('done')).toBe(state === 'granted');
    expect(await driver.findElement(By.css('#guide [data-step="place"]')).getAttribute('class')).not.toContain('done');
    expect(await driver.findElements(By.css('#guide-links a[href^="https://www."]'))).toHaveLength(3);
    if (process.env.SHOT_GUIDE) writeFileSync(process.env.SHOT_GUIDE, await driver.takeScreenshot(), 'base64');
    // The guide asks for the access itself: no banner meanwhile.
    expect(await hidden('#permission-banner')).toBe(true);
    // "Add a place" goes to the address search.
    await driver.findElement(By.css('#guide-place')).click();
    await driver.wait(async () => driver.executeScript<boolean>('return document.activeElement?.classList.contains("search-input") === true'), 5000);

    await driver.findElement(By.css('#guide-hide')).click();
    expect(await bodyData(driver, 'guide')).toBe('hidden');
    await driver.wait(async () => (await driver.executeAsyncScript<boolean>(`const done = arguments[0]; browser.storage.local.get('guideHidden').then((r) => done(r.guideHidden === true));`)) === true, 5000);
    // Closed: the banner asks for the access while it is missing.
    expect(await hidden('#permission-banner')).toBe(state === 'granted');
    await reloadOptions(driver);
    expect(await bodyData(driver, 'guide')).toBe('hidden');
    // Reopened from the Feedback section, then closed again for the next tests.
    const show = await driver.findElement(By.css('#guide-show'));
    await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', show);
    await show.click();
    expect(await bodyData(driver, 'guide')).toBe('open');
    await driver.findElement(By.css('#guide-hide')).click();
  });

  it("adds the area where all the places are reachable, and draws it", async () => {
    await patchStoredProfile(driver, {
      places: [
        { id: 'pa-work', name: 'Work', lngLat: [2.3522, 48.8566], maxDistanceKm: 3, dealBreaker: false, weight: 2 },
        { id: 'pa-school', name: 'School', lngLat: [2.3, 48.86], maxDistanceKm: 3, dealBreaker: false, weight: 2 },
      ],
      zones: [],
      mapView: { center: [2.326, 48.858], zoom: 12 },
    });
    await reloadOptions(driver);
    await waitForMap(driver);
    const toggle = await driver.findElement(By.css('#places-zone-toggle'));
    await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', toggle);
    expect(await toggle.isSelected()).toBe(false);
    await toggle.click();
    await driver.wait(async () => (await readStoredProfile(driver))?.zones?.[0]?.shape?.type === 'places', 10_000);
    await driver.wait(async () => (await bodyData(driver, 'places-area')) === 'drawn', 10_000);
    expect(await driver.findElement(By.css('#zones-list [data-shape="places"]')).getText()).toContain('(2)');
    if (process.env.SHOT_PLACES_AREA) {
      await driver.executeScript('document.querySelector("#places-zone-toggle").scrollIntoView({ block: "center" })');
      await driver.sleep(1500);
      writeFileSync(process.env.SHOT_PLACES_AREA, await driver.takeScreenshot(), 'base64');
    }
    // Unticked: the area goes.
    await driver.findElement(By.css('#places-zone-toggle')).click();
    await driver.wait(async () => ((await readStoredProfile(driver))?.zones ?? []).length === 0, 10_000);
    expect(await bodyData(driver, 'places-area')).toBe('none');
    await patchStoredProfile(driver, { places: [], zones: [] });
    await reloadOptions(driver);
  });

  it('adds a place by clicking on the map', async () => {
    await waitForMap(driver);
    expect(await driver.findElement(By.css('#mode-hint')).isDisplayed()).toBe(false);
    await driver.findElement(By.css('#add-place')).click();
    expect(await bodyData(driver, 'editor-mode')).toBe('add-place');
    expect(await driver.findElement(By.css('#mode-hint')).isDisplayed()).toBe(true);
    const canvas = await driver.findElement(By.css('#map canvas.maplibregl-canvas'));
    await canvas.click(); // center of the map
    await driver.wait(async () => (await readStoredProfile(driver))?.places?.length === 1, 10_000);
    expect(await bodyData(driver, 'editor-mode')).toBe('idle');
    expect(await driver.findElement(By.css('#mode-hint')).isDisplayed()).toBe(false);
    expect(await driver.findElements(By.css('#places-list .card'))).toHaveLength(1);
    expect(await driver.findElements(By.css('.place-marker'))).toHaveLength(1);
  });

  it('draws a wanted area on the map', async () => {
    await driver.findElement(By.css('#draw-include')).click();
    expect(await bodyData(driver, 'editor-mode')).toBe('draw');
    const canvas = await driver.findElement(By.css('#map canvas.maplibregl-canvas'));
    for (const [x, y] of [[-100, -80], [100, -80], [0, 90]] as const) {
      // A fresh action sequence each time: a reused one replays its previous clicks.
      await driver.actions({ async: true }).move({ origin: canvas, x, y }).click().perform();
    }
    await driver.findElement(By.css('#mode-finish')).click();
    await driver.wait(async () => (await readStoredProfile(driver))?.zones?.length === 1, 10_000);
    const zone = (await readStoredProfile(driver)).zones[0];
    expect(zone.kind).toBe('include');
    expect(zone.shape.type).toBe('polygon');
    expect(zone.shape.ring).toHaveLength(3);
    expect(await driver.findElements(By.css('#zones-list .card.include'))).toHaveLength(1);
  });

  describe('search (geocoding APIs answered from tests/fixtures/api)', () => {
    const api = (name: string) =>
      JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/api', name), 'utf8'));

    beforeAll(async () => {
      await driver.switchTo().window(optionsHandle);
      await waitForMap(driver);
      // Replace fetch in the settings page: no dependency on the live APIs.
      await driver.executeScript(
        `const responses = arguments[0];
         window.fetch = async (url) => {
           const href = String(url);
           const key = href.includes('iledefrance-mobilites') ? 'idfm'
             : href.includes('index=poi') ? 'poi'
             : href.includes('geocodage') ? 'address' : null;
           window.__appartriFetches = (window.__appartriFetches || 0) + 1;
           return new Response(JSON.stringify(key ? responses[key] : {}), { status: key ? 200 : 500 });
         };`,
        {
          address: api('geopf-address-rue-monge.json'),
          poi: api('geopf-poi-gare-de-lyon.json'),
          idfm: api('idfm-stops-censier.json'),
        },
      );
    });

    it('adds a place from an address search', async () => {
      const before = (await readStoredProfile(driver))?.places?.length ?? 0;
      await driver.findElement(By.css('#places-search-input')).sendKeys('20 rue monge');
      const first = await driver.wait(until.elementLocated(By.css('#places-search .search-result')), 10_000);
      expect(await driver.executeScript('return window.__appartriFetches')).toBeGreaterThan(0);
      expect(await first.getText()).toContain('20 Rue Monge');
      await first.click();
      await driver.wait(async () => (await readStoredProfile(driver))?.places?.length === before + 1, 10_000);
      const place = (await readStoredProfile(driver)).places.at(-1);
      expect(place).toMatchObject({ name: '20 Rue Monge', address: '20 Rue Monge, 75005 Paris' });
      expect(place.lngLat[0]).toBeCloseTo(2.35, 2);
      expect(await driver.findElement(By.css('#places-search-input')).getAttribute('value')).toBe('');
    });

    it('adds a radius area around a transit stop', async () => {
      const before = (await readStoredProfile(driver))?.zones?.length ?? 0;
      await driver.findElement(By.css('#zone-kind option[value="exclude"]')).click();
      const radius = await driver.findElement(By.css('#zone-radius'));
      // The UI is in French here: type the radius the French way.
      // Select the current value, then type over it (a chord and text in one sendKeys don't combine).
      await radius.sendKeys(Key.chord(Key.CONTROL, 'a'));
      await radius.sendKeys('0,8', Key.TAB);
      expect(await radius.getAttribute('value')).toBe('0,8');
      await driver.findElement(By.css('#zones-search-input')).sendKeys('censier');
      const first = await driver.wait(until.elementLocated(By.css('#zones-search .search-result')), 10_000);
      expect(await first.getText()).toContain('Censier - Daubenton');
      await first.click();
      await driver.wait(async () => (await readStoredProfile(driver))?.zones?.length === before + 1, 10_000);
      const zone = (await readStoredProfile(driver)).zones.at(-1);
      expect(zone.kind).toBe('exclude');
      expect(zone.name).toMatch(/^Censier - Daubenton \(/);
      expect(zone.shape).toMatchObject({ type: 'circle', radiusKm: 0.8 });
      expect(await driver.findElements(By.css('#zones-list .card[data-shape="circle"]'))).toHaveLength(1);
    });

    it('reports a search failure', async () => {
      await driver.executeScript('window.fetch = async () => { throw new TypeError("offline"); };');
      await driver.findElement(By.css('#places-search-input')).sendKeys('10 rue de rivoli');
      const status = await driver.wait(until.elementLocated(By.css('#places-search .search-status:not([hidden])')), 10_000);
      expect(await status.getText()).toBe(fr['search.error']); // the UI is in French since the language test
    });
  });

  describe('settings backup', () => {
    const status = () => driver.findElement(By.css('#backup-status'));

    beforeAll(async () => {
      await driver.switchTo().window(optionsHandle);
      await openAdvanced(driver);
    });

    afterAll(async () => {
      await openOptions(driver);
    });

    it('exports every user setting to a JSON file, on the advanced settings page', async () => {
      // Not on the settings page any more.
      expect(await driver.findElements(By.css('#section-menu'))).toHaveLength(0);
      const stored = await readStoredProfile(driver);
      await driver.findElement(By.css('#export-settings')).click();
      const exported = () => readdirSync(DOWNLOAD_DIR).filter((f) => /^appartri-settings-.*\.json$/.test(f));
      await driver.wait(async () => exported().length === 1, 10_000);
      const result = parseSettingsFile(readFileSync(resolve(DOWNLOAD_DIR, exported()[0]!), 'utf8'));
      if (!result.ok) throw new Error(`invalid export: ${result.error}`);
      // WebDriver may drop the last digit of a coordinate read from the browser: compare to 1e-9.
      const rounded = (value: unknown): unknown =>
        typeof value === 'number' ? Math.round(value * 1e9) / 1e9 : Array.isArray(value) ? value.map(rounded) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)])) : value;
      expect(rounded(result.profile.places)).toEqual(rounded(stored.places));
      expect(rounded(result.profile.zones)).toEqual(rounded(stored.zones));
      // The other preferences too (what the map shows, closed sections); not the caches nor the PRIM key.
      expect(Object.keys(result.extras).sort()).toEqual(['collapsedSections', 'showAmenities', 'showBuses', 'showDensity', 'showMarkets', 'showNoise', 'showStores', 'showTransit', 'showVibe']);
      expect(readFileSync(resolve(DOWNLOAD_DIR, exported()[0]!), 'utf8')).not.toMatch(/prim|isochrones|geocodeCache|listingLocations/i);
      expect(await status().getText()).toContain(exported()[0]!);
    });

    it('rejects a file that is not Appartri settings', async () => {
      const path = resolve(DOWNLOAD_DIR, 'not-settings.json');
      writeFileSync(path, '{"hello": "world"}');
      await driver.findElement(By.css('#import-file')).sendKeys(path);
      await driver.wait(async () => (await status().getAttribute('class'))?.includes('error'), 10_000);
      expect(await status().getText()).toBe(fr['options.backup.errorInvalid']); // UI still in French here
    });

    it('imports a settings file after confirmation', async () => {
      const path = resolve(DOWNLOAD_DIR, 'import.json');
      writeFileSync(
        path,
        JSON.stringify({
          app: 'appartri',
          type: 'settings',
          version: '0.5.0',
          profile: {
            language: 'en',
            places: [{ id: 'imp', name: 'Imported place', lngLat: [2.3, 48.86], maxDistanceKm: 4, dealBreaker: false, weight: 1 }],
            zones: [],
            thresholds: { green: 75, red: 35 },
          },
        }),
      );
      await driver.findElement(By.css('#import-file')).sendKeys(path);
      // Asked in the page (not a browser dialog, which Firefox lets users block).
      const question = await driver.wait(until.elementLocated(By.css('.inline-confirm')), 10_000);
      expect(await question.findElement(By.css('p')).getText()).toBe(fr['options.backup.confirm']);
      await question.findElement(By.css('[data-answer="yes"]')).click();
      await driver.wait(async () => (await readStoredProfile(driver).catch(() => null))?.places?.[0]?.name === 'Imported place', 10_000);
      await driver.wait(async () => (await bodyData(driver, 'advanced-ready').catch(() => null)) === '1', 10_000);
      const profile = await readStoredProfile(driver);
      expect(profile.places).toHaveLength(1);
      expect(profile.zones).toEqual([]);
      expect(profile.thresholds).toEqual({ green: 75, red: 35 });
      // The page reloaded in the imported language and confirms the import.
      await driver.wait(async () => (await status().getText().catch(() => '')) === en['options.backup.imported'], 10_000);
      await openOptions(driver);
      expect(await driver.findElements(By.css('#places-list .card'))).toHaveLength(1);
    });
  });

  describe('on SeLoger listing pages', () => {
    let listingHandle = '';
    const badge = () => driver.findElement(By.css('appartri-badge'));
    const waitForBadge = (color: string) =>
      driver.wait(async () => {
        const found = await driver.findElements(By.css('appartri-badge'));
        return found.length === 1 && (await found[0]!.getAttribute('data-color')) === color;
      }, 10_000);

    beforeAll(async () => {
      // Known criteria: one place 1 km from the "point" fixture (Paris 5e), no areas.
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        zones: [],
        places: [
          { id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 3, dealBreaker: false, weight: 2 },
        ],
        thresholds: { green: 70, red: 40 },
      });
      await driver.switchTo().newWindow('tab');
      listingHandle = await driver.getWindowHandle();
    });

    it('shows a green badge with the score on a listing within range', async () => {
      await driver.get(`${fixturesBase}/detail-point.html`);
      await waitForBadge('green');
      expect(await badge().getAttribute('data-score')).toBe('100');
    });

    it('shows the energy ratings recorded in the building of a listing with its address (DATA-02)', async () => {
      await driver.switchTo().window(optionsHandle);
      await seedApiCache(driver, {
        'ademe-dpe2|2.35140,48.84020': { address: '20 Rue Monge 75005 Paris', meters: 4, period: 'avant 1948', records: [['E', 35.5, 2024, 900], ['D', 60, 2023, 1300], ['E', 41, 2022, 1000]] },
      });
      await driver.switchTo().window(listingHandle);
      await driver.navigate().refresh();
      await waitForBadge('green');
      const text = () => driver.executeScript<string>('return document.querySelector("appartri-badge").shadowRoot.textContent');
      await driver.wait(async () => (await text()).includes('Energy ratings (DPE) at 20 Rue Monge 75005 Paris: 3 flats recorded, mostly E (inefficient), from D to E. Built before 1948. Yearly energy bill estimated by these DPEs: about 24 €/m²'), 10_000);
    });

    it('shows the risks known at the address when asked for on the advanced page (DATA-04)', async () => {
      await driver.switchTo().window(optionsHandle);
      await seedApiCache(driver, { 'georisques|2.35140,48.84020': [['inondation', 'high'], ['radon', 'low']] });
      // Never shown by default.
      await patchStoredProfile(driver, { advanced: { version: 5, lines: { risks: 'more' } } });
      await driver.switchTo().window(listingHandle);
      await driver.navigate().refresh();
      await waitForBadge('green');
      const text = () => driver.executeScript<string>('return document.querySelector("appartri-badge").shadowRoot.textContent');
      await driver.wait(async () => (await text()).includes('Risks at the address (Géorisques): flooding (high), radon (low).'), 10_000);
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { advanced: {} });
      await driver.switchTo().window(listingHandle);
    });

    it('shows a yellow badge when the location is only approximate', async () => {
      await driver.get(`${fixturesBase}/detail-area.html`); // Paris 15e, about 5 km away
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        places: [{ id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 10, dealBreaker: false, weight: 2 }],
      });
      await driver.switchTo().window(listingHandle);
      // The badge may already be yellow with the previous criteria: wait for the new score.
      await driver.wait(async () => (await badge().getAttribute('data-score')) === '100', 10_000);
      await waitForBadge('yellow');
    });

    it('updates the badge live when the criteria change', async () => {
      await driver.get(`${fixturesBase}/detail-point.html`);
      await waitForBadge('green');
      await driver.switchTo().window(optionsHandle);
      // Same place, now a 0.5 km deal-breaker: the listing (~1 km away) must turn red.
      await patchStoredProfile(driver, {
        places: [{ id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 0.5, dealBreaker: true, weight: 2 }],
      });
      await driver.switchTo().window(listingHandle);
      await waitForBadge('red');
    });

    it('shows no badge on pages without listing data', async () => {
      await driver.get(`${fixturesBase}/missing.html`);
      await driver.sleep(1000);
      expect(await driver.findElements(By.css('appartri-badge'))).toHaveLength(0);
    });
  });

  describe('on SeLoger search results', () => {
    const cardBadge = (id: string) => driver.findElement(By.css(`appartri-card-badge[data-listing-id="${id}"]`));

    beforeAll(async () => {
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        zones: [],
        places: [{ id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 3, dealBreaker: false, weight: 2 }],
        thresholds: { green: 70, red: 40 },
      });
      // District positions answered in advance (the background would ask the IGN geocoder).
      const at = Date.now();
      const cache = {
        [districtKey({ district: 'Gros Caillou', postalCode: '75007' })]: { point: { lngLat: [2.3018, 48.8574], level: 'district' }, at },
        [districtKey({ district: 'Mouton Duvernet', postalCode: '75014' })]: { point: { lngLat: [2.3296, 48.8312], level: 'district' }, at },
        [districtKey({ district: 'Belleville', postalCode: '75020' })]: { point: null, at },
      };
      const result = await driver.executeAsyncScript(
        'const [cache, done] = arguments; browser.storage.local.set({ geocodeCache: cache }).then(() => done("ok"), (e) => done(String(e)));',
        cache,
      );
      expect(result).toBe('ok');
      await driver.switchTo().newWindow('tab');
      await driver.get(`${fixturesBase}/list-search.html`);
      await driver.wait(async () => (await driver.findElements(By.css('appartri-card-badge'))).length === 5, 10_000);
      // Badges show up at once ("locating"), then get their verdict once the district is placed.
      await driver.wait(async () => {
        for (const id of ['TESTPOINT0001', 'TESTLIST0002', 'TESTLIST0003', 'TESTLIST0004']) {
          if ((await cardBadge(id).getAttribute('data-color')) === 'none') return false;
        }
        return true;
      }, 10_000);
    });

    it('puts a badge on every result card', async () => {
      const ids = await Promise.all(
        (await driver.findElements(By.css('appartri-card-badge'))).map((b) => b.getAttribute('data-listing-id')),
      );
      expect(ids.sort()).toEqual(['TESTLIST0002', 'TESTLIST0003', 'TESTLIST0004', 'TESTLIST0005', 'TESTPOINT0001']);
    });

    it('uses the exact position of a listing already opened', async () => {
      // detail-point.html was opened in the tests above: its point was remembered.
      expect(await cardBadge('TESTPOINT0001').getAttribute('data-color')).toBe('green');
      expect(await cardBadge('TESTPOINT0001').getAttribute('data-score')).toBe('100');
    });

    it('places other results at their district, never green', async () => {
      for (const id of ['TESTLIST0002', 'TESTLIST0004']) {
        expect(await cardBadge(id).getAttribute('data-color')).toBe('yellow');
        expect(Number(await cardBadge(id).getAttribute('data-score'))).toBeGreaterThan(0);
      }
      const text = await driver.executeScript(
        'return document.querySelector(\'appartri-card-badge[data-listing-id="TESTLIST0004"]\').shadowRoot.textContent',
      );
      expect(text).toContain(en['badge.locationDistrict']);
    });

    it('scores a result as unknown when its district cannot be located', async () => {
      expect(await cardBadge('TESTLIST0003').getAttribute('data-color')).toBe('yellow');
      expect(await cardBadge('TESTLIST0003').getAttribute('data-score')).toBe('');
    });

    it('shows a grey "locating" badge while the district cannot be geocoded yet', async () => {
      // Batignolles is not pre-located and the geocoding service is unreachable here:
      // the request fails and is retried later, the card keeps a neutral badge meanwhile.
      expect(await cardBadge('TESTLIST0005').getAttribute('data-color')).toBe('none');
      expect(await cardBadge('TESTLIST0005').getAttribute('data-score')).toBe('');
      const text = await driver.executeScript(
        'return document.querySelector(\'appartri-card-badge[data-listing-id="TESTLIST0005"]\').shadowRoot.textContent',
      );
      expect(text).toContain(en['badge.locationPending']);
    });

    it('does not re-render badges in a loop', async () => {
      const keys = async () =>
        Promise.all((await driver.findElements(By.css('appartri-card-badge'))).map((b) => b.getAttribute('data-key')));
      const before = await keys();
      await driver.sleep(1500);
      expect(await keys()).toEqual(before);
      expect(await driver.findElements(By.css('appartri-card-badge'))).toHaveLength(5);
    });

    it('updates the card badges when the criteria change', async () => {
      const listingTab = await driver.getWindowHandle();
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        places: [{ id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 0.3, dealBreaker: true, weight: 2 }],
      });
      await driver.switchTo().window(listingTab);
      await driver.wait(async () => (await cardBadge('TESTPOINT0001').getAttribute('data-color')) === 'red', 10_000);
    });
  });

  describe('on Leboncoin', () => {
    const cardBadge = (id: string) => driver.findElement(By.css(`appartri-card-badge[data-listing-id="${id}"]`));

    beforeAll(async () => {
      const options = (await driver.getAllWindowHandles()).find((h) => h === optionsHandle)!;
      await driver.switchTo().window(options);
      await patchStoredProfile(driver, {
        zones: [],
        places: [{ id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 3, dealBreaker: false, weight: 2 }],
        thresholds: { green: 70, red: 40 },
      });
      // Leboncoin gives no coordinates: districts answered in advance (the background would geocode them).
      const at = Date.now();
      const located = {
        [districtKey({ district: 'Jardin des Plantes', postalCode: '75005' })]: { point: { lngLat: [2.3555, 48.8417], level: 'district' }, at },
        [districtKey({ district: 'Notre Dame', postalCode: '78000' })]: { point: { lngLat: [2.1301, 48.8049], level: 'district' }, at },
        [districtKey({ city: 'Vincennes', postalCode: '94300' })]: { point: { lngLat: [2.4378, 48.8473], level: 'town' }, at },
      };
      const result = await driver.executeAsyncScript(
        `const [located, done] = arguments;
         browser.storage.local.get('geocodeCache')
           .then(({ geocodeCache }) => browser.storage.local.set({ geocodeCache: { ...geocodeCache, ...located } }))
           .then(() => done('ok'), (e) => done(String(e)));`,
        located,
      );
      expect(result).toBe('ok');
      await driver.switchTo().newWindow('tab');
    });

    it('puts a badge on every real-estate result, placed at its district', async () => {
      await driver.get(`${leboncoinBase}/list-search.html`);
      await driver.wait(async () => {
        const badges = await driver.findElements(By.css('appartri-card-badge'));
        if (badges.length !== 3) return false;
        for (const badge of badges) if ((await badge.getAttribute('data-color')) === 'none') return false;
        return true;
      }, 10_000);
      // Paris 5e, ~0.5 km from Work: full score but approximate, so yellow.
      expect(await cardBadge('lbc:1000000001').getAttribute('data-color')).toBe('yellow');
      expect(await cardBadge('lbc:1000000001').getAttribute('data-score')).toBe('100');
      // Versailles, ~17 km away: red.
      expect(await cardBadge('lbc:1000000002').getAttribute('data-color')).toBe('red');
      const text = await driver.executeScript(
        'return document.querySelector(\'appartri-card-badge[data-listing-id="lbc:1000000001"]\').shadowRoot.textContent',
      );
      expect(text).toContain('Jardin des Plantes, Paris, 75005');
    });

    it('leaves non-real-estate ads alone', async () => {
      expect(await driver.findElements(By.css('appartri-card-badge[data-listing-id="lbc:1000000004"]'))).toHaveLength(0);
    });

    it('scores a listing page from its district', async () => {
      await driver.get(`${leboncoinBase}/detail-district.html`);
      await driver.wait(async () => {
        const badges = await driver.findElements(By.css('appartri-badge'));
        return badges.length === 1 && (await badges[0]!.getAttribute('data-color')) === 'yellow';
      }, 10_000);
      expect(await driver.findElement(By.css('appartri-badge')).getAttribute('data-score')).toBe('100');
      const text = await driver.executeScript('return document.querySelector("appartri-badge").shadowRoot.textContent');
      expect(text).toContain(en['badge.locationDistrict']);
    });

    it('places a listing at the street its description names, near its district (GEO-02)', async () => {
      const tab = await driver.getWindowHandle();
      await driver.switchTo().window(optionsHandle);
      await seedApiCache(driver, { 'geopf-street|street|75005|rue monge': [{ lngLat: [2.3515, 48.8441], name: 'Rue Monge' }] });
      await driver.switchTo().window(tab);
      await driver.get(`${leboncoinBase}/detail-street.html`);
      const text = () => driver.executeScript<string>('return document.querySelector("appartri-badge")?.shadowRoot.textContent ?? ""');
      await driver.wait(async () => (await text()).includes('Approximate location: Rue Monge, named in the listing.'), 10_000);
      expect(await text()).not.toContain(en['badge.locationDistrict']);
      // Remembered for its result cards.
      await driver.switchTo().window(optionsHandle);
      const remembered = await driver.executeAsyncScript<any>(`const done = arguments[0]; browser.storage.local.get('listingLocations').then((r) => done(r.listingLocations));`);
      expect(remembered['lbc:1000000009']).toMatchObject({ source: 'street', label: 'Rue Monge', lngLat: [2.3515, 48.8441] });
      await driver.switchTo().window(tab);
    });
  });

  describe("on Bien'ici", () => {
    const cardBadge = (id: string) => driver.findElement(By.css(`appartri-card-badge[data-listing-id="${id}"]`));

    beforeAll(async () => {
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        zones: [],
        places: [{ id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 3, dealBreaker: false, weight: 2 }],
        thresholds: { green: 70, red: 40 },
      });
      // Bien'ici pages give no coordinates: districts answered in advance (the background would geocode them).
      const at = Date.now();
      const located = {
        [districtKey({ district: 'Jardin des Plantes', postalCode: '75005' })]: { point: { lngLat: [2.3555, 48.8417], level: 'district' }, at },
        [districtKey({ district: 'Notre-Dame', postalCode: '78000' })]: { point: { lngLat: [2.1301, 48.8049], level: 'district' }, at },
        [districtKey({ city: 'Vincennes', postalCode: '94300' })]: { point: { lngLat: [2.4378, 48.8473], level: 'town' }, at },
      };
      const result = await driver.executeAsyncScript(
        `const [located, done] = arguments;
         browser.storage.local.get('geocodeCache')
           .then(({ geocodeCache }) => browser.storage.local.set({ geocodeCache: { ...geocodeCache, ...located } }))
           .then(() => done('ok'), (e) => done(String(e)));`,
        located,
      );
      expect(result).toBe('ok');
      await driver.switchTo().newWindow('tab');
    });

    it('puts a badge on every result, placed at its district', async () => {
      await driver.get(`${bieniciBase}/list-search.html`);
      await driver.wait(async () => {
        const badges = await driver.findElements(By.css('appartri-card-badge'));
        if (badges.length !== 3) return false;
        for (const badge of badges) if ((await badge.getAttribute('data-color')) === 'none') return false;
        return true;
      }, 10_000);
      // Paris 5e, ~0.5 km from Work: full score but approximate, so yellow.
      expect(await cardBadge('bienici:test-agency-0001').getAttribute('data-color')).toBe('yellow');
      expect(await cardBadge('bienici:test-agency-0001').getAttribute('data-score')).toBe('100');
      // Versailles, ~17 km away: red.
      expect(await cardBadge('bienici:test-agency-0002').getAttribute('data-color')).toBe('red');
      const text = await driver.executeScript(
        'return document.querySelector(\'appartri-card-badge[data-listing-id="bienici:test-agency-0001"]\').shadowRoot.textContent',
      );
      expect(text).toContain('Jardin des Plantes, Paris 5e, 75005');
    });

    it('scores an open listing page from its district', async () => {
      await driver.get(`${bieniciBase}/detail-district.html`);
      await driver.wait(async () => {
        const badges = await driver.findElements(By.css('appartri-badge'));
        return badges.length === 1 && (await badges[0]!.getAttribute('data-color')) === 'yellow';
      }, 10_000);
      expect(await driver.findElement(By.css('appartri-badge')).getAttribute('data-score')).toBe('100');
      const text = await driver.executeScript('return document.querySelector("appartri-badge").shadowRoot.textContent');
      expect(text).toContain(en['badge.locationDistrict']);
    });

    it('finds the address of a listing from its energy rating: surface and consumption figure (GEO-03)', async () => {
      const tab = await driver.getWindowHandle();
      await driver.switchTo().window(optionsHandle);
      // 37.6 m², 172 kWh/m²/year, 75005, within 1 km of the Jardin des Plantes district center.
      await seedApiCache(driver, { 'ademe-dpe2|match|2.3555|48.8417|1000|37.6|172||75005': [{ address: '5 Rue Gracieuse 75005 Paris', lngLat: [2.3545, 48.843] }] });
      await driver.switchTo().window(tab);
      await driver.get(`${bieniciBase}/detail-district.html`);
      const text = () => driver.executeScript<string>('return document.querySelector("appartri-badge")?.shadowRoot.textContent ?? ""');
      await driver.wait(async () => (await text()).includes("Address found from the listing's energy rating: 5 Rue Gracieuse 75005 Paris."), 10_000);
      // An address: green is possible again.
      await driver.wait(async () => (await driver.findElement(By.css('appartri-badge')).getAttribute('data-color')) === 'green', 10_000);
    });
  });

  describe('listing criteria, travel times and listings placed by hand', () => {
    const lbcBadge = (id: string) => driver.findElement(By.css(`appartri-card-badge[data-listing-id="${id}"]`));
    const badgeText = (id: string) =>
      driver.executeScript<string>(`return document.querySelector('appartri-card-badge[data-listing-id="${id}"]').shadowRoot.textContent`);
    const WORK = { id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 3, dealBreaker: false, weight: 2 };
    let listTab = '';

    /** Clicks an element of the settings sidebar, scrolled to the middle (the section menu sticks to the top). */
    const clickInSidebar = async (element: Awaited<ReturnType<WebDriver['findElement']>>) => {
      await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', element);
      await element.click();
    };

    const setStorage = (values: Record<string, unknown>) =>
      driver.executeAsyncScript(
        `const [values, done] = arguments;
         browser.storage.local.set(values).then(() => done('ok'), (e) => done(String(e)));`,
        values,
      );

    /** Waits until the three real-estate cards of the Leboncoin fixture are scored. */
    const waitForScoredCards = () =>
      driver.wait(async () => {
        const badges = await driver.findElements(By.css('appartri-card-badge'));
        if (badges.length !== 3) return false;
        for (const badge of badges) if ((await badge.getAttribute('data-color')) === 'none') return false;
        return true;
      }, 10_000);

    beforeAll(async () => {
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { places: [], zones: [], criteria: {}, thresholds: { green: 70, red: 40 } });
      expect(await setStorage({ isochrones: {}, listingPlacements: {} })).toBe('ok');
      await reloadOptions(driver);
    });

    afterAll(async () => {
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { places: [], zones: [], criteria: {} });
      await setStorage({ isochrones: {}, listingPlacements: {} });
    });

    it('turns a listing criterion on from the settings', async () => {
      const criterion = (css: string) => driver.findElement(By.css(`[data-criterion="maxPrice"] ${css}`));
      // Five read from the listing, three checked online on the listing page (SCORE-08).
      expect(await driver.findElements(By.css('#criteria-list [data-criterion]'))).toHaveLength(8);
      await clickInSidebar(await criterion('input[type="checkbox"]'));
      const value = await criterion('[data-role="value"]');
      await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', value);
      await value.sendKeys(Key.chord(Key.CONTROL, 'a'));
      await value.sendKeys('1400', Key.TAB);
      await clickInSidebar(await criterion('.actions input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.maxPrice?.dealBreaker === true, 10_000);
      expect((await readStoredProfile(driver)).criteria).toEqual({ maxPrice: { value: 1400, dealBreaker: true, weight: 2 } });
    });

    it('turns the risks criterion on, refusing medium risks too', async () => {
      const card = (css: string) => driver.findElement(By.css(`[data-criterion="risks"] ${css}`));
      await clickInSidebar(await card('input[type="checkbox"]'));
      const refused = await card('select[data-role="value"]');
      await driver.executeScript('arguments[0].scrollIntoView({ block: "center" }); arguments[0].value = "medium"; arguments[0].dispatchEvent(new Event("change"))', refused);
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.risks?.value === 'medium', 10_000);
      expect((await readStoredProfile(driver)).criteria.risks).toEqual({ value: 'medium', dealBreaker: false, weight: 2 });
      await clickInSidebar(await card('input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.risks === undefined, 10_000);
    });

    it('scores listings on criteria alone, without locating them', async () => {
      await driver.switchTo().newWindow('tab');
      listTab = await driver.getWindowHandle();
      await driver.get(`${leboncoinBase}/list-search.html`);
      await waitForScoredCards();
      // 1 500 € > 1 400 € (deal-breaker) → red; 1 250 € → green: no position needed, so no approximation.
      expect(await lbcBadge('lbc:1000000001').getAttribute('data-color')).toBe('red');
      expect(await lbcBadge('lbc:1000000002').getAttribute('data-color')).toBe('green');
      expect(await badgeText('lbc:1000000002')).toContain('Price 1,250 € (max 1,400 €)');
    });

    it('measures a place by walking time, with its isochrone', async () => {
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { places: [WORK], criteria: {} });
      await reloadOptions(driver);
      const measure = await driver.findElement(By.css('#places-list .card select.measure'));
      await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', measure);
      await measure.findElement(By.css('option[value="walk"]')).click();
      await driver.wait(async () => (await readStoredProfile(driver))?.places?.[0]?.travel?.mode === 'walk', 10_000);
      expect((await readStoredProfile(driver)).places[0].travel).toEqual({ mode: 'walk', minutes: 15 });
      // The isochrone service is unreachable in the tests: said so, straight line meanwhile.
      await driver.wait(
        async () => (await driver.findElement(By.css('[data-isochrone-status]')).getAttribute('data-state')) === 'failed',
        10_000,
      );

      // The isochrone as the service would answer it (saved real response).
      const rings = parseIsochrone(JSON.parse(readFileSync(resolve(import.meta.dirname, '../fixtures/api/isochrone-pedestrian-15min.json'), 'utf8')))!;
      const key = isochroneKey({ lngLat: WORK.lngLat as [number, number], travel: { mode: 'walk', minutes: 15 } });
      expect(await setStorage({ isochrones: { work: { key, rings, at: Date.now() } } })).toBe('ok');
      await reloadOptions(driver);
      await driver.wait(async () => (await bodyData(driver, 'isochrones')) === '1', 10_000);
      expect(await driver.findElement(By.css('[data-isochrone-status]')).getAttribute('data-state')).toBe('ready');

      await driver.switchTo().window(listTab);
      await driver.wait(async () => (await badgeText('lbc:1000000001')).includes('under 15 min on foot'), 10_000);
      // Jardin des Plantes is within 15 minutes' walk: full score, yellow as the position is the district's.
      expect(await lbcBadge('lbc:1000000001').getAttribute('data-score')).toBe('100');
      expect(await lbcBadge('lbc:1000000001').getAttribute('data-color')).toBe('yellow');
      // Versailles is not.
      expect(await lbcBadge('lbc:1000000002').getAttribute('data-color')).toBe('red');
      expect(await badgeText('lbc:1000000002')).toContain('over 15 min on foot');
    });

    it('measures a place by public transport time: rail network estimate, PRIM key optional', async () => {
      // Each step waits with room to spare (it failed now and then on CI, Firefox ESR) and, if it
      // times out, says which step and what it saw last.
      const waitFor = async <T>(step: string, read: () => Promise<T>, ok: (value: T) => boolean, timeout = 20_000) => {
        let last: T | string = 'nothing read';
        try {
          await driver.wait(async () => {
            last = await read();
            return ok(last);
          }, timeout);
        } catch (error) {
          throw new Error(`${step}: last seen ${JSON.stringify(last)} (${String(error)})`);
        }
      };
      await driver.switchTo().window(optionsHandle);
      const measure = await driver.findElement(By.css('#places-list .card select.measure'));
      await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', measure);
      await measure.findElement(By.css('option[value="transit"]')).click();
      await waitFor('travel mode saved', async () => (await readStoredProfile(driver))?.places?.[0]?.travel, (travel) => travel?.mode === 'transit');
      // No key: estimated in the extension from the rail network it ships.
      const state = async () => (await driver.findElement(By.css('[data-isochrone-status]')).getAttribute('data-state')) ?? '';
      await waitFor('estimate shown', state, (value) => value === 'estimated');
      const storedIsochrone = () =>
        driver.executeAsyncScript(`
          const done = arguments[arguments.length - 1];
          browser.storage.local.get('isochrones').then((r) => done(r.isochrones?.work ?? null), () => done(null));
        `) as Promise<{ estimate?: boolean; discs?: unknown[] } | null>;
      const estimate = await storedIsochrone();
      expect(estimate?.estimate).toBe(true);
      expect(estimate?.discs?.length).toBeGreaterThan(5);

      await driver.switchTo().window(listTab);
      // Jardin des Plantes is reachable in 15 minutes, Versailles is not.
      await waitFor('badge scored by transit', () => badgeText('lbc:1000000001'), (text) => text.includes('under 15 min by public transport'));
      expect(await badgeText('lbc:1000000002')).toContain('over 15 min by public transport');

      // A PRIM key: saved locally, tried; PRIM is unreachable in the tests, so the estimate stays.
      await driver.switchTo().window(optionsHandle);
      const keyInput = await driver.findElement(By.css('#places-list input.prim-key'));
      await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', keyInput);
      await keyInput.sendKeys('test-key', Key.TAB);
      await waitFor(
        'PRIM key saved',
        () =>
          driver.executeAsyncScript(`
            const done = arguments[arguments.length - 1];
            browser.storage.local.get('primApiKey').then((r) => done(r.primApiKey ?? null), () => done(null));
          `),
        (stored) => stored === 'test-key',
      );
      await waitFor('estimate kept after the PRIM try', state, (value) => value === 'estimated');
      expect((await storedIsochrone())?.estimate).toBe(true);
      // The key is not part of the profile (nor of backups).
      expect(JSON.stringify(await readStoredProfile(driver))).not.toContain('test-key');

      expect(await setStorage({ primApiKey: '' })).toBe('ok');
      await driver.switchTo().window(listTab);
    });

    it('checks for a grocery store within walking distance, from the store list it ships', async () => {
      await driver.switchTo().window(optionsHandle);
      const card = (css: string) => driver.findElement(By.css(`[data-criterion="supermarket"] ${css}`));
      await clickInSidebar(await card('input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.supermarket !== undefined, 10_000);
      expect((await readStoredProfile(driver)).criteria.supermarket).toEqual({
        value: { minutes: 10, size: 'supermarket', prices: ['discount', 'low', 'mid', 'high'] },
        dealBreaker: false,
        weight: 2,
      });
      // Hard-discount only.
      for (const level of ['low', 'mid', 'high']) await clickInSidebar(await card(`input[data-price="${level}"]`));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.supermarket?.value?.prices?.join() === 'discount', 10_000);

      await driver.switchTo().window(listTab);
      // Jardin des Plantes (Paris 5e): a hard-discount supermarket within 20 minutes' walk.
      await driver.wait(async () => /\(supermarket, hard-discount\): \d+ min on foot/.test(await badgeText('lbc:1000000001')), 10_000);

      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { criteria: {} });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => !/\(supermarket, hard-discount\)/.test(await badgeText('lbc:1000000001')), 10_000);
    });

    it('checks for food shops within walking distance, one line per kind', async () => {
      await driver.switchTo().window(optionsHandle);
      const card = (css: string) => driver.findElement(By.css(`[data-criterion="shops"] ${css}`));
      await clickInSidebar(await card('input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.shops !== undefined, 10_000);
      expect((await readStoredProfile(driver)).criteria.shops).toEqual({ value: { minutes: 10, kinds: ['bakery'] }, dealBreaker: false, weight: 2 });
      await clickInSidebar(await card('input[data-shop="butcher"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.shops?.value?.kinds?.join() === 'bakery,butcher', 10_000);

      await driver.switchTo().window(listTab);
      // Jardin des Plantes (Paris 5e): a bakery and a butcher within 20 minutes' walk.
      await driver.wait(async () => {
        const text = await badgeText('lbc:1000000001');
        return /\(bakery\): \d+ min on foot/.test(text) && /butcher/.test(text);
      }, 10_000);

      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { criteria: {} });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => !/\(bakery\): \d+ min on foot/.test(await badgeText('lbc:1000000001')), 10_000);
    });

    it('checks for a metro, RER or tram station of the lines picked, by checkboxes', async () => {
      await driver.switchTo().window(optionsHandle);
      const card = (css: string) => driver.findElement(By.css(`[data-criterion="stations"] ${css}`));
      await clickInSidebar(await card('input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.stations !== undefined, 10_000);
      expect((await readStoredProfile(driver)).criteria.stations).toEqual({ value: { minutes: 8, lines: ['m1', 'm14', 'rer-a'] }, dealBreaker: false, weight: 2 });
      // Every line has its box, metro, RER and tram apart.
      expect(await driver.findElements(By.css('[data-criterion="stations"] input[data-line]'))).toHaveLength(36);
      await clickInSidebar(await card('input[data-line="m7"]'));
      await clickInSidebar(await card('input[data-line="m1"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.stations?.value?.lines?.join() === 'm7,m14,rer-a', 10_000);
      if (process.env.SHOT_STATIONS) {
        await driver.executeScript('document.querySelector(\'[data-criterion="stations"]\').scrollIntoView({ block: "start" })');
        await driver.sleep(800);
        writeFileSync(process.env.SHOT_STATIONS, await driver.takeScreenshot(), 'base64');
      }

      await driver.switchTo().window(listTab);
      // Jardin des Plantes (Paris 5e): line 7 (Censier - Daubenton, Jussieu…) within 8 minutes' walk,
      // shown with the line's logo in its official color.
      const stationLine = () =>
        driver.executeScript<{ logos: string[]; color: string; text: string } | null>(`
          const li = [...document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000001"]').shadowRoot.querySelectorAll('li')].find((l) => l.querySelector('.line-logos'));
          if (!li) return null;
          const logos = [...li.querySelectorAll('.line-logo')];
          return { logos: logos.map((l) => l.textContent), color: getComputedStyle(logos[0]).backgroundColor, text: li.textContent };`);
      await driver.wait(async () => (await stationLine())?.logos.join() === '7', 10_000);
      expect((await stationLine())!.color).toBe('rgb(255, 130, 180)');
      expect((await stationLine())!.text).toMatch(/^7 [^:]+: \d+ min on foot \(max 8\)$/);
      if (process.env.SHOT_STATION_BADGE) {
        const badge = await driver.executeScript<unknown>(`return document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000001"]').shadowRoot.querySelector('.badge')`);
        await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', badge);
        await driver.actions().move({ origin: badge as never }).perform();
        await driver.sleep(500);
        writeFileSync(process.env.SHOT_STATION_BADGE, await driver.takeScreenshot(), 'base64');
      }

      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { criteria: {} });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => (await stationLine()) === null, 10_000);
    });

    it('shows the metro, RER and tram lines on the map, the lines picked standing out', async () => {
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        criteria: { stations: { value: { minutes: 8, lines: ['m14', 'rer-a'] }, dealBreaker: false, weight: 2 } },
        mapView: { center: [2.345, 48.858], zoom: 12.3 },
      });
      await reloadOptions(driver);
      await waitForMap(driver);
      expect(await bodyData(driver, 'transit-shown')).toBe('0');
      await clickInSidebar(await driver.findElement(By.css('#show-transit')));
      await driver.wait(async () => (await bodyData(driver, 'transit-shown')) === '1', 15_000);
      expect(await bodyData(driver, 'transit-picked')).toBe('m14 rer-a');
      // Remembered.
      await driver.wait(async () => (await driver.executeAsyncScript<boolean>(`const done = arguments[0]; browser.storage.local.get('showTransit').then((r) => done(r.showTransit === true));`)) === true, 5000);
      if (process.env.SHOT_TRANSIT) {
        await driver.sleep(2500);
        writeFileSync(process.env.SHOT_TRANSIT, await driver.takeScreenshot(), 'base64');
      }
      await clickInSidebar(await driver.findElement(By.css('#show-transit')));
      await driver.wait(async () => (await bodyData(driver, 'transit-shown')) === '0', 10_000);
      await patchStoredProfile(driver, { criteria: {} });
      await reloadOptions(driver);
    });

    it('checks for parks, health and activities within walking distance, parks measured to their edge', async () => {
      await driver.switchTo().window(optionsHandle);
      const card = (css: string) => driver.findElement(By.css(`[data-criterion="amenities"] ${css}`));
      await clickInSidebar(await card('input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.amenities !== undefined, 10_000);
      expect((await readStoredProfile(driver)).criteria.amenities).toEqual({ value: { minutes: 10, kinds: ['park'] }, dealBreaker: false, weight: 2 });
      await clickInSidebar(await card('input[data-amenity="pharmacy"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.amenities?.value?.kinds?.join() === 'park,pharmacy', 10_000);

      await driver.switchTo().window(listTab);
      // Jardin des Plantes (Paris 5e): a park and a pharmacy within 20 minutes' walk.
      await driver.wait(async () => {
        const text = await badgeText('lbc:1000000001');
        return /\(park\): \d+ min on foot/.test(text) && /\(pharmacy\)/.test(text);
      }, 10_000);

      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, { criteria: {} });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => !/\(park\): \d+ min on foot/.test(await badgeText('lbc:1000000001')), 10_000);
    });

    it('checks road, rail and air noise, day and night, from the noise maps it ships, and draws them on the map', async () => {
      await driver.switchTo().window(optionsHandle);
      const card = (css: string) => driver.findElement(By.css(`[data-criterion="noise"] ${css}`));
      await clickInSidebar(await card('input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.noise !== undefined, 10_000);
      expect((await readStoredProfile(driver)).criteria.noise).toEqual({ value: 65, dealBreaker: false, weight: 2 });

      await driver.switchTo().window(listTab);
      // Jardin des Plantes (Paris 5e): Grand Paris maps, day and night; Versailles: the Île-de-France maps.
      await driver.wait(async () => /Noise (below 55|\d\d–\d\d) dB.*, at night (below 50|\d\d–\d\d) dB/.test(await badgeText('lbc:1000000001')), 10_000);
      // Versailles: the Île-de-France maps are loaded only now (outside the Grand Paris ones).
      await driver.wait(async () => /Noise (below 55|\d\d–\d\d) dB/.test(await badgeText('lbc:1000000002')), 10_000);
      expect(await badgeText('lbc:1000000002')).not.toContain('no map here');

      // The gradient map, shown on demand.
      await driver.switchTo().window(optionsHandle);
      await clickInSidebar(await driver.findElement(By.css('#show-noise')));
      await driver.wait(async () => (await bodyData(driver, 'noise-shown')) === '1', 10_000);
      if (process.env.SHOT_NOISE) {
        await driver.executeScript('document.querySelector("#section-neighborhood").scrollIntoView()');
        await driver.sleep(1500);
        writeFileSync(process.env.SHOT_NOISE, await driver.takeScreenshot(), 'base64');
      }
      await clickInSidebar(await driver.findElement(By.css('#show-noise')));
      await driver.wait(async () => (await bodyData(driver, 'noise-shown')) === '0', 10_000);

      await patchStoredProfile(driver, { criteria: {} });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => !/Noise (below|\d)/.test(await badgeText('lbc:1000000001')), 10_000);
    });

    it('checks the neighborhood vibe from the vibe map it ships, and draws it on the map', async () => {
      await driver.switchTo().window(optionsHandle);
      const card = (css: string) => driver.findElement(By.css(`[data-criterion="vibe"] ${css}`));
      await clickInSidebar(await card('input[type="checkbox"]'));
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.vibe !== undefined, 10_000);
      expect((await readStoredProfile(driver)).criteria.vibe).toEqual({ value: 'calm', dealBreaker: false, weight: 2 });
      await driver.executeScript(
        `const select = document.querySelector('[data-criterion="vibe"] select[data-role="value"]');
         select.value = 'lively';
         select.dispatchEvent(new Event('change'));`,
      );
      await driver.wait(async () => (await readStoredProfile(driver))?.criteria?.vibe?.value === 'lively', 10_000);

      await driver.switchTo().window(listTab);
      // Jardin des Plantes (Paris 5e) and Versailles are both in Île-de-France.
      const counts = /(Calm|Balanced|Lively) neighborhood: (no bar|1 bar|\d+\+? bars), .* within 200 m/;
      await driver.wait(async () => counts.test(await badgeText('lbc:1000000001')), 10_000);
      await driver.wait(async () => counts.test(await badgeText('lbc:1000000002')), 10_000);

      // The gradient map, shown on demand.
      await driver.switchTo().window(optionsHandle);
      await clickInSidebar(await driver.findElement(By.css('#show-vibe')));
      await driver.wait(async () => (await bodyData(driver, 'vibe-shown')) === '1', 10_000);
      if (process.env.SHOT_VIBE) {
        await driver.executeScript('document.querySelector("#section-neighborhood").scrollIntoView()');
        await driver.sleep(1500);
        writeFileSync(process.env.SHOT_VIBE, await driver.takeScreenshot(), 'base64');
      }
      await clickInSidebar(await driver.findElement(By.css('#show-vibe')));
      await driver.wait(async () => (await bodyData(driver, 'vibe-shown')) === '0', 10_000);

      await patchStoredProfile(driver, { criteria: {} });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => !(await badgeText('lbc:1000000001')).includes('neighborhood:'), 10_000);
    });

    it('tells the population density in the badge, and draws it on the map', async () => {
      await driver.switchTo().window(optionsHandle);
      // A criterion that needs the listing position (density is shown wherever it is known), and the
      // density line shown (never by default).
      await patchStoredProfile(driver, { criteria: { noise: { value: 75, dealBreaker: false, weight: 2 } }, advanced: { version: 4, lines: { density: 'main' } } });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
      // Information only: the Jardin des Plantes (Paris 5e) is in Île-de-France.
      await driver.wait(async () => /Population density [\d,]+ inhab\.\/km² \(\w[\w ]*\)/.test(await badgeText('lbc:1000000001')), 20_000);

      await driver.switchTo().window(optionsHandle);
      await clickInSidebar(await driver.findElement(By.css('#show-density')));
      await driver.wait(async () => (await bodyData(driver, 'density-shown')) === '1', 10_000);
      if (process.env.SHOT_DENSITY) {
        await driver.executeScript('document.querySelector("#section-neighborhood").scrollIntoView()');
        await driver.sleep(1500);
        writeFileSync(process.env.SHOT_DENSITY, await driver.takeScreenshot(), 'base64');
      }
      await clickInSidebar(await driver.findElement(By.css('#show-density')));
      await driver.wait(async () => (await bodyData(driver, 'density-shown')) === '0', 10_000);
      await patchStoredProfile(driver, { criteria: {}, advanced: {} });
      await reloadOptions(driver);
      await driver.switchTo().window(listTab);
    });

    it('shows only one section on the map while it is checked', async () => {
      await driver.switchTo().window(optionsHandle);
      const markerHidden = () =>
        driver.executeScript<boolean>('const m = document.querySelector(".place-marker"); return !!m && getComputedStyle(m).visibility === "hidden";');
      expect(await markerHidden()).toBe(false);
      await clickInSidebar(await driver.findElement(By.css('input[data-focus="zones"]')));
      await driver.wait(async () => (await bodyData(driver, 'map-focus')) === 'zones', 10_000);
      expect(await markerHidden()).toBe(true);
      // One at a time.
      await clickInSidebar(await driver.findElement(By.css('input[data-focus="places"]')));
      await driver.wait(async () => (await bodyData(driver, 'map-focus')) === 'places', 10_000);
      expect(await driver.findElement(By.css('input[data-focus="zones"]')).isSelected()).toBe(false);
      expect(await markerHidden()).toBe(false);
      await clickInSidebar(await driver.findElement(By.css('input[data-focus="places"]')));
      await driver.wait(async () => (await bodyData(driver, 'map-focus')) === null, 10_000);
      await driver.switchTo().window(listTab);
    });

    it('shows shops, markets and activities on the map with their own checkboxes, remembered', async () => {
      await driver.switchTo().window(optionsHandle);
      // Off by default (thousands of points slow the map down): turned on one by one.
      expect(await driver.findElement(By.id('show-stores')).isSelected()).toBe(false);
      for (const id of ['show-stores', 'show-markets', 'show-amenities']) await clickInSidebar(await driver.findElement(By.id(id)));
      await driver.wait(async () => (await bodyData(driver, 'map-layers')) === 'shops markets amenities', 15_000);
      await clickInSidebar(await driver.findElement(By.id('show-markets')));
      await driver.wait(async () => (await bodyData(driver, 'map-layers')) === 'shops amenities', 10_000);
      expect(await driver.findElement(By.css('#stores-legend [data-layer="markets"]')).getAttribute('class')).toContain('off');
      // Remembered: saved apart from the profile.
      const stored = () =>
        driver.executeAsyncScript<unknown>(`const done = arguments[arguments.length - 1]; browser.storage.local.get('showMarkets').then((r) => done(r.showMarkets ?? null));`);
      await driver.wait(async () => (await stored()) === false, 10_000);
      expect(await driver.findElement(By.id('show-stores')).isSelected()).toBe(true);
      await clickInSidebar(await driver.findElement(By.id('show-markets')));
      await driver.wait(async () => (await bodyData(driver, 'map-layers')) === 'shops markets amenities', 10_000);
      expect(await stored()).toBe(true);
      await driver.switchTo().window(listTab);
    });

    it('tunes the scoring and the badge lines on the advanced settings page, and resets them', async () => {
      // Lines of a card badge: shown, and folded away until "Show all".
      const lines = (id: string) =>
        driver.executeScript<{ shown: string; folded: string; toggle: string }>(
          `const root = document.querySelector('appartri-card-badge[data-listing-id="${id}"]').shadowRoot;
           const text = (css) => [...root.querySelectorAll(css)].map((li) => li.textContent).join(' | ');
           return { shown: text('.details li:not(.more):not(.toggle)'), folded: text('.details li.more'), toggle: text('.details li.toggle') };`,
        );
      // A place is set: listings are located. By default the density is never shown; its position
      // details are behind "Show all".
      await driver.wait(async () => /district|Estimated from/.test((await lines('lbc:1000000001')).folded), 20_000);
      expect(JSON.stringify(await lines('lbc:1000000001'))).not.toContain('Population density');
      // The shops around too (information), with their walking times.
      await driver.wait(async () => /Shops on foot: .*bakery \d+ min/.test((await lines('lbc:1000000001')).folded), 10_000);
      expect((await lines('lbc:1000000001')).shown).not.toContain('Shops on foot');
      // Markets on a line of their own, also behind "Show all".
      await driver.wait(async () => /Nearest market: .*\d+ min on foot/.test((await lines('lbc:1000000001')).folded), 10_000);
      expect((await lines('lbc:1000000001')).folded).not.toMatch(/Shops on foot: [^|]*market/);
      // Parks, health, sport and culture too, also behind "Show all".
      await driver.wait(async () => /Around on foot: .*\d+ min/.test((await lines('lbc:1000000001')).folded), 10_000);
      expect((await lines('lbc:1000000001')).toggle).toMatch(/Show all \(\d+ more\)/);
      // Really hidden in Firefox until "Show all" (kept on this badge), then hidden again.
      const foldedShown = () =>
        driver.executeScript<boolean>(
          `const li = document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000001"]').shadowRoot.querySelector('.details li.more');
           return getComputedStyle(li).display !== 'none';`,
        );
      const unfold = () =>
        driver.executeScript(`document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000001"]').shadowRoot.querySelector('.unfold').click();`);
      expect(await foldedShown()).toBe(false);
      await unfold();
      expect(await foldedShown()).toBe(true);
      await unfold();
      expect(await foldedShown()).toBe(false);

      await driver.switchTo().window(optionsHandle);
      await driver.findElement(By.css('#open-advanced')).click();
      await driver.wait(async () => (await bodyData(driver, 'advanced-ready')) === '1', 10_000);
      expect(await driver.findElement(By.css('.banner.warning')).getText()).toMatch(/Careful|Attention/);
      // How the 100 points are shared: one row per place or criterion.
      expect(await driver.findElement(By.css('#weight-shares')).getText()).toMatch(/\d+ \/ 100/);
      const display = (line: string) => driver.findElement(By.css(`select[data-line="${line}"]`)).getAttribute('value');
      const choose = (line: string, value: string) =>
        driver.executeScript(
          `const select = document.querySelector('select[data-line="${line}"]'); select.value = '${value}'; select.dispatchEvent(new Event('change'));`,
        );
      for (const line of ['location', 'noise', 'vibe']) expect(await display(line)).toBe('more');
      expect(await display('density')).toBe('never');
      expect(await display('places')).toBe('main');

      // Density behind "Show all", then never again.
      await choose('density', 'more');
      await driver.wait(async () => (await readStoredProfile(driver))?.advanced?.lines?.density === 'more', 10_000);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => (await lines('lbc:1000000001')).folded.includes('Population density'), 10_000);
      await driver.switchTo().window(optionsHandle);
      await choose('density', 'never');
      await driver.wait(async () => (await readStoredProfile(driver))?.advanced?.lines?.density === 'never', 10_000);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => !JSON.stringify(await lines('lbc:1000000001')).includes('Population density'), 10_000);
      await driver.switchTo().window(optionsHandle);

      const high = await driver.findElement(By.css('#weight-3'));
      await high.clear();
      await high.sendKeys('10', Key.TAB);
      await driver.wait(async () => (await readStoredProfile(driver))?.advanced?.weights?.[2] === 10, 10_000);
      await choose('density', 'main');
      await driver.wait(async () => (await readStoredProfile(driver))?.advanced?.lines?.density === 'main', 10_000);
      if (process.env.SHOT_ADVANCED) writeFileSync(process.env.SHOT_ADVANCED, await driver.takeScreenshot(), 'base64');

      await driver.switchTo().window(listTab);
      await driver.wait(async () => (await lines('lbc:1000000001')).shown.includes('Population density'), 10_000);

      await driver.switchTo().window(optionsHandle);
      // Asked in the page: "Cancel" keeps the settings, "Confirm" resets them.
      await driver.findElement(By.css('#reset-advanced')).click();
      await (await driver.wait(until.elementLocated(By.css('.inline-confirm [data-answer="no"]')), 5_000)).click();
      expect(await driver.findElements(By.css('.inline-confirm'))).toHaveLength(0);
      expect((await readStoredProfile(driver)).advanced.weights[2]).toBe(10);
      await driver.findElement(By.css('#reset-advanced')).click();
      await (await driver.wait(until.elementLocated(By.css('.inline-confirm [data-answer="yes"]')), 5_000)).click();
      await driver.wait(async () => (await readStoredProfile(driver))?.advanced?.lines?.density === 'never', 10_000);
      expect((await readStoredProfile(driver)).advanced.weights).toEqual([1, 2, 3]);
      expect(await display('density')).toBe('never');

      // Back to the settings page, for the next tests.
      await driver.executeScript('delete document.body.dataset.mapState;');
      await driver.findElement(By.css('.topbar .button-link')).click();
      await waitForMap(driver);
      await driver.switchTo().window(listTab);
      await driver.wait(async () => !JSON.stringify(await lines('lbc:1000000001')).includes('Population density'), 10_000);
    });

    it('shows the shops around a listing from its badge', async () => {
      const before = new Set(await driver.getAllWindowHandles());
      await driver.executeScript(
        `document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000001"]').shadowRoot.querySelector('.around').click()`,
      );
      await driver.wait(async () => (await driver.getAllWindowHandles()).length > before.size, 10_000);
      const aroundTab = (await driver.getAllWindowHandles()).find((h) => !before.has(h))!;
      await driver.switchTo().window(aroundTab);
      expect(await waitForMap(driver)).toBe('ready');
      const around = await driver.wait(until.elementLocated(By.css('#shops-around:not([hidden])')), 10_000);
      await driver.wait(async () => Number(await around.getAttribute('data-count')) > 0, 10_000);
      expect((await around.getText()).toLowerCase()).toContain('around this listing');
      expect(await around.findElements(By.css('li'))).not.toHaveLength(0);
      // The stores are drawn on the map, and the listing marked.
      await driver.wait(async () => Number(await bodyData(driver, 'stores-shown')) > 3000, 10_000);
      expect(await driver.findElements(By.css('.around-marker'))).toHaveLength(1);
      // Food shops too: on the map, counted by kind, the nearest of each kind listed.
      expect(Number(await bodyData(driver, 'food-shown'))).toBeGreaterThan(5000);
      expect(Number(await around.getAttribute('data-food-within'))).toBeGreaterThan(0);
      expect(await around.findElements(By.css('ul.food li[data-shop="bakery"]'))).toHaveLength(1);
      // The nearest market, with the days it is held (Marché Monge: Wed, Fri, Sun).
      const market = await around.findElement(By.css('ul.food li[data-shop="market"]'));
      expect(await market.getText()).toMatch(/market, (Mon|Tue|Wed|Thu|Fri|Sat|Sun)/);
      // The nearest park, pharmacy… of each kind.
      expect(await around.findElements(By.css('ul.places li[data-amenity="park"]'))).toHaveLength(1);
      // A store of the list: the map shows its name.
      const first = await around.findElement(By.css('li'));
      const name = await first.findElement(By.css('b')).getText();
      await first.click();
      const label = await driver.wait(until.elementLocated(By.css('.store-popup')), 10_000);
      expect(await label.getText()).toContain(name);
      if (process.env.SHOT) {
        await driver.sleep(2500);
        writeFileSync(process.env.SHOT, await driver.takeScreenshot(), 'base64');
      }
      await driver.close();
      await driver.switchTo().window(listTab);
    });

    it('places a listing by hand from its badge', async () => {
      const before = new Set(await driver.getAllWindowHandles());
      // The badge buttons show on hover: click it from the page.
      await driver.executeScript(
        `document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000002"]').shadowRoot.querySelector('.place').click()`,
      );
      await driver.wait(async () => (await driver.getAllWindowHandles()).length > before.size, 10_000);
      const placementTab = (await driver.getAllWindowHandles()).find((h) => !before.has(h))!;
      await driver.switchTo().window(placementTab);
      expect(await waitForMap(driver)).toBe('ready');
      await driver.wait(async () => (await bodyData(driver, 'editor-mode')) === 'place-listing', 10_000);
      expect(await driver.findElement(By.css('#mode-hint-text')).getText()).toContain('Versailles');
      // The map may fly to the listing's position when it has one: wait until it is still.
      await driver.sleep(300);
      await driver.wait(async () => (await bodyData(driver, 'map-moving')) !== '1', 10_000);
      // Click a little off-center: a place marker may sit at the very center of the map.
      const canvas = await driver.findElement(By.css('#map canvas.maplibregl-canvas'));
      await driver.actions().move({ origin: canvas, x: 60, y: 40 }).click().perform();
      await driver.wait(async () => (await bodyData(driver, 'listing-placed')) === 'lbc:1000000002', 10_000);
      expect(await bodyData(driver, 'editor-mode')).toBe('idle');
      expect(await driver.findElements(By.css('#placements-list [data-placement-id="lbc:1000000002"]'))).toHaveLength(1);
      expect(await driver.findElements(By.css('.listing-marker'))).toHaveLength(1);
      await driver.close();

      await driver.switchTo().window(listTab);
      await driver.wait(async () => (await badgeText('lbc:1000000002')).includes(en['badge.locationManual']), 10_000);
      expect(await badgeText('lbc:1000000002')).toContain(en['badge.moveOnMap']);
    });

    it('lists the placed listing in the settings', async () => {
      await driver.switchTo().window(optionsHandle);
      await driver.wait(async () => (await bodyData(driver, 'placements')) === '1', 10_000);
      const placements = await driver.executeAsyncScript<Record<string, { label: string }>>(
        `const done = arguments[0]; browser.storage.local.get('listingPlacements').then((r) => done(r.listingPlacements ?? {}));`,
      );
      expect(Object.keys(placements)).toEqual(['lbc:1000000002']);
      expect(placements['lbc:1000000002']!.label).toContain('Notre Dame, Versailles, 78000');
    });

    it('saves a listing from its badge, keeping the position the portal gives', async () => {
      await driver.switchTo().window(listTab);
      const button = (css: string) =>
        driver.executeScript<string | null>(
          `const b = document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000001"]').shadowRoot.querySelector('${css}'); return b && b.textContent;`,
        );
      await driver.wait(async () => (await button('.save')) === en['badge.save'], 10_000);
      await driver.executeScript(`document.querySelector('appartri-card-badge[data-listing-id="lbc:1000000001"]').shadowRoot.querySelector('.save').click()`);
      await driver.wait(async () => (await button('.save')) === en['badge.saved'], 10_000);
      // Saved as is: not "placed by hand", its position still comes from the portal.
      expect(await badgeText('lbc:1000000001')).not.toContain(en['badge.locationManual']);
      await driver.switchTo().window(optionsHandle);
      const saved = await driver.executeAsyncScript<Record<string, { source?: string; facts?: object; lngLat: number[] }>>(
        `const done = arguments[0]; browser.storage.local.get('listingPlacements').then((r) => done(r.listingPlacements ?? {}));`,
      );
      expect(saved['lbc:1000000001']).toMatchObject({ source: 'estimate', facts: { price: expect.any(Number) } });
    });

    it('shows the placed listing on the saved listings page: link, name, address, score and details', async () => {
      await driver.switchTo().window(optionsHandle);
      const stored = () =>
        driver.executeAsyncScript<Record<string, { name?: string; address?: string; lngLat: number[]; facts?: Record<string, unknown> }>>(
          `const done = arguments[0]; browser.storage.local.get('listingPlacements').then((r) => done(r.listingPlacements ?? {}));`,
        );
      // Placed from its badge: what the listing said was saved with it.
      expect((await stored())['lbc:1000000002']!.facts).toMatchObject({ price: expect.any(Number) });
      await driver.findElement(By.css('#open-listings')).click();
      await driver.wait(async () => (await bodyData(driver, 'listings-ready')) === '1', 10_000);
      const card = () => driver.findElement(By.css('[data-placement-id="lbc:1000000002"]'));
      // Score out of 100 and every line of the badge (here: the place set, the position placed by hand).
      await driver.wait(async () => /\d+\/100/.test(await (await card()).findElement(By.css('.score-pill')).getText()), 10_000);
      expect(await (await card()).findElement(By.css('.details')).getText()).toContain(en['badge.locationManual']);
      expect(await (await card()).findElement(By.css('a[href*="leboncoin"]')).getText()).toBe(en['listings.open']);
      // The listing saved from its badge is there too, its position marked as estimated.
      expect(await driver.findElement(By.css('[data-placement-id="lbc:1000000001"]')).getText()).toContain(en['listings.estimated']);
      expect(await bodyData(driver, 'listings')).toBe('2');

      // A name of one's own.
      const name = await (await card()).findElement(By.css('input[data-role="name"]'));
      await name.clear();
      await name.sendKeys('Studio near the castle', Key.TAB);
      await driver.wait(async () => (await stored())['lbc:1000000002']!.name === 'Studio near the castle', 10_000);

      // An address: searched (answer faked: no network in tests), picked, the listing moves there.
      await driver.executeScript(`window.fetch = async () => new Response(JSON.stringify({ features: [
        { geometry: { type: 'Point', coordinates: [2.1301, 48.8049] }, properties: { name: '1 Place d’Armes', postcode: '78000', city: 'Versailles' } },
      ] }), { headers: { 'Content-Type': 'application/json' } });`);
      const address = await (await card()).findElement(By.css('input[data-role="address"]'));
      await address.sendKeys('1 place d armes versailles');
      const result = await driver.wait(until.elementLocated(By.css('[data-placement-id="lbc:1000000002"] .address-results li')), 10_000);
      await result.click();
      await driver.wait(async () => (await stored())['lbc:1000000002']!.address === '1 Place d’Armes, 78000 Versailles', 10_000);
      expect((await stored())['lbc:1000000002']!.lngLat).toEqual([2.1301, 48.8049]);
      expect((await stored())['lbc:1000000002']!.name).toBe('Studio near the castle');
      await driver.wait(async () => (await (await card()).findElement(By.css('input[data-role="address"]')).getAttribute('value')) === '1 Place d’Armes, 78000 Versailles', 10_000);
      if (process.env.SHOT_LISTINGS) {
        await driver.sleep(1000);
        writeFileSync(process.env.SHOT_LISTINGS, await driver.takeScreenshot(), 'base64');
      }

      await openOptions(driver);
    });

    it('empties the cache, keeping settings and placed listings', async () => {
      const cache = await driver.executeAsyncScript<Record<string, unknown>>(
        `const done = arguments[0]; browser.storage.local.get(['geocodeCache', 'listingLocations']).then(done);`,
      );
      await openAdvanced(driver);
      const stats = () => driver.findElement(By.css('#cache-stats'));
      await driver.wait(async () => Number(await stats().getAttribute('data-districts')) > 0, 10_000);
      await driver.findElement(By.css('#clear-cache')).click();
      await driver.wait(async () => (await stats().getAttribute('data-districts')) === '0', 10_000);
      expect(await stats().getAttribute('data-listings')).toBe('0');
      expect((await readStoredProfile(driver)).places).toHaveLength(1);
      await openOptions(driver);
      await driver.wait(async () => (await bodyData(driver, 'placements')) === '2', 10_000);
      // Put the cache back for the next tests (pre-located districts).
      expect(await setStorage(cache)).toBe('ok');
    });
  });

  describe('lightweight content script', () => {
    beforeAll(async () => {
      await driver.switchTo().window(optionsHandle);
      // Developer flag: the content script exposes an update counter on <html>. Every district
      // is pre-located, so no geocoding retry (timer) runs during the measurement.
      const batignolles = districtKey({ district: 'Batignolles', postalCode: '75017' });
      const result = await driver.executeAsyncScript(
        `const [key, done] = arguments;
         browser.storage.local.get('geocodeCache')
           .then(({ geocodeCache }) => browser.storage.local.set({
             debug: true,
             geocodeCache: { ...geocodeCache, [key]: { point: { lngLat: [2.32, 48.885], level: 'district' }, at: Date.now() } },
           }))
           .then(() => done('ok'), (e) => done(String(e)));`,
        batignolles,
      );
      expect(result).toBe('ok');
      await driver.switchTo().newWindow('tab');
      await driver.get(`${fixturesBase}/list-search.html`);
      await driver.wait(async () => (await driver.findElements(By.css('appartri-card-badge'))).length === 5, 10_000);
    });

    const updates = async () => Number(await driver.findElement(By.css('html')).getAttribute('data-appartri-updates'));

    it('does no work when the page changes elsewhere (carousels, ads…)', async () => {
      await driver.sleep(1500); // let the first geocoding round settle
      const before = await updates();
      expect(before).toBeGreaterThan(0);
      await driver.executeScript(`
        const box = document.createElement('div');
        document.body.append(box);
        let i = 0;
        const timer = setInterval(() => {
          box.replaceChildren(Object.assign(document.createElement('span'), { textContent: 'slide ' + i++ }));
          if (i > 60) clearInterval(timer);
        }, 50);`);
      await driver.sleep(3500);
      expect(await updates()).toBe(before);
    });

    it('does no work when only the settings map moved (its position is saved in the profile)', async () => {
      const page = await driver.getWindowHandle();
      const before = await updates();
      await driver.switchTo().window(optionsHandle);
      for (let i = 0; i < 5; i++) await patchStoredProfile(driver, { mapView: { center: [2.3 + i / 100, 48.85], zoom: 12 } });
      await driver.switchTo().window(page);
      await driver.sleep(2000);
      expect(await updates()).toBe(before);
    });

    it('scores new results added to the page (infinite scroll)', async () => {
      const before = await updates();
      await driver.executeScript(`
        const card = document.querySelector('[data-testid="classified-card-mfe-TESTLIST0002"]').cloneNode(true);
        card.dataset.testid = 'classified-card-mfe-TESTLIST0099';
        card.querySelector('appartri-card-badge')?.remove();
        document.querySelector('main').append(card);`);
      await driver.wait(async () => (await driver.findElements(By.css('appartri-card-badge[data-listing-id="TESTLIST0099"]'))).length === 1, 10_000);
      expect(await updates()).toBeGreaterThan(before);
    });
  });

  describe('preferences across versions', () => {
    it('keeps the settings when a new version is installed over the old one', async () => {
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        zones: [],
        places: [{ id: 'kept', name: 'Kept', lngLat: [2.3522, 48.8466], maxDistanceKm: 3, dealBreaker: false, weight: 2 }],
      });
      const portalTab = (await driver.getAllWindowHandles()).find((h) => h !== optionsHandle)!;
      await driver.switchTo().window(portalTab);
      // Install the build again over the installed extension (what an update does).
      // Extension pages (the settings tab) are closed by the reload.
      await installFromDirectory(driver, findFirefoxBuild());
      await driver.switchTo().newWindow('tab');
      await driver.get(`${fixturesBase}/detail-point.html`);
      // The place saved before the update still drives the badge (listing ~0.7 km away: green).
      await driver.wait(async () => {
        const badges = await driver.findElements(By.css('appartri-badge'));
        return badges.length === 1 && (await badges[0]!.getAttribute('data-color')) === 'green';
      }, 10_000);
    });
  });

  describe('starting over', () => {
    it('erases everything from the advanced page and opens as on first run', async () => {
      const stored = () =>
        driver.executeAsyncScript(`
          const done = arguments[arguments.length - 1];
          browser.storage.local.get(null).then((all) => done(Object.keys(all)), (e) => done([String(e)]));
        `) as Promise<string[]>;
      await openAdvanced(driver);
      expect(await stored()).toContain('profile');
      // At the bottom of the page.
      const sections = await driver.findElements(By.css('main.advanced > section'));
      expect(await sections.at(-1)!.getAttribute('id')).toBe('section-reset');
      const eraseButton = await driver.findElement(By.css('#reset-all'));
      await driver.executeScript('arguments[0].scrollIntoView({ block: "center" })', eraseButton);

      // "Cancel" keeps everything.
      await eraseButton.click();
      await (await driver.wait(until.elementLocated(By.css('.inline-confirm [data-answer="no"]')), 5_000)).click();
      expect(await stored()).toContain('profile');

      await eraseButton.click();
      await (await driver.wait(until.elementLocated(By.css('.inline-confirm [data-answer="yes"]')), 5_000)).click();
      await driver.wait(async () => (await driver.getCurrentUrl()) === OPTIONS_URL, 10_000);
      await waitForMap(driver);
      expect(await driver.findElement(By.id('city-welcome')).isDisplayed()).toBe(true);
      expect((await stored()).filter((key) => key === 'placements' || key === 'primApiKey')).toEqual([]);
      // No profile, or the one the new page saved (map position): no city, no place.
      const profile = await readStoredProfile(driver);
      expect(profile?.city ?? null).toBeNull();
      expect(profile?.places ?? []).toEqual([]);
    });
  });
});
