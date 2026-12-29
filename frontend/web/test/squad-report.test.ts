// The squad's facts after the auction, and a match in a few characters (docs/adr/0077). Real players
// from players.csv; the prices are made for the sums.
import { readFileSync } from 'node:fs';
import type { Role, SquadsResponse } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { formText } from '../src/season/form';
import { squadReport } from '../src/season/squad-report';

const real = readFileSync(new URL('../../../data/input/players.csv', import.meta.url), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(','));
type Player = SquadsResponse['franchises'][number]['players'][number];
let at = 0;
const player = (role: Role, price: number, o: Partial<Player> = {}): Player => {
  const c = real[at++] as string[];
  return {
    playerId: Number(c[0]),
    name: c[1] as string,
    role,
    isOverseas: false,
    price,
    source: 'AUCTION',
    ...o,
  };
};
const team = (franchiseId: number, players: Player[]) => ({ franchiseId, players });

describe('the squad report', () => {
  const cheap = player('BAT', 200);
  const dear = player('WK', 900);
  const kept = player('BAT', 100, { source: 'RETAINED' });
  const others = [600, 800, 1000].map((x) => player('BAT', x));
  const teams = [team(1, [cheap, dear, kept]), team(2, others)];
  const base = new Map([cheap, dear, kept, ...others].map((p) => [p.playerId, 200]));

  it('counts, ranks the spending and names the dearest player', () => {
    const r = squadReport(teams, 1, base);
    expect([r?.size, r?.spent, r?.spentRank, r?.dearest?.name]).toEqual([3, 1200, 2, dear.name]);
    expect(r?.roles[0]).toEqual({ role: 'BAT', count: 2, averageTenths: 25 });
    expect(r?.gaps).toContain('Only 1 keeper');
    expect(r?.gaps).toContain('No specialist spinner');
  });
  it('compares a buy only with others bought, of his role and base price, three at least', () => {
    expect(squadReport(teams, 1, base)?.bargain).toEqual({
      player: cheap,
      average: 800,
      others: 3,
    });
    const elsewhere = new Map(base).set(others[0]?.playerId ?? 0, 100);
    expect(squadReport(teams, 1, elsewhere)?.bargain).toBeNull();
  });
  it('is nothing before the squad has a player', () => {
    expect(squadReport([team(1, [])], 1, base)).toBeNull();
  });
});

describe('a match in a few characters', () => {
  const m = {
    batted: true,
    runs: 45,
    balls: 30,
    out: false,
    ballsBowled: 24,
    runsConceded: 22,
    wickets: 3,
  };
  it('shows each role its own work', () => {
    expect(formText(m, 'BAT')).toBe('45*');
    expect(formText(m, 'PACE')).toBe('3/22');
    expect(formText({ ...m, out: true }, 'AR')).toBe('45 and 3/22');
    expect(formText({ ...m, ballsBowled: 0 }, 'SPIN')).toBe('45*');
    expect(formText({ ...m, batted: false, ballsBowled: 0 }, 'WK')).toBe('did not bat or bowl');
  });
});
