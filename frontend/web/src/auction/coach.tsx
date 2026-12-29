// The squad coach under the Bid button: what my squad still needs and a price to stop at. Advice from
// my purse and the places left only; the server's own limits decide.
import type { Role } from '@arena/contracts';
import { formatLakh } from '../client';
import { ROLE_WORDS, RoleTag } from '../player-tags';
import type { AuctionView } from './state';

type Lot = NonNullable<AuctionView['lot']>;
type Me = AuctionView['franchises'][number];

/** One and a half times an even share of the purse, keeping ₹30 L for every place still to fill. */
export function suggestedMax(me: Pick<Me, 'purse' | 'squadSize'>, basePrice: number): number {
  const safe = Math.max(0, me.purse - 30 * Math.max(0, 18 - (me.squadSize + 1)));
  const share = Math.round(((safe / Math.max(1, 18 - me.squadSize)) * 1.5) / 25) * 25;
  return Math.min(safe, Math.max(basePrice, share));
}

export function Coach({ lot, me, mine }: { lot: Lot; me: Me; mine: readonly Role[] }) {
  const max = suggestedMax(me, lot.player.basePrice);
  const now = lot.current?.amount ?? lot.player.basePrice;
  const full = me.squadSize >= 25;
  const overseasFull = lot.player.isOverseas && me.overseas >= 8;
  const [verdict, look] =
    full || overseasFull
      ? ['Skip', 'bg-rose-500/15 text-rose-300 ring-rose-500/40']
      : now <= max
        ? ['Good value', 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40']
        : ['Overpaying', 'bg-amber-500/15 text-amber-300 ring-amber-500/40'];
  const need = 18 - me.squadSize;
  const line = full
    ? 'Squad is full (25/25).'
    : overseasFull
      ? 'Overseas limit reached (8/8): skip overseas players.'
      : need > 0
        ? `${need} more ${need === 1 ? 'player' : 'players'} to reach 18. ${lot.player.name} adds ${lot.player.isOverseas ? 'an overseas' : 'a domestic'} ${ROLE_WORDS[lot.player.role].toLowerCase()}.`
        : `18 reached: ${25 - me.squadSize} optional places left.`;
  const buzz = !lot.current
    ? null
    : now >= 1000
      ? 'Bidding war: past ₹10 Cr.'
      : now >= lot.player.basePrice * 3
        ? 'Hot property: 3 times the base price or more.'
        : null;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-night-800/60 p-3 text-xs ring-1 ring-night-700">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-gold-300">AI Squad Coach</span>
        <span className={`rounded-md px-2 py-0.5 font-semibold ring-1 ${look}`}>{verdict}</span>
        {full || overseasFull ? null : (
          <span className="ml-auto text-ink-muted">
            Stop at <span className="text-sm font-bold text-ink">{formatLakh(max)}</span>
          </span>
        )}
      </div>
      <p className="text-ink-muted">
        {line}
        {buzz ? <span className="font-semibold text-ink"> {buzz}</span> : null}
      </p>
      <p className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-ink-muted">You have</span>
        {(['BAT', 'WK', 'AR', 'PACE', 'SPIN'] as const).map((r) => (
          <RoleTag key={r} role={r} count={mine.filter((x) => x === r).length} />
        ))}
      </p>
    </div>
  );
}
