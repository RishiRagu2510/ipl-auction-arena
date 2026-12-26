// The trade window on the server (owner decisions, 20 December 2026; docs/adr/0065). After each
// season's auction, when a franchise has a human owner, the season waits in TRADES:
// owners offer players for players, the other owner accepts or declines, and the creator starts
// the season (or it starts by itself 48 hours after the window opened; a once-a-minute sweep).
// Each player keeps his contract price; purses follow (the season purse less the players' prices).
// The server checks every trade again at acceptance, inside one transaction.
import { playersById, ratingsVersion, roleRatings } from '@arena/catalog';
import type { ErrorCode, TradeOffer, TradeOfferRequest, TradesView } from '@arena/contracts';
import {
  closeTradeWindow,
  currentSquads,
  decideTrade,
  dueTradeWindows,
  humanOwners,
  insertTrade,
  memberFranchise,
  moveContracts,
  openTradeWindow,
  seasonTrades,
  type TradeRow,
  type TradeSeason,
  tradeById,
  tradeSeason,
  voidTradesWith,
} from '@arena/league';
import {
  botAcceptsTrade,
  checkTrade,
  type TradeError,
  type TradePlayer,
  type TradeWorth,
} from '@arena/rules';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { RoomEvents } from '../ws/room-events';
import { geminiEvaluateTrade } from './gemini';
import { leagueRatingOf } from './ratings';
import { roomState } from './room-state';

export interface TradesDeps {
  db: Db;
  events: RoomEvents;
}

/** How long the window stays open if the creator never starts the season (owner: 48 hours). */
export const TRADE_WINDOW_MS = 48 * 60 * 60 * 1000;

type Sql = Db;

const ERROR: Record<TradeError, ErrorCode> = {
  TRADE_EMPTY: 'TRADE_EMPTY',
  TRADE_SAME_TEAM: 'TRADE_SAME_TEAM',
  DUPLICATE_PLAYER: 'DUPLICATE_PLAYER',
  NOT_IN_SQUAD: 'TRADE_PLAYER_GONE',
  TRADE_SQUAD_SIZE: 'TRADE_SQUAD_SIZE',
  TOO_MANY_OVERSEAS: 'TRADE_OVERSEAS',
  PURSE_EXCEEDED: 'TRADE_PURSE',
  CANNOT_FIELD_XI: 'TRADE_CANNOT_FIELD_XI',
};

/**
 * Called as the auction finishes, inside its transaction: opens the trade window when at least
 * one franchise has a human owner. Returns the deadline, or null when there is
 * no window (the caller moves the season straight to the league stage).
 */
export async function openTradesIfAny(
  tx: Sql,
  leagueId: string,
  seasonId: string,
  now = Date.now(),
): Promise<number | null> {
  if ((await humanOwners(tx, leagueId)).size < 1) return null;
  const deadline = now + TRADE_WINDOW_MS;
  return (await openTradeWindow(tx, seasonId, deadline)) ? deadline : null;
}

/** Every franchise's squad with what a trade needs, and the players' names. */
async function squadsOf(db: Sql, leagueId: string) {
  const squads = await currentSquads(db, leagueId);
  const info = await playersById(
    db,
    [...squads.values()].flat().map((p) => p.playerId),
  );
  const view = (playerId: number, price: number) => {
    const p = info.get(playerId);
    if (!p) throw new Error(`player ${playerId} is not in the catalog`);
    return { playerId, name: p.name, role: p.role, isOverseas: p.isOverseas, price };
  };
  const byFranchise = new Map<number, ReturnType<typeof view>[]>();
  for (const [f, players] of squads)
    byFranchise.set(
      f,
      players.map((p) => view(p.playerId, p.lastPrice)),
    );
  return { byFranchise };
}

const asTradePlayers = (players: { playerId: number; isOverseas: boolean; price: number }[]) =>
  players.map(
    (p): TradePlayer => ({ playerId: p.playerId, isOverseas: p.isOverseas, price: p.price }),
  );

async function seasonOrFail(db: Sql, seasonId: string, lock = false): Promise<TradeSeason> {
  const s = await tradeSeason(db, seasonId, lock);
  if (!s) throw new HttpError('NOT_FOUND');
  return s;
}

const isOpen = (s: TradeSeason) => s.status === 'TRADES';

export async function tradesView(db: Db, seasonId: string, userId: string): Promise<TradesView> {
  const s = await seasonOrFail(db, seasonId);
  const mine = await memberFranchise(db, s.leagueId, userId);
  if (mine === null) throw new HttpError('NOT_A_MEMBER');
  const { byFranchise } = await squadsOf(db, s.leagueId);
  const trades = await seasonTrades(db, seasonId);
  // Prices of players in finished trades are their prices when traded: the contract price, which
  // a trade does not change.
  const priceNow = new Map(
    [...byFranchise.values()].flat().map((p) => [p.playerId, p.price] as const),
  );
  const named = await playersById(
    db,
    trades.flatMap((t) => [...t.give, ...t.take]),
  );
  const show = (id: number) => {
    const p = named.get(id);
    return {
      playerId: id,
      name: p?.name ?? `Player ${id}`,
      role: p?.role ?? 'BAT',
      isOverseas: p?.isOverseas ?? false,
      price: priceNow.get(id) ?? 0,
    };
  };
  const offer = (t: TradeRow): TradeOffer => ({
    tradeId: t.tradeId,
    from: t.fromFranchise,
    to: t.toFranchise,
    give: t.give.map(show),
    take: t.take.map(show),
    status: t.status,
    createdAt: t.createdAt,
    decidedAt: t.decidedAt,
  });
  const spent = (f: number) => (byFranchise.get(f) ?? []).reduce((sum, p) => sum + p.price, 0);
  return {
    seasonNo: s.seasonNo,
    status: isOpen(s) ? 'OPEN' : 'CLOSED',
    deadline: s.deadline,
    seasonPurse: s.purse,
    myFranchise: mine,
    squads: [...byFranchise.keys()]
      .sort((a, b) => a - b)
      .map((f) => ({
        franchiseId: f,
        purse: s.purse - spent(f),
        players: byFranchise.get(f) ?? [],
      })),
    // Everyone sees completed trades; an offer's details only its two franchises.
    trades: trades
      .filter((t) => t.status === 'ACCEPTED' || t.fromFranchise === mine || t.toFranchise === mine)
      .map(offer),
  };
}

/** Checks a trade against the squads as they are now; throws the first problem. */
async function checkNow(
  db: Sql,
  s: TradeSeason,
  from: number,
  to: number,
  give: number[],
  take: number[],
) {
  const { byFranchise } = await squadsOf(db, s.leagueId);
  const check = checkTrade({
    from: { franchiseId: from, squad: asTradePlayers(byFranchise.get(from) ?? []) },
    to: { franchiseId: to, squad: asTradePlayers(byFranchise.get(to) ?? []) },
    give,
    get: take,
    seasonPurse: s.purse,
  });
  if (check.errors.length) throw new HttpError(ERROR[check.errors[0] as TradeError]);
  return check;
}

/** A bot's own view of an offer: `give` comes to it, `take` leaves it. */
async function botLikes(
  tx: Sql,
  s: TradeSeason,
  from: number,
  bot: number,
  give: readonly number[],
  take: readonly number[],
): Promise<boolean> {
  const version = await ratingsVersion(tx);
  const roles = version ? await roleRatings(tx, version) : null;
  if (!roles) throw new Error('no approved role ratings');
  const ratingOf = await leagueRatingOf(tx, s.leagueId, roles);
  const { byFranchise } = await squadsOf(tx, s.leagueId);
  const info = await playersById(tx, [...give, ...take]);
  const worth = (franchise: number, ids: readonly number[]) =>
    ids.map((id): TradeWorth => {
      const p = info.get(id);
      const held = byFranchise.get(franchise)?.find((x) => x.playerId === id);
      if (!p || !held) throw new HttpError('TRADE_PLAYER_GONE');
      return { role: p.role, basePrice: p.basePrice, price: held.price, ...ratingOf(id, p.role) };
    });
  return botAcceptsTrade(worth(from, give), worth(bot, take), roles);
}

/**
 * Gemini's view of an offer to a bot, asked before the database transaction: a slow answer (up to 4
 * seconds) must not hold the season's lock (docs/adr/0072). Asked only when the bot would accept;
 * every rule is checked again inside the transaction, so nothing here decides a trade on its own.
 */
async function secondOpinion(
  db: Db,
  seasonId: string,
  userId: string,
  req: TradeOfferRequest,
): Promise<boolean> {
  const s = await seasonOrFail(db, seasonId);
  const from = await memberFranchise(db, s.leagueId, userId);
  const { toFranchiseId: to, give, take } = req;
  if (from === null || !isOpen(s) || to === from) return true; // refused below
  if ((await humanOwners(db, s.leagueId)).has(to)) return true;
  await checkNow(db, s, from, to, give, take);
  if (!(await botLikes(db, s, from, to, give, take))) return true;
  const info = await playersById(db, [...give, ...take]);
  const names = (ids: number[]) => ids.map((id) => info.get(id)?.name ?? `Player ${id}`);
  const total = (ids: number[]) => ids.reduce((x, id) => x + (info.get(id)?.basePrice ?? 0), 0);
  return geminiEvaluateTrade({
    giveNames: names(give),
    takeNames: names(take),
    giveTotalLakh: total(give),
    takeTotalLakh: total(take),
  });
}

/** An owner offers some of their players for some of another human owner's players. */
export async function offerTrade(
  d: TradesDeps,
  seasonId: string,
  userId: string,
  req: TradeOfferRequest,
): Promise<TradeOffer> {
  const opinion = await secondOpinion(d.db, seasonId, userId, req);
  const made = await d.db.transaction(async (tx) => {
    const s = await seasonOrFail(tx, seasonId, true);
    const from = await memberFranchise(tx, s.leagueId, userId);
    if (from === null) throw new HttpError('NOT_A_MEMBER');
    if (!isOpen(s)) throw new HttpError('TRADES_CLOSED');
    if (req.toFranchiseId === from) throw new HttpError('TRADE_SAME_TEAM');
    const isBot = !(await humanOwners(tx, s.leagueId)).has(req.toFranchiseId);
    await checkNow(tx, s, from, req.toFranchiseId, req.give, req.take);
    const t = await insertTrade(tx, {
      seasonId,
      leagueId: s.leagueId,
      fromFranchise: from,
      toFranchise: req.toFranchiseId,
      give: req.give,
      take: req.take,
      createdBy: userId,
    });
    if (isBot) {
      const accept = opinion && (await botLikes(tx, s, from, req.toFranchiseId, t.give, t.take));
      if (accept) {
        await moveContracts(tx, s.leagueId, s.seasonNo, [
          ...t.give.map((playerId) => ({ playerId, from: t.fromFranchise, to: t.toFranchise })),
          ...t.take.map((playerId) => ({ playerId, from: t.toFranchise, to: t.fromFranchise })),
        ]);
        await decideTrade(tx, t.tradeId, 'ACCEPTED');
        await voidTradesWith(tx, s.seasonId, [...t.give, ...t.take]);
      } else {
        await decideTrade(tx, t.tradeId, 'DECLINED');
      }
    }
    return { s, t, isBot };
  });
  await d.events.publish(made.s.leagueId, 'trade.offered', {
    tradeId: made.t.tradeId,
    from: made.t.fromFranchise,
    to: made.t.toFranchise,
  });
  const view = await tradesView(d.db, seasonId, userId);
  return view.trades.find((x) => x.tradeId === made.t.tradeId) as TradeOffer;
}

/**
 * The other owner accepts or declines; the owner who offered may withdraw. An accepted trade is
 * checked again on the squads as they are now, the contracts move, and other open offers with
 * any of its players lapse.
 */
export async function answerTrade(
  d: TradesDeps,
  tradeId: string,
  userId: string,
  answer: 'ACCEPT' | 'DECLINE' | 'WITHDRAW',
): Promise<{ status: 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN' }> {
  const done = await d.db.transaction(async (tx) => {
    const found = await tradeById(tx, tradeId);
    if (!found) throw new HttpError('NOT_FOUND');
    // The season first, then the trade: the same lock order as an offer.
    const s = await seasonOrFail(tx, found.seasonId, true);
    const t = (await tradeById(tx, tradeId, true)) as TradeRow;
    const me = await memberFranchise(tx, s.leagueId, userId);
    if (me === null) throw new HttpError('NOT_A_MEMBER');
    const mayAnswer = answer === 'WITHDRAW' ? me === t.fromFranchise : me === t.toFranchise;
    if (!mayAnswer) throw new HttpError('FORBIDDEN');
    if (t.status !== 'PENDING') throw new HttpError('TRADE_NOT_OPEN');
    if (!isOpen(s)) throw new HttpError('TRADES_CLOSED');
    if (answer !== 'ACCEPT') {
      const status = answer === 'DECLINE' ? 'DECLINED' : 'WITHDRAWN';
      await decideTrade(tx, tradeId, status);
      return { s, t, status, voided: [] as string[] } as const;
    }
    await checkNow(tx, s, t.fromFranchise, t.toFranchise, t.give, t.take);
    await moveContracts(tx, s.leagueId, s.seasonNo, [
      ...t.give.map((playerId) => ({ playerId, from: t.fromFranchise, to: t.toFranchise })),
      ...t.take.map((playerId) => ({ playerId, from: t.toFranchise, to: t.fromFranchise })),
    ]);
    await decideTrade(tx, tradeId, 'ACCEPTED');
    const voided = await voidTradesWith(tx, s.seasonId, [...t.give, ...t.take]);
    return { s, t, status: 'ACCEPTED', voided } as const;
  });
  const { s, t, status, voided } = done;
  if (status === 'ACCEPTED') {
    const state = await roomState(d.db, s.leagueId);
    await d.events.publish(s.leagueId, 'trade.done', {
      tradeId,
      from: t.fromFranchise,
      to: t.toFranchise,
      give: t.give,
      take: t.take,
      ...(state ? { franchises: state.franchises } : {}),
    });
    for (const id of voided)
      await d.events.publish(s.leagueId, 'trade.updated', { tradeId: id, status: 'VOID' });
  } else await d.events.publish(s.leagueId, 'trade.updated', { tradeId, status });
  return { status };
}

/**
 * Proposes and executes up to 2 legal 1-for-1 trades between bot franchises when TRADES opens.
 */
export async function runBotTrades(tx: Sql, seasonId: string): Promise<void> {
  const s = await tradeSeason(tx, seasonId, true);
  if (!s || !isOpen(s)) return;
  const humans = await humanOwners(tx, s.leagueId);
  const { byFranchise } = await squadsOf(tx, s.leagueId);
  const bots = [...byFranchise].filter(([f, squad]) => !humans.has(f) && squad.length > 0);
  for (const [i, j] of [
    [0, 1],
    [2, 3],
  ] as const) {
    const [from, fromSquad] = bots[i] ?? [];
    const [to, toSquad] = bots[j] ?? [];
    const give = fromSquad?.[0]?.playerId;
    const take = toSquad?.[0]?.playerId;
    if (from === undefined || to === undefined || give === undefined || take === undefined) return;
    try {
      await checkNow(tx, s, from, to, [give], [take]);
    } catch (e) {
      if (e instanceof HttpError) continue; // not a legal trade: this pair makes none
      throw e;
    }
    const t = await insertTrade(tx, {
      seasonId,
      leagueId: s.leagueId,
      fromFranchise: from,
      toFranchise: to,
      give: [give],
      take: [take],
      createdBy: s.creatorId,
    });
    await moveContracts(tx, s.leagueId, s.seasonNo, [
      { playerId: give, from, to },
      { playerId: take, from: to, to: from },
    ]);
    await decideTrade(tx, t.tradeId, 'ACCEPTED');
  }
}

/**
 * Ends the window: TRADES to LEAGUE_STAGE, open offers lapse. The creator does it with "Start the
 * season", or the sweep 48 hours after it opened (userId null). False if it was not open.
 */
export async function closeTrades(
  d: TradesDeps,
  seasonId: string,
  userId: string | null,
): Promise<boolean> {
  const s = await seasonOrFail(d.db, seasonId);
  if (userId !== null) {
    if (s.creatorId !== userId) throw new HttpError('NOT_CREATOR');
    if (!isOpen(s)) throw new HttpError('TRADES_CLOSED');
  }
  if (!(await d.db.transaction((tx) => closeTradeWindow(tx, seasonId)))) return false;
  const state = await roomState(d.db, s.leagueId);
  await d.events.publish(s.leagueId, 'season.phase', {
    seasonNo: s.seasonNo,
    phase: 'LEAGUE_STAGE',
    ...(state ? { franchises: state.franchises } : {}),
  });
  return true;
}

/** The sweep: starts every season whose trade window is past its deadline. */
export async function closeDueTrades(d: TradesDeps): Promise<number> {
  let n = 0;
  for (const id of await dueTradeWindows(d.db)) if (await closeTrades(d, id, null)) n++;
  return n;
}
