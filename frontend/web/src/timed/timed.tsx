// The match in 3D (docs/adr/0086, 0087), over the whole screen: 2 overs a side against the computer for fun, or a
// match of the season (docs/adr/0110), 5 overs a side against the computer or a friend. Batting, hit left or right as the ball arrives; bowling, choose a ball, drag
// the cursor to where it is to pitch, then stop the swing (or spin) dial and the speed dial.
// For fun it runs on this device only and nothing is kept; in the season every ball goes to the server, which
// works it out itself. The rules are in @arena/cricket-physics and the picture in @arena/game-3d (loaded only here).
import {
  BALLS,
  type BallKind,
  type BowlHalf,
  ballPath,
  behind,
  canMove,
  type Delivery,
  type Fielder,
  flightMs,
  kindsOf,
  type Lbw,
  type Level,
  leftArm,
  lengthAt,
  MUCH,
  named,
  pickOf,
  pressMs,
  type Side,
  SPOT,
  SURFACES,
  type Surface,
  speedsOf,
  TIMED,
  type TimedBall,
  type TimedInput,
  type TimedShot,
  timedCard,
  type Way,
} from '@arena/cricket-physics';
import type { Stage, StageBall } from '@arena/game-3d';
import { Alert, Button } from '@arena/ui';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { murmur, setSoundOn, soundOn, sounds } from '../auction/sound';
import { MatchBoard } from '../season/match-board';
import { boardOf, matchBoard } from './board';
import { FieldEditor, onMap, savedField } from './field-editor';
import { type Now, nowOf, tidy } from './now';
import { isWhat, type Man, PickPlayer, Shirt } from './pick-player';
import { buildOf, type Meeting, type Person, surname } from './squads';
import { Strip } from './strip';
import { FLICK, isUp, type Swipe, strokeOf, swipeOf, type Touch, tapOf } from './swipe';
import {
  ballLine,
  chase,
  dialAt,
  does,
  KIND_WORDS,
  muchWords,
  resultWords,
  SHOT_WORDS,
  SURFACE_WORDS,
  SWING_WORDS,
  score,
  spotWords,
  TRACK_WORDS,
} from './words';

/** A fast bowler runs in from further back. */
const RUN_UP_MS = { FAST: 3000, SPIN: 2300 } as const;
const runUp = (kind: BallKind) => RUN_UP_MS[BALLS[kind].spin ? 'SPIN' : 'FAST'];
/** Where a ball may be put, cm. */
const onPitch = (p: { x: number; len: number }) => ({
  x: Math.round(Math.min(SPOT.x, Math.max(-SPOT.x, p.x))),
  len: Math.round(Math.min(SPOT.to, Math.max(SPOT.from, p.len))),
});
/** The ball flies slower than a real one, so that the eye can follow it. */
const SLOW: Record<Level, number> = { EASY: 1.6, NORMAL: 1.25 };
/** The arrow keys move the cursor, as seen from behind the bowler: up is nearer to the batter. */
const NUDGE: Record<string, readonly [number, number] | undefined> = {
  ArrowUp: [0, -20],
  ArrowDown: [0, 20],
  ArrowLeft: [5, 0],
  ArrowRight: [-5, 0],
};
const SHOT_KEYS: Record<string, TimedShot | undefined> = {
  arrowup: 'BIG',
  arrowdown: 'GROUND',
  d: 'BLOCK',
  s: 'SWEEP',
  b: 'BEHIND',
  i: 'ACROSS',
};
/** The swipe that sets a dial going does not stop it at once. */
const SETTLE_MS = 300;
/** How long he may think about a review. */
const REVIEW_MS = 10_000;
const PAD_FLICK = { far: 28, within: 120 } as const;
/** One way across a dial. */
const SWEEP_MS: Record<Level, number> = { EASY: 1000, NORMAL: 720 };
/** When the result is told, and how long it stays: a big hit is watched first. */
const TELL_MS = (b: TimedBall) =>
  // The picture says when: run out, LBW, back to the bowler.
  b.lbw || b.out === 'RUN_OUT' || b.own || (b.edge && b.out)
    ? 0
    : b.out === 'BOWLED'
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

/** WAIT: between two owners, the other one has to do something first. */
type Phase = 'START' | 'FLYING' | 'CHOOSE' | 'MOVE' | 'SPEED' | 'WAIT' | 'DONE';

/** My part of a ball, for the server. */
export interface Move extends TimedInput {
  ball: number;
}
/** A match of the season: where the server has it, and how to tell the server what I did. */
export interface Season {
  seed: number;
  overs: number;
  /** Two owners play it. */
  both: boolean;
  /** Who is on the other side: an owner's name or a team's. */
  rival: string;
  played: readonly TimedInput[];
  /** Between two owners: what has been sent for the ball being played, and what I am asked for. */
  pending: TimedInput | null;
  myTurn: 'TOSS' | 'BAT' | 'BOWL' | 'REVIEW' | null;
  deadline: number | null;
  /** I did not answer twice: the computer plays for me. */
  away: boolean;
  paused: boolean;
  /** He was in the middle of it: no start button, on at once. */
  resumed: boolean;
  /** GONE: that ball has been played without me. */
  send: (m: Move, asked: boolean) => Promise<'OK' | 'GONE'>;
  back: () => void;
}

/** What a dial says where its needle is, 0 to 1. */
const muchAt = (at: number) => Math.round((MUCH.from + at * (MUCH.to - MUCH.from)) / 10) * 10;
const kphAt = (k: BallKind, at: number) => {
  const [from, to] = speedsOf(k);
  return Math.round(from + at * (to - from));
};
const turned = (at: number) => `rotate(${(at * 180).toFixed(1)} 50 52)`;

const choice = (on: boolean) =>
  `min-h-11 rounded-xl px-2 text-sm font-semibold ring-1 transition disabled:opacity-60 ${
    on ? 'bg-gold-400 text-night-950 ring-gold-400' : 'bg-night-900/90 text-ink ring-night-500'
  }`;

export function TimedMatch({
  meeting,
  onClose,
}: {
  /** The two squads; null: too few players yet, and nobody has a name. */
  meeting: Meeting | null;
  onClose: () => void;
}) {
  const [night, setNight] = useState(false);
  const [loud, setLoud] = useState(soundOn);
  const [level, setLevel] = useState<Level>('EASY');
  const [surface, setSurface] = useState<Surface>('NORMAL');
  const [first, setFirst] = useState<Side | null>(null);
  if (!first)
    return (
      <div className="flex flex-col gap-3" data-testid="timed">
        <ul className="list-disc pl-5 text-ink-muted">
          <li>
            Batting: swipe as the ball reaches the gold line, to anywhere in the ground. With a
            mouse a quick flick is enough, no need to press.
          </li>
          <li>
            Bowling: drag the cursor to where the ball is to pitch and choose the ball. Swipe up to
            start: stop the swing or spin dial first, then the speed dial, and he bowls. More is
            harder to hit, but misses its spot more often. “Set field” puts your nine men where you
            want them.
          </li>
          <li>Given out LBW, or an appeal turned down? You have one review in each innings.</li>
          <li className="max-sm:hidden">
            Keys: ← → hit, D block, S sweep, B behind, I inside out, L leave, Space bowls, O over or
            around the wicket.
          </li>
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
        <fieldset className="grid grid-cols-2 gap-2 sm:max-w-xs">
          <legend className="mb-1 font-medium">Time</legend>
          {([false, true] as const).map((x) => (
            <button
              key={String(x)}
              type="button"
              aria-pressed={night === x}
              className={choice(night === x)}
              onClick={() => setNight(x)}
            >
              {x ? 'Night' : 'Day'}
            </button>
          ))}
        </fieldset>
        <fieldset className="sm:max-w-md">
          <legend className="mb-1 font-medium">Pitch</legend>
          <div className="grid grid-cols-4 gap-2">
            {SURFACES.map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={surface === x}
                className={choice(surface === x)}
                onClick={() => setSurface(x)}
              >
                {SURFACE_WORDS[x][0]}
              </button>
            ))}
          </div>
          <p className="mt-1 text-ink-muted" aria-live="polite" data-testid="surface-words">
            {SURFACE_WORDS[surface][1]}
          </p>
        </fieldset>
        <label className="flex min-h-11 items-center gap-2 font-medium">
          <input
            type="checkbox"
            className="size-5"
            checked={loud}
            onChange={(e) => {
              setSoundOn(e.target.checked);
              setLoud(e.target.checked);
            }}
          />
          Sound: bat, stumps and crowd
        </label>
        {meeting ? <Sheet meeting={meeting} /> : null}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setFirst('YOU')}>Bat first</Button>
          <Button onClick={() => setFirst('COMPUTER')}>Bowl first</Button>
          <Button variant="ghost" onClick={onClose}>
            Back
          </Button>
        </div>
      </div>
    );
  return (
    <Play
      level={level}
      first={first}
      night={night}
      surface={surface}
      meeting={meeting}
      onAgain={() => setFirst(null)}
      onClose={onClose}
    />
  );
}

const starred = (p: Person) => (
  <>
    {surname(p.name)}
    {p.star ? (
      <span title="Star">
        {' '}
        <span aria-hidden="true">⭐</span>
        <span className="sr-only">(star)</span>
      </span>
    ) : null}
  </>
);

/** Who plays, and what a star is worth. */
function Sheet({ meeting }: { meeting: Meeting }) {
  const list = (side: 'YOU' | 'COMPUTER', what: 'bat' | 'bowl') =>
    meeting.teams[side][what].flatMap((p) => {
      const x = meeting.people.get(p.id);
      return x ? [<li key={p.id}>{starred(x)}</li>] : [];
    });
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-night-900 p-3 ring-1 ring-night-700">
      <div className="grid gap-3 sm:grid-cols-2">
        {(['YOU', 'COMPUTER'] as const).map((side) => (
          <div key={side}>
            <h3 className="font-bold">{side === 'YOU' ? meeting.you.name : meeting.them.name}</h3>
            <p className="text-ink-muted">Batting order</p>
            <ol className="flex flex-wrap gap-x-3">{list(side, 'bat')}</ol>
            <p className="mt-1 text-ink-muted">Can bowl</p>
            <ul className="flex flex-wrap gap-x-3">{list(side, 'bowl')}</ul>
          </div>
        ))}
      </div>
      <p className="text-ink-muted">
        ⭐ Each team’s 3 dearest players. A star batter has a little more time to hit; against a
        star bowler there is a little less.
      </p>
    </div>
  );
}

export function Play({
  season,
  level,
  first,
  night,
  surface,
  meeting,
  onAgain,
  onClose,
}: {
  season?: Season;
  level: Level;
  first: Side;
  night: boolean;
  surface: Surface;
  meeting: Meeting | null;
  /** For fun only. */
  onAgain?: () => void;
  onClose: () => void;
}) {
  const [random] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0] ?? 1);
  const [inputs, setInputs] = useState<TimedInput[]>(() => [...(season?.played ?? [])]);
  const both = season?.both ?? false;
  /** Balls on their way to the server, one after the other. */
  const queue = useRef(Promise.resolve());
  const [saving, setSaving] = useState(0);
  /** The server has played on without me. */
  const [lost, setLost] = useState(false);
  /** Waits for a ball only the other owner can end, as he may ask for a review. */
  const theirs = useRef<{ ball: number; tell: (x: TimedInput) => void } | null>(null);
  const [phase, setPhase] = useState<Phase>('START');
  const [last, setLast] = useState<TimedBall | null>(null);
  /** The shot a swipe was understood as. */
  const [played, setPlayed] = useState<TimedShot | null>(null);
  /** The finger that swipes, and where it has been; `done`: it has had its shot. */
  const stroke = useRef<{ id: number; touches: Touch[]; done: boolean } | null>(null);
  /** The mouse over the picture, or over the bowling pad, without a button down. */
  const air = useRef<Touch[]>([]);
  /** A finger on the bowling pad. */
  const pad = useRef<{ id: number; touches: Touch[]; done: boolean } | null>(null);
  const trail = useRef<SVGLineElement>(null);
  /** The ball in the air. */
  const facing = useRef<Delivery | null>(null);
  const [swung, setSwung] = useState<TimedBall['timing'] | null>(null);
  const [shot, setShot] = useState<TimedShot>('BIG');
  const [wanted, setKind] = useState<BallKind>('FAST');
  /** What the dials have said so far for this ball: they run one after the other. */
  const [dials, setDials] = useState<{ much?: number; kph?: number }>({});
  const [round, setRound] = useState(false);
  /** Where it is to pitch. */
  const [spot, setSpot] = useState({ x: 8, len: 600 });
  /** The finger on the cursor, and how far beside it. */
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  /** The bowler named for the next over, and the over he was asked about last. */
  const [chosen, setChosen] = useState<number | null>(null);
  const [askedFor, setAskedFor] = useState('');
  /** The scorecard so far, between the innings. */
  const [sheet, setSheet] = useState(false);
  /** The cards on the screen: who bowls, who opens, who comes in next. The match waits behind them. */
  const [cards, setCards] = useState<'BOWL' | 'OPEN' | 'NEXT' | null>(null);
  const choosing = useRef(false);
  /** My two openers, for one innings; and who comes in after the next wicket. */
  const [pair, setPair] = useState<{ for: string; ids: number[] } | null>(null);
  const [then, setThen] = useState<number | null>(null);
  /** The same for a ball already on its way. */
  const comesIn = useRef<number | null>(null);
  /** His own field, if he has set one. */
  const [mineField, setMineField] = useState(savedField);
  const [editing, setEditing] = useState(false);
  /** An LBW decision against him: he may have it looked at. */
  const [asking, setAsking] = useState<{ given: boolean; answer: (asked: boolean) => void } | null>(
    null,
  );
  /** The third umpire at work: what he looks at, and how many steps have been shown. */
  const [third, setThird] = useState<{ lbw: Lbw; by: Side } | null>(null);
  const [step, setStep] = useState(0);
  const [ground, setGround] = useState<'LOADING' | 'READY' | 'NONE'>('LOADING');
  const [replay, setReplay] = useState(false);
  const [above, setAbove] = useState(false);
  const [calm] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const needle = useRef<SVGGElement>(null);
  const dialFrom = useRef(0);
  const timers = useRef<number[]>([]);
  const alive = useRef(true);
  /** He looks at the whole ground: the match waits. */
  const looking = useRef(false);
  /** Fingers (or the mouse) turning the camera, and where they are. */
  const hand = useRef(new Map<number, { x: number; y: number }>());
  /** On to the next ball, once this one's result is told. */
  const skip = useRef<(() => void) | null>(null);
  const answer = useRef<(way: Way, shot: TimedShot | 'LEAVE', at: number, aim?: number) => boolean>(
    () => false,
  );

  const teams = meeting?.teams;
  const play = (all: TimedInput[]): Now =>
    nowOf(
      {
        seed: season?.seed ?? random,
        first,
        level,
        teams,
        surface,
        rules: season && { overs: season.overs, wickets: 10, both },
      },
      all,
    );
  const rival = season?.rival ?? 'The computer';
  const plain = play(inputs);
  /** This innings, and this over. */
  const innsKey = `${plain.part}:${plain.next?.innings}`;
  const overKey = `${innsKey}:${plain.next?.over}`;
  // Against the computer I choose my openers; with a friend they are those of my batting order, as he is to know
  // whom he bowls to.
  const unbegun = !plain.log.some((b) => b.innings === plain.next?.innings);
  const mayOpen = !both && Boolean(teams) && plain.next?.batting === 'YOU' && unbegun;
  const openers = mayOpen && pair?.for === innsKey ? { openers: pair.ids } : {};
  const s = 'openers' in openers ? play([...inputs, openers]) : plain;
  const batting = s.next?.batting ?? s.last?.batting ?? first;
  const mine = batting === 'YOU';
  // The last ball of the first innings is watched to its end before the sides change.
  const viewed: Side = phase === 'FLYING' && last ? last.batting : batting;

  // Bowling: who, and what he bowls.
  const mayBowl = s.next?.mayBowl ?? [];
  const bowler =
    s.next?.bowler ?? (chosen !== null && mayBowl.includes(chosen) ? chosen : (mayBowl[0] ?? null));
  const bowls = bowler === null ? undefined : teams?.YOU.bowl.find((p) => p.id === bowler);
  const left = leftArm(bowls);
  /** The batter on strike is left-handed: the rules see him from his own side, the picture as it is. */
  const waiting = s.next?.waiting ?? [];
  const following = then !== null && waiting.includes(then) ? then : (waiting[0] ?? null);
  const flip = teams?.[batting].bat.find((p) => p.id === s.next?.striker)?.lefty ?? false;
  const meant = { x: flip ? -spot.x : spot.x, len: spot.len };
  // A yorker is not a button: it is a fast ball put at his toes.
  const kinds = kindsOf(bowls).filter((k): boolean => k !== 'YORKER');
  const kind = kinds.includes(wanted) ? wanted : (kinds[0] as BallKind);
  const running = phase === 'MOVE' || phase === 'SPEED';
  // As the dials say; until then the usual.
  const kph = (running ? dials.kph : undefined) ?? BALLS[kind].kph;
  const much = (running ? dials.much : undefined) ?? 100;
  /** The ball he is about to bowl, as the rules see it. */
  const planned: Delivery = {
    kind,
    length: lengthAt(spot.len),
    at: meant,
    kph,
    much,
    ...(left ? { left } : {}),
    ...(round ? { round } : {}),
    ...(flip ? { flip } : {}),
    ...(surface === 'NORMAL' ? {} : { on: surface }),
  };

  const later = (at: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, Math.max(0, at - performance.now())));
  };

  /** A man's shirt: his name, his team, his build. */
  const shirt = (id: number | null | undefined, code: string) => {
    const p = id === null || id === undefined ? undefined : meeting?.people.get(id);
    const [tall, broad] = p ? buildOf(p) : [1, 1];
    return [p ? surname(p.name) : 'Arena', code, tall, broad] as const;
  };
  /** After a wicket: the shirt of the man who comes in; null: nobody does. */
  const comesAfter = (before: TimedInput[], all: TimedInput[], ball: TimedBall) => {
    if (!ball.out) return {};
    const [a, b] = [play(before), play(all)];
    const is = b.next;
    if (!is || a.part !== b.part || is.innings !== ball.innings) return { comes: null };
    const id = [is.striker, is.partner].find((x) => x !== ball.batter && x !== ball.partner);
    const code = (ball.batting === 'YOU' ? meeting?.you : meeting?.them)?.code ?? '';
    return { comes: shirt(id, code) };
  };
  /** Names on the shirts. */
  const comeOut = (striker?: number, partner?: number, bowler?: number | null) => {
    if (!meeting) return;
    const one = (id: number | null | undefined, code: string) => {
      const p = id === null || id === undefined ? undefined : meeting.people.get(id);
      const [tall, broad] = p ? buildOf(p) : [1, 1];
      return [p ? surname(p.name) : 'Arena', code, tall, broad] as const;
    };
    const [bat, field] =
      batting === 'YOU' ? [meeting.you, meeting.them] : [meeting.them, meeting.you];
    stage.current?.names({
      striker: one(striker, bat.code),
      partner: one(partner, bat.code),
      bowler: one(bowler, field.code),
    });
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the ground is there
  useEffect(() => {
    if (ground !== 'READY' || !season?.resumed || !s.next) return;
    if (!mine) setPhase('CHOOSE');
    else if (both) setPhase('WAIT');
  }, [ground]);

  useEffect(() => (soundOn() ? murmur() : undefined), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the teams stay for the whole match
  useEffect(() => {
    let gone = false;
    let made: Stage | null = null;
    import('@arena/game-3d')
      .then(({ createStage }) => {
        if (gone || !canvas.current) return;
        made = createStage(canvas.current, {
          still: calm,
          onReplay: setReplay,
          night,
          surface,
          onTrack: (n) => {
            if (n) setStep(n);
          },
          kits: [meeting?.you.colours ?? null, meeting?.them.colours ?? null],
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
  }, [calm, night, surface]);

  useEffect(() => {
    if (ground !== 'READY') return;
    stage.current?.ring(level === 'EASY');
    stage.current?.view(viewed === 'YOU' ? 'BAT' : 'BOWL');
  }, [ground, viewed, level]);

  // The field for the next ball, once this one is over.
  const setBy = !mine && mineField ? named(mineField) : null;
  const field = setBy ?? s.next?.field;
  const fieldKey = JSON.stringify(field);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key says when it is another field
  useEffect(() => {
    if (ground === 'READY' && field && (phase !== 'FLYING' || !last))
      stage.current?.field(field, flip);
  }, [ground, fieldKey, phase, last, flip]);

  useEffect(() => {
    if (ground !== 'READY') return;
    const choosing = phase === 'CHOOSE' || phase === 'MOVE' || phase === 'SPEED';
    const path = () => {
      const p = ballPath(
        pickOf({
          kind,
          length: lengthAt(spot.len),
          at: { x: flip ? -spot.x : spot.x, len: spot.len },
          kph,
          much,
          ...(left ? { left } : {}),
          ...(round ? { round } : {}),
          ...(flip ? { flip } : {}),
          ...(surface === 'NORMAL' ? {} : { on: surface }),
        }),
      );
      return flip ? p.map(([x, y, z]) => [-x, y, z] as const) : p;
    };
    const aimed = choosing ? { ...spot, path: path() } : null;
    stage.current?.aim(aimed, BALLS[kind].spin, left, flip, round);
  }, [ground, phase, kind, spot, left, round, flip, kph, much, surface]);

  useEffect(() => {
    if (phase !== 'MOVE' && phase !== 'SPEED') return;
    let frame = requestAnimationFrame(function move() {
      const at = dialAt(performance.now() - dialFrom.current, SWEEP_MS[level]);
      needle.current?.setAttribute('transform', turned(at));
      const to = phase === 'MOVE' ? { much: muchAt(at) } : { kph: kphAt(kind, at) };
      // Only when the number changes: the way of the ball on the pitch changes with it.
      setDials((d) =>
        d.much === (to.much ?? d.much) && d.kph === (to.kph ?? d.kph) ? d : { ...d, ...to },
      );
      frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, [phase, level, kind]);

  const look = (on: boolean) => {
    looking.current = on;
    setAbove(on);
    stage.current?.overview(on);
  };

  /** The ball is over: its result, the score, and what comes next. */
  const settle = (all: TimedInput[], ball: TimedBall, at: number, over: number) => {
    later(at, () => {
      setInputs(all);
      setLast(ball);
      setSwung(null);
      setThird(null);
      if (soundOn()) {
        // The crowd is with the player.
        const good = ball.batting === 'YOU' ? !ball.out : ball.out !== null;
        if (ball.out || ball.runs >= 4) {
          if (!good) sounds.groan();
          else if (ball.out || ball.runs === 6) sounds.roar();
          else sounds.cheer();
        }
      }
      const after = play(all);
      const same = after.part === play(all.slice(0, -1)).part;
      let gone = false;
      const next = () => {
        if (gone) return;
        // He is looking round: the game waits for him.
        if (hand.current.size || looking.current || choosing.current) {
          later(performance.now() + 400, next);
          return;
        }
        gone = true;
        skip.current = null;
        if (!after.next) setPhase('DONE');
        else if (!same || after.next.innings !== ball.innings) setPhase('START');
        else if (after.next.batting === 'YOU' && !both) face(all);
        else {
          stage.current?.play(null);
          setPhase(after.next.batting === 'YOU' ? 'WAIT' : 'CHOOSE');
        }
      };
      later(Math.max(over, performance.now() + (calm ? 1700 : STAY_MS)), next);
      // Seen it: on to the next ball. Not at once, or a late press for the last one would do it.
      later(performance.now() + 350, () => {
        if (!gone) skip.current = next;
      });
    });
  };

  /** Bat on ball, and the stumps, when the picture shows them. */
  const hear = (ball: TimedBall, contactAt: number, swungAt: number | null) => {
    if (!soundOn()) return;
    if (ball.out === 'BOWLED') later(contactAt + 85, sounds.stumps);
    else if (ball.shot && ball.timing !== 'MISSED')
      later(Math.max(contactAt, (swungAt ?? 0) + 70), () => sounds.bat(ball.timing === 'PERFECT'));
  };

  /** Tells the server, in the season: my part of a ball. */
  const report = (ball: number, x: TimedInput, how: 'BALL' | 'REVIEW') => {
    if (!season) return;
    const asked = x.review === true;
    const mineOnly: TimedInput =
      how === 'REVIEW'
        ? {}
        : both && x.bat !== undefined
          ? { bat: x.bat, ...(x.next === undefined ? {} : { next: x.next }) }
          : both
            ? { bowl: x.bowl as BowlHalf }
            : {
                ...(x.bat === undefined ? {} : { bat: x.bat }),
                ...(x.next === undefined ? {} : { next: x.next }),
                ...(x.openers ? { openers: x.openers } : {}),
                ...(x.bowl ? { bowl: x.bowl } : {}),
              };
    setSaving((n) => n + 1);
    queue.current = queue.current
      .then(() => season.send({ ball, ...mineOnly }, asked))
      .then((r) => {
        if (r === 'GONE' && !both && alive.current) setLost(true);
      })
      .finally(() => {
        if (alive.current) setSaving((n) => n - 1);
      });
  };

  /**
   * Shows what came of a ball, and says it when it is seen. `tell`: what the server does not know yet, my ball or my
   * answer to a decision; null: it knows all of it.
   */
  const show = (
    before: TimedInput[],
    b: StageBall,
    input: TimedInput,
    ball: TimedBall,
    tell: 'BALL' | 'REVIEW' | null,
  ) => {
    const all = [...before, input];
    if (ball.lbw) {
      appeal(before, b, input, ball, ball.lbw, tell);
      return;
    }
    if (tell) report(before.length, input, tell);
    const over = stage.current?.play({ ...b, ball, ...comesAfter(before, all, ball) }) ?? 0;
    const known =
      ball.out === 'RUN_OUT' || ball.own || (ball.edge && ball.out)
        ? stage.current?.knownAt()
        : null;
    const seen = Math.max(b.contactAt, ball.batting === 'YOU' ? (b.swing?.at ?? 0) : 0);
    settle(all, ball, (known ?? seen) + TELL_MS(ball), over);
  };

  /** On the pads: the umpire in the middle says what he thinks, and then somebody may ask the third one. */
  const appeal = (
    before: TimedInput[],
    b: StageBall,
    input: TimedInput,
    ball: TimedBall,
    lbw: Lbw,
    tell: 'BALL' | 'REVIEW' | null,
  ) => {
    const asks = lbw.may === 'YOU' && tell !== null;
    if (tell && !asks) report(before.length, input, tell);
    // First only what he has said.
    stage.current?.play({
      ...b,
      ball: { ...ball, out: lbw.given ? 'LBW' : null, lbw: { ...lbw, review: null } },
    });
    const said = stage.current?.knownAt() ?? b.contactAt + 2300;
    const go = (answered: TimedInput) => {
      if (!alive.current) return;
      setAsking(null);
      if (asks && tell) report(before.length, answered, tell);
      const all: TimedInput[] = [...before, answered];
      const final = play(all).last ?? ball;
      const comes = comesAfter(before, all, final);
      const review = final.lbw?.review;
      if (!final.lbw || !review) {
        const over = stage.current?.play({ ...b, ball: final, ...comes }) ?? 0;
        settle(all, final, performance.now(), over);
        return;
      }
      setStep(0);
      setThird({ lbw: final.lbw, by: review.by });
      const at = performance.now() + 900;
      const over = stage.current?.play({ ...b, ball: final, review: at, ...comes }) ?? 0;
      settle(all, final, (stage.current?.knownAt() ?? at + 6600) + 350, over);
    };
    later(said + 500, () => {
      if (!asks) {
        // He was given not out, and the other owner may have it looked at: his answer comes from the server.
        if (both && tell && lbw.may === 'COMPUTER' && input.bowl !== 'COMPUTER') {
          const known = season?.played[before.length];
          if (known) go(known);
          else theirs.current = { ball: before.length, tell: go };
        } else go(input);
        return;
      }
      let done = false;
      const answer = (asked: boolean) => {
        if (done) return;
        done = true;
        go(asked ? { ...input, review: true } : input);
      };
      setAsking({ given: lbw.given, answer });
      later(performance.now() + REVIEW_MS, () => answer(false));
    });
  };

  const finish = (before: TimedInput[], b: StageBall, sent: TimedInput) => {
    const after = comesIn.current;
    const input = tidy({ ...sent, ...(after === null ? {} : { next: after }) });
    const ball = play([...before, input]).last;
    if (!ball) return;
    if (ball.shot) setSwung(ball.timing);
    hear(ball, b.contactAt, b.swing?.at ?? null);
    show(before, b, input, ball, 'BALL');
  };

  /** The computer bowls to the player, or the other owner does: `sent`. */
  const face = (all: TimedInput[], sent?: BowlHalf) => {
    if (!alive.current) return;
    if (document.hidden) {
      // Nobody is looking: wait for him.
      later(performance.now() + 500, () => face(all, sent));
      return;
    }
    const before = play(all);
    // My own openers, on the innings' first ball.
    const begun = before.log.some((b) => b.innings === before.next?.innings);
    const lead =
      !both && !begun && pair?.for === `${before.part}:${before.next?.innings}`
        ? { openers: pair.ids }
        : {};
    const coming = 'openers' in lead ? play([...all, lead]).next : before.next;
    const known = sent === undefined ? null : play([...all, { bowl: sent, bat: null }]).last;
    const d = known ? known.delivery : coming?.delivery;
    if (!coming || !d) return;
    const spinner = BALLS[d.kind].spin;
    comeOut(coming.striker, coming.partner, known ? known.bowler : coming.bowler);
    const half = sent === undefined ? lead : { bowl: sent };
    setLast(null);
    setSwung(null);
    setPlayed(null);
    facing.current = d;
    air.current = [];
    setPhase('FLYING');
    const pick = pickOf(d);
    if (known?.wide && !d.at) pick.lineCm = 110;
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
      spin: spinner,
      left: d.left ?? false,
      round: d.round ?? false,
      flip: d.flip ?? false,
    };
    stage.current?.play(b);
    let done = false;
    later(pressAt + TIMED.reachMs, () => {
      if (done) return;
      done = true;
      finish(all, b, { ...half, bat: null });
    });
    answer.current = (way, how, at, aim) => {
      if (done || at < releaseAt) return false;
      done = true;
      finish(
        all,
        // Judged by when he set off; drawn from now, so that the bat is still in time for the ball.
        { ...b, swing: { at: Math.max(at, performance.now() - 8), way, shot: how, aim } },
        {
          ...half,
          bat:
            how === 'LEAVE'
              ? null
              : {
                  shot: how,
                  way,
                  deltaMs: Math.round(at - pressAt),
                  ...(aim === undefined ? {} : { aim }),
                },
        },
      );
      return true;
    };
  };

  /** The player's ball, once he has stopped the last dial. */
  const bowl = (kph: number) => {
    const input = tidy({
      bowl: {
        kind,
        length: lengthAt(spot.len),
        at: meant,
        kph,
        much,
        ...(round ? { round } : {}),
        ...(bowler === null ? {} : { bowler }),
        ...(mineField ? { field: mineField } : {}),
      },
    });
    if (both) {
      // The other owner bats: seen once he has.
      report(inputs.length, input, 'BALL');
      setPhase('WAIT');
      return;
    }
    watch(inputs, input, 'BALL');
  };

  /** A ball whose batter has done his part: shown from the run-up on. */
  const watch = (before: TimedInput[], input: TimedInput, tell: 'BALL' | 'REVIEW' | null) => {
    const ball = play([...before, input]).last;
    if (!ball) return;
    answer.current = () => false;
    setLast(null);
    setSwung(null);
    setPlayed(null);
    setPhase('FLYING');
    const pick = pickOf(ball.delivery);
    if (ball.wide && !ball.delivery.at) pick.lineCm = 110;
    comeOut(ball.batter, ball.partner, ball.bowler);
    const startAt = performance.now();
    const releaseAt = startAt + runUp(ball.delivery.kind);
    const path = ballPath(pick);
    const ms = flightMs(pick) * SLOW[level];
    const contactAt = releaseAt + ms;
    const pressAt = releaseAt + pressMs(path, ms);
    const off = { PERFECT: 0, GOOD: 30, EARLY: -150, LATE: 110, MISSED: 160 }[ball.timing];
    show(
      before,
      {
        startAt,
        releaseAt,
        pressAt,
        contactAt,
        path,
        swing: ball.shot
          ? {
              at: pressAt + off,
              way: ball.way ?? 'RIGHT',
              shot: ball.shot,
              ...(ball.edge ? {} : { aim: ball.aim }),
            }
          : null,
        ball,
        spread: Math.random(),
        spin: BALLS[ball.delivery.kind].spin,
        left: ball.delivery.left ?? false,
        round: ball.delivery.round ?? false,
        flip: ball.delivery.flip ?? false,
      },
      input,
      ball,
      tell,
    );
  };

  // Between two owners: what the other one did, once I am ready for it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it goes by what the server has and where I am
  useEffect(() => {
    if (!both || !season || ground !== 'READY') return;
    const { played, pending, myTurn } = season;
    const open = theirs.current;
    const known = open && played[open.ball];
    if (open && known) {
      theirs.current = null;
      open.tell(known);
      return;
    }
    if (cards || !['WAIT', 'CHOOSE', 'MOVE', 'SPEED'].includes(phase)) return;
    const n = inputs.length;
    const next = played[n];
    if (next) {
      // Far behind (the page slept): straight to the last ball.
      if (played.length - n > 2) setInputs(played.slice(0, -1));
      else watch(inputs, next, null);
      return;
    }
    if (phase !== 'WAIT' || played.length !== n || pending?.bowl === undefined) return;
    if (mine && myTurn === 'BAT') face(inputs, pending.bowl);
    else if (!mine && myTurn === 'REVIEW' && pending.bat !== undefined)
      watch(
        inputs,
        {
          bowl: pending.bowl,
          bat: pending.bat,
          ...(pending.next === undefined ? {} : { next: pending.next }),
        },
        'REVIEW',
      );
  }, [season?.played, season?.pending, season?.myTurn, phase, inputs, ground, cards]);

  /** Sets the first dial going: swing or spin, if this ball has any; then the speed. */
  const run = () => {
    setLast(null);
    stage.current?.play(null);
    air.current = [];
    setDials({});
    dialFrom.current = performance.now();
    setPhase(canMove(kind) ? 'MOVE' : 'SPEED');
  };
  const stop = (at: number) => {
    const where = dialAt(at - dialFrom.current, SWEEP_MS[level]);
    if (phase === 'SPEED') bowl(kphAt(kind, where));
    else if (phase === 'MOVE') {
      setDials({ much: muchAt(where) });
      dialFrom.current = performance.now();
      setPhase('SPEED');
    }
  };
  /** Left and right on the screen, as the batter has them. */
  const sideOn = (way: Way): Way =>
    facing.current?.flip ? (way === 'LEFT' ? 'RIGHT' : 'LEFT') : way;
  const umpiring = asking !== null || third !== null;
  // A new over: he is asked who bowls it, once.
  const asksBowler =
    phase === 'CHOOSE' &&
    ground === 'READY' &&
    meeting !== null &&
    !mine &&
    s.next?.bowler === null &&
    mayBowl.length > 1 &&
    askedFor !== overKey &&
    !editing &&
    !above;
  useEffect(() => {
    choosing.current = cards !== null;
  }, [cards]);
  const figures = timedCard(s.log, s.next?.innings ?? 1);
  const mostOvers = Math.ceil(s.rules.overs / 5);
  const bowlMen: Man[] = (teams?.YOU.bowl ?? []).map((p) => {
    const x = figures.bowl.get(p.id);
    const overs = new Set(
      s.log.flatMap((b) => (b.innings === s.next?.innings && b.bowler === p.id ? [b.over] : [])),
    ).size;
    return {
      id: p.id,
      figure: x ? `${x.wickets}/${x.runs}` : '0/0',
      note: x ? `${overs} of ${mostOvers} overs` : 'Has not bowled',
      ...(mayBowl.includes(p.id) || p.id === s.next?.bowler
        ? {}
        : { why: overs >= mostOvers ? 'All his overs bowled' : 'Bowled the last over' }),
    };
  });
  const batMen = (ids: readonly number[]): Man[] =>
    ids.map((id) => ({
      id,
      figure: `No. ${(teams?.YOU.bat.findIndex((p) => p.id === id) ?? 0) + 1}`,
      note: 'in your order',
    }));
  const openPair =
    s.next?.batting === 'YOU'
      ? [s.next.striker, s.next.partner].filter((id) => id !== undefined)
      : [];
  const live = phase === 'FLYING' && viewed === 'YOU' && !umpiring;
  /** The camera is his: whenever he has no ball to hit. */
  const free = !live || last !== null;
  /** Between balls he can look at the whole ground. */
  const mayLook =
    ground === 'READY' && free && !umpiring && (!running || above) && phase !== 'DONE';

  // Keys: the arrows hit left and right, up and down choose how; Space stops the dials. On key down, not
  // up: it is timing.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (e) => {
      if (editing || cards || asksBowler || sheet) return;
      if (asking && ['r', 'n'].includes(e.key.toLowerCase())) {
        asking.answer(e.key.toLowerCase() === 'r');
        e.preventDefault();
        return;
      }
      if (e.repeat && !(phase === 'CHOOSE' && NUDGE[e.key])) return;
      if (above && (e.key.toLowerCase() === 'g' || e.key === ' ')) look(false);
      else if (mayLook && e.key.toLowerCase() === 'g') look(true);
      else if (above && !['q', 'e'].includes(e.key.toLowerCase())) return;
      else if (running && e.key === ' ') {
        if (e.timeStamp - dialFrom.current > SETTLE_MS) stop(e.timeStamp);
      } else if (phase === 'CHOOSE' && e.key.toLowerCase() === 'o') setRound((r) => !r);
      else if (phase === 'CHOOSE' && NUDGE[e.key] && !(e.target instanceof HTMLSelectElement)) {
        const [x, len] = NUDGE[e.key] as readonly [number, number];
        setSpot((p) => onPitch({ x: p.x + x, len: p.len + len }));
      } else if (phase === 'FLYING' && last && e.key === ' ') skip.current?.();
      else if (live && e.key === 'ArrowLeft') answer.current(sideOn('LEFT'), shot, e.timeStamp);
      else if (live && e.key === 'ArrowRight') answer.current(sideOn('RIGHT'), shot, e.timeStamp);
      else if (live && e.key.toLowerCase() === 'l') answer.current('RIGHT', 'LEAVE', e.timeStamp);
      else if (mine && SHOT_KEYS[e.key.toLowerCase()])
        setShot(SHOT_KEYS[e.key.toLowerCase()] as TimedShot);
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

  /** A swipe, or a flick of the mouse, is a shot. */
  const strike = (w: Swipe, touches: readonly Touch[]) => {
    if (!facing.current) return;
    const {
      shot: how,
      way,
      aim,
    } = strokeOf(facing.current.flip ? -w.aim : w.aim, facing.current, shot === 'GROUND');
    if (!answer.current(way, how, w.at, aim)) return;
    setPlayed(how);
    const from = touches.find((p) => p.t >= w.at) ?? touches[0];
    const to = touches.at(-1);
    const line = trail.current;
    if (!line || !from || !to) return;
    // As long as a finger is wide away from it, so that it is seen.
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const k = 110 / (Math.hypot(dx, dy) || 1);
    const ends = { x1: from.x, y1: from.y, x2: from.x + dx * k, y2: from.y + dy * k };
    for (const [n, v] of Object.entries(ends)) line.setAttribute(n, String(v));
    if (!calm)
      line.animate([{ opacity: 0.95 }, { opacity: 0 }], { duration: 650, easing: 'ease-in' });
  };
  const letGo = (e: { pointerId: number; type: string }) => {
    const s = stroke.current;
    if (s?.id === e.pointerId && !s.done && live && !last && e.type === 'pointerup') {
      // Only touched: a block.
      const at = tapOf(s.touches);
      if (at !== null && answer.current(facing.current?.line ?? 'RIGHT', 'BLOCK', at))
        setPlayed('BLOCK');
    }
    hand.current.delete(e.pointerId);
    if (drag.current?.id === e.pointerId) drag.current = null;
    if (stroke.current?.id === e.pointerId) stroke.current = null;
  };
  const now = s.innings.at(-1);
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
  const team = now?.batting === 'YOU' ? 'You' : season ? rival : 'Computer';
  const screenTitle = big ?? (now ? `${team} ${now.runs}/${now.wickets}` : 'ARENA');
  const screenLine =
    big && now ? `${team} ${score(now)}` : (need ?? `${s.rules.overs} overs a side`);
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
          if (phase === 'CHOOSE' && !above && !hand.current.size && !drag.current) {
            const at = stage.current?.onScreen(spot);
            const [dx, dy] = at ? [at.x - e.clientX, at.y - e.clientY] : [0, 0];
            const p = stage.current?.spotAt(e.clientX, e.clientY);
            // On the cursor: it stays under the finger as it was taken. Elsewhere on the pitch: it goes there.
            const held = at && Math.hypot(dx, dy) < 48;
            if (held || (p && Math.abs(p.x) < 150 && p.len > 60 && p.len < 1250)) {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { id: e.pointerId, ...(held ? { dx, dy } : { dx: 0, dy: 0 }) };
              if (!held && p) setSpot(onPitch(p));
              return;
            }
          }
          if (free) {
            e.currentTarget.setPointerCapture(e.pointerId);
            hand.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          stroke.current = {
            id: e.pointerId,
            touches: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }],
            done: false,
          };
        }}
        onPointerMove={(e) => {
          const here = { x: e.clientX, y: e.clientY, t: e.timeStamp };
          const s = stroke.current;
          if (s?.id === e.pointerId) {
            s.touches = [...s.touches.slice(-60), here];
            const w = s.done ? null : swipeOf(s.touches);
            if (!w || !live || last) return;
            s.done = true;
            strike(w, s.touches);
            return;
          }
          if (live && !last && e.pointerType === 'mouse' && e.buttons === 0) {
            air.current = [...air.current.slice(-60), here];
            const w = swipeOf(air.current, FLICK);
            if (!w) return;
            strike(w, air.current);
            air.current = [];
            return;
          }
          const d = drag.current;
          if (d?.id === e.pointerId) {
            const p =
              phase === 'CHOOSE' && stage.current?.spotAt(e.clientX + d.dx, e.clientY + d.dy);
            if (p) setSpot(onPitch(p));
            return;
          }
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
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onWheel={(e) => {
          if (free) stage.current?.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004));
        }}
      />
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
        <line
          ref={trail}
          opacity="0"
          stroke="#ffe27a"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray="1 14"
        />
      </svg>
      <div
        // Behind a full-screen card nothing can be reached.
        inert={
          phase === 'DONE' ||
          sheet ||
          editing ||
          asksBowler ||
          cards === 'BOWL' ||
          cards === 'OPEN' ||
          (cards === 'NEXT' && free)
        }
        className="pointer-events-none absolute inset-0 flex flex-col justify-between"
      >
        <div className="flex justify-end p-3 sm:p-4">
          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-2">
            <Button className="bg-night-900/90" variant="secondary" onClick={onClose}>
              Exit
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
            {!mine && phase === 'CHOOSE' && field && !above ? (
              <button
                type="button"
                className="flex flex-col items-center gap-1 rounded-2xl bg-night-900/90 p-1.5 font-bold ring-1 ring-night-500"
                onClick={() => setEditing(true)}
              >
                <FieldMap field={field} flip={flip} ball={s.log.at(-1) ?? null} />
                Set field
              </button>
            ) : null}
            {viewed === 'YOU' && field && !above && !replay && !umpiring && phase !== 'DONE' ? (
              <FieldMap field={field} flip={flip} ball={last ?? s.log.at(-1) ?? null} />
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
          {third ? <Third {...third} step={step} /> : null}
          {asking ? <Ask {...asking} /> : null}
          {lost && phase !== 'DONE' ? (
            <div
              role="alertdialog"
              aria-label="Played on without you"
              className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl bg-night-950/95 p-5"
            >
              <p className="font-semibold">
                This match went on without you: after 5 minutes without a ball the computer plays it
                to its end. The result is on the matchday’s page.
              </p>
              <Button onClick={onClose}>Close</Button>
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
              data-testid="swung"
              className={`rounded-xl bg-night-950/80 px-4 py-1.5 text-2xl font-black ${
                swung === 'PERFECT' ? 'text-good' : swung === 'GOOD' ? 'text-gold-300' : 'text-bad'
              }`}
            >
              {SWING_WORDS[swung]}
              {played ? (
                <span className="block text-sm font-semibold text-ink">{SHOT_WORDS[played]}</span>
              ) : null}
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

        <div className="flex flex-col">
          {above ? (
            <p className="mx-3 mb-4 self-center rounded-xl bg-night-950/85 px-4 py-2 text-center">
              All 11 in the field. Drag to turn, pinch or scroll to go nearer.
            </p>
          ) : null}
          <div
            className={`${live && !last ? 'pointer-events-none' : 'pointer-events-auto'} mx-auto flex w-full max-w-2xl flex-col gap-2 p-3 pb-2 ${above ? 'hidden' : ''}`}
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
                  {s.part ? (
                    <span className="block text-lg font-black text-gold-300">
                      It is a tie: Super Over!
                    </span>
                  ) : null}
                  {mine
                    ? 'Your turn to bat. Swipe where you want to hit the ball, as it reaches the gold line.'
                    : `Your turn to bowl: ${s.rules.overs} ${s.rules.overs === 1 ? 'over' : 'overs'}. Drag the red cursor to where the ball is to pitch.`}
                </p>
                {mine && meeting && openPair.length === 2 ? (
                  <div className="flex w-full max-w-sm flex-col gap-2" data-testid="openers">
                    <p className="font-bold text-gold-300">Your openers</p>
                    <ul className="grid grid-cols-2 gap-2">
                      {openPair.map((id) => {
                        const p = meeting.people.get(id);
                        const lefty = teams?.YOU.bat.find((x) => x.id === id)?.lefty ?? false;
                        return p ? (
                          <li
                            key={id}
                            className="flex items-center gap-2 rounded-xl bg-night-800 p-2 text-left ring-1 ring-night-500"
                          >
                            <Shirt side={meeting.you} className="size-10 shrink-0" />
                            <span className="min-w-0">
                              <span className="block leading-tight font-black break-words">
                                {surname(p.name)}
                                {p.star ? ' ⭐' : ''}
                              </span>
                              <span className="block text-xs text-ink-muted">
                                {isWhat(p, false, lefty)}
                              </span>
                            </span>
                          </li>
                        ) : null;
                      })}
                    </ul>
                    {mayOpen ? (
                      <Button variant="secondary" onClick={() => setCards('OPEN')}>
                        Change the openers
                      </Button>
                    ) : null}
                  </div>
                ) : mine ? (
                  <Compass />
                ) : null}
                <p className="text-ink-muted">
                  Drag the picture to look around. “Whole ground” (G) shows all 11 fielders.
                </p>
                {meeting && (s.next?.innings === 2 || s.part) ? (
                  <Button variant="ghost" onClick={() => setSheet(true)}>
                    Scorecard so far
                  </Button>
                ) : null}
                <Button
                  onClick={() => {
                    setLast(null);
                    if (mine && !both) face(inputs);
                    else setPhase(mine ? 'WAIT' : 'CHOOSE');
                  }}
                >
                  {mine ? 'Start batting' : 'Start bowling'}
                </Button>
              </div>
            ) : null}
            {live && !last ? (
              <div
                className="flex flex-col items-center gap-2 self-center"
                data-testid="swipe-hint"
              >
                <p className="rounded-xl bg-night-950/75 px-3 py-1.5 text-center text-xs font-semibold">
                  Swipe where you want to hit it · tap to block
                </p>
                <div className="pointer-events-auto grid grid-cols-2 gap-2">
                  {(['BIG', 'GROUND'] as const).map((id) => {
                    const on = (shot === 'GROUND') === (id === 'GROUND');
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={on}
                        className={`${choice(on)} px-4!`}
                        onClick={() => setShot(id)}
                      >
                        {id === 'BIG' ? 'In the air' : 'Along the ground'}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {phase === 'CHOOSE' || running ? (
              <>
                <div className="flex gap-1.5 sm:gap-2">
                  {meeting && bowler !== null ? (
                    <button
                      type="button"
                      data-testid="bowler"
                      disabled={phase !== 'CHOOSE' || s.next?.bowler !== null}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-night-950/85 px-2 text-left ring-1 ring-night-500"
                      onClick={() => setCards('BOWL')}
                    >
                      <Shirt side={meeting.you} className="size-8 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate leading-tight font-bold">
                          <span className="sr-only">Bowler: </span>
                          {surname(meeting.people.get(bowler)?.name ?? '')}
                          {meeting.people.get(bowler)?.star ? ' ⭐' : ''}
                        </span>
                        <span className="block truncate text-xs text-ink-muted">
                          {isWhat(meeting.people.get(bowler) as Person, true, false)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm font-black tabular-nums">
                        {bowlMen.find((m) => m.id === bowler)?.figure}
                        {s.next?.bowler === null ? (
                          <span className="block text-xs font-semibold text-gold-300">Change</span>
                        ) : null}
                      </span>
                    </button>
                  ) : null}
                  <fieldset
                    className="ml-auto grid shrink-0 grid-cols-2 gap-1"
                    disabled={phase !== 'CHOOSE'}
                  >
                    <legend className="sr-only">Side of the wicket</legend>
                    {([false, true] as const).map((x) => (
                      <button
                        key={String(x)}
                        type="button"
                        title={x ? 'Around the wicket (O)' : 'Over the wicket (O)'}
                        aria-pressed={round === x}
                        className={`${choice(round === x)} max-sm:text-xs`}
                        onClick={() => setRound(x)}
                      >
                        {x ? 'Around' : 'Over'}
                        <span className="sr-only"> the wicket</span>
                      </button>
                    ))}
                  </fieldset>
                </div>
                <fieldset
                  className={`grid gap-1.5 sm:gap-2 ${kinds.length === 3 ? 'grid-cols-3' : kinds.length === 5 ? 'grid-cols-5' : 'grid-cols-4'}`}
                  disabled={phase !== 'CHOOSE'}
                >
                  <legend className="sr-only">Ball</legend>
                  {kinds.map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={kind === k}
                      className={`${choice(kind === k)} px-1! max-sm:text-xs`}
                      onClick={() => setKind(k)}
                    >
                      {KIND_WORDS[k][0]}
                    </button>
                  ))}
                </fieldset>
                <p
                  className="rounded-xl bg-night-950/85 px-3 py-1.5 text-center [@media(max-height:620px)]:sr-only"
                  aria-live="polite"
                  data-testid="timed-spot"
                >
                  <span className="font-bold text-gold-300">
                    {spotWords(planned)}
                    {flip ? ' · left-hander' : ''}
                  </span>
                  <span className="block text-xs text-ink-muted max-sm:hidden">
                    {does(kind, flip)} Drag the cursor on the pitch
                    <span className="max-sm:hidden">, or use the arrow keys</span>.
                  </span>
                </p>
                <div className={`grid gap-1.5 sm:gap-2 ${canMove(kind) ? 'grid-cols-2' : ''}`}>
                  {canMove(kind) ? (
                    <Dial
                      label={BALLS[kind].spin ? 'Spin' : 'Swing'}
                      word={running ? muchWords(much) : null}
                      at={(much - MUCH.from) / (MUCH.to - MUCH.from)}
                      runs={phase === 'MOVE'}
                      needle={needle}
                    />
                  ) : null}
                  <Dial
                    label="Speed"
                    word={phase === 'SPEED' ? `${kph} km/h` : null}
                    at={(kph - speedsOf(kind)[0]) / (speedsOf(kind)[1] - speedsOf(kind)[0])}
                    runs={phase === 'SPEED'}
                    needle={needle}
                  />
                </div>
                <button
                  type="button"
                  data-testid="bowl-pad"
                  className={`min-h-16 touch-none rounded-2xl text-base font-black ring-2 ring-gold-400 ${
                    running ? 'bg-gold-400 text-night-950' : 'bg-night-900/90 text-ink'
                  }`}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const here = { x: e.clientX, y: e.clientY, t: e.timeStamp };
                    // The finger that sets the first dial going may stay down and swipe to stop it.
                    pad.current = { id: e.pointerId, touches: [here], done: false };
                    if (phase === 'CHOOSE') run();
                  }}
                  onPointerMove={(e) => {
                    const here = { x: e.clientX, y: e.clientY, t: e.timeStamp };
                    const p = pad.current;
                    const press = p?.id === e.pointerId ? p : null;
                    if (press) press.touches = [...press.touches.slice(-60), here];
                    else if (e.pointerType === 'mouse')
                      air.current = [...air.current.slice(-60), here];
                    else return;
                    if (!running || press?.done) return;
                    const w = press ? swipeOf(press.touches) : swipeOf(air.current, PAD_FLICK);
                    if (!w || !isUp(w) || w.at - dialFrom.current < SETTLE_MS) return;
                    if (press) press.done = true;
                    air.current = [];
                    stop(w.at);
                  }}
                  onPointerUp={(e) => {
                    const p = pad.current;
                    pad.current = null;
                    // A tap stops a running dial too.
                    const at = p && !p.done ? tapOf(p.touches) : null;
                    if (p?.id === e.pointerId && at !== null && at - dialFrom.current > SETTLE_MS)
                      stop(at);
                  }}
                  onPointerCancel={() => {
                    pad.current = null;
                  }}
                  onClick={(e) => {
                    // From the keyboard, or a screen reader.
                    if (e.detail !== 0) return;
                    if (phase === 'CHOOSE') run();
                    else if (e.timeStamp - dialFrom.current > SETTLE_MS) stop(e.timeStamp);
                  }}
                >
                  <span aria-hidden="true" className="mr-2 text-xl leading-none">
                    ⇧
                  </span>
                  {phase === 'MOVE'
                    ? `Swipe up to set the ${BALLS[kind].spin ? 'spin' : 'swing'}`
                    : phase === 'SPEED'
                      ? 'Swipe up to set the speed'
                      : 'Swipe up to bowl'}
                  <span className="block text-xs font-medium">
                    {phase === 'MOVE'
                      ? 'Then the speed'
                      : phase === 'SPEED'
                        ? 'And he bowls'
                        : canMove(kind)
                          ? `First the ${BALLS[kind].spin ? 'spin' : 'swing'}, then the speed`
                          : 'It starts the speed dial'}
                  </span>
                </button>
              </>
            ) : null}
            {both && season && phase !== 'DONE' && (phase !== 'START' || season.away) ? (
              <Waiting
                season={season}
                words={
                  theirs.current
                    ? `${rival} may ask for a review…`
                    : phase === 'WAIT'
                      ? mine
                        ? `${rival} chooses the ball…`
                        : `${rival} is batting…`
                      : null
                }
              />
            ) : null}
          </div>
          {phase === 'DONE' || ground !== 'READY' ? null : (
            <Strip board={boardOf(s, last, bowler)} meeting={meeting} />
          )}
        </div>
      </div>
      {phase === 'DONE' || sheet ? (
        <div className="absolute inset-0 z-10 overflow-y-auto bg-night-950/80 backdrop-blur-sm">
          <div className="mx-auto flex min-h-full max-w-5xl flex-col items-center justify-center gap-4 p-3 sm:p-6">
            {phase === 'DONE' ? (
              <p
                className="text-center text-3xl font-black drop-shadow-lg sm:text-4xl"
                data-testid="timed-result"
              >
                {resultWords(s, rival)}
              </p>
            ) : null}
            {meeting ? (
              <div className="w-full">
                <MatchBoard
                  m={matchBoard(s.main, meeting, {
                    title: `${s.main.rules.overs} overs a side`,
                    result: phase === 'DONE' ? marginOf(s, meeting) : (need ?? 'Super Over next'),
                  })}
                />
              </div>
            ) : null}
            {season && phase === 'DONE' ? (
              <p className="text-ink-muted" role="status">
                {saving ? 'Saving the result…' : 'Saved. It counts in the table.'}
              </p>
            ) : null}
            <div className="flex gap-2">
              {phase === 'DONE' ? (
                <>
                  {onAgain ? <Button onClick={onAgain}>Play again</Button> : null}
                  <Button variant={onAgain ? 'secondary' : 'primary'} onClick={onClose}>
                    Close
                  </Button>
                </>
              ) : (
                <Button onClick={() => setSheet(false)}>Back to the match</Button>
              )}
            </div>
          </div>
        </div>
      ) : null}
      {mine &&
      meeting &&
      following !== null &&
      waiting.length > 1 &&
      !above &&
      !replay &&
      !umpiring &&
      (phase === 'FLYING' || phase === 'WAIT') ? (
        <button
          type="button"
          data-testid="next-in"
          className="absolute top-3 left-3 flex max-w-[45vw] items-center gap-2 rounded-2xl bg-night-950/85 p-2 pr-3 text-left ring-1 ring-night-500 sm:top-4 sm:left-4"
          onClick={() => setCards('NEXT')}
        >
          <Shirt side={meeting.you} className="size-8 shrink-0" />
          <span className="min-w-0">
            <span className="block text-xs text-gold-300">
              {cards === 'NEXT' ? 'After this ball…' : 'Next in'}
            </span>
            <span className="block truncate leading-tight font-bold">
              {surname(meeting.people.get(following)?.name ?? '')}
            </span>
          </span>
        </button>
      ) : null}
      {meeting && (asksBowler || cards === 'BOWL') ? (
        <PickPlayer
          key={overKey}
          title={`Who bowls over ${(s.next?.over ?? 0) + 1}?`}
          words={`Of ${s.rules.overs}. Nobody bowls two running, or more than ${mostOvers}.`}
          meeting={meeting}
          men={bowlMen}
          bowling
          chosen={bowler === null ? [] : [bowler]}
          done={`Go on with ${surname(meeting.people.get(bowler ?? 0)?.name ?? '')}`}
          onPick={([id]) => {
            setChosen(id ?? null);
            setAskedFor(overKey);
            setCards(null);
          }}
          onClose={() => {
            setAskedFor(overKey);
            setCards(null);
          }}
        />
      ) : null}
      {meeting && cards === 'OPEN' ? (
        <PickPlayer
          title="Who opens?"
          words="Choose two. The first one faces the first ball."
          meeting={meeting}
          men={batMen((teams?.YOU.bat ?? []).map((p) => p.id))}
          bowling={false}
          chosen={openPair}
          count={2}
          done="These two open"
          onPick={(ids) => {
            setPair({ for: innsKey, ids });
            setCards(null);
          }}
          onClose={() => setCards(null)}
        />
      ) : null}
      {meeting && cards === 'NEXT' && free ? (
        <PickPlayer
          title="Who comes in next?"
          words="He walks in when the next wicket falls."
          meeting={meeting}
          men={batMen(waiting)}
          bowling={false}
          chosen={following === null ? [] : [following]}
          onPick={([id]) => {
            setThen(id ?? null);
            comesIn.current = id ?? null;
            setCards(null);
          }}
          onClose={() => setCards(null)}
        />
      ) : null}
      {editing && field ? (
        <FieldEditor
          men={field}
          flip={flip}
          onCancel={() => setEditing(false)}
          onDone={(men) => {
            setMineField(men);
            setEditing(false);
          }}
        />
      ) : null}
    </dialog>
  );
}

/** "Mumbai Indians won by 25 runs". */
function marginOf(s: Now, meeting: Meeting): string {
  if (s.winner === null || s.winner === 'TIE') return 'A tie';
  const team = s.winner === 'YOU' ? meeting.you.name : meeting.them.name;
  if (s.coin) return `${team} won on the toss of a coin`;
  if (s.part) return `${team} won in the Super Over`;
  const [one, two] = s.main.innings;
  const many = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return two && two.batting === s.winner
    ? `${team} won by ${many(s.main.rules.wickets - two.wickets, 'wicket')}`
    : `${team} won by ${many((one?.runs ?? 0) - (two?.runs ?? 0), 'run')}`;
}

/** What a swipe does, in a few lines. */
function Compass() {
  return (
    <ul className="list-disc pl-5 text-left text-ink-muted">
      <li>Up is straight back, sideways is square, down is behind you.</li>
      <li>Hit the gaps: the small map shows where they stand.</li>
      <li>Hit the same place twice and the captain sends a man there.</li>
      <li>Tap to block. No swipe: he leaves the ball.</li>
    </ul>
  );
}

/** The ground from above: the men, and where the last ball went. */
function FieldMap({
  field,
  flip,
  ball,
}: {
  field: readonly Fielder[];
  flip: boolean;
  ball: TimedBall | null;
}) {
  const at = (aim: number, far: number, other = flip) => onMap({ aim, far }, other);
  const hit = ball?.aim !== undefined && ball.timing !== 'MISSED' ? ball : null;
  const [x, y] = at(
    hit?.aim ?? 0,
    hit ? (hit.runs >= 4 ? 52 : hit.runs === 2 ? 44 : 26) : 0,
    hit?.delivery.flip ?? false,
  );
  return (
    <svg
      viewBox="-66 -66 132 132"
      className="size-24 rounded-full bg-night-950/70 sm:size-32"
      role="img"
      aria-label="The field from above"
      data-testid="field-map"
    >
      <circle r="62" className="fill-emerald-800/80 stroke-white" strokeWidth="2" />
      <rect x="-3" y="-11" width="6" height="22" className="fill-amber-200" />
      {hit ? (
        <line
          x1="0"
          y1="8.56"
          x2={x}
          y2={y}
          className={hit.out ? 'stroke-bad' : 'stroke-gold-300'}
          strokeWidth="4"
          strokeLinecap="round"
        />
      ) : null}
      {field.map((f) => {
        const [cx, cy] = at(f.aim, f.far);
        const moved = f.name === 'Moved to you';
        return (
          <circle
            key={`${f.aim} ${f.far}`}
            cx={cx}
            cy={cy}
            r={moved ? 6 : 4.5}
            className={moved ? 'fill-bad' : 'fill-white'}
          />
        );
      })}
      <circle cx="0" cy="8.56" r="4" className="fill-gold-300" />
    </svg>
  );
}

/** A dial, as in a car: its needle runs until he stops it. */
function Dial({
  label,
  word,
  at,
  runs,
  needle,
}: {
  label: string;
  /** What it says; null: it has not run yet. */
  word: string | null;
  /** Where the needle rests, 0 to 1. */
  at: number;
  runs: boolean;
  needle: RefObject<SVGGElement | null>;
}) {
  const id = `dial-${label}`;
  return (
    <div
      data-testid={id}
      className={`flex items-center justify-center gap-1.5 rounded-xl bg-night-950/85 px-1.5 py-1 sm:gap-3 ring-2 ${
        runs ? 'ring-gold-400' : 'ring-transparent'
      } ${word || runs ? '' : 'opacity-80'}`}
    >
      <svg viewBox="0 0 100 58" aria-hidden="true" className="h-auto w-20 min-w-0 shrink sm:w-28">
        <defs>
          <linearGradient id={id}>
            <stop offset="0" stopColor="#58d68d" />
            <stop offset="0.55" stopColor="#f5c542" />
            <stop offset="1" stopColor="#ff6b5e" />
          </linearGradient>
        </defs>
        <path
          d="M8 52A42 42 0 0 1 92 52"
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth="9"
          strokeLinecap="round"
        />
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <path key={i} d="M17 52h5" stroke="#fff" strokeWidth="1.6" transform={turned(i / 6)} />
        ))}
        <g ref={runs ? needle : undefined} transform={turned(word ? at : 0)}>
          <path d="M14 52L50 48.5V55.5Z" fill="#fff" />
        </g>
        <circle cx="50" cy="52" r="5" fill="#fff" />
      </svg>
      <p className="min-w-[4.4rem] shrink-0 text-left leading-tight">
        <span className="block text-xs font-semibold text-ink-muted">{label}</span>
        <span className="font-black text-gold-300 tabular-nums">{word ?? '–'}</span>
      </p>
    </div>
  );
}

/** Between two owners: what we wait for, how long it may take, and the way back for one who was away. */
function Waiting({ season, words }: { season: Season; words: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const left =
    season.deadline === null ? null : Math.max(0, Math.ceil((season.deadline - now) / 1000));
  if (season.away)
    return (
      <div className="flex items-center justify-center gap-3 self-center rounded-xl bg-night-950/90 px-4 py-2">
        <p>The computer is playing for you.</p>
        <Button onClick={season.back}>I am back</Button>
      </div>
    );
  const mine = words === null && season.myTurn === 'BOWL' && left !== null && left <= 20;
  if (!words && !mine && !season.paused) return null;
  return (
    <p
      role="status"
      data-testid="timed-waiting"
      className="self-center rounded-xl bg-night-950/90 px-4 py-2 text-center font-semibold"
    >
      {season.paused ? 'The matches are paused.' : (words ?? 'Bowl now, or the computer does.')}
      {left !== null && !season.paused ? (
        <span aria-hidden="true" className="ml-2 text-gold-300 tabular-nums">
          {left} s
        </span>
      ) : null}
    </p>
  );
}

/** The decision went against him: ask the third umpire, or not. */
function Ask({ given, answer }: { given: boolean; answer: (asked: boolean) => void }) {
  return (
    <div
      role="alertdialog"
      aria-label="Review?"
      data-testid="review-ask"
      className="pointer-events-auto flex flex-col items-center gap-3 rounded-2xl bg-night-950/90 p-4 ring-1 ring-night-500"
    >
      <p className="text-lg font-black">
        {given ? 'The umpire says out, LBW.' : 'The umpire says not out.'}
      </p>
      <p className="text-ink-muted">Ask the third umpire? You have one review in this innings.</p>
      <div className="flex gap-2">
        <Button onClick={() => answer(true)}>Review (R)</Button>
        <Button variant="secondary" onClick={() => answer(false)}>
          No (N)
        </Button>
      </div>
      <span
        aria-hidden="true"
        className="h-1.5 w-full origin-left animate-[shrink_10s_linear_forwards] rounded bg-gold-400 motion-reduce:animate-none"
      />
    </div>
  );
}

/** What the third umpire has seen so far. */
function Third({ lbw, by, step }: { lbw: Lbw; by: Side; step: number }) {
  const rows = [
    ['Pitching', TRACK_WORDS.pitched[lbw.pitched], lbw.pitched !== 'LEG'],
    ['Impact', TRACK_WORDS.impact[lbw.impact], lbw.impact === 'LINE'],
    ['Wickets', TRACK_WORDS.stumps[lbw.stumps], lbw.stumps !== 'MISSING'],
  ] as const;
  return (
    <div
      data-testid="third-umpire"
      aria-live="polite"
      className="absolute top-3 left-3 overflow-hidden rounded-xl bg-night-950/90 text-left ring-1 ring-night-500"
    >
      <p className="bg-night-800 px-3 py-1.5 text-xs font-bold">
        {by === 'YOU' ? 'Your review' : 'The computer’s review'}
      </p>
      <dl>
        {rows.map(([what, word, bad], i) => (
          <div key={what} className="flex min-w-52 items-center justify-between gap-4 px-3 py-1.5">
            <dt className="text-ink-muted">{what}</dt>
            <dd
              className={`font-black ${
                step <= i
                  ? 'text-ink-muted'
                  : lbw.stumps === 'CALL' && i === 2
                    ? 'text-gold-300'
                    : bad
                      ? 'text-bad'
                      : 'text-good'
              }`}
            >
              {step > i ? word : '…'}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Both innings, man by man. */
