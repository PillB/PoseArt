# Does the match score mean anything?

Three measurements, each with its limits. Numbers live in the run ledger, not here.

| Question | Command | What it can show | What it cannot show |
|---|---|---|---|
| Can the score tell the right pose from a wrong one? | `node soak/detector/run-identifiability.mjs` | An upper bound using the app's own rig as the "person". Half of the library was used for tuning, only the other half is reported. | Anything about cameras or real bodies. |
| Does a detector find the pose in a picture? | `run-detector.cjs`, then `evaluate-recognition.mjs` | Accuracy, calibration and errors per person on labelled images, with every fitted part learned from other people. | Real-photo accuracy: the public yoga set is computer-generated. |
| Are the landmarks in the right place? | Not measured yet | | Needs a photo set with hand-placed landmarks. |

`matchPose` returns a similarity, not a probability. Only show a probability that was
fitted on held-out people and whose calibration error is reported next to it.

Images and model files are never committed. `run-detector.cjs` records the model hash.
