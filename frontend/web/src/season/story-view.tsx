// The season's story on screen (docs/adr/0075): the playoff race, the milestones, the team of the
// season, and a match's charts. Only this league's own matches.
import type { Highlights, Scorecard } from '@arena/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { overs, STAGE_WORDS } from './lineup';
import {
  bestStand,
  type Figures,
  type InARow,
  type LandmarkCue,
  landmark,
  MILESTONE_WORDS,
  partnerships,
  raceLine,
  turningLine,
  turningPoint,
  wicketsIn,
  wicketsInARow,
} from './story';
import { TeamBadge } from './team-badge';

type Name = (franchiseId: number) => string;

/** Under 'table', so everything that refreshes the table refreshes this too. */
export const useHighlights = (seasonId: string) =>
  useQuery({
    queryKey: ['table', 'highlights', seasonId],
    queryFn: () => api.highlights(seasonId),
  }).data;

/** What my team needs, while the league stage is on. */
export function MyRace({ h, name }: { h: Highlights; name: Name }) {
  const mine = h.race.find((r) => r.franchiseId === h.myFranchise);
  if (!mine || !h.race.some((r) => r.left > 0)) return null;
  return (
    <p
      className="flex items-center gap-3 rounded-2xl bg-gold-400/10 px-4 py-3 ring-1 ring-gold-400/40"
      data-testid="my-race"
    >
      <TeamBadge id={mine.franchiseId} />
      <span>
        <span className="block text-xs text-ink-muted">What {name(mine.franchiseId)} need</span>
        <span className="text-base font-bold text-gold-300">{raceLine(mine)}</span>
      </span>
    </p>
  );
}

/** What each team needs, while the league stage is on. */
export function PlayoffRace({ h, name }: { h: Highlights; name: Name }) {
  if (!h.race.some((r) => r.left > 0)) return null;
  return (
    <details data-testid="playoff-race">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-gold-300">
        What every team needs
      </summary>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(['A', 'B'] as const).map((t) => (
          <div key={t} className="rounded-2xl bg-night-800/50 p-3 ring-1 ring-night-700 sm:p-4">
            <h3 className="mb-1 font-bold">Table {t}</h3>
            <ul className="flex flex-col divide-y divide-night-700/50">
              {h.race
                .filter((r) => r.table === t)
                .map((r) => (
                  <li key={r.franchiseId} className="flex items-center gap-3 py-2">
                    <TeamBadge id={r.franchiseId} />
                    <span>
                      <span className="block font-semibold">{name(r.franchiseId)}</span>
                      <span
                        className={`block text-xs ${r.status === 'THROUGH' ? 'text-good' : 'text-ink-muted'}`}
                      >
                        {raceLine(r)}
                      </span>
                    </span>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </details>
  );
}

type Milestone = Highlights['milestones'][number];
const KINDS: [Milestone['kind'], string][] = [
  ['HUNDRED', 'Hundreds'],
  ['FIFTY', 'Fifties'],
  ['FIVE_WICKETS', 'Five wickets'],
  ['HAT_TRICK', 'Hat-tricks'],
];

const SHOWN = 6;
/** Fifties, hundreds, five wickets and hat-tricks of the season, the latest first, or one kind. */
export function Milestones({ h, name }: { h: Highlights; name: Name }) {
  const [kind, setKind] = useState<Milestone['kind'] | null>(null);
  const [all, setAll] = useState(false);
  if (!h.milestones.length) return null;
  const of = (k: Milestone['kind'] | null) =>
    h.milestones.filter((m) => k === null || m.kind === k);
  const list = of(kind);
  const shown = all ? list : list.slice(0, SHOWN);
  return (
    <div data-testid="milestones">
      <h3 className="mb-2 text-base font-bold">Milestones</h3>
      <fieldset className="mb-3 flex flex-wrap gap-2">
        <legend className="sr-only">Show</legend>
        {[[null, 'All'] as const, ...KINDS]
          .filter(([k]) => of(k).length)
          .map(([k, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                setAll(false);
              }}
              className={`min-h-9 rounded-full px-3 text-xs font-semibold ring-1 ${kind === k ? 'bg-gold-400 text-night-950 ring-gold-400' : 'bg-night-800 text-ink-muted ring-night-700 hover:text-ink'}`}
            >
              {label} {of(k).length}
            </button>
          ))}
      </fieldset>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {shown.map((m) => (
          <li
            key={`${m.matchNo}-${m.playerId}-${m.kind}`}
            className="flex items-center gap-3 rounded-2xl bg-night-800/50 px-4 py-3 ring-1 ring-night-700"
          >
            <TeamBadge id={m.franchiseId} />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{m.name}</span>
              <span className="sr-only">for {name(m.franchiseId)}, </span>
              <span className="block text-xs text-ink-muted">
                against {name(m.opponent)},{' '}
                {m.stage === 'LEAGUE' ? `match ${m.matchNo}` : STAGE_WORDS[m.stage]}
              </span>
            </span>
            <span className="shrink-0 text-right">
              {m.figures ? (
                <span className="block text-base font-bold tabular-nums text-gold-300">
                  {m.figures}
                </span>
              ) : null}
              <span className="block text-xs text-ink-muted">{MILESTONE_WORDS[m.kind]}</span>
            </span>
          </li>
        ))}
      </ul>
      {list.length > SHOWN ? (
        <button
          type="button"
          className="mt-1 min-h-11 font-semibold text-gold-300 hover:text-gold-400"
          onClick={() => setAll(!all)}
        >
          {all ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      ) : null}
    </div>
  );
}

const ROLES: [string, Highlights['team'][number]['role'][]][] = [
  ['Batters', ['BAT']],
  ['Keeper', ['WK']],
  ['All-rounders', ['AR']],
  ['Bowlers', ['PACE', 'SPIN']],
];

/** The best XI, with the awards. */
export function TeamOfSeason({ seasonId }: { seasonId: string }) {
  const teams = useFranchises();
  const name: Name = (id) =>
    teams.data?.find((t) => t.franchiseId === id)?.name ?? `Franchise ${id}`;
  const team = useHighlights(seasonId)?.team ?? [];
  if (!team.length) return null;
  return (
    <div
      className="rounded-xl bg-night-800/70 p-4 ring-1 ring-night-700"
      data-testid="team-of-season"
    >
      <h3 className="font-bold">Team of the season</h3>
      <p className="mb-3 text-xs text-ink-muted">
        The best XI by MVP points: 4 batters, a keeper, 2 all-rounders and 4 bowlers, at most 4
        overseas.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {ROLES.map(([title, roles]) => {
          const players = team.filter((p) => roles.includes(p.role));
          return players.length ? (
            <div key={title}>
              <h4 className="mb-1 text-xs font-semibold text-gold-300">{title}</h4>
              <ul className="flex flex-col divide-y divide-night-700/50 text-sm">
                {players.map((p) => (
                  <li key={p.playerId} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="min-w-0">
                      <span className="font-semibold">{p.name}</span>
                      <span className="block text-xs text-ink-muted">
                        {name(p.franchiseId)}
                        {p.isOverseas ? ' · overseas' : ''}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-xs tabular-nums text-ink-muted">
                      {[
                        ...(p.runs ? [`${p.runs} runs`] : []),
                        ...(p.wickets ? [`${p.wickets} wkts`] : []),
                      ].join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
}

/** A match in pictures: runs an over, the partnerships, the over that turned it, its milestones. */
export function MatchStory({ c, seasonId, name }: { c: Scorecard; seasonId: string; name: Name }) {
  const marks = (useHighlights(seasonId)?.milestones ?? []).filter((m) => m.matchNo === c.matchNo);
  const turn = turningPoint(c);
  const most = Math.max(1, ...c.innings.flatMap((i) => i.overs.map((o) => o.runs)));
  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-night-800/60 p-3 ring-1 ring-night-700"
      aria-label="How the match went"
      data-testid="match-story"
    >
      {turn ? (
        <p>
          <span className="font-semibold text-gold-300">Turning point:</span>{' '}
          {turningLine(turn, name)}
        </p>
      ) : null}
      {marks.length ? (
        <p data-testid="match-milestones">
          <span className="font-semibold text-gold-300">Milestones:</span>{' '}
          {marks.map((m) => `${m.name}, ${MILESTONE_WORDS[m.kind].toLowerCase()}`).join(' · ')}
        </p>
      ) : null}
      <div>
        <h3 className="font-semibold">Runs in each over</h3>
        <p className="mb-2 flex items-center gap-1.5 text-xs text-ink-muted">
          <span aria-hidden="true" className="inline-block size-2 rounded-full bg-bad" />A dot is a
          wicket. Tap an over for its details.
        </p>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-6">
          {c.innings.map((inn) => (
            <OverBars key={inn.franchiseId} inn={inn} most={most} name={name} />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {c.innings.map((inn) => {
          const best = bestStand(inn);
          return best ? (
            <div key={inn.franchiseId}>
              <h3 className="font-semibold">{name(inn.franchiseId)}: best partnership</h3>
              <p>
                {best.names.join(' and ')}: {best.runs}
                {best.unbroken ? '*' : ''} off {best.balls} balls
              </p>
              <details>
                <summary className="flex min-h-9 cursor-pointer items-center text-xs text-gold-400">
                  Every partnership
                </summary>
                <ol className="flex flex-col gap-1 text-xs text-ink-muted">
                  {partnerships(inn).map((p) => (
                    <li key={p.wicket}>
                      {p.wicket}. {p.names.join(' and ')}: {p.runs}
                      {p.unbroken ? '*' : ''} ({p.balls})
                    </li>
                  ))}
                </ol>
              </details>
            </div>
          ) : null;
        })}
      </div>
    </section>
  );
}

const OVERS = Array.from({ length: 20 }, (_, i) => i);

function OverBars({
  inn,
  most,
  name,
}: {
  inn: Scorecard['innings'][number];
  most: number;
  name: Name;
}) {
  // The over under the finger or the pointer. The same words are in the list for screen readers.
  const bars = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = bars.current;
    if (!el) return;
    const look = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const n = Math.floor((20 * (e.clientX - box.left)) / box.width);
      setAt(Math.min(19, Math.max(0, n)));
    };
    el.addEventListener('pointerdown', look);
    el.addEventListener('pointermove', look);
    return () => {
      el.removeEventListener('pointerdown', look);
      el.removeEventListener('pointermove', look);
    };
  }, []);
  const said = (n: number) => {
    const o = inn.overs.find((x) => x.over === n);
    if (!o) return `Over ${n + 1}: not bowled`;
    const w = wicketsIn(o.balls);
    const wickets = w ? `, ${w} ${w === 1 ? 'wicket' : 'wickets'}` : '';
    return `Over ${n + 1}: ${o.runs} ${o.runs === 1 ? 'run' : 'runs'}${wickets} (${o.bowler.name})`;
  };
  const top = Math.max(...inn.overs.map((o) => o.runs));
  const peak = inn.overs.find((o) => o.runs === top)?.over;
  return (
    <div>
      <p className="mb-1 text-xs font-semibold">
        {name(inn.franchiseId)} {inn.runs}/{inn.wickets} ({overs(inn.balls)})
      </p>
      <p aria-hidden="true" className="min-h-4 text-xs text-gold-300" data-testid="over-said">
        {at === null ? '' : said(at)}
      </p>
      <ol
        ref={bars}
        className="flex items-end gap-0.5 border-b border-night-600"
        data-testid="over-bars"
      >
        {OVERS.map((n) => {
          const o = inn.overs.find((x) => x.over === n);
          const wickets = o ? wicketsIn(o.balls) : 0;
          return (
            <li key={n} className="flex h-24 flex-1 flex-col items-center justify-end gap-0.5">
              <span className="sr-only">{said(n)}</span>
              {OVERS.slice(0, wickets).map((w) => (
                <span
                  key={w}
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rounded-full bg-bad"
                />
              ))}
              {n === peak ? (
                <span aria-hidden="true" className="text-[10px] tabular-nums leading-none">
                  {o?.runs}
                </span>
              ) : null}
              <span
                aria-hidden="true"
                className={`w-full max-w-5 shrink-0 rounded-t ${at === n ? 'bg-gold-300' : 'bg-gold-500'}`}
                style={{ height: `${o ? Math.round((60 * o.runs) / most) : 0}px` }}
              />
            </li>
          );
        })}
      </ol>
      <p aria-hidden="true" className="flex justify-between text-[10px] text-ink-faint">
        <span>Over 1</span>
        <span>10</span>
        <span>20</span>
      </p>
    </div>
  );
}

/** Says a landmark for a few seconds as it is reached; nothing for those already there on opening. */
export function Landmark({
  now,
  onReached,
}: {
  now: Figures;
  onReached?: (cue: LandmarkCue) => void;
}) {
  const seen = useRef<Figures | null>(null);
  const inARow = useRef<InARow>({});
  const told = useRef(onReached);
  told.current = onReached;
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    const row = seen.current ? wicketsInARow(seen.current, now, inARow.current) : {};
    const reached = seen.current ? landmark(seen.current, now, inARow.current, row) : null;
    inARow.current = row;
    // Whoever is off the screen now keeps his figures, so nothing is said twice.
    seen.current = { ...seen.current, ...now };
    if (!reached) return;
    setSaid(reached.line);
    told.current?.(reached.cue);
  }, [now]);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 6000);
    return () => clearTimeout(t);
  }, [said]);
  return (
    <div aria-live="polite">
      {said ? (
        <p
          className="rounded-lg bg-gold-400 px-3 py-2 text-center font-bold text-night-950"
          data-testid="landmark"
        >
          {said}
        </p>
      ) : null}
    </div>
  );
}
