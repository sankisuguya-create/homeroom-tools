/* きょうの帯：盤の手前の長い辺に置く1本のノード。朝から帰りまでに見る5つを、裏へ回さずに読めるようにする。
   残っている所は明るく、済んだ所・無い所は地に溶かす。何か残っている間は、ほかのノードと同じ高さだけ上がる。
   番号までを出し、名前は出さない */
var BANDS5 = [["day", 1], ["abs", 0.75], ["left", 1.15], ["me", 1.1], ["next", 1.5]], bandOn = null /* 指している所 */;
function few(a) { return a.length > 5 ? a.length + "人" : a.join("・") + "番"; }
/* 5つの中身：{ head 見出し, main, sub, on 目を引くか, go 押した時 } */
function bandParts() {
  var d = DAY, n = d && d.note, out = [], none = d && !d.sheet ? "宿題チェックが未登録" : d && d.err ? "読めません" : "";
  function add(k, head, main, sub, on) { out.push({ k: k, head: head, main: main, sub: sub || "", on: !!on }); }
  if (!d) return ["きょう", "欠席", "まだ", "私のToDo", "明日の連絡帳"].map(function (h, i) { return { k: BANDS5[i][0], head: h, main: "－", sub: "", on: false }; });
  var t = ttOn(d.today, n), row = t ? t.row.slice(1).join(" ").trim() : "";
  add("day", "きょう " + mdw(d.today), row || (dayOf(d.today) % 6 ? n && n.tt ? "－" : "時間割を貼る" : "休み"), row && !t.same ? md(t.at) + "の週の時間割" : "", !!row);
  var back = (d.back || []).filter(function (b) { return !d.todo.ret[d.today + "/" + b.no]; }).map(function (b) { return b.no; });
  add("abs", "欠席", none || (d.abs && d.abs.length ? few(d.abs) : "なし"), back.length ? "休み明け " + few(back) : "", !none && ((d.abs && d.abs.length) || back.length));
  var a = [], rest = function (f) { return f.filter(function (x) { return !away(x); }); };
  if (d.hw && d.hw.left.length) a.push("宿題 " + few(d.hw.left));
  (d.forms || []).forEach(function (f) { var r = rest(f.left); if (r.length) a.push(f.name + " " + few(r)); });
  d.todo.list.forEach(function (x) { if (x.w === "k" && !x.done && !(x.no && away(x.no))) a.push((x.no ? x.no + "番 " : "") + x.t); });
  function more(v) { return v.length > 2 ? v[1] + " ほか" + (v.length - 2) + "件" : v[1] || ""; }
  add("left", "まだ" + (a.length ? "　" + a.length + "件" : ""), none && !a.length ? none : a[0] || (d.hw && !/そろいました/.test(d.hw.say) ? d.hw.say.replace(/^きょうは、/, "") : "全員そろった"), more(a), a.length);
  var me = lines("t").filter(function (x) { return !x.done; }).sort(function (x, y) { return (y.now ? 1 : 0) - (x.now ? 1 : 0); });
  var say = me.map(function (x) { return x.t; }), soon = me.filter(function (x) { return x.now; }).length;
  add("me", "私のToDo" + (me.length ? "　" + me.length + "件" + (soon ? "（期限 " + soon + "）" : "") : ""), say[0] || "なし", more(say), me.length);
  var l = n ? noteLines(n) : { hw: [], it: [] }, brief = l.hw.map(function (s) { return s.replace("ドリル", "").replace(/　?〔\d+〕(?=　[①-㊿])/, "").replace(/[〔〕]/g, "").replace("　", " "); });
  add("next", n ? (n.date === plus(d.today, 1) ? "明日 " : "次 ") + mdw(n.date) : "明日", none || brief.join("／") || "宿題なし", l.it.map(function (s) { return s.replace(/[〔〕]/g, "").replace("　", " "); }).join("／"), !none && (brief.length || l.it.length));
  return out;
}
function bandSay(i) { var p = bandParts()[i]; return p.head + "：" + p.main + (p.sub ? "　" + p.sub : ""); }
/* 5つの置き場（盤の座標） */
function bandCells() {
  var b = BOARD.band, all = BANDS5.reduce(function (s, x) { return s + x[1]; }, 0), x = b.x0;
  return BANDS5.map(function (v) { var w = ((b.x1 - b.x0) * v[1]) / all, o = { x0: x, x1: x + w, y0: b.y0, y1: b.y1, x: x + w / 2, y: (b.y0 + b.y1) / 2 }; x += w; return o; });
}
function bandH() { return LEFT && LEFT.k + LEFT.t ? 15 : 0; }
function slab(b, r, o) {
  var a = [], e = moving ? 45 : 15;
  [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].forEach(function (c) {
    for (var j = 0; j <= 90; j += e) { var t = (c[2] + j) * RAD; a.push([(c[0] > 0 ? b.x1 + o - r : b.x0 - o + r) + Math.cos(t) * r, (c[1] > 0 ? b.y1 + o - r : b.y0 - o + r) + Math.sin(t) * r]); }
  });
  return a;
}
/* 入りきらない字は、少し縮め、それでも余れば「…」で切る */
function fitText(g, s, w, z, bold) {
  g.font = bold + " " + z + "px " + FONT; var m = g.measureText(s).width; if (m <= w) return s;
  z = Math.max(z * 0.8, (z * w) / m); g.font = bold + " " + z + "px " + FONT;
  if (g.measureText(s).width <= w + 1) return s;
  while (s.length > 1 && g.measureText(s + "…").width > w) s = s.slice(0, -1);
  return s + "…";
}
function drawBand(g) {
  var b = BOARD.band, h = arr ? 0 : bandH(), p = slab(b, 22, 0), v = bandParts(), pp = pal.paper;
  shape(g, slab(b, 24, 3), 0); g.fillStyle = pp ? "#8c9bb0" : "#050f20"; g.fill();
  if (h > 0) wall(g, p, 0, h, 1, function (q) { return shade(pp ? "#c4d0df" : "#1d2533", 0.6 + 0.4 * q); });
  shape(g, p, h); g.fillStyle = pp ? "#f4f7fb" : "#121826"; g.fill();
  g.strokeStyle = pp ? "#97a7be" : "rgba(233,238,248,.5)"; g.lineWidth = 1.2; g.stroke();
  if (arr) g.globalAlpha = 0.4;
  bandCells().forEach(function (c, i) {
    var x = v[i], q = P(c.x, c.y, h), z = k * Q, up = Math.abs(quarter % 180) === 90, w = (up ? c.y1 - c.y0 : c.x1 - c.x0) - 28, ink = pp ? "#17273f" : "#eef2f9", dim = pp ? "#5a6b84" : "#93a3bd";
    if (i) { var a0 = P(c.x0, c.y0 + 16, h), a1 = P(c.x0, c.y1 - 16, h); poly(g, [a0, a1]); g.strokeStyle = pp ? "#c4d0df" : "#33415a"; g.lineWidth = 1.2; g.stroke(); }
    if (moving && z < 0.35) return;
    g.save(); g.setTransform(tc * z, ts * ST * z, -ts * z, tc * ST * z, q[0] * Q, q[1] * Q); g.textBaseline = "middle"; g.textAlign = "left";
    var L = -w / 2;
    g.fillStyle = x.on ? (pp ? "#7a5a10" : "#f0d79a") : dim; g.fillText(fitText(g, x.head, w, 20, "700"), L, up ? -50 : -40);
    g.fillStyle = x.on ? ink : dim; g.fillText(fitText(g, x.main, w, 30, x.on ? "700" : "400"), L, up ? -8 : -2);
    if (x.sub) { g.fillStyle = x.on ? ink : dim; g.fillText(fitText(g, x.sub, w, 21, "400"), L, 38); }
    g.restore();
  });
  g.globalAlpha = 1;
}
/* 指した所を明るくし、切れた字の全部を出す */
function bandHover(g) {
  var c = bandCells()[bandOn], h = bandH(), q;
  shape(g, slab({ x0: c.x0 + 4, x1: c.x1 - 4, y0: c.y0 + 4, y1: c.y1 - 4 }, 18, 0), h); g.fillStyle = "rgba(255,255,255,.12)"; g.fill();
  g.strokeStyle = pal.ink; g.lineWidth = kb ? 3 : 1.5; g.stroke();
  q = P(c.x, c.y0, h); label(g, bandSay(bandOn), q[0], q[1] - 40);
}
function bandAt(X, Y) {
  if (sel || BACK || arr || tw < 1) return null;
  var h = bandH(), a = (X - cam.sx) / k, b = ((Y - cam.sy) / k + h * CT) / ST, x = a * C + b * SN + cam.x, y = -a * SN + b * C + cam.y, i = -1;
  bandCells().forEach(function (c, j) { if (x >= c.x0 && x <= c.x1 && y >= c.y0 - 4 && y <= c.y1 + 6) i = j; });
  return i < 0 ? null : i;
}
function bandGo(i) {
  var k0 = BANDS5[i][0]; bandOn = null;
  if (k0 === "abs" && DAY && DAY.sheet) todo("k", true); else if (k0 === "abs" || k0 === "left") todo("k"); else if (k0 === "me") todo("t"); else table(true);
}
/* 縦長の狭い画面：盤の上の字は小さすぎるので、同じ5つを、盤の下に押せる行で並べる */
function listed() { return narrow() && H > 560; }
function bandList() {
  var e = $("today"), on = listed() && !sel && !arr && !BACK && $("first").hidden; e.hidden = !on; if (!on) return;
  var h = bandParts().map(function (p, i) { return '<button type="button" data-band="' + i + '"' + (p.on ? "" : ' class="off"') + "><b>" + esc(p.head) + "</b><span>" + esc(p.main + (p.sub ? "　" + p.sub : "")) + "</span></button>"; }).join("");
  if (e.dataset.h !== h) { e.innerHTML = h; e.dataset.h = h; }
}
