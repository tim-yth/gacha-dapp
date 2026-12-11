// 局詳情: result, the card it minted, and the seeds behind it. Once the server
// seed is revealed, 「驗算這一局」 replays the round on this device. Any anchored round can
// also be checked against the chain (「核對鏈上紀錄」, docs/anchor/README.md) — even before the
// seed is revealed, since the record only uses public data: the record re-derived here, its
// proof, and — best effort, through a public node — the transaction itself.
import { useState } from 'react';
import type { AnchorProofDTO, PlayDetailResponse } from '../../shared/api-types';
import { Page } from '../app/Page';
import { push } from '../app/nav';
import { Button } from '../ui/Button';
import { AppIcon, RarityBadge } from '../ui/display';
import { Icon } from '../ui/icons';
import { List, Row, Section } from '../ui/List';
import { showBanner } from '../ui/feedback';
import { getPlay } from '../api/endpoints';
import { GAME_BY_ID } from '../../shared/catalog';
import { CARD_BY_ID, RARITY_LABEL } from '../../shared/cards';
import { CardThumb } from '../game-kit/CardFace';
import { useResource } from '../lib/data';
import { fmtMoney, fmtMult, fmtTime } from '../lib/format';
import { haptic } from '../lib/haptics';
import { ConnectionError, LoadingRows } from './parts';
import './account.css';

type Verdict = { ok: boolean; text: string };

const CARD_STATUS: Record<string, string> = { escrow: '可賣回', sold: '已賣回', kept: '已收藏', expired: '回購期已過' };

/** Does the anchor transaction on chain carry this root? null when no node could be reached. */
async function chainHasRoot(a: AnchorProofDTO): Promise<boolean | null> {
  const { ANCHOR_CHAINS, anchoredEvents } = await import('../../shared/anchor');
  const rpc = ANCHOR_CHAINS[a.chainId]?.rpc;
  if (!rpc) return null;
  try {
    const res = await fetch(rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [a.txHash] }),
      signal: AbortSignal.timeout(8_000),
    });
    const r = ((await res.json()) as { result?: { status?: string; logs?: { address: string; topics: string[]; data: string }[] } | null }).result;
    if (!r) return null; // a node that doesn't have it (yet) can't tell us anything
    return r.status === '0x1' && anchoredEvents(r.logs ?? [], a.contract).some((e) => e.root === a.root.toLowerCase());
  } catch {
    return null;
  }
}

/** Check this round (and the seed fingerprint it used) against what was written on chain. */
async function checkAnchor(d: PlayDetailResponse): Promise<Verdict[]> {
  const a = d.anchor;
  if (!a) return [];
  const { roundLeafFromView, seedLeaf, verifyProof } = await import('../../shared/anchor');
  const out: Verdict[] = [];
  if (roundLeafFromView(d) !== a.leaf.toLowerCase() || !verifyProof(a.leaf, a.proof, a.root)) {
    return [{ ok: false, text: '這一局現在的紀錄，和當初寫上區塊鏈的內容對不起來。' }];
  }
  if (a.status !== 'done') {
    out.push({ ok: true, text: '這一局的紀錄已經排進區塊鏈，寫好之後可以再驗算一次，到鏈上核對。' });
  } else {
    const onChain = await chainHasRoot(a);
    out.push(
      onChain === null ? { ok: true, text: '這一局的紀錄和寫上區塊鏈時完全一樣；暫時連不上區塊鏈，沒能到鏈上再核對一次。' }
      : onChain ? { ok: true, text: '這一局的紀錄已經寫在區塊鏈上，和鏈上的內容完全一致。' }
      : { ok: false, text: '區塊鏈上的那筆紀錄，和這一局對不起來。' },
    );
  }
  const s = d.seedAnchor;
  if (s?.status === 'done' && s.anchoredAt !== null && s.anchoredAt < d.play.createdAt) {
    const same = seedLeaf({ seedId: s.seedId, serverSeedHash: d.play.fairness.serverSeedHash, createdAt: s.seedCreatedAt }) === s.leaf.toLowerCase() && verifyProof(s.leaf, s.proof, s.root);
    out.push(same ? { ok: true, text: '伺服器種子的指紋在這一局開始前，就已經寫在區塊鏈上。' } : { ok: false, text: '伺服器種子的指紋和寫上區塊鏈的內容對不起來。' });
  }
  return out;
}

async function copy(text: string, what: string) {
  await navigator.clipboard?.writeText(text).catch(() => {});
  haptic('light');
  showBanner({ title: `${what}已複製`, icon: 'copy' });
}

export default function PlayDetail({ id }: { id: string }) {
  const res = useResource(`play/${id}`, (s) => getPlay(id, s));
  const [verdict, setVerdict] = useState<Verdict[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [chainVerdict, setChainVerdict] = useState<Verdict[] | null>(null);
  const [chainChecking, setChainChecking] = useState(false);
  const d = res.data;
  const p = d?.play;
  const g = p ? GAME_BY_ID[p.game] : null;
  const active = p?.status === 'active';
  const mult = p?.mult ?? 0;
  const color = active ? 'var(--label-2)' : mult > 1 ? 'var(--win)' : mult === 1 ? 'var(--label)' : 'var(--loss)';

  const verify = async () => {
    if (!p || !d || !p.fairness.serverSeed) return;
    setChecking(true);
    const lines: Verdict[] = [];
    try {
      const [{ replay }, { ENGINES }, { hashServerSeed }] = await Promise.all([
        import('../../shared/engine'),
        import('../../shared/games/index'),
        import('../../shared/fair'),
      ]);
      const seed = p.fairness.serverSeed;
      if (hashServerSeed(seed) !== p.fairness.serverSeedHash) {
        lines.push({ ok: false, text: '公開的伺服器種子和當初的指紋對不起來。' });
      } else {
        const step = replay(ENGINES[p.game], { serverSeed: seed, clientSeed: p.fairness.clientSeed, nonce: p.fairness.nonce }, p.params, d.actions);
        const payout = Math.round(p.amount * (step.outcome?.payoutMult ?? 0) * 100) / 100;
        const same = step.done && Math.abs(payout - (p.payout ?? 0)) < 0.005;
        const recomputed = step.stakeUnits > 0 ? payout / (p.amount * step.stakeUnits) : 0;
        lines.push(
          same
            ? { ok: true, text: `重算結果 ${fmtMult(recomputed)}、回購 ${fmtMoney(payout)}，和這局完全一樣。` }
            : { ok: false, text: `重算結果是回購 ${fmtMoney(payout)}，和紀錄不同。` },
        );
      }
    } catch {
      lines.push({ ok: false, text: '這一局暫時沒辦法驗算，請稍後再試。' });
    }
    try {
      lines.push(...(await checkAnchor(d)));
    } catch {
      lines.push({ ok: false, text: '這一局的區塊鏈紀錄暫時沒辦法核對，請稍後再試。' });
    }
    setVerdict(lines);
    haptic(lines.every((l) => l.ok) ? 'success' : 'error');
    setChecking(false);
  };

  const checkChain = async () => {
    if (!d?.anchor) return;
    setChainChecking(true);
    let lines: Verdict[];
    try {
      lines = await checkAnchor(d);
    } catch {
      lines = [{ ok: false, text: '這一局的區塊鏈紀錄暫時沒辦法核對，請稍後再試。' }];
    }
    setChainVerdict(lines);
    haptic(lines.every((l) => l.ok) ? 'success' : 'error');
    setChainChecking(false);
  };

  const anchor = d?.anchor ?? null;
  const waitText = d?.anchorIntervalMinutes ? `等待上鏈（約 ${d.anchorIntervalMinutes} 分鐘內）` : '等待上鏈';

  return (
    <Page title="這一局">
      {res.error && !d ? <ConnectionError message={res.error} onRetry={res.reload} /> : null}
      {!d && !res.error ? <LoadingRows rows={4} icon={40} /> : null}

      {p && g ? (
        <>
          <div className="acct-head">
            <AppIcon src={g.coverSmall} srcLarge={g.cover} size={72} alt="" />
            <div className="t-headline" style={{ marginTop: 10 }}>{g.name}</div>
            <div className="t-num" style={{ fontFamily: 'var(--font-rounded)', fontSize: 44, fontWeight: 700, lineHeight: 1.15, color, marginTop: 6 }}>
              {active ? '進行中' : fmtMult(mult)}
            </div>
            {p.summary ? <div className="t-subhead t-2" style={{ marginTop: 2 }}>{p.summary}</div> : null}
            {active ? (
              <Button style={{ marginTop: 14 }} onClick={() => push(`/games/${p.game}`)}>
                回到遊戲
              </Button>
            ) : null}
          </div>

          <List>
            <Section header="結果">
              <Row title="時間" detail={fmtTime(p.createdAt)} />
              <Row title="下注" detail={<span className="t-num">{fmtMoney(p.stake)} USDT</span>} />
              {!active ? <Row title="回購價" detail={<span className="t-num" style={{ color, fontWeight: 600 }}>{fmtMoney(p.payout ?? 0)} USDT</span>} /> : null}
            </Section>

            {d.card ? (
              <Section header="開出的卡">
                <Row
                  leading={<CardThumb cardId={d.card.cardId} size={40} rarity={d.card.rarity} />}
                  leadingSize={40}
                  title={CARD_BY_ID[d.card.cardId]?.name ?? '收藏卡'}
                  subtitle={`${RARITY_LABEL[d.card.rarity]} · ${CARD_STATUS[d.card.status] ?? ''}`}
                  trailing={<RarityBadge rarity={d.card.rarity} />}
                  chevron
                  onClick={() => push('/collection')}
                />
              </Section>
            ) : null}

            <Section header="公平資訊" footer={p.fairness.serverSeed ? undefined : '這一局用的伺服器種子還沒公開。到「公平驗證」換一組新種子，就能回來驗算。'}>
              <div className="info-block">
                <span className="info-label">伺服器種子的指紋</span>
                <button type="button" className="mono" style={{ textAlign: 'left' }} onClick={() => void copy(p.fairness.serverSeedHash, '指紋')}>
                  {p.fairness.serverSeedHash}
                </button>
              </div>
              {p.fairness.serverSeed ? (
                <div className="info-block">
                  <span className="info-label">伺服器種子（已公開）</span>
                  <button type="button" className="mono" style={{ textAlign: 'left', color: 'var(--label)' }} onClick={() => void copy(p.fairness.serverSeed!, '伺服器種子')}>
                    {p.fairness.serverSeed}
                  </button>
                </div>
              ) : null}
              <Row title="你的種子" detail={<span className="mono">{p.fairness.clientSeed}</span>} />
              <Row title="局數" detail={<span className="t-num">{p.fairness.nonce}</span>} />
              {active ? null : anchor?.status === 'done' && anchor.explorerUrl ? (
                <Row
                  title="區塊鏈紀錄"
                  detail="已上鏈"
                  trailing={<Icon name="arrow.up.right" size={15} weight={2.2} />}
                  ariaLabel="已上鏈，查看區塊鏈上的紀錄"
                  onClick={() => window.open(anchor.explorerUrl!, '_blank', 'noopener')}
                />
              ) : anchor || d.anchorIntervalMinutes ? (
                <Row title="區塊鏈紀錄" detail={waitText} />
              ) : null}
              {!active && anchor ? (
                <>
                  {chainVerdict?.map((v, i) => (
                    <div key={i} className="verify-result" style={{ color: v.ok ? 'var(--win)' : 'var(--loss)' }}>
                      <Icon name={v.ok ? 'checkmark.circle' : 'exclamationmark.triangle'} size={22} weight={2} />
                      <span className="t-subhead" style={{ color: 'var(--label)', fontWeight: 500 }}>{v.text}</span>
                    </div>
                  ))}
                  <Row
                    icon="rectangle.stack"
                    iconColor="var(--sys-blue)"
                    title={chainChecking ? '核對中…' : '核對鏈上紀錄'}
                    tone="tint"
                    disabled={chainChecking}
                    onClick={() => void checkChain()}
                  />
                </>
              ) : null}
            </Section>

            {!active ? (
              <Section>
                {verdict?.map((v, i) => (
                  <div key={i} className="verify-result" style={{ color: v.ok ? 'var(--win)' : 'var(--loss)' }}>
                    <Icon name={v.ok ? 'checkmark.circle' : 'exclamationmark.triangle'} size={22} weight={2} />
                    <span className="t-subhead" style={{ color: 'var(--label)', fontWeight: 500 }}>{v.text}</span>
                  </div>
                ))}
                {p.fairness.serverSeed ? (
                  <Row icon="checkmark.shield" iconColor="var(--sys-green)" title={checking ? '驗算中…' : '驗算這一局'} tone="tint" disabled={checking} onClick={() => void verify()} />
                ) : (
                  <Row icon="key" iconColor="var(--sys-orange)" title="前往公平驗證" chevron onClick={() => push('/fairness')} />
                )}
              </Section>
            ) : null}
          </List>
        </>
      ) : null}
    </Page>
  );
}
