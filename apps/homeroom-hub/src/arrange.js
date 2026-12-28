/* 配置を変える：アプリを押すと孔から抜け、移す先の孔を押すと、そこへ運ばれてはまる（引きずってもよい）。盤の端の＋と－で広さを変える。
   脇に付く小さなノード（名簿・時間割）も同じように抜いて、相手の上下左右の孔へ移す。
   線は、動かすたびに layout.js が引き直す。保存するまでは、この画面の中だけの変更 */
function inset() { /* 端の＋－と、下の帯のために空ける幅。[上, 右, 下, 左] */
  return [56, 56, ($("bar") ? $("bar").offsetHeight : 64) + 76, 56];
}
/* 小さなノードを付けられる側の孔まで含めた、盤の中央からの広がり [横, 縦] */
function reach() {
  var cx = (BOARD.x0 + BOARD.x1) / 2, cy = (BOARD.y0 + BOARD.y1) / 2, x = 0, y = 0;
  Object.keys(NODES).forEach(function (i) {
    var m = NODES[NODES[i].beside]; if (!NODES[i].paste || !m) return;
    Object.keys(HubLayout.SIDES).forEach(function (w) { var v = HubLayout.SIDES[w]; if (!HubLayout.room(NODES, i, w)) return; x = Math.max(x, Math.abs(m.x + v[0] * HubLayout.SIDE - cx) + 58); y = Math.max(y, Math.abs(m.y + v[1] * HubLayout.SIDE - cy) + 58); });
  });
  return [x, y];
}
function seats() { /* いま図にある全部の置き場。しまってあるアプリの分も、覚えたまま残す */
  var at = {}, old = (arr.board && arr.board.at) || {};
  Object.keys(old).forEach(function (i) { at[i] = old[i]; });
  Object.keys(NODES).forEach(function (i) { if (NODES[i].cell) at[NODES[i].spot] = NODES[i].cell; }); /* 脇に付くノードは、置き場を持たない */
  return at;
}
/* 宙に浮いているノード { id: { dx, dy, h いまの置き場からのずれと高さ, q 残りの動き, t0 } } */
var AIR = {}, RISE = 170, CARRY = 200, DROP = 130;
function high(i) { return body(NODES[i]) + 24; } /* 胴が全部、孔の外へ出る高さ */
function air(i, q) {
  var a = AIR[i] = AIR[i] || { dx: 0, dy: 0, h: 0 };
  a.q = q; a.t0 = 0; a.s = null;
  if (calm) { q.forEach(function (s) { ["dx", "dy", "h"].forEach(function (v) { if (s[v] !== undefined) a[v] = s[v]; }); }); a.q = []; if (!a.h) delete AIR[i]; }
  go();
}
function airStep(now) {
  var on = false;
  Object.keys(AIR).forEach(function (i) {
    var a = AIR[i], s = a.q && a.q[0]; if (!NODES[i]) { delete AIR[i]; return; }
    if (!s) { if (!a.h && !a.dx && !a.dy) delete AIR[i]; return; }
    if (!a.s) { a.s = { dx: a.dx, dy: a.dy, h: a.h }; a.t0 = now; }
    var u = Math.min(1, Math.max(0, (now - a.t0) / s.ms)), e = s.fall ? u * u : 1 - Math.pow(1 - u, 3);
    ["dx", "dy", "h"].forEach(function (v) { if (s[v] !== undefined) a[v] = a.s[v] + (s[v] - a.s[v]) * e; });
    if (u >= 1) { a.q.shift(); a.s = null; }
    on = true;
  });
  return on;
}
function drawAir(g) {
  Object.keys(AIR).sort(byDepth).forEach(function (i) {
    var n = NODES[i], a = AIR[i]; if (!n) return; n.x += a.dx; n.y += a.dy; block(g, i, Math.max(0.01, a.h)); n.x -= a.dx; n.y -= a.dy;
  });
}
/* 作り直す前と後で場所の変わったノードを、前の場所から抜いて、運んで、はめる */
function spots() { var o = {}; Object.keys(NODES).forEach(function (i) { var n = NODES[i], a = AIR[i] || { dx: 0, dy: 0, h: 0 }; o[i] = [n.x + a.dx, n.y + a.dy, a.h, n.x, n.y]; }); return o; }
function carry(was) {
  Object.keys(NODES).forEach(function (i) {
    var n = NODES[i], w = was[i]; if (!w || (n.x === w[3] && n.y === w[4])) return;
    AIR[i] = { dx: w[0] - n.x, dy: w[1] - n.y, h: w[2] };
    air(i, (w[2] < high(i) - 1 ? [{ h: high(i), ms: RISE }] : []).concat([{ dx: 0, dy: 0, ms: CARRY }, { h: 0, ms: DROP, fall: 1 }]));
  });
}
/* 選んだ物を抜き、選ぶのをやめた物を元の孔へ戻す */
function hand() {
  if (arr.up === arr.pick) return;
  var a = arr.up && AIR[arr.up]; if (a && (!a.q || !a.q.some(function (s) { return s.h === 0; }))) air(arr.up, [{ dx: 0, dy: 0, h: 0, ms: 160, fall: 1 }]);
  if (arr.pick) air(arr.pick, [{ h: high(arr.pick), ms: RISE }]);
  arr.up = arr.pick;
}
function sides() { var o = {}, s = (arr.board && arr.board.side) || {}; Object.keys(s).forEach(function (i) { o[i] = s[i]; }); return o; }
function sum(b) { return JSON.stringify([b.area, Object.keys(b.side || {}).sort().map(function (i) { return [i, b.side[i]]; }), Object.keys(b.at).sort().map(function (i) { return [i, b.at[i]]; })]); }
function changes() {
  var n = 0, w = arr.first;
  Object.keys(arr.board.at).forEach(function (i) { if (String(arr.board.at[i]) !== String(w.at[i])) n++; });
  Object.keys(NODES).forEach(function (i) { if (NODES[i].at && NODES[i].at !== arr.was[i]) n++; });
  return n + (String(arr.board.area) !== String(w.area) ? 1 : 0);
}
function heads(v) { ["home", "reg", "cfg", "now"].forEach(function (i) { $(i).disabled = v; }); }

function arrangeOn() {
  sel = open = hover = hot = null; leaving = false;
  arr = { board: BOOT.board, pick: null, say: "" };
  arr.board = { area: BOARD.area.slice(), at: seats(), side: (BOOT.board && BOOT.board.side) || {} };
  arr.was = {}; Object.keys(NODES).forEach(function (i) { arr.was[i] = NODES[i].at; });
  arr.first = JSON.parse(JSON.stringify(arr.board));
  $("lay").hidden = false; heads(true); bar();
  rebuild(); fly(); if (tw >= 1) grid();
  $("bar").querySelector("button").focus({ preventScroll: true });
}
function arrangeOff(say) {
  arr = null; AIR = {}; $("lay").hidden = true; $("lay").innerHTML = ""; heads(false);
  rebuild(); fly(); if (say) toast(say); $("cfg").focus({ preventScroll: true });
}
function arrangeEsc() { if (arr.busy) return; if (arr.pick) { arr.pick = null; grid(); } else if (!changes()) arrangeOff(); else { arr.say = "変更を保存するか、やめるかを選んでください"; bar(); } }

/* 変えた配置で、図と線を作り直す */
function relay(board) {
  var was = spots();
  arr.board = board; arr.say = ""; rebuild();
  arr.board = { area: BOARD.area.slice(), at: seats(), side: sides() }; carry(was); fly(true); grid();
}
function same(a, b) { return a[0] === b[0] && a[1] === b[1]; }
function sitting(c) { return Object.keys(NODES).filter(function (i) { return NODES[i].cell && same(NODES[i].cell, c); })[0] || ""; }
/* id を c へ移せるか。先にほかのアプリがいれば入れ替えるので、相手が元の場所に入るかも見る */
function canGo(id, c) {
  var o = sitting(c), a = arr.board.area;
  return !NODES[id].paste && HubLayout.fits(c, a) && (!o || HubLayout.fits(NODES[id].cell, a));
}
function moveTo(id, c) {
  var o = sitting(c), at = seats(), was = NODES[id].cell;
  arr.pick = null;
  if (same(was, c)) { grid(); return; }
  if (!canGo(id, c)) { grid(); return; }
  at[NODES[id].spot] = c; if (o) at[NODES[o].spot] = was;
  relay({ area: arr.board.area, at: at, side: sides() });
  var b = $("lay").querySelector('[data-app="' + id + '"]'); if (b) b.focus({ preventScroll: true });
}
/* 小さなノードを、相手の上下左右の w（n・e・s・w）へ移す */
function sideTo(id, w) { var s = sides(); s[id] = w; arr.pick = null; relay({ area: arr.board.area, at: seats(), side: s }); var b = $("lay").querySelector('[data-pet="' + id + '"]'); if (b) b.focus({ preventScroll: true }); }
var WAYS = { n: "上", e: "右", s: "下", w: "左" };
/* 端 e（0左 1右 2上 3下）を、by だけ外へ動かした広さ。できない時は null */
function widened(e, by) {
  var a = arr.board.area.slice(); a[e] += (e % 2 ? 1 : -1) * by;
  return HubLayout.goodArea(a) && Object.keys(NODES).every(function (i) { return !NODES[i].cell || HubLayout.fits(NODES[i].cell, a); }) ? a : null;
}

/* 保存の返事を待つ間は、盤を触れなくする。待つ間に動かした分が、保存されないまま消えるため */
function hold(v) { arr.busy = v; $("lay").inert = v; if (v) grab1 = null; }
function bar() {
  if (arr.busy) return;
  var n = changes(), b = $("bar"), t = arr.say || (arr.pick ? "「" + name(arr.pick) + (NODES[arr.pick].paste ? "」を付ける側の孔を押してください" : "」を移す先の孔を押してください。アプリの上なら入れ替わります") : n ? "変更 " + n + "件（まだ保存していません）" : "動かす物を押すと孔から抜けます。移す先の孔を押してください。端の＋と－で広さを変えます");
  if (!b) {
    b = document.createElement("div"); b.id = "bar";
    b.innerHTML = '<p role="status"></p><button type="button" data-do="first">はじめの配置</button><button type="button" data-do="quit">やめる</button><button type="button" class="main" data-do="save">保存する</button>';
    $("lay").appendChild(b);
  }
  b.querySelector("p").textContent = t; b.querySelector("[data-do=save]").disabled = !n;
}
/* 盤の上の間隔 [横, 縦] を、画面の間隔に直す（盤は、画面に対して0度か90度） */
function onScreen(x, y) { return Math.abs(C) > 0.5 ? [x * k, y * k * ST] : [y * k, x * k * ST]; }
/* 置き場 c の上に、脇の小さなノードがかぶっているか（いま持っているアプリの連れは、一緒に動くので数えない） */
function covered(c) {
  var p = HubLayout.pos(c), h = c[0] === HubLayout.FINE ? 58 : 75;
  return !sitting(c) && Object.keys(NODES).some(function (i) { var n = NODES[i]; return n.paste && n.beside !== arr.pick && Math.max(Math.abs(n.x - p[0]), Math.abs(n.y - p[1])) < h + 46; });
}
/* 盤の上に、押せる場所を並べる。絵（孔・駒）は図の側が描き、ここは押す所と名前だけ */
function grid() {
  if (!arr || tw < 1) return;
  setCam(); hand(); bar();
  var lay = $("lay"), a = arr.board.area, h = "", f = document.activeElement, small = arr.pick && NODES[arr.pick].paste, key = f && lay.contains(f) && (f.dataset.app ? '[data-app="' + f.dataset.app + '"]' : f.dataset.pet ? '[data-pet="' + f.dataset.pet + '"]' : f.dataset.edge ? '[data-edge="' + f.dataset.edge + '"]' : "");
  [].slice.call(lay.children).forEach(function (e) { if (e.id !== "bar") e.remove(); });
  arr.pits = [];
  var all = []; /* 押す所 { q 画面の点, w, h, html(style) } */
  function spot(p, n, html, off) { var s = onScreen(n, n), q = P(p[0], p[1], 0); all.push({ q: q, w: Math.max(44, s[0]), h: Math.max(44, s[1]), html: html, off: off }); }
  HubLayout.slots(a).forEach(function (c) {
    if (covered(c) || (small && !sitting(c))) return; /* 小さなノードを持っている間は、アプリの空きの孔を閉じ、付けられる側だけを見せる */
    var i = sitting(c), p = HubLayout.pos(c), fine = c[0] === HubLayout.FINE, n = (i ? NODES[i].w : fine ? 116 : 150) + 14, on = arr.pick === i && i,
      no = arr.pick && !on && !canGo(arr.pick, c), where = "左から" + (c[0] - a[0] + 1) + "列目、上から" + (HubLayout.slots(a).filter(function (z) { return z[0] === c[0] && z[1] < c[1]; }).length + 1) + "段目";
    if (!i || on) arr.pits.push({ x: p[0], y: p[1], w: i ? NODES[i].w : fine || (arr.pick && NODES[arr.pick].tool) ? 116 : 150, hot: arr.pick && !on && !no });
    spot(p, n, function (st, w) { return '<button type="button" class="cell' + (i ? " has" : "") + (w < 62 ? " tight" : "") + '" data-cell="' + c + '"' + (i ? ' data-app="' + i + '" aria-pressed="' + !!on + '"' : "") + (no ? " disabled" : "") + ' aria-label="' + (i ? esc(name(i)) + "（" + where + "）" : where + "の空きの孔") + '"' + st + (i ? "<span>" + esc(name(i)) + "</span>" : "") + "</button>"; }, no);
  });
  /* 脇の小さなノードと、それを持っている時の、ほかの側の孔 */
  Object.keys(NODES).forEach(function (i) {
    var n = NODES[i], m = NODES[n.beside]; if (!n.paste || !m) return;
    Object.keys(WAYS).forEach(function (w) {
      var here = n.at === w; if (!here && (arr.pick !== i || !HubLayout.room(NODES, i, w))) return;
      var v = HubLayout.SIDES[w], p = [m.x + v[0] * HubLayout.SIDE, m.y + v[1] * HubLayout.SIDE];
      if (!here) arr.pits.push({ x: p[0], y: p[1], w: 84, hot: true });
      spot(p, 92, function (st) { return '<button type="button" class="cell pet' + (here ? " has" : "") + '" ' + (here ? 'data-pet="' + i + '" aria-pressed="' + (arr.pick === i) + '" title="' + esc(n.name) + '" aria-label="' + esc(n.name) + "（" + esc(m.name) + "の" + WAYS[w] + '）"' : 'data-side="' + w + '" aria-label="' + esc(m.name) + "の" + WAYS[w] + 'の孔"') + (here && arr.pick && arr.pick !== i ? " disabled" : "") + st + "</button>"; });
    });
  });
  /* 狭い窓では44pxが取れない。重なる分だけ、間の広い向きに両方を縮める */
  all.forEach(function (u, x) {
    if (!u.off) all.slice(x + 1).forEach(function (v) { /* 押せない物とは、重なってよい（小さなノードが上に来る） */
      if (v.off) return;
      var dx = Math.abs(u.q[0] - v.q[0]), dy = Math.abs(u.q[1] - v.q[1]), sx = (u.w + v.w) / 2 + 1, sy = (u.h + v.h) / 2 + 1; if (dx >= sx || dy >= sy) return;
      var g = dx / sx > dy / sy ? "w" : "h", d = g === "w" ? dx : dy, r = 2 * (d - 1); /* 大きい方から先に縮める */
      if (u[g] <= r / 2) v[g] = r - u[g]; else if (v[g] <= r / 2) u[g] = r - v[g]; else u[g] = v[g] = r / 2;
    });
  });
  h += all.map(function (o) { return o.html(' style="left:' + (o.q[0] - o.w / 2).toFixed(1) + "px;top:" + (o.q[1] - o.h / 2).toFixed(1) + "px;width:" + o.w.toFixed(1) + "px;height:" + o.h.toFixed(1) + 'px">', o.w); }).join("");
  var mx = (BOARD.x0 + BOARD.x1) / 2, my = (BOARD.y0 + BOARD.y1) / 2, o = P(mx, my, 0);
  [[BOARD.x0, my], [BOARD.x1, my], [mx, BOARD.y0], [mx, BOARD.y1]].forEach(function (m, e) {
    var q = P(m[0], m[1], 0), dx = q[0] - o[0], dy = q[1] - o[1], side = Math.abs(dx) > Math.abs(dy), t = side ? (dx < 0 ? "左" : "右") : dy < 0 ? "上" : "下", u = side ? "列" : "段";
    h += '<div class="edge' + (side ? " v" : "") + '" style="left:' + (q[0] + (side ? Math.sign(dx) * 30 : 0)).toFixed(1) + "px;top:" + (q[1] + (side ? 0 : Math.sign(dy) * (dy > 0 ? 38 : 30))).toFixed(1) + 'px">' +
      [["＋", 1, "に1" + u + "広げる"], ["－", -1, "を1" + u + "縮める"]].map(function (x) { var ok = widened(e, x[1]); return '<button type="button" data-edge="' + e + "," + x[1] + '" aria-label="' + t + x[2] + '" title="' + t + x[2] + (ok || x[1] > 0 ? "" : "（端にアプリがある間は縮められません）") + '"' + (ok ? "" : " disabled") + ">" + x[0] + "</button>"; }).join("") + "</div>";
  });
  lay.insertAdjacentHTML("afterbegin", h);
  if (key) { var z = lay.querySelector(key); if (z && !z.disabled) z.focus({ preventScroll: true }); }
}

/* 引きずる：8px 動いたら、つかんだことにする。離した場所の下にある置き場へ移す */
var grab1 = null, dropped = false; /* dropped：引きずって離した時に続けて届く click だけを無視する印。次に押したら消す（時間では消さない。速く押した分を捨てるため） */
["pointerdown", "keydown"].forEach(function (v) { addEventListener(v, function () { dropped = false; }, true); });
$("lay").addEventListener("pointerdown", function (e) {
  var b = e.target.closest("[data-app],[data-pet]"); if (!b || b.disabled || e.button || grab1) return;
  grab1 = { b: b, id: b.dataset.app || b.dataset.pet, x: e.clientX, y: e.clientY, p: e.pointerId };
});
addEventListener("pointermove", function (e) {
  var g = grab1; if (!g || e.pointerId !== g.p) return;
  var x = e.clientX - g.x, y = e.clientY - g.y;
  if (!g.on) {
    if (Math.hypot(x, y) < 8) return;
    g.on = true; arr.pick = g.id; arr.say = ""; grid(); g.b = $("lay").querySelector('[data-app="' + g.id + '"],[data-pet="' + g.id + '"]'); g.b.classList.add("held");
  }
  g.b.style.transform = "translate(" + x + "px," + y + "px)";
  var a = AIR[g.id], u = x / k, v = y / k / ST; if (a) { a.dx = u * C + v * SN; a.dy = -u * SN + v * C; go(); } /* 抜いた駒が、指について来る */
  var t = under(e); if (t !== g.t) { if (g.t) g.t.classList.remove("into"); if (t) t.classList.add("into"); g.t = t; }
});
function under(e) { var x = document.elementFromPoint(e.clientX, e.clientY), c = x && x.closest("#lay [data-cell],#lay [data-side]"); return c && !c.disabled && !c.classList.contains("held") ? c : null; }
addEventListener("pointerup", function (e) {
  var g = grab1; if (!g || e.pointerId !== g.p) return; grab1 = null;
  if (!g.on || !arr) return;
  dropped = true; var t = under(e); arr.pick = null;
  if (t && t.dataset.side) sideTo(g.id, t.dataset.side); else if (t) moveTo(g.id, t.dataset.cell.split(",").map(Number)); else grid();
});
addEventListener("pointercancel", function () { if (grab1 && grab1.on && arr) { arr.pick = null; grid(); } grab1 = null; });
$("lay").addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b || !arr || arr.busy) return; if (dropped) { dropped = false; return; } var d = b.dataset;
  if (d.side) sideTo(arr.pick, d.side);
  else if (d.pet) { arr.pick = arr.pick === d.pet ? null : d.pet; arr.say = ""; grid(); }
  else if (d.cell) {
    var c = d.cell.split(",").map(Number); arr.say = "";
    if (arr.pick === d.app && d.app) { arr.pick = null; grid(); }
    else if (arr.pick) moveTo(arr.pick, c);
    else if (d.app) { arr.pick = d.app; grid(); }
    else { arr.say = "先に、動かす物を押してください"; bar(); }
  }
  else if (d.edge) { var x = d.edge.split(",").map(Number), a = widened(x[0], x[1]); if (a) relay({ area: a, at: arr.board.at, side: sides() }); }
  else if (d.do === "quit") arrangeOff();
  else if (d.do === "first") { arr.pick = null; relay(null); arr.reset = sum(arr.board); }
  else if (d.do === "save") {
    arr.pick = null; grid(); hold(true); b.disabled = true; busy($("bar").querySelector("p"), "保存しています");
    call("apiSaveBoard", [arr.reset === sum(arr.board) ? null : arr.board], function (r) { hold(false); BOOT = r; arrangeOff("配置を保存しました"); }, function (t) { hold(false); arr.say = "保存できませんでした：" + t; bar(); b.focus({ preventScroll: true }); });
  }
});
