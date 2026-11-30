/**
 * Tests E2E Firefox : charge l'extension construite (`npm run zip`) dans un Firefox headless
 * piloté par Selenium/geckodriver.
 * Variables d'environnement : FIREFOX_BIN (binaire Firefox), HEADLESS=0 pour voir le navigateur.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Builder, By, until, type WebDriver } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GECKO_ID } from '../../wxt.config';

const OUTPUT_DIR = resolve(import.meta.dirname, '../../.output');
// UUID interne imposé, pour connaître l'URL moz-extension:// à l'avance.
const EXTENSION_UUID = randomUUID();
const OPTIONS_URL = `moz-extension://${EXTENSION_UUID}/options.html`;

function findFirefoxZip(): string {
  const zip = readdirSync(OUTPUT_DIR).find((f) => f.endsWith('-firefox.zip'));
  if (!zip) throw new Error('Archive Firefox introuvable : lancer `npm run zip` avant les tests E2E.');
  return resolve(OUTPUT_DIR, zip);
}

async function readStoredProfile(driver: WebDriver): Promise<any> {
  return driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    browser.storage.local.get('profile').then((r) => done(r.profile ?? null), (e) => done({ error: String(e) }));
  `);
}

async function waitForMap(driver: WebDriver): Promise<string | null> {
  const body = await driver.findElement(By.css('body'));
  await driver.wait(async () => (await body.getAttribute('data-map-state')) !== null, 30_000);
  return body.getAttribute('data-map-state');
}

describe('Extension sur Firefox', () => {
  let driver: WebDriver;

  beforeAll(async () => {
    const options = new firefox.Options().setPreference(
      'extensions.webextensions.uuids',
      JSON.stringify({ [GECKO_ID]: EXTENSION_UUID }),
    );
    if (process.env.HEADLESS !== '0') options.addArguments('-headless');
    if (process.env.FIREFOX_BIN) options.setBinary(process.env.FIREFOX_BIN);

    driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).build();
    await (driver as firefox.Driver).installAddon(findFirefoxZip(), true);
  });

  afterAll(async () => {
    await driver?.quit();
  });

  it("ouvre la page de réglages à l'installation", async () => {
    // Firefox réutilise l'onglet vide de départ s'il existe : on cherche l'URL dans tous les onglets.
    const openTabUrls = async () => {
      const urls: string[] = [];
      for (const handle of await driver.getAllWindowHandles()) {
        await driver.switchTo().window(handle);
        urls.push(await driver.getCurrentUrl());
      }
      return urls;
    };
    await driver.wait(async () => (await openTabUrls()).includes(OPTIONS_URL), 10_000);
  });

  it('affiche la carte IGN dans la page de réglages', async () => {
    await driver.get(OPTIONS_URL);
    expect(await driver.getTitle()).toContain('Apapartri');
    expect(await waitForMap(driver)).toBe('ready');
    await driver.findElement(By.css('#map canvas.maplibregl-canvas'));
    const attribution = await driver.findElement(By.css('.maplibregl-ctrl-attrib'));
    expect(await attribution.getAttribute('textContent')).toContain('IGN');
  });

  it('mémorise la vue de la carte entre deux ouvertures', async () => {
    await driver.get(OPTIONS_URL);
    await waitForMap(driver);
    const before = await readStoredProfile(driver);
    const zoomBefore: number = before?.mapView?.zoom ?? 11;

    await driver.findElement(By.css('.maplibregl-ctrl-zoom-in')).click();
    await driver.wait(async () => {
      const zoom = (await readStoredProfile(driver))?.mapView?.zoom;
      return typeof zoom === 'number' && zoom > zoomBefore + 0.5;
    }, 10_000);

    const saved = (await readStoredProfile(driver)).mapView.zoom;
    await driver.navigate().refresh();
    await waitForMap(driver);
    await driver.wait(until.elementLocated(By.css('.maplibregl-canvas')), 10_000);
    expect((await readStoredProfile(driver)).mapView.zoom).toBeCloseTo(saved, 5);
  });
});
