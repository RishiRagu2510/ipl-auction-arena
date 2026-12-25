// The admin import (P1-14; README "Admin page"; docs/adr/0027): an uploaded players.csv or
// teams.csv is checked and compared with the catalog (preview), and only Apply changes anything.
// Players no longer in players.csv leave future pools (is_active = false; owner decision); they
// stay for history and squads. Apply refuses when the catalog changed after the preview.
import { createHash } from 'node:crypto';
import { type PlayerRow, parsePlayers, parseTeams, type TeamRow } from './csv';
import type { SqlClient } from './seed';

export type ImportKind = 'players' | 'teams';

export class CatalogError extends Error {
  constructor(public readonly code: 'NOT_FOUND' | 'VALIDATION_FAILED' | 'IMPORT_CHANGED') {
    super(code);
  }
}

interface Change {
  playerId: number;
  name: string;
  fields: { field: string; from: string; to: string }[];
}
export interface ImportPlan {
  kind: ImportKind;
  rows: number;
  added: { playerId: number; name: string }[];
  changed: Change[];
  notListed: { playerId: number; name: string }[];
  unchanged: number;
  errors: { line: number; message: string }[];
  canApply: boolean;
}

const yn = (b: boolean) => (b ? 'Y' : 'N');
/** The catalog's row in the file's own words, so a preview shows file values. */
function playerCells(p: PlayerRow): Record<string, string> {
  return {
    player_name: p.name,
    country: p.country,
    is_overseas: yn(p.isOverseas),
    is_capped: yn(p.isCapped),
    role: p.role,
    bowling_style: p.bowlingStyle ?? '',
    batting_hand: p.battingHand,
    current_ipl_team: p.currentIplTeam ?? '',
    in_2027_pool: yn(p.in2027Pool),
    auction_set: String(p.auctionSet),
    set_code: p.setCode,
    base_price_lakh: String(p.basePrice),
  };
}
function teamCells(t: TeamRow): Record<string, string> {
  return {
    team_name: t.teamName,
    short_code: t.shortCode,
    primary_colour: t.primary ?? '',
    secondary_colour: t.secondary ?? '',
  };
}
const diff = (from: Record<string, string>, to: Record<string, string>) =>
  Object.keys(to)
    .filter((k) => from[k] !== to[k])
    .map((k) => ({ field: k, from: from[k] ?? '', to: to[k] ?? '' }));

async function catalogPlayers(db: SqlClient) {
  const { rows } = await db.query<{
    id: string;
    name: string;
    country: string;
    is_overseas: boolean;
    is_capped: boolean;
    role: PlayerRow['role'];
    bowling_style: PlayerRow['bowlingStyle'];
    batting_hand: PlayerRow['battingHand'];
    current_ipl_team: string | null;
    in_2027_pool: boolean;
    auction_set: number;
    set_code: string;
    base_price_lakh: number;
    is_active: boolean;
  }>('SELECT * FROM catalog.players WHERE NOT is_reserve ORDER BY id');
  return new Map(
    rows.map((r) => [
      Number(r.id),
      {
        active: r.is_active,
        row: {
          playerId: Number(r.id),
          name: r.name,
          country: r.country,
          isOverseas: r.is_overseas,
          isCapped: r.is_capped,
          role: r.role,
          bowlingStyle: r.bowling_style,
          battingHand: r.batting_hand,
          currentIplTeam: r.current_ipl_team,
          in2027Pool: r.in_2027_pool,
          auctionSet: r.auction_set,
          setCode: r.set_code,
          basePrice: r.base_price_lakh,
        } satisfies PlayerRow,
      },
    ]),
  );
}

/** Checks a file and compares it with the catalog. Changes nothing. */
function isAuctionSetCsv(csv: string): boolean {
  const lines = csv.split(/\r?\n/).slice(0, 3);
  return lines.some((l) =>
    l.startsWith(
      'Set,Player Name,Role,Country,Base Price,Status,Origin,Batting Hand,Bowling Style',
    ),
  );
}

function parseAuctionSetPlayers(
  csv: string,
  existing: Map<number, { active: boolean; row: PlayerRow }>,
): { rows: PlayerRow[]; errors: Array<{ line: number; message: string }> } {
  const byName = new Map<string, number>();
  let maxId = 0;
  for (const [id, p] of existing) {
    if (id > maxId) maxId = id;
    const key = p.row.name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, id);
  }
  const usedIds = new Set<number>();
  const rows: PlayerRow[] = [];
  const errors: Array<{ line: number; message: string }> = [];
  const lines = csv.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]?.trim();
    if (!raw) continue;
    if (
      raw.startsWith('TATA IPL') ||
      raw.startsWith('Set,Player Name,') ||
      /^Set \d+ · /i.test(raw)
    ) {
      continue;
    }
    const cols = raw.split(',').map((c) => c.trim());
    if (cols.length < 9) {
      errors.push({ line: i + 1, message: 'Expected 9 columns' });
      continue;
    }
    const [setCol, name, role, country, price, status, origin, bat, bowl] = cols as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    if (!country) continue; // skip blank-country duplicate rows
    const m = /^Set (\d+) \(([^)]+)\)$/i.exec(setCol);
    if (!m) {
      errors.push({ line: i + 1, message: `Invalid set "${setCol}"` });
      continue;
    }
    const auctionSet = Number(m[1]);
    const setCode = m[2] as string;
    const validRole = role as PlayerRow['role'];
    if (!['BAT', 'WK', 'AR', 'PACE', 'SPIN'].includes(validRole)) {
      errors.push({ line: i + 1, message: `Invalid role "${role}"` });
      continue;
    }
    let basePriceLakh = 75;
    if (price && price !== '—' && price !== '-') {
      if (price.endsWith('Cr')) {
        basePriceLakh = Math.round(Number(price.replace(/[₹Cr\s]/g, '')) * 100);
      } else {
        basePriceLakh = Math.max(30, Math.round(Number(price.replace(/[₹L\s]/g, ''))));
      }
    }
    let playerId = byName.get(name.toLowerCase());
    if (playerId === undefined || usedIds.has(playerId)) {
      maxId += 1;
      playerId = maxId;
    }
    usedIds.add(playerId);
    const bowlingStyle: PlayerRow['bowlingStyle'] =
      bowl === 'PACE' || bowl === 'SPIN' ? bowl : null;
    rows.push({
      playerId,
      name,
      country,
      isOverseas: origin === 'Overseas',
      isCapped: status === 'Capped',
      role: validRole,
      bowlingStyle,
      battingHand: bat === 'LHB' ? 'L' : 'R',
      currentIplTeam: null,
      in2027Pool: true,
      auctionSet,
      setCode,
      basePrice: basePriceLakh,
    });
  }
  return { rows, errors };
}

export async function planImport(
  db: SqlClient,
  kind: ImportKind,
  csv: string,
): Promise<ImportPlan> {
  if (kind === 'teams') {
    const parsed = parseTeams(csv);
    const { rows } = await db.query<{
      id: number;
      team_name: string;
      short_code: string;
      primary_colour: string | null;
      secondary_colour: string | null;
    }>('SELECT * FROM catalog.franchises');
    const now = new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          teamName: r.team_name,
          shortCode: r.short_code,
          primary: r.primary_colour,
          secondary: r.secondary_colour,
        },
      ]),
    );
    const plan: ImportPlan = {
      kind,
      rows: parsed.rows.length + parsed.errors.filter((e) => e.line > 1).length,
      added: [],
      changed: [],
      notListed: [],
      unchanged: 0,
      errors: parsed.errors,
      canApply: false,
    };
    for (const t of parsed.rows) {
      const old = now.get(t.id);
      if (!old) plan.added.push({ playerId: t.id, name: t.teamName });
      else {
        const fields = diff(teamCells(old), teamCells(t));
        if (fields.length) plan.changed.push({ playerId: t.id, name: t.teamName, fields });
        else plan.unchanged++;
      }
    }
    plan.canApply = plan.errors.length === 0;
    return plan;
  }
  const now = await catalogPlayers(db);
  const parsed = isAuctionSetCsv(csv) ? parseAuctionSetPlayers(csv, now) : parsePlayers(csv);
  const plan: ImportPlan = {
    kind,
    rows: parsed.rows.length + parsed.errors.filter((e) => e.line > 1).length,
    added: [],
    changed: [],
    notListed: [],
    unchanged: 0,
    errors: parsed.errors,
    canApply: false,
  };
  const inFile = new Set<number>();
  for (const p of parsed.rows) {
    inFile.add(p.playerId);
    const old = now.get(p.playerId);
    if (!old) {
      plan.added.push({ playerId: p.playerId, name: p.name });
      continue;
    }
    const fields = diff(playerCells(old.row), playerCells(p));
    if (!old.active) fields.unshift({ field: 'listed', from: 'N', to: 'Y' });
    if (fields.length) plan.changed.push({ playerId: p.playerId, name: p.name, fields });
    else plan.unchanged++;
  }
  if (!parsed.errors.length)
    for (const [id, old] of now)
      if (!inFile.has(id) && old.active) plan.notListed.push({ playerId: id, name: old.row.name });
  plan.canApply = plan.errors.length === 0 && parsed.rows.length > 0;
  return plan;
}

/** A fingerprint of what Apply would do. */
export function planHash(plan: ImportPlan): string {
  const { added, changed, notListed, errors } = plan;
  return createHash('sha256')
    .update(JSON.stringify({ added, changed, notListed, errors }))
    .digest('hex');
}

/** Keeps an uploaded file for Apply. */
export async function saveImport(
  db: SqlClient,
  kind: ImportKind,
  csv: string,
  plan: ImportPlan,
  adminId: string,
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO catalog.pending_imports (kind, csv, plan_hash, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
    [kind, csv, planHash(plan), adminId],
  );
  return (rows[0] as { id: string }).id;
}

/**
 * Applies a previewed file (once). Refuses a file with errors, and a preview the catalog has
 * moved on from. Returns the plan that was applied. Run inside a transaction.
 */
export async function applyImport(db: SqlClient, importId: string): Promise<ImportPlan> {
  const { rows } = await db.query<{ kind: ImportKind; csv: string; plan_hash: string }>(
    `SELECT kind, csv, plan_hash FROM catalog.pending_imports
      WHERE id = $1 AND applied_at IS NULL AND created_at > now() - interval '1 day' FOR UPDATE`,
    [importId],
  );
  const pending = rows[0];
  if (!pending) throw new CatalogError('NOT_FOUND');
  const plan = await planImport(db, pending.kind, pending.csv);
  if (!plan.canApply) throw new CatalogError('VALIDATION_FAILED');
  if (planHash(plan) !== pending.plan_hash) throw new CatalogError('IMPORT_CHANGED');
  if (pending.kind === 'teams') {
    for (const t of parseTeams(pending.csv).rows)
      await db.query(
        `INSERT INTO catalog.franchises (id, team_name, short_code, primary_colour, secondary_colour) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO UPDATE SET team_name = EXCLUDED.team_name, short_code = EXCLUDED.short_code,
           primary_colour = EXCLUDED.primary_colour, secondary_colour = EXCLUDED.secondary_colour`,
        [t.id, t.teamName, t.shortCode, t.primary, t.secondary],
      );
  } else {
    const now = await catalogPlayers(db);
    const parsed = isAuctionSetCsv(pending.csv)
      ? parseAuctionSetPlayers(pending.csv, now)
      : parsePlayers(pending.csv);
    for (const p of parsed.rows)
      await db.query(
        `INSERT INTO catalog.players (id, name, country, is_overseas, is_capped, role, bowling_style, batting_hand,
           current_ipl_team, in_2027_pool, auction_set, set_code, base_price_lakh, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,true)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, country = EXCLUDED.country, is_overseas = EXCLUDED.is_overseas,
           is_capped = EXCLUDED.is_capped, role = EXCLUDED.role, bowling_style = EXCLUDED.bowling_style,
           batting_hand = EXCLUDED.batting_hand, current_ipl_team = EXCLUDED.current_ipl_team, in_2027_pool = EXCLUDED.in_2027_pool,
           auction_set = EXCLUDED.auction_set, set_code = EXCLUDED.set_code, base_price_lakh = EXCLUDED.base_price_lakh,
           is_active = true`,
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
    const gone = plan.notListed.map((x) => x.playerId);
    if (gone.length)
      await db.query('UPDATE catalog.players SET is_active = false WHERE id = ANY($1::bigint[])', [
        gone,
      ]);
  }
  await db.query('UPDATE catalog.pending_imports SET applied_at = now() WHERE id = $1', [importId]);
  return plan;
}

export interface AdminPlayer {
  playerId: number;
  name: string;
  shownAs: string;
  hidden: boolean;
  listed: boolean;
  role: PlayerRow['role'];
  country: string;
  auctionSet: number;
  setCode: string;
  basePriceLakh: number;
  isOverseas: boolean;
  isCapped: boolean;
  battingHand: 'L' | 'R';
  bowlingStyle: 'PACE' | 'SPIN' | null;
  currentIplTeam: string | null;
}

/** Finds players by id or part of the name (real or shown), or all players when q is empty. */
export async function findPlayers(db: SqlClient, q: string): Promise<AdminPlayer[]> {
  const trimmed = q.trim();
  const like = `%${trimmed.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { rows } = await db.query<{
    id: string;
    name: string;
    display_name_override: string | null;
    hidden: boolean;
    is_active: boolean;
    role: PlayerRow['role'];
    country: string;
    auction_set: number;
    set_code: string;
    base_price_lakh: number;
    is_overseas: boolean;
    is_capped: boolean;
    batting_hand: 'L' | 'R';
    bowling_style: 'PACE' | 'SPIN' | null;
    current_ipl_team: string | null;
  }>(
    trimmed
      ? `SELECT id, name, display_name_override, hidden, is_active, role, country,
                auction_set, set_code, base_price_lakh, is_overseas, is_capped,
                batting_hand, bowling_style, current_ipl_team
           FROM catalog.players
          WHERE is_active = true AND (id::text = $2 OR lower(name) LIKE $1 OR lower(display_name_override) LIKE $1)
          ORDER BY auction_set, id LIMIT 50`
      : `SELECT id, name, display_name_override, hidden, is_active, role, country,
                auction_set, set_code, base_price_lakh, is_overseas, is_capped,
                batting_hand, bowling_style, current_ipl_team
           FROM catalog.players
          WHERE is_active = true
          ORDER BY auction_set, id`,
    trimmed ? [like, trimmed] : [],
  );
  return rows.map((r) => ({
    playerId: Number(r.id),
    name: r.name,
    shownAs: r.display_name_override ?? r.name,
    hidden: r.hidden,
    listed: r.is_active,
    role: r.role,
    country: r.country,
    auctionSet: r.auction_set,
    setCode: r.set_code,
    basePriceLakh: r.base_price_lakh,
    isOverseas: r.is_overseas,
    isCapped: r.is_capped,
    battingHand: r.batting_hand,
    bowlingStyle: r.bowling_style,
    currentIplTeam: r.current_ipl_team,
  }));
}

export async function updatePlayer(
  db: SqlClient,
  playerId: number,
  patch: { name: string; role: PlayerRow['role']; auctionSet: number; basePriceLakh: number },
): Promise<void> {
  const bowlingStyle =
    patch.role === 'PACE' || patch.role === 'SPIN'
      ? patch.role
      : patch.role === 'AR'
        ? 'PACE'
        : null;
  await db.query(
    `UPDATE catalog.players
        SET name = $2,
            display_name_override = NULL,
            role = $3,
            bowling_style = COALESCE(bowling_style, $4),
            auction_set = $5,
            base_price_lakh = $6
      WHERE id = $1`,
    [playerId, patch.name, patch.role, bowlingStyle, patch.auctionSet, patch.basePriceLakh],
  );
}

async function setPlayer(
  db: SqlClient,
  playerId: number,
  hidden: boolean,
  override: string | null,
) {
  const { rows } = await db.query<{ name: string }>(
    'UPDATE catalog.players SET hidden = $2, display_name_override = $3 WHERE id = $1 RETURNING name',
    [playerId, hidden, override],
  );
  if (!rows[0]) throw new CatalogError('NOT_FOUND');
  return rows[0].name;
}
/** Hides a player: out of future pools, shown as "Player <id>" everywhere. Returns the real name. */
export const hidePlayer = (db: SqlClient, playerId: number) =>
  setPlayer(db, playerId, true, `Player ${playerId}`);
/** Shows a player under another name (a correction); the pool place is kept. */
export const renamePlayer = (db: SqlClient, playerId: number, name: string) =>
  setPlayer(db, playerId, false, name);
/** Back to the real name and the pool. */
export const restorePlayer = (db: SqlClient, playerId: number) =>
  setPlayer(db, playerId, false, null);
