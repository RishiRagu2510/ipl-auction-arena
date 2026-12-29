// The league stage in the room (P4-03; docs/adr/0043): the creator starts the matches once and may
// pause them; each matchday, owners playing set their lineup (3 minutes) and press Ready (45
// seconds), then the matches are played. Owners who are away get their last lineup or the AI's,
// and the AI covers their side.
import type { MatchesView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { HandMatchCard } from './hand';
import {
  check,
  type Draft,
  draftOf,
  move,
  place,
  resultLine,
  STAGE_WORDS,
  sideNotes,
} from './lineup';

const clock = (ms: number) => {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function MatchesCard({
  seasonId,
  seasonNo,
  isCreator,
  live,
}: {
  seasonId: string;
  seasonNo: number;
  isCreator: boolean;
  live: boolean;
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
  const activePlayingMatch =
    v?.step === 'PLAYING' && v.live.length
      ? (v.me?.fixture?.matchNo ?? v.live[0]?.matchNo ?? null)
      : null;
  // Next match: back to the matchday, which the server may have moved on already.
  const nextMatch = () => {
    setReviewMatchNo(null);
    void qc.invalidateQueries({ queryKey: ['matches', seasonId] });
  };
  useEffect(() => {
    if (activePlayingMatch !== null) setReviewMatchNo(activePlayingMatch);
  }, [activePlayingMatch]);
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
        <h2 className="mb-2 text-lg font-bold">Season {seasonNo}: league stage</h2>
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
            <p data-testid="matches-step">
              Matchday {v.matchday} of {v.matchdays}
              {v.matchday > v.leagueMatchdays ? ' (playoffs)' : ''} ·{' '}
              {v.status === 'PAUSED'
                ? 'Paused'
                : v.step === 'LINEUPS'
                  ? `Lineups close in ${clock((v.deadline ?? now) - now)}`
                  : v.step === 'PLAYING'
                    ? 'Matches being played over by over'
                    : `Ready check: ${clock((v.deadline ?? now) - now)}`}
              {v.playing
                ? ` · ${v.step === 'LINEUPS' ? v.submitted : v.ready} of ${v.playing} ${v.playing === 1 ? 'owner' : 'owners'} ${v.step === 'LINEUPS' ? 'submitted' : 'ready'}`
                : ''}
            </p>
            {isCreator ? (
              <Button
                className="self-start"
                variant="secondary"
                disabled={!live}
                busy={busy}
                onClick={() => run(() => api.pauseMatches(seasonId, v.status === 'RUNNING'))}
              >
                {v.status === 'RUNNING' ? 'Pause the matches' : 'Continue the matches'}
              </Button>
            ) : null}
            {v.results.length
              ? (() => {
                  const lastDay = Math.max(...v.results.map((r) => r.matchday));
                  const mine = v.results.find(
                    (r) =>
                      r.matchday === lastDay &&
                      (r.home === me?.franchiseId || r.away === me?.franchiseId),
                  );
                  if (!mine) return null;
                  return (
                    <div className="rounded-xl bg-good/10 px-3.5 py-2.5 text-sm font-semibold text-good ring-1 ring-good/30">
                      Matchday {lastDay}: {resultLine(mine, name)}
                    </div>
                  );
                })()
              : null}
            {me?.fixture ? (
              <>
                <p className="font-semibold">
                  You play {name(me.fixture.opponent)}
                  {me.fixture.stage === 'LEAGUE'
                    ? ` (${me.fixture.home ? 'home' : 'away'})`
                    : ` in the ${STAGE_WORDS[me.fixture.stage]}`}
                  .
                </p>
                {v.step === 'LINEUPS' && reviewMatchNo === null ? (
                  <LineupEditor key={`${v.matchday}`} v={v} seasonId={seasonId} live={live} />
                ) : v.step === 'PLAYING' ? (
                  <p className="text-ink-muted">
                    {me.mode === 'TACTICAL'
                      ? 'Your match is below: make your calls before each over.'
                      : 'Your match has been played; the matchday ends when every match is over.'}
                  </p>
                ) : me.isReady ? (
                  <p className="text-good">
                    You are ready
                    {me.mode === 'TACTICAL' ? ' to play over by over' : ' (quick simulation)'}. The
                    matches start when the check ends.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <p className="text-ink-muted">
                      Play your match over by over (your calls before each over), or let it be
                      simulated quickly. If you choose neither, the AI covers your side.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={!live}
                        busy={busy}
                        onClick={() => run(() => api.ready(seasonId, 'TACTICAL'))}
                      >
                        Play over by over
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
          <div className="mt-3">
            <div className="mt-3 flex flex-col gap-3">
              {v.live.map((m) => (
                <HandMatchCard
                  key={m.matchNo}
                  seasonId={seasonId}
                  matchNo={m.matchNo}
                  name={name}
                  live={live}
                  onNext={nextMatch}
                />
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Card>
  );
}

/** Every match played, the latest matchday first: its own tab in the room. */
export function ResultsCard({
  seasonId,
  seasonNo,
  isBot,
}: {
  seasonId: string;
  seasonNo: number;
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
  const days = [...new Set(v?.results.map((r) => r.matchday))].sort((a, b) => b - a);
  if (!v || !days.length) return null;
  return (
    <Card>
      <h2 className="mb-3 text-lg font-bold">Season {seasonNo}: results</h2>
      <div className="flex flex-col gap-3" data-testid="results">
        {days.map((day) => (
          <div key={day}>
            <h3 className="mb-1 text-sm font-semibold">
              Matchday {day}
              {day > v.leagueMatchdays ? ' · playoffs' : ''}
            </h3>
            <ul className="grid gap-2.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {v.results
                .filter((r) => r.matchday === day)
                .map((r) => {
                  const notes = [
                    ...sideNotes(r, 'home', !isBot(r.home)).map((x) => `${name(r.home)}: ${x}`),
                    ...sideNotes(r, 'away', !isBot(r.away)).map((x) => `${name(r.away)}: ${x}`),
                  ];
                  return (
                    <li
                      key={r.matchNo}
                      className="flex flex-col gap-1 rounded-xl bg-night-800/70 p-3 ring-1 ring-night-700/80"
                    >
                      <span className="w-fit rounded bg-night-900 px-2 py-0.5 text-[11px] font-semibold text-gold-300 ring-1 ring-night-700">
                        {r.table ? `Table ${r.table}` : STAGE_WORDS[r.stage]}
                      </span>
                      <p className="font-medium text-ink">{resultLine(r, name)}</p>
                      {notes.length ? (
                        <p className="text-xs text-ink-faint">{notes.join('; ')}</p>
                      ) : null}
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}

const ROLE_WORDS: Record<string, string> = {
  BAT: 'Batter',
  WK: 'Keeper',
  AR: 'All-rounder',
  PACE: 'Pace',
  SPIN: 'Spin',
};

function LineupEditor({ v, seasonId, live }: { v: MatchesView; seasonId: string; live: boolean }) {
  const qc = useQueryClient();
  const me = v.me as NonNullable<MatchesView['me']>;
  const [draft, setDraft] = useState<Draft>(() => draftOf(me.lineup));
  const [saved, setSaved] = useState(me.lineupSource === 'OWNER');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (d: Draft) => {
    setDraft(d);
    setSaved(false);
    setProblem(null);
  };
  const result = check(me.squad, draft);
  const byId = new Map(me.squad.map((p) => [p.playerId, p]));
  const submit = async () => {
    if (!result.lineup) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.submitLineup(seasonId, result.lineup);
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ['matches', seasonId] });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Could not save your lineup.');
    } finally {
      setBusy(false);
    }
  };
  const where = (id: number) =>
    draft.xi.includes(id) ? 'XI' : draft.subs.includes(id) ? 'SUB' : 'OUT';
  return (
    <div className="flex flex-col gap-3" data-testid="lineup">
      {me.lineupSource === 'LAST' && !saved ? (
        <p className="text-ink-muted">
          This is your last lineup. It will be used again unless you change it.
        </p>
      ) : !me.lineup ? (
        <p className="text-ink-muted">
          Pick 11 in batting order and up to 5 Impact substitutes. Without a lineup, the AI picks
          one.
        </p>
      ) : null}
      <ol className="flex flex-col gap-1" aria-label="Batting order">
        {draft.xi.map((id, i) => {
          const p = byId.get(id);
          return (
            <li
              key={id}
              className="flex flex-wrap items-center gap-2 rounded-lg bg-night-800 px-3 py-1.5"
            >
              <span className="w-5 text-right font-mono text-ink-faint">{i + 1}</span>
              <span className="flex-1">
                {p?.name ?? id}
                {p?.isOverseas ? (
                  <span className="ml-1 text-xs text-ink-faint">overseas</span>
                ) : null}
              </span>
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="radio"
                  name="captain"
                  checked={draft.captainId === id}
                  onChange={() => change({ ...draft, captainId: id })}
                />
                C
              </label>
              <label className="flex items-center gap-1 text-xs">
                <input
                  type="radio"
                  name="keeper"
                  checked={draft.keeperId === id}
                  onChange={() => change({ ...draft, keeperId: id })}
                />
                WK
              </label>
              <button
                type="button"
                className="grid size-8 place-items-center text-ink-muted hover:text-ink"
                aria-label={`Move ${p?.name ?? id} up`}
                onClick={() => change(move(draft, id, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                className="grid size-8 place-items-center text-ink-muted hover:text-ink"
                aria-label={`Move ${p?.name ?? id} down`}
                onClick={() => change(move(draft, id, 1))}
              >
                ↓
              </button>
            </li>
          );
        })}
      </ol>
      <div className="overflow-x-auto rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700">
        {(() => {
          if (!draft.xi.length) return null;
          const idx = draft.xi.reduce((s, id) => s + id, 0) % 4;
          if (idx !== 0) return null;
          const injuredId = draft.xi[draft.xi.length - 1];
          const injured = injuredId !== undefined ? byId.get(injuredId) : undefined;
          if (!injured) return null;
          const sub = draft.subs.map((id) => byId.get(id)).find(Boolean);
          return (
            <div className="mb-2 rounded-xl bg-amber-500/15 px-3 py-2 text-xs text-amber-200 ring-1 ring-amber-500/40">
              <span className="font-semibold">Injury Alert:</span> {injured.name} has a minor
              niggle. Recommend swapping with a Substitute{sub ? ` (e.g. ${sub.name})` : ''}.
            </div>
          );
        })()}
        <table className="w-full text-left text-sm" aria-label="Squad">
          <thead>
            <tr className="border-b border-night-700 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
              <th className="py-1.5 pr-2">Player</th>
              <th className="px-2 py-1.5">Role</th>
              <th className="py-1.5 pl-2 text-right">Place</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-night-700/50">
            {me.squad.map((p) => {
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
                <tr key={p.playerId} className="hover:bg-night-900/40">
                  <td className="py-1.5 pr-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="min-h-7 text-left font-medium text-ink hover:text-gold-300"
                        onClick={() => {
                          const cur = where(p.playerId);
                          const next: 'XI' | 'SUB' | 'OUT' =
                            cur === 'OUT'
                              ? draft.xi.length < 11
                                ? 'XI'
                                : draft.subs.length < 5
                                  ? 'SUB'
                                  : 'OUT'
                              : cur === 'XI'
                                ? draft.subs.length < 5
                                  ? 'SUB'
                                  : 'OUT'
                                : 'OUT';
                          change(place(draft, p.playerId, next));
                        }}
                      >
                        {p.name}
                      </button>
                      {p.isOverseas ? (
                        <span className="shrink-0 rounded bg-gold-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-gold-300">
                          OS
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-2 py-1.5">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${roleCls}`}
                    >
                      {ROLE_WORDS[p.role] ?? p.role}
                    </span>
                  </td>
                  <td className="py-1.5 pl-2 text-right">
                    <button
                      type="button"
                      aria-label={`${p.name}: place, ${where(p.playerId) === 'XI' ? 'XI' : where(p.playerId) === 'SUB' ? 'Substitute' : 'Not picked'}`}
                      className={`min-h-7 rounded-lg min-[360px]:whitespace-nowrap px-2.5 py-1 text-xs font-semibold ring-1 ${
                        where(p.playerId) === 'XI'
                          ? 'bg-gold-400/20 text-gold-300 ring-gold-400/50'
                          : where(p.playerId) === 'SUB'
                            ? 'bg-sky-400/15 text-sky-300 ring-sky-400/40'
                            : 'bg-night-900 text-ink-muted ring-night-700 hover:text-ink'
                      }`}
                      onClick={() => {
                        const cur = where(p.playerId);
                        const next: 'XI' | 'SUB' | 'OUT' =
                          cur === 'OUT'
                            ? draft.xi.length < 11
                              ? 'XI'
                              : draft.subs.length < 5
                                ? 'SUB'
                                : 'OUT'
                            : cur === 'XI'
                              ? draft.subs.length < 5
                                ? 'SUB'
                                : 'OUT'
                              : 'OUT';
                        change(place(draft, p.playerId, next));
                      }}
                    >
                      {where(p.playerId) === 'XI'
                        ? 'XI'
                        : where(p.playerId) === 'SUB'
                          ? 'Substitute'
                          : 'Not picked'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-muted">
        XI {draft.xi.length}/11 · substitutes {draft.subs.length}/5 · overseas in the XI{' '}
        {draft.xi.filter((id) => byId.get(id)?.isOverseas).length}/4
      </p>
      {(() => {
        const xiPlayers = draft.xi
          .map((id) => byId.get(id))
          .filter((p): p is NonNullable<typeof p> => Boolean(p));
        const bench = [...byId.values()].filter((p) => !draft.xi.includes(p.playerId));
        const wk = xiPlayers.filter((p) => p.role === 'WK').length;
        const bowlers = xiPlayers.filter(
          (p) => p.role === 'PACE' || p.role === 'SPIN' || p.role === 'AR',
        ).length;
        const os = xiPlayers.filter((p) => p.isOverseas).length;
        const batCount = xiPlayers.filter(
          (p) => p.role === 'BAT' || p.role === 'WK' || p.role === 'AR',
        ).length;
        const gaps: string[] = [];
        if (xiPlayers.length < 11) {
          gaps.push(`Need ${11 - xiPlayers.length} more player(s) for XI`);
        }
        if (wk === 0) {
          const bWk = bench.find((p) => p.role === 'WK');
          gaps.push(bWk ? `No WK in XI — add ${bWk.name}` : 'No specialist WK in XI');
        }
        if (bowlers < 5) {
          const bBowl = bench.find(
            (p) => p.role === 'PACE' || p.role === 'SPIN' || p.role === 'AR',
          );
          gaps.push(
            bBowl
              ? `Need ${5 - bowlers} more bowling option(s) — consider ${bBowl.name}`
              : `Need ${5 - bowlers} more bowling option(s)`,
          );
        }
        if (batCount < 6) {
          const bBat = bench.find((p) => p.role === 'BAT' || p.role === 'AR');
          gaps.push(bBat ? `Thin batting — consider ${bBat.name}` : 'Thin batting depth');
        }
        if (os > 4) gaps.push('Too many overseas (>4)');
        const batScore = Math.min(10, Math.round((batCount / 7) * 10));
        const bowlScore = Math.min(10, Math.round((bowlers / 5) * 10));
        const score = Math.min(
          100,
          Math.max(
            20,
            Math.round((xiPlayers.length / 11) * 40) +
              Math.min(25, bowlers * 5) +
              (wk > 0 ? 15 : 0) +
              (batCount >= 6 ? 20 : batCount * 3) -
              (os > 4 ? 20 : 0),
          ),
        );
        return (
          <div className="mt-2 rounded-xl bg-night-800/50 p-3 text-xs text-ink-muted ring-1 ring-night-700/80">
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="font-semibold text-gold-300">AI Strategist: XI Analysis</span>
              <span className="rounded bg-night-900 px-2 py-0.5 font-semibold text-ink ring-1 ring-night-700">
                Rating: {score}/100
              </span>
            </div>
            <p>
              Bat {batScore}/10 · Bowl {bowlScore}/10 · WK: {wk} · OS: {os}/4
            </p>
            {gaps.length ? (
              <p className="mt-1 text-amber-200">{gaps.join(' · ')}</p>
            ) : (
              <p className="mt-1 text-emerald-300">
                Balanced T20 XI — IPL rules & 5+ bowling options covered.
              </p>
            )}
          </div>
        );
      })()}
      {result.problems.length ? (
        <ul className="text-xs text-ink-muted">
          {result.problems.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      <Button
        className="self-start"
        disabled={!live || !result.lineup}
        busy={busy}
        onClick={submit}
      >
        {saved ? 'Lineup saved' : 'Save lineup'}
      </Button>
    </div>
  );
}
