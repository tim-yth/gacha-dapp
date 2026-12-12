'use strict';
// node overview.js -> ../overview.png (+ copy to Desktop). Four directions side by side.
const fs = require('fs');
const path = require('path');
const { renderAll } = require('./render');
const ROOT = path.resolve(__dirname, '..');
const DIRS = [
  ['a-blade', 'A 刀鋒 Blade', '粗斜體大寫，像體育博彩一樣有速度感', require('./blade').C],
  ['b-pulse', 'B 聲波 Pulse', 'Vox 是聲音：音軌組成 V，圓潤小寫', require('./pulse').C],
  ['c-card', 'C 卡牌 Card', '每局開一張卡：斜放卡片挖出 V，寬體大寫', require('./card').C],
  ['d-star', 'D 星芒 Star', '延續星匣：V 接住一顆金色星芒', require('./star').C],
];
const uri = (d, f) => 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(ROOT, d, f)).toString('base64');
const others = ['#3B4A6B', '#5B3B6B', '#2F5D50', '#6B4A2F', '#2F4F6B', '#6B2F45', '#4A4F5C', '#355C3B', '#5C5535', '#3B3F6B', '#6B3B3B', '#2F6060', '#504066', '#5E4636', '#36506A'];

function phone(d, C) {
  const cells = [];
  for (let i = 0; i < 16; i++) {
    if (i === 5) {
      cells.push(`<div class="ap"><img src="${uri(d, 'icon.svg')}" class="ic"><span>Voxa Bet</span></div>`);
    } else {
      cells.push(`<div class="ap"><div class="ic" style="background:linear-gradient(160deg,${others[i % 15]},#1d2233)"></div><span>&nbsp;</span></div>`);
    }
  }
  return `<div class="phone"><div class="sb"><b>9:41</b><i></i></div><div class="grid">${cells.join('')}</div>
  <div class="dock">${[0, 1, 2, 3].map((k) => `<div class="ic" style="background:linear-gradient(160deg,${others[k + 6]},#1d2233)"></div>`).join('')}</div></div>`;
}
function site(d, C) {
  return `<div class="browser"><div class="tabs"><div class="tab"><img src="${uri(d, 'icon.svg')}" style="width:16px;height:16px;border-radius:3px">Voxa Bet</div></div>
  <div class="nav" style="background:${C.night}"><img src="${uri(d, 'wordmark-dark.svg')}" style="height:44px;margin-left:-12px;flex:none">
  <div class="sp"></div><span class="ln">登入</span><span class="bt" style="background:${C.accent};color:${C.night}">註冊</span></div>
  <div class="hero" style="background:${C.night}"><div class="ph" style="background:linear-gradient(135deg,${C.accent},${C.accentLo})"></div><div class="ph2"></div><div class="ph2 s"></div></div></div>`;
}
function col([d, name, line, C]) {
  const chip = (hex, label) => `<div class="chip"><i style="background:${hex}"></i><span>${label}<br><b>${hex}</b></span></div>`;
  return `<section>
  <h2>${name}</h2><p>${line}</p>
  <div class="chips">${chip(C.accent, '主色')}${chip(C.night, '深色底')}${chip(C.accentLo, '淺底用主色')}${chip(C.paper, '淺色底')}</div>
  <img class="wm" src="${uri(d, 'wordmark-dark.svg')}"><img class="wm" src="${uri(d, 'wordmark-light.svg')}">
  <div class="icons"><img src="${uri(d, 'icon.svg')}" style="width:180px;height:180px;border-radius:40px">
  <img src="${uri(d, 'icon.svg')}" style="width:64px;height:64px;border-radius:14px">
  <img src="${uri(d, 'icon.svg')}" style="width:32px;height:32px;border-radius:7px">
  <img src="${uri(d, 'icon.svg')}" style="width:16px;height:16px;border-radius:3px"><em>180 / 64 / 32 / 16 px</em></div>
  <div class="ctx">${phone(d, C)}${site(d, C)}</div></section>`;
}
const css = `*{box-sizing:border-box}body{margin:0;width:2640px;background:#15161b;color:#e9eaf0;font-family:-apple-system,"PingFang TC",sans-serif;padding:48px 40px}
header{display:flex;align-items:baseline;gap:24px;margin:0 8px 36px}header h1{font-size:44px;margin:0;font-weight:700}header p{margin:0;color:#9aa0b4;font-size:22px}
main{display:grid;grid-template-columns:repeat(4,1fr);gap:28px}
section{background:#1d1f27;border-radius:28px;padding:28px}h2{margin:0 0 6px;font-size:30px}section>p{margin:0 0 20px;color:#a6abbd;font-size:19px}
.chips{display:flex;gap:14px;margin-bottom:22px}.chip{display:flex;gap:8px;align-items:center;font-size:14px;color:#a6abbd}.chip i{width:30px;height:30px;border-radius:8px;border:1px solid #ffffff22}.chip b{color:#e9eaf0;font-weight:600}
.wm{display:block;width:100%;border-radius:14px;margin-bottom:14px}
.icons{display:flex;align-items:center;gap:22px;margin:22px 0 26px}.icons em{font-style:normal;color:#7d8398;font-size:15px}
.ctx{display:flex;gap:18px;align-items:flex-start}
.phone{width:214px;height:430px;border-radius:40px;padding:16px 14px;background:linear-gradient(170deg,#30335a,#141526 60%,#24172e);border:5px solid #2b2d36;flex:none;position:relative}
.sb{display:flex;justify-content:space-between;font-size:13px;padding:2px 12px 16px}.sb i{width:60px;height:12px;border-radius:6px;background:#ffffff40}
.grid{display:grid;grid-template-columns:repeat(4,1fr);row-gap:14px}.ap{display:flex;flex-direction:column;align-items:center;gap:4px}.ap span{font-size:10px;color:#fff}
.ic{width:40px;height:40px;border-radius:10px;display:block}
.dock{position:absolute;left:12px;right:12px;bottom:12px;height:72px;border-radius:26px;background:#ffffff1f;display:flex;justify-content:space-around;align-items:center}
.browser{flex:1;border-radius:14px;overflow:hidden;background:#2a2c35;min-width:0}.tabs{padding:8px 10px 0;background:#2a2c35}
.tab{display:inline-flex;gap:8px;align-items:center;background:#3a3d48;border-radius:9px 9px 0 0;padding:7px 14px;font-size:13px}
.nav{display:flex;align-items:center;height:58px;padding:0 12px;overflow:hidden}.sp{flex:1}.ln{font-size:13px;margin-right:10px;white-space:nowrap;flex:none}.bt{white-space:nowrap;flex:none;font-size:13px;font-weight:700;padding:7px 14px;border-radius:10px}
.hero{height:300px;padding:22px 16px;border-top:1px solid #ffffff12}.ph{height:120px;border-radius:16px;opacity:.9;margin-bottom:14px}.ph2{height:16px;border-radius:8px;background:#ffffff1c;margin-bottom:10px;width:80%}.ph2.s{width:55%}`;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<header><h1>Voxa Bet 標誌提案</h1><p>四個方向，全部是手繪向量路徑，在任何裝置上看起來都一樣</p></header>
<main>${DIRS.map(col).join('')}</main></body></html>`;
const out = path.join(ROOT, '_preview', 'overview.html');
fs.writeFileSync(out, html);
renderAll([{ html: out, out: path.join(ROOT, 'overview.png'), w: 2640, h: 1200, full: true, wait: 200 }]).then(() => {
  fs.copyFileSync(path.join(ROOT, 'overview.png'), '/Users/tim/Desktop/VoxaBet-logo選項.png');
  console.log('overview done');
});
