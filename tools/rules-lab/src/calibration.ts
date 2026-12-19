// Game-situation calibration (ROADMAP P4-02; docs/adr/0042): many matches between XIs of real
// 2027-pool players with the approved role ratings, each with 5 Impact substitutes used by the AI
// at the innings break, summed up against the real 2023-2026 totals (data/out/base-rates.json).
import {
  type BaseRates,
  type MatchResult,
  type Player,
  type SituationModel,
  seededRandom,
  simulateMatch,
  type TeamSheet,
} from '@arena/sim-engine';
import type { LabData, LabPlayer } from './data';

const XI: Array<[LabPlayer['role'], number]> = [
  ['BAT', 4],
  ['WK', 1],
  ['AR', 2],
  ['SPIN', 2],
  ['PACE', 2],
];
const SUBS: LabPlayer['role'][] = ['BAT', 'AR', 'PACE', 'SPIN', 'WK'];
const isBowler = (p: LabPlayer) => p.role === 'AR' || p.role === 'PACE' || p.role === 'SPIN';
const asPlayer = (p: LabPlayer): Player => ({
  playerId: p.playerId,
  bat: p.bat,
  bowl: p.bowl,
  isOverseas: p.isOverseas,
});

/** Two sides drawn from the real pool by `seed`: an XI (at most 4 overseas) and 5 substitutes. */
export function drawSides(data: LabData, seed: number): [TeamSheet, TeamSheet] {
  const pool = seededRandom(seed).shuffle(data.players);
  const used = new Set<number>();
  const side = (franchiseId: number): TeamSheet => {
    const xi: LabPlayer[] = [];
    let overseas = 0;
    const take = (role: LabPlayer['role'], into: LabPlayer[], limitOverseas: boolean) => {
      const p = pool.find(
        (x) =>
          x.role === role &&
          !used.has(x.playerId) &&
          (!limitOverseas || !x.isOverseas || overseas < 4),
      );
      if (!p) throw new RangeError(`no ${role} left in the pool`);
      used.add(p.playerId);
      if (limitOverseas && p.isOverseas) overseas++;
      into.push(p);
    };
    for (const [role, n] of XI) for (let i = 0; i < n; i++) take(role, xi, true);
    const subs: LabPlayer[] = [];
    for (const role of SUBS) take(role, subs, false);
    return {
      franchiseId,
      battingOrder: xi.map(asPlayer),
      bowlers: [...xi, ...subs].filter(isBowler).map((p) => p.playerId),
      substitutes: subs.map(asPlayer),
      impact: 'AUTO',
    };
  };
  return [side(1), side(2)];
}

export interface CalibrationReport {
  matches: number;
  first: { runs: number; wickets: number; allOutPct: number };
  second: { runs: number; wickets: number; allOutPct: number };
  real: {
    first: { runs: number; wickets: number; allOutPct: number };
    second: { runs: number; wickets: number; allOutPct: number };
  };
  chaseWinPct: number;
  tiePct: number;
  impactUsedPct: number;
}

export function realTotals(rates: BaseRates): CalibrationReport['real'] {
  const t = (k: 'first_innings' | 'second_innings') => {
    const x = rates.innings_totals[k];
    return {
      runs: x.runs / x.innings,
      wickets: x.wickets / x.innings,
      allOutPct: (100 * x.all_out) / x.innings,
    };
  };
  return { first: t('first_innings'), second: t('second_innings') };
}

export function calibrate(
  data: LabData,
  situation: SituationModel,
  matches: number,
  firstSeed = 1,
): CalibrationReport {
  const ms: MatchResult[] = [];
  for (let i = 0; i < matches; i++) {
    const [home, away] = drawSides(data, firstSeed + i);
    ms.push(simulateMatch({ seed: firstSeed + i, home, away, rates: data.rates, situation }));
  }
  const inn = (k: 0 | 1) => ({
    runs: ms.reduce((s, m) => s + m.innings[k].runs, 0) / matches,
    wickets: ms.reduce((s, m) => s + m.innings[k].wickets, 0) / matches,
    allOutPct: (100 * ms.filter((m) => m.innings[k].wickets === 10).length) / matches,
  });
  return {
    matches,
    first: inn(0),
    second: inn(1),
    real: realTotals(data.rates),
    chaseWinPct:
      (100 *
        ms.filter((m) => m.result.kind === 'WIN' && m.result.winner === m.innings[1].franchiseId)
          .length) /
      matches,
    tiePct: (100 * ms.filter((m) => m.result.kind === 'TIE').length) / matches,
    impactUsedPct: (100 * ms.reduce((s, m) => s + m.impact.length, 0)) / (2 * matches),
  };
}
