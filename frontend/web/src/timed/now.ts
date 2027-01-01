// The match as the screen needs it, for a game against the computer for fun (docs/adr/0086) and for one of the season
// (docs/adr/0110), which may go to Super Overs. Pure; tested in test/timed.test.ts.
import {
  type Level,
  playTimed,
  playTimedMatch,
  type Side,
  type Surface,
  TIMED,
  type TimedBall,
  type TimedInput,
  type TimedRules,
  type TimedState,
  type TimedTeams,
} from '@arena/cricket-physics';

export interface Now extends TimedState {
  /** 0: the match; 1 to 3: that Super Over. */
  part: number;
  /** The match without its Super Overs. */
  main: TimedState;
  last: TimedBall | null;
  /** Who won, once it is over. */
  winner: Side | 'TIE' | null;
  /** Still level after three Super Overs. */
  coin: boolean;
}
export interface Setting {
  seed: number;
  first: Side;
  level: Level;
  teams: TimedTeams | undefined;
  surface: Surface;
  /** One of the season: its length, and that it must have a winner. */
  rules?: TimedRules | undefined;
}

export function nowOf(x: Setting, inputs: readonly TimedInput[]): Now {
  if (!x.rules || !x.teams) {
    const s = playTimed(x.seed, x.first, inputs, x.level, x.teams, x.surface, {
      ...TIMED,
      noBalls: true,
    });
    return {
      ...s,
      part: 0,
      main: s,
      last: s.log.at(-1) ?? null,
      winner: s.result,
      coin: false,
    };
  }
  const m = playTimedMatch({
    seed: x.seed,
    batsFirst: x.first,
    inputs,
    level: x.level,
    teams: x.teams,
    surface: x.surface,
    rules: x.rules,
  });
  return {
    ...m.now,
    part: m.parts.length - 1,
    main: m.parts[0] as TimedState,
    last: m.last,
    winner: m.winner,
    coin: m.coin,
  };
}

/** Whole numbers only, as the server takes them and the rules use them. */
export function tidy(x: TimedInput): TimedInput {
  const r = Math.round;
  const { bat, bowl } = x;
  return {
    ...x,
    ...(bat && bat !== 'COMPUTER'
      ? {
          bat: {
            ...bat,
            deltaMs: r(bat.deltaMs),
            ...(bat.aim === undefined ? {} : { aim: r(bat.aim) }),
          },
        }
      : {}),
    ...(bowl && bowl !== 'COMPUTER'
      ? {
          bowl: {
            ...bowl,
            ...(bowl.at ? { at: { x: r(bowl.at.x), len: r(bowl.at.len) } } : {}),
            ...(bowl.field
              ? { field: bowl.field.map((f) => ({ aim: r(f.aim), far: r(f.far) })) }
              : {}),
          },
        }
      : {}),
  };
}
