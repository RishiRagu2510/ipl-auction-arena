// Scheduled sessions on the league page (P3-03; docs/adr/0039): the creator picks a time (in their
// own time zone) and a short note; everyone sees upcoming sessions in theirs. Members get reminders
// by email 24 hours and 15 minutes before, and by push 15 minutes before if they allowed it.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, TextField } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../client';
import { localInputValue, sessionWhen, startsAtFrom } from './time';

export function SessionsCard({ leagueId, isCreator }: { leagueId: string; isCreator: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['sessions', leagueId], queryFn: () => api.sessions(leagueId) });
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['sessions', leagueId] });
      return true;
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const schedule = async (e: FormEvent) => {
    e.preventDefault();
    const startsAt = startsAtFrom(when);
    if (startsAt === null) {
      setProblem('Pick a date and time.');
      return;
    }
    const ok = await run(() =>
      api.scheduleSession(leagueId, { startsAt, ...(note.trim() ? { note: note.trim() } : {}) }),
    );
    if (ok) {
      setWhen('');
      setNote('');
    }
  };
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Card>
      <h2 className="mb-1 text-lg font-bold">Sessions</h2>
      <p className="mb-3 text-sm text-ink-muted">
        Times are in your time zone ({zone}). Members get email reminders 24 hours and 15 minutes
        before, and a phone or browser notification 15 minutes before if they allowed it (
        <Link to="/settings" className="text-gold-400 underline">
          Settings
        </Link>
        ).
      </p>
      {q.isPending ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : q.data?.sessions.length ? (
        <ul className="mb-4 flex flex-col gap-2" data-testid="sessions">
          {q.data.sessions.map((s) => (
            <li
              key={s.sessionId}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-night-800 px-3 py-2"
            >
              <span>
                <span className="font-semibold">{sessionWhen(s.startsAt)}</span>
                {s.note ? <span className="block text-sm text-ink-muted">{s.note}</span> : null}
              </span>
              {isCreator ? (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => run(() => api.cancelSession(leagueId, s.sessionId))}
                >
                  Cancel session
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-4 text-sm text-ink-muted">No sessions scheduled.</p>
      )}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {isCreator ? (
        <form
          onSubmit={schedule}
          className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-[auto_1fr_auto] sm:items-end"
        >
          <TextField
            label="Date and time"
            type="datetime-local"
            min={localInputValue(Date.now() + 2 * 60_000)}
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            required
          />
          <TextField
            label="Note (optional)"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            hint="Shown in reminders. Never put the room password here."
          />
          <Button type="submit" busy={busy}>
            Schedule
          </Button>
        </form>
      ) : null}
    </Card>
  );
}
