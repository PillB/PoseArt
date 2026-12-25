#!/usr/bin/env node
// Does the shipped match score separate right from wrong poses, on pictures of
// the shapes phones and laptops really send? Exit 1 when it stops doing so.
//
// Every "person" here is the app's own figure, disturbed. That is an upper
// bound: a detector and a real body can only make it worse.
import { fileURLToPath } from 'node:url';
import { loadRig } from '../lib/load-app.mjs';
import { mulberry32, mean, wilsonCI } from '../lib/stats.mjs';
import { evaluateIdentifiability, buildScene, imitation } from './identifiability.mjs';
import { PoseScorer } from '../../js/solarize/pose-scorer.js';
import { SolarizeEngine } from '../../js/solarize/engine.js';
import { CANONICAL_BONES } from '../../js/solarize/canonical-schema.js';
import { MOVENET_INDEX } from '../../js/solarize/detector-adapters.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';

// The matcher's weights were chosen with tune.mjs on poses whose id hashes to
// an even number; only the odd half is reported. About a quarter of the odd half
// has a near twin in the even half, so the halves are not fully independent.
const fnv = (s) => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619); } return x >>> 0; };
export const inReportedHalf = (id) => fnv(id) % 2 === 1;
// Every run draws the same people, so the numbers do not move by themselves and
// the gates can sit close to them: a change that costs a few points must be seen.
export const GATES = { minPerfect: 1, minTop5: 0.85, minAuc: 0.985, minTruePositive: 0.7, maxFalsePositive: 0.035, maxSameCategory: 0.12, maxStandingStill: 0.02, maxHiddenLegs: 0, maxOneLimbWrong: { shoulder: 0.12, elbow: 0.42, knee: 0.45, hip: 0.4 }, minOtherBody: 0.55 };
// Error is a standard deviation per joint in degrees; noise is in picture heights.
export const REALISTIC = { noise: 0.012, jointError: 8, yawSpread: 15, pitchSpread: 10, aspect: 9 / 16 };
const LIMBS = CANONICAL_BONES.filter(([a, b]) => !/Eye|Ear/.test(a + b));
const one = { resolved: true, abstain: false, assignment: [{ roleId: 'A', trackId: 1 }] };

export function shippedScorer(library, ids) {
  const scenes = Object.fromEntries(ids.map((i) => [i, buildScene(i, library[i])])), scorer = new PoseScorer();
  return (landmarks, id, aspect = 1) => { scorer.reset(); return scorer.score({ observed: [{ trackId: 1, landmarks, confidence: 0.95 }], scene: scenes[id], assignment: one, profile: PROFILES.RGB_COMPATIBLE, runtime: { modelReady: true }, frameTimestamp: 1, aspect }); };
}

// A detector that reports exactly what is in the picture, in picture pixels,
// through the whole pipeline: adapter, mirroring, tracker, roles, scorer.
export function throughEngine(rig, pose, id, { width, height, mirror, ...how }) {
  let lm = imitation(rig, pose, { yaw: mirror ? -20 : 20, aspect: width / height, ...how });
  if (mirror) lm = Object.fromEntries(Object.entries(lm).map(([n, p]) => [n.replace(/^(left|right)/, (s) => (s === 'left' ? 'right' : 'left')), { ...p, x: 1 - p.x }])); // the raw camera picture is not mirrored
  const engine = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: { ready: true, modelId: 'perfect' } }); engine.mirror = mirror; engine.setScene(buildScene(id, pose));
  const detection = { model: 'movenet-singlepose', keypoints: MOVENET_INDEX.map((n) => [lm[n].x * width, lm[n].y * height, lm[n].visibility]), width, height, normalized: false };
  let r; for (let t = 1; t <= 4; t++) r = engine.processDetection(detection, t * 33);
  return r.alignment;
}

// Largest change in on-screen direction among limbs that are clearly visible.
function visibleTurn(a, b) {
  const dir = (l, [m, n]) => Math.atan2(l[n].y - l[m].y, l[n].x - l[m].x), len = LIMBS.map(([m, n]) => Math.hypot(a[n].x - a[m].x, a[n].y - a[m].y)), clear = 0.5 * mean(len);
  return Math.max(...LIMBS.map((l, i) => { const t = (Math.abs(dir(a, l) - dir(b, l)) * 180) / Math.PI; return len[i] < clear ? 0 : Math.min(t, 360 - t); }));
}

export function run({ queries = 60, seed = 777 } = {}) {
  const { library, rig } = loadRig(); globalThis.PoseSkeleton3D = rig;
  const ids = Object.keys(library).filter((i) => library[i].joints && library[i].category !== 'couple' && inReportedHalf(i));
  const score = shippedScorer(library, ids), rand = mulberry32(seed), pass = (xs) => wilsonCI(xs.map((x) => (x ? 1 : 0)));
  const strip = ({ rows, ...r }) => r, base = { library, rig, ids, queries, seed, };
  const evaluate = (how) => strip(evaluateIdentifiability({ ...base, ...how, scoreFn: (lm, id) => { const r = score(lm, id, how.aspect); return { score: r.overallScore, pass: r.eligible }; } }));

  const perfect = {};
  for (const [width, height] of [[720, 1280], [1280, 720], [640, 480]]) for (const mirror of [true, false]) {
    const s = ids.filter((_, i) => i % 5 === 0).map((id) => throughEngine(rig, library[id], id, { width, height, mirror }));
    perfect[`${width}x${height} ${mirror ? 'front' : 'rear'}`] = { mean: mean(s.map((x) => x.overallScore)), passes: pass(s.map((x) => x.eligible)) };
  }
  const realistic = evaluate(REALISTIC);
  const own = (how) => pass(ids.filter((_, i) => i % 2 === 0).map((id) => score(imitation(rig, library[id], { rand, noise: REALISTIC.noise, aspect: REALISTIC.aspect, yaw: -20 + (rand() * 2 - 1) * 15, pitch: 5 + (rand() * 2 - 1) * 10, ...how }), id, REALISTIC.aspect).eligible));
  // Which kinds of pose are hardest to pass, for people and not for figures.
  const byCategory = {}; for (const id of ids) (byCategory[library[id].category] ||= []).push(score(imitation(rig, library[id], { rand, noise: REALISTIC.noise, aspect: REALISTIC.aspect, jointError: 8, human: true, distance: 2.5 }), id, REALISTIC.aspect).eligible);
  for (const k in byCategory) byCategory[k] = pass(byCategory[k]);
  const byError = Object.fromEntries([4, 8, 12, 16].map((e) => [e, own({ jointError: e })]));
  const otherBody = own({ jointError: 8, human: true, distance: 1.5 });
  const stand = imitation(rig, { joints: {} }, { aspect: REALISTIC.aspect });
  const standingStill = pass(ids.map((id) => score(stand, id, REALISTIC.aspect).eligible));
  // Only errors that can be seen: turning a limb towards the camera changes
  // nothing in a flat picture, and no 2D score can notice it.
  const oneLimbWrong = Object.fromEntries([['shoulder', 'leftShoulder', 50], ['elbow', 'rightElbow', 70], ['knee', 'leftKnee', 60], ['hip', 'rightHip', 45]].map(([name, j, d]) => [name, pass(ids.flatMap((id) => {
    const joints = { ...library[id].joints }; joints[j] = (joints[j] || 0) + ((joints[j] || 0) > 0 ? -d : d);
    return visibleTurn(imitation(rig, library[id]), imitation(rig, { joints })) < 45 ? [] : [score(imitation(rig, { joints }, { aspect: REALISTIC.aspect }), id, REALISTIC.aspect).eligible];
  }))]));
  const without = (...hidden) => pass(ids.map((id) => { const lm = imitation(rig, library[id], { aspect: REALISTIC.aspect }); for (const n of hidden) lm[n] = { ...lm[n], visibility: 0.05, confidence: 0.05 }; return score(lm, id, REALISTIC.aspect).eligible; }));
  const hidden = { feet: without('leftAnkle', 'rightAnkle'), legs: without('leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'), arms: without('leftElbow', 'rightElbow', 'leftWrist', 'rightWrist'), oneLeg: without('leftKnee', 'leftAnkle'), bothKnees: without('leftKnee', 'rightKnee') };
  // Negative control: a scorer that ignores the person must look like chance.
  const control = strip(evaluateIdentifiability({ ...base, ...REALISTIC, queries: 40, scoreFn: (lm, id) => fnv(id + lm.nose.x) % 1000 }));

  const failures = [], fail = (bad, text) => { if (bad) failures.push(text); };
  for (const [k, v] of Object.entries(perfect)) fail(v.passes.est < GATES.minPerfect, `a perfect copy fails on a ${k} picture (${Math.round(v.passes.est * 100)}% pass)`);
  fail(realistic.top5.est < GATES.minTop5, 'the asked pose is too often not among the five best matches');
  fail(realistic.aucOwnVsOther.est < GATES.minAuc, 'right and wrong poses overlap too much');
  fail(realistic.truePositive.est < GATES.minTruePositive, 'too few correct poses reach the threshold');
  fail(realistic.falsePositive.est > GATES.maxFalsePositive, 'too many wrong poses reach the threshold');
  fail(realistic.falsePositiveSameCategory.est > GATES.maxSameCategory, 'too many similar but wrong poses reach the threshold');
  fail(standingStill.est > GATES.maxStandingStill, 'just standing there passes too many poses');
  fail(otherBody.est < GATES.minOtherBody, 'too few people with another build reach the threshold');
  for (const [k, v] of Object.entries(oneLimbWrong)) fail(v.est > GATES.maxOneLimbWrong[k], `a pose with one ${k} clearly wrong passes too often`);
  for (const k of ['feet', 'legs', 'arms']) fail(hidden[k].est > GATES.maxHiddenLegs, `a photo can be taken while the ${k} are out of sight`);
  fail(Math.abs(control.aucOwnVsOther.est - 0.5) > 0.15, 'negative control is not at chance: the evaluation itself is broken');
  return { gates: GATES, perfect, realistic, byError, byCategory, otherBody, standingStill, oneLimbWrong, hidden, control, failures };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) { const r = run(); console.log(JSON.stringify(r, null, 2)); process.exitCode = r.failures.length ? 1 : 0; }
