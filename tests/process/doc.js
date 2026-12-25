// Shared readers for the structure tests of the review documents.
import * as fs from 'node:fs';

export const ROOT = new URL('../../', import.meta.url);
export const read = (path) => fs.readFileSync(new URL(path, ROOT), 'utf8');

export function matches(pattern) {
  if (!fs.globSync) throw new Error('fs.globSync is missing: these tests need Node 22 or newer');
  return fs.globSync(pattern, { cwd: ROOT });
}

/** The text of "## <n>. <heading>" up to the next level-2 heading, or '' when it is missing. */
export function section(md, heading) {
  const start = md.search(new RegExp(`^## \\d+\\. ${heading}`, 'm'));
  if (start < 0) return '';
  const rest = md.slice(start + 1);
  const end = rest.search(/\n## /);
  return end < 0 ? rest : rest.slice(0, end);
}

export const rows = (text) => text.split('\n').filter((l) => l.startsWith('|') && !/^\|[-| :]+\|$/.test(l))
  .map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));
