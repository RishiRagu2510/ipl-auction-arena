// The room.state snapshot a client gets on entering (or when it missed too much to RESUME).
// Built from the league roster and the catalog's overseas flags; the live lot comes with the
// auction engine (P1-07). Purse here is the season purse less the prices of players under
// contract; the auction's purse ledger (P1-10) will own this figure.
import { overseasPlayerIds } from '@arena/catalog';
import { roomRoster } from '@arena/league';
import type { Db } from '../db/client';

export async function roomState(db: Db, leagueId: string) {
  const roster = await roomRoster(db, leagueId);
  if (!roster) return null;
  const overseas = await overseasPlayerIds(
    db,
    roster.franchises.flatMap((f) => f.players.map((p) => p.playerId)),
  );
  return {
    leagueId,
    seasonNo: roster.seasonNo,
    phase: roster.phase as 'SETUP',
    franchises: roster.franchises.map((f) => ({
      franchiseId: f.franchiseId,
      purse: roster.seasonPurse - f.players.reduce((sum, p) => sum + p.price, 0),
      squadSize: f.players.length,
      overseas: f.players.filter((p) => overseas.has(p.playerId)).length,
      isBot: f.isBot,
    })),
    lot: null,
  };
}
