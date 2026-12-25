#!/usr/bin/env node
// How the matcher's two free weights were chosen, and the only place where the
// tuning half of the library is used. Prints, for each candidate, how often
// right poses, wrong poses of the same category and one-limb-wrong poses pass
// at the shipped threshold.   node soak/detector/tune.mjs [seed]
import { loadRig } from '../lib/load-app.mjs';
import { mulberry32, mean } from '../lib/stats.mjs';
import { imitation } from './identifiability.mjs';
import { inReportedHalf } from './run-identifiability.mjs';
import { rigTargetLandmarks } from '../../js/solarize/target-rig.js';
import { bestMatch } from '../../js/solarize/pose-match.js';

const { library, rig } = loadRig(); globalThis.PoseSkeleton3D = rig;
const ids = Object.keys(library).filter((i) => library[i].joints && library[i].category !== 'couple' && !inReportedHalf(i));
const rand = mulberry32(Number(process.argv[2] || 5)), views = Object.fromEntries(ids.map((i) => [i, [-10, 5, 20].flatMap((pitch) => [-40, -20, 0].map((yaw) => rigTargetLandmarks(library[i].joints, { yaw, pitch })))]));
const people = [...ids].map((i) => [rand(), i]).sort((a, b) => a[0] - b[0]).slice(0, 60).map(([, id]) => ({ id, lm: imitation(rig, library[id], { rand, noise: 0.012, jointError: 8, yaw: -20 + (rand() * 2 - 1) * 15, pitch: 5 + (rand() * 2 - 1) * 10 }) }));
const pct = (xs) => (mean(xs.map((x) => (x >= 0.82 ? 1 : 0))) * 100).toFixed(1).padStart(6);
console.log('position worstLimb |  right  sameCategory  oneLimbWrong');
for (const positionWeight of [0.35, 0.5, 0.65]) for (const worstLimbWeight of [0, 0.2, 0.4, 0.6]) {
  const s = (lm, id) => bestMatch(lm, views[id], { positionWeight, worstLimbWeight })?.similarity ?? 0;
  const right = people.map((p) => s(p.lm, p.id)), near = people.flatMap((p) => ids.filter((i) => i !== p.id && library[i].category === library[p.id].category).map((i) => s(p.lm, i)));
  const limb = people.map((p) => { const joints = { ...library[p.id].joints }; joints.leftShoulder = (joints.leftShoulder || 0) + (joints.leftShoulder > 0 ? -50 : 50); return s(imitation(rig, { joints }), p.id); });
  console.log(String(positionWeight).padEnd(8), String(worstLimbWeight).padEnd(9), '|', pct(right), pct(near).padStart(12), pct(limb).padStart(12));
}
