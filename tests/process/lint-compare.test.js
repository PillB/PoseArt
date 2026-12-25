// "No worse than what is live" has to be checkable for each function, because equal totals can hide a swap.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { worse } from '../../scripts/review/lint-compare.mjs';

const TOOL = fileURLToPath(new URL('../../scripts/review/lint-compare.mjs', import.meta.url));
const complex = (name, n) => ({ ruleId: 'complexity', severity: 2, message: `${name} has a complexity of ${n}. Maximum allowed is 10.` });
const file = (path, ...messages) => ({ path, messages });
const OLD = [file('js/a.js', complex("Function 'x'", 20), complex('Arrow function', 15), complex('Arrow function', 12))];

test('the same or fewer errors are no worse', () => {
  assert.deepEqual(worse(OLD, OLD), []);
  assert.deepEqual(worse(OLD, [file('js/a.js', complex("Function 'x'", 19), complex('Arrow function', 12))]), []);
  assert.deepEqual(worse(OLD, []), []);
});

test('a warning is not an error', () => {
  assert.deepEqual(worse([], [file('js/a.js', { ...complex("Function 'x'", 20), severity: 1 })]), []);
});

test('a new function over the limit is worse even when another one was fixed', () => {
  const swapped = [file('js/a.js', complex("Function 'y'", 11), complex('Arrow function', 15), complex('Arrow function', 12))];
  assert.match(worse(OLD, swapped).join(), /js\/a\.js: Function 'y'/);
});

test('an old function that got more complex is worse, also without a name', () => {
  assert.match(worse(OLD, [file('js/a.js', complex("Function 'x'", 21))]).join(), /Function 'x'.*21/);
  assert.match(worse(OLD, [file('js/a.js', complex('Arrow function', 13), complex('Arrow function', 14), complex('Arrow function', 11))]).join(), /Arrow function/);
  assert.match(worse(OLD, [file('js/a.js', complex('Arrow function', 15), complex('Arrow function', 13))]).join(), /Arrow function.*13/);
});

test('another kind of error, or a file that no longer parses, is worse', () => {
  assert.match(worse(OLD, [file('js/a.js', { ruleId: 'no-undef', severity: 2, message: "'q' is not defined." })]).join(), /no-undef/);
  assert.match(worse(OLD, [file('js/a.js', { ruleId: null, severity: 2, message: 'Parsing error: x' })]).join(), /Parsing error/);
});

// Runs the tool on two commits of a small repository made for the test.
test('the command compares two commits, and a weaker config in the new one does not help', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lint-compare-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  const commit = (files) => {
    for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
    return git('rev-parse', 'HEAD');
  };
  const config = (max) => `export default [{ files: ['**/*.js'], rules: { complexity: ['error', ${max}] } }];\n`;
  const body = (name, n) => `export function ${name}(x) {\n${Array.from({ length: n }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n')}\n  return -1;\n}\n`;
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd: dir, encoding: 'utf8' });
  try {
    git('init', '-q');
    const live = commit({ 'package.json': '{"type":"module"}', 'eslint.config.js': config(3), 'a.js': body('old', 5) });
    const same = commit({ 'a.js': `// a comment\n${body('old', 5)}` });
    const swapped = commit({ 'a.js': body('fresh', 5) });
    const loosened = commit({ 'eslint.config.js': config(50) });
    assert.equal(run(live, same).status, 0, run(live, same).stderr);
    assert.equal(run(live, swapped).status, 1);
    assert.match(run(live, swapped).stdout, /a\.js: Function 'fresh'/);
    assert.equal(run(live, loosened).status, 1);
    assert.equal(run(live).status, 1, 'without a second commit it compares HEAD');
    assert.equal(run('no-such-commit').status, 2);
    assert.equal(run().status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
