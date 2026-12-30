// Finish signing up (P1-03, P1-11): a display name, the 18+ confirmation and the current terms.
// The server decides: without the 18+ box or with an old terms version it refuses.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, Checkbox, TextField } from '@arena/ui';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { api } from '../client';
import { useConfig, useMe } from '../queries';
import { Loading, Title } from '../shell';
import { startGuide } from '../tour/guide-steps';

export function WelcomePage() {
  const me = useMe();
  const config = useConfig();
  const [params] = useSearchParams();
  const next = params.get('next')?.startsWith('/') ? (params.get('next') as string) : '/home';
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [adult, setAdult] = useState(false);
  const [terms, setTerms] = useState(false);
  // Usage analytics: opt-in, so the box starts unticked (README; P2-07).
  const [usage, setUsage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me.isPending || config.isPending) return <Loading />;
  if (!me.data) return <Navigate to="/sign-in" replace />;
  if (me.data.state === 'READY') return <Navigate to={next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!terms) {
      setError('Please read and accept the terms of use.');
      return;
    }
    setBusy(true);
    try {
      await api.completeProfile({
        displayName: name.trim(),
        ageConfirmed: adult,
        termsVersion: config.data?.termsVersion ?? '',
        privacyVersion: me.data?.privacyVersion ?? '',
        analyticsConsent: usage,
      });
      startGuide();
      await qc.invalidateQueries({ queryKey: ['me'] });
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md pt-6">
      <Title sub={`Signed in as ${me.data.email ?? 'you'}. One more step.`}>Welcome</Title>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <TextField
            label="Your name in leagues"
            hint="Other members see this name."
            required
            maxLength={60}
            autoComplete="nickname"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Checkbox
            label="I am 18 or older."
            checked={adult}
            onChange={(e) => setAdult(e.target.checked)}
          />
          <Checkbox
            checked={terms}
            onChange={(e) => setTerms(e.target.checked)}
            label={
              <>
                I accept the{' '}
                <Link to="/terms" target="_blank" className="text-gold-400 underline">
                  terms of use
                </Link>{' '}
                (version {config.data?.termsVersion}) and have read the{' '}
                <Link to="/privacy" target="_blank" className="text-gold-400 underline">
                  privacy policy
                </Link>
                .
              </>
            }
          />
          <Checkbox
            checked={usage}
            onChange={(e) => setUsage(e.target.checked)}
            data-testid="analytics-consent"
            label={
              <>
                Optional: help improve the game by sharing usage events, such as "league joined",
                under a code instead of your name. Never your IP address, chats or passwords. Kept
                12 months. You can change this any time in{' '}
                <span className="font-semibold">Settings</span>.
              </>
            }
          />
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Button type="submit" busy={busy}>
            Start playing
          </Button>
        </form>
      </Card>
    </div>
  );
}
