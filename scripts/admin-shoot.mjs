// Screenshots of every dashboard page, computer and phone sizes, against the local dev server
// (npm run dev; the dev build signs in with the admin key instead of Google, see src/admin/firebase.ts).
// node scripts/admin-shoot.mjs [baseUrl] [outDir] [adminKey]     THEME=light|dark (default dark)
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:5181';
const OUT = process.argv[3] ?? '/tmp/admin-shots';
const KEY = process.argv[4] ?? 'admin-local-key-1234567890';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const THEME = process.env.THEME === 'light' ? 'light' : 'dark';

const PAGES = [
  ['overview', '/admin'],
  ['games', '/admin/games'],
  ['players', '/admin/players'],
  ['player', null],
  ['money', '/admin/money'],
  ['live', '/admin/live'],
  ['system', '/admin/system'],
];

fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
for (const [label, size] of [
  ['desktop', { width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false }],
  ['phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }],
]) {
  const ctx = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: size.deviceScaleFactor,
    isMobile: size.isMobile,
    hasTouch: size.hasTouch,
    colorScheme: THEME,
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label} console: ${m.text()}`));
  if (!only || only.includes('login')) {
    await page.goto(`${BASE}/admin`);
    await page.evaluate((t) => localStorage.setItem('starbox:admin-theme', t), THEME);
    await page.goto(`${BASE}/admin`);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/${THEME}-${label}-login.png` });
  }
  await page.goto(`${BASE}/admin`);
  await page.evaluate(([k, t]) => {
    localStorage.setItem('starbox:admin-dev-key', k);
    localStorage.setItem('starbox:admin-theme', t);
  }, [KEY, THEME]);
  for (const [name, path] of PAGES) {
    if (only && !only.includes(name)) continue;
    if (path) await page.goto(`${BASE}${path}`);
    else {
      await page.goto(`${BASE}/admin/players`);
      await page.waitForTimeout(1200);
      const first = (await page.$('table tbody tr[data-click]')) ?? (await page.$('.adm-rows button.adm-row'));
      if (first) await first.click();
    }
    await page.waitForSelector('.adm-stack, .adm-card', { timeout: 20_000 }).catch(() => undefined);
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/${THEME}-${label}-${name}.png`, fullPage: true });
  }
  await ctx.close();
}
await browser.close();
console.log(errors.length ? errors.join('\n') : 'no page errors');
