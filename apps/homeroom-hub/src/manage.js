/* アプリの管理：URLの登録・しまう・ほかのアプリにまとめる・足す・消す */
var KINDS = [["send", "提出・連絡"], ["tie", "人間関係・座席"], ["learn", "学習・評価"], ["tool", "道具（右の列）"]], editing = null, draft = null, readable = 0;

function manage(v, id) {
  if (v) { roster(false); table(false); todo(""); }
  if (!v) { $("apps").hidden = true; $("reg").setAttribute("aria-expanded", "false"); editing = draft = null; return; }
  $("apps").hidden = false; $("reg").setAttribute("aria-expanded", "true");
  editing = id || null; draft = id ? copy(id) : null; list();
  var f = editing && $("rows").querySelector("form"); if (f) { f.scrollIntoView({ block: "center" }); var i = f.querySelector("input"); if (i) i.focus({ preventScroll: true }); } else $("appsx").focus({ preventScroll: true });
}
function copy(id) { return JSON.parse(JSON.stringify(BOOT.apps[id] || {})); }
function every() { /* 台帳のアプリと、先生が足したアプリ */
  var a = HUB_CATALOG.apps.filter(function (x) { return !x.gone && x.kind !== "paste"; }), has = {};
  HUB_CATALOG.apps.forEach(function (x) { has[x.id] = 1; });
  return a.concat(Object.keys(BOOT.apps).filter(function (i) { return !has[i] && BOOT.apps[i].name; }).sort().map(function (i) { return { id: i, name: BOOT.apps[i].name, kind: BOOT.apps[i].kind, custom: 1 }; }));
}
function called(id) { var a = every().filter(function (x) { return x.id === id; })[0]; return a ? a.name : ""; }
function stateOf(a) {
  var s = BOOT.apps[a.id] || {};
  return s.st === "rest" ? "しまってある" : s.st === "into" ? called(s.into) + "にまとめた" : a.kind === "out" ? "手で貼る" : NODES[a.id] && NODES[a.id].url ? (NODES[a.id].inner ? "" : "") : "未接続";
}
function busy(el, t) { el.textContent = t; el.insertAdjacentHTML("beforeend", '<span class="ldots" aria-hidden="true"></span>'); } /* 待ちの表示 */
function opt(v, t, now) { return '<option value="' + esc(v) + '"' + (v === now ? " selected" : "") + ">" + esc(t) + "</option>"; }
function seg(key, now, all) { return '<div class="seg">' + all.map(function (x) { return '<button type="button" data-' + key + '="' + x[0] + '" aria-pressed="' + (x[0] === now) + '">' + x[1] + "</button>"; }).join("") + "</div>"; }

function list() {
  var rows = every(); if (editing === "new") rows = rows.concat([{ id: "new", name: "新しいアプリ", custom: 1 }]);
  $("rows").innerHTML = rows.map(function (a) {
    var on = editing === a.id;
    return '<li><button class="rw" data-row="' + a.id + '" aria-expanded="' + on + '">' + (REAL[a.id] ? '<img alt="" src="' + REAL[a.id] + '">' : '<span class="ch">' + esc(a.name.charAt(0)) + "</span>") + "<b>" + esc(a.name) + "</b><span>" + (a.id === "new" ? "" : esc(stateOf(a))) + "</span></button>" + (on ? form(a) : "") + "</li>";
  }).join("");
}
function form(a) {
  var d = draft, st = d.st || "", others = every().filter(function (x) { return x.id !== a.id && x.kind !== "out"; }), h = '<form autocomplete="off">';
  if (a.custom) h += '<label>名前<input name="name" maxlength="20" value="' + esc(d.name) + '"></label><label>種類<select name="kind">' + KINDS.map(function (k) { return opt(k[0], k[1], d.kind || "tool"); }).join("") + "</select></label>";
  if (!st && a.kind !== "out") {
    h += '<label>アプリのURL<input name="url" inputmode="url" value="' + esc(d.url) + '" placeholder="' + (a.same ? esc(called(a.same)) + "と同じなら、空のまま" : "https://") + '"></label>';
    if (a.page) h += '<p class="sub">校務盤に入っているので、URLは空のままで使えます。ほかの場所に置いた物を使う時だけ貼ってください</p>';
    if ((a.read || a.give || a.custom) && !a.same) h += '<label>記録のスプレッドシートのURL（貼ると、' + (a.give ? "校務盤の名簿を配れます" + (a.read ? "。いまの様子も図に出ます" : "") : "いまの様子が図に出ます") + '。無ければ空のまま）<input name="sheet" value="' + esc(d.sheet ? (/^https/.test(d.sheet) ? d.sheet : "https://docs.google.com/spreadsheets/d/" + d.sheet + "/edit") : "") + '"></label><p class="fld"><button type="button" data-probe="' + esc(a.read || (a.give ? "quiet" : "")) + '">読めるか確かめる</button><span id="probe" role="status"></span></p>';
  }
  if (a.custom && !st) h += '<fieldset><legend>つながり（手で写す物）</legend>' + (d.links || []).map(function (l, i) {
    return '<p class="fld lk"><select name="to' + i + '" aria-label="相手">' + every().filter(function (x) { return x.id !== a.id; }).map(function (x) { return opt(x.id, x.name, l.to); }).join("") + '</select><select name="dir' + i + '" aria-label="向き">' + opt("from", "から受け取る", l.dir) + opt("to", "へ送る", l.dir) + '</select><input name="what' + i + '" maxlength="20" placeholder="渡す物（名簿など）" aria-label="渡す物" value="' + esc(l.what) + '"><button type="button" data-cut="' + i + '" aria-label="このつながりを外す">✕</button></p>';
  }).join("") + ((d.links || []).length < 6 ? '<button type="button" data-tie>つながりを足す</button>' : "") + "</fieldset>";
  if (a.id !== "new") h += '<div class="fld"><span>図の中で</span>' + seg("st", st, [["", "使う"], ["rest", "しまう"], ["into", "まとめる"]]) + "</div>" + (st === "into" ? '<label>まとめる先<select name="into">' + opt("", "選ぶ", d.into || "") + others.map(function (x) { return opt(x.id, x.name, d.into); }).join("") + '</select></label><p class="sub">つながりの線は、まとめた先へ付け替わります。もとのアプリの記録は消えません</p>' : st === "rest" ? '<p class="sub">図から消えます。URLは覚えたままなので、いつでも戻せます</p>' : "");
  return h + '<p class="fld"><button class="main" type="submit">保存</button><button type="button" data-row="' + a.id + '">やめる</button>' + (a.custom && a.id !== "new" ? '<button type="button" data-del="' + a.id + '">一覧から消す</button>' : "") + '<span id="err" role="alert"></span></p></form>';
}
function grab() { /* 入力中の文字を draft に写す */
  var f = $("rows").querySelector("form"); if (!f) return;
  ["name", "kind", "url", "sheet", "into"].forEach(function (k) { if (f.elements[k]) draft[k] = f.elements[k].value.trim(); });
  (draft.links || []).forEach(function (l, i) { if (f.elements["to" + i]) { l.to = f.elements["to" + i].value; l.dir = f.elements["dir" + i].value; l.what = f.elements["what" + i].value.trim(); } });
}
function took(boot, say) { BOOT = boot; STATUS = {}; rebuild(); fly(true); refresh(true); toast(say); }

function save() {
  grab();
  var id = editing === "new" ? "x" + Date.now().toString(36) : editing, map = {}, was = BOOT.apps[id] || {};
  if (/^x/.test(id)) { /* 置き場は足した時に決めて覚える。種類を道具に（道具から）変えた時だけ決め直す。床に置く道具は、置き場を持たない */
    draft.kind = draft.kind || "tool"; if (was.kind && (was.kind === "tool") !== (draft.kind === "tool")) delete draft.at;
    delete draft.cell; if (!draft.at && draft.name) { var all = JSON.parse(JSON.stringify(BOOT.apps)); all[id] = draft; var m = HubModel.build(HUB_CATALOG, all, BOOT.board); HubLayout.arrange(m, BOOT.board); if (m.nodes[id] && m.nodes[id].cell) draft.at = m.nodes[id].cell; }
  }
  map[id] = draft; busy($("err"), "保存しています");
  call("apiSaveApps", [map], function (b) { editing = draft = null; took(b, "保存しました"); list(); }, function (t) { if ($("err")) $("err").textContent = t; });
}
/* 控え：いま動いている版を1つの文にして、コピーする。サーバーから届く頃には「押した直後」ではなくなり、コピーを断られることがあるので、その時は、もう一度押してもらう */
var PACK = null;
function pack() {
  var t = $("packt"), day = function (s) { return s ? new Date(s).toLocaleDateString("ja-JP", { month: "long", day: "numeric" }) + "の版" : "いまの版"; };
  if (!PACK) { $("packgo").disabled = true; busy($("packsay"), "作っています"); return call("apiPack", [], function (r) { PACK = r; $("packgo").disabled = false; pack(); }, function (e) { $("packgo").disabled = false; $("packsay").textContent = e; }); }
  t.hidden = false; t.value = PACK.text; t.select(); var ok = false; try { ok = document.execCommand("copy"); } catch (x) { ok = false; }
  $("packsay").textContent = ok ? "コピーしました（" + day(PACK.day) + "・" + Math.round(PACK.text.length / 10000) + "万字）" : "できました。もう一度「控えをコピーする」を押してください";
}
/* 「名前 URL」「名前 URL シートのURL」「名前 しまう」の行をまとめて読む。同じアプリの行が分かれていても、合わせる。読めない行は入れずに知らせる。
   URL を書いたアプリは使う物なので、しまってあれば盤に戻す */
function bulk() {
  var map = {}, lost = [], norm = function (s) { return s.normalize("NFKC").replace(/\s/g, "").toLowerCase(); }, all = every();
  var find = function (id) { return all.filter(function (x) { return x.id === id; })[0]; }, of = function (id) { return map[id] || (map[id] = copy(id)); };
  $("paste").value.split(/\r?\n/).forEach(function (l) {
    l = l.trim(); if (!l) return;
    var urls = l.match(/https:\/\/\S+/g) || [], off = !urls.length && /^(.+?)[\s:：,、]+しまう$/.exec(l), name = off ? off[1] : l.split("https://")[0].replace(/[\s:：,、]+$/, "");
    var a = (urls.length || off) && all.filter(function (x) { return norm(x.name) === norm(name) && x.kind !== "out"; })[0];
    if (!a) { lost.push(name.slice(0, 12) || "名前なし"); return; }
    if (off) { of(a.id).st = "rest"; return; }
    /* アプリのURLを先に入れる（足したアプリは、アプリのURLがある時だけ、スプレッドシートを記録のシートとみなす） */
    var book = function (u) { return /^https:\/\/docs\.google\.com\/(a\/[^/]+\/)?spreadsheets\//.test(u); };
    urls.sort(function (x, y) { return book(x) - book(y); }).forEach(function (u) {
      var to = a.same ? find(a.same) : a, had = (map[to.id] || copy(to.id)).url, sheet = book(u) && (to.read || to.give || (to.custom && had && !book(had)));
      var d = of(sheet ? to.id : a.id); d[sheet ? "sheet" : "url"] = u;
      if (d.st === "rest") delete d.st;
    });
  });
  var ids = Object.keys(map), rest = ids.filter(function (i) { return map[i].st === "rest"; }).length, n = ids.length - rest, tail = lost.length ? "　読めなかった行：" + lost.join("・") : "";
  if (!ids.length) { $("bulk").textContent = "「宿題チェック　https://…」のように、1行に1つずつ貼ってください" + tail; return; }
  var say = [n ? n + "件を登録しました" : "", rest ? rest + "件をしまいました" : ""].filter(Boolean).join("。");
  busy($("bulk"), "保存しています");
  call("apiSaveApps", [map], function (b) { editing = draft = null; took(b, say); $("paste").value = ""; $("bulk").textContent = say + tail; list(); }, function (t) { $("bulk").textContent = t; });
}
/* ほかの先生に渡す文。記録のシートの URL は入れない。しまったアプリは「しまう」と書く */
function share() {
  var mine = [];
  $("paste").value = every().map(function (a) {
    var s = BOOT.apps[a.id] || {}; if (s.st === "rest") return a.custom ? "" : a.name + "　しまう";
    if (s.url && a.solo) mine.push(a.name); return s.url ? a.name + "　" + s.url : "";
  }).filter(Boolean).join("\n");
  $("paste").select(); var ok = false; try { ok = document.execCommand("copy"); } catch (x) { ok = false; }
  $("bulk").textContent = !$("paste").value ? "登録したURLが、まだありません" : (ok ? "コピーしました。" : "上の文字をコピーしてください。") + "記録のシートのURLは入っていません" + (mine.length ? "。" + mine.join("と") + "は自分の学級の物です。渡す前に、相手の学級のURLに替えるか、消してください" : "");
}
$("rows").addEventListener("submit", function (e) { e.preventDefault(); save(); });
$("rows").addEventListener("change", function (e) { if (e.target.name === "into") grab(); });
$("apps").addEventListener("click", function (e) {
  var b = e.target.closest("button"); if (!b) return; var d = b.dataset;
  if (b.id === "appsx") { manage(false); $("cfg").focus(); }
  else if (b.id === "add") { editing = "new"; draft = { kind: "send", links: [] }; list(); $("rows").querySelector("form").scrollIntoView({ block: "center" }); $("rows").querySelector("input").focus({ preventScroll: true }); }
  else if (b.id === "bulkgo") bulk();
  else if (b.id === "packgo") pack();
  else if (b.id === "share") share();
  else if (d.row !== undefined) { var same = editing === d.row; editing = same ? null : d.row; draft = editing ? copy(d.row) : null; list(); var r = $("rows").querySelector('[data-row="' + d.row + '"]'); if (r) r.focus({ preventScroll: true }); }
  else if (d.st !== undefined) { grab(); draft.st = d.st; list(); }
  else if (d.tie !== undefined) { grab(); (draft.links = draft.links || []).push({ to: "css", dir: "from", what: "" }); list(); }
  else if (d.cut !== undefined) { grab(); draft.links.splice(+d.cut, 1); list(); }
  else if (d.probe !== undefined) {
    grab(); var m = /\/d\/([\w-]{20,})/.exec(draft.sheet || ""); if (!m) { $("probe").textContent = "シートのURLを貼ってください"; return; }
    busy($("probe"), "読んでいます"); var my = ++readable;
    call("apiStatus", [[{ id: "t", read: d.probe, sheet: m[1] }]], function (r) { var s = r.apps.t; if (my === readable && $("probe")) $("probe").textContent = s.err ? s.err : "読めました" + (s.left ? "（" + (s.rest || "残り" + s.left + s.unit) + "）" : s.say ? "（" + s.say + "）" : ""); }, function (t) { if ($("probe")) $("probe").textContent = t; });
  }
  else if (d.del) {
    if (b.dataset.sure) { var map = {}; map[d.del] = null; call("apiSaveApps", [map], function (x) { editing = draft = null; took(x, "一覧から消しました"); list(); }, function (t) { $("err").textContent = t; }); }
    else { b.dataset.sure = 1; b.textContent = "もう一度押すと消えます"; }
  }
});
