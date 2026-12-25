// A hand cricket match in the room: toss, 1-6 picks, bowler selection, and ball reveal.
import type { HandView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { api } from '../client';
import { oversOf, pickButtons, prompt, scoreLine, tossLine } from './hand-view';

export function HandMatchCard({
  seasonId,
  matchNo,
  name,
  live,
  onNext,
  closable = false,
}: {
  seasonId: string;
  matchNo: number;
  name: (franchiseId: number) => string;
  live: boolean;
  /** Leaves this finished match for the next one. */
  onNext: () => void;
  /** The matchday has moved on: offer Next match however this match ended. */
  closable?: boolean;
}) {
  const qc = useQueryClient();
  const key = ['hand', seasonId, matchNo];
  const q = useQuery({ queryKey: key, queryFn: () => api.hand(seasonId, matchNo) });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bowler, setBowler] = useState<number | null>(null);
  const [tab, setTab] = useState<'LIVE' | 'SCORECARD'>('LIVE');
  const [seenOver, setSeenOver] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<
    Array<{ ball: number; innings: number; over: number; text: string; title: string }>
  >([]);
  const [now, setNow] = useState(Date.now());
  const id = useId();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const v = q.data;
  const curInnings = v?.next?.innings;
  useEffect(() => {
    if (curInnings !== undefined) {
      setTimeline((prev) => (prev.length && prev[0]?.innings !== curInnings ? [] : prev));
    }
  }, [curInnings]);
  useEffect(() => {
    if (!v?.lastBall || v.ball === 0) return;
    const lb = v.lastBall;
    const inn = v.next?.innings ?? v.innings.length;
    const ov = v.next?.over ?? 0;
    setTimeline((prev) => {
      if (prev.some((x) => x.ball === v.ball)) return prev;
      const base = prev.length && prev[0]?.innings !== inn ? [] : prev;
      return [
        ...base,
        {
          ball: v.ball,
          innings: inn,
          over: ov,
          text: lb.text === 'OUT' ? 'W' : String(lb.bat ?? lb.text),
          title: `Bat ${lb.bat ?? '–'} · Bowl ${lb.bowl ?? '–'} → ${lb.text}`,
        },
      ].slice(-12);
    });
  }, [v?.ball, v?.lastBall, v?.next?.innings, v?.next?.over, v?.innings.length]);
  if (!v) return <p className="text-sm text-ink-muted">Loading hand cricket…</p>;
  const left = v.deadline ? Math.max(0, Math.ceil((v.deadline - now) / 1000)) : 0;
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'That could not be sent.');
    } finally {
      setBusy(false);
    }
  };
  const n = v.next;
  const buttons = pickButtons(v);
  const tLine = tossLine(v, name);
  const overKey = n && n.legalInOver === 0 && n.over > 0 ? `${n.innings}-${n.over}` : null;
  const showOverPopup = overKey !== null && seenOver !== overKey;

  return (
    <div
      className="flex flex-col gap-3 rounded-xl bg-night-800 p-4 text-sm ring-1 ring-night-700"
      data-testid={`hand-${matchNo}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-ink">
          Match {v.matchNo}: {name(v.home)} v {name(v.away)}
        </p>
        <div className="flex items-center gap-2">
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
          {v.deadline && !v.paused && v.status !== 'DONE' ? (
            <span className="rounded-full bg-night-900 px-2.5 py-0.5 font-mono text-xs font-bold text-gold-300 ring-1 ring-night-700">
              {left}s
            </span>
          ) : null}
        </div>
      </div>

      {tLine ? <p className="text-xs text-ink-muted">{tLine}</p> : null}

      {v.innings.length ? (
        <div className="flex flex-wrap gap-3 text-sm font-semibold text-ink">
          {v.innings.map((inn) => (
            <span key={inn.franchiseId}>{scoreLine(inn, name)}</span>
          ))}
        </div>
      ) : null}

      {(tab === 'SCORECARD' || !n) && v.innings.length ? (
        <div className="flex flex-col gap-3">
          {(tab === 'SCORECARD' ? v.innings : v.innings.slice(-1)).map((inn, idx) => (
            <div
              key={inn.franchiseId}
              className="overflow-x-auto rounded-lg bg-night-900/70 p-2.5 text-xs ring-1 ring-night-700"
            >
              <p className="mb-2 font-semibold text-ink">
                Innings {tab === 'SCORECARD' ? idx + 1 : v.innings.length}: {scoreLine(inn, name)}
              </p>
              {inn.batting?.length ? (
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
                    {(tab === 'SCORECARD' ? inn.batting : inn.batting.slice(-2)).map((b) => (
                      <tr key={b.playerId}>
                        <td
                          className={`py-1 pr-2 font-semibold ${b.out ? 'text-ink-muted' : 'text-ink'}`}
                        >
                          {b.name}
                          {b.out ? (
                            <span className="ml-1.5 text-[10px] text-ink-faint">out</span>
                          ) : null}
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
              ) : null}
              {inn.bowling?.length ? (
                <table className="mt-2 w-full text-left text-xs">
                  <thead>
                    <tr className="border-y border-night-700 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                      <th className="py-1 pr-2">Bowlers</th>
                      <th className="px-2 py-1 text-right">O</th>
                      <th className="px-2 py-1 text-right">R</th>
                      <th className="px-2 py-1 text-right">W</th>
                      <th className="py-1 pl-2 text-right">ECON</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-night-700/50">
                    {(tab === 'SCORECARD' ? inn.bowling : inn.bowling.slice(-2)).map((b) => (
                      <tr key={b.playerId}>
                        <td className="py-1 pr-2 font-semibold text-ink">{b.name}</td>
                        <td className="px-2 py-1 text-right tabular-nums text-ink-muted">
                          {oversOf(b.legalBalls)}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums text-ink-muted">
                          {b.runs}
                        </td>
                        <td className="px-2 py-1 text-right font-bold tabular-nums text-ink">
                          {b.wickets}
                        </td>
                        <td className="py-1 pl-2 text-right tabular-nums text-ink-muted">
                          {b.legalBalls ? ((b.runs * 6) / b.legalBalls).toFixed(2) : '0.00'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {showOverPopup && n ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`End of Over ${n.over}`}
        >
          <div className="w-full max-w-xs rounded-2xl bg-night-900 p-5 text-center ring-1 ring-gold-400/40 shadow-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-gold-300">
              Innings {n.innings}
            </p>
            <h3 className="mt-1 text-xl font-bold text-ink">End of Over {n.over}</h3>
            <Button className="mt-4 w-full" onClick={() => setSeenOver(overKey)}>
              Continue
            </Button>
          </div>
        </div>
      ) : null}
      {tab === 'LIVE' && n ? (
        <div className="overflow-x-auto rounded-lg bg-night-900/70 p-2.5 text-xs ring-1 ring-night-700">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-ink-muted">
            <span>
              Innings {n.innings} · Over {oversOf(n.over * 6 + n.legalInOver)}
              {n.legalInOver === 0 && n.over > 0 ? (
                <span className="ml-2 rounded bg-night-800 px-1.5 py-0.5 text-[10px] font-semibold text-gold-300 ring-1 ring-gold-400/30">
                  End of Over {n.over}
                </span>
              ) : null}
              {n.freeHit ? (
                <span className="ml-2 rounded bg-gold-400/20 px-1.5 py-0.5 text-[10px] font-bold text-gold-300">
                  FREE HIT
                </span>
              ) : null}
            </span>
            <span>
              Bowler: <strong className="text-ink">{n.bowler.name}</strong>
            </span>
          </div>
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
              {[n.striker, n.nonStriker]
                .map((b) => ({ ...b, out: false }))
                .map((b) => (
                  <tr key={b.playerId}>
                    <td
                      className={`py-1 pr-2 font-semibold ${b.out ? 'text-ink-muted' : 'text-ink'}`}
                    >
                      {b.name}
                      {b.playerId === n.striker.playerId ? (
                        <span className="text-gold-400">*</span>
                      ) : null}
                      {b.out ? (
                        <span className="ml-1.5 text-[10px] text-ink-faint">out</span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1 text-right font-bold tabular-nums text-ink">
                      {b.runs}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums text-ink-muted">{b.balls}</td>
                    <td className="py-1 pl-2 text-right tabular-nums text-ink-muted">
                      {b.balls ? ((b.runs * 100) / b.balls).toFixed(1) : '0.0'}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          <table className="mt-2 w-full text-left text-xs">
            <thead>
              <tr className="border-y border-night-700 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                <th className="py-1 pr-2">Bowlers</th>
                <th className="px-2 py-1 text-right">O</th>
                <th className="px-2 py-1 text-right">R</th>
                <th className="px-2 py-1 text-right">W</th>
                <th className="py-1 pl-2 text-right">ECON</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-night-700/50">
              {(v.innings[n.innings - 1]?.bowling?.length ?? 0) > 0 ? (
                (v.innings[n.innings - 1]?.bowling ?? [])
                  .filter((b) => b.legalBalls > 0 || b.runs > 0 || b.wickets > 0)
                  .slice(-2)
                  .map((b) => (
                    <tr key={b.playerId}>
                      <td className="py-1 pr-2 font-semibold text-ink">
                        {b.name}
                        {b.playerId === n.bowler.playerId ? (
                          <span className="text-gold-400">*</span>
                        ) : null}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink-muted">
                        {oversOf(b.legalBalls)}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums text-ink-muted">{b.runs}</td>
                      <td className="px-2 py-1 text-right font-bold tabular-nums text-ink">
                        {b.wickets}
                      </td>
                      <td className="py-1 pl-2 text-right tabular-nums text-ink-muted">
                        {b.legalBalls ? ((b.runs * 6) / b.legalBalls).toFixed(2) : '0.00'}
                      </td>
                    </tr>
                  ))
              ) : (
                <>
                  <tr>
                    <td className="py-1 pr-2 font-semibold text-ink">
                      {n.bowler.name}
                      <span className="text-gold-400">*</span>
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums text-ink-muted">
                      {oversOf(n.bowler.legalBalls)}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums text-ink-muted">
                      {n.bowler.runs}
                    </td>
                    <td className="px-2 py-1 text-right font-bold tabular-nums text-ink">
                      {n.bowler.wickets}
                    </td>
                    <td className="py-1 pl-2 text-right tabular-nums text-ink-muted">
                      {n.bowler.legalBalls
                        ? ((n.bowler.runs * 6) / n.bowler.legalBalls).toFixed(2)
                        : '0.00'}
                    </td>
                  </tr>
                  {n.bowlerOptions
                    .filter((o) => o.playerId !== n.bowler.playerId)
                    .slice(0, 1)
                    .map((o) => (
                      <tr key={o.playerId}>
                        <td className="py-1 pr-2 text-ink-muted">{o.name}</td>
                        <td className="px-2 py-1 text-right tabular-nums text-ink-faint">0.0</td>
                        <td className="px-2 py-1 text-right tabular-nums text-ink-faint">0</td>
                        <td className="px-2 py-1 text-right tabular-nums text-ink-faint">0</td>
                        <td className="py-1 pl-2 text-right tabular-nums text-ink-faint">0.00</td>
                      </tr>
                    ))}
                </>
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'LIVE' && timeline.length ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-night-900/50 px-3 py-2 text-xs ring-1 ring-night-700/70">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Timeline
          </span>
          {timeline.map((item, idx) => {
            const newOver = idx > 0 && idx % 6 === 0;
            return (
              <span
                key={item.ball}
                title={item.title}
                className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-bold ${
                  newOver ? 'ml-2 ' : ''
                }${
                  item.text === 'W' || item.text === 'OUT'
                    ? 'bg-bad/20 text-bad ring-1 ring-bad/40'
                    : item.text === '6'
                      ? 'bg-gold-400/20 text-gold-300 ring-1 ring-gold-400/40'
                      : item.text === '4'
                        ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                        : item.text === 'No-ball'
                          ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                          : 'bg-night-900 text-ink-muted ring-1 ring-night-700'
                }`}
              >
                {item.text === 'No-ball' ? 'NB' : item.text === 'OUT' ? 'W' : item.text}
              </span>
            );
          })}
        </div>
      ) : null}

      {tab === 'LIVE' ? <p className="font-medium text-gold-300">{prompt(v, name)}</p> : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}

      {v.status === 'TOSS_CALL' && v.myTurn === 'CALL' ? (
        <div className="flex gap-2">
          <Button
            disabled={busy || !live}
            onClick={() => run(() => api.handToss(seasonId, matchNo, { call: 'HEADS' }))}
          >
            Heads
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !live}
            onClick={() => run(() => api.handToss(seasonId, matchNo, { call: 'TAILS' }))}
          >
            Tails
          </Button>
        </div>
      ) : null}

      {v.status === 'TOSS_CHOICE' && v.myTurn === 'CHOOSE' ? (
        <div className="flex gap-2">
          <Button
            disabled={busy || !live}
            onClick={() => run(() => api.handToss(seasonId, matchNo, { choseTo: 'BAT' }))}
          >
            Bat first
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !live}
            onClick={() => run(() => api.handToss(seasonId, matchNo, { choseTo: 'BOWL' }))}
          >
            Bowl first
          </Button>
        </div>
      ) : null}

      {tab === 'LIVE' && v.status === 'PLAYING' && (v.myTurn === 'BAT' || v.myTurn === 'BOWL') ? (
        <fieldset className="mb-1" data-testid="hand-picks">
          <legend className="sr-only">Your number</legend>
          <div className="grid grid-cols-5 gap-2">
            {buttons.map((b) => (
              <Button
                key={b.n}
                variant={b.chosen ? 'primary' : 'secondary'}
                disabled={!b.enabled || busy || !live}
                onClick={() => run(() => api.handPick(seasonId, matchNo, v.ball, b.n))}
              >
                {b.n}
              </Button>
            ))}
          </div>
        </fieldset>
      ) : null}

      {tab === 'LIVE' && v.myTurn === 'BOWL' && n?.bowlerOptions.length ? (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-ink-muted">Bowler this over</span>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {n.bowlerOptions.map((o) => {
              const selected = (bowler ?? n.bowler.playerId) === o.playerId;
              return (
                <button
                  key={o.playerId}
                  type="button"
                  disabled={busy || !live}
                  onClick={() => {
                    setBowler(o.playerId);
                    void run(() => api.handBowler(seasonId, matchNo, o.playerId));
                  }}
                  className={`rounded-xl px-3 py-2 text-left text-xs font-semibold transition ring-1 ${
                    selected
                      ? 'bg-gold-400/15 text-gold-300 ring-gold-400/60'
                      : 'bg-night-900/70 text-ink ring-night-700 hover:bg-night-900 hover:ring-night-500'
                  }`}
                >
                  {o.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {v.status === 'DONE' && v.innings.length ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-good/10 px-3.5 py-2.5 ring-1 ring-good/30">
          <p className="font-bold text-good">
            {v.innings.length === 2
              ? (() => {
                  const [i1, i2] = v.innings as [
                    (typeof v.innings)[number],
                    (typeof v.innings)[number],
                  ];
                  if (i2.runs > i1.runs) {
                    const w = 10 - i2.wickets;
                    return `${name(i2.franchiseId)} won by ${w} wicket${w === 1 ? '' : 's'}`;
                  }
                  if (i1.runs > i2.runs) {
                    const r = i1.runs - i2.runs;
                    return `${name(i1.franchiseId)} won by ${r} run${r === 1 ? '' : 's'}`;
                  }
                  return 'Match tied (Super Over)';
                })()
              : 'Match complete'}
          </p>
          <Button onClick={onNext}>Next match</Button>
        </div>
      ) : closable ? (
        <Button className="self-start" onClick={onNext}>
          Next match
        </Button>
      ) : null}
    </div>
  );
}
