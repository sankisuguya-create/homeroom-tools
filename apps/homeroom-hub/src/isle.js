/* ガラスの島：手で写すアプリは、盤とつながっていないので、盤の外の、盤と同じ高さの台に1つずつ乗せる。
   島から右端の小さなノードへ渡す橋が、手で写す仕事1つ。写してあれば矢印の入った橋、まだなら点線の空の橋 */
function bridge(l) { return NODES[l.a].isle && NODES[l.b].beside === l.a; }
function drawIsles(g) {
  var pp = pal.paper, edge = pp ? "#6f8fbb" : "rgba(225,238,255,.8)";
  Object.keys(NODES).filter(function (i) { return NODES[i].isle; }).sort(byDepth).forEach(function (i) {
    var m = NODES[i], a = AIR[i] || { dx: 0, dy: 0 }, r = m.w / 2 + m.rim, x = m.x + a.dx, y = m.y + a.dy, p = slab({ x0: x - r, x1: x + r, y0: y - r, y1: y + r }, 32, 0);
    wall(g, p, arr ? -20 : -14, 0, 1, function (q) { return pp ? "rgba(110,145,195," + (0.35 + 0.3 * q) + ")" : "rgba(150,190,235," + (0.16 + 0.3 * q) + ")"; });
    shape(g, p, 0); g.fillStyle = pp ? "rgba(150,180,220,.3)" : "rgba(140,185,240,.18)"; g.fill(); g.strokeStyle = edge; g.lineWidth = 1.4; g.stroke();
    Object.keys(NODES).forEach(function (j) {
      var n = NODES[j]; if (n.beside !== i) return;
      var on = has(j), x0 = n.x + n.w / 2 + 5, x1 = x - r, s = [[x0, y - 19], [x1, y - 19], [x1, y + 19], [x0, y + 19]].map(function (q) { return P(q[0], q[1], 1); });
      poly(g, s); g.closePath(); g.fillStyle = on ? (pp ? "rgba(90,140,210,.3)" : "rgba(140,190,250,.34)") : "rgba(140,185,240,.1)"; g.fill();
      g.strokeStyle = edge; g.lineWidth = 1.4; g.setLineDash(on ? [] : [5, 5]); [[s[0], s[1]], [s[3], s[2]]].forEach(function (e) { poly(g, e); g.stroke(); }); g.setLineDash([]);
      if (on) [0.24, 0.5, 0.76].forEach(function (t) { var c = x0 + (x1 - x0) * t; poly(g, [P(c + 5, y - 8, 1), P(c - 5, y, 1), P(c + 5, y + 8, 1)]); g.strokeStyle = pp ? "#2d5f9e" : "#dff0ff"; g.lineWidth = 2; g.stroke(); });
    });
  });
}
