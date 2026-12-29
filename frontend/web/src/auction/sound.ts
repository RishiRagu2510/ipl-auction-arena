// Auction and match sounds (owner decision: available, off by default, remembered on this device). Made with
// the Web Audio API, so there are no sound files: a ping for each bid (a lower double note when you
// are outbid), a click for each of the timer's last seconds, a soft tick for "going", a low knock
// when sold; in a match, wickets, fours and sixes, and a tune with a cheer for each landmark.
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

/** A crowd's cheer: soft noise that swells and fades. */
function crowd(ms: number, gain: number) {
  try {
    ctx ??= new AudioContext();
    const n = Math.ceil((ctx.sampleRate * ms) / 1000);
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = buffer;
    f.type = 'bandpass';
    f.frequency.value = 1100;
    f.Q.value = 0.6;
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + ms / 4000);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    src.connect(f).connect(g).connect(ctx.destination);
    src.start();
  } catch {
    // No audio on this device: stay silent.
  }
}

/** Notes one after another: [frequency, starts after ms, lasts ms]. */
const tune = (notes: [number, number, number][], type: OscillatorType = 'triangle') => {
  for (const [freq, at, ms] of notes) setTimeout(() => tone(freq, ms, 0.14, type), at);
};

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
  // Hand cricket: a falling note for a wicket, two rising notes for a four, three for a six.
  wicket: () => {
    tone(392, 160, 0.14, 'sawtooth');
    setTimeout(() => tone(196, 380, 0.14, 'sawtooth'), 150);
  },
  four: () => {
    tone(659, 110, 0.12, 'triangle');
    setTimeout(() => tone(880, 200, 0.12, 'triangle'), 100);
  },
  six: () => {
    tone(659, 100, 0.14, 'triangle');
    setTimeout(() => tone(880, 100, 0.14, 'triangle'), 90);
    setTimeout(() => tone(1319, 320, 0.14, 'triangle'), 180);
  },
  // Landmarks in a match, each with its own tune and the crowd (owner request, 29 December 2026).
  fifty: () => {
    tune([
      [523, 0, 150],
      [659, 140, 150],
      [784, 280, 450],
    ]);
    crowd(1600, 0.12);
  },
  hundred: () => {
    tune([
      [523, 0, 150],
      [659, 140, 150],
      [784, 280, 150],
      [1047, 420, 300],
      [784, 700, 150],
      [1047, 850, 800],
    ]);
    crowd(3000, 0.2);
  },
  fiveWickets: () => {
    tune([
      [392, 0, 160],
      [392, 180, 160],
      [523, 360, 200],
      [659, 560, 600],
    ]);
    crowd(2200, 0.16);
  },
  // Three knocks, one for each wicket, then the cheer.
  hatTrick: () => {
    tune(
      [
        [196, 0, 200],
        [196, 260, 200],
        [196, 520, 200],
      ],
      'sawtooth',
    );
    tune([
      [784, 800, 150],
      [1047, 950, 700],
    ]);
    setTimeout(() => crowd(2600, 0.2), 700);
  },
};
