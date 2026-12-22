/* クラス分け：全体図（学年の決まり → 分け方 → 案 の樹形図）。screens/split.js の中に差し込まれる（同じ閉じた範囲の変数を使う）。単独では動かない
 * 初めて開いた人に1手ずつ覚えてもらうため、使うにつれて木が伸びる。押したノードの中身と操作は右の欄に出す。 */
  var JUSTADOPT = false, TSCROLL = null; // 仮決めにした直後だけ線を伸ばして見せる／左右の位置を保つ
  var MAX_PLANS = 10; // 1つの学年で持てる案の数（画面に明記し、超えて作らせない）
  var TSEL = null;    // 全体図で選んでいるノード：'rule'（最初の大枠）| 'r<大枠のid>' | 'm<分け方のid>' | 'p<案の字>'（読み込み直しても保つ）
  var TSEEN = {};     // 学年 → 案を一度開いた（「案を押す」の案内を消す）
  var TOPEN = {};     // 学年 → 最初の大枠を一度押した（初めて開いた時は1層目だけを出す）
  var RULE = null;    // 学年の決まりの書きかけ：児童ID → 組（保存するまで手元に持つ）

  // ===== 分け方：重み・組の数・この分け方だけの固定を持つ。「標準」は消せない =====
  var LASTTN = { key: null, t: 0 }, PANELSEL = null;
  function shown(m) { return m.made || S.plans.some(function (p) { return p.make === m.id; }) || !!S.decision; }
  function stdMake() { return S.makes[0]; }
  function makeOf(p) { return (p && S.makes.filter(function (m) { return m.id === p.make; })[0]) || stdMake(); }
  // ===== 大枠：組の数と、その数で必ず守らせる固定。最初の大枠「g」の固定は学年の決まり（つける・離すと同じ所に保存）。
  // 組の数が決めきれない時は、3組と4組の大枠を並べ、それぞれで核となる児童を散らしてから分け方・案へ分ける =====
  function rootById(id) { return S.roots.filter(function (r) { return r.id === id; })[0] || S.roots[0]; }
  function rootOf(p) { return rootById(makeOf(p).root); }
  function rootFix(r) { return r.id === 'g' ? ruleNow() : r.fix; }
  function rootPairs(r) { // 学年の決まりの代わりに、その大枠の固定を入れた対の一覧
    if (r.id === 'g') return S.pairs0.filter(function (q) { return q.t !== 'fix' || q.k < r.nc; }); // 組を減らした時、無くなる組への固定は効かせない（消しはしない）
    return S.pairs0.filter(function (q) { return q.t !== 'fix'; }).concat(Object.keys(r.fix).filter(function (id) { return id in S.idx && r.fix[id] < r.nc; }).map(function (id) { return { t: 'fix', i: S.idx[id], k: r.fix[id] }; }));
  }
  function rootName(r) { return r.name || r.nc + 'クラスの場合'; }
  function syncMakes() { S.makes.forEach(function (m) { if (!S.roots.some(function (r) { return r.id === m.root; })) m.root = 'g'; m.nc = rootById(m.root).nc; }); }
  function skewKey(g) { // 重い組・軽い組の指定を並び順によらない文字列に（無ければ空）
    var t = g.tilt || {}, a = [];
    Object.keys(t).forEach(function (c) { Object.keys(t[c]).forEach(function (k) { if (t[c][k]) a.push(c + k + t[c][k]); }); });
    return a.length ? a.sort().join() + '@' + (g.tiltR || 1.6) : '';
  }
  var HVK = ['k3', 'k4', 'k1', 'k2']; // 負担の4項目（名前の左のマスと同じ順）
  function tiltAll(c, v) { var o = {}; HVK.forEach(function (k) { o[k] = v; }); var r = {}; r[c] = o; return r; }
  function sameGen(a, b) { return JSON.stringify(a.w) === JSON.stringify(b.w) && JSON.stringify(a.hard) === JSON.stringify(b.hard) && skewKey(a) === skewKey(b); }
  // 分け方のひな形：選ぶだけで重みが決まる。細かい重みは「詳細設定」に畳む
  var PRESETS = [
    { k: 'std', name: '基本の分け方', note: 'どの項目も、組ごとに均等に分散する', f: function () {} },
    { k: 'hv', name: '重い組をつくる', note: '負担の4項目（問題行動・保護者・学力・長欠）をA組に多めに入れる', f: function (g) { g.tilt = tiltAll('0', 1); } },
    { k: 'lt', name: '軽い組をつくる', note: '最後の組の負担の4項目を少なめにする', f: function (g) { g.tilt = tiltAll('-1', -1); } },
    { k: 'lh', name: '重い組と軽い組をつくる', note: 'A組を重く、最後の組を軽くする', f: function (g) { g.tilt = Object.assign(tiltAll('0', 1), tiltAll('-1', -1)); } },
    { k: 'k4', name: '保護者の分散重視', note: '保護者対応の児童を、より厳密に分散する', f: function (g) { g.w.k4 = 3; } },
    { k: 'k3', name: '問題行動の分散重視', note: '問題行動の児童を、より厳密に分散する', f: function (g) { g.w.k3 = 3; } },
    { k: 'acad', name: '学力重視', note: '点数・順位から決めた学力の段を、より厳密にそろえる（点数を入れた学年で効く）', f: function (g) { g.w.acad = 3; } } // 学力しんどさ・賢いは標準でも「強」
  ];
  function presetGen(ps) { var g = E.defaultGen(); ps.f(g); return g; }
  function presetOf(m) { return PRESETS.filter(function (ps) { return sameGen(m.gen, presetGen(ps)); })[0] || null; }
  // 読み込み：分け方を戻し、分け方を持たない古い案は、重みと組の数が同じ分け方の下へ（無ければ「移行n」を作る）
  function loadMakes(meta) {
    RULE = null; // 書きかけの固定は学年ごと（別の学年へ持ち越さない）
    var std = { id: 's', name: '標準', root: 'g', nc: S.base, gen: E.defaultGen(), fix: {} }, cl = function (v) { return Math.min(C.MAX_CLASSES, Math.max(2, v | 0 || S.base)); };
    S.makes = [std];
    S.roots = [{ id: 'g', name: '', nc: S.base, fix: {} }];
    ((meta && meta.roots) || []).forEach(function (r) {
      var x = { id: String(r.id), name: String(r.name || ''), nc: cl(r.nc), fix: {} };
      Object.keys(r.fix || {}).forEach(function (id) { if (id in S.idx) x.fix[id] = r.fix[id] | 0; });
      if (x.id === 'g') { x.fix = {}; S.roots[0] = x; } else S.roots.push(x);
    });
    var hasRoots = !!(meta && meta.roots && meta.roots.length);
    ((meta && meta.makes) || []).forEach(function (m) {
      var x = { id: String(m.id), name: String(m.name || ''), root: m.root ? String(m.root) : null, nc: cl(m.nc), gen: m.gen || E.defaultGen(), fix: {} };
      Object.keys(m.fix || {}).forEach(function (id) { if (id in S.idx) x.fix[id] = m.fix[id] | 0; });
      x.made = !!m.made || x.name !== '標準' || !!Object.keys(x.fix).length || !sameGen(x.gen, E.defaultGen());
      if (x.id === 's') { x.name = x.name || '標準'; S.makes[0] = x; } else S.makes.push(x);
    });
    var n = 0;
    S.plans.forEach(function (p) {
      if (p.make && S.makes.some(function (m) { return m.id === p.make; })) return;
      var hit = S.makes.filter(function (m) { return m.nc === p.nc && sameGen(m.gen, p.gen); })[0];
      if (!hit) { n++; hit = { id: 'm' + Date.now().toString(36) + n, name: '移行' + n, nc: p.nc, gen: JSON.parse(JSON.stringify(p.gen)), fix: {} }; S.makes.push(hit); }
      p.make = hit.id;
    });
    // 大枠の無い古い保存：分け方の組の数ごとに大枠を作る（標準の組の数を最初の大枠に。ほかは学年の決まりを写す）
    if (!hasRoots) {
      S.roots[0].nc = stdMake().nc;
      S.makes.forEach(function (m) {
        if (m.root) return;
        var r = S.roots.filter(function (q) { return q.nc === m.nc; })[0];
        if (!r) { var f = {}, rn = ruleNow(); Object.keys(rn).forEach(function (id) { if (rn[id] < m.nc) f[id] = rn[id]; }); r = { id: 'r' + m.nc, name: '', nc: m.nc, fix: f }; S.roots.push(r); }
        m.root = r.id;
      });
    }
    syncMakes();
    S.adopt = meta && meta.adopt && S.plans.some(function (p) { return p.letter === meta.adopt; }) ? meta.adopt : null;
  }
  function serializeMeta() {
    return { roots: S.roots.map(function (r) { return { id: r.id, name: r.name, nc: r.nc, fix: r.id === 'g' ? {} : r.fix }; }),
      makes: S.makes.map(function (m) { return { id: m.id, name: m.name, root: m.root, nc: m.nc, gen: m.gen, fix: m.fix, made: !!m.made }; }), adopt: S.adopt };
  }
  function makeDiff(m) {
    var d = [], s = E.defaultGen();
    C.ATTRS.concat(C.EXTRA).forEach(function (x) { if ((m.gen.w[x.k] | 0) !== (s.w[x.k] | 0)) d.push(x.label); });
    C.HARD.forEach(function (h) { if (!m.gen.hard[h.k] !== !s.hard[h.k]) d.push(h.label); });
    if (skewKey(m.gen)) d.push('重い組・軽い組');
    return d;
  }
  function fixMap(m) { var r = new Map(); Object.keys(m.fix).forEach(function (id) { if (id in S.idx && m.fix[id] < m.nc) r.set(S.idx[id], m.fix[id]); }); return r; }
  // 案の違反：学年の決まり・つける離す・上限など（Engine）＋その分け方だけの固定に合わない児童
  function planViol(p) {
    var a = E.analyze(ctxOf(p), p.asg), m = makeOf(p), v = a.bad.length; if (p.nc !== m.nc) v++; // 大枠の組の数を変えた後の古い案
    Object.keys(m.fix).forEach(function (id) { if (id in S.idx && p.asg[S.idx[id]] !== m.fix[id]) v++; });
    return { v: v, warn: a.warn.length };
  }
  function makePlan(m) {
    if (S.decision) return null;
    if (S.plans.length >= MAX_PLANS) { App.toast('案は' + MAX_PLANS + 'までです。いらない案を消してから作ってください'); return null; }
    var gen = JSON.parse(JSON.stringify(m.gen)); gen.nc = m.nc;
    var r = addGenerated(gen, fixMap(m), null, m.id); S.view = 'tree'; TSEL = 'p' + r.p.letter;
    render(); persist(); flush(); deal();
    App.toast('「' + m.name + '」で案' + r.p.letter + 'を作りました');
    return r.p;
  }

  // ===== 描画 =====
  // ノードの頭のアイコン（決まり＝鍵、分け方＝つまみ、案＝組の列）と、右下の歯車（押すと設定・操作が右に出る）
  var SV = function (d) { return '<svg class="tic" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>'; };
  var TIC = {
    rule: SV('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    make: SV('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
    plan: SV('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>'),
    flag: SV('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
    done: SV('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>')
  };
  var GEAR = '<svg class="tgear" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  var NODE_W = 210, PLAN_W = 170, NODE_H = 64, THIN_H = 44;
  function tnode(key, x, y, w, h, inner, cls) {
    return '<div class="tn ' + (cls || '') + (TSEL === key ? ' sel' : '') + '" role="button" tabindex="0" data-tn="' + key + '" style="left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px">' + inner + '</div>';
  }
  function renderTreeBar() {
    return '<div class="bar"><span class="hint"></span><button class="btn' + (pend ? ' primary' : '') + '" id="ssave"' + (pend ? '' : ' disabled') + '>' + (pend ? '保存する（' + PN + '件）' : '保存済み') + '</button><span class="save" id="save2" aria-live="polite"></span>' +
      (S.decision ? '<span class="decided">決定済み（' + App.esc(S.decision.plan) + '）</span>' : '') + '</div>';
  }
  function renderTree() {
    var np = S.plans.length, ro = !!S.decision, multi = S.roots.length > 1;
    var open = np > 0 || ro || multi || S.makes.length > 1 || TOPEN[App.st.grade]; // 初めて開いた時は1層目（大枠）だけ
    var many = np > 6, ph = many ? THIN_H + 10 : NODE_H + 20, seen = TSEEN[App.st.grade];
    var say = ro ? 'クラス替えは決定しました。案を押すと中身を見られます。' : !open ? 'まず、左の「' + rootName(S.roots[0]) + '」を押してください。クラスの数と、先に組を決めておく児童を確かめます。' :
      !np ? (S.makes.some(shown) ? 'つぎに、分け方を押してひな形を選び、右の青い枠を押してください。自動でクラス分けの案ができます。' : 'つぎに「＋ 分け方を作る」を押して、名前を付けてください。') : !seen ? '案ができました。案を押すと、中身を見て直せます。' :
      S.makes.length < 2 ? '別の分け方を試したくなったら、分け方の下の＋を押す。' : '';
    // ⊕（枝を足す）は、最初の案ができてから出す（初めの画面を軽くする）。同じ層の最後のノードの直下に小さく置き、親から破線の曲線でつなぐ
    var plus = np > 0 && !ro, PH = plus ? 30 : 0, PR = 12;
    var COL_W = 256, BX0 = 0, BX1 = 270, BX2 = BX1 + COL_W, BX3 = BX2 + COL_W, BX4 = BX3 + COL_W, BX5 = BX4 + COL_W;
    var X0 = 32, X1 = BX1 + Math.round((COL_W - 6 - NODE_W) / 2), X2 = BX2 + Math.round((COL_W - 6 - PLAN_W) / 2), Y0 = 104;
    var X3 = BX3 + Math.round((COL_W - 6 - PLAN_W) / 2), X4 = BX4 + Math.round((COL_W - 6 - PLAN_W) / 2), X5 = BX5 + Math.round((COL_W - 6 - PLAN_W) / 2);
    var HINTED = false, h = '', E2 = [], EP = [], y = Y0, firstPlan = true, adoptX = -1, adoptY = -1, decX = -1, decY = -1, lastRoot = 0;
    var decLetter = S.decision ? (String(S.decision.plan).match(/^(?:原案|調整|案)([A-Z])/) || [])[1] : null;
    var draftsOf = function (mid) { return S.plans.filter(function (p) { return p.make === mid && !p.parent; }); };
    var adjsOf = function (letter) { return S.plans.filter(function (p) { return p.parent === letter; }); };
    var nDraft = S.plans.filter(function (p) { return !p.parent; }).length, nAdj = S.plans.length - nDraft;
    S.roots.forEach(function (rt) {
      var rows = S.makes.filter(function (m) { return m.root === rt.id && shown(m); }).map(function (m) {
        var ds = draftsOf(m.id).map(function (d0) { var cs = adjsOf(d0.letter); return { p: d0, cs: cs, h: Math.max(1, cs.length) * ph }; });
        var bodyH = ds.length ? ds.reduce(function (a, d0) { return a + d0.h; }, 0) : ph;
        return { m: m, ds: ds, body: bodyH, h: bodyH + (plus && ds.length ? PH : 0) };
      });
      var y0 = y, curY = y0, mys = [];
      rows.forEach(function (r) { mys.push(curY + r.body / 2 - NODE_H / 2); curY += r.h; });
      var rootY = mys.length ? (mys[0] + mys[mys.length - 1]) / 2 : y0, lastMake = 0;
      var key = rt.id === 'g' ? 'rule' : 'r' + rt.id, nf = Object.keys(rootFix(rt)).length;
      if (!open) rootY = y0;
      h += tnode(key, X0, rootY, NODE_W, NODE_H, '<b>' + TIC.rule + App.esc(rootName(rt)) + '</b><small>' + rt.nc + 'クラス・固定 ' + nf + '人</small>' + GEAR, open ? '' : 'dash go');
      if (!open) { y = rootY + NODE_H + 40; return; }
      lastRoot = Math.max(lastRoot, rootY + NODE_H);
      if (!rows.length) { // まだ分け方が無い：破線の「＋ 分け方を作る」（押すと名前を付けて、設定の窓を開く）
        var am = S.makes.filter(function (m) { return m.root === rt.id; })[0], ay = rootY;
        if (am && !ro) {
          h += tnode('a' + am.id, X1, ay, NODE_W, NODE_H, '<b>＋ 分け方を作る</b><small>名前を付けて、ひな形を選びます</small>', 'dash' + (!np ? ' go' : ''));
          E2.push([X0 + NODE_W, rootY + NODE_H / 2, X1, ay + NODE_H / 2]);
          lastMake = ay + NODE_H; y = Math.max(y, ay + NODE_H + 20);
        }
      }
      rows.forEach(function (r) {
        var m = r.m, body = r.body, my = y + body / 2 - NODE_H / 2, d = makeDiff(m), nfx = Object.keys(m.fix).length;
        var pz = presetOf(m), sub = pz ? pz.name : '詳細設定で調整（' + d.length + 'つ）';
        lastMake = my + NODE_H;
        h += tnode('m' + m.id, X1, my, NODE_W, NODE_H, '<b>' + TIC.make + (m.id === 's' && m.name === '標準' && S.makes.length === 1 ? '分け方「標準」' : App.esc(m.name)) + '</b><small>' + sub + (nfx ? '・固定 ' + nfx + '人' : '') + '</small>' + GEAR, '');
        E2.push([X0 + NODE_W, rootY + NODE_H / 2, X1, my + NODE_H / 2]);
        if (!r.ds.length && !ro) {
          h += tnode('n' + m.id, X2, my, PLAN_W, NODE_H, '<b>＋ 原案を作る</b><small>押すと自動で組みます</small>', 'dash' + (!np ? ' go' : '') + (np >= MAX_PLANS ? ' off' : ''));
          E2.push([X1 + NODE_W, my + NODE_H / 2, X2, my + NODE_H / 2]);
        }
        var dy = y;
        r.ds.forEach(function (dr) {
          var p = dr.p, nh = many ? THIN_H : NODE_H, py = dy + dr.h / 2 - nh / 2, vv = planViol(p), go = !seen && firstPlan && !ro;
          var tag = (S.adopt === p.letter ? '<span class="tkb">仮決め</span>' : '');
          h += tnode('p' + p.letter, X2, py, PLAN_W, nh, '<b>' + TIC.plan + '原案' + App.esc(p.letter) + (p.name ? '「' + App.esc(p.name) + '」' : '') + tag + '</b><small>' + (vv.v ? '違反 ' + vv.v : '違反なし') + '</small>' + GEAR,
            'plan' + (many ? ' thin' : '') + (vv.v ? ' bad' : '') + (S.adopt === p.letter ? ' adopt' : '') + (go ? ' go' : ''));
          E2.push([X1 + NODE_W, my + NODE_H / 2, X2, py + nh / 2]);
          if (S.adopt === p.letter) { adoptX = X2 + PLAN_W; adoptY = py + nh / 2; }
          if (decLetter === p.letter) { decX = X2 + PLAN_W; decY = py + nh / 2; }
          firstPlan = false;
          // 4層：この原案から派生した調整案
          dr.cs.forEach(function (q, ci) {
            var qy = dy + ci * ph + (ph - nh) / 2, qv = planViol(q);
            var qtag = (S.adopt === q.letter ? '<span class="tkb">仮決め</span>' : '') + (q.edits ? '<span class="ted">手直し' + q.edits + '</span>' : '');
            h += tnode('p' + q.letter, X3, qy, PLAN_W, nh, '<b>' + TIC.plan + '調整' + App.esc(q.letter) + (q.name ? '「' + App.esc(q.name) + '」' : '') + qtag + '</b><small>' + (qv.v ? '違反 ' + qv.v : '違反なし') + '</small>' + GEAR,
              'plan' + (many ? ' thin' : '') + (qv.v ? ' bad' : '') + (S.adopt === q.letter ? ' adopt' : ''));
            E2.push([X2 + PLAN_W, py + nh / 2, X3, qy + nh / 2]);
            if (S.adopt === q.letter) { adoptX = X3 + PLAN_W; adoptY = qy + nh / 2; }
            if (decLetter === q.letter) { decX = X3 + PLAN_W; decY = qy + nh / 2; }
          });
          dy += dr.h;
        });
        if (plus && r.ds.length) { // この分け方で原案を足す
          var nh2 = many ? THIN_H : NODE_H, cx = X2 + PR + 2, cy = y + body - (ph - nh2) / 2 + PR + 8;
          EP.push([X1 + NODE_W, my + NODE_H / 2, cx - PR, cy]);
          h += '<button class="tplus" data-tplus="m' + m.id + '" style="left:' + (cx - PR) + 'px;top:' + (cy - PR) + 'px" title="「' + App.esc(m.name) + '」で原案を足す"' + (np >= MAX_PLANS ? ' disabled' : '') + ' aria-label="原案を足す">＋</button>';
        }
        y += r.h;
      });
      if (!ro && rows.length) { // この大枠に分け方を足す
        var cx0 = X1 + PR + 2, cy0 = lastMake + PR + 8;
        EP.push([X0 + NODE_W, rootY + NODE_H / 2, cx0 - PR, cy0]);
        h += '<button class="tplus" data-tplus="r' + rt.id + '" style="left:' + (cx0 - PR) + 'px;top:' + (cy0 - PR) + 'px" title="分け方を足す" aria-label="分け方を足す">＋</button>';
        y = Math.max(y, cy0 + PR + 8);
      }
      y = Math.max(y, rootY + NODE_H) + (multi ? 100 : 0);
    });
    if (open && !ro) { // 大枠を足す
      var cx1 = X0 + PR + 2, cy1 = lastRoot + PR + 8;
      h += '<button class="tplus" data-tplus="R" style="left:' + (cx1 - PR) + 'px;top:' + (cy1 - PR) + 'px" title="大枠を足す（組の数を変えて試す）" aria-label="大枠を足す">＋</button>';
      y = Math.max(y, cy1 + PR + 8);
    }
    // 5層（仮決定）・6層（本決定）：仮決めにした原案または調整案から右へ線が伸びる
    var AL = '', kY = decLetter ? decY : adoptY, kX = decLetter ? decX : adoptX;
    if (kY >= 0 && open) {
      var kl = decLetter || S.adopt, kp0 = S.plans.filter(function (q) { return q.letter === kl; })[0];
      var ktag = kp0 ? planTag(kp0) : '案' + kl;
      h += tnode('k', X4, kY - NODE_H / 2, PLAN_W, NODE_H, '<b>' + TIC.flag + App.esc(ktag) + '</b><small>' + (decLetter ? '仮決定から本決定へ' : '仮決定') + '</small>' + GEAR, 'kd');
      AL += '<path class="tadl' + (JUSTADOPT ? ' grow' : '') + '" pathLength="1" d="M' + kX + ' ' + kY + ' H' + X4 + '"/>';
      if (decLetter) {
        h += tnode('d', X5, kY - NODE_H / 2, PLAN_W, NODE_H, '<b>' + TIC.done + App.esc(ktag) + '</b><small>本決定（' + App.esc(String(S.decision.at).slice(5, 10).replace('-', '/')) + '）</small>' + GEAR, 'kd fin');
        AL += '<path class="tadl" pathLength="1" d="M' + (X4 + PLAN_W) + ' ' + kY + ' H' + X5 + '"/>';
      } else {
        var adm = !!(App.me && App.me.admin);
        h += tnode('d', X5, kY - NODE_H / 2, PLAN_W, NODE_H, '<b>本決定する…</b><small>' + (adm ? '押すと決定の確認' : '管理者だけができます') + '</small>', 'dash' + (adm && App.st.grade < 6 ? '' : ' off'));
        EP.push([X4 + PLAN_W, kY, X5, kY]);
      }
    } else if (np) {
      if (!nAdj) h += '<div class="tkhint" style="left:' + (X3 - 10) + 'px;top:' + (Y0 + 4) + 'px">原案を開いて<br>児童を入れ替えると<br>ここに調整案ができます</div>';
      h += '<div class="tkhint" style="left:' + (X4 - 16) + 'px;top:' + (Y0 + 4) + 'px">案を押して<br>「仮決めにする」と<br>ここへ線が伸びます</div>';
    }
    JUSTADOPT = false;
    var BX = [BX0, BX1, BX2, BX3, BX4, BX5, BX5 + COL_W];
    var BN = ['大枠の設定', '分け方', 'クラス分け原案' + (np ? '（全' + np + '/' + MAX_PLANS + '）' : ''), '案の調整' + (nAdj ? '（' + nAdj + '）' : ''), '仮決定', '本決定'];
    var bands = BN.map(function (n, k) {
      var w = k === BN.length - 1 ? 'max(' + (COL_W + 240) + 'px,calc(100% - ' + BX[k] + 'px))' : (BX[k + 1] - BX[k] - 6) + 'px';
      var cmpB = k === 2 && nDraft > 1 ? '<button class="btn tcmpb" id="tcmpDraft">並べて比べる</button>' : k === 3 && np > 1 && nAdj > 0 ? '<button class="btn tcmpb" id="tcmp">並べて比べる</button>' : '';
      return '<div class="tband b' + k + '" style="left:' + BX[k] + 'px;width:' + w + ';height:max(' + (y + 96) + 'px,100%)"><div class="tbh"' + (k === 2 && np ? ' title="原案と調整案を合わせた数（' + MAX_PLANS + 'まで）"' : '') + '>' + n + '</div>' + cmpB + '</div>';
    }).join('');
    var svg = '<svg class="tsvg" width="' + (X5 + PLAN_W + 140) + '" height="' + (y + 96) + '" aria-hidden="true">' + E2.map(function (e) {
      var mx = (e[0] + e[2]) / 2; return '<path d="M' + e[0] + ' ' + e[1] + ' C' + mx + ' ' + e[1] + ',' + mx + ' ' + e[3] + ',' + e[2] + ' ' + e[3] + '"/>';
    }).join('') + EP.map(function (e) { var mx = (e[0] + e[2]) / 2; return '<path class="tpe" d="M' + e[0] + ' ' + e[1] + ' C' + mx + ' ' + e[1] + ',' + mx + ' ' + e[3] + ',' + e[2] + ' ' + e[3] + '"/>'; }).join('') + AL + '</svg>';
    var foot = '';
    var op0 = App.$('tpanel'), st0 = op0 && !op0.hidden ? op0.scrollTop : 0, sg0 = App.$('tstage'), sx0 = sg0 ? [sg0.scrollLeft, sg0.scrollTop] : null, same = TSEL && TSEL === PANELSEL, dop0 = !!document.querySelector('.tpanel details.tw2[open]');
    App.$('main').innerHTML = renderTreeBar() + '<div class="tree' + (TSEL ? ' open' : '') + '"><div class="tstage" id="tstage">' + bands + svg + h + foot + '</div>' +
      (say ? '<div class="tsay" role="status">' + say + '</div>' : '') +
      '<aside class="tpanel' + (TSEL && !same ? ' enter' : '') + '" id="tpanel"' + (TSEL ? '' : ' hidden') + '>' + (TSEL ? panelHtml() : '') + '</aside></div>';
    // 描き直しても、同じノードの窓ならスクロールの位置を保つ（詳細設定のボタンを押すたびに上へ戻らないように）
    if (same && App.$('tpanel')) { if (dop0) keepDetails(); App.$('tpanel').scrollTop = st0; }
    if (sx0 && App.$('tstage')) { App.$('tstage').scrollLeft = sx0[0]; App.$('tstage').scrollTop = sx0[1]; }
    PANELSEL = TSEL;
    App.saveState(); App.paintTrial();
    // 縦に余る時は、ホイールで左右に動かす（右へ進むほど決定に近づく）
    var st = App.$('tstage');
    st.onwheel = function (e) { if (e.shiftKey || st.scrollWidth <= st.clientWidth || st.scrollHeight > st.clientHeight || !e.deltaY) return; st.scrollLeft += e.deltaY; e.preventDefault(); };
    if (TSCROLL != null) { st.scrollLeft = TSCROLL; } st.onscroll = function () { TSCROLL = st.scrollLeft; };
  }

  // ===== 右の欄 =====
  function grid2(s) { // 名前の左の2×2のマス：左上 赤＝問題行動／右上 黄＝保護者／左下 青＝学力／右下 黒＝長欠
    return '<span class="g22" aria-hidden="true">' + ['k3', 'k4', 'k1', 'k2'].map(function (k) {
      var at = C.ATTRS.filter(function (x) { return x.k === k; })[0];
      var v = s.a[k] | 0; // ＋（2段階目）は大きい四角：マスの内側の角を支点に外へ広げる（並びは崩さない）
      return '<i' + (v >= 2 ? ' class="b"' : '') + ' style="background:' + (v ? at.c : 'transparent') + '"></i>';
    }).join('') + '</span>';
  }
  // 案の組ごとの人数と、4項目（名前の左のマスと同じ色・同じ順）の人数を、1人1つの正方形の連なりで出す（特別支援学級の児童も交流級で数える）
  var BAR_KEYS = ['k3', 'k4', 'k1', 'k2'];
  function barAttrs() { return BAR_KEYS.map(function (k) { return C.ATTRS.filter(function (x) { return x.k === k; })[0]; }); }
  function classBars(p, sz) {
    var cnt = sz.map(function () { return [0, 0, 0, 0]; }), pl = sz.map(function () { return [0, 0, 0, 0]; }), at = barAttrs();
    S.P.kids.forEach(function (s, i) { BAR_KEYS.forEach(function (k, j) { var v = s.a[k] | 0; if (v) cnt[p.asg[i]][j]++; if (v >= 2) pl[p.asg[i]][j]++; }); });
    return sz.map(function (n, c) {
      return '<div class="tcls"><b>' + C.newClass(c) + '<small>' + n + '人</small></b><span class="tbars">' + cnt[c].map(function (v, j) {
        var q = pl[c][j], st = ' style="--c:' + at[j].c + ';background:' + at[j].c + '"'; // ＋（負担が明確に増える）の児童は大きい四角で先に並べる
        return '<span class="tbar" title="' + at[j].label + ' ' + v + '人' + (q ? '（うち＋ ' + q + '人）' : '') + '">' + new Array(q + 1).join('<i class="pl"' + st + '></i>') + new Array(v - q + 1).join('<i' + st + '></i>') + '</span>';
      }).join('') + '</span></div>';
    }).join('');
  }
  function barNote() { return '<p class="note">四角1つ＝1人（大きい四角＝＋）：' + barAttrs().map(function (x) { return x.label; }).join('・') + '（上から。名前の左のマスと同じ色）</p>'; }
  function sizesOf(p) { var sz = new Array(ncOf(p)).fill(0); for (var i = 0; i < p.asg.length; i++) sz[p.asg[i]]++; return sz; }
  // 案を並べて比べる：onlyDraft=true なら3層（原案）どうしのみ、false なら3層・4層のすべてを系統順に並べる
  function cmpDialog(onlyDraft) {
    var ordered = [];
    S.plans.filter(function (p) { return !p.parent; }).forEach(function (d0) {
      ordered.push(d0);
      if (!onlyDraft) S.plans.filter(function (q) { return q.parent === d0.letter; }).forEach(function (q) { ordered.push(q); });
    });
    if (!onlyDraft) S.plans.forEach(function (p) { if (ordered.indexOf(p) < 0) ordered.push(p); });
    var ttl = onlyDraft ? '原案どうしを並べて比べる' : '案を並べて比べる（原案・調整案すべて）';
    App.openDlg({
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg tcmp" role="dialog" aria-modal="true" aria-label="' + ttl + '"><h2>' + ttl + '</h2><div class="tcgrid">' + ordered.map(function (p) {
          var vv = planViol(p), layerCls = p.parent ? ' tcf-adj' : ' tcf-draft';
          var sub = makeOf(p).name + (p.parent ? '・原案' + p.parent + 'から' : '');
          return '<div class="tcf' + layerCls + (S.adopt === p.letter ? ' adopt' : '') + '" role="button" tabindex="0" data-tcp="' + p.letter + '"><div class="tch"><b>' + App.esc(planTag(p)) + (S.adopt === p.letter ? '<span class="tkb">仮決め</span>' : '') + '</b><small>' + App.esc(sub) + '</small><span class="' + (vv.v ? 'bad' : '') + '">' + (vv.v ? '違反 ' + vv.v : '違反なし') + '</span></div>' + classBars(p, sizesOf(p)) + '</div>';
        }).join('') + '</div>' + barNote() + '<div class="acts"><button class="btn" data-act="close">閉じる<kbd>Esc</kbd></button></div></div></div>';
      },
      click: function (t) { var x = t.closest('[data-tcp]'); if (!x) return false; App.closeDlg(); TSEL = 'p' + x.dataset.tcp; TSEEN[App.st.grade] = true; renderTree(); return true; },
      onOk: function () { App.closeDlg(); }
    });
  }
  // 固定の一覧の並び：見出しを押すたびに 問題行動 → 保護者 → 学力 → 長欠 → 現組の順 → … と変える（その項目の＋、印あり、なしの順。同じなら現組、出席番号）
  var KSORT = 0;
  function kidTable(cur, attr, nc) { // cur：児童ID → 組
    var esc = App.esc, at = KSORT ? barAttrs()[KSORT - 1] : null, oldOf = function (s) { return s.old < 0 ? 99 : s.old; };
    var row = function (i, cls) {
      var s = S.P.kids[i], v = s.id in cur ? cur[s.id] : -1;
      return '<tr' + (v >= 0 ? ' class="on"' : '') + '><td><span class="tkg" data-kc="' + s.id + '">' + grid2(s) + '</span></td><td>' + (cls ? '<span class="tkc">' + cls + '</span>' : '') + (s.no ? s.no + ' ' : '') + esc(s.name) + '</td><td><select ' + attr + '="' + s.id + '"' + (S.decision ? ' disabled' : '') + '><option value="-1">自動</option>' +
        Array.from({ length: nc }, function (_, c) { return '<option value="' + c + '"' + (v === c ? ' selected' : '') + '>' + C.newClass(c) + '</option>'; }).join('') + '</select>' + (v >= 0 ? '<span class="tlock" title="固定">🔒</span>' : '') + '</td></tr>';
    };
    var head = '<thead><tr class="tksh" data-ksort="1" role="button" tabindex="0" title="押すと並びを変える（問題行動→保護者→学力→長欠→現組）"><th>' + (at ? '<i class="tksq" style="background:' + at.c + '"></i>' : '') + '</th><th>名前<span class="tksl">並び：' + (at ? esc(at.label) + 'の多い順' : '現組の順') + ' ⇅</span></th><th>新しい組</th></tr></thead>';
    if (at) {
      var ix = S.P.kids.map(function (_, i) { return i; }).sort(function (x, y) {
        var a = S.P.kids[x], b = S.P.kids[y];
        return ((b.a[at.k] | 0) - (a.a[at.k] | 0)) || (oldOf(a) - oldOf(b)) || ((a.no || 999) - (b.no || 999));
      });
      return '<div class="ttw"><table class="tkid">' + head + '<tbody>' + ix.map(function (i) { var o = S.P.kids[i].old; return row(i, o < 0 ? '転入' : (o + 1) + '組'); }).join('') + '</tbody></table></div>';
    }
    var by = {};
    S.P.kids.forEach(function (s, i) { (by[oldOf(s)] = by[oldOf(s)] || []).push(i); });
    return '<div class="ttw"><table class="tkid">' + head + Object.keys(by).sort(function (a, b) { return a - b; }).map(function (k) {
      return '<tbody><tr class="tgh"><th colspan="3">' + (+k === 99 ? '転入' : (+k + 1) + '組') + '</th></tr>' + by[k].map(function (i) { return row(i, ''); }).join('') + '</tbody>';
    }).join('') + '</table></div>';
  }
  function ruleNow() { if (RULE) return RULE; var r = {}; App.st.data.pairs.forEach(function (q) { if (q.t === 'fix') r[q.a] = q.k | 0; }); return r; }
  function panelHtml() {
    var k = TSEL, esc = App.esc, ro = !!S.decision, h = '<button class="btn tx" id="tpx" aria-label="閉じる">×</button>';
    var rt = curRoot();
    if (rt) {
      var isG = rt.id === 'g', cur = rootFix(rt), lost = Object.keys(cur).filter(function (id) { return cur[id] >= rt.nc; }).length, dirty = isG && !!RULE, multi = S.roots.length > 1, nps = S.plans.filter(function (q) { return rootOf(q) === rt; }).length;
      h += '<h3>' + '大枠「' + esc(rootName(rt)) + '」' + '</h3><p class="note">組の数と、その下のどの分け方の案でも必ず守らせる固定です。組の数が決めきれない時は、下の＋で別の大枠（例：3組の場合）を足し、それぞれで核となる児童を散らします。</p>';
      h += '<div class="tr2"><b>組の数</b><button class="lv" data-rnc="-1"' + (rt.nc <= 2 || ro ? ' disabled' : '') + ' aria-label="組を減らす">−</button><span class="' + (rt.nc !== S.base ? 'chg' : '') + '">' + rt.nc + '組</span><button class="lv" data-rnc="1"' + (ro ? ' disabled' : '') + ' aria-label="組を増やす">＋</button></div>' +
        (lost ? '<p class="note bad">' + lost + '人の固定が、今は無い組を指しています（この大枠では効きません）。組を選び直してください。</p>' : '') +
        (nps ? '<p class="note">組の数を変えると、この大枠の作った案（' + nps + 'つ）は「違反」になります。作り直してください。</p>' : '');
      h += '<div class="tacts"><button class="btn" id="pairs"' + (ro ? ' disabled' : '') + '>つける・離す…</button></div>' +
        kidTable(cur, 'data-rfx', rt.nc) + '<p class="note">組の欄でキーを打つと次の児童へ進みます（a か 1＝A組、b か 2＝B組…、0＝自動、Enter・↓＝次、↑＝前）。マス：左上 赤＝問題行動／右上 黄＝保護者／左下 青＝学力しんどさ／右下 黒＝長欠・不登校。つける・離すは、どの大枠にも効きます。</p>';
      if (!ro) h += '<div class="tutil"><button class="pb" id="trcopy">写して別の大枠を作る</button><button class="pb" id="trren">名前を変える</button></div>' + (isG ? '' : '<button class="pb dz" id="trdel">この大枠と、その分け方・案を消す</button>');
    } else if (k[0] === 'm') {
      var m = S.makes.filter(function (x) { return 'm' + x.id === k; })[0]; if (!m) { TSEL = null; return ''; }
      var isStd = m.id === 's' || S.makes.filter(function (x) { return x.root === m.root; })[0] === m, def = E.defaultGen(), full = S.plans.length >= MAX_PLANS;
      h += '<h3>分け方「' + esc(m.name) + '」</h3><p class="note">' + 'ひな形を選んで「この分け方で案を作る」。変えても、作った案は変わりません。</p>';
      h += '<div class="tr2"><b>組の数</b>' + m.nc + '組<span class="note">（' + '大枠「' + esc(rootName(rootById(m.root))) + '」' + 'で決める）</span></div>';
      var pz = presetOf(m), fx = Object.keys(m.fix), diffs = pz ? [] : makeDiff(m);
      h += '<div class="tsec">分け方を選ぶ</div><div class="tpre">' + PRESETS.map(function (ps) {
        return '<button class="pb tps" data-mps="' + ps.k + '" aria-pressed="' + (pz === ps) + '"' + (ro ? ' disabled' : '') + '>' + ps.name + '<small>' + ps.note.replace(/最後の組/g, C.newClass(m.nc - 1)) + '</small></button>';
      }).join('') + '</div><p class="note tdiff" title="' + (diffs.length ? '詳細設定で変更：' + esc(diffs.join('・')) : '') + '">' + (pz ? 'ひな形：' + esc(pz.name) : '詳細設定で変更中（' + diffs.map(esc).join('・') + '）') + '</p>' +
        ((m.gen.w.acad | 0) > (def.w.acad | 0) && !S.P.kids.some(function (s) { return (s.a && s.a.tier | 0) >= 2; }) ? '<p class="note bad">この学年は点数・順位が入っていないため、学力の段は効きません（名簿の「名簿の管理 → 学力（点数・順位）」で入れます）。</p>' : '');
      h += '<details class="tw2"><summary><span>詳細設定' + (diffs.length ? '（変更 ' + diffs.length + '）' : '') + '</span><i class="tsw" aria-hidden="true"></i></summary>' +
        tiltTable(m, ro) + C.ATTRS.concat(C.EXTRA).map(function (x) {
        var v = m.gen.w[x.k] | 0, dv = def.w[x.k] | 0;
        return '<div class="tr2 wrow"><b class="' + (v !== dv ? 'chg' : '') + '" title="標準：' + C.LEVEL_NAMES[dv] + '">' + x.label + (v !== dv ? ' *' : '') + '</b><span class="lvs">' + C.LEVEL_NAMES.map(function (n, lv) {
          return '<button class="lv' + (lv === C.MUST ? ' must' : '') + (lv === dv ? ' def' : '') + '" data-mw="' + x.k + ':' + lv + '" aria-pressed="' + (v === lv) + '"' + (ro ? ' disabled' : '') + ' title="' + (lv === dv ? n + '（標準）' : n) + '">' + n + '</button>';
        }).join('') + '</span></div>';
      }).join('') + '<div class="tr2"><b>必ず守る条件</b><span class="toggles">' + C.HARD.map(function (x) {
        return '<button class="tg" data-mh="' + x.k + '" aria-pressed="' + !!m.gen.hard[x.k] + '"' + (ro ? ' disabled' : '') + '>' + x.label + '</button>';
      }).join('') + '</span></div>' +
        '<div class="tr2"><b>この分け方だけの固定</b>' + (fx.length ? fx.length + '人' : 'なし') + '</div><p class="note">組を選ぶと、この分け方の案でだけ、その組に置きます。キーでも選べます（a か 1＝A組…、0＝自動、Enter・↓＝次、↑＝前）。</p>' + kidTable(m.fix, 'data-mfx', m.nc) + '</details>';
      if (!ro) {
        h += '<button class="pb p" id="tmk"' + (full ? ' disabled' : '') + '>この分け方で案を作る</button>' +
          (full ? '<p class="note bad">案が' + MAX_PLANS + 'あります。新しく作るには、いらない案を消してください。</p>' : '') +
          '<div class="tutil"><button class="pb" id="tcopy">複製する</button><button class="pb" id="tren">名前を変える</button></div>' + (isStd ? '' : '<button class="pb dz" id="tdelm">この分け方と案を消す</button>');
      }
    } else if (k === 'k' || k === 'd') {
      var dl = decLetter0(), kl = dl || S.adopt, adm0 = !!(App.me && App.me.admin); if (!kl || (k === 'd' && !dl)) { TSEL = null; return ''; }
      h += '<h3>' + (k === 'k' ? '仮決定' : '本決定') + '：案' + esc(kl) + '</h3>';
      if (k === 'k') {
        h += '<p class="note">仮決めの案です。学年で確かめてから本決定にします。</p><button class="pb" id="tkopen">案' + esc(kl) + 'を開く</button>' +
          '<button class="pb" id="thand">引き継ぎ資料<small>伝えることがある児童だけを、新しい組ごとに出す</small></button>' +
          (dl ? '' : '<button class="pb" id="tkoff">仮決めをやめる</button>');
      } else {
        h += '<p class="note">本決定しました（' + esc(String(S.decision.at).slice(0, 10)) + '）。</p>' +
          '<button class="pb p" id="tcn"' + (adm0 ? '' : ' disabled') + '>組の番号を決める' + (adm0 ? '' : '<small>管理者だけができます</small>') + '</button>' +
          '<button class="pb" id="tfix">来年度の名簿で直す<small>児童の組・番号を一覧表で直す（Excelにも効きます）</small></button>' +
          '<button class="pb" id="thand">引き継ぎ資料<small>伝えることがある児童だけを、新しい組ごとに出す</small></button>' +
          '<button class="pb" id="txls">Excelで出す<small>次年度組編成</small></button><button class="pb" id="tkopen">案' + esc(kl) + 'を開く</button>';
      }
    } else {
      var pi = S.plans.findIndex(function (q) { return 'p' + q.letter === k; }), p = S.plans[pi]; if (!p) { TSEL = null; return ''; }
      var vv = planViol(p), mk = makeOf(p), ad = S.adopt === p.letter, adm = !!(App.me && App.me.admin), sz = sizesOf(p);
      h += '<h3>' + esc(mk.name) + 'の' + esc(planTag(p)) + (ad ? '<span class="tkb">仮決め</span>' : '') + '</h3><p class="note">' + esc(p.name || p.auto) + (p.parent ? '・原案' + esc(p.parent) + 'から調整' : '・自動生成の原案') + (p.edits ? '（手直し ' + p.edits + '回）' : '') + '</p>' +
        '<div class="tr2"><b>違反</b><span class="' + (vv.v ? 'bad' : '') + '">' + (vv.v ? vv.v + '件' : 'なし') + '</span>（偏り△ ' + vv.warn + '）</div>' +
        classBars(p, sz) + barNote() + (S.plans.length > 1 ? '<button class="pb" id="tcmp">ほかの案と並べて比べる</button>' : '');
      if (vv.v) h += '<p class="note bad">決まりに合わない児童がいます。「修正する」で直すか、作り直してください。</p>';
      h += '<div class="tsec">この案でできること</div>' +
        '<button class="pb p" id="tedit">' + (ro ? '中を見る' : p.parent ? '修正を続ける' : '修正する（調整案を作る）') + '<small>' + (ro ? '盤面を確認します' : p.parent ? '児童を入れ替える画面に進みます' : '児童を動かすと原案を残して「案の調整」に新しく作ります') + '</small></button>';
      if (!ro) {
        h += ad
          ? '<button class="pb adoptcta on" id="tadopt">✓ 仮決め中（押すと解除）</button>'
          : '<button class="pb adoptcta" id="tadopt">★ この案を仮決めにする<small>仮決めすると右の「仮決定」へ進み、本決定できます</small></button>';
        if (ad) h += '<button class="pb warnbtn" id="tdecide"' + (adm && App.st.grade < 6 ? '' : ' disabled') + '>本決定する…' + (adm ? '' : '<small>管理者だけができます</small>') + '</button>';
        h += '<button class="pb" id="tprt">印刷する（個人票）</button>';
        h += '<div class="tutil"><button class="pb" id="tdup"' + (S.plans.length >= MAX_PLANS ? ' disabled' : '') + '>この案を複製</button><button class="pb" id="tpren">名前を変える</button></div><button class="pb dz" id="tdelp">この案を消す</button>';
      } else {
        h += '<button class="pb" id="tprt">印刷する（個人票）</button>';
      }
    }
    return h;
  }
  function refreshPanel() { var el = App.$('tpanel'); if (el) { var st = el.scrollTop, d = el.querySelector('details.tw2'), op = d && d.open; el.innerHTML = panelHtml(); if (op) keepDetails(); el.scrollTop = st; } }
  function curRoot() { return TSEL === 'rule' ? S.roots[0] : TSEL && TSEL[0] === 'r' ? S.roots.filter(function (r) { return 'r' + r.id === TSEL; })[0] : null; }
  function newRoot(src) { // 大枠を写す：組の数は1つ減らした数から（増やすのは＋で）。固定は写す
    nameDialog('新しい大枠の名前', '', function (v) {
      var f = rootFix(src), r = { id: 'x' + Date.now().toString(36), name: v, nc: src.nc, fix: JSON.parse(JSON.stringify(f)) };
      var sm = S.makes.filter(function (x) { return x.root === src.id; })[0] || stdMake();
      S.roots.push(r); S.makes.push({ id: 'm' + Date.now().toString(36), name: '標準', root: r.id, nc: r.nc, gen: JSON.parse(JSON.stringify(sm.gen)), fix: {} });
      TSEL = 'r' + r.id; persist(); flush(); renderTree(); App.toast('大枠「' + v + '」を作りました。組の数を変え、核となる児童を固定してください');
    });
  }
  // 詳細設定：組×負担の項目のマス。押すたびに ふつう → 重く → 軽く と変わる（「A組の問題行動を重く」など）
  function tiltAt(g, c, k, nc) { var t = g.tilt || {}, v = 0; Object.keys(t).forEach(function (ks) { var i = +ks; if ((i < 0 ? nc + i : i) === c && t[ks][k]) v = t[ks][k]; }); return v; }
  function tiltTable(m, ro) {
    var at = barAttrs(), r = m.gen.tiltR || 1.6;
    return '<div class="tr2"><b>重い組・軽い組</b><span class="note">マスを押すと ふつう → 重く → 軽く</span></div><table class="ttl2"><tr><th></th>' +
      Array.from({ length: m.nc }, function (_, c) { return '<th>' + C.newClass(c) + '</th>'; }).join('') + '</tr>' + HVK.map(function (k, j) {
        return '<tr><th><i style="background:' + at[j].c + '"></i>' + at[j].label + '</th>' + Array.from({ length: m.nc }, function (_, c) {
          var v = tiltAt(m.gen, c, k, m.nc);
          return '<td><button class="tt' + (v > 0 ? ' up' : v < 0 ? ' dn' : '') + '" data-mtl="' + c + ':' + k + '"' + (ro ? ' disabled' : '') + ' aria-label="' + C.newClass(c) + ' ' + at[j].label + '">' + (v > 0 ? '重' : v < 0 ? '軽' : '・') + '</button></td>';
        }).join('') + '</tr>';
      }).join('') + '</table>' + (function () {
        var has = !!skewKey(m.gen);
        return '<div class="tr2' + (has ? '' : ' off') + '"><b>寄せ方</b><span class="lvs">' + [[1.3, '少し'], [1.6, '中'], [2, 'はっきり']].map(function (q) {
          return '<button class="lv" data-msr="' + q[0] + '" aria-pressed="' + (r === q[0]) + '"' + (ro || !has ? ' disabled' : '') + '>' + q[1] + '</button>';
        }).join('') + '</span></div>';
      })();
  }
  function setTilt(m, c, k) { // 後ろから数える指定（-1）も、押した組の番号に直してから回す
    var nc = m.nc, v = tiltAt(m.gen, c, k, nc), nv = v === 0 ? 1 : v > 0 ? -1 : 0, t = {};
    Object.keys(m.gen.tilt || {}).forEach(function (ks) { var i = +ks; i = i < 0 ? nc + i : i; Object.keys(m.gen.tilt[ks]).forEach(function (kk) { if (m.gen.tilt[ks][kk]) (t[i] = t[i] || {})[kk] = m.gen.tilt[ks][kk]; }); });
    t[c] = t[c] || {}; if (nv) t[c][k] = nv; else delete t[c][k];
    // ひな形と同じ形なら、最後の組は「-1」で持つ（組の数を変えても最後の組に付いていく）
    var out = {}; Object.keys(t).forEach(function (i) { if (Object.keys(t[i]).length) out[+i === nc - 1 && +i > 0 ? '-1' : i] = t[i]; });
    if (Object.keys(out).length) m.gen.tilt = out; else delete m.gen.tilt;
  }
  function keepDetails() { var d = document.querySelector('.tpanel details.tw2'); if (d) d.open = true; } // 詳細設定で変えた後は畳まない
  function curMake() { return S.makes.filter(function (x) { return 'm' + x.id === TSEL; })[0]; }
  function curPlanIdx() { return S.plans.findIndex(function (q) { return 'p' + q.letter === TSEL; }); }

  var MAKE_NAME_PICKS = [
    { name: '標準', k: 'std' },
    { name: '問題行動重視', k: 'k3' },
    { name: '保護者重視', k: 'k4' },
    { name: '学力重視', k: 'acad' },
    { name: '重い組あり', k: 'hv' },
    { name: '軽い組あり', k: 'lt' }
  ];
  function genForMakeName(name) {
    var hit = MAKE_NAME_PICKS.filter(function (x) { return x.name === name; })[0];
    var pk = hit ? hit.k : /問題行動/.test(name) ? 'k3' : /保護者/.test(name) ? 'k4' : /学力/.test(name) ? 'acad' : /重い/.test(name) && /軽い/.test(name) ? 'lh' : /重い/.test(name) ? 'hv' : /軽い/.test(name) ? 'lt' : 'std';
    var ps = PRESETS.filter(function (q) { return q.k === pk; })[0] || PRESETS[0];
    return presetGen(ps);
  }
  function nameDialog(title, val, run, isMake) {
    App.openDlg({
      focus: 'tnm',
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="' + title + '" style="max-width:480px"><h2>' + title + '</h2>' +
          '<input type="text" id="tnm" maxlength="20" value="' + App.esc(val) + '" placeholder="' + (isMake ? '自由入力（空欄で Enter →「標準」）' : '') + '" style="width:100%;box-sizing:border-box">' +
          (isMake ? '<div class="tnpicks" aria-label="名前案">' + MAKE_NAME_PICKS.map(function (x) { return '<button type="button" class="tnpick" data-tnpick="' + App.esc(x.name) + '">' + App.esc(x.name) + '</button>'; }).join('') + '</div><div class="note">候補を選ぶと、名前に合わせた初期設定が自動で入ります。空欄のまま Enter を押すと「標準」になります。</div>' : '<div class="note">例：3組にした場合、案A（手直し版）</div>') +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn primary" data-act="ok">決める<kbd>Enter</kbd></button></div></div></div>';
      },
      click: function (t) {
        var p = t.closest('[data-tnpick]');
        if (!p) return false;
        var inp = App.$('tnm'); if (inp) { inp.value = p.dataset.tnpick; inp.focus(); }
        return true;
      },
      onOk: function () {
        var v = App.$('tnm').value.trim();
        if (!v && isMake) v = '標準';
        if (!v) { App.toast('名前を入れてください'); return; }
        App.closeDlg(); run(v);
      }
    });
  }
  function saveRule() {
    var cur = RULE, grade = App.st.grade; if (!cur) return;
    var list = App.st.data.pairs.filter(function (q) { return q.t !== 'fix' || q.a in cur && cur[q.a] === (q.k | 0); }).map(function (q) { return JSON.parse(JSON.stringify(q)); });
    Object.keys(cur).forEach(function (id) { if (!list.some(function (q) { return q.t === 'fix' && q.a === id; })) list.push({ t: 'fix', a: id, k: cur[id], memo: '' }); });
    var data = serialize(), meta = serializeMeta(); pend = null; PN = 0;
    KEEP = { view: S.view, letter: S.plans[S.active] && S.plans[S.active].letter };
    App.save(function () { return App.pf().savePlans(grade, data, meta).then(function () { return App.pf().savePairs(grade, list); }); })
      .then(function () { RULE = null; return App.reload(); }).then(function () { App.toast('固定を保存しました'); });
  }

  // 全体図の操作。押したものを扱ったら true
  function decLetter0() { return S.decision ? (String(S.decision.plan).match(/^(?:原案|調整|案)([A-Z])/) || [])[1] : null; }
  function treeClick(t) {
    var x;
    if (t.closest('[data-ksort]')) { var dop = document.querySelector('.tpanel details.tw2'), op = dop && dop.open, st0 = App.$('tpanel').scrollTop; KSORT = (KSORT + 1) % 5; refreshPanel(); if (op) keepDetails(); App.$('tpanel').scrollTop = st0; return true; }
    if (!t.closest('[data-tn]')) LASTTN.key = null; // 間にほかを押したら、2回押しに数えない
    if ((x = t.closest('[data-tn]'))) {
      var key = x.dataset.tn;
      if (key[0] === 'a') { var am2 = S.makes.filter(function (m) { return m.id === key.slice(1); })[0]; if (am2) nameDialog('分け方の名前', '', function (v) { am2.name = v; am2.made = true; am2.gen = genForMakeName(v); TSEL = 'm' + am2.id; persist(); flush(); renderTree(); App.toast('分け方「' + v + '」を作りました。内容を確認して「この分け方で案を作る」を押してください'); }, true); return true; }
      if (key[0] === 'n') { if (!x.classList.contains('off')) makePlan(S.makes.filter(function (m) { return m.id === key.slice(1); })[0]); else App.toast('案は' + MAX_PLANS + 'までです'); return true; }
      if (key === 'd' && !decLetter0()) { if (x.classList.contains('off')) { App.toast('本決定は管理者だけができます'); return true; } var ai2 = S.plans.findIndex(function (q) { return q.letter === S.adopt; }); if (ai2 >= 0) { S.active = ai2; syncNc(); decideDialog(); } return true; }
      if (key[0] === 'p') TSEEN[App.st.grade] = true;
      if (key === 'rule') TOPEN[App.st.grade] = true;
      // 同じノードを素早く2回押す＝名前を変える（1回目で描き直すので、ブラウザのダブルクリックは届かない）
      var now = Date.now(), dbl = LASTTN.key === key && now - LASTTN.t < 450; LASTTN = { key: dbl ? null : key, t: now };
      TSEL = key; renderTree();
      if (dbl) { var rb = document.querySelector('.tpanel #trren, .tpanel #tren, .tpanel #tpren'); if (rb && !rb.disabled) rb.click(); }
      return true;
    }
    if (t.closest("#tpx")) { TSEL = null; renderTree(); return true; }
    if (t.closest('#truleSave')) { flush(); return true; }
    if (t.closest('#tcmpDraft')) { cmpDialog(true); return true; }
    if (t.closest('#tcmp')) { cmpDialog(false); return true; }
    if (TSEL === 'k' || TSEL === 'd') {
      var dl0 = decLetter0(), ki = S.plans.findIndex(function (q) { return q.letter === (dl0 || S.adopt); });
      if (ki >= 0) { S.active = ki; syncNc(); }
      if (t.closest('#tkopen')) { TSEL = 'p' + S.plans[ki].letter; renderTree(); return true; }
      if (t.closest('#thand')) { if (dl0) App.handover(App.st.data.fy + 1, null); else handoverPlan(S.plans[ki]); return true; } // 本決定の後は、直した組・番号で出す
      if (t.closest('#tkoff')) { S.adopt = null; TSEL = null; persist(); flush(); renderTree(); App.toast('仮決めをやめました'); return true; }
      if (t.closest('#tcn')) { namesDialog(); return true; }
      if (t.closest('#txls')) { exportExcel(); return true; }
      if (t.closest('#tfix')) { App.st.openBulk = true; App.go('roster'); return true; }
    }
    if ((x = t.closest('[data-tplus]'))) {
      var tp = x.dataset.tplus;
      if (tp === 'R') newRoot(S.roots[0]);
      else if (tp[0] === 'r') { var rid = tp.slice(1), sm = S.makes.filter(function (x) { return x.root === rid; })[0] || stdMake(); nameDialog('新しい分け方の名前', '', function (v) { var n = { id: 'm' + Date.now().toString(36), name: v, made: true, root: sm.root, nc: sm.nc, gen: genForMakeName(v), fix: JSON.parse(JSON.stringify(sm.fix)) }; S.makes.push(n); TSEL = 'm' + n.id; persist(); flush(); renderTree(); App.toast('「' + v + '」を作りました。名前に合わせた初期設定が入っています'); }, true); }
      else makePlan(S.makes.filter(function (m) { return 'm' + m.id === tp; })[0]);
      return true;
    }
    var m = curMake(), pi = curPlanIdx(), p = S.plans[pi], rt = curRoot();
    if (rt) {
      if ((x = t.closest('[data-rnc]'))) {
        rt.nc = Math.min(C.MAX_CLASSES, Math.max(2, rt.nc + +x.dataset.rnc)); syncMakes();
        if (rt.id !== 'g') Object.keys(rt.fix).forEach(function (id) { if (rt.fix[id] >= rt.nc) delete rt.fix[id]; });
        S.makes.forEach(function (q) { if (q.root === rt.id) Object.keys(q.fix).forEach(function (id) { if (q.fix[id] >= q.nc) delete q.fix[id]; }); });
        S.ckey = null; syncNc(); persist(); renderTree(); return true;
      }
      if (t.closest('#trcopy')) { newRoot(rt); return true; }
      if (t.closest('#trren')) { nameDialog('大枠の名前', rootName(rt), function (v) { rt.name = v; persist(); flush(); renderTree(); }); return true; }
      if (t.closest('#trdel')) {
        var ps0 = S.plans.filter(function (q) { return rootOf(q) === rt; });
        confirmDialog('大枠「' + App.esc(rootName(rt)) + '」を消す', '<div class="warnbox">この大枠を削除すると、これより右にある分け方・原案・調整案（計' + ps0.length + 'つ）および仮決定もすべて消失します。元に戻せません。</div>', '消す', '消す', function () {
          S.plans = S.plans.filter(function (q) { return ps0.indexOf(q) < 0; }); S.makes = S.makes.filter(function (q) { return q.root !== rt.id; }); S.roots = S.roots.filter(function (q) { return q !== rt; });
          if (S.adopt && !S.plans.some(function (q) { return q.letter === S.adopt; })) S.adopt = null;
          S.active = 0; TSEL = null; S.ckey = null; persist(); flush(); renderTree();
        });
        return true;
      }
    }
    if (m) {
      if ((x = t.closest('[data-mps]'))) { var ps = PRESETS.filter(function (q) { return q.k === x.dataset.mps; })[0]; m.gen = presetGen(ps); persist(); renderTree(); return true; }
      if ((x = t.closest('[data-mtl]'))) { var tq = x.dataset.mtl.split(':'); setTilt(m, +tq[0], tq[1]); persist(); renderTree(); keepDetails(); return true; }
      if ((x = t.closest('[data-msr]'))) { m.gen.tiltR = +x.dataset.msr; persist(); renderTree(); keepDetails(); return true; }
      if ((x = t.closest('[data-mw]'))) { var q = x.dataset.mw.split(':'); m.gen.w[q[0]] = +q[1]; persist(); renderTree(); keepDetails(); if (+q[1] === C.MUST) App.toast(C.MUST_WARN); return true; }
      if ((x = t.closest('[data-mh]'))) { m.gen.hard[x.dataset.mh] = !m.gen.hard[x.dataset.mh]; persist(); renderTree(); keepDetails(); return true; }
      if (t.closest('#tmk')) { makePlan(m); return true; }
      if (t.closest('#tcopy')) {
        nameDialog('複製する分け方の名前', m.name === '標準' ? '' : m.name + 'の複製', function (v) {
          var n = { id: 'm' + Date.now().toString(36), name: v, made: true, root: m.root, nc: m.nc, gen: JSON.parse(JSON.stringify(m.gen)), fix: JSON.parse(JSON.stringify(m.fix)) };
          S.makes.push(n); TSEL = 'm' + n.id; persist(); flush(); renderTree(); App.toast('「' + v + '」を複製しました。重みや組の数を変えて、案を作ってください');
        }); // 複製は元の設定を写すので、名前案（初期設定つき）は出さない
        return true;
      }
      if (t.closest('#tren')) { nameDialog('分け方の名前', m.name, function (v) { m.name = v; persist(); flush(); renderTree(); }); return true; } // 名前を変えるだけ（設定は変えない）
      if (t.closest('#tdelm')) {
        var ps = S.plans.filter(function (q) { return q.make === m.id; });
        confirmDialog('分け方「' + App.esc(m.name) + '」を消す', '<div class="warnbox">この分け方を削除すると、これより右にある原案・調整案（計' + ps.length + 'つ）および仮決定もすべて消失します。元に戻せません。</div>', '消す', '消す', function () {
          S.plans = S.plans.filter(function (q) { return q.make !== m.id; }); S.makes = S.makes.filter(function (q) { return q !== m; });
          if (S.adopt && !S.plans.some(function (q) { return q.letter === S.adopt; })) S.adopt = null;
          S.active = 0; TSEL = null; persist(); flush(); renderTree();
        });
        return true;
      }
    }
    if (p) {
      if (t.closest('#tedit')) { TSEEN[App.st.grade] = true; selectPlan(pi); return true; }
      if (t.closest('#tprt')) { S.active = pi; syncNc(); printCards(); return true; }
      if (t.closest('#tadopt')) { var was = S.adopt === p.letter; S.adopt = was ? null : p.letter; JUSTADOPT = !was; persist(); flush(); renderTree(); App.toast(was ? '仮決めをやめました' : '案' + p.letter + 'を仮決めにしました'); return true; }
      if (t.closest('#tdecide')) { S.active = pi; syncNc(); decideDialog(); return true; }
      if (t.closest('#tdup')) { S.active = pi; S.view = 'tree'; dup(); return true; }
      if (t.closest('#tpren')) { renameDialog(pi); return true; }
      if (t.closest('#tdelp')) { delDialog(pi); return true; }
    }
    if (TSEL && t.closest('#tstage') && !t.closest('button,a,input,select,summary')) { TSEL = null; renderTree(); return true; }
    return false;
  }
  // 固定の表：組の欄で文字を打つと、その組にして次の児童へ。a・Ａ・ａ・1・１ はどれも A 組。0・-・Delete は「自動」。Enter・↓ で次、Shift+Enter・↑ で前
  // 日本語入力がオンの時は key が「Process」になるので、押したキーの場所（code）で読む
  function fixKey(e) {
    var t = e.target; if (!t || !t.matches || !t.matches('.tpanel select[data-rfx], .tpanel select[data-mfx]') || e.ctrlKey || e.metaKey || e.altKey) return;
    var attr = t.dataset.rfx ? 'data-rfx' : 'data-mfx', id = t.getAttribute(attr), all = [].slice.call(document.querySelectorAll('.tpanel select[' + attr + ']'));
    var at = all.indexOf(t), go = function (d) { var n = all[at + d]; if (!n) return; var nid = n.getAttribute(attr); setTimeout(function () { var x = document.querySelector('.tpanel select[' + attr + '="' + nid + '"]'); if (x && !App.dlg) { x.focus(); x.scrollIntoView({ block: 'nearest' }); } }, 0); };
    if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? -1 : 1); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); go(e.key === 'ArrowDown' ? 1 : -1); return; } // 矢印は組を変えずに上下の児童へ（選ぶ欄の既定の「組が変わる」を止める）
    var k = String(e.key === 'Process' || e.key === 'Unidentified' ? (e.code || '').replace(/^Key|^Digit|^Numpad/, '') : e.key).normalize('NFKC').toUpperCase(), v = null;
    if (/^[A-Z]$/.test(k)) v = k.charCodeAt(0) - 65;
    else if (/^[1-9]$/.test(k)) v = +k - 1;
    else if (k === '0' || k === '-' || k === 'MINUS' || k === 'DELETE' || k === 'BACKSPACE') v = -1;
    if (v === null) return;
    e.preventDefault();
    if (!t.querySelector('option[value="' + v + '"]')) { App.toast('その組はありません（' + (all.length ? t.options.length - 1 : 0) + '組まで）'); return; }
    if (+t.value !== v) { t.value = String(v); KEYCHG = true; t.dispatchEvent(new Event('change', { bubbles: true })); KEYCHG = false; }
    go(1);
  }
  document.addEventListener('keydown', fixKey, true);
  // 選ぶ欄を開いて（クリック・Enter）組を選んだ時は、キーが窓に届かないので、変わったあとで次の児童の欄へ移る
  var KEYCHG = false;
  function nextFix(attr, id) {
    var all = [].slice.call(document.querySelectorAll('.tpanel select[' + attr + ']')).map(function (x) { return x.getAttribute(attr); }), i = all.indexOf(id), nid = all[i + 1];
    setTimeout(function () { var x = nid && document.querySelector('.tpanel select[' + attr + '="' + nid + '"]'); if (x && !App.dlg) { x.focus(); x.scrollIntoView({ block: 'nearest' }); } }, 0);
  }
  function treeChange(t) {
    if ((t.dataset.rfx || t.dataset.mfx) && !KEYCHG) nextFix(t.dataset.rfx ? 'data-rfx' : 'data-mfx', t.dataset.rfx || t.dataset.mfx);
    if (t.dataset.rfx) {
      var rt = curRoot(); if (!rt) return true;
      var r = Object.assign({}, rootFix(rt)), v = +t.value; if (v < 0) delete r[t.dataset.rfx]; else r[t.dataset.rfx] = v;
      if (rt.id === 'g') RULE = r; else rt.fix = r;
      S.ckey = null; S.ctxs = {}; syncNc(); persist(); renderTree();
      return true;
    }
    if (t.dataset.mfx) { var m = curMake(); if (!m) return true; var v2 = +t.value; if (v2 < 0) delete m.fix[t.dataset.mfx]; else m.fix[t.dataset.mfx] = v2; persist(); renderTree(); keepDetails(); return true; }
    return false;
  }

  // 盤面で、固定した児童を別の組へ動かす時：決まりを変えるか確かめる
  function fixHits(changes) {
    var p = S.plans[S.active], m = makeOf(p), out = [];
    changes.forEach(function (c) {
      var s = S.P.kids[c[0]];
      S.P.pairs.forEach(function (q) { if (q.t === 'fix' && q.i === c[0] && q.k !== c[1]) out.push({ i: c[0], k: c[1], rule: true, name: s.name, was: q.k }); });
      if (s.id in m.fix && m.fix[s.id] !== c[1]) out.push({ i: c[0], k: c[1], rule: false, name: s.name, was: m.fix[s.id] });
    });
    return out;
  }
  function guardFix(changes, go) {
    var hits = fixHits(changes); if (!hits.length) { go(); return; }
    var rule = hits.some(function (x) { return x.rule; }), m = makeOf(S.plans[S.active]);
    App.openDlg({
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="固定した児童" style="max-width:560px"><h2>' + (rule ? '大枠「' + App.esc(rootName(rootOf(S.plans[S.active]))) + '」の固定を変えますか' : '分け方「' + App.esc(m.name) + '」の固定を変えますか') + '</h2>' +
          '<ul>' + hits.map(function (x) { return '<li>' + App.esc(x.name) + '：' + C.newClass(x.was) + 'に固定 → ' + C.newClass(x.k) + '</li>'; }).join('') + '</ul>' +
          (rule ? '<p>決まりを変えると、ほかの案に違反が出ます。</p>' : '') +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn" data-act="keep">固定はそのまま動かす（違反になる）</button><button class="btn primary" data-act="ok">固定も変えて動かす</button></div></div></div>';
      },
      click: function (t) { if (t.closest('[data-act="keep"]')) { App.closeDlg(); go(); return true; } return false; },
      onOk: function () {
        App.closeDlg(); go();
        hits.forEach(function (x) { if (!x.rule) m.fix[S.P.kids[x.i].id] = x.k; });
        var rt = rootOf(S.plans[S.active]);
        if (rule && rt.id !== 'g') { hits.forEach(function (x) { if (x.rule) rt.fix[S.P.kids[x.i].id] = x.k; }); S.ckey = null; syncNc(); persist(); }
        else if (rule) { RULE = Object.assign({}, ruleNow()); hits.forEach(function (x) { if (x.rule) RULE[S.P.kids[x.i].id] = x.k; }); saveRule(); }
        else { persist(); }
      }
    });
  }
