// Is this commit's lint worse than the one that is live now? Old functions still exceed the complexity
// ceiling, so `npm run lint` fails either way, and equal totals can hide one fixed and one new function.
// This compares error by error, under the lint rules of both commits, so a loosened rule does not help.
//
//   node scripts/review/lint-compare.mjs <live commit> [<commit>, default HEAD]
//
// Exit code: 0 no worse, 1 worse (each line names a file and an error), 2 the comparison did not run.
// Limits: errors in functions without a name are matched by file and size, not by place, and a function
// moved to another file counts as new.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const COMPLEXITY = / has a complexity of (\d+)\..*/;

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

function checkout(commit) {
  const git = (args, options) => execFileSync('git', args, { maxBuffer: 2 ** 31 - 1, stdio: ['pipe', 'pipe', 'pipe'], ...options });
  const sha = git(['rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`]).toString().trim();
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'lint-compare-')));
  execFileSync('tar', ['-x', '-C', dir], { input: git(['archive', sha]) });
  return dir;
}

async function lint(dir, overrideConfigFile) {
  const { ESLint } = await import('eslint');
  const results = await new ESLint({ cwd: dir, overrideConfigFile }).lintFiles(['.']);
  if (!results.length) throw new Error(`nothing was linted in ${dir}`);
  return results.map((r) => ({ path: r.filePath.slice(dir.length + 1), messages: r.messages }));
}

async function main([live, commit = 'HEAD']) {
  if (!live) throw new Error('usage: lint-compare.mjs <live commit> [<commit>]');
  const dirs = [];
  try {
    for (const c of [live, commit]) dirs.push(checkout(c));
    const found = new Set();
    for (const rules of dirs) {
      const [before, after] = await Promise.all(dirs.map((dir) => lint(dir, join(rules, 'eslint.config.js'))));
      for (const line of worse(before, after)) found.add(line);
    }
    console.log(found.size ? `Worse than ${live}:\n${[...found].join('\n')}` : `No worse than ${live}.`);
    return found.size ? 1 : 0;
  } finally {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  }
}

// realpathSync: started through a linked folder, the two paths differ and the tool would do nothing and exit 0.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2)).catch((error) => {
    console.error(`not compared: ${error.message}`);
    return 2;
  });
}
