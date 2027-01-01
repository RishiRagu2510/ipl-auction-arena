// Database (ROADMAP P1-02): migrations, the seed of the real data, and the README's constraint
// checks. Users and leagues are throwaway test accounts in an in-memory test database; players and
// franchises are the real seeded ones.
import { readSeedFiles, seedCatalog } from '@arena/catalog';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/client';
import { listMigrations, migrate } from '../src/db/migrate';

let db: Db;
beforeAll(async () => {
  db = await openDb('pglite:memory');
});
afterAll(async () => {
  await db.close();
});

const one = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows[0] as T;
const fails = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return String(e instanceof Error ? e.message : e);
  }
  throw new Error('expected the database to refuse this');
};

let codeNo = 0;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const nextRoomCode = () => {
  codeNo++;
  let n = codeNo;
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += ALPHABET[n % 32];
    n = Math.floor(n / 32);
  }
  return code;
};
async function testLeague(kind: 'MEGA' | 'MINI' = 'MINI') {
  const owner = await one<{ id: string }>(
    "INSERT INTO identity.users (email) VALUES (gen_random_uuid() || '@example.test') RETURNING id",
  );
  const league = await one<{ id: string }>(
    `INSERT INTO league.leagues (name, owner_id, room_code, join_password_hash) VALUES ('Test league', $1, $2, 'test-hash') RETURNING id`,
    [owner.id, nextRoomCode()],
  );
  await db.query(
    'INSERT INTO league.league_franchises (league_id, franchise_id) SELECT $1, id FROM catalog.franchises',
    [league.id],
  );
  const season = await one<{ id: string }>(
    `INSERT INTO league.seasons (league_id, season_no, kind, status, purse) VALUES ($1, 2, $2, 'RETENTION', 12500) RETURNING id`,
    [league.id, kind],
  );
  return { owner: owner.id, league: league.id, season: season.id };
}
const realPlayers = async (n: number) =>
  (
    await db.query<{ id: string }>('SELECT id FROM catalog.players ORDER BY id LIMIT $1', [n])
  ).rows.map((r) => Number(r.id));

describe('migrations', () => {
  it('build every schema on an empty database, in module order', async () => {
    const ran = await migrate(db);
    expect(ran).toEqual([
      'identity/0001_identity.sql',
      'identity/0002_sign_in.sql',
      'identity/0003_admin.sql',
      'identity/0004_analytics.sql',
      'identity/0005_privacy_version.sql',
      'identity/0006_problem_reports.sql',
      'catalog/0001_catalog.sql',
      'catalog/0002_reserve_players.sql',
      'catalog/0003_imports.sql',
      'catalog/0004_team_colours.sql',
      'league/0001_league.sql',
      'league/0002_lot_gap.sql',
      'league/0003_season_hold.sql',
      'league/0004_chat_moderation.sql',
      'league/0005_retention.sql',
      'league/0006_settings.sql',
      'league/0007_sessions.sql',
      'league/0008_awards.sql',
      'league/0009_stats.sql',
      'league/0010_ratings.sql',
      'league/0011_trades.sql',
      'league/0012_mini_retentions_default.sql',
      'league/0013_update_mini_retentions.sql',
      'auction/0001_auction.sql',
      'auction/0002_lots_and_bids.sql',
      'auction/0003_accelerated_round.sql',
      'auction/0004_rtm.sql',
      'tournament/0001_tournament.sql',
      'tournament/0002_fixtures.sql',
      'tournament/0003_matchdays.sql',
      'tournament/0004_playoffs.sql',
      'tournament/0005_tactical.sql',
      'tournament/0006_archive.sql',
      'tournament/0007_playoff_rounds.sql',
      'tournament/0008_hand.sql',
      'tournament/0009_predictions.sql',
      'tournament/0010_hand_changes.sql',
      'tournament/0011_hand_stars.sql',
      'tournament/0012_timed.sql',
      'tournament/0013_timed_toss_and_pause.sql',
    ]);
    const schemas = await db.query<{ n: string }>(
      `SELECT nspname AS n FROM pg_namespace WHERE nspname IN ('identity','catalog','league','auction','tournament') ORDER BY 1`,
    );
    expect(schemas.rows.map((r) => r.n)).toEqual([
      'auction',
      'catalog',
      'identity',
      'league',
      'tournament',
    ]);
  });

  it('do nothing the second time', async () => {
    expect(await migrate(db)).toEqual([]);
  });

  it('refuse a migration file that changed after it was applied', async () => {
    const changed = listMigrations().map((m, i) => (i === 0 ? { ...m, checksum: 'different' } : m));
    expect(await fails(() => migrate(db, changed))).toMatch(/changed after it was applied/);
  });
});

describe('seed of the real data', () => {
  it('loads the 10 franchises, 447 players, approved role ratings and base rates, and can run again', async () => {
    const first = await seedCatalog(db);
    const again = await seedCatalog(db);
    expect(again).toEqual(first);
    expect(first).toMatchObject({ franchises: 10, players: 447, roleRatingsVersion: 'v1' });
    expect(await one('SELECT count(*)::int AS n FROM catalog.players')).toEqual({ n: 447 });
    expect(
      await one(
        `SELECT name, role, base_price_lakh, is_overseas FROM catalog.players WHERE id = 2`,
      ),
    ).toEqual({
      name: 'Devon Conway',
      role: 'BAT',
      base_price_lakh: 200,
      is_overseas: true,
    });
    expect(
      await one(
        `SELECT bat, bowl FROM catalog.role_ratings WHERE version = 'v1' AND role = 'PACE'`,
      ),
    ).toEqual({ bat: 34, bowl: 55 });
    expect(
      await one(`SELECT boundary, wicket, dot FROM catalog.rating_models WHERE version = 'v1'`),
    ).toEqual({ boundary: 27, wicket: 10, dot: 0 });
    expect(await one(`SELECT schema_version FROM catalog.base_rates`)).toEqual({
      schema_version: 2,
    });
  });

  it('matches the files it read', () => {
    const f = readSeedFiles();
    expect(f.players.filter((p) => p.isOverseas)).toHaveLength(124);
    expect(f.teams.map((t) => t.shortCode)).toEqual([
      'CSK',
      'DC',
      'GT',
      'KKR',
      'LSG',
      'MI',
      'PBKS',
      'RR',
      'RCB',
      'SRH',
    ]);
  });

  it('refuses a pace bowler without a bowling style and an all-rounder without one (a NULL check would pass)', async () => {
    const pace = await one<{ id: string }>(
      `SELECT id FROM catalog.players WHERE role = 'PACE' LIMIT 1`,
    );
    expect(
      await fails(() =>
        db.query('UPDATE catalog.players SET bowling_style = NULL WHERE id = $1', [pace.id]),
      ),
    ).toMatch(/check/i);
    const ar = await one<{ id: string }>(
      `SELECT id FROM catalog.players WHERE role = 'AR' LIMIT 1`,
    );
    expect(
      await fails(() =>
        db.query('UPDATE catalog.players SET bowling_style = NULL WHERE id = $1', [ar.id]),
      ),
    ).toMatch(/check/i);
  });

  it('refuses to reseed over a catalog whose player IDs mean other players (renumbered list)', async () => {
    // A catalog from an older list: player 3 was another real player (Karun Nair was #4 then).
    const three = await one<{ name: string }>('SELECT name FROM catalog.players WHERE id = 3');
    const four = await one<{ name: string }>('SELECT name FROM catalog.players WHERE id = 4');
    await db.query('UPDATE catalog.players SET name = $1 WHERE id = 3', [four.name]);
    expect(await fails(() => seedCatalog(db))).toMatch(/player IDs changed.*reset the database/s);
    expect(await one('SELECT name FROM catalog.players WHERE id = 3')).toEqual({ name: four.name });
    await db.query('UPDATE catalog.players SET name = $1 WHERE id = 3', [three.name]);
    await seedCatalog(db); // the same list again is fine
  });
});

describe('README constraint checks', () => {
  const retain = (season: string, players: number[]) =>
    db.transaction(async (tx) => {
      for (const p of players) {
        await tx.query(
          'INSERT INTO league.season_retentions (season_id, franchise_id, player_id, price) VALUES ($1, 1, $2, 30)',
          [season, p],
        );
      }
    });

  it('a mini season accepts 6 retentions (the default) and rejects a 7th', async () => {
    const { season } = await testLeague('MINI');
    const players = await realPlayers(7);
    await retain(season, players.slice(0, 6));
    expect(await fails(() => retain(season, players.slice(6, 7)))).toMatch(/TOO_MANY_RETENTIONS/);
  });

  // The rules keep nobody in a mega season (docs/adr/0069); the database's older limit is only a net.
  it('a mega season never holds more than 6 retentions', async () => {
    const { season } = await testLeague('MEGA');
    const players = await realPlayers(7);
    await retain(season, players.slice(0, 6));
    expect(await fails(() => retain(season, players.slice(6, 7)))).toMatch(/TOO_MANY_RETENTIONS/);
  });

  it('a player cannot have two active contracts in a league', async () => {
    const { league } = await testLeague();
    const [player] = await realPlayers(1);
    const sign = (franchise: number) =>
      db.query(
        `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source) VALUES ($1, $2, $3, 1, 200, 'AUCTION')`,
        [league, franchise, player],
      );
    await sign(1);
    expect(await fails(() => sign(2))).toMatch(/one_active_contract_per_player|duplicate/i);
  });

  it('one owner cannot hold two franchises in a league', async () => {
    const { league, owner } = await testLeague();
    await db.query(
      'UPDATE league.league_franchises SET owner_user_id = $1 WHERE league_id = $2 AND franchise_id = 1',
      [owner, league],
    );
    expect(
      await fails(() =>
        db.query(
          'UPDATE league.league_franchises SET owner_user_id = $1 WHERE league_id = $2 AND franchise_id = 2',
          [owner, league],
        ),
      ),
    ).toMatch(/duplicate|unique/i);
  });

  it('league settings refuse values out of range', async () => {
    const { league } = await testLeague();
    for (const [col, value] of [
      ['group_meetings', 3],
      ['bid_timer_seconds', 4],
      ['bid_timer_seconds', 61],
      ['mega_every', 1],
      ['mini_max_retentions', 26],
    ] as const) {
      expect(
        await fails(() =>
          db.query(`UPDATE league.leagues SET ${col} = $1 WHERE id = $2`, [value, league]),
        ),
      ).toMatch(/check/i);
    }
  });

  it('a room code with a look-alike character is refused', async () => {
    const owner = await one<{ id: string }>(
      "INSERT INTO identity.users (email) VALUES (gen_random_uuid() || '@example.test') RETURNING id",
    );
    expect(
      await fails(() =>
        db.query(
          `INSERT INTO league.leagues (name, owner_id, room_code, join_password_hash) VALUES ('X', $1, 'ABCDEFG0', 'test-hash')`,
          [owner.id],
        ),
      ),
    ).toMatch(/check/i);
  });

  it('chat refuses an empty message and one over 300 characters', async () => {
    const { league, owner } = await testLeague();
    for (const body of ['', 'x'.repeat(301)]) {
      expect(
        await fails(() =>
          db.query(
            'INSERT INTO league.chat_messages (league_id, user_id, body) VALUES ($1,$2,$3)',
            [league, owner, body],
          ),
        ),
      ).toMatch(/check/i);
    }
  });

  it('a rating of 100 is refused', async () => {
    const { league } = await testLeague();
    const [player] = await realPlayers(1);
    expect(
      await fails(() =>
        db.query(
          `INSERT INTO league.league_player_ratings (league_id, player_id, season_no, bat, bowl, vs_pace, vs_spin, start_version, source)
           VALUES ($1, $2, 1, 100, 50, 50, 50, 'v1', 'ROLE_DEFAULT')`,
          [league, player],
        ),
      ),
    ).toMatch(/check/i);
  });

  it('a profile without the 18+ confirmation is refused', async () => {
    const user = await one<{ id: string }>(
      "INSERT INTO identity.users (email) VALUES (gen_random_uuid() || '@example.test') RETURNING id",
    );
    expect(
      await fails(() =>
        db.query(
          `INSERT INTO identity.user_profiles (user_id, display_name, age_confirmed_at, terms_version, terms_accepted_at) VALUES ($1, 'Owner', NULL, '0.1', now())`,
          [user.id],
        ),
      ),
    ).toMatch(/null/i);
  });

  it('deleting a league removes its contracts', async () => {
    const { league } = await testLeague();
    const [player] = await realPlayers(1);
    await db.query(
      `INSERT INTO league.contracts (league_id, franchise_id, player_id, from_season, price, source) VALUES ($1, 3, $2, 1, 75, 'AUCTION')`,
      [league, player],
    );
    await db.query('DELETE FROM league.leagues WHERE id = $1', [league]);
    expect(
      await one('SELECT count(*)::int AS n FROM league.contracts WHERE league_id = $1', [league]),
    ).toEqual({ n: 0 });
  });

  it('a season can be archived (the state the README rollover needs)', async () => {
    const { season } = await testLeague();
    await db.query(`UPDATE league.seasons SET status = 'ARCHIVED' WHERE id = $1`, [season]);
    expect(await one('SELECT status FROM league.seasons WHERE id = $1', [season])).toEqual({
      status: 'ARCHIVED',
    });
  });
});
