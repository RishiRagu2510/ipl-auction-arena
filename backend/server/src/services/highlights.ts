// The season's story (docs/adr/0075): the playoff race, the milestones and, once it is over, the
// team of the season. All of it is worked out from the stored results; nothing here is stored or
// changes a result. Members only; this league's own matches only.
import { playersById } from '@arena/catalog';
import type { Highlights, MatchSummary } from '@arena/contracts';
import { memberFranchise, seasonInfo } from '@arena/league';
import { mvpTenths, playoffRace, teamOfSeason } from '@arena/rules';
import { hatTricks, type MatchResult } from '@arena/sim-engine';
import {
  allFixtures,
  bigLines,
  type MatchFixture,
  matchCards,
  playerTotals,
  resultSummaries,
} from '@arena/tournament';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import type { ObjectStore } from '../storage/object-store';
import { readSeasonArchive } from './archive';
import { tournamentFor } from './memo';
import { leagueTables } from './table';

type Trick = { playerId: number; franchiseId: number };
/** Hat-tricks of matches already read: a finished match never changes, and its card is large. */
const known = new Map<string, Map<number, Trick[]>>();
const KEEP = 200;

function tricksOf(card: MatchResult): Trick[] {
  return hatTricks(card).flatMap(({ playerId, count }) => {
    const side = card.innings.findIndex((i) => i.bowling.some((b) => b.playerId === playerId));
    const franchiseId = card.innings[1 - side]?.franchiseId;
    return franchiseId ? new Array<Trick>(count).fill({ playerId, franchiseId }) : [];
  });
}

async function seasonTricks(
  db: Db,
  store: ObjectStore | undefined,
  seasonId: string,
  tournamentId: string,
  played: readonly number[],
): Promise<Map<number, Trick[]>> {
  const have = known.get(tournamentId) ?? new Map<number, Trick[]>();
  known.delete(tournamentId); // the newest used go last
  known.set(tournamentId, have);
  if (known.size > KEEP) known.delete(known.keys().next().value as string);
  const read = (matchNo: number, card: MatchResult) => have.set(matchNo, tricksOf(card));
  const wanted = () => played.filter((n) => !have.has(n));
  if (!wanted().length) return have;
  for (const c of await matchCards<MatchResult>(db, tournamentId, wanted()))
    read(c.matchNo, c.card);
  if (wanted().length && store) {
    const file = await readSeasonArchive(db, store, seasonId).catch(() => null);
    for (const m of file?.matches ?? []) if (m.card) read(m.matchNo, m.card as MatchResult);
  }
  // A card that is nowhere any more: not asked for again.
  for (const n of wanted()) have.set(n, []);
  return have;
}

export async function highlights(
  db: Db,
  store: ObjectStore | undefined,
  seasonId: string,
  userId: string,
): Promise<Highlights> {
  const info = await seasonInfo(db, seasonId);
  if (!info) throw new HttpError('NOT_FOUND');
  const [me, tournamentId] = await Promise.all([
    memberFranchise(db, info.leagueId, userId),
    tournamentFor(db, seasonId),
  ]);
  if (me === null) throw new HttpError('NOT_A_MEMBER');
  const none = { seasonNo: info.seasonNo, myFranchise: me, race: [], milestones: [], team: [] };
  if (!tournamentId) return none;
  const [fixtures, results] = await Promise.all([
    allFixtures(db, tournamentId),
    resultSummaries<MatchSummary>(db, tournamentId),
  ]);
  if (!results.length) return none;
  const over = results.some((r) => r.stage === 'FINAL');
  const [lines, tricks, totals] = await Promise.all([
    bigLines(db, tournamentId),
    seasonTricks(
      db,
      store,
      seasonId,
      tournamentId,
      results.map((r) => r.matchNo),
    ),
    over ? playerTotals(db, tournamentId) : [],
  ]);
  const people = await playersById(db, [
    ...new Set([
      ...lines.map((l) => l.playerId),
      ...[...tricks.values()].flat().map((t) => t.playerId),
      ...totals.map((t) => t.playerId),
    ]),
  ]);
  const nameOf = (id: number) => people.get(id)?.name ?? `Player ${id}`;

  const milestones = results.flatMap((m) => {
    const about = (playerId: number, franchiseId: number) => ({
      playerId,
      name: nameOf(playerId),
      franchiseId,
      opponent: franchiseId === m.home ? m.away : m.home,
      matchNo: m.matchNo,
      stage: m.stage,
    });
    return [
      ...lines
        .filter((l) => l.matchNo === m.matchNo)
        .flatMap((l): Highlights['milestones'] => [
          ...(l.runs >= 50
            ? [
                {
                  ...about(l.playerId, l.franchiseId),
                  kind: l.runs >= 100 ? ('HUNDRED' as const) : ('FIFTY' as const),
                  figures: `${l.runs}${l.out ? '' : '*'} (${l.balls})`,
                },
              ]
            : []),
          ...(l.wickets >= 5
            ? [
                {
                  ...about(l.playerId, l.franchiseId),
                  kind: 'FIVE_WICKETS' as const,
                  figures: `${l.wickets}/${l.runsConceded}`,
                },
              ]
            : []),
        ]),
      ...(tricks.get(m.matchNo) ?? []).map((t) => ({
        ...about(t.playerId, t.franchiseId),
        kind: 'HAT_TRICK' as const,
        figures: null,
      })),
    ];
  });

  return {
    ...none,
    race: race(seasonId, fixtures, results),
    milestones: milestones.reverse(),
    team: teamOfSeason(
      totals.flatMap((t) => {
        const p = people.get(t.playerId);
        return p ? [{ ...t, role: p.role, isOverseas: p.isOverseas }] : [];
      }),
    ).map((p) => ({
      playerId: p.playerId,
      name: nameOf(p.playerId),
      franchiseId: p.franchiseId,
      role: p.role,
      isOverseas: p.isOverseas,
      runs: p.runs,
      wickets: p.wickets,
      mvpTenths: mvpTenths(p),
    })),
  };
}

function race(
  seasonId: string,
  fixtures: readonly MatchFixture[],
  results: readonly MatchSummary[],
): Highlights['race'] {
  const tables = leagueTables(seasonId, fixtures, results);
  return (['A', 'B'] as const).flatMap((table) => {
    const toPlay = fixtures.filter(
      (f) => f.stage === 'LEAGUE' && f.table === table && f.status === 'SCHEDULED',
    );
    return playoffRace(tables[table], toPlay).map((r, i) => ({
      ...r,
      table,
      // All played: net run rate has decided too.
      ...(toPlay.length ? {} : { status: i < 2 ? ('THROUGH' as const) : ('OUT' as const) }),
    }));
  });
}
