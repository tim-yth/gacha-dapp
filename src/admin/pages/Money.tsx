// 資金: withdrawals waiting for a decision (approve / reject), payouts in flight, recent ones,
// deposits nobody could be credited for, and the two wallets.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { AdminMoneyResponse, AdminWithdrawalRow } from '../../../shared/admin-types';
import type { ConfigDTO } from '../../../shared/api-types';
import { Button, Sheet, showAlert, showBanner, TextField } from '../../ui';
import { adminPost, errorText, usePolled } from '../api';
import { addrUrl, fmtDateTime, fmtU, shortAddr, txUrl, WITHDRAWAL_STATUS } from '../format';
import { navigate } from '../router';
import { Card, Chip, ExtLink, Loading, Note, PageHead, Tile } from '../ui';

function useMoneyOn(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/config')
      .then((r) => r.json())
      .then((d: { config?: ConfigDTO }) => live && setOn(!!d.config?.money))
      .catch(() => live && setOn(true));
    return () => {
      live = false;
    };
  }, []);
  return on;
}

function statusTone(s: string): 'good' | 'bad' | 'warn' | 'tint' | undefined {
  if (s === 'done') return 'good';
  if (s === 'failed' || s === 'rejected') return 'bad';
  if (s === 'review') return 'warn';
  if (s === 'queued' || s === 'signed' || s === 'sent') return 'tint';
  return undefined;
}

function Balances({ title, w, explorer }: { title: string; w: { address: string; balances: Record<string, string> } | null; explorer: string }) {
  return (
    <Card title={title}>
      {w ? (
        <>
          <p className="small" style={{ marginBottom: 10 }}>
            <ExtLink href={addrUrl(explorer, w.address)}>
              <span className="mono">{w.address}</span>
            </ExtLink>
          </p>
          {w.balances.error ? (
            <p className="small bad">暫時讀不到鏈上餘額，等一下會自動再試。</p>
          ) : (
            <dl className="adm-kv">
              {Object.entries(w.balances).map(([sym, v]) => (
                <div key={sym} style={{ display: 'contents' }}>
                  <dt>{sym === 'BNB' ? 'BNB（付手續費用）' : sym}</dt>
                  <dd className="num">{Number(v).toLocaleString('zh-TW', { maximumFractionDigits: sym === 'BNB' ? 5 : 2 })}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      ) : (
        <p className="small t2">還沒設定出款錢包。</p>
      )}
    </Card>
  );
}

function WithdrawalList({
  rows,
  explorer,
  empty,
  actions,
}: {
  rows: AdminWithdrawalRow[];
  explorer: string;
  empty: string;
  actions?: (w: AdminWithdrawalRow) => ReactNode;
}) {
  if (rows.length === 0) return <div className="adm-empty">{empty}</div>;
  return (
    <div className="adm-rows" style={{ background: 'transparent' }}>
      {rows.map((w) => (
        <div key={w.id} className="adm-row adm-wd">
          <div className="adm-row-main">
            <div className="adm-row-title num">
              {fmtU(w.amount)} {w.token} <Chip tone={statusTone(w.status)}>{WITHDRAWAL_STATUS[w.status] ?? w.status}</Chip>
            </div>
            <div className="adm-row-sub">
              {fmtDateTime(w.createdAt)} · 給 <ExtLink href={addrUrl(explorer, w.toAddress)}>{shortAddr(w.toAddress)}</ExtLink> ·{' '}
              <a
                className="link"
                href={`/admin/players/${encodeURIComponent(w.accountId)}`}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(`/admin/players/${encodeURIComponent(w.accountId)}`);
                }}
              >
                看玩家
              </a>
              {w.txHash ? (
                <>
                  {' · '}
                  <ExtLink href={txUrl(explorer, w.txHash)}>查看交易</ExtLink>
                </>
              ) : null}
            </div>
            {w.reason ? <div className="adm-row-sub" style={{ whiteSpace: 'normal' }}>原因：{w.reason}</div> : null}
          </div>
          {actions ? <div className="adm-wd-actions">{actions(w)}</div> : null}
        </div>
      ))}
    </div>
  );
}

export default function Money() {
  const on = useMoneyOn();
  const p = usePolled<AdminMoneyResponse>(on ? '/admin/money' : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<AdminWithdrawalRow | null>(null);
  const [reason, setReason] = useState('');

  if (on === false) {
    return (
      <div>
        <PageHead title="資金" />
        <Card>
          <p>儲值提領尚未開放。</p>
          <p className="small t2" style={{ marginTop: 6 }}>開放之後，這裡會顯示等你核准的提領、出款進度和兩個錢包的餘額。</p>
        </Card>
      </div>
    );
  }
  const d = p.data;
  const explorer = d?.chain.explorer ?? '';

  const approve = async (w: AdminWithdrawalRow) => {
    const ok = await showAlert({
      title: '核准這筆提領？',
      message: `${fmtU(w.amount)} ${w.token} 會從出款錢包付給 ${shortAddr(w.toAddress)}，送出後就不能收回。`,
      actions: [
        { label: '取消', value: false, tone: 'cancel' },
        { label: '核准出款', value: true, tone: 'primary' },
      ],
    });
    if (!ok) return;
    setBusy(w.id);
    try {
      await adminPost(`/admin/withdrawals/${encodeURIComponent(w.id)}/approve`);
      showBanner({ title: '已核准，幾分鐘內會出款', tone: 'win' });
      p.refresh();
    } catch (e) {
      showBanner({ title: '沒有核准成功', subtitle: errorText(e), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const reject = async () => {
    const w = rejecting;
    if (!w) return;
    const ok = await showAlert({
      title: '確定拒絕？',
      message: `${fmtU(w.amount)} ${w.token} 會退回玩家的餘額。${reason.trim() ? `原因：${reason.trim()}` : ''}`,
      actions: [
        { label: '取消', value: false, tone: 'cancel' },
        { label: '拒絕並退回', value: true, tone: 'destructive' },
      ],
    });
    if (!ok) return;
    setBusy(w.id);
    try {
      await adminPost(`/admin/withdrawals/${encodeURIComponent(w.id)}/reject`, { reason: reason.trim() || null });
      showBanner({ title: '已拒絕，錢已退回玩家餘額', tone: 'neutral' });
      setRejecting(null);
      setReason('');
      p.refresh();
    } catch (e) {
      showBanner({ title: '沒有拒絕成功', subtitle: errorText(e), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHead title="資金" polled={on ? p : undefined} />
      {on === null ? null : <Loading polled={p} />}
      {d ? (
        <div className="adm-stack">
          {d.waiting.some((w) => w.status === 'review') ? (
            <Note tone="warn">有 {d.waiting.filter((w) => w.status === 'review').length} 筆提領等你核准。</Note>
          ) : null}
          <div className="adm-grid" data-cols="4">
            <Tile label="儲值總額" value={fmtU(d.totals.deposited)} unit="U" note="已入帳的儲值" />
            <Tile label="提領總額" value={fmtU(d.totals.withdrawn)} unit="U" note="已經付出去的" />
            <Tile label="待出款" value={fmtU(d.totals.owed)} unit="U" note="核准中＋排隊＋出款中" />
            <Tile label="錢包帳號餘額合計" value={fmtU(d.totals.walletBalances)} unit="U" note="玩家隨時可以提領的錢" />
          </div>
          <Card title="等你決定的提領" sub="超過自動出款額度的提領會停在這裡">
            <WithdrawalList
              rows={d.waiting}
              explorer={explorer}
              empty="沒有等你決定的提領"
              actions={(w) => (
                <>
                  {w.status === 'review' ? (
                    <Button size="small" loading={busy === w.id} onClick={() => void approve(w)}>
                      核准
                    </Button>
                  ) : null}
                  <Button size="small" tone="plain-destructive" disabled={busy === w.id} onClick={() => setRejecting(w)}>
                    拒絕
                  </Button>
                </>
              )}
            />
          </Card>
          <Card title="出款中" sub="已經送上鏈，等確認">
            <WithdrawalList rows={d.inflight} explorer={explorer} empty="目前沒有出款中的提領" />
          </Card>
          <div className="adm-two">
            <Balances title="儲值錢包" w={d.wallets.deposit} explorer={explorer} />
            <Balances title="出款錢包" w={d.wallets.hot} explorer={explorer} />
          </div>
          <Card title="不明來源的儲值" sub="轉進儲值地址、但對不上任何玩家的錢">
            {d.unmatchedDeposits.length === 0 ? (
              <div className="adm-empty">沒有</div>
            ) : (
              <div className="adm-rows" style={{ background: 'transparent' }}>
                {d.unmatchedDeposits.map((x) => (
                  <div key={x.id} className="adm-row">
                    <div className="adm-row-main">
                      <div className="adm-row-title num">
                        {fmtU(x.amount)} {x.token}
                      </div>
                      <div className="adm-row-sub">
                        {fmtDateTime(x.createdAt)} · 從 <ExtLink href={addrUrl(explorer, x.from)}>{shortAddr(x.from)}</ExtLink>
                      </div>
                    </div>
                    <ExtLink href={txUrl(explorer, x.txHash)}>
                      <span className="small">查看交易</span>
                    </ExtLink>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title="最近結束的提領" sub="最新 30 筆">
            <WithdrawalList rows={d.recent} explorer={explorer} empty="還沒有" />
          </Card>
          <p className="caption t2" style={{ textAlign: 'center' }}>{d.chain.name}</p>
        </div>
      ) : null}
      <Sheet open={rejecting !== null} onClose={() => setRejecting(null)} detents={['fit']} title="拒絕提領">
        {rejecting ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '4px 16px 20px' }}>
            <p className="small t2">
              {fmtU(rejecting.amount)} {rejecting.token}（給 {shortAddr(rejecting.toAddress)}）會退回玩家的餘額。原因只記在後台（玩家看不到），可以不填。
            </p>
            <TextField value={reason} onChange={setReason} placeholder="原因（選填）" maxLength={200} aria-label="拒絕原因" />
            <Button tone="destructive" full loading={busy === rejecting.id} onClick={() => void reject()}>
              拒絕並退回餘額
            </Button>
          </div>
        ) : (
          <div />
        )}
      </Sheet>
    </div>
  );
}
