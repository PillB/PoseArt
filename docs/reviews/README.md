# Review log

One row per review: a role, a commit, and all runs that were started with the same run card. The rules are in [section 7 of the review roles](../process/REVIEW_ROLES.md). Reviewers do not read this folder.

Raw outputs are kept with the test data when a test reads them. A review that found something live is listed here by category only, and its raw output stays with the owner until the fix is live. The model name is kept in the private run log.

## Reviews

| Date | Role | Gates | Commit | Prompt | Verdicts of the runs | Outcome | Findings | Raw output |
|---|---|---|---|---|---|---|---|---|
| 2026-12-25 | ADV | G1, G2 | `925cde2` | 1.1 | VETO, VETO, VETO | VERIFY VETO | 30 | [1](../../tests/fixtures/reviews/adv-round-1-run-1.txt), [2](../../tests/fixtures/reviews/adv-round-1-run-2.txt), [3](../../tests/fixtures/reviews/adv-round-1-run-3.txt) |
| 2026-12-25 | SEC | G1, G3b, G8 | `925cde2` | 1.1 | VETO, VETO, APPROVE WITH CHANGES | VERIFY VETO | 29; live weaknesses: supply chain, and the controls on the way to the public site | with the owner |
| 2026-12-25 | QRE | G3b, G6 | `925cde2` | 1.1 | VETO | VERIFY VETO | 10 | [1](../../tests/fixtures/reviews/qre-round-1.txt) |
| 2026-12-25 | PRL | G1 | `925cde2` | 1.1 | APPROVE WITH CHANGES | APPROVE WITH CHANGES | 7; one live weakness: privacy wording | with the owner |
| 2026-12-25 | ARC | G1 | `925cde2` | 1.1 | APPROVE WITH CHANGES | APPROVE WITH CHANGES | 12; one live weakness: privacy wording | with the owner |
| 2026-12-25 | ADV | G1, G2 | `7414fc5` | 1.2 | VETO, VETO, VETO | VERIFY VETO | 23 | with the owner |
| 2026-12-25 | SEC | G1, G3b, G8 | `7414fc5` | 1.2 | APPROVE WITH CHANGES, APPROVE WITH CHANGES, VETO | VERIFY VETO | 15; the same live weaknesses | with the owner |
| 2026-12-25 | ARC | G1 | `7414fc5` | 1.2 | APPROVE WITH CHANGES, APPROVE WITH CHANGES, VETO | VERIFY VETO | 28 | with the owner |
| 2026-12-25 | PRL | G1 | `7414fc5` | 1.2 | APPROVE WITH CHANGES, three times | APPROVE WITH CHANGES | 27; live weaknesses: privacy wording, consent | with the owner |
| 2026-12-25 | QRE | G3b, G6 | `7414fc5` | 1.2 | APPROVE WITH CHANGES | APPROVE WITH CHANGES | 10 | with the owner |

**Checking the vetoes.** Section 7 asks for a fresh session here. In both rounds the session that wrote the change did it instead, by repeating the evidence behind each veto. Every veto stood and no finding was refuted. Where the evidence was about code, the fix has a test that failed before it: the unreadable lines, the linked folder, the short commit number, the comment that hides a Python function, the unguarded files and the missing trigger rows in the first round; the hidden file, the config that answers for the tool, the unknown settings file, the critical finding under an approval and the invented gate name in the second. The findings about wording and missing ledger rows have no test.

**Checking the fixes.** After the first round a fresh session went through all 88 findings on commit `7414fc5`: 77 fixed, 5 stated as a gap or a trade-off, 6 partly fixed. After the second round six fresh sessions went through the 109 findings (103 of the reviews and 6 of the architect) on commit `1396330`: 87 fixed, 17 stated as a gap or a trade-off, 5 partly fixed. They reported 33 new defects, one high, 15 medium and 17 low, with several duplicates. All were fixed or written down in the next commit, `8c2a913`. One more fresh session looked at that commit: 35 of the 38 open points were fixed, two were stated as a trade-off or limit and one was partly fixed. It found seven new defects, one high (the merge check as written compared the live version with itself), one medium and five low. They were fixed after that, each code defect with a test, and no fresh session has looked at those last fixes.

## Agreement between repeated runs

| Date | Role | Runs | Same verdict | What was unclear | Change |
|---|---|---|---|---|---|
| 2026-12-25 | ADV | 3 | yes | | |
| 2026-12-25 | SEC | 3 | no, 2 to 1 | whether a decider whose bar is not met must veto when the fix is small | prompt 1.2 says it must |
| 2026-12-25 | ADV | 3 | yes | | |
| 2026-12-25 | SEC | 3 | no, 2 to 1 | whether a way around a check breaks the bar of G3b, "the check can fail" | the bar now says that it does, unless the way is a listed gap |
| 2026-12-25 | ARC | 3 | no, 2 to 1 | whether a cost missing from the ledger breaks the bar of G1 or is a finding beside it | the bar now says that it does; T16 to T20 added |
| 2026-12-25 | PRL | 3 | yes | | |

Three disagreements in six repeated reviews are far above the limit of one in five. All three came from sessions that saw the same defect and judged differently whether it broke the bar. The strictest verdict counted each time, so none of them let anything through. The unclear sentences were rewritten, and the number of runs stayed the same. No role is calibrated yet (F1).
