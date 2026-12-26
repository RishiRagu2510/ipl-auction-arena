// Quick reactions on screen (docs/adr/0071): each floats for a moment, then goes.
import { Reaction, type ServerEvent } from '@arena/contracts';

export const EMOJI: Record<Reaction, { emoji: string; label: string }> = {
  CLAP: { emoji: '👏', label: 'Clap' },
  FIRE: { emoji: '🔥', label: 'Fire' },
  LAUGH: { emoji: '😂', label: 'Laugh' },
  WOW: { emoji: '😮', label: 'Wow' },
};
export const REACTIONS = Reaction.options;

export const SHOW_MS = 3000;
const MOST = 6;

export interface Floating {
  seq: number;
  franchiseId: number;
  reaction: Reaction;
}

/**
 * Adds a reaction as it arrives. One that is old, replayed after a dropped connection, is left out
 * (ageMs: how long ago the server sent it), and so is one already shown.
 */
export function addReaction(list: Floating[], e: ServerEvent, ageMs: number): Floating[] {
  if (e.type !== 'reaction' || ageMs > SHOW_MS || list.some((x) => x.seq === e.seq)) return list;
  return [...list, { seq: e.seq, ...e.payload }].slice(-MOST);
}
