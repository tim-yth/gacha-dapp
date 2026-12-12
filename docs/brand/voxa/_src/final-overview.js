'use strict';
// node final-overview.js -> ../final/overview.png (+ copy to Desktop)
const fs = require('fs');
const path = require('path');
const { renderAll } = require('./render');
const { C } = require('./final');
const DIR = path.resolve(__dirname, '..', 'final');
const uri = (f) => 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(DIR, f)).toString('base64');

const chip = (hex, name) => `<div class="chip"><i style="background:${hex}"></i><span>${name}<b>${hex}</b></span></div>`;
const others = ['#3B4A6B', '#5B3B6B', '#2F5D50', '#6B4A2F', '#2F4F6B', '#6B2F45', '#4A4F5C', '#355C3B', '#5C5535', '#3B3F6B', '#6B3B3B', '#2F6060'];
const phone = () => {
  const cells = [];
  for (let i = 0; i < 16; i++) {
    cells.push(i === 6
      ? `<div class="ap"><img class="ic" src="${uri('icon.svg')}"><span>Voxa Bet</span></div>`
      : `<div class="ap"><div class="ic" style="background:linear-gradient(160deg,${others[i % 12]},#1d2233)"></div><span>&nbsp;</span></div>`);
  }
  return `<div class="phone"><div class="sb"><b>9:41</b><i></i></div><div class="grid">${cells.join('')}</div></div>`;
};
const browser = (theme) => {
  const dark = theme === 'dark';
  const bg = dark ? C.night : C.paper, fg = dark ? '#fff' : C.ink, acc = dark ? C.cyan : C.cyanLo;
  return `<div class="browser ${theme}"><div class="tabs"><div class="tab"><img src="${uri('favicon.svg')}" width="16" height="16">Voxa Bet</div></div>
  <div class="nav" style="background:${bg};color:${fg}"><img src="${uri(dark ? 'wordmark-dark-clear.svg' : 'wordmark-light-clear.svg')}" style="height:30px">
  <div class="sp"></div><span>登入</span><span class="bt" style="background:${acc};color:${dark ? C.night : '#fff'}">開始玩</span></div>
  <div class="hero" style="background:${bg}"><div class="ph" style="background:linear-gradient(120deg,${acc},${dark ? '#0B3B52' : '#BFE9F7'})"></div><div class="ph2" style="background:${dark ? '#12232E' : '#E2EBF0'}"></div></div></div>`;
};
const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:2000px;background:#101317;color:#e8ecf0;font-family:-apple-system,"PingFang TC",sans-serif;padding:56px}
h1{font-size:46px;margin:0 0 6px}header p{margin:0 0 36px;color:#9aa6b2;font-size:21px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-bottom:28px}
.card{background:#181d23;border-radius:28px;padding:30px}.card h2{margin:0 0 18px;font-size:22px;color:#9aa6b2;font-weight:600}
.wm{display:block;width:100%;border-radius:18px}
.icons{display:flex;align-items:flex-end;gap:26px}.icons figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:10px;color:#7f8b98;font-size:14px}
.light-strip{background:#F1F6F9;border-radius:16px;padding:18px 22px;display:flex;gap:22px;align-items:center;margin-top:22px}
.chips{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px}.chip{display:flex;gap:12px;align-items:center;font-size:15px;color:#9aa6b2}
.chip i{width:46px;height:46px;border-radius:12px;border:1px solid #ffffff26;flex:none}.chip b{display:block;color:#e8ecf0;font-size:17px;margin-top:2px}
.ctx{display:flex;gap:24px;align-items:flex-start}
.phone{width:230px;height:420px;border-radius:42px;padding:18px 14px;background:linear-gradient(170deg,#28406a,#101826 60%,#1d2a3a);border:5px solid #2b313a;flex:none}
.sb{display:flex;justify-content:space-between;font-size:13px;padding:0 12px 18px}.sb i{width:56px;height:12px;border-radius:6px;background:#ffffff40}
.grid{display:grid;grid-template-columns:repeat(4,1fr);row-gap:16px}.ap{display:flex;flex-direction:column;align-items:center;gap:5px}.ap span{font-size:10px;color:#fff}
.ic{width:44px;height:44px;border-radius:11px;display:block}
.bcol{flex:1;display:flex;flex-direction:column;gap:18px;min-width:0}
.browser{border-radius:14px;overflow:hidden;background:#2a2f37}.browser.light{background:#dfe4e9}.tabs{padding:8px 10px 0}
.tab{display:inline-flex;gap:8px;align-items:center;background:#3b414b;border-radius:9px 9px 0 0;padding:8px 16px;font-size:13px}.light .tab{background:#fff;color:#222}
.nav{display:flex;align-items:center;gap:18px;padding:14px 22px;font-size:15px}.sp{flex:1}.bt{padding:8px 16px;border-radius:999px;font-weight:700}
.hero{padding:0 22px 22px;display:flex;gap:14px}.ph{height:84px;flex:2;border-radius:14px}.ph2{height:84px;flex:1;border-radius:14px}
.note{color:#9aa6b2;font-size:17px;line-height:1.6;margin:0}
</style><body>
<header><h1>Voxa Bet 標誌定稿</h1><p>B 的音軌 V 圖示 ＋ A 的粗斜體字標。圖示跟字母同為 12° 斜角，看起來是同一套。</p></header>
<div class="row"><div class="card"><h2>深色底</h2><img class="wm" src="${uri('wordmark-dark.svg')}"></div>
<div class="card"><h2>淺色底</h2><img class="wm" src="${uri('wordmark-light.svg')}"></div></div>
<div class="row"><div class="card"><h2>App 圖示與網頁小圖示</h2><div class="icons">
<figure><img src="${uri('icon.svg')}" width="180" height="180" style="border-radius:40px">180</figure>
<figure><img src="${uri('icon.svg')}" width="64" height="64" style="border-radius:14px">64</figure>
<figure><img src="${uri('icon-maskable.svg')}" width="96" height="96" style="border-radius:50%">圓形遮罩</figure>
<figure><img src="${uri('favicon.svg')}" width="32" height="32">32</figure>
<figure><img src="${uri('favicon.svg')}" width="16" height="16">16</figure></div>
<div class="light-strip"><img src="${uri('favicon.svg')}" width="16" height="16"><img src="${uri('favicon.svg')}" width="32" height="32">
<img src="${uri('mark-light.svg')}" style="height:40px"><img src="${uri('wordmark-light-clear.svg')}" style="height:40px"><img src="${uri('wordmark-light-clear.svg')}" style="height:22px"></div></div>
<div class="card"><h2>色碼</h2><div class="chips">${chip(C.cyan, '主色・訊號青')}${chip(C.cyanLo, '淺底用青')}${chip(C.night, '深色底')}
${chip(C.white, '深底文字')}${chip(C.ink, '淺底文字')}${chip(C.paper, '淺色底')}</div>
<p class="note" style="margin-top:22px">深色底：圖示與 BET 用 #20D6FF，VOXA 白色。<br>淺色底：圖示與 BET 用 #0091C2，VOXA 用 #0A1D29。<br>彩色底或照片上：整組改純白（wordmark-white.svg）。</p></div></div>
<div class="card"><h2>實際使用</h2><div class="ctx">${phone()}<div class="bcol">${browser('dark')}${browser('light')}</div></div></div>
</body>`;

async function main() {
  const file = path.join(DIR, '_overview.html');
  fs.writeFileSync(file, html);
  const out = path.join(DIR, 'overview.png');
  await renderAll([{ html: file, out, w: 2000, h: 1600, full: true, wait: 200 }]);
  fs.unlinkSync(file);
  fs.copyFileSync(out, '/Users/tim/Desktop/VoxaBet-logo定稿.png');
  console.log('wrote', out);
}
main().catch((e) => { console.error(e); process.exit(1); });
