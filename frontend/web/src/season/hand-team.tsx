// "My team" during a hand cricket match (docs/adr/0081): who comes in next, and the Impact Player.
// Every press is sent at once and holds from the next ball; the server decides what is allowed.
import type { HandView } from '@arena/contracts';
import { Button } from '@arena/ui';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';
import { PlainTag } from '../player-tags';
import { moved, swapNotice } from './hand-view';
import { StarMark, type StarOf } from './stars';

type Team = NonNullable<HandView['team']>;
export type TeamChange = { order: number[] } | { impact: { in: number; out: number } };

const ICON =
  'grid size-9 shrink-0 place-items-center rounded-lg text-ink-muted ring-1 ring-night-600 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40';
const SELECT = 'min-h-11 w-full rounded-xl bg-night-900 px-3 ring-1 ring-night-500';

export function HandTeam({
  team,
  star,
  disabled,
  onChange,
}: {
  team: Team;
  star: (playerId: number) => StarOf | undefined;
  disabled: boolean;
  onChange: (c: TeamChange) => void;
}) {
  const ids = team.waiting.map((p) => p.playerId);
  return (
    <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2" data-testid="hand-team">
      <section
        className="rounded-xl bg-night-900/70 p-3 ring-1 ring-night-700"
        aria-label="Batters to come"
      >
        <h3 className="font-bold">Batters to come</h3>
        <p className="mb-2 text-xs text-ink-muted">
          {ids.length
            ? 'The first one comes in next. A new batter can still be changed before his first ball.'
            : 'Your team has batted.'}
        </p>
        <ol className="flex flex-col gap-1.5">
          {team.waiting.map((p, i) => (
            <li
              key={p.playerId}
              className="flex items-center gap-2 rounded-lg bg-night-800 px-2.5 py-1.5"
            >
              <span className="min-w-0 flex-1">
                <span className="mr-2 font-semibold">
                  {p.name}
                  <StarMark star={star(p.playerId)} />
                </span>
                {p.bowls ? <PlainTag>Bowls</PlainTag> : null}
              </span>
              <button
                type="button"
                className={ICON}
                aria-label={`Send ${p.name} in earlier`}
                disabled={disabled || i === 0}
                onClick={() => onChange({ order: moved(ids, i, -1) })}
              >
                <ArrowUp size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={ICON}
                aria-label={`Send ${p.name} in later`}
                disabled={disabled || i === ids.length - 1}
                onClick={() => onChange({ order: moved(ids, i, 1) })}
              >
                <ArrowDown size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      </section>
      <section
        className="rounded-xl bg-night-900/70 p-3 ring-1 ring-night-700"
        aria-label="Impact Player"
      >
        <h3 className="font-bold">Impact Player</h3>
        <p className="mb-2 text-xs text-ink-muted" data-testid="impact-text">
          {swapNotice(team)}
        </p>
        {team.impact.options.length ? (
          <Swap
            // Other options: choose again.
            key={team.impact.options.map((o) => `${o.in.playerId}:${o.outs.length}`).join()}
            options={team.impact.options}
            disabled={disabled}
            onSwap={(impact) => onChange({ impact })}
          />
        ) : null}
      </section>
    </div>
  );
}

function Swap({
  options,
  disabled,
  onSwap,
}: {
  options: Team['impact']['options'];
  disabled: boolean;
  onSwap: (s: { in: number; out: number }) => void;
}) {
  const [coming, setComing] = useState<number | null>(null);
  const [going, setGoing] = useState<number | null>(null);
  const chosen = options.find((o) => o.in.playerId === coming);
  const out = chosen?.outs.find((p) => p.playerId === going);
  return (
    <div className="flex flex-col gap-2">
      <select
        aria-label="Bring on"
        className={SELECT}
        value={coming ?? ''}
        onChange={(e) => setComing(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">Bring on…</option>
        {options.map((o) => (
          <option key={o.in.playerId} value={o.in.playerId}>
            {o.in.name}
            {o.in.bowls ? ' (bowls)' : ''}
          </option>
        ))}
      </select>
      <select
        aria-label="In place of"
        className={SELECT}
        value={out ? out.playerId : ''}
        disabled={!chosen}
        onChange={(e) => setGoing(e.target.value ? Number(e.target.value) : null)}
      >
        <option value="">In place of…</option>
        {chosen?.outs.map((p) => (
          <option key={p.playerId} value={p.playerId}>
            {p.name}
            {p.bowls ? ' (bowls)' : ''}
          </option>
        ))}
      </select>
      <Button
        disabled={disabled || !chosen || !out}
        onClick={() => chosen && out && onSwap({ in: chosen.in.playerId, out: out.playerId })}
      >
        {chosen && out ? `${chosen.in.name} for ${out.name}` : 'Make the swap'}
      </Button>
    </div>
  );
}
