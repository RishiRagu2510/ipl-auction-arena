// The server clock (README "Simultaneous bids and clock drift"): the client estimates its offset
// from ping samples and uses it only to draw countdowns; the server decides every deadline.
export class ServerClock {
  private samples: { rtt: number; offset: number }[] = [];

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** One ping: sent at clientTime, answered with serverTime, received now. */
  addSample(clientTime: number, serverTime: number, receivedAt = this.now()): void {
    const rtt = Math.max(0, receivedAt - clientTime);
    this.samples.push({ rtt, offset: serverTime - (clientTime + rtt / 2) });
    if (this.samples.length > 8) this.samples.shift();
  }

  /** Server time minus local time, from the fastest round trips (least distorted). */
  get offset(): number {
    if (this.samples.length === 0) return 0;
    const best = [...this.samples]
      .sort((a, b) => a.rtt - b.rtt)
      .slice(0, Math.max(1, Math.ceil(this.samples.length / 2)));
    const offsets = best.map((s) => s.offset).sort((a, b) => a - b);
    return offsets[Math.floor(offsets.length / 2)] ?? 0;
  }

  serverNow(): number {
    return this.now() + this.offset;
  }

  /** Whole milliseconds left until a server deadline (never below zero). */
  msUntil(deadline: number): number {
    return Math.max(0, Math.round(deadline - this.serverNow()));
  }
}
