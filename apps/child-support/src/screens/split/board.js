/* クラス分け：描画（児童カード・上の帯・盤面・比較の表）。screens/split.js の中に差し込まれる（同じ閉じた範囲の変数を使う）。単独では動かない */
  // ===== 描画 =====
  function chipHTML(i, cls, extra) {
    var s = S.P.kids[i], oc = App.classColor(s.old), esc = App.esc;
    // 特別支援学級の児童は、地（旧学級の薄い色）を薄いオレンジにする。帯は旧学級の色のまま
    var bg = s.a.sp ? '#FFE0BF' : oc.l;
    // 名前と旧学級の説明は名前と帯にだけ付ける（アイコンの上ではアイコンの説明を出すため）
    var tt = esc(s.name) + '（' + (s.tr ? '転入生' : '旧' + (s.old + 1) + '組' + s.no + '番') + '・' + (s.male ? '男' : '女') + (s.a.sp ? '・特別支援学級' : '') + '）';
    // アイコンは項目ごとに決まった位置（--s 番目の枠）に置く。空の枠は要素を作らない（140人×10枠の要素が重いため）
    // 枠：1段目右＝良い項目（賢・リ・運）、2段目右＝その真下に有無だけの項目（ア・身・通）、2段目左＝負担の項目
    var slot = function (pick) {
      var n = 0, out = '';
      C.ATTRS.forEach(function (at) {
        if (!pick(at)) return;
        var v = s.a[at.k] | 0;
        if (v) out += App.mark(at, v, s.a[at.k + '_t']).replace('style="', 'style="--s:' + n + ';');
        n++;
      });
      return out;
    };
    var jn = App.incBox(S.ji[i], S.jv[i], '事案' + S.ji[i] + '件（いざこざを除く）・そのうち被害' + S.jv[i] + '件（押すと経年の記録と事案）');
    var oldLbl = s.tr || s.old < 0 ? '転' : '<i>' + (s.old + 1) + '</i><u></u><b>' + s.no + '</b>';
    return '<div class="chip ' + (s.male ? 'm' : 'f') + (s.tr ? ' trn' : '') + ' ' + (cls || '') + '" style="--oc:' + oc.c + ';--ot:' + oc.t + ';--ol:' + bg + '" data-i="' + i + '" role="button" tabindex="0" aria-label="' + tt + '">' +
      '<span class="old" title="' + tt + '">' + oldLbl + '</span><span class="l1"><span class="nm" title="' + tt + '">' + esc(Array.from(s.name).slice(0, C.NAME_CHARS).join('')) + '</span>' + (extra || '') + '<span class="bs gd">' + slot(function (at) { return at.good; }) + '</span></span>' +
      '<span class="l2"><span class="bs">' + slot(function (at) { return !at.good && !at.side; }) + '</span><span class="bs gd">' + slot(function (at) { return at.side; }) + '</span></span>' +
      '<span class="jr">' + jn + '</span></div>';
  }

  var SP_FOLD = (function () { try { return localStorage.getItem('classSplit.spFold') === '1'; } catch (e) { return false; } })();
  function setSpFold(v) { SP_FOLD = !!v; try { localStorage.setItem('classSplit.spFold', SP_FOLD ? '1' : '0'); } catch (e) {} }
  function renderBar() {
    var h = '<button class="btn trial"></button><button class="btn" id="totree" title="学年の決まり・作り方・案の全体図に戻る">← 全体図</button><div class="tabs" role="tablist">';
    S.plans.forEach(function (p, pi) {
      var a = E.analyze(ctxOf(p), p.asg), v = a.bad.length;
      // タブは「案A」だけ。名前・違反と偏りの数・近道はカーソルで出す（違反がある案は字を赤く）
      var tip = planName(p) + '\n違反 ' + v + '・偏り△ ' + a.warn.length + (pi < 9 ? '\n切り替え：' + (pi + 1) + ' キー' : '') + '\nダブルクリックで名前を変える';
      h += '<span class="tab' + (v ? ' vbad' : '') + '" role="tab" tabindex="0" data-p="' + pi + '" aria-selected="' + (S.view === 'plan' && pi === S.active) + '" title="' + App.esc(tip) + '" aria-label="' + App.esc(planName(p) + '。違反' + v + '・偏り' + a.warn.length) + '">' +
        App.esc(planTag(p)) + (S.adopt === p.letter ? '<span class="tkb">仮決め</span>' : '') + '</span>';
    });
    h += '<span class="tab cmp" role="tab" tabindex="0" data-cmp="1" aria-selected="' + (S.view === 'cmp') + '" title="' + S.plans.length + '案を比べる（0 キー）">比較</span></div>';
    var p = S.plans[S.active], ro = !!S.decision;
    h += '<button class="vio" id="vbtn"' + (S.view === 'cmp' ? ' hidden' : '') + '></button><span class="hint" id="hint"></span><button class="btn' + (pend ? ' primary' : '') + '" id="ssave"' + (pend ? '' : ' disabled') + ' title="盤面の変更をまとめて保存する">' + (pend ? '保存する（' + PN + '件）' : '保存済み') + '</button><span class="save" id="save2" aria-live="polite"></span>';
    // ボタンは「その他」の窓に隠さず、作業の順に帯に並べる：直す → 条件 → 見せ方 → 出す → 決める
    var np = S.view !== 'plan', b = function (id, label, title, cls, off) { return '<button class="btn' + (cls ? ' ' + cls : '') + '" id="' + id + '"' + (title ? ' title="' + title + '" aria-label="' + title + '"' : '') + (off ? ' disabled' : '') + '>' + label + '</button>'; };
    // 並び順と印刷はアイコンだけ（説明はカーソルで）
    var IC_VIVID = App.vivid
      ? '<svg class="bic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/></svg>'
      : '<svg class="bic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>';
    var spCnt = 0; for (var si = 0; si < S.ctx.N; si++) if (S.ctx.SP[si]) spCnt++;
    var spBtn = !np && spCnt ? '<button class="btn sptog" id="sptog" aria-expanded="' + !SP_FOLD + '" title="特別支援学級（交流級）の帯を表示／畳む">交流級 ' + spCnt + (SP_FOLD ? ' ▾' : ' ▴') + '</button>' : '';
    var vivBtn = '<button class="btn icb" id="vividB" aria-pressed="' + !!App.vivid + '" title="' + (App.vivid ? '配色：高コントラスト（押すと落ち着いた配色へ）' : '配色：落ち着いた配色（押すと高コントラスト配色へ）') + '" aria-label="配色の切り替え">' + IC_VIVID + '</button>';
    h += '<span class="bacts">' + spBtn;
    var adm = !!(App.me && App.me.admin), ADM = '（管理者だけができます）'; // 決定・取り消し・組の番号は管理者だけ（サーバーでも断る）
    // 帯は1段に収める：毎日の操作だけを出し、まれな操作は「その他 ▾」に畳む
    var dd = App.ddItem, IT = function (id, label, title, off) { return dd(id, label, title, off); };
    var isAd = !!(p && S.adopt === p.letter);
    if (ro) h += '<span class="decided" title="' + App.esc(namesText()) + '">決定済み（' + App.esc(S.decision.plan) + '）</span>' +
      b('cnames', '組の番号を決める…', adm ? '' : ADM, 'primary', !adm) +
      App.ddMenu('smenu', 'その他', IT('prt', '個人票を印刷…', '', np) + IT('xlsOut', 'Excel で出す（次年度組編成）', '') + IT('fs', '全画面（F）', '') + IT('hbtn', '使い方・ショートカット（?）', '')) +
      vivBtn + '<span class="bgap"></span>' + b('undoDecide', '決定を取り消す…', adm ? '' : ADM, 'danger', !adm);
    else h += b('undo', '↶', '戻す（Ctrl+Z）', 'bsm', np || !p.hist.length) + b('redo', '↷', 'やり直す（Ctrl+Y）', 'bsm', np || !p.fut.length) +
      b('pairs', 'つける離す', 'つける・離す・組に固定（P）') +
      App.ddMenu('smenu', 'その他', IT('dup', 'この案を複製（D）', '', np) + IT('order', '組の中の並び順…', '', np) + IT('prt', '個人票を印刷…', '', np) + IT('fs', '全画面（F）', '') + IT('hbtn', '使い方・ショートカット（?）', '') + IT('delp', 'この案を削除…', '', np || S.plans.length <= 1)) +
      vivBtn + '<span class="bgap"></span><button class="btn adoptbtn" id="adoptB" aria-pressed="' + isAd + '" title="' + (App.st.grade >= 6 ? '6年はクラス替えをしません' : isAd ? '仮決定中（押すと仮決定を解除。本決定は全体図で行います）' : 'この案を仮決定にする（本決定は全体図で行います）') + '"' + (np || App.st.grade >= 6 ? ' disabled' : '') + '>' + (isAd ? '✓ 仮決定' : '仮決定') + '</button>';
    return '<div class="bar">' + h + '</span></div>';
  }

  // 盤面の描画。重い処理（寸法の計測）はカードを入れる前に1回だけ行う
  // 案がまだ無い時の画面：設定の窓を開くボタンだけ
  function renderSetup() {
    App.$('main').innerHTML = '<div class="menu"><section><h2>' + g.CONFIG.gradeLabel(App.st.grade) + 'のクラス分け</h2><p>偏りの重み付けと、組の中の並び順を決めてから、案を作ります。</p>' +
      '<button class="btn primary big" id="gen">重み付けと並び順を決めて、案を作る…</button> <button class="btn" data-go="menu">メニューに戻る</button></section></div>';
  }
  function render() {
    syncNc(); // 開いている案の組の数に合わせる
    if (S.view === 'tree' || !S.plans.length) { S.view = 'tree'; document.body.classList.remove('fit'); renderTree(); return; }
    document.body.classList.add('fit');
    App.$('main').innerHTML = renderBar() + '<div id="spstrip"></div><div id="board" class="board"></div><div class="legend" id="legend"></div>';
    App.saveState(); App.paintTrial();
    if (S.view === 'cmp') { renderCmp(); return; }
    var p = S.plans[S.active], a = E.analyze(S.ctx, p.asg), nc = S.P.nc;
    var vb = App.$('vbtn');
    vb.className = 'vio' + (a.bad.length ? ' has' : (a.warn.length + a.soft.length) ? ' warn' : '');
    vb.innerHTML = (a.bad.length ? '✕ 違反 ' + a.bad.length : '違反なし') + '・△ ' + (a.warn.length + a.soft.length) + ' ▾<kbd>V</kbd>';
    var rows = 1, per = [], k, i;
    // 同じ組にいる「つける」「つけたい」の児童を連結グループ化し、上下に隣り合わせて列をまたがないよう配置する
    var nearAdj = {};
    S.P.pairs.forEach(function (pr) {
      if (pr.t !== 'near') return;
      var w = E.lvOf(pr) ? 1 : 0;
      (nearAdj[pr.i] = nearAdj[pr.i] || []).push([pr.j, w]);
      (nearAdj[pr.j] = nearAdj[pr.j] || []).push([pr.i, w]);
    });
    for (k = 0; k < nc; k++) {
      var ids = [], inCls = {};
      for (i = 0; i < S.ctx.N; i++) if (p.asg[i] === k && !S.ctx.SP[i]) { ids.push(i); inCls[i] = 1; } // 特別支援学級の児童は下の別の欄（交流級）に出す
      ids.sort(byOrder);
      var seenN = {}, blocks = [];
      ids.forEach(function (s0) {
        if (seenN[s0]) return;
        var q = [s0], comp = [], hasStrong = false; seenN[s0] = 1;
        while (q.length) {
          var u = q.shift(); comp.push(u);
          (nearAdj[u] || []).forEach(function (e) {
            if (!inCls[e[0]]) return;
            if (!e[1]) hasStrong = true;
            if (!seenN[e[0]]) { seenN[e[0]] = 1; q.push(e[0]); }
          });
        }
        comp.sort(byOrder);
        blocks.push({ ids: comp, weak: comp.length > 1 && !hasStrong });
      });
      var half = Math.ceil(ids.length / 2), c0 = [], c1 = [], n0 = 0, n1 = 0;
      blocks.forEach(function (b) {
        if (n0 === 0 || n0 + b.ids.length <= half || (n0 < half && (n0 + b.ids.length - half) < (half - n0))) { c0.push(b); n0 += b.ids.length; }
        else { c1.push(b); n1 += b.ids.length; }
      });
      per.push([c0, c1]); rows = Math.max(rows, n0, n1);
    }
    var spIn = new Array(nc).fill(0), spList = [];
    for (i = 0; i < S.ctx.N; i++) if (S.ctx.SP[i]) { spIn[p.asg[i]]++; spList.push(i); }
    var M = S.ctx.M, h = '<div class="cols" style="--nc:' + nc + '">';
    var HM = S.ctx.MET.findIndex(function (m) { return m.k === 'heavy'; });
    for (k = 0; k < nc; k++) {
      var c = a.c[k], fl = a.flag[k];
      var cnt = function (m, inner, hk) { return '<span class="c ' + (fl[m] ? 'w' : '') + (hk && S.hl === hk ? ' on' : '') + '"' + (hk ? ' data-hl="' + hk + '" role="button" title="押すと、この項目の児童だけを明るく出す"' : '') + '>' + inner + c[m] + '</span>'; };
      h += '<section class="col nc' + (k % 2) + '"><div class="head" data-k="' + k + '" role="button" tabindex="0">' +
        '<div class="h1"><b class="ncl">' + C.newClass(k) + '</b><span class="' + (fl[M] ? 'w' : '') + '">' + c[M] + '人</span><span class="' + (fl[0] ? 'w' : '') + '">男' + c[0] + (fl[0] ? '△' : '') + '</span><span>女' + (c[M] - c[0]) + '</span>' +
        '<span class="' + (fl[HM] ? 'w' : '') + '" title="学・欠・問・保のどれかが＋の児童">＋' + c[HM] + '人</span>' +
        '<span class="jis" title="同じ事案は1件と数える">事案数 ' + a.inc[k] + '</span>' + (spIn[k] ? '<span class="spn" title="特別支援学級の児童の交流（人数に含めない）">交流' + spIn[k] + '</span>' : '') + '</div>' +
        '<div class="st">' + C.ATTRS.map(function (at, ai) { return cnt(ai + 1, App.mark(at, 1), at.k); }).join('') + '</div>' +
        '</div><div class="sub2"><div class="gcol"></div><div class="gcol"></div></div></section>';
    }
    // 特別支援学級の児童：盤面の組とは別に並べ、交流級を選ぶ（人数・偏りの計算と自動の案づくりには入れない）
    var sph = !spList.length ? '' : '<b>特別支援学級（交流級）</b>' + spList.map(function (i) {
      var s = S.P.kids[i];
      return '<span class="spk" data-i="' + i + '"><span class="spname">' + App.esc(s.name) + (s.a.spn ? '<small>' + App.esc(s.a.spn) + '</small>' : '') + '</span>' +
        Array.from({ length: nc }, function (_, k2) { return '<button class="lv" data-spx="' + i + ':' + k2 + '" aria-pressed="' + (p.asg[i] === k2) + '"' + (S.decision ? ' disabled' : '') + '>' + C.newClass(k2) + '</button>'; }).join('') + '</span>';
    }).join('') + '<button type="button" class="spfold" id="spfold" title="この帯を畳んで盤面を広げる">▲ 畳む</button>';
    var spEl = App.$('spstrip'); spEl.className = sph ? 'spstrip' : ''; spEl.hidden = !!(sph && SP_FOLD); spEl.innerHTML = sph; // 盤面の高さを測る前に入れる
    App.$('board').innerHTML = h + '</div>';
    // 凡例は計測の前に入れる（後から折り返すと盤面が縮み、最後の児童がはみ出す）
    App.$('legend').innerHTML = C.ATTRS.map(function (at) { return '<span class="c">' + App.mark(at, 1) + at.label + '</span>'; }).join('') +
      '<span class="c"><span class="lg" style="background:#FFE0BF"></span>特別支援学級</span><span class="c"><span class="lg tr"></span>転入生</span>';
    fit(rows);
    var gcols = App.$('board').querySelectorAll('.gcol');
    var rf = rootFix(rootOf(p)), mf = makeOf(p).fix || {};
    var isFixed = function (i) { var id = S.P.kids[i].id; return p.locks.has(i) || (id in rf) || (id in mf); };
    for (k = 0; k < nc; k++) for (var g2 = 0; g2 < 2; g2++)
      gcols[k * 2 + g2].innerHTML = per[k][g2].map(function (b) {
        var inner = b.ids.map(function (i) { return chipHTML(i, isFixed(i) ? 'locked' : ''); }).join('');
        return b.ids.length > 1 ? '<div class="ngrp' + (b.weak ? ' w' : '') + '" title="' + (b.weak ? 'つけたい' : 'つける') + '">' + inner + '</div>' : inner;
      }).join('');
    updateSel();
    applyHl();
    applyZoom();

  }
  function maxOld() { var n = 0; S.P.kids.forEach(function (s) { if (s.old + 1 > n) n = s.old + 1; }); return n; }

  // 選択・離す/つけるの印・移す先の見出し・案内の文だけを書き換える（盤面は作り直さない）
  var marked = [];
  function updateSel() {
    var board = App.$('board'), esc = App.esc;
    if (!board || S.view !== 'plan') return;
    marked.forEach(function (el) { el.classList.remove('sel', 'rel-far', 'rel-near', 'rel-farw', 'rel-nearw'); });
    marked = [];
    var p = S.plans[S.active];
    var mark = function (i, cls) { var el = board.querySelector('.chip[data-i="' + i + '"]'); if (el) { el.classList.add(cls); marked.push(el); } };
    if (S.sel >= 0) {
      mark(S.sel, 'sel');
      S.ctx.relOf[S.sel].forEach(function (pi) { var pr = S.P.pairs[pi]; if (pr.t !== 'fix') mark(pr.i === S.sel ? pr.j : pr.i, 'rel-' + pr.t + (E.lvOf(pr) ? 'w' : '')); }); // 離したい・つけたい は地味な印
    }
    board.querySelectorAll('.head').forEach(function (hd) { hd.classList.toggle('target', S.sel >= 0 && p.asg[S.sel] !== +hd.dataset.k); });
    var hint = App.$('hint');
    hint.className = 'hint' + (S.follow != null ? ' follow' : '');
    // 案内の文は出さない（操作は確認の枠と選択の印で分かる）。続けて入れ替える時だけ、誰の番かを出す
    hint.innerHTML = S.follow != null ? '続けて <b>' + esc(S.P.kids[S.follow].name) + '</b> の入れ替え相手をタップ' : '';
  }

  // 行の高さとアイコンの大きさを、空の列の寸法から決める（全員を1画面に収める）。
  // カードを入れた後に測ると、140人分の配置を2回計算することになり重い
  var FIT_W = 4.2; // 列の幅÷行の高さ。これより狭い列では行の高さ（字・印の大きさ）を小さくする
  function fit(rows) {
    var gc = document.querySelector('.gcol');
    if (!gc) return;
    // 行の高さは、縦（全員の行が入る）と横（名前と印が列の幅に入る）の両方から決める。画面が狭くても横に流さない（拡大は盤面の拡大で）
    var rh = (gc.clientHeight - (rows - 1) * 2) / rows, rw = gc.clientWidth / FIT_W, rhc = Math.max(10, Math.min(40, rh, rw)), root = document.documentElement.style;
    root.setProperty('--rowh', rhc.toFixed(2) + 'px');
    // アイコンの間隔は崩れない範囲で最大にとる（＋で大きくしたアイコンどうしが重ならないように）。
    // 右の枠（1段目＝賢・リ・運、2段目＝ア・身・通）は縦にそろえるので同じ間隔：1段目の名前（空白を含め NAME_CHARS 文字）の残り。
    // 2段目の左の枠（学・欠・問・保）は、右の枠の残りを使い切る間隔
    var W = gc.clientWidth - 2 - rhc * .31 - rhc * .5 - 8, ic = rhc * .36;
    var nameW = (C.NAME_CHARS - .5) * rhc * .38 + 6; // 空白は半角の幅
    var nL = C.ATTRS.filter(function (a) { return !a.good && !a.side; }).length;
    // 右の枠（賢・リ・運／ア・身・通）は有無だけなので＋が無い：間隔はアイコン1つ分＋すき間。
    // 左の枠（学・欠・問・保）の＋は1.3倍で、右上の＋は中心から (.48em＋.62em)×1.3 はみ出す。
    // 間隔は「＋のアイコンの中心から＋の右端まで」＋「隣のアイコンの左半分」以上にする（＋が隣に被らない）
    var IW = 1.8, RW = IW + .1, PLUSW = Math.max((.48 + .62) * 1.3, IW / 2 * 1.3) + IW / 2; // IW＝カードのアイコンの横幅（em）
    // 右の枠は要る分（少しゆとり）だけ取り、残りを左の枠へ回す。足りなければアイコンを小さくする
    var slotR = Math.min((W - nameW) / 3, RW * ic * 1.15);
    ic = Math.min(ic, slotR / RW);
    var slotL = Math.min((W - 3 * slotR - 1.3 * IW * ic - 6) / (nL - 1), ic * 4);
    if (slotL < PLUSW * ic) {
      ic = (W - 6) / (3 * RW * 1.15 + (nL - 1) * PLUSW + 1.3 * IW);
      slotR = Math.min((W - nameW) / 3, RW * ic * 1.15); ic = Math.min(ic, slotR / RW);
      slotL = (W - 3 * slotR - 1.3 * IW * ic - 6) / (nL - 1);
    }
    ic = Math.max(8, ic);
    ic *= App.iconScale(); // ⚙ 設定の「表示」で選んだ倍率
    root.setProperty('--ic', ic.toFixed(2) + 'px');
    root.setProperty('--slot', slotR.toFixed(2) + 'px');
    root.setProperty('--slotL', Math.max(ic * 1.2, slotL).toFixed(2) + 'px');
  }

  function renderCmp() {
    var A = S.plans.map(function (p) { return E.analyze(ctxOf(p), p.asg); }), ref = S.plans[S.active], M = S.ctx.M;
    var rows = [
      { lab: '組の数', f: function (p) { return ncOf(p) + '組'; }, txt: true },
      { lab: '違反（離す・つける・固定・上限・必）', f: function (p, a) { return a.bad.length; }, bad: true },
      { lab: '離したい・つけたいの未達', f: function (p, a) { return a.soft.length; } },
      { lab: '人数の差', f: function (p, a) { return E.spread(a.c, M); } },
      { lab: '男の数の差', f: function (p, a) { return E.spread(a.c, 0); } }
    ].concat(C.ATTRS.map(function (at, ai) { return { lab: at.label, f: function (p, a) { return E.spread(a.c, ai + 1); } }; })).concat([
      { lab: '旧学級の偏り（最大）', f: function (p, a) { return Math.max.apply(null, S.ctx.MET.map(function (m, mi) { return m.grp === 'old' ? E.spread(a.c, mi) : 0; })); } },
      { lab: '地区の偏り（最大）', f: function (p, a) { return Math.max.apply(null, S.ctx.MET.map(function (m, mi) { return m.grp === 'area' ? E.spread(a.c, mi) : 0; })); } },
      { lab: '事案数の差', f: function (p, a) { return Math.max.apply(null, a.inc) - Math.min.apply(null, a.inc); } },
      { lab: '偏り△の数', f: function (p, a) { return a.warn.length; } },
      { lab: '手で動かした回数', f: function (p) { return p.edits; }, nobest: true },
      { lab: '案' + ref.letter + 'と所属が違う児童', f: function (p) { return E.diffCount(S.ctx, p.asg, ref.asg); }, nobest: true },
      { lab: '元にした案', f: function (p) { return p.from || '—'; }, txt: true },
      { lab: '重み（無・弱・中・強）', f: function (p) { return E.genSummary(p.gen); }, txt: true, small: true },
      { lab: '外した必ず守る条件', f: function (p) { return C.HARD.filter(function (h) { return !p.gen.hard[h.k]; }).map(function (h) { return h.label; }).join('・') || '—'; }, txt: true }
    ]);
    var h = '<div class="cmpwrap"><table class="cmp"><thead><tr><th>指標</th>' + S.plans.map(function (p, pi) { return '<th data-p="' + pi + '" tabindex="0">' + App.esc(planName(p)) + '</th>'; }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (r) {
      var vs = S.plans.map(function (p, pi) { return r.f(p, A[pi]); });
      var best = r.nobest || r.txt ? null : Math.min.apply(null, vs), same = !r.txt && vs.every(function (v) { return v === vs[0]; });
      h += '<tr><td>' + App.esc(r.lab) + '</td>' + vs.map(function (v) {
        return '<td class="' + (r.bad && v > 0 ? 'bad ' : '') + (best !== null && v === best && !same ? 'best ' : '') + (r.small ? 'small' : '') + '">' + App.esc(v) + '</td>';
      }).join('') + '</tr>';
    });
    App.$('board').className = 'cmpwrap';
    App.$('board').innerHTML = h + '</tbody></table><p class="note">「所属が違う児童」は組の番号の付け替えを無視して数える。重みの略号：頭文字＋段階（な＝なし）。</p></div>';
  }
