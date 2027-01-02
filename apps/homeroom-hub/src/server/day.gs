/* 1日の仕事：欠席・ToDo・時間割・次の登校日の連絡帳。
   正本：欠席＝宿題チェックの「欠席」シート（校務盤は覚えない）。宿題と範囲・提出物＝宿題チェック（読むだけ）。
   ToDo・時間割・連絡帳の書き足し＝ユーザーのプロパティ（todo・tt・ren）。先生ごとで、ほかの先生からは読めない。
   画面へ返すのは番号まで。名字を返すのは、欠席を入れる格子を開いた時の apiKids だけ */
var HubDay = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var s = str(v).normalize("NFKC"); return /^\d+$/.test(s) ? Number(s) : 0; }
  function day(v) { var m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(str(v)); return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) : ""; }
  function body(v) { return (v || []).slice(1); }
  function add(d, n) { var t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  function dow(d) { return new Date(d + "T00:00:00Z").getUTCDay(); }
  function monday(d) { return add(d, -((dow(d) + 6) % 7)); }

  /* 国民の祝日か。決まりは宿題チェック（homework-scan の Domain.gs の isHoliday）と同じ */
  function fete(d) {
    var y = +d.slice(0, 4), md = d.slice(5), m = +d.slice(5, 7), n = +d.slice(8), leap = Math.floor((y - 1980) / 4), nth = Math.ceil(n / 7);
    if (["01-01", "02-11", "02-23", "04-29", "05-03", "05-04", "05-05", "08-11", "11-03", "11-23"].indexOf(md) >= 0) return true;
    if (m === 3 && n === Math.floor(20.8431 + 0.242194 * (y - 1980) - leap)) return true;
    if (m === 9 && n === Math.floor(23.2488 + 0.242194 * (y - 1980) - leap)) return true;
    return dow(d) === 1 && ((nth === 2 && (m === 1 || m === 10)) || (nth === 3 && (m === 7 || m === 9)));
  }
  /* 学校が休みの日か。cal の例外（on＝登校する、off＝休み）→ 土日 → 長い休み → 祝日 の順に見る。決まりは宿題チェックの dayShut と同じ */
  function shut(d, cal) {
    cal = cal || calOf({});
    if (cal.on.indexOf(d) >= 0) return false;
    if (cal.off.indexOf(d) >= 0 || dow(d) % 6 === 0) return true;
    var md = d.slice(5);
    return cal.breaks.some(function (b) { return b[1] && b[2] && (b[1] <= b[2] ? md >= b[1] && md <= b[2] : md >= b[1] || md <= b[2]); }) || rest(d);
  }
  /* 登校日の決まり { breaks:[[名前, "12-26", "1月なら 01-07"]], on:[日付], off:[日付] }。
     正本は宿題チェックの「設定」シートの行。宿題チェックが未登録の時だけ、校務盤が覚える（cal）。kv は { 行の名前: 値 } */
  var BREAKS = [["冬休み", "12/26〜1/7"], ["夏休み", "7/28〜8/31"], ["春休み", ""]], BRK = "係の画面を閉じる：", OLD = "係の画面を閉じる日", ON = "臨時の登校日", OFF = "臨時の休み";
  function md(v) { var m = /^\s*(\d{1,2})\s*[\/月]\s*(\d{1,2})日?\s*$/.exec(v || ""); return m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31 ? ("0" + m[1]).slice(-2) + "-" + ("0" + m[2]).slice(-2) : ""; }
  function days8(v) { return (str(v).match(/\d{8}/g) || []).map(function (s) { return s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6); }); }
  function calOf(kv, today) {
    var off = days8(kv[OFF]);
    /* 前の版の「ほかに閉じる日」（毎年の月日）は、今年度の日に直して読む。次に保存すると、新しい行へ移る */
    if (kv[OLD] && today) { var fy = +today.slice(0, 4) - (+today.slice(5, 7) >= 4 ? 0 : 1);
      str(kv[OLD]).split(/[,、\n]+/).forEach(function (t) { var p = t.split(/[〜～~\-]/), a = md(p[0]), b = p.length > 1 ? md(p[1]) : a; if (!a || !b) return; var at = function (x) { return (x >= "04-01" ? fy : fy + 1) + "-" + x; }, d = at(a), e = at(b); for (var i = 0; i < 90 && d <= e; i++, d = add(d, 1)) if (off.indexOf(d) < 0) off.push(d); }); }
    return { on: days8(kv[ON]), off: off.sort(), breaks: BREAKS.map(function (b) { var v = kv[BRK + b[0]], p = (v === undefined ? b[1] : str(v)).split("〜"); return [b[0], md(p[0]), md(p[1])]; }) };
  }
  function cal(sheet, today) { var kv = {}; body(sheet("設定")).forEach(function (r) { kv[str(r[0])] = str(r[1]); }); return calOf(kv, today); }
  /* 画面から来た決まりを確かめて、行にする */
  function calRows(x) {
    var rows = BREAKS.map(function (b) {
      var v = (x.breaks || []).filter(function (y) { return y[0] === b[0]; })[0] || [], ok = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
      if ((v[1] || v[2]) && !(ok.test(v[1]) && ok.test(v[2]))) throw new Error(b[0] + "は、はじめとおわりの両方を入れてください。");
      return [BRK + b[0], v[1] ? [v[1], v[2]].map(function (s) { return +s.slice(0, 2) + "/" + +s.slice(3); }).join("〜") : ""];
    });
    [[ON, x.on], [OFF, x.off]].forEach(function (p) {
      var a = (p[1] || []).map(day); if (a.length > 200 || a.some(function (d) { return !d; })) throw new Error("日付が読めません。");
      rows.push([p[0], a.filter(function (d, i) { return a.indexOf(d) === i; }).sort().map(function (d) { return d.replace(/-/g, ""); }).join(" ")]);
    });
    return rows.concat([[OLD, ""]]);
  }
  /* 「設定」の、休みの日の行だけを書く。ほかの行には触らない */
  function calSave(book, rows) {
    var s = book.getSheetByName("設定"), v = s ? s.getRange(1, 1, Math.max(1, s.getLastRow()), 2).getDisplayValues() : [], end = v.length;
    if (!s || !book.getSheetByName("日の品目")) throw new Error("宿題チェックの「設定」シートがありません。ちがうスプレッドシートかもしれません");
    if (str(v[0][0]) !== "項目" || str(v[0][1]) !== "値") throw new Error("宿題チェックの「設定」シートの形が違います");
    rows.forEach(function (r) { var at = 0; v.forEach(function (x, i) { if (i && str(x[0]) === r[0]) at = i + 1; }); if (at || r[1] || r[0] !== OLD) mark(s, at || ++end, r); });
    SpreadsheetApp.flush();
  }
  function rest(d) { /* 祝日・振替休日・祝日に挟まれた日 */
    if (fete(d)) return true;
    for (var p = add(d, -1); fete(p); p = add(p, -1)) if (dow(p) === 0) return true;
    return fete(add(d, -1)) && fete(add(d, 1));
  }
  /* 「日の品目」→ { 日付: [名前] }。提出物なしの日は [] */
  function items(sheet) {
    var by = {};
    body(sheet("日の品目")).forEach(function (r) { var d = day(r[0]), s = num(r[1]); if (!d) return; by[d] = by[d] || []; if (s >= 1 && s <= 9 && str(r[2])) by[d].push([s, str(r[2]).slice(0, 20)]); });
    Object.keys(by).forEach(function (d) { by[d] = by[d].sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; }); });
    return by;
  }
  /* 「範囲」→ { 日付: { 名前: "12〜13ページ" } }。シートが無いのは、まだ使っていないだけ */
  function ranges(sheet) {
    var by = {};
    body(sheet("範囲")).forEach(function (r) { var d = day(r[0]), a = num(r[2]), b = num(r[3]); if (d && a && b) (by[d] = by[d] || {})[str(r[1])] = (num(r[5]) ? num(r[5]) + "ページ　" : "") + (a === b ? a : a + "〜" + b) + str(r[4]).slice(0, 4); });
    return by;
  }
  /* その日に集める宿題の文。連絡帳そのものは宿題ではないので入れない */
  function works(date, it, rg) { return (it[date] || []).filter(function (n) { return n !== "連絡帳"; }).map(function (n) { var t = (rg[date] || {})[n]; return n + (t ? "　" + t : ""); }); }
  function daily(sheet) { return body(sheet("品目")).filter(function (r) { return str(r[1]) && str(r[3]); }).map(function (r) { return str(r[1]).slice(0, 20); }); }
  function away(sheet) { var by = {}; body(sheet("欠席")).forEach(function (r) { var d = day(r[0]), n = num(r[1]); if (d && n) (by[d] = by[d] || {})[n] = true; }); return by; }
  /* 集めている一回の提出物：{ name, due, left:[番号] } */
  function forms(sheet, today, nos) {
    var lo = (+today.slice(0, 4) - (+today.slice(5, 7) >= 4 ? 0 : 1)) + "-04-01", out = [];
    body(sheet("一回の提出物")).forEach(function (r) {
      if (!str(r[0]) || str(r[5]) || day(r[4]) < lo) return;
      var ok = {}; (str(r[7]) + "," + str(r[8])).split(/[^0-9]+/).forEach(function (n) { ok[+n] = true; });
      out.push({ name: str(r[1]).replace(/\s+/g, " ").slice(0, 16) || "名前なし", due: day(r[2]), left: nos.filter(function (n) { return !ok[n]; }) });
    });
    return out;
  }
  /* 休み明けの児童。直前の登校日までつづけて休み、きょうは来ている児童。work＝休んでいる間に出した宿題（休んだ次の日から、きょうまでに集める物） */
  function back(today, nos, it, rg, off, fs) {
    var days = Object.keys(it).filter(function (d) { return d < today && d >= add(today, -40); }).sort().reverse();
    return nos.filter(function (n) { return days[0] && (off[days[0]] || {})[n] && !(off[today] || {})[n]; }).map(function (n) {
      var run = []; for (var i = 0; i < days.length && (off[days[i]] || {})[n]; i++) run.push(days[i]);
      var first = run[run.length - 1], work = [];
      Object.keys(it).sort().forEach(function (d) { if (d > first && d <= today) works(d, it, rg).forEach(function (w) { if (work.indexOf(w) < 0) work.push(w); }); });
      return { no: n, from: first, to: run[0], off: Object.keys(off).filter(function (d) { return off[d][n] && d >= first && d <= run[0]; }).sort(), work: work, forms: fs.filter(function (f) { return f.left.indexOf(n) >= 0; }).map(function (f) { return f.name; }) };
    });
  }
  /* 休んだ日 days の授業を、時間割から数える → { ls:[[教科, 回数]], unk:時間割を覚えていない日数 }。朝は数えない。
     覚えていない週は、ほかの週で代えない（受けていない授業を、まちがって伝えないため） */
  function missed(weeks, days, cl) {
    var n = {}, unk = 0;
    days.forEach(function (d) {
      if (shut(d, cl)) return; var w = (weeks || {})[monday(d)], r = w && w[(dow(d) + 6) % 7]; if (!r || !r.some(Boolean)) { unk++; return; }
      r.slice(1).forEach(function (c) { if (c) n[c] = (n[c] || 0) + 1; });
    });
    return { ls: Object.keys(n).map(function (k) { return [k, n[k]]; }).sort(function (a, b) { return b[1] - a[1]; }), unk: unk };
  }
  /* いまの様子。シートへの書き込みは無い */
  function see(sheet, today) {
    var hw = HubRead.one("homework", sheet, today), nos = HubRead.names(sheet, today).map(function (x) { return x[0]; }), it = items(sheet), rg = ranges(sheet), off = away(sheet), fs = forms(sheet, today, nos);
    var gone = nos.filter(function (n) { return (off[today] || {})[n]; });
    /* 予約：あすから後の欠席 { 番号: [日付] } */
    var later = {}; Object.keys(off).sort().forEach(function (d) { if (d > today) nos.forEach(function (n) { if (off[d][n]) (later[n] = later[n] || []).push(d); }); });
    return { nos: nos, abs: gone, later: later, hw: { left: (hw.cells && hw.left !== undefined ? hw.cells.on : []).map(function (i) { return nos[i]; }), say: hw.say || "" }, forms: fs, back: back(today, nos, it, rg, off, fs) };
  }
  /* きょうの後の、最初の登校日。決まりの誤りで90日つづけて休みの時は、あす */
  function coming(today, cl) { for (var i = 1; i <= 90; i++) if (!shut(add(today, i), cl)) return add(today, i); return add(today, 1); }
  /* 連絡帳の材料。want が無ければ、次の登校日。宿題を先の日まで決めてあっても、日はとばさない */
  function note(sheet, today, want, cl) {
    var it = sheet ? items(sheet) : {}, rg = sheet ? ranges(sheet) : {}, to = coming(today, cl), d = want || to;
    var set = !!it[d], list = set || !sheet ? works(d, it, rg) : (function () { var o = {}; o[d] = daily(sheet); return works(d, o, rg); })();
    var fs = !sheet ? [] : forms(sheet, today, HubRead.names(sheet, today).map(function (x) { return x[0]; })).filter(function (f) { return f.left.length && f.due >= d && f.due <= add(d, 7); }).map(function (f) { return { name: f.name, due: f.due }; });
    return { date: d, next: to, set: set, hw: list, forms: fs };
  }

  /* 宿題チェックの名簿の、いちばん多い学年 */
  function grade(sheet) {
    var v = sheet("名簿") || [], c = v[0] ? v[0].map(str).indexOf("学年") : -1, n = {}; if (c < 0) return 0;
    body(v).forEach(function (r) { var g = num(r[c]); if (g >= 1 && g <= 6) n[g] = (n[g] || 0) + 1; });
    return +Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || 0;
  }

  /* 欠席を1人分だけ書く（dates＝その児童の日。先の日も書ける）。ほかの行には触らない（同じ時に宿題チェックが書いても、消し合わない） */
  function absent(book, dates, no, on) {
    var s = book.getSheetByName("欠席"), v = s ? s.getRange(1, 1, Math.max(1, s.getLastRow()), 2).getDisplayValues() : [];
    if (!s || !book.getSheetByName("日の品目")) throw new Error("宿題チェックの「欠席」シートがありません。ちがうスプレッドシートかもしれません");
    if (str(v[0][0]) !== "日付" || str(v[0][1]) !== "番号") throw new Error("宿題チェックの「欠席」シートの形が違います");
    var at = [], free = [], has = {}, end = v.length;
    v.forEach(function (r, i) { if (!i) return; if (num(r[1]) === no && dates.indexOf(day(r[0])) >= 0) { at.push(i + 1); has[day(r[0])] = true; } else if (!str(r[0]) && !str(r[1])) free.push(i + 1); });
    if (on) dates.forEach(function (d) { if (has[d]) return; has[d] = true; mark(s, free.shift() || ++end, [d, String(no)]); });
    else at.forEach(function (r) { mark(s, r, ["", ""]); });
    SpreadsheetApp.flush();
  }
  /* シートへ書くのは、ここだけ。1行の2マス（欠席の日付・番号、設定の項目・値）に限る */
  function mark(s, row, pair) {
    if (row > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), 1);
    s.getRange(row, 1, 1, 2).setValues([pair]);
  }
  return { str: str, num: num, day: day, add: add, dow: dow, monday: monday, shut: shut, rest: rest, coming: coming, cal: cal, calOf: calOf, calRows: calRows, calSave: calSave, see: see, missed: missed, note: note, grade: grade, absent: absent, away: away };
})();

function hubToday_() { return Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd"); }
function hubSaved_(all, k, none) { try { return JSON.parse(all[k] || "null") || none; } catch (e) { return none; } }
function hubHw_(all) { return (hubGive_(all).filter(function (a) { return a.id === "hw"; })[0] || {}).sheet || ""; }
/* 大きすぎる時は、書く前に断る（プロパティは1つ9KBまで） */
function hubPut_(k, o, what) { var t = JSON.stringify(o); if (unescape(encodeURIComponent(t)).length > 8800) throw new Error(what + "が多すぎて、覚えられません。済んだ物を消してください。"); PropertiesService.getUserProperties().setProperty(k, t); }
function hubLocked_(f) { var l = LockService.getUserLock(); if (!l.tryLock(10000)) throw new Error("ほかの画面が保存中です。少し待って、もう一度押してください。"); try { return f(); } finally { l.releaseLock(); } }

/* 済んだ物は、その日のうちは残し、次の日に消す。毎週の物は、週が替わると、まだに戻る */
function hubTodo_(all, today) {
  var t = hubSaved_(all, "todo", {}), mon = HubDay.monday(today), ret = {};
  var list = (Array.isArray(t.list) ? t.list : []).filter(function (x) { return !x.done || x.done >= today || /^w/.test(x.due); }).map(function (x) { if (x.done && x.done < mon) delete x.done; return x; });
  Object.keys(t.ret || {}).forEach(function (k) { if (k.slice(0, 10) === today) ret[k] = 1; });
  return { n: t.n || 1, list: list, ret: ret };
}
/* 1日の仕事。ふだんは apiStatus が、宿題チェックの様子と一緒に返す（books＝もう開いた冊）。これだけを呼ぶのは、宿題チェックが未登録の時と、何かを保存した後 */
function apiDay() { return hubDay_({}); }
function hubDay_(books) {
  var all = PropertiesService.getUserProperties().getProperties(), today = hubToday_(), id = hubHw_(all), out = { today: today, todo: hubTodo_(all, today), sheet: !!id, seen: all.seen === today };
  var sheet = null;
  if (id) try { sheet = books[id] || hubBook_(id); var d = HubDay.see(sheet, today); Object.keys(d).forEach(function (k) { out[k] = d[k]; }); } catch (e) { out.err = String(e && e.message || e).slice(0, 200); }
  var cl = hubCal_(all, sheet, today); out.open = !HubDay.shut(today, cl);
  if (out.back) { var tt = hubTt_(all); out.back.forEach(function (b) { if (tt) b.miss = HubDay.missed(tt.weeks, b.off, cl); delete b.off; }); }
  if (out.abs) out.seat = HubSeat.thin(hubSeat_(all), out.abs, out.nos); delete out.nos;
  out.tt = hubTtLeft_(all, today, cl);
  return out;
}
/* きょうの欠席を確かめた（番号の格子を開いた）日。盤の「欠席」が、朝に持ち上がり、確かめると下りるため */
function apiSeen() { PropertiesService.getUserProperties().setProperty("seen", hubToday_()); return true; }
/* 登校日の決まり。宿題チェックが登録してあれば、そのシート。読めない時は、はじめの決まり */
function hubCal_(all, sheet, today) {
  if (sheet) try { return HubDay.cal(sheet, today); } catch (e) { return HubDay.calOf({}); }
  return HubDay.calOf(hubHw_(all) ? {} : hubSaved_(all, "cal", {}), today);
}
function apiCalSave(x) {
  var rows = HubDay.calRows(x || {}), id = hubHw_(PropertiesService.getUserProperties().getProperties()), book;
  if (id) try { book = SpreadsheetApp.openById(id); } catch (e) { throw new Error("宿題チェックの" + hubWhy_(e, "編集する")); }
  hubLocked_(function () {
    if (book) { HubDay.calSave(book, rows); return; }
    var kv = {}; rows.forEach(function (r) { kv[r[0]] = r[1]; }); hubPut_("cal", kv, "登校日の例外");
  });
  return apiDay();
}
/* 時間割が、あすから何日分残っているか（登校日だけ）。まだ1回も貼っていなければ null。
   次の登校日が1週間より先（長い休みの中）なら、急がないので「足りている」と見る */
function hubTtLeft_(all, today, cl) {
  var t = hubTt_(all), n = 0, next = HubDay.coming(today, cl); if (!t) return null;
  if (next > HubDay.add(today, 7)) return 5;
  Object.keys(t.weeks).forEach(function (mon) { t.weeks[mon].forEach(function (r, i) { var d = HubDay.add(mon, i); if (d > today && !HubDay.shut(d, cl) && r.some(Boolean)) n++; }); });
  return n;
}
/* 欠席を入れる格子。番号と名字だけ */
function apiKids() {
  var all = PropertiesService.getUserProperties().getProperties(), r = hubRoster_(all), id = hubHw_(all), list;
  if (r && !hubRosterMeta_(all).old) list = hubLive_(r, 1).map(function (x) { return [x[0], x[1]]; });
  else if (id) list = HubRead.names(hubBook_(id), hubToday_());
  else throw new Error("名簿がありません。先に名簿を貼ってください。");
  return list.map(function (x) { return [x[0], String(x[1]).split(/[\s　]+/)[0].slice(0, 8)]; });
}
function apiAbsent(no, on, dates) { /* dates＝先の日の予約。無ければ、きょう */
  var today = hubToday_(), list = Array.isArray(dates) ? dates.map(HubDay.day) : [today];
  if (!list.length || list.length > 30 || list.some(function (d) { return !d || d < today || d > HubDay.add(today, 200); })) throw new Error("日付が読めません。");
  no = HubDay.num(no); if (!no || no > 99) throw new Error("番号が読めません。");
  var id = hubHw_(PropertiesService.getUserProperties().getProperties()), book;
  if (!id) throw new Error("宿題チェックの、記録のスプレッドシートのURLが未登録です。");
  try { book = SpreadsheetApp.openById(id); } catch (e) { throw new Error("宿題チェックの" + hubWhy_(e, "編集する")); }
  hubLocked_(function () { HubDay.absent(book, list, no, !!on); });
  return apiDay();
}
/* 中に入っているグループ分けが、名簿の後に呼ぶ。きょう欠席の番号だけ。読めない時は null */
function apiAway() {
  var id = hubHw_(PropertiesService.getUserProperties().getProperties()); if (!id) return null;
  return Object.keys(HubDay.away(hubBook_(id))[hubToday_()] || {}).map(Number);
}
/* ToDo を1つ変える。x = { add:{ w:"k"児童・"t"教師, no, t, due } }／{ id, done }／{ id, drop:1 }／{ ret:番号, done } */
function apiTodo(x) {
  return hubLocked_(function () {
    var today = hubToday_(), t = hubTodo_(PropertiesService.getUserProperties().getProperties(), today); x = x || {};
    if (x.add) {
      var a = x.add, text = String(a.t || "").replace(/\s+/g, " ").trim().slice(0, 60), due = String(a.due || ""), no = HubDay.num(a.no);
      if (!text) throw new Error("ToDoの中身を入れてください。");
      if (due && !/^(\d{4}-\d\d-\d\d|w[1-5])$/.test(due)) throw new Error("日付が読めません。");
      var o = { id: t.n++, w: a.w === "k" ? "k" : "t", t: text, due: due }; if (o.w === "k" && no && no < 100) o.no = no; t.list.push(o);
    } else if (x.ret) { var k = today + "/" + HubDay.num(x.ret); if (x.done) t.ret[k] = 1; else delete t.ret[k]; }
    else if (x.due !== undefined) {
      if (x.due && !/^(\d{4}-\d\d-\d\d|w[1-5])$/.test(String(x.due))) throw new Error("日付が読めません。");
      t.list.forEach(function (o) { if (o.id === x.id) o.due = String(x.due || ""); });
    }
    else { t.list = t.list.filter(function (o) { if (o.id !== x.id) return true; if (x.drop) return false; if (x.done) o.done = today; else delete o.done; return true; }); }
    hubPut_("todo", t, "ToDo"); return t;
  });
}

/* 時間割：{ weeks:{ 月曜の日付: [[朝,1,…,6]×5日] } }。先週から後の週を残す（多くて20週）。過ぎた週は、休み明けに「受けていない授業」を出すために5週まで残す（入りきらない時は、古い週から消す）。row＝貼った表の中で、自分の組が上から何番目か */
function hubTt_(all) { var t = hubSaved_(all, "tt", null); return t && t.weeks ? t : null; }
function apiTtSave(x) { /* x = { week, rows, row }。rows が無ければ、その週を消す（覚えた週が無くなれば null を返す） */
  var mon = HubDay.day(x && x.week), rows = x && x.rows;
  if (!mon || HubDay.dow(mon) !== 1) throw new Error("週の月曜日が読めません。");
  if (x.rows === null) return hubLocked_(function () {
    var t = hubTt_(PropertiesService.getUserProperties().getProperties()); if (!t) return null; delete t.weeks[mon];
    if (!Object.keys(t.weeks).length) { PropertiesService.getUserProperties().deleteProperty("tt"); return null; }
    hubPut_("tt", t, "時間割"); return t;
  });
  if (mon > HubDay.add(hubToday_(), 200)) throw new Error("先の週すぎます。");
  if (!Array.isArray(rows) || rows.length !== 5 || !rows.every(function (r) { return Array.isArray(r) && r.length === 7; }) || !rows.some(function (r) { return r.some(String); })) throw new Error("時間割が読めません。");
  return hubLocked_(function () {
    var t = hubTt_(PropertiesService.getUserProperties().getProperties()) || { weeks: {} };
    t.weeks[mon] = rows.map(function (r) { return r.map(function (c) { return HubDay.str(c).replace(/\s+/g, "").slice(0, 6); }); });
    t.row = Math.max(0, Math.min(29, HubDay.num(x.row)));
    var last = HubDay.add(HubDay.monday(hubToday_()), -7), ks = Object.keys(t.weeks).sort(), past = ks.filter(function (k) { return k < last; }), rest = ks.filter(function (k) { return k >= last; });
    past.slice(0, -5).concat(rest.slice(20)).forEach(function (k) { if (k !== mon) delete t.weeks[k]; });
    past = past.slice(-5); while (past.length > (rest[0] === last ? 0 : 1) && unescape(encodeURIComponent(JSON.stringify(t))).length > 8800) { var old = past.shift(); if (old !== mon) delete t.weeks[old]; }
    hubPut_("tt", t, "時間割"); return t;
  });
}
/* 連絡帳。date が空なら、次の登校日 */
/* 担当の学年：校務盤の今年度の名簿。無ければ、宿題チェックの名簿。分からなければ 0 */
function hubGrade_(all, sheet) {
  var r = hubRoster_(all); if (r && r.grade && r.fy === hubYear_(new Date()).fy) return +r.grade;
  if (sheet) try { return HubDay.grade(sheet); } catch (e) { return 0; } /* 読めない時のわけは、apiNote が出す */
  return 0;
}
function apiNote(date, step) { /* step＝1か-1 の時は、休みの日をとばして進む・戻る */
  var all = PropertiesService.getUserProperties().getProperties(), today = hubToday_(), id = hubHw_(all), want = HubDay.day(date), err = "", sheet = null;
  if (id) try { sheet = hubBook_(id); } catch (e) { err = String(e && e.message || e).slice(0, 200); }
  else err = "宿題チェックの、記録のスプレッドシートのURLが未登録です";
  if (want && step) { var cl = hubCal_(all, sheet, today); for (var i = 0; i < 90 && HubDay.shut(want, cl) && want > today; i++) want = HubDay.add(want, step > 0 ? 1 : -1); if (want < today) want = today; }
  return hubNote_(all, sheet, today, want, err);
}
function hubNote_(all, sheet, today, want, err) {
  var o = null, ren = hubSaved_(all, "ren", {}), cl = hubCal_(all, sheet, today);
  if (sheet) try { o = HubDay.note(sheet, today, want, cl); } catch (e) { err = String(e && e.message || e).slice(0, 200); }
  o = o || HubDay.note(null, today, want, cl); o.err = err || ""; o.today = today; o.grade = hubGrade_(all, sheet); o.tt = hubTt_(all); o.more = ren[o.date] || { hw: "", it: "" };
  /* 暦の材料：決まりと、これから1年ちょっとの祝日（土日は画面で分かる） */
  o.cal = cl; o.fete = []; for (var d = today.slice(0, 8) + "01", i = 0; i < 430; i++, d = HubDay.add(d, 1)) if (HubDay.dow(d) % 6 && HubDay.rest(d)) o.fete.push(d);
  return o;
}
/* 連絡帳の書き足し。その日の分だけを替え、きょうより前の日の分は消す */
function apiNoteSave(date, more) {
  var d = HubDay.day(date); if (!d) throw new Error("日付が読めません。");
  function text(v) { return String(v || "").replace(/\r/g, "").slice(0, 300); }
  return hubLocked_(function () {
    var ren = hubSaved_(PropertiesService.getUserProperties().getProperties(), "ren", {}), today = hubToday_();
    var off = Array.isArray(more && more.off) ? more.off.map(function (x) { return String(x || "").slice(0, 12); }).filter(Boolean).slice(0, 10) : [];
    ren[d] = { hw: text(more && more.hw), it: text(more && more.it) }; if (more && more.gym === 0) ren[d].gym = 0; /* 体操服を出さない日 */ if (off.length) ren[d].off = off;
    Object.keys(ren).forEach(function (k) { if (k < today || (!ren[k].hw && !ren[k].it && ren[k].gym !== 0 && !(ren[k].off && ren[k].off.length))) delete ren[k]; });
    hubPut_("ren", ren, "連絡帳の書き足し"); return true;
  });
}
