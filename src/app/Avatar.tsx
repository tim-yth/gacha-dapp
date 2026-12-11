// Account avatar: a gradient circle derived from the account id (no photos).
import { useAccount } from '../api/account';
import { push } from './nav';
import { haptic } from '../lib/haptics';
import { t } from '../lib/i18n';

const PAIRS: [string, string][] = [
  ['var(--sys-blue)', 'var(--sys-indigo)'],
  ['var(--sys-teal)', 'var(--sys-blue)'],
  ['var(--sys-purple)', 'var(--sys-pink)'],
  ['var(--sys-orange)', 'var(--sys-pink)'],
  ['var(--sys-green)', 'var(--sys-teal)'],
  ['var(--sys-indigo)', 'var(--sys-purple)'],
  ['var(--sys-mint)', 'var(--sys-cyan)'],
  ['var(--sys-yellow)', 'var(--sys-orange)'],
];

export function avatarGradient(seed: string | null | undefined): string {
  let h = 0;
  for (const ch of seed ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [a, b] = PAIRS[h % PAIRS.length];
  return `linear-gradient(145deg, ${a}, ${b})`;
}

export function Avatar({ size = 36, seed }: { size?: number; seed?: string | null }) {
  return (
    <span className="avatar" style={{ width: size, height: size, background: seed ? avatarGradient(seed) : 'var(--fill)' }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size} height={size} fill="rgba(255,255,255,0.94)" style={{ position: 'absolute', inset: 0 }}>
        <circle cx="12" cy="9.6" r="4.1" />
        <path d="M3.6 22.4c.9-4.6 4.3-7.4 8.4-7.4s7.5 2.8 8.4 7.4z" />
      </svg>
    </span>
  );
}

/** Top-right account button on every tab root. */
export function AccountButton() {
  const { account } = useAccount();
  return (
    <button
      type="button"
      className="avatar-btn"
      aria-label={t('帳戶')}
      data-press="strong"
      onClick={() => {
        haptic('light');
        push('/account');
      }}
    >
      <Avatar seed={account?.id} size={36} />
    </button>
  );
}
