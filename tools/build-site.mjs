/**
 * Assemble the public website for GitHub Pages into _site/:
 *   site/            → _site/          (landing page)
 *   client/dist/     → _site/play/     (the game)
 *   CHANGELOG.md     → _site/updates.json (dev notes)
 *
 *   npm run build && node tools/build-site.mjs      (the Pages workflow runs both)
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, '_site');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, 'site'), out, { recursive: true });
const game = join(root, 'client/dist');
if (existsSync(game)) cpSync(game, join(out, 'play'), { recursive: true });
else console.warn('client/dist missing: run `npm run build` first (the site will have no play/)');

// Dev notes: each "## x.y.z — Date · Title" section and its top-level bullets, as plain text.
const plain = (s) => s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
const notes = [];
let cur = null;
for (const line of readFileSync(join(root, 'CHANGELOG.md'), 'utf8').split('\n')) {
  const h = /^## (\S+) — ([^·]+?)(?: · (.+))?$/.exec(line);
  if (h) {
    cur = { version: h[1], dateText: h[2].trim(), title: h[3]?.trim() ?? `Version ${h[1]}`, items: [] };
    notes.push(cur);
    continue;
  }
  if (cur && /^- /.test(line)) cur.items.push(plain(line.slice(2)));
  else if (cur && /^ {2}\S/.test(line) && cur.items.length) cur.items[cur.items.length - 1] += ' ' + plain(line);
}
writeFileSync(join(out, 'updates.json'), JSON.stringify({ notes: notes.slice(0, 8) }, null, 1));
writeFileSync(join(out, '.nojekyll'), '');
if (process.env.GL_CNAME) writeFileSync(join(out, 'CNAME'), process.env.GL_CNAME + '\n');
console.log(`_site: landing page + ${existsSync(game) ? 'game at play/' : 'no game'} + ${notes.length} dev note(s) (latest ${notes[0]?.version})`);
