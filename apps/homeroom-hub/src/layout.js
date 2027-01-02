/* アプリの置き場と、線の通り道を決める。画面に触らない。
   図は1マス D の碁盤。線は D/10 刻みの細かい碁盤の上を、直角にだけ曲がって通る。
   置き場の決まっているアプリは動かさない（先生は位置で覚えるため。動かすのは先生だけ）。新しいアプリは、つながる相手に近い空きに入れる */
var HubLayout = (function () {
  var D = 285,
    G = D / 10,
    ROW = D / 2 /* 縁の置き場の間。段と列のちょうど半分なので、小さなノードはアプリの真横か、アプリの間の真ん中に来て、線が折れない */,
    MID = 2 /* 縁の、まん中の番号 */,
    LANE = 2.8 * G /* 縁の小さなノードと、内側のアプリとの間。線が2本は通れる幅 */,
    GAP = 58 /* 盤と、横に並ぶ離れ島との間。橋が渡り、ほかの線も2本は通れる */,
    RIM = 10 /* 島の、ノードのまわりの縁 */;
  /* 縁の4つの側と、盤の外への向き */
  var OUT = { e: [1, 0], w: [-1, 0], n: [0, -1], s: [0, 1] };
  /* 島から、縁の小さなノードへの橋か */
  function bridged(nodes, l) {
    return nodes[l.b].beside === l.a;
  }
  /* 大きさは2つだけ：盤のアプリと離れ島のアプリ（150）、縁の小さなノードと床の道具（84） */
  var BIG = 150,
    SMALL = 84,
    STEP = 106 /* 床の道具の間 */,
    PILE = 3 /* 床の道具の、1列の数 */;
  /* 盤の範囲 [左の列, 右の列, 上の段, 下の段] */
  var AREA = [-1, 1, -1, 1],
    LIMIT = [-8, 8, -4, 4];
  function pos(c) {
    return [c[0] * D, c[1] * D];
  }
  /* 左右の縁で、盤の縦の範囲に収まる番号 */
  function fine(a) {
    var out = [];
    for (var j = -12; j <= 15; j++) if ((j - MID) * ROW - 75 >= a[2] * D - 96 && (j - MID) * ROW + 75 <= a[3] * D + 96) out.push(j);
    return out;
  }
  function slots(a) {
    var out = [];
    for (var x = a[0]; x <= a[1]; x++) for (var y = a[2]; y <= a[3]; y++) out.push([x, y]);
    return out;
  }
  /* そこが、置ける場所か */
  function fits(c, a) {
    if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isInteger)) return false;
    return c[0] >= a[0] && c[0] <= a[1] && c[1] >= a[2] && c[1] <= a[3];
  }
  function goodArea(a) {
    return (
      Array.isArray(a) &&
      a.length === 4 &&
      a.every(function (v, i) {
        return Number.isInteger(v) && v >= LIMIT[i & 2] && v <= LIMIT[(i & 2) + 1];
      }) &&
      a[0] <= a[1] &&
      a[2] <= a[3]
    );
  }
  /* 前の版で覚えた配置：右の列（横2）だけ段が細かく、道具が並んでいた。道具は床へ出たので、列を閉じ、残りのアプリはいちばん近い段へ移す */
  function fresh(b) {
    if (!b || b.flat) return b;
    var o = { flat: 1, at: {} };
    for (var i in b) if (i !== "at") o[i] = b[i];
    if (goodArea(b.area) && b.area[1] === 2 && b.area[0] < 2) o.area = [b.area[0], 1, b.area[2], b.area[3]];
    Object.keys(b.at || {}).forEach(function (i) {
      var c = b.at[i];
      o.at[i] = c[0] === 2 ? [2, Math.max(-4, Math.min(4, Math.round(((c[1] - MID) * 150) / D)))] : c;
    });
    return o;
  }
  function put(n, cell) {
    var p = pos(cell);
    n.cell = cell;
    n.w = BIG;
    n.x = p[0];
    n.y = p[1];
  }

  function place(nodes, links, area) {
    var used = {},
      later = [],
      a = goodArea(area) ? area.slice() : AREA.slice();
    function key(c) {
      return c[0] + "," + c[1];
    }
    /* 盤の縁に並ぶ小さなノードと、その相手（手で写すアプリ）。相手は盤の外の島に置くので、碁盤の置き場を持たない */
    var pets = Object.keys(nodes).filter(function (id) {
        return nodes[id].paste;
      }),
      away = pets.slice();
    pets.forEach(function (id) {
      var m = nodes[nodes[id].beside];
      if (m) {
        m.isle = true;
        away.push(m.id);
      }
    });
    /* つながりの無い道具は、盤の外の床に置く。線のある道具は、線を引けるように盤に置く */
    var floor = Object.keys(nodes).filter(function (id) {
      return (
        nodes[id].tool &&
        away.indexOf(id) < 0 &&
        !Object.keys(links).some(function (j) {
          return links[j].a === id || links[j].b === id;
        })
      );
    });
    floor.forEach(function (id) {
      nodes[id].floor = true;
      nodes[id].cell = null;
      away.push(id);
    });
    /* 先生が決めた置き場を先に取る。同じ場所を2つが使う時は、後のアプリを近い空きへ */
    [true, false].forEach(function (set) {
      Object.keys(nodes).forEach(function (id) {
        var n = nodes[id];
        if (!!n.set !== set || away.indexOf(id) >= 0) return;
        if (fits(n.cell, LIMIT) && !used[key(n.cell)]) {
          used[key(n.cell)] = id;
          put(n, n.cell);
        } else later.push(id);
      });
    });
    later.forEach(function (id) {
      var n = nodes[id],
        best = null,
        low = 1e9;
      var mates = [];
      Object.keys(links).forEach(function (j) {
        var l = links[j],
          o = l.a === id ? l.b : l.b === id ? l.a : "";
        if (o && nodes[o].w) mates.push(nodes[o]);
      });
      if (!best)
        for (var x = Math.max(1, a[1]); x >= LIMIT[0]; x--)
          for (var y = Math.min(-2, a[2]); y <= Math.max(2, a[3]); y++) {
            if (used[x + "," + y]) continue;
            var c = mates.length ? 0 : (Math.abs(x) + Math.abs(y)) * 0.4;
            mates.forEach(function (m) {
              c += Math.abs(m.x / D - x) + Math.abs(m.y / D - y);
            });
            c += Math.max(0, a[0] - x, x - a[1]) * 1.6 + Math.max(0, a[2] - y, y - a[3]) * 3 + Math.abs(x) * 0.01;
            if (c < low - 1e-6) {
              low = c;
              best = [x, y];
            }
          }
      best = best || [LIMIT[0] - 1, 0];
      used[key(best)] = id;
      put(n, best);
    });
    /* 盤は、決めた範囲と、置いてある全部のアプリを含む大きさにする */
    Object.keys(nodes).forEach(function (id) {
      var c = nodes[id].cell;
      if (away.indexOf(id) >= 0) return;
      a[0] = Math.min(a[0], c[0]);
      a[1] = Math.max(a[1], c[0]);
      a[2] = Math.min(a[2], c[1]);
      a[3] = Math.max(a[3], c[1]);
    });
    var b = { x0: a[0] * D - 96, x1: a[1] * D + 96, y0: a[2] * D - 106, y1: a[3] * D + 106, area: a };
    /* 縁の置き場：四方の縁に、段と同じ間隔で並ぶ。名前は「側＋番号」（e0 など）。*/
    var line = {
        e: a[1] * D + 75 + LANE + 42,
        w: a[0] * D - 75 - LANE - 42,
        n: a[2] * D - 75 - LANE - 42,
        s: a[3] * D + 75 + LANE + 42,
      },
      taken = {};
    b.edges = [];
    ["e", "w", "n", "s"].forEach(function (s) {
      if (OUT[s][0])
        fine(a).forEach(function (r) {
          b.edges.push({ k: s + r, s: s, x: line[s], y: (r - MID) * ROW });
        });
      else for (var i = -20; i <= 20; i++) if (i * ROW - 68 >= b.x0 && i * ROW + 68 <= b.x1) b.edges.push({ k: s + i, s: s, x: i * ROW, y: line[s] });
    });
    /* 小さなノードを使う側だけ、盤を縁の分まで広げる */
    b.rim = function (s) {
      if (s === "e") b.x1 = line.e + 52;
      if (s === "w") b.x0 = line.w - 52;
      if (s === "n") b.y0 = line.n - 52;
      if (s === "s") b.y1 = line.s + 52;
    };
    /* 先生が選んだ所を先に取る。ふさがっている・盤に無い所なら、右の縁の上から空いている所へ */
    /* 先生が決めた所 → はじめの所 → 空いている所、の順に決める */
    [2, 1, 0].forEach(function (set) {
      pets.forEach(function (id) {
        if (set === 2 && nodes[id].want === nodes[id].edge0) return;
        var n = nodes[id],
          to = b.edges.filter(function (e) {
            return !taken[e.k] && (!set || e.k === n.want);
          })[0];
        if (n.edge || !to) return;
        n.edge = to.k;
        n.outward = OUT[to.s];
        taken[to.k] = true;
        n.cell = null;
        n.w = SMALL;
        n.x = to.x;
        n.y = to.y;
        b.rim(to.s);
      });
    });
    /* 相手の島は、盤の外の真横。o＝島まで入れた範囲 */
    b.o = { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 };
    pets.forEach(function (id) {
      var n = nodes[id],
        m = nodes[n.beside],
        d = n.outward,
        far = GAP + RIM + BIG / 2;
      if (!m) return;
      m.cell = null;
      m.w = BIG;
      m.rim = RIM;
      m.x = d[0] ? (d[0] > 0 ? b.x1 : b.x0) + d[0] * far : n.x;
      m.y = d[1] ? (d[1] > 0 ? b.y1 : b.y0) + d[1] * far : n.y;
    });
    /* 隣り合う置き場に付いた島どうしは、台がぶつかるので、縁にそって同じだけ離す（コードは、小さなノードの幅の中に収まる） */
    var isles = pets
      .map(function (id) {
        return nodes[nodes[id].beside] && { m: nodes[nodes[id].beside], d: nodes[id].outward };
      })
      .filter(Boolean);
    isles.forEach(function (p, i) {
      isles.slice(i + 1).forEach(function (q) {
        if (p.d !== q.d) return;
        var v = p.d[0] ? "y" : "x",
          s = p.m[v] < q.m[v] ? -1 : 1,
          lack = (BIG + 2 * RIM + 12 - Math.abs(p.m[v] - q.m[v])) / 2;
        if (lack > 0) {
          p.m[v] += s * lack;
          q.m[v] -= s * lack;
        }
      });
    });
    isles.forEach(function (p) {
      var r = BIG / 2 + RIM + 6;
      b.o.x0 = Math.min(b.o.x0, p.m.x - r);
      b.o.x1 = Math.max(b.o.x1, p.m.x + r);
      b.o.y0 = Math.min(b.o.y0, p.m.y - r);
      b.o.y1 = Math.max(b.o.y1, p.m.y + r);
    });
    /* 床の道具：盤の右の外に、下の角から上へ3つずつ。足りなければ、その右へ列を足す。右の縁に島がいれば、その外 */
    b.pile = function () {
      var side = isles.some(function (p) {
          return p.d === OUT.e;
        }),
        x = (side ? Math.max(b.x1, b.o.x1) : b.x1) + 30 + SMALL / 2;
      floor.forEach(function (id, i) {
        var n = nodes[id],
          c = Math.floor(i / PILE),
          rows = Math.min(PILE, floor.length - c * PILE);
        n.w = SMALL;
        n.x = x + c * STEP;
        n.y = b.y1 - SMALL / 2 - 8 - (rows - 1 - (i % PILE)) * STEP;
        b.o.x1 = Math.max(b.o.x1, n.x + SMALL / 2 + 6);
      });
    };
    return b;
  }

  /* 箱の側面にある差し込み口。[口の位置, 外に出た最初の格子点, 向き, 中央からのずれ] */
  function ports(n) {
    var h = n.w / 2,
      out = [];
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].forEach(function (d, side) {
      var mid = d[0] ? n.y : n.x,
        edge = n.w === SMALL ? 13 : 18 /* 辺の端から口まで。小さなノードは、中央と両脇の3つの口が取れる幅 */,
        i0 = Math.ceil((mid - h + edge) / G),
        i1 = Math.floor((mid + h - edge) / G);
      for (var i = i0; i <= i1; i++) {
        var c = d[0] ? n.x : n.y,
          s = d[0] || d[1],
          q = s > 0 ? Math.ceil((c + h + 16) / G) : Math.floor((c - h - 16) / G);
        out.push(
          d[0]
            ? { p: [c + s * (h + 9), i * G], g: [q, i], d: side, off: Math.abs(i * G - mid) / G }
            : { p: [i * G, c + s * (h + 9)], g: [i, q], d: side, off: Math.abs(i * G - mid) / G },
        );
      }
    });
    return out;
  }
  /* 箱のどの辺に付いているか（向きの番号は ports と同じ） */
  function face(n, p) {
    var x = p[0] - n.x,
      y = p[1] - n.y;
    return Math.abs(x) > Math.abs(y) ? (x > 0 ? 0 : 1) : y > 0 ? 2 : 3;
  }
  /* 線の端を、辺の中央にそろえる。1本なら中点、2本なら中点をはさんで同じ間隔。
     端の一区間だけを横へずらす。ずらすと箱に当たる・ほかの線に重なる時は、その辺だけ元のままにする */
  function center(nodes, links, board, ties) {
    var lines = Object.keys(links)
        .map(function (j) {
          return links[j];
        })
        .filter(function (l) {
          return l.raw;
        })
        .concat(ties),
      sides = {};
    lines.forEach(function (l) {
      [l.a, l.b].forEach(function (i, end) {
        var n = nodes[i],
          p = l.raw[end ? l.raw.length - 1 : 0],
          k = i + face(n, p),
          c = face(n, p) < 2 ? 1 : 0,
          s = (sides[k] = sides[k] || { n: n, c: c, at: {}, ends: [] }),
          v = Math.round(p[c] * 10) / 10;
        s.at[v] = 1;
        s.ends.push({ l: l, end: end, v: v });
      });
    });
    function tidy(p) {
      p = p.filter(function (a, i) {
        return !i || Math.hypot(a[0] - p[i - 1][0], a[1] - p[i - 1][1]) > 0.5;
      });
      return p.filter(function (a, i) {
        var o = p[i - 1],
          n = p[i + 1];
        return !o || !n || Math.abs((a[0] - o[0]) * (n[1] - o[1]) - (a[1] - o[1]) * (n[0] - o[0])) > 1e-6;
      });
    }
    function slide(raw, end, c, to) {
      var p = raw.map(function (q) {
        return q.slice();
      });
      if (end) p.reverse();
      if (p.length === 2) {
        var r = 1 - c,
          m = (p[0][r] + p[1][r]) / 2,
          u = p[0].slice(),
          v = p[1].slice();
        u[c] = to;
        u[r] = v[r] = m;
        p.splice(1, 0, u, v);
        p[0][c] = to;
      } else p[0][c] = p[1][c] = to;
      if (end) p.reverse();
      return tidy(p);
    }
    /* 2本の線が、並んで重なっている長さ（10 より近い所） */
    function lap(p, q) {
      var most = 0;
      for (var i = 1; i < p.length; i++)
        for (var j = 1; j < q.length; j++) {
          var c = Math.abs(p[i][0] - p[i - 1][0]) < 1 ? 0 : 1,
            r = 1 - c;
          if (Math.abs(q[j][c] - q[j - 1][c]) > 1 || Math.abs(p[i][c] - q[j][c]) > 12) continue;
          most = Math.max(most, Math.min(Math.max(p[i][r], p[i - 1][r]), Math.max(q[j][r], q[j - 1][r])) - Math.max(Math.min(p[i][r], p[i - 1][r]), Math.min(q[j][r], q[j - 1][r])));
        }
      return most;
    }
    function hits(p) {
      for (var i = 1; i < p.length; i++) {
        var a = p[i - 1],
          b = p[i],
          x0 = Math.min(a[0], b[0]),
          x1 = Math.max(a[0], b[0]),
          y0 = Math.min(a[1], b[1]),
          y1 = Math.max(a[1], b[1]);
        if (x0 < board.o.x0 + 10 || x1 > board.o.x1 - 10 || y0 < board.o.y0 + 10 || y1 > board.o.y1 - 10) return true;
        for (var k in nodes) {
          var n = nodes[k],
            h = n.w / 2 + (i > 1 && i < p.length - 1 ? 11 : 8);
          if (x1 > n.x - h && x0 < n.x + h && y1 > n.y - h && y0 < n.y + h) return true;
        }
      }
      return false;
    }
    function worse(l, next) {
      return (
        hits(next) ||
        lines.some(function (o) {
          return o !== l && !(o.pack && o.pack === l.pack) && lap(next, o.raw) > Math.max(6, lap(l.raw, o.raw) + 0.5);
        })
      );
    }
    Object.keys(sides).forEach(function (k) {
      if (sides[k].ends.some(function (e) { return bridged(nodes, e.l) || (e.l.raw.length === 2 && Math.abs(e.v - (sides[k].c ? sides[k].n.y : sides[k].n.x)) < 1); })) return; /* 橋の着く辺と、真ん中で真っすぐ結べている線のある辺は動かさない */
      var s = sides[k],
        at = Object.keys(s.at)
          .map(Number)
          .sort(function (a, b) {
            return a - b;
          }),
        mid = s.c ? s.n.y : s.n.x,
        step = at.length > 1 ? Math.min(2 * G, (s.n.w - 36) / (at.length - 1)) : 0,
        old = [];
      var ok = s.ends.every(function (e) {
        var to = mid + (at.indexOf(e.v) - (at.length - 1) / 2) * step,
          next;
        if (Math.abs(to - e.v) < 0.6) return true;
        next = slide(e.l.raw, e.end, s.c, to);
        old.push([e.l, e.l.raw]);
        e.l.raw = next;
        return true;
      });
      ok =
        ok &&
        old.every(function (o) {
          var next = o[0].raw;
          o[0].raw = o[1];
          var bad = worse(o[0], next);
          o[0].raw = next;
          return !bad;
        });
      if (!ok)
        old.reverse().forEach(function (o) {
          o[0].raw = o[1];
        });
    });
  }
  var DIR = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  function route(nodes, links, board, ties) {
    function grid(o) {
      return [Math.ceil((o.x0 + 12) / G), Math.floor((o.x1 - 12) / G), Math.ceil((o.y0 + 12) / G), Math.floor((o.y1 - 12) / G)];
    }
    var whole = grid(board.o),
      inner = grid(board) /* 島のアプリへの線だけが、盤の外へ出られる */,
      x0 = whole[0],
      x1 = whole[1],
      y0 = whole[2],
      y1 = whole[3];
    var w = x1 - x0 + 1,
      h = y1 - y0 + 1,
      wall = {},
      edge = {},
      spot = {},
      mouth = {},
      tree = null /* 名簿の線を引いている間だけ、幹の通った所と口 */;
    function id(x, y) {
      return (y - y0) * w + (x - x0);
    }
    Object.keys(nodes).forEach(function (i) {
      var n = nodes[i],
        r = n.w / 2 + 12;
      for (var x = Math.ceil((n.x - r) / G); x <= (n.x + r) / G; x++)
        for (var y = Math.ceil((n.y - r) / G); y <= (n.y + r) / G; y++) wall[id(x, y)] = i;
    });
    /* 線が通る細かい目を、順に渡す */
    function walk(p, each) {
      for (var i = 1; i < p.length; i++) {
        var a = p[i - 1],
          b = p[i],
          m = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / G)),
          was = null;
        for (var j = 0; j <= m; j++) {
          var s = id(Math.round((a[0] + ((b[0] - a[0]) * j) / m) / G), Math.round((a[1] + ((b[1] - a[1]) * j) / m) / G));
          each(s, was !== null && was !== s ? Math.min(was, s) + "_" + Math.max(was, s) : "");
          was = s;
        }
      }
    }
    /* 通った所を覚えて、次の線が重ならないようにする */
    function lay(p) {
      walk(p, function (s, e) {
        spot[s] = 1;
        if (e) edge[e] = 1;
      });
    }
    function shared(p) {
      var n = 0;
      walk(p, function (s, e) {
        if (e && edge[e]) n++;
      });
      return n;
    }
    function plug(n, p) {
      (mouth[n.id] = mouth[n.id] || []).push(p);
    }
    function free(n, p) {
      var near = 0;
      (mouth[n.id] || []).forEach(function (q) {
        near = Math.max(near, 1 - Math.hypot(p[0] - q[0], p[1] - q[1]) / (G * 1.6));
      });
      return near;
    }
    /* その辺に、もう付いている線の数。空いた辺の中点を先に使う */
    function busy(n, q) {
      return (mouth[n.id] || []).filter(function (p) {
        return p + "" !== q.p + "" && face(n, p) === q.d;
      }).length;
    }
    /* 書いてある通り道が使えるのは、両端がその箱に届いていて、途中でほかの箱に当たらない時だけ */
    function touches(n, p) {
      return Math.abs(Math.max(Math.abs(p[0] - n.x), Math.abs(p[1] - n.y)) - n.w / 2 - 9) < 1;
    }
    function clear(p, a, b) {
      if (!p || !touches(a, p[0]) || !touches(b, p[p.length - 1])) return false;
      for (var i = 1; i < p.length; i++)
        for (var j = 0; j <= 40; j++) {
          var x = p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * j) / 40,
            y = p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * j) / 40;
          for (var k in nodes) {
            var n = nodes[k];
            if (Math.max(Math.abs(x - n.x), Math.abs(y - n.y)) < n.w / 2 + 5) return false;
          }
        }
      return true;
    }
    var rest = [],
      packs = {} /* 束：同じ口を持つ線の集まり。名簿から出る線と、同じアプリへ向かう毎日の線（欠席・登校日） */;
    Object.keys(links).forEach(function (j) {
      var l = links[j],
        k = l.quiet ? "" : l.feed ? "<" + l.a : l.day ? ">" + l.b : "";
      l.pack = "";
      if (k) (packs[k] = packs[k] || []).push(j);
    });
    Object.keys(packs).forEach(function (k) {
      if (k[0] === ">" && packs[k].length < 2) delete packs[k];
      else packs[k].forEach(function (j) { links[j].pack = k; });
    });
    Object.keys(links).forEach(function (j) {
      var l = links[j],
        a = nodes[l.a],
        b = nodes[l.b];
      if (l.quiet) return;
      if (l.pack) return;
      var side = bridged(nodes, l) && [-b.outward[0], -b.outward[1]]; /* 島から、真横の小さなノードへ */
      if (side || clear(l.path, a, b)) {
        l.raw = side
          ? [
              [side[0] ? a.x + side[0] * (a.w / 2 + 9) : b.x, side[1] ? a.y + side[1] * (a.w / 2 + 9) : b.y], /* 島がずれていても、コードは真っすぐ */
              [b.x - side[0] * (b.w / 2 + 9), b.y - side[1] * (b.w / 2 + 9)],
            ]
          : l.path;
        lay(l.raw);
        plug(a, l.raw[0]);
        plug(b, l.raw[l.raw.length - 1]);
      } else rest.push(j);
    });
    /* 同じアプリの2画面・名簿と欠席を結ぶ線。隣に並んでいれば真っすぐ、離れていれば、ほかの線と同じように道を探す */
    ties.forEach(function (t) {
      var a = nodes[t.a],
        b = nodes[t.b],
        c = a.x === b.x ? 1 : 0 /* 並ぶ向き。1＝縦 */,
        far = c ? b.y - a.y : b.x - a.x,
        s = Math.sign(far);
      t.raw = c
        ? [
            [a.x, a.y + s * (a.w / 2 + 9)],
            [b.x, b.y - s * (b.w / 2 + 9)],
          ]
        : [
            [a.x + s * (a.w / 2 + 9), a.y],
            [b.x - s * (b.w / 2 + 9), b.y],
          ];
      if ((!c && a.y !== b.y) || Math.abs(far) > D || !clear(t.raw, a, b)) t.raw = search(a, b);
      lay(t.raw);
      plug(a, t.raw[0]);
      plug(b, t.raw[t.raw.length - 1]);
    });
    function gapOf(l) {
      var a = nodes[l.a],
        b = nodes[l.b];
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    }
    function near(p, q) {
      return gapOf(links[p]) - gapOf(links[q]) || (p < q ? -1 : 1);
    }
    function same(o) {
      return Object.assign({}, o);
    }
    function doors(m) {
      var o = {};
      Object.keys(m).forEach(function (i) {
        o[i] = m[i].slice();
      });
      return o;
    }
    /* 束の線：1つの口から出た幹を、できるだけ一緒に通ってから分かれる。行き先が同じ束は、行き先の側から引いて裏返す */
    function trunk(k, got) {
      var back = k[0] === ">";
      tree = { edge: {}, spot: {}, laid: {}, port: "" };
      packs[k].sort(near).forEach(function (j) {
        var l = links[j],
          root = nodes[back ? l.b : l.a],
          leaf = nodes[back ? l.a : l.b],
          raw = search(root, leaf);
        if (tree.port !== raw[0] + "") plug(root, raw[0]);
        tree.port = raw[0] + "";
        walk(raw, function (s, e) {
          tree.spot[s] = 1;
          if (e) tree.edge[e] = 1;
        });
        walk(raw, function (s, e) { if (e && edge[e] && !tree.laid[e]) got.n++; });
        walk(raw, function (s, e) { if (e) tree.laid[e] = 1; });
        lay(raw);
        plug(leaf, raw[raw.length - 1]);
        got.raw[j] = back ? raw.slice().reverse() : raw;
      });
      tree = null;
    }
    /* 引き方の点数：重なり ＞ 交差 ＞ 曲がり角 ＞ 長さ。束の中は1本と数える */
    function mess(got) {
      var all = Object.keys(links).filter(function (j) { return !links[j].quiet; }).map(function (j) { return { k: links[j].pack || j, p: got.raw[j] || links[j].raw }; })
          .concat(ties.map(function (t, i) { return { k: "=" + i, p: t.raw }; })),
        cross = {},
        bend = {},
        used = {},
        len = 0;
      all.forEach(function (u, i) {
        for (var a = 1; a < u.p.length; a++) {
          if (a > 1) bend[u.k + Math.round(u.p[a - 1][0]) + "," + Math.round(u.p[a - 1][1])] = 1;
          var c = Math.abs(u.p[a][0] - u.p[a - 1][0]) < 1 ? 0 : 1;
          all.forEach(function (v, m) {
            if (m <= i || v.k === u.k) return;
            for (var b = 1; b < v.p.length; b++) {
              var d = Math.abs(v.p[b][0] - v.p[b - 1][0]) < 1 ? 0 : 1;
              if (c === d) continue;
              var x = c ? v.p[b][0] : u.p[a][0],
                y = c ? u.p[a][1] : v.p[b][1],
                on = function (p, q, r, z) { return z >= Math.min(p[r], q[r]) - 1 && z <= Math.max(p[r], q[r]) + 1; };
              if (on(u.p[a - 1], u.p[a], 1 - c, c ? x : y) && on(v.p[b - 1], v.p[b], 1 - d, d ? x : y)) cross[[u.k, v.k].sort().join("|") + Math.round(x) + "," + Math.round(y)] = 1;
            }
          });
        }
        walk(u.p, function (s, e) {
          if (e && !used[u.k + e]) { used[u.k + e] = 1; len++; }
        });
      });
      got.cross = Object.keys(cross).length;
      got.bends = Object.keys(bend).length;
      return got.n * 60 + got.cross * 16 + got.bends * 5 + len;
    }
    rest.sort(near);
    /* 引く順を変えた案を作り、いちばんすっきりした引き方を使う。重なった線は、次の案で先に引く */
    var base = [edge, spot, mouth],
      names = Object.keys(packs).sort(),
      least = null;
    [1, 0].forEach(function (first) {
      [0, 1].forEach(function (turned) {
        if (turned && (!first || names.length < 2 || !least.cross)) return; /* 交差が無ければ、ほかの案は要らない */
        var line = rest.slice();
        for (var turn = 0; turn < 2 || (turn < 5 && least.n); turn++) {
          edge = same(base[0]);
          spot = same(base[1]);
          mouth = doors(base[2]);
          var got = { n: 0, raw: {} },
            hit = [],
            lead = turned ? names.slice().reverse() : names;
          if (first) lead.forEach(function (k) { trunk(k, got); });
          line.forEach(function (j) {
            var a = nodes[links[j].a],
              b = nodes[links[j].b],
              raw = search(a, b),
              n = shared(raw);
            if (n) hit.push(j);
            got.n += n;
            got.raw[j] = raw;
            lay(raw);
            plug(a, raw[0]);
            plug(b, raw[raw.length - 1]);
          });
          if (!first) lead.forEach(function (k) { trunk(k, got); });
          got.score = mess(got);
          if (!least || got.score < least.score) least = got;
          if (!hit.length) break;
          line = hit.concat(line.filter(function (j) { return hit.indexOf(j) < 0; }));
        }
      });
    });
    Object.keys(least.raw).forEach(function (j) {
      links[j].raw = least.raw[j];
      links[j].auto = true;
    });
    board.mess = { cross: least.cross, bends: least.bends, score: least.score };
    center(nodes, links, board, ties);

    function search(a, b) {
      var cost = {},
        from = {},
        heap = [],
        ends = {},
        best = null,
        low = 1e9,
        far = a.isle || b.isle ? whole : inner;
      function push(c, s) {
        heap.push([c, s]);
        var i = heap.length - 1;
        while (i && heap[(i - 1) >> 1][0] > heap[i][0]) {
          var u = (i - 1) >> 1,
            t = heap[u];
          heap[u] = heap[i];
          heap[i] = t;
          i = u;
        }
      }
      function pop() {
        var top = heap[0],
          e = heap.pop();
        if (heap.length) {
          heap[0] = e;
          var i = 0;
          for (;;) {
            var m = i,
              l = 2 * i + 1;
            if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
            if (l + 1 < heap.length && heap[l + 1][0] < heap[m][0]) m = l + 1;
            if (m === i) break;
            var t = heap[m];
            heap[m] = heap[i];
            heap[i] = t;
            i = m;
          }
        }
        return top;
      }
      function inside(g) {
        return g[0] >= far[0] && g[0] <= far[1] && g[1] >= far[2] && g[1] <= far[3];
      }
      function start(n, q) {
        var k = busy(n, q);
        return q.off * (k ? 0.35 : 8) + free(n, q.p) * 25 + k * 8;
      }
      ports(b).forEach(function (q) {
        if (!inside(q.g) || wall[id(q.g[0], q.g[1])] !== undefined) return;
        /* 口の前で曲がって入ってもよい。盤と島の間は狭く、まっすぐ向かう幅が無い */
        for (var t = 0; t < 4; t++) if (t !== q.d) ends[id(q.g[0], q.g[1]) * 4 + t] = q;
      });
      ports(a).forEach(function (q) {
        if (!inside(q.g) || wall[id(q.g[0], q.g[1])] !== undefined) return;
        if (tree && tree.port && tree.port !== q.p + "") return;
        var s = id(q.g[0], q.g[1]) * 4 + q.d,
          c = start(a, q);
        if (cost[s] === undefined || c < cost[s]) {
          cost[s] = c;
          from[s] = { port: q };
          push(c, s);
        }
      });
      while (heap.length) {
        var top = pop(),
          s = top[1];
        if (top[0] > cost[s] + 1e-9) continue;
        if (top[0] >= low) break;
        if (ends[s]) {
          var e = top[0] + start(b, ends[s]) + ((s & 3) === (ends[s].d ^ 1) ? 0 : 3);
          if (e < low) {
            low = e;
            best = s;
          }
        }
        var g = s >> 2,
          d = s & 3,
          x = (g % w) + x0,
          y = Math.floor(g / w) + y0;
        for (var t = 0; t < 4; t++) {
          if (t === (d ^ 1)) continue;
          var nx = x + DIR[t][0],
            ny = y + DIR[t][1];
          if (!inside([nx, ny])) continue;
          var q = id(nx, ny);
          if (wall[q] !== undefined) continue;
          var e2 = Math.min(g, q) + "_" + Math.max(g, q),
            mine = tree && tree.edge[e2],
            c = cost[s] + (mine ? 0.1 : 1) + (t === d ? 0 : 5) + (mine ? 0 : edge[e2] ? 40 : spot[q] && !(tree && tree.spot[q]) ? 14 : 0),
            v = q * 4 + t;
          if (cost[v] === undefined || c < cost[v] - 1e-9) {
            cost[v] = c;
            from[v] = { s: s };
            push(c, v);
          }
        }
      }
      if (best === null && tree && tree.port) {
        /* その口からは行けない所。別の口から出す */
        var held = tree.port;
        tree.port = "";
        best = search(a, b);
        tree.port = held;
        return best;
      }
      if (best === null)
        return [
          [a.x, a.y],
          [b.x, b.y],
        ];
      var pts = [ends[best].p],
        z = best;
      for (;;) {
        var u = z >> 2;
        pts.push([((u % w) + x0) * G, (Math.floor(u / w) + y0) * G]);
        if (from[z].port) {
          pts.push(from[z].port.p);
          break;
        }
        z = from[z].s;
      }
      pts.reverse();
      return pts.filter(function (p, i) {
        if (!i || i === pts.length - 1) return true;
        var o = pts[i - 1],
          n = pts[i + 1];
        return Math.abs((p[0] - o[0]) * (n[1] - o[1]) - (p[1] - o[1]) * (n[0] - o[0])) > 1e-6;
      });
    }
  }
  /* wide … 配置を変える間。四方の縁の孔を全部見せるので、盤をその分まで広げる（線は、使っている縁までで引く） */
  function arrange(model, board, wide) {
    board = fresh(board);
    var nodes = model.nodes,
      b = place(nodes, model.links, board && board.area);
    model.ties = Object.keys(nodes)
      .filter(function (i) {
        return nodes[nodes[i].bond || nodes[i].mate];
      })
      .map(function (i) {
        return { a: i, b: nodes[i].bond || nodes[i].mate };
      });
    route(nodes, model.links, b, model.ties);
    if (wide) ["e", "w", "n", "s"].forEach(b.rim);
    b.pile();
    b.o = { x0: Math.min(b.o.x0, b.x0), x1: Math.max(b.o.x1, b.x1), y0: Math.min(b.o.y0, b.y0), y1: Math.max(b.o.y1, b.y1) };
    delete b.rim;
    delete b.pile;
    return b;
  }
  return { D: D, AREA: AREA, LIMIT: LIMIT, arrange: arrange, slots: slots, fits: fits, pos: pos, goodArea: goodArea, fresh: fresh, OUT: OUT };
})();
