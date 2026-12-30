// A league's history (P3-02; docs/adr/0038), members only: each season in tabs from left to right
// (docs/adr/0076): awards, table, matches, the squads with what every player cost and how he came,
// the retentions with their prices and RTM cards, and who bought whom in the auction. Beside the
// seasons: the trophies, the record against friends and the players. Only this league's own records.
import type { SeasonHistoryResponse } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Card, FranchiseBadge, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { api, formatLakh, PHASE_WORDS } from '../client';
import { useFranchises } from '../queries';
import { AwardsCard } from '../season/awards';
import { TeamOfSeason } from '../season/story-view';
import { TableCard } from '../season/table';
import { TabBar } from '../season/tabs';
import { Loading, Title } from '../shell';
import { TrophyCabinetCard, useTrophies } from './matches';
import { CareerView, PlayerLink, PlayersList } from './players';
import { RivalsCard, useRivals } from './rivals';
import { ScorecardView } from './scorecard';
import { SeasonMatches } from './season-matches';
import { filterLots, type HistoryTab, historyTabs, type LotFilter, sourceWords } from './view';

const BY_WORDS = { OWNER: 'chosen by the owner', DEFAULT: 'window missed: default', BOT: 'bot' };
const problemOf = (e: unknown) =>
  e instanceof ApiFailure ? e.message : 'This history could not be loaded.';

export function HistoryPage() {
  const { leagueId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const seasons = useQuery({
    queryKey: ['history', leagueId],
    queryFn: () => api.history(leagueId),
  });
  const list = seasons.data?.seasons ?? [];
  const chosen = Number(params.get('season')) || list.at(-1)?.seasonNo || 0;
  const match = Number(params.get('match')) || 0;
  const playerId = Number(params.get('player')) || 0;
  const view = playerId ? null : params.get('view');
  const here = (seasonNo: number) => seasonNo === chosen && !view && !playerId;
  const trophies = useTrophies(leagueId);
  const rivals = useRivals(leagueId);
  const views = [
    ...(trophies?.seasons.length ? [{ id: 'trophies', label: 'Trophies' }] : []),
    ...(rivals?.length ? [{ id: 'friends', label: 'Friends' }] : []),
    { id: 'players', label: 'Players' },
  ];
  const season = useQuery({
    queryKey: ['history', leagueId, chosen],
    queryFn: () => api.seasonHistory(leagueId, chosen),
    enabled: chosen > 0,
  });

  if (seasons.isPending) return <Loading />;
  if (seasons.error) return <Alert tone="error">{problemOf(seasons.error)}</Alert>;
  return (
    <div className="flex flex-col gap-6">
      <Title sub="Every season's awards, table, matches, squads and auction.">League history</Title>
      <Link to={`/league/${leagueId}`} className="text-sm text-gold-400 underline">
        Back to the league
      </Link>
      <nav aria-label="Seasons" className="flex flex-wrap gap-2">
        {list.map((s) => (
          <button
            key={s.seasonNo}
            type="button"
            aria-current={here(s.seasonNo) ? 'page' : undefined}
            onClick={() => setParams({ season: String(s.seasonNo) })}
            className={`min-h-11 rounded-xl px-4 font-semibold ring-1 ${here(s.seasonNo) ? 'bg-gold-400 text-night-950 ring-gold-400' : 'bg-night-800 text-ink-muted ring-night-600 hover:text-ink'}`}
          >
            Season {s.seasonNo} · {s.kind === 'MEGA' ? 'mega' : 'mini'}
          </button>
        ))}
        {views.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-current={view === v.id ? 'page' : undefined}
            onClick={() => setParams({ view: v.id })}
            className={`min-h-11 rounded-xl px-4 font-semibold ring-1 ${view === v.id ? 'bg-gold-400 text-night-950 ring-gold-400' : 'bg-night-800 text-ink-muted ring-night-600 hover:text-ink'}`}
          >
            {v.label}
          </button>
        ))}
      </nav>
      {playerId ? (
        <>
          <button
            type="button"
            className="self-start text-sm text-gold-400 underline"
            onClick={() => window.history.back()}
          >
            Back
          </button>
          <CareerView leagueId={leagueId} playerId={playerId} />
        </>
      ) : view === 'players' ? (
        <PlayersList leagueId={leagueId} />
      ) : view === 'trophies' ? (
        <TrophyCabinetCard leagueId={leagueId} />
      ) : view === 'friends' ? (
        <RivalsCard leagueId={leagueId} />
      ) : season.isPending ? (
        <Loading />
      ) : season.error ? (
        <Alert tone="error">{problemOf(season.error)}</Alert>
      ) : match ? (
        <ScorecardView
          seasonId={season.data.seasonId}
          matchNo={match}
          onBack={() => setParams({ season: String(chosen), tab: 'MATCHES' })}
        />
      ) : (
        <Season
          key={season.data.seasonId}
          data={season.data}
          tab={params.get('tab')}
          // Not a step back in the browser, but kept: back from a player or a match is to this tab.
          onTab={(tab) => setParams({ season: String(chosen), tab }, { replace: true })}
          onOpen={(m) => setParams({ season: String(chosen), match: String(m) })}
        />
      )}
    </div>
  );
}

function Season({
  data,
  tab,
  onTab,
  onOpen,
}: {
  data: SeasonHistoryResponse;
  /** From the address; the season's first tab when it names none of them. */
  tab: string | null;
  onTab: (tab: HistoryTab) => void;
  onOpen: (matchNo: number) => void;
}) {
  const teams = useFranchises();
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  const name = (id: number) => team(id)?.name ?? `Franchise ${id}`;
  const table = useQuery({
    queryKey: ['table', data.seasonId],
    queryFn: () => api.seasonTable(data.seasonId),
  });
  if (table.isPending) return <Loading />;
  const { tabs, first } = historyTabs({
    seasonNo: data.seasonNo,
    over: Boolean(table.data?.awards.length),
    started: Boolean(table.data?.mvp.length),
  });
  const active = tabs.find((t) => t.id === tab)?.id ?? first;
  const parts: Record<HistoryTab, ReactNode> = {
    AWARDS: <AwardsCard seasonId={data.seasonId} />,
    BEST: <TeamOfSeason seasonId={data.seasonId} />,
    TABLE: <TableCard seasonId={data.seasonId} part="TABLE" />,
    STATS: <TableCard seasonId={data.seasonId} part="STATS" />,
    MATCHES: <SeasonMatches data={data} name={name} onOpen={onOpen} />,
    SQUADS: <Squads data={data} />,
    RETENTIONS: <Retentions data={data} name={name} />,
    AUCTION: <Lots data={data} name={name} />,
  };
  return (
    <div className="flex flex-col gap-4" data-testid="season-history">
      <p className="text-ink-muted">
        Season {data.seasonNo}: {data.kind === 'MEGA' ? 'mega' : 'mini'} auction ·{' '}
        {PHASE_WORDS[data.phase] ?? data.phase} · purse {formatLakh(data.purse)}
      </p>
      <TabBar
        tabs={tabs}
        active={active}
        onOpen={onTab}
        label="Season history"
        prefix="history-"
        testId="history-tabs"
      />
      <div role="tabpanel" id={`panel-history-${active}`} aria-labelledby={`tab-history-${active}`}>
        {parts[active]}
      </div>
    </div>
  );
}

/** Whom each team kept before the auction, with prices and right-to-match cards. */
function Retentions({ data, name }: { data: SeasonHistoryResponse; name: (id: number) => string }) {
  const retentions = data.franchises.some((f) => f.retention);
  return (
    <Card>
      <h2 className="mb-3 text-lg font-bold">Retentions</h2>
      {retentions ? (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="history-retentions">
          {data.franchises.map((f) =>
            f.retention ? (
              <li key={f.franchiseId} className="rounded-xl bg-night-800 p-3">
                <p className="font-semibold">
                  {name(f.franchiseId)}{' '}
                  <span className="text-sm font-normal text-ink-muted">
                    kept {f.retention.kept.length} ({BY_WORDS[f.retention.by]})
                    {data.kind === 'MINI'
                      ? ` · ${f.retention.rtmCards} RTM ${f.retention.rtmCards === 1 ? 'card' : 'cards'}, ${f.rtmUsed} used`
                      : ''}
                  </span>
                </p>
                <ul className="mt-1 text-sm">
                  {f.retention.kept.map((p) => (
                    <li key={p.playerId} className="flex justify-between">
                      <PlayerLink playerId={p.playerId}>{p.name}</PlayerLink>
                      <span className="text-ink-muted">{formatLakh(p.price)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ) : null,
          )}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">
          Picks stay hidden until the retention window closes.
        </p>
      )}
    </Card>
  );
}

function Squads({ data }: { data: SeasonHistoryResponse }) {
  const teams = useFranchises();
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  return (
    <Card>
      <h2 className="mb-3 text-lg font-bold">Squads</h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="history-squads">
        {data.franchises.map((f) => {
          const t = team(f.franchiseId);
          return (
            <details key={f.franchiseId} className="rounded-xl bg-night-800 ring-1 ring-night-700">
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
                  {f.players.length} players · spent {formatLakh(f.spent)}
                </span>
                <span className="text-sm text-gold-300">
                  {formatLakh(data.purse - f.spent)} left
                </span>
              </summary>
              <ul className="border-t border-night-700 px-3 py-2 text-sm">
                {f.players.map((p) => (
                  <li key={p.playerId} className="flex justify-between gap-2 py-0.5">
                    <span>
                      <PlayerLink playerId={p.playerId}>{p.name}</PlayerLink>
                      <span className="ml-2 text-xs text-ink-faint">
                        {p.role}
                        {p.isOverseas ? ' · OS' : ''} · {sourceWords(p.source)}
                      </span>
                    </span>
                    <span className="text-ink-muted">{formatLakh(p.price)}</span>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </Card>
  );
}

function Lots({ data, name }: { data: SeasonHistoryResponse; name: (id: number) => string }) {
  const [filter, setFilter] = useState<LotFilter>({ team: null, show: 'SOLD' });
  if (data.lots.length === 0)
    return (
      <Card>
        <h2 className="mb-2 text-lg font-bold">Auction</h2>
        <p className="text-sm text-ink-muted">No auction for this season yet.</p>
      </Card>
    );
  const rows = filterLots(data.lots, filter);
  return (
    <Card>
      <h2 className="mb-3 text-lg font-bold">Auction: who bought whom</h2>
      <div className="mb-3 flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          Team
          <select
            className="min-h-11 rounded-xl bg-night-900 px-3 ring-1 ring-night-500"
            value={filter.team ?? ''}
            onChange={(e) =>
              setFilter((f) => ({ ...f, team: e.target.value ? Number(e.target.value) : null }))
            }
          >
            <option value="">Every team</option>
            {data.franchises.map((f) => (
              <option key={f.franchiseId} value={f.franchiseId}>
                {name(f.franchiseId)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Show
          <select
            className="min-h-11 rounded-xl bg-night-900 px-3 ring-1 ring-night-500"
            value={filter.show}
            onChange={(e) =>
              setFilter((f) => ({ ...f, show: e.target.value as LotFilter['show'] }))
            }
          >
            <option value="SOLD">Sold</option>
            <option value="RTM">Right to match</option>
            <option value="UNSOLD">Unsold</option>
            <option value="ALL">Every lot</option>
          </select>
        </label>
      </div>
      <ScrollX label="Auction lots">
        <table className="w-full text-left text-sm" data-testid="history-lots">
          <caption className="sr-only">Season {data.seasonNo} auction, in lot order</caption>
          <thead className="text-ink-faint">
            <tr>
              <th scope="col" className="py-2 pr-3">
                Lot
              </th>
              <th scope="col" className="py-2 pr-3">
                Player
              </th>
              <th scope="col" className="py-2 pr-3">
                Bought by
              </th>
              <th scope="col" className="py-2 text-right">
                Price
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.lotNo} className="border-t border-night-700">
                <td className="py-1.5 pr-3 tabular-nums">
                  {l.lotNo}
                  {l.round === 2 ? <span className="text-ink-faint"> (accelerated)</span> : null}
                </td>
                <th scope="row" className="py-1.5 pr-3 font-normal">
                  <PlayerLink playerId={l.playerId}>{l.name}</PlayerLink>
                  <span className="ml-2 text-xs text-ink-faint">
                    {l.role}
                    {l.isOverseas ? ' · OS' : ''}
                  </span>
                </th>
                <td className="py-1.5 pr-3">
                  {l.status === 'SOLD' && l.franchiseId !== null
                    ? `${name(l.franchiseId)}${l.rtm ? ' (right to match)' : ''}`
                    : l.status === 'UNSOLD'
                      ? 'Unsold'
                      : 'Not yet'}
                </td>
                <td className="py-1.5 text-right tabular-nums">
                  {l.price !== null ? formatLakh(l.price) : '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="py-3 text-sm text-ink-muted">No lots match.</p> : null}
      </ScrollX>
    </Card>
  );
}
