// Parses the REVIEW-RESULT v1 block that every reviewer run must end with, and combines repeated runs
// of one role at one gate. The rules are in docs/process/REVIEW_ROLES.md section 7.
// It fails closed: a missing, duplicated or malformed block is "not reviewed", never approval.
//
//   node scripts/review/review-result.mjs card.json run1.txt [run2.txt ...]
//
// card.json: { "role", "gate", "artifact", "prompt-version", "model", "files": [...], "runs" }
// Exit code: 0 approved, with nothing left but low findings outside the scope; 1 something is still to do
// first (make the changes, verify the veto, or it was advice only); 2 not reviewed.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VERDICTS = new Set(['APPROVE', 'APPROVE WITH CHANGES', 'VETO', 'ADVICE ONLY']);
const REQUIRED = ['role', 'gate', 'artifact', 'prompt-version', 'verdict', 'findings'];
const CARD = ['role', 'gate', 'artifact', 'prompt-version'];
// Who may review what. A card outside these lists is refused, because no rule would apply to it. A test
// compares both with the matrix.
export const REVIEWERS = ['ARC', 'MKT', 'PRL', 'SEC', 'ADV', 'DOM', 'DSV', 'UXA', 'QRE'];
export const GATES = ['G0', 'G0b', 'G1', 'G2', 'G3a', 'G3b', 'G4', 'G4b', 'G5', 'G5a', 'G6', 'G7', 'G8', 'G9', 'G10'];
// Roles that decide or veto at a gate that asks for three runs. A test compares this with the matrix.
export const THREE_RUNS = { G2: ['ADV'], G5: ['ADV', 'DSV'] };
// Least to most severe. Disagreeing runs resolve to the most severe verdict (fail safe).
const SEVERITY = ['APPROVE', 'ADVICE ONLY', 'APPROVE WITH CHANGES', 'VETO'];
const FINDING = /^- \[(in-scope|out-of-scope)\] (critical|high|medium|low) \| [^|]+ \| [^|]+ \| [^|]+$/;
const VETO_CLASS = /^- \[in-scope\] (critical|high) /;
const EXIT = { APPROVE: 0, 'APPROVE WITH CHANGES': 1, 'ADVICE ONLY': 1, 'VERIFY VETO': 1, 'NOT REVIEWED': 2 };

const KEY = /^(role|gate|artifact|prompt-version|verdict|scope|findings): (.+)$/;
// Anything that looks like the start or end of a result, however it is written, but not a line that starts
// with the name of a file such as review-result.mjs.
const MARKER = /^\W*(END[-\s]*)?(REVIEW[-\s]*RESULT\b|[Rr]eview[-\s]*[Rr]esult[:\s]*v\d)/;

// Reads the block line by line. A line that is neither a known key nor a finding is an error and never
// skipped, because the skipped line may be the one that says "critical".
function readBody(body) {
  const f = {}, findings = [];
  for (const line of body.split('\n')) {
    const [, key, value] = KEY.exec(line) ?? [];
    if (key && key in f) return { error: `repeated key "${key}"` };
    if (key) f[key] = value.trim();
    else if (line.startsWith('- ')) findings.push(line);
    else return { error: `unreadable line "${line}"` };
  }
  return { f, findings };
}

function findingProblem(f, findings) {
  if (Number(f.findings) !== findings.length) return `findings says ${f.findings}, lists ${findings.length}`;
  const bad = findings.find((l) => !FINDING.test(l));
  return bad ? `bad finding line "${bad}"` : null;
}

function problems(f, findings) {
  const missing = REQUIRED.filter((k) => !f[k]);
  if (missing.length) return `missing ${missing.join(', ')}`;
  if (!VERDICTS.has(f.verdict)) return `unknown verdict "${f.verdict}"`;
  if (!/^[0-9a-f]{40}$/.test(f.artifact)) return 'artifact is not a full commit SHA';
  const bad = findingProblem(f, findings);
  if (bad) return bad;
  const vetoOk = f.scope && findings.some((l) => l.startsWith('- [in-scope]'));
  return f.verdict === 'VETO' && !vetoOk ? 'VETO needs a scope and an in-scope finding' : null;
}

// A line outside the block that gives a veto, such as "**Verdict:** VETO", "My verdict on G2: VETO" or "I veto
// this change". Other wordings are not caught, so the decider still reads the text.
const VETO_LINES = [
  /^\W*(\w+ ){0,3}(verdict|outcome|decision|recommendation)\b((?!\b(not|no|nothing|none|without|would|if|unless|than|to|approve)\b)[^\n.]){0,40}\bVETO\b/im,
  /^\W*(\w+ ){0,3}verdict\W+VETO\b/im, // also a heading with the veto on the next line
  /^\W*(VETO\W*($|\()|I veto\b)/m,
];
const SAYS_VETO = { test: (text) => VETO_LINES.some((line) => line.test(text)) };

export function parseVerdict(text) {
  const clean = String(text).replace(/\r\n/g, '\n').trimEnd();
  const blocks = [...clean.matchAll(/^REVIEW-RESULT v1\n([\s\S]*?)\nEND-REVIEW-RESULT$/gm)];
  if (blocks.length !== 1) return { ok: false, reason: `${blocks.length} result blocks, need exactly 1` };
  if (!clean.endsWith(blocks[0][0])) return { ok: false, reason: 'text after the result block' };
  const markers = clean.split('\n').filter((l) => MARKER.test(l)).length;
  if (markers !== 2) return { ok: false, reason: `${markers - 2} extra result marker outside the block` };
  const { error, f, findings } = readBody(blocks[0][1]);
  const contradiction = f?.verdict !== 'VETO' && SAYS_VETO.test(clean) ? 'the text says VETO and the block does not' : null;
  const reason = error ?? problems(f, findings) ?? contradiction;
  return reason ? { ok: false, reason } : { ok: true, ...f, findings };
}

const gatesOf = ({ gate }) => gate.split(',').map((g) => g.trim());

function checkCard(card) {
  const missing = [...CARD, 'model'].filter((k) => !card?.[k]);
  if (!card?.files?.length) missing.push('files');
  if (missing.length) throw new Error(`card needs ${missing.join(', ')}`);
  if (!REVIEWERS.includes(card.role)) throw new Error(`unknown role "${card.role}"`);
  const unknown = gatesOf(card).filter((g) => !GATES.includes(g));
  if (unknown.length) throw new Error(`unknown gate "${unknown[0]}", write them as "G1, G2"`);
  if (!Number.isInteger(card.runs) || card.runs < 1) throw new Error('card needs runs, the number of runs started');
}

// Only a low finding outside the scope leaves an approval clean.
const needsWork = (line) => !line.startsWith('- [out-of-scope] low ');

function worstVerdict(valid, findings) {
  const floor = findings.some(needsWork) ? SEVERITY.indexOf('APPROVE WITH CHANGES') : 0;
  return SEVERITY[Math.max(...valid.map((r) => SEVERITY.indexOf(r.verdict)), floor)];
}

// A run that names another role, gate, commit or prompt version is a broken run, not a result.
function readRun(text, card) {
  const run = parseVerdict(text);
  if (!run.ok) return run;
  const same = { ...run, gate: gatesOf(run).join() }, asked = { ...card, gate: gatesOf(card).join() };
  const off = CARD.filter((k) => same[k] !== asked[k]);
  return off.length ? { ok: false, reason: `a run does not match the run card (${off.join(', ')})` } : run;
}

function setProblems(texts, card) {
  const out = [];
  if (texts.length !== card.runs) out.push(`${texts.length} runs handed in, ${card.runs} started`);
  if (new Set(texts.map((t) => String(t).replace(/\s+/g, ' ').trim())).size !== texts.length) out.push('two runs are the same text');
  for (const gate of gatesOf(card)) {
    if (card.runs < 3 && THREE_RUNS[gate]?.includes(card.role)) out.push(`${card.role} needs 3 runs at ${gate}`);
  }
  return out;
}

// k runs that were all started with the same run card. A VETO in any valid run, or a finding that calls for
// one, goes to verification even if another run broke or is missing (a majority vote would drop real
// defects). Otherwise every started run must be present, distinct and valid, and the most severe verdict
// stands. The result carries all findings and the text of broken runs, so that the decider sees them.
export function combineRuns(texts, card) {
  checkCard(card);
  const runs = texts.map((t) => readRun(t, card));
  const valid = runs.filter((r) => r.ok);
  const broken = texts.filter((_, i) => !runs[i].ok).map(String);
  const reasons = [...runs.filter((r) => !r.ok).map((r) => r.reason), ...setProblems(texts, card)];
  if (broken.some((t) => SAYS_VETO.test(t))) reasons.push('a broken run says VETO: read it before any re-run');
  const findings = valid.flatMap((r) => r.findings);
  const unvoiced = valid.some((r) => r.verdict !== 'VETO' && r.findings.some((l) => VETO_CLASS.test(l)));
  if (unvoiced) reasons.push('a critical or high finding in scope calls for a veto, whatever the verdict line says');
  if (unvoiced || valid.some((r) => r.verdict === 'VETO')) return { outcome: 'VERIFY VETO', reasons, findings, broken };
  if (reasons.length) return { outcome: 'NOT REVIEWED', reasons, findings, broken };
  const agree = new Set(valid.map((r) => r.verdict)).size === 1;
  return {
    outcome: worstVerdict(valid, findings),
    reasons: agree ? [] : ['runs disagree: the most severe verdict stands'],
    findings,
    broken,
  };
}

function main([cardPath, ...runPaths]) {
  if (!cardPath || !runPaths.length) throw new Error('usage: review-result.mjs card.json run1.txt [run2.txt ...]');
  const card = JSON.parse(readFileSync(cardPath, 'utf8'));
  const result = combineRuns(runPaths.map((p) => readFileSync(p, 'utf8')), card);
  console.log(JSON.stringify(result, null, 2));
  return EXIT[result.outcome];
}

// realpathSync: started through a linked folder, the two paths differ and the tool would do nothing and exit 0.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
