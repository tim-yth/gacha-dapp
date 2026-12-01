import { describe, expect, it } from 'vitest';
import { calcEV, DEFAULT_TIERS, stockCheck } from '../src/actuary';

describe('精算器（計劃書第 4 章）', () => {
  it('10 元包、預設賠付表：EV = 9，莊家優勢 10%', () => {
    const r = calcEV(10, DEFAULT_TIERS);
    expect(r.ev).toBe(9);
    expect(r.houseEdge).toBe(0.1);
    expect(r.ok).toBe(true);
  });

  it('機率加總不是 1 要警告', () => {
    const r = calcEV(10, [{ label: 'A', prob: 0.5, buyback: 10 }]);
    expect(r.ok).toBe(false);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it('EV 高於包價要警告（平台會虧錢）', () => {
    const r = calcEV(10, [{ label: 'A', prob: 1, buyback: 20 }]);
    expect(r.warnings.some((w) => w.includes('虧錢'))).toBe(true);
  });

  it('庫存不足要禁止開賣', () => {
    const s = stockCheck(DEFAULT_TIERS, { '歸零': 400, '半價': 200, '平手': 200, '雙倍': 150, '5倍': 40, '10倍大獎': 10 }, 1000);
    expect(s.ok).toBe(true);
    const s2 = stockCheck(DEFAULT_TIERS, { '歸零': 10 }, 1000);
    expect(s2.ok).toBe(false);
    expect(s2.missing.length).toBeGreaterThan(0);
  });
});
