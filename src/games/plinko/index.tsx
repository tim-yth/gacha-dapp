// 彈珠掉落: pick rows and risk, drop a ball through the peg board; the slot it lands in sets the multiplier.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GameScreen, fmtMoney, payoutOf, fmtMult, haptic, useAutoPlay, useBet, useFullMotion, useRound } from '../../game-kit';
import { Segmented } from '../../ui/controls';
import { PLINKO_RISKS, PLINKO_RISK_LABEL, PLINKO_ROWS, plinkoRtp, plinkoTable } from '../../../shared/games/plinko';
import type { PlinkoRisk, PlinkoRows, PlinkoView } from '../../../shared/games/plinko';
import { contactPoints, hitPegIndex, jitter, layoutBoard, pegX, rowY, segmentDurations, slotColor, slotLabel, slotX } from './board';
import type { BoardGeo } from './board';
import { pegTick, slotKnock, warmAudio } from './sound';
import { t, useLocale } from '../../lib/i18n';
import type { RoundResponse } from '../../../shared/api-types';
import './plinko.css';

type Phase = 'idle' | 'dropping' | 'landed';
interface Landed {
  view: PlinkoView;
  payout: number;
  key: string;
}

const FLASHES = 6;
const POP_MS = 210;
/** Balls that can be on the board at once (auto play keeps a few falling together). */
const BALLS = 6;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

// Remember the last choice while the app stays open.
const remembered: { rows: PlinkoRows; risk: PlinkoRisk } = { rows: 12, risk: 'med' };

// Width of a label in em at weight 700 in the rounded face (canvas measure, falls back to an estimate).
let measureCtx: CanvasRenderingContext2D | null | undefined;
function emWidth(text: string): number {
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 0.6;
  measureCtx.font = '700 100px ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, "PingFang TC", system-ui, sans-serif';
  return (measureCtx.measureText(text).width / 100) * 1.06;
}

/** Biggest slot label size that fits every slot; add an "x" only when there is room. */
function slotType(geo: BoardGeo, labels: string[]): { font: number; x: boolean } {
  const room = geo.slotW - 2;
  const widest = Math.max(...labels.map(emWidth));
  const cap = Math.min(13.5, geo.s * 0.46);
  const xw = emWidth('x') * 0.8;
  if ((widest + xw) * cap <= room) return { font: cap, x: true };
  return { font: Math.max(7.5, Math.min(cap, room / widest)), x: false };
}

export default function Game() {
  useLocale();
  const bet = useBet('plinko');
  const round = useRound<PlinkoView>('plinko');
  const full = useFullMotion();
  const [rows, setRows] = useState<PlinkoRows>(remembered.rows);
  const [risk, setRisk] = useState<PlinkoRisk>(remembered.risk);
  const [landed, setLanded] = useState<Landed | null>(null);
  /** Balls asked for or still falling (not landed yet). */
  const [inAir, setInAir] = useState(0);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  const boardRef = useRef<HTMLDivElement>(null);
  const ballRefs = useRef<(HTMLDivElement | null)[]>([]);
  const ballsInUse = useRef(new Set<number>());
  const flashRefs = useRef<(HTMLDivElement | null)[]>([]);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const geoRef = useRef<BoardGeo | null>(null);
  const flashIdx = useRef(0);
  const landedRef = useRef<Landed | null>(null);
  /** A start request is out: requests go one at a time. */
  const sending = useRef(false);
  /** Balls not finished yet (landed and handed to the result flow). */
  const pending = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useLayoutEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((p) => (p && p.w === w && p.h === h ? p : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => (size && size.w > 40 && size.h > 40 ? layoutBoard(size.w, size.h, rows) : null), [size, rows]);
  geoRef.current = geo;
  const table = useMemo(() => plinkoTable(rows, risk), [rows, risk]);
  const labels = useMemo(() => table.map(slotLabel), [table]);
  const type = useMemo(() => (geo ? slotType(geo, labels) : { font: 12, x: false }), [geo, labels]);
  const max = Math.max(...table);
  const busy = inAir > 0;
  const phase: Phase = landed ? 'landed' : busy ? 'dropping' : 'idle';
  /** Press and hold: keep dropping balls until the button is tapped again or something stops it
   *  (out of money, background, leaving). Balls overlap, so each step ends once the answer is in. */
  const auto = useAutoPlay({
    step: async () => !!(await send(true)),
    single: () => void drop(),
    ready: () => !busy && !sending.current && pending.current === 0 && bet.valid,
    onStart: () => showLanded(null),
  });
  /** Settings and amount stay put while balls are falling or auto play is on. */
  const locked = busy || auto.on;

  const pegs = useMemo(() => {
    const out: { r: number; j: number; x: number; y: number }[] = [];
    if (!geo) return out;
    for (let r = 0; r < geo.n; r++) for (let j = 0; j < r + 3; j++) out.push({ r, j, x: pegX(geo, r, j), y: rowY(geo, r) });
    return out;
  }, [geo]);

  // Pegs the last ball touched stay softly lit until the next drop.
  const trail = useMemo(() => {
    const set = new Set<string>();
    if (phase === 'landed' && landed && landed.view.rows === rows) {
      for (let r = 0; r < landed.view.rows; r++) set.add(`${r}-${hitPegIndex(landed.view.path, r)}`);
    }
    return set;
  }, [phase, landed, rows]);

  const plate = useMemo(() => {
    if (!geo) return '';
    const top = geo.plateTop;
    const bottom = rowY(geo, geo.n - 1) + geo.s * 0.5;
    const th = geo.s * 1.55;
    const bh = ((geo.n + 1) / 2) * geo.s + geo.s * 0.5;
    return `M${geo.cx - th},${top} L${geo.cx + th},${top} L${geo.cx + bh},${bottom} L${geo.cx - bh},${bottom} Z`;
  }, [geo]);

  /* ---------------- imperative helpers (no React state per frame) ---------------- */

  function flash(x: number, y: number) {
    const el = flashRefs.current[flashIdx.current++ % FLASHES];
    if (!el) return;
    el.style.translate = `${x}px ${y}px`;
    const [core, ring] = Array.from(el.children) as HTMLElement[];
    core.animate(
      [
        { opacity: 1, transform: 'scale(1.45)' },
        { opacity: 0, transform: 'scale(1)' },
      ],
      { duration: 440, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
    );
    ring.animate(
      [
        { opacity: 0.7, transform: 'scale(0.55)' },
        { opacity: 0, transform: 'scale(1.6)' },
      ],
      { duration: 480, easing: 'cubic-bezier(0.15, 0.7, 0.3, 1)' },
    );
  }

  function springSlot(k: number) {
    const el = slotRefs.current[k];
    const g = geoRef.current;
    if (!el || !g) return;
    const d = Math.max(4, g.slotH * 0.3);
    el.animate(
      [
        { transform: 'translateY(0)', easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
        { transform: `translateY(${d}px)`, offset: 0.2, easing: 'cubic-bezier(0.35, 0, 0.3, 1)' },
        { transform: 'translateY(-1.5px)', offset: 0.56, easing: 'ease-in-out' },
        { transform: 'translateY(0.6px)', offset: 0.8, easing: 'ease-in-out' },
        { transform: 'translateY(0)' },
      ],
      { duration: 680 },
    );
  }

  function ballAt(b: HTMLDivElement, x: number, y: number) {
    b.style.translate = `${x}px ${y}px`;
  }

  function ballPop(b: HTMLDivElement, x: number, y: number) {
    b.getAnimations().forEach((a) => a.cancel());
    ballAt(b, x, y);
    b.style.opacity = '1';
    b.animate(
      [
        { transform: 'scale(0.2)', opacity: 0 },
        { transform: 'scale(1.1)', opacity: 1, offset: 0.65 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: POP_MS, easing: 'ease-out' },
    );
  }

  function ballHide(b: HTMLDivElement, sink: boolean) {
    b.getAnimations().forEach((a) => a.cancel());
    if (!sink) {
      b.style.opacity = '0';
      return;
    }
    const a = b.animate(
      [
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'translateY(30%) scale(0.5)', opacity: 0 },
      ],
      { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.7, 0.4)', fill: 'forwards' },
    );
    a.onfinish = () => {
      b.style.opacity = '0';
      a.cancel();
    };
  }

  /** Follow the path: free fall onto row 0, then one short gravity arc per row, then into the slot. */
  function runDrop(b: HTMLDivElement, view: PlinkoView): Promise<void> {
    return new Promise((resolve) => {
      const g0 = geoRef.current;
      if (!g0) return resolve();
      const n = view.rows;
      const durs = segmentDurations(n, g0.s);
      const starts: number[] = [];
      let acc = 0;
      for (const d of durs) {
        starts.push(acc);
        acc += d;
      }
      const total = acc;
      let seg = 0;
      const t0 = performance.now();

      const pos = (g: BoardGeo, pts: { x: number; y: number }[], i: number, tau: number) => {
        if (i === 0) {
          const e = tau * tau;
          return { x: g.cx + (pts[0].x - g.cx) * e, y: g.spawnY + (pts[0].y - g.spawnY) * e };
        }
        const a = pts[i - 1];
        const b = pts[i];
        const dy = b.y - a.y;
        const up = g.rowH * (i === n ? 0.1 : 0.13 + 0.09 * jitter(i));
        const B = -2 * up - 2 * Math.sqrt(up * up + up * dy);
        const A = dy - B;
        return { x: a.x + (b.x - a.x) * tau, y: a.y + A * tau * tau + B * tau };
      };

      const hit = (g: BoardGeo, i: number) => {
        // segment i starts on the peg of row i − 1
        const r = i - 1;
        const j = hitPegIndex(view.path, r);
        flash(pegX(g, r, j), rowY(g, r));
        pegTick(r, n);
      };

      const frame = (now: number) => {
        if (!alive.current) return resolve();
        const g = geoRef.current;
        if (!g || g.n !== n) return resolve();
        const pts = contactPoints(g, view.path, view.slot);
        const t = now - t0;
        if (t >= total) {
          ballAt(b, pts[n].x, pts[n].y);
          resolve();
          return;
        }
        let i = seg;
        while (i < durs.length - 1 && t >= starts[i + 1]) i++;
        if (i > seg) {
          // a long frame gap (background tab) only flashes the latest peg
          hit(g, i);
          seg = i;
        }
        const p = pos(g, pts, i, (t - starts[i]) / durs[i]);
        ballAt(b, p.x, p.y);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }

  /** A free ball element, or -1 when all of them are on the board. */
  function takeBall(): number {
    for (let i = 0; i < BALLS; i++) {
      if (!ballsInUse.current.has(i) && ballRefs.current[i]) {
        ballsInUse.current.add(i);
        return i;
      }
    }
    return -1;
  }

  function showLanded(l: Landed | null) {
    landedRef.current = l;
    setLanded(l);
  }

  /** Ask the server for one ball. Resolves once the answer is in: null when the round could not
   *  start (the kit already said why), otherwise `done`, which ends after the ball has landed and
   *  its result was shown. Auto play keeps the previous result on screen until the next lands. */
  async function send(autoPlay: boolean): Promise<{ done: Promise<void> } | null> {
    sending.current = true;
    pending.current++;
    warmAudio();
    const g0 = geoRef.current;
    const idx = full && g0 ? takeBall() : -1;
    const ball = idx >= 0 ? ballRefs.current[idx] : null;
    const prev = landedRef.current;
    if (!autoPlay) showLanded(null);
    setInAir((n) => n + 1);
    const t0 = performance.now();
    let wobble: Animation | null = null;
    let wobbleTimer = 0;
    if (ball && g0) {
      ballPop(ball, g0.cx, g0.spawnY);
      // Waiting on the result: let the ball sway a little at the top.
      wobbleTimer = window.setTimeout(() => {
        wobble = ball.animate([{ transform: 'translateX(-6%)' }, { transform: 'translateX(6%)' }], {
          duration: 180,
          direction: 'alternate',
          iterations: Infinity,
          easing: 'ease-in-out',
        });
      }, POP_MS + 40);
    }
    let r: RoundResponse<PlinkoView>;
    try {
      r = await round.start({ rows, risk });
    } catch {
      window.clearTimeout(wobbleTimer);
      if (ball) ballHide(ball, false);
      ballsInUse.current.delete(idx);
      pending.current--;
      if (alive.current) {
        if (!autoPlay && !landedRef.current) showLanded(prev);
        setInAir((n) => n - 1);
      }
      return null;
    } finally {
      sending.current = false;
    }
    window.clearTimeout(wobbleTimer);
    return { done: playOut(r, ball, idx, t0, () => wobble, autoPlay) };
  }

  /** Drop the answered ball through the board, show where it landed, then the round's result. */
  async function playOut(r: RoundResponse<PlinkoView>, ball: HTMLDivElement | null, idx: number, t0: number, wobble: () => Animation | null, autoPlay: boolean) {
    let landedYet = false;
    try {
      if (!alive.current) return;
      const view = r.view;
      const payout = r.play.payout ?? Math.round(r.play.amount * view.multiplier * 100) / 100;
      if (ball) {
        await sleep(POP_MS - (performance.now() - t0));
        wobble()?.cancel();
        if (!alive.current) return;
        await runDrop(ball, view);
        if (!alive.current) return;
        springSlot(view.slot);
        ballHide(ball, true);
      }
      slotKnock();
      haptic('light');
      showLanded({ view, payout, key: r.play.id });
      landedYet = true;
      setInAir((n) => n - 1);
      await sleep(ball ? 420 : 260);
      if (!alive.current) return;
      // Auto play: a short banner per ball instead of the full card reveal.
      await round.finish(r, autoPlay ? { quick: true } : undefined);
    } finally {
      if (!landedYet && alive.current) setInAir((n) => n - 1);
      ballsInUse.current.delete(idx);
      pending.current--;
    }
  }

  /** One ball (a tap, Enter or Space). */
  async function drop() {
    if (busy || auto.isOn() || sending.current || pending.current > 0 || !bet.valid) return;
    const sent = await send(false);
    if (sent) await sent.done;
  }

  function changeRows(v: PlinkoRows) {
    if (auto.on) return;
    remembered.rows = v;
    setRows(v);
    if (landed) showLanded(null);
  }
  function changeRisk(v: PlinkoRisk) {
    if (auto.on) return;
    remembered.risk = v;
    setRisk(v);
    if (landed) showLanded(null);
  }

  /* ---------------- render ---------------- */

  const shown = phase === 'landed' && landed ? landed : null;
  const result = shown ? (shown.view.multiplier >= 1 ? 'win' : 'low') : undefined;
  let caption = t('彈珠落在哪一格，就拿那一格的倍率');
  if (phase === 'dropping') caption = t('彈珠落下中');
  else if (shown) caption = t('回購價 {amount}', { amount: fmtMoney(shown.payout) });

  const boardStyle = geo
    ? ({ '--peg-r': `${geo.pegR}px`, '--ball-r': `${geo.ballR}px`, '--slot-font': `${type.font}px` } as CSSProperties)
    : undefined;

  const stage = (
    <div className="plinko-stage" data-phase={phase} data-result={result}>
      <div className="plinko-head">
        <div className="plinko-mult" key={shown ? shown.key : 'idle'} aria-live="polite">
          {shown ? (
            fmtMult(shown.view.multiplier)
          ) : (
            <>
              <span className="plinko-mult-pre">{t('最高')}</span>
              {fmtMult(max)}
            </>
          )}
        </div>
        <div className="plinko-caption">{caption}</div>
      </div>
      <div className="plinko-board" ref={boardRef} style={boardStyle} aria-hidden="true">
        {geo ? (
          <>
            <svg className="plinko-svg" width={geo.w} height={geo.h} viewBox={`0 0 ${geo.w} ${geo.h}`}>
              <defs>
                <radialGradient id="plinko-peg-grad" cx="36%" cy="30%" r="78%">
                  <stop offset="0%" className="plinko-stop-hi" />
                  <stop offset="45%" className="plinko-stop-mid" />
                  <stop offset="100%" className="plinko-stop-lo" />
                </radialGradient>
                <linearGradient id="plinko-plate-grad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" className="plinko-plate-top" />
                  <stop offset="100%" className="plinko-plate-bottom" />
                </linearGradient>
              </defs>
              <path className="plinko-plate" d={plate} />
              <g className="plinko-pegs">
                {pegs.map((p) => (
                  <circle
                    key={`${p.r}-${p.j}`}
                    className={trail.has(`${p.r}-${p.j}`) ? 'plinko-peg plinko-peg-lit' : 'plinko-peg'}
                    cx={p.x}
                    cy={p.y}
                    r={geo.pegR}
                  />
                ))}
              </g>
            </svg>
            {table.map((v, k) => (
              <div
                key={`${rows}-${k}`}
                ref={(el) => {
                  slotRefs.current[k] = el;
                }}
                className="plinko-slot"
                data-low={v < 1 ? '' : undefined}
                data-landed={shown && shown.view.slot === k && shown.view.rows === rows ? '' : undefined}
                style={
                  {
                    '--c': slotColor(k, rows),
                    left: slotX(geo, k) - geo.slotW / 2,
                    top: geo.slotTop,
                    width: geo.slotW,
                    height: geo.slotH,
                    borderRadius: geo.slotR,
                  } as CSSProperties
                }
              >
                <span>
                  {labels[k]}
                  {type.x ? <small>x</small> : null}
                </span>
              </div>
            ))}
            {Array.from({ length: FLASHES }, (_, i) => (
              <div
                key={i}
                className="plinko-flash"
                ref={(el) => {
                  flashRefs.current[i] = el;
                }}
              >
                <span className="plinko-flash-core" />
                <span className="plinko-flash-ring" />
              </div>
            ))}
            {Array.from({ length: BALLS }, (_, i) => (
              <div
                key={`ball-${i}`}
                className="plinko-ball"
                ref={(el) => {
                  ballRefs.current[i] = el;
                }}
              />
            ))}
          </>
        ) : null}
      </div>
    </div>
  );

  const controls = (
    <div className="plinko-controls">
      <div className="plinko-ctl">
        <span className="plinko-ctl-label">{t('排數')}</span>
        <Segmented
          size="large"
          label={t('排數')}
          value={rows}
          onChange={changeRows}
          disabled={locked}
          options={PLINKO_ROWS.map((n) => ({ value: n, label: String(n) }))}
        />
      </div>
      <div className="plinko-ctl">
        <span className="plinko-ctl-label">{t('風險')}</span>
        <Segmented
          size="large"
          label={t('風險')}
          value={risk}
          onChange={changeRisk}
          disabled={locked}
          options={PLINKO_RISKS.map((k) => ({ value: k, label: t(PLINKO_RISK_LABEL[k]) }))}
        />
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="plinko"
      stage={stage}
      controls={controls}
      roundActive={locked}
      actions={[
        auto.action(
          {
            label: busy ? t('彈珠落下中') : t('投下彈珠'),
            detail: t('最高回購 {amount}', { amount: fmtMoney(payoutOf(bet.amount, max)) }),
            onPress: () => void drop(),
            disabled: busy || !bet.valid,
          },
          t('已投下 {count} 顆', { count: auto.count }),
        ),
      ]}
      rules={
        <>
          <p>{t('選好排數和風險，按「投下彈珠」。彈珠每碰到一根釘子，往左或往右彈的機會各一半，最後落進底部的一格。')}</p>
          <p>{t('落在哪一格就拿那一格的倍率，回購價 = 金額 × 倍率。越靠兩邊倍率越高、也越難落到；中間最常落到，倍率最低。')}</p>
          <p>{t('風險越高，兩邊越高、中間越低；排數越多，兩邊的倍率越高。')}</p>
          <p>{t('按住「投下彈珠」不放，會自動一顆接一顆投下，放開後也會繼續；再點一下就停止。餘額不夠或遇到任何問題時會自動停下。')}</p>
          <p>
            {t('目前 {rows} 排 · {risk}風險，各格倍率：{table}。長期回購率 {rtp}%。', { rows, risk: t(PLINKO_RISK_LABEL[risk]), table: table.map(fmtMult).join(t('、')), rtp: (plinkoRtp(rows, risk) * 100).toFixed(2) })}
          </p>
        </>
      }
    />
  );
}
