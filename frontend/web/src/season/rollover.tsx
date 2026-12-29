// Between seasons in the room (P2-01; docs/adr/0029): during the matches the creator may have the
// rest simulated at once (P4-07); after the archive the creator starts the next season. Others
// see what they are waiting for.

import type { LeagueSettings, RetentionView } from '@arena/contracts';
import { seasonKind, seasonPurse } from '@arena/rules';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, formatLakh } from '../client';
import { useFranchises } from '../queries';
import { moveUp, summarize, toggle } from './retention';

export function SeasonCard({
  leagueId,
  seasonId,
  seasonNo,
  phase,
  isCreator,
  live,
  onStartAuction,
  settings,
}: {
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
}: {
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
      <h2 className="mb-2 text-lg font-bold">Season {seasonNo}: retention</h2>
      {!v ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : v.status === 'OPEN' ? (
        <div className="flex flex-col gap-3 text-sm" data-testid="retention-status">
          <p>
            Closes in{' '}
            <span className="font-mono font-bold" aria-live="off">
              {mm}:{String(ss).padStart(2, '0')}
            </span>{' '}
            · {v.submitted} {v.submitted === 1 ? 'owner has' : 'owners have'} submitted. Picks stay
            hidden until the window closes.
          </p>
          {v.squad.length && seasonId ? <RetentionPicker v={v} seasonId={seasonId} /> : null}
        </div>
      ) : (
        <div className="text-sm" data-testid="retention-revealed">
          <p className="mb-2">The window has closed. Everyone's picks:</p>
          <div className="overflow-x-auto rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-night-700 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                  <th className="py-1.5 pr-2">Team</th>
                  <th className="px-2 py-1.5 text-right">Kept</th>
                  <th className="py-1.5 pl-2 text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-night-700/50">
                {(v.revealed ?? []).map((r) => (
                  <tr key={r.franchiseId} className="hover:bg-night-900/40">
                    <td className="py-1.5 pr-2 font-semibold text-ink">{team(r.franchiseId)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-ink-muted">
                      {r.players.length}
                    </td>
                    <td className="py-1.5 pl-2 text-right font-semibold tabular-nums text-gold-300">
                      {r.players.length
                        ? formatLakh(r.players.reduce((s, p) => s + p.price, 0))
                        : '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-ink-muted">
            The auction offers every released player, earlier unsold players and new players.
          </p>
          {isCreator ? (
            <Button className="mt-3" disabled={!live} onClick={onStartAuction}>
              Start the season {seasonNo} auction
            </Button>
          ) : (
            <p className="mt-3 text-ink-faint">Waiting for the creator to start the auction.</p>
          )}
        </div>
      )}
    </Card>
  );
}

const ERROR_WORDS: Record<string, string> = {
  TOO_MANY_RETENTIONS: 'That is more players than you may keep.',
  TOO_MANY_CAPPED: 'At most 5 capped players.',
  TOO_MANY_UNCAPPED: 'At most 2 uncapped players.',
  PURSE_EXCEEDED: 'They cost more than your purse.',
  DUPLICATE_PLAYER: 'A player can be picked once.',
};

function RetentionPicker({ v, seasonId }: { v: RetentionView; seasonId: string }) {
  const qc = useQueryClient();
  const [picks, setPicks] = useState<number[]>(v.mine?.playerIds ?? []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(Boolean(v.mine));
  const sum = summarize(v, picks);
  const priceOf = new Map(picks.map((id, i) => [id, sum.prices[i] ?? 0]));
  const change = (next: number[]) => {
    setPicks(next);
    setSaved(false);
    setProblem(null);
  };
  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.submitRetention(seasonId, picks);
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ['retention'] });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Could not save your picks.');
    } finally {
      setBusy(false);
    }
  };
  if (v.kind === 'MEGA') {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-muted">
          No retentions in a mega auction. All players enter the auction pool.
        </p>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        <Button className="self-start" busy={busy} onClick={() => void submit()}>
          Move to next season
        </Button>
      </div>
    );
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-semibold">
        Keep up to {v.maxRetentions} players: at most 5 capped (₹18, 14, 11, 18, 14 Cr in the order
        you pick) and 2 uncapped (₹4 Cr each)
      </legend>
      <div
        className="overflow-x-auto rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700"
        data-testid="retention-squad"
      >
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-night-700 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              <th className="py-1.5 pr-2">Player</th>
              <th className="px-2 py-1.5">Role</th>
              <th className="px-2 py-1.5 text-right max-sm:hidden">Paid</th>
              <th className="py-1.5 pl-2 text-right">Keep</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-night-700/50">
            {v.squad.map((p) => {
              const on = picks.includes(p.playerId);
              const roleCls =
                p.role === 'BAT'
                  ? 'bg-sky-500/15 text-sky-300 ring-sky-500/30'
                  : p.role === 'WK'
                    ? 'bg-purple-500/15 text-purple-300 ring-purple-500/30'
                    : p.role === 'AR'
                      ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'
                      : p.role === 'PACE'
                        ? 'bg-orange-500/15 text-orange-300 ring-orange-500/30'
                        : 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30';
              return (
                <tr key={p.playerId} className={on ? 'bg-gold-400/10' : 'hover:bg-night-900/40'}>
                  <td className="py-1.5 pr-2">
                    <label className="flex min-h-8 cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => change(toggle(picks, p.playerId))}
                      />
                      <span className="font-medium text-ink">{p.name}</span>
                      {p.isOverseas ? (
                        <span className="shrink-0 rounded bg-gold-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-gold-300">
                          OS
                        </span>
                      ) : null}
                      {!p.isCapped ? (
                        <span className="shrink-0 rounded bg-night-700 px-1.5 py-0.5 text-[10px] text-ink-muted">
                          Uncapped
                        </span>
                      ) : null}
                    </label>
                  </td>
                  <td className="px-2 py-1.5">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${roleCls}`}
                    >
                      {p.role}
                    </span>
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-ink-muted max-sm:hidden">
                    {formatLakh(p.lastPrice)}
                  </td>
                  <td className="py-1.5 pl-2 text-right">
                    {on ? (
                      <span className="inline-flex items-center justify-end gap-0.5 whitespace-nowrap">
                        <span className="font-mono font-semibold text-gold-300">
                          {formatLakh(priceOf.get(p.playerId) ?? 0)}
                        </span>
                        {p.isCapped && picks.indexOf(p.playerId) > 0 ? (
                          <Button
                            variant="ghost"
                            className="max-sm:px-2!"
                            aria-label={`Pick ${p.name} earlier`}
                            onClick={() => change(moveUp(picks, p.playerId))}
                          >
                            ↑
                          </Button>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-ink-faint">–</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p data-testid="retention-summary" aria-live="polite">
        Keeping {picks.length} of {v.maxRetentions} for {formatLakh(sum.cost)} · purse left{' '}
        {formatLakh(Math.max(0, sum.purseLeft))}
        {v.rtmInMini ? ` · ${sum.rtmCards} RTM ${sum.rtmCards === 1 ? 'card' : 'cards'}` : ''}
      </p>
      {sum.errors.map((e) => (
        <p key={e} className="text-bad" role="alert">
          {ERROR_WORDS[e] ?? e}
        </p>
      ))}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      <div className="flex items-center gap-3">
        <Button disabled={!sum.canSubmit} busy={busy} onClick={submit}>
          {picks.length ? `Keep these ${picks.length}` : 'Keep nobody'}
        </Button>
        {saved ? (
          <span className="text-good" data-testid="retention-saved">
            Saved. You can change them until the window closes.
          </span>
        ) : null}
      </div>
    </fieldset>
  );
}
