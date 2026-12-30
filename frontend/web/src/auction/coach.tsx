// The squad coach under the Bid button (docs/adr/0078): Gemini's view of the player on the block, from the
// server. When it has none, a simple rule stands in and says that it is one. Advice only; the server's
// own limits decide every bid.
import type { AuctionAdvice, Role } from '@arena/contracts';
import { type PositionNeed, positionNeeds, positionOf } from '@arena/rules';
import { useQuery } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { api, formatLakh } from '../client';
import { ROLE_WORDS } from '../player-tags';
import type { AuctionView } from './state';

type Lot = NonNullable<AuctionView['lot']>;
type Me = AuctionView['franchises'][number];

/** One and a half times an even share of the purse, keeping ₹30 L for every place still to fill. */
export function suggestedMax(me: Pick<Me, 'purse' | 'squadSize'>, basePrice: number): number {
  const safe = Math.max(0, me.purse - 30 * Math.max(0, 18 - (me.squadSize + 1)));
  const share = Math.round(((safe / Math.max(1, 18 - me.squadSize)) * 1.5) / 25) * 25;
  return Math.min(safe, Math.max(basePrice, share));
}

const GREEN = 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40';
const AMBER = 'bg-amber-500/15 text-amber-300 ring-amber-500/40';
const RED = 'bg-rose-500/15 text-rose-300 ring-rose-500/40';

/** The word on the badge, at the price as it stands. */
export function verdict(
  a: Pick<NonNullable<AuctionAdvice['advice']>, 'call' | 'stopAt'>,
  now: number,
): [string, string] {
  if (a.call === 'SKIP' || a.stopAt === null) return ['Leave him', RED];
  if (now > a.stopAt) return ['Stop here', AMBER];
  return a.call === 'BUY' ? ['Go for him', GREEN] : ['Only at a good price', AMBER];
}

const PLACE: Record<PositionNeed['key'], string> = {
  TOP: 'Top order',
  KEEPER: 'Keeper',
  MIDDLE: 'Middle order',
  BOWLERS: 'Bowlers',
};
const batsAt = (p: PositionNeed) => (p.from === p.to ? `${p.from}` : `${p.from} to ${p.to}`);

/** Where he would play in my side, and whether that place is taken. */
export function positionLine(name: string, p: PositionNeed): string {
  const where = `${name} would bat ${batsAt(p)} (${PLACE[p.key].toLowerCase()})`;
  const free = p.places - p.have;
  if (p.state === 'OPEN')
    return `${where}. You have ${p.have} of ${p.places}: ${free} ${free === 1 ? 'place' : 'places'} still open.`;
  return p.state === 'COVER'
    ? `${where}, but that position is filled: ${p.have} of ${p.places}. Buy him only as a reserve.`
    : `${where}, but you have ${p.have} players for ${p.places} ${p.places === 1 ? 'place' : 'places'} already. You do not need him.`;
}

const WHY: Record<NonNullable<AuctionAdvice['why']>, string> = {
  OFF: 'The AI is not switched on.',
  LIMIT: 'The AI has reached its limit for now.',
  FAILED: 'The AI did not answer in time.',
};

export function Coach({
  leagueId,
  lot,
  me,
  mine,
  live,
}: {
  leagueId: string;
  lot: Lot;
  me: Me;
  mine: readonly Role[];
  /** The auction is running and this page is connected to it. */
  live: boolean;
}) {
  const now = lot.current?.amount ?? lot.player.basePrice;
  const full = me.squadSize >= 25;
  const overseasFull = lot.player.isOverseas && me.overseas >= 8;
  const blocked = full || overseasFull;
  const q = useQuery({
    queryKey: ['advice', leagueId, lot.lotId],
    queryFn: () => api.auctionAdvice(leagueId),
    enabled: live && !blocked && !lot.rtm,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  // An answer that came as the next player did is about somebody else.
  const reply = q.data?.lotId === lot.lotId ? q.data : undefined;
  const ai = reply?.advice ?? null;
  const thinking = q.isFetching;
  const rule = suggestedMax(me, lot.player.basePrice);
  const need = 18 - me.squadSize;
  const place = positionOf(lot.player.role, mine);
  const [word, look] = blocked
    ? ['Leave him', RED]
    : ai
      ? verdict(ai, now)
      : now > rule
        ? ['Over budget', AMBER]
        : place.state === 'FULL'
          ? ['Position full', AMBER]
          : place.state === 'COVER'
            ? ['Only as a reserve', AMBER]
            : ['Fills a gap', GREEN];
  const stop = blocked ? null : ai ? ai.stopAt : rule;
  const facts = full
    ? 'Your squad is full (25/25).'
    : overseasFull
      ? 'You have 8 overseas players, the most allowed.'
      : need > 0
        ? `${need} more ${need === 1 ? 'player' : 'players'} to reach 18. ${lot.player.name} adds ${lot.player.isOverseas ? 'an overseas' : 'a domestic'} ${ROLE_WORDS[lot.player.role].toLowerCase()}.`
        : `18 reached: ${25 - me.squadSize} optional places left.`;
  return (
    <div
      className="flex flex-col gap-2 rounded-xl bg-night-800/60 p-3 text-xs ring-1 ring-night-700"
      data-testid="coach"
      data-guide="coach"
    >
      <div className="flex min-h-7 flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 font-semibold text-gold-300">
          {ai || thinking ? <Sparkles size={14} aria-hidden="true" /> : null}
          {ai || thinking ? 'AI Squad Coach' : 'Squad guide'}
        </span>
        {thinking ? (
          <span className="text-ink-muted">Thinking…</span>
        ) : (
          <>
            <span className={`rounded-md px-2 py-0.5 font-semibold ring-1 ${look}`}>{word}</span>
            {stop === null ? null : (
              <span className="ml-auto text-ink-muted">
                Stop at <span className="text-sm font-bold text-ink">{formatLakh(stop)}</span>
              </span>
            )}
          </>
        )}
      </div>
      {ai?.reason ? <p className="text-sm text-ink">{ai.reason}</p> : null}
      {full ? null : (
        <p
          className={place.state === 'OPEN' ? 'text-emerald-300' : 'font-semibold text-amber-300'}
          data-testid="position"
        >
          {positionLine(lot.player.name, place)}
        </p>
      )}
      <ul className="flex flex-wrap gap-1.5" aria-label="Positions in your side">
        {positionNeeds(mine).map((p) => (
          <li
            key={p.key}
            className={`rounded-md px-2 py-1 ring-1 ${p.key === place.key ? 'ring-gold-400/70' : 'ring-night-700'} ${p.state === 'OPEN' ? 'text-ink' : 'text-ink-muted'}`}
          >
            {PLACE[p.key]} ({batsAt(p)}):{' '}
            <span className="font-semibold tabular-nums">
              {p.have}/{p.places}
            </span>
            {p.state === 'OPEN' ? '' : ' filled'}
          </li>
        ))}
      </ul>
      <p className="text-ink-muted">{facts}</p>
      {ai ? (
        <p className="text-ink-muted">Advice from Google Gemini. It can be wrong; you decide.</p>
      ) : !thinking && !blocked ? (
        <p className="text-ink-muted">
          {reply?.why ? `${WHY[reply.why]} ` : ''}This is a simple budget rule, not AI.
        </p>
      ) : null}
    </div>
  );
}
