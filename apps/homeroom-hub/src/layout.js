/* アプリの置き場と、線の通り道を決める。画面に触らない。
   図は1マス D の碁盤。線は D/10 刻みの細かい碁盤の上を、直角にだけ曲がって通る。
   置き場の決まっているアプリは動かさない（先生は位置で覚えるため。動かすのは先生だけ）。新しいアプリは、つながる相手に近い空きに入れる */
var HubLayout = (function () {
  var D = 285,
    G = D / 10,
    ROW = 192;
  function size(n) {
    return n.paste ? 84 : n.tool ? 116 : 150;
  }
  /* 盤の範囲 [左の列, 右の列, 上の段, 下の段]。横2の列だけは、道具を多く並べられるように段が細かい */
  var AREA = [-2, 2, -1, 1],
    FINE = 2,
    LIMIT = [-8, 8, -4, 4];
  function pos(c) {
    return [c[0] * D, c[0] === FINE ? (c[1] - 1.5) * ROW : c[1] * D];
  }
  /* 横2の列で、盤の縦の範囲に収まる段の番号 */
  function fine(a) {
    var out = [];
    for (var j = -12; j <= 15; j++) if ((j - 1.5) * ROW - 75 >= a[2] * D - 96 && (j - 1.5) * ROW + 75 <= a[3] * D + 96) out.push(j);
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
    n.w = size(n);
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
    var pets = Object.keys(nodes).filter(function (id) {
      return nodes[id].beside && nodes[nodes[id].beside];
    });
    /* 先生が決めた置き場を先に取る。同じ場所を2つが使う時は、後のアプリを近い空きへ */
    [true, false].forEach(function (set) {
      Object.keys(nodes).forEach(function (id) {
        var n = nodes[id];
        if (!!n.set !== set || pets.indexOf(id) >= 0) return;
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
      if (pets.indexOf(id) >= 0) return;
      a[0] = Math.min(a[0], c[0]);
      a[1] = Math.max(a[1], c[0]);
      if (c[0] !== FINE) {
        a[2] = Math.min(a[2], c[1]);
        a[3] = Math.max(a[3], c[1]);
      } else
        while (fine(a).indexOf(c[1]) < 0 && a[3] - a[2] < 12) {
          if (c[1] < 1.5) a[2]--;
          else a[3]++;
        }
    });
    var b = { x0: a[0] * D - 96, x1: a[1] * D + 96, y0: a[2] * D - 106, y1: a[3] * D + 106, area: a };
    /* 脇に付くノード：相手と隣の列の間。右が板の端なら左、どちらも無ければ板を広げる。
       段の細かい列は上下が詰まっていて、左をふさぐと線の出口が無くなる。その列の左の口は、いつも空けておく */
    pets.forEach(function (id) {
      var n = nodes[id],
        m = nodes[n.beside],
        s = m.cell[0] === FINE - 1 ? -1 : 1;
      n.w = size(n);
      n.cell = null;
      var far = SIDE + n.w / 2 + 12;
      if (s > 0 && m.x + far > b.x1 && m.cell[0] !== FINE && m.x - far >= b.x0) s = -1;
      if (s > 0) b.x1 = Math.max(b.x1, m.x + far);
      else b.x0 = Math.min(b.x0, m.x - far);
      n.x = m.x + s * SIDE;
      n.y = m.y;
    });
    /* 名簿のノードから出て、盤に刺さる線の道：側面 → 刺さる所。隣にアプリがいる時は、段と段の間へ回る。段の間と列の間には、アプリが来ない */
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id];
      if (!n.paste) return;
      var m = nodes[n.beside],
        s = m ? Math.sign(n.x - m.x) : n.x + 130 > b.x1 ? -1 : 1,
        y = null;
      for (var r = -LIMIT[3] - 1; r <= LIMIT[3]; r++) {
        var c = (r + 0.5) * D,
          bad = function (v) {
            return Math.abs(v - n.y) + (v < b.y0 || v > b.y1 ? 1e4 : 0) - (v > n.y ? 1 : 0);
          };
        if (Math.abs(c - n.y) > 84 && (y === null || bad(c) < bad(y))) y = c;
      }
      /* 隣が空いていれば、側面から真っすぐ */
      var end = n.x + s * 158,
        open = Object.keys(nodes).every(function (o) {
          var q = nodes[o];
          return o === id || Math.abs(q.y - n.y) > q.w / 2 + 34 || (q.x - n.x) * s < 0 || (q.x - n.x) * s - q.w / 2 > 158 + 34;
        });
      if (open && end > b.x0 + 34 && end < b.x1 - 34) {
        n.pipe = [
          [n.x + s * (n.w / 2 + 9), n.y],
          [n.x + s * (n.w / 2 + 20), n.y],
          [end, n.y],
        ];
        return;
      }
      n.pipe = [
        [n.x, n.y + Math.sign(y - n.y) * (n.w / 2 + 9)],
        [n.x, y],
        [n.x + s * 98, y],
      ];
      b.x0 = Math.min(b.x0, n.pipe[2][0] - 34);
      b.x1 = Math.max(b.x1, n.pipe[2][0] + 34);
      b.y0 = Math.min(b.y0, y - 34);
      b.y1 = Math.max(b.y1, y + 34);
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
  /* 脇に付くノードと相手の、中心どうしの間。相手からの線が見える分だけ離す */
  var SIDE = 155;
  var DIR = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  /* tree … 裏の配線。1つの口から出た幹を、できるだけ一緒に通ってから分かれる */
  function route(nodes, links, board, ties, tree) {
    var x0 = Math.ceil((board.x0 + 12) / G),
      x1 = Math.floor((board.x1 - 12) / G),
      y0 = Math.ceil((board.y0 + 12) / G),
      y1 = Math.floor((board.y1 - 12) / G);
    var w = x1 - x0 + 1,
      h = y1 - y0 + 1,
      wall = {},
      edge = {},
      spot = {},
      mouth = {};
    function id(x, y) {
      return (y - y0) * w + (x - x0);
    }
    Object.keys(nodes).forEach(function (i) {
      var n = nodes[i],
        r = n.w / 2 + 12;
      for (var x = Math.ceil((n.x - r) / G); x <= (n.x + r) / G; x++)
        for (var y = Math.ceil((n.y - r) / G); y <= (n.y + r) / G; y++) wall[id(x, y)] = i;
    });
    /* 名簿の線の上は、なるべく避ける。ほかに道が無い時だけ横切る */
    var pipe = {};
    if (!tree)
      Object.keys(nodes).forEach(function (i) {
        if (nodes[i].pipe)
          walk(nodes[i].pipe, function (s) {
            pipe[s] = 1;
          });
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
    var rest = [];
    Object.keys(links).forEach(function (j) {
      var l = links[j],
        a = nodes[l.a],
        b = nodes[l.b];
      if (l.quiet) return;
      if (clear(l.path, a, b)) {
        l.raw = l.path;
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
      if (a.y === b.y && Math.abs(a.x - b.x) === D)
        t.raw = [
          [a.x + s * (a.w / 2 + 9), a.y + t.at],
          [b.x - s * (b.w / 2 + 9), b.y + t.at],
        ];
      else t.raw = search(a, b);
      lay(t.raw);
      plug(a, t.raw[0]);
      plug(b, t.raw[t.raw.length - 1]);
    });
    function gapOf(l) {
      var a = nodes[l.a],
        b = nodes[l.b];
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    }
    rest.sort(function (p, q) {
      return gapOf(links[p]) - gapOf(links[q]) || (p < q ? -1 : 1);
    });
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
    for (var turn = 0; turn < (tree ? 1 : 5) && (!least || least.n); turn++) {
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

    function search(a, b) {
      var cost = {},
        from = {},
        heap = [],
        ends = {},
        best = null,
        low = 1e9;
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
        return g[0] >= x0 && g[0] <= x1 && g[1] >= y0 && g[1] <= y1;
      }
      function start(n, q) {
        if (tree) return q.off * 0.35;
        return q.off * 0.35 + free(n, q.p) * 25;
      }
      ports(b).forEach(function (q) {
        if (inside(q.g) && wall[id(q.g[0], q.g[1])] === undefined) ends[id(q.g[0], q.g[1]) * 4 + (q.d ^ 1)] = q;
      });
      ports(a).forEach(function (q) {
        if (!inside(q.g) || wall[id(q.g[0], q.g[1])] !== undefined) return;
        if (tree && mouth[a.id] && mouth[a.id][0] + "" !== q.p + "") return;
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
          var e = top[0] + start(b, ends[s]);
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
          if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
          var q = id(nx, ny);
          if (wall[q] !== undefined) continue;
          var c = cost[s] + (tree && edge[Math.min(g, q) + "_" + Math.max(g, q)] ? 0.1 : 1) + (t === d ? 0 : 3) + (pipe[q] ? 60 : 0) + (tree ? 0 : edge[Math.min(g, q) + "_" + Math.max(g, q)] ? 40 : spot[q] ? 4 : 0),
            v = q * 4 + t;
          if (cost[v] === undefined || c < cost[v] - 1e-9) {
            cost[v] = c;
            from[v] = { s: s };
            push(c, v);
          }
        }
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
        return { a: i, b: nodes[i].bond, at: nodes[i].bondAt };
      });
    route(nodes, model.links, b, model.ties);
    route(nodes, model.feeds, b, [], true); /* 裏の配線。表の線とは別の面なので、重なってよい */
    return b;
  }
  return { D: D, FINE: FINE, AREA: AREA, LIMIT: LIMIT, arrange: arrange, slots: slots, fits: fits, pos: pos, goodArea: goodArea };
})();
