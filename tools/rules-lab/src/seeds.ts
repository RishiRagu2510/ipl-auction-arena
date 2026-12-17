/** Mixes whole numbers into one 32-bit seed, so every league, season and step has its own seed. */
export function mixSeed(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const x of parts) {
    h = Math.imul(h ^ (x >>> 0), 0x9e3779b1) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
  }
  return h;
}
