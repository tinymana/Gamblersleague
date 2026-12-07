// Bake an isometric avatar sprite sheet from a static Meshy model plus Mixamo clips.
//
//   node tools/avatars/bake.mjs <name> <model.glb> <idleClip> <style>=<walkClip> ...
//   node tools/avatars/bake.mjs golfer-male art/models/golfer-male.glb mx_Idle \
//     walk=Walking happy=Happy_Walk sad=Sad_Walk strut=Strut_Walking
//   add --check for big rig-check renders of the first style in /tmp/avatar-check
//
// Clips are read from art/animations/<clip>.fbx. Output: client/public/assets/avatars/<name>/
// <style>.webp (8 rows: S SE E NE N NW W SW; 12 walk frames + 1 idle per row), and the sheet's
// entry in client/src/floor/avatarSheets.json, which the floor reads.
// Needs Chrome (Playwright) and Python with Pillow for the WebP step.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const args = process.argv.slice(2);
const check = args.includes('--check');
const pos = args.filter((a) => !a.startsWith('--') && !a.includes('='));
const [name = 'golfer-male', model = 'art/models/golfer-male.glb', idle = 'mx_Idle'] = pos;
const styles = Object.fromEntries(args.filter((a) => a.includes('=')).map((a) => a.split('=')));
if (!Object.keys(styles).length) styles.walk = 'Walking';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.fbx': 'application/octet-stream' };

const server = createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(0);
const port = server.address().port;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage();
page.on('console', (m) => { if (m.text().startsWith('LOG') || m.type() === 'error') console.log(m.text()); });
page.on('pageerror', (e) => console.log('page error:', e.message));
async function render(walk) {
  const q = new URLSearchParams({ mode: check ? 'check' : 'bake', model: `../../${model}`, walk, idle });
  await page.goto(`http://localhost:${port}/tools/avatars/bake.html?${q}`);
  await page.waitForFunction(() => window.ready, null, { timeout: 900_000 });
  return page.evaluate(() => window.out);
}
const results = {};
for (const [style, clip] of Object.entries(styles)) {
  results[style] = await render(clip);
  if (check) break;
}
await browser.close();
server.close();

const png = (url) => Buffer.from(url.split(',')[1], 'base64');
if (check) {
  const out = Object.values(results)[0];
  fs.mkdirSync('/tmp/avatar-check', { recursive: true });
  for (const [n, u] of out.shots) fs.writeFileSync(`/tmp/avatar-check/${n}.png`, png(u));
  console.log('check renders in /tmp/avatar-check');
} else {
  const dir = path.join(ROOT, 'client/public/assets/avatars', name);
  fs.mkdirSync(dir, { recursive: true });
  const indexFile = path.join(ROOT, 'client/src/floor/avatarSheets.json');
  const index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : {};
  const first = Object.values(results)[0].meta;
  const entry = {
    model, idle,
    frameWidth: first.frameWidth, frameHeight: first.frameHeight, originY: first.originY, scale: first.scale,
    walkFrames: first.walkFrames, cols: first.cols, dirs: first.dirs, pixelsPerMetre: first.pixelsPerMetre,
    styles: { ...(index[name]?.styles ?? {}) },
  };
  for (const [style, out] of Object.entries(results)) {
    const tmp = path.join(dir, `${style}.png`);
    fs.writeFileSync(tmp, png(out.atlas));
    execFileSync('python3', ['-c', `from PIL import Image; Image.open(${JSON.stringify(tmp)}).save(${JSON.stringify(path.join(dir, `${style}.webp`))}, 'WEBP', quality=88, method=6)`]);
    fs.rmSync(tmp);
    entry.styles[style] = { clip: styles[style], url: `assets/avatars/${name}/${style}.webp`, cycleSeconds: out.meta.walkCycleSeconds, strideMetres: out.meta.strideMetres };
    console.log(`baked ${name}/${style} from ${styles[style]}`);
  }
  index[name] = entry;
  fs.writeFileSync(indexFile, JSON.stringify(index, null, 2) + '\n');
}
