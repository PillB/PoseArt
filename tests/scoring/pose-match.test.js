import { describe, it, expect } from 'vitest';
import { library, rig } from '../helpers/load-rig.js';
import { rigTargetLandmarks } from '../../js/solarize/target-rig.js';
import { matchPose, bestMatch } from '../../js/solarize/pose-match.js';

const view = (joints, yaw = 0) => rigTargetLandmarks(joints, { yaw, buildPose: rig._internals.buildPose });
const JOINTS = library['scurve-stand'].joints;

describe('target figure', () => {
  it('names sides the way a detector does: a person facing the camera has their left shoulder on the image right', () => {
    const { landmarks } = view({});
    expect(landmarks.leftShoulder.x).toBeGreaterThan(landmarks.rightShoulder.x);
  });
  it('uses image coordinates: head above hips above ankles means smaller y', () => {
    const { landmarks: l } = view({});
    expect(l.nose.y).toBeLessThan(l.leftHip.y);
    expect(l.leftHip.y).toBeLessThan(l.leftAnkle.y);
  });
  it('projects exactly like the renderer that draws the overlay', () => {
    const skel = rig._internals.buildPose(JOINTS);
    const { landmarks } = view(JOINTS, -20);
    const c = Math.cos(-20 * Math.PI / 180), s = Math.sin(-20 * Math.PI / 180);
    expect(landmarks.rightWrist.x).toBeCloseTo(skel.leftWrist.x * c + skel.leftWrist.z * s, 10);
  });
});

describe('matcher', () => {
  const target = view(JOINTS).landmarks;
  const move = (lm, f) => Object.fromEntries(Object.entries(lm).map(([n, p]) => [n, { visibility: 1, ...f(p) }]));
  it('ignores position and size but not rotation', () => {
    expect(matchPose(move(target, (p) => ({ x: 0.2 + p.x * 0.3, y: 0.7 + p.y * 0.3 })), target).similarity).toBeCloseTo(1, 6);
    expect(matchPose(move(target, (p) => ({ x: -p.y, y: p.x })), target).similarity).toBeLessThan(0.6);
  });
  it('an upside-down person does not match', () => {
    expect(matchPose(move(target, (p) => ({ x: p.x, y: -p.y })), target).similarity).toBeLessThan(0.5);
  });
  it('returns null, not a guess, when most of the body is hidden', () => {
    const lm = move(target, (p) => p);
    for (const n of Object.keys(lm).slice(0, 7)) lm[n].visibility = 0.1;
    expect(matchPose(lm, target)).toBeNull();
    expect(bestMatch(lm, [{ landmarks: target, view: {} }])).toBeNull();
  });
  it('a collapsed detection (all points equal) scores zero', () => {
    expect(matchPose(move(target, () => ({ x: 0.5, y: 0.5 })), target).similarity).toBe(0);
  });
});
