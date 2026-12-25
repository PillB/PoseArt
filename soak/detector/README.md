# Does the match score mean anything?

Three questions, measured separately, each with its limits.

| Question | Command | What it can show | What it cannot show |
|---|---|---|---|
| Can the score tell the right pose from a wrong one? | `node soak/detector/run-identifiability.mjs` | An upper bound: the "person" is the app's own figure with errors added. Weights were chosen on half of the poses (`tune.mjs`); only the other half is reported. | Anything about cameras, detectors or real bodies. |
| Does a detector see which pose a person is in? | `run-detector.cjs`, then `evaluate-recognition.mjs` | Accuracy, calibration and errors for each person on labelled pictures. Everything fitted for a person comes from other people. | Real-photo accuracy (the public yoga set is computer-generated), or how often someone copying the app's figure passes: the targets here are other people's landmarks. |
| Are the landmarks in the right place? | Not measured | | Needs photos with hand-placed landmarks. |

## Results, 25 December 2026

Match score, 60 poses the weights were not chosen on, portrait phone picture. Each joint is
off by 8 degrees (standard deviation), the camera by up to 15 degrees sideways and 10 up or down.
Brackets are 95% intervals. The pass mark is 82.

| Measure | Result |
|---|---|
| Exact copy, any picture shape, front or rear camera | scores 100 |
| Right pose passes | 82% [70, 89] |
| A wrong pose passes | 2.3% [1, 3]; from the same category 9% [5, 14] |
| At least one of the 356 wrong poses passes | 53% [41, 65] |
| Right pose passes when joints are off by 4 / 8 / 12 / 16 degrees | 93 / 83 / 60 / 37% |
| Right pose passes, person built differently and close to the camera | 63% [55, 69] |
| Someone just standing passes | 22% of poses [18, 26] |
| Right pose with one limb clearly wrong passes | 24% [21, 28] |
| Legs out of the picture passes | 0% |

Detector plus matcher, 1,495 computer-generated pictures, 5 yoga poses, 6 people, chance 20%.
The interval treats the person as the unit, so it is wide: there are only six.

| Model | Right pose | Calibration error after fitting | Milliseconds per picture (cloud CPU) |
|---|---|---|---|
| The app's current stand-in | 16% [8, 24] | | |
| MediaPipe Lite | 83% [69, 98] | 0.036 | 100 |
| MediaPipe Full | 88% [80, 96] | 0.037 | 138 |
| MediaPipe Heavy | 82% [68, 96] | 0.050 | 454 |

The intervals of the three models overlap. This set does not show that one is better.

At the pass mark of 82, only 35 to 40% of pictures of the right yoga pose pass when compared with
other people in that pose (warrior: 6% or less), and under 1% of wrong ones. Two people in
"warrior" can look quite different, so this is not the pass rate for copying a figure, but it is a
warning that the mark may prove too strict with a real camera.

## Known gaps

- One person only. In scenes for two, `role-assignment.js` still decides who is who with its
  own simplified figure, and 27 of 30 couple scenes stay blocked there.
- `rootRotation` in the pose data is ignored, as it is by the figure the app draws.
- `matchPose` returns a similarity, not a probability. Show a probability only if it was fitted
  on held-out people, with its calibration error next to it.

Pictures and model files are never committed. `run-detector.cjs` records the hash of the model.
