// My record against each friend in a league (docs/adr/0072), over all its seasons: only matches both
// of us took part in. This league only; quick matches are not counted.
import type { Rivals } from '@arena/contracts';
import { displayNames } from '@arena/identity';
import { humanOwners, leagueSeasons, memberFranchise } from '@arena/league';
import { headToHead } from '@arena/rules';
import { matchesBothPlayed } from '@arena/tournament';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';

export async function rivals(db: Db, leagueId: string, userId: string): Promise<Rivals> {
  const me = await memberFranchise(db, leagueId, userId);
  if (me === null) throw new HttpError('NOT_A_MEMBER');
  const owners = [...(await humanOwners(db, leagueId))].filter(([f]) => f !== me);
  const [seasons, names] = await Promise.all([
    leagueSeasons(db, leagueId),
    displayNames(
      db,
      owners.map(([, id]) => id),
    ),
  ]);
  const matches = await matchesBothPlayed(
    db,
    seasons.map((s) => s.seasonId),
  );
  return {
    rivals: owners
      .map(([franchiseId, id]) => ({
        franchiseId,
        ownerName: names.get(id) ?? 'Owner',
        ...headToHead(matches, me, franchiseId),
      }))
      .sort((a, b) => b.played - a.played || a.franchiseId - b.franchiseId),
  };
}
