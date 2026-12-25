// Proves that the complexity ceiling is enforced, by linting generated functions through the real config.
// Reading the config value back would pass even if the rule were off.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { ESLint } from 'eslint';
import { fileURLToPath } from 'node:url';
import { COMPLEXITY_CEILING } from '../../eslint.config.js';
import { matches } from './doc.js';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
const eslint = new ESLint({ cwd });

// n if-branches give complexity n + 1.
const fn = (n) => `export function f(x) {\n${Array.from({ length: n }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n')}\n  return -1;\n}\n`;

async function complexityErrors(code, filePath) {
  const [res] = await eslint.lintText(code, { filePath });
  assert.ok(res, `${filePath} is ignored by the lint config`);
  // An unparsable or ignored probe yields only messages without a rule, and the at-ceiling test would
  // then pass for the wrong reason.
  const meta = res.messages.filter((m) => m.ruleId === null && !/noInlineConfig/.test(m.message));
  assert.deepEqual(meta.map((m) => m.message), [], `${filePath} was not linted`);
  return res.messages.filter((m) => m.ruleId === 'complexity' && m.severity === 2);
}

const PROBES = ['js/__probe__.js', 'js/solarize/__probe__.js', 'scripts/__probe__.js', 'scripts/__probe__.mjs',
  'audit_harness/lib/__probe__.js', 'tests/unit/__probe__.test.js'];

test('a function at the ceiling passes in every maintained folder', async () => {
  for (const path of PROBES) assert.equal((await complexityErrors(fn(COMPLEXITY_CEILING - 1), path)).length, 0, path);
});

test('one branch over the ceiling fails in every maintained folder', async () => {
  for (const path of PROBES) assert.equal((await complexityErrors(fn(COMPLEXITY_CEILING), path)).length, 1, path);
});

test('CommonJS files are covered too', async () => {
  const cjs = (n) => fn(n).replace('export function', 'module.exports = function');
  assert.equal((await complexityErrors(cjs(COMPLEXITY_CEILING - 1), 'scripts/__probe__.cjs')).length, 0);
  assert.equal((await complexityErrors(cjs(COMPLEXITY_CEILING), 'scripts/__probe__.cjs')).length, 1);
});

test('an inline disable does not hide a function from the ceiling', async () => {
  const hidden = `/* eslint-disable complexity */\n${fn(COMPLEXITY_CEILING)}`;
  assert.equal((await complexityErrors(hidden, 'js/__probe__.js')).length, 1);
});

// Folders with code that people maintain. audit/ and .bak-*/ hold old copies kept as evidence.
const MAINTAINED = ['js', 'scripts', 'tests', 'audit_harness'].flatMap((dir) => matches(`${dir}/**/*.{js,mjs,cjs}`))
  .concat(matches('*.config.js'));

// Files on which the real config does not enforce a limit of at most 10. One added line, such as an
// "ignores" entry or a weaker rule for one folder, is enough to put a file here.
async function unlimited(linter, files) {
  const out = [];
  for (const file of files) {
    const rule = await linter.isPathIgnored(file) ? null : (await linter.calculateConfigForFile(file))?.rules?.complexity;
    if (rule?.[0] !== 2 || !(rule[1]?.max <= 10)) out.push(file);
  }
  return out;
}

test('every maintained JavaScript file is under the ceiling rule', async () => {
  assert.ok(MAINTAINED.length > 100, 'the file list did not load');
  assert.deepEqual(await unlimited(eslint, MAINTAINED), []);
});

test('an ignored file or a weaker rule for one file is noticed', async () => {
  const sample = ['js/app.js', 'js/auth.js', 'js/camera.js'];
  const broken = new ESLint({ cwd, overrideConfig: [
    { ignores: ['js/app.js'] },
    { files: ['js/auth.js'], rules: { complexity: 'off' } },
    { files: ['js/camera.js'], rules: { complexity: ['error', 40] } },
  ] });
  assert.deepEqual(await unlimited(broken, sample), sample);
  assert.deepEqual(await unlimited(eslint, sample), []);
});

test('the ceiling is at most 10', () => {
  assert.ok(COMPLEXITY_CEILING <= 10, 'raising the ceiling needs the owner\'s written approval');
});
