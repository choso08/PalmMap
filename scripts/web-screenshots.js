// Opens the built web version in a phone-sized Chromium and takes screenshots:
// what it looks like, and what failed in the console. Run by web.yml after
// the build, against a local copy served at /PalmMap/ as on GitHub Pages.
// Usage: node scripts/web-screenshots.js <base url> <output folder>
const { chromium, webkit } = require('playwright');
const fs = require('fs');

(async () => {
  const [base, out] = process.argv.slice(2);
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (const scheme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      colorScheme: scheme,
      locale: 'pt-PT',
      geolocation: { latitude: 38.7139, longitude: -9.1394 }, // Rossio, Lisbon
      permissions: ['geolocation'],
    });
    const page = await context.newPage();
    const log = [];
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(`${m.type()}: ${m.text().slice(0, 300)}`));
    page.on('pageerror', (e) => log.push(`PAGEERROR: ${e.message.slice(0, 400)}`));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForTimeout(12000);
    await page.screenshot({ path: `${out}/${scheme}-1-map.png` });
    // The web notice opens on every start; close it as a person would.
    await page.getByText(/^(Percebi|Got it)$/).click({ timeout: 3000 }).catch(() => undefined);
    // Its fade-out still covers the page for a moment and takes the next tap.
    await page.waitForTimeout(1000);
    // A search, as someone would type it.
    try {
      await page.getByPlaceholder(/Pesquisar aqui|Search here/).click();
      await page.keyboard.type('Rossio', { delay: 80 });
      await page.waitForTimeout(5000);
      await page.screenshot({ path: `${out}/${scheme}-2-search.png` });
      await page.getByText(/Rossio/).nth(1).click();
      await page.waitForTimeout(8000);
      await page.screenshot({ path: `${out}/${scheme}-3-place.png` });
    } catch (e) {
      log.push(`STEP FAILED: ${e.message.slice(0, 200)}`);
    }
    // What a phone's browser does on switching apps: the map's drawing context
    // is taken away and not given back. The map should be made again.
    try {
      await page.evaluate(() => {
        const canvas = document.querySelector('canvas.maplibregl-canvas');
        const gl = canvas && (canvas.getContext('webgl2') || canvas.getContext('webgl'));
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
      });
      await page.waitForTimeout(6000);
      await page.screenshot({ path: `${out}/${scheme}-4-context-lost.png` });
    } catch (e) {
      log.push(`LOST STEP FAILED: ${e.message.slice(0, 200)}`);
    }
    fs.writeFileSync(`${out}/${scheme}-console.txt`, [...new Set(log)].join('\n'));
    console.log(`--- ${scheme}\n${[...new Set(log)].slice(0, 40).join('\n')}`);
    await context.close();
  }
  // As an iPhone in Safari: the notice speaks of the iPhone, not the web.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'pt-PT',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });
    const page = await context.newPage();
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForTimeout(8000);
    await page.screenshot({ path: `${out}/iphone-1-map.png` });
    await context.close();
  }
  await browser.close();
  // As an iPad in Safari (WebKit): the author's iPad stopped drawing the
  // satellite (3 December 2026). Every tile answer and failure is counted by
  // host, at a city zoom and zoomed out.
  try {
    const wk = await webkit.launch();
    const context = await wk.newContext({
      viewport: { width: 1000, height: 750 },
      deviceScaleFactor: 2,
      hasTouch: true,
      locale: 'pt-PT',
      geolocation: { latitude: 38.6400, longitude: -9.2350 }, // Costa da Caparica (public beach)
      permissions: ['geolocation'],
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
    });
    const page = await context.newPage();
    const log = [];
    const hosts = {};
    const count = (url, what) => {
      let h;
      try { h = new URL(url).host; } catch { return; }
      if (h.startsWith('localhost')) return;
      hosts[h] = hosts[h] || {};
      hosts[h][what] = (hosts[h][what] || 0) + 1;
    };
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(`${m.type()}: ${m.text().slice(0, 300)}`));
    page.on('pageerror', (e) => log.push(`PAGEERROR: ${e.message.slice(0, 400)}`));
    page.on('requestfailed', (r) => { count(r.url(), `failed ${r.failure()?.errorText ?? ''}`); });
    page.on('response', (r) => count(r.url(), String(r.status())));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForTimeout(15000);
    await page.screenshot({ path: `${out}/ipad-1-map.png` });
    await page.getByText(/^(Percebi|Got it)$/).click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(1000);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('-');
      await page.waitForTimeout(1500);
    }
    await page.waitForTimeout(12000);
    await page.screenshot({ path: `${out}/ipad-2-zoomed-out.png` });
    console.log(`--- ipad (webkit)\n${[...new Set(log)].slice(0, 40).join('\n')}`);
    for (const [h, c] of Object.entries(hosts)) console.log(`IPAD HOST ${h} ${JSON.stringify(c)}`);
    await context.close();
    await wk.close();
  } catch (e) {
    console.log(`IPAD STEP FAILED: ${e.message.slice(0, 300)}`);
  }
})();
