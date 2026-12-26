/* 盤の裏：名簿の小さなノードから、名簿を受け取るアプリへの配線。表には引かない（CSS とは直接つながっていないため）。
   傾き cam.tilt が負の時、盤を裏から見ている。上下に返すので、左右は表と同じ */
var FEEDS = [],
  THICK = 14 /* 板の厚み */,
  FOOT = 24 /* 裏へ出ている、差し込み口の台の底 */;
function backside() {
  return cam.tilt < 0;
}
/* 名簿の届き方。[状態, 言葉] */
function feedSay(id) {
  var n = NODES[id],
    on = BOOT.roster && !BOOT.roster.old;
  if (!n.give) return !n.inner ? ["off", "登録したURLを開く"] : on ? ["done", "開くたびに同じ名簿"] : ["none", "名簿はまだ"];
  if (!n.sheet) return ["off", "シートが未登録"];
  return !on ? ["none", "名簿はまだ"] : n.ros ? ["wait", "まだ届いていない"] : ["done", "届いている"];
}
function rosSay() {
  var r = BOOT.roster;
  return !r ? "まだ貼っていません" : r.old ? "昨年度のままです。今年度の名簿を貼ってください" : r.grade + "年" + r.cls + "組 " + r.n + "人";
}
function measure(l) {
  var s = 0;
  l.p = bend(l.raw);
  l.len = [0];
  for (var j = 1; j < l.p.length; j++) {
    s += Math.hypot(l.p[j][0] - l.p[j - 1][0], l.p[j][1] - l.p[j - 1][1]);
    l.len.push(s);
  }
  l.L = s;
}
function feeds() {
  FEEDS = Object.keys(MODEL.feeds).map(function (i) {
    var f = MODEL.feeds[i];
    f.st = feedSay(f.b)[0];
    f.amp = f.st === "wait" ? 1 : 0;
    measure(f);
    return f;
  });
}
/* 裏の面に、アイコンを裏返らない向きで描く */
function flat(g, n, h, f) {
  var q = P(n.x, n.y, h),
    z = (k * Q * n.w) / 150;
  g.save();
  g.setTransform(tc * z, ts * ST * z, ts * z, -tc * ST * z, q[0] * Q, q[1] * Q);
  f();
  g.restore();
}
function drawUnder(g, bd) {
  var pp = pal.paper,
    face = pp ? "#cbd6e4" : "#0f2849",
    to = { ros: 1 };
  FEEDS.forEach(function (f) {
    to[f.b] = 1;
  });
  /* 板の向こうに立っているアプリは、縁からのぞく側面だけ */
  Object.keys(NODES).forEach(function (i) {
    if (off[i] || NODES[i].out || NODES[i].paste || hgt(i) <= 0) return;
    wall(g, round(NODES[i], NODES[i].w, NODES[i].w * 0.2), 0, hgt(i), 1, function (v) {
      return shade(hue(NODES[i]), 0.5 + 0.3 * v);
    });
  });
  wall(g, bd, -THICK, 0, 1, function () {
    return pal.edge;
  });
  shape(g, bd, -THICK);
  g.fillStyle = face;
  g.fill();
  /* 名簿を受け取らないアプリは、輪郭だけ */
  Object.keys(NODES).forEach(function (i) {
    if (to[i]) return;
    var n = NODES[i];
    g.globalAlpha = 0.34;
    shape(g, round(n, n.w, n.w * 0.2), -THICK);
    g.strokeStyle = pal.line;
    g.lineWidth = 1.2;
    g.stroke();
    g.globalAlpha = 0.22;
    flat(g, n, -THICK, function () {
      glyph(g, i, 0, 0, 72, pal.ink, 1.4);
    });
    g.globalAlpha = 1;
  });
  /* 幹は重なっているので、つながっている線を後から描いて上にする */
  var rank = { off: 0, none: 1, done: 2, wait: 3 };
  FEEDS.slice().sort(function (a, b) {
    return rank[a.st] - rank[b.st];
  }).forEach(function (f) {
    var a = f.p.map(function (p) {
      return P(p[0], p[1], -THICK - 2);
    });
    if (f.st === "wait" || f.st === "done") cable(g, a, f.st === "wait" ? "hot" : "cool", thick() * 1.25, 3 * k);
    else {
      g.save();
      g.globalAlpha = f.st === "off" ? 0.45 : 0.9;
      g.setLineDash([6, 7]);
      poly(g, a);
      g.strokeStyle = pal.line;
      g.lineWidth = 1.8;
      g.stroke();
      g.restore();
    }
  });
  Object.keys(to)
    .filter(function (i) {
      return NODES[i];
    })
    .sort(byDepth)
    .reverse()
    .forEach(function (i) {
      var n = NODES[i],
        p = round(n, n.w, n.w * 0.2),
        lit = n.paste ? BOOT.roster && !BOOT.roster.old : feedSay(i)[0] !== "off",
        c = n.paste && lit ? "#dcc692" : lit ? (pp ? "#f4f7fb" : "#24497a") : face;
      wall(g, p, -FOOT, -THICK, 1, function (v) {
        return shade(c, 0.5 + 0.25 * v);
      });
      shape(g, p, -FOOT);
      g.fillStyle = c;
      g.fill();
      g.strokeStyle = pal.line;
      g.lineWidth = 1.3;
      if (!lit) g.setLineDash([5, 5]);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = lit ? 1 : 0.45;
      flat(g, n, -FOOT, function () {
        glyph(g, i, 0, 0, 92, n.paste && lit ? "#071426" : pal.ink, 1.5);
      });
      g.globalAlpha = 1;
    });
  if (moving) return;
  Object.keys(to).forEach(function (i) {
    if (NODES[i]) under2(g, i, name(i), i === "ros" ? rosSay().replace(/。.*/, "") : feedSay(i)[1]);
  });
}
/* 裏の名札：名前と、名簿の届き方の2行。台のすぐ下に置く */
function under2(g, i, a, b) {
  var n = NODES[i],
    y = Math.max.apply(
      0,
      round(n, n.w, n.w * 0.2).map(function (q) {
        return P(q[0], q[1], -FOOT)[1];
      }),
    ),
    x = P(n.x, n.y, -FOOT)[0],
    w,
    one = narrow() /* 狭い画面では名前だけ。届き方は線の形で分かる */,
    h = one ? 24 : 40;
  g.font = "700 14px " + FONT;
  w = g.measureText(a).width;
  g.font = "400 13px " + FONT;
  w = (one ? w : Math.max(w, g.measureText(b).width)) + 18;
  x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, x));
  y = Math.min(H - h - 4, y - 10);
  g.beginPath();
  g.roundRect(x - w / 2, y, w, h, 8);
  g.fillStyle = pal.card;
  g.fill();
  g.strokeStyle = i !== "ros" && feedSay(i)[0] === "wait" ? pal.hot : pal.line;
  g.lineWidth = 1;
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = pal.ink;
  g.font = "700 14px " + FONT;
  g.fillText(a, x, y + 12);
  if (one) return;
  g.fillStyle = pal.sub;
  g.font = "400 13px " + FONT;
  g.fillText(b, x, y + 29);
}
/* 裏で押した所にある、名簿の配線の相手 */
function underAt(X, Y) {
  var a = (X - cam.sx) / k,
    b = ((Y - cam.sy) / k - FOOT * CT) / ST,
    x = a * C + b * SN + cam.x,
    y = -a * SN + b * C + cam.y;
  return (
    ["ros"]
      .concat(
        FEEDS.map(function (f) {
          return f.b;
        }),
      )
      .filter(function (i) {
        var n = NODES[i],
          r = n && Math.max(n.w / 2, 22 / k);
        return n && Math.abs(x - n.x) <= r && Math.abs(y - n.y) <= r;
      })[0] || ""
  );
}
function flipSay() {
  $("flip").hidden = !!(sel || arr);
  $("flip").textContent = view.tilt < 0 ? "表を見る" : "裏を見る";
}
/* 真横（板が線になって読めない傾き）では止めず、近い方の面へ起こす */
function settle() {
  if (Math.abs(view.tilt) < 28) {
    view.tilt = view.tilt < 0 ? -28 : 28;
    fly();
  }
  flipSay();
}
