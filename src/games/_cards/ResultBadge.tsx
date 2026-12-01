// Result badge shown on the felt when a round ends: big multiplier + one line.
import type { ReactElement } from 'react';
import { motion } from 'motion/react';
import { useFullMotion } from '../../lib/motion';

export type ResultTone = 'win' | 'push' | 'loss';

export function toneForMult(mult: number, stakeUnits = 1): ResultTone {
  if (mult > stakeUnits + 1e-9) return 'win';
  if (mult >= stakeUnits - 1e-9 && mult > 0) return 'push';
  return 'loss';
}

/** Big centred multiplier on the felt (green win, white push, muted red loss). */
export function ResultBadge({ mult, title, tone, className }: { mult: number; title: string; tone: ResultTone; className?: string }): ReactElement {
  const full = useFullMotion();
  return (
    <motion.div
      className={`result-badge ${className ?? ''}`}
      data-tone={tone}
      initial={full ? { opacity: 0, scale: 0.6, y: 6 } : { opacity: 0 }}
      animate={full ? { opacity: 1, scale: 1, y: 0 } : { opacity: 1 }}
      transition={full ? { type: 'spring', visualDuration: 0.42, bounce: tone === 'win' ? 0.3 : 0.12 } : { duration: 0.2 }}
      role="status"
    >
      <span className="result-badge-mult">{mult.toFixed(2)}x</span>
      <span className="result-badge-title">{title}</span>
    </motion.div>
  );
}
