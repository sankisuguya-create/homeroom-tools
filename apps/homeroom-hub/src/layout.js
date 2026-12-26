/* アプリの置き場と、線の通り道を決める。画面に触らない。
   図は1マス D の碁盤。線は D/10 刻みの細かい碁盤の上を、直角にだけ曲がって通る。
   置き場の決まっているアプリは動かさない（先生は位置で覚えるため）。新しいアプリは、つながる相手に近い空きに入れる */
var HubLayout = (function () {
  var D = 285,
    G = D / 10,
    ROW = 192;
  function size(n) {
    return n.big ? 236 : n.tool ? 116 : 150;
  }
  function put(n, cell) {
    n.cell = cell;
    n.w = size(n);
    if (n.tool) {
      n.x = 2 * D + cell[0] * ROW;
      n.y = (cell[1] - 1.5) * ROW;
    } else {
      n.x = cell[0] * D;
      n.y = cell[1] * D;
    }
  }

  function place(nodes, links) {
    var used = {},
      tools = {},
      later = [];
    function key(c) {
      return c[0] + "," + c[1];
    }
    function ok(c, tool) {
      return (
        Array.isArray(c) &&
        c.length === 2 &&
        c.every(Number.isInteger) &&
        (tool ? c[0] >= 0 && c[0] < 8 && c[1] >= 0 && c[1] < 4 : c[0] >= -8 && c[0] <= 1 && Math.abs(c[1]) <= 2)
      );
    }
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id],
        map = n.tool ? tools : used;
      if (ok(n.cell, n.tool) && !map[key(n.cell)]) {
        map[key(n.cell)] = id;
        put(n, n.cell);
      } else later.push(id);
    });
    later.forEach(function (id) {
      var n = nodes[id],
        best = null,
        low = 1e9;
      if (n.tool) {
        for (var i = 0; i < 32 && !best; i++) {
          var t = [i >> 2, i % 4];
          if (!tools[key(t)]) best = t;
        }
        best = best || [8, 0];
        tools[key(best)] = id;
        put(n, best);
        return;
      }
      var mates = [];
      Object.keys(links).forEach(function (j) {
        var l = links[j],
          o = l.a === id ? l.b : l.b === id ? l.a : "";
        if (o && nodes[o].w) mates.push(nodes[o]);
      });
      for (var x = 1; x >= -8; x--)
        for (var y = -2; y <= 2; y++) {
          if (used[x + "," + y]) continue;
          var c = mates.length ? 0 : (Math.abs(x) + Math.abs(y)) * 0.4;
          mates.forEach(function (m) {
            c += Math.abs(m.x / D - x) + Math.abs(m.y / D - y);
          });
          c += Math.max(0, -2 - x) * 1.6 + Math.max(0, Math.abs(y) - 1) * 3 + Math.abs(x) * 0.01;
          if (c < low - 1e-6) {
            low = c;
            best = [x, y];
          }
        }
      best = best || [-9, 0];
      used[key(best)] = id;
      put(n, best);
    });
    var b = { x0: -D, x1: D, y0: -D, y1: D };
    Object.keys(nodes).forEach(function (id) {
      var n = nodes[id],
        y = n.tool ? 3 : 0;
      b.x0 = Math.min(b.x0, n.x);
      b.x1 = Math.max(b.x1, n.x);
      b.y0 = Math.min(b.y0, n.y + y);
      b.y1 = Math.max(b.y1, n.y - y);
    });
    return { x0: b.x0 - 96, x1: b.x1 + 96, y0: b.y0 - 106, y1: b.y1 + 106 };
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
  var DIR = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  function route(nodes, links, board) {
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
    function lay(p) {
      /* 通った所を覚えて、次の線が重ならないようにする */
      for (var i = 1; i < p.length; i++) {
        var a = p[i - 1],
          b = p[i],
          len = Math.hypot(b[0] - a[0], b[1] - a[1]),
          m = Math.max(1, Math.round(len / G)),
          was = null;
        for (var j = 0; j <= m; j++) {
          var s = id(Math.round((a[0] + ((b[0] - a[0]) * j) / m) / G), Math.round((a[1] + ((b[1] - a[1]) * j) / m) / G));
          spot[s] = 1;
          if (was !== null && was !== s) edge[Math.min(was, s) + "_" + Math.max(was, s)] = 1;
          was = s;
        }
      }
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
      if (clear(l.path, a, b)) {
        l.raw = l.path;
        lay(l.raw);
        plug(a, l.raw[0]);
        plug(b, l.raw[l.raw.length - 1]);
      } else rest.push(j);
    });
    function gapOf(l) {
      var a = nodes[l.a],
        b = nodes[l.b];
      return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    }
    rest.sort(function (p, q) {
      return gapOf(links[p]) - gapOf(links[q]) || (p < q ? -1 : 1);
    });
    rest.forEach(function (j) {
      var l = links[j];
      l.raw = search(nodes[l.a], nodes[l.b]);
      l.auto = true;
      lay(l.raw);
      plug(nodes[l.a], l.raw[0]);
      plug(nodes[l.b], l.raw[l.raw.length - 1]);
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
        return q.off * 0.35 + free(n, q.p) * 25;
      }
      ports(b).forEach(function (q) {
        if (inside(q.g) && wall[id(q.g[0], q.g[1])] === undefined) ends[id(q.g[0], q.g[1]) * 4 + (q.d ^ 1)] = q;
      });
      ports(a).forEach(function (q) {
        if (!inside(q.g) || wall[id(q.g[0], q.g[1])] !== undefined) return;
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
          var c = cost[s] + 1 + (t === d ? 0 : 3) + (edge[Math.min(g, q) + "_" + Math.max(g, q)] ? 40 : spot[q] ? 4 : 0),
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
  function arrange(model) {
    var b = place(model.nodes, model.links);
    route(model.nodes, model.links, b);
    return b;
  }
  return { D: D, arrange: arrange };
})();
