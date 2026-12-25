// ============================================================
// PoseArt Solarize — Target landmarks from the app's own rig
// ------------------------------------------------------------
// The figure the person is asked to copy is drawn by
// PoseSkeleton3D.buildPose(joints). The scorer must compare the
// person with THAT figure. It previously compared them with a
// separate, simplified rig that read joint offsets as absolute
// screen angles, so a perfect imitation could not score well.
//
// Side convention: the rig names limbs by the side of the SCREEN
// they appear on (its "left" wrist has negative x while the figure
// faces the viewer). Detectors name limbs by the PERSON's side.
// For a figure facing the viewer those are opposite, so names are
// swapped here, once, and nowhere else.
// ============================================================

import { CANONICAL_LANDMARKS } from './canonical-schema.js';

const RIG_KEYS = CANONICAL_LANDMARKS.filter((n) => !/Eye|Ear|nose/.test(n));
const rad = (d) => (d * Math.PI) / 180;

function swapSide(name) {
  if (name.startsWith('left')) return 'right' + name.slice(4);
  if (name.startsWith('right')) return 'left' + name.slice(5);
  return name;
}

function defaultBuildPose() {
  const rig = typeof globalThis !== 'undefined' && globalThis.PoseSkeleton3D;
  return rig && rig._internals ? rig._internals.buildPose : null;
}

// Same camera as pose-skeleton-3d.js applyCamera(), then flipped to image
// coordinates (y down). Units are rig units; the matcher is scale-invariant.
function projectPoint(p, yaw, pitch) {
  const cy = Math.cos(rad(yaw)), sy = Math.sin(rad(yaw));
  const cp = Math.cos(rad(pitch)), sp = Math.sin(rad(pitch));
  const x = p.x * cy + p.z * sy;
  const z = -p.x * sy + p.z * cy;
  return { x, y: -(p.y * cp - z * sp) };
}

// Returns { landmarks, limbLength } or null when the rig is not loaded.
// limbLength holds the un-projected 3D length of each target bone so callers
// can tell a foreshortened limb from a short one.
export function rigTargetLandmarks(joints, { yaw = 0, pitch = 0, buildPose = defaultBuildPose() } = {}) {
  if (!buildPose) return null;
  const skel = buildPose(joints || {});
  const landmarks = { nose: projectPoint(skel.head, yaw, pitch) };
  const points3d = { nose: skel.head };
  for (const key of RIG_KEYS) {
    landmarks[swapSide(key)] = projectPoint(skel[key], yaw, pitch);
    points3d[swapSide(key)] = skel[key];
  }
  return { landmarks, points3d };
}
