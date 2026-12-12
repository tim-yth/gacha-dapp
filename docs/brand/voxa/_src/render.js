'use strict';
// Rasterise SVG/HTML to PNG previews with headless Chrome (playwright-core).
// CLI: node render.js file.svg out.png width height [background]
//      node render.js page.html out.png width height
const fs = require('fs');
const path = require('path');
const { chromium } = require('/Users/tim/Desktop/gacha-dapp/node_modules/playwright-core');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function svgPage(file, w, h, bg) {
  const data = Buffer.from(fs.readFileSync(file)).toString('base64');
  return `<!doctype html><html><body style="margin:0;background:${bg || 'transparent'}">` +
    `<img src="data:image/svg+xml;base64,${data}" style="display:block;width:${w}px;height:${h}px"></body></html>`;
}

async function renderAll(jobs) {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  try {
    for (const j of jobs) {
      const page = await browser.newPage({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: j.scale || 1 });
      if (j.html) {
        await page.goto('file://' + path.resolve(j.html));
      } else {
        await page.setContent(svgPage(j.svg, j.w, j.h, j.bg));
      }
      await page.waitForTimeout(j.wait || 60);
      await page.screenshot({ path: j.out, fullPage: !!j.full, omitBackground: !j.bg && !j.html });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  const [, , inp, out, w, h, bg] = process.argv;
  const job = { out, w: +w, h: +h, bg };
  if (inp.endsWith('.html')) job.html = inp; else job.svg = inp;
  renderAll([job]).then(() => console.log('wrote', out)).catch((e) => { console.error(e); process.exit(1); });
}
module.exports = { renderAll };
