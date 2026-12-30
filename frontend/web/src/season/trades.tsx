// The trade window in the room (owner decisions, 20 December 2026; docs/adr/0065): after the
// auction, owners swap players with other human owners before the season starts. Offers to answer,
// my offers waiting, a form to make one (its effect shown first, with the same rules the server
// applies), and the trades made. The creator starts the season; it starts by itself at the deadline.

import type { TradeOffer } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight } from 'lucide-react';
import { useId, useState } from 'react';
import type { Team } from '../auction/panel';
import { api, formatLakh } from '../client';
import { OfferForm } from './offer-form';
import { TeamBadge } from './team-badge';
import { sortOffers } from './trade-view';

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
  const [saidNo, setSaidNo] = useState<number | null>(null);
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
  return (
    <Card>
      <div data-testid="trades">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="text-lg font-bold">Trade window</h2>
            <p className="text-sm text-ink-muted">
              Swap players before season {seasonNo} starts. Each player keeps his price, so purses
              change by the difference. Bots answer at once.
              {v.status === 'OPEN' && deadline
                ? ` The season starts by itself on ${deadline}, unless the creator starts it sooner.`
                : ''}
            </p>
          </div>
          {v.status === 'OPEN' && isCreator && !confirming ? (
            <Button
              data-guide="start-season"
              disabled={busy || !live}
              onClick={() => setConfirming(true)}
            >
              Start the season
            </Button>
          ) : null}
        </div>
        {problem ? (
          <div className="mb-4">
            <Alert tone="error">{problem}</Alert>
          </div>
        ) : null}

        {v.status === 'OPEN' && isCreator && confirming ? (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl bg-gold-400/10 p-4 ring-1 ring-gold-400/40">
            <p className="mr-auto text-sm">Start season {seasonNo} now? Open offers lapse.</p>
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
                  className="rounded-2xl bg-gold-400/5 p-4 text-sm ring-1 ring-gold-400/50"
                >
                  <p className="mb-2 font-semibold">{team(t.from)} offer you a trade</p>
                  <Swap
                    left={{ id: t.from, word: 'You get', players: t.give }}
                    right={{ id: t.to, word: 'You give', players: t.take }}
                  />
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
                  className="rounded-2xl bg-night-800/50 p-4 text-sm ring-1 ring-night-700"
                >
                  <Swap
                    left={{ id: t.from, word: 'You give', players: t.give }}
                    right={{ id: t.to, word: `You get from ${team(t.to)}`, players: t.take }}
                  />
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
              run(async () => {
                const t = await api.offerTrade(seasonId, { toFranchiseId: to, give, take });
                setSaidNo(t.status === 'DECLINED' ? to : null); // a bot answers at once
                if (t.status !== 'DECLINED') reset();
              })
            }
          />
        ) : null}

        {saidNo !== null ? (
          <p className="mb-4 text-sm text-amber-200" role="status" data-testid="bot-said-no">
            {team(saidNo)} said no: they value what they would lose more. Offer a better player.
          </p>
        ) : null}

        <section aria-labelledby={`${id}-done`}>
          <h3 id={`${id}-done`} className="mb-2 font-semibold">
            Trades made
          </h3>
          {done.length ? (
            <ul className="flex flex-col gap-2 text-sm" data-testid="trades-done">
              {done.map((t) => (
                <li
                  key={t.tradeId}
                  className={`rounded-2xl p-4 pb-1 ring-1 ${t.from === mine || t.to === mine ? 'bg-gold-400/5 ring-gold-400/50' : 'bg-night-800/50 ring-night-700'}`}
                >
                  <Swap
                    left={{ id: t.from, word: `${team(t.from)} sent`, players: t.give }}
                    right={{ id: t.to, word: `${team(t.to)} sent`, players: t.take }}
                  />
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

interface Side {
  id: number;
  word: string;
  players: TradeOffer['give'];
}

/** Both sides of a trade, each player with the price he carries. */
function Swap({ left, right }: { left: Side; right: Side }) {
  const side = (s: Side, end: boolean) => (
    <div
      className={`flex min-w-0 items-start gap-3 ${end ? 'sm:flex-row-reverse sm:text-right' : ''}`}
    >
      <TeamBadge id={s.id} />
      <div className="min-w-0">
        <p className="text-xs text-ink-muted">{s.word}</p>
        <ul>
          {s.players.map((p) => (
            <li key={p.playerId}>
              <span className="font-semibold">{p.name}</span>{' '}
              <span className="whitespace-nowrap tabular-nums text-gold-300">
                {formatLakh(p.price)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
  return (
    <div className="mb-3 grid grid-cols-1 items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
      {side(left, false)}
      <ArrowLeftRight size={18} className="text-gold-400 max-sm:hidden" aria-hidden="true" />
      {side(right, true)}
    </div>
  );
}
