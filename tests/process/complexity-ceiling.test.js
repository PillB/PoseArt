// Proves that the complexity ceiling is enforced, by linting generated functions through the real config.
// Reading the config value back would pass even if the rule were off.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { matches, read } from './doc.js';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
// Where both files exist, the .cjs one holds the ceiling. The limit is read as ESLint applies it to a real file.
const overrideConfigFile = [...matches('eslint.config.cjs'), 'eslint.config.js'][0];
const eslint = new ESLint({ cwd, overrideConfigFile });
const COMPLEXITY_CEILING = (await eslint.calculateConfigForFile('js/app.js')).rules.complexity[1].max;

// n if-branches give complexity n + 1.
const fn = (n) => `function f(x) {\n${Array.from({ length: n }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n')}\n  return -1;\n}\n`;

async function complexityErrors(code, filePath) {
  const [res] = await eslint.lintText(code, { filePath });
  assert.ok(res, `${filePath} is ignored by the lint config`);
  // An unparsable or ignored probe yields only messages without a rule, and the at-ceiling test would
  // then pass for the wrong reason.
  const meta = res.messages.filter((m) => m.ruleId === null && !/noInlineConfig/.test(m.message));
  assert.deepEqual(meta.map((m) => m.message), [], `${filePath} was not linted`);
  return res.messages.filter((m) => m.ruleId === 'complexity' && m.severity === 2);
}

const PROBES = ['__probe__.js', 'vendor/__probe__.js', 'js/__probe__.js', 'js/solarize/__probe__.js', 'scripts/__probe__.js', 'scripts/__probe__.mjs',
  'audit_harness/lib/__probe__.js', 'tests/unit/__probe__.test.js'];

test('a function at the ceiling passes in every maintained folder', async () => {
  for (const path of PROBES) assert.equal((await complexityErrors(fn(COMPLEXITY_CEILING - 1), path)).length, 0, path);
});

test('one branch over the ceiling fails in every maintained folder', async () => {
  for (const path of PROBES) assert.equal((await complexityErrors(fn(COMPLEXITY_CEILING), path)).length, 1, path);
});

test('CommonJS files are covered too', async () => {
  const cjs = (n) => fn(n).replace('function', 'module.exports = function');
  assert.equal((await complexityErrors(cjs(COMPLEXITY_CEILING - 1), 'scripts/__probe__.cjs')).length, 0);
  assert.equal((await complexityErrors(cjs(COMPLEXITY_CEILING), 'scripts/__probe__.cjs')).length, 1);
});

test('each case of a switch counts as a branch', () => {
  const cases = Array.from({ length: COMPLEXITY_CEILING }, (_, i) => `    case ${i}: return ${i};`).join('\n');
  return complexityErrors(`function f(x) {\n  switch (x) {\n${cases}\n  }\n  return -1;\n}\n`, 'js/__probe__.js')
    .then((found) => assert.equal(found.length, 1));
});

test('an inline disable does not hide a function from the ceiling', async () => {
  const hidden = `/* eslint-disable complexity */\n${fn(COMPLEXITY_CEILING)}`;
  assert.equal((await complexityErrors(hidden, 'js/__probe__.js')).length, 1);
});

// All JavaScript in the repository except old copies kept as evidence, so that a new folder is covered too.
const ARCHIVED = /^(\.bak-|audit\/|artifacts\/|docs\/|dist\/|test-results\/)/;
const MAINTAINED = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.js', '*.mjs', '*.cjs'], { cwd, encoding: 'utf8' })
  .split('\n').filter((path) => path && !ARCHIVED.test(path));

// Files on which the real config does not enforce a limit of at most 10. One added line, such as an
// "ignores" entry or a weaker rule for one folder, is enough to put a file here.
async function unlimited(linter, files) {
  const out = [];
  for (const file of files) {
    if (await linter.isPathIgnored(file) || !limits(await linter.calculateConfigForFile(file))) out.push(file);
  }
  return out;
}

// The "modified" variant counts a whole switch as one branch, which is a higher limit in disguise.
function limits({ rules, linterOptions }) {
  const [severity, options] = rules?.complexity ?? [];
  return severity === 2 && options?.max <= 10 && options.variant !== 'modified' && linterOptions?.noInlineConfig === true;
}

test('every maintained JavaScript file is under the ceiling rule', async () => {
  assert.ok(MAINTAINED.length > 100, 'the file list did not load');
  assert.deepEqual(await unlimited(eslint, MAINTAINED), []);
});

test('the site serves no script that the linter does not see', () => {
  // ESLint reads .js, .cjs and .mjs in lower case and does not follow links; the deploy copies these folders whole.
  const tracked = execFileSync('git', ['ls-files', '-s', '-z'], { cwd, encoding: 'utf8' }).split('\0').filter(Boolean)
    .map((line) => ({ mode: line.slice(0, 6), path: line.split('\t')[1] }));
  assert.ok(tracked.length > 1000, 'the file list did not load');
  assert.deepEqual(tracked.filter((f) => !f.mode.startsWith('100')), [], 'links and submodules');
  assert.deepEqual(tracked.filter((f) => /^(js|vendor)\//.test(f.path) && !/\.(js|mjs|cjs)$/.test(f.path)), [], 'other file types');
});

test('an ignored file or a weaker rule for one file is noticed', async () => {
  const sample = ['js/app.js', 'js/auth.js', 'js/camera.js', 'js/analytics.js', 'js/tour-engine.js'];
  const broken = new ESLint({ cwd, overrideConfigFile, overrideConfig: [
    { ignores: ['js/app.js'] },
    { files: ['js/auth.js'], rules: { complexity: 'off' } },
    { files: ['js/camera.js'], rules: { complexity: ['error', 40] } },
    { files: ['js/analytics.js'], rules: { complexity: ['error', { max: 10, variant: 'modified' }] } },
    { files: ['js/tour-engine.js'], linterOptions: { noInlineConfig: false } },
  ] });
  assert.deepEqual(await unlimited(broken, sample), sample);
  assert.deepEqual(await unlimited(eslint, sample), []);
});

test('there is no file that silences old findings for the lint command', () => {
  // ESLint 9 reads eslint-suppressions.json, a baseline, on its command line only, so the tests above miss it.
  assert.deepEqual(matches('eslint-suppressions.json'), []);
  assert.doesNotMatch(JSON.parse(read('package.json')).scripts.lint, /suppress|--no-|--quiet|--rule|--config|\|\||;/);
});

test('the lint command that people run reports the same functions as the config', async () => {
  const run = spawnSync('npm', ['run', '--silent', 'lint', '--', '--format', 'json'], { cwd, encoding: 'utf8', maxBuffer: 2 ** 28 });
  const over = (results) => results.flatMap((r) => r.messages.filter((m) => m.ruleId === 'complexity' && m.severity === 2).map((m) => `${r.filePath}:${m.line}`)).sort();
  const reported = JSON.parse(run.stdout);
  const linted = new Set(reported.map((r) => r.filePath));
  assert.deepEqual(MAINTAINED.filter((path) => !linted.has(cwd + path)), []);
  assert.deepEqual(over(reported), over(await eslint.lintFiles(MAINTAINED)));
}, 60000);

test('the ceiling is at most 10', () => {
  assert.ok(COMPLEXITY_CEILING <= 10, 'raising the ceiling needs the owner\'s written approval');
});
