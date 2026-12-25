# Review log

One row per review: a role, a commit, and all runs that were started with the same run card. The rules are in [section 7 of the review roles](../process/REVIEW_ROLES.md). Reviewers do not read this folder.

Raw outputs are kept with the test data when a test reads them. A review that found something live is listed here by category only, and its raw output stays with the owner until the fix is live. The model name is kept in the private run log.

## Reviews

| Date | Role | Gates | Commit | Prompt | Verdicts of the runs | Outcome | Findings | Raw output |
|---|---|---|---|---|---|---|---|---|
| 2026-12-25 | ADV | G1, G2 | `925cde2` | 1.1 | VETO, VETO, VETO | VERIFY VETO | 30 | [1](../../tests/fixtures/reviews/adv-round-1-run-1.txt), [2](../../tests/fixtures/reviews/adv-round-1-run-2.txt), [3](../../tests/fixtures/reviews/adv-round-1-run-3.txt) |
| 2026-12-25 | SEC | G1, G3b, G8 | `925cde2` | 1.1 | VETO, VETO, APPROVE WITH CHANGES | VERIFY VETO | 29; one live weakness: supply chain | with the owner |
| 2026-12-25 | QRE | G3b, G6 | `925cde2` | 1.1 | VETO | VERIFY VETO | 10 | [1](../../tests/fixtures/reviews/qre-round-1.txt) |
| 2026-12-25 | PRL | G1 | `925cde2` | 1.1 | APPROVE WITH CHANGES | APPROVE WITH CHANGES | 7; one live weakness: privacy wording | with the owner |
| 2026-12-25 | ARC | G1 | `925cde2` | 1.1 | APPROVE WITH CHANGES | APPROVE WITH CHANGES | 12; one live weakness: privacy wording | with the owner |

**Checking the vetoes.** Section 7 asks for a fresh session here. The session that wrote the change did it instead, by turning each finding behind a veto into a test that failed before the fix: the unreadable lines, the linked folder, the short commit number, the comment that hides a Python function, the unguarded files and the missing trigger rows. Every veto stood and no finding was refuted.

## Agreement between repeated runs

| Date | Role | Runs | Same verdict | What was unclear | Change |
|---|---|---|---|---|---|
| 2026-12-25 | ADV | 3 | yes | | |
| 2026-12-25 | SEC | 3 | no, 2 to 1 | whether a decider whose bar is not met must veto when the fix is small | prompt 1.2 says it must |

One disagreement in two repeated reviews is above the limit of one in five, so the prompt was changed and not the number of runs. No role is calibrated yet (F1).
