/* 図の動き：視点・主役の画面・線の並び・さわった所の判定 */
function lights() {
  [].forEach.call($("lights").children, function (e) {
    e.getAnimations().forEach(function (a) {
      a.cancel();
    });
  });
  $("lights").textContent = "";
  if (moving || leaving || arr) return;
  if (!sel)
    flowing().forEach(function (i) {
      var l = LINKS[i];
      light(
        function (u) {
          var p = at(l, u * l.L);
          return P(p[0], p[1], 2);
        },
        l,
        function (u) {
          return l.vis[Math.round((u * l.L) / 4)] !== false;
        },
        thick() * (l.feed ? 0.9 : 1.5),
      );
    });
  else
    wires.forEach(function (w) {
      var l = LINKS[w.id];
      if (l.st !== "fail" && !thin(l))
        light(
          wirePt(w),
          l,
          function (u) {
            return w.vis[Math.round((w.out ? u : 1 - u) * 48)];
          },
          10.5,
        );
    });
}
/* 15秒さわらなければ光を止める（尾の形で向きは読める） */
function awake() {
  clearTimeout(napT);
  napT = setTimeout(function () {
    asleep = true;
    hush();
  }, 15000);
  if (asleep) {
    asleep = false;
    hush();
  }
}
function hush() {
  [].forEach.call($("lights").children, function (e) {
    if (!e._d) return;
    e.getAnimations().forEach(function (a) {
      if (asleep) {
        a.pause();
        a.currentTime = (e._d * 2.3 - e._lag) % e._d;
      } else if (!calm) a.play();
    });
  });
}
["pointermove", "pointerdown", "keydown"].forEach(function (v) {
  addEventListener(v, awake, { passive: true });
});
/* 箱の陰に入る所を、止まっている時に一度だけ調べる */
function hidden(l) {
  var o = [],
    ids = Object.keys(NODES).filter(function (i) {
      return !off[i] && hgt(i) > 2;
    });
  for (var s = 0; s <= l.L; s += 4) {
    var p = at(l, s),
      q = P(p[0], p[1], 2),
      hit = ids.some(function (i) {
        var n = NODES[i];
        for (var h = hgt(i); h > 2; h -= 2) {
          var a = (q[0] - cam.sx) / k,
            b = ((q[1] - cam.sy) / k + h * CT) / ST,
            x = a * C + b * SN + cam.x,
            y = -a * SN + b * C + cam.y;
          if (Math.abs(x - n.x) < n.w / 2 && Math.abs(y - n.y) < n.w / 2) return true;
        }
        return false;
      });
    o.push(!hit);
  }
  l.vis = o;
}
function trace(l, s0, s1) {
  var a = [],
    n = Math.max(2, Math.ceil((s1 - s0) / 7));
  for (var i = 0; i <= n; i++) {
    var p = at(l, s0 + ((s1 - s0) * i) / n);
    a.push(P(p[0], p[1], 2));
  }
  return a;
}
function thick() {
  return Math.max(2.6, Math.min(8 * Math.max(1, view.z || 1), k * 6.2));
}
/* 差し込み口：箱の側面から孔をまたいで床へ出る、小さな金具 */
/* 同じアプリの2画面は、2本の細い線で結ぶ。道は layout.js が決める */
function bonds() {
  return (MODEL && MODEL.ties) || [];
}
/* 直角の道を、横へ o だけずらした道 */
function beside(raw, o) {
  function way(i) {
    var a = raw[i],
      b = raw[i + 1],
      d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(-(b[1] - a[1]) / d) * o, ((b[0] - a[0]) / d) * o];
  }
  return raw.map(function (p, i) {
    var u = i ? way(i - 1) : [0, 0],
      v = i < raw.length - 1 ? way(i) : [0, 0];
    return [p[0] + u[0] + v[0], p[1] + u[1] + v[1]];
  });
}
var JOINT = {};
function joints() {
  JOINT = {};
  Object.keys(LINKS).forEach(function (i) {
    var l = LINKS[i];
    if (l.quiet || bridge(l)) return;
    [
      [l.a, l.raw[0], l.raw[1]],
      [l.b, l.raw[l.raw.length - 1], l.raw[l.raw.length - 2]],
    ].forEach(function (e) {
      var d = Math.hypot(e[2][0] - e[1][0], e[2][1] - e[1][1]);
      (JOINT[e[0]] = JOINT[e[0]] || []).push({ l: i, x: e[1][0], y: e[1][1], u: (e[2][0] - e[1][0]) / d, v: (e[2][1] - e[1][1]) / d });
    });
  });
  bonds().forEach(function (b) {
    [-7, 7].forEach(function (o) {
      var r = beside(b.raw, o),
        z = r.length - 1;
      [
        [b.a, r[0], r[1]],
        [b.b, r[z], r[z - 1]],
      ].forEach(function (e) {
        var d = Math.hypot(e[2][0] - e[1][0], e[2][1] - e[1][1]);
        (JOINT[e[0]] = JOINT[e[0]] || []).push({ bond: 1, x: e[1][0], y: e[1][1], u: (e[2][0] - e[1][0]) / d, v: (e[2][1] - e[1][1]) / d });
      });
    });
  });
}
function socket(g, x, y, u, v, mid, rv, rh) {
  poly(
    g,
    [
      [-rv, -rh],
      [rv, -rh],
      [rv, rh],
      [-rv, rh],
    ].map(function (q) {
      return P(x - v * q[0], y + u * q[0], mid + q[1]);
    }),
  );
  g.closePath();
  g.fillStyle = "rgba(4,10,22,.5)";
  g.fill();
}
function plug(g, id, front) {
  var top = hgt(id);
  (JOINT[id] || []).forEach(function (j) {
    var f = j.u * SN + j.v * C;
    if ((f > 0.03 && CT > 0.05) !== front) return;
    var l = j.l && LINKS[j.l];
    if (l && thin(l)) return;
    var tone = !l ? "cool" : broken(l) ? "bad" : l.amp > 0.02 ? "hot" : "cool",
      w = thick() * (j.bond ? 0.8 : tone === "hot" && l.feed ? 0.6 : 1),
      x = j.x - j.u * 9,
      y = j.y - j.v * 9;
    if (front && top > 2) socket(g, x, y, j.u, j.v, Math.min(1, top - 2), j.bond ? 4 : tone === "hot" ? 7 : 5, Math.min(4, Math.max(2, top - 1)));
    cable(g, [P(x, y, 2), P(j.x + j.u * 2, j.y + j.v * 2, 2)], tone, w, front ? 1 : 3 * k);
  });
}
function lineOn(g, l, time) {
  var d = dead(l),
    al = g.globalAlpha,
    hot = l.amp > 0.02,
    w = thick() * (hot && l.pack ? 0.6 : 1); /* 束の中では、隣の線にかぶらない太さ */
  if (thin(l)) {
    g.globalAlpha = al * (d ? 0.45 : 1);
    g.setLineDash([6, 7]);
    poly(g, trace(l, 0, l.L, time));
    g.strokeStyle = pal.line;
    g.lineWidth = 1.8;
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = al;
    return;
  }
  if (broken(l)) {
    var bend = l.gap + l.curl * CURL[CURL.length - 1][0];
    cable(g, trace(l, 0, l.cut - bend).concat(torn(l, -1)), "bad", w, 3 * k);
    cable(g, torn(l, 1).reverse().concat(trace(l, l.cut + bend, l.L)), "bad", w, 3 * k);
    if (l.lead) {
      var r = stand(l);
      if (l.st === "fail") cross(g, r.mid);
      else bang(g, r, [r.x, P(l.mark[0], l.mark[1], 0)[1]]);
    }
  } else cable(g, trace(l, 0, l.L, time), hot ? "hot" : "cool", w, 3 * k);
  g.globalAlpha = al;
}
/* ちぎれた端：床から、丸く上へ反る。[進んだ長さ, 上がった高さ]（反りの半径を1とする） */
var CURL = [0, 15, 30, 45, 60, 75].map(function (d) {
  return [Math.sin(d * RAD), 1 - Math.cos(d * RAD)];
});
function torn(l, side) {
  var far = l.gap + l.curl * CURL[CURL.length - 1][0];
  return CURL.slice(1).map(function (c) {
    var p = at(l, l.cut + side * (far - l.curl * c[0]));
    return P(p[0], p[1], 2 + l.curl * c[1]);
  });
}
/* 切れ目の印：盤に垂直に立つ、細い「!」。切れ目の少し上に浮かせ、真下に影を落とす。
   foot＝真下の床、x・y(h)＝画面の位置。真上から見る時は、つぶれて点にならないよう、手前へ起こす */
function stand(l) {
  var m = P(l.mark[0], l.mark[1], 2),
    n = P(l.next[0], l.next[1], 2),
    s = Math.max(k, 0.62) /* 小さい画面でも読める大きさ */,
    lift = 30;
  /* 画面で縦に走る所では、反った端に重なるので、脇に立てる */
  if (Math.abs(n[1] - m[1]) > Math.abs(n[0] - m[0])) {
    lift = 8;
    m[0] -= l.wide * k + 18;
  }
  return rod(m[0], m[1] - lift * k * Math.max(CT, 0.35), s, Math.max(CT, 0.7));
}
/* x・底の高さ・大きさ・立ち方から、棒の寸法を出す */
function rod(x, y, s, up) {
  return { x: x, y: y, s: s, up: up, mid: [x, y - 28 * s * up] };
}
function bang(g, r, foot) {
  var v = function (h) {
      return r.y - h * r.s * r.up;
    },
    w = 3.4 * r.s,
    G = g.createLinearGradient(r.x - w, 0, r.x + w, 0),
    arc = function (h, a, from) {
      for (var i = 0; i <= 10; i++) {
        var t = from + (Math.PI * i) / 10;
        g.lineTo(r.x + Math.cos(t) * a * r.s, v(h + Math.sin(t) * a));
      }
    };
  g.save();
  if (foot) {
    g.beginPath();
    g.ellipse(foot[0], foot[1], 8 * r.s, 8 * r.s * ST, 0, 0, 7);
    g.fillStyle = pal.paper ? "rgba(40,60,90,.28)" : "rgba(3,10,24,.45)";
    g.fill();
  }
  (pal.paper ? ["#6b4303", "#c98a18", "#a86c06", "#5c3902"] : ["#e0a02a", "#ffe08a", "#ffd257", "#c98a18"]).forEach(function (c, i) {
    G.addColorStop(i / 3, c);
  });
  g.fillStyle = G;
  g.beginPath();
  arc(3.4, 3.4, 0);
  arc(3.4, 3.4, Math.PI);
  g.fill();
  g.beginPath();
  arc(53.4, 3.4, 0);
  arc(15.2, 2.4, Math.PI);
  g.closePath();
  g.fill();
  g.restore();
}
/* 印の真ん中（画面の位置） */
function seamAt(l) {
  return stand(l).mid;
}
function cross(g, q) {
  g.strokeStyle = pal.cut;
  g.lineWidth = 3;
  poly(g, [
    [q[0] - 7, q[1] - 7],
    [q[0] + 7, q[1] + 7],
  ]);
  g.stroke();
  poly(g, [
    [q[0] + 7, q[1] - 7],
    [q[0] - 7, q[1] + 7],
  ]);
  g.stroke();
}
function byDepth(a, b) {
  a = NODES[a];
  b = NODES[b];
  return a.x * SN + a.y * C - b.x * SN - b.y * C;
}
var moving = false;
/* 床にじかに置く道具 */
function floorTools(g, ids) {
  ids.forEach(function (i) {
    var n = NODES[i]; if (!n.floor || AIR[i] || (i === sel && cam.f > 0.01 && !off[i])) return;
    onLow(i, function () {
      if (off[i]) hole(g, i);
      else if (!moving) { shape(g, round(n, n.w, n.w * 0.2).map(function (q) { return [q[0] + 8, q[1] + 8]; }), 0); g.fillStyle = pal.paper ? "rgba(40,60,90,.2)" : "rgba(0,6,18,.45)"; g.fill(); }
      block(g, i, 0);
    });
  });
}
function drawBack(time) {
  setCam();
  var ids = Object.keys(NODES).sort(byDepth),
    g = gb;
  [gb].forEach(function (c) {
    c.setTransform(Q, 0, 0, Q, 0, 0);
    c.clearRect(0, 0, W, H);
    c.globalAlpha = 1;
    c.lineJoin = c.lineCap = "round";
  });
  var X0 = BOARD.x0,
    X1 = BOARD.x1,
    Y0 = BOARD.y0,
    Y1 = BOARD.y1,
    nx = Math.round((X1 - X0) / 44.4),
    ny = Math.round((Y1 - Y0) / 43.4),
    A0,
    A1,
    bd = [];
  [
    [1, 1, 0],
    [-1, 1, 90],
    [-1, -1, 180],
    [1, -1, 270],
  ].forEach(function (c) {
    for (var j = 0; j <= 6; j++) {
      var t = (c[2] + j * 15) * RAD;
      bd.push([(c[0] > 0 ? X1 - 40 : X0 + 40) + Math.cos(t) * 40, (c[1] > 0 ? Y1 - 40 : Y0 + 40) + Math.sin(t) * 40]);
    }
  });
  /* 床の影 → 厚い側面（面の向きで明るさを変える） → 上の面 → 手前の角の光。厚みが見えないと、はまっている駒まで薄く見える */
  ground(g);
  if (!moving) { shape(g, bd.map(function (p) { return [p[0] + 14, p[1] + 14]; }), -THICK); g.fillStyle = pal.paper ? "rgba(40,60,90,.2)" : "rgba(0,6,18,.45)"; g.fill(); }
  var ahead = !arr && dockFront();
  if (!arr && !ahead) drawDock(g);
  if (SN <= 0) floorTools(g, ids); /* 盤の右の外。盤の右の側面が見えない向きでは、盤の向こう */
  slabSide(g, bd);
  shape(g, bd, 0);
  g.fillStyle = pal.board;
  g.fill();
  rim(g, bd);
  g.save();
  g.globalAlpha = 0.16;
  g.strokeStyle = pal.line;
  g.lineWidth = 1;
  g.beginPath();
  for (var i = 1; i < nx; i++) {
    var gx = X0 + (i * (X1 - X0)) / nx;
    A0 = P(gx, Y0);
    A1 = P(gx, Y1);
    g.moveTo(A0[0], A0[1]);
    g.lineTo(A1[0], A1[1]);
  }
  for (i = 1; i < ny; i++) {
    var gy = Y0 + (i * (Y1 - Y0)) / ny;
    A0 = P(X0, gy);
    A1 = P(X1, gy);
    g.moveTo(A0[0], A0[1]);
    g.lineTo(A1[0], A1[1]);
  }
  g.stroke();
  g.restore();
  if (SN > 0) floorTools(g, ids);
  if (ahead) drawDock(g);
  drawIsles(g);
  bonds().forEach(function (b) {
    if (off[b.a] || off[b.b]) return;
    [-7, 7].forEach(function (o) {
      cable(
        g,
        bend(beside(b.raw, o)).map(function (p) {
          return P(p[0], p[1], 2);
        }),
        "cool",
        thick() * 0.8,
        3 * k,
      );
    });
  });
  /* 名簿の線は幹が重なるので、太い線・光る線を後から描いて上にする */
  function rank(i) {
    return thin(LINKS[i]) ? 0 : LINKS[i].amp > 0.02 ? 2 : broken(LINKS[i]) ? 3 : 1;
  }
  Object.keys(LINKS)
    .filter(function (i) {
      return !LINKS[i].quiet && !bridge(LINKS[i]);
    })
    .sort(function (a, b) {
      return rank(a) - rank(b);
    })
    .forEach(function (i) {
      lineOn(g, LINKS[i], time);
    });
  BANDS.forEach(function (b) {
    if (Object.keys(LINKS).some(function (i) { return LINKS[i].mark && Math.hypot(LINKS[i].mark[0] - b[2][0], LINKS[i].mark[1] - b[2][1]) < 62; })) return;
    poly(g, [P(b[0][0], b[0][1], 3), P(b[1][0], b[1][1], 3)]);
    g.strokeStyle = pal.band;
    g.lineWidth = Math.max(2, thick() * 0.62);
    g.stroke();
  });
  ids = ids.filter(function (i) {
    var q = P(NODES[i].x, NODES[i].y, 0),
      m = NODES[i].w * k;
    return q[0] > -m && q[0] < W + m && q[1] > -m && q[1] < H + m;
  });
  if (arr) (arr.pits || []).forEach(function (s) {
    pit(g, s);
  });
  ids.forEach(function (i) {
    if (!NODES[i].floor && (!NODES[i].isle || off[i])) hole(g, i); /* 島では、台の上にじかに乗る */
  });
  ids.forEach(function (i) {
    if (NODES[i].floor || (i === sel && cam.f > 0.01 && !off[i]) || AIR[i]) return;
    if (!off[i]) plug(g, i, false);
    block(g, i, 0);
    if (!off[i]) plug(g, i, true);
  });
  drawAir(g);
  g.globalAlpha = 1;
  if (tags === "1" && !arr && !sel && !moving)
    ids.forEach(function (i) {
      if (!NODES[i].paste && !NODES[i].floor) tag(g, i); /* 小さなノードは、面に名前がある */
    });
  if (!moving) {
    Object.keys(LINKS).forEach(function (i) {
      if (!LINKS[i].quiet && !bridge(LINKS[i]) && LINKS[i].amp > 0) hidden(LINKS[i]); /* 光の粒が通る線だけ */
    });
    if (sel && mode === "near" && !leaving) soften();
  }
}
var tiny = [document.createElement("canvas"), document.createElement("canvas")];
/* ぼかし：半分ずつ縮めて、広げるだけ。ぼかしの計算をしないので軽い */
function soften() {
  var from = B,
    c;
  [4 * Q, 7 * Q].forEach(function (d, i) {
    var t = tiny[i];
    t.width = Math.ceil(B.width / d);
    t.height = Math.ceil(B.height / d);
    c = t.getContext("2d");
    c.imageSmoothingQuality = "medium";
    c.drawImage(from, 0, 0, t.width, t.height);
    from = t;
  });
  gb.setTransform(1, 0, 0, 1, 0, 0);
  gb.globalAlpha = 1;
  gb.clearRect(0, 0, B.width, B.height);
  gb.imageSmoothingQuality = "high";
  gb.drawImage(from, 0, 0, B.width, B.height);
}
function related(l) {
  return l.a === sel || l.b === sel;
}
function flowing() {
  return Object.keys(LINKS).filter(function (i) {
    var l = LINKS[i];
    return !dead(l) && l.how !== "hand" && l.st !== "fail" && (sel ? related(l) : l.amp > 0 && !l.quiet);
  });
}
function clean(c) {
  c.setTransform(Q, 0, 0, Q, 0, 0);
  c.clearRect(0, 0, W, H);
  c.globalAlpha = 1;
  c.lineJoin = c.lineCap = "round";
}
function mini(g, i, x, y, m) {
  var o = cam,
    n = NODES[i];
  cam = { yaw: o.yaw, tilt: o.tilt, x: n.x, y: n.y, sx: x, sy: y, k: m / n.w };
  setCam();
  hole(g, i);
  block(g, i, 0, true);
  cam = o;
  setCam();
}
function drawHub() { onLow(sel || hover, hubNow); }
function hubNow() {
  clean(gu);
  if (sel && cam.f > 0.01) {
    if (off[sel] || NODES[sel].out) {
      shape(gu, round(NODES[sel], NODES[sel].w + 18, NODES[sel].w * 0.22), 0);
      gu.fillStyle = pal.board;
      gu.fill();
      if (!NODES[sel].out) hole(gu, sel);
      else hole(gu, sel);
    }
    var ok = tw >= 1 && !leaving;
    if (ok) drawSide(gu, false);
    block(gu, sel, (hubLift() || 0) * cam.f);
    if (ok) drawSide(gu, true);
    if (ok) drawAims(gu);
    if (ok && spread(sel)) sheets(gu, sel, topH(sel) - (2 * gapL(sel) * rise * NODES[sel].w) / 150);
  }
  if (sel && hot && hot.n === sel && hot.c !== "face" && tw >= 1 && !leaving) hint(gu, SAY[hot.c](sel));
  if (seam && !sel && LINKS[seam] && broken(LINKS[seam])) {
    var s = seamAt(LINKS[seam]),
      say = mend(LINKS[seam]);
    gu.beginPath();
    gu.arc(s[0], s[1], 24, 0, 7);
    gu.strokeStyle = pal.ink;
    gu.lineWidth = 2.5;
    gu.stroke();
    label(gu, LINKS[seam].what + "：" + stat(LINKS[seam]) + (say ? "。押すと、" + say : ""), s[0], s[1] > 64 ? s[1] - 58 : s[1] + 32);
  }
  if (hover && hover !== sel && !sel) {
    var n = NODES[hover],
      c = hot && hot.n === hover && hot.c !== "face" ? hot.c : null;
    if (spread(hover)) sheets(gu, hover, hgt(hover));
    else {
      if (c)
        plane(gu, hover, topH(hover), function (t) {
          var y = shown(hover) === "icon" ? 34 : 30;
          controls(gu, hover, t, slots(hover, false), y, y === 34 ? 28 : 32);
        });
      else {
        shape(gu, round(n, n.w, n.w * 0.2), off[hover] ? 0 : hgt(hover));
        gu.fillStyle = "rgba(255,255,255,.14)";
        gu.fill();
      }
    }
    if (kb) {
      shape(gu, round(n, n.w, n.w * 0.2), off[hover] ? 0 : hgt(hover));
      gu.strokeStyle = pal.ink;
      gu.lineWidth = 3;
      gu.stroke();
    }
    if (!n.floor || off[hover]) tag(gu, hover, c ? SAY[c](hover) : off[hover] ? "未接続" : why(hover).replace(/（.*）/, ""));
  }
}
function label(g, t, x, y) {
  g.font = "600 14px " + FONT;
  var w = g.measureText(t).width + 20;
  x = Math.max(w / 2 + 6, Math.min(W - w / 2 - 6, x));
  g.beginPath();
  g.roundRect(x - w / 2, y, w, 26, 8);
  g.fillStyle = pal.card;
  g.fill();
  g.strokeStyle = pal.line;
  g.lineWidth = 1;
  g.stroke();
  g.fillStyle = pal.ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(t, x, y + 14);
}
function hint(g, t) {
  var n = NODES[sel],
    y =
      Math.min.apply(
        0,
        round(n, n.w, n.w * 0.2).map(function (q) {
          return P(q[0], q[1], topH(sel))[1];
        }),
      ) - 34,
    x = P(n.x, n.y, 0)[0];
  label(g, t, x, Math.max(4, y));
}
/* 主役と選択肢をつなぐ弦（画面の座標） */
function wirePt(w, raw) {
  var a = w.path,
    L = w.len,
    T = L[L.length - 1];
  return function (t) {
    if (!raw && !w.out) t = 1 - t;
    var q = t * T,
      j = 1;
    while (j < L.length - 1 && q > L[j]) j++;
    var e = (q - L[j - 1]) / (L[j] - L[j - 1] || 1);
    return [a[j - 1][0] + (a[j][0] - a[j - 1][0]) * e, a[j - 1][1] + (a[j][1] - a[j - 1][1]) * e];
  };
}
function setPath(w, a) {
  var n = 0;
  w.path = a;
  w.len = a.map(function (p, i) {
    return i ? (n += Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1])) : 0;
  });
}
function inMini(i, x, y, m, f) {
  var o = cam,
    n = NODES[i];
  cam = { yaw: o.yaw, tilt: o.tilt, x: n.x, y: n.y, sx: x, sy: y, k: m / n.w };
  setCam();
  var v = f(n);
  cam = o;
  setCam();
  return v;
}
function covers(n, h0, h1, p) {
  for (var h = h0; h <= h1 + 0.1; h += Math.max(1, (h1 - h0) / 6)) {
    var a = (p[0] - cam.sx) / k,
      b = ((p[1] - cam.sy) / k + h * CT) / ST;
    if (Math.abs(a * C + b * SN + cam.x - n.x) < n.w / 2 && Math.abs(-a * SN + b * C + cam.y - n.y) < n.w / 2) return true;
  }
  return false;
}
function hubLift() {
  var n = NODES[sel];
  return n.out || off[sel] ? null : mode === "plan" ? 6 : 20;
}
function part(w, a, b) {
  var pt = wirePt(w, true),
    T = w.len[w.len.length - 1],
    n = Math.max(2, Math.ceil(((b - a) * T) / 5)),
    o = [];
  for (var i = 0; i <= n; i++) o.push(pt(a + ((b - a) * i) / n));
  return o;
}
function toneOf(w) {
  var l = LINKS[w.id];
  return thin(l) ? 0 : broken(l) ? 1 : l.amp > 0.02 ? 3 : 2;
}
function drawWire(g, w) {
  var l = LINKS[w.id],
    v = toneOf(w),
    f = w.fork;
  if (!v) {
    g.setLineDash([6, 7]);
    poly(g, part(w, f, 1));
    g.strokeStyle = pal.line;
    g.lineWidth = 2;
    g.stroke();
    g.setLineDash([]);
  } else if (v === 1) {
    var o = w.own || 0,
      c0 = o + (1 - o) * (mode === "plan" ? (o ? 0.1 : 0.24) : 0.5),
      T = w.len[w.len.length - 1],
      R = Math.min(26, T * 0.2),
      e = (10 + R * CURL[CURL.length - 1][0]) / T,
      pt = wirePt(w, true),
      tip = function (s) {
        return CURL.slice(1).map(function (c) {
          var p = pt(c0 + s * (e - (R * c[0]) / T));
          return [p[0], p[1] - R * c[1]];
        });
      };
    if (o) cable(g, part(w, f, o), "cool", 7, 4);
    cable(g, part(w, o, c0 - e).concat(tip(-1)), "bad", 7, 4);
    cable(g, tip(1).reverse().concat(part(w, c0 + e, 1)), "bad", 7, 4);
    var m = pt(c0);
    if (l.st === "fail") cross(g, [m[0], m[1] - R - 5]);
    else bang(g, rod(m[0], m[1] - R - 2, 0.8, 0.8));
  } else cable(g, part(w, f, 1), v === 3 ? "hot" : "cool", 7, 4);
}
/* 差し込み口。幹は1本なので、主役の側は1つだけ */
function mouths(g, q) {
  var hot = Math.max.apply(0, q.map(toneOf)),
    face = function (n, sg, v, mid, half, r) {
      var u = (sg * n.w) / 2,
        c = function (dv, dh) {
          return local(n, u, v + dv, mid + dh);
        },
        rv = r / k,
        rh = Math.min(half, (r * 0.8) / k);
      poly(g, [c(-rv, -rh), c(rv, -rh), c(rv, rh), c(-rv, rh)]);
      g.closePath();
      g.fillStyle = "rgba(4,10,22,.5)";
      g.fill();
    },
    w = q[0];
  if (w.va && hot) face(NODES[sel], w.sg, 0, w.ha, w.half, hot === 3 ? 8 : 6);
  q.forEach(function (w) {
    var v = toneOf(w);
    if (w.vb && v)
      inMini(w.o, w.mx, w.my, w.m, function (n) {
        face(n, -w.sg, 0, w.hb, Math.max(1.5, w.hb - 1), v === 3 ? 8 : 6);
      });
  });
}
function bundle(g, q) {
  mouths(g, q);
  q.slice()
    .sort(function (a, b) {
      return toneOf(a) - toneOf(b);
    })
    .forEach(function (w) {
      drawWire(g, w);
    });
  if (q.length > 1) {
    var top = q.slice().sort(function (a, b) {
        return toneOf(b) - toneOf(a);
      })[0],
      v = toneOf(top);
    if (!v) {
      g.setLineDash([6, 7]);
      poly(g, part(top, 0, top.fork));
      g.strokeStyle = pal.line;
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
    } else cable(g, part(top, 0, top.fork + 2 / top.len[top.len.length - 1]), v === 3 ? "hot" : "cool", 7, 4);
  }
}
/* 主役の側の付け根に、向きの矢印を1つずつ：受け取る線は主役へ、送る線は外へ。線に重ねず、すぐ上に添える（縦の線は外の横） */
function aims() {
  return [false, true].map(function (o) {
    var w = wires.filter(function (w) {
      return w.out === o;
    })[0];
    if (!w) return null;
    var pt = wirePt(w, true),
      p = pt(0),
      q = pt(Math.min(1, 10 / w.len[w.len.length - 1])),
      n = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1,
      x = (q[0] - p[0]) / n,
      y = (q[1] - p[1]) / n,
      up = Math.abs(y) > Math.abs(x) ? (o ? 1 : -1) * (y > 0 ? -1 : 1) : x > 0 ? -1 : 1, /* 線のどちら側に添えるか */
      c = function (d, h) {
        return [p[0] + x * d - y * h * up, p[1] + y * d + x * h * up];
      },
      a = 13,
      b = 27,
      e = o ? b : a,
      s = o ? -5 : 5,
      h = 11;
    return { out: o, body: [c(o ? a : b, h), c(e, h)], tip: [c(e + s, h - 4.5), c(e, h), c(e + s, h + 4.5)] };
  }).filter(Boolean);
}
function drawAims(g) {
  g.strokeStyle = pal.sub;
  g.lineWidth = 2;
  aims().forEach(function (a) {
    poly(g, a.body);
    g.stroke();
    poly(g, a.tip);
    g.stroke();
  });
}
/* 奥を向いた面につながる線は先に、手前を向いた面の線は後に描く */
function drawSide(g, front) {
  ["in", "out"].forEach(function (d) {
    var q = wires.filter(function (w) {
        return w.out === (d === "out") && !!w.va === front;
      }),
      mi = function () {
        q.forEach(function (w) {
          mini(g, w.o, w.mx, w.my, w.m);
        });
      };
    if (!q.length) return;
    if (q[0].vb) {
      mi();
      bundle(g, q);
    } else {
      bundle(g, q);
      mi();
    }
  });
}
function tick(t) {
  var dt = Math.min(0.1, last ? (t - last) / 1000 : 0.016);
  last = t;
  raf = 0;
  if (tw < 1) {
    tw = Math.min(1, tw + dt / 0.42);
    var e = 1 - Math.pow(1 - tw, 3);
    for (var i in goal) cam[i] = from[i] + (goal[i] - from[i]) * e;
    if (tw >= 1) {
      for (i in goal) cam[i] = goal[i];
      setCam();
      if (sel && !leaving) lift();
      if (leaving) {
        leaving = false;
        sel = null;
        render();
      } else if (sel) {
        $("stage").classList.add("still");
        place();
      } else if (arr) grid();
    }
  }
  var flying = airStep(t);
  moving = tw < 1 || !!(drag && drag.on) || !!pinch || zoomT !== 0;
  res(moving ? Math.max(0.6, full * 0.6) : full);
  drawBack(t);
  var need = !!sel || !!hover || !!seam;
  if (need || hubOn) drawHub();
  if (need !== hubOn) {
    hubOn = need;
    U.style.display = need ? "" : "none";
  }
  if (!moving || $("lights").firstChild) lights();
  if (tw < 1 || flying) raf = requestAnimationFrame(tick);
  else {
    cancelAnimationFrame(raf);
    raf = 0;
  }
}
var hubOn = true;
/* 触れた所が変わった時は、上の1枚だけ描く（図は描き直さない） */
function hubOnly() {
  if (raf || tw < 1) {
    go();
    return;
  }
  var need = !!sel || !!hover || !!seam;
  if (need || hubOn) drawHub();
  hubOn = need;
  U.style.display = need ? "" : "none";
}
var leaving = false,
  hover = null,
  seam = null; /* 指している、途切れた線 */
function go() {
  if (!raf) {
    last = 0;
    raf = requestAnimationFrame(tick);
  }
}
function rel(i, side) {
  return Object.keys(LINKS).filter(function (j) {
    var l = LINKS[j];
    return (side === "in" ? l.b : l.a) === i;
  });
}
function verb(j) {
  var l = LINKS[j];
  return l.b === sel ? name(l.a) + "から受け取る" : name(l.b) + "へ送る";
}
function cls(l) {
  return dead(l) || l.how === "hand" || l.st === "none" ? "" : l.st === "done" ? (l.did ? "did" : "") : l.st;
}
function stat(l) {
  return off[l.a] || off[l.b]
    ? "未接続"
    : l.feed
      ? feedSay(l)
    : l.seat
      ? seatSay(l)
    : l.pull
      ? (l.st === "done" ? "つながっている" : "まだつないでいません")
    : l.a === "abs" && l.st === "done"
      ? (unseen() ? "まだ確かめていません" : DAY.abs && DAY.abs.length ? DAY.abs.length + "人" : "なし")
    : l.a === "tt" && l.st === "done"
      ? "届いている"
    : l.how === "plan"
      ? "まだ作っていません"
      : l.how === "hand"
        ? "手で貼る"
        : l.st === "fail"
          ? "止まっています"
          : l.st === "wait"
            ? "まだ届いていません"
            : l.st === "none"
              ? "記録がありません"
              : l.did
                ? "届きました"
                : "変わりなし";
}
function cargo(l) {
  var st = dead(l) ? "plug" : l.how === "hand" ? "paste" : l.st === "fail" ? "bang" : l.did && l.st === "done" ? "check" : "",
    i = l.icons.filter(function (x) {
      return ICON[x] && x !== st;
    });
  return '<span class="cargo">' + i.map(ic).join("") + (st ? ic(st) : "") + "</span>";
}
function line(t) {
  return t ? '<p class="sub">' + esc(t) + "</p>" : "";
}
function note(j) {
  var l = LINKS[j],
    n = $("note");
  if (!n) return;
  if (!l) {
    n.innerHTML = "";
    return;
  }
  var o = l.a === "ros" && l.how === "hand" ? NODES.ros.beside || l.a : l.a === sel ? l.b : l.a, /* 名簿からの手で貼る物は、出どころ（CSS）を開く */
    lost = [l.a, l.b].filter(function (i) {
      return off[i];
    })[0];
  /* 真上の見方では、絵だけの札の代わりに、何がどこへ行くかをここに書く。わけとボタンは、どちらの見方でも同じ */
  var head = mode === "plan" ? "<p><b>" + esc(name(l.a) + " → " + name(l.b) + "　" + l.what) + "</b></p>" : "";
  var pull = l.how === "auto" && !l.seat && NODES[l.b].pull && !lost,
    b = lost
      ? '<button class="main" data-edit="' + lost + '">' + esc(name(lost)) + "のURLを登録する</button>"
      : pull && (l.st === "wait" || l.st === "fail")
        ? '<button class="main" data-pull="' + j + '">' + esc(name(l.b)) + "の取り込み画面を開く</button>"
        : (l.feed && NODES[l.b].give && !NODES[l.b].sheet) || (l.seat && !(NODES[l.a].sheet && NODES[l.b].sheet))
          ? '<button class="main" data-edit="' + (l.seat && !NODES[l.a].sheet ? NODES[l.a].bond || l.a : l.b) + '">シートのURLを登録する</button>'
          : o === "tt"
          ? '<button data-tt>時間割と連絡帳を開く</button>'
          : o === "abs"
          ? '<button data-abs>欠席を入れる</button>'
          : NODES[o].paste
          ? '<button data-ros>名簿を開く</button>'
          : NODES[o].url
          ? '<button data-go="' + o + '">' + esc(name(o)) + "を開く</button>"
          : "";
  n.innerHTML = head +
    (lost
      ? "<p>" + esc(name(lost)) + "が、まだ図にはまっていません</p>"
      : l.feed
        ? "<p>" + esc(feedSay(l)) + "</p>"
      : l.seat && l.st !== "fail"
        ? "<p>" + esc(seatSay(l)) + "</p>" + line(l.why || l.note)
      : l.pull
        ? "<p>" + esc(stat(l)) + "</p>" + line(l.why || l.note)
      : l.how === "plan"
        ? "<p>自動の受け渡しは、まだ作っていません</p>" + line(l.note)
        : l.how === "hand"
          ? "<p>" + esc(l.note || l.what + "を、手で写します") + "</p>"
          : l.st === "fail"
            ? '<p class="bad">1件も書かずに止まっています</p><p>' + esc(l.why || "") + "</p>"
            : l.st === "wait"
              ? "<p>" + esc(l.what) + "の新しい内容が、まだ届いていません</p>" + line(l.note)
              : l.st === "none"
                ? "<p>どちらかのアプリに、受け渡しの記録がありません</p>"
                : '<p class="' + (l.did ? "ok" : "") + '">' + (l.did ? "届きました" : "変わりはありません") + "</p>" + line(l.note)) + b;
}
function render() {
  var u = $("ui"),
    s = $("stage");
  s.className = sel && !leaving ? mode + (tw >= 1 ? " still" : "") + (rel(sel, "in").length > 4 || rel(sel, "out").length > 4 ? " many" : "") : arr ? "arr" : "";
  $("keys").innerHTML = sel || arr
    ? ""
    : TWO.map(function (n) { return '<button data-page="' + n.id + '">' + n.name + "のToDo" + (LEFT ? "。残り" + LEFT[n.id] : "") + (pressing(n.id) ? "。" + urgSay(n.id) : "") + "</button>"; }).join("") + Object.keys(NODES)
        .map(function (i) {
          return '<button data-n="' + i + '">' + esc(name(i)) + (off[i] ? "（未接続）" : why(i) ? "。" + esc(why(i)) : "") + "</button>";
        })
        .join("");
  if (!sel) {
    u.innerHTML = "";
    wires = [];
    return;
  }
  var n = NODES[sel],
    pl = mode === "plan",
    bt = function (at, i, t, main) {
      return (
        '<button class="' +
        (main ? "main" : "") +
        (pl ? " ic" : "") +
        '" ' +
        at +
        (pl ? ' aria-label="' + t + '" title="' + t + '">' + ic(i) : ">" + t) +
        "</button>"
      );
    },
    h =
      '<div id="mid"><p class="nm">' +
      (REAL[sel] ? '<img alt="" src="' + REAL[sel] + '">' : "") +
      esc(name(sel)) +
      "</p>" +
      ((why(sel) &&
          !rel(sel, "out").some(function (j) {
            return LINKS[j].st === "fail";
          })
            ? '<p class="lv' + level(sel) + '">' + esc(why(sel)) + "</p>"
            : "") +
          (n.err
            ? '<p class="sub">いまの様子を読めません：' + esc(n.err) + "</p>"
            : n.memo && !off[sel] && !pl
              ? '<p class="sub">' + esc(n.memo) + "</p>"
              : "") +
          (off[sel] && n.page ? '<p class="sub">校務盤に入っているアプリですが、校務盤のURLが分からないため開けません。公開したURL（/exec）で開き直してください</p>' : "")) +
      (off[sel]
        ? bt('data-edit="' + sel + '"', "plug", "URLを登録する", 1)
        : n.out
          ? ""
          : slots(sel, true)
              .map(function (c) {
                return '<button class="sr" data-act="' + c + '">' + esc(SAY[c](sel)) + "</button>";
              })
              .join("")) +
      (!off[sel] && NODES[sel].give && NODES[sel].ros ? bt("data-ros", "roster", "名簿を反映する", 1) : n.core && NODES.ros ? bt("data-ros", "roster", BOOT.roster && !BOOT.roster.old ? "盤の名簿を見る" : "名簿を盤に貼る", !BOOT.roster || BOOT.roster.old) : "") +
      bt("data-back", "map", "図にもどる") +
      "</div>";
  if (!off[sel])
    ["in", "out"].forEach(function (d) {
      var q = rel(sel, d);
      if (q.length)
        h +=
          (pl ? "" : '<h2 class="side" data-side="' + d + '">' + (d === "in" ? "インポート" : "エクスポート") + "</h2>") +
          q
            .map(function (j) {
              var l = LINKS[j],
                c = cls(l);
              return (
                '<button class="mini ' +
                d +
                " " +
                (c || "idle" + (l.how === "hand" || dead(l) || l.st === "none" ? " dash" : "")) +
                '" data-l="' +
                j +
                '" data-side="' +
                d +
                '" aria-label="' +
                esc(verb(j) + "。" + l.what + "。" + stat(l)) +
                '">' +
                (pl
                  ? cargo(l)
                  : "<span>" + esc(name(d === "in" ? l.a : l.b)) + "</span><small><u>" + esc(l.what) + "<br></u>" + stat(l) + "</small>") +
                "</button>"
              );
            })
            .join("");
    });
  h += '<div id="note" role="status"></div>';
  u.innerHTML = h;
  if (open) note(open);
  place();
}
/* 選択肢を主役の左右（狭い画面では下の左右）へ置き、弦の端を決める */
function place() {
  wires = [];
  if (!sel || leaving || !$("mid") || (BESIDE && PANE.top)) return;
  var VW = wide();
  var G = target(),
    n = NODES[sel],
    keep = {};
  for (var i in cam) {
    keep[i] = cam[i];
    cam[i] = G[i];
  }
  setCam();
  var lift = n.out || off[sel] ? 0 : hgt(sel) + (mode === "plan" ? 6 : 20),
    pts = round(n, n.w, n.w * 0.2)
      .map(function (q) {
        return P(q[0], q[1], lift);
      })
      .concat(
        round(n, n.w, n.w * 0.2).map(function (q) {
          return P(q[0], q[1], 0);
        }),
      ),
    x0 = 1e9,
    x1 = -1e9,
    y1 = -1e9,
    cy = P(n.x, n.y, lift)[1],
    cx = G.sx;
  pts.forEach(function (p) {
    x0 = Math.min(x0, p[0]);
    x1 = Math.max(x1, p[0]);
    y1 = Math.max(y1, p[1]);
  });
  var m = $("mid"),
    s = narrow();
  if (!m) return;
  var sr = $("stage").getBoundingClientRect();
  var nt = $("note"),
    plan = mode === "plan";
  m.style.left = nt.style.left = (s ? VW / 2 : cx) + "px";
  if (plan) {
    nt.style.bottom = s ? "74px" : "12px";
    if (s) m.style.bottom = "10px";
    else m.style.top = y1 + 22 + "px";
  } else if (s) {
    m.style.bottom = "10px";
    nt.style.bottom = "64px";
  } else {
    m.style.top = y1 + 18 + "px";
    nt.style.top = Math.min(y1 + 18 + m.offsetHeight + 10, H - 136) + "px";
  }
  /* 線も相手の並びも、床のマス目の2方向（u＝外向き、v＝手前向き）だけで組む */
  var dl = Math.hypot(tc, ts * ST),
    dv = Math.hypot(ts, tc * ST),
    vx = -ts / dv,
    vy = (tc * ST) / dv,
    L0 = hubLift(),
    flat = L0 === null,
    h1 = flat ? 0 : hgt(sel) + L0,
    h0 = flat ? 0 : Math.max(0, L0 - 4),
    ha = (h0 + h1) / 2,
    vis = CT > 0.05,
    wall0 = [0, VW],
    JOG = 48;
  ["in", "out"].forEach(function (d) {
    var q = [].slice.call(document.querySelectorAll('.mini[data-side="' + d + '"]')),
      N = q.length;
    if (!N) return;
    var inn = d === "in",
      sg = inn ? -1 : 1,
      ux = (sg * tc) / dl,
      uy = (sg * ts * ST) / dl,
      top = s ? y1 + 16 : 8,
      room = (s ? H - 70 : H - 10) - top - 30,
      pit = Math.min(s ? 84 : 122, room / N),
      M = Math.min(s ? (plan ? 66 : N > 4 ? 44 : 54) : plan ? 104 : 92, pit - (plan ? 14 : 8)),
      cap = s ? VW / 2 - M - 62 : 158,
      A = s ? local(n, (sg * 10) / k, n.w / 2, ha) : local(n, (sg * n.w) / 2, 0, ha),
      R = plan ? (s ? VW / 2 - M - 24 : Math.min(230, VW / 2 - 24 - M - Math.abs(A[0] - cx))) : s ? 30 : 150,
      ms = q.map(function (b) {
        var l = LINKS[b.dataset.l],
          o = inn ? l.a : l.b,
          mh = Math.max(0, hgt(o)),
          hb = mh / 2;
        return {
          b: b,
          l: l,
          o: o,
          mh: mh,
          hb: hb,
          off: inMini(o, 0, 0, M, function (q) {
            return local(q, (-sg * q.w) / 2, 0, hb);
          }),
        };
      }),
      lay = function (shift) {
        ms.forEach(function (c, e) {
          var y = s ? top + 30 + pit * (e + 0.5) : A[1] + uy * R + (e - (N - 1) / 2) * pit + shift;
          c.t = (y - A[1] - uy * R) / vy;
          c.B = [A[0] + ux * R + vx * c.t, y];
          c.x = c.B[0] - c.off[0];
          c.y = y - c.off[1];
        });
      };
    lay(0);
    if (!s) {
      if (!plan) {
        var ov = Math.max.apply(
          0,
          ms.map(function (c) {
            return sg * (c.x - cx) + M / 2 + 20 + cap - VW / 2 + 6;
          }),
        );
        if (ov > 0) {
          R = Math.max(92, R - ov / Math.abs(ux));
          lay(0);
        }
      }
      var lo = 38 - (ms[0].y - pit / 2),
        hi = ms[N - 1].y + pit / 2 - (H - 10);
      if (lo > 0) lay(lo);
      else if (hi > 0) lay(-Math.min(hi, -lo));
    }
    var hd = document.querySelector('.side[data-side="' + d + '"]');
    if (hd) {
      hd.style.left = ms[0].x + (s ? sg * 14 : 0) + "px";
      hd.style.top = ms[0].y - pit / 2 - 28 + "px";
    }
    ms.forEach(function (c) {
      var b = c.b,
        l = c.l,
        o = c.o,
        x = c.x,
        y = c.y,
        mh = c.mh,
        B = c.B,
        J = [A[0] + ux * JOG, A[1] + uy * JOG],
        S = s ? [A[0] + vx * c.t, A[1] + vy * c.t] : [J[0] + vx * c.t, J[1] + vy * c.t],
        /* 言葉の幅は、画面の端までに収まる分だけ */
        bw = plan ? M + 12 + (s ? VW * 0.22 : 120) : Math.min(cap + 4, (inn ? x : VW - x) - M / 2 - 18) + M + 20;
      b.style.width = bw + "px";
      b.style.height = pit - 6 + "px";
      b.style.top = y - pit / 2 + 3 + "px";
      b.style.left = (plan ? (inn ? x - M / 2 - 6 : x + M / 2 + 6 - bw) : inn ? x + M / 2 + 6 - bw : x - M / 2 - 6) + "px";
      if (!plan) {
        b.style[inn ? "paddingRight" : "paddingLeft"] = M + 20 + "px";
        if (!s && y + M / 2 > parseFloat(nt.style.top) - 6) {
          if (inn) wall0[0] = Math.max(wall0[0], x + M / 2 + 12);
          else wall0[1] = Math.min(wall0[1], x - M / 2 - 12);
        }
      }
      var w = {
        id: b.dataset.l,
        o: o,
        out: !inn,
        mx: x,
        my: y,
        m: M,
        sg: sg,
        v: 0,
        ha: ha,
        half: (h1 - h0) / 2 - 1,
        hb: c.hb,
        fork: 0,
        va: !s && !flat && vis && sg * ts > 0.03,
        vb: !s && vis && mh > 2 && -sg * ts > 0.03,
      };
      setPath(w, bend(s ? [A, S, B] : Math.abs(c.t) < 2 ? [A, B] : [A, J, S, B]));
      var T = w.len[w.len.length - 1];
      if (N > 1) {
        w.fork = Math.max(0, (s ? ms[0].t : JOG) - 22) / T;
        w.own = Math.max(w.fork, 1 - (R - (s ? 0 : JOG) - 4) / T);
      }
      var pw = wirePt(w, true);
      w.vis = [];
      for (var z = 0; z <= 48; z++) {
        var pz = pw(z / 48);
        w.vis.push(
          !(!w.va && !flat && covers(n, h0, h1, pz)) &&
            !(
              !w.vb &&
              inMini(o, x, y, M, function (q) {
                return covers(q, 0, mh, pz);
              })
            ),
        );
      }
      wires.push(w);
      if (plan) {
        var cg = b.querySelector(".cargo"),
          back = s ? 64 : N > 1 ? 78 : (R - 0) * 0.45;
        cg.style.left = B[0] - ux * back - parseFloat(b.style.left) + "px";
        cg.style.top = B[1] - uy * back - parseFloat(b.style.top) + "px";
        if (inn) b.style.width = Math.max(bw, cg.offsetLeft + cg.offsetWidth / 2 + 4) + "px";
      }
    });
  });
  if (!plan && !s) nt.style.left = Math.max(wall0[0] + 220, Math.min(wall0[1] - 220, cx)) + "px";
  for (i in keep) cam[i] = keep[i];
  setCam();
  go();
}
["pointerover", "focusin"].forEach(function (v) {
  $("ui").addEventListener(v, function (e) {
    var b = e.target.closest("[data-l]");
    if (b && b.dataset.l !== open) {
      open = b.dataset.l;
      note(open);
      if (e.pointerType === "touch") firstTap = open;
    }
  });
});
/* 線の相手を押した時：相手のノードの絵なら、そのノードの詳細へ。線の上のアイコン（言葉）なら、説明の窓のボタンと同じ操作。
   指では重ねて見ることができないので、1回目は説明だけを出し、同じ所の2回目で動く */
var firstTap = "";
function tapLink(e, j) {
  var l = LINKS[j],
    w = wires.filter(function (x) {
      return x.id === j;
    })[0],
    r = $("stage").getBoundingClientRect(),
    first = firstTap === j;
  firstTap = "";
  open = j;
  note(j);
  if (e.detail && w && Math.abs(e.clientX - r.left - w.mx) <= w.m / 2 + 4 && Math.abs(e.clientY - r.top - w.my) <= w.m / 2 + 6) return focusOn(w.o);
  var b = $("note").querySelector("button");
  if (b && !first) b.click();
}
function focusOn(i, o) {
  if (NODES[i].paste) {
    if (i === "tt") table(true);
    else if (i === "abs") absent();
    else roster(true);
    return;
  }
  leaving = false;
  tw = calm ? 1 : 0;
  sel = i;
  open = o || null;
  hover = null;
  hot = null;
  render();
  fly();
  var b = $("ui").querySelector("#mid button:not(.sr)");
  if (b) b.focus({ preventScroll: true });
}
/* 小さなノードの画面を開く（i）・閉じる（""）。開くと、ほかのノードと同じく主役が左で大きくなり、閉じると全体図へ戻る */
function aside(i) {
  if (!i) { if (!BESIDE) return; BESIDE = ""; paneSize(); if (sel && !leaving) home(); else go(); return; }
  BESIDE = i; paneSize(); if (!NODES[i] || arr) return;
  leaving = false; sel = i; open = hover = hot = null; tw = calm ? 1 : 0; render(); fly();
}
function sideOff() { if (BESIDE === "tt") table(false, true); else if (BESIDE === "ros") roster(false, true); else todo(""); }
function home() {
  var was = sel;
  goal = null;
  $("stage").className = "";
  $("ui").innerHTML = "";
  wires = [];
  sel = was;
  var s = sel;
  sel = null;
  var t = target();
  sel = s;
  from = {};
  for (var j in cam) from[j] = cam[j];
  goal = t;
  tw = calm ? 0.999 : 0;
  open = null;
  leaving = true;
  go();
}
function theme() {
  var c = getComputedStyle(document.body);
  ["bg", "board", "edge", "ink", "sub", "line", "card", "hot", "bad", "ok", "tube", "water", "wire", "cut", "band"].forEach(function (v) {
    pal[v] = c.getPropertyValue("--" + v).trim();
  });
  pal.paper = document.body.classList.contains("paper");
}
function size() {
  W = $("stage").clientWidth;
  H = $("stage").clientHeight;
  full = Math.min(2, devicePixelRatio || 1);
  res(full);
}
var full = 1;
function res(q) {
  if (q === Q && B.width === Math.round(W * q) && B.height === Math.round(H * q)) return;
  Q = q;
  [B, U].forEach(function (c) {
    c.width = Math.round(W * Q);
    c.height = Math.round(H * Q);
  });
}
function toast(t) {
  $("toast").textContent = t;
  clearTimeout(toastT);
  toastT = setTimeout(function () {
    $("toast").textContent = "";
  }, 2600);
}
function find(X, Y) {
  /* 切れ目の印の真上なら、すぐ脇の小さなノードより先に取る */
  var top = Object.keys(LINKS).filter(function (i) {
    var l = LINKS[i];
    return !l.quiet && broken(l) && Math.hypot(seamAt(l)[0] - X, seamAt(l)[1] - Y) < 12;
  })[0];
  if (top) return { l: top, n: LINKS[top].b, cut: true };
  var ids = Object.keys(NODES).sort(byDepth).reverse();
  for (var j = 0; j < ids.length; j++) {
    var n = NODES[ids[j]],
      h = off[ids[j]] ? 0 : hgt(ids[j]);
    for (; ; h = Math.max(0, h - 3)) {
      var a = (X - cam.sx) / k,
        b = ((Y - cam.sy) / k + (h + lowOf(ids[j])) * CT) / ST,
        x = a * C + b * SN + cam.x,
        y = -a * SN + b * C + cam.y;
      if (Math.abs(x - n.x) <= n.w / 2 + GAPH && Math.abs(y - n.y) <= n.w / 2 + GAPH) return { n: ids[j] };
      if (h <= 0) break;
    }
  }
  /* 切れ目は、押せる大きさ（44px）で先に取る */
  var cut = Object.keys(LINKS).filter(function (i) {
    var l = LINKS[i];
    if (l.quiet || !broken(l)) return false;
    /* 「!」と、切れ目の、どちらを押してもよい */
    return [seamAt(l), P(l.mark[0], l.mark[1], 2)].some(function (s) {
      return Math.hypot(s[0] - X, s[1] - Y) < 22;
    });
  })[0];
  if (cut) return { l: cut, n: LINKS[cut].b, cut: true };
  var best = null,
    bd = 18;
  Object.keys(LINKS).forEach(function (i) {
    var l = LINKS[i];
    if (l.quiet) return;
    for (var s = 0; s <= l.L; s += 6) {
      var p = at(l, s),
        q = P(p[0], p[1], 0),
        d = Math.hypot(q[0] - X, q[1] - Y);
      if (d < bd) {
        bd = d;
        best = { l: i, n: l.b };
      }
    }
  });
  return best;
}
var drag = null,
  pinch = null,
  touch = {},
  zoomT = 0;
/* 回している間は粗く描き、手が止まったら細かく描き直す */
B.addEventListener(
  "wheel",
  function (e) {
    if (arr) return;
    e.preventDefault();
    if (sel || (drag && drag.on)) return;
    var r = B.getBoundingClientRect(),
      d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? H : 1);
    if (!d) return;
    if (hover) {
      hover = hot = null;
    }
    clearTimeout(zoomT);
    zoomT = setTimeout(function () {
      zoomT = 0;
      go();
    }, 140);
    zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-Math.max(-150, Math.min(150, d)) * (e.ctrlKey ? 0.008 : 0.0018)));
  },
  { passive: false },
);
/* 2本の指の間と、真ん中 */
function fingers() {
  var a = Object.keys(touch).map(function (i) {
      return touch[i];
    }),
    r = B.getBoundingClientRect();
  return { d: Math.max(20, Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1])), x: (a[0][0] + a[1][0]) / 2 - r.left, y: (a[0][1] + a[1][1]) / 2 - r.top };
}
function lifted(e) {
  delete touch[e.pointerId];
  if (!pinch) return false;
  if (!Object.keys(touch).length) {
    pinch = null;
    go();
  } else pinch.end = true; /* 残った1本では、もう動かさない */
  return true;
}
B.addEventListener("pointerdown", function (e) {
  if (e.button || arr) return;
  if (e.pointerType === "touch") {
    if (e.isPrimary) {
      touch = {};
      pinch = null;
    }
    touch[e.pointerId] = [e.clientX, e.clientY];
    if (Object.keys(touch).length === 2 && !sel) {
      drag = null;
      pinch = fingers();
      B.setPointerCapture(e.pointerId);
    }
    if (pinch || Object.keys(touch).length > 1) return;
  }
  drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, tilt: view.tilt };
});
B.addEventListener("pointermove", function (e) {
  if (arr) return;
  if (touch[e.pointerId]) touch[e.pointerId] = [e.clientX, e.clientY];
  if (pinch) {
    if (pinch.end || Object.keys(touch).length !== 2) return;
    var now = fingers();
    zoomAt(pinch.x, pinch.y, now.d / pinch.d, now.x, now.y);
    pinch = now;
    return;
  }
  if (!drag) {
    if (e.pointerType === "mouse") {
      var r = B.getBoundingClientRect();
      var u = dockHit(e.clientX - r.left, e.clientY - r.top);
      if (u !== lit) { lit = u; B.style.cursor = u ? "pointer" : ""; go(); }
      var
        f = probe(e.clientX - r.left, e.clientY - r.top),
        h = f && !f.l ? f.n : null,
        nh = h && f.c ? { n: h, c: f.c } : null,
        ch = (nh && nh.n + nh.c) !== (hot && hot.n + hot.c);
      hot = nh;
      var at = f && f.cut ? f.l : null;
      if (at !== seam) {
        seam = at;
        B.style.cursor = at ? "pointer" : "";
        ch = true;
      }
      if (!sel && h !== hover) {
        hover = h;
        kb = false;
        lift();
        hubOnly();
      } else if (ch) hubOnly();
    }
    return;
  }
  var dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (!drag.on && Math.hypot(dx, dy) < 8) return;
  if (sel) return;
  if (!drag.on) {
    drag.on = true;
    hover = null;
    B.setPointerCapture(e.pointerId);
  }
  view.yaw = drag.yaw - (dx * 180) / W;
  view.tilt = Math.max(28, Math.min(90, drag.tilt + (dy * 90) / H));
  fly(true);
});
B.addEventListener("pointerup", function (e) {
  if (lifted(e)) return;
  var d = drag;
  drag = null;
  if (d && d.on) go();
  if (!d || d.on) return;
  var r = B.getBoundingClientRect(),
    X = e.clientX - r.left,
    Y = e.clientY - r.top;
  if (BESIDE) return sideOff(); /* 画面と選択肢のほかは、どこを押しても全体図へ */
  var u = dockHit(X, Y);
  if (u) {
    todo(u);
    return;
  }
  var f = probe(X, Y);
  if (!sel && !f && !$("panel").hidden) return panel(false); /* 設定は、盤の外を押しても閉じる */
  if (f && f.c && f.c !== "face") {
    act(f.n, f.c);
    return;
  }
  if (!sel) {
    if (f && f.cut && mend(LINKS[f.l])) {
      seam = null;
      B.style.cursor = "";
      if (LINKS[f.l].feed) roster(true);
      else visit(f.n, "import", LINKS[f.l].a);
    } else if (f) focusOn(f.n, f.l);
    return;
  }
  if (f) return;
  home();
});
B.addEventListener("pointercancel", function (e) {
  lifted(e);
  drag = null;
  go();
});
addEventListener("resize", function () {
  size();
  paneSize();
  render();
  fly(true);
  if (arr) grid();
});
