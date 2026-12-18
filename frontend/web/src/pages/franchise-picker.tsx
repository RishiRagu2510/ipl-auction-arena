// Picking a franchise: a radio group of badges in the teams' colours (keyboard: arrow keys).
import { FranchiseBadge } from '@arena/ui';
import { useFranchises } from '../queries';

export function FranchisePicker({
  legend,
  value,
  onChange,
  only,
}: {
  legend: string;
  value: number | null;
  onChange: (franchiseId: number) => void;
  /** Offer only these (the free ones). */
  only?: number[];
}) {
  const teams = useFranchises();
  const list = (teams.data ?? []).filter((t) => !only || only.includes(t.franchiseId));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium text-ink">{legend}</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {list.map((t) => (
          <label
            key={t.franchiseId}
            className="relative flex cursor-pointer flex-col items-center gap-1.5 rounded-xl bg-night-800 p-2 text-center ring-1 ring-night-600 has-[:checked]:bg-night-700 has-[:checked]:ring-2 has-[:checked]:ring-gold-400 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold-300"
          >
            <input
              type="radio"
              name={legend}
              // Invisible but covering the whole choice: a click or tap lands on the real radio.
              className="absolute inset-0 cursor-pointer opacity-0"
              value={t.franchiseId}
              checked={value === t.franchiseId}
              onChange={() => onChange(t.franchiseId)}
              aria-label={t.name}
            />
            <FranchiseBadge
              shortCode={t.shortCode}
              name={t.name}
              colour={t.primaryColour}
              size="sm"
            />
            <span className="text-[11px] leading-tight text-ink-muted">{t.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
