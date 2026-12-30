// One button a matchday, side by side: the room's Results and the league's history.
export function DayPills({
  days,
  shown,
  onChoose,
}: {
  /** In the order they are played. */
  days: { day: number; short: string }[];
  shown: number;
  onChoose: (day: number) => void;
}) {
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">Matchday</legend>
      {days.map((d) => (
        <button
          key={d.day}
          type="button"
          aria-pressed={d.day === shown}
          onClick={() => onChoose(d.day)}
          className={`min-h-9 rounded-full px-3.5 text-xs font-semibold ring-1 transition ${
            d.day === shown
              ? 'bg-gold-400 text-night-950 ring-gold-400'
              : 'text-ink-muted ring-night-600 hover:text-ink hover:ring-gold-400/60'
          }`}
        >
          {d.short}
        </button>
      ))}
    </fieldset>
  );
}
