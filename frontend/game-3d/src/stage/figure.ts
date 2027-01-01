// A cricketer (docs/adr/0087, 0088): the shared body bent by its bones, with his hat or helmet, pads, gloves
// and bat. He takes up the frames of recorded
// movements (clip.ts); knees, and elbows with a bat, are worked out.
import {
  Bone as BoneNode,
  BoxGeometry,
  type BufferAttribute,
  type BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ARM, BONES, type Bone, type Kit, kitMaterial, REST } from './body';
import { type Frame, POINT, point } from './clip';
import { type Bat, PALM } from './moves';

export type { Kit } from './body';

const UP = new Vector3(0, 1, 0);
const [SX, SY, SZ] = REST.shoulder;
const THIGH = REST.hipY - REST.kneeY;
const SHIN = REST.kneeY - REST.ankleY;
const armRest = (s: number) => new Vector3(ARM.x * s, ARM.y, 0);
const PIVOT: Record<Bone, Vector3> = (() => {
  const at = (s: number, t: number) => new Vector3(SX * s, SY, SZ).addScaledVector(armRest(s), t);
  return {
    hips: new Vector3(0, REST.hips, 0),
    chest: new Vector3(0, REST.hips, 0),
    head: new Vector3(0, REST.neckY, 0),
    upperL: at(1, 0),
    upperR: at(-1, 0),
    foreL: at(1, REST.upper),
    foreR: at(-1, REST.upper),
    thighL: new Vector3(REST.hipX, REST.hipY, 0),
    thighR: new Vector3(-REST.hipX, REST.hipY, 0),
    shinL: new Vector3(REST.hipX, REST.kneeY, 0),
    shinR: new Vector3(-REST.hipX, REST.kneeY, 0),
    footL: new Vector3(REST.hipX, REST.ankleY, 0),
    footR: new Vector3(-REST.hipX, REST.ankleY, 0),
  };
})();

const mat = (color: string, roughness = 0.7, metalness = 0) =>
  new MeshStandardMaterial({ color, roughness, metalness });
const HEAD: [number, number, number] = [0, 1.76, -0.008];

/** A cap: a soft crown with six seams, higher in front, a button, and a long curved peak. */
const cap = () => {
  const crown = new SphereGeometry(0.1, 36, 14, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const p = crown.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const round = Math.atan2(x, z);
    const seam = 1 - 0.022 * Math.exp(-((Math.sin(round * 3) / 0.16) ** 2)) * Math.min(1, y / 0.02);
    // A little fuller in front, where the badge would be.
    const up = 0.103 * Math.min(1, y / 0.1) ** 0.9;
    const front = z > 0 ? 1 + 0.12 * (z / 0.1) : 1;
    p.setXYZ(i, x * 0.89 * seam, up * front, z * 1.21 * seam);
  }
  crown.computeVertexNormals();
  const peak = new CylinderGeometry(0.078, 0.078, 0.005, 28, 1, false, -Math.PI / 2, Math.PI);
  const q = peak.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < q.count; i++) {
    const [x, y, z] = [q.getX(i), q.getY(i), q.getZ(i)];
    // Bent down at the sides.
    q.setXYZ(i, x, y - (x / 0.078) ** 2 * 0.02, z * 1.3);
  }
  peak.computeVertexNormals();
  const top = HEAD[1] + 0.002;
  return mergeGeometries([
    crown.translate(HEAD[0], top, HEAD[2] + 0.004),
    new CylinderGeometry(0.0895, 0.0895, 0.018, 36, 1, true)
      .scale(1, 1, 1.36)
      .translate(HEAD[0], top, HEAD[2] + 0.004),
    new SphereGeometry(0.008, 8, 6).scale(1, 0.6, 1).translate(0, top + 0.104, HEAD[2]),
    peak.rotateX(0.24).translate(0, top + 0.004, HEAD[2] + 0.1),
  ]) as BufferGeometry;
};

/** Gold, for the badge of a cap or a helmet. */
const badge = () => mat('#f0b93a', 0.35, 0.5);

export class Cricketer {
  readonly group = new Group();
  private readonly bones = {} as Record<Bone, BoneNode>;
  private readonly body: SkinnedMesh;
  private readonly bat = new Group();
  private readonly m = new Matrix4();
  private held = false;
  private tall = 1;

  /** How tall and how broad he is, 1 as the figure was made. A general build: nobody's own. */
  build(tall: number, broad: number) {
    this.tall = tall;
    this.group.scale.setScalar(tall);
    for (const name of ['hips', 'chest', 'upperL', 'upperR', 'thighL', 'thighR'] as const)
      this.bones[name].scale.set(broad, 1, broad);
  }
  /** Where a point of his frame is drawn: he grows from the ground under him. */
  grown(f: Frame, p: Vector3): Vector3 {
    const [x, z, k] = [f[0] ?? 0, f[2] ?? 0, this.tall];
    return p.set(x + (p.x - x) * k, p.y * k, z + (p.z - z) * k);
  }

  /** `share`: a figure whose cloth this one wears too. */
  constructor(kit: Kit, shape: BufferGeometry, share?: Cricketer) {
    this.body = new SkinnedMesh(
      shape,
      share?.body.material ?? kitMaterial(kit, !kit.batter && !kit.bare),
    );
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.body.frustumCulled = false;
    const nodes = BONES.map((name) => {
      const b = new BoneNode();
      b.name = name;
      b.position.copy(PIVOT[name]);
      this.bones[name] = b;
      this.group.add(b);
      return b;
    });
    this.group.add(this.body);
    this.group.updateMatrixWorld(true);
    this.body.bind(new Skeleton(nodes), new Matrix4());

    /** Made round the resting body, then carried by a bone. */
    const wear = (bone: Bone, g: BufferGeometry, m: MeshStandardMaterial) => {
      const p = PIVOT[bone];
      const mesh = new Mesh(g.translate(-p.x, -p.y, -p.z), m);
      mesh.castShadow = true;
      this.bones[bone].add(mesh);
    };
    const trim = mat(kit.trim, 0.65);
    if (!kit.batter) {
      if (!kit.bare) {
        wear('head', cap(), trim);
        // The badge on the front of it.
        wear(
          'head',
          new CylinderGeometry(0.0165, 0.0165, 0.004, 20)
            .rotateX(Math.PI / 2 - 0.42)
            .translate(0, HEAD[1] + 0.045, HEAD[2] + 0.1235),
          badge(),
        );
      }
      if (!kit.keeper) return;
    }
    const shell = mat(kit.shirt, 0.24);
    const steel = mat('#3a4156', 0.35, 0.7);
    const white = mat('#eef0f3', 0.6);
    const soft = mat('#d5d9e0', 0.75);

    if (kit.batter) {
      // The helmet: a deep shell with ear pieces, a peak, vents and a grille.
      const [hx, hy, hz] = HEAD;
      wear(
        'head',
        mergeGeometries([
          new SphereGeometry(0.128, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.5)
            .scale(0.88, 1.02, 1.02)
            .translate(hx, hy + 0.005, hz),
          new CylinderGeometry(0.1127, 0.108, 0.07, 32, 1, true, Math.PI * 0.42, Math.PI * 1.16)
            .scale(1, 1, 1.16)
            .translate(hx, hy - 0.03, hz),
          new CylinderGeometry(0.106, 0.106, 0.01, 28, 1, false, -1.35, 2.7)
            .scale(1, 1, 0.92)
            .rotateX(0.13)
            .translate(0, hy + 0.012, hz + 0.075),
        ]) as BufferGeometry,
        shell,
      );
      wear(
        'head',
        mergeGeometries([
          new TorusGeometry(0.1135, 0.005, 8, 40)
            .rotateX(Math.PI / 2)
            .scale(1, 1, 1.15)
            .translate(hx, hy + 0.006, hz),
          ...[-0.03, 0, 0.03].map((x) =>
            new CapsuleGeometry(0.004, 0.05, 3, 6)
              .rotateX(Math.PI / 2 - 0.35)
              .translate(x, hy + 0.13 - Math.abs(x) * 0.25, hz + 0.02),
          ),
        ]) as BufferGeometry,
        trim,
      );
      wear(
        'head',
        new CylinderGeometry(0.0155, 0.0155, 0.005, 20)
          .rotateX(Math.PI / 2 - 0.5)
          .translate(hx, hy + 0.066, hz + 0.1165),
        badge(),
      );
      const bars = [-0.035, -0.062, -0.09].map((y, i) =>
        new TorusGeometry(0.108 - i * 0.004, 0.0032, 6, 26, Math.PI)
          .rotateX(Math.PI / 2)
          .scale(1, 1, 1.32)
          .translate(0, hy + y, hz + 0.012),
      );
      const posts = [-0.055, 0.055].map((x) =>
        new CylinderGeometry(0.003, 0.003, 0.105, 6).translate(x, hy - 0.043, hz + 0.137),
      );
      wear('head', mergeGeometries([...bars, ...posts]) as BufferGeometry, steel);
    }
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const x = 0.102 * s;
      // Pads: seven canes, a knee roll, a top flap, and straps round the back.
      const face = new Shape();
      face.moveTo(-0.088, 0.1);
      face.quadraticCurveTo(0, 0.062, 0.088, 0.1);
      face.lineTo(0.098, 0.5);
      face.quadraticCurveTo(0.1, 0.66, 0.035, 0.675);
      face.lineTo(-0.035, 0.675);
      face.quadraticCurveTo(-0.1, 0.66, -0.098, 0.5);
      const bend = (g: BufferGeometry) => {
        // Wrapped round the leg.
        const p = g.getAttribute('position') as BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const [a, r] = [p.getX(i) / 0.088, 0.072 + p.getZ(i)];
          p.setXYZ(i, Math.sin(a) * r * 1.08, p.getY(i), Math.cos(a) * r);
        }
        g.computeVertexNormals();
        return g;
      };
      const plain = (g: BufferGeometry) => {
        const f = g.index ? g.toNonIndexed() : g;
        f.deleteAttribute('uv');
        return f;
      };
      const back = bend(
        new ExtrudeGeometry(face, {
          depth: 0.014,
          bevelEnabled: true,
          bevelSize: 0.006,
          bevelThickness: 0.006,
          bevelSegments: 2,
          curveSegments: 10,
        }),
      );
      const canes = [-3, -2, -1, 0, 1, 2, 3].map((i) =>
        bend(new CapsuleGeometry(0.0125, 0.33, 4, 10).translate(i * 0.0262, 0.292, 0.021)),
      );
      const roll = (y: number, r: number, w: number) =>
        bend(new CapsuleGeometry(r, w, 4, 10, 8).rotateZ(Math.PI / 2).translate(0, y, 0.022));
      const pad = [back, ...canes, roll(0.495, 0.024, 0.13), roll(0.545, 0.024, 0.13)];
      wear(
        `shin${side}`,
        (mergeGeometries(pad.map(plain)) as BufferGeometry).translate(x, 0, 0),
        white,
      );
      wear(
        `shin${side}`,
        (
          mergeGeometries(
            [0.17, 0.31, 0.43].map((y) =>
              new CylinderGeometry(
                0.076,
                0.074,
                0.028,
                20,
                1,
                true,
                Math.PI * 0.45,
                Math.PI * 1.1,
              ).translate(0, y, -0.004),
            ),
          ) as BufferGeometry
        ).translate(x, 0, 0),
        trim,
      );
      // The gloves are part of the body; here their cuffs.
      const along = new Quaternion().setFromUnitVectors(UP, armRest(s));
      const wrist = PIVOT[`fore${side}`].clone().addScaledVector(armRest(s), REST.fore);
      const put = (g: BufferGeometry) => g.applyQuaternion(along).translate(...wrist.toArray());
      wear(
        `fore${side}`,
        put(new CylinderGeometry(0.041, 0.046, 0.055, 18).translate(0, -0.012, 0)),
        soft,
      );
      wear(
        `fore${side}`,
        put(new CylinderGeometry(0.0445, 0.0455, 0.014, 18).translate(0, -0.012, 0)),
        trim,
      );
    }

    if (!kit.batter) return;
    // The bat hangs from its grip down -y: rubber grip, splice, a blade with swell and a rounded toe.
    const handle = new Mesh(
      mergeGeometries([
        new CylinderGeometry(0.0175, 0.0175, 0.33, 14).translate(0, -0.1, 0),
        ...Array.from({ length: 16 }, (_, i) =>
          new TorusGeometry(0.0175, 0.0022, 5, 14)
            .rotateX(Math.PI / 2)
            .translate(0, 0.05 - i * 0.017, 0),
        ),
        new SphereGeometry(0.021, 12, 8).scale(1, 0.5, 1).translate(0, 0.066, 0),
      ]) as BufferGeometry,
      trim,
    );
    const outline = new Shape();
    outline.moveTo(-0.018, -0.2);
    outline.quadraticCurveTo(-0.054, -0.25, -0.054, -0.31);
    outline.lineTo(-0.054, -0.775);
    outline.quadraticCurveTo(-0.05, -0.81, 0, -0.812);
    outline.quadraticCurveTo(0.05, -0.81, 0.054, -0.775);
    outline.lineTo(0.054, -0.31);
    outline.quadraticCurveTo(0.054, -0.25, 0.018, -0.2);
    const blade = new ExtrudeGeometry(outline, {
      depth: 0.018,
      bevelEnabled: true,
      bevelSize: 0.004,
      bevelThickness: 0.005,
      bevelSegments: 3,
      curveSegments: 10,
    }).translate(0, 0, -0.004);
    const swell = new LatheGeometry(
      [
        new Vector2(0.001, -0.8),
        new Vector2(0.03, -0.76),
        new Vector2(0.044, -0.64),
        new Vector2(0.032, -0.42),
        new Vector2(0.018, -0.24),
        new Vector2(0.001, -0.2),
      ],
      18,
    ).scale(1, 1, 0.7);
    const wood = mat('#dcb87c', 0.5);
    this.bat.add(
      handle,
      new Mesh(blade, wood),
      new Mesh(swell, wood),
      new Mesh(new BoxGeometry(0.08, 0.2, 0.002).translate(0, -0.44, 0.0195), shell),
      new Mesh(new BoxGeometry(0.08, 0.03, 0.0025).translate(0, -0.41, 0.0195), trim),
      new Mesh(new CylinderGeometry(0.0235, 0.0235, 0.09, 14).translate(0, -0.27, -0.012), shell),
    );
    this.bat.traverse((o) => {
      o.castShadow = true;
    });
    this.group.add(this.bat);
  }

  /** What is on the back of his shirt: his name, and below it something short. */
  print(name: string, big: string) {
    const m = this.body.material as MeshStandardMaterial;
    (m.userData.print as (name: string, big: string) => void)(name.toUpperCase(), big);
  }

  private turn(bone: Bone, x: Vector3, y: Vector3, z: Vector3) {
    this.m.makeBasis(x, y, z);
    return this.bones[bone].quaternion.setFromRotationMatrix(this.m);
  }

  /** A limb turned the shortest way from where it rests on its parent. */
  private swing(bone: Bone, parent: Quaternion, rest: Vector3, from: Vector3, to: Vector3) {
    const now = to.clone().sub(from).normalize();
    const q = new Quaternion().setFromUnitVectors(rest.clone().applyQuaternion(parent), now);
    const b = this.bones[bone];
    b.position.copy(from);
    return b.quaternion.copy(q).multiply(parent);
  }

  private joint(from: Vector3, to: Vector3, l1: number, l2: number, bend: Vector3) {
    const d = new Vector3().subVectors(to, from);
    const len = Math.min(l1 + l2 - 0.004, Math.max(0.06, d.length()));
    d.normalize();
    to.copy(from).addScaledVector(d, len);
    const along = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
    const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const side = bend.clone().addScaledVector(d, -bend.dot(d));
    if (side.lengthSq() < 1e-5) side.set(0, -1, 0);
    side.normalize();
    return from.clone().addScaledVector(d, along).addScaledVector(side, out);
  }

  /** Takes up a frame. With a bat, both hands go to it. */
  pose(f: Frame, look: Vector3, bat?: Bat) {
    const P = (k: keyof typeof POINT) => point(f, POINT[k]);
    const hips = P('hips');
    this.group.position.set(hips.x * (1 - this.tall), 0, hips.z * (1 - this.tall));
    const spine = P('neck').sub(hips).normalize();
    const left = P('shoulderL').sub(P('shoulderR'));
    left.addScaledVector(spine, -left.dot(spine)).normalize();
    const front = new Vector3().crossVectors(left, spine);
    const chestQ = this.turn('chest', left, spine, front).clone();
    this.bones.chest.position.copy(hips);
    // The hips lean half as much as the back.
    // Upside down, in a roll, they go with it.
    const up = spine.clone().addScaledVector(UP, Math.max(0, spine.y)).normalize();
    const hipL = P('hipL').sub(P('hipR'));
    hipL.addScaledVector(up, -hipL.dot(up)).normalize();
    const hipQ = this.turn('hips', hipL, up, new Vector3().crossVectors(hipL, up)).clone();
    this.bones.hips.position.copy(hips);

    const neck = hips.clone().addScaledVector(spine, REST.neckY - REST.hips);
    const gaze = look.clone().sub(neck).normalize();
    gaze.y = Math.max(-0.6, Math.min(0.7, gaze.y));
    // No further round than a neck goes.
    const ahead = front.clone().setY(0).normalize();
    const flat = gaze.clone().setY(0).normalize();
    const round = Math.acos(Math.max(-1, Math.min(1, flat.dot(ahead))));
    const most = 1.35;
    if (round > most) {
      const sign = Math.sign(new Vector3().crossVectors(ahead, flat).y) || 1;
      ahead.applyAxisAngle(UP, sign * most);
      gaze.set(ahead.x, gaze.y, ahead.z);
    }
    gaze.normalize();
    const hx = new Vector3().crossVectors(UP, gaze).normalize();
    this.turn('head', hx, new Vector3().crossVectors(gaze, hx), gaze);
    // Bent far over he looks where his chest does.
    const over = Math.min(1, Math.max(0, (0.55 - spine.y) / 0.35));
    if (over > 0) this.bones.head.quaternion.slerp(chestQ, over);
    this.bones.head.position.copy(neck);

    for (const [side, s] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const shoulder = hips
        .clone()
        .addScaledVector(spine, SY - REST.hips)
        .addScaledVector(left, SX * s);
      let elbow = P(`elbow${side}`);
      let hand = P(`wrist${side}`);
      // The top hand: the left one, or a left-hander's right one.
      const top = bat?.left ? -s : s;
      if (bat && !(bat.one && top === 1)) {
        hand = bat.grip.clone().addScaledVector(bat.dir, top === 1 || bat.one ? 0 : 0.105);
        elbow = this.joint(
          shoulder,
          hand,
          REST.upper,
          REST.fore + PALM,
          elbow.sub(shoulder).addScaledVector(UP, -0.05),
        );
      }
      const upperQ = this.swing(`upper${side}`, chestQ, armRest(s), shoulder, elbow).clone();
      this.swing(`fore${side}`, upperQ, armRest(s), elbow, hand);

      const hip = hips.clone().addScaledVector(hipL, REST.hipX * s);
      const hipUp = new Vector3(0, 1, 0).applyQuaternion(hipQ);
      hip.addScaledVector(hipUp, REST.hipY - REST.hips);
      const ankle = P(`ankle${side}`);
      const toe = P(`toe${side}`).sub(ankle).normalize();
      const bend = P(`knee${side}`).sub(hip).addScaledVector(toe, 0.05);
      const knee = this.joint(hip, ankle, THIGH, SHIN, bend);
      const down = new Vector3(0, -1, 0);
      const thighQ = this.swing(`thigh${side}`, hipQ, down, hip, knee).clone();
      this.swing(`shin${side}`, thighQ, down, knee, ankle);
      const across = new Vector3().crossVectors(UP, toe);
      if (across.lengthSq() < 0.02) across.copy(hipL).addScaledVector(toe, -hipL.dot(toe));
      across.normalize();
      this.turn(`foot${side}`, across, new Vector3().crossVectors(toe, across), toe);
      this.bones[`foot${side}`].position.copy(ankle);
    }
    if (bat) {
      const handle = bat.dir.clone().negate();
      // The face towards the bowler, or where the swing goes.
      const face = new Vector3(0, 0, -1).addScaledVector(handle, handle.z);
      if (face.lengthSq() < 0.05) face.set(0, 1, 0).addScaledVector(handle, -handle.y);
      face.normalize();
      this.m.makeBasis(new Vector3().crossVectors(handle, face), handle, face);
      const q = new Quaternion().setFromRotationMatrix(this.m);
      // Never a sudden twist in the hands.
      if (this.held) this.bat.quaternion.slerp(q, 0.65);
      else this.bat.quaternion.copy(q);
      this.held = true;
      // The blade itself is where it must be, however the twist lags.
      const now = new Vector3(0, 1, 0).applyQuaternion(this.bat.quaternion);
      this.bat.quaternion.premultiply(new Quaternion().setFromUnitVectors(now, handle));
      this.bat.position.copy(bat.grip);
    }
  }
}
