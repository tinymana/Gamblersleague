import { h } from './store';
import { AVATARS, type AvatarId } from '../../shared/src/avatars.js';
import type { Team } from '../../shared/src/protocol.js';

export const portraitUrl = (avatar: AvatarId, team: Team | null) => `assets/avatars/${avatar}/portrait-${team ?? 'none'}.webp`;

/** A grid of the six players to walk the floor as, wearing the chooser's team shirt. */
export function avatarPicker(opts: { selected: AvatarId | null; team: () => Team | null; onPick: (a: AvatarId) => void }) {
  let selected = opts.selected;
  const buttons = AVATARS.map((a, i) =>
    h('button.avatar-choice', {
      type: 'button', role: 'radio', 'aria-label': `Player ${i + 1}`, 'aria-checked': String(a === selected),
      onclick: () => { selected = a; paint(); opts.onPick(a); },
    }, h('img', { src: portraitUrl(a, opts.team()), alt: '', loading: 'lazy', decoding: 'async', width: 200, height: 240 })));
  const paint = () => buttons.forEach((b, i) => {
    b.setAttribute('aria-checked', String(AVATARS[i] === selected));
    const img = b.querySelector('img')!;
    const src = portraitUrl(AVATARS[i], opts.team());
    if (!img.src.endsWith(src)) img.src = src;
  });
  const el = h('div.avatar-pick', { role: 'radiogroup', 'aria-label': 'Pick your player' }, ...buttons);
  return { el, refresh: paint, get value() { return selected; } };
}
