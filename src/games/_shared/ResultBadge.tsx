// Big multiplier shown on the stage when a round ends (win green, loss red-gray).
import { AnimatePresence, motion } from 'motion/react';
import type { CSSProperties, ReactNode } from 'react';

export interface ResultInfo {
  /** Changes every round so the badge pops again. */
  key: string | number;
  mult: number;
  /** Second line, e.g. 回購 20.00 USDT. */
  caption?: ReactNode;
}

export function toneOf(mult: number): 'win' | 'even' | 'part' | 'loss' {
  if (mult > 1) return 'win';
  if (mult === 1) return 'even';
  if (mult > 0) return 'part';
  return 'loss';
}

export function ResultBadge({ result, reduced, className, style }: { result: ResultInfo | null; reduced?: boolean; className?: string; style?: CSSProperties }) {
  return (
    <div className={`g3-result ${className ?? ''}`} style={style} aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        {result ? (
          <motion.div
            key={result.key}
            className="g3-result-inner"
            data-tone={toneOf(result.mult)}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.7, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.92, transition: { duration: 0.15 } }}
            transition={reduced ? { duration: 0.2 } : { type: 'spring', visualDuration: 0.42, bounce: result.mult > 1 ? 0.35 : 0.12 }}
          >
            <span className="g3-result-mult">{result.mult.toFixed(2)}x</span>
            {result.caption ? <span className="g3-result-cap">{result.caption}</span> : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
