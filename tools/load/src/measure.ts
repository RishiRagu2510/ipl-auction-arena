// Measuring a load run (P1-15): response-time percentiles, and a check that each connection saw
// every room event exactly once, in order (the RESUME promise of docs/adr/0019).

/** Nearest-rank percentile of the values; null when there are none. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

export function summary(values: number[]) {
  return {
    count: values.length,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    p99: percentile(values, 99),
    // A loop, not Math.max(...values): a Stage 2 run has more values than the call stack allows.
    max: values.length ? values.reduce((m, v) => (v > m ? v : m), Number.NEGATIVE_INFINITY) : null,
  };
}

/** Follows one connection's room events: each seq must be the last one plus one. */
export class SeqTracker {
  private last = 0;
  private gaps = 0;
  private repeats = 0;
  private snapshots = 0;

  /** room.state: a fresh start at the room's current seq (sent when RESUME was not possible). */
  snapshot(head: number) {
    this.last = head;
    this.snapshots++;
  }

  see(seq: number) {
    if (seq <= this.last) this.repeats++;
    else {
      this.gaps += seq - this.last - 1;
      this.last = seq;
    }
  }

  get lastSeq() {
    return this.last;
  }

  report() {
    return { last: this.last, gaps: this.gaps, repeats: this.repeats, snapshots: this.snapshots };
  }
}
