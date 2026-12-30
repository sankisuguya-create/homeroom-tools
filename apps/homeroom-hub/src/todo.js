/* ToDo：児童と教師の2ページ。本島の手前の小島から開く。ページの見出しは左右の背にあり、奥のページの背を押すと、さっと入れ替わる（児童はいつも左、教師は右）。
   児童のページは、宿題チェックから自動で出る物と、手で足した物。教師のページは、手で足した物だけ */
var DAY = null /* apiDay の返事 */, LEFT = null /* 残りの数 */, PAGE = "k", KIDS = null, WHEN = { k: "", t: "" }, readingDay = false,
  LATER = 0 /* 先の欠席を入れている番号 */, WEEKS = 4;
var DOW = "日月火水木金土";
function md(d) { return +d.slice(5, 7) + "/" + +d.slice(8, 10); }
function mdw(d) { return md(d) + "（" + DOW[dayOf(d)] + "）"; }
function dayOf(d) { return new Date(d + "T00:00:00Z").getUTCDay(); }
function plus(d, n) { var t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function bans(a) { return a.map(function (n) { return n + "番"; }).join("・"); }
/* 〆切：[文, 急ぎ方（3＝過ぎた 2＝今日 1＝3日以内 0＝まだ先）, 並べる順] */
function due(v) {
  if (!v) return ["", 0, "9"];
  var t = DAY.today, d = v[0] === "w" ? plus(t, +v[1] - (dayOf(t) || 7)) : v, n = Math.round((Date.parse(d) - Date.parse(t)) / 864e5);
  if (v[0] === "w") return ["毎週" + DOW[+v[1]], n <= 0 ? 2 : n <= 1 ? 1 : 0, d];
  return [n < 0 ? md(v) + " 超過" : !n ? "今日まで" : n === 1 ? "あすまで" : n <= 3 ? "あと" + n + "日" : mdw(v), n < 0 ? 3 : !n ? 2 : n <= 3 ? 1 : 0, v];
}
function away(n) { return (DAY.abs || []).indexOf(n) >= 0; }
/* 1ページ分の行。c＝残りに数えるか */
function lines(w) {
  var out = [], dated = [], t = DAY.todo;
  if (w === "k") {
    (DAY.back || []).forEach(function (b) {
      var key = DAY.today + "/" + b.no, say = [];
      if (b.miss && b.miss.ls.length) say.push("受けていない授業：" + b.miss.ls.map(function (x) { return x[0] + (x[1] > 1 ? x[1] : ""); }).join("・") + (b.miss.unk ? "（ほか" + b.miss.unk + "日は時間割なし）" : ""));
      if (b.work.length) say.push("休んだ間の宿題：" + b.work.join("・"));
      if (b.forms.length) say.push("受け取る：" + b.forms.join("・"));
      out.push({ at: 'data-ret="' + b.no + '"', box: 1, done: t.ret[key], t: b.no + "番　" + (b.from === b.to ? md(b.from) + "に欠席" : md(b.from) + "〜" + md(b.to) + "に欠席"), s: say.join("／"), c: 1 });
    });
    if (DAY.hw) out.push(DAY.hw.left.length ? { at: 'data-jump="hw"', t: "宿題　まだ " + DAY.hw.left.length + "人", s: bans(DAY.hw.left), c: 1 } : { at: 'data-jump="hw"', t: DAY.hw.say || "きょうの宿題は、全員そろいました", off: 1 });
    (DAY.forms || []).forEach(function (f) {
      var a = f.left.filter(away), b = f.left.filter(function (n) { return !away(n); }), d = due(f.due);
      dated.push(f.left.length ? { at: 'data-jump="once"', t: f.name + "　まだ " + f.left.length + "人", s: bans(b) + (a.length ? "（休み：" + bans(a) + "）" : ""), e: d[0], now: d[1], by: d[2], c: 1 } : { at: 'data-jump="once"', t: f.name + "　全員そろった", s: "", by: "99", off: 1 });
    });
  }
  t.list.filter(function (x) { return x.w === w; }).forEach(function (x) {
    var d = due(x.due), rest = x.no && away(x.no);
    dated.push({ at: 'data-todo="' + x.id + '"', id: x.id, box: 1, done: !!x.done, off: rest, t: (x.no ? x.no + "番　" : "") + x.t, s: rest && !x.done ? "休みのため、登校した日に上がります" : "", e: d[0], now: rest ? 0 : d[1], by: d[2], c: 1 });
  });
  /* 〆切の近い順。同じ日・〆切なしは、入れた順 */
  return out.concat(dated.map(function (x, i) { x.i = i; return x; }).sort(function (a, b) { return a.by < b.by ? -1 : a.by > b.by ? 1 : a.i - b.i; }));
}
function few(a) { return a.length > 5 ? a.length + "人" : a.join("・") + "番"; }
/* 欠席を入れる画面。宿題チェックが未登録の時は、わけの書いてある児童のページ */
function absent() { todo("k", !!(DAY && DAY.sheet)); aside("abs"); }
/* 残りの数と、急ぎの数 { n3 過ぎた, n2 今日, n1 3日以内 } */
var URG = { k: {}, t: {} };
function counts() {
  if (!DAY) return;
  LEFT = { k: 0, t: 0 };
  ["k", "t"].forEach(function (w) {
    var v = lines(w).filter(function (x) { return x.c && !x.done && !x.off; }), n = function (l) { return v.filter(function (x) { return (x.now || 0) === l; }).length; };
    LEFT[w] = v.length; URG[w] = { n3: n(3), n2: n(2), n1: n(1) };
  });
}
function pressing(w) { return (URG[w].n3 || 0) + (URG[w].n2 || 0); } /* 今日までに要る物 */
/* 急ぎの札 [文, 急ぎ方]。超過と本日は別々の札にする */
function urgs(w) { var u = URG[w]; return pressing(w) ? [u.n3 ? ["超過 " + u.n3, 3] : 0, u.n2 ? ["本日 " + u.n2, 2] : 0].filter(Boolean) : u.n1 ? [["3日以内 " + u.n1, 1]] : []; }
function urgSay(w) { return urgs(w).map(function (x) { return x[0]; }).join("・"); }
/* 様子を取り込んで、描き直す */
function dayTook(d) {
  DAY = d; counts(); lifts();
  Object.keys(LINKS).forEach(function (i) { if (LINKS[i].day) LINKS[i].st = dayState(LINKS[i]).st; });
  if (!$("todo").hidden) { pageDraw("k"); pageDraw("t"); absDraw(); }
  go();
}
function dayRead() {
  if (readingDay) return; readingDay = true;
  call("apiDay", [], function (d) { readingDay = false; dayTook(d); }, function (t) { readingDay = false; if (!$("todo").hidden) say(t); });
}
function dayState(l) {
  var src = l.a === "abs" || l.a === "tt" ? "hw" : l.a; /* 欠席と登校日は、宿題チェックのシートに置く */
  if (!(BOOT.apps[src] || {}).sheet && !(NODES[src] || {}).sheet) return { how: "auto", st: "none", why: (NODES[src] ? name(src) : "宿題チェック") + "の、記録のスプレッドシートのURLが未登録です" };
  if (l.b === "tt") return { how: "auto", st: BOOT.tt ? "done" : "none", why: BOOT.tt ? "" : "時間割がまだです" };
  if (l.b === "hw") return { how: "auto", st: DAY && !DAY.err ? "done" : "none", why: "" };
  return { how: "auto", st: NODES[l.b].inner && DAY && !DAY.err ? "done" : "none", why: "" };
}

var CAL = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.500" width="16" height="15" rx="2.500"/><path d="M4 10h16M8.500 3v4M15.500 3v4"/></svg>';
function row(o) {
  var u = o.done ? 0 : o.now || 0;
  return '<li class="u' + u + '"><button type="button" data-tier="main" class="it' + (o.off || o.done ? " off" : "") + (o.done ? " done" : "") + '" ' + o.at + (o.box ? ' role="checkbox" aria-checked="' + !!o.done + '"' : "") + ">" +
    (o.box ? '<span class="bx" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.500 4.500 4.500L19 7.500"/></svg></span>' : '<span class="ln" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></span>') +
    '<span class="t"><span class="tx">' + esc(o.t) + "</span>" + (o.s ? "<small>" + esc(o.s) + "</small>" : "") + "</span>" + (o.e && !o.id ? "<em>" + CAL + esc(o.e) + "</em>" : "") + "</button>" +
    (o.id ? '<button type="button" data-tier="std" class="du" data-due="' + o.id + '" aria-label="' + esc(o.t) + "の〆切" + (o.e ? "　" + esc(o.e) : "") + 'を変える" title="〆切を変える" aria-expanded="' + editing2(o.id) + '"><em' + (o.e ? "" : ' class="no"') + ">" + CAL + (o.e ? esc(o.e) : "〆切") + '</em></button><button type="button" data-tier="small" class="rm" data-drop="' + o.id + '" aria-label="' + esc(o.t) + 'を消す">✕</button>' : "") + (editing2(o.id) ? '<div class="when ed">' + whenHtml("e", item(o.id).due || "") + "</div>" : "") + "</li>";
}
function pageDraw(w) {
  var ul = $("pg" + w).querySelector("ul"), top = ul.scrollTop, a = document.activeElement, key = a && ul.contains(a) && ["ret", "todo", "jump", "due"].map(function (x) { return a.dataset[x] ? "[data-" + x + '="' + a.dataset[x] + '"]' : ""; }).join("");
  $("sp" + w).querySelector("b").textContent = LEFT ? LEFT[w] : "－";
  if (!DAY) { ul.innerHTML = '<li class="none">読み込み中<span class="ldots" aria-hidden="true"></span></li>'; return; }
  var v = lines(w), miss = w === "k" && (!DAY.sheet || DAY.err);
  ul.innerHTML = (miss ? '<li class="none">' + esc(DAY.err || "宿題チェックの、記録のスプレッドシートのURLを登録すると、宿題・提出物・欠席の ToDo が自動で出ます") + (DAY.sheet ? "" : '<button type="button" data-edit="hw">登録する</button>') + "</li>" : "") + v.map(row).join("") + (!v.length && !miss ? '<li class="none">いまは、ありません</li>' : "");
  if (w === "t") $("topT").textContent = mdw(DAY.today) + (urgSay("t") ? "　" + urgSay("t") : "");
  ul.scrollTop = top; if (key) { var b = ul.querySelector(key); if (b) b.focus({ preventScroll: true }); }
}
function absDraw() {
  var a = DAY && DAY.abs;
  $("absT").textContent = a ? (a.length ? "欠席　" + bans(a) : "欠席なし") : "欠席"; $("absgo").disabled = !a;
  var l = DAY && DAY.later || {}; $("absL").textContent = Object.keys(l).length ? "先の欠席　" + Object.keys(l).map(function (n) { return n + "番 " + spans(l[n]); }).join("／") : "";
  var s = DAY && DAY.seat, h = !s ? [] : [s.thin.length ? s.thin.map(function (x) { return x[0] + "班は" + (x[1] ? x[1] + "人" : "全員休み"); }).join("・") : "", s.lone.length ? "隣が休み　" + bans(s.lone) : ""].filter(Boolean);
  $("absH").textContent = h.join("／");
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
function later(n) { LATER = n; mark($("pick"), $("pickT"), ""); WEEKS = 4; $("pickT").textContent = n + "番 " + (KIDS.filter(function (x) { return x[0] === n; })[0] || ["", ""])[1] + "　先の欠席"; $("pickx").textContent = "番号へ戻る"; $("pickS").textContent = "押した日が欠席。左の「週」で、その週をまとめて"; laterDraw(); $("pickx").focus({ preventScroll: true }); }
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
function pickHead() { $("pickT").textContent = (DAY ? mdw(DAY.today) : "きょう") + "の欠席"; $("pickx").textContent = "閉じる"; $("pickS").textContent = "押すと欠席。長押しで、先の日の欠席"; mark($("pick"), $("pickT"), ABSUP ? "きょうの分を確かめる" : ""); }
/* 小さなノードが持ち上がった原因の操作を、開いた画面でも目立たせる。box＝色を付ける所、at＝わけの文を足す所、say＝わけ（無ければ消す） */
var ABSUP = false; /* 欠席の格子を、持ち上がっている時に開いた */
function mark(box, at, say) {
  box.classList.toggle("lifts", !!say); var b = at.querySelector(".why");
  if (!say) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement("span"); b.className = "why"; at.appendChild(b); } b.textContent = say;
}
function lifts() {
  mark($("ttin"), $("ttin").firstChild, ttShort() ? (DAY.tt ? "あと" + DAY.tt + "日分" : "次の時間割がまだ") : "");
  mark($("rosin"), $("rosin").firstChild, BOOT.roster && BOOT.roster.old ? "昨年度のまま" : "");
}
function kidsDraw() { $("kids").innerHTML = KIDS.map(function (x) { return '<button type="button" data-kid="' + x[0] + '"><b>' + x[0] + "</b><span>" + esc(x[1]) + "<small></small></span><i></i></button>"; }).join(""); absDraw(); }
/* 入力欄。児童のページでは、番号で始めるとその児童に付く */
function typed(w) {
  var v = $("tx" + w).value.replace(/^\s+/, ""), m = w === "k" && /^([0-9０-９]{1,2})(?:\s*番\s*|[\s　]+)(\S.*)$/.exec(v), n = m ? +m[1].normalize("NFKC") : 0;
  return n ? { no: n, t: m[2].trim() } : { no: 0, t: v.trim() };
}
/* 〆切の欄。足す欄の下にいつも見えている。行の〆切の札を押すと、同じ欄がその行のすぐ下に開き、押すとすぐ変わる（EDIT）。欄の名前：k・t＝足す欄、e＝行の下 */
var EDIT = null, WIDE = { k: "", t: "", e: "" } /* 日・曜日を選んでいる途中 */;
function item(id) { return DAY && DAY.todo.list.filter(function (x) { return String(x.id) === String(id); })[0]; }
function editing2(id) { return !!EDIT && !!id && String(EDIT.id) === String(id); }
function whenHtml(p, at) {
  var t = DAY.today, kind = WIDE[p] || (!at ? "" : at[0] === "w" ? "w" : at === t ? "0" : at === plus(t, 1) ? "1" : "d");
  return '<div class="seg" role="group" aria-label="〆切">' +
    [["", "なし"], ["0", "今日"], ["1", "あす"], ["d", kind === "d" && at && at[0] !== "w" ? md(at) : "日付"], ["w", at[0] === "w" ? "毎週" + DOW[+at[1]] : "毎週"]].map(function (x) { return '<button type="button" data-when="' + x[0] + '" data-p="' + p + '" aria-pressed="' + (x[0] === kind) + '">' + x[1] + "</button>"; }).join("") + "</div>" +
    (WIDE[p] === "d" ? '<input type="date" aria-label="〆切の日" data-date="' + p + '" min="' + t + '" value="' + (at[0] === "w" ? "" : at) + '">' : "") +
    (WIDE[p] === "w" ? '<div class="seg" role="group" aria-label="曜日">' + [1, 2, 3, 4, 5].map(function (i) { return '<button type="button" data-dow="' + i + '" data-p="' + p + '" aria-pressed="' + (at === "w" + i) + '">' + DOW[i] + "</button>"; }).join("") + "</div>" : "");
}
function whenDraw(p) { if (p === "e") pageDraw(EDIT.w); else formDraw(p); }
function whenBox(p) { return p === "e" ? document.querySelector(".when.ed") : $("when" + p); }
function formDraw(w) {
  var box = $("when" + w), a = document.activeElement, key = a && box.contains(a) && a.dataset.when;
  $("add" + w).disabled = !typed(w).t || !DAY; box.hidden = !DAY; if (box.hidden) return;
  box.innerHTML = "<b>" + CAL + "〆切</b>" + whenHtml(w, WHEN[w]);
  if (key !== false && key != null) { var b = box.querySelector('[data-when="' + key + '"]'); if (b) b.focus({ preventScroll: true }); }
}
/* 行の下の欄を開く・閉じる */
function dueEdit(x) {
  var was = EDIT; EDIT = x; WIDE.e = ""; if (was && (!x || was.w !== x.w)) pageDraw(was.w); if (x) pageDraw(x.w);
  var b = x ? whenBox("e").querySelector("[aria-pressed=true]") : was && document.querySelector('[data-due="' + was.id + '"]'); if (b) b.focus({ preventScroll: true });
  if (x) whenBox("e").scrollIntoView({ block: "nearest" });
}
/* 〆切を決める。行の下の欄なら、その ToDo へすぐ保存する。足す欄なら、次に足す ToDo に付ける */
function setDue(p, v) {
  WIDE[p] = ""; if (p !== "e") { WHEN[p] = v; formDraw(p); return; }
  var o = EDIT && item(EDIT.id); if (!o) { EDIT = null; return; }
  var had = o.due || "", id = o.id; o.due = v; dueEdit(null); dayTook(DAY);
  var b = document.querySelector('[data-due="' + id + '"]'); if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: "nearest" }); } /* 並びが変わっても、見失わない */
  if (had !== v) send("apiTodo", [{ id: id, due: v }], function () { var x = item(id); if (x) x.due = had; });
}
var sayT;
function say(t) { $("tsay").textContent = t; clearTimeout(sayT); if (t) sayT = setTimeout(function () { $("tsay").textContent = ""; }, 6000); }

/* 前のページの、奥のページと重ならない所（奥のページを出した時に押した所）を、もう一度押したか。押せば元のページへ戻る。足す欄の周りと番号の格子は除く */
function other(w) { return w === "k" ? "t" : "k"; }
function edge(e) {
  var p = $("pg" + PAGE), o = $("pg" + other(PAGE)), r = $("deck").getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  function has(q) { return x >= q.offsetLeft && x < q.offsetLeft + q.offsetWidth && y >= q.offsetTop && y < q.offsetTop + q.offsetHeight; }
  return p.contains(e.target) && !e.target.closest("form,input") && has(p) && !has(o);
}
/* 奥のページを前へ出す。前へ出る方が、自分の側から滑り込む */
function turn(w, quiet) {
  var was = PAGE; PAGE = w;
  ["k", "t"].forEach(function (x) { var on = x === w; $("pg" + x).classList.toggle("on", on); $("pg" + x).querySelector(".bd").inert = !on; $("sp" + x).setAttribute("aria-selected", on); $("sp" + x).tabIndex = on ? 0 : -1; });
  if (quiet || was === w || calm) return;
  $("pg" + w).animate([{ transform: w === "k" ? "translate(-56px,-24px)" : "translate(56px,24px)", opacity: 0.35 }, { transform: "none", opacity: 1 }], { duration: 190, easing: "cubic-bezier(.2,.8,.3,1)" });
  $("pg" + was).animate([{ transform: "none", opacity: 1 }, { transform: "scale(.985)", opacity: 0.75 }, { transform: "none", opacity: 1 }], { duration: 190 });
}
var QUICK = false; /* 盤の「欠席」から番号の格子だけを開いた時。閉じたら、そのまま盤へ戻る */
function todo(w, abs) {
  EDIT = null; WIDE = { k: "", t: "", e: "" };
  if (!w) { QUICK = false; if ($("todo").hidden) return; $("todo").hidden = true; pick(false); lit = null; aside(""); render(); go(); $("cfg").focus({ preventScroll: true }); return; }
  panel(false); manage(false); roster(false); table(false);
  $("todo").hidden = false; say(""); turn(w, true);
  if (!calm) $("deck").animate([{ transform: "scale(.94)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 160, easing: "ease-out" });
  ["k", "t"].forEach(function (x) { pageDraw(x); formDraw(x); }); absDraw();
  QUICK = !!abs; if (abs) pick(true); else $("sp" + w).focus({ preventScroll: true });
  if (!DAY || Date.now() - readAt > 20000) dayRead();
}
/* 欠席を入れる格子。名字は、開いている間だけ画面に置く */
var SEEN = ""; /* 番号の格子を開いた日 */
function pick(v) {
  $("pick").hidden = !v; $("todo").classList.toggle("picking", v);
  LATER = 0; $("kids").className = "";
  ABSUP = !!v && unseen(); if (!v) { mark($("pick"), $("pickT"), ""); KIDS = null; $("kids").textContent = ""; if (QUICK) todo(""); return; }
  pickHead(); $("pickx").focus({ preventScroll: true });
  $("kids").innerHTML = '<p>読み込み中<span class="ldots" aria-hidden="true"></span></p>';
  call("apiKids", [], function (r) {
    if ($("pick").hidden) return; KIDS = r;
    kidsDraw();
    if (DAY && SEEN !== DAY.today) { SEEN = DAY.today; if (!DAY.seen) { DAY.seen = true; go(); call("apiSeen", [], function () {}, function () {}); } } /* 覚えられなくても、次に開いた時にまた上がるだけ */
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
  var v = typed(w), at = WHEN[w]; if (!v.t || !DAY) return;
  var tmp = { id: "tmp" + Date.now(), w: w, no: v.no, t: v.t, due: at }; DAY.todo.list.push(tmp);
  $("tx" + w).value = ""; WHEN[w] = WIDE[w] = ""; dayTook(DAY); formDraw(w); $("tx" + w).focus();
  var nw = $("pg" + w).querySelector('[data-todo="' + tmp.id + '"]'); if (nw) nw.scrollIntoView({ block: "nearest" }); /* 〆切の順の所に入る */
  send("apiTodo", [{ add: { w: w, no: v.no, t: v.t, due: at } }], function () { DAY.todo.list = DAY.todo.list.filter(function (o) { return o !== tmp; }); if (!$("tx" + w).value) $("tx" + w).value = (v.no ? v.no + "番 " : "") + v.t; formDraw(w); });
}
$("todo").addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b) { if (e.target.id === "todo") todo(""); else if (edge(e)) turn(other(PAGE)); return; }
  var d = b.dataset; e.stopPropagation();
  if (d.sp) { turn(d.sp === PAGE ? other(PAGE) : d.sp); $("sp" + PAGE).focus({ preventScroll: true }); }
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
  else if (d.due) { var x2 = item(d.due); if (!x2 || /^tmp/.test(d.due)) return; dueEdit(editing2(d.due) ? null : { id: x2.id, w: x2.w }); }
  else if (d.when !== undefined) {
    if (d.when === "d" || d.when === "w") { WIDE[d.p] = d.when; whenDraw(d.p); var q = whenBox(d.p).querySelector("input") || whenBox(d.p).querySelector("[data-dow]"); if (q) { q.focus({ preventScroll: true }); try { if (q.showPicker) q.showPicker(); } catch (x) {} } }
    else setDue(d.p, d.when === "0" ? DAY.today : d.when === "1" ? plus(DAY.today, 1) : "");
  }
  else if (d.dow) setDue(d.p, "w" + d.dow);
});
$("todo").addEventListener("input", function (e) { var w = e.target.dataset.tx; if (w) formDraw(w); });
$("todo").addEventListener("change", function (e) { var w = e.target.dataset.date; if (w && e.target.value) setDue(w, e.target.value); });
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
