// My leagues (P1-11): the list with status and a badge when a league needs you, plus creating a
// league and joining one with its room code and password.
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, FranchiseBadge, TextField } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Crown, Gavel, Info, LogIn, Trophy } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api, PHASE_WORDS } from '../client';
import { useFranchises } from '../queries';
import { Loading, Title } from '../shell';
import { FranchisePicker } from './franchise-picker';

export function LeaguesPage() {
  const leagues = useQuery({ queryKey: ['my-leagues'], queryFn: api.myLeagues });
  const teams = useFranchises();
  const [mobileTab, setMobileTab] = useState<'CREATE' | 'JOIN'>('CREATE');
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="mine">
        <Title>
          <span id="mine">My leagues</span>
        </Title>
        {leagues.isPending ? (
          <Loading />
        ) : leagues.data?.leagues.length ? (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {leagues.data.leagues.map((l) => {
              const t = team(l.franchiseId);
              return (
                <li key={l.leagueId}>
                  <Link
                    to={`/league/${l.leagueId}`}
                    className="group flex items-center gap-4 rounded-2xl bg-night-900 p-4 ring-1 ring-night-700 transition hover:bg-night-800/80 hover:ring-gold-400"
                  >
                    {t ? (
                      <FranchiseBadge
                        shortCode={t.shortCode}
                        name={t.name}
                        colour={t.primaryColour}
                      />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 font-semibold text-ink">
                        <span className="truncate">{l.name}</span>
                        {l.isCreator ? (
                          <Crown
                            size={16}
                            className="shrink-0 text-gold-400"
                            aria-label="You created this league"
                          />
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded bg-night-800 px-2 py-0.5 font-medium text-ink-muted ring-1 ring-night-700">
                          Season {l.seasonNo}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded bg-night-800 px-2 py-0.5 font-medium text-ink-muted ring-1 ring-night-700">
                          {l.phase === 'AUCTION' ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-good" aria-hidden="true" />
                          ) : null}
                          {PHASE_WORDS[l.phase] ?? l.phase}
                        </span>
                      </div>
                    </div>
                    {l.needsYou ? (
                      <span className="shrink-0 rounded-full bg-gold-400 px-2.5 py-0.5 text-xs font-bold text-night-950">
                        Needs you
                      </span>
                    ) : null}
                    <ChevronRight
                      size={18}
                      className="shrink-0 text-ink-faint transition group-hover:translate-x-0.5 group-hover:text-ink"
                      aria-hidden="true"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-ink-muted">
            You are not in a league yet. Create one for your friends, or join one with its room
            code.
          </p>
        )}
      </section>
      <div
        className="grid grid-cols-2 gap-1 rounded-xl bg-night-900 p-1 ring-1 ring-night-700 md:hidden"
        role="tablist"
        aria-label="League actions"
      >
        {(
          [
            ['CREATE', 'Create a league'],
            ['JOIN', 'Join a league'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mobileTab === id}
            onClick={() => setMobileTab(id)}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
              mobileTab === id ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[3fr_2fr]">
        <div className={mobileTab === 'CREATE' ? 'block' : 'hidden md:block'}>
          <CreateLeague />
        </div>
        <div className={`flex flex-col gap-6 ${mobileTab === 'JOIN' ? 'flex' : 'hidden md:flex'}`}>
          <JoinLeague />
          <div className="hidden rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700 md:block">
            <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink">
              <Info size={15} className="text-gold-300" aria-hidden="true" />
              How auction rooms work
            </h3>
            <ul className="flex flex-col gap-1.5 text-xs text-ink-muted">
              <li>• Every franchise starts with a ₹120 Cr virtual purse.</li>
              <li>• Friends can claim any bot-managed team before or during the auction.</li>
              <li>• Squads lock once the live auction finishes.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function CreateLeague() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { leagueId } = await api.createLeague({
        name: name.trim(),
        password,
        franchiseId: 1,
      });
      await qc.invalidateQueries({ queryKey: ['my-leagues'] });
      navigate(`/league/${leagueId}`);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : 'Please check the details.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <div className="mb-4 flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-gold-400/15 text-gold-300 ring-1 ring-gold-400/30">
          <Trophy size={18} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-xl font-bold">Create a league</h2>
          <p className="text-xs text-ink-faint">Host a private 10-franchise auction room</p>
        </div>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="League name"
          required
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="Room password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
          hint="At least 8 characters. Friends join with the room code and this password."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <p className="text-xs text-ink-muted">
          You can pick or switch your franchise inside the league lobby.
        </p>
        <p className="text-sm text-ink-muted">Bots run the other nine until friends join.</p>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Button type="submit" busy={busy}>
          Create league
        </Button>
      </form>
    </Card>
  );
}

function JoinLeague() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [roomCode, setRoomCode] = useState(() => (params.get('join') ?? '').toUpperCase());
  const [password, setPassword] = useState('');
  const [free, setFree] = useState<number[] | null>(null);
  const [franchiseId, setFranchiseId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const joined = await api.joinLeague({
        roomCode: roomCode.trim().toUpperCase(),
        password,
        ...(franchiseId === null ? {} : { franchiseId }),
      });
      await qc.invalidateQueries({ queryKey: ['my-leagues'] });
      navigate(`/league/${joined.leagueId}`);
    } catch (err) {
      if (
        err instanceof ApiFailure &&
        (err.code === 'FRANCHISE_CHOICE_NEEDED' || err.code === 'FRANCHISE_TAKEN')
      ) {
        setFree(err.freeFranchises ?? []);
        setFranchiseId(null);
      }
      setError(err instanceof ApiFailure ? err.message : 'Please check the details.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <div className="mb-4 flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-night-800 text-ink-muted ring-1 ring-night-700">
          <LogIn size={18} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-xl font-bold">Join a league</h2>
          <p className="text-xs text-ink-faint">Enter with a friend&apos;s room code</p>
        </div>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="Room code"
          required
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          maxLength={8}
          value={roomCode}
          onChange={(e) => {
            setRoomCode(e.target.value.toUpperCase());
            setFree(null);
          }}
        />
        <TextField
          label="Room password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {free ? (
          <FranchisePicker
            legend="Pick a free franchise"
            value={franchiseId}
            onChange={setFranchiseId}
            only={free}
          />
        ) : null}
        {error ? <Alert tone={free ? 'info' : 'error'}>{error}</Alert> : null}
        <Button type="submit" busy={busy} disabled={free !== null && franchiseId === null}>
          Join league
        </Button>
      </form>
    </Card>
  );
}
