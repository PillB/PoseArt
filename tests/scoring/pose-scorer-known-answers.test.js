// Known answers for the scorer. Written by a reviewer who had applied 71
// one-line faults to the code and found that 52 of them passed every test.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { library, rig } from '../helpers/load-rig.js';
import { imitation, buildScene } from '../../soak/detector/identifiability.mjs';
import { PoseScorer } from '../../js/solarize/pose-scorer.js';
import { SolarizeEngine } from '../../js/solarize/engine.js';
import { matchPose } from '../../js/solarize/pose-match.js';
import { rigTargetLandmarks } from '../../js/solarize/target-rig.js';
import { mirrorLandmarks, MOVENET_INDEX } from '../../js/solarize/detector-adapters.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';
import { makePoseScene, makeTargetPerson, makePropRecord, makeContactConstraint } from '../../js/solarize/canonical-schema.js';
import { throughEngine } from '../../soak/detector/run-identifiability.mjs';

const ID = 'scurve-stand';
const asg = { resolved: true, abstain: false, assignment: [{ roleId: 'A', trackId: 1 }] };
const call = (s, landmarks, scene, extra) => s.score({ observed: [{ trackId: 1, landmarks, confidence: 0.95 }], scene, assignment: asg, profile: PROFILES.RGB_COMPATIBLE, runtime: { modelReady: true }, frameTimestamp: 0, ...extra });
const front = () => imitation(rig, library[ID]), rear = () => imitation(rig, library[ID], { yaw: 20 });

describe('camera', () => {
  it('exact copy at the drawn angle scores exactly 100, front', () => { expect(call(new PoseScorer(), front(), buildScene(ID, library[ID])).overallScore).toBeCloseTo(100, 6); });
  it('exact copy scores exactly 100, rear, also after the front was used', () => {
    const s = new PoseScorer(), scene = buildScene(ID, library[ID]);
    expect(call(s, front(), scene, { mirror: true }).overallScore).toBeCloseTo(100, 6);
    expect(call(s, rear(), scene, { mirror: false }).overallScore).toBeCloseTo(100, 6);
  });
  it.each([[true, front], [false, rear]])('engine hands the camera to the scorer (mirror=%s)', async (mirror, make) => {
    const engine = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, mirror });
    engine.model = { ready: true }; engine.setScene(buildScene(ID, library[ID]));
    const raw = mirror ? mirrorLandmarks(make()) : make();
    const det = { model: 'movenet-singlepose', keypoints: MOVENET_INDEX.map((n) => [raw[n].x, raw[n].y, 0.95]) };
    let r; for (let i = 1; i <= 3; i++) r = engine.processDetection(det, 33 * i);
    expect(r.alignment.overallScore).toBeCloseTo(100, 4);
  });
  it('overlay angle in camera.js is the scorer angle', () => {
    const src = fs.readFileSync(new URL('../../js/camera.js', import.meta.url), 'utf8');
    const m = src.match(/const yaw = this\.facingMode === 'user' \? (-?\d+) : (-?\d+);[\s\S]{0,400}?pitch: (-?\d+)/);
    const o = new PoseScorer().opts;
    expect(m.slice(1).map(Number)).toEqual([o.overlayYaw.front, o.overlayYaw.rear, o.overlayPitch]);
  });
});
describe('matcher known answers', () => {
  const sq = (d) => { // unit square corners, each pushed d along the tangent: placement stays identity
    const o = {}, r = Math.SQRT1_2; const c = { rightShoulder: [-1, -1], leftShoulder: [1, -1], leftHip: [1, 1], rightHip: [-1, 1] };
    for (const [n, [x, y]] of Object.entries(c)) o[n] = { x: x - y * r * d, y: y + x * r * d, visibility: 1 };
    return o;
  };
  it('position agreement by hand: s^2=0.53*4, k=2*sigma', () => {
    const m = matchPose(sq(0.1), sq(0), { minLandmarks: 4 });
    expect(m.position).toBeCloseTo((Math.exp(-0.01 / (2 * 2.12 * 0.158 ** 2)) + Math.exp(-0.01 / (2 * 2.12 * 0.214 ** 2))) / 2, 6);
  });
  it('a limb pointing the opposite way earns nothing, weighted by its length', () => {
    const t = { leftShoulder: { x: 0, y: 0 }, leftElbow: { x: 0, y: 3 }, leftWrist: { x: 0, y: 4 } };
    const o = { leftShoulder: { x: 0, y: 0 }, leftElbow: { x: 0, y: 3 }, leftWrist: { x: 0, y: 2 } };
    expect(matchPose(o, t, { minLandmarks: 3 }).direction).toBeCloseTo(0.75, 10);
  });
  it('7 visible landmarks are too few, 8 are enough', () => {
    const t = rigTargetLandmarks(library[ID].joints).landmarks; const names = Object.keys(t);
    const see = (k) => Object.fromEntries(names.map((n, i) => [n, { ...t[n], visibility: i < k ? 1 : 0.1 }]));
    expect(matchPose(see(7), t)).toBeNull(); expect(matchPose(see(8), t)).not.toBeNull();
  });
});
describe('scorer', () => {
  it('a hidden wrist with garbage coordinates does not change the score', () => {
    const lm = front(); lm.leftWrist = { x: 0.95, y: 0.05, visibility: 0.1, confidence: 0.1 };
    expect(call(new PoseScorer(), lm, buildScene(ID, library[ID])).overallScore).toBeCloseTo(100, 6);
  });
  it('six visible joints: blocked as low_visibility', () => {
    const lm = front(); for (const n of ['leftWrist', 'rightWrist', 'leftElbow', 'rightElbow', 'leftKnee', 'rightKnee', 'nose']) lm[n].visibility = lm[n].confidence = 0.1;
    expect(call(new PoseScorer(), lm, buildScene(ID, library[ID])).blockingReasons).toContain('low_visibility');
  });
  // Hand-made image landmarks through a fake flat rig, so targets are known
  const base = { neck: 0, head: { x: 0, y: 4, z: 0 }, leftShoulder: { x: -1, y: 3, z: 0 }, rightShoulder: { x: 1, y: 3, z: 0 }, leftHip: { x: -1, y: 0, z: 0 }, rightHip: { x: 1, y: 0, z: 0 }, leftElbow: { x: -2, y: 2, z: 0 }, rightElbow: { x: 2, y: 2, z: 0 }, leftWrist: { x: -3, y: 1, z: 0 }, rightWrist: { x: 3, y: 1, z: 0 }, leftKnee: { x: -1, y: -2, z: 0 }, rightKnee: { x: 1, y: -2, z: 0 }, leftAnkle: { x: -1, y: -4, z: 0 }, rightAnkle: { x: 1, y: -4, z: 0 } };
  const flat = (over) => ({ ...base, ...over });
  const see = (skel) => { const sw = (n) => n.startsWith('left') ? 'right' + n.slice(4) : n.startsWith('right') ? 'left' + n.slice(5) : n; const lm = {}; for (const [n, p] of Object.entries(skel)) if (p) lm[n === 'head' ? 'nose' : sw(n)] = { x: 0.5 + p.x * 0.08, y: 0.5 - p.y * 0.08, visibility: 0.95, confidence: 0.95 }; for (const n of ['leftEye', 'rightEye', 'leftEar', 'rightEar']) lm[n] = { ...lm.nose }; return lm; };
  const hints = (target, person) => call(new PoseScorer({ buildPose: () => target, overlayYaw: { front: 0, rear: 0 }, overlayPitch: 0, viewOffsets: [0], pitchOffsets: [0] }), see(person), buildScene('x', { joints: {} }));
  const bentKnee = flat({ leftAnkle: { x: -3, y: -2, z: 0 } }), bentElbow = flat({ leftWrist: { x: -1, y: 1, z: 0 } }), bentHip = flat({ leftKnee: { x: -3, y: 0, z: 0 }, leftAnkle: { x: -5, y: 0, z: 0 } });
  it.each([
    ['knee', flat(), bentKnee, 'rightKnee', /Straighten your right leg/], ['knee', bentKnee, flat(), 'rightKnee', /Bend your right knee more/],
    ['elbow', flat(), bentElbow, 'rightElbow', /Straighten your right arm/], ['elbow', bentElbow, flat(), 'rightElbow', /Bend your right elbow more/],
    ['hip', flat(), bentHip, 'rightHip', /Open your right hip/], ['hip', bentHip, flat(), 'rightHip', /Bend more at your right hip/],
  ])('%s hint direction', (_n, target, person, joint, text) => { expect(hints(target, person).topCorrections[0]).toMatchObject({ joint, hint: expect.stringMatching(text) }); });
  it('largest correction first, small ones dropped', () => {
    const r = hints(flat(), flat({ leftAnkle: { x: -3, y: -2, z: 0 }, rightWrist: { x: 2.4, y: 1, z: 0 }, rightAnkle: { x: 1.2, y: -4, z: 0 } }));
    expect(r.topCorrections.map((c) => c.joint)).toEqual(['rightKnee', 'leftElbow']);
  });
  it('forearm pointing at the camera: excluded, not corrected (one arm only)', () => {
    const r = hints(flat({ leftWrist: { x: -2.1, y: 2.1, z: 4 } }), flat());
    expect(r.excludedComponents).toContain('A:rightElbow_angle(towards_camera)');
    expect(r.excludedComponents).not.toContain('A:leftElbow_angle(towards_camera)');
    expect(r.topCorrections.some((c) => c.joint === 'rightElbow')).toBe(false);
  });
  it('capture threshold is 82', () => {
    expect(new PoseScorer().opts.scoreThresholdAutoCapture).toBe(0.82);
  });
  it('a couple is 3 parts pose, 1 part relation', () => {
    const scene = makePoseScene({ sceneId: 'c', targetPeople: ['A', 'B'].map((r, i) => makeTargetPerson({ roleId: r, canonicalSkeleton: library[ID].joints, rootPosition: { x: 0.35 + 0.3 * i, y: 0.5 } })) });
    const observed = [1, 2].map((t) => ({ trackId: t, landmarks: imitation(rig, library[ID], { cx: 0.1 + 0.27 * t, height: 0.6 }), confidence: 0.95, root: { x: 0.9 - 0.27 * t, y: 0.5 } }));
    const r = new PoseScorer().score({ observed, scene, assignment: { resolved: true, abstain: false, assignment: [{ roleId: 'A', trackId: 1 }, { roleId: 'B', trackId: 2 }] }, profile: PROFILES.RGB_COMPATIBLE, runtime: { modelReady: true }, frameTimestamp: 0 });
    const rel = r.relationalScore / 100; expect(rel).toBeLessThan(0.7);
    expect(r.overallScore).toBeCloseTo(100 * (0.6 + 0.2 * rel) / 0.8, 4);
  });
});
it.each([-40, 0])('an exact copy turned 20 degrees (yaw %s) scores 100 with no corrections', (yaw) => {
  const r = call(new PoseScorer(), imitation(rig, library[ID], { yaw }), buildScene(ID, library[ID]));
  expect(r.overallScore).toBeCloseTo(100, 6); expect(r.topCorrections).toEqual([]);
});
describe('props', () => {
  it('an unmet prop contact lowers the score by its 1/7 share', () => {
    const scene = makePoseScene({ ...buildScene(ID, library[ID]), props: [makePropRecord({ propId: 'chair1', type: 'chair', requiredOrOptional: 'required' })], contacts: [makeContactConstraint({ id: 'seat', participantA: 'A', anchorA: 'leftHip', participantB: 'prop:chair1', anchorB: 'seat', targetDistance: 0, tolerance: 0.05 })] });
    const r = call(new PoseScorer(), front(), scene);
    expect(r.overallScore).toBeCloseTo(100 * (0.6 + 0.1 * r.propScore / 100) / 0.7, 4); expect(r.propScore).toBeLessThan(50);
  });
});

describe('pictures as phones send them', () => {
  it.each([[720, 1280], [1280, 720], [640, 480]])('an exact copy scores 100 on a %i x %i picture, front and rear', (width, height) => {
    for (const mirror of [true, false]) {
      const r = throughEngine(rig, library[ID], ID, { width, height, mirror });
      expect(r.overallScore).toBeCloseTo(100, 4); expect(r.topCorrections).toEqual([]); expect(r.eligible).toBe(true);
    }
  });
  it('someone standing with their legs out of the picture cannot pass a kneeling pose', () => {
    const lm = imitation(rig, library.contrapposto); for (const n of ['leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle']) lm[n].visibility = lm[n].confidence = 0.05;
    for (const id of [ID, 'prayer-kneeling', 'p11-armchair-s4-one-leg-kicked-up-armrest']) {
      const r = call(new PoseScorer(), lm, buildScene(id, library[id]));
      expect(r.eligible).toBe(false); expect(r.blockingReasons).toContain('body_unclear');
    }
  });
  it('says straighten only when the arm of the figure is straight', () => {
    const say = (wanted, shown) => { const pose = (leftElbow) => ({ joints: { leftShoulder: 80, leftElbow } }); return call(new PoseScorer(), imitation(rig, pose(shown)), buildScene('arm', pose(wanted))).topCorrections.map((c) => c.hint).join(); };
    expect(say(40, 130)).toMatch(/Straighten your right arm/);
    expect(say(70, 130)).toMatch(/Bend your right elbow less/);
    expect(say(130, 70)).toMatch(/Bend your right elbow more/);
  });
  it('a nose in front of the head, where real noses are, does not count as a wrong limb', () => {
    const lying = library['supine-one-knee-up'] ? 'supine-one-knee-up' : 'sphinx-pose';
    expect(call(new PoseScorer(), imitation(rig, library[lying], { human: true, distance: 2.5 }), buildScene(lying, library[lying])).eligible).toBe(true);
  });
  it('one arm pointing clearly the wrong way stops the photo', () => {
    const joints = { ...library['tpose-stand']?.joints, leftShoulder: 60, rightShoulder: 60 };
    const wrong = imitation(rig, { joints: { ...joints, leftShoulder: -40 } });
    expect(call(new PoseScorer(), wrong, buildScene('arms', { joints })).eligible).toBe(false);
  });
  it('a camera held 15 degrees higher or lower than the overlay assumes still works', () => {
    for (const pitch of [-10, 20]) expect(call(new PoseScorer(), imitation(rig, library[ID], { pitch }), buildScene(ID, library[ID])).overallScore).toBeCloseTo(100, 6);
  });
});
