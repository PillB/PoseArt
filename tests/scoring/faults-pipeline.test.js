// Each test here fails for a fault that the earlier tests let through. The faults
// were planted one at a time by a separate reviewer.
import { describe, it, expect, vi } from 'vitest';
import { library, rig } from '../helpers/load-rig.js';
import { imitation, buildScene } from '../../soak/detector/identifiability.mjs';
import { PoseScorer } from '../../js/solarize/pose-scorer.js';
import { matchPose } from '../../js/solarize/pose-match.js';
import { rigTargetLandmarks } from '../../js/solarize/target-rig.js';
import { SolarizeEngine } from '../../js/solarize/engine.js';
import { ModelActivationManager, ACTIVATION_STATE } from '../../js/solarize/model-activation.js';
import { AutoCaptureGate } from '../../js/solarize/auto-capture.js';
import { Coach } from '../../js/solarize/coaching.js';
import { MOVENET_INDEX } from '../../js/solarize/detector-adapters.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';
import { perClusterCI, clusterBootstrapCI, applyIsotonic, fitIsotonic, ece, reliability, bootstrapCI, mulberry32 } from '../../soak/lib/stats.mjs';

const ID = 'scurve-stand', scene = () => buildScene(ID, library[ID]);
const asg = { resolved: true, abstain: false, assignment: [{ roleId: 'A', trackId: 1 }] };
const call = (landmarks, sc = scene(), s = new PoseScorer()) => s.score({ observed: [{ trackId: 1, landmarks, confidence: 0.95 }], scene: sc, assignment: asg, profile: PROFILES.RGB_COMPATIBLE, runtime: { modelReady: true }, frameTimestamp: 0 });
const kps = (lm) => MOVENET_INDEX.map((n) => [lm[n].x, lm[n].y, 0.95]);

describe('engine', () => {
  it('processFrame uses the frame size when the runtime reports none or 1x1', async () => {
    for (const size of [{}, { width: 1, height: 1 }]) {
      const lm = imitation(rig, library[ID], { yaw: 20, aspect: 9 / 16 });
      const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, mirror: false, model: { ready: true, detect: async () => ({ model: 'movenet-singlepose', keypoints: kps(lm), ...size }) } }); e.setScene(scene());
      let r; for (let i = 1; i <= 3; i++) r = await e.processFrame({ width: 720, height: 1280, timestamp: i * 33 });
      expect(r.alignment.overallScore).toBeCloseTo(100, 4);
    }
  });
  it.each([90, -90])('a picture rotated by %i degrees uses the upright shape', (rotation) => {
    const up = imitation(rig, library[ID], { yaw: 20, aspect: 9 / 16 }), back = -rotation * Math.PI / 180;
    const raw = Object.fromEntries(Object.entries(up).map(([n, p]) => { const dx = p.x - 0.5, dy = p.y - 0.5; return [n, { ...p, x: 0.5 + dx * Math.cos(back) - dy * Math.sin(back), y: 0.5 + dx * Math.sin(back) + dy * Math.cos(back) }]; }));
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, mirror: false, rotation, model: { ready: true } }); e.setScene(scene());
    let r; for (let i = 1; i <= 3; i++) r = e.processDetection({ model: 'movenet-singlepose', keypoints: kps(raw), frameWidth: 1280, frameHeight: 720 }, i * 33);
    expect(r.alignment.overallScore).toBeCloseTo(100, 4);
  });
  it('a real model that is not ready is not asked for a result', async () => {
    const detect = vi.fn(async () => ({ model: 'movenet-singlepose', keypoints: [] }));
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: { ready: false, detect } }); e.setScene(scene());
    const r = await e.processFrame({ width: 10, height: 10, timestamp: 1 });
    expect(detect).not.toHaveBeenCalled(); expect(r.alignment.blockingReasons).toEqual(['simulation_mode']);
  });
  it('the stand-in used because the real model failed to load is never scored', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'movenet-singlepose-lightning' });
    expect(m.state).toBe(ACTIVATION_STATE.FALLBACK);
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: m, mirror: false }); e.setScene(scene());
    const lm = imitation(rig, library[ID], { yaw: 20 }); let r;
    for (let i = 1; i <= 60; i++) r = await e.processFrame({ width: 640, height: 640, timestamp: i * 33, descriptor: { persons: [{ keypoints: kps(lm) }] } });
    expect(r.alignment).toMatchObject({ overallScore: 0, inferredFromRealModel: false }); expect(r.capture.capture).toBe(false);
  });
  it('front-camera stand-in people are drawn mirrored', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'deterministic-test' });
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: m, mirror: true }); e.setScene(scene());
    const r = await e.processFrame({ width: 10, height: 10, timestamp: 1, descriptor: { persons: [{ keypoints: MOVENET_INDEX.map(() => [0.2, 0.5, 0.9]) }] } });
    expect(r.detectedPersons[0].imageLandmarks.nose.x).toBeCloseTo(0.8, 10);
  });
  it('a profile set after recovery is kept', async () => {
    const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: { isStandIn: true, ready: true, detect: async () => ({ persons: [] }) } }); e.setScene(scene());
    await e.processFrame({ timestamp: 1 }); e.model = { ready: true, detect: async () => ({ persons: [] }) }; await e.processFrame({ timestamp: 2 });
    e.setProfile(PROFILES.RGB_HIGH_PERFORMANCE); await e.processFrame({ timestamp: 3 });
    expect(e.profile.id).toBe('RGB_HIGH_PERFORMANCE');
  });
});
describe('frame rate', () => {
  it('10 pictures a second is reported as 10, recent pictures count', async () => {
    const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'deterministic-test' });
    let now = 0; const spy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      await m.detect({}); expect(m.fps).toBe(0);
      for (let i = 0; i < 40; i++) { now += 100; await m.detect({}); } expect(m.fps).toBeCloseTo(10, 6);
      for (let i = 0; i < 40; i++) { now += 50; await m.detect({}); } expect(m.fps).toBeCloseTo(20, 6);
    } finally { spy.mockRestore(); }
  });
});
describe('photo gate', () => {
  const run = (g, score, ms, extra = {}) => { let n = 0; for (let t = 0; t < ms; t += 33) if (g.evaluate({ alignment: { inferredFromRealModel: true, overallScore: score, confidence: 0.9, blockingReasons: [] }, profile: PROFILES.RGB_COMPATIBLE, frameTs: 1e6 + t, dtMs: 33, personCount: 1, requiredCount: 1, contactsSatisfied: true, ...extra }).capture) n++; return n; };
  it('a match of 85 held for 10 s gives one photo', () => { expect(run(new AutoCaptureGate(), 85, 10000)).toBe(1); });
  it('wobbling just under the pass mark does not re-arm, leaving the pose does', () => {
    const g = new AutoCaptureGate(); expect(run(g, 85, 3000)).toBe(1);
    run(g, 78, 500); expect(run(g, 85, 3000)).toBe(0);
    run(g, 70, 500); expect(run(g, 85, 3000)).toBe(0); // too short to have left
    run(g, 70, 1200); expect(run(g, 85, 3000)).toBe(1);
  });
  it('says why no second photo is taken', () => { const g = new AutoCaptureGate(); run(g, 85, 3000); expect(g.lastBlockReason).toBe('already_captured'); });
  it('a stale frame restarts the hold', () => { const g = new AutoCaptureGate(); run(g, 85, 1000); expect(run(g, 85, 10, { dtMs: 501 })).toBe(0); expect(g.lastBlockReason).toBe('stale_inference'); });
});
describe('hints for a blocked photo', () => {
  const say = (blockingReasons) => new Coach().decide({ alignment: { inferredFromRealModel: true, confidence: 0.9, blockingReasons, topCorrections: [] }, mirror: false });
  it.each([['contact_unsatisfied:hh', 'relational', /closer/], ['too_many_people', 'relational', /extra person/], ['missing_partner', 'relational', /partner/], ['body_not_fully_visible', 'framing', /whole body/]])('%s', (r, kind, text) => { expect(say([r])).toEqual([{ kind, hint: expect.stringMatching(text) }]); });
});
describe('matcher', () => {
  const t = rigTargetLandmarks(library[ID].joints).landmarks;
  const map = (l, f) => Object.fromEntries(Object.entries(l).map(([n, p]) => [n, { visibility: 1, ...f(p, n) }]));
  const off = map(t, (p, n) => (n === 'leftWrist' ? { x: p.x + 0.3, y: p.y - 0.2 } : p));
  it('an imperfect copy scores the same at any size', () => { const a = matchPose(off, t).similarity; for (const k of [0.1, 3]) expect(matchPose(map(off, (p) => ({ x: p.x * k, y: p.y * k })), t).similarity).toBeCloseTo(a, 10); });
  it('an imperfect copy scores the same lying down', () => { const r = (p) => ({ x: -p.y, y: p.x }); expect(matchPose(map(off, r), map(t, r)).similarity).toBeCloseTo(matchPose(off, t).similarity, 10); });
  it('upside down is worth nothing', () => { expect(matchPose(map(t, (p) => ({ x: p.x, y: -p.y })), t).similarity).toBe(0); });
  it('no hidden landmark changes the score', () => { for (const n of Object.keys(t)) { const l = map(t, (p) => p); l[n] = { x: 9, y: -9, visibility: 0.1 }; expect(matchPose(l, t).similarity).toBeCloseTo(1, 10); } });
  it('a wrist reported on top of the elbow gives a number', () => { const l = map(t, (p) => p); l.leftWrist = { ...l.leftElbow }; expect(Number.isFinite(matchPose(l, t).similarity)).toBe(true); });
  it('coverage is the visible share of limb length', () => {
    const s = { leftShoulder: { x: 0, y: 0 }, leftElbow: { x: 0, y: 3 }, leftWrist: { x: 0, y: 4 } };
    expect(matchPose({ ...s, leftWrist: { x: 0, y: 4, visibility: 0 } }, s, { minLandmarks: 2 }).coverage).toBeCloseTo(0.75, 10);
  });
  it('thin figure: the short side counts as at least 0.35 of the long one', () => {
    const s = { leftShoulder: { x: 0, y: 0 }, leftHip: { x: 0, y: 2 }, leftKnee: { x: 0, y: 1 } }, o = { ...s, leftKnee: { x: 0.1, y: 1 } };
    const s2 = 0.53 * 2 * 0.7, e = (d, k) => Math.exp(-(d * d) / (2 * s2 * (2 * k) ** 2));
    expect(matchPose(o, s, { minLandmarks: 3 }).position).toBeCloseTo((e(0.1 / 3, 0.079) + e(0.1 / 3, 0.107) + e(0.2 / 3, 0.087)) / 3, 6);
  });
  it('a short limb seen the wrong way does not count as the worst limb', () => {
    const s = { leftShoulder: { x: 0, y: 0 }, leftElbow: { x: 0, y: 3 }, leftWrist: { x: 0, y: 3.5 } };
    expect(matchPose({ ...s, leftWrist: { x: 0, y: 2.5 } }, s, { minLandmarks: 3 }).worst).toBe(1);
  });
});
describe('scorer', () => {
  const hide = (lm, ...ns) => { for (const n of ns) lm[n].visibility = lm[n].confidence = 0.05; return lm; };
  it('confidence is how well the landmarks are seen, and gates the photo', () => {
    const lm = imitation(rig, library[ID]); for (const p of Object.values(lm)) p.visibility = p.confidence = 0.5;
    const r = call(lm); expect(r.confidence).toBeCloseTo(0.5, 10); expect(r.overallScore).toBeCloseTo(100, 4); expect(r.eligible).toBe(false);
  });
  it('no correction for a joint with a hidden landmark', () => {
    const lm = hide(imitation(rig, library['prayer-kneeling']), 'leftWrist', 'leftAnkle');
    const r = call(lm); expect(r.topCorrections.map((c) => c.joint)).not.toContain('leftElbow'); expect(r.topCorrections.map((c) => c.joint)).not.toContain('leftKnee');
  });
});
describe('statistics', () => {
  const cdf = (x, df) => { const n = 20000, h = x / n; let s = 0; const f = (u) => (1 + u * u / df) ** (-(df + 1) / 2); for (let i = 0; i < n; i++) s += (f(i * h) + 4 * f((i + 0.5) * h) + f((i + 1) * h)) * h / 6; let c = 1 / Math.sqrt(df * Math.PI); const lg = (z) => { const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5]; let y = z, t = z + 5.5; t -= (z + 0.5) * Math.log(t); let q = 1.000000000190015; for (const k of g) q += k / ++y; return -t + Math.log(2.5066282746310005 * q / z); }; c *= Math.exp(lg((df + 1) / 2) - lg(df / 2)); return 0.5 + c * s; };
  const ci = (k) => { const items = Array.from({ length: k }, (_, i) => ({ v: i % 2, who: i })); const c = perClusterCI(items, (x) => x.who, (xs) => xs[0].v); const m = items.reduce((a, x) => a + x.v, 0) / k, sd = Math.sqrt(items.reduce((a, x) => a + (x.v - m) ** 2, 0) / (k - 1)); return { t: (c.hi - c.est) * Math.sqrt(k) / sd, tl: (c.est - c.lo) * Math.sqrt(k) / sd }; };
  it('every t value leaves 2.5% above it, on both sides, also for more than 31 people', () => {
    for (let k = 2; k <= 31; k++) { const { t, tl } = ci(k); expect(cdf(t, k - 1)).toBeCloseTo(0.975, 4); expect(tl).toBeCloseTo(t, 10); }
    expect(ci(60).t).toBeCloseTo(2.042, 3);
  });
  it('a person without a usable number is left out', () => { const c = perClusterCI([{ v: 1, w: 1 }, { v: 3, w: 2 }, { v: NaN, w: 3 }], (x) => x.w, (xs) => xs[0].v); expect(c).toMatchObject({ est: 2, clusters: 2 }); });
  it('cluster bootstrap: exact estimate, both ends at 1.96 se, skips undefined statistics', () => {
    const xs = Array.from({ length: 100 }, (_, i) => ({ v: i % 2, i })), f = (o) => o.reduce((s, q) => s + q.v, 0) / o.length;
    const c = clusterBootstrapCI(xs, (o) => o.i, f, mulberry32(4), { reps: 4000 });
    expect(c.est).toBe(0.5); expect((0.5 - c.lo) / 0.05).toBeGreaterThan(1.8); expect((c.hi - 0.5) / 0.05).toBeGreaterThan(1.8);
    const two = [{ v: 1, i: 0 }, { v: 2, i: 1 }], g = (o) => (new Set(o.map((q) => q.i)).size < 2 ? NaN : 7);
    expect(clusterBootstrapCI(two, (o) => o.i, g, mulberry32(5), { reps: 200 })).toMatchObject({ lo: 7, hi: 7 });
  });
  it('calibration error uses the mean confidence of a bin', () => { const p = [{ p: 0.6, y: 1 }, { p: 1, y: 1 }]; expect(ece(p, 1)).toBeCloseTo(0.2, 10); expect(reliability(p, 1)[0]).toMatchObject({ lo: 0.6, hi: 1 }); });
  it('isotonic below the smallest input gives the first value', () => { expect(applyIsotonic(fitIsotonic([{ p: 0.5, y: 1 }]), 0.1)).toBe(1); });
  it('random numbers are the published mulberry32 sequence', () => { const r = mulberry32(1); expect([r(), r()].map((x) => x.toFixed(6))).toEqual(['0.627074', '0.002736']); });
});
