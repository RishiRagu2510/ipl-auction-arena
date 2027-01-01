// A finished match on one page, as on television (docs/adr/0111): both teams in their colours with the score, their
// batting and bowling side by side, and what it came to. For every match: simulated, hand cricket or in 3D.
// Only this league's own figures; no official marks.
import { textOn } from '@arena/ui';
import { Gauge, Star, Target, Timer, Trophy, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { economy, overs, strikeRate } from './lineup';

export interface BoardBatter {
  id: number;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  /** How he was out; null: not out. */
  out: string | null;
  star?: boolean;
  /** Captain, keeper. */
  mark?: string;
}
export interface BoardBowler {
  id: number;
  name: string;
  balls: number;
  runs: number;
  wickets: number;
  star?: boolean;
}
export interface BoardSide {
  name: string;
  code: string;
  colour: string;
  runs: number;
  wickets: number;
  /** Fair balls faced. */
  balls: number;
  batting: BoardBatter[];
  /** What this side bowled. */
  bowling: BoardBowler[];
  extras?: number;
  didNotBat?: string[];
}
export interface BoardMatch {
  title: string;
  /** Who batted first stands first. */
  sides: readonly [BoardSide, BoardSide];
  /** Overs a side. */
  overs: number;
  result: string;
  best?: ReactNode;
}

const CELL = 'py-1.5 pl-2 text-right tabular-nums sm:pl-3';
const total = (s: BoardSide) => (s.wickets === 10 ? `${s.runs}` : `${s.runs}/${s.wickets}`);
const sum = (rows: readonly { fours: number; sixes: number }[]) =>
  rows.reduce((t, r) => t + r.fours + r.sixes, 0);

function Table({
  side,
  what,
  heads,
  children,
}: {
  side: BoardSide;
  what: 'Batting' | 'Bowling';
  heads: string[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-xl bg-white ring-1 ring-black/10">
      <h3
        className="px-3 py-1.5 text-sm font-bold"
        style={{ background: side.colour, color: textOn(side.colour) }}
      >
        {side.name} – {what}
      </h3>
      <table className="w-full table-fixed text-left text-[13px] sm:text-sm">
        <thead>
          <tr className="border-b border-slate-300 text-xs text-slate-600">
            <th className="py-1.5 pl-3 font-semibold">Player</th>
            {heads.map((h, i) => (
              <th
                key={h}
                className={`py-1.5 pl-2 text-right font-semibold sm:pl-3 ${i === heads.length - 1 ? 'w-15 pr-3' : 'w-8 sm:w-10'}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">{children}</tbody>
      </table>
    </div>
  );
}

const Name = ({ name, star, mark }: { name: ReactNode; star?: boolean; mark?: string }) => (
  <span className="font-semibold break-words text-slate-900">
    {name}
    {mark ? <span className="font-normal text-slate-600"> ({mark})</span> : null}
    {star ? (
      <span title="Star">
        {' '}
        <span aria-hidden="true">⭐</span>
        <span className="sr-only">(star)</span>
      </span>
    ) : null}
  </span>
);

function Side({ side, nameOf }: { side: BoardSide; nameOf: (id: number, n: string) => ReactNode }) {
  const best = Math.max(...side.batting.map((b) => b.runs), 1);
  const most = Math.max(...side.bowling.map((b) => b.wickets), 1);
  return (
    <>
      <Table side={side} what="Batting" heads={['R', 'B', '4s', '6s', 'SR']}>
        {side.batting.map((b) => (
          <tr key={b.id} className={b.runs === best ? 'bg-amber-100' : undefined}>
            <td className="py-1.5 pl-3">
              <Name
                name={nameOf(b.id, b.name)}
                {...(b.star ? { star: true } : {})}
                {...(b.mark ? { mark: b.mark } : {})}
              />
              <span
                className={`block text-[11px] leading-tight ${b.out === null ? 'font-semibold text-green-800' : 'text-slate-600'}`}
              >
                {b.out ?? 'not out'}
              </span>
            </td>
            <td className={`${CELL} font-black text-slate-900`}>{b.runs}</td>
            <td className={CELL}>{b.balls}</td>
            <td className={CELL}>{b.fours}</td>
            <td className={CELL}>{b.sixes}</td>
            <td className={`${CELL} pr-3`}>{strikeRate(b.runs, b.balls)}</td>
          </tr>
        ))}
        <tr className="bg-slate-100 font-bold text-slate-900">
          <td className="py-1.5 pl-3">
            Total
            {side.extras === undefined ? null : (
              <span className="text-xs font-normal text-slate-600"> Extras {side.extras}</span>
            )}
          </td>
          <td colSpan={5} className="py-1.5 pr-3 text-right tabular-nums">
            {total(side)} <span className="font-normal">({overs(side.balls)} overs)</span>
          </td>
        </tr>
      </Table>
      {side.didNotBat?.length ? (
        <p className="px-1 text-xs text-slate-600">Did not bat: {side.didNotBat.join(', ')}</p>
      ) : null}
      <Table side={side} what="Bowling" heads={['O', 'R', 'W', 'Econ']}>
        {side.bowling.map((b) => (
          <tr key={b.id} className={b.wickets === most ? 'bg-amber-100' : undefined}>
            <td className="py-1.5 pl-3">
              <Name name={nameOf(b.id, b.name)} {...(b.star ? { star: true } : {})} />
            </td>
            <td className={CELL}>{overs(b.balls)}</td>
            <td className={CELL}>{b.runs}</td>
            <td className={`${CELL} font-black text-slate-900`}>{b.wickets}</td>
            <td className={`${CELL} pr-3`}>{economy(b.runs, b.balls)}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}

const Fact = ({ icon, what, children }: { icon: ReactNode; what: string; children: ReactNode }) => (
  <li className="flex items-center gap-2.5 px-3 py-2">
    <span
      aria-hidden="true"
      className="grid size-9 shrink-0 place-items-center rounded-full bg-gold-400/15 text-gold-300"
    >
      {icon}
    </span>
    <p>
      <span className="block text-xs text-ink-muted">{what}</span>
      <span className="block leading-tight font-bold tabular-nums">{children}</span>
    </p>
  </li>
);

export function MatchBoard({
  m,
  nameOf = (_, n) => n,
}: {
  m: BoardMatch;
  /** A player's name, perhaps as a link. */
  nameOf?: (id: number, name: string) => ReactNode;
}) {
  const [one, two] = m.sides;
  const left = m.overs * 6 - two.balls;
  return (
    <section
      aria-label="Match scorecard"
      data-testid="match-board"
      className="overflow-hidden rounded-2xl bg-night-900 text-left ring-1 ring-night-500"
    >
      <p className="px-4 py-2.5 text-center">
        <span className="inline-block -skew-x-6 bg-gold-400 px-4 py-1 text-lg font-black text-night-950 italic sm:text-2xl">
          Match scorecard
        </span>
        <span className="mt-1 block text-xs text-ink-muted">{m.title}</span>
      </p>
      <div className="relative grid grid-cols-2">
        {m.sides.map((s, i) => (
          <div
            key={s.name}
            className={`flex items-center gap-2 px-3 py-3 sm:gap-4 sm:px-5 ${i ? 'flex-row-reverse text-right sm:pl-9' : 'sm:pr-9'} max-sm:flex-col max-sm:items-center max-sm:text-center`}
            style={{
              background: `linear-gradient(${i ? 270 : 90}deg, ${s.colour}, color-mix(in srgb, ${s.colour} 72%, #060a18))`,
              color: textOn(s.colour),
            }}
          >
            <span
              aria-hidden="true"
              className="grid size-12 shrink-0 place-items-center rounded-xl bg-white text-sm font-black text-slate-900 shadow-lg ring-3 ring-white/40 max-sm:hidden"
            >
              {s.code}
            </span>
            <p className="min-w-0 flex-1 text-sm leading-tight font-black uppercase sm:text-base">
              {s.name}
            </p>
            <p className="shrink-0 leading-none">
              <span className="block text-3xl font-black tabular-nums sm:text-4xl">{total(s)}</span>
              <span className="mt-1 block text-xs font-semibold">({overs(s.balls)} overs)</span>
            </p>
          </div>
        ))}
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-1/2 grid size-9 -translate-1/2 place-items-center rounded-full bg-night-950 text-xs font-black text-gold-300 italic ring-2 ring-gold-400"
        >
          VS
        </span>
      </div>
      <div className="grid gap-3 bg-slate-50 p-2.5 text-slate-800 sm:p-4 lg:grid-cols-2">
        {m.sides.map((s) => (
          <div key={s.name} className="flex min-w-0 flex-col gap-3">
            <Side side={s} nameOf={nameOf} />
          </div>
        ))}
      </div>
      <div className="grid items-stretch lg:grid-cols-[1fr_auto]">
        <ul className="grid grid-cols-2 py-1 text-sm sm:grid-cols-4">
          <Fact icon={<Target size={18} />} what="Target">
            {one.runs + 1} runs
          </Fact>
          <Fact icon={<Gauge size={18} />} what="Run rate">
            {economy(one.runs, one.balls)} / {economy(two.runs, two.balls)}
          </Fact>
          <Fact icon={<Zap size={18} />} what="Fours and sixes">
            {sum(one.batting)} / {sum(two.batting)}
          </Fact>
          <Fact icon={<Timer size={18} />} what="Balls left">
            {left}
          </Fact>
        </ul>
        <p
          className="m-2.5 flex items-center justify-center gap-3 rounded-xl bg-gold-400 px-5 py-3 text-center font-black text-night-950"
          data-testid="scorecard-result"
        >
          <Trophy size={22} className="shrink-0" aria-hidden="true" />
          {m.result}
        </p>
      </div>
      {m.best ? (
        <p
          className="flex items-start justify-center gap-2 border-t border-night-700 px-4 py-2.5 text-sm"
          data-testid="scorecard-best"
        >
          <Star size={16} className="mt-0.5 shrink-0 text-gold-400" aria-hidden="true" />
          <span>{m.best}</span>
        </p>
      ) : null}
    </section>
  );
}
