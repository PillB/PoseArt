import { describe, it, expect } from 'vitest';
import '../helpers/load-rig.js';
import { run } from '../../soak/detector/run-identifiability.mjs';
import { evaluate } from '../../soak/detector/evaluate-recognition.mjs';
import { MEDIAPIPE_TO_CANONICAL } from '../../js/solarize/detector-adapters.js';
import { library, rig } from '../helpers/load-rig.js';
import { imitation } from '../../soak/detector/identifiability.mjs';

describe('the match score still separates right from wrong poses', () => {
  it('passes every gate of the full evaluation', () => { expect(run().failures).toEqual([]); }, 60000);
});

describe('evaluation on labelled pictures', () => {
  const index = Object.fromEntries(Object.entries(MEDIAPIPE_TO_CANONICAL).map(([i, n]) => [n, Number(i)]));
  const row = (person, label, i, pose, extra) => {
    const lm = imitation(rig, library[pose], { cx: 0.45 + i * 0.02, height: 0.5 + i * 0.03 }), landmarks = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
    for (const [n, p] of Object.entries(lm)) landmarks[index[n]] = { x: p.x, y: p.y, visibility: 0.95 };
    return { image: `test/${label}/${person}_${label}${i}.jpg`, w: 100, h: 100, ms: 1, landmarks, ...extra };
  };
  const [P, Q] = ['prayer-kneeling', 'contrapposto'], people = ['ann', 'bob', 'cat', 'dan'];
  const rows = people.flatMap((who) => [0, 1, 2].flatMap((i) => [row(who, 'kneel', i, P), row(who, 'stand', i, Q)]));

  it('gets an easy set right, and an unread picture counts as a miss', () => {
    expect(evaluate(rows).accuracyOverImages).toBe(1);
    const broken = rows.map((r, i) => (i < 6 ? { image: r.image, error: 'crash' } : r));
    expect(evaluate(broken)).toMatchObject({ accuracyOverImages: 0.75, detectorErrors: 6, images: 24 });
  });
  it('never uses a person to judge themselves', () => {
    // Ann labels her two poses the other way round. Judged by others she is
    // always wrong; judged with her own examples she would look right.
    const swapped = rows.map((r) => (r.image.includes('ann') ? { ...r, image: r.image.includes('kneel') ? r.image.replaceAll('kneel', 'stand') : r.image.replaceAll('stand', 'kneel') } : r));
    const r = evaluate(swapped); expect(r.perPerson.ann).toBe(0);
  });
  it('a tie earns only its share of luck', () => {
    const same = rows.map((r) => ({ ...r, landmarks: rows[0].landmarks })); const r = evaluate(same);
    expect(r.tied).toBe(24); expect(r.accuracyOverImages).toBeCloseTo(0.5, 10);
  });
});
