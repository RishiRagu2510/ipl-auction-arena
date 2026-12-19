// The client's estimate of server time (README step 4: "The press is stamped with the client's
// estimate of server time"; ROADMAP P6-01). Pure: the caller passes the samples it measured.

export interface ClockSample {
  /** Client clock when the ping left. */
  sentAt: number;
  /** Server clock when it answered. */
  serverAt: number;
  /** Client clock when the answer came back. */
  receivedAt: number;
}

/**
 * Offset to add to the client clock to get server time, from the sample with the shortest round
 * trip (the least queueing), assuming the trip was even both ways. Rounded to whole ms.
 */
export function clockOffset(samples: readonly ClockSample[]): { offsetMs: number; rttMs: number } {
  if (samples.length === 0) throw new RangeError('no clock samples');
  let best = samples[0] as ClockSample;
  for (const s of samples) if (s.receivedAt - s.sentAt < best.receivedAt - best.sentAt) best = s;
  const rttMs = best.receivedAt - best.sentAt;
  return { offsetMs: Math.round(best.serverAt - (best.sentAt + rttMs / 2)), rttMs };
}
