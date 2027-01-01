// What the score strip says (docs/adr/0103). Pure; tested in test/timed.test.ts.
import { type Side, type TimedBall, type TimedState, timedCard } from '@arena/cricket-physics';
import type { BoardMatch, BoardSide } from '../season/match-board';
import type { Meeting } from './squads';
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
    of: s.rules.overs,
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

/** How a batter was out, as on a scorecard. */
function howOut(b: TimedBall, bowler: string): string {
  if (b.out === 'RUN_OUT') return 'run out';
  if (b.out === 'LBW') return `lbw b ${bowler}`;
  if (b.out === 'CAUGHT') return b.own ? `c & b ${bowler}` : `c b ${bowler}`;
  return `b ${bowler}`;
}

/** The whole match for the scorecard (docs/adr/0111): `s` without its Super Overs. */
export function matchBoard(
  s: TimedState,
  meeting: Meeting,
  words: { title: string; result: string },
): BoardMatch {
  const last = (id: number) => meeting.people.get(id)?.name ?? '';
  const sideOf = (no: 1 | 2): BoardSide => {
    const inn = s.innings[no - 1];
    const batting = inn?.batting ?? (s.innings[0]?.batting === 'YOU' ? 'COMPUTER' : 'YOU');
    const team = batting === 'YOU' ? meeting.you : meeting.them;
    const mine = timedCard(s.log, no);
    const theirs = timedCard(s.log, no === 1 ? 2 : 1);
    const balls = s.log.filter((b) => b.innings === no);
    const star = (id: number) => (meeting.people.get(id)?.star ? { star: true } : {});
    return {
      name: team.name,
      code: team.code,
      colour: team.colours?.shirt ?? '#1f8a8a',
      runs: inn?.runs ?? 0,
      wickets: inn?.wickets ?? 0,
      balls: inn?.balls ?? 0,
      extras: balls.filter((b) => b.wide || b.noball).length,
      batting: [...mine.bat].map(([id, x]) => {
        const end = balls.find((b) => b.out && b.batter === id);
        return {
          id,
          name: last(id),
          ...star(id),
          runs: x.runs,
          balls: x.balls,
          fours: x.fours,
          sixes: x.sixes,
          out: end
            ? howOut(
                end,
                last(end.bowler ?? 0)
                  .split(' ')
                  .at(-1) ?? '',
              )
            : null,
        };
      }),
      didNotBat: (s.teams ?? meeting.teams)[batting].bat
        .filter((p) => !mine.bat.has(p.id))
        .map((p) => last(p.id)),
      bowling: [...theirs.bowl].map(([id, x]) => ({
        id,
        name: last(id),
        ...star(id),
        balls: x.balls,
        runs: x.runs,
        wickets: x.wickets,
      })),
    };
  };
  return { ...words, sides: [sideOf(1), sideOf(2)], overs: s.rules.overs };
}
