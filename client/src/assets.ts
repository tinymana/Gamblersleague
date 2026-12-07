/** Card and chip sprites from the asset pack manifest, plus DOM helpers that keep them accessible. */
import { cardKey, cardName, type CardView } from '../../shared/src/cards.js';
import { chipLabel, composeStack, fmt } from '../../shared/src/chips.js';

const BASE = './assets/pack/';

interface Manifest {
  cardBack: string;
  cards: Record<string, string>;
  chips: Record<string, { label: string; file: string }>;
}

let manifest: Manifest | null = null;

export async function loadManifest(): Promise<void> {
  try {
    const res = await fetch(`${BASE}manifest.json`);
    manifest = await res.json();
  } catch {
    manifest = null; // placeholders below keep the same aspect ratios
  }
}

export const chipSrc = (value: number): string | null => (manifest?.chips[String(value)] ? BASE + manifest.chips[String(value)].file : null);

export function cardEl(c: CardView, opts: { small?: boolean; delay?: number } = {}): HTMLElement {
  const hidden = 'hidden' in c;
  const joker = 'joker' in c;
  // The card pack has no joker; a league-style joker lives at assets/joker.svg (same 320×448 ratio).
  const src = hidden ? manifest?.cardBack : joker ? '../joker.svg' : manifest?.cards[cardKey(c)];
  const label = cardName(c);
  let el: HTMLElement;
  if (src) {
    const img = document.createElement('img');
    img.src = BASE + src;
    img.alt = label;
    img.draggable = false;
    el = img;
  } else {
    // Placeholder in the 320×448 card ratio until the approved art is present.
    el = document.createElement('div');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label);
    el.textContent = hidden ? 'GL' : joker ? 'JK' : `${c.r}${{ spades: '♠', hearts: '♥', clubs: '♣', diamonds: '♦' }[c.s]}`;
    el.classList.add('card-ph');
  }
  el.classList.add('card');
  if (opts.small) el.classList.add('card-sm');
  if (opts.delay) el.style.animationDelay = `${opts.delay}ms`;
  return el;
}

/** A chip stack for an exact amount, with a visible exact total. */
export function chipStackEl(amount: number, opts: { label?: boolean; max?: number } = {}): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'stack';
  const parts = composeStack(amount);
  const max = opts.max ?? 8;
  const chips = document.createElement('div');
  chips.className = 'stack-chips';
  chips.setAttribute('aria-hidden', 'true');
  let shown = 0;
  for (const part of parts) {
    const col = document.createElement('div');
    col.className = 'stack-col';
    const n = Math.min(part.count, Math.max(1, max - shown));
    for (let i = 0; i < n; i++) {
      const src = chipSrc(part.value);
      const chip = document.createElement(src ? 'img' : 'div');
      if (src) (chip as HTMLImageElement).src = src;
      else chip.textContent = chipLabel(part.value);
      chip.className = 'chip-sprite';
      chip.style.setProperty('--i', String(i));
      col.appendChild(chip);
    }
    shown += n;
    chips.appendChild(col);
    if (shown >= max) break;
  }
  wrap.appendChild(chips);
  if (opts.label !== false) {
    const t = document.createElement('span');
    t.className = 'stack-total';
    t.textContent = fmt(amount);
    wrap.appendChild(t);
  }
  wrap.setAttribute('aria-label', `${fmt(amount)} chips`);
  wrap.setAttribute('role', 'img');
  return wrap;
}

/** A tappable chip button for choosing a wager denomination. */
export function chipButton(value: number, selected: boolean, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip-btn' + (selected ? ' selected' : '');
  b.setAttribute('aria-pressed', String(selected));
  b.setAttribute('aria-label', `${fmt(value)} chip`);
  const src = chipSrc(value);
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    b.appendChild(img);
  }
  const lbl = document.createElement('span');
  lbl.textContent = chipLabel(value).replace('$', '');
  b.appendChild(lbl);
  b.onclick = onClick;
  return b;
}
