// A league's lobby (P1-11): the room code to share, who runs each franchise, entering the room,
// and the creator's tools (new password, new room code, remove a member). Leaving hands the
// franchise to a bot.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, FranchiseBadge, TextField } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, DoorOpen, History } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, PHASE_WORDS } from '../client';
import { SettingsCard } from '../league/settings';
import { AlertsOffer } from '../notify';
import { useFranchises } from '../queries';
import { SessionsCard } from '../sessions/card';
import { Loading, Title } from '../shell';

export function LeaguePage() {
  const { leagueId = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const league = useQuery({
    queryKey: ['league', leagueId],
    queryFn: () => api.league(leagueId),
    refetchInterval: 2000,
  });
  const teams = useFranchises();
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const prevOwners = useRef<Map<number, string> | null>(null);
  useEffect(() => {
    const list = league.data?.franchises;
    if (!list) return;
    const next = new Map<number, string>();
    for (const f of list) if (f.owner) next.set(f.franchiseId, f.owner.displayName);
    if (prevOwners.current) {
      for (const [id, name] of next) {
        if (!prevOwners.current.has(id)) {
          const team = teams.data?.find((t) => t.franchiseId === id)?.name ?? '';
          setMessage({ tone: 'success', text: `${name} joined${team ? ` (${team})` : ''}.` });
        }
      }
      for (const [id, name] of prevOwners.current) {
        if (!next.has(id)) {
          setMessage({ tone: 'success', text: `${name} left the league.` });
        }
      }
    }
    prevOwners.current = next;
  }, [league.data?.franchises, teams.data]);

  if (league.isPending) return <Loading />;
  if (league.error || !league.data) {
    return (
      <Alert tone="error">
        {league.error instanceof ApiFailure
          ? league.error.message
          : 'This league could not be loaded.'}
      </Alert>
    );
  }
  const l = league.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ['league', leagueId] });
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMessage(null);
    try {
      await fn();
      setMessage({ tone: 'success', text: ok });
      await refresh();
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof ApiFailure ? err.message : 'Something went wrong.',
      });
    } finally {
      setConfirm(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Title
        sub={`Season ${l.seasonNo} · ${PHASE_WORDS[l.phase] ?? l.phase} · ${l.bidTimerSeconds} s bid timer`}
      >
        {l.name}
      </Title>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[1fr_2fr]">
        <Card>
          <h2 className="text-sm font-medium text-ink-muted">Room code</h2>
          <p
            className="my-3 rounded-xl bg-night-950/80 py-2.5 text-center font-mono text-2xl font-bold tracking-[0.2em] text-gold-400 ring-1 ring-night-700"
            data-testid="room-code"
          >
            {l.roomCode}
          </p>
          <p className="mb-4 text-sm text-ink-muted">
            Friends join with this code and the room password. It works every season.
          </p>
          <div className="flex flex-col gap-2">
            <Link
              to={`/league/${leagueId}/room`}
              data-guide="enter"
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gold-400 px-4 py-2 font-semibold text-night-950 hover:bg-gold-300"
            >
              <DoorOpen size={18} aria-hidden="true" /> Enter the room
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(l.roomCode)
                    .then(() => setMessage({ tone: 'success', text: 'Room code copied.' }))
                }
              >
                <Copy size={16} aria-hidden="true" /> Copy
              </Button>
              <Button
                variant="secondary"
                data-guide="invite"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(`${window.location.origin}/home?join=${l.roomCode}`)
                    .then(() => setMessage({ tone: 'success', text: 'Invite link copied.' }))
                }
              >
                <Copy size={16} aria-hidden="true" /> Copy link
              </Button>
              <Link
                to={`/league/${leagueId}/history`}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-gold-400 ring-1 ring-gold-400/60 hover:bg-gold-400/10"
              >
                <History size={16} aria-hidden="true" /> History
              </Link>
            </div>
          </div>
        </Card>
        <Card data-guide="teams">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Franchises</h2>
            <span className="rounded-full bg-night-800 px-2.5 py-0.5 text-xs font-medium text-ink-muted ring-1 ring-night-700">
              {l.franchises.filter((f) => f.owner !== null).length}/10 owners
            </span>
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {l.franchises.map((f) => {
              const t = teams.data?.find((x) => x.franchiseId === f.franchiseId);
              return (
                <li
                  key={f.franchiseId}
                  className={`flex items-center gap-2.5 rounded-xl px-3 py-2 ring-1 ${
                    f.isYou ? 'bg-gold-400/10 ring-gold-400/50' : 'bg-night-800/70 ring-night-700'
                  }`}
                >
                  {t ? (
                    <FranchiseBadge
                      shortCode={t.shortCode}
                      name={t.name}
                      colour={t.primaryColour}
                      size="sm"
                    />
                  ) : null}
                  <span className="flex-1 truncate text-sm text-ink-muted">{t?.name}</span>
                  <span className="text-sm">
                    {f.owner ? f.owner.displayName : <span className="text-ink-faint">Bot</span>}
                    {f.isYou ? (
                      <span className="ml-2 rounded bg-gold-400/20 px-1.5 py-0.5 text-xs text-gold-300">
                        You
                      </span>
                    ) : null}
                  </span>
                  {!f.owner && l.phase === 'SETUP' ? (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        act(
                          () => api.switchFranchise(leagueId, f.franchiseId),
                          `Switched to ${t?.name ?? `Franchise ${f.franchiseId}`}.`,
                        )
                      }
                    >
                      Switch
                    </Button>
                  ) : null}
                  {l.isCreator && f.owner && !f.isYou ? (
                    confirm === `remove-${f.owner.userId}` ? (
                      <span className="flex gap-1">
                        <Button
                          variant="danger"
                          onClick={() =>
                            act(
                              () => api.removeMember(leagueId, f.owner?.userId as string),
                              `${f.owner?.displayName} was removed; a bot runs the franchise.`,
                            )
                          }
                        >
                          Remove
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirm(null)}>
                          Keep
                        </Button>
                      </span>
                    ) : (
                      <Button
                        variant="ghost"
                        onClick={() => setConfirm(`remove-${f.owner?.userId}`)}
                        aria-label={`Remove ${f.owner.displayName}`}
                      >
                        Remove…
                      </Button>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <AlertsOffer />
      <SessionsCard leagueId={leagueId} isCreator={l.isCreator} />
      <SettingsCard
        key={JSON.stringify(l.settings)}
        leagueId={leagueId}
        seasonNo={l.seasonNo}
        settings={l.settings}
        isCreator={l.isCreator}
        act={act}
      />
      {l.isCreator ? (
        <CreatorTools leagueId={leagueId} act={act} confirm={confirm} setConfirm={setConfirm} />
      ) : null}
      <Card>
        <h2 className="mb-2 text-lg font-bold">Leave the league</h2>
        <p className="mb-3 text-sm text-ink-muted">
          A bot takes over your franchise. You can join again later while a franchise is free.
        </p>
        {confirm === 'leave' ? (
          <div className="flex gap-2">
            <Button
              variant="danger"
              onClick={async () => {
                await act(() => api.leave(leagueId), 'You left the league.');
                await qc.invalidateQueries({ queryKey: ['my-leagues'] });
                navigate('/home');
              }}
            >
              Yes, leave
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Stay
            </Button>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setConfirm('leave')}>
            Leave…
          </Button>
        )}
      </Card>
    </div>
  );
}

function CreatorTools({
  leagueId,
  act,
  confirm,
  setConfirm,
}: {
  leagueId: string;
  act: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
  confirm: string | null;
  setConfirm: (v: string | null) => void;
}) {
  const [password, setPassword] = useState('');
  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    await act(
      () => api.changePassword(leagueId, password),
      'New password set. Members stay in the league.',
    );
    setPassword('');
  };
  return (
    <Card>
      <h2 className="mb-4 text-lg font-bold">Creator tools</h2>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <form onSubmit={changePassword} className="flex flex-col gap-3">
          <TextField
            label="New room password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button type="submit" variant="secondary">
            Set new password
          </Button>
        </form>
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">
            A new room code stops the old one at once. Members stay in the league.
          </p>
          {confirm === 'rotate' ? (
            <div className="flex gap-2">
              <Button
                onClick={() =>
                  act(() => api.rotateRoomCode(leagueId), 'The league has a new room code.')
                }
              >
                Yes, new code
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setConfirm('rotate')}>
              New room code…
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
