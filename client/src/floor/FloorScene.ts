/**
 * The shared casino floor: a compact isometric room drawn with Phaser graphics.
 * Rendering only — positions and seating come from the server.
 */
import Phaser from 'phaser';
import { TABLES, roomById, tableById, type TableDef } from '../../../shared/src/config.js';
import { FLOOR, ZONES, approachTile, findPath, inBounds, isBlocked, seatTile } from '../../../shared/src/floor.js';
import { mateAvatar, teammateById } from '../../../shared/src/teammates.js';
import { DEALER_VOICE } from '../../../shared/src/voiceLines.js';
import { moodFor } from '../../../shared/src/mood.js';
import type { FloorPlayer } from '../../../shared/src/protocol.js';
import { WHEEL_ORDER, colorOf } from '../../../shared/src/roulette.js';
import { store, toast } from '../store';
import { audio } from '../audio';
import { keepError } from '../report';
import { tableArt } from '../tabletops';
import avatarSheets from './avatarSheets.json';
import dealerSheets from './dealerSheets.json';

export const TW = 96;
export const TH = 48;
export const iso = (x: number, y: number) => ({ sx: (x - y) * (TW / 2), sy: (x + y) * (TH / 2) });
const fromScreen = (sx: number, sy: number) => ({ x: (sx / (TW / 2) + sy / (TH / 2)) / 2, y: (sy / (TH / 2) - sx / (TW / 2)) / 2 });

const RED = 0xff2d45;
const BLUE = 0x2f8cff;
const SILVER = 0xe9edf3;
const SPEED = 3.4; // tiles per second

export interface FloorHooks {
  openTable(id: string): void;
  sendMove(x: number, y: number): void;
  inputBlocked(): boolean;
  /** Stand up from your seat (now, or after the hand in progress). */
  leaveSeat(): void;
}

interface Avatar {
  c: Phaser.GameObjects.Container;
  ring: Phaser.GameObjects.Graphics;
  sprite: Phaser.GameObjects.Sprite;
  label: Phaser.GameObjects.Text;
  model: AvatarModel;
  /** Sheet style shown (e.g. red-happy) and the one wanted once it has loaded. */
  style: string;
  want: string;
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** Last drawn tile position, for facing. */
  px: number;
  py: number;
  /** Walk-cycle position in frames. */
  phase: number;
  /** Facing, 0..7 = S SE E NE N NW W SW. */
  dir: number;
}

/**
 * Player bodies: the studio's Meshy player models, rigged to Mixamo and baked by
 * tools/avatars/bake.mjs into 8-direction isometric sheets — one per team shirt × walk mood
 * (red/blue × sad/walk/happy/strut, plus a white walk before a team is picked). Sheets load the
 * first time someone on the floor needs them.
 */
interface SheetStyle {
  url: string;
  strideMetres: number;
}
interface AvatarModel {
  name: string;
  frameWidth: number;
  frameHeight: number;
  originY: number;
  scale: number;
  walkFrames: number;
  cols: number;
  styles: Record<string, SheetStyle>;
}
const AVATAR_MODELS = new Map<string, AvatarModel>(
  Object.entries(avatarSheets as Record<string, Omit<AvatarModel, 'name'>>).map(([name, m]) => [name, { name, ...m }]),
);
/** Seat spots for teammates around a table (ring index; the front-centre spot stays free for walking up). */
const MATE_SPOTS = [5, 6, 4, 0, 1, 3, 7];
const modelFor = (p: FloorPlayer): AvatarModel => AVATAR_MODELS.get(p.avatar) ?? AVATAR_MODELS.values().next().value!;
/** The sheet for this player's shirt and mood, falling back to a plain walk. */
function styleFor(m: AvatarModel, p: FloorPlayer): string {
  const team = p.team ?? 'none';
  for (const k of [`${team}-${p.mood ?? 'walk'}`, `${team}-walk`, 'none-walk']) if (m.styles[k]) return k;
  return Object.keys(m.styles)[0];
}
const sheetKey = (m: AvatarModel, style: string) => `av-${m.name}-${style}`;

/** Dealer sheets (tools/avatars/bake-dealers.mjs): the player bodies standing idle, one frame per direction, in uniform. */
interface DealerSheet { url: string; frameWidth: number; frameHeight: number; originY: number; scale: number }
const DEALER_SHEETS = dealerSheets as Record<string, DealerSheet>;
const DEALER_BODIES = { man: ['man-1', 'man-2', 'man-3', 'man-4'], woman: ['woman-1', 'woman-2'] };
/** Frame row (px) where a dealer sprite is cut: just under the shirt hem. */
const DEALER_WAIST_FRAME_Y = 100;
/** How far above a table's centre the dealer's cut sits (world px): on the back rail. */
const DEALER_RAIL = 40;
const hashOf = (s: string) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 9973; return h; };
/**
 * Which body and uniform a table's dealer wears: a man or a woman by their voice, a body picked by the
 * table, and the uniform by portrait (ivory on the main floor 01–12, black in the poker room 13–20, gold for High Limit 21–32).
 */
export function dealerSheetFor(def: TableDef): string | null {
  if (!def.dealer) return null;
  const n = Number(/(\d+)$/.exec(def.dealer.portrait ?? '')?.[1] ?? 0);
  const uniform = n >= 21 ? 'gold' : n >= 13 ? 'black' : 'ivory';
  const bodies = (DEALER_VOICE[def.id] ?? '').startsWith('dealer-woman') ? DEALER_BODIES.woman : DEALER_BODIES.man;
  const key = `${bodies[hashOf(def.id) % bodies.length]}-${uniform}`;
  return DEALER_SHEETS[key] ? key : null;
}

/** One floor tile edge in metres at the sprites' scale (52 px per metre on 96×48 tiles). */
const TILE_METRES = TW / Math.SQRT2 / 52;

/** Facing index from a step on the tile grid: 0 S (toward the viewer), clockwise through SE, E … SW. */
export function facing(dx: number, dy: number): number {
  const right = dx - dy, toward = dx + dy;
  return ((Math.round(Math.atan2(right, toward) / (Math.PI / 4)) % 8) + 8) % 8;
}

interface TableObj {
  def: TableDef;
  glow: Phaser.GameObjects.Graphics;
  badge: Phaser.GameObjects.Text;
}

export class FloorScene extends Phaser.Scene {
  private hooks!: FloorHooks;
  private avatars = new Map<string, Avatar>();
  private tableObjs: TableObj[] = [];
  private me = { x: FLOOR.spawn.x, y: FLOOR.spawn.y };
  private path: { x: number; y: number }[] = [];
  private pathTarget: string | null = null;
  private lastSent = { x: -1, y: -1, at: 0 };
  private seatMismatchSince = 0;
  private frameErrors = 0;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private unsubs: (() => void)[] = [];
  private seatedAt: string | null = null;
  private loadingSheets = new Set<string>();
  /** Where to walk once you've stood up (you tapped the floor while seated). */
  private pendingWalk: { x: number; y: number; then: string | null } | null = null;
  private leaveAskedAt = 0;

  constructor() {
    super('floor');
  }

  init(data: { hooks: FloorHooks }) {
    this.hooks = data.hooks;
  }

  preload() {
    // Sheets for whoever is already here; anyone else's load when they show up.
    for (const p of store.players) {
      const m = modelFor(p);
      const style = styleFor(m, p);
      this.load.spritesheet(sheetKey(m, style), m.styles[style].url, { frameWidth: m.frameWidth, frameHeight: m.frameHeight });
    }
    for (const [key, sh] of Object.entries(DEALER_SHEETS)) this.load.spritesheet(`dl-${key}`, sh.url, { frameWidth: sh.frameWidth, frameHeight: sh.frameHeight });
    for (const def of TABLES) {
      const art = tableArt(def);
      if (art) this.load.image(`felt-${def.id}`, art.floorUrl);
      if (def.cabinet) this.load.image(`cab-${def.id}`, `assets/slots/cabinets/league-${def.cabinet}-floor.webp`);
    }
  }

  /**
   * Lay an overhead tabletop flat on the isometric floor: rotate 45° inside a container squashed
   * to half height, which is exactly the tile projection.
   */
  private feltOnFloor(def: TableDef, depth: number, tilesWide: number): boolean {
    const key = `felt-${def.id}`;
    if (!this.textures.exists(key)) return false;
    const p = iso(def.tile.x, def.tile.y);
    const unit = TW / Math.SQRT2; // one tile edge in un-projected pixels
    const tex = this.textures.get(key).getSourceImage() as HTMLImageElement;
    const scale = (tilesWide * unit) / tex.width;
    for (const [dy, shadow] of [[14, true], [0, false]] as const) {
      const outer = this.add.container(p.sx, p.sy + dy).setScale(1, 0.5).setDepth(depth - (shadow ? 1 : 0));
      const img = this.add.image(0, 0, key).setScale(scale).setRotation(Math.PI / 4);
      if (shadow) img.setTint(0x000000).setAlpha(0.85);
      else img.setAlpha(def.playable ? 1 : 0.6);
      outer.add(img);
    }
    return true;
  }

  create() {
    if (store.you) this.me = { x: store.you.x, y: store.you.y };
    this.seatedAt = store.you?.seatedAt ?? null;
    this.drawFloor();
    for (const def of TABLES) this.drawTable(def);
    this.syncPlayers();

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,E,ENTER', false) as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-E', () => this.interact());
    kb.on('keydown-ENTER', () => this.interact());

    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (this.hooks.inputBlocked()) return;
      if (p.getDistance() > 12) return; // a drag, not a tap
      const t = fromScreen(p.worldX, p.worldY);
      const table = TABLES.find((d) => Math.abs(t.x - d.tile.x) <= 1.6 && Math.abs(t.y - d.tile.y) <= 1.6);
      if (table) return this.walkToTable(table);
      this.walkTo(Math.round(t.x), Math.round(t.y));
    });

    this.cameras.main.setBackgroundColor('#040507');
    this.scale.on('resize', () => this.fitCamera());
    this.fitCamera();
    const me = iso(this.me.x, this.me.y);
    this.cameras.main.centerOn(me.sx, me.sy);

    this.unsubs.push(store.on('players', () => this.safely(() => this.syncPlayers())));
    this.unsubs.push(store.on('teams', () => this.safely(() => this.syncPlayers())));
    this.unsubs.push(store.on('pos', () => this.safely(() => this.syncPlayers())));
    this.unsubs.push(store.on('tables', () => this.syncTables()));
    this.unsubs.push(store.on('you', () => this.safely(() => this.syncYou())));
    this.events.once('shutdown', () => this.unsubs.forEach((u) => u()));
    this.syncTables();
  }

  private fitCamera() {
    const { width, height } = this.scale;
    const z = Phaser.Math.Clamp(Math.min(width / 1300, height / 820) * 1.15, 0.5, 1.15);
    this.cameras.main.setZoom(z);
  }

  // ---- drawing -----------------------------------------------------------------------------

  private diamond(g: Phaser.GameObjects.Graphics, x: number, y: number, w = 1, h = 1) {
    const a = iso(x - 0.5, y - 0.5), b = iso(x - 0.5 + w, y - 0.5), c = iso(x - 0.5 + w, y - 0.5 + h), d = iso(x - 0.5, y - 0.5 + h);
    return [new Phaser.Math.Vector2(a.sx, a.sy), new Phaser.Math.Vector2(b.sx, b.sy), new Phaser.Math.Vector2(c.sx, c.sy), new Phaser.Math.Vector2(d.sx, d.sy)];
  }

  private drawFloor() {
    const g = this.add.graphics().setDepth(-10000);
    for (let x = 0; x < FLOOR.w; x++) {
      for (let y = 0; y < FLOOR.h; y++) {
        // Red light bleeds in from the left (x < y), blue from the right.
        const lean = (x - y) / FLOOR.w;
        const even = (x + y) % 2 === 0;
        const shade = lean < -0.25 ? (even ? 0x170c11 : 0x120a0e) : lean > 0.25 ? (even ? 0x0c1220 : 0x0a0e19) : even ? 0x101219 : 0x0c0e13;
        g.fillStyle(shade, 1);
        g.fillPoints(this.diamond(g, x, y), true);
        g.lineStyle(1, 0x1c2029, 0.8);
        g.strokePoints(this.diamond(g, x, y), true);
      }
    }
    // Outer neon edge: red on the left walls, blue on the right.
    const nw = iso(-0.5, -0.5), ne = iso(FLOOR.w - 0.5, -0.5), se = iso(FLOOR.w - 0.5, FLOOR.h - 0.5), sw = iso(-0.5, FLOOR.h - 0.5);
    const wall = this.add.graphics().setDepth(-9999);
    wall.fillStyle(0x07080b, 1);
    wall.fillPoints([new Phaser.Math.Vector2(nw.sx, nw.sy), new Phaser.Math.Vector2(nw.sx, nw.sy - 120), new Phaser.Math.Vector2(sw.sx, sw.sy - 120), new Phaser.Math.Vector2(sw.sx, sw.sy)], true);
    wall.fillPoints([new Phaser.Math.Vector2(nw.sx, nw.sy), new Phaser.Math.Vector2(nw.sx, nw.sy - 120), new Phaser.Math.Vector2(ne.sx, ne.sy - 120), new Phaser.Math.Vector2(ne.sx, ne.sy)], true);
    wall.lineStyle(4, RED, 0.9);
    wall.lineBetween(nw.sx, nw.sy, sw.sx, sw.sy);
    wall.lineBetween(nw.sx, nw.sy - 60, sw.sx, sw.sy - 60);
    wall.lineStyle(4, BLUE, 0.9);
    wall.lineBetween(nw.sx, nw.sy, ne.sx, ne.sy);
    wall.lineBetween(nw.sx, nw.sy - 60, ne.sx, ne.sy - 60);
    wall.lineStyle(2, 0x2a2f3a, 1);
    wall.lineBetween(sw.sx, sw.sy, se.sx, se.sy);
    wall.lineBetween(ne.sx, ne.sy, se.sx, se.sy);
    // Wall banners with the GL mark.
    for (const [x, y, col] of [[-0.5, 5, RED], [-0.5, 14, RED], [6, -0.5, BLUE], [17, -0.5, BLUE]] as const) {
      const p = iso(x, y);
      const b = this.add.graphics().setDepth(-9998);
      b.fillStyle(col, 0.85);
      b.fillRect(p.sx - 16, p.sy - 112, 32, 56);
      b.fillTriangle(p.sx - 16, p.sy - 56, p.sx + 16, p.sy - 56, p.sx, p.sy - 44);
      this.add.text(p.sx, p.sy - 88, 'GL', { fontFamily: 'Russo One', fontSize: '18px', color: '#ffffff', fontStyle: 'italic' }).setOrigin(0.5).setDepth(-9997);
    }

    // Zones: tinted outlines with floor lettering.
    for (const z of ZONES) {
      const zg = this.add.graphics().setDepth(-9990);
      const col = z.tint === 'red' ? RED : z.tint === 'blue' ? BLUE : SILVER;
      const pts = this.diamond(zg, z.x0 + 0.5, z.y0 + 0.5, z.x1 - z.x0, z.y1 - z.y0);
      zg.fillStyle(col, z.id === 'pit-100' ? 0.06 : 0.035);
      zg.fillPoints(pts, true);
      zg.lineStyle(z.id === 'pit-100' || z.id === 'high-limit' ? 3 : 2, col, z.id === 'pit-100' || z.id === 'high-limit' ? 0.75 : 0.35);
      zg.strokePoints(pts, true);
      const lp = iso(z.x0 + 0.2, z.y1 + 0.3);
      this.add.text(lp.sx, lp.sy, z.label, { fontFamily: 'Russo One', fontSize: '13px', color: z.tint === 'red' ? '#ff6b7c' : z.tint === 'blue' ? '#7fb6ff' : '#e9edf3' })
        .setOrigin(0, 0.5).setAlpha(0.8).setDepth(-9989).setRotation(Math.atan2(TH, TW));
    }
    // Rank 100 Pit: velvet rope posts and a lock sign.
    const pit = ZONES.find((z) => z.id === 'pit-100')!;
    const c = iso((pit.x0 + pit.x1) / 2, (pit.y0 + pit.y1) / 2);
    const room = roomById('pit-100');
    this.add.text(c.sx, c.sy - 20, `🔒 ${room.name.toUpperCase()}\n${room.minBankroll.toLocaleString('en-US')}-CHIP BANKROLL`, {
      fontFamily: 'Russo One', fontSize: '15px', color: '#e9edf3', align: 'center', backgroundColor: 'rgba(5,6,8,0.75)', padding: { x: 10, y: 6 },
    }).setOrigin(0.5).setDepth(c.sy);
  }

  /** A slot cabinet standing on the floor, with the club's running jackpot above it. */
  private drawCabinet(def: TableDef) {
    const p = iso(def.tile.x, def.tile.y);
    const neon = def.cabinet === 'blue' ? BLUE : RED;
    const glow = this.add.graphics().setDepth(p.sy - 1);
    const g = this.add.graphics().setDepth(p.sy);
    g.fillStyle(0x000000, 0.5);
    g.fillEllipse(p.sx, p.sy + 18, TW * 2.1, TH * 1.1);
    g.lineStyle(3, neon, 0.85);
    g.strokeEllipse(p.sx, p.sy + 18, TW * 2.1, TH * 1.1);
    const img = this.add.image(p.sx, p.sy + 22, `cab-${def.id}`).setOrigin(0.5, 1).setDepth(p.sy + 1);
    img.setScale(180 / img.width);
    const top = p.sy + 22 - img.displayHeight;
    const marquee = this.add.text(p.sx, top - 22, '', {
      fontFamily: 'Russo One', fontSize: '18px', color: '#ffc83c', backgroundColor: 'rgba(5,6,8,0.9)', padding: { x: 10, y: 4 },
    }).setOrigin(0.5).setDepth(p.sy + 3);
    const ml = this.add.graphics().setDepth(p.sy + 4);
    const paint = () => {
      const jp = store.jackpot?.amount;
      marquee.setText(jp ? `JACKPOT ${jp.toLocaleString('en-US')}` : 'JACKPOT');
      ml.clear();
      ml.fillStyle(neon, 1);
      ml.fillRect(p.sx - marquee.width / 2, top - 22 + marquee.height / 2 - 3, marquee.width, 3);
    };
    paint();
    this.unsubs.push(store.on('jackpot', paint));
    const sign = this.add.text(p.sx, top - 52, def.name.toUpperCase(), {
      fontFamily: 'Russo One', fontSize: '14px', color: '#f1f4f8', fontStyle: 'italic', backgroundColor: 'rgba(5,6,8,0.8)', padding: { x: 8, y: 3 },
    }).setOrigin(0.5).setDepth(p.sy + 2);
    const badge = this.add.text(p.sx + sign.width / 2 + 6, top - 52, '', {
      fontFamily: 'Saira', fontSize: '12px', color: '#33e29b', fontStyle: 'bold', backgroundColor: 'rgba(5,6,8,0.9)', padding: { x: 6, y: 3 },
    }).setOrigin(0, 0.5).setDepth(p.sy + 3);
    this.tableObjs.push({ def, glow, badge });
  }

  private drawTable(def: TableDef) {
    if (def.game === 'slots') return this.drawCabinet(def);
    const p = iso(def.tile.x, def.tile.y);
    const g = this.add.graphics().setDepth(p.sy);
    const leftSide = def.tile.x - def.tile.y < 3;
    const neon = def.room === 'high-limit' ? BLUE : leftSide ? RED : BLUE;
    const dim = def.playable ? 1 : 0.55;
    const glow = this.add.graphics().setDepth(p.sy - 1);
    const W = TW * 2.6, H = TH * 2.6;

    const flat = 3.6;
    const hasArt = this.feltOnFloor(def, p.sy, flat);

    switch (hasArt && def.game !== 'keno' ? 'art' : def.game) {
      case 'art':
        break;
      case 'big-six': {
        // Just the betting table, flat on the floor like the others (the wheel pops up when it spins).
        g.fillStyle(0x08090c, 1);
        g.fillEllipse(p.sx, p.sy + 10, W * 0.9, H * 0.9);
        g.lineStyle(3, SILVER, 0.6);
        g.strokeEllipse(p.sx, p.sy + 10, W * 0.9, H * 0.9);
        break;
      }
      case 'roulette':
      case 'craps': {
        // Long table: blue felt rectangle in iso.
        const pts = this.diamond(g, def.tile.x, def.tile.y - 0.4, 2.2, 1.6).map((v) => new Phaser.Math.Vector2(v.x - TW * 0.55, v.y - TH * 0.1));
        g.fillStyle(0x050608, 1);
        g.fillPoints(pts.map((v) => new Phaser.Math.Vector2(v.x, v.y + 14)), true);
        g.fillStyle(def.game === 'roulette' ? 0x0d2a5e : 0x0b3d2e, dim);
        g.fillPoints(pts, true);
        g.lineStyle(4, neon, 0.9 * dim);
        g.strokePoints(pts, true);
        if (def.game === 'roulette') {
          const wx = p.sx + 46, wy = p.sy - 6;
          for (let i = 0; i < WHEEL_ORDER.length; i++) {
            const n = WHEEL_ORDER[i];
            g.fillStyle(colorOf(n) === 'red' ? 0xb3132b : colorOf(n) === 'green' ? 0x0d6b3d : 0x111111, 1);
            g.slice(wx, wy, 30, (i / 37) * Math.PI * 2, ((i + 1) / 37) * Math.PI * 2, false);
            g.fillPath();
          }
          g.lineStyle(4, 0xb08a3e, 1);
          g.strokeCircle(wx, wy, 31);
          g.fillStyle(0x2a2f3a, 1);
          g.fillCircle(wx, wy, 11);
          // betting grid lines
          g.lineStyle(1, 0xffffff, 0.25);
          for (let i = 0; i < 6; i++) g.lineBetween(p.sx - 90 + i * 18, p.sy - 30 + i * 9, p.sx - 30 + i * 18, p.sy + 0 + i * 9);
        } else {
          g.lineStyle(2, 0xffffff, 0.35 * dim);
          g.strokeEllipse(p.sx - 10, p.sy, 90, 40);
        }
        break;
      }
      case 'keno': {
        g.setDepth(p.sy - 60); // screen stands behind the lounge mat
        g.fillStyle(0x0b0d12, 1);
        g.fillRect(p.sx - 110, p.sy - 140, 220, 120);
        g.lineStyle(3, neon, 0.8 * dim);
        g.strokeRect(p.sx - 110, p.sy - 140, 220, 120);
        for (let i = 0; i < 80; i++) {
          g.fillStyle(i % 7 === 0 ? neon : 0x2a2f3a, dim);
          g.fillRect(p.sx - 100 + (i % 10) * 20, p.sy - 130 + Math.floor(i / 10) * 13, 16, 9);
        }
        if (!hasArt) {
          g.fillStyle(0x111318, 1);
          g.fillEllipse(p.sx, p.sy + 20, 150, 60);
        }
        break;
      }
      default: {
        // Card tables: half-moon felt with a black rail.
        g.fillStyle(0x020203, 1);
        g.fillEllipse(p.sx, p.sy + 14, W, H);
        g.fillStyle(0x15171d, 1);
        g.fillEllipse(p.sx, p.sy, W, H);
        const felt = def.game === 'holdem' ? 0x1a1d25 : def.room === 'high-limit' ? 0x0f2c5c : 0x5a0f1d;
        g.fillStyle(felt, dim);
        g.fillEllipse(p.sx, p.sy, W * 0.82, H * 0.8);
        g.lineStyle(3, neon, 0.85 * dim);
        g.strokeEllipse(p.sx, p.sy, W * 0.9, H * 0.88);
        g.lineStyle(1, 0xffffff, 0.25 * dim);
        g.strokeEllipse(p.sx, p.sy + 8, W * 0.55, H * 0.45);
        if (def.game === 'blackjack') {
          g.fillStyle(0xb08a3e, 0.9);
          g.fillRect(p.sx - 28, p.sy - H * 0.3, 56, 12);
        }
      }
    }

    // Dealer NPC behind playable tables.
    let dealerTop: number | null = null;
    if (def.dealer) {
      // Behind the table facing the players, cut at the waist by the back rail; the roulette dealer works the wheel end.
      const roulette = def.game === 'roulette';
      const key = dealerSheetFor(def);
      if (key && this.textures.exists(`dl-${key}`)) {
        const at = roulette ? { sx: iso(def.tile.x + 1.3, def.tile.y - 1.3).sx, sy: p.sy - 16 } : { sx: p.sx, sy: p.sy - DEALER_RAIL };
        dealerTop = this.placeDealer(key, at.sx, at.sy, roulette ? 6 : 0, def.id, p.sy + 1);
      } else {
        const d = roulette ? iso(def.tile.x + 1.3, def.tile.y - 1.3) : iso(def.tile.x - 1.1, def.tile.y - 1.1);
        this.drawFigure(g, d.sx, d.sy, 0x0a0b0e, true);
      }
    }

    // Signage banner.
    let signY = def.game === 'keno' ? p.sy - 170 : def.poker ? p.sy - 66 : p.sy - 110;
    if (dealerTop !== null) signY = Math.min(signY, dealerTop - 44); // the sign hangs above the dealer's head
    const label = def.name.toUpperCase();
    const sign = this.add.text(p.sx, signY, label, {
      fontFamily: 'Russo One', fontSize: '17px', color: '#f1f4f8', fontStyle: 'italic', backgroundColor: 'rgba(5,6,8,0.85)', padding: { x: 12, y: 6 },
    }).setOrigin(0.5).setDepth(p.sy + 2);
    const sl = this.add.graphics().setDepth(p.sy + 3);
    sl.fillStyle(neon, 1);
    sl.fillRect(p.sx - sign.width / 2, signY + sign.height / 2 - 3, sign.width, 3);
    const sub = def.playable
      ? `${def.minBet.toLocaleString('en-US')}–${def.maxBet.toLocaleString('en-US')}${def.dealer ? ` · DEALER LV ${def.dealer.level}` : ''}`
      : 'COMING SOON';
    this.add.text(p.sx, signY + 24, sub, { fontFamily: 'Saira', fontSize: '12px', color: def.playable ? '#9aa3b2' : '#ffc94d', fontStyle: 'bold' })
      .setOrigin(0.5).setDepth(p.sy + 2);
    const badge = this.add.text(p.sx + sign.width / 2 + 6, signY, '', {
      fontFamily: 'Saira', fontSize: '12px', color: '#33e29b', fontStyle: 'bold', backgroundColor: 'rgba(5,6,8,0.9)', padding: { x: 6, y: 3 },
    }).setOrigin(0, 0.5).setDepth(p.sy + 3);
    this.tableObjs.push({ def, glow, badge });
  }

  /**
   * A dealer behind the table, cut at the waist so the table's back rail hides the rest, breathing
   * slowly and out of step with the next dealer. `waistY` is where the cut sits; returns the head's top.
   */
  private placeDealer(key: string, x: number, waistY: number, dir: number, tableId: string, depth: number): number {
    const sh = DEALER_SHEETS[key];
    const footY = sh.frameHeight * sh.originY;
    const feet = waistY + (footY - DEALER_WAIST_FRAME_Y) * sh.scale;
    const sprite = this.add.sprite(x, feet, `dl-${key}`, dir).setOrigin(0.5, sh.originY).setScale(sh.scale).setDepth(depth);
    sprite.setCrop(0, 0, sh.frameWidth, DEALER_WAIST_FRAME_Y);
    sprite.setName(`dealer:${tableId}`);
    this.tweens.add({
      targets: sprite, scaleY: sh.scale * 1.012, y: feet + 0.6, duration: 1900, yoyo: true, repeat: -1,
      ease: 'Sine.inOut', delay: hashOf(tableId) % 1900,
    });
    return feet - footY * sh.scale;
  }

  private drawFigure(g: Phaser.GameObjects.Graphics, x: number, y: number, color: number, dealer = false) {
    g.fillStyle(0x000000, 0.45);
    g.fillEllipse(x, y, 30, 12);
    g.fillStyle(color, 1);
    g.fillRoundedRect(x - 10, y - 38, 20, 34, 8);
    if (dealer) {
      g.fillStyle(0xffffff, 1);
      g.fillTriangle(x - 4, y - 36, x + 4, y - 36, x, y - 26);
      g.fillStyle(0xff2d45, 1);
      g.fillRect(x - 3, y - 36, 6, 3);
    }
    g.fillStyle(0xd9b49a, 1);
    g.fillCircle(x, y - 46, 9);
    g.fillStyle(0x111111, 1);
    g.fillRect(x - 9, y - 55, 18, 5);
  }

  // ---- players -----------------------------------------------------------------------------

  private makeAvatar(p: FloorPlayer): Avatar {
    const model = modelFor(p);
    const c = this.add.container(0, 0);
    const ring = this.add.graphics();
    const sprite = this.add.sprite(0, 0, '__DEFAULT').setOrigin(0.5, model.originY).setScale(model.scale).setVisible(false);
    const label = this.add.text(0, -100, p.name, {
      fontFamily: 'Saira', fontSize: '14px', color: '#ffffff', fontStyle: 'bold', backgroundColor: 'rgba(5,6,8,0.8)', padding: { x: 6, y: 2 },
    }).setOrigin(0.5);
    c.add([ring, sprite, label]);
    return { c, ring, sprite, label, model, style: '', want: '', x: p.x, y: p.y, tx: p.x, ty: p.y, px: p.x, py: p.y, phase: Math.random() * model.walkFrames, dir: 0 };
  }

  /** Show the right person, shirt and walk; load the sheet first if nobody has needed it yet. */
  private dress(a: Avatar, p: FloorPlayer) {
    const model = modelFor(p);
    const style = styleFor(model, p);
    if (model === a.model && style === a.style) return;
    if (a.want === `${model.name}|${style}`) return; // already on its way
    a.want = `${model.name}|${style}`;
    const key = sheetKey(model, style);
    const apply = () => {
      if (a.want !== `${model.name}|${style}`) return;
      a.want = '';
      a.model = model;
      a.style = style;
      a.sprite.setTexture(key, a.dir * model.cols + model.walkFrames).setOrigin(0.5, model.originY).setScale(model.scale).setVisible(true);
    };
    if (this.textures.exists(key)) return apply();
    if (!this.loadingSheets.has(key)) {
      this.loadingSheets.add(key);
      this.load.spritesheet(key, model.styles[style].url, { frameWidth: model.frameWidth, frameHeight: model.frameHeight });
      this.load.start();
    }
    this.load.once(`filecomplete-spritesheet-${key}`, apply);
  }

  private paintAvatar(a: Avatar, p: FloorPlayer, isMe: boolean) {
    const spectator = p.status === 'spectator';
    a.ring.clear();
    a.ring.fillStyle(0x000000, 0.45);
    a.ring.fillEllipse(0, 0, 36, 14);
    if (p.team) {
      // Team ring on the floor: red or blue.
      a.ring.lineStyle(3, p.team === 'red' ? 0xff2d45 : 0x2f8cff, spectator ? 0.4 : 0.95);
      a.ring.strokeEllipse(0, 0, 42, 18);
    }
    if (isMe) {
      a.ring.lineStyle(3, 0xffffff, 0.9);
      a.ring.strokeEllipse(0, 0, 50, 23);
    }
    this.dress(a, p);
    if (spectator) a.sprite.setTint(0x8a8a8a);
    else a.sprite.clearTint();
    a.c.setAlpha(spectator ? 0.65 : 1);
    a.label.setText(spectator ? `${p.name} · spectating` : p.name);
    a.label.setBackgroundColor(p.team === 'red' ? 'rgba(126,15,34,0.9)' : p.team === 'blue' ? 'rgba(11,63,145,0.9)' : 'rgba(5,6,8,0.8)');
    a.label.setColor(isMe ? '#ffffff' : '#dfe4ea');
  }

  private syncPlayers() {
    const meId = store.you?.id;
    const seen = new Set<string>();
    for (const p of store.players) {
      if (!p.online) continue;
      seen.add(p.id);
      let a = this.avatars.get(p.id);
      if (!a) {
        a = this.makeAvatar(p);
        if (p.id === meId) {
          a.x = a.tx = this.me.x;
          a.y = a.ty = this.me.y;
        }
        this.avatars.set(p.id, a);
      }
      this.paintAvatar(a, p, p.id === meId);
      if (p.id === meId) {
        // Your own walking belongs to this device. The server only moves you when your seat changes
        // (sitting down, standing up beside the table) or when you're seated; a lagging copy of your
        // position in a floor update never pulls you back or cancels your walk.
        const seatChanged = p.seatedAt !== this.seatedAt;
        this.seatedAt = p.seatedAt;
        if (seatChanged || p.seatedAt || (!this.path.length && Math.hypot(p.x - this.me.x, p.y - this.me.y) > 8)) {
          this.me = { x: p.x, y: p.y };
          this.path = [];
        }
        // Stood up with somewhere to go: go there once the server has placed you by the table.
        if (seatChanged && !p.seatedAt && this.pendingWalk) {
          const t = this.pendingWalk;
          this.pendingWalk = null;
          this.time.delayedCall(500, () => { if (!this.seatedAt && !store.you?.seatedAt) this.walkTo(t.x, t.y, t.then); });
        }
      } else {
        a.tx = p.x;
        a.ty = p.y;
      }
    }
    // League teammates stand at the tables they've been sent to.
    const perTable = new Map<string, number>();
    for (const r of store.teams?.roster ?? []) {
      if (r.status !== 'active' || !r.tableId) continue;
      const def = tableById(r.tableId);
      const t = teammateById(r.id);
      if (!def || !t) continue;
      const k = perTable.get(def.id) ?? 0;
      perTable.set(def.id, k + 1);
      const spot = seatTile(def, MATE_SPOTS[k % MATE_SPOTS.length]);
      const id = `npc:${r.id}`;
      const p: FloorPlayer = {
        id, name: `${t.name.split(' ')[0]} ★`, color: 0, x: spot.x, y: spot.y, online: true, status: 'active', seatedAt: def.id,
        team: r.team, mood: moodFor(r.bankroll - r.loan), avatar: mateAvatar(r.id),
      };
      seen.add(id);
      let a = this.avatars.get(id);
      if (!a) {
        a = this.makeAvatar(p);
        a.dir = facing(def.tile.x - spot.x, def.tile.y - spot.y);
        this.avatars.set(id, a);
      }
      this.paintAvatar(a, p, false);
      a.tx = spot.x;
      a.ty = spot.y;
    }
    for (const [id, a] of this.avatars) {
      if (!seen.has(id)) {
        a.c.destroy();
        this.avatars.delete(id);
      }
    }
  }

  private syncYou() {
    const you = store.you;
    if (!you) return;
    if (you.seatedAt !== this.seatedAt) this.syncPlayers();
  }

  /**
   * Your seat as the server last told you directly ('you' messages are always fresh). If the floor's
   * copy disagrees for a moment it follows that, so a missed or out-of-order update can't leave you
   * stuck thinking you're seated (or free) when you aren't.
   */
  private reconcileSeat(now: number): void {
    const truth = store.you?.seatedAt ?? null;
    if (truth === this.seatedAt) { this.seatMismatchSince = 0; return; }
    if (!this.seatMismatchSince) { this.seatMismatchSince = now; return; }
    if (now - this.seatMismatchSince < 1200) return;
    this.seatMismatchSince = 0;
    keepError(`floor seat ${this.seatedAt ?? 'none'} disagreed with server ${truth ?? 'none'}; following the server`);
    this.seatedAt = truth;
    if (!truth && this.pendingWalk) {
      const t = this.pendingWalk;
      this.pendingWalk = null;
      this.walkTo(t.x, t.y, t.then);
    }
  }

  /** For problem reports: where you are and anything that would stop a tap from walking. */
  describe(): string {
    const ae = document.activeElement;
    return [
      `at ${this.me.x.toFixed(1)},${this.me.y.toFixed(1)}`, `seat ${this.seatedAt ?? 'none'} (server ${store.you?.seatedAt ?? 'none'})`,
      `path ${this.path.length}`, this.pendingWalk ? `waiting to stand, then ${this.pendingWalk.x},${this.pendingWalk.y}` : '',
      this.hooks.inputBlocked() ? `input blocked (${document.querySelector('.scrim') ? 'panel open' : ae?.tagName ?? '?'})` : 'input free',
      `frame errors ${this.frameErrors}`,
    ].filter(Boolean).join(' · ');
  }

  private syncTables() {
    for (const t of this.tableObjs) {
      const s = store.tables.get(t.def.id);
      const p = iso(t.def.tile.x, t.def.tile.y);
      t.glow.clear();
      if (s && (s.active || s.players > 0)) {
        t.badge.setText(s.active ? `● LIVE · ${s.players}` : `${s.players} AT TABLE`);
        t.badge.setVisible(true);
        t.glow.fillStyle(t.def.tile.x - t.def.tile.y < 3 && t.def.room !== 'high-limit' ? RED : BLUE, s.active ? 0.22 : 0.1);
        t.glow.fillEllipse(p.sx, p.sy + 6, TW * 3.4, TH * 3.4);
      } else {
        t.badge.setVisible(false);
      }
    }
  }

  // ---- movement ----------------------------------------------------------------------------

  /**
   * You tapped the floor (or another table) while seated: stand up, then walk there. Mid-hand you
   * stand up when the hand ends (the walk starts then).
   */
  private standThenWalk(target: { x: number; y: number; then: string | null } | null) {
    this.pendingWalk = target ?? this.pendingWalk;
    const now = Date.now();
    if (now - this.leaveAskedAt < 1_500) return;
    this.leaveAskedAt = now;
    const tableId = this.seatedAt ?? store.you?.seatedAt ?? null;
    this.hooks.leaveSeat();
    setTimeout(() => {
      if (store.you?.seatedAt && store.you.seatedAt === tableId) {
        const name = tableById(tableId!)?.name ?? 'the table';
        toast(`You’ll stand up from ${name} when this hand ends${this.pendingWalk ? ', then walk there' : ''}.`, 'info');
      }
    }, 900);
  }

  private walkTo(x: number, y: number, then: string | null = null) {
    // The server's latest word on your seat wins over the floor's copy.
    if (store.you && !store.you.seatedAt && this.seatedAt) this.seatedAt = null;
    if (this.seatedAt || store.you?.seatedAt) return this.standThenWalk({ x, y, then });
    this.pendingWalk = null;
    const path = findPath(this.me, { x, y });
    if (!path) return;
    this.path = path.slice(1);
    this.pathTarget = then;
    if (this.path.length === 0 && then) this.hooks.openTable(then);
  }

  walkToTable(def: TableDef) {
    const seat = this.seatedAt ?? store.you?.seatedAt ?? null;
    if (seat === def.id) return this.hooks.openTable(def.id); // your own table: back to it
    if (seat) {
      const a = approachTile(def);
      return this.standThenWalk({ x: a.x, y: a.y, then: def.id });
    }
    const near = Math.abs(this.me.x - def.tile.x) <= 2.6 && Math.abs(this.me.y - def.tile.y) <= 2.6;
    if (near) return this.hooks.openTable(def.id);
    const a = approachTile(def);
    this.walkTo(a.x, a.y, def.id);
    if (!this.path.length && !near) this.hooks.openTable(def.id);
  }

  private interact() {
    if (this.hooks.inputBlocked()) return;
    let best: TableDef | null = null;
    let bestD = 3.2;
    for (const d of TABLES) {
      const dist = Math.hypot(this.me.x - d.tile.x, this.me.y - d.tile.y);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    if (best) this.hooks.openTable(best.id);
  }

  update(time: number, deltaMs: number) {
    // One bad frame must never stop the floor: note the error for reports and carry on next frame.
    try {
      this.frame(time, deltaMs);
    } catch (e) {
      this.frameErrors++;
      if (this.frameErrors <= 3) keepError(`floor frame: ${(e as Error)?.message ?? e}`);
    }
  }

  private safely(fn: () => void): void {
    try { fn(); } catch (e) { this.frameErrors++; keepError(`floor update: ${(e as Error)?.message ?? e}`); }
  }

  private frame(_time: number, deltaMs: number) {
    const dt = Math.min(0.05, deltaMs / 1000);
    this.reconcileSeat(performance.now());
    // Still waiting to stand up after asking? Ask again every few seconds (a lost message can't strand you).
    if (this.pendingWalk && (this.seatedAt || store.you?.seatedAt) && Date.now() - this.leaveAskedAt > 4_000) this.standThenWalk(null);
    const blocked = this.hooks.inputBlocked();
    // Keyboard: screen-up is (-1,-1) in tile space.
    let dx = 0, dy = 0;
    const k0 = this.keys;
    if (!blocked && this.seatedAt && (k0.W.isDown || k0.UP.isDown || k0.S.isDown || k0.DOWN.isDown || k0.A.isDown || k0.LEFT.isDown || k0.D.isDown || k0.RIGHT.isDown)) {
      this.standThenWalk(null); // walking keys while seated: stand up first
    }
    if (!blocked && !this.seatedAt) {
      const k = this.keys;
      if (k.W.isDown || k.UP.isDown) { dx -= 1; dy -= 1; }
      if (k.S.isDown || k.DOWN.isDown) { dx += 1; dy += 1; }
      if (k.A.isDown || k.LEFT.isDown) { dx -= 1; dy += 1; }
      if (k.D.isDown || k.RIGHT.isDown) { dx += 1; dy -= 1; }
    }
    if (dx || dy) {
      this.path = [];
      const len = Math.hypot(dx, dy);
      const step = (SPEED * dt) / len;
      const nx = this.me.x + dx * step, ny = this.me.y + dy * step;
      if (inBounds(nx, ny) && !isBlocked(nx, ny)) this.me = { x: nx, y: ny };
      else if (inBounds(nx, this.me.y) && !isBlocked(nx, this.me.y)) this.me = { x: nx, y: this.me.y };
      else if (inBounds(this.me.x, ny) && !isBlocked(this.me.x, ny)) this.me = { x: this.me.x, y: ny };
    } else if (this.path.length) {
      const next = this.path[0];
      const ddx = next.x - this.me.x, ddy = next.y - this.me.y;
      const dist = Math.hypot(ddx, ddy);
      const step = SPEED * dt;
      if (dist <= step) {
        this.me = { x: next.x, y: next.y };
        this.path.shift();
        if (!this.path.length && this.pathTarget) {
          const id = this.pathTarget;
          this.pathTarget = null;
          this.hooks.openTable(id);
        }
      } else {
        this.me = { x: this.me.x + (ddx / dist) * step, y: this.me.y + (ddy / dist) * step };
      }
    }

    audio.setWalking(!!(dx || dy || this.path.length) && !this.seatedAt);
    const now = performance.now();
    const moved = Math.abs(this.me.x - this.lastSent.x) + Math.abs(this.me.y - this.lastSent.y) > 0.01;
    if (moved && now - this.lastSent.at > 100 && !this.seatedAt) {
      this.lastSent = { x: this.me.x, y: this.me.y, at: now };
      this.hooks.sendMove(Math.round(this.me.x * 100) / 100, Math.round(this.me.y * 100) / 100);
    }

    const meId = store.you?.id;
    for (const [id, a] of this.avatars) {
      if (id === meId) {
        a.x = this.me.x;
        a.y = this.me.y;
      } else {
        a.x += (a.tx - a.x) * Math.min(1, dt * 10);
        a.y += (a.ty - a.y) * Math.min(1, dt * 10);
      }
      const walking = id === meId ? dx !== 0 || dy !== 0 || this.path.length > 0 : Math.hypot(a.tx - a.x, a.ty - a.y) > 0.05;
      // Face the way they're heading on the grid.
      const stepX = a.x - a.px, stepY = a.y - a.py;
      if (Math.abs(stepX) + Math.abs(stepY) > 0.004) a.dir = facing(stepX, stepY);
      a.px = a.x;
      a.py = a.y;
      const m = a.model;
      if (!a.style) {
        // Sheet still loading: keep the ring and name tag moving.
      } else if (walking) {
        // Cadence follows ground speed, a touch slower than true so the legs stay readable.
        const cyclesPerSec = ((SPEED * TILE_METRES) / m.styles[a.style].strideMetres) * 0.85;
        a.phase = (a.phase + dt * cyclesPerSec * m.walkFrames) % m.walkFrames;
        a.sprite.setFrame(a.dir * m.cols + Math.floor(a.phase));
      } else {
        a.sprite.setFrame(a.dir * m.cols + m.walkFrames);
      }
      const p = iso(a.x, a.y);
      a.c.setPosition(p.sx, p.sy);
      a.c.setDepth(p.sy + 40);
    }

    const me = iso(this.me.x, this.me.y);
    const cam = this.cameras.main;
    cam.scrollX += (me.sx - cam.width / 2 - cam.scrollX) * Math.min(1, dt * 5);
    cam.scrollY += (me.sy - 60 - cam.height / 2 - cam.scrollY) * Math.min(1, dt * 5);

    // Pulse active tables.
    const pulse = 0.75 + Math.sin(now / 400) * 0.25;
    for (const t of this.tableObjs) t.glow.setAlpha(pulse);
  }
}
