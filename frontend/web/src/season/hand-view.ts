// Pure helpers for the hand cricket card.
import type { HandView, PlayerOfMatch } from '@arena/contracts';

/** What a star's bonus did on the last ball, if one was used. */
export function starLine(b: HandView['lastBall']): string | null {
  if (!b?.dropped && !b?.danger) return null;
  const danger = b.danger ? 'Danger ball! ' : '';
  if (b.dropped)
    return `${danger}Dropped! ${b.dropped.name} stays in: a star’s first out does not count.`;
  return b.text === 'OUT' ? 'Danger ball! Out.' : 'Danger ball! The batter got away with it.';
}

/** The batters still to come with one of them a place earlier (-1) or later (1). */
export function moved(ids: readonly number[], at: number, by: 1 | -1): number[] {
  const out = [...ids];
  const [a, b] = [out[at], out[at + by]];
  if (a === undefined || b === undefined) return out;
  out[at] = b;
  out[at + by] = a;
  return out;
}

/** What the Impact Player box says: used, possible now, or when. */
export function swapNotice(t: NonNullable<HandView['team']>): string {
  const { used, options } = t.impact;
  if (used) return `${used.in.name} came on for ${used.out.name}. One a match.`;
  return options.length
    ? 'You can bring on one substitute now. The player he replaces cannot come back.'
    : 'Once a match: at the start of an over or right after a wicket.';
}

/** "5.3" overs from legal balls. */
export const oversOf = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

/** "MI 45/2 (5.3)" */
export function scoreLine(
  i: { franchiseId: number; runs: number; wickets: number; legalBalls: number },
  name: (id: number) => string,
): string {
  return `${name(i.franchiseId)} ${i.runs}/${i.wickets} (${oversOf(i.legalBalls)})`;
}

/** The five number buttons: which can be pressed, and which is mine for this ball. */
export function pickButtons(v: Pick<HandView, 'next' | 'myPick' | 'myTurn'>) {
  const allowed = new Set(v.next?.allowed ?? []);
  const myRole = plays(v);
  return [1, 2, 3, 4, 6].map((n) => ({
    n,
    enabled: myRole && v.myPick === null && allowed.has(n),
    chosen: v.myPick === n,
    usedUp: myRole && !allowed.has(n),
  }));
}

const plays = (v: Pick<HandView, 'myTurn'>) => v.myTurn === 'BAT' || v.myTurn === 'BOWL';

/** What the card tells me to do now, in plain words. */
export function prompt(v: HandView, name: (id: number) => string): string {
  if (v.status === 'DONE') return 'The match is over.';
  if (v.paused) return 'The matches are paused.';
  if (v.status === 'TOSS_CALL')
    return v.myTurn === 'CALL'
      ? 'Call the toss: heads or tails?'
      : `Waiting for ${name(v.toss.caller)} to call the toss…`;
  if (v.status === 'TOSS_CHOICE')
    return v.myTurn === 'CHOOSE'
      ? 'You won the toss. Bat or bowl first?'
      : `Waiting for ${v.toss.winner ? name(v.toss.winner) : 'the winner'} to choose…`;
  if (
    plays(v) &&
    v.myFranchise !== null &&
    v.computerFor?.includes(v.myFranchise) &&
    v.myPick === null
  )
    return 'You missed 2 balls, so the computer is playing for you. Pick a number to take over.';
  if (v.myTurn === 'BAT')
    return v.myPick !== null
      ? `You picked ${v.myPick}. Waiting for the bowler…`
      : 'Pick 1, 2, 3, 4 or 6 to bat.';
  if (v.myTurn === 'BOWL')
    return v.myPick !== null
      ? `You picked ${v.myPick}. Waiting for the batter…`
      : 'Pick 1, 2, 3, 4 or 6 to bowl.';
  return 'Live hand cricket.';
}

export function tossLine(v: HandView, name: (id: number) => string): string | null {
  if (!v.toss.coin || !v.toss.winner) return null;
  const w = name(v.toss.winner);
  return v.toss.choseTo
    ? `${w} won the toss and chose to ${v.toss.choseTo.toLowerCase()}.`
    : `${w} won the toss.`;
}

/** The live card's bowlers: who bowled the last over, then who bowls this one. */
export function bowlersNow(v: Pick<HandView, 'innings' | 'next'>) {
  const n = v.next;
  if (!n) return [];
  // The server puts the last over's bowler at the end of the innings being played.
  const last = (v.innings[n.innings - 1]?.bowling ?? [])
    .filter((b) => b.playerId !== n.bowler.playerId)
    .at(-1);
  return [
    ...(last && n.over > 0 ? [{ ...last, current: false }] : []),
    { ...n.bowler, current: true },
  ];
}

/** The other owner is away: who the computer plays for, to tell the one still here. */
export function awayLine(v: HandView, name: (id: number) => string): string | null {
  const others = (v.computerFor ?? []).filter((id) => id !== v.myFranchise);
  return others.length ? `The computer is playing for ${others.map(name).join(' and ')}.` : null;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "Need 24 from 18 balls", in the second innings only; a Super Over says so instead. */
export function chaseLine(
  v: Pick<HandView, 'innings' | 'status' | 'overs'>,
  name: (id: number) => string,
): string | null {
  const [first, chase] = v.innings;
  if (v.status !== 'PLAYING' || !first || !chase) return null;
  const balls = (v.overs ?? 20) * 6;
  if (chase.legalBalls >= balls || chase.wickets >= 10) return 'Scores level: Super Over.';
  const need = first.runs + 1 - chase.runs;
  return `${name(chase.franchiseId)} need ${plural(need, 'run')} from ${plural(balls - chase.legalBalls, 'ball')}`;
}

/** "64* (31) and 2/18": his figures in this match. */
export function playerOfMatchLine(p: PlayerOfMatch): string {
  const bat = p.batted ? [`${p.runs}${p.out ? '' : '*'} (${p.balls})`] : [];
  const bowl = p.ballsBowled ? [`${p.wickets}/${p.runsConceded}`] : [];
  return [...bat, ...bowl].join(' and ');
}

/** The sound a ball makes, if any. */
export function ballCue(text: string): 'wicket' | 'four' | 'six' | null {
  return text === 'OUT' ? 'wicket' : text === '4' ? 'four' : text === '6' ? 'six' : null;
}

/** How a finished match ended. */
export function outcomeLine(v: Pick<HandView, 'innings'>, name: (id: number) => string): string {
  const [first, second] = v.innings;
  if (!first || !second) return 'Match complete';
  if (second.runs > first.runs)
    return `${name(second.franchiseId)} won by ${plural(10 - second.wickets, 'wicket')}`;
  if (first.runs > second.runs)
    return `${name(first.franchiseId)} won by ${plural(first.runs - second.runs, 'run')}`;
  return 'Match tied (Super Over)';
}
