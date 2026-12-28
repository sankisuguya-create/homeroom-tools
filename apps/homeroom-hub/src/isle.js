/* 離れ島：手で写すアプリは、盤とつながっていないので、盤の外の、盤と同じ高さの台に1つずつ乗せる。
   島から縁の小さなノードへ渡す橋が、手で写す仕事1つ。写してあれば矢印の入った橋、まだなら点線の空の橋 */
function bridge(l) { return NODES[l.a].isle && NODES[l.b].beside === l.a; }
/* 角の丸い板 b の輪郭（盤の座標）。r＝角の丸み、o＝外へ広げる幅 */
function slab(b, r, o) {
  var a = [], e = moving ? 45 : 15;
  [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].forEach(function (c) {
    for (var j = 0; j <= 90; j += e) { var t = (c[2] + j) * RAD; a.push([(c[0] > 0 ? b.x1 + o - r : b.x0 - o + r) + Math.cos(t) * r, (c[1] > 0 ? b.y1 + o - r : b.y0 - o + r) + Math.sin(t) * r]); }
  });
  return a;
}
function drawIsles(g) {
  var pp = pal.paper, edge = pp ? "#6f8fbb" : "rgba(225,238,255,.8)";
  Object.keys(NODES).filter(function (i) { return NODES[i].isle; }).sort(byDepth).forEach(function (i) {
    var m = NODES[i], a = AIR[i] && !AIR[i].fly ? AIR[i] : { dx: 0, dy: 0 }, r = m.w / 2 + m.rim, x = m.x + a.dx, y = m.y + a.dy, p = slab({ x0: x - r, x1: x + r, y0: y - r, y1: y + r }, 32, 0);
    wall(g, p, arr ? -20 : -14, 0, 1, function () { return pal.edge; }); shape(g, p, 0); g.fillStyle = pal.board; g.fill(); /* 台は透かさず、盤と同じ板。ガラスは、上のアプリの封と橋だけ */
    Object.keys(NODES).forEach(function (j) {
      var n = NODES[j]; if (n.beside !== i) return;
      /* 橋の上の点：t＝縁の小さなノードから島への割合、v＝横のずれ */
      var on = has(j), d = n.outward, s0 = n.w / 2 + 5, s1 = Math.abs(x - n.x) + Math.abs(y - n.y) - r, on1 = function (t, v, e) { var u = s0 + (s1 - s0) * t + (e || 0); return P(x * Math.abs(d[1]) + n.x * Math.abs(d[0]) + d[0] * u + d[1] * v, y * Math.abs(d[0]) + n.y * Math.abs(d[1]) + d[1] * u + d[0] * v, 1); }, s = [on1(0, -19), on1(1, -19), on1(1, 19), on1(0, 19)];
      poly(g, s); g.closePath(); g.fillStyle = on ? (pp ? "rgba(90,140,210,.3)" : "rgba(140,190,250,.34)") : "rgba(140,185,240,.1)"; g.fill();
      g.strokeStyle = edge; g.lineWidth = 1.4; g.setLineDash(on ? [] : [5, 5]); [[s[0], s[1]], [s[3], s[2]]].forEach(function (e) { poly(g, e); g.stroke(); }); g.setLineDash([]);
      if (on) [0.24, 0.5, 0.76].forEach(function (t) { poly(g, [on1(t, -8, 5), on1(t, 0, -5), on1(t, 8, 5)]); g.strokeStyle = pp ? "#2d5f9e" : "#dff0ff"; g.lineWidth = 2; g.stroke(); });
    });
  });
}
