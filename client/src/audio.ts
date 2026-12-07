/**
 * Music and stingers. Web Audio gain nodes do the volume (iPhones ignore volume on media
 * elements), loops stream from assets/audio/music, and the context starts on the first tap or key
 * (browser autoplay rules). Tracks crossfade by area of the casino; cutscenes can take over the
 * music for a moment; stingers duck the music underneath them.
 */
export type Track = 'title' | 'floor' | 'poker' | 'slots' | 'high-limit' | 'red-vs-blue' | 'champion';
export type Sting = 'jackpot' | 'big-win' | 'aww';
export type Sfx = 'card-deal' | 'card-flip' | 'card-fold' | 'card-shuffle' | 'chip-single' | 'chip-stack' | 'chip-big-push' | 'chip-collect' | 'roulette-spin' | 'roulette-drop'
  | 'coins' | 'coin-pour' | 'slot-spin' | 'reel-stop' | 'slot-win' | 'win-chime' | 'jackpot-alarm' | 'crowd' | 'badge' | 'neon' | 'rise' | 'buzz' | 'tap'
  | 'tick' | 'groan' | 'womp' | 'rope';
/** Takes per effect (files are <name>-<n>.mp3); one is picked at random each time. */
const SFX_TAKES: Record<Sfx, number> = {
  'card-deal': 4, 'card-flip': 2, 'card-fold': 1, 'card-shuffle': 1, 'chip-single': 1, 'chip-stack': 1, 'chip-big-push': 1, 'chip-collect': 1, 'roulette-spin': 1, 'roulette-drop': 1,
  coins: 4, 'coin-pour': 1, 'slot-spin': 1, 'reel-stop': 1, 'slot-win': 3, 'win-chime': 3, 'jackpot-alarm': 1, crowd: 4, badge: 1, neon: 4, rise: 3, buzz: 2, tap: 1,
  tick: 1, groan: 4, womp: 1, rope: 1,
};
/** Minimum gap between two plays of the same effect; long effects shouldn't pile up. */
const SFX_GAP: Partial<Record<Sfx, number>> = { crowd: 4000, 'jackpot-alarm': 5000, badge: 3000, 'slot-win': 2500, 'coin-pour': 2000, neon: 2000, rise: 800, buzz: 400, coins: 600, 'win-chime': 300, groan: 3000, womp: 3000, rope: 2000, tick: 700 };

interface Settings { music: number; sfx: number; voices: number; muted: boolean }
const KEY = 'gl:audio';
const BASE = 'assets/audio/music/';

function load(): Settings {
  try { return { music: 0.7, sfx: 0.8, voices: 0.9, muted: false, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { music: 0.7, sfx: 0.8, voices: 0.9, muted: false }; }
}

interface Playing { track: Track; el: HTMLAudioElement; gain: GainNode | null }

class AudioEngine {
  settings = load();
  private ctx: AudioContext | null = null;
  private musicBus: GainNode | null = null;
  private duckBus: GainNode | null = null;
  private stingBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private current: Playing | null = null;
  private base: Track | null = null;
  private override: Track | null = null;
  private unlocked = false;
  private listeners = new Set<() => void>();

  constructor() {
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    document.addEventListener('visibilitychange', () => {
      if (this.ctx) void (document.hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
      if (!this.current) return;
      if (document.hidden) this.current.el.pause();
      else if (this.audible()) void this.current.el.play().catch(() => {});
    });
  }

  private audible() {
    return !this.settings.muted && this.settings.music > 0;
  }

  /** Create or resume the audio context inside a user gesture. */
  unlock(): void {
    if (this.unlocked && this.ctx?.state === 'running') return;
    try {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC && !this.ctx) {
        this.ctx = new AC();
        this.duckBus = this.ctx.createGain();
        this.musicBus = this.ctx.createGain();
        this.stingBus = this.ctx.createGain();
        this.musicBus.connect(this.duckBus).connect(this.ctx.destination);
        this.stingBus.connect(this.ctx.destination);
        this.voiceBus = this.ctx.createGain();
        this.voiceBus.connect(this.ctx.destination);
        this.applyVolumes();
      }
      void this.ctx?.resume();
    } catch { /* no Web Audio: element volume fallback */ }
    this.unlocked = true;
    this.sync();
    this.syncLoops();
  }

  /** The music for where you are (title, floor, a table). */
  setBase(track: Track): void {
    this.base = track;
    this.sync();
  }

  /** A cutscene's music, until cleared. */
  setOverride(track: Track | null): void {
    this.override = track;
    this.sync();
  }

  get playing(): Track | null {
    return this.current?.track ?? null;
  }

  private sync(): void {
    const want = this.override ?? this.base;
    if (!this.unlocked || !want) return;
    if (this.current?.track === want) {
      if (this.audible() && this.current.el.paused && !document.hidden) void this.current.el.play().catch(() => {});
      return;
    }
    const old = this.current;
    const el = new Audio(`${BASE}${want}.mp3`);
    el.loop = true;
    el.preload = 'auto';
    let gain: GainNode | null = null;
    if (this.ctx && this.musicBus) {
      try {
        gain = this.ctx.createGain();
        gain.gain.value = 0;
        this.ctx.createMediaElementSource(el).connect(gain).connect(this.musicBus);
        gain.gain.setTargetAtTime(1, this.ctx.currentTime + 0.05, 0.45);
      } catch { gain = null; }
    }
    if (!gain) el.volume = this.settings.muted ? 0 : this.settings.music;
    this.current = { track: want, el, gain };
    if (this.audible() && !document.hidden) void el.play().catch(() => {});
    if (old) this.fadeOut(old);
    this.emit();
  }

  private fadeOut(p: Playing): void {
    if (p.gain && this.ctx) {
      p.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
      setTimeout(() => { p.el.pause(); p.el.src = ''; }, 1400);
    } else {
      p.el.pause();
      p.el.src = '';
    }
  }

  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private lastSfx = new Map<Sfx, number>();
  /** Effects started so far (for tests). */
  sfxPlayed = 0;

  /** A sound effect: decoded once, played instantly, a random take with a touch of pitch variation. */
  /** Looping beds: the room ambience and your footsteps. Each fades in and out on the effects volume. */
  private loops = new Map<string, { file: string; src: AudioBufferSourceNode; gain: GainNode }>();
  private loopWant = new Map<string, { file: string; level: number } | null>();

  /** The room's background murmur under the music: the casino floor or the quiet card room. */
  setAmbience(kind: 'floor' | 'poker' | null): void {
    this.loopWant.set('ambience', kind ? { file: `ambience-${kind}`, level: kind === 'poker' ? 0.32 : 0.28 } : null);
    this.syncLoops();
  }

  /** Footsteps on the carpet while your avatar walks. */
  setWalking(on: boolean): void {
    const cur = this.loopWant.get('steps');
    if (on === !!cur) return;
    this.loopWant.set('steps', on ? { file: `steps-${1 + Math.floor(Math.random() * 4)}`, level: 0.45 } : null);
    this.syncLoops();
  }

  private syncLoops(): void {
    const ctx = this.ctx, bus = this.stingBus;
    if (!ctx || !bus) return;
    for (const [slot, want] of this.loopWant) {
      const have = this.loops.get(slot);
      if (have && have.file === want?.file) continue;
      if (have) {
        this.loops.delete(slot);
        have.gain.gain.setTargetAtTime(0, ctx.currentTime, slot === 'steps' ? 0.08 : 0.6);
        setTimeout(() => { try { have.src.stop(); } catch { /* never started */ } }, 3000);
      }
      if (!want) continue;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const src = ctx.createBufferSource();
      const entry = { file: want.file, src, gain };
      this.loops.set(slot, entry);
      void this.load(want.file).then((b) => {
        if (!b || this.loops.get(slot) !== entry) return;
        src.buffer = b;
        src.loop = true;
        src.connect(gain).connect(bus);
        src.start(0, slot === 'steps' ? 0 : Math.random() * b.duration);
        gain.gain.setTargetAtTime(want.level, ctx.currentTime, slot === 'steps' ? 0.06 : 1.2);
      });
    }
  }

  private load(file: string): Promise<AudioBuffer | null> {
    let buf = this.buffers.get(file);
    if (!buf) {
      const ctx = this.ctx!;
      buf = fetch(`assets/audio/sfx/${file}.mp3`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((a) => ctx.decodeAudioData(a)).catch(() => null);
      this.buffers.set(file, buf);
    }
    return buf;
  }

  sfx(name: Sfx, opts: { delayMs?: number; volume?: number } = {}): void {
    if (!this.unlocked || this.settings.muted || this.settings.sfx === 0 || !this.ctx || !this.stingBus) return;
    const now = performance.now() + (opts.delayMs ?? 0);
    if (now - (this.lastSfx.get(name) ?? -1e9) < (SFX_GAP[name] ?? 45)) return; // don't stack identical hits
    this.lastSfx.set(name, now);
    const file = `${name}-${1 + Math.floor(Math.random() * SFX_TAKES[name])}`;
    void this.load(file).then((b) => {
      if (!b || !this.ctx || !this.stingBus) return;
      const src = this.ctx.createBufferSource();
      src.buffer = b;
      src.playbackRate.value = 0.95 + Math.random() * 0.1;
      const g = this.ctx.createGain();
      g.gain.value = opts.volume ?? 1;
      src.connect(g).connect(this.stingBus);
      src.start(this.ctx.currentTime + (opts.delayMs ?? 0) / 1000);
      this.sfxPlayed++;
    });
  }

  // ---- voices: dealers, the announcer, teammates ---------------------------------------------

  private voiceQueue: { file: string; at: number; maxWait: number }[] = [];
  private voicePlaying = false;
  /** Voice lines queued so far (for tests). */
  voicesQueued = 0;

  /**
   * Say a line (assets/audio/voices/<slot>/<id>.mp3). One voice at a time; a line that has waited
   * longer than `maxWait` is dropped (a ball call that's already stale). Missing files are skipped.
   */
  voice(slot: string, id: string, opts: { maxWait?: number; priority?: boolean } = {}): void {
    if (!this.unlocked || this.settings.muted || this.settings.voices === 0 || !this.ctx || !this.voiceBus) return;
    const item = { file: `../voices/${slot}/${id}`, at: performance.now(), maxWait: opts.maxWait ?? 2500 };
    if (opts.priority) this.voiceQueue.unshift(item);
    else this.voiceQueue.push(item);
    if (this.voiceQueue.length > 8) this.voiceQueue.splice(opts.priority ? 1 : 0, 1);
    this.voicesQueued++;
    if (!this.voicePlaying) void this.nextVoice();
  }

  private async nextVoice(): Promise<void> {
    const ctx = this.ctx, bus = this.voiceBus;
    if (!ctx || !bus) return;
    let item = this.voiceQueue.shift();
    while (item && performance.now() - item.at > item.maxWait) item = this.voiceQueue.shift();
    if (!item) {
      this.voicePlaying = false;
      if (this.duckBus) this.duckBus.gain.setTargetAtTime(1, ctx.currentTime, 0.4);
      return;
    }
    this.voicePlaying = true;
    const buf = await this.load(item.file);
    if (!buf) return void this.nextVoice();
    if (this.duckBus) this.duckBus.gain.setTargetAtTime(0.5, ctx.currentTime, 0.08);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(bus);
    src.onended = () => void this.nextVoice();
    src.start();
  }

  /** A short musical hit over the music, which ducks underneath it. */
  sting(name: Sting): void {
    if (!this.unlocked || this.settings.muted || this.settings.sfx === 0) return;
    const el = new Audio(`${BASE}sting-${name}.mp3`);
    let ok = false;
    if (this.ctx && this.stingBus && this.duckBus) {
      try {
        this.ctx.createMediaElementSource(el).connect(this.stingBus);
        const t = this.ctx.currentTime;
        this.duckBus.gain.cancelScheduledValues(t);
        this.duckBus.gain.setTargetAtTime(0.22, t, 0.08);
        ok = true;
      } catch { ok = false; }
    }
    if (!ok) el.volume = this.settings.sfx;
    const restore = () => { if (this.ctx && this.duckBus) this.duckBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.6); };
    el.onended = restore;
    // Long stingers fade early so the music comes back.
    setTimeout(() => { restore(); if (!el.paused) { el.pause(); } }, name === 'aww' ? 8000 : 12000);
    void el.play().catch(restore);
  }

  set(next: Partial<Settings>): void {
    this.settings = { ...this.settings, ...next };
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* ignore */ }
    this.applyVolumes();
    if (this.current) {
      if (!this.current.gain) this.current.el.volume = this.settings.muted ? 0 : this.settings.music;
      if (this.audible() && this.current.el.paused && this.unlocked && !document.hidden) void this.current.el.play().catch(() => {});
      if (!this.audible()) this.current.el.pause();
    }
    this.emit();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.musicBus || !this.stingBus) return;
    this.voiceBus?.gain.setTargetAtTime(this.settings.muted ? 0 : this.settings.voices, this.ctx.currentTime, 0.05);
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(this.settings.muted ? 0 : this.settings.music * 0.8, t, 0.05);
    this.stingBus.gain.setTargetAtTime(this.settings.muted ? 0 : this.settings.sfx, t, 0.05);
  }

  on(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.listeners.forEach((f) => f());
  }
}

export const audio = new AudioEngine();
