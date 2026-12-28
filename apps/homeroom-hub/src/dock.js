/* ToDo の離れ小島：本島の、画面の手前の側に、盤とは別の台を1つ置き、児童（水色）と教師（橙）の2つのノードを載せる。押すと ToDo の画面（todo.js）が開く。
   児童の分は自動で届くので、本島の側面から小島の側面へ、盤の線と同じコードを渡す。手で写す島（isle.js）の緑の平たいコードとは、意味も形も別。
   教師の分は手で足す物だけなので、コードは無い。2つのノードは、仲間の印の二重線で結ぶ */
var THICK = 64 /* 板の厚み。盤・離れ島・小島で同じ */,
  LEDS = 12 /* 残りの数だけ光る粒の、並べる上限 */,
  lit = null /* 指しているノード */,
  DOCK = { w: 452, d: 250, far: 96, node: 180 } /* 横・奥行き・本島との間・ノードの幅 */,
  TWO = [
    { id: "k", name: "児童", c: "#3fe0ff", side: -1 },
    { id: "t", name: "教師", c: "#ff9f43", side: 1 },
  ];
GLYPH.k = "M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.500 2-5 5-5s5 1.500 5 5M14.500 15.200c3.500-.8 6.500 1 6.500 4.800M5 5l3-1.500L11 5";
GLYPH.t = "M7 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.500 20c0-3.500 1.500-5.500 4.500-5.500 2 0 3.300.9 4 2.500M12 5h9.500v10H14M15 9h4M15 12h3";
["k", "t"].forEach(function (i) { GLYPH[i] = new Path2D(GLYPH[i]); });
/* 盤の面に張り付いた座標（z＝1目の画素）で描く */
function onto(g, x, y, h, z, f) {
  var q = P(x, y, h);
  g.save(); g.setTransform(Q, 0, 0, Q, 0, 0);
  g.transform(tc * z, ts * ST * z, -ts * z, tc * ST * z, q[0], q[1]);
  f(); g.restore();
}
/* 床：盤と島が載っている、透ける1枚の平面 */
function ground(g) {
  var x = (BOARD.x0 + BOARD.x1) / 2, y = (BOARD.y0 + BOARD.y1) / 2, R = Math.hypot(BOARD.x1 - BOARD.x0, BOARD.y1 - BOARD.y0) * 1.15;
  function fade(c, a) { var r = g.createRadialGradient(0, 0, 0, 0, 0, R); r.addColorStop(0, "rgba(" + c + "," + a + ")"); r.addColorStop(0.45, "rgba(" + c + "," + a * 0.75 + ")"); r.addColorStop(1, "rgba(" + c + ",0)"); return r; }
  onto(g, x, y, -THICK, k, function () {
    var c = pal.paper ? "70,100,140" : "120,170,230", n = 95, m = Math.floor(R / n);
    g.fillStyle = fade(c, 0.07); g.fillRect(-R, -R, 2 * R, 2 * R);
    g.beginPath();
    for (var i = -m; i <= m; i++) { var u = i * n, w = Math.sqrt(R * R - u * u); g.moveTo(u, -w); g.lineTo(u, w); g.moveTo(-w, u); g.lineTo(w, u); }
    g.strokeStyle = fade(c, 0.13); g.lineWidth = 1.4 / k; g.stroke();
  });
}
/* 小島の場所。at(右へ, 手前へ)＝小島の中の座標を、盤の座標に直す。横長の画面では盤の下の辺、縦長の画面では道具の側の辺（どちらも画面の手前）。
   画面の角の空いている方へ寄せ、手で写すアプリの島がいれば、よける */
function dock() {
  var up = homeYaw() > 45, B0 = BOARD, r = DOCK.w / 2, a = up ? B0.y0 : B0.x0, b = up ? B0.y1 : B0.x1, line = (up ? B0.x1 : B0.y1) + DOCK.far + DOCK.d / 2, m = a + r + 12,
    busy = Object.keys(NODES).filter(function (i) { var n = NODES[i]; return n.isle && (up ? n.x > B0.x1 : n.y > B0.y1); }).map(function (i) { return up ? NODES[i].y : NODES[i].x; });
  for (var v = m; v <= b - r; v += 20) if (busy.every(function (u) { return Math.abs(u - v) > r + 92; })) { m = v; break; }
  return { at: function (u, w) { return up ? [line + w, m - u] : [m + u, line + w]; } };
}
function two() {
  var o = dock();
  TWO.forEach(function (n) { var p = o.at(n.side * (DOCK.node / 2 + 22), -12); n.w = DOCK.node; n.x = p[0]; n.y = p[1]; });
  return TWO;
}
/* 小島の四隅（画面に収める時に使う） */
function dockBox() { var o = dock(); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (s) { return o.at((s[0] * DOCK.w) / 2, (s[1] * DOCK.d) / 2); }); }
/* 小島が、本島より手前に見えるか */
function dockFront() { var p = dock().at(0, 0), x = (BOARD.x0 + BOARD.x1) / 2, y = (BOARD.y0 + BOARD.y1) / 2; return (p[0] - x) * SN + (p[1] - y) * C > 0; }
/* ノードの面に描く。中の座標は、ノードの幅を150とした時の物 */
function flat(g, n, h, f) { onto(g, n.x, n.y, h, (k * n.w) / 150, f); }
function neon(g, p, h, c, on) {
  /* ぼかしを使わず、太さを変えて重ねる（軽い） */
  [[16, 0.1], [9, 0.22], [3, 1]].forEach(function (x) {
    shape(g, p, h);
    g.globalAlpha = x[1] * (x[0] === 3 || on ? 1 : 0.6);
    g.strokeStyle = c;
    g.lineWidth = Math.max(1.5, x[0] * k * 1.3);
    g.stroke();
  });
  g.globalAlpha = 1;
}
/* 台からの出っ張り：残り0は平ら。今日までの物があると、ひときわ高い */
function rise2(id) { return LEFT && LEFT[id] === 0 ? 0 : pressing(id) ? 48 : URG[id].n1 ? 32 : 22; }
/* 児童の分を届けるコード（宿題・提出物・休み明けの児童）。本島の側面から出て、床の上へたるみ、小島の側面へ入る。宿題チェックが未登録の間は、ほかの線と同じ点線 */
function cords(g) {
  var o = dock(), on = !!(DAY && DAY.sheet && !DAY.err), u0 = -(DOCK.node / 2 + 22), z0 = -DOCK.d / 2, w = thick() * 1.3;
  [-46, 0, 46].forEach(function (u) {
    var a = [], n = moving ? 6 : 16;
    for (var j = 0; j <= n; j++) { var t = j / n, q = o.at(u0 + u, z0 - DOCK.far * (1 - t)); a.push(P(q[0], q[1], -THICK * (0.42 + 0.46 * Math.sin(Math.PI * t)))); }
    if (on) cable(g, a, "cool", w, 3 * k);
    else { g.setLineDash([6, 7]); poly(g, a); g.strokeStyle = pal.line; g.lineWidth = 1.8; g.stroke(); g.setLineDash([]); }
    /* 差し込み口：本島の側面に付いた金具 */
    if (!moving) { poly(g, [a[0], a[1]]); g.lineCap = "butt"; g.strokeStyle = pal.band; g.lineWidth = w * 1.7; g.stroke(); g.lineCap = "round"; }
  });
}
function drawDock(g) {
  var o = dock(), box = dockBox(), xs = box.map(function (p) { return p[0]; }), ys = box.map(function (p) { return p[1]; }), out = LEFT && !(LEFT.k + LEFT.t),
    p = slab({ x0: Math.min.apply(0, xs), x1: Math.max.apply(0, xs), y0: Math.min.apply(0, ys), y1: Math.max.apply(0, ys) }, 40, 0), s, front = dockFront();
  if (front) cords(g);
  if (!moving) { shape(g, p.map(function (q) { return [q[0] + 14, q[1] + 14]; }), -THICK); g.fillStyle = pal.paper ? "rgba(40,60,90,.2)" : "rgba(0,6,18,.45)"; g.fill(); }
  slabSide(g, p); shape(g, p, 0); g.fillStyle = pal.board; g.fill(); rim(g, p);
  if (!front) cords(g);
  /* 仲間の印：盤の同じアプリの2画面と同じ、二重線 */
  [-7, 7].forEach(function (v) { var a = o.at(-26, v - 12), b = o.at(26, v - 12); cable(g, [P(a[0], a[1], 2), P(b[0], b[1], 2)], "cool", thick() * 0.8, 3 * k); });
  /* 白いネオンの字。児童も教師も残りが無い時は、消えて管だけがうすく残る */
  s = o.at(0, 103); /* 手前の縁に書く。奥だと、持ち上がったノードに隠れる */
  onto(g, s[0], s[1], 0, k * 1.1, function () {
    g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; g.font = "700 30px " + FONT; g.strokeStyle = g.fillStyle = pal.paper ? pal.ink : "#fff";
    if (out) { g.globalAlpha = 0.25; g.lineWidth = 1; g.strokeText("To Do", 0, 0); return; }
    if (!moving && !pal.paper) [[11, 0.07], [7, 0.12], [3, 0.22]].forEach(function (x) { g.globalAlpha = x[1]; g.lineWidth = x[0]; g.strokeText("To Do", 0, 0); });
    g.globalAlpha = 1; g.fillText("To Do", 0, 0);
  });
  two().slice().sort(function (a, b) { return (a.x - b.x) * SN + (a.y - b.y) * C; }).forEach(function (n) { drawTwo(g, n); });
}
function drawTwo(g, n) {
  var on = lit === n.id, left = LEFT ? LEFT[n.id] : null, hot = pressing(n.id), h = rise2(n.id) + (on && left !== 0 ? 8 : 0), p = round(n, n.w, n.w * 0.16);
  shape(g, round(n, n.w + 8, n.w * 0.17), 0); g.fillStyle = "#070c17"; g.fill();
  if (left === 0) { /* 残りなし：孔にぴったり収まって平らになり、ネオンは消える */
    shape(g, p, 0); g.fillStyle = on ? "#1a2438" : "#101828"; g.fill(); g.strokeStyle = on ? "#7f8da8" : shade(n.c, 0.3); g.lineWidth = on ? 2 : 1.3; g.stroke();
    flat(g, n, 0, function () {
      g.globalAlpha = 0.75; glyph(g, n.id, 0, -16, 50, shade(n.c, 0.42), 1.5); g.globalAlpha = 1;
      g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#93a1ba"; g.font = "700 18px " + FONT; g.fillText(n.name, 0, 30); g.font = "400 15px " + FONT; g.fillText("残りなし", 0, 53);
    });
    return;
  }
  wall(g, p, 0, h, 1, function (v) { return shade(n.c, 0.16 + 0.3 * v); });
  shape(g, p, h); g.fillStyle = on ? "#1c2942" : "#141d31"; g.fill();
  neon(g, p, h, n.c, on);
  flat(g, n, h, function () {
    glyph(g, n.id, -34, -6, 52, n.c, 1.6);
    g.fillStyle = "#f2f6ff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "700 " + (left > 99 ? 34 : 46) + "px " + FONT; g.fillText(left === null ? "－" : left, 32, -4);
    g.font = "700 18px " + FONT; g.fillText(n.name, 0, 37);
    /* 残りの数だけ光る粒。超過の分は赤、本日の分は黄 */
    for (var i = 0; i < Math.min(LEDS, left || 0); i++) { g.beginPath(); g.arc((i - (Math.min(LEDS, left) - 1) / 2) * 9, 58, 2.8, 0, 7); g.fillStyle = i < (URG[n.id].n3 || 0) ? "#ff5a52" : i < hot ? "#ffd166" : n.c; g.fill(); }
    /* 〆切の札：超過は赤、本日は黄の塗り、3日以内は枠だけ。2つある時は横に並べる */
    g.font = "700 15px " + FONT;
    var tags = urgs(n.id), ws = tags.map(function (u) { return Math.min(tags.length > 1 ? 66 : 136, g.measureText(u[0]).width + 14); }), x = -(ws.reduce(function (a, b) { return a + b; }, 0) + 4 * (tags.length - 1)) / 2;
    tags.forEach(function (u, i) {
      box(g, x, -69, ws[i], 25, 8);
      if (u[1] > 1) { g.fillStyle = u[1] === 3 ? "#d42a2a" : "#ffd166"; g.fill(); } else { g.strokeStyle = "#ffd166"; g.lineWidth = 1.6; g.stroke(); }
      g.fillStyle = u[1] === 3 ? "#fff" : u[1] === 2 ? "#241a00" : "#ffd166"; g.fillText(u[0], x + ws[i] / 2, -56, ws[i] - 6);
      x += ws[i] + 4;
    });
  });
}
/* 指している・押したノード */
function dockHit(X, Y) {
  if (tw < 1 || arr || sel) return null;
  return (two().filter(function (n) {
    var a = (X - cam.sx) / k, b = ((Y - cam.sy) / k + rise2(n.id) * CT) / ST, x = a * C + b * SN + cam.x, y = -a * SN + b * C + cam.y;
    return Math.abs(x - n.x) <= n.w / 2 + 10 && Math.abs(y - n.y) <= n.w / 2 + 10;
  })[0] || { id: null }).id;
}
