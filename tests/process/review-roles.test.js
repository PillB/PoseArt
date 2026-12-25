// Structure test for docs/process/REVIEW_ROLES.md, so the review policy cannot rot silently.
// It checks the shape of the policy (who decides, who may veto, which paths), not whether it is wise.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { matches, read, rows, section } from './doc.js';

const DOC = read('docs/process/REVIEW_ROLES.md');
const FIELDS = ['Mandate', 'Activates on', 'Input level', 'Veto scope', 'Escalation'];
const LEVELS = new Set(['D', 'V', 'A', 'S', 'C', 'P', '-']);
const AUTHOR = 'DEV';

function parseRoles(md) {
  const roles = {};
  for (const block of section(md, 'Roles').split('\n### ').slice(1)) {
    const fields = [...block.matchAll(/^- \*\*([^:*]+):\*\* (.+)$/gm)].map((m) => [m[1], m[2]]);
    roles[block.split(/\s/)[0]] = Object.fromEntries(fields);
  }
  return roles;
}

function parseMatrix(md) {
  const [header, ...body] = rows(section(md, 'Gates'));
  if (!header) return { cols: [], gates: [] };
  return { cols: header.slice(1), gates: body.map(([gate, ...cells]) => ({ gate, cells })) };
}

const scopeOf = (roles, id) => roles[id]?.['Veto scope'] ?? 'none';

function cellProblems(gate, id, cell, roles) {
  const out = [];
  if (!LEVELS.has(cell)) out.push(`${gate}: bad level "${cell}"`);
  if (cell === 'V' && /^none\b/i.test(scopeOf(roles, id))) out.push(`${gate}: ${id} vetoes with no scope`);
  if (id === AUTHOR && ['D', 'V', 'A'].includes(cell)) out.push(`${gate}: the author holds ${cell}`);
  return out;
}

function gateProblems({ gate, cells }, cols, roles) {
  const out = cells.flatMap((cell, i) => cellProblems(gate, cols[i], cell, roles));
  if (cells.length !== cols.length) out.push(`${gate}: ${cells.length} cells for ${cols.length} roles`);
  const deciders = cells.filter((c) => c === 'D').length;
  if (deciders !== 1) out.push(`${gate}: ${deciders} deciders, need exactly 1`);
  return out;
}

function matrixProblems(md) {
  const roles = parseRoles(md);
  const { cols, gates } = parseMatrix(md);
  const missing = cols.filter((c) => !roles[c]).map((c) => `column ${c} has no role block`);
  return [...missing, ...gates.flatMap((g) => gateProblems(g, cols, roles))];
}

const roleProblems = (md) => Object.entries(parseRoles(md))
  .flatMap(([id, f]) => FIELDS.filter((k) => !f[k]).map((k) => `${id}: missing ${k}`));

// A role with a veto scope but no V cell can never use it; an active role that never decides or vetoes
// can always be overruled.
function idleProblems(md) {
  const roles = parseRoles(md);
  const { cols, gates } = parseMatrix(md);
  return cols.flatMap((id, i) => {
    const held = new Set(gates.map((g) => g.cells[i]));
    const out = [];
    if (!/^none\b/i.test(scopeOf(roles, id)) && !held.has('V')) out.push(`${id} has a veto scope but no V`);
    if (id !== AUTHOR && !held.has('D') && !held.has('V')) out.push(`${id} neither decides nor vetoes`);
    return out;
  });
}

const triggerRows = (md) => rows(section(md, 'Triggers')).slice(1);
const triggerPaths = (md) => triggerRows(md).map(([t]) => /^`([^`]+)`$/.exec(t)?.[1]).filter(Boolean);
function triggerProblems(md) {
  const roles = parseRoles(md);
  const unknown = triggerRows(md).flatMap(([t, who]) => (who.match(/\b[A-Z]{3}\b/g) ?? [])
    .filter((id) => !roles[id]).map((id) => `trigger ${t} calls unknown role ${id}`));
  const dead = triggerPaths(md).filter((p) => matches(p).length === 0).map((p) => `trigger path ${p} matches no file`);
  return [...unknown, ...dead];
}

const GOOD = `## 3. Roles
### AAA — One
- **Mandate:** m
- **Activates on:** a
- **Input level:** D
- **Veto scope:** none.
- **Escalation:** e
### BBB — Two
- **Mandate:** m
- **Activates on:** a
- **Input level:** V
- **Veto scope:** any claim without held-out data.
- **Escalation:** e
## 4. Gates and the decision matrix
| Gate | AAA | BBB |
|---|---|---|
| G1 x | D | V |
## 5. Triggers
| Trigger | Roles |
|---|---|
| \`package.json\` | BBB |
| anything else | AAA routes it |
## 6. Next`;
const ROW = '| G1 x | D | V |';
const swap = (row) => GOOD.replace(ROW, row);

test('fixture: a well-formed doc has no problems', () => {
  assert.deepEqual([...matrixProblems(GOOD), ...roleProblems(GOOD), ...idleProblems(GOOD), ...triggerProblems(GOOD)], []);
});

test('fixture: each matrix rule is caught', () => {
  assert.match(matrixProblems(swap('| G1 x | D | D |')).join(), /2 deciders/);
  assert.match(matrixProblems(swap('| G1 x | C | V |')).join(), /0 deciders/);
  assert.match(matrixProblems(swap('| G1 x | V | D |')).join(), /AAA vetoes with no scope/);
  assert.match(matrixProblems(swap('| G1 x | D | X |')).join(), /bad level "X"/);
  assert.match(matrixProblems(swap('| G1 x | D |')).join(), /1 cells for 2 roles/);
  assert.match(matrixProblems(GOOD.replace(/BBB/g, 'DEV').replace(ROW, '| G1 x | C | D |')).join(), /the author holds D/);
  assert.match(matrixProblems(GOOD.replace('| Gate | AAA | BBB |', '| Gate | AAA | ZZZ |')).join(), /ZZZ has no role block/);
});

test('fixture: each role and trigger rule is caught', () => {
  assert.match(roleProblems(GOOD.replace('- **Escalation:** e\n## 4', '\n## 4')).join(), /BBB: missing Escalation/);
  assert.match(idleProblems(swap('| G1 x | D | C |')).join(), /BBB has a veto scope but no V/);
  assert.match(idleProblems(swap('| G1 x | C | V |')).join(), /AAA neither decides nor vetoes/);
  assert.match(triggerProblems(GOOD.replace('package.json', 'no/such/file.zzz')).join(), /no\/such\/file\.zzz matches no file/);
  assert.match(triggerProblems(GOOD.replace('| BBB |\n| anything', '| QQQ |\n| anything')).join(), /unknown role QQQ/);
});

test('REVIEW_ROLES.md: one decider per gate, scoped vetoes, complete roles', () => {
  assert.ok(parseMatrix(DOC).gates.length >= 5, 'gate matrix did not parse');
  assert.deepEqual([...matrixProblems(DOC), ...roleProblems(DOC), ...idleProblems(DOC)], []);
});

test('REVIEW_ROLES.md: every trigger names real roles and matches a file', () => {
  assert.ok(triggerPaths(DOC).length > 0, 'no trigger paths parsed');
  assert.deepEqual(triggerProblems(DOC), []);
});

test('REVIEW_ROLES.md: at most 8 active specialist roles', () => {
  const active = Object.entries(parseRoles(DOC))
    .filter(([id, f]) => !['OWN', 'ARC', 'DEV'].includes(id) && !/^dormant/i.test(f['Activates on']));
  assert.ok(active.length <= 8, `${active.length} active specialists: ${active.map(([id]) => id)}`);
});
