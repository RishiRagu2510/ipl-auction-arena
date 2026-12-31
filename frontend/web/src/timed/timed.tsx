// The timing match (docs/adr/0086 and 0087), a trial: 2 overs a side against the computer, in 3D over the
// whole screen. Batting, hit left or right as the ball arrives; bowling, choose a ball and stop the meter.
// It runs on this device only and is not stored, because nothing counts; the rules are in
// @arena/cricket-physics and the picture in @arena/game-3d (loaded only here).
import {
  BALL_KINDS,
  type BallKind,
  ballPath,
  behind,
  flightMs,
  LENGTHS,
  type Length,
  type Level,
  pickOf,
  playTimed,
  pressMs,
  type Side,
  TIMED,
  type TimedBall,
  type TimedInput,
  type TimedShot,
  type Way,
} from '@arena/cricket-physics';
import type { Stage, StageBall } from '@arena/game-3d';
import { Alert, Button } from '@arena/ui';
import { useEffect, useRef, useState } from 'react';
import { soundOn, sounds } from '../auction/sound';
import { Balls } from '../season/ball-marks';
import {
  ballLine,
  ballMark,
  chase,
  KIND_WORDS,
  LENGTH_WORDS,
  meterAt,
  resultWords,
  SWING_WORDS,
  score,
} from './words';

/** A fast bowler runs in from further back. */
const RUN_UP_MS = { FAST: 3000, SPIN: 2300 } as const;
const runUp = (kind: BallKind) => RUN_UP_MS[kind === 'SPIN' ? 'SPIN' : 'FAST'];
/** The ball flies slower than a real one, so that the eye can follow it. */
const SLOW: Record<Level, number> = { EASY: 1.6, NORMAL: 1.25 };
/** One way across the meter. */
const SWEEP_MS: Record<Level, number> = { EASY: 1000, NORMAL: 720 };
/** When the result is told, and how long it stays: a big hit is watched first. */
const TELL_MS = (b: TimedBall) =>
  b.out === 'BOWLED'
    ? 250
    : behind(b)
      ? 750
      : b.out
        ? 2050
        : b.runs === 6
          ? 1700
          : b.runs === 4
            ? 1500
            : 900;
/** At least this long after that; the picture itself says when it is over. */
const STAY_MS = 1200;

type Phase = 'START' | 'FLYING' | 'CHOOSE' | 'METER' | 'DONE';

const choice = (on: boolean) =>
  `min-h-11 rounded-xl px-2 text-sm font-semibold ring-1 transition disabled:opacity-60 ${
    on ? 'bg-gold-400 text-night-950 ring-gold-400' : 'bg-night-900/90 text-ink ring-night-500'
  }`;

export function TimedMatch({ onClose }: { onClose: () => void }) {
  const [level, setLevel] = useState<Level>('EASY');
  const [first, setFirst] = useState<Side | null>(null);
  if (!first)
    return (
      <div className="flex flex-col gap-3" data-testid="timed">
        <ul className="list-disc pl-5 text-ink-muted">
          <li>
            Batting: hit left or right (arrow keys, or tap that side) as the ball reaches the gold
            line.
          </li>
          <li>Bowling: choose a ball, then stop the marker on green.</li>
          <li>2 overs or 3 wickets a side. Mix your bowling: the computer learns.</li>
          <li>A phone turned sideways shows more of the ground.</li>
        </ul>
        <fieldset className="grid grid-cols-2 gap-2 sm:max-w-xs">
          <legend className="mb-1 font-medium">Level</legend>
          {(['EASY', 'NORMAL'] as const).map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={level === l}
              className={choice(level === l)}
              onClick={() => setLevel(l)}
            >
              {l === 'EASY' ? 'Easy' : 'Normal'}
            </button>
          ))}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setFirst('YOU')}>Bat first</Button>
          <Button onClick={() => setFirst('COMPUTER')}>Bowl first</Button>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
        </div>
      </div>
    );
  return <Play level={level} first={first} onAgain={() => setFirst(null)} onClose={onClose} />;
}

function Play({
  level,
  first,
  onAgain,
  onClose,
}: {
  level: Level;
  first: Side;
  onAgain: () => void;
  onClose: () => void;
}) {
  const [seed] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0] ?? 1);
  const [inputs, setInputs] = useState<TimedInput[]>([]);
  const [phase, setPhase] = useState<Phase>('START');
  const [last, setLast] = useState<TimedBall | null>(null);
  const [swung, setSwung] = useState<TimedBall['timing'] | null>(null);
  const [shot, setShot] = useState<TimedShot>('BIG');
  const [kind, setKind] = useState<BallKind>('FAST');
  const [length, setLength] = useState<Length>('GOOD');
  const [ground, setGround] = useState<'LOADING' | 'READY' | 'NONE'>('LOADING');
  const [replay, setReplay] = useState(false);
  const [above, setAbove] = useState(false);
  const [calm] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const meterFrom = useRef(0);
  const timers = useRef<number[]>([]);
  const alive = useRef(true);
  /** He looks at the whole ground: the match waits. */
  const looking = useRef(false);
  /** Fingers (or the mouse) turning the camera, and where they are. */
  const hand = useRef(new Map<number, { x: number; y: number }>());
  /** On to the next ball, once this one's result is told. */
  const skip = useRef<(() => void) | null>(null);
  const answer = useRef<(way: Way, shot: TimedShot, at: number) => void>(() => {});

  const s = playTimed(seed, first, inputs, level);
  const batting = s.next?.batting ?? s.log.at(-1)?.batting ?? first;
  const mine = batting === 'YOU';
  const inningsNo = s.next?.innings ?? 2;
  // The last ball of the first innings is watched to its end before the sides change.
  const viewed: Side = phase === 'FLYING' && last ? last.batting : batting;

  const later = (at: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, Math.max(0, at - performance.now())));
  };

  // The whole screen, above the room; the page behind stays where it is.
  useEffect(() => {
    alive.current = true;
    const el = dialog.current;
    if (el && !el.open) el.showModal();
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      alive.current = false;
      document.body.style.overflow = overflow;
      for (const t of timers.current) clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    let gone = false;
    let made: Stage | null = null;
    import('@arena/game-3d')
      .then(({ createStage }) => {
        if (gone || !canvas.current) return;
        made = createStage(canvas.current, {
          still: calm,
          onReplay: setReplay,
        });
        stage.current = made;
        setGround('READY');
      })
      .catch(() => {
        if (!gone) setGround('NONE');
      });
    return () => {
      gone = true;
      stage.current = null;
      made?.dispose();
    };
  }, [calm]);

  useEffect(() => {
    if (ground !== 'READY') return;
    stage.current?.ring(level === 'EASY');
    stage.current?.view(viewed === 'YOU' ? 'BAT' : 'BOWL');
  }, [ground, viewed, level]);

  useEffect(() => {
    if (ground !== 'READY') return;
    const spot = { SHORT: 9, GOOD: 6, FULL: 3 }[length];
    const choosing = phase === 'CHOOSE' || phase === 'METER';
    stage.current?.aim(choosing ? (kind === 'YORKER' ? 1.7 : spot) : null, kind === 'SPIN');
  }, [ground, phase, kind, length]);

  useEffect(() => {
    if (phase !== 'METER') return;
    let frame = requestAnimationFrame(function move() {
      const at = meterAt(performance.now() - meterFrom.current, SWEEP_MS[level]);
      if (marker.current) marker.current.style.left = `${(at + 100) / 2}%`;
      frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, [phase, level]);

  const look = (on: boolean) => {
    looking.current = on;
    setAbove(on);
    stage.current?.overview(on);
  };

  /** The ball is over: its result, the score, and what comes next. */
  const settle = (all: TimedInput[], ball: TimedBall, at: number, over: number) => {
    later(at + TELL_MS(ball), () => {
      setInputs(all);
      setLast(ball);
      setSwung(null);
      if (soundOn()) {
        if (ball.out) sounds.wicket();
        else if (ball.runs === 6) sounds.six();
        else if (ball.runs === 4) sounds.four();
      }
      const after = playTimed(seed, first, all, level);
      let gone = false;
      const next = () => {
        if (gone) return;
        // He is looking round: the game waits for him.
        if (hand.current.size || looking.current) {
          later(performance.now() + 400, next);
          return;
        }
        gone = true;
        skip.current = null;
        if (!after.next) setPhase('DONE');
        else if (after.next.innings !== ball.innings) setPhase('START');
        else if (after.next.batting === 'YOU') face(all);
        else {
          stage.current?.play(null);
          setPhase('CHOOSE');
        }
      };
      later(Math.max(over, performance.now() + (calm ? 1700 : STAY_MS)), next);
      // Seen it: on to the next ball. Not at once, or a late press for the last one would do it.
      later(performance.now() + 350, () => {
        if (!gone) skip.current = next;
      });
    });
  };

  const finish = (before: TimedInput[], b: StageBall, input: TimedInput) => {
    const all = [...before, input];
    const ball = playTimed(seed, first, all, level).log.at(-1);
    if (!ball) return;
    const over = stage.current?.play({ ...b, ball }) ?? 0;
    if (ball.shot) setSwung(ball.timing);
    settle(all, ball, Math.max(b.contactAt, b.swing?.at ?? 0), over);
  };

  /** The computer bowls to the player. */
  const face = (all: TimedInput[]) => {
    if (!alive.current) return;
    if (document.hidden) {
      // Nobody is looking: wait for him.
      later(performance.now() + 500, () => face(all));
      return;
    }
    const d = playTimed(seed, first, all, level).next?.delivery;
    if (!d) return;
    setLast(null);
    setSwung(null);
    setPhase('FLYING');
    const pick = pickOf(d, Math.random() < 0.5 ? -1 : 1);
    const startAt = performance.now();
    const releaseAt = startAt + runUp(d.kind);
    const path = ballPath(pick);
    const ms = flightMs(pick) * SLOW[level];
    const contactAt = releaseAt + ms;
    const pressAt = releaseAt + pressMs(path, ms);
    const b: StageBall = {
      startAt,
      releaseAt,
      pressAt,
      contactAt,
      path,
      swing: null,
      ball: null,
      spread: Math.random(),
      spin: d.kind === 'SPIN',
    };
    stage.current?.play(b);
    let done = false;
    later(pressAt + TIMED.reachMs, () => {
      if (done) return;
      done = true;
      finish(all, b, { bat: null });
    });
    answer.current = (way, how, at) => {
      if (done || at < releaseAt) return;
      done = true;
      finish(
        all,
        { ...b, swing: { at, way, shot: how } },
        { bat: { shot: how, way, deltaMs: Math.round(at - pressAt) } },
      );
    };
  };

  /** The player's ball, once he has stopped the meter. */
  const bowl = (meter: number) => {
    const all: TimedInput[] = [...inputs, { bowl: { kind, length, meter } }];
    const ball = playTimed(seed, first, all, level).log.at(-1);
    if (!ball) return;
    setPhase('FLYING');
    const pick = pickOf(ball.delivery, Math.random() < 0.5 ? -1 : 1);
    if (ball.wide) pick.lineCm = 110;
    const startAt = performance.now();
    const releaseAt = startAt + runUp(ball.delivery.kind);
    const path = ballPath(pick);
    const ms = flightMs(pick) * SLOW[level];
    const contactAt = releaseAt + ms;
    const pressAt = releaseAt + pressMs(path, ms);
    const off = { PERFECT: 0, GOOD: 30, EARLY: -150, LATE: 110, MISSED: 160 }[ball.timing];
    const over =
      stage.current?.play({
        startAt,
        releaseAt,
        pressAt,
        contactAt,
        path,
        swing: ball.shot ? { at: pressAt + off, way: ball.way ?? 'RIGHT', shot: ball.shot } : null,
        ball,
        spread: Math.random(),
        spin: ball.delivery.kind === 'SPIN',
      }) ?? 0;
    settle(all, ball, contactAt, over);
  };

  const stop = (at: number) => {
    if (phase === 'METER') bowl(Math.round(meterAt(at - meterFrom.current, SWEEP_MS[level])));
  };
  const live = phase === 'FLYING' && viewed === 'YOU';
  /** The camera is his: whenever he has no ball to hit. */
  const free = !live || last !== null;
  /** Between balls he can look at the whole ground. */
  const mayLook = ground === 'READY' && free && (phase !== 'METER' || above) && phase !== 'DONE';

  // Keys: the arrows hit left and right, up and down choose how; Space stops the meter. On key down, not
  // up: it is timing.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (e) => {
      if (e.repeat) return;
      if (above && (e.key.toLowerCase() === 'g' || e.key === ' ')) look(false);
      else if (mayLook && e.key.toLowerCase() === 'g') look(true);
      else if (above && !['q', 'e'].includes(e.key.toLowerCase())) return;
      else if (phase === 'METER' && e.key === ' ') stop(e.timeStamp);
      else if (phase === 'FLYING' && last && e.key === ' ') skip.current?.();
      else if (live && e.key === 'ArrowLeft') answer.current('LEFT', shot, e.timeStamp);
      else if (live && e.key === 'ArrowRight') answer.current('RIGHT', shot, e.timeStamp);
      else if (mine && e.key === 'ArrowUp') setShot('BIG');
      else if (mine && e.key === 'ArrowDown') setShot('GROUND');
      else if (mine && e.key.toLowerCase() === 'b') setShot('BEHIND');
      else if (free && e.key.toLowerCase() === 'q') stage.current?.look(-0.4, 0);
      else if (free && e.key.toLowerCase() === 'e') stage.current?.look(0.4, 0);
      else return;
      e.preventDefault();
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const now = s.innings.at(-1);
  const shown = s.log.filter((b) => b.innings === (last?.innings ?? inningsNo));
  const need = chase(s);
  const big = last
    ? last.out
      ? 'OUT!'
      : last.runs === 6
        ? 'SIX!'
        : last.runs === 4
          ? 'FOUR!'
          : null
    : null;
  // The same words on the big screens in the ground.
  const team = now?.batting === 'YOU' ? 'You' : 'Computer';
  const screenTitle = big ?? (now ? `${team} ${now.runs}/${now.wickets}` : 'ARENA');
  const screenLine = big && now ? `${team} ${score(now)}` : (need ?? `${TIMED.overs} overs a side`);
  useEffect(() => {
    if (ground === 'READY') stage.current?.screen(screenTitle, screenLine);
  }, [ground, screenTitle, screenLine]);
  return (
    <dialog
      ref={dialog}
      aria-label="Match with timing"
      data-testid="timed"
      onClose={onClose}
      className="m-0 h-dvh max-h-none w-screen max-w-none select-none overflow-hidden bg-night-950 p-0 text-sm text-ink"
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={
          viewed === 'YOU'
            ? 'The ground, from behind the batter'
            : 'The ground, from behind the bowler'
        }
        data-ground={ground}
        className={`absolute inset-0 size-full touch-none ${free ? 'cursor-grab active:cursor-grabbing' : ''}`}
        onPointerDown={(e) => {
          if (free) {
            e.currentTarget.setPointerCapture(e.pointerId);
            hand.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            return;
          }
          const left = e.clientX < e.currentTarget.clientWidth / 2;
          answer.current(left ? 'LEFT' : 'RIGHT', shot, e.timeStamp);
        }}
        onPointerMove={(e) => {
          const was = hand.current.get(e.pointerId);
          if (!was) return;
          const now = { x: e.clientX, y: e.clientY };
          const other = [...hand.current].find(([id]) => id !== e.pointerId)?.[1];
          hand.current.set(e.pointerId, now);
          if (!free) return;
          if (other) {
            // Two fingers: nearer and further.
            const [before, after] = [was, now].map((p) => Math.hypot(p.x - other.x, p.y - other.y));
            if (before && after) stage.current?.zoom(before / after);
            return;
          }
          // Across the whole picture is once round.
          const wide = Math.min(900, e.currentTarget.clientWidth);
          stage.current?.look(
            ((was.x - now.x) / wide) * Math.PI * 2,
            ((now.y - was.y) / wide) * Math.PI,
          );
        }}
        onPointerUp={(e) => hand.current.delete(e.pointerId)}
        onPointerCancel={(e) => hand.current.delete(e.pointerId)}
        onWheel={(e) => {
          if (free) stage.current?.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
        }}
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
        <div className="flex items-start justify-between gap-2 bg-gradient-to-b from-night-950/80 to-transparent p-3 pb-8 sm:p-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap gap-2">
              {s.innings.map((i) => (
                <p
                  key={i.batting}
                  className={`rounded-lg px-3 py-1.5 ring-1 ${
                    i === now
                      ? 'bg-night-900/90 text-base font-bold ring-gold-400'
                      : 'bg-night-900/80 text-ink-muted ring-night-600'
                  }`}
                >
                  {i.batting === 'YOU' ? 'You' : 'Computer'}{' '}
                  <span className="tabular-nums">{score(i)}</span>
                </p>
              ))}
            </div>
            {need ? (
              <p className="self-start rounded-lg bg-gold-400 px-3 py-1 font-bold text-night-950">
                {need}
              </p>
            ) : null}
            {shown.length ? (
              <div className="self-start rounded-lg bg-night-900/80 p-1.5">
                <Balls balls={shown.slice(-8).map(ballMark)} />
              </div>
            ) : null}
          </div>
          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-2">
            <Button className="bg-night-900/90" variant="secondary" onClick={onClose}>
              Leave
            </Button>
            {mayLook ? (
              <Button
                className="bg-night-900/90"
                variant="secondary"
                aria-pressed={above}
                onClick={() => look(!above)}
              >
                {above ? 'Back to the match' : 'Whole ground'}
              </Button>
            ) : null}
          </div>
        </div>

        <div
          className={`flex flex-col items-center gap-2 px-4 text-center ${above ? 'hidden' : ''}`}
        >
          {ground === 'LOADING' ? (
            <p className="rounded-xl bg-night-900/90 px-4 py-2 font-semibold">
              Opening the ground…
            </p>
          ) : null}
          {ground === 'NONE' ? (
            <div className="max-w-sm">
              <Alert tone="error">
                This device could not draw the 3D ground. Try another browser.
              </Alert>
            </div>
          ) : null}
          {replay ? (
            <p className="self-end rounded-lg bg-bad px-3 py-1 font-black tracking-widest text-night-950">
              360° REPLAY
            </p>
          ) : null}
          {big && !replay ? (
            <p
              aria-hidden="true"
              className={`text-6xl font-black italic drop-shadow-[0_4px_0_rgb(0_0_0/0.55)] sm:text-8xl ${
                last?.out ? 'text-bad' : 'text-gold-300'
              }`}
            >
              {big}
            </p>
          ) : null}
          {swung ? (
            <p
              aria-hidden="true"
              className={`rounded-xl bg-night-950/80 px-4 py-1.5 text-2xl font-black ${
                swung === 'PERFECT' ? 'text-good' : swung === 'GOOD' ? 'text-gold-300' : 'text-bad'
              }`}
            >
              {SWING_WORDS[swung]}
            </p>
          ) : null}
          <p role="status" data-testid="timed-line" className="font-semibold">
            {last ? (
              <span className="inline-block rounded-xl bg-night-950/85 px-4 py-2">
                {ballLine(last)}
              </span>
            ) : null}
          </p>
        </div>

        {above ? (
          <p className="mx-3 mb-4 self-center rounded-xl bg-night-950/85 px-4 py-2 text-center">
            All 11 in the field. Drag to turn, pinch or scroll to go nearer.
          </p>
        ) : null}
        <div
          className={`pointer-events-auto mx-auto flex w-full max-w-2xl flex-col gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${above ? 'hidden' : ''}`}
        >
          {phase === 'FLYING' && last ? (
            <button
              type="button"
              className="min-h-11 self-end rounded-xl bg-night-950/85 px-4 font-bold text-ink ring-1 ring-night-500"
              onClick={() => skip.current?.()}
            >
              Skip ▸ <span className="text-xs font-medium text-ink-muted">Space</span>
            </button>
          ) : null}
          {phase === 'START' && ground === 'READY' ? (
            <div className="flex flex-col items-center gap-2 self-center rounded-2xl bg-night-950/85 p-4 text-center">
              <p>
                {mine
                  ? 'Your turn to bat. Hit to the side the ball is on, as it reaches the gold line.'
                  : 'Your turn to bowl: 2 overs.'}
              </p>
              {mine ? (
                <p className="text-ink-muted">
                  Behind: past the keeper with the ball’s own pace. Good to a fast ball, bad to a
                  slower one or a yorker.
                </p>
              ) : null}
              <p className="text-ink-muted">
                Drag the picture to look around. “Whole ground” (G) shows all 11 fielders.
              </p>
              <Button
                onClick={() => {
                  setLast(null);
                  if (mine) face(inputs);
                  else setPhase('CHOOSE');
                }}
              >
                {mine ? 'Start batting' : 'Start bowling'}
              </Button>
            </div>
          ) : null}
          {live ? (
            // Out of the way of the replay, their place kept.
            <div
              className={`grid grid-cols-2 gap-2 sm:grid-cols-[1fr_auto_1fr] ${last ? 'invisible' : ''}`}
            >
              <div className="col-span-2 grid grid-cols-3 gap-2 sm:order-2 sm:col-span-1 sm:grid-cols-1 sm:gap-1">
                {(
                  [
                    ['BIG', 'Big hit ↑'],
                    ['GROUND', 'Along the ground ↓'],
                    ['BEHIND', 'Behind (B)'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={shot === id}
                    className={choice(shot === id)}
                    onClick={() => setShot(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {(
                [
                  ['LEFT', '◀ Hit left'],
                  ['RIGHT', 'Hit right ▶'],
                ] as const
              ).map(([way, label]) => (
                <button
                  key={way}
                  type="button"
                  className={`min-h-16 touch-manipulation rounded-2xl bg-night-900/90 text-lg font-black text-ink ring-2 ring-gold-400 active:bg-gold-400 active:text-night-950 ${way === 'LEFT' ? 'sm:order-1' : 'sm:order-3'}`}
                  onPointerDown={(e) => answer.current(way, shot, e.timeStamp)}
                  onClick={(e) =>
                    e.detail === 0 ? answer.current(way, shot, e.timeStamp) : undefined
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          {phase === 'CHOOSE' || phase === 'METER' ? (
            <>
              <fieldset className="grid grid-cols-4 gap-2" disabled={phase !== 'CHOOSE'}>
                <legend className="sr-only">Ball</legend>
                {BALL_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={kind === k}
                    className={choice(kind === k)}
                    onClick={() => setKind(k)}
                  >
                    {KIND_WORDS[k]}
                  </button>
                ))}
              </fieldset>
              <fieldset className="grid grid-cols-3 gap-2" disabled={phase !== 'CHOOSE'}>
                <legend className="sr-only">
                  {kind === 'YORKER' ? 'Length: a yorker is always full' : 'Length'}
                </legend>
                {LENGTHS.map((l) => {
                  const on = kind === 'YORKER' ? l === 'FULL' : length === l;
                  return (
                    <button
                      key={l}
                      type="button"
                      aria-pressed={on}
                      disabled={kind === 'YORKER'}
                      className={choice(on)}
                      onClick={() => setLength(l)}
                    >
                      {l === 'GOOD' ? 'Good' : LENGTH_WORDS[l]}
                    </button>
                  );
                })}
              </fieldset>
              <div
                aria-hidden="true"
                className="relative h-8 overflow-hidden rounded-lg bg-bad ring-2 ring-night-950"
              >
                <span
                  className="absolute inset-y-0 bg-gold-400"
                  style={{ left: `${50 - TIMED.yellow / 2}%`, width: `${TIMED.yellow}%` }}
                />
                <span
                  className="absolute inset-y-0 bg-good"
                  style={{ left: `${50 - TIMED.green / 2}%`, width: `${TIMED.green}%` }}
                />
                {phase === 'METER' ? (
                  <span
                    ref={marker}
                    className="absolute inset-y-0 w-1.5 -translate-x-1/2 rounded bg-night-950 ring-2 ring-white"
                  />
                ) : null}
              </div>
              {phase === 'METER' ? (
                <button
                  key="stop"
                  type="button"
                  className="min-h-14 touch-manipulation rounded-xl bg-gold-400 text-base font-bold text-night-950"
                  onPointerDown={(e) => stop(e.timeStamp)}
                  onClick={(e) => (e.detail === 0 ? stop(e.timeStamp) : undefined)}
                >
                  Stop on green <span className="text-xs font-medium">(or Space)</span>
                </button>
              ) : (
                <Button
                  key="go"
                  className="min-h-14"
                  onClick={() => {
                    setLast(null);
                    stage.current?.play(null);
                    meterFrom.current = performance.now();
                    setPhase('METER');
                  }}
                >
                  Bowl
                </Button>
              )}
            </>
          ) : null}
          {phase === 'DONE' ? (
            <div className="flex flex-col items-center gap-3 self-center rounded-2xl bg-night-950/90 p-5">
              <p className="text-3xl font-black" data-testid="timed-result">
                {resultWords(s)}
              </p>
              <div className="flex gap-2">
                <Button onClick={onAgain}>Play again</Button>
                <Button variant="secondary" onClick={onClose}>
                  Close
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
