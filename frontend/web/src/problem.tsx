// "Report a problem" (docs/adr/0073): a small form over the page, so the room stays open behind it,
// and the page shown when a screen breaks.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button } from '@arena/ui';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useRouteError } from 'react-router';
import { api } from './client';
import { noteError, problemReport } from './problem-info';
import { useMe } from './queries';

export function ReportProblem({ className, label }: { className?: string; label?: string }) {
  const me = useMe();
  const where = useLocation();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'write' | 'sent'>('write');
  const [problem, setProblem] = useState<string | null>(null);
  if (me.data?.state !== 'READY') return null;
  const open = () => {
    setState('write');
    setProblem(null);
    dialog.current?.showModal();
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (message.trim().length < 5) {
      setProblem('Please write a few words about what happened.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await api.reportProblem(
        problemReport(message, {
          pathname: where.pathname,
          userAgent: navigator.userAgent,
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
      setMessage('');
      setState('sent');
    } catch (err) {
      setProblem(
        err instanceof ApiFailure && err.code === 'RATE_LIMITED'
          ? 'You have sent several reports already. Please try again in an hour.'
          : 'It could not be sent. Your words are still here: please try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={className ?? 'underline hover:text-ink'} onClick={open}>
        {label ?? 'Report a problem'}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-title`}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-night-900 p-5 text-base text-ink ring-1 ring-night-600 backdrop:bg-black/70"
        data-testid="problem-dialog"
      >
        <h2 id={`${id}-title`} className="mb-2 text-lg font-bold">
          {state === 'sent' ? 'Thank you' : 'Something went wrong?'}
        </h2>
        {state === 'sent' ? (
          <>
            <p className="mb-4 text-sm text-ink-muted" role="status">
              Your report was sent. The person who runs the game will look at it.
            </p>
            <Button onClick={() => dialog.current?.close()}>Close</Button>
          </>
        ) : (
          <form onSubmit={send} className="flex flex-col gap-3" noValidate>
            <label htmlFor={`${id}-text`} className="text-sm text-ink-muted">
              What happened, and what did you expect?
            </label>
            <textarea
              id={`${id}-text`}
              value={message}
              maxLength={1000}
              rows={4}
              onChange={(e) => {
                setMessage(e.target.value);
                setProblem(null);
              }}
              className="w-full rounded-xl bg-night-950 px-3 py-2 text-ink ring-1 ring-night-500"
            />
            <p className="text-xs text-ink-faint">
              We also send your name, this screen’s address, your browser and its last error. Kept
              for 90 days. Please do not write passwords.
            </p>
            {problem ? <Alert tone="error">{problem}</Alert> : null}
            <div className="flex gap-2">
              <Button type="submit" busy={busy}>
                Send
              </Button>
              <Button variant="secondary" onClick={() => dialog.current?.close()}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

/** Instead of a blank page when a screen breaks: try again, go home, or tell the owner. */
export function BrokenPage() {
  const error = useRouteError();
  useEffect(() => noteError(error), [error]);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-16" role="alert">
      <h1 className="text-2xl font-extrabold">Something went wrong</h1>
      <p className="text-ink-muted">
        This screen stopped working. Your league is safe: it is kept on the server. Loading the page
        again usually fixes it.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => window.location.reload()}>Load the page again</Button>
        <a href="/home" className="font-semibold text-gold-400 underline">
          My leagues
        </a>
        <ReportProblem className="min-h-11 font-semibold text-gold-400 underline" />
      </div>
    </div>
  );
}
