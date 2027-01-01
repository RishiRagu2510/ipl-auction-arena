// Contracts (ROADMAP P1-01; docs/adr/0014). Example players are real rows from players.csv.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CLIENT_COMMAND_TYPES,
  ClientCommand,
  CreateLeagueRequest,
  ERROR_CODES,
  ErrorCode,
  JoinLeagueRequest,
  Lakh,
  PlayerSummary,
  PROTOCOL_VERSION,
  RoomCode,
  SERVER_EVENT_TYPES,
  ServerEvent,
} from '../src/index';

const [header, ...lines] = readFileSync(
  new URL('../../../data/input/players.csv', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n');
const cols = (header ?? '').split(',');
const row = (name: string) => {
  const l = lines.find((x) => x.split(',')[cols.indexOf('player_name')] === name) ?? '';
  const c = l.split(',');
  const g = (k: string) => c[cols.indexOf(k)] ?? '';
  return {
    playerId: Number(g('player_id')),
    name: g('player_name'),
    role: g('role'),
    country: g('country'),
    isOverseas: g('is_overseas') === 'Y',
    isCapped: g('is_capped') === 'Y',
    basePrice: Number(g('base_price_lakh')),
    auctionSet: Number(g('auction_set')),
    setCode: g('set_code'),
  };
};
const CONWAY = row('Devon Conway');
const LOT = '0b9d3c55-8f1e-4c5e-9d55-2f6a3a1b7c10';
const CMD = '6f1c2a9e-1b7d-4d3a-8e2f-5c4b3a291807';
const ev = (type: string, payload: unknown, seq = 1) => ({
  v: PROTOCOL_VERSION,
  seq,
  at: 1797600000000,
  type,
  payload,
});
const cmd = (type: string, payload: unknown) => ({
  v: PROTOCOL_VERSION,
  commandId: CMD,
  type,
  payload,
});

describe('common values', () => {
  it('money is a whole, non-negative number of lakh', () => {
    expect(Lakh.safeParse(12000).success).toBe(true);
    for (const bad of [-1, 1.5, '30']) expect(Lakh.safeParse(bad).success).toBe(false);
  });

  it('a real player from the auction list is a valid player summary', () => {
    expect(PlayerSummary.parse(CONWAY)).toEqual(CONWAY);
    expect(PlayerSummary.safeParse({ ...CONWAY, role: 'BOWLER' }).success).toBe(false);
    expect(PlayerSummary.safeParse({ ...CONWAY, basePrice: 25 }).success).toBe(false);
  });

  it('room codes are 8 characters without look-alikes (0/O, 1/I)', () => {
    expect(RoomCode.safeParse('K7MP2QXA').success).toBe(true);
    for (const bad of [
      'K7MP2QX',
      'K7MP2QXA9',
      'k7mp2qxa',
      'K7MP2QX0',
      'K7MP2QXO',
      'K7MP2QX1',
      'K7MP2QXI',
    ]) {
      expect([bad, RoomCode.safeParse(bad).success]).toEqual([bad, false]);
    }
  });
});

describe('error codes', () => {
  it('are unique, upper snake case, and include every rules code', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const c of ERROR_CODES) expect(c).toMatch(/^[A-Z][A-Z0-9_]*$/);
    for (const c of [
      'PURSE_EXCEEDED',
      'TOO_MANY_RETENTIONS',
      'RTM_NOT_ALLOWED',
      'ABOVE_MAX_BID',
      'OVERSEAS_LIMIT',
      'INVALID_ROOM_CODE_OR_PASSWORD',
      'ALREADY_LIVE_ELSEWHERE',
    ]) {
      expect(ErrorCode.safeParse(c).success).toBe(true);
    }
    expect(ErrorCode.safeParse('SOMETHING_ELSE').success).toBe(false);
  });
});

describe('server events (versioned, with a sequence number)', () => {
  const examples: Record<string, unknown> = {
    'room.state': {
      leagueId: LOT,
      seasonNo: 1,
      phase: 'AUCTION',
      franchises: [{ franchiseId: 1, purse: 12000, squadSize: 0, overseas: 0, isBot: true }],
      lot: null,
    },
    'lot.opened': {
      lotId: LOT,
      player: CONWAY,
      deadline: 1797600010000,
      arenaRecord: null,
      preload: [{ playerId: CONWAY.playerId, arenaRecord: null }],
    },
    'bid.placed': { lotId: LOT, franchiseId: 6, amount: 220, deadline: 1797600020000 },
    'bid.rejected': { commandId: CMD, code: 'ABOVE_MAX_BID', current: { amount: 220, seq: 7 } },
    'lot.going': { lotId: LOT, stage: 'ONCE' },
    'lot.sold': {
      lotId: LOT,
      playerId: CONWAY.playerId,
      franchiseId: 6,
      price: 220,
      source: 'AUCTION',
    },
    'lot.unsold': { lotId: LOT, playerId: CONWAY.playerId },
    'rtm.offered': {
      lotId: LOT,
      playerId: CONWAY.playerId,
      franchiseId: 2,
      winnerId: 6,
      price: 220,
      deadline: 1797600030000,
    },
    'rtm.claimed': { lotId: LOT, amount: 350, deadline: 1797600040000 },
    'rtm.raised': { lotId: LOT, franchiseId: 6, amount: 400, deadline: 1797600050000 },
    'rtm.decided': { lotId: LOT, used: false },
    'auction.paused': {},
    'auction.resumed': { deadline: 1797600010000 },
    'auction.accelerated': { lots: 98 },
    'auction.skipped': { mode: 'set', lots: 12 },
    'auction.filled': { fills: [{ franchiseId: 4, playerId: CONWAY.playerId, price: 200 }] },
    'season.held': { short: [{ franchiseId: 4, missing: 2 }] },
    'season.phase': { seasonNo: 1, phase: 'LEAGUE_STAGE' },
    'auction.finished': { seasonNo: 1 },
    'trades.opened': { seasonNo: 1, deadline: 1797600600000 },
    'trade.offered': { tradeId: '0b9e2f4a-3c55-4d1e-9a77-2f6f6b1c0d11', from: 4, to: 7 },
    'trade.updated': { tradeId: '0b9e2f4a-3c55-4d1e-9a77-2f6f6b1c0d11', status: 'DECLINED' },
    'trade.done': {
      tradeId: '0b9e2f4a-3c55-4d1e-9a77-2f6f6b1c0d11',
      from: 4,
      to: 7,
      give: [CONWAY.playerId],
      take: [CONWAY.playerId + 1],
    },
    'retention.opened': { seasonNo: 2, deadline: 1797600600000, maxRetentions: 5 },
    'retention.submitted': { count: 3 },
    'retention.closed': {},
    'matches.step': {
      seasonNo: 1,
      status: 'RUNNING',
      matchday: 1,
      step: 'LINEUPS',
      deadline: 1_766_000_000_000,
    },
    'matches.progress': { submitted: 1, ready: 0 },
    'matches.played': { seasonNo: 1, matchday: 1 },
    'hand.update': { matchNo: 1, status: 'PLAYING' },
    'timed.update': { matchNo: 1, status: 'PLAYING', balls: 3 },
    'live.window': { matchNo: 3, innings: 1, over: 4, deadline: 1_766_000_000_000 },
    'retention.revealed': {
      picks: [{ franchiseId: 1, players: [{ playerId: CONWAY.playerId, price: 220 }] }],
      rtmCards: [{ franchiseId: 1, cards: 4 }],
    },
    'chat.message': {
      messageId: 1,
      userId: '2b7f1c9e-8a3d-4f1b-9c2e-1d4a5b6c7d8e',
      franchiseId: 1,
      userName: 'Owner of CSK',
      body: 'Good luck',
      sentAt: 1797600000000,
    },
    'chat.deleted': { messageId: 1 },
    'chat.muted': { userId: '2b7f1c9e-8a3d-4f1b-9c2e-1d4a5b6c7d8e', until: null },
    'chat.unmuted': { userId: '2b7f1c9e-8a3d-4f1b-9c2e-1d4a5b6c7d8e' },
    'quick.update': { host: 6, guest: 1, status: 'INVITED' },
    reaction: { franchiseId: 6, reaction: 'FIRE' },
    'seat.moved': {},
    error: { code: 'NOT_SIGNED_IN', message: 'Sign in first.' },
    pong: { clientTime: 1797599999990, serverTime: 1797600000000 },
  };

  it('has an example for every event type, and every example is valid', () => {
    expect(Object.keys(examples).sort()).toEqual([...SERVER_EVENT_TYPES].sort());
    for (const [type, payload] of Object.entries(examples)) {
      const r = ServerEvent.safeParse(ev(type, payload));
      expect([type, r.success, r.success ? '' : r.error.message]).toEqual([type, true, '']);
    }
  });

  it('refuses another protocol version, an unknown type, a missing sequence number and bad payloads', () => {
    expect(ServerEvent.safeParse({ ...ev('auction.paused', {}), v: 2 }).success).toBe(false);
    expect(ServerEvent.safeParse(ev('lot.hammered', {})).success).toBe(false);
    const { seq: _seq, ...noSeq } = ev('auction.paused', {});
    expect(ServerEvent.safeParse(noSeq).success).toBe(false);
    expect(
      ServerEvent.safeParse(
        ev('bid.placed', { lotId: LOT, franchiseId: 11, amount: 220, deadline: 1 }),
      ).success,
    ).toBe(false);
    expect(
      ServerEvent.safeParse(
        ev('bid.placed', { lotId: LOT, franchiseId: 6, amount: 22.5, deadline: 1 }),
      ).success,
    ).toBe(false);
  });

  it('names the live room in ALREADY_LIVE_ELSEWHERE, and nothing else in other errors', () => {
    const live = { leagueId: '0b7f5a52-3c1e-4d8a-9f60-2a4b6c8d0e1f', name: 'Friday League' };
    expect(
      ServerEvent.safeParse(
        ev('error', {
          code: 'ALREADY_LIVE_ELSEWHERE',
          message: 'You are live in "Friday League".',
          liveLeague: live,
        }),
      ).success,
    ).toBe(true);
    expect(
      ServerEvent.safeParse(ev('error', { code: 'NOT_IN_ROOM', message: 'x', password: 'secret' }))
        .success,
    ).toBe(false);
  });

  it('never reveals retention picks before the window closes: submitted carries a count only', () => {
    expect(
      ServerEvent.safeParse(ev('retention.submitted', { count: 3, picks: [CONWAY.playerId] }))
        .success,
    ).toBe(false);
  });
});

describe('client commands', () => {
  const examples: Record<string, unknown> = {
    bid: { lotId: LOT, amount: 220, seenSeq: 7 },
    'rtm.decide': { lotId: LOT, use: true, amount: 350 },
    'rtm.raise': { lotId: LOT, amount: 400 },
    'chat.send': { body: 'Well bid' },
    react: { reaction: 'CLAP' },
    ping: { clientTime: 1797599999990 },
    'room.enter': { seatToken: 'x'.repeat(43), lastSeq: 41 },
    'room.leave': {},
    'auction.start': {},
    'auction.pause': {},
    'auction.resume': {},
    'auction.skip_player': {},
    'auction.skip_set': {},
    'auction.skip_to_tournament': {},
  };

  it('has an example for every command type, and every example is valid', () => {
    expect(Object.keys(examples).sort()).toEqual([...CLIENT_COMMAND_TYPES].sort());
    for (const [type, payload] of Object.entries(examples))
      expect([type, ClientCommand.safeParse(cmd(type, payload)).success]).toEqual([type, true]);
  });

  it('refuses a command without an id, a chat message over 300 characters and a retention command', () => {
    const { commandId: _id, ...noId } = cmd('ping', { clientTime: 1 });
    expect(ClientCommand.safeParse(noId).success).toBe(false);
    expect(ClientCommand.safeParse(cmd('chat.send', { body: 'x'.repeat(301) })).success).toBe(
      false,
    );
    expect(ClientCommand.safeParse(cmd('chat.send', { body: '' })).success).toBe(false);
    // Retention picks go over HTTP (P2-02); the WebSocket has no retention command.
    expect(
      ClientCommand.safeParse(cmd('retention.submit', { seasonNo: 2, playerIds: [1] })).success,
    ).toBe(false);
  });
});

describe('HTTP bodies for leagues (P1-04)', () => {
  it('checks league names, passwords and joins', () => {
    expect(
      CreateLeagueRequest.safeParse({
        name: 'Friday Night League',
        password: 'correct horse',
        franchiseId: 4,
      }).success,
    ).toBe(true);
    // The creator must pick a franchise (ADR 0017), and only 1 to 10.
    expect(
      CreateLeagueRequest.safeParse({ name: 'Friday Night League', password: 'correct horse' })
        .success,
    ).toBe(false);
    expect(
      CreateLeagueRequest.safeParse({ name: 'League', password: 'correct horse', franchiseId: 11 })
        .success,
    ).toBe(false);
    expect(
      CreateLeagueRequest.safeParse({ name: '', password: 'correct horse', franchiseId: 1 })
        .success,
    ).toBe(false);
    expect(
      CreateLeagueRequest.safeParse({ name: 'League', password: 'short', franchiseId: 1 }).success,
    ).toBe(false);
    expect(
      JoinLeagueRequest.safeParse({ roomCode: 'K7MP2QXA', password: 'correct horse' }).success,
    ).toBe(true);
    expect(
      JoinLeagueRequest.safeParse({
        roomCode: 'K7MP2QXA',
        password: 'correct horse',
        franchiseId: 10,
      }).success,
    ).toBe(true);
    expect(
      JoinLeagueRequest.safeParse({
        roomCode: 'K7MP2QXA',
        password: 'correct horse',
        franchiseId: 0,
      }).success,
    ).toBe(false);
  });
});
