// "Your squad" in the trade window (docs/adr/0077): facts to trade by.
import type { SquadsResponse } from '@arena/contracts';
import { Card } from '@arena/ui';
import { formatLakh } from '../client';
import { RoleTag } from '../player-tags';
import { squadReport } from './squad-report';

const nth = (n: number) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;

export function SquadReportCard({
  franchises,
  mine,
  basePrice,
}: {
  franchises: SquadsResponse['franchises'];
  mine: number;
  basePrice: ReadonlyMap<number, number>;
}) {
  const r = squadReport(franchises, mine, basePrice);
  if (!r) return null;
  const box = 'rounded-2xl bg-night-800/50 p-4 ring-1 ring-night-700';
  return (
    <Card>
      <div className="flex flex-col gap-4 text-sm" data-testid="squad-report">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">Your squad</h2>
          <p className="text-ink-muted">
            {r.size} players, {r.overseas} overseas · {formatLakh(r.spent)} spent, the{' '}
            {r.spentRank === 1 ? 'most' : `${nth(r.spentRank)} most`} in the league
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {r.roles.map((x) => (
            <li key={x.role} className="rounded-2xl bg-night-800/50 p-3 ring-1 ring-night-700">
              <RoleTag role={x.role} />
              <span className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-bold tabular-nums">{x.count}</span>
                <span className="text-xs text-ink-muted">
                  average {(x.averageTenths / 10).toFixed(1)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className={box}>
            <h3 className="text-xs text-ink-muted">Best buy</h3>
            {r.bargain ? (
              <>
                <p className="font-bold">
                  {r.bargain.player.name}{' '}
                  <span className="text-good">{formatLakh(r.bargain.player.price)}</span>
                </p>
                <p className="text-xs text-ink-muted">
                  {r.bargain.others} others with his role and base price went for{' '}
                  {formatLakh(r.bargain.average)} on average.
                </p>
              </>
            ) : (
              <p className="text-ink-muted">Nobody went clearly below his going price.</p>
            )}
          </div>
          <div className={box}>
            <h3 className="text-xs text-ink-muted">Dearest player</h3>
            {r.dearest ? (
              <>
                <p className="font-bold">
                  {r.dearest.name}{' '}
                  <span className="text-gold-300">{formatLakh(r.dearest.price)}</span>
                </p>
                <p className="text-xs text-ink-muted">
                  {Math.round((r.dearest.price * 100) / Math.max(1, r.spent))}% of what you spent.
                </p>
              </>
            ) : null}
          </div>
          <div className={box}>
            <h3 className="text-xs text-ink-muted">What is missing</h3>
            {r.gaps.length ? (
              <ul className="font-semibold text-amber-200">
                {r.gaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            ) : (
              <p className="text-good">Nothing: every role is covered.</p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
