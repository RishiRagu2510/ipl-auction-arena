// The retention window's screens (P2-03; docs/adr/0029 and 0076): my squad on the left with the
// players I keep beside it in pick order; after the close, every team's picks.
import type { RetentionView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button } from '@arena/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUp, X } from 'lucide-react';
import { useState } from 'react';
import { api, formatLakh } from '../client';
import { PlayerName } from '../player-tags';
import { moveUp, summarize, toggle } from './retention';
import { TeamBadge } from './team-badge';

const ERROR_WORDS: Record<string, string> = {
  TOO_MANY_RETENTIONS: 'That is more players than you may keep.',
  TOO_MANY_CAPPED: 'At most 5 capped players.',
  TOO_MANY_UNCAPPED: 'At most 2 uncapped players.',
  PURSE_EXCEEDED: 'They cost more than your purse.',
  DUPLICATE_PLAYER: 'A player can be picked once.',
};
const money = (lakh: number) => (lakh ? formatLakh(lakh) : '₹0');
const BOX = 'min-w-0 rounded-2xl bg-night-800/50 p-3 ring-1 ring-night-700 sm:p-4';
const ICON =
  'grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-night-700 hover:text-ink';

export function RetentionPicker({ v, seasonId }: { v: RetentionView; seasonId: string }) {
  const qc = useQueryClient();
  const [picks, setPicks] = useState<number[]>(v.mine?.playerIds ?? []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(Boolean(v.mine));
  const sum = summarize(v, picks);
  const change = (next: number[]) => {
    setPicks(next);
    setSaved(false);
    setProblem(null);
  };
  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.submitRetention(seasonId, picks);
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ['retention'] });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Could not save your picks.');
    } finally {
      setBusy(false);
    }
  };
  if (v.kind === 'MEGA')
    return (
      <div className="flex flex-col gap-3">
        <p className="text-ink-muted">
          No retentions in a mega auction. All players enter the auction pool.
        </p>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        <Button className="self-start" busy={busy} onClick={() => void submit()}>
          Move to next season
        </Button>
      </div>
    );
  const byId = new Map(v.squad.map((p) => [p.playerId, p]));
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <fieldset className={BOX}>
        <legend className="float-left mb-1 w-full font-bold">Your squad</legend>
        <p className="clear-both mb-3 text-xs text-ink-muted">
          Keep up to {v.maxRetentions}: at most 5 capped (₹18, 14, 11, 18, 14 Cr in the order you
          pick) and 2 uncapped (₹4 Cr each).
        </p>
        <ul className="grid grid-cols-1 gap-1.5 md:grid-cols-2" data-testid="retention-squad">
          {v.squad.map((p) => {
            const on = picks.includes(p.playerId);
            return (
              <li key={p.playerId}>
                <label
                  className={`flex h-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ring-1 ${on ? 'bg-gold-400/10 ring-gold-400/60' : 'bg-night-900/70 ring-transparent hover:ring-night-500'}`}
                >
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-gold-400"
                    checked={on}
                    onChange={() => change(toggle(picks, p.playerId))}
                  />
                  <PlayerName p={p} uncapped={!p.isCapped} />
                  <span className="ml-auto shrink-0 text-right text-xs text-ink-muted">
                    Paid
                    <span className="block font-semibold tabular-nums text-ink">
                      {formatLakh(p.lastPrice)}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      <section className={`${BOX} flex flex-col gap-3`} aria-label="You keep">
        <h3 className="flex items-baseline justify-between gap-2 font-bold">
          You keep
          <span className="text-xs font-semibold tabular-nums text-ink-muted">
            {picks.length}/{v.maxRetentions}
          </span>
        </h3>
        {picks.length ? (
          <ol className="flex flex-col gap-1.5">
            {picks.map((id, i) => {
              const p = byId.get(id);
              if (!p) return null;
              return (
                <li
                  key={id}
                  className="flex items-center gap-2 rounded-xl bg-night-900/70 px-3 py-2"
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-gold-400 text-xs font-bold tabular-nums text-night-950">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 font-semibold">{p.name}</span>
                  <span className="shrink-0 font-bold tabular-nums text-gold-300">
                    {formatLakh(sum.prices[i] ?? 0)}
                  </span>
                  {p.isCapped && i > 0 ? (
                    <button
                      type="button"
                      className={ICON}
                      aria-label={`Pick ${p.name} earlier`}
                      onClick={() => change(moveUp(picks, id))}
                    >
                      <ArrowUp size={16} aria-hidden="true" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={ICON}
                    aria-label={`Do not keep ${p.name}`}
                    onClick={() => change(toggle(picks, id))}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-ink-muted">Nobody yet. Tick the players you want to keep.</p>
        )}
        <p className="sr-only" data-testid="retention-summary" aria-live="polite">
          Keeping {picks.length} of {v.maxRetentions} for {money(sum.cost)}, purse left{' '}
          {money(Math.max(0, sum.purseLeft))}
        </p>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[
            ['Cost', money(sum.cost)],
            ['Purse left', money(Math.max(0, sum.purseLeft))],
            ...(v.rtmInMini ? [['RTM cards', String(sum.rtmCards)]] : []),
          ].map(([what, n]) => (
            <div key={what} className="rounded-xl bg-night-900/70 px-1 py-2">
              <dt className="text-xs text-ink-muted">{what}</dt>
              <dd className="text-base font-bold tabular-nums">{n}</dd>
            </div>
          ))}
        </dl>
        {v.rtmInMini ? (
          <p className="text-xs text-ink-muted">
            A right-to-match card lets you win back a player you released. Fewer kept, more cards:
            you have {sum.rtmCards}.
          </p>
        ) : null}
        {sum.errors.map((e) => (
          <p key={e} className="text-bad" role="alert">
            {ERROR_WORDS[e] ?? e}
          </p>
        ))}
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        <Button disabled={!sum.canSubmit} busy={busy} onClick={submit}>
          {picks.length ? `Keep these ${picks.length}` : 'Keep nobody'}
        </Button>
        {saved ? (
          <p className="text-good" data-testid="retention-saved">
            Saved. You can change them until the window closes.
          </p>
        ) : null}
      </section>
    </div>
  );
}

/** Every team's picks, mine first. */
export function RetentionReveal({
  revealed,
  names,
  mine,
  team,
}: {
  revealed: NonNullable<RetentionView['revealed']>;
  /** Players' names by id, from the squads. */
  names: ReadonlyMap<number, string>;
  mine: number | null;
  team: (id: number) => string;
}) {
  const order = [...revealed].sort(
    (a, b) => Number(b.franchiseId === mine) - Number(a.franchiseId === mine),
  );
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {order.map((r) => (
        <li
          key={r.franchiseId}
          className={`rounded-2xl p-4 ring-1 ${r.franchiseId === mine ? 'bg-gold-400/10 ring-gold-400/50' : 'bg-night-800/50 ring-night-700'}`}
        >
          <div className="flex items-center gap-3">
            <TeamBadge id={r.franchiseId} />
            <span className="min-w-0 flex-1 font-bold">{team(r.franchiseId)}</span>
            <span className="shrink-0 text-right text-xs text-ink-muted">
              Kept {r.players.length}
              <span className="block text-base font-bold tabular-nums text-gold-300">
                {money(r.players.reduce((s, p) => s + p.price, 0))}
              </span>
            </span>
          </div>
          {r.players.length ? (
            <ul className="mt-2 flex flex-col divide-y divide-night-700/50 border-t border-night-700/70">
              {r.players.map((p) => (
                <li key={p.playerId} className="flex justify-between gap-3 py-1.5">
                  <span>{names.get(p.playerId) ?? 'A player'}</span>
                  <span className="tabular-nums text-ink-muted">{formatLakh(p.price)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 border-t border-night-700/70 pt-2 text-ink-muted">
              Nobody: the whole squad goes into the auction.
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
