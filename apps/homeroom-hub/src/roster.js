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
  function read(text) {
    var v = cells(text).filter(function (r) { return r.some(Boolean); });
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

function roster(v) {
  if (!v) { $("ros").hidden = true; $("rosb").setAttribute("aria-expanded", "false"); ROS = { draft: null, sets: null, res: null, busy: false, turn: ROS.turn + 1 }; $("rospaste").value = ""; return; }
  panel(false); manage(false); $("ros").hidden = false; $("rosb").setAttribute("aria-expanded", "true"); $("rosx").focus({ preventScroll: true });
  $("roshw").hidden = !(BOOT.apps.hw || {}).sheet;
  if (BOOT.roster) ask(null, null); else show();
}
/* 見せる（go が null）・書く。答えが遅れて来ても、いちばん新しい問い合わせの分だけを使う */
function ask(draft, want) {
  var my = ++ROS.turn; ROS.busy = true; ROS.err = ""; ROS.draft = draft; show(want ? "反映しています" : "いまの名簿とくらべています");
  call("apiRosterRun", [draft, want], function (r) {
    if (my !== ROS.turn) { if (r.boot) BOOT = r.boot; return; }
    ROS.busy = false; if (r.need) { ROS.draft = r.need; ROS.res = null; show(); return; }
    ROS.res = r; ROS.draft = r.draft ? Object.assign(r.me, { school: (draft || {}).school }) : null; if (r.boot) { BOOT = r.boot; rebuild(); fly(true); } show("", !!want);
  }, function (t) { if (my !== ROS.turn) return; ROS.busy = false; ROS.err = t; if (draft === "hw") ROS.draft = null; show(); });
}
function took2(o) { ROS.res = null; ROS.draft = o; ROS.sets = null; if (o.grade && o.cls) ask(o, null); else show(); }
function show(wait, done) {
  var b = BOOT.roster, r = ROS.res, me = ROS.draft && ROS.draft !== "hw" ? ROS.draft : r && r.me, h = "", todo = r ? r.apps.filter(function (a) { return a.n && !a.stop; }) : [];
  $("rosnow").textContent = b ? (b.old ? "昨年度の名簿（" + b.grade + "年" + b.cls + "組）のままです。今年度の名簿を貼ってください" : b.grade + "年" + b.cls + "組　" + b.n + "人（" + b.at.slice(5).split("-").map(Number).join("/") + " に貼った名簿）") : ROS.draft ? "まだ反映していません" : "まだ貼っていません";
  if (ROS.err || !b || b.old || (ROS.draft && !r)) $("rosin").open = true; else if (done) $("rosin").open = false; /* 先生が開いた欄は、読み込みが終わっても閉じない */
  if (ROS.err) h += '<p class="bad" role="alert">' + esc(ROS.err) + "</p>";
  if (b && b.old && r && r.steps && !ROS.draft && !ROS.sets) h += '<h3>今年度の名簿に替える手順</h3><ol class="ros">' + r.steps.map(function (s) { return '<li class="' + (s.say ? "todo" : "did") + '"><b>' + esc(s.name) + "</b><span>" + esc(s.say || "済んでいます") + "</span>" + (s.say && s.id === "soc" ? '<button type="button" data-reg="soc">登録し直す</button>' : "") + "</li>"; }).join("") + '<li class="todo"><b>校務盤</b><span>校務システムの全校の名簿を、下の枠に貼る<small>学習BASEは全学級が入れ替わり、前の年度の名簿も残ります。宿題チェックとノート評価は、前の年度の控えを作ってから、選んだ組に入れ替わります</small></span></li></ol>';
  if (ROS.sets) h += '<p>何組の名簿を使いますか</p><p class="fld">' + ROS.sets.map(function (s, i) { return '<button type="button" data-set="' + i + '">' + (s.grade ? s.grade + "年" : "") + (s.cls ? s.cls + "組" : "組なし") + "（" + s.rows.length + "人）</button>"; }).join("") + "</p>";
  if (me && me.rows) {
    var no = me.rows.filter(function (x) { return !x[4]; });
    h += "<h3>" + (ROS.draft ? "貼った名簿：" : "") + (me.grade && me.cls ? me.grade + "年" + me.cls + "組　" : "") + me.rows.length + "人</h3>";
    if (!me.grade || !me.cls) h += '<form id="rosgc" class="fld"><label>学年<input name="g" inputmode="numeric" maxlength="1" value="' + esc(me.grade || (b && b.grade) || "") + '"></label><label>組<input name="c" inputmode="numeric" maxlength="2" value="' + esc(me.cls || (b && b.cls) || "") + '"></label><button class="main">次へ</button></form>';
    if (r) h += '<ul class="ros">' + r.apps.map(function (a) {
      var s = a.none ? "シートが未登録です" : a.stop ? a.stop : a.moved ? "見せた後に名簿が変わったので、まだ書いていません：" + a.say.join("、") : a.did ? "反映しました" : a.n ? a.say.join("、") : "同じです";
      return '<li class="' + (a.stop ? "stop" : a.none ? "none" : a.did ? "did" : a.n ? "todo" : "") + '"><b>' + esc(a.name) + "</b><span>" + esc(s) + a.left.map(function (x) { return "<small>" + esc(x) + "</small>"; }).join("") + "</span>" + (a.none ? '<button type="button" data-reg="' + a.id + '">登録する</button>' : "") + "</li>";
    }).join("") + (NODES.grp && NODES.grp.inner ? "<li><b>グループ分け</b><span>" + (ROS.draft ? "反映すると、次に開いた時から同じになります" : "開くたびに、この名簿になります") + "</span></li>" : "") + "</ul>";
    if (r && no.length) h += '<p class="sub">メールの分からない児童：' + (no.length === me.rows.length ? "全員" : no.map(function (x) { return x[0] + "番"; }).join("・")) + "。メールの列のある名簿を貼るか、どれかのアプリに入っていれば、ほかのアプリにも入ります</p>";
    if (!wait && r && (todo.length || ROS.draft)) h += '<p class="fld"><button type="button" class="main" id="rosgo">' + (todo.length ? todo.length + "つのアプリに反映する" : "この名簿を覚える") + "</button>" + (ROS.draft ? '<button type="button" id="rosno">やめる</button>' : "") + "</p>";
    h += "<details><summary>名簿の中身を見る</summary><table>" + me.rows.map(function (x) { return "<tr><td>" + x[0] + "</td><td>" + esc(x[1]) + "</td><td>" + esc(x[2]) + "</td><td>" + esc(x[3]) + "</td><td>" + (x[4] ? "メールあり" : "") + "</td></tr>"; }).join("") + "</table></details>";
  }
  $("rosout").innerHTML = h; $("ros").setAttribute("aria-busy", !!wait);
  if (wait) busy($("rossay"), wait); else $("rossay").textContent = done && r ? (r.apps.some(function (a) { return a.stop || a.moved; }) ? "反映できなかったアプリがあります" : "反映しました") : "";
  $("rosdel").hidden = !b;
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
  if (b.id === "rosx") { roster(false); $("rosb").focus(); }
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
