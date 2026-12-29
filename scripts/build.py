#!/usr/bin/env python3
"""各アプリの src/ と shared/ から、配布用 dist/ と GAS 中間生成物を作る。

編集する正本:
  shared/ui/tokens.css
  apps/note-assessment/web/src/   （scale.js・material.css のみ。画面の正本は src）
  apps/note-assessment/src/
  apps/dance-count/src/
  apps/collection-check/src/
  apps/child-support/src/
  apps/classroom-clock/src/
  apps/group-maker/src/
  apps/homeroom-hub/src/
  apps/update-board/src/

生成物（gas/＝Apps Script に貼るものだけ。dist/＝貼らないもの：ブラウザで開く・自動で読まれる）:
  apps/note-assessment/generated/
  apps/note-assessment/gas/
  apps/dance-count/dist/
  apps/collection-check/dist/
  apps/child-support/dist/demo.html   （見本。貼らない）
  apps/classroom-clock/dist/
  apps/group-maker/dist/
  apps/child-support/gas/   （GAS に貼る3つ：Code.gs・Index.html・appsscript.json）
  apps/sociometry/gas/Code.gs   （GAS に貼る1つ：src/Code.gs の末尾に画面の HTML を全部持たせた形）
  apps/update-board/dist/        （GitHub Pages に置く。icon.png と updates.json は update-board.yml が加える）
  apps/homeroom-hub/gas/    （GAS に貼る2つ：Loader.gs・appsscript.json）
  apps/homeroom-hub/dist/auto/   （読み込み係が GitHub から取る4つ：server.js・Index.html・Clock.html・Group.html）

  python3 scripts/build.py
  python3 scripts/build.py --check
"""
import sys, pathlib, re, hashlib, base64

ROOT = pathlib.Path(__file__).resolve().parent.parent
NOTE = ROOT / "apps" / "note-assessment"
NOTE_WEB_SRC = NOTE / "web" / "src"
GAS_SRC = NOTE / "src"
GAS_GENERATED = NOTE / "generated"
NOTE_GAS = NOTE / "gas"
DANCE = ROOT / "apps" / "dance-count"
DANCE_SRC = DANCE / "src"
DANCE_DIST = DANCE / "dist"
COLLECT = ROOT / "apps" / "collection-check"
COLLECT_SRC = COLLECT / "src"
COLLECT_DIST = COLLECT / "dist"
CLOCK = ROOT / "apps" / "classroom-clock"
CLOCK_SRC = CLOCK / "src"
CLOCK_DIST = CLOCK / "dist"
CLASS = ROOT / "apps" / "child-support"
CLASS_SRC = CLASS / "src"
CLASS_DIST = CLASS / "dist"
CLASS_GAS = CLASS / "gas"
GROUP = ROOT / "apps" / "group-maker"
GROUP_SRC = GROUP / "src"
GROUP_DIST = GROUP / "dist"
SHARED_UI = ROOT / "shared" / "ui"

# PAGES の4列目は「外部通信なし」の宣言。True のページは dist から
# 外部参照（フォント・fetch・画像など）が見つかった時点で生成を止める。
# 個人情報を扱う collection-check と child-support が対象。dance-count は Google Fonts を
# 意図的に遅延読み込みする設計（src/Index.html のフォント節を見よ）なので対象外。
PAGES = [
    (DANCE_SRC / "Index.html", DANCE_DIST / "Index.html", [DANCE_SRC, SHARED_UI], False),
    (COLLECT_SRC / "Index.html", COLLECT_DIST / "Index.html", [COLLECT_SRC, SHARED_UI], True),
    (CLASS_SRC / "html" / "Index.html", CLASS_DIST / "demo.html", [CLASS_SRC], True),
    (CLOCK_SRC / "Index.html", CLOCK_DIST / "Index.html", [CLOCK_SRC], True),
    (CLOCK_SRC / "sounds.html", CLOCK_DIST / "sounds.html", [CLOCK_SRC], True),
    (GROUP_SRC / "Index.html", GROUP_DIST / "Index.html", [GROUP_SRC], True),
]

# ファイルで開くページのタブのアイコン。外部通信なしを守るため、絵を文字にして1枚の中に持たせる（正本は校務盤の src/icons）
TAB_ICONS = {
    CLOCK_DIST / "Index.html": "clock",
    GROUP_DIST / "Index.html": "grp",
}

def with_tab_icon(dest: pathlib.Path, page: str) -> str:
    name = TAB_ICONS.get(dest)
    if not name:
        return page
    svg = (ROOT / "apps" / "homeroom-hub" / "src" / "icons" / (name + ".svg")).read_bytes()
    link = '<link rel="icon" href="data:image/svg+xml;base64,%s">\n' % base64.b64encode(svg).decode()
    if "<title>" not in page:
        raise SystemExit("<title> が無いので、アイコンを入れる所が決まらない: " + str(dest))
    return page.replace("<title>", link + "<title>", 1)  # 2つ目からは、映す窓を作る文字の中

# 「外部通信なし」ページの禁止パターン。発信・読み込みどちらの形も拾う。
OFFLINE_PATTERNS = [
    r"https?://", r"url\(", r"fetch\(", r"XMLHttpRequest",
    r"<script src", r"<link", r"@import", r"sendBeacon",
    r"new Image\(", r"<img src", r"<iframe",
]
OFFLINE_RE = re.compile("|".join(OFFLINE_PATTERNS))

def external_refs(text: str):
    hits = []
    for m in OFFLINE_RE.finditer(text):
        line = text.count("\n", 0, m.start()) + 1
        hits.append("%d行目の %s" % (line, m.group(0)))
    return hits

GAS_ORDER = ["Scale.gs", "Config.gs", "Roster.gs", "Master.gs", "Lock.gs", "Hours.gs",
             "Store.gs", "Aggregate.gs", "Api.gs", "Export.gs", "Code.gs", "Setup.gs",
             "Year.gs", "Usage.gs"]
INCLUDE_HTML = re.compile(r"<\?!= include\('(\w+)'\) \?>")
INCLUDE = re.compile(r'^[ \t]*/\* @include ([\w.\-/]+) \*/[ \t]*$', re.M)

BANNER = ("/* このファイルは apps/note-assessment/web/src/scale.js から\n"
          "   scripts/build.py が作る。正本を直すこと。 */\n")

def expand_dark(css: str) -> str:
    """@dark{ … } を暗い配色の2ブロックへ展開する。"""
    out, i = [], 0
    for m in re.finditer(r'^@dark\{\n(.*?)^\}\n', css, re.S | re.M):
        body = m.group(1)
        indented = "".join(("  " + line if line.strip() else line) + "\n"
                           for line in body.rstrip("\n").split("\n"))
        out.append(css[i:m.start()])
        out.append(
            "@media (prefers-color-scheme:dark){\n"
            "  :root:not([data-theme=\"light\"]){\n" + indented + "  }\n}\n"
            ":root[data-theme=\"dark\"]{\n" + body + "}\n")
        i = m.end()
    out.append(css[i:])
    return "".join(out)

def include_file(name: str, search_dirs) -> pathlib.Path:
    for directory in search_dirs:
        candidate = directory / name
        if candidate.exists():
            return candidate
    raise SystemExit("include元が見つからない: " + name)

HTML_HEAD = ("<!doctype html>\n<html lang=\"ja\">\n<head>\n"
             "<meta charset=\"utf-8\">\n"
             "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n")
HTML_TAIL = "\n</body>\n</html>\n"

def html_doc(body: str) -> str:
    """静的ページを完全な HTML 文書に包む。src は <title> 始まりの
    フラグメントなので、head の後ろにそのまま置く。最初の非 head 要素で
    ブラウザが自動的に body を開く（<title> は head に入ったまま動く）。
    lang=\"ja\" が無いと漢字を中国語系字形で出す端末があるので必ず付ける。
    src 自身が完全文書（<!doctype 始まり）のものは包まずそのまま返す。"""
    if body.lstrip().lower().startswith("<!doctype"):
        return body
    return HTML_HEAD + body.rstrip("\n") + HTML_TAIL

def expand_css(path: pathlib.Path, search_dirs) -> str:
    """css ファイル内の /* @include */ を再帰的に展開する。
    tokens.css が base.css を読むような、共有cssの層構造に使う。"""
    def sub(match):
        name = match.group(1)
        included = expand_css(include_file(name, search_dirs), search_dirs).rstrip("\n")
        return ("/* ▼ %s から ▼ */\n" % name
                + included
                + "\n/* ▲ %s ここまで ▲ */" % name)
    return INCLUDE.sub(sub, path.read_text(encoding="utf-8"))

def render(src: pathlib.Path, search_dirs) -> str:
    body = src.read_text(encoding="utf-8")
    seen = []
    def sub(match):
        name = match.group(1)
        seen.append(name)
        if name.endswith(".css"):
            included = expand_css(include_file(name, search_dirs), search_dirs)
            included = expand_dark(included.rstrip("\n") + "\n").rstrip("\n")
        else:
            # js の中の /* @include */ も展開する（大きな画面のファイルを、同じ閉じた範囲のまま部品に分けるため）
            included = expand_css(include_file(name, search_dirs), search_dirs).rstrip("\n")
        return ("/* ▼ src/%s から。直すのは src のほう ▼ */\n" % name
                + included
                + "\n/* ▲ src/%s ここまで ▲ */" % name)
    out = INCLUDE.sub(sub, body)
    if "@include" in out:
        raise SystemExit("差し込みきれていない @include が %s に残っている" % src.name)
    print("  %-18s ← %s" % (src.name, ", ".join(seen)))
    return out

def gas_targets():
    note = ("<!-- apps/note-assessment/web/src/%s から scripts/build.py が作る。"
            " 正本を直すこと。 -->\n")
    scale = (NOTE_WEB_SRC / "scale.js").read_text(encoding="utf-8")
    yield GAS_GENERATED / "Scale.gs", BANNER + scale
    yield GAS_GENERATED / "scale.html", note % "scale.js" + "<script>\n" + scale + "</script>\n"

    material = expand_dark(expand_css(NOTE_WEB_SRC / "material.css", [NOTE_WEB_SRC, SHARED_UI]))
    yield GAS_GENERATED / "material.html", note % "material.css" + "<style>\n" + material + "</style>\n"

    tokens = expand_dark(expand_css(SHARED_UI / "tokens.css", [SHARED_UI]))
    token_note = ("<!-- shared/ui/tokens.css から scripts/build.py が作る。"
                  " 正本を直すこと。 -->\n")
    yield GAS_GENERATED / "tokens.html", token_note + "<style>\n" + tokens + "</style>\n"

def gas_file(name: str) -> pathlib.Path:
    generated = GAS_GENERATED / name
    return generated if generated.exists() else GAS_SRC / name

def merged_code() -> str:
    parts = []
    for name in GAS_ORDER:
        body = gas_file(name).read_text(encoding="utf-8").rstrip("\n")
        parts.append("/* ==================== %s ==================== */\n" % name + body)
    # 1行目の gas/src/ は今の src/ のこと。直すと貼り直しが要るので、次に中身を変える時に一緒に直す
    return ("/* apps/note-assessment/gas/src/ と generated/ をまとめて\n"
            "   scripts/build.py が作る。正本を直すこと。 */\n\n"
            + "\n\n".join(parts) + "\n")

def merged_html(name: str) -> str:
    src = (GAS_SRC / name).read_text(encoding="utf-8")
    def sub(match):
        fragment = (GAS_GENERATED / (match.group(1) + ".html")).read_text(
            encoding="utf-8").rstrip("\n")
        return fragment
    out = INCLUDE_HTML.sub(sub, src)
    if "include(" in out:
        raise SystemExit("差し込みきれていない include() が %s に残っている" % name)
    return out

def top_selectors(css: str):
    """@media などの塊の外にある規則のセレクタを、出てくる順に返す（コメントは除く）。"""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out, i, n = [], 0, len(css)
    while i < n:
        if css[i].isspace():
            i += 1
            continue
        if css[i] == "@":
            depth, k = 0, i
            while k < n:
                if css[k] == "{":
                    depth += 1
                elif css[k] == "}":
                    depth -= 1
                    if depth == 0:
                        k += 1
                        break
                elif css[k] == ";" and depth == 0:
                    k += 1
                    break
                k += 1
            i = k
            continue
        k = css.find("{", i)
        if k < 0:
            break
        out.append(re.sub(r"\s+", " ", css[i:k]).strip())
        i = css.find("}", k) + 1
    return out

def check_css_dups():
    """child-support の css/*.css で、同じセレクタの規則が2か所にあれば止める。
    後から足した規則が前の規則を黙って上書きし、どちらを直せばよいか分からなくなるため。"""
    seen, dups = {}, []
    for f in sorted((CLASS_SRC / "css").glob("[0-9]*.css")):
        for sel in top_selectors(f.read_text(encoding="utf-8")):
            if sel in seen:
                dups.append("%s（%s と %s）" % (sel, seen[sel], f.name))
            else:
                seen[sel] = f.name
    if dups:
        raise SystemExit("child-support の css に同じセレクタが2か所あります。1つにまとめてください: " + "、".join(dups))

def class_gas_targets():
    """child-support の GAS 一式。Code.gs は config.js・engine.js・report.js・server.gs をこの順につなぐ
    （サーバーも画面と同じ計算の正本を使う）。版の印は note-assessment と同じく内容のハッシュ。"""
    parts = []
    for name in ("core/config.js", "core/engine.js", "core/report.js", "server/server.gs"):
        body = (CLASS_SRC / name).read_text(encoding="utf-8").rstrip("\n")
        parts.append("/* ==================== %s ==================== */\n" % name + body)
    code = ("/* apps/child-support/src/ の config.js・engine.js・report.js・server.gs をつないで\n"
            "   scripts/build.py が作る。正本を直すこと。 */\n\n" + "\n\n".join(parts) + "\n")
    page = html_doc(render(CLASS_SRC / "html" / "Index-gas.html", [CLASS_SRC]))
    hits = external_refs(page)
    if hits:
        raise SystemExit("child-support の GAS 画面に外部参照があります: " + "、".join(hits))
    yield CLASS_GAS / "Code.gs", code
    yield CLASS_GAS / "Index.html", page
    yield CLASS_GAS / "appsscript.json", (CLASS_SRC / "server" / "appsscript.json").read_text(encoding="utf-8")

def dist_targets():
    yield NOTE_GAS / "Code.gs", merged_code()
    for name in ("student.html", "teacher.html", "hello.html"):
        yield NOTE_GAS / name, merged_html(name)
    yield NOTE_GAS / "appsscript.json", (GAS_SRC / "appsscript.json").read_text(encoding="utf-8")

# 手貼り運用の版ずれ検知。gas/ 一式（焼き込み前の本文）の内容ハッシュから
# BUILD 値を決め、各ファイルの @@BUILD@@ 印に同じ値を焼き込む。
# 生成時刻ではなく内容ハッシュにするのは、--check の決定性（gas/ ≡ 正本からの
# fresh render）を保つため。appsscript.json は JSON で印を置けないので、
# ハッシュの入力だけに含める。
BUILD_TOKEN = "@@BUILD@@"

def build_stamp(arts):
    digests = [hashlib.sha256(built.encode("utf-8")).hexdigest()[:8]
               for _, built in arts]
    build = "BUILD_" + hashlib.sha256("".join(digests).encode("utf-8")).hexdigest()[:12]
    return build, [(d, c.replace(BUILD_TOKEN, build)) for d, c in arts]

def write_or_check(dest: pathlib.Path, built: str, check: bool, bad):
    if check:
        current = dest.read_text(encoding="utf-8") if dest.exists() else ""
        if current != built:
            bad.append(str(dest.relative_to(ROOT)))
    else:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(built, encoding="utf-8")

SOCIO = ROOT / "apps" / "sociometry"
SOCIO_HTML = ["App", "SocioView", "EntryView", "Analysis", "Seats", "Sidebar", "Sociogram", "Entry"]

def socio_targets():
    import json
    code = (SOCIO / "src" / "Code.gs").read_text(encoding="utf-8")
    pages = {n: (SOCIO / "src" / (n + ".html")).read_text(encoding="utf-8") for n in SOCIO_HTML}
    tail = ("\n\n/* ========== 画面の HTML（scripts/build.py が src/*.html から作る。ここは直さず src を直す） ========== */\n"
            "const HTML_ = " + json.dumps(pages, ensure_ascii=False, indent=0) + ";\n")
    head = "// 生成物：apps/sociometry/src から scripts/build.py が作る。GAS には、このファイル1つを「コード.gs」に貼る（HTML ファイルは要らない）\n"
    yield SOCIO / "gas" / "Code.gs", head + code + tail

HUB = ROOT / "apps" / "homeroom-hub"

COMMENT = re.compile(r'^[ \t]*/\*(?:(?!\*/).)*\*/[ \t]*\n|[ \t]+/\*(?:(?!\*/).)*\*/[ \t]*$', re.M | re.S)

def slim(text: str) -> str:
    """配る物から、行の頭か行の終わりにあるコメントを除く。読み込み係は呼ばれるたびに server.js を読み直すので、小さいほど速い。
    行の途中のコメントは残す（文字列の中の /* と見分けなくて済む）。"""
    return COMMENT.sub("", text)

def hub_targets():
    """homeroom-hub の GAS 一式。アイコンは src/icons/<アプリの記号>.svg・.png をそのまま文字にして持たせる
    （アイコンを足す時は、ファイルを置くだけでよい）。"""
    import base64, json
    src = HUB / "src"
    kinds = {".svg": "image/svg+xml", ".png": "image/png"}
    icons = {f.stem: "data:%s;base64,%s" % (kinds[f.suffix], base64.b64encode(f.read_bytes()).decode())
             for f in sorted((src / "icons").iterdir()) if f.suffix in kinds}
    page = html_doc(render(src / "Index.html", [src]))
    if page.count("/* @icons */") != 1:
        raise SystemExit("homeroom-hub の Index.html に /* @icons */ が1つありません")
    page = slim(page.replace("/* @icons */", "var REAL = " + json.dumps(icons, indent=0) + ";"))
    parts = [(src / "server" / n).read_text(encoding="utf-8").rstrip("\n") for n in ("Code.gs", "read.gs", "roster.gs", "move.gs", "seat.gs", "day.gs", "mate.gs")]
    yield HUB / "dist" / "auto" / "server.js", ("/* apps/homeroom-hub/src/server/ の Code.gs・read.gs・roster.gs・move.gs・seat.gs・day.gs・mate.gs をつないで scripts/build.py が作る。正本を直すこと。 */\n"
                                     + slim("\n\n".join(parts) + "\n"))
    yield HUB / "dist" / "auto" / "Index.html", page
    # 中に入れるアプリ。正本はそれぞれのアプリの src。ファイルで配る dist と同じ画面を持たせる
    yield HUB / "dist" / "auto" / "Clock.html", slim(html_doc(render(CLOCK_SRC / "Index.html", [CLOCK_SRC])))
    yield HUB / "dist" / "auto" / "Group.html", slim(html_doc(render(GROUP_SRC / "Index.html", [GROUP_SRC])))
    for n in ("Loader.gs", "appsscript.json"):
        yield HUB / "gas" / n, (src / "server" / n).read_text(encoding="utf-8")

BOARD = ROOT / "apps" / "update-board"

def board_targets():
    """更新盤。GitHub Pages に置く1枚。アイコンは校務盤と同じ物を文字にして持たせる（更新の一覧 updates.json は GitHub の自動処理が作る）。"""
    import json
    src, ledger = BOARD / "src", json.loads((BOARD / "src" / "ledger.json").read_text(encoding="utf-8"))
    pic = {}
    for a in ledger["apps"]:
        f = next((HUB / "src" / "icons").glob(a["id"] + ".*"))
        pic[a["id"]] = "data:image/%s;base64,%s" % ("svg+xml" if f.suffix == ".svg" else "png", base64.b64encode(f.read_bytes()).decode())
    ledger.pop("_")
    page = render(src / "index.html", [src])
    for key, val in (("__PIC__", pic), ("__LEDGER__", ledger)):
        if page.count('"%s"' % key) != 1:
            raise SystemExit("update-board の index.html に %s が1つありません" % key)
        page = page.replace('"%s"' % key, json.dumps(val, ensure_ascii=False).replace("</", "<\\/"))
    yield BOARD / "dist" / "index.html", page
    yield BOARD / "dist" / "manifest.json", (src / "manifest.json").read_text(encoding="utf-8")

def main():
    check = "--check" in sys.argv
    check_css_dups()
    bad = []
    print("生成物を確認" if check else "生成")

    for src, dest, search_dirs, offline in PAGES:
        body = html_doc(render(src, search_dirs))
        if offline:
            hits = external_refs(body)
            if hits:
                print("  × %-18s 外部参照があります: %s" % (dest.name, "、".join(hits)))
                bad.append(str(dest.relative_to(ROOT)) + "（外部通信禁止なのに外部参照あり）")
                continue
        write_or_check(dest, with_tab_icon(dest, body), check, bad)

    for dest, built in gas_targets():
        write_or_check(dest, built, check, bad)
        if not check:
            print("  %-18s ← 正本" % dest.name)

    build, stamped = build_stamp(list(dist_targets()))
    for dest, built in stamped:
        write_or_check(dest, built, check, bad)
        if not check:
            print("  %-18s ← note-assessment/src + generated（%s）" % (("gas/" + dest.name), build))

    build, stamped = build_stamp(list(class_gas_targets()))
    for dest, built in stamped:
        write_or_check(dest, built, check, bad)
        if not check:
            print("  %-18s ← child-support/src（%s）" % (("gas/" + dest.name), build))

    for dest, built in socio_targets():
        write_or_check(dest, built, check, bad)
        if not check:
            print("  %-18s ← sociometry/src（HTML を同梱）" % ("gas/" + dest.name))

    for dest, built in hub_targets():
        write_or_check(dest, built, check, bad)
        if not check:
            print("  %-18s ← homeroom-hub/src" % ("%s/%s" % (dest.parent.name, dest.name)))

    for dest, built in board_targets():
        write_or_check(dest, built, check, bad)
        if not check:
            print("  %-18s ← update-board/src" % dest.name)

    if bad:
        print("\n" + ("正本と一致しない生成物" if check else "作れなかった生成物") + ":\n  " + "\n  ".join(bad))
        if check:
            print("python3 scripts/build.py で作り直す")
        return 1
    if check:
        print("\n一致している")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
