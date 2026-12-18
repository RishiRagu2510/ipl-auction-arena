// Auction sounds (owner decision: available, off by default, remembered on this device). Made with
// the Web Audio API, so there are no sound files: a soft tick for "going", a low knock when sold.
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

export const sounds = {
  going: () => tone(880, 120, 0.08, 'sine'),
  sold: () => {
    tone(140, 260, 0.25, 'triangle');
    setTimeout(() => tone(110, 300, 0.2, 'triangle'), 90);
  },
};
