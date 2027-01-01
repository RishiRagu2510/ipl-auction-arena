// The ground (docs/adr/0087): our own stadium, made in code. Two tiers of seats with a crowd, a canopy, a
// pavilion with the sight screen, boards with the game's own name, floodlights, grass and the pitch.
import type { Surface } from '@arena/cricket-physics';
import {
  AdditiveBlending,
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
  type Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RepeatWrapping,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPavilion, PLAYERS } from './pavilion';
import { dice, picture } from './picture';

export const CENTRE_Z = 8.84;
export const ROPE = 62;
const TAU = Math.PI * 2;

function speckle(c: CanvasRenderingContext2D, w: number, h: number, n: number, colours: string[]) {
  const roll = dice(7);
  for (let i = 0; i < n; i++) {
    c.fillStyle = colours[Math.floor(roll() * colours.length)] as string;
    c.fillRect(roll() * w, roll() * h, 1 + roll() * 2, 1 + roll() * 3);
  }
}

function sky(night: boolean) {
  const t = picture(1024, 512, (c) => {
    if (night) {
      const g = c.createLinearGradient(0, 0, 0, 290);
      g.addColorStop(0, '#04060f');
      g.addColorStop(0.7, '#0c1631');
      g.addColorStop(1, '#2a3558');
      c.fillStyle = g;
      c.fillRect(0, 0, 1024, 512);
      return;
    }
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
  if (night) {
    const roll = dice(5);
    const at: number[] = [];
    for (let i = 0; i < 420; i++) {
      const [a, up] = [roll() * TAU, 0.24 + roll() * 1.1];
      at.push(
        Math.sin(a) * Math.cos(up) * 300,
        Math.sin(up) * 300,
        Math.cos(a) * Math.cos(up) * 300,
      );
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(at, 3));
    m.add(
      new Points(
        g,
        new PointsMaterial({
          color: '#dfe8ff',
          size: 1.6,
          sizeAttenuation: false,
          transparent: true,
          opacity: 0.7,
          fog: false,
        }),
      ),
    );
  }
  return m;
}

/** Metres of grass across the whole picture of the field. */
const FIELD = 148;
/** The strips of the square beside the match's own, by their middles; used ones are browner. */
const OLD_STRIPS = [
  [-10.2, 0.25],
  [-6.8, 0.6],
  [-3.4, 0.4],
  [3.4, 0.75],
  [6.8, 0.35],
  [10.2, 0.5],
] as const;

/** The whole field once: mown both ways, the square with its used strips, worn and lush places. */
function field() {
  const size = 2048;
  return picture(size, size, (c) => {
    const px = size / FIELD;
    const at = (m: number) => (m + FIELD / 2) * px;
    c.fillStyle = '#558a33';
    c.fillRect(0, 0, size, size);
    const band = 5.5 * px;
    for (let i = 0; i * band < size; i++) {
      c.fillStyle = i % 2 ? 'rgba(20,62,12,0.40)' : 'rgba(164,204,88,0.24)';
      c.fillRect(0, i * band, size, band);
      c.fillStyle = i % 2 ? 'rgba(20,62,12,0.14)' : 'rgba(164,204,88,0.10)';
      c.fillRect(i * band, 0, band, size);
    }
    const roll = dice(17);
    const blot = (x: number, y: number, r: number, colour: string, deep: number) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${colour},${deep})`);
      g.addColorStop(1, `rgba(${colour},0)`);
      c.fillStyle = g;
      c.fillRect(x - r, y - r, 2 * r, 2 * r);
    };
    for (let i = 0; i < 420; i++)
      blot(
        roll() * size,
        roll() * size,
        (1.5 + roll() * 6) * px,
        ['178,160,84', '30,74,20', '120,160,60'][i % 3] as string,
        0.05 + roll() * 0.08,
      );
    // The square, mown short, and what earlier matches left of its other pitches.
    c.fillStyle = 'rgba(166,190,92,0.24)';
    c.fillRect(at(-12.4), at(-15.5), 24.8 * px, 31 * px);
    for (const [x, worn] of OLD_STRIPS) {
      c.fillStyle = `rgba(196,172,108,${0.12 + worn * 0.36})`;
      c.fillRect(at(x - 1.52), at(-12), 3.04 * px, 24 * px);
      for (let i = 0; i < 60; i++) {
        const end = i % 2 ? 9 : -9;
        blot(
          at(x + (roll() - 0.5) * 2),
          at(end + (roll() - 0.5) * 4),
          (0.3 + roll() * 0.8) * px,
          '166,132,78',
          worn * 0.13,
        );
      }
    }
    // The bowlers' run-ups, worn thin.
    for (const s of [-1, 1])
      for (let i = 0; i < 70; i++)
        blot(
          at(0.7 * s + (roll() - 0.5) * 1.6),
          at(s * (13 + roll() ** 1.6 * 9)),
          (0.3 + roll() * 0.7) * px,
          '176,148,84',
          0.1,
        );
  });
}

/** The blades from close by: light and dark, for every three metres again. */
function blades() {
  const t = picture(512, 512, (c) => {
    c.fillStyle = '#808080';
    c.fillRect(0, 0, 512, 512);
    const roll = dice(29);
    c.lineWidth = 1.6;
    for (let i = 0; i < 15000; i++) {
      const v = Math.floor(70 + roll() * 135);
      c.strokeStyle = `rgba(${v},${v},${Math.floor(v * 0.86)},0.42)`;
      const [x, y] = [roll() * 512, roll() * 512];
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (roll() - 0.5) * 8, y - 3 - roll() * 9);
      c.stroke();
    }
  });
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  return t;
}

/** Where the roof's shadow falls by day: its ring, moved along by the low sun. */
const SHADE = { x: 35.6, z: -9, ring: 79 } as const;
function grass(night: boolean) {
  const g = new CircleGeometry(74, 96).rotateX(-Math.PI / 2);
  const material = new MeshStandardMaterial({ map: field(), roughness: 1 });
  const uBlades = { value: blades() };
  material.onBeforeCompile = (s) => {
    s.uniforms.uBlades = uBlades;
    s.fragmentShader = `uniform sampler2D uBlades;\n${s.fragmentShader}`.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      {
        // Two sizes of the same blades, so that no pattern shows.
        float near = texture2D(uBlades, vMapUv * 49.0).g;
        float far = texture2D(uBlades, vMapUv.yx * 9.3 + 0.37).g;
        diffuseColor.rgb *= 0.28 + 1.1 * near + 0.66 * far;
${
  night
    ? ''
    : `        vec2 there = (vMapUv - 0.5) * vec2(${FIELD}.0, -${FIELD}.0) - vec2(${SHADE.x.toFixed(1)}, ${SHADE.z.toFixed(1)});
        diffuseColor.rgb *= 1.0 - 0.46 * smoothstep(${SHADE.ring}.0 - 0.9, ${SHADE.ring}.0 + 0.9, length(there) + 1.3 * abs(sin(atan(there.y, there.x) * 15.0)));`
}
      }`,
    );
  };
  const m = new Mesh(g, material);
  m.position.set(0, 0, CENTRE_Z);
  m.receiveShadow = true;
  return m;
}

const PITCH = { width: 3.3, from: -3.2, to: 21.6 };
/** What each pitch looks like: its clay, how much grass is left on it, its cracks and its dust. */
const CLAY: Record<
  Surface,
  { clay: string; grass: number; cracks: number; deep: number; dust: number; worn: number }
> = {
  NORMAL: { clay: '#cdb07c', grass: 0.09, cracks: 210, deep: 0.34, dust: 0, worn: 1 },
  FLAT: { clay: '#dcc698', grass: 0.03, cracks: 50, deep: 0.18, dust: 0, worn: 0.5 },
  GREEN: { clay: '#a9aa68', grass: 0.34, cracks: 40, deep: 0.16, dust: 0, worn: 0.6 },
  DRY: { clay: '#c29a63', grass: 0, cracks: 620, deep: 0.62, dust: 0.3, worn: 1.5 },
};
/** The clay: rolled flat and dry, with its cracks, the marks of boots and balls, and the lines. */
function pitch(surface: Surface) {
  const look = CLAY[surface];
  const h = PITCH.to - PITCH.from;
  const [W, H] = [512, 2048];
  const at = (z: number) => ((z - PITCH.from) / h) * H;
  const px = W / PITCH.width;
  const pz = H / h;
  /** Cracks wander across and along, and branch. */
  const cracks = (c: CanvasRenderingContext2D, colour: string, wide: number) => {
    const roll = dice(41);
    c.strokeStyle = colour;
    c.lineCap = 'round';
    for (let i = 0; i < look.cracks; i++) {
      let [x, y] = [roll() * W, roll() * H];
      let way = roll() < 0.5 ? roll() * 0.7 : Math.PI / 2 + (roll() - 0.5) * 0.7;
      const first = way;
      c.lineWidth = wide * (0.3 + roll() * 0.7);
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 4 + roll() * 9; k++) {
        way += (roll() - 0.5) * 0.9 - (way - first) * 0.4;
        x += Math.cos(way) * 7;
        y += Math.sin(way) * 7;
        c.lineTo(x, y);
      }
      c.stroke();
    }
  };
  /** Where boots have broken the surface: beside the stumps at both ends, and the batters' guard. */
  const boots = (paint: (x: number, y: number, r: number, i: number) => void) => {
    const roll = dice(3);
    for (let i = 0; i < 170; i++) {
      const [z, spread, x] = (
        [
          [1.55, 1.5, -0.62],
          [16.2, 1.5, 0.62],
          [17.7, 1.1, -0.35],
          [0.1, 1.1, 0.35],
        ] as const
      )[i % 4] as readonly [number, number, number];
      paint(
        W / 2 + (x + (roll() - 0.5) * 0.9) * px,
        at(z + (roll() - 0.5) * spread),
        3 + roll() * 15,
        i,
      );
    }
  };
  const t = picture(W, H, (c) => {
    c.fillStyle = look.clay;
    c.fillRect(0, 0, W, H);
    const roll = dice(23);
    const blot = (x: number, y: number, rx: number, ry: number, colour: string, deep: number) => {
      c.save();
      c.translate(x, y);
      c.scale(1, ry / rx);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, `rgba(${colour},${deep})`);
      g.addColorStop(1, `rgba(${colour},0)`);
      c.fillStyle = g;
      c.fillRect(-rx, -rx, 2 * rx, 2 * rx);
      c.restore();
    };
    // Dry and damp patches, dead grass left in it, more of it in the middle.
    for (let i = 0; i < 190; i++)
      blot(
        roll() * W,
        roll() * H,
        30 + roll() * 110,
        50 + roll() * 190,
        ['232,210,158', '158,122,72', '172,164,92'][i % 3] as string,
        0.05 + roll() * 0.11,
      );
    for (let i = 0; i < 80; i++)
      blot(
        roll() * W,
        at(4 + roll() * 9.5),
        30 + roll() * 60,
        60 + roll() * 90,
        '142,152,78',
        0.09,
      );
    // What is left of the grass, and the dust.
    for (let i = 0; i < 260 * Math.min(1, look.grass * 6); i++)
      blot(
        roll() * W,
        roll() * H,
        14 + roll() * 60,
        24 + roll() * 110,
        i % 3 ? '92,132,48' : '66,108,36',
        look.grass,
      );
    for (let i = 0; i < 130 * Math.min(1, look.dust * 4); i++)
      blot(
        W / 2 + (roll() + roll() - 1) * W * 0.4,
        at(i % 2 ? 11 + roll() * 6 : 1 + roll() * 5),
        16 + roll() * 46,
        24 + roll() * 70,
        i % 3 ? '236,206,156' : '126,82,42',
        look.dust,
      );
    // The roller went up and down.
    for (let i = 0; i < 70; i++) {
      c.fillStyle = i % 2 ? 'rgba(255,244,212,0.045)' : 'rgba(96,66,30,0.04)';
      c.fillRect(roll() * W, 0, 2 + roll() * 26, H);
    }
    speckle(c, W, H, 34000, [
      'rgba(104,70,32,0.17)',
      'rgba(255,240,200,0.2)',
      'rgba(140,140,70,0.13)',
      'rgba(150,108,58,0.17)',
    ]);
    cracks(c, `rgba(84,54,26,${look.deep})`, surface === 'DRY' ? 1.7 : 1.2);
    if (surface === 'GREEN')
      speckle(c, W, H, 26000, ['rgba(70,116,36,0.3)', 'rgba(120,150,62,0.26)']);
    boots((x, y, r, i) => {
      blot(x, y, r * 2.4, r * 3, '116,78,40', 0.2 * look.worn);
      if (i % 3 === 0) blot(x, y, r * 0.5, r, '70,44,20', 0.3);
    });
    // The ball's own marks, on a length.
    for (let i = 0; i < 46; i++) {
      const [x, y] = [
        W / 2 + (roll() - 0.5) * 1.5 * px,
        at(i % 4 ? 11 + roll() * 4 : 4 + roll() * 4),
      ];
      blot(x, y, 4 + roll() * 3, 7 + roll() * 6, i % 5 ? '104,70,36' : '150,44,34', 0.3);
    }
    // Grass creeps in at the edges.
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 12000; i++) {
      const across = roll() < 0.8;
      const deep = roll() ** 3 * 34;
      const [x, y] = across
        ? [roll() < 0.5 ? deep : W - deep, roll() * H]
        : [roll() * W, roll() < 0.5 ? deep * 1.8 : H - deep * 1.8];
      c.fillRect(x - 1.5, y - 4, 3, 9);
    }
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = 'rgba(252,252,248,0.95)';
    for (const [stumps, toBowler] of [
      [18.9, -1],
      [-1.22, 1],
    ] as const) {
      const pop = stumps + 1.22 * toBowler;
      c.fillRect(0, at(pop) - 4, W, 8);
      c.fillRect(W / 2 - 1.32 * px, at(stumps) - 3.5, 2.64 * px, 7);
      for (const s of [-1, 1]) {
        const x = W / 2 + s * 1.32 * px - 4;
        const [a, b] = [at(pop), at(stumps - 1.2 * toBowler)];
        c.fillRect(x, Math.min(a, b), 8, Math.abs(b - a));
      }
      // Boots have scuffed the paint, most where the bowlers land.
      for (let i = 0; i < 260; i++) {
        const x = W / 2 + (roll() + roll() - 1) * 1.1 * px;
        c.fillStyle = `rgba(196,164,112,${0.25 + roll() * 0.5})`;
        c.fillRect(x, at(pop) - 5 + roll() * 9, 2 + roll() * 6, 1 + roll() * 2);
        c.fillStyle = 'rgba(252,252,248,0.95)';
      }
    }
  });
  const rough = picture(W, H, (c) => {
    c.fillStyle = '#8c8c8c';
    c.fillRect(0, 0, W, H);
    speckle(c, W, H, 30000, ['rgba(60,60,60,0.3)', 'rgba(215,215,215,0.28)']);
    cracks(c, 'rgba(10,10,10,0.8)', 2.2);
    boots((x, y, r) => {
      c.fillStyle = 'rgba(40,40,40,0.4)';
      c.beginPath();
      c.ellipse(x, y, r * 0.5, (r * 0.9 * pz) / px + 2, 0, 0, TAU);
      c.fill();
    });
  });
  const g = new PlaneGeometry(PITCH.width, h).rotateX(-Math.PI / 2);
  const m = new Mesh(
    g,
    new MeshStandardMaterial({
      map: t,
      bumpMap: rough,
      bumpScale: surface === 'DRY' ? 3 : surface === 'FLAT' ? 0.8 : 1.6,
      roughness: 0.9,
      transparent: true,
      depthWrite: false,
    }),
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

/** Blocks of seats round the ground, stairs between them. */
const BLOCKS = 30;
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
  const navy = new MeshLambertMaterial({ color: '#1a2455', side: DoubleSide });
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
      i ? navy : concrete,
    );
  }
  // The front of the upper tier: a band of light with the game's name.
  const band = picture(1024, 64, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, '#1b2a78');
    g.addColorStop(1, '#0c1440');
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 64);
    c.fillStyle = '#f6c453';
    c.fillRect(0, 0, 1024, 5);
    c.fillRect(0, 59, 1024, 5);
    c.font = '800 34px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('AUCTION ARENA', 256, 34);
    c.fillStyle = '#ffffff';
    for (let i = 0; i < 7; i++) {
      c.beginPath();
      c.moveTo(620 + i * 46, 16);
      c.lineTo(640 + i * 46, 32);
      c.lineTo(620 + i * 46, 48);
      c.lineTo(630 + i * 46, 32);
      c.fill();
    }
  });
  band.wrapS = RepeatWrapping;
  band.repeat.set(-14, 1);
  const front = new Mesh(
    new CylinderGeometry(85.6, 85.6, 2.3, 96, 1, true),
    new MeshBasicMaterial({ map: band, side: BackSide }),
  );
  front.position.set(0, 12.95, CENTRE_Z);
  front.name = 'lit';
  g.add(front);
  // Stairs up between the blocks, and the ways in under them.
  const stair = picture(32, 128, (c) => {
    for (let i = 0; i < 16; i++) {
      c.fillStyle = i % 2 ? '#8d93a5' : '#d3d6de';
      c.fillRect(0, i * 8, 32, 8);
    }
    c.fillStyle = '#e9c04a';
    c.fillRect(0, 0, 3, 128);
    c.fillRect(29, 0, 3, 128);
  });
  const m = new Matrix4();
  for (const [r, y, rows, depth, rise] of TIERS) {
    const [out, up] = [rows * depth, rows * rise];
    const stairs = new InstancedMesh(
      new PlaneGeometry(1.15, Math.hypot(out, up))
        .rotateX(-Math.PI / 2 - Math.atan2(up, out))
        .translate(0, y + up / 2 + 0.34, r + out / 2),
      new MeshLambertMaterial({ map: stair, side: DoubleSide }),
      BLOCKS,
    );
    const doors = new InstancedMesh(
      new BoxGeometry(2.5, 2.3, 2.2).translate(0, y + up * 0.42 + 1.5, r + out * 0.42),
      new MeshLambertMaterial({ color: '#0b0f22' }),
      BLOCKS / 2,
    );
    const frames = new InstancedMesh(
      new BoxGeometry(3.1, 2.75, 2).translate(0, y + up * 0.42 + 1.5, r + out * 0.42 + 0.35),
      new MeshLambertMaterial({ color: '#c4c8d3' }),
      BLOCKS / 2,
    );
    for (let i = 0; i < BLOCKS; i++) {
      m.makeRotationY(((i + 0.035) / BLOCKS) * TAU);
      stairs.setMatrixAt(i, m);
      if (i % 2) continue;
      doors.setMatrixAt(i / 2, m);
      frames.setMatrixAt(i / 2, m);
    }
    for (const x of [stairs, doors, frames]) {
      x.position.z = CENTRE_Z;
      x.frustumCulled = false;
      g.add(x);
    }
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
function pavilion(night: boolean) {
  const g = new Group();
  const wall = new MeshLambertMaterial({ color: '#e6e3da' });
  const dark = new MeshLambertMaterial({ color: '#27315f' });
  // Somebody is in at night: rooms, lamps and people at the windows.
  const rooms = picture(1024, 128, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#fff0c8');
    g.addColorStop(0.35, '#d9a25c');
    g.addColorStop(1, '#5a3a22');
    c.fillStyle = g;
    c.fillRect(0, 0, 1024, 128);
    const roll = dice(61);
    for (let i = 0; i < 16; i++) {
      c.fillStyle = `rgba(10,14,34,${roll() * 0.5})`;
      c.fillRect(i * 64, 0, 64, 128);
    }
    for (let i = 0; i < 46; i++) {
      const [x, tall] = [roll() * 1024, 52 + roll() * 16];
      c.fillStyle = `rgba(22,18,30,${0.55 + roll() * 0.4})`;
      c.beginPath();
      c.arc(x, 128 - tall, 7, 0, TAU);
      c.roundRect(x - 11, 136 - tall, 22, tall, 8);
      c.fill();
    }
  });
  const glass = new MeshStandardMaterial(
    night
      ? {
          color: '#2a3550',
          roughness: 0.2,
          emissive: '#ffffff',
          emissiveMap: rooms,
          emissiveIntensity: 1.3,
        }
      : { color: '#7fb6d8', roughness: 0.15, metalness: 0.55 },
  );
  const facade = picture(1024, 350, (c) => {
    c.fillStyle = '#e4e2da';
    c.fillRect(0, 0, 1024, 350);
    const roll = dice(97);
    for (let x = 0; x < 1024; x += 64)
      for (let y = 0; y < 350; y += 58) {
        c.fillStyle = `rgba(90,96,120,${0.03 + roll() * 0.07})`;
        c.fillRect(x + 1, y + 1, 62, 56);
        c.fillStyle = 'rgba(40,46,70,0.28)';
        c.fillRect(x, y, 64, 1.5);
        c.fillRect(x, y, 1.5, 58);
      }
    c.fillStyle = '#18225a';
    c.fillRect(0, 0, 1024, 58);
    c.fillStyle = '#f6c453';
    c.fillRect(0, 58, 1024, 5);
    c.font = '900 40px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('AUCTION ARENA', 512, 31);
    for (const left of [28, 796])
      for (const y of [92, 196]) {
        const g = c.createLinearGradient(0, y, 0, y + 78);
        g.addColorStop(0, night ? '#ffe2ab' : '#27364f');
        g.addColorStop(1, night ? '#7b5230' : '#5f7f9a');
        c.fillStyle = g;
        c.fillRect(left, y, 200, 78);
        for (let i = 0; i < 9; i++) {
          c.fillStyle = ['#d9483b', '#f6c453', '#f2f2f2', '#2f6fd6'][
            Math.floor(roll() * 4)
          ] as string;
          c.fillRect(left + 8 + i * 21, y + 46, 15, 32);
          c.fillStyle = '#8d5a3a';
          c.beginPath();
          c.arc(left + 15.5 + i * 21, y + 39, 6, 0, TAU);
          c.fill();
        }
        c.fillStyle = '#18225a';
        c.fillRect(left - 4, y + 70, 208, 12);
      }
  });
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
    // Panels, a gallery either side of the sight screen, and the name over it.
    const skin = new Mesh(
      new PlaneGeometry(34, 11.6).rotateY(Math.PI),
      new MeshLambertMaterial({ map: facade }),
    );
    skin.position.set(0, 7.15, -1.02);
    p.add(skin);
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

function lights(night: boolean) {
  const g = new Group();
  const steel = new MeshLambertMaterial({ color: '#8a93a8' });
  const lamp = new MeshBasicMaterial({ color: '#fffbe8', toneMapped: !night });
  // At night a glow round each, always towards the eye.
  const glow = picture(128, 128, (c) => {
    const r = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(235,242,255,0.85)');
    r.addColorStop(0.25, 'rgba(210,225,255,0.3)');
    r.addColorStop(1, 'rgba(200,220,255,0)');
    c.fillStyle = r;
    c.fillRect(0, 0, 128, 128);
  });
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
    if (night) {
      const halo = new Sprite(
        new SpriteMaterial({
          map: glow,
          depthWrite: false,
          fog: false,
          blending: AdditiveBlending,
        }),
      );
      halo.position.set(0, 60, -1.5);
      halo.scale.setScalar(44);
      t.add(halo);
    }
    t.position.set(Math.sin(a) * 112, 0, CENTRE_Z + Math.cos(a) * 112);
    t.rotation.y = a;
    g.add(t);
  }
  return g;
}

/** Under the edge of the roof: a ring of lamps all the way round. */
function roofLights(night: boolean) {
  const g = new Group();
  const n = 120;
  const lamps = new InstancedMesh(
    new BoxGeometry(2.2, 0.35, 0.5),
    new MeshBasicMaterial({ color: night ? '#ffffff' : '#dfe3ea', toneMapped: !night }),
    n,
  );
  const m = new Matrix4();
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU;
    m.makeRotationY(a).setPosition(Math.sin(a) * 80.5, 32.4, Math.cos(a) * 80.5);
    lamps.setMatrixAt(i, m);
  }
  g.add(lamps);
  if (night) {
    // What they throw on the air around them.
    const glow = new Mesh(
      new CylinderGeometry(80.4, 80.4, 5, 96, 1, true),
      new MeshBasicMaterial({
        map: picture(4, 128, (c) => {
          const k = c.createLinearGradient(0, 0, 0, 128);
          k.addColorStop(0, 'rgba(190,212,255,0)');
          k.addColorStop(0.5, 'rgba(200,220,255,0.5)');
          k.addColorStop(1, 'rgba(190,212,255,0)');
          c.fillStyle = k;
          c.fillRect(0, 0, 4, 128);
        }),
        side: BackSide,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      }),
    );
    glow.position.y = 32.4;
    g.add(glow);
  }
  g.position.z = CENTRE_Z;
  return g;
}

/** The boundary: a ring of cushions, three-sided, in the game's colours. */
function cushions() {
  const n = 116;
  const long = (TAU * ROPE) / n - 0.08;
  const shape = new CylinderGeometry(0.36, 0.36, long, 3, 1)
    .rotateY(Math.PI)
    .rotateZ(Math.PI / 2)
    .rotateX(Math.PI / 2)
    .translate(0, 0.18, 0);
  const mesh = new InstancedMesh(shape, new MeshLambertMaterial(), n);
  const m = new Matrix4();
  const colours = ['#f4f4f0', '#f4f4f0', '#1c2c80', '#f0b93a'].map((c) => new Color(c));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    m.makeRotationY(a).setPosition(Math.sin(a) * ROPE, 0, CENTRE_Z + Math.cos(a) * ROPE);
    // Open before the pavilion's steps.
    const beside = Math.atan2(Math.sin(a - PLAYERS.angle), Math.cos(a - PLAYERS.angle)) * ROPE;
    if (Math.abs(beside) < 3) m.scale(new Vector3(0, 0, 0));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, colours[i % 4] as Color);
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** The thirty-yard ring: white discs on the grass. */
function discs() {
  const n = 56;
  const mesh = new InstancedMesh(
    new CircleGeometry(0.2, 14).rotateX(-Math.PI / 2),
    new MeshLambertMaterial({ color: '#ffffff', emissive: '#555555' }),
    n,
  );
  const m = new Matrix4();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    m.makeTranslation(Math.sin(a) * 27, 0.018, CENTRE_Z + Math.cos(a) * 27);
    mesh.setMatrixAt(i, m);
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** What stands round a ground on television: cameras with their men, photographers, the roller and the covers. */
function around() {
  const g = new Group();
  const at = (deg: number, far: number, o: Object3D) => {
    const a = (deg * Math.PI) / 180;
    o.position.set(Math.sin(a) * far, 0, CENTRE_Z + Math.cos(a) * far);
    o.rotation.y = a + Math.PI;
    g.add(o);
  };
  const black = new MeshLambertMaterial({ color: '#1a1d27' });
  const grey = new MeshLambertMaterial({ color: '#7d8595' });
  const vest = new MeshLambertMaterial({ color: '#f08a3c' });
  const skin = new MeshLambertMaterial({ color: '#8d5a3a' });
  const person = (seated: boolean, m: MeshLambertMaterial) => {
    const p = new Group();
    const up = seated ? -0.42 : 0;
    p.add(
      new Mesh(new CapsuleGeometry(0.2, 0.42, 4, 10).translate(0, 1.18 + up, 0), m),
      new Mesh(
        new SphereGeometry(0.115, 14, 10).scale(0.9, 1.12, 1).translate(0, 1.66 + up, 0),
        skin,
      ),
      new Mesh(
        mergeGeometries(
          seated
            ? [-0.1, 0.1].map((x) =>
                new CapsuleGeometry(0.08, 0.36, 3, 8).rotateX(Math.PI / 2).translate(x, 0.5, 0.2),
              )
            : [-0.1, 0.1].map((x) => new CapsuleGeometry(0.08, 0.66, 3, 8).translate(x, 0.44, 0)),
        ),
        black,
      ),
      new Mesh(
        mergeGeometries(
          [-1, 1].map((s) =>
            new CapsuleGeometry(0.055, 0.34, 3, 8).rotateX(1.15).translate(0.2 * s, 1.3 + up, 0.2),
          ),
        ),
        m,
      ),
    );
    return p;
  };
  // Big cameras on their stands.
  for (const deg of [24, 156, 204, 336, 62]) {
    const c = new Group();
    c.add(
      new Mesh(
        mergeGeometries([
          new BoxGeometry(0.34, 0.36, 0.62).translate(0, 1.5, 0.42),
          new CylinderGeometry(0.13, 0.16, 0.52, 16).rotateX(Math.PI / 2).translate(0, 1.5, 0.98),
          new CylinderGeometry(0.06, 0.06, 1.3, 10).translate(0, 0.66, 0.42),
          ...[0, 1, 2].map((i) =>
            new CylinderGeometry(0.025, 0.025, 0.95, 6)
              .rotateX(0.62)
              .translate(0, 0.38, 0.27)
              .rotateY((i * TAU) / 3)
              .translate(0, 0, 0.42),
          ),
        ]),
        black,
      ),
      person(false, vest).translateZ(-0.2),
    );
    at(deg, 64.3, c);
  }
  // Photographers on low stools behind the rope.
  for (const deg of [41, 43.5, 46, 131, 134, 227, 229.5, 311, 314, 317]) {
    const p = person(true, deg % 2 > 1 ? grey : vest);
    p.add(
      new Mesh(
        mergeGeometries([
          new BoxGeometry(0.2, 0.14, 0.12).translate(0, 1.14, 0.42),
          new CylinderGeometry(0.06, 0.05, 0.42, 12).rotateX(Math.PI / 2).translate(0, 1.14, 0.66),
          new BoxGeometry(0.34, 0.36, 0.3).translate(0, 0.2, -0.02),
        ]),
        black,
      ),
    );
    at(deg, 64, p);
  }
  // The roller and the covers, out of the way.
  const roller = new Group();
  roller.add(
    new Mesh(
      mergeGeometries([
        new CylinderGeometry(0.62, 0.62, 1.7, 30).rotateZ(Math.PI / 2).translate(0, 0.62, 0.9),
        new CylinderGeometry(0.62, 0.62, 1.7, 30).rotateZ(Math.PI / 2).translate(0, 0.62, -0.9),
      ]),
      new MeshStandardMaterial({ color: '#a9b0bd', roughness: 0.4, metalness: 0.6 }),
    ),
    new Mesh(
      mergeGeometries([
        new BoxGeometry(1.35, 0.5, 1.5).translate(0, 1.42, 0),
        new BoxGeometry(1.5, 0.08, 1.9).translate(0, 2.7, 0),
        ...[-0.62, 0.62].flatMap((x) =>
          [-0.8, 0.8].map((z) => new BoxGeometry(0.06, 1.2, 0.06).translate(x, 2.1, z)),
        ),
      ]),
      new MeshLambertMaterial({ color: '#2f8a4c' }),
    ),
  );
  at(118, 64.4, roller);
  const covers = new Mesh(
    new CylinderGeometry(0.42, 0.42, 7, 20).rotateZ(Math.PI / 2).translate(0, 0.44, 0),
    new MeshLambertMaterial({ color: '#dfe5ee' }),
  );
  at(242, 64.3, covers);
  return g;
}

type Beat = { uTime: { value: number }; uJoy: { value: number } };

/** Flags on the masts, in the wind. */
function flags(beat: Beat, night: boolean) {
  const mesh = new InstancedMesh(
    new PlaneGeometry(4.2, 2.3, 10, 2).translate(2.1, 38.4, 0),
    new MeshBasicMaterial({ side: DoubleSide }),
    BLOCKS,
  );
  (mesh.material as MeshBasicMaterial).onBeforeCompile = (s) => {
    s.uniforms.uTime = beat.uTime;
    s.vertexShader = `uniform float uTime;\n${s.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      transformed.z += sin(position.x * 1.7 - uTime * 5.0 + instanceMatrix[3].x) * 0.1 * position.x;
      transformed.y += sin(position.x * 1.1 - uTime * 3.0 + instanceMatrix[3].z) * 0.05 * position.x;`,
    );
  };
  const m = new Matrix4();
  for (let i = 0; i < BLOCKS; i++) {
    const a = (i / BLOCKS) * TAU;
    // One wind for all of them.
    m.makeRotationY(0.6).setPosition(Math.sin(a) * 101, 0, CENTRE_Z + Math.cos(a) * 101);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(
      i,
      new Color(['#f0b93a', '#2443b8', '#f4f4f0'][i % 3]).multiplyScalar(night ? 0.55 : 0.95),
    );
  }
  mesh.frustumCulled = false;
  return mesh;
}

/** At night: telephones in the crowd, held up, and flashes; more of them when there is something to see. */
function phones(beat: Beat) {
  const roll = dice(47);
  const [at, own]: [number[], number[]] = [[], []];
  for (let i = 0; i < 420; i++) {
    const [r, y, rows, depth, rise] = TIERS[i % 2] as (typeof TIERS)[number];
    const k = Math.floor(roll() * rows);
    const [a, radius] = [roll() * TAU, r + (k + 0.4) * depth];
    if (Math.abs(Math.sin(a)) * radius < 21) continue;
    at.push(Math.sin(a) * radius, y + k * rise + 1.5, CENTRE_Z + Math.cos(a) * radius);
    own.push(roll());
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(at, 3));
  g.setAttribute('own', new Float32BufferAttribute(own, 1));
  const points = new Points(
    g,
    new ShaderMaterial({
      uniforms: beat,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `uniform float uTime, uJoy; attribute float own; varying float vOn;
        void main() {
          float flash = pow(max(0.0, sin(uTime * (0.7 + own * 1.6) + own * 90.0)), 60.0 - 40.0 * min(1.0, uJoy));
          vOn = 0.16 + flash;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * p;
          gl_PointSize = (170.0 + 330.0 * flash) / -p.z;
        }`,
      fragmentShader: `varying float vOn;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(0.88, 0.94, 1.0, vOn * smoothstep(1.0, 0.1, d));
        }`,
    }),
  );
  points.frustumCulled = false;
  return points;
}

/** At night the boards light the grass before them. */
function boardGlow() {
  const m = new Mesh(
    new RingGeometry(58, 66, 96, 1).rotateX(-Math.PI / 2),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `varying float vR;
        void main() { vR = length(position.xz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying float vR;
        void main() { float k = smoothstep(58.0, 66.0, vR); gl_FragColor = vec4(0.95, 0.8, 0.45, 0.2 * k * k); }`,
    }),
  );
  m.position.set(0, 0.02, CENTRE_Z);
  return m;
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
        const aisle = ((a / TAU) * BLOCKS) % 1;
        // The players' pavilion stands before the lower tier.
        const beside =
          Math.atan2(Math.sin(a - PLAYERS.angle), Math.cos(a - PLAYERS.angle)) * radius;
        if (radius < 84 && Math.abs(beside) < PLAYERS.wide + 1.5) continue;
        if (aisle < 0.07 || Math.abs(Math.sin(a)) * radius < 21) continue;
        // Nobody sits in a way in.
        const block = Math.floor((a / TAU) * BLOCKS + 0.5);
        const off = Math.abs(a - ((block + 0.035) / BLOCKS) * TAU) * radius;
        if (block % 2 === 0 && off < 1.9 && Math.abs(k + 0.5 - rows * 0.42) < 1.9) continue;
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
              ? new Color(Math.floor((a / TAU) * BLOCKS) % 2 ? '#eeb435' : '#17807f')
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

export function buildStadium(
  share: number,
  night = false,
  surface: Surface = 'NORMAL',
  colours: readonly [string, string] = ['#2443b8', '#f6c453'],
) {
  const group = new Group();
  const people = crowd(share);
  const big = screens();
  // The towers shine on the grass: at night the stands lie in the dark, the boards and screens do not.
  const dim = <T extends Object3D>(o: T, by: number): T => {
    if (!night) return o;
    const done = new Set<unknown>();
    o.traverse((x) => {
      // Its own light.
      if (x.name === 'lit') return;
      for (const m of [(x as Mesh).material].flat()) {
        if (!m || done.has(m)) continue;
        done.add(m);
        (m as MeshLambertMaterial).color?.multiplyScalar(by);
        (m as MeshLambertMaterial).emissive?.multiplyScalar(by);
      }
    });
    return o;
  };
  dim(people.group, 0.62);
  const still = [
    sky(night),
    dim(grass(night), 0.8),
    pitch(surface),
    dim(around(), 0.75),
    dim(buildPavilion(night, colours), 0.8),
    dim(cushions(), 0.9),
    discs(),
    boards(),
    dim(stands(), 0.56),
    dim(canopy(), 0.3),
    dim(pavilion(night), 0.5),
    lights(night),
    roofLights(night),
    flags(people.beat, night),
    ...(night ? [phones(people.beat), boardGlow()] : []),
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
