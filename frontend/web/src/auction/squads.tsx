// Squad boards (P1-12): every franchise's players and prices, yours first.
import type { SquadsResponse } from '@arena/contracts';
import { FranchiseBadge } from '@arena/ui';
import { formatLakh } from '../client';
import type { Team } from './panel';
import type { AuctionView } from './state';

export function SquadBoards({
  view,
  squads,
  teams,
  myFranchise,
}: {
  view: AuctionView;
  squads: SquadsResponse['franchises'];
  teams: Team[];
  myFranchise: number | null;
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
          return (
            <li key={f.franchiseId}>
              <details className="group rounded-xl bg-night-800 ring-1 ring-night-700 open:ring-night-500">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2">
                  {t ? (
                    <FranchiseBadge
                      shortCode={t.shortCode}
                      name={t.name}
                      colour={t.primaryColour}
                      size="sm"
                    />
                  ) : null}
                  <span className="flex-1 text-sm">
                    {f.franchiseId === myFranchise ? (
                      <span className="font-semibold text-gold-300">You · </span>
                    ) : f.isBot ? (
                      <span className="text-ink-faint">Bot · </span>
                    ) : null}
                    <span className="text-ink-muted">
                      {f.squadSize} {f.squadSize === 1 ? 'player' : 'players'} · {f.overseas}{' '}
                      overseas
                    </span>
                    {f.rtmCards ? (
                      <span className="text-ink-muted" data-testid={`rtm-cards-${f.franchiseId}`}>
                        {' '}
                        · {f.rtmCards} RTM {f.rtmCards === 1 ? 'card' : 'cards'}
                      </span>
                    ) : null}
                  </span>
                  <span
                    className="font-semibold text-gold-300"
                    data-testid={`purse-${f.franchiseId}`}
                  >
                    {formatLakh(f.purse)}
                  </span>
                </summary>
                {players.length ? (
                  <ul className="border-t border-night-700 px-3 py-2 text-sm">
                    {players.map((p) => (
                      <li key={p.playerId} className="flex justify-between py-0.5">
                        <span>
                          {p.name}
                          <span className="ml-2 text-xs text-ink-faint">
                            {p.role}
                            {p.isOverseas ? ' · OS' : ''}
                            {p.source === 'FILL' ? ' · fill' : ''}
                            {p.source === 'RTM' ? ' · RTM' : ''}
                            {p.source === 'RETAINED' ? ' · kept' : ''}
                          </span>
                        </span>
                        <span className="text-ink-muted">{formatLakh(p.price)}</span>
                      </li>
                    ))}
                  </ul>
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
