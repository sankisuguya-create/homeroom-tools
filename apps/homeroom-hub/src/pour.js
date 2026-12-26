/* 名簿の通り道（盤の表）：CSS から名簿のノードへ入った線が、ノードの側面からふつうに盤の上を走り、
   いったん持ち上がって、盤へ垂直に刺さる。名簿を貼ってあれば、刺さった所から方眼づたいに盤全体が染まる */
var GOLD = "#dcc692",
  RISE = 78 /* まっすぐ立ち上がる高さ。この上に半円がのる */,
  SPAN = 48 /* 立ち上がる所と、刺さる所の間 */;
function pasteId() {
  return Object.keys(NODES).filter(function (i) {
    return NODES[i].paste;
  })[0];
}
function filled() {
  return !!BOOT.roster && !BOOT.roster.old;
}
/* CSS の縁から、名簿のノードの縁まで */
function cord(n) {
  var m = NODES[n.beside];
  if (!m) return null;
  var s = Math.sign(n.x - m.x);
  return [
    [m.x + s * (m.w / 2 + 9), n.y, 2],
    [n.x - s * (n.w / 2 + 9), n.y, 2],
  ];
}
/* 側面から、立ち上がる手前まで（盤の上） */
function lane(n) {
  return bend(n.pipe.slice(0, 2).concat([[n.pipe[2][0] - Math.sign(n.pipe[2][0] - n.x) * (SPAN + 12), n.pipe[1][1]]])).map(function (p) {
    return [p[0], p[1], 2];
  });
}
/* 立ち上がって、折り返し、盤へ垂直に刺さるまで */
function hoop(n) {
  var e = n.pipe[2],
    s = Math.sign(e[0] - n.x),
    x = e[0] - s * SPAN,
    r = SPAN / 2,
    out = [],
    j,
    t;
  for (j = 0; j <= 5; j++) {
    t = (j / 5) * 90 * RAD;
    out.push([x - s * 12 + s * 12 * Math.sin(t), e[1], 2 + 12 * (1 - Math.cos(t))]);
  }
  for (j = 0; j <= 14; j++) {
    t = Math.PI * (1 - j / 14);
    out.push([x + s * r + s * r * Math.cos(t), e[1], RISE + r * Math.sin(t)]);
  }
  out.push([e[0], e[1], 0]);
  return out;
}
/* 盤にしみた名簿。方眼は drawBack が作った道筋をそのまま塗り直すだけなので、軽い */
function soak(g, bd) {
  var i = pasteId();
  if (!i || !filled()) return;
  var e = NODES[i].pipe[2],
    c = P(e[0], e[1], 0),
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
function line3(g, a, col, w, drop) {
  poly(
    g,
    a.map(function (p) {
      p = P(p[0], p[1], p[2]);
      return [p[0] + (drop ? 1 : 0), p[1] + (drop || 0)];
    }),
  );
  g.strokeStyle = col;
  g.lineWidth = w;
  g.stroke();
}
/* 名簿の線。貼っていない・昨年度のままの時は点線 */
function tube(g, a) {
  g.save();
  g.lineCap = "butt";
  if (!filled()) {
    g.setLineDash([6, 6]);
    line3(g, a, pal.line, 1.8);
  } else {
    var w = thick() * 1.5;
    line3(g, a, "#6f6038", w);
    line3(g, a, GOLD, w * 0.72);
    line3(g, a, "#fff3cf", w * 0.2);
  }
  g.restore();
}
/* 盤の上を走る所と、刺さる口。アプリより先に描く */
function drawLane(g) {
  var i = pasteId();
  if (!i) return;
  var n = NODES[i],
    e = n.pipe[2],
    c = cord(n),
    l = lane(n),
    pp = pal.paper,
    dark = pp ? "rgba(40,60,90,.2)" : "rgba(3,12,28,.5)";
  g.save();
  g.lineCap = "butt";
  if (filled())
    [c, l, [[l[l.length - 1][0], e[1], 0], [e[0], e[1], 0]]].forEach(function (a) {
      if (a) line3(g, a, dark, thick() * 1.5, 3 * k);
    });
  [
    [15, pp ? "#8c9bb0" : "#050f20"],
    [10, filled() ? GOLD : pp ? "#b4c0d0" : "#0a1d38"],
  ].forEach(function (r) {
    shape(g, round({ x: e[0], y: e[1] }, r[0] * 2, r[0]), 0);
    g.fillStyle = r[1];
    g.fill();
  });
  g.restore();
  if (c) tube(g, c);
  tube(g, l);
}
/* 立ち上がる所は、奥行きの順に、アプリの間へ描く */
function hoopDepth() {
  var i = pasteId();
  return i ? NODES[i].pipe[2][0] * SN + NODES[i].pipe[2][1] * C : 1e9;
}
function drawHoop(g) {
  var i = pasteId();
  if (i) tube(g, hoop(NODES[i]));
}
/* 光の粒：CSS → 名簿 → 盤へ落ち、方眼づたいに3方へ広がる */
function pour() {
  var i = pasteId();
  if (!i || !filled()) return;
  var n = NODES[i],
    e = n.pipe[2],
    nx = Math.round((BOARD.x1 - BOARD.x0) / 44.4),
    ny = Math.round((BOARD.y1 - BOARD.y0) / 43.4),
    dx = (BOARD.x1 - BOARD.x0) / nx,
    dy = (BOARD.y1 - BOARD.y0) / ny,
    X = BOARD.x0 + Math.round((e[0] - BOARD.x0) / dx) * dx,
    Y = BOARD.y0 + Math.round((e[1] - BOARD.y0) / dy) * dy,
    ex = e[0] < (BOARD.x0 + BOARD.x1) / 2 ? BOARD.x1 - 20 : BOARD.x0 + 20,
    ey = e[1] < (BOARD.y0 + BOARD.y1) / 2 ? BOARD.y1 - 20 : BOARD.y0 + 20,
    my = Y + Math.sign(ey - Y) * 3 * dy;
  [
    (cord(n) || []).concat(lane(n), hoop(n)),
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
      function (u) {
        /* アプリの下を通る間は見えない */
        var p = on(u);
        return !Object.keys(NODES).some(function (o) {
          var m = NODES[o];
          return (j || p[2] < 5) && Math.max(Math.abs(p[0] - m.x), Math.abs(p[1] - m.y)) < m.w / 2 + 6;
        });
      },
      thick() * 1.5,
    );
  });
}
