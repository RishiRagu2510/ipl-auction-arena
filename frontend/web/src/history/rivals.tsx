// My record against each friend in this league (docs/adr/0072), over all its seasons.
import { Card, ScrollX } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../client';
import { useFranchises } from '../queries';

export const useRivals = (leagueId: string) =>
  useQuery({ queryKey: ['rivals', leagueId], queryFn: () => api.rivals(leagueId) }).data?.rivals;

export function RivalsCard({ leagueId }: { leagueId: string }) {
  const rivals = useRivals(leagueId);
  const teams = useFranchises();
  if (!rivals?.length) return null; // no friends in the league
  return (
    <Card>
      <div className="flex flex-col gap-2 text-sm" data-testid="rivals">
        <h2 className="text-lg font-bold">You against your friends</h2>
        <ScrollX label="You against your friends">
          <table className="w-full text-left">
            <thead className="border-b border-night-700 text-xs text-ink-faint">
              <tr>
                <th className="py-1.5">Friend</th>
                <th className="px-2 py-1.5 text-right">Played</th>
                <th className="px-2 py-1.5 text-right">Won</th>
                <th className="px-2 py-1.5 text-right">Lost</th>
                <th className="py-1.5 pl-2 text-right">Latest</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-night-700/50">
              {rivals.map((r) => (
                <tr key={r.franchiseId}>
                  <td className="py-2">
                    <span className="font-semibold">{r.ownerName}</span>{' '}
                    <span className="text-xs text-ink-faint">
                      {teams.data?.find((t) => t.franchiseId === r.franchiseId)?.shortCode}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{r.played}</td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums text-good">
                    {r.won}
                  </td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums text-bad">
                    {r.lost}
                  </td>
                  <td className="whitespace-nowrap py-2 pl-2 text-right font-mono text-xs">
                    {r.form.length ? r.form.map((w) => (w ? 'W' : 'L')).join(' ') : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
        <p className="text-xs text-ink-faint">
          Season matches where both of you pressed ready. Latest match first. Matches the AI played
          for either of you and quick matches are not counted.
        </p>
      </div>
    </Card>
  );
}
