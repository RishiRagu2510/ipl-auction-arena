// The season's leaders (P4-04; docs/adr/0044 and 0076): the leader large, the next four under him.
import type { SeasonTable } from '@arena/contracts';
import { useState } from 'react';
import { economy, overs, strikeRate } from './lineup';
import { TeamBadge } from './team-badge';

type Row = SeasonTable['orangeCap'][number] | SeasonTable['purpleCap'][number];
interface Race {
  id: string;
  label: string;
  unit: string;
  /** The colour of its line and number. */
  line: string;
  text: string;
  empty: string;
  rows: { p: Row; figure: string; detail: string }[];
}

/** The four races, each row with its figure and what stands behind it. */
export function races(v: SeasonTable): Race[] {
  const balls = (n: number) => `${n} ${n === 1 ? 'ball' : 'balls'}`;
  return [
    {
      id: 'orange-cap',
      label: 'Orange Cap',
      unit: 'runs',
      line: 'border-orange-400',
      text: 'text-orange-300',
      empty: 'No runs yet.',
      rows: v.orangeCap.map((p) => ({
        p,
        figure: String(p.runs),
        detail: `${balls(p.balls)}, SR ${strikeRate(p.runs, p.balls)}`,
      })),
    },
    {
      id: 'purple-cap',
      label: 'Purple Cap',
      unit: 'wickets',
      line: 'border-purple-400',
      text: 'text-purple-300',
      empty: 'No wickets yet.',
      rows: v.purpleCap.map((p) => ({
        p,
        figure: String(p.wickets),
        detail: `${overs(p.ballsBowled)} overs, econ ${economy(p.runsConceded, p.ballsBowled)}`,
      })),
    },
    {
      id: 'most-sixes',
      label: 'Most Sixes',
      unit: 'sixes',
      line: 'border-gold-400',
      text: 'text-gold-300',
      empty: 'No sixes yet.',
      rows: v.mostSixes.map((p) => ({
        p,
        figure: String(p.sixes),
        detail: `off ${balls(p.balls)}`,
      })),
    },
    {
      id: 'mvp',
      label: 'MVP',
      unit: 'points',
      line: 'border-sky-400',
      text: 'text-sky-300',
      empty: 'No points yet.',
      rows: v.mvp.map((p) => ({ p, figure: (p.mvpTenths / 10).toFixed(1), detail: '' })),
    },
  ];
}

export function Leaders({ v, name }: { v: SeasonTable; name: (id: number) => string }) {
  const all = races(v);
  const [tab, setTab] = useState(all[0]?.id);
  return (
    <>
      <div
        className="grid grid-cols-4 gap-1 rounded-xl bg-night-900 p-1 ring-1 ring-night-700 md:hidden"
        role="tablist"
        aria-label="Season leaders"
      >
        {all.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={tab === r.id}
            onClick={() => setTab(r.id)}
            className={`min-h-9 rounded-lg px-1 text-xs font-semibold transition ${tab === r.id ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'}`}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {all.map((r) => (
          <RaceCard key={r.id} r={r} name={name} shown={tab === r.id} />
        ))}
      </div>
    </>
  );
}

function RaceCard({
  r,
  name,
  shown,
}: {
  r: Race;
  name: (id: number) => string;
  /** On a phone, one race at a time. */
  shown: boolean;
}) {
  const [first, ...rest] = r.rows;
  return (
    <section
      aria-label={`${r.label}, ${r.unit}`}
      data-testid={r.id}
      className={`rounded-2xl border-t-4 bg-night-800/50 p-4 ring-1 ring-night-700 ${r.line} ${shown ? '' : 'max-md:hidden'}`}
    >
      <h3 className="text-sm font-bold">{r.label}</h3>
      {first ? (
        <ol>
          <li className="mt-2 flex items-center gap-3 border-b border-night-700 pb-3">
            <TeamBadge id={first.p.franchiseId} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-bold leading-tight">{first.p.name}</span>
              <span className="block text-xs text-ink-muted">
                {name(first.p.franchiseId)}
                {first.detail ? ` · ${first.detail}` : ''}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className={`block text-3xl font-extrabold leading-none tabular-nums ${r.text}`}>
                {first.figure}
              </span>
              <span className="text-xs text-ink-muted">{r.unit}</span>
            </span>
          </li>
          {rest.map((x, i) => (
            <li
              key={x.p.playerId}
              className="flex items-center gap-3 border-b border-night-700/50 py-2 last:border-0 last:pb-0"
            >
              <span className="w-3 shrink-0 text-xs tabular-nums text-ink-muted">{i + 2}</span>
              <TeamBadge id={x.p.franchiseId} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{x.p.name}</span>
                <span className="sr-only">{name(x.p.franchiseId)}</span>
                {x.detail ? <span className="block text-xs text-ink-muted">{x.detail}</span> : null}
              </span>
              <span className="shrink-0 text-base font-bold tabular-nums">{x.figure}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-ink-muted">{r.empty}</p>
      )}
    </section>
  );
}
