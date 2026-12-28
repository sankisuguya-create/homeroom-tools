/* ToDo：児童と教師の2ページ。裏の盤のノードから開く。ページの見出しは左右の背にあり、奥のページの背を押すと、さっと入れ替わる（児童はいつも左、教師は右）。
   児童のページは、宿題チェックから自動で出る物と、手で足した物。教師のページは、手で足した物だけ */
var DAY = null /* apiDay の返事 */, LEFT = null /* 残りの数 */, PAGE = "k", KIDS = null, WHEN = { k: "", t: "" }, readingDay = false,
  LATER = 0 /* 先の欠席を入れている番号 */, WEEKS = 4;
var DOW = "日月火水木金土";
function md(d) { return +d.slice(5, 7) + "/" + +d.slice(8, 10); }
function mdw(d) { return md(d) + "（" + DOW[dayOf(d)] + "）"; }
function dayOf(d) { return new Date(d + "T00:00:00Z").getUTCDay(); }
function plus(d, n) { var t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function bans(a) { return a.map(function (n) { return n + "番"; }).join("・"); }
function due(v) { /* [文, 急ぐか] */
  if (!v) return ["", 0];
  var t = DAY.today;
  if (v[0] === "w") { var d = plus(t, +v[1] - (dayOf(t) || 7)); return ["毎週" + DOW[+v[1]], d <= t]; }
  return v < t ? [md(v) + "まで 過ぎた", 1] : v === t ? ["今日まで", 1] : v === plus(t, 1) ? ["あすまで", 0] : [mdw(v) + "まで", 0];
}
function away(n) { return (DAY.abs || []).indexOf(n) >= 0; }
/* 1ページ分の行。c＝残りに数えるか */
function lines(w) {
  var out = [], t = DAY.todo;
  if (w === "k") {
    (DAY.back || []).forEach(function (b) {
      var key = DAY.today + "/" + b.no, say = [];
      if (b.work.length) say.push("休んだ間の宿題：" + b.work.join("・"));
      if (b.forms.length) say.push("受け取る：" + b.forms.join("・"));
      out.push({ at: 'data-ret="' + b.no + '"', box: 1, done: t.ret[key], t: b.no + "番　" + (b.from === b.to ? md(b.from) + "に欠席" : md(b.from) + "〜" + md(b.to) + "に欠席"), s: say.join("／"), c: 1 });
    });
    if (DAY.hw) out.push(DAY.hw.left.length ? { at: 'data-jump="hw"', t: "宿題　まだ " + DAY.hw.left.length + "人", s: bans(DAY.hw.left), c: 1 } : { at: 'data-jump="hw"', t: DAY.hw.say || "きょうの宿題は、全員そろいました", off: 1 });
    (DAY.forms || []).forEach(function (f) {
      var a = f.left.filter(away), b = f.left.filter(function (n) { return !away(n); }), d = due(f.due);
      out.push(f.left.length ? { at: 'data-jump="once"', t: f.name + "　まだ " + f.left.length + "人", s: bans(b) + (a.length ? "（休み：" + bans(a) + "）" : ""), e: d[0], now: d[1], c: 1 } : { at: 'data-jump="once"', t: f.name + "　全員そろった", s: "提出物の画面で「完了」にすると消えます", off: 1 });
    });
  }
  t.list.filter(function (x) { return x.w === w; }).forEach(function (x) {
    var d = due(x.due), rest = x.no && away(x.no);
    out.push({ at: 'data-todo="' + x.id + '"', id: x.id, box: 1, done: !!x.done, off: rest, t: (x.no ? x.no + "番　" : "") + x.t, s: rest && !x.done ? "休みのため、登校した日に上がります" : "", e: d[0], now: d[1] && !rest, c: 1 });
  });
  return out;
}
function few(a) { return a.length > 5 ? a.length + "人" : a.join("・") + "番"; }
/* 欠席を入れる画面。宿題チェックが未登録の時は、わけの書いてある児童のページ */
function absent() { todo("k", !!(DAY && DAY.sheet)); }
function counts() {
  if (DAY) LEFT = { k: 0, t: 0 }, ["k", "t"].forEach(function (w) { LEFT[w] = lines(w).filter(function (x) { return x.c && !x.done && !x.off; }).length; });
  $("flip").textContent = BACK ? "表へ戻る" : "ToDo" + (LEFT ? "　" + (LEFT.k + LEFT.t) : "");
  $("flip").setAttribute("aria-pressed", BACK);
  var a = DAY && DAY.abs; $("absb").textContent = "欠席" + (a ? "　" + a.length + "人" : "");
}
/* 様子を取り込んで、描き直す */
function dayTook(d) {
  DAY = d; counts();
  Object.keys(LINKS).forEach(function (i) { if (LINKS[i].day) LINKS[i].st = dayState(LINKS[i]).st; });
  if (!$("todo").hidden) { pageDraw("k"); pageDraw("t"); absDraw(); }
  go();
}
function dayRead() {
  if (readingDay) return; readingDay = true;
  call("apiDay", [], function (d) { readingDay = false; dayTook(d); }, function (t) { readingDay = false; if (!$("todo").hidden) say(t); });
}
function dayState(l) {
  if (!NODES[l.a].sheet) return { how: "auto", st: "none", why: name(l.a) + "の、記録のスプレッドシートのURLが未登録です" };
  if (l.b === "tt") return { how: "auto", st: BOOT.tt ? "done" : "none", why: BOOT.tt ? "" : "時間割がまだです" };
  return { how: "auto", st: NODES[l.b].inner && DAY && !DAY.err ? "done" : "none", why: "" };
}

function row(o) {
  return '<li><button type="button" class="it' + (o.off || o.done ? " off" : "") + (o.done ? " done" : "") + '" ' + o.at + (o.box ? ' role="checkbox" aria-checked="' + !!o.done + '"' : "") + ">" +
    (o.box ? '<span class="bx" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.500 4.500 4.500L19 7.500"/></svg></span>' : '<span class="ln" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></span>') +
    '<span class="t"><span class="tx">' + esc(o.t) + "</span>" + (o.s ? "<small>" + esc(o.s) + "</small>" : "") + "</span>" + (o.e ? "<em" + (o.now ? ' class="now"' : "") + ">" + esc(o.e) + "</em>" : "") + "</button>" +
    (o.id ? '<button type="button" class="rm" data-drop="' + o.id + '" aria-label="' + esc(o.t) + 'を消す">✕</button>' : "") + "</li>";
}
function pageDraw(w) {
  var ul = $("pg" + w).querySelector("ul"), top = ul.scrollTop, a = document.activeElement, key = a && ul.contains(a) && ["ret", "todo", "jump"].map(function (x) { return a.dataset[x] ? "[data-" + x + '="' + a.dataset[x] + '"]' : ""; }).join("");
  $("sp" + w).querySelector("b").textContent = LEFT ? LEFT[w] : "－";
  if (!DAY) { ul.innerHTML = '<li class="none">読み込み中<span class="ldots" aria-hidden="true"></span></li>'; return; }
  var v = lines(w), miss = w === "k" && (!DAY.sheet || DAY.err);
  ul.innerHTML = (miss ? '<li class="none">' + esc(DAY.err || "宿題チェックの、記録のスプレッドシートのURLを登録すると、宿題・提出物・欠席の ToDo が自動で出ます") + (DAY.sheet ? "" : '<button type="button" data-edit="hw">登録する</button>') + "</li>" : "") + v.map(row).join("") + (!v.length && !miss ? '<li class="none">いまは、ありません</li>' : "");
  ul.scrollTop = top; if (key) { var b = ul.querySelector(key); if (b) b.focus({ preventScroll: true }); }
}
function absDraw() {
  var a = DAY && DAY.abs;
  $("absT").textContent = a ? (a.length ? "欠席 " + a.length + "人　" + bans(a) : "欠席 なし") : "欠席"; $("absgo").disabled = !a;
  var l = DAY && DAY.later || {}; $("absL").textContent = Object.keys(l).length ? "先の欠席　" + Object.keys(l).map(function (n) { return n + "番 " + spans(l[n]); }).join("／") : "";
  if (LATER) { laterDraw(); return; }
  if (KIDS && !$("pick").hidden) [].forEach.call($("kids").children, function (b) { var on = away(+b.dataset.kid); b.setAttribute("aria-pressed", on); b.querySelector("i").textContent = on ? "休" : ""; b.querySelector("small").textContent = l[b.dataset.kid] ? spans(l[b.dataset.kid]).replace(/・.*/, " ほか") : ""; });
}
/* 続いた日をまとめる（土日はとばす）：5/13〜5/15・5/20 */
function spans(a) {
  var out = [];
  a.forEach(function (d) { var s = out[out.length - 1], n = s && plus(s[1], dayOf(s[1]) === 5 ? 3 : 1); if (s && n === d) s[1] = d; else out.push([d, d]); });
  return out.map(function (s) { return md(s[0]) + (s[0] === s[1] ? "" : "〜" + md(s[1])); }).join("・");
}
/* 先の欠席：番号を長押しすると、その児童の先の日が週ごとに並ぶ。押した日が休みになる */
function later(n) { LATER = n; WEEKS = 4; $("pickT").textContent = n + "番 " + (KIDS.filter(function (x) { return x[0] === n; })[0] || ["", ""])[1] + "　先の欠席"; $("pickx").textContent = "番号へ戻る"; $("pickS").textContent = "休む日を押すと、すぐ保存します。もう一度押すと消えます。左の「週」を押すと、その週をまとめて入れます"; laterDraw(); $("pickx").focus({ preventScroll: true }); }
function laterDraw() {
  var t = DAY.today, m = plus(t, -((dayOf(t) + 6) % 7)), h = "", has = DAY.later[LATER] || [], a = document.activeElement, key = a && a.dataset.plan;
  if (dayOf(t) % 6 === 0) m = plus(m, 7);
  for (var w = 0; w < WEEKS; w++) {
    var ds = [0, 1, 2, 3, 4].map(function (i) { return plus(m, w * 7 + i); }), ok = ds.filter(function (d) { return d > t; });
    if (!ok.length) continue;
    h += '<button type="button" class="wk" data-plan="' + ok.join() + '" aria-label="' + md(ds[0]) + 'の週をまとめて">' + md(ds[0]) + "の週</button>" + ds.map(function (d) { var on = has.indexOf(d) >= 0; return d > t ? '<button type="button" data-plan="' + d + '" aria-pressed="' + on + '"><b>' + DOW[dayOf(d)] + "</b><span>" + md(d) + "</span><i>" + (on ? "休" : "") + "</i></button>" : "<span></span>"; }).join("");
  }
  $("kids").className = "plan"; $("kids").innerHTML = h + (WEEKS < 24 ? '<button type="button" class="wk more" data-more>もっと先の日を出す</button>' : "");
  if (key) { var b = $("kids").querySelector('[data-plan="' + key + '"]'); if (b) b.focus({ preventScroll: true }); }
}
function laterEnd() { LATER = 0; pickHead(); $("kids").className = ""; kidsDraw(); }
function pickHead() { $("pickT").textContent = (DAY ? mdw(DAY.today) : "きょう") + "の欠席"; $("pickx").textContent = "閉じる"; $("pickS").textContent = "押すとすぐ保存します。もう一度押すと出席に戻ります。長押しすると、先の日の欠席を入れられます。係の画面に出るまで、長くて2分ほどかかります"; }
function kidsDraw() { $("kids").innerHTML = KIDS.map(function (x) { return '<button type="button" data-kid="' + x[0] + '"><b>' + x[0] + "</b><span>" + esc(x[1]) + "<small></small></span><i></i></button>"; }).join(""); absDraw(); }
/* 入力欄。児童のページでは、番号で始めるとその児童に付く */
function typed(w) {
  var v = $("tx" + w).value.replace(/^\s+/, ""), m = w === "k" && /^([0-9０-９]{1,2})(?:\s*番\s*|[\s　]+)(\S.*)$/.exec(v), n = m ? +m[1].normalize("NFKC") : 0;
  return n ? { no: n, t: m[2].trim() } : { no: 0, t: v.trim() };
}
function formDraw(w) {
  var v = typed(w), box = $("when" + w), at = WHEN[w], t = DAY && DAY.today, kind = !at ? "" : at[0] === "w" ? "w" : at === t ? "0" : at === plus(t, 1) ? "1" : "d";
  $("add" + w).disabled = !v.t || !DAY; box.hidden = !v.t || !DAY; if (box.hidden) return;
  if (WHEN.pick === w) kind = "d";
  box.innerHTML = "<p>" + (v.no ? v.no + "番のToDo。休みの日は待ち、登校した日に上がります" : w === "k" ? "学級のToDo。「12番 手紙を渡す」のように番号で始めると、その児童に付きます" : "いつまで") + '</p><div class="seg" role="group" aria-label="いつまで">' +
    [["", "決めない"], ["0", "今日"], ["1", "あす"], ["d", "日を選ぶ"], ["w", "毎週"]].map(function (x) { return '<button type="button" data-when="' + x[0] + '" data-p="' + w + '" aria-pressed="' + (x[0] === kind) + '">' + x[1] + "</button>"; }).join("") + "</div>" +
    (kind === "d" ? '<input type="date" aria-label="いつまで" data-date="' + w + '" min="' + t + '" value="' + (at[0] === "w" ? "" : at) + '">' : "") +
    (kind === "w" ? '<div class="seg" role="group" aria-label="曜日">' + [1, 2, 3, 4, 5].map(function (i) { return '<button type="button" data-dow="' + i + '" data-p="' + w + '" aria-pressed="' + (at === "w" + i) + '">' + DOW[i] + "</button>"; }).join("") + "</div>" : "");
}
var sayT;
function say(t) { $("tsay").textContent = t; clearTimeout(sayT); if (t) sayT = setTimeout(function () { $("tsay").textContent = ""; }, 6000); }

/* 奥のページを前へ出す。前へ出る方が、自分の側から滑り込む */
function turn(w, quiet) {
  var was = PAGE; PAGE = w;
  ["k", "t"].forEach(function (x) { var on = x === w; $("pg" + x).classList.toggle("on", on); $("pg" + x).querySelector(".bd").inert = !on; $("sp" + x).setAttribute("aria-selected", on); $("sp" + x).tabIndex = on ? 0 : -1; });
  if (quiet || was === w || calm) return;
  $("pg" + w).animate([{ transform: "translateX(" + (w === "k" ? -56 : 56) + "px)", opacity: 0.35 }, { transform: "none", opacity: 1 }], { duration: 190, easing: "cubic-bezier(.2,.8,.3,1)" });
  $("pg" + was).animate([{ transform: "none", opacity: 1 }, { transform: "scale(.985)", opacity: 0.75 }, { transform: "none", opacity: 1 }], { duration: 190 });
}
function todo(w, abs) {
  if (!w) { if ($("todo").hidden) return; $("todo").hidden = true; pick(false); lit = null; render(); go(); $("flip").focus({ preventScroll: true }); return; }
  panel(false); manage(false); roster(false); table(false);
  $("todo").hidden = false; say(""); turn(w, true);
  if (!calm) $("deck").animate([{ transform: "scale(.94)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 160, easing: "ease-out" });
  ["k", "t"].forEach(function (x) { pageDraw(x); formDraw(x); }); absDraw();
  if (abs) pick(true); else $("sp" + w).focus({ preventScroll: true });
  if (!DAY || Date.now() - readAt > 20000) dayRead();
}
/* 欠席を入れる格子。名字は、開いている間だけ画面に置く */
function pick(v) {
  $("pick").hidden = !v; $("todo").classList.toggle("picking", v);
  LATER = 0; $("kids").className = "";
  if (!v) { KIDS = null; $("kids").textContent = ""; return; }
  pickHead(); $("pickx").focus({ preventScroll: true });
  $("kids").innerHTML = '<p>読み込み中<span class="ldots" aria-hidden="true"></span></p>';
  call("apiKids", [], function (r) {
    if ($("pick").hidden) return; KIDS = r;
    kidsDraw();
  }, function (t) { if ($("pick").hidden) return; $("kids").innerHTML = "<p></p>"; $("kids").firstChild.textContent = t; });
}
/* 先に画面を変え、書けなかった時は戻して、わけを出す。つづけて押した分は順に送る */
var LINE = [];
function send(fn, args, undo) { LINE.push([fn, args, undo]); if (LINE.length === 1) next(); }
function next() {
  var x = LINE[0]; if (!x) return; say("");
  function after() { LINE.shift(); next(); }
  call(x[0], x[1], function (r) {
    if (LINE.length === 1) { if (x[0] === "apiTodo") { DAY.todo = r; dayTook(DAY); } else dayTook(r); }
    if (x[0] === "apiAbsent") $("absS").textContent = LINE.length === 1 ? "宿題チェックとグループ分けに届いた" : "保存中";
    after();
  }, function (t) { x[2](); dayTook(DAY); if (x[0] === "apiAbsent") $("absS").textContent = ""; say("保存できませんでした：" + t); after(); });
}
function sendAdd(w) {
  var v = typed(w), at = WHEN[w] === "w" ? "" : WHEN[w]; if (!v.t || !DAY) return;
  var tmp = { id: "tmp" + Date.now(), w: w, no: v.no, t: v.t, due: at }; DAY.todo.list.push(tmp);
  $("tx" + w).value = ""; WHEN[w] = ""; delete WHEN.pick; dayTook(DAY); formDraw(w); $("tx" + w).focus();
  var ul = $("pg" + w).querySelector("ul"); ul.scrollTop = ul.scrollHeight;
  send("apiTodo", [{ add: { w: w, no: v.no, t: v.t, due: at } }], function () { DAY.todo.list = DAY.todo.list.filter(function (o) { return o !== tmp; }); if (!$("tx" + w).value) $("tx" + w).value = (v.no ? v.no + "番 " : "") + v.t; formDraw(w); });
}
$("todo").addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b) { if (e.target.id === "todo") todo(""); return; }
  var d = b.dataset; e.stopPropagation();
  if (d.sp) { turn(d.sp); b.focus({ preventScroll: true }); }
  else if (b.id === "todox") todo("");
  else if (b.id === "absgo") pick(true);
  else if (b.id === "pickx" && LATER) { var back = LATER; laterEnd(); $("kids").querySelector('[data-kid="' + back + '"]').focus({ preventScroll: true }); }
  else if ("more" in d) { WEEKS += 4; laterDraw(); }
  else if (d.plan) {
    var n1 = LATER, days = d.plan.split(","), old = DAY.later[n1] || [], put = days.some(function (x) { return old.indexOf(x) < 0; }), now = put ? old.concat(days.filter(function (x) { return old.indexOf(x) < 0; })).sort() : old.filter(function (x) { return days.indexOf(x) < 0; });
    if (now.length) DAY.later[n1] = now; else delete DAY.later[n1];
    $("absS").textContent = "保存中"; dayTook(DAY); send("apiAbsent", [n1, put, days], function () { if (old.length) DAY.later[n1] = old; else delete DAY.later[n1]; });
  }
  else if (b.id === "pickx") { pick(false); $("absgo").focus({ preventScroll: true }); }
  else if (b.id === "note1") { todo(""); table(true); }
  else if (d.edit) { todo(""); manage(true, d.edit); }
  else if (d.jump) visit(d.jump, "");
  else if (d.kid) {
    if (held) { held = false; return; } /* 長押しで開いた後の、指を離した分 */
    if (!DAY || !DAY.abs) return;
    var n = +d.kid, on = !away(n);
    DAY.abs = on ? DAY.abs.concat(n).sort(function (x, y) { return x - y; }) : DAY.abs.filter(function (x) { return x !== n; });
    $("absS").textContent = "保存中"; dayTook(DAY);
    send("apiAbsent", [n, on], function () { DAY.abs = on ? DAY.abs.filter(function (x) { return x !== n; }) : DAY.abs.concat(n).sort(function (x, y) { return x - y; }); });
  }
  else if (d.ret) {
    var k = DAY.today + "/" + d.ret, was = DAY.todo.ret[k]; if (was) delete DAY.todo.ret[k]; else DAY.todo.ret[k] = 1; dayTook(DAY);
    send("apiTodo", [{ ret: +d.ret, done: !was }], function () { if (was) DAY.todo.ret[k] = 1; else delete DAY.todo.ret[k]; });
  }
  else if (d.todo || d.drop) {
    var id = d.todo || d.drop, o = DAY.todo.list.filter(function (x) { return String(x.id) === id; })[0], all = DAY.todo.list; if (!o || /^tmp/.test(id)) return; /* まだ保存中の物 */
    if (d.drop) { DAY.todo.list = all.filter(function (x) { return x !== o; }); dayTook(DAY); send("apiTodo", [{ id: o.id, drop: 1 }], function () { DAY.todo.list = all; }); }
    else { var had = o.done; if (had) delete o.done; else o.done = DAY.today; dayTook(DAY); send("apiTodo", [{ id: o.id, done: !had }], function () { if (had) o.done = had; else delete o.done; }); }
  }
  else if (d.when !== undefined) { delete WHEN.pick; WHEN[d.p] = d.when === "0" ? DAY.today : d.when === "1" ? plus(DAY.today, 1) : d.when === "w" ? "w" + Math.min(5, dayOf(DAY.today) || 5) : ""; if (d.when === "d") WHEN.pick = d.p; formDraw(d.p); }
  else if (d.dow) { WHEN[d.p] = "w" + d.dow; formDraw(d.p); }
});
$("todo").addEventListener("input", function (e) { var w = e.target.dataset.tx; if (w) formDraw(w); });
$("todo").addEventListener("change", function (e) { var w = e.target.dataset.date; if (w) WHEN[w] = e.target.value; });
$("todo").addEventListener("submit", function (e) { e.preventDefault(); sendAdd(e.target.dataset.f); });
$("todo").addEventListener("keydown", function (e) {
  if (/^Arrow(Left|Right)$/.test(e.key) && e.target.dataset && e.target.dataset.sp) { var w = e.key === "ArrowLeft" ? "k" : "t"; turn(w); $("sp" + w).focus({ preventScroll: true }); }
});
/* 番号の長押し（0.5秒）・右クリック・Shift＋F10 で、先の欠席 */
var holdT = 0, held = false;
function holdOff() { clearTimeout(holdT); [].forEach.call(document.querySelectorAll("#kids .hold"), function (x) { x.classList.remove("hold"); }); }
$("kids").addEventListener("pointerdown", function (e) { var b = e.target.closest("[data-kid]"); held = false; if (!b || e.button || !DAY || !DAY.later) return; b.classList.add("hold"); holdT = setTimeout(function () { holdOff(); held = true; later(+b.dataset.kid); }, 500); });
["pointerup", "pointercancel", "pointerleave"].forEach(function (n) { $("kids").addEventListener(n, holdOff); });
$("kids").addEventListener("pointermove", function (e) { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 12) holdOff(); });
$("kids").addEventListener("contextmenu", function (e) { var b = e.target.closest("[data-kid]"); if (b || held || LATER) e.preventDefault(); if (!b || !DAY || !DAY.later) return; holdOff(); if (!LATER) later(+b.dataset.kid); });
document.addEventListener("pointerdown", function () { held = false; }, true);
document.addEventListener("click", function (e) { if (held) { held = false; e.stopPropagation(); e.preventDefault(); } }, true); /* 長押しで画面が替わった後、離した所の物を押さない */
/* 指で横に払っても入れ替わる */
var swipe = null;
$("deck").addEventListener("pointerdown", function (e) { swipe = e.pointerType === "touch" ? [e.clientX, e.clientY] : null; });
$("deck").addEventListener("pointerup", function (e) { if (!swipe || !$("pick").hidden) return; var x = e.clientX - swipe[0], y = e.clientY - swipe[1]; swipe = null; if (Math.abs(x) > 70 && Math.abs(x) > 2 * Math.abs(y)) turn(x > 0 ? "k" : "t"); });
