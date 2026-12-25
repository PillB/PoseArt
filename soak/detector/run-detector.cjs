#!/usr/bin/env node
// Runs a real pose detector in real Chromium over a labelled image folder and
// writes one JSON line per image. Images and model files stay outside the
// repository; only aggregate metrics are ever committed.
//
//   node soak/detector/run-detector.cjs --images DIR --out FILE.jsonl \
//        --model mediapipe:/path/pose_landmarker_lite.task --mp /path/tasks-vision
//   ... --model app-heuristic          (the fallback shipped in js/solarize)
const fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto');
const { launch } = require('../lib/browser.cjs');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(__dirname, '../..');
const images = path.resolve(arg('images')), out = path.resolve(arg('out')), model = arg('model'), mp = arg('mp', '');
const limit = Number(arg('limit', 0)), pages = Number(arg('pages', 2));
const [kind, file] = model.split(/:(.*)/s);

function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p, base) : /\.(jpe?g|png)$/i.test(e.name) ? [path.relative(base, p)] : [];
  });
}
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html', '.jpg': 'image/jpeg', '.png': 'image/png' };
const mounts = { '/app/': ROOT, '/img/': images, '/mp/': mp, '/model/': file ? path.dirname(file) : ROOT };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><title>detector</title>'); }
  const m = Object.keys(mounts).find((k) => url.startsWith(k));
  const root = m && mounts[m] && path.resolve(mounts[m]);
  const p = root && path.resolve(root, url.slice(m.length));
  if (!p || !(p + path.sep).startsWith(root + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', TYPES[path.extname(p)] || 'application/octet-stream');
  fs.createReadStream(p).pipe(res);
});

async function init({ kind, modelFile }) {
  if (kind === 'mediapipe') {
    const v = await import('/mp/vision_bundle.mjs');
    const fs_ = await v.FilesetResolver.forVisionTasks('/mp/wasm');
    window.det = await v.PoseLandmarker.createFromOptions(fs_, { baseOptions: { modelAssetPath: '/model/' + modelFile, delegate: 'CPU' }, runningMode: 'IMAGE', numPoses: 1, minPoseDetectionConfidence: 0.5 });
    window.run = (img) => { const r = window.det.detect(img); return { landmarks: r.landmarks[0] || null }; };
  } else {
    const { FramePoseHeuristic } = await import('/app/js/solarize/frame-pose-heuristic.js');
    window.run = async (img) => {
      const h = new FramePoseHeuristic();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0);
      const r = await h.detect({ canvas: c, width: c.width, height: c.height, timestamp: 1 });
      return { keypoints: r.persons[0] ? r.persons[0].keypoints : null };
    };
  }
}
async function detect(src) {
  const img = new Image(); img.src = '/img/' + src.split('/').map(encodeURIComponent).join('/'); await img.decode();
  const t0 = performance.now(); const r = await window.run(img);
  return { w: img.naturalWidth, h: img.naturalHeight, ms: performance.now() - t0, ...r };
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  let files = walk(images); if (limit) files = files.filter((_, i) => i % Math.ceil(files.length / limit) === 0);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const w = fs.createWriteStream(out);
  const modelSha = file ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null;
  const browser = await launch();
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: pages }, async () => {
    const page = await browser.newPage(); await page.goto(base);
    await page.evaluate(init, { kind, modelFile: file && path.basename(file) });
    while (next < files.length) {
      const f = files[next++];
      try { w.write(JSON.stringify({ image: f, model: file ? path.basename(file) : kind, modelSha, ...(await page.evaluate(detect, f)) }) + '\n'); }
      catch (e) { failed++; w.write(JSON.stringify({ image: f, error: String(e.message).slice(0, 200) }) + '\n'); }
    }
  }));
  const version = browser.version(); await browser.close(); server.close(); await new Promise((r) => w.end(r));
  console.log(JSON.stringify({ out, images: files.length, failed, browser: version, modelSha }));
  process.exitCode = failed ? 1 : 0;
})().catch((e) => { console.error(e); process.exit(2); });
