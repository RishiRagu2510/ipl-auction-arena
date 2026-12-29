// The room's Results tab: one matchday at a time as scoreboards, the latest first; a match opens
// its scorecard in the same place (docs/adr/0076).
import { Card } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../client';
import { ScorecardView } from '../history/scorecard';
import { useFranchises } from '../queries';
import { resultDays, sideNotes } from './lineup';
import { ScoreBox } from './score-box';

export function ResultsCard({
  seasonId,
  seasonNo,
  myFranchise,
  isBot,
}: {
  seasonId: string;
  seasonNo: number;
  myFranchise: number | null;
  /** Whether a franchise is run by a bot (the room's state). */
  isBot: (franchiseId: number) => boolean;
}) {
  const v = useQuery({
    queryKey: ['matches', seasonId],
    queryFn: () => api.matches(seasonId),
  }).data;
  const teams = useFranchises();
  const name = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  // Until a day is chosen, the latest one, also as new ones are played.
  const [chosen, setChosen] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const days = resultDays(v?.results ?? []);
  const shown = days.find((d) => d.day === chosen) ?? days[0];
  if (!v || !shown) return null;
  if (open !== null)
    return (
      <ScorecardView
        seasonId={seasonId}
        matchNo={open}
        onBack={() => setOpen(null)}
        backLabel="Back to the results"
      />
    );
  return (
    <Card>
      <div className="flex flex-col gap-4" data-testid="results">
        <h2 className="text-lg font-bold">Season {seasonNo}: results</h2>
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">Matchday</legend>
          {[...days].reverse().map((d) => (
            <button
              key={d.day}
              type="button"
              aria-pressed={d.day === shown.day}
              onClick={() => setChosen(d.day === days[0]?.day ? null : d.day)}
              className={`min-h-9 rounded-full px-3.5 text-xs font-semibold ring-1 transition ${
                d.day === shown.day
                  ? 'bg-gold-400 text-night-950 ring-gold-400'
                  : 'text-ink-muted ring-night-600 hover:text-ink hover:ring-gold-400/60'
              }`}
            >
              {d.short}
            </button>
          ))}
        </fieldset>
        <div>
          <h3 className="mb-2 text-sm font-semibold">{shown.title}</h3>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {v.results
              .filter((r) => r.matchday === shown.day)
              .map((r) => {
                const notes = (['home', 'away'] as const).flatMap((side) => {
                  const said = sideNotes(r, side, !isBot(r[side]));
                  return said.length ? [`${name(r[side])}: ${said.join(', ')}`] : [];
                });
                return (
                  <li key={r.matchNo}>
                    <ScoreBox
                      m={r}
                      mine={r.home === myFranchise || r.away === myFranchise}
                      note={notes.join(' · ')}
                      onOpen={setOpen}
                    />
                  </li>
                );
              })}
          </ul>
        </div>
      </div>
    </Card>
  );
}
