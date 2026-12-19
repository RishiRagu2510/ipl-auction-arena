// A league's history (ROADMAP P3-02; docs/adr/0038): squads by season, who bought whom and for how
// much, and retention and RTM prices. Members only (the routes check). Built from the league's own
// records: contracts, retention picks and the auction's lots, never real IPL statistics.
import { roomRecord } from '@arena/auction';
import { playerSummaries } from '@arena/catalog';
import type { SeasonHistoryResponse } from '@arena/contracts';
import { leagueSeasons, retentionPicks, seasonContracts } from '@arena/league';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { seasonRtmCards } from './retention';
import { ensureSeasonFixtures } from './tournament';

export async function historySeasons(db: Db, leagueId: string) {
  return {
    seasons: (await leagueSeasons(db, leagueId)).map((s) => ({
      seasonNo: s.seasonNo,
      kind: s.kind,
      phase: s.phase as SeasonHistoryResponse['phase'],
      purse: s.purse,
    })),
  };
}

export async function seasonHistory(
  db: Db,
  leagueId: string,
  seasonNo: number,
): Promise<SeasonHistoryResponse> {
  const s = (await leagueSeasons(db, leagueId)).find((x) => x.seasonNo === seasonNo);
  if (!s) throw new HttpError('NOT_FOUND');
  const contracts = await seasonContracts(db, leagueId, seasonNo);
  const stage = await ensureSeasonFixtures(db, s.seasonId);
  const record = await roomRecord(db, s.seasonId);
  const lots = record?.lots ?? [];
  // Picks stay hidden until the window closes (README); season 1 has none.
  const picks = seasonNo > 1 && s.retentionClosed ? await retentionPicks(db, s.seasonId) : [];
  const cards = picks.length ? await seasonRtmCards(db, s.seasonId) : new Map<number, number>();
  const info = await playerSummaries(db, [
    ...contracts.map((c) => c.playerId),
    ...lots.map((l) => l.playerId),
    ...picks.flatMap((p) => p.playerIds),
  ]);
  const player = (playerId: number) => {
    const p = info.get(playerId);
    if (!p) throw new Error(`player ${playerId} is not in the catalog`);
    return { playerId, name: p.name, role: p.role, isOverseas: p.isOverseas };
  };
  return {
    seasonNo,
    seasonId: s.seasonId,
    kind: s.kind,
    phase: s.phase as SeasonHistoryResponse['phase'],
    purse: s.purse,
    franchises: Array.from({ length: 10 }, (_, i) => {
      const franchiseId = i + 1;
      const mine = contracts.filter((c) => c.franchiseId === franchiseId);
      const pick = picks.find((p) => p.franchiseId === franchiseId);
      return {
        franchiseId,
        players: mine.map((c) => ({ ...player(c.playerId), price: c.price, source: c.source })),
        spent: mine.filter((c) => c.fromSeason === seasonNo).reduce((t, c) => t + c.price, 0),
        retention: pick
          ? {
              kept: pick.playerIds.map((id, k) => ({ ...player(id), price: pick.prices[k] ?? 0 })),
              by: pick.source,
              rtmCards: cards.get(franchiseId) ?? 0,
            }
          : null,
        rtmUsed: lots.filter((l) => l.rtm && l.franchiseId === franchiseId).length,
      };
    }),
    tables: stage ? { A: stage.tables.A, B: stage.tables.B } : null,
    fixtures: (stage?.fixtures ?? []).map((f) => ({
      matchNo: f.matchNo,
      matchday: f.matchday,
      table: f.table,
      home: f.home,
      away: f.away,
      status: f.status,
    })),
    lots: lots.map((l) => ({
      ...player(l.playerId),
      lotNo: l.lotNo,
      round: l.round,
      status: l.status,
      franchiseId: l.franchiseId,
      price: l.price,
      rtm: l.rtm,
    })),
  };
}
