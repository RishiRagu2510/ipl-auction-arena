// League ratings at the season rollover (README "Ratings after each season"; ROADMAP P5-05;
// docs/adr/0052, 0053). When the creator starts the next season, in the same transaction, every
// player who played last season (or already had a league rating) gets this season's rating from
// last season's Arena record: compared within his role, 20% of the old adjustment given back, at
// most 5 points a season, within ±15 of his role's starting value. Super Over balls are not in
// the Arena record, so they never count. Rows are frozen; past seasons never change. Owner
// decision (19 December 2026): the simulator, the AI lineups and the bots all use these ratings;
// owners never see them, only the Arena record.
import { baseRates, playersById, type RoleRatings, roleRatings } from '@arena/catalog';
import {
  currentRatings,
  leagueSeasons,
  type SeasonRating,
  seasonRatings,
  seasonStats,
  writeSeasonRatings,
} from '@arena/league';
import { RATING_RULES, seasonAverages, updateRatings } from '@arena/rules';
import { type BaseRates, calibrationTable } from '@arena/sim-engine';
import { stageOf, tournamentOf } from '@arena/tournament';
import type { Db } from '../db/client';

/**
 * Computes and freezes a new season's ratings from the season before. Returns the rows written
 * (none for season 1, which plays at the role starting values).
 */
export async function freezeSeasonRatings(
  tx: Db,
  leagueId: string,
  seasonNo: number,
  version: string,
): Promise<number> {
  if (seasonNo < 2) return 0;
  const last = (await leagueSeasons(tx, leagueId)).find((s) => s.seasonNo === seasonNo - 1);
  if (!last) return 0;
  const roles = await roleRatings(tx, version);
  if (!roles) throw new Error(`role ratings ${version} missing`);
  const before = await seasonRatings(tx, leagueId, seasonNo - 1);
  const stats = await seasonStats(tx, last.seasonId);
  const ids = [...new Set([...before.keys(), ...stats.map((s) => s.playerId)])];
  if (ids.length === 0) return 0;
  const info = await playersById(tx, ids);
  // The base rates the season was played with (its tournament's), else the latest loaded.
  const tournamentId = await tournamentOf(tx, last.seasonId);
  const stage = tournamentId ? await stageOf(tx, tournamentId) : null;
  const rates = await baseRates(tx, stage?.baseRatesVersion);
  if (!rates) throw new Error('base rates missing');
  const table = calibrationTable(rates.data as BaseRates);
  const byId = new Map(stats.map((s) => [s.playerId, s]));
  const changes = updateRatings(
    ids.flatMap((id) => {
      const p = info.get(id);
      if (!p) return [];
      const old = before.get(id);
      return [
        {
          playerId: id,
          start: roles[p.role],
          adjustment: { bat: old?.adjBat ?? 0, bowl: old?.adjBowl ?? 0 },
          stats: byId.get(id) ?? null,
        },
      ];
    }),
    table,
    seasonAverages(stats),
    RATING_RULES,
  );
  const rows: SeasonRating[] = changes.map((c) => {
    const role = (info.get(c.playerId) as { role: keyof RoleRatings }).role;
    return {
      playerId: c.playerId,
      bat: roles[role].bat + c.bat,
      bowl: roles[role].bowl + c.bowl,
      adjBat: c.bat,
      adjBowl: c.bowl,
      startVersion: version,
    };
  });
  return writeSeasonRatings(tx, leagueId, seasonNo, rows);
}

/** A player's bat and bowl in the league now: his frozen rating, else his role's starting value. */
export type RatingOf = (playerId: number, role: keyof RoleRatings) => { bat: number; bowl: number };

export async function leagueRatingOf(
  db: Db,
  leagueId: string,
  roles: RoleRatings,
): Promise<RatingOf> {
  const rows = await currentRatings(db, leagueId);
  return (playerId, role) => {
    const r = rows.get(playerId);
    return r ? { bat: r.bat, bowl: r.bowl } : roles[role];
  };
}
