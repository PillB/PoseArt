// What a person meets during a session, through the whole pipeline.
import { describe, it, expect } from 'vitest';
import { library, rig } from '../helpers/load-rig.js';
import { imitation, buildScene } from '../../soak/detector/identifiability.mjs';
import { SolarizeEngine } from '../../js/solarize/engine.js';
import { ModelActivationManager } from '../../js/solarize/model-activation.js';
import { MOVENET_INDEX } from '../../js/solarize/detector-adapters.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';

const ID = 'scurve-stand', scene = buildScene(ID, library[ID]);
const payload = (lm) => ({ model: 'movenet-singlepose', keypoints: MOVENET_INDEX.map((n) => [lm[n].x, lm[n].y, 0.95]) });
const rearEngine = () => { const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, mirror: false, model: { ready: true } }); e.setScene(scene); return e; };
const copy = (pose = library[ID]) => payload(imitation(rig, pose, { yaw: 20 }));
const hold = (engine, detection, ms, from = 0) => { let photos = 0; for (let t = from + 33; t <= from + ms; t += 33) if (engine.processDetection(detection, t).capture.capture) photos++; return photos; };

describe('holding a pose', () => {
  it('takes one photo however long the pose is held, and another after leaving it', () => {
    const e = rearEngine();
    expect(hold(e, copy(), 1000)).toBe(0);
    expect(hold(e, copy(), 9000, 1000)).toBe(1);
    expect(hold(e, copy(library['prayer-kneeling']), 1000, 10000)).toBe(0);
    expect(hold(e, copy(), 3000, 11000)).toBe(1);
  });
  it('a new pose can be photographed straight away', () => {
    const e = rearEngine(); hold(e, copy(), 3000); e.setScene(buildScene(ID, library[ID]));
    expect(hold(e, copy(), 3000, 3000)).toBe(1);
  });
});

describe('hints reach the person', () => {
  it('names the arm that is wrong', () => {
    const e = rearEngine(), target = { leftShoulder: -40, rightShoulder: 60 }; e.setScene(buildScene('raise', { joints: target }));
    const d = copy({ joints: { leftShoulder: 60, rightShoulder: 60 } }); let r; for (let i = 1; i <= 8; i++) r = e.processDetection(d, i * 33);
    expect(r.hints.map((h) => h.hint).join()).toMatch(/right arm/);
  });
  it('asks to step back when the legs are out of the picture', () => {
    const e = rearEngine(), d = copy(); for (const i of [13, 14, 15, 16]) d.keypoints[i][2] = 0.05;
    let r; for (let i = 1; i <= 5; i++) r = e.processDetection(d, i * 33);
    expect(r.hints.map((h) => h.hint).join()).toMatch(/whole body/);
  });
});

describe('without a real pose model', () => {
  const frame = (t) => ({ width: 640, height: 480, timestamp: t, descriptor: { persons: [{ keypoints: copy().keypoints }] } });
  it('draws the stand-in figure but never scores it, captures it or calls it real', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'deterministic-test' });
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: m, mirror: false }); e.setScene(scene);
    let r; for (let i = 1; i <= 60; i++) r = await e.processFrame(frame(i * 33));
    expect(r.detectedPersons).toHaveLength(1);
    expect(r.alignment).toMatchObject({ overallScore: 0, eligible: false, inferredFromRealModel: false, blockingReasons: ['simulation_mode'] });
    expect(r.capture.capture).toBe(false);
    expect(e.profile.realModel).toBe(false); // what the gallery label is based on
  });
  it('starts scoring once a retry has loaded the real model', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'deterministic-test' });
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: m, mirror: false }); e.setScene(scene); await e.processFrame(frame(33));
    e.model = { ready: true, async detect() { return copy(); } };
    let r; for (let i = 2; i <= 5; i++) r = await e.processFrame({ width: 100, height: 100, timestamp: i * 33 });
    expect(r.alignment.inferredFromRealModel).toBe(true); expect(r.alignment.overallScore).toBeCloseTo(100, 4);
  });
  it('reports pictures per second, not how fast doing nothing is', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'deterministic-test' });
    for (let i = 0; i < 6; i++) { await m.detect(frame(i)); await new Promise((r) => setTimeout(r, 20)); }
    expect(m.status().fps).toBeGreaterThan(5); expect(m.status().fps).toBeLessThan(60);
  });
});
