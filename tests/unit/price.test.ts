import { describe, expect, it } from 'vitest';
import { millimes, dinars } from '../../client/src/lib.js';
describe('creator price entry', () => {
  it('round-trips exact millimes, including French decimal input', () => {
    for (const [s, n] of [
      ['35', 35000],
      ['35,005', 35005],
      ['0.001', 1],
      ['1000000.000', 1000000000],
    ] as const) {
      expect(millimes(s)).toBe(n);
      expect(millimes(dinars(n))).toBe(n);
    }
  });
  it('rejects invalid, overprecise, fractional-millime and negative values', () => {
    for (const s of ['0', '-1', '10.0001', '3e4', 'NaN', '1000000.001', ''])
      expect(() => millimes(s)).toThrow();
  });
});
