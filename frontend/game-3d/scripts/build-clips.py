"""Turns motion capture recordings into src/stage/clips.ts (docs/adr/0089).

    python3 scripts/build-clips.py <folder with the .bvh files>

The recordings are from the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu), in Bruce Hahne's
BVH conversion (github.com/una-dinosauria/cmu-mocap); see assets/LICENSES.md. Needs numpy only.
The bowling action and the cover drive are animations from Cosindra's MotionSmith library, made there from a description.
"""
import base64
import hashlib
import sys
from pathlib import Path

import numpy as np

# name: file, first and last frame (120 a second), the frame that matters, every n-th kept, facing.
# Facing: degrees to turn by, or 'chest'/'travel': turned so that this points down +z.
CLIPS = {
    # The batter's first three share one place, the drive's contact.
    "stance": ("64_01", 30, 150, 332, 4, 0),
    "lift": ("64_01", 150, 262, 332, 3, 0),
    "drive": ("64_01", 296, 420, 332, 2, 0),
    "pull": ("124_07", 312, 440, 340, 2, 180),
    "drive2": ("64_09", 274, 400, 310, 2, 0),
    "pull2": ("124_07", 990, 1120, 1018, 2, 180),
    "push": ("124_08", 250, 362, 292, 2, 180),
    "stand": ("77_02", 160, 400, 160, 8, "chest"),
    "wait": ("124_01", 40, 160, 40, 4, "chest"),
    "bowl": ("124_01", 380, 512, 437, 2, 20),
    "run": ("09_01", 22, 0, 50, 2, "travel"),
    "walk": ("07_01", 18, 0, 30, 3, "travel"),
    "dive": ("127_23", 30, 232, 84, 2, "travel"),
    "sad": ("82_10", 200, 0, 215, 3, "travel"),
    # Two people, recorded together.
    "fiveA": ("20_11", 40, 225, 143, 3, "travel"),
    "fiveB": ("21_11", 40, 225, 143, 3, "fiveA"),
    "ready": ("102_23", 252, 292, 252, 4, "chest"),
    "catch": ("34_01", 280, 400, 318, 3, "chest"),
    "pickup": ("111_17", 60, 330, 190, 5, "chest"),
    "cheer": ("79_69", 112, 660, 144, 4, "chest"),
}
LOOPS = ("run", "walk", "sad")
# Another skeleton, 30 frames a second in centimetres. It is played faster, and the ground it covers is
# stretched: a fast bowler runs in at more than it did (docs/adr/0104). The cover drive as it is (0105).
OTHER = {
    "over": ("cosindra_bowl", 26, 214, 131, 2, -8),
    "cover": ("cosindra_drive", 84, 206, 116, 2, 90),
}
OTHER_PACE = {"over": 1.3, "cover": 1.2}
OTHER_GROUND = {"over": 1.25, "cover": 1}
OTHER_NAMES = {
    "LeftUpLeg": "LeftLeg", "LeftLeg": "LeftShin", "RightUpLeg": "RightLeg", "RightLeg": "RightShin",
    "Neck": "Neck1",
}
# The game's own skeleton (src/stage/body.ts), metres.
HIPS, HIP_X, HIP_Y, KNEE, ANKLE = 0.99, 0.095, 0.95, 0.51, 0.09
SHOULDER_X, SHOULDER_Y, UPPER, FORE, NECK = 0.185, 1.46, 0.29, 0.26, 1.59
THIGH, SHIN = HIP_Y - KNEE, KNEE - ANKLE


def load(path, scale=0.0254 / 0.45):
    lines = Path(path).read_text().split("\n")
    names, parents, offsets, channels, stack, i = [], [], [], [], [], 0
    while not lines[i].strip().startswith("MOTION"):
        t = lines[i].split()
        if t and t[0] in ("ROOT", "JOINT", "End"):
            parents.append(stack[-1] if stack else -1)
            names.append(t[1] if t[0] != "End" else f"End{len(names)}")
            current = len(names) - 1
        elif t and t[0] == "{":
            stack.append(current)
        elif t and t[0] == "}":
            stack.pop()
        elif t and t[0] == "OFFSET":
            offsets.append([float(x) for x in t[1:4]])
            channels.append([])
        elif t and t[0] == "CHANNELS":
            channels[-1] = t[2:]
        i += 1
    count = int(lines[i + 1].split()[1])
    motion = np.array([[float(x) for x in l.split()] for l in lines[i + 3 : i + 3 + count]])
    n = len(motion)
    at, turn, c = {}, {}, 0
    for j, name in enumerate(names):
        r, p = np.repeat(np.eye(3)[None], n, 0), np.repeat(np.array(offsets[j])[None], n, 0)
        for ch in channels[j]:
            v = motion[:, c]
            c += 1
            axis = "XYZ".index(ch[0])
            if ch.endswith("position"):
                if parents[j] < 0 or names[j] == "Hips":
                    p[:, axis] = v
                continue
            a, b = (axis + 1) % 3, (axis + 2) % 3
            m = np.zeros((n, 3, 3))
            m[:, axis, axis] = 1
            m[:, a, a] = m[:, b, b] = np.cos(np.radians(v))
            m[:, b, a] = np.sin(np.radians(v))
            m[:, a, b] = -m[:, b, a]
            r = r @ m
        if parents[j] < 0:
            at[name], turn[name] = p, r
        else:
            q = names[parents[j]]
            at[name] = at[q] + np.einsum("nij,nj->ni", turn[q], p)
            turn[name] = turn[q] @ r
    return {k: v * scale for k, v in at.items()}


unit = lambda v: v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))


def smooth(a, passes=2):
    for _ in range(passes):
        a = np.concatenate([a[:1], (a[:-2] + 2 * a[1:-1] + a[2:]) / 4, a[-1:]])
    return a


def fit(src):
    """The recording's directions on the game's bones; the feet where they were, to scale."""
    s = {k: smooth(v) for k, v in src.items()}
    leg = np.median(
        np.linalg.norm(s["LeftUpLeg"] - s["LeftLeg"], axis=1)
        + np.linalg.norm(s["LeftLeg"] - s["LeftFoot"], axis=1)
    )
    k = (THIGH + SHIN) / leg
    low = np.minimum(s["LeftFoot"][:, 1], s["RightFoot"][:, 1])
    ground = np.percentile(low, 5)
    lift = lambda p: p * k + np.array([0, ANKLE - ground * k, 0])
    hips = lift((s["LeftUpLeg"] + s["RightUpLeg"]) / 2) + [0, HIPS - HIP_Y, 0]
    out = [hips]
    left = unit(s["LeftUpLeg"] - s["RightUpLeg"])
    spine = unit(s["Neck"] - (s["LeftUpLeg"] + s["RightUpLeg"]) / 2)
    out += [hips + left * HIP_X, hips - left * HIP_X]
    knees, ankles, toes = [], [], []
    for side, sign in (("Left", 1), ("Right", -1)):
        hip = hips + left * HIP_X * sign - [0, HIPS - HIP_Y, 0]
        ankle = lift(s[f"{side}Foot"])
        reach = ankle - hip
        length = np.clip(np.linalg.norm(reach, axis=1, keepdims=True), 0.2, THIGH + SHIN - 0.004)
        d = unit(reach)
        ankle = hip + d * length
        along = (THIGH**2 - SHIN**2 + length**2) / (2 * length)
        bend = s[f"{side}Leg"] - s[f"{side}UpLeg"]
        toe = unit(s[f"{side}ToeBase"] - s[f"{side}Foot"])
        flat = unit(toe * [1, 0, 1])
        bend = bend + 0.02 * flat
        bend = unit(bend - d * np.sum(bend * d, axis=1, keepdims=True))
        knees.append(hip + d * along + bend * np.sqrt(np.maximum(0, THIGH**2 - along**2)))
        ankles.append(ankle)
        planted = np.percentile(toe[:, 1], 60)
        pitch = np.arcsin(np.clip(toe[:, 1:2], -1, 1)) - np.arcsin(planted)
        toes.append(ankle + 0.15 * (flat * np.cos(pitch) + np.array([0, 1, 0]) * np.sin(pitch)))
    out += [*knees, *ankles, *toes]
    out.append(hips + spine * (NECK - HIPS))
    across = s["LeftArm"] - s["RightArm"]
    across = unit(across - spine * np.sum(across * spine, axis=1, keepdims=True))
    shoulders, elbows, wrists = [], [], []
    for side, sign in (("Left", 1), ("Right", -1)):
        shoulder = hips + spine * (SHOULDER_Y - HIPS) + across * SHOULDER_X * sign
        elbow = shoulder + unit(s[f"{side}ForeArm"] - s[f"{side}Arm"]) * UPPER
        shoulders.append(shoulder)
        elbows.append(elbow)
        wrists.append(elbow + unit(s[f"{side}Hand"] - s[f"{side}ForeArm"]) * FORE)
    out += [*shoulders, *elbows, *wrists]
    return np.stack(out, 1)  # frames x 16 x 3


def load_other(path, ground):
    """The other skeleton with our names, at 120 frames a second, further along the ground."""
    at = load(path, 0.01)
    s = {k: at[OTHER_NAMES.get(k, k)] for k in (
        "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
        "Neck", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand",
    )}
    n = len(s["Neck"])
    at4 = np.arange(0, n - 1 + 1e-9, 0.25)
    k = np.minimum(at4.astype(int), n - 2)
    u = (at4 - k)[:, None]

    def finer(a):
        g = np.gradient(a, axis=0)
        return (a[k] * (2 * u**3 - 3 * u**2 + 1) + g[k] * (u**3 - 2 * u**2 + u)
                + a[k + 1] * (3 * u**2 - 2 * u**3) + g[k + 1] * (u**3 - u**2))

    s = {name: finer(v) for name, v in s.items()}
    z = ((s["LeftUpLeg"] + s["RightUpLeg"]) / 2)[:, 2]
    more = ground - 1
    feet = {f"{a}{b}": s[f"{a}Foot"][:, 2] * more for a in ("Left", "Right") for b in ("Foot", "ToeBase")}
    knees = {f"{a}Leg": (s[f"{a}Foot"][:, 2] + z) / 2 * more for a in ("Left", "Right")}
    for name, v in s.items():
        v[:, 2] += feet.get(name, knees.get(name, z * more))
    return s


def turned(p, deg):
    a = np.radians(deg)
    return p @ np.array([[np.cos(a), 0, -np.sin(a)], [0, 1, 0], [np.sin(a), 0, np.cos(a)]])


folder = Path(sys.argv[1])
rows, sums = [], []
placed = {}
for name, (file, first, last, key, step, face) in {**CLIPS, **OTHER}.items():
    other = name in OTHER
    path = folder / f"{file}.bvh"
    p = fit(load_other(path, OTHER_GROUND[name]) if other else load(path))
    rate = 120 * OTHER_PACE.get(name, 1)
    if name in LOOPS:
        # A whole stride: the later frame most like the first.
        shape = p - p[:, :1]
        like = [np.abs(shape[f] - shape[first]).mean() for f in range(first + 60, min(first + 170, len(p) - 2))]
        last = first + 60 + int(np.argmin(like))
    part = p[first : last + 1]
    if face == "travel":
        d = part[-1, 0] - part[0, 0]
        face = -np.degrees(np.arctan2(d[0], d[2]))
    elif face == "chest":
        left = (part[:, 10] - part[:, 11]).mean(0)
        face = -np.degrees(np.arctan2(-left[2], left[0]))
    partner = face if face in CLIPS else None
    if partner:
        face = placed[partner][0]
    part = turned(part, face)
    at_key = turned(p[key : key + 1], face)[0]
    origin = at_key[0] * [1, 0, 1]
    if partner:
        # Their right hands meet at the moment that matters.
        origin = (at_key[15] - placed[partner][1]) * [1, 0, 1]
    placed[name] = (face, at_key[15] - origin)
    part = part - origin
    stride = 0.0
    if name in LOOPS:
        # In place and closed: the end runs into the beginning.
        stride = float(part[-1, 0, 2] - part[0, 0, 2])
        t = np.linspace(0, 1, len(part))[:, None, None]
        part = part - part[:1, :1] * [1, 0, 1] - t * np.array([part[-1, 0, 0] - part[0, 0, 0], 0, stride])
        part = part - t * (part[-1:] - part[:1])
    kept = part[::step]
    data = base64.b64encode(np.round(kept * 1000).astype("<i2").tobytes()).decode()
    rows.append(
        f"  {name}: {{ fps: {rate / step:g}, frames: {len(kept)}, key: {(key - first) / rate:.4f}, "
        f"stride: {stride:.3f}, data: '{data}' }},"
    )
    print(f"{name:8} {len(kept):4} frames {len(kept) * step / 120:.2f} s turn {face:.0f} stride {stride:.2f}")
    sums.append((file, hashlib.sha256((folder / f"{file}.bvh").read_bytes()).hexdigest()))
Path(__file__).parent.parent.joinpath("src/stage/clips.ts").write_text(
    "// Written by scripts/build-clips.py: do not edit. Movements of real people from the CMU Graphics Lab Motion\n"
    "// Capture Database, and two of Cosindra's (assets/LICENSES.md), fitted to the game's skeleton: 16 points a frame, millimetres.\n"
    "export const CLIP_DATA = {\n" + "\n".join(rows) + "\n} as const;\n"
)
for file, digest in dict(sums).items():
    print(f"| `{file}.bvh` | `{digest}` |")
