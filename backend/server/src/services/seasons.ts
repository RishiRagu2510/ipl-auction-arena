// The season rollover on the server (P2-01; docs/adr/0029): the league module's change, the
// ratings version from the catalog for the frozen ruleset, this season's league ratings frozen in
// the same transaction (P5-05; docs/adr/0053), and the room told with the new purses.
import { ratingsVersion } from '@arena/catalog';
import { type NewSeason, startNextSeason } from '@arena/league';
import type { PgBoss } from 'pg-boss';
import type { Db } from '../db/client';
import type { RoomEvents } from '../ws/room-events';
import type { Alert } from './alerts';
import { freezeSeasonRatings } from './ratings';
import { announceRetention } from './retention';
import { roomState } from './room-state';
import { ensureSeasonFixtures } from './tournament';

export async function nextSeason(
  d: { db: Db; events: RoomEvents; boss: PgBoss },
  creatorId: string,
  leagueId: string,
): Promise<NewSeason> {
  const version = await ratingsVersion(d.db);
  const s = await startNextSeason(
    d.db,
    creatorId,
    leagueId,
    { ratingsVersion: version },
    async (tx, created) => {
      // The league module hands back the server's own transaction (a Db).
      if (version) await freezeSeasonRatings(tx as Db, created.leagueId, created.seasonNo, version);
    },
  );
  await ensureSeasonFixtures(d.db, s.seasonId); // from the draw made with the season (P4-01)
  const state = await roomState(d.db, leagueId);
  await d.events.publish(leagueId, 'season.phase', {
    seasonNo: s.seasonNo,
    phase: s.phase,
    ...(state ? { franchises: state.franchises } : {}),
  });
  // The retention window opens with the season (P2-02): closed by a job at the deadline (and by
  // the once-a-minute sweep, should this job be lost).
  await d.boss.send(
    'retention.close',
    { seasonId: s.seasonId },
    { startAfter: new Date(s.retentionDeadline), singletonKey: s.seasonId },
  );
  if (s.maxRetentions > 0)
    await d.boss.send('alerts.send', {
      kind: 'RETENTION',
      leagueId,
      seasonId: s.seasonId,
      startedBy: creatorId,
      keep: s.maxRetentions,
    } satisfies Alert);
  await announceRetention(d, { ...s, leagueId });
  return s;
}
