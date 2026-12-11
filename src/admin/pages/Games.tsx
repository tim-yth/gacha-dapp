// 遊戲: each game's rounds, money and return rate against what it advertises.
import { useMemo, useState } from 'react';
import type { AdminGameRow, AdminGamesResponse, AdminRange } from '../../../shared/admin-types';
import { Segmented } from '../../ui';
import { usePolled } from '../api';
import RtpStrip, { RtpAxis } from '../charts/RtpStrip';
import { fmtCompact, fmtInt, fmtMult, fmtPct, fmtSigned, fmtU, gameName } from '../format';
import { Card, Chip, GameCell, GameIcon, Loading, Note, PageHead, useWide } from '../ui';

const RANGES: { value: AdminRange; label: string }[] = [
  { value: '24h', label: '24 小時' },
  { value: '7d', label: '7 天' },
  { value: '30d', label: '30 天' },
  { value: 'all', label: '全部' },
];

type SortKey = 'stake' | 'rounds' | 'net' | 'rtp' | 'maxPayout';

function FlagChip({ g, min }: { g: AdminGameRow; min: number }) {
  if (g.flag === 'high') return <Chip tone="bad">偏高</Chip>;
  if (g.flag === 'low') return <Chip tone="warn">偏低</Chip>;
  if (g.flag === 'few') return <Chip>{g.rounds === 0 ? '還沒人玩' : `未滿 ${fmtInt(min)} 局`}</Chip>;
  return <Chip tone="good">正常</Chip>;
}

function rangeText(g: AdminGameRow): string {
  if (g.rtp === null || g.se === null) return '';
  return `正常波動 ${fmtPct(Math.max(0, g.rtp - 3 * g.se), 1)}–${fmtPct(g.rtp + 3 * g.se, 1)}`;
}

export default function Games() {
  const [range, setRange] = useState<AdminRange>('all');
  const [sort, setSort] = useState<SortKey>('stake');
  const wide = useWide();
  const p = usePolled<AdminGamesResponse>(`/admin/games?range=${range}`);
  const rows = useMemo(() => {
    const list = [...(p.data?.games ?? [])];
    const val = (g: AdminGameRow): number =>
      sort === 'rtp' ? (g.rtp === null ? -Infinity : Math.abs(g.rtp - g.labelRtp)) : sort === 'net' ? g.net : (g[sort] as number);
    return list.sort((a, b) => val(b) - val(a) || b.rounds - a.rounds);
  }, [p.data, sort]);
  const off = rows.filter((g) => g.flag === 'high' || g.flag === 'low');
  const min = p.data?.minRounds ?? 1000;

  const th = (key: SortKey, text: string) => (
    <th className="r" data-sort="" aria-sort={sort === key ? 'descending' : undefined} onClick={() => setSort(key)}>
      {text}
      {sort === key ? ' ↓' : ''}
    </th>
  );

  return (
    <div>
      <PageHead title="遊戲" polled={p} tools={<Segmented size="small" value={range} onChange={setRange} options={RANGES} label="時間範圍" fit />} />
      <Loading polled={p} />
      {p.data ? (
        <div className="adm-stack">
          {off.length ? (
            <Note tone="bad">
              <b>{off.map((g) => gameName(g.game)).join('、')}</b> 的實際返還率超出正常運氣範圍（差距超過 3 倍標準誤），建議檢查這款遊戲。
            </Note>
          ) : (
            <p className="small t2" style={{ margin: '0 4px' }}>
              每款遊戲玩滿 {fmtInt(min)} 局後才判斷返還率正不正常；差距超過正常運氣範圍（3 倍標準誤）會標紅。
            </p>
          )}
          {wide ? (
            <Card>
              <div className="adm-legend" style={{ marginBottom: 10 }}>
                <span>
                  <i style={{ width: 3, height: 12, borderRadius: 2, background: 'var(--label-2)' }} />
                  標示返還率
                </span>
                <span>
                  <i style={{ borderRadius: 5, background: 'var(--viz-1)' }} />
                  實際返還率
                </span>
                <span>
                  <i style={{ width: 16, height: 6, background: 'color-mix(in srgb, var(--viz-1) 30%, transparent)' }} />
                  正常運氣範圍
                </span>
              </div>
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>遊戲</th>
                      {th('rounds', '局數')}
                      {th('stake', '下注')}
                      <th className="r">派彩</th>
                      {th('net', '平台淨賺')}
                      {th('rtp', '實際 / 標示')}
                      <th>
                        <RtpAxis />
                      </th>
                      <th>判斷</th>
                      {th('maxPayout', '最大單筆派彩')}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((g) => (
                      <tr key={g.game} data-flag={g.flag === 'high' || g.flag === 'low' ? '' : undefined} data-idle={g.rounds === 0 ? '' : undefined}>
                        <td>
                          <GameCell id={g.game} sub={g.players ? `${fmtInt(g.players)} 位玩家` : undefined} />
                        </td>
                        <td className="r">{g.rounds ? fmtInt(g.rounds) : '—'}</td>
                        <td className="r">{g.rounds ? fmtU(g.stake) : '—'}</td>
                        <td className="r">{g.rounds ? fmtU(g.payout) : '—'}</td>
                        <td className={`r ${g.net > 0 ? 'good' : g.net < 0 ? 'bad' : ''}`}>{g.rounds ? fmtSigned(g.net) : '—'}</td>
                        <td className="r" title={rangeText(g)}>
                          {fmtPct(g.rtp)} <span className="t2">/ {fmtPct(g.labelRtp)}</span>
                        </td>
                        <td>
                          <RtpStrip rtp={g.rtp} label={g.labelRtp} se={g.se} flag={g.flag} />
                        </td>
                        <td>
                          <FlagChip g={g} min={min} />
                        </td>
                        <td className="r">
                          {g.maxPayout ? (
                            <>
                              {fmtU(g.maxPayout)} <span className="t2 small">{fmtMult(g.maxMult)}</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <>
              <Segmented
                size="small"
                value={sort}
                onChange={setSort}
                options={[
                  { value: 'stake', label: '下注' },
                  { value: 'rounds', label: '局數' },
                  { value: 'net', label: '淨賺' },
                  { value: 'rtp', label: '偏離' },
                ]}
                label="排序"
                full
              />
              <div className="adm-rows">
                {rows.map((g) => (
                  <div
                    key={g.game}
                    className="adm-row"
                    data-flag={g.flag === 'high' || g.flag === 'low' ? '' : undefined}
                    data-idle={g.rounds === 0 ? '' : undefined}
                    style={{ alignItems: 'flex-start' }}
                  >
                    <GameIcon id={g.game} />
                    <div className="adm-row-main">
                      <div className="adm-row-title">{gameName(g.game)}</div>
                      {g.rounds ? (
                        <>
                          <div className="adm-row-sub">
                            {fmtInt(g.rounds)} 局 · 下注 {fmtCompact(g.stake)}
                          </div>
                          <div className="adm-row-sub">
                            平台淨賺 <span className={g.net > 0 ? 'good' : g.net < 0 ? 'bad' : ''}>{fmtSigned(g.net)}</span>
                          </div>
                          <div className="adm-row-sub">
                            最大單筆 {fmtU(g.maxPayout)}（{fmtMult(g.maxMult)}）
                          </div>
                          <div style={{ marginTop: 6 }}>
                            <RtpStrip rtp={g.rtp} label={g.labelRtp} se={g.se} flag={g.flag} width={150} />
                          </div>
                        </>
                      ) : (
                        <div className="adm-row-sub">標示 {fmtPct(g.labelRtp)}</div>
                      )}
                    </div>
                    <div className="adm-row-end">
                      {g.rounds ? (
                        <>
                          <div className="num" style={{ fontWeight: 600 }}>{fmtPct(g.rtp)}</div>
                          <div className="adm-row-sub">標示 {fmtPct(g.labelRtp)}</div>
                        </>
                      ) : null}
                      <div style={{ marginTop: 4 }}>
                        <FlagChip g={g} min={min} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="caption t2" style={{ margin: '0 4px' }}>
                小圖：灰線＝標示返還率，圓點＝實際返還率，淡色條＝正常運氣範圍；刻度 80%–120%，超出的用箭頭表示。
              </p>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
