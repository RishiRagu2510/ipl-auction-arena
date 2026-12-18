// Reading the owner's data files (README section 10): plain CSV with a header row, no quoting.
// Each row is checked; errors name the file's line number. Shared by the seed and the admin import.
import { PlayerSummary } from '@arena/contracts';

export const PLAYER_COLUMNS = [
  'player_id',
  'player_name',
  'country',
  'is_overseas',
  'is_capped',
  'role',
  'bowling_style',
  'batting_hand',
  'current_ipl_team',
  'in_2027_pool',
  'auction_set',
  'set_code',
  'base_price_lakh',
] as const;
export const TEAM_COLUMNS = [
  'franchise_id',
  'team_name',
  'short_code',
  'primary_colour',
  'secondary_colour',
] as const;

export interface PlayerRow {
  playerId: number;
  name: string;
  country: string;
  isOverseas: boolean;
  isCapped: boolean;
  role: 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN';
  bowlingStyle: 'PACE' | 'SPIN' | null;
  battingHand: 'L' | 'R';
  currentIplTeam: string | null;
  in2027Pool: boolean;
  auctionSet: number;
  setCode: string;
  basePrice: number;
}
export interface TeamRow {
  id: number;
  teamName: string;
  shortCode: string;
  primary: string | null;
  secondary: string | null;
}
export interface Parsed<T> {
  rows: T[];
  errors: { line: number; message: string }[];
}

function table(text: string, columns: readonly string[]) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  while (lines.length && lines[lines.length - 1]?.trim() === '') lines.pop();
  const header = (lines[0] ?? '').split(',').map((h) => h.trim());
  const errors: { line: number; message: string }[] = [];
  if (header.join(',') !== columns.join(','))
    errors.push({ line: 1, message: `The header must be: ${columns.join(',')}` });
  const rows: { line: number; cells: Record<string, string> }[] = [];
  if (errors.length) return { rows, errors };
  for (const [i, l] of lines.slice(1).entries()) {
    const line = i + 2;
    const c = l.split(',');
    if (l.includes('"')) errors.push({ line, message: 'Quotes are not supported.' });
    else if (c.length !== columns.length)
      errors.push({ line, message: `Expected ${columns.length} columns, found ${c.length}.` });
    else
      rows.push({
        line,
        cells: Object.fromEntries(columns.map((k, j) => [k, (c[j] ?? '').trim()])),
      });
  }
  return { rows, errors };
}

const yn = (v: string | undefined) => (v === 'Y' ? true : v === 'N' ? false : null);

export function parsePlayers(text: string): Parsed<PlayerRow> {
  const t = table(text, PLAYER_COLUMNS);
  const rows: PlayerRow[] = [];
  const errors = [...t.errors];
  const seen = new Set<number>();
  for (const { line, cells: r } of t.rows) {
    const flags = {
      is_overseas: yn(r.is_overseas),
      is_capped: yn(r.is_capped),
      in_2027_pool: yn(r.in_2027_pool),
    };
    const bad = Object.entries(flags).find(([, v]) => v === null);
    if (bad) {
      errors.push({ line, message: `${bad[0]} must be Y or N.` });
      continue;
    }
    const summary = PlayerSummary.safeParse({
      playerId: Number(r.player_id),
      name: r.player_name,
      role: r.role,
      country: r.country,
      isOverseas: flags.is_overseas,
      isCapped: flags.is_capped,
      basePrice: Number(r.base_price_lakh),
      auctionSet: Number(r.auction_set),
      setCode: r.set_code,
    });
    if (!summary.success) {
      const issue = summary.error.issues[0];
      errors.push({ line, message: `${issue?.path.join('.') || 'row'}: ${issue?.message}` });
      continue;
    }
    const s = summary.data;
    const style = r.bowling_style || null;
    if (style !== null && style !== 'PACE' && style !== 'SPIN') {
      errors.push({ line, message: 'bowling_style must be PACE, SPIN or blank.' });
      continue;
    }
    if ((s.role === 'PACE' || s.role === 'SPIN') && style !== s.role) {
      errors.push({ line, message: `A ${s.role} bowler needs bowling_style ${s.role}.` });
      continue;
    }
    if (s.role === 'AR' && style === null) {
      errors.push({ line, message: 'An all-rounder needs a bowling_style.' });
      continue;
    }
    if (r.batting_hand !== 'L' && r.batting_hand !== 'R') {
      errors.push({ line, message: 'batting_hand must be L or R.' });
      continue;
    }
    if (seen.has(s.playerId)) {
      errors.push({ line, message: `player_id ${s.playerId} appears twice.` });
      continue;
    }
    seen.add(s.playerId);
    rows.push({
      playerId: s.playerId,
      name: s.name,
      country: s.country,
      isOverseas: s.isOverseas,
      isCapped: s.isCapped,
      role: s.role,
      bowlingStyle: style,
      battingHand: r.batting_hand,
      currentIplTeam: r.current_ipl_team || null,
      in2027Pool: flags.in_2027_pool as boolean,
      auctionSet: s.auctionSet,
      setCode: s.setCode,
      basePrice: s.basePrice,
    });
  }
  return { rows, errors: errors.sort((a, b) => a.line - b.line) };
}

export function parseTeams(text: string): Parsed<TeamRow> {
  const t = table(text, TEAM_COLUMNS);
  const rows: TeamRow[] = [];
  const errors = [...t.errors];
  for (const { line, cells: r } of t.rows) {
    const id = Number(r.franchise_id);
    if (!Number.isInteger(id) || id < 1 || id > 10) {
      errors.push({ line, message: 'franchise_id must be 1 to 10.' });
      continue;
    }
    const colour = (v: string | undefined) => (v ? v.toUpperCase() : null);
    const [primary, secondary] = [colour(r.primary_colour), colour(r.secondary_colour)];
    if ([primary, secondary].some((c) => c !== null && !/^#[0-9A-F]{6}$/.test(c))) {
      errors.push({ line, message: 'Colours must look like #RRGGBB.' });
      continue;
    }
    if (!r.team_name || !r.short_code) {
      errors.push({ line, message: 'team_name and short_code are needed.' });
      continue;
    }
    rows.push({ id, teamName: r.team_name, shortCode: r.short_code, primary, secondary });
  }
  if (!t.errors.length && (rows.length !== 10 || new Set(rows.map((r) => r.id)).size !== 10))
    errors.push({ line: 1, message: 'teams.csv must list the ten franchises 1 to 10, once each.' });
  return { rows, errors: errors.sort((a, b) => a.line - b.line) };
}
