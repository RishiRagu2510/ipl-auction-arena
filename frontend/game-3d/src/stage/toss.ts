// The toss (docs/adr/0112): the two captains and the umpire in the middle, one of them spins the coin, the other has
// called, and the umpire shows who won. Our own plain coin: H on one side, T on the other. Times in seconds.
import {
  CanvasTexture,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { type ClipName, centre, type Frame, place } from './clip';
import { arm, clip } from './moves';

export type Face = 'HEADS' | 'TAILS';
/** Where they stand: the player's captain on the left of the picture. */
export const TOSS_AT = { z: 7, apart: 1.05, coin: 7.45 } as const;
const FROM = 1.15;
const UP = 6.6;
const G = 9.8;
const lands = (UP + Math.sqrt(UP * UP + 2 * G * FROM)) / G;
const HOP = 1.1;
/** On the grass; still; and when the umpire shows who won. */
export const TOSS = { lands, still: lands + (2 * HOP) / G, told: lands + 1.1, shows: lands + 1.7 };
const SPINS = 9;

/** The coin `s` seconds after it was thrown: its height, how far it is from hand to spot, and its turn. */
export function coinAt(s: number, face: Face): { y: number; way: number; turn: number } {
  const t = Math.max(0, Math.min(s, TOSS.still));
  const y =
    t < lands ? FROM + UP * t - (G / 2) * t * t : HOP * (t - lands) - (G / 2) * (t - lands) ** 2;
  const k = t / TOSS.still;
  return {
    y: Math.max(0, y),
    way: Math.min(1, t / lands),
    turn: Math.PI * 2 * SPINS * (1 - (1 - k) ** 1.15) + (face === 'TAILS' ? Math.PI : 0),
  };
}

const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const stands = (now: number, x: number, z: number, yaw: number, name: ClipName = 'stand') =>
  place(centre(clip(name).sway(now)), x, 0, z, yaw);

/** A captain: side -1 is on the left. The one who throws has the coin in his right hand. `s`: since the throw. */
export function captainMove(now: number, side: -1 | 1, throws: boolean, s: number | null): Frame {
  const f = stands(now * 0.45 + side, side * TOSS_AT.apart, TOSS_AT.z, -side * 0.85);
  if (!throws) return f;
  const v = (x: number, y: number, z: number) => new Vector3(-side * x, y, z);
  // Ready at the waist; up with it; and down again.
  const up = s === null ? 0 : ease((s + 0.12) / 0.2) * (1 - ease((s - 0.45) / 0.5));
  const rests = s === null ? 0 : ease((s - 0.5) / 0.5);
  const upper = v(0.25, -0.95, 0.25).lerp(v(0.5, -0.45, 0.6), up);
  const fore = v(0.85, 0.05, 0.45).lerp(v(0.45, 0.9, 0.35), up);
  arm(f, 'R', 1 - rests, upper, fore);
  return f;
}
/** The umpire between them: at the end his arm goes out to the winner. */
export function tossUmpireMove(now: number, winner: -1 | 1 | null, s: number | null): Frame {
  const f = stands(now * 0.4, 0, TOSS_AT.z - 0.75, 0);
  const w = s === null || winner === null ? 0 : ease((s - TOSS.shows) / 0.4);
  if (w > 0) arm(f, winner === 1 ? 'L' : 'R', w, new Vector3((winner ?? 1) * 1, -0.05, 0.55));
  return f;
}

function side(letter: string, turned = false) {
  const el = document.createElement('canvas');
  el.width = el.height = 128;
  const c = el.getContext('2d');
  if (c) {
    c.fillStyle = '#e3b64a';
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = '#8a6418';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(64, 64, 52, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#6d4c0d';
    c.font = '900 76px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    if (turned) {
      c.translate(128, 128);
      c.rotate(Math.PI);
    }
    c.fillText(letter, 64, 69);
  }
  const map = new CanvasTexture(el);
  map.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map, roughness: 0.35, metalness: 0.25 });
}
/** Heads up as it is made; half a turn about x: tails. */
export function makeCoin(): Mesh {
  const edge = new MeshStandardMaterial({ color: '#c9982f', roughness: 0.3, metalness: 0.5 });
  const m = new Mesh(new CylinderGeometry(0.05, 0.05, 0.009, 36).rotateY(-Math.PI / 2), [
    edge,
    side('H'),
    side('T', true),
  ]);
  m.castShadow = true;
  m.visible = false;
  return m;
}
