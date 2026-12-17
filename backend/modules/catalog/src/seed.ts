// Loads the real data files into the catalog (ROADMAP P1-02): franchises, players, the approved
// role ratings and model, and the base rates. Checks everything first and writes nothing if any
// row is wrong; never fills a gap. Safe to run again (upserts).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PlayerSummary } from '@arena/contracts';

/** The database calls the seed needs; the server's client provides them. */
export interface SqlClient {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
}

export interface SeedSummary {
  franchises: number;
  players: number;
  roleRatingsVersion: string;
  baseRatesVersion: string;
}

const DATA = new URL('../../../../data/', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, DATA), 'utf8');

function csv(text: string): Array<Record<string, string>> {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const cols = (header ?? '').split(',');
  return lines.map((l) => {
    const c = l.split(',');
    if (c.length !== cols.length) throw new Error(`wrong number of columns in: ${l}`);
    return Object.fromEntries(cols.map((k, i) => [k, c[i] ?? '']));
  });
}

const yn = (v: string | undefined, what: string) => {
  if (v !== 'Y' && v !== 'N') throw new Error(`${what} must be Y or N, got ${v}`);
  return v === 'Y';
};

export function readSeedFiles() {
  const teams = csv(read('input/teams.csv')).map((r) => ({
    id: Number(r.franchise_id),
    teamName: r.team_name ?? '',
    shortCode: r.short_code ?? '',
    primary: r.primary_colour || null,
    secondary: r.secondary_colour || null,
  }));
  const players = csv(read('input/players.csv')).map((r) => {
    const summary = PlayerSummary.parse({
      playerId: Number(r.player_id),
      name: r.player_name,
      role: r.role,
      country: r.country,
      isOverseas: yn(r.is_overseas, 'is_overseas'),
      isCapped: yn(r.is_capped, 'is_capped'),
      basePrice: Number(r.base_price_lakh),
      auctionSet: Number(r.auction_set),
      setCode: r.set_code,
    });
    return {
      ...summary,
      bowlingStyle: r.bowling_style || null,
      battingHand: r.batting_hand ?? '',
      currentIplTeam: r.current_ipl_team || null,
      in2027Pool: yn(r.in_2027_pool, 'in_2027_pool'),
    };
  });
  const ratingsText = read('out/role-ratings-v1.json');
  const ratings = JSON.parse(ratingsText);
  if (ratings.status !== 'APPROVED')
    throw new Error('role-ratings-v1.json is not approved; nothing is seeded');
  const ratesText = read('out/base-rates.json');
  const rates = JSON.parse(ratesText);
  if (rates.schema_version !== 2)
    throw new Error(`base-rates.json schema ${rates.schema_version} is not 2`);
  return {
    teams,
    players,
    ratings: {
      version: 'v1',
      approvedOn: ratings.approved_on as string,
      roles: ratings.roles as Record<string, { bat: number; bowl: number }>,
      model: ratings.model as { boundary: number; wicket: number; dot: number },
    },
    rates: {
      version:
        (rates.source?.zip_sha256 as string) ??
        createHash('sha256').update(ratesText).digest('hex'),
      schema: 2,
      data: rates,
    },
  };
}

export async function seedCatalog(db: SqlClient): Promise<SeedSummary> {
  const f = readSeedFiles();
  await db.transaction(async (tx) => {
    for (const t of f.teams) {
      await tx.query(
        `INSERT INTO catalog.franchises (id, team_name, short_code, primary_colour, secondary_colour) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO UPDATE SET team_name = EXCLUDED.team_name, short_code = EXCLUDED.short_code,
           primary_colour = EXCLUDED.primary_colour, secondary_colour = EXCLUDED.secondary_colour`,
        [t.id, t.teamName, t.shortCode, t.primary, t.secondary],
      );
    }
    for (const p of f.players) {
      await tx.query(
        `INSERT INTO catalog.players (id, name, country, is_overseas, is_capped, role, bowling_style, batting_hand,
           current_ipl_team, in_2027_pool, auction_set, set_code, base_price_lakh)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, country = EXCLUDED.country, is_overseas = EXCLUDED.is_overseas,
           is_capped = EXCLUDED.is_capped, role = EXCLUDED.role, bowling_style = EXCLUDED.bowling_style,
           batting_hand = EXCLUDED.batting_hand, current_ipl_team = EXCLUDED.current_ipl_team, in_2027_pool = EXCLUDED.in_2027_pool,
           auction_set = EXCLUDED.auction_set, set_code = EXCLUDED.set_code, base_price_lakh = EXCLUDED.base_price_lakh`,
        [
          p.playerId,
          p.name,
          p.country,
          p.isOverseas,
          p.isCapped,
          p.role,
          p.bowlingStyle,
          p.battingHand,
          p.currentIplTeam,
          p.in2027Pool,
          p.auctionSet,
          p.setCode,
          p.basePrice,
        ],
      );
    }
    for (const [role, r] of Object.entries(f.ratings.roles)) {
      await tx.query(
        `INSERT INTO catalog.role_ratings (version, role, bat, bowl) VALUES ($1,$2,$3,$4)
         ON CONFLICT (version, role) DO UPDATE SET bat = EXCLUDED.bat, bowl = EXCLUDED.bowl`,
        [f.ratings.version, role, r.bat, r.bowl],
      );
    }
    await tx.query(
      `INSERT INTO catalog.rating_models (version, boundary, wicket, dot, approved_on) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (version) DO UPDATE SET boundary = EXCLUDED.boundary, wicket = EXCLUDED.wicket, dot = EXCLUDED.dot, approved_on = EXCLUDED.approved_on`,
      [
        f.ratings.version,
        f.ratings.model.boundary,
        f.ratings.model.wicket,
        f.ratings.model.dot,
        f.ratings.approvedOn,
      ],
    );
    await tx.query(
      `INSERT INTO catalog.base_rates (version, schema_version, data) VALUES ($1,$2,$3)
       ON CONFLICT (version) DO UPDATE SET schema_version = EXCLUDED.schema_version, data = EXCLUDED.data`,
      [f.rates.version, f.rates.schema, JSON.stringify(f.rates.data)],
    );
  });
  return {
    franchises: f.teams.length,
    players: f.players.length,
    roleRatingsVersion: f.ratings.version,
    baseRatesVersion: f.rates.version,
  };
}
