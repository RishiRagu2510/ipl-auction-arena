// The Arena record beside the bid controls (README "What the lot screen shows"; P5-02): this
// league's career totals and one row per season with his team. Only this league's matches; real
// IPL statistics are never shown. No fielding figures (owner decision: the simulator names none).
import type { ArenaRecord, Role } from '@arena/contracts';
import { ScrollX } from '@arena/ui';
import { useState } from 'react';
import {
  battingAverage,
  battingFigures,
  best,
  bowlingFigures,
  economy,
  highest,
  mvpPoints,
  oversOf,
  showsBatting,
  showsBowling,
  strikeRate,
} from './arena';

export function ArenaPanel({
  record,
  role,
  team,
}: {
  record: ArenaRecord | null;
  role: Role;
  team: (franchiseId: number) => string;
}) {
  const [tab, setTab] = useState<'career' | 'seasons'>('career');
  if (!record)
    return (
      <div
        className="rounded-xl bg-night-800 p-3 text-sm text-ink-muted"
        data-testid="arena-record"
      >
        <p className="font-medium text-ink">Arena record</p>
        <p>No Arena matches yet.</p>
      </div>
    );
  const bat = showsBatting(role);
  const bowl = showsBowling(role);
  const grid = (pairs: Array<[string, string]>) => (
    <dl className="grid grid-cols-3 gap-x-3 gap-y-1 sm:grid-cols-5">
      {pairs.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-ink-faint">{k}</dt>
          <dd className="font-semibold tabular-nums text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div className="rounded-xl bg-night-800 p-3 text-sm" data-testid="arena-record">
      <div className="mb-2 flex items-center justify-between">
        <p className="font-medium text-ink">Arena record</p>
        <div role="tablist" className="flex gap-1">
          {(['career', 'seasons'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`rounded-lg px-2 py-1 text-xs ${tab === t ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'}`}
            >
              {t === 'career' ? 'This league' : 'By season'}
            </button>
          ))}
        </div>
      </div>
      {tab === 'career' ? (
        <div className="flex flex-col gap-2">
          {bat ? grid(battingFigures(record.career)) : null}
          {bowl
            ? grid(bowlingFigures(record.career).filter(([k]) => !(bat && k === 'Matches')))
            : null}
          <p className="text-xs text-ink-faint">MVP points {mvpPoints(record.career)}</p>
        </div>
      ) : (
        <ScrollX label="Arena record by season">
          <table className="w-full text-left text-xs">
            <thead className="text-ink-faint">
              <tr>
                <th>Season</th>
                <th>Team</th>
                <th className="text-right">M</th>
                {bat ? (
                  <>
                    <th className="text-right">Runs</th>
                    <th className="text-right">Avg</th>
                    <th className="text-right">SR</th>
                    <th className="text-right">HS</th>
                  </>
                ) : null}
                {bowl ? (
                  <>
                    <th className="text-right">Ov</th>
                    <th className="text-right">Wkts</th>
                    <th className="text-right">Econ</th>
                    <th className="text-right">Best</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {record.seasons.map((s) => (
                <tr key={s.seasonNo}>
                  <td>{s.seasonNo}</td>
                  <td>{team(s.franchiseId)}</td>
                  <td className="text-right">{s.matches}</td>
                  {bat ? (
                    <>
                      <td className="text-right">{s.runs}</td>
                      <td className="text-right">{battingAverage(s)}</td>
                      <td className="text-right">{strikeRate(s)}</td>
                      <td className="text-right">{highest(s)}</td>
                    </>
                  ) : null}
                  {bowl ? (
                    <>
                      <td className="text-right">{oversOf(s.ballsBowled)}</td>
                      <td className="text-right">{s.wickets}</td>
                      <td className="text-right">{economy(s)}</td>
                      <td className="text-right">{best(s)}</td>
                    </>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </div>
  );
}
