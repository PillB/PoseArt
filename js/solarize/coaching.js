// ============================================================
// PoseArt Solarize — Coaching (Solarize §15)
// ------------------------------------------------------------
// Role-specific, body-part-specific, directionally correct after
// mirroring, confidence-aware, limited to the highest-value
// corrections, stable long enough to read, non-contradictory,
// suppressed when evidence is inadequate. NEVER a confident
// correction for an invisible joint.
// ============================================================

const DEFAULTS = {
  maxHints: 3,
  minStableFrames: 4,        // a hint must persist this many frames
  minDeltaForHint: 15,       // degrees
  minVisibility: 0.3,        // joints below this visibility never get a confident hint
  mirrorFrontCamera: true,
};

export class Coach {
  constructor(opts = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.stableHints = new Map(); // key -> count
    this.lastEmitted = [];
  }

  reset() { this.stableHints.clear(); this.lastEmitted = []; }

  // alignment: AlignmentResult. assignment: role assignment. mirror: boolean (front camera).
  // observedByRole: optional { roleId: { landmarks } } for defense-in-depth visibility filtering.
  // Returns the limited, stable, mirrored set of hints.
  // gateReason: why the capture gate is not taking a photo, if it is not.
  decide({ alignment, assignment, mirror, observedByRole, gateReason = null }) {
    if (!alignment) return [];
    if (!alignment.inferredFromRealModel) return [];
    // What stops the photo comes first, and needs no confidence in the joints:
    // with the feet cut off the scorer has none, and the person must be told.
    const reasons = [...(alignment.blockingReasons || []), ...(gateReason ? [gateReason] : [])];
    const emitted = REASON_HINTS.filter(({ code }) => reasons.some((r) => r.startsWith(code))).map(({ kind, hint }) => ({ kind, hint }));
    // Joint corrections only with adequate evidence.
    if (alignment.confidence < 0.35 || reasons.some((r) => r.startsWith('role_') || r === 'low_visibility' || r === 'already_captured')) { this.lastEmitted = emitted; return emitted; }

    const candidates = (alignment.topCorrections || []).slice();
    // Defense-in-depth: NEVER emit a confident correction for an invisible joint,
    // even if one reaches the coach. Check the observed landmarks directly.
    const visible = candidates.filter((c) => {
      if (c.excluded) return false;
      if (c.delta < this.opts.minDeltaForHint) return false;
      if (!observedByRole) return true; // no landmarks to check — trust the scorer
      const person = observedByRole[c.roleId || 'A'];
      if (!person) return true;
      const lm = person.landmarks || person; // the engine passes whole tracks
      const kpDef = jointKeypoints(c.joint);
      return kpDef.every((k) => (lm[k]?.visibility || lm[k]?.confidence || 0) >= this.opts.minVisibility);
    });

    // Mirror joint labels for front camera so directions are anatomically correct.
    const mapped = visible.map((c) => ({
      ...c,
      displayJoint: (mirror && this.opts.mirrorFrontCamera) ? mirrorJoint(c.joint) : c.joint,
      hint: (mirror && this.opts.mirrorFrontCamera) ? mirrorHint(c.hint) : c.hint,
    }));

    // Limit & stability: keep top maxHints; only emit ones stable for minStableFrames.
    const limited = mapped.slice(0, this.opts.maxHints);
    const counts = {};
    for (const h of limited) counts[h.joint + ':' + (h.roleId || '')] = (counts[h.joint + ':' + (h.roleId || '')] || 0) + 1;
    for (const h of limited) {
      const key = hintKey(h);
      const c = (this.stableHints.get(key) || 0) + 1;
      this.stableHints.set(key, c);
      if (c >= this.opts.minStableFrames) emitted.push(h);
    }
    // Decay hints not seen this frame.
    for (const key of [...this.stableHints.keys()]) {
      const stillPresent = limited.some((h) => hintKey(h) === key);
      if (!stillPresent) {
        const c = this.stableHints.get(key) - 1;
        if (c <= 0) this.stableHints.delete(key); else this.stableHints.set(key, c);
      }
    }

    this.lastEmitted = emitted;
    return emitted;
  }
}

const REASON_HINTS = [
  { code: 'already_captured', kind: 'done', hint: 'Photo taken. Relax, then get back into the pose for another.' },
  { code: 'missing_partner', kind: 'relational', hint: 'Your partner is not fully in frame; step together.' },
  { code: 'missing_person', kind: 'framing', hint: 'Step into the picture.' },
  { code: 'too_many_people', kind: 'relational', hint: 'An extra person was detected; scoring is paused.' },
  { code: 'wrong_person_count', kind: 'relational', hint: 'Someone else is in the picture. The photo waits until they leave.' },
  { code: 'contact_unsatisfied', kind: 'relational', hint: 'Move closer until the required contact meets.' },
  { code: 'framing', kind: 'framing', hint: 'Move away from the edge of the picture.' },
  { code: 'role_unresolved', kind: 'relational', hint: 'Stand a little apart, so it is clear who is who.' },
  { code: 'just_standing', kind: 'pose', hint: 'You are still standing normally. Copy the outline.' },
  { code: 'low_visibility', kind: 'framing', hint: 'I cannot see you clearly. Try more light, or step into the middle.' },
  { code: 'body_unclear', kind: 'framing', hint: 'I cannot see your arms or legs clearly. Try more light, or turn a little.' },
  { code: 'body_not_fully_visible', kind: 'framing', hint: 'Step back until your whole body is in the picture.' },
];

// A joint told first to bend and then to straighten starts counting again.
const hintKey = (h) => `${h.roleId || 'A'}:${h.joint}:${h.target > h.measured}`;

function mirrorJoint(j) {
  return j.replace(/^left/, '__L__').replace(/^right/, 'left').replace(/^__L__/, 'right');
}
function mirrorHint(hint) {
  if (!hint) return hint;
  return hint.replace(/\bleft\b/gi, '__L__').replace(/\bright\b/gi, 'left').replace(/\b__L__\b/gi, 'right');
}

// Joint → the canonical landmarks that must be visible to correct that joint.
function jointKeypoints(joint) {
  return {
    leftShoulder: ['leftShoulder', 'leftElbow', 'leftHip'],
    rightShoulder: ['rightShoulder', 'rightElbow', 'rightHip'],
    leftElbow: ['leftWrist', 'leftElbow', 'leftShoulder'],
    rightElbow: ['rightWrist', 'rightElbow', 'rightShoulder'],
    leftHip: ['leftKnee', 'leftHip', 'leftShoulder'],
    rightHip: ['rightKnee', 'rightHip', 'rightShoulder'],
    leftKnee: ['leftAnkle', 'leftKnee', 'leftHip'],
    rightKnee: ['rightAnkle', 'rightKnee', 'rightHip'],
    spine: ['leftHip', 'rightHip', 'leftShoulder', 'rightShoulder'],
    neck: ['nose', 'leftShoulder', 'rightShoulder'],
  }[joint] || [];
}
