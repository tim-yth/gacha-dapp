// 老虎機 — 5 reels × 3 rows, 10 fixed lines. The cabinet (Stage.tsx) spins on
// tap, stops on the server's grid, then shows the winning lines.
import { useRef, useState } from 'react';
import type { RoundResponse } from '../../../shared/api-types';
import type { SlotView } from '../../../shared/games/slot';
import { SLOT_LINES, SLOT_PAY, SLOT_SYMBOLS } from '../../../shared/games/slot';
import { GameScreen, useBet, useFullMotion, useRound } from '../../game-kit';
import { sleep, useAlive } from '../_shared/util';
import '../_shared/g3.css';
import { LINE_COLOR } from './lines';
import { SlotStage } from './Stage';
import type { SlotStageHandle } from './Stage';
import { SymbolIcon } from './symbols';
import { t, useLocale } from '../../lib/i18n';
import './slot.css';

function LineDiagram({ line }: { line: number }) {
  const rows = SLOT_LINES[line];
  return (
    <svg className="slot-rule-line" viewBox="0 0 50 30" aria-label={t('第 {n} 線', { n: line + 1 })}>
      {Array.from({ length: 15 }, (_, i) => {
        const reel = Math.floor(i / 3);
        const row = i % 3;
        const on = rows[reel] === row;
        return <rect key={i} x={reel * 10 + 1.5} y={row * 10 + 1.5} width="7" height="7" rx="2" fill={on ? LINE_COLOR[line] : 'var(--fill-2)'} />;
      })}
    </svg>
  );
}

function Rules() {
  return (
    <div className="slot-rules">
      <p>{t('5 軸 3 行，共 10 條固定的中獎線。每條線從最左邊那一軸開始，連續 3、4 或 5 個相同符號就中獎，照下表以下注金額計算；同時中好幾條線就加總。')}</p>
      <table>
        <thead>
          <tr>
            <th>{t('符號')}</th>
            <td>{t('{n} 連', { n: 3 })}</td>
            <td>{t('{n} 連', { n: 4 })}</td>
            <td>{t('{n} 連', { n: 5 })}</td>
          </tr>
        </thead>
        <tbody>
          {[...SLOT_SYMBOLS.keys()].reverse().map((s) => (
            <tr key={s}>
              <th>
                <span className="slot-rule-sym">
                  <SymbolIcon sym={s} size={26} />
                  {t(SLOT_SYMBOLS[s].name)}
                </span>
              </th>
              {SLOT_PAY[s].map((p, i) => (
                <td key={i}>{p.toFixed(2)}x</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="slot-rule-lines">
        {SLOT_LINES.map((_, i) => (
          <div key={i} className="slot-rule-line-item">
            <LineDiagram line={i} />
            <span>{t('第 {n} 線', { n: i + 1 })}</span>
          </div>
        ))}
      </div>
      <p>{t('長期回報 98.94%。')}</p>
    </div>
  );
}

export default function SlotGame() {
  useLocale();
  const bet = useBet('slot');
  const round = useRound<SlotView>('slot');
  const full = useFullMotion();
  const alive = useAlive();
  const stage = useRef<SlotStageHandle>(null);
  const [running, setRunning] = useState(false);

  const play = async () => {
    if (running || !bet.valid) return;
    setRunning(true);
    stage.current?.spin();
    let r: RoundResponse<SlotView>;
    try {
      r = await round.start({});
    } catch {
      stage.current?.abort();
      if (alive.current) setRunning(false);
      return;
    }
    await stage.current?.land(r.view.grid);
    if (!alive.current) return;
    stage.current?.present(r.view, r.play.id);
    await sleep(full ? (r.view.wins.length ? 700 : 350) : 150);
    if (!alive.current) return;
    await round.finish(r);
    if (alive.current) setRunning(false);
  };

  return (
    <GameScreen
      gameId="slot"
      stage={<SlotStage ref={stage} full={full} />}
      actions={[{ label: t('開始'), onPress: () => void play(), disabled: running || !bet.valid, detail: t('10 條線 · 單線最高 844.13x') }]}
      roundActive={running}
      rules={<Rules />}
    />
  );
}
