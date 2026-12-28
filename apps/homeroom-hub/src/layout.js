/* アプリの置き場と、線の通り道を決める。画面に触らない。
   図は1マス D の碁盤。線は D/10 刻みの細かい碁盤の上を、直角にだけ曲がって通る。
   置き場の決まっているアプリは動かさない（先生は位置で覚えるため。動かすのは先生だけ）。新しいアプリは、つながる相手に近い空きに入れる */
var HubLayout = (function () {
  var D = 285,
    G = D / 10,
    ROW = 150 /* 段の細かい列の、段の間 */,
    MID = 2 /* その列の、まん中の段 */,
    LANE = 2 * G /* 右端の小さなノードと、その左の列との間。線が1本は通れる幅 */,
    GAP = 58 /* 盤と、横に並ぶガラスの島との間。橋が渡り、ほかの線も2本は通れる */,
    RIM = 10 /* 島の、ノードのまわりの縁 */,
    BAND = 124 /* 盤の手前の長い辺に置く、きょうの帯の奥行き */;
  function size(n, cell) {
    return n.paste ? 84 : n.tool || (cell && cell[0] === FINE) ? 116 : 150;
  }
  /* 盤の範囲 [左の列, 右の列, 上の段, 下の段]。横2の列だけは、道具を多く並べられるように段が細かい */
  var AREA = [-2, 2, -1, 1],
    FINE = 2,
    LIMIT = [-8, 8, -4, 4];
  function pos(c) {
    return [c[0] * D, c[0] === FINE ? (c[1] - MID) * ROW : c[1] * D];
  }
  /* 横2の列で、盤の縦の範囲に収まる段の番号 */
  function fine(a) {
    var out = [];
    for (var j = -12; j <= 15; j++) if ((j - MID) * ROW - 75 >= a[2] * D - 96 && (j - MID) * ROW + 75 <= a[3] * D + 96) out.push(j);
    return out;
  }
  function slots(a) {
    var out = [];
    for (var x = a[0]; x <= a[1]; x++) {
      if (x === FINE)
        fine(a).forEach(function (y) {
          out.push([x, y]);
        });
      else for (var y = a[2]; y <= a[3]; y++) out.push([x, y]);
    }
    return out;
  }
  /* そこが、置ける場所か */
  function fits(c, a) {
    if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isInteger)) return false;
    if (c[0] < a[0] || c[0] > a[1]) return false;
    return c[0] === FINE ? fine(a).indexOf(c[1]) >= 0 : c[1] >= a[2] && c[1] <= a[3];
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
  function put(n, cell) {
    var p = pos(cell);
    n.cell = cell;
    n.w = size(n, cell);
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
    /* 盤の右端に並ぶ小さなノードと、その相手（手で写すアプリ）。相手は盤の外の島に置くので、碁盤の置き場を持たない */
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
      if (n.tool) {
        /* 道具：道具の列の空き → その右の列 */
        var rows = fine([0, 0, Math.min(-1, a[2]), Math.max(1, a[3])]).map(function (y) {
          return [FINE, y];
        });
        for (var u = 3; u <= LIMIT[1]; u++) for (var v = a[2]; v <= a[3]; v++) rows.push([u, v]);
        best = rows.filter(function (c) {
          return !used[key(c)];
        })[0];
      }
      var mates = [];
      Object.keys(links).forEach(function (j) {
        var l = links[j],
          o = l.a === id ? l.b : l.b === id ? l.a : "";
        if (o && nodes[o].w) mates.push(nodes[o]);
      });
      if (!best)
        for (var x = Math.max(1, a[1]); x >= LIMIT[0]; x--)
          for (var y = Math.min(-2, a[2]); y <= Math.max(2, a[3]); y++) {
            if (x === FINE || used[x + "," + y]) continue;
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
      if (c[0] !== FINE) {
        a[2] = Math.min(a[2], c[1]);
        a[3] = Math.max(a[3], c[1]);
      } else
        while (fine(a).indexOf(c[1]) < 0 && a[3] - a[2] < 12) {
          if (c[1] < MID) a[2]--;
          else a[3]++;
        }
    });
    var b = { x0: a[0] * D - 96, x1: a[1] * D + 96, y0: a[2] * D - 106, y1: a[3] * D + 106, area: a };
    b.x2 = b.x1;
    if (!pets.length) return b;
    /* 小さなノードは、先生が選んだ段へ。ふさがっている・盤に無い段なら、上から空いている段へ。相手の島は、その真横 */
    while (fine(a).length < pets.length) a[3]++;
    b.y1 = a[3] * D + 106;
    b.edge = a[1] * D + size({ tool: a[1] === FINE }) / 2 + LANE + 42;
    b.x1 = b.edge + 42 + 10;
    b.x2 = b.x1;
    b.rows = fine(a);
    var taken = {};
    [true, false].forEach(function (set) {
      pets.forEach(function (id) {
        var n = nodes[id],
          m = nodes[n.beside],
          free = function (r) {
            return b.rows.indexOf(r) >= 0 && !taken[r];
          };
        if (n.row !== undefined || (set && !free(n.want))) return;
        n.row = set ? n.want : b.rows.filter(free)[0];
        taken[n.row] = true;
        n.cell = null;
        n.w = size(n);
        n.x = b.edge;
        n.y = (n.row - MID) * ROW;
        if (!m) return;
        m.cell = null;
        m.w = 116;
        m.rim = RIM;
        m.x = b.x1 + GAP + RIM + 58;
        m.y = n.y;
        b.x2 = m.x + 58 + RIM + 6;
      });
    });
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
        i0 = Math.ceil((mid - h + 18) / G),
        i1 = Math.floor((mid + h - 18) / G);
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
        if (x0 < board.x0 + 10 || x1 > board.x2 - 10 || y0 < board.y0 + 10 || y1 > board.y1 - 10) return true;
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
          return o !== l && !(o.feed && l.feed) && lap(next, o.raw) > Math.max(6, lap(l.raw, o.raw) + 0.5);
        })
      );
    }
    Object.keys(sides).forEach(function (k) {
      if (sides[k].ends.some(function (e) { return nodes[e.l.b].beside === e.l.a; })) return; /* 橋の着く辺は動かさない */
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
    var x0 = Math.ceil((board.x0 + 12) / G),
      x1 = Math.floor((board.x2 - 12) / G),
      inner = Math.floor((board.x1 - 12) / G) /* 島のアプリへの線だけが、盤の外へ出られる */,
      y0 = Math.ceil((board.y0 + 12) / G),
      y1 = Math.floor((board.y1 - 12) / G);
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
      feeds = [];
    Object.keys(links).forEach(function (j) {
      var l = links[j],
        a = nodes[l.a],
        b = nodes[l.b];
      if (l.quiet) return;
      if (l.feed) {
        feeds.push(j);
        return;
      }
      var side = b.beside === l.a && [-1, 0]; /* 島から、真横の小さなノードへ */
      if (side || clear(l.path, a, b)) {
        l.raw = side
          ? [
              [a.x + side[0] * (a.w / 2 + 9), a.y + side[1] * (a.w / 2 + 9)],
              [b.x - side[0] * (b.w / 2 + 9), b.y - side[1] * (b.w / 2 + 9)],
            ]
          : l.path;
        lay(l.raw);
        plug(a, l.raw[0]);
        plug(b, l.raw[l.raw.length - 1]);
      } else rest.push(j);
    });
    /* 同じアプリの2画面を結ぶ線。横に並んでいれば真っすぐ、離れていれば、ほかの線と同じように道を探す */
    ties.forEach(function (t) {
      var a = nodes[t.a],
        b = nodes[t.b],
        s = Math.sign(b.x - a.x);
      t.raw = [
        [a.x + s * (a.w / 2 + 9), a.y],
        [b.x - s * (b.w / 2 + 9), b.y],
      ];
      if (a.y !== b.y || Math.abs(a.x - b.x) !== D || !clear(t.raw, a, b)) t.raw = search(a, b);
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
    /* 名簿の線：1つの口から出た幹を、できるだけ一緒に通ってから分かれる */
    tree = { edge: {}, spot: {}, port: "" };
    feeds.sort(near).forEach(function (j) {
      var l = links[j],
        z;
      l.raw = search(nodes[l.a], nodes[l.b]);
      l.auto = true;
      z = l.raw.length - 1;
      if (tree.port !== l.raw[0] + "") plug(nodes[l.a], l.raw[0]);
      tree.port = l.raw[0] + "";
      walk(l.raw, function (s, e) {
        tree.spot[s] = 1;
        if (e) tree.edge[e] = 1;
      });
      lay(l.raw);
      plug(nodes[l.b], l.raw[z]);
    });
    tree = null;
    rest.sort(near);
    /* 1本ずつ引く。先に引いた線と重なったら、重なった線を先頭にして引き直し、重なりの一番少ない引き方を使う */
    function same(o) {
      return Object.assign({}, o);
    }
    function doors() {
      var o = {};
      Object.keys(mouth).forEach(function (i) {
        o[i] = mouth[i].slice();
      });
      return o;
    }
    var base = [edge, spot, mouth],
      least = null;
    for (var turn = 0; turn < 5 && (!least || least.n); turn++) {
      edge = same(base[0]);
      spot = same(base[1]);
      mouth = base[2];
      mouth = doors();
      var got = { n: 0, raw: {} },
        hit = [];
      rest.forEach(function (j) {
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
      if (!least || got.n < least.n) least = got;
      rest = hit.concat(
        rest.filter(function (j) {
          return hit.indexOf(j) < 0;
        }),
      );
    }
    rest.forEach(function (j) {
      links[j].raw = least.raw[j];
      links[j].auto = true;
    });
    center(nodes, links, board, ties);

    function search(a, b) {
      var cost = {},
        from = {},
        heap = [],
        ends = {},
        best = null,
        low = 1e9,
        far = a.isle || b.isle ? x1 : inner;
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
        return g[0] >= x0 && g[0] <= far && g[1] >= y0 && g[1] <= y1;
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
          if (nx < x0 || nx > far || ny < y0 || ny > y1) continue;
          var q = id(nx, ny);
          if (wall[q] !== undefined) continue;
          var e2 = Math.min(g, q) + "_" + Math.max(g, q),
            mine = tree && tree.edge[e2],
            c = cost[s] + (mine ? 0.1 : 1) + (t === d ? 0 : 3) + (mine ? 0 : edge[e2] ? 40 : spot[q] && !(tree && tree.spot[q]) ? 4 : 0),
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
  function arrange(model, board) {
    var nodes = model.nodes,
      b = place(nodes, model.links, board && board.area);
    model.ties = Object.keys(nodes)
      .filter(function (i) {
        return nodes[i].bond && nodes[nodes[i].bond];
      })
      .map(function (i) {
        return { a: i, b: nodes[i].bond };
      });
    route(nodes, model.links, b, model.ties);
    /* きょうの帯：線の通らない所に置くため、線を引いた後で、盤を手前へ延ばす */
    b.band = { x0: b.x0 + 26, x1: b.x1 - 26, y0: b.y1 + 6, y1: b.y1 + 6 + BAND };
    b.y1 += BAND + 32;
    return b;
  }
  return { D: D, FINE: FINE, AREA: AREA, LIMIT: LIMIT, arrange: arrange, slots: slots, fits: fits, pos: pos, goodArea: goodArea };
})();
