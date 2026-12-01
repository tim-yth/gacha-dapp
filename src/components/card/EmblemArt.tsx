// 卡面主視覺：把 emblems.ts 的星座徽章畫成 SVG（星點 + 細金線 + 四芒主星）。
import { EMBLEMS, EMBLEM_BY_CARD, emblemVertices, sparklePath } from './emblems';

export function EmblemArt({ cardId, className = '' }: { cardId: string; className?: string }) {
  const e = EMBLEMS[EMBLEM_BY_CARD[cardId]];
  if (!e) return null;
  const verts = emblemVertices(e);
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true" focusable="false">
      {e.arcs?.map((d, i) => (
        <path key={'a' + i} d={d} fill="none" stroke="rgba(232,200,120,0.55)" strokeWidth="1" strokeLinecap="round" />
      ))}
      {e.lines.map((pts, i) => (
        <polyline key={i} points={pts} fill="none" stroke="rgba(242,240,232,0.8)" strokeWidth="1" strokeLinejoin="round" strokeLinecap="round" />
      ))}
      {verts.map(([x, y], i) => (
        <circle key={'v' + i} cx={x} cy={y} r="1.1" fill="rgba(242,240,232,0.95)" />
      ))}
      {e.bright.map(([x, y], i) => (
        <path key={'b' + i} d={sparklePath(x, y, 4.2)} fill="#F6E9C6" />
      ))}
    </svg>
  );
}

export function emblemMono(cardId: string): string {
  return EMBLEMS[EMBLEM_BY_CARD[cardId]]?.mono ?? '';
}

export function emblemEn(cardId: string): string {
  return EMBLEMS[EMBLEM_BY_CARD[cardId]]?.en ?? '';
}
