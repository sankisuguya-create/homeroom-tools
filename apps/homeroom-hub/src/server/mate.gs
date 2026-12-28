/* グループ分けの材料。読むだけで、どこにも書かず、覚えない。
   apiMates  … 離す2人・なるべく避ける2人・近づける2人を、番号の組と重みだけにして返す。わけ（犬猿・相互・孤立など）は画面へ渡さない
   apiSkills … 学習BASEの、直近4週の正答から、児童ごとの「高い・低い」と、つまずいている技能を返す。正答の数そのものは渡さない
   決まりは apps/group-maker/docs/design.md「目的を選ぶ」 */
var HubMate = (function () {
  function str(v) { return String(v == null ? "" : v).trim(); }
  function int(v) { var n = parseInt(v, 10); return n > 0 ? n : 0; }
  function key(a, b) { return a < b ? a + "|" + b : b + "|" + a; }
  function body(v) { return (v || []).slice(1); }
  /* 氏名の照合の印。sociometry/src/Seats.html の nameKey と同じ（番号が別の児童に替わった後に、前の児童の「離す」を当てないため） */
  function nameKey(t) { var h = 0x811C9DC5, s = String(t == null ? "" : t).normalize("NFKC").replace(/[\s\u3000]+/g, ""); for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0; return "k" + h.toString(36); }

  /* { far:[[a,b]] 同じ組にしない, soft:[[a,b,重み]] なるべく避ける, near:[[a,b]] aの近くにbのだれか1人, n:{ far, seat:席替えの回数, ask:調査があるか } } */
  function mates(sheet) {
    var far = {}, soft = {}, near = [], out = { far: [], soft: [], near: near, n: { far: 0, seat: 0, ask: false } };
    /* 離す：いちばん新しい学期の観察（犬猿・べったり）と、CSS から取り込んだ「離す」。席替えの「離す」と同じ物 */
    var terms = body(sheet("設定")).map(function (r) { return str(r[0]); }).filter(Boolean), obs = body(sheet("観察")).filter(function (r) { return (str(r[3]) === "犬猿" || str(r[3]) === "べったり") && int(r[1]) && int(r[2]) && int(r[1]) !== int(r[2]); });
    var last = terms.filter(function (t) { return obs.some(function (r) { return str(r[0]) === t; }); }).pop(), name = {};
    obs.forEach(function (r) { if (str(r[0]) === last) far[key(int(r[1]), int(r[2]))] = [int(r[1]), int(r[2])]; });
    body(sheet("名簿")).forEach(function (r) { if (int(r[0])) name[int(r[0])] = str(r[1]); });
    body(sheet("席の取り込み")).forEach(function (r) { var a = int(r[0]); if (a && name[a] && str(r[1]) === nameKey(name[a])) str(r[7]).split(/[^0-9]+/).map(Number).forEach(function (b) { if (b > 0 && b !== a) far[key(a, b)] = [a, b]; }); });
    out.far = Object.keys(far).map(function (k) { return far[k]; }); out.n.far = out.far.length;
    function add(a, b, w) { var k = key(a, b); if (!far[k]) soft[k] = [Math.min(a, b), Math.max(a, b), (soft[k] ? soft[k][2] : 0) + w]; }
    /* 席替えで同じ班だった2人：新しい回ほど重い（席替えの「初めての組」と同じ式）。新しい方から10回 */
    var by = {}; body(sheet("席")).forEach(function (r) { var n = int(r[2]); if (str(r[0]) && n && /^\d+$/.test(str(r[3]))) (by[str(r[0])] = by[str(r[0])] || []).push([n, str(r[3])]); });
    var rounds = Object.keys(by).sort().reverse().slice(0, 10); out.n.seat = rounds.length;
    rounds.forEach(function (at, i) { var c = by[at]; for (var x = 0; x < c.length; x++) for (var y = x + 1; y < c.length; y++) if (c[x][1] === c[y][1] && c[x][0] !== c[y][0]) add(c[x][0], c[y][0], 0.5 + 0.5 * Math.pow(0.5, i)); });
    /* 選び合っている2人は、もう話せる相手なので「初めての相手」では少し避ける。選び合う相手のいない児童には、挙げた相手のだれか1人を近くに */
    var ans = {}, edge = {}; body(sheet("指名", 3)).forEach(function (r) { var t = str(r[0]), a = int(r[1]), b = int(r[2]); if (!t || !a) return; (ans[t] = ans[t] || {})[a] = 1; if (b && b !== a) ((edge[t] = edge[t] || {})[a] = edge[t][a] || {})[b] = 1; });
    var t = terms.filter(function (x) { return ans[x]; }).pop(), e = edge[t] || {}; out.n.ask = !!t;
    Object.keys(e).forEach(function (a) {
      var to = Object.keys(e[a]), both = to.filter(function (b) { return e[b] && e[b][a]; });
      both.forEach(function (b) { if (+a < +b) add(+a, +b, 0.7); });
      if (!both.length) to.forEach(function (b) { if (!far[key(+a, +b)]) near.push([+a, +b]); });
    });
    out.soft = Object.keys(soft).map(function (k) { var p = soft[k]; return [p[0], p[1], Math.round(p[2] * 100) / 100]; });
    return out;
  }

  /* rows＝[番号, アプリ, 技能, 問題数, 正答数]。labs＝{ アプリ: { t:名前, s:{ 技能: 名前 } } }
     → [{ id, t, lv:{ 番号: -2〜2 }, weak:{ 番号: [技能の名前] } }]。アプリ全体と、学級の6割以上がしている技能（多い順に10）
     高い・低いは、同じ技能をした学級の平均との差で決める（難しい問題に進んだ児童が、低く出ないように） */
  function levels(rows, labs, size) {
    var by = {}, out = [];
    rows.forEach(function (r) { var k = r[1] + "\t" + r[2], s = by[k] = by[k] || { app: r[1], skill: r[2], k: {}, n: 0 }, x = s.k[r[0]] = s.k[r[0]] || [0, 0]; x[0] += r[3]; x[1] += r[4]; s.n += r[3]; });
    var all = Object.keys(by).map(function (k) {
      var s = by[k], ks = Object.keys(s.k).filter(function (n) { return s.k[n][0] > 0; }); s.kids = ks.length; s.mean = ks.reduce(function (t, n) { return t + s.k[n][1] / s.k[n][0]; }, 0) / (ks.length || 1);
      s.t = ((labs[s.app] || {}).s || {})[s.skill] || s.skill; return s;
    });
    function one(id, t, list) {
      var sum = {}, w = {}, weak = {}, lv = {}, z = [], use = list.filter(function (s) { return s.kids >= 5; });
      use.forEach(function (s) { Object.keys(s.k).forEach(function (n) { var c = Math.min(30, s.k[n][0]), d = (s.k[n][1] + 4 * s.mean) / (s.k[n][0] + 4) - s.mean; if (!c) return; sum[n] = (sum[n] || 0) + c * d; w[n] = (w[n] || 0) + c; }); });
      list.forEach(function (s) { Object.keys(s.k).forEach(function (n) { var x = s.k[n], a = x[1] / x[0]; if (x[0] >= 5 && a < 0.8 && (s.kids < 5 || a < s.mean)) (weak[n] = weak[n] || []).push([a, s.t]); }); });
      Object.keys(weak).forEach(function (n) { weak[n] = weak[n].sort(function (a, b) { return a[0] - b[0]; }).slice(0, 4).map(function (x) { return x[1]; }); });
      Object.keys(w).forEach(function (n) { if (w[n] >= 5) { lv[n] = sum[n] / w[n]; z.push(lv[n]); } }); if (z.length < 5) return;
      var m = z.reduce(function (a, b) { return a + b; }, 0) / z.length, sd = Math.sqrt(z.reduce(function (a, b) { return a + (b - m) * (b - m); }, 0) / z.length);
      Object.keys(lv).forEach(function (n) { lv[n] = sd < 0.005 ? 0 : Math.round(Math.max(-2, Math.min(2, (lv[n] - m) / sd)) * 10) / 10; });
      out.push({ id: id, t: t, lv: lv, weak: weak });
    }
    var apps = {}; all.forEach(function (s) { (apps[s.app] = apps[s.app] || []).push(s); });
    Object.keys(apps).sort(function (a, b) { var n = function (k) { return apps[k].reduce(function (t, s) { return t + s.n; }, 0); }; return n(b) - n(a); }).forEach(function (a) { one(a, (labs[a] || {}).t || a, apps[a]); });
    all.filter(function (s) { return s.kids >= Math.max(5, size * 0.6) && apps[s.app].length > 1; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 10).forEach(function (s) { one(s.app + "/" + s.skill, s.t, [s]); });
    return out;
  }
  /* 集計のシートから、自分の学級の直近4週を取り出す。行は週の古い順（Facts.gs の toRows）なので、週の列だけを全部読み、要る所から後ろだけを読む */
  function recent(s, grade, cls) {
    var n = s.getLastRow(), head = s.getRange(1, 1, 1, s.getLastColumn()).getDisplayValues()[0].map(str), at = {};
    ["week", "grade", "cls", "no", "app", "skill", "n", "ok"].forEach(function (k) { at[k] = head.indexOf(k); if (at[k] < 0) throw new Error("学習BASEの集計の形が変わっています（" + k + " の列がありません）"); });
    if (n < 2) return [];
    var wk = s.getRange(2, at.week + 1, n - 1, 1).getDisplayValues().map(function (r) { return HubDay.day(r[0]); }), last = wk.reduce(function (a, b) { return a > b ? a : b; }, ""); if (!last) return [];
    var from = HubDay.add(last, -21), i = 0; while (wk[i] < from) i++;
    return s.getRange(2 + i, 1, n - 1 - i, head.length).getDisplayValues().filter(function (r, j) { return wk[i + j] >= from && int(r[at.grade]) === +grade && int(str(r[at.cls]).normalize("NFKC")) === +cls && int(r[at.no]); })
      .map(function (r) { return [int(r[at.no]), str(r[at.app]), str(r[at.skill]), Number(r[at.n]) || 0, Number(r[at.ok]) || 0]; });
  }
  function labels(rows) {
    var o = {}; body(rows).forEach(function (r) { try { var c = JSON.parse(r[4]), s = {}; (c.skills || []).forEach(function (x) { s[x.key] = str(x.label).slice(0, 24); }); o[str(r[0])] = { t: str(c.title || r[2]).slice(0, 24), s: s }; } catch (e) { /* 目録が読めなければ、記号のまま出す */ } });
    return o;
  }
  return { mates: mates, levels: levels, recent: recent, labels: labels };
})();

/* 読めない時も、わけ（why）を付けて返す。グループ分けは、使える目的だけで続けられる */
function apiMates() {
  var id = (hubGive_(PropertiesService.getUserProperties().getProperties()).filter(function (a) { return a.id === "soc"; })[0] || {}).sheet;
  if (!id) return { why: "人間関係分析のスプレッドシートのURLが未登録です" };
  try {
    var book = SpreadsheetApp.openById(id), late = HubRoster.late("soc", book, hubYear_(new Date()).fy); if (late) return { why: late };
    if (!book.getSheetByName("名簿")) return { why: "人間関係分析の「名簿」シートがありません" };
  } catch (e) { return { why: "人間関係分析の" + hubWhy_(e, "見る") }; }
  return HubMate.mates(hubBook_(id));
}
function apiSkills() {
  var all = PropertiesService.getUserProperties().getProperties(), r = hubRoster_(all), y = hubYear_(new Date()), id = (hubGive_(all).filter(function (a) { return a.id === "base"; })[0] || {}).sheet, book, s;
  if (!id) return { why: "学習BASEのスプレッドシートのURLが未登録です" };
  if (!r || r.fy !== y.fy || !r.grade || !r.cls) return { why: "校務盤に、今年度の名簿がありません" };
  try { book = SpreadsheetApp.openById(id); } catch (e) { return { why: "学習BASEの" + hubWhy_(e, "見る") }; }
  s = book.getSheetByName("facts_" + y.fy); if (!s) return { why: "学習BASEに、今年度の集計がまだありません" };
  try {
    var c = book.getSheetByName("catalog"), rows = HubMate.recent(s, r.grade, r.cls), list = HubMate.levels(rows, HubMate.labels(c && c.getLastRow() ? c.getRange(1, 1, c.getLastRow(), 5).getValues() : []), hubLive_(r, 1).length);
    return list.length ? { list: list } : { why: "学習BASEに、この学級の記録がまだ足りません（5人から）" };
  } catch (e) { return { why: String(e && e.message || e).slice(0, 160) }; }
}
