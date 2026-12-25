// Is this commit's lint worse than the one that is live now? Old functions still exceed the complexity
// ceiling, so `npm run lint` fails either way, and equal totals can hide one fixed and one new function.
// This compares error by error, first under the live commit's lint rules and then under the new ones, so a
// loosened rule does not help. It also names every changed file that can change what the checks do.
//
//   node scripts/review/lint-compare.mjs <live commit> [<commit>, default HEAD]
//
// Exit code: 0 no worse, 1 worse (each line names a file and an error), 2 the comparison did not run.
// ESLint configs are programs, so this runs code of both commits: read a commit from outside before you
// compare it. Before a release, start the tool from a checkout of the live commit with the packages
// installed there, and name both commits: started from the new one, the change brings its own judge.
// Limits: errors in functions without a name are matched by file and size, not by place, and a function
// moved to another file counts as new.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const COMPLEXITY = / has a complexity of (\d+)\..*/;
const SETTING = [
  /(^|\/)\./, // every file or folder whose name starts with a dot
  /(^|\/)[^/]+\.config\.[^/]+$/,
  /(^|\/)(vitest|vite)\.workspace\.[^/]+$/,
  /(^|\/)(package(-lock)?\.json|npm-shrinkwrap\.json|[^/]+\.lockb?|pnpm-[^/]+|eslint-suppressions\.json)$/,
  /(^|\/)node_modules(\/|$)/, // an installed tool that was committed would replace the real one
  /(^|\/)([jt]sconfig[^/]*\.json|pyproject\.toml|ruff\.toml|pytest\.(ini|toml)|tox\.ini|setup\.cfg|conftest\.py|requirements[^/]*)$/,
];
const PLAIN_IN_ROOT = /^(index\.html|favicon\.ico|LICENSE|[^/]+\.md)$/;
const PLAIN_FOLDERS = /^(js|css|gifs|icons|docs|scripts|tests|audit|audit_harness|audit_reports|artifacts|logs|qa_screenshots|Fixer Agent Instrucitons)\//;

/** Can this file change what the checks do? A new kind of file or a new folder in the root counts until it is listed. */
export const isSetting = (path) => SETTING.some((re) => re.test(path)) || !(PLAIN_IN_ROOT.test(path) || PLAIN_FOLDERS.test(path));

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

const git = (args, options) => execFileSync('git', args, { maxBuffer: 2 ** 30, stdio: 'pipe', ...options });

/** Every file of a commit, as { mode, id, path }. */
function tree(sha) {
  return git(['ls-tree', '-r', '-z', sha]).toString().split('\0').filter(Boolean).map((line) => {
    const [, mode, id, path] = /^(\d+) \w+ (\w+)\t([^]*)$/.exec(line);
    return { mode, id, path };
  });
}

const isLink = ({ mode }) => mode !== '100644' && mode !== '100755';

// Writes the scripts of a commit exactly as they are stored. Not `git archive` or a checkout: with both, a
// .gitattributes file can leave a file out or turn it into something that does not parse.
function unpack(commit, work, name) {
  const sha = git(['rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`]).toString().trim();
  const dir = join(work, name);
  const files = tree(sha);
  const scripts = files.filter((f) => !isLink(f) && /\.([cm]?[jt]sx?|json|html|css|vue|svelte)$/.test(f.path));
  const blobs = git(['cat-file', '--batch'], { input: scripts.map((f) => `${f.id}\n`).join('') });
  let at = 0;
  for (const { path } of scripts) {
    const start = blobs.indexOf('\n', at) + 1; // the line before each file is "<id> blob <size>"
    const end = start + Number(blobs.toString('latin1', at, start).trim().split(' ')[2]);
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), blobs.subarray(start, end));
    at = end + 1;
  }
  if (existsSync('node_modules') && !existsSync(join(dir, 'node_modules'))) symlinkSync(realpathSync('node_modules'), join(dir, 'node_modules'));
  return { sha, dir, files };
}

// The lint rules of both commits, the live ones first, each different file once.
function configs(dirs) {
  const files = dirs.flatMap((dir) => ['js', 'mjs', 'cjs'].map((ext) => join(dir, `eslint.config.${ext}`))).filter(existsSync);
  if (!files.length) throw new Error('neither commit has an eslint.config file');
  const seen = new Set();
  return files.filter((f) => !seen.has(readFileSync(f, 'utf8')) && seen.add(readFileSync(f, 'utf8')));
}

// In a process of its own, so that a config which stops the process or prints a result does not end the
// comparison. It can still falsify what is found under its own rules; the live rules run before it.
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

// Added, changed and removed settings files, and every link, because a link can put another file in their place.
function touchedSettings(before, after) {
  const [old, now] = [before, after].map((files) => new Map(files.map((f) => [f.path, f.mode + f.id])));
  const links = new Set([...before, ...after].filter(isLink).map((f) => f.path));
  return [...new Set([...old.keys(), ...now.keys()])]
    .filter((path) => old.get(path) !== now.get(path) && (links.has(path) || isSetting(path))).sort();
}

function compare([live, commit = 'HEAD']) {
  if (!live) throw new Error('usage: lint-compare.mjs <live commit> [<commit>]');
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'lint-compare-')));
  try {
    const [before, after] = [unpack(live, work, 'live'), unpack(commit, work, 'new')];
    if (before.sha === after.sha) throw new Error('both are the same commit: name the live one and the new one');
    const found = new Set();
    for (const config of configs([before.dir, after.dir])) {
      const [a, b] = [before, after].map(({ dir }) => lint(dir, config, join(work, 'result.json')));
      for (const line of worse(a, b)) found.add(line);
    }
    return report(live, found, touchedSettings(before.files, after.files));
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
