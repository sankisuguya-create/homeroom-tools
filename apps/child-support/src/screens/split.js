// クラス分け：全員を1画面に並べ、案をタブに積み、入れ替え・比較・決定する。
// 計算はすべて Engine。ここは状態と描画と操作だけを持つ。
(function (g) {
  'use strict';
  var App = g.App, C = g.CONFIG, E = g.Engine;
  var LET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  var S = null; // { P, ctx, plans, active, view, sel, follow, lastGen, nc, readOnly }

  // ===== 読み込み：今年度の名簿から問題を組み立てる =====
  function build(fy) {
    var d = App.st.data, cur = d.years.filter(function (y) { return y.fy === (fy || d.fy); })[0];
    var rows = cur.rows.slice().sort(function (a, b) { return a.cls - b.cls || a.no - b.no; });
    var idx = {};
    var kids = rows.map(function (r, i) {
      var s = d.kids[r.id]; idx[r.id] = i;
      return { id: r.id, name: s.name, kana: s.kana, male: s.male, old: r.cls, no: r.no, a: r.a, area: s.area, addr: s.addr || '', birth: s.birth || '', home: r.a && r.a.sp ? r.cls : -1 }; // home：特別支援学級の児童の、初めの交流級（今の組と同じ番号）
    });
    // 新年度の転入生：旧学級は無し（-1）。名簿の児童の後ろに並べる
    (d.transfers || []).forEach(function (t) {
      idx[t.id] = kids.length;
      kids.push({ id: t.id, name: t.name, kana: t.kana, male: t.male, old: -1, no: 0, a: {}, area: '', tr: true });
    });
    var pairs = [];
    d.pairs.forEach(function (p) {
      if (!(p.a in idx)) return;
      if (p.t === 'fix') pairs.push({ t: 'fix', i: idx[p.a], k: p.k });
      else if (p.b in idx) pairs.push({ t: p.t, i: idx[p.a], j: idx[p.b], lv: p.lv | 0 });
    });
    // 事案数は在籍中の全期間で数える（同じ事案は1件）。種別が「いざこざ」のみの事案はクラス分けの参照に含めない
    var inc = d.incidents.filter(function (x) {
      var ts = String(x.type || '').split('・').filter(Boolean);
      return !(ts.length && ts.every(function (t) { return t === 'いざこざ'; }));
    }).map(function (x) { return { kids: x.ids.filter(function (id) { return id in idx; }).map(function (id) { return idx[id]; }), src: x }; })
      .filter(function (x) { return x.kids.length; });
    var oldN = 0; kids.forEach(function (s) { if (s.old + 1 > oldN) oldN = s.old + 1; });
    var nc = Math.min(C.MAX_CLASSES, Math.max(2, oldN, (d.ncls || {})[d.fy] | 0)); // 名簿の帯で決めた組の数も入れる
    var P = { kids: kids, pairs: pairs, inc: inc, nc: nc, cap: C.CAP };
    var ji = kids.map(function () { return 0; }), jv = kids.map(function () { return 0; }), jy = kids.map(function () { return {}; });
    // jy：学年ごとの件数（個人票に「1年2・3年1」と出す）。学年は事案の日の年度から数える
    inc.forEach(function (x) {
      var gy = App.st.grade - (d.fy - C.fiscalYearOfIso(x.src.date));
      x.kids.forEach(function (i) { ji[i]++; if (App.isVictim(x.src, kids[i].id)) jv[i]++; if (gy >= 1 && gy <= 6) jy[i][gy] = (jy[i][gy] || 0) + 1; });
    });
    inc.forEach(function (x) { delete x.src; });
    S = { base: nc, P: P, idx: idx, ji: ji, jv: jv, jy: jy, plans: [], active: 0, view: 'plan', sel: -1, follow: null, lastGen: E.defaultGen(), letIdx: 0,
      decision: d.decision };
    S.ctx = E.prepare(P, S.lastGen); S.ckey = 'g:' + nc; S.pairs0 = pairs;
    // 保存済みの案を戻す
    (d.plans || []).forEach(function (sp) {
      var asg = new Int8Array(kids.length);
      var pnc = Math.min(C.MAX_CLASSES, Math.max(2, sp.nc | 0 || nc)), miss = [], sz = new Array(pnc).fill(0);
      kids.forEach(function (s, i) { if (s.id in sp.assign && (sp.assign[s.id] | 0) < pnc) { asg[i] = sp.assign[s.id] | 0; sz[asg[i]]++; } else miss.push(i); });
      // 案を作った後に足した転入生は、その案でいちばん人数の少ない組に入れる
      miss.forEach(function (i) { var k = sz.indexOf(Math.min.apply(null, sz)); asg[i] = k; sz[k]++; });
      var locks = new Set((sp.locks || []).filter(function (id) { return id in idx; }).map(function (id) { return idx[id]; }));
      S.plans.push({ nc: pnc, letter: sp.letter, name: sp.name, auto: sp.auto, gen: sp.gen || E.defaultGen(), asg: asg, locks: locks, hist: [], fut: [], edits: sp.edits | 0, from: sp.from || null, make: sp.make || null, parent: sp.parent || null });
      var li = LET.indexOf(sp.letter); if (li + 1 > S.letIdx) S.letIdx = li + 1;
    });
    loadMakes(d.planMeta); // 作り方と仮決め（全体図）
  }

  // 組の数は案ごとに持つ（3組の案と4組の案を並べて持てる）。案を開くたびに、その組の数に合わせて計算の下ごしらえを作り直す
  function ncOf(p) { return (p && p.nc) || S.base; }
  // 大枠（組の数と固定の組み合わせ）ごとに、固定の対を差し替えて下ごしらえを作る
  function ctxFor(gen, r) { r = r || rootOf(S.plans[S.active]); return E.prepare(Object.assign({}, S.P, { nc: (gen && gen.nc) || S.base, pairs: rootPairs(r) }), gen); }
  // 違反・偏りの判定は「重い組をつくる」の寄せ方だけ案の設定に合わせる（ほかは今の重み）
  function tiltOf(p) { return p && p.gen && E.resolveTilt(p.gen, ncOf(p)) ? { tilt: p.gen.tilt, tiltR: p.gen.tiltR || 1.6 } : null; }
  function judgeGen(p) { var sk = tiltOf(p); return sk ? Object.assign({}, S.lastGen, sk) : S.lastGen; }
  function ctxKey(p) { var sk = tiltOf(p); return rootOf(p).id + ':' + ncOf(p) + (sk ? ':' + JSON.stringify(sk) : ''); }
  function ctxOf(p) {
    var key = ctxKey(p); if (key === S.ckey) return S.ctx;
    S.ctxs = S.ctxs || {}; if (!S.ctxs[key]) S.ctxs[key] = E.prepare(Object.assign({}, S.P, { nc: ncOf(p), pairs: rootPairs(rootOf(p)) }), judgeGen(p));
    return S.ctxs[key];
  }
  function syncNc() { var p = S.plans[S.active], key = ctxKey(p); if (S.ckey !== key) { S.ckey = key; S.P.nc = ncOf(p); S.P.pairs = rootPairs(rootOf(p)); S.ctx = E.prepare(S.P, judgeGen(p)); S.ctxs = {}; } }
  // 盤面の「案を作る」：全体図に戻り、今の案の作り方を開く（作り方を変えて作る）
  function toMake() { var p = S.plans[S.active], mid = p ? p.make : 's'; S.makes.forEach(function (m) { if (m.id === mid) m.made = true; }); TSEL = 'm' + mid; S.view = 'tree'; S.sel = -1; S.follow = null; render(); }
  var KEEP = null; // 読み込み直した後に戻す画面 { view, letter }
  function planTag(p) { return (p.parent ? '調整' : '原案') + p.letter; }
  function planName(p) { return planTag(p) + '（' + (p.name || p.auto) + '）'; }
  // 案の記号（A〜Z）：一巡しても現存する案や仮決定・本決定の記号と重ならない文字を選ぶ（上限10案なので必ず空きがある）
  function nextLetter(peek) {
    var used = {};
    S.plans.forEach(function (q) { used[q.letter] = true; });
    if (S.adopt) used[S.adopt] = true;
    if (S.decision && S.decision.plan) used[S.decision.plan] = true;
    for (var k = 0; k < 26; k++) {
      var idx = (S.letIdx + k) % 26, ch = LET[idx];
      if (!used[ch]) { if (!peek) S.letIdx = idx + 1; return ch; }
    }
    var ch0 = LET[S.letIdx % 26]; if (!peek) S.letIdx = (S.letIdx + 1) % 26; return ch0;
  }

  function serialize() {
    return S.plans.map(function (p) {
      var assign = {}; S.P.kids.forEach(function (s, i) { assign[s.id] = p.asg[i]; });
      return { nc: ncOf(p), letter: p.letter, name: p.name || '', auto: p.auto, gen: p.gen, assign: assign, locks: Array.from(p.locks).map(function (i) { return S.P.kids[i].id; }), edits: p.edits, from: p.from, make: p.make || 's', parent: p.parent || null };
    });
  }
  // 案の保存は「保存」ボタンで送る（盤面を動かすたびには送らない）。学年と中身は最後に動かした時点で決める
  var pend = null, PN = 0;
  function saveBtn() {
    var b = App.$('ssave'); if (!b) return;
    b.disabled = !pend; b.classList.toggle('primary', !!pend); b.textContent = pend ? '保存する（' + PN + '件）' : '保存済み';
  }
  function persist() {
    var grade = App.st.grade, S0 = S, rule0 = RULE ? Object.assign({}, RULE) : null; PN++;
    pend = function () {
      pend = null; PN = 0; saveBtn();
      var cur = S; S = S0; var data = serialize(), meta = serializeMeta(); S = cur;
      if (rule0) {
        var list = App.st.data.pairs.filter(function (q) { return q.t !== 'fix' || (q.a in rule0 && rule0[q.a] === (q.k | 0)); }).map(function (q) { return JSON.parse(JSON.stringify(q)); });
        Object.keys(rule0).forEach(function (id) { if (!list.some(function (q) { return q.t === 'fix' && q.a === id; })) list.push({ t: 'fix', a: id, k: rule0[id], memo: '' }); });
        KEEP = { view: S0.view, letter: S0.plans[S0.active] && S0.plans[S0.active].letter };
        return App.save(function () { return App.pf().savePlans(grade, data, meta).then(function () { return App.pf().savePairs(grade, list); }); })
          .then(function () { if (RULE) RULE = null; return App.reload(); }).then(function () { App.toast('保存しました'); });
      }
      return App.save(function () { return App.pf().savePlans(grade, data, meta); });
    };
    saveBtn();
  }
  function flush() { return pend ? pend() : Promise.resolve(); }
  // 画面を離れる時は、押し忘れで変更を失わないよう、保存してから移る（「保存中」を重ねる）
  App.unsavedHooks.push(function () { return !!pend; }); // 保存していない盤面の変更があれば、閉じる時に確かめる

  function addGenerated(gen, locked, from, mk) {
    mk = mk || (S.plans[S.active] ? S.plans[S.active].make : 's');
    var ctx = ctxFor(gen, rootOf({ make: mk })), t0 = performance.now();
    var cur = S.plans[S.active]; if (cur) S.P.kids.forEach(function (s, i) { if (ctx.SP[i]) s.home = cur.asg[i]; }); // 新しい案でも、特別支援学級の児童の交流級は今の案のまま
    locked = new Map(Array.from(locked || []).filter(function (e) { return e[1] < ctx.nc; })); // 組を減らした時、無くなる組への固定は外す
    var asg = E.optimize(ctx, locked, (Date.now() & 0xffff) * 7919 + S.letIdx);
    var p = { nc: ctx.nc, letter: nextLetter(), name: '', auto: E.autoName(gen, locked.size), gen: JSON.parse(JSON.stringify(gen)), asg: asg,
      locks: new Set(locked.keys()), hist: [], fut: [], edits: 0, from: from, make: mk, parent: null };
    S.plans.push(p); S.active = S.plans.length - 1; S.view = 'plan'; S.sel = -1; S.follow = null;
    return { p: p, ms: Math.round(performance.now() - t0) };
  }

  // ===== 項目で絞って見る：組の見出しの項目を押すと、その項目の児童以外を暗くする（もう一度押すか Esc で戻す） =====
  function applyHl() {
    var board = App.$('board'); if (!board) return;
    board.classList.toggle('hl', !!S.hl);
    board.querySelectorAll('.chip').forEach(function (el) {
      var s = S.P.kids[+el.dataset.i];
      el.classList.toggle('hit', !!S.hl && (s.a[S.hl] | 0) > 0);
    });
    board.querySelectorAll('[data-hl]').forEach(function (el) { el.classList.toggle('on', el.dataset.hl === S.hl); });
  }

  // ===== 並び順：組の中の児童の並べ方（第一〜第三優先）。この端末にだけ覚える =====
  var SORT_KEYS = [
    { k: 'old', label: '旧学級', f: function (s) { return s.old < 0 ? 99 : s.old; } }, // 転入生は最後
    { k: 'male', label: '男女（男が先）', f: function (s) { return s.male ? 0 : 1; } },
    { k: 'female', label: '男女（女が先）', f: function (s) { return s.male ? 1 : 0; } },
    { k: 'no', label: '旧出席番号', f: function (s) { return s.old < 0 ? 999 : s.no; } },
    { k: 'kana', label: 'よみ（五十音）', f: null },
    { k: 'plus', label: '＋付きが先', f: function (s) { return hasPlus(s) ? 0 : 1; } }
  ];
  // 負担の＋（担任の負担が明確に増える印）が1つでもある児童
  function hasPlus(s) { return C.ATTRS.some(function (at) { return at.heavy && (s.a[at.k] | 0) >= 2; }); }
  var DEF_ORDER = ['old', 'no', ''];
  function loadOrder() { try { var v = JSON.parse(localStorage.getItem('classSplit.order')); if (Array.isArray(v) && v.length === 3) return v; } catch (e) { /* 読めない時は既定 */ } return DEF_ORDER.slice(); }
  var ORDER = loadOrder();
  function byOrder(x, y) { return App.byKeys(SORT_KEYS, ORDER, S.P.kids[x], S.P.kids[y]); }
  function orderDialog() {
    App.orderDialog({ title: '組の中の並び順', keys: SORT_KEYS, def: DEF_ORDER, cur: ORDER, onOk: function (O) {
      ORDER = O;
      try { localStorage.setItem('classSplit.order', JSON.stringify(ORDER)); } catch (e) { /* 覚えられなくても今の画面には効く */ }
      render();
    } });
  }

  /* @include screens/split/board.js */
  /* @include screens/split/dialogs.js */
  /* @include screens/split/handover.js */
  /* @include screens/split/pairs.js */
  /* @include screens/split/actions.js */
  /* @include screens/split/zoom.js */
  /* @include screens/split/excel.js */
  /* @include screens/split/tree.js */

  // 名簿の画面から個人票を印刷する：その年度の今の組で並べる（クラスなしの児童は最後の「クラスなし」の頁）。クラス分けの状態は元に戻す
  function withRoster(fy, onlyCls, run) {
    var keep = S, d = App.st.data, Y = d.years.filter(function (y) { return y.fy === fy; })[0];
    if (!Y || !Y.rows.length) { App.toast('印刷する児童がいません'); return; }
    build(fy);
    var nc = 0, none = false;
    S.P.kids.forEach(function (s) { if (s.tr) return; if (s.old < 0) none = true; else if (s.old + 1 > nc) nc = s.old + 1; });
    var noneIdx = nc, asg = new Int8Array(S.P.kids.length);
    S.P.kids.forEach(function (s, i) { asg[i] = s.tr ? -2 : s.old < 0 ? noneIdx : s.old; }); // 転入予定の児童は名簿にいないので刷らない
    try {
      run({ asg: asg, nc: nc + (none ? 1 : 0), only: onlyCls == null ? null : onlyCls < 0 ? noneIdx : onlyCls,
        name: function (k) { return k === noneIdx ? 'クラスなし' : (k + 1) + '組'; }, head: fy + '年度 ' + C.gradeLabel(Y.grade) });
    } finally { S = keep; }
  }
  App.printRosterCards = function (fy, onlyCls) { withRoster(fy, onlyCls, printCards); };
  // 名簿の画面・本決定の後：その年度の名簿の組で引き継ぎ資料を出す
  App.handover = function (fy, onlyCls) { withRoster(fy, onlyCls, handover); };

  App.screens.split = {
    enter: function () {
      var d = App.st.data, cur = d.years.filter(function (y) { return y.fy === d.fy; })[0];
      if (d.grade >= 6) { App.$('main').innerHTML = '<div class="menu"><section><h2>6年は卒業するので、クラス分けはありません</h2><button class="btn" data-go="menu">メニューに戻る</button></section></div>'; return; }
      if (!cur || !cur.rows.length) { // 名簿が無いと組めない
        App.$('main').innerHTML = '<div class="menu"><section><h2>' + C.gradeLabel(d.grade) + 'の今年度の名簿がありません</h2><p>先に名簿を入れてください。</p>' +
          '<button class="btn primary" data-go="roster">名簿へ</button></section></div>';
        return;
      }
      build(); document.body.classList.add('fit');
      // 初めは全体図（決定済みは盤面）。決まりを保存して読み込み直した時は、元の画面に戻す
      var kp = KEEP; KEEP = null; RULE = null;
      S.view = kp ? kp.view : S.decision && S.plans.length ? 'plan' : 'tree';
      if (kp && kp.letter) { var ai = S.plans.findIndex(function (q) { return q.letter === kp.letter; }); if (ai >= 0) S.active = ai; else S.view = 'tree'; }
      render();
    },
    leave: function () { flush(); if (PRT_CLOSE) PRT_CLOSE(); if (DEAL) { clearTimeout(DEAL.t); DEAL = null; } document.body.classList.remove('fit'); },
    render: function () { if (S) render(); },
    state: function () { return S; },
    click: function (t, e) {
      var x;
      if (t.closest('#ssave')) { flush(); return true; }
      if (t.closest('#totree')) { var pc = S.plans[S.active]; TSEL = pc ? 'p' + pc.letter : null; S.view = 'tree'; S.sel = -1; S.follow = null; render(); return true; }
      if (S.view === 'tree') return treeClick(t) || (t.closest('#pairs') ? (pairsDialog(), true) : false);
      if (t.closest('#zreset')) { zoomReset(); return true; }
      if (t.closest('#xlsOut')) { exportExcel(); return true; }
      if ((x = t.closest('[data-spx]'))) { // 特別支援学級の児童の交流級を選ぶ
        if (S.decision) return true;
        var q = x.dataset.spx.split(':'), i0 = +q[0], k0 = +q[1];
        if (S.plans[S.active].asg[i0] !== k0 && !draftFull()) doMove([[i0, k0]], S.P.kids[i0].name + 'の交流級を' + C.newClass(k0) + 'に');
        return true;
      }
      if ((x = t.closest('[data-del]'))) {
        e.stopPropagation(); delDialog(+x.dataset.del); return true;
      }
      if (t.closest('#delp')) { delDialog(S.active); return true; }
      if ((x = t.closest('.tab'))) { if (x.dataset.cmp) { S.view = 'cmp'; S.sel = -1; S.follow = null; render(); } else selectPlan(+x.dataset.p); return true; }
      if ((x = t.closest('th[data-p]'))) { selectPlan(+x.dataset.p); return true; }
      if (t.closest('#vbtn')) { showViol(); return true; }
      if (t.closest('#undo')) { undo(); return true; }
      if (t.closest('#redo')) { redo(); return true; }
      if (t.closest('#dup')) { dup(); return true; }
      if (t.closest('#gen')) { toMake(); return true; }
      if (t.closest('#fs')) { fullscreen(); return true; }
      if (t.closest('#hbtn')) { helpDialog(); return true; }
      if (t.closest('#pairs')) { pairsDialog(); return true; }
      if (t.closest('#cnames')) { namesDialog(); return true; }
      if (t.closest('#trans')) { transDialog(); return true; }
      if (t.closest('#order')) { orderDialog(); return true; }
      if (t.closest('#prt')) { printCards(); return true; }
      if (t.closest('#vividB')) { App.setVivid(!App.vivid); render(); App.toast(App.vivid ? '高コントラスト配色に切り替えました' : '落ち着いた配色に切り替えました'); return true; }
      if (t.closest('#sptog,#spfold')) { setSpFold(!SP_FOLD); render(); return true; }
      if (t.closest('.head .spn') && SP_FOLD && S.sel < 0) { setSpFold(false); render(); return true; }
      if (t.closest('#adoptB')) {
        var pa = S.plans[S.active]; if (!pa || S.decision || App.st.grade >= 6) return true;
        var wasAd = S.adopt === pa.letter; S.adopt = wasAd ? null : pa.letter; persist(); flush(); render(); // 全体図の仮決めと同じく、すぐ保存する
        App.toast(wasAd ? '仮決定を解除しました' : planTag(pa) + 'を仮決定にしました（全体図から本決定できます）');
        return true;
      }
      if (t.closest('#decide')) { decideDialog(); return true; }
      if (t.closest('#undoDecide')) { undoDecideDialog(); return true; }
      // カードの事案の数を押すと、その児童の経年の記録と事案を窓で見る（児童は選ばない）
      if ((x = t.closest('.board .chip .jr')) && x.querySelector('.jn')) { var kc = S.P.kids[+x.closest('.chip').dataset.i]; if (!kc.tr) App.showRecord(kc.id); return true; }
      // カードの右下の灰色の角：その児童の経年の記録と事案（名簿の表と同じ印）
      if ((x = t.closest('.board .chip')) && e) {
        var q = x.getBoundingClientRect();
        if (e.clientX >= q.right - 16 && e.clientY >= q.bottom - 16) { var kc2 = S.P.kids[+x.dataset.i]; if (!kc2.tr) App.showRecord(kc2.id); return true; }
      }
      if ((x = t.closest('.board .chip'))) { tapChip(+x.dataset.i); return true; }
      if ((x = t.closest('[data-hl]'))) { S.hl = S.hl === x.dataset.hl ? null : x.dataset.hl; applyHl(); return true; }
      if ((x = t.closest('.head'))) { tapHead(+x.dataset.k); return true; }
      if (t.closest('#board') && S.sel >= 0 && S.follow == null) { S.sel = -1; updateSel(); return true; }
      return false;
    },
    dblclick: function (t) { var x = t.closest('.tab[data-p]'); if (x && !S.decision) { renameDialog(+x.dataset.p); return true; }
      return false; },
    key: function (e) {
      var k = e.key, ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return true; }
      if (ctrl && (k === 'y' || k === 'Y')) { e.preventDefault(); redo(); return true; }
      if (ctrl || e.altKey) return false;
      if ((k === 'Enter' || k === ' ') && e.target.matches('.chip,.head,.tab,th[data-p]')) { e.preventDefault(); e.target.click(); return true; }
      if (k === 'Escape') { if (S.sel >= 0 || S.follow != null) { S.sel = -1; S.follow = null; updateSel(); } else if (S.hl) { S.hl = null; applyHl(); } return true; }
      if (/^[1-9]$/.test(k)) { if (+k - 1 < S.plans.length) selectPlan(+k - 1); return true; }
      if (k === '0') { S.view = 'cmp'; S.sel = -1; S.follow = null; render(); return true; }
      var K = k.toLowerCase();
      if (S.view === 'tree') { if (k === 'Escape' && TSEL) { TSEL = null; render(); return true; } if ((k === 'Enter' || k === ' ') && e.target.matches('[data-tn],[data-ksort]')) { e.preventDefault(); e.target.click(); return true; } return false; }
      if (K === 'g' && !S.decision) { toMake(); return true; }
      if (K === 'd') { dup(); return true; }
      if (k === 'Delete' && S.view === 'plan') { delDialog(S.active); return true; }
      if (K === 'p' && !S.decision) { pairsDialog(); return true; }
      if (K === 'l' && S.view === 'plan') { toggleLock(); return true; }
      if (K === 'f') { fullscreen(); return true; }
      if (K === 'v' && S.view === 'plan') { showViol(); return true; }
      if (k === '?') { helpDialog(); return true; }
      return false;
    },
    input: function (t) { if (S && S.view === 'tree') treeChange(t); },
    resize: function () { if (S && (S.view === 'plan' || S.view === 'tree')) render(); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
