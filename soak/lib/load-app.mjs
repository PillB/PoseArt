// Loads the app's real classic scripts (pose library + 3D rig) in an isolated
// VM context so evaluations run against shipped source, never a copy.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
export const hashFile = (rel) => sha256(fs.readFileSync(path.join(ROOT, rel)));

function stubElement() {
  const el = { style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, setAttribute() {} };
  return el;
}

export function loadRig(root = ROOT) {
  const document = { createElement: stubElement, head: stubElement(), body: stubElement(), getElementById: () => null, addEventListener() {} };
  const ctx = { console, document, performance, requestAnimationFrame: () => 0, cancelAnimationFrame() {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  vm.runInContext(read('js/poses-data.js') + '\n;globalThis.__LIB = POSES_LIBRARY;', ctx);
  vm.runInContext(read('js/pose-skeleton-3d.js') + '\n;globalThis.__RIG = window.PoseSkeleton3D;', ctx);
  return { library: ctx.__LIB, rig: ctx.__RIG };
}
