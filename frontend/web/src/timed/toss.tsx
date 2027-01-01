// The toss of a 3D match of the season (docs/adr/0112), over the picture of the two captains: one calls, the coin
// lands, the winner chooses. The server has the coin; here it is only shown.
import type { TimedTossRequest } from '@arena/contracts';
import type { Side } from '@arena/cricket-physics';
import { Alert, Button } from '@arena/ui';
import { useState } from 'react';

export interface Toss {
  /** Not over yet: a call or a choice is missing. */
  open: boolean;
  /** Null in a match begun before there was a call. */
  caller: Side | null;
  call: 'HEADS' | 'TAILS' | null;
  coin: 'HEADS' | 'TAILS' | null;
  winner: Side | null;
  choseTo: 'BAT' | 'BOWL' | null;
  /** What went wrong, in words; null: nothing. */
  act: (x: TimedTossRequest) => Promise<string | null>;
}
const FACE = { HEADS: 'Heads', TAILS: 'Tails' } as const;

export function TossPanel({
  toss,
  asked,
  told,
  rival,
  about,
  onDone,
}: {
  toss: Toss;
  /** What I am to do. */
  asked: 'CALL' | 'TOSS' | null;
  /** The coin lies there, and everybody has seen it. */
  told: boolean;
  rival: string;
  /** The match and its pitch. */
  about: string;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const act = async (x: TimedTossRequest) => {
    setBusy(true);
    setProblem(await toss.act(x));
    setBusy(false);
  };
  const won = toss.winner === 'YOU';
  const title =
    toss.call === null && toss.winner === null
      ? asked === 'CALL'
        ? 'Heads or tails?'
        : `${rival} calls…`
      : told || toss.coin === null
        ? `${won ? 'You' : rival} won the toss`
        : `${toss.caller === 'YOU' ? 'You call' : `${rival} calls`}: ${FACE[toss.call ?? 'HEADS']}!`;
  return (
    <section
      aria-label="The toss"
      data-testid="timed-toss"
      className="pointer-events-auto mx-auto mb-4 flex w-[min(26rem,calc(100vw-1.5rem))] flex-col gap-3 rounded-2xl bg-night-950/90 p-4 text-center ring-1 ring-night-500"
    >
      <div role="status">
        <p className="text-2xl font-black text-gold-300">{title}</p>
        {told && toss.coin ? <p>The coin shows {FACE[toss.coin].toLowerCase()}.</p> : null}
        {toss.winner === null ? <p className="text-ink-muted">{about}</p> : null}
        {told && toss.choseTo ? (
          <p className="font-semibold">
            {won ? 'You' : rival} {won ? '' : 'will '}
            {toss.choseTo === 'BAT' ? 'bat' : 'bowl'} first.
          </p>
        ) : null}
      </div>
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {asked === 'CALL' ? (
        <div className="grid grid-cols-2 gap-2">
          {(['HEADS', 'TAILS'] as const).map((call) => (
            <Button key={call} busy={busy} onClick={() => void act({ call })}>
              {FACE[call]}
            </Button>
          ))}
        </div>
      ) : null}
      {asked === 'TOSS' && told ? (
        <>
          <p>What do you want to do first?</p>
          <div className="grid grid-cols-2 gap-2">
            {(['BAT', 'BOWL'] as const).map((choseTo) => (
              <Button key={choseTo} busy={busy} onClick={() => void act({ choseTo })}>
                {choseTo === 'BAT' ? 'Bat' : 'Bowl'}
              </Button>
            ))}
          </div>
        </>
      ) : null}
      {told && !toss.choseTo && asked === null ? <p>{rival} chooses…</p> : null}
      {told && toss.choseTo ? <Button onClick={onDone}>To the match</Button> : null}
    </section>
  );
}
