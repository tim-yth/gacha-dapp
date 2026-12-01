// Temporary visual preview for the card components (dev only, removed before hand-off).
import { createRoot } from 'react-dom/client';
import type { CSSProperties } from 'react';
import '../../../index.css';
import { DealArea, feltBackground, Hand, PlayingCard, Shoe, TablePrint, TotalChip } from '../index';

const q = new URLSearchParams(location.search);
const view = q.get('view') ?? 'grid';
const hue = q.get('hue') ?? 'var(--sys-green)';

function Grid() {
  const ranks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: 12, '--card-w': '68px' } as CSSProperties}>
      {[0, 1, 2, 3].flatMap((s) => ranks.map((r) => <PlayingCard key={s * 13 + r} card={{ rank: r, suit: s }} faceUp />))}
      <PlayingCard card={null} faceUp={false} />
    </div>
  );
}

function Big() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, padding: 16, '--card-w': '170px' } as CSSProperties}>
      <PlayingCard card={{ rank: 13, suit: 1 }} faceUp />
      <PlayingCard card={{ rank: 12, suit: 0 }} faceUp />
      <PlayingCard card={{ rank: 11, suit: 2 }} faceUp />
      <PlayingCard card={{ rank: 1, suit: 0 }} faceUp />
      <PlayingCard card={{ rank: 10, suit: 3 }} faceUp />
      <PlayingCard card={{ rank: 7, suit: 1 }} faceUp />
      <PlayingCard card={null} faceUp={false} />
    </div>
  );
}

function Table() {
  return (
    <div style={{ width: '100%', height: 480, containerType: 'size', background: feltBackground(hue), position: 'relative', overflow: 'hidden' } as CSSProperties}>
      <DealArea style={{ '--card-w': 'min(21cqw, 24cqh)' } as CSSProperties}>
        <Shoe style={{ right: '6cqw', top: '7cqh' }} />
        <div style={{ position: 'absolute', top: '9cqh', left: 0, right: 0, display: 'grid', justifyItems: 'center', gap: 10 }}>
          <TotalChip label="莊家" value="10" />
          <Hand slots={[{ id: 'd1', card: { rank: 10, suit: 3 }, faceUp: true, dealt: false }, { id: 'd2', card: null, faceUp: false, dealt: false }]} />
        </div>
        <div style={{ position: 'absolute', top: '45cqh', left: '8cqw', right: '8cqw' }}>
          <TablePrint text="BLACKJACK 2.50x · 莊家 17 點停牌" sub="平手退回 · 贏 2.00x" />
        </div>
        <div style={{ position: 'absolute', bottom: '5cqh', left: 0, right: 0, display: 'grid', justifyItems: 'center', gap: 10 }}>
          <Hand slots={[1, 2, 3].map((i) => ({ id: 'p' + i, card: { rank: [7, 1, 12][i - 1], suit: i % 4 }, faceUp: true, dealt: false }))} />
          <TotalChip label="你" value="8 / 18" />
        </div>
      </DealArea>
    </div>
  );
}

function Many() {
  const cards = [2, 9, 13, 4, 1, 7, 11].map((r, i) => ({ id: 'm' + i, card: { rank: r, suit: i % 4 }, faceUp: true, dealt: false }));
  return (
    <div style={{ width: '100%', height: 300, containerType: 'size', background: feltBackground(hue), display: 'grid', alignContent: 'center', gap: 16, '--card-w': 'min(21cqw, 40cqh)' } as CSSProperties}>
      <Hand slots={cards.slice(0, 5)} />
      <Hand slots={cards} maxWidth="90cqw" />
    </div>
  );
}

function App() {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', overflow: 'auto', height: '100vh' }}>
      {view === 'grid' ? <Grid /> : view === 'big' ? <Big /> : view === 'many' ? <Many /> : <Table />}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
