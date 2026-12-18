// Between seasons in the room (P2-01; docs/adr/0029): the creator ends a season that has no
// matches yet (until Phase 4 builds them; owner decision) and starts the next one. Others see
// what they are waiting for.
import { seasonKind, seasonPurse } from '@arena/rules';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, formatLakh } from '../client';

export function SeasonCard({
  leagueId,
  seasonId,
  seasonNo,
  phase,
  isCreator,
  live,
}: {
  leagueId: string;
  seasonNo: number;
  phase: string;
  isCreator: boolean;
  live: boolean;
  seasonId: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      setConfirming(false);
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const next = seasonNo + 1;
  // The league's settings decide these on the server; these are the defaults, shown as a guide.
  const kind = seasonKind(next) === 'MEGA' ? 'mega auction' : 'mini auction';

  if (phase === 'LEAGUE_STAGE')
    return (
      <Card>
        <h2 className="mb-2 text-lg font-bold">Season {seasonNo}: squads are set</h2>
        <p className="mb-3 text-sm text-ink-muted">
          Matches arrive in a later update. Until then the creator can end the season without
          matches and start season {next}. Squads carry over.
        </p>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {!isCreator ? (
          <p className="text-sm text-ink-faint">Waiting for the creator.</p>
        ) : confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="w-full text-sm">
              End season {seasonNo} with no matches and no champion? This cannot be undone.
            </p>
            <Button
              variant="danger"
              busy={busy}
              onClick={() => run(() => api.endSeasonEarly(leagueId))}
            >
              End season {seasonNo}
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="secondary" disabled={!live} onClick={() => setConfirming(true)}>
            End season {seasonNo} without matches…
          </Button>
        )}
      </Card>
    );
  if (phase === 'ARCHIVED')
    return (
      <Card>
        <h2 className="mb-2 text-lg font-bold">Season {seasonNo} is over</h2>
        <p className="mb-3 text-sm text-ink-muted">
          Season {next} is a {kind}. Every franchise gets a purse of {formatLakh(seasonPurse(next))}{' '}
          (by default), keeps its squad for now, and then chooses whom to retain.
        </p>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {isCreator ? (
          <Button disabled={!live} busy={busy} onClick={() => run(() => api.nextSeason(leagueId))}>
            Start season {next}
          </Button>
        ) : (
          <p className="text-sm text-ink-faint">Waiting for the creator to start season {next}.</p>
        )}
      </Card>
    );
  if (phase === 'RETENTION') return <RetentionStatus seasonId={seasonId} seasonNo={seasonNo} />;
  return null;
}

/**
 * The retention window as everyone sees it (P2-02): when it closes, how many owners have
 * submitted, and everyone's picks once revealed. Choosing players comes with P2-03.
 */
function RetentionStatus({ seasonId, seasonNo }: { seasonId: string | null; seasonNo: number }) {
  const q = useQuery({
    queryKey: ['retention', seasonId],
    queryFn: () => api.retention(seasonId as string),
    enabled: Boolean(seasonId),
  });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const v = q.data;
  const left = v ? Math.max(0, v.deadline - now) : 0;
  const mm = Math.floor(left / 60_000);
  const ss = Math.floor((left % 60_000) / 1000);
  return (
    <Card>
      <h2 className="mb-2 text-lg font-bold">Season {seasonNo}: retention</h2>
      {!v ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : v.status === 'OPEN' ? (
        <div className="flex flex-col gap-1 text-sm" data-testid="retention-status">
          <p>
            Each owner keeps up to {v.maxRetentions} players. Picks stay hidden until the window
            closes.
          </p>
          <p>
            Closes in{' '}
            <span className="font-mono font-bold" aria-live="off">
              {mm}:{String(ss).padStart(2, '0')}
            </span>{' '}
            · {v.submitted} {v.submitted === 1 ? 'owner has' : 'owners have'} submitted
          </p>
          {v.mine ? (
            <p className="text-ink-muted">
              You keep {v.mine.playerIds.length} for {formatLakh(v.mine.cost)}.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="text-sm" data-testid="retention-revealed">
          <p className="mb-2">The window has closed. Everyone's picks:</p>
          <ul className="flex flex-col gap-1 text-ink-muted">
            {(v.revealed ?? []).map((r) => (
              <li key={r.franchiseId}>
                Franchise {r.franchiseId}: {r.players.length}{' '}
                {r.players.length === 1 ? 'player' : 'players'} kept
                {r.players.length
                  ? ` (${formatLakh(r.players.reduce((s, p) => s + p.price, 0))})`
                  : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
