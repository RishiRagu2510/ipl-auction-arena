// The league's trophy cabinet (P4-08; docs/adr/0048). This league's own matches only; never real
// IPL statistics.
import type { TrophyCabinet } from '@arena/contracts';
import { Card } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { AWARD_WORDS } from '../season/share';
import { TeamBadge } from '../season/team-badge';
import { PlayerLink } from './players';

export const useTrophies = (leagueId: string) =>
  useQuery({ queryKey: ['trophies', leagueId], queryFn: () => api.trophies(leagueId) }).data;

/** Titles by franchise, and every finished season's champion and awards side by side. */
export function TrophyCabinetCard({ leagueId }: { leagueId: string }) {
  const teams = useFranchises();
  const name = (id: number) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const t = useTrophies(leagueId);
  if (!t?.seasons.length) return null;
  return (
    <Card>
      <div className="flex flex-col gap-4 text-sm" data-testid="trophy-cabinet">
        <h2 className="text-lg font-bold">Trophy cabinet</h2>
        <ul className="flex flex-wrap gap-3">
          {t.titles.map((x) => (
            <li
              key={x.franchiseId}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 ring-1 ${x.champion ? 'bg-gold-400/10 ring-gold-400/40' : 'bg-night-800/70 ring-night-700'}`}
            >
              <TeamBadge id={x.franchiseId} />
              <span>
                <span className="block font-semibold">{name(x.franchiseId)}</span>
                <span className="block text-xs text-ink-muted">
                  {[
                    ...(x.champion
                      ? [`${x.champion} ${x.champion === 1 ? 'title' : 'titles'}`]
                      : []),
                    ...(x.runnerUp ? [`${x.runnerUp} runner-up`] : []),
                  ].join(' · ')}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {t.seasons.map((s) => (
            <SeasonTrophies key={s.seasonNo} s={s} name={name} />
          ))}
        </ul>
      </div>
    </Card>
  );
}

function SeasonTrophies({
  s,
  name,
}: {
  s: TrophyCabinet['seasons'][number];
  name: (id: number) => string;
}) {
  const champion = s.awards.find((a) => a.award === 'CHAMPION');
  return (
    <li className="rounded-2xl bg-night-800/70 p-4 ring-1 ring-night-700">
      <h3 className="text-xs font-semibold text-gold-300">Season {s.seasonNo}</h3>
      {champion ? (
        <p className="mt-2 flex items-center gap-3">
          <Trophy size={22} className="shrink-0 text-gold-400" aria-hidden="true" />
          <TeamBadge id={champion.franchiseId} />
          <span>
            <span className="block text-base font-bold leading-tight">
              {name(champion.franchiseId)}
            </span>
            <span className="block text-xs text-ink-muted">{AWARD_WORDS.CHAMPION}</span>
          </span>
        </p>
      ) : null}
      <dl className="mt-3 flex flex-col divide-y divide-night-700/50 border-t border-night-700/50">
        {s.awards
          .filter((a) => a.award !== 'CHAMPION')
          .map((a) => (
            <div
              key={`${a.award}-${a.playerId ?? a.franchiseId}`}
              className="flex items-center justify-between gap-3 py-2"
            >
              <dt className="shrink-0 text-xs text-ink-muted">{AWARD_WORDS[a.award]}</dt>
              <dd className="flex min-w-0 items-center gap-2 text-right font-semibold">
                {a.playerId !== null && a.name ? (
                  <>
                    <PlayerLink playerId={a.playerId}>{a.name}</PlayerLink>
                    <span className="sr-only">, {name(a.franchiseId)}</span>
                  </>
                ) : (
                  name(a.franchiseId)
                )}
                <TeamBadge id={a.franchiseId} />
              </dd>
            </div>
          ))}
      </dl>
    </li>
  );
}
