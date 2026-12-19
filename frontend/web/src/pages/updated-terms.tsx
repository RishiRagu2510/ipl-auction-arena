// The terms or the privacy policy changed (P3-05; docs/adr/0040): a signed-up person accepts the
// new versions before they play again. Each document's "What changed" section is shown if it has
// one. The server refuses anything else (TERMS_NOT_ACCEPTED) until they do.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, Checkbox } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { api } from '../client';
import { useMe } from '../queries';
import { Loading, Title } from '../shell';

export function UpdatedTermsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next')?.startsWith('/') ? (params.get('next') as string) : '/home';
  const terms = useQuery({ queryKey: ['legal', 'terms'], queryFn: () => api.legal('terms') });
  const privacy = useQuery({ queryKey: ['legal', 'privacy'], queryFn: () => api.legal('privacy') });
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (me.isPending || terms.isPending || privacy.isPending) return <Loading />;
  if (!me.data) return <Navigate to="/sign-in" replace />;
  if (me.data.state === 'NEEDS_PROFILE') return <Navigate to="/welcome" replace />;
  if (me.data.state === 'READY') return <Navigate to={next} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok) {
      setError('Please read and accept the updated terms to keep playing.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.acceptTerms({
        termsVersion: me.data?.termsVersion ?? '',
        privacyVersion: me.data?.privacyVersion ?? '',
      });
      await qc.invalidateQueries({ queryKey: ['me'] });
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const changes = [
    { name: 'Terms of use', doc: terms.data },
    { name: 'Privacy policy', doc: privacy.data },
  ].filter((c) => c.doc?.changes);
  return (
    <div className="mx-auto max-w-md pt-6">
      <Title sub="Please read them before you play again.">The terms have changed</Title>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-5" data-testid="updated-terms">
          {changes.length ? (
            changes.map((c) => (
              <div key={c.name}>
                <h2 className="font-semibold">{c.name}: what changed</h2>
                <p className="whitespace-pre-line text-sm text-ink-muted">{c.doc?.changes}</p>
              </div>
            ))
          ) : (
            <p className="text-sm text-ink-muted">
              The terms of use or the privacy policy have a new version.
            </p>
          )}
          <Checkbox
            checked={ok}
            onChange={(e) => setOk(e.target.checked)}
            label={
              <>
                I accept the{' '}
                <Link to="/terms" target="_blank" className="text-gold-400 underline">
                  terms of use
                </Link>{' '}
                (version {me.data.termsVersion}) and have read the{' '}
                <Link to="/privacy" target="_blank" className="text-gold-400 underline">
                  privacy policy
                </Link>{' '}
                (version {me.data.privacyVersion}).
              </>
            }
          />
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Button type="submit" busy={busy}>
            Accept and continue
          </Button>
        </form>
      </Card>
    </div>
  );
}
