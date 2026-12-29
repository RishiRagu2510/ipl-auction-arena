// Before a match (docs/adr/0077): each player's latest figures, and whom I meet.
import type { Role, Scouting } from '@arena/contracts';
import { useQuery } from '@tanstack/react-query';
import { api } from '../client';
import { formText } from './form';
import { TeamBadge } from './team-badge';

/** Once a matchday; left out while the server does not have it. */
export const useScouting = (seasonId: string, matchday: number) =>
  useQuery({
    queryKey: ['scouting', seasonId, matchday],
    queryFn: () => api.scouting(seasonId),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  }).data;

export function FormLine({ form, role }: { form: Scouting['form'][number]; role: Role }) {
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
      <span>
        {form.matches.length === 1 ? 'Last match' : `Last ${form.matches.length}`}:{' '}
        <span className="font-semibold tabular-nums text-ink">
          {form.matches.map((m) => formText(m, role)).join(', ')}
        </span>
      </span>
      {form.inForm ? (
        <span className="rounded bg-good/15 px-1.5 py-0.5 text-[10px] font-semibold text-good">
          In form
        </span>
      ) : null}
    </span>
  );
}

export function OpponentPreview({
  o,
  name,
}: {
  o: NonNullable<Scouting['opponent']>;
  name: (id: number) => string;
}) {
  const { played, won, lost } = o.record;
  const tile = (what: string, main: string, more?: string) => (
    <div className="rounded-xl bg-night-900/70 px-3 py-2">
      <p className="text-xs text-ink-muted">{what}</p>
      <p className="font-bold">{main}</p>
      {more ? <p className="text-xs text-ink-muted">{more}</p> : null}
    </div>
  );
  return (
    <section
      aria-label={`About ${name(o.franchiseId)}`}
      data-testid="opponent"
      className="rounded-2xl bg-night-800/50 p-4 ring-1 ring-night-700"
    >
      <h3 className="mb-2 flex items-center gap-2 font-bold">
        <TeamBadge id={o.franchiseId} />
        {name(o.franchiseId)} this season
      </h3>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {tile(
          'Top scorer',
          o.batter?.name ?? 'No runs yet',
          o.batter ? `${o.batter.value} runs in ${o.batter.innings} innings` : undefined,
        )}
        {tile(
          'Top wicket-taker',
          o.bowler?.name ?? 'No wickets yet',
          o.bowler ? `${o.bowler.value} ${o.bowler.value === 1 ? 'wicket' : 'wickets'}` : undefined,
        )}
        <div className="rounded-xl bg-night-900/70 px-3 py-2">
          <p className="text-xs text-ink-muted">Last results</p>
          {o.results.length ? (
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {o.results.map((r, i) => (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list, in order
                  key={i}
                  className={`rounded px-1.5 py-0.5 text-xs font-semibold ${r.won ? 'bg-good/15 text-good' : r.won === false ? 'bg-bad/15 text-bad' : 'bg-night-700 text-ink-muted'}`}
                >
                  {r.won ? 'Won' : r.won === false ? 'Lost' : 'No result'}
                  <span className="sr-only"> against {name(r.opponent)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="font-bold">None yet</p>
          )}
        </div>
        {tile(
          'Your team against them',
          played ? `Won ${won}, lost ${lost}` : 'Never met',
          played ? `${played} ${played === 1 ? 'match' : 'matches'} in this league` : undefined,
        )}
      </div>
    </section>
  );
}
