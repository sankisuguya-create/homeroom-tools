/* シートの読み方くらべ：校務盤のいまの読み方と、Sheets API の batchGet の秒を、本物のシートで比べる。
   読むだけで、シートには何も書かない。記録に出すのは「○冊目」・枚数・秒だけ（氏名・番号・URL・ファイルの名前は出さない）。
   使い方：下の URLS に校務盤に登録したシートの URL を貼り、measure を6回実行する。やり直す時は reset を実行する */
var URLS = [
  "",  // 1冊目
  "",  // 2冊目
  "",  // 3冊目
  ""   // 4冊目
];

/* 校務盤が、開くたびに読むシート。ある物だけを読む */
var NAMES = ["設定", "名簿", "転入転出", "品目", "日の品目", "記録", "欠席", "未チェック", "範囲", "免除", "一回の提出物", "単元マスタ", "指名"];
var NEED = 6, WORTH = 500; // WORTH：1冊あたりこのミリ秒以上縮まれば、作りかえる価値があるとみる目安（根拠のある値ではない）

function measure() {
  var ids = URLS.map(idOf_).filter(String); if (!ids.length) throw new Error("URLS に、シートの URL を貼ってください");
  var p = PropertiesService.getScriptProperties(), key = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ids.join()));
  var log = JSON.parse(p.getProperty("log") || "null"); if (!log || log.key !== key) log = { key: key, runs: [] };
  /* 1回の実行で、1冊を1度ずつだけ読む。同じ実行の中でくり返すと、2度目は GAS が覚えた物を返し、いまの読み方が実際より速く出るため。
     先に読む方が損をしうるので、順番は冊と回ごとに入れかえる */
  var run = ids.map(function (id, i) {
    var names = Sheets.Spreadsheets.get(id, { fields: "sheets.properties.title" }).sheets.map(function (s) { return s.properties.title; }).filter(function (n) { return NAMES.indexOf(n) >= 0; });
    if (!names.length) throw new Error((i + 1) + "冊目に、校務盤が読むシートがありません。URL を確かめてください");
    var a, b; if ((log.runs.length + i) % 2) { b = time_(api_, id, names); a = time_(now_, id, names); } else { a = time_(now_, id, names); b = time_(api_, id, names); }
    return { n: names.length, now: a.ms, api: b.ms, same: same_(a.v, b.v, names) };
  });
  log.runs.push(run); log.runs = log.runs.slice(-30); p.setProperty("log", JSON.stringify(log)); console.log(report_(log.runs));
}
function reset() { PropertiesService.getScriptProperties().deleteProperty("log"); console.log("記録を消しました"); }

function idOf_(u) { var m = /\/d\/([\w-]{20,})/.exec(String(u || "")); if (u && !m) throw new Error("シートの URL ではない物が URLS にあります"); return m ? m[1] : ""; }
function time_(f, id, names) { var t = Date.now(), v = f(id, names); return { ms: Date.now() - t, v: v }; }

/* いまの読み方（校務盤の Code.gs の hubBook_ と同じ呼び方） */
function now_(id, names) {
  var ss = SpreadsheetApp.openById(id);
  return names.map(function (n) {
    var sh = ss.getSheetByName(n); if (n !== "記録") return sh.getDataRange().getDisplayValues();
    var last = sh.getLastRow(), cols = Math.min(12, sh.getLastColumn()); if (last < 1 || cols < 1) return [];
    var from = Math.max(1, last - 399); return sh.getRange(from, 1, last - from + 1, cols).getDisplayValues();
  });
}
/* Sheets API：1冊分を1回で。終わりの行が分からないので、「記録」も全部の行を読む（その重さも比べる内） */
function api_(id, names) {
  return Sheets.Spreadsheets.Values.batchGet(id, { ranges: names.map(function (n) { return "'" + n + "'" + (n === "記録" ? "!A:L" : ""); }) }).valueRanges.map(function (r) { return r.values || []; });
}
/* 同じ中身が読めたか。API は終わりの空のマス・行を省くので、そろえてから比べる。違ったシートの数を返す */
function same_(a, b, names) {
  function trim(t) { var o = t.map(function (r) { r = r.map(String); while (r.length && r[r.length - 1] === "") r.pop(); return r; }); while (o.length && !o[o.length - 1].length) o.pop(); return o; }
  return names.filter(function (n, i) { var x = trim(a[i]), y = trim(b[i]); if (n === "記録") { x = x.slice(-300); y = y.slice(-x.length || y.length); } return JSON.stringify(x) !== JSON.stringify(y); }).length;
}
function mid_(l) { l = l.slice().sort(function (x, y) { return x - y; }); var h = l.length >> 1; return l.length % 2 ? l[h] : (l[h - 1] + l[h]) / 2; }
function report_(runs) {
  var s = function (ms) { return (ms / 1000).toFixed(2) + "秒"; }, good = 0;
  var out = runs[0].map(function (_, i) {
    var now = mid_(runs.map(function (r) { return r[i].now; })), api = mid_(runs.map(function (r) { return r[i].api; })), bad = Math.max.apply(null, runs.map(function (r) { return r[i].same; })); if (now - api >= WORTH) good++;
    return (i + 1) + "冊目（" + runs[0][i].n + "枚）　いま " + s(now) + " → batchGet " + s(api) + "　差 " + s(now - api) + (bad ? "　※中身が違うシートが" + bad + "枚" : "");
  });
  out.unshift(runs.length + "回の真ん中の値");
  out.push(runs.length < NEED ? "あと" + (NEED - runs.length) + "回、measure を実行してください" : good ? good + "冊で、" + s(WORTH) + "以上縮みました。作りかえる価値があります" : "どの冊も" + s(WORTH) + "は縮みません。見送りです");
  return out.join("\n");
}
