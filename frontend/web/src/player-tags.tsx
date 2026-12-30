// A player's role and overseas mark as small tags, the same on every screen.
import type { Role } from '@arena/contracts';
import type { ReactNode } from 'react';

export const ROLE_WORDS: Record<Role, string> = {
  BAT: 'Batter',
  WK: 'Keeper',
  AR: 'All-rounder',
  PACE: 'Pace',
  SPIN: 'Spin',
};
const LOOK: Record<Role, string> = {
  BAT: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
  WK: 'bg-purple-500/15 text-purple-300 ring-purple-500/30',
  AR: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  PACE: 'bg-orange-500/15 text-orange-300 ring-orange-500/30',
  SPIN: 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30',
};

/** count: how many of them, before the word. */
export const RoleTag = ({ role, count }: { role: Role; count?: number }) => (
  <span
    className={`inline-block shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${LOOK[role]}`}
  >
    {count === undefined ? '' : `${count} `}
    {ROLE_WORDS[role]}
  </span>
);

export const OverseasTag = () => (
  <span className="shrink-0 whitespace-nowrap rounded bg-gold-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-gold-300">
    Overseas
  </span>
);

export const PlainTag = ({ children }: { children: string }) => (
  <span className="shrink-0 whitespace-nowrap rounded bg-night-700 px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
    {children}
  </span>
);

/** The name with its tags under it. */
export const PlayerName = ({
  p,
  uncapped = false,
  mark = null,
}: {
  p: { name: string; role: Role; isOverseas: boolean };
  uncapped?: boolean;
  /** Beside the name. */
  mark?: ReactNode;
}) => (
  <span className="min-w-0">
    <span className="block font-semibold">
      {p.name}
      {mark}
    </span>
    <span className="mt-0.5 flex flex-wrap gap-1">
      <RoleTag role={p.role} />
      {p.isOverseas ? <OverseasTag /> : null}
      {uncapped ? <PlainTag>Uncapped</PlainTag> : null}
    </span>
  </span>
);
