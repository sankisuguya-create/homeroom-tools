/* クラス分け：全体図（学年の決まり → 作り方 → 案 の樹形図）。screens/split.js の中に差し込まれる（同じ閉じた範囲の変数を使う）。単独では動かない
 * 初めて開いた人に1手ずつ覚えてもらうため、使うにつれて木が伸びる。押したノードの中身と操作は右の欄に出す。 */
  var JUSTADOPT = false, TSCROLL = null; // 仮決めにした直後だけ線を伸ばして見せる／左右の位置を保つ
  var MAX_PLANS = 10; // 1つの学年で持てる案の数（画面に明記し、超えて作らせない）
  var TSEL = null;    // 全体図で選んでいるノード：'rule' | 'm<作り方のid>' | 'p<案の字>'（読み込み直しても保つ）
  var TSEEN = {};     // 学年 → 案を一度開いた（「案を押す」の案内を消す）
  var RULE = null;    // 学年の決まりの書きかけ：児童ID → 組（保存するまで手元に持つ）

  // ===== 作り方：重み・組の数・この作り方だけの固定を持つ。「標準」は消せない =====
  function stdMake() { return S.makes[0]; }
  function makeOf(p) { return S.makes.filter(function (m) { return m.id === p.make; })[0] || stdMake(); }
  function sameGen(a, b) { return JSON.stringify(a.w) === JSON.stringify(b.w) && JSON.stringify(a.hard) === JSON.stringify(b.hard); }
  // 読み込み：作り方を戻し、作り方を持たない古い案は、重みと組の数が同じ作り方の下へ（無ければ「移行n」を作る）
  function loadMakes(meta) {
    var std = { id: 's', name: '標準', nc: S.base, gen: E.defaultGen(), fix: {} };
    S.makes = [std];
    ((meta && meta.makes) || []).forEach(function (m) {
      var x = { id: String(m.id), name: String(m.name || ''), nc: Math.min(C.MAX_CLASSES, Math.max(2, m.nc | 0 || S.base)), gen: m.gen || E.defaultGen(), fix: {} };
      Object.keys(m.fix || {}).forEach(function (id) { if (id in S.idx) x.fix[id] = m.fix[id] | 0; });
      if (x.id === 's') { x.name = '標準'; S.makes[0] = x; } else S.makes.push(x);
    });
    var n = 0;
    S.plans.forEach(function (p) {
      if (p.make && S.makes.some(function (m) { return m.id === p.make; })) return;
      var hit = S.makes.filter(function (m) { return m.nc === p.nc && sameGen(m.gen, p.gen); })[0];
      if (!hit) { n++; hit = { id: 'm' + Date.now().toString(36) + n, name: '移行' + n, nc: p.nc, gen: JSON.parse(JSON.stringify(p.gen)), fix: {} }; S.makes.push(hit); }
      p.make = hit.id;
    });
    S.adopt = meta && meta.adopt && S.plans.some(function (p) { return p.letter === meta.adopt; }) ? meta.adopt : null;
  }
  function serializeMeta() {
    return { makes: S.makes.map(function (m) { return { id: m.id, name: m.name, nc: m.nc, gen: m.gen, fix: m.fix }; }), adopt: S.adopt };
  }
  function makeDiff(m) {
    var d = [], s = E.defaultGen();
    if (m.nc !== S.base) d.push('組の数');
    C.ATTRS.concat(C.EXTRA).forEach(function (x) { if ((m.gen.w[x.k] | 0) !== (s.w[x.k] | 0)) d.push(x.label); });
    C.HARD.forEach(function (h) { if (!m.gen.hard[h.k] !== !s.hard[h.k]) d.push(h.label); });
    return d;
  }
  function fixMap(m) { var r = new Map(); Object.keys(m.fix).forEach(function (id) { if (id in S.idx && m.fix[id] < m.nc) r.set(S.idx[id], m.fix[id]); }); return r; }
  // 案の違反：学年の決まり・つける離す・上限など（Engine）＋その作り方だけの固定に合わない児童
  function planViol(p) {
    var a = E.analyze(ctxOf(p), p.asg), m = makeOf(p), v = a.bad.length;
    Object.keys(m.fix).forEach(function (id) { if (id in S.idx && p.asg[S.idx[id]] !== m.fix[id]) v++; });
    return { v: v, warn: a.warn.length };
  }
  function makePlan(m) {
    if (S.decision) return null;
    if (S.plans.length >= MAX_PLANS) { App.toast('案は' + MAX_PLANS + 'までです。いらない案を消してから作ってください'); return null; }
    var gen = JSON.parse(JSON.stringify(m.gen)); gen.nc = m.nc;
    var r = addGenerated(gen, fixMap(m), null);
    r.p.make = m.id; S.view = 'tree'; TSEL = 'p' + r.p.letter;
    render(); persist(); flush(); deal();
    App.toast('「' + m.name + '」で案' + r.p.letter + 'を作りました');
    return r.p;
  }

  // ===== 描画 =====
  // ノードの頭のアイコン（決まり＝鍵、作り方＝つまみ、案＝組の列）と、右下の歯車（押すと設定・操作が右に出る）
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
    return '<div class="bar"><button class="btn trial"></button><button class="btn" data-go="menu" title="メニューに戻る">← ' + g.CONFIG.gradeLabel(App.st.grade) + '</button><b class="ttl">クラス分け</b>' +
      '<span class="hint"></span><button class="btn' + (pend ? ' primary' : '') + '" id="ssave"' + (pend ? '' : ' disabled') + '>' + (pend ? '保存（' + PN + '件）' : '保存済み') + '</button><span class="save" id="save2" aria-live="polite"></span>' +
      (S.decision ? '<span class="decided">決定済み（' + App.esc(S.decision.plan) + '）</span>' : '') + '</div>';
  }
  function renderTree() {
    var np = S.plans.length, nf = S.P.pairs.filter(function (q) { return q.t === 'fix'; }).length, ro = !!S.decision;
    var many = np > 6, ph = many ? THIN_H + 10 : NODE_H + 20, seen = TSEEN[App.st.grade];
    var say = ro ? 'クラス替えは決定しました。案を押すと中身を見られます。' : !np ? 'まず、右の青い枠を押してください。自動でクラス分けの案ができます。' : !seen ? '案ができました。案を押すと、中身を見て直せます。' :
      S.makes.length < 2 ? '別の作り方を試したくなったら、作り方を押して「写して試す」。' : '';
    // ⊕（枝を足す）は、最初の案ができてから出す（初めの画面を軽くする）。親から下へ伸ばした線の先に置く
    var plus = np > 0 && !ro, PH = plus ? 30 : 0, PR = 12, lastMake = 0; // ⊕は同じ層の最後のノードの直下に小さく置き、親から破線の曲線でつなぐ
    var rows = S.makes.map(function (m) { var ps = S.plans.filter(function (p) { return p.make === m.id; }); return { m: m, ps: ps, h: Math.max(1, ps.length) * ph + (plus && ps.length ? PH : 0) }; });
    var X0 = 34, X1 = X0 + NODE_W + 70, X2 = X1 + NODE_W + 70, Y0 = 100;
    var tot = rows.reduce(function (a, r) { return a + r.h; }, 0), rootY = Y0 + Math.max(0, tot / 2 - NODE_H / 2);
    var h = '', E2 = [], EP = [], y = Y0, firstPlan = true, adoptY = -1, decY = -1, X3 = X2 + PLAN_W + 70, X4 = X3 + PLAN_W + 70;
    var decLetter = S.decision ? (String(S.decision.plan).match(/^案([A-Z])/) || [])[1] : null;
    h += tnode('rule', X0, rootY, NODE_W, NODE_H, '<b>' + TIC.rule + '学年の決まり</b><small>手で決めた児童 ' + nf + '人</small>' + GEAR, '');
    rows.forEach(function (r) {
      var m = r.m, body = Math.max(1, r.ps.length) * ph, my = y + body / 2 - NODE_H / 2, d = makeDiff(m), nfx = Object.keys(m.fix).length;
      var sub = m.id === 's' ? m.nc + '組' : d.length ? '標準との差 ' + d.length + 'つ' : '標準と同じ';
      lastMake = my + NODE_H;
      h += tnode('m' + m.id, X1, my, NODE_W, NODE_H, '<b>' + TIC.make + (m.id === 's' && rows.length === 1 ? '作り方「標準」' : App.esc(m.name)) + '</b><small>' + sub + (nfx ? '・固定 ' + nfx + '人' : '') + '</small>' + GEAR, '');
      E2.push([X0 + NODE_W, rootY + NODE_H / 2, X1, my + NODE_H / 2]);
      if (!r.ps.length) {
        if (!ro) {
          h += tnode('n' + m.id, X2, my, PLAN_W, NODE_H, '<b>＋ 案を作る</b><small>押すと自動で組みます</small>', 'dash' + (!np ? ' go' : '') + (np >= MAX_PLANS ? ' off' : ''));
          E2.push([X1 + NODE_W, my + NODE_H / 2, X2, my + NODE_H / 2]);
          if (!np) h += '<div class="thint" style="left:' + (X2 + 8) + 'px;top:' + (my + NODE_H + 8) + 'px">↑ ここを押す</div>';
        }
      }
      r.ps.forEach(function (p, i) {
        var nh = many ? THIN_H : NODE_H, py = y + i * ph + (ph - nh) / 2, vv = planViol(p), go = !seen && firstPlan && !ro;
        var tag = (S.adopt === p.letter ? '<span class="tkb">仮決め</span>' : '') + (p.edits ? '<span class="ted">手直し</span>' : '');
        h += tnode('p' + p.letter, X2, py, PLAN_W, nh, '<b>' + TIC.plan + '案' + App.esc(p.letter) + tag + '</b><small>' + (vv.v ? '違反 ' + vv.v : '違反なし') + '</small>' + GEAR,
          'plan' + (many ? ' thin' : '') + (vv.v ? ' bad' : '') + (S.adopt === p.letter ? ' adopt' : '') + (go ? ' go' : ''));
        E2.push([X1 + NODE_W, my + NODE_H / 2, X2, py + nh / 2]);
        if (go) h += '<div class="thint" style="left:' + (X2 + PLAN_W + 10) + 'px;top:' + (py + nh / 2 - 9) + 'px">← 押して中を見る</div>';
        if (S.adopt === p.letter) adoptY = py + nh / 2;
        if (decLetter === p.letter) decY = py + nh / 2;
        firstPlan = false;
      });
      if (plus && r.ps.length) { // この作り方で案を足す
        var nh2 = many ? THIN_H : NODE_H, cx = X2 + PR + 2, cy = y + body - (ph - nh2) / 2 + PR + 8;
        EP.push([X1 + NODE_W, my + NODE_H / 2, cx - PR, cy]);
        h += '<button class="tplus" data-tplus="m' + m.id + '" style="left:' + (cx - PR) + 'px;top:' + (cy - PR) + 'px" title="「' + App.esc(m.name) + '」で案を足す"' + (np >= MAX_PLANS ? ' disabled' : '') + ' aria-label="案を足す">＋</button>';
      }
      y += r.h;
    });
    if (plus) { // 作り方を足す（標準を写す）
      var cx0 = X1 + PR + 2, cy0 = lastMake + PR + 8;
      EP.push([X0 + NODE_W, rootY + NODE_H / 2, cx0 - PR, cy0]);
      h += '<button class="tplus" data-tplus="r" style="left:' + (cx0 - PR) + 'px;top:' + (cy0 - PR) + 'px" title="作り方を足す（標準を写す）" aria-label="作り方を足す">＋</button>';
      y = Math.max(y, cy0 + PR + 8);
    }
    // 層ごとの帯（柔らかい背景色）と見出し
    // 仮決定・本決定：仮決めにした案から右へ線が伸びる。決定するとさらに右へ
    var AL = '', kY = decLetter ? decY : adoptY;
    if (kY >= 0) {
      var kl = decLetter || S.adopt;
      h += tnode('k', X3, kY - NODE_H / 2, PLAN_W, NODE_H, '<b>' + TIC.flag + '案' + App.esc(kl) + '</b><small>' + (decLetter ? '仮決定から本決定へ' : '仮決定') + '</small>' + GEAR, 'kd');
      AL += '<path class="tadl' + (JUSTADOPT ? ' grow' : '') + '" pathLength="1" d="M' + (X2 + PLAN_W) + ' ' + kY + ' H' + X3 + '"/>';
      if (decLetter) {
        h += tnode('d', X4, kY - NODE_H / 2, PLAN_W, NODE_H, '<b>' + TIC.done + '案' + App.esc(decLetter) + '</b><small>本決定（' + App.esc(String(S.decision.at).slice(5, 10).replace('-', '/')) + '）</small>' + GEAR, 'kd fin');
        AL += '<path class="tadl" pathLength="1" d="M' + (X3 + PLAN_W) + ' ' + kY + ' H' + X4 + '"/>';
      } else {
        var adm = !!(App.me && App.me.admin);
        h += tnode('d', X4, kY - NODE_H / 2, PLAN_W, NODE_H, '<b>本決定する…</b><small>' + (adm ? '押すと決定の確認' : '管理者だけができます') + '</small>', 'dash' + (adm && App.st.grade < 6 ? '' : ' off'));
        EP.push([X3 + PLAN_W, kY, X4, kY]);
      }
    } else if (np) h += '<div class="tkhint" style="left:' + (X3 - 20) + 'px;top:' + (Y0 + 4) + 'px">案を押して<br>「仮決めにする」と<br>ここへ線が伸びます</div>';
    // 本決定の下にぶら下げる小さいノード（決定の後にする仕事）。決定するまでは薄く出す
    if (kY >= 0) {
      var CH = [['cnames', '組の番号を決める'], ['xlsOut', 'Excelで出す（次年度組編成）'], ['kprt', '個人票を印刷'], ['khand', '引き継ぎ資料を作る']];
      CH.forEach(function (c, ci) {
        var cy2 = kY + NODE_H / 2 + 22 + ci * 40;
        AL += '<path class="tch' + (decLetter ? '' : ' off') + '" d="M' + (X4 + 16) + ' ' + (kY + NODE_H / 2) + ' V' + (cy2 - 6) + ' Q' + (X4 + 16) + ' ' + cy2 + ' ' + (X4 + 22) + ' ' + cy2 + ' H' + (X4 + 30) + '"/>';
        h += '<button class="tchip" data-tchip="' + c[0] + '" style="left:' + (X4 + 30) + 'px;top:' + (cy2 - 15) + 'px"' + (decLetter ? '' : ' disabled title="本決定すると使えます"') + '>' + c[1] + '</button>';
      });
      y = Math.max(y, kY + NODE_H / 2 + 22 + CH.length * 40);
    }
    JUSTADOPT = false;
    var BX = [12, X1 - 35, X2 - 35, X3 - 35, X4 - 35, X4 + PLAN_W + 120], BN = ['大枠の設定', '分け方', 'クラス分け案' + (np ? '（' + np + '/' + MAX_PLANS + '）' : ''), '仮決定', '本決定'];
    var bands = BN.map(function (n, k) { return '<div class="tband b' + k + '" style="left:' + BX[k] + 'px;width:' + (BX[k + 1] - BX[k] - 6) + 'px;height:max(' + (y + 60) + 'px,calc(100% - 8px))"><div class="tbh">' + n + '</div>' + (k === 2 && np > 1 ? '<button class="btn tcmpb" id="tcmp">並べて比べる</button>' : '') + '</div>'; }).join('');
    var svg = '<svg class="tsvg" width="' + (X4 + PLAN_W + 140) + '" height="' + (y + 60) + '" aria-hidden="true">' + E2.map(function (e) {
      var mx = (e[0] + e[2]) / 2; return '<path d="M' + e[0] + ' ' + e[1] + ' C' + mx + ' ' + e[1] + ',' + mx + ' ' + e[3] + ',' + e[2] + ' ' + e[3] + '"/>';
    }).join('') + EP.map(function (e) { var mx = (e[0] + e[2]) / 2; return '<path class="tpe" d="M' + e[0] + ' ' + e[1] + ' C' + mx + ' ' + e[1] + ',' + mx + ' ' + e[3] + ',' + e[2] + ' ' + e[3] + '"/>'; }).join('') + AL + '</svg>';
    var foot = '';
    App.$('main').innerHTML = renderTreeBar() + '<div class="tree' + (TSEL ? ' open' : '') + '"><div class="tstage" id="tstage">' + bands + '<div class="tsay">' + say + '</div>' + svg + h + foot + '</div>' +
      '<aside class="tpanel" id="tpanel"' + (TSEL ? '' : ' hidden') + '>' + (TSEL ? panelHtml() : '') + '</aside></div>';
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
  // 案を並べて比べる：案ごとの枠（違反と組ごとの四角）を横に並べる。枠を押すとその案を開く
  function cmpDialog() {
    App.openDlg({
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg tcmp" role="dialog" aria-modal="true" aria-label="案を並べて比べる"><h2>案を並べて比べる</h2><div class="tcgrid">' + S.plans.map(function (p) {
          var vv = planViol(p);
          return '<div class="tcf' + (S.adopt === p.letter ? ' adopt' : '') + '" role="button" tabindex="0" data-tcp="' + p.letter + '"><div class="tch"><b>案' + App.esc(p.letter) + (S.adopt === p.letter ? '<span class="tkb">仮決め</span>' : '') + '</b><small>' + App.esc(makeOf(p).name) + '</small><span class="' + (vv.v ? 'bad' : '') + '">' + (vv.v ? '違反 ' + vv.v : '違反なし') + '</span></div>' + classBars(p, sizesOf(p)) + '</div>';
        }).join('') + '</div>' + barNote() + '<div class="acts"><button class="btn" data-act="close">閉じる<kbd>Esc</kbd></button></div></div></div>';
      },
      click: function (t) { var x = t.closest('[data-tcp]'); if (!x) return false; App.closeDlg(); TSEL = 'p' + x.dataset.tcp; TSEEN[App.st.grade] = true; renderTree(); return true; },
      onOk: function () { App.closeDlg(); }
    });
  }
  function maxNc() { return Math.max.apply(null, S.makes.map(function (m) { return m.nc; })); }
  function kidTable(cur, attr, nc) { // 現組ごとの一覧：組を選ぶと固定（鍵）。cur：児童ID → 組
    var by = {}, esc = App.esc;
    S.P.kids.forEach(function (s, i) { var k = s.old < 0 ? 99 : s.old; (by[k] = by[k] || []).push(i); });
    return '<div class="ttw"><table class="tkid"><thead><tr><th></th><th>名前</th><th>新しい組</th></tr></thead>' + Object.keys(by).sort(function (a, b) { return a - b; }).map(function (k) {
      return '<tbody><tr class="tgh"><th colspan="3">' + (+k === 99 ? '転入' : (+k + 1) + '組') + '</th></tr>' + by[k].map(function (i) {
        var s = S.P.kids[i], v = s.id in cur ? cur[s.id] : -1;
        return '<tr' + (v >= 0 ? ' class="on"' : '') + '><td>' + grid2(s) + '</td><td>' + (s.no ? s.no + ' ' : '') + esc(s.name) + '</td><td><select ' + attr + '="' + s.id + '"' + (S.decision ? ' disabled' : '') + '><option value="-1">自動</option>' +
          Array.from({ length: nc }, function (_, c) { return '<option value="' + c + '"' + (v === c ? ' selected' : '') + '>' + C.newClass(c) + '</option>'; }).join('') + '</select>' + (v >= 0 ? '<span class="tlock" title="固定">🔒</span>' : '') + '</td></tr>';
      }).join('') + '</tbody>';
    }).join('') + '</table></div>';
  }
  function ruleNow() { if (RULE) return RULE; var r = {}; App.st.data.pairs.forEach(function (q) { if (q.t === 'fix') r[q.a] = q.k | 0; }); return r; }
  function panelHtml() {
    var k = TSEL, esc = App.esc, ro = !!S.decision, h = '<button class="btn tx" id="tpx" aria-label="閉じる">×</button>';
    if (k === 'rule') {
      var cur = ruleNow(), dirty = !!RULE;
      h += '<h3>学年の決まり</h3><p class="note">どの作り方の案でも必ず守らせる固定です。組を選ぶと鍵がかかります。決まりを変えると、合わない案に「違反」が出ます。</p>' +
        '<div class="tacts"><button class="btn' + (dirty ? ' primary' : '') + '" id="truleSave"' + (dirty && !ro ? '' : ' disabled') + '>' + (dirty ? '決まりを保存する' : '保存済み') + '</button><button class="btn" id="pairs"' + (ro ? ' disabled' : '') + '>つける・離す…</button></div>' +
        kidTable(cur, 'data-rfx', maxNc()) + '<p class="note">マス：左上 赤＝問題行動／右上 黄＝保護者／左下 青＝学力しんどさ／右下 黒＝長欠・不登校</p>';
    } else if (k[0] === 'm') {
      var m = S.makes.filter(function (x) { return 'm' + x.id === k; })[0]; if (!m) { TSEL = null; return ''; }
      var isStd = m.id === 's', def = E.defaultGen(), full = S.plans.length >= MAX_PLANS;
      h += '<h3>作り方「' + esc(m.name) + '」</h3><p class="note">' + (isStd ? '最初から入っている作り方です。' : '「標準」と違うところを青い字で出しています。') + 'ここを変えると、これから作る案に効きます（作った案は変わりません）。</p>';
      h += '<div class="tr2"><b>組の数</b><button class="lv" data-mnc="-1"' + (m.nc <= 2 || ro ? ' disabled' : '') + ' aria-label="組を減らす">−</button><span class="' + (m.nc !== S.base ? 'chg' : '') + '">' + m.nc + '組</span><button class="lv" data-mnc="1"' + (ro ? ' disabled' : '') + ' aria-label="組を増やす">＋</button></div>';
      h += '<details class="tw2"' + (m.id !== 's' ? ' open' : '') + '><summary>偏りの重み（強いほど均等に分ける）</summary>' + C.ATTRS.concat(C.EXTRA).map(function (x) {
        var v = m.gen.w[x.k] | 0, dv = def.w[x.k] | 0;
        return '<div class="tr2"><b>' + x.label + '</b><span class="lvs">' + C.LEVEL_NAMES.map(function (n, lv) {
          return '<button class="lv' + (lv === C.MUST ? ' must' : '') + '" data-mw="' + x.k + ':' + lv + '" aria-pressed="' + (v === lv) + '"' + (ro ? ' disabled' : '') + '>' + n + '</button>';
        }).join('') + '</span>' + (v !== dv ? '<span class="chg">標準は' + C.LEVEL_NAMES[dv] + '</span>' : '') + '</div>';
      }).join('') + '<div class="tr2"><b>必ず守る条件</b><span class="toggles">' + C.HARD.map(function (x) {
        return '<button class="tg" data-mh="' + x.k + '" aria-pressed="' + !!m.gen.hard[x.k] + '"' + (ro ? ' disabled' : '') + '>' + x.label + '</button>';
      }).join('') + '</span></div></details>';
      var fx = Object.keys(m.fix);
      h += '<div class="tr2"><b>この作り方だけの固定</b>' + (fx.length ? fx.length + '人' : 'なし') + '</div>' +
        '<details class="tw2"' + (fx.length ? ' open' : '') + '><summary>児童を選ぶ（この作り方の案でだけ、その組に置く）</summary>' + kidTable(m.fix, 'data-mfx', m.nc) + '</details>';
      if (!ro) {
        h += '<button class="pb p" id="tmk"' + (full ? ' disabled' : '') + '>この作り方で案を作る</button>' +
          (full ? '<p class="note bad">案が' + MAX_PLANS + 'あります。新しく作るには、いらない案を消してください。</p>' : '') +
          '<button class="pb" id="tcopy">写して、別の作り方を試す</button>' +
          (isStd ? '' : '<button class="pb" id="tren">名前を変える</button><button class="pb dz" id="tdelm">この作り方と案を消す</button>');
      }
    } else {
      var pi = S.plans.findIndex(function (q) { return 'p' + q.letter === k; }), p = S.plans[pi]; if (!p) { TSEL = null; return ''; }
      var vv = planViol(p), mk = makeOf(p), ad = S.adopt === p.letter, adm = !!(App.me && App.me.admin), sz = sizesOf(p);
      h += '<h3>' + esc(mk.name) + 'の案' + esc(p.letter) + (ad ? '<span class="tkb">仮決め</span>' : '') + '</h3><p class="note">' + esc(p.name || p.auto) + (p.edits ? '・手で直した回数 ' + p.edits : '') + '</p>' +
        '<div class="tr2"><b>違反</b><span class="' + (vv.v ? 'bad' : '') + '">' + (vv.v ? vv.v + '件' : 'なし') + '</span>（偏り△ ' + vv.warn + '）</div>' +
        classBars(p, sz) + barNote() + (S.plans.length > 1 ? '<button class="pb" id="tcmp">ほかの案と並べて比べる</button>' : '');
      if (vv.v) h += '<p class="note bad">決まりに合わない児童がいます。「修正する」で直すか、作り直してください。</p>';
      h += '<div class="tsec">この案でできること</div>' +
        '<button class="pb p" id="tedit">' + (ro ? '中を見る' : '修正する') + '<small>児童を入れ替える画面に進みます</small></button>' +
        '<button class="pb" id="tprt">印刷する（個人票）</button>';
      if (!ro) {
        h += ad ? '<button class="pb" id="tadopt">仮決めをやめる</button>' : '<button class="pb" id="tadopt">この案を仮決めにする</button>';
        h += '<p class="note">仮決めは学年で1つだけです。' + (S.adopt && !ad ? '今の仮決め（案' + esc(S.adopt) + '）と入れ替わります。' : '仮決めの案だけを「決定」できます。') + '</p>';
        if (ad) h += '<button class="pb warnbtn" id="tdecide"' + (adm && App.st.grade < 6 ? '' : ' disabled') + '>決定する…' + (adm ? '' : '<small>管理者だけができます</small>') + '</button>';
        h += '<button class="pb" id="tdup"' + (S.plans.length >= MAX_PLANS ? ' disabled' : '') + '>この案を写す（手直しの試しに）</button><button class="pb" id="tpren">名前を変える</button><button class="pb dz" id="tdelp">この案を消す</button>';
      }
    }
    return h;
  }
  function refreshPanel() { var el = App.$('tpanel'); if (el) el.innerHTML = panelHtml(); }
  function curMake() { return S.makes.filter(function (x) { return 'm' + x.id === TSEL; })[0]; }
  function curPlanIdx() { return S.plans.findIndex(function (q) { return 'p' + q.letter === TSEL; }); }

  function nameDialog(title, val, run) {
    App.openDlg({
      focus: 'tnm',
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="' + title + '" style="max-width:480px"><h2>' + title + '</h2>' +
          '<input type="text" id="tnm" maxlength="20" value="' + App.esc(val) + '" style="width:100%"><div class="note">例：保護者を散らす、3組にした場合</div>' +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn primary" data-act="ok">決める<kbd>Enter</kbd></button></div></div></div>';
      },
      onOk: function () { var v = App.$('tnm').value.trim(); if (!v) { App.toast('名前を入れてください'); return; } App.closeDlg(); run(v); }
    });
  }
  function saveRule() {
    var cur = RULE, grade = App.st.grade; if (!cur) return;
    var list = App.st.data.pairs.filter(function (q) { return q.t !== 'fix' || q.a in cur && cur[q.a] === (q.k | 0); }).map(function (q) { return JSON.parse(JSON.stringify(q)); });
    Object.keys(cur).forEach(function (id) { if (!list.some(function (q) { return q.t === 'fix' && q.a === id; })) list.push({ t: 'fix', a: id, k: cur[id], memo: '' }); });
    var data = serialize(), meta = serializeMeta(); pend = null; PN = 0;
    KEEP = { view: S.view, letter: S.plans[S.active] && S.plans[S.active].letter };
    App.save(function () { return App.pf().savePlans(grade, data, meta).then(function () { return App.pf().savePairs(grade, list); }); })
      .then(function () { RULE = null; return App.reload(); }).then(function () { App.toast('学年の決まりを保存しました'); });
  }

  // 全体図の操作。押したものを扱ったら true
  function decLetter0() { return S.decision ? (String(S.decision.plan).match(/^案([A-Z])/) || [])[1] : null; }
  function treeClick(t) {
    var x;
    if ((x = t.closest('[data-tn]'))) {
      var key = x.dataset.tn;
      if (key[0] === 'n') { if (!x.classList.contains('off')) makePlan(S.makes.filter(function (m) { return m.id === key.slice(1); })[0]); else App.toast('案は' + MAX_PLANS + 'までです'); return true; }
      if (key === 'k') { key = 'p' + (decLetter0() || S.adopt); }
      if (key === 'd') { if (x.classList.contains('off')) { App.toast('本決定は管理者だけができます'); return true; } var dl = decLetter0(); if (dl) { var di = S.plans.findIndex(function (q) { return q.letter === dl; }); if (di >= 0) selectPlan(di); return true; } var ai2 = S.plans.findIndex(function (q) { return q.letter === S.adopt; }); if (ai2 >= 0) { S.active = ai2; syncNc(); decideDialog(); } return true; }
      if (key[0] === 'p') TSEEN[App.st.grade] = true;
      TSEL = key; renderTree(); return true;
    }
    if (t.closest("#tpx")) { TSEL = null; renderTree(); return true; }
    if (t.closest('#truleSave')) { saveRule(); return true; }
    if (t.closest('#tcmp')) { cmpDialog(); return true; }
    if ((x = t.closest('[data-tchip]'))) {
      var tc = x.dataset.tchip, dl0 = decLetter0(), di0 = S.plans.findIndex(function (q) { return q.letter === dl0; });
      if (di0 >= 0) { S.active = di0; syncNc(); }
      if (tc === 'cnames') { if (!(App.me && App.me.admin)) App.toast('組の番号は管理者だけが決められます'); else namesDialog(); }
      else if (tc === 'xlsOut') exportExcel();
      else if (tc === 'kprt') printCards();
      else App.toast('引き継ぎ資料は準備中です（次の情報担当向けの書き出しとして作る予定）');
      return true;
    }
    if ((x = t.closest('[data-tplus]'))) {
      var tp = x.dataset.tplus;
      if (tp === 'r') { var sm = stdMake(); nameDialog('新しい作り方の名前', '', function (v) { var n = { id: 'm' + Date.now().toString(36), name: v, nc: sm.nc, gen: JSON.parse(JSON.stringify(sm.gen)), fix: JSON.parse(JSON.stringify(sm.fix)) }; S.makes.push(n); TSEL = 'm' + n.id; persist(); flush(); renderTree(); App.toast('「' + v + '」を作りました（標準を写しました）。重みや組の数を変えて、案を作ってください'); }); }
      else makePlan(S.makes.filter(function (m) { return 'm' + m.id === tp; })[0]);
      return true;
    }
    var m = curMake(), pi = curPlanIdx(), p = S.plans[pi];
    if (m) {
      if ((x = t.closest('[data-mnc]'))) { m.nc = Math.min(C.MAX_CLASSES, Math.max(2, m.nc + +x.dataset.mnc)); Object.keys(m.fix).forEach(function (id) { if (m.fix[id] >= m.nc) delete m.fix[id]; }); persist(); renderTree(); return true; }
      if ((x = t.closest('[data-mw]'))) { var q = x.dataset.mw.split(':'); m.gen.w[q[0]] = +q[1]; persist(); renderTree(); if (+q[1] === C.MUST) App.toast(C.MUST_WARN); return true; }
      if ((x = t.closest('[data-mh]'))) { m.gen.hard[x.dataset.mh] = !m.gen.hard[x.dataset.mh]; persist(); renderTree(); return true; }
      if (t.closest('#tmk')) { makePlan(m); return true; }
      if (t.closest('#tcopy')) {
        nameDialog('新しい作り方の名前', m.name === '標準' ? '' : m.name + 'の写し', function (v) {
          var n = { id: 'm' + Date.now().toString(36), name: v, nc: m.nc, gen: JSON.parse(JSON.stringify(m.gen)), fix: JSON.parse(JSON.stringify(m.fix)) };
          S.makes.push(n); TSEL = 'm' + n.id; persist(); flush(); renderTree(); App.toast('「' + v + '」を作りました。重みや組の数を変えて、案を作ってください');
        });
        return true;
      }
      if (t.closest('#tren')) { nameDialog('作り方の名前', m.name, function (v) { m.name = v; persist(); flush(); renderTree(); }); return true; }
      if (t.closest('#tdelm')) {
        var ps = S.plans.filter(function (q) { return q.make === m.id; });
        confirmDialog('作り方「' + App.esc(m.name) + '」を消す', '<p>この作り方と、その案' + ps.length + 'つを消します。元に戻せません。</p>', '消す', '消す', function () {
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
    return false;
  }
  function treeChange(t) {
    if (t.dataset.rfx) { var r = Object.assign({}, ruleNow()), v = +t.value; if (v < 0) delete r[t.dataset.rfx]; else r[t.dataset.rfx] = v; RULE = r; refreshPanel(); return true; }
    if (t.dataset.mfx) { var m = curMake(); if (!m) return true; var v2 = +t.value; if (v2 < 0) delete m.fix[t.dataset.mfx]; else m.fix[t.dataset.mfx] = v2; persist(); renderTree(); return true; }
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
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="固定した児童" style="max-width:560px"><h2>' + (rule ? '学年の決まり（固定）を変えますか' : '作り方「' + App.esc(m.name) + '」の固定を変えますか') + '</h2>' +
          '<ul>' + hits.map(function (x) { return '<li>' + App.esc(x.name) + '：' + C.newClass(x.was) + 'に固定 → ' + C.newClass(x.k) + '</li>'; }).join('') + '</ul>' +
          (rule ? '<p>決まりを変えると、ほかの案に違反が出ます。</p>' : '') +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn" data-act="keep">固定はそのまま動かす（違反になる）</button><button class="btn primary" data-act="ok">固定も変えて動かす</button></div></div></div>';
      },
      click: function (t) { if (t.closest('[data-act="keep"]')) { App.closeDlg(); go(); return true; } return false; },
      onOk: function () {
        App.closeDlg(); go();
        hits.forEach(function (x) { if (!x.rule) m.fix[S.P.kids[x.i].id] = x.k; });
        if (rule) { RULE = Object.assign({}, ruleNow()); hits.forEach(function (x) { if (x.rule) RULE[S.P.kids[x.i].id] = x.k; }); saveRule(); }
        else { persist(); }
      }
    });
  }
