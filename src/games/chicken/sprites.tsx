// Vector art for 小雞過馬路: a top-down chicken, top-down cars, feathers and sparkles.
// Gradients live once in <ChickenDefs/>; car paint comes from the --car CSS variable.

export function ChickenDefs() {
  return (
    <svg className="chicken-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="chicken-g-body" cx="0.36" cy="0.3" r="0.78">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#fbfaf6" />
          <stop offset="1" stopColor="#e4dfd4" />
        </radialGradient>
        <linearGradient id="chicken-g-wing" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f7f5f0" />
          <stop offset="1" stopColor="#d9d3c6" />
        </linearGradient>
        <linearGradient id="chicken-g-beak" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffc94a" />
          <stop offset="1" stopColor="#ff9500" />
        </linearGradient>
        <linearGradient id="chicken-g-comb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff6f61" />
          <stop offset="1" stopColor="#e0241b" />
        </linearGradient>
        <linearGradient id="chicken-g-carshade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.38" />
          <stop offset="0.22" stopColor="#ffffff" stopOpacity="0.08" />
          <stop offset="0.62" stopColor="#000000" stopOpacity="0" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id="chicken-g-roof" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.34" />
          <stop offset="0.55" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id="chicken-g-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5d6f86" />
          <stop offset="0.45" stopColor="#1f2a38" />
          <stop offset="1" stopColor="#141a22" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** Seen from above, facing up the road (beak first). */
export function ChickenSprite() {
  return (
    <svg className="chicken-sprite" viewBox="0 -2 40 46" aria-hidden="true">
      {/* tail feathers */}
      <path d="M13.6 36.8 Q14.6 44 20 43.2 Q25.4 44 26.4 36.8 Z" fill="url(#chicken-g-wing)" stroke="rgba(70,58,40,0.18)" strokeWidth="0.6" />
      <path d="M20 37.5 L20 42.6 M16.8 37.4 L17.2 41.6 M23.2 37.4 L22.8 41.6" stroke="rgba(70,58,40,0.14)" strokeWidth="0.6" strokeLinecap="round" />
      {/* wings */}
      <ellipse cx="8.6" cy="27.6" rx="4.4" ry="8.8" transform="rotate(12 8.6 27.6)" fill="url(#chicken-g-wing)" stroke="rgba(70,58,40,0.2)" strokeWidth="0.6" />
      <ellipse cx="31.4" cy="27.6" rx="4.4" ry="8.8" transform="rotate(-12 31.4 27.6)" fill="url(#chicken-g-wing)" stroke="rgba(70,58,40,0.2)" strokeWidth="0.6" />
      {/* body */}
      <ellipse cx="20" cy="27.2" rx="12.4" ry="13" fill="url(#chicken-g-body)" stroke="rgba(70,58,40,0.18)" strokeWidth="0.6" />
      {/* soft shadow under the head */}
      <ellipse cx="20" cy="21.4" rx="8.4" ry="3.2" fill="rgba(110,92,60,0.14)" />
      {/* beak */}
      <path d="M16.7 5.4 Q20 -1.6 23.3 5.4 Q20 7.2 16.7 5.4 Z" fill="url(#chicken-g-beak)" stroke="rgba(150,80,0,0.25)" strokeWidth="0.5" />
      {/* head */}
      <circle cx="20" cy="13.2" r="9.4" fill="url(#chicken-g-body)" stroke="rgba(70,58,40,0.18)" strokeWidth="0.6" />
      {/* comb: a crest along the top of the head */}
      <path
        d="M20 4.9c2.3 0 2.7 2.1 1.7 3.1c1.6 0.6 1.7 2.6 0.5 3.4c1.1 0.9 0.6 2.9-1.1 3.2h-2.2c-1.7-0.3-2.2-2.3-1.1-3.2c-1.2-0.8-1.1-2.8 0.5-3.4c-1-1-0.6-3.1 1.7-3.1z"
        fill="url(#chicken-g-comb)"
        stroke="rgba(140,10,0,0.22)"
        strokeWidth="0.5"
      />
      <path d="M19.3 6.6 Q19 9.5 19.4 12.4" stroke="rgba(255,255,255,0.5)" strokeWidth="0.8" strokeLinecap="round" fill="none" />
      {/* eyes on the sides of the head */}
      <g className="chicken-eyes">
        <ellipse cx="12.5" cy="11.4" rx="1.6" ry="2.1" fill="#1c1c1e" />
        <ellipse cx="27.5" cy="11.4" rx="1.6" ry="2.1" fill="#1c1c1e" />
        <circle cx="12.1" cy="10.6" r="0.6" fill="#ffffff" />
        <circle cx="27.1" cy="10.6" r="0.6" fill="#ffffff" />
      </g>
    </svg>
  );
}

/** Seen from above, facing right (flip for left-bound lanes). */
export function CarSprite() {
  return (
    <svg className="chicken-car-svg" viewBox="0 0 72 36" aria-hidden="true">
      <rect x="5.5" y="6" width="65" height="29" rx="10" fill="rgba(0,0,0,0.34)" />
      <ellipse cx="47" cy="3.4" rx="2.9" ry="1.8" className="chicken-paint" />
      <ellipse cx="47" cy="32.6" rx="2.9" ry="1.8" className="chicken-paint" />
      <rect x="3" y="3" width="66" height="30" rx="10" className="chicken-paint" />
      <rect x="3" y="3" width="66" height="30" rx="10" fill="url(#chicken-g-carshade)" />
      <path d="M44 7.6 L53.2 9.6 Q55.8 18 53.2 26.4 L44 28.4 Q46.6 18 44 7.6 Z" fill="url(#chicken-g-glass)" />
      <path d="M19.6 8.6 L13.4 10.6 Q11.6 18 13.4 25.4 L19.6 27.4 Q17.6 18 19.6 8.6 Z" fill="url(#chicken-g-glass)" />
      <rect x="20" y="8.2" width="24" height="19.6" rx="5" className="chicken-paint" />
      <rect x="20" y="8.2" width="24" height="19.6" rx="5" fill="url(#chicken-g-roof)" />
      <path d="M57 6.2 Q64 7 66.6 11" stroke="rgba(255,255,255,0.35)" strokeWidth="1.1" strokeLinecap="round" fill="none" />
      <rect x="64.6" y="6.4" width="3.4" height="5.2" rx="1.7" fill="#fff6cc" />
      <rect x="64.6" y="24.4" width="3.4" height="5.2" rx="1.7" fill="#fff6cc" />
      <rect x="3.6" y="6.6" width="2.4" height="5" rx="1.2" fill="#ff3b30" />
      <rect x="3.6" y="24.4" width="2.4" height="5" rx="1.2" fill="#ff3b30" />
    </svg>
  );
}

export function FeatherSprite() {
  return (
    <svg viewBox="0 0 10 18" aria-hidden="true">
      <path d="M5 0.6 C9 4.6 9 12 5 17.4 C1 12 1 4.6 5 0.6 Z" fill="#fbfaf6" stroke="rgba(70,58,40,0.25)" strokeWidth="0.6" />
      <path d="M5 2.4 L5 17" stroke="rgba(70,58,40,0.22)" strokeWidth="0.6" strokeLinecap="round" />
    </svg>
  );
}

export function SparkleSprite() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 0 Q9 7 16 8 Q9 9 8 16 Q7 9 0 8 Q7 7 8 0 Z" fill="currentColor" />
    </svg>
  );
}
