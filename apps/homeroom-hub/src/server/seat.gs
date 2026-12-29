/* いまの席：席替えで決めた一番新しい席を校務盤が1つ持ち、席を使うアプリへ届ける。
   席替えの記録（「席」シート）の形を知っているのは、ここだけ。席を使うアプリが増えたら、HUB_SEAT_TO に1行足す。
   持つのは、番号・机の位置・班・決めた日時だけ（ユーザーのプロパティ seat：{ v, at, rows:[[番号, 横, 縦]], han:[[番号, 班（1から）]], sent:{ アプリ: { v, s:シート, kept } } }）。
   横・縦は机の中心で、席替えで決めた間隔のまま渡す（詰めない・丸めて格子にしない）。机1つ＝横80・奥行き60、20＝約15cm。受け取る側は、横と縦を同じ縮尺で描く。
   氏名・席の条件・取り込んだ配慮の程度は読まない。
   名簿と違い、先に見せずに書く。席を入れ替えても、提出の記録は1件も変わらないため */
var HUB_SEAT_TO = {
  /* 列の並びは homework-scan/gas/Domain.gs の SCHEMA「座席」が正本。縦は大きいほど後ろ（席替えの x・y と同じ向き） */
  hw: { name: "宿題チェック", tab: "座席", head: ["番号", "横", "縦"], must: ["名簿", "日の品目"],
    /* 席替えの全部の回。前の日を開いた時に、その日の席で並べるため。もと＝「席替え」はここが書き、「手」は宿題チェックで手で入れた席 */
    log: { tab: "座席の記録", head: ["決めた日時", "番号", "横", "縦", "もと"] } }
};

var HubSeat = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function line(r) { return r.join(","); }

  /* 「席」シート：[回, テンプレート, 番号, 班, x, y] の行 → 古い順の [{ at, rows }]。列の並びは sociometry/src/Code.gs の apiSaveSeats が正本 */
  function rounds(v) {
    var by = {}, han = {};
    (v || []).forEach(function (r) {
      var at = str(r[0]), no = parseInt(r[2], 10), x = str(r[4]), y = str(r[5]);
      if (!/^\d{4}\/\d{2}\/\d{2}/.test(at) || !(no > 0) || x === "" || y === "" || !isFinite(x) || !isFinite(y)) return;
      (han[at] = han[at] || []).push([no, (parseInt(r[3], 10) || 0) + 1]); (by[at] = by[at] || []).push([no, Math.round(Number(x)), Math.round(Number(y))]);
    });
    return Object.keys(by).sort().map(function (at) { return { at: at, rows: by[at].sort(function (a, b) { return a[0] - b[0]; }), han: han[at] }; });
  }
  /* 欠席で、いまの席の班と隣がどうなるか。thin＝欠席のせいで1人か2人になった班 [[班, 来ている人数]]、lone＝隣が休みで1人になる番号。
     隣＝同じ班で、机の間が幅ちょうど（80。席替えの Seats.html の W と同じ）の相手。班が無い（han を覚える前の）席では何も出さない */
  function thin(seat, abs, nos) {
    if (!seat || !seat.han || !abs.length) return null;
    var han = {}, n = {}, on = {}, off = {}, rows = seat.rows.filter(function (a) { return nos.indexOf(a[0]) >= 0; }); /* 席を決めた後に転出した児童は、数えない */
    seat.han.forEach(function (x) { if (nos.indexOf(x[0]) < 0) return; han[x[0]] = x[1]; n[x[1]] = (n[x[1]] || 0) + 1; }); abs.forEach(function (a) { off[a] = 1; if (han[a]) on[han[a]] = (on[han[a]] || 0) + 1; });
    var lone = rows.filter(function (a) {
      var side = off[a[0]] ? [] : rows.filter(function (b) { return a !== b && han[a[0]] === han[b[0]] && Math.abs(Math.hypot(a[1] - b[1], a[2] - b[2]) - 80) <= 3; });
      return side.length && side.every(function (b) { return off[b[0]]; });
    }).map(function (a) { return a[0]; });
    return { thin: Object.keys(on).map(function (h) { return [+h, n[h] - on[h]]; }).filter(function (x) { return x[1] <= 2 && n[x[0]] > 2; }), lone: lone };
  }
  /* 中身も版に入れる。同じ回を直して決め直した時も、届け直すため */
  function version(r) { var h = 0, t = r.rows.map(line).join(";"); for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return r.at + "|" + (h >>> 0).toString(36); }
  function grid(s, w) { var n = s ? s.getLastRow() : 0; return n < 1 ? [] : s.getRange(1, 1, n, w).getDisplayValues(); }
  function twice(rows) {
    var no = {}, at = {}, bad = "";
    rows.forEach(function (r) { var p = r[1] + "," + r[2]; if (no[r[0]]) bad = r[0] + "番の席が2つあります"; else if (at[p]) bad = at[p] + "番と" + r[0] + "番が、同じ場所にいます"; no[r[0]] = 1; at[p] = r[0]; });
    return bad;
  }

  function hash(t) { var h = 0; for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function fy(at) { var m = /^(\d{4})\D(\d{1,2})/.exec(at); return m ? +m[1] - (+m[2] < 4 ? 1 : 0) : 0; }
  /* 席替えの全部の回を写す。取り消した回は消える。席替えのファイルは年度ごとに替わるので、ここに回の無い年度の分と、手で入れた席には触らない。
     1人が2つの席にいるなどの、壊れた回はとばす */
  function keep(book, to, all) {
    var s = book.getSheetByName(to.tab), w = to.head.length, v = grid(s, w), years = {}, ok = all.filter(function (r) { return !twice(r.rows); });
    if (v.length && line(v[0].map(str)) !== line(to.head)) throw new Error("「" + to.tab + "」シートの形が違います");
    all.forEach(function (r) { years[fy(r.at)] = 1; });
    var old = v.slice(1).map(function (r) { return r.map(str); }).filter(function (r) { return r[0] && (r[4] === "手" || !years[fy(r[0])]); });
    var rows = old.concat([].concat.apply([], ok.map(function (r) { return r.rows.map(function (x) { return [r.at].concat(x.map(String), "席替え"); }); })));
    rows.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]; });
    if (v.slice(1).map(function (r) { return line(r.map(str)); }).join("|") === rows.map(line).join("|")) return;
    write(book, to, rows, v.length, "@");
  }
  /* 1つのアプリへ届ける。was＝前に届けた時の控え。open＝相手のシートを開く関数（もう届いている時は、開かずに返す）。返すのは { st:done・none・fail, why, mark:新しい控え, did } */
  function give(to, sheet, open, all, was) {
    var now = all[all.length - 1], v = version(now), mark = { v: v, s: sheet }, known = was && was.s === sheet, h = hash(all.map(version).join());
    mark.h = h; if (known && was.v === v && was.kept) mark.kept = 1;
    if (known && was.v === v && was.h === h) return mark.kept ? { st: "none", why: KEPT, mark: mark } : { st: "done", mark: mark };
    var book; try { book = open(); } catch (e) { return { st: "fail", why: hubWhy_(e, "編集する") }; }
    to.must.forEach(function (n) { if (!book.getSheetByName(n)) throw new Error("「" + n + "」シートがありません。ちがうスプレッドシートかもしれません"); });
    var bad = twice(now.rows); if (bad) return { st: "fail", why: "席替えの記録で、" + bad };
    var nos = HubRead.nos(grid(book.getSheetByName("名簿"), 5)), lost = now.rows.filter(function (r) { return !nos[r[0]]; }).map(function (r) { return r[0] + "番"; });
    if (lost.length && !(known && was.v === v)) /* 届けた後に転出した児童の分では止めない */ return { st: "fail", why: to.name + "の名簿にいない番号の席があります：" + lost.slice(0, 5).join("・") + (lost.length > 5 ? " ほか" : "") + "。名簿か席替えを直すと届きます" };
    var s = book.getSheetByName(to.tab), v0 = grid(s, to.head.length);
    if (v0.length && line(v0[0].map(str)) !== line(to.head)) return { st: "fail", why: to.name + "の「" + to.tab + "」シートの形が違います" };
    /* ちがう学級のシートに書かないよう、名簿と形を確かめた後に写す */
    if (!known || was.h !== h) keep(book, to.log, all);
    if (known && was.v === v) return mark.kept ? { st: "none", why: KEPT, mark: mark } : { st: "done", mark: mark }; /* いまの席は同じで、前の回だけが変わった */
    var have = v0.slice(1).filter(function (r) { return str(r[0]); }).map(function (r) { return r.map(Number); });
    function same(r) { if (have.length !== r.rows.length) return false; var m = {}; r.rows.forEach(function (x) { m[line(x)] = 1; }); return have.every(function (x) { return m[line(x)]; }); }
    if (same(now)) return { st: "done", mark: mark };
    /* はじめてつなぐ時、席替えのどの回とも違う席がもう入っていれば、先生が手で貼った物。次の席替えまで残す */
    if (!known && have.length && !all.some(same)) { mark.kept = 1; return { st: "none", why: KEPT, mark: mark }; }
    write(book, to, now.rows, v0.length); SpreadsheetApp.flush();
    return { st: "done", mark: mark, did: 1 };
  }
  var KEPT = "手で貼った席が入っているので、残しています。次に席替えをすると、そこから自動で届きます";
  /* 席を書くのは、ここだけ。新しい席を上から置いてから、余った行だけを空ける（席が空になる時間を作らない） */
  function write(book, to, rows, was, form) {
    var s = book.getSheetByName(to.tab) || book.insertSheet(to.tab), w = to.head.length, all = [to.head].concat(rows), more = all.length - s.getMaxRows();
    if (more > 0) s.insertRowsAfter(s.getMaxRows(), more);
    var at = s.getRange(1, 1, all.length, w); if (form) at.setNumberFormat(form); /* 日時を、文字のまま置く */
    at.setValues(all);
    if (was > all.length) s.getRange(all.length + 1, 1, was - all.length, w).clearContent();
  }
  return { rounds: rounds, thin: thin, version: version, hash: hash, give: give, KEPT: KEPT };
})();

function hubSeat_(all) { try { var s = JSON.parse(all.seat || "null"); return s && Array.isArray(s.rows) ? s : null; } catch (e) { return null; } }

/* 図に要る分だけ：いつの席か・何人分か・アプリごとの届き方 */
function hubSeatMeta_(all) {
  var s = hubSeat_(all); if (!s) return null;
  var to = {}; Object.keys(s.sent || {}).forEach(function (id) { var x = s.sent[id]; to[id] = x.v === s.v && !x.kept ? { st: "done" } : { st: "none" }; });
  return { at: s.at, n: s.rows.length, to: to };
}

/* 一番新しい席を読み、変わっていれば届ける。ふだんは apiStatus が人間関係分析の様子と一緒に呼ぶ（books＝もう開いた冊） */
function apiSeatSync() { return hubSeatSync_({}); }
function hubSeatSync_(books) {
  var props = PropertiesService.getUserProperties(), all0 = props.getProperties(), was0 = hubSeat_(all0), apps0 = {}, from;
  hubGive_(all0).forEach(function (a) { apps0[a.id] = a.sheet; });
  function every(was, st, why) { var to = {}; Object.keys(HUB_SEAT_TO).forEach(function (id) { to[id] = { st: st, why: why }; }); return { at: was ? was.at : "", n: was ? was.rows.length : 0, to: to }; }
  if (!apps0.soc) return every(was0, "none", "人間関係分析（席替え）の、記録のスプレッドシートのURLが未登録です");
  try {
    var sheet = (books && books[apps0.soc]) || hubBook_(apps0.soc), late = HubRoster.late("soc", { getName: sheet.title }, hubYear_(new Date()).fy);
    if (late) return every(was0, "none", late);
    if (!sheet("名簿")) throw new Error("人間関係分析の「名簿」シートがありません。ちがうスプレッドシートかもしれません");
    from = HubSeat.rounds((sheet("席", 6) || []).slice(1));
  } catch (e) { return every(was0, "fail", /^人間関係分析の/.test(e.message) ? e.message : "人間関係分析（席替え）の" + hubWhy_(e, "見る")); }
  if (!from.length) return every(was0, "none", "席替えで、まだ席を決めていません"); /* 記録を全部消した時も、届けた席は消さない */
  var now = from[from.length - 1], v = HubSeat.version(now), h = HubSeat.hash(from.map(HubSeat.version).join());
  /* もう同じ席を届け終えている時は、ロックも書き込みも要らない（開くたびの99%はここで終わる） */
  if (was0 && was0.v === v && was0.at === now.at && JSON.stringify(was0.han || null) === JSON.stringify(now.han || null)) {
    var to0 = {}, done = true;
    Object.keys(HUB_SEAT_TO).forEach(function (id) {
      if (!apps0[id]) { to0[id] = { st: "none", why: HUB_SEAT_TO[id].name + "の、記録のスプレッドシートのURLが未登録です" }; return; }
      var x = was0.sent && was0.sent[id];
      if (x && x.s === apps0[id] && x.v === v && x.h === h) to0[id] = x.kept ? { st: "none", why: HubSeat.KEPT } : { st: "done", why: "" };
      else done = false;
    });
    if (done) return { at: was0.at, n: was0.rows.length, to: to0 };
  }
  var lock = LockService.getUserLock();
  if (!lock.tryLock(3000)) return hubSeatMeta_(props.getProperties()); /* ほかのタブが届けている最中 */
  try {
    var all = props.getProperties(), was = hubSeat_(all), apps = {}, to = {};
    hubGive_(all).forEach(function (a) { apps[a.id] = a.sheet; });
    var next = { v: v, at: now.at, rows: now.rows, han: now.han, sent: was && was.sent || {} };
    Object.keys(HUB_SEAT_TO).forEach(function (id) {
      if (!apps[id]) { to[id] = { st: "none", why: HUB_SEAT_TO[id].name + "の、記録のスプレッドシートのURLが未登録です" }; return; }
      var r; try { r = HubSeat.give(HUB_SEAT_TO[id], apps[id], function () { return SpreadsheetApp.openById(apps[id]); }, from, next.sent[id]); } catch (e) { r = { st: "fail", why: String(e && e.message || e).slice(0, 200) }; }
      if (r.mark) next.sent[id] = r.mark;
      to[id] = { st: r.st, why: r.why || "" }; if (r.did) to[id].did = 1;
    });
    var text = JSON.stringify(next); if (text !== all.seat) props.setProperty("seat", text);
    return { at: next.at, n: next.rows.length, to: to };
  } finally { lock.releaseLock(); }
}
