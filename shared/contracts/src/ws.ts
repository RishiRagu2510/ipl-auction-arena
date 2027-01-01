// The room WebSocket protocol, version 1 (README section 4, ROADMAP section 3). Every message
// carries the protocol version. Server events carry a sequence number so a client can RESUME after
// a disconnect; client commands carry an id so a repeated command gets the first answer.
import { z } from 'zod';
import {
  ArenaRecord,
  ChatMessage,
  ContractSource,
  EpochMs,
  FranchiseId,
  Lakh,
  PlayerId,
  PlayerSummary,
  SeasonNo,
  SeasonPhase,
  Uuid,
} from './common';
import { ErrorCode } from './errors';

export const PROTOCOL_VERSION = 1;

const event = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.strictObject({
    v: z.literal(PROTOCOL_VERSION),
    seq: z.int().nonnegative(),
    at: EpochMs,
    type: z.literal(type),
    payload,
  });
const command = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.strictObject({
    v: z.literal(PROTOCOL_VERSION),
    commandId: Uuid,
    type: z.literal(type),
    payload,
  });

const LotId = Uuid;
const FranchiseState = z.strictObject({
  franchiseId: FranchiseId,
  purse: Lakh,
  squadSize: z.int().min(0).max(25),
  overseas: z.int().min(0).max(8),
  isBot: z.boolean(),
  // RTM cards left during a mini auction (P2-04); absent outside the auction.
  rtmCards: z.int().min(0).max(25).optional(),
});
// The RTM steps of a sold lot (docs/adr/0079): OFFER, the holder (who released the player) names a price
// or passes; RAISE, the winner pays more once or lets him go. price: the winning bid, then the one named.
const RtmState = z.strictObject({
  step: z.enum(['OFFER', 'RAISE']),
  holderId: FranchiseId,
  winnerId: FranchiseId,
  price: Lakh,
});

/** Quick reactions in the room (docs/adr/0071): names on the wire, emoji on screen. */
export const Reaction = z.enum(['CLAP', 'FIRE', 'LAUGH', 'WOW']);
export type Reaction = z.infer<typeof Reaction>;

export const ServerEvent = z.discriminatedUnion('type', [
  event(
    'room.state',
    z.strictObject({
      leagueId: Uuid,
      seasonNo: SeasonNo,
      phase: SeasonPhase,
      franchises: z.array(FranchiseState).max(10),
      /** The auction is over and its squads are being saved (the season is still in AUCTION). */
      finished: z.literal(true).optional(),
      lot: z
        .strictObject({
          lotId: LotId,
          player: PlayerSummary,
          current: z.strictObject({ franchiseId: FranchiseId, amount: Lakh }).nullable(),
          deadline: EpochMs,
          rtm: RtmState.nullable(),
          /** The player's Arena record (P5-02); null before his first Arena match. */
          arenaRecord: ArenaRecord.nullable(),
        })
        .nullable(),
    }),
  ),
  // arenaRecord (P5-02): the player's record in this league's finished seasons; null before his
  // first Arena match (always in season 1). preload: the next 3 lots' records, so the panel never
  // waits. Every owner sees the same numbers: past seasons are fixed.
  event(
    'lot.opened',
    z.strictObject({
      lotId: LotId,
      player: PlayerSummary,
      deadline: EpochMs,
      arenaRecord: ArenaRecord.nullable(),
      preload: z
        .array(z.strictObject({ playerId: PlayerId, arenaRecord: ArenaRecord.nullable() }))
        .max(3),
    }),
  ),
  event(
    'bid.placed',
    z.strictObject({ lotId: LotId, franchiseId: FranchiseId, amount: Lakh, deadline: EpochMs }),
  ),
  event(
    'bid.rejected',
    z.strictObject({
      commandId: Uuid,
      code: ErrorCode,
      current: z.strictObject({ amount: Lakh.nullable(), seq: z.int().nonnegative() }),
    }),
  ),
  event('lot.going', z.strictObject({ lotId: LotId, stage: z.enum(['ONCE', 'TWICE']) })),
  event(
    'lot.sold',
    z.strictObject({
      lotId: LotId,
      playerId: PlayerId,
      franchiseId: FranchiseId,
      price: Lakh,
      source: ContractSource,
    }),
  ),
  event('lot.unsold', z.strictObject({ lotId: LotId, playerId: PlayerId })),
  // Bidding ended; franchiseId (the holder) may match winnerId's price until the deadline.
  event(
    'rtm.offered',
    z.strictObject({
      lotId: LotId,
      playerId: PlayerId,
      franchiseId: FranchiseId,
      winnerId: FranchiseId,
      price: Lakh,
      deadline: EpochMs,
    }),
  ),
  // The holder named amount: the winner may pay more, once, until the deadline.
  event('rtm.claimed', z.strictObject({ lotId: LotId, amount: Lakh, deadline: EpochMs })),
  // The winner paid amount to keep the player: lot.sold follows.
  event(
    'rtm.raised',
    z.strictObject({ lotId: LotId, franchiseId: FranchiseId, amount: Lakh, deadline: EpochMs }),
  ),
  // The RTM steps are over: used = the holder buys (lot.sold follows, source RTM).
  event('rtm.decided', z.strictObject({ lotId: LotId, used: z.boolean() })),
  event('auction.paused', z.strictObject({})),
  // deadline: the open lot's new deadline, or null between lots.
  event('auction.resumed', z.strictObject({ deadline: EpochMs.nullable() })),
  // The main sets are done; the unsold players come up once more, in their first order (P1-09).
  event('auction.accelerated', z.strictObject({ lots: z.int().min(1).max(500) })),
  // The creator skipped the rest of a set, or every lot left; lots = players who never came up and
  // count as unsold (docs/adr/0064).
  event(
    'auction.skipped',
    z.strictObject({ mode: z.enum(['set', 'tournament']), lots: z.int().min(0).max(2000) }),
  ),
  event('auction.finished', z.strictObject({ seasonNo: SeasonNo })),
  // The trade window after the auction (owner decisions, 20 December 2026; docs/adr/0065).
  event(
    'hand.update',
    z.strictObject({
      matchNo: z.int().min(1).max(100),
      status: z.enum(['TOSS_CALL', 'TOSS_CHOICE', 'PLAYING', 'DONE']),
    }),
  ),
  // A match in 3D moved on (docs/adr/0110).
  event(
    'timed.update',
    z.strictObject({
      matchNo: z.int().min(1).max(44),
      status: z.enum(['TOSS', 'PLAYING', 'DONE']),
      balls: z.int().min(0),
    }),
  ),
  event('trades.opened', z.strictObject({ seasonNo: SeasonNo, deadline: EpochMs })),
  // An offer was made or ended; only the two franchises' owners see its players (GET trades).
  event('trade.offered', z.strictObject({ tradeId: Uuid, from: FranchiseId, to: FranchiseId })),
  event(
    'trade.updated',
    z.strictObject({
      tradeId: Uuid,
      status: z.enum(['DECLINED', 'WITHDRAWN', 'VOID']),
    }),
  ),
  // A completed trade: everyone sees who went where.
  event(
    'trade.done',
    z.strictObject({
      tradeId: Uuid,
      from: FranchiseId,
      to: FranchiseId,
      give: z.array(PlayerId).min(1).max(25),
      take: z.array(PlayerId).min(1).max(25),
      // Purses and squad counts after the trade.
      franchises: z.array(FranchiseState).max(10).optional(),
    }),
  ),
  // After the auction, squads below the minimum are completed (decision D1): real unsold players
  // first, then the reserve list. Each fill is a FILL contract at the price shown.
  event(
    'auction.filled',
    z.strictObject({
      fills: z
        .array(z.strictObject({ franchiseId: FranchiseId, playerId: PlayerId, price: Lakh }))
        .max(250),
      /** Squads still below 18 that play the season as they are (decision D1, 20 Dec 2026). */
      short: z
        .array(z.strictObject({ franchiseId: FranchiseId, missing: z.int().min(1).max(18) }))
        .min(1)
        .max(10)
        .optional(),
    }),
  ),
  // The season could not finish: these franchises are still short (owner decision: hold).
  event(
    'season.held',
    z.strictObject({
      short: z
        .array(z.strictObject({ franchiseId: FranchiseId, missing: z.int().min(1).max(18) }))
        .min(1)
        .max(10),
    }),
  ),
  // franchises: sent when a new season starts (P2-01), with its purses and the squads carried over.
  event(
    'season.phase',
    z.strictObject({
      seasonNo: SeasonNo,
      phase: SeasonPhase,
      franchises: z.array(FranchiseState).max(10).optional(),
    }),
  ),
  event(
    'retention.opened',
    z.strictObject({
      seasonNo: SeasonNo,
      deadline: EpochMs,
      maxRetentions: z.int().min(0).max(25),
    }),
  ),
  // Count only: picks stay hidden until the window closes (README).
  event('retention.submitted', z.strictObject({ count: z.int().min(0).max(10) })),
  event('retention.closed', z.strictObject({})),
  event(
    'retention.revealed',
    z.strictObject({
      picks: z.array(
        z.strictObject({
          franchiseId: FranchiseId,
          players: z.array(z.strictObject({ playerId: PlayerId, price: Lakh })).max(25),
        }),
      ),
      rtmCards: z.array(
        z.strictObject({ franchiseId: FranchiseId, cards: z.int().min(0).max(25) }),
      ),
    }),
  ),
  // Matchdays (P4-03): the step changed (or paused, resumed, finished); a matchday's matches were
  // played. Clients read the details from GET /api/seasons/:id/matches.
  event(
    'matches.step',
    z.strictObject({
      seasonNo: SeasonNo,
      status: z.enum(['RUNNING', 'PAUSED', 'DONE']),
      matchday: z.int().min(0).max(13),
      step: z.enum(['LINEUPS', 'READY', 'PLAYING']).nullable(),
      deadline: EpochMs.nullable(),
    }),
  ),
  // Counts only: who submitted or is ready stays private.
  event(
    'matches.progress',
    z.strictObject({ submitted: z.int().min(0).max(10), ready: z.int().min(0).max(10) }),
  ),
  // A tactical match's next call window (P4-05), or its end; clients read GET /api/seasons/:id/live/:matchNo.
  event(
    'live.window',
    z.strictObject({
      matchNo: z.int().min(1).max(44),
      innings: z.int().min(1).max(2).nullable(),
      over: z.int().min(0).max(19).nullable(),
      deadline: EpochMs.nullable(),
    }),
  ),
  event('matches.played', z.strictObject({ seasonNo: SeasonNo, matchday: z.int().min(1).max(13) })),
  event('chat.message', ChatMessage),
  // An admin hid the message: it disappears for everyone.
  event('chat.deleted', z.strictObject({ messageId: z.int().positive() })),
  // The creator muted or unmuted a member (until: null = until unmuted). Clients show it to that member.
  event('chat.muted', z.strictObject({ userId: Uuid, until: EpochMs.nullable() })),
  event('chat.unmuted', z.strictObject({ userId: Uuid })),
  // A quick match was offered, moved on or ended (docs/adr/0072); clients read it again.
  event(
    'quick.update',
    z.strictObject({
      host: FranchiseId,
      guest: FranchiseId,
      status: z.enum(['INVITED', 'PLAYING', 'DONE', 'ENDED']),
    }),
  ),
  // An owner's quick reaction: shown for a moment, never stored.
  event('reaction', z.strictObject({ franchiseId: FranchiseId, reaction: Reaction })),
  // The seat moved to a newer tab or device; this connection closes next (README "One live room").
  event('seat.moved', z.strictObject({})),
  // liveLeague: with ALREADY_LIVE_ELSEWHERE, the room the account is live in (its own league only).
  event(
    'error',
    z.strictObject({
      code: ErrorCode,
      message: z.string().min(1).max(300),
      liveLeague: z.strictObject({ leagueId: Uuid, name: z.string().min(1).max(60) }).optional(),
    }),
  ),
  event('pong', z.strictObject({ clientTime: EpochMs, serverTime: EpochMs })),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;
export const SERVER_EVENT_TYPES = ServerEvent.options.map((o) => o.shape.type.value);

export const ClientCommand = z.discriminatedUnion('type', [
  // seenSeq: the last event the client saw, so a stale click is refused with the new price.
  command('bid', z.strictObject({ lotId: LotId, amount: Lakh, seenSeq: z.int().nonnegative() })),
  // The holder: use (claim, or match the raise) or pass.
  command(
    'rtm.decide',
    // amount: the price the holder names, with use; left out, the winning bid.
    z.strictObject({ lotId: LotId, use: z.boolean(), amount: Lakh.optional() }),
  ),
  // The winner's one answer; amount null = he lets the player go.
  command('rtm.raise', z.strictObject({ lotId: LotId, amount: Lakh.nullable() })),
  // Retention picks are sent over HTTP: PUT /api/seasons/:id/retention (P2-02).
  command('chat.send', z.strictObject({ body: z.string().min(1).max(300) })),
  command('react', z.strictObject({ reaction: Reaction })),
  command('ping', z.strictObject({ clientTime: EpochMs })),
  // Enter a league's room with a seat token from POST /leagues/:id/seat. lastSeq: the last room
  // event this client saw, to RESUME after a drop; without it the server sends room.state.
  command(
    'room.enter',
    z.strictObject({
      seatToken: z.string().min(32).max(128),
      lastSeq: z.int().nonnegative().optional(),
      // Live in another league's room: leave that one and be live here (ADR 0097).
      move: z.boolean().optional(),
    }),
  ),
  command('room.leave', z.strictObject({})),
  // League creator only (README "Live sessions"): start the season's auction, pause, resume.
  command('auction.start', z.strictObject({})),
  command('auction.pause', z.strictObject({})),
  command('auction.resume', z.strictObject({})),
  command('auction.skip_player', z.strictObject({})),
  command('auction.skip_set', z.strictObject({})),
  command('auction.skip_to_tournament', z.strictObject({})),
]);
export type ClientCommand = z.infer<typeof ClientCommand>;
export const CLIENT_COMMAND_TYPES = ClientCommand.options.map((o) => o.shape.type.value);
