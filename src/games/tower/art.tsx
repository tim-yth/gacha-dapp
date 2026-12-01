// Vector art for 高塔攀爬 (24×24 viewBox, coloured from tower.css with system tokens).
import { useId } from 'react';

/** Rounded five-point star (SF "star.fill" proportions) for a safe step. */
export function Star() {
  return (
    <svg className="tw-star" viewBox="0 0 24 24" aria-hidden="true">
      <path
        className="tw-star-body"
        d="M12 3.1l2.62 5.31 5.86.85-4.24 4.13 1 5.84L12 16.47l-5.24 2.76 1-5.84-4.24-4.13 5.86-.85z"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Round bomb with a lit fuse; `hit` adds a flash burst behind it. */
export function Bomb({ hit }: { hit?: boolean }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className="tw-bomb" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}g`} cx="0.36" cy="0.3" r="0.78">
          <stop className="tw-bomb-s0" offset="0" />
          <stop className="tw-bomb-s1" offset="0.55" />
          <stop className="tw-bomb-s2" offset="1" />
        </radialGradient>
      </defs>
      {hit ? <circle className="tw-bomb-flash" cx="11.4" cy="13.6" r="11" /> : null}
      <path className="tw-bomb-fuse" d="M15.6 7.2c.8-1.8 2.3-2.6 4.1-2.1" fill="none" strokeWidth="1.3" strokeLinecap="round" />
      <rect className="tw-bomb-cap" x="13.3" y="5.9" width="4.2" height="3.3" rx="0.9" transform="rotate(42 15.4 7.55)" />
      <circle cx="11.4" cy="13.9" r="6.6" fill={`url(#${id}g)`} />
      <ellipse className="tw-bomb-shine" cx="8.9" cy="10.9" rx="2.2" ry="1.25" transform="rotate(-38 8.9 10.9)" />
      <path className="tw-bomb-spark" d="M20.2 2.4l.55 1.65 1.65.55-1.65.55-.55 1.65-.55-1.65L18 4.6l1.65-.55z" />
    </svg>
  );
}
