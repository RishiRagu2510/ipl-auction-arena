import { describe, expect, it } from 'vitest';
import { playoffRace, seededRandom } from '../src/index';

type M = { home: number; away: number };
const teams = [1, 2, 3, 4, 5];
const pairs: M[] = teams.flatMap((a, i) => teams.slice(i + 1).map((b) => ({ home: a, away: b })));
const table = (played: (M & { winner: number })[]) =>
  teams.map((franchiseId) => {
    const won = played.filter((m) => m.winner === franchiseId).length;
    return { franchiseId, won, points: won * 2 };
  });

/** Every possible end of the season, tried one by one: the slow but plain way. */
function brute(rows: ReturnType<typeof table>, left: M[], me: number) {
  const mine = left.filter((m) => m.home === me || m.away === me).length;
  const sure = new Array(mine + 1).fill(true);
  const chance = new Array(mine + 1).fill(false);
  for (let bits = 0; bits < 2 ** left.length; bits++) {
    const won = new Map(rows.map((r) => [r.franchiseId, r.won]));
    let w = 0;
    left.forEach((m, i) => {
      const winner = bits & (1 << i) ? m.home : m.away;
      won.set(winner, (won.get(winner) ?? 0) + 1);
      if (winner === me) w++;
    });
    const my = won.get(me) as number;
    const rivals = teams.filter((t) => t !== me).map((t) => won.get(t) as number);
    if (rivals.filter((x) => x >= my).length >= 2) sure[w] = false;
    if (rivals.filter((x) => x > my).length <= 1) chance[w] = true;
  }
  const need = sure.indexOf(true);
  const least = chance.indexOf(true);
  return {
    franchiseId: me,
    status: need === 0 ? 'THROUGH' : least < 0 ? 'OUT' : 'RACE',
    left: mine,
    winsNeeded: least < 0 || need < 0 ? null : need,
    canLose: least < 0 ? 0 : mine - least,
  };
}

describe('playoffRace (docs/adr/0075)', () => {
  it('agrees with trying every possible end, at every point of 60 seeded seasons', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = seededRandom(seed);
      const order = r.shuffle([...pairs]);
      const played: (M & { winner: number })[] = [];
      for (let n = 0; n <= order.length; n++) {
        const left = order.slice(n);
        const rows = table(played);
        expect(playoffRace(rows, left)).toEqual(teams.map((t) => brute(rows, left, t)));
        const m = order[n];
        if (m) played.push({ ...m, winner: r.shuffle([m.home, m.away])[0] as number });
      }
    }
  }, 60_000);
  it('is quick with two meetings per pair, and starts open for everyone', () => {
    const rows = playoffRace(table([]), [...pairs, ...pairs]);
    expect(rows.every((x) => x.status === 'RACE' && x.left === 8)).toBe(true);
  }, 5_000);
  it('counts a point from a match without a result', () => {
    const rows = [
      { franchiseId: 1, points: 4, won: 2 },
      { franchiseId: 2, points: 4, won: 2 },
      { franchiseId: 3, points: 3, won: 1 },
      { franchiseId: 4, points: 1, won: 0 },
      { franchiseId: 5, points: 0, won: 0 },
    ];
    expect(playoffRace(rows, []).map((x) => x.status)).toEqual([
      'THROUGH',
      'THROUGH',
      'OUT',
      'OUT',
      'OUT',
    ]);
  });
});
