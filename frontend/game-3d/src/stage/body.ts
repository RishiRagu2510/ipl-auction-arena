// One body for every cricketer (docs/adr/0095): a real human shape from the MakeHuman base mesh, dressed and
// put on the game's bones by scripts/build-body.py. Clothes, face and print are painted by the shader from
// where a point lies on the resting body, so every edge is sharp however near the camera is. Nobody's likeness.
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  MeshStandardMaterial,
  SRGBColorSpace,
  Uint8BufferAttribute,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
import { MAN } from './man';

/** The resting body: feet on y = 0, facing +z, his left at +x, arms out and down at 45 degrees. Metres. */
export const REST = {
  hips: 0.99,
  hipX: 0.095,
  hipY: 0.95,
  kneeY: 0.51,
  ankleY: 0.09,
  shoulder: [0.185, 1.46, -0.005],
  upper: 0.29,
  fore: 0.26,
  neckY: 1.59,
} as const;
export const ARM = new Vector3(Math.SQRT1_2, -Math.SQRT1_2, 0);

export const BONES = [
  'hips',
  'chest',
  'head',
  'upperL',
  'upperR',
  'foreL',
  'foreR',
  'thighL',
  'thighR',
  'shinL',
  'shinR',
  'footL',
  'footR',
] as const;
export type Bone = (typeof BONES)[number];

const numbers = (text: string): ArrayBuffer =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
/** What a point of the mesh is; as in scripts/build-body.py, and the gloves. */
const [SKIN, GLOVE] = [0, 6];

/**
 * The man, near or far, his hands bare, closed round a bat in gloves, or open in the keeper's gloves.
 * `rest` stays where the open hand was: the shader paints by it.
 */
export function bodyMesh(
  size: 'near' | 'far',
  hands: 'bare' | 'bat' | 'keeper' = 'bare',
  /** Which of the four men: 0 to 3. */
  look = 0,
  /** Bareheaded: his hair has some thickness. */
  hair = false,
) {
  const man = MAN[size];
  const rest = Float32Array.from(new Int16Array(numbers(man.points)), (v) => v / 16000);
  const part = Float32Array.from(new Uint8Array(numbers(man.part)));
  const at = rest.slice();
  if (look > 0) {
    const other = new Int8Array(numbers(man.looks), (look - 1) * rest.length, rest.length);
    for (const [i, v] of other.entries()) at[i] = (at[i] ?? 0) + v / 3000;
  }
  const index = new Uint16BufferAttribute(new Uint16Array(numbers(man.faces)), 1);
  if (hands === 'bat' && 'fist' in man)
    for (const [i, v] of new Int16Array(numbers(man.fist)).entries())
      at[i] = (at[i] ?? 0) + v / 16000;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  if (hair) {
    const n = g.getAttribute('normal');
    for (let i = 0; i < part.length; i++) {
      const [x, y, z] = [rest[i * 3] ?? 0, rest[i * 3 + 1] ?? 0, rest[i * 3 + 2] ?? 0];
      const over = y - hairline(z);
      if (part[i] !== SKIN || over < 0 || (Math.abs(x) > 0.074 && y < 1.745)) continue;
      const d = 0.017 * Math.min(1, over / 0.045) * (1 + 0.25 * Math.sin(x * 90 + z * 60));
      for (const [k, v] of [n.getX(i), n.getY(i), n.getZ(i)].entries())
        at[i * 3 + k] = (at[i * 3 + k] ?? 0) + v * d;
    }
    g.setAttribute('position', new Float32BufferAttribute(at, 3));
    g.computeVertexNormals();
  }
  if (hands !== 'bare') {
    const n = g.getAttribute('normal');
    const thick = hands === 'bat' ? 0.0065 : 0.012;
    for (let i = 0; i < part.length; i++) {
      const [x, y, z] = [rest[i * 3] ?? 0, rest[i * 3 + 1] ?? 0, rest[i * 3 + 2] ?? 0];
      const t = alongArm(x, y, z);
      if (part[i] !== SKIN || Math.abs(x) < 0.4 || t < 0.545) continue;
      part[i] = GLOVE;
      for (const [k, d] of [n.getX(i), n.getY(i), n.getZ(i)].entries())
        at[i * 3 + k] = (at[i * 3 + k] ?? 0) + d * thick * Math.min(1, (t - 0.53) / 0.03);
    }
    g.setAttribute('position', new Float32BufferAttribute(at, 3));
    g.computeVertexNormals();
  }
  g.setAttribute('rest', new Float32BufferAttribute(rest, 3));
  g.setAttribute('part', new Float32BufferAttribute(part, 1));
  g.setAttribute('shade', new Uint8BufferAttribute(new Uint8Array(numbers(man.shade)), 1, true));
  g.setAttribute('skinIndex', new Uint8BufferAttribute(new Uint8Array(numbers(man.bones)), 4));
  g.setAttribute(
    'skinWeight',
    new Uint8BufferAttribute(new Uint8Array(numbers(man.shares)), 4, true),
  );
  return g;
}
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** How high the hair begins: at the forehead, over the ears, in the neck. As in the paint below. */
const hairline = (z: number) =>
  1.695 + 0.092 * step(-0.015, 0.07, z) - 0.045 * step(-0.01, 0.07, -z);
const [SX, SY] = REST.shoulder;
/** How far down the arm, from the shoulder. */
const alongArm = (x: number, y: number, _z: number) =>
  (Math.abs(x) - SX) * ARM.x + (y - SY) * ARM.y;

export interface Kit {
  shirt: string;
  trim: string;
  trousers: string;
  skin: string;
  number: string;
  batter?: boolean;
  /** Pads and gloves, and a cap. */
  keeper?: boolean;
  /** Without his cap. */
  bare?: boolean;
  /** 0 clean shaven, 1 a full beard. */
  beard?: number;
  /** White sun cream on his cheeks. */
  zinc?: boolean;
}

/** The front of the shirt on the left half, the back on the right; white where the trim's colour goes. */
function draw(el: HTMLCanvasElement, name: string, big: string) {
  const c = el.getContext('2d');
  if (c) {
    const fit = (text: string, size: number, most: number) => {
      c.font = `900 ${size}px Inter, system-ui, sans-serif`;
      const wide = c.measureText(text).width;
      if (wide > most)
        c.font = `900 ${Math.floor((size * most) / wide)}px Inter, system-ui, sans-serif`;
    };
    c.fillStyle = '#000';
    c.fillRect(0, 0, 1024, 512);
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 74px Inter, system-ui, sans-serif';
    c.fillText('ARENA', 256, 200);
    fit(name, 74, 400);
    c.fillText(name, 768, 92);
    fit(big, 270, 285);
    c.fillText(big, 768, 290);
  }
}
function print(number: string) {
  const el = document.createElement('canvas');
  el.width = 1024;
  el.height = 512;
  draw(el, 'ARENA', number);
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const PAINT = /* glsl */ `
uniform vec3 uShirt, uTrim, uTrousers, uSkin, uInk;
uniform float uHat, uBeard, uZinc;
uniform sampler2D uPrint;
varying vec3 vRest;
varying float vShade;
varying float vPart;
float cut(float edge, float x) { float w = fwidth(x) * 0.75 + 1e-5; return smoothstep(edge - w, edge + w, x); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float cloth = 0.0;
bool is(float n) { return abs(vPart - n) < 0.5; }
float down(vec3 p) { return dot(vec3(abs(p.x), p.y, p.z) - vec3(0.185, 1.46, -0.005), vec3(0.70711, -0.70711, 0.0)); }
vec3 face(vec3 p, out float rough) {
  float ax = abs(p.x);
  rough = 0.5;
  // Warmer at the cheeks, the nose and the ears, a little uneven everywhere.
  vec3 c = uSkin * (0.94 + 0.12 * noise3(p * 70.0));
  float warm = exp(-pow(length(vec2(ax - 0.045, p.y - 1.665)) / 0.022, 2.0)) + exp(-pow(length(vec2(ax, p.y - 1.664)) / 0.013, 2.0)) * smoothstep(0.114, 0.126, p.z);
  c = mix(c, uSkin * vec3(1.1, 0.88, 0.84), 0.45 * warm);
  vec3 hair = vec3(0.012, 0.009, 0.008) * (0.7 + 0.9 * noise3(vec3(p.x * 160.0, p.y * 40.0, p.z * 60.0)));
  float grain = noise3(p * 420.0);
  float front = smoothstep(0.045, 0.075, p.z);
  // Freckled and uneven from years in the sun; darker in the hollows of the eyes, beside the nose, under the lip.
  c *= 1.0 - 0.1 * smoothstep(0.62, 0.8, noise3(p * 240.0)) * front;
  float hollow = exp(-pow(length(vec2((ax - 0.031) / 0.022, (p.y - 1.7145) / 0.0125)), 2.0));
  float crease = exp(-pow((ax - 0.0225 - (1.655 - p.y) * 0.55) / 0.0036, 2.0)) * smoothstep(1.628, 1.64, p.y) * (1.0 - smoothstep(1.652, 1.664, p.y));
  float under = exp(-pow((p.y - 1.611) / 0.0045, 2.0)) * (1.0 - smoothstep(0.012, 0.024, ax));
  float wing = exp(-pow(length(vec2((ax - 0.0155) / 0.0036, (p.y - 1.657) / 0.008)), 2.0));
  c *= 1.0 - front * (0.3 * hollow + 0.2 * crease + 0.24 * under + 0.3 * wing);
  c = mix(c, uSkin * vec3(0.72, 0.52, 0.47), 0.18 * front * exp(-pow(length(vec2((ax - 0.0343) / 0.017, (p.y - 1.6985) / 0.0055)), 2.0)));
  // Nostrils.
  c *= 1.0 - 0.7 * (1.0 - smoothstep(0.7, 1.2, length(vec2((ax - 0.0075) / 0.0042, (p.y - 1.6525) / 0.0024)))) * step(0.1, p.z);
  // Beard and moustache, cut close.
  float edge = 1.603 + 1.5 * max(0.0, ax - 0.027);
  float jaw = (1.0 - smoothstep(edge - 0.006, edge + 0.004, p.y)) * smoothstep(-0.012, 0.012, p.z) * smoothstep(1.562, 1.58, p.y);
  float tash = (1.0 - smoothstep(0.0045, 0.0075, abs(p.y - 1.6432 + ax * 0.25))) * (1.0 - smoothstep(0.024, 0.03, ax)) * step(0.09, p.z);
  c = mix(c, hair * 2.0, uBeard * max(jaw, tash) * (0.68 + 0.3 * grain));
  float lips = 1.0 - smoothstep(0.82, 1.04, length(vec2(ax / 0.0265, (p.y - 1.6245 + ax * 0.06) / 0.0132)));
  lips *= step(0.09, p.z);
  c = mix(c, uSkin * vec3(0.82, 0.5, 0.46), lips * 0.8);
  c *= 1.0 - 0.6 * (1.0 - smoothstep(0.0005, 0.0016, abs(p.y - 1.6247 + ax * 0.03))) * (1.0 - smoothstep(0.022, 0.027, ax)) * step(0.09, p.z);
  // Brows, and the line of the lashes round the eye.
  float arch = 1.7325 + 0.0035 * sin((ax - 0.014) * 70.0) - 0.1 * max(0.0, ax - 0.046);
  float brow = (1.0 - smoothstep(0.0024, 0.0046, abs(p.y - arch))) * smoothstep(0.012, 0.017, ax) * (1.0 - smoothstep(0.052, 0.058, ax)) * step(0.05, p.z);
  c = mix(c, hair, brow * (0.7 + 0.3 * grain));
  // White cream across the cheekbones against the sun.
  float cream = (1.0 - smoothstep(0.0042, 0.0062, abs(p.y - 1.6865 - (ax - 0.045) * 0.22))) * smoothstep(0.029, 0.033, ax) * (1.0 - smoothstep(0.056, 0.061, ax)) * front;
  c = mix(c, vec3(0.86, 0.87, 0.86), uZinc * cream * (0.72 + 0.28 * grain));
  float lid = length(vec2((ax - 0.0343) / 0.0165, (p.y - 1.7092) / 0.0082)) * step(0.05, p.z);
  c = mix(c, uSkin * 0.3, (1.0 - smoothstep(0.86, 1.12, lid)) * step(0.01, lid) * 0.85);
  float ear = smoothstep(0.074, 0.08, ax) * smoothstep(1.65, 1.66, p.y) * (1.0 - smoothstep(1.738, 1.75, p.y));
  float line = 1.695 + 0.092 * smoothstep(-0.015, 0.07, p.z) - 0.045 * smoothstep(0.01, -0.07, p.z);
  float top = cut(line + 0.004 * noise3(p * 300.0), p.y) * (1.0 - ear);
  c = mix(c, uHat > 0.5 ? mix(hair, uTrim, step(1.785, p.y)) : hair, top);
  // Damp on the forehead and the nose.
  rough = mix(0.5, 0.34, front * (smoothstep(1.735, 1.76, p.y) + exp(-pow(ax / 0.012, 2.0)) * step(1.65, p.y)) * (0.6 + 0.4 * grain));
  rough = mix(rough, 0.8, max(top, uBeard * jaw));
  return c;
}
vec3 dress(vec3 p, out float rough) {
  float ax = abs(p.x);
  float t = down(p);
  rough = 0.86; cloth = 1.0;
  if (is(0.0)) {
    cloth = 0.0;
    if (ax < 0.13 && p.y > 1.45) return face(p, rough);
    rough = 0.44 + 0.2 * noise3(p * 40.0);
    // Knuckles and the palm's lines are a little darker.
    return uSkin * (0.93 + 0.14 * noise3(p * 60.0)) * (1.0 - 0.14 * step(0.62, t) * noise3(p * 130.0));
  }
  if (is(4.0)) {
    cloth = 0.0; rough = 0.12;
    vec2 q = vec2(ax - 0.0343, p.y - 1.709);
    float r = length(q);
    vec3 c = mix(vec3(0.74, 0.71, 0.68), vec3(0.6, 0.42, 0.38), smoothstep(0.008, 0.015, r) * 0.5);
    c = mix(c, vec3(0.06, 0.03, 0.014) * (0.7 + 0.8 * smoothstep(0.001, 0.0055, r)), 1.0 - smoothstep(0.0055, 0.0063, r));
    c = mix(c, vec3(0.002), 1.0 - smoothstep(0.0024, 0.003, r));
    c = mix(c, vec3(1.0), 1.0 - smoothstep(0.0008, 0.0015, length(vec2(p.x - sign(p.x) * 0.0343 - 0.002, p.y - 1.7115))));
    // Between the lids; the upper one covers the top of the iris.
    float open = 1.0 - pow(abs(q.x) / 0.0165, 2.0);
    float upper = cut(1.7086 + 0.0044 * open, p.y);
    float lower = 1.0 - cut(1.7086 - 0.0042 * open, p.y);
    c *= 1.0 - 0.55 * smoothstep(1.7086 + 0.0012 * open, 1.7086 + 0.0046 * open, p.y);
    float skinned = max(upper, lower);
    rough = mix(rough, 0.5, skinned);
    vec3 flesh = uSkin * (0.78 + 0.1 * noise3(p * 200.0)) * (1.0 - 0.72 * (1.0 - smoothstep(0.0, 0.0013, abs(p.y - 1.7086 - 0.0044 * open))));
    return mix(c * 0.86, flesh, skinned);
  }
  if (is(6.0)) {
    cloth = 0.0; rough = 0.6;
    vec3 s = vec3(0.86, 0.87, 0.89);
    s = mix(s, mix(uTrim, uShirt, 0.35), cut(0.585, t) * (1.0 - cut(0.6, t)));
    return s * (0.95 + 0.08 * noise3(p * 90.0));
  }
  if (is(3.0)) {
    // Boots: a dark sole, white uppers with two bars in the trim's colour.
    rough = 0.45; cloth = 0.0;
    vec3 s = vec3(0.82, 0.83, 0.85);
    float bars = step(0.5, fract((p.z + p.y * 0.55) * 34.0)) * step(-0.01, p.z) * step(p.z, 0.052) * step(0.035, p.y);
    s = mix(s, uTrim, bars);
    s = mix(vec3(0.05, 0.055, 0.07), s, cut(0.017, p.y));
    return mix(s, s * 0.7, step(0.055, p.z) * step(p.z, 0.095) * step(0.5, fract(p.z * 95.0)) * step(0.055, p.y));
  }
  if (is(2.0)) {
    vec3 s = uTrousers;
    float leg = ax - 0.1;
    float seam = (1.0 - cut(0.014, abs(p.z + 0.004))) * step(0.02, leg);
    s = mix(s, mix(uTrim, uShirt, 0.8), seam * step(p.y, 0.93));
    s *= 1.0 - 0.4 * cut(0.955, p.y);
    return s;
  }
  // The collar: a band of its own round the neck.
  float neck = length(vec2(ax / 0.1, (p.z + 0.006) / 0.072));
  if (neck < 1.26 && p.y > 1.45) {
    // Inside it is dark; its edge is stitched, with a thin line of the shirt.
    vec3 s = mix(uTrim * 0.35, uTrim, cut(1.12, neck));
    return mix(s, mix(uTrim, uShirt, 0.8), 1.0 - cut(0.008, abs(neck - 1.215)));
  }
  if (ax > 0.2 && t > 0.1) {
    vec3 s = mix(uShirt, uTrim, cut(0.172, t));
    s = mix(s, uShirt, cut(0.179, t) * (1.0 - cut(0.184, t)));
    return s * (1.0 - 0.35 * (1.0 - cut(0.0012, abs(t - 0.198))));
  }
  vec3 s = uShirt;
  // Side panels that sweep in at the waist, piping, and a yoke over the shoulders.
  float panel = ax - (0.115 + 0.35 * pow(abs(p.y - 1.17), 1.4));
  float body = step(p.y, 1.37) * step(ax, 0.186);
  float side = cut(0.0, panel) * body;
  s = mix(s, uTrim, side);
  s = mix(s, mix(uTrim, vec3(0.9), 0.75), (1.0 - cut(0.0035, abs(panel))) * body);
  float yoke = p.y - (1.452 + 0.1 * ax);
  s = mix(s, mix(uShirt, uTrim, 0.1), cut(0.0, yoke));
  // Buttons down from the collar.
  if (p.z > 0.0 && ax < 0.02 && p.y > 1.34) {
    float strip = 1.0 - cut(0.0125, ax);
    s = mix(s, uTrim, strip * cut(1.352, p.y));
    s *= 1.0 - 0.35 * (1.0 - cut(0.0009, abs(ax - 0.0112))) * cut(1.352, p.y);
    float knob = length(vec2(p.x, fract((p.y - 1.352) / 0.034 - 0.1) * 0.034 - 0.017));
    s = mix(s, vec3(0.86), (1.0 - cut(0.0042, knob)) * step(1.352, p.y));
  }
  vec2 uv = vec2(p.x * (p.z > 0.0 ? 1.0 : -1.0) / 0.36 + 0.5, (p.y - 1.05) / 0.42);
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0 && ax < 0.15) {
    float ink = texture2D(uPrint, vec2(uv.x * 0.5 + (p.z > 0.0 ? 0.0 : 0.5), uv.y)).r;
    s = mix(s, uInk, ink);
  }
  return s;
}
/** The padded rolls across the fingers of a glove, in metres. */
float rolls(vec3 p) {
  float t = down(p);
  return t > 0.6 ? 0.0032 * abs(sin((t - 0.6) * 142.0)) : 0.0;
}
/** Creases, in metres: long ones pulled down from the armpits and round the waist, small ones where he bends. */
float folds(vec3 p) {
  float ax = abs(p.x);
  float waist = exp(-pow((p.y - 1.03) / 0.08, 2.0));
  float bends = 0.9 * exp(-pow((p.y - 0.5) / 0.09, 2.0)) + 0.9 * exp(-pow((p.y - 0.17) / 0.06, 2.0)) + 0.6 * exp(-pow((p.y - 0.88) / 0.06, 2.0));
  float pit = exp(-pow(length(vec2(ax - 0.17, p.y - 1.33)) / 0.13, 2.0));
  float warp = noise3(p * 7.0) * 1.6;
  float slant = noise3(vec3(ax * 30.0 + p.y * 24.0 + warp, p.y * 5.0 - ax * 6.0, p.z * 11.0 + sign(p.x) * 5.0));
  float round = noise3(vec3(p.x * 7.0 + warp, p.y * 34.0 + ax * 9.0, p.z * 7.0));
  float big = noise3(vec3(p.x * 9.0, p.y * 6.0, p.z * 9.0) + 4.0);
  float a = pow(1.0 - abs(2.0 * slant - 1.0), 1.9);
  float b = pow(1.0 - abs(2.0 * round - 1.0), 1.9);
  return a * 0.0075 * (0.12 + pit + 0.35 * bends) + b * 0.0065 * (0.06 + waist + bends) + big * 0.006;
}
/** The knit of the cloth from close by. */
float knit(vec3 p) { return sin((p.x + p.z) * 2600.0) * sin(p.y * 2600.0); }
`;

const inkOn = (shirt: string) => {
  const c = new Color(shirt);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.4 ? '#141c38' : '#ffffff';
};

export function kitMaterial(kit: Kit, hat: boolean): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ roughness: 0.85 });
  const uniforms = {
    uShirt: { value: new Color(kit.shirt) },
    uTrim: { value: new Color(kit.trim) },
    // Letters that can be read on the shirt.
    uInk: { value: new Color(inkOn(kit.shirt)) },
    uTrousers: { value: new Color(kit.trousers) },
    uSkin: { value: new Color(kit.skin) },
    uHat: { value: hat ? 1 : 0 },
    uBeard: { value: kit.beard ?? 0.8 },
    uZinc: { value: kit.zinc ? 1 : 0 },
    uPrint: { value: print(kit.number) },
  };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      `attribute vec3 rest;\nattribute float shade;\nattribute float part;\nvarying vec3 vRest;\nvarying float vShade;\nvarying float vPart;\n${s.vertexShader}`.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRest = rest;\nvShade = shade;\nvPart = part;',
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINT}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float kitRough;
diffuseColor.rgb = dress(vRest, kitRough);
if (cloth > 0.5) {
  // Deep in a crease it is darker; the knit shows only from near.
  float crease = folds(vRest);
  float wide = length(fwidth(vRest));
  diffuseColor.rgb *= mix(0.86 + 0.14 * smoothstep(0.001, 0.007, crease), 0.95, smoothstep(0.0015, 0.005, wide));
  float fine = 1.0 - smoothstep(0.0003, 0.0011, wide);
  diffuseColor.rgb *= 1.0 + 0.07 * fine * knit(vRest);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = kitRough;',
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          float h = cloth > 0.5 ? folds(vRest) : is(6.0) ? rolls(vRest) : 0.0;
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
          normal = normalize(abs(det) * normal - g);
        }`,
      )
      .replace(
        '#include <aomap_fragment>',
        '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= vShade;\nreflectedLight.indirectSpecular *= vShade;\nreflectedLight.directDiffuse *= mix(0.6, 1.0, vShade);',
      );
  };
  m.userData.print = (name: string, big: string) => {
    draw(uniforms.uPrint.value.image as HTMLCanvasElement, name, big);
    uniforms.uPrint.value.needsUpdate = true;
  };
  m.addEventListener('dispose', () => uniforms.uPrint.value.dispose());
  return m;
}
