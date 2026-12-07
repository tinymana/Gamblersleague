// Local development: game server (auto-restarts) + Vite client with hot reload.
// Open http://localhost:5173 — Vite proxies /ws to the server on :8787.
import { spawn } from 'node:child_process';
const run = (name, args) => {
  const p = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => process.stdout.write(String(d).split('\n').filter(Boolean).map((l) => `[${name}] ${l}\n`).join('')));
  return p;
};
const procs = [
  run('server', ['--import', 'tsx', '--watch', 'server/src/index.ts']),
  run('client', ['node_modules/vite/bin/vite.js', '--config', 'client/vite.config.ts']),
];
const stop = () => { for (const p of procs) p.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
