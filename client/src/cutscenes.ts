/**
 * Cutscene player for the creative director's cutscene art pack (assets/cutscenes, manifest.json).
 *
 * Layers are drawn back to front on a 1920×1080 stage that scales to the screen (letterboxed over a
 * blurred copy of the plate, so phones in portrait still look full). Each layer enters with its
 * manifest entrance (fade, slide, scale, drop) and drifts gently by its parallax depth. Particle
 * sheets emit their frames as falling chips. Live text (month, countdown, rank, bot name) prints
 * over the matching layer. Tap anywhere, press a key or use Skip to close. Scenes queue: one at a
 * time. Reduced motion: fades only, no particles or drift.
 */
import { h } from './store';

interface Frame { x: number; y: number; width: number; height: number }
interface Layer {
  file: string;
  size: [number, number];
  rect: [number, number, number, number];
  parallaxDepth?: number;
  entrance?: 'fade' | 'slide' | 'scale' | 'drop';
  durationMs?: number;
  kind?: string;
  frames?: Frame[];
  team?: string;
  rank?: string;
  bot?: string;
  bakedText?: string;
}
interface Print { value: string; rect: [number, number, number, number]; over?: string; team?: string; rank?: string; bot?: string; variant?: Record<string, string> }
interface Scene { id: string; layers: Layer[]; print?: Print[]; summary?: string }

export type CutsceneId =
  | 'club-opening' | 'pick-side-red' | 'pick-side-blue' | 'season-opener' | 'final-hour' | 'champion' | 'red-vs-blue' | 'jackpot'
  | 'billionaire' | 'rank-up' | 'room-unlock-gold' | 'room-unlock-marble' | 'big-hand' | 'monster-pot' | 'house-loan' | 'debt-hit'
  | 'hot-streak' | 'rival-intro' | 'bot-intros';

export interface CutsceneState {
  team?: 'red' | 'blue';
  rank?: string;
  bot?: string;
  /** Live text, by the manifest's print value name (e.g. seasonMonth, rankName, botName). A function updates every second. */
  text?: Record<string, string | (() => string)>;
  /** A readable line under the stage (and for screen readers). */
  caption?: string;
}

const BASE = 'assets/cutscenes/';
let manifest: Promise<Map<string, Scene>> | null = null;
function scenes(): Promise<Map<string, Scene>> {
  manifest ??= fetch(`${BASE}manifest.json`).then((r) => r.json()).then((m: { cutscenes: Scene[] }) => new Map(m.cutscenes.map((s) => [s.id, s])));
  return manifest;
}

/** Listeners for cutscene start and end (music uses these). */
export const cutsceneHooks: { start: ((id: CutsceneId) => void)[]; end: ((id: CutsceneId) => void)[] } = { start: [], end: [] };

const queue: { id: CutsceneId; state: CutsceneState; done: () => void }[] = [];
let playing = false;

/** Play a cutscene after any that are already showing. Resolves when it closes. */
export function playCutscene(id: CutsceneId, state: CutsceneState = {}): Promise<void> {
  return new Promise((done) => {
    queue.push({ id, state, done });
    if (!playing) void next();
  });
}

export const cutscenePlaying = () => playing;

async function next(): Promise<void> {
  const item = queue.shift();
  if (!item) { playing = false; return; }
  playing = true;
  try {
    const scene = (await scenes()).get(item.id);
    if (scene) {
      cutsceneHooks.start.forEach((f) => f(item.id));
      try {
        await show(scene, item.state);
      } finally {
        cutsceneHooks.end.forEach((f) => f(item.id));
      }
    }
  } catch (e) {
    console.warn('cutscene failed', item.id, e);
  }
  item.done();
  void next();
}

const pct = (r: [number, number, number, number]) => ({ left: `${(r[0] / 1920) * 100}%`, top: `${(r[1] / 1080) * 100}%`, width: `${(r[2] / 1920) * 100}%`, height: `${(r[3] / 1080) * 100}%` });

function matches(x: { team?: string; rank?: string; bot?: string; variant?: Record<string, string> }, st: CutsceneState): boolean {
  const v = { team: x.team, rank: x.rank, bot: x.bot, ...(x.variant ?? {}) };
  return (!v.team || v.team === (st.team ?? 'red')) && (!v.rank || v.rank === (st.rank ?? 'regular')) && (!v.bot || v.bot === (st.bot ?? 'red-careful'));
}

/** Which edge a slide comes in from, by what the layer is and where it sits. */
function slideFrom(l: Layer): [string, string] {
  const name = l.file.toLowerCase();
  const cx = (l.rect[0] + l.rect[2] / 2) / 1920;
  if (/crowd|card-0|streak|chips/.test(name)) return ['0', '40%'];
  if (/avalanche/.test(name)) return ['-30%', '-30%'];
  if (/blue/.test(name) || cx > 0.62) return ['60%', '0'];
  if (/red/.test(name) || cx < 0.38) return ['-60%', '0'];
  return ['0', '-25%'];
}

function show(scene: Scene, st: CutsceneState): Promise<void> {
  return new Promise((resolve) => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const layers = scene.layers.filter((l) => matches(l, st));
    const plate = layers.find((l) => /background/.test(l.file));
    const stage = h('div.cut-stage');
    const overlay = h('div.cutscene', { role: 'dialog', 'aria-label': st.caption ?? scene.id, tabindex: '-1' },
      plate ? h('div.cut-fill', { style: { backgroundImage: `url(${BASE}${plate.file})` } }) : h('div'),
      stage);
    // Schedule: each layer starts a little after the one before it begins.
    let t = 0;
    const startOf = new Map<string, number>();
    const tickers: (() => void)[] = [];
    for (const l of layers) {
      const dur = l.durationMs ?? 600;
      const name = l.file.split('/').pop()!.replace(/\.webp$/, '');
      startOf.set(name, t);
      const wrap = h('div.cut-layer', { style: { ...pct(l.rect), '--d': String(l.parallaxDepth ?? 0) } as never });
      if (!reduce && l.parallaxDepth) wrap.classList.add('drift');
      let inner: HTMLElement;
      if (l.kind === 'particle-sheet' && l.frames?.length) {
        inner = h('div.cut-particles');
        if (!reduce) {
          const [sw, sh] = l.size;
          for (let k = 0; k < 22; k++) {
            const f = l.frames[k % l.frames.length];
            const size = 4 + Math.random() * 5; // % of stage width
            const p = h('div.cut-particle', {
              style: {
                backgroundImage: `url(${BASE}${l.file})`, backgroundSize: `${(sw / f.width) * 100}% ${(sh / f.height) * 100}%`,
                backgroundPosition: `${(f.x / Math.max(1, sw - f.width)) * 100}% ${(f.y / Math.max(1, sh - f.height)) * 100}%`,
                width: `${size}%`, left: `${Math.random() * 96}%`,
              },
            });
            p.animate([{ transform: `translateY(-30cqh) rotate(0deg)` }, { transform: `translateY(${110 + Math.random() * 20}cqh) rotate(${Math.random() * 720 - 360}deg)` }],
              { duration: 1400 + Math.random() * 1600, delay: t + Math.random() * dur * 1.6, easing: 'cubic-bezier(.4,.1,.7,1)', fill: 'both' });
            inner.append(p);
          }
        }
      } else {
        inner = h('img.cut-img', { src: `${BASE}${l.file}`, alt: '', draggable: false });
      }
      const entrance = reduce ? 'fade' : l.entrance ?? 'fade';
      const frames: Keyframe[] = entrance === 'scale' ? [{ opacity: 0, transform: 'scale(.55)' }, { opacity: 1, transform: 'scale(1.06)', offset: 0.7 }, { opacity: 1, transform: 'scale(1)' }]
        : entrance === 'drop' ? [{ opacity: 0, transform: 'translateY(-60%)' }, { opacity: 1, transform: 'translateY(4%)', offset: 0.8 }, { opacity: 1, transform: 'translateY(0)' }]
        : entrance === 'slide' ? (() => { const [x, y] = slideFrom(l); return [{ opacity: 0, transform: `translate(${x}, ${y})` }, { opacity: 1, transform: 'translate(0, 0)' }]; })()
        : [{ opacity: 0 }, { opacity: 1 }];
      if (l.kind !== 'particle-sheet') inner.animate(frames, { duration: dur, delay: t, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' });
      wrap.append(inner);
      stage.append(wrap);
      t += Math.max(160, dur * 0.45);
    }
    // Live text over its layer.
    for (const p of scene.print ?? []) {
      if (!matches(p, st)) continue;
      const v = st.text?.[p.value] ?? (p.value === 'rivalName' ? 'DOMINIQUE “THE LEDGER” KESSLER' : undefined);
      if (v === undefined) continue;
      const el = h('div.cut-print', { style: { ...pct(p.rect), color: p.value === 'seasonMonth' ? '#1b1d22' : '#f1f4f8' } });
      // Fit the text to its box: by height, and by width for longer words.
      const write = () => {
        const text = typeof v === 'function' ? v() : v;
        el.textContent = text;
        const byHeight = (p.rect[3] / 1080) * 100 * 0.62; // cqh
        const byWidth = ((p.rect[2] / 1920) * 100 * 0.92) / (Math.max(1, text.length) * 0.66); // cqw
        el.style.fontSize = `min(${byHeight}cqh, ${byWidth}cqw)`;
      };
      write();
      if (typeof v === 'function') tickers.push(write);
      const at = (startOf.get(p.over ?? '') ?? 0) + 350;
      el.animate([{ opacity: 0, transform: 'scale(.85)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 400, delay: at, fill: 'both' });
      stage.append(el);
    }
    const total = t + 2600;
    const caption = st.caption ? h('div.cut-caption', { 'aria-live': 'polite' }, st.caption) : h('div');
    const skip = h('button.btn.cut-skip', { type: 'button' }, 'Skip ›');
    overlay.append(caption, skip);
    document.body.append(overlay);
    overlay.focus({ preventScroll: true });
    const tick = setInterval(() => tickers.forEach((f) => f()), 1000);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      clearInterval(tick);
      clearTimeout(timer);
      overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' }).onfinish = () => { overlay.remove(); resolve(); };
      document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); close(); };
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('click', close);
    const timer = setTimeout(close, total);
  });
}

/** Cutscenes the menu can replay, with a short label. */
export const CUTSCENE_LIST: { id: CutsceneId; label: string }[] = [
  { id: 'club-opening', label: 'Club opening' }, { id: 'pick-side-red', label: 'Team Red' }, { id: 'pick-side-blue', label: 'Team Blue' },
  { id: 'season-opener', label: 'Season opener' }, { id: 'final-hour', label: 'Final hour' }, { id: 'champion', label: 'Champion' },
  { id: 'red-vs-blue', label: 'Red vs Blue' }, { id: 'jackpot', label: 'Jackpot' }, { id: 'billionaire', label: 'Billionaire' },
  { id: 'rank-up', label: 'Rank up' }, { id: 'room-unlock-gold', label: 'High Limit unlock' }, { id: 'room-unlock-marble', label: 'Rank 100 Pit unlock' },
  { id: 'big-hand', label: 'Big hand' }, { id: 'monster-pot', label: 'Monster pot' }, { id: 'house-loan', label: 'House loan' },
  { id: 'debt-hit', label: 'Debt hit' }, { id: 'hot-streak', label: 'Hot streak' }, { id: 'rival-intro', label: 'High Limit rival' }, { id: 'bot-intros', label: 'Bot intro' },
];
