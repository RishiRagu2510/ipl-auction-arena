// The 3D picture of the timing match (docs/adr/0087): the ground, a batter, a bowler, the field, the ball and
// the cameras. It is told what is happening and draws it; it decides nothing. No React in here.
import {
  behind,
  CONTACT_Z,
  PRESS_Z,
  STUMPS_Z,
  TIMED,
  type TimedBall,
  type TimedShot,
  type Way,
} from '@arena/cricket-physics';
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  BufferGeometry as Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { bodyMesh } from './body';
import { Melt } from './clip';
import { Cricketer, type Kit } from './figure';
import {
  BOWLER_BASE,
  batterMove,
  bowlerMove,
  dived,
  type Errand,
  fielderMove,
  fiveMove,
  gloves,
  hands,
  holding,
  JOY,
  keeperMove,
  palm,
  RELEASE,
  raiseMove,
  read,
  roundMove,
  runnerMove,
  type Shot,
  type Signal,
  SPIN_RELEASE,
  sadMove,
  type Take,
  THROW_S,
  thrownTo,
  UMPIRE,
  umpireMove,
} from './moves';
import { LookAround, REPLAY_MS, type Replay, replayAt } from './orbit';
import { buildStadium, CENTRE_Z, ROPE } from './stadium';

/** One ball, in performance.now() times. */
export interface StageBall {
  startAt: number;
  releaseAt: number;
  /** The right moment to press: the ball is on the gold line. The swing takes the time from there on. */
  pressAt: number;
  contactAt: number;
  /** Release to contact, 60 points, metres. */
  path: readonly (readonly [number, number, number])[];
  /** The shot, once it is played. */
  swing: { at: number; way: Way; shot: TimedShot } | null;
  /** What came of it, once known. */
  ball: TimedBall | null;
  /** 0 to 1: where between straight and square a hit goes. */
  spread: number;
  /** Bowled by a spinner: a short run, a slower arm, and the keeper up at the stumps. */
  spin?: boolean;
}
export interface Stage {
  /** Who bats decides the camera and the colours; null: a slow look around the ground. */
  view(v: 'BAT' | 'BOWL' | null): void;
  /** Shows a ball. With its result: when the last of it has been shown, a performance.now() time. */
  play(b: StageBall | null): number;
  /** Bowling: the spot meant, metres in front of the batter's stumps. */
  aim(lengthM: number | null, spin?: boolean): void;
  /** Batting: also show the closing ring. */
  ring(on: boolean): void;
  /** The player turns the camera: radians round and up. Given back when he has to bat. */
  look(yaw: number, pitch: number): void;
  /** Nearer (under 1) or further. */
  zoom(by: number): void;
  /** The whole ground from above, turning slowly, everybody's place named; or back to the match. */
  overview(on: boolean): void;
  /** The big screens in the ground. */
  screen(title: string, line: string): void;
  dispose(): void;
}

const YOU: Omit<Kit, 'batter' | 'skin' | 'number'> = {
  shirt: '#f2b134',
  trim: '#17235e',
  trousers: '#17235e',
};
const THEM: Omit<Kit, 'batter' | 'skin' | 'number'> = {
  shirt: '#1f8a8a',
  trim: '#f1f3f7',
  trousers: '#0f4f57',
};

/** The field, from the middle of the pitch: right and left of the batter, near and deep. */
const FIELD_NAMES = [
  'Point',
  'Extra cover',
  'Midwicket',
  'Mid-on',
  'Sweeper',
  'Deep midwicket',
  'Long-on',
  'Third man',
  'Fine leg',
] as const;
const FIELD: readonly (readonly [number, number])[] = [
  [22, 1],
  [19, -17],
  [-21, -4],
  [-17, -20],
  [48, -14],
  [-49, -16],
  [-28, -47],
  // Behind the batter: third man and long leg.
  [27, 33],
  [-31, 33],
];

/** Standing back behind the stumps. */
const KEEPER = { x: 0.35, z: STUMPS_Z + 7 };
const CLOSE_UP = { x: 0.3, z: STUMPS_Z + 1.45 };

const BAND = { width: 3.3, perfect: 1.05, reach: 3.4 };
function band() {
  // The timing strip on the pitch: the ball over its bright line is the moment.
  const el = document.createElement('canvas');
  el.width = 64;
  el.height = 256;
  const c = el.getContext('2d');
  if (c) {
    const g = c.createLinearGradient(0, 0, 0, 256);
    const p = BAND.perfect / BAND.reach / 2;
    g.addColorStop(0, 'rgba(20,150,140,0)');
    g.addColorStop(0.18, 'rgba(20,160,150,0.55)');
    g.addColorStop(0.5 - p, 'rgba(60,225,150,0.75)');
    g.addColorStop(0.5, 'rgba(200,255,190,0.95)');
    g.addColorStop(0.5 + p, 'rgba(60,225,150,0.75)');
    g.addColorStop(0.82, 'rgba(20,160,150,0.55)');
    g.addColorStop(1, 'rgba(20,150,140,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 256);
    c.fillStyle = '#ffd21f';
    c.fillRect(0, 124, 64, 8);
  }
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  const m = new Mesh(
    new PlaneGeometry(BAND.width, BAND.reach * 2).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }),
  );
  m.position.set(0, 0.02, PRESS_Z);
  return m;
}

class Wicket {
  readonly group = new Group();
  private readonly stumps: Mesh[] = [];
  private readonly bails: Mesh[] = [];
  private readonly glow = new MeshStandardMaterial({ color: '#fff3d0', roughness: 0.4 });
  constructor(z: number) {
    const wood = new CylinderGeometry(0.021, 0.021, 0.71, 12).translate(0, 0.355, 0);
    for (const x of [-0.1, 0, 0.1]) {
      const s = new Mesh(wood, this.glow);
      s.position.x = x;
      s.castShadow = true;
      this.stumps.push(s);
    }
    for (const x of [-0.05, 0.05]) {
      const b = new Mesh(
        new CylinderGeometry(0.012, 0.012, 0.1, 8).rotateZ(Math.PI / 2),
        this.glow,
      );
      b.position.set(x, 0.722, 0);
      this.bails.push(b);
    }
    this.group.add(...this.stumps, ...this.bails);
    this.group.position.z = z;
  }
  /** `t` seconds since the ball hit; null: standing. */
  set(t: number | null) {
    const k = t === null ? 0 : Math.min(1, t * 3.2);
    this.glow.emissive.set(t !== null && t < 3 ? '#e02a1b' : '#000000');
    this.glow.emissiveIntensity = t === null ? 0 : 1.4;
    for (const [i, s] of this.stumps.entries()) {
      s.rotation.x = k * ([0.5, 1.25, 0.75][i] ?? 1);
      s.rotation.z = k * ([0.35, 0.05, -0.5][i] ?? 0);
    }
    for (const [i, b] of this.bails.entries()) {
      const u = t ?? 0;
      b.position.set(
        (i ? 0.05 : -0.05) + (i ? 0.9 : -0.6) * u,
        Math.max(0.02, 0.722 + 3.1 * u - 4.9 * u * u),
        1.7 * u,
      );
      b.rotation.set(u * 9, u * 7, 0);
      if (t !== null && b.position.y <= 0.02) b.visible = u < 2.5;
      else b.visible = true;
    }
  }
}

/** Throws if this device cannot draw 3D. */
export function createStage(
  canvas: HTMLCanvasElement,
  options: {
    /** Less motion: one camera, no replays. */
    still?: boolean;
    /** Never lower the quality. */
    fixed?: boolean;
    /** Told when a slow-motion replay begins and ends. */
    onReplay?: (on: boolean) => void;
  } = {},
): Stage {
  const small = Math.min(window.screen.width, window.screen.height) < 600;
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  let dpr = Math.min(small ? 1.75 : 2, window.devicePixelRatio || 1);

  const scene = new Scene();
  scene.fog = new Fog('#e9d9bd', 110, 330);
  const camera = new PerspectiveCamera(46, 16 / 9, 0.1, 500);
  scene.add(new HemisphereLight('#dcebff', '#a59f86', 0.85));
  const sun = new DirectionalLight('#ffe2b0', 3.1);
  sun.position.set(-27, 25, 17);
  sun.target.position.set(0, 0, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, {
    left: -16,
    right: 16,
    top: 16,
    bottom: -16,
    near: 5,
    far: 70,
  });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  const { group, beat, show: words } = buildStadium(small ? 0.5 : 0.88);
  scene.add(group);
  const [near, far] = [new Wicket(STUMPS_Z), new Wicket(STUMPS_Z - 20.12)];
  scene.add(near.group, far.group);
  const strip = band();
  scene.add(strip);

  const target = new Mesh(
    new RingGeometry(0.2, 0.3, 32).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      color: '#ffe27a',
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    }),
  );
  target.position.y = 0.03;
  target.visible = false;
  const ringOut = new Mesh(
    new RingGeometry(0.94, 1, 48),
    new MeshBasicMaterial({
      color: '#ffd45e',
      transparent: true,
      depthTest: false,
      toneMapped: false,
    }),
  );
  const ringIn = new Mesh(
    new RingGeometry(0.12, 0.145, 32),
    new MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      depthTest: false,
      toneMapped: false,
    }),
  );
  ringOut.renderOrder = ringIn.renderOrder = 5;
  scene.add(target, ringOut, ringIn);

  const ball = new Mesh(
    new SphereGeometry(0.052, 18, 14),
    new MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, emissive: '#777777' }),
  );
  ball.castShadow = true;
  const blob = new Mesh(
    new CircleGeometry(0.09, 18).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: '#2a1c08', transparent: true, opacity: 0.5, depthWrite: false }),
  );
  const TRAIL = 40;
  const trail = new InstancedMesh(
    new SphereGeometry(0.05, 8, 6),
    new MeshBasicMaterial({
      color: '#fff1b8',
      transparent: true,
      opacity: 0.35,
      blending: AdditiveBlending,
      depthWrite: false,
    }),
    TRAIL,
  );
  trail.frustumCulled = false;
  scene.add(ball, blob, trail);

  // Paper in the air after a four or a six.
  const BITS = small ? 160 : 340;
  const bits = new Shape();
  const bitAt = new Float32Array(BITS * 3);
  const bitColour = new Float32Array(BITS * 3);
  const bitSpeed = Array.from({ length: BITS }, () => [
    (Math.random() - 0.5) * 9,
    4 + Math.random() * 8,
    (Math.random() - 0.5) * 5,
  ]);
  for (let i = 0; i < BITS; i++) {
    const c = new Color(['#ffd45e', '#ffffff', '#5bb8f0', '#ff7a59'][i % 4]);
    bitColour.set([c.r, c.g, c.b], i * 3);
  }
  bits.setAttribute('position', new BufferAttribute(bitAt, 3));
  bits.setAttribute('color', new BufferAttribute(bitColour, 3));
  const paper = new Points(
    bits,
    new PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, toneMapped: false }),
  );
  paper.frustumCulled = false;
  paper.visible = false;
  scene.add(paper);

  // Two sets of players: the side batting changes with the innings.
  const gripping = bodyMesh('near', 'bat');
  // Four men, each with his own face and build, take turns in the field; one of them without a cap.
  const lads = [0, 1, 2, 3].map((look) => bodyMesh('far', 'bare', look, look === 2));
  // Those further off are lighter on a phone.
  const second = small ? 'far' : 'near';
  const [carrying, keeping] = [bodyMesh(second, 'bat', 2), bodyMesh(second, 'keeper', 3)];
  const [racing, judging] = [
    bodyMesh('near', 'bare', 1),
    small ? lads[3] : bodyMesh('near', 'bare', 3),
  ];
  const cast = (batting: typeof YOU, bowling: typeof YOU) => {
    const g = new Group();
    const batter = new Cricketer(
      { ...batting, skin: '#b57d55', number: '7', batter: true },
      gripping,
    );
    const bowler = new Cricketer({ ...bowling, skin: '#96633f', number: '11', beard: 0.9 }, racing);
    // Four shirts among the fielders are enough at that distance.
    const cloth = (
      [
        ['#a9714b', '4', 0.7],
        ['#6f452c', '18', 0.25],
        ['#c08a60', '23', 0.5],
        ['#96633f', '45', 0],
      ] as const
    ).map(
      ([skin, number, beard], i) =>
        new Cricketer(
          { ...bowling, skin, number, beard, bare: i === 2 },
          lads[i] as (typeof lads)[number],
        ),
    );
    const shade = new CircleGeometry(0.5, 16).rotateX(-Math.PI / 2);
    const dim = new MeshBasicMaterial({
      color: '#10240a',
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    const spots = [...FIELD.map(([x, z]) => ({ x, z: CENTRE_Z + z })), KEEPER];
    const men = spots.map((home, no) => {
      const like = cloth[no % 4] as Cricketer;
      const body =
        home === KEEPER
          ? new Cricketer(
              { ...bowling, skin: '#b57d55', number: '1', keeper: true, beard: 0.35 },
              keeping,
            )
          : no < 4
            ? like
            : new Cricketer(
                { ...bowling, skin: '', number: '', bare: no % 4 === 2 },
                lads[no % 4] as (typeof lads)[number],
                like,
              );
      const under = new Mesh(shade, dim);
      g.add(body.group, under);
      const yaw = Math.atan2(-home.x, CONTACT_Z - home.z);
      return { body, home, no, under, yaw, melt: new Melt() };
    });
    const partner = new Cricketer(
      { ...batting, skin: '#8d5a3a', number: '9', batter: true, beard: 0.3 },
      carrying,
    );
    g.add(batter.group, bowler.group, partner.group);
    g.visible = false;
    scene.add(g);
    return {
      g,
      batter,
      bowler,
      partner,
      men,
      batterMelt: new Melt(),
      bowlerMelt: new Melt(),
      partnerMelt: new Melt(),
    };
  };
  const umpire = new Cricketer(
    {
      shirt: '#f3f5fa',
      trim: '#232a45',
      trousers: '#232a45',
      skin: '#b07a52',
      number: '',
      beard: 0.15,
    },
    judging as (typeof lads)[number],
  );
  const umpireMelt = new Melt();
  scene.add(umpire.group);
  const mine = cast(YOU, THEM);
  const theirs = cast(THEM, YOU);

  let v: 'BAT' | 'BOWL' | null = null;
  let now: StageBall | null = null;
  let aimed: number | null = null;
  let spinner = false;
  let rings = true;
  const contact = new Vector3(0, 0.7, CONTACT_Z);
  const at = new Vector3();
  const eye = new Vector3(3, 3, STUMPS_Z + 9);
  const look = new Vector3(0, 1, 5);
  const wantEye = new Vector3();
  const wantLook = new Vector3();
  let zoom = 46;

  /** The whole ground from above, and since when. */
  let above = false;
  let aboveFrom = 0;
  const names = new Map<string, Sprite>();
  /** A name over a man's head, as big near as far. */
  const nameOf = (text: string) => {
    let s = names.get(text);
    if (s) return s;
    const el = document.createElement('canvas');
    [el.width, el.height] = [512, 96];
    const c = el.getContext('2d');
    if (c) {
      c.font = '800 46px Inter, system-ui, sans-serif';
      const wide = Math.min(504, c.measureText(text).width + 52);
      c.fillStyle = 'rgba(8, 12, 28, 0.86)';
      c.beginPath();
      c.roundRect(256 - wide / 2, 10, wide, 76, 30);
      c.fill();
      c.fillStyle = '#f7f8fb';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, 256, 50);
    }
    const map = new CanvasTexture(el);
    map.colorSpace = SRGBColorSpace;
    s = new Sprite(
      new SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, transparent: true }),
    );
    s.renderOrder = 9;
    scene.add(s);
    names.set(text, s);
    return s;
  };
  const stands = (b: StageBall | null) => ((b ? b.spin : spinner) ? CLOSE_UP : KEEPER);
  /** The keeper's ball: past the bat, or off its edge. */
  const takes = (b: StageBall): Take | null => {
    const r = b.ball;
    if (!r || r.out === 'BOWLED') return null;
    const last = b.path.at(-1) ?? [0, 0.7, CONTACT_Z];
    const far = stands(b).z - CONTACT_Z - 0.4;
    if (behind(r)) {
      const wide = b.spin ? 0.24 : 0.75;
      return {
        at: struckAt(b) / 1000 + far / 18,
        x: r.way === 'LEFT' ? -wide : wide,
        y: b.spin ? 0.8 : 1,
      };
    }
    if (r.shot && r.timing !== 'MISSED') return null;
    return {
      at: b.contactAt / 1000 + far / 17,
      x: Math.max(-1.1, Math.min(1.25, last[0] * 1.15)),
      y: Math.max(0.55, last[1] * (b.spin ? 1 : 0.85)),
    };
  };

  /** Where a hit ends, and who goes for it. */
  const end = new Vector3();
  let errand: { no: number; job: Errand } | null = null;
  /** A second man, who runs round behind him in case it gets through. */
  let backs: { no: number; job: Errand } | null = null;
  const land = (b: StageBall) => {
    errand = null;
    backs = null;
    const r = b.ball;
    if (!r?.shot || r.timing === 'MISSED' || r.out === 'BOWLED') return;
    const edge = takes(b);
    if (edge) {
      end.copy(gloves(stands(b), edge));
      return;
    }
    const s = r.way === 'LEFT' ? -1 : 1;
    const t0 = struckAt(b) / 1000;
    const arrive = t0 + flight(r);
    const send = (no: number, kind: Errand['kind'], to: { x: number; z: number }, late = 0.22) => {
      const from = FIELD[no] as (typeof FIELD)[number];
      errand = {
        no,
        job: { kind, from: { x: from[0], z: CENTRE_Z + from[1] }, to, start: t0 + late, arrive },
      };
      const [x, z] = [to.x, to.z - CENTRE_Z];
      const l = Math.hypot(x, z) || 1;
      const out = Math.min(ROPE - 3, l + 9);
      const [bx, bz] = [(x / l) * out, (z / l) * out];
      const two = FIELD.map(([a, c], i) => ({ i, a, c, far: Math.hypot(a - bx, c - bz) }))
        .filter((m) => m.i !== no)
        .sort((m, n) => m.far - n.far)[0];
      if (!two || two.far < 1) return;
      // As far as he gets in the time.
      const go = Math.min(1, ((arrive + 0.6 - t0 - 0.4) * 5) / two.far);
      if (go <= 0.02) return;
      backs = {
        no: two.i,
        job: {
          kind: 'CHASE',
          from: { x: two.a, z: CENTRE_Z + two.c },
          to: { x: two.a + (bx - two.a) * go, z: CENTRE_Z + two.c + (bz - two.c) * go },
          start: t0 + 0.4,
          arrive: arrive + 0.6,
        },
      };
    };
    // Past the keeper.
    const late = r.shot === 'BEHIND';
    if (late && !r.out && r.runs === 0) {
      end.set(3.2 * s, 0.06, STUMPS_Z + 9);
      return;
    }
    const near = (x: number, z: number) =>
      FIELD.map(([a, c], no) => ({ no, far: Math.hypot(a - x, CENTRE_Z + c - z) })).sort(
        (a, c) => a.far - c.far,
      )[0]?.no ?? 0;
    if (r.runs >= 4) {
      const a = ((late ? 14 + b.spread * 42 : 18 + b.spread * 58) * Math.PI) / 180;
      const d = r.runs === 6 ? ROPE + 14 : ROPE + 1;
      end.set(
        Math.sin(a) * d * s,
        r.runs === 6 ? 6 : 0.1,
        CENTRE_Z - Math.cos(a) * d * (late ? -1 : 1),
      );
      // Somebody runs for it, and does not get there.
      const no = near(end.x, end.z);
      const [fx, fz] = FIELD[no] ?? [0, 0];
      const [dx, dz] = [end.x - fx, end.z - CENTRE_Z - fz];
      const gap = Math.hypot(dx, dz) || 1;
      const go = Math.min(gap * 0.72, flight(r) * 5.4);
      send(no, 'CHASE', { x: fx + (dx / gap) * go, z: CENTRE_Z + fz + (dz / gap) * go });
      return;
    }
    // To a fielder on that side, who has to move: the deep ones for catches of big hits and for twos.
    const deep = r.out === 'CAUGHT' ? r.shot !== 'GROUND' : r.runs === 2;
    const men = FIELD.flatMap(([x, z], no) =>
      x * s > 0 && z > 15 === late && (late || Math.hypot(x, z) > 34 === deep)
        ? [{ x, z: CENTRE_Z + z, no }]
        : [],
    );
    const man = men[Math.min(men.length - 1, Math.floor(b.spread * men.length))] ?? {
      x: 22 * s,
      z: 10,
      no: 0,
    };
    // Low catches and some of the others, and some stops, at full length.
    const dice = (b.spread * 31) % 1;
    const dive =
      r.out === 'CAUGHT' ? r.shot === 'GROUND' || dice < 0.45 : r.runs === 0 && dice < 0.6;
    const side =
      ((b.spread * 7919) % 1 < 0.5 ? -1 : 1) *
      (r.runs === 2 ? 6.5 : dive ? 4.6 : r.runs ? 3.8 : 1.8);
    const l = Math.hypot(man.x, man.z - CONTACT_Z) || 1;
    // Across the line of the ball, and a few steps in.
    const to = {
      x: man.x - ((man.z - CONTACT_Z) / l) * side - (man.x / l) * 1.5,
      z: man.z + (man.x / l) * side - ((man.z - CONTACT_Z) / l) * 1.5,
    };
    const kind = r.out === 'CAUGHT' ? 'CATCH' : 'GATHER';
    send(man.no, kind, to);
    // A run or two: he throws it in to the bowler.
    if (r.runs >= 1) {
      const job = (errand as { no: number; job: Errand } | null)?.job;
      if (job) job.back = arrive + THROW_S;
    }
    if (dive) {
      const job = (errand as { no: number; job: Errand } | null)?.job;
      if (!job) return;
      job.dive = true;
      end.copy(dived(job));
      return;
    }
    end.copy(hands(kind, to.x, to.z, Math.atan2(-to.x, CONTACT_Z - to.z)));
    if (kind === 'GATHER') end.y = 0.06;
  };

  /** The throw to the bowler: when it comes, and from which way. */
  const throwIn = () => {
    const job = errand?.job;
    if (job?.back === undefined) return null;
    const [dx, dz] = [job.to.x - BOWLER_BASE.x, job.to.z - BOWLER_BASE.z];
    return {
      from: job.back,
      at: job.back + 0.35 + Math.hypot(dx, dz) / 34,
      yaw: Math.atan2(dx, dz),
    };
  };

  /** Seconds a hit is in the air or on the grass. */
  const flight = (r: TimedBall) =>
    behind(r) && now
      ? (stands(now).z - CONTACT_Z - 0.4) / 18
      : r.runs === 6
        ? 2.4
        : r.runs === 4
          ? 1.9
          : r.out === 'CAUGHT'
            ? r.shot !== 'GROUND'
              ? 2
              : 1.35
            : r.runs === 2
              ? 2
              : 1.6;
  /** Early, he waits on it a little; late, he hurries. */
  const struckAt = (b: StageBall) =>
    b.swing ? Math.max(b.contactAt, b.swing.at + 70) : b.contactAt;

  /** Puts the ball where it is; false while it is in the bowler's hand. */
  const placeBall = (b: StageBall, t: number): boolean => {
    if (t < b.releaseAt) return false;
    const last = b.path.at(-1) ?? [0, 0.7, CONTACT_Z];
    const r = b.ball;
    const hit = r?.shot && r.timing !== 'MISSED' && r.out !== 'BOWLED';
    const from = hit ? struckAt(b) : b.contactAt;
    if (t < from || !r) {
      const k = (t - b.releaseAt) / (b.contactAt - b.releaseAt);
      if (k <= 1) {
        const f = k * (b.path.length - 1);
        const [p, q] = [b.path[Math.floor(f)] ?? last, b.path[Math.ceil(f)] ?? last];
        const u = f - Math.floor(f);
        // From the hand on to the true line.
        const fade = Math.max(0, 1 - k * 2.2);
        const first = b.path[0] ?? last;
        const hand = b.spin ? SPIN_RELEASE : RELEASE;
        at.set(
          p[0] + (q[0] - p[0]) * u + (hand.x - first[0]) * fade,
          p[1] + (q[1] - p[1]) * u + (hand.y - first[1]) * fade,
          p[2] + (q[2] - p[2]) * u + (hand.z - first[2]) * fade,
        );
        return true;
      }
    }
    if (!hit) {
      // Past the bat, or into the stumps.
      const s = Math.max(0, (t - b.contactAt) / 1000);
      const z = CONTACT_Z + s * 17;
      if (r?.out === 'BOWLED') {
        const k = Math.min(1, (z - CONTACT_Z) / (STUMPS_Z - CONTACT_Z));
        const past = Math.max(0, z - STUMPS_Z);
        at.set(
          last[0] * (1 - k),
          Math.max(0.05, last[1] + (0.45 - last[1]) * k - past * 0.2),
          Math.min(STUMPS_Z + 2.4, z - past * 0.6),
        );
        return true;
      }
      const take = takes(b);
      if (!take) {
        at.set(last[0], last[1], CONTACT_Z);
        return true;
      }
      const u = Math.min(1, (t - b.contactAt) / (take.at * 1000 - b.contactAt));
      at.set(last[0], last[1], CONTACT_Z).lerp(gloves(stands(b), take), Math.max(0, u));
      // It dips behind the stumps when the keeper is back.
      if (!b.spin) at.y -= 0.9 * u * (1 - u);
      return true;
    }
    const k = Math.min(1, (t - from) / 1000 / flight(r));
    const go = r.runs === 6 || r.out ? k : 1 - (1 - k) ** 1.7;
    at.copy(contact).lerp(end, go);
    const high =
      r.runs === 6
        ? 17
        : behind(r)
          ? 0.12
          : r.out
            ? { BIG: 13, BEHIND: 9, GROUND: 4 }[r.shot ?? 'BIG']
            : 0;
    if (high) at.y = contact.y + (end.y - contact.y) * k + 4 * high * k * (1 - k);
    // Off the bat where the bat was, and bouncing away.
    else at.y = 0.05 + Math.abs(Math.cos(go * 14)) * (contact.y - 0.05) * (1 - go) ** 3;
    // His, and in his hands from here on.
    if (k >= 1 && held && r.runs < 4) {
      at.copy(held);
      const home = throwIn();
      if (home && t / 1000 > home.from) {
        const u = Math.min(1, (t / 1000 - home.from) / (home.at - home.from));
        at.lerp(thrownTo(home.yaw), u);
        at.y += 4 * (0.6 + held.distanceTo(thrownTo(home.yaw)) * 0.035) * u * (1 - u);
      }
    }
    return true;
  };

  /** The fielder's hands, once he has the ball. */
  let held: Vector3 | null = null;
  // The sweep of the bat, seen for an instant.
  const SWEEP = 12;
  const sweepAt = new Float32Array(SWEEP * 6);
  const sweep = new Shape();
  sweep.setAttribute('position', new BufferAttribute(sweepAt, 3));
  sweep.setAttribute(
    'color',
    new BufferAttribute(
      Float32Array.from({ length: SWEEP * 8 }, (_, i) =>
        i % 4 < 3 ? 1 : (1 - Math.floor(i / 8) / (SWEEP - 1)) ** 1.5 * (i % 8 === 3 ? 0.05 : 0.5),
      ),
      4,
    ),
  );
  sweep.setIndex(
    Array.from({ length: SWEEP - 1 }, (_, i) => [0, 1, 2, 1, 3, 2].map((k) => i * 2 + k)).flat(),
  );
  const swish = new Mesh(
    sweep,
    new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  swish.frustumCulled = false;
  scene.add(swish);

  let started = 0;
  const m = new Matrix4();
  const past: Vector3[] = Array.from({ length: TRAIL }, () => new Vector3(0, -5, 0));

  const keeperAt = new Vector3();
  const chaserAt = new Vector3();
  /** What they look at when they come together: each other. */
  const glad = new Vector3(JOY.x, 1.65, JOY.z);
  let joined = false;
  /** What the replay shows, if the ball is worth one: a perfect six, a wicket. */
  const replayOf = (b: StageBall): Replay | null => {
    const r = b.ball;
    if (!r || options.still) return null;
    if (r.out === 'BOWLED')
      return { begins: b.contactAt + 800, moment: b.contactAt + 205, pivot: 'stumps' };
    if (r.runs === 6 && r.timing === 'PERFECT')
      return { begins: struckAt(b) + 3200, moment: struckAt(b) + 25, pivot: 'batter' };
    if (r.out !== 'CAUGHT') return null;
    const caught = struckAt(b) + flight(r) * 1000;
    if (behind(r)) return { begins: caught + 1000, moment: caught + 40, pivot: 'keeper' };
    if (errand?.job.dive) return { begins: caught + 1400, moment: caught, pivot: 'man' };
    return null;
  };
  /** When everything about a ball has been shown. */
  const over = (b: StageBall): number => {
    const r = b.ball;
    if (!r) return b.contactAt;
    const show = replayOf(b);
    const rest = r.out === 'BOWLED' ? 1950 : 150;
    if (show) return show.begins + REPLAY_MS + rest;
    const hit = !!r.shot && r.timing !== 'MISSED';
    if (r.wide) return (takes(b)?.at ?? 0) * 1000 + 1950;
    if (!hit) return b.contactAt + 2100;
    const t0 = struckAt(b);
    if (r.out) return t0 + flight(r) * 1000 + 3400;
    return t0 + ({ 0: 2500, 1: 3600, 2: 4300, 4: 4000, 6: 5400 }[r.runs] ?? 2500);
  };
  const around = new LookAround();
  const lookEye = new Vector3();
  const lookAt = new Vector3();
  const pivotAt = new Vector3();
  /** Which camera is on. */
  let cam = '';
  const frame = (t: number, dt: number, real = t, replay = false, round = 0) => {
    const clock = t / 1000;
    const b = now;
    const team = v === 'BOWL' ? theirs : mine;
    mine.g.visible = team === mine;
    theirs.g.visible = team === theirs;
    const runS = b ? (b.releaseAt - b.startAt) / 1000 : 1;
    const flying = b ? placeBall(b, t) : false;
    const since = b ? (t - b.releaseAt) / 1000 : null;
    const r = b?.ball;
    const hit = !!r?.shot && r.timing !== 'MISSED' && r.out !== 'BOWLED';
    /** Seconds since everybody knows that he is out. */
    const known =
      !b || !r?.out ? null : r.out === 'BOWLED' ? b.contactAt + 85 : struckAt(b) + flight(r) * 1000;
    const out = known !== null && t > known ? (t - known) / 1000 : null;

    const swing = b?.swing;
    let shot: Shot | null = null;
    if (b && swing) {
      const natural = swing.at + Math.max(90, b.contactAt - b.pressAt);
      shot = {
        pressed: swing.at / 1000,
        contact: (hit ? struckAt(b) : natural) / 1000,
        way: swing.way,
        how: swing.shot,
        ball: contact,
        hits: hit,
        second: (b.spread * 13) % 1 > 0.5,
      };
    }
    const after = b && hit ? (t - struckAt(b)) / 1000 : -1;
    const runs = hit && r && !r.out && r.runs <= 2 ? r.runs : 0;
    const running = after >= 0 && runs ? after : null;
    /** Told after the hit went for six: the batter's own moment. */
    const show = b ? replayOf(b) : null;
    const hero = hit && r?.runs === 6 && !show ? after - flight(r) - 1.3 : -1;
    // The wicket sinks in on both sides: when they come together, the view's clock and the real one agree.
    const joyAt =
      known === null || replay || (show && r?.out !== 'BOWLED')
        ? null
        : (show ? show.begins + REPLAY_MS + 50 : known + 1500) / 1000;
    const joy = joyAt !== null && clock > joyAt && !options.still ? clock - joyAt : null;
    const bat =
      (out !== null && out > 0.9
        ? sadMove(clock, out - 0.9, b ? read(b.path) : undefined)
        : null) ??
      (hero > 0 && !options.still ? raiseMove(clock, hero) : null) ??
      runnerMove('striker', clock, running, runs) ??
      batterMove(
        clock,
        b
          ? {
              release: b.releaseAt / 1000,
              press: b.pressAt / 1000,
              arrive: b.contactAt / 1000,
              see: read(b.path),
            }
          : null,
        shot,
      );
    const eyes = flying ? at : new Vector3(-0.5, 1.7, -8);
    team.batter.pose(team.batterMelt.step(bat.state, bat.frame, clock, bat.fade), eyes, bat.bat);
    const other = runnerMove('partner', clock, running, runs);
    if (other)
      team.partner.pose(
        team.partnerMelt.step(other.state, other.frame, clock, other.fade),
        flying ? at : new Vector3(0, 1.4, 17),
        other.bat,
      );
    const home = throwIn();
    const bowl =
      joy !== null
        ? fiveMove('A', joy)
        : bowlerMove(clock, since, runS, out, home, b ? b.spin : spinner);
    if (joy !== null && !joined) team.bowlerMelt.cut();
    const bowling = team.bowlerMelt.step(bowl.state, bowl.frame, clock, bowl.fade);
    team.bowler.pose(bowling, since !== null && since > 0.15 ? at : new Vector3(0, 1, 18));
    if (!flying) palm(bowling, 'R', at);
    if (home && clock >= home.at) at.copy(holding(bowling));

    // The umpire tells everybody.
    let signal: Signal | null = null;
    let told = 0;
    if (b && r) {
      if (r.runs >= 4 && hit) {
        signal = r.runs === 6 ? 'SIX' : 'FOUR';
        told = struckAt(b) / 1000 + flight(r) - 0.1;
      } else if (r.wide) {
        signal = 'WIDE';
        told = (takes(b)?.at ?? 0) + 0.35;
      } else if (known !== null) {
        signal = 'OUT';
        told = known / 1000 + 0.5;
      }
    }
    const judge = umpireMove(clock, signal, clock - told);
    umpire.pose(
      umpireMelt.step(judge.state, judge.frame, clock, judge.fade),
      signal && clock > told ? new Vector3(0, 1.6, 6) : flying ? at : new Vector3(0, 1.2, 15),
    );

    // Which camera: the one that shows it best.
    const job = errand?.job;
    let on = 'main';
    const take = b ? takes(b) : null;
    if (replay) on = 'replay';
    else if (b && r && v && !options.still) {
      if (joy !== null) on = 'joy';
      else if (hero > 0) on = 'hero';
      else if (
        take &&
        t > (hit ? struckAt(b) : b.contactAt) + 110 &&
        !(r.wide && clock > told + 0.1)
      )
        on = 'keeper';
      else if (r.out === 'CAUGHT' && job && clock > job.arrive - 0.85) on = 'catch';
      else if (runs && after > 1.1) on = 'run';
      else if (signal && signal !== 'OUT' && clock > told + 0.1) on = 'signal';
      else if (r.shot === 'BEHIND' && hit && after > 0.1) on = 'late';
    }
    if (on !== cam) {
      cam = on;
      started = 0;
    }
    // He would stand in the bowler's own picture.
    umpire.group.visible = v !== 'BOWL' || on !== 'main' || above;

    for (const man of team.men) {
      if (man.home === KEEPER) {
        const spot = stands(b);
        const move = keeperMove(clock, spot, b ? b.releaseAt / 1000 : null, take, out);
        const f = man.melt.step(move.state, move.frame, clock, move.fade);
        man.body.pose(f, flying ? at : new Vector3(-0.3, 1.2, 0));
        keeperAt.set(f[0] ?? 0, f[1] ?? 0.8, f[2] ?? 0);
        man.under.position.set((f[0] ?? 0) + 0.2, 0.02, (f[2] ?? 0) - 0.15);
        if (take && clock >= take.at) at.copy(holding(f));
        // From behind the batter he would stand in the way.
        const blocks = replay && b?.spin && (show?.pivot === 'batter' || show?.pivot === 'stumps');
        man.body.group.visible = man.under.visible =
          (v !== 'BAT' || on !== 'main' || above) && !blocks;
        continue;
      }
      const job = errand?.no === man.no && b ? errand.job : null;
      const move =
        joy !== null && man.no < 4
          ? man.no === 0
            ? fiveMove('B', joy)
            : roundMove(joy, man.no)
          : fielderMove(
              clock,
              man,
              man.yaw,
              job ?? (backs?.no === man.no && b ? backs.job : null),
              out,
              b ? b.releaseAt / 1000 : null,
            );
      if (joy !== null && !joined) man.melt.cut();
      const f = man.melt.step(move.state, move.frame, clock, move.fade);
      // He faces the bat, and then wherever the ball is his.
      const [hx, hz] = [f[0] ?? 0, f[2] ?? 0];
      const face = job
        ? job.back !== undefined && clock > job.arrive + 0.2
          ? BOWLER_BASE
          : { x: 0, z: CONTACT_Z }
        : flying && hit && at.y > 0
          ? at
          : { x: 0, z: CONTACT_Z };
      const want = Math.atan2(face.x - hx, face.z - hz);
      const turn = Math.atan2(Math.sin(want - man.yaw), Math.cos(want - man.yaw));
      man.yaw += turn * Math.min(1, dt * (job?.back ? 8 : 5));
      const eyes = joy !== null && man.no < 4 ? glad : flying ? at : new Vector3(0, 1.2, 15);
      man.body.pose(f, eyes);
      if (job) chaserAt.set(hx, f[1] ?? 0.9, hz);
      man.under.position.set(hx + 0.25, 0.02, hz - 0.2);
      if (
        job &&
        job.kind !== 'CHASE' &&
        clock >= job.arrive &&
        !(job.back !== undefined && clock > job.back)
      )
        held = holding(f);
    }

    joined = joy !== null;
    ball.position.copy(at);
    // Never smaller than the eye can follow.
    ball.scale.setScalar(Math.max(1.15, camera.position.distanceTo(at) * (flying ? 0.095 : 0.05)));
    blob.visible = flying;
    blob.position.set(at.x, 0.026, at.z);
    blob.scale.setScalar(1 + at.y * 0.12);

    // The sweep follows the blade while it is fast.
    sweepAt.copyWithin(6, 0, (SWEEP - 1) * 6);
    if (bat.bat) {
      const { grip, dir } = bat.bat;
      for (const [i, l] of [0.42, 0.8].entries())
        sweepAt.set([grip.x + dir.x * l, grip.y + dir.y * l, grip.z + dir.z * l], i * 3);
    }
    (sweep.getAttribute('position') as BufferAttribute).needsUpdate = true;
    const fast = shot ? 1 - Math.abs(clock - shot.contact - 0.03) / 0.17 : 0;
    swish.visible = fast > 0 && !options.still;
    (swish.material as MeshBasicMaterial).opacity = Math.max(0, fast) * 0.8;

    const struck = hit;
    // Where it was a moment ago, however fast the screen is drawn.
    if (b && after > 0) {
      const here = at.clone();
      for (const [i, p] of past.entries()) {
        placeBall(b, Math.max(struckAt(b), t - i * (replay ? 0.9 : after < 0.35 ? 2 : 4)));
        p.copy(at);
      }
      at.copy(here);
    }
    trail.visible = after > 0.03 && (b?.ball?.runs ?? 0) >= 4;
    for (const [i, p] of past.entries()) {
      const s = (1 - i / TRAIL) * (replay ? 0.95 : after > 0.5 ? 3.4 : 1.6);
      m.makeScale(s, s, s).setPosition(p);
      trail.setMatrixAt(i, m);
    }
    trail.instanceMatrix.needsUpdate = true;

    const bowledAt = b?.ball?.out === 'BOWLED' ? b.contactAt + 85 : null;
    near.set(bowledAt !== null && t > bowledAt ? (t - bowledAt) / 1000 : null);

    const batting = v === 'BAT';
    strip.visible = batting;
    (strip.material as MeshBasicMaterial).opacity =
      b && !b.swing && since !== null && since > 0 ? 1 : 0.55;
    const k = b ? (t - b.releaseAt) / (b.pressAt - b.releaseAt) : -1;
    const showRing = batting && rings && !!b && !b.swing && k > 0 && t < b.pressAt + TIMED.goodMs;
    ringIn.visible = ringOut.visible = showRing;
    if (showRing && b) {
      const p = b.path.find((q) => q[2] >= PRESS_Z) ?? [0, 0.7, PRESS_Z];
      for (const o of [ringIn, ringOut]) {
        o.position.set(p[0], p[1], PRESS_Z);
        o.quaternion.copy(camera.quaternion);
      }
      ringOut.scale.setScalar(0.145 + Math.max(0, 1 - k) * 0.8);
      const close = Math.abs(t - b.pressAt) <= TIMED.goodMs;
      (ringOut.material as MeshBasicMaterial).color.set(close ? '#4dff9a' : '#ffd45e');
    }
    target.visible = aimed !== null && v === 'BOWL';
    if (aimed !== null) {
      target.position.z = STUMPS_Z - aimed;
      target.scale.set(2.1, 1, 3.4).multiplyScalar(1 + Math.sin(clock * 5) * 0.08);
    }

    // The crowd: up for a boundary or a wicket.
    const big = b?.ball && (b.ball.runs >= 4 || b.ball.out);
    const reveal = known !== null ? (real - known) / 1000 : after - 0.5;
    const cheer = big && reveal > 0 ? Math.max(0, 1 - reveal / 5) : 0;
    beat.uTime.value = (replay ? t : real) / 1000;
    beat.uJoy.value += (0.04 + cheer - beat.uJoy.value) * Math.min(1, dt * 6);
    const party = b?.ball && b.ball.runs >= 4 ? after - (b.ball.runs === 6 ? 1.2 : 1) : -1;
    paper.visible = party > 0 && party < 3 && !options.still;
    if (paper.visible) {
      const c = camera.position.clone().addScaledVector(camera.getWorldDirection(new Vector3()), 9);
      for (const [i, s] of bitSpeed.entries()) {
        const [sx, sy, sz] = s as [number, number, number];
        bitAt[i * 3] = c.x + sx * Math.min(1.2, party) * 0.9 + Math.sin(clock * 3 + i) * 0.2;
        bitAt[i * 3 + 1] = c.y - 3 + sy * party * 0.8 - 2.2 * party * party;
        bitAt[i * 3 + 2] = c.z + sz * party * 0.6;
      }
      (bits.getAttribute('position') as BufferAttribute).needsUpdate = true;
    }

    // The cameras.
    let fov = camera.aspect < 1 ? 60 : 46;
    let quick = 5;
    if (v === null) {
      const a = options.still ? 0.5 : clock * 0.06;
      wantEye.set(Math.sin(a) * 9, 3.4, 12 + Math.cos(a) * 9);
      wantLook.set(Math.sin(a) * -20, 3.6, 8 - Math.cos(a) * 20);
      quick = 2;
    } else if (v === 'BAT') {
      wantEye.set(0.28, 2, STUMPS_Z + 3.2);
      // The gold line above the buttons.
      wantLook.set(0.02, 0.05, 8);
      fov += 3;
    } else {
      const z = bowling[2] ?? -10;
      wantEye.set(0.55, 2.9, Math.min(-4.6, z - 4));
      // The pitch above the buttons.
      wantLook.set(0, b ? 0.3 : -0.9, 17);
      fov = camera.aspect < 1 ? 44 : 30;
      quick = 7;
    }
    if (on === 'keeper') {
      const k = stands(b);
      wantEye.set(k.x - 2.6, 1.25, k.z - (b?.spin ? 1.7 : 3.1));
      // With him, when he runs off for joy.
      wantLook.set(keeperAt.x, 0.95 + Math.max(0, keeperAt.y - 0.8), keeperAt.z - 0.2);
      fov = camera.aspect < 1 ? 58 : 44;
    } else if (on === 'catch' && job) {
      // Close to the man under it.
      const l = Math.hypot(job.to.x, job.to.z - 9) || 1;
      const [ux, uz] = [-job.to.x / l, (9 - job.to.z) / l];
      wantEye.set(job.to.x + ux * 7 - uz * 2, 1.7, job.to.z + uz * 7 + ux * 2);
      // On him, down to the grass and up again.
      const high = Math.max(0.5, chaserAt.y + 0.3);
      wantLook.set(
        chaserAt.x,
        clock < job.arrive && !job.dive ? Math.min(1.9, Math.max(1.4, at.y)) : high,
        chaserAt.z,
      );
      fov = camera.aspect < 1 ? 48 : 34;
      quick = 9;
    } else if (on === 'late') {
      // From up the pitch: him, and the ball going away behind him.
      wantEye.set(-end.x * 0.05, 2.1, 10.5);
      wantLook.copy(at);
      wantLook.y = Math.max(1, at.y * 0.85);
      fov = Math.max(24, (camera.aspect < 1 ? 58 : 44) - Math.max(0, after - 0.5) * 12);
      quick = 8;
    } else if (on === 'joy') {
      wantEye.set(JOY.x - 0.75, 1.55, JOY.z - 4.5);
      wantLook.set(JOY.x, 1.3, JOY.z);
      fov = camera.aspect < 1 ? 52 : 38;
    } else if (on === 'hero') {
      wantEye.set(1.6, 1.25, 14.9);
      wantLook.set(-0.6, 1.7, 17.5);
      fov = camera.aspect < 1 ? 58 : 47;
    } else if (on === 'run') {
      wantEye.set(-5.6, 3.3, 23);
      wantLook.set(0, 0.3, 9.6);
      fov = camera.aspect < 1 ? 62 : 42;
    } else if (on === 'signal') {
      wantEye.set(UMPIRE.x - 0.7, 1.75, UMPIRE.z + 3.9);
      wantLook.set(UMPIRE.x, 1.42, UMPIRE.z);
      fov = camera.aspect < 1 ? 48 : 36;
    } else if (on === 'replay') {
      // All the way round.
      const pivot = show?.pivot ?? 'batter';
      const [far, high] = {
        batter: [3.5, 1.45],
        stumps: [3.7, 1.15],
        man: [3.8, 1.2],
        keeper: [2.9, 1.15],
      }[pivot] as [number, number];
      if (pivot === 'batter') wantLook.set(bat.frame[0] ?? 0, 1.05, bat.frame[2] ?? 0);
      else if (pivot === 'stumps') wantLook.set(-0.1, 0.65, STUMPS_Z - 0.2);
      else if (pivot === 'man') wantLook.set(chaserAt.x, Math.max(0.5, chaserAt.y), chaserAt.z);
      else wantLook.set(keeperAt.x, 0.95, keeperAt.z);
      const a = (v === 'BOWL' ? Math.PI : 0) + 0.5 + round * Math.PI * 2;
      wantEye.set(wantLook.x + Math.sin(a) * far, high, wantLook.z + Math.cos(a) * far);
      fov = camera.aspect < 1 ? 62 : 46;
      quick = 40;
    } else if (b && struck && after > 0.05 && !options.still) {
      // Follow it, rising a little.
      const s = Math.min(1, after / 0.8);
      wantLook.copy(at);
      wantLook.y = Math.max(0.8, at.y * 0.9);
      if (v === 'BAT') wantEye.set(-end.x * 0.05 * s, 2 + 2.8 * s, STUMPS_Z + 3.2 + s * 1.8);
      else wantEye.y = 2.9 + 2.2 * s;
      if (after > 0.6) fov = Math.max(24, fov - (after - 0.6) * 16);
      quick = 6;
    }
    const wholeGround = above && !replay;
    if (wholeGround) {
      const a = 0.35 + (options.still ? 0 : (real / 1000 - aboveFrom) * 0.1);
      // Held upright, a phone sees a narrow strip: from higher up the whole of it fits.
      const [out, up] = camera.aspect < 1 ? [58, 142] : [78, 56];
      wantEye.set(Math.sin(a) * out, up, CENTRE_Z + Math.cos(a) * out);
      wantLook.set(0, 0, CENTRE_Z);
      fov = camera.aspect < 1 ? 74 : 50;
      quick = 2.6;
    }
    const f = started ? 1 - Math.exp(-dt * quick) : 1;
    eye.lerp(wantEye, f);
    look.lerp(wantLook, f);
    zoom += (fov - zoom) * f;
    started = 1;
    // The player's own turn of it, about whoever the picture is of.
    lookEye.copy(eye);
    lookAt.copy(look);
    if (wholeGround) pivotAt.copy(look);
    else if (on === 'main' && v === 'BAT') pivotAt.set(bat.frame[0] ?? 0, 1, bat.frame[2] ?? 0);
    else if (on === 'main' && v === 'BOWL')
      pivotAt.set(bowling[0] ?? 0, 1, Math.min(6, (bowling[2] ?? 0) + (b ? 3 : 0)));
    else {
      const d = pivotAt.copy(look).sub(eye);
      d.setLength(Math.min(9, d.length()));
      pivotAt.add(eye);
    }
    around.apply(lookEye, lookAt, pivotAt, dt || 0.016);
    if (wholeGround) {
      // Inside the stands: low down no further out than the rope.
      const flat = Math.hypot(lookEye.x, lookEye.z - CENTRE_Z);
      const most = ROPE - 4 + Math.max(0, lookEye.y - 20) * 0.9;
      if (flat > most) {
        lookEye.x *= most / flat;
        lookEye.z = CENTRE_Z + ((lookEye.z - CENTRE_Z) * most) / flat;
      }
    }
    for (const s of names.values()) s.visible = false;
    if (wholeGround) {
      const tag = (text: string, x: number, z: number) => {
        const s = nameOf(text);
        s.visible = true;
        s.position.set(x, 3.4, z);
        const size = camera.aspect < 1 ? 0.046 : 0.034;
        s.scale.set((size * 512) / 96, size, 1);
      };
      for (const man of team.men) {
        const [x, z] = [man.under.position.x - 0.2, man.under.position.z];
        tag(man.home === KEEPER ? 'Keeper' : (FIELD_NAMES[man.no] ?? ''), x, z);
      }
      tag('Bowler', bowling[0] ?? 0, bowling[2] ?? 0);
      tag('Batter', bat.frame[0] ?? 0, bat.frame[2] ?? 0);
    }
    camera.position.copy(lookEye);
    camera.fov = zoom;
    camera.updateProjectionMatrix();
    camera.lookAt(lookAt);
    renderer.render(scene, camera);
  };

  const size = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
  };
  const watcher = new ResizeObserver(size);
  watcher.observe(canvas);
  size();

  // Light from the ground itself: soft and coloured by sky, seats and grass. Taken once.
  const light = new PMREMGenerator(renderer);
  const probe = light.fromScene(group as unknown as Scene, 0.03, 0.5, 400, {
    position: new Vector3(0, 2.5, 9),
  });
  scene.environment = probe.texture;
  scene.environmentIntensity = 0.75;
  light.dispose();

  // Slow devices: fewer pixels first, then no shadows.
  let before = performance.now();
  let slow = 0;
  let counted = 0;
  let replaying = false;
  let id = requestAnimationFrame(function loop(t) {
    const ms = t - before;
    before = t;
    if (ms > 0 && ms < 400 && !options.fixed) {
      slow += ms;
      if (++counted === 50) {
        if (slow / counted > 23) {
          if (dpr > 1) {
            dpr = Math.max(1, dpr - 0.5);
            size();
          } else if (renderer.shadowMap.enabled && slow / counted > 28) {
            sun.castShadow = false;
            renderer.shadowMap.enabled = false;
          } else if (dpr > 0.7 && slow / counted > 32) {
            dpr = 0.7;
            size();
          }
        }
        slow = counted = 0;
      }
    }
    const real = performance.now();
    const dt = Math.min(0.1, Math.max(0, ms / 1000));
    // Bowled: once more from close by, slowly.
    const b = now;
    const plan = b ? replayOf(b) : null;
    const back = plan ? replayAt(plan, real) : null;
    if ((back !== null) !== replaying) {
      replaying = back !== null;
      for (const team of [mine, theirs])
        for (const x of [
          team.batterMelt,
          team.bowlerMelt,
          team.partnerMelt,
          ...team.men.map((y) => y.melt),
        ])
          x.cut();
      umpireMelt.cut();
      options.onReplay?.(replaying);
    }
    if (back) frame(back.time, dt, real, true, back.round);
    else frame(real, dt);
    id = requestAnimationFrame(loop);
  });

  return {
    view(next) {
      v = next;
      now = null;
      around.reset();
      for (const team of [mine, theirs]) team.batterMelt.cut();
    },
    play(b) {
      // A new ball is a cut for the field; the batter and the bowler carry on.
      const fresh = !b || b.startAt !== now?.startAt;
      const ran = !!now?.ball && now.ball.runs > 0 && now.ball.runs < 4;
      now = b;
      if (fresh) {
        spinner = b?.spin ?? spinner;
        // He has to see the ball now.
        if (b && v === 'BAT') around.reset();
        held = null;
        errand = null;
        backs = null;
        for (const man of [...mine.men, ...theirs.men]) {
          man.melt.cut();
          man.yaw = Math.atan2(-man.home.x, CONTACT_Z - man.home.z);
        }
        for (const team of [mine, theirs]) {
          team.bowlerMelt.cut();
          team.partnerMelt.cut();
          if (ran) team.batterMelt.cut();
        }
      }
      if (!b) return 0;
      const p = b.path.at(-1) ?? [0, 0.7, CONTACT_Z];
      contact.set(p[0], p[1], p[2]);
      land(b);
      return over(b);
    },
    aim(l, spin = false) {
      aimed = l;
      spinner = spin;
    },
    ring(on) {
      rings = on;
    },
    overview(on) {
      if (above === on) return;
      above = on;
      aboveFrom = performance.now() / 1000;
      around.reset();
    },
    look: (yaw, pitch) => around.turn(yaw, pitch),
    zoom: (by) => around.zoom(by),
    screen: words,
    dispose() {
      cancelAnimationFrame(id);
      watcher.disconnect();
      scene.traverse((o) => {
        const x = o as Mesh;
        x.geometry?.dispose();
        for (const y of [x.material].flat()) {
          if (!y) continue;
          (y as MeshBasicMaterial).map?.dispose();
          y.dispose();
        }
      });
      probe.dispose();
      renderer.dispose();
    },
  };
}
