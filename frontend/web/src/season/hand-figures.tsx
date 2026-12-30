// The batters' and the bowlers' figures in a live match.
import type { ReactNode } from 'react';
import { oversOf } from './hand-view';
import { economy, strikeRate } from './lineup';
import { StarMark, type StarOf } from './stars';

export interface BatterRow {
  playerId: number;
  name: string;
  star?: StarOf | undefined;
  runs: number;
  balls: number;
  out?: boolean;
  /** On strike now. */
  strike?: boolean;
}
export interface BowlerRow {
  playerId: number;
  name: string;
  star?: StarOf | undefined;
  legalBalls: number;
  runs: number;
  wickets: number;
  note?: string;
  current?: boolean;
}

const NUM = 'py-1.5 pl-3 text-right tabular-nums';
const Head = ({ first, rest }: { first: string; rest: string[] }) => (
  <thead className="border-b border-night-700 text-xs text-ink-muted">
    <tr>
      <th className="py-1.5 font-medium">{first}</th>
      {rest.map((h) => (
        <th key={h} className="py-1.5 pl-3 text-right font-medium">
          {h}
        </th>
      ))}
    </tr>
  </thead>
);
const Name = ({ strong, children }: { strong: boolean; children: ReactNode }) => (
  <td className={`py-1.5 ${strong ? 'font-semibold text-ink' : 'text-ink-muted'}`}>{children}</td>
);
const Now = () => <span className="text-gold-400">*</span>;

export const BattersTable = ({ rows }: { rows: readonly BatterRow[] }) => (
  <table className="w-full text-left text-sm">
    <Head first="Batters" rest={['R', 'B', 'SR']} />
    <tbody className="divide-y divide-night-700/50">
      {rows.map((b) => (
        <tr key={b.playerId}>
          <Name strong={!b.out}>
            {b.name}
            <StarMark star={b.star} />
            {b.strike ? <Now /> : null}
            {b.out ? <span className="ml-1.5 text-xs">out</span> : null}
          </Name>
          <td className={`${NUM} font-bold`}>{b.runs}</td>
          <td className={`${NUM} text-ink-muted`}>{b.balls}</td>
          <td className={`${NUM} text-ink-muted`}>{strikeRate(b.runs, b.balls)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

export const BowlersTable = ({ rows }: { rows: readonly BowlerRow[] }) => (
  <table className="w-full text-left text-sm">
    <Head first="Bowlers" rest={['O', 'R', 'W', 'Econ']} />
    <tbody className="divide-y divide-night-700/50">
      {rows.map((b) => (
        <tr key={b.playerId}>
          <Name strong={b.current !== false}>
            {b.name}
            <StarMark star={b.star} />
            {b.current ? <Now /> : null}
            {b.note ? (
              <span className="ml-1.5 text-xs font-normal text-ink-muted">{b.note}</span>
            ) : null}
          </Name>
          <td className={`${NUM} text-ink-muted`}>{oversOf(b.legalBalls)}</td>
          <td className={`${NUM} text-ink-muted`}>{b.runs}</td>
          <td className={`${NUM} font-bold`}>{b.wickets}</td>
          <td className={`${NUM} text-ink-muted`}>{economy(b.runs, b.legalBalls)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);
