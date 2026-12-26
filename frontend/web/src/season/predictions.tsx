// Match predictions in the room (docs/adr/0074): pick winners before the matches start, see
// everyone's picks once they have, and the season's leaderboard. Points only.
import type { Predictions } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Card, ScrollX } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { STAGE_WORDS } from './lineup';
import { bestPredictors, latestClosed, openDays } from './predictions-view';

// Under 'matches', so everything that refreshes the matches refreshes these too.
const query = (seasonId: string) => ({
  queryKey: ['matches', 'predictions', seasonId],
  queryFn: () => api.predictions(seasonId),
});

export function useBestPredictors(seasonId: string): Predictions['table'] {
  return bestPredictors(useQuery(query(seasonId)).data?.table ?? []);
}

export function PredictionsCard({ seasonId, live }: { seasonId: string; live: boolean }) {
  const qc = useQueryClient();
  const q = useQuery(query(seasonId));
  const teams = useFranchises();
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  const name = (id: number) => team(id)?.name ?? `Franchise ${id}`;
  const [busy, setBusy] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const v = q.data;
  if (!v || (!v.open.length && !v.table.length)) return null;
  const pick = async (matchNo: number, franchiseId: number) => {
    setBusy(matchNo);
    setProblem(null);
    try {
      await api.predict(seasonId, matchNo, franchiseId);
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Could not save your pick. Try again.');
    } finally {
      await qc.invalidateQueries({ queryKey: query(seasonId).queryKey });
      setBusy(null);
    }
  };
  const { next, later } = openDays(v.open);
  const closed = latestClosed(v.closed);
  const matches = (list: Predictions['open']) => (
    <ul className="grid gap-2.5 sm:grid-cols-2">
      {list.map((m) => (
        <li key={m.matchNo} className="rounded-xl bg-night-800/70 p-3 ring-1 ring-night-700/80">
          <fieldset disabled={!live || busy !== null}>
            <legend className="mb-2 text-xs text-ink-muted">
              {name(m.home)} v {name(m.away)}
              {m.stage === 'LEAGUE' ? '' : ` · ${STAGE_WORDS[m.stage]}`}
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {[m.home, m.away].map((id) => {
                const mine = m.mine === id;
                const barred = m.onlyTeam !== null && id !== m.onlyTeam;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={mine}
                    aria-label={`${team(id)?.shortCode ?? ''} ${name(id)} to win`}
                    disabled={barred}
                    onClick={() => pick(m.matchNo, id)}
                    className={`min-h-11 rounded-lg px-3 font-semibold ring-1 ${
                      mine
                        ? 'bg-gold-400 text-night-950 ring-gold-400'
                        : 'bg-night-900 text-ink ring-night-700 hover:ring-gold-400/60 disabled:text-ink-muted disabled:hover:ring-night-700'
                    }`}
                  >
                    {mine ? <span aria-hidden="true">✓ </span> : null}
                    {team(id)?.shortCode ?? name(id)}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {m.onlyTeam !== null ? (
            <p className="mt-2 text-xs text-ink-muted">Your match: you can only back your team.</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
  return (
    <Card>
      <div className="flex flex-col gap-4 text-sm" data-testid="predictions">
        <div>
          <h2 className="text-lg font-bold">Match predictions</h2>
          <p className="text-ink-muted">
            Who wins? A right pick is 1 point, 2 in the playoffs. For fun only: it changes nothing
            in the season.
          </p>
        </div>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {next ? (
          <div className="flex flex-col gap-2">
            <h3 className="font-semibold">
              Matchday {next.matchday}: pick before the matches start
            </h3>
            {matches(next.matches)}
            {later.length ? (
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-gold-300">
                  Pick later matchdays now
                </summary>
                <div className="flex flex-col gap-3">
                  {later.map((d) => (
                    <div key={d.matchday}>
                      <h4 className="mb-1 font-semibold">Matchday {d.matchday}</h4>
                      {matches(d.matches)}
                    </div>
                  ))}
                </div>
              </details>
            ) : null}
          </div>
        ) : null}
        {closed.length ? (
          <div data-testid="predictions-closed">
            <h3 className="mb-1 font-semibold">Everyone's picks, matchday {closed[0]?.matchday}</h3>
            <ul className="flex flex-col gap-2">
              {closed.map((m) => (
                <li key={m.matchNo} className="rounded-xl bg-night-800/70 p-3">
                  <p className="font-medium">
                    {name(m.home)} v {name(m.away)}
                    {m.winner ? '' : ' (not over yet)'}
                  </p>
                  <p className="text-ink-muted">
                    {m.picks
                      .map(
                        (p) =>
                          `${p.isMe ? 'You' : p.ownerName}: ${team(p.pick)?.shortCode ?? name(p.pick)}${m.winner ? (p.pick === m.winner ? ' ✓' : ' ✗') : ''}`,
                      )
                      .join(' · ')}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {v.table.length ? (
          <ScrollX label="Predictions leaderboard">
            <table className="w-full text-left" data-testid="predictions-table">
              <thead className="border-b border-night-700 text-xs text-ink-faint">
                <tr>
                  <th className="py-1.5 pr-2">#</th>
                  <th className="py-1.5">Name</th>
                  <th className="px-2 py-1.5 text-right">Right</th>
                  <th className="py-1.5 pl-2 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-night-700/50">
                {v.table.map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat
                  <tr key={i} className={r.isMe ? 'font-semibold text-gold-300' : ''}>
                    <td className="py-2 pr-2 tabular-nums">{r.rank}</td>
                    <td className="py-2">
                      {r.ownerName}
                      {r.isMe ? ' (you)' : ''}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {r.right} of {r.picked}
                    </td>
                    <td className="py-2 pl-2 text-right font-semibold tabular-nums">{r.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollX>
        ) : null}
      </div>
    </Card>
  );
}
