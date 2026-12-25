# Rounds

One entry per task, newest first, with rounds R0 to R8 as described in [`agent.md`](../agent.md). A round that reaches a conclusion about behaviour names the test that would fail if the conclusion were wrong.

## 2026-12-25: Set up the review roles

Base: master `9a08330`. Nothing in `js/`, `index.html`, the pose data or the workflows was changed.

**R0 Retrospect.** Read the history, the six open issues, the earlier reports and the bug notes. Past failures that touch this task, each with its guard:

| Past failure | Guard |
|---|---|
| Reviews signed by the author | `review-roles.test.js`: the developer column may not hold D, V or A |
| A missing or unreadable review counted as a pass | `review-result.test.js`: empty, doubled, truncated, copied and off-card results are "not reviewed" |
| Checks loosened until they were green | `complexity-ceiling.test.js`: the ceiling is at most 10 and an inline comment cannot hide a function |
| Tests that only search the source for a string | the new tests run the parser and the linter; the mutation check below shows that the document tests fail when the document is broken |
| Known findings never tracked | `docs/process/FOLLOW_UPS.md`; no test, because a test cannot know what was not written down |

**R1 Plan.** Goal: a review process that says who decides, with checks that keep it honest. Done means: the documents exist, their tests run in `npm test`, the parser reads a real review, and every gap is listed. Constraints: no change to the app, no baseline for the lint, one policy file. The structure tests were written before the document and failed until it existed.

**R2 Research.** Sources are in section 1 and section 7 of `docs/process/REVIEW_ROLES.md` and in `docs/RESEARCH.md`. Six facts in the setup prompt were corrected against the sources: SR 11-7 has been replaced by SR 26-2; the "43% of verdicts flipped" figure is not in the cited paper; two clause numbers of the ICC/Esomar code had moved; GitHub now advises a workflow lockfile; EU AI Act dates changed; ASVS is at version 5. No test: these are statements about other people's texts.

**R3 Alternatives.** Two choices were compared by blind sessions with the order swapped (section 9 of the roles file). For the complexity limit, a baseline file would have made the lint green at once; the owner's rules forbid it. For the policy file, `AGENT.md` was rejected because it is the same file as `agent.md` on the owner's disk; `policy-files.test.js` fails when there is not exactly one.

**R4 Red team.** Seven decisions with five objections each, in section 10 of the roles file. Five critics then attacked the draft (section 9). Tests that came out of it: a veto next to an off-card run is kept, one output handed in three times is rejected, and a serious finding outside the scope blocks a clean approval. All three failed before the parser was fixed.

**R5 Implement.** The parser is plain logic without dependencies; its command line has its own test for the exit codes.

**R6 Validate.** Numbers are in the pull request. There is no mutation tool in this repository (F6), so the structure test was checked by hand-made breaks. Each break was made in the real document, the tests were run, and the document was restored from a backup and compared byte by byte:

| Break | Result | Message |
|---|---|---|
| A second decider at G6 | caught | `G6 Test quality: 2 deciders, need exactly 1` |
| A trigger path that does not exist | caught | `trigger path js/kamera.js matches no file` |
| SEC without an Escalation line | caught | `SEC: missing Escalation` |
| UXA gets a veto at G0b without a scope | caught | `G0b Problem and value evidence: UXA vetoes with no scope` |
| One red-team item removed from D3 | caught | `D3: 4 items, need 5` |

The restored document was identical each time.

**Trial reviewer runs.** Pending.

**R7 Future-proof.** What happens when things move: a renamed file makes its trigger path fail the test; Node older than 22 gives a clear error instead of an empty result; a second policy file fails the test; a new linter version that stops reporting complexity fails the ceiling test, because the function above the ceiling must be reported. Not covered: a reviewer model that changes silently (F1).

**R8 Report.** The pull request description. No test: it is a report.
