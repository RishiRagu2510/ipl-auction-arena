// Making a trade offer (docs/adr/0065 and 0076): pick a team, tick players on both sides, see what the
// trade does to both teams, and send it. The server checks every trade again.
import type { TradesView } from '@arena/contracts';
import { Button } from '@arena/ui';
import { ArrowLeftRight, ArrowRight } from 'lucide-react';
import { useId, useState } from 'react';
import { formatLakh } from '../client';
import { PlayerName } from '../player-tags';
import { TeamBadge } from './team-badge';
import { names, previewTrade } from './trade-view';

type Squad = TradesView['squads'][number];

export function OfferForm({
  view,
  mine,
  team,
  busy,
  live,
  onSend,
}: {
  view: TradesView;
  mine: number;
  team: (f: number) => string;
  busy: boolean;
  live: boolean;
  onSend: (to: number, give: number[], take: number[], reset: () => void) => void;
}) {
  const partners = view.squads.filter((s) => s.franchiseId !== mine);
  const [partner, setPartner] = useState<number | null>(partners[0]?.franchiseId ?? null);
  const [give, setGive] = useState<number[]>([]);
  const [take, setTake] = useState<number[]>([]);
  const id = useId();
  if (partner === null) return null;
  const my = view.squads.find((s) => s.franchiseId === mine);
  const their = view.squads.find((s) => s.franchiseId === partner);
  const preview = previewTrade(view, mine, partner, give, take);
  const picked = give.length > 0 && take.length > 0;
  const chosen = (s: Squad | undefined, ids: number[]) =>
    (s?.players ?? []).filter((p) => ids.includes(p.playerId));
  const effect = (
    title: string,
    franchiseId: number,
    before: number,
    after: number,
    size: number,
  ) => (
    <div className="flex items-center gap-3 rounded-xl bg-night-900/70 px-3 py-2">
      <TeamBadge id={franchiseId} />
      <p className="min-w-0">
        <span className="block text-xs text-ink-muted">
          {title} · {size} players
        </span>
        <span className="flex flex-wrap items-center gap-1.5 font-semibold tabular-nums">
          {formatLakh(before)}
          <ArrowRight size={14} className="text-ink-muted" role="img" aria-label="becomes" />
          <span className={after >= before ? 'text-good' : 'text-gold-300'}>
            {formatLakh(Math.max(0, after))}
          </span>
        </span>
      </p>
    </div>
  );
  return (
    <section
      aria-labelledby={`${id}-make`}
      data-guide="offer"
      className="mb-5 rounded-2xl bg-night-800/50 p-3 text-sm ring-1 ring-night-700 sm:p-4"
    >
      <h3 id={`${id}-make`} className="mb-3 text-base font-bold">
        Make an offer
      </h3>
      <fieldset className="mb-4" data-testid="trade-partner">
        <legend className="mb-2 text-ink-muted">
          Trade with <span className="font-semibold text-ink">{team(partner)}</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {partners.map((s) => (
            <label
              key={s.franchiseId}
              className={`relative cursor-pointer rounded-xl p-1 ring-2 has-focus-visible:outline-3 has-focus-visible:outline-gold-400 ${partner === s.franchiseId ? 'bg-gold-400/15 ring-gold-400' : 'ring-transparent hover:ring-night-500'}`}
            >
              <input
                type="radio"
                name={`${id}-partner`}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                aria-label={team(s.franchiseId)}
                checked={partner === s.franchiseId}
                onChange={() => {
                  setPartner(s.franchiseId);
                  setTake([]);
                }}
              />
              <TeamBadge id={s.franchiseId} />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Players
          squad={my}
          chosen={give}
          onChange={setGive}
          title="You give"
          team={team(mine)}
          testId="trade-give"
        />
        <Players
          squad={their}
          chosen={take}
          onChange={setTake}
          title="You get"
          team={team(partner)}
          testId="trade-take"
        />
      </div>
      <div className="flex flex-col gap-3 rounded-2xl bg-night-950/60 p-3 ring-1 ring-night-700">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <p>
            <span className="block text-xs text-ink-muted">You give</span>
            <span className="font-semibold">{names(chosen(my, give)) || '–'}</span>
          </p>
          <ArrowLeftRight size={18} className="text-gold-400" aria-hidden="true" />
          <p className="text-right">
            <span className="block text-xs text-ink-muted">You get</span>
            <span className="font-semibold">{names(chosen(their, take)) || '–'}</span>
          </p>
        </div>
        <div aria-live="polite">
          {picked ? (
            <div className="flex flex-col gap-2" data-testid="trade-preview">
              <p className="text-xs text-ink-muted">After the trade</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {effect('Your purse', mine, my?.purse ?? 0, preview.myPurse, preview.mySize)}
                {effect(
                  team(partner),
                  partner,
                  their?.purse ?? 0,
                  preview.theirPurse,
                  preview.theirSize,
                )}
              </div>
              {preview.problems.length ? (
                <ul className="list-disc pl-5 text-bad">
                  {preview.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <p className="text-ink-muted">Tick at least one player on each side.</p>
          )}
        </div>
        <Button
          className="self-stretch sm:self-end"
          disabled={busy || !live || !picked || preview.problems.length > 0}
          onClick={() =>
            onSend(partner, give, take, () => {
              setGive([]);
              setTake([]);
            })
          }
        >
          Send offer
        </Button>
      </div>
    </section>
  );
}

function Players({
  squad,
  chosen,
  onChange,
  title,
  team,
  testId,
}: {
  squad: Squad | undefined;
  chosen: number[];
  onChange: (ids: number[]) => void;
  title: string;
  team: string;
  testId: string;
}) {
  return (
    <fieldset className="min-w-0" data-testid={testId}>
      <legend className="sr-only">
        {title}: {team}
      </legend>
      <div className="mb-2 flex items-center gap-2" aria-hidden="true">
        {squad ? <TeamBadge id={squad.franchiseId} /> : null}
        <span className="font-bold">{title}</span>
        <span className="ml-auto text-xs text-ink-muted">
          Purse{' '}
          <span className="font-semibold tabular-nums text-gold-300">
            {formatLakh(squad?.purse ?? 0)}
          </span>
        </span>
      </div>
      <ul className="flex max-h-96 flex-col gap-1.5 overflow-y-auto rounded-xl p-0.5">
        {(squad?.players ?? []).map((p) => {
          const on = chosen.includes(p.playerId);
          return (
            <li key={p.playerId}>
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ring-1 ${on ? 'bg-gold-400/10 ring-gold-400/60' : 'bg-night-900/70 ring-transparent hover:ring-night-500'}`}
              >
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-gold-400"
                  checked={on}
                  onChange={() =>
                    onChange(on ? chosen.filter((x) => x !== p.playerId) : [...chosen, p.playerId])
                  }
                />
                <PlayerName p={p} />
                <span className="ml-auto shrink-0 font-semibold tabular-nums text-gold-300">
                  {formatLakh(p.price)}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
