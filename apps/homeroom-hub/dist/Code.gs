/* apps/homeroom-hub/src/server/ の Code.gs・read.gs をつないで scripts/build.py が作る。正本を直すこと。 */

/* 校務盤（アプリのホームページ）のサーバー側。
   公開は「次のユーザーとして実行：ウェブアプリにアクセスしているユーザー」。開いた先生の権限で動くので、
   登録（ユーザーのプロパティ）は先生ごとに分かれ、読めるシートも、その先生が見られるものだけになる。
   ほかのアプリのシートへは書き込まない（書き込む命令を、このファイルに置かない。tests/server.test.mjs が見張る） */
var HUB_VER = 3;            /* 画面とのやりとりの形の版。変えたら src/main.js の HUB_WANT も同じ数にする */
var HUB_MAX_APPS = 60;

/* 中に入っているアプリ：記号 → HTML ファイルの名前と、タブの名前。絵は shared/icons/favicon/ */
var HUB_PAGES = { clock: { file: "Clock", title: "教室の時計" }, grp: { file: "Group", title: "グループ分け" } };
var HUB_ICONS = "https://cdn.jsdelivr.net/gh/sankisuguya-create/homeroom-tools@1eeb8483a623e39382c51de29987995696fc1e3a/shared/icons/favicon/";

function hubPage_(id) {
  var p = HUB_PAGES[id], out;
  try { out = HtmlService.createHtmlOutputFromFile(p.file); }
  catch (e) { return HtmlService.createHtmlOutput('<p style="font:16px sans-serif;padding:24px">「' + p.file + "」という名前の HTML がありません。配る人が、校務盤の dist/" + p.file + ".html を貼ると開けます。</p>").setTitle(p.title); }
  out.setTitle(p.title).addMetaTag("viewport", "width=device-width, initial-scale=1");
  try { out.setFaviconUrl(HUB_ICONS + id + ".png"); } catch (e) { /* アイコンが無くても開く */ }
  return out;
}

function doGet(e) {
  var want = String((e && e.parameter && e.parameter.app) || "");
  if (Object.prototype.hasOwnProperty.call(HUB_PAGES, want)) return hubPage_(want);
  var page = HtmlService.createHtmlOutputFromFile("Index").getContent();
  var boot = JSON.stringify(hubBoot_()).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");
  var out = HtmlService.createHtmlOutput(page.replace(/["']__HUB_BOOT__["']/, function () { return boot; }))
    .setTitle("校務盤").addMetaTag("viewport", "width=device-width, initial-scale=1");
  /* タブのアイコン：配る人がドライブに置いた icon.png の ID。ここで作ると、使う先生全員にドライブの許可を求めることになるので、手で置く */
  var icon = PropertiesService.getScriptProperties().getProperty("HUB_ICON_ID");
  if (/^[\w-]{20,}$/.test(icon || "")) try { out.setFaviconUrl("https://drive.google.com/uc?export=view&id=" + icon + "&.png"); } catch (e) { /* アイコンが無くても開く */ }
  return out;
}

function hubBoot_() {
  var all = PropertiesService.getUserProperties().getProperties(), apps = {}, look = {}, board = null;
  Object.keys(all).forEach(function (k) {
    try { if (k.indexOf("app_") === 0) apps[k.slice(4)] = JSON.parse(all[k]); else if (k === "look") look = JSON.parse(all[k]); else if (k === "board") board = JSON.parse(all[k]); } catch (e) { /* 壊れた1件は飛ばす。ほかの登録まで見えなくしない */ }
  });
  var self = ""; try { self = ScriptApp.getService().getUrl() || ""; } catch (e) { /* 分からない時は、中のアプリが「未接続」になる */ }
  return { ver: HUB_VER, self: self, apps: apps, look: look, board: board };
}

function hubCell_(c) { return Array.isArray(c) && c.length === 2 && c.every(function (n) { return typeof n === "number" && n % 1 === 0 && Math.abs(n) < 20; }); }

/* 受け取った登録を、決まった項目だけに作り直す（知らない項目・長すぎる文字・https 以外のURLは入れない） */
function hubClean_(id, r) {
  if (!/^[a-z][a-z0-9]{0,19}$/.test(String(id))) throw new Error("アプリの記号が読めません。");
  function text(v, n) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n); }
  var o = {}, url = String(r.url || "").trim(), sheet = String(r.sheet || "").trim(), m;
  if (url) { if (!/^https:\/\/[^\s"'<>]+$/.test(url) || url.length > 1500) throw new Error("URLは https:// から始まるものを貼ってください。"); o.url = url; }
  if (sheet) { m = /\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{20,})/.exec(sheet) || /^([\w-]{20,})$/.exec(sheet); if (!m) throw new Error("スプレッドシートのURLが読めません。シートを開いた時の、上の欄のURLを貼ってください。"); o.sheet = m[1]; }
  if (r.st === "rest" || r.st === "into") o.st = r.st;
  if (o.st === "into") { if (!/^[a-z][a-z0-9]{0,19}$/.test(String(r.into)) || r.into === id) throw new Error("まとめる先を選んでください。"); o.into = String(r.into); }
  if (/^x/.test(id)) {
    o.name = text(r.name, 20); if (!o.name) throw new Error("アプリの名前を入れてください。");
    o.kind = ["send", "tie", "learn", "tool"].indexOf(r.kind) >= 0 ? r.kind : "tool";
    if (hubCell_(r.at)) o.at = r.at;
    o.links = (Array.isArray(r.links) ? r.links : []).slice(0, 6).filter(function (l) { return l && /^[a-z][a-z0-9]{0,19}$/.test(String(l.to)) && l.to !== id; })
      .map(function (l) { return { to: String(l.to), dir: l.dir === "from" ? "from" : "to", what: text(l.what, 20) }; });
  }
  return o;
}

/* 登録をまとめて直す。map = { id: 登録 または null（消す） }。1件でも読めなければ、1件も書かない */
function apiSaveApps(map) {
  var props = PropertiesService.getUserProperties(), put = {}, del = [];
  Object.keys(map || {}).forEach(function (id) {
    if (map[id] === null) { if (!/^[a-z][a-z0-9]{0,19}$/.test(id)) throw new Error("アプリの記号が読めません。"); del.push("app_" + id); }
    else put["app_" + id] = JSON.stringify(hubClean_(id, map[id]));
  });
  var lock = LockService.getUserLock();
  if (!lock.tryLock(10000)) throw new Error("ほかの画面が保存中です。少し待って、もう一度押してください。");
  try {
    var have = props.getProperties(), n = {};
    Object.keys(have).concat(Object.keys(put)).forEach(function (k) { if (k.indexOf("app_") === 0 && del.indexOf(k) < 0) n[k] = 1; });
    if (Object.keys(n).length > HUB_MAX_APPS) throw new Error("アプリは" + HUB_MAX_APPS + "個までです。");
    if (Object.keys(put).length) props.setProperties(put, false);
    del.forEach(function (k) { props.deleteProperty(k); });
  } finally { lock.releaseLock(); }
  return hubBoot_();
}

/* 盤の広さと、アプリの置き場を覚える。null なら、はじめの配置に戻す */
function apiSaveBoard(board) {
  var props = PropertiesService.getUserProperties();
  if (board === null) { props.deleteProperty("board"); return hubBoot_(); }
  var a = board && board.area, at = {}, n = 0;
  if (!Array.isArray(a) || a.length !== 4 || !a.every(function (v, i) { return typeof v === "number" && v % 1 === 0 && Math.abs(v) <= (i < 2 ? 8 : 4); }) || a[0] > a[1] || a[2] > a[3]) throw new Error("盤の広さが読めません。");
  Object.keys(board.at || {}).forEach(function (id) {
    if (!/^[a-z][a-z0-9]{0,19}$/.test(id) || !hubCell_(board.at[id])) throw new Error("アプリの置き場が読めません。");
    if (++n > HUB_MAX_APPS * 2) throw new Error("置き場が多すぎます。");
    at[id] = board.at[id];
  });
  props.setProperty("board", JSON.stringify({ area: a, at: at }));
  return hubBoot_();
}

function apiSaveLook(look) {
  var o = {}, all = { face: ["screen", "icon"], btn: ["icon", "layer"], tags: ["0", "1"], mode: ["near", "plan"], skin: ["black", "neon", "clay"], flow: ["dot", "pump"], paper: ["0", "1"] };
  Object.keys(all).forEach(function (k) { if (look && all[k].indexOf(look[k]) >= 0) o[k] = look[k]; });
  PropertiesService.getUserProperties().setProperty("look", JSON.stringify(o));
  return true;
}

/* いまの様子を読む。list = [{id, read, sheet}]。読めないアプリがあっても、ほかのアプリの分は返す */
function apiStatus(list) {
  var books = {}, out = {}, now = new Date(), today = Utilities.formatDate(now, "Asia/Tokyo", "yyyy-MM-dd");
  (Array.isArray(list) ? list : []).slice(0, HUB_MAX_APPS).forEach(function (a) {
    try {
      var b = books[a.sheet] || (books[a.sheet] = hubBook_(String(a.sheet)));
      out[a.id] = HubRead.one(String(a.read || ""), b, today);
    } catch (e) { out[a.id] = { err: String(e && e.message || e).slice(0, 160) }; }
  });
  return { ver: HUB_VER, at: Utilities.formatDate(now, "Asia/Tokyo", "H:mm"), today: today, apps: out };
}

/* 1冊を開き、シートの中身を返す関数を作る。同じシートは1回しか読まない */
function hubBook_(id) {
  var ss, memo = {};
  try { ss = SpreadsheetApp.openById(id); } catch (e) { throw new Error("シートを開けません。消したか、見る権限がないようです"); }
  return function (name) {
    if (memo[name] !== undefined) return memo[name];
    var sh = ss.getSheetByName(name); if (!sh) return (memo[name] = null);
    var last = sh.getLastRow(), cols = Math.min(12, sh.getLastColumn()); if (last < 1 || cols < 1) return (memo[name] = []);
    /* 「記録」は1日ごとに増えるので、新しい方の400行だけを読む（きょうの行は必ず終わりの方にある） */
    var from = name === "記録" ? Math.max(1, last - 399) : 1, rows = sh.getRange(from, 1, last - from + 1, cols).getDisplayValues();
    return (memo[name] = from > 1 ? [[]].concat(rows) : rows);
  };
}

/* 各アプリのシートから「いまの様子」を読む。書き込みは一切しない。
   返すのは数と番号だけで、氏名・メールアドレスは読んでも画面へ渡さない。
   sheet(name) は、そのシートの中身（表示の文字の2次元の配列。無ければ null）を返す関数 */
var HubRead = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function num(v) { var s = str(v).normalize("NFKC"); return /^\d+$/.test(s) ? Number(s) : null; }
  function day(v) { var m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(str(v)); return m ? m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2) : ""; }
  function body(rows) { return (rows || []).slice(1); }
  function yearStart(d) { var y = +d.slice(0, 4); return (+d.slice(5, 7) >= 4 ? y : y - 1) + "-04-01"; }

  /* 宿題チェックの「名簿」「転入転出」から、その日に学級にいる番号の一覧。列の並びは homework-scan/gas/Domain.gs の SCHEMA が正本 */
  function roster(sheet, today) {
    var lo = yearStart(today), move = {}, seen = {}, out = [];
    body(sheet("転入転出")).forEach(function (r) { var a = day(r[1]), b = day(r[2]); if (num(r[0])) move[num(r[0])] = { a: a >= lo ? a : "", b: b >= lo ? b : "" }; });
    body(sheet("名簿")).forEach(function (r) {
      var wide = str(r[0]).indexOf("@") >= 0 || str(r[0]) === "", no = num(wide ? r[3] : r[0]), name = str(wide ? r[4] : r[1]), m = move[no] || {};
      if (!no || no > 99 || !name || seen[no]) return;
      seen[no] = true;
      if (!(m.a && today < m.a) && !(m.b && today > m.b)) out.push(no);
    });
    return out.sort(function (a, b) { return a - b; });
  }
  function need(v, what) { if (!v) throw new Error("「" + what + "」シートがありません。ちがうスプレッドシートかもしれません"); return v; }

  /* きょうの宿題：出すべき物がまだそろっていない人数。先生が欠席にした子・免除は数えない */
  function homework(sheet, today) {
    need(sheet("名簿"), "名簿"); need(sheet("日の品目"), "日の品目");
    var nos = roster(sheet, today), slots = [], started = false, off = {}, free = [], cell = {};
    body(sheet("日の品目")).forEach(function (r) { if (day(r[0]) !== today) return; started = true; var s = num(r[1]); if (s >= 1 && s <= 9) slots.push(s); });
    if (!started) return { say: "きょうは、まだ始まっていません", cells: { n: nos.length, cols: 6, on: [] } };
    if (!slots.length) return { say: "きょうは、提出物なしの日です", cells: { n: nos.length, cols: 6, on: [] } };
    body(sheet("欠席")).forEach(function (r) { if (day(r[0]) === today) off[num(r[1])] = true; });
    body(sheet("免除")).forEach(function (r) { var a = day(r[0]), b = day(r[1]); if (num(r[2]) && !(a && today < a) && !(b && today > b)) free.push({ no: num(r[2]), slot: num(r[3]) || 0 }); });
    body(sheet("記録")).forEach(function (r) { if (day(r[0]) === today) cell[num(r[1])] = r; });
    var on = [];
    nos.forEach(function (no, i) {
      var miss = slots.some(function (s) {
        if (free.some(function (f) { return f.no === no && (!f.slot || f.slot === s); })) return false;
        var m = /^\*?([○休忘△消])/.exec(str(cell[no] && cell[no][1 + s]));
        return m ? m[1] !== "○" && m[1] !== "休" : !off[no];
      });
      if (miss) on.push(i);
    });
    return { left: on.length, unit: "人", say: on.length ? "" : "きょうの宿題は、全員そろいました", cells: { n: nos.length, cols: 6, on: on } };
  }

  /* 一回の提出物：まだそろっていない件数 */
  function forms(sheet, today) {
    need(sheet("名簿"), "名簿"); need(sheet("日の品目"), "日の品目");
    /* 宿題チェックは、このシートを初めて使った時に作る。無いのは故障ではないが、「0件」とも言わない */
    if (!sheet("一回の提出物")) return { say: "一回の提出物は、まだ使っていません" };
    var nos = roster(sheet, today), lo = yearStart(today), list = [];
    body(sheet("一回の提出物")).forEach(function (r) {
      if (!str(r[0]) || str(r[5]) || day(r[4]) < lo) return;
      var ok = {}; (str(r[7]) + "," + str(r[8])).split(/[^0-9]+/).forEach(function (n) { ok[+n] = true; });
      list.push(nos.some(function (n) { return !ok[n]; }));
    });
    var on = []; list.forEach(function (v, i) { if (v) on.push(i); });
    return { left: on.length, unit: "件", say: on.length ? "" : list.length ? "集めている提出物は、全員そろいました" : "集めている提出物はありません", cells: { n: Math.min(24, Math.max(8, list.length)), cols: list.length > 12 ? 6 : 4, on: on.filter(function (i) { return i < 24; }) } };
  }

  /* 「ハブ連携」シート：アプリの側が、決まった形で書いておく（docs/contract.md）。[種類, 項目, 値] の行 */
  function contract(rows, today) {
    var o = { send: [], take: [], stop: [] };
    body(rows).forEach(function (r) {
      var k = str(r[0]), a = str(r[1]).slice(0, 40), v = str(r[2]).slice(0, 400);
      if (k === "更新") o.at = v.slice(0, 16);
      else if (k === "残り") { o.left = Math.min(9999, num(v) || 0); o.unit = a || "件"; }
      else if (k === "ことば") o.say = v.slice(0, 60);
      else if (k === "マス") { var p = v.split(":"), n = Math.min(60, num(p[0]) || 0); if (n) o.cells = { n: n, cols: Math.max(1, Math.min(10, num(a) || 6)), on: str(p[1]).split(/[^0-9]+/).filter(Boolean).map(Number).filter(function (i) { return i < n; }) }; }
      else if (k === "送る") o.send.push({ id: a, v: v });
      else if (k === "受ける") o.take.push({ id: a, v: v });
      else if (k === "止めた") o.stop.push({ id: a, v: v.slice(0, 120) });
      else if (k === "取り込み画面") o.pull = true;
      else if (k === "自動") o.auto = a === "入" || v === "入" ? 1 : 0;
    });
    /* 書かれたのがきょうでなければ、残りの数はもう古い。数は出さず、いつの物かだけを伝える */
    if (o.left !== undefined && day(o.at) !== today) { o.say = "最後に開いたのは " + (day(o.at) || "不明") + " です"; delete o.left; if (o.cells) o.cells.on = []; }
    return o;
  }

  var READERS = { homework: homework, forms: forms };
  function one(kind, sheet, today) {
    var own = sheet("ハブ連携"), o = own ? contract(own, today) : { send: [], take: [], stop: [] }, r = READERS[kind];
    if (r && o.left === undefined && !o.cells) { var got = r(sheet, today); for (var k in got) o[k] = got[k]; }
    else if (!r && !own) throw new Error("このアプリには、様子を読むための「ハブ連携」シートがまだありません");
    return o;
  }
  return { one: one };
})();
