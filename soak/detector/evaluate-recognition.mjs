#!/usr/bin/env node
// Predictions vs reality on labelled images.
//
// Question: can the matcher tell which pose a person in a picture is in, using
// what a real detector sees? For each image and each pose class we predict
// p(match), then compare with the true label.
//
// What this is not: the targets are the same detector's landmarks of OTHER
// people in that pose, not the figure the app draws, and nobody here was trying
// to copy a figure. It measures detector plus matcher, not the app's pass rate.
//
// Leakage control: everything fitted for a person (exemplars, calibration and
// the scores the calibration is trained on) comes only from OTHER people.
// Intervals treat the person as the unit: one number per person, t interval.
import fs from 'node:fs';
import { CANONICAL_LANDMARKS } from '../../js/solarize/canonical-schema.js';
import { MEDIAPIPE_TO_CANONICAL, MOVENET_INDEX } from '../../js/solarize/detector-adapters.js';
import { matchPose } from '../../js/solarize/pose-match.js';
import { mulberry32, mean, auc, brier, ece, reliability, fitIsotonic, applyIsotonic, perClusterCI } from '../lib/stats.mjs';

export const subjectOf = (f) => f.split('/').pop().replace(/^guy_/, 'guy1_').split('_')[0];
export const labelOf = (f) => f.split('/').slice(-2)[0];

export function landmarksOf(row) {
  // Pixel aspect matters: angles are only right when x and y share a unit.
  const ax = row.w / Math.max(row.w, row.h), ay = row.h / Math.max(row.w, row.h);
  const lm = {};
  if (row.landmarks) for (const [i, n] of Object.entries(MEDIAPIPE_TO_CANONICAL)) { const p = row.landmarks[i]; lm[n] = { x: p.x * ax, y: p.y * ay, visibility: p.visibility ?? 0 }; }
  else if (row.keypoints) MOVENET_INDEX.forEach((n, i) => { const [x, y, v] = row.keypoints[i]; lm[n] = { x: x * ax, y: y * ay, visibility: v }; });
  else return null;
  return lm;
}
const targetOf = (lm) => Object.fromEntries(CANONICAL_LANDMARKS.filter((n) => !/Eye|Ear/.test(n)).map((n) => [n, lm[n]]));

export function evaluate(rows, { seed = 7, k = 5, exemplarsPerClass = 60 } = {}) {
  const rand = mulberry32(seed);
  // An image the detector crashed on is a miss, not a missing row.
  const data = rows.map((r) => ({ image: r.image, y: labelOf(r.image), subject: subjectOf(r.image), lm: r.error ? null : landmarksOf(r), ms: r.ms ?? 0 }));
  const classes = [...new Set(data.map((d) => d.y))].sort();
  const subjects = [...new Set(data.map((d) => d.subject))].sort();
  const seen = data.filter((d) => d.lm);

  // Exemplars: a fixed random draw per (person, class), so every fold uses the same pool.
  const pool = [];
  for (const s of subjects) for (const c of classes) {
    const own = seen.filter((d) => d.subject === s && d.y === c).map((d) => [rand(), d]).sort((a, b) => a[0] - b[0]).slice(0, Math.ceil(exemplarsPerClass / (subjects.length - 1)));
    pool.push(...own.map(([, d]) => ({ subject: s, y: c, target: targetOf(d.lm) })));
  }
  const pairs = data.flatMap((d) => {
    const sims = d.lm ? pool.filter((e) => e.subject !== d.subject).map((e) => ({ s: matchPose(d.lm, e.target)?.similarity ?? 0, y: e.y, from: e.subject })) : [];
    const typical = (c, without) => mean(sims.filter((x) => x.y === c && x.from !== without).map((x) => x.s).sort((a, b) => b - a).slice(0, k)) || 0;
    return classes.map((c) => ({ image: d.image, subject: d.subject, target: c, truth: d.y, raw: typical(c), y: d.y === c ? 1 : 0, detected: !!d.lm, without: Object.fromEntries(subjects.filter((s) => s !== d.subject).map((s) => [s, typical(c, s)])) }));
  });
  for (const s of subjects) {
    // The scores that train person s's calibration must not have used s either.
    const iso = fitIsotonic(pairs.filter((p) => p.subject !== s).map((p) => ({ p: p.without[s], y: p.y })));
    for (const p of pairs) if (p.subject === s) p.p = applyIsotonic(iso, p.raw);
  }
  for (const p of pairs) delete p.without;
  const byImage = Object.values(pairs.reduce((m, p) => { (m[p.image] ||= []).push(p); return m; }, {}));
  // A tie is not a guess: it scores its share of being right by luck.
  const guesses = byImage.map((ps) => { const top = Math.max(...ps.map((p) => p.raw)), best = ps.filter((p) => p.raw === top), tied = ps[0].detected && best.length > 1; return { subject: ps[0].subject, truth: ps[0].truth, tied, guess: !ps[0].detected ? null : tied ? 'tied' : best[0].target, ok: ps[0].detected ? mean(best.map((p) => p.y)) : 0 }; });
  const ci = (items, f) => perClusterCI(items, (x) => x.subject, f), at = 0.82, passes = (ps) => mean(ps.map((p) => (p.raw >= at ? 1 : 0)));
  const raw = (ps) => ps.map((p) => ({ p: p.raw, y: p.y })), cal = (ps) => ps.map((p) => ({ p: p.p, y: p.y }));
  const base = mean(pairs.map((p) => p.y));
  const confusion = Object.fromEntries(classes.map((c) => [c, Object.fromEntries([...classes, 'tied', 'none'].map((g) => [g, guesses.filter((x) => x.truth === c && (x.guess ?? 'none') === g).length]))]));
  const ms = data.map((d) => d.ms).sort((a, b) => a - b);
  // Side convention: for upright, front-facing people the person's LEFT shoulder
  // is on the RIGHT of an unmirrored photo.
  const frontal = seen.filter((d) => ['chair', 'tree'].includes(d.y) && ['nose', 'leftEar', 'rightEar', 'leftShoulder', 'rightShoulder'].every((n) => d.lm[n].visibility > 0.9) && Math.abs(d.lm.leftEar.x - d.lm.rightEar.x) > 0.04);
  return {
    images: data.length, people: subjects.length, classes, detectionRate: ci(data, (ds) => mean(ds.map((d) => (d.lm ? 1 : 0)))),
    accuracyOverImages: mean(guesses.map((g) => g.ok)), accuracy: ci(guesses, (gs) => mean(gs.map((g) => g.ok))), chance: 1 / classes.length,
    perPerson: Object.fromEntries(subjects.map((s) => [s, mean(guesses.filter((g) => g.subject === s).map((g) => g.ok))])),
    perClass: Object.fromEntries(classes.map((c) => [c, mean(guesses.filter((g) => g.truth === c).map((g) => g.ok))])),
    confusion, tied: guesses.filter((g) => g.tied).length, detectorErrors: rows.filter((r) => r.error).length,
    atShippedThreshold: { threshold: at, rightPosePasses: passes(pairs.filter((p) => p.y)), wrongPosePasses: passes(pairs.filter((p) => !p.y)), perClass: Object.fromEntries(classes.map((c) => [c, passes(pairs.filter((p) => p.y && p.truth === c))])) },
    ecePerPerson: Object.fromEntries(subjects.map((s) => [s, ece(cal(pairs.filter((p) => p.subject === s)))])),
    auc: ci(pairs, (ps) => auc(ps.filter((p) => p.y).map((p) => p.raw), ps.filter((p) => !p.y).map((p) => p.raw))),
    brierRaw: ci(pairs, (ps) => brier(raw(ps))), brierCalibrated: ci(pairs, (ps) => brier(cal(ps))), brierBaseRate: base * (1 - base),
    eceRaw: ece(raw(pairs)), eceCalibrated: ece(cal(pairs)),
    reliabilityRaw: reliability(raw(pairs)), reliabilityCalibrated: reliability(cal(pairs)),
    sideCheck: { n: frontal.length, personLeftOnImageRight: mean(frontal.map((d) => (d.lm.leftShoulder.x > d.lm.rightShoulder.x ? 1 : 0))) },
    latencyMs: { p50: ms[Math.floor(ms.length / 2)], p95: ms[Math.floor(ms.length * 0.95)] },
    pairs,
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [, , file, outDir] = process.argv;
  const rows = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const { pairs, ...summary } = evaluate(rows);
  summary.model = rows[0].model; summary.modelSha = rows[0].modelSha;
  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(`${outDir}/summary.json`, JSON.stringify(summary, null, 2));
    fs.writeFileSync(`${outDir}/predictions.jsonl`, pairs.map((p) => JSON.stringify(p)).join('\n') + '\n');
  }
  const f = (c) => `${c.est.toFixed(3)} [${c.lo.toFixed(3)}, ${c.hi.toFixed(3)}]`;
  console.log(summary.model, `detected ${f(summary.detectionRate)}  accuracy ${f(summary.accuracy)}  auc ${f(summary.auc)}\n  Brier raw ${f(summary.brierRaw)} calibrated ${f(summary.brierCalibrated)} (always-guess-base-rate ${summary.brierBaseRate.toFixed(3)})  ECE raw ${summary.eceRaw.toFixed(3)} calibrated ${summary.eceCalibrated.toFixed(3)}\n  at 0.82 ${JSON.stringify(summary.atShippedThreshold)}  ties ${summary.tied}  detector errors ${summary.detectorErrors}  ECE per person ${JSON.stringify(summary.ecePerPerson)}\n  per class ${JSON.stringify(summary.perClass)}\n  per person ${JSON.stringify(summary.perPerson)}\n  side check ${JSON.stringify(summary.sideCheck)}  latency ${JSON.stringify(summary.latencyMs)}`);
}
