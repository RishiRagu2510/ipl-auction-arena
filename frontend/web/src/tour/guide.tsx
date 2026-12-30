// The pointer tour (docs/adr/0084): lights up a real button and says what it is for, then the next one. The
// page stays usable all the time: nothing is blocked, and the box never covers the Bid button.
import { Button } from '@arena/ui';
import { useEffect, useRef, useState } from 'react';
import {
  GUIDE_EVENT,
  type GuideScreen,
  type GuideStep,
  guideSeen,
  place,
  screenFor,
  screenSeen,
  stopGuide,
} from './guide-steps';

/** The elements with this name that are on show (on a phone, others than on a computer). */
const all = (at: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-guide="${at}"]`)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
const find = (at: string): HTMLElement | null => all(at)[0] ?? null;
const boxes = (names: string[], except: string) =>
  names
    .filter((x) => x !== except)
    .flatMap(all)
    .map((el) => el.getBoundingClientRect());
/** Something opened over the page: the tour waits. */
const covered = () => document.querySelector('dialog[open], [aria-modal="true"]') !== null;

interface Showing {
  screen: GuideScreen;
  steps: GuideStep[];
  at: number;
}

export function Guide({ ready }: { ready: boolean }) {
  const [on, setOn] = useState(false);
  const [showing, setShowing] = useState<Showing | null>(null);
  useEffect(() => {
    const read = () => setOn(ready && guideSeen() !== null);
    read();
    window.addEventListener(GUIDE_EVENT, read);
    return () => window.removeEventListener(GUIDE_EVENT, read);
  }, [ready]);
  // Looks at the page twice a second: which part of the tour belongs here?
  useEffect(() => {
    if (!on) return setShowing(null);
    let found: string | null = null;
    let missing = 0;
    const look = () =>
      setShowing((now) => {
        const next = screenFor(guideSeen(), (at) => find(at) !== null);
        if (now) {
          const step = now.steps[now.at];
          missing = step && !find(step.at) ? missing + 1 : 0;
          // It may be away for a moment only (between two players).
          if (missing < 3) return now;
          missing = 0;
          // Pressed, so gone: what comes after it here, or another part of the tour.
          const later = now.steps.findIndex((s, i) => i > now.at && find(s.at));
          if (next?.id === now.screen.id && later > 0) return { ...now, at: later };
          if (!next || next.id === now.screen.id) return now;
          setTimeout(() => screenSeen(now.screen.id));
          return null;
        }
        // The page may still be filling in: the second look counts its buttons.
        const settled = next !== null && found === next.id;
        found = next?.id ?? null;
        return settled && !covered()
          ? { screen: next, steps: next.steps.filter((s) => find(s.at)), at: 0 }
          : null;
      });
    const t = setInterval(look, 500);
    return () => clearInterval(t);
  }, [on]);
  if (!showing) return null;
  const { screen, steps, at } = showing;
  const step = steps[at];
  if (!step) return null;
  const last = at === steps.length - 1;
  return (
    <Pointer
      key={`${screen.id}-${step.at}`}
      step={step}
      live={screen.live ?? false}
      count={steps.length > 1 ? `${at + 1} of ${steps.length}` : null}
      last={last}
      onBack={at ? () => setShowing({ ...showing, at: at - 1 }) : null}
      onNext={() => {
        if (!last) return setShowing({ ...showing, at: at + 1 });
        setShowing(null);
        screenSeen(screen.id);
      }}
    />
  );
}

function Pointer({
  step,
  live,
  count,
  last,
  onBack,
  onNext,
}: {
  step: GuideStep;
  live: boolean;
  count: string | null;
  last: boolean;
  onBack: (() => void) | null;
  onNext: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  // Follows the real element as the page scrolls and changes; straight to the style, not through React.
  useEffect(() => {
    const el = find(step.at);
    const r = el?.getBoundingClientRect();
    if (el && r && (r.top < 80 || r.bottom > window.innerHeight - 80))
      el.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? 'start' : 'center' });
    const follow = () => {
      const [b, o] = [box.current, ring.current];
      if (!b || !o) return;
      const t = find(step.at)?.getBoundingClientRect();
      const show = Boolean(t) && !covered();
      b.style.visibility = show ? 'visible' : 'hidden';
      o.style.visibility = b.style.visibility;
      if (!t || !show) return;
      const p = place(
        t,
        { width: b.offsetWidth, height: b.offsetHeight },
        { width: document.documentElement.clientWidth, height: window.innerHeight },
        boxes(['bid', 'bid-bar', 'picks'], step.at),
        boxes(['lot', 'create-go'], step.at),
      );
      b.style.left = `${p.left}px`;
      b.style.top = `${p.top}px`;
      o.style.left = `${t.left - 6}px`;
      o.style.top = `${t.top - 6}px`;
      o.style.width = `${t.width + 12}px`;
      o.style.height = `${t.height + 12}px`;
    };
    follow();
    const every = setInterval(follow, 150);
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
    return () => {
      clearInterval(every);
      window.removeEventListener('scroll', follow);
      window.removeEventListener('resize', follow);
    };
  }, [step.at]);
  return (
    <>
      <div
        ref={ring}
        aria-hidden="true"
        // The shadow darkens everything else; presses go through to the page.
        className={`pointer-events-none fixed z-40 rounded-2xl outline-3 outline-gold-400 ${live ? '' : 'shadow-[0_0_0_200vmax_rgb(0_0_0/0.6)]'}`}
        style={{ visibility: 'hidden' }}
      />
      <aside
        ref={box}
        aria-label="Tour"
        aria-live="polite"
        className="fixed z-50 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl bg-night-800 p-4 text-ink shadow-2xl shadow-black/60 ring-1 ring-gold-400/60"
        style={{ visibility: 'hidden' }}
        data-testid="guide"
      >
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-base font-bold">{step.title}</span>
          {count ? <span className="shrink-0 text-xs text-ink-muted">{count}</span> : null}
        </p>
        <p className="mt-1 text-sm text-ink-muted">{step.text}</p>
        <div className="mt-3 flex items-center gap-2">
          <Button variant="ghost" className="mr-auto px-2! text-sm" onClick={stopGuide}>
            Skip the tour
          </Button>
          {onBack ? (
            <Button variant="secondary" className="text-sm" onClick={onBack}>
              Back
            </Button>
          ) : null}
          <Button className="text-sm" onClick={onNext}>
            {last ? 'Got it' : 'Next'}
          </Button>
        </div>
      </aside>
    </>
  );
}
