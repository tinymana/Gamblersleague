/** Casino floor layout in isometric tile coordinates, shared so client and server agree. */
import { TABLES, type TableDef } from './config.js';

export const FLOOR = { w: 24, h: 29, spawn: { x: 12, y: 16 } };

/** Decorative/locked zones drawn on the floor. */
export const ZONES = [
  { id: 'card-pit', label: 'HOUSE CARD PIT', x0: 0, y0: 1, x1: 11, y1: 10, tint: 'red' as const },
  { id: 'high-limit', label: 'HIGH LIMIT RAIL · 10K', x0: 3, y0: 11, x1: 9, y1: 15, tint: 'red' as const },
  { id: 'poker', label: 'LIVE POKER ROOM', x0: 0, y0: 16, x1: 11, y1: 24, tint: 'red' as const },
  { id: 'wheel', label: 'WHEEL FLOOR', x0: 15, y0: 6, x1: 22, y1: 11, tint: 'blue' as const },
  { id: 'keno', label: 'KENO LOUNGE', x0: 15, y0: 1, x1: 22, y1: 5, tint: 'blue' as const },
  { id: 'dice', label: 'DICE PIT', x0: 15, y0: 13, x1: 22, y1: 19, tint: 'blue' as const },
  { id: 'pit-100', label: 'RANK 100 PIT · 100K', x0: 12, y0: 1, x1: 14, y1: 7, tint: 'silver' as const },
  { id: 'slots', label: 'SLOT ROW · RUNNING JACKPOT', x0: 15, y0: 20, x1: 23, y1: 24, tint: 'blue' as const },
  { id: 'back-room', label: 'BACK ROOM', x0: 12, y0: 25, x1: 23, y1: 28, tint: 'silver' as const },
];

export const footprint = (t: TableDef): { x: number; y: number }[] => {
  const out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push({ x: t.tile.x + dx, y: t.tile.y + dy });
  return out;
};

const BLOCKED = new Set<string>();
for (const t of TABLES) for (const p of footprint(t)) BLOCKED.add(`${p.x},${p.y}`);

export const isBlocked = (x: number, y: number): boolean => BLOCKED.has(`${Math.round(x)},${Math.round(y)}`);

export const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x <= FLOOR.w - 1 && y <= FLOOR.h - 1;

/** Ring of seat tiles around a table (distance 2), front first. */
const RING = [
  [-2, 1], [-1, 2], [0, 2], [1, 2], [2, 1], [2, -1], [-2, -1], [0, -2],
];
export function seatTile(t: TableDef, seat: number): { x: number; y: number } {
  const [dx, dy] = RING[seat % RING.length];
  return { x: t.tile.x + dx, y: t.tile.y + dy };
}

/** Tile next to a table where a walking player stops to inspect it. */
export const approachTile = (t: TableDef): { x: number; y: number } => ({ x: t.tile.x, y: t.tile.y + 2 });

/** The open floor tile nearest to (x, y): itself if it's free, else the closest one around it. */
export function nearestFree(x: number, y: number): { x: number; y: number } {
  const cx = Math.round(x), cy = Math.round(y);
  for (let r = 0; r <= FLOOR.w + FLOOR.h; r++) {
    let best: { x: number; y: number; d: number } | null = null;
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(nx, ny) || isBlocked(nx, ny)) continue;
      const d = dx * dx + dy * dy + (dy < 0 ? 0.5 : 0); // prefer the front of a table over behind it
      if (!best || d < best.d) best = { x: nx, y: ny, d };
    }
    if (best) return { x: best.x, y: best.y };
  }
  return { ...FLOOR.spawn };
}

/** Where you stand after getting up from a table: on the open floor right in front of it. */
export const standTile = (t: TableDef): { x: number; y: number } => {
  const a = approachTile(t);
  return nearestFree(a.x, a.y);
};

/** Breadth-first path on the tile grid (4-way), avoiding table footprints. */
export function findPath(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number }[] | null {
  const sx = Math.round(from.x), sy = Math.round(from.y);
  const tx = Math.round(to.x), ty = Math.round(to.y);
  if (!inBounds(tx, ty) || isBlocked(tx, ty)) return null;
  const k = (x: number, y: number) => y * FLOOR.w + x;
  const prev = new Map<number, number>();
  const q: [number, number][] = [[sx, sy]];
  prev.set(k(sx, sy), -1);
  while (q.length) {
    const [x, y] = q.shift()!;
    if (x === tx && y === ty) {
      const path: { x: number; y: number }[] = [];
      let cur = k(x, y);
      while (cur !== -1) {
        path.unshift({ x: cur % FLOOR.w, y: Math.floor(cur / FLOOR.w) });
        cur = prev.get(cur)!;
      }
      return path;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(nx, ny) || isBlocked(nx, ny) || prev.has(k(nx, ny))) continue;
      prev.set(k(nx, ny), k(x, y));
      q.push([nx, ny]);
    }
  }
  return null;
}
