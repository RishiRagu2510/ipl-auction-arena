// The season rollover on the server (P2-01; docs/adr/0029): the league module's change, the
// ratings version from the catalog for the frozen ruleset, and the room told with the new purses.
import { ratingsVersion } from '@arena/catalog';
import { endSeasonWithoutMatches, type NewSeason, startNextSeason } from '@arena/league';
import type { Db } from '../db/client';
import type { RoomEvents } from '../ws/room-events';
import { roomState } from './room-state';

export async function endSeasonEarly(
  d: { db: Db; events: RoomEvents },
  creatorId: string,
  leagueId: string,
): Promise<void> {
  const seasonNo = await endSeasonWithoutMatches(d.db, creatorId, leagueId);
  await d.events.publish(leagueId, 'season.phase', { seasonNo, phase: 'ARCHIVED' });
}

export async function nextSeason(
  d: { db: Db; events: RoomEvents },
  creatorId: string,
  leagueId: string,
): Promise<NewSeason> {
  const s = await startNextSeason(d.db, creatorId, leagueId, {
    ratingsVersion: await ratingsVersion(d.db),
  });
  const state = await roomState(d.db, leagueId);
  await d.events.publish(leagueId, 'season.phase', {
    seasonNo: s.seasonNo,
    phase: s.phase,
    ...(state ? { franchises: state.franchises } : {}),
  });
  return s;
}
