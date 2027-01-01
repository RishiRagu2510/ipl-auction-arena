// Choosing a man in the 3D match by his card (docs/adr/0111): who bowls the over, who opens, who comes in next. Each
// card has his shirt in the team's colours, what he does, and his figures so far.
import { kindsOf, type TimedPlayer } from '@arena/cricket-physics';
import { Button, textOn } from '@arena/ui';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type Meeting, type Person, surname, type TimedSide } from './squads';
import { KIND_WORDS, ROLE_WORDS, STYLE_WORDS } from './words';

export interface Man {
  id: number;
  /** His figures in this match, and the small words under them. */
  figure: string;
  note: string;
  /** Why he cannot be chosen; none: he can. */
  why?: string;
}

/** A plain shirt in the team's colours, with the team's short name. */
export function Shirt({ side, className = '' }: { side: TimedSide; className?: string }) {
  const shirt = side.colours?.shirt ?? '#1f8a8a';
  const trim = side.colours?.trim ?? '#f2b134';
  return (
    <svg viewBox="0 0 64 60" aria-hidden="true" className={className}>
      <path
        d="M22 4 6 12 1 28l11 4 2-5v31h36V27l2 5 11-4-5-16L42 4c-3 5-17 5-20 0Z"
        fill={shirt}
        stroke="#ffffff55"
        strokeWidth="1"
      />
      <path d="M22 4c3 5 17 5 20 0l4 2c-5 8-23 8-28 0Z" fill={trim} />
      <path d="M14 47h36v4H14zM3.6 24.5l10 3.6-1 3L2 27.4z" fill={trim} />
      <path d="m60.4 24.5-10 3.6 1 3L62 27.4z" fill={trim} />
      <text
        x="32"
        y="34"
        textAnchor="middle"
        fontSize="13"
        fontWeight="900"
        fill={textOn(shirt)}
        fontFamily="ui-sans-serif, system-ui, sans-serif"
      >
        {side.code}
      </text>
    </svg>
  );
}

/** Bat or ball, or both. */
function Craft({ p }: { p: Person }) {
  const bats = p.role !== 'PACE' && p.role !== 'SPIN';
  const bowls = p.role !== 'BAT' && p.role !== 'WK';
  return (
    <svg viewBox="0 0 28 20" aria-hidden="true" className="h-4 w-6 shrink-0">
      {bats ? (
        <g transform="rotate(38 9 10)">
          <rect x="6.5" y="5" width="5" height="13" rx="1.8" fill="#e7c48a" />
          <rect x="8.1" y="-1" width="1.8" height="6.5" rx=".9" fill="#a9b3d1" />
        </g>
      ) : null}
      {bowls ? (
        <g>
          <circle cx="21" cy="11" r="5" fill="#ff7a7a" />
          <path d="M18 7.3q3 3.7 0 7.4" stroke="#fff" strokeWidth="1" fill="none" />
        </g>
      ) : null}
    </svg>
  );
}

/** What he is, in a few words: "Pace bowler", "Batter · left-hander". */
export const isWhat = (p: Person, bowling: boolean, lefty: boolean) =>
  bowling
    ? p.style
      ? STYLE_WORDS[p.style]
      : ROLE_WORDS[p.role]
    : `${ROLE_WORDS[p.role]}${lefty ? ' · left-hander' : ''}`;

export function PickPlayer({
  title,
  words,
  meeting,
  men,
  bowling,
  chosen,
  count = 1,
  done = 'Close',
  extra,
  onPick,
  onClose,
}: {
  title: string;
  words: string;
  meeting: Meeting;
  men: readonly Man[];
  /** They are chosen to bowl; else to bat. */
  bowling: boolean;
  chosen: readonly number[];
  /** How many at once: the openers are two. */
  count?: number;
  done?: string;
  /** Another way on, under the cards. */
  extra?: { words: string; go: () => void } | null;
  onPick: (ids: number[]) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const [held, setHeld] = useState<number[]>(count > 1 ? [...chosen] : []);
  useEffect(() => {
    box.current?.focus();
  }, []);
  const side = meeting.you;
  const list = meeting.teams.YOU;
  const lean = (id: number): TimedPlayer | undefined =>
    [...list.bat, ...list.bowl, ...(list.subs ?? [])].find((p) => p.id === id);
  const press = (id: number) => {
    if (count === 1) {
      onPick([id]);
      return;
    }
    const now = held.includes(id) ? held.filter((x) => x !== id) : [...held.slice(1 - count), id];
    setHeld(now);
  };
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-label={title}
      data-testid="pick-player"
      className="pointer-events-auto absolute inset-0 z-10 flex flex-col overflow-y-auto bg-night-950/92 outline-none backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="m-auto flex w-full max-w-4xl flex-col gap-4 p-3 sm:p-6">
        <div className="flex items-start gap-3">
          <Shirt side={side} className="size-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-black sm:text-2xl">{title}</h2>
            <p className="text-ink-muted">{words}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="grid size-11 shrink-0 place-items-center rounded-xl bg-night-800 ring-1 ring-night-500"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
          {men.map((m) => {
            const p = meeting.people.get(m.id);
            if (!p) return null;
            const on = (count > 1 ? held : chosen).includes(m.id);
            const place = count > 1 && on ? held.indexOf(m.id) + 1 : null;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={m.why !== undefined}
                  className={`relative flex h-full w-full flex-col gap-2 overflow-hidden rounded-2xl p-3 text-left ring-2 transition ${
                    on
                      ? 'bg-night-700 ring-gold-400'
                      : m.why
                        ? 'bg-night-900 ring-night-700'
                        : 'bg-night-800 ring-night-500 hover:ring-gold-300'
                  }`}
                  onClick={() => press(m.id)}
                >
                  <span className="flex items-center gap-2">
                    <Shirt
                      side={side}
                      className={`size-11 shrink-0 ${m.why ? 'opacity-40 grayscale' : ''}`}
                    />
                    <span className="min-w-0">
                      <span className="block text-base leading-tight font-black break-words">
                        {surname(p.name)}
                        {p.star ? (
                          <span title="Star">
                            {' '}
                            <span aria-hidden="true">⭐</span>
                            <span className="sr-only">(star)</span>
                          </span>
                        ) : null}
                      </span>
                      <span className="block text-xs break-words text-ink-muted">{p.name}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-1 text-xs font-semibold text-gold-300">
                    <Craft p={p} />
                    {isWhat(p, bowling, lean(m.id)?.lefty ?? false)}
                  </span>
                  {bowling && !m.why ? (
                    <span className="text-xs text-ink-muted">
                      {kindsOf(lean(m.id))
                        .filter((k) => k !== 'YORKER')
                        .map((k) => KIND_WORDS[k][0])
                        .join(', ')}
                    </span>
                  ) : null}
                  <span className="mt-auto flex items-baseline justify-between gap-2 border-t border-night-600 pt-2">
                    <span className="text-lg leading-none font-black tabular-nums">{m.figure}</span>
                    <span className="text-right text-xs text-ink-muted">{m.why ?? m.note}</span>
                  </span>
                  {on ? (
                    <span className="absolute top-1.5 left-1.5 rounded-full bg-gold-400 px-2 text-xs font-black text-night-950">
                      {place ?? '✓'}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        <Button
          className="self-center px-8"
          disabled={count > 1 && held.length !== count}
          onClick={() => (count > 1 ? onPick(held) : onClose())}
        >
          {done}
        </Button>
        {extra ? (
          <Button variant="secondary" className="self-center px-8" onClick={extra.go}>
            {extra.words}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
