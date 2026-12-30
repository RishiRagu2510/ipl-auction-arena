// Who is in form (docs/adr/0077): at least 2 of a player's latest matches (up to 3), averaging 35 runs or
// 2 wickets a match. It changes no rating or lineup; in a match played
// ball by ball it can make him a star (stars.ts).
export const IN_FORM = { matches: 2, runs: 35, wickets: 2 } as const;

export function inForm(latest: readonly { runs: number; wickets: number }[]): boolean {
  const n = latest.length;
  const sum = (k: 'runs' | 'wickets') => latest.reduce((s, m) => s + m[k], 0);
  return (
    n >= IN_FORM.matches &&
    (sum('runs') >= IN_FORM.runs * n || sum('wickets') >= IN_FORM.wickets * n)
  );
}
