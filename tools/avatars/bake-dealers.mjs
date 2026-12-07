// Bake the dealers' floor sprites from the player models: the standing idle frame in each of the
// 8 directions, with the shirt in the dealer uniforms (ivory main floor, black poker room, gold High Limit).
//   node tools/avatars/bake-dealers.mjs
// Uses tools/avatars/bake.html (the same rig and camera as the players' sheets). Output:
// client/public/assets/dealers-floor/<model>-<uniform>.webp (one column × 8 rows) and
// client/src/floor/dealerSheets.json. Needs Chrome (Playwright) and Python with Pillow.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODELS = ['man-1', 'man-2', 'man-3', 'man-4', 'woman-1', 'woman-2'];
const UNIFORMS = ['ivory', 'black', 'gold'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.fbx': 'application/octet-stream' };
const server = createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(0);
const port = server.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
let pageError = null;
page.on('pageerror', (e) => { console.log('page error:', e.message); pageError = e; });
const outDir = path.join(ROOT, 'client/public/assets/dealers-floor');
fs.mkdirSync(outDir, { recursive: true });
const sheets = {};
for (const model of MODELS) {
  for (const uniform of UNIFORMS) {
    const q = new URLSearchParams({ mode: 'bake', model: `../../art/models/${model}.glb`, walk: 'Walking', idle: 'mx_Idle', team: uniform, frames: '0' });
    pageError = null;
    await page.goto(`http://localhost:${port}/tools/avatars/bake.html?${q}`);
    const deadline = Date.now() + 900_000;
    while (!(await page.evaluate(() => window.ready === true))) {
      if (pageError) throw pageError;
      if (Date.now() > deadline) throw new Error('bake timed out');
      await new Promise((r) => setTimeout(r, 250));
    }
    const out = await page.evaluate(() => window.out);
    const png = path.join('/tmp', `dealer-${model}-${uniform}.png`);
    fs.writeFileSync(png, Buffer.from(out.atlas.split(',')[1], 'base64'));
    const webp = path.join(outDir, `${model}-${uniform}.webp`);
    execFileSync('python3', ['-c', `from PIL import Image; Image.open(${JSON.stringify(png)}).save(${JSON.stringify(webp)}, 'WEBP', quality=88, method=6)`]);
    fs.rmSync(png);
    const m = out.meta;
    sheets[`${model}-${uniform}`] = { url: `assets/dealers-floor/${model}-${uniform}.webp`, frameWidth: m.frameWidth, frameHeight: m.frameHeight, originY: m.originY, scale: m.scale };
    console.log(`baked ${model}-${uniform}`);
  }
}
fs.writeFileSync(path.join(ROOT, 'client/src/floor/dealerSheets.json'), JSON.stringify(sheets, null, 2) + '\n');
await browser.close();
server.close();
