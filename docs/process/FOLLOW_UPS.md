# Follow-ups from the review-roles setup

Open work that this setup found and did not do. "Needs the owner" means a decision or access that only the owner has.

| No. | Task | Why | Needs the owner |
|---|---|---|---|
| F1 | Build a private set of at least 20 planted defects per deciding or vetoing role and 10 clean controls, and run each role on it | nobody has measured how many real defects these reviewers find | where to keep it, since this repository is public |
| F2 | **First.** Run `npm test`, `npm run lint:compare`, `npm run lint:py` and `npm run test:py` in CI on each pull request, from the installs named in `agent.md`, with the tools, tests and settings of the live commit as well as the new ones | today only the pose evidence check runs, and the deploy runs no test (T11) | approval, because it touches the workflows |
| F3 | Add yourself as required reviewer on the `github-pages` [environment](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) (free for public repositories, no code change), or publish from a release tag; add a ruleset for `master` | a merge is a release today (T3), and GitHub does not enforce these gates yet | repository settings |
| F4 | `chore(lint)`: split the functions listed below (T5) | the ceiling is 10 and 135 functions exceed it | yes for `js/solarize/` and `js/pose-skeleton-3d.js`, because the pose photo check blocks every change there |
| F5 | Fix the 32 remaining Ruff findings in `scripts/` (T6): 14 missing executable bits, 6 broad or bare `except`, 5 unclosed files, 4 subprocess calls that ignore failure, 2 unused variables, 1 repeated `startswith` | they can change what a script does, so they need a test first | no |
| F6 | Choose a mutation-testing tool for JavaScript, such as Stryker, and a threshold | several tests only search the source for a string | no |
| F7 | Add linters for HTML, inline handlers, SQL and TypeScript (T6) | no tool reads them | no |
| F8 | Ask counsel about every row of the table in section 0, whatever its status, and decide on a privacy notice, terms and an age statement | an AI reviewer cannot close a legal question | yes |
| F9 | Name a qualified human reviewer for pose safety | an AI reviewer never signs off a pose as safe | yes |
| F10 | Run a first usability round with at least five real users, and two or three discovery interviews | there is no evidence from PoseArt's own users | yes |
| F11 | Add `SECURITY.md`, private vulnerability reporting and dependency alerts | people who find a weakness need a private place to report it | repository settings |
| F12 | **Early.** Label the marketplace data, prices and ratings as samples, or remove them | sample data should say so (G4b) | no |
| F13 | Keep a log of repeated reviewer runs and their disagreements in `docs/reviews/` | more than one in five over a month means the prompt is unclear | no |
| F14 | Decide what happens to poses whose text belongs to another pose (issues 28 and 31): allow a repair commit, hide them, or wait for photos | wrong movement text is live, and the photo check blocks the repair (T14) | yes |
| F15 | Sort the 745 poses by risk with the five safety questions and the difficulty definitions of G5a | no pose record has a field for a caution, a support or who should avoid it | no |
| F16 | Keep a private note with the steps for G10 when an account, a token or a session may be in someone else's hands | going back to an old commit is not enough in that case | yes |
| F17 | Offer one "delete everything" control for photos, sessions and settings | the data has no expiry, and today photos and custom poses are deleted one by one (photos also by selection), favourites can be switched off, and the rest cannot be deleted in the app | no |
| F18 | **Early.** Compare every privacy sentence in the app with what the code does, correct the ones that no longer fit, and say at the login what it does not protect. Check at the same time that stored usage data follows the user's choice | PRL's veto at G4 covers new wording only, and some of the old wording is known to need a correction | no |
| F19 | Serve the fonts from the site itself | each visit now asks Google's font server for a file, which sends it the visitor's IP address | no |
| F20 | Review the publishing workflow and its third-party actions against SEC's bug bar item 4 | the bar applies to new changes; what already exists was not measured against it here | yes, because it touches the workflows |
| F21 | Write one page that lists what is stored, where, how long, who receives it and how to delete it, with a test that compares it with the storage keys and hosts in the code | it would let PRL be called by what a change does, not only by which file it touches | no |
| F22 | Remove or label every score that does not come from a measurement, first the fixed "92% aligned" on the review screen (section 0, item 5) | an invented score is false feedback about someone's body | no |

## Functions over the complexity ceiling

Measured on master commit `9a08330` with the lint rules of this change (`npm run lint`): 135 functions in 57 files (complexity in brackets, a line number where the function has no name). Python has none. `npm run lint` prints the current list.

| File | Count | Functions |
|---|---|---|
| `js/app.js` | 21 | line 1937 (33); line 213 (26); line 1363 (22); line 2139 (20); line 2201 (18); line 2435 (16); line 541 (14); line 1405 (14); line 1573 (14); `loadSessionStats` (14); line 2751 (14); `galleryItemMarkup` (13); line 1280 (13); line 2833 (13); line 141 (12); `updateSessionSetupUI` (12); line 1192 (12); `renderPoseFigureSVG` (12); `personalizeHome` (12); `isCaptureRealInference` (11); line 2326 (11) |
| `js/camera.js` | 14 | `captureImage` (36); `_drawGhostOverlay` (35); `_renderSolarizeStatus` (30); `_updateSolarizeHUD` (22); `_drawSkeletonOverlay` (22); `_processFrameSolarize` (21); `_generateGhostKPs` (18); `_renderModelStatus` (17); `_computeAlignment` (15); `_updateHUD` (15); line 376 (14); `setOverlayMode` (14); `_initSolarize` (12); `_jointToHint` (12) |
| `js/pose-skeleton-3d.js` | 14 | `buildPose` (40); `computeFit` (30); `drawAccessory` (27); `drawJoint` (26); `drawBezierLimbs` (24); `renderAvatarFrame` (21); `renderGhostFrame` (20); `drawRibbonTorso` (19); `drawJointBlends` (17); `renderGhostOutlineInternal` (15); `tick` (13); `drawBone` (12); `drawLineOfAction` (11); `drawNeckAvatar` (11) |
| `js/solarize/pose-dossiers.js` | 7 | `buildDossier` (32); `assessBalance` (24); `deriveSupportClass` (21); `reviewContacts` (19); `reviewAnatomy` (14); `reviewPhotography` (12); `buildAllCoupleDossiers` (11) |
| `js/solarize/canonical-schema.js` | 6 | `makePoseScene` (17); `validatePoseScene` (16); `makeObservedPerson` (15); `makeTargetPerson` (12); `makeAlignmentResult` (12); `validateObservedPerson` (11) |
| `js/solarize/pose-scorer.js` | 5 | `score` (67); `_relationalScore` (24); `buildTargetLandmarks` (14); `_personSimilarity` (12); `groundSupport` (11) |
| `js/solarize/detector-adapters.js` | 4 | `adaptOnnxCoco` (18); `detectQualityFlags` (14); `adaptMoveNet` (11); `adaptMediaPipePose` (11) |
| `audit_harness/avatar-ghost-red-tests.cjs` | 3 | line 124 (73); line 37 (27); `pixelBbox` (11) |
| `audit_harness/avatar-ghost-red-tests.js` | 3 | line 124 (73); line 37 (27); `pixelBbox` (11) |
| `js/solarize/role-assignment.js` | 3 | `assign` (25); `_targetLandmarks` (15); `roleCost` (12) |
| `audit_harness/avatar-ghost-capture.js` | 2 | line 93 (29); line 292 (14) |
| `audit_harness/geometry-sweep.js` | 2 | `checkClaim` (72); `expectedClaims` (39) |
| `audit_harness/normalized-inventory.js` | 2 | `postureFamily` (34); `supportClass` (15) |
| `js/solarize/bone-constraints.js` | 2 | `gate` (13); `constrain` (11) |
| `js/solarize/model-activation.js` | 2 | `activate` (18); `detect` (12) |
| `js/solarize/pose-model-runtime.js` | 2 | `detect` (12); `detect` (11) |
| `scripts/joint_validator.js` | 2 | `checkSignErrors` (25); `checkTooSubtle` (18) |
| `scripts/verify_v19.js` | 2 | line 5 (25); line 95 (11) |
| `audit_harness/avatar-ghost-full-smoke.cjs` | 1 | line 10 (12) |
| `audit_harness/avatar-ghost-full-smoke.js` | 1 | line 10 (12) |
| `audit_harness/fix-globaltilt-signs.js` | 1 | `flipGlobalTiltInText` (22) |
| `audit_harness/fix-hipabduct-signs.js` | 1 | `flipHipAbductInText` (22) |
| `audit_harness/fix-left-leg-standing.js` | 1 | `flipValueInText` (22) |
| `audit_harness/fix-shoulderfwd-signs.js` | 1 | `flipShoulderFwdInText` (22) |
| `audit_harness/fix-spine-signs.js` | 1 | `flipSpineInText` (22) |
| `audit_harness/fix-torso-twist.js` | 1 | `addGlobalTwistToJoints` (14) |
| `audit_harness/full-catalogue-e2e.cjs` | 1 | line 21 (19) |
| `audit_harness/integrate-patches.js` | 1 | `validateSignAwareness` (19) |
| `audit_harness/pose-consistency-fixer.js` | 1 | `fix` (11) |
| `audit_harness/pr-v4-overshoot-audit.js` | 1 | `classifyArmIntent` (13) |
| `audit_harness/smoke-soft-sit.js` | 1 | line 15 (13) |
| `js/solarize-dossier-panel.js` | 1 | `render` (20) |
| `js/solarize-prop-editor.js` | 1 | `updateContact` (11) |
| `js/solarize/auto-capture.js` | 1 | `evaluate` (20) |
| `js/solarize/camera-source.js` | 1 | `start` (11) |
| `js/solarize/coaching.js` | 1 | `decide` (26) |
| `js/solarize/couple-pose-migration.js` | 1 | `deriveContacts` (13) |
| `js/solarize/engine.js` | 1 | `processDetection` (35) |
| `js/solarize/frame-person-detector.js` | 1 | `detect` (21) |
| `js/solarize/frame-pose-heuristic.js` | 1 | `detect` (25) |
| `js/solarize/person-tracker.js` | 1 | `hungarianSquare` (12) |
| `js/solarize/pose-worker-service.js` | 1 | `_onMessage` (14) |
| `js/solarize/props.js` | 1 | `propSurfacePoint` (19) |
| `scripts/app_js_current.js` | 1 | line 564 (11) |
| `scripts/build-manifest.js` | 1 | `readModelRegistryKeys` (12) |
| `scripts/build-pose-atlas.js` | 1 | line 58 (18) |
| `scripts/fix_hipAbduct_signs.js` | 1 | `findJointsLine` (12) |
| `scripts/test_phase2_evidence.js` | 1 | line 6 (22) |
| `scripts/verify_camera_v22.js` | 1 | line 4 (12) |
| `scripts/verify_marketplace_v23.js` | 1 | line 4 (12) |
| `scripts/verify_pose_editor.js` | 1 | line 8 (15) |
| `scripts/verify_responsive_layout.js` | 1 | line 44 (16) |
| `scripts/verify_tour.js` | 1 | line 4 (16) |
| `scripts/verify_v11_browser.js` | 1 | line 5 (13) |
| `scripts/verify-build-id.js` | 1 | `main` (11) |
| `scripts/vibe_audit.js` | 1 | line 28 (45) |
| `scripts/vibe_edge_audit.js` | 1 | line 17 (21) |
