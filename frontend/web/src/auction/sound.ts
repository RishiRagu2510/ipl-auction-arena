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

/** Noise through a filter, gone in `ms`: a knock of wood, a rattle. */
function knock(ms: number, gain: number, freq: number, q: number) {
  try {
    ctx ??= new AudioContext();
    const n = Math.ceil((ctx.sampleRate * ms) / 1000);
    const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const src = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    src.buffer = buffer;
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.value = gain;
    src.connect(f).connect(g).connect(ctx.destination);
    src.start();
  } catch {
    // No audio on this device: stay silent.
  }
}

/** The ground's murmur for as long as a match is on; returns how to end it. */
export function murmur(): () => void {
  try {
    ctx ??= new AudioContext();
    const c = ctx;
    const n = c.sampleRate * 4;
    const buffer = c.createBuffer(1, n, c.sampleRate);
    const data = buffer.getChannelData(0);
    let low = 0;
    for (let i = 0; i < n; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.12;
      // The two ends are the same, so that the round is not heard.
      data[i] = low * Math.min(1, i / 4000, (n - i) / 4000);
    }
    const src = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    src.buffer = buffer;
    src.loop = true;
    f.type = 'bandpass';
    f.frequency.value = 520;
    f.Q.value = 0.5;
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.09, c.currentTime + 1.5);
    src.connect(f).connect(g).connect(c.destination);
    src.start();
    return () => {
      g.gain.cancelScheduledValues(c.currentTime);
      g.gain.setValueAtTime(0.06, c.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.4);
      src.stop(c.currentTime + 0.45);
    };
  } catch {
    return () => {};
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
  // The timing match in 3D: bat on ball (cleaner the better it is timed), the stumps, and the crowd.
  bat: (clean: boolean) => {
    knock(clean ? 90 : 60, clean ? 1.6 : 0.8, clean ? 1500 : 800, 1.6);
    tone(clean ? 420 : 230, clean ? 70 : 50, clean ? 0.16 : 0.08, 'triangle');
  },
  stumps: () => {
    for (const [i, f] of [2100, 1700, 2500, 1900].entries())
      setTimeout(() => knock(80, 1.1, f, 4), i * 45);
  },
  roar: () => crowd(3200, 0.34),
  cheer: () => crowd(2000, 0.22),
  groan: () => {
    crowd(1500, 0.1);
    tune(
      [
        [196, 0, 500],
        [165, 260, 700],
      ],
      'sine',
    );
  },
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
