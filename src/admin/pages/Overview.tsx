// 總覽: how the site is doing in a time range, what is owed right now, and the pause switch.
import { useState } from 'react';
import type { AdminBucket, AdminHotWallet, AdminOverviewResponse, AdminRange, AdminSeriesResponse } from '../../../shared/admin-types';
import { Button, Segmented, showAlert, showBanner, Switch } from '../../ui';
import { adminPost, errorText, usePolled } from '../api';
import ColumnChart from '../charts/ColumnChart';
import { fmtCompact, fmtDateTime, fmtDay, fmtHour, fmtInt, fmtPct, fmtSigned, fmtU } from '../format';
import { Card, Chip, Loading, Note, PageHead, Tile } from '../ui';

const RANGES: { value: AdminRange; label: string }[] = [
  { value: '24h', label: '24 小時' },
  { value: '7d', label: '7 天' },
  { value: '30d', label: '30 天' },
  { value: 'all', label: '全部' },
];
const RANGE_TEXT: Record<AdminRange, string> = { '24h': '最近 24 小時', '7d': '最近 7 天', '30d': '最近 30 天', all: '開站以來' };

/** Under the withdrawal wallet's total: which coins it adds up and whether a network is missing from it. */
function hotNote(hot: AdminHotWallet): string {
  if (hot.usd === null) return '暫時讀不到鏈上餘額';
  const unread = hot.networks.filter((n) => n.usd === null).map((n) => n.shortName);
  if (unread.length) return `${unread.join('、')} 暫時讀不到，沒算進去`;
  return hot.networks.length > 1 ? `USDT＋USDC，${hot.networks.length} 個網路合計` : 'USDT＋USDC';
}

function safetyTone(ratio: number): { tone: 'good' | 'warn' | 'bad'; text: string; color: string } {
  if (ratio < 1) return { tone: 'bad', text: '不夠付', color: 'var(--status-critical)' };
  if (ratio < 1.2) return { tone: 'warn', text: '偏低', color: 'var(--status-serious)' };
  return { tone: 'good', text: '足夠', color: 'var(--status-good)' };
}

function Safety({ o }: { o: AdminOverviewResponse }) {
  if (!o.money) {
    return (
      <Card title="資金安全度">
        <p className="t2 small">儲值提領尚未開放，玩家還不能把錢領走，所以暫時不用看這一項。</p>
      </Card>
    );
  }
  const { ratio, reserve, owed } = o.safety;
  const hot = o.money.hot;
  const s = ratio !== null ? safetyTone(ratio) : null;
  return (
    <Card title="資金安全度" sub="出款錢包的錢，夠不夠付玩家可以領走的錢" tools={s ? <Chip tone={s.tone}>{s.text}</Chip> : null}>
      <div className="adm-hero" style={{ marginBottom: 12 }}>
        <div className="adm-hero-value" style={{ fontSize: 40, lineHeight: '46px' }}>
          {ratio === null ? (owed === 0 && reserve !== null ? '不欠錢' : '—') : ratio.toFixed(2)}
          {ratio !== null ? <small>倍</small> : null}
        </div>
      </div>
      {ratio !== null && s ? (
        <div style={{ position: 'relative', marginBottom: 14 }}>
          <div className="adm-meter" style={{ ['--meter' as string]: s.color }}>
            <div style={{ width: `${Math.min(100, (ratio / 2) * 100)}%` }} />
          </div>
          <div className="caption t2" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
            <span>0</span>
            <span>1 倍（剛好夠）</span>
            <span>2 倍以上</span>
          </div>
        </div>
      ) : null}
      <dl className="adm-kv">
        <dt>出款錢包餘額</dt>
        <dd className="num">{hot ? (hot.usd !== null ? `${fmtU(hot.usd)} U` : '暫時讀不到') : '還沒設定出款錢包'}</dd>
        {hot && hot.networks.length > 1
          ? hot.networks.map((n) => (
              <div key={n.chainId} style={{ display: 'contents' }}>
                <dt style={{ paddingLeft: 14 }}>{n.shortName}</dt>
                <dd className="num t2">{n.usd !== null ? `${fmtU(n.usd)} U` : '暫時讀不到'}</dd>
              </div>
            ))
          : null}
        <dt>玩家可以領走的錢</dt>
        <dd className="num">{fmtU(owed)} U</dd>
      </dl>
      {hot && hot.usd !== null && hot.networks.some((n) => n.usd === null) ? (
        <p className="caption" style={{ marginTop: 10, color: 'light-dark(#a15c00, #ffc45a)' }}>
          {hot.networks.filter((n) => n.usd === null).map((n) => n.shortName).join('、')} 暫時讀不到，倍數只算了讀得到的網路，實際會比這個高。
        </p>
      ) : null}
      <p className="caption t2" style={{ marginTop: 10 }}>
        玩家可以領走的錢＝錢包帳號的餘額＋待出款＋他們還沒賣回的卡。低於 1 倍代表大家同時提領時錢不夠。訪客不能提領，不算在內。
      </p>
    </Card>
  );
}

function PauseCard({ o, onChanged }: { o: AdminOverviewResponse; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const change = async (paused: boolean) => {
    const ok = await showAlert({
      title: paused ? '要暫停全站開局嗎？' : '要恢復開局嗎？',
      message: paused
        ? '所有玩家都不能開新局。進行中的局、賣回卡片和提領照常。'
        : '玩家馬上就能再開新局。',
      actions: [
        { label: '取消', value: false, tone: 'cancel' },
        { label: paused ? '暫停開局' : '恢復開局', value: true, tone: paused ? 'destructive' : 'primary' },
      ],
    });
    if (!ok) return;
    setBusy(true);
    try {
      await adminPost('/admin/pause', { paused });
      showBanner({ title: paused ? '已暫停全站開局' : '已恢復開局', tone: paused ? 'loss' : 'win' });
      onChanged();
    } catch (e) {
      showBanner({ title: '沒有改成功', subtitle: errorText(e), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="全站暫停開局" sub={o.paused ? `已暫停（${fmtDateTime(o.pausedAt)} 起）` : '遇到問題時，先讓所有人停止開新局'}>
      <label className="adm-check" style={{ background: 'var(--adm-card-2)' }}>
        <span>{o.paused ? '目前暫停中' : '目前正常開放'}</span>
        <Switch checked={o.paused} onChange={(v) => void change(v)} label="全站暫停開局" disabled={busy} />
      </label>
    </Card>
  );
}

function Trend({ range }: { range: AdminRange }) {
  const [bucketPref, setBucketPref] = useState<AdminBucket>('day');
  const bucket: AdminBucket = range === '24h' ? 'hour' : range === '7d' ? bucketPref : 'day';
  const [table, setTable] = useState(false);
  const s = usePolled<AdminSeriesResponse>(`/admin/series?range=${range}&bucket=${bucket}`);
  const pts = s.data?.points ?? [];
  const xLabel = bucket === 'hour' ? (range === '24h' ? fmtHour : (t: number) => `${fmtDay(t)} ${fmtHour(t)}`) : fmtDay;
  const tip = (i: number) => {
    const p = pts[i];
    return (
      <>
        <span>{bucket === 'hour' ? `${fmtDay(p.t)} ${fmtHour(p.t)}` : fmtDay(p.t)}</span>
        <b>下注 {fmtU(p.stake)} U</b>
        <div className="adm-tip-row">
          <span>派彩 {fmtU(p.payout)} · {fmtInt(p.rounds)} 局</span>
        </div>
        <div className={p.net >= 0 ? 'good' : 'bad'} style={{ fontWeight: 600 }}>
          平台淨賺 {fmtSigned(p.net)} U
        </div>
      </>
    );
  };
  return (
    <Card
      title="趨勢"
      sub={bucket === 'hour' ? '每小時（台灣時間）' : '每天（台灣時間）'}
      tools={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {range === '7d' ? (
            <Segmented
              size="small"
              value={bucketPref}
              onChange={setBucketPref}
              options={[
                { value: 'hour', label: '按小時' },
                { value: 'day', label: '按天' },
              ]}
              label="統計單位"
            />
          ) : null}
          <Button tone="plain" size="small" onClick={() => setTable((v) => !v)}>
            {table ? '看圖' : '看表格'}
          </Button>
        </div>
      }
    >
      {s.error && !s.data ? <p className="bad small">{s.error}</p> : null}
      {table ? (
        <div className="adm-table-wrap" style={{ maxHeight: 360 }}>
          <table className="adm-table">
            <thead>
              <tr>
                <th>時間</th>
                <th className="r">局數</th>
                <th className="r">下注</th>
                <th className="r">派彩</th>
                <th className="r">平台淨賺</th>
              </tr>
            </thead>
            <tbody>
              {[...pts].reverse().map((p) => (
                <tr key={p.t}>
                  <td>{bucket === 'hour' ? `${fmtDay(p.t)} ${fmtHour(p.t)}` : fmtDay(p.t)}</td>
                  <td className="r">{fmtInt(p.rounds)}</td>
                  <td className="r">{fmtU(p.stake)}</td>
                  <td className="r">{fmtU(p.payout)}</td>
                  <td className={`r ${p.net > 0 ? 'good' : p.net < 0 ? 'bad' : ''}`}>{fmtSigned(p.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="adm-stack" style={{ gap: 14 }}>
          <div>
            <div className="small t2" style={{ marginBottom: 4 }}>下注額（U）</div>
            <ColumnChart
              points={pts.map((p) => ({ t: p.t, value: p.stake }))}
              xLabel={xLabel}
              yLabel={fmtCompact}
              tip={tip}
              stale={s.loading && !!s.data}
              height={180}
              label="下注額趨勢"
            />
          </div>
          <div>
            <div className="small t2" style={{ marginBottom: 4 }}>平台淨賺（U，往下是玩家贏走）</div>
            <ColumnChart
              points={pts.map((p) => ({ t: p.t, value: p.net }))}
              xLabel={xLabel}
              yLabel={fmtCompact}
              tip={tip}
              signed
              stale={s.loading && !!s.data}
              height={180}
              label="平台淨賺趨勢"
            />
          </div>
        </div>
      )}
    </Card>
  );
}

export default function Overview() {
  const [range, setRange] = useState<AdminRange>('24h');
  const o = usePolled<AdminOverviewResponse>(`/admin/overview?range=${range}`);
  const d = o.data;
  return (
    <div>
      <PageHead
        title="總覽"
        polled={o}
        tools={<Segmented size="small" value={range} onChange={setRange} options={RANGES} label="時間範圍" fit />}
      />
      <Loading polled={o} />
      {d ? (
        <div className="adm-stack">
          {d.paused ? (
            <Note tone="bad">
              <b>全站已暫停開局</b>（{fmtDateTime(d.pausedAt)} 起）。玩家不能開新局，賣回卡片和提領照常。
            </Note>
          ) : null}
          <section className="adm-card">
            <div className="adm-hero">
              <div>
                <div className="small t2">{RANGE_TEXT[range]} · 平台淨賺</div>
                <div className={`adm-hero-value ${d.net < 0 ? 'bad' : ''}`}>
                  {fmtSigned(d.net)}
                  <small>U</small>
                </div>
                <div className="small t2">
                  下注 {fmtU(d.stake)} − 派彩 {fmtU(d.payout)}
                  {d.net < 0 ? '，這段時間玩家贏走比較多' : ''}
                </div>
              </div>
              <div className="adm-hero-side">
                <div className="small t2">實際返還率（RTP）</div>
                <div style={{ fontSize: 28, fontWeight: 650, lineHeight: '34px' }}>{fmtPct(d.rtp)}</div>
                <div className="caption t2">派彩 ÷ 下注，各遊戲標示約 97%–99.6%</div>
              </div>
            </div>
          </section>
          <div className="adm-grid" data-cols="6">
            <Tile label="新玩家" value={fmtInt(d.players.new)} unit="人" note={`全部 ${fmtInt(d.players.total)} 人`} />
            <Tile label="有玩的玩家" value={fmtInt(d.players.active)} unit="人" note="這段時間至少玩過一局" />
            <Tile label="局數" value={fmtInt(d.rounds.settled)} unit="局" note={d.rounds.open ? `另有 ${fmtInt(d.rounds.open)} 局還在進行` : '已結束的局'} />
            <Tile label="下注總額" value={fmtCompact(d.stake)} unit="U" note={`${fmtU(d.stake)} U`} />
            <Tile label="派彩總額" value={fmtCompact(d.payout)} unit="U" note="開出的卡片回購價合計" />
            <Tile label="平均每局下注" value={d.rounds.settled ? fmtU(d.stake / d.rounds.settled) : '—'} unit={d.rounds.settled ? 'U' : undefined} note="下注總額 ÷ 局數" />
          </div>
          <Trend range={range} />
          <h2 className="adm-section-title">現在欠玩家的錢</h2>
          <div className="adm-grid" data-cols="4">
            <Tile label="玩家餘額合計" value={fmtCompact(d.balances.total)} unit="U" note={`錢包帳號 ${fmtU(d.balances.wallets)} · 訪客 ${fmtU(d.balances.guests)}`} />
            <Tile label="還沒賣回的卡" value={fmtCompact(d.unsoldCards.total)} unit="U" note={`${fmtInt(d.unsoldCards.count)} 張，72 小時後自動賣回`} />
            <Tile label="待出款" value={fmtCompact(d.pendingWithdrawals.total)} unit="U" note={`${fmtInt(d.pendingWithdrawals.count)} 筆還沒付`} />
            <Tile
              label="出款錢包餘額"
              value={d.money ? (d.money.hot?.usd !== null && d.money.hot ? fmtCompact(d.money.hot.usd) : '—') : '未開放'}
              unit={d.money?.hot?.usd != null ? 'U' : undefined}
              note={d.money ? (d.money.hot ? hotNote(d.money.hot) : '還沒設定出款錢包') : '儲值提領尚未開放'}
            />
          </div>
          <div className="adm-two">
            <Safety o={d} />
            <PauseCard o={d} onChanged={o.refresh} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
