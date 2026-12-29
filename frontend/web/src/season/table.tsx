// The season's points tables, playoff bracket, champion and the Orange and Purple Cap races
// (P4-04; docs/adr/0044). Shown in the room during and after the matches, and in Season history.
import type { Highlights, SeasonTable } from '@arena/contracts';
import { Card, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { overs, STAGE_WORDS } from './lineup';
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
      <Caps v={v} name={name} />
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

function Caps({ v, name }: { v: SeasonTable; name: (id: number) => string }) {
  const [tab, setTab] = useState<'orange' | 'sixes' | 'purple' | 'mvp'>('orange');
  // Strike rate and economy are for display only; the caps are decided on whole numbers.
  const sr = (runs: number, balls: number) => (balls ? ((100 * runs) / balls).toFixed(1) : '–');
  const econ = (runs: number, balls: number) => (balls ? ((6 * runs) / balls).toFixed(2) : '–');
  const orangeCard = (
    <div className="rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700" data-testid="orange-cap">
      <h3 className="mb-2 text-sm font-bold text-ink">Orange Cap (runs)</h3>
      {v.orangeCap.length ? (
        <ol className="flex flex-col divide-y divide-night-700/50">
          {v.orangeCap.map((p, idx) => (
            <li
              key={p.playerId}
              className={`flex items-center justify-between gap-2 py-1.5 ${p.holder ? 'font-semibold' : ''}`}
            >
              <div className="min-w-0">
                <span className="mr-1.5 text-xs text-ink-faint">{idx + 1}.</span>
                <span className="text-ink">{p.name}</span>{' '}
                <span className="text-xs text-ink-faint">{name(p.franchiseId)}</span>
                {p.holder ? (
                  <span className="ml-1.5 rounded bg-gold-400/20 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                    CAP
                  </span>
                ) : null}
              </div>
              <span className="shrink-0 text-right text-xs tabular-nums text-ink-muted">
                <span className="font-bold text-gold-300">{p.runs}</span> ({p.balls}b · SR{' '}
                {sr(p.runs, p.balls)})
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-ink-faint">No runs yet.</p>
      )}
    </div>
  );
  const sixesCard = (
    <Race
      testId="most-sixes"
      title="Most Sixes"
      rows={v.mostSixes}
      name={name}
      line={(p) => `${p.sixes} sixes off ${p.balls} balls`}
      empty="No sixes yet."
    />
  );
  const mvpCard = (
    <Race
      testId="mvp"
      title="MVP (points)"
      rows={v.mvp}
      name={name}
      line={(p) => `${(p.mvpTenths / 10).toFixed(1)} points`}
      empty="No points yet."
    />
  );
  const purpleCard = (
    <div className="rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700" data-testid="purple-cap">
      <h3 className="mb-2 text-sm font-bold text-ink">Purple Cap (wickets)</h3>
      {v.purpleCap.length ? (
        <ol className="flex flex-col divide-y divide-night-700/50">
          {v.purpleCap.map((p) => (
            <li key={p.playerId} className={`py-1.5 ${p.holder ? 'font-semibold' : ''}`}>
              {p.name} <span className="text-xs text-ink-faint">{name(p.franchiseId)}</span> ·{' '}
              {p.wickets} wickets in {overs(p.ballsBowled)} overs (econ{' '}
              {econ(p.runsConceded, p.ballsBowled)})
              {p.holder ? <span className="ml-1 text-xs text-gold-400">cap</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-ink-faint">No wickets yet.</p>
      )}
    </div>
  );
  const tabs: Array<{ id: typeof tab; label: string }> = [
    { id: 'orange', label: 'Orange Cap' },
    { id: 'sixes', label: 'Most Sixes' },
    { id: 'purple', label: 'Purple Cap' },
    { id: 'mvp', label: 'MVP' },
  ];
  return (
    <>
      <div className="flex flex-col gap-3 md:hidden">
        <div
          className="grid grid-cols-4 gap-1 rounded-xl bg-night-900 p-1 ring-1 ring-night-700"
          role="tablist"
          aria-label="Season leaders"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                tab === t.id ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'orange'
          ? orangeCard
          : tab === 'sixes'
            ? sixesCard
            : tab === 'purple'
              ? purpleCard
              : mvpCard}
      </div>
      <div className="hidden md:grid md:grid-cols-2 md:gap-4">
        {orangeCard}
        {sixesCard}
        {mvpCard}
        {purpleCard}
      </div>
    </>
  );
}

type CapRow = SeasonTable['orangeCap'][number];

function Race({
  testId,
  title,
  rows,
  name,
  line,
  empty,
}: {
  testId: string;
  title: string;
  rows: CapRow[];
  name: (id: number) => string;
  line: (p: CapRow) => string;
  empty: string;
}) {
  return (
    <div className="rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700" data-testid={testId}>
      <h3 className="mb-2 text-sm font-bold text-ink">{title}</h3>
      {rows.length ? (
        <ol className="flex flex-col divide-y divide-night-700/50">
          {rows.map((p, idx) => (
            <li
              key={p.playerId}
              className={`flex items-center justify-between gap-2 py-1.5 ${p.holder ? 'font-semibold' : ''}`}
            >
              <div className="min-w-0">
                <span className="mr-1.5 text-xs text-ink-faint">{idx + 1}.</span>
                <span className="text-ink">{p.name}</span>{' '}
                <span className="text-xs text-ink-faint">{name(p.franchiseId)}</span>
              </div>
              <span className="shrink-0 text-right text-xs font-semibold tabular-nums text-gold-300">
                {line(p)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-ink-faint">{empty}</p>
      )}
    </div>
  );
}
