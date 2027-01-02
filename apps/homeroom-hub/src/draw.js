/* 図を描く部品：箱・孔・線・ミニ画面・光。Index.html の1つの閉じた範囲に、figure.js・manage.js・main.js と並べて差し込む */
var FONT = getComputedStyle(document.body).fontFamily, /* 図の字も画面と同じ日本語フォントで描く（名前の並びは style.css だけに書く） */
 
  $ = function (i) {
    return document.getElementById(i);
  },
  RAD = Math.PI / 180;
var D = 285,
  GAPH = 3,
  DEEP = 24,
  TINT = {
    neon: { send: ["#1fd0ff", "#12c4ff"], tie: ["#ff4fae", "#ff4fae"], learn: ["#b8ff2e", "#a2f000"] },
    clay: { send: ["#3f97e8", "#3f97e8"], tie: ["#f5b8d6", "#f5b8d6"], learn: ["#c7e58a", "#c7e58a"] },
  };
function hue(n) {
  if (n.paste) return n.hue || "#dcc692";
  return n.shine || (skin === "black" && n.c) ? "#14161b" : n.c ? TINT[skin][n.c][pal.paper ? 1 : 0] : pal.paper ? "#e3e9f1" : "#2a527f";
}
/* 図に出すアプリとつながり。main.js の rebuild() が台帳から作り直す */
var NODES = {},
  LINKS = {},
  BOARD = { x0: -666, x1: 666, y0: -391, y1: 391 };
var ICON = {
  roster: '<circle cx="8" cy="8" r="3"/><path d="M3 19c0-3 2-5 5-5s5 2 5 5M16 7h5M16 12h5M17 17h4"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
  care: '<path d="M12 20S4 15 4 9.500A4 4 0 0 1 12 8a4 4 0 0 1 8 1.500C20 15 12 20 12 20z"/>',
  apart: '<circle cx="7" cy="12" r="2.500"/><circle cx="17" cy="12" r="2.500"/><path d="M12 4v16M4 6 2 4M20 6l2-2"/>',
  mix: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  seat: '<rect x="4" y="5" width="6" height="5" rx="1"/><rect x="14" y="5" width="6" height="5" rx="1"/><rect x="4" y="14" width="6" height="5" rx="1"/><rect x="14" y="14" width="6" height="5" rx="1"/>',
  cal: '<rect x="4" y="5.500" width="16" height="15" rx="2.500"/><path d="M4 10h16M8.500 3v4M15.500 3v4M9 15.500l2 2 4-4"/>',
  absent: '<circle cx="10" cy="8" r="3"/><path d="M4 19c0-3 2.500-5 6-5M15 14l6 6M21 14l-6 6"/>',
  paste: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2M12 10v6M9.500 13.500 12 16l2.500-2.500"/>',
  plug: '<path d="M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  bang: '<path d="M12 5v9M12 19v.01"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  map: '<rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 12H4M20 12h-5M12 9V4M12 20v-5"/>',
};
function ic(i) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[i] + "</svg>";
}
/* 角を丸める。束の線（lane＝中央からのずれ）は、角でも間がそろうように、内側を小さく外側を大きく曲げる */
function bend(p, lane) {
  var o = [p[0]];
  for (var i = 1; i < p.length - 1; i++) {
    var a = p[i - 1],
      b = p[i],
      c = p[i + 1],
      la = Math.hypot(b[0] - a[0], b[1] - a[1]),
      lc = Math.hypot(c[0] - b[0], c[1] - b[1]),
      q = Math.min(22 - (lane || 0) * Math.sign(Math.round((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]))), la / 2, lc / 2),
      s = [b[0] + ((a[0] - b[0]) * q) / la, b[1] + ((a[1] - b[1]) * q) / la],
      e = [b[0] + ((c[0] - b[0]) * q) / lc, b[1] + ((c[1] - b[1]) * q) / lc];
    for (var j = 0; j <= 6; j++) {
      var t = j / 6,
        u = 1 - t;
      o.push([u * u * s[0] + 2 * u * t * b[0] + t * t * e[0], u * u * s[1] + 2 * u * t * b[1] + t * t * e[1]]);
    }
  }
  o.push(p[p.length - 1]);
  return o;
}
var iconFace = "icon",
  mode = "plan",
  skin = "black",
  face = "screen",
  tags = "0",
  hot = null,
  rise = 0,
  riseT = 0,
  flow = "pump",
  kb = false,
  off = {},
  sel = null,
  arr = null /* 配置を変えている間だけ、その控え（arrange.js） */,
  open = null,
  raf = 0,
  last = 0,
  calm = matchMedia("(prefers-reduced-motion:reduce)").matches,
  B = $("back"),
  U = $("hub"),
  gu = U.getContext("2d"),
  gb = B.getContext("2d"),
  W,
  H,
  Q,
  pal = {},
  wires = [],
  toastT;
var HOME = { yaw: 17, tilt: 52 },
  view = { yaw: 17, tilt: 52 },
  cam = { yaw: 17, tilt: 52, k: 1, x: 0, y: 0, sx: 0, sy: 0, f: 0 },
  from = null,
  goal = null,
  tw = 1;
var C, SN, ST, CT, k, quarter, tc, ts;
function name(i) {
  return NODES[i].name;
}
/* まだ動いていない線：どちらかのアプリが未接続か、受け渡しをまだ作っていない */
function dead(l) {
  return !!(off[l.a] || off[l.b] || l.how === "plan");
}
/* 最新の内容が届いていない線（赤く途切れる）。止まった時は、切れ目に×も付ける */
function broken(l) {
  return !dead(l) && (l.st === "wait" || l.st === "fail");
}
/* 切れ目を押した時にすること。名簿は、変わる所を見せる画面を開く。取り込み画面のあるアプリは、それを開く */
function mend(l) {
  if (l.feed) return "名簿の画面を開く";
  return l.how === "auto" && NODES[l.b].pull && NODES[l.b].url ? "取り込みの画面を開く" : "";
}
function setCam() {
  var a = cam.yaw * RAD,
    b = cam.tilt * RAD;
  C = Math.cos(a);
  SN = Math.sin(a);
  ST = Math.sin(b);
  CT = Math.cos(b);
  if (cam.tilt > 89.9) CT = 0;
  k = cam.k;
  quarter = Math.round(cam.yaw / 90) * 90;
  tc = Math.cos((cam.yaw - quarter) * RAD);
  ts = Math.sin((cam.yaw - quarter) * RAD);
}
/* 床に置いた道具は、盤の面より板の厚みだけ低い。描く・触れる間だけ、高さの原点を床へ下ろす。主役になって近寄る時は、盤の高さまで上がる */
var LOW = 0;
function lowOf(i) { return NODES[i] && NODES[i].floor ? -THICK * (i === sel ? 1 - cam.f : 1) : 0; }
function onLow(i, f) { var o = LOW; LOW = lowOf(i); f(); LOW = o; }
function P(x, y, h) {
  x -= cam.x;
  y -= cam.y;
  return [cam.sx + (x * C - y * SN) * k, cam.sy + ((x * SN + y * C) * ST - ((h || 0) + LOW) * CT) * k];
}
/* 盤・離れ島・ToDoの小島の角を全部集め、見えている形がちょうど収まる大きさと真ん中を決める（四角く囲うと、斜めの盤のまわりの空きが無駄になる） */
function fitShown(v, a, b) {
  var c = Math.cos(a), s = Math.sin(a), S = Math.sin(b), T = Math.cos(b), p = dockBox().concat([[BOARD.x0, BOARD.y0], [BOARD.x1, BOARD.y0], [BOARD.x0, BOARD.y1], [BOARD.x1, BOARD.y1]]), L = 1e9, M = -1e9, N = 1e9, O = -1e9;
  Object.keys(NODES).forEach(function (i) { var n = NODES[i], r = n.w / 2 + (n.rim || 4); if (n.isle || n.floor) p.push([n.x - r, n.y - r], [n.x + r, n.y - r], [n.x - r, n.y + r], [n.x + r, n.y + r]); });
  p.forEach(function (q) { var x = q[0] * c - q[1] * s, y = (q[0] * s + q[1] * c) * S; L = Math.min(L, x); M = Math.max(M, x); N = Math.min(N, y); O = Math.max(O, y + THICK * T); });
  var z = Math.min((W - 24) / (M - L), (H - 36) / (O - N)), x = (L + M) / 2, y = (N + O) / 2 / S;
  return { yaw: v.yaw, tilt: v.tilt, x: x * c + y * s, y: -x * s + y * c, sx: W / 2, sy: H / 2, k: z, f: 0 };
}
function fitAll(v) {
  var a = v.yaw * RAD,
    b = v.tilt * RAD,
    X = 0,
    Y = 0,
    m = arr ? inset() : [0, 0, 0, 0]; /* 上・右・下・左に空ける幅 */
  if (!arr) return fitShown(v, a, b);
  var o = BOARD.o,
    cx = (o.x0 + o.x1) / 2,
    cy = (o.y0 + o.y1) / 2,
    hw = (o.x1 - o.x0) / 2 + 4,
    hh = (o.y1 - o.y0) / 2 + 6;
  [
    [1, 1],
    [1, -1],
  ].forEach(function (s) {
    var x = s[0] * hw,
      y = s[1] * hh;
    X = Math.max(X, Math.abs(x * Math.cos(a) - y * Math.sin(a)));
    Y = Math.max(Y, Math.abs((x * Math.sin(a) + y * Math.cos(a)) * Math.sin(b)));
  });
  var T = (THICK * Math.cos(b)) / 2; /* 板の厚みの半分。下へ出る分も画面に収め、その分だけ上へ寄せる */
  var z = Math.min(((W - m[1] - m[3]) / 2 - 10) / X, ((H - m[0] - m[2]) / 2 - 4) / (Y + T));
  return { yaw: v.yaw, tilt: v.tilt, x: cx, y: cy, sx: (W + m[3] - m[1]) / 2, sy: (H + m[0] - m[2]) / 2 - T * z, k: z, f: 0 };
}
/* 拡大縮小。view.z＝全体が収まる大きさの何倍か、view.at＝画面の真ん中に来る盤の上の点 */
var ZOOM = [0.6, 5];
function zoomed(f) {
  var z = view.z || 1;
  if (z === 1) return f;
  var lim = function (v, a, b) {
    var r = ((b - a) / 2) * Math.max(0, 1 - 1 / z),
      c = (a + b) / 2;
    return Math.max(c - r, Math.min(c + r, v));
  };
  var d = dockBox(), o = BOARD.o, xs = d.map(function (p) { return p[0]; }).concat(o.x0, o.x1), ys = d.map(function (p) { return p[1]; }).concat(o.y0, o.y1); /* ToDoの小島まで寄れる */
  view.at = [lim(view.at ? view.at[0] : f.x, Math.min.apply(0, xs), Math.max.apply(0, xs)), lim(view.at ? view.at[1] : f.y, Math.min.apply(0, ys), Math.max.apply(0, ys))];
  f.x = view.at[0];
  f.y = view.at[1];
  f.k *= z;
  return f;
}
/* 画面の (X, Y) の下にある盤の点を動かさずに、倍率を変える。(X2, Y2) は、その点を持って行く先（2本指でずらした時） */
function zoomAt(X, Y, r, X2, Y2) {
  fly(true);
  for (var i in goal) cam[i] = goal[i];
  setCam();
  var was = view.z || 1,
    z = Math.max(ZOOM[0], Math.min(ZOOM[1], was * r)),
    f = fitAll(view),
    on = function (x, y, s) {
      var a = (x - cam.sx) / s,
        b = (y - cam.sy) / s / ST;
      return [a * C + b * SN, -a * SN + b * C];
    },
    p = on(X, Y, k),
    q = on(X2 === undefined ? X : X2, Y2 === undefined ? Y : Y2, f.k * z);
  if (Math.abs(z - 1) < 0.02 && r !== 1) z = 1;
  view.z = z;
  view.at = z === 1 ? null : [cam.x + p[0] - q[0], cam.y + p[1] - q[1]];
  fly(true);
}
/* 小さなノードの画面を開いている間（BESIDE＝そのノード）。横長の画面では右に画面（PANE.w）、残りの左に主役とつながる相手。縦長の画面では、上の帯（PANE.top）に主役だけ */
var BESIDE = "", PANE = { w: 0, top: 0 }, WANT = { tt: 1150, ros: 688, abs: 860 };
function wide() { return W - (BESIDE ? PANE.w : 0); }
function narrow() { return wide() <= 760; }
function paneSize() {
  var band = W < 900 || W < H;
  PANE = band ? { w: 0, top: Math.round(Math.min(240, H * 0.24)) } : { w: Math.min(WANT[BESIDE] || 0, W - Math.max(400, Math.round(W * 0.32))), top: 0 };
  var b = document.body; b.dataset.side = BESIDE; b.classList.toggle("band", !!BESIDE && band);
  b.style.setProperty("--pane", (band ? W : PANE.w) + "px"); b.style.setProperty("--top", PANE.top + "px");
}
function target() {
  if (arr) return fitAll({ yaw: Math.round(homeYaw() / 90) * 90, tilt: 62 }); /* 少し寝かせて、孔の深さと、抜いた高さが見えるようにする */
  if (!sel) return zoomed(fitAll(view));
  var n = NODES[sel],
    s = narrow(),
    band = BESIDE && PANE.top; /* 縦長の画面で、上の帯に主役だけを出す時 */
  var px = band ? PANE.top * 0.52 : Math.min(s ? wide() * 0.36 : 300, H * (s ? 0.24 : 0.36));
  var q = Math.round(view.yaw / 90) * 90;
  return {
    yaw: mode === "plan" ? q : s ? q + 6 : q + Math.max(-12, Math.min(20, view.yaw - q)),
    tilt: mode === "plan" ? 90 : Math.max(48, view.tilt),
    x: n.x,
    y: n.y,
    sx: wide() / 2 + (s && mode === "near" && !band ? 26 : 0),
    sy: band ? band * 0.52 : H * (s ? 0.18 : 0.36) + (face === "layer" && mode === "near" ? 24 : 0),
    k: px / n.w,
    f: 1,
  };
}
function homeYaw() {
  return W < H * 0.8 ? 73 : 17;
}
function fly(now) {
  goal = target();
  if (now || calm) {
    for (var i in goal) cam[i] = goal[i];
    tw = 1;
    from = null;
  } else {
    from = {};
    for (var j in cam) from[j] = cam[j];
    tw = 0;
  }
  go();
}
function round(n, w, rr) {
  var a = [],
    e = moving ? 45 : 15 /* 動いている間は、角を粗く */,
    m = w / 2 - rr;
  [
    [1, 1, 0],
    [-1, 1, 90],
    [-1, -1, 180],
    [1, -1, 270],
  ].forEach(function (c) {
    for (var j = 0; j <= 90; j += e) {
      var t = (c[2] + j) * RAD;
      a.push([n.x + c[0] * m + Math.cos(t) * rr, n.y + c[1] * m + Math.sin(t) * rr]);
    }
  });
  return a;
}
function shade(c, f) {
  return (
    "rgb(" +
    [1, 3, 5]
      .map(function (i) {
        return Math.round(parseInt(c.substr(i, 2), 16) * f);
      })
      .join() +
    ")"
  );
}
function poly(g, a) {
  g.beginPath();
  a.forEach(function (p, i) {
    i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]);
  });
}
function shape(g, p, h) {
  var a = p.map(function (q) {
    return P(q[0], q[1], h);
  });
  if (moving && a.length === 12) {
    /* 動いている間の角は3点。直線でつながず、曲線にして丸く見せる */
    g.beginPath();
    for (var i = 0; i < 12; i += 3) {
      var s = a[i],
        m = a[i + 1],
        e = a[i + 2];
      i ? g.lineTo(s[0], s[1]) : g.moveTo(s[0], s[1]);
      g.quadraticCurveTo(2 * m[0] - (s[0] + e[0]) / 2, 2 * m[1] - (s[1] + e[1]) / 2, e[0], e[1]);
    }
  } else poly(g, a);
  g.closePath();
}
function local(n, u, v, h) {
  var q = -quarter * RAD,
    c = Math.cos(q),
    d = Math.sin(q);
  return P(n.x + u * c - v * d, n.y + u * d + v * c, h);
}
/* 高さ＝手の要り方。2＝いつもと違う手が要る（届いていない・止まった）、1＝いつもの仕事、0＝することなし（床とぴったり） */
function missing(i) {
  return Object.keys(LINKS).filter(function (j) {
    var l = LINKS[j];
    return l.b === i && !l.feed && !dead(l) && (l.st === "wait" || l.st === "fail");
  });
}
/* 「欠席」は、登校日の朝に持ち上がり、番号の格子を開いて確かめると、その日は下りる */
function unseen() { return !!DAY && !DAY.err && DAY.open && !DAY.seen && SEEN !== DAY.today && has("abs"); }
/* 「時間割」は、あすからの登校日の分が5日を切ると持ち上がり、減るほど高くなる */
function ttShort() { return DAY && DAY.tt !== null && DAY.tt < 5 ? 5 - DAY.tt : 0; }
function level(i) {
  var n = NODES[i];
  if (i === "abs") return unseen() ? 2 : 0;
  if (i === "tt") return ttShort() ? (DAY.tt ? 1 : 2) : 0;
  if (n.paste) return i === "ros" && BOOT.roster && BOOT.roster.old ? 2 : 0;
  return n.tool || n.out || off[i] ? 0 : missing(i).length || n.ros || n.halt ? 2 : n.left ? 1 : 0;
}
function why(i) {
  var n = NODES[i],
    m = missing(i).filter(function (j) {
      return !LINKS[j].seat;
    }).map(function (j) {
      return LINKS[j].what;
    }),
    a = [n.ros ? "新しい名簿が、まだ届いていません" : "", m.length ? "先に取り込む：" + m.join("・") : "", missing(i).length > m.length ? "新しい席が、まだ届いていません" : "", n.halt ? "残りがあるか分かりません" : ""].filter(Boolean).join("。"),
    v = level(i),
    c = n.left ? n.rest || "残り" + n.left + n.unit : ""; /* rest＝何が残っているかの文。「あと3件」だけでは、何の数か分からない */
  if (i === "abs") return !has(i) ? "宿題チェックが未登録です" : !DAY || DAY.err ? "きょうの欠席を入れる" : (DAY.abs && DAY.abs.length ? "きょう " + few(DAY.abs) + (unseen() ? "。" : "") : unseen() ? "" : "きょうはなし") + (unseen() ? "きょうの分をまだ確かめていません" : "");
  if (n.paste) return i === "tt" ? (BOOT.tt ? (ttShort() ? (DAY.tt ? "時間割は、あと" + DAY.tt + "日分" : "次の時間割がまだです") : "次の登校日の連絡帳を作る") : "時間割はまだ貼っていません") : rosSay();
  if (n.tool || n.out || off[i]) return "";
  return v === 2 ? a + (n.left ? "（" + c + "）" : "") : v === 1 ? c : n.say || (n.cells ? "今はすることなし" : "");
}
function hgt(i) {
  if (NODES[i].floor) return 20; /* 床に置いた塊。孔が無いので、いつも同じ高さ */
  if (i === "tt") return 8 * ttShort();
  return [0, 15, 40][level(i)];
}
/* 壁：dir=1 は手前を向く面（箱の側面）、-1 は奥の面（孔の内側） */
function wall(g, p, h0, h1, dir, paint) {
  p.forEach(function (q, j) {
    var w = p[(j + 1) % p.length],
      nx = w[1] - q[1],
      ny = q[0] - w[0],
      m = Math.hypot(nx, ny);
    if (m < 0.01) return;
    nx /= m;
    ny /= m;
    var fw = nx * SN + ny * C,
      rt = nx * C - ny * SN;
    if (fw * dir <= 0) return;
    poly(g, [P(q[0], q[1], h1), P(w[0], w[1], h1), P(w[0], w[1], h0), P(q[0], q[1], h0)]);
    g.closePath();
    g.fillStyle = g.strokeStyle = paint(Math.max(0, fw * 0.93 - rt * 0.36));
    g.fill();
    if (!moving) {
      g.lineWidth = 0.8;
      g.stroke();
    }
  });
}
function gap(id) {
  return off[id] || NODES[id].out || NODES[id].paste || (hgt(id) > 0 && CT > 0) ? GAPH : 0.8;
}
/* 配置を変える時の、空いている置き場の孔。hot＝いま持っている物を入れられる */
/* 孔から抜いた時だけ見える、駒の胴の長さ（立方体に近い塊）。はまっている間は、盤の中に隠れている */
function body(n) {
  return n.w * 0.9;
}
/* 配置を変える間の孔と盤の深さ。塊が入っていたと分かるだけ深くする */
function deep() {
  return arr ? 48 : DEEP;
}
function pit(g, s) {
  var p = round(s, s.w + 5, s.w * 0.2 + 2),
    paper = pal.paper;
  shape(g, p, 0);
  g.fillStyle = paper ? "#8c9bb0" : "#050f20";
  g.fill();
  g.save();
  g.clip();
  wall(g, p, -deep(), 0, -1, function () {
    return paper ? "#b4c0d0" : "#0f2a4e";
  });
  g.restore();
  shape(g, p, 0);
  g.strokeStyle = s.hot ? pal.hot : pal.line;
  g.lineWidth = s.hot ? 2.5 : 1.2;
  g.stroke();
}
function hole(g, id) {
  var n = NODES[id],
    G = gap(id),
    p = round(n, n.w + G * 2, n.w * 0.2 + G * 0.8);
  if (n.out) {
    g.setLineDash([6, 6]);
    shape(g, p, 0);
    g.strokeStyle = pal.sub;
    g.lineWidth = 1.5;
    g.stroke();
    g.setLineDash([]);
    return;
  }
  var paper = pal.paper;
  shape(g, p, 0);
  g.fillStyle = paper ? "#8c9bb0" : "#050f20";
  g.fill();
  if (!moving || off[id]) {
    g.save();
    g.clip();
    wall(g, p, -deep(), 0, -1, function () {
      return paper ? "#b4c0d0" : "#0a1d38";
    });
    g.restore();
  }
  if (off[id]) {
    shape(g, p, 0);
    g.strokeStyle = paper ? "#97a7be" : "#2d5484";
    g.lineWidth = 1.3;
    g.stroke();
  }
}
function block(g, id, lift, small) {
  var n = NODES[id],
    o = !arr && (off[id] || (n.paste && !has(id))) /* 名簿を貼るまでは、空の孔。配置を変える間は、どれも抜き差しできる駒にする */,
    empty = o || n.out,
    top = empty ? (o ? -DEEP : 0) : hgt(id) + (lift || 0),
    h = top,
    sunk = !empty && h < 0,
    p = round(n, n.w, n.w * 0.2),
    fill = hue(n);
  if (!empty) {
    var side = function (v) {
      if (n.shine || fill === "#14161b") {
        var q = Math.round(6 + 52 * Math.pow(v, 6));
        return "rgb(" + q + "," + (q + 2) + "," + (q + 7) + ")";
      }
      return shade(fill, 0.44 + 0.24 * v);
    };
    if (!lift && moving) {
      /* 孔のすきまの奥は、動いている間は描かない */
    } else if (!lift) {
      g.save();
      shape(g, round(n, n.w + gap(id) * 2, n.w * 0.2 + gap(id) * 0.8), 0);
      g.clip();
      wall(g, p, -DEEP, Math.min(h, 0) + 0.01, 1, side);
      g.restore();
    } else {
      poly(
        g,
        p.map(function (q) {
          q = P(q[0], q[1], 0);
          return [q[0] + 4 * k, q[1] + 16 * k];
        }),
      );
      g.closePath();
      g.fillStyle = "rgba(0,0,0," + Math.min(0.3, lift / 120) + ")";
      g.fill();
    }
    var foot = lift ? Math.max(0, lift - (AIR[id] ? body(n) : 4)) : 0;
    if (h > foot) wall(g, p, foot, h, 1, side);
    if (sunk) {
      g.save();
      shape(g, round(n, n.w + gap(id) * 2, n.w * 0.2 + gap(id) * 0.8), 0);
      g.clip();
    }
    shape(g, p, h);
    g.fillStyle = fill;
    g.fill();
    if (n.shine) {
      var a = n.w / 2,
        c0 = local(n, -a, -a, h),
        c1 = local(n, a, a, h),
        m = P(n.x, n.y, h),
        gr = g.createLinearGradient(c0[0], c0[1], c1[0], c1[1]);
      gr.addColorStop(0, "#3b3f49");
      gr.addColorStop(0.38, "#17191f");
      gr.addColorStop(1, "#050608");
      g.fillStyle = gr;
      g.fill();
      {
      g.save();
      g.clip();
      var gl = g.createLinearGradient(c0[0], c0[1], m[0], m[1]);
      gl.addColorStop(0, "rgba(255,255,255,.26)");
      gl.addColorStop(1, "rgba(255,255,255,.05)");
      poly(g, [local(n, -a, -a, h), local(n, a * 0.55, -a, h), local(n, -a * 0.55, a, h), local(n, -a, a, h)]);
      g.fillStyle = gl;
      g.fill();
      g.restore();
      }
      if (h > 0) {
        var rim = g.createLinearGradient(c0[0], c0[1], c1[0], c1[1]);
        rim.addColorStop(0, "#fff");
        rim.addColorStop(0.5, "#8f96a3");
        rim.addColorStop(1, "#dfe4ec");
        g.strokeStyle = rim;
        shape(g, p, h);
        g.lineWidth = 1.8;
        g.stroke();
        g.globalAlpha *= 0.5;
        shape(g, round(n, n.w - 20, n.w * 0.15), h);
        g.lineWidth = 0.9;
        g.stroke();
        g.globalAlpha *= 2;
      }
    } else if (fill === "#14161b") {
      var b0 = local(n, -n.w / 2, -n.w / 2, h),
        b1 = local(n, n.w / 2, n.w / 2, h),
        bg = g.createLinearGradient(b0[0], b0[1], b1[0], b1[1]);
      bg.addColorStop(0, "#30343e");
      bg.addColorStop(0.5, "#181a20");
      bg.addColorStop(1, "#0c0d11");
      g.fillStyle = bg;
      g.fill();
      if (h > 0) {
        g.strokeStyle = "rgba(233,238,248,.62)";
        g.lineWidth = 1.2;
        g.stroke();
      }
    } else if (h > 0 && !n.tool) {
      g.strokeStyle = "rgba(255,255,255,.55)";
      g.lineWidth = 1.1;
      g.stroke();
    }
  }
  if (!lift && !small && sel && mode === "plan") {
    if (cam.f > 0.98) {
      if (sunk) g.restore();
      return;
    }
    g.globalAlpha = 1 - cam.f;
  }
  faceOn(g, id, h, small);
  if (sunk) g.restore();
  g.globalAlpha = 1;
}
/* ===== ノードの顔 =====
   面の上に、そのアプリの画面を小さく描く（光っている数＝残りの数）。下の帯は押せる部品。座標は、どのノードも一辺150に直して使う */
function c0(x, y, q) {
  return "M" + (x - q) + " " + y + "a" + q + " " + q + " 0 1 0 " + 2 * q + " 0a" + q + " " + q + " 0 1 0 " + -2 * q + " 0";
}
var GLYPH = {
  css: "M6 3h13v18H6zM3.500 7.500H6M3.500 12H6M3.500 16.500H6" + c0(12.5, 9.5, 2.3) + "M8.500 17c0-2.500 1.700-3.800 4-3.800s4 1.300 4 3.800",
  hw: "M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6zM9 3v18M11.500 12l2 2 3.500-4",
  once: "M4 13v6a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6h-5a3 3 0 0 1-6 0zM7 9.500h10M8.500 6h7",
  note: "M13 4H4v16h11v-4M7 8h4M7 12h3M20 5l-7 8-1 3 3-1 7-8z",
  base: "M3 20h4.500v-5H12v-5h4.500V5H21",
  soc: c0(6, 7, 2.5) + c0(18, 9, 2.5) + c0(11, 18, 2.5) + "M8.500 7.400l7 1.200M7 9.300l3 6.400M16.500 11l-4 5",
  seat: "M3 4h7v5H3zM14 15h7v5h-7zM14 6h3a2 2 0 0 1 2 2v4M16.500 9.500 19 12l2.500-2.500M10 18H7a2 2 0 0 1-2-2v-4M2.500 14.500 5 12l2.500 2.500",
  grp: c0(6, 6, 2) + c0(11, 6, 2) + c0(8.5, 10.5, 2) + c0(14, 15, 2) + c0(19, 15, 2) + c0(16.5, 19.5, 2),
  plan: "M4 6h16v14H4zM4 10h16M8 3.500V7M16 3.500V7M8 14h3M13.500 14h3",
  clock: c0(12, 12, 8.5) + "M12 7v5l3.500 2",
  map: "M4 4h16v16H4zM4 11h7V4M11 15v5M15 11h5",
  print: "M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z",
  abs: "M9.500 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM3 20.500c0-4 2.500-6.500 6.500-6.500 1.300 0 2.400.3 3.300.8M15.500 15l5.500 5.500M21 15l-5.500 5.500",
  tt: "M5 4h14v16H5zM5 8.500h14M9.700 8.500V20M14.300 8.500V20M5 14.200h14",
  ros: "M6 5h12v16H6zM9.500 5V3h5v2M9 11h6M9 14.500h6",
  off: "M8 3v5M16 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4",
  open: "M8 16 16 8M9.500 8H16v6.500",
  sync: "M19 11a7 7 0 0 0-12.500-3.500M5 4v4h4M5 13a7 7 0 0 0 12.500 3.500M19 20v-4h-4",
};
Object.keys(GLYPH).forEach(function (i) {
  GLYPH[i] = new Path2D(GLYPH[i]);
});
/* 本物のアイコンがあるアプリは、それを色を変えずに使う（design/app-icons・homework-scan・learning-base・school-timetable から） */
var PIC = {};
Object.keys(REAL).forEach(function (i) {
  var m = new Image();
  m.onload = function () {
    PIC[i] = { img: m };
    go();
  };
  m.src = REAL[i];
});
/* アイコンの元絵（SVG など）を毎コマ描き直すと重い。画面での大きさに合う絵を一度だけ焼いて、使い回す */
function baked(g, pic, z) {
  var m = g.getTransform(),
    need = z * Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)),
    s = 32;
  while (s < need && s < 512) s *= 2;
  if (!pic[s]) {
    var c = (pic[s] = document.createElement("canvas"));
    c.width = c.height = s;
    c.getContext("2d").drawImage(pic.img, 0, 0, s, s);
  }
  return pic[s];
}
function glyph(g, i, x, y, z, col, w) {
  if (PIC[i]) {
    g.drawImage(baked(g, PIC[i], z), x - z / 2, y - z / 2, z, z);
    return;
  }
  if (!GLYPH[i]) {
    g.save();
    g.beginPath();
    g.roundRect(x - z * 0.42, y - z * 0.42, z * 0.84, z * 0.84, z * 0.2);
    g.strokeStyle = g.fillStyle = col;
    g.lineWidth = Math.max(1, z * 0.045);
    g.stroke();
    g.font = "700 " + z * 0.5 + "px " + FONT;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name(i).charAt(0), x, y + z * 0.03);
    g.restore();
    return;
  }
  g.save();
  g.translate(x - z / 2, y - z / 2);
  g.scale(z / 24, z / 24);
  g.strokeStyle = col;
  g.lineWidth = w || 1.6;
  g.lineCap = g.lineJoin = "round";
  g.stroke(GLYPH[i]);
  g.restore();
}
function tint(id) {
  var n = NODES[id],
    dark = n.shine || (skin === "black" && n.c),
    acc = n.shine ? "#f0d79a" : dark ? TINT.neon[n.c][0] : n.tool || n.out ? pal.ink : "#071426";
  return {
    ink: dark ? "#eef2f9" : n.tool || n.out ? pal.ink : "#071426",
    dim: dark ? "rgba(225,232,246,.3)" : n.tool || n.out ? (pal.paper ? "rgba(23,39,63,.32)" : "rgba(238,245,255,.34)") : "rgba(7,20,38,.3)",
    acc: acc,
    on: dark ? "#0b0d12" : n.tool || n.out ? (pal.paper ? "#fff" : "#143258") : hue(n),
  };
}
function box(g, x, y, w, h, q) {
  g.beginPath();
  g.roundRect(x, y, w, h, q);
}
/* 現状を読めないアプリは、ミニ画面にしてもアイコンのまま（作り物の様子を出さない） */
function shown(id) {
  var n = NODES[id];
  return face === "screen" && !n.cells && n.screen !== "clock" ? "icon" : face;
}
function needs(i) {
  return Object.keys(LINKS).filter(function (j) {
    var l = LINKS[j];
    return l.b === i && l.how === "auto" && !l.feed && !l.seat;
  });
}
function waiting(i) {
  return needs(i).filter(function (j) {
    var l = LINKS[j];
    return !dead(l) && (l.st === "wait" || l.st === "fail");
  });
}
/* 押せる部品。「いま取り込む」「自動」は、受け取るアプリがその画面を持っていると「ハブ連携」に書いている時だけ出す */
function slots(i, big) {
  var n = NODES[i];
  if (off[i] || n.out || n.paste) return [];
  var sync = n.pull && waiting(i).length,
    auto = n.auto !== undefined && needs(i).length,
    o = [];
  if (sync) o.push("sync");
  if (auto && (big || !sync)) o.push("auto");
  o.push("open");
  return o;
}
/* ミニ画面：読んだマスの並び（光っている数＝残りの数）。時計だけは、いまの時刻 */
function screen(g, id, t) {
  var n = NODES[id],
    s = n.cells;
  if (n.screen === "clock") {
    var d = new Date(),
      m = d.getMinutes(),
      hand = function (a, l, w, c) {
        g.beginPath();
        g.moveTo(0, -22);
        g.lineTo(Math.sin(a) * l, -22 - Math.cos(a) * l);
        g.strokeStyle = c;
        g.lineWidth = w;
        g.lineCap = "round";
        g.stroke();
      };
    g.beginPath();
    g.arc(0, -22, 36, 0, 7);
    g.strokeStyle = t.dim;
    g.lineWidth = 3;
    g.stroke();
    hand((((d.getHours() % 12) + m / 60) * Math.PI) / 6, 18, 5, t.acc);
    hand((m * Math.PI) / 30, 28, 3.5, t.acc);
    return;
  }
  if (!s) return;
  var c = Math.min(s.cols, s.n),
    r = Math.ceil(s.n / c),
    q = c > 6 ? 3 : 4,
    w = Math.min(34, (120 - q * (c - 1)) / c),
    h = Math.min(w * 1.3, (74 - q * (r - 1)) / r),
    x0 = -(c * w + (c - 1) * q) / 2,
    y0 = -22 - (r * h + (r - 1) * q) / 2;
  for (var i = 0; i < s.n; i++) {
    box(g, x0 + (i % c) * (w + q), y0 + ((i / c) | 0) * (h + q), w, h, Math.min(4, h / 3));
    if (s.on.indexOf(i) >= 0) {
      g.fillStyle = t.acc;
      g.fill();
    } else {
      g.strokeStyle = t.dim;
      g.lineWidth = 1.6;
      g.stroke();
    }
  }
}
/* 光らせるのは「届いていない物がある」時だけ。開くは輪郭だけで、主役になった時に塗る */
function controls(g, id, t, q, y, h) {
  var W = (132 - (q.length - 1) * 7) / q.length,
    z = Math.min(h, W * 0.62),
    big = id === sel || spread(id);
  q.forEach(function (c, i) {
    var x = -66 + i * (W + 7),
      mx = x + W / 2,
      my = y + h / 2,
      l = hot && hot.n === id && hot.c === c;
    box(g, x, y, W, h, Math.min(14, h / 2));
    if (l) {
      g.fillStyle = t.dim;
      g.fill();
    }
    if (c === "open") {
      if (big) {
        g.fillStyle = t.acc;
        g.fill();
      } else {
        g.strokeStyle = l ? t.ink : t.dim;
        g.lineWidth = 1.8;
        g.stroke();
      }
      var oc = big ? t.on : t.ink;
      if (shown(id) === "icon") glyph(g, "open", mx, my, z * 0.95, oc, 2.2);
      else {
        glyph(g, id, mx - z * 0.38, my, z * 0.82, oc, 2);
        glyph(g, "open", mx + z * 0.44, my, z * 0.78, oc, 2.4);
      }
    } else if (c === "sync") {
      var w = waiting(id),
        bad = w.some(function (j) {
          return LINKS[j].st === "fail";
        });
      if (bad) {
        g.strokeStyle = t.acc;
        g.lineWidth = 2.4;
        g.setLineDash([5, 4]);
        g.stroke();
        g.setLineDash([]);
      } else {
        g.fillStyle = t.acc;
        g.fill();
      }
      var f = bad ? t.acc : t.on;
      glyph(g, "sync", mx - z * 0.3, my, z * 0.72, f, 2.4);
      g.fillStyle = f;
      g.font = "700 " + z * 0.6 + "px " + FONT;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(bad ? "!" : w.length, mx + z * 0.42, my + 1);
    } else {
      var a = NODES[id].auto,
        tw0 = z * 1.55,
        hh = z * 0.8;
      if (big) {
        g.strokeStyle = t.dim;
        g.lineWidth = 1.5;
        g.stroke();
      }
      box(g, mx - tw0 / 2, my - hh / 2, tw0, hh, hh / 2);
      g.strokeStyle = a ? t.acc : t.dim;
      g.lineWidth = 2.2;
      g.stroke();
      g.beginPath();
      g.arc(mx + (a ? 1 : -1) * (tw0 / 2 - hh / 2), my, hh / 2 - 4, 0, 7);
      g.fillStyle = a ? t.acc : t.dim;
      g.fill();
    }
    if (l) {
      box(g, x - 1, y - 1, W + 2, h + 2, Math.min(15, h / 2 + 1));
      g.strokeStyle = t.ink;
      g.lineWidth = 2.2;
      g.stroke();
    }
  });
}
function plane(g, id, h, f) {
  var n = NODES[id],
    q = P(n.x, n.y, h),
    z = (k * n.w) / 150;
  g.save();
  g.setTransform(Q, 0, 0, Q, 0, 0);
  g.transform(tc * z, ts * ST * z, -ts * z, tc * ST * z, q[0], q[1]);
  f(tint(id));
  g.restore();
}
function spread(id) {
  return face === "layer" && CT > 0.05 && !off[id] && !NODES[id].out && !NODES[id].paste && (id === sel || (!sel && id === hover));
}
function faceOn(g, id, h, small) {
  var n = NODES[id],
    o = off[id];
  plane(g, id, h, function (t) {
    if (n.paste) {
      var pit = !has(id) && !arr /* まだ貼っていない＝孔の底に描く。下へずれて見えるので、その分だけ上げて、名前が孔の縁と線に重ならないようにする */,
        ink = !pit ? "#071426" : pal.paper ? "#1f3048" : "#dfe8f6";
      glyph(g, id, 0, arr ? 0 : pit ? -34 : -19, arr ? 104 : pit ? 72 : 86, ink, 1.7);
      if (arr) return; /* 配置を変える間は、名前を孔の下に出す */
      g.fillStyle = ink;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "700 30px " + FONT;
      g.fillText(n.short || n.name, 0, pit ? 20 : 45);
      return;
    }
    if (arr) {
      if (o) g.globalAlpha *= 0.6;
      glyph(g, id, 0, -16, 82, n.shine ? t.ink : t.acc, 1.5);
      return;
    }
    if (o) {
      g.globalAlpha *= 0.42;
      glyph(g, id, 0, small ? -10 : 0, small ? 74 : 84, pal.paper ? "#1f3048" : "#9db4d3", 1.5);
      return;
    }
    if (small) {
      var pl = mode === "plan";
      glyph(g, id, 0, pl ? -16 : 0, pl ? 74 : 92, n.shine ? t.ink : t.acc, 1.7);
      if (pl) {
        g.fillStyle = t.ink;
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.font = "600 20px " + FONT;
        var w = g.measureText(name(id)).width;
        if (w > 134) g.font = "600 " + (20 * 134) / w + "px " + FONT;
        g.fillText(name(id), 0, 46);
      }
      return;
    }
    if (n.out) {
      glyph(g, id, 0, 0, 84, t.ink, 1.3);
      return;
    }
    if (n.floor && id !== sel) { /* 床の道具：小さなノードと同じく、絵の下に名前。名前の帯を押すと、そのまま開く */
      if (n.screen === "clock") screen(g, id, t); else glyph(g, id, 0, -20, 80, t.acc, 1.6);
      if (hot && hot.n === id && hot.c === "open") { box(g, -68, 25, 136, 43, 14); g.fillStyle = t.dim; g.fill(); }
      var nm = n.short || n.name, fw;
      g.fillStyle = t.ink; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "700 28px " + FONT; fw = Math.min(98, g.measureText(nm).width);
      g.fillText(nm, -13, 47, 98); glyph(g, "open", fw / 2 + 5, 47, 30, t.ink, 2.4);
      return;
    }
    var fc = shown(id);
    if (fc === "screen" || (face === "layer" && mode === "plan" && id === sel)) {
      screen(g, id, t);
      controls(g, id, t, slots(id, id === sel), 30, 32);
    } else if (fc === "icon") {
      glyph(g, id, 0, -20, 84, n.shine ? t.ink : t.acc, 1.4);
      if (n.left) pip(g, n.left, t);
      controls(g, id, t, slots(id, id === sel), 34, 28);
    } else if (!spread(id) || rise < 0.05) {
      glyph(g, id, 0, 0, 100, n.shine ? t.ink : t.acc, 1.3);
      if (n.left) pip(g, n.left, t);
    }
  });
}
function pip(g, v, t) {
  box(g, 38, -66, 28, 24, 12);
  g.fillStyle = t.acc;
  g.fill();
  g.fillStyle = t.on;
  g.font = "700 17px " + FONT;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(v, 52, -53);
}
/* 重なる板：下＝アプリ、中＝いまの様子、上＝押せる部品 */
function gapL(id) {
  return id === sel ? 30 : 40;
}
function sheets(g, id, h) {
  var n = NODES[id],
    t = tint(id),
    G = (gapL(id) * rise * n.w) / 150,
    p = round(n, n.w, n.w * 0.2),
    corner = [3, 10, 17, 24];
  [1, 2].forEach(function (i) {
    var a = h + G * i;
    g.setLineDash([3, 4]);
    g.strokeStyle = pal.sub;
    g.lineWidth = 1;
    corner.forEach(function (c) {
      poly(g, [P(p[c][0], p[c][1], a - G), P(p[c][0], p[c][1], a - 3)]);
      g.stroke();
    });
    g.setLineDash([]);
    wall(g, p, a - 4, a, 1, function () {
      return i === 2 ? "#4b5160" : "#343946";
    });
    shape(g, p, a);
    g.fillStyle = i === 1 ? "rgba(20,24,33,.9)" : "rgba(28,33,45,.94)";
    g.fill();
    g.strokeStyle = i === 2 ? tint(id).acc : "rgba(233,238,248,.5)";
    if (!n.shine && skin !== "black" && n.c) g.strokeStyle = hue(n);
    g.lineWidth = 1.3;
    g.stroke();
    plane(g, id, a, function () {
      var c = n.shine ? "#f0d79a" : n.c ? TINT.neon[n.c][0] : "#dfe8f6",
        u = { ink: "#eef2f9", dim: "rgba(225,232,246,.32)", acc: c, on: "#141821" };
      if (i === 1) {
        g.translate(0, 20);
        screen(g, id, u);
      } else controls(g, id, u, slots(id, id === sel), -34, 68);
    });
  });
}
function ctlAt(X, Y, id, h, big) {
  var n = NODES[id],
    a = (X - cam.sx) / k,
    b = ((Y - cam.sy) / k + (h + lowOf(id)) * CT) / ST,
    x = a * C + b * SN + cam.x - n.x,
    y = -a * SN + b * C + cam.y - n.y,
    q = -quarter * RAD,
    c = Math.cos(q),
    d = Math.sin(q),
    u = ((x * c + y * d) * 150) / n.w,
    v = ((-x * d + y * c) * 150) / n.w;
  if (Math.abs(u) > 75 || Math.abs(v) > 75) return null;
  var s = slots(id, big),
    top = spread(id);
  if (!s.length || (face === "layer" && !top && !(mode === "plan" && id === sel)) || (!top && v < 24) || (top && Math.abs(v) > 42)) return "face";
  return s[Math.max(0, Math.min(s.length - 1, Math.floor(((u + 70) / 140) * s.length)))];
}
function topH(id) {
  var h = hgt(id) + (id === sel ? hubLift() || 0 : 0);
  return spread(id) ? h + (2 * gapL(id) * rise * NODES[id].w) / 150 : h;
}
/* 何に触れているか：部品 → 面 → 線 */
function probe(X, Y) {
  var c;
  if (sel) {
    if (off[sel] || NODES[sel].out || tw < 1) return null;
    c = ctlAt(X, Y, sel, topH(sel), true);
    return c ? { n: sel, c: c } : null;
  }
  if (hover && spread(hover) && (c = ctlAt(X, Y, hover, topH(hover), false))) return { n: hover, c: c };
  var f = find(X, Y);
  if (!f || f.l) return f;
  return { n: f.n, c: off[f.n] || NODES[f.n].out ? "face" : ctlAt(X, Y, f.n, topH(f.n), false) || "face" };
}
var SAY = {
  open: function () {
    return "開く";
  },
  sync: function (i) {
    return (
      "いま取り込む：" +
      waiting(i)
        .map(function (j) {
          return LINKS[j].what;
        })
        .join("・")
    );
  },
  auto: function (i) {
    return "自動で取り込む：" + (NODES[i].auto ? "入" : "切") + "（変えるのはアプリの中）";
  },
};
/* 押した部品の仕事は、どれもアプリを開くこと。ハブは、ほかのアプリの記録を書きかえない */
function act(i, c) {
  if (c === "sync") {
    var w = waiting(i);
    visit(i, "import", LINKS[w[0]].a);
  } else visit(i, c === "auto" ? "auto" : "");
}
function visit(i, what, from) {
  var u = NODES[i].url;
  if (!u) return;
  if (what) u += (u.indexOf("?") < 0 ? "?" : "&") + "hub=" + what + (from ? "&from=" + encodeURIComponent(from) : "");
  var w = window.open(u, "_blank");
  if (!w) {
    toast("新しいタブを開けませんでした。ブラウザの「ポップアップを許可」を押してください");
    return;
  }
  try {
    w.opener = null;
  } catch (e) {
    /* 別の場所のページなら、もともと触れない */
  }
}
/* 名前の札：文字は傾けず、面の外に引き出す */
function tag(g, id, extra) {
  var n = NODES[id],
    a = P.apply(
      null,
      (function () {
        var q = -quarter * RAD,
          c = Math.cos(q),
          d = Math.sin(q),
          u = -n.w * 0.3,
          v = n.w * 0.5;
        return [n.x + u * c - v * d, n.y + u * d + v * c, 0];
      })(),
    ),
    x = a[0] - 16,
    y = a[1] + 20;
  g.save();
  g.font = "600 14px " + FONT;
  var t = name(id),
    w = g.measureText(t).width + 24,
    e = 0;
  if (extra) {
    g.font = "400 14px " + FONT;
    e = g.measureText(extra).width + 12;
  }
  var W0 = w + e + 20,
    X = Math.max(6, Math.min(W - W0 - 6, x - W0 / 2)),
    Y = Math.min(H - 32, y);
  g.strokeStyle = pal.sub;
  g.setLineDash([3, 3]);
  g.lineWidth = 1;
  poly(g, [a, [Math.max(X + 8, Math.min(X + W0 - 8, x)), Y]]);
  g.stroke();
  g.setLineDash([]);
  g.beginPath();
  g.arc(a[0], a[1], 2.5, 0, 7);
  g.fillStyle = pal.ink;
  g.fill();
  g.beginPath();
  g.roundRect(X, Y, W0, 26, 8);
  g.fillStyle = pal.card;
  g.fill();
  g.strokeStyle = pal.line;
  g.stroke();
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillStyle = pal.ink;
  g.font = "600 14px " + FONT;
  g.fillText(t, X + 34, Y + 14);
  glyph(g, id, X + 19, Y + 13, 19, pal.ink, 1.9);
  if (extra) {
    g.fillStyle = pal.sub;
    g.font = "400 14px " + FONT;
    g.fillText(extra, X + 22 + w, Y + 14);
  }
  g.restore();
}
function lift() {
  cancelAnimationFrame(riseT);
  if (face !== "layer") {
    rise = 0;
    return;
  }
  rise = calm ? 1 : 0.02;
  var t0 = performance.now(),
    f = function (t) {
      rise = Math.min(1, Math.max(0.02, (t - t0) / 180));
      rise = 1 - Math.pow(1 - rise, 3);
      if (!raf && (hover || sel)) drawHub();
      if (rise < 1) riseT = requestAnimationFrame(f);
    };
  if (!calm) riseT = requestAnimationFrame(f);
}
function at(l, s) {
  var j = 1;
  while (j < l.len.length - 1 && s > l.len[j]) j++;
  var t = (s - l.len[j - 1]) / (l.len[j] - l.len[j - 1]);
  return [l.p[j - 1][0] + (l.p[j][0] - l.p[j - 1][0]) * t, l.p[j - 1][1] + (l.p[j][1] - l.p[j - 1][1]) * t, j];
}
/* 線の質感：hot＝太いガラス管（中を光が通る）／cool＝細いつや消し／bad＝赤いつや消し（届いていない） */
function cable(g, a, tone, w, drop) {
  var pp = pal.paper,
    st = function (dx, dy, c, wd) {
      poly(
        g,
        a.map(function (p) {
          return [p[0] + dx, p[1] + dy];
        }),
      );
      g.strokeStyle = c;
      g.lineWidth = wd;
      g.stroke();
    };
  g.save();
  g.lineCap = "butt";
  if (moving) {
    w *= tone === "hot" ? 1.5 : tone === "bad" ? 0.9 : 0.72;
    st(0, 0, tone === "hot" ? (flow === "pump" ? pal.tube : pp ? "#8a7748" : "#8d7f59") : tone === "bad" ? pal.cut : pal.wire, w);
    g.restore();
    return;
  }
  if (tone === "hot" && flow === "pump") {
    w *= 1.5;
    st(1, drop + 1, pp ? "rgba(40,60,90,.18)" : "rgba(3,12,28,.5)", w);
    st(0, 0, pal.tube, w);
    st(0, 0, pal.water, w * 0.4);
  } else if (tone === "hot") {
    w *= 1.5;
    st(1, drop + 1, pp ? "rgba(40,60,90,.22)" : "rgba(3,12,28,.55)", w);
    st(0, 0, pp ? "#8a7748" : "#b9a673", w);
    st(0, 0, pp ? "#4a4029" : "#2b2a25", w * 0.7);
    st(-w * 0.1, -w * 0.24, pp ? "rgba(255,255,255,.4)" : "rgba(255,248,225,.3)", Math.max(0.8, w * 0.1));
  } else {
    w *= tone === "bad" ? 0.9 : 0.72;
    st(1, drop, pp ? "rgba(40,60,90,.16)" : "rgba(3,12,28,.5)", w);
    st(0, 0, tone === "bad" ? pal.cut : pal.wire, w);
  }
  g.restore();
}
/* 光の粒：尾を引いて送り先へ流れる。pt(u) は送り元0〜送り先1、L は長さ、see(u) は隠れていない所 */
/* 光：線の上を滑る小さな部品。描き直しはしない */
var fresh = 0,
  asleep = false,
  napT;
function light(pt, l, see, w) {
  if (!(l.amp > 0)) return;
  var N = 48,
    q = [],
    px = 0,
    i;
  for (i = 0; i <= N; i++) {
    q.push(pt(i / N));
    if (i) px += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
  }
  if (px < 12) return;
  /* 陰に入る所と両端では、大きさ0にして消す（動かすのは transform だけ） */
  var dur = Math.max(1300, Math.min(3000, (px / 170) * 1000)),
    now = performance.now(),
    make = function (size, cls, lag) {
      var kf = q.map(function (p, n) {
          return {
            transform:
              "translate(" +
              (p[0] - size / 2).toFixed(1) +
              "px," +
              (p[1] - size / 2).toFixed(1) +
              "px) scale(" +
              (n === 0 || n === N || (see && !see(n / N)) ? 0 : 1) +
              ")",
          };
        }),
        e = document.createElement("i");
      e.className = cls;
      if (size !== 4) e.style.width = e.style.height = size + "px";
      $("lights").appendChild(e);
      var an = e.animate(kf, { duration: dur, iterations: Infinity, fill: "both" });
      e._d = dur;
      e._lag = lag;
      an.currentTime = (now + dur * 2 - lag) % dur;
      if (asleep || calm) {
        an.pause();
        an.currentTime = (dur * 2.3 - lag) % dur;
      }
    };
  var two = [0, 1].map(function (n) {
    return (n * dur) / 2;
  });
  if (flow !== "pump") {
    two.forEach(function (g) {
      make(4, "", g);
    });
    return;
  }
  /* 管のふくらみの上に水の芯を通し、水のふくらみを重ねる。輪郭は管の両わきにだけ残り、進む向きには閉じない */
  var gap = (w / px) * dur,
    seg = "",
    on = false;
  if (px < 150) two = [0];
  q.forEach(function (p, n) {
    var v = !see || see(n / N);
    if (v) seg += (on ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1);
    on = v;
  });
  var v = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  v.innerHTML = '<path d="' + seg + '" stroke-width="' + (w * 0.4).toFixed(1) + '"/>';
  $("lights").appendChild(v);
  [
    ["tube", [1.1, 1.55, 1.85, 1.55, 1.1], 0.4],
    ["water", [0.62, 1.02, 1.28, 1.02, 0.62], 0.36],
  ].forEach(function (c) {
    two.forEach(function (g) {
      c[1].forEach(function (z, j) {
        make(Math.round(z * w * 10) / 10, c[0], g + j * c[2] * gap + (c[0] === "water" ? 0.08 * gap : 0));
      });
    });
  });
}
