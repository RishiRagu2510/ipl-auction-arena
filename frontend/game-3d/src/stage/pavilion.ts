// The players' pavilion beside the ground (docs/adr/0106): a terrace with steps down to the grass, two rows of
// chairs, a glass front and a balcony. Ours, made in code. Its own ground: x across, z out to the middle.
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type Frame, place } from './clip';
import { type Bat, DECK } from './moves';
import { dice, picture } from './picture';

/** Which way it is from the middle of the ground, and how far its front. */
export const PLAYERS = {
  angle: -Math.PI / 2,
  far: 65,
  /** Half its width. */
  wide: 13,
  seats: [
    { x: -2.6, z: -1.1 },
    { x: 2.7, z: -1.1 },
    { x: -3.55, z: -1.1 },
    { x: 3.65, z: -1.1 },
    { x: -4.5, z: -1.1 },
    { x: 4.6, z: -1.1 },
    { x: 5.55, z: -1.1 },
  ],
} as const;
const MIDDLE_Z = 8.84;
const HOME = new Vector3(
  Math.sin(PLAYERS.angle) * PLAYERS.far,
  0,
  MIDDLE_Z + Math.cos(PLAYERS.angle) * PLAYERS.far,
);
const YAW = PLAYERS.angle + Math.PI;

export function fromPavilion(g: Object3D) {
  g.position.copy(HOME);
  g.rotation.y = YAW;
}
const UP = new Vector3(0, 1, 0);
export const pavilionAt = (x: number, y: number, z: number): [number, number, number] =>
  new Vector3(x, y, z).applyAxisAngle(UP, YAW).add(HOME).toArray();
/** A movement on the pavilion's ground, put on the match's own. */
export function toGround(f: Frame, bat?: Bat) {
  place(f, HOME.x, 0, HOME.z, YAW);
  if (!bat) return;
  bat.grip.applyAxisAngle(UP, YAW).add(HOME);
  bat.dir.applyAxisAngle(UP, YAW);
}

export function buildPavilion(night: boolean, colours: readonly [string, string]) {
  const g = new Group();
  const [shirt, trim] = colours;
  const { wide } = PLAYERS;
  const stone = new MeshLambertMaterial({ color: '#cfd2da' });
  const dark = new MeshLambertMaterial({ color: '#1b2450' });
  const white = new MeshLambertMaterial({ color: '#f0efe9' });
  const steel = new MeshStandardMaterial({ color: '#c9ced8', roughness: 0.3, metalness: 0.8 });
  const add = (
    geometry: BoxGeometry | PlaneGeometry,
    m: Mesh['material'],
    at: readonly number[],
  ) => {
    const x = new Mesh(geometry, m);
    x.position.set(at[0] ?? 0, at[1] ?? 0, at[2] ?? 0);
    g.add(x);
    return x;
  };
  const top = DECK.high;
  // The terrace, and steps in the middle of it.
  add(new BoxGeometry(2 * wide, top, 4.6), stone, [0, top / 2, DECK.from - 2.3]);
  const planks = picture(256, 256, (c) => {
    const roll = dice(71);
    for (let i = 0; i < 16; i++) {
      const v = 120 + roll() * 34;
      c.fillStyle = `rgb(${v + 22},${v},${v - 26})`;
      c.fillRect(0, i * 16, 256, 15);
      c.fillStyle = 'rgba(40,24,12,0.5)';
      c.fillRect(0, i * 16 + 15, 256, 1);
    }
  });
  add(
    new PlaneGeometry(2 * wide, 4.6).rotateX(-Math.PI / 2),
    new MeshLambertMaterial({ map: planks }),
    [0, top + 0.004, DECK.from - 2.3],
  );
  const n = 9;
  const run = (DECK.foot - DECK.from) / n;
  const steps = mergeGeometries(
    Array.from({ length: n }, (_, i) => {
      const h = top * (1 - (i + 0.5) / n);
      return new BoxGeometry(3.6, h, run).translate(0, h / 2, DECK.from + (i + 0.5) * run);
    }),
  );
  g.add(new Mesh(steps, stone));
  const edges = mergeGeometries(
    Array.from({ length: n }, (_, i) =>
      new BoxGeometry(3.6, 0.02, 0.04).translate(
        0,
        top * (1 - (i + 0.5) / n) + 0.008,
        DECK.from + (i + 1) * run - 0.02,
      ),
    ),
  );
  g.add(new Mesh(edges, new MeshLambertMaterial({ color: '#f0b93a' })));
  // The wall before the terrace, in the team's colour, and a rail on it.
  const banner = picture(1024, 128, (c) => {
    c.fillStyle = shirt;
    c.fillRect(0, 0, 1024, 128);
    c.fillStyle = trim;
    c.fillRect(0, 0, 1024, 10);
    c.fillRect(0, 118, 1024, 10);
    c.font = '900 66px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('AUCTION ARENA', 512, 66);
  });
  const rails: (BoxGeometry | CylinderGeometry)[] = [];
  for (const s of [-1, 1]) {
    const long = wide - 1.9;
    const mid = s * (1.9 + long / 2);
    add(new PlaneGeometry(long, top), new MeshLambertMaterial({ map: banner }), [
      mid,
      top / 2,
      DECK.from + 0.01,
    ]);
    for (const y of [0.45, 0.9])
      rails.push(
        new CylinderGeometry(0.025, 0.025, long, 8)
          .rotateZ(Math.PI / 2)
          .translate(mid, top + y, DECK.from - 0.08),
      );
    for (let i = 0; i <= 8; i++)
      rails.push(
        new CylinderGeometry(0.02, 0.02, 0.9, 8).translate(
          s * (1.9 + (i / 8) * long),
          top + 0.45,
          DECK.from - 0.08,
        ),
      );
    // And down beside the steps.
    const slope = Math.atan2(top, DECK.foot - DECK.from);
    const down = Math.hypot(top, DECK.foot - DECK.from);
    rails.push(
      new CylinderGeometry(0.028, 0.028, down, 8)
        .rotateX(Math.PI / 2 + slope)
        .translate(s * 1.82, top / 2 + 0.9, (DECK.from + DECK.foot) / 2),
    );
    for (const k of [0, 0.5, 1])
      rails.push(
        new CylinderGeometry(0.022, 0.022, 0.92, 8).translate(
          s * 1.82,
          top * (1 - k) + 0.46,
          DECK.from + k * (DECK.foot - DECK.from),
        ),
      );
  }
  g.add(new Mesh(mergeGeometries(rails), steel));

  // The house: rooms behind glass, the door in the middle, a balcony over it and the roof.
  const front = DECK.from - 4.6;
  add(new BoxGeometry(2 * wide, 11, 12), white, [0, 5.5 + 0.2, front - 6.05]);
  const rooms = (seed: number, y: number) =>
    picture(1024, 160, (c) => {
      const k = c.createLinearGradient(0, 0, 0, 160);
      k.addColorStop(0, night ? '#fff1cf' : '#8fa9bd');
      k.addColorStop(1, night ? '#8a5c33' : '#2c3d52');
      c.fillStyle = k;
      c.fillRect(0, 0, 1024, 160);
      const roll = dice(seed);
      // Lockers, a screen on the wall, people at the back.
      for (let i = 0; i < 22; i++) {
        c.fillStyle = `rgba(20,26,54,${0.2 + roll() * 0.35})`;
        c.fillRect(i * 47 + 3, 62 + y, 40, 98);
      }
      c.fillStyle = '#1d4c9b';
      c.fillRect(700, 26, 130, 66);
      c.fillStyle = '#f6c453';
      c.fillRect(712, 48, 106, 9);
      for (let i = 0; i < 9; i++) {
        const x = 60 + roll() * 900;
        const tall = 78 + roll() * 14;
        c.fillStyle = `rgba(24,20,34,${0.6 + roll() * 0.35})`;
        c.beginPath();
        c.arc(x, 160 - tall, 9, 0, Math.PI * 2);
        c.roundRect(x - 14, 171 - tall, 28, tall, 10);
        c.fill();
      }
      // Bars of the windows, and the light on the glass.
      c.fillStyle = '#e9ebf0';
      for (let i = 0; i <= 12; i++) c.fillRect(i * 85 - 3, 0, 6, 160);
      c.fillStyle = 'rgba(255,255,255,0.1)';
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.moveTo(i * 190, 0);
        c.lineTo(i * 190 + 70, 0);
        c.lineTo(i * 190 - 10, 160);
        c.lineTo(i * 190 - 80, 160);
        c.fill();
      }
    });
  for (const [y, h, seed] of [
    [top + 1.5, 2.7, 83],
    [top + 6, 3, 89],
  ] as const) {
    const glass = new MeshBasicMaterial({ map: rooms(seed, y > 4 ? 10 : 0), toneMapped: true });
    const pane = add(new PlaneGeometry(2 * wide - 1.6, h), glass, [0, y, front + 0.01]);
    pane.name = 'lit';
  }
  add(new BoxGeometry(2.6, 2.75, 0.3), dark, [0, top + 1.38, front]);
  add(
    new PlaneGeometry(2.1, 2.45),
    new MeshBasicMaterial({ color: night ? '#ffdca0' : '#3a4a5e' }),
    [0, top + 1.24, front + 0.16],
  ).name = 'lit';
  const sign = picture(1024, 96, (c) => {
    c.fillStyle = '#101a4a';
    c.fillRect(0, 0, 1024, 96);
    c.fillStyle = '#f6c453';
    c.font = '900 58px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('PLAYERS’ PAVILION', 512, 50);
  });
  add(new PlaneGeometry(11, 1.03), new MeshBasicMaterial({ map: sign }), [
    0,
    top + 3.55,
    front + 1.72,
  ]).name = 'lit';
  // The balcony shades the terrace.
  add(new BoxGeometry(2 * wide, 0.34, 1.9), white, [0, top + 3.1, front + 0.85]);
  add(new BoxGeometry(2 * wide, 1.1, 0.1), dark, [0, top + 3.6, front + 1.66]);
  add(new BoxGeometry(2 * wide + 2, 0.45, 15), dark, [0, 11.4, front - 5.2]);
  const lamps = mergeGeometries(
    Array.from({ length: 10 }, (_, i) =>
      new BoxGeometry(0.7, 0.05, 0.25).translate(-11.2 + i * 2.5, top + 2.9, front + 1),
    ),
  );
  const lit = new Mesh(lamps, new MeshBasicMaterial({ color: '#fff6df', toneMapped: !night }));
  lit.name = 'lit';
  g.add(lit);

  // Chairs in two rows; the front ones are the players'.
  const chair = mergeGeometries([
    new BoxGeometry(0.56, 0.09, 0.52).translate(0, 0.42, 0.02),
    new BoxGeometry(0.56, 0.62, 0.09).rotateX(-0.16).translate(0, 0.76, -0.27),
    new BoxGeometry(0.07, 0.07, 0.46).translate(-0.3, 0.62, 0),
    new BoxGeometry(0.07, 0.07, 0.46).translate(0.3, 0.62, 0),
    new CylinderGeometry(0.04, 0.12, 0.4, 10).translate(0, 0.2, 0),
  ]);
  const spots: [number, number][] = [];
  for (const z of [-1.1, -2.6])
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) spots.push([s * (2.65 + i * 0.95), z]);
  const chairs = new InstancedMesh(chair, new MeshLambertMaterial({ color: shirt }), spots.length);
  const m = new Matrix4();
  for (const [i, [x, z]] of spots.entries()) chairs.setMatrixAt(i, m.makeTranslation(x, top, z));
  chairs.frustumCulled = false;
  g.add(chairs);
  // Kit bags, a cool box, spare bats against the wall.
  const bag = mergeGeometries(
    [-9.6, -10.7, 9.9, 10.9].map((x, i) =>
      new CylinderGeometry(0.2, 0.2, 0.95, 14)
        .rotateX(Math.PI / 2)
        .rotateY(0.3 * (i - 1.5))
        .translate(x, top + 0.2, -1.2 - 0.3 * (i % 2)),
    ),
  );
  g.add(new Mesh(bag, dark));
  add(new BoxGeometry(0.75, 0.55, 0.5), new MeshLambertMaterial({ color: '#d9483b' }), [
    -1.75,
    top + 0.28,
    -2.9,
  ]);
  const bats = mergeGeometries(
    [0, 1, 2, 3].flatMap((i) => [
      new BoxGeometry(0.108, 0.56, 0.04)
        .rotateX(-0.2)
        .translate(1.7 + i * 0.2, top + 0.3, front + 0.3),
    ]),
  );
  g.add(new Mesh(bats, new MeshLambertMaterial({ color: '#dcb87c' })));
  fromPavilion(g);
  return g;
}
