// Each test here fails for a fault that the earlier tests let through. The faults
// were planted one at a time by a separate reviewer.
import { it, expect } from 'vitest';
import { library, rig } from '../helpers/load-rig.js';
import { imitation, buildScene } from '../../soak/detector/identifiability.mjs';
import { SolarizeEngine } from '../../js/solarize/engine.js';
import { ModelActivationManager, ACTIVATION_STATE } from '../../js/solarize/model-activation.js';
import { MOVENET_INDEX } from '../../js/solarize/detector-adapters.js';
import { PROFILES } from '../../js/solarize/runtime-profiles.js';
import { clusterBootstrapCI, mulberry32 } from '../../soak/lib/stats.mjs';
const ID = 'scurve-stand';
it('fallback after a failed load is not called real', async () => {
  const m = await new ModelActivationManager({ useWorker: false }).activate({ modelId: 'movenet-singlepose-lightning' });
  expect(m.state).toBe(ACTIVATION_STATE.FALLBACK); expect(m.isStandIn).toBe(true);
  const e = new SolarizeEngine({ profile: PROFILES.RGB_COMPATIBLE, model: m, mirror: false }); e.setScene(buildScene(ID, library[ID]));
  const lm = imitation(rig, library[ID], { yaw: 20 });
  const r = await e.processFrame({ width: 640, height: 640, timestamp: 33, descriptor: { persons: [{ keypoints: MOVENET_INDEX.map((n) => [lm[n].x, lm[n].y, 0.95]) }] } });
  expect(e.profile.realModel).toBe(false); expect(r.detectedPersons).toHaveLength(1);
});
it('quantiles are taken over the resamples that gave a number', () => {
  const xs = Array.from({ length: 100 }, (_, i) => ({ v: i % 2, i })), f = (o) => (Math.floor(o[0].i / 2) % 2 ? NaN : o.reduce((s, q) => s + q.v, 0) / o.length);
  const c = clusterBootstrapCI(xs, (o) => o.i, f, mulberry32(4), { reps: 4000 }); expect((c.hi - 0.5) / 0.05).toBeLessThan(2.3); expect((c.hi - 0.5) / 0.05).toBeGreaterThan(1.7);
});
