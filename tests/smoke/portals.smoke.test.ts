/**
 * Smoke test on the real portals (CORE-14): the built extension in Firefox opens one search page
 * per portal, checks that its results get badges, then opens one of those listings and checks its
 * badge. It tells when a portal changed its markup, which the saved fixtures cannot.
 *
 * Polite by design: one search page and one listing per portal, a normal Firefox, no retry. A
 * portal that answers with its anti-bot page (DataDome, Cloudflare…) is reported as "blocked" and
 * skipped: the test never tries to get past it. Run it weekly (.github/workflows/smoke.yml) or by
 * hand: `npm run smoke` (needs `npm run build`), `SMOKE_PORTALS=leboncoin,bienici` for some only,
 * `HEADLESS=0` to watch. Screenshots of failures and a summary land in `smoke-output/`.
 */
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Builder, By, type WebDriver } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { Command } from 'selenium-webdriver/lib/command.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GECKO_ID } from '../../wxt.config';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = resolve(ROOT, 'smoke-output');
const UUID = randomUUID();

/** Paris rentals: a search with many results that does not change shape over time. */
const PORTALS = [
  { name: 'SeLoger', id: 'seloger', search: 'https://www.seloger.com/classified-search?distributionTypes=Rent&estateTypes=Apartment&locations=AD08FR31096' },
  { name: 'Leboncoin', id: 'leboncoin', search: 'https://www.leboncoin.fr/recherche?category=10&locations=Paris' },
  { name: 'Bien’ici', id: 'bienici', search: 'https://www.bienici.com/recherche/location/paris-75000' },
].filter((portal) => !process.env.SMOKE_PORTALS || process.env.SMOKE_PORTALS.split(',').includes(portal.id));

/** One place in Paris: every badge has something to say. */
const PROFILE = { places: [{ id: 'smoke', name: 'Châtelet', lngLat: [2.347, 48.8583], maxDistanceKm: 5, dealBreaker: false, weight: 2 }] };

const WAIT_MS = 30_000;

type Outcome = { status: 'ok' | 'blocked' | 'broken'; detail: string };
const results: Record<string, { search?: Outcome; listing?: Outcome }> = {};

/** The portal's anti-bot page instead of the content (never answered by the test). */
const blockedScript = `
  const frame = document.querySelector('iframe[src*="captcha-delivery.com"], iframe[src*="challenges.cloudflare.com"], iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"]');
  const text = ((document.title || '') + ' ' + (document.body?.innerText || '').slice(0, 600)).toLowerCase();
  return Boolean(frame) || /access denied|accès refusé|acces refuse|are you a robot|vous êtes un robot|êtes-vous un robot|just a moment|attention required/.test(text);`;

async function waitFor(driver: WebDriver, css: string): Promise<'found' | 'blocked' | 'timeout'> {
  const end = Date.now() + WAIT_MS;
  while (Date.now() < end) {
    if (await driver.executeScript<boolean>(blockedScript).catch(() => false)) return 'blocked';
    if ((await driver.findElements(By.css(css))).length > 0) return 'found';
    await driver.sleep(1000);
  }
  return 'timeout';
}

async function shoot(driver: WebDriver, name: string): Promise<string> {
  const file = resolve(OUT, `${name}.png`);
  writeFileSync(file, await driver.takeScreenshot(), 'base64');
  return file;
}

describe('real portals (smoke)', () => {
  let driver: WebDriver;

  beforeAll(async () => {
    mkdirSync(OUT, { recursive: true });
    const options = new firefox.Options()
      .setPreference('extensions.webextensions.uuids', JSON.stringify({ [GECKO_ID]: UUID }))
      .setPreference('intl.locale.requested', 'fr-FR')
      .setPreference('intl.accept_languages', 'fr-FR, fr, en');
    if (process.env.HEADLESS !== '0') options.addArguments('-headless');
    if (process.env.FIREFOX_BIN) options.setBinary(process.env.FIREFOX_BIN);
    const service = new firefox.ServiceBuilder().addArguments('--allow-system-access');
    driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).setFirefoxService(service).build();
    await driver.manage().setTimeouts({ pageLoad: WAIT_MS });
    const dir = resolve(ROOT, '.output/firefox-mv3');
    const { version } = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
    expect(JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')).version, 'run `npm run build` first').toBe(version);
    await driver.execute(new Command('install addon').setParameter('path', dir).setParameter('temporary', true));
    await driver.sleep(1500);
    // A page of the extension, to write the settings; the guide marks itself closed.
    await driver.get(`moz-extension://${UUID}/advanced.html`);
    const written = await driver.executeAsyncScript(
      `const [profile, done] = arguments;
       browser.storage.local.set({ profile, guideHidden: true }).then(() => done('ok'), (e) => done(String(e)));`,
      PROFILE,
    );
    expect(written).toBe('ok');
  });

  afterAll(async () => {
    await driver?.quit();
    const icon = { ok: '✅', blocked: '🚧', broken: '❌' } as const;
    const lines = [
      '## Smoke test on the real portals',
      '',
      '| Portal | Search page | Listing page |',
      '|---|---|---|',
      ...PORTALS.map(({ name, id }) => {
        const cell = (o?: Outcome) => (o ? `${icon[o.status]} ${o.detail}` : '—');
        return `| ${name} | ${cell(results[id]?.search)} | ${cell(results[id]?.listing)} |`;
      }),
      '',
      '🚧 blocked: the portal showed its anti-bot page to this machine; nothing was checked (the test does not try to get past it).',
    ];
    writeFileSync(resolve(OUT, 'summary.md'), lines.join('\n') + '\n');
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
    console.log(lines.join('\n'));
  });

  for (const portal of PORTALS) {
    it(`${portal.name}: badges on its search results and on a listing`, async (context) => {
      const result: (typeof results)[string] = (results[portal.id] = {});
      await driver.get(portal.search).catch(() => undefined);
      const search = await waitFor(driver, 'appartri-card-badge');
      if (search === 'blocked') {
        await shoot(driver, `${portal.id}-blocked`);
        result.search = { status: 'blocked', detail: 'anti-bot page' };
        context.skip();
        return;
      }
      if (search === 'timeout') {
        const shot = await shoot(driver, `${portal.id}-search`);
        result.search = { status: 'broken', detail: 'no badge on the results' };
        expect.fail(`${portal.name}: no badge on ${portal.search} after ${WAIT_MS / 1000} s (markup changed?). Screenshot: ${shot}`);
      }
      await driver.sleep(3000); // let the other cards get theirs
      const counts = await driver.executeScript<{ badges: number; href: string | null }>(`
        const badges = [...document.querySelectorAll('appartri-card-badge')];
        const link = (el) => el?.querySelector('a[href*="/annonce/"], a[href*="/ad/"]')?.href ?? null;
        return {
          badges: badges.length,
          href: badges.map((b) => link(b.parentElement)).find(Boolean) ?? null,
        };`);
      result.search = { status: 'ok', detail: `${counts.badges} badges` };
      expect(counts.badges, `${portal.name}: badges on the results`).toBeGreaterThan(0);
      expect(counts.href, `${portal.name}: a listing link in a card with a badge`).toBeTruthy();

      await driver.get(counts.href!).catch(() => undefined);
      const listing = await waitFor(driver, 'appartri-badge');
      if (listing === 'blocked') {
        result.listing = { status: 'blocked', detail: 'anti-bot page' };
        return;
      }
      if (listing === 'timeout') {
        const shot = await shoot(driver, `${portal.id}-listing`);
        result.listing = { status: 'broken', detail: 'no badge on the listing' };
        expect.fail(`${portal.name}: no badge on the listing ${counts.href} (markup changed?). Screenshot: ${shot}`);
      }
      result.listing = { status: 'ok', detail: 'badge shown' };
    });
  }
});
