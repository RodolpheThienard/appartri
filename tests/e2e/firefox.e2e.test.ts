/**
 * Firefox E2E tests: loads the built extension (`npm run zip`) into a headless Firefox
 * driven by Selenium/geckodriver.
 * Environment variables: FIREFOX_BIN (Firefox binary), HEADLESS=0 to watch the browser.
 *
 * Recent Firefox versions forbid WebDriver from navigating to moz-extension:// URLs
 * (`driver.get` → UnsupportedOperationError). So we reuse the settings tab the extension
 * opens on install, and reload it from the page itself.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Builder, By, type WebDriver } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import en from '../../src/locales/en.json';
import fr from '../../src/locales/fr.json';
import { GECKO_ID } from '../../wxt.config';

const OUTPUT_DIR = resolve(import.meta.dirname, '../../.output');
// Forced internal UUID, so the moz-extension:// URL is known in advance.
const EXTENSION_UUID = randomUUID();
const OPTIONS_URL = `moz-extension://${EXTENSION_UUID}/options.html`;

function findFirefoxZip(): string {
  // Pick the archive of the current version: older ones may still sit in .output/.
  const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'));
  const zip = readdirSync(OUTPUT_DIR).find((f) => f.endsWith(`-${version}-firefox.zip`));
  if (!zip) throw new Error(`Firefox archive for ${version} not found: run \`npm run zip\` before the E2E tests.`);
  return resolve(OUTPUT_DIR, zip);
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

async function readStoredProfile(driver: WebDriver): Promise<any> {
  return driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    browser.storage.local.get('profile').then((r) => done(r.profile ?? null), (e) => done({ error: String(e) }));
  `);
}

describe('Extension on Firefox', () => {
  let driver: WebDriver;
  let optionsTabOpened = false;

  beforeAll(async () => {
    const options = new firefox.Options()
      .setPreference('extensions.webextensions.uuids', JSON.stringify({ [GECKO_ID]: EXTENSION_UUID }))
      // Deterministic browser language: "auto" must resolve to English.
      .setPreference('intl.locale.requested', 'en-US')
      .setPreference('intl.accept_languages', 'en-US')
      // CI runners have no GPU: allow WebGL on the software renderer (MapLibre needs WebGL).
      .setPreference('webgl.force-enabled', true)
      .setPreference('webgl.disabled', false);
    if (process.env.HEADLESS !== '0') options.addArguments('-headless');
    if (process.env.FIREFOX_BIN) options.setBinary(process.env.FIREFOX_BIN);

    // Recent Firefox versions refuse to drive moz-extension:// pages (privileged context)
    // unless geckodriver runs with --allow-system-access.
    const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
    driver = await new Builder()
      .forBrowser('firefox')
      .setFirefoxOptions(options)
      .setFirefoxService(service)
      .build();
    await (driver as firefox.Driver).installAddon(findFirefoxZip(), true);
    // Firefox sometimes reuses the initial blank tab: search every tab.
    optionsTabOpened = await driver
      .wait(() => switchToOptionsTab(driver), 10_000)
      .then(() => true, () => false);
  });

  afterAll(async () => {
    await driver?.quit();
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
});
