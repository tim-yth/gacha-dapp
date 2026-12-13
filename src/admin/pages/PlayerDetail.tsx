// One player's file: account, balance, results, play limits, rounds, balance history, money.
import type { ReactNode } from 'react';
import type { AdminLimits, AdminPlayerDetailResponse, AdminPlayRow } from '../../../shared/admin-types';
import { usePolled } from '../api';
import {
  addrUrl, fmtAgo, fmtDateTime, fmtInt, fmtMult, fmtSigned, fmtU, fmtUntil, gameName, LEDGER_KIND, txUrl, WITHDRAWAL_STATUS,
} from '../format';
import { navigate } from '../router';
import { Card, ChevronIcon, Chip, ExtLink, GameIcon, Loading, NetTag, PageHead, Tile, useNow, useWide } from '../ui';
import { PauseChip } from './Players';

function limitText(v: number | null): string {
  return v === null ? '沒有設定' : `${fmtU(v)} U`;
}

function Limits({ l, now }: { l: AdminLimits | null; now: number }) {
  if (!l) {
    return (
      <Card title="遊戲限制與暫停">
        <p className="small t2">還沒確認滿 18 歲，也沒有設定任何限制。</p>
      </Card>
    );
  }
  const pend = l.pending;
  const pendText = (k: 'wagerDay' | 'wagerWeek' | 'lossDay' | 'lossWeek') =>
    pend && k in pend ? `（${fmtDateTime(pend.at)} 起改成 ${pend[k] === null ? '不限' : `${fmtU(pend[k] as number)} U`}）` : '';
  return (
    <Card
      title="遊戲限制與暫停"
      tools={l.pause ? <Chip tone={l.pause.kind === 'exclude' ? 'bad' : 'warn'}>{l.pause.kind === 'exclude' ? '自我排除中' : '暫停中'}</Chip> : null}
    >
      <dl className="adm-kv">
        <dt>滿 18 歲確認</dt>
        <dd>{l.adultAt ? fmtDateTime(l.adultAt) : '還沒確認'}</dd>
        <dt>每天下注上限</dt>
        <dd>
          {limitText(l.wagerDay)}
          <span className="t2 small">{pendText('wagerDay')}</span>
        </dd>
        <dt>每週下注上限</dt>
        <dd>
          {limitText(l.wagerWeek)}
          <span className="t2 small">{pendText('wagerWeek')}</span>
        </dd>
        <dt>每天虧損上限</dt>
        <dd>
          {limitText(l.lossDay)}
          <span className="t2 small">{pendText('lossDay')}</span>
        </dd>
        <dt>每週虧損上限</dt>
        <dd>
          {limitText(l.lossWeek)}
          <span className="t2 small">{pendText('lossWeek')}</span>
        </dd>
        <dt>暫停或自我排除</dt>
        <dd>
          {l.pause
            ? `${l.pause.kind === 'exclude' ? '自我排除' : '暫停'}，${l.pause.forever ? '永久' : `還有 ${fmtUntil(l.pause.until, now)}（到 ${fmtDateTime(l.pause.until)}）`}`
            : '沒有'}
        </dd>
        <dt>遊戲時間提醒</dt>
        <dd>{l.reminderMinutes ? `每 ${l.reminderMinutes} 分鐘` : '關閉'}</dd>
      </dl>
    </Card>
  );
}

export function PlayRows({ plays, showPlayer = false }: { plays: AdminPlayRow[]; showPlayer?: boolean }) {
  const wide = useWide();
  const now = useNow();
  if (plays.length === 0) return <div className="adm-empty">還沒有任何一局</div>;
  if (wide) {
    return (
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th>時間</th>
              <th>遊戲</th>
              {showPlayer ? <th>玩家</th> : null}
              <th className="r">下注</th>
              <th className="r">倍率</th>
              <th className="r">派彩</th>
              <th>結果</th>
            </tr>
          </thead>
          <tbody>
            {plays.map((r) => (
              <tr key={r.id} data-big={r.big ? '' : undefined}>
                <td className="t2">{fmtDateTime(r.startedAt)}</td>
                <td>{gameName(r.game)}</td>
                {showPlayer ? (
                  <td>
                    <a
                      className="link"
                      href={`/admin/players/${encodeURIComponent(r.accountId)}`}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(`/admin/players/${encodeURIComponent(r.accountId)}`);
                      }}
                    >
                      {r.player}
                    </a>
                  </td>
                ) : null}
                <td className="r">{fmtU(r.stake)}</td>
                <td className="r">{r.status === 'active' ? '—' : fmtMult(r.mult)}</td>
                <td className="r">{r.status === 'active' ? '—' : fmtU(r.payout)}</td>
                <td>
                  {r.status === 'active' ? <Chip tone="tint">進行中</Chip> : r.big ? <Chip tone="warn">大額派彩</Chip> : <span className="t2 small">{r.summary ?? ''}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="adm-rows" style={{ background: 'transparent' }}>
      {plays.map((r) => (
        <div
          key={r.id}
          className="adm-row"
          data-big={r.big ? '' : undefined}
          data-indent=""
          role={showPlayer ? 'link' : undefined}
          tabIndex={showPlayer ? 0 : undefined}
          data-press={showPlayer ? 'fill' : undefined}
          onClick={showPlayer ? () => navigate(`/admin/players/${encodeURIComponent(r.accountId)}`) : undefined}
        >
          <GameIcon id={r.game} />
          <div className="adm-row-main">
            <div className="adm-row-title">
              {gameName(r.game)}
              {showPlayer ? <span className="t2"> · {r.player}</span> : null}
            </div>
            <div className="adm-row-sub">
              下注 {fmtU(r.stake)} · {fmtAgo(r.startedAt, now)}
            </div>
          </div>
          <div className="adm-row-end">
            {r.status === 'active' ? (
              <Chip tone="tint">進行中</Chip>
            ) : (
              <>
                <div style={{ fontWeight: 600 }} className={r.big ? '' : (r.payout ?? 0) > r.stake ? 'good' : 't2'}>
                  {fmtU(r.payout)}
                </div>
                <div className="adm-row-sub">{r.big ? `大額 · ${fmtMult(r.mult)}` : fmtMult(r.mult)}</div>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <div className="adm-rows" style={{ background: 'transparent' }}>{children}</div>;
}

export default function PlayerDetail({ id }: { id: string }) {
  const p = usePolled<AdminPlayerDetailResponse>(`/admin/players/${encodeURIComponent(id)}`);
  const now = useNow();
  const d = p.data;
  const back = (
    <a
      className="adm-back"
      href="/admin/players"
      onClick={(e) => {
        e.preventDefault();
        if (history.length > 1) history.back();
        else navigate('/admin/players');
      }}
    >
      <ChevronIcon dir="left" size={16} />
      玩家
    </a>
  );
  if (!d) {
    return (
      <div>
        <PageHead title="玩家資料" polled={p} back={back} />
        <Loading polled={p} />
      </div>
    );
  }
  const pl = d.player;
  // Name each row's network only when there is more than one to tell apart.
  const severalNetworks = Object.keys(d.chains).length > 1;
  return (
    <div>
      <PageHead title={pl.name} polled={p} back={back} />
      <div className="adm-stack">
        <Card>
          <dl className="adm-kv">
            <dt>帳號類型</dt>
            <dd>
              {pl.kind === 'wallet' ? (
                <>
                  錢包帳號{' '}
                  <ExtLink href={addrUrl(d.mainChainId !== null ? d.chains[d.mainChainId] : null, pl.address)}>
                    <span className="mono">{pl.address}</span>
                  </ExtLink>
                </>
              ) : (
                '訪客（沒連錢包，不能儲值提領）'
              )}
            </dd>
            <dt>帳號編號</dt>
            <dd className="mono">{pl.id}</dd>
            <dt>加入時間</dt>
            <dd>{fmtDateTime(pl.createdAt)}</dd>
            <dt>最近一局</dt>
            <dd>{fmtAgo(pl.lastPlayAt, now)}</dd>
            {pl.country ? (
              <>
                <dt>最近所在地區</dt>
                <dd>{pl.country}</dd>
              </>
            ) : null}
            {pl.pause ? (
              <>
                <dt>狀態</dt>
                <dd>
                  <PauseChip pause={pl.pause} />
                </dd>
              </>
            ) : null}
          </dl>
        </Card>
        <div className="adm-grid">
          <Tile label="餘額" value={fmtU(pl.balance)} unit="U" note={pl.kind === 'wallet' ? '可以提領' : '訪客不能提領'} />
          <Tile label="還沒賣回的卡" value={fmtU(d.cards.unsoldTotal)} unit="U" note={`${fmtInt(d.cards.unsold)} 張，72 小時後自動賣回`} />
          <Tile label="下注總額" value={fmtU(pl.wagered)} unit="U" note={`${fmtInt(pl.plays)} 局，贏 ${fmtInt(pl.wins)} 局`} />
          <Tile
            label="玩家淨贏（已賣回的）"
            value={fmtSigned(pl.net)}
            unit="U"
            tone={pl.net > 0 ? 'bad' : undefined}
            note={`賣回所得 ${fmtU(pl.returned)} − 下注 ${fmtU(pl.wagered)}`}
          />
          <Tile label="近 24 小時下注" value={fmtU(d.recent.wagerDay)} unit="U" note={`玩家淨贏 ${fmtSigned(-d.recent.lossDay)} U`} />
          <Tile label="近 7 天下注" value={fmtU(d.recent.wagerWeek)} unit="U" note={`玩家淨贏 ${fmtSigned(-d.recent.lossWeek)} U`} />
        </div>
        <p className="caption t2" style={{ margin: '-10px 4px 0' }}>近 24 小時、近 7 天的玩家淨贏，把還沒賣回的卡照回購價算進去。</p>
        <div className="adm-two">
          <Limits l={d.limits} now={now} />
          <Card title="儲值與提領">
            <dl className="adm-kv" style={{ marginBottom: d.deposits.length || d.withdrawals.length ? 12 : 0 }}>
              <dt>儲值總額</dt>
              <dd className="num">{fmtU(d.money.deposited)} U</dd>
              <dt>已提領</dt>
              <dd className="num">{fmtU(d.money.withdrawn)} U</dd>
              <dt>還沒付的提領</dt>
              <dd className="num">{fmtU(d.money.pending)} U</dd>
            </dl>
            {d.deposits.length || d.withdrawals.length ? (
              <Rows>
                {[
                  ...d.deposits.map((x) => ({ k: `d${x.id}`, at: x.createdAt, chainId: x.chainId, title: `儲值 ${fmtU(x.amount)} ${x.token}`, sub: x.status === 'credited' ? '已入帳' : '對不上帳號', tx: x.txHash })),
                  ...d.withdrawals.map((x) => ({ k: `w${x.id}`, at: x.createdAt, chainId: x.chainId, title: `提領 ${fmtU(x.amount)} ${x.token}`, sub: WITHDRAWAL_STATUS[x.status] ?? x.status, tx: x.txHash })),
                ]
                  .sort((a, b) => b.at - a.at)
                  .map((x) => (
                    <div key={x.k} className="adm-row">
                      <div className="adm-row-main">
                        <div className="adm-row-title">
                          {x.title}
                          {severalNetworks ? <NetTag>{d.chains[x.chainId]?.shortName ?? `網路 ${x.chainId}`}</NetTag> : null}
                        </div>
                        <div className="adm-row-sub">
                          {fmtDateTime(x.at)} · {x.sub}
                        </div>
                      </div>
                      {x.tx ? (
                        <ExtLink href={txUrl(d.chains[x.chainId], x.tx)}>
                          <span className="small">查看交易</span>
                        </ExtLink>
                      ) : null}
                    </div>
                  ))}
              </Rows>
            ) : (
              <p className="small t2" style={{ marginTop: 10 }}>沒有儲值或提領紀錄。</p>
            )}
          </Card>
        </div>
        <Card title="最近的局" sub="最新 30 局">
          <PlayRows plays={d.plays} />
        </Card>
        <Card title="餘額明細" sub="最新 50 筆">
          {d.ledger.length === 0 ? (
            <div className="adm-empty">沒有紀錄</div>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>時間</th>
                    <th>項目</th>
                    <th className="r">金額</th>
                    <th className="r">之後餘額</th>
                  </tr>
                </thead>
                <tbody>
                  {d.ledger.map((l) => (
                    <tr key={l.id}>
                      <td className="t2">{fmtDateTime(l.createdAt)}</td>
                      <td>{LEDGER_KIND[l.kind] ?? l.kind}</td>
                      <td className={`r ${l.amount > 0 ? 'good' : ''}`}>{fmtSigned(l.amount)}</td>
                      <td className="r">{fmtU(l.balanceAfter)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
