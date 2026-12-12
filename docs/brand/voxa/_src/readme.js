'use strict';
// node readme.js -> <dir>/README.md for each direction
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const D = {
  'a-blade': {
    title: 'A 刀鋒 Blade', mod: './blade',
    idea: '最接近 Stake 的路線：重量級斜體大寫「VOXA」，12° 斜角帶出速度感，字母切口俐落，O 是圓角方框。App 圖示是一個摺起來的緞帶 V：左臂淡紫壓在下面、右臂白色疊在上面，看起來有前後層次，縮到 32px 仍是清楚的 V。小字「BET」用主色貼在基線上，主次分明。',
    use: '適合想要「一看就是遊戲／博彩站」、識別度最強、最不需要解釋的場合。',
    colors: [['主色 Volt Violet', 'accent'], ['淺底用主色', 'accentLo'], ['深色底 Indigo Night', 'night'], ['淺底文字', 'ink'], ['淺色底', 'paper']],
  },
  'b-pulse': {
    title: 'B 聲波 Pulse', mod: './pulse',
    idea: 'Voxa 來自拉丁文 vox（聲音）。五條圓頭音軌由長到短再到長，連起來就是一個 V，同時像一段聲波，也像開獎前跳動的數字條。字標用圓潤幾何小寫「voxa」，後面接小一號的「.bet」，直接把網址變成品牌的一部分。整體比 A 友善、科技感重。',
    use: '適合想走「年輕、社群、像 App 一樣好親近」的感覺，也最容易延伸成動態（音軌可以跳動當載入動畫）。',
    colors: [['主色 Signal Cyan', 'accent'], ['淺底用主色', 'accentLo'], ['深色底 Abyss', 'night'], ['淺底文字', 'ink'], ['淺色底', 'paper']],
  },
  'c-card': {
    title: 'C 卡牌 Card', mod: './card',
    idea: '每局都會開出一張收藏卡，所以圖示就是一張斜放的卡，V 直接從卡面挖空，後面再露出半張卡，像剛抽到的那一刻。字標用寬體大寫「VOXA」，寬扁的比例有卡牌遊戲和收藏品的味道。這個方向不放 BET 字樣，讓卡片本身說明「抽卡、開卡」。',
    use: '適合想把「收藏卡」當成主賣點、跟一般骰子站拉開差異的情況。',
    colors: [['主色 Pull Magenta', 'accent'], ['淺底用主色', 'accentLo'], ['深色底 Plum Night', 'night'], ['淺底文字', 'ink'], ['淺色底', 'paper']],
  },
  'd-star': {
    title: 'D 星芒 Star', mod: './star',
    idea: '延續原本「星匣 StarBox」的記憶：白色 V 像一個開口的匣子，接住一顆金色四芒星。字標「VOXA」字重較收斂、字距較寬，A 拿掉橫槓、改放一顆小星芒，跟圖示呼應。金色也對應收藏卡最高稀有度的「傳說金」。',
    use: '適合想保留舊站老用戶的記憶點，同時往更高級、更有收藏價值的感覺走。',
    colors: [['主色 Legend Gold', 'accent'], ['淺底用主色', 'accentLo'], ['深色底 Vault Navy', 'night'], ['淺底文字', 'ink'], ['淺色底', 'paper']],
  },
};
for (const [id, d] of Object.entries(D)) {
  const C = require(d.mod).C;
  const md = `# Voxa Bet：${d.title}

## 設計理念
${d.idea}

${d.use}

## 色碼
| 用途 | 色碼 |
| --- | --- |
${d.colors.map(([n, k]) => `| ${n} | \`${C[k]}\` |`).join('\n')}
| 白 | \`#FFFFFF\` |

## 檔案
- \`icon.svg\`：App 圖示，1024×1024，滿版方形（iOS 會自動套圓角遮罩），也可直接當 favicon。
- \`wordmark-dark.svg\`：橫式字標，深色底。
- \`wordmark-light.svg\`：橫式字標，淺色底。
- \`*.png\`：預覽圖（icon 1024／180／32，字標 2 倍解析度）。

## 製作說明
所有字母與圖形都是手寫幾何路徑（\`<path>\`），沒有點陣圖、沒有外部字型，任何環境顯示一致。
原始產生程式在 \`../_src/\`：改參數後執行 \`node build.js ${id}\` 重新輸出，\`node overview.js\` 重做總覽圖。
`;
  fs.writeFileSync(path.join(ROOT, id, 'README.md'), md);
}
console.log('readmes written');
