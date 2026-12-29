// Between seasons in the room (P2-01; docs/adr/0029): during the matches the creator may have the
// rest simulated at once (P4-07); after the archive the creator starts the next season. Others
// see what they are waiting for.

import type { LeagueSettings, SquadsResponse } from '@arena/contracts';
import { seasonKind, seasonPurse } from '@arena/rules';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, formatLakh } from '../client';
import { useFranchises } from '../queries';
import { RetentionPicker, RetentionReveal } from './retention-screens';

export function SeasonCard({
  leagueId,
  seasonId,
  seasonNo,
  phase,
  isCreator,
  live,
  onStartAuction,
  settings,
  squads,
  myFranchise,
}: {
  /** Everyone's players, for the names of those kept. */
  squads: SquadsResponse['franchises'] | undefined;
  myFranchise: number | null;
  /** The league's settings (P3-01): the next season's kind and purse follow them. */
  settings?: LeagueSettings | undefined;
  leagueId: string;
  seasonNo: number;
  phase: string;
  isCreator: boolean;
  live: boolean;
  seasonId: string | null;
  /** The creator starts this season's auction once retention has closed (P2-05). */
  onStartAuction: () => void;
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
  // The next season is created from the league's settings as they are then.
  const kind =
    seasonKind(next, settings?.megaEvery ?? 3) === 'MEGA' ? 'mega auction' : 'mini auction';
  const purse = seasonPurse(next, settings?.purseBase, settings?.purseGrowth);

  if (phase === 'LEAGUE_STAGE' || phase === 'PLAYOFFS')
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="font-bold">Season {seasonNo} is under way</h2>
            <p className="text-sm text-ink-muted">
              {isCreator && confirming
                ? `Simulate every match of season ${seasonNo} still to play, now? Owners who are not here are covered by the AI, and matches being played over by over finish at once. The table, champion and awards are written as usual.`
                : `After the Final come the champion and the awards; then the creator starts season ${next}. Squads carry over.`}
            </p>
          </div>
          {!isCreator ? null : confirming ? (
            <div className="flex flex-wrap gap-2">
              <Button busy={busy} onClick={() => run(() => api.finishSeason(leagueId))}>
                Simulate the rest of season {seasonNo}
              </Button>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="secondary" disabled={!live} onClick={() => setConfirming(true)}>
              Simulate the rest…
            </Button>
          )}
        </div>
        {problem ? (
          <div className="mt-3">
            <Alert tone="error">{problem}</Alert>
          </div>
        ) : null}
      </Card>
    );
  if (phase === 'ARCHIVED')
    return (
      <Card>
        <h2 className="mb-2 text-lg font-bold">Season {seasonNo} is over</h2>
        <p className="mb-3 text-sm text-ink-muted">
          Season {next} is a {kind}. Every franchise gets a purse of {formatLakh(purse)}
          {kind === 'mega auction'
            ? '. Nobody is retained: every player goes back into the auction.'
            : ', keeps its squad for now, and then chooses whom to retain.'}{' '}
          Settings can still change until it starts.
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
      <RetentionStatus
        seasonId={seasonId}
        seasonNo={seasonNo}
        isCreator={isCreator}
        live={live}
        onStartAuction={onStartAuction}
        squads={squads}
        myFranchise={myFranchise}
      />
    );
  return null;
}

/**
 * The retention window (P2-02, P2-03): the countdown and how many owners have submitted; for an
 * owner, their squad to choose from (checked with the same rules as the server); after the
 * close, everyone's picks.
 */
function RetentionStatus({
  seasonId,
  seasonNo,
  isCreator,
  live,
  onStartAuction,
  squads,
  myFranchise,
}: {
  squads: SquadsResponse['franchises'] | undefined;
  myFranchise: number | null;
  seasonId: string | null;
  seasonNo: number;
  isCreator: boolean;
  live: boolean;
  onStartAuction: () => void;
}) {
  const q = useQuery({
    queryKey: ['retention', seasonId],
    queryFn: () => api.retention(seasonId as string),
    enabled: Boolean(seasonId),
  });
  const teams = useFranchises();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const v = q.data;
  const left = v ? Math.max(0, v.deadline - now) : 0;
  const mm = Math.floor(left / 60_000);
  const ss = Math.floor((left % 60_000) / 1000);
  const team = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Season {seasonNo}: retention</h2>
        {v?.status === 'OPEN' ? (
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            Closes in
            <span
              className={`rounded-lg bg-night-800 px-2.5 py-1 text-lg font-bold tabular-nums ring-1 ring-night-700 ${left < 60_000 ? 'text-bad' : 'text-gold-300'}`}
              aria-live="off"
            >
              {mm}:{String(ss).padStart(2, '0')}
            </span>
          </p>
        ) : v && isCreator ? (
          <Button disabled={!live} onClick={onStartAuction}>
            Start the season {seasonNo} auction
          </Button>
        ) : null}
      </div>
      {!v ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : v.status === 'OPEN' ? (
        <div className="flex flex-col gap-4 text-sm" data-testid="retention-status">
          <p className="text-ink-muted">
            {v.submitted} {v.submitted === 1 ? 'owner has' : 'owners have'} submitted. Picks stay
            hidden until the window closes.
          </p>
          {v.squad.length && seasonId ? <RetentionPicker v={v} seasonId={seasonId} /> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-sm" data-testid="retention-revealed">
          <p className="text-ink-muted">
            The window has closed. The auction offers every released player, earlier unsold players
            and new players.
            {isCreator ? '' : ' Waiting for the creator to start the auction.'}
          </p>
          <RetentionReveal
            revealed={v.revealed ?? []}
            names={
              new Map(
                (squads ?? []).flatMap((f) =>
                  f.players.map((p): [number, string] => [p.playerId, p.name]),
                ),
              )
            }
            mine={myFranchise}
            team={team}
          />
        </div>
      )}
    </Card>
  );
}
