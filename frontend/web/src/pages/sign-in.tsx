// Sign in (P1-11): an emailed 6-digit code, or Google when the server has a Google client.
import { Alert, Button, Card, TextField } from '@arena/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Gavel, Trophy, Wallet } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { auth } from '../client';
import { useConfig, useMe } from '../queries';
import { Loading, Title } from '../shell';

export function SignInPage() {
  const me = useMe();
  const config = useConfig();
  const [params] = useSearchParams();
  const next = params.get('next')?.startsWith('/') ? (params.get('next') as string) : '/home';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (me.isPending) return <Loading />;
  if (me.data)
    return (
      <Navigate
        to={me.data.state === 'READY' ? next : `/welcome?next=${encodeURIComponent(next)}`}
        replace
      />
    );

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.sendCode(email.trim());
      setStep('code');
      setNotice(`We sent a 6-digit code to ${email.trim()}. It works for 5 minutes.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.verifyCode(email.trim(), code.trim());
      await qc.invalidateQueries({ queryKey: ['me'] });
      navigate(next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const google = async () => {
    setBusy(true);
    setError(null);
    try {
      window.location.assign(await auth.googleUrl(`${window.location.origin}${next}`));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md pt-6">
      <div className="mb-6 text-center">
        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Sign in</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Run a franchise, bid live with friends, play the season. Virtual money only.
        </p>
      </div>
      {config.isError ? (
        <div className="mb-4">
          <Alert tone="error">
            The game server is not reachable right now. If you run it yourself, check that `pnpm
            dev` and Docker are running.
          </Alert>
        </div>
      ) : null}
      <Card>
        {step === 'email' ? (
          <form onSubmit={send} className="flex flex-col gap-3">
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              hint="We'll send a one-time 6-digit code — no password needed"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Button type="submit" busy={busy}>
              Email me a code
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="flex flex-col gap-4">
            {notice ? <Alert>{notice}</Alert> : null}
            <TextField
              label="6-digit code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              hint={
                import.meta.env.DEV
                  ? 'In development the code is printed in the terminal running the server.'
                  : undefined
              }
            />
            <Button type="submit" busy={busy}>
              Sign in
            </Button>
            <div className="flex justify-between">
              <Button variant="ghost" onClick={() => setStep('email')}>
                Use another email
              </Button>
              <Button variant="ghost" onClick={() => send()} disabled={busy}>
                Send a new code
              </Button>
            </div>
          </form>
        )}
        {error ? (
          <div className="mt-4">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}
        {config.data?.googleEnabled ? (
          <>
            <div className="my-5 flex items-center gap-3 text-xs text-ink-faint" aria-hidden="true">
              <span className="h-px flex-1 bg-night-700" /> or{' '}
              <span className="h-px flex-1 bg-night-700" />
            </div>
            <Button variant="secondary" className="w-full" onClick={google} disabled={busy}>
              Continue with Google
            </Button>
          </>
        ) : null}
      </Card>
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-night-900/80 p-3.5 ring-1 ring-night-700">
          <div className="mb-1 flex items-center gap-2 text-sm font-bold text-ink">
            <Gavel size={15} className="text-gold-400" aria-hidden="true" />
            Live Bidding
          </div>
          <p className="text-xs text-ink-muted">
            Real-time 10s shot clock with instant outbid alerts.
          </p>
        </div>
        <div className="rounded-xl bg-night-900/80 p-3.5 ring-1 ring-night-700">
          <div className="mb-1 flex items-center gap-2 text-sm font-bold text-ink">
            <Wallet size={15} className="text-gold-400" aria-hidden="true" />
            ₹120 Cr Purse
          </div>
          <p className="text-xs text-ink-muted">
            Manage virtual squad budgets across 10 franchises.
          </p>
        </div>
        <div className="rounded-xl bg-night-900/80 p-3.5 ring-1 ring-night-700">
          <div className="mb-1 flex items-center gap-2 text-sm font-bold text-ink">
            <Trophy size={15} className="text-gold-400" aria-hidden="true" />
            Full Season
          </div>
          <p className="text-xs text-ink-muted">
            Play over-by-over or simulate the entire tournament.
          </p>
        </div>
      </div>
    </div>
  );
}
