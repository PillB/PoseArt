// ============================================================
// PoseArt Solarize — Gated Alignment Scorer (Solarize §14)
// ------------------------------------------------------------
// Replaces the one-dimensional angle average with a 6-gate,
// decomposed score. NO artificial oscillation. Invisible joints
// are never scored confidently and never produce corrections.
//
// Gates: 1 runtime validity · 2 scene eligibility · 3 per-person
// pose similarity · 4 relational · 5 props · 6 temporal stability.
// ============================================================

import {
  makeAlignmentResult, computeCanonicalJointAngles, CANONICAL_JOINT_ANGLES,
  CANONICAL_LANDMARKS, clamp01,
} from './canonical-schema.js';
import { contactSatisfied } from './role-assignment.js';
import { rigTargetLandmarks } from './target-rig.js';
import { bestMatch, inPictureUnits, matchPose } from './pose-match.js';

const STANDING = { canonicalSkeleton: {} }; // the figure with every joint at rest

const DEFAULTS = {
  minPersonConfidence: 0.35,
  minLandmarkVisibility: 0.3,
  personCountRequired: null,        // derived from scene
  scoreThresholdAutoCapture: 0.82,  // 82%
  confidenceThresholdAutoCapture: 0.6,
  framingMargin: 0.03,              // landmarks within [margin, 1-margin] count as in-frame; the outline's head is at 0.05
  temporalHoldFrames: 6,            // ~0.2s @30fps
  landmarkStabilityWindow: 8,
  overlayYaw: { front: -20, rear: 20 }, // must equal camera.js _drawGhostOverlay
  overlayPitch: 5,
  viewOffsets: [-20, 0, 20],            // turns of the target figure to try
  pitchOffsets: [-15, 0, 15],           // phones are rarely at the height the overlay assumes
  minFigureCoverage: 0.8,               // share of the figure's limbs that must be visible to capture
  plainStanding: 0.95,                  // figures this close to just standing are exempt from the standing check
  minCorrectionDelta: 18,               // degrees
  minBoneVisibleFraction: 0.5,          // below this a limb points at the camera
};

// Only components that apply to this scene count. A solo pose used to be handed
// 30 free points for the couple and prop checks it does not have.
function composeScore({ targetPeople, props }, { person, relational, props: propScore }) {
  const parts = [[0.6, person]];
  if (targetPeople.length > 1) parts.push([0.2, relational]);
  if (props?.length) parts.push([0.1, propScore]);
  const weight = parts.reduce((w, [k]) => w + k, 0);
  return clamp01(parts.reduce((t, [k, v]) => t + k * v, 0) / weight);
}

export class PoseScorer {
  constructor(opts = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.history = []; // recent AlignmentResult snapshots for temporal gate
    this._targets = new WeakMap();
  }

  reset() { this.history = []; }

  // observed: [{trackId, landmarks, confidence, root, scale, ...}] (already role-assigned via assignment)
  // scene: PoseScene. assignment: role assignment result. profile: runtime profile.
  // mirror: true for the front camera (the overlay is drawn at a different angle).
  // aspect: picture width / height; landmarks arrive divided by each separately.
  score({ observed, scene, assignment, profile, runtime, frameTimestamp, mirror = true, aspect = 1 }) {
    const excluded = [];
    const blocking = [];
    const corrections = [];
    let confidence = 0;

    // ---- Gate 1: runtime validity ----
    const runtimeOk = !!(runtime && runtime.modelReady && !runtime.fatalError);
    if (!runtimeOk) blocking.push('runtime_not_valid');
    const inferredFromRealModel = !!(profile && profile.realModel && runtimeOk);

    // ---- Gate 2: scene eligibility ----
    const required = (scene && scene.targetPeople && scene.targetPeople.length) || 1;
    const detected = (observed && observed.length) || 0;
    let personCountOk = detected >= required;
    if (detected > required + 1) { blocking.push('too_many_people'); personCountOk = false; }
    if (detected < required) blocking.push('missing_person');

    // Visibility / framing per person
    const people = observed || [];
    const visibilityOk = people.every((p) => meanVisibility(p.landmarks) >= this.opts.minPersonConfidence);
    const framingOk = people.every((p) => inFrame(p.landmarks, this.opts.framingMargin));
    if (!visibilityOk) blocking.push('low_visibility');
    if (!framingOk) blocking.push('framing');

    const roleResolved = !!(assignment && assignment.resolved && !assignment.abstain);
    if (required > 1 && !roleResolved) blocking.push('role_unresolved');

    const sceneEligible = personCountOk && visibilityOk && framingOk && (required === 1 || roleResolved);

    // ---- Gate 3: per-person pose similarity ----
    const perPersonScores = [];
    const perPersonDetails = [];
    if (sceneEligible && inferredFromRealModel) {
      for (const target of scene.targetPeople) {
        const person = assignedPerson(observed, assignment, target.roleId);
        if (!person) { perPersonScores.push({ roleId: target.roleId, score: 0, reason: 'not_assigned' }); continue; }
        const cmp = this._personSimilarity(person, target, mirror, aspect);
        if (required === 1 && !cmp.reason && this._justStanding(person, target, cmp, mirror, aspect)) cmp.reason = 'just_standing';
        if (cmp.reason) blocking.push(cmp.reason);
        perPersonScores.push({ roleId: target.roleId, score: cmp.score, components: cmp.components });
        perPersonDetails.push({ roleId: target.roleId, ...cmp });
        for (const ex of cmp.excluded) excluded.push(`${target.roleId}:${ex}`);
        for (const cor of cmp.corrections) corrections.push({ roleId: target.roleId, ...cor });
        confidence = Math.max(confidence, cmp.confidence);
      }
    } else if (inferredFromRealModel) {
      // scene not eligible — still compute partial where possible but mark components excluded
      for (const target of scene.targetPeople) {
        perPersonScores.push({ roleId: target.roleId, score: 0, reason: 'scene_ineligible' });
      }
    }
    // SIMULATION: never produce a real score.
    const personScoreAvg = perPersonScores.length
      ? perPersonScores.reduce((s, p) => s + (p.score || 0), 0) / perPersonScores.length
      : 0;

    // ---- Gate 4: relational ----
    let relationalScore = 0;
    if (required > 1 && sceneEligible && inferredFromRealModel) {
      relationalScore = this._relationalScore(observed, scene, assignment);
      // Contacts
      for (const c of scene.contacts || []) {
        if (c.participantA.startsWith('prop:') || c.participantB.startsWith('prop:')) continue; // prop contacts in Gate 5
        const r = contactSatisfied(assignment.assignment || assignmentToAssignment(assignment), observed, c);
        if (r.excluded) excluded.push(`contact:${c.id}:low_visibility`);
        else if (!r.satisfied) blocking.push(`contact_unsatisfied:${c.id}`);
      }
    } else if (required > 1) {
      relationalScore = 0;
    } else {
      relationalScore = 1; // single-person: relational N/A, neutral
    }

    // ---- Gate 5: props ----
    let propScore = 1;
    if (scene && scene.props && scene.props.length) {
      const requiredProps = scene.props.filter((p) => p.requiredOrOptional === 'required');
      for (const prop of requiredProps) {
        const contacts = (scene.contacts || []).filter((c) => c.participantA === `prop:${prop.propId}` || c.participantB === `prop:${prop.propId}`);
        if (!contacts.length) { blocking.push(`prop_no_contact:${prop.propId}`); propScore = Math.min(propScore, 0); continue; }
        for (const c of contacts) {
          const r = contactSatisfied(assignment.assignment || assignmentToAssignment(assignment), observed, c);
          if (r.excluded) excluded.push(`prop:${prop.propId}:low_visibility`);
          else if (!r.satisfied) { blocking.push(`prop_contact_unsatisfied:${c.id}`); propScore = Math.min(propScore, 0.2); }
        }
      }
    }

    // ---- Gate 6: temporal stability ----
    let stabilityScore = 1;
    if (inferredFromRealModel && sceneEligible) {
      stabilityScore = this._stability(perPersonScores, assignment);
    } else {
      stabilityScore = 0;
    }

    // ---- Compose overall (NO oscillation) ----
    if (!inferredFromRealModel) blocking.push('simulation_mode'); // simulation yields no real score
    const overall = inferredFromRealModel ? composeScore(scene, { person: personScoreAvg, relational: relationalScore, props: propScore }) : 0;

    const eligible = inferredFromRealModel && blocking.length === 0 &&
      overall >= this.opts.scoreThresholdAutoCapture &&
      confidence >= this.opts.confidenceThresholdAutoCapture;

    const result = makeAlignmentResult({
      eligible,
      overallScore: overall,
      confidence: clamp01(confidence),
      perPersonScores,
      relationalScore,
      propScore,
      stabilityScore,
      excludedComponents: excluded,
      blockingReasons: blocking,
      topCorrections: corrections.slice(0, 3),
      profile: profile ? profile.id : 'SIMULATION',
      inferredFromRealModel,
    });

    // temporal history
    this.history.push({ ts: frameTimestamp || 0, overall, confidence, result });
    if (this.history.length > this.opts.landmarkStabilityWindow * 2) this.history.shift();

    return result;
  }

  // ---- per-person similarity (Gate 3) ----
  // The outline is drawn slightly turned; nobody copies the camera angle
  // exactly, so nearby angles are tried as well.
  _targetViews(target, mirror) {
    const cached = this._targets.get(target);
    if (cached && cached.mirror === mirror) return cached.views;
    const views = this._figureViews(target.canonicalSkeleton, mirror);
    if (views.length) this._targets.set(target, { mirror, views });
    return views;
  }

  _figureViews(joints, mirror) {
    const base = mirror ? this.opts.overlayYaw.front : this.opts.overlayYaw.rear;
    const views = [];
    for (const pitchOffset of this.opts.pitchOffsets) for (const offset of this.opts.viewOffsets) {
      const view = { yaw: base + offset, pitch: this.opts.overlayPitch + pitchOffset };
      const rig = rigTargetLandmarks(joints, { ...view, ...(this.opts.buildPose ? { buildPose: this.opts.buildPose } : {}) });
      if (rig) views.push({ ...rig, view });
    }
    return views;
  }

  // Many figures are mostly upright, so somebody who has not started posing
  // already resembles them. If plain standing fits better than the asked pose,
  // the person is just standing.
  _justStanding(person, target, cmp, mirror, aspect) {
    if (cmp.score < this.opts.scoreThresholdAutoCapture) return false;
    const standing = this._targetViews(STANDING, mirror), own = this._targetViews(target, mirror);
    if (!standing.length || matchPose(standing[0].landmarks, own[0].landmarks).similarity >= this.opts.plainStanding) return false;
    return bestMatch(inPictureUnits(person.landmarks, aspect), standing, { minVisibility: this.opts.minLandmarkVisibility }).similarity > cmp.score;
  }

  _personSimilarity(person, target, mirror, aspect) {
    const lm = inPictureUnits(person.landmarks, aspect);
    const confidence = meanVisibility(lm);
    const views = this._targetViews(target, mirror);
    if (!views.length) return { score: 0, confidence, components: {}, excluded: [], corrections: [], reason: 'target_unavailable' };
    const best = bestMatch(lm, views, { minVisibility: this.opts.minLandmarkVisibility });
    const { excluded, corrections } = this._corrections(lm, (best && best.target) || views[0]);
    if (!best) return { score: 0, confidence, components: {}, excluded, corrections: [], reason: 'low_visibility' };
    const { position, direction, worst, coverage, compared } = best;
    // Hidden legs are not matching legs: show the score, but never capture on it.
    const unseen = coverage < this.opts.minFigureCoverage || limbsHidden(lm, this.opts.minLandmarkVisibility);
    const reason = unseen ? whyUnseen(person.landmarks, this.opts.minLandmarkVisibility) : undefined;
    return { score: clamp01(best.similarity), confidence, components: { position, direction, worst, coverage, compared }, excluded, corrections, reason };
  }

  // Corrections compare the same quantity on both sides: the interior angle
  // seen in the image. Joints that are hidden, or whose limb points towards the
  // camera in the target, are excluded rather than guessed.
  _corrections(lm, target) {
    const excluded = [], corrections = [];
    const observedAngles = computeCanonicalJointAngles(lm);
    const targetAngles = computeCanonicalJointAngles(target.landmarks);
    for (const [joint, points] of Object.entries(CANONICAL_JOINT_ANGLES)) {
      if (!points.every((k) => (lm[k]?.visibility || lm[k]?.confidence || 0) >= this.opts.minLandmarkVisibility)) { excluded.push(`${joint}_angle(invisible)`); continue; }
      if (foreshortened(points, target, this.opts.minBoneVisibleFraction)) { excluded.push(`${joint}_angle(towards_camera)`); continue; }
      const measured = observedAngles[joint], wanted = targetAngles[joint];
      const delta = Math.abs(measured - wanted);
      if (delta > this.opts.minCorrectionDelta) corrections.push({ joint, measured: Math.round(measured), target: Math.round(wanted), delta: Math.round(delta), hint: hintFor(joint, measured, wanted) });
    }
    corrections.sort((a, b) => b.delta - a.delta);
    return { excluded, corrections };
  }

  _relationalScore(observed, scene, assignment) {
    // relative root translation, distance, ordering
    if (!assignment || !assignment.assignment) return 0.5;
    const get = (roleId) => observed.find((o) => o.trackId === assignment.assignment.find((a) => a.roleId === roleId)?.trackId);
    const a = get(scene.targetPeople[0].roleId);
    const b = get(scene.targetPeople[1].roleId);
    if (!a || !b) return 0;
    const dist = Math.hypot((a.root?.x || 0.5) - (b.root?.x || 0.5), (a.root?.y || 0.5) - (b.root?.y || 0.5));
    // expected distance from contact constraints (closest touch targetDistance)
    const contacts = (scene.contacts || []).filter((c) => !c.participantA.startsWith('prop:') && !c.participantB.startsWith('prop:'));
    let expected = 0.2;
    if (contacts.length) expected = Math.min(...contacts.map((c) => c.targetDistance));
    const distSim = 1 - Math.min(1, Math.abs(dist - expected) / 0.4);
    // ordering (left/right) agreement with role root positions
    const aTgt = scene.targetPeople[0].rootPosition, bTgt = scene.targetPeople[1].rootPosition;
    const orderOk = ((a.root?.x || 0) - (b.root?.x || 0)) * ((aTgt?.x || 0) - (bTgt?.x || 0)) >= 0;
    return clamp01(0.6 * distSim + 0.4 * (orderOk ? 1 : 0));
  }

  _stability(perPersonScores, assignment) {
    if (this.history.length < 2) return 0.5;
    const recent = this.history.slice(-this.opts.landmarkStabilityWindow);
    const scores = recent.map((h) => h.overall);
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    const variance = scores.reduce((a, b) => a + (b - mean) ** 2, 0) / scores.length;
    const stab = 1 - Math.min(1, variance * 40); // penalize jitter
    // role stability
    const roleStab = assignment && !assignment.swapped ? 1 : 0.7;
    return clamp01(0.6 * stab + 0.4 * roleStab);
  }
}

// ---- helpers ----
function meanVisibility(lm) {
  let s = 0, n = 0;
  for (const name of CANONICAL_LANDMARKS) { s += (lm[name]?.visibility || lm[name]?.confidence || 0); n++; }
  return n ? s / n : 0;
}
// Both feet or both arms out of sight. Coverage alone misses this when the
// figure's legs point at the camera and take up little of the picture. One
// hidden leg is allowed: from the side it is behind the other one, and a real
// detector lost it in 47% of side-on pictures that showed the whole body.
function limbsHidden(lm, minVisibility) {
  const hidden = (n) => (lm[n]?.visibility || lm[n]?.confidence || 0) < minVisibility;
  return [['Ankle'], ['Elbow', 'Wrist']].some((parts) => parts.every((p) => hidden('left' + p) && hidden('right' + p)));
}
// Stepping back helps only if the hidden part is at the edge of the picture.
function whyUnseen(lm, minVisibility, edge = 0.05) {
  const atEdge = (p) => Math.min(p.x, p.y, 1 - p.x, 1 - p.y) < edge;
  const hidden = ['Elbow', 'Wrist', 'Knee', 'Ankle'].flatMap((n) => [lm['left' + n], lm['right' + n]]).filter((p) => p && (p.visibility || p.confidence || 0) < minVisibility);
  return hidden.some(atEdge) ? 'body_not_fully_visible' : 'body_unclear';
}
function inFrame(lm, margin) {
  for (const name of ['leftAnkle', 'rightAnkle', 'nose']) {
    const p = lm[name];
    if (!p) continue;
    const v = p.visibility || p.confidence || 0;
    if (v > 0.3 && (p.x < margin || p.x > 1 - margin || p.y < margin || p.y > 1 - margin)) return false;
  }
  return true;
}
function assignedPerson(observed, assignment, roleId) {
  if (!assignment || !assignment.assignment) return observed[0];
  const a = assignment.assignment.find((x) => x.roleId === roleId);
  return a ? observed.find((o) => o.trackId === a.trackId) : null;
}
function assignmentToAssignment(assignment) {
  return assignment && assignment.assignment ? assignment.assignment : [];
}
function foreshortened([a, v, c], target, minFraction) {
  const { landmarks: p, points3d: q } = target;
  return [[a, v], [c, v]].some(([m, n]) => {
    const seen = Math.hypot(p[m].x - p[n].x, p[m].y - p[n].y);
    const real = Math.hypot(q[m].x - q[n].x, q[m].y - q[n].y, q[m].z - q[n].z);
    return seen < minFraction * real;
  });
}
// Angles are interior angles: 180 is a straight limb, smaller is more bent.
function hintFor(joint, measured, target) {
  const open = target > measured, straight = target >= 160; // "straighten" only if the figure's own limb is straight
  const side = joint.startsWith('left') ? 'left' : 'right';
  const part = joint.replace(/^(left|right)/, '').toLowerCase();
  const text = {
    shoulder: open ? `Move your ${side} arm away from your body` : `Bring your ${side} arm closer to your body`,
    elbow: open ? (straight ? `Straighten your ${side} arm` : `Bend your ${side} elbow less`) : `Bend your ${side} elbow more`,
    hip: open ? `Open your ${side} hip` : `Bend more at your ${side} hip`,
    knee: open ? (straight ? `Straighten your ${side} leg` : `Bend your ${side} knee less`) : `Bend your ${side} knee more`,
  };
  return text[part] || `Adjust your ${side} ${part}`;
}
