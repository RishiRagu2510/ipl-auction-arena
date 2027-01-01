// What the score strip says (docs/adr/0103). Pure; tested in test/timed.test.ts.
import {
  type Side,
  TIMED,
  type TimedBall,
  type TimedState,
  timedCard,
} from '@arena/cricket-physics';
import { ballMark, chase } from './words';

export interface Board {
  batting: Side;
  runs: number;
  wickets: number;
  /** "1.5" of 2. */
  overs: string;
  of: number;
  /** Over the middle: the run rate, or what is needed. */
  tab: string;
  men: { id: number; runs: number; balls: number; strike: boolean }[];
  bowler: { id: number; wickets: number; runs: number; overs: string } | null;
  /** This over. */
  balls: string[];
}

const oversOf = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

/** `last`: the ball still being shown; its innings stays on the strip until the next one begins. */
export function boardOf(s: TimedState, last: TimedBall | null, bowler: number | null): Board {
  const no = last?.innings ?? s.next?.innings ?? (s.innings.length as 1 | 2);
  const now = s.innings[no - 1] ?? { batting: 'YOU' as const, runs: 0, wickets: 0, balls: 0 };
  const log = s.log.filter((b) => b.innings === no);
  const card = timedCard(s.log, no);
  const n = s.next?.innings === no ? s.next : null;
  const man = (id: number | undefined, strike: boolean) => {
    if (id === undefined) return [];
    const x = card.bat.get(id);
    return [{ id, runs: x?.runs ?? 0, balls: x?.balls ?? 0, strike }];
  };
  const who = last?.bowler ?? (n ? bowler : null) ?? null;
  const w = who === null ? undefined : card.bowl.get(who);
  const over = last?.over ?? n?.over ?? 0;
  return {
    batting: now.batting,
    runs: now.runs,
    wickets: now.wickets,
    overs: oversOf(now.balls),
    of: TIMED.overs,
    tab:
      (no === 2 ? chase(s) : null) ??
      `Run rate ${(now.balls ? (now.runs * 6) / now.balls : 0).toFixed(2)}`,
    men: n ? [...man(n.striker, true), ...man(n.partner, false)] : man(last?.batter, true),
    bowler:
      who === null
        ? null
        : { id: who, wickets: w?.wickets ?? 0, runs: w?.runs ?? 0, overs: oversOf(w?.balls ?? 0) },
    balls: log.filter((b) => b.over === over).map(ballMark),
  };
}
