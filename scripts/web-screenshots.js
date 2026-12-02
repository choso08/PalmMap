// Opens the built web version in a phone-sized Chromium and takes screenshots:
// what it looks like, and what failed in the console. Run by web.yml after
// the build, against a local copy served at /PalmMap/ as on GitHub Pages.
// Usage: node scripts/web-screenshots.js <base url> <output folder>
const { chromium } = require('playwright');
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
})();
