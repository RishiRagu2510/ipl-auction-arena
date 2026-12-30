// The right-to-match steps (docs/adr/0079): the team that released the player names its price; the winner
// pays more once, or lets him go. The buttons are for whoever acts now; everyone else reads what is
// happening. The time to act is the room's own clock.
import { nextBid } from '@arena/rules';
import { Button } from '@arena/ui';
import { useId, useState } from 'react';
import { formatLakh } from '../client';
import { croreText, lakhFromCrore } from './crore';
import type { Team } from './panel';
import { rtmOption } from './rtm-option';
import type { AuctionView } from './state';

const STEPS = [50, 100, 500];

export function RtmBox({
  view,
  teams,
  myFranchise,
  onDecide,
  onRaise,
}: {
  view: AuctionView;
  teams: Team[];
  myFranchise: number | null;
  onDecide: (amount: number | null) => void;
  onRaise: (amount: number | null) => void;
}) {
  const r = view.lot?.rtm;
  const option = rtmOption(view, myFranchise);
  const [text, setText] = useState(option?.act === 'NAME' ? croreText(option.min) : '');
  const id = useId();
  if (!r || !option || !view.lot) return null;
  const name = (f: number) => teams.find((t) => t.franchiseId === f)?.name ?? `Franchise ${f}`;
  const holder = name(r.holderId);
  const winner = name(r.winnerId);
  const player = view.lot.player.name;
  const mine = option.act === 'NAME' ? lakhFromCrore(text) : null;
  const ok = option.act === 'NAME' && mine !== null && mine >= option.min && mine <= option.max;
  return (
    <fieldset
      className="flex flex-col gap-3 rounded-xl bg-gold-400/10 p-4 ring-1 ring-gold-400/40"
      data-testid="rtm-box"
    >
      <legend className="float-left mb-1 font-semibold text-gold-300">Right to match</legend>
      <p className="clear-both text-sm" data-testid="rtm-text">
        {option.act === 'NAME'
          ? `${winner} won ${player} at ${formatLakh(r.price)}. He was yours: name your price to bring him back.`
          : option.act === 'ANSWER'
            ? `${holder} want ${player} back for ${formatLakh(r.price)}. Pay more now, once, or he goes to them.`
            : r.step === 'OFFER'
              ? `${holder} released ${player} and may name a price, ${formatLakh(r.price)} or more, to take him from ${winner}.`
              : `${holder} named ${formatLakh(r.price)}. ${winner} may pay more, once, to keep him.`}
      </p>
      {option.act === 'NAME' ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm" htmlFor={id}>
              <span className="text-ink-muted">Your price, in crore</span>
              <span className="flex min-h-12 w-36 items-center rounded-xl bg-night-900 px-3 text-xl font-bold ring-1 ring-night-500 focus-within:ring-2 focus-within:ring-gold-400">
                <span aria-hidden="true">₹</span>
                <input
                  id={id}
                  inputMode="decimal"
                  autoComplete="off"
                  className="w-full min-w-0 bg-transparent px-1 tabular-nums outline-none"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && ok) onDecide(mine);
                  }}
                  aria-invalid={!ok}
                  aria-describedby={`${id}-hint`}
                  data-testid="rtm-price"
                />
                <span aria-hidden="true">Cr</span>
              </span>
            </label>
            <div className="flex gap-1.5">
              {STEPS.map((x) => (
                <Button
                  key={x}
                  variant="secondary"
                  className="min-h-12 px-3 text-sm"
                  disabled={(mine ?? option.min) + x > option.max}
                  onClick={() => setText(croreText(Math.max(option.min, mine ?? 0) + x))}
                >
                  +{formatLakh(x)}
                </Button>
              ))}
            </div>
          </div>
          <p id={`${id}-hint`} className={`text-sm ${ok ? 'text-ink-muted' : 'text-bad'}`}>
            {ok
              ? `${winner} may pay ${formatLakh(nextBid(mine))} or more, once, to keep him. If they do not, he is yours at ${formatLakh(mine)}.`
              : `Name a price from ${formatLakh(option.min)} to ${formatLakh(option.max)}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              className="flex-1"
              disabled={!ok}
              onClick={() => ok && onDecide(mine)}
              data-testid="rtm-use"
            >
              {ok ? `Offer ${formatLakh(mine)}` : 'Offer'}
            </Button>
            <Button variant="secondary" onClick={() => onDecide(null)} data-testid="rtm-pass">
              Let him go
            </Button>
          </div>
        </>
      ) : null}
      {option.act === 'ANSWER' ? (
        <div className="flex flex-wrap gap-2">
          <Button
            className="flex-1"
            disabled={option.min > option.max}
            onClick={() => onRaise(option.min)}
            data-testid="rtm-raise"
          >
            Keep him for {formatLakh(option.min)}
          </Button>
          <Button variant="secondary" onClick={() => onRaise(null)} data-testid="rtm-no-raise">
            Let him go
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}
