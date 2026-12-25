# Rounds

One entry per task, newest first, with rounds R0 to R8 as described in [`agent.md`](../agent.md). A round that reaches a conclusion about behaviour names the test that would fail if the conclusion were wrong.

## 2026-12-25: Set up the review roles

Base: master `9a08330`. Nothing in `js/`, `index.html`, the pose data or the workflows was changed.

**R0 Retrospect.** Read the history, the six open issues, the earlier reports and the bug notes. Past failures that touch this task, each with its guard:

| Past failure | Guard |
|---|---|
| Reviews signed by the author | `review-roles.test.js`: the developer column may not hold D, V or A |
| A missing or unreadable review counted as a pass | `review-result.test.js`: empty, doubled, truncated, copied and off-card results are "not reviewed" |
| Checks loosened until they were green | `complexity-ceiling.test.js`: the ceiling is at most 10, and an inline comment, an ignored file, a weaker rule or a weaker command is noticed; `lint-compare.test.js`: a looser limit or a hidden file in the new commit does not help |
| Tests that only search the source for a string | the new tests run the parser and the linter; the mutation check below shows that the document tests fail when the document is broken |
| Known findings never tracked | `docs/process/FOLLOW_UPS.md`; no test, because a test cannot know what was not written down |

**R1 Plan.** Goal: a review process that says who decides, with checks that keep it honest. Done means: the documents exist, their tests run in `npm test`, the parser reads a real review, and every gap is listed. Constraints: no change to the app, no baseline for the lint, one policy file. The structure tests were written before the document and failed until it existed.

**R2 Research.** Sources are in section 1 and section 7 of `docs/process/REVIEW_ROLES.md` and in `docs/RESEARCH.md`. Six facts in the setup prompt were corrected against the sources: SR 11-7 has been replaced by SR 26-2; the "43% of verdicts flipped" figure is not in the cited paper; two clause numbers of the ICC/Esomar code had moved; GitHub now advises a workflow lockfile; EU AI Act dates changed; ASVS is at version 5. No test: these are statements about other people's texts.

**R3 Alternatives.** Two choices were compared by blind sessions with the order swapped (section 9 of the roles file). For the complexity limit, a baseline file would have made the lint green at once; the owner's rules forbid it. For the policy file, `AGENT.md` was rejected because it is the same file as `agent.md` on the owner's disk; `policy-files.test.js` fails when there is not exactly one.

**R4 Red team.** Eight decisions with five objections each, in section 10 of the roles file. Five critics then attacked the draft (section 9). Tests that came out of it: a veto next to an off-card run is kept, one output handed in three times is rejected, and a serious finding outside the scope blocks a clean approval. All three failed before the parser was fixed. The trial reviews below added D8 and the tests listed there.

**R5 Implement.** The parser is plain logic without dependencies; its command line has its own test for the exit codes. `lint-compare.mjs` keeps the comparison apart from git and ESLint, and is tested on a small repository made for the test.

**R6 Validate.** Numbers are in the pull request. There is no mutation tool in this repository (F6), so the structure test was checked by hand-made breaks. Each break was made in the real document, the tests were run, and the document was restored from a backup and compared byte by byte:

| Break | Result | Message |
|---|---|---|
| A second decider at G6 | caught | `G6 Test quality: 2 deciders, need exactly 1` |
| A trigger path that does not exist | caught | `trigger path js/kamera.js matches no file` |
| SEC without an Escalation line | caught | `SEC: missing Escalation` |
| UXA gets a veto at G0b without a scope | caught | `G0b Problem and value evidence: UXA vetoes with no scope` |
| One red-team item removed from D3 | caught | `D3: 4 items, need 5` |

The restored document was identical each time. The check was repeated with the same result after each round of the trial.

The parser, the lint comparison and the lint settings were broken by hand in 84 ways (a rule removed, a limit changed, an exit code swapped, a file excluded), and the tests fail for each of them. Three that went unnoticed at first got a test. The QRE session of the second round planted about 120 breaks of its own, and most of those that no test noticed are among the 84. The author chose the breaks, so this is not a mutation score.

**Trial reviewer runs.** The process was tried on its own first version, commit `925cde2`, with reviewer prompt 1.1. Because `master` has no policy yet, the reviewers read the rules from the change itself, this once.

| Role | Gates | Level | Runs | Parsed result | Outcome |
|---|---|---|---|---|---|
| ADV | G1, G2 | A, D | 3 | VETO, VETO, VETO | verify the veto |
| SEC | G1, G3b, G8 | V, D, V | 3 | VETO, VETO, APPROVE WITH CHANGES | verify the veto |
| QRE | G3b, G6 | A, D | 1 | VETO | verify the veto |
| PRL | G1 | V | 1 | APPROVE WITH CHANGES | changes first |
| ARC | G1 | D | 1 | APPROVE WITH CHANGES | changes first |

All nine blocks could be read at the first attempt. Each run was a fresh session with a read-only copy, a budget of 40 turns and the file list in its card; the order of the files varied between the runs of one role. The full cards for ADV and QRE are in `tests/fixtures/reviews/`, the log of all reviews is [`docs/reviews/`](reviews/README.md), and section 9 of the roles file lists what was found and what changed. A stricter rule that the author then added to the parser rejected the real QRE result by mistake; the recorded fixture caught it.

The second round reviewed commit `7414fc5`, the version with those changes, with reviewer prompt 1.2 and the same settings:

| Role | Gates | Level | Runs | Parsed result | Outcome |
|---|---|---|---|---|---|
| ADV | G1, G2 | A, D | 3 | VETO, VETO, VETO | verify the veto |
| SEC | G1, G3b, G8 | V, D, V | 3 | APPROVE WITH CHANGES, APPROVE WITH CHANGES, VETO | verify the veto |
| ARC | G1 | D | 3 | APPROVE WITH CHANGES, APPROVE WITH CHANGES, VETO | verify the veto |
| PRL | G1 | V | 3 | APPROVE WITH CHANGES, three times | changes first |
| QRE | G3b, G6 | A, D | 1 | APPROVE WITH CHANGES | changes first |

All thirteen blocks could be read at the first attempt.

**Architect review.** The session that plans the production work read `agent.md`, the trade-offs, the follow-ups and sections 3 to 6, and sent six findings. All six were applied: the pull request is the unit that opens gates, a role looks only at what the change alters, round entries link to a ledger instead of repeating it, the caution rule of G5a covers the poses that a change touches, new `js/pose-*.js` files and scripts that a workflow runs have trigger rows, and the install line covers both lockfiles. Sections 0 to 2 and 7 to 10 were not part of that review.

The parser and `lint-compare.mjs` changed after the second round, each change with a test that failed first; section 9 of the roles file lists them, and the review log has the closing check.

**R7 Future-proof.** What happens when things move: a renamed file makes its trigger path fail the test; Node older than 22 gives a clear error instead of an empty result; a second policy file fails the test; a new linter version that stops reporting complexity fails the ceiling test, because the function above the ceiling must be reported; another Ruff version refuses to run, because `pyproject.toml` names the one in `requirements-dev.txt`. Not covered: a reviewer model that changes silently (F1).

**R8 Report.** The pull request description. No test: it is a report.
