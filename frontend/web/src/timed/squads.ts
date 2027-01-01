// The two auction squads as the timing match needs them (docs/adr/0098). Pure; tested in test/timed.test.ts.
import type { FranchisesResponse, SquadsResponse, TimedView } from '@arena/contracts';
import {
  type BowlStyle,
  isLefty,
  styleOf,
  type TimedPlayer,
  type TimedTeam,
  type TimedTeams,
} from '@arena/cricket-physics';
import { starsOf } from '@arena/rules';

type Squad = SquadsResponse['franchises'][number]['players'];
type Franchise = FranchisesResponse['franchises'][number];
export type Person = Pick<Squad[number], 'playerId' | 'name' | 'role'> & {
  star: boolean;
  style?: BowlStyle | undefined;
};
type Priced = Person & { price: number };

export interface Colours {
  shirt: string;
  trim: string;
  trousers: string;
}
export interface TimedSide {
  name: string;
  code: string;
  colours: Colours | null;
  /** Of a match of the season: who goes out for the toss. */
  captain?: number;
}
export interface Meeting {
  teams: TimedTeams;
  people: Map<number, Person>;
  you: TimedSide;
  them: TimedSide;
}

const dearest = (a: Priced, b: Priced) => b.price - a.price || a.playerId - b.playerId;
const lean = (p: Person): TimedPlayer => ({
  id: p.playerId,
  role: p.role,
  star: p.star,
  ...(p.style ? { style: p.style } : {}),
  ...(isLefty(p.name) ? { lefty: true } : {}),
});

/** The dearest bat first: batters and keepers, then all-rounders. The dearest five who bowl may bowl. */
export function sideOf(squad: readonly Priced[]): TimedTeam | null {
  const bats = (p: Person) => (p.role === 'BAT' || p.role === 'WK' ? 0 : p.role === 'AR' ? 1 : 2);
  const bat = [...squad].sort((a, b) => bats(a) - bats(b) || dearest(a, b)).slice(0, 4);
  const bowl = squad
    .filter((p) => p.role === 'PACE' || p.role === 'SPIN' || p.role === 'AR')
    .sort(dearest)
    .slice(0, 5);
  return bat.length === 4 && bowl.length >= 2 ? { bat: bat.map(lean), bowl: bowl.map(lean) } : null;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const apart = (a: string, b: string) => {
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(...x.map((v, i) => v - (y[i] ?? 0)));
};
const darker = (hex: string) =>
  `#${rgb(hex)
    .map((v) =>
      Math.round(v * 0.45)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** A team's shirt; `against`: a shirt it must not be mistaken for. */
export function kitOf(f: Franchise | undefined, against?: string): Colours | null {
  if (!f?.primaryColour) return null;
  const second = f.secondaryColour ?? '#F1F3F7';
  const near = against !== undefined && apart(f.primaryColour, against) < 110;
  // Too much alike: the other way round, and if that does not help either, white.
  const [shirt, trim] = !near
    ? [f.primaryColour, second]
    : apart(second, against) >= 110
      ? [second, f.primaryColour]
      : ['#F1F3F7', f.primaryColour];
  return { shirt, trim: apart(shirt, trim) < 60 ? '#F1F3F7' : trim, trousers: darker(shirt) };
}

/** The two sides of a season's match as the server sends them, mine first (docs/adr/0110). */
export function meetingOf(
  v: Pick<TimedView, 'sides'>,
  franchises: readonly Franchise[],
  you: number,
): Meeting | null {
  const [mine, theirs] = [
    v.sides.find((s) => s.franchiseId === you),
    v.sides.find((s) => s.franchiseId !== you),
  ];
  if (!mine || !theirs) return null;
  const people = new Map<number, Person>();
  const team = (s: TimedView['sides'][number]): TimedTeam => {
    for (const p of [...s.bat, ...(s.subs ?? [])]) people.set(p.id, { ...p, playerId: p.id });
    return {
      bat: s.bat as TimedPlayer[],
      bowl: s.bowl as TimedPlayer[],
      ...(s.subs?.length ? { subs: s.subs as TimedPlayer[] } : {}),
    };
  };
  const [a, b] = [mine, theirs].map((s) => franchises.find((f) => f.franchiseId === s.franchiseId));
  const colours = kitOf(a);
  const side = (
    f: Franchise | undefined,
    kit: Colours | null,
    other: string,
    captain: number | undefined,
  ): TimedSide => ({
    name: f?.name ?? other,
    code: f?.shortCode ?? '',
    colours: kit,
    ...(captain === undefined ? {} : { captain }),
  });
  return {
    teams: { YOU: team(mine), COMPUTER: team(theirs) },
    people,
    you: side(a, colours, 'You', mine.captain),
    them: side(b, kitOf(b, colours?.shirt), 'Computer', theirs.captain),
  };
}

export function meet(
  squads: SquadsResponse,
  franchises: readonly Franchise[],
  you: number,
  them: number,
): Meeting | null {
  const people = new Map<number, Person>();
  const side = (id: number) => {
    const squad = squads.franchises.find((f) => f.franchiseId === id)?.players ?? [];
    const stars = new Set(
      starsOf(squad.map((p) => ({ playerId: p.playerId, role: p.role, lastPrice: p.price }))).map(
        (s) => s.playerId,
      ),
    );
    const all = squad.map((p) => ({
      ...p,
      star: stars.has(p.playerId),
      style: styleOf(p.name, p.role),
    }));
    for (const p of all) people.set(p.playerId, p);
    return sideOf(all);
  };
  const [mine, theirs] = [side(you), side(them)];
  if (!mine || !theirs) return null;
  const [a, b] = [you, them].map((id) => franchises.find((f) => f.franchiseId === id));
  const colours = kitOf(a);
  return {
    teams: { YOU: mine, COMPUTER: theirs },
    people,
    you: { name: a?.name ?? 'You', code: a?.shortCode ?? '', colours },
    them: {
      name: b?.name ?? 'Computer',
      code: b?.shortCode ?? '',
      colours: kitOf(b, colours?.shirt),
    },
  };
}

/**
 * A build for the figure, how tall and how broad: the game's own, so that eleven men are not one man eleven
 * times. Pace bowlers a little taller; nobody's real height.
 */
export const buildOf = (p: { playerId: number; role: string }): readonly [number, number] => {
  const n = (p.playerId * 37) % 7;
  const m = (p.playerId * 53) % 5;
  return [1 + (n - 3) * 0.007 + (p.role === 'PACE' ? 0.015 : 0), 0.97 + m * 0.025];
};

/** The last word of a name, for the back of a shirt and the score. */
export const surname = (name: string) => name.trim().split(/\s+/).at(-1) ?? name;
