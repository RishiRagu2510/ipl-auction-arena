"""Turns the MakeHuman base body into src/stage/man.ts (docs/adr/0095).

    python3 scripts/build-body.py <a checkout of github.com/makehumancommunity/makehuman>

The base mesh, its targets and its joint weights are CC0 (see assets/LICENSES.md); no program code of
MakeHuman is used. The body is made a young man, put on the game's own skeleton (src/stage/body.ts) and
dressed: shirt and trousers from the mesh's own cloth layer, shoes made here. Everything is built once,
offline. Needs numpy, scipy, trimesh, embreex, scikit-image, fast-simplification.
"""
import base64
import json
import sys
from pathlib import Path

import fast_simplification
import numpy as np
import trimesh
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

DATA = Path(sys.argv[1]) / "makehuman/data"
OUT = Path(__file__).resolve().parent.parent / "src/stage/man.ts"

# The game's skeleton at rest, metres: feet on y = 0, facing +z, his left at +x.
HIPS, HIP_X, HIP_Y, KNEE_Y, ANKLE_Y, NECK_Y = 0.99, 0.095, 0.95, 0.51, 0.09, 1.59
SHOULDER = np.array([0.185, 1.46, -0.005])
UPPER, FORE = 0.29, 0.26
ARM = np.array([np.sqrt(0.5), -np.sqrt(0.5), 0])
BONES = "hips chest head upperL upperR foreL foreR thighL thighR shinL shinR footL footR".split()
PART = {"skin": 0, "shirt": 1, "trousers": 2, "shoe": 3, "eye": 4}

# Four men, sporty, no one in particular: mixes of the three kinds of face, builds and features.
IDEAL = [
    ("macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions", 0.4),
    ("macrodetails/proportions/male-young-maxmuscle-averageweight-idealproportions", 0.4),
    ("macrodetails/height/male-young-averagemuscle-averageweight-maxheight", 0.18),
    ("macrodetails/height/male-young-maxmuscle-averageweight-maxheight", 0.18),
]


def mix(asian, african, caucasian, *more):
    race = zip(("asian", "african", "caucasian"), (asian, african, caucasian))
    return [(f"macrodetails/{n}-male-young", x) for n, x in race] + IDEAL + list(more)


BUILD = "macrodetails/universal-male-young-"
LOOKS = [
    mix(0.36, 0.24, 0.4, (BUILD + "averagemuscle-averageweight", 0.45), (BUILD + "maxmuscle-averageweight", 0.55)),
    # Broad and strong, a wide nose and a square jaw.
    mix(
        0.2, 0.6, 0.2,
        (BUILD + "maxmuscle-averageweight", 0.62), (BUILD + "maxmuscle-maxweight", 0.38),
        ("head/head-square", 0.55), ("chin/chin-width-incr", 0.6), ("nose/nose-scale-horiz-incr", 0.35),
    ),
    # Lean, a long face and a high nose.
    mix(
        0.25, 0.05, 0.7,
        (BUILD + "averagemuscle-averageweight", 0.55), (BUILD + "averagemuscle-minweight", 0.45),
        ("head/head-oval", 0.7), ("nose/nose-hump-incr", 0.6), ("nose/nose-scale-vert-incr", 0.4),
        ("chin/chin-prominent-incr", 0.4),
    ),
    # Stocky, a round face.
    mix(
        0.55, 0.2, 0.25,
        (BUILD + "averagemuscle-averageweight", 0.55), (BUILD + "averagemuscle-maxweight", 0.45),
        ("head/head-round", 0.7), ("chin/chin-width-incr", 0.3), ("nose/nose-scale-horiz-incr", 0.2),
    ),
]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def turn(a, b):
    """The rotation that takes direction a to b by the shortest way."""
    a, b = unit(a), unit(b)
    v, c = np.cross(a, b), a @ b
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def about(axis, angle):
    x, y, z = unit(np.asarray(axis, float))
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * k + (1 - np.cos(angle)) * k @ k


# ---- Reading ----------------------------------------------------------------------------------------------

verts, faces = [], {}
group = None
for line in (DATA / "3dobjs/base.obj").read_text().split("\n"):
    t = line.split()
    if not t:
        continue
    if t[0] == "v":
        verts.append([float(x) for x in t[1:4]])
    elif t[0] == "g":
        group = t[1]
    elif t[0] == "f":
        faces.setdefault(group, []).append([int(x.split("/")[0]) - 1 for x in t[1:]])
class Piece:
    """Points, faces (triangles), shares of the bones and what it is."""

    def __init__(self, p, f, b, part):
        self.p, self.f, self.b, self.part = p, np.asarray(f, int), b, part

    def keep(self, faces_kept):
        f = self.f[faces_kept]
        ids, f = np.unique(f, return_inverse=True)
        return Piece(self.p[ids], f.reshape(-1, 3), self.b[ids], self.part)

    def normals(self):
        return trimesh.Trimesh(self.p, self.f, process=False).vertex_normals


def triangles(quads):
    out = []
    for q in quads:
        out += [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] if len(q) == 4 else [q]
    return np.array(out)


def finer(quads, p, b):
    """Each face in four, the points then smoothed (Catmull and Clark)."""
    quads = [list(q) for q in quads]
    fp = np.array([p[q].mean(0) for q in quads])
    fb = np.array([b[q].mean(0) for q in quads])
    edges = {}
    for i, q in enumerate(quads):
        for a, c in zip(q, q[1:] + q[:1]):
            edges.setdefault((min(a, c), max(a, c)), []).append(i)
    n = len(p)
    ep, eb, number = [], [], {}
    for e, fs in edges.items():
        number[e] = n + len(ep)
        mid = p[list(e)].mean(0)
        ep.append((mid + fp[fs].mean(0)) / 2 if len(fs) == 2 else mid)
        eb.append(b[list(e)].mean(0))
    base = n + len(ep)
    new = p.copy()
    touch, rim = {}, {}
    for i, q in enumerate(quads):
        for v in q:
            touch.setdefault(v, []).append(i)
    for e, fs in edges.items():
        for v in e:
            rim.setdefault(v, []).append((e, len(fs)))
    for v, fs in touch.items():
        border = [e for e, k in rim[v] if k == 1]
        if border:
            if len(border) == 2:
                new[v] = p[v] * 0.75 + sum(p[e[0] if e[1] == v else e[1]] for e in border) * 0.125
            continue
        k = len(fs)
        r = np.mean([p[list(e)].mean(0) for e, _ in rim[v]], 0)
        new[v] = (fp[fs].mean(0) + 2 * r + (k - 3) * p[v]) / k
    out = []
    for i, q in enumerate(quads):
        for j, v in enumerate(q):
            a, c = q[j - 1], q[(j + 1) % len(q)]
            out.append([v, number[(min(v, c), max(v, c))], base + i, number[(min(v, a), max(v, a))]])
    return out, np.concatenate([new, ep, fp]), np.concatenate([b, eb, fb])


def relax(p, f, times, amount=0.5, hold=None):
    """Smooths a cloth: each point towards the middle of its neighbours."""
    import scipy.sparse as sp

    f = np.asarray(f)
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    e = np.concatenate([e, e[:, ::-1]])
    A = sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(p), len(p))).tocsr()
    A.data[:] = 1
    A = sp.diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
    q = p.copy()
    for _ in range(times):
        step = A @ q - q
        if hold is not None:
            step *= (1 - hold)[:, None]
        q = q + amount * step
    return q


def hem(piece, deep, where, thick=0.004):
    """A cut edge is turned in, so that the cloth has a thickness and one does not see through it."""
    t = trimesh.Trimesh(piece.p, piece.f, process=False)
    e = t.edges_sorted
    order = np.lexsort(e.T)
    u, count = np.unique(e, axis=0, return_counts=True)
    open_edges = {tuple(x) for x in u[count == 1]}
    del order
    n = t.vertex_normals
    p, b, f = list(piece.p), list(piece.b), list(piece.f)
    ids = {}
    for tri in piece.f:
        for a, c in ((tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])):
            if (min(a, c), max(a, c)) not in open_edges:
                continue
            for v in (a, c):
                if v not in ids:
                    q = piece.p[v] - n[v] * thick
                    ids[v] = (len(p), len(p) + 1)
                    p += [q, q + where(piece.p[v]) * deep]
                    b += [piece.b[v], piece.b[v]]
            (a1, a2), (c1, c2) = ids[a], ids[c]
            f += [[c, a, a1], [c, a1, c1], [c1, a1, a2], [c1, a2, c2]]
    return Piece(np.array(p), np.array(f), np.array(b), piece.part)


# What is kept of the mesh is decided on the first man, so that all four are the same points and faces.
KEPT = {}


def same(name, choose):
    if name not in KEPT:
        KEPT[name] = choose()
    return KEPT[name]


def man(recipe):
    """One man in the resting pose: bare skin with the hands open, and closed; shirt; trousers; eyes."""
    V = np.array(verts)
    for name, share in recipe:
        for line in (DATA / f"targets/{name}.target").read_text().split("\n"):
            t = line.split()
            if len(t) == 4 and t[0] != "#":
                V[int(t[0])] += share * np.array([float(x) for x in t[1:]])

    rig = json.loads((DATA / "rigs/default.mhskel").read_text())
    marks = {k: V[v].mean(0) for k, v in rig["joints"].items()}
    weights = json.loads((DATA / "rigs/default_weights.mhw").read_text())["weights"]
    W = {}
    for b, pairs in weights.items():
        w = np.zeros(len(V))
        for i, x in pairs:
            w[int(i)] = x
        W[b] = w
    total = sum(W.values())
    # The cloth layer and the eyes have no weights of their own: they go with the nearest skin.
    skin_ids = np.unique(np.concatenate(faces["body"]))
    near = cKDTree(V[skin_ids]).query(V)[1]
    for b in W:
        w = W[b] / np.maximum(total, 1e-9)
        W[b] = np.where(total > 1e-6, w, w[skin_ids][near])


    def mark(name, side=None):
        b = rig["bones"][f"{name}.{side}" if side else name]
        return marks[b["head"]].copy(), marks[b["tail"]].copy()


    # ---- Fingers, a little bent; and closed, for a hand in a glove -------------------------------------------------


    def bend_hands(P, curl, thumb):
        """`curl`: degrees at the three joints of each finger."""
        P = P.copy()
        for side in "LR":
            s = 1 if side == "L" else -1
            wrist = mark("wrist", side)[0]
            knuckles = [mark(f"finger{n}-1", side)[0] for n in range(2, 6)]
            along = unit(np.mean(knuckles, 0) - wrist)
            across = unit(knuckles[0] - knuckles[3])
            down = unit(np.cross(across, along)) * s
            for n in range(1, 6):
                M = np.eye(3)
                offset = np.zeros(3)
                Q = P.copy()
                names = [f"finger{n}-{k}.{side}" for k in (1, 2, 3)]
                moved = np.zeros_like(P)
                share = np.zeros(len(P))
                for k, b in enumerate(names):
                    head = mark(f"finger{n}-{k + 1}", side)[0]
                    if n == 1:
                        axis, angle = unit(np.cross(along, down) * 0.35 + along * 0.9), thumb[k]
                        R = about(axis, np.radians(angle) * s)
                    else:
                        R = about(across, -np.radians(curl[k]) * (1 + 0.06 * (n - 2)) * s)
                    # Each joint turns what is beyond it, on top of the ones before.
                    here = M @ head + offset
                    M = R @ M
                    offset = here - M @ head
                    moved += W[b][:, None] * (P @ M.T + offset)
                    share += W[b]
                P = moved + (1 - share)[:, None] * Q
        return P


    # ---- On to the game's skeleton ----------------------------------------------------------------------------------

    arm_bones = lambda s: [f"upperarm01.{s}", f"upperarm02.{s}"]
    fore_bones = lambda s: [f"lowerarm01.{s}", f"lowerarm02.{s}"] + [
        b for b in W if b.endswith(f".{s}") and ("finger" in b or "metacarpal" in b or "wrist" in b)
    ]
    head_bones = [b for b in W if rig["bones"].get(b) and b not in ("root",)]


    def under(top):
        """Every bone below one."""
        out, more = [], [top]
        while more:
            b = more.pop()
            out.append(b)
            more += [c for c, v in rig["bones"].items() if v["parent"] == b]
        return out


    GROUPS = {}
    for s in "LR":
        GROUPS[f"upper{s}"] = arm_bones(s)
        GROUPS[f"fore{s}"] = fore_bones(s)
        GROUPS[f"thigh{s}"] = [f"upperleg01.{s}", f"upperleg02.{s}"]
        GROUPS[f"shin{s}"] = [f"lowerleg01.{s}", f"lowerleg02.{s}"]
        GROUPS[f"foot{s}"] = under(f"foot.{s}")
    GROUPS["head"] = under("head") + ["neck03"]
    GROUPS["neck"] = ["neck01", "neck02"]
    used = {b for g in GROUPS.values() for b in g}
    GROUPS["torso"] = [b for b in W if b not in used]
    SHARE = {g: sum(W[b] for b in bs if b in W) for g, bs in GROUPS.items()}


    def fitted(P):
        """The body in the game's resting pose."""
        hip = (mark("upperleg01", "L")[0] + mark("upperleg01", "R")[0]) / 2
        sh = (mark("upperarm01", "L")[0] + mark("upperarm01", "R")[0]) / 2
        k = (SHOULDER[1] - HIP_Y) / (sh[1] - hip[1])
        wide = SHOULDER[0] / mark("upperarm01", "L")[0][0]
        maps = {}
        lean = (SHOULDER[2] - 0.0) - (sh[2] - hip[2]) * k

        def torso(p):
            y = HIP_Y + (p[:, 1] - hip[1]) * k
            z = (p[:, 2] - hip[2]) * k + lean * np.clip((y - HIP_Y) / (SHOULDER[1] - HIP_Y), 0, 1.2)
            return np.stack([p[:, 0] * (k + wide) / 2, y, z], 1)

        maps["torso"] = torso
        neck, head = mark("neck01")[0], mark("head")[0]
        big = k * 1.06

        def face(p):
            q = (p - head) * big
            return q + np.array([0, 1.662, -0.012])

        maps["head"] = face
        maps["neck"] = lambda p: (torso(p) * 0.62 + face(p) * 0.38)

        def limb(a, b, ta, tb, thick):
            d, td = b - a, tb - ta
            R = turn(d, td)
            long = np.linalg.norm(td) / np.linalg.norm(d)
            u = unit(td)

            def go(p):
                q = (p - a) @ R.T
                t = q @ u
                return ta + (q - np.outer(t, u)) * thick + np.outer(t * long, u)

            return go

        for s in "LR":
            m = np.array([1 if s == "L" else -1, 1, 1])
            a, b, c = mark("upperarm01", s)[0], mark("lowerarm01", s)[0], mark("wrist", s)[0]
            ta = SHOULDER * m
            tb, tc = ta + ARM * m * UPPER, ta + ARM * m * (UPPER + FORE)
            maps[f"upper{s}"] = limb(a, b, ta, tb, k * 1.06)
            # The hand keeps its own length; only the forearm is fitted.
            fore = limb(b, c, tb, tc, k * 1.06)
            hand = limb(c, c + (c - b), tc, tc + (tc - tb) / FORE * np.linalg.norm(c - b) * k, k)
            flat = [x for x in GROUPS[f"fore{s}"] if "lowerarm" not in x]
            w = sum(W[x] for x in flat) / np.maximum(SHARE[f"fore{s}"], 1e-9)

            def both(p, fore=fore, hand=hand, w=w):
                return fore(p) * (1 - w)[:, None] + hand(p) * w[:, None]

            maps[f"fore{s}"] = both
            a, b, c = mark("upperleg01", s)[0], mark("lowerleg01", s)[0], mark("foot", s)[0]
            ta = np.array([HIP_X, HIP_Y, 0]) * m
            tb, tc = np.array([HIP_X, KNEE_Y, 0]) * m, np.array([HIP_X, ANKLE_Y, 0]) * m
            maps[f"thigh{s}"] = limb(a, b, ta, tb, k)
            maps[f"shin{s}"] = limb(b, c, tb, tc, k)
            maps[f"foot{s}"] = lambda p, c=c, tc=tc: (p - c) * k + tc
        return sum(SHARE[g][:, None] * maps[g](P) for g in GROUPS)


    def bone_shares(P):
        """How much each of the game's bones moves each point."""
        B = np.zeros((len(P), len(BONES)))
        y = P[:, 1]
        for s in "LR":
            for g in ("upper", "fore", "thigh", "shin", "foot"):
                B[:, BONES.index(g + s)] = SHARE[g + s]
        B[:, BONES.index("head")] = SHARE["head"] + SHARE["neck"] * smooth(1.5, 1.6, y)
        rest = np.clip(1 - B.sum(1), 0, 1)
        chest = smooth(0.98, 1.24, y)
        B[:, BONES.index("chest")] = rest * chest
        B[:, BONES.index("hips")] = rest * (1 - chest)
        return B / B.sum(1, keepdims=True)


    # ---- Meshes -------------------------------------------------------------------------------------------------


    def along_arm(p):
        q = np.abs(p[:, 0:1]) * [1, 0, 0] + p[:, 1:2] * [0, 1, 0] + p[:, 2:3] * [0, 0, 1] - SHOULDER
        return q @ ARM


    loose = fitted(bend_hands(V, (22, 30, 18), (8, 12, 14)))
    fist = fitted(bend_hands(V, (64, 82, 48), (24, 26, 30)))
    shares = bone_shares(loose)
    # A bat's handle runs through the closed hand: the hollow of the fist comes to where the game holds it.
    for side in (1, -1):
        t = along_arm(fist)
        mine = smooth(0.52, 0.6, t) * (fist[:, 0] * side > 0.3)
        fist += mine[:, None] * ((ARM * -0.02 + np.array([ARM[0], ARM[0], 0]) * 0.035) * [side, 1, 1])

    quads = faces["body"]
    mid = np.array([loose[q].mean(0) for q in quads])
    t = along_arm(mid)
    is_arm = np.array([(SHARE["upperL"] + SHARE["upperR"] + SHARE["foreL"] + SHARE["foreR"])[q].mean() for q in quads]) > 0.6
    is_head = np.array([(SHARE["head"] + SHARE["neck"])[q].mean() for q in quads])
    bare = (is_arm & (t > 0.17)) | ((mid[:, 1] > 1.4) & (np.abs(mid[:, 0]) < 0.125)) | ((mid[:, 1] > 1.5) & (np.abs(mid[:, 0]) < 0.085))
    kept = [q for q, k in zip(quads, same("bare", lambda: bare)) if k]
    skin = Piece(loose, triangles(kept), shares, "skin").keep(slice(None))
    closed = Piece(fist, triangles(kept), shares, "skin").keep(slice(None))

    # What the shirt covers of the chest lies a little deeper.
    for x in (skin, closed):
        under_shirt = (np.abs(x.p[:, 0]) < 0.14) & (x.p[:, 1] > 1.35) & (x.p[:, 1] < 1.535 - 0.5 * x.p[:, 2])
        x.p = x.p - x.normals() * (0.009 * under_shirt)[:, None]
    print("skin", len(skin.p), len(skin.f))

    # The cloth layer.
    cloth_q = faces["helper-tights"]
    ids = np.unique(np.concatenate(cloth_q))
    back = np.zeros(len(V), int)
    back[ids] = np.arange(len(ids))
    cloth_q = [[back[v] for v in q] for q in cloth_q]
    cp, cb = loose[ids], shares[ids]
    cq, cp, cb = finer(cloth_q, cp, cb)
    cq = np.array(cq)


    def garment(part, keep):
        q = cq[same(part, lambda: keep(cp[cq].mean(1)))]
        ids, q = np.unique(q, return_inverse=True)
        return Piece(cp[ids], triangles(q.reshape(-1, 4)), cb[ids], part)


    def neckline(p):
        """How far above the shirt's neckline a point is: lower in front than behind."""
        return np.where(np.abs(p[:, 0]) < 0.115, p[:, 1] - (1.54 - 0.5 * p[:, 2]), -1)


    def shirt_cut(p):
        """Its three edges are straight: the hem, the sleeves, the neck."""
        p = p.copy()
        arm = np.abs(p[:, 0]) > 0.21
        low = ~arm & (p[:, 1] < 1.2)
        p[low, 1] = 0.905
        t = along_arm(p)
        m = np.stack([np.sign(p[:, 0]), np.ones(len(p)), np.ones(len(p))], 1)
        p = np.where(arm[:, None], p + (0.205 - t)[:, None] * ARM * m, p)
        neck = ~arm & ~low
        p[neck, 1] = 1.54 - 0.5 * p[neck, 2]
        return p


    def trouser_cut(p):
        p = p.copy()
        low = p[:, 1] < 0.5
        p[low, 1] = 0.072 + 0.12 * np.clip(p[low, 2], 0, 0.1)
        p[~low, 1] = 1.0
        return p


    shirt = garment("shirt", lambda m: (m[:, 1] > 0.905) & (neckline(m) < 0) & ((along_arm(m) < 0.205) | (np.abs(m[:, 0]) < 0.2)))
    shirt.cut = shirt_cut
    # The cloth layer is one skirt round both thighs: the trousers are cut from the legs themselves.
    leg_q = same("legs", lambda: (mid[:, 1] < 1.03) & (mid[:, 1] > 0.05) & (np.abs(mid[:, 0]) < 0.24))
    leg_q = np.array([q for q, k in zip(quads, leg_q) if k])
    ids, q = np.unique(leg_q, return_inverse=True)
    cq, cp, cb = finer(q.reshape(-1, 4), loose[ids], shares[ids])
    cq = np.array(cq)
    trousers = garment("trousers", lambda m: (m[:, 1] < 1.01) & (m[:, 1] > 0.075))
    trousers.cut = trouser_cut
    print("cloth", len(shirt.p), len(trousers.p))


    def dress(piece, room, times):
        f = piece.f
        p = relax(piece.p, f, times)
        n = trimesh.Trimesh(p, f, process=False).vertex_normals
        p = p + n * room(p)[:, None]
        p = relax(p, f, 3)
        # Never inside the man.
        body = trimesh.Trimesh(loose, triangles(quads), process=False)
        near, d, tri = trimesh.proximity.closest_point(body, p)
        out = body.face_normals[tri]
        depth = ((p - near) * out).sum(1)
        short = np.clip(0.007 - depth, 0, 0.05)
        p = p + out * short[:, None]
        p = relax(p, f, 1, 0.4)
        edge = rim_of(f)
        p[edge] = piece.cut(p[edge])
        return Piece(p, f, piece.b, piece.part)


    def rim_of(f):
        e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
        u, count = np.unique(e, axis=0, return_counts=True)
        return np.unique(u[count == 1])


    def shirt_room(p):
        y, a = p[:, 1], along_arm(p)
        waist = 0.012 + 0.016 * smooth(1.25, 1.02, y)
        sleeve = smooth(0.02, 0.2, a) * (np.abs(p[:, 0]) > 0.19) * 0.012
        return waist + sleeve - 0.008 * smooth(1.44, 1.52, y) * (np.abs(p[:, 0]) < 0.12)


    def trouser_room(p):
        y = p[:, 1]
        return 0.006 + 0.016 * smooth(0.95, 0.7, y) + 0.004 * smooth(0.45, 0.2, y)


    shirt = dress(shirt, shirt_room, 9)
    # Which leg a point belongs to, before the cloth is let out: afterwards the two may touch.
    # By its bones: the thighs are so near each other that their insides overlap.
    of = lambda s: trousers.b[:, [BONES.index(g + s) for g in ("thigh", "shin", "foot")]].sum(1)
    leg = same("leg", lambda: np.where(of("L") - of("R") + trousers.p[:, 0] * 0.01 > 0, 1, -1))
    split = same("split", lambda: smooth(0.85, 0.815, trousers.p[:, 1]))
    trousers = dress(trousers, trouser_room, 14)
    apart = np.where(trousers.p[:, 0] * leg < 0.005, 0.005 * leg, trousers.p[:, 0])
    trousers.p[:, 0] += (apart - trousers.p[:, 0]) * split
    shirt = hem(shirt, 0.022, lambda p: (-ARM * [np.sign(p[0]), 1, 1]) if abs(p[0]) > 0.2 else np.array([0, 1.0 if p[1] < 1.3 else -1.0, 0]))
    # Each leg goes with its own bones only.
    low = split
    for s, sign in (("L", 1), ("R", -1)):
        other = [BONES.index(g + ("R" if s == "L" else "L")) for g in ("thigh", "shin", "foot")]
        mine = [BONES.index(g + s) for g in ("thigh", "shin", "foot")]
        here = low * (leg == sign)
        trousers.b[:, mine] += trousers.b[:, other] * here[:, None]
        trousers.b[:, other] *= (1 - here)[:, None]
    # Where the two legs meet the cloth hangs from the hips, or it would be stretched flat between them.
    sides = leg[trousers.f]
    meets = np.unique(trousers.f[sides.min(1) != sides.max(1)])
    meets = meets[trousers.p[meets, 1] < 0.95]
    far = cKDTree(trousers.p[meets]).query(trousers.p)[0]
    hang = 0.8 * smooth(0.085, 0.005, far)
    trousers.b *= (1 - hang)[:, None]
    trousers.b[:, BONES.index("hips")] += hang
    print("legs meet at", trousers.p[meets, 1].min().round(3), trousers.p[meets, 1].max().round(3))
    trousers = hem(trousers, 0.02, lambda p: np.array([0, 1.0 if p[1] < 0.5 else -1.0, 0]))

    def helper(names, part):
        q = [f for n in names for f in faces[n]]
        return Piece(loose, triangles(q), shares, part).keep(slice(None))


    eyes = helper(["helper-l-eye", "helper-r-eye"], "eye")
    eyes.b[:] = 0
    eyes.b[:, BONES.index("head")] = 1
    return skin, closed, shirt, trousers, eyes


# Shoes: a rounded toe, a heel counter, a tongue and a sole that stands out a little.


def seg(P, a, b, r0, r1):
    a, b = np.array(a), np.array(b)
    d = b - a
    t = np.clip(((P - a) @ d) / (d @ d), 0, 1)
    return np.linalg.norm(P - a - t[..., None] * d, axis=-1) - (r0 + (r1 - r0) * t)


def melt(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


def shoe_piece():
    c = 0.0045
    xs, ys, zs = np.arange(0.03, 0.18, c), np.arange(-0.02, 0.16, c), np.arange(-0.12, 0.23, c)
    P = np.stack(np.meshgrid(xs, ys, zs, indexing="ij"), -1)
    d = seg(P, (0.097, 0.056, -0.048), (0.1, 0.05, 0.02), 0.041, 0.041)
    d = melt(d, seg(P, (0.1, 0.045, 0.03), (0.103, 0.036, 0.115), 0.044, 0.041), 0.03)
    d = melt(d, seg(P, (0.108, 0.034, 0.1), (0.097, 0.03, 0.148), 0.039, 0.029), 0.02)
    d = melt(d, seg(P, (0.096, 0.112, -0.022), (0.098, 0.062, 0.062), 0.043, 0.032), 0.03)
    flat = P.copy()
    flat[..., 1] = 0
    sole = np.maximum(
        melt(seg(flat, (0.098, 0, -0.05), (0.104, 0, 0.09), 0.042, 0.049), seg(flat, (0.106, 0, 0.09), (0.098, 0, 0.146), 0.049, 0.036), 0.02),
        np.abs(P[..., 1] - 0.013) - 0.013,
    )
    d = np.minimum(np.maximum(d, 0.002 - P[..., 1]), sole)
    d = np.maximum(d, P[..., 1] - 0.128)
    p, f, _, _ = marching_cubes(d, 0, spacing=(c, c, c))
    p += [xs[0], ys[0], zs[0]]
    p = relax(p, f, 8, 0.5)
    p, f = fast_simplification.simplify(p.astype(np.float32), f.astype(np.int32), target_count=1500)
    b = np.zeros((len(p), len(BONES)))
    b[:, BONES.index("footL")] = 1
    if trimesh.Trimesh(p, f, process=False).volume < 0:
        f = f[:, ::-1]
    left = Piece(np.array(p, float), f, b, "shoe")
    br = np.zeros_like(b)
    br[:, BONES.index("footR")] = 1
    return left, Piece(left.p * [-1, 1, 1], f[:, ::-1], br, "shoe")


shoes = shoe_piece()


def lighter(piece, count):
    if len(piece.f) <= count:
        return piece
    p, f = fast_simplification.simplify(piece.p.astype(np.float32), piece.f.astype(np.int32), target_count=count)
    return Piece(np.array(p, float), f, piece.b[cKDTree(piece.p).query(p)[1]], piece.part)


def legs(piece, count):
    """Made lighter, and no face left that joins one leg to the other."""
    x = lighter(piece, count)
    c = x.p[x.f]
    joins = (c[:, :, 0].min(1) < -0.004) & (c[:, :, 0].max(1) > 0.004) & (c[:, :, 1].min(1) < 0.7)
    return x.keep(~joins)


def joined(pieces):
    start, P, F, B, K = 0, [], [], [], []
    for x in pieces:
        P.append(x.p)
        F.append(x.f + start)
        B.append(x.b)
        K.append(np.full(len(x.p), PART[x.part]))
        start += len(x.p)
    return np.concatenate(P), np.concatenate(F), np.concatenate(B), np.concatenate(K)


def shade(P, F, N):
    """How much of the sky a point sees past the rest of him, 0 to 1."""
    rng = np.random.default_rng(1)
    m = trimesh.Trimesh(P, F, process=False)
    n = 96
    d = unit(rng.normal(size=(n, 3)))
    seen, weight = np.zeros(len(P)), np.zeros(len(P))
    for x in d:
        c = np.clip(N @ x, 0, None)
        ids = np.nonzero(c > 0.05)[0]
        o = P[ids] + N[ids] * 0.002
        hit = m.ray.intersects_location(o, np.repeat(x[None], len(ids), 0), multiple_hits=False)
        far = np.full(len(ids), 9.0)
        far[hit[1]] = np.linalg.norm(hit[0] - o[hit[1]], axis=1)
        seen[ids] += c[ids] * np.clip(far / 0.25, 0, 1)
        weight[ids] += c[ids]
    return seen / np.maximum(weight, 1e-9)


def pack(pieces, ways, shut=None):
    P, F, B, K = joined(pieces)
    N = trimesh.Trimesh(P, F, process=False).vertex_normals
    S = shade(P, F, N)
    top = np.argsort(-B, axis=1)[:, :4]
    w = np.take_along_axis(B, top, 1)
    w = np.round(w / w.sum(1, keepdims=True) * 255).astype(int)
    w[:, 0] += 255 - w.sum(1)
    b64 = lambda a: base64.b64encode(a.tobytes()).decode()
    out = {
        "points": b64(np.round(P * 16000).astype("<i2")),
        "bones": b64(top.astype("u1")),
        "shares": b64(w.astype("u1")),
        "part": b64(K.astype("u1")),
        "shade": b64(np.round(S * 255).astype("u1")),
        "faces": b64(F.astype("<u2")),
    }
    # The other three men, by how far each point is from the first; a step is a third of a millimetre.
    out["looks"] = b64(np.clip(np.round(ways * 3000), -127, 127).astype("i1"))
    print("furthest", np.abs(ways).max().round(3))
    if shut is not None:
        out["fist"] = b64(np.round(shut * 16000).astype("<i2"))
    print("points", len(P), "faces", len(F), "bytes", sum(len(x) for x in out.values()))
    return out, (P, F, K, ways)


men = [man(x) for x in LOOKS]
skin, closed, shirt, trousers, eyes = men[0]


def moved(full, light, others):
    """How each point of the lighter mesh is moved in the other men; it goes with the nearest of the full one."""
    # The way it faces counts too: a point of the upper lip goes with the upper lip.
    key = lambda m: np.concatenate([m.p, m.normals() * 0.012], 1)
    near = cKDTree(key(full)).query(key(light))[1]
    return np.stack([(x.p - full.p)[near] for x in others])


def packed(size):
    count = {"near": (12000, 5200, 5200, 1500), "far": (4200, 1300, 1300, 220)}[size]
    parts, ways = [], []
    for k, n in ((0, count[0]), (2, count[1]), (3, count[2])):
        full = men[0][k]
        light = legs(full, n) if k == 3 else lighter(full, n)
        parts.append(light)
        ways.append(moved(full, light, [m[k] for m in men[1:]]))
    for x in shoes:
        parts.append(lighter(x, count[3]))
        ways.append(np.zeros((3, len(parts[-1].p), 3)))
    parts.append(eyes)
    ways.append(np.stack([m[4].p - eyes.p for m in men[1:]]))
    # The closed hand goes along with the nearest point of the full mesh.
    shut = moved(skin, parts[0], [closed])[0] if size == "near" else None
    return pack(parts, np.concatenate(ways, 1), shut)


fine, raw = packed("near")
far, _ = packed("far")
if len(sys.argv) > 2:
    np.savez(sys.argv[2], P=raw[0], F=raw[1], K=raw[2], W=raw[3])

body = "\n".join(
    ["// Made by scripts/build-body.py from the MakeHuman base mesh (CC0); see assets/LICENSES.md.", "export const MAN = {"]
    + [f"  {n}: {{\n" + "".join(f"    {k}:\n      '{v}',\n" for k, v in d.items()) + "  }," for n, d in (("near", fine), ("far", far))]
    + ["} as const;", ""]
)
OUT.write_text(body)
print(OUT, len(body))
