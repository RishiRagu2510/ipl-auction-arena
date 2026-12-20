// Auction sounds (owner decision: available, off by default, remembered on this device). Made with
// the Web Audio API, so there are no sound files: a ping for each bid (a lower double note when you
// are outbid), a click for each of the timer's last seconds, a soft tick for "going", a low knock
// when sold.
const KEY = 'arena.sound';

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Storage may be unavailable (private mode): the choice lasts for this page only.
  }
}

let ctx: AudioContext | null = null;
function tone(freq: number, ms: number, gain: number, type: OscillatorType) {
  try {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + ms / 1000);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + ms / 1000);
  } catch {
    // No audio on this device: stay silent.
  }
}

/** Which sound a bid makes: "outbid" when you were leading and another franchise bids. */
export function bidCue(
  leaderBefore: number | null,
  bidder: number,
  me: number | null,
): 'bid' | 'outbid' {
  return me !== null && leaderBefore === me && bidder !== me ? 'outbid' : 'bid';
}

/**
 * The timer's click for a whole second left, or null. The last 5 seconds click, except 3, where
 * "going twice" already sounds (the server says "going once" at 6 and "going twice" at 3).
 */
export function countdownCue(secondsLeft: number): 'tick' | 'last' | null {
  if (secondsLeft === 1) return 'last';
  if (secondsLeft === 2 || secondsLeft === 4 || secondsLeft === 5) return 'tick';
  return null;
}

export const sounds = {
  bid: () => {
    tone(990, 70, 0.06, 'sine');
    setTimeout(() => tone(1320, 80, 0.05, 'sine'), 60);
  },
  outbid: () => {
    tone(330, 140, 0.12, 'triangle');
    setTimeout(() => tone(262, 180, 0.12, 'triangle'), 130);
  },
  tick: () => tone(1200, 25, 0.05, 'square'),
  last: () => tone(1600, 40, 0.06, 'square'),
  going: () => tone(880, 120, 0.08, 'sine'),
  sold: () => {
    tone(140, 260, 0.25, 'triangle');
    setTimeout(() => tone(110, 300, 0.2, 'triangle'), 90);
  },
};
