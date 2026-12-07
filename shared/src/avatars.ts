/**
 * The people players can walk the floor as: the studio's Meshy player models, baked to sprite
 * sheets by tools/avatars/bake.mjs (client/public/assets/avatars/<id>/). Shirts take the
 * player's team colour.
 */
export const AVATARS = ['woman-1', 'woman-2', 'man-1', 'man-2', 'man-3', 'man-4'] as const;
export type AvatarId = (typeof AVATARS)[number];

export function isAvatar(v: unknown): v is AvatarId {
  return typeof v === 'string' && (AVATARS as readonly string[]).includes(v);
}

/** A stable pick for players who haven't chosen yet, so everyone sees the same person. */
export function defaultAvatar(playerId: string): AvatarId {
  let h = 2166136261;
  for (let i = 0; i < playerId.length; i++) h = Math.imul(h ^ playerId.charCodeAt(i), 16777619) >>> 0;
  return AVATARS[h % AVATARS.length];
}
