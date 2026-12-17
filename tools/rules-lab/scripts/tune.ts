// Tunes the bot settings against the rules lab (owner review, P0-10; docs/adr/0013). Tries every
// combination below on the same leagues and seed, and keeps those where every season's average
// purse use is 85-95% with no rule broken; prints the best few. Run:
// pnpm --filter @arena/rules-lab tune
import { type BotSettings, DEFAULT_BOT_SETTINGS } from '@arena/rules';
import { loadData } from '../src/data';
import { runLeague } from '../src/league';
import { mixSeed } from '../src/seeds';

const data = loadData();
const LEAGUES = 20;
const SEASONS = 5;
const SEED = 42;
const grid = {
  needPremiumPct: [0, 25, 50, 100],
  budgetFactorPct: [150, 200, 300],
  appetite: [
    [60, 100],
    [70, 110],
    [80, 120],
  ],
};
const rows: Array<{
  s: Partial<BotSettings>;
  spend: number[];
  minSquad: number;
  rtmUsed: number;
  kept: number[];
  violations: number;
}> = [];
for (const needPremiumPct of grid.needPremiumPct)
  for (const budgetFactorPct of grid.budgetFactorPct)
    for (const [appetiteMinPct, appetiteMaxPct] of grid.appetite) {
      const settings: BotSettings = {
        ...DEFAULT_BOT_SETTINGS,
        needPremiumPct,
        budgetFactorPct,
        appetiteMinPct: appetiteMinPct as number,
        appetiteMaxPct: appetiteMaxPct as number,
      };
      const leagues = Array.from({ length: LEAGUES }, (_, i) =>
        runLeague(data, mixSeed(SEED, i), SEASONS, settings),
      );
      const spend = Array.from({ length: SEASONS }, (_, n) => {
        const ps = leagues.flatMap((l) => l[n]?.purse ?? []);
        return ps.reduce((t, p) => t + (p.available ? p.spent / p.available : 0), 0) / ps.length;
      });
      rows.push({
        s: { needPremiumPct, budgetFactorPct, appetiteMinPct, appetiteMaxPct },
        spend,
        minSquad: Math.min(...leagues.flat().flatMap((r) => r.squadSizes)),
        rtmUsed: leagues.flat().reduce((t, r) => t + r.auction.rtmUsed, 0) / LEAGUES,
        kept: Array.from({ length: SEASONS - 1 }, (_, n) => {
          const k = leagues.flatMap((l) => l[n + 1]?.retained ?? []);
          return k.reduce((t, x) => t + x, 0) / k.length;
        }),
        violations: leagues.flat().reduce((t, r) => t + r.violations.length, 0),
      });
    }
const inBand = rows.filter(
  (r) => r.violations === 0 && r.spend.every((x) => x >= 0.85 && x <= 0.95),
);
const show = (r: (typeof rows)[number]) =>
  `${JSON.stringify(r.s)} spend ${r.spend.map((x) => `${(100 * x).toFixed(0)}%`).join(' ')} | kept ${r.kept.map((x) => x.toFixed(1)).join(' ')} | RTM used/league ${r.rtmUsed.toFixed(1)} | min squad ${r.minSquad}`;
console.log(`${inBand.length} of ${rows.length} settings keep every season at 85-95%:`);
for (const r of inBand
  .sort(
    (a, b) =>
      Math.abs(a.spend.reduce((t, x) => t + x, 0) / SEASONS - 0.9) -
      Math.abs(b.spend.reduce((t, x) => t + x, 0) / SEASONS - 0.9),
  )
  .slice(0, 8))
  console.log(`  ${show(r)}`);
if (!inBand.length) for (const r of rows.slice(0, 36)) console.log(`  ${show(r)}`);
