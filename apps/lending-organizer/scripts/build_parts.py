#!/usr/bin/env python3
"""src/layout.json から部品の STL・部品表・配置の確認図を作り、検査する。要 OpenSCAD。

  python3 scripts/build_parts.py            # STL・部品表・確認図を作る
  python3 scripts/build_parts.py --check    # 寸法と重なりの検査だけ（STL は作らない）

検査：①列・区画が引き出しに収まる ②側板に突起の舌を置く場所がある ③部品が P1S の台に収まる
      ④部品どうしが重ならない（OpenSCAD で全部の組の交わりを計算し、空なら合格）
"""
import json, math, pathlib, subprocess, sys, tempfile, shutil

APP = pathlib.Path(__file__).resolve().parent.parent
SCAD = APP / "src" / "organizer.scad"
DIST, DOCS = APP / "dist", APP / "docs"
BED = 256.0
# organizer.scad の値に合わせる
T, SW, C, E, CB, GRIP_R = 1.6, 1.9, 0.5, 0.5, 0.75, 0.75
TONGUE_LEN, SLOT, NUB_H = 20, 0.8, 1.2
LEAF_ZONE = 1.0 + 2.0 + 2.0      # 後ろの端の板ばね（幅＋すき間＋余白）
MIN_LANE = 15

def free_intervals(length, slits, lo, hi):
    pts = sorted(slits)
    edges = [lo] + [v for s in pts for v in (s - SW / 2 - 1.5, s + SW / 2 + 1.5)] + [hi]
    return [(edges[i], edges[i + 1]) for i in range(0, len(edges), 2) if edges[i + 1] > edges[i]]

def plan(cfg):
    W, D = cfg["drawer"]["w"], cfg["drawer"]["d"]
    out = []
    for dr in cfg["drawers"]:
        h = cfg["plate_h"][dr["kind"]]
        # dir=y は、引き出しを90°回した枠で dir=x と同じに扱う（部品の形は変わらない）
        L, Dd = (W, D) if dr["dir"] == "x" else (D, W)
        lanes = dr["lanes"]
        fixed = sum(l["w"] for l in lanes[:-1]) + T * (len(lanes) - 1)
        rest = Dd - fixed
        if rest < MIN_LANE:
            sys.exit(f"[{dr['id']}] 列の幅の合計が引き出しに収まらない（最後の列 {rest:.1f}mm）")
        y, lane_list, mains = 0.0, [], []
        for i, l in enumerate(lanes):
            w = l["w"] if i < len(lanes) - 1 else rest
            lane_list.append((y, w, l)); y += w
            if i < len(lanes) - 1:
                mains.append(dict(y=y, slits=[])); y += T
        x0, x1 = E + T, L - E - T          # 列の中で使える左右の範囲（側板の内面から内面）
        subs = []
        for i, (ly, w, l) in enumerate(lane_list):
            ea = "wall" if i == 0 else "main"
            eb = "wall" if i == len(lane_list) - 1 else "main"
            x = x0
            for cell in l.get("cells", []):
                x += cell
                if x + T + MIN_LANE > x1:
                    sys.exit(f"[{dr['id']}] 「{l['label']}」の区画が列より長い")
                subs.append(dict(x=x, y=ly, w=w, a=ea, b=eb))
                if ea == "main": mains[i - 1]["slits"].append(round(x + T / 2 - C, 2))
                if eb == "main": mains[i]["slits"].append(round(x + T / 2 - C, 2))
                x += T
        Lr = D_rail = Dd - C - CB
        rail_slits = [round(m["y"] + T / 2 - C, 2) for m in mains]
        iv = free_intervals(Lr, rail_slits, 3.0, Lr - LEAF_ZONE)
        need = TONGUE_LEN + SLOT
        fits = sorted([v for v in iv if v[1] - v[0] >= need], key=lambda v: v[0] - v[1])[:2]
        if not fits:
            sys.exit(f"[{dr['id']}] 側板に突起の舌（{need:.1f}mm）を置く隙間が無い。列の幅を見直す")
        tongues = sorted(round((a + b) / 2 - need / 2, 2) for a, b in fits)
        out.append(dict(dr=dr, h=h, L=L, D=Dd, lanes=lane_list, mains=mains, subs=subs,
                        rail_slits=rail_slits, tongues=tongues))
    return out

def vec(v): return "[" + ",".join(f"{x:g}" for x in v) + "]"

def placements(p):
    """部品ごとに (名前, 配置した OpenSCAD 式)"""
    h, L, D = p["h"], p["L"], p["D"]
    rs, tg = vec(p["rail_slits"]), vec(p["tongues"])
    items = [
        ("rail_L", f"translate([{E + T},{C},0]) mirror([1,0,0]) rotate([0,0,90]) rotate([90,0,0]) _rail({D},{h},{rs},{tg});"),
        ("rail_R", f"translate([{L - E - T},{C},0]) rotate([0,0,90]) rotate([90,0,0]) _rail({D},{h},{rs},{tg});"),
    ]
    for k, m in enumerate(p["mains"]):
        items.append((f"main{k}", f"translate([{C},{m['y'] + T},0]) rotate([90,0,0]) _main({L},{h},{vec(m['slits'])});"))
    for k, s in enumerate(p["subs"]):
        items.append((f"sub{k}", f"translate([{s['x']},{s['y']},0]) rotate([0,0,90]) rotate([90,0,0]) _sub({s['w']:g},{h},\"{s['a']}\",\"{s['b']}\");"))
    return items

def openscad(out, *args, allow_empty=False):
    r = subprocess.run(["openscad", "-o", str(out), *args], capture_output=True, text=True)
    empty = "top level object is empty" in r.stderr
    if r.returncode != 0 and not (allow_empty and empty):
        sys.exit(r.stderr[-2000:])
    return r.stderr

def head(tmp):
    return f"include <{SCAD}>\npart = \"none\";\n"

def check_overlap(p, tmp):
    items = placements(p)
    body = "union() {" + "".join(f"intersection() {{ {items[i][1]} {items[j][1]} }}"
                                 for i in range(len(items)) for j in range(i + 1, len(items))) + "}"
    f = tmp / f"{p['dr']['id']}_chk.scad"
    f.write_text(head(tmp) + body)
    if "top level object is empty" not in openscad(tmp / "o.stl", str(f), allow_empty=True):
        sys.exit(f"[{p['dr']['id']}] 部品が重なる")

def needs_diag(length): return length > BED - 2
def bed_ok(length, width): return (length + width) / math.sqrt(2) <= BED if needs_diag(length) else length <= BED

def main():
    check_only = "--check" in sys.argv
    cfg = json.loads((APP / "src" / "layout.json").read_text())
    plans = plan(cfg)
    floor = cfg["drawer"]["w"] * cfg["drawer"]["d"]
    tmp = pathlib.Path(tempfile.mkdtemp())
    parts, report = {}, []
    def add(key, args, length, count=1):
        parts.setdefault(key, dict(count=0, args=args, length=length))
        parts[key]["count"] += count
    for p in plans:
        dr, h, kind = p["dr"], p["h"], p["dr"]["kind"]
        rail_len = p["D"] - C - CB + CB + GRIP_R
        for sd in ("L", "R"):
            add(f"{dr['id']}_rail_{sd}", dict(part="rail", len_=p["D"], h=h, slits=p["rail_slits"], tongues=p["tongues"], side=sd), rail_len)
        for k, m in enumerate(p["mains"]):
            key = f"{dr['id']}_main" + (f"_{k + 1}" if m["slits"] else "")
            add(key, dict(part="main", len_=p["L"], h=h, slits=m["slits"]), p["L"] - 2 * C)
        for s in p["subs"]:
            key = f"{dr['id']}_sub_{s['w']:.1f}_{s['a']}-{s['b']}"
            add(key, dict(part="sub", len_=round(s["w"], 2), h=h, end_a=s["a"], end_b=s["b"]),
                s["w"] + (T if s["a"] == "main" else -C) + (T if s["b"] == "main" else -C))
        used = (2 * (E + T) * p["D"] + len(p["mains"]) * (p["L"] - 2 * C) * T
                + sum((s["w"] + T * [s["a"], s["b"]].count("main")) * T for s in p["subs"]))
        report.append((dr, used / floor * 100, p))
        check_overlap(p, tmp)
    for k, v in parts.items():
        if not bed_ok(v["length"], 20):
            sys.exit(f"{k}: P1S の台に収まらない")
    print("検査：列・区画・舌の場所・台の大きさ・部品の重なり すべて合格")
    for dr, pct, p in report:
        print(f"  {dr['name']}: 仕切りが取る床 {pct:.1f}%  側板2・主仕切り{len(p['mains'])}・小仕切り{len(p['subs'])}  舌 {len(p['tongues'])}か所/側板")
    if check_only:
        return
    for f in DIST.glob("*.stl"): f.unlink()
    lines = ["# 部品表（scripts/build_parts.py が src/layout.json から作る。直接直さない）", "",
             "すべて寝かせて刷る（STL の向きのまま）。側板は突起が上。", "",
             "| ファイル | 枚数 | 長さ(mm) | 置き方 |", "|---|---|---|---|"]
    for k, v in sorted(parts.items()):
        a = dict(v["args"]); a["diag"] = needs_diag(v["length"])
        defs = []
        for kk, vv in a.items():
            if isinstance(vv, str): defs += ["-D", f'{kk}="{vv}"']
            elif isinstance(vv, bool): defs += ["-D", f"{kk}={str(vv).lower()}"]
            elif isinstance(vv, list): defs += ["-D", f"{kk}={vec(vv)}"]
            else: defs += ["-D", f"{kk}={vv}"]
        openscad(DIST / f"{k}.stl", *defs, str(SCAD))
        lines.append(f"| `{k}.stl` | {v['count']} | {v['length']:.0f} | {'台に45°' if a['diag'] else 'そのまま'} |")
    openscad(DIST / "fit_test.stl", "-D", 'part="fit_test"', "-D", f"h={cfg['plate_h']['shallow']}", str(SCAD))
    lines.append("| `fit_test.stl` | 最初に1 | 40 | そのまま（継ぎ目の試験片） |")
    lines += ["", "| 引き出し | 列（前から） | 仕切りが取る床 |", "|---|---|---|"]
    for dr, pct, p in report:
        lanes = " ／ ".join(f"{l['label']} {w:.0f}mm" + (f"（区画 {', '.join(str(c) for c in l['cells'])}mm＋残り）" if l.get("cells") else "")
                            for _, w, l in p["lanes"])
        lines.append(f"| {dr['name']} | {lanes} | {pct:.1f}% |")
    (DIST / "parts.md").write_text("\n".join(lines) + "\n")
    if shutil.which("xvfb-run"):
        imgs = []
        for dr, pct, p in report:
            f = tmp / f"{dr['id']}_view.scad"
            body = "\n".join(f'color("{"Orange" if n.startswith("sub") else "SlateGray" if n.startswith("rail") else "SteelBlue"}") {s}'
                             for n, s in placements(p))
            f.write_text(head(tmp) + f"%translate([0,0,-1]) cube([{p['L']},{p['D']},1]);\n" + body)
            png = tmp / f"{dr['id']}.png"
            subprocess.run(["xvfb-run", "-a", "openscad", "-q", "-o", str(png), "--imgsize=1000,800",
                            "--colorscheme=Tomorrow", "--camera=0,0,0,50,0,20,0", "--viewall", "--autocenter", str(f)], check=True)
            imgs.append(png)
        try:
            from PIL import Image
            ims = [Image.open(i) for i in imgs]; w, hh = ims[0].size
            out = Image.new("RGB", (w * 2, hh * ((len(ims) + 1) // 2)), "white")
            for i, im in enumerate(ims): out.paste(im, ((i % 2) * w, (i // 2) * hh))
            out.save(DOCS / "preview-layouts.png")
        except ImportError:
            pass
    print("作成：dist/*.stl・dist/parts.md・docs/preview-layouts.png")

if __name__ == "__main__":
    main()
