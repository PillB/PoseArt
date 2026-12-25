// Small, dependency-free statistics used by every report. Each function has a
// known-answer test in tests/soak/stats.test.js.
export function mulberry32(a) {
  return function rand() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gaussian(rand) {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}
export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

// Probability that a positive outranks a negative; ties count half.
export function auc(pos, neg) {
  if (!pos.length || !neg.length) return NaN;
  const all = [...pos.map((s) => [s, 1]), ...neg.map((s) => [s, 0])].sort((a, b) => a[0] - b[0]);
  let rankSum = 0;
  for (let i = 0; i < all.length;) {
    let j = i;
    while (j < all.length && all[j][0] === all[i][0]) j++;
    const r = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) if (all[k][1]) rankSum += r;
    i = j;
  }
  return (rankSum - (pos.length * (pos.length + 1)) / 2) / (pos.length * neg.length);
}

// Percentile bootstrap over independent units (pass one value per unit; for
// clustered data resample clusters with clusterBootstrapCI instead).
export function bootstrapCI(xs, rand, { reps = 1000, level = 0.95 } = {}) {
  const est = mean(xs);
  const boots = [];
  for (let r = 0; r < reps; r++) {
    let s = 0;
    for (let i = 0; i < xs.length; i++) s += xs[Math.floor(rand() * xs.length)];
    boots.push(s / xs.length);
  }
  boots.sort((a, b) => a - b);
  const q = (p) => boots[Math.min(reps - 1, Math.max(0, Math.floor(p * reps)))];
  return { est, lo: q((1 - level) / 2), hi: q(1 - (1 - level) / 2), n: xs.length };
}

export function clusterBootstrapCI(items, clusterOf, statFn, rand, { reps = 1000, level = 0.95 } = {}) {
  const groups = new Map();
  for (const it of items) { const k = clusterOf(it); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  const keys = [...groups.keys()];
  const boots = [];
  for (let r = 0; r < reps; r++) {
    const sample = [];
    for (let i = 0; i < keys.length; i++) sample.push(...groups.get(keys[Math.floor(rand() * keys.length)]));
    const v = statFn(sample);
    if (Number.isFinite(v)) boots.push(v);
  }
  boots.sort((a, b) => a - b);
  const q = (p) => boots[Math.min(boots.length - 1, Math.max(0, Math.floor(p * boots.length)))];
  return { est: statFn(items), lo: q((1 - level) / 2), hi: q(1 - (1 - level) / 2), n: items.length, clusters: keys.length };
}

export const brier = (pairs) => mean(pairs.map(({ p, y }) => (p - y) ** 2));

// Reliability table with equal-count bins (equal-width bins hide problems when
// confidences pile up near 1, which pose models do).
export function reliability(pairs, bins = 10) {
  const s = [...pairs].sort((a, b) => a.p - b.p);
  const out = [];
  const size = s.length / bins;
  for (let b = 0; b < bins; b++) {
    const chunk = s.slice(Math.round(b * size), Math.round((b + 1) * size));
    if (chunk.length) out.push({ n: chunk.length, conf: mean(chunk.map((c) => c.p)), acc: mean(chunk.map((c) => c.y)), lo: chunk[0].p, hi: chunk[chunk.length - 1].p });
  }
  return out;
}
export function ece(pairs, bins = 10) {
  const n = pairs.length;
  return reliability(pairs, bins).reduce((s, b) => s + (b.n / n) * Math.abs(b.conf - b.acc), 0);
}

// Pool-adjacent-violators isotonic regression.
export function fitIsotonic(pairs) {
  const s = [...pairs].sort((a, b) => a.p - b.p);
  const blocks = [];
  for (const { p, y } of s) {
    blocks.push({ x: p, sum: y, n: 1 });
    while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n >= blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) {
      const b = blocks.pop(); const a = blocks[blocks.length - 1];
      a.sum += b.sum; a.n += b.n;
    }
  }
  return blocks.map((b) => ({ x: b.x, y: b.sum / b.n, n: b.n }));
}
export function applyIsotonic(model, p) {
  let y = model.length ? model[0].y : NaN;
  for (const b of model) { if (p >= b.x) y = b.y; else break; }
  return y;
}
