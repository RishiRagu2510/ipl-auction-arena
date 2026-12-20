// Squad boards (P1-12): every franchise's players and prices, yours first.
import type { SquadsResponse } from '@arena/contracts';
import { FranchiseBadge } from '@arena/ui';
import { formatLakh } from '../client';
import type { Team } from './panel';
import type { AuctionView } from './state';

const ROLE_STYLE: Record<string, string> = {
  BAT: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
  WK: 'bg-purple-500/15 text-purple-300 ring-purple-500/30',
  AR: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  PACE: 'bg-orange-500/15 text-orange-300 ring-orange-500/30',
  SPIN: 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30',
};

export function SquadBoards({
  view,
  squads,
  teams,
  myFranchise,
  owners,
}: {
  view: AuctionView;
  squads: SquadsResponse['franchises'];
  teams: Team[];
  myFranchise: number | null;
  owners?: Map<number, string>;
}) {
  const order = [...view.franchises].sort((a, b) =>
    a.franchiseId === myFranchise
      ? -1
      : b.franchiseId === myFranchise
        ? 1
        : a.franchiseId - b.franchiseId,
  );
  return (
    <section
      aria-labelledby="squads-heading"
      className="rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700"
    >
      <h2 id="squads-heading" className="mb-3 text-lg font-bold">
        Purses and squads
      </h2>
      <ul className="flex flex-col gap-2">
        {order.map((f) => {
          const t = teams.find((x) => x.franchiseId === f.franchiseId);
          const players = squads.find((s) => s.franchiseId === f.franchiseId)?.players ?? [];
          const isMe = f.franchiseId === myFranchise;
          const isLeader = view.lot?.current?.franchiseId === f.franchiseId;
          const pursePct = Math.max(0, Math.min(100, (f.purse / 12000) * 100));
          return (
            <li key={f.franchiseId}>
              <details
                className={`group rounded-xl bg-night-800 ring-1 open:ring-night-500 ${
                  isMe ? 'ring-gold-400/50' : isLeader ? 'ring-good/50' : 'ring-night-700'
                }`}
              >
                <summary className="cursor-pointer list-none px-3 py-2.5">
                  <div className="flex items-center gap-2.5">
                    {t ? (
                      <FranchiseBadge
                        shortCode={t.shortCode}
                        name={t.name}
                        colour={t.primaryColour}
                        size="sm"
                      />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-sm">
                        {isMe ? (
                          <span className="font-semibold text-gold-300">
                            {owners?.get(f.franchiseId)
                              ? `${owners.get(f.franchiseId)} (You)`
                              : 'You'}
                          </span>
                        ) : f.isBot ? (
                          <span className="text-ink-faint">Bot</span>
                        ) : (
                          <span className="text-ink">
                            {owners?.get(f.franchiseId) ?? t?.shortCode ?? 'Owner'}
                          </span>
                        )}
                        <span className="text-ink-faint">·</span>
                        <span className="text-xs text-ink-muted">
                          {f.squadSize}/25 · {f.overseas}/8 OS
                        </span>
                        {f.rtmCards ? (
                          <span
                            className="text-xs text-ink-muted"
                            data-testid={`rtm-cards-${f.franchiseId}`}
                          >
                            <span aria-hidden="true">· {f.rtmCards} RTM</span>
                            <span className="sr-only">
                              , {f.rtmCards} right-to-match {f.rtmCards === 1 ? 'card' : 'cards'}
                            </span>
                          </span>
                        ) : null}
                        {isLeader ? (
                          <span className="rounded-full bg-good/15 px-1.5 py-0.5 text-[10px] font-semibold text-good">
                            Lead
                          </span>
                        ) : null}
                      </div>
                      <div
                        className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-night-700"
                        aria-hidden="true"
                      >
                        <div
                          className={`h-full rounded-full ${isMe ? 'bg-gold-400' : 'bg-gold-400/60'}`}
                          style={{ width: `${pursePct}%` }}
                        />
                      </div>
                    </div>
                    <span
                      className="shrink-0 text-sm font-semibold tabular-nums text-gold-300"
                      data-testid={`purse-${f.franchiseId}`}
                    >
                      {formatLakh(f.purse)}
                    </span>
                  </div>
                </summary>
                {players.length ? (
                  <div className="border-t border-night-700 px-3 py-2.5">
                    <div className="mb-2 flex flex-wrap gap-1.5 text-[11px] text-ink-muted">
                      {(['BAT', 'WK', 'AR', 'PACE', 'SPIN'] as const).map((role) => {
                        const count = players.filter((p) => p.role === role).length;
                        if (!count) return null;
                        return (
                          <span
                            key={role}
                            className={`rounded px-1.5 py-0.5 font-medium ring-1 ${ROLE_STYLE[role] ?? 'bg-night-900 text-ink-muted ring-night-700'}`}
                          >
                            {count} {role}
                          </span>
                        );
                      })}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-night-700 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                            <th className="py-1.5 pr-2">Player</th>
                            <th className="px-2 py-1.5">Role</th>
                            <th className="py-1.5 pl-2 text-right">Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-night-700/50">
                          {[...players]
                            .sort((a, b) => b.price - a.price)
                            .map((p) => (
                              <tr key={p.playerId} className="hover:bg-night-900/50">
                                <td className="py-1.5 pr-2">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-medium text-ink">{p.name}</span>
                                    {p.isOverseas ? (
                                      <span className="shrink-0 rounded bg-gold-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-gold-300">
                                        OS
                                      </span>
                                    ) : null}
                                    {p.source === 'RTM' ||
                                    p.source === 'RETAINED' ||
                                    p.source === 'FILL' ? (
                                      <span className="shrink-0 rounded bg-night-700 px-1.5 py-0.5 text-[10px] text-ink-muted">
                                        {p.source === 'RETAINED'
                                          ? 'Kept'
                                          : p.source === 'FILL'
                                            ? 'Fill'
                                            : 'RTM'}
                                      </span>
                                    ) : null}
                                  </div>
                                </td>
                                <td className="px-2 py-1.5">
                                  <span
                                    className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${ROLE_STYLE[p.role] ?? 'bg-night-900 text-ink-muted ring-night-700'}`}
                                  >
                                    {p.role}
                                  </span>
                                </td>
                                <td className="py-1.5 pl-2 text-right font-medium tabular-nums text-ink-muted">
                                  {formatLakh(p.price)}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <p className="border-t border-night-700 px-3 py-2 text-sm text-ink-faint">
                    No players yet.
                  </p>
                )}
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
