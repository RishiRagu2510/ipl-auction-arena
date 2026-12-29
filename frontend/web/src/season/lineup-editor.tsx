// The lineup screen (P4-03; docs/adr/0043 and 0076): the batting order on the left, everyone else and
// the team check on the right. Each player is in one list only.
import type { MatchesView } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button } from '@arena/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { api } from '../client';
import {
  check,
  type Draft,
  draftOf,
  move,
  place,
  type Squad,
  swapIn,
  type XiReport,
  xiReport,
} from './lineup';

type Player = Squad[number];

const ROLES: Record<Player['role'], [string, string]> = {
  BAT: ['Batter', 'bg-sky-500/15 text-sky-300 ring-sky-500/30'],
  WK: ['Keeper', 'bg-purple-500/15 text-purple-300 ring-purple-500/30'],
  AR: ['All-rounder', 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30'],
  PACE: ['Pace', 'bg-orange-500/15 text-orange-300 ring-orange-500/30'],
  SPIN: ['Spin', 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30'],
};

const PlayerName = ({ p }: { p: Player }) => (
  <span className="min-w-0">
    <span className="block font-semibold">{p.name}</span>
    <span className="mt-0.5 flex flex-wrap gap-1 text-[10px] font-semibold">
      <span className={`rounded px-1.5 py-0.5 ring-1 ${ROLES[p.role][1]}`}>{ROLES[p.role][0]}</span>
      {p.isOverseas ? (
        <span className="rounded bg-gold-400/15 px-1.5 py-0.5 text-gold-300">Overseas</span>
      ) : null}
    </span>
  </span>
);

const Box = ({
  title,
  count,
  children,
}: {
  title: string;
  count?: string;
  children: ReactNode;
}) => (
  <section
    className="rounded-2xl bg-night-800/50 p-3 ring-1 ring-night-700 sm:p-4"
    aria-label={title}
  >
    <h3 className="mb-2 flex items-baseline justify-between gap-2 font-bold">
      {title}
      {count ? (
        <span className="text-xs font-semibold tabular-nums text-ink-muted">{count}</span>
      ) : null}
    </h3>
    {children}
  </section>
);

/** Captain or keeper: one of the eleven. */
const Pick = ({
  group,
  text,
  label,
  checked,
  onPick,
}: {
  group: string;
  text: string;
  label: string;
  checked: boolean;
  onPick: () => void;
}) => (
  <label
    className={`relative grid h-8 min-w-9 cursor-pointer place-items-center rounded-lg px-1.5 text-xs font-bold ring-1 has-focus-visible:outline-3 has-focus-visible:outline-gold-400 ${
      checked
        ? 'bg-gold-400 text-night-950 ring-gold-400'
        : 'text-ink-muted ring-night-600 hover:text-ink'
    }`}
  >
    <input
      type="radio"
      name={group}
      aria-label={label}
      className="absolute inset-0 size-full cursor-pointer opacity-0"
      checked={checked}
      onChange={onPick}
    />
    {text}
  </label>
);

const ICON =
  'grid size-8 place-items-center rounded-lg text-ink-muted hover:bg-night-700 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40';
const SMALL =
  'min-h-8 shrink-0 rounded-lg px-2.5 text-xs font-semibold ring-1 disabled:cursor-not-allowed disabled:opacity-40';
const GOLD = `${SMALL} bg-gold-400/15 text-gold-300 ring-gold-400/50 hover:bg-gold-400/25`;
const PLAIN = `${SMALL} bg-night-900 text-ink ring-night-600 hover:ring-ink-faint`;

export function LineupEditor({
  v,
  seasonId,
  live,
}: {
  v: MatchesView;
  seasonId: string;
  live: boolean;
}) {
  const qc = useQueryClient();
  const me = v.me as NonNullable<MatchesView['me']>;
  const [draft, setDraft] = useState<Draft>(() => draftOf(me.lineup));
  const [saved, setSaved] = useState(me.lineupSource === 'OWNER');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Who comes in, while I choose who makes way. */
  const [coming, setComing] = useState<number | null>(null);
  const change = (d: Draft) => {
    setDraft(d);
    setSaved(false);
    setProblem(null);
    setComing(null);
  };
  const result = check(me.squad, draft);
  const byId = new Map(me.squad.map((p) => [p.playerId, p]));
  const listed = (ids: number[]) =>
    ids.map((id) => byId.get(id)).filter((p): p is Player => Boolean(p));
  const xi = listed(draft.xi);
  const subs = listed(draft.subs);
  const out = me.squad.filter(
    (p) => !draft.xi.includes(p.playerId) && !draft.subs.includes(p.playerId),
  );
  const full = draft.xi.length >= 11;
  const submit = async () => {
    if (!result.lineup) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.submitLineup(seasonId, result.lineup);
      setSaved(true);
      await qc.invalidateQueries({ queryKey: ['matches', seasonId] });
    } catch (e) {
      setProblem(e instanceof ApiFailure ? e.message : 'Could not save your lineup.');
    } finally {
      setBusy(false);
    }
  };
  const toXi = (p: Player) =>
    full ? (
      <button
        type="button"
        className={GOLD}
        aria-label={`Swap in ${p.name}`}
        aria-pressed={coming === p.playerId}
        onClick={() => setComing(coming === p.playerId ? null : p.playerId)}
      >
        Swap in
      </button>
    ) : (
      <button
        type="button"
        className={GOLD}
        aria-label={`Put ${p.name} in the XI`}
        onClick={() => change(place(draft, p.playerId, 'XI'))}
      >
        XI
      </button>
    );
  const bench = (p: Player, more: ReactNode) => (
    <li
      key={p.playerId}
      className={`flex items-center gap-1.5 rounded-xl px-3 py-2 ${coming === p.playerId ? 'bg-gold-400/10 ring-1 ring-gold-400/60' : 'bg-night-900/70'}`}
    >
      <span className="mr-auto min-w-0">
        <PlayerName p={p} />
      </span>
      {toXi(p)}
      {more}
    </li>
  );
  return (
    <div className="flex flex-col gap-3" data-testid="lineup">
      <p className="text-ink-muted" aria-live="polite">
        {coming !== null
          ? `Who makes way for ${byId.get(coming)?.name}? Press Swap out beside him.`
          : me.lineupSource === 'LAST' && !saved
            ? 'This is your last lineup. It will be used again unless you change it.'
            : !me.lineup
              ? 'Pick 11 in batting order and up to 5 Impact substitutes. Without a lineup, the AI picks one.'
              : 'C is your captain and WK your wicketkeeper. The arrows change the batting order.'}
      </p>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <Box title="Batting order" count={`${xi.length}/11`}>
          {xi.length ? (
            <ol className="flex flex-col gap-1.5" aria-label="Batting order">
              {xi.map((p, i) => (
                <li
                  key={p.playerId}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-night-900/70 px-3 py-2"
                >
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-night-700 text-xs font-bold tabular-nums">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 basis-40">
                    <PlayerName p={p} />
                  </span>
                  {coming !== null ? (
                    <button
                      type="button"
                      className={GOLD}
                      aria-label={`Swap out ${p.name}`}
                      onClick={() => change(swapIn(draft, coming, p.playerId))}
                    >
                      Swap out
                    </button>
                  ) : (
                    <span className="ml-auto flex items-center gap-1">
                      <Pick
                        group="captain"
                        text="C"
                        label={`C: ${p.name} is captain`}
                        checked={draft.captainId === p.playerId}
                        onPick={() => change({ ...draft, captainId: p.playerId })}
                      />
                      <Pick
                        group="keeper"
                        text="WK"
                        label={`WK: ${p.name} keeps wicket`}
                        checked={draft.keeperId === p.playerId}
                        onPick={() => change({ ...draft, keeperId: p.playerId })}
                      />
                      <button
                        type="button"
                        className={`${ICON} ml-1`}
                        aria-label={`Move ${p.name} up`}
                        disabled={i === 0}
                        onClick={() => change(move(draft, p.playerId, -1))}
                      >
                        <ArrowUp size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={ICON}
                        aria-label={`Move ${p.name} down`}
                        disabled={i === xi.length - 1}
                        onClick={() => change(move(draft, p.playerId, 1))}
                      >
                        <ArrowDown size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={ICON}
                        aria-label={`Take ${p.name} out of the XI`}
                        onClick={() => change(place(draft, p.playerId, 'OUT'))}
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-ink-muted">Nobody yet. Press XI beside a player to pick him.</p>
          )}
        </Box>
        <div className="flex flex-col gap-4">
          <Box title="Impact substitutes" count={`${subs.length}/5`}>
            {subs.length ? (
              <ul className="flex flex-col gap-1.5">
                {subs.map((p) =>
                  bench(
                    p,
                    <button
                      type="button"
                      className={ICON}
                      aria-label={`Leave ${p.name} out`}
                      onClick={() => change(place(draft, p.playerId, 'OUT'))}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>,
                  ),
                )}
              </ul>
            ) : (
              <p className="text-ink-muted">None yet. You can name up to 5.</p>
            )}
          </Box>
          {out.length ? (
            <Box title="Not picked" count={String(out.length)}>
              <ul className="flex flex-col gap-1.5">
                {out.map((p) =>
                  bench(
                    p,
                    <button
                      type="button"
                      className={PLAIN}
                      disabled={subs.length >= 5}
                      aria-label={`Sub: make ${p.name} a substitute`}
                      onClick={() => change(place(draft, p.playerId, 'SUB'))}
                    >
                      Sub
                    </button>,
                  ),
                )}
              </ul>
            </Box>
          ) : null}
          <TeamCheck report={xiReport(me.squad, draft)} niggle={niggle(draft, byId)}>
            {result.problems.length ? (
              <ul className="text-xs text-bad">
                {result.problems.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : null}
            {problem ? <Alert tone="error">{problem}</Alert> : null}
            <Button disabled={!live || !result.lineup} busy={busy} onClick={submit}>
              {saved ? 'Lineup saved' : 'Save lineup'}
            </Button>
          </TeamCheck>
        </div>
      </div>
    </div>
  );
}

/** The "injury alert" as it was: a suggestion only, with no effect on the match. */
function niggle(draft: Draft, byId: Map<number, Player>): string | null {
  if (!draft.xi.length || draft.xi.reduce((s, id) => s + id, 0) % 4 !== 0) return null;
  const hurt = byId.get(draft.xi.at(-1) ?? -1);
  if (!hurt) return null;
  const sub = draft.subs.map((id) => byId.get(id)).find(Boolean);
  return `${hurt.name} has a minor niggle. Recommend swapping with a Substitute${sub ? ` (e.g. ${sub.name})` : ''}.`;
}

const Meter = ({ label, of10 }: { label: string; of10: number }) => (
  <div>
    <p className="mb-1 flex justify-between text-xs">
      <span className="text-ink-muted">{label}</span>
      <span className="font-semibold tabular-nums">{of10}/10</span>
    </p>
    <div className="h-1.5 overflow-hidden rounded-full bg-night-700" aria-hidden="true">
      <div className="h-full rounded-full bg-gold-400" style={{ width: `${of10 * 10}%` }} />
    </div>
  </div>
);

function TeamCheck({
  report: r,
  niggle,
  children,
}: {
  report: XiReport;
  niggle: string | null;
  children: ReactNode;
}) {
  return (
    <Box title="Team check" count={`Rating ${r.score}/100`}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-4">
          <Meter label="Batting" of10={r.batting} />
          <Meter label="Bowling" of10={r.bowling} />
        </div>
        <p className="text-xs text-ink-muted">
          Overseas {r.overseas}/4 · keepers {r.keepers}
        </p>
        {niggle ? (
          <p className="rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-200 ring-1 ring-amber-500/40">
            <span className="font-semibold">Injury Alert:</span> {niggle}
          </p>
        ) : null}
        {r.gaps.length ? (
          <ul className="flex flex-col gap-1 text-xs text-amber-200">
            {r.gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-good">Balanced: batting depth, a keeper and 5 bowlers.</p>
        )}
        {children}
      </div>
    </Box>
  );
}
