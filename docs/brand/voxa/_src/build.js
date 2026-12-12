'use strict';
// node build.js [a-blade b-pulse ...]  -> writes SVGs + PNG previews per direction
const fs = require('fs');
const path = require('path');
const { renderAll } = require('./render');
const ROOT = path.resolve(__dirname, '..');
const ALL = { 'a-blade': './blade', 'b-pulse': './pulse', 'c-card': './card', 'd-star': './star' };

function size(svg) {
  const m = svg.match(/width="([\d.]+)" height="([\d.]+)"/);
  return [Math.round(+m[1]), Math.round(+m[2])];
}

async function main() {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ALL);
  const jobs = [];
  for (const id of ids) {
    const mod = require(ALL[id]);
    const dir = path.join(ROOT, id);
    fs.mkdirSync(dir, { recursive: true });
    const files = { 'icon.svg': mod.icon(), 'wordmark-dark.svg': mod.wordmark('dark'), 'wordmark-light.svg': mod.wordmark('light') };
    for (const [name, svg] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), svg);
      const [w, h] = size(svg);
      const base = name.replace('.svg', '');
      if (name === 'icon.svg') {
        jobs.push({ svg: path.join(dir, name), out: path.join(dir, 'icon-1024.png'), w: 1024, h: 1024 });
        jobs.push({ svg: path.join(dir, name), out: path.join(dir, 'icon-180.png'), w: 180, h: 180 });
        jobs.push({ svg: path.join(dir, name), out: path.join(dir, 'icon-32.png'), w: 32, h: 32 });
      } else {
        jobs.push({ svg: path.join(dir, name), out: path.join(dir, base + '.png'), w: w * 2, h: h * 2 });
      }
    }
  }
  await renderAll(jobs);
  console.log('built', ids.join(', '), '->', jobs.length, 'png');
}
main().catch((e) => { console.error(e); process.exit(1); });
