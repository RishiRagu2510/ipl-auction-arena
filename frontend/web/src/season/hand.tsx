// A hand cricket match in the room: toss, 1-6 picks, bowler selection, and ball reveal.
import type { HandView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { setSoundOn, soundOn, sounds } from '../auction/sound';
import { api } from '../client';
import {
  awayLine,
  ballCue,
  bowlersNow,
  chaseLine,
  outcomeLine,
  oversOf,
  pickButtons,
  playerOfMatchLine,
  prompt,
  scoreLine,
  tossLine,
} from './hand-view';
import { matchShare } from './share';
import { ShareLink } from './share-link';
import { handFigures } from './story';
import { Landmark } from './story-view';

/** Where the card reads its match and sends its moves: a season match or a quick one. */
export interface HandSource {
  key: readonly unknown[];
  title: string;
  view: () => Promise<HandView>;
  toss: (b: { call?: 'HEADS' | 'TAILS'; choseTo?: 'BAT' | 'BOWL' }) => Promise<unknown>;
  pick: (ball: number, pick: number) => Promise<unknown>;
  bowler: (playerId: number) => Promise<unknown>;
}

/** A season's match, played as hand cricket. */
export function HandMatchCard({
  seasonId,
  matchNo,
  ...rest
}: Omit<Parameters<typeof HandCard>[0], 'source' | 'next'> & {
  seasonId: string;
  matchNo: number;
}) {
  return (
    <HandCard
      {...rest}
      next="Next match"
      source={{
        key: ['hand', seasonId, matchNo],
        title: `Match ${matchNo}`,
        view: () => api.hand(seasonId, matchNo),
        toss: (b) => api.handToss(seasonId, matchNo, b),
        pick: (ball, pick) => api.handPick(seasonId, matchNo, ball, pick),
        bowler: (id) => api.handBowler(seasonId, matchNo, id),
      }}
    />
  );
}

export function HandCard({
  source,
  next,
  name,
  live,
  onNext,
  closable = false,
}: {
  source: HandSource;
  /** What the button under a finished match says. */
  next: string;
  name: (franchiseId: number) => string;
  live: boolean;
  /** Leaves this finished match. */
  onNext: () => void;
  /** The matchday has moved on: offer that button however this match ended. */
  closable?: boolean;
}) {
  const qc = useQueryClient();
  const { key } = source;
  const q = useQuery({
    queryKey: key,
    queryFn: source.view,
    // Two owners: when the time is up, ask again, and the server plays the ball without the late one.
    refetchInterval: (s) => {
      const h = s.state.data;
      if (!h?.deadline || h.paused || h.status === 'DONE') return false;
      return Math.max(1500, h.deadline - Date.now() + 300);
    },
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'LIVE' | 'SCORECARD'>('LIVE');
  const [seenOver, setSeenOver] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<
    Array<{ ball: number; innings: number; over: number; text: string; title: string }>
  >([]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const v = q.data;
  // A sound for each new wicket, four and six; none for the ball already there on opening.
  const [sound, setSound] = useState(soundOn);
  const heard = useRef<number | null>(null);
  useEffect(() => {
    if (!v) return;
    const cue = v.lastBall ? ballCue(v.lastBall.text) : null;
    if (sound && cue && heard.current !== null && v.ball > heard.current) sounds[cue]();
    heard.current = v.ball;
  }, [v, sound]);
  const curInnings = v?.next?.innings;
  useEffect(() => {
    if (curInnings !== undefined) {
      setTimeline((prev) => (prev.length && prev[0]?.innings !== curInnings ? [] : prev));
    }
  }, [curInnings]);
  useEffect(() => {
    if (!v?.lastBall || v.ball === 0) return;
    const lb = v.lastBall;
    // An innings about to start: that ball ended the one before.
    if (v.next?.over === 0 && v.next.legalInOver === 0 && lb.text !== 'No-ball') return;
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
  }, [
    v?.ball,
    v?.lastBall,
    v?.next?.innings,
    v?.next?.over,
    v?.next?.legalInOver,
    v?.innings.length,
  ]);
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
  const chase = chaseLine(v, name);
  const away = v.status === 'PLAYING' ? awayLine(v, name) : null;
  const best = v.playerOfMatch;
  const overKey = n && n.legalInOver === 0 && n.over > 0 ? `${n.innings}-${n.over}` : null;
  const showOverPopup = overKey !== null && seenOver !== overKey;

  return (
    <div
      className="flex flex-col gap-3 rounded-xl bg-night-800 p-4 text-sm ring-1 ring-night-700"
      data-testid={`hand-${v.matchNo}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-ink">
          {source.title}: {name(v.home)} v {name(v.away)}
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
          <Button
            variant="ghost"
            aria-pressed={sound}
            aria-label={sound ? 'Sound on' : 'Sound off'}
            onClick={() => {
              setSoundOn(!sound);
              setSound(!sound);
              if (!sound) sounds.four(); // hear that it works
            }}
          >
            {sound ? (
              <Volume2 size={18} aria-hidden="true" />
            ) : (
              <VolumeX size={18} aria-hidden="true" />
            )}
          </Button>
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

      <Landmark key={v.matchNo} now={handFigures(v)} />

      {chase ? (
        <p
          className="rounded-lg bg-gold-400/10 px-3 py-2 font-bold text-gold-300 ring-1 ring-gold-400/30"
          data-testid="chase-line"
        >
          {chase}
        </p>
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
              {bowlersNow(v).map((b) => (
                <tr key={b.playerId}>
                  <td
                    className={`py-1 pr-2 font-semibold ${b.current ? 'text-ink' : 'text-ink-muted'}`}
                  >
                    {b.name}
                    {b.current ? <span className="text-gold-400">*</span> : null}
                    <span className="ml-1.5 text-[10px] font-normal text-ink-faint">
                      {b.current ? 'this over' : 'last over'}
                    </span>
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
              ))}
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

      {away ? (
        <p className="text-ink-muted" data-testid="away-line">
          {away}
        </p>
      ) : null}
      {tab === 'LIVE' ? <p className="font-medium text-gold-300">{prompt(v, name)}</p> : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}

      {v.status === 'TOSS_CALL' && v.myTurn === 'CALL' ? (
        <div className="flex gap-2">
          <Button
            disabled={busy || !live}
            onClick={() => run(() => source.toss({ call: 'HEADS' }))}
          >
            Heads
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !live}
            onClick={() => run(() => source.toss({ call: 'TAILS' }))}
          >
            Tails
          </Button>
        </div>
      ) : null}

      {v.status === 'TOSS_CHOICE' && v.myTurn === 'CHOOSE' ? (
        <div className="flex gap-2">
          <Button
            disabled={busy || !live}
            onClick={() => run(() => source.toss({ choseTo: 'BAT' }))}
          >
            Bat first
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !live}
            onClick={() => run(() => source.toss({ choseTo: 'BOWL' }))}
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
                onClick={() => run(() => source.pick(v.ball, b.n))}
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
              const selected = n.bowler.playerId === o.playerId;
              return (
                <button
                  key={o.playerId}
                  type="button"
                  disabled={busy || !live}
                  onClick={() => {
                    void run(() => source.bowler(o.playerId));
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
          <p className="font-bold text-good">{outcomeLine(v, name)}</p>
          {best ? (
            <p className="text-sm text-ink" data-testid="player-of-match">
              Player of the match: <strong>{best.name}</strong> ({name(best.franchiseId)}),{' '}
              {playerOfMatchLine(best)}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={onNext}>{next}</Button>
            <ShareLink text={matchShare(v, name, window.location.origin)} />
          </div>
        </div>
      ) : closable ? (
        <Button className="self-start" onClick={onNext}>
          {next}
        </Button>
      ) : null}
    </div>
  );
}
