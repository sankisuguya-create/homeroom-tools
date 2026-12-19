#!/usr/bin/env python3
"""STLの外形寸法・体積・PLAの重さを出し、P1Sの造形範囲(256mm角)に入るか確かめる。"""
import sys, re, struct

BED = 256.0
PLA = 1.24  # g/cm3

def tris(path):
    data = open(path, 'rb').read()
    if data[:5] == b'solid' and b'facet' in data[:300]:
        v = [tuple(map(float, m)) for m in re.findall(rb'vertex\s+(\S+)\s+(\S+)\s+(\S+)', data)]
        return [v[i:i+3] for i in range(0, len(v), 3)]
    n = struct.unpack('<I', data[80:84])[0]
    out = []
    for i in range(n):
        f = struct.unpack('<12f', data[84+50*i:84+50*i+48])
        out.append([f[3:6], f[6:9], f[9:12]])
    return out

bad = 0
for p in sys.argv[1:]:
    t = tris(p)
    vol = sum((a[0]*(b[1]*c[2]-b[2]*c[1]) - a[1]*(b[0]*c[2]-b[2]*c[0]) + a[2]*(b[0]*c[1]-b[1]*c[0])) for a, b, c in t) / 6
    xs = [v[0] for tr in t for v in tr]; ys = [v[1] for tr in t for v in tr]; zs = [v[2] for tr in t for v in tr]
    size = (max(xs)-min(xs), max(ys)-min(ys), max(zs)-min(zs))
    fits = all(s <= BED for s in size)
    bad += not fits
    print(f"{p}: {size[0]:.1f} x {size[1]:.1f} x {size[2]:.1f} mm, 体積 {abs(vol)/1000:.1f} cm3, "
          f"PLA {abs(vol)/1000*PLA:.0f} g（中まで詰めた上限）, {'造形範囲内' if fits else '造形範囲を超える'}")
sys.exit(1 if bad else 0)
