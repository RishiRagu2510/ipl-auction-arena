// The season's points tables, playoff bracket, champion and the Orange and Purple Cap races
// (P4-04; docs/adr/0044). Shown in the room during and after the matches, and in Season history.
import type { SeasonTable } from '@arena/contracts';
import { Card, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { overs, STAGE_WORDS } from './lineup';

export function TableCard({ seasonId }: { seasonId: string }) {
  const q = useQuery({ queryKey: ['table', seasonId], queryFn: () => api.seasonTable(seasonId) });
  const teams = useFranchises();
  const name = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const v = q.data;
  if (!v?.tables) return null;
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
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(['A', 'B'] as const).map((t) => (
            <Standings key={t} label={`Table ${t}`} rows={v.tables?.[t] ?? []} name={name} />
          ))}
        </div>
        <p className="text-xs text-ink-faint">
          Points, then wins, then net run rate, then wickets per ball, then a draw of lots. The top
          2 of each table reach the playoffs.
        </p>
        {v.playoffs.length ? <Bracket v={v} name={name} /> : null}
        {v.awards.length ? <Awards v={v} name={name} /> : null}
        <Caps v={v} name={name} />
      </div>
    </Card>
  );
}

function Standings({
  label,
  rows,
  name,
}: {
  label: string;
  rows: NonNullable<SeasonTable['tables']>['A'];
  name: (id: number) => string;
}) {
  return (
    <div className="rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700">
      <ScrollX label={label}>
        <table className="w-full text-left" aria-label={label}>
          <caption className="mb-2 text-left text-sm font-bold text-ink">{label}</caption>
          <thead className="border-b border-night-700 text-xs text-ink-faint">
            <tr>
              <th className="py-1.5 pr-2">#</th>
              <th className="py-1.5">Team</th>
              <th className="px-1 py-1.5 text-right">P</th>
              <th className="px-1 py-1.5 text-right">W</th>
              <th className="px-1 py-1.5 text-right">L</th>
              <th className="px-1 py-1.5 text-right">NR</th>
              <th className="px-1 py-1.5 text-right">Pts</th>
              <th className="py-1.5 pl-1 text-right">NRR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-night-700/50">
            {rows.map((r) => (
              <tr
                key={r.franchiseId}
                className={`${r.qualified ? 'font-semibold' : ''} ${r.position <= 2 ? 'bg-good/5' : ''}`}
              >
                <td className="py-1.5 pr-2 text-ink-faint">{r.position}</td>
                <td className="py-1.5">
                  {name(r.franchiseId)}
                  {r.qualified ? <span className="ml-1 text-xs text-good">Q</span> : null}
                </td>
                <td className="px-1 py-1.5 text-right tabular-nums">{r.played}</td>
                <td className="px-1 py-1.5 text-right tabular-nums">{r.won}</td>
                <td className="px-1 py-1.5 text-right tabular-nums">{r.lost}</td>
                <td className="px-1 py-1.5 text-right tabular-nums">{r.noResult}</td>
                <td className="px-1 py-1.5 text-right font-semibold tabular-nums">{r.points}</td>
                <td className="py-1.5 pl-1 text-right font-mono tabular-nums">
                  {r.nrr.startsWith('-') || r.nrr === '0.000' ? r.nrr : `+${r.nrr}`}
                </td>
              </tr>
            ))}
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
      <ul className="flex flex-col gap-1">
        {v.playoffs.map((m) => (
          <li key={m.stage} className="rounded-lg bg-night-800 px-3 py-1.5">
            <span className="mr-2 text-xs text-ink-faint">{STAGE_WORDS[m.stage]}</span>
            {name(m.home)} v {name(m.away)}
            {m.winner ? <span className="text-good"> · {name(m.winner)} won</span> : null}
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

const AWARD_WORDS: Record<SeasonTable['awards'][number]['award'], string> = {
  CHAMPION: 'Champion',
  RUNNER_UP: 'Runner-up',
  ORANGE_CAP: 'Orange Cap',
  PURPLE_CAP: 'Purple Cap',
  MOST_SIXES: 'Most Sixes',
  MVP: 'MVP',
};
const UNIT: Partial<Record<SeasonTable['awards'][number]['award'], string>> = {
  ORANGE_CAP: 'runs',
  PURPLE_CAP: 'wickets',
  MOST_SIXES: 'sixes',
  MVP: 'points',
};

/** The season's awards, once it is archived (P4-06); shared awards list every holder. */
function Awards({ v, name }: { v: SeasonTable; name: (id: number) => string }) {
  return (
    <div data-testid="awards">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="font-semibold">Awards</h3>
        <button
          type="button"
          onClick={() => {
            const lines = v.awards.map((a) => {
              const who = a.name ? `${a.name} (${name(a.franchiseId)})` : name(a.franchiseId);
              const val = a.value !== null ? ` · ${a.value} ${UNIT[a.award] ?? ''}` : '';
              return `${AWARD_WORDS[a.award]}: ${who}${val}`;
            });
            void navigator.clipboard?.writeText(lines.join('\n'));
          }}
          className="rounded-md bg-night-800 px-2 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-night-700 hover:text-ink"
        >
          Copy
        </button>
      </div>
      <ul className="flex flex-col gap-0.5">
        {v.awards.map((a) => (
          <li key={`${a.award}-${a.playerId ?? a.franchiseId}`}>
            <span className="text-ink-muted">{AWARD_WORDS[a.award]}:</span>{' '}
            {a.name ? `${a.name} (${name(a.franchiseId)})` : name(a.franchiseId)}
            {a.value !== null ? ` · ${a.value} ${UNIT[a.award] ?? ''}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}
