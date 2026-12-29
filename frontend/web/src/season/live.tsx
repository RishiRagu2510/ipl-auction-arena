// A match played over by over (P4-05; docs/adr/0045): the score, the batters, the last two overs
// and, for an owner playing it, the calls before each over: batting intent, the bowler and the
// Impact swap, within the call window (20 seconds). Missed calls are the AI's.
import type { LiveView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { type Choice, callOf, defaultChoice, isBreak, scoreLines, windowLabel } from './calls';
import { resultLine, STAGE_WORDS } from './lineup';
import { creaseFigures } from './story';
import { Landmark } from './story-view';

export function LivePanel({ seasonId, matchNo }: { seasonId: string; matchNo: number }) {
  const q = useQuery({
    queryKey: ['live', seasonId, matchNo],
    queryFn: () => api.live(seasonId, matchNo),
    refetchInterval: 3000,
  });
  const teams = useFranchises();
  const name = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const [tab, setTab] = useState<'LIVE' | 'SCORECARD'>('LIVE');
  const v = q.data;
  if (!v) return <p className="text-sm text-ink-muted">Loading the match…</p>;
  const left = v.window ? Math.max(0, Math.ceil((v.window.deadline - now) / 1000)) : 0;
  return (
    <div
      className="flex flex-col gap-2 rounded-xl bg-night-800 p-3 text-sm"
      data-testid={`live-${matchNo}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {v.stage === 'LEAGUE' ? `Match ${v.matchNo}` : STAGE_WORDS[v.stage]}: {name(v.home)} v{' '}
          {name(v.away)}
        </p>
        <div className="flex gap-1 rounded-lg bg-night-900 p-0.5 ring-1 ring-night-700">
          {(['LIVE', 'SCORECARD'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                tab === t ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {t === 'LIVE' ? 'Live' : 'Scorecard'}
            </button>
          ))}
        </div>
      </div>
      {v.result ? (
        <p data-testid="live-result">{resultLine(v.result, name)}</p>
      ) : (
        <>
          <p className="text-ink-muted" data-testid="live-window">
            {windowLabel(v)} · {left}s
          </p>
          <p>
            {scoreLines(v, name).join(' · ')}
            {v.target ? <span className="text-ink-muted"> · target {v.target}</span> : null}
          </p>
          <Landmark now={creaseFigures(v)} />
          {v.atCrease.length ? (
            <div className="overflow-x-auto rounded-lg bg-night-900/70 p-2 ring-1 ring-night-700">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-night-700 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                    <th className="py-1 pr-2">Batters</th>
                    <th className="px-2 py-1 text-right">R</th>
                    <th className="px-2 py-1 text-right">B</th>
                    <th className="py-1 pl-2 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-night-700/50">
                  {v.atCrease.map((b, idx) => (
                    <tr key={b.name}>
                      <td className="py-1 pr-2 font-semibold text-ink">
                        {b.name}
                        {idx === 0 ? <span className="text-gold-400">*</span> : null}
                      </td>
                      <td className="px-2 py-1 text-right font-bold tabular-nums text-ink">
                        {b.runs}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink-muted">
                        {b.balls}
                      </td>
                      <td className="py-1 pl-2 text-right tabular-nums text-ink-muted">
                        {b.balls ? ((b.runs * 100) / b.balls).toFixed(1) : '0.0'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {v.recent.length ? (
            <div className="flex flex-col gap-1">
              {v.recent.map((o) => (
                <div
                  key={`${o.innings}-${o.over}`}
                  className="flex flex-wrap items-center gap-1.5 text-xs"
                >
                  <span className="w-14 shrink-0 font-semibold text-ink-faint">
                    Ov {o.over + 1}
                  </span>
                  {o.balls.map((ball, idx) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: a ball's place in its over is its identity; the list never reorders
                      key={`${o.over}-${idx}-${ball}`}
                      className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-bold ${
                        ball === 'W' || ball.startsWith('W')
                          ? 'bg-bad/20 text-bad ring-1 ring-bad/40'
                          : ball === '6'
                            ? 'bg-gold-400/20 text-gold-300 ring-1 ring-gold-400/40'
                            : ball === '4'
                              ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                              : 'bg-night-900 text-ink-muted ring-1 ring-night-700'
                      }`}
                    >
                      {ball}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
          {v.me && tab === 'LIVE' ? (
            <Calls key={`${v.window?.innings}-${v.window?.over}`} v={v} seasonId={seasonId} />
          ) : null}
        </>
      )}
    </div>
  );
}

function Calls({ v, seasonId }: { v: LiveView; seasonId: string }) {
  const qc = useQueryClient();
  const me = v.me as NonNullable<LiveView['me']>;
  const [c, setC] = useState<Choice>(defaultChoice);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (me.confirmed) return <p className="text-good">Calls made. Waiting for the over…</p>;
  const send = async () => {
    const body = callOf(v, c);
    if (!body) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.call(seasonId, v.matchNo, body);
      await qc.invalidateQueries({ queryKey: ['live', seasonId, v.matchNo] });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Could not send your calls.');
    } finally {
      setBusy(false);
    }
  };
  const swap = typeof c.impact === 'object' ? c.impact : null;
  return (
    <div className="flex flex-col gap-2 border-t border-night-600 pt-2" data-testid="calls">
      {me.role === 'BAT' ? (
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="mb-1 text-xs text-ink-muted">Batting intent this over</legend>
          {(['DEFEND', 'NORMAL', 'ATTACK'] as const).map((i) => (
            <label key={i} className="flex items-center gap-1">
              <input
                type="radio"
                name="intent"
                checked={c.intent === i}
                onChange={() => setC({ ...c, intent: i })}
              />
              {i === 'DEFEND' ? 'Defend' : i === 'NORMAL' ? 'Normal' : 'Attack'}
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-xs text-ink-muted">Bowler this over</span>
          <select
            aria-label="Bowler"
            className="rounded bg-night-900 px-2 py-1"
            value={c.bowler ?? ''}
            onChange={(e) => setC({ ...c, bowler: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">
              AI's choice
              {me.aiBowler ? ` (${me.bowlers.find((b) => b.playerId === me.aiBowler)?.name})` : ''}
            </option>
            {me.bowlers
              .filter((b) => b.allowed)
              .map((b) => (
                <option key={b.playerId} value={b.playerId}>
                  {b.name} ({b.overs} of 4 bowled)
                </option>
              ))}
          </select>
        </label>
      )}
      {!me.impact.used && me.impact.substitutes.length ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-xs text-ink-muted">Impact Player</legend>
          <select
            aria-label="Impact Player"
            className="rounded bg-night-900 px-2 py-1"
            value={swap ? `in:${swap.in}` : c.impact === 'HOLD' ? 'HOLD' : 'AI'}
            onChange={(e) => {
              const x = e.target.value;
              if (x === 'AI' || x === 'HOLD') setC({ ...c, impact: x });
              else
                setC({
                  ...c,
                  impact: {
                    in: Number(x.slice(3)),
                    out: swap?.out ?? (me.impact.replaceable[0]?.playerId as number),
                  },
                });
            }}
          >
            <option value="AI">{isBreak(v) ? "AI's choice at the break" : 'No swap now'}</option>
            {isBreak(v) ? <option value="HOLD">Keep my substitute for later</option> : null}
            {me.impact.substitutes.map((p) => (
              <option key={p.playerId} value={`in:${p.playerId}`}>
                Bring on {p.name}
              </option>
            ))}
          </select>
          {swap ? (
            <select
              aria-label="Replace"
              className="rounded bg-night-900 px-2 py-1"
              value={swap.out}
              onChange={(e) => setC({ ...c, impact: { ...swap, out: Number(e.target.value) } })}
            >
              {me.impact.replaceable.map((p) => (
                <option key={p.playerId} value={p.playerId}>
                  for {p.name}
                </option>
              ))}
            </select>
          ) : null}
        </fieldset>
      ) : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-night-900/90 px-3 py-2 ring-1 ring-gold-400/40">
          <span className="text-xs font-medium text-ink">
            {me.role === 'BOWL'
              ? `Proceed with ${
                  me.bowlers.find((b) => b.playerId === c.bowler)?.name ?? 'AI bowler'
                }?`
              : 'Proceed with this batting call?'}
          </span>
          <Button
            busy={busy}
            onClick={() => {
              setConfirming(false);
              void send();
            }}
          >
            Yes, proceed
          </Button>
          <Button variant="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button className="self-start" busy={busy} onClick={() => setConfirming(true)}>
          Confirm over
        </Button>
      )}
    </div>
  );
}

/** Every match being played over by over on this matchday. */
export function LiveMatches({ seasonId, live }: { seasonId: string; live: { matchNo: number }[] }) {
  if (!live.length) return null;
  return (
    <Card>
      <h2 className="mb-2 text-lg font-bold">Over by over</h2>
      <div className="flex flex-col gap-3">
        {live.map((m) => (
          <LivePanel key={m.matchNo} seasonId={seasonId} matchNo={m.matchNo} />
        ))}
      </div>
    </Card>
  );
}
