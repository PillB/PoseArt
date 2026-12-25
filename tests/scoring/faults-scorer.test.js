// Each test here fails for a fault that the earlier tests let through. The faults
// were planted one at a time by a separate reviewer.
import { describe, it, expect } from 'vitest';
import { library, rig } from '../helpers/load-rig.js';
import { imitation, buildScene } from '../../soak/detector/identifiability.mjs';
import { PoseScorer } from '../../js/solarize/pose-scorer.js';
import { matchPose } from '../../js/solarize/pose-match.js';
import { rigTargetLandmarks } from '../../js/solarize/target-rig.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';
const ID = 'scurve-stand', asg = { resolved: true, abstain: false, assignment: [{ roleId: 'A', trackId: 1 }] };
const call = (landmarks, scene, s = new PoseScorer()) => s.score({ observed: [{ trackId: 1, landmarks, confidence: 0.95 }], scene, assignment: asg, profile: PROFILES.RGB_COMPATIBLE, runtime: { modelReady: true }, frameTimestamp: 0 });
const hidden = (id, ...ns) => { const lm = imitation(rig, library[id]); for (const n of ns) lm[n].visibility = lm[n].confidence = 0.05; return call(lm, buildScene(id, library[id])); };
describe('what must be visible for a photo', () => {
  it.each([
    [ID, ['leftKnee', 'leftAnkle', 'leftElbow', 'leftWrist'], false], // one whole side
    ['window-seat', ['leftKnee', 'leftAnkle', 'rightKnee', 'rightAnkle'], false], // legs towards the camera: coverage alone says 80%
    ['elbow-ledge', ['leftElbow', 'leftWrist', 'rightElbow', 'rightWrist'], false],
    [ID, ['leftWrist', 'rightWrist'], true], [ID, ['leftKnee', 'leftAnkle'], true],
  ])('%s without %j: photo %s', (id, ns, ok) => { const r = hidden(id, ...ns); expect(r.eligible).toBe(ok); expect(r.blockingReasons).toEqual(ok ? [] : ['body_unclear']); });
  it('reports the parts of the score', () => { expect(hidden(ID).perPersonScores[0].components).toMatchObject({ position: expect.closeTo(1, 6), direction: expect.closeTo(1, 6), worst: expect.closeTo(1, 6), coverage: expect.closeTo(1, 6), compared: 13 }); });
  it('a camera 45 degrees off is not the same pose', () => { expect(call(imitation(rig, library[ID], { pitch: 50 }), buildScene(ID, library[ID])).overallScore).toBeLessThan(97); });
});
it('similarity is 0.3 position + 0.3 direction + 0.4 worst limb', () => {
  const t = rigTargetLandmarks(library[ID].joints).landmarks, o = Object.fromEntries(Object.entries(t).map(([n, p]) => [n, { ...p, visibility: 1 }])); o.leftWrist.x += 0.3;
  const m = matchPose(o, t); expect(m.worst).toBeLessThan(0.95); expect(m.similarity).toBeCloseTo(0.3 * m.position + 0.3 * m.direction + 0.4 * m.worst, 10);
});
describe('corrections', () => {
  const base = { neck: 0, head: { x: 0, y: 4, z: 0 }, leftShoulder: { x: -1, y: 3, z: 0 }, rightShoulder: { x: 1, y: 3, z: 0 }, leftHip: { x: -1, y: 0, z: 0 }, rightHip: { x: 1, y: 0, z: 0 }, leftElbow: { x: -2, y: 2, z: 0 }, rightElbow: { x: 2, y: 2, z: 0 }, leftWrist: { x: -3, y: 1, z: 0 }, rightWrist: { x: 3, y: 1, z: 0 }, leftKnee: { x: -1, y: -2, z: 0 }, rightKnee: { x: 1, y: -2, z: 0 }, leftAnkle: { x: -1, y: -4, z: 0 }, rightAnkle: { x: 1, y: -4, z: 0 } };
  const sw = (n) => (n === 'head' ? 'nose' : n.startsWith('left') ? 'right' + n.slice(4) : n.startsWith('right') ? 'left' + n.slice(5) : n);
  const see = (s) => { const lm = {}; for (const [n, p] of Object.entries(s)) if (p) lm[sw(n)] = { x: 0.5 + p.x * 0.08, y: 0.5 - p.y * 0.08, visibility: 0.95, confidence: 0.95 }; for (const n of ['leftEye', 'rightEye', 'leftEar', 'rightEar']) lm[n] = { ...lm.nose }; return lm; };
  const go = (t, p) => call(see({ ...base, ...p }), buildScene('x', { joints: {} }), new PoseScorer({ buildPose: () => ({ ...base, ...t }), overlayYaw: { front: 0, rear: 0 }, overlayPitch: 0, viewOffsets: [0], pitchOffsets: [0] }));
  it('says what was measured and what was wanted', () => { expect(go({}, { leftAnkle: { x: -3, y: -2, z: 0 } }).topCorrections[0]).toMatchObject({ joint: 'rightKnee', measured: 90, target: 180, delta: 90 }); });
  it('15 degrees is not worth a hint, 20 is', () => { const at = (d) => ({ leftAnkle: { x: -1 - 2 * Math.sin(d * Math.PI / 180), y: -2 - 2 * Math.cos(d * Math.PI / 180), z: 0 } }); expect(go({}, at(15)).topCorrections).toEqual([]); expect(go({}, at(20)).topCorrections.map((c) => c.joint)).toEqual(['rightKnee']); });
  it('either bone of a joint pointing at the camera excludes it; half its length is the limit', () => {
    const arm = (z) => ({ leftElbow: { x: -2, y: 2, z }, leftWrist: { x: -3, y: 1, z } }); // upper arm: seen 1.41 of hypot(1.41, z)
    expect(go(arm(4), {}).excludedComponents).toContain('A:rightElbow_angle(towards_camera)');  // 0.33
    expect(go(arm(1.41), {}).excludedComponents).toEqual([]);                                   // 0.71
  });
});
