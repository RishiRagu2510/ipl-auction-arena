// A player's figures in one match, in a few characters: "45*", "3/22", "45* and 3/22".
import type { Role, Scouting } from '@arena/contracts';

type Match = Scouting['form'][number]['matches'][number];

export function formText(m: Match, role: Role): string {
  const bat = m.batted ? `${m.runs}${m.out ? '' : '*'}` : null;
  const bowl = m.ballsBowled ? `${m.wickets}/${m.runsConceded}` : null;
  // Each role's own work first; the other only when there is nothing else, or for an all-rounder.
  const parts =
    role === 'AR'
      ? [bat, bowl]
      : role === 'PACE' || role === 'SPIN'
        ? [bowl ?? bat]
        : [bat ?? bowl];
  return parts.filter(Boolean).join(' and ') || 'did not bat or bowl';
}
