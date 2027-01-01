// The league stage in the room (P4-03; docs/adr/0043): the creator starts the matches once and may
// pause them; each matchday, owners playing set their lineup (3 minutes) and press Ready (45
// seconds), then the matches are played. Owners who are away get their last lineup or the AI's,
// and the AI covers their side.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { HandMatchCard } from './hand';
import { resultLine, STAGE_WORDS } from './lineup';
import { LineupEditor } from './lineup-editor';
import { OpponentPreview, useScouting } from './scouting';
import { TeamBadge } from './team-badge';
import { TimedCard } from './timed-card';

const clock = (ms: number) => {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function MatchesCard({
  seasonId,
  seasonNo,
  isCreator,
  live,
  onOpen3d,
}: {
  seasonId: string;
  seasonNo: number;
  isCreator: boolean;
  live: boolean;
  /** Opens my match in 3D: the room shows it. */
  onOpen3d: (matchNo: number) => void;
}) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['matches', seasonId], queryFn: () => api.matches(seasonId) });
  const teams = useFranchises();
  const name = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [reviewMatchNo, setReviewMatchNo] = useState<number | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['matches', seasonId] });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const v = q.data;
  const scout = useScouting(seasonId, v?.status === 'NOT_STARTED' ? 0 : (v?.matchday ?? 0));
  const activePlayingMatch =
    v?.step === 'PLAYING' && v.live.length
      ? (v.me?.fixture?.matchNo ?? v.live[0]?.matchNo ?? null)
      : null;
  // Next match: back to the matchday, which the server may have moved on already.
  const nextMatch = () => {
    setReviewMatchNo(null);
    void qc.invalidateQueries({ queryKey: ['matches', seasonId] });
  };
  const in3d = v?.live.some((m) => m.matchNo === activePlayingMatch && m.game === 'THREED');
  useEffect(() => {
    // A match in 3D tells its result itself.
    if (activePlayingMatch !== null) setReviewMatchNo(in3d ? null : activePlayingMatch);
  }, [activePlayingMatch, in3d]);
  if (!v)
    return (
      <Card>
        <p className="text-sm text-ink-muted">Loading the matches…</p>
      </Card>
    );
  const me = v.me;
  return (
    <Card>
      <div data-testid="matches">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">
            Season {seasonNo}: {v.matchday > v.leagueMatchdays ? 'playoffs' : 'league stage'}
          </h2>
          {isCreator && (v.status === 'RUNNING' || v.status === 'PAUSED') ? (
            <Button
              variant="secondary"
              className="text-sm"
              disabled={!live}
              busy={busy}
              onClick={() => run(() => api.pauseMatches(seasonId, v.status === 'RUNNING'))}
            >
              {v.status === 'RUNNING' ? (
                <Pause size={16} aria-hidden="true" />
              ) : (
                <Play size={16} aria-hidden="true" />
              )}
              {v.status === 'RUNNING' ? 'Pause the matches' : 'Continue the matches'}
            </Button>
          ) : null}
        </div>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {v.status === 'NOT_STARTED' ? (
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-ink-muted">
              {v.leagueMatchdays} league matchdays, then 3 playoff matchdays. Each one: lineups (
              {clock(180_000)}), a ready check, then the matches. Owners who are away get their last
              lineup or the AI's, and the AI plays for them.
            </p>
            {isCreator ? (
              <Button
                className="self-start"
                data-guide="start-matches"
                disabled={!live}
                busy={busy}
                onClick={() => run(() => api.startMatches(seasonId))}
              >
                Start the matches
              </Button>
            ) : (
              <p className="text-ink-faint">Waiting for the creator to start the matches.</p>
            )}
          </div>
        ) : v.status === 'DONE' ? (
          <p className="text-sm text-ink-muted" data-testid="matches-done">
            Every match of the season has been played. The table and the champion are in the Table
            tab.
          </p>
        ) : (
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-3 rounded-2xl bg-night-800/50 p-4 ring-1 ring-night-700">
              <p data-testid="matches-step">
                <span className="text-base font-bold">
                  Matchday {v.matchday} of {v.matchdays}
                  {v.matchday > v.leagueMatchdays ? ' (playoffs)' : ''}
                </span>
                <span className="text-ink-muted">
                  {' '}
                  ·{' '}
                  {v.status === 'PAUSED'
                    ? 'Paused'
                    : v.step === 'LINEUPS'
                      ? `Lineups close in ${clock((v.deadline ?? now) - now)}`
                      : v.step === 'PLAYING'
                        ? 'Matches being played'
                        : `Ready check: ${clock((v.deadline ?? now) - now)}`}
                  {v.playing
                    ? ` · ${v.step === 'LINEUPS' ? v.submitted : v.ready} of ${v.playing} ${v.playing === 1 ? 'owner' : 'owners'} ${v.step === 'LINEUPS' ? 'submitted' : 'ready'}`
                    : ''}
                </span>
              </p>
              <Steps now={v.step} />
            </div>
            {v.results.length
              ? (() => {
                  const lastDay = Math.max(...v.results.map((r) => r.matchday));
                  const mine = v.results.find(
                    (r) =>
                      r.matchday === lastDay &&
                      (r.home === me?.franchiseId || r.away === me?.franchiseId),
                  );
                  if (!mine) return null;
                  const won = mine.winner === me?.franchiseId;
                  return (
                    <p
                      className={`rounded-xl px-4 py-2.5 ring-1 ${won ? 'bg-good/10 ring-good/30' : 'bg-night-800/50 ring-night-700'}`}
                    >
                      <span className={`font-bold ${won ? 'text-good' : 'text-ink-muted'}`}>
                        Your last match, {won ? 'won' : mine.winner === null ? 'no result' : 'lost'}
                        :
                      </span>{' '}
                      {resultLine(mine, name)}
                    </p>
                  );
                })()
              : null}
            {me?.fixture ? (
              <>
                <div className="flex items-center gap-3">
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-ink-muted">
                    <TeamBadge id={me.franchiseId} />
                    <span aria-hidden="true">v</span>
                    <TeamBadge id={me.fixture.opponent} />
                  </span>
                  <p className="text-base font-bold">
                    You play {name(me.fixture.opponent)}
                    {me.fixture.stage === 'LEAGUE'
                      ? ` (${me.fixture.home ? 'home' : 'away'})`
                      : ` in the ${STAGE_WORDS[me.fixture.stage]}`}
                    .
                  </p>
                </div>
                {scout?.opponent && v.step !== 'PLAYING' && reviewMatchNo === null ? (
                  <OpponentPreview o={scout.opponent} name={name} />
                ) : null}
                {v.step === 'LINEUPS' && reviewMatchNo === null ? (
                  <LineupEditor
                    key={`${v.matchday}`}
                    v={v}
                    seasonId={seasonId}
                    live={live}
                    scout={scout}
                  />
                ) : v.step === 'PLAYING' ? (
                  <p className="text-ink-muted">
                    {in3d
                      ? 'Your match is below, in 3D.'
                      : me.mode === 'THREED'
                        ? 'Your opponent chose hand cricket, so you play that: pick a number for every ball.'
                        : me.mode === 'TACTICAL'
                          ? 'Your match is below: pick a number for every ball.'
                          : 'Your match has been played; the matchday ends when every match is over.'}
                  </p>
                ) : me.isReady ? (
                  <p className="text-good">
                    You are ready
                    {me.mode === 'THREED'
                      ? ' to play in 3D'
                      : me.mode === 'TACTICAL'
                        ? ' to play hand cricket'
                        : ' (quick simulation)'}
                    . The matches start when the check ends.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <p className="text-ink-muted">
                      How do you want to play this match? In 3D you bat and bowl yourself, 5 overs a
                      side. In hand cricket you pick a number for every ball, 20 overs a side. Or
                      let it be simulated. All three count the same. Against another owner it is in
                      3D only if you both choose 3D. If you choose nothing, the AI covers your side.
                    </p>
                    <div data-guide="play" className="flex flex-wrap gap-2 self-start">
                      <Button
                        disabled={!live}
                        busy={busy}
                        onClick={() => run(() => api.ready(seasonId, 'THREED'))}
                      >
                        Play in 3D
                      </Button>
                      <Button
                        disabled={!live}
                        busy={busy}
                        onClick={() => run(() => api.ready(seasonId, 'TACTICAL'))}
                      >
                        Play hand cricket
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={!live}
                        busy={busy}
                        onClick={() => run(() => api.ready(seasonId, 'QUICK'))}
                      >
                        Simulate quickly
                      </Button>
                    </div>
                  </div>
                )}
              </>
            ) : me ? (
              <p className="text-ink-muted">Your team rests on this matchday.</p>
            ) : null}
          </div>
        )}
        {v.step === 'LINEUPS' && reviewMatchNo !== null ? (
          <div className="mt-3">
            <HandMatchCard
              seasonId={seasonId}
              matchNo={reviewMatchNo}
              name={name}
              live={live}
              onNext={nextMatch}
              closable
            />
          </div>
        ) : v.step === 'PLAYING' && v.live.length ? (
          <div className="mt-3 flex flex-col gap-3">
            {v.live.map((m) =>
              m.game === 'THREED' ? (
                <TimedCard
                  key={m.matchNo}
                  seasonId={seasonId}
                  matchNo={m.matchNo}
                  name={name}
                  live={live}
                  onOpen={() => onOpen3d(m.matchNo)}
                />
              ) : (
                <HandMatchCard
                  key={m.matchNo}
                  seasonId={seasonId}
                  matchNo={m.matchNo}
                  name={name}
                  live={live}
                  onNext={nextMatch}
                />
              ),
            )}
          </div>
        ) : null}
      </div>
    </Card>
  );
}

const STEPS = [
  ['LINEUPS', 'Lineups'],
  ['READY', 'Ready check'],
  ['PLAYING', 'Matches'],
] as const;

/** Where the matchday is: lineups, ready check, matches. */
function Steps({ now }: { now: (typeof STEPS)[number][0] | null }) {
  const at = STEPS.findIndex(([id]) => id === now);
  return (
    <ol className="grid grid-cols-3 gap-2 text-xs" aria-label="Steps of the matchday">
      {STEPS.map(([id, label], i) => (
        <li
          key={id}
          aria-current={i === at ? 'step' : undefined}
          className={`border-t-4 pt-1.5 ${i <= at ? 'border-gold-400' : 'border-night-700'} ${i === at ? 'font-bold text-gold-300' : 'text-ink-muted'}`}
        >
          {label}
        </li>
      ))}
    </ol>
  );
}
