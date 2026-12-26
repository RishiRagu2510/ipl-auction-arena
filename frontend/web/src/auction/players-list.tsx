// The room's players list (owner request, 20 December 2026): Upcoming (in the exact lot order, owner
// decision), Sold and Unsold, grouped by auction set, with a name search, a role filter and an
// overseas switch. Prices: base price for upcoming and unsold, price and buyer for sold.
import type { AuctionPlayersResponse, Role } from '@arena/contracts';
import { FranchiseBadge } from '@arena/ui';
import { type KeyboardEvent, useId, useRef, useState } from 'react';
import { formatLakh } from '../client';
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
const ROLE_SHORT: Record<Role, string> = {
  BAT: 'Batter',
  WK: 'Keeper',
  AR: 'All-rounder',
  PACE: 'Fast bowler',
  SPIN: 'Spinner',
};

const ROLE_STYLE: Record<Role, string> = {
  BAT: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
  WK: 'bg-purple-500/15 text-purple-300 ring-purple-500/30',
  AR: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  PACE: 'bg-orange-500/15 text-orange-300 ring-orange-500/30',
  SPIN: 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30',
};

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
      <div role="tablist" aria-label="Players by status" className="mb-3 flex flex-wrap gap-1">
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
            className={`min-h-11 rounded-lg px-3 py-2 text-sm font-semibold ${tab === t.id ? 'bg-gold-400 text-night-950' : 'bg-night-800 text-ink-muted hover:text-ink'}`}
          >
            {t.label} {counts[t.id]}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <label className="flex w-full min-w-0 flex-col gap-1 text-sm">
          <span className="text-ink-muted">Search</span>
          <input
            type="search"
            value={filter.query}
            onChange={(e) => setFilter({ ...filter, query: e.target.value })}
            placeholder="Player name"
            className="min-h-11 w-full min-w-0 rounded-xl bg-night-800 px-3 text-ink ring-1 ring-night-600 placeholder:text-ink-faint focus:ring-2 focus:ring-gold-400 focus:outline-none"
            data-testid="players-search"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ink-muted">Role</span>
          <select
            value={filter.role}
            onChange={(e) => setFilter({ ...filter, role: e.target.value as Role | 'ALL' })}
            className="min-h-11 rounded-xl bg-night-800 px-3 text-ink ring-1 ring-night-600 focus:ring-2 focus:ring-gold-400 focus:outline-none"
          >
            {ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={filter.overseasOnly}
            onChange={(e) => setFilter({ ...filter, overseasOnly: e.target.checked })}
            className="size-5 accent-gold-400"
          />
          Overseas only
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          <input
            type="checkbox"
            checked={shortlistedOnly}
            onChange={(e) => setShortlistedOnly(e.target.checked)}
            className="size-5 accent-gold-400"
          />
          ★ Shortlisted
        </label>
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${tab}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the scrolling list must be reachable by keyboard
        tabIndex={0}
        className="max-h-[32rem] overflow-y-auto pr-1"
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
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-night-700 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                      <th className="py-1.5 pr-2">Player</th>
                      <th className="px-2 py-1.5">Role</th>
                      <th className="py-1.5 pl-2 text-right">{tab === 'SOLD' ? 'Sold' : 'Base'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-night-700/50">
                    {g.players.map((e) => {
                      const buyer = team(e.franchiseId);
                      return (
                        <tr
                          key={e.player.playerId}
                          className={
                            e.status === 'ON_BLOCK' ? 'bg-gold-400/10' : 'hover:bg-night-800/60'
                          }
                        >
                          <td className="py-1.5 pr-2">
                            <div className="flex items-center gap-1.5">
                              {tab === 'UPCOMING' ? (
                                <button
                                  type="button"
                                  aria-label={
                                    watchlist.has(e.player.playerId)
                                      ? `Remove ${e.player.name} from shortlist`
                                      : `Shortlist ${e.player.name}`
                                  }
                                  onClick={() => watchlist.toggle(e.player.playerId)}
                                  className={`-my-1 -ml-2 grid size-7 shrink-0 place-items-center text-lg ${watchlist.has(e.player.playerId) ? 'text-gold-300' : 'text-ink-faint hover:text-gold-300'}`}
                                >
                                  {watchlist.has(e.player.playerId) ? '★' : '☆'}
                                </button>
                              ) : null}
                              <span className="font-medium text-ink">{e.player.name}</span>
                              {e.player.isOverseas ? (
                                <span className="shrink-0 rounded bg-gold-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-gold-300">
                                  OS
                                </span>
                              ) : null}
                              {e.status === 'ON_BLOCK' ? (
                                <span className="shrink-0 rounded bg-good/15 px-1.5 py-0.5 text-[10px] font-semibold text-good">
                                  Live
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${ROLE_STYLE[e.player.role]}`}
                            >
                              {ROLE_SHORT[e.player.role]}
                            </span>
                          </td>
                          <td className="py-1.5 pl-2 text-right">
                            <span className="inline-flex items-center justify-end gap-1.5">
                              {e.status === 'SOLD' && buyer ? (
                                <>
                                  <FranchiseBadge
                                    shortCode={buyer.shortCode}
                                    name={buyer.name}
                                    colour={buyer.primaryColour}
                                    size="sm"
                                  />
                                  {e.franchiseId === myFranchise ? (
                                    <span className="text-xs text-gold-300">You</span>
                                  ) : null}
                                  <span className="whitespace-nowrap font-semibold tabular-nums text-gold-300">
                                    {formatLakh(e.price ?? 0)}
                                    {e.rtm ? ' (RTM)' : ''}
                                  </span>
                                </>
                              ) : (
                                <span className="whitespace-nowrap tabular-nums text-ink-muted">
                                  {formatLakh(e.player.basePrice)}
                                </span>
                              )}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
