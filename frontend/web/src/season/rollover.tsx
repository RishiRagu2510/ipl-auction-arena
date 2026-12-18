// Between seasons in the room (P2-01; docs/adr/0029): the creator ends a season that has no
// matches yet (until Phase 4 builds them; owner decision) and starts the next one. Others see
// what they are waiting for.
import { seasonKind, seasonPurse } from '@arena/rules';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useState } from 'react';
import { api, formatLakh } from '../client';

export function SeasonCard({
  leagueId,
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
  if (phase === 'RETENTION')
    return (
      <Card>
        <h2 className="mb-2 text-lg font-bold">Season {seasonNo}: retention</h2>
        <p className="text-sm text-ink-muted">
          Each franchise will choose the players it keeps here. Squads below are carried over from
          last season; purses are this season's.
        </p>
      </Card>
    );
  return null;
}
