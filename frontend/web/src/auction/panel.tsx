// The lot on the block (P1-12): player, price, leader, countdown, the Bid button and why it may be
// off. One press bids the amount shown on the button (owner decision); B does the same anywhere on
// the page. The server decides every bid; a refused one says why.
import { maxBid, nextBid } from '@arena/rules';
import { Button, FranchiseBadge } from '@arena/ui';
import { Gavel, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatLakh } from '../client';
import type { AuctionView } from './state';
import { setName } from './state';

export interface Team {
  franchiseId: number;
  name: string;
  shortCode: string;
  primaryColour: string | null;
}

/** Milliseconds left until a server deadline, redrawn ten times a second. */
export function useCountdown(deadline: number | null, msUntil: (d: number) => number): number {
  const [left, setLeft] = useState(() => (deadline ? msUntil(deadline) : 0));
  useEffect(() => {
    if (!deadline) return;
    const tick = () => setLeft(msUntil(deadline));
    tick();
    const t = setInterval(tick, 100);
    return () => clearInterval(t);
  }, [deadline, msUntil]);
  return deadline ? left : 0;
}

/** The next bid, or why this franchise cannot bid now. */
export function bidOption(
  v: AuctionView,
  myFranchise: number | null,
  live: boolean,
): { amount: number | null; reason: string | null } {
  const lot = v.lot;
  if (!lot)
    return {
      amount: null,
      reason: v.finished ? 'The auction is over' : 'Waiting for the next player',
    };
  const amount = lot.current ? nextBid(lot.current.amount) : lot.player.basePrice;
  if (myFranchise === null) return { amount, reason: 'You are watching' };
  if (!live) return { amount, reason: 'Reconnecting…' };
  if (v.paused) return { amount, reason: 'The auction is paused' };
  const me = v.franchises.find((f) => f.franchiseId === myFranchise);
  if (!me) return { amount, reason: 'You are watching' };
  if (me.isBot) return { amount, reason: 'You take over from the next player' };
  if (lot.current?.franchiseId === myFranchise)
    return { amount, reason: 'You have the highest bid' };
  if (me.squadSize >= 25) return { amount, reason: 'Your squad is full (25)' };
  if (lot.player.isOverseas && me.overseas >= 8)
    return { amount, reason: 'You have 8 overseas players' };
  if (amount > maxBid({ purse: me.purse, squadSize: me.squadSize }))
    return { amount, reason: 'Above your maximum bid' };
  return { amount, reason: null };
}

const ROLE_WORDS = {
  BAT: 'Batter',
  WK: 'Wicketkeeper',
  AR: 'All-rounder',
  PACE: 'Fast bowler',
  SPIN: 'Spinner',
} as const;

export function LotPanel({
  view,
  teams,
  myFranchise,
  live,
  msUntil,
  onBid,
  isCreator,
  onPause,
  onResume,
  sound,
  onSound,
}: {
  view: AuctionView;
  teams: Team[];
  myFranchise: number | null;
  live: boolean;
  msUntil: (deadline: number) => number;
  onBid: (amount: number) => void;
  isCreator: boolean;
  onPause: () => void;
  onResume: () => void;
  sound: boolean;
  onSound: (on: boolean) => void;
}) {
  const lot = view.lot;
  const left = useCountdown(view.paused ? null : (lot?.deadline ?? null), msUntil);
  const team = (id: number) => teams.find((t) => t.franchiseId === id);
  const option = bidOption(view, myFranchise, live);
  const me = view.franchises.find((f) => f.franchiseId === myFranchise);
  const leader = lot?.current ? team(lot.current.franchiseId) : undefined;
  const seconds = Math.ceil(left / 1000);
  const stageWords =
    lot?.stage === 'TWICE' ? 'Going twice' : lot?.stage === 'ONCE' ? 'Going once' : null;

  return (
    <section
      aria-labelledby="lot-heading"
      className="rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2
          id="lot-heading"
          className="text-sm font-medium uppercase tracking-wider text-ink-muted"
        >
          {view.accelerated ? 'Accelerated round' : 'On the block'}
        </h2>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            onClick={() => onSound(!sound)}
            aria-pressed={sound}
            aria-label={sound ? 'Sound on' : 'Sound off'}
          >
            {sound ? (
              <Volume2 size={18} aria-hidden="true" />
            ) : (
              <VolumeX size={18} aria-hidden="true" />
            )}
          </Button>
          {isCreator && !view.finished ? (
            view.paused ? (
              <Button variant="secondary" onClick={onResume}>
                Resume
              </Button>
            ) : (
              <Button variant="secondary" onClick={onPause}>
                Pause
              </Button>
            )
          ) : null}
        </div>
      </div>

      {view.paused ? (
        <p
          role="status"
          className="mb-4 rounded-xl bg-gold-400/10 px-4 py-2 text-gold-300 ring-1 ring-gold-400/40"
        >
          The auction is paused.
        </p>
      ) : null}

      {lot ? (
        <div className="flex flex-col gap-5">
          {view.newSet ? (
            <p className="text-sm font-semibold text-gold-400" data-testid="set-banner">
              Set {view.newSet.auctionSet} · {setName(view.newSet.setCode)}
            </p>
          ) : null}
          <div>
            <p
              className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl"
              data-testid="lot-player"
            >
              {lot.player.name}
            </p>
            <p className="mt-1 text-ink-muted">
              {ROLE_WORDS[lot.player.role]} · {lot.player.country} ·{' '}
              {lot.player.isCapped ? 'Capped' : 'Uncapped'}
              {lot.player.isOverseas ? ' · Overseas' : ''} · Base {formatLakh(lot.player.basePrice)}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <p className="text-sm text-ink-muted">
                {lot.current ? 'Current bid' : 'Opening bid'}
              </p>
              <p
                className="flex items-center gap-3 text-4xl font-extrabold text-gold-400"
                data-testid="lot-price"
              >
                {formatLakh(lot.current?.amount ?? lot.player.basePrice)}
                {leader ? (
                  <FranchiseBadge
                    shortCode={leader.shortCode}
                    name={leader.name}
                    colour={leader.primaryColour}
                  />
                ) : null}
              </p>
            </div>
            <div className="text-right">
              <p
                className={`text-4xl font-extrabold tabular-nums ${seconds <= 3 ? 'text-bad' : 'text-ink'}`}
                aria-hidden="true"
              >
                {view.paused ? '–' : `${seconds}s`}
              </p>
              <p className="h-5 text-sm font-semibold text-gold-300">{stageWords}</p>
            </div>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-night-700" aria-hidden="true">
            <div
              className="h-full bg-gold-400 transition-[width] duration-100"
              style={{ width: `${Math.min(100, (left / 10_000) * 100)}%` }}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Button
              className="min-h-14 text-lg"
              disabled={option.reason !== null || option.amount === null}
              onClick={() => option.amount !== null && onBid(option.amount)}
              aria-keyshortcuts="B"
              data-testid="bid-button"
            >
              <Gavel size={20} aria-hidden="true" />
              {option.amount !== null ? `Bid ${formatLakh(option.amount)}` : 'Bid'}
            </Button>
            <p className="text-sm text-ink-muted" aria-live="polite">
              {option.reason
                ? option.reason + (/[.…!?]$/.test(option.reason) ? '' : '.')
                : 'Press B to bid.'}
              {me
                ? ` Your purse ${formatLakh(me.purse)} · squad ${me.squadSize} · overseas ${me.overseas}.`
                : ''}
            </p>
          </div>
          <div className="rounded-xl bg-night-800 p-3 text-sm text-ink-muted">
            <p className="font-medium text-ink">Arena record</p>
            <p>No Arena matches yet.</p>
          </div>
        </div>
      ) : view.finished ? (
        <p className="py-6 text-lg">
          The auction is over.
          {view.fills ? ` ${view.fills} places were filled from unsold players.` : ''}
        </p>
      ) : (
        <div className="py-6">
          {view.last ? (
            <p className="text-xl" data-testid="last-result">
              {view.last.franchiseId !== null && view.last.price !== null
                ? `${view.last.name}: sold to ${team(view.last.franchiseId)?.name ?? 'a franchise'} for ${formatLakh(view.last.price)}.`
                : `${view.last.name}: unsold.`}
            </p>
          ) : null}
          <p className="text-ink-muted">Next player coming up…</p>
        </div>
      )}
    </section>
  );
}
