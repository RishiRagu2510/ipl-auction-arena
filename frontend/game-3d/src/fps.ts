// The frame-rate report for one over (ROADMAP P6-01 "60 fps holds for an over on a mid-range
// Android phone"): the owner reads it off the phone.
export interface FrameReport {
  frames: number;
  seconds: number;
  avgFps: number;
  /** The frame rate of the slowest 1% of frames (by their duration). */
  worst1PctFps: number;
  /** Frames that took over 20 ms (a missed frame at 60 Hz). */
  over20ms: number;
}

export class FrameStats {
  private readonly durations: number[] = [];
  add(ms: number) {
    if (ms > 0 && ms < 1000) this.durations.push(ms);
  }
  reset() {
    this.durations.length = 0;
  }
  get count() {
    return this.durations.length;
  }
  report(): FrameReport {
    const n = this.durations.length;
    if (n === 0) return { frames: 0, seconds: 0, avgFps: 0, worst1PctFps: 0, over20ms: 0 };
    const total = this.durations.reduce((s, d) => s + d, 0);
    const sorted = [...this.durations].sort((a, b) => b - a);
    const worst = sorted.slice(0, Math.max(1, Math.floor(n / 100)));
    const worstAvg = worst.reduce((s, d) => s + d, 0) / worst.length;
    return {
      frames: n,
      seconds: total / 1000,
      avgFps: (1000 * n) / total,
      worst1PctFps: 1000 / worstAvg,
      over20ms: this.durations.filter((d) => d > 20).length,
    };
  }
}
