// What a person meets during a session, through the whole pipeline.
import { describe, it, expect } from 'vitest';
import { library, rig } from '../helpers/load-rig.js';
import { imitation, buildScene } from '../../soak/detector/identifiability.mjs';
import { SolarizeEngine } from '../../js/solarize/engine.js';
import { ModelActivationManager } from '../../js/solarize/model-activation.js';
import { MoveNetRuntime } from '../../js/solarize/pose-model-runtime.js';
import { AutoCaptureGate } from '../../js/solarize/auto-capture.js';
import { MOVENET_INDEX } from '../../js/solarize/detector-adapters.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';

const ID = 'scurve-stand', scene = buildScene(ID, library[ID]);
const payload = (lm) => ({ model: 'movenet-singlepose', keypoints: MOVENET_INDEX.map((n) => [lm[n].x, lm[n].y, 0.95]) });
const rearEngine = () => { const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, mirror: false, model: { ready: true } }); e.setScene(scene); return e; };
const copy = (pose = library[ID]) => payload(imitation(rig, pose, { yaw: 20 }));
const hold = (engine, detection, ms, from = 0) => { let photos = 0; for (let t = from + 33; t <= from + ms; t += 33) if (engine.processDetection(detection, t).capture.capture) photos++; return photos; };

describe('holding a pose', () => {
  const nobody = { model: 'movenet-singlepose', keypoints: [] };
  it('takes one photo however long the pose is held, and another after leaving it', () => {
    const e = rearEngine();
    expect(hold(e, copy(), 1000)).toBe(0);
    expect(hold(e, copy(), 9000, 1000)).toBe(1);
    expect(hold(e, copy(library['prayer-kneeling']), 1500, 10000)).toBe(0);
    expect(hold(e, copy(), 3000, 11500)).toBe(1);
  });
  it('another photo is possible after leaving the picture, or after someone walked through', () => {
    const e = rearEngine(); hold(e, copy(), 3000);
    expect(hold(e, nobody, 2000, 3000)).toBe(0);
    expect(hold(e, copy(), 5000, 5000)).toBe(1);
  });
  it('one bad frame now and then is not leaving the pose', () => {
    const e = rearEngine(), swapped = copy(); const k = [...swapped.keypoints]; MOVENET_INDEX.forEach((n, i) => { if (/^left/.test(n)) { [swapped.keypoints[i], swapped.keypoints[i + 1]] = [k[i + 1], k[i]]; } });
    let photos = 0; for (let i = 1; i <= 600; i++) if (e.processDetection(i % 90 ? copy() : swapped, i * 33).capture.capture) photos++;
    expect(photos).toBe(1);
  });
  it('retake allows the next photo straight away', () => {
    const e = rearEngine(); hold(e, copy(), 3000); e.captureGate.rearm();
    expect(hold(e, copy(), 1500, 3000)).toBe(1);
  });
  it('a hold does not survive a long break', () => {
    const e = rearEngine(); hold(e, copy(), 1155); // one frame short of a photo
    expect(e.processDetection(copy(), 60000).capture.capture).toBe(false);
  });
  it('leaving is judged against the score of the photo', () => {
    const gate = new AutoCaptureGate(), at = (score, n) => { let photos = 0; for (let i = 0; i < n; i++) if (gate.evaluate({ alignment: { overallScore: score, confidence: 0.9, blockingReasons: [], inferredFromRealModel: true }, profile: PROFILES.RGB_COMPATIBLE, frameTs: 1e6, dtMs: 100 }).capture) photos++; return photos; };
    expect(at(99, 20)).toBe(1); at(80, 11); expect(at(99, 20)).toBe(1); // 80 is clearly less than 99
    gate.reset(); expect(at(83, 20)).toBe(1); at(80, 11); expect(at(83, 20)).toBe(0); // but not than 83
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
});

describe('what stops the photo is said', () => {
  const say = (e, d) => { let r; for (let i = 1; i <= 8; i++) r = e.processDetection(d, i * 33); return r.hints.map((h) => h.hint).join(); };
  const shifted = (dy) => { const d = copy(); d.keypoints = d.keypoints.map(([x, y, v]) => [x, y + dy, v]); return d; };
  const people = (...ds) => ({ model: 'movenet-multipose', persons: ds, normalized: true });
  it('feet at the edge, feet out of the picture, nobody, someone else', () => {
    const low = Math.max(...copy().keypoints.map((k) => k[1]));
    expect(say(rearEngine(), shifted(0.995 - low))).toMatch(/edge of the picture/);
    const noFeet = copy(); noFeet.keypoints[15][2] = noFeet.keypoints[16][2] = 0.05; expect(say(rearEngine(), noFeet)).toMatch(/cannot see your arms or legs clearly/); // dark trousers: stepping back does not help
    noFeet.keypoints[15][1] = noFeet.keypoints[16][1] = 0.99; expect(say(rearEngine(), noFeet)).toMatch(/Step back until your whole body/);
    expect(say(rearEngine(), { model: 'movenet-singlepose', keypoints: [] })).toMatch(/Step into/);
    const other = copy(); other.keypoints = other.keypoints.map(([x, y, v]) => [x + 0.3, y, v]); expect(say(rearEngine(), people(copy(), other))).toMatch(/Someone else/);
  });
  it('somebody who has not started posing is told so, and gets no photo', () => {
    const e = rearEngine(), stand = copy({ joints: {} }); // resembles this figure by more than the pass mark
    let photos = 0, r; for (let i = 1; i <= 90; i++) { r = e.processDetection(stand, i * 33); if (r.capture.capture) photos++; }
    expect(r.alignment.overallScore).toBeGreaterThan(82); expect(photos).toBe(0); expect(r.hints[0].hint).toMatch(/still standing/);
    e.setScene(buildScene('plain', { joints: {} })); expect(hold(e, stand, 3000, 3000)).toBe(1); // unless standing is the pose
  });
  it('after the photo it says so, and does not nag about joints', () => { const e = rearEngine(); hold(e, copy(), 3000); expect(e.processDetection(copy(), 3033).hints.map((h) => h.kind)).toEqual(['done']); });
  it('one leg hidden behind the other does not stop the photo', () => { const d = copy(); d.keypoints[13][2] = d.keypoints[15][2] = 0.05; expect(hold(rearEngine(), d, 3000)).toBe(1); });
  it('a joint that is not a number costs that joint, not the session', () => {
    const e = rearEngine(), broken = copy(); broken.keypoints[11] = [NaN, NaN, 0]; e.processDetection(broken, 33);
    expect(hold(e, copy(), 3000, 33)).toBe(1);
  });
});

describe('real model runtimes', () => {
  const detector = (seen) => ({ dispose() {}, async estimatePoses(image) { seen.push(image); return [{ keypoints: copy().keypoints.map(([x, y, score]) => ({ x: x * 640, y: y * 640, score })) }]; } });
  const init = async (multiPose, seen = []) => new MoveNetRuntime({ multiPose }).init({ tf: { async ready() {}, getBackend: () => 'cpu' }, posedetection: { SupportedModels: { MoveNet: 'm' }, createDetector: async () => detector(seen) } });
  it.each([false, true])('a copy of the pose scores 100 through the runtime (several people: %s)', async (multiPose) => {
    const seen = [], bitmap = { picture: true }, e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, mirror: false, model: await init(multiPose, seen) }); e.setScene(scene);
    let r; for (let i = 1; i <= 4; i++) r = await e.processFrame({ bitmap, width: 640, height: 640, timestamp: i * 33 });
    expect(r.alignment.overallScore).toBeCloseTo(100, 4); expect(seen[0]).toBe(bitmap);
  });
  it('a worker that failed to load is not asked for people', async () => {
    const m = new ModelActivationManager({ useWorker: false }); m._worker = { ready: false, dispose() { this.gone = true; }, async detect() { return { persons: [], dropped: true }; } }; const dead = m._worker;
    m._dropWorker(); expect(dead.gone).toBe(true); expect(m.status().usingWorker).toBe(false);
  });
  it('retry asks for the model that was wanted, not for the stand-in', async () => {
    const m = new ModelActivationManager({ useWorker: false }), asked = []; await m.activate({ modelId: 'movenet-singlepose-lightning' }); expect(m.isStandIn).toBe(true);
    const activate = m.activate.bind(m); m.activate = (c) => { asked.push(c.modelId); return activate(c); }; await m.retry(); expect(asked).toEqual(['movenet-singlepose-lightning']);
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
  it('says simulation, and does not throw, while a retry is running', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'deterministic-test' });
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: m, mirror: false }); e.setScene(scene); m.dispose();
    expect((await e.processFrame(frame(33))).alignment.blockingReasons).toEqual(['simulation_mode']);
  });
  it('reports pictures per second, not how fast doing nothing is', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'deterministic-test' });
    for (let i = 0; i < 6; i++) { await m.detect(frame(i)); await new Promise((r) => setTimeout(r, 20)); }
    expect(m.status().fps).toBeGreaterThan(5); expect(m.status().fps).toBeLessThan(60);
  });
});
