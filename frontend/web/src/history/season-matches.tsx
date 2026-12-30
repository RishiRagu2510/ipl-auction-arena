// A season's matches, one matchday at a time (P4-01, P4-08; docs/adr/0048): the league stage's
// fixtures and the playoffs together. A played match shows its score and opens its scorecard; one
// still to come shows who meets whom. Before the first result, also who is in which table.
import type { SeasonHistoryResponse } from '@arena/contracts';
import { Card } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../client';
import { DayPills } from '../season/day-pills';
import { ScoreBox } from '../season/score-box';
import { TeamBadge } from '../season/team-badge';
import { resting, seasonDays } from './view';

type Fixture = SeasonHistoryResponse['fixtures'][number];

export function SeasonMatches({
  data,
  name,
  onOpen,
}: {
  data: SeasonHistoryResponse;
  name: (id: number) => string;
  onOpen: (matchNo: number) => void;
}) {
  const q = useQuery({
    queryKey: ['matches', data.seasonId],
    queryFn: () => api.matches(data.seasonId),
  });
  const results = q.data?.results ?? [];
  const days = seasonDays(data.fixtures, results);
  const [chosen, setChosen] = useState<number | null>(null);
  // Until a day is chosen: the latest one played, else the first.
  const latest = Math.max(0, ...results.map((r) => r.matchday));
  const shown = days.find((d) => d.day === (chosen ?? latest)) ?? days[0];
  if (!shown) return null;
  const played = results.filter((r) => r.matchday === shown.day);
  const toCome = data.fixtures.filter(
    (f) => f.matchday === shown.day && !played.some((r) => r.matchNo === f.matchNo),
  );
  const rest = resting(data, shown.day);
  return (
    <Card>
      <div className="flex flex-col gap-4" data-testid="history-fixtures">
        <h2 className="text-lg font-bold">Matches</h2>
        {results.length === 0 && data.tables ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="history-tables">
            {(['A', 'B'] as const).map((t) => (
              <div key={t} className="rounded-xl bg-night-800/70 p-4 ring-1 ring-night-700">
                <h3 className="mb-2 text-sm font-semibold text-gold-300">Table {t}</h3>
                <ul className="flex flex-col gap-2 text-sm">
                  {data.tables?.[t].map((id) => (
                    <li key={id} className="flex items-center gap-3">
                      <TeamBadge id={id} />
                      {name(id)}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : null}
        <DayPills days={days} shown={shown.day} onChoose={setChosen} />
        <div>
          <h3 className="mb-2 text-sm font-semibold">{shown.title}</h3>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="history-matches">
            {played.map((r) => (
              <li key={r.matchNo}>
                <ScoreBox m={r} onOpen={onOpen} />
              </li>
            ))}
            {toCome.map((f) => (
              <li key={f.matchNo}>
                <ToCome f={f} name={name} />
              </li>
            ))}
          </ul>
          {rest.length ? (
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted">
              <span className="font-semibold">Rest day</span>
              {rest.map((id) => (
                <span key={id} className="flex items-center gap-2">
                  <TeamBadge id={id} />
                  {name(id)}
                </span>
              ))}
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function ToCome({ f, name }: { f: Fixture; name: (id: number) => string }) {
  return (
    <div className="flex h-full flex-col gap-3 rounded-2xl bg-night-800/70 p-4 ring-1 ring-night-700">
      <p className="flex items-center justify-between gap-2 text-xs text-ink-muted">
        <span>
          Table {f.table} · Match {f.matchNo}
        </span>
        <span>
          {f.status === 'NO_RESULT' ? 'No result' : f.status === 'PLAYED' ? 'Played' : 'To come'}
        </span>
      </p>
      {[f.home, f.away].map((id) => (
        <p key={id} className="flex items-center gap-3 text-sm font-semibold">
          <TeamBadge id={id} />
          {name(id)}
        </p>
      ))}
    </div>
  );
}
