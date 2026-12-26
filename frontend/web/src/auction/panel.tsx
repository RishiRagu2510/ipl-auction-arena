// The lot on the block (P1-12): player, price, leader, countdown, the Bid button and why it may be
// off. One press bids the amount shown on the button (owner decision); B does the same anywhere on
// the page. The server decides every bid; a refused one says why.
import { maxBid, nextBid } from '@arena/rules';
import { Button, FranchiseBadge, TextField } from '@arena/ui';
import { Gavel, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatLakh } from '../client';
import { ArenaPanel } from './arena-panel';
import { countdownCue, sounds } from './sound';
import type { AuctionView } from './state';
import { setName, skipOptions } from './state';
import { useWatchlist } from './watchlist';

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
  if (lot.rtm) return { amount: null, reason: 'Bidding is over: right to match' };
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

export type RtmOption =
  | { act: 'DECIDE'; step: 'OFFER' | 'MATCH'; price: number }
  | { act: 'RAISE'; price: number; min: number; max: number }
  | { act: 'WAIT'; step: 'OFFER' | 'RAISE' | 'MATCH'; price: number };

/**
 * What this franchise may do in the right-to-match steps (P2-04): the holder decides the offer and
 * the match, the winner makes one final raise (from the next step to his maximum bid), everyone
 * else waits. Null when no RTM step is running. The server checks every step again.
 */
export function rtmOption(v: AuctionView, myFranchise: number | null): RtmOption | null {
  const r = v.lot?.rtm;
  if (!r) return null;
  const me = v.franchises.find((f) => f.franchiseId === myFranchise);
  const wait = { act: 'WAIT' as const, step: r.step, price: r.price };
  if (!me || me.isBot) return wait;
  if (r.step !== 'RAISE' && me.franchiseId === r.holderId)
    return { act: 'DECIDE', step: r.step, price: r.price };
  if (r.step === 'RAISE' && me.franchiseId === r.winnerId)
    return {
      act: 'RAISE',
      price: r.price,
      min: nextBid(r.price),
      max: maxBid({ purse: me.purse, squadSize: me.squadSize }),
    };
  return wait;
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
  players,
  teams,
  myFranchise,
  live,
  msUntil,
  onBid,
  isCreator,
  onPause,
  onResume,
  onSkipPlayer,
  onSkipSet,
  onSkipToTournament,
  onContinue,
  sound,
  onSound,
  commentary,
  commentaryLine,
  onCommentary,
  onRtmDecide,
  onRtmRaise,
}: {
  view: AuctionView;
  players?: Array<{ franchiseId: number | null; player: { role: string } }> | undefined;
  teams: Team[];
  myFranchise: number | null;
  live: boolean;
  msUntil: (deadline: number) => number;
  onBid: (amount: number) => void;
  isCreator: boolean;
  onPause: () => void;
  onResume: () => void;
  onSkipPlayer?: () => void;
  onSkipSet?: () => void;
  onSkipToTournament?: () => void;
  /** After the auction: asks the server to finish; true once the season has moved on. */
  onContinue: () => Promise<boolean>;
  sound: boolean;
  onSound: (on: boolean) => void;
  /** The commentator (owner decisions, 20 December 2026). */
  commentary: boolean;
  commentaryLine: string | null;
  onCommentary: (on: boolean) => void;
  /** The holder uses (claims, or matches the raise) or passes. */
  onRtmDecide: (use: boolean) => void;
  /** The winner's final raise; null for none. */
  onRtmRaise: (amount: number | null) => void;
}) {
  const lot = view.lot;
  const left = useCountdown(view.paused ? null : (lot?.deadline ?? null), msUntil);
  const team = (id: number) => teams.find((t) => t.franchiseId === id);
  const option = bidOption(view, myFranchise, live);
  const me = view.franchises.find((f) => f.franchiseId === myFranchise);
  const leader = lot?.current ? team(lot.current.franchiseId) : undefined;
  const seconds = Math.ceil(left / 1000);
  // The timer's last seconds click (sound on only; P1-12 sounds, owner request 20 December 2026).
  // Only plain values as triggers, so each second clicks once, whatever else updates the lot.
  const ticking = Boolean(sound && lot && !view.paused && !view.finished);
  useEffect(() => {
    if (!ticking) return;
    const cue = countdownCue(seconds);
    if (cue) sounds[cue]();
  }, [seconds, ticking]);
  const stageWords =
    lot?.stage === 'TWICE' ? 'Going twice' : lot?.stage === 'ONCE' ? 'Going once' : null;
  // Skipping cannot be undone, so the creator confirms first (owner decision, docs/adr/0064).
  // Skip set needs a player on the block and is not offered in the unsold round.
  const watchlist = useWatchlist();
  const [customCr, setCustomCr] = useState('');
  const prevSetRef = useRef<number | null>(null);
  const [newSetBanner, setNewSetBanner] = useState<string | null>(null);

  useEffect(() => {
    const s = lot?.player.auctionSet ?? null;
    if (s !== null && prevSetRef.current !== null && s !== prevSetRef.current && lot) {
      setNewSetBanner(`New Set: Set ${s} · ${setName(lot.player.setCode)}`);
      const t = setTimeout(() => setNewSetBanner(null), 4000);
      prevSetRef.current = s;
      return () => clearTimeout(t);
    }
    if (s !== null) prevSetRef.current = s;
  }, [lot?.player.auctionSet, lot?.player.setCode]);
  const [confirmSkip, setConfirmSkip] = useState<'set' | 'tournament' | null>(null);
  const skip = skipOptions(view, isCreator);
  const canSkipSet = Boolean(skip.set && onSkipSet);
  const canSkipAll = Boolean(skip.tournament && onSkipToTournament);
  const asking =
    confirmSkip === 'set' ? canSkipSet : confirmSkip === 'tournament' ? canSkipAll : false;

  return (
    <section
      aria-labelledby="lot-heading"
      className="rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2
          id="lot-heading"
          className="text-sm font-medium uppercase tracking-wider text-ink-muted"
        >
          {view.accelerated ? 'Accelerated round' : 'On the block'}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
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
          <Button
            variant="ghost"
            onClick={() => onCommentary(!commentary)}
            aria-pressed={commentary}
            aria-label={commentary ? 'Commentary on' : 'Commentary off'}
            data-testid="commentary-switch"
          >
            {commentary ? (
              <Mic size={18} aria-hidden="true" />
            ) : (
              <MicOff size={18} aria-hidden="true" />
            )}
          </Button>
          {isCreator && !view.finished ? (
            <>
              {view.paused ? (
                <Button variant="secondary" onClick={onResume}>
                  Resume
                </Button>
              ) : (
                <Button variant="secondary" onClick={onPause}>
                  Pause
                </Button>
              )}
              {canSkipSet ? (
                <>
                  <Button variant="ghost" onClick={() => onSkipPlayer?.()}>
                    Skip player
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => setConfirmSkip('set')}
                    aria-expanded={confirmSkip === 'set'}
                  >
                    Skip set
                  </Button>
                </>
              ) : null}
              {canSkipAll ? (
                <Button
                  variant="ghost"
                  onClick={() => setConfirmSkip('tournament')}
                  aria-expanded={confirmSkip === 'tournament'}
                >
                  Skip to tournament
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {newSetBanner ? (
        <div className="mb-3 rounded-xl bg-gold-400/15 px-3 py-2 text-xs font-semibold text-gold-300 ring-1 ring-gold-400/40">
          {newSetBanner}
        </div>
      ) : null}
      {asking ? (
        <div
          className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-night-800 px-4 py-3 ring-1 ring-night-600"
          data-testid="skip-confirm"
        >
          <p className="w-full text-sm text-ink">
            {confirmSkip === 'set'
              ? 'Skip the rest of this set? The player on the block is sold or goes unsold as usual; the other players in this set count as unsold and come back in the unsold round, if the league has one.'
              : 'Skip to the tournament? The player on the block is sold or goes unsold as usual; every player still to come counts as unsold, there is no unsold round, and short squads are filled as usual. This cannot be undone.'}
          </p>
          <Button
            onClick={() => {
              setConfirmSkip(null);
              if (confirmSkip === 'set') onSkipSet?.();
              else onSkipToTournament?.();
            }}
          >
            {confirmSkip === 'set' ? 'Skip this set' : 'Skip to the tournament'}
          </Button>
          <Button variant="secondary" onClick={() => setConfirmSkip(null)}>
            Cancel
          </Button>
        </div>
      ) : null}

      {commentary && commentaryLine ? (
        // Not a live region: screen readers already hear the room's own announcements.
        <p
          className="mb-4 rounded-xl bg-night-800 px-4 py-2 text-sm text-ink ring-1 ring-night-600"
          data-testid="commentary"
        >
          <span className="mr-2 text-gold-300" aria-hidden="true">
            🎙
          </span>
          {commentaryLine}
        </p>
      ) : null}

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
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-medium">
              <span className="rounded-md bg-night-800 px-2 py-0.5 text-ink ring-1 ring-night-700">
                {ROLE_WORDS[lot.player.role]}
              </span>
              <span className="rounded-md bg-night-800 px-2 py-0.5 text-ink-muted ring-1 ring-night-700">
                {lot.player.country}
              </span>
              <span className="rounded-md bg-night-800 px-2 py-0.5 text-ink-muted ring-1 ring-night-700">
                {lot.player.isCapped ? 'Capped' : 'Uncapped'}
              </span>
              {lot.player.isOverseas ? (
                <span className="rounded-md bg-gold-400/15 px-2 py-0.5 text-gold-300 ring-1 ring-gold-400/30">
                  Overseas
                </span>
              ) : null}
              <span className="rounded-md bg-night-800 px-2 py-0.5 text-ink-muted ring-1 ring-night-700">
                Base {formatLakh(lot.player.basePrice)}
              </span>
              {watchlist.has(lot.player.playerId) ? (
                <span className="rounded-md bg-gold-400/15 px-2 py-0.5 font-semibold text-gold-300 ring-1 ring-gold-400/40">
                  ★ Shortlisted
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-4 rounded-xl bg-night-800/70 p-4 ring-1 ring-night-700">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                  {lot.current ? 'Current bid' : 'Opening bid'}
                </p>
                {lot.current?.franchiseId === myFranchise ? (
                  <span className="rounded-full bg-good/15 px-2 py-0.5 text-xs font-semibold text-good ring-1 ring-good/30">
                    You lead
                  </span>
                ) : null}
              </div>
              <p
                className="mt-1 flex flex-wrap items-center gap-3 text-3xl font-extrabold text-gold-400 sm:text-4xl"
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
                className={`text-4xl font-extrabold tabular-nums ${
                  seconds <= 3 && !view.paused
                    ? 'animate-pulse text-bad'
                    : seconds <= 3
                      ? 'text-bad'
                      : 'text-ink'
                }`}
                aria-hidden="true"
              >
                {view.paused ? '–' : `${seconds}s`}
              </p>
              <p className="h-5 text-sm font-semibold text-gold-300">{stageWords}</p>
            </div>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-night-700" aria-hidden="true">
            <div
              className={`h-full transition-[width,background-color] duration-100 ${
                seconds <= 3 ? 'bg-bad' : 'bg-gold-400'
              }`}
              style={{ width: `${Math.min(100, (left / 10_000) * 100)}%` }}
            />
          </div>
          {lot.rtm ? (
            <RtmBox
              key={`${lot.lotId}-${lot.rtm.step}`}
              view={view}
              teams={teams}
              myFranchise={myFranchise}
              onDecide={onRtmDecide}
              onRaise={onRtmRaise}
            />
          ) : null}
          <div className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Button
                className="min-h-14 flex-1 text-lg"
                disabled={option.reason !== null || option.amount === null}
                onClick={() => option.amount !== null && onBid(option.amount)}
                aria-keyshortcuts="B"
                data-testid="bid-button"
              >
                <Gavel size={20} aria-hidden="true" />
                {option.amount !== null ? `Bid ${formatLakh(option.amount)}` : 'Bid'}
              </Button>
            </div>
            {option.reason === null && option.amount !== null ? (
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const lakh = Math.round(Number(customCr) * 100);
                  if (Number.isFinite(lakh) && lakh >= (option.amount ?? 0)) {
                    onBid(lakh);
                    setCustomCr('');
                  }
                }}
              >
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  min={((option.amount ?? 0) / 100).toFixed(2)}
                  placeholder="Custom ₹ Cr (e.g. 12.5)"
                  value={customCr}
                  onChange={(e) => setCustomCr(e.target.value)}
                  className="w-full rounded-xl bg-night-900 px-3 py-2 text-sm text-ink placeholder:text-ink-faint ring-1 ring-night-700 focus:outline-none focus:ring-gold-400"
                />
                <Button type="submit" variant="secondary" className="shrink-0 px-4 py-2 text-sm">
                  Bid
                </Button>
              </form>
            ) : null}
            <p className="text-sm text-ink-muted" aria-live="polite">
              {option.reason
                ? option.reason + (/[.…!?]$/.test(option.reason) ? '' : '.')
                : 'Press B to bid.'}
            </p>
            {me ? (
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-night-800/60 px-3 py-2 text-xs ring-1 ring-night-700/80">
                <div>
                  <span className="block text-ink-faint">Your purse</span>
                  <span className="font-semibold text-gold-300">{formatLakh(me.purse)}</span>
                </div>
                <div>
                  <span className="block text-ink-faint">Squad</span>
                  <span className="font-semibold text-ink">{me.squadSize} / 25</span>
                </div>
                <div>
                  <span className="block text-ink-faint">Overseas</span>
                  <span className="font-semibold text-ink">{me.overseas} / 8</span>
                </div>
              </div>
            ) : null}
            {me
              ? (() => {
                  const maxSafe = Math.max(0, me.purse - 30 * Math.max(0, 18 - (me.squadSize + 1)));
                  const suggestedMax = Math.min(
                    maxSafe,
                    Math.max(
                      lot.player.basePrice,
                      Math.round(((maxSafe / Math.max(1, 18 - me.squadSize)) * 1.5) / 25) * 25,
                    ),
                  );
                  const cur = lot.current?.amount ?? lot.player.basePrice;
                  const blocked = me.squadSize >= 25 || (lot.player.isOverseas && me.overseas >= 8);
                  const verdict = blocked
                    ? { label: 'Skip', cls: 'bg-rose-500/15 text-rose-300 ring-rose-500/40' }
                    : cur <= suggestedMax
                      ? {
                          label: 'Good value',
                          cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40',
                        }
                      : {
                          label: 'Overpaying',
                          cls: 'bg-amber-500/15 text-amber-300 ring-amber-500/40',
                        };
                  const buzz =
                    lot.current === null
                      ? null
                      : lot.current.amount >= 1000
                        ? '🔥 Bidding war! Crossed ₹10 Cr.'
                        : lot.current.amount >= lot.player.basePrice * 3
                          ? '⚡ Hot property — 3x+ base price!'
                          : lot.current.amount === lot.player.basePrice
                            ? '💎 Opening bid at base price.'
                            : null;
                  return (
                    <div className="mt-2 rounded-xl bg-night-800/40 px-3 py-2 text-xs text-ink-muted ring-1 ring-night-700/60">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="font-semibold text-gold-300">AI Squad Coach</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ${verdict.cls}`}
                        >
                          {verdict.label}
                        </span>
                      </div>
                      <p>
                        {me.squadSize >= 25
                          ? 'Squad is full (25/25).'
                          : lot.player.isOverseas && me.overseas >= 8
                            ? 'Overseas limit reached (8/8) — skip overseas players.'
                            : me.squadSize < 18
                              ? `Need ${18 - me.squadSize} more player${18 - me.squadSize === 1 ? '' : 's'} for min 18 · ${lot.player.name} adds ${lot.player.isOverseas ? 'an overseas' : 'a domestic'} ${ROLE_WORDS[lot.player.role] ?? lot.player.role} · Suggested max: ${formatLakh(suggestedMax)}.`
                              : `Min 18 reached (${me.squadSize}/25) · ${7 - Math.max(0, me.squadSize - 18)} optional slots left · Suggested max: ${formatLakh(suggestedMax)}.`}
                      </p>
                      {buzz ? <p className="mt-1 font-medium text-ink">{buzz}</p> : null}
                      {players ? (
                        <p className="mt-1 text-[11px] text-ink-faint">
                          {(['BAT', 'WK', 'AR', 'PACE', 'SPIN'] as const)
                            .map((r) => {
                              const n = players.filter(
                                (p) => p.franchiseId === myFranchise && p.player.role === r,
                              ).length;
                              return `${r} ${n}`;
                            })
                            .join(' · ')}
                        </p>
                      ) : null}
                    </div>
                  );
                })()
              : null}
          </div>
          <ArenaPanel
            key={lot.lotId}
            record={lot.arenaRecord}
            role={lot.player.role}
            team={(id) => team(id)?.name ?? `Franchise ${id}`}
          />
        </div>
      ) : view.finished ? (
        <div className="space-y-3 py-4">
          <p className="text-lg">
            The auction is over.
            {view.fills ? ` ${view.fills} places were filled from unsold players.` : ''}
          </p>
          {me ? (
            <div className="rounded-xl bg-night-800/60 p-3 text-xs ring-1 ring-night-700/80">
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="font-semibold text-gold-300">Post-Auction Squad Summary</p>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard?.writeText(
                      `IPL Auction Squad: ${me.squadSize}/25 players · ${me.overseas}/8 OS · ${formatLakh(me.purse)} left`,
                    )
                  }
                  className="rounded-md bg-night-700 px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-night-600"
                >
                  Copy
                </button>
              </div>
              <p className="text-ink-muted">
                Squad: <span className="font-semibold text-ink">{me.squadSize}/25</span> · Overseas:{' '}
                <span className="font-semibold text-ink">{me.overseas}/8</span> · Remaining purse:{' '}
                <span className="font-semibold text-gold-300">{formatLakh(me.purse)}</span>
                {/* No grade before the squad is filled: it would judge an unfinished squad. */}
                {me.squadSize >= 18 ? (
                  <>
                    {' '}
                    · Grade: <span className="font-semibold text-ink">A (Ready for Season)</span>
                  </>
                ) : null}
              </p>
            </div>
          ) : null}
          <ContinueButton onContinue={onContinue} />
        </div>
      ) : (
        <div className="flex flex-col gap-4 py-2">
          {view.last
            ? (() => {
                const buyer =
                  view.last.franchiseId !== null ? team(view.last.franchiseId) : undefined;
                const sold = view.last.franchiseId !== null && view.last.price !== null;
                const wonByMe = sold && view.last.franchiseId === myFranchise;
                return (
                  <div
                    className={`relative overflow-hidden rounded-xl p-6 text-center ring-1 ${
                      sold
                        ? 'bg-emerald-950/75 ring-good/50 shadow-lg shadow-good/10'
                        : 'bg-night-800/80 ring-night-700'
                    }`}
                    data-testid="last-result"
                  >
                    {sold ? (
                      <div
                        className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
                        aria-hidden="true"
                      >
                        {Array.from({ length: 48 }, (_, idx) => {
                          const colors = [
                            'bg-gold-400 h-3 w-2',
                            'bg-good h-2.5 w-1.5',
                            'bg-sky-400 h-3 w-2',
                            'bg-rose-400 h-2 w-2',
                            'bg-white/80 h-3 w-1.5',
                            'bg-purple-400 h-2.5 w-2',
                          ];
                          const left = `${((idx * 2.04) % 98) + 1}%`;
                          const delay = `${((idx * 0.13) % 1.4).toFixed(2)}s`;
                          return (
                            <span
                              key={`confetti-${left}`}
                              className={`confetti-piece absolute top-0 rounded-sm ${colors[idx % colors.length]}`}
                              style={{ left, animationDelay: delay }}
                            />
                          );
                        })}
                      </div>
                    ) : null}
                    {sold ? (
                      <div className="relative z-10 flex flex-col items-center gap-2">
                        <p className="text-4xl font-black tracking-wider text-good">SOLD!</p>
                        <p className="text-xl font-bold text-ink">{view.last.name}</p>
                        {view.last.price !== null ? (
                          <p className="text-2xl font-extrabold tabular-nums text-gold-400">
                            {formatLakh(view.last.price)}
                          </p>
                        ) : null}
                        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                          {buyer ? (
                            <FranchiseBadge
                              shortCode={buyer.shortCode}
                              name={buyer.name}
                              colour={buyer.primaryColour}
                            />
                          ) : null}
                          <span className="text-sm font-semibold text-ink">
                            {buyer?.name ?? 'Franchise'}
                          </span>
                          {wonByMe ? (
                            <span className="rounded-full bg-gold-400/20 px-2.5 py-0.5 text-xs font-bold text-gold-300">
                              Signed for your squad!
                            </span>
                          ) : null}
                          {view.last.rtm ? (
                            <span className="rounded-full bg-gold-400/20 px-2 py-0.5 text-xs font-semibold text-gold-300">
                              RTM
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ) : (
                      <div className="relative z-10 flex flex-col items-center gap-1">
                        <span className="rounded-full bg-night-700 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-ink-muted">
                          Unsold
                        </span>
                        <p className="text-2xl font-extrabold tracking-tight text-ink">
                          {view.last.name}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()
            : null}
          <p className="flex items-center gap-2 text-sm text-ink-muted">
            <span className="h-2 w-2 animate-pulse rounded-full bg-gold-400" aria-hidden="true" />
            Next player coming up…
          </p>
        </div>
      )}
    </section>
  );
}

/** The right-to-match steps (P2-04): what is happening, and the buttons for whoever acts now. */
function RtmBox({
  view,
  teams,
  myFranchise,
  onDecide,
  onRaise,
}: {
  view: AuctionView;
  players?: Array<{ franchiseId: number | null; player: { role: string } }> | undefined;
  teams: Team[];
  myFranchise: number | null;
  onDecide: (use: boolean) => void;
  onRaise: (amount: number | null) => void;
}) {
  const r = view.lot?.rtm;
  const option = rtmOption(view, myFranchise);
  const [amount, setAmount] = useState(option?.act === 'RAISE' ? String(option.min) : '');
  if (!r || !option) return null;
  const name = (id: number) => teams.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const holder = name(r.holderId);
  const winner = name(r.winnerId);
  const text =
    r.step === 'OFFER'
      ? `${holder} released this player and may use a right-to-match card to match ${winner}’s ${formatLakh(r.price)}.`
      : r.step === 'RAISE'
        ? `${holder} will match. ${winner} may raise once.`
        : `${winner} raised to ${formatLakh(r.price)}. ${holder} may match it.`;
  const raise = Number(amount);
  const raiseOk =
    option.act === 'RAISE' && Number.isInteger(raise) && raise >= option.min && raise <= option.max;
  return (
    <fieldset
      className="flex flex-col gap-3 rounded-xl bg-gold-400/10 p-4 ring-1 ring-gold-400/40"
      data-testid="rtm-box"
    >
      <legend className="float-left mb-1 font-semibold text-gold-300">Right to match</legend>
      <p data-testid="rtm-text">{text}</p>
      {option.act === 'DECIDE' ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onDecide(true)} data-testid="rtm-use">
            {option.step === 'OFFER'
              ? `Use RTM at ${formatLakh(option.price)}`
              : `Match ${formatLakh(option.price)}`}
          </Button>
          <Button variant="secondary" onClick={() => onDecide(false)} data-testid="rtm-pass">
            Pass
          </Button>
        </div>
      ) : null}
      {option.act === 'RAISE' ? (
        <div className="flex flex-col gap-2">
          <TextField
            label="Your one final raise, in lakh"
            type="number"
            inputMode="numeric"
            min={option.min}
            max={option.max}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            hint={`From ${formatLakh(option.min)} to ${formatLakh(option.max)}. ${holder} can then match it.`}
            data-testid="rtm-raise-input"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!raiseOk}
              onClick={() => raiseOk && onRaise(raise)}
              data-testid="rtm-raise"
            >
              {raiseOk ? `Raise to ${formatLakh(raise)}` : 'Raise'}
            </Button>
            <Button variant="secondary" onClick={() => onRaise(null)} data-testid="rtm-no-raise">
              No raise
            </Button>
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}

/**
 * The auction is over and the squads are being filled. The room moves on by itself; the button asks
 * the server to finish now and keeps asking until the trade window is open.
 */
function ContinueButton({ onContinue }: { onContinue: () => Promise<boolean> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'slow'>('idle');
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const go = async () => {
    setState('busy');
    for (let i = 0; i < 15 && shown.current; i++) {
      // Open already, but this page missed it: load the room afresh.
      if (await onContinue().catch(() => false)) return window.location.reload();
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (shown.current) setState('slow');
  };
  return (
    <div className="flex flex-col items-start gap-2">
      <Button busy={state === 'busy'} onClick={() => void go()}>
        Continue to trade window
      </Button>
      <p className="text-sm text-ink-muted" role="status">
        {state === 'slow'
          ? 'This is taking longer than usual. Your auction is saved: press Continue to try again.'
          : 'Filling the squads. The trade window opens in a few seconds.'}
      </p>
    </div>
  );
}
