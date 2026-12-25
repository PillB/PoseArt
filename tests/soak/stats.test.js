import { describe, it, expect } from 'vitest';
import { auc, brier, ece, reliability, fitIsotonic, applyIsotonic, bootstrapCI, clusterBootstrapCI, mulberry32 } from '../../soak/lib/stats.mjs';

// Expected values worked out by hand, not produced by this code.
describe('statistics have known answers', () => {
  it('auc: perfect, reversed, tied and mixed', () => {
    expect(auc([3, 4], [1, 2])).toBe(1);
    expect(auc([1, 2], [3, 4])).toBe(0);
    expect(auc([1, 1], [1, 1])).toBe(0.5);
    expect(auc([1, 3], [2, 0])).toBe(0.75); // pairs won: 1>0, 3>2, 3>0 of 4
  });
  it('brier and calibration error', () => {
    expect(brier([{ p: 1, y: 1 }, { p: 0, y: 1 }])).toBe(0.5);
    const honest = Array.from({ length: 100 }, (_, i) => ({ p: 0.3, y: i < 30 ? 1 : 0 }));
    const boastful = honest.map((x) => ({ ...x, p: 0.9 }));
    expect(ece(honest, 1)).toBeCloseTo(0, 10);
    expect(ece(boastful, 1)).toBeCloseTo(0.6, 10);
    expect(reliability(honest, 4).reduce((n, b) => n + b.n, 0)).toBe(100);
  });
  it('isotonic: pools violators and never decreases', () => {
    const m = fitIsotonic([{ p: 0.1, y: 0 }, { p: 0.2, y: 1 }, { p: 0.3, y: 0 }, { p: 0.4, y: 1 }]);
    expect(applyIsotonic(m, 0.1)).toBe(0);
    expect(applyIsotonic(m, 0.2)).toBe(0.5);
    expect(applyIsotonic(m, 0.35)).toBe(0.5);
    expect(applyIsotonic(m, 0.9)).toBe(1);
  });
  it('bootstrap interval covers the true mean about 95% of the time', () => {
    const rand = mulberry32(1);
    let hit = 0;
    for (let i = 0; i < 200; i++) {
      const xs = Array.from({ length: 60 }, () => (rand() < 0.3 ? 1 : 0));
      const c = bootstrapCI(xs, rand, { reps: 200 });
      if (c.lo <= 0.3 && c.hi >= 0.3) hit++;
    }
    expect(hit / 200).toBeGreaterThan(0.88);
  });
  it('resampling people gives wider intervals than resampling images when people differ', () => {
    const rand = mulberry32(2);
    const items = [0, 0, 1, 1].flatMap((v, person) => Array.from({ length: 50 }, () => ({ v, person })));
    const f = (xs) => xs.reduce((s, x) => s + x.v, 0) / xs.length;
    const naive = bootstrapCI(items.map((x) => x.v), rand), honest = clusterBootstrapCI(items, (x) => x.person, f, rand);
    expect(honest.hi - honest.lo).toBeGreaterThan(3 * (naive.hi - naive.lo));
  });
});
