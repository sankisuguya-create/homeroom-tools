/* 盤の裏：ToDo。児童（水色）と教師（オレンジ）の2つのノードだけを置く。押すと寄らずに、ToDo の画面（todo.js）を開く。
   傾き cam.tilt が負の時、盤を裏から見ている。上下に返すので、左右は表と同じ。色のほかに、名前・絵・左右の位置でも分かれる */
var BACK = false,
  THICK = 64 /* 板の厚み。盤・裏の盤・離れ島で同じ */,
  LEDS = 12 /* 残りの数だけ光る粒の、並べる上限 */,
  lit = null /* 指しているノード */,
  TWO = [
    { id: "k", name: "児童", c: "#3fe0ff", side: -1 },
    { id: "t", name: "教師", c: "#ff9f43", side: 1 },
  ];
GLYPH.k = "M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.500 2-5 5-5s5 1.500 5 5M14.500 15.200c3.500-.8 6.500 1 6.500 4.800M5 5l3-1.500L11 5";
GLYPH.t = "M7 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.500 20c0-3.500 1.500-5.500 4.500-5.500 2 0 3.300.9 4 2.500M12 5h9.500v10H14M15 9h4M15 12h3";
["k", "t"].forEach(function (i) { GLYPH[i] = new Path2D(GLYPH[i]); });
function two() {
  var w = Math.min(330, (BOARD.x1 - BOARD.x0) * 0.3);
  TWO.forEach(function (n) {
    n.w = w;
    n.x = (BOARD.x0 + BOARD.x1) / 2 + n.side * w * 0.72;
    n.y = (BOARD.y0 + BOARD.y1) / 2;
  });
  return TWO;
}
/* 裏の面に、裏返らない向きで描く。中の座標は、ノードの幅を150とした時の物 */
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
/* 2つのノードの上の、白いネオンの字。児童も教師も残りが無い時は、消えて管だけがうすく残る */
function sign(g) {
  var n = two()[0], out = LEFT && !(LEFT.k + LEFT.t), tall = Math.abs(quarter % 180) === 90; /* 縦の画面では、2つが縦に並ぶ */
  onto(g, (BOARD.x0 + BOARD.x1) / 2, n.y, -THICK, (k * n.w) / 150, function () {
    var y = tall ? -222 : -116;
    g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round"; g.font = "700 34px " + FONT; g.strokeStyle = g.fillStyle = "#fff";
    if (out) { g.globalAlpha = 0.16; g.lineWidth = 1; g.strokeText("To Do", 0, y); }
    else {
      if (!moving) [[13, 0.07], [8, 0.12], [4, 0.22]].forEach(function (x) { g.globalAlpha = x[1]; g.lineWidth = x[0]; g.strokeText("To Do", 0, y); });
      g.globalAlpha = 1; g.fillText("To Do", 0, y);
    }
    g.globalAlpha = 1;
  });
}
/* 残りが無い時：孔にぴったり収まって盤と平らになり、ネオンは消える。管の色だけが、ごくうすく残る */
function unlit(g, n, p, on) {
  shape(g, round(n, n.w + 7, n.w * 0.17), -THICK); g.fillStyle = "#070c17"; g.fill();
  shape(g, p, -THICK); g.fillStyle = on ? "#1a2438" : "#101828"; g.fill();
  g.strokeStyle = on ? "#7f8da8" : shade(n.c, 0.3); g.lineWidth = on ? 2 : 1.3; g.stroke();
  flat(g, n, -THICK, function () {
    g.globalAlpha = 0.75; glyph(g, n.id, 0, -14, 52, shade(n.c, 0.42), 1.5); g.globalAlpha = 1;
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#8391ab"; g.font = "700 17px " + FONT; g.fillText(n.name, 0, 30); g.font = "400 13px " + FONT; g.fillText("残りなし", 0, 52);
  });
}
/* 盤からの出っ張り：残り0は平ら。今日までの物があると、ひときわ高い */
function rise2(id) { return LEFT && LEFT[id] === 0 ? 0 : pressing(id) ? 52 : URG[id].n1 ? 34 : 24; }
function drawUnder(g, bd) {
  Object.keys(NODES).forEach(function (i) {
    /* 板の向こうに立っているアプリは、縁からのぞく側面だけ */
    if (off[i] || NODES[i].out || hgt(i) <= 0) return;
    wall(g, round(NODES[i], NODES[i].w, NODES[i].w * 0.2), 0, hgt(i), 1, function (v) { return shade(hue(NODES[i]), 0.4 + 0.3 * v); });
  });
  /* 離れ島も同じ床に載っているので、底が見える */
  Object.keys(NODES).forEach(function (i) {
    var m = NODES[i], q = m.w / 2 + m.rim, p; if (!m.isle) return;
    p = slab({ x0: m.x - q, x1: m.x + q, y0: m.y - q, y1: m.y + q }, 32, 0);
    wall(g, p, -THICK, 0, 1, function (v) { return shade("#26365a", 0.5 + 0.36 * v); });
    shape(g, p, -THICK); g.fillStyle = "#0e1626"; g.fill(); g.strokeStyle = "#5b8fc9"; g.lineWidth = Math.max(1, 1.4 * k); g.stroke();
  });
  wall(g, bd, -THICK, 0, 1, function (v) { return shade("#26365a", 0.5 + 0.36 * v); });
  shape(g, bd, -THICK);
  g.fillStyle = "#0e1626";
  g.fill();
  g.save();
  g.globalAlpha = 0.5;
  g.strokeStyle = "#1c2a44";
  g.lineWidth = 1;
  g.beginPath();
  for (var x = BOARD.x0 + 74; x < BOARD.x1; x += 74) { var a = P(x, BOARD.y0, -THICK), b = P(x, BOARD.y1, -THICK); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
  for (var y = BOARD.y0 + 74; y < BOARD.y1; y += 74) { a = P(BOARD.x0, y, -THICK); b = P(BOARD.x1, y, -THICK); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
  g.stroke();
  g.restore();
  /* 床に触れている輪郭 → 手前の床。2つのノードは、床を抜けて下へ出ている */
  shape(g, bd, -THICK); g.strokeStyle = "#5b8fc9"; g.lineWidth = Math.max(1, 1.6 * k); g.stroke();
  ground(g);
  drawCorners(g);
  sign(g);
  two().slice().sort(function (p, q) { return -((p.x - q.x) * SN); }).forEach(function (n) {
    var on = lit === n.id, left = LEFT ? LEFT[n.id] : null, hot = pressing(n.id), h = THICK + rise2(n.id) + (on && left !== 0 ? 10 : 0), p = round(n, n.w, n.w * 0.16);
    if (left === 0) { unlit(g, n, p, on); return; }
    if (!moving) neon(g, round(n, n.w + 26, n.w * 0.2), -THICK, n.c, on);
    wall(g, p, -h, -THICK, 1, function (v) { return shade(n.c, 0.16 + 0.3 * v); });
    shape(g, p, -h);
    g.fillStyle = on ? "#1c2942" : "#141d31";
    g.fill();
    neon(g, p, -h, n.c, on);
    flat(g, n, -h, function () {
      glyph(g, n.id, -34, -10, 52, n.c, 1.6);
      g.fillStyle = "#f2f6ff";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "700 " + (left > 99 ? 34 : 46) + "px " + FONT;
      g.fillText(left === null ? "－" : left, 32, -8);
      g.font = "700 17px " + FONT;
      g.fillText(n.name, 0, 34);
      /* 残りの数だけ光る粒 */
      for (var i = 0; i < Math.min(LEDS, left || 0); i++) {
        g.beginPath();
        g.arc((i - (Math.min(LEDS, left) - 1) / 2) * 9, 55, 2.6, 0, 7);
        g.fillStyle = i < (URG[n.id].n3 || 0) ? "#ff5a52" : i < hot ? "#ffd166" : n.c; /* 超過の分は赤、本日の分は黄 */
        g.fill();
      }
      /* 〆切の札：超過は赤、本日は黄の塗り、3日以内は枠だけ。2つある時は横に並べる */
      g.font = "700 14px " + FONT;
      var tags = urgs(n.id), ws = tags.map(function (u) { return Math.min(tags.length > 1 ? 66 : 136, g.measureText(u[0]).width + 16); }), x = -(ws.reduce(function (a, b) { return a + b; }, 0) + 6 * (tags.length - 1)) / 2;
      tags.forEach(function (u, i) {
        box(g, x, -70, ws[i], 24, 8);
        if (u[1] > 1) { g.fillStyle = u[1] === 3 ? "#d42a2a" : "#ffd166"; g.fill(); } else { g.strokeStyle = "#ffd166"; g.lineWidth = 1.6; g.stroke(); }
        g.fillStyle = u[1] === 3 ? "#fff" : u[1] === 2 ? "#241a00" : "#ffd166"; g.fillText(u[0], x + ws[i] / 2, -57, ws[i] - 8);
        x += ws[i] + 6;
      });
    });
  });
}
function underAt(X, Y) {
  if (tw < 1) return null;
  return (TWO.filter(function (n) {
    var a = (X - cam.sx) / k, b = ((Y - cam.sy) / k - (THICK + rise2(n.id)) * CT) / ST, x = a * C + b * SN + cam.x, y = -a * SN + b * C + cam.y;
    return Math.abs(x - n.x) <= n.w / 2 + 12 && Math.abs(y - n.y) <= n.w / 2 + 12;
  })[0] || { id: null }).id;
}
