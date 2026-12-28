/* コードの波：両端は床に付き、一度だけふくらむ。山は真ん中より島の側（t＝0 が縁の小さなノード、1 が島） */
function wave(t) { var s = Math.sin(Math.PI * Math.pow(Math.max(0, Math.min(1, t)), 1.6)); return 15 * s * s; }
/* 離れ島：手で写すアプリは、盤とつながっていないので、盤の外の、盤と同じ高さの台に1つずつ乗せる。
   島から縁の小さなノードへ渡す平たいコードが、手で写す仕事1つ。写してあれば矢印の入った緑、まだなら矢印の無い灰色で縁が点線 */
function bridge(l) { return NODES[l.a].isle && NODES[l.b].beside === l.a; }
/* 角の丸い板 b の輪郭（盤の座標）。r＝角の丸み、o＝外へ広げる幅 */
function slab(b, r, o) {
  var a = [], e = moving ? 45 : 15;
  [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].forEach(function (c) {
    for (var j = 0; j <= 90; j += e) { var t = (c[2] + j) * RAD; a.push([(c[0] > 0 ? b.x1 + o - r : b.x0 - o + r) + Math.cos(t) * r, (c[1] > 0 ? b.y1 + o - r : b.y0 - o + r) + Math.sin(t) * r]); }
  });
  return a;
}
/* 板の側面。背景に溶けない明るさにし（溶けると、厚みが見えない）、向きによって明るさを変える */
function slabSide(g, p) { wall(g, p, -THICK, 0, 1, function (v) { return pal.paper ? shade(pal.board, 0.6 + 0.22 * v) : shade("#2a5688", 0.5 + 0.36 * v); }); }
/* 上の面の、手前を向く縁にだけ入る細い光 */
function rim(g, p) {
  g.strokeStyle = pal.paper ? "#ffffff" : "#5b8fc9"; g.lineWidth = Math.max(1, 1.6 * k); g.beginPath();
  p.forEach(function (q, j) { var w = p[(j + 1) % p.length]; if ((w[1] - q[1]) * SN + (q[0] - w[0]) * C <= 0) return; var a = P(q[0], q[1]), b = P(w[0], w[1]); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); });
  g.stroke();
}
function drawIsles(g) {
  var pp = pal.paper;
  Object.keys(NODES).filter(function (i) { return NODES[i].isle; }).sort(byDepth).forEach(function (i) {
    var m = NODES[i], a = AIR[i] && !AIR[i].fly ? AIR[i] : { dx: 0, dy: 0 }, r = m.w / 2 + m.rim, x = m.x + a.dx, y = m.y + a.dy, p = slab({ x0: x - r, x1: x + r, y0: y - r, y1: y + r }, 32, 0);
    slabSide(g, p); shape(g, p, 0); g.fillStyle = pal.board; g.fill(); rim(g, p);
    Object.keys(NODES).forEach(function (j) {
      var n = NODES[j]; if (n.beside !== i) return;
      /* コードの上の点：t＝縁の小さなノードから島への割合、v＝横のずれ */
      var on = has(j), d = n.outward, s0 = n.w / 2 + 5, s1 = Math.abs(x - n.x) + Math.abs(y - n.y) - r, on1 = function (t, v, e, e2) { var u = s0 + (s1 - s0) * t + (e || 0); return P(x * Math.abs(d[1]) + n.x * Math.abs(d[0]) + d[0] * u + d[1] * v, y * Math.abs(d[0]) + n.y * Math.abs(d[1]) + d[1] * u + d[0] * v, e2 === undefined ? 5 + wave(t + (e || 0) / (s1 - s0)) : e2); }, V = 17, N = moving ? 8 : 18, run = function (v, z) { var a = []; for (var q = 0; q <= N; q++) a.push(on1(q / N, v, 0, z === undefined ? undefined : z < 0 ? 5 + wave(q / N) + z : z)); return a; }, area = function (a, b, c) { poly(g, a.concat(b.reverse())); g.closePath(); g.fillStyle = c; g.fill(); }, line = function (v, c, w) { poly(g, run(v)); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
      var c = on ? (pp ? "#6f9a7c" : "#4c7558") : pp ? "#c3ccd2" : "#33454f", low = on ? (pp ? "#4d7359" : "#2f4c39") : pp ? "#9aa7b2" : "#22313b";
      /* 線の太さも盤の拡大に合わせる。k＝盤の1が、画面の何点か（はじめの大きさでは、およそ1） */
      var e0 = on1(0.5, -V), e1 = on1(0.5, V), k = Math.max(0.6, Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) / (2 * V));
      /* 影（床に平ら）→ 厚みのある縁 → 面 → 平たいコードの筋。島の側が一度だけ持ち上がる */
      area(run(-V + 3, 0), run(V + 3, 0), pp ? "rgba(40,60,90,.22)" : "rgba(0,8,24,.42)");
      [-V, V].forEach(function (v) { area(run(v, -5), run(v), low); });
      area(run(-V), run(V), c);
      if (!moving) [-10.5, -3.5, 3.5, 10.5].forEach(function (v) { line(v, low, k); });
      if (!on) { g.setLineDash([5 * k, 5 * k]); line(-V, pal.sub, 1.4 * k); line(V, pal.sub, 1.4 * k); g.setLineDash([]); }
      /* 矢印は線でなく、盤の上の面として描く（拡大すると、そのまま大きくなる） */
      if (on) [0.22, 0.5, 0.78].forEach(function (t) { poly(g, [on1(t, -11, 4), on1(t, 0, -7), on1(t, 11, 4), on1(t, 11, 9), on1(t, 0, -1.5), on1(t, -11, 9)]); g.closePath(); g.fillStyle = pp ? "#fff" : "#e6f4e2"; g.fill(); });
    });
  });
}
