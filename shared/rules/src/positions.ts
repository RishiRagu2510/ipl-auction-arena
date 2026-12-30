// Where a player bats in a usual side, and whether a squad already has that position filled (docs/adr/0081).
// Decided by role only: the side is 4 batters, a keeper, 2 all-rounders and 4 bowlers, as in the team
// of the season. No player's real batting position is known or guessed.
import { DEFAULT_BOT_SETTINGS, type Role } from './bots';

export interface Position {
  key: 'TOP' | 'KEEPER' | 'MIDDLE' | 'BOWLERS';
  roles: readonly Role[];
  /** First and last place in the batting order. */
  from: number;
  to: number;
}
const POSITIONS: readonly Position[] = [
  { key: 'TOP', roles: ['BAT'], from: 1, to: 4 },
  { key: 'KEEPER', roles: ['WK'], from: 5, to: 5 },
  { key: 'MIDDLE', roles: ['AR'], from: 6, to: 7 },
  { key: 'BOWLERS', roles: ['PACE', 'SPIN'], from: 8, to: 11 },
];

export interface PositionNeed extends Position {
  /** Players the squad has for it, and how many play at once. */
  have: number;
  places: number;
  /** OPEN: a place in the XI is free. COVER: filled, but a reserve is worth having. FULL: covered too. */
  state: 'OPEN' | 'COVER' | 'FULL';
}

/** Every position of a side, with what the squad has for it. */
export function positionNeeds(squad: readonly Role[]): PositionNeed[] {
  return POSITIONS.map((p) => {
    const have = squad.filter((r) => p.roles.includes(r)).length;
    const places = p.to - p.from + 1;
    const wanted = p.roles.reduce((t, r) => t + DEFAULT_BOT_SETTINGS.targets[r], 0);
    return {
      ...p,
      have,
      places,
      state: have < places ? 'OPEN' : have < wanted ? 'COVER' : 'FULL',
    };
  });
}

/** The position a player of this role would take. */
export const positionOf = (role: Role, squad: readonly Role[]): PositionNeed =>
  positionNeeds(squad).find((p) => p.roles.includes(role)) as PositionNeed;
