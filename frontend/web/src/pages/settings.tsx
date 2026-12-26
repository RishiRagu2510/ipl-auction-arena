// Settings (P2-07; docs/adr/0035): usage analytics on or off. Opt-in: off until the person turns it
// on. Turning it off deletes the events already stored for them (owner decision, 19 Dec 2026).
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, Checkbox, TextField } from '@arena/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { api } from '../client';
import { usePushDevice } from '../notify';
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
      <YourName current={me.data.displayName ?? ''} />
      <Reminders
        email={me.data.notifications.emailReminders}
        push={me.data.notifications.pushReminders}
      />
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

/**
 * Session reminders (P3-03; docs/adr/0039): email 24 hours and 15 minutes before, push 15 minutes
 * before on browsers where the person allowed notifications. Both on by default; either can be
 * switched off. On iPhone, push works only in the installed app.
 */
/** Your name in leagues, changeable after signing up (owner request, 20 December 2026). */
function YourName({ current }: { current: string }) {
  const qc = useQueryClient();
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = name.trim();
    if (!next) return setNote({ tone: 'error', text: 'Please enter a name.' });
    if (next === current) return setNote({ tone: 'ok', text: 'That is already your name.' });
    setBusy(true);
    setNote(null);
    try {
      await api.rename({ displayName: next });
      await qc.invalidateQueries({ queryKey: ['me'] });
      setNote({ tone: 'ok', text: `Saved. Your leagues now show you as ${next}.` });
    } catch (err) {
      setNote({
        tone: 'error',
        text: err instanceof ApiFailure ? err.message : 'Something went wrong. Please try again.',
      });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <h2 className="mb-2 text-lg font-bold">Your name</h2>
      <form onSubmit={save} className="flex flex-col gap-3" data-testid="your-name">
        <TextField
          label="Your name in leagues"
          hint="Other members see this name in rooms, chat and league history."
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          autoComplete="nickname"
        />
        {note ? (
          note.tone === 'ok' ? (
            <p role="status" className="text-sm text-good">
              {note.text}
            </p>
          ) : (
            <Alert tone="error">{note.text}</Alert>
          )
        ) : null}
        <div>
          <Button type="submit" disabled={busy}>
            Save name
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Reminders(saved: { email: boolean; push: boolean }) {
  const qc = useQueryClient();
  // Shown at once; put back if the server refuses.
  const [email, setEmail] = useState(saved.email);
  const [push, setPush] = useState(saved.push);
  const { key, supported, device, problem: devicePush, turnOn, turnOff } = usePushDevice();
  const [problem, setProblem] = useState<string | null>(null);

  const save = async (b: { emailReminders?: boolean; pushReminders?: boolean }) => {
    setProblem(null);
    if (b.emailReminders !== undefined) setEmail(b.emailReminders);
    if (b.pushReminders !== undefined) setPush(b.pushReminders);
    try {
      const now = await api.setNotifications(b);
      setEmail(now.emailReminders);
      setPush(now.pushReminders);
      await qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      setEmail(saved.email);
      setPush(saved.push);
      setProblem(e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
    }
  };

  return (
    <Card>
      <h2 className="mb-2 text-lg font-bold">Reminders and alerts</h2>
      <p className="mb-3 text-sm text-ink-muted">They never contain the room password.</p>
      <div className="flex flex-col gap-3" data-testid="reminder-switches">
        <Checkbox
          label="Email me 24 hours and 15 minutes before a session"
          checked={email}
          onChange={(e) => save({ emailReminders: e.target.checked })}
        />
        <Checkbox
          label="Notify me 15 minutes before a session, and when it is my turn: the auction or retention starts, my match is ready, or a friend asks for a quick match"
          checked={push}
          onChange={(e) => save({ pushReminders: e.target.checked })}
        />
      </div>
      {push && key && supported ? (
        <div className="mt-3 text-sm">
          {device === 'on' ? (
            <p className="flex flex-wrap items-center gap-2">
              Notifications are on for this browser.
              <Button variant="ghost" onClick={turnOff}>
                Turn off here
              </Button>
            </p>
          ) : device === 'blocked' ? (
            <p className="text-ink-muted">
              This browser blocks notifications from this site. Allow them in the browser’s site
              settings to get them here.
            </p>
          ) : device === 'off' ? (
            <Button variant="secondary" onClick={turnOn}>
              Allow notifications on this browser
            </Button>
          ) : null}
        </div>
      ) : push && key && !supported ? (
        <p className="mt-3 text-sm text-ink-muted">
          This browser cannot show notifications. On iPhone, add the app to your home screen first.
        </p>
      ) : null}
      {problem || devicePush ? (
        <div className="mt-3">
          <Alert tone="error">{problem ?? devicePush}</Alert>
        </div>
      ) : null}
    </Card>
  );
}
