/**
 * Tabletop art (overhead 1440×900): Championship blue/black/red and the High Roller finishes. Each finish shares slugs and
 * anchor coordinates, so a table can switch felt without moving any overlay.
 */
import { FINISHES, finishUnlock, type Felt, type TableDef } from '../../shared/src/config.js';
import { store } from './store';

export const ART_W = 1440;
export const ART_H = 900;
const BASE = './assets/tabletops/';

export type Zone =
  | { shape: 'rect'; bounds: [number, number, number, number]; anchor?: [number, number] }
  | { shape: 'circle'; center: [number, number]; radius: number; anchor?: [number, number] }
  | { shape: 'polygon'; points: [number, number][]; anchor?: [number, number] };

interface ThemeManifest {
  tables: Record<string, { title: string; family: string; image: string; floorImage: string; width: number; height: number; zones: Record<string, Zone> }>;
}

const manifests = new Map<Felt, ThemeManifest>();

export async function loadTabletops(): Promise<void> {
  await Promise.all(
    FINISHES.map(({ id: felt }) => felt).map(async (felt) => {
      try {
        const res = await fetch(`${BASE}${felt}/manifest.json`);
        if (res.ok) {
          const m = (await res.json()) as ThemeManifest;
          for (const t of Object.values(m.tables)) spreadRows(t.zones);
          manifests.set(felt, m);
        }
      } catch {
        /* falls back to drawn tables */
      }
    }),
  );
}

export type FeltChoice = Felt | 'auto';
export const feltChoice = (): FeltChoice => {
  try {
    return (localStorage.getItem('gl.felt') as FeltChoice) || 'auto';
  } catch {
    return 'auto';
  }
};
export const setFeltChoice = (f: FeltChoice) => {
  try {
    localStorage.setItem('gl.felt', f);
  } catch {}
};

export const feltFor = (def: TableDef): Felt => {
  const c = feltChoice();
  if (c === 'auto' || !FINISHES.some((f) => f.id === c)) return def.felt;
  // A High Roller finish only applies while the bankroll meets its room limit.
  return (store.you?.bankroll ?? 0) >= finishUnlock(c) ? c : def.felt;
};

export function tableArt(def: TableDef, felt: Felt = feltFor(def)) {
  const t = manifests.get(felt)?.tables[def.art];
  if (!t) return null;
  return { url: `${BASE}${felt}/${t.image}`, floorUrl: `${BASE}${felt}/${t.floorImage}`, zones: t.zones };
}

/** Centre of a zone as a percentage of the art, for absolutely positioned overlays. */
export function zoneCenter(z: Zone): { x: number; y: number } {
  if (z.anchor) return { x: (z.anchor[0] / ART_W) * 100, y: (z.anchor[1] / ART_H) * 100 };
  if (z.shape === 'polygon') {
    const n = z.points.length;
    return { x: (z.points.reduce((a, p) => a + p[0], 0) / n / ART_W) * 100, y: (z.points.reduce((a, p) => a + p[1], 0) / n / ART_H) * 100 };
  }
  if (z.shape === 'circle') return { x: (z.center[0] / ART_W) * 100, y: (z.center[1] / ART_H) * 100 };
  const [x0, y0, x1, y1] = z.bounds;
  return { x: ((x0 + x1) / 2 / ART_W) * 100, y: ((y0 + y1) / 2 / ART_H) * 100 };
}

/** Rect zone as CSS percentages. */
export function zoneBox(z: Zone): { left: string; top: string; width: string; height: string } {
  if (z.shape === 'polygon') {
    const xs = z.points.map((p) => p[0]), ys = z.points.map((p) => p[1]);
    return pct(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
  }
  if (z.shape === 'circle') {
    const [cx, cy] = z.center;
    return pct(cx - z.radius, cy - z.radius, cx + z.radius, cy + z.radius);
  }
  return pct(...z.bounds);
}

/** Cards drawn on the felt are this much bigger than the printed card boxes. */
export const CARD_SCALE = 1.35;
/** Gap between neighbouring cards in a row, as a share of a card's width. */
const CARD_GAP = 0.1;

/** How far (in art pixels) each card slot's centre moves out from its row's centre so the bigger cards don't touch. */
const rowShift = new WeakMap<Zone, number>();

/**
 * Card slots come in numbered rows (community_1…5, local_hand_1…4, dealer_card_1…3). Bigger cards
 * would overlap, so each horizontal row is spread out from its middle until there's a small gap.
 */
function spreadRows(zones: Record<string, Zone>): void {
  const rows = new Map<string, { z: Zone & { shape: 'rect' }; cx: number; cy: number; w: number; h: number }[]>();
  for (const [key, z] of Object.entries(zones)) {
    if (z.shape !== 'rect' || !/_\d+$/.test(key) || !/card|hand|community|board/.test(key)) continue;
    const [x0, y0, x1, y1] = z.bounds;
    const prefix = key.replace(/_\d+$/, '');
    rows.set(prefix, [...(rows.get(prefix) ?? []), { z, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }]);
  }
  for (const row of rows.values()) {
    if (row.length < 2) continue;
    row.sort((a, b) => a.cx - b.cx);
    if (Math.max(...row.map((r) => r.cy)) - Math.min(...row.map((r) => r.cy)) > row[0].h / 2) continue; // not a horizontal row
    const step = (row[row.length - 1].cx - row[0].cx) / (row.length - 1);
    const need = row[0].w * CARD_SCALE * (1 + CARD_GAP);
    if (step <= 0 || step >= need) continue;
    const mid = (row[0].cx + row[row.length - 1].cx) / 2;
    const spread = need / step;
    for (const r of row) rowShift.set(r.z, (r.cx - mid) * (spread - 1));
  }
}

/** A card's box on the felt: the printed slot, enlarged by `scale` around its centre (moved out along its row). */
export function cardBox(z: Zone, scale = CARD_SCALE): { left: string; top: string; width: string; height: string } {
  const b = zoneBox(z);
  const [l, t, w, h] = [b.left, b.top, b.width, b.height].map(parseFloat);
  const dx = ((rowShift.get(z) ?? 0) / ART_W) * 100;
  return { left: `${l + dx - (w * (scale - 1)) / 2}%`, top: `${t - (h * (scale - 1)) / 2}%`, width: `${w * scale}%`, height: `${h * scale}%` };
}

const pct = (x0: number, y0: number, x1: number, y1: number) => ({
  left: `${(x0 / ART_W) * 100}%`,
  top: `${(y0 / ART_H) * 100}%`,
  width: `${((x1 - x0) / ART_W) * 100}%`,
  height: `${((y1 - y0) / ART_H) * 100}%`,
});
