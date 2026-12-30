// The tour's small pictures. Drawn, not real screens: no player, team or result is named, and screen
// readers skip them, as the words beside them say the same.
import { Check, Gavel, Repeat2, Sparkles, Trophy, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Scene } from './steps';

const Tile = ({ children, gold = false }: { children: ReactNode; gold?: boolean }) => (
  <div
    className={`rounded-xl px-3 py-2 ring-1 ${gold ? 'bg-gold-400/10 ring-gold-400/50' : 'bg-night-800 ring-night-700'}`}
  >
    {children}
  </div>
);
/** A player or a team without a name. */
const Blank = ({ w }: { w: string }) => (
  <span className={`inline-block h-2.5 rounded-full bg-night-600 ${w}`} />
);
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

const League = () => (
  <>
    <Tile gold>
      <p className="text-xs text-ink-muted">Room code</p>
      <p className="text-xl font-bold tracking-[0.3em] text-gold-300">●●●●●●</p>
    </Tile>
    <div className="grid grid-cols-5 gap-2">
      {upTo(10).map((n) => (
        <span
          key={n}
          className={`grid h-10 place-items-center rounded-lg text-[11px] ring-1 ${n < 4 ? 'bg-gold-400/15 text-gold-300 ring-gold-400/50' : 'bg-night-800 text-ink-muted ring-night-700'}`}
        >
          {n < 4 ? <Users size={16} /> : 'Bot'}
        </span>
      ))}
    </div>
  </>
);

const Auction = () => (
  <>
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2 text-xs text-ink-muted">
        <Gavel size={16} className="text-gold-300" /> On the block
      </span>
      <span className="rounded-full bg-night-800 px-2.5 py-0.5 font-mono text-xs font-bold text-gold-300 ring-1 ring-night-700">
        7s
      </span>
    </div>
    <Tile>
      <Blank w="w-36" />
      <p className="mt-2 text-xs text-ink-muted">Highest bid</p>
      <p className="text-3xl font-extrabold tabular-nums">₹4 Cr</p>
    </Tile>
    <span className="mx-auto rounded-xl bg-gold-400 px-6 py-2 text-sm font-bold text-night-950">
      Bid ₹4.2 Cr
    </span>
  </>
);

const PLACES = [
  ['Top order', 3, 4],
  ['Keeper', 1, 1],
  ['Middle order', 1, 2],
  ['Bowlers', 4, 4],
] as const;
const Squad = () => (
  <>
    <Tile gold>
      <p className="flex items-center gap-2 text-sm font-semibold text-gold-300">
        <Sparkles size={16} /> His position is still open
      </p>
    </Tile>
    {PLACES.map(([name, have, of]) => (
      <div key={name} className="flex items-center gap-3 text-xs">
        <span className="w-24 text-ink-muted">{name}</span>
        <span className="flex flex-1 gap-1">
          {upTo(of).map((n) => (
            <span
              key={n}
              className={`h-4 flex-1 rounded ${n <= have ? 'bg-gold-400' : 'bg-night-700'}`}
            />
          ))}
        </span>
        <span className="w-5">
          {have === of ? <Check size={14} className="text-good" /> : null}
        </span>
      </div>
    ))}
  </>
);

const Match = () => (
  <>
    <div className="grid grid-cols-2 gap-2 text-center">
      <Tile gold>
        <p className="text-xs text-ink-muted">You pick</p>
        <p className="text-3xl font-extrabold">4</p>
      </Tile>
      <Tile>
        <p className="text-xs text-ink-muted">The bowler picks</p>
        <p className="text-3xl font-extrabold">2</p>
      </Tile>
    </div>
    <p className="text-center text-sm font-bold text-good">Four runs!</p>
    <div className="grid grid-cols-5 gap-2">
      {[1, 2, 3, 4, 6].map((n) => (
        <span
          key={n}
          className={`grid h-11 place-items-center rounded-lg text-lg font-bold ${n === 4 ? 'bg-gold-400 text-night-950' : 'bg-night-700 text-ink'}`}
        >
          {n}
        </span>
      ))}
    </div>
  </>
);

const HalfTable = ({ name }: { name: string }) => (
  <div>
    <p className="mb-1.5 text-xs font-semibold text-gold-300">Table {name}</p>
    <div className="flex flex-col gap-1.5">
      {upTo(5).map((n) => (
        <span
          key={n}
          className={`flex h-6 items-center gap-2 rounded-md px-2 text-[11px] ${n < 3 ? 'bg-good/15 text-good' : 'bg-night-800 text-ink-muted'}`}
        >
          {n} <Blank w="w-10" />
        </span>
      ))}
    </div>
  </div>
);
const Table = () => (
  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
    <HalfTable name="A" />
    <div className="text-center">
      <Trophy size={44} className="mx-auto text-gold-400" />
      <p className="mt-1 text-xs font-semibold text-gold-300">Champion</p>
    </div>
    <HalfTable name="B" />
  </div>
);

const Next = () => (
  <>
    <div className="grid grid-cols-3 gap-2 text-center text-xs font-semibold">
      {(
        [
          ['Keep', Check],
          ['Take back', Repeat2],
          ['Bid again', Gavel],
        ] as const
      ).map(([word, Icon]) => (
        <Tile key={word}>
          <Icon size={22} className="mx-auto mb-1.5 text-gold-300" />
          {word}
        </Tile>
      ))}
    </div>
    <div className="flex gap-2 text-center text-xs font-semibold">
      {upTo(3).map((n) => (
        <span
          key={n}
          className={`flex-1 rounded-lg py-2.5 ${n === 2 ? 'bg-gold-400 text-night-950' : 'bg-night-800 text-ink-muted'}`}
        >
          Season {n}
        </span>
      ))}
    </div>
  </>
);

const SCENES: Record<Scene, ReactNode> = {
  LEAGUE: <League />,
  AUCTION: <Auction />,
  SQUAD: <Squad />,
  MATCH: <Match />,
  TABLE: <Table />,
  NEXT: <Next />,
};

export function Preview({ scene }: { scene: Scene }) {
  return (
    <div aria-hidden="true" className="flex w-full max-w-sm flex-col gap-3">
      {SCENES[scene]}
    </div>
  );
}
