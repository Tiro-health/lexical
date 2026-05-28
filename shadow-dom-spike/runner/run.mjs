import { chromium, firefox, webkit } from 'playwright';

const URL = 'http://127.0.0.1:8765/index.html?v=3';
const ENGINES = { chromium, firefox, webkit };

const results = {};

for (const [name, browserType] of Object.entries(ENGINES)) {
  const browser = await browserType.launch({ headless: name !== 'webkit' });
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('pageerror', (err) => consoleErrors.push(String(err)));

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.click('#btnAll');
  await page.waitForFunction(() => window.__SPIKE_RESULTS__ && Object.keys(window.__SPIKE_RESULTS__).length >= 6, null, { timeout: 5000 });

  const summary = await page.evaluate(() => window.__SPIKE_RESULTS__);
  const userAgent = await page.evaluate(() => navigator.userAgent);
  const hasGetComposedRanges = await page.evaluate(() => 'getComposedRanges' in Selection.prototype);
  const h4Lines = await page.evaluate(() => {
    const pre = document.getElementById('log');
    return Array.from(pre.querySelectorAll('span'))
      .map((s) => s.textContent)
      .filter((t) => /^\s+(move|extend)\//.test(t))
      .map((t) => t.replace(/\n$/, ''));
  });

  results[name] = { userAgent, hasGetComposedRanges, summary, h4Lines, pageErrors: consoleErrors };
  await browser.close();
}

console.log(JSON.stringify(results, null, 2));
