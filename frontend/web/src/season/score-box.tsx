// One played match as a small scoreboard: both teams with their scores, the winner marked, and the
// margin. Pressing it opens the scorecard. Used in the room's Results and in League history.
import type { MatchSummary } from '@arena/contracts';
import { FranchiseBadge } from '@arena/ui';
import { ChevronRight, Trophy } from 'lucide-react';
import { useFranchises } from '../queries';
import { margin, STAGE_WORDS, scoreText } from './lineup';

export function ScoreBox({
  m,
  mine = false,
  note,
  onOpen,
}: {
  m: MatchSummary;
  /** My team played it. */
  mine?: boolean;
  note?: string;
  onOpen: (matchNo: number) => void;
}) {
  const teams = useFranchises();
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  const name = (id: number) => team(id)?.name ?? `Franchise ${id}`;
  return (
    <button
      type="button"
      onClick={() => onOpen(m.matchNo)}
      className={`group flex h-full w-full flex-col gap-3 rounded-2xl bg-night-800/70 p-4 text-left ring-1 transition hover:bg-night-800 hover:ring-gold-400 ${mine ? 'ring-gold-400/60' : 'ring-night-700'}`}
    >
      <span className="flex w-full items-center justify-between gap-2 text-xs text-ink-muted">
        <span>
          {m.table ? `Table ${m.table}` : STAGE_WORDS[m.stage]} · Match {m.matchNo}
        </span>
        {mine ? (
          <span className="rounded-full bg-gold-400/15 px-2 py-0.5 font-semibold text-gold-300">
            Your match
          </span>
        ) : null}
      </span>
      <ScoreRows m={m} />
      <span className="mt-auto flex w-full items-center justify-between gap-2 border-t border-night-700/70 pt-2.5 text-sm">
        <span>
          <span className="font-semibold text-gold-300">
            {m.winner === null ? 'No result' : `${name(m.winner)} won ${margin(m)}`}
          </span>
          {note ? <span className="block text-xs text-ink-muted">{note}</span> : null}
        </span>
        <span className="flex shrink-0 items-center text-xs text-ink-muted group-hover:text-gold-300">
          Scorecard
          <ChevronRight size={14} aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

/** Both teams with their scores, who batted first on top, the winner marked. */
export function ScoreRows({ m }: { m: MatchSummary }) {
  const teams = useFranchises();
  const team = (id: number) => teams.data?.find((t) => t.franchiseId === id);
  const name = (id: number) => team(id)?.name ?? `Franchise ${id}`;
  const second = m.battedFirst === m.home ? m.away : m.home;
  return (
    <span className="flex w-full flex-col gap-2.5">
      {[m.battedFirst, second].map((id) => {
        const won = m.winner === id;
        const s = scoreText(id === m.home ? m.homeScore : m.awayScore);
        const t = team(id);
        return (
          <span key={id} className="flex items-center gap-3">
            {t ? (
              // The name is beside it.
              <span aria-hidden="true">
                <FranchiseBadge
                  shortCode={t.shortCode}
                  name={t.name}
                  colour={t.primaryColour}
                  size="sm"
                />
              </span>
            ) : null}
            <span
              className={`flex min-w-0 flex-1 items-center gap-1.5 text-sm ${won ? 'font-bold text-ink' : 'text-ink-muted'}`}
            >
              <span className="min-w-0">{name(id)}</span>
              {won ? (
                <Trophy size={14} className="shrink-0 text-gold-400" aria-hidden="true" />
              ) : null}
            </span>
            <span className="shrink-0 text-right">
              <span
                className={`block text-lg leading-tight tabular-nums ${won ? 'font-bold text-ink' : 'font-semibold text-ink-muted'}`}
              >
                {s.runs}
              </span>
              <span className="block text-[11px] text-ink-muted">{s.detail}</span>
            </span>
          </span>
        );
      })}
    </span>
  );
}
