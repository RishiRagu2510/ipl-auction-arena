// History screens for matches (P4-08; docs/adr/0048): a season's matches with their results, each
// match's scorecard with ball-by-ball, and the league's trophy cabinet. This league's own matches
// only; never real IPL statistics.
import type { Scorecard, TrophyCabinet } from '@arena/contracts';
import { Card, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../client';
import { useFranchises } from '../queries';
import { playerOfMatchLine } from '../season/hand-view';
import { overs, resultLine, STAGE_WORDS } from '../season/lineup';
import { scorecardShare } from '../season/share';
import { ShareLink } from '../season/share-link';
import { MatchStory } from '../season/story-view';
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
  const name = useName();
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
            <ul className="flex flex-col gap-1">
              {results
                .filter((r) => r.matchday === day)
                .map((r) => (
                  <li key={r.matchNo}>
                    <button
                      type="button"
                      className="w-full rounded-lg bg-night-800 px-3 py-2 text-left hover:ring-1 hover:ring-gold-400"
                      onClick={() => onOpen(r.matchNo)}
                    >
                      <span className="mr-2 text-xs text-ink-faint">
                        {r.table ? `Table ${r.table}` : STAGE_WORDS[r.stage]}
                      </span>
                      {resultLine(r, name)}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** One match's scorecard: both innings, fall of wickets, bowling, the Impact swaps, Super Overs, ball by ball. */
export function ScorecardView({
  seasonId,
  matchNo,
  onBack,
}: {
  seasonId: string;
  matchNo: number;
  onBack: () => void;
}) {
  const q = useQuery({
    queryKey: ['scorecard', seasonId, matchNo],
    queryFn: () => api.scorecard(seasonId, matchNo),
  });
  const name = useName();
  const c = q.data;
  return (
    <Card>
      <button
        type="button"
        className="mb-1 min-h-9 text-sm text-gold-400 underline"
        onClick={onBack}
      >
        Back to the season
      </button>
      {q.error ? (
        <p className="text-sm text-ink-muted" role="alert">
          This match’s full scorecard is no longer available. Its result is still in the season.
        </p>
      ) : !c ? (
        <p className="text-sm text-ink-muted">Loading the scorecard…</p>
      ) : (
        <div className="flex flex-col gap-4 text-sm" data-testid="scorecard">
          <div>
            <h2 className="text-lg font-bold">
              {c.stage === 'LEAGUE'
                ? `Match ${c.matchNo} · Table ${c.table}`
                : STAGE_WORDS[c.stage]}
              : {name(c.home)} v {name(c.away)}
            </h2>
            <p className="text-ink-muted">
              Matchday {c.matchday} · {name(c.toss.winner)} won the toss and chose to{' '}
              {c.toss.choseTo === 'BAT' ? 'bat' : 'bowl'}
            </p>
            <p className="font-semibold" data-testid="scorecard-result">
              {resultLine(c.summary, name)}
            </p>
            {c.playerOfMatch ? (
              <p data-testid="scorecard-best">
                Player of the match:{' '}
                <PlayerLink playerId={c.playerOfMatch.playerId}>{c.playerOfMatch.name}</PlayerLink>{' '}
                ({name(c.playerOfMatch.franchiseId)}), {playerOfMatchLine(c.playerOfMatch)}
              </p>
            ) : null}
            <p className="text-xs text-ink-faint">
              {c.captains
                .map(
                  (x) =>
                    `${name(x.franchiseId)}: captain ${x.captain?.name ?? '–'}, keeper ${x.keeper?.name ?? '–'}`,
                )
                .join(' · ')}
            </p>
          </div>
          <ShareLink
            text={scorecardShare(
              resultLine(c.summary, name),
              c.playerOfMatch,
              name,
              window.location.origin,
            )}
          />
          <MatchStory c={c} seasonId={seasonId} name={name} />
          {c.innings.map((inn, i) => (
            <Innings key={inn.franchiseId} inn={inn} n={i + 1} name={name} />
          ))}
          {c.impact.length ? (
            <p className="text-ink-muted">
              Impact Players:{' '}
              {c.impact
                .map(
                  (s) =>
                    `${name(s.franchiseId)}: ${s.in.name} for ${s.out.name} (${s.innings === 2 && s.over === 0 ? 'innings break' : `innings ${s.innings}, before over ${s.over + 1}`})`,
                )
                .join(' · ')}
            </p>
          ) : null}
          {c.superOvers.map((so, k) => (
            <div key={so.innings.map((x) => x.franchiseId).join('-') + String(k)}>
              <h3 className="font-semibold">Super Over {k + 1}</h3>
              {so.innings.map((x) => (
                <p key={x.franchiseId} className="font-mono text-xs">
                  {name(x.franchiseId)} {x.runs}/{x.wickets}: {x.balls.join(' ')}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function Innings({
  inn,
  n,
  name,
}: {
  inn: Scorecard['innings'][number];
  n: number;
  name: (id: number) => string;
}) {
  const ex = inn.extras;
  const extras = ex.wides + ex.noballs + ex.byes + ex.legbyes;
  return (
    <section className="flex flex-col gap-2" aria-label={`Innings ${n}`}>
      <h3 className="font-semibold">
        {name(inn.franchiseId)} {inn.runs}/{inn.wickets} ({overs(inn.balls)} overs)
      </h3>
      <ScrollX label={`Innings ${n} batting`}>
        <table className="w-full text-left">
          <thead className="text-xs text-ink-faint">
            <tr>
              <th>Batter</th>
              <th />
              <th className="px-1 text-right">R</th>
              <th className="px-1 text-right">B</th>
              <th className="px-1 text-right">4s</th>
              <th className="px-1 text-right">6s</th>
            </tr>
          </thead>
          <tbody>
            {inn.batting.map((b) => (
              <tr key={b.playerId}>
                <td>
                  <PlayerLink playerId={b.playerId}>{b.name}</PlayerLink>
                </td>
                <td className="text-xs text-ink-muted">{b.out ?? 'not out'}</td>
                <td className="px-1 text-right">{b.runs}</td>
                <td className="px-1 text-right">{b.balls}</td>
                <td className="px-1 text-right">{b.fours}</td>
                <td className="px-1 text-right">{b.sixes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      <p className="text-xs text-ink-muted">
        Extras {extras} (wd {ex.wides}, nb {ex.noballs}, b {ex.byes}, lb {ex.legbyes})
        {inn.didNotBat.length
          ? ` · Did not bat: ${inn.didNotBat.map((p) => p.name).join(', ')}`
          : ''}
      </p>
      {inn.fallOfWickets.length ? (
        <p className="text-xs text-ink-muted">
          Fall of wickets:{' '}
          {inn.fallOfWickets
            .map((w) => `${w.runs}-${w.wicket} (${w.player.name}, ${overs(w.balls)})`)
            .join(', ')}
        </p>
      ) : null}
      <ScrollX label={`Innings ${n} bowling`}>
        <table className="w-full text-left">
          <thead className="text-xs text-ink-faint">
            <tr>
              <th>Bowler</th>
              <th className="px-1 text-right">O</th>
              <th className="px-1 text-right">R</th>
              <th className="px-1 text-right">W</th>
              <th className="px-1 text-right">Wd</th>
              <th className="px-1 text-right">Nb</th>
            </tr>
          </thead>
          <tbody>
            {inn.bowling.map((b) => (
              <tr key={b.playerId}>
                <td>
                  <PlayerLink playerId={b.playerId}>{b.name}</PlayerLink>
                </td>
                <td className="px-1 text-right">{overs(b.balls)}</td>
                <td className="px-1 text-right">{b.runs}</td>
                <td className="px-1 text-right">{b.wickets}</td>
                <td className="px-1 text-right">{b.wides}</td>
                <td className="px-1 text-right">{b.noballs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollX>
      <details>
        <summary className="cursor-pointer text-xs text-gold-400">Ball by ball</summary>
        <ol className="mt-1 flex flex-col gap-0.5 font-mono text-xs" data-testid="ball-by-ball">
          {inn.overs.map((o) => (
            <li key={o.over}>
              Over {o.over + 1} ({o.bowler.name}, {o.runs}): {o.balls.join(' ')}
            </li>
          ))}
        </ol>
      </details>
    </section>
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
