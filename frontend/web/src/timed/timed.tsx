// The match in 3D (docs/adr/0086, 0087), over the whole screen: 2 overs a side against the computer for fun, or a
// match of the season (docs/adr/0110), 5 overs a side against the computer or a friend. Batting, hit left or right as the ball arrives; bowling, choose a ball, drag
// the cursor to where it is to pitch, then stop the speed meter: over its line is a no-ball (docs/adr/0112).
// For fun it runs on this device only and nothing is kept; in the season every ball goes to the server, which
// works it out itself. The rules are in @arena/cricket-physics and the picture in @arena/game-3d (loaded only here).
import {
  BALLS,
  type BallKind,
  type BowlHalf,
  ballPath,
  behind,
  type Delivery,
  type Fielder,
  flightMs,
  kindsOf,
  type Lbw,
  type Level,
  leftArm,
  lengthAt,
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
import { Pause } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { murmur, setSoundOn, soundOn, sounds } from '../auction/sound';
import { MatchBoard } from '../season/match-board';
import { boardOf, matchBoard } from './board';
import { Kinds, Meter } from './bowl-side';
import { FieldEditor, onMap, savedField } from './field-editor';
import { type Now, nowOf, tidy } from './now';
import { PauseMenu } from './pause-menu';
import { isWhat, type Man, PickPlayer, Shirt } from './pick-player';
import { buildOf, type Meeting, type Person, surname } from './squads';
import { Strip } from './strip';
import { FLICK, isUp, type Swipe, strokeOf, swipeOf, type Touch, tapOf } from './swipe';
import { type Toss, TossPanel } from './toss';
import {
  ballLine,
  chase,
  dialAt,
  does,
  LINE_AT,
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
/** The swipe that sets the meter going does not stop it at once. */
const SETTLE_MS = 300;
/** How long he may think about a review. */
const REVIEW_MS = 10_000;
const PAD_FLICK = { far: 28, within: 120 } as const;
/** One way up the speed meter. */
const SWEEP_MS: Record<Level, number> = { EASY: 1150, NORMAL: 850 };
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

/**
 * WAIT: between two owners, the other one has to do something first. PICK: a wicket fell, who comes in? HOLD: paused
 * as the bowler ran in; he runs in again.
 */
type Phase = 'TOSS' | 'START' | 'FLYING' | 'PICK' | 'HOLD' | 'CHOOSE' | 'SPEED' | 'WAIT' | 'DONE';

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
  myTurn: 'CALL' | 'TOSS' | 'NEXT' | 'BAT' | 'BOWL' | 'REVIEW' | null;
  toss: Toss;
  /** The match and its pitch, in words. */
  about: string;
  /** The computer's bowlers overstep too. */
  noBalls: boolean;
  /** One of the owners has paused it. */
  stopped: { mine: boolean; until: number } | null;
  stop: (on: boolean) => Promise<unknown>;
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

/** What the meter says where its marker is, 0 to 1: the fastest at the line. */
const kphAt = (k: BallKind, at: number) => {
  const [from, to] = speedsOf(k);
  return Math.round(from + Math.min(1, at / LINE_AT) * (to - from));
};
/** What goes with the next ball before it is bowled. */
type Lead = Pick<TimedInput, 'comes' | 'impact'>;
const leadOf = (x: TimedInput | null | undefined): Lead => ({
  ...(x?.comes === undefined ? {} : { comes: x.comes }),
  ...(x?.impact ? { impact: x.impact } : {}),
});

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
            Bowling: drag the cursor to where the ball is to pitch and choose the ball. Then tap the
            speed meter, and tap again to stop it. Near the line is fastest, but misses its spot
            more often. Over the line is a no-ball: a run, and the next ball is a free hit. “Set
            field” puts your nine men where you want them.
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
  const [phase, setPhase] = useState<Phase>(season?.toss.open ? 'TOSS' : 'START');
  /** The coin has landed, and everybody has seen it. */
  const [told, setTold] = useState(false);
  /** When it is thrown; it was thrown before he came: at once. */
  const thrown = useRef(season?.toss.coin ? 0 : null);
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
  /** What the speed meter says for this ball. */
  const [speed, setSpeed] = useState<number | null>(null);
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
  const [cards, setCards] = useState<'BOWL' | 'OPEN' | 'ON' | 'OFF' | null>(null);
  /** The Impact Player who is to come on. */
  const [joins, setJoins] = useState<number | null>(null);
  const choosing = useRef(false);
  /** My two openers, for one innings. */
  const [pair, setPair] = useState<{ for: string; ids: number[] } | null>(null);
  /** Against the computer: who comes in, and my Impact Player, before ball number `n`. */
  const [lead, keepLead] = useState<Lead & { n: number }>({ n: -1 });
  const leadNow = useRef<Lead & { n: number }>({ n: -1 });
  const setLead = (x: Lead & { n: number }) => {
    leadNow.current = x;
    keepLead(x);
  };
  /** The ball of the wicket, until the new man walks in. */
  const gone = useRef<StageBall | null>(null);
  /** The ball number I have bowled last, between two owners. */
  const sent = useRef(-1);
  /** When the ball that comes to me is let go: until then a pause takes it back. */
  const letGoAt = useRef<number | null>(null);
  /** Paused, against the computer; and: to be paused as soon as this ball is over. */
  const [still, setStill] = useState(false);
  const [wants, setWants] = useState(false);
  /** The umpire has called a no-ball. */
  const [called, setCalled] = useState(false);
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
  const needle = useRef<HTMLSpanElement>(null);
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

  const play = (all: TimedInput[]): Now =>
    nowOf(
      {
        seed: season?.seed ?? random,
        first,
        level,
        teams: meeting?.teams,
        surface,
        rules: season && { overs: season.overs, wickets: 10, both, noBalls: season.noBalls },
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
  const mayOpen = !both && meeting !== null && plain.next?.batting === 'YOU' && unbegun;
  const openers = mayOpen && pair?.for === innsKey ? { openers: pair.ids } : {};
  const before1 = both
    ? season?.played.length === inputs.length
      ? leadOf(season.pending)
      : {}
    : { ...openers, ...(lead.n === inputs.length ? leadOf(lead) : {}) };
  const s = Object.keys(before1).length ? play([...inputs, before1]) : plain;
  /** Both sides as they are now, with their Impact Players. */
  const teams = s.teams ?? meeting?.teams;
  const now11 = meeting && teams ? { ...meeting, teams } : meeting;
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
  const flip = teams?.[batting].bat.find((p) => p.id === s.next?.striker)?.lefty ?? false;
  const meant = { x: flip ? -spot.x : spot.x, len: spot.len };
  // A yorker is not a button: it is a fast ball put at his toes.
  const kinds = kindsOf(bowls).filter((k): boolean => k !== 'YORKER');
  const kind = kinds.includes(wanted) ? wanted : (kinds[0] as BallKind);
  const running = phase === 'SPEED';
  // As the meter says; until then the usual.
  const kph = (running ? speed : null) ?? BALLS[kind].kph;
  /** The ball he is about to bowl, as the rules see it. */
  const planned: Delivery = {
    kind,
    length: lengthAt(spot.len),
    at: meant,
    kph,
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
    // Somebody is asked who comes in: the picture waits for him.
    if (is.choose && (both || ball.batting === 'YOU')) return {};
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
    if (ground !== 'READY' || !season?.resumed || !s.next || phase === 'TOSS') return;
    if (!mine || both || s.next.choose) goOn(inputs);
  }, [ground]);

  // The toss: the two captains, the call, the coin.
  const coin = season?.toss.coin ?? null;
  const tossWon = season?.toss.winner ?? null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each step of it once
  useEffect(() => {
    const at = stage.current;
    if (phase !== 'TOSS' || !season || (ground !== 'READY' && ground !== 'NONE')) return;
    const { caller } = season.toss;
    const man = (x: Meeting['you'] | undefined) => shirt(x?.captain, x?.code ?? '');
    if (coin && thrown.current === null) thrown.current = performance.now() + 700;
    const seen = at?.toss({
      caller: caller === 'COMPUTER' ? 1 : 0,
      captains: [man(meeting?.you), man(meeting?.them)],
      coin:
        coin && tossWon
          ? { face: coin, winner: tossWon === 'YOU' ? 0 : 1, at: thrown.current ?? 0 }
          : null,
    });
    if (!tossWon) return;
    const t = window.setTimeout(
      () => setTold(true),
      coin && seen ? Math.max(0, seen - performance.now()) : 0,
    );
    return () => clearTimeout(t);
  }, [phase, ground, coin, tossWon]);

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
    const choosing = phase === 'CHOOSE' || phase === 'SPEED';
    const path = () => {
      const p = ballPath(
        pickOf({
          kind,
          length: lengthAt(spot.len),
          at: { x: flip ? -spot.x : spot.x, len: spot.len },
          kph,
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
  }, [ground, phase, kind, spot, left, round, flip, kph, surface]);

  useEffect(() => {
    if (phase !== 'SPEED') return;
    let frame = requestAnimationFrame(function move() {
      const at = dialAt(performance.now() - dialFrom.current, SWEEP_MS[level]);
      needle.current?.style.setProperty('bottom', `${(at * 100).toFixed(1)}%`);
      // Only when the number changes: the way of the ball on the pitch changes with it.
      setSpeed(kphAt(kind, at));
      frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, [phase, level, kind]);

  const look = (on: boolean) => {
    looking.current = on;
    setAbove(on);
    stage.current?.overview(on);
  };

  /** What goes with ball number `n`, as I have chosen it against the computer. */
  const mineFor = (n: number): Lead =>
    !both && leadNow.current.n === n ? leadOf(leadNow.current) : {};

  /** On to ball number `all.length`: whoever has to do something for it. */
  const goOn = (all: TimedInput[]) => {
    const is = play([...all, mineFor(all.length)]).next;
    if (!is) setPhase('DONE');
    else if (is.choose && (both || is.batting === 'YOU'))
      setPhase(is.batting === 'YOU' ? 'PICK' : 'WAIT');
    else if (is.batting === 'YOU' && !both) face(all);
    else {
      stage.current?.play(null);
      setPhase(is.batting === 'YOU' ? 'WAIT' : 'CHOOSE');
    }
  };

  /** The new man comes down the steps; then on. */
  const walkIn = (id: number | undefined, side: Side, then: () => void) => {
    const b = gone.current;
    gone.current = null;
    if (!b || calm || id === undefined || !stage.current) {
      then();
      return;
    }
    const code = (side === 'YOU' ? meeting?.you : meeting?.them)?.code ?? '';
    setPhase('FLYING');
    const end = stage.current.play({ ...b, comes: shirt(id, code), walk: performance.now() });
    let done = false;
    const on = () => {
      if (done) return;
      if (choosing.current) {
        later(performance.now() + 400, on);
        return;
      }
      done = true;
      skip.current = null;
      then();
    };
    skip.current = on;
    later(end, on);
  };

  /** Shows a ball; a wicket is kept until it is known who comes in. */
  const screenBall = (b: StageBall): number => {
    gone.current = b.ball?.out && b.comes === undefined ? b : null;
    return stage.current?.play(b) ?? 0;
  };

  /** The ball is over: its result, the score, and what comes next. */
  const settle = (all: TimedInput[], ball: TimedBall, at: number, over: number) => {
    later(at, () => {
      setInputs(all);
      setLast(ball);
      setSwung(null);
      setThird(null);
      setCalled(false);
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
      let passed = false;
      const next = () => {
        if (passed) return;
        // He is looking round: the game waits for him.
        if (hand.current.size || looking.current || choosing.current) {
          later(performance.now() + 400, next);
          return;
        }
        passed = true;
        skip.current = null;
        if (!after.next) setPhase('DONE');
        else if (!same || after.next.innings !== ball.innings) setPhase('START');
        else goOn(all);
      };
      later(Math.max(over, performance.now() + (calm ? 1700 : STAY_MS)), next);
      // Seen it: on to the next ball. Not at once, or a late press for the last one would do it.
      later(performance.now() + 350, () => {
        if (!passed) skip.current = next;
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
          ? { bat: x.bat }
          : both
            ? { bowl: x.bowl as BowlHalf }
            : {
                ...leadOf(x),
                ...(x.bat === undefined ? {} : { bat: x.bat }),
                ...(x.openers ? { openers: x.openers } : {}),
                ...(x.bowl ? { bowl: x.bowl } : {}),
              };
    tellServer({ ball, ...mineOnly }, asked);
  };
  /** One after the other. */
  const tellServer = (x: Move, asked = false) => {
    if (!season) return;
    setSaving((n) => n + 1);
    queue.current = queue.current
      .then(() => season.send(x, asked))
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
    const over = screenBall({ ...b, ball, ...comesAfter(before, all, ball) });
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
        const over = screenBall({ ...b, ball: final, ...comes });
        settle(all, final, performance.now(), over);
        return;
      }
      setStep(0);
      setThird({ lbw: final.lbw, by: review.by });
      const at = performance.now() + 900;
      const over = screenBall({ ...b, ball: final, review: at, ...comes });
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
    const input = tidy(sent);
    const ball = play([...before, input]).last;
    if (!ball) return;
    if (ball.shot) setSwung(ball.timing);
    hear(ball, b.contactAt, b.swing?.at ?? null);
    show(before, b, input, ball, 'BALL');
  };

  /** The computer bowls to the player, or the other owner does: `sent`. */
  const face = (all: TimedInput[], sent?: BowlHalf, goes: Lead = mineFor(all.length)) => {
    if (!alive.current) return;
    if (document.hidden) {
      // Nobody is looking: wait for him.
      later(performance.now() + 500, () => face(all, sent, goes));
      return;
    }
    const before = play(all);
    // My own openers, on the innings' first ball.
    const begun = before.log.some((b) => b.innings === before.next?.innings);
    const lead: TimedInput =
      !both && !begun && pair?.for === `${before.part}:${before.next?.innings}`
        ? { openers: pair.ids, ...goes }
        : goes;
    const coming = Object.keys(lead).length ? play([...all, lead]).next : before.next;
    const known =
      sent === undefined ? null : play([...all, { ...lead, bowl: sent, bat: null }]).last;
    const d = known ? known.delivery : coming?.delivery;
    if (!coming || !d) return;
    const spinner = BALLS[d.kind].spin;
    comeOut(coming.striker, coming.partner, known ? known.bowler : coming.bowler);
    const half: TimedInput = sent === undefined ? lead : { ...lead, bowl: sent };
    const crossed = known ? known.noball === true : coming.oversteps === true;
    setLast(null);
    setSwung(null);
    setCalled(false);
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
    letGoAt.current = releaseAt;
    if (crossed) later(releaseAt + 120, () => setCalled(true));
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
      noball: crossed,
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

  /** The player's ball, once he has stopped the meter. */
  const bowl = (kph: number, overstep: boolean) => {
    const input = tidy({
      ...mineFor(inputs.length),
      bowl: {
        kind,
        length: lengthAt(spot.len),
        at: meant,
        kph,
        much: 100,
        ...(overstep ? { overstep: true as const } : {}),
        ...(round ? { round } : {}),
        ...(bowler === null ? {} : { bowler }),
        ...(mineField ? { field: mineField } : {}),
      },
    });
    if (both) {
      // The other owner bats: seen once he has.
      sent.current = inputs.length;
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
    setCalled(false);
    setPlayed(null);
    setPhase('FLYING');
    const pick = pickOf(ball.delivery);
    if (ball.wide && !ball.delivery.at) pick.lineCm = 110;
    comeOut(ball.batter, ball.partner, ball.bowler);
    letGoAt.current = null;
    const startAt = performance.now();
    const releaseAt = startAt + runUp(ball.delivery.kind);
    if (ball.noball) later(releaseAt + 120, () => setCalled(true));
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
        noball: ball.noball === true,
        left: ball.delivery.left ?? false,
        round: ball.delivery.round ?? false,
        flip: ball.delivery.flip ?? false,
      },
      input,
      ball,
      tell,
    );
  };

  /** After a wicket: he who was not there before it. */
  const newMan = () => {
    const before = s.log.at(-1);
    return [s.next?.striker, s.next?.partner].find(
      (id) => id !== before?.batter && id !== before?.partner,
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
    if (cards || !['WAIT', 'PICK', 'CHOOSE', 'SPEED'].includes(phase)) return;
    const n = inputs.length;
    const next = played[n];
    if (next) {
      // Far behind (the page slept): straight to the last ball.
      if (played.length - n > 2) setInputs(played.slice(0, -1));
      else watch(inputs, next, null);
      return;
    }
    if (played.length !== n) return;
    // My time was up: the next in the order comes in.
    if (phase === 'PICK' && pending?.comes !== undefined) {
      walkIn(newMan(), 'YOU', () => setPhase('WAIT'));
      return;
    }
    // He has said who comes in: my ball.
    if (phase === 'WAIT' && !mine && myTurn === 'BOWL' && sent.current !== n) {
      walkIn(newMan(), 'COMPUTER', () => {
        stage.current?.play(null);
        setPhase('CHOOSE');
      });
      return;
    }
    if (phase !== 'WAIT' || pending?.bowl === undefined) return;
    if (mine && myTurn === 'BAT') face(inputs, pending.bowl, leadOf(pending));
    else if (!mine && myTurn === 'REVIEW' && pending.bat !== undefined)
      watch(
        inputs,
        {
          ...leadOf(pending),
          bowl: pending.bowl,
          bat: pending.bat,
        },
        'REVIEW',
      );
  }, [season?.played, season?.pending, season?.myTurn, phase, inputs, ground, cards]);

  /** Sets the speed meter going, and stops it. */
  const run = () => {
    setLast(null);
    stage.current?.play(null);
    air.current = [];
    setSpeed(null);
    dialFrom.current = performance.now();
    setPhase('SPEED');
  };
  const stop = (at: number) => {
    const where = dialAt(at - dialFrom.current, SWEEP_MS[level]);
    bowl(kphAt(kind, where), where > LINE_AT);
  };
  // Paused: between balls at once; a ball that has left the hand is played to its end first.
  const menu = both ? (season?.stopped ?? null) !== null : still;
  /** Nothing is in the air, and between two owners no ball is on its way to the other one. */
  const between =
    phase !== 'TOSS' &&
    phase !== 'DONE' &&
    (phase !== 'FLYING' || last !== null) &&
    (!both ||
      (season?.pending?.bowl === undefined &&
        season?.played.length === inputs.length &&
        sent.current !== inputs.length));
  const pressPause = () => {
    if (both) {
      setWants(true);
      return;
    }
    if (phase === 'FLYING' && !last) {
      if (letGoAt.current === null || performance.now() >= letGoAt.current) {
        setWants(true);
        return;
      }
      // He has not let it go: he will run in again.
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
      answer.current = () => false;
      stage.current?.play(null);
      setPhase('HOLD');
    } else if (phase === 'SPEED') setPhase('CHOOSE');
    setStill(true);
    void season?.stop(true);
  };
  const resume = () => {
    setStill(false);
    choosing.current = false;
    void season?.stop(false);
    if (phase === 'HOLD') face(inputs);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: as soon as it may be
  useEffect(() => {
    if (!wants || !between) return;
    setWants(false);
    if (phase === 'SPEED') setPhase('CHOOSE');
    if (!both) setStill(true);
    void season?.stop(true);
  }, [wants, between]);
  // The other one has paused it as my meter ran.
  useEffect(() => {
    if (both && menu && phase === 'SPEED') setPhase('CHOOSE');
  }, [both, menu, phase]);

  /** The Impact Player: whom I may bring on now, and for whom. */
  const mayJoin = (between && phase !== 'SPEED' && s.next?.impact?.YOU) || [];
  const hasSubs = Boolean(meeting?.teams.YOU.subs?.length);
  const whyNot = s.swaps.some((x) => x.side === 'YOU')
    ? 'You have used him in this match.'
    : mayJoin.length
      ? ''
      : s.part
        ? 'Not in a Super Over.'
        : 'He can come on between overs, or after a wicket.';
  const bringOn = (swap: { in: number; out: number }) => {
    const n = inputs.length;
    if (both) tellServer({ ball: n, impact: [swap] });
    else setLead({ ...mineFor(n), n, impact: [swap] });
    if (pair?.ids.includes(swap.out)) setPair(null);
    setCards(null);
  };
  /** The new man, once it is known who. */
  const sendIn = (id: number) => {
    const all = inputs;
    if (both) {
      tellServer({ ball: all.length, comes: id });
      walkIn(id, 'YOU', () => setPhase('WAIT'));
      return;
    }
    setLead({ ...mineFor(all.length), n: all.length, comes: id });
    walkIn(id, 'YOU', () => face(all));
  };
  const impactExtra = mayJoin.length ? { words: 'Impact Player', go: () => setCards('ON') } : null;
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
    !menu &&
    !editing &&
    !above;
  useEffect(() => {
    choosing.current = cards !== null || menu;
  }, [cards, menu]);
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
    ids.map((id) => {
      const no = teams?.YOU.bat.findIndex((p) => p.id === id) ?? -1;
      return no < 0
        ? { id, figure: 'Sub', note: 'on the bench' }
        : { id, figure: `No. ${no + 1}`, note: 'in your order' };
    });
  const openPair =
    s.next?.batting === 'YOU'
      ? [s.next.striker, s.next.partner].filter((id) => id !== undefined)
      : [];
  const live = phase === 'FLYING' && viewed === 'YOU' && !umpiring;
  /** The camera is his: whenever he has no ball to hit. */
  const free = !live || last !== null;
  /** Between balls he can look at the whole ground. */
  const mayLook =
    ground === 'READY' &&
    phase !== 'TOSS' &&
    free &&
    !umpiring &&
    (!running || above) &&
    phase !== 'DONE';

  // Keys: the arrows hit left and right, up and down choose how; Space stops the meter. On key down, not
  // up: it is timing.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    onKey.current = (e) => {
      if (e.key.toLowerCase() === 'p' && !e.repeat && !['TOSS', 'DONE'].includes(phase)) {
        if (menu) resume();
        else pressPause();
        e.preventDefault();
        return;
      }
      if (editing || cards || asksBowler || sheet || menu || phase === 'PICK') return;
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
  const big =
    phase !== 'FLYING'
      ? null
      : last
        ? last.out
          ? 'OUT!'
          : last.runs === 6
            ? 'SIX!'
            : last.runs === 4
              ? 'FOUR!'
              : last.noball
                ? 'NO BALL!'
                : null
        : called
          ? 'NO BALL!'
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
          menu ||
          phase === 'PICK' ||
          cards !== null
        }
        className="pointer-events-none absolute inset-0 flex flex-col justify-between"
      >
        <div className="flex shrink-0 justify-end p-3 sm:p-4 [@media(max-height:480px)]:p-2">
          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-2 [@media(max-height:480px)]:flex-row-reverse [@media(max-height:480px)]:items-start">
            <div className="flex gap-2">
              {phase === 'TOSS' || phase === 'DONE' || ground !== 'READY' || umpiring ? null : (
                <Button
                  className="bg-night-900/90"
                  variant="secondary"
                  disabled={wants}
                  onClick={pressPause}
                >
                  <Pause size={18} aria-hidden="true" />
                  Pause
                </Button>
              )}
              <Button className="bg-night-900/90" variant="secondary" onClick={onClose}>
                Exit
              </Button>
            </div>
            {wants ? (
              <p role="status" className="rounded-lg bg-night-950/85 px-3 py-1.5 font-semibold">
                Pauses after this ball
              </p>
            ) : null}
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
                <span className="[@media(max-height:620px)]:hidden">
                  <FieldMap field={field} flip={flip} ball={s.log.at(-1) ?? null} />
                </span>
                <span className="grid min-h-8 place-items-center px-2">Set field</span>
              </button>
            ) : null}
            {viewed === 'YOU' &&
            field &&
            !above &&
            !replay &&
            !umpiring &&
            phase !== 'DONE' &&
            phase !== 'TOSS' ? (
              <FieldMap field={field} flip={flip} ball={last ?? s.log.at(-1) ?? null} />
            ) : null}
          </div>
        </div>

        <div
          className={`flex min-h-0 flex-col items-center justify-center gap-2 px-4 text-center ${above ? 'hidden' : ''}`}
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
              {last?.noball ? 'NO-BALL CHECK' : '360° REPLAY'}
            </p>
          ) : null}
          {s.next?.free && !replay && !umpiring && !['START', 'DONE'].includes(phase) ? (
            <p
              className="rounded-lg bg-gold-400 px-3 py-1 text-base font-black tracking-wide text-night-950"
              data-testid="free-hit"
            >
              {phase === 'FLYING' && last ? 'NEXT BALL: FREE HIT' : 'FREE HIT'}
            </p>
          ) : null}
          {big && !replay ? (
            <p
              aria-hidden="true"
              className={`text-6xl font-black italic drop-shadow-[0_4px_0_rgb(0_0_0/0.55)] sm:text-8xl ${
                last?.out || big === 'NO BALL!' ? 'text-bad' : 'text-gold-300'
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
          <p
            role="status"
            data-testid="timed-line"
            // Read, and out of the way of the cursor on the pitch.
            className={`font-semibold ${phase === 'CHOOSE' ? 'opacity-0 transition-opacity delay-[2500ms] duration-500' : ''}`}
          >
            {last ? (
              <span className="inline-block rounded-xl bg-night-950/85 px-4 py-2">
                {ballLine(last)}
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex shrink-0 flex-col">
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
                {impactExtra ? (
                  <Button variant="secondary" onClick={impactExtra.go}>
                    {impactExtra.words}
                  </Button>
                ) : null}
                {meeting && (s.next?.innings === 2 || s.part) ? (
                  <Button variant="ghost" onClick={() => setSheet(true)}>
                    Scorecard so far
                  </Button>
                ) : null}
                <Button
                  onClick={() => {
                    setLast(null);
                    goOn(inputs);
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
            {both &&
            season &&
            phase !== 'DONE' &&
            phase !== 'TOSS' &&
            (phase !== 'START' || season.away) ? (
              <Waiting
                season={season}
                words={
                  theirs.current
                    ? `${rival} may ask for a review…`
                    : phase === 'WAIT'
                      ? mine
                        ? `${rival} chooses the ball…`
                        : s.next?.choose
                          ? `${rival} chooses the next batter…`
                          : `${rival} is batting…`
                      : null
                }
              />
            ) : null}
          </div>
          {(phase === 'CHOOSE' || running) && !above ? (
            <div
              className="flex items-end justify-between gap-2 p-2 sm:p-4 [&>*]:pointer-events-auto"
              data-testid="bowling"
            >
              <div className="flex w-[min(9rem,27vw)] min-w-0 flex-col gap-1.5 sm:w-60 sm:gap-2">
                {meeting && bowler !== null ? (
                  <button
                    type="button"
                    data-testid="bowler"
                    disabled={phase !== 'CHOOSE' || s.next?.bowler !== null}
                    className="flex min-h-11 items-center gap-2 rounded-xl bg-night-950/85 p-2 text-left ring-1 ring-night-500 max-sm:flex-col max-sm:items-stretch max-sm:gap-0.5"
                    onClick={() => setCards('BOWL')}
                  >
                    <Shirt side={meeting.you} className="size-8 shrink-0 max-sm:hidden" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate leading-tight font-bold">
                        <span className="sr-only">Bowler: </span>
                        {surname(meeting.people.get(bowler)?.name ?? '')}
                        {meeting.people.get(bowler)?.star ? ' ⭐' : ''}
                      </span>
                      <span className="block text-xs text-ink-muted">
                        {isWhat(meeting.people.get(bowler) as Person, true, false)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-sm font-black tabular-nums max-sm:flex max-sm:justify-between">
                      {bowlMen.find((m) => m.id === bowler)?.figure}
                      {s.next?.bowler === null ? (
                        <span className="block text-xs font-semibold text-gold-300">Change</span>
                      ) : null}
                    </span>
                  </button>
                ) : null}
                <fieldset className="grid grid-cols-2 gap-1" disabled={phase !== 'CHOOSE'}>
                  <legend className="sr-only">Side of the wicket</legend>
                  {([false, true] as const).map((x) => (
                    <button
                      key={String(x)}
                      type="button"
                      title={x ? 'Around the wicket (O)' : 'Over the wicket (O)'}
                      aria-pressed={round === x}
                      className={`${choice(round === x)} max-sm:px-0! max-sm:text-[11px]!`}
                      onClick={() => setRound(x)}
                    >
                      {x ? 'Around' : 'Over'}
                      <span className="sr-only"> the wicket</span>
                    </button>
                  ))}
                </fieldset>
                <p
                  className="rounded-xl bg-night-950/85 px-2 py-1.5 [@media(max-height:620px)]:sr-only"
                  aria-live="polite"
                  data-testid="timed-spot"
                >
                  <span className="block text-xs font-bold text-gold-300 sm:text-sm">
                    {spotWords(planned)}
                    {flip ? ' · left-hander' : ''}
                  </span>
                  <span className="block text-xs text-ink-muted max-sm:hidden">
                    {does(kind, flip)} Drag the cursor on the pitch, or use the arrow keys. Then the
                    meter: near the line is fastest, over it is a no-ball.
                  </span>
                </p>
              </div>
              <div className="flex items-end gap-1.5 sm:gap-4">
                <Kinds
                  kinds={kinds}
                  kind={kind}
                  flip={flip}
                  disabled={phase !== 'CHOOSE'}
                  onPick={setKind}
                />
                <Meter
                  runs={running}
                  word={`${kph}`}
                  range={speedsOf(kind)}
                  needle={needle}
                  on={{
                    down: (e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const here = { x: e.clientX, y: e.clientY, t: e.timeStamp };
                      // The finger that sets it going may stay down and swipe to stop it.
                      pad.current = { id: e.pointerId, touches: [here], done: false };
                      if (phase === 'CHOOSE') run();
                    },
                    move: (e) => {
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
                    },
                    up: (e) => {
                      const p = pad.current;
                      pad.current = null;
                      // A tap stops it too.
                      const at = p && !p.done ? tapOf(p.touches) : null;
                      if (
                        p?.id === e.pointerId &&
                        at !== null &&
                        running &&
                        at - dialFrom.current > SETTLE_MS
                      )
                        stop(at);
                    },
                    cancel: () => {
                      pad.current = null;
                    },
                    click: (e) => {
                      // From the keyboard, or a screen reader.
                      if (e.detail !== 0) return;
                      if (phase === 'CHOOSE') run();
                      else if (e.timeStamp - dialFrom.current > SETTLE_MS) stop(e.timeStamp);
                    },
                  }}
                />
              </div>
            </div>
          ) : null}
          {phase === 'TOSS' && season ? (
            <TossPanel
              toss={season.toss}
              asked={season.myTurn === 'CALL' || season.myTurn === 'TOSS' ? season.myTurn : null}
              told={told}
              rival={rival}
              about={season.about}
              onDone={() => {
                stage.current?.toss(null);
                setPhase('START');
              }}
            />
          ) : null}
          {phase === 'DONE' || phase === 'TOSS' || ground !== 'READY' ? null : (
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
                    result:
                      phase === 'DONE'
                        ? marginOf(s, meeting)
                        : (need ?? (s.part ? 'Super Over' : 'First innings')),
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
      {now11 && meeting && ((asksBowler && !cards) || cards === 'BOWL') ? (
        <PickPlayer
          key={overKey}
          title={`Who bowls over ${(s.next?.over ?? 0) + 1}?`}
          words={`Of ${s.rules.overs}. Nobody bowls two running, or more than ${mostOvers}.`}
          meeting={now11}
          men={bowlMen}
          bowling
          extra={impactExtra}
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
      {now11 && cards === 'OPEN' ? (
        <PickPlayer
          title="Who opens?"
          words="Choose two. The first one faces the first ball."
          meeting={now11}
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
      {now11 && phase === 'PICK' && s.next?.choose && !cards && !menu ? (
        <PickPlayer
          key={`next ${inputs.length}`}
          title="Wicket! Who comes in?"
          words="Choose the next batter."
          meeting={now11}
          men={batMen(s.next.choose)}
          bowling={false}
          chosen={[]}
          done={`Send ${surname(now11.people.get(s.next.choose[0] ?? 0)?.name ?? '')}, the next in your order`}
          extra={impactExtra}
          onPick={([id]) => sendIn(id as number)}
          onClose={() => sendIn(s.next?.choose?.[0] as number)}
        />
      ) : null}
      {now11 && cards === 'ON' ? (
        <PickPlayer
          title="Impact Player: who comes on?"
          words="One of your substitutes, once in the match."
          meeting={now11}
          men={batMen(mayJoin.map((x) => x.in)).map((m) => ({
            ...m,
            figure: 'Sub',
            note: 'on the bench',
          }))}
          bowling={false}
          chosen={[]}
          done="Not now"
          onPick={([id]) => {
            setJoins(id ?? null);
            setCards('OFF');
          }}
          onClose={() => setCards(null)}
        />
      ) : null}
      {now11 && cards === 'OFF' && joins !== null ? (
        <PickPlayer
          key="off"
          title={`${surname(now11.people.get(joins)?.name ?? '')} comes on. For whom?`}
          words="The one you choose takes no more part in this match."
          meeting={now11}
          men={batMen(mayJoin.find((x) => x.in === joins)?.outs ?? [])}
          bowling={false}
          chosen={[]}
          done="Not now"
          onPick={([id]) => bringOn({ in: joins, out: id as number })}
          onClose={() => setCards(null)}
        />
      ) : null}
      {menu && !cards && !sheet && phase !== 'DONE' ? (
        <PauseMenu
          words={
            !both
              ? season
                ? 'The match waits for you, for up to 30 minutes.'
                : 'The match waits for you.'
              : season?.stopped?.mine
                ? `You paused the match. ${rival} waits.`
                : `${rival} paused the match.`
          }
          until={both ? (season?.stopped?.until ?? null) : null}
          impact={hasSubs ? whyNot : null}
          onResume={resume}
          onImpact={() => setCards('ON')}
          onSheet={meeting ? () => setSheet(true) : null}
          onExit={onClose}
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
