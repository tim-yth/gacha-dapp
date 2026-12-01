// Temporary felt swatches (dev only).
import { createRoot } from 'react-dom/client';
import type { CSSProperties } from 'react';
import '../../../index.css';
import { feltBackground, PlayingCard } from '../index';

const q = new URLSearchParams(location.search);
const list: [string, string, number][] = JSON.parse(q.get('f') ?? '[]');

function App() {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, padding: 6, background: 'var(--bg)', minHeight: '100vh' }}>
      {list.map(([name, hue, k]) => (
        <div key={name + k} style={{ height: 190, borderRadius: 14, background: feltBackground(hue, k), display: 'grid', placeItems: 'center', color: '#fff', '--card-w': '54px', position: 'relative' } as CSSProperties}>
          <div style={{ display: 'flex', gap: 6 }}>
            <PlayingCard card={{ rank: 13, suit: 1 }} faceUp />
            <PlayingCard card={null} faceUp={false} />
          </div>
          <span style={{ position: 'absolute', bottom: 6, fontSize: 12, fontWeight: 600, opacity: 0.8 }}>{name} {k}</span>
        </div>
      ))}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
