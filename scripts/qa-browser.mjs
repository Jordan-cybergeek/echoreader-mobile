import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createReaderPreviewServer } from './serve-reader-preview.mjs';

const require = createRequire(import.meta.url);
const puppeteer = require('../.tmp/voice-gen/node_modules/puppeteer-core');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOT_DIR = process.argv[2] || '.tmp/browser-qa';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const server = createReaderPreviewServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}`;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox', '--disable-dev-shm-usage']
});

const findings = { errors: [], networkRequests: [], checks: {} };

try {
  // ---- Desktop QA (1280x800) ----
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', e => findings.errors.push('desktop pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') findings.errors.push('desktop console.error: ' + m.text()); });
  page.on('request', req => {
    const u = req.url();
    if (/cdn\.jsdelivr|huggingface|\.onnx/i.test(u)) findings.networkRequests.push(u);
  });

  await page.goto(baseUrl + '/preview.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.book-card', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 900));
  await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-home.png') });

  // Open first book in reader and wait past the opening animation.
  await page.click('.book-card');
  await page.waitForSelector('#reader-dialog[open] [data-voice-picker-open]', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 400));
  await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-reader.png') });

  // Open Voice Settings sheet.
  await page.click('[data-voice-picker-open]');
  await page.waitForSelector('#voice-picker-dialog[open]', { timeout: 5000 });
  await new Promise(r => setTimeout(r, 300));
  const voiceStats = await page.evaluate(() => {
    const rows = document.querySelectorAll('#voice-picker-dialog [data-voice-row]');
    const kokoroRows = [...rows].filter(r => r.dataset.voiceRow.startsWith('kokoro:'));
    const apply = document.querySelector('#voice-picker-dialog [data-voice-picker-apply]');
    const applyStyle = apply ? getComputedStyle(apply) : null;
    const bella = document.querySelector('#voice-picker-dialog [data-voice-row="kokoro:af_bella"]');
    return {
      totalRows: rows.length,
      kokoroCount: kokoroRows.length,
      bellaText: bella ? bella.textContent.trim().replace(/\s+/g, ' ') : '',
      applyText: apply ? apply.textContent : '',
      applyBg: applyStyle ? applyStyle.backgroundImage : ''
    };
  });
  findings.checks.desktopVoicePicker = voiceStats;

  // Test selecting a different voice updates Apply button to gradient matching primary.
  await page.click('[data-voice-select="kokoro:af_bella"]');
  await new Promise(r => setTimeout(r, 150));
  findings.checks.applyWhenChanged = await page.evaluate(() => {
    const apply = document.querySelector('[data-voice-picker-apply]');
    const primary = document.querySelector('.btn.primary');
    return {
      applyText: apply.textContent,
      applyIsChanged: apply.classList.contains('is-changed'),
      applyBg: getComputedStyle(apply).backgroundImage,
      primaryBg: primary ? getComputedStyle(primary).backgroundImage : null
    };
  });

  // Test first-click intro preview (must NOT hit CDN/model).
  await page.click('[data-voice-play="kokoro:af_bella"]');
  await new Promise(r => setTimeout(r, 500));
  findings.checks.introPreviewState = await page.evaluate(() => {
    const btn = document.querySelector('[data-voice-play="kokoro:af_bella"]');
    const status = document.querySelector('[data-voice-picker-status]');
    return {
      classes: btn ? btn.className : '',
      status: status ? status.textContent : ''
    };
  });
  await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-voice-picker.png') });

  // Switch preview to another voice and confirm Bella stops.
  await page.click('[data-voice-play="kokoro:am_adam"]');
  await new Promise(r => setTimeout(r, 300));
  findings.checks.switchPreviewStopsPrevious = await page.evaluate(() => {
    const bella = document.querySelector('[data-voice-play="kokoro:af_bella"]');
    const adam = document.querySelector('[data-voice-play="kokoro:am_adam"]');
    return {
      bellaPlaying: bella.classList.contains('is-playing') || bella.classList.contains('is-loading'),
      adamActive: adam.classList.contains('is-playing') || adam.classList.contains('is-loading')
    };
  });

  // Test Same sentence mode (reports honest missing status if common MP3 isn't bundled yet).
  await page.click('[data-voice-mode="common"]');
  await page.click('[data-voice-play="kokoro:af_bella"]');
  await new Promise(r => setTimeout(r, 500));
  findings.checks.commonModeState = await page.evaluate(() => {
    const btn = document.querySelector('[data-voice-play="kokoro:af_bella"]');
    const status = document.querySelector('[data-voice-picker-status]');
    return { classes: btn.className, status: status.textContent };
  });

  await page.click('[data-voice-picker-close]');
  await new Promise(r => setTimeout(r, 200));

  // Open Audiobook storage dialog directly via API (same as reader menu).
  await page.evaluate(() => window.echoAudiobook.openStorage(state.books[0].id));
  await page.waitForSelector('#audiobook-storage-dialog[open]', { timeout: 5000 });
  await new Promise(r => setTimeout(r, 500));
  await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-storage.png') });

  const storageSummary = await page.evaluate(() => {
    const el = document.querySelector('#audiobook-storage-dialog');
    return {
      text: el.textContent.replace(/\s+/g, ' ').slice(0, 900),
      qualityOptions: [...el.querySelectorAll('[data-ab-action="quality"]')].map(b => b.textContent.trim().replace(/\s+/g, ' '))
    };
  });
  findings.checks.desktopStorage = storageSummary;

  // Test switching quality updates estimate.
  const est64 = await page.$eval('[data-ab-estimate]', e => e.textContent);
  await page.click('[data-ab-action="quality"][data-ab-id="96"]');
  await new Promise(r => setTimeout(r, 250));
  const est96 = await page.$eval('[data-ab-estimate]', e => e.textContent);
  await page.click('[data-ab-action="quality"][data-ab-id="32"]');
  await new Promise(r => setTimeout(r, 250));
  const est32 = await page.$eval('[data-ab-estimate]', e => e.textContent);
  findings.checks.estimates = { est32, est64, est96 };

  // Close storage.
  await page.click('[data-ab-action="close"]');

  // ---- Offline Service Worker Cold-Start Test ----
  const swPage = await browser.newPage();
  await swPage.setViewport({ width: 1280, height: 800 });
  await swPage.goto(baseUrl + '/index.html', { waitUntil: 'networkidle2' }).catch(() => {});
  await new Promise(r => setTimeout(r, 1200));
  const swRegistered = await swPage.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false };
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return { supported: true, registered: false };
    return { supported: true, registered: true, scope: reg.scope, active: Boolean(reg.active) };
  });
  findings.checks.serviceWorker = swRegistered;
  if (swRegistered.registered && swRegistered.active) {
    await swPage.setOfflineMode(true);
    await swPage.reload({ waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 700));
    findings.checks.offlineColdStart = await swPage.evaluate(() => ({
      title: document.title,
      hasShell: Boolean(document.querySelector('#auth-view') && document.querySelector('.app-shell'))
    }));
    await swPage.setOfflineMode(false);
  }

  // ---- Mobile QA (390x844) ----
  const mobile = await browser.newPage();
  await mobile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  mobile.on('pageerror', e => findings.errors.push('mobile pageerror: ' + e.message));
  await mobile.goto(baseUrl + '/preview.html', { waitUntil: 'domcontentloaded' });
  await mobile.waitForSelector('.book-card', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 900));
  // Dismiss first-run tour overlay on small viewport if present, then open the first book.
  await mobile.evaluate(() => {
    const close = document.querySelector('[data-tour-close], .reader-tour-close, .tour-close');
    if (close) close.click();
    const card = document.querySelector('.book-card');
    if (card) card.click();
  });
  await mobile.waitForSelector('#reader-dialog[open] [data-voice-picker-open]', { timeout: 10000 });
  // Reproduce a narrator near the end of a long list without triggering a model download.
  const previousVoice = await mobile.$eval('#reader-voice', select => {
    const previous = select.value;
    select.value = 'piper:en_GB-cori-medium';
    return previous;
  });
  for (const [width, height] of [[413, 632], [320, 568], [568, 320]]) {
    await mobile.setViewport({ width, height, isMobile: true, hasTouch: true });
    await mobile.evaluate(() => window.echoVoicePicker.open());
    const reachable = await mobile.evaluate(() => {
      const sheet = document.querySelector('#voice-picker-dialog');
      const controls = ['[data-voice-picker-close]', '[data-voice-picker-apply]',
        '.voice-row.is-selected [data-voice-play="piper:en_GB-cori-medium"]'];
      return controls.every(selector => {
        const el = sheet.querySelector(selector);
        if (!el) return false;
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      });
    });
    assert.ok(reachable, `Voice selection, Close and Apply must remain reachable at ${width}x${height}`);
    await mobile.screenshot({ path: path.join(SHOT_DIR, `voice-picker-${width}x${height}.png`) });
    await mobile.click('[data-voice-picker-close]');
  }
  await mobile.$eval('#reader-voice', (select, value) => { select.value = value; }, previousVoice);
  await mobile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await mobile.click('[data-voice-picker-open]');
  await mobile.waitForSelector('#voice-picker-dialog[open]', { timeout: 5000 });
  await new Promise(r => setTimeout(r, 300));
  await mobile.screenshot({ path: path.join(SHOT_DIR, 'mobile-voice-picker.png') });
  await mobile.click('[data-voice-picker-close]');
  await mobile.evaluate(() => window.echoAudiobook.openStorage(state.books[0].id));
  await mobile.waitForSelector('#audiobook-storage-dialog[open]', { timeout: 5000 });
  await new Promise(r => setTimeout(r, 400));
  await mobile.screenshot({ path: path.join(SHOT_DIR, 'mobile-storage.png') });

  findings.checks.mobileOverflow = await mobile.evaluate(() => {
    const dlg = document.querySelector('#audiobook-storage-dialog');
    const scroll = dlg.querySelector('[data-ab-scroll]');
    return {
      pageScrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      dialogHorizontalOverflow: scroll ? scroll.scrollWidth > scroll.clientWidth + 1 : false
    };
  });

  // Profile controls must work even with a previous reader still in the DOM.
  await mobile.click('[data-ab-action="close"]');
  await mobile.click('[data-close-reader]');
  await mobile.evaluate(() => { location.hash = 'you'; });
  await mobile.waitForSelector('[data-reader-settings-open]', { visible: true, timeout: 5000 });
  await mobile.click('[data-reader-settings-open]');
  await mobile.click('[data-reader-settings-jump="voice"]');
  assert.equal(await mobile.$eval('#voice-picker-dialog[open] [data-voice-lang]', el => el.value), 'all');
  await mobile.click('[data-voice-picker-close]');
  await mobile.click('[data-reader-settings-jump="storage"]');
  const switcher = '#audiobook-storage-dialog[open] [data-ab-book]';
  const books = await mobile.$$eval(switcher + ' option', opts => opts.map(o => [o.value, o.textContent]));
  assert.ok(books.length > 1, 'Profile storage offers all library books');
  const player = await mobile.evaluate(() => state.player);
  await mobile.select(switcher, books.at(-1)[0]);
  assert.equal(await mobile.$eval('.audiobook-book-title', el => el.textContent), books.at(-1)[1]);
  assert.equal(await mobile.evaluate(() => state.player), player, 'Managing storage leaves the current player alone');
  await mobile.click('[data-ab-action="close"]');
  await mobile.click('[data-reader-settings-close]');
  await mobile.evaluate(() => { state.books = []; document.querySelector('[data-profile-storage-open]').click(); });
  assert.match(await mobile.$eval('#audiobook-storage-dialog[open] [data-ab-scroll]', el => el.textContent), /Add a book/);

  console.log(JSON.stringify(findings, null, 2));
} finally {
  await browser.close();
  server.close();
}
