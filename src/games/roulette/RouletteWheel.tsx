// European roulette wheel: static bowl + rotating head (pockets, numbers, cone,
// turret) + a ball with its own physics. One rAF loop drives both; the parent
// controls it through an imperative handle:
//   spinUp()  — wheel speeds up, the ball is launched on the track (instant feedback)
//   land(n)   — plan the ball's flight so it drops, rattles across a couple of
//               pockets and settles in pocket n; resolves when it has settled
//   place(n)  — reduced motion: show the ball in pocket n without travel
//   cancel()  — the round failed to start: stop and hide the ball
import { forwardRef, memo, useEffect, useImperativeHandle, useRef } from 'react';
import { colorOf, WHEEL_ORDER } from '../../../shared/games/roulette';
import { clack, Roller, thunk, whoosh } from '../_shared/audio';
import { uiRandom } from '../_shared/util';

export interface RouletteWheelHandle {
  spinUp(): void;
  land(n: number): Promise<void>;
  place(n: number): void;
  cancel(): void;
}

const N = 37;
const STEP = 360 / N;
const R_TRACK = 87.5;
const R_POCKET = 58.5;
const R_HIT = 61;
const WHEEL_SPEED = 64; // deg/s while the ball flies
const BALL_SPEED = -640; // deg/s on the track (counter-clockwise)

const rad = (d: number) => (d * Math.PI) / 180;
const pt = (r: number, deg: number) => [r * Math.sin(rad(deg)), -r * Math.cos(rad(deg))] as const;
const mod = (a: number, m: number) => ((a % m) + m) % m;

function sector(r0: number, r1: number, a0: number, a1: number): string {
  const [x0, y0] = pt(r1, a0);
  const [x1, y1] = pt(r1, a1);
  const [x2, y2] = pt(r0, a1);
  const [x3, y3] = pt(r0, a0);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${x0.toFixed(3)} ${y0.toFixed(3)}A${r1} ${r1} 0 ${large} 1 ${x1.toFixed(3)} ${y1.toFixed(3)}L${x2.toFixed(3)} ${y2.toFixed(3)}A${r0} ${r0} 0 ${large} 0 ${x3.toFixed(3)} ${y3.toFixed(3)}Z`;
}

const POCKET_FILL = {
  red: 'color-mix(in srgb, var(--sys-red) 84%, #000)',
  black: 'light-dark(#232326, #1a1a1c)',
  green: 'color-mix(in srgb, var(--sys-green) 72%, #000)',
} as const;

/** Head art; re-renders only when the winning pocket changes. */
const Head = memo(function Head({ winner }: { winner: number | null }) {
  const wi = winner === null ? -1 : WHEEL_ORDER.indexOf(winner);
  return (
    <svg className="roul-head-svg" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <radialGradient id="roul-cone" cx="0" cy="0" r="54" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c98a4e" />
          <stop offset="0.55" stopColor="#8d5128" />
          <stop offset="1" stopColor="#4d2610" />
        </radialGradient>
        <radialGradient id="roul-pocket" cx="0" cy="0" r="66" gradientUnits="userSpaceOnUse">
          <stop offset="0.78" stopColor="#000" stopOpacity="0.55" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="roul-chrome" x1="-12" y1="-12" x2="12" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#c7c7cc" />
          <stop offset="0.55" stopColor="#8e8e93" />
          <stop offset="1" stopColor="#e5e5ea" />
        </linearGradient>
      </defs>
      {/* number ring */}
      {WHEEL_ORDER.map((n, i) => (
        <path key={`n${n}`} d={sector(66, 80, i * STEP - STEP / 2, i * STEP + STEP / 2)} fill={POCKET_FILL[colorOf(n)]} />
      ))}
      {/* pocket floors (darker) */}
      {WHEEL_ORDER.map((n, i) => (
        <path key={`p${n}`} d={sector(52, 66, i * STEP - STEP / 2, i * STEP + STEP / 2)} fill={POCKET_FILL[colorOf(n)]} />
      ))}
      <circle r="66" fill="url(#roul-pocket)" />
      {/* frets */}
      {WHEEL_ORDER.map((_, i) => {
        const a = i * STEP - STEP / 2;
        const [x0, y0] = pt(52, a);
        const [x1, y1] = pt(80, a);
        return <line key={`f${i}`} x1={x0} y1={y0} x2={x1} y2={y1} stroke="#d9bd7a" strokeWidth="0.55" strokeOpacity="0.9" />;
      })}
      <circle r="80" fill="none" stroke="#d9bd7a" strokeWidth="0.8" />
      <circle r="66" fill="none" stroke="#d9bd7a" strokeWidth="0.6" />
      <circle r="52" fill="none" stroke="#e7cf93" strokeWidth="1" />
      {/* numbers, upright toward the rim */}
      {WHEEL_ORDER.map((n, i) => {
        const [x, y] = pt(73, i * STEP);
        return (
          <text key={`t${n}`} x={x} y={y} transform={`rotate(${i * STEP} ${x} ${y})`} className="roul-num" textAnchor="middle" dominantBaseline="central">
            {n}
          </text>
        );
      })}
      {/* winner glow (rotates with the head) */}
      {wi >= 0 ? (
        <path className="roul-win-glow" d={sector(52.5, 79.5, wi * STEP - STEP / 2 + 0.4, wi * STEP + STEP / 2 - 0.4)} fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      ) : null}
      {/* cone */}
      <circle r="51.5" fill="url(#roul-cone)" />
      {[0, 45, 90, 135].map((a) => {
        const [x0, y0] = pt(50, a);
        const [x1, y1] = pt(-50, a);
        return <line key={a} x1={x0} y1={y0} x2={x1} y2={y1} stroke="#e7cf93" strokeOpacity="0.35" strokeWidth="0.6" />;
      })}
      <circle r="34" fill="none" stroke="#e7cf93" strokeOpacity="0.45" strokeWidth="0.7" />
      <circle r="22" fill="none" stroke="#000" strokeOpacity="0.18" strokeWidth="5" />
      {/* turret */}
      {[0, 90, 180, 270].map((a) => {
        const [x, y] = pt(17, a);
        return (
          <g key={a}>
            <line x1="0" y1="0" x2={x} y2={y} stroke="url(#roul-chrome)" strokeWidth="3.2" strokeLinecap="round" />
            <circle cx={x} cy={y} r="3.4" fill="url(#roul-chrome)" stroke="#636366" strokeWidth="0.4" />
          </g>
        );
      })}
      <circle r="8" fill="url(#roul-chrome)" stroke="#636366" strokeWidth="0.5" />
      <circle r="3.2" cx="-1.4" cy="-1.6" fill="#fff" fillOpacity="0.85" />
    </svg>
  );
});

const Bowl = memo(function Bowl() {
  return (
    <svg className="roul-bowl-svg" viewBox="-100 -100 200 200" aria-hidden="true">
      <defs>
        <radialGradient id="roul-wood" cx="0" cy="0" r="100" gradientUnits="userSpaceOnUse">
          <stop offset="0.9" stopColor="#5a2c12" />
          <stop offset="0.95" stopColor="#8a4b24" />
          <stop offset="1" stopColor="#3b1a08" />
        </radialGradient>
        <radialGradient id="roul-track" cx="0" cy="0" r="95" gradientUnits="userSpaceOnUse">
          <stop offset="0.84" stopColor="#24140b" />
          <stop offset="0.93" stopColor="#4a2a16" />
          <stop offset="1" stopColor="#6d3e20" />
        </radialGradient>
        <linearGradient id="roul-brass" x1="0" y1="-4" x2="0" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff2c9" />
          <stop offset="0.5" stopColor="#d4ad5c" />
          <stop offset="1" stopColor="#8a6a2a" />
        </linearGradient>
        <linearGradient id="roul-gloss" x1="0" y1="-100" x2="0" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.32" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle r="99.5" fill="url(#roul-wood)" />
      <circle r="95" fill="url(#roul-track)" />
      {/* deflectors */}
      {Array.from({ length: 8 }, (_, i) => {
        const a = i * 45 + 22.5;
        const [x, y] = pt(85.5, a);
        const long = i % 2 === 0;
        return (
          <g key={i} transform={`translate(${x} ${y}) rotate(${a})`}>
            <path d={long ? 'M0 -4.2L1.5 0L0 4.2L-1.5 0Z' : 'M0 -2.6L2.4 0L0 2.6L-2.4 0Z'} fill="url(#roul-brass)" />
          </g>
        );
      })}
      <circle r="81" fill="#140b05" />
      <circle r="99.5" fill="none" stroke="url(#roul-gloss)" strokeWidth="1.2" />
      <circle r="95" fill="none" stroke="#000" strokeOpacity="0.35" strokeWidth="0.8" />
    </svg>
  );
});

interface Flight {
  t0: number;
  T: number;
  psi0: number;
  v0: number;
  w: number;
  target: number;
  jumps: [number, number, number];
  hits: number;
  done: () => void;
}

export const RouletteWheel = forwardRef<RouletteWheelHandle, { winner: number | null }>(function RouletteWheel({ winner }, ref) {
  const headRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<SVGGElement>(null);
  const shadowRef = useRef<SVGEllipseElement>(null);
  const sim = useRef({
    theta: 0,
    omega: 0,
    wheelMode: 'stopped' as 'stopped' | 'accel' | 'cruise' | 'decel',
    accelT: 0,
    decel: { from: 0, v0: 0, T: 1, t: 0 },
    ball: 'hidden' as 'hidden' | 'orbit' | 'flight' | 'pocket',
    psi: 0,
    r: R_TRACK,
    orbitSince: 0,
    pocketIndex: 0,
    settleT: 0,
    flight: null as Flight | null,
    raf: 0,
    last: 0,
  });
  const roller = useRef<Roller | null>(null);

  const render = () => {
    const s = sim.current;
    if (headRef.current) headRef.current.style.transform = `rotate(${s.theta.toFixed(3)}deg)`;
    const b = ballRef.current;
    if (b) {
      if (s.ball === 'hidden') {
        b.style.opacity = '0';
      } else {
        const [x, y] = pt(s.r, s.psi);
        b.setAttribute('transform', `translate(${x.toFixed(3)} ${y.toFixed(3)})`);
        b.style.opacity = '1';
        // the shadow falls outward from a light above the wheel centre
        const sh = shadowRef.current;
        if (sh) {
          const [sx, sy] = pt(s.r + 1.6, s.psi);
          sh.setAttribute('cx', (sx - x).toFixed(3));
          sh.setAttribute('cy', (sy - y + 0.9).toFixed(3));
        }
      }
    }
  };

  const loop = (now: number) => {
    const s = sim.current;
    // linear motion uses the real frame time so the wheel and the ball's
    // time-based flight stay in step even if a frame is late
    const dt = s.last ? (now - s.last) / 1000 : 0;
    s.last = now;

    // wheel
    if (s.wheelMode === 'accel') {
      s.accelT += dt;
      const k = Math.min(1, s.accelT / 0.7);
      s.omega = WHEEL_SPEED * k * k * (3 - 2 * k);
      s.theta += s.omega * dt;
      if (k >= 1) s.wheelMode = 'cruise';
    } else if (s.wheelMode === 'cruise') {
      s.theta += s.omega * dt;
    } else if (s.wheelMode === 'decel') {
      const d = s.decel;
      d.t += dt;
      const u = Math.min(1, d.t / d.T);
      s.theta = d.from + ((d.v0 * d.T) / 3) * (1 - Math.pow(1 - u, 3));
      s.omega = d.v0 * Math.pow(1 - u, 2);
      if (u >= 1) {
        s.wheelMode = 'stopped';
        s.omega = 0;
      }
    }

    // ball
    if (s.ball === 'orbit') {
      s.psi += BALL_SPEED * dt;
      s.r = R_TRACK + 0.35 * Math.sin(now / 37);
      roller.current?.set(0.9);
    } else if (s.ball === 'flight' && s.flight) {
      const f = s.flight;
      const u = Math.min(1, (now - f.t0) / 1000 / f.T);
      const base = f.psi0 + f.T * (f.w * u + ((f.v0 - f.w) * (1 - Math.pow(1 - u, 3))) / 3);
      // radius: track → drop → bounce across pockets → settle
      const D0 = 0.6;
      const H = 0.72;
      const S = 0.92;
      let r = R_TRACK;
      let off = 0;
      if (u >= D0 && u < H) {
        const k = (u - D0) / (H - D0);
        r = R_TRACK - (R_TRACK - R_HIT) * k * k;
        if (k > 0.35 && f.hits === 0) {
          f.hits = 1;
          clack(0.06);
        }
      } else if (u >= H && u < S) {
        const k = (u - H) / (S - H);
        const spans = [0.42, 0.33, 0.25];
        const heights = [6.5, 3.2, 1.3];
        let acc = 0;
        let prev = 0;
        r = R_HIT + (R_POCKET - R_HIT) * k;
        for (let i = 0; i < 3; i++) {
          const a = acc;
          const b = acc + spans[i];
          if (k >= a && k < b) {
            const q = (k - a) / spans[i];
            r += heights[i] * 4 * q * (1 - q);
            const sm = q * q * (3 - 2 * q);
            off = prev + (f.jumps[i] - prev) * sm;
            if (f.hits < i + 2) {
              f.hits = i + 2;
              clack(0.11 - i * 0.025);
            }
            break;
          }
          prev = f.jumps[i];
          acc = b;
        }
      } else if (u >= S) {
        const k = (u - S) / (1 - S);
        r = R_POCKET + 0.5 * (1 - k) * Math.cos(k * 9);
        if (f.hits < 5) {
          f.hits = 5;
          thunk(0.05);
        }
      }
      s.psi = base + off * STEP;
      s.r = r;
      const rel = Math.abs(f.w + (f.v0 - f.w) * Math.pow(1 - u, 2) - f.w);
      roller.current?.set(u < H ? Math.min(1, rel / 500) : 0);
      if (u >= 1) {
        s.ball = 'pocket';
        s.pocketIndex = f.target;
        s.settleT = 0;
        roller.current?.stop();
        s.flight = null;
        // the wheel coasts to a stop with the ball in it
        s.wheelMode = 'decel';
        s.decel = { from: s.theta, v0: s.omega, T: 2.2, t: 0 };
        f.done();
      }
    } else if (s.ball === 'pocket') {
      s.settleT += dt;
      s.psi = s.theta + s.pocketIndex * STEP;
      s.r = R_POCKET;
    }

    render();
    const busy = s.wheelMode !== 'stopped' || s.ball === 'orbit' || s.ball === 'flight';
    s.raf = busy ? requestAnimationFrame(loop) : 0;
  };

  const ensure = () => {
    const s = sim.current;
    if (!s.raf) {
      s.last = 0;
      s.raf = requestAnimationFrame(loop);
    }
  };

  useImperativeHandle(ref, () => ({
    spinUp() {
      const s = sim.current;
      s.flight = null;
      s.wheelMode = 'accel';
      s.accelT = s.omega > 0 ? 0.35 : 0;
      // launch the ball from the 2 o'clock side of the track
      s.ball = 'orbit';
      s.psi = 60 + uiRandom() * 40;
      s.r = R_TRACK;
      s.orbitSince = performance.now();
      whoosh(0.06);
      if (!roller.current) roller.current = new Roller(620, 0.045);
      roller.current.start();
      ensure();
    },
    land(n: number) {
      return new Promise<void>((resolve) => {
        const plan = () => {
          const s = sim.current;
          if (s.ball !== 'orbit') {
            resolve();
            return;
          }
          if (s.wheelMode !== 'cruise' || performance.now() - s.orbitSince < 700) {
            window.setTimeout(plan, 30);
            return;
          }
          const idx = WHEEL_ORDER.indexOf(n);
          const w = s.omega;
          const v0 = BALL_SPEED;
          const R = (v0 - w) / 3; // negative
          const G = s.theta + idx * STEP - s.psi;
          let g = mod(-G, 360);
          while (g / -R < 2.5) g += 360;
          const T = g / -R;
          const dir = uiRandom() < 0.5 ? -1 : 1;
          const j1 = dir * (1 + (uiRandom() < 0.35 ? 1 : 0));
          s.flight = { t0: s.last || performance.now(), T, psi0: s.psi, v0, w, target: idx, jumps: [j1, -dir * 0.6 * (uiRandom() < 0.5 ? 1 : 0), 0], hits: 0, done: resolve };
          s.ball = 'flight';
          ensure();
        };
        plan();
      });
    },
    place(n: number) {
      const s = sim.current;
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
      roller.current?.stop();
      s.flight = null;
      s.wheelMode = 'stopped';
      s.omega = 0;
      s.ball = 'pocket';
      s.pocketIndex = WHEEL_ORDER.indexOf(n);
      s.psi = s.theta + s.pocketIndex * STEP;
      s.r = R_POCKET;
      render();
    },
    cancel() {
      const s = sim.current;
      roller.current?.stop();
      s.flight = null;
      s.ball = 'hidden';
      if (s.wheelMode !== 'stopped') {
        s.wheelMode = 'decel';
        s.decel = { from: s.theta, v0: Math.max(s.omega, 1), T: 1.2, t: 0 };
        ensure();
      }
      render();
    },
  }));

  useEffect(() => {
    render();
    const s = sim.current;
    return () => {
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
      roller.current?.stop();
    };
  }, []);

  return (
    <div className="roul-wheel">
      <div className="g3-floor roul-floor" />
      <Bowl />
      <div ref={headRef} className="roul-head">
        <Head winner={winner} />
      </div>
      <svg className="roul-ball-svg" viewBox="-100 -100 200 200" aria-hidden="true">
        <defs>
          <radialGradient id="roul-ball" cx="-0.9" cy="-1.1" r="3.6" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.55" stopColor="#f2f2f4" />
            <stop offset="1" stopColor="#a9a9b0" />
          </radialGradient>
          <radialGradient id="roul-sheen" cx="-30" cy="-62" r="70" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#fff" stopOpacity="0.2" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g ref={ballRef} style={{ opacity: 0 }}>
          <ellipse ref={shadowRef} rx="2.9" ry="2.4" fill="#000" fillOpacity="0.45" />
          <circle r="2.75" fill="url(#roul-ball)" />
        </g>
        {/* soft key light from the upper left (never rotates) */}
        <circle r="99" fill="url(#roul-sheen)" />
      </svg>
    </div>
  );
});
