#!/usr/bin/env python3
"""src/layout.json から部品の STL・部品表・配置の確認図を作り、検査する。要 OpenSCAD。

  python3 scripts/build_parts.py            # STL・部品表・確認図を作る
  python3 scripts/build_parts.py --check    # 寸法と重なりの検査だけ（STL は作らない）

検査：①列の幅の合計が引き出しに収まる ②部品が P1S の台（256mm角）に収まる
      ③主仕切りと小仕切り、小仕切りどうしが重ならない（OpenSCAD で交わりを計算）
"""
import json, math, pathlib, subprocess, sys, tempfile, shutil

APP = pathlib.Path(__file__).resolve().parent.parent
SCAD = APP / "src" / "organizer.scad"
DIST = APP / "dist"
DOCS = APP / "docs"
BED = 256.0
T = 1.6           # 板の厚さ（organizer.scad の t と main_t に合わせる）
GRIP = 1.0        # 板ばねの先が壁へ押し込まれる量（organizer.scad の grip）
FOOT_W, FOOT_X = 14, 0.75 + 2.5 + 3   # 足の幅・壁から足の内側の面まで
HOOK_W, POST, CL, TONGUE, LIP_T = 12, 2.0, 0.3, 2.0, 1.6
MIN_LANE = 15     # 最後の列がこれより狭ければ誤り

def plan(cfg):
    """引き出しごとに、主仕切りと小仕切りの位置・部品を決める。"""
    W, D = cfg["drawer"]["w"], cfg["drawer"]["d"]
    out = []
    for dr in cfg["drawers"]:
        h = cfg["plate_h"][dr["kind"]]
        main_span, cross = (W, D) if dr["dir"] == "x" else (D, W)
        lanes = dr["lanes"]
        fixed = sum(l["w"] for l in lanes[:-1]) + T * (len(lanes) - 1)
        rest = cross - fixed
        if rest < MIN_LANE:
            sys.exit(f"[{dr['id']}] 列の幅の合計が引き出しに収まらない（最後の列 {rest:.1f}mm）")
        pos, lane_list, mains = 0.0, [], []
        for i, l in enumerate(lanes):
            w = l.get("w", rest) if i < len(lanes) - 1 else rest
            lane_list.append((pos, w, l))
            pos += w
            if i < len(lanes) - 1:
                mains.append(pos); pos += T
        subs = []
        for i, (lp, w, l) in enumerate(lane_list):
            end_a = "foot" if i == 0 else "hook"
            end_b = "foot" if i == len(lane_list) - 1 else "hook"
            s = 0.0
            cells = l.get("cells", [])
            for cl in cells:
                s += cl
                if s + T + MIN_LANE > main_span:
                    sys.exit(f"[{dr['id']}] 「{l['label']}」の区画が主仕切りより長い")
                subs.append(dict(lane=i, lane_pos=lp, w=w, at=s, a=end_a, b=end_b))
                s += T
        out.append(dict(dr=dr, h=h, span=main_span, cross=cross, mains=mains, lanes=lane_list, subs=subs))
    return out

def part_key_main(kind, span): return f"main_{kind}_{span:g}"
def part_key_sub(kind, w, a, b): return f"sub_{kind}_{w:.1f}_{a}-{b}"

def needs_diag(length, width):
    return length > BED - 2

def bed_ok(length, width, height):
    if height > BED: return False
    if not needs_diag(length, width):
        return length <= BED and width <= BED
    return (length + width) / math.sqrt(2) <= BED

def scad_defs(**kw):
    args = []
    for k, v in kw.items():
        args += ["-D", f'{k}="{v}"' if isinstance(v, str) else f"{k}={str(v).lower() if isinstance(v, bool) else v}"]
    return args

def openscad(out, *args, allow_empty=False):
    r = subprocess.run(["openscad", "-o", str(out), *args], capture_output=True, text=True)
    empty = "top level object is empty" in r.stderr
    if r.returncode != 0 and not (allow_empty and empty):
        sys.exit(r.stderr[-2000:])
    return r.stderr

def assembly_scad(p, mode):
    """mode: view | mains_x_subs | subs_x_subs"""
    dr = p["dr"]; h = p["h"]; L = []
    L.append(f'use <{SCAD}>')
    # organizer.scad の部品を呼ぶため、変数を渡す小さなラッパを作る
    def main_call(y):
        tr = (f"translate([0,{y + T/2},0])" if dr["dir"] == "x"
              else f"translate([{y + T/2},0,0]) rotate([0,0,90])")
        return f'{tr} main_at(span={p["span"]}, h={h});'
    def sub_call(s):
        if dr["dir"] == "x":
            tr = f"translate([{s['at'] + T/2},{s['lane_pos']},0]) rotate([0,0,90])"
        else:
            tr = f"translate([{s['lane_pos']},{s['at'] + T/2},0])"
        return f'{tr} sub_at(span={s["w"]}, h={h}, a="{s["a"]}", b="{s["b"]}");'
    mains = "\n".join(main_call(y) for y in p["mains"])
    subs = [sub_call(s) for s in p["subs"]]
    if mode == "view":
        W, D = (p["span"], p["cross"]) if dr["dir"] == "x" else (p["cross"], p["span"])
        L.append(f"%translate([0,0,-1]) cube([{W},{D},1]);")
        L.append(f'color("SteelBlue") {{ {mains} }}')
        L.append('color("Orange") {' + "\n".join(subs) + "}")
    elif mode == "mains_x_subs":
        L.append("intersection() { union() {" + mains + "} union() {" + "\n".join(subs) + "} }")
    else:
        items = subs if mode == "subs_x_subs" else [main_call(y) for y in p["mains"]]
        pairs = [(i, j) for i in range(len(items)) for j in range(i + 1, len(items))]
        L.append("union() {" + "".join(f"intersection() {{ {items[i]} {items[j]} }}" for i, j in pairs) + "}")
    return "\n".join(L)

WRAP = '''
include <{scad}>
part = "none";
module main_at(span, h) {{ _main(span, h); }}
module sub_at(span, h, a, b) {{ _sub(span, h, a, b); }}
'''
# include では organizer.scad の末尾の出力も走るので、part="none" で止める

def check_overlap(p, tmp):
    for mode in ("mains_x_subs", "subs_x_subs", "mains_x_mains"):
        if mode == "mains_x_subs" and not (p["mains"] and p["subs"]): continue
        if mode == "subs_x_subs" and len(p["subs"]) < 2: continue
        if mode == "mains_x_mains" and len(p["mains"]) < 2: continue
        f = tmp / f"{p['dr']['id']}_{mode}.scad"
        f.write_text(assembly_scad(p, mode).replace(f"use <{SCAD}>", f"use <{tmp / 'wrap.scad'}>"))
        err = openscad(tmp / "o.stl", str(f), allow_empty=True)
        if "top level object is empty" not in err:
            sys.exit(f"[{p['dr']['id']}] 部品が重なる（{mode}）")

def main():
    check_only = "--check" in sys.argv
    cfg = json.loads((APP / "src" / "layout.json").read_text())
    plans = plan(cfg)
    floor = cfg["drawer"]["w"] * cfg["drawer"]["d"]
    tmp = pathlib.Path(tempfile.mkdtemp())
    (tmp / "wrap.scad").write_text(WRAP.format(scad=SCAD))
    parts = {}   # key -> dict(count, args, length, height)
    report = []
    for p in plans:
        dr, h, kind = p["dr"], p["h"], p["dr"]["kind"]
        k = part_key_main(kind, p["span"])
        L = p["span"] + 2 * GRIP
        parts.setdefault(k, dict(count=0, args=dict(part="main", span=p["span"], h=h), length=L, width=FOOT_W, height=h))
        parts[k]["count"] += len(p["mains"])
        for s in p["subs"]:
            k = part_key_sub(kind, s["w"], s["a"], s["b"])
            Ls = s["w"] + sum((CL + T + LIP_T) if e == "hook" else GRIP for e in (s["a"], s["b"]))
            parts.setdefault(k, dict(count=0, args=dict(part="sub", span=round(s["w"], 2), h=h, end_a=s["a"], end_b=s["b"]),
                                     length=Ls, width=max(FOOT_W, HOOK_W), height=h + CL + TONGUE))
            parts[k]["count"] += 1
        foot = FOOT_X * FOOT_W   # 壁際の足が取る床（板ばねの後ろのすき間も含めて数える）
        used = (len(p["mains"]) * ((p["span"] - 2 * FOOT_X) * T + 2 * foot)
                + sum((s["w"] - 2 * FOOT_X) * T + foot * [s["a"], s["b"]].count("foot")
                      + POST * HOOK_W * [s["a"], s["b"]].count("hook") for s in p["subs"]))
        report.append((dr, used / floor * 100, p))
        check_overlap(p, tmp)
    for k, v in parts.items():
        if not bed_ok(v["length"], v["width"], v["height"]):
            sys.exit(f"{k}: P1S の台に収まらない")
    print("検査：列の幅・台の大きさ・部品の重なり すべて合格")
    for dr, pct, p in report:
        print(f"  {dr['name']}: 仕切りが取る床 {pct:.1f}%  主仕切り {len(p['mains'])}枚・小仕切り {len(p['subs'])}枚")
    if check_only:
        return
    for f in DIST.glob("*.stl"): f.unlink()
    lines = ["# 部品表（scripts/build_parts.py が src/layout.json から作る。直接直さない）", "",
             "| ファイル | 枚数 | 長さ×高さ(mm) | 置き方（STLの向きのまま立てて刷る） |", "|---|---|---|---|"]
    for k, v in sorted(parts.items()):
        diag = needs_diag(v["length"], v["width"])
        openscad(DIST / f"{k}.stl", *scad_defs(**v["args"], diag=diag), str(SCAD))
        lines.append(f"| `{k}.stl` | {v['count']} | {v['length']:.0f}×{v['height']:.1f} | {'台に45°' if diag else 'そのまま'}{'（逆さ）' if k.startswith('sub') else ''} |")
    lines += ["", "| 引き出し | 列（前または左から） | 仕切りが取る床 |", "|---|---|---|"]
    for dr, pct, p in report:
        lanes = " ／ ".join(f"{l['label']} {w:.0f}mm" + (f"（区画 {', '.join(str(c) for c in l['cells'])}mm＋残り）" if l.get("cells") else "")
                            for _, w, l in p["lanes"])
        lines.append(f"| {dr['name']} | {lanes} | {pct:.1f}% |")
    (APP / "dist" / "parts.md").write_text("\n".join(lines) + "\n")
    # 確認図
    if shutil.which("xvfb-run"):
        imgs = []
        for dr, pct, p in report:
            f = tmp / f"{dr['id']}_view.scad"
            f.write_text(assembly_scad(p, "view").replace(f"use <{SCAD}>", f"use <{tmp / 'wrap.scad'}>"))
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
