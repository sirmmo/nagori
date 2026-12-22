#!/usr/bin/env python3
"""Builds models/izakaya/*.glb from the free 3D packs in /srv/games/assets (or $ASSETS).

Each model is made self-contained (external textures embedded) and wrapped in one node that
scales it to OpenInn's world, where a cell is 4 units (2 units a metre, so that Kenney's Mini
Characters, the guests, stand above a counter), centres
it on the cell and stands it on the floor. A few simple props no pack has (the red lantern, the
noren, tatami, floors, the menu board) are generated here from boxes and cylinders.

    python3 tools/models.py            # every model in tools/models.json
    python3 tools/models.py lantern    # some of them

tools/models.json lists, for each output name: `src` (a path under the assets folder) or `gen` (a
generator below), `k` (units per source unit: 2.6 for packs in metres, 4 for Kenney's furniture
kit, where a floor tile is 1), optional `sx`/`sz` (stretch to this width or depth in units),
`rot` (degrees about y), `y` (lift), `center` (false keeps the source origin), `credit`.
Credits go to models/izakaya/CREDITS.md.
"""
import json
import math
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.environ.get("ASSETS", "/srv/games/assets")
OUT = os.path.join(ROOT, "models", "izakaya")


# ---------- reading and writing GLB ----------

def read_glb(path):
    b = open(path, "rb").read()
    assert b[:4] == b"glTF", path
    off = 12
    j, binc = None, b""
    while off < len(b):
        ln, kind = struct.unpack("<I4s", b[off:off + 8])
        chunk = b[off + 8:off + 8 + ln]
        if kind == b"JSON":
            j = json.loads(chunk)
        elif kind == b"BIN\x00":
            binc = chunk
        off += 8 + ln
    return j, bytearray(binc)


def write_glb(path, j, binc):
    while len(binc) % 4:
        binc.append(0)
    if j.get("buffers"):
        j["buffers"][0] = {"byteLength": len(binc)}
    else:
        j["buffers"] = [{"byteLength": len(binc)}]
    js = json.dumps(j, separators=(",", ":")).encode()
    while len(js) % 4:
        js += b" "
    out = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(js) + 8 + len(binc))
    out += struct.pack("<I4s", len(js), b"JSON") + js
    out += struct.pack("<I4s", len(binc), b"BIN\x00") + bytes(binc)
    open(path, "wb").write(out)


def embed_images(j, binc, base):
    for img in j.get("images", []):
        uri = img.get("uri")
        if not uri or uri.startswith("data:"):
            continue
        data = open(os.path.join(base, uri), "rb").read()
        while len(binc) % 4:
            binc.append(0)
        j.setdefault("bufferViews", []).append({"buffer": 0, "byteOffset": len(binc), "byteLength": len(data)})
        binc.extend(data)
        img["bufferView"] = len(j["bufferViews"]) - 1
        img["mimeType"] = "image/png" if uri.lower().endswith(".png") else "image/jpeg"
        del img["uri"]


# ---------- bounds ----------

def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def node_matrix(n):
    if "matrix" in n:
        m = n["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    t = n.get("translation", [0, 0, 0])
    q = n.get("rotation", [0, 0, 0, 1])
    s = n.get("scale", [1, 1, 1])
    x, y, z, w = q
    r = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    return [
        [r[0][0] * s[0], r[0][1] * s[1], r[0][2] * s[2], t[0]],
        [r[1][0] * s[0], r[1][1] * s[1], r[1][2] * s[2], t[1]],
        [r[2][0] * s[0], r[2][1] * s[1], r[2][2] * s[2], t[2]],
        [0, 0, 0, 1],
    ]


def bounds(j):
    lo, hi = [math.inf] * 3, [-math.inf] * 3
    ident = [[1 if i == k else 0 for k in range(4)] for i in range(4)]

    def walk(ni, m):
        n = j["nodes"][ni]
        m = mat_mul(m, node_matrix(n))
        if "mesh" in n:
            for p in j["meshes"][n["mesh"]]["primitives"]:
                a = j["accessors"][p["attributes"]["POSITION"]]
                mn, mx = a["min"], a["max"]
                for cx in (mn[0], mx[0]):
                    for cy in (mn[1], mx[1]):
                        for cz in (mn[2], mx[2]):
                            v = [sum(m[r][c] * w for c, w in enumerate((cx, cy, cz, 1))) for r in range(3)]
                            for i in range(3):
                                lo[i] = min(lo[i], v[i])
                                hi[i] = max(hi[i], v[i])
        for c in n.get("children", []):
            walk(c, m)

    for r in j["scenes"][j.get("scene", 0)]["nodes"]:
        walk(r, ident)
    return lo, hi


def wrap(j, spec):
    """One root node that turns, scales and moves the model into place."""
    lo, hi = bounds(j)
    k = spec.get("k", 2.6)
    rot = math.radians(spec.get("rot", 0))
    # Size after turning (a quarter turn swaps x and z).
    w, d = (hi[0] - lo[0]), (hi[2] - lo[2])
    if abs(math.sin(rot)) > 0.7:
        w, d = d, w
    sx = sz = sy = k
    if "sx" in spec:
        sx = spec["sx"] / w
    if "sz" in spec:
        sz = spec["sz"] / d
    if "fit" in spec:  # the largest of width and depth fits this, uniformly
        sx = sy = sz = spec["fit"] / max(w, d)
    cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
    roots = j["scenes"][j.get("scene", 0)]["nodes"]
    children = roots
    if spec.get("center", True):
        # Move the centre of the footprint to the origin and the bottom to the floor, then turn.
        j["nodes"].append({"name": "centred", "children": roots, "translation": [-cx, -lo[1], -cz]})
        children = [len(j["nodes"]) - 1]
    inner = {"name": "turned", "children": children, "rotation": [0, math.sin(rot / 2), 0, math.cos(rot / 2)]}
    j["nodes"].append(inner)
    outer = {
        "name": spec.get("name", "model"),
        "children": [len(j["nodes"]) - 1],
        "scale": [sx, sy, sz],
        "translation": [spec.get("x", 0), spec.get("y", 0), spec.get("z", 0)],
    }
    j["nodes"].append(outer)
    j["scenes"] = [{"nodes": [len(j["nodes"]) - 1]}]
    j["scene"] = 0
    return [round(v, 3) for v in (w * sx, (hi[1] - lo[1]) * sy, d * sz)]


# ---------- generated props ----------

class Mesh:
    """Boxes and cylinders with flat colours, as one GLB."""

    def __init__(self):
        self.parts = []  # (positions, normals, indices, material)
        self.materials = []

    def mat(self, rgb, rough=0.8, emissive=None):
        m = {"pbrMetallicRoughness": {"baseColorFactor": [*rgb, 1], "metallicFactor": 0, "roughnessFactor": rough}}
        if emissive:
            m["emissiveFactor"] = emissive
        self.materials.append(m)
        return len(self.materials) - 1

    def box(self, x0, y0, z0, x1, y1, z1, m):
        P, N, I = [], [], []
        faces = [
            ((1, 0, 0), [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)]),
            ((-1, 0, 0), [(x0, y0, z1), (x0, y1, z1), (x0, y1, z0), (x0, y0, z0)]),
            ((0, 1, 0), [(x0, y1, z0), (x0, y1, z1), (x1, y1, z1), (x1, y1, z0)]),
            ((0, -1, 0), [(x0, y0, z1), (x0, y0, z0), (x1, y0, z0), (x1, y0, z1)]),
            ((0, 0, 1), [(x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (x0, y0, z1)]),
            ((0, 0, -1), [(x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0)]),
        ]
        for n, quad in faces:
            b = len(P)
            P += quad
            N += [n] * 4
            I += [b, b + 1, b + 2, b, b + 2, b + 3]
        self.parts.append((P, N, I, m))

    def lathe(self, profile, m, seg=20, cx=0, cz=0):
        """A solid of revolution about y: profile = [(radius, y), ...] from bottom to top."""
        P, N, I = [], [], []
        for i in range(seg + 1):
            a = 2 * math.pi * i / seg
            ca, sa = math.cos(a), math.sin(a)
            for k, (r, y) in enumerate(profile):
                P.append((cx + r * ca, y, cz + r * sa))
                # Normal from the profile's slope.
                r0, y0 = profile[max(0, k - 1)]
                r1, y1 = profile[min(len(profile) - 1, k + 1)]
                dy, dr = y1 - y0, r1 - r0
                nr, ny = dy, -dr
                ln = math.hypot(nr, ny) or 1
                N.append((ca * nr / ln, ny / ln, sa * nr / ln))
        n = len(profile)
        for i in range(seg):
            for k in range(n - 1):
                a, b = i * n + k, (i + 1) * n + k
                I += [a, a + 1, b, b, a + 1, b + 1]
        self.parts.append((P, N, I, m))

    def glb(self, path):
        binc = bytearray()
        j = {"asset": {"version": "2.0", "generator": "izakaya tools/models.py"}, "accessors": [], "bufferViews": [],
             "meshes": [{"primitives": []}], "materials": self.materials, "nodes": [{"mesh": 0}], "scenes": [{"nodes": [0]}], "scene": 0}
        for P, N, I, m in self.parts:
            prim = {"attributes": {}, "material": m}
            for key, data, fmt, comps, kind in (("POSITION", P, "f", 3, "VEC3"), ("NORMAL", N, "f", 3, "VEC3")):
                while len(binc) % 4:
                    binc.append(0)
                off = len(binc)
                for v in data:
                    binc.extend(struct.pack("<3f", *v))
                j["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(binc) - off, "target": 34962})
                acc = {"bufferView": len(j["bufferViews"]) - 1, "componentType": 5126, "count": len(data), "type": kind}
                if key == "POSITION":
                    acc["min"] = [min(v[i] for v in data) for i in range(3)]
                    acc["max"] = [max(v[i] for v in data) for i in range(3)]
                j["accessors"].append(acc)
                prim["attributes"][key] = len(j["accessors"]) - 1
            while len(binc) % 4:
                binc.append(0)
            off = len(binc)
            for v in I:
                binc.extend(struct.pack("<I", v))
            j["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(binc) - off, "target": 34963})
            j["accessors"].append({"bufferView": len(j["bufferViews"]) - 1, "componentType": 5125, "count": len(I), "type": "SCALAR"})
            prim["indices"] = len(j["accessors"]) - 1
            j["meshes"][0]["primitives"].append(prim)
        write_glb(path, j, binc)


def gen_lantern(path):
    """Akachōchin: a red paper lantern with black rims, hanging from a hook."""
    g = Mesh()
    red = g.mat((0.78, 0.12, 0.08), 0.6, emissive=[0.35, 0.05, 0.02])
    black = g.mat((0.08, 0.07, 0.07), 0.5)
    prof = [(0.0, 1.0), (0.32, 1.02), (0.5, 1.25), (0.56, 1.55), (0.5, 1.85), (0.32, 2.08), (0.0, 2.1)]
    g.lathe(prof, red)
    g.lathe([(0.0, 0.95), (0.3, 0.95), (0.3, 1.04), (0.0, 1.04)], black)
    g.lathe([(0.0, 2.06), (0.3, 2.06), (0.3, 2.15), (0.0, 2.15)], black)
    g.box(-0.04, 2.15, -0.04, 0.04, 2.9, 0.04, black)
    g.box(-0.6, 2.85, -0.04, 0.6, 2.93, 0.04, black)
    g.glb(path)


def gen_noren(path):
    """A noren: a split indigo curtain on a wooden rod, across the doorway."""
    g = Mesh()
    indigo = g.mat((0.12, 0.17, 0.36), 0.9)
    white = g.mat((0.93, 0.9, 0.84), 0.9)
    wood = g.mat((0.42, 0.28, 0.16), 0.7)
    g.box(-1.9, 4.1, -0.08, 1.9, 4.25, 0.08, wood)
    for i in range(3):
        x0 = -1.8 + i * 1.22
        g.box(x0, 2.5, -0.03, x0 + 1.12, 4.1, 0.03, indigo)
    # A white band low on the middle panel, where a name would be written.
    g.box(-0.4, 3.05, -0.04, 0.4, 3.55, 0.04, white)
    g.glb(path)


def gen_menuboard(path):
    """A menu board: paper strips on a dark frame (written by hand, one dish to a strip)."""
    g = Mesh()
    wood = g.mat((0.25, 0.17, 0.11), 0.7)
    paper = g.mat((0.95, 0.92, 0.84), 0.9)
    ink = g.mat((0.1, 0.09, 0.09), 0.9)
    g.box(-1.6, 3.0, -0.1, 1.6, 4.4, 0.0, wood)
    for i in range(8):
        x0 = -1.45 + i * 0.37
        g.box(x0, 3.12, 0.0, x0 + 0.3, 4.28, 0.04, paper)
        g.box(x0 + 0.12, 3.3, 0.04, x0 + 0.18, 4.1, 0.05, ink)
    g.glb(path)


def gen_floor(path, base, lines=None, border=None):
    """A floor tile 1×1 (the look's scale makes it a cell), with optional seams or a mat border."""
    g = Mesh()
    m = g.mat(base, 0.95)
    g.box(-0.5, -0.03, -0.5, 0.5, 0.0, 0.5, m)
    if lines:
        c = g.mat(lines[0], 0.95)
        n = lines[1]
        for i in range(1, n):
            z = -0.5 + i / n
            g.box(-0.5, 0.0, z - 0.004, 0.5, 0.002, z + 0.004, c)
    if border:
        c = g.mat(border, 0.9)
        w = 0.035
        g.box(-0.5, 0.0, -0.5, 0.5, 0.003, -0.5 + w, c)
        g.box(-0.5, 0.0, 0.5 - w, 0.5, 0.003, 0.5, c)
        g.box(-0.5, 0.0, -0.5, -0.5 + w, 0.003, 0.5, c)
        g.box(0.5 - w, 0.0, -0.5, 0.5, 0.003, 0.5, c)
    g.glb(path)


def slab(g, quad, depth, m):
    """A flat plate: the four corners of its front face (x, y, z), and its thickness behind (-z)."""
    P, N, I = [], [], []
    back = [(x, y, z - depth) for x, y, z in quad]
    faces = [quad, back[::-1]]
    for k in range(4):
        a, b = quad[k], quad[(k + 1) % 4]
        faces.append([b, a, back[k], back[(k + 1) % 4]])
    for f in faces:
        ux, uy, uz = (f[1][i] - f[0][i] for i in range(3))
        vx, vy, vz = (f[2][i] - f[0][i] for i in range(3))
        n = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
        ln = math.sqrt(sum(c * c for c in n)) or 1
        n = tuple(c / ln for c in n)
        b0 = len(P)
        P += f
        N += [n] * 4
        I += [b0, b0 + 1, b0 + 2, b0, b0 + 2, b0 + 3]
    g.parts.append((P, N, I, m))


def gen_apron(path, rgb, top=0.075, bottom=-0.1, flare=0.05, half=0.16):
    """An apron for the crew, worn on the torso bone of Kenney's Mini Characters (in the bone's own
    units: the hips at 0, the front of the body at z 0.134): a plate from the waist down to the
    knees, leaning out at the hem so the legs swing behind it, and the ties round the waist."""
    g = Mesh()
    cloth = g.mat(rgb, 0.9)
    z0 = 0.142
    slab(g, [(-half, bottom, z0 + flare), (half, bottom, z0 + flare), (half, top, z0), (-half, top, z0)], 0.012, cloth)
    g.box(-0.157, top - 0.022, -0.141, 0.157, top - 0.004, 0.141, cloth)
    g.glb(path)


def gen_tray(path):
    """A lacquered tray with a bowl and a sake flask, carried in both hands (in the character's
    own units: Kenney's Mini Characters are 0.67 tall)."""
    g = Mesh()
    lacquer = g.mat((0.24, 0.05, 0.04), 0.35)
    rim = g.mat((0.08, 0.05, 0.04), 0.4)
    white = g.mat((0.92, 0.9, 0.86), 0.5)
    blue = g.mat((0.2, 0.28, 0.45), 0.5)
    g.box(-0.11, 0.0, -0.075, 0.11, 0.01, 0.075, lacquer)
    for x0, z0, x1, z1 in ((-0.11, -0.075, 0.11, -0.068), (-0.11, 0.068, 0.11, 0.075), (-0.11, -0.075, -0.103, 0.075), (0.103, -0.075, 0.11, 0.075)):
        g.box(x0, 0.01, z0, x1, 0.02, z1, rim)
    g.lathe([(0.0, 0.01), (0.022, 0.012), (0.036, 0.03), (0.04, 0.042), (0.0, 0.04)], white, cx=-0.04, cz=0.0)
    g.lathe([(0.0, 0.01), (0.016, 0.011), (0.02, 0.03), (0.01, 0.055), (0.008, 0.066), (0.0, 0.066)], blue, cx=0.055, cz=0.02)
    g.glb(path)


def gen_arcade_pier(path):
    """A brick pier for the portico, in cells (the look scales it by 4): hidden in the arch's piers,
    it stands alone where an arch does not reach."""
    g = Mesh()
    brick = g.mat((0.62, 0.27, 0.18), 0.9)
    stone = g.mat((0.78, 0.74, 0.66), 0.9)
    g.box(-0.075, 0.0, -0.075, 0.075, 0.05, 0.075, stone)
    g.box(-0.06, 0.05, -0.06, 0.06, 1.3, 0.06, brick)
    g.glb(path)


GEN = {
    "arcade-pier": gen_arcade_pier,
    # The crew's: worn and carried by the characters (models/guests/).
    "apron": lambda p: gen_apron(p, (0.035, 0.05, 0.13)),
    "apron-black": lambda p: gen_apron(p, (0.07, 0.07, 0.08), top=0.07, bottom=-0.13, flare=0.06, half=0.165),
    "tray": gen_tray,
    "lantern": gen_lantern,
    "noren": gen_noren,
    "menuboard": gen_menuboard,
    "floor-wood": lambda p: gen_floor(p, (0.55, 0.38, 0.22), lines=((0.4, 0.27, 0.15), 6)),
    "floor-dark": lambda p: gen_floor(p, (0.3, 0.2, 0.13), lines=((0.22, 0.14, 0.09), 5)),
    "floor-tatami": lambda p: gen_floor(p, (0.72, 0.7, 0.45), lines=((0.66, 0.63, 0.38), 12), border=(0.12, 0.16, 0.12)),
    "floor-tile": lambda p: gen_floor(p, (0.72, 0.74, 0.74), lines=((0.6, 0.62, 0.62), 4)),
    "floor-stone": lambda p: gen_floor(p, (0.45, 0.43, 0.41), lines=((0.36, 0.34, 0.33), 3)),
    "floor-cobble": lambda p: gen_floor(p, (0.5, 0.42, 0.36), lines=((0.4, 0.33, 0.28), 5)),
}


def main():
    spec = json.load(open(os.path.join(ROOT, "tools", "models.json")))
    want = set(sys.argv[1:])
    os.makedirs(OUT, exist_ok=True)
    credits = {}
    for name, s in spec["models"].items():
        if want and name not in want:
            continue
        # `dir`: another folder of models/ (the crew's aprons and tray go with the characters).
        out = os.path.join(ROOT, "models", s["dir"], name + ".glb") if "dir" in s else os.path.join(OUT, name + ".glb")
        if "gen" in s:
            GEN[s["gen"]](out)
            if s.get("k") or s.get("y"):
                j, binc = read_glb(out)
                size = wrap(j, {"k": s.get("k", 1), "y": s.get("y", 0), "center": False, "name": name})
                write_glb(out, j, binc)
            print(f"{name}: generated")
            credits.setdefault("Made for this game (tools/models.py), CC0", []).append(f"{name} (models/{s['dir']}/)" if "dir" in s else name)
            continue
        src = os.path.join(ASSETS, s["src"])
        j, binc = read_glb(src)
        embed_images(j, binc, os.path.dirname(src))
        size = wrap(j, {**s, "name": name})
        write_glb(out, j, binc)
        print(f"{name}: {s['src']} -> {size} units, {os.path.getsize(out) // 1024} KB")
        credits.setdefault(s.get("credit", "?"), []).append(f"{name} ({s['src']})")
    if not want:
        with open(os.path.join(OUT, "CREDITS.md"), "w") as f:
            f.write("# Models in models/izakaya/\n\nBuilt by `tools/models.py` from `tools/models.json`.\n\n")
            for who, names in credits.items():
                f.write(f"## {who}\n\n")
                for n in names:
                    f.write(f"- {n}\n")
                f.write("\n")


if __name__ == "__main__":
    main()
