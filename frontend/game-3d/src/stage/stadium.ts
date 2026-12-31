// The ground (docs/adr/0087): our own stadium, made in code. Two tiers of seats with a crowd, a canopy, a
// pavilion with the sight screen, boards with the game's own name, floodlights, grass and the pitch.
import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const CENTRE_Z = 8.84;
export const ROPE = 62;
const TAU = Math.PI * 2;

/** The scenery's own dice: the same ground every time. */
function dice(seed: number) {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

function picture(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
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

function speckle(c: CanvasRenderingContext2D, w: number, h: number, n: number, colours: string[]) {
  const roll = dice(7);
  for (let i = 0; i < n; i++) {
    c.fillStyle = colours[Math.floor(roll() * colours.length)] as string;
    c.fillRect(roll() * w, roll() * h, 1 + roll() * 2, 1 + roll() * 3);
  }
}

function sky() {
  const t = picture(1024, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 290);
    g.addColorStop(0, '#2c6fbd');
    g.addColorStop(0.55, '#7fb8e6');
    g.addColorStop(1, '#f7e3c0');
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 512);
    const roll = dice(21);
    for (let i = 0; i < 26; i++) {
      const [x, y, size] = [roll() * 1024, 110 + roll() * 110, 26 + roll() * 46];
      for (let j = 0; j < 12; j++) {
        const [cx, cy] = [x + (roll() - 0.5) * size * 3.2, y + (roll() - 0.5) * size * 0.35];
        const r = size * (0.25 + roll() * 0.4);
        const puff = c.createRadialGradient(cx, cy, 0, cx, cy, r);
        puff.addColorStop(0, 'rgba(255,250,240,0.42)');
        puff.addColorStop(1, 'rgba(255,250,240,0)');
        c.fillStyle = puff;
        c.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      }
    }
  });
  const m = new Mesh(
    new SphereGeometry(320, 32, 20),
    new MeshBasicMaterial({ map: t, side: BackSide, fog: false, toneMapped: false }),
  );
  m.position.z = CENTRE_Z;
  return m;
}

function grass() {
  // One tile is 12 metres: a light and a dark band of the mower, and the blades.
  const t = picture(1024, 1024, (c) => {
    c.fillStyle = '#4c9a30';
    c.fillRect(0, 0, 1024, 512);
    c.fillStyle = '#397d25';
    c.fillRect(0, 512, 1024, 512);
    speckle(c, 1024, 1024, 60000, [
      'rgba(20,60,15,0.16)',
      'rgba(185,225,100,0.13)',
      'rgba(40,95,25,0.16)',
    ]);
  });
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.repeat.set(148 / 12, 148 / 12);
  const g = new CircleGeometry(74, 96).rotateX(-Math.PI / 2);
  const m = new Mesh(g, new MeshStandardMaterial({ map: t, roughness: 1 }));
  m.position.set(0, 0, CENTRE_Z);
  m.receiveShadow = true;
  return m;
}

const PITCH = { width: 3.3, from: -3.2, to: 21.6 };
function pitch() {
  const h = PITCH.to - PITCH.from;
  const t = picture(512, 2048, (c) => {
    const at = (z: number) => ((z - PITCH.from) / h) * 2048;
    const px = 512 / PITCH.width;
    c.fillStyle = '#d2ab6c';
    c.fillRect(0, 0, 512, 2048);
    speckle(c, 512, 2048, 26000, [
      'rgba(120,80,35,0.16)',
      'rgba(255,235,185,0.2)',
      'rgba(160,115,60,0.16)',
    ]);
    // Worn where the bowlers land and the batters stand.
    const roll = dice(3);
    for (let i = 0; i < 90; i++) {
      const near = i % 2 ? 16.8 : 1.6;
      const [x, y] = [256 + (roll() - 0.5) * 300, at(near + (roll() - 0.5) * 3)];
      const r = 12 + roll() * 40;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(110,72,34,0.16)');
      g.addColorStop(1, 'rgba(110,72,34,0)');
      c.fillStyle = g;
      c.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    // Grass creeps in at the edges.
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9000; i++) {
      const across = roll() < 0.8;
      const deep = roll() ** 3 * 26;
      const [x, y] = across
        ? [roll() < 0.5 ? deep : 512 - deep, roll() * 2048]
        : [roll() * 512, roll() < 0.5 ? deep * 1.6 : 2048 - deep * 1.6];
      c.fillRect(x - 2, y - 4, 4, 9);
    }
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = 'rgba(255,255,255,0.94)';
    for (const [stumps, toBowler] of [
      [18.9, -1],
      [-1.22, 1],
    ] as const) {
      const pop = stumps + 1.22 * toBowler;
      c.fillRect(0, at(pop) - 4, 512, 8);
      c.fillRect(256 - 1.32 * px, at(stumps) - 3.5, 2.64 * px, 7);
      for (const s of [-1, 1]) {
        const x = 256 + s * 1.32 * px - 4;
        const [a, b] = [at(pop), at(stumps - 1.2 * toBowler)];
        c.fillRect(x, Math.min(a, b), 8, Math.abs(b - a));
      }
    }
  });
  const g = new PlaneGeometry(PITCH.width, h).rotateX(-Math.PI / 2);
  const m = new Mesh(
    g,
    new MeshStandardMaterial({ map: t, roughness: 0.95, transparent: true, depthWrite: false }),
  );
  m.position.set(0, 0.012, (PITCH.from + PITCH.to) / 2);
  m.receiveShadow = true;
  return m;
}

function boards() {
  const t = picture(1024, 64, (c) => {
    const looks = [
      ['#101a4a', '#f6c453'],
      ['#f6c453', '#101a4a'],
    ] as const;
    for (const [i, [back, ink]] of looks.entries()) {
      c.fillStyle = back;
      c.fillRect(i * 512, 0, 512, 64);
      c.fillStyle = ink;
      c.font = '900 40px Inter, system-ui, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('AUCTION ARENA', i * 512 + 256, 35);
    }
  });
  t.wrapS = RepeatWrapping;
  // Seen from inside, the words must not be mirrored.
  t.repeat.set(-18, 1);
  const m = new Mesh(
    new CylinderGeometry(66.5, 66, 1.35, 96, 1, true),
    new MeshBasicMaterial({ map: t, side: BackSide }),
  );
  m.position.set(0, 0.68, CENTRE_Z);
  return m;
}

/** Rows of seats: [inner radius, height, rows, depth, rise]. */
const TIERS = [
  [69, 1.8, 10, 1.25, 0.72],
  [86, 13.5, 13, 1.1, 0.95],
] as const;

/** One row: the seat backs in shade and light, and the step in front. Eight seats wide. */
function seats() {
  const t = picture(256, 64, (c) => {
    c.fillStyle = '#6c7390';
    c.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 8; i++) {
      const x = i * 32;
      c.fillStyle = i % 8 === 7 ? '#c99524' : '#1f3a8f';
      c.beginPath();
      c.roundRect(x + 3, 4, 26, 34, 7);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,0.16)';
      c.fillRect(x + 6, 7, 20, 5);
      c.fillStyle = 'rgba(0,0,10,0.45)';
      c.fillRect(x + 3, 36, 26, 8);
    }
  });
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  return t;
}

function stands() {
  const g = new Group();
  const map = seats();
  const concrete = new MeshLambertMaterial({ color: '#b9bdc9', side: DoubleSide });
  const gold = new MeshLambertMaterial({ color: '#e2ab35', side: DoubleSide });
  const ring = (points: [number, number][], m: MeshLambertMaterial) => {
    const mesh = new Mesh(
      new LatheGeometry(
        points.map(([x, y]) => new Vector2(x, y)),
        96,
      ),
      m,
    );
    mesh.position.z = CENTRE_Z;
    g.add(mesh);
  };
  for (const [i, [r, y, rows, depth, rise]] of TIERS.entries()) {
    const steps: [number, number][] = [];
    for (let k = 0; k <= rows; k++) {
      steps.push([r + k * depth, y + k * rise], [r + (k + 1) * depth, y + k * rise]);
    }
    const cloth = map.clone();
    // Each row is two of the outline's steps.
    cloth.repeat.set(Math.round((TAU * (r + 6)) / 4.4), rows + 0.5);
    ring(steps, new MeshLambertMaterial({ map: cloth, side: DoubleSide }));
    ring(
      [
        [r - 0.3, y - (i ? 1.9 : 1.8)],
        [r - 0.3, y + 0.9],
        [r, y + 0.9],
        [r, y],
      ],
      i ? gold : concrete,
    );
  }
  // Behind and under the upper tier, in shade.
  ring(
    [
      [82.8, 8.5],
      [84.2, 11.6],
      [100.5, 11.6],
      [100.5, 33],
    ],
    new MeshLambertMaterial({ color: '#3a4470', side: DoubleSide }),
  );
  return g;
}

/** The canopy: white cloth in bays over the upper tier, on masts. */
function canopy() {
  const g = new Group();
  const bays = 30;
  const per = 8;
  const [positions, index]: [number[], number[]] = [[], []];
  const across = 7;
  for (let i = 0; i <= bays * per; i++) {
    const a = (i / (bays * per)) * TAU;
    const peak = Math.abs(Math.sin((i / per) * Math.PI));
    for (let j = 0; j < across; j++) {
      const t = j / (across - 1);
      const r = 78 + t * 27 - (1 - t) * peak * 1.8;
      const y = 32.5 + Math.sin(t * Math.PI) * 1.8 - t * 1.5 + peak * (2.4 - t * 1.2);
      positions.push(Math.sin(a) * r, y, Math.cos(a) * r);
      if (i < bays * per && j < across - 1) {
        const p = i * across + j;
        index.push(p, p + across, p + 1, p + 1, p + across, p + across + 1);
      }
    }
  }
  const cloth = new BufferGeometry();
  cloth.setAttribute('position', new Float32BufferAttribute(positions, 3));
  cloth.setIndex(index);
  cloth.computeVertexNormals();
  g.add(
    new Mesh(
      cloth,
      new MeshLambertMaterial({
        color: '#f3f1ea',
        emissive: '#a29d90',
        side: DoubleSide,
      }),
    ),
  );
  const mast = mergeGeometries([
    new CylinderGeometry(0.28, 0.4, 36, 8).translate(0, 18, 0),
    new CylinderGeometry(0.14, 0.14, 25, 6).rotateX(Math.PI / 2).translate(0, 31.6, -11),
    new CylinderGeometry(0.1, 0.14, 19, 6).rotateX(Math.PI / 2 + 0.55).translate(0, 27, -8),
  ]) as BufferGeometry;
  const masts = new InstancedMesh(mast, new MeshLambertMaterial({ color: '#8f97ad' }), bays);
  const m = new Matrix4();
  for (let i = 0; i < bays; i++) {
    const a = (i / bays) * TAU;
    m.makeRotationY(a).setPosition(Math.sin(a) * 101, 0, Math.cos(a) * 101);
    masts.setMatrixAt(i, m);
  }
  g.add(masts);
  g.position.z = CENTRE_Z;
  return g;
}

/** The pavilion behind the bowler, with the sight screen in front of it, and one opposite. */
function pavilion() {
  const g = new Group();
  const wall = new MeshLambertMaterial({ color: '#e6e3da' });
  const dark = new MeshLambertMaterial({ color: '#27315f' });
  const glass = new MeshStandardMaterial({ color: '#7fb6d8', roughness: 0.15, metalness: 0.55 });
  for (const s of [-1, 1]) {
    const p = new Group();
    const box = (
      w: number,
      h: number,
      d: number,
      y: number,
      z: number,
      m: typeof wall | typeof glass,
    ) => {
      const b = new Mesh(new BoxGeometry(w, h, d), m);
      b.position.set(0, y, z);
      p.add(b);
    };
    box(34, 13, 22, 6.5, 10, wall);
    box(38, 1.1, 25, 13.4, 9.5, dark);
    box(32, 4.4, 22, 16.4, 10.5, glass);
    box(38, 1.1, 25, 19.2, 9.5, dark);
    box(32, 4.4, 22, 22.2, 11, glass);
    box(42, 1.4, 28, 25.3, 9.5, wall);
    for (let x = -14; x <= 14; x += 4) {
      const fin = new Mesh(new BoxGeometry(0.35, 10.6, 0.5), dark);
      fin.position.set(x, 19.2, -1.2);
      p.add(fin);
    }
    box(17, 9.4, 0.6, 4.9, -2.4, new MeshLambertMaterial({ color: '#10152c' }));
    p.position.set(0, 0, CENTRE_Z + s * 71);
    p.rotation.y = s === 1 ? 0 : Math.PI;
    g.add(p);
  }
  return g;
}

function lights() {
  const g = new Group();
  const steel = new MeshLambertMaterial({ color: '#8a93a8' });
  const lamp = new MeshBasicMaterial({ color: '#fffbe8' });
  for (const deg of [38, 142, 218, 322]) {
    const a = (deg * Math.PI) / 180;
    const t = new Group();
    const pole = new Mesh(new CylinderGeometry(0.7, 1.3, 58, 10), steel);
    pole.position.y = 29;
    const frame = new Mesh(new BoxGeometry(13, 8, 0.7), steel);
    frame.position.set(0, 60, 0);
    t.add(pole, frame);
    const bulbs = new InstancedMesh(new CircleGeometry(0.72, 12), lamp, 28);
    const m = new Matrix4();
    for (let i = 0; i < 28; i++) {
      m.makeRotationY(Math.PI).setPosition(
        -5.4 + (i % 7) * 1.8,
        57.4 + Math.floor(i / 7) * 1.75,
        -0.4,
      );
      bulbs.setMatrixAt(i, m);
    }
    t.add(bulbs);
    t.position.set(Math.sin(a) * 112, 0, CENTRE_Z + Math.cos(a) * 112);
    t.rotation.y = a;
    g.add(t);
  }
  return g;
}

const SHIRTS = [
  '#f6c453',
  '#f6c453',
  '#2f6fd6',
  '#2f6fd6',
  '#f2f2f2',
  '#d9483b',
  '#3fa66b',
  '#f08a3c',
  '#7a55c7',
];
const HAIR = ['#15110f', '#15110f', '#2b1c13', '#3a2a1e', '#f2b134', '#f1f3f7'];
const FACES = ['#8d5a3a', '#a9714b', '#c68f66', '#6f452c'];

/** The crowd; some have their arms up. */
function crowd(share: number) {
  const roll = dice(11);
  const chest = new CapsuleGeometry(0.23, 0.36, 2, 7).scale(1.12, 1, 0.8).translate(0, 0.42, 0);
  const arms = (up: boolean) =>
    [-1, 1].map((s) =>
      up
        ? new CylinderGeometry(0.05, 0.07, 0.5, 5).rotateZ(-0.3 * s).translate(0.33 * s, 0.98, 0)
        : new CylinderGeometry(0.07, 0.06, 0.42, 5)
            .rotateZ(0.25 * s)
            .translate(0.31 * s, 0.45, 0.06),
    );
  const bodies = [false, true].map((up) => mergeGeometries([chest, ...arms(up)]) as BufferGeometry);
  const head = new IcosahedronGeometry(0.17, 1).scale(0.9, 1.1, 0.95).translate(0, 1.02, 0);
  const hair = new SphereGeometry(0.185, 7, 4, 0, TAU, 0, Math.PI * 0.55)
    .scale(0.95, 1.08, 1)
    .rotateX(-0.45)
    .translate(0, 1.04, -0.01);
  interface Person {
    m: Matrix4;
    shirt: Color;
    face: Color;
    hair: Color;
    up: boolean;
  }
  const halves: Person[] = [];
  const pick = (from: readonly string[]) => new Color(from[Math.floor(roll() * from.length)]);
  for (const [r, y, rows, depth, rise] of TIERS) {
    for (let k = 0; k < rows; k++) {
      const radius = r + (k + 0.5) * depth;
      const n = Math.floor((TAU * radius) / 0.8);
      for (let i = 0; i < n; i++) {
        const a = ((i + (k % 2) / 2) / n) * TAU;
        // Aisles, the pavilions, and some empty seats.
        const aisle = ((a / TAU) * 30) % 1;
        if (aisle < 0.07 || Math.abs(Math.sin(a)) * radius < 21) continue;
        if (roll() > share) continue;
        const m = new Matrix4()
          .makeRotationY(a + Math.PI + (roll() - 0.5) * 0.5)
          .setPosition(Math.sin(a) * radius, y + k * rise, CENTRE_Z + Math.cos(a) * radius);
        const size = 0.88 + roll() * 0.22;
        m.multiply(new Matrix4().makeScale(size, size, size));
        halves.push({
          m,
          // Blocks of supporters in one colour, others as they like.
          shirt:
            roll() < 0.55
              ? new Color(Math.floor((a / TAU) * 30) % 2 ? '#eeb435' : '#17807f')
              : pick(SHIRTS),
          face: pick(FACES),
          hair: pick(HAIR),
          up: roll() < 0.17,
        });
      }
    }
  }
  // Everybody jumps, claps and sways in his own time: moved by the graphics card, one by one.
  const beat = { uTime: { value: 0 }, uJoy: { value: 0 } };
  const lively = () => {
    const m = new MeshLambertMaterial();
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, beat);
      s.vertexShader = `uniform float uTime, uJoy;\n${s.vertexShader}`.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 seat = instanceMatrix[3].xyz;
          float own = fract(sin(dot(seat, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          float hop = abs(sin(uTime * (5.0 + 2.5 * own) + own * 40.0));
          transformed.y += hop * uJoy * (0.25 + 0.5 * own);
          float high = max(0.0, transformed.y - 0.5);
          float sway = sin(uTime * (1.1 + own) + own * 60.0) * 0.07 + sin(uTime * 7.0 + own * 30.0) * 0.22 * uJoy;
          transformed.x += high * sway;
        }`,
      );
    };
    return m;
  };
  const group = new Group();
  const all = halves;
  const add = (shape: BufferGeometry, who: Person[], colour: 'shirt' | 'face' | 'hair') => {
    const mesh = new InstancedMesh(shape, lively(), who.length);
    for (const [i, p] of who.entries()) {
      mesh.setMatrixAt(i, p.m);
      mesh.setColorAt(i, p[colour]);
    }
    group.add(mesh);
  };
  for (const [i, shape] of bodies.entries())
    add(
      shape,
      all.filter((p) => p.up === (i === 1)),
      'shirt',
    );
  add(head, all, 'face');
  add(hair, all, 'hair');
  return { group, beat };
}

/** The two big screens: the score, or a word for a big moment. */
function screens() {
  const el = document.createElement('canvas');
  el.width = 1024;
  el.height = 384;
  const c = el.getContext('2d');
  const map = new CanvasTexture(el);
  map.colorSpace = SRGBColorSpace;
  const show = (title: string, line: string) => {
    if (!c) return;
    const g = c.createLinearGradient(0, 0, 1024, 384);
    g.addColorStop(0, '#0b1442');
    g.addColorStop(1, '#1d4c9b');
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 384);
    c.fillStyle = '#f6c453';
    c.fillRect(0, 0, 1024, 14);
    c.fillRect(0, 370, 1024, 14);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 170px Inter, system-ui, sans-serif';
    c.fillText(title, 512, line ? 150 : 200, 960);
    c.fillStyle = '#ffffff';
    c.font = '700 76px Inter, system-ui, sans-serif';
    c.fillText(line, 512, 295, 960);
    // The lamps of the screen.
    c.fillStyle = 'rgba(0,0,0,0.16)';
    for (let y = 0; y < 384; y += 6) c.fillRect(0, y, 1024, 2);
    map.needsUpdate = true;
  };
  show('ARENA', 'Auction Arena');
  const group = new Group();
  const lit = new MeshBasicMaterial({ map, toneMapped: false });
  const frame = new MeshLambertMaterial({ color: '#141a35' });
  for (const deg of [150, 210, 30, 330]) {
    const a = (deg * Math.PI) / 180;
    const s = new Group();
    const back = new Mesh(new BoxGeometry(27, 11.2, 1), frame);
    const face = new Mesh(new PlaneGeometry(25.6, 9.6), lit);
    face.position.z = 0.55;
    const legs = [-9, 9].map((x) => {
      const l = new Mesh(new BoxGeometry(1, 14, 1), frame);
      l.position.set(x, -11, -0.6);
      return l;
    });
    s.add(back, face, ...legs);
    s.position.set(Math.sin(a) * 84, 22.5, CENTRE_Z + Math.cos(a) * 84);
    s.rotation.y = a + Math.PI;
    group.add(s);
  }
  return { group, show };
}

/** The game's name painted on the grass behind the bowler, read from the batter's end, and the other way. */
function paint() {
  const t = picture(1024, 256, (c) => {
    c.clearRect(0, 0, 1024, 256);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    c.font = '900 200px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('ARENA', 512, 138);
  });
  const g = new Group();
  for (const s of [-1, 1]) {
    const m = new Mesh(
      new PlaneGeometry(13, 7).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ map: t, transparent: true, roughness: 1, depthWrite: false }),
    );
    m.position.set(s === -1 ? 9 : -9, 0.012, CENTRE_Z + s * 20);
    m.rotation.y = s === -1 ? 0 : Math.PI;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

export function buildStadium(share: number) {
  const group = new Group();
  const people = crowd(share);
  const big = screens();
  const rope = new Mesh(
    new TorusGeometry(ROPE, 0.16, 8, 128).rotateX(Math.PI / 2),
    new MeshLambertMaterial({ color: '#fff6dc' }),
  );
  rope.position.set(0, 0.12, CENTRE_Z);
  const circle = new Mesh(
    new TorusGeometry(27, 0.06, 4, 128).rotateX(Math.PI / 2).scale(1, 0.1, 1),
    new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }),
  );
  circle.position.set(0, 0.015, CENTRE_Z);
  const still = [
    sky(),
    grass(),
    pitch(),
    rope,
    circle,
    boards(),
    stands(),
    canopy(),
    pavilion(),
    lights(),
    paint(),
    big.group,
  ];
  group.add(...still, people.group);
  for (const o of still)
    o.traverse((x) => {
      x.updateMatrix();
      x.matrixAutoUpdate = false;
    });
  return { group, beat: people.beat, show: big.show };
}
