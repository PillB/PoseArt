// Can the match score tell the right pose from a wrong one?
//
// For every single-person pose in the library, build the landmarks a PERFECT
// imitation would produce (the app's own rig, at the yaw/pitch the camera
// overlay draws), move/scale it as a real person would be framed, add
// measurement noise, and score it against its own target and against every
// other pose. No detector is involved, so this is an upper bound: if the score
// cannot separate poses here, no detector can rescue it.
import { mulberry32, gaussian, auc, bootstrapCI, mean } from '../lib/stats.mjs';
import { CANONICAL_LANDMARKS, makePoseScene, makeTargetPerson } from '../../js/solarize/canonical-schema.js';

const FACE = { leftEye: [-0.03, 0.03], rightEye: [0.03, 0.03], leftEar: [-0.07, 0.01], rightEar: [0.07, 0.01] };

const OVERLAY_YAW = -20; // js/camera.js draws the front-camera target at this yaw, pitch 5
const swap = (n) => (n.startsWith('left') ? 'right' + n.slice(4) : n.startsWith('right') ? 'left' + n.slice(5) : n);

// Landmarks a person copying the overlay would produce, named the way real
// detectors name them (the person's own left and right). convention 'screen'
// keeps the rig's screen-side names, which is what the old test fixtures used.
export function imitation(rig, pose, { yaw = OVERLAY_YAW, pitch = 5, cx = 0.5, cy = 0.5, height = 0.7, noise = 0, jointError = 0, convention = 'person', rand = Math.random } = {}) {
  const joints = { ...(pose.joints || {}) };
  if (jointError) for (const k of Object.keys(joints)) joints[k] += gaussian(rand) * jointError;
  const s = rig._internals.buildPose(joints);
  const cam = (p) => {
    const y = (yaw * Math.PI) / 180, t = (pitch * Math.PI) / 180;
    const x1 = p.x * Math.cos(y) + p.z * Math.sin(y), z1 = -p.x * Math.sin(y) + p.z * Math.cos(y);
    return { x: x1, y: p.y * Math.cos(t) - z1 * Math.sin(t) };
  };
  const pts = {};
  for (const n of CANONICAL_LANDMARKS) if (s[n]) pts[n] = cam(s[n]);
  pts.nose = cam(s.head);
  for (const [n, [dx, dy]] of Object.entries(FACE)) pts[n] = cam({ x: s.head.x + dx, y: s.head.y + dy, z: s.head.z });
  const xs = Object.values(pts).map((p) => p.x), ys = Object.values(pts).map((p) => p.y);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...ys) - Math.min(...ys), Math.max(...xs) - Math.min(...xs)) || 1;
  const k = height / span;
  const lm = {};
  for (const [n, p] of Object.entries(pts)) {
    lm[convention === 'person' ? swap(n) : n] = { x: cx + (p.x - mx) * k + gaussian(rand) * noise, y: cy - (p.y - my) * k + gaussian(rand) * noise, z: null, visibility: 0.95, confidence: 0.95 };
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

// scoreFn(landmarks, poseId) -> number, higher = better match.
export function evaluateIdentifiability({ scoreFn, library, rig, ids, queries = 200, seed = 20261225, noise = 0.01, jointError = 0, yawSpread = 0, convention = 'person', threshold = null }) {
  const rand = mulberry32(seed);
  const pool = ids || Object.keys(library).filter((id) => library[id].joints && library[id].category !== 'couple');
  const shuffled = [...pool].map((id) => [rand(), id]).sort((a, b) => a[0] - b[0]).slice(0, queries).map((x) => x[1]);
  const rows = [];
  for (const q of shuffled) {
    const lm = imitation(rig, library[q], { noise, jointError, convention, rand, yaw: OVERLAY_YAW + (rand() * 2 - 1) * yawSpread, cx: 0.45 + rand() * 0.1, cy: 0.47 + rand() * 0.06, height: 0.55 + rand() * 0.25 });
    const own = scoreFn(lm, q);
    const others = pool.filter((i) => i !== q).map((i) => scoreFn(lm, i));
    const rank = 1 + others.filter((s) => s > own).length + others.filter((s) => s === own).length / 2;
    rows.push({ pose: q, own, rank, others });
  }
  const ci = (f) => bootstrapCI(rows.map(f), rand);
  return {
    library: pool.length, queries: rows.length, noise, jointError, yawSpread, convention, seed,
    chanceTop1: 1 / pool.length,
    top1: ci((r) => (r.rank <= 1 ? 1 : 0)), top5: ci((r) => (r.rank <= 5 ? 1 : 0)),
    aucOwnVsOther: ci((r) => auc([r.own], r.others)), ownScore: ci((r) => r.own),
    ...(threshold == null ? {} : { threshold, truePositive: ci((r) => (r.own >= threshold ? 1 : 0)), falsePositive: ci((r) => mean(r.others.map((s) => (s >= threshold ? 1 : 0)))) }),
    rows,
  };
}
