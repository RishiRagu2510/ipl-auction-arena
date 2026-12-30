// A hand cricket match in the room: toss, 1-6 picks, bowler selection, and ball reveal.
import type { HandView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { setSoundOn, soundOn, sounds } from '../auction/sound';
import { api } from '../client';
import { Balls } from './ball-marks';
import { BattersTable, BowlersTable } from './hand-figures';
import { HandTeam, type TeamChange } from './hand-team';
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
  starLine,
  tossLine,
} from './hand-view';
import { matchShare } from './share';
import { ShareLink } from './share-link';
import { StarMark } from './stars';
import { handFigures } from './story';
import { Landmark } from './story-view';
import { TeamBadge } from './team-badge';

/** Where the card reads its match and sends its moves: a season match or a quick one. */
export interface HandSource {
  key: readonly unknown[];
  title: string;
  view: () => Promise<HandView>;
  toss: (b: { call?: 'HEADS' | 'TAILS'; choseTo?: 'BAT' | 'BOWL' }) => Promise<unknown>;
  pick: (ball: number, pick: number, danger: boolean) => Promise<unknown>;
  bowler: (playerId: number) => Promise<unknown>;
  team: (change: TeamChange) => Promise<unknown>;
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
        pick: (ball, pick, danger) => api.handPick(seasonId, matchNo, ball, pick, danger),
        bowler: (id) => api.handBowler(seasonId, matchNo, id),
        team: (change) => api.handTeam(seasonId, matchNo, change),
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
  const [chosenTab, setTab] = useState<'LIVE' | 'TEAM' | 'SCORECARD'>('LIVE');
  // The ball the danger ball is meant for, so that it never carries over to the next one.
  const [dangerAt, setDangerAt] = useState<number | null>(null);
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
          text: lb.text === 'OUT' ? 'W' : lb.dropped ? '0' : String(lb.bat ?? lb.text),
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
  const danger = Boolean(n?.danger) && dangerAt === v.ball;
  const starred = starLine(v.lastBall);
  const starOf = (id: number) => v.stars.find((s) => s.playerId === id);
  const withStar = <T extends { playerId: number }>(p: T) => ({ ...p, star: starOf(p.playerId) });
  // No team to change before the toss, after the match, or for somebody watching.
  const tab = chosenTab === 'TEAM' && !v.team ? 'LIVE' : chosenTab;
  const buttons = pickButtons(v);
  const tLine = tossLine(v, name);
  const chase = chaseLine(v, name);
  const away = v.status === 'PLAYING' ? awayLine(v, name) : null;
  const best = v.playerOfMatch;
  const overKey = n && n.legalInOver === 0 && n.over > 0 ? `${n.innings}-${n.over}` : null;
  const showOverPopup = overKey !== null && seenOver !== overKey;

  // Who batted first on top; before that, the home team.
  const order = v.innings[0]?.franchiseId === v.away ? [v.away, v.home] : [v.home, v.away];
  const figures = (id: number) => {
    const b = n && v.innings[n.innings - 1]?.bowling?.find((x) => x.playerId === id);
    return b ? `${b.wickets}/${b.runs} in ${oversOf(b.legalBalls)}` : 'Has not bowled';
  };

  return (
    <div
      className="flex flex-col gap-3 rounded-2xl bg-night-800/70 p-3 text-sm ring-1 ring-night-700 sm:p-4"
      data-testid={`hand-${v.matchNo}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold text-ink">
          {source.title}: {name(v.home)} v {name(v.away)}
        </p>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 rounded-lg bg-night-900 p-0.5 ring-1 ring-night-700">
            {(['LIVE', ...(v.team ? (['TEAM'] as const) : []), 'SCORECARD'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                data-guide={t === 'TEAM' ? 'my-team' : undefined}
                onClick={() => setTab(t)}
                className={`min-h-8 rounded-md px-3 text-xs font-semibold transition ${
                  tab === t ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {t === 'LIVE' ? 'Live' : t === 'TEAM' ? 'My team' : 'Scorecard'}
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

      <div className="grid grid-cols-2 gap-2" data-testid="hand-score">
        {order.map((id) => {
          const inn = v.innings.find((x) => x.franchiseId === id);
          const batting = n?.batting === id;
          return (
            <div
              key={id}
              className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-night-900/70 px-3 py-2.5 ring-1 ${batting ? 'ring-gold-400/60' : 'ring-night-700'}`}
            >
              <TeamBadge id={id} />
              <span className="sr-only text-sm font-semibold sm:not-sr-only sm:min-w-0 sm:flex-1">
                {name(id)}
                {batting ? <span className="ml-1.5 text-xs text-gold-300">batting</span> : null}
              </span>
              <span className="ml-auto text-right">
                {inn ? (
                  <>
                    <span className="text-2xl font-bold leading-tight tabular-nums">
                      {inn.runs}/{inn.wickets}
                    </span>{' '}
                    <span className="block text-xs text-ink-muted">
                      {oversOf(inn.legalBalls)} overs
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-ink-muted">Yet to bat</span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {tLine ? <p className="text-xs text-ink-muted">{tLine}</p> : null}

      <Landmark
        key={v.matchNo}
        now={handFigures(v)}
        // After the ball's own sound.
        onReached={(cue) => sound && setTimeout(sounds[cue], 650)}
      />

      {chase ? (
        <p
          className="rounded-lg bg-gold-400/10 px-3 py-2 font-bold text-gold-300 ring-1 ring-gold-400/30"
          data-testid="chase-line"
        >
          {chase}
        </p>
      ) : null}

      {(tab === 'SCORECARD' || (!n && tab === 'LIVE')) && v.innings.length ? (
        <div className="flex flex-col gap-3">
          {(tab === 'SCORECARD' ? v.innings : v.innings.slice(-1)).map((inn) => (
            <div
              key={inn.franchiseId}
              className="rounded-xl bg-night-900/70 p-3 ring-1 ring-night-700"
            >
              <p className="mb-2 font-bold">
                Innings {v.innings.indexOf(inn) + 1}: {scoreLine(inn, name)}
              </p>
              <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 md:gap-6">
                {inn.batting?.length ? (
                  <BattersTable
                    rows={(tab === 'SCORECARD' ? inn.batting : inn.batting.slice(-2)).map(withStar)}
                  />
                ) : null}
                {inn.bowling?.length ? (
                  <BowlersTable
                    rows={(tab === 'SCORECARD' ? inn.bowling : inn.bowling.slice(-2)).map(withStar)}
                  />
                ) : null}
              </div>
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
      {away ? (
        <p className="text-ink-muted" data-testid="away-line">
          {away}
        </p>
      ) : null}
      {tab === 'LIVE' ? (
        <p className="text-base font-bold text-gold-300">{prompt(v, name)}</p>
      ) : null}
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

      {tab === 'LIVE' && starred ? (
        <p
          className="rounded-lg bg-gold-400/10 px-3 py-2 font-semibold text-gold-300 ring-1 ring-gold-400/40"
          role="status"
          data-testid="star-line"
        >
          {starred}
        </p>
      ) : null}

      {tab === 'LIVE' && n?.danger ? (
        <button
          type="button"
          aria-pressed={danger}
          disabled={busy || !live || v.myPick !== null}
          onClick={() => setDangerAt(danger ? null : v.ball)}
          className={`flex min-h-11 flex-wrap items-center gap-x-2 rounded-xl px-3 py-2 text-left ring-1 disabled:opacity-50 ${
            danger
              ? 'bg-gold-400 text-night-950 ring-gold-400'
              : 'bg-gold-400/10 text-gold-300 ring-gold-400/50 hover:bg-gold-400/20'
          }`}
        >
          <span className="font-bold">
            {danger ? (
              'Danger ball is on'
            ) : (
              <>
                <span aria-hidden="true">⭐</span> Danger ball
              </>
            )}
          </span>
          <span className="text-xs">
            {danger
              ? 'Now pick a number: it and the ones beside it are out.'
              : `${n.bowler.name} has one: your number and the ones beside it are all out.`}
          </span>
        </button>
      ) : null}

      {tab === 'LIVE' && v.status === 'PLAYING' && (v.myTurn === 'BAT' || v.myTurn === 'BOWL') ? (
        <fieldset className="mb-1" data-testid="hand-picks" data-guide="picks">
          <legend className="sr-only">Your number</legend>
          <div className="grid grid-cols-5 gap-2">
            {buttons.map((b) => (
              <Button
                key={b.n}
                className="min-h-14 text-xl"
                variant={b.chosen ? 'primary' : 'secondary'}
                disabled={!b.enabled || busy || !live}
                onClick={() => run(() => source.pick(v.ball, b.n, danger))}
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
                  <span className="block">
                    {o.name}
                    <StarMark star={starOf(o.playerId)} />
                  </span>
                  <span className="block font-normal text-ink-muted">{figures(o.playerId)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
      {tab === 'TEAM' && v.team ? (
        <HandTeam
          team={v.team}
          star={starOf}
          disabled={busy || !live || v.paused}
          onChange={(c) => void run(() => source.team(c))}
        />
      ) : null}
      {tab === 'LIVE' && v.team?.impact.options.length ? (
        <button
          type="button"
          className="min-h-9 self-start rounded-lg px-3 text-xs font-semibold text-gold-300 ring-1 ring-gold-400/50 hover:bg-gold-400/10"
          onClick={() => setTab('TEAM')}
        >
          Bring on your Impact Player
        </button>
      ) : null}
      {tab === 'LIVE' && n ? (
        <div className="flex flex-col gap-3 rounded-xl bg-night-900/70 p-3 ring-1 ring-night-700">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ink-muted">
              Innings {n.innings} · Over {oversOf(n.over * 6 + n.legalInOver)}
            </span>
            {n.legalInOver === 0 && n.over > 0 ? (
              <span className="rounded bg-night-800 px-1.5 py-0.5 text-[11px] font-semibold text-gold-300 ring-1 ring-gold-400/30">
                End of Over {n.over}
              </span>
            ) : null}
            {n.freeHit ? (
              <span className="rounded bg-gold-400 px-1.5 py-0.5 text-[11px] font-bold text-night-950">
                FREE HIT
              </span>
            ) : null}
            {timeline.length ? (
              <span className="flex items-center gap-2 sm:ml-auto">
                <span className="text-xs text-ink-muted">Last balls</span>
                <Balls
                  balls={timeline.slice(-6).map((x) => (x.text === 'No-ball' ? 'nb' : x.text))}
                />
              </span>
            ) : null}
          </div>
          <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 md:gap-6">
            <BattersTable rows={[{ ...n.striker, strike: true }, n.nonStriker].map(withStar)} />
            <BowlersTable
              rows={bowlersNow(v).map((b) => ({
                ...withStar(b),
                note: b.current ? 'this over' : 'last over',
              }))}
            />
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
