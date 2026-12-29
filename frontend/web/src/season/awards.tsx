// The season's awards together (docs/adr/0071): the champion, the runner-up and the player awards,
// once the season is over. In the room until the next season starts, and in the season's history.
import type { SeasonTable } from '@arena/contracts';
import { Card, FranchiseBadge } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { Trophy } from 'lucide-react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { useBestPredictors } from './predictions';
import { AWARD_WORDS, awardsShare, awardValue } from './share';
import { ShareLink } from './share-link';
import { TeamOfSeason } from './story-view';

type Award = SeasonTable['awards'][number]['award'];
const PLAYER_AWARDS: Array<{ award: Award; colour: string }> = [
  { award: 'ORANGE_CAP', colour: 'text-orange-300 ring-orange-400/40' },
  { award: 'PURPLE_CAP', colour: 'text-purple-300 ring-purple-400/40' },
  { award: 'MOST_SIXES', colour: 'text-sky-300 ring-sky-400/40' },
  { award: 'MVP', colour: 'text-gold-300 ring-gold-400/40' },
];

export function AwardsCard({
  seasonId,
  withTeam = true,
}: {
  seasonId: string;
  /** The team of the season too; the room has it in its own tab. */
  withTeam?: boolean;
}) {
  const q = useQuery({ queryKey: ['table', seasonId], queryFn: () => api.seasonTable(seasonId) });
  const best = useBestPredictors(seasonId);
  const teams = useFranchises();
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  const name = (id: number) => team(id)?.name ?? `Franchise ${id}`;
  const v = q.data;
  if (!v?.awards.length) return null;
  const champion = v.awards.find((a) => a.award === 'CHAMPION');
  const runnerUp = v.awards.find((a) => a.award === 'RUNNER_UP');
  const t = champion ? team(champion.franchiseId) : undefined;
  return (
    <Card>
      <div className="flex flex-col gap-4" data-testid="awards">
        <h2 className="text-lg font-bold">Season {v.seasonNo}: awards</h2>
        {champion ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl bg-gold-400/10 px-4 py-6 text-center ring-1 ring-gold-400/40">
            <Trophy size={40} className="text-gold-400" aria-hidden="true" />
            <p className="text-sm font-semibold text-gold-300">Champion</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {t ? (
                <FranchiseBadge shortCode={t.shortCode} name={t.name} colour={t.primaryColour} />
              ) : null}
              <p className="text-2xl font-extrabold text-ink">{name(champion.franchiseId)}</p>
            </div>
            {runnerUp ? (
              <p className="text-sm text-ink-muted">Runner-up: {name(runnerUp.franchiseId)}</p>
            ) : null}
          </div>
        ) : null}
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
          {PLAYER_AWARDS.map(({ award, colour }) => {
            // A shared award has a row for each holder.
            const holders = v.awards.filter((a) => a.award === award);
            return holders.length ? (
              <li key={award} className={`rounded-xl bg-night-800/70 p-4 ring-1 ${colour}`}>
                <p className="text-sm font-bold">{AWARD_WORDS[award]}</p>
                {holders.map((a) => (
                  <p key={a.playerId} className="mt-1 text-ink">
                    <span className="font-semibold">{a.name}</span>{' '}
                    <span className="text-sm text-ink-muted">{name(a.franchiseId)}</span>
                  </p>
                ))}
                <p className="mt-1 text-sm font-semibold">
                  {holders[0] ? awardValue(holders[0]) : null}
                </p>
              </li>
            ) : null;
          })}
          {best.length ? (
            <li className="rounded-xl bg-night-800/70 p-4 text-emerald-300 ring-1 ring-emerald-400/40">
              <p className="text-sm font-bold">Best predictor</p>
              {best.map((b, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat; a fixed list
                <p key={i} className="mt-1 font-semibold text-ink">
                  {b.ownerName}
                </p>
              ))}
              <p className="mt-1 text-sm font-semibold">
                {best[0]?.points} {best[0]?.points === 1 ? 'point' : 'points'}
              </p>
            </li>
          ) : null}
        </ul>
        {withTeam ? <TeamOfSeason seasonId={seasonId} /> : null}
        <ShareLink text={awardsShare(v, name, window.location.origin)} />
      </div>
    </Card>
  );
}
