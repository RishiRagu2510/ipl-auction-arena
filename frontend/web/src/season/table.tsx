// The season's points tables, playoff bracket, champion and the Orange and Purple Cap races
// (P4-04; docs/adr/0044). Shown in the room during and after the matches, and in Season history.
import type { Highlights, SeasonTable } from '@arena/contracts';
import { Card, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../client';
import { useFranchises } from '../queries';
import { Leaders } from './leaders';
import { STAGE_WORDS } from './lineup';
import { Milestones, MyRace, PlayoffRace, useHighlights } from './story-view';
import { TeamBadge } from './team-badge';

export function TableCard({
  seasonId,
  part,
}: {
  seasonId: string;
  /** Only the table with the playoffs, or only the leaders and milestones; both when left out. */
  part?: 'TABLE' | 'STATS';
}) {
  const q = useQuery({ queryKey: ['table', seasonId], queryFn: () => api.seasonTable(seasonId) });
  const teams = useFranchises();
  const name = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const h = useHighlights(seasonId);
  const v = q.data;
  if (!v?.tables) return null;
  const stats = (
    <>
      <Leaders v={v} name={name} />
      {h ? <Milestones h={h} name={name} /> : null}
    </>
  );
  if (part === 'STATS')
    return (
      <Card>
        <div className="flex flex-col gap-4 text-sm" data-testid="season-stats">
          <h2 className="text-lg font-bold">Season {v.seasonNo}: leaders</h2>
          {stats}
        </div>
      </Card>
    );
  return (
    <Card>
      <div className="flex flex-col gap-4 text-sm" data-testid="season-table">
        <h2 className="text-lg font-bold">Season {v.seasonNo}: table</h2>
        {v.champion ? (
          <p className="rounded-lg bg-night-800 px-3 py-2" data-testid="champion">
            <span className="font-bold">Champion: {name(v.champion)}</span>
            {v.runnerUp ? (
              <span className="text-ink-muted"> · runner-up {name(v.runnerUp)}</span>
            ) : null}
          </p>
        ) : null}
        {h ? <MyRace h={h} name={name} /> : null}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(['A', 'B'] as const).map((t) => (
            <Standings
              key={t}
              label={`Table ${t}`}
              rows={v.tables?.[t] ?? []}
              name={name}
              race={h?.race ?? []}
              mine={h?.myFranchise ?? null}
            />
          ))}
        </div>
        <p className="text-xs text-ink-muted">
          <span
            aria-hidden="true"
            className="mr-1.5 inline-block h-3 w-1 rounded-full bg-good align-middle"
          />
          The top 2 of each table reach the playoffs; Q means a place is sure. Level on points:
          wins, then net run rate, then wickets per ball, then a draw of lots.
        </p>
        {h ? <PlayoffRace h={h} name={name} /> : null}
        {v.playoffs.length ? <Bracket v={v} name={name} /> : null}
        {part ? null : stats}
      </div>
    </Card>
  );
}

function Standings({
  label,
  rows,
  name,
  race,
  mine,
}: {
  label: string;
  rows: NonNullable<SeasonTable['tables']>['A'];
  name: (id: number) => string;
  race: Highlights['race'];
  mine: number | null;
}) {
  const status = (id: number) => race.find((r) => r.franchiseId === id)?.status;
  return (
    <div className="rounded-2xl bg-night-800/50 p-3 ring-1 ring-night-700 sm:p-4">
      <ScrollX label={label}>
        <table className="w-full text-left" aria-label={label}>
          <caption className="mb-2 text-left text-base font-bold text-ink">{label}</caption>
          <thead className="border-b border-night-700 text-xs text-ink-muted">
            <tr>
              <th className="py-1.5 pl-3 pr-2 font-medium">#</th>
              <th className="py-1.5 font-medium">Team</th>
              {['P', 'W', 'L', 'NR', 'NRR', 'Pts'].map((x) => (
                <th key={x} className="px-1.5 py-1.5 text-right font-medium">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-night-700/50">
            {rows.map((r) => {
              const my = r.franchiseId === mine;
              const s = status(r.franchiseId);
              const nrr = r.nrr.startsWith('-') || r.nrr === '0.000' ? r.nrr : `+${r.nrr}`;
              return (
                <tr key={r.franchiseId} className={my ? 'bg-gold-400/10' : ''}>
                  <td
                    className={`border-l-4 py-2.5 pl-2 pr-2 tabular-nums ${r.position <= 2 ? 'border-good font-bold' : 'border-transparent text-ink-muted'}`}
                  >
                    {r.position}
                  </td>
                  <td className="py-2.5">
                    <span className="flex items-center gap-2">
                      <TeamBadge id={r.franchiseId} />
                      <span
                        className={`sr-only sm:not-sr-only ${my ? 'font-bold text-gold-300' : 'font-semibold'}`}
                      >
                        {name(r.franchiseId)}
                      </span>
                      {r.qualified || s === 'THROUGH' ? (
                        <span className="rounded bg-good/15 px-1.5 text-xs font-bold text-good">
                          Q
                        </span>
                      ) : s === 'OUT' ? (
                        <span className="text-xs text-ink-muted">Out</span>
                      ) : null}
                    </span>
                  </td>
                  {[r.played, r.won, r.lost, r.noResult].map((x, i) => (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
                      key={i}
                      className="px-1.5 py-2.5 text-right tabular-nums text-ink-muted"
                    >
                      {x}
                    </td>
                  ))}
                  <td
                    className={`px-1.5 py-2.5 text-right tabular-nums ${nrr.startsWith('+') ? 'text-good' : 'text-ink-muted'}`}
                  >
                    {nrr}
                  </td>
                  <td className="px-1.5 py-2.5 text-right text-base font-bold tabular-nums">
                    {r.points}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollX>
    </div>
  );
}

function Bracket({ v, name }: { v: SeasonTable; name: (id: number) => string }) {
  return (
    <div data-testid="bracket">
      <h3 className="mb-1 font-semibold">Playoffs</h3>
      {v.seeds ? (
        <p className="mb-1 text-xs text-ink-faint">
          Seeds: {v.seeds.map((id, i) => `#${i + 1} ${name(id)}`).join(' · ')}
        </p>
      ) : null}
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {v.playoffs.map((m) => (
          <li
            key={m.stage}
            className={`rounded-2xl bg-night-800/50 p-3 ring-1 ${m.stage === 'FINAL' ? 'ring-gold-400/60' : 'ring-night-700'}`}
          >
            <p className="mb-2 text-xs font-semibold text-ink-muted">{STAGE_WORDS[m.stage]}</p>
            {[m.home, m.away].map((id) => (
              <p
                key={id}
                className={`flex items-center gap-2 py-1 ${m.winner === id ? 'font-bold' : m.winner ? 'text-ink-muted' : 'font-semibold'}`}
              >
                <TeamBadge id={id} />
                {name(id)}
                {m.winner === id ? <span className="ml-auto text-xs text-good">Won</span> : null}
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
