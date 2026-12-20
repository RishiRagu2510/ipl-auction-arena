// What the room is told when the auction's squads are completed (P1-10; decision D1, 20 Dec 2026):
// places filled from unsold players, and any squad that starts the season below 18.

export interface ShortSquad {
  franchiseId: number;
  missing: number;
}

export function fillNotice(
  filled: number,
  short: readonly ShortSquad[] | undefined,
  teamName: (franchiseId: number) => string,
): string {
  const parts: string[] = [];
  if (filled > 0)
    parts.push(`${filled} ${filled === 1 ? 'place' : 'places'} filled from unsold players.`);
  for (const s of short ?? [])
    parts.push(
      `${teamName(s.franchiseId)} start the season ${s.missing} ${s.missing === 1 ? 'player' : 'players'} short and can fill up at the next auction.`,
    );
  return parts.join(' ');
}
