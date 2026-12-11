// Pack-opening reveal: tear → card rises → 3D flip → card face with rarity
// treatment, ≈1.2 s, tap to skip. Sell back, or put it in the collection
// (放進收藏 / tap outside): it stays sellable until its 72-hour window ends.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import type { CardDTO, PlayDTO } from '../../shared/api-types';
import { CARD_BY_ID, RARITY_LABEL } from '../../shared/cards';
import { GAME_BY_ID } from '../../shared/catalog';
import { sellCards } from '../api/endpoints';
import { ApiFailure } from '../api/client';
import { Button } from '../ui/Button';
import { RarityBadge } from '../ui/display';
import { showBanner } from '../ui/feedback';
import { lockBackground, useTopLayer } from '../ui/Sheet';
import { fmtMoney, fmtMult } from '../lib/format';
import { haptic } from '../lib/haptics';
import { sfx } from '../lib/sound';
import { useFullMotion } from '../lib/motion';
import { bumpData } from '../lib/data';
import { CardBack, CardFace, PackMark } from './CardFace';
import './card.css';
import { t } from '../lib/i18n';

export type RevealResult = 'sold' | 'kept' | 'later' | 'done';

interface RevealRequest {
  id: number;
  card: CardDTO;
  play: PlayDTO | null;
  /** The card was already sold back by the auto-sell setting. */
  autoSold: boolean;
  /** Gallery demo: sell / keep resolve locally without the server. */
  demo: boolean;
  resolve: (r: RevealResult) => void;
}

let current: RevealRequest | null = null;
const listeners = new Set<() => void>();
let seq = 0;
const emit = () => listeners.forEach((l) => l());

/** Show the pack-opening reveal for a freshly minted card. */
export function revealCard(card: CardDTO, play: PlayDTO | null, opts: { autoSold?: boolean; demo?: boolean } = {}): Promise<RevealResult> {
  return new Promise((resolve) => {
    current?.resolve('later');
    current = { id: ++seq, card, play, autoSold: !!opts.autoSold, demo: !!opts.demo, resolve };
    emit();
  });
}

function closeReveal(id: number, result: RevealResult) {
  if (!current || current.id !== id) return;
  const r = current;
  current = null;
  emit();
  r.resolve(result);
}

export function RevealHost() {
  const req = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
  // Unmounting the host (leaving the game) settles a pending reveal as "later".
  useEffect(
    () => () => {
      if (current) closeReveal(current.id, 'later');
    },
    [],
  );
  if (typeof document === 'undefined') return null;
  return createPortal(<AnimatePresence>{req ? <RevealOverlay key={req.id} req={req} /> : null}</AnimatePresence>, document.body);
}

type Stage = 0 | 1 | 2 | 3 | 4;

/** Sell-back amount + tone for a card. */
export function cardOutcome(card: CardDTO) {
  const win = card.mult > 1;
  const push = card.mult === 1;
  return { win, push, lost: card.buyback <= 0 };
}

function RevealOverlay({ req }: { req: RevealRequest }) {
  const { card, play, autoSold } = req;
  const def = CARD_BY_ID[card.cardId];
  const full = useFullMotion();
  const [stage, setStage] = useState<Stage>(full ? 0 : 4);
  const [instant, setInstant] = useState(!full);
  const [busy, setBusy] = useState<null | 'sell'>(null);
  const timers = useRef<number[]>([]);
  const big = card.rarity === 'SSR' || card.rarity === 'UR';
  const { win } = cardOutcome(card);
  const canSell = !autoSold && card.status === 'escrow' && card.buyback > 0;
  const gameName = play ? GAME_BY_ID[play.game]?.name : GAME_BY_ID[card.game]?.name;

  const landed = useRef(false);
  const land = () => {
    if (landed.current) return;
    landed.current = true;
    if (big) {
      sfx('rare');
      haptic('success');
    } else if (win) {
      sfx('win');
      haptic('success');
    } else if (card.mult >= 1) {
      sfx('reveal');
      haptic('light');
    } else {
      sfx('lose');
      haptic('error');
    }
  };

  useEffect(() => {
    lockBackground(true);
    if (!full) land();
    else {
      const t = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
      t(280, () => {
        setStage(1);
        sfx('tear');
      });
      t(440, () => setStage(2));
      t(580, () => {
        setStage(3);
        land();
      });
      t(960, () => setStage(4));
    }
    return () => {
      timers.current.forEach((x) => window.clearTimeout(x));
      lockBackground(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const skip = () => {
    if (stage >= 4) return;
    timers.current.forEach((x) => window.clearTimeout(x));
    setInstant(true);
    setStage(4);
    land();
  };

  const later = () => {
    if (stage < 4) {
      skip();
      return;
    }
    if (busy) return;
    if (canSell) showBanner({ title: t('卡片放進收藏了'), subtitle: t('72 小時內隨時可以賣回，時間到會自動賣回'), image: def?.art, duration: 2200 });
    closeReveal(req.id, autoSold || !canSell ? 'done' : 'later');
  };

  useTopLayer(true, later);

  const sell = async () => {
    setBusy('sell');
    try {
      const res = req.demo ? { total: card.buyback } : await sellCards({ ids: [card.id] });
      bumpData();
      sfx('coin');
      haptic('success');
      showBanner({
        title: t('已賣回 ＋{v} USDT', { v: fmtMoney(res.total || card.buyback) }),
        subtitle: `${card.rarity} ${def ? t(def.name) : ''}`,
        tone: 'win',
        image: def?.art,
        trailing: fmtMult(card.mult),
      });
      closeReveal(req.id, 'sold');
    } catch (e) {
      setBusy(null);
      haptic('error');
      showBanner({ title: e instanceof ApiFailure ? e.message : t('賣回沒有完成，請再試一次'), tone: 'error', icon: 'exclamationmark.triangle', iconColor: 'var(--loss)' });
    }
  };

  // 放進收藏 keeps the buyback: the card waits in 收藏 › 可賣回 until it is sold or the window ends.
  const keep = () => {
    haptic('light');
    bumpData();
    showBanner({ title: t('卡片放進收藏了'), subtitle: t('72 小時內隨時可以賣回，時間到會自動賣回'), image: def?.art, duration: 2200 });
    closeReveal(req.id, 'kept');
  };

  const tr = (s: object) => (instant ? { duration: 0 } : s);
  const smooth = { type: 'spring' as const, visualDuration: 0.38, bounce: 0 };
  const snappy = { type: 'spring' as const, visualDuration: 0.34, bounce: 0.18 };
  const flipSpring = { type: 'spring' as const, visualDuration: 0.42, bounce: 0.16 };

  return (
    <motion.div
      className="rv"
      role="dialog"
      aria-modal="true"
      aria-label={t('開卡結果')}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.22 } }}
      transition={{ duration: full ? 0.16 : 0.2 }}
      onClick={later}
    >
      <div className="rv-backdrop" />
      {big && stage >= 3 ? (
        <motion.div className="edge-glow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: instant ? 0.2 : 0.5 }} aria-hidden="true" />
      ) : null}
      <div className="rv-col">
        <div className="rv-stage" onClick={(e) => (stage < 4 ? (e.stopPropagation(), skip()) : e.stopPropagation())}>
          {/* card */}
          <motion.div
            className="rv-card"
            initial={full ? { opacity: 0, y: 28, scale: 0.94 } : { opacity: 0 }}
            animate={stage >= 3 ? { opacity: 1, y: 0, scale: 1 } : stage >= 2 ? { opacity: 1, y: -14, scale: 0.97 } : { opacity: 0, y: 28, scale: 0.94 }}
            transition={tr(stage >= 3 ? snappy : smooth)}
          >
            <motion.div className="rv-flip" initial={{ rotateY: full ? 180 : 0 }} animate={{ rotateY: stage >= 3 ? 0 : 180 }} transition={tr(flipSpring)}>
              <div className="rv-face" data-side="front">
                <CardFace cardId={card.cardId} rarity={card.rarity} interactive={stage >= 4} className={stage === 3 && !instant ? 'cf-shine' : undefined} />
              </div>
              <div className="rv-face" data-side="back">
                <CardBack />
              </div>
            </motion.div>
          </motion.div>
          {/* pack */}
          {full && !instant ? (
            <motion.div
              className="rv-pack"
              initial={{ opacity: 0, scale: 0.86, y: 36 }}
              animate={{ opacity: stage >= 2 ? 0 : 1, scale: 1, y: stage >= 2 ? 150 : 0 }}
              transition={stage >= 2 ? { type: 'spring', visualDuration: 0.42, bounce: 0, opacity: { duration: 0.3, delay: 0.06 } } : snappy}
              aria-hidden="true"
            >
              <motion.div className="rv-pack-strip" animate={stage >= 1 ? { x: 46, y: -86, rotate: 17, opacity: 0 } : { x: 0, y: 0, rotate: 0, opacity: 1 }} transition={{ type: 'spring', visualDuration: 0.36, bounce: 0, opacity: { duration: 0.28, delay: 0.08 } }}>
                <div className="rv-pack-skin" />
                <div className="rv-tearline" />
              </motion.div>
              <div className="rv-pack-body">
                <div className="rv-pack-skin" />
                <div className="rv-pack-mark">
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3cqw', marginTop: '-12cqw' }}>
                    <PackMark size="30cqw" />
                    <span className="cf-back-word">{t('星匣')}</span>
                  </div>
                </div>
                <div className="rv-pack-sheen" />
              </div>
            </motion.div>
          ) : null}
        </div>

        <motion.div
          className="rv-info"
          initial={{ opacity: 0, y: full ? 14 : 0 }}
          animate={stage >= 4 ? { opacity: 1, y: 0 } : { opacity: 0, y: full ? 14 : 0 }}
          transition={instant ? { duration: 0.15 } : { type: 'spring', visualDuration: 0.32, bounce: 0 }}
          onClick={(e) => e.stopPropagation()}
          style={{ pointerEvents: stage >= 4 ? 'auto' : 'none' }}
        >
          <div className="rv-name-row">
            <RarityBadge rarity={card.rarity} />
            <span>{def ? t(def.name) : null}</span>
          </div>
          <div className="rv-amount" data-tone={win ? 'win' : undefined}>
            {fmtMoney(card.buyback)}
            <small>USDT</small>
          </div>
          <div className="rv-sub">
            {autoSold
              ? t('已自動賣回 · {mult}', { mult: fmtMult(card.mult) })
              : card.buyback > 0
                ? gameName
                  ? t('回購價 · {mult} · {game}', { mult: fmtMult(card.mult), game: t(gameName) })
                  : t('回購價 · {mult}', { mult: fmtMult(card.mult) })
                : t('這局沒中，卡片已放進收藏 · {rarity}', { rarity: t(RARITY_LABEL[card.rarity]) })}
          </div>
          <div className="rv-actions">
            {canSell ? (
              <>
                <Button size="large" tone="primary" loading={busy === 'sell'} onClick={sell} feedback={false}>
                  {t('賣回 {buyback} USDT', { buyback: fmtMoney(card.buyback) })}
                </Button>
                <Button size="large" tone="secondary" disabled={busy === 'sell'} onClick={keep}>
                  {t('放進收藏')}
                </Button>
              </>
            ) : (
              <Button size="large" tone="primary" full onClick={() => closeReveal(req.id, 'done')}>
                {t('完成')}
              </Button>
            )}
          </div>
          {canSell ? <div className="rv-hint">{t('放進收藏的卡 72 小時內隨時可以賣回，時間到會自動賣回')}</div> : null}
        </motion.div>
      </div>
      {stage < 4 ? (
        <div className="rv-skip" aria-hidden="true">
          {t('點一下跳過')}
        </div>
      ) : null}
    </motion.div>
  );
}
