// Career pages inside the league history (README "History"; P5-03; docs/adr/0051): every player
// who has played in the league, searchable and sortable, and each player's career: his Arena
// record season by season (the season being played marked), the team, price and way he came each
// season, and his awards. This league's own records only; never real IPL statistics.
import type { PlayerCareer } from '@arena/contracts';
import { Alert, Card, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import {
  battingAverage,
  battingFigures,
  best,
  bowlingFigures,
  economy,
  highest,
  mvpPoints,
  oversOf,
  showsBatting,
  showsBowling,
  strikeRate,
} from '../auction/arena';
import { api, formatLakh } from '../client';
import { useFranchises } from '../queries';
import { Loading } from '../shell';
import { PLAYER_SORTS, type PlayerSort, sortPlayers, sourceWords } from './view';

const useName = () => {
  const teams = useFranchises();
  return (id: number) => teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
};

/** A player's name that opens his career page in this league's history. */
export function PlayerLink({ playerId, children }: { playerId: number; children: ReactNode }) {
  const [params] = useSearchParams();
  // In the live room there is no player page to open, and leaving it by a tap would be a surprise.
  const inRoom = useLocation().pathname.endsWith('/room');
  if (inRoom) return <>{children}</>;
  const next = new URLSearchParams();
  const season = params.get('season');
  if (season) next.set('season', season);
  next.set('player', String(playerId));
  return (
    // At least 24 px tall to tap (WCAG 2.5.8, P7-03).
    <Link
      to={{ search: `?${next}` }}
      className="inline-block min-h-6 py-0.5 hover:text-gold-300 hover:underline"
    >
      {children}
    </Link>
  );
}

const AWARD_WORDS: Record<PlayerCareer['awards'][number]['award'], string> = {
  ORANGE_CAP: 'Orange Cap',
  PURPLE_CAP: 'Purple Cap',
  MOST_SIXES: 'Most Sixes',
  MVP: 'MVP',
};

/** Every player who has played in the league. */
export function PlayersList({ leagueId }: { leagueId: string }) {
  const q = useQuery({
    queryKey: ['league-players', leagueId],
    queryFn: () => api.leaguePlayers(leagueId),
  });
  const name = useName();
  const [by, setBy] = useState<PlayerSort>('runs');
  const [search, setSearch] = useState('');
  if (q.isPending) return <Loading />;
  if (q.error) return <Alert tone="error">The players could not be loaded.</Alert>;
  const rows = sortPlayers(q.data.players, by, search);
  return (
    <Card>
      <div className="flex flex-col gap-3 text-sm" data-testid="history-players">
        <h2 className="text-lg font-bold">Players</h2>
        {q.data.players.length === 0 ? (
          <p className="text-ink-muted">No Arena matches yet.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ink-faint">Search</span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="min-h-11 rounded-xl bg-night-800 px-3 ring-1 ring-night-600"
                  placeholder="Player name"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-ink-faint">Sort by</span>
                <select
                  value={by}
                  onChange={(e) => setBy(e.target.value as PlayerSort)}
                  className="min-h-11 rounded-xl bg-night-800 px-3 ring-1 ring-night-600"
                >
                  {Object.entries(PLAYER_SORTS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <ScrollX label="Players">
              <table className="w-full text-left">
                <thead className="text-xs text-ink-faint">
                  <tr>
                    <th className="py-1 pr-2">Player</th>
                    <th className="pr-2">Team</th>
                    <th className="px-1 text-right">M</th>
                    <th className="px-1 text-right">Runs</th>
                    <th className="px-1 text-right">Wkts</th>
                    <th className="px-1 text-right">6s</th>
                    <th className="px-1 text-right">MVP</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.playerId} className="border-t border-night-700">
                      <th scope="row" className="py-1.5 pr-2 font-normal">
                        <PlayerLink playerId={p.playerId}>{p.name}</PlayerLink>
                        <span className="ml-2 text-xs text-ink-faint">
                          {p.role}
                          {p.isOverseas ? ' · OS' : ''}
                        </span>
                      </th>
                      <td className="pr-2 text-ink-muted">{name(p.franchiseId)}</td>
                      <td className="px-1 text-right tabular-nums">{p.matches}</td>
                      <td className="px-1 text-right tabular-nums">{p.runs}</td>
                      <td className="px-1 text-right tabular-nums">{p.wickets}</td>
                      <td className="px-1 text-right tabular-nums">{p.sixes}</td>
                      <td className="px-1 text-right tabular-nums">
                        {(p.mvpTenths / 10).toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollX>
          </>
        )}
      </div>
    </Card>
  );
}

const grid = (pairs: Array<[string, string]>) => (
  <dl className="grid grid-cols-3 gap-x-3 gap-y-1 sm:grid-cols-5">
    {pairs.map(([k, v]) => (
      <div key={k}>
        <dt className="text-xs text-ink-faint">{k}</dt>
        <dd className="font-semibold tabular-nums">{v}</dd>
      </div>
    ))}
  </dl>
);

/** One player's career in this league. */
export function CareerView({ leagueId, playerId }: { leagueId: string; playerId: number }) {
  const q = useQuery({
    queryKey: ['career', leagueId, playerId],
    queryFn: () => api.career(leagueId, playerId),
  });
  const name = useName();
  if (q.isPending) return <Loading />;
  if (q.error) return <Alert tone="error">This career could not be loaded.</Alert>;
  const c = q.data;
  const role = c.player.role;
  const bat = showsBatting(role);
  const bowl = showsBowling(role);
  const squadOf = (n: number) => c.squads.find((s) => s.seasonNo === n);
  const seasonNos = [
    ...new Set([...c.squads.map((s) => s.seasonNo), ...c.seasons.map((s) => s.seasonNo)]),
  ].sort((a, b) => a - b);
  return (
    <Card>
      <div className="flex flex-col gap-4 text-sm" data-testid="career">
        <div>
          <h2 className="text-lg font-bold">{c.player.name}</h2>
          <p className="text-ink-muted">
            {c.player.role} · {c.player.country}
            {c.player.isOverseas ? ' · overseas' : ''} · Arena record in this league
          </p>
        </div>
        {c.awards.length ? (
          <ul className="flex flex-wrap gap-2" data-testid="career-awards">
            {c.awards.map((a) => (
              <li key={`${a.seasonNo}-${a.award}`} className="rounded-lg bg-night-800 px-3 py-1.5">
                <span className="font-semibold">{AWARD_WORDS[a.award]}</span>{' '}
                <span className="text-ink-muted">
                  season {a.seasonNo}, {name(a.franchiseId)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {c.career ? (
          <div className="flex flex-col gap-2">
            {bat ? (
              <section aria-label="Batting">
                <h3 className="mb-1 font-semibold">Batting</h3>
                {grid(battingFigures(c.career))}
              </section>
            ) : null}
            {bowl ? (
              <section aria-label="Bowling">
                <h3 className="mb-1 font-semibold">Bowling</h3>
                {grid(bowlingFigures(c.career))}
              </section>
            ) : null}
            <p className="text-xs text-ink-faint">MVP points {mvpPoints(c.career)}</p>
          </div>
        ) : (
          <p className="text-ink-muted">No Arena matches yet.</p>
        )}
        {seasonNos.length ? (
          <ScrollX label="Seasons">
            <table className="w-full text-left text-xs" data-testid="career-seasons">
              <thead className="text-ink-faint">
                <tr>
                  <th className="py-1 pr-2">Season</th>
                  <th className="pr-2">Team</th>
                  <th className="pr-2 text-right">Price</th>
                  <th className="pr-2">How</th>
                  <th className="px-1 text-right">M</th>
                  {bat ? (
                    <>
                      <th className="px-1 text-right">Runs</th>
                      <th className="px-1 text-right">Avg</th>
                      <th className="px-1 text-right">SR</th>
                      <th className="px-1 text-right">HS</th>
                    </>
                  ) : null}
                  {bowl ? (
                    <>
                      <th className="px-1 text-right">Ov</th>
                      <th className="px-1 text-right">Wkts</th>
                      <th className="px-1 text-right">Econ</th>
                      <th className="px-1 text-right">Best</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {seasonNos.map((n) => {
                  const s = c.seasons.find((x) => x.seasonNo === n);
                  const sq = squadOf(n);
                  const team = s?.franchiseId ?? sq?.franchiseId;
                  return (
                    <tr key={n} className="border-t border-night-700">
                      <td className="py-1 pr-2">
                        {n}
                        {s && !s.finished ? (
                          <span className="ml-1 text-gold-300">(in progress)</span>
                        ) : null}
                      </td>
                      <td className="pr-2">{team ? name(team) : '–'}</td>
                      <td className="pr-2 text-right">{sq ? formatLakh(sq.price) : '–'}</td>
                      <td className="pr-2 text-ink-muted">{sq ? sourceWords(sq.source) : '–'}</td>
                      <td className="px-1 text-right">{s?.matches ?? 0}</td>
                      {bat ? (
                        <>
                          <td className="px-1 text-right">{s ? s.runs : '–'}</td>
                          <td className="px-1 text-right">{s ? battingAverage(s) : '–'}</td>
                          <td className="px-1 text-right">{s ? strikeRate(s) : '–'}</td>
                          <td className="px-1 text-right">{s ? highest(s) : '–'}</td>
                        </>
                      ) : null}
                      {bowl ? (
                        <>
                          <td className="px-1 text-right">{s ? oversOf(s.ballsBowled) : '–'}</td>
                          <td className="px-1 text-right">{s ? s.wickets : '–'}</td>
                          <td className="px-1 text-right">{s ? economy(s) : '–'}</td>
                          <td className="px-1 text-right">{s ? best(s) : '–'}</td>
                        </>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollX>
        ) : null}
      </div>
    </Card>
  );
}
