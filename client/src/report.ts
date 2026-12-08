/**
 * Report a problem, for the player beta: the phone builds a short report (version, club, the table
 * you were at and its state, screen and device, the page's last errors) with your note, and opens
 * the share sheet so you can text or email it to whoever runs your club. Where there's no share
 * sheet it's copied instead. No server and no account: nothing leaves the device unless you send it.
 */
import { store } from './store';
import { tableById } from '../../shared/src/config.js';

const errors: string[] = [];

/** Note an error for the next report (the page's last eight are kept). */
export function keepError(text: string): void {
  errors.push(`${new Date().toISOString().slice(11, 19)} ${text}`.slice(0, 300));
  if (errors.length > 8) errors.shift();
}

/** The casino floor describes its state for reports (where you are, seat, why taps might be ignored). */
let floorState: (() => string) | null = null;
export function setFloorState(fn: () => string): void { floorState = fn; }

/** Keep the page's last eight errors for reports. Call once at startup. */
export function captureErrors(): void {
  const keep = keepError;
  window.addEventListener('error', (e) => keep(`${e.message} @ ${(e.filename ?? '').split('/').pop()}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => keep(`unhandled: ${String((e.reason as Error)?.message ?? e.reason)}`));
  document.addEventListener('gl-error', (e) => keep(`server said: ${(e as CustomEvent).detail}`));
}

export const VERSION: string = import.meta.env.VITE_GL_VERSION ?? 'dev';

/** The report text: the player's note first, then what will help find the problem. */
export function buildReport(note: string, tableId: string | null): string {
  const you = store.you;
  const club = store.club;
  const lines = [
    `Gambler's League problem report`,
    note.trim() ? `\nWhat happened:\n${note.trim()}\n` : '',
    `Version: ${VERSION}`,
    `When: ${new Date().toString()}`,
    club ? `Club: ${club.name} (${club.code}) · season ${club.season} (${club.seasonLabel})` : 'Club: not joined',
    you ? `Player: ${you.name} · Team ${you.team ?? 'none'} · wallet ${you.wallet} · bankroll ${you.bankroll} · ${you.status}${you.seatedAt ? ` · seated at ${you.seatedAt}` : ''}` : 'Player: not signed in',
  ];
  const id = tableId ?? you?.seatedAt ?? null;
  const def = id ? tableById(id) : null;
  if (def) {
    const st = store.games.get(def.id) as Record<string, unknown> | undefined;
    const bits = st ? ['phase', 'hand', 'street', 'variant', 'round', 'step'].filter((k) => st[k] !== undefined && st[k] !== null).map((k) => `${k} ${String(st[k])}`) : [];
    lines.push(`Table: ${def.name} (${def.id})${bits.length ? ` · ${bits.join(' · ')}` : ''}`);
  }
  lines.push(`Connection: ${store.status}`);
  if (floorState) { try { lines.push(`Floor: ${floorState()}`); } catch { /* best effort */ } }
  lines.push(`Screen: ${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x · ${navigator.userAgent}`);
  if (errors.length) lines.push('', 'Recent errors:', ...errors);
  return lines.filter((l) => l !== '').join('\n');
}

/** Share sheet where there is one (phones), else the clipboard. Returns how it went. */
export async function sendReport(text: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Gambler’s League problem report', text });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
