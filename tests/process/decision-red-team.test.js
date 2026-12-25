// Every "Decision red team" section must hold, for each decision, five numbered objections that each end
// in a labelled resolution. A bare word such as "test" in the text does not count as a resolution.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { matches, read } from './doc.js';

// The label must open the resolution, that is, follow the end of a sentence.
const RESOLUTION = /[.?!)] (?:Fixed: |Does not apply: |Trade-off T\d+: |Gap: )\S/;

function redTeamSections(md) {
  return md.split(/^(?=## )/m).filter((s) => /^## .*Decision red team/i.test(s));
}

function decisionProblems(block) {
  const id = block.split(/\s/)[0];
  const items = block.split(/^(?=\d+\. )/m).slice(1);
  const out = items.length < 5 ? [`${id}: ${items.length} items, need 5`] : [];
  items.forEach((item, i) => {
    if (!item.startsWith(`${i + 1}. `)) out.push(`${id}: item ${i + 1} is misnumbered`);
    if (!RESOLUTION.test(item.replace(/\s+/g, ' '))) out.push(`${id}: item ${i + 1} has no resolution label`);
  });
  return out;
}

function redTeamProblems(md) {
  return redTeamSections(md).flatMap((s) => {
    const decisions = s.split(/^### /m).slice(1);
    return decisions.length ? decisions.flatMap(decisionProblems) : ['a red-team section with no decision'];
  });
}

const tradeOffRefs = (md) => [...md.matchAll(/Trade-off (T\d+)/g)].map((m) => m[1]);
const ledgerIds = (md) => [...md.matchAll(/^\| (T\d+) \|/gm)].map((m) => m[1]);

const GOOD = `## 10. Decision red team
### D1 — A choice
1. It could fail. Fixed: test a.
2. It could drift. Does not apply: the file is static.
3. It could cost. Trade-off T1: accepted.
4. It is unmeasured. Gap: no data yet.
5. It could be slow. Fixed: test b.
`;

test('fixture: a complete decision passes', () => {
  assert.equal(redTeamSections(GOOD).length, 1);
  assert.deepEqual(redTeamProblems(GOOD), []);
});

test('fixture: a missing item, a missing label and an empty section are caught', () => {
  assert.match(redTeamProblems(GOOD.replace('5. It could be slow. Fixed: test b.\n', '')).join(), /D1: 4 items/);
  assert.match(redTeamProblems(GOOD.replace('Gap: no data yet.', 'We should test this.')).join(), /item 4 has no resolution/);
  assert.match(redTeamProblems(GOOD.replace('Fixed: test a.', 'It was Fixed: long ago')).join(), /item 1 has no resolution/);
  assert.match(redTeamProblems(GOOD.replace('4. It is', '6. It is')).join(), /item 4 is misnumbered/);
  assert.match(redTeamProblems('## 10. Decision red team\nTo do.\n').join(), /no decision/);
});

test('every document with a decision red team resolves every objection', () => {
  const docs = matches('docs/{process/**/*,ROUNDS,TRADEOFFS}.md');
  assert.ok(docs.includes('docs/process/REVIEW_ROLES.md'), 'REVIEW_ROLES.md was not scanned');
  assert.ok(redTeamSections(read('docs/process/REVIEW_ROLES.md')).length === 1, 'REVIEW_ROLES.md has no red team');
  for (const doc of docs) assert.deepEqual(redTeamProblems(read(doc)), [], doc);
});

test('every trade-off named in the policy is in the ledger, once', () => {
  const ids = ledgerIds(read('docs/TRADEOFFS.md'));
  assert.equal(new Set(ids).size, ids.length, `duplicate ledger number in ${ids}`);
  const named = matches('docs/{process/**/*,ROUNDS}.md').flatMap((doc) => tradeOffRefs(read(doc)));
  assert.ok(named.length > 0, 'no trade-off is named anywhere');
  assert.deepEqual([...new Set(named)].filter((id) => !ids.includes(id)), []);
});
