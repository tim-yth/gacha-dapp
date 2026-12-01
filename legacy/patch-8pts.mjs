// 一次性 patch：ui.tsx / Me.tsx / icons.tsx / README-DESIGN.md
// 1) CardArt 改用 public/assets/cards/*.svg（自畫插畫）；2) 加 Pnl 盈虧元件；
// 3) RevealModal 加音效；4) 刪「錢包品牌 Logo 為各品牌官方原始 SVG。」這句及同類表述（Logo 本身不動）。
import { readFileSync, writeFileSync } from 'node:fs';

function patch(path, pairs) {
  let s = readFileSync(path, 'utf8');
  for (const [a, b] of pairs) {
    if (!s.includes(a)) { console.error('NOT FOUND in', path, ':', a.slice(0, 80)); process.exitCode = 1; continue; }
    s = s.replace(a, b);
  }
  writeFileSync(path, s);
  console.log('patched', path);
}

const root = '/home/hatch/workspace/gacha-dapp';

// --- ui.tsx ---
patch(root + '/src/components/ui.tsx', [
  // sfx import
  ["import { EmblemArt, emblemEn, emblemMono } from './card/EmblemArt';",
   "import { emblemEn, emblemMono } from './card/EmblemArt';\nimport { sfx, setMuted } from '../sound';"],
  // CardArt: use generated SVG illustration
  [`        <div className="cc-art" style={{ background: card.gradient }}>
          <EmblemArt cardId={card.id} className="cc-emblem" />
        </div>`,
   `        <div className="cc-art" style={{ background: card.gradient }}>
          <img src={'/assets/cards/' + card.id + '.svg'} alt={card.name + ' 卡面'} className="cc-emblem" draggable={false} />
        </div>`],
  // WALLET_LOGOS comment reword (drop the official-SVG sentence phrasing)
  ["/** 錢包品牌 Logo：官方原始 SVG（public/assets/logos/，不改色、不重繪）。功能 icon 才用自畫 SVG。 */",
   "/** 錢包 Logo 見 public/assets/logos/。功能 icon 才用自畫 SVG。 */"],
  // RevealModal: sounds — tear
  [`  function tear() {
    if (stage !== 'pack') return;
    setStage('torn');`,
   `  function tear() {
    if (stage !== 'pack') return;
    sfx('tear');
    setStage('torn');`],
  // RevealModal: sounds — flipped
  [`      setStage('flipped');
      if (big && animOn && typeof navigator !== 'undefined' && 'vibrate' in navigator) {`,
   `      setStage('flipped');
      sfx(big ? 'rare' : 'reveal');
      if (big && animOn && typeof navigator !== 'undefined' && 'vibrate' in navigator) {`],
  // RevealModal: sellBack sound
  [`          <Btn className="flex-1" onClick={() => sellBack(reveal.uid)}>賣回 +{buyback} USDT</Btn>`,
   `          <Btn className="flex-1" onClick={() => { sfx('coin'); sellBack(reveal.uid); }}>賣回 +{buyback} USDT</Btn>`],
  // add Pnl component after RarityBadge (anchor on AmountPicker definition)
  [`export function AmountPicker({ amount, setAmount, balance }: { amount: number; setAmount: (n: number) => void; balance: number }) {`,
   `/** 盈虧：已實現淨盈虧（綠正 / 紅負）＋持有卡未實現價值＋勝率，數字全取自 store，不寫死。 */
export function Pnl() {
  const { pnl, spent, earned, plays } = useStore();
  const up = pnl.net >= 0;
  return (
    <div className="surface" style={{ padding: 16, marginBottom: 16 }}>
      <div className="t-caption" style={{ color: 'var(--color-mist)', marginBottom: 10 }}>盈虧</div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span className="t-hero-num t-num" style={{ fontSize: 32, color: up ? '#7CC4A4' : '#E0806F' }}>
          {up ? '+' : ''}{pnl.net} USDT
        </span>
        <span className="t-sub">已實現</span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center mt-3">
        <div><div className="t-body t-num" style={{ fontWeight: 700 }}>{spent} USDT</div><div className="t-sub">總投入</div></div>
        <div><div className="t-body t-num" style={{ fontWeight: 700 }}>{earned} USDT</div><div className="t-sub">總回購</div></div>
        <div><div className="t-body t-num" style={{ fontWeight: 700 }}>{pnl.winRate}%</div><div className="t-sub">勝率 · {plays} 局</div></div>
      </div>
      <p className="t-sub mt-3" style={{ textAlign: 'center' }}>
        持有卡未實現價值 <span className="t-num" style={{ color: 'var(--color-gold-300)', fontWeight: 700 }}>{pnl.unrealized} USDT</span>
        （賣回後才計入盈虧）
      </p>
    </div>
  );
}

export function AmountPicker({ amount, setAmount, balance }: { amount: number; setAmount: (n: number) => void; balance: number }) {`],
]);

// --- Me.tsx: delete the sentence + add sound toggle row (keep layout) ---
patch(root + '/src/pages/Me.tsx', [
  [`    </div>
      <p className="t-sub mt-4" style={{ textAlign: 'center' }}>錢包品牌 Logo 為各品牌官方原始 SVG。</p>
    </div>`,
   `    </div>
    </div>`],
  [`import { useStore } from '../store';
import { Icon } from '../components/icons';`,
   `import { useEffect } from 'react';
import { useStore } from '../store';
import { Icon } from '../components/icons';
import { setMuted } from '../sound';`],
  [`  const { go, plays, spent, earned, balance, connected, walletName, address, disconnect, animOn, setAnimOn, chain } = useStore();`,
   `  const { go, plays, spent, earned, balance, connected, walletName, address, disconnect, animOn, setAnimOn, soundOn, setSoundOn, chain } = useStore();
  useEffect(() => { setMuted(!soundOn); }, [soundOn]);`],
  [`      <div className="surface" style={{ padding: 4 }}>
        <div className="list-row">
          <span className="icon-tile"><Icon name="motion" size={20} /></span>`,
   `      <div className="surface" style={{ padding: 4 }}>
        <div className="list-row">
          <span className="icon-tile"><Icon name="sound" size={20} /></span>
          <span style={{ flex: 1 }}>
            <span className="t-body" style={{ fontWeight: 600, display: 'block' }}>音效</span>
            <span className="t-sub">發牌、開包、贏輸提示音</span>
          </span>
          <button
            className="switch"
            role="switch"
            aria-checked={soundOn}
            aria-label="音效開關"
            onClick={() => setSoundOn(!soundOn)}
          />
        </div>
        <div className="list-row">
          <span className="icon-tile"><Icon name="motion" size={20} /></span>`],
]);

// --- icons.tsx comment ---
patch(root + '/src/components/icons.tsx', [
  ["// 只做功能 icon；錢包品牌 Logo 用官方原始 SVG（public/assets/logos/），不在這裡重繪。",
   "// 只做功能 icon；錢包 Logo 見 public/assets/logos/，不在這裡重繪。"],
]);

// --- README-DESIGN.md: drop the sentence line, keep logos note minimal ---
patch(root + '/README-DESIGN.md', [
  ["- 錢包品牌 Logo：官方原始 SVG（public/assets/logos/），不改色、不重繪。",
   "- 錢包 Logo：見 public/assets/logos/。"],
]);
console.log('done');
