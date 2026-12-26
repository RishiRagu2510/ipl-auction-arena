import { describe, expect, it } from 'vitest';
import {
  coinToss,
  type HandBall,
  type HandInput,
  type HandPick,
  handAway,
  handBack,
  handPick,
  playHand,
  scorecardProblems,
} from '../src/index';
import { realTeams } from './real-data';

const [home, away] = realTeams();
const HOME = home.franchiseId;
const AWAY = away.franchiseId;
const base = (balls: HandBall[], over: Partial<HandInput> = {}): HandInput => ({
  seed: 7,
  home,
  away,
  toss: { winner: HOME, choseTo: 'BAT' },
  balls,
  ...over,
});

function fill(
  input: HandInput,
  choose: (n: number, a: { bat: HandPick[]; bowl: HandPick[] }) => HandBall,
) {
  const balls = [...input.balls];
  for (let n = 0; n < 600; n++) {
    const s = playHand({ ...input, balls });
    if (s.done) return s;
    const next = s.next;
    if (!next) break;
    balls.push(choose(n, { bat: next.batAllowed, bowl: next.bowlAllowed }));
  }
  throw new Error('the match did not finish');
}

describe('hand cricket', () => {
  it('different numbers score; same number is out except on a free hit', () => {
    const s1 = playHand(base([{ bat: 4, bowl: 2 }]));
    expect(s1.innings[0]?.runs).toBe(4);
    expect(s1.innings[0]?.wickets).toBe(0);

    const s2 = playHand(base([{ bat: 3, bowl: 3 }]));
    expect(s2.innings[0]?.wickets).toBe(1);

    // No-ball -> free hit -> same number scores instead of out
    const s3 = playHand(
      base([
        { bat: 2, bowl: null },
        { bat: 6, bowl: 6 },
      ]),
    );
    expect(s3.innings[0]?.runs).toBe(9);
    expect(s3.innings[0]?.wickets).toBe(0);
  });

  it('batter miss deducts 5 (floor 0) and counts the ball', () => {
    const s = playHand(
      base([
        { bat: 2, bowl: 1 },
        { bat: null, bowl: 4 },
      ]),
    );
    expect(s.innings[0]?.runs).toBe(0);
    expect(s.innings[0]?.legalBalls).toBe(2);
  });

  it('4 and 6 can each be used at most twice per over per owner', () => {
    const s = playHand(
      base([
        { bat: 4, bowl: 1 },
        { bat: 4, bowl: 2 },
        { bat: 6, bowl: 1 },
        { bat: 6, bowl: 2 },
      ]),
    );
    expect(s.next?.batAllowed).toEqual([1, 2, 3]);
    expect(s.next?.bowlAllowed).toEqual([1, 2, 3, 4, 6]);
  });

  it('completes a full match with sound scorecard', () => {
    const r = fill(base([]), (n, a) => ({
      bat: handPick(11, 2 * n, a.bat),
      bowl: handPick(11, 2 * n + 1, a.bowl),
    }));
    expect(r.done).toBe(true);
    expect(r.result).toBeDefined();
    if (r.result) expect(scorecardProblems(r.result)).toEqual([]);
  });

  it('tied match after 3 Super Overs is decided by coin toss', () => {
    const same = (_n: number, a: { bat: HandPick[]; bowl: HandPick[] }): HandBall => {
      const x = a.bat.find((v) => a.bowl.includes(v)) ?? 1;
      return { bat: x, bowl: x };
    };
    const r = fill(base([]), same);
    expect(r.done).toBe(true);
    expect(r.result?.result.kind).toBe('TIE');
    if (r.result?.result.kind === 'TIE') {
      expect(r.result.result.decidedBy).toBe('COIN');
    }
    expect(coinToss(7)).toMatch(/HEADS|TAILS/);
  });

  it('every finished match passes the scorecard checks: missed balls, penalties, Super Overs', () => {
    let penalties = 0;
    let superOvers = 0;
    for (let seed = 1; seed <= 400; seed++) {
      let streak = 0;
      const s = fill(base([], { seed }), (n, a) => {
        const bat = handPick(seed, n * 2, a.bat);
        const bowl = handPick(seed, n * 2 + 1, a.bowl);
        const missBowl = streak < 2 && (seed * 7 + n) % 19 === 0;
        streak = missBowl ? streak + 1 : 0;
        return { bat: (seed + n) % 9 === 0 ? null : bat, bowl: missBowl ? null : bowl };
      });
      const m = s.result;
      if (!m) throw new Error('no result');
      expect(scorecardProblems(m)).toEqual([]);
      if (m.innings.some((i) => i.penalty)) penalties++;
      if (m.superOvers.length) superOvers++;
    }
    expect(penalties).toBeGreaterThan(0);
    expect(superOvers).toBeGreaterThan(0);
  });
});

describe('an owner who stops answering', () => {
  const played: HandBall = { bat: 1, bowl: 2 };
  const missed = (...ids: number[]): HandBall => ({ bat: null, bowl: 2, missed: ids });

  it('is away after two missed balls in a row, and back with the next one he plays', () => {
    expect(handAway([], HOME)).toBe(false);
    expect(handAway([played, missed(HOME)], HOME)).toBe(false);
    expect(handAway([missed(HOME), played], HOME)).toBe(false);
    expect(handAway([missed(HOME), missed(HOME)], HOME)).toBe(true);
    expect(handAway([missed(HOME), missed(HOME)], AWAY)).toBe(false);
    expect(handAway([missed(HOME), missed(HOME), played], HOME)).toBe(false);
  });

  it('coming back changes no ball, and nothing for the other owner', () => {
    const balls = [missed(HOME, AWAY), missed(HOME, AWAY)];
    const back = handBack(balls, HOME);
    expect(handAway(back, HOME)).toBe(false);
    expect(handAway(back, AWAY)).toBe(true);
    expect(playHand(base(back)).innings).toEqual(playHand(base(balls)).innings);
  });
});

describe('a quick match (docs/adr/0072)', () => {
  it('5 overs a side, and nobody bowls more than one', () => {
    const s = fill(base([], { overs: 5, seed: 11 }), (n, a) => ({
      bat: handPick(3, n * 2, a.bat),
      bowl: handPick(3, n * 2 + 1, a.bowl),
    }));
    const long = fill(base([], { overs: 5 }), () => ({ bat: 1, bowl: 2 }));
    for (const inn of [...(s.result?.innings ?? []), ...(long.result?.innings ?? [])]) {
      expect(inn.legalBalls).toBeLessThanOrEqual(30);
      for (const b of inn.bowling) expect(b.legalBalls).toBeLessThanOrEqual(6);
    }
    expect(long.innings[0]?.legalBalls).toBe(30);
    expect(long.innings[0]?.runs).toBe(30);
  });
});
