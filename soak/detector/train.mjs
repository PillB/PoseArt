#!/usr/bin/env node
// Trains the step from "similarity" to "probability this is the asked pose" and
// decides whether the newly trained version may replace the current one.
//
//   node soak/detector/train.mjs predictions.jsonl [more.jsonl] --out file.json
//
// champion   : similarity from the shipped matcher, then isotonic calibration
// challenger : logistic regression on what the matcher measures separately
//              (position, direction, worst limb, coverage, best and typical example)
//
// Both are judged only on people they were not fitted on. The challenger is
// promoted only if the whole 95% interval of the paired difference in Brier
// score, one number per person, lies below zero. With six people that is a high
// bar, on purpose: a tie keeps what is already there.
import fs from 'node:fs';
import { CANONICAL_LANDMARKS } from '../../js/solarize/canonical-schema.js';
import { matchPose } from '../../js/solarize/pose-match.js';
import { landmarksOf, labelOf, subjectOf } from './evaluate-recognition.mjs';
import { mulberry32, mean, auc, ece, fitIsotonic, applyIsotonic, perClusterCI } from '../lib/stats.mjs';
import { sha256 } from '../lib/load-app.mjs';

const TARGETS = CANONICAL_LANDMARKS.filter((n) => !/Eye|Ear/.test(n));
const sigmoid = (z) => 1 / (1 + Math.exp(-z));

// Newton steps with a ridge penalty; small enough to need no library.
export function fitLogistic(X, y, { ridge = 1, steps = 25 } = {}) {
  const d = X[0].length, mu = [], sd = [];
  for (let j = 0; j < d; j++) { const c = X.map((r) => r[j]); mu[j] = mean(c); sd[j] = Math.sqrt(mean(c.map((v) => (v - mu[j]) ** 2))) || 1; }
  const Z = X.map((r) => [1, ...r.map((v, j) => (v - mu[j]) / sd[j])]); const w = new Array(d + 1).fill(0);
  for (let s = 0; s < steps; s++) {
    const g = w.map((v, j) => (j ? -ridge * v : 0)), H = w.map((_, i) => w.map((__, j) => (i === j ? (i ? ridge : 1e-9) : 0)));
    Z.forEach((z, i) => { const p = sigmoid(z.reduce((a, v, j) => a + v * w[j], 0)), q = p * (1 - p); for (let a = 0; a <= d; a++) { g[a] += z[a] * (y[i] - p); for (let b = 0; b <= d; b++) H[a][b] += q * z[a] * z[b]; } });
    const step = solve(H, g); step.forEach((v, j) => { w[j] += v; }); if (Math.hypot(...step) < 1e-8) break;
  }
  return { w, mu, sd };
}
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r; [M[i], M[p]] = [M[p], M[i]]; for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; } } return M.map((r, i) => r[n] / r[i]); }
export const predictLogistic = (m, x) => sigmoid(m.w[0] + x.reduce((s, v, j) => s + ((v - m.mu[j]) / m.sd[j]) * m.w[j + 1], 0));

const FEATURES = ['position', 'direction', 'worst', 'coverage'];
const NOTHING = { similarity: 0, ...Object.fromEntries(FEATURES.map((k) => [k, 0])) };

// What the matcher says about one picture and one pose, given other people's examples.
function describe(matches) {
  const m = [...matches].sort((a, b) => b.similarity - a.similarity), top = m.slice(0, 5), avg = (k) => (top.length ? mean(top.map((x) => x[k])) : 0);
  return { raw: avg('similarity'), x: [...FEATURES.map(avg), (m[0] || NOTHING).similarity, (m[m.length >> 1] || NOTHING).similarity] };
}

function pairsFrom(rows, rand, perPerson = 12) {
  // A picture the detector crashed on is a miss, not a missing row.
  const data = rows.map((r) => ({ image: r.image, y: labelOf(r.image), subject: subjectOf(r.image), lm: r.error ? null : landmarksOf(r) }));
  const classes = [...new Set(data.map((d) => d.y))].sort(), people = [...new Set(data.map((d) => d.subject))].sort(), pool = [];
  for (const s of people) for (const c of classes) pool.push(...data.filter((d) => d.lm && d.subject === s && d.y === c).map((d) => [rand(), d]).sort((a, b) => a[0] - b[0]).slice(0, perPerson).map(([, d]) => ({ s, c, t: Object.fromEntries(TARGETS.map((n) => [n, d.lm[n]])) })));
  const pairs = data.flatMap((d) => classes.map((c) => {
    const seen = d.lm ? pool.filter((e) => e.c === c && e.s !== d.subject).map((e) => ({ s: e.s, m: matchPose(d.lm, e.t) || NOTHING })) : [];
    // `without[s]`: the same, as if person s did not exist. Whatever is fitted
    // to judge s may only have seen this version.
    const without = Object.fromEntries(people.filter((s) => s !== d.subject).map((s) => [s, describe(seen.filter((e) => e.s !== s).map((e) => e.m))]));
    return { image: d.image, subject: d.subject, y: d.y === c ? 1 : 0, ...describe(seen.map((e) => e.m)), without };
  }));
  return { pairs, people };
}

const brierOf = (key) => (ps) => mean(ps.map((p) => (p[key] - p.y) ** 2));
const aucOf = (pairs, key, label = 'y') => auc(pairs.filter((p) => p[label]).map((p) => p[key]), pairs.filter((p) => !p[label]).map((p) => p[key]));

export function train(rows, { seed = 11 } = {}) {
  const rand = mulberry32(seed), { pairs, people } = pairsFrom(rows, rand);
  const shuffled = pairs.map((p) => [rand(), p.y]).sort((a, b) => a[0] - b[0]); pairs.forEach((p, i) => { p.fake = shuffled[i][1]; });
  for (const s of people) {
    const fit = pairs.filter((p) => p.subject !== s), X = fit.map((p) => p.without[s].x);
    const iso = fitIsotonic(fit.map((p) => ({ p: p.without[s].raw, y: p.y }))), log = fitLogistic(X, fit.map((p) => p.y)), sham = fitLogistic(X, fit.map((p) => p.fake));
    for (const p of pairs) if (p.subject === s) { p.champion = applyIsotonic(iso, p.raw); p.challenger = predictLogistic(log, p.x); p.sham = predictLogistic(sham, p.x); }
  }
  const ci = (f) => perClusterCI(pairs, (p) => p.subject, f);
  const score = (key) => ({ brier: ci(brierOf(key)), auc: aucOf(pairs, key), ece: ece(pairs.map((p) => ({ p: p[key], y: p.y }))) });
  const difference = ci((ps) => brierOf('challenger')(ps) - brierOf('champion')(ps)), shamAuc = aucOf(pairs, 'sham', 'fake');
  const perPerson = Object.fromEntries(people.map((s) => { const ps = pairs.filter((p) => p.subject === s); return [s, { champion: brierOf('champion')(ps), challenger: brierOf('challenger')(ps) }]; }));
  return { pairs: pairs.length, people: people.length, champion: score('champion'), challenger: score('challenger'), difference, perPerson, shamAuc,
    promote: difference.hi < 0 && Math.abs(shamAuc - 0.5) < 0.1, features: [...FEATURES, 'best example', 'typical example'], model: fitLogistic(pairs.map((p) => p.x), pairs.map((p) => p.y)) };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const o = process.argv.indexOf('--out'), files = process.argv.slice(2, o < 0 ? undefined : o), res = {};
  for (const f of files) { const text = fs.readFileSync(f, 'utf8'); res[f.split('/').pop().replace('.jsonl', '')] = { data: sha256(text).slice(0, 16), ...train(text.trim().split('\n').map((l) => JSON.parse(l))) }; }
  if (o > 0) fs.writeFileSync(process.argv[o + 1], JSON.stringify(res, null, 1));
  const n = (c) => `${c.est.toFixed(4)} [${c.lo.toFixed(4)}, ${c.hi.toFixed(4)}]`;
  for (const [k, r] of Object.entries(res)) console.log(`${k}: Brier champion ${n(r.champion.brier)} challenger ${n(r.challenger.brier)} difference ${n(r.difference)} | AUC ${r.champion.auc.toFixed(3)} vs ${r.challenger.auc.toFixed(3)} | ECE ${r.champion.ece.toFixed(3)} vs ${r.challenger.ece.toFixed(3)} | shuffled answers AUC ${r.shamAuc.toFixed(3)} | ${r.promote ? 'PROMOTE' : 'keep the current one'}`);
}
