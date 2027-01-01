/* つなぎ役：サーバーとのやりとり・登録から図を作り直す・見た目の設定・押した時 */
var HUB_WANT = 6; /* サーバー側（Code.gs の HUB_VER）と同じ数 */
var BOOT = window.HUB_BOOT && typeof window.HUB_BOOT === "object" ? window.HUB_BOOT : { ver: 0, apps: {}, look: {} };
/* 中に入っているアプリは、この校務盤のURLに ?app=記号 を付けて開く */
HUB_CATALOG.apps.forEach(function (a) { if (a.page && BOOT.self) a.url = BOOT.self + "?app=" + a.page; });
var MODEL = null, STATUS = {}, readAt = 0, reading = false, seen = ""; /* seen＝前に読んだ様子を出している間、その時刻 */

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }

/* サーバーの関数を呼ぶ。名前の打ち間違いは、黙って止まらず画面に出す（読み込み係が、無い名前を断る） */
function call(name, args, ok, ng) {
  var run = window.google && google.script && google.script.run;
  function bad(e) { var t = String((e && e.message) || e).replace(/^(Error|Exception):\s*/, ""); if (ng) ng(t); else toast(t); }
  if (!run) return bad("この画面は、Apps Scriptのウェブアプリとして開いてください");
  run = run.withSuccessHandler(ok).withFailureHandler(bad);
  run.hubCall(BOOT.rel || "", name, args); /* 画面と同じ版のサーバー側で動かす（src/server/Loader.gs） */
}

function measure(l) {
  l.p = bend(l.raw, l.lane); l.len = [0]; l.L = 0;
  for (var j = 1; j < l.p.length; j++) { l.L += Math.hypot(l.p[j][0] - l.p[j - 1][0], l.p[j][1] - l.p[j - 1][1]); l.len.push(l.L); }
}
/* 名簿の線は、受け取るアプリの数だけの細い線を、すき間なく束ねて出し、1本ずつ分かれていく。
   どの線が切れているかが、束の中でも分かる。曲がる側の線ほど外に並べるので、分かれる時に交わらない */
var STRAND = 5.4, BANDS = [];
function snap() {
  var all = Object.keys(LINKS).map(function (i) { return LINKS[i]; }).filter(function (l) { return !l.quiet; }), set;
  all.forEach(function (l) { l.lane = l.cut = l.gap = l.curl = 0; l.mark = null; l.lead = false; measure(l); });
  BANDS = []; var packs = {}; all.forEach(function (l) { if (l.pack && l.st !== "none") (packs[l.pack] = packs[l.pack] || []).push(l); });
  Object.keys(packs).forEach(function (k) {
    var g = packs[k], back = k[0] === ">"; /* 行き先が同じ束は、行き先の側から見て並べ、最後に向きを戻す */
    g.forEach(function (l) { l.base = { p: l.p, len: l.len, L: l.L, raw: l.raw }; if (back) { l.raw = l.raw.slice().reverse(); measure(l); l.base = { p: l.p, len: l.len, L: l.L, raw: l.raw }; } });
    g.sort(function (a, b) { return turnAt(a.base, b.base) - turnAt(b.base, a.base) || (a.b + a.a < b.b + b.a ? -1 : 1); });
    g.forEach(function (l, i) { l.lane = (i - (g.length - 1) / 2) * STRAND; if (l.lane) { l.raw = strand(l, g); measure(l); } });
    bands(g);
    if (back) g.forEach(function (l) { l.raw = l.raw.slice().reverse(); l.lane = -l.lane; measure(l); });
  });
  set = all.filter(function (l) { return l.feed && l.st !== "none"; });
  var late = set.filter(broken), one = late.reduce(function (s, l) { return Math.min(s, together(late[0].base, l.base)); }, late.length ? late[0].base.L : 0);
  late.concat(all.filter(function (l) { return !l.feed && broken(l); })).forEach(function (l) {
    var b = l.feed ? l.base : l, from = 0, to = b.L, o = late[0];
    if (l.feed && one >= 60) { /* 切れた線が一緒に通る所で、まとめて切る。印は1つ */
      if (l !== o) { l.gap = o.gap; l.curl = o.curl; l.mark = o.mark; l.next = o.next; l.wide = o.wide; l.cut = nearest(l, l.mark); return; }
      to = one;
    } else if (l.feed) late.forEach(function (x) { if (x !== l) from = Math.max(from, together(b, x.base)); });
    /* 曲がり角を避けて、いちばん長い真っすぐな所の真ん中で切る */
    var run = [from, from]; for (var j = 1; j < b.p.length; j++) { var u = Math.max(from, b.len[j - 1]), v = Math.min(to, b.len[j]); if (v - u > run[1] - run[0]) run = [u, v]; }
    /* ノードのすぐ脇では、印が隠れて押しにくい。離れた所があれば、そこで切る */
    var far = function (s) { var q = at(b, s); return Object.keys(NODES).every(function (i) { var n = NODES[i]; return Math.max(Math.abs(q[0] - n.x), Math.abs(q[1] - n.y)) >= n.w / 2 + 42; }); };
    if (!far((run[0] + run[1]) / 2)) {
      var most = 15; for (j = 1; j < b.p.length; j++) { u = Math.max(from, b.len[j - 1]); v = Math.min(to, b.len[j]); for (var s = u + 16; s <= v - 16; s += 4) { var m = Math.min(s - u, v - s); if (m > most && far(s)) { most = m; run = [s - m, s + m]; } } }
    }
    var f = Math.min(1, (run[1] - run[0]) / 118); l.gap = 20 * f; l.curl = 36 * f; /* curl＝ちぎれた端の反りの大きさ */
    l.mark = at(b, (run[0] + run[1]) / 2); l.next = at(b, (run[0] + run[1]) / 2 + 4); l.wide = l.feed ? (set.length * STRAND) / 2 : 3; l.cut = nearest(l, l.mark); l.lead = true;
  });
}
function nearest(l, m) {
  for (var s = 0, d = 1e9, best = 0; s <= l.L; s += 2) { var p = at(l, s), e = Math.hypot(p[0] - m[0], p[1] - m[1]); if (e < d) { d = e; best = s; } }
  return best;
}
/* 2本の線が、始まりから一緒に通る長さ */
function together(a, b) {
  if (a === b) return a.L;
  for (var s = 0; s < Math.min(a.L, b.L); s += 4) { var p = at(a, s), q = at(b, s); if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 5) return s; }
  return s;
}
/* b と分かれる所で、a がどちらへ曲がるか（左 -1、真っすぐ 0、右 1） */
function turnAt(a, b) {
  if (a === b) return 0;
  function way(p, s) { var u = at(p, Math.max(0, s - 1)), v = at(p, Math.min(p.L, s + 1)), d = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [(v[0] - u[0]) / d, (v[1] - u[1]) / d]; }
  var s = together(a, b), u = way(a, Math.max(1, s - 30)), v = way(a, Math.min(a.L - 1, s + 24)), c = u[0] * v[1] - u[1] * v[0];
  return Math.abs(c) < 0.3 ? 0 : Math.sign(c);
}
/* 束の中の1本の道。アプリに入る所は、辺の中央に戻す */
function strand(l, set) {
  var a = l.base.raw, n = a.length - 1, q = beside(a, l.lane), c = Math.abs(a[n][0] - a[n - 1][0]) < 1 ? 0 : 1, r = 1 - c, tail = Math.abs(a[n][r] - a[n - 1][r]);
  var alone = n > 1 && set.every(function (x) { return x === l || together(l.base, x.base) < l.base.L - tail + 24; });
  if (alone) q[n - 1][c] = a[n][c];
  else { var e = Math.sign(a[n][r] - a[n - 1][r]), u = [], v = []; u[c] = q[n][c]; v[c] = a[n][c]; u[r] = a[n][r] - e * Math.min(44, tail * 0.76); v[r] = a[n][r] - e * Math.min(12, tail * 0.2); q.splice(n, 0, u, v); } /* なだらかに寄せる */
  q[q.length - 1] = a[n]; return q;
}
/* 束を留める帯：分かれ目から次の分かれ目までの、真っすぐな所に置く */
function bands(set) {
  var seen = {};
  set.forEach(function (l) {
    var cuts = set.filter(function (x) { return x !== l; }).map(function (x) { return together(l.base, x.base); }).sort(function (a, b) { return a - b; }), s0 = 0;
    cuts.forEach(function (s1) {
      var mates = set.filter(function (x) { return x === l || together(l.base, x.base) >= s1; }), id = mates.map(function (x) { return x.b; }).join();
      if (s1 - s0 > 8 && mates.length > 1 && !seen[id]) {
        seen[id] = 1;
        for (var j = 1; j < l.base.p.length; j++) {
          var u = Math.max(s0, l.base.len[j - 1]) + 14, v = Math.min(s1, l.base.len[j]) - 14, n = v < u ? 0 : Math.max(1, Math.round((v - u) / 90));
          for (var m = 0; m < n; m++) {
            var p = at(l.base, u + ((v - u) * (m + 0.5)) / n), a = l.base.p[j - 1], b = l.base.p[j], d = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d, lo = mates[0].lane - STRAND * 0.75, hi = mates[mates.length - 1].lane + STRAND * 0.75;
            BANDS.push([[p[0] + nx * lo, p[1] + ny * lo], [p[0] + nx * hi, p[1] + ny * hi], p]);
          }
        }
      }
      s0 = Math.max(s0, s1);
    });
  });
}
/* 届いた時の光は、図が見えてから少しの間だけ流して、静かな線に戻す */
var settleT;
function settle() {
  clearTimeout(settleT); if (!Object.keys(LINKS).some(function (i) { return LINKS[i].amp; })) return;
  settleT = setTimeout(function () { if (!$("ros").hidden || document.hidden) return settle(); Object.keys(LINKS).forEach(function (i) { LINKS[i].amp = 0; }); go(); }, 5000);
}
/* 台帳と登録から、図を作り直す。よみがえった様子（STATUS）もあて直す */
function rebuild() {
  var was = {};
  Object.keys(LINKS).forEach(function (i) { was[i] = LINKS[i].st; });
  var seat = arr ? arr.board : BOOT.board;
  MODEL = HubModel.build(HUB_CATALOG, BOOT.apps, seat);
  BOARD = HubLayout.arrange(MODEL, seat, !!arr);
  NODES = MODEL.nodes; LINKS = MODEL.links; off = {};
  Object.keys(NODES).forEach(function (i) {
    var n = NODES[i], s = STATUS[i] || {};
    if (!n.out && !n.paste && !n.url) off[i] = 1;
    n.ros = n.give && n.sheet && BOOT.roster && !BOOT.roster.old && BOOT.roster.sent[i] !== BOOT.roster.v ? 1 : 0; /* 校務盤の名簿が、まだ届いていない */
    n.left = s.left || 0; n.unit = s.unit || ""; n.say = s.say || ""; n.rest = s.rest || ""; n.cells = s.cells || null; n.err = s.err || ""; n.halt = s.err && !s.none ? 1 : 0; /* 止まって読めない */ n.pull = !!s.pull; n.auto = s.auto;
  });
  Object.keys(LINKS).forEach(function (i) {
    var l = LINKS[i], x = HubModel.linkState(l, STATUS[l.a], STATUS[l.b], MODEL.real); if (l.feed) x = { how: "auto", st: feedState(l) }; if (l.seat) x = seatState(l); if (l.pull) x = pullState(l); if (l.day) x = dayState(l);
    l.how = x.how; l.st = x.st; l.why = x.why || ""; l.did = (was[i] === "wait" || (l.feed && was[i] === "none")) && x.st === "done" ? 1 : 0; if (l.seat) l.did = BOOT.seat && BOOT.seat.to[l.b] && BOOT.seat.to[l.b].did && x.st === "done" ? 1 : 0; l.amp = l.did && !dead(l) ? 1 : 0; /* 光は、いま届いた時だけ */
  });
  drawnAs = asText(STATUS); snap(); joints(); settle();
  if (sel && !NODES[sel]) { sel = null; view.yaw = homeYaw(); }
  if (!LINKS[open]) open = null;
  hover = hot = null;
  $("first").hidden = Object.keys(NODES).some(function (i) { return NODES[i].url && !NODES[i].inner; });
  render();
}

/* 様子を、届いた順によらない文にする。変わっていない時に、描き直さないため */
var drawnAs = "";
function asText(o) { return JSON.stringify(Object.keys(o).sort().map(function (i) { return [i, o[i]]; })); }
/* 前に読んだ様子（きょうの分）を、読み終わる前に出す。1冊でも欠けていたら使わない（読んだ物とまだの物が混ざると、「することなし」と見まちがえる）。返すのは、いちばん古い時刻 */
function recall() {
  var n = HubModel.build(HUB_CATALOG, BOOT.apps, BOOT.board).nodes, got = {}, at = "", min = function (t) { return t.split(":").reduce(function (h, m) { return h * 60 + +m; }, 0); };
  var ok = Object.keys(n).every(function (i) { if (!n[i].sheet) return true; var l = (BOOT.last || {})[n[i].sheet], s = l && l.apps[i]; if (!s) return false; got[i] = s; if (!at || min(l.at) < min(at)) at = l.at; return true; });
  if (ok && at) STATUS = got; return ok ? at : "";
}
/* 前の様子を出している間だけ、盤の上に1行、いつの物かを出す。読み終わったら消す。say＝"" で消す */
function old(say) {
  if (!seen) return; var s = $("spare"); if (BOOT.by || BOOT.bad) return; /* 手元の版のお知らせを出している時は、ゆずる */
  s.hidden = !say; s.textContent = say ? seen + " の様子　" + say : ""; if (!say) seen = "";
}
function redraw() {
  var b = document.activeElement, k = b && b.dataset && b.dataset.l;
  rebuild(); fly(true); if (arr) grid();
  var n = k && $("ui").querySelector('[data-l="' + k + '"]'); if (n) n.focus({ preventScroll: true });
}
/* 新しい席があれば届ける。様子を読むのと同時に頼み、変わった時だけ描き直す。
   描き直すのは、様子がそろった後（先に描くと、後の描き直しで「届きました」の光が消える） */
var seatGot = null;
function seatSync() {
  if (!Object.keys(LINKS).some(function (i) { var l = LINKS[i]; return l.seat && NODES[l.a].sheet && NODES[l.b].sheet; })) return;
  call("apiSeatSync", [], function (r) { seatGot = [r]; seatTook(); });
}
function seatTook() {
  if (reading || !seatGot) return;
  var r = seatGot[0]; seatGot = null;
  if (JSON.stringify(r) === JSON.stringify(BOOT.seat)) return;
  BOOT.seat = r; redraw();
  if (r) Object.keys(r.to).forEach(function (i) { delete r.to[i].did; }); /* 光は、届いた時の1回だけ */
}
/* いまの様子を読む。開いた時・ほかのタブから戻った時・5分ごと。
   スプレッドシート1冊ずつを同時に頼む（1回にまとめると、冊数の分だけ順に待つ）。
   はじめは、届いた冊から出す。読み直しは、全部そろってから替える（新しい冊と前の冊が混ざると、届いている線が一瞬「まだ」になる） */
function refresh(force) {
  if (reading || !MODEL || (!force && Date.now() - readAt < 20000)) return;
  var books = {}, next = {}, first = !Object.keys(STATUS).length, at = "", bad = "", left;
  Object.keys(NODES).forEach(function (i) { var n = NODES[i]; if (n.sheet) (books[n.sheet] = books[n.sheet] || []).push({ id: i, read: n.read || (n.give || n.same ? "quiet" : ""), sheet: n.sheet }); });
  var hw = (BOOT.apps.hw || {}).sheet, both = books[hw] && !readingDay; if (both) readingDay = true; else dayRead(); /* 1日の仕事は、宿題チェックの様子と一緒に頼む */
  var soc = (BOOT.apps.soc || {}).sheet, wantSeat = Object.keys(LINKS).some(function (i) { var l = LINKS[i]; return l.seat && NODES[l.a].sheet && NODES[l.b].sheet; });
  var withSeat = wantSeat && soc && books[soc]; /* 席の同期は、人間関係分析の様子と一緒に頼む */
  left = Object.keys(books).length; if (!left) { $("now").hidden = true; return; }
  reading = true; $("now").hidden = false; busy($("now"), "読んでいます"); old("読み直しています");
  Object.keys(books).forEach(function (k) {
    function took(apps) {
      Object.keys(apps).forEach(function (i) { next[i] = apps[i]; });
      if (--left) { if (first && at) { STATUS = next; redraw(); } return; }
      reading = false; readAt = Date.now();
      old(at ? "" : "いまは読めません"); if (at) { STATUS = next; if (asText(next) !== drawnAs) redraw(); }
      seatTook();
      $("now").textContent = at ? at + " の様子" : "読めません"; if (bad) toast(bad);
    }
    var day = both && k === hw, seat = withSeat && k === soc, args = seat ? [books[k], day ? 1 : 0, 1] : day ? [books[k], 1] : [books[k]];
    call("apiStatus", args, function (r) { at = r.at; if (day) { readingDay = false; dayTook(r.day); } if (seat && r.seat) seatGot = [r.seat]; took(r.apps || {}); }, function (t) { if (day) { readingDay = false; if (!$("todo").hidden) say(t); } var o = {}; bad = t; books[k].forEach(function (a) { o[a.id] = { err: t }; }); took(o); });
  });
  if (wantSeat && !withSeat) seatSync();
}

/* 見た目の設定：先生ごとに、アカウントの側で覚える */
var LOOK = { face: ["screen", "icon"], btn: ["icon", "layer"], tags: ["0", "1"], mode: ["plan", "near"], skin: ["black", "neon", "clay"], flow: ["pump", "dot"], paper: ["0", "1"] }, keepT;
function look(o) {
  var v = function (x) { return LOOK[x].indexOf(o[x]) >= 0 ? o[x] : LOOK[x][0]; };
  iconFace = v("btn"); face = v("face") === "icon" ? iconFace : "screen"; tags = v("tags"); mode = v("mode"); skin = v("skin"); flow = v("flow");
  document.body.classList.toggle("paper", v("paper") === "1");
}
function keep() {
  clearTimeout(keepT);
  keepT = setTimeout(function () {
    var o = { face: face === "screen" ? "screen" : "icon", btn: iconFace, tags: tags, mode: mode, skin: skin, flow: flow, paper: pal.paper ? "1" : "0" };
    call("apiSaveLook", [o], function () { $("saved").textContent = "覚えました"; }, function (t) { $("saved").textContent = "覚えられませんでした：" + t; });
  }, 600);
}
function bars() {
  theme();
  [["mode", mode], ["skin", skin], ["face", face === "screen" ? "screen" : "icon"], ["btn", iconFace], ["tags", tags], ["flow", flow], ["paper", pal.paper ? "1" : "0"]].forEach(function (x) {
    document.querySelectorAll("[data-" + x[0] + "]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset[x[0]] === x[1]); });
  });
}
function panel(v) { $("panel").hidden = !v; $("cfg").setAttribute("aria-expanded", v); if (v) { manage(false); roster(false); table(false); todo(""); } }
function again() { open = null; hover = null; if (sel) { tw = calm ? 1 : 0; render(); fly(); } else { render(); go(); } }

document.addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b || b.closest("#apps") || b.closest("#ros") || b.closest("#lay") || b.closest("#todo") || b.closest("#tt")) return;
  var d = b.dataset, set = d.face || d.btn || d.tags || d.mode || d.skin || d.flow || d.paper;
  if (set) {
    if (d.mode) mode = d.mode; else if (d.face) face = d.face === "screen" ? "screen" : iconFace; else if (d.btn) { iconFace = d.btn; if (face !== "screen") face = iconFace; }
    else if (d.tags) tags = d.tags; else if (d.skin) skin = d.skin; else if (d.flow) flow = d.flow; else document.body.classList.toggle("paper", d.paper === "1");
    bars(); if (d.mode) again(); else { hover = null; if (d.face || d.btn) render(); go(); } keep();
  }
  else if (b.id === "cfg") { panel($("panel").hidden); if (!$("panel").hidden) $("cfgx").focus({ preventScroll: true }); }
  else if (b.id === "cfgx") { panel(false); $("cfg").focus(); }
  else if (b.id === "move") { panel(false); arrangeOn(); }
  else if (b.id === "dflt") { look({}); bars(); again(); keep(); }
  else if (b.id === "now") refresh(true);
  else if (b.id === "home") { panel(false); view = { yaw: homeYaw(), tilt: HOME.tilt }; /* 大きさも戻る */ if (sel) home(); else fly(); }
  else if (d.page) todo(d.page);
  else if ("abs" in d) absent();
  else if ("tt" in d) table(true);
  else if ("ros" in d) roster($("ros").hidden);
  else if (b.id === "reg") { if ($("apps").hidden) { panel(false); manage(true); } else manage(false); }
  else if (d.edit !== undefined) { panel(false); manage(true, d.edit); }
  else if (d.act) act(sel, d.act);
  else if (d.go) visit(d.go, "");
  else if (d.pull) visit(LINKS[d.pull].b, "import", LINKS[d.pull].a);
  else if (d.n) focusOn(d.n);
  else if (d.l) tapLink(e, d.l);
  else if ("back" in d) home();
});
document.addEventListener("keydown", function (e) {
  if (e.key !== "Escape") return;
  if (arr) { arrangeEsc(); return; }
  if (LATER) $("pickx").click(); else if (EDIT && !$("todo").hidden && $("pick").hidden) dueEdit(null); else if (!$("pick").hidden) { pick(false); if (!$("todo").hidden) $("absgo").focus(); } else if (!$("todo").hidden) todo(""); else if (!$("tt").hidden) table(false);
  else if (!$("ros").hidden) { roster(false); $("cfg").focus(); } else if (!$("apps").hidden) { manage(false); $("cfg").focus(); } else if (!$("panel").hidden) { panel(false); $("cfg").focus(); } else if (sel) home();
});
$("keys").addEventListener("focusin", function (e) { hover = e.target.dataset.n || null; hot = null; kb = true; lift(); go(); });
$("keys").addEventListener("focusout", function () { hover = null; go(); });
document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
setInterval(function () { if (!document.hidden) refresh(); }, 300000);
/* 時計：分が変わった時だけ描き直す */
var minute = new Date().getMinutes();
setInterval(function () { var m = new Date().getMinutes(); if (m === minute || document.hidden) return; minute = m; if (face === "screen" && Object.keys(NODES).some(function (i) { return NODES[i].screen === "clock" && !off[i]; })) go(); }, 5000);

/* 試験から中を見るための窓口 */
window.HUB_TEST = { gradeOf: function (g) { NOTE.grade = g; noteDraw(false); }, rounded: rounded, seam: function (i) { return seamAt(LINKS[i]); }, font: function () { var g = document.createElement("canvas").getContext("2d"); g.font = "16px " + FONT; return g.font; }, get NODES() { return NODES; }, get BOARD() { return BOARD; }, get AIR() { return AIR; }, get arr() { return arr; }, get LINKS() { return LINKS; }, two: function () { return two().map(function (n) { return P(n.x, n.y, rise2(n.id)); }); }, dock: function () { return dockBox().map(function (p) { return P(p[0], p[1], 0); }); }, why: why, get ROS() { return ROS; }, P: P, probe: probe, hgt: hgt, get view() { return view; }, setView: function (y, t) { view.yaw = y; view.tilt = t; fly(true); setCam(); }, at: function (i, u, v) { var n = NODES[i], z = n.w / 150; return local(n, u * z, v * z, topH(i) + lowOf(i)); }, slots: slots, wires: function () { return wires; }, aims: aims };

$("brand").firstChild.src = REAL.hub;
document.head.insertAdjacentHTML("beforeend", "<style>" + SHEET_CSS + "</style>"); look(BOOT.look || {}); awake(); bars(); size(); paneSize(); seen = recall(); rebuild(); view.yaw = homeYaw(); fly(true);
if (window.google && (BOOT.old || BOOT.ver !== HUB_WANT)) { $("stop").hidden = false; $("stop").textContent = BOOT.old ? "読み込み係が古い版です。配る人が、Loader.gs と appsscript.json を貼り直してください" : "画面とサーバーの版がそろっていません（画面 " + HUB_WANT + "・サーバー " + BOOT.ver + "）。少し待って、画面を開き直してください"; }
/* 手元の版で動いている間だけ、上に1行。直すのは配る人なので、押す物は出さない */
if (BOOT.by || BOOT.bad) { $("spare").hidden = false; $("spare").textContent = (BOOT.bad ? "新しい版が動かないので、" : "GitHubにつながらないので、") + (BOOT.day ? new Date(BOOT.day).toLocaleDateString("ja-JP", { month: "long", day: "numeric" }) + "の版で動いています" : "手元の版で動いています"); }
if (BOOT.fresh) call("apiAlive", [], function () {}, function () {}); /* 描き終わって動き出した印。これが来ない版は、前の版に戻る（Loader.gs の hubFresh_） */
refresh(true);
