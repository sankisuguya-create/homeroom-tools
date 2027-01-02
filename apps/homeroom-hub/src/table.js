/* 時間割と、次の登校日の連絡帳。時間割は、週案の「時数集計表へコピー」→「5日まとめてコピー」を貼って覚える。
   連絡帳は、時間割・宿題チェックの宿題と範囲・提出物の締切・書き足しから作る。紙の形と読みがなは、週案の「連絡帳用（A4横）」にそろえる */
var HubTable = (function () {
  /* 「5日まとめてコピー」の列（週案 src/js/store.js の tally.cols）。朝・1〜6校時。中休みと昼休みは使わない */
  var COLS = [0, 2, 4, 7, 9, 12, 14], DAYS = "月火水木金";
  function half(s) { return String(s == null ? "" : s).normalize("NFKC").trim(); }
  /* 返す：{ sets:[ 5日×7コマ ], row, err }。sets は貼った表の上からの組の順 */
  function read(text) {
    var v = String(text).replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n").map(function (l) { return l.split("\t").map(half); });
    /* 曜日が見出しに並ぶ表（表計算に作った時間割など） */
    for (var i = 0; i < Math.min(6, v.length); i++) {
      var at = {}; v[i].forEach(function (c, j) { var m = /^([月火水木金])(曜日?)?$/.exec(c) || /[（(]([月火水木金])[）)]$/.exec(c); if (m && at[m[1]] === undefined) at[m[1]] = j; });
      if (Object.keys(at).length < 4) continue;
      var out = [0, 0, 0, 0, 0].map(function () { return ["", "", "", "", "", "", ""]; }), hit = 0;
      v.slice(i + 1).forEach(function (r) { var h = r.slice(0, Math.min.apply(null, Object.keys(at).map(function (k) { return at[k]; }))).join(""), m = /朝/.test(h) ? 0 : +(/^([1-6])(\D|$)/.exec(h) || [])[1]; if (!(m >= 0)) return; hit++; DAYS.split("").forEach(function (k, d) { if (at[k] !== undefined) out[d][m] = (r[at[k]] || "").slice(0, 6); }); });
      return hit ? { sets: [out], err: "" } : { sets: [], err: "校時（1〜6）の行が見つかりません" };
    }
    var w = Math.max.apply(null, v.map(function (r) { return r.length; }));
    if (w < 13 || v.length < 5) return { sets: [], err: "時間割が読めません。週案の「時数集計表へコピー」で「5日まとめてコピー」を押してから、貼ってください" };
    if (v.length % 5) return { sets: [], err: "5日分ではないようです。週案の「5日まとめてコピー」を押してから、貼ってください" };
    var b = v.length / 5, sets = [];
    for (var n = 0; n < b; n++) {
      var one = [0, 1, 2, 3, 4].map(function (d) { return COLS.map(function (c) { return (v[d * b + n][c] || "").slice(0, 2); }); });
      if (one.some(function (r) { return r.some(Boolean); })) { while (sets.length < n) sets.push(null); sets.push(one); }
    }
    return sets.length ? { sets: sets, err: "" } : { sets: [], err: "中身が空です。週案で、その週に授業が入っているか確かめてください" };
  }
  return { read: read };
})();
/* 1文字コマの読み（週案 src/js/renraku.js の REN_CHAR と同じ。無い字にはふらない） */
var YOMI = { 国: "こく", 社: "しゃ", 算: "さん", 理: "り", 生: "せい", 音: "おん", 図: "ず", 家: "か", 体: "たい", 道: "どう", 外: "がい", 英: "えい", 総: "そう", 学: "がっ", 特: "とく", 漢: "かん", 書: "しょ", 読: "どく", 行: "ぎょう", 委: "い" },
  WORD = { 漢字: "かんじ", 計算: "けいさん", 音読: "おんどく", 体操服: "たいそうふく", 図工: "ずこう", 用意: "ようい", 音楽: "おんがく", 習字: "しゅうじ", 道具: "どうぐ", 家庭科: "かていか", 国語: "こくご", 算数: "さんすう", 理科: "りか", 社会: "しゃかい", 日記: "にっき", 自学: "じがく", 番: "ばん", 回: "かい", 懇談: "こんだん", 希望: "きぼう", 集金: "しゅうきん" },
  YOBI = { 月: "げつ", 火: "か", 水: "すい", 木: "もく", 金: "きん", 土: "ど", 日: "にち" },
  /* 読みをふる字が、何年で習う字か（学年別漢字配当表。7＝小学校では習わない）。ここに無い字は、いつもふる */
  NEN = {}, NENS = ["", "生音学字日金月火水木土", "国社算理図家体外道書読行計語数科会記自番回時間", "漢委談集服宿題持物", "英特希望", "総", "割操", "懇"];
NENS.forEach(function (s, n) { s.split("").forEach(function (c) { NEN[c] = n; }); });
function nearWeek(t, w) { var a = Object.keys(t.weeks).sort(); return a.filter(function (k) { return k <= w; }).pop() || a[0]; }
var NOTE = null, TT = { sets: null, row: 0, week: "", err: "" }, noteTurn = 0, moreT = 0;
function monOf(d) { return plus(d, -((dayOf(d) + 6) % 7)); }
/* その日の時間割。無い週は、その前のいちばん近い週（無ければ、後のいちばん近い週）の同じ曜日で代える */
function ttOn(d, n) {
  n = n || NOTE; var t = n && n.tt, i = (dayOf(d) + 6) % 7, w = monOf(d); if (!t || i > 4) return null;
  var k = t.weeks[w] ? w : nearWeek(t, w); return k ? { at: k, same: k === w, row: t.weeks[k][i] } : null;
}
/* 読みがなは、担当の学年でまだ習い終えていない字（その学年で習う字から上）を含む語にだけ付ける。学年が分からない時は、全部に付ける */
function hard(t) { var g = NOTE && NOTE.grade; return !g || t.split("").some(function (c) { return !(NEN[c] < g); }); }
function rb(t, y) { return y && hard(t) ? "<ruby>" + esc(t) + "<rt>" + esc(y) + "</rt></ruby>" : esc(t); }
/* 「下じき（したじき）」と書いた読みと、よく出る語の読みをふる。数字は縦に起こす */
/* ページは語を書かず、数字を正方形で囲む：「24〜25ページ」→ 〔24〕〜〔25〕（ruby が四角にする） */
function boxed(s) { return s.replace(/(\d+)(?:〜(\d+))?ページ/g, function (m, a, b) { return "〔" + a + "〕" + (b ? "〜〔" + b + "〕" : ""); }); }
/* 宿題の問題番号は丸数字：「1〜10番」→ ①〜⑩。丸数字の無い51からは、そのまま */
function circ(n) { return n < 1 || n > 50 ? "" : String.fromCharCode(n <= 20 ? 0x245f + +n : n <= 35 ? 0x3250 + n - 20 : 0x32b0 + n - 35); }
function rounded(s) { return s.replace(/(\d+)(?:\s*[〜～~－-]\s*(\d+))?番/g, function (m, a, b) { a = circ(+a); b = b && circ(+b); return !a || b === "" ? m : a + (b ? "〜" + b : ""); }); }
function ruby(s) {
  return String(s).split(/([一-龠々]+（[ぁ-んー]+）)/).map(function (p) {
    var m = /^([一-龠々]+)（([ぁ-んー]+)）$/.exec(p); if (m) return "<ruby>" + esc(m[1]) + "<rt>" + esc(m[2]) + "</rt></ruby>"; /* 先生が書いた読みは、学年によらず付ける */
    return p.split(new RegExp("(" + Object.keys(WORD).join("|") + "|〔[0-9]+〕|[0-9]+/[0-9]+|[0-9]+|[A-Za-z]+)")).map(function (q) { return /^〔/.test(q) ? '<span class="sq' + (q.length > 4 ? " w3" : "") + '"><span>' + q.slice(1, -1) + "</span></span>" : /^\d+\/\d/.test(q) ? '<span class="md">' + q + "</span>" : /^\d+$/.test(q) ? '<span class="tcy">' + q + "</span>" : /^[A-Za-z]+$/.test(q) ? '<span class="up">' + q + "</span>" : rb(q, WORD[q]); }).join("");
  }).join("");
}
/* その日に体育があれば体操服、図工・音楽・書写・家庭があれば各用意を持ち物に出す。その日だけ消せる（more.gym === 0 / more.off）。書き足しに同じ語があれば二重に出さない */
var CARRY = [
  { key: "art", sub: /^図/, label: "図工の用意", dup: /図工|絵の具|えのぐ|粘土|ねんど|彫刻|ちょうこく|のこぎり|工作/ },
  { key: "mus", sub: /^音/, label: "音楽の用意", dup: /音楽|リコーダー|鍵盤|けんばん/ },
  { key: "cal", sub: /^書/, label: "習字道具", dup: /習字|しゅうじ|書写|しょしゃ|毛筆/ },
  { key: "hom", sub: /^家/, label: "家庭科の用意", dup: /家庭科|エプロン|裁縫|さいほう/ },
];
function gymDay(n) { n = n || NOTE; var t = ttOn(n.date, n); return !!t && t.row.some(function (c) { return /^体/.test(c); }); }
function carryDays(n) { n = n || NOTE; var t = ttOn(n.date, n); return !t ? [] : CARRY.filter(function (x) { return t.row.some(function (c) { return x.sub.test(c); }); }); }
function noteLines(n) {
  n = n || NOTE;
  var cut = function (s) { return s.split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }, m = n.more, off = m.off || [];
  var auto = (gymDay(n) && m.gym !== 0 && !/体操(服|着)/.test(m.it) ? ["体操服"] : []).concat(
    carryDays(n).filter(function (x) { return off.indexOf(x.key) < 0 && !x.dup.test(m.it); }).map(function (x) { return x.label; })
  );
  return { hw: n.hw.concat(cut(m.hw)).map(boxed).map(rounded), it: n.forms.map(function (f) { return f.name + "　" + md(f.due) + "まで"; }).concat(auto, cut(m.it)).map(boxed) };
}
function noteHtml() {
  var d = NOTE.date, t = ttOn(d), l = noteLines(), w = DOW[dayOf(d)];
  function box(h, a, c) { return '<section class="' + (c || "") + '"><h3><b>' + h + "</b></h3>" + (a.length ? a.map(function (x) { return "<p>" + x + "</p>"; }).join("") : "<p>　</p>") + "</section>"; }
  return '<div class="paper"><div class="sheet"><p class="date"><span class="tcy">' + +d.slice(5, 7) + '</span>月<span class="tcy">' + +d.slice(8, 10) + "</span>日（" + rb(w, YOBI[w]) + "）</p>" +
    box(rb("時間割", "じかんわり"), t ? [t.row.slice(1).join("").length ? t.row.slice(1).map(function (c) { return "<span>" + (c ? (/^[^A-Za-z]$/.test(c) ? rb(c, YOMI[c]) : ruby(c)) : "　") + "</span>"; }).join("") : "　"] : [], "tt") +
    box(rb("宿題", "しゅくだい"), l.hw.map(ruby)) + box(rb("持", "も") + "ち" + rb("物", "もの"), l.it.map(ruby)) + "</div></div>";
}
/* 見出し（時間割・宿題・持ち物）は、字数やよみがなによらず同じ大きさのピル型の枠で囲み、よみがなまで含めて真ん中に置く。枠と左の列の間は、左の列のよみがなの分だけ空ける */
/* 字の大きさは --z で決め、入りきらない時だけ縮める（fit） */
var SHEET_CSS = '.paper{container-type:inline-size}.sheet{--z:1;--e:calc(1cqw*var(--z));width:100%;aspect-ratio:297/210;background:#fff;color:#1a1a1a;writing-mode:vertical-rl;display:flex;flex-direction:column;gap:calc(2.4*var(--e));padding:4cqw;overflow:hidden;box-sizing:border-box;font-family:"BIZ UDPGothic","Yu Gothic","Hiragino Sans","IPAGothic","Noto Sans CJK JP",sans-serif}' +
  ".sheet *{margin:0;font-weight:400}.sheet .date{font-size:calc(5.6*var(--e));line-height:1.6}.sheet section{display:flex;flex-direction:column}.sheet h3{font-size:calc(3.2*var(--e));font-weight:700;box-sizing:border-box;align-self:flex-start;inline-size:4.8em;block-size:1.75em;border:.1em solid;border-radius:1em;display:grid;place-content:center;line-height:1;white-space:nowrap;margin-block-end:.8em}.sheet h3 *{font-weight:inherit}.sheet p{font-size:calc(4*var(--e));line-height:1.75;white-space:nowrap}.sheet .tt p{font-size:calc(5.4*var(--e))}.sheet .tt span{display:inline-block;margin-inline-end:.4em}.sheet rt{font-size:.42em}.tcy{text-combine-upright:all}.up{text-orientation:upright}.sq{display:inline-grid;place-content:center;writing-mode:horizontal-tb;width:1.36em;height:1.36em;line-height:1;box-sizing:border-box;border:.07em solid;margin-block:.12em;margin-inline:0}.sq.w3 span{font-size:.7em}.md{display:inline-block;writing-mode:horizontal-tb;font-size:.8em;line-height:1.2}";
function fit(box) { var s = box.querySelector(".sheet"), z = 1; while (z > 0.3 && (s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1)) { z -= 0.04; s.style.setProperty("--z", z); } }
function noteText() {
  var t = ttOn(NOTE.date), l = noteLines(); function y(s) { return s.replace(/（[ぁ-んー]+）/g, "").replace(/〔(\d+)〕/g, "□$1"); }
  return mdw(NOTE.date) + "\n時間割：" + (t ? t.row.slice(1).map(function (c) { return c || "－"; }).join(" ") : "") + "\n宿題：" + (l.hw.map(y).join("、") || "なし") + "\n持ち物：" + (l.it.map(y).join("、") || "なし");
}
function noteWarn() {
  var a = [], t = ttOn(NOTE.date);
  if (NOTE.err) a.push("宿題を読めません：" + NOTE.err);
  else if (!NOTE.set) a.push("宿題は未定（いつも出す物で作成）");
  if (!NOTE.tt) a.push("時間割がまだです");
  if (!NOTE.grade) a.push("学年が分からないので、読みがなを全部に付けています");
  if (t && !t.same) a.push(md(t.at) + "の週の時間割で作成");
  return a.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("");
}
function noteDraw(all) {
  $("ntpaper").innerHTML = noteHtml(); fit($("ntpaper")); $("ntwarn").innerHTML = noteWarn(); $("ntday").textContent = mdw(NOTE.date); $("ntttl").textContent = (NOTE.date === NOTE.next ? "次の登校日" : NOTE.date === NOTE.today ? "きょう" : mdw(NOTE.date)) + "の連絡帳"; $("ntprev").disabled = NOTE.date <= NOTE.today;
  $("ntgym").style.visibility = gymDay() ? "" : "hidden"; $("ntgym").setAttribute("aria-checked", String(NOTE.more.gym !== 0));
  var off = NOTE.more.off || [];
  $("ntauto").innerHTML = carryDays().map(function (x) { return '<button type="button" role="switch" data-carry="' + x.key + '" aria-checked="' + (off.indexOf(x.key) < 0) + '"><span>' + esc(x.label) + '</span><i aria-hidden="true"></i></button>'; }).join("");
  if (all) { $("nthw").value = NOTE.more.hw; $("ntit").value = NOTE.more.it; ttDraw(); calDraw(); }
}
function noteAsk(d, step) {
  var my = ++noteTurn; busy($("ntday"), "読み込み中");
  call("apiNote", [d || "", step || 0], function (r) { if (my !== noteTurn) return; NOTE = r; noteDraw(true); }, function (t) { if (my !== noteTurn) return; $("ntday").textContent = NOTE ? mdw(NOTE.date) : "－"; $("ntsay").textContent = t; });
}
function noteKeep(now) {
  clearTimeout(moreT); if (!NOTE) return; var d = NOTE.date, m = NOTE.more; busy($("ntsay"), "保存中");
  moreT = setTimeout(function () { moreT = 0; call("apiNoteSave", [d, m], function () { $("ntsay").textContent = "保存しました"; dayRead(); }, function (t) { $("ntsay").textContent = "保存できませんでした：" + t; }); }, now ? 0 : 700);
}
function noteMove(n) { if (!NOTE) return; if (moreT) noteKeep(true); var d = plus(NOTE.date, n); if (d >= NOTE.today) noteAsk(d, n); }
function table(v, kept) { /* kept＝画面の外を押して閉じた。まだ覚えていない時間割は、次に開くまで残す */
  if (!v) { if ($("tt").hidden) return; if (moreT) noteKeep(true); $("tt").hidden = true; aside(""); if (kept) return; TTU = null; TT = { sets: null, row: 0, week: "", err: "" }; $("ttpaste").value = ""; $("ttpre").textContent = ""; return; }
  panel(false); manage(false); roster(false); if (!$("todo").hidden) todo("");
  $("tt").hidden = false; $("ntsay").textContent = ""; $("ttx").focus({ preventScroll: true }); aside("tt"); noteAsk("");
}
/* 登校日の暦。日を押すと、登校と休みが替わる。覚えるのは、土日・祝日・長い休みとちがう日だけ（on・off） */
var CALM = "", calT = 0, calWas = null;
function calWhy(d, ex) { /* 休みのわけ。登校日なら ""。ex が真なら、その日だけの例外を見ない */
  var c = NOTE.cal, m = d.slice(5), w = dayOf(d);
  if (!ex) { if (c.on.indexOf(d) >= 0) return ""; if (c.off.indexOf(d) >= 0) return "休み"; }
  if (w % 6 === 0) return "休み";
  var b = c.breaks.filter(function (b) { return b[1] && b[2] && (b[1] <= b[2] ? m >= b[1] && m <= b[2] : m >= b[1] || m <= b[2]); })[0];
  return b ? b[0] : NOTE.fete.indexOf(d) >= 0 ? "祝日" : "";
}
function calDraw() {
  var a = document.activeElement, key = a && a.dataset && a.dataset.cal; CALM = CALM || NOTE.today.slice(0, 7);
  var d = CALM + "-01", h = "<div>" + ["月", "火", "水", "木", "金", "土", "日"].join("</div><div>") + "</div>", at = (dayOf(d) + 6) % 7;
  for (var i = 0; i < at; i++) h += "<i></i>";
  for (; d.slice(0, 7) === CALM; d = plus(d, 1)) {
    var y = calWhy(d), x = NOTE.cal.on.indexOf(d) >= 0 || NOTE.cal.off.indexOf(d) >= 0;
    h += '<button type="button" data-cal="' + d + '" class="' + (y ? "shut" : "") + (x ? " ex" : "") + '" aria-pressed="' + !y + '" aria-label="' + mdw(d) + "　" + (y || "登校日") + '"' + (d < NOTE.today ? " disabled" : "") + "><b>" + +d.slice(8) + "</b><small>" + (y || (x ? "登校" : "")) + "</small></button>";
  }
  $("calg").innerHTML = h; $("calym").textContent = +CALM.slice(0, 4) + "年" + +CALM.slice(5) + "月"; $("calprev").disabled = CALM <= NOTE.today.slice(0, 7); $("calnext").disabled = CALM >= plus(NOTE.today, 365).slice(0, 7);
  if (key) { var b = $("calg").querySelector('[data-cal="' + key + '"]'); if (b) b.focus({ preventScroll: true }); }
  if (!a || !$("calbrk").contains(a)) $("calbrk").innerHTML = NOTE.cal.breaks.map(function (b, i) {
    /* 毎年くり返す月日。欄の年は、次に来る休みの年 */
    var y = +NOTE.today.slice(0, 4), t = NOTE.today.slice(5), e = b[1] && b[2] ? (b[1] <= b[2] ? (b[2] < t ? y + 1 : y) : b[2] < t ? y + 1 : y) : 0, s = e && b[1] > b[2] ? e - 1 : e;
    return '<div class="brk"><b>' + b[0] + '</b><input type="date" data-brk="' + i + '" data-e="1" aria-label="' + b[0] + 'のはじめ" value="' + (e ? s + "-" + b[1] : "") + '"><span>〜</span><input type="date" data-brk="' + i + '" data-e="2" aria-label="' + b[0] + 'のおわり" value="' + (e ? e + "-" + b[2] : "") + '"></div>';
  }).join("");
}
function calKeep() {
  clearTimeout(calT); busy($("calsay"), "保存中");
  calT = setTimeout(function () {
    calT = 0; var sent = JSON.stringify(NOTE.cal);
    call("apiCalSave", [NOTE.cal], function (d) {
      dayTook(d); if (calT || JSON.stringify(NOTE.cal) !== sent) return; calWas = null; $("calsay").textContent = "保存しました";
      if (!$("tt").hidden) { if (moreT) noteKeep(true); noteAsk(""); } /* 休みになった日の連絡帳を出したままにしない */
    }, function (t) { if (calT) return; if (calWas) NOTE.cal = JSON.parse(calWas); calWas = null; calDraw(); $("calsay").textContent = "保存できませんでした：" + t; });
  }, 700);
}
function calEdit(f) { if (!calWas) calWas = JSON.stringify(NOTE.cal); f(NOTE.cal); calDraw(); calKeep(); }
function calTap(d) {
  calEdit(function (c) {
    var open = !calWhy(d), no = function (x) { return x !== d; }; c.on = c.on.filter(no); c.off = c.off.filter(no);
    if (open === !calWhy(d)) (open ? c.off : c.on).push(d); /* 例外を外すだけで替われば、足さない */
  });
}
$("calbrk").addEventListener("change", function (e) {
  var i = e.target.dataset.brk, v = [].map.call($("calbrk").querySelectorAll('[data-brk="' + i + '"]'), function (x) { return x.value.slice(5); }); if (i === undefined) return;
  if (!v[0] !== !v[1]) { $("calsay").textContent = "はじめとおわりの両方を入れてください"; return; }
  calEdit(function (c) { c.breaks[i] = [c.breaks[i][0], v[0], v[1]]; });
});
/* 5日×校時の表。休みの日（登校日の暦）は列の全部に、授業の無いコマはそのコマに斜線を引く。休みの日に教科が入っていれば、薄く残す（貼り間違いに気づけるように） */
function grid5(rows, mon) {
  var shut = rows.map(function (r, i) { return calWhy(plus(mon, i)); });
  return '<table><thead><tr><th></th>' + shut.map(function (y, i) { return "<th>" + md(plus(mon, i)) + "<br>" + "月火水木金"[i] + (y ? "<br><b>" + esc(y) + "</b>" : "") + "</th>"; }).join("") + "</tr></thead><tbody>" + ["朝", 1, 2, 3, 4, 5, 6].map(function (h, j) { return "<tr><th>" + h + "</th>" + rows.map(function (r, i) { return "<td" + (shut[i] || !r[j] ? ' class="no" aria-label="' + (shut[i] || "授業なし") + '"' : "") + ">" + esc(r[j]) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table>";
}
/* 時間割を貼れる週：今週から半年先まで。登校日の無い週はとばす */
function ttWeeks() {
  var a = [], m = monOf(NOTE.today);
  for (var i = 0; i < 27; i++, m = plus(m, 7)) if ([0, 1, 2, 3, 4].some(function (d) { return !calWhy(plus(m, d)); })) a.push(m);
  return a.length ? a : [monOf(NOTE.today)];
}
/* 週を1つずつ送る。端では、その向きを押せない */
function stepper(a, w, say) {
  var i = a.indexOf(w), b = function (k, t, n) { return '<button type="button" id="' + (k < i ? "ttwp" : "ttwn") + '" data-ttw="' + (a[k] || "") + '" aria-label="' + n + '"' + (a[k] ? "" : " disabled") + ">" + t + "</button>"; }, s = say(w);
  return '<div class="days wks">' + b(i - 1, "◀", "前の週") + '<b role="status">' + md(w) + "〜" + md(plus(w, 4)) + (s ? "<small>" + s + "</small>" : "") + "</b>" + b(i + 1, "▶", "次の週") + "</div>";
}
/* 時間割の週を、覚える・消す。直前の1回だけ、押す前の中身に戻せる（TTU。画面を閉じるまで） */
var TTU = null;
function ttPut(b, w, rows, row, say, undo) {
  var was = NOTE.tt && NOTE.tt.weeks[w] || null; if (b.disabled) return; b.disabled = true; busy(b, "保存中");
  call("apiTtSave", [{ week: w, rows: rows, row: row }], function (t) {
    NOTE.tt = t; TT = { sets: null, row: 0, week: w, err: "", saved: rows && !undo ? w : "" }; TTU = undo ? null : { week: w, rows: was, row: t ? t.row : row, say: say }; BOOT.tt = !!t;
    noteDraw(true); $("ntsay").textContent = say; rebuild(); dayRead();
  }, function (t) { TT = { sets: null, row: 0, week: w, err: t }; ttDraw(); TT.err = ""; });
}
/* 次に貼る週：まだ貼っていない、いちばん近い週（木・金と週末は、次の週から） */
function ttNext() {
  var t = NOTE.tt, ws = ttWeeks(), from = plus(monOf(NOTE.today), dayOf(NOTE.today) >= 4 || dayOf(NOTE.today) === 0 ? 7 : 0), can = ws.filter(function (w) { return w >= from; });
  return can.filter(function (w) { return !t || !t.weeks[w]; })[0] || can[0] || ws[0];
}
/* ◀▶ は貼る前から、貼ってある週も、まだの週も送れる。出ている週＝貼ると入る週 */
function ttDraw() {
  if (!NOTE) return;
  var t = NOTE.tt, h = "", ws = ttWeeks(), has = function (w) { return !!(t && t.weeks[w]); };
  if (!TT.sets && t) ws = ws.concat(Object.keys(t.weeks).filter(function (w) { var last = plus(monOf(NOTE.today), -7); return ws.indexOf(w) < 0 && (w >= last || w === nearWeek(t, last)); /* それより前は、休み明けの計算のために覚えているだけ */ })).sort();
  if (ws.indexOf(TT.week) < 0) TT.week = ttNext();
  var w = TT.week, sat = TT.saved === w && !TT.sets;
  $("ttwk").innerHTML = '<span class="wt">貼る週</span>' + stepper(ws, w, function (m) { return TT.sets && has(m) ? "貼り替える" : has(m) ? "貼ってある" : "まだ貼っていない"; });
  if (TT.err) h = '<p class="bad">' + esc(TT.err) + "</p>";
  else if (TT.sets) {
    var n = TT.sets.filter(Boolean).length;
    h = (n > 1 ? '<div class="fld"><span>自分の組は上から</span><div class="seg">' + TT.sets.map(function (s, i) { return s ? '<button type="button" data-ttr="' + i + '" aria-pressed="' + (TT.row === i) + '">' + (i + 1) + "番目</button>" : ""; }).join("") + "</div></div>" : "") +
      grid5(TT.sets[TT.row], w) + '<p class="fld"><button type="button" id="ttok" class="main">この時間割を覚える</button><button type="button" id="ttno">やめる</button></p>';
  } else if (has(w)) h = grid5(t.weeks[w], w) + '<p class="fld"><button type="button" data-ttdel="' + w + '">この週を消す</button></p>';
  if (TTU && !TT.sets) h = '<p class="fld"><span role="status">' + esc(TTU.say) + (sat && !has(ttNext()) ? "。続けて貼ると、" + md(ttNext()) + "の週に入ります" : "") + '</span><button type="button" id="ttundo">元に戻す</button></p>' + h;
  if (TT.err || TT.sets || !t) $("ttin").open = true;
  $("ttpre").innerHTML = h; lifts();
}
$("ttpaste").addEventListener("input", function () {
  var text = this.value; this.value = ""; if (!text.trim() || !NOTE) return; var r = HubTable.read(text), t = NOTE.tt, c = BOOT.roster ? BOOT.roster.cls - 1 : 0;
  /* 覚えた直後に続けて貼る時は、次の週へ進む。ほかは、出ている週に入れる（過ぎた週には貼れない） */
  var w = TT.week && TT.week !== TT.saved && ttWeeks().indexOf(TT.week) >= 0 ? TT.week : ttNext();
  TT = { sets: r.err ? null : r.sets, err: r.err, row: 0, week: w };
  if (TT.sets) { var want = t ? t.row : c; TT.row = TT.sets[want] ? want : TT.sets.indexOf(TT.sets.filter(Boolean)[0]); }
  ttDraw(); TT.err = "";
});
["nthw", "ntit"].forEach(function (i) { $(i).addEventListener("input", function () { if (!NOTE) return; NOTE.more[i === "nthw" ? "hw" : "it"] = this.value; noteDraw(false); noteKeep(); }); });
function noteWin(print) {
  var w = window.open("", "hub-note", "popup,width=1123,height=800"); if (!w) { $("ntsay").textContent = "窓が開けません。アドレスバーの右の印から、ポップアップを許可してください"; return; }
  w.document.open(); w.document.write('<!doctype html><html lang="ja"><meta charset="utf-8"><title>連絡帳 ' + mdw(NOTE.date) + "</title><style>@page{size:A4 landscape;margin:0}html,body{margin:0;height:100%;background:#fff}.paper{width:min(100vw,calc(100vh*297/210));margin:0 auto}@media print{.paper{width:296mm}}" + SHEET_CSS + "</style><body>" + noteHtml() + "</body></html>"); w.document.close(); fit(w.document.body); w.focus();
  if (print) setTimeout(function () { w.print(); }, 250);
}
$("tt").addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b) return; var d = b.dataset; e.stopPropagation();
  if (b.id === "ttx") { table(false); $("cfg").focus({ preventScroll: true }); }
  else if (b.id === "ntprev") noteMove(-1); else if (b.id === "ntnext") noteMove(1);
  else if (!NOTE) return;
  else if (d.cal) calTap(d.cal);
  else if (b.id === "calprev" || b.id === "calnext") { CALM = plus(b.id === "calprev" ? plus(CALM + "-01", -1) : plus(CALM + "-01", 31), 0).slice(0, 7); calDraw(); }
  else if (b.id === "ntgym") { if (NOTE.more.gym === 0) delete NOTE.more.gym; else NOTE.more.gym = 0; noteDraw(false); noteKeep(); }
  else if (d.carry) { var off = (NOTE.more.off || []).slice(), idx = off.indexOf(d.carry); if (idx >= 0) off.splice(idx, 1); else off.push(d.carry); if (off.length) NOTE.more.off = off; else delete NOTE.more.off; noteDraw(false); noteKeep(); }
  else if (b.id === "ntwin") noteWin(false); else if (b.id === "ntprint") noteWin(true);
  else if (b.id === "ntcopy") { var a = document.createElement("textarea"); a.value = noteText(); a.style.cssText = "position:fixed;opacity:0"; $("tt").appendChild(a); a.select(); var ok = document.execCommand("copy"); a.remove(); b.focus({ preventScroll: true }); $("ntsay").textContent = ok ? "文をコピーしました" : "コピーできませんでした"; }
  else if (d.ttw) { TT.week = d.ttw; TT.saved = ""; ttDraw(); var wb = $(b.id); if (wb && !wb.disabled) wb.focus({ preventScroll: true }); } else if (d.ttr) { TT.row = +d.ttr; ttDraw(); }
  else if (b.id === "ttok") ttPut(b, TT.week, TT.sets[TT.row], TT.row, md(TT.week) + "の週の時間割を覚えました");
  else if (b.id === "ttno") { TT = { sets: null, row: 0, week: TT.week, err: "" }; ttDraw(); }
  else if (d.ttdel) ttPut(b, d.ttdel, null, 0, md(d.ttdel) + "の週の時間割を消しました");
  else if (b.id === "ttundo") ttPut(b, TTU.week, TTU.rows, TTU.row, md(TTU.week) + "の週を元に戻しました", true);
});
