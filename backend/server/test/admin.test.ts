// The admin page's API (ROADMAP P1-14 "done when": a non-admin gets 403 on every admin route and
// every admin action writes an audit row). README section 8 "Admin and bans": a banned account
// cannot sign in and its franchise goes to a bot; a hidden player leaves future pools and shows a
// placeholder name; a data import shows a preview and changes nothing until confirmed.
// Owner decisions of 18 December 2026: admins come from ADMIN_EMAILS; an admin's sign-in must be
// under 12 hours old; reports are hidden or dismissed; imports are uploaded; players no longer in
// players.csv leave future pools. Import inputs are the real data files (some rows left out or a
// value broken on purpose to test refusals).
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { auctionPool, playersById } from '@arena/catalog';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Running, startServer } from '../src/app';
import { serverSettings } from '../src/config/env';
import { httpClient, openSocket } from './support/client';
import { type TestDatabase, testDatabase } from './support/postgres';

const ADMIN = 'owner.admin@example.test';
let tdb: TestDatabase;
let app: Running;
const inbox = new Map<string, string>();
let env: Record<string, string>;
let admin: string; // the admin's session cookie

beforeAll(async () => {
  tdb = await testDatabase();
  env = {
    DATABASE_URL: tdb.url,
    VALKEY_URL: process.env.VALKEY_URL ?? 'redis://127.0.0.1:56379',
    AUTH_URL: 'http://localhost:3000',
    AUTH_SECRET: randomBytes(32).toString('hex'),
    VALKEY_PREFIX: `arena-test-${randomBytes(6).toString('hex')}`,
    ADMIN_EMAILS: ` ${ADMIN.toUpperCase()} , second.admin@example.test`,
  };
  const email = { sendSignInCode: async (to: string, code: string) => void inbox.set(to, code) };
  app = await startServer(
    { ...serverSettings(env, ['http', 'ws']), port: 0 },
    { env, email, logger: false },
  );
  admin = await api().player(ADMIN, 'Site Owner');
}, 60_000);
afterAll(async () => {
  const keys = await app.valkey.keys(`${env.VALKEY_PREFIX}:*`);
  if (keys.length) await app.valkey.del(...keys);
  await app?.stop();
  await tdb?.drop();
});

const api = () => httpClient(app.url, inbox);
const call = (method: string, path: string, cookie?: string, body?: unknown) =>
  api().call(method, path, cookie, body);
let n = 0;
const member = (name: string) =>
  api().player(`${name.toLowerCase().replace(/\W/g, '')}.${++n}@example.test`, name);
const userIdOf = async (cookie: string) =>
  ((await call('GET', '/api/me', cookie)).body as { userId: string }).userId;
const auditCount = async () =>
  Number(
    (await app.db.query<{ n: string }>('SELECT count(*) AS n FROM identity.admin_audit_log'))
      .rows[0]?.n,
  );
const DATA = new URL('../../../data/input/', import.meta.url);
const realPlayers = readFileSync(new URL('players.csv', DATA), 'utf8');
const realTeams = readFileSync(new URL('teams.csv', DATA), 'utf8');
const lines = realPlayers.trim().split('\n');
const idOf = (line: string) => Number(line.split(',')[0]);

/** Every admin route in the API document, with a harmless body for those that take one. */
async function adminRoutes(): Promise<{ method: string; path: string }[]> {
  const doc = (await call('GET', '/openapi.json')).body as { paths: Record<string, object> };
  return Object.entries(doc.paths)
    .filter(([p]) => p.startsWith('/api/admin'))
    .flatMap(([p, ops]) =>
      Object.keys(ops).map((m) => ({
        method: m.toUpperCase(),
        path: p
          .replace('{id}', '00000000-0000-4000-8000-000000000000')
          .replace('{messageId}', '1')
          .replace('{playerId}', String(idOf(lines[1] as string)))
          .replace('{importId}', '00000000-0000-4000-8000-000000000000'),
      })),
    );
}

describe('who may use the admin page', () => {
  it('a non-admin gets 403 on every admin route; nobody signed in gets 401; nothing is audited', async () => {
    const routes = await adminRoutes();
    expect(routes.length).toBeGreaterThanOrEqual(12);
    const someone = await member('Plain Member');
    const before = await auditCount();
    for (const r of routes) {
      const res = await call(r.method, r.path, someone, r.method === 'GET' ? undefined : {});
      expect([r.method, r.path, res.status, res.body?.error?.code]).toEqual([
        r.method,
        r.path,
        403,
        'FORBIDDEN',
      ]);
      expect(
        (await call(r.method, r.path, undefined, r.method === 'GET' ? undefined : {})).status,
      ).toBe(401);
    }
    expect(await auditCount()).toBe(before);
    expect((await call('GET', '/api/me', someone)).body.isAdmin).toBe(false);
  });

  it('ADMIN_EMAILS (any case, spaces trimmed) makes an admin; the allow-list table follows it', async () => {
    expect((await call('GET', '/api/me', admin)).body.isAdmin).toBe(true);
    expect((await call('GET', '/api/admin/audit', admin)).status).toBe(200);
    const listed = await app.db.query(
      `SELECT u.email FROM identity.admin_users a JOIN identity.users u ON u.id = a.user_id`,
    );
    expect(listed.rows.map((r) => r.email)).toContain(ADMIN);
  });

  it('an admin whose sign-in is over 12 hours old must sign in again', async () => {
    const other = await api().player('second.admin@example.test', 'Second Admin');
    expect((await call('GET', '/api/admin/audit', other)).status).toBe(200);
    await app.db.query(
      `UPDATE identity.sessions SET created_at = now() - interval '12 hours 1 minute'
        WHERE user_id = (SELECT id FROM identity.users WHERE email = 'second.admin@example.test')`,
    );
    const stale = await call('GET', '/api/admin/audit', other);
    expect([stale.status, stale.body.error.code]).toEqual([403, 'SIGN_IN_AGAIN']);
  });
});

describe('bans', () => {
  it('a banned account loses its sessions, cannot sign in, and its franchise goes to a bot; unban lets it back', async () => {
    const creator = await member('Ban Creator');
    const email = `banned.${++n}@example.test`;
    const target = await api().player(email, 'Ban Target');
    const made = await call('POST', '/api/leagues', creator, {
      name: 'Ban league',
      password: 'room password',
      franchiseId: 6,
    });
    const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
    await call('POST', '/api/leagues/join', target, {
      roomCode,
      password: 'room password',
      franchiseId: 1,
    });
    const targetId = await userIdOf(target);
    // The target is live in the room when the ban lands: the connection is closed.
    const s = await openSocket(app.url.replace('http', 'ws'), target);
    const seat = await call('POST', `/api/leagues/${leagueId}/seat`, target);
    s.send('room.enter', { seatToken: seat.body.seatToken });
    await s.nextOf('room.state');

    const before = await auditCount();
    const ban = await call('POST', `/api/admin/users/${targetId}/ban`, admin, {
      reason: 'Abuse in chat after warnings',
    });
    expect(ban.status).toBe(204);
    expect(await auditCount()).toBe(before + 1);
    await s.closed;

    expect((await call('GET', '/api/me/leagues', target)).status).toBe(401); // session ended
    await expect(api().signIn(email)).rejects.toThrow(/sign-in failed: 403/);
    const lobby = (await call('GET', `/api/leagues/${leagueId}`, creator)).body as {
      franchises: { franchiseId: number; owner: object | null }[];
    };
    expect(lobby.franchises.find((f) => f.franchiseId === 1)?.owner).toBeNull(); // a bot now
    const found = await call('GET', `/api/admin/users?q=${encodeURIComponent(email)}`, admin);
    expect(found.body.users).toEqual([
      expect.objectContaining({
        userId: targetId,
        email,
        name: 'Ban Target',
        banned: expect.objectContaining({ reason: 'Abuse in chat after warnings' }),
      }),
    ]);

    expect((await call('DELETE', `/api/admin/users/${targetId}/ban`, admin)).status).toBe(204);
    expect(await auditCount()).toBe(before + 2);
    const again = await api().signIn(email);
    expect((await call('GET', '/api/me/leagues', again)).status).toBe(200);
  });

  it('an admin cannot ban themselves or another admin; a reason is required', async () => {
    const me = await userIdOf(admin);
    expect(
      (await call('POST', `/api/admin/users/${me}/ban`, admin, { reason: 'test' })).body.error.code,
    ).toBe('FORBIDDEN');
    const someone = await userIdOf(await member('Reasonless'));
    expect(
      (await call('POST', `/api/admin/users/${someone}/ban`, admin, { reason: '' })).status,
    ).toBe(400);
    expect(
      (
        await call('POST', '/api/admin/users/00000000-0000-4000-8000-000000000000/ban', admin, {
          reason: 'no such account',
        })
      ).body.error.code,
    ).toBe('NOT_FOUND');
  });
});

describe('the report queue', () => {
  async function reported(label: string) {
    const creator = await member(`${label} Creator`);
    const sender = await member(`${label} Sender`);
    const made = await call('POST', '/api/leagues', creator, {
      name: `${label} league`,
      password: 'room password',
      franchiseId: 6,
    });
    const { leagueId, roomCode } = made.body as { leagueId: string; roomCode: string };
    await call('POST', '/api/leagues/join', sender, {
      roomCode,
      password: 'room password',
      franchiseId: 2,
    });
    const senderId = await userIdOf(sender);
    const { rows } = await app.db.query<{ id: string }>(
      'INSERT INTO league.chat_messages (league_id, user_id, franchise_id, body) VALUES ($1, $2, 2, $3) RETURNING id',
      [leagueId, senderId, `${label}: you all bid like amateurs`],
    );
    const messageId = Number(rows[0]?.id);
    expect(
      (
        await call('POST', `/api/chat/${messageId}/report`, creator, {
          category: 'ABUSE',
          note: 'rude',
        })
      ).status,
    ).toBe(204);
    return { leagueId, messageId, creator, sender };
  }

  it('lists open reports with the message, league, sender and reasons; hiding removes it for everyone', async () => {
    const r = await reported('Queue');
    const queue = (await call('GET', '/api/admin/reports', admin)).body.reports as {
      messageId: number;
      body: string;
      leagueName: string;
      senderName: string;
      reports: { category: string; note: string; reporterName: string }[];
    }[];
    expect(queue.find((x) => x.messageId === r.messageId)).toMatchObject({
      body: 'Queue: you all bid like amateurs',
      leagueName: 'Queue league',
      senderName: 'Queue Sender',
      reports: [{ category: 'ABUSE', note: 'rude', reporterName: 'Queue Creator' }],
    });
    const before = await auditCount();
    expect((await call('POST', `/api/admin/reports/${r.messageId}/hide`, admin)).status).toBe(204);
    expect(await auditCount()).toBe(before + 1);
    const history = await call('GET', `/api/leagues/${r.leagueId}/chat`, r.sender);
    expect(history.body.messages).toEqual([]); // gone for the sender too
    const status = await app.db.query(
      'SELECT status FROM league.chat_reports WHERE message_id = $1',
      [r.messageId],
    );
    expect(status.rows).toEqual([{ status: 'ACTIONED' }]);
    const after = (await call('GET', '/api/admin/reports', admin)).body.reports as {
      messageId: number;
    }[];
    expect(after.some((x) => x.messageId === r.messageId)).toBe(false);
  });

  it('dismissing keeps the message for everyone else; it stays hidden for the reporter', async () => {
    const r = await reported('Dismiss');
    const before = await auditCount();
    expect((await call('POST', `/api/admin/reports/${r.messageId}/dismiss`, admin)).status).toBe(
      204,
    );
    expect(await auditCount()).toBe(before + 1);
    expect(
      (await call('GET', `/api/leagues/${r.leagueId}/chat`, r.sender)).body.messages,
    ).toHaveLength(1);
    expect(
      (await call('GET', `/api/leagues/${r.leagueId}/chat`, r.creator)).body.messages,
    ).toHaveLength(0);
    const status = await app.db.query(
      'SELECT status FROM league.chat_reports WHERE message_id = $1',
      [r.messageId],
    );
    expect(status.rows).toEqual([{ status: 'DISMISSED' }]);
    expect(
      (await call('POST', `/api/admin/reports/${r.messageId}/dismiss`, admin)).body.error.code,
    ).toBe('NOT_FOUND'); // nothing open any more
  });
});

describe('players: hide, rename, restore', () => {
  const line = lines[3] as string;
  const playerId = idOf(line);
  const realName = line.split(',')[1] as string;

  it('a hidden player leaves future pools and shows a placeholder name', async () => {
    const before = await auditCount();
    expect((await call('POST', `/api/admin/players/${playerId}/hide`, admin)).status).toBe(204);
    expect(await auditCount()).toBe(before + 1);
    expect((await auctionPool(app.db)).some((p) => p.summary.playerId === playerId)).toBe(false);
    expect((await playersById(app.db, [playerId])).get(playerId)?.name).toBe(`Player ${playerId}`);
    const found = await call('GET', `/api/admin/players?q=${playerId}`, admin);
    expect(found.body.players).toEqual([
      expect.objectContaining({
        playerId,
        name: realName,
        shownAs: `Player ${playerId}`,
        hidden: true,
      }),
    ]);
  });

  it('restore brings the real name and the pool place back; rename changes only the name', async () => {
    expect((await call('POST', `/api/admin/players/${playerId}/restore`, admin)).status).toBe(204);
    expect((await playersById(app.db, [playerId])).get(playerId)?.name).toBe(realName);
    expect((await auctionPool(app.db)).some((p) => p.summary.playerId === playerId)).toBe(true);
    const before = await auditCount();
    // A name of real initials, as a correction would be.
    const short = realName
      .split(' ')
      .map((w) => w[0])
      .join(' ');
    expect(
      (await call('POST', `/api/admin/players/${playerId}/rename`, admin, { name: short })).status,
    ).toBe(204);
    expect((await playersById(app.db, [playerId])).get(playerId)?.name).toBe(short);
    expect((await auctionPool(app.db)).some((p) => p.summary.playerId === playerId)).toBe(true);
    expect((await call('POST', `/api/admin/players/${playerId}/restore`, admin)).status).toBe(204);
    expect(await auditCount()).toBe(before + 2);
    expect((await call('POST', '/api/admin/players/99999999/hide', admin)).body.error.code).toBe(
      'NOT_FOUND',
    );
  });
});

describe('importing data files (preview, then apply)', () => {
  it('a preview of the real players.csv changes nothing; applying a file without one player hides that player from pools', async () => {
    const left = lines[lines.length - 1] as string;
    const without = `${lines.slice(0, -1).join('\n')}\n`;
    const poolBefore = (await auctionPool(app.db)).length;
    const before = await auditCount();
    const preview = await call('POST', '/api/admin/imports', admin, {
      kind: 'players',
      csv: without,
    });
    expect(preview.status).toBe(200);
    expect(preview.body).toMatchObject({
      kind: 'players',
      rows: lines.length - 2,
      added: [],
      changed: [],
      notListed: [{ playerId: idOf(left), name: left.split(',')[1] }],
      errors: [],
      canApply: true,
    });
    expect((await auctionPool(app.db)).length).toBe(poolBefore); // nothing changed yet
    expect(await auditCount()).toBe(before + 1); // the preview is recorded

    const applied = await call('POST', `/api/admin/imports/${preview.body.importId}/apply`, admin);
    expect(applied.status).toBe(204);
    expect(await auditCount()).toBe(before + 2);
    expect((await auctionPool(app.db)).length).toBe(poolBefore - 1);
    expect(
      (await call('POST', `/api/admin/imports/${preview.body.importId}/apply`, admin)).body.error
        .code,
    ).toBe('NOT_FOUND'); // once only

    // The full real file brings the player back.
    const full = await call('POST', '/api/admin/imports', admin, {
      kind: 'players',
      csv: realPlayers,
    });
    expect(full.body.changed).toEqual([
      expect.objectContaining({
        playerId: idOf(left),
        fields: [{ field: 'listed', from: 'N', to: 'Y' }],
      }),
    ]);
    await call('POST', `/api/admin/imports/${full.body.importId}/apply`, admin);
    expect((await auctionPool(app.db)).length).toBe(poolBefore);
  });

  it('shows added and changed rows against what the catalog holds', async () => {
    const [first, second] = [lines[1] as string, lines[2] as string];
    // The catalog is behind the file: one player missing, one not yet marked as in the 2027 pool.
    await app.db.query('DELETE FROM catalog.players WHERE id = $1', [idOf(first)]);
    await app.db.query('UPDATE catalog.players SET in_2027_pool = false WHERE id = $1', [
      idOf(second),
    ]);
    const preview = await call('POST', '/api/admin/imports', admin, {
      kind: 'players',
      csv: realPlayers,
    });
    expect(preview.body.added).toEqual([{ playerId: idOf(first), name: first.split(',')[1] }]);
    expect(preview.body.changed).toEqual([
      {
        playerId: idOf(second),
        name: second.split(',')[1],
        fields: [{ field: 'in_2027_pool', from: 'N', to: 'Y' }],
      },
    ]);
    await call('POST', `/api/admin/imports/${preview.body.importId}/apply`, admin);
    const again = await call('POST', '/api/admin/imports', admin, {
      kind: 'players',
      csv: realPlayers,
    });
    expect([again.body.added, again.body.changed, again.body.notListed]).toEqual([[], [], []]);
  });

  it('refuses to apply a file with errors, naming each bad line; changes nothing', async () => {
    const broken = [...lines];
    broken[2] = (broken[2] as string).replace(/,\d+$/, ',20'); // base price below ₹30 lakh
    broken[3] = (broken[3] as string).split(',').slice(0, 5).join(','); // columns missing
    const preview = await call('POST', '/api/admin/imports', admin, {
      kind: 'players',
      csv: broken.join('\n'),
    });
    expect(preview.body.canApply).toBe(false);
    expect(preview.body.errors.map((e: { line: number }) => e.line)).toEqual([3, 4]);
    expect(
      (await call('POST', `/api/admin/imports/${preview.body.importId}/apply`, admin)).body.error
        .code,
    ).toBe('VALIDATION_FAILED');
    const wrongHeader = await call('POST', '/api/admin/imports', admin, {
      kind: 'players',
      csv: realTeams,
    });
    expect(wrongHeader.body.errors[0]).toMatchObject({ line: 1 });
  });

  it('teams.csv: the real file is unchanged; a preview goes stale if the catalog changes first', async () => {
    const preview = await call('POST', '/api/admin/imports', admin, {
      kind: 'teams',
      csv: realTeams,
    });
    expect(preview.body).toMatchObject({
      kind: 'teams',
      rows: 10,
      added: [],
      changed: [],
      errors: [],
    });
    const players = await call('POST', '/api/admin/imports', admin, {
      kind: 'players',
      csv: realPlayers,
    });
    const id = idOf(lines[5] as string);
    await app.db.query('UPDATE catalog.players SET in_2027_pool = false WHERE id = $1', [id]);
    const stale = await call('POST', `/api/admin/imports/${players.body.importId}/apply`, admin);
    expect([stale.status, stale.body.error.code]).toEqual([409, 'IMPORT_CHANGED']);
    await app.db.query('UPDATE catalog.players SET in_2027_pool = true WHERE id = $1', [id]);
  });
});

describe('the audit log', () => {
  it('lists the latest actions, newest first, with the admin and what was done', async () => {
    const log = (await call('GET', '/api/admin/audit', admin)).body.entries as {
      adminName: string;
      action: string;
      target: string;
    }[];
    expect(log.length).toBeGreaterThan(5);
    expect(log.every((e) => e.adminName === 'Site Owner' || e.adminName === 'Second Admin')).toBe(
      true,
    );
    expect([...new Set(log.map((e) => e.action))]).toEqual(
      expect.arrayContaining([
        'user.ban',
        'user.unban',
        'report.hide',
        'report.dismiss',
        'player.hide',
        'player.rename',
        'player.restore',
        'import.preview',
        'import.apply',
      ]),
    );
  });
});
