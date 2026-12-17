// League module (ROADMAP P1-04): the README's join tests (section 8, "Joining and live rooms")
// plus the owner's decisions (ADR 0017). Runs on real Valkey (VALKEY_URL) and an in-memory
// PostgreSQL. Users are throwaway test accounts on the reserved example.test domain.
import { randomUUID } from 'node:crypto';
import { seedCatalog } from '@arena/catalog';
import {
  changePassword,
  createLeague,
  joinLeague,
  type LeagueDeps,
  leaveLeague,
  MAX_LEAGUES_PER_ACCOUNT,
  myLeagues,
  networkOf,
  newRoomCode,
  removeMember,
  rotateRoomCode,
} from '@arena/league';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/client';
import { migrate } from '../src/db/migrate';
import { openValkey, type ValkeyClient } from '../src/valkey/client';
import { valkeyJoinAttempts } from '../src/valkey/join-attempts';

let db: Db;
let valkey: ValkeyClient;
let deps: LeagueDeps;
const prefix = `arena-test:${randomUUID()}`;
const PASSWORD = 'correct horse 1';

beforeAll(async () => {
  db = await openDb('pglite:memory');
  await migrate(db);
  await seedCatalog(db); // the real teams.csv and players.csv
  valkey = await openValkey();
  deps = { db, attempts: valkeyJoinAttempts(valkey, undefined, prefix) };
});
afterAll(async () => {
  if (!valkey) return;
  const keys = await valkey.keys(`${prefix}:*`);
  if (keys.length) await valkey.del(...keys);
  valkey.disconnect();
  await db.close();
});

let n = 0;
const ip = () => `198.51.100.${++n % 250}`; // TEST-NET-2 addresses, one per caller unless shared on purpose
async function user(): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO identity.users (email) VALUES ($1) RETURNING id',
    [`owner${++n}-${randomUUID().slice(0, 8)}@example.test`],
  );
  return (rows[0] as { id: string }).id;
}
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => 'OK',
    (e: { code?: string }) => e.code ?? String(e),
  );
const owners = async (leagueId: string) =>
  (
    await db.query<{ franchise_id: number; owner_user_id: string | null }>(
      'SELECT franchise_id, owner_user_id FROM league.league_franchises WHERE league_id = $1 ORDER BY franchise_id',
      [leagueId],
    )
  ).rows;

describe('creating a league', () => {
  it('gives a valid room code, stores only a hash, seats the creator on their pick and makes season 1', async () => {
    const creator = await user();
    const { leagueId, roomCode } = await createLeague(deps, creator, {
      name: 'Friday league',
      password: PASSWORD,
      franchiseId: 4,
    });
    expect(roomCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    const row = (
      await db.query<{ hash: string }>(
        'SELECT join_password_hash AS hash FROM league.leagues WHERE id = $1',
        [leagueId],
      )
    ).rows[0];
    expect(row?.hash).not.toContain(PASSWORD);
    expect(row?.hash.length).toBeGreaterThan(40);
    const seats = await owners(leagueId);
    expect(seats).toHaveLength(10);
    expect(seats.filter((s) => s.owner_user_id === creator).map((s) => s.franchise_id)).toEqual([
      4,
    ]);
    expect(seats.filter((s) => s.owner_user_id === null)).toHaveLength(9); // bots
    const season = (
      await db.query(
        'SELECT season_no, kind, status, purse FROM league.seasons WHERE league_id = $1',
        [leagueId],
      )
    ).rows;
    expect(season).toEqual([{ season_no: 1, kind: 'MEGA', status: 'SETUP', purse: 12000 }]);
  });

  it('makes room codes from 32 characters without bias', () => {
    const all = new Set<string>();
    for (let b = 0; b < 256; b++) all.add(newRoomCode(new Uint8Array(8).fill(b))[0] as string);
    expect(all.size).toBe(32);
    expect([...all].join('')).not.toMatch(/[IO01]/);
  });
});

describe("the README's join tests", () => {
  it('the room code still works in season 4', async () => {
    const { leagueId, roomCode } = await createLeague(deps, await user(), {
      name: 'Long league',
      password: PASSWORD,
      franchiseId: 1,
    });
    await db.query("UPDATE league.seasons SET status = 'ARCHIVED' WHERE league_id = $1", [
      leagueId,
    ]);
    for (const no of [2, 3, 4]) {
      await db.query(
        `INSERT INTO league.seasons (league_id, season_no, kind, status, purse) VALUES ($1, $2, $3, $4, $5)`,
        [
          leagueId,
          no,
          no === 4 ? 'MEGA' : 'MINI',
          no === 4 ? 'RETENTION' : 'ARCHIVED',
          12000 + (no - 1) * 500,
        ],
      );
    }
    expect(
      await joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD, franchiseId: 2 }),
    ).toEqual({ leagueId, franchiseId: 2 });
  });

  it('a wrong password and an unknown code give the same reply', async () => {
    const { roomCode } = await createLeague(deps, await user(), {
      name: 'Quiet league',
      password: PASSWORD,
      franchiseId: 1,
    });
    const someone = await user();
    let unknown = newRoomCode();
    while (unknown === roomCode) unknown = newRoomCode();
    const wrongPassword = await joinLeague(deps, someone, ip(), {
      roomCode,
      password: 'not the password',
    }).catch((e) => e);
    const wrongCode = await joinLeague(deps, someone, ip(), {
      roomCode: unknown,
      password: PASSWORD,
    }).catch((e) => e);
    expect(wrongPassword.code).toBe('INVALID_ROOM_CODE_OR_PASSWORD');
    expect({
      code: wrongCode.code,
      message: wrongCode.message,
      free: wrongCode.freeFranchises,
    }).toEqual({
      code: wrongPassword.code,
      message: wrongPassword.message,
      free: wrongPassword.freeFranchises,
    });
  });

  it('the 6th failed try in 15 minutes is blocked, even with the right password', async () => {
    const { roomCode } = await createLeague(deps, await user(), {
      name: 'Locked league',
      password: PASSWORD,
      franchiseId: 1,
    });
    const guesser = await user();
    const from = ip();
    for (let i = 0; i < 5; i++) {
      expect(
        await codeOf(joinLeague(deps, guesser, from, { roomCode, password: `guess number ${i}` })),
      ).toBe('INVALID_ROOM_CODE_OR_PASSWORD');
    }
    expect(
      await codeOf(
        joinLeague(deps, guesser, from, { roomCode, password: PASSWORD, franchiseId: 2 }),
      ),
    ).toBe('TOO_MANY_ATTEMPTS');
    // The lock is per account and code: another account is not affected.
    expect(
      await codeOf(
        joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD, franchiseId: 2 }),
      ),
    ).toBe('OK');
    const ttl = await valkey.pttl(
      (await valkey.keys(`${prefix}:acct:${guesser}:${roomCode}:lock`))[0] as string,
    );
    expect(ttl).toBeGreaterThan(14 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it('a full league refuses a join', async () => {
    const { roomCode } = await createLeague(deps, await user(), {
      name: 'Full league',
      password: PASSWORD,
      franchiseId: 1,
    });
    for (let f = 2; f <= 10; f++)
      await joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD, franchiseId: f });
    expect(
      await codeOf(joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD })),
    ).toBe('LEAGUE_FULL');
  });

  it('one account joins two leagues (the one-live-room lock is P1-06)', async () => {
    const a = await createLeague(deps, await user(), {
      name: 'League A',
      password: PASSWORD,
      franchiseId: 1,
    });
    const b = await createLeague(deps, await user(), {
      name: 'League B',
      password: PASSWORD,
      franchiseId: 1,
    });
    const me = await user();
    await joinLeague(deps, me, ip(), { roomCode: a.roomCode, password: PASSWORD, franchiseId: 6 });
    await joinLeague(deps, me, ip(), { roomCode: b.roomCode, password: PASSWORD, franchiseId: 9 });
    expect((await myLeagues(deps, me)).map((l) => [l.name, l.franchiseId]).sort()).toEqual([
      ['League A', 6],
      ['League B', 9],
    ]);
  });

  it('the same account cannot own two franchises in one league', async () => {
    const creator = await user();
    const { leagueId, roomCode } = await createLeague(deps, creator, {
      name: 'One each',
      password: PASSWORD,
      franchiseId: 1,
    });
    expect(
      await codeOf(
        joinLeague(deps, creator, ip(), { roomCode, password: PASSWORD, franchiseId: 2 }),
      ),
    ).toBe('ALREADY_IN_LEAGUE');
    const bypass = db.query(
      'UPDATE league.league_franchises SET owner_user_id = $1 WHERE league_id = $2 AND franchise_id = 2',
      [creator, leagueId],
    );
    await expect(bypass).rejects.toThrow(); // the database refuses it too
  });

  it('a new password does not remove members, and the old one stops working', async () => {
    const creator = await user();
    const { leagueId, roomCode } = await createLeague(deps, creator, {
      name: 'New password',
      password: PASSWORD,
      franchiseId: 1,
    });
    const member = await user();
    await joinLeague(deps, member, ip(), { roomCode, password: PASSWORD, franchiseId: 3 });
    await changePassword(deps, creator, leagueId, 'a brand new one');
    expect((await owners(leagueId)).find((s) => s.franchise_id === 3)?.owner_user_id).toBe(member);
    expect(
      await codeOf(
        joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD, franchiseId: 4 }),
      ),
    ).toBe('INVALID_ROOM_CODE_OR_PASSWORD');
    expect(
      await codeOf(
        joinLeague(deps, await user(), ip(), {
          roomCode,
          password: 'a brand new one',
          franchiseId: 4,
        }),
      ),
    ).toBe('OK');
  });

  it('a replaced room code stops working at once, and members stay', async () => {
    const creator = await user();
    const { leagueId, roomCode } = await createLeague(deps, creator, {
      name: 'New code',
      password: PASSWORD,
      franchiseId: 1,
    });
    const member = await user();
    await joinLeague(deps, member, ip(), { roomCode, password: PASSWORD, franchiseId: 5 });
    const { roomCode: fresh } = await rotateRoomCode(deps, creator, leagueId);
    expect(fresh).not.toBe(roomCode);
    expect(
      await codeOf(
        joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD, franchiseId: 6 }),
      ),
    ).toBe('INVALID_ROOM_CODE_OR_PASSWORD');
    expect(
      await codeOf(
        joinLeague(deps, await user(), ip(), {
          roomCode: fresh,
          password: PASSWORD,
          franchiseId: 6,
        }),
      ),
    ).toBe('OK');
    expect((await owners(leagueId)).find((s) => s.franchise_id === 5)?.owner_user_id).toBe(member);
  });
});

describe('choosing a franchise (owner decision)', () => {
  it('asks to choose when several are free, gives the only free one, and refuses a taken one', async () => {
    const { roomCode } = await createLeague(deps, await user(), {
      name: 'Choices',
      password: PASSWORD,
      franchiseId: 1,
    });
    const err = await joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD }).catch(
      (e) => e,
    );
    expect(err.code).toBe('FRANCHISE_CHOICE_NEEDED');
    expect(err.freeFranchises).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(
      await codeOf(
        joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD, franchiseId: 1 }),
      ),
    ).toBe('FRANCHISE_TAKEN');
    for (let f = 2; f <= 9; f++)
      await joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD, franchiseId: f });
    expect(
      (await joinLeague(deps, await user(), ip(), { roomCode, password: PASSWORD })).franchiseId,
    ).toBe(10);
  });

  it('never lists free franchises before the password is right', async () => {
    const { roomCode } = await createLeague(deps, await user(), {
      name: 'Private',
      password: PASSWORD,
      franchiseId: 1,
    });
    const err = await joinLeague(deps, await user(), ip(), {
      roomCode,
      password: 'wrong password!',
    }).catch((e) => e);
    expect(err.freeFranchises).toBeUndefined();
  });
});

describe('limits', () => {
  it(`an account can be in at most ${MAX_LEAGUES_PER_ACCOUNT} leagues`, async () => {
    const me = await user();
    for (let i = 0; i < MAX_LEAGUES_PER_ACCOUNT; i++)
      await createLeague(deps, me, { name: `Mine ${i}`, password: PASSWORD, franchiseId: 1 });
    expect(
      await codeOf(
        createLeague(deps, me, { name: 'One too many', password: PASSWORD, franchiseId: 1 }),
      ),
    ).toBe('LEAGUE_LIMIT_REACHED');
    const other = await createLeague(deps, await user(), {
      name: 'Other',
      password: PASSWORD,
      franchiseId: 1,
    });
    expect(
      await codeOf(
        joinLeague(deps, me, ip(), {
          roomCode: other.roomCode,
          password: PASSWORD,
          franchiseId: 2,
        }),
      ),
    ).toBe('LEAGUE_LIMIT_REACHED');
  });

  it('blocks one network after 50 failures from many accounts, and only that network', async () => {
    const { roomCode } = await createLeague(deps, await user(), {
      name: 'Busy network',
      password: PASSWORD,
      franchiseId: 1,
    });
    const shared = '2001:db8:aa:bb:1::1';
    for (let i = 0; i < 50; i++) {
      // Different accounts and different addresses inside the same /64.
      expect(
        await codeOf(
          joinLeague(deps, await user(), `2001:db8:aa:bb::${i + 2}`, {
            roomCode,
            password: `wrong ${i} guess`,
          }),
        ),
      ).toBe('INVALID_ROOM_CODE_OR_PASSWORD');
    }
    expect(
      await codeOf(
        joinLeague(deps, await user(), shared, { roomCode, password: PASSWORD, franchiseId: 2 }),
      ),
    ).toBe('TOO_MANY_ATTEMPTS');
    expect(
      await codeOf(
        joinLeague(deps, await user(), '2001:db8:aa:cc::1', {
          roomCode,
          password: PASSWORD,
          franchiseId: 2,
        }),
      ),
    ).toBe('OK');
  }, 30_000);

  it('a lock ends after its time', async () => {
    const quick = {
      db,
      attempts: valkeyJoinAttempts(
        valkey,
        {
          account: { limit: 2, windowSeconds: 60, lockSeconds: 1 },
          ip: { limit: 99, windowSeconds: 60, lockSeconds: 1 },
        },
        prefix,
      ),
    };
    const { roomCode } = await createLeague(quick, await user(), {
      name: 'Short lock',
      password: PASSWORD,
      franchiseId: 1,
    });
    const me = await user();
    const from = ip();
    await codeOf(joinLeague(quick, me, from, { roomCode, password: 'wrong guess 1' }));
    await codeOf(joinLeague(quick, me, from, { roomCode, password: 'wrong guess 2' }));
    expect(
      await codeOf(joinLeague(quick, me, from, { roomCode, password: PASSWORD, franchiseId: 2 })),
    ).toBe('TOO_MANY_ATTEMPTS');
    await new Promise((r) => setTimeout(r, 1100));
    expect(
      await codeOf(joinLeague(quick, me, from, { roomCode, password: PASSWORD, franchiseId: 2 })),
    ).toBe('OK');
  });

  it('counts networks: IPv4, IPv4 inside IPv6, and the first 64 bits of IPv6', () => {
    expect(networkOf('203.0.113.7')).toBe('203.0.113.7');
    expect(networkOf('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(networkOf('2001:db8:aa:bb::1')).toBe('2001:db8:aa:bb::/64');
    expect(networkOf('2001:0db8:00aa:00bb:ffff:1:2:3')).toBe('2001:db8:aa:bb::/64');
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(networkOf('::1')).toBe('0:0:0:0::/64');
  });
});

describe('leaving and removing', () => {
  it('leaving hands the franchise to a bot; a creator who leaves passes the role on', async () => {
    const creator = await user();
    const { leagueId, roomCode } = await createLeague(deps, creator, {
      name: 'Leavers',
      password: PASSWORD,
      franchiseId: 1,
    });
    const member = await user();
    await joinLeague(deps, member, ip(), { roomCode, password: PASSWORD, franchiseId: 7 });
    await leaveLeague(deps, creator, leagueId);
    expect((await owners(leagueId)).find((s) => s.franchise_id === 1)?.owner_user_id).toBeNull();
    expect((await myLeagues(deps, member))[0]?.isCreator).toBe(true);
    expect(await codeOf(leaveLeague(deps, creator, leagueId))).toBe('NOT_A_MEMBER');
    // The vacant franchise is open to anyone with the code and password, the old owner too.
    expect(
      await codeOf(
        joinLeague(deps, creator, ip(), { roomCode, password: PASSWORD, franchiseId: 1 }),
      ),
    ).toBe('OK');
  });

  it('only the creator removes members, never themselves, and the franchise goes to a bot', async () => {
    const creator = await user();
    const { leagueId, roomCode } = await createLeague(deps, creator, {
      name: 'Removals',
      password: PASSWORD,
      franchiseId: 1,
    });
    const [a, b] = [await user(), await user()];
    await joinLeague(deps, a, ip(), { roomCode, password: PASSWORD, franchiseId: 2 });
    await joinLeague(deps, b, ip(), { roomCode, password: PASSWORD, franchiseId: 3 });
    expect(await codeOf(removeMember(deps, a, leagueId, b))).toBe('NOT_CREATOR');
    expect(await codeOf(removeMember(deps, creator, leagueId, creator))).toBe('FORBIDDEN');
    expect(await codeOf(changePassword(deps, a, leagueId, 'members cannot'))).toBe('NOT_CREATOR');
    expect(await codeOf(rotateRoomCode(deps, a, leagueId))).toBe('NOT_CREATOR');
    await removeMember(deps, creator, leagueId, b);
    expect((await owners(leagueId)).find((s) => s.franchise_id === 3)?.owner_user_id).toBeNull();
    expect(await codeOf(removeMember(deps, creator, leagueId, b))).toBe('NOT_A_MEMBER');
  });
});

describe('My leagues', () => {
  it('shows season, phase, franchise, creator role and a badge when a retention window is open', async () => {
    const me = await user();
    const { leagueId } = await createLeague(deps, me, {
      name: 'Badge league',
      password: PASSWORD,
      franchiseId: 8,
    });
    let [mine] = await myLeagues(deps, me);
    expect(mine).toMatchObject({
      leagueId,
      name: 'Badge league',
      seasonNo: 1,
      phase: 'SETUP',
      franchiseId: 8,
      isCreator: true,
      needsYou: false,
    });
    await db.query("UPDATE league.seasons SET status = 'RETENTION' WHERE league_id = $1", [
      leagueId,
    ]);
    [mine] = await myLeagues(deps, me);
    expect(mine?.needsYou).toBe(true);
  });

  it('shows the badge when a session starts within 15 minutes', async () => {
    const me = await user();
    const { leagueId } = await createLeague(deps, me, {
      name: 'Session league',
      password: PASSWORD,
      franchiseId: 2,
    });
    await db.query(
      "INSERT INTO league.scheduled_sessions (league_id, starts_at) VALUES ($1, now() + interval '2 hours')",
      [leagueId],
    );
    expect((await myLeagues(deps, me))[0]?.needsYou).toBe(false);
    await db.query(
      "INSERT INTO league.scheduled_sessions (league_id, starts_at) VALUES ($1, now() + interval '10 minutes')",
      [leagueId],
    );
    expect((await myLeagues(deps, me))[0]?.needsYou).toBe(true);
  });
});
