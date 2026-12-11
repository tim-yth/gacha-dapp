// 玩家: list (sort, search, pages) — tap a player for the full file.
import { useEffect, useState } from 'react';
import type { AdminPlayerRow, AdminPlayerSort, AdminPlayersResponse } from '../../../shared/admin-types';
import { Button, Segmented, TextField } from '../../ui';
import { usePolled } from '../api';
import { fmtAgo, fmtInt, fmtSigned, fmtU, shortAddr } from '../format';
import { navigate } from '../router';
import { Card, ChevronIcon, Chip, Loading, PageHead, useNow, useWide } from '../ui';

const SORTS: { value: AdminPlayerSort; label: string }[] = [
  { value: 'recent', label: '最近有玩' },
  { value: 'wagered', label: '下注最多' },
  { value: 'net', label: '贏最多' },
  { value: 'new', label: '新加入' },
];

export function PauseChip({ pause }: { pause: AdminPlayerRow['pause'] }) {
  if (pause === 'exclude') return <Chip tone="bad">自我排除中</Chip>;
  if (pause === 'break') return <Chip tone="warn">暫停中</Chip>;
  return null;
}

export function kindText(p: AdminPlayerRow): string {
  if (p.kind !== 'wallet') return '訪客';
  // Wallet accounts are named after their short address already.
  return p.name === shortAddr(p.address) ? '錢包帳號' : `錢包 ${shortAddr(p.address)}`;
}

export default function Players() {
  const wide = useWide();
  const now = useNow();
  const [sort, setSort] = useState<AdminPlayerSort>('recent');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const t = window.setTimeout(() => setQ(text.trim()), 300);
    return () => window.clearTimeout(t);
  }, [text]);
  useEffect(() => setOffset(0), [sort, q]);
  const path = `/admin/players?sort=${sort}${q ? `&q=${encodeURIComponent(q)}` : ''}${offset ? `&cursor=${offset}` : ''}`;
  const p = usePolled<AdminPlayersResponse>(path);
  const rows = p.data?.players ?? [];
  const open = (id: string) => navigate(`/admin/players/${encodeURIComponent(id)}`);

  return (
    <div>
      <PageHead title="玩家" polled={p} />
      <div className="adm-toolbar">
        <div className="adm-search">
          <TextField value={text} onChange={setText} icon="magnifyingglass" placeholder="搜尋帳號編號或錢包地址" aria-label="搜尋玩家" />
        </div>
        <Segmented size="small" value={sort} onChange={setSort} options={SORTS} label="排序" fit={wide} full={!wide} />
      </div>
      {sort === 'recent' && !q ? <p className="caption t2" style={{ margin: '-4px 4px 12px' }}>依最近一局的時間排列（看最近 2 萬局裡有玩的人）。</p> : null}
      <Loading polled={p} />
      {p.data ? (
        rows.length === 0 ? (
          <div className="adm-rows">
            <div className="adm-empty">{q ? `找不到「${q}」` : '還沒有玩家'}</div>
          </div>
        ) : wide ? (
          <Card>
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>玩家</th>
                    <th className="r">餘額</th>
                    <th className="r">下注總額</th>
                    <th className="r">賣回所得</th>
                    <th className="r">玩家淨贏</th>
                    <th className="r">局數</th>
                    <th>最近一局</th>
                    <th>狀態</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} data-click="" onClick={() => open(r.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                      <td>
                        <div>{r.name}</div>
                        <div className="small t2">
                          {kindText(r)} · <span className="mono">{r.id}</span>
                        </div>
                      </td>
                      <td className="r">{fmtU(r.balance)}</td>
                      <td className="r">{fmtU(r.wagered)}</td>
                      <td className="r">{fmtU(r.returned)}</td>
                      <td className={`r ${r.net > 0 ? 'bad' : ''}`}>{fmtSigned(r.net)}</td>
                      <td className="r">{fmtInt(r.plays)}</td>
                      <td className="t2">{fmtAgo(r.lastPlayAt, now)}</td>
                      <td>
                        <PauseChip pause={r.pause} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="caption t2" style={{ marginTop: 10 }}>玩家淨贏＝賣回所得 − 下注總額；正數（紅色）代表這位玩家從平台贏走錢。</p>
          </Card>
        ) : (
          <div className="adm-rows">
            {rows.map((r) => (
              <button key={r.id} type="button" className="adm-row" data-press="fill" onClick={() => open(r.id)}>
                <div className="adm-row-main">
                  <div className="adm-row-title">
                    {r.name} <PauseChip pause={r.pause} />
                  </div>
                  <div className="adm-row-sub">
                    {kindText(r)} · {fmtInt(r.plays)} 局 · {fmtAgo(r.lastPlayAt, now)}
                  </div>
                </div>
                <div className="adm-row-end">
                  <div className={r.net > 0 ? 'bad' : ''} style={{ fontWeight: 600 }}>
                    {fmtSigned(r.net)}
                  </div>
                  <div className="adm-row-sub">餘額 {fmtU(r.balance)}</div>
                </div>
                <span className="t3">
                  <ChevronIcon />
                </span>
              </button>
            ))}
          </div>
        )
      ) : null}
      {p.data && (offset > 0 || p.data.nextCursor) ? (
        <div className="adm-more" style={{ gap: 10 }}>
          {offset > 0 ? (
            <Button tone="gray" size="small" onClick={() => setOffset(Math.max(0, offset - 50))}>
              上一頁
            </Button>
          ) : null}
          {p.data.nextCursor ? (
            <Button tone="gray" size="small" onClick={() => setOffset(Number(p.data!.nextCursor))}>
              下一頁
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
