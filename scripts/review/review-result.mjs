// Parses the REVIEW-RESULT v1 block that every reviewer run must end with, and combines repeated runs
// of one role at one gate. The rules are in docs/process/REVIEW_ROLES.md section 7.
// It fails closed: a missing, duplicated or malformed block is "not reviewed", never approval.
//
//   node scripts/review/review-result.mjs card.json run1.txt [run2.txt ...]
//
// card.json: { "role", "gate", "artifact", "prompt-version", "model", "files": [...], "runs" }
// Exit code: 0 approved, 1 something is still to do first (make the changes, verify the veto, or it was
// advice only), 2 not reviewed.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const VERDICTS = new Set(['APPROVE', 'APPROVE WITH CHANGES', 'VETO', 'ADVICE ONLY']);
const REQUIRED = ['role', 'gate', 'artifact', 'prompt-version', 'verdict', 'findings'];
const CARD = ['role', 'gate', 'artifact', 'prompt-version'];
// Least to most severe. Disagreeing runs resolve to the most severe verdict (fail safe).
const SEVERITY = ['APPROVE', 'ADVICE ONLY', 'APPROVE WITH CHANGES', 'VETO'];
const FINDING = /^- \[(in-scope|out-of-scope)\] (critical|high|medium|low) \| [^|]+ \| [^|]+ \| [^|]+$/;
const EXIT = { APPROVE: 0, 'APPROVE WITH CHANGES': 1, 'ADVICE ONLY': 1, 'VERIFY VETO': 1, 'NOT REVIEWED': 2 };

function fields(body) {
  const out = {};
  for (const m of body.matchAll(/^([a-z-]+): (.+)$/gm)) {
    if (m[1] in out) return { repeated: m[1] };
    out[m[1]] = m[2].trim();
  }
  return out;
}

function findingProblem(f, findings) {
  if (Number(f.findings) !== findings.length) return `findings says ${f.findings}, lists ${findings.length}`;
  const bad = findings.find((l) => !FINDING.test(l));
  return bad ? `bad finding line "${bad}"` : null;
}

function problems(f, findings) {
  if (f.repeated) return `repeated key "${f.repeated}"`;
  const missing = REQUIRED.filter((k) => !f[k]);
  if (missing.length) return `missing ${missing.join(', ')}`;
  if (!VERDICTS.has(f.verdict)) return `unknown verdict "${f.verdict}"`;
  if (!/^[0-9a-f]{7,40}$/.test(f.artifact)) return 'artifact is not a commit SHA';
  const bad = findingProblem(f, findings);
  if (bad) return bad;
  const vetoOk = f.scope && findings.some((l) => l.startsWith('- [in-scope]'));
  return f.verdict === 'VETO' && !vetoOk ? 'VETO needs a scope and an in-scope finding' : null;
}

export function parseVerdict(text) {
  const clean = String(text).replace(/\r\n/g, '\n').trimEnd();
  const blocks = [...clean.matchAll(/^REVIEW-RESULT v1\n([\s\S]*?)\nEND-REVIEW-RESULT$/gm)];
  if (blocks.length !== 1) return { ok: false, reason: `${blocks.length} result blocks, need exactly 1` };
  if (!clean.endsWith('END-REVIEW-RESULT')) return { ok: false, reason: 'text after the result block' };
  const body = blocks[0][1];
  const f = fields(body);
  const findings = body.split('\n').filter((l) => l.startsWith('- '));
  const reason = problems(f, findings);
  return reason ? { ok: false, reason } : { ok: true, ...f, findings };
}

function checkCard(card) {
  const missing = [...CARD, 'model'].filter((k) => !card?.[k]);
  if (!card?.files?.length) missing.push('files');
  if (missing.length) throw new Error(`card needs ${missing.join(', ')}`);
  if (!Number.isInteger(card.runs) || card.runs < 1) throw new Error('card needs runs, the number of runs started');
}

// A finding inside the scope, or a serious one anywhere, rules out a clean approval.
const needsWork = (line) => /^- \[in-scope\]|^- \[out-of-scope\] (critical|high) /.test(line);

function worstVerdict(valid, findings) {
  const floor = findings.some(needsWork) ? SEVERITY.indexOf('APPROVE WITH CHANGES') : 0;
  return SEVERITY[Math.max(...valid.map((r) => SEVERITY.indexOf(r.verdict)), floor)];
}

// A run that names another role, gate, commit or prompt version is a broken run, not a result.
function readRun(text, card) {
  const run = parseVerdict(text);
  if (!run.ok) return run;
  const off = CARD.filter((k) => run[k] !== card[k]);
  return off.length ? { ok: false, reason: `a run does not match the run card (${off.join(', ')})` } : run;
}

function setProblems(texts, card) {
  const out = [];
  if (texts.length !== card.runs) out.push(`${texts.length} runs handed in, ${card.runs} started`);
  if (new Set(texts.map((t) => String(t).trim())).size !== texts.length) out.push('two runs are the same text');
  return out;
}

// k runs that were all started with the same run card. A valid VETO in any run goes to verification even
// if another run broke or is missing (a majority vote would drop real defects). Otherwise every started
// run must be present, distinct and valid, and the most severe verdict stands. The result carries all
// findings, so that the decider sees them whatever the outcome.
export function combineRuns(texts, card) {
  checkCard(card);
  const runs = texts.map((t) => readRun(t, card));
  const valid = runs.filter((r) => r.ok);
  const reasons = [...runs.filter((r) => !r.ok).map((r) => r.reason), ...setProblems(texts, card)];
  const findings = valid.flatMap((r) => r.findings);
  if (valid.some((r) => r.verdict === 'VETO')) return { outcome: 'VERIFY VETO', reasons, findings };
  if (reasons.length) return { outcome: 'NOT REVIEWED', reasons, findings };
  const agree = new Set(valid.map((r) => r.verdict)).size === 1;
  return {
    outcome: worstVerdict(valid, findings),
    reasons: agree ? [] : ['runs disagree: the most severe verdict stands'],
    findings,
  };
}

function main([cardPath, ...runPaths]) {
  if (!cardPath || !runPaths.length) throw new Error('usage: review-result.mjs card.json run1.txt [run2.txt ...]');
  const card = JSON.parse(readFileSync(cardPath, 'utf8'));
  const result = combineRuns(runPaths.map((p) => readFileSync(p, 'utf8')), card);
  console.log(JSON.stringify(result, null, 2));
  return EXIT[result.outcome];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
