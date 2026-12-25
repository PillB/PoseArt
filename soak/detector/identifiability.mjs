// Can the match score tell the right pose from a wrong one?
//
// For every single-person pose in the library, build the landmarks a PERFECT
// imitation would produce (the app's own rig, at the yaw/pitch the camera
// overlay draws), move/scale it as a real person would be framed, add
// measurement noise, and score it against its own target and against every
// other pose. No detector is involved, so this is an upper bound: if the score
// cannot separate poses here, no detector can rescue it.
import { mulberry32, gaussian, auc, bootstrapCI, wilsonCI, mean } from '../lib/stats.mjs';
import { CANONICAL_LANDMARKS, makePoseScene, makeTargetPerson } from '../../js/solarize/canonical-schema.js';

const FACE = { leftEye: [-0.03, 0.03], rightEye: [0.03, 0.03], leftEar: [-0.07, 0.01], rightEar: [0.07, 0.01] };

const OVERLAY_YAW = -20; // js/camera.js draws the front-camera target at this yaw, pitch 5
const swap = (n) => (n.startsWith('left') ? 'right' + n.slice(4) : n.startsWith('right') ? 'left' + n.slice(5) : n);

// Segment lengths of real bodies relative to the rig's, as fractions of stature
// (Drillis & Contini 1964, as tabulated in Winter, Biomechanics and Motor Control).
const HUMAN = { leftElbow: ['leftShoulder', 0.87], leftWrist: ['leftElbow', 0.82], rightElbow: ['rightShoulder', 0.87], rightWrist: ['rightElbow', 0.82], leftKnee: ['leftHip', 1.1], leftAnkle: ['leftKnee', 1.13], rightKnee: ['rightHip', 1.1], rightAnkle: ['rightKnee', 1.13] };
const TRUNK = 0.88;
const AT_REST = Object.fromEntries(['spine', 'hips', 'neck', 'leftShoulder', 'rightShoulder', 'shoulderFwdL', 'shoulderFwdR', 'leftElbow', 'rightElbow', 'hipAbductL', 'hipAbductR', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee'].map((j) => [j, 0]));
const lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
const mid = (a, b) => lerp(a, b, 0.5);

// The same pose on a body the app did not draw: other limb lengths, and a nose
// in front of the head instead of in its centre.
export function humanBody(s) {
  const out = { ...s }, hip = mid(s.leftHip, s.rightHip), lift = (p) => { const m = mid(s.leftShoulder, s.rightShoulder), k = 1 - TRUNK; return { x: p.x - (m.x - hip.x) * k, y: p.y - (m.y - hip.y) * k, z: p.z - (m.z - hip.z) * k }; };
  for (const n of ['leftShoulder', 'rightShoulder', 'head']) out[n] = lift(s[n]);
  for (const [n, [from, k]] of Object.entries(HUMAN)) { const d = { x: s[n].x - s[from].x, y: s[n].y - s[from].y, z: s[n].z - s[from].z }; out[n] = { x: out[from].x + d.x * k, y: out[from].y + d.y * k, z: out[from].z + d.z * k }; }
  const u = { x: s.rightShoulder.x - s.leftShoulder.x, y: s.rightShoulder.y - s.leftShoulder.y, z: s.rightShoulder.z - s.leftShoulder.z }, m = mid(s.leftShoulder, s.rightShoulder), v = { x: m.x - hip.x, y: m.y - hip.y, z: m.z - hip.z };
  const f = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x }, len = Math.hypot(f.x, f.y, f.z) || 1, reach = 0.33 * Math.hypot(v.x, v.y, v.z);
  out.nose = { x: out.head.x + (f.x / len) * reach, y: out.head.y + (f.y / len) * reach, z: out.head.z + (f.z / len) * reach };
  return out;
}

// Landmarks a person copying the overlay would produce, named the way real
// detectors name them (the person's own left and right) and divided by picture
// width and height separately, as detectors do. convention 'screen' keeps the
// rig's screen-side names, which is what the old test fixtures used.
export function imitation(rig, pose, { yaw = OVERLAY_YAW, pitch = 5, cx = 0.5, cy = 0.5, height = 0.7, noise = 0, jointError = 0, convention = 'person', aspect = 1, human = false, distance = 0, rand = Math.random } = {}) {
  // A joint the pose does not mention is at rest, and people get it wrong too.
  const joints = { ...(jointError ? AT_REST : {}), ...(pose.joints || {}) };
  if (jointError) for (const k of Object.keys(joints)) joints[k] += gaussian(rand) * jointError;
  const built = rig._internals.buildPose(joints), s = human ? humanBody(built) : built;
  const long = (a, b) => Math.hypot(s[a].x - s[b].x, s[a].y - s[b].y, s[a].z - s[b].z), stature = (long('leftHip', 'leftKnee') + long('leftKnee', 'leftAnkle')) / 0.49;
  const cam = (p) => {
    const y = (yaw * Math.PI) / 180, t = (pitch * Math.PI) / 180;
    const x1 = p.x * Math.cos(y) + p.z * Math.sin(y), z1 = -p.x * Math.sin(y) + p.z * Math.cos(y);
    const depth = p.y * Math.sin(t) + z1 * Math.cos(t);
    const near = distance ? 1 / Math.max(0.2, 1 - depth / (distance * stature)) : 1; // distance in body heights
    return { x: x1 * near, y: (p.y * Math.cos(t) - z1 * Math.sin(t)) * near };
  };
  const pts = {};
  for (const n of CANONICAL_LANDMARKS) if (s[n]) pts[n] = cam(s[n]);
  pts.nose = cam(human ? s.nose : s.head);
  for (const [n, [dx, dy]] of Object.entries(FACE)) pts[n] = cam({ x: s.head.x + dx, y: s.head.y + dy, z: s.head.z });
  const xs = Object.values(pts).map((p) => p.x), ys = Object.values(pts).map((p) => p.y);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const w = Math.max(...xs) - Math.min(...xs) || 1, h = Math.max(...ys) - Math.min(...ys) || 1;
  const k = Math.min(height / h, (height * aspect) / w); // fits the picture both ways
  const lm = {};
  for (const [n, p] of Object.entries(pts)) {
    lm[convention === 'person' ? swap(n) : n] = { x: cx + ((p.x - mx) * k + gaussian(rand) * noise) / aspect, y: cy - (p.y - my) * k + gaussian(rand) * noise, z: null, visibility: 0.95, confidence: 0.95 };
  }
  return lm;
}

export function buildScene(id, pose) {
  return makePoseScene({
    sceneId: id, displayName: pose.name || id, category: pose.category || '',
    targetPeople: [makeTargetPerson({ roleId: 'A', roleName: 'Person A', canonicalSkeleton: pose.joints || {}, rootPosition: { x: 0.5, y: 0.5 } })],
    props: [], contacts: [],
  });
}

// scoreFn(landmarks, poseId) -> number, or { score, pass }; higher = better match. `imitate` holds
// the conditions under which people are imitated (error, camera, picture shape).
export function evaluateIdentifiability({ scoreFn, library, rig, ids, queries = 200, seed = 20261225, yawSpread = 0, pitchSpread = 0, threshold = null, ...imitate }) {
  const rand = mulberry32(seed);
  const pool = ids || Object.keys(library).filter((id) => library[id].joints && library[id].category !== 'couple');
  const shuffled = [...pool].map((id) => [rand(), id]).sort((a, b) => a[0] - b[0]).slice(0, queries).map((x) => x[1]);
  const judge = (lm, id) => { const r = scoreFn(lm, id); return typeof r === 'number' ? { score: r, pass: r >= threshold } : r; };
  const rows = [];
  for (const q of shuffled) {
    const lm = imitation(rig, library[q], { ...imitate, rand, yaw: OVERLAY_YAW + (rand() * 2 - 1) * yawSpread, pitch: 5 + (rand() * 2 - 1) * pitchSpread, cx: 0.45 + rand() * 0.1, cy: 0.47 + rand() * 0.06, height: 0.55 + rand() * 0.25 });
    const { score: own, pass } = judge(lm, q);
    const others = pool.filter((i) => i !== q).map((i) => { const r = judge(lm, i); return { s: r.score, pass: r.pass, near: library[i].category === library[q].category }; });
    const rank = 1 + others.filter((o) => o.s > own).length + others.filter((o) => o.s === own).length / 2;
    rows.push({ pose: q, own, pass, rank, others });
  }
  const ci = (f, kind = bootstrapCI) => kind(rows.map(f), rand), yes = (f) => ci((r) => (f(r) ? 1 : 0), wilsonCI), passed = (os) => (os.length ? mean(os.map((o) => (o.pass ? 1 : 0))) : 0);
  return {
    library: pool.length, queries: rows.length, yawSpread, pitchSpread, ...imitate, seed,
    chanceTop1: 1 / pool.length,
    top1: yes((r) => r.rank <= 1), top5: yes((r) => r.rank <= 5),
    aucOwnVsOther: ci((r) => auc([r.own], r.others.map((o) => o.s))), ownScore: ci((r) => r.own),
    truePositive: yes((r) => r.pass), falsePositive: ci((r) => passed(r.others)), falsePositiveSameCategory: ci((r) => passed(r.others.filter((o) => o.near))), anyWrongPasses: yes((r) => r.others.some((o) => o.pass)),
    rows,
  };
}
