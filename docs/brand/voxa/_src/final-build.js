'use strict';
// node final-build.js -> ../final/*.svg + PNG previews. Then: node final-overview.js
const fs = require('fs');
const path = require('path');
const { renderAll } = require('./render');
const I = require('./final-icons');
const { lockup } = require('./lockup');
const { C } = require('./final');
const OUT = path.resolve(__dirname, '..', 'final');

// Tight, transparent lockup (no padding): height = mark height + 1 px each side.
const clear = (theme, o = {}) => lockup(theme, { pad: 0, H: 122, noBg: true, ...o });

const FILES = {
  'icon.svg': I.icon(),
  'icon-maskable.svg': I.icon({ size: 370 }),
  'favicon.svg': I.favicon(),
  'mark.svg': I.mark(C.cyan),
  'mark-light.svg': I.mark(C.cyanLo),
  'wordmark-dark.svg': lockup('dark').svg,
  'wordmark-light.svg': lockup('light').svg,
  'wordmark-dark-clear.svg': clear('dark').svg,
  'wordmark-light-clear.svg': clear('light').svg,
  'wordmark-white.svg': clear('dark', { mono: C.white }).svg,
};

const size = (svg) => svg.match(/width="([\d.]+)" height="([\d.]+)"/).slice(1).map((n) => Math.round(+n));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const jobs = [];
  for (const [name, svg] of Object.entries(FILES)) {
    const file = path.join(OUT, name);
    fs.writeFileSync(file, svg);
    const base = name.replace('.svg', '');
    if (name === 'icon.svg') for (const z of [1024, 180, 32, 16]) jobs.push({ svg: file, out: path.join(OUT, `icon-${z}.png`), w: z, h: z });
    else if (name === 'favicon.svg') for (const z of [32, 16]) jobs.push({ svg: file, out: path.join(OUT, `favicon-${z}.png`), w: z, h: z });
    else if (name === 'icon-maskable.svg') jobs.push({ svg: file, out: path.join(OUT, 'icon-maskable-512.png'), w: 512, h: 512 });
    else if (name === 'wordmark-dark.svg' || name === 'wordmark-light.svg') {
      const [w, h] = size(svg);
      jobs.push({ svg: file, out: path.join(OUT, base + '.png'), w: w * 2, h: h * 2 });
    }
  }
  await renderAll(jobs);
  console.log('final ->', Object.keys(FILES).length, 'svg,', jobs.length, 'png');
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { FILES, clear };
