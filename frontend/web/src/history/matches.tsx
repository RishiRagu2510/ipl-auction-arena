// History screens for matches (P4-08; docs/adr/0048): a season's matches with their results, each
// match's scorecard with ball-by-ball, and the league's trophy cabinet. This league's own matches
// only; never real IPL statistics.
import type { TrophyCabinet } from '@arena/contracts';
import { Card } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../client';
import { useFranchises } from '../queries';
import { ScoreBox } from '../season/score-box';
import { PlayerLink } from './players';

const useName = () => {
  const teams = useFranchises();
  return (id: number) => teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
};

/** A season's played matches, by matchday, each opening its scorecard. */
export function SeasonMatches({
  seasonId,
  onOpen,
}: {
  seasonId: string;
  onOpen: (matchNo: number) => void;
}) {
  const q = useQuery({ queryKey: ['matches', seasonId], queryFn: () => api.matches(seasonId) });
  const results = q.data?.results ?? [];
  if (!results.length) return null;
  const days = [...new Set(results.map((r) => r.matchday))].sort((a, b) => a - b);
  return (
    <Card>
      <h2 className="mb-2 text-lg font-bold">Matches</h2>
      <div className="flex flex-col gap-3 text-sm" data-testid="history-matches">
        {days.map((day) => (
          <div key={day}>
            <h3 className="mb-1 font-semibold">Matchday {day}</h3>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {results
                .filter((r) => r.matchday === day)
                .map((r) => (
                  <li key={r.matchNo}>
                    <ScoreBox m={r} onOpen={onOpen} />
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}

const AWARD_WORDS: Record<TrophyCabinet['seasons'][number]['awards'][number]['award'], string> = {
  CHAMPION: 'Champion',
  RUNNER_UP: 'Runner-up',
  ORANGE_CAP: 'Orange Cap',
  PURPLE_CAP: 'Purple Cap',
  MOST_SIXES: 'Most Sixes',
  MVP: 'MVP',
};

/** The league's trophy cabinet: titles by franchise and every finished season's awards. */
export function TrophyCabinetCard({ leagueId }: { leagueId: string }) {
  const q = useQuery({ queryKey: ['trophies', leagueId], queryFn: () => api.trophies(leagueId) });
  const name = useName();
  const t = q.data;
  if (!t?.seasons.length) return null;
  return (
    <Card>
      <div className="flex flex-col gap-3 text-sm" data-testid="trophy-cabinet">
        <h2 className="text-lg font-bold">Trophy cabinet</h2>
        <ul className="flex flex-wrap gap-2">
          {t.titles.map((x) => (
            <li key={x.franchiseId} className="rounded-lg bg-night-800 px-3 py-1.5">
              <span className="font-semibold">{name(x.franchiseId)}</span>{' '}
              <span className="text-ink-muted">
                {x.champion} {x.champion === 1 ? 'title' : 'titles'}
                {x.runnerUp ? `, ${x.runnerUp} runner-up` : ''}
              </span>
            </li>
          ))}
        </ul>
        {t.seasons.map((s) => (
          <div key={s.seasonNo}>
            <h3 className="font-semibold">Season {s.seasonNo}</h3>
            <p className="text-ink-muted">
              {s.awards.map((a, i) => (
                <span key={`${a.award}-${a.playerId ?? a.franchiseId}`}>
                  {i ? ' · ' : ''}
                  {AWARD_WORDS[a.award]}:{' '}
                  {a.playerId !== null && a.name ? (
                    <>
                      <PlayerLink playerId={a.playerId}>{a.name}</PlayerLink> ({name(a.franchiseId)}
                      )
                    </>
                  ) : (
                    name(a.franchiseId)
                  )}
                </span>
              ))}
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}
