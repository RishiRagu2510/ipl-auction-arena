// Career pages inside the league history (README "History"; ROADMAP P5-03; docs/adr/0051), members
// only: a player's Arena record season by season (the season being played included and marked),
// the team, price and way he came each season, and his awards; and the list of every player who
// has played in the league. Only this league's own records, never real IPL statistics.
import { playersById } from '@arena/catalog';
import type { LeaguePlayers, PlayerCareer } from '@arena/contracts';
import {
  leagueCareers,
  leagueSeasons,
  memberFranchise,
  playerCareer,
  playerContracts,
  seasonAwards,
} from '@arena/league';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';

/** Seasons whose squads are settled: the auction is over. */
const SETTLED = new Set(['LEAGUE_STAGE', 'PLAYOFFS', 'COMPLETE', 'ARCHIVED']);
const PLAYER_AWARDS = new Set(['ORANGE_CAP', 'PURPLE_CAP', 'MOST_SIXES', 'MVP']);

export async function careerOf(
  db: Db,
  leagueId: string,
  playerId: number,
  userId: string,
): Promise<PlayerCareer> {
  if ((await memberFranchise(db, leagueId, userId)) === null) throw new HttpError('NOT_A_MEMBER');
  const player = (await playersById(db, [playerId])).get(playerId);
  if (!player) throw new HttpError('NOT_FOUND');
  const record = await playerCareer(db, leagueId, playerId);
  const contracts = await playerContracts(db, leagueId, playerId);
  const seasons = await leagueSeasons(db, leagueId);
  const squads: PlayerCareer['squads'] = [];
  for (const s of seasons) {
    if (!SETTLED.has(s.phase)) continue;
    const c = contracts.find(
      (x) => x.fromSeason <= s.seasonNo && (x.toSeason === null || x.toSeason >= s.seasonNo),
    );
    if (c)
      squads.push({
        seasonNo: s.seasonNo,
        franchiseId: c.franchiseId,
        price: c.price,
        source: c.source,
      });
  }
  const awards: PlayerCareer['awards'] = [];
  for (const s of seasons)
    for (const a of await seasonAwards(db, s.seasonId))
      if (a.playerId === playerId && PLAYER_AWARDS.has(a.award))
        awards.push({
          seasonNo: s.seasonNo,
          award: a.award as PlayerCareer['awards'][number]['award'],
          franchiseId: a.franchiseId,
          value: a.value,
        });
  return {
    player,
    career: record?.career ?? null,
    seasons: record?.seasons ?? [],
    squads,
    awards,
  };
}

export async function leaguePlayers(
  db: Db,
  leagueId: string,
  userId: string,
): Promise<LeaguePlayers> {
  if ((await memberFranchise(db, leagueId, userId)) === null) throw new HttpError('NOT_A_MEMBER');
  const rows = await leagueCareers(db, leagueId);
  const info = await playersById(
    db,
    rows.map((r) => r.playerId),
  );
  return {
    players: rows.flatMap((r) => {
      const p = info.get(r.playerId);
      return p ? [{ ...r, name: p.name, role: p.role, isOverseas: p.isOverseas }] : [];
    }),
  };
}
