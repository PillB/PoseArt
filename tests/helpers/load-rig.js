// Puts the app's real pose rig on globalThis, as index.html does in a browser
// (pose-skeleton-3d.js is a classic script loaded before the camera starts).
import { loadRig } from '../../soak/lib/load-app.mjs';

const { library, rig } = loadRig();
globalThis.PoseSkeleton3D = rig;
export { library, rig };
