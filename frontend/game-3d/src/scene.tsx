// The spike's 3D scene (ROADMAP P6-01; README "60 fps 3D next to a React HUD"): one stadium, one
// pitch, two CC0 characters and the ball. Per-frame work reads a mutable LiveState through refs in
// useFrame; React state is never touched per frame. The ball follows the path the server sent,
// placed by the server's clock; after contact it goes where the result says.
import { Canvas, useFrame, useLoader } from '@react-three/fiber';
import { Suspense, useMemo, useRef } from 'react';
import {
  AnimationMixer,
  Box3,
  Color,
  DoubleSide,
  type Group,
  type Mesh,
  type Object3D,
  Vector2,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { FrameStats } from './fps';

export const ROBOT_URL = '/3d/robot-expressive.glb';
/** The batter's stumps (z) and where the release happens (z = 0), as in @arena/cricket-physics. */
const STUMPS_Z = 18.9;
const BOWLER_STUMPS_Z = STUMPS_Z - 20.12;

export interface LiveState {
  serverNow: () => number;
  delivery: {
    no: number;
    releaseAt: number;
    contactAt: number;
    path: Array<[number, number, number]>;
  } | null;
  result: {
    no: number;
    runs: number;
    out: boolean;
    how: 'BOWLED' | 'CAUGHT' | null;
    directionDeg: number;
    judgement: string;
  } | null;
  /** Server time of the batter's press, for his swing. */
  pressAt: number | null;
  stats: FrameStats;
  recording: boolean;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function Ball({ live }: { live: LiveState }) {
  const ref = useRef<Mesh>(null);
  const v = useMemo(() => new Vector3(), []);
  useFrame(() => {
    const m = ref.current;
    const d = live.delivery;
    if (!m) return;
    if (!d) {
      m.visible = false;
      return;
    }
    const now = live.serverNow();
    m.visible = now >= d.releaseAt - 50;
    const path = d.path;
    const last = path.at(-1) as [number, number, number];
    if (now <= d.contactAt) {
      const f = Math.max(0, (now - d.releaseAt) / (d.contactAt - d.releaseAt)) * (path.length - 1);
      const i = Math.min(path.length - 2, Math.floor(f));
      const a = path[i] as [number, number, number];
      const b = path[i + 1] as [number, number, number];
      const t = f - i;
      v.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t));
    } else {
      const s = Math.min(1, (now - d.contactAt) / 1500);
      const r = live.result && live.result.no === d.no ? live.result : null;
      if (!r || r.judgement === 'MISSED') {
        // Left alone: on to the keeper, or into the stumps.
        const endZ = r?.how === 'BOWLED' ? STUMPS_Z : STUMPS_Z + 3;
        v.set(last[0], lerp(last[1], r?.how === 'BOWLED' ? 0.4 : 0.8, s), lerp(last[2], endZ, s));
      } else {
        const a = (r.directionDeg * Math.PI) / 180;
        const dist = { 0: 6, 1: 22, 2: 35, 3: 45, 4: 66, 6: 75 }[r.runs as 0] ?? 10;
        const x = last[0] + Math.sin(a) * dist * s;
        const z = last[2] - Math.cos(a) * dist * s;
        const height = r.runs === 6 ? 18 : r.out ? 12 : 1.5;
        v.set(x, Math.max(0.04, last[1] + 4 * height * s * (1 - s)), z);
      }
    }
    m.position.copy(v);
  });
  return (
    <mesh ref={ref} visible={false}>
      <sphereGeometry args={[0.07, 12, 8]} />
      <meshStandardMaterial color="#c62828" roughness={0.4} />
    </mesh>
  );
}

function useRobot(tint: string) {
  const gltf = useLoader(GLTFLoader, ROBOT_URL);
  return useMemo(() => {
    const root = cloneSkinned(gltf.scene) as Group;
    // The model's armature carries its own scale: measure in world units, from the skinned pose.
    root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(root, true);
    const scale = 1.8 / (box.max.y - box.min.y);
    root.scale.setScalar(scale);
    root.traverse((o: Object3D) => {
      const mesh = o as Mesh;
      if (mesh.isMesh && !Array.isArray(mesh.material) && 'color' in mesh.material) {
        const mat = mesh.material.clone() as typeof mesh.material & { color: Color };
        if (mat.name.toLowerCase().includes('main')) mat.color = new Color(tint);
        mesh.material = mat;
      }
    });
    const mixer = new AnimationMixer(root);
    const action = (name: string) => {
      const clip = gltf.animations.find((c) => c.name === name);
      return clip ? mixer.clipAction(clip) : null;
    };
    return { root, mixer, action };
  }, [gltf, tint]);
}

type Robot = ReturnType<typeof useRobot>;
function play(r: Robot, name: string, once = false) {
  const a = r.action(name);
  if (!a || a.isRunning()) return;
  r.mixer.stopAllAction();
  a.reset();
  a.clampWhenFinished = once;
  a.setLoop(once ? 2200 : 2201, once ? 1 : Number.POSITIVE_INFINITY); // LoopOnce : LoopRepeat
  a.play();
}

function Bowler({ live }: { live: LiveState }) {
  const r = useRobot('#1e88e5');
  useFrame((_, dt) => {
    const d = live.delivery;
    const now = live.serverNow();
    let z = BOWLER_STUMPS_Z - 1;
    if (d) {
      const runStart = d.releaseAt - 1600;
      if (now < runStart) play(r, 'Idle');
      else if (now < d.releaseAt - 250) {
        z = lerp(BOWLER_STUMPS_Z - 14, BOWLER_STUMPS_Z - 0.4, (now - runStart) / 1350);
        play(r, 'Running');
      } else if (now < d.releaseAt + 700) {
        z = BOWLER_STUMPS_Z - 0.4;
        play(r, 'Punch', true);
      } else play(r, 'Idle');
    } else play(r, 'Idle');
    r.root.position.set(-0.6, 0, z);
    r.mixer.update(dt);
  });
  return <primitive object={r.root} />;
}

function Batter({ live }: { live: LiveState }) {
  const r = useRobot('#fb8c00');
  useFrame((_, dt) => {
    const now = live.serverNow();
    if (live.pressAt !== null && now - live.pressAt < 700) play(r, 'Punch', true);
    else play(r, 'Idle');
    r.mixer.update(dt);
  });
  return (
    <primitive object={r.root} position={[0.45, 0, STUMPS_Z - 1.2]} rotation={[0, Math.PI, 0]} />
  );
}

function Stumps({ z }: { z: number }) {
  return (
    <group position={[0, 0, z]}>
      {[-0.11, 0, 0.11].map((x) => (
        <mesh key={x} position={[x, 0.36, 0]}>
          <cylinderGeometry args={[0.018, 0.018, 0.72, 8]} />
          <meshStandardMaterial color="#f5ecd7" />
        </mesh>
      ))}
    </group>
  );
}

function Ground() {
  const stands = useMemo(
    () => [
      new Vector2(76, 0),
      new Vector2(80, 4),
      new Vector2(86, 4.5),
      new Vector2(94, 12),
      new Vector2(98, 12.5),
      new Vector2(106, 22),
    ],
    [],
  );
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 8.84]}>
        <circleGeometry args={[78, 64]} />
        <meshStandardMaterial color="#2e7d32" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 8.84]}>
        <ringGeometry args={[25, 27.5, 64]} />
        <meshBasicMaterial color="#e8f5e9" transparent opacity={0.25} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 8.84]}>
        <torusGeometry args={[65, 0.12, 6, 96]} />
        <meshStandardMaterial color="#eeeeee" />
      </mesh>
      {/* The pitch and its creases. */}
      <mesh position={[0, 0.01, 8.84]}>
        <boxGeometry args={[3.05, 0.02, 20.12]} />
        <meshStandardMaterial color="#c8b27d" />
      </mesh>
      {[STUMPS_Z - 1.22, BOWLER_STUMPS_Z + 1.22].map((z) => (
        <mesh key={z} position={[0, 0.025, z]}>
          <boxGeometry args={[3.05, 0.005, 0.05]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      ))}
      <Stumps z={STUMPS_Z} />
      <Stumps z={BOWLER_STUMPS_Z} />
      <mesh position={[0, 0, 8.84]}>
        <latheGeometry args={[stands, 64]} />
        <meshStandardMaterial color="#546e7a" side={DoubleSide} />
      </mesh>
      {[45, 135, 225, 315].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return (
          <group key={deg} position={[Math.sin(a) * 100, 0, 8.84 + Math.cos(a) * 100]}>
            <mesh position={[0, 20, 0]}>
              <cylinderGeometry args={[0.6, 0.8, 40, 8]} />
              <meshStandardMaterial color="#90a4ae" />
            </mesh>
            <mesh position={[0, 41, 0]}>
              <boxGeometry args={[8, 4, 1]} />
              <meshBasicMaterial color="#fffde7" />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function Meter({ live }: { live: LiveState }) {
  useFrame((_, dt) => {
    if (live.recording) live.stats.add(dt * 1000);
  });
  return null;
}

export function SpikeScene({
  live,
  onRenderer,
}: {
  live: LiveState;
  /** The GPU's name, for the frame-rate report. */
  onRenderer?: (name: string) => void;
}) {
  return (
    <Canvas
      dpr={[1, 1.5]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      camera={{ position: [0, 9, BOWLER_STUMPS_Z - 22], fov: 38, near: 0.5, far: 400 }}
      onCreated={({ camera, gl }) => {
        camera.lookAt(0, 0.5, STUMPS_Z - 2);
        const ctx = gl.getContext();
        const info = ctx.getExtension('WEBGL_debug_renderer_info');
        onRenderer?.(
          String(
            info ? ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER),
          ),
        );
      }}
      style={{ position: 'absolute', inset: 0 }}
      data-testid="spike-canvas"
    >
      <color attach="background" args={['#0b1d3a']} />
      <hemisphereLight args={['#dfe9ff', '#2e7d32', 0.9]} />
      <directionalLight position={[20, 40, -10]} intensity={1.6} />
      <Ground />
      <Ball live={live} />
      <Suspense fallback={null}>
        <Bowler live={live} />
        <Batter live={live} />
      </Suspense>
      <Meter live={live} />
    </Canvas>
  );
}
