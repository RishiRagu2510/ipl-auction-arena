// A team's short code on its colour, beside its name: the name is what is read out.
import { FranchiseBadge } from '@arena/ui';
import { useFranchises } from '../queries';

export function TeamBadge({ id, size = 'sm' }: { id: number; size?: 'sm' | 'md' }) {
  const t = useFranchises().data?.find((x) => x.franchiseId === id);
  return t ? (
    <span aria-hidden="true" className="shrink-0">
      <FranchiseBadge shortCode={t.shortCode} name={t.name} colour={t.primaryColour} size={size} />
    </span>
  ) : null;
}
