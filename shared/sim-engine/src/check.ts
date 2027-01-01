// The engine's own checks on a finished match (ROADMAP P4-02 "done when"): every number the table,
// net run rate and the caps will use must agree with the ball-by-ball record and the laws. Returns
// the problems found (none for a sound match). Tests run it on many seeds.
import type { BallEvent, InningsResult, MatchResult } from './match';

const runsOf = (e: BallEvent) =>
  e.batRuns +
  e.extras.wides +
  e.extras.noballs +
  e.extras.byes +
  e.extras.legbyes -
  (e.penalty ?? 0);

function inningsProblems(
  label: string,
  inn: InningsResult,
  events: BallEvent[],
  maxLegal: number,
  maxWickets: number,
): string[] {
  const p: string[] = [];
  const fair = events.filter((e) => e.kind === 'LEGAL').length;
  if (fair !== inn.legalBalls)
    p.push(`${label}: ${fair} fair balls recorded, ${inn.legalBalls} in the total`);
  if (inn.legalBalls > maxLegal) p.push(`${label}: more than ${maxLegal} fair balls`);
  if (inn.wickets > maxWickets) p.push(`${label}: more than ${maxWickets} wickets`);
  const runs = events.reduce((s, e) => s + runsOf(e), 0);
  if (runs !== inn.runs) p.push(`${label}: ${runs} runs ball by ball, ${inn.runs} in the total`);
  const ext = inn.extras;
  const batRuns = inn.batting.reduce((s, l) => s + l.runs, 0);
  const penalty = inn.penalty ?? 0;
  if (batRuns + ext.wides + ext.noballs + ext.byes + ext.legbyes - penalty !== inn.runs)
    p.push(`${label}: batters' runs and extras do not add up to the total`);
  const outs = inn.batting.filter((l) => l.out).length;
  if (outs !== inn.wickets) p.push(`${label}: ${outs} batters out, ${inn.wickets} wickets`);
  if (inn.batting.length > Math.min(11, inn.wickets + 2))
    p.push(`${label}: ${inn.batting.length} batters for ${inn.wickets} wickets`);
  if (new Set(inn.batting.map((l) => l.playerId)).size !== inn.batting.length)
    p.push(`${label}: a batter came in twice`);
  const faced = inn.batting.reduce((s, l) => s + l.balls, 0);
  if (faced !== inn.legalBalls + ext.noballs) p.push(`${label}: balls faced do not add up`);
  const bowlRuns = inn.bowling.reduce((s, b) => s + b.runs, 0);
  if (bowlRuns !== inn.runs + penalty - ext.byes - ext.legbyes)
    p.push(`${label}: bowlers' runs do not add up`);
  const credited = events.filter((e) => e.wicket?.bowlerCredited).length;
  if (inn.bowling.reduce((s, b) => s + b.wickets, 0) !== credited)
    p.push(`${label}: bowlers' wickets do not add up`);
  for (const b of inn.bowling)
    if (b.legalBalls > Math.max(6, (maxLegal / 120) * 24))
      p.push(`${label}: bowler ${b.playerId} bowled more than his overs`);
  // No bowler bowls two overs in a row.
  const byOver = new Map<number, number>();
  for (const e of events) byOver.set(e.over, e.bowler);
  for (const [over, bowler] of byOver)
    if (byOver.get(over - 1) === bowler)
      p.push(`${label}: bowler ${bowler} bowled overs ${over} and ${over + 1}`);
  const fours = inn.batting.reduce((s, l) => s + l.fours, 0);
  const sixes = inn.batting.reduce((s, l) => s + l.sixes, 0);
  if (
    fours !== events.filter((e) => e.batRuns === 4).length ||
    sixes !== events.filter((e) => e.batRuns === 6).length
  )
    p.push(`${label}: fours or sixes do not match the balls`);
  return p;
}

export function scorecardProblems(m: MatchResult): string[] {
  if (m.result.kind === 'NO_RESULT') return [];
  const p: string[] = [];
  const [one, two] = m.innings;
  const full = (m.overs ?? 20) * 6;
  p.push(
    ...inningsProblems(
      'first innings',
      one,
      m.events.filter((e) => e.innings === 1),
      full,
      10,
    ),
  );
  p.push(
    ...inningsProblems(
      'second innings',
      two,
      m.events.filter((e) => e.innings === 2),
      full,
      10,
    ),
  );
  if (!(one.legalBalls === full || one.wickets === 10)) p.push('first innings ended early');
  const target = one.runs + 1;
  if (!(two.legalBalls === full || two.wickets === 10 || two.runs >= target))
    p.push('second innings ended early');
  if (two.runs > target + 6) p.push('the chase went on after the target');
  const r = m.result;
  if (two.runs >= target) {
    if (r.kind !== 'WIN' || r.winner !== two.franchiseId || r.byWickets !== 10 - two.wickets)
      p.push('the chasing side won, but the result says otherwise');
  } else if (two.runs < one.runs) {
    if (r.kind !== 'WIN' || r.winner !== one.franchiseId || r.byRuns !== one.runs - two.runs)
      p.push('the side batting first won, but the result says otherwise');
  } else {
    if (r.kind !== 'TIE' || m.superOvers.length === 0) p.push('a tie needs a Super Over');
    const last = m.superOvers.at(-1);
    if (last && r.kind === 'TIE') {
      const [a, b] = last.innings;
      const w = b.runs > a.runs ? b.franchiseId : a.franchiseId;
      // Hand cricket: still level after the last Super Over, a coin decides.
      if (r.decidedBy === 'COIN' ? a.runs !== b.runs : a.runs === b.runs || w !== r.winner)
        p.push('the Super Over winner is wrong');
    }
    m.superOvers.forEach((so, i) => {
      const [a, b] = so.innings;
      p.push(
        ...inningsProblems(
          `Super Over ${i + 1}`,
          a,
          so.events.filter((e) => e.innings === 1),
          6,
          2,
        ),
      );
      p.push(
        ...inningsProblems(
          `Super Over ${i + 1} reply`,
          b,
          so.events.filter((e) => e.innings === 2),
          6,
          2,
        ),
      );
      for (const inn of [a, b]) {
        if (inn.batting.length > 3) p.push(`Super Over ${i + 1}: more than 3 batters`);
        if (inn.bowling.length !== 1) p.push(`Super Over ${i + 1}: not one bowler`);
      }
      if (i < m.superOvers.length - 1 && a.runs !== b.runs)
        p.push(`Super Over ${i + 1} was decided but another followed`);
    });
  }
  if (r.kind === 'WIN' && m.superOvers.length > 0)
    p.push('Super Overs in a match decided in 20 overs');
  // The Impact Player: the replaced player takes no part afterwards.
  for (const s of m.impact) {
    let balls = 0; // of that innings
    const after = m.events.filter((e) => {
      if (e.innings !== s.innings) return e.innings > s.innings;
      return s.ball === undefined ? e.over >= s.over : balls++ >= s.ball;
    });
    if (after.some((e) => e.batter === s.out || e.nonStriker === s.out || e.bowler === s.out))
      p.push(`player ${s.out} played after being replaced`);
  }
  if (new Set(m.impact.map((s) => s.franchiseId)).size !== m.impact.length)
    p.push('a side used two Impact Players');
  return p;
}
