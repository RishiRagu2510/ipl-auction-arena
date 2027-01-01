// A match in 3D on the matchday's page (docs/adr/0110): the score for everybody, and the way in for those who play it.
import { Button } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../client';
import { overs, STAGE_WORDS } from './lineup';

export function TimedCard({
  seasonId,
  matchNo,
  name,
  live,
  onOpen,
}: {
  seasonId: string;
  matchNo: number;
  name: (id: number) => string;
  live: boolean;
  onOpen: () => void;
}) {
  const q = useQuery({
    queryKey: ['timed', seasonId, matchNo],
    queryFn: () => api.timed(seasonId, matchNo),
  });
  const v = q.data;
  if (!v) return <p className="text-sm text-ink-muted">Loading the match…</p>;
  const plays = v.humans.includes(v.myFranchise);
  return (
    <div
      className="flex flex-col gap-3 rounded-2xl bg-night-800/50 p-4 text-sm ring-1 ring-night-700"
      data-testid={`timed-card-${matchNo}`}
    >
      <div>
        <p className="text-base font-bold">
          {v.stage === 'LEAGUE' ? `Match ${v.matchNo}` : STAGE_WORDS[v.stage]}: {name(v.home)} v{' '}
          {name(v.away)}
        </p>
        <p className="text-ink-muted">
          In 3D, {v.overs} overs a side
          {v.superOver ? ' · Super Over' : ''}
        </p>
      </div>
      {v.innings.length ? (
        <ul className="flex flex-col gap-1 tabular-nums">
          {v.innings.map((i) => (
            <li key={i.franchiseId} className="flex justify-between gap-3">
              <span>{name(i.franchiseId)}</span>
              <span className="font-bold">
                {i.runs}/{i.wickets} <span className="font-normal">({overs(i.balls)})</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Waiting for the toss.</p>
      )}
      {plays && v.status !== 'DONE' ? (
        <>
          <Button className="self-start" disabled={!live} onClick={onOpen}>
            {v.played.length ? 'Go on with the match' : 'Open the match'}
          </Button>
          <p className="text-ink-muted">
            {v.humans.length === 2
              ? 'You have 75 seconds for your part of each ball; after that the computer does it for you.'
              : 'You may close it and come back. After 5 minutes without a ball the computer plays it to its end.'}
          </p>
        </>
      ) : null}
    </div>
  );
}
