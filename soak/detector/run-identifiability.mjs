#!/usr/bin/env node
// Scores the shipped PoseScorer on library poses it was not tuned on.
// Exit 1 when the score stops separating right from wrong poses.
import { fileURLToPath } from 'node:url';
import { loadRig } from '../lib/load-app.mjs';
import { evaluateIdentifiability, buildScene } from './identifiability.mjs';
import { PoseScorer } from '../../js/solarize/pose-scorer.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';

// Tuning used the poses whose id hashes to an even number; only the odd half
// is ever reported.
const fnv = (s) => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return x >>> 0; };
export const GATES = { minTop5: 0.8, minAuc: 0.98, minTruePositive: 0.65, maxFalsePositive: 0.05 };
export const REALISTIC = { noise: 0.012, jointError: 8, yawSpread: 15 };

export function shippedScorer(library, ids) {
  const scenes = Object.fromEntries(ids.map((i) => [i, buildScene(i, library[i])]));
  const scorer = new PoseScorer();
  return (landmarks, id) => {
    scorer.reset();
    return scorer.score({ observed: [{ trackId: 1, landmarks, confidence: 0.95 }], scene: scenes[id], assignment: { resolved: true, abstain: false, assignment: [{ roleId: 'A', trackId: 1 }] }, profile: PROFILES.RGB_COMPATIBLE, runtime: { modelReady: true }, frameTimestamp: 1 }).overallScore;
  };
}

export function run({ queries = 100, seed = 777 } = {}) {
  const { library, rig } = loadRig();
  globalThis.PoseSkeleton3D = rig;
  const ids = Object.keys(library).filter((i) => library[i].joints && library[i].category !== 'couple' && fnv(i) % 2 === 1);
  const base = { library, rig, ids, queries, seed, threshold: 82 };
  const scoreFn = shippedScorer(library, ids);
  const strip = ({ rows, ...r }) => r;
  const perfect = strip(evaluateIdentifiability({ ...base, scoreFn, noise: 0 }));
  const realistic = strip(evaluateIdentifiability({ ...base, scoreFn, ...REALISTIC }));
  // Negative control: a scorer that ignores the person must look like chance.
  const control = strip(evaluateIdentifiability({ ...base, queries: 40, scoreFn: (lm, id) => fnv(id + lm.nose.x) % 1000, ...REALISTIC }));
  const failures = [];
  if (perfect.top1.est < 0.99) failures.push('a perfect imitation is not ranked first');
  if (realistic.top5.est < GATES.minTop5) failures.push('top-5 below gate');
  if (realistic.aucOwnVsOther.est < GATES.minAuc) failures.push('AUC below gate');
  if (realistic.truePositive.est < GATES.minTruePositive) failures.push('too few correct poses reach the threshold');
  if (realistic.falsePositive.est > GATES.maxFalsePositive) failures.push('too many wrong poses reach the threshold');
  if (Math.abs(control.aucOwnVsOther.est - 0.5) > 0.15) failures.push('negative control is not at chance: the evaluation itself is broken');
  return { gates: GATES, perfect, realistic, control, failures };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = run();
  console.log(JSON.stringify(r, null, 2));
  process.exitCode = r.failures.length ? 1 : 0;
}
