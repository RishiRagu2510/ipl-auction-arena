// Which quick match is mine (docs/adr/0072): one being played or offered first, then the last one
// that finished, so its result stays until it is closed.
import type { QuickMatch } from '@arena/contracts';

export function myQuick(matches: readonly QuickMatch[], me: number | null): QuickMatch | null {
  const mine = matches
    .filter((m) => m.host === me || m.guest === me)
    .sort(
      (a, b) =>
        Number(a.status === 'DONE') - Number(b.status === 'DONE') || b.createdAt - a.createdAt,
    );
  return mine[0] ?? null;
}
