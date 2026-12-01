// 金額 / 倍率顯示：全站一律小數 2 位（避免 135.90000000000003 這類浮點誤差直接上畫面）。

const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 金額取到分：所有加減乘之後的結果先過這裡再存 / 比較 */
export function cents(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** 135.9 → "135.90"、12345.6 → "12,345.60" */
export function fmtMoney(n: number): string {
  return money.format(cents(n));
}

/** 帶正負號：+12.30 / −4.50（負號用全形減號，與數字等寬對齊） */
export function fmtSigned(n: number): string {
  const v = cents(n);
  if (v > 0) return '+' + money.format(v);
  if (v < 0) return '−' + money.format(-v);
  return money.format(0);
}

/** 倍率：1.3 → "1.30x" */
export function fmtMult(m: number): string {
  return (Math.round(m * 100) / 100).toFixed(2) + 'x';
}

/** 百分比：50 → "50%"，12.5 → "12.5%" */
export function fmtPct(p: number): string {
  return (Math.round(p * 10) / 10).toString() + '%';
}

export function fmtTime(t: number): string {
  const d = new Date(t);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function shortHash(h: string, head = 6, tail = 4): string {
  return h.length > head + tail + 1 ? h.slice(0, head) + '…' + h.slice(-tail) : h;
}
