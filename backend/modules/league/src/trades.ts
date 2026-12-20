// The trade window's records (owner decisions, 20 December 2026; docs/adr/0065). League tables
// only: the server checks each trade with @arena/rules before anything here is written.
import type { SqlClient } from './sql';

export type TradeStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN' | 'VOID';

export interface TradeSeason {
  seasonId: string;
  leagueId: string;
  seasonNo: number;
  status: string;
  purse: number;
  /** Epoch ms when the window closes by itself; null before it opens. */
  deadline: number | null;
  creatorId: string;
}

export async function tradeSeason(
  db: SqlClient,
  seasonId: string,
  lock = false,
): Promise<TradeSeason | null> {
  const r = (
    await db.query<{
      league_id: string;
      season_no: number;
      status: string;
      purse: number;
      trade_deadline: Date | null;
      owner_id: string;
    }>(
      `SELECT s.league_id, s.season_no, s.status, s.purse, s.trade_deadline, l.owner_id
         FROM league.seasons s JOIN league.leagues l ON l.id = s.league_id
        WHERE s.id = $1${lock ? ' FOR UPDATE OF s' : ''}`,
      [seasonId],
    )
  ).rows[0];
  return r
    ? {
        seasonId,
        leagueId: r.league_id,
        seasonNo: r.season_no,
        status: r.status,
        purse: r.purse,
        deadline: r.trade_deadline?.getTime() ?? null,
        creatorId: r.owner_id,
      }
    : null;
}

/** AUCTION to TRADES, with the time it closes by itself. False if the season was not in AUCTION. */
export async function openTradeWindow(
  db: SqlClient,
  seasonId: string,
  deadline: number,
): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE league.seasons SET status = 'TRADES', held = NULL, trade_deadline = $2
      WHERE id = $1 AND status = 'AUCTION' RETURNING id`,
    [seasonId, new Date(deadline)],
  );
  return rows.length === 1;
}

/** TRADES to LEAGUE_STAGE; offers still open lapse (VOID). False if the window was not open. */
export async function closeTradeWindow(db: SqlClient, seasonId: string): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE league.seasons SET status = 'LEAGUE_STAGE' WHERE id = $1 AND status = 'TRADES' RETURNING id`,
    [seasonId],
  );
  if (rows.length !== 1) return false;
  await db.query(
    `UPDATE league.trades SET status = 'VOID', decided_at = now() WHERE season_id = $1 AND status = 'PENDING'`,
    [seasonId],
  );
  return true;
}

/** Seasons whose trade window is past its deadline. */
export async function dueTradeWindows(db: SqlClient): Promise<string[]> {
  return (
    await db.query<{ id: string }>(
      `SELECT id FROM league.seasons WHERE status = 'TRADES' AND trade_deadline <= now()`,
    )
  ).rows.map((r) => r.id);
}

export interface TradeRow {
  tradeId: string;
  seasonId: string;
  leagueId: string;
  fromFranchise: number;
  toFranchise: number;
  give: number[];
  take: number[];
  status: TradeStatus;
  createdAt: number;
  decidedAt: number | null;
}

type Raw = {
  id: string;
  season_id: string;
  league_id: string;
  from_franchise: number;
  to_franchise: number;
  give: string[];
  take: string[];
  status: TradeStatus;
  created_at: Date;
  decided_at: Date | null;
};
const asRow = (r: Raw): TradeRow => ({
  tradeId: r.id,
  seasonId: r.season_id,
  leagueId: r.league_id,
  fromFranchise: r.from_franchise,
  toFranchise: r.to_franchise,
  give: r.give.map(Number),
  take: r.take.map(Number),
  status: r.status,
  createdAt: r.created_at.getTime(),
  decidedAt: r.decided_at?.getTime() ?? null,
});
const COLUMNS =
  'id, season_id, league_id, from_franchise, to_franchise, give, take, status, created_at, decided_at';

export async function insertTrade(
  db: SqlClient,
  t: {
    seasonId: string;
    leagueId: string;
    fromFranchise: number;
    toFranchise: number;
    give: number[];
    take: number[];
    createdBy: string;
  },
): Promise<TradeRow> {
  const { rows } = await db.query<Raw>(
    `INSERT INTO league.trades (season_id, league_id, from_franchise, to_franchise, give, take, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${COLUMNS}`,
    [t.seasonId, t.leagueId, t.fromFranchise, t.toFranchise, t.give, t.take, t.createdBy],
  );
  return asRow(rows[0] as Raw);
}

export async function tradeById(
  db: SqlClient,
  tradeId: string,
  lock = false,
): Promise<TradeRow | null> {
  const { rows } = await db.query<Raw>(
    `SELECT ${COLUMNS} FROM league.trades WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [tradeId],
  );
  return rows[0] ? asRow(rows[0]) : null;
}

/** A season's trades, newest first. */
export async function seasonTrades(db: SqlClient, seasonId: string): Promise<TradeRow[]> {
  const { rows } = await db.query<Raw>(
    `SELECT ${COLUMNS} FROM league.trades WHERE season_id = $1 ORDER BY created_at DESC, id`,
    [seasonId],
  );
  return rows.map(asRow);
}

/** Ends an open offer (answered or withdrawn). False if it was no longer open. */
export async function decideTrade(
  db: SqlClient,
  tradeId: string,
  status: Exclude<TradeStatus, 'PENDING'>,
): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE league.trades SET status = $2, decided_at = now() WHERE id = $1 AND status = 'PENDING' RETURNING id`,
    [tradeId, status],
  );
  return rows.length === 1;
}

/** Open offers that include any of these players lapse (they have moved). Returns their ids. */
export async function voidTradesWith(
  db: SqlClient,
  seasonId: string,
  playerIds: number[],
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE league.trades SET status = 'VOID', decided_at = now()
      WHERE season_id = $1 AND status = 'PENDING' AND (give && $2::bigint[] OR take && $2::bigint[])
      RETURNING id`,
    [seasonId, playerIds],
  );
  return rows.map((r) => r.id);
}

/**
 * Moves players to their new franchise at the same price. A contract begun in an earlier season
 * ends with the last season and a TRADE contract starts this season, so history keeps who he
 * played for; one begun this season (bought in this auction) changes hands as it is.
 */
export async function moveContracts(
  db: SqlClient,
  leagueId: string,
  seasonNo: number,
  moves: { playerId: number; from: number; to: number }[],
): Promise<void> {
  for (const m of moves) {
    const c = (
      await db.query<{ id: string; from_season: number; price: number }>(
        `SELECT id, from_season, price FROM league.contracts
          WHERE league_id = $1 AND player_id = $2 AND franchise_id = $3 AND to_season IS NULL
          FOR UPDATE`,
        [leagueId, m.playerId, m.from],
      )
    ).rows[0];
    if (!c) throw new Error(`player ${m.playerId} is not under contract with franchise ${m.from}`);
    if (c.from_season < seasonNo) {
      await db.query('UPDATE league.contracts SET to_season = $2 WHERE id = $1', [
        c.id,
        seasonNo - 1,
      ]);
      await db.query(
        `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source, traded_from)
         VALUES ($1, $2, $3, $4, $5, 'TRADE', $6)`,
        [leagueId, m.to, m.playerId, seasonNo, c.price, m.from],
      );
    } else {
      await db.query(
        `UPDATE league.contracts SET franchise_id = $2, source = 'TRADE', traded_from = $3 WHERE id = $1`,
        [c.id, m.to, m.from],
      );
    }
  }
}
