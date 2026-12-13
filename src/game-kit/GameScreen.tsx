import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { GameId, GameMeta } from '../../shared/catalog';
import { GAME_BY_ID } from '../../shared/catalog';
import { useAccount } from '../api/account';
import { AmountField } from '../ui/controls';
import { Button, IconButton } from '../ui/Button';
import { AppIcon, NumberTicker, Skeleton } from '../ui/display';
import { List, Row, Section } from '../ui/List';
import { Sheet } from '../ui/Sheet';
import { Switch } from '../ui/controls';
import { fmtMoney } from '../lib/format';
import { haptic } from '../lib/haptics';
import { setSetting, useSettings } from '../lib/settings';
import { back, push } from '../app/nav';
import { betLimits, useBet } from './bet';
import { RevealHost } from './reveal';
import { DepositSheet } from '../pages/DepositSheet';
import type { GameAction, GameScreenProps } from './types';
import './game.css';
import { t, tc } from '../lib/i18n';

export function GameScreen({ gameId, stage, controls, actions, roundActive, rules, stageBackground, stageTone, maxPayoutMult }: GameScreenProps) {
  const meta = GAME_BY_ID[gameId];
  const bet = useBet(gameId, maxPayoutMult);
  const { status, account, config } = useAccount();
  const [info, setInfo] = useState(false);
  const { min, max, capped } = betLimits(config, maxPayoutMult);
  const tone = stageTone ?? (stageBackground ? 'dark' : undefined);
  const showError = !!bet.error && !roundActive;
  const short = showError && !!account && bet.amount > account.balance + 1e-9;
  const [deposit, setDeposit] = useState(false);

  useEffect(() => {
    document.title = t('{name} · Voxa Bet', { name: meta ? t(meta.name) : tc('遊戲', 'title') });
    return () => {
      // Back to the plain app name, in the language in use when the game closes.
      document.title = t('Voxa Bet');
    };
  }, [meta]);

  return (
    <div className="gs" style={stageBackground ? { background: stageBackground } : undefined} data-game={gameId}>
      <header className="gs-nav" data-tone={tone}>
        <IconButton icon="chevron.left" label={t('返回')} onClick={() => back()} />
        <h1 className="gs-title">{meta ? t(meta.name) : null}</h1>
        <IconButton icon="info" label={t('玩法說明')} onClick={() => setInfo(true)} />
      </header>

      <main className="gs-stage">{stage}</main>

      <section className="gs-panel glass glass-strong in-glass" aria-label={t('下注')}>
        <div className="gs-line">
          <span>{capped && max >= min ? t('金額 · 最多可下 {max}', { max: fmtMoney(max) }) : t('金額')}</span>
          {status === 'ready' && account ? (
            <span>
              {t('餘額')} <NumberTicker className="t-num" value={account.balance} format={fmtMoney} /> USDT
            </span>
          ) : (
            <Skeleton width={120} height={12} radius={6} />
          )}
        </div>
        <AmountField value={bet.amount} onChange={bet.setAmount} min={min} max={Math.max(min, max)} disabled={!!roundActive || status !== 'ready'} invalid={showError} />
        {controls ? <div className="gs-controls">{controls}</div> : null}
        <div className="gs-actions" data-count={showError ? 1 : Math.min(actions.length, 4)}>
          {showError ? (
            // The amount can't be played: say why on the button (short of money → straight to 儲值).
            short ? (
              <Button tone="primary" size="large" detail={t('這次下注 {amount} · 去儲值', { amount: fmtMoney(bet.amount) })} onClick={() => setDeposit(true)}>
                {t('餘額不足')}
              </Button>
            ) : (
              <Button tone="primary" size="large" disabled>
                {bet.error}
              </Button>
            )
          ) : (
            actions.slice(0, 4).map((a, i) =>
              a.onLongPress ? (
                <HoldButton key={i} action={a} />
              ) : (
                <Button key={i} tone={a.tone ?? 'primary'} size="large" detail={a.detail} loading={a.loading} disabled={a.disabled} onClick={a.onPress}>
                  {a.label}
                </Button>
              ),
            )
          )}
        </div>
      </section>

      <DepositSheet open={deposit} onClose={() => setDeposit(false)} />
      <GameInfoSheet open={info} onClose={() => setInfo(false)} meta={meta} rules={rules} />
      <RevealHost />
    </div>
  );
}

const HOLD_MS = 400;

/** A bottom button that also answers press-and-hold (touch or mouse): a tap calls onPress, holding
 *  ~400 ms calls onLongPress instead. Enter / Space stay a single press. */
function HoldButton({ action: a }: { action: GameAction }) {
  const latest = useRef(a);
  latest.current = a;
  const timer = useRef(0);
  const held = useRef(false);
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
  };
  useEffect(() => cancel, []);
  useEffect(() => {
    if (a.disabled || a.loading) cancel();
  }, [a.disabled, a.loading]);

  return (
    <Button
      tone={a.tone ?? 'primary'}
      size="large"
      detail={a.detail}
      loading={a.loading}
      disabled={a.disabled}
      feedback={false}
      className="gs-hold"
      data-auto={a.active ? '' : undefined}
      onPointerDown={(e) => {
        held.current = false;
        cancel();
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        timer.current = window.setTimeout(() => {
          timer.current = 0;
          const cur = latest.current;
          if (cur.disabled || cur.loading || !cur.onLongPress) return;
          held.current = true;
          haptic('medium');
          cur.onLongPress();
        }, HOLD_MS);
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        // The click that ends a hold already did its job (keys never start a hold).
        if (held.current && e.detail !== 0) {
          held.current = false;
          return;
        }
        held.current = false;
        haptic('light');
        latest.current.onPress();
      }}
    >
      {a.label}
    </Button>
  );
}

function GameInfoSheet({ open, onClose, meta, rules }: { open: boolean; onClose: () => void; meta: GameMeta; rules?: ReactNode }) {
  const s = useSettings();
  return (
    <Sheet open={open} onClose={onClose} detents={['medium', 'large']} title={t('玩法說明')}>
      <div className="gi-head">
        <AppIcon src={meta.coverSmall} srcLarge={meta.cover} size={64} alt="" />
        <div style={{ minWidth: 0 }}>
          <div className="t-title3">{t(meta.name)}</div>
          <div className="t-subhead t-2" style={{ marginTop: 2 }}>
            {t(meta.pitch)}
          </div>
        </div>
      </div>
      <List>
        {rules ? (
          <Section header={t('怎麼玩')}>
            <div className="gi-rules">{rules}</div>
          </Section>
        ) : null}
        <Section header={t('回報率')} footer={t('長期平均下來，每下注 100 USDT 約有這個比例回到玩家手上；每一局仍有輸有贏。')}>
          <Row title={t(meta.rtpLabel)} wrap />
        </Section>
        <Section header={t('公平')} footer={t('每一局的結果在你下注前就已決定，結束後可以自己重算驗證。')}>
          <Row
            icon="checkmark.shield"
            iconColor="var(--sys-green)"
            title={t('公平驗證')}
            chevron
            onClick={() => {
              onClose();
              push('/fairness');
            }}
          />
        </Section>
        <Section header={t('聲音與觸感')}>
          <Row icon="speaker.wave" iconColor="var(--sys-pink)" title={t('音效')} trailing={<Switch checked={s.sound} onChange={(v) => setSetting('sound', v)} label={t('音效')} />} />
          <Row icon="haptics" iconColor="var(--sys-orange)" title={t('觸感回饋')} trailing={<Switch checked={s.haptics} onChange={(v) => setSetting('haptics', v)} label={t('觸感回饋')} />} />
        </Section>
      </List>
    </Sheet>
  );
}

/** Thin wrapper some games use to show a primary action quickly. */
export function useGameMeta(gameId: GameId): GameMeta {
  return GAME_BY_ID[gameId];
}
