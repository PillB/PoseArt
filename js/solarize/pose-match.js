// ============================================================
// PoseArt Solarize — Pose matcher
// ------------------------------------------------------------
// Compares observed landmarks with target landmarks after removing
// where the person stands and how large they appear. Orientation is
// kept: lying down is not the same pose as standing up.
//
//   placement : least-squares translation + uniform scale
//   position  : OKS-style per-landmark agreement (COCO sigmas)
//   direction : cosine agreement of limb directions, weighted by the
//               target limb's projected length, because the direction
//               of a limb pointing at the camera is not observable
//
// Returns similarity in 0..1, or null when too little is visible to
// judge. Not a probability: see soak/detector/README.md.
// ============================================================

import { CANONICAL_BONES, OKS_KAPPA } from './canonical-schema.js';

const LIMBS = CANONICAL_BONES.filter(([a, b]) => !/Eye|Ear/.test(a + b));
export const MATCH_DEFAULTS = Object.freeze({
  minVisibility: 0.3,
  minLandmarks: 8,        // of 13 comparable landmarks
  positionWeight: 0.5,
});

const vis = (p) => (p ? (p.visibility ?? p.confidence ?? 1) : 0);

function comparable(observed, target, minVisibility) {
  return Object.keys(target).filter((n) => observed[n] && vis(observed[n]) >= minVisibility);
}

const centroid = (names, pts) => ({
  x: names.reduce((s, n) => s + pts[n].x, 0) / names.length,
  y: names.reduce((s, n) => s + pts[n].y, 0) / names.length,
});

// Map target points into the observed image: observed ≈ s·target + t.
export function fitPlacement(names, observed, target) {
  const co = centroid(names, observed), ct = centroid(names, target);
  let num = 0, den = 0;
  for (const n of names) {
    const tx = target[n].x - ct.x, ty = target[n].y - ct.y;
    num += tx * (observed[n].x - co.x) + ty * (observed[n].y - co.y);
    den += tx * tx + ty * ty;
  }
  const scale = den > 0 ? num / den : 0;
  return { scale, apply: (p) => ({ x: co.x + scale * (p.x - ct.x), y: co.y + scale * (p.y - ct.y) }) };
}

// COCO defines object scale as sqrt(segment area); a person's segment covers
// about half of their box, and a floor stops thin side-on poses collapsing it.
function bodyScale(names, target, scale) {
  const xs = names.map((n) => target[n].x), ys = names.map((n) => target[n].y);
  const w = (Math.max(...xs) - Math.min(...xs)) * scale, h = (Math.max(...ys) - Math.min(...ys)) * scale;
  const long = Math.max(w, h);
  return Math.sqrt(0.53 * long * Math.max(Math.min(w, h), 0.35 * long));
}

function positionAgreement(names, observed, target, fit) {
  const s = bodyScale(names, target, fit.scale);
  let sum = 0;
  for (const n of names) {
    const q = fit.apply(target[n]);
    const d2 = (observed[n].x - q.x) ** 2 + (observed[n].y - q.y) ** 2;
    const k = 2 * (OKS_KAPPA[n] || 0.05);
    sum += Math.exp(-d2 / (2 * s * s * k * k));
  }
  return sum / names.length;
}

function directionAgreement(names, observed, target) {
  const ok = new Set(names);
  let sum = 0, weight = 0;
  for (const [a, b] of LIMBS) {
    if (!ok.has(a) || !ok.has(b)) continue;
    const t = { x: target[b].x - target[a].x, y: target[b].y - target[a].y };
    const o = { x: observed[b].x - observed[a].x, y: observed[b].y - observed[a].y };
    const lt = Math.hypot(t.x, t.y), lo = Math.hypot(o.x, o.y);
    if (!lt || !lo) continue;
    sum += lt * Math.max(0, (t.x * o.x + t.y * o.y) / (lt * lo));
    weight += lt;
  }
  return weight ? sum / weight : 0;
}

export function matchPose(observed, target, opts = {}) {
  const o = { ...MATCH_DEFAULTS, ...opts };
  const names = comparable(observed || {}, target || {}, o.minVisibility);
  if (names.length < o.minLandmarks) return null;
  const fit = fitPlacement(names, observed, target);
  if (!(fit.scale > 0)) return { similarity: 0, position: 0, direction: 0, compared: names.length };
  const position = positionAgreement(names, observed, target, fit);
  const direction = directionAgreement(names, observed, target);
  return { similarity: o.positionWeight * position + (1 - o.positionWeight) * direction, position, direction, compared: names.length };
}

// People rarely stand at exactly the overlay's angle. Compare against a few
// nearby turns of the same figure and keep the best.
export function bestMatch(observed, targets, opts) {
  let best = null;
  for (const t of targets) {
    const m = matchPose(observed, t.landmarks, opts);
    if (m && (!best || m.similarity > best.similarity)) best = { ...m, view: t.view, target: t };
  }
  return best;
}
