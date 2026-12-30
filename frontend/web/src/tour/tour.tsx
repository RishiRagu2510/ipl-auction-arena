// A short tour for somebody new (docs/adr/0083): one step at a time from left to right, each with a small
// picture of the screen it is about. Opens once after signing up, and from How to play.
import { Button } from '@arena/ui';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { Preview } from './preview';
import { STEPS, tourOpens, tourSeen } from './steps';

export function TourDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const onward = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const id = useId();
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // Enter goes on: the focus starts, and stays, on Next.
    onward.current?.querySelector('button')?.focus();
  }, []);
  const step = STEPS[at] as (typeof STEPS)[number];
  const last = at === STEPS.length - 1;
  const go = (by: number) => setAt((n) => Math.min(STEPS.length - 1, Math.max(0, n + by)));
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(1);
        if (e.key === 'ArrowLeft') go(-1);
      }}
      className="m-auto w-[min(30rem,calc(100vw-1.5rem))] rounded-2xl bg-night-900 p-4 text-base text-ink ring-1 ring-night-600 backdrop:bg-black/75 sm:p-6"
      data-testid="tour"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold text-ink-muted">
          Step {at + 1} of {STEPS.length}
        </p>
        <Button variant="ghost" className="text-sm" onClick={close}>
          Skip the tour
        </Button>
      </div>
      <div className="mt-2 grid h-56 place-items-center overflow-hidden rounded-xl bg-night-950 p-3 ring-1 ring-night-700">
        <Preview scene={step.scene} />
      </div>
      <div className="min-h-32 pt-4 max-sm:min-h-40" aria-live="polite">
        <h2 id={`${id}-title`} className="text-xl font-bold">
          {step.title}
        </h2>
        <p id={`${id}-text`} className="mt-1 text-sm text-ink-muted">
          {step.text}
        </p>
      </div>
      <div className="mt-3 flex items-center gap-1.5" aria-hidden="true">
        {STEPS.map((s, i) => (
          <span
            key={s.scene}
            className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-gold-400' : 'bg-night-700'}`}
          />
        ))}
      </div>
      <div className="mt-4 flex justify-between gap-2">
        <Button variant="secondary" disabled={at === 0} onClick={() => go(-1)}>
          <ArrowLeft size={16} aria-hidden="true" />
          Back
        </Button>
        <div ref={onward}>
          <Button onClick={() => (last ? close() : go(1))}>
            {last ? 'Let’s play' : 'Next'}
            {last ? null : <ArrowRight size={16} aria-hidden="true" />}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

/** Opens the tour by itself for somebody who has just signed up. */
export function FirstTour({ ready }: { ready: boolean }) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  // Asked again on every page: somebody new may come from a page without it (signing up, the room).
  useEffect(() => setOpen(tourOpens(pathname, ready)), [pathname, ready]);
  return open ? (
    <TourDialog
      onClose={() => {
        tourSeen();
        setOpen(false);
      }}
    />
  ) : null;
}
