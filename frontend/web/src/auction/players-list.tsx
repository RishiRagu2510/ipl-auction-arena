// The room's players list (owner request, 20 December 2026): Upcoming (in the exact lot order, owner
// decision), Sold and Unsold, grouped by auction set, with a name search, a role filter and an
// overseas switch. Prices: base price for upcoming and unsold, price and buyer for sold.
import type { AuctionPlayersResponse, Role } from '@arena/contracts';
import { FranchiseBadge } from '@arena/ui';
import { type KeyboardEvent, useId, useRef, useState } from 'react';
import { formatLakh } from '../client';
import { PlayerName } from '../player-tags';
import type { Team } from './panel';
import { setName } from './state';
import { useWatchlist } from './watchlist';

type Entry = AuctionPlayersResponse['players'][number];
export type Tab = 'UPCOMING' | 'SOLD' | 'UNSOLD';
export const TABS: { id: Tab; label: string }[] = [
  { id: 'UPCOMING', label: 'Upcoming' },
  { id: 'SOLD', label: 'Sold' },
  { id: 'UNSOLD', label: 'Unsold' },
];
const ROLES: { id: Role | 'ALL'; label: string }[] = [
  { id: 'ALL', label: 'All roles' },
  { id: 'BAT', label: 'Batters' },
  { id: 'WK', label: 'Wicketkeepers' },
  { id: 'AR', label: 'All-rounders' },
  { id: 'PACE', label: 'Fast bowlers' },
  { id: 'SPIN', label: 'Spinners' },
];
/** Which tab a player belongs to: the one on the block counts as upcoming (shown first). */
export function tabOf(e: Entry): Tab {
  return e.status === 'SOLD' ? 'SOLD' : e.status === 'UNSOLD' ? 'UNSOLD' : 'UPCOMING';
}

export interface Filter {
  query: string;
  role: Role | 'ALL';
  overseasOnly: boolean;
}

/** The players of one tab that match the filter, grouped by set in lot order. */
export function playersFor(
  players: readonly Entry[],
  tab: Tab,
  f: Filter,
): { set: number; code: string; players: Entry[] }[] {
  const q = f.query.trim().toLowerCase();
  const groups: { set: number; code: string; players: Entry[] }[] = [];
  for (const e of [...players].sort((a, b) =>
    a.player.auctionSet !== b.player.auctionSet
      ? a.player.auctionSet - b.player.auctionSet
      : a.player.name.localeCompare(b.player.name),
  )) {
    if (tabOf(e) !== tab) continue;
    if (q && !e.player.name.toLowerCase().includes(q)) continue;
    if (f.role !== 'ALL' && e.player.role !== f.role) continue;
    if (f.overseasOnly && !e.player.isOverseas) continue;
    const last = groups.at(-1);
    // Accelerated-round lots come after every set: they form their own group.
    const key = e.round === 2 ? 0 : e.player.auctionSet;
    if (last && last.set === key) last.players.push(e);
    else groups.push({ set: key, code: e.round === 2 ? '' : e.player.setCode, players: [e] });
  }
  return groups;
}

const Chip = ({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: string;
}) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={`min-h-9 rounded-full px-3 text-xs font-semibold ring-1 ${on ? 'bg-gold-400 text-night-950 ring-gold-400' : 'bg-night-800 text-ink-muted ring-night-700 hover:text-ink'}`}
  >
    {children}
  </button>
);

export function PlayersList({
  data,
  teams,
  myFranchise,
}: {
  data: AuctionPlayersResponse | undefined;
  teams: Team[];
  myFranchise: number | null;
}) {
  const [tab, setTab] = useState<Tab>('UPCOMING');
  const watchlist = useWatchlist();
  const [shortlistedOnly, setShortlistedOnly] = useState(false);
  const [filter, setFilter] = useState<Filter>({ query: '', role: 'ALL', overseasOnly: false });
  const id = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const players = data?.players ?? [];
  const counts = Object.fromEntries(
    TABS.map((t) => [t.id, players.filter((p) => tabOf(p) === t.id).length]),
  ) as Record<Tab, number>;
  const shown = shortlistedOnly ? players.filter((p) => watchlist.has(p.player.playerId)) : players;
  const groups = playersFor(shown, tab, filter);
  const team = (fid: number | null) => teams.find((t) => t.franchiseId === fid);

  // Arrow keys move between the tabs (WAI-ARIA tabs pattern).
  const onTabKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + TABS.length) % TABS.length;
    setTab((TABS[next] as (typeof TABS)[number]).id);
    tabRefs.current[next]?.focus();
  };

  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700"
      data-testid="players-list"
    >
      <h2 id={`${id}-heading`} className="mb-3 text-lg font-bold">
        Players
      </h2>
      <div
        role="tablist"
        aria-label="Players by status"
        className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-night-950/60 p-1 ring-1 ring-night-700"
      >
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`${id}-panel`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onTabKey(e, i)}
            className={`min-h-10 rounded-lg px-1 text-sm font-semibold ${tab === t.id ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'}`}
          >
            {t.label} {counts[t.id]}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Search players"
          value={filter.query}
          onChange={(e) => setFilter({ ...filter, query: e.target.value })}
          placeholder="Search players"
          className="min-h-11 min-w-0 flex-1 basis-40 rounded-xl bg-night-800 px-3 text-sm text-ink ring-1 ring-night-600 placeholder:text-ink-muted focus:ring-2 focus:ring-gold-400 focus:outline-none"
          data-testid="players-search"
        />
        <select
          aria-label="Role"
          value={filter.role}
          onChange={(e) => setFilter({ ...filter, role: e.target.value as Role | 'ALL' })}
          className="min-h-11 min-w-0 flex-1 basis-32 rounded-xl bg-night-800 px-3 text-sm text-ink ring-1 ring-night-600 focus:ring-2 focus:ring-gold-400 focus:outline-none"
        >
          {ROLES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <div className="flex w-full gap-2">
          <Chip
            on={filter.overseasOnly}
            onClick={() => setFilter({ ...filter, overseasOnly: !filter.overseasOnly })}
          >
            Overseas only
          </Chip>
          <Chip on={shortlistedOnly} onClick={() => setShortlistedOnly(!shortlistedOnly)}>
            ★ Shortlisted
          </Chip>
        </div>
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${tab}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the scrolling list must be reachable by keyboard
        tabIndex={0}
        className="max-h-[32rem] scroll-pt-12 scroll-pb-6 overflow-y-auto pr-1"
        data-testid={`players-${tab.toLowerCase()}`}
      >
        {tab === 'UNSOLD' && data?.unsoldReturn ? (
          <p className="mb-2 text-sm text-ink-muted">
            Unsold players come up once more in the accelerated round, after the last set.
          </p>
        ) : null}
        {groups.length === 0 ? (
          <p className="text-sm text-ink-faint">
            {players.length === 0
              ? 'The list appears when the auction starts.'
              : 'No players here.'}
          </p>
        ) : (
          groups.map((g) => (
            <div key={`${g.set}-${g.code}`} className="mb-3">
              <h3 className="sticky top-0 bg-night-900 py-1 text-xs font-semibold tracking-wider text-gold-300 uppercase">
                {g.set === 0 ? 'Accelerated round' : `Set ${g.set} · ${setName(g.code)}`}
              </h3>
              <ul className="flex flex-col gap-1 text-sm">
                {g.players.map((e) => {
                  const buyer = team(e.franchiseId);
                  const starred = watchlist.has(e.player.playerId);
                  return (
                    <li
                      key={e.player.playerId}
                      className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${e.status === 'ON_BLOCK' ? 'bg-gold-400/10 ring-1 ring-gold-400/50' : 'bg-night-800/50'}`}
                    >
                      {tab === 'UPCOMING' ? (
                        <button
                          type="button"
                          aria-label={
                            starred
                              ? `Remove ${e.player.name} from shortlist`
                              : `Shortlist ${e.player.name}`
                          }
                          onClick={() => watchlist.toggle(e.player.playerId)}
                          className={`grid size-8 shrink-0 place-items-center rounded-lg text-lg ${starred ? 'text-gold-300' : 'text-ink-muted hover:text-gold-300'}`}
                        >
                          {starred ? '★' : '☆'}
                        </button>
                      ) : null}
                      <PlayerName p={e.player} />
                      <span className="ml-auto flex shrink-0 items-center gap-2 tabular-nums">
                        {e.status === 'ON_BLOCK' ? (
                          <span className="rounded-full bg-good/15 px-2 py-0.5 text-[10px] font-semibold text-good">
                            Live
                          </span>
                        ) : null}
                        {e.status === 'SOLD' && buyer ? (
                          <>
                            <FranchiseBadge
                              shortCode={buyer.shortCode}
                              name={buyer.name}
                              colour={buyer.primaryColour}
                              size="sm"
                            />
                            <span className="text-right font-bold text-gold-300">
                              {formatLakh(e.price ?? 0)}
                              {e.rtm || e.franchiseId === myFranchise ? (
                                <span className="block text-[10px] font-semibold text-ink-muted">
                                  {[
                                    ...(e.franchiseId === myFranchise ? ['You'] : []),
                                    ...(e.rtm ? ['RTM'] : []),
                                  ].join(', ')}
                                </span>
                              ) : null}
                            </span>
                          </>
                        ) : (
                          <span className="font-semibold">{formatLakh(e.player.basePrice)}</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
