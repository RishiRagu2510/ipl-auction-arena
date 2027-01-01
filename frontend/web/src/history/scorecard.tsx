// One match's scorecard (P4-08, docs/adr/0048 and 0076): the result on top, then in tabs how the match
// went, each innings, and ball by ball. This league's own matches only; never real IPL statistics.
import type { Scorecard } from '@arena/contracts';
import { Card, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Star } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { api } from '../client';
import { useFranchises } from '../queries';
import { Balls } from '../season/ball-marks';
import { playerOfMatchLine } from '../season/hand-view';
import {
  economy,
  margin,
  overs,
  resultLine,
  STAGE_WORDS,
  scoreText,
  strikeRate,
} from '../season/lineup';
import { type BoardMatch, type BoardSide, MatchBoard } from '../season/match-board';
import { ScoreRows } from '../season/score-box';
import { scorecardShare } from '../season/share';
import { ShareLink } from '../season/share-link';
import { MatchStory } from '../season/story-view';
import { TabBar } from '../season/tabs';
import { PlayerLink } from './players';

type Innings = Scorecard['innings'][number];
type Part = 'SUMMARY' | 'FIRST' | 'SECOND' | 'BALLS';

export function ScorecardView({
  seasonId,
  matchNo,
  onBack,
  backLabel = 'Back to the season',
}: {
  seasonId: string;
  matchNo: number;
  onBack: () => void;
  backLabel?: string;
}) {
  const q = useQuery({
    queryKey: ['scorecard', seasonId, matchNo],
    queryFn: () => api.scorecard(seasonId, matchNo),
  });
  const teams = useFranchises();
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  const name = (id: number) => team(id)?.name ?? `Franchise ${id}`;
  const [part, setPart] = useState<Part>('SUMMARY');
  const c = q.data;
  const back = (
    <button
      type="button"
      className="mb-3 flex min-h-9 items-center gap-1.5 text-sm font-semibold text-gold-400 hover:text-gold-300"
      onClick={onBack}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      {backLabel}
    </button>
  );
  if (!c)
    return (
      <Card>
        {back}
        {q.error ? (
          <p className="text-sm text-ink-muted" role="alert">
            This match’s full scorecard is no longer available. Its result is still in the season.
          </p>
        ) : (
          <p className="text-sm text-ink-muted">Loading the scorecard…</p>
        )}
      </Card>
    );
  const [first, second] = c.innings;
  const label = (inn: Innings) =>
    `${team(inn.franchiseId)?.shortCode ?? name(inn.franchiseId)} ${scoreText(inn).runs}`;
  const tabs: { id: Part; label: string }[] = [
    { id: 'SUMMARY', label: 'Scorecard' },
    ...(first ? [{ id: 'FIRST' as const, label: label(first) }] : []),
    ...(second ? [{ id: 'SECOND' as const, label: label(second) }] : []),
    { id: 'BALLS', label: 'Ball by ball' },
  ];
  const title = `${name(c.home)} v ${name(c.away)}`;
  const inn = part === 'FIRST' ? first : part === 'SECOND' ? second : undefined;
  return (
    <Card>
      {back}
      <div className="flex flex-col gap-4 text-sm" data-testid="scorecard">
        {part === 'SUMMARY' ? (
          <h2 className="sr-only">{title}</h2>
        ) : (
          <div className="flex flex-col gap-3 rounded-2xl bg-night-800/70 p-4 ring-1 ring-night-700">
            <p className="text-xs text-ink-muted">
              {c.stage === 'LEAGUE' ? `Table ${c.table}` : STAGE_WORDS[c.stage]} · Match {c.matchNo}{' '}
              · Matchday {c.matchday}
            </p>
            <h2 className="sr-only">{title}</h2>
            <ScoreRows m={c.summary} />
            <p
              className="border-t border-night-700/70 pt-3 text-base font-bold text-gold-300"
              data-testid="scorecard-result"
            >
              {c.summary.winner === null
                ? 'No result'
                : `${name(c.summary.winner)} won ${margin(c.summary)}`}
            </p>
            {c.playerOfMatch ? (
              <p className="flex items-start gap-2" data-testid="scorecard-best">
                <Star size={16} className="mt-0.5 shrink-0 text-gold-400" aria-hidden="true" />
                <span>
                  <span className="text-ink-muted">Player of the match: </span>
                  <span className="font-semibold">
                    <PlayerLink playerId={c.playerOfMatch.playerId}>
                      {c.playerOfMatch.name}
                    </PlayerLink>
                  </span>{' '}
                  <span className="text-ink-muted">
                    ({name(c.playerOfMatch.franchiseId)}), {playerOfMatchLine(c.playerOfMatch)}
                  </span>
                </span>
              </p>
            ) : null}
          </div>
        )}
        <TabBar tabs={tabs} active={part} onOpen={setPart} label="Scorecard" prefix="card-" />
        <div
          role="tabpanel"
          id={`panel-card-${part}`}
          aria-labelledby={`tab-card-${part}`}
          className="flex flex-col gap-4"
        >
          {part === 'SUMMARY' ? (
            <>
              {first && second ? (
                <MatchBoard
                  m={boardOf(c, [first, second], team)}
                  nameOf={(id, n) => <PlayerLink playerId={id}>{n}</PlayerLink>}
                />
              ) : null}
              <Summary c={c} seasonId={seasonId} name={name} />
            </>
          ) : null}
          {inn ? <InningsCard inn={inn} name={name} /> : null}
          {part === 'BALLS' ? (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {c.innings.map((x) => (
                <BallByBall key={x.franchiseId} inn={x} name={name} />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/** The match for the one-page scorecard (docs/adr/0111). */
function boardOf(
  c: Scorecard,
  two: readonly [Innings, Innings],
  team: (
    id: number,
  ) => { name: string; shortCode: string; primaryColour: string | null } | undefined,
): BoardMatch {
  const side = (inn: Innings, bowled: Innings): BoardSide => {
    const t = team(inn.franchiseId);
    const chief = c.captains.find((x) => x.franchiseId === inn.franchiseId);
    const mark = (id: number) =>
      [chief?.captain?.playerId === id ? 'c' : '', chief?.keeper?.playerId === id ? 'wk' : '']
        .filter(Boolean)
        .join(', ');
    const ex = inn.extras;
    return {
      name: t?.name ?? `Franchise ${inn.franchiseId}`,
      code: t?.shortCode ?? '',
      colour: t?.primaryColour ?? '#26346a',
      runs: inn.runs,
      wickets: inn.wickets,
      balls: inn.balls,
      extras: ex.wides + ex.noballs + ex.byes + ex.legbyes,
      batting: inn.batting.map((b) => ({
        ...b,
        id: b.playerId,
        ...(mark(b.playerId) ? { mark: mark(b.playerId) } : {}),
      })),
      didNotBat: inn.didNotBat.map((p) => p.name),
      bowling: bowled.bowling.map((b) => ({ ...b, id: b.playerId })),
    };
  };
  const [a, b] = two;
  const won = c.summary.winner;
  return {
    title: `${c.stage === 'LEAGUE' ? `Table ${c.table}` : STAGE_WORDS[c.stage]} · Match ${c.matchNo} · Matchday ${c.matchday}`,
    sides: [side(a, b), side(b, a)],
    overs: c.summary.overs ?? 20,
    result: won === null ? 'No result' : `${team(won)?.name ?? ''} won ${margin(c.summary)}`,
    ...(c.playerOfMatch
      ? {
          best: (
            <>
              Player of the match:{' '}
              <span className="font-bold">
                <PlayerLink playerId={c.playerOfMatch.playerId}>{c.playerOfMatch.name}</PlayerLink>
              </span>
              , {playerOfMatchLine(c.playerOfMatch)}
            </>
          ),
        }
      : {}),
  };
}

const Box = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="rounded-2xl bg-night-800/50 p-4 ring-1 ring-night-700" aria-label={title}>
    <h3 className="mb-2 font-bold">{title}</h3>
    {children}
  </section>
);

function Summary({
  c,
  seasonId,
  name,
}: {
  c: Scorecard;
  seasonId: string;
  name: (id: number) => string;
}) {
  const facts: [string, string][] = [
    [
      'Toss',
      `${name(c.toss.winner)} won it and chose to ${c.toss.choseTo === 'BAT' ? 'bat' : 'bowl'}`,
    ],
    ...c.captains.map((x): [string, string] => [
      name(x.franchiseId),
      `Captain ${x.captain?.name ?? '–'}, keeper ${x.keeper?.name ?? '–'}`,
    ]),
    ...(c.bonuses ?? []).map((b): [string, string] => [
      b.kind === 'DROPPED' ? 'Star batter' : 'Star bowler',
      `${b.player.name}: ${b.kind === 'DROPPED' ? 'dropped, his first out did not count' : 'danger ball'} (innings ${b.innings}, over ${b.over + 1})`,
    ]),
    ...c.impact.map((s): [string, string] => [
      `Impact Player, ${name(s.franchiseId)}`,
      `${s.in.name} for ${s.out.name} (${s.innings === 2 && s.over === 0 ? 'innings break' : `innings ${s.innings}, ${s.afterWicket ? 'after a wicket in' : 'before'} over ${s.over + 1}`})`,
    ]),
  ];
  return (
    <>
      <MatchStory c={c} seasonId={seasonId} name={name} />
      {c.superOvers.map((so, k) => (
        <Box
          key={so.innings.map((x) => x.franchiseId).join('-') + String(k)}
          title={c.superOvers.length > 1 ? `Super Over ${k + 1}` : 'Super Over'}
        >
          <ul className="flex flex-col gap-2">
            {so.innings.map((x) => (
              <li key={x.franchiseId} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">
                  {name(x.franchiseId)} {x.runs}/{x.wickets}
                </span>
                <Balls balls={x.balls} />
              </li>
            ))}
          </ul>
        </Box>
      ))}
      <Box title="Match facts">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {facts.map(([what, text]) => (
            <div key={what + text}>
              <dt className="text-xs text-ink-muted">{what}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Box>
      <ShareLink
        text={scorecardShare(
          resultLine(c.summary, name),
          c.playerOfMatch,
          name,
          window.location.origin,
        )}
      />
    </>
  );
}

const HEAD = 'border-b border-night-700 text-xs text-ink-muted';
const NUM = 'py-2 pl-3 text-right tabular-nums';

function InningsCard({ inn, name }: { inn: Innings; name: (id: number) => string }) {
  const ex = inn.extras;
  const extras = ex.wides + ex.noballs + ex.byes + ex.legbyes;
  const score = scoreText(inn);
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <Box title={`${name(inn.franchiseId)} batting`}>
        <ScrollX label="Batting">
          <table className="w-full text-left">
            <thead className={HEAD}>
              <tr>
                <th className="py-1.5 font-medium">Batter</th>
                {['R', 'B', '4s', '6s', 'SR'].map((h) => (
                  <th key={h} className="py-1.5 pl-3 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-night-700/50">
              {inn.batting.map((b) => (
                <tr key={b.playerId}>
                  <td className="py-2">
                    <span className={b.runs >= 50 ? 'font-bold text-gold-300' : 'font-semibold'}>
                      <PlayerLink playerId={b.playerId}>{b.name}</PlayerLink>
                    </span>
                    <span
                      className={`block text-xs ${b.out === null ? 'text-good' : 'text-ink-muted'}`}
                    >
                      {b.out ?? 'not out'}
                    </span>
                  </td>
                  <td
                    className={`${NUM} text-base font-bold ${b.runs >= 50 ? 'text-gold-300' : ''}`}
                  >
                    {b.runs}
                    {b.out === null ? '*' : ''}
                  </td>
                  <td className={NUM}>{b.balls}</td>
                  <td className={NUM}>{b.fours}</td>
                  <td className={NUM}>{b.sixes}</td>
                  <td className={`${NUM} text-ink-muted`}>{strikeRate(b.runs, b.balls)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
        <div className="flex items-baseline justify-between gap-3 border-t border-night-700 pt-2">
          <span>
            Extras{' '}
            <span className="text-xs text-ink-muted">
              wd {ex.wides}, nb {ex.noballs}, b {ex.byes}, lb {ex.legbyes}
            </span>
          </span>
          <span className="font-semibold tabular-nums">{extras}</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-3 rounded-lg bg-night-900 px-3 py-2 font-bold">
          <span>
            Total <span className="text-xs font-normal text-ink-muted">{score.detail}</span>
          </span>
          <span className="text-lg tabular-nums">{score.runs}</span>
        </div>
        {inn.didNotBat.length ? (
          <p className="mt-2 text-xs text-ink-muted">
            Did not bat: {inn.didNotBat.map((p) => p.name).join(', ')}
          </p>
        ) : null}
      </Box>
      <div className="flex flex-col gap-4">
        <Box title="Bowling">
          <ScrollX label="Bowling">
            <table className="w-full text-left">
              <thead className={HEAD}>
                <tr>
                  <th className="py-1.5 font-medium">Bowler</th>
                  {['O', 'R', 'W', 'Econ'].map((h) => (
                    <th key={h} className="py-1.5 pl-3 text-right font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-night-700/50">
                {inn.bowling.map((b) => {
                  const wild = [
                    ...(b.wides ? [`${b.wides} wd`] : []),
                    ...(b.noballs ? [`${b.noballs} nb`] : []),
                  ].join(', ');
                  const star = b.wickets >= 3;
                  return (
                    <tr key={b.playerId}>
                      <td className="py-2">
                        <span className={star ? 'font-bold text-gold-300' : 'font-semibold'}>
                          <PlayerLink playerId={b.playerId}>{b.name}</PlayerLink>
                        </span>
                        {wild ? <span className="block text-xs text-ink-muted">{wild}</span> : null}
                      </td>
                      <td className={NUM}>{overs(b.balls)}</td>
                      <td className={NUM}>{b.runs}</td>
                      <td className={`${NUM} text-base font-bold ${star ? 'text-gold-300' : ''}`}>
                        {b.wickets}
                      </td>
                      <td className={`${NUM} text-ink-muted`}>{economy(b.runs, b.balls)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollX>
        </Box>
        {inn.fallOfWickets.length ? (
          <Box title="Fall of wickets">
            <ol className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              {inn.fallOfWickets.map((w) => (
                <li
                  key={w.wicket}
                  className="flex items-center gap-2 rounded-lg bg-night-900 px-2.5 py-1.5"
                >
                  <span className="shrink-0 font-bold tabular-nums">
                    {w.runs}/{w.wicket}
                  </span>
                  <span className="min-w-0 text-xs">
                    {w.player.name}{' '}
                    <span className="whitespace-nowrap text-ink-muted">{overs(w.balls)} ov</span>
                  </span>
                </li>
              ))}
            </ol>
          </Box>
        ) : null}
      </div>
    </div>
  );
}

function BallByBall({ inn, name }: { inn: Innings; name: (id: number) => string }) {
  return (
    <Box title={`${name(inn.franchiseId)} batting`}>
      <ol className="flex flex-col divide-y divide-night-700/50" data-testid="ball-by-ball">
        {inn.overs.map((o) => (
          // On a phone the balls go under the bowler, so that an over stays on one row.
          <li
            key={o.over}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 py-2 sm:grid-cols-[10rem_1fr_auto]"
          >
            <span>
              <span className="block text-xs text-ink-muted">Over {o.over + 1}</span>
              <span className="font-semibold">{o.bowler.name}</span>
            </span>
            <span className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
              <Balls balls={o.balls} />
            </span>
            <span className="text-right font-bold tabular-nums">
              {o.runs}
              <span className="sr-only"> runs</span>
            </span>
          </li>
        ))}
      </ol>
    </Box>
  );
}
