// The live room (P1-11): enter with a seat token over the WebSocket, see the room's state live, and
// come back after a drop without missing anything (the client RESUMEs). The auction console
// itself is P1-12; here the creator can start the auction and everyone sees it begin.
import type { ServerEvent } from '@arena/contracts';
import { RoomConnection, type RoomStatus } from '@arena/sdk';
import { Alert, Button, Card, FranchiseBadge } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, formatLakh, PHASE_WORDS } from '../client';
import { useFranchises } from '../queries';
import { Loading, Title } from '../shell';

type RoomState = Extract<ServerEvent, { type: 'room.state' }>['payload'];

const STATUS_WORDS: Record<RoomStatus['kind'], string> = {
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Connection lost. Reconnecting…',
  moved: 'This room is open in another tab or device.',
  elsewhere: 'You are live in another room.',
  closed: 'Disconnected.',
};

export function RoomPage() {
  const { leagueId = '' } = useParams();
  const league = useQuery({ queryKey: ['league', leagueId], queryFn: () => api.league(leagueId) });
  const teams = useFranchises();
  const [status, setStatus] = useState<RoomStatus>({ kind: 'connecting' });
  const [state, setState] = useState<RoomState | null>(null);
  const [feed, setFeed] = useState<{ id: number; text: string }[]>([]);
  const lineId = useRef(0);
  const [problem, setProblem] = useState<string | null>(null);
  const conn = useRef<RoomConnection | null>(null);

  useEffect(() => {
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const c = new RoomConnection({
      url: `${scheme}://${window.location.host}/ws`,
      seat: async () => (await api.seat(leagueId)).seatToken,
      onStatus: setStatus,
      onEvent: (e) => {
        if (e.type === 'room.state') setState(e.payload);
        else if (e.type === 'error' && e.payload.code !== 'ALREADY_LIVE_ELSEWHERE')
          setProblem(e.payload.message);
        const line = describe(e);
        if (line) setFeed((f) => [{ id: ++lineId.current, text: line }, ...f].slice(0, 12));
      },
    });
    conn.current = c;
    c.connect();
    return () => c.close();
  }, [leagueId]);

  if (league.isPending) return <Loading />;
  const l = league.data;
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  const live = status.kind === 'live';

  return (
    <div className="flex flex-col gap-6">
      <Title
        sub={
          l
            ? `Season ${l.seasonNo} · ${PHASE_WORDS[state?.phase ?? l.phase] ?? l.phase}`
            : undefined
        }
      >
        {l?.name ?? 'Room'}
      </Title>
      <div aria-live="polite" className="flex items-center gap-3">
        <span
          className={`size-3 rounded-full ${live ? 'bg-good' : status.kind === 'reconnecting' || status.kind === 'connecting' ? 'bg-gold-400' : 'bg-bad'}`}
          aria-hidden="true"
        />
        <span data-testid="room-status">{STATUS_WORDS[status.kind]}</span>
      </div>
      {status.kind === 'elsewhere' ? (
        <Alert tone="error">
          You are live in "{status.name}". Leave that room first, or{' '}
          <Link className="underline" to={`/league/${status.leagueId}/room`}>
            go to it
          </Link>
          .
        </Alert>
      ) : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {state ? (
        <div className="grid gap-6 md:grid-cols-[2fr_1fr]">
          <Card>
            <h2 className="mb-3 text-lg font-bold">Purses and squads</h2>
            <table className="w-full text-sm">
              <caption className="sr-only">
                Each franchise's purse, squad size and overseas players
              </caption>
              <thead className="text-left text-ink-faint">
                <tr>
                  <th scope="col" className="py-1">
                    Franchise
                  </th>
                  <th scope="col">Purse</th>
                  <th scope="col">Squad</th>
                  <th scope="col">Overseas</th>
                </tr>
              </thead>
              <tbody>
                {state.franchises.map((f) => {
                  const t = team(f.franchiseId);
                  return (
                    <tr key={f.franchiseId} className="border-t border-night-700">
                      <th scope="row" className="py-2 text-left font-normal">
                        <span className="flex items-center gap-2">
                          {t ? (
                            <FranchiseBadge
                              shortCode={t.shortCode}
                              name={t.name}
                              colour={t.primaryColour}
                              size="sm"
                            />
                          ) : null}
                          {f.isBot ? <span className="text-xs text-ink-faint">Bot</span> : null}
                        </span>
                      </th>
                      <td className="font-semibold text-gold-300">{formatLakh(f.purse)}</td>
                      <td>{f.squadSize}</td>
                      <td>{f.overseas}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <div className="flex flex-col gap-6">
            {l?.isCreator && state.phase === 'SETUP' ? (
              <Card>
                <h2 className="mb-2 text-lg font-bold">Ready?</h2>
                <p className="mb-3 text-sm text-ink-muted">
                  Start season {state.seasonNo}'s mega auction. Bots bid for every franchise without
                  an owner.
                </p>
                <Button disabled={!live} onClick={() => conn.current?.send('auction.start', {})}>
                  Start the auction
                </Button>
              </Card>
            ) : null}
            <Card>
              <h2 className="mb-2 text-lg font-bold">What is happening</h2>
              {feed.length ? (
                <ol className="flex flex-col gap-1 text-sm text-ink-muted" data-testid="room-feed">
                  {feed.map((line) => (
                    <li key={line.id}>{line.text}</li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-ink-faint">Nothing yet.</p>
              )}
            </Card>
          </div>
        </div>
      ) : status.kind === 'connecting' || status.kind === 'reconnecting' ? (
        <Loading label="Entering the room" />
      ) : null}
      <div>
        <Link to={`/league/${leagueId}`} className="text-ink-muted underline hover:text-ink">
          Back to the lobby
        </Link>
      </div>
    </div>
  );
}

function describe(e: ServerEvent): string | null {
  switch (e.type) {
    case 'room.state':
      return 'You entered the room.';
    case 'lot.opened':
      return `Up next: ${e.payload.player.name} (base ${formatLakh(e.payload.player.basePrice)}).`;
    case 'bid.placed':
      return `Bid ${formatLakh(e.payload.amount)}.`;
    case 'lot.sold':
      return `Sold for ${formatLakh(e.payload.price)}.`;
    case 'lot.unsold':
      return 'Unsold.';
    case 'auction.paused':
      return 'The auction is paused.';
    case 'auction.resumed':
      return 'The auction goes on.';
    case 'auction.accelerated':
      return `Accelerated round: ${e.payload.lots} players again.`;
    case 'auction.finished':
      return 'The auction is over.';
    case 'season.phase':
      return `The season moved to: ${PHASE_WORDS[e.payload.phase] ?? e.payload.phase}.`;
    case 'seat.moved':
      return 'You opened this room somewhere else.';
    default:
      return null;
  }
}
