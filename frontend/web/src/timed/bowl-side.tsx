// Bowling at the side of the picture (docs/adr/0112): first the ball, as round buttons, then the speed, on an
// upright meter with a line near its top. Above the line his foot is over the crease: a no-ball. Our own pictures.
import { BALLS, type BallKind } from '@arena/cricket-physics';
import type { PointerEvent, ReactNode, RefObject } from 'react';
import { KIND_WORDS, LINE_AT } from './words';

/** The way a ball bends to a right-handed batter, as the bowler sees it: -1 left, 1 right. */
const BENDS: Partial<Record<BallKind, -1 | 1>> = {
  INSWING: 1,
  OUTSWING: -1,
  OFF_BREAK: 1,
  CARROM: -1,
  LEG_BREAK: -1,
  GOOGLY: 1,
  LEFT_SPIN: -1,
  WRIST_SPIN: 1,
  WRIST_GOOGLY: -1,
  SPIN: 1,
};

/** A ball and where it goes: swing bends in the air, spin breaks off the pitch, and the others go straight on. */
export function KindIcon({ kind, flip }: { kind: BallKind; flip: boolean }) {
  const { spin } = BALLS[kind];
  // Swing is told from the batter; a spinner's ball turns the same way for everybody.
  const way = (BENDS[kind] ?? 0) * (flip && !spin ? -1 : 1);
  const line = way
    ? spin
      ? `M24 33 24 22 ${24 + way * 10} 10`
      : `M24 33C${24 - way * 9} 25 ${24 - way * 5} 15 ${24 + way * 9} 9`
    : 'M24 33V8';
  const tip = way
    ? spin
      ? { x: 24 + way * 10, y: 10, turn: way * 40 }
      : { x: 24 + way * 9, y: 9, turn: way * 66 }
    : { x: 24, y: 8, turn: 0 };
  const slow = kind === 'SLOWER' || kind === 'FLIGHTED';
  const quick = kind === 'FAST' || kind === 'QUICKER' || kind === 'FLIPPER';
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-full">
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={slow ? '1 6' : undefined}
      />
      <path
        d="M-5.5 4.5 0-5 5.5 4.5Z"
        fill="currentColor"
        transform={`translate(${tip.x} ${tip.y}) rotate(${tip.turn})`}
      />
      {quick ? (
        <path
          d="M14 30V20M34 30V20"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity=".7"
        />
      ) : null}
      <circle cx="24" cy="36" r="8" fill="#fff" stroke="#0b1024" strokeWidth="1" />
      <path d="M20 29.6q4.6 6.4 0 12.8M28 29.6q-4.6 6.4 0 12.8" stroke="#c0392b" fill="none" />
    </svg>
  );
}

const Step = ({ n, children }: { n: number; children: ReactNode }) => (
  <span className="flex items-center justify-center gap-1 rounded-full bg-night-950/85 [@media(max-height:480px)]:sr-only py-0.5 pr-2 pl-0.5 text-xs font-bold">
    <span className="grid size-5 place-items-center rounded-full bg-gold-400 text-night-950">
      {n}
    </span>
    {children}
  </span>
);

export function Kinds({
  kinds,
  kind,
  flip,
  disabled,
  onPick,
}: {
  kinds: readonly BallKind[];
  kind: BallKind;
  flip: boolean;
  disabled: boolean;
  onPick: (k: BallKind) => void;
}) {
  return (
    <fieldset disabled={disabled} className="flex flex-col items-center gap-1.5">
      <legend className="sr-only">Ball</legend>
      <Step n={1}>Ball</Step>
      <div className="grid grid-cols-2 gap-x-1 gap-y-1.5 sm:grid-cols-3 sm:gap-x-2">
        {kinds.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            className="group flex w-14 flex-col items-center gap-0.5 disabled:opacity-60 min-[360px]:w-16 sm:w-20"
            onClick={() => onPick(k)}
          >
            <span
              className={`grid size-12 place-items-center rounded-full p-1 ring-2 transition sm:size-14 ${
                kind === k
                  ? 'bg-gold-400 text-night-950 ring-white'
                  : 'bg-night-950/90 text-ink ring-night-500 group-hover:ring-gold-300'
              }`}
            >
              <KindIcon kind={k} flip={flip} />
            </span>
            <span
              className={`rounded-md px-1 text-[11px] leading-tight font-bold sm:text-xs ${
                kind === k ? 'bg-gold-400 text-night-950' : 'bg-night-950/85 text-ink'
              }`}
            >
              {KIND_WORDS[k][0]}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** The meter: a marker runs up and down it until he stops it. It is the button, too. */
export function Meter({
  runs,
  word,
  needle,
  range,
  on,
}: {
  runs: boolean;
  /** What it says while it runs. */
  word: string;
  needle: RefObject<HTMLSpanElement | null>;
  range: readonly [number, number];
  on: {
    down: (e: PointerEvent<HTMLButtonElement>) => void;
    move: (e: PointerEvent<HTMLButtonElement>) => void;
    up: (e: PointerEvent<HTMLButtonElement>) => void;
    cancel: () => void;
    click: (e: { detail: number; timeStamp: number }) => void;
  };
}) {
  const line = `${LINE_AT * 100}%`;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <Step n={2}>Speed</Step>
      <button
        type="button"
        data-testid="bowl-pad"
        className={`flex touch-none flex-col items-center gap-1 rounded-2xl p-1.5 ring-2 ${
          runs ? 'bg-night-950 ring-gold-400' : 'bg-night-950/90 ring-night-500'
        }`}
        onPointerDown={on.down}
        onPointerMove={on.move}
        onPointerUp={on.up}
        onPointerCancel={on.cancel}
        onClick={on.click}
      >
        <span className="w-14 text-center text-xs leading-tight font-black text-gold-300 tabular-nums">
          {runs ? word : `${range[0]}–${range[1]}`}
          <span className="sr-only"> km/h. </span>
        </span>
        <span
          aria-hidden="true"
          className="relative mr-3 block h-[min(13rem,30dvh)] [@media(max-height:480px)]:h-[22dvh] w-7"
        >
          <span
            className="absolute inset-0 rounded-lg ring-1 ring-white/50"
            style={{
              background:
                'linear-gradient(0deg, #1fa35a 0%, #58d68d 22%, #f5e142 52%, #ff9a3d 70%, #f4511e 82%, #b71c1c 82%, #e02a1b 100%)',
            }}
          />
          <span
            className="absolute -inset-x-1 h-1 translate-y-1/2 rounded bg-white shadow-[0_0_4px_#000]"
            style={{ bottom: line }}
          />
          <span className="absolute inset-x-0 top-1 text-center text-[9px] leading-none font-black text-white [@media(max-height:480px)]:hidden">
            NO
            <br />
            BALL
          </span>
          <span
            ref={needle}
            className="absolute -right-3.5 -left-0.5 flex translate-y-1/2 items-center"
            style={{ bottom: '0%' }}
          >
            <span className="h-0.5 flex-1 bg-white" />
            <span className="border-y-[9px] border-r-[14px] border-y-transparent border-r-white drop-shadow" />
          </span>
        </span>
        <span
          className={`w-16 rounded-lg py-1.5 text-center text-sm leading-none font-black ${
            runs ? 'bg-gold-400 text-night-950' : 'bg-night-700 text-ink'
          }`}
        >
          {runs ? 'Stop' : 'Bowl'}
        </span>
      </button>
    </div>
  );
}
