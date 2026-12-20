// The trade window in the room (owner decisions, 20 December 2026; docs/adr/0065): after the
// auction, owners swap players with other human owners before the season starts. Offers to answer,
// my offers waiting, a form to make one (its effect shown first, with the same rules the server
// applies), and the trades made. The creator starts the season; it starts by itself at the deadline.

import type { TradeOffer, TradesView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, Checkbox } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { Team } from '../auction/panel';
import { api, formatLakh } from '../client';
import { names, previewTrade, sortOffers } from './trade-view';

const ROLE_WORDS = {
  BAT: 'Batter',
  WK: 'Wicketkeeper',
  AR: 'All-rounder',
  PACE: 'Pace',
  SPIN: 'Spin',
};

export function TradesCard({
  seasonId,
  seasonNo,
  isCreator,
  live,
  teams,
}: {
  seasonId: string;
  seasonNo: number;
  isCreator: boolean;
  live: boolean;
  teams: Team[];
}) {
  const qc = useQueryClient();
  const trades = useQuery({ queryKey: ['trades', seasonId], queryFn: () => api.trades(seasonId) });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const id = useId();
  const team = (f: number) => teams.find((t) => t.franchiseId === f)?.name ?? `Franchise ${f}`;

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      after?.();
      await qc.invalidateQueries({ queryKey: ['trades', seasonId] });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const v = trades.data;
  if (!v) return null;
  const mine = v.myFranchise;
  const { forMe, fromMe, done } = sortOffers(v.trades, mine);
  const deadline = v.deadline
    ? new Date(v.deadline).toLocaleString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;
  const describe = (t: TradeOffer, fromView: boolean) => {
    const g = t.give.reduce((s, p) => s + p.price, 0);
    const k = t.take.reduce((s, p) => s + p.price, 0);
    return fromView
      ? `To ${team(t.to)}: your ${names(t.give)} (${formatLakh(g)}) for their ${names(t.take)} (${formatLakh(k)})`
      : `${team(t.from)} offer ${names(t.give)} (${formatLakh(g)}) for your ${names(t.take)} (${formatLakh(k)})`;
  };

  return (
    <Card>
      <div data-testid="trades">
        <h2 className="mb-2 text-lg font-bold">Trade window</h2>
        <p className="mb-2 text-sm text-ink-muted">
          Before season {seasonNo} starts, swap players with other owners. Each player keeps his
          price, so purses change by the difference. Bots do not trade.
        </p>
        {v.status === 'OPEN' && deadline ? (
          <p className="mb-4 text-sm text-ink-muted">
            The season starts by itself on {deadline}, unless the creator starts it sooner.
          </p>
        ) : null}
        {problem ? (
          <div className="mb-4">
            <Alert tone="error">{problem}</Alert>
          </div>
        ) : null}

        {v.status === 'OPEN' && isCreator ? (
          <div className="mb-5 flex flex-wrap items-center gap-3">
            {confirming ? (
              <>
                <p className="text-sm text-ink">Start season {seasonNo} now? Open offers lapse.</p>
                <Button
                  disabled={busy || !live}
                  onClick={() =>
                    run(
                      () => api.closeTrades(seasonId),
                      () => setConfirming(false),
                    )
                  }
                >
                  Yes, start the season
                </Button>
                <Button variant="secondary" onClick={() => setConfirming(false)}>
                  Not yet
                </Button>
              </>
            ) : (
              <Button disabled={busy || !live} onClick={() => setConfirming(true)}>
                Start the season
              </Button>
            )}
          </div>
        ) : null}

        {forMe.length ? (
          <section aria-labelledby={`${id}-for-me`} className="mb-5">
            <h3 id={`${id}-for-me`} className="mb-2 font-semibold">
              Offers for you
            </h3>
            <ul className="flex flex-col gap-3" data-testid="offers-for-me">
              {forMe.map((t) => (
                <li
                  key={t.tradeId}
                  className="rounded-xl bg-night-800 p-3 text-sm ring-1 ring-night-600"
                >
                  <p className="mb-2">{describe(t, false)}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={busy || !live}
                      onClick={() => run(() => api.answerTrade(t.tradeId, 'ACCEPT'))}
                    >
                      Accept
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy || !live}
                      onClick={() => run(() => api.answerTrade(t.tradeId, 'DECLINE'))}
                    >
                      Decline
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {fromMe.length ? (
          <section aria-labelledby={`${id}-from-me`} className="mb-5">
            <h3 id={`${id}-from-me`} className="mb-2 font-semibold">
              Your offers, waiting for an answer
            </h3>
            <ul className="flex flex-col gap-3" data-testid="offers-from-me">
              {fromMe.map((t) => (
                <li
                  key={t.tradeId}
                  className="rounded-xl bg-night-800 p-3 text-sm ring-1 ring-night-600"
                >
                  <p className="mb-2">{describe(t, true)}</p>
                  <Button
                    variant="secondary"
                    disabled={busy || !live}
                    onClick={() => run(() => api.answerTrade(t.tradeId, 'WITHDRAW'))}
                  >
                    Withdraw
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {v.status === 'OPEN' && mine !== null && v.squads.some((s) => s.franchiseId === mine) ? (
          <OfferForm
            view={v}
            mine={mine}
            team={team}
            busy={busy}
            live={live}
            onSend={(to, give, take, reset) =>
              run(() => api.offerTrade(seasonId, { toFranchiseId: to, give, take }), reset)
            }
          />
        ) : null}

        <section aria-labelledby={`${id}-done`}>
          <h3 id={`${id}-done`} className="mb-2 font-semibold">
            Trades made
          </h3>
          {done.length ? (
            <ul className="flex flex-col gap-2 text-sm" data-testid="trades-done">
              {done.map((t) => (
                <li key={t.tradeId}>
                  {team(t.from)} sent {names(t.give)} to {team(t.to)} for {names(t.take)}.
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-faint">None yet.</p>
          )}
        </section>
      </div>
    </Card>
  );
}

function OfferForm({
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
  const flip = (list: number[], set: (x: number[]) => void, playerId: number) =>
    set(list.includes(playerId) ? list.filter((x) => x !== playerId) : [...list, playerId]);
  const preview = previewTrade(view, mine, partner, give, take);
  const picked = give.length > 0 && take.length > 0;
  const players = (
    squad: typeof my,
    chosen: number[],
    set: (x: number[]) => void,
    legend: string,
    testId: string,
  ) => (
    <fieldset className="min-w-0" data-testid={testId}>
      <legend className="mb-2 font-semibold">{legend}</legend>
      <div className="flex flex-col gap-2">
        {(squad?.players ?? []).map((p) => (
          <Checkbox
            key={p.playerId}
            checked={chosen.includes(p.playerId)}
            onChange={() => flip(chosen, set, p.playerId)}
            label={`${p.name} · ${ROLE_WORDS[p.role]}${p.isOverseas ? ' · Overseas' : ''} · ${formatLakh(p.price)}`}
          />
        ))}
      </div>
    </fieldset>
  );

  return (
    <section aria-labelledby={`${id}-make`} className="mb-5 rounded-xl p-4 ring-1 ring-night-600">
      <h3 id={`${id}-make`} className="mb-3 font-semibold">
        Make an offer
      </h3>
      <label className="mb-4 flex max-w-xs flex-col gap-1 text-sm">
        <span className="text-ink-muted">Trade with</span>
        <select
          className="min-h-11 rounded-lg bg-night-800 px-3 text-ink ring-1 ring-night-600"
          value={partner}
          onChange={(e) => {
            setPartner(Number(e.target.value));
            setTake([]);
          }}
          data-testid="trade-partner"
        >
          {partners.map((s) => (
            <option key={s.franchiseId} value={s.franchiseId}>
              {team(s.franchiseId)}
            </option>
          ))}
        </select>
      </label>
      <div className="mb-4 grid grid-cols-1 gap-6 md:grid-cols-2">
        {players(my, give, setGive, 'You give', 'trade-give')}
        {players(their, take, setTake, `You get from ${team(partner)}`, 'trade-take')}
      </div>
      {picked ? (
        <div className="mb-3 text-sm" aria-live="polite" data-testid="trade-preview">
          <p>
            After the trade: your purse {formatLakh(Math.max(0, preview.myPurse))} ({preview.mySize}{' '}
            players); {team(partner)}: {formatLakh(Math.max(0, preview.theirPurse))} (
            {preview.theirSize} players).
          </p>
          {preview.problems.length ? (
            <ul className="mt-2 list-disc pl-5 text-bad">
              {preview.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <Button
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
    </section>
  );
}
