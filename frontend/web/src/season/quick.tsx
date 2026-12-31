// Quick match (docs/adr/0072): hand cricket over 5 overs a side with the squads as they are, against
// the computer or a friend. It counts for nothing: not the table, the statistics or the ratings.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Team } from '../auction/panel';
import { api } from '../client';
import { TimedMatch } from '../timed/timed';
import { HandCard } from './hand';
import { myQuick } from './quick-view';

export function QuickCard({
  leagueId,
  myFranchise,
  teams,
  owners,
  live,
}: {
  leagueId: string;
  myFranchise: number | null;
  teams: Team[];
  /** Each franchise's owner, for those with one. */
  owners: Map<number, string>;
  live: boolean;
}) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['quick', leagueId], queryFn: () => api.quickMatches(leagueId) });
  const [opponent, setOpponent] = useState<number | null>(null);
  const [trial, setTrial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!q.data || myFranchise === null) return null;
  const name = (id: number) => teams.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
    } finally {
      await qc.invalidateQueries({ queryKey: ['quick', leagueId] });
      setBusy(false);
    }
  };
  const m = myQuick(q.data.matches, myFranchise);
  const others = teams
    .filter((t) => t.franchiseId !== myFranchise)
    .sort((a, b) => Number(owners.has(b.franchiseId)) - Number(owners.has(a.franchiseId)));
  const chosen = opponent ?? others[0]?.franchiseId ?? null;
  const leave = m ? () => run(() => api.endQuick(leagueId, m.host)) : async () => {};
  return (
    <Card>
      <div className="flex flex-col gap-3 text-sm" data-testid="quick">
        <div>
          <h2 className="text-lg font-bold">
            {!m && trial ? 'Bat and bowl with timing' : 'Quick match'}
          </h2>
          <p className="text-ink-muted">
            {!m && trial
              ? 'A trial: 2 overs a side against the computer. Nothing counts and nothing is kept.'
              : '5 overs a side, just for fun. It does not count in the table or the records.'}
          </p>
        </div>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {!m && trial ? (
          <TimedMatch onClose={() => setTrial(false)} />
        ) : !m ? (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex min-w-0 flex-1 flex-col gap-1 font-medium">
                Play against
                <select
                  className="min-h-11 w-full rounded-xl bg-night-900 px-3 ring-1 ring-night-500"
                  value={chosen ?? ''}
                  onChange={(e) => setOpponent(Number(e.target.value))}
                >
                  {others.map((t) => (
                    <option key={t.franchiseId} value={t.franchiseId}>
                      {t.name} ({owners.get(t.franchiseId) ?? 'computer'})
                    </option>
                  ))}
                </select>
              </label>
              <Button
                disabled={!live || chosen === null}
                busy={busy}
                onClick={() => run(() => api.startQuick(leagueId, chosen as number))}
              >
                {chosen !== null && owners.has(chosen) ? 'Ask to play' : 'Play now'}
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-night-900 p-3 ring-1 ring-night-700">
              <div className="min-w-0 flex-1 basis-56">
                <h3 className="font-bold">New, on trial: bat and bowl with timing</h3>
                <p className="text-ink-muted">
                  2 overs a side against the computer. Hit the ball as it arrives; stop the meter to
                  bowl.
                </p>
              </div>
              <Button variant="secondary" onClick={() => setTrial(true)}>
                Try it
              </Button>
            </div>
          </>
        ) : m.status === 'INVITED' ? (
          <div className="flex flex-col gap-3">
            <p className="font-semibold">
              {m.host === myFranchise
                ? `Waiting for ${owners.get(m.guest) ?? name(m.guest)} to answer…`
                : `${owners.get(m.host) ?? name(m.host)} (${name(m.host)}) asks you for a quick match.`}
            </p>
            <div className="flex gap-2">
              {m.guest === myFranchise ? (
                <Button
                  disabled={!live}
                  busy={busy}
                  onClick={() => run(() => api.acceptQuick(leagueId, m.host))}
                >
                  Play
                </Button>
              ) : null}
              <Button variant="secondary" busy={busy} onClick={leave}>
                {m.host === myFranchise ? 'Take it back' : 'Not now'}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <HandCard
              key={`${m.host}-${m.createdAt}`}
              source={{
                key: ['quick-hand', leagueId, m.host, m.createdAt],
                title: 'Quick match',
                view: () => api.quick(leagueId, m.host),
                toss: (b) => api.quickToss(leagueId, m.host, b),
                pick: (ball, pick, danger) => api.quickPick(leagueId, m.host, ball, pick, danger),
                bowler: (id) => api.quickBowler(leagueId, m.host, id),
                team: (change) => api.quickTeam(leagueId, m.host, change),
              }}
              next="Close"
              name={name}
              live={live}
              onNext={leave}
            />
            {m.status === 'PLAYING' ? (
              <Button className="self-start" variant="ghost" busy={busy} onClick={leave}>
                Leave the quick match
              </Button>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}
