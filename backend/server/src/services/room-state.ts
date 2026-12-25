// The room.state snapshot a client gets on entering (or when it missed too much to RESUME).
// Built from the league roster and the catalog's overseas flags; the live lot comes with the
// auction engine (P1-07). Purse here is the season purse less the prices of players under
// contract; the auction's purse ledger (P1-10) will own this figure.
import type { AuctionEngine } from '@arena/auction';
import { overseasPlayerIds } from '@arena/catalog';
import { pursesLeft, roomRoster } from '@arena/league';
import type { Db } from '../db/client';

export async function roomState(db: Db, leagueId: string, engine?: AuctionEngine) {
  const roster = await roomRoster(db, leagueId);
  if (!roster) return null;
  const overseas = await overseasPlayerIds(
    db,
    roster.franchises.flatMap((f) => f.players.map((p) => p.playerId)),
  );
  // Valkey holds the live auction only while this season is in its auction; after it (and in
  // later seasons) the finished state there belongs to an earlier phase (P2-01).
  const live = engine && roster.phase === 'AUCTION' ? await engine.snapshot(leagueId) : null;
  const left = pursesLeft(roster);
  if (live) {
    // During the auction Valkey has the live purses, squads and lot.
    return {
      leagueId,
      seasonNo: roster.seasonNo,
      phase: roster.phase as 'AUCTION',
      franchises: live.franchises.map((f) => ({
        franchiseId: f.franchiseId,
        purse: f.purse,
        squadSize: f.squad,
        overseas: f.overseas,
        isBot: roster.franchises.find((r) => r.franchiseId === f.franchiseId)?.isBot ?? true,
        rtmCards: f.rtmCards,
      })),
      lot: live.lot,
      ...(live.status === 'FINISHED' ? { finished: true as const } : {}),
    };
  }
  return {
    leagueId,
    seasonNo: roster.seasonNo,
    phase: roster.phase as 'SETUP',
    franchises: roster.franchises.map((f) => ({
      franchiseId: f.franchiseId,
      purse: left.get(f.franchiseId) ?? roster.seasonPurse,
      squadSize: f.players.length,
      overseas: f.players.filter((p) => overseas.has(p.playerId)).length,
      isBot: f.isBot,
    })),
    lot: null,
  };
}
