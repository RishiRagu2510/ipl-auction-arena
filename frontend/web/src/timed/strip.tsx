// The score along the bottom of the match, as on television (docs/adr/0103): the batters in their team's
// colour, the score in the middle, the bowler in his.
import type { Side } from '@arena/cricket-physics';
import type { Board } from './board';
import { type Meeting, surname, type TimedSide } from './squads';

/** V. Kohli; on a phone there is room for Kohli. */
const short = (name: string) => {
  const words = name.trim().split(/\s+/);
  return (
    <>
      {words.length > 1 ? <span className="max-sm:hidden">{words[0]?.[0]}. </span> : null}
      {surname(name)}
    </>
  );
};
/** A team's colour, dark enough for white words on any of the ten. */
const cloth = (side: TimedSide | undefined, own: Side) => {
  const shirt = side?.colours?.shirt ?? (own === 'YOU' ? '#f2b134' : '#1f8a8a');
  return {
    background: `linear-gradient(180deg, color-mix(in srgb, ${shirt} 40%, #080d1f), color-mix(in srgb, ${shirt} 24%, #080d1f))`,
    borderTopColor: shirt,
  };
};
const mark = (b: string) =>
  b.endsWith('W') ? 'text-bad' : b === '4' || b === '6' ? 'text-gold-300' : 'text-white';

export function Strip({ board, meeting }: { board: Board; meeting: Meeting | null }) {
  const { batting, men, bowler, balls } = board;
  const [bat, field] =
    batting === 'YOU' ? [meeting?.you, meeting?.them] : [meeting?.them, meeting?.you];
  const name = (id: number) => short(meeting?.people.get(id)?.name ?? '');
  const other: Side = batting === 'YOU' ? 'COMPUTER' : 'YOU';
  return (
    <section
      aria-label="Score"
      data-testid="score-strip"
      className="pointer-events-none flex flex-col items-center pb-[env(safe-area-inset-bottom)] text-[11px] leading-tight font-semibold text-white uppercase tabular-nums sm:text-sm"
    >
      <p
        className="bg-night-950 px-6 pt-1 pb-0.5 text-[11px] tracking-wide text-gold-300 [clip-path:polygon(12px_0,calc(100%-12px)_0,100%_100%,0_100%)] sm:text-xs"
        data-testid="score-tab"
      >
        {board.tab}
      </p>
      <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch bg-night-950 shadow-[0_-4px_18px_rgb(0_0_0/0.45)]">
        <div className="flex items-stretch border-t-4" style={cloth(bat, batting)}>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5 sm:flex-row sm:items-center sm:justify-around sm:px-4">
            {men.length ? (
              men.map((m) => (
                <p
                  key={m.id}
                  className={`flex min-w-0 justify-between gap-1.5 sm:flex-col sm:items-center sm:gap-0 ${m.strike ? '' : 'opacity-85'}`}
                >
                  <span className="truncate">
                    {name(m.id)}
                    {m.strike ? <span className="text-gold-300">*</span> : null}
                  </span>
                  <span className="shrink-0">
                    {m.runs} <span className="font-medium">({m.balls})</span>
                  </span>
                </p>
              ))
            ) : (
              <p>{batting === 'YOU' ? 'You' : 'Computer'}</p>
            )}
          </div>
        </div>
        <div className="flex items-stretch text-night-950">
          <p className="hidden items-center bg-[#e4e8f2] px-4 text-base font-black sm:flex">
            {bat?.code || (batting === 'YOU' ? 'You' : 'Comp')}
          </p>
          <p
            className="flex flex-col items-center justify-center bg-gold-400 px-3 py-1 text-xl leading-none font-black sm:px-6 sm:text-2xl"
            data-testid="score-runs"
          >
            <span className="text-[10px] leading-tight font-bold sm:hidden">
              {bat?.code || (batting === 'YOU' ? 'You' : 'Comp')}
            </span>
            {board.runs}-{board.wickets}
          </p>
          <p className="flex flex-col items-center justify-center bg-[#e4e8f2] px-2 leading-tight font-black sm:flex-row sm:gap-1 sm:px-4 sm:text-base">
            <span className="sr-only">Overs</span>
            {board.overs} <span className="font-semibold">({board.of})</span>
          </p>
        </div>
        <div className="flex items-stretch border-t-4" style={cloth(field, other)}>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5 sm:px-4">
            <p className="flex min-w-0 justify-between gap-1.5 sm:justify-start sm:gap-4">
              <span className="truncate">
                {bowler ? name(bowler.id) : other === 'YOU' ? 'You' : 'Computer'}
              </span>
              {bowler ? (
                <span className="shrink-0">
                  {bowler.runs}-{bowler.wickets}{' '}
                  <span className="font-medium">({bowler.overs})</span>
                </span>
              ) : null}
            </p>
            <p className="flex gap-1.5 overflow-hidden sm:gap-2" data-testid="score-over">
              <span className="sr-only">This over:</span>
              {balls.length ? (
                balls.slice(-7).map((b, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a ball is its place in the over
                  <span key={i} className={mark(b)}>
                    {b}
                  </span>
                ))
              ) : (
                <span className="opacity-85">New over</span>
              )}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
