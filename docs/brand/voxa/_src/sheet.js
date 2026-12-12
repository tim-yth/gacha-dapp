'use strict';
// node sheet.js <id>  -> _preview/<id>-sheet.png : icon 256/64/32 + both wordmarks, one image for review
const fs = require('fs');
const path = require('path');
const { renderAll } = require('./render');
const ROOT = path.resolve(__dirname, '..');
const ids = process.argv.slice(2);
const id = ids.join('+');
const block = (d) => { const dir = path.join(ROOT, d);
const uri = (f) => 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');
return `
<div style="display:flex;gap:28px;align-items:center;padding:24px">
  <img src="${uri('icon.svg')}" style="width:150px;height:150px;border-radius:34px">
  <img src="${uri('icon.svg')}" style="width:64px;height:64px;border-radius:14px">
  <img src="${uri('icon.svg')}" style="width:32px;height:32px;border-radius:7px">
  <img src="${uri('icon.svg')}" style="width:16px;height:16px;border-radius:3px">
</div>
<div style="display:flex;gap:16px;margin:0 24px 20px"><img src="${uri('wordmark-dark.svg')}" style="height:120px"><img src="${uri('wordmark-light.svg')}" style="height:120px"></div>`; };
const html = `<!doctype html><html><body style="margin:0;width:1400px;background:#1c1c22">${ids.map(block).join('')}</body></html>`;
const out = path.join(ROOT, '_preview', id + '-sheet.html');
fs.writeFileSync(out, html);
renderAll([{ html: out, out: out.replace('.html', '.png'), w: 1400, h: 340 * ids.length }]).then(() => console.log('sheet', id));
