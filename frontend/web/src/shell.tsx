// The page frame: header with the app name and account menu, the unofficial-game notice, and
// guards that send people to sign in or to finish signing up.
import { Button } from '@arena/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Gavel } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { auth } from './client';
import { ReportProblem } from './problem';
import { useMe } from './queries';
import { Guide } from './tour/guide';

export function Shell() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const signOut = async () => {
    await auth.signOut();
    qc.clear();
    navigate('/sign-in');
  };
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-4">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 rounded bg-gold-400 px-3 py-2 text-night-950"
      >
        Skip to content
      </a>
      {/* First on the page, so that the Tab key reaches the tour before what it is about. */}
      <Guide ready={me.data?.state === 'READY'} />
      <header className="flex flex-wrap items-center justify-between gap-y-2 py-3 sm:py-5">
        <Link
          to={me.data ? '/home' : '/sign-in'}
          className="flex items-center gap-2 whitespace-nowrap text-lg font-extrabold tracking-tight"
        >
          <span
            className="grid size-9 place-items-center rounded-xl bg-gold-400 text-night-950"
            aria-hidden="true"
          >
            <Gavel size={20} />
          </span>
          Auction Arena
        </Link>
        {me.data?.state === 'READY' ? (
          <nav
            aria-label="Account"
            className="flex flex-wrap items-center whitespace-nowrap sm:gap-2"
          >
            <Link
              to="/home"
              className="hidden rounded-lg px-3 py-2 text-ink-muted hover:text-ink sm:inline"
            >
              My leagues
            </Link>
            <Link
              to="/settings"
              className="rounded-lg px-2 py-2 text-sm text-ink-muted hover:text-ink sm:px-3 sm:text-base"
            >
              Settings
            </Link>
            {me.data.isAdmin ? (
              <Link
                to="/admin"
                className="rounded-lg px-2 py-2 text-sm text-ink-muted hover:text-ink sm:px-3 sm:text-base"
              >
                Admin
              </Link>
            ) : null}
            <span className="hidden text-sm text-ink-faint sm:inline">{me.data.displayName}</span>
            <Button variant="ghost" className="max-sm:px-2! max-sm:text-sm" onClick={signOut}>
              Sign out
            </Button>
          </nav>
        ) : null}
      </header>
      <main id="main" className="flex-1 pb-10">
        <Outlet />
      </main>
      <footer className="border-t border-night-700 py-5 text-xs text-ink-faint">
        <p>
          Unofficial fan game, not connected with the IPL, the BCCI or any team. Virtual money only.
          For adults (18+).{' '}
          <Link className="underline hover:text-ink" to="/how-to-play">
            How to play
          </Link>{' '}
          ·{' '}
          <Link className="underline hover:text-ink" to="/terms">
            Terms
          </Link>{' '}
          ·{' '}
          <Link className="underline hover:text-ink" to="/privacy">
            Privacy
          </Link>
        </p>
        <p className="mt-2">
          <ReportProblem />
        </p>
      </footer>
    </div>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <p role="status" className="py-10 text-center text-ink-muted">
      {label}…
    </p>
  );
}

/** Signed in, and signed up (18+ confirmed, terms accepted), or sent where they need to go. */
export function RequirePlayer({ children }: { children?: ReactNode }) {
  const me = useMe();
  const where = useLocation();
  if (me.isPending) return <Loading />;
  if (!me.data)
    return (
      <Navigate to={`/sign-in?next=${encodeURIComponent(where.pathname + where.search)}`} replace />
    );
  if (me.data.state === 'NEEDS_PROFILE')
    return (
      <Navigate to={`/welcome?next=${encodeURIComponent(where.pathname + where.search)}`} replace />
    );
  // The terms or privacy policy changed: accept the new ones before playing (P3-05).
  if (me.data.state === 'NEEDS_TERMS')
    return (
      <Navigate
        to={`/updated-terms?next=${encodeURIComponent(where.pathname + where.search)}`}
        replace
      />
    );
  return children ?? <Outlet />;
}

export function Home() {
  const me = useMe();
  if (me.isPending) return <Loading />;
  return <Navigate to={me.data ? '/home' : '/sign-in'} replace />;
}

export function Title({
  children,
  sub,
  compact = false,
}: {
  children: ReactNode;
  sub?: ReactNode;
  /** The live room: less of a phone's screen for the name. */
  compact?: boolean;
}) {
  return (
    <div className={compact ? 'sm:mb-6' : 'mb-6'}>
      <h1
        className={`font-extrabold tracking-tight text-ink ${compact ? 'text-xl sm:text-3xl' : 'text-3xl'}`}
      >
        {children}
      </h1>
      {sub ? <p className="mt-1 text-ink-muted">{sub}</p> : null}
    </div>
  );
}
