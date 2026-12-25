// The policy is only useful if an agent finds it: one agent.md, a CLAUDE.md that leads to it, no dead links.
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { matches, read, ROOT } from './doc.js';

const policyFiles = (names) => names.filter((n) => /^agent\.md$/i.test(n));
const links = (md) => [...md.replace(/```[\s\S]*?```/g, '').matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)].map((m) => m[1]);
const deadLinks = (path) => links(read(path)).filter((l) => !existsSync(new URL(l, new URL(path, ROOT))));

test('fixture: a second policy file and a local link are recognised', () => {
  assert.deepEqual(policyFiles(['AGENT.md', 'agent.md', 'AGENTS.md']), ['AGENT.md', 'agent.md']);
  assert.deepEqual(links('[a](docs/x.md#part) [b](https://e.org/y.md) [c](#z)'), ['docs/x.md']);
});

test('there is exactly one policy file, whatever its letter case', () => {
  assert.deepEqual(policyFiles(readdirSync(ROOT)), ['agent.md']);
});

test('CLAUDE.md leads to the policy, and the policy to the roles', () => {
  assert.ok(links(read('CLAUDE.md')).some((l) => /^(\.\/)?agent\.md$/.test(l)), 'CLAUDE.md does not link agent.md');
  assert.ok(links(read('agent.md')).includes('docs/process/REVIEW_ROLES.md'), 'agent.md does not link the roles');
});

test('no local link in the review documents is dead', () => {
  const docs = ['agent.md', 'CLAUDE.md', 'docs/ROUNDS.md', 'docs/TRADEOFFS.md', 'docs/RESEARCH.md', ...matches('docs/process/**/*.md')];
  for (const doc of docs) assert.deepEqual(deadLinks(doc), [], doc);
});
