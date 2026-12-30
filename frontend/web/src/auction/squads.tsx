// Squad boards (P1-12): every franchise's players and prices, yours first.
import type { SquadsResponse } from '@arena/contracts';
import { FranchiseBadge } from '@arena/ui';
import { formatLakh } from '../client';
import { PlainTag, PlayerName, RoleTag } from '../player-tags';
import type { Team } from './panel';
import type { AuctionView } from './state';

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
  // The bars compare the purses: the season's purse, or the largest there is.
  const most = Math.max(12000, ...view.franchises.map((f) => f.purse));
  return (
    <section
      aria-labelledby="squads-heading"
      data-guide="squads"
      className="rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700"
    >
      <h2 id="squads-heading" className="mb-3 text-lg font-bold">
        Purses and squads
      </h2>
      <ul className="flex flex-col gap-1.5">
        {order.map((f) => {
          const t = teams.find((x) => x.franchiseId === f.franchiseId);
          const players = squads.find((s) => s.franchiseId === f.franchiseId)?.players ?? [];
          const isMe = f.franchiseId === myFranchise;
          const isLeader = view.lot?.current?.franchiseId === f.franchiseId;
          const pursePct = Math.max(0, Math.min(100, (f.purse / most) * 100));
          return (
            <li key={f.franchiseId}>
              <details
                className={`group rounded-xl bg-night-800 ring-1 open:ring-night-500 ${
                  isMe ? 'ring-gold-400/50' : isLeader ? 'ring-good/50' : 'ring-night-700'
                }`}
              >
                <summary className="cursor-pointer list-none px-3 py-2">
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
                      <p className="flex items-center gap-1.5 text-sm font-semibold">
                        <span
                          className={`truncate ${isMe ? 'text-gold-300' : f.isBot ? 'text-ink-muted' : ''}`}
                        >
                          {isMe
                            ? owners?.get(f.franchiseId)
                              ? `${owners.get(f.franchiseId)} (You)`
                              : 'You'
                            : f.isBot
                              ? 'Bot'
                              : (owners?.get(f.franchiseId) ?? t?.shortCode ?? 'Owner')}
                        </span>
                        {isLeader ? (
                          <span className="shrink-0 rounded-full bg-good/15 px-2 py-0.5 text-[10px] text-good">
                            Leads
                          </span>
                        ) : null}
                      </p>
                      <p className="flex flex-wrap gap-x-3 text-xs tabular-nums text-ink-muted">
                        <span>{f.squadSize}/25 players</span>
                        <span>{f.overseas}/8 overseas</span>
                        {f.rtmCards ? (
                          <span data-testid={`rtm-cards-${f.franchiseId}`}>
                            <span aria-hidden="true">{f.rtmCards} RTM</span>
                            <span className="sr-only">
                              {f.rtmCards} right-to-match {f.rtmCards === 1 ? 'card' : 'cards'}
                            </span>
                          </span>
                        ) : null}
                      </p>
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
                      className="shrink-0 text-base font-bold tabular-nums text-gold-300"
                      data-testid={`purse-${f.franchiseId}`}
                    >
                      {formatLakh(f.purse)}
                    </span>
                  </div>
                </summary>
                {players.length ? (
                  <div className="border-t border-night-700 px-3 py-2.5">
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {(['BAT', 'WK', 'AR', 'PACE', 'SPIN'] as const).map((role) => {
                        const count = players.filter((p) => p.role === role).length;
                        return count ? <RoleTag key={role} role={role} count={count} /> : null;
                      })}
                    </div>
                    <ul className="flex flex-col divide-y divide-night-700/50 text-sm">
                      {[...players]
                        .sort((a, b) => b.price - a.price)
                        .map((p) => (
                          <li key={p.playerId} className="flex items-center gap-2 py-1.5">
                            <PlayerName p={p} />
                            <span className="ml-auto flex shrink-0 items-center gap-2 font-semibold tabular-nums">
                              {p.source === 'RETAINED' ? (
                                <PlainTag>Kept</PlainTag>
                              ) : p.source === 'FILL' ? (
                                <PlainTag>Fill</PlainTag>
                              ) : p.source === 'RTM' ? (
                                <PlainTag>RTM</PlainTag>
                              ) : null}
                              {formatLakh(p.price)}
                            </span>
                          </li>
                        ))}
                    </ul>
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
