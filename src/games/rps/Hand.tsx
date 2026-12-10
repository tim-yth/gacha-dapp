// Stylised hands for 猜拳, drawn pointing up (the opponent's hand is rotated
// 180° by CSS). Materials come from <HandDefs/> (mount once per screen):
// player = glossy blue, opponent = glossy orange.
import type { Hand as HandShape } from '../../../shared/games/rps';

function Finger({ x, y, w, h, rot = 0 }: { x: number; y: number; w: number; h: number; rot?: number }) {
  return (
    <g transform={rot ? `rotate(${rot} ${x + w / 2} ${y + h})` : undefined}>
      <rect className="rps-skin" x={x} y={y} width={w} height={h} rx={w / 2} />
      <rect className="rps-hl" x={x + w * 0.24} y={y + 3.5} width={w * 0.26} height={Math.min(h * 0.42, 15)} rx={w * 0.13} />
    </g>
  );
}

function Knuckle({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g>
      <rect className="rps-skin" x={x} y={y} width={w} height={h} rx={w * 0.48} />
      <ellipse className="rps-hl" cx={x + w * 0.42} cy={y + h * 0.3} rx={w * 0.2} ry={h * 0.15} />
    </g>
  );
}

function Palm({ x, y, w, h, r }: { x: number; y: number; w: number; h: number; r: number }) {
  return (
    <g>
      <rect className="rps-skin" x={34} y={100} width={32} height={36} rx={11} />
      <rect className="rps-skin" x={x} y={y} width={w} height={h} rx={r} />
      <path className="rps-sheen" d={`M${x + 11} ${y + 12} Q${x + w / 2} ${y + 4} ${x + w - 13} ${y + 12}`} />
    </g>
  );
}

function Thumb({ x, y, w, h, rot }: { x: number; y: number; w: number; h: number; rot: number }) {
  return (
    <g transform={`rotate(${rot} ${x + h / 2} ${y + h / 2})`}>
      <rect className="rps-skin" x={x} y={y} width={w} height={h} rx={h / 2} />
      <rect className="rps-hl" x={x + w - 15} y={y + 3} width={10} height={h * 0.3} rx={3} />
    </g>
  );
}

function Shape({ shape }: { shape: HandShape }) {
  if (shape === 'paper') {
    return (
      <>
        <Thumb x={5} y={63} w={34} h={15} rot={-38} />
        <Palm x={23} y={54} w={54} h={54} r={20} />
        <Finger x={25} y={17} w={12.5} h={50} rot={-8} />
        <Finger x={38.5} y={8} w={12.5} h={57} rot={-2.5} />
        <Finger x={52} y={11} w={12.5} h={54} rot={3} />
        <Finger x={65.5} y={25} w={11} h={42} rot={10} />
      </>
    );
  }
  if (shape === 'scissors') {
    return (
      <>
        <Palm x={22} y={50} w={56} h={58} r={19} />
        <Finger x={27} y={6} w={13} h={58} rot={-15} />
        <Finger x={43} y={8} w={13} h={56} rot={13} />
        <Knuckle x={56} y={42} w={13} h={22} />
        <Knuckle x={67} y={47} w={11.5} h={19} />
        <Thumb x={27} y={66} w={36} h={15} rot={-10} />
      </>
    );
  }
  return (
    <>
      <Palm x={20} y={46} w={60} h={62} r={20} />
      <Knuckle x={21} y={34} w={15} h={25} />
      <Knuckle x={35.5} y={31} w={15} h={26} />
      <Knuckle x={50} y={32} w={15} h={25} />
      <Knuckle x={64.5} y={36} w={13.5} h={23} />
      <Thumb x={23} y={62} w={42} h={16} rot={-9} />
    </>
  );
}

/** Gradients for both sides. Mount once (hidden). */
export function HandDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="rps-fill-you" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--sys-cyan) 50%, var(--sys-blue))' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--sys-indigo) 65%, var(--sys-blue))' }} />
        </linearGradient>
        <linearGradient id="rps-fill-opp" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'color-mix(in srgb, var(--sys-yellow) 40%, var(--sys-orange))' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in srgb, var(--sys-pink) 55%, var(--sys-orange))' }} />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function HandArt({ shape, side, className }: { shape: HandShape; side: 'you' | 'opp'; className?: string }) {
  return (
    <svg className={`rps-hand ${className ?? ''}`} data-side={side} viewBox="0 0 100 136" aria-hidden="true">
      <Shape shape={shape} />
    </svg>
  );
}
