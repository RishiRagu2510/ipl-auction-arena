// Quick reactions in the room (docs/adr/0071): four buttons, and everyone's reactions floating
// beside them for a moment.
import type { Reaction } from '@arena/contracts';
import { useEffect, useRef, useState } from 'react';
import type { ChatFeed } from './panel';
import { addReaction, EMOJI, type Floating, REACTIONS, SHOW_MS } from './reaction-state';

export function Reactions({
  feed,
  live,
  ageOf,
  teamName,
  onReact,
}: {
  feed: ChatFeed;
  live: boolean;
  /** Milliseconds since a server time, by the room's clock. */
  ageOf: (at: number) => number;
  teamName: (franchiseId: number) => string;
  onReact: (reaction: Reaction) => void;
}) {
  const [shown, setShown] = useState<Floating[]>([]);
  const [resting, setResting] = useState(false);
  const age = useRef(ageOf);
  age.current = ageOf;
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const stop = feed.listen((e) => {
      if (e.type !== 'reaction') return;
      setShown((s) => addReaction(s, e, age.current(e.at)));
      const t = setTimeout(() => {
        timers.delete(t);
        setShown((s) => s.filter((x) => x.seq !== e.seq));
      }, SHOW_MS);
      timers.add(t);
    });
    return () => {
      stop();
      for (const t of timers) clearTimeout(t);
    };
  }, [feed]);
  // One a second, as the server allows.
  useEffect(() => {
    if (!resting) return;
    const t = setTimeout(() => setResting(false), 1000);
    return () => clearTimeout(t);
  }, [resting]);
  return (
    <div className="relative">
      <fieldset className="flex gap-1" data-testid="reactions">
        <legend className="sr-only">React</legend>
        {REACTIONS.map((r) => (
          <button
            key={r}
            type="button"
            aria-label={EMOJI[r].label}
            disabled={!live || resting}
            onClick={() => {
              setResting(true);
              onReact(r);
            }}
            className="size-11 rounded-xl text-xl hover:bg-night-800 disabled:opacity-50"
          >
            {EMOJI[r].emoji}
          </button>
        ))}
      </fieldset>
      <ul
        className="pointer-events-none absolute right-0 top-full z-30 flex flex-col items-end gap-1 pt-1"
        data-testid="reactions-shown"
        aria-hidden="true"
      >
        {shown.map((x) => (
          <li
            key={x.seq}
            className="reaction-float whitespace-nowrap rounded-full bg-night-800 px-3 py-1 text-sm font-semibold text-ink shadow-lg ring-1 ring-night-600"
          >
            <span className="mr-1 text-lg">{EMOJI[x.reaction].emoji}</span>
            {teamName(x.franchiseId)}
          </li>
        ))}
      </ul>
    </div>
  );
}
