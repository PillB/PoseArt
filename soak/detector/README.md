# Does the match score mean anything?

Three questions, measured separately, each with its limits.

| Question | Command | What it can show | What it cannot show |
|---|---|---|---|
| Can the score tell the right pose from a wrong one? | `node soak/detector/run-identifiability.mjs` | An upper bound: the "person" is the app's own figure with errors added. Weights were chosen on half of the poses (`tune.mjs`); only the other half is reported. | Anything about cameras, detectors or real bodies. |
| Does a detector see which pose a person is in? | `run-detector.cjs`, then `evaluate-recognition.mjs` | Accuracy, calibration and errors for each person on labelled pictures. Everything fitted for a person comes from other people. | Real-photo accuracy (the public yoga set is computer-generated), or how often someone copying the app's figure passes: the targets here are other people's landmarks. |
| Are the landmarks in the right place? | Not measured | | Needs photos with hand-placed landmarks. |

## Results, 25 December 2026

### Match score, with an imitation person

The person is the app's own figure with errors: every joint is off by 8 degrees (standard
deviation), the camera by up to 15 degrees sideways and 10 up or down, on a portrait phone
picture. "Passes" means what the app does: a score of 82 or more and nothing that blocks the
photo. Brackets are 95% intervals. `run-identifiability.mjs` fails when a number gets worse
than its gate.

| Measure | Poses | Result |
|---|---|---|
| Exact copy passes, three picture shapes, front and rear camera | 72 each | 100% |
| Right pose passes | 60 | 78% [66, 87] |
| A wrong pose passes | 60 people against 356 poses | 2.2% [1, 3]; from the same category 8% [4, 12] |
| At least one of the 356 wrong poses passes | 60 | 53% [41, 65] |
| Right pose passes when joints are off by 4 / 8 / 12 / 16 degrees | 179 | 93 / 75 / 47 / 31% |
| Right pose passes, person built differently and close to the camera | 179 | 67% [59, 73] |
| Someone just standing passes | 357 | 0% [0, 1] |
| Feet, whole legs or arms hidden passes | 357 | 0% [0, 1] |
| One leg hidden passes | 357 | 99%, allowed on purpose: see below |

Right pose, one limb clearly wrong, and the error can be seen from the camera:

| Wrong limb | Turned by | Still passes |
|---|---|---|
| Shoulder | 50 degrees | 7% [5, 11] |
| Hip | 45 degrees | 34% [27, 43] |
| Elbow | 70 degrees | 41% [30, 54] |
| Knee | 60 degrees | 45% [34, 56] |

So a wrong elbow or knee passes in more than one pose in three. The score is a guide to the
whole pose, not a check of every limb. Lying poses are the hardest to pass for a person close to the
camera: 15% [7, 31] of 33.

### Detector plus matcher, on pictures

1,495 computer-generated pictures, 5 yoga poses, 6 people, chance 20%. The interval treats the
person as the unit, so it is wide: there are only six. Brier score: lower is better, and always
answering "one in five" gets 0.160.

| Model | Right pose | Brier score after fitting | Calibration error, all pictures | Same, per person: mean, worst | Milliseconds per picture (cloud CPU) |
|---|---|---|---|---|---|
| The app's current stand-in | 16% [8, 24] | 0.160 | none worth reading | | |
| MediaPipe Lite | 83% [68, 97] | 0.095 | 0.028 | 0.08, 0.11 | 100 |
| MediaPipe Full | 88% [80, 96] | 0.089 | 0.039 | 0.08, 0.13 | 138 |
| MediaPipe Heavy | 82% [67, 96] | 0.099 | 0.044 | 0.09, 0.13 | 454 |

A calibration error alone proves little: the stand-in gets 0.001 because it always gives the same
answer, which is right one time in five. Differences between models, person by person: Full minus Lite 5 points [-3, 13], Full minus
Heavy 6 [-1, 14], Lite minus Heavy 1 [-3, 5]. This set does not show that one is better.

At the pass mark, 38 to 43% of pictures of the right yoga pose pass when compared with other
people in that pose, and under 1% of wrong ones. Cobra (6 to 10%) and warrior (0 to 7%) almost
never pass. Our guess, not tested: people in "warrior" differ more from each other than from the
figure. This is not the pass rate for copying a figure, but it is a warning that the mark may
prove too strict with a real camera.

The nose no longer counts as a possible worst limb. That was decided after seeing these
pictures, where it lifted cobra from 2-5% to 6-10%, so that gain is not independent proof.

### Why one hidden leg is allowed

On these pictures MediaPipe Full was unsure of a knee or ankle in 37% of all pictures: 82% of
"dog", 38% of "cobra", 35% of "warrior", about 15% of the rest. Asking for every leg would block
people whose whole body is in the picture. The app asks for one ankle, and one elbow or wrist.
Even that blocks 10% of these whole-body pictures, and 28% of "dog".

## Known gaps

- One person only. In scenes for two, `role-assignment.js` still decides who is who with its
  own simplified figure. How often that blocks a real couple has not been measured.
- `rootRotation` in the pose data is ignored, as it is by the figure the app draws.
- `matchPose` returns a similarity, not a probability. Show a probability only if it was fitted
  on held-out people, with its calibration error next to it.

Pictures and model files are never committed. `run-detector.cjs` records the hash of the model.
