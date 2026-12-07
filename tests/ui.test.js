import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { after, before, test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].find((path) => path && existsSync(path));
let server, browser, base;
before(async () => {
  if (!executablePath) throw new Error('Set CHROME_PATH to run the browser checks.');
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'silent' });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await puppeteer.launch({ executablePath, headless: true });
  mkdirSync('tests/artifacts', { recursive: true });
});
after(async () => { await browser?.close(); await server?.close(); });

async function pageWithApi(mode = 'success') {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', async (request) => {
    const url = request.url();
    const json = (data, status = 200) => request.respond({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(data) });
    if (url.endsWith('/api/versions.json')) return mode === 'versions-error'
      ? json({ message: 'Unavailable' }, 503)
      : json(['16.23.1', '16.22.1', '15.24.1']);
    if (url.includes('/api/')) {
      if (mode === 'error') return json({ message: 'Riot is unavailable. Please try again.' }, 503);
      if (mode === 'pending') await new Promise((resolve) => setTimeout(resolve, 500));
      const body = JSON.parse(request.postData());
      if (url.endsWith('/account')) return json({ puuid: body.account.gameName === 'Alice' ? 'a' : 'b' });
      if (url.endsWith('/match-ids')) return json(['EUW1_1', 'EUW1_2', 'EUW1_3']);
      const patch = { EUW1_1: '16.23', EUW1_2: '16.22', EUW1_3: '15.24' }[body.matchId];
      return json({ metadata: { matchId: body.matchId }, info: {
        queueId: 420, gameVersion: `${patch}.1`, gameCreation: 1796500000000,
        gameDuration: 1800, gameMode: 'CLASSIC', participants: [
          { puuid: 'a', riotIdGameName: 'Alice', riotIdTagline: 'EUW', championName: 'Ahri', teamId: 100, win: true, kills: 8, deaths: 2, assists: 10 },
          { puuid: 'b', riotIdGameName: 'Bob', riotIdTagline: 'EUW', championName: 'Lux', teamId: 100, win: true, kills: 3, deaths: 4, assists: 18 }
        ]
      } });
    }
    if (url.includes('/img/champion/')) return request.respond({ status: 404, body: '' });
    return request.continue();
  });
  await page.goto(base);
  if (mode !== 'versions-error') {
    await page.waitForFunction(() => document.getElementById('patchOptions')?.querySelectorAll('.patch-option').length === 3);
  }
  return { page, errors };
}
const selected = (page) => page.$$eval('input[name="patch"]:checked', (inputs) => inputs.map((input) => input.value));
async function fillPlayers(page) {
  await page.type('#playerOne', 'Alice#EUW');
  await page.type('#playerTwo', 'Bob#EUW');
}

test('patch menu preserves multiple selections during filtering and makes All patches exclusive', async () => {
  const { page, errors } = await pageWithApi();
  try {
    await page.focus('#patchToggle');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#patchMenu:popover-open');
    await page.click('input[value="16.22"]');
    assert.deepEqual(await selected(page), ['16.23', '16.22']);
    await page.type('#patchSearch', '15.24');
    assert.equal(await page.$eval('input[value="16.23"]', (input) => input.closest('label').hidden), true);
    await page.click('input[value="15.24"]');
    assert.equal(await page.$eval('#patchValue', (element) => element.textContent), '16.23, 16.22 +1');
    await page.click('input[value="*"]');
    assert.deepEqual(await selected(page), ['*']);
    await page.click('input[value="15.24"]');
    assert.deepEqual(await selected(page), ['15.24']);
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#patchToggle', (element) => element.getAttribute('aria-expanded')), 'false');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'patchToggle');
    await page.click('#patchToggle');
    await page.click('#lookupTitle');
    assert.equal(await page.$eval('#patchMenu', (element) => element.matches(':popover-open')), false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('empty patch selection prevents submission and a server error keeps the entered IDs', async () => {
  const { page, errors } = await pageWithApi('error');
  try {
    await fillPlayers(page);
    await page.click('#patchToggle');
    await page.click('input[value="16.23"]');
    await page.keyboard.press('Escape');
    await page.click('#submitButton');
    assert.equal(await page.$eval('#patchError', (element) => element.hidden), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'patchToggle');
    await page.click('#patchToggle');
    await page.click('input[value="*"]');
    await page.keyboard.press('Escape');
    await page.click('#submitButton');
    await page.waitForFunction(() => document.getElementById('message').dataset.type === 'error');
    assert.equal(await page.$eval('#playerOne', (input) => input.value), 'Alice#EUW');
    assert.equal(await page.$eval('#patchError', (element) => element.hidden), true);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('search renders only selected patches, restores controls and clears the results', async () => {
  const { page, errors } = await pageWithApi('pending');
  try {
    await fillPlayers(page);
    await page.click('#patchToggle');
    await page.click('input[value="16.22"]');
    await page.keyboard.press('Escape');
    await page.click('#submitButton');
    assert.equal(await page.$eval('#patchToggle', (button) => button.matches(':disabled')), true);
    await page.waitForFunction(() => document.getElementById('message').textContent.startsWith('Search complete'), { timeout: 20000 });
    assert.equal(await page.$eval('#resultCount', (element) => element.textContent), '2 shared games');
    assert.equal(await page.$$eval('.match-card', (elements) => elements.length), 2);
    assert.equal(await page.$eval('#duoSummary', (element) => element.hidden), false);
    assert.equal(await page.$eval('#patchToggle', (button) => button.matches(':disabled')), false);
    assert.ok(await page.$eval('.champion-portrait img', (image) => image.getAttribute('src').includes('/16.23.1/')));
    await page.screenshot({ path: 'tests/artifacts/results-desktop.png', fullPage: true });
    await page.click('#clearButton');
    assert.equal(await page.$$eval('.match-card', (elements) => elements.length), 0);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('patch menu and form fit small and large viewports', async () => {
  const { page, errors } = await pageWithApi();
  try {
    for (const width of [320, 375, 768, 1280, 1920]) {
      await page.setViewport({ width, height: width < 640 ? 812 : 900 });
      await page.click('#patchToggle');
      const bounds = await page.$eval('#patchMenu', (element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, viewport: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth > innerWidth };
      });
      assert.ok(bounds.left >= 0 && bounds.right <= bounds.viewport && bounds.top >= 0 && bounds.bottom <= bounds.height, JSON.stringify(bounds));
      assert.equal(bounds.overflow, false);
      if ([375, 1280].includes(width)) await page.screenshot({ path: `tests/artifacts/patch-menu-${width}.png`, fullPage: true });
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('version-service failure keeps all-patch searches usable', async () => {
  const { page, errors } = await pageWithApi('versions-error');
  try {
    await fillPlayers(page);
    assert.deepEqual(await selected(page), ['*']);
    await page.click('#submitButton');
    await page.waitForFunction(() => document.getElementById('message').textContent.startsWith('Search complete'), { timeout: 20000 });
    assert.equal(await page.$$eval('.match-card', (elements) => elements.length), 3);
    assert.equal(await page.$eval('.champion-portrait img', (image) => image.hasAttribute('src')), false);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});
