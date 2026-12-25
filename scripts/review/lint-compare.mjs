// Is this commit's lint worse than the one that is live now? Old functions still exceed the complexity
// ceiling, so `npm run lint` fails either way, and equal totals can hide one fixed and one new function.
// This compares error by error, first under the live commit's lint rules and then under the new ones, so a
// loosened rule does not help. It also names every changed file that can change what the checks do.
//
//   node scripts/review/lint-compare.mjs <live commit> [<commit>, default HEAD]
//
// Exit code: 0 no worse, 1 worse (each line names a file and an error), 2 the comparison did not run.
// ESLint configs are programs, so this runs code of both commits: read a commit from outside before you
// compare it, and start the tool from the live commit's copy when the change touches this folder.
// Limits: errors in functions without a name are matched by file and size, not by place, and a function
// moved to another file counts as new.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const COMPLEXITY = / has a complexity of (\d+)\..*/;
const SETTING = [
  /(^|\/)\./, // every file or folder whose name starts with a dot
  /(^|\/)[^/]+\.config\.[^/]+$/,
  /(^|\/)(vitest|vite)\.workspace\.[^/]+$/,
  /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|bun\.lockb?|yarn\.lock|pnpm-[^/]+|eslint-suppressions\.json)$/,
  /(^|\/)([jt]sconfig[^/]*\.json|pyproject\.toml|ruff\.toml|pytest\.ini|tox\.ini|setup\.cfg|conftest\.py|requirements[^/]*)$/,
];
const PLAIN_IN_ROOT = /^(index\.html|favicon\.ico|LICENSE|[^/]+\.md)$/;

/** Can this file change what the checks do? A new kind of file in the root folder counts until it is listed. */
export const isSetting = (path) => SETTING.some((re) => re.test(path)) || (!path.includes('/') && !PLAIN_IN_ROOT.test(path));

// "file: error" -> sizes, largest first. The size is the complexity, or 0 for other rules.
function errorsByKey(files) {
  const out = new Map();
  for (const { path, messages } of files) {
    for (const m of messages.filter((x) => x.severity === 2)) {
      const size = m.ruleId === 'complexity' ? Number(COMPLEXITY.exec(m.message)?.[1] ?? 0) : 0;
      const key = `${path}: ${m.message.replace(COMPLEXITY, '')} (${m.ruleId ?? 'not linted'})`;
      out.set(key, [...(out.get(key) ?? []), size].sort((a, b) => b - a));
    }
  }
  return out;
}

/** The errors in `head` that `live` does not have, or has in a smaller size. */
export function worse(live, head) {
  const before = errorsByKey(live);
  return [...errorsByKey(head)].flatMap(([key, sizes]) => sizes
    .filter((size, i) => !(size <= before.get(key)?.[i]))
    .map((size) => (size ? `${key} ${size}` : key)));
}

const git = (args, env) => execFileSync('git', args, { maxBuffer: 2 ** 30, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, ...env } }).trim();

// Not `git archive`: it leaves out what the commit marks as export-ignore.
function checkout(commit, work, name) {
  const sha = git(['rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`]);
  const dir = join(work, name);
  mkdirSync(dir);
  const env = { GIT_INDEX_FILE: join(work, `${name}.index`) };
  git(['read-tree', sha], env);
  git(['checkout-index', '--all', `--prefix=${dir}/`], env);
  if (existsSync('node_modules') && !existsSync(join(dir, 'node_modules'))) symlinkSync(realpathSync('node_modules'), join(dir, 'node_modules'));
  return { sha, dir };
}

// The lint rules of both commits, the live ones first, each different file once.
function configs(dirs) {
  const files = dirs.flatMap((dir) => ['js', 'mjs', 'cjs'].map((ext) => join(dir, `eslint.config.${ext}`))).filter(existsSync);
  if (!files.length) throw new Error('neither commit has an eslint.config file');
  const seen = new Set();
  return files.filter((f) => !seen.has(readFileSync(f, 'utf8')) && seen.add(readFileSync(f, 'utf8')));
}

// In a process of its own, so that a config which stops the process or prints a result decides nothing.
function lint(dir, config, out) {
  rmSync(out, { force: true });
  execFileSync(process.execPath, [SELF, '--lint', dir, config, out], { stdio: 'pipe' });
  return JSON.parse(readFileSync(out, 'utf8'));
}

async function lintHere([dir, overrideConfigFile, out]) {
  const { ESLint } = await import('eslint');
  const results = await new ESLint({ cwd: dir, overrideConfigFile }).lintFiles(['.']);
  writeFileSync(out, JSON.stringify(results.map((r) => ({ path: r.filePath.slice(dir.length + 1), messages: r.messages }))));
  return 0;
}

function report(live, found, settings) {
  if (settings.length) console.log(`This change touches files that can change what the checks do. It is guarded and needs the owner:\n${settings.join('\n')}\n`);
  console.log(found.size ? `Worse than ${live}:\n${[...found].join('\n')}` : `No worse than ${live}.`);
  return found.size ? 1 : 0;
}

function compare([live, commit = 'HEAD']) {
  if (!live) throw new Error('usage: lint-compare.mjs <live commit> [<commit>]');
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'lint-compare-')));
  try {
    const [before, after] = [checkout(live, work, 'live'), checkout(commit, work, 'new')];
    const found = new Set();
    for (const config of configs([before.dir, after.dir])) {
      const [a, b] = [before, after].map(({ dir }) => lint(dir, config, join(work, 'result.json')));
      for (const line of worse(a, b)) found.add(line);
    }
    const changed = git(['diff', '--name-only', '--no-renames', '-z', before.sha, after.sha]).split('\0');
    return report(live, found, changed.filter((path) => path && isSetting(path)));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// realpathSync: started through a linked folder, the two paths differ and the tool would do nothing and exit 0.
if (process.argv[1] && realpathSync(process.argv[1]) === SELF) {
  const args = process.argv.slice(2);
  try {
    process.exitCode = args[0] === '--lint' ? await lintHere(args.slice(1)) : compare(args);
  } catch (error) {
    console.error(`not compared: ${error.message}`);
    process.exitCode = 2;
  }
}
