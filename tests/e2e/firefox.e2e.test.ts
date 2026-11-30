/**
 * Tests E2E Firefox : charge l'extension construite (`npm run zip`) dans un Firefox headless
 * piloté par Selenium/geckodriver.
 * Variables d'environnement : FIREFOX_BIN (binaire Firefox), HEADLESS=0 pour voir le navigateur.
 *
 * Les Firefox récents interdisent à WebDriver de naviguer vers une URL moz-extension://
 * (`driver.get` → UnsupportedOperationError). On réutilise donc l'onglet de réglages ouvert
 * par l'extension à l'installation, et on le recharge depuis la page elle-même.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Builder, By, type WebDriver } from 'selenium-webdriver';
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

/** Cherche l'onglet de réglages parmi les onglets ouverts et bascule dessus. */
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
      // Page en cours de rechargement : l'ancien <body> n'existe plus.
      return false;
    }
  }, 30_000);
  return bodyData(driver, 'map-state');
}

/** Recharge la page de réglages courante et attend la nouvelle carte. */
async function reloadOptions(driver: WebDriver): Promise<void> {
  // On efface le marqueur pour ne pas confondre l'ancien document avec le nouveau.
  await driver.executeScript('delete document.body.dataset.mapState; location.reload();');
  await waitForMap(driver);
}

async function readStoredProfile(driver: WebDriver): Promise<any> {
  return driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    browser.storage.local.get('profile').then((r) => done(r.profile ?? null), (e) => done({ error: String(e) }));
  `);
}

describe('Extension sur Firefox', () => {
  let driver: WebDriver;
  let optionsTabOpened = false;

  beforeAll(async () => {
    const options = new firefox.Options().setPreference(
      'extensions.webextensions.uuids',
      JSON.stringify({ [GECKO_ID]: EXTENSION_UUID }),
    );
    if (process.env.HEADLESS !== '0') options.addArguments('-headless');
    if (process.env.FIREFOX_BIN) options.setBinary(process.env.FIREFOX_BIN);

    // Les Firefox récents refusent de piloter les pages moz-extension:// (contexte privilégié)
    // sauf si geckodriver est lancé avec --allow-system-access.
    const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
    driver = await new Builder()
      .forBrowser('firefox')
      .setFirefoxOptions(options)
      .setFirefoxService(service)
      .build();
    await (driver as firefox.Driver).installAddon(findFirefoxZip(), true);
    // Firefox réutilise parfois l'onglet vide de départ : on cherche dans tous les onglets.
    optionsTabOpened = await driver
      .wait(() => switchToOptionsTab(driver), 10_000)
      .then(() => true, () => false);
  });

  afterAll(async () => {
    await driver?.quit();
  });

  it("ouvre la page de réglages à l'installation", () => {
    expect(optionsTabOpened).toBe(true);
  });

  it('affiche la carte IGN dans la page de réglages', async () => {
    // L'onglet peut encore être en cours de chargement : on attend la carte d'abord.
    expect(await waitForMap(driver)).toBe('ready');
    expect(await driver.getTitle()).toContain('Apapartri');
    await driver.findElement(By.css('#map canvas.maplibregl-canvas'));
    const attribution = await driver.findElement(By.css('.maplibregl-ctrl-attrib'));
    expect(await attribution.getAttribute('textContent')).toContain('IGN');
  });

  it('mémorise la vue de la carte entre deux ouvertures', async () => {
    await waitForMap(driver);
    const zoomBefore = Number(await bodyData(driver, 'map-zoom'));

    await driver.findElement(By.css('.maplibregl-ctrl-zoom-in')).click();
    await driver.wait(async () => {
      const zoom = (await readStoredProfile(driver))?.mapView?.zoom;
      return typeof zoom === 'number' && zoom > zoomBefore + 0.5;
    }, 10_000);
    const saved: number = (await readStoredProfile(driver)).mapView.zoom;

    await reloadOptions(driver);
    // La carte rouverte démarre au zoom enregistré.
    expect(Number(await bodyData(driver, 'map-zoom'))).toBeCloseTo(saved, 2);
  });
});
