// League-wide base rates (data/out/base-rates.json, schema 2; docs/adr/0007) and the integer
// weight tables the simulator draws from. The file is passed in: this package does no I/O.

export type PhaseName = 'powerplay' | 'middle' | 'death';

export interface PhaseCounts {
  deliveries: number;
  legal_balls: number;
  runs_total: number;
  wides: number;
  wide_runs: number;
  noballs: number;
  wickets_on_legal_balls: Record<string, number>;
  legal_ball_outcomes: Record<string, number>;
  noball_bat_runs: Record<string, number>;
}

export interface BaseRates {
  schema_version: number;
  phases: Array<{ name: PhaseName; first_over: number; last_over: number }>;
  counts_by_phase: Record<PhaseName, PhaseCounts>;
  innings_totals: Record<
    'first_innings' | 'second_innings',
    { innings: number; runs: number; wickets: number; all_out: number }
  >;
}

export interface Weighted<T> {
  value: T;
  weight: number;
}

export interface PhaseTable {
  /** LEGAL, WIDE or NOBALL. */
  deliveryKind: Array<Weighted<'LEGAL' | 'WIDE' | 'NOBALL'>>;
  /** Outcome keys of a fair ball: "wicket", "bat_n", "byes_n", "legbyes_n". */
  legalOutcomes: Array<Weighted<string>>;
  /** Extra runs on a wide beyond the 1 for the wide: 0 or 4, weighted to match the real wide runs. */
  wideExtra: Array<Weighted<number>>;
  noballBatRuns: Array<Weighted<number>>;
  /** Dismissal kinds on fair balls (retired hurt is not a dismissal). */
  dismissals: Array<Weighted<string>>;
}

export const SUPPORTED_SCHEMA = 2;
const PHASES: readonly PhaseName[] = ['powerplay', 'middle', 'death'];

const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

function weights<T>(entries: Array<[T, number]>, what: string): Array<Weighted<T>> {
  for (const [, w] of entries)
    if (!whole(w)) throw new RangeError(`${what}: counts must be whole numbers`);
  const out = entries.filter(([, w]) => w > 0).map(([value, weight]) => ({ value, weight }));
  if (out.length === 0) throw new RangeError(`${what}: no counts`);
  return out;
}

/** Checks the base-rates file and turns it into weight tables, one per phase. */
export function phaseTables(rates: BaseRates): Record<PhaseName, PhaseTable> {
  if (rates.schema_version !== SUPPORTED_SCHEMA) {
    throw new RangeError(
      `base rates schema ${rates.schema_version} is not supported (need ${SUPPORTED_SCHEMA})`,
    );
  }
  const out = {} as Record<PhaseName, PhaseTable>;
  for (const name of PHASES) {
    const p = rates.counts_by_phase[name];
    if (!p) throw new RangeError(`base rates have no ${name} phase`);
    const extraWideRuns = p.wide_runs - p.wides;
    if (extraWideRuns < 0 || extraWideRuns > 4 * p.wides)
      throw new RangeError(`${name}: wide runs out of range`);
    out[name] = {
      deliveryKind: weights<'LEGAL' | 'WIDE' | 'NOBALL'>(
        [
          ['LEGAL', p.legal_balls],
          ['WIDE', p.wides],
          ['NOBALL', p.noballs],
        ],
        `${name} deliveries`,
      ),
      legalOutcomes: weights(
        Object.entries(p.legal_ball_outcomes).sort(([a], [b]) => a.localeCompare(b)),
        `${name} outcomes`,
      ),
      wideExtra: weights<number>(
        [
          [0, 4 * p.wides - extraWideRuns],
          [4, extraWideRuns],
        ],
        `${name} wides`,
      ),
      noballBatRuns: weights(
        Object.entries(p.noball_bat_runs).map(([k, v]): [number, number] => [Number(k), v]),
        `${name} no balls`,
      ),
      dismissals: weights(
        Object.entries(p.wickets_on_legal_balls)
          .filter(([k]) => k !== 'retired hurt')
          .sort(([a], [b]) => a.localeCompare(b)),
        `${name} dismissals`,
      ),
    };
  }
  return out;
}

/** Overs 1-6 powerplay, 7-15 middle, 16-20 death (owner decision; the file's phase list must agree). */
export function phaseOfOver(overZeroBased: number, rates: BaseRates): PhaseName {
  const over = overZeroBased + 1;
  const found = rates.phases.find((p) => p.first_over <= over && over <= p.last_over);
  if (!found) throw new RangeError(`over ${over} is outside the phases`);
  return found.name;
}
