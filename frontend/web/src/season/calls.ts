// The tactical match center's choices (P4-05; docs/adr/0045): what the owner picked in the call
// window, turned into the call the server takes. Anything left to the AI is left out of the call.
import type { CallRequest, LiveView } from '@arena/contracts';

export type ImpactChoice = 'AI' | 'HOLD' | { in: number; out: number };
export interface Choice {
  intent: 'DEFEND' | 'NORMAL' | 'ATTACK';
  /** null: the AI's choice. */
  bowler: number | null;
  impact: ImpactChoice;
}

export const defaultChoice = (): Choice => ({ intent: 'NORMAL', bowler: null, impact: 'AI' });

/** The innings break (before the chase's first over) is where the AI would make its swap. */
export const isBreak = (v: LiveView) => v.window?.innings === 2 && v.window.over === 0;

export function callOf(v: LiveView, c: Choice): CallRequest | null {
  const w = v.window;
  const me = v.me;
  if (!w || !me) return null;
  return {
    innings: w.innings,
    over: w.over,
    ...(me.role === 'BAT' && c.intent !== 'NORMAL' ? { intent: c.intent } : {}),
    ...(me.role === 'BOWL' && c.bowler !== null ? { bowler: c.bowler } : {}),
    ...(typeof c.impact === 'object' || (c.impact === 'HOLD' && isBreak(v))
      ? { impact: c.impact }
      : {}),
  };
}

const overs = (balls: number) => `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ''}`;

/** "Mumbai 45/1 (5.0)" for each innings so far. */
export const scoreLines = (v: LiveView, name: (id: number) => string) =>
  v.innings.map((i) => `${name(i.franchiseId)} ${i.runs}/${i.wickets} (${overs(i.balls)})`);

/** "Over 6 of 20", or "Innings break" before the chase. */
export const windowLabel = (v: LiveView) =>
  !v.window
    ? 'Finished'
    : isBreak(v)
      ? 'Innings break, then over 1 of the chase'
      : `${v.window.innings === 1 ? 'First' : 'Second'} innings · over ${v.window.over + 1} of 20`;
