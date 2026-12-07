/**
 * The wheel pops up over the table while it spins (roulette and the Big Six), shows where it
 * landed, then gets out of the way, so the betting screen doesn't spend half its space on a wheel.
 * It lives on the page body, outside the panel, so panel redraws don't interrupt the spin.
 */
import { h } from '../store';

const AUTO_CLOSE_MS = 2600;
let el: HTMLElement | null = null;
let openKey: string | null = null;
const dismissed = new Set<string>();
let closeTimer: number | null = null;

export function closeSpinPopup(): void {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = null;
  el?.remove();
  el = null;
  if (openKey) dismissed.add(openKey);
  openKey = null;
}

/**
 * Call on every redraw of a wheel game. `key` names this spin (table + spin number); `phase` is
 * 'spinning' while it turns and 'result' once it has landed. Anything else closes the pop-up.
 */
export function spinPopup(opts: { key: string; phase: 'spinning' | 'result' | 'other'; canvas: HTMLCanvasElement; title: string; result?: HTMLElement | null; caption?: string }): void {
  const { key, phase } = opts;
  if (phase === 'other' || dismissed.has(key)) {
    if (openKey && openKey !== key) closeSpinPopup();
    if (phase === 'other' && openKey === key) closeSpinPopup();
    return;
  }
  if (openKey !== key) {
    closeSpinPopup();
    dismissed.delete(key);
    openKey = key;
    el = h('div.spin-pop', { role: 'dialog', 'aria-modal': 'false', 'aria-label': opts.title, onclick: () => closeSpinPopup() });
    document.body.append(el);
    (window as unknown as { __spinPops?: string[] }).__spinPops = [...((window as unknown as { __spinPops?: string[] }).__spinPops ?? []), key];
  }
  const box = h('div.spin-pop-box', null,
    h('div.spin-pop-title', null, opts.title),
    h('div.spin-pop-wheel', null, opts.canvas, phase === 'result' && opts.result ? h('div.spin-pop-result', null, opts.result) : null),
    h('div.spin-pop-cap', { 'aria-live': 'polite' }, opts.caption ?? (phase === 'spinning' ? 'No more bets' : '')),
    h('div.spin-pop-hint', null, 'Tap to close'));
  el!.replaceChildren(box);
  if (phase === 'result' && !closeTimer) closeTimer = window.setTimeout(() => closeSpinPopup(), AUTO_CLOSE_MS);
}
