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
    l.how = x.how; l.st = x.st; l.why = x.why || ""; l.did = was[i] === "wait" && x.st === "done" ? 1 : 0; l.amp = x.st === "wait" && !dead(l) ? 1 : 0;
    if (!l.quiet) measure(l);
  });
  joints();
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
window.HUB_TEST = { font: function () { var g = document.createElement("canvas").getContext("2d"); g.font = "16px " + FONT; return g.font; }, get NODES() { return NODES; }, get LINKS() { return LINKS; }, why: why, get ROS() { return ROS; }, P: P, probe: probe, hgt: hgt, get view() { return view; }, setView: function (y, t) { view.yaw = y; view.tilt = t; fly(true); setCam(); }, at: function (i, u, v) { var n = NODES[i], z = n.w / 150; return local(n, u * z, v * z, topH(i)); }, slots: slots, wires: function () { return wires; } };

$("brand").firstChild.src = REAL.hub;
look(BOOT.look || {}); awake(); bars(); size(); rebuild(); view.yaw = homeYaw(); fly(true);
if (window.google && BOOT.ver !== HUB_WANT) { $("stop").hidden = false; $("stop").textContent = "貼ったファイルの版がそろっていません（画面 " + HUB_WANT + "・サーバー " + BOOT.ver + "）。Code.gs と Index.html を、同じ回の物に貼り直してください"; }
refresh(true);
