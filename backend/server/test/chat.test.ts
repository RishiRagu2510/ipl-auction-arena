// League chat (ROADMAP P1-13 "done when": the README chat tests pass). README section 8 "Chat":
// length and rate limits hold, a muted user cannot post, a hidden message disappears for everyone,
// and messages older than 30 days are deleted. Plus the owner's decisions of 18 December 2026:
// filtered words are masked; real cricketers' names are never masked; creators mute for 10 min,
// 1 hour, 24 hours or until unmuted; a report names a reason and hides the message for the
// reporter only. Names below are throwaway test accounts; player names come from players.csv.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  createChatFilter,
  EXTRA_BLOCKED_WORDS,
  MILD_ALLOWED_WORDS,
  purgeOldChat,
} from '@arena/league';
import { englishBadWords, hindiBadWords } from 'allprofanity';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { hideChatMessage } from '../src/services/chat';
import { httpClient, openSocket, type Socket } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws']), port: 0 },
    { env, email, logger: false },
  );
}, 60_000);
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});

const api = () => httpClient(app.url, inbox);
let n = 0;
const member = (name: string) =>
  api().player(`${name.toLowerCase().replace(/\W/g, '')}.${++n}@example.test`, name);

/** A league with its creator (franchise 6) and a second member (franchise 1), both in the room. */
async function room(label: string) {
  const creator = await member(`${label} Creator`);
  const friend = await member(`${label} Friend`);
  const made = await api().call('POST', '/api/leagues', creator, {
    name: `${label} league`,
    password: 'room password',
    franchiseId: 6,
  });
  const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
  const joined = await api().call('POST', '/api/leagues/join', friend, {
    roomCode,
    password: 'room password',
    franchiseId: 1,
  });
  expect(joined.status).toBe(200);
  const userId = async (cookie: string) =>
    ((await api().call('GET', '/api/me', cookie)).body as { userId: string }).userId;
  const sockets: Socket[] = [];
  const enter = async (cookie: string) => {
    const s = await openSocket(app.url.replace('http', 'ws'), cookie);
    const seat = await api().call('POST', `/api/leagues/${leagueId}/seat`, cookie);
    s.send('room.enter', { seatToken: seat.body.seatToken });
    await s.nextOf('room.state');
    sockets.push(s);
    return s;
  };
  return {
    leagueId,
    creator,
    friend,
    creatorId: await userId(creator),
    friendId: await userId(friend),
    c: await enter(creator),
    f: await enter(friend),
    close: () => {
      for (const s of sockets) s.ws.close();
    },
  };
}
const history = async (cookie: string, leagueId: string, before?: number) =>
  (
    await api().call(
      'GET',
      `/api/leagues/${leagueId}/chat${before ? `?before=${before}` : ''}`,
      cookie,
    )
  ).body as {
    messages: { messageId: number; userName: string; body: string; franchiseId: number | null }[];
    more: boolean;
    myMute: { until: number | null } | null;
  };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('sending', () => {
  it('a message reaches everyone in the room with name, franchise and time, and is kept', async () => {
    const r = await room('Hello');
    r.f.send('chat.send', { body: '  Good luck with the auction  ' });
    for (const s of [r.c, r.f]) {
      const m = await s.nextOf('chat.message');
      expect(m.payload).toMatchObject({
        userId: r.friendId,
        franchiseId: 1,
        userName: 'Hello Friend',
        body: 'Good luck with the auction',
      });
      expect(m.seq).toBeGreaterThan(0); // on the room stream, so RESUME replays it
    }
    const h = await history(r.creator, r.leagueId);
    expect(h.messages.map((m) => m.body)).toEqual(['Good luck with the auction']);
    expect(h.myMute).toBeNull();
    r.close();
  });

  it('length: 300 characters pass, 301 and empty (after trimming) are refused', async () => {
    const r = await room('Length');
    r.f.send('chat.send', { body: 'x'.repeat(300) });
    expect(((await r.f.nextOf('chat.message')).payload.body as string).length).toBe(300);
    await pause(1100);
    r.f.send('chat.send', { body: 'x'.repeat(301) });
    expect((await r.f.nextOf('error')).payload.code).toBe('VALIDATION_FAILED');
    r.f.send('chat.send', { body: '    ' });
    expect((await r.f.nextOf('error')).payload.code).toBe('VALIDATION_FAILED');
    // The database holds the same line (README schema): 301 characters cannot be stored.
    await expect(
      app.db.query(
        'INSERT INTO league.chat_messages (league_id, user_id, body) VALUES ($1, $2, $3)',
        [r.leagueId, r.friendId, 'x'.repeat(301)],
      ),
    ).rejects.toThrow();
    r.close();
  });

  it('rate: one message per second per person', async () => {
    const r = await room('Rate');
    const said = (s: Socket) =>
      s.received.flatMap((m) =>
        m.type === 'chat.message'
          ? [m.payload.body as string]
          : m.type === 'error'
            ? [m.payload.code as string]
            : [],
      );
    /** Waits until the socket has received all of these (messages or error codes), in any order. */
    const until = async (s: Socket, ...expected: string[]) => {
      for (let i = 0; i < 100 && !expected.every((x) => said(s).includes(x)); i++) await pause(20);
      expect(said(s)).toEqual(expect.arrayContaining(expected));
    };
    r.f.send('chat.send', { body: 'first' });
    r.f.send('chat.send', { body: 'second, too soon' });
    // The refusal comes straight back; the message comes round the room stream (either may be first).
    await until(r.f, 'first', 'RATE_LIMITED');
    r.c.send('chat.send', { body: 'another person is not limited by it' });
    await until(r.c, 'first', 'another person is not limited by it');
    await pause(1100);
    r.f.send('chat.send', { body: 'third, a second later' });
    await until(r.f, 'third, a second later');
    expect(said(r.f)).not.toContain('second, too soon');
    expect(said(r.f).filter((x) => x === 'RATE_LIMITED')).toHaveLength(1);
    r.close();
  });

  it('a removed member can no longer post', async () => {
    const r = await room('Removed');
    const del = await api().call(
      'DELETE',
      `/api/leagues/${r.leagueId}/members/${r.friendId}`,
      r.creator,
    );
    expect(del.status).toBe(204);
    r.f.send('chat.send', { body: 'still here?' });
    expect((await r.f.nextOf('error')).payload.code).toBe('NOT_A_MEMBER');
    r.close();
  });
});

describe('the filter (allprofanity; owner decision: mask)', () => {
  const players = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((row) => row.split(',')[1] as string);
  const filter = createChatFilter(players);

  it('masks listed words in English and Hindi (Roman script), keeping the rest', () => {
    for (const word of [englishBadWords[5], hindiBadWords[3]] as string[]) {
      const masked = filter.mask(`well played ${word} innings`);
      expect(masked).toMatch(/^well played \*+ innings$/);
    }
  });

  it('never masks a real cricketer: every catalog name, plus the reviewed list (Harshit Rana)', () => {
    for (const name of players) expect(filter.mask(name)).toBe(name);
    expect(filter.mask('Harshit Rana bowled well')).toBe('Harshit Rana bowled well');
  });

  // The owner's chat tone (P7-06, 20 December 2026; docs/adr/0059).
  it('masks the reviewed extra words the library misses', () => {
    for (const word of EXTRA_BLOCKED_WORDS)
      expect(filter.mask(`that was ${word} bidding`)).toBe(
        `that was ${'*'.repeat(word.length)} bidding`,
      );
  });

  it('lets mild banter through', () => {
    for (const word of MILD_ALLOWED_WORDS) expect(filter.mask(`${word} bid`)).toBe(`${word} bid`);
    expect(filter.mask('that bid sucks, saala')).toBe('that bid sucks, saala');
  });

  it('masks a Devanagari word whole, vowel signs included', () => {
    const word = hindiBadWords.find((w) => /\p{Script=Devanagari}/u.test(w) && /\p{M}$/u.test(w));
    expect(word).toBeDefined();
    expect(filter.mask(`${word} bid`)).toMatch(/^\*+ bid$/);
  });

  it('masked text is what everyone receives and what is stored', async () => {
    const r = await room('Masked');
    r.f.send('chat.send', { body: `what a ${englishBadWords[5]} shot` });
    const m = await r.c.nextOf('chat.message');
    expect(m.payload.body).toMatch(/^what a \*+ shot$/);
    expect((await history(r.creator, r.leagueId)).messages[0]?.body).toBe(m.payload.body);
    r.close();
  });
});

describe('muting (creator only; owner decision: 10 min, 1 h, 24 h or until unmuted)', () => {
  it('a muted member cannot post, sees the mute, and can post again once unmuted', async () => {
    const r = await room('Mute');
    const mute = await api().call('POST', `/api/leagues/${r.leagueId}/mutes`, r.creator, {
      userId: r.friendId,
      minutes: 10,
    });
    expect(mute.status).toBe(204);
    const notice = await r.f.nextOf('chat.muted');
    expect(notice.payload.userId).toBe(r.friendId);
    const until = notice.payload.until as number;
    expect(until - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(until - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    expect((await history(r.friend, r.leagueId)).myMute).toEqual({ until });

    r.f.send('chat.send', { body: 'can anyone hear me' });
    expect((await r.f.nextOf('error')).payload.code).toBe('MUTED');
    const list = await api().call('GET', `/api/leagues/${r.leagueId}/mutes`, r.creator);
    expect(list.body.mutes).toEqual([{ userId: r.friendId, userName: 'Mute Friend', until }]);

    const un = await api().call(
      'DELETE',
      `/api/leagues/${r.leagueId}/mutes/${r.friendId}`,
      r.creator,
    );
    expect(un.status).toBe(204);
    expect((await r.f.nextOf('chat.unmuted')).payload.userId).toBe(r.friendId);
    r.f.send('chat.send', { body: 'back again' });
    expect((await r.f.nextOf('chat.message')).payload.body).toBe('back again');
    r.close();
  });

  it('"until unmuted" has no end; a mute that has run out no longer applies', async () => {
    const r = await room('Forever');
    await api().call('POST', `/api/leagues/${r.leagueId}/mutes`, r.creator, {
      userId: r.friendId,
      minutes: null,
    });
    expect((await r.f.nextOf('chat.muted')).payload.until).toBeNull();
    expect((await history(r.friend, r.leagueId)).myMute).toEqual({ until: null });
    // A mute that ended (set back an hour) is not a mute.
    await app.db.query(
      "UPDATE league.chat_mutes SET muted_until = now() - interval '1 second' WHERE league_id = $1",
      [r.leagueId],
    );
    expect((await history(r.friend, r.leagueId)).myMute).toBeNull();
    r.f.send('chat.send', { body: 'free to talk' });
    expect((await r.f.nextOf('chat.message')).payload.body).toBe('free to talk');
    const list = await api().call('GET', `/api/leagues/${r.leagueId}/mutes`, r.creator);
    expect(list.body.mutes).toEqual([]);
    r.close();
  });

  it('only the creator mutes; not themselves, not outsiders, and only the listed lengths', async () => {
    const r = await room('MuteRules');
    const outsider = await member('MuteRules Outsider');
    const outsiderId = ((await api().call('GET', '/api/me', outsider)).body as { userId: string })
      .userId;
    const post = (cookie: string, body: object) =>
      api().call('POST', `/api/leagues/${r.leagueId}/mutes`, cookie, body);
    expect((await post(r.friend, { userId: r.creatorId, minutes: 10 })).body.error.code).toBe(
      'NOT_CREATOR',
    );
    expect((await post(r.creator, { userId: r.creatorId, minutes: 10 })).body.error.code).toBe(
      'FORBIDDEN',
    );
    expect((await post(r.creator, { userId: outsiderId, minutes: 10 })).body.error.code).toBe(
      'NOT_A_MEMBER',
    );
    expect((await post(r.creator, { userId: r.friendId, minutes: 30 })).body.error.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      (await api().call('GET', `/api/leagues/${r.leagueId}/mutes`, r.friend)).body.error.code,
    ).toBe('NOT_CREATOR');
    r.close();
  });
});

describe('reports (owner decision: a reason, and hidden for the reporter only)', () => {
  it('the reporter stops seeing the message; everyone else still does; one report per person', async () => {
    const r = await room('Report');
    r.f.send('chat.send', { body: 'you all bid like amateurs' });
    const id = (await r.c.nextOf('chat.message')).payload.messageId as number;
    const report = (body: object) => api().call('POST', `/api/chat/${id}/report`, r.creator, body);
    expect((await report({ category: 'ABUSE', note: 'rude to everyone' })).status).toBe(204);
    expect((await report({ category: 'SPAM' })).status).toBe(204); // again: no change, no error
    expect((await history(r.creator, r.leagueId)).messages).toEqual([]);
    expect((await history(r.friend, r.leagueId)).messages.map((m) => m.messageId)).toEqual([id]);
    const saved = await app.db.query(
      'SELECT category, reason, status FROM league.chat_reports WHERE message_id = $1',
      [id],
    );
    expect(saved.rows).toEqual([{ category: 'ABUSE', reason: 'rude to everyone', status: 'OPEN' }]);
    r.close();
  });

  it('members only, a real reason, and not your own message', async () => {
    const r = await room('ReportRules');
    r.f.send('chat.send', { body: 'hello everyone' });
    const id = (await r.c.nextOf('chat.message')).payload.messageId as number;
    const outsider = await member('ReportRules Outsider');
    const report = (cookie: string, body: object) =>
      api().call('POST', `/api/chat/${id}/report`, cookie, body);
    expect((await report(outsider, { category: 'SPAM' })).body.error.code).toBe('NOT_A_MEMBER');
    expect((await report(r.friend, { category: 'SPAM' })).body.error.code).toBe('FORBIDDEN');
    expect((await report(r.creator, { category: 'RUDE' })).body.error.code).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      (await api().call('POST', '/api/chat/999999999/report', r.creator, { category: 'SPAM' })).body
        .error.code,
    ).toBe('NOT_FOUND');
    r.close();
  });
});

describe('hiding and keeping (README section 8)', () => {
  it('a hidden message disappears for everyone, live and in the history', async () => {
    const r = await room('Hide');
    r.f.send('chat.send', { body: 'this one goes' });
    const id = (await r.c.nextOf('chat.message')).payload.messageId as number;
    await hideChatMessage({ db: app.db, events: app.roomEvents }, id);
    for (const s of [r.c, r.f]) expect((await s.nextOf('chat.deleted')).payload.messageId).toBe(id);
    for (const cookie of [r.creator, r.friend])
      expect((await history(cookie, r.leagueId)).messages).toEqual([]);
    r.close();
  });

  it('messages older than 30 days are deleted; newer ones stay', async () => {
    const r = await room('Purge');
    r.f.send('chat.send', { body: 'from long ago' });
    const old = (await r.c.nextOf('chat.message')).payload.messageId as number;
    await pause(1100);
    r.f.send('chat.send', { body: 'from today' });
    await r.c.nextOf('chat.message');
    await app.db.query(
      "UPDATE league.chat_messages SET created_at = now() - interval '30 days 1 minute' WHERE id = $1",
      [old],
    );
    expect(await purgeOldChat(app.db)).toBeGreaterThanOrEqual(1);
    expect((await history(r.creator, r.leagueId)).messages.map((m) => m.body)).toEqual([
      'from today',
    ]);
    r.close();
  });

  it('history: members only, newest 50 oldest-first, then older pages', async () => {
    const r = await room('Pages');
    const outsider = await member('Pages Outsider');
    expect(
      (await api().call('GET', `/api/leagues/${r.leagueId}/chat`, outsider)).body.error.code,
    ).toBe('NOT_A_MEMBER');
    // 55 stored messages (written directly: the rate limit would make this test take a minute).
    for (let i = 1; i <= 55; i++)
      await app.db.query(
        'INSERT INTO league.chat_messages (league_id, user_id, franchise_id, body) VALUES ($1, $2, 1, $3)',
        [r.leagueId, r.friendId, `message ${i}`],
      );
    const first = await history(r.creator, r.leagueId);
    expect(first.messages).toHaveLength(50);
    expect(first.messages[0]?.body).toBe('message 6');
    expect(first.messages[49]?.body).toBe('message 55');
    expect(first.more).toBe(true);
    const older = await history(r.creator, r.leagueId, first.messages[0]?.messageId);
    expect(older.messages.map((m) => m.body)).toEqual([1, 2, 3, 4, 5].map((i) => `message ${i}`));
    expect(older.more).toBe(false);
    r.close();
  });
});

describe('names (owner decision, P7-06: refuse a name the filter would mask)', () => {
  const profile = (cookie: string, displayName: string) =>
    api().call('PUT', '/api/me/profile', cookie, {
      displayName,
      ageConfirmed: true,
      termsVersion: '0.1',
    });

  it('a display name with a masked word is refused, and sign-up waits for another', async () => {
    const cookie = await api().signIn(`names.${++n}@example.test`);
    const refused = await profile(cookie, `Bid ${EXTRA_BLOCKED_WORDS[0]}`);
    expect([refused.status, refused.body.error.code]).toEqual([400, 'NAME_NOT_ALLOWED']);
    expect((await api().call('GET', '/api/me', cookie)).body.state).toBe('NEEDS_PROFILE');
    expect((await profile(cookie, 'Saala Bidder')).status).toBe(204); // mild banter is fine
  });

  it("a real cricketer's name is always allowed", async () => {
    const cookie = await api().signIn(`names.${++n}@example.test`);
    expect((await profile(cookie, 'Harshit Rana')).status).toBe(204);
  });

  it('a league name with a masked word is refused, and no league is made', async () => {
    const creator = await member('Namer');
    const before = (await api().call('GET', '/api/me/leagues', creator)).body.leagues.length;
    const refused = await api().call('POST', '/api/leagues', creator, {
      name: `${englishBadWords[5]} League`,
      password: 'room password',
      franchiseId: 6,
    });
    expect([refused.status, refused.body.error.code]).toEqual([400, 'NAME_NOT_ALLOWED']);
    expect((await api().call('GET', '/api/me/leagues', creator)).body.leagues.length).toBe(before);
    const ok = await api().call('POST', '/api/leagues', creator, {
      name: 'Mumbai Indians fans',
      password: 'room password',
      franchiseId: 6,
    });
    expect(ok.status).toBe(201);
  });

  // Changing your name after signing up (owner request, 20 December 2026).
  const rename = (cookie: string | undefined, displayName: string) =>
    api().call('PUT', '/api/me/display-name', cookie, { displayName });

  it('a member renames; the league shows the new name; the word check applies', async () => {
    const r = await room('Rename');
    const ok = await rename(r.friend, '  Kavya the Bidder  ');
    expect(ok.status).toBe(204);
    expect((await api().call('GET', '/api/me', r.friend)).body.displayName).toBe(
      'Kavya the Bidder',
    );
    const league = await api().call('GET', `/api/leagues/${r.leagueId}`, r.creator);
    expect(JSON.stringify(league.body)).toContain('Kavya the Bidder');
    const bad = await rename(r.friend, `Bid ${EXTRA_BLOCKED_WORDS[1]}`);
    expect([bad.status, bad.body.error.code]).toEqual([400, 'NAME_NOT_ALLOWED']);
    expect((await api().call('GET', '/api/me', r.friend)).body.displayName).toBe(
      'Kavya the Bidder',
    );
    expect((await rename(r.friend, 'Harshit Rana')).status).toBe(204); // a real cricketer
    r.close();
  });

  it('an empty name is refused; nobody signed in cannot rename', async () => {
    const cookie = await member('Empty');
    expect((await rename(cookie, '   ')).body.error.code).toBe('VALIDATION_FAILED');
    expect((await rename(undefined, 'Someone')).status).toBe(401);
  });
});

describe('quick reactions (docs/adr/0071)', () => {
  it('reach the whole room, at most one a second, and are not kept', async () => {
    const r = await room('React');
    r.f.send('react', { reaction: 'FIRE' });
    r.f.send('react', { reaction: 'WOW' }); // too soon: dropped without a word
    for (const s of [r.c, r.f])
      expect((await s.nextOf('reaction')).payload).toEqual({ franchiseId: 1, reaction: 'FIRE' });
    r.c.send('react', { reaction: 'CLAP' }); // another person is not limited by it
    expect((await r.f.nextOf('reaction')).payload).toEqual({ franchiseId: 6, reaction: 'CLAP' });
    r.f.send('react', { reaction: 'ANGRY' });
    expect((await r.f.nextOf('error')).payload.code).toBe('VALIDATION_FAILED');
    expect((await history(r.creator, r.leagueId)).messages).toEqual([]);
    r.close();
  });

  it('a muted member cannot react', async () => {
    const r = await room('React Muted');
    await api().call('POST', `/api/leagues/${r.leagueId}/mutes`, r.creator, {
      userId: r.friendId,
      minutes: 10,
    });
    await r.f.nextOf('chat.muted');
    r.f.send('react', { reaction: 'LAUGH' });
    expect((await r.f.nextOf('error')).payload.code).toBe('MUTED');
    r.close();
  });
});
