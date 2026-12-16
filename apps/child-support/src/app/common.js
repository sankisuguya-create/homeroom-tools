// 画面の共通部品：状態、文字の無害化、印、トースト、浮く枠、保存状態の表示。
(function (g) {
  'use strict';
  var C = g.CONFIG;
  var App = {
    st: { screen: 'menu', grade: 0, grades: [], data: null },
    $: function (id) { return document.getElementById(id); },
    esc: function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); },
    screens: {}
  };

  // 配慮項目の印：頭文字＋色＋形。程度2以上は字の右上に「+」を（程度−1）個
  // データの出し入れ先。本番（gas）と試行（demo：ダミーデータ・保存しない）を画面から切り替える
  App.mode = g.Platforms.gas ? 'gas' : 'demo';
  App.pf = function () { return g.Platforms[App.mode]; };
  // 貼った版の印。試行中でも本番の画面の版を出す（見本だけのページでは「見本」）
  App.buildLabel = function () { var b = g.Platforms.gas && g.Platforms.gas.build; return b ? b + (App.mode === 'demo' ? '（試行中）' : '') : '見本（GAS に貼っていないページ）'; };

  // 程度の＋：縦横が同じ長さの十字を図で描く（字の＋はフォントによって縦長になる）。
  // 下に敷く白い十字は黒より両側と両端に1目盛りずつ大きく、縁取りの幅がどこでも同じになる
  var PLUS = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0V10M0 5H10" stroke="#fff" stroke-width="4.4"/><path d="M5 1.2V8.8M1.2 5H8.8" stroke="#1A1A1A" stroke-width="2"/></svg>';
  // 畳んだメニュー（「名簿の管理 ▾」「その他 ▾」）：まれに使う操作をまとめる。中の項目は元の id のまま（各画面の click がそのまま効く）
  App.ddMenu = function (id, label, items, title) {
    return '<span class="ddm"><button type="button" class="btn" data-dd="' + id + '" aria-haspopup="true" aria-expanded="false"' + (title ? ' title="' + title + '"' : '') + '>' + label + ' ▾</button><div class="ddpop" hidden>' + items + '</div></span>';
  };
  App.ddItem = function (id, label, title, off, attrs) { return '<button type="button" class="ddi" id="' + id + '"' + (title ? ' title="' + title + '"' : '') + (off ? ' disabled' : '') + (attrs || '') + '>' + label + '</button>'; };
  App.closeDd = function () { document.querySelectorAll('.ddpop:not([hidden])').forEach(function (el) { el.hidden = true; var b = el.previousElementSibling; if (b) b.setAttribute('aria-expanded', 'false'); }); };
  App.mark = function (at, lv, note) {
    lv = Math.min(lv, at.max || lv); // 以前の値（程度3）はアイコン＋で出す
    return '<span class="b ' + at.sh + '" style="--c:' + at.c + ';--t:' + at.t + '" data-a="' + at.k + '" data-lv="' + lv + '"' + (note ? ' data-t="' + App.esc(note) + '"' : '') + '><i></i><em>' + at.s + '</em>' +
      (lv > 1 ? '<u>' + PLUS + '</u>' : '') + '</span>';
  };
  // 名簿の名前：枠は空白込み8文字分。入らない名前だけ、左へ流して最初に戻すのを繰り返す
  App.nameBox = function (name, kana) { return '<span class="nmw">' + (kana ? '<small class="nmk">' + App.esc(kana) + '</small>' : '') + '<span class="nmt">' + App.esc(name) + '</span></span>'; }; // kana：名前の上に小さく
  App.fitNames = function (root) {
    var ts = root.querySelectorAll('.nmt'), over = [];
    for (var i = 0; i < ts.length; i++) { var d = ts[i].scrollWidth - ts[i].parentNode.clientWidth; if (d > 1) over.push([ts[i], d]); } // 測ってから書く（行ごとの再計算を避ける）
    over.forEach(function (x) { x[0].style.setProperty('--d', -x[1] + 'px'); x[0].style.setProperty('--dur', (3 + x[1] / 25).toFixed(1) + 's'); x[0].classList.add('run'); });
  };
  // 並び順の窓（第一〜第三優先）。クラス分けと名簿で共用。o: { title, keys:[{k,label}], def, cur, onOk(O) }
  App.orderDialog = function (o) {
    var O = o.cur.slice();
    App.openDlg({
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="並び順" style="max-width:780px"><h2>' + o.title + '</h2>' +
          ['第一優先', '第二優先', '第三優先'].map(function (lab, i) {
            return '<div class="ordrow"><b>' + lab + '</b><div class="lvs">' + o.keys.concat([{ k: '', label: 'なし' }]).map(function (q) {
              return '<button class="lv" data-ord="' + i + ':' + q.k + '" aria-pressed="' + (O[i] === q.k) + '">' + q.label + '</button>';
            }).join('') + '</div></div>';
          }).join('') +
          '<div class="note">同じ順位の児童は、よみの順に並べます。並び順はこの端末だけに覚えます（ほかの先生の画面は変わりません）。</div>' +
          '<div class="acts"><button class="btn" data-ordreset="1" style="margin-right:auto">初めに戻す</button><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn primary" data-act="ok">この順にする<kbd>Enter</kbd></button></div></div></div>';
      },
      click: function (t) {
        var x = t.closest('[data-ord]');
        if (x) { var p = x.dataset.ord.split(':'); O[+p[0]] = p[1]; App.refreshDlg(); return true; }
        if (t.closest('[data-ordreset]')) { O = o.def.slice(); App.refreshDlg(); return true; }
        return false;
      },
      onOk: function () { App.closeDlg(); o.onOk(O.slice()); }
    });
  };
  // クラス分けテストの点数・学力の順位から「賢い」を足す。学力は組の中の男女ごと（1組の男子、1組の女子…）に比べ、
  // それぞれの上位（割合は年度ごと）に付ける。手動の印（k7m）は残し、どちらかで賢い。
  // a.k7s＝点数・順位で付いた印（名簿で薄く出す）。学力しんどさとは連動しない
  // groupOf(id) は比べる組（例 '0:m'）。渡さなければ全体を1つとして比べる
  // 学力の段：組の男女ごとに、上から「刻み」（sc.top。例 10％）ずつ 1段・2段・3段…に分ける。1段＝「賢い」。
  // 2段から下は印を出さないが、クラス分けで組ごとの人数をそろえる（厳密な順位で分けると条件がきつすぎるので、段でそろえる）。
  // 1段は同点・同じ順位を境目まで全員入れる。2段から下は並びの位置で分ける
  App.tiers = function (sc, groupOf) {
    var out = {}; if (!sc) return out;
    var rank = sc.use === 'rank', map = rank ? sc.r || {} : sc.s || {}, step = sc.top || g.CONFIG.SCORE_DEF.top, groups = {};
    Object.keys(map).forEach(function (id) { var k = groupOf ? groupOf(id) : ''; if (k == null) return; (groups[k] = groups[k] || []).push(id); });
    Object.keys(groups).forEach(function (k) {
      var ids = groups[k], n = ids.length;
      ids.sort(function (x, y) { return rank ? map[x] - map[y] : map[y] - map[x]; });
      var n1 = Math.max(1, Math.round(n * step)), cut = map[ids[n1 - 1]];
      ids.forEach(function (id, i) {
        out[id] = (rank ? map[id] <= cut : map[id] >= cut) ? 1 : Math.max(2, Math.min(g.CONFIG.TIER_MAX, Math.floor(i / (n * step)) + 1));
      });
    });
    return out;
  };
  App.topIds = function (sc, groupOf) { var t = App.tiers(sc, groupOf), out = {}; Object.keys(t).forEach(function (id) { if (t[id] === 1) out[id] = 1; }); return out; };
  // 学力を比べる組：その年度の組と男女
  App.scoreGroup = function (d, y) {
    var at = {}; y.rows.forEach(function (r) { var s = d.kids[r.id]; at[r.id] = r.cls + ':' + (s && s.male ? 'm' : 'f'); });
    return function (id) { return at[id]; };
  };
  App.applyScores = function (d) {
    d.scores = d.scores || {};
    (d.years || []).forEach(function (y) {
      var tier = App.tiers(d.scores[y.fy], App.scoreGroup(d, y)), top = {};
      Object.keys(tier).forEach(function (id) { if (tier[id] === 1) top[id] = 1; });
      y.rows.forEach(function (r) {
        var a = r.a; if (!('k7m' in a)) a.k7m = a.k7 | 0;
        if (tier[r.id]) a.tier = tier[r.id]; else delete a.tier; // 画面の中だけの値（保存しない）
        if (top[r.id] && !a.k7m) { a.k7 = 1; a.k7s = 1; } else { a.k7 = a.k7m; delete a.k7s; }
      });
    });
  };
  // 第一〜第三優先で比べる。keys の f が無いものは よみ で比べる。最後は よみ・ID
  App.byKeys = function (keys, order, a, b) {
    for (var i = 0; i < order.length; i++) {
      var key = keys.filter(function (q) { return q.k === order[i]; })[0];
      if (!key) continue;
      var d = key.f ? key.f(a) - key.f(b) : String(a.kana).localeCompare(String(b.kana), 'ja');
      if (d) return d;
    }
    return String(a.kana).localeCompare(String(b.kana), 'ja') || (a.id < b.id ? -1 : 1);
  };

  // 旧学級の無い児童（新年度の転入生）は、帯を灰色・地を白にする
  var NO_CLASS = { c: '#8C8C8C', t: '#FFFFFF', l: '#FFFFFF' };
  // クラス分けの盤面のアイコンの大きさ（倍率）。この端末にだけ覚える
  App.ICON_SCALES = [{ v: .8, label: '小' }, { v: 1, label: '標準' }, { v: 1.2, label: '大' }, { v: 1.4, label: '特大' }, { v: 1.6, label: '最大' }];
  App.iconScale = function () { try { var v = +localStorage.getItem('classSplit.iconScale'); if (v >= .5 && v <= 2) return v; } catch (e) { /* 読めない時は標準 */ } return 1; };
  App.setIconScale = function (v) { try { localStorage.setItem('classSplit.iconScale', String(v)); } catch (e) { /* 覚えられない時は何もしない */ } };
  // 事案の期間：始まり〜終わり（同じ年なら終わりの年を省く。終わりが無ければ始まりだけ）
  App.span = function (x) {
    var a = String(x.date || ''), b = String(x.dateEnd || '');
    if (!b || b === a) return a;
    return a + '〜' + (b.slice(0, 4) === a.slice(0, 4) ? b.slice(5) : b);
  };
  // 児童カード（名前にカーソルを合わせた時・一覧の窓）：今年度の組-番・名前・配慮項目のアイコン
  App.kidCard = function (id) {
    var d = App.st.data, s = d && d.kids[id];
    if (!s) return '';
    var y = d.years.filter(function (x) { return x.fy === d.fy; })[0], r = y && y.rows.filter(function (x) { return x.id === id; })[0];
    var oc = App.classColor(r ? r.cls : -1);
    var marks = r ? C.ATTRS.filter(function (at) { return r.a[at.k] | 0; }).map(function (at) { return App.mark(at, r.a[at.k] | 0, r.a[at.k + '_t']); }).join('') : '';
    return '<div class="kcard ' + (s.male ? 'm' : 'f') + '" style="--oc:' + oc.c + ';--ol:' + (r && r.a.sp ? '#FFE0BF' : oc.l) + '"><span class="nb">' + (r ? C.gradeLabel(y.grade) + (r.cls < 0 ? 'クラスなし' : (r.cls + 1) + '組' + r.no + '番') : '転入生') + '</span><b>' + App.esc(s.name) + '</b>' +
      (marks ? '<span class="mk">' + marks + '</span>' : '') + '</div>';
  };
  // 事案の数と、そのうち被害の側（被害・相互）の数。関係図の役割から数える
  App.isVictim = function (x, id) { var r = x.roles && x.roles[id]; return r === 'victim' || r === 'mutual'; };
  // line：1段（名簿の表）。省くと2段（クラス分けのカード）
  App.incBox = function (n, v, title, line) {
    if (!n) return '';
    return '<span class="jn ' + (line ? 'jn1' : 'jn2') + '"' + (title ? ' title="' + App.esc(title) + '"' : '') + '><b>' + n + '</b><i>(' + v + ')</i></span>';
  };
  // 離す・つける／離したい・つけたい の「？」：押すとすぐ後ろに説明を開く（窓の中でも効くよう、押した所で止める）
  App.pairQ = function (lv) {
    return '<button type="button" class="pq" data-pq="1" aria-label="' + (lv ? '離したい・つけたい' : '離す・つける') + 'の説明" aria-expanded="false">？</button><span class="pqt" hidden>' + App.esc(g.CONFIG.PAIR_HELP[lv ? 1 : 0]) + '</span>';
  };
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-pq]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var t = b.nextElementSibling; if (!t || !t.classList.contains('pqt')) return;
    t.hidden = !t.hidden; b.setAttribute('aria-expanded', String(!t.hidden));
  }, true);
  App.surname = function (name) { return String(name || '').split(/[ 　]/)[0]; };
  App.vivid = (function () { try { return localStorage.getItem('classSplit.vivid') !== '0'; } catch (e) { return true; } })();
  if (document.body) document.body.classList.toggle('vivid', App.vivid);
  App.setVivid = function (v) {
    App.vivid = !!v;
    if (document.body) document.body.classList.toggle('vivid', App.vivid);
    try { localStorage.setItem('classSplit.vivid', App.vivid ? '1' : '0'); } catch (e) {}
  };
  App.classColor = function (k) {
    if (k < 0) return NO_CLASS;
    var pal = App.vivid && C.CLASS_COLORS_VIVID ? C.CLASS_COLORS_VIVID : C.CLASS_COLORS;
    return pal[k % pal.length];
  };

  var toastT = 0;
  App.toast = function (msg, undoFn, stay, label) {
    var t = App.$('toast');
    t.innerHTML = '<span>' + App.esc(msg) + '</span>' + (undoFn ? '<button id="tundo">' + App.esc(label || '戻す') + '</button>' : '') + (stay ? '<button id="tclose" aria-label="閉じる">×</button>' : '');
    t.hidden = false; t.classList.toggle('stay', !!stay);
    App.toastUndo = undoFn || null;
    clearTimeout(toastT);
    if (!stay) toastT = setTimeout(function () { t.hidden = true; }, undoFn ? 8000 : 3500); // 戻せる通知は読んで押す間を残す。誤りの知らせは閉じるまで残す
  };

  // 記録に出す人の名前：利用者の一覧の名前。無ければメールの@より前（自分は「自分」を添えない。呼ぶ側で決める）
  App.who = function (email) {
    var e = String(email || '').trim().toLowerCase(); if (!e) return '';
    if (App.me && App.me.email === e && App.me.name) return App.me.name;
    var t = ((App.settings && App.settings.teachers) || []).filter(function (x) { return String(x.email || '').toLowerCase() === e; })[0];
    return t && t.name ? t.name : e.split('@')[0];
  };
  // 浮く枠。dlg は {html, onOk, onKey}。Enter で onOk、Esc で閉じる
  App.dlg = null;
  // 窓を開いたら、入力欄にはすぐ書けるようにする（カーソルは書いてある文の最後）
  // 窓の中で何か打ったか（打った後に、窓の外を押す・Esc で閉じかけたら確かめる。「やめる」を押した時は確かめない）
  App.dlgDirty = false;
  var NODIRTY = { pq: 1, qb: 1, fQ: 1, cword: 1, iword: 1 }; // 検索・確かめの語の欄は、打っても「保存していない内容」とみなさない
  document.addEventListener('input', function (e) { if (App.dlg && e.target.closest && e.target.closest('#layer') && !NODIRTY[e.target.id] && e.target.matches('input[type=text],input:not([type]),input[type=number],textarea')) App.dlgDirty = true; }, true);
  App.tryCloseDlg = function () { if (App.dlgDirty && !confirm('入力した内容は保存されていません。閉じますか？')) return; App.closeDlg(); };
  App.openDlg = function (d) {
    if (App.dlg !== d) App.dlgDirty = false;
    if (App.dlg !== d && App.tipReset) App.tipReset(); // 窓を開く時は、後ろの画面の説明を消す
    App.dlg = d; App.$('layer').innerHTML = d.html();
    if (d.focus) { var f = App.$(d.focus); if (f) { f.focus(); if (f.setSelectionRange && /^(TEXTAREA|INPUT)$/.test(f.tagName) && f.type !== 'date') { var n = f.value.length; f.setSelectionRange(n, n); } } }
  };
  App.refreshDlg = function () { if (App.dlg) App.openDlg(App.dlg); };
  App.closeDlg = function () { if (App.dlg && App.tipReset) App.tipReset(); var d = App.dlg; App.dlg = null; App.dlgDirty = false; App.$('layer').innerHTML = ''; if (d && d.onClose) d.onClose(); };

  // 保存状態（自動保存の結果を必ず画面に返す）
  // 表示は上部の見出し行（#save）と、クラス分けの帯（#save2）の両方。帯を描き直した時は App.saveState() で戻す
  App.saveState = function (s, msg) {
    if (s !== undefined) { App.sv = s; App.svMsg = msg; }
    var txt = App.sv === 'saving' ? '保存中' : App.sv === 'err' ? '保存できません：' + (App.svMsg || '') : App.sv === 'ok' ? '保存済み' : '';
    ['save', 'save2'].forEach(function (id) {
      var el = App.$(id);
      if (el) { el.className = 'save' + (App.sv === 'err' ? ' err' : ''); el.textContent = txt; if (App.sv === 'saving') { var d = document.createElement('span'); d.className = 'ldots'; d.setAttribute('aria-hidden', 'true'); el.appendChild(d); } } // 保存中は点が0〜3個で回る
    });
  };
  // 保存：失敗したら間を延ばしながら（5→10→20→40→60秒）やり直す。6回失敗したら止め、閉じるまで消えない知らせで「もう一度」を出す。
  // key を渡すと、同じ key の新しい保存が来た時に古い方のやり直しを止める（古い値で新しい値を上書きしない）。
  // 送れていない保存がある間は、画面を閉じる時にブラウザが確かめる
  var LATEST = {}, PENDING = 0, SEQ = 0;
  App.pending = function () { return PENDING; };
  App.saveGen = 0; // 保存のたびに進める（読んだ学年のデータを使い回してよいかの印。main.js の bootFor）
  // 同じ key の保存は順に送る（速く何度も押した時、後の値が先に届いて古い値で上書きされないように）。順番が来た時に、もっと新しい保存が待っていれば、古い方は送らない
  var QUEUE = {};
  App.save = function (fn, key, label) { // label：画面の中央に出す言葉（省くと「保存中」）
    var id = ++SEQ; if (key) LATEST[key] = id; App.saveGen++; App.dlgDirty = false; // 保存したら、窓の中の内容は保存済み
    if (key) {
      PENDING++; App.saveState('saving');
      var prev = QUEUE[key] || Promise.resolve();
      var run = prev.then(function () { PENDING = Math.max(0, PENDING - 1); if (LATEST[key] !== id) return; return App.saveNow(fn, key, id); }, function () { PENDING = Math.max(0, PENDING - 1); if (LATEST[key] === id) return App.saveNow(fn, key, id); });
      QUEUE[key] = run.then(null, function () {});
      return run;
    }
    // 名前の無い保存（ボタンで決める保存）は、終わるまで画面の中央に「保存中」を重ね、押させない。名前つきの保存（盤面・下書きの裏の保存）は重ねない
    var off = App.busyOn(label || '保存中');
    return App.saveNow(fn, key, id, off).then(function (r) { off(); return r; }, function (e) { off(); throw e; });
  };
  App.saveNow = function (fn, key, id, offBusy) {
    PENDING++;
    var done = function () { PENDING = Math.max(0, PENDING - 1); };
    var stale = function () { return key && LATEST[key] !== id; };
    var attempt = function (n) {
      App.saveState('saving');
      return fn().then(function (r) { done(); if (!stale()) App.saveState('ok'); return r; }, function (e) {
        App.saveState('err', e && e.message);
        if (offBusy) offBusy(); // 失敗したら「保存中」を外して知らせを読めるようにする（再試行は裏で続ける）
        // 直しようのない誤り（権限・凍結・同時保存など）は再試行せず、知らせて止める
        if (e && e.noRetry) { done(); App.toast(e.message, null, true); return new Promise(function () {}); } // 後の処理（画面の更新など）に進ませない
        if (stale()) { done(); return new Promise(function () {}); } // 新しい保存に任せる
        if (n >= 5) {
          done();
          return new Promise(function (res) {
            App.toast('保存できませんでした（' + ((e && e.message) || '通信の誤り') + '）。通信を確かめて「もう一度」を押してください', function () { PENDING++; res(attempt(0)); }, true, 'もう一度');
          });
        }
        return new Promise(function (res) { setTimeout(res, Math.min(60000, 5000 * Math.pow(2, n))); }).then(function () { return stale() ? (done(), new Promise(function () {})) : attempt(n + 1); });
      });
    };
    return attempt(0);
  };
  // まだ送っていない変更（クラス分けの盤面は少し待ってまとめて送る）も、閉じる前にブラウザで確かめる
  App.unsavedHooks = [];
  g.addEventListener && g.addEventListener('beforeunload', function (e) { if (PENDING > 0 || App.unsavedHooks.some(function (f) { return f(); })) { e.preventDefault(); e.returnValue = ''; } });

  g.App = App;
  // ===== 外字・異体字を画面では普通の字で出す（元の字は nameRaw・kanaRaw に残し、書き出しと保存では元の字を使う） =====
  // 異体字：字形を選ぶ記号（U+FE00〜FE0F、U+E0100〜E01EF）を外す。外字（U+E000〜F8FF）：設定の置き換え表の字、無ければ〓
  App.gaijiDisp = function (t) {
    var map = (App.settings && App.settings.gaiji) || {};
    return Array.from(String(t == null ? '' : t)).map(function (ch) {
      var c = ch.codePointAt(0);
      if ((c >= 0xFE00 && c <= 0xFE0F) || (c >= 0xE0100 && c <= 0xE01EF)) return '';
      if (c >= 0xE000 && c <= 0xF8FF) return map[ch] || '〓';
      return ch;
    }).join('');
  };
  App.normKids = function (d) {
    Object.keys((d && d.kids) || {}).forEach(function (id) {
      var s = d.kids[id];
      ['name', 'kana'].forEach(function (f) { var raw = s[f + 'Raw'] != null ? s[f + 'Raw'] : s[f], v = App.gaijiDisp(raw); if (v !== raw) { s[f + 'Raw'] = raw; s[f] = v; } else { delete s[f + 'Raw']; s[f] = raw; } });
    });
    return d;
  };
  // 保存に送る名前：画面の名前のまま直していなければ元の字（外字・異体字）を送る
  App.rawIf = function (s, f, v) { return s && s[f + 'Raw'] != null && v === s[f] ? s[f + 'Raw'] : v; };
})(typeof globalThis !== 'undefined' ? globalThis : this);
