// ============================================================
// PoseArt Solarize — Auto-Capture Gate (Solarize §16)
// ------------------------------------------------------------
// Auto-capture requires: real inference, eligible scene, correct
// person count, stable tracks, stable roles, sufficient confidence,
// satisfied contacts, sustained alignment. Shows which gate blocks.
// Simulation can NEVER increment real capture progress.
// ============================================================

const DEFAULTS = {
  holdMs: 1200,                 // sustained alignment required
  scoreThreshold: 0.82,
  confidenceThreshold: 0.6,
  recentTrackSwitchBlockMs: 800,
  staleInferenceMs: 500,        // a frame older than this is stale
  contactInstabilityBlockFrames: 3,
  rearmMarginScore: 0.1,        // after a photo, the score must drop by this much...
  rearmMs: 1000,                // ...for this long before the next photo
};

export class AutoCaptureGate {
  constructor(opts = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.reset();
  }

  reset() {
    this.holdMs = 0; this.lastCaptureAt = 0;
    this.lastTrackSwitchAt = -Infinity;   // no false block before a real switch occurs
    this.contactUnstableFrames = 0; this.lastBlockReason = 'not_started';
    this.rearm();
  }

  // Allow the next photo without leaving the pose first (for a Retake button).
  rearm() { this.capturedScore = null; this.awayMs = 0; }

  // notify a role/track switch happened this frame
  notifyTrackSwitch(ts) { this.lastTrackSwitchAt = ts; this.holdMs = 0; }

  notifyContactInstability() { this.contactUnstableFrames++; }
  notifyContactStable() { this.contactUnstableFrames = 0; }

  // One photo per time the pose is reached: holding still must not take one
  // every 1.2 s. "Left the pose" means nobody there, something blocking, or a
  // clearly lower score, for a while: one bad frame is not leaving.
  _updateRearm(inPose, score, dtMs) {
    if (this.capturedScore === null) return;
    const leftBelow = Math.min(this.opts.scoreThreshold, this.capturedScore - this.opts.rearmMarginScore);
    this.awayMs = inPose && score >= leftBelow ? 0 : this.awayMs + (dtMs || 33);
    if (this.awayMs >= this.opts.rearmMs) this.rearm();
  }

  _block(reason) { this.holdMs = 0; this.lastBlockReason = reason; return { capture: false, reason, holdMs: 0 }; }

  // Why the picture itself cannot be judged, or null.
  _unusable({ alignment, profile, dtMs, personCount, requiredCount }) {
    if (!profile || !profile.realModel) return 'simulation_mode';
    if (!alignment || !alignment.inferredFromRealModel) return 'not_real_inference';
    if ((dtMs ?? 0) > this.opts.staleInferenceMs) return 'stale_inference';
    if (personCount != null && requiredCount != null && personCount !== requiredCount) return personCount < requiredCount ? 'missing_person' : 'wrong_person_count';
    return (alignment.blockingReasons && alignment.blockingReasons[0]) || null;
  }

  // Why a judged picture is not (yet) worth a photo, or null.
  _notYet({ alignment, frameTs, contactsSatisfied }) {
    if (this.capturedScore !== null) return 'already_captured';
    if (alignment.overallScore / 100 < this.opts.scoreThreshold) return 'score_below_threshold';
    if (alignment.confidence < this.opts.confidenceThreshold) return 'confidence_below_threshold';
    if (frameTs - this.lastTrackSwitchAt < this.opts.recentTrackSwitchBlockMs) return 'recent_track_switch';
    if (this.contactUnstableFrames >= this.opts.contactInstabilityBlockFrames) return 'contact_instability';
    return contactsSatisfied === false ? 'unsatisfied_contact' : null;
  }

  // dtMs: ms since previous frame. frameTs: timestamp of current frame.
  evaluate(input) {
    const { alignment, frameTs, dtMs } = input, unusable = this._unusable(input), score = alignment ? alignment.overallScore / 100 : 0;
    this._updateRearm(!unusable, score, dtMs);
    const reason = unusable || this._notYet(input);
    if (reason) return this._block(reason);

    // Hold accumulation
    this.holdMs += dtMs || 33;
    this.lastBlockReason = null;
    if (this.holdMs >= this.opts.holdMs) {
      this.holdMs = 0;
      this.lastCaptureAt = frameTs;
      this.capturedScore = score;
      return { capture: true, reason: null, holdMs: this.opts.holdMs };
    }
    return { capture: false, reason: 'sustaining', holdMs: this.holdMs, holdRequired: this.opts.holdMs };
  }
}
