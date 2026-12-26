const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.LERN_PLAYWRIGHT || 'playwright');

const appDir = process.env.LERN_APP_DIR || path.join(__dirname, '..');
const outputDir = fs.mkdtemp(path.join(require('node:os').tmpdir(), 'lernzeit-regression-'));
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json' };
const errors = [];

async function serve() {
  const server = createServer(async (req, res) => {
    const requested = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = path.join(appDir, requested === '/' ? 'index.html' : path.basename(requested));
    try {
      res.setHeader('Content-Type', `${mime[path.extname(file)] || 'application/octet-stream'}`);
      res.end(await fs.readFile(file));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return server;
}

async function checkPage(page, expectedId) {
  await page.locator(`#${expectedId}.page`).waitFor({ state: 'visible' });
  assert.equal(await page.locator('h1:visible').count(), 1);
  assert.equal(await page.locator('.main-nav button[aria-current="page"]').getAttribute('data-page'), expectedId);
  assert.equal(await page.locator('.page:visible').count(), 1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 1, `${expectedId} has ${overflow}px of page overflow at ${page.viewportSize().width}px`);
}

async function navigate(page, id) {
  await page.locator(`.main-nav [data-page="${id}"]`).click();
  await checkPage(page, id);
}

async function download(page, id) {
  const [result] = await Promise.all([page.waitForEvent('download'), page.locator(`#${id}`).click()]);
  return { name: result.suggestedFilename(), data: await fs.readFile(await result.path(), 'utf8') };
}

async function main() {
  const screenshotDir = await outputDir;
  const server = process.argv.includes('--http') ? await serve() : null;
  const url = server ? `http://127.0.0.1:${server.address().port}/` : pathToFileURL(path.join(appDir, 'index.html')).href;
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await fs.mkdir(screenshotDir, { recursive: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'light', timezoneId: 'Europe/Berlin' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.install();
    await page.goto(url, { waitUntil: 'load', timeout: 15000 });
    await checkPage(page, 'fokus');
    assert.equal(await page.locator('#clock').textContent(), '00:00:00');
    assert.ok(await page.locator('use').evaluateAll(icons => icons.every(icon => document.querySelector(icon.getAttribute('href')))));
    assert.match(await page.locator('.garden-banner').evaluate(el => getComputedStyle(el).backgroundImage), /lerngarten\.webp/);
    await page.screenshot({ path: path.join(screenshotDir, 'desktop.png'), fullPage: true });

    await page.locator('#theme').click();
    assert.equal(await page.locator('body.dark').count(), 1);
    assert.equal(await page.locator('#theme-label').textContent(), 'Tagmodus');
    await page.waitForTimeout(220);
    await page.screenshot({ path: path.join(screenshotDir, 'dark.png'), fullPage: true });
    await page.reload();
    assert.equal(await page.locator('body.dark').count(), 1);
    await page.locator('#theme').click();

    await page.locator('#mode-countdown').click();
    assert.equal(await page.locator('#mode-countdown').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#clock').textContent(), '00:25:00');
    await page.locator('#subject').fill('Festpunkte');
    await page.locator('[data-plant="bonsai"]').click();
    await page.locator('#goal').selectOption('30');
    await page.locator('#start').click();
    assert.equal(await page.locator('#timer-status').textContent(), 'Läuft');
    await page.clock.fastForward(10000);
    await page.locator('#start').click();
    assert.equal(await page.locator('#timer-status').textContent(), 'Pausiert');
    const pausedAt = await page.locator('#clock').textContent();
    await page.clock.fastForward(5000);
    assert.equal(await page.locator('#clock').textContent(), pausedAt);
    await page.locator('#start').click();
    await page.clock.fastForward(25 * 60000);
    assert.equal(await page.locator('#clock').textContent(), '00:00:00');
    assert.equal(await page.locator('#timer-status').textContent(), 'Pausiert');
    await page.locator('#finish').click();
    assert.equal(await page.locator('#garden-number').textContent(), '1');
    assert.equal(await page.locator('.slot.grown').getAttribute('aria-label'), 'Bonsai');
    assert.equal(await page.locator('#streak').textContent(), '1 Tag');
    await navigate(page, 'fortschritt');
    assert.match(await page.locator('#history').textContent(), /Festpunkte/);
    await page.screenshot({ path: path.join(screenshotDir, 'fortschritt.png'), fullPage: true });

    await navigate(page, 'lernen');
    await page.locator('#new-deck').click();
    await page.locator('#deck-title').fill('UI-Test');
    await page.locator('#deck-notes').fill('Eigenes Lernmaterial');
    await page.locator('#deck-cards').fill('2 + 2? | Vier');
    await page.locator('#deck-form button[type="submit"]').click();
    const deck = page.locator('#decks article', { hasText: 'UI-Test' });
    await deck.locator('[data-learn]').click();
    await page.locator('#reveal').click();
    assert.equal(await page.locator('.answer').textContent(), 'Vier');
    await page.locator('[data-grade="good"]').click();
    await page.locator('#close-study').click();
    await page.screenshot({ path: path.join(screenshotDir, 'lernen.png'), fullPage: true });

    await navigate(page, 'kalender');
    await page.locator('.calendar-export-settings summary').click();
    await page.locator('#cal-export-auto').uncheck();
    await page.locator('.calendar-export-settings summary').click();
    await page.locator('#new-exam').click();
    await page.locator('#exam-title').fill('Lerntermin');
    await page.locator('#exam-form button[type="submit"]').click();
    assert.match(await page.locator('#exam-list').textContent(), /Lerntermin/);
    assert.match(await page.locator('#next-exam').textContent(), /Lerntermin/);
    await page.locator('#view-week').click();
    assert.equal(await page.locator('#calendar-grid .calendar-day').count(), 7);
    await page.locator('#view-month').click();
    await page.screenshot({ path: path.join(screenshotDir, 'kalender.png'), fullPage: true });
    await page.locator('.calendar-export-settings summary').click();
    await page.locator('#cal-export-all').click();
    await page.locator('#cal-export-share').click();
    const ics = await download(page, 'cal-export-download');
    assert.equal(ics.name, 'Lernzeit-Termine.ics');
    assert.match(ics.data, /SUMMARY:Lerntermin/);
    const reminders = await download(page, 'reminders-download');
    assert.equal(reminders.name, 'Lernzeit-Erinnerungen.txt');
    assert.match(reminders.data, /Lerntermin\|/);
    await page.locator('#cal-export-later').click();

    await navigate(page, 'daten');
    const backup = await download(page, 'export');
    const saved = JSON.parse(backup.data);
    assert.equal(saved.data.sessions[0].subject, 'Festpunkte');
    assert.equal(saved.data.exams[0].title, 'Lerntermin');
    assert.ok(saved.data.decks.find(deck => deck.title === 'UI-Test').cards[0].srs);
    await page.locator('#import').setInputFiles({ name: 'sicherung.json', mimeType: 'application/json', buffer: Buffer.from(backup.data) });
    await page.locator('#confirm-restore').click();
    await page.reload();
    await navigate(page, 'fokus');
    assert.equal(await page.locator('#garden-number').textContent(), '1');
    assert.equal(await page.locator('#goal').inputValue(), '30');

    if (server) {
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      assert.ok(await page.evaluate(async () => Boolean(await caches.match('./lerngarten.webp'))));
      await context.setOffline(true);
      await page.reload();
      await checkPage(page, 'fokus');
      assert.equal(await page.locator('#garden-number').textContent(), '1');
      await context.setOffline(false);
      console.log('Service worker cache and offline reload passed');
    }
    console.log('Timer, garden, study, calendar, ICS, reminders, backup and restore passed');

    for (const width of [320, 390, 650, 768, 860, 920, 1100]) {
      const compact = await browser.newPage({ viewport: { width, height: 844 }, colorScheme: 'light', isMobile: width <= 650, hasTouch: width <= 650, reducedMotion: 'reduce', timezoneId: 'Europe/Berlin' });
      compact.on('pageerror', error => errors.push(error.message));
      await compact.goto(url, { waitUntil: 'load', timeout: 15000 });
      await checkPage(compact, 'fokus');
      const bounds = await compact.locator('#timer-card').boundingBox();
      const garden = await compact.locator('.garden-card').boundingBox();
      if (width <= 650) assert.ok(bounds.y < garden.y);
      if (width === 390 || width === 320) {
        await compact.screenshot({ path: path.join(screenshotDir, `mobile-${width}.png`), fullPage: true });
        await compact.screenshot({ path: path.join(screenshotDir, `viewport-${width}.png`) });
      }
      for (const id of ['lernen', 'fortschritt', 'kalender', 'daten']) await navigate(compact, id);
      await compact.close();
    }
    assert.deepEqual(errors, []);
    console.log('All pages fit at 320, 390, 650, 768, 860, 920 and 1100px. No browser JavaScript errors.');
  } finally {
    await browser.close();
    if (server) server.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

