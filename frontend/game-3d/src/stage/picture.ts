// Painting for the scenery: a canvas as a texture, and dice that fall the same every time.
import { CanvasTexture, SRGBColorSpace } from 'three';

export function dice(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

export function picture(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  const c = el.getContext('2d');
  if (c) paint(c);
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
