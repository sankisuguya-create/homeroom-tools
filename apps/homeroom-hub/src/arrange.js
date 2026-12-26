/* 配置を変える：真上から見た盤で、アプリを押して移す先を押す（引きずってもよい）。盤の端の＋と－で広さを変える。
   線は、動かすたびに layout.js が引き直す。保存するまでは、この画面の中だけの変更 */
function inset() { /* 端の＋－と、下の帯のために空ける幅。[上, 右, 下, 左] */
  return [56, 56, ($("bar") ? $("bar").offsetHeight : 64) + 76, 56];
}
function seats() { /* いま図にある全部の置き場。しまってあるアプリの分も、覚えたまま残す */
  var at = {}, old = (arr.board && arr.board.at) || {};
  Object.keys(old).forEach(function (i) { at[i] = old[i]; });
  Object.keys(NODES).forEach(function (i) { at[NODES[i].spot] = NODES[i].cell; });
  return at;
}
function sum(b) { return JSON.stringify([b.area, Object.keys(b.at).sort().map(function (i) { return [i, b.at[i]]; })]); }
function changes() {
  var n = 0, w = arr.first;
  Object.keys(arr.board.at).forEach(function (i) { if (String(arr.board.at[i]) !== String(w.at[i])) n++; });
  return n + (String(arr.board.area) !== String(w.area) ? 1 : 0);
}
function heads(v) { ["home", "reg", "cfg", "now"].forEach(function (i) { $(i).disabled = v; }); }

function arrangeOn() {
  sel = open = hover = hot = null; leaving = false;
  arr = { board: BOOT.board, pick: null, say: "" };
  arr.board = { area: BOARD.area.slice(), at: seats() };
  arr.first = JSON.parse(JSON.stringify(arr.board));
  $("lay").hidden = false; heads(true); bar();
  rebuild(); fly(); if (tw >= 1) grid();
  $("bar").querySelector("button").focus({ preventScroll: true });
}
function arrangeOff(say) {
  arr = null; $("lay").hidden = true; $("lay").innerHTML = ""; heads(false);
  rebuild(); fly(); if (say) toast(say); $("cfg").focus({ preventScroll: true });
}
function arrangeEsc() { if (arr.busy) return; if (arr.pick) { arr.pick = null; grid(); } else if (!changes()) arrangeOff(); else { arr.say = "変更を保存するか、やめるかを選んでください"; bar(); } }

/* 変えた配置で、図と線を作り直す */
function relay(board) {
  arr.board = board; arr.say = ""; rebuild();
  arr.board = { area: BOARD.area.slice(), at: seats() }; fly(true); grid();
}
function same(a, b) { return a[0] === b[0] && a[1] === b[1]; }
function sitting(c) { return Object.keys(NODES).filter(function (i) { return same(NODES[i].cell, c); })[0] || ""; }
/* id を c へ移せるか。先にほかのアプリがいれば入れ替えるので、相手が元の場所に入るかも見る */
function canGo(id, c) {
  var o = sitting(c), a = arr.board.area;
  return HubLayout.fits(NODES[id], c, a) && (!o || HubLayout.fits(NODES[o], NODES[id].cell, a));
}
function moveTo(id, c) {
  var o = sitting(c), at = seats(), was = NODES[id].cell;
  arr.pick = null;
  if (same(was, c)) { grid(); return; }
  if (!canGo(id, c)) { arr.say = "「" + name(o && NODES[o].big ? o : id) + "」は大きいので、右の細かい列には置けません"; grid(); return; }
  at[NODES[id].spot] = c; if (o) at[NODES[o].spot] = was;
  relay({ area: arr.board.area, at: at });
  var b = $("lay").querySelector('[data-app="' + id + '"]'); if (b) b.focus({ preventScroll: true });
}
/* 端 e（0左 1右 2上 3下）を、by だけ外へ動かした広さ。できない時は null */
function widened(e, by) {
  var a = arr.board.area.slice(); a[e] += (e % 2 ? 1 : -1) * by;
  return HubLayout.goodArea(a) && Object.keys(NODES).every(function (i) { return HubLayout.fits(NODES[i], NODES[i].cell, a); }) ? a : null;
}

/* 保存の返事を待つ間は、盤を触れなくする。待つ間に動かした分が、保存されないまま消えるため */
function hold(v) { arr.busy = v; $("lay").inert = v; if (v) grab1 = null; }
function bar() {
  if (arr.busy) return;
  var n = changes(), b = $("bar"), t = arr.say || (arr.pick ? "「" + name(arr.pick) + "」を移す先を押してください。アプリの上なら入れ替わります" : n ? "変更 " + n + "件（まだ保存していません）" : "動かすアプリを押してから、移す先を押します。端の＋と－で盤の広さを変えます");
  if (!b) {
    b = document.createElement("div"); b.id = "bar";
    b.innerHTML = '<p role="status"></p><button type="button" data-do="first">はじめの配置</button><button type="button" data-do="quit">やめる</button><button type="button" class="main" data-do="save">保存する</button>';
    $("lay").appendChild(b);
  }
  b.querySelector("p").textContent = t; b.querySelector("[data-do=save]").disabled = !n;
}
/* 名札の幅：隣の名札に当たらないように、画面の横の間隔までにする */
function room(i) { var n = NODES[i], b = n.cell[0] === HubLayout.FINE ? HubLayout.pos([2, 1])[1] - HubLayout.pos([2, 0])[1] : HubLayout.D; return (Math.abs(C) > 0.5 ? HubLayout.D : b) * k - 4; }
/* 盤の上に、押せる場所を並べる */
function grid() {
  if (!arr || tw < 1) return;
  setCam(); bar();
  var lay = $("lay"), a = arr.board.area, h = "", f = document.activeElement, key = f && lay.contains(f) && (f.dataset.app ? '[data-app="' + f.dataset.app + '"]' : f.dataset.edge ? '[data-edge="' + f.dataset.edge + '"]' : "");
  [].slice.call(lay.children).forEach(function (e) { if (e.id !== "bar") e.remove(); });
  HubLayout.slots(a).forEach(function (c) {
    var i = sitting(c), p = HubLayout.pos(c), q = P(p[0], p[1], 0), fine = c[0] === HubLayout.FINE, w = Math.min(Math.max(44, (i ? NODES[i].w + 14 : fine ? 116 : 150) * k), (fine ? 190 : 283) * k), on = arr.pick === i && i,
      no = arr.pick && !on && !canGo(arr.pick, c), where = "左から" + (c[0] - a[0] + 1) + "列目、上から" + (HubLayout.slots(a).filter(function (z) { return z[0] === c[0] && z[1] < c[1]; }).length + 1) + "段目";
    h += '<button type="button" class="cell' + (i ? " has" : "") + '" data-cell="' + c + '"' + (i ? ' data-app="' + i + '" aria-pressed="' + !!on + '"' : "") + (no ? " disabled" : "") + ' aria-label="' + (i ? esc(name(i)) + "（" + where + "）" : where + "の空き") + '" style="left:' + (q[0] - w / 2).toFixed(1) + "px;top:" + (q[1] - w / 2).toFixed(1) + "px;width:" + w.toFixed(1) + "px;height:" + w.toFixed(1) + 'px">' + (i ? (REAL[i] ? '<img alt="" draggable="false" src="' + REAL[i] + '">' : "<b>" + esc(name(i).charAt(0)) + "</b>") + '<span style="width:' + room(i).toFixed(0) + 'px">' + esc(name(i)) + "</span>" : "") + "</button>";
  });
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
  var b = e.target.closest("[data-app]"); if (!b || e.button || grab1) return;
  grab1 = { b: b, id: b.dataset.app, x: e.clientX, y: e.clientY, p: e.pointerId };
});
addEventListener("pointermove", function (e) {
  var g = grab1; if (!g || e.pointerId !== g.p) return;
  var x = e.clientX - g.x, y = e.clientY - g.y;
  if (!g.on) {
    if (Math.hypot(x, y) < 8) return;
    g.on = true; arr.pick = g.id; arr.say = ""; grid(); g.b = $("lay").querySelector('[data-app="' + g.id + '"]'); g.b.classList.add("held");
  }
  g.b.style.transform = "translate(" + x + "px," + y + "px)";
  var t = under(e); if (t !== g.t) { if (g.t) g.t.classList.remove("into"); if (t) t.classList.add("into"); g.t = t; }
});
function under(e) { var x = document.elementFromPoint(e.clientX, e.clientY), c = x && x.closest("#lay [data-cell]"); return c && !c.classList.contains("held") ? c : null; }
addEventListener("pointerup", function (e) {
  var g = grab1; if (!g || e.pointerId !== g.p) return; grab1 = null;
  if (!g.on || !arr) return;
  dropped = true; var t = under(e); arr.pick = null;
  if (t) moveTo(g.id, t.dataset.cell.split(",").map(Number)); else grid();
});
addEventListener("pointercancel", function () { if (grab1 && grab1.on && arr) { arr.pick = null; grid(); } grab1 = null; });
$("lay").addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b || !arr || arr.busy) return; if (dropped) { dropped = false; return; } var d = b.dataset;
  if (d.cell) {
    var c = d.cell.split(",").map(Number); arr.say = "";
    if (arr.pick === d.app && d.app) { arr.pick = null; grid(); }
    else if (arr.pick) moveTo(arr.pick, c);
    else if (d.app) { arr.pick = d.app; grid(); }
    else { arr.say = "先に、動かすアプリを押してください"; bar(); }
  }
  else if (d.edge) { var x = d.edge.split(",").map(Number), a = widened(x[0], x[1]); if (a) relay({ area: a, at: arr.board.at }); }
  else if (d.do === "quit") arrangeOff();
  else if (d.do === "first") { arr.pick = null; relay(null); arr.reset = sum(arr.board); }
  else if (d.do === "save") {
    arr.pick = null; grid(); hold(true); b.disabled = true; busy($("bar").querySelector("p"), "保存しています");
    call("apiSaveBoard", [arr.reset === sum(arr.board) ? null : arr.board], function (r) { hold(false); BOOT = r; arrangeOff("配置を保存しました"); }, function (t) { hold(false); arr.say = "保存できませんでした：" + t; bar(); b.focus({ preventScroll: true }); });
  }
});
