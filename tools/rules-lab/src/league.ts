// One league, season after season (ROADMAP P0-09; docs/adr/0012): retentions, auction,
// Table A/B league stage, playoffs. Every step is checked against the rules; a break is recorded
// as a violation, never corrected.
import {
  addStats,
  type BotSettings,
  botAppetitePct,
  botRetentions,
  type CalibrationRow,
  checkRetentions,
  checkSquad,
  compareRows,
  drawTables,
  MEGA_CAPPED_PRICES,
  MEGA_UNCAPPED_PRICE,
  matchStats,
  netRunRate,
  nextPlayoffs,
  type PlayerStats,
  type PlayoffSeeds,
  playoffSeeds,
  type RatingRules,
  type RetainCandidate,
  type RetentionRules,
  rtmCards,
  type SeasonKind,
  type StandingRow,
  seasonAverages,
  seasonKind,
  seasonPurse,
  standings,
  type MatchResult as TableResult,
  tournamentFixtures,
  updateRatings,
} from '@arena/rules';
import { type MatchResult, matchLines, simulateMatch } from '@arena/sim-engine';
import { type AuctionResult, type Contract, type Franchise, runAuction } from './auction';
import type { LabData } from './data';
import { mixSeed } from './seeds';
import { pickXI } from './xi';

export type CutDecider = 'POINTS' | 'WINS' | 'NRR' | 'WICKETS_PER_BALL' | 'LOTS';

export interface SeasonRecord {
  seasonNo: number;
  kind: SeasonKind;
  /** Per franchise: purse available at the auction (after retentions) and spent there, in lakh. */
  purse: Array<{ franchiseId: number; available: number; spent: number }>;
  retained: number[];
  rtmCards: number[];
  auction: Omit<AuctionResult, 'unsold'> & { unsold: number };
  squadSizes: number[];
  /** Share of last season's squad still in the squad after this auction, per franchise. */
  kept: number[];
  /** For each table, what separated 2nd from 3rd (the playoff cut line). */
  cutLine: CutDecider[];
  champion: number;
  runnerUp: number;
  tableWinners: number[];
  firstInnings: { runs: number; wickets: number; allOut: number; innings: number };
  violations: string[];
  /** With the rating update (P5-04): every player who played, his season and his new adjustment. */
  ratings?: Array<{
    playerId: number;
    role: string;
    ballsFaced: number;
    ballsBowled: number;
    /** Adjustments the season was played with, and after its update. */
    before: { bat: number; bowl: number };
    after: { bat: number; bowl: number };
    impliedBat: number | null;
    impliedBowl: number | null;
  }>;
}

/** The rating update between seasons (P5-04; docs/adr/0052). */
export interface RatingsOption {
  table: readonly CalibrationRow[];
  rules: RatingRules;
}

const RULES = (seasonNo: number): RetentionRules => ({
  miniMaxRetentions: 5,
  hasPriorSquads: seasonNo > 1,
  rtmInMini: true,
  purse: seasonPurse(seasonNo),
});

/** What separated two rows, in the README's table order. */
export function decider(a: StandingRow, b: StandingRow): CutDecider {
  if (a.points !== b.points) return 'POINTS';
  if (a.won !== b.won) return 'WINS';
  const x = netRunRate(a);
  const y = netRunRate(b);
  if (x.num * y.den !== y.num * x.den) return 'NRR';
  return compareRows(a, b) !== 0 ? 'WICKETS_PER_BALL' : 'LOTS';
}

/**
 * A simulated match as a points-table result (P4-02 cross-check): only the 20-over innings count
 * for net run rate, never Super Over balls; a tie counts for the Super Over winner; an abandoned
 * match is a no result.
 */
export const toTableResult = (m: MatchResult, home: number, away: number): TableResult => {
  if (m.result.kind === 'NO_RESULT') return { home, away, noResult: true };
  const inn = (id: number) => {
    const i = m.innings.find((x) => x.franchiseId === id);
    if (!i) throw new Error('innings missing');
    return { runs: i.runs, balls: i.legalBalls, wickets: i.wickets };
  };
  return { home, away, homeBatting: inn(home), awayBatting: inn(away), winner: m.result.winner };
};

export function runLeague(
  data: LabData,
  seed: number,
  seasons: number,
  settings?: BotSettings,
  ratings?: RatingsOption,
): SeasonRecord[] {
  const adjustments = new Map<number, { bat: number; bowl: number }>();
  const startOf = (p: LabData['players'][number]) => data.roles[p.role];
  const rated = (p: LabData['players'][number]) => {
    const a = adjustments.get(p.playerId);
    return a ? { ...p, bat: startOf(p).bat + a.bat, bowl: startOf(p).bowl + a.bowl } : p;
  };
  // Retention values use the whole pool's average base price (the auction pool is not known yet).
  const allAverageBase = Math.round(
    data.players.reduce((s, p) => s + p.basePrice, 0) / data.players.length,
  );
  const ids = data.teams.map((t) => t.franchiseId);
  const franchises: Franchise[] = ids.map((id) => ({
    id,
    purse: 0,
    squad: [],
    appetite: botAppetitePct(seed, id),
    rtmCards: 0,
  }));
  const records: SeasonRecord[] = [];
  let previous: { champion?: number; runnerUp?: number } = {};

  for (let seasonNo = 1; seasonNo <= seasons; seasonNo++) {
    const kind = seasonKind(seasonNo);
    const rules = RULES(seasonNo);
    const violations: string[] = [];
    const lastSquads = new Map(
      franchises.map((f) => [f.id, new Set(f.squad.map((c) => c.player.playerId))]),
    );
    const releasedBy = new Map<number, number>();
    const retainedCount: number[] = [];
    // This season's ratings: the start plus the adjustment frozen at the last rollover.
    const seasonPlayers = ratings ? data.players.map(rated) : data.players;
    const current = new Map(seasonPlayers.map((p) => [p.playerId, p]));
    for (const f of franchises)
      f.squad = f.squad.map((c) => ({ ...c, player: current.get(c.player.playerId) ?? c.player }));

    // Retention window (none in season 1).
    for (const f of franchises) {
      const candidates: RetainCandidate[] = f.squad.map((c) => ({
        ...c.player,
        lastPrice: c.price,
      }));
      const picks = botRetentions(kind, candidates, rules, data.roles, {
        appetitePct: f.appetite,
        poolAverageBase: allAverageBase,
        ...(settings ? { settings } : {}),
      });
      const check = checkRetentions(
        kind,
        picks.map((p) => ({ playerId: p.playerId, capped: p.isCapped, lastPrice: p.lastPrice })),
        rules,
      );
      if (check.errors.length) violations.push(`retention ${f.id}: ${check.errors.join(',')}`);
      let cappedSeen = 0;
      const kept: Contract[] = picks.map((p) => {
        const contract = f.squad.find((c) => c.player.playerId === p.playerId) as Contract;
        const price =
          kind === 'MINI'
            ? contract.price
            : p.isCapped
              ? (MEGA_CAPPED_PRICES[cappedSeen++] as number)
              : MEGA_UNCAPPED_PRICE;
        return { player: contract.player, price, source: 'RETAINED' };
      });
      for (const c of f.squad)
        if (!picks.some((p) => p.playerId === c.player.playerId))
          releasedBy.set(c.player.playerId, f.id);
      f.squad = kept;
      f.purse = seasonPurse(seasonNo) - check.cost;
      f.rtmCards = rtmCards(kind, picks.length, rules);
      retainedCount.push(picks.length);
    }

    // Auction: everyone not under contract.
    const contracted = new Set(franchises.flatMap((f) => f.squad.map((c) => c.player.playerId)));
    const pool = seasonPlayers.filter((p) => !contracted.has(p.playerId));
    const available = franchises.map((f) => ({ franchiseId: f.id, available: f.purse }));
    const rtmBefore = franchises.map((f) => f.rtmCards);
    const auction = runAuction(pool, franchises, {
      seed: mixSeed(seed, seasonNo, 1),
      roles: data.roles,
      releasedBy,
      rtm: kind === 'MINI',
      ...(settings ? { settings } : {}),
    });

    // Check every squad and the one-contract-per-player rule.
    const owners = new Map<number, number>();
    for (const f of franchises) {
      const errors = checkSquad(f.squad.map((c) => c.player));
      if (errors.length)
        violations.push(`squad ${f.id}: ${errors.join(',')} (${f.squad.length} players)`);
      if (f.purse < 0) violations.push(`purse ${f.id} below zero: ${f.purse}`);
      for (const c of f.squad) {
        if (owners.has(c.player.playerId))
          violations.push(`player ${c.player.playerId} has two contracts`);
        owners.set(c.player.playerId, f.id);
      }
    }

    // League stage and playoffs.
    const tables = drawTables(ids, mixSeed(seed, seasonNo, 2), previous);
    const sheets = new Map(franchises.map((f) => [f.id, pickXI(f.squad, f.id)]));
    const first = { runs: 0, wickets: 0, allOut: 0, innings: 0 };
    let matchNo = 0;
    const seasonStats = new Map<number, PlayerStats>();
    const play = (home: number, away: number) => {
      const m = simulateMatch({
        seed: mixSeed(seed, seasonNo, 3, matchNo++),
        home: sheets.get(home) as never,
        away: sheets.get(away) as never,
        rates: data.rates,
      });
      if (ratings) {
        const lines = new Map(matchLines(m).map((l) => [l.playerId, l]));
        for (const f of [home, away])
          for (const p of sheets.get(f)?.battingOrder ?? []) {
            const one = matchStats(p.playerId, f, lines.get(p.playerId));
            const so = seasonStats.get(p.playerId);
            seasonStats.set(p.playerId, so ? addStats(so, one) : one);
          }
      }
      first.runs += m.innings[0].runs;
      first.wickets += m.innings[0].wickets;
      first.allOut += Number(m.innings[0].wickets === 10);
      first.innings++;
      return m;
    };
    const results = { A: [] as TableResult[], B: [] as TableResult[] };
    for (const fx of tournamentFixtures(tables))
      results[fx.table].push(toTableResult(play(fx.home, fx.away), fx.home, fx.away));
    const tableA = standings(tables.A, results.A, mixSeed(seed, seasonNo, 4));
    const tableB = standings(tables.B, results.B, mixSeed(seed, seasonNo, 5));
    const cutLine = [tableA, tableB].map((t) => decider(t[1] as StandingRow, t[2] as StandingRow));
    const seeds: PlayoffSeeds = playoffSeeds(tableA, tableB, mixSeed(seed, seasonNo, 6));
    const winnerOf = (home: number, away: number) => {
      const r = play(home, away).result;
      if (r.kind === 'NO_RESULT') throw new Error('a simulated playoff always finishes');
      return r.winner;
    };
    const stage1 = nextPlayoffs(seeds, {}) as {
      qualifier1: [number, number];
      eliminator: [number, number];
    };
    const q1 = winnerOf(...stage1.qualifier1);
    const el = winnerOf(...stage1.eliminator);
    const stage2 = nextPlayoffs(seeds, { qualifier1: q1, eliminator: el }) as {
      qualifier2: [number, number];
    };
    const q2 = winnerOf(...stage2.qualifier2);
    const stage3 = nextPlayoffs(seeds, { qualifier1: q1, eliminator: el, qualifier2: q2 }) as {
      final: [number, number];
    };
    const champion = winnerOf(...stage3.final);
    const runnerUp = stage3.final[0] === champion ? stage3.final[1] : stage3.final[0];
    previous = { champion, runnerUp };

    // The rollover's rating update: every player who played, against this season's averages.
    let ratingRows: SeasonRecord['ratings'];
    if (ratings) {
      const averages = seasonAverages([...seasonStats.values()]);
      const changes = updateRatings(
        [...seasonStats.values()].map((s) => {
          const p = current.get(s.playerId) as LabData['players'][number];
          return {
            playerId: s.playerId,
            start: startOf(p),
            adjustment: adjustments.get(s.playerId) ?? { bat: 0, bowl: 0 },
            stats: s,
          };
        }),
        ratings.table,
        averages,
        ratings.rules,
      );
      ratingRows = changes.map((c) => {
        const s = seasonStats.get(c.playerId) as PlayerStats;
        const before = adjustments.get(c.playerId) ?? { bat: 0, bowl: 0 };
        adjustments.set(c.playerId, { bat: c.bat, bowl: c.bowl });
        return {
          playerId: c.playerId,
          role: (current.get(c.playerId) as LabData['players'][number]).role,
          ballsFaced: s.ballsFaced,
          ballsBowled: s.ballsBowled,
          before,
          after: { bat: c.bat, bowl: c.bowl },
          impliedBat: c.impliedBat,
          impliedBowl: c.impliedBowl,
        };
      });
    }

    records.push({
      seasonNo,
      kind,
      purse: available.map((a) => {
        const f = franchises.find((x) => x.id === a.franchiseId) as Franchise;
        return { ...a, spent: a.available - f.purse };
      }),
      retained: retainedCount,
      rtmCards: rtmBefore,
      auction: {
        sales: auction.sales,
        unsold: auction.unsold.length,
        rtmOffered: auction.rtmOffered,
        rtmUsed: auction.rtmUsed,
      },
      squadSizes: franchises.map((f) => f.squad.length),
      kept: franchises.map((f) => {
        const last = lastSquads.get(f.id) as Set<number>;
        return last.size === 0
          ? 0
          : f.squad.filter((c) => last.has(c.player.playerId)).length / last.size;
      }),
      cutLine,
      champion,
      runnerUp,
      tableWinners: [tableA[0]?.franchiseId as number, tableB[0]?.franchiseId as number],
      firstInnings: first,
      violations,
      ...(ratingRows ? { ratings: ratingRows } : {}),
    });
  }
  return records;
}
