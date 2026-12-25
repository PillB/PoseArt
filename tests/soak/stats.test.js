import { describe, it, expect } from 'vitest';
import { auc, brier, ece, reliability, fitIsotonic, applyIsotonic, bootstrapCI, clusterBootstrapCI, perClusterCI, wilsonCI, gaussian, mulberry32 } from '../../soak/lib/stats.mjs';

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

describe('statistics: faults a reviewer could introduce unnoticed', () => {
  it('gaussian has mean 0, variance 1', () => { const r = mulberry32(3), xs = Array.from({ length: 50000 }, () => gaussian(r)); const m = xs.reduce((a, b) => a + b) / xs.length; expect(Math.abs(m)).toBeLessThan(0.02); expect(Math.abs(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length - 1)).toBeLessThan(0.03); });
  it('ece/brier/reliability', () => {
    expect(ece([{ p: 0.8, y: 0 }, { p: 0.2, y: 1 }], 2)).toBeCloseTo(0.8, 10);
    expect(ece([{ p: 0.9, y: 0 }], 10)).toBeCloseTo(0.9, 10);
    expect(brier([{ p: 0.5, y: 1 }])).toBe(0.25);
    expect(reliability([{ p: 0.9, y: 1 }, { p: 0.1, y: 0 }, { p: 0.8, y: 1 }, { p: 0.2, y: 0 }], 2).map((b) => b.acc)).toEqual([0, 1]);
  });
  it('isotonic cascade, any input order', () => {
    const x = [1, 0, 1, 0, 0].map((y, i) => ({ p: (i + 1) / 10, y }));
    for (const input of [x, [...x].reverse()]) for (const { p } of x) expect(applyIsotonic(fitIsotonic(input), p)).toBeCloseTo(0.4, 10);
  });
  it('interval width is 2*1.96*se', () => {
    const xs = Array.from({ length: 100 }, (_, i) => i % 2), r = mulberry32(4);
    const w = (c) => c.hi - c.lo;
    expect(Math.abs(w(bootstrapCI(xs, r, { reps: 4000 })) / 0.196 - 1)).toBeLessThan(0.1);
    expect(Math.abs(w(clusterBootstrapCI(xs.map((v, i) => ({ v, i })), (o) => o.i, (o) => o.reduce((s, q) => s + q.v, 0) / o.length, r, { reps: 4000 })) / 0.196 - 1)).toBeLessThan(0.1);
  });
  it('isotonic ties: equal inputs get one value, whatever the order', () => { for (const ys of [[0, 1], [1, 0]]) expect(applyIsotonic(fitIsotonic(ys.map((y) => ({ p: 0.5, y }))), 0.5)).toBe(0.5); });
  it('wilson interval: 100 of 100 is not certainty', () => {
    const c = wilsonCI(Array(100).fill(1)); expect(c.hi).toBeCloseTo(1, 10); expect(c.lo).toBeCloseTo(0.963, 3);
    expect(wilsonCI(Array.from({ length: 10 }, (_, i) => (i < 5 ? 1 : 0))).lo).toBeCloseTo(0.2366, 3);
  });
  it('per-person interval: t interval over person means, worked out by hand', () => {
    const items = [1, 2, 3].flatMap((v) => [{ v, who: v }, { v, who: v }]); // means 1, 2, 3: sd 1, t(2) = 4.303
    const c = perClusterCI(items, (x) => x.who, (xs) => xs.reduce((a, x) => a + x.v, 0) / xs.length);
    expect(c).toMatchObject({ est: 2, clusters: 3, n: 6 }); expect(c.hi - 2).toBeCloseTo(4.303 / Math.sqrt(3), 6);
  });
});
