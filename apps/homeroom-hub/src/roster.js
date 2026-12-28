/* 名簿：1回貼って、登録してある全部のアプリへ配る画面。貼った文はこの場で読み、要る列（番号・氏名・よみ・性別・メール）だけを残して捨てる */
var ROS = { draft: null, sets: null, res: null, busy: false, turn: 0 };
var HubPaste = (function () {
  function half(s) { return String(s == null ? "" : s).normalize("NFKC").trim(); }
  function bare(s) { return half(s).replace(/\s/g, ""); }
  function two(s) { var m = /^(\d{1,2})[組年番]?$/.exec(bare(s)); return m ? +m[1] : 0; }
  var COL = [["skip", /^正式(?!名前$)|保護者|緊急|兄弟/], ["full", /^正式名前$/], ["mail", /メール|mail|アドレス/i], ["code", /^(生徒コード|児童コード|児童ID|児童番号|学籍番号)$/i], ["sk", /^(せい|姓(ふりがな|よみ))$/], ["mk", /^(めい|名(ふりがな|よみ))$/], ["kana", /ふりがな|フリガナ|よみ|ヨミ|^(氏名)?かな$|^(氏名)?カナ$/], ["sei", /^姓$/], ["mei", /^名$/], ["name", /^(児童)?氏名$|^名前$|^児童名$|^なまえ$/], ["sex", /^性別?$|^男女$/], ["grade", /^学年$|^年$/], ["cls", /^(組|学級|クラス)$/], ["no", /^(出席|名簿)?番号?$|^no\.?$/i]];
  /* タブ区切り。セルの中の改行（Excel は "…" で囲む）で行を割らない */
  function cells(text) { var rows = [], row = [], cell = "", q = false, head = true, t = String(text).replace(/\r\n?/g, "\n");
    for (var i = 0; i < t.length; i++) { var ch = t[i];
      if (q) { if (ch !== '"') cell += ch === "\n" ? " " : ch; else if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else if (ch === '"' && head && /^"(?:[^"]|"")*"(?=[\t\n]|$)/.test(t.slice(i, i + 4000))) { q = true; head = false; }
      else if (ch === "\t" || ch === "\n") { row.push(cell.trim()); cell = ""; head = true; if (ch === "\n") { rows.push(row); row = []; } }
      else { cell += ch; head = false; } }
    row.push(cell.trim()); rows.push(row); return rows; }
  /* 返す：{ school:[[学年,組,番号,氏名,よみ,メール,児童コード]]（2つ以上の学年が入った表の時だけ）, sets:[{ grade, cls, rows:[[番号,氏名,よみ,性別,メール]] }], err } */
  /* CSS の「席替え用にコピー」の終わりに付く行：転出入の予約／（空）／転出・転入／日付／番号／名前／性別 */
  var MARK = "転出入の予約";
  function read(text) {
    var all = cells(text).filter(function (r) { return r.some(Boolean); }), mv = all.filter(function (r) { return r[0] === MARK; }), v = all.filter(function (r) { return r[0] !== MARK; }), out = parse(v);
    if (mv.length && out.sets.length === 1) out.sets[0].mv = mv.map(function (r) { return { kind: r[2] === "転入" ? "in" : "out", date: r[3] || "", no: two(r[4]), name: r[5] || "", sex: r[6] || "" }; });
    return out;
  }
  function parse(v) {
    var c = null, at = -1, g0 = 0, c0 = 0;
    for (var i = 0; i < Math.min(6, v.length) && !c; i++) {
      var t = {}, n = 0; v[i].forEach(function (h, j) { for (var k = 0; k < COL.length; k++) if (COL[k][1].test(bare(h))) { if (COL[k][0] !== "skip" && t[COL[k][0]] === undefined) { t[COL[k][0]] = j; n++; } break; } });
      if ((t.name !== undefined || t.sei !== undefined) && !v[i].some(function (x) { return /^\d+$/.test(half(x)); })) { c = t; at = i; }
      else { var m = /(\d{1,2})年\s*(\d{1,2})組/.exec(half(v[i].join(" "))); if (m) { g0 = +m[1]; c0 = +m[2]; } }
    }
    if (!c) { /* 見出しが無い時：値の形から決める */
      c = {}; at = -1; var w = Math.max.apply(null, [0].concat(v.map(function (r) { return r.length; })));
      var most = function (j, f) { var a = v.map(function (r) { return half(r[j]); }).filter(Boolean); return a.length && a.filter(f).length / a.length > 0.8; };
      for (var j = 0; j < w; j++) {
        if (c.mail === undefined && most(j, function (x) { return x.indexOf("@") > 0; })) c.mail = j;
        else if (c.sex === undefined && most(j, function (x) { return /^(男|女)子?$/.test(x); })) c.sex = j;
        else if (most(j, function (x) { return /^\d{1,2}$/.test(x); })) c.no = j; /* 学年・組・番号と並ぶ時は、最後の数字の列が番号 */
        else if (most(j, function (x) { return /^[ぁ-んァ-ヶー\s]+$/.test(x); })) { if (c.kana === undefined) c.kana = j; }
        else if (c.name === undefined && most(j, function (x) { return /[^\d\s.\-@A-Za-z_]/.test(x); })) c.name = j;
      }
      if (c.name === undefined && c.kana !== undefined) { c.name = c.kana; delete c.kana; }
    }
    if (c.name === undefined && c.sei === undefined) return { sets: [], err: "氏名の列が見つかりません。見出しに「氏名」のある名簿を、見出しごと貼ってください" };
    var by = {}, order = [], err = "", school = [], many = {}, kana = function (q) { return (q("sk") + " " + q("mk")).trim() || q("kana"); };
    if (c.grade !== undefined && c.cls !== undefined) v.slice(at + 1).forEach(function (r) { var g = two(r[c.grade]); if (g) many[g] = 1; });
    many = Object.keys(many).length > 1;
    v.slice(at + 1).forEach(function (r) {
      var q = function (k) { return c[k] === undefined ? "" : half(r[c[k]]); }, name = ((q("sei") + " " + q("mei")).trim() || q("name") || q("full")).replace(/\s+/g, " ").trim(); if (!name) return;
      if (many) { school.push([two(q("grade")), q("cls"), two(q("no")) || "", name, kana(q), q("mail").indexOf("@") > 0 ? q("mail") : "", q("code").split("@")[0]]); if (!two(q("cls")) || !two(q("no"))) return; } /* 特別支援学級など、組が数字でない児童は全校の表にだけ入れる */
      var g = two(q("grade")) || g0, k = two(q("cls")) || c0, id = g + "-" + k, s = by[id]; if (!s) { s = by[id] = { grade: g, cls: k, rows: [], seen: {} }; order.push(s); }
      var no = c.no === undefined ? s.rows.length + 1 : two(q("no")); if (!no) { err = err || name + "の番号が読めません"; return; }
      if (s.seen[no]) { err = err || (k ? k + "組の" : "") + no + "番が2回あります"; return; } s.seen[no] = 1;
      var sex = q("sex").charAt(0); s.rows.push([no, name, kana(q), sex === "男" || sex === "女" ? sex : "", q("mail").indexOf("@") > 0 ? q("mail") : ""]);
    });
    order.forEach(function (s) { delete s.seen; s.rows.sort(function (a, b) { return a[0] - b[0]; }); });
    if (!order.length && !err) err = "児童が1人も読めませんでした";
    order.sort(function (a, b) { return a.grade - b.grade || a.cls - b.cls; }); if (many) order.forEach(function (s) { s.school = school; });
    return { sets: err ? [] : order, err: err };
  }
  return { read: read };
})();

var HELD = null; /* 画面の外を押して閉じた時の、まだ反映していない名簿と、書きかけの転入・転出。画面を閉じるまで、この場にだけ持つ */
function roster(v, kept) {
  if (!v) { if ($("ros").hidden) return; HELD = kept && !ROS.busy && !ONE.busy ? { draft: ROS.draft && ROS.draft.rows ? ROS.draft : null, kind: ONE.kind, x: ONE.res || !$("onef") ? ONE.x : oneForm() } : null; $("ros").hidden = true; aside(""); ONE = { kind: "out", x: null, res: null, busy: false, err: "", done: "" }; ROS = { draft: null, sets: null, res: null, busy: false, turn: ROS.turn + 1 }; $("rospaste").value = ""; return; }
  panel(false); manage(false); table(false); todo(""); $("ros").hidden = false; $("rosx").focus({ preventScroll: true });
  aside("ros"); $("roshw").hidden = !(BOOT.apps.hw || {}).sheet;
  var h = HELD; HELD = null; if (h) { ONE.kind = h.kind; ONE.x = h.x; }
  if (h && h.draft) took2(h.draft); else if (BOOT.roster) ask(null, null); else show();
}
/* 見せる（go が null）・書く。答えが遅れて来ても、いちばん新しい問い合わせの分だけを使う */
function ask(draft, want) {
  var my = ++ROS.turn; ROS.busy = true; ROS.err = ""; ROS.draft = draft; show(want ? "反映しています" : "いまの名簿とくらべています");
  call("apiRosterRun", [draft, want], function (r) {
    if (my !== ROS.turn) { if (r.boot) BOOT = r.boot; return; }
    ROS.busy = false; if (r.need) { ROS.draft = r.need; ROS.res = null; show(); return; }
    ROS.res = r; ROS.draft = r.draft ? Object.assign(r.me, { school: (draft || {}).school, mv: (draft || {}).mv }) : null; if (r.boot) { BOOT = r.boot; rebuild(); fly(true); } show("", !!want);
  }, function (t) { if (my !== ROS.turn) return; ROS.busy = false; ROS.err = t; if (draft === "hw") ROS.draft = null; show(); });
}
function took2(o) { ROS.res = null; ROS.draft = o; ROS.sets = null; if (o.grade && o.cls) ask(o, null); else show(); }
/* アプリごとの結果の行。見せる時・書いた後のどちらにも使う */
function told(apps) {
  /* 手を打つ物だけを1行ずつ出す。同じ物は名前だけ、シートの無い物は畳む */
  var same = apps.filter(function (a) { return !a.none && !a.stop && !a.moved && !a.did && !a.n && !a.left.length; }), none = apps.filter(function (a) { return a.none; });
  return apps.filter(function (a) { return same.indexOf(a) < 0 && !a.none; }).map(function (a) {
    var s = a.stop ? a.stop : a.moved ? "見せた後に名簿が変わったので、まだ書いていません：" + a.say.join("、") : a.did ? "反映しました" : a.n ? a.say.join("、") : "同じです";
    return '<li class="' + (a.stop ? "stop" : a.did ? "did" : a.n ? "todo" : "") + '"><b>' + esc(a.name) + "</b><span>" + esc(s) + a.left.map(function (x) { return "<small>" + esc(x) + "</small>"; }).join("") + "</span></li>";
  }).join("") + (same.length ? "<li><b>同じです</b><span>" + esc(same.map(function (a) { return a.name; }).join("・")) + "</span></li>" : "") +
    (none.length ? '<li class="fold"><details><summary>シートが未登録です　' + none.length + "</summary>" + none.map(function (a) { return '<p><b>' + esc(a.name) + '</b><button type="button" data-reg="' + a.id + '">登録する</button></p>'; }).join("") + "</details></li>" : "");
}
function show(wait, done) {
  var b = BOOT.roster, r = ROS.res, me = ROS.draft && ROS.draft !== "hw" ? ROS.draft : r && r.me, h = "", todo = r ? r.apps.filter(function (a) { return a.n && !a.stop; }) : [];
  $("rosnow").textContent = b ? (b.old ? "昨年度の名簿（" + b.grade + "年" + b.cls + "組）のままです。今年度の名簿を貼ってください" : b.grade + "年" + b.cls + "組　" + b.n + "人（" + b.at.slice(5).split("-").map(Number).join("/") + " に貼った名簿）") : ROS.draft ? "まだ反映していません" : "まだ貼っていません";
  lifts(); if (ROS.err || !b || b.old || (ROS.draft && !r)) $("rosin").open = true; else if (done) $("rosin").open = false; /* 先生が開いた欄は、読み込みが終わっても閉じない */
  if (ROS.err) h += '<p class="bad" role="alert">' + esc(ROS.err) + "</p>";
  if (b && b.old && r && !ROS.draft && !ROS.sets) h += '<h3>今年度の名簿に替える</h3><ul class="ros"><li class="todo"><b>校務盤</b><span>校務システムの全校の名簿を、下の枠に貼る<small>これ1回で、前の年度の控えを作ってから、全部のアプリが今年度に替わります。何をするかは、反映する前に出ます</small></span></li></ul>';
  if (ROS.sets) h += '<p>何組の名簿を使いますか</p><p class="fld">' + ROS.sets.map(function (s, i) { return '<button type="button" data-set="' + i + '">' + (s.grade ? s.grade + "年" : "") + (s.cls ? s.cls + "組" : "組なし") + "（" + s.rows.length + "人）</button>"; }).join("") + "</p>";
  if (me && me.rows) {
    var no = me.rows.filter(function (x) { return !x[4]; });
    h += "<h3>" + (ROS.draft ? "貼った名簿：" : "") + (me.grade && me.cls ? me.grade + "年" + me.cls + "組　" : "") + me.rows.length + "人</h3>";
    if (!me.grade || !me.cls) h += '<form id="rosgc" class="fld"><label>学年<input name="g" inputmode="numeric" maxlength="1" value="' + esc(me.grade || (b && b.grade) || "") + '"></label><label>組<input name="c" inputmode="numeric" maxlength="2" value="' + esc(me.cls || (b && b.cls) || "") + '"></label><button class="main">次へ</button></form>';
    if (r) h += '<ul class="ros">' + told(r.apps) + (NODES.grp && NODES.grp.inner ? "<li><b>グループ分け</b><span>" + (ROS.draft ? "反映すると、次に開いた時から同じになります" : "開くたびに、この名簿になります") + "</span></li>" : "") + "</ul>";
    if (r && (r.resv || []).length) h += "<h3>転出入の予約</h3><ul class=\"ros\">" + r.resv.map(function (x) {
      return '<li class="' + (x.why || (x.bad || []).length ? "stop" : x.done || x.had ? "did" : "todo") + '"><b>' + (x.kind === "in" ? "転入" : "転出") + "</b><span>" + esc(x.no + "番 " + x.name) + "（" + (x.date ? md(x.date) + (x.kind === "in" ? "から" : "まで") : "日付なし") + "）" +
        (x.why ? "<small>" + esc(x.why) + "</small>" : (x.bad || []).map(function (t) { return "<small>" + esc(t) + "</small>"; }).join("") || "<small>" + (x.done ? "入れました" : x.had ? "もう入っています" : "反映すると、各アプリにもこの日付で入ります") + "</small>") + "</span></li>";
    }).join("") + "</ul>";
    if (r && no.length) h += '<p class="sub">メールなし：' + (no.length === me.rows.length ? "全員" : no.map(function (x) { return x[0] + "番"; }).join("・")) + "</p>";
    if (!wait && r && (todo.length || ROS.draft)) h += '<p class="fld"><button type="button" class="main" id="rosgo">' + (todo.length ? todo.length + "つのアプリに反映する" : (r.resv || []).some(function (x) { return !x.had && !x.why; }) ? "予約を反映する" : "この名簿を覚える") + "</button>" + (ROS.draft ? '<button type="button" id="rosno">やめる</button>' : "") + "</p>";
    h += "<details><summary>名簿の中身を見る</summary><table>" + me.rows.map(function (x) { return "<tr><td>" + x[0] + "</td><td>" + esc(x[1]) + "</td><td>" + esc(x[2]) + "</td><td>" + esc(x[3]) + "</td><td>" + (x[4] ? "メールあり" : "") + "</td></tr>"; }).join("") + "</table></details>";
  }
  $("rosout").innerHTML = h; $("ros").setAttribute("aria-busy", !!wait);
  if (wait) busy($("rossay"), wait); else $("rossay").textContent = done && r ? (r.apps.some(function (a) { return a.stop || a.moved; }) ? "反映できなかったアプリがあります" : (r.resv || []).some(function (x) { return x.why || (x.bad || []).length; }) ? "名簿は反映しました。予約に、入れられなかった物があります" : "反映しました") : "";
  $("rosdel").hidden = !b; $("rosone").hidden = !(b && !b.old && r && r.me && !ROS.draft); if (!$("rosone").hidden && !ONE.busy) one();
}
$("rospaste").addEventListener("input", function () {
  var t = this.value; this.value = ""; if (!t.trim()) return; /* 配慮の程度など、要らない列を画面に残さない */
  var r = HubPaste.read(t); ROS.turn++; ROS.busy = false; ROS.res = null; ROS.draft = null; ROS.sets = null; ROS.err = r.err;
  if (r.sets.length > 1) ROS.sets = r.sets; else if (r.sets.length) return took2(r.sets[0]);
  show();
});
$("ros").addEventListener("submit", function (e) {
  e.preventDefault(); var f = e.target.elements, g = +f.g.value.normalize("NFKC"), c = +f.c.value.normalize("NFKC");
  if (!(g >= 1 && g <= 6 && c >= 1)) { ROS.err = "学年と組を、数字で入れてください"; show(); return; }
  took2({ grade: g, cls: c, rows: ROS.draft.rows });
});
$("ros").addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b || ROS.busy && b.id !== "rosx") return; var d = b.dataset;
  if (b.id === "rosx") { roster(false); $("cfg").focus(); }
  else if (b.id === "roshw") ask("hw", null);
  else if (d.set !== undefined) took2(ROS.sets[+d.set]);
  else if (d.reg) { roster(false); manage(true, d.reg); }
  else if (b.id === "rosno") { ROS.draft = ROS.res = null; if (BOOT.roster) ask(null, null); else show(); }
  else if (b.id === "rosgo") { var sig = {}; ROS.res.apps.forEach(function (a) { if (a.n && !a.stop) sig[a.id] = a.sig; }); ask(ROS.draft, sig); }
  else if (b.id === "rosdel") {
    if (!d.sure) { d.sure = 1; b.textContent = "もう一度押すと消えます"; return; }
    call("apiRosterForget", [], function (x) { delete d.sure; b.textContent = "校務盤から名簿を消す"; BOOT = x; ROS.res = ROS.draft = null; rebuild(); show(); toast("校務盤から消しました。各アプリの名簿は、そのままです"); }, toast);
  }
});

/* 転入・転出を1人だけ入れる。児童と日付を選ぶ → アプリごとに何が変わるかを見る → 入れる。取り消しも同じ道を通る */
var ONE = { kind: "out", x: null, res: null, busy: false, err: "", done: "" };
var ONESAY = { out: "転出を入れました", in: "転入を入れました", unout: "転出を取り消しました", unin: "転入を取り消しました" };
function md(d) { return d.slice(5).split("-").map(Number).join("/"); }
function ymd() { var d = new Date(), p = function (n) { return ("0" + n).slice(-2); }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
function one(wait) {
  var r = ROS.res, k = ONE.kind, x = ONE.x || {}, h = "", res = ONE.res, mv = r.mv || [], gone = {}, n = res ? res.apps.filter(function (a) { return a.n && !a.stop; }).length : 0;
  mv.forEach(function (m) { if (m.out) gone[m.no] = 1; });
  h += '<p class="fld seg2"><button type="button" data-one="out" aria-pressed="' + (k === "out") + '">転出</button><button type="button" data-one="in" aria-pressed="' + (k === "in") + '">転入</button></p><form id="onef" class="fld">';
  if (k === "out") h += '<label>児童<select name="no"><option value="">選ぶ</option>' + r.me.rows.filter(function (y) { return !gone[y[0]]; }).map(function (y) { return '<option value="' + y[0] + '"' + (x.no === y[0] ? " selected" : "") + ">" + y[0] + "　" + esc(y[1]) + "</option>"; }).join("") + "</select></label>";
  else h += '<label>番号<input name="no" inputmode="numeric" maxlength="2" value="' + esc(x.no || Math.max.apply(null, r.me.rows.map(function (y) { return y[0]; }).concat(mv.map(function (m) { return m.no; }))) + 1) + '"></label><label>氏名（姓と名の間を空ける）<input class="w" name="name" maxlength="40" autocomplete="off" value="' + esc(x.name) + '"></label><label>よみ<input class="w" name="kana" maxlength="60" autocomplete="off" value="' + esc(x.kana) + '"></label><label>性別<select name="sex">' + ["", "男", "女"].map(function (s) { return "<option" + (x.sex === s ? " selected" : "") + ">" + s + "</option>"; }).join("") + '</select></label><label>メール（後でもよい）<input class="w" name="mail" autocomplete="off" value="' + esc(x.mail) + '"></label>';
  h += "<label>" + (k === "out" ? "最後に登校する日" : "最初に登校した日") + '<input class="d" type="date" name="date" value="' + esc(x.date || ymd()) + '"></label><button' + (res ? "" : ' class="main"') + ">確かめる</button></form>";
  if (ONE.err) h += '<p class="bad" role="alert">' + esc(ONE.err) + "</p>";
  if (res) h += "<h3>" + esc(res.x.no + "番 " + res.x.name) + "　" + ({ out: "転出", in: "転入", unout: "転出の取り消し", unin: "転入の取り消し" })[res.x.kind] + '</h3><ul class="ros">' + told(res.apps) + "</ul>";
  if (res && !ONE.done) h += '<p class="fld"><button type="button" class="main" data-onego="1">' + (n ? n + "つのアプリに入れる" : "校務盤の名簿だけに入れる") + '</button><button type="button" data-oneno="1">やめる</button></p>';
  h += '<p role="status" id="onesay"></p>';
  if (mv.length) h += '<h3>今年度の転入・転出</h3><ul class="ros">' + mv.map(function (m) { return [["in", "転入", "から"], ["out", "転出", "まで"]].filter(function (t) { return m[t[0]]; }).map(function (t) { return "<li><b>" + t[1] + "</b><span>" + esc(m.no + "番 " + m.name) + "（" + md(m[t[0]]) + t[2] + '）</span><button type="button" data-undo="un' + t[0] + '" data-no="' + m.no + '">取り消す</button></li>'; }).join(""); }).join("") + "</ul>";
  $("oneout").innerHTML = h; if (wait) busy($("onesay"), wait); else $("onesay").textContent = ONE.done;
}
function oneAsk(x, sig) {
  if (ONE.busy) return; ONE.busy = true; ONE.err = ONE.done = ""; ONE.x = x; var my = ROS.turn; if (!sig) ONE.res = null; one(sig ? "入れています" : "確かめています");
  call("apiRosterMove", [x, sig], function (r) {
    ONE.busy = false; if (r.boot) BOOT = r.boot; if (my !== ROS.turn || !ROS.res) return;
    ONE.res = r;
    if (sig) { ONE.x = null; ONE.done = r.apps.some(function (a) { return a.stop || a.moved; }) ? "入れられなかったアプリがあります。わけを上に出しています" : ONESAY[x.kind]; rebuild(); fly(true); ask(null, null); return; } /* 名簿の側も、いまの中身とくらべ直す */
    one();
  }, function (t) { ONE.busy = false; ONE.err = t; if (my === ROS.turn && ROS.res) one(); });
}
function oneForm() {
  var f = $("onef").elements, v = function (n) { return f[n] ? f[n].value.trim() : ""; };
  return { kind: ONE.kind, no: +v("no").normalize("NFKC") || 0, name: v("name"), kana: v("kana"), sex: v("sex"), mail: v("mail"), date: v("date") };
}
$("oneout").addEventListener("submit", function (e) {
  e.preventDefault(); e.stopPropagation(); oneAsk(oneForm(), null);
});
$("oneout").addEventListener("input", function (e) { if (e.target.form && ONE.res) { ONE.res = null; ONE.done = ""; var a = $("oneout").querySelector("[data-onego]"); if (a) a.disabled = true; } }); /* 直したら、確かめ直すまで入れられない */
$("oneout").addEventListener("click", function (e) {
  var b = e.target.closest("button"), d = b && b.dataset; if (!b || ONE.busy) return;
  if (d.one) { ONE.kind = d.one; ONE.x = ONE.res = null; ONE.err = ONE.done = ""; one(); }
  else if (d.undo) oneAsk({ kind: d.undo, no: +d.no }, null);
  else if (d.oneno) { ONE.res = ONE.x = null; one(); }
  else if (d.onego && ONE.res) { var sig = {}; ONE.res.apps.forEach(function (a) { if (a.n && !a.stop) sig[a.id] = a.sig; }); oneAsk(ONE.x, sig); }
});
/* 年度替わりの前の点検（見るだけ） */
$("yeargo").addEventListener("click", function () {
  var b = this; b.disabled = true; $("yearout").innerHTML = ""; busy($("yearsay"), "点検しています");
  call("apiYearCheck", [], function (r) {
    b.disabled = false; var bad = r.apps.filter(function (a) { return a.ng.length; }).length, none = r.apps.some(function (a) { return a.none; });
    $("yearsay").textContent = bad ? r.year + "年4月までに直す所が、" + bad + "つのアプリにあります" : (none ? "登録してあるアプリは、" : "") + r.year + "年4月の準備ができています";
    $("yearout").innerHTML = '<ul class="ros">' + r.apps.map(function (a) {
      return '<li class="' + (a.none ? "none" : a.ng.length ? "stop" : "did") + '"><b>' + esc(a.name) + "</b><span>" + (a.none ? "シートが未登録です。使っているなら、登録してください" : a.ng.length ? a.ng.map(esc).join("<br>") : "このまま使えます") + a.ok.map(function (t) { return "<small>" + esc(t) + "</small>"; }).join("") + "</span>" + (a.none ? '<button type="button" data-reg="' + a.id + '">登録する</button>' : "") + "</li>";
    }).join("") + '</ul><p class="sub">ここでは確かめられないこと：CSSでクラス替えを決定したか。ノート評価と人間関係分析のアプリに、新しい版を貼ったか</p>';
  }, function (t) { b.disabled = false; $("yearsay").textContent = t; });
});
