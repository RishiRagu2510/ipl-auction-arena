// Settings (P2-07; docs/adr/0035): usage analytics on or off. Opt-in: off until the person turns it
// on. Turning it off deletes the events already stored for them (owner decision, 19 Dec 2026).
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { api } from '../client';
import { useMe } from '../queries';
import { Loading, Title } from '../shell';

export function SettingsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (me.isPending) return <Loading />;
  if (!me.data) return <Navigate to="/sign-in" replace />;
  const on = me.data.analyticsConsent;

  const change = async (consent: boolean) => {
    setBusy(true);
    setNote(null);
    try {
      await api.setAnalyticsConsent(consent);
      await qc.invalidateQueries({ queryKey: ['me'] });
      setNote({
        tone: 'ok',
        text: consent
          ? 'Thank you. Usage events are now shared.'
          : 'Usage events are off, and the ones we had for you are deleted.',
      });
    } catch (e) {
      setNote({
        tone: 'error',
        text: e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <Title>Settings</Title>
      <Card>
        <h2 className="mb-2 text-lg font-bold">Usage analytics</h2>
        <p className="mb-2 text-sm text-ink-muted">
          If you say yes, we store events such as "league joined" or "auction started" under a code
          instead of your name, to see how the game is used. Never your IP address, chats or
          passwords. Events are kept for 12 months and never shared or used for advertising. See the{' '}
          <Link to="/privacy" className="text-gold-400 underline">
            privacy policy
          </Link>
          .
        </p>
        <p className="mb-3 font-semibold" data-testid="analytics-state" role="status">
          {on
            ? 'On: you share usage events.'
            : 'Off: nothing is recorded about how you use the game.'}
        </p>
        {on ? (
          <Button variant="secondary" busy={busy} onClick={() => change(false)}>
            Turn off and delete my usage events
          </Button>
        ) : (
          <Button busy={busy} onClick={() => change(true)}>
            Turn on
          </Button>
        )}
        {note ? (
          <div className="mt-3">
            <Alert tone={note.tone === 'ok' ? 'success' : 'error'}>{note.text}</Alert>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
