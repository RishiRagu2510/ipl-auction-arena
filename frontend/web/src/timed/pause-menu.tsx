// The match stands still (docs/adr/0112): go on, bring on the Impact Player, look at the scorecard, or leave.
import { Button } from '@arena/ui';
import { useEffect, useRef, useState } from 'react';

export function PauseMenu({
  words,
  until,
  impact,
  onResume,
  onImpact,
  onSheet,
  onExit,
}: {
  words: string;
  /** When it goes on by itself; null: nobody waits. */
  until: number | null;
  /** Null: there is none in this match. Else why he may not come on now; '': he may. */
  impact: string | null;
  onResume: () => void;
  onImpact: () => void;
  onSheet: (() => void) | null;
  onExit: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    box.current?.focus();
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = until === null ? null : Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <section
      ref={box}
      tabIndex={-1}
      aria-label="Match paused"
      data-testid="pause-menu"
      className="absolute inset-0 z-10 grid place-items-center overflow-y-auto bg-night-950/80 p-4 outline-none backdrop-blur-sm"
    >
      <div className="flex w-full max-w-xs flex-col gap-2 rounded-2xl bg-night-900 p-5 text-center ring-1 ring-night-500">
        <h2 className="text-2xl font-black">Paused</h2>
        <p className="mb-2 text-ink-muted">
          {words}
          {left === null ? null : (
            <span className="block tabular-nums">
              Goes on by itself in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
            </span>
          )}
        </p>
        <Button onClick={onResume}>Resume</Button>
        {impact === null ? null : (
          <>
            <Button variant="secondary" disabled={impact !== ''} onClick={onImpact}>
              Impact Player
            </Button>
            {impact ? <p className="text-xs text-ink-muted">{impact}</p> : null}
          </>
        )}
        {onSheet ? (
          <Button variant="secondary" onClick={onSheet}>
            Scorecard
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onExit}>
          Leave the match
        </Button>
      </div>
    </section>
  );
}
