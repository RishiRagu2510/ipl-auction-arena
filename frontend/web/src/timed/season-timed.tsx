// A match of the season in 3D (docs/adr/0110), over the whole page: the toss, then the match itself. The server has
// the match; here it is shown and played, ball by ball, and each ball is sent as it is done. The room shows it, not
// the matchday's card, so that it stays when the card goes.
import type { TimedMoveRequest } from '@arena/contracts';
import type { Surface, TimedInput } from '@arena/cricket-physics';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { meetingOf } from './squads';
import { type Move, Play } from './timed';
import { SURFACE_WORDS } from './words';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Panel({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Match in 3D"
      data-testid="timed-toss"
      onClose={onClose}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-night-900 p-6 text-ink ring-1 ring-night-500 backdrop:bg-night-950/80"
    >
      <div className="flex flex-col gap-4">{children}</div>
    </dialog>
  );
}

export function SeasonTimed({
  seasonId,
  matchNo,
  ownerOf,
  onClose,
}: {
  seasonId: string;
  matchNo: number;
  /** An owner's name, for a franchise with one. */
  ownerOf: (franchiseId: number) => string | undefined;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const key = ['timed', seasonId, matchNo];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.timed(seasonId, matchNo),
    // The page may have an older one: it must begin where the server is.
    refetchOnMount: 'always',
    // Between two owners: should an event be lost, and to end a turn whose time is up.
    refetchInterval: (x) =>
      x.state.data && x.state.data.humans.length === 2 && x.state.data.status !== 'DONE'
        ? 4000
        : false,
  });
  const teams = useFranchises();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [night] = useState(() => matchNo % 2 === 0);
  /** The match is read anew from the server: another number, another go. */
  const [fresh, setFresh] = useState(0);
  const v = q.data;
  const name = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  if (!v || !teams.data || !q.isFetchedAfterMount)
    return (
      <Panel onClose={onClose}>
        {q.isError ? (
          <Alert tone="error">This match could not be opened. Please try again.</Alert>
        ) : (
          <p>Opening the match…</p>
        )}
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </Panel>
    );
  const me = v.myFranchise;
  const them = v.home === me ? v.away : v.home;
  const both = v.humans.length === 2;
  const rival = (both ? ownerOf(them) : undefined) ?? name(them);
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  if (v.status === 'TOSS')
    return (
      <Panel onClose={onClose}>
        <div>
          <h2 className="text-xl font-bold">
            {name(me)} v {name(them)}
          </h2>
          <p className="text-ink-muted">
            {v.overs} overs a side, 10 wickets. The pitch: {SURFACE_WORDS[v.surface][0]}.{' '}
            {SURFACE_WORDS[v.surface][1]}
          </p>
        </div>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {v.myTurn === 'TOSS' ? (
          <>
            <p className="text-lg font-semibold">You won the toss. What do you want to do first?</p>
            <div className="grid grid-cols-2 gap-2">
              {(['BAT', 'BOWL'] as const).map((choseTo) => (
                <Button
                  key={choseTo}
                  busy={busy}
                  onClick={async () => {
                    setBusy(true);
                    setProblem(null);
                    await api.timedToss(seasonId, matchNo, choseTo).catch((e) => {
                      setProblem(
                        e instanceof ApiFailure ? e.message : 'Please check your connection.',
                      );
                    });
                    await refresh();
                    setBusy(false);
                  }}
                >
                  {choseTo === 'BAT' ? 'Bat' : 'Bowl'}
                </Button>
              ))}
            </div>
          </>
        ) : (
          <p role="status">{rival} won the toss and chooses…</p>
        )}
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </Panel>
    );
  const batsFirst = (v.toss.choseTo === 'BAT') === (v.toss.winner === me) ? 'YOU' : 'COMPUTER';
  /** Until the server has it: a lost connection must not cost a ball. */
  const send = async (m: Move, asked: boolean): Promise<'OK' | 'GONE'> => {
    for (let tries = 0; tries < 90; tries++) {
      try {
        await api.timedMove(seasonId, matchNo, { ...m, review: asked } as TimedMoveRequest);
        void refresh();
        return 'OK';
      } catch (e) {
        if (e instanceof ApiFailure && e.status >= 400 && e.status < 500 && e.status !== 429) {
          // Sent twice, as the first answer was lost: it is there.
          if (tries > 0 && e.code === 'HAND_CLOSED') {
            void refresh();
            return 'OK';
          }
          // That ball went another way (my time was up, or I play it on another device too): on from there.
          const now = await qc.fetchQuery({
            queryKey: key,
            queryFn: () => api.timed(seasonId, matchNo),
          });
          if (now.status === 'DONE') return 'GONE';
          setFresh((n) => n + 1);
          return 'OK';
        }
        await pause(Math.min(5000, 500 * 2 ** tries));
      }
    }
    return 'GONE';
  };
  return (
    <Play
      key={fresh}
      season={{
        seed: v.seed,
        overs: v.overs,
        both,
        rival,
        played: v.played as TimedInput[],
        pending: v.pending as TimedInput | null,
        myTurn: v.myTurn,
        deadline: v.deadline,
        away: v.computerFor.includes(me),
        resumed: fresh > 0,
        paused: v.paused,
        send,
        back: () => void api.timedBack(seasonId, matchNo).finally(refresh),
      }}
      level="NORMAL"
      first={batsFirst}
      night={night}
      surface={v.surface as Surface}
      meeting={meetingOf(v, teams.data, me)}
      onClose={onClose}
    />
  );
}
