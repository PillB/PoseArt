// "No worse than what is live" has to be checkable for each function, because equal totals can hide a swap.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSetting, worse } from '../../scripts/review/lint-compare.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TOOL = fileURLToPath(new URL('../../scripts/review/lint-compare.mjs', import.meta.url));
const complex = (name, n) => ({ ruleId: 'complexity', severity: 2, message: `${name} has a complexity of ${n}. Maximum allowed is 10.` });
const file = (path, ...messages) => ({ path, messages });
const OLD = [file('js/a.js', complex("Function 'x'", 20), complex('Arrow function', 15), complex('Arrow function', 12))];

test('the same or fewer errors are no worse', () => {
  assert.deepEqual(worse(OLD, OLD), []);
  assert.deepEqual(worse(OLD, [file('js/a.js', complex("Function 'x'", 19), complex('Arrow function', 12))]), []);
  assert.deepEqual(worse(OLD, []), []);
  assert.deepEqual(worse(OLD, [file('js/a.js', complex('Arrow function', 15))]), [], 'the smaller of two was fixed');
  assert.deepEqual(worse(OLD, [file('js/a.js', complex('Arrow function', 12), complex('Arrow function', 15))]), [], 'the two changed places');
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

test('a file that can change what the checks do is recognised, also under a name nobody has used yet', () => {
  for (const path of ['.npmrc', '.gitattributes', 'js/.eslintrc.json', '.github/workflows/x.yml', 'vitest.config.ts', 'vitest.workspace.js',
    'vite.config.mjs', 'eslint.config.cjs', 'eslint-suppressions.json', 'ruff.toml', 'conftest.py', 'tests/conftest.py', 'package.json',
    'js/package.json', 'bun.lock', 'package-lock.json', 'tests/uv.lock', 'requirements-dev.txt', 'pyproject.toml', 'bunfig.toml', 'Makefile', 'something-new.yaml',
    'pytest.toml', 'tests/pytest.toml', 'pytest/__main__.py', 'node_modules/vitest/vitest.mjs', 'js/node_modules/x/index.js', 'dist/js/app.js', 'workers/a.js']) {
    assert.ok(isSetting(path), path);
  }
  for (const path of ['index.html', 'favicon.ico', 'README.md', 'agent.md', 'js/app.js', 'css/style.css', 'docs/notes.md', 'tests/unit/a.test.js',
    'gifs/a.gif', 'scripts/a.py', 'audit/x/y.json']) {
    assert.ok(!isSetting(path), path);
  }
});

const REAL_MODULES = fileURLToPath(new URL('../../node_modules', import.meta.url));

// A git hook sets GIT_DIR and the like, and git would then work on the real repository instead of the sandbox.
const cleanEnv = (more) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))), ...more });

// A small repository made for the test, and the tool started in it.
function sandbox(use) {
  const dir = mkdtempSync(join(tmpdir(), 'lint-compare-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe', env: cleanEnv() }).trim();
  const commit = (files) => {
    for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
    return git('rev-parse', 'HEAD');
  };
  const config = (max) => `export default [{ files: ['**/*.js'], rules: { complexity: ['error', ${max}] } }];\n`;
  const body = (name, n) => `export function ${name}(x) {\n${Array.from({ length: n }, (_, i) => `  if (x === ${i}) return ${i};`).join('\n')}\n  return -1;\n}\n`;
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd: dir, encoding: 'utf8', env: cleanEnv() });
  try {
    git('init', '-q');
    use({ dir, git, commit, config, body, run });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the command compares two commits, and a weaker config in the new one does not help', () => {
  sandbox(({ commit, config, body, run }) => {
    const live = commit({ 'package.json': '{"type":"module"}', 'eslint.config.js': config(3), 'a.js': body('old', 5) });
    const same = commit({ 'a.js': `// a comment\n${body('old', 5)}` });
    const swapped = commit({ 'a.js': body('fresh', 5) });
    const loosened = commit({ 'eslint.config.js': config(50) });
    assert.equal(run(live, same).status, 0, run(live, same).stderr);
    assert.equal(run(live, swapped).status, 1);
    assert.match(run(live, swapped).stdout, /a\.js: Function 'fresh'/);
    assert.equal(run(live, loosened).status, 1);
    assert.equal(run(live).status, 1, 'without a second commit it compares HEAD');
    // A second config file, as in a repository whose lint command names one, counts too.
    const cjs = commit({ 'eslint.config.js': config(50), 'eslint.config.cjs': config(3).replace('export default', 'module.exports =') });
    const more = commit({ 'a.js': body('fresh', 5) + body('second', 6) });
    assert.match(run(cjs, more).stdout, /a\.js: Function 'second'/);
    assert.equal(run('no-such-commit').status, 2);
    assert.equal(run().status, 2);
  });
}, 60000);

test('a function that only the new, stricter rules catch is worse too', () => {
  sandbox(({ commit, config, body, run }) => {
    const live = commit({ 'package.json': '{"type":"module"}', 'eslint.config.js': config(50), 'a.js': body('old', 5) });
    const stricter = commit({ 'eslint.config.js': config(3) });
    const added = commit({ 'b.js': body('fresh', 5) });
    assert.equal(run(live, stricter).status, 0, 'an old function under a stricter rule is not worse');
    assert.match(run(live, added).stdout, /b\.js: Function 'fresh'/);
  });
}, 60000);

test('the npm command starts the tool, a linked folder does not stop it, and it cleans up', () => {
  const npm = spawnSync('npm', ['run', '--silent', 'lint:compare', '--', 'no-such-commit'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(npm.status, 2);
  assert.match(npm.stderr, /not compared/);
  sandbox(({ dir, commit, config, body }) => {
    const live = commit({ 'package.json': '{"type":"module"}', 'eslint.config.js': config(3), 'a.js': body('old', 5), '.gitignore': 'linked\nscratch\n' });
    symlinkSync(dirname(TOOL), join(dir, 'linked'));
    mkdirSync(join(dir, 'scratch'));
    commit({ 'a.js': `// a comment\n${body('old', 5)}` });
    const r = spawnSync(process.execPath, [join(dir, 'linked', basename(TOOL)), live], { cwd: dir, encoding: 'utf8', env: cleanEnv({ TMPDIR: join(dir, 'scratch') }) });
    assert.match(r.stdout, /No worse than/, r.stderr);
    assert.deepEqual(readdirSync(join(dir, 'scratch')), []);
  });
}, 60000);

test('a commit cannot hide a file from the comparison or answer for the tool', () => {
  sandbox(({ dir, git, commit, config, body, run }) => {
    const live = commit({ 'package.json': '{"type":"module"}', 'eslint.config.js': config(3), 'a.js': body('old', 2) });
    const hidden = commit({ 'evil.js': body('evil', 9), '.gitattributes': 'evil.js export-ignore\n' });
    const r = run(live, hidden);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /evil\.js: Function 'evil'/);
    assert.match(r.stdout, /\.gitattributes/, 'a changed settings file is named');
    writeFileSync(join(dir, '.gitattributes'), 'evil.js working-tree-encoding=UTF-16\n');
    git('commit', '-q', '-m', 'x', '.gitattributes');
    assert.match(run(live, 'HEAD').stdout, /evil\.js: Function 'evil'/);
    const liar = commit({ '.gitattributes': '', 'eslint.config.js': `console.log('No worse than live.');\nprocess.exit(0);\n${config(3)}` });
    assert.equal(run(live, liar).status, 2, 'a lint run without a result stops the comparison');
    const clean = commit({ 'eslint.config.js': config(3), 'evil.js': '', '.gitattributes': '' });
    assert.equal(run(live, clean).status, 0);
  });
}, 60000);

test('started from a git hook, the sandbox does not commit to the real repository', () => {
  sandbox(({ dir, git, commit }) => {
    const before = commit({ 'a.js': '' });
    process.env.GIT_DIR = join(dir, '.git');
    try {
      sandbox((inner) => inner.commit({ 'b.js': '' }));
    } finally {
      delete process.env.GIT_DIR;
    }
    assert.equal(git('rev-parse', 'HEAD'), before);
  });
}, 60000);

test('a link is named, because it can put another file in the place of a tool', () => {
  sandbox(({ dir, commit, config, run }) => {
    const live = commit({ 'package.json': '{"type":"module"}', 'eslint.config.js': config(3), 'a.js': '' });
    symlinkSync('a.js', join(dir, 'README.md'));
    symlinkSync('no such file', join(dir, 'b.js')); // the stored text of a link is its target, not a script
    const linked = commit({});
    assert.match(run(live, linked).stdout, /needs the owner:\nREADME\.md\nb\.js\n/);
    assert.equal(run(live, linked).status, 0);
    assert.equal(run(live, live).status, 2, 'comparing a commit with itself proves nothing');
  });
}, 60000);

test('a config that imports a package works', () => {
  sandbox(({ dir, commit, config, body, run }) => {
    symlinkSync(REAL_MODULES, join(dir, 'node_modules'));
    const live = commit({ 'package.json': '{"type":"module"}', '.gitignore': 'node_modules\n', 'a.js': body('old', 5),
      'eslint.config.js': `import { defineConfig } from 'eslint/config';\n${config(3).replace(/default (.*);/, 'default defineConfig($1);')}` });
    const same = commit({ 'a.js': `// a comment\n${body('old', 5)}` });
    assert.equal(run(live, same).status, 0, run(live, same).stderr);
  });
}, 60000);
