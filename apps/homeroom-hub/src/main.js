/* つなぎ役：サーバーとのやりとり・登録から図を作り直す・見た目の設定・押した時 */
var HUB_WANT = 4; /* サーバー側（Code.gs の HUB_VER）と同じ数 */
var BOOT = window.HUB_BOOT && typeof window.HUB_BOOT === "object" ? window.HUB_BOOT : { ver: 0, apps: {}, look: {} };
/* 中に入っているアプリは、この校務盤のURLに ?app=記号 を付けて開く */
HUB_CATALOG.apps.forEach(function (a) { if (a.page && BOOT.self) a.url = BOOT.self + "?app=" + a.page; });
var MODEL = null, STATUS = {}, readAt = 0, reading = false;

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }

/* サーバーの関数を呼ぶ。名前の打ち間違い・貼り忘れは、黙って止まらず画面に出す */
function call(name, args, ok, ng) {
  var run = window.google && google.script && google.script.run;
  function bad(e) { var t = String((e && e.message) || e).replace(/^(Error|Exception):\s*/, ""); if (ng) ng(t); else toast(t); }
  if (!run) return bad("この画面は、Apps Scriptのウェブアプリとして開いてください");
  run = run.withSuccessHandler(ok).withFailureHandler(bad);
  if (typeof run[name] !== "function") return bad("サーバーに " + name + " がありません（画面の版 " + HUB_WANT + "・サーバーの版 " + BOOT.ver + "）。Code.gs を貼り直してください");
  run[name].apply(run, args);
}

function measure(l) {
  l.p = bend(l.raw); l.len = [0]; l.L = 0;
  for (var j = 1; j < l.p.length; j++) { l.L += Math.hypot(l.p[j][0] - l.p[j - 1][0], l.p[j][1] - l.p[j - 1][1]); l.len.push(l.L); }
}
/* 途切れた線の、切れ目の真ん中（cut）と、切れ目の半分の長さ（gap）を決める。
   名簿の線は幹が重なる。届いている線と届いていない線は、本数の少ない方を幹の脇へ寄せて並べ、赤い線を端から端まで見せる。
   届いていない線が何本あっても、切れ目は一緒に通る所に1つ（1回押せば、まとめて反映できるため） */
var LANE = 13;
function snap() {
  var all = Object.keys(LINKS).map(function (i) { return LINKS[i]; }).filter(function (l) { return !l.quiet; }), late = all.filter(function (l) { return l.feed && broken(l); });
  var done = all.filter(function (l) { return l.feed && l.st === "done"; }), few = late.length > done.length ? done : late;
  if (late.length && done.length) {
    var r = few[0].raw, z = r.length - 1, side = z < 2 ? 1 : Math.sign((r[z - 1][0] - r[z - 2][0]) * (r[z][1] - r[z - 1][1]) - (r[z - 1][1] - r[z - 2][1]) * (r[z][0] - r[z - 1][0])) || 1;
    few.forEach(function (l) {
      var a = l.raw, n = a.length - 1, q = beside(a, side * LANE), c = Math.abs(a[n][0] - a[n - 1][0]) < 1 ? 0 : 1;
      if (n > 1) { q[n] = a[n]; q[n - 1][c] = a[n][c]; l.raw = q; } /* アプリに入る所は、辺の中央のまま */
    });
  }
  all.forEach(measure);
  var one = late.reduce(function (s, l) { return Math.min(s, together(late[0], l)); }, late.length ? late[0].L : 0);
  all.forEach(function (l) {
    l.cut = l.gap = 0; if (!broken(l)) return;
    var from = 0, to = l.L;
    if (l.feed && one >= 60) to = one; else if (l.feed) late.forEach(function (o) { if (o !== l) from = Math.max(from, together(l, o)); });
    l.cut = (from + to) / 2; l.gap = Math.min(15, (to - from) * 0.24);
  });
}
/* 2本の線が、始まりから一緒に通る長さ */
function together(a, b) {
  if (a === b) return a.L;
  for (var s = 0; s < Math.min(a.L, b.L); s += 4) { var p = at(a, s), q = at(b, s); if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 5) return s; }
  return s;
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
  BOARD = HubLayout.arrange(MODEL, seat);
  NODES = MODEL.nodes; LINKS = MODEL.links; off = {};
  Object.keys(NODES).forEach(function (i) {
    var n = NODES[i], s = STATUS[i] || {};
    if (!n.out && !n.paste && !n.url) off[i] = 1;
    n.ros = n.give && n.sheet && BOOT.roster && !BOOT.roster.old && BOOT.roster.sent[i] !== BOOT.roster.v ? 1 : 0; /* 校務盤の名簿が、まだ届いていない */
    n.left = s.left || 0; n.unit = s.unit || ""; n.say = s.say || ""; n.cells = s.cells || null; n.err = s.err || ""; n.pull = !!s.pull; n.auto = s.auto;
  });
  Object.keys(LINKS).forEach(function (i) {
    var l = LINKS[i], x = HubModel.linkState(l, STATUS[l.a], STATUS[l.b], MODEL.real); if (l.feed) x = { how: "auto", st: feedState(l) };
    l.how = x.how; l.st = x.st; l.why = x.why || ""; l.did = (was[i] === "wait" || (l.feed && was[i] === "none")) && x.st === "done" ? 1 : 0; l.amp = l.did && !dead(l) ? 1 : 0; /* 光は、いま届いた時だけ */
  });
  snap(); joints(); settle();
  if (sel && !NODES[sel]) { sel = null; view.yaw = homeYaw(); }
  if (!LINKS[open]) open = null;
  hover = hot = null;
  $("first").hidden = Object.keys(NODES).some(function (i) { return NODES[i].url && !NODES[i].inner; });
  render();
}

/* いまの様子を読む。開いた時・ほかのタブから戻った時・5分ごと */
function refresh(force) {
  if (reading || !MODEL || (!force && Date.now() - readAt < 20000)) return;
  var list = Object.keys(NODES).filter(function (i) { return NODES[i].sheet; }).map(function (i) { return { id: i, read: NODES[i].read || (NODES[i].give ? "quiet" : ""), sheet: NODES[i].sheet }; });
  if (!list.length) { $("now").hidden = true; return; }
  reading = true; $("now").hidden = false; busy($("now"), "読んでいます");
  call("apiStatus", [list], function (r) {
    reading = false; readAt = Date.now(); STATUS = r.apps || {};
    var b = document.activeElement, k = b && b.dataset && b.dataset.l;
    rebuild(); fly(true); if (arr) grid();
    var n = k && $("ui").querySelector('[data-l="' + k + '"]'); if (n) n.focus({ preventScroll: true });
    $("now").textContent = r.at + " の様子";
  }, function (t) { reading = false; readAt = Date.now(); $("now").textContent = "読めません"; toast(t); });
}

/* 見た目の設定：先生ごとに、アカウントの側で覚える */
var LOOK = { face: ["screen", "icon"], btn: ["icon", "layer"], tags: ["0", "1"], mode: ["near", "plan"], skin: ["black", "neon", "clay"], flow: ["dot", "pump"], paper: ["0", "1"] }, keepT;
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
function panel(v) { $("panel").hidden = !v; $("cfg").setAttribute("aria-expanded", v); if (v) { manage(false); roster(false); } }
function again() { open = null; hover = null; if (sel) { tw = calm ? 1 : 0; render(); fly(); } else { render(); go(); } }

document.addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b || b.closest("#apps") || b.closest("#ros") || b.closest("#lay")) return;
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
  else if (b.id === "home") { view = { yaw: homeYaw(), tilt: HOME.tilt }; /* 大きさも戻る */ if (sel) home(); else fly(); }
  else if (b.id === "rosb" || "ros" in d) roster($("ros").hidden);
  else if (b.id === "reg") { if ($("apps").hidden) { panel(false); manage(true); } else manage(false); }
  else if (d.edit !== undefined) { panel(false); manage(true, d.edit); }
  else if (d.act) act(sel, d.act);
  else if (d.go) visit(d.go, "");
  else if (d.pull) visit(LINKS[d.pull].b, "import", LINKS[d.pull].a);
  else if (d.n) focusOn(d.n);
  else if (d.l) { open = d.l; note(open); }
  else if ("back" in d) home();
});
document.addEventListener("keydown", function (e) {
  if (e.key !== "Escape") return;
  if (arr) { arrangeEsc(); return; }
  if (!$("ros").hidden) { roster(false); $("rosb").focus(); } else if (!$("apps").hidden) { manage(false); $("reg").focus(); } else if (!$("panel").hidden) { panel(false); $("cfg").focus(); } else if (sel) home();
});
$("keys").addEventListener("focusin", function (e) { hover = e.target.dataset.n; hot = null; kb = true; lift(); go(); });
$("keys").addEventListener("focusout", function () { hover = null; go(); });
document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
setInterval(function () { if (!document.hidden) refresh(); }, 300000);
/* 時計：分が変わった時だけ描き直す */
var minute = new Date().getMinutes();
setInterval(function () { var m = new Date().getMinutes(); if (m === minute || document.hidden) return; minute = m; if (face === "screen" && Object.keys(NODES).some(function (i) { return NODES[i].screen === "clock" && !off[i]; })) go(); }, 5000);

/* 試験から中を見るための窓口 */
window.HUB_TEST = { seam: function (i) { return seamAt(LINKS[i]); }, font: function () { var g = document.createElement("canvas").getContext("2d"); g.font = "16px " + FONT; return g.font; }, get NODES() { return NODES; }, get LINKS() { return LINKS; }, why: why, get ROS() { return ROS; }, P: P, probe: probe, hgt: hgt, get view() { return view; }, setView: function (y, t) { view.yaw = y; view.tilt = t; fly(true); setCam(); }, at: function (i, u, v) { var n = NODES[i], z = n.w / 150; return local(n, u * z, v * z, topH(i)); }, slots: slots, wires: function () { return wires; } };

$("brand").firstChild.src = REAL.hub;
look(BOOT.look || {}); awake(); bars(); size(); rebuild(); view.yaw = homeYaw(); fly(true);
if (window.google && BOOT.ver !== HUB_WANT) { $("stop").hidden = false; $("stop").textContent = "貼ったファイルの版がそろっていません（画面 " + HUB_WANT + "・サーバー " + BOOT.ver + "）。Code.gs と Index.html を、同じ回の物に貼り直してください"; }
refresh(true);
