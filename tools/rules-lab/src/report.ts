// Sums up many leagues into the phase 0 report (BUILD_PLAN section 3; ROADMAP P0-09).
import type { LabData } from './data';
import type { CutDecider, SeasonRecord } from './league';

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor(s.length / 2)] as number) : 0;
};
const cr = (lakh: number) => `₹${(lakh / 100).toFixed(1)} Cr`;
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

export interface SeasonSummary {
  seasonNo: number;
  kind: string;
  availablePurseLakh: number;
  spentShare: number;
  franchisesSpending90: number;
  unspentLakh: number;
  sold: number;
  unsold: number;
  topPriceLakh: number;
  medianPriceLakh: number;
  retainedPerFranchise: number;
  keptShare: number;
  rtmCardsPerFranchise: number;
  rtmOffered: number;
  rtmUsed: number;
  squadSize: number;
  smallestSquad: number;
  firstInningsRuns: number;
  firstInningsAllOut: number;
}

export interface Report {
  leagues: number;
  seasons: number;
  seed: number;
  bySeason: SeasonSummary[];
  cutLine: Record<CutDecider, number>;
  titles: Array<{ code: string; titles: number }>;
  mostTitlesInOneLeague: number;
  leaguesWithRepeatChampion: number;
  championWonItsTable: number;
  realFirstInnings: { runs: number; allOut: number };
  violations: number;
  firstViolations: string[];
  ratingsNote: string;
}

export function buildReport(data: LabData, leagues: SeasonRecord[][], seed: number): Report {
  const seasons = leagues[0]?.length ?? 0;
  const all = leagues.flat();
  const bySeason: SeasonSummary[] = [];
  for (let n = 1; n <= seasons; n++) {
    const rs = all.filter((r) => r.seasonNo === n);
    const purses = rs.flatMap((r) => r.purse);
    const prices = rs.flatMap((r) => r.auction.sales.map((s) => s.price));
    const fi = rs.reduce(
      (s, r) => ({
        runs: s.runs + r.firstInnings.runs,
        allOut: s.allOut + r.firstInnings.allOut,
        n: s.n + r.firstInnings.innings,
      }),
      { runs: 0, allOut: 0, n: 0 },
    );
    bySeason.push({
      seasonNo: n,
      kind: rs[0]?.kind ?? '',
      availablePurseLakh: mean(purses.map((p) => p.available)),
      spentShare: mean(purses.map((p) => (p.available ? p.spent / p.available : 0))),
      franchisesSpending90: mean(
        purses.map((p) => Number(p.available > 0 && p.spent >= 0.9 * p.available)),
      ),
      unspentLakh: mean(purses.map((p) => p.available - p.spent)),
      sold: mean(rs.map((r) => r.auction.sales.length)),
      unsold: mean(rs.map((r) => r.auction.unsold)),
      topPriceLakh: mean(rs.map((r) => Math.max(0, ...r.auction.sales.map((s) => s.price)))),
      medianPriceLakh: median(prices),
      retainedPerFranchise: mean(rs.flatMap((r) => r.retained)),
      keptShare: mean(rs.flatMap((r) => r.kept)),
      rtmCardsPerFranchise: mean(rs.flatMap((r) => r.rtmCards)),
      rtmOffered: mean(rs.map((r) => r.auction.rtmOffered)),
      rtmUsed: mean(rs.map((r) => r.auction.rtmUsed)),
      squadSize: mean(rs.flatMap((r) => r.squadSizes)),
      smallestSquad: Math.min(...rs.flatMap((r) => r.squadSizes)),
      firstInningsRuns: fi.n ? fi.runs / fi.n : 0,
      firstInningsAllOut: fi.n ? fi.allOut / fi.n : 0,
    });
  }
  const cutLine = { POINTS: 0, WINS: 0, NRR: 0, WICKETS_PER_BALL: 0, LOTS: 0 } as Record<
    CutDecider,
    number
  >;
  for (const r of all) for (const d of r.cutLine) cutLine[d]++;
  const titlesBy = new Map<number, number>();
  for (const r of all) titlesBy.set(r.champion, (titlesBy.get(r.champion) ?? 0) + 1);
  const perLeagueMax = leagues.map((l) => {
    const m = new Map<number, number>();
    for (const r of l) m.set(r.champion, (m.get(r.champion) ?? 0) + 1);
    return Math.max(...m.values());
  });
  const real = data.rates.innings_totals.first_innings;
  const violations = all.flatMap((r) => r.violations.map((v) => `season ${r.seasonNo}: ${v}`));
  return {
    leagues: leagues.length,
    seasons,
    seed,
    bySeason,
    cutLine,
    titles: data.teams.map((t) => ({ code: t.code, titles: titlesBy.get(t.franchiseId) ?? 0 })),
    mostTitlesInOneLeague: Math.max(...perLeagueMax),
    leaguesWithRepeatChampion: perLeagueMax.filter((x) => x > 1).length,
    championWonItsTable: mean(all.map((r) => Number(r.tableWinners.includes(r.champion)))),
    realFirstInnings: { runs: real.runs / real.innings, allOut: real.all_out / real.innings },
    violations: violations.length,
    firstViolations: violations.slice(0, 10),
    ratingsNote:
      'Ratings stay at the approved role starting values in every season: the ratings update is phase 5. Until then, strength differences between franchises come only from squad make-up.',
  };
}

export function formatReport(r: Report): string {
  const L: string[] = [];
  L.push(`AUCTION ARENA rules lab: ${r.leagues} leagues x ${r.seasons} seasons, seed ${r.seed}`);
  L.push(
    `Rule violations: ${r.violations}${r.violations ? `  (first: ${r.firstViolations.join(' | ')})` : ''}`,
  );
  L.push('');
  L.push('1. Purse use, prices and squads (averages per season)');
  L.push(
    '   season kind  purse avail  spent   >=90% spent  unspent    sold unsold  top price  median   squad  min',
  );
  for (const s of r.bySeason) {
    L.push(
      `   ${String(s.seasonNo).padStart(4)}  ${s.kind}  ${cr(s.availablePurseLakh).padStart(11)}  ${pct(s.spentShare).padStart(6)}  ${pct(s.franchisesSpending90).padStart(10)}  ${cr(s.unspentLakh).padStart(9)}  ${s.sold.toFixed(0).padStart(5)} ${s.unsold.toFixed(0).padStart(5)}  ${cr(s.topPriceLakh).padStart(9)}  ${cr(s.medianPriceLakh).padStart(7)}  ${s.squadSize.toFixed(1).padStart(5)}  ${String(s.smallestSquad).padStart(3)}`,
    );
  }
  L.push('');
  L.push('2. Retention and squad change (season 2 onward)');
  for (const s of r.bySeason.filter((x) => x.seasonNo > 1)) {
    L.push(
      `   season ${s.seasonNo} ${s.kind}: ${s.retainedPerFranchise.toFixed(2)} kept per franchise; ${pct(s.keptShare)} of last season's squad still there after the auction`,
    );
  }
  L.push('');
  L.push('3. Right to match (mini auctions only)');
  for (const s of r.bySeason.filter((x) => x.kind === 'MINI')) {
    L.push(
      `   season ${s.seasonNo}: ${s.rtmCardsPerFranchise.toFixed(2)} cards per franchise; ${s.rtmOffered.toFixed(1)} chances per league, ${s.rtmUsed.toFixed(1)} used (each use changes who gets the player)`,
    );
  }
  L.push('');
  const totalCut = Object.values(r.cutLine).reduce((s, x) => s + x, 0);
  L.push('4. Playoff cut line (2nd v 3rd in each table, 4 matches per team)');
  for (const [k, v] of Object.entries(r.cutLine))
    L.push(`   decided by ${k.padEnd(17)} ${pct(v / totalCut)}`);
  L.push('');
  L.push('5. Strength spread and titles');
  L.push(`   titles over all leagues: ${r.titles.map((t) => `${t.code} ${t.titles}`).join(', ')}`);
  L.push(
    `   most titles by one franchise in one league: ${r.mostTitlesInOneLeague}; leagues with a repeat champion: ${r.leaguesWithRepeatChampion} of ${r.leagues}`,
  );
  L.push(`   champion had won its table: ${pct(r.championWonItsTable)}`);
  L.push(`   note: ${r.ratingsNote}`);
  L.push('');
  L.push('6. Score realism (first innings)');
  for (const s of r.bySeason)
    L.push(
      `   season ${s.seasonNo}: ${s.firstInningsRuns.toFixed(1)} runs, ${pct(s.firstInningsAllOut)} all out`,
    );
  L.push(
    `   real IPL 2023-26: ${r.realFirstInnings.runs.toFixed(1)} runs, ${pct(r.realFirstInnings.allOut)} all out`,
  );
  return L.join('\n');
}
