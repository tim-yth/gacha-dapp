// Phone screenshots with the system Chrome (no browser download needed).
//
//   node scripts/shoot.mjs --url http://127.0.0.1:5173/#/games --out /tmp/shots/games.png
//        [--scheme light|dark] [--full] [--wait 1200] [--width 390 --height 844]
//        [--click "css selector"]... [--tap-text "開始"]... [--after-wait 900]
//
// Steps run in order: load → wait → each --click / --tap-text (with --after-wait between) → screenshot.
// Prints console errors and page errors so broken screens are obvious.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opts = { url: 'http://127.0.0.1:5173/', out: '/tmp/shots/shot.png', scheme: 'light', full: false, wait: 1200, width: 390, height: 844, afterWait: 900, steps: [] };
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const v = argv[i + 1];
  if (a === '--url') { opts.url = v; i++; }
  else if (a === '--out') { opts.out = v; i++; }
  else if (a === '--scheme') { opts.scheme = v; i++; }
  else if (a === '--full') opts.full = true;
  else if (a === '--wait') { opts.wait = Number(v); i++; }
  else if (a === '--width') { opts.width = Number(v); i++; }
  else if (a === '--height') { opts.height = Number(v); i++; }
  else if (a === '--after-wait') { opts.afterWait = Number(v); i++; }
  else if (a === '--click') { opts.steps.push({ click: v }); i++; }
  else if (a === '--tap-text') { opts.steps.push({ text: v }); i++; }
}

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({
  viewport: { width: opts.width, height: opts.height },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  colorScheme: opts.scheme === 'dark' ? 'dark' : 'light',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.1 Mobile/15E148 Safari/604.1',
});
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
await page.goto(opts.url, { waitUntil: 'networkidle' }).catch((e) => problems.push('goto: ' + e.message));
await page.waitForTimeout(opts.wait);
for (const s of opts.steps) {
  try {
    if (s.click) await page.locator(s.click).first().click({ timeout: 4000 });
    else await page.getByText(s.text, { exact: false }).first().click({ timeout: 4000 });
  } catch (e) {
    problems.push(`step ${JSON.stringify(s)} failed: ${e.message.split('\n')[0]}`);
  }
  await page.waitForTimeout(opts.afterWait);
}
fs.mkdirSync(path.dirname(opts.out), { recursive: true });
await page.screenshot({ path: opts.out, fullPage: opts.full });
await browser.close();
console.log(JSON.stringify({ out: opts.out, problems }, null, 1));
