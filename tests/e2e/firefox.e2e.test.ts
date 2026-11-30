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
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { Builder, By, type WebDriver } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { Command } from 'selenium-webdriver/lib/command.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import en from '../../src/locales/en.json';
import fr from '../../src/locales/fr.json';
import { GECKO_ID } from '../../wxt.config';

const OUTPUT_DIR = resolve(import.meta.dirname, '../../.output');
// Forced internal UUID, so the moz-extension:// URL is known in advance.
const EXTENSION_UUID = randomUUID();
const OPTIONS_URL = `moz-extension://${EXTENSION_UUID}/options.html`;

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

/** Reloads the current settings page and waits for the new map. */
async function reloadOptions(driver: WebDriver): Promise<void> {
  // Clear the marker so the old document is not mistaken for the new one.
  await driver.executeScript('delete document.body.dataset.mapState; location.reload();');
  await waitForMap(driver);
}

/** Serves tests/fixtures/seloger/*.html (anonymized fixtures only, never raw/). */
async function startFixtureServer(): Promise<Server> {
  const dir = resolve(import.meta.dirname, '../fixtures/seloger');
  const server = createServer((req, res) => {
    const name = (req.url ?? '/').split('?')[0]!.replace(/^\/+/, '');
    if (!/^[\w-]+\.html$/.test(name)) {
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

  beforeAll(async () => {
    const options = new firefox.Options()
      .setPreference('extensions.webextensions.uuids', JSON.stringify({ [GECKO_ID]: EXTENSION_UUID }))
      // Deterministic browser language: "auto" must resolve to English.
      .setPreference('intl.locale.requested', 'en-US')
      .setPreference('intl.accept_languages', 'en-US')
      // CI runners have no GPU: allow WebGL on the software renderer (MapLibre needs WebGL).
      .setPreference('webgl.force-enabled', true)
      .setPreference('webgl.disabled', false)
      // Portal host names resolve to the local fixture server, over plain HTTP.
      .setPreference('network.dns.localDomains', 'www.seloger.com')
      .setPreference('dom.security.https_first', false)
      .setPreference('dom.security.https_only_mode', false)
      .setPreference('network.stricttransportsecurity.preloadlist', false);
    if (process.env.HEADLESS !== '0') options.addArguments('-headless');
    if (process.env.FIREFOX_BIN) options.setBinary(process.env.FIREFOX_BIN);

    fixtures = await startFixtureServer();
    fixturesBase = `http://www.seloger.com:${(fixtures.address() as AddressInfo).port}`;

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

  it('shows the IGN map on the settings page', async () => {
    // The tab may still be loading: wait for the map first.
    const state = await waitForMap(driver);
    expect(state, `map failed: ${await bodyData(driver, 'map-error')}`).toBe('ready');
    expect(await driver.getTitle()).toContain('Apapartri');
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

  it('reports the SeLoger site access state', async () => {
    await waitForMap(driver);
    const state = await bodyData(driver, 'site-permission');
    expect(['granted', 'missing']).toContain(state);
    const bannerHidden = await driver.findElement(By.css('#permission-banner')).getAttribute('hidden');
    expect(bannerHidden !== null).toBe(state === 'granted');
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
    expect(zone.ring).toHaveLength(3);
    expect(await driver.findElements(By.css('#zones-list .card.include'))).toHaveLength(1);
  });

  describe('on SeLoger listing pages', () => {
    let listingHandle = '';
    const badge = () => driver.findElement(By.css('apapartri-badge'));
    const waitForBadge = (color: string) =>
      driver.wait(async () => {
        const found = await driver.findElements(By.css('apapartri-badge'));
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

    it('shows a yellow badge when the location is only approximate', async () => {
      await driver.get(`${fixturesBase}/detail-area.html`); // Paris 15e, about 5 km away
      await driver.switchTo().window(optionsHandle);
      await patchStoredProfile(driver, {
        places: [{ id: 'work', name: 'Work', lngLat: [2.3522, 48.8466], maxDistanceKm: 10, dealBreaker: false, weight: 2 }],
      });
      await driver.switchTo().window(listingHandle);
      await waitForBadge('yellow');
      expect(await badge().getAttribute('data-score')).toBe('100');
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
      expect(await driver.findElements(By.css('apapartri-badge'))).toHaveLength(0);
    });
  });
});
