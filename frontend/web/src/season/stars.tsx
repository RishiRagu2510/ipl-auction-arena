// A star beside a name in a match played ball by ball, and in the lineup (docs/adr/0085).
import type { Star } from '@arena/contracts';

const WHY = { PRICE: 'star: among your 3 dearest', FORM: 'star: in form' } as const;
export const BONUS: Record<Star['bonus'], string> = {
  BAT: 'first out does not count',
  BOWL: 'one danger ball',
  BOTH: 'survives once, or one danger ball',
};

export type StarOf = Pick<Star, 'kind' | 'bonus'> & { used?: boolean };

/** Used up: pale. The words are for screen readers and on hover. */
export function StarMark({ star }: { star: StarOf | undefined }) {
  if (!star) return null;
  const words = `${WHY[star.kind].replace('your', 'the')}, ${star.used ? 'bonus used' : BONUS[star.bonus]}`;
  return (
    <span className={`ml-1 text-xs ${star.used ? 'opacity-35 grayscale' : ''}`} title={words}>
      <span aria-hidden="true">{star.kind === 'PRICE' ? '⭐' : '🔥'}</span>
      <span className="sr-only"> ({words})</span>
    </span>
  );
}
