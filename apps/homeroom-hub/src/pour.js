/* 名簿の通り道（盤の表）：CSS から線が伸びて、盤の上に浮いた名簿のノードに入り、そこから盤へ垂直に刺さる。
   名簿を貼ってあれば、刺さった所から方眼づたいに、盤全体が名簿の色に染まる */
var GOLD = "#dcc692";
/* 浮く高さ。CSS の手前に来る角度では、CSS の「開く」に重ならないよう低くする */
function floatH() {
  var n = NODES[pasteId()],
    m = n && NODES[n.beside],
    s = m ? Math.sign(n.x - m.x) * SN : 0;
  return 122 - 90 * Math.max(0, Math.min(1, (s - 0.3) / 0.5));
}
function pasteId() {
  return Object.keys(NODES).filter(function (i) {
    return NODES[i].paste;
  })[0];
}
function filled() {
  return !!BOOT.roster && !BOOT.roster.old;
}
/* CSS の縁から、浮いたノードの縁まで。真ん中で持ち上がる */
function cord(n) {
  var m = NODES[n.beside];
  if (!m) return null;
  var s = Math.sign(n.x - m.x),
    a = m.x + (s * m.w) / 2,
    b = n.x - (s * n.w) / 2,
    out = [];
  for (var i = 0; i <= 12; i++) {
    var t = i / 12;
    out.push([a + (b - a) * t, n.y, 3 + (floatH() - 9) * t * t * (3 - 2 * t)]);
  }
  return out;
}
/* 盤にしみた名簿。方眼は drawBack が作った道筋をそのまま塗り直すだけなので、軽い */
function soak(g, bd) {
  var i = pasteId();
  if (!i || !filled()) return;
  var n = NODES[i],
    c = P(n.x, n.y, 0),
    R = bd.reduce(function (r, q) {
      q = P(q[0], q[1], 0);
      return Math.max(r, Math.hypot(q[0] - c[0], q[1] - c[1]));
    }, 1),
    rgb = pal.paper ? "150,112,28," : "240,215,154,",
    fade = function (a, b, d) {
      var gr = g.createRadialGradient(c[0], c[1], 0, c[0], c[1], R);
      gr.addColorStop(0, "rgba(" + rgb + a + ")");
      gr.addColorStop(0.3, "rgba(" + rgb + b + ")");
      gr.addColorStop(1, "rgba(" + rgb + d + ")");
      return gr;
    };
  g.save();
  g.globalAlpha = 1;
  g.strokeStyle = fade(0.85, 0.3, 0.14);
  g.lineWidth = 1.2;
  g.stroke();
  shape(g, bd, 0);
  g.fillStyle = fade(0.34, 0.08, 0.02);
  g.fill();
  g.restore();
}
function line3(g, a, col, w) {
  poly(
    g,
    a.map(function (p) {
      return P(p[0], p[1], p[2]);
    }),
  );
  g.strokeStyle = col;
  g.lineWidth = w;
  g.stroke();
}
function tube(g, a) {
  var w = thick() * 1.5;
  line3(g, a, "#6f6038", w);
  line3(g, a, GOLD, w * 0.72);
  line3(g, a, "#fff3cf", w * 0.2);
}
function drawPaste(g, i) {
  var n = NODES[i],
    on = filled(),
    p = round(n, n.w, n.w * 0.2),
    c = cord(n),
    pp = pal.paper;
  g.save();
  /* 床の影 */
  shape(g, round(n, n.w * 0.9, n.w * 0.3), 0);
  g.fillStyle = "rgba(0,0,0," + (pp ? 0.12 : 0.24) + ")";
  g.fill();
  /* 差し込み口 */
  [
    [15, pp ? "#8c9bb0" : "#050f20"],
    [10, on ? GOLD : pp ? "#b4c0d0" : "#0a1d38"],
  ].forEach(function (r) {
    shape(g, round(n, r[0] * 2, r[0]), 0);
    g.fillStyle = r[1];
    g.fill();
  });
  g.lineCap = "butt";
  if (on) {
    if (CT > 0) tube(g, [[n.x, n.y, 0], [n.x, n.y, floatH() - 10]]);
    if (c) tube(g, c);
  } else if (c) {
    g.setLineDash([6, 6]);
    line3(g, c, pal.line, 1.8);
    g.setLineDash([]);
  }
  if (on)
    wall(g, p, floatH() - 12, floatH(), 1, function (v) {
      return shade(GOLD, 0.44 + 0.24 * v);
    });
  shape(g, p, floatH());
  g.fillStyle = on ? GOLD : pal.card;
  g.fill();
  g.strokeStyle = on ? "rgba(255,255,255,.6)" : pal.line;
  g.lineWidth = 1.3;
  if (!on) g.setLineDash([5, 5]);
  g.stroke();
  g.restore();
  faceOn(g, i, floatH());
}
/* 光の粒：CSS → 名簿 → 盤へ落ち、方眼づたいに3方へ広がる */
function pour() {
  var i = pasteId();
  if (!i || !filled()) return;
  var n = NODES[i],
    c = (cord(n) || []).concat([[n.x, n.y, floatH()], [n.x, n.y, 0]]),
    nx = Math.round((BOARD.x1 - BOARD.x0) / 44.4),
    ny = Math.round((BOARD.y1 - BOARD.y0) / 43.4),
    dx = (BOARD.x1 - BOARD.x0) / nx,
    dy = (BOARD.y1 - BOARD.y0) / ny,
    X = BOARD.x0 + Math.round((n.x - BOARD.x0) / dx) * dx,
    Y = BOARD.y0 + Math.round((n.y - BOARD.y0) / dy) * dy,
    ex = n.x < (BOARD.x0 + BOARD.x1) / 2 ? BOARD.x1 - 20 : BOARD.x0 + 20,
    ey = n.y < (BOARD.y0 + BOARD.y1) / 2 ? BOARD.y1 - 20 : BOARD.y0 + 20,
    my = Y + Math.sign(ey - Y) * 3 * dy;
  [
    c,
    [[X, Y, 0], [ex, Y, 0]],
    [[X, Y, 0], [X, ey, 0]],
    [[X, Y, 0], [X, my, 0], [ex, my, 0]],
  ].forEach(function (a, j) {
    var L = [0],
      s = 0;
    for (var q = 1; q < a.length; q++) L.push((s += Math.hypot(a[q][0] - a[q - 1][0], a[q][1] - a[q - 1][1], a[q][2] - a[q - 1][2])));
    var on = function (u) {
      var d = u * s,
        q = 1;
      while (q < L.length - 1 && L[q] < d) q++;
      var t = L[q] > L[q - 1] ? (d - L[q - 1]) / (L[q] - L[q - 1]) : 0;
      return [0, 1, 2].map(function (v) {
        return a[q - 1][v] + (a[q][v] - a[q - 1][v]) * t;
      });
    };
    light(
      function (u) {
        var p = on(u);
        return P(p[0], p[1], p[2]);
      },
      { amp: 1, L: s },
      j
        ? function (u) {
            /* アプリの下を通る間は見えない */
            var p = on(u);
            return !Object.keys(NODES).some(function (o) {
              var m = NODES[o];
              return !m.paste && Math.max(Math.abs(p[0] - m.x), Math.abs(p[1] - m.y)) < m.w / 2 + 6;
            });
          }
        : null,
      thick() * 1.5,
    );
  });
}
