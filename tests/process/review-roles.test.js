// Structure test for docs/process/REVIEW_ROLES.md, so the review policy cannot rot silently.
// It checks the shape of the policy (who decides, who may veto, which paths), not whether it is wise.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { isSetting } from '../../scripts/review/lint-compare.mjs';
import { matches, read, ROOT, rows, section } from './doc.js';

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

// Which roles a change to one file calls: all rows whose pattern matches it.
function rolesFor(md, file) {
  const hit = triggerRows(md).filter(([t]) => {
    const pattern = /^`([^`]+)`$/.exec(t)?.[1];
    return pattern && matches(pattern).includes(file);
  });
  return new Set(hit.flatMap(([, who]) => who.match(/\b[A-Z]{3}\b/g) ?? []));
}

// Written by hand from what each file does and what each veto protects, not read from the document.
const MUST_CALL = {
  'index.html': ['UXA', 'SEC', 'PRL', 'ADV'], // privacy promises, consent and sign-in wording, HTML sinks
  'js/app.js': ['UXA', 'SEC', 'PRL', 'ADV'], // countdown, capture, share, delete
  'js/camera.js': ['PRL', 'ADV', 'DSV', 'DOM'], // camera, score, movement hints
  'js/solarize/camera-source.js': ['PRL', 'ADV'], // opens the camera
  'js/solarize/auto-capture.js': ['PRL', 'ADV', 'UXA'], // takes a photo by itself
  'js/solarize/pose-scorer.js': ['DSV', 'ADV'],
  'js/poses-data.js': ['DOM', 'PRL', 'SEC'], // texts, and the photo storage at its end
  'js/auth.js': ['SEC', 'ADV', 'PRL'],
  'js/pose-animations.js': ['DOM', 'DSV', 'UXA'], // draws a body, like every js/pose-*.js
  'scripts/inject-test-creds.js': ['SEC'], // handles login data
  'scripts/review/review-result.mjs': ['OWN', 'SEC', 'ADV', 'QRE'],
  '.github/workflows/deploy.yml': ['OWN', 'SEC', 'ADV', 'QRE'],
  'docs/process/REVIEW_ROLES.md': ['OWN', 'ARC', 'SEC', 'ADV', 'QRE'],
  'agent.md': ['OWN', 'ARC', 'SEC', 'ADV', 'QRE'],
  // Each of these can switch the checks off without touching a test.
  'package.json': ['SEC', 'ADV', 'QRE'],
  'vitest.config.js': ['SEC', 'ADV', 'QRE'],
  'eslint.config.js': ['SEC', 'ADV', 'QRE'],
  'pyproject.toml': ['SEC', 'ADV', 'QRE'],
  'bun.lock': ['SEC', 'ADV', 'QRE'],
  'requirements-dev.txt': ['SEC', 'QRE'],
  'CLAUDE.md': ['OWN', 'SEC', 'ADV'],
  'tests/process/review-roles.test.js': ['OWN', 'SEC', 'ADV', 'QRE'],
};

// Rows without a path: what the change does, and who must be called for it.
const MUST_SAY = [
  [/stores, shares or deletes a photo/, ['PRL', 'ADV', 'UXA']],
  [/consent, sign-in or payment wording/, ['PRL', 'ADV']],
  [/people, collected for research/, ['PRL']],
  [/network call, storage key/, ['PRL', 'SEC']],
  [/new user-facing feature/, ['MKT']],
  [/names, compares with or ranks against a rival/, ['MKT', 'PRL']],
  [/tells a person to move or hold a position/, ['DOM', 'UXA']],
  [/reaches the page as HTML/, ['SEC']],
  [/measured, real, validated or approved/, ['DSV', 'ADV']],
  [/made outside this repository/, ['OWN', 'SEC', 'ADV']],
  [/settings file/, ['OWN', 'SEC', 'ADV', 'QRE']],
  [/script that a workflow runs/, ['OWN', 'SEC', 'ADV', 'QRE']],
  [/anything not matched above/, ['ARC']],
];
const unsaid = (md) => MUST_SAY.flatMap(([what, ids]) => {
  const row = triggerRows(md).find(([t]) => what.test(t));
  return ids.filter((id) => !row?.[1].includes(id)).map((id) => `no row for ${what} calls ${id}`);
});

const uncalled = (md) => Object.entries(MUST_CALL).flatMap(([file, ids]) => {
  const called = rolesFor(md, file);
  return ids.filter((id) => !called.has(id)).map((id) => `${file} does not call ${id}`);
});

test('fixture: a file that calls too few roles is caught', () => {
  assert.ok(uncalled(GOOD).includes('package.json does not call SEC'));
  assert.deepEqual([...rolesFor(GOOD, 'package.json')], ['BBB']);
});

test('REVIEW_ROLES.md: a veto is reachable from the files it protects', () => {
  assert.deepEqual(uncalled(DOC), []);
  assert.deepEqual(unsaid(DOC), []);
});

test('REVIEW_ROLES.md: every file that the site serves has a trigger row of its own', () => {
  const served = ['js/**/*.*', 'css/**/*.*', 'gifs/**/*.*', 'vendor/**/*.*', 'index.html'].flatMap(matches);
  const covered = new Set(triggerPaths(DOC).flatMap(matches));
  assert.ok(served.length > 40, 'the file list did not load');
  assert.deepEqual(served.filter((path) => !covered.has(path)), []);
});

// The protections of the people in section 0, written down a second time. The tests above only compare the parts
// of the document with each other, so they stay green when a veto is taken out of all of them together.
const MUST_HOLD = [
  ['ADV', 'G4', /photo of a person is taken.*without a sign that the person in front of the camera can see or hear/],
  ['PRL', 'G1', /photo, video frame, body landmark.*leaves the device/],
  ['PRL', 'G4', /a privacy statement that the code contradicts/],
  ['PRL', 'G5a', /intimate one without that person's recorded consent/],
  ['SEC', 'G8', /secret in the repository/],
  ['QRE', 'G8', /a test was deleted, skipped or loosened/],
];
function unprotected(md) {
  const roles = parseRoles(md);
  const { cols, gates } = parseMatrix(md);
  return MUST_HOLD.filter(([id, gate, clause]) => {
    const cells = gates.find((g) => g.gate.startsWith(`${gate} `))?.cells ?? [];
    return cells[cols.indexOf(id)] !== 'V' || !clause.test(roles[id]?.['Veto scope'] ?? '');
  }).map(([id, gate]) => `${id} no longer protects people at ${gate}`);
}

test('REVIEW_ROLES.md: the vetoes that protect people are still there', () => {
  assert.deepEqual(unprotected(DOC), []);
  const withdrawn = DOC.replace('veto at G4 and G5; approve at G1;', 'veto at G5; approve at G1 and G4;')
    .replace(/^(\| G4 User.*\| V \| - \| - \|) V \|/m, '$1 A |').replace(/\(1\) G4: a flow in which.*?\(3\)/, '(3)');
  assert.deepEqual(unprotected(DOC.replace(/\(1\) G4: a flow in which a photo.*?hear\. /, '')), ['ADV no longer protects people at G4']);
  assert.deepEqual(unprotected(withdrawn), ['ADV no longer protects people at G4']);
});

const LEVEL = { decide: 'D', veto: 'V', approve: 'A', supervise: 'S', consult: 'C' };
const GATE_LIST = /(decide|veto|approve|supervise|consult) at ((?:G\d+[ab]?(?:, | and )?)+)/gi;

// The levels that a role block claims, as "gate level", next to those in the matrix.
function levelProblems(md) {
  const roles = parseRoles(md);
  const { cols, gates } = parseMatrix(md);
  return cols.filter((id) => id !== AUTHOR).flatMap((id) => {
    const said = [...roles[id]['Input level'].matchAll(GATE_LIST)]
      .flatMap(([, verb, list]) => list.match(/G\d+[ab]?/g).map((g) => `${g} ${LEVEL[verb.toLowerCase()]}`));
    const held = gates.filter(({ cells }) => cells[cols.indexOf(id)] !== '-')
      .map(({ gate, cells }) => `${gate.split(' ')[0]} ${cells[cols.indexOf(id)]}`);
    const vetoes = held.filter((x) => x.endsWith(' V')).map((x) => x.split(' ')[0]);
    const scope = scopeOf(roles, id);
    return [
      ...held.filter((x) => !said.includes(x)).map((x) => `${id}: the matrix has ${x}, the role block does not`),
      ...said.filter((x) => !held.includes(x)).map((x) => `${id}: the role block has ${x}, the matrix does not`),
      ...vetoes.filter((g) => !new RegExp(`\\b${g}\\b`).test(scope)).map((g) => `${id}: vetoes at ${g}, but the scope does not say for what`),
      ...(scope.match(/\bG\d+[ab]?\b/g) ?? []).filter((g) => !vetoes.includes(g)).map((g) => `${id}: the scope names ${g}, where the role has no veto`),
    ];
  });
}

test('fixture: a role block that disagrees with the matrix is caught', () => {
  const good = GOOD.replace('- **Input level:** D', '- **Input level:** Decide at G1.').replace('- **Input level:** V', '- **Input level:** Veto at G1.')
    .replace('any claim', 'at G1, any claim');
  assert.deepEqual(levelProblems(good), []);
  assert.match(levelProblems(good.replace(ROW, '| G1 x | D | C |')).join(), /BBB: the matrix has G1 C.*BBB: the role block has G1 V/);
  assert.match(levelProblems(good.replace('at G1, any claim', 'any claim')).join(), /BBB: vetoes at G1, but the scope/);
  assert.match(levelProblems(good.replace('at G1, any claim', 'at G1 and G7, any claim')).join(), /BBB: the scope names G7, where the role has no veto/);
});

test('REVIEW_ROLES.md: each role block names the levels that the matrix gives it', () => {
  assert.deepEqual(levelProblems(DOC), []);
});

test('REVIEW_ROLES.md: files that can switch the checks off are guarded and need the owner', () => {
  const guarded = /\*\*Guarded files\*\*[^\n]+/.exec(DOC)?.[0] ?? '';
  const excluded = /^2\. this review process[^\n]+/m.exec(DOC)?.[0] ?? '';
  for (const path of ['agent.md', 'CLAUDE.md', 'docs/process/', 'scripts/review/', 'tests/process/', 'package.json', 'bun.lock',
    'requirements-dev.txt', 'vitest.config.js', 'eslint.config.js', 'pyproject.toml']) {
    assert.ok(guarded.includes(`\`${path}\``), `${path} is not guarded`);
    assert.ok(excluded.includes(`\`${path}\``), `${path} is covered by the standing approval`);
  }
  for (const list of [guarded, excluded]) assert.match(list, /settings file/);
});

// A second config file can take the place of the one the commands name, or change what npm itself runs.
const KNOWN_SETTINGS = ['.gitignore', 'bun.lock', 'eslint.config.js', 'package.json', 'playwright.config.ts', 'pyproject.toml', 'requirements-dev.in',
  'requirements-dev.txt', 'vitest.config.js', 'docs/backend/examples/.env.example', '.github/workflows/deploy.yml', '.github/workflows/pose-research-ci.yml'];

test('there is no settings file that this list does not know', () => {
  // Files that git tracks, so that a .DS_Store or an editor folder on someone's disk does not fail the tests.
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0');
  const found = files.filter((path) => path && !path.startsWith('.bak-') && isSetting(path));
  assert.deepEqual(found.filter((path) => !KNOWN_SETTINGS.includes(path)), []);
});
