/* クラス分け：操作（入れ替え・戻す・固定・複製・全画面）。screens/split.js の中に差し込まれる（同じ閉じた範囲の変数を使う）。単独では動かない */
  // ===== 操作 =====
  function apply(p, ch) { ch.forEach(function (x) { p.asg[x[0]] = x[1]; }); }
  // 原案は動かさない（動かすと調整案を作る）。案が上限まであって調整案を作れない時は、動かす前に断る
  function draftFull() {
    var p = S.plans[S.active];
    if (!p || p.parent || S.plans.length < MAX_PLANS) return false;
    App.toast('案が' + MAX_PLANS + 'あるため、原案' + p.letter + 'を残したまま調整案を作れません。いらない案を消してから動かしてください');
    return true;
  }
  function doMove(changes, msg) {
    var p = S.plans[S.active], branched = null;
    if (draftFull()) return;
    // 3層（原案）からの修正は原案を残したまま4層（調整案）を自動生成して反映する
    if (!p.parent) {
      var q = { nc: p.nc, letter: LET[S.letIdx++ % 26], name: p.name, auto: p.auto, gen: JSON.parse(JSON.stringify(p.gen)), asg: Int8Array.from(p.asg), locks: new Set(p.locks), hist: [], fut: [], edits: 0, from: '原案' + p.letter, make: p.make, parent: p.letter };
      S.plans.push(q); S.active = S.plans.length - 1; branched = p.letter; p = q;
    }
    var prev = changes.map(function (x) { return [x[0], p.asg[x[0]]]; });
    apply(p, changes); p.hist.push({ prev: prev, next: changes, msg: msg }); p.fut = []; p.edits++;
    S.sel = -1; S.follow = null; render(); persist();
    App.toast(branched ? '原案' + branched + 'を残し、調整' + p.letter + 'を作って反映しました（' + msg + '）' : msg, undo);
    flash(changes.map(function (x) { return x[0]; }));
  }
  function undo() { if (S.view !== 'plan' || S.decision) return; var p = S.plans[S.active], h = p.hist.pop(); if (!h) return; apply(p, h.prev); p.fut.push(h); p.edits--; S.sel = -1; S.follow = null; render(); persist(); App.toast('戻しました：' + h.msg); }
  function redo() { if (S.view !== 'plan' || S.decision) return; var p = S.plans[S.active], h = p.fut.pop(); if (!h) return; apply(p, h.next); p.hist.push(h); p.edits++; S.sel = -1; S.follow = null; render(); persist(); App.toast('やり直しました：' + h.msg); }
  function tapChip(i) {
    if (S.decision) return;
    var p = S.plans[S.active];
    if (S.sel < 0) { S.sel = i; updateSel(); return; }
    if (S.sel === i) { S.sel = -1; S.follow = null; updateSel(); return; }
    if (p.asg[S.sel] === p.asg[i]) { if (S.follow != null) { App.toast('別の組の児童を選んでください'); return; } S.sel = i; updateSel(); return; }
    if (draftFull()) return;
    var d = E.buildSwap(ctxFor(p.gen), p.asg, p.locks, S.sel, i); // 補う児童は、その案を作った重みで選ぶ
    if (d.err) App.toast(d.err); else swapDialog(d);
  }
  function tapHead(k) {
    if (S.decision) return;
    var p = S.plans[S.active];
    if (S.sel < 0 || p.asg[S.sel] === k) return;
    if (draftFull()) return;
    var d = E.buildMove(S.ctx, p.asg, p.locks, S.sel, k);
    if (d.err) App.toast(d.err); else swapDialog(d);
  }
  function toggleLock() {
    if (S.decision) return;
    var p = S.plans[S.active];
    if (S.sel < 0) { App.toast('先に児童を選んでください'); return; }
    var i = S.sel;
    if (p.locks.has(i)) p.locks.delete(i); else p.locks.add(i);
    var el = App.$('board').querySelector('.chip[data-i="' + i + '"]');
    if (el) el.classList.toggle('locked', p.locks.has(i));
    persist(); App.toast(S.P.kids[i].name + '：' + (p.locks.has(i) ? '固定しました' : '固定を外しました'));
  }
  var flashT = 0;
  function clearFlash() {
    clearTimeout(flashT); flashT = 0;
    var bd = document.querySelector('.board'); if (bd) bd.classList.remove('flashing');
    document.querySelectorAll('.board .chip.flash').forEach(function (el) { el.classList.remove('flash'); });
  }
  function flash(ids) {
    clearFlash();
    if (!ids || !ids.length) return;
    requestAnimationFrame(function () {
      var bd = document.querySelector('.board'), any = false;
      ids.forEach(function (i) { var el = document.querySelector('.board .chip[data-i="' + i + '"]'); if (el) { el.classList.add('flash'); any = true; } });
      if (!any) return;
      if (bd) bd.classList.add('flashing');
      flashT = setTimeout(clearFlash, 3200);
      var off = function () { clearFlash(); document.removeEventListener('pointerdown', off, true); document.removeEventListener('keydown', off, true); };
      setTimeout(function () { document.addEventListener('pointerdown', off, true); document.addEventListener('keydown', off, true); }, 60);
    });
  }
  // 案を消す：確かめてから消し、通知欄の「戻す」で元の位置に戻せる
  function delDialog(pi) {
    if ((S.plans.length < 2 && S.view !== 'tree') || S.decision) return;
    var p = S.plans[pi], nm = planTag(p);
    var kids = !p.parent ? S.plans.filter(function (q) { return q.parent === p.letter; }) : [];
    var loseAdopt = S.adopt === p.letter || kids.some(function (q) { return S.adopt === q.letter; });
    var warnParts = [];
    if (kids.length) warnParts.push('派生した調整案（' + kids.map(function (q) { return planTag(q); }).join('・') + '）');
    if (loseAdopt) warnParts.push('仮決定');
    App.openDlg({
      html: function () {
        return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="案を削除" style="max-width:480px"><h2>' + App.esc(planName(p)) + 'を削除しますか</h2>' +
          (warnParts.length ? '<div class="warnbox">このノードを削除すると、これより右にある' + App.esc(warnParts.join('および')) + 'もすべて消失します。</div>' : '') +
          '<div class="acts"><button class="btn" data-act="close">やめる<kbd>Esc</kbd></button><button class="btn danger" data-act="ok">削除する<kbd>Enter</kbd></button></div></div></div>';
      },
      onOk: function () {
        App.closeDlg();
        var at = S.plans.indexOf(p); if (at < 0) return;
        var prevAdopt = S.adopt, removed = [p].concat(kids), actP = S.plans[S.active];
        S.plans = S.plans.filter(function (q) { return removed.indexOf(q) < 0; });
        // 開いていた案が残っていれば、その案を指し直す（前の案を消すと番号がずれるため）。消えた時は同じ位置の案
        var ai = S.plans.indexOf(actP);
        S.active = ai >= 0 ? ai : Math.max(0, Math.min(at, S.plans.length - 1));
        if (loseAdopt) S.adopt = null;
        if (S.view === 'tree') TSEL = null;
        S.sel = -1; S.follow = null; render(); persist(); flush(); // 案の削除・複製・作成・名前はボタンで決めるので、すぐ保存する
        App.toast(nm + (kids.length ? 'と調整案' + kids.length + 'つ' : '') + 'を削除しました', function () {
          if (S.decision || S.plans.indexOf(p) >= 0) return;
          S.plans.splice.apply(S.plans, [Math.min(at, S.plans.length), 0].concat(removed));
          if (prevAdopt) S.adopt = prevAdopt;
          S.active = S.plans.indexOf(p); render(); persist(); flush();
        });
      }
    });
  }
  function dup() {
    if (S.view === 'cmp' || S.decision) return;
    if (S.plans.length >= MAX_PLANS) { App.toast('案は' + MAX_PLANS + 'までです。いらない案を消してから写してください'); return; }
    var p = S.plans[S.active], par = p.parent || p.letter;
    var q = { make: p.make, nc: p.nc, letter: LET[S.letIdx++ % 26], name: p.name, auto: p.auto, gen: JSON.parse(JSON.stringify(p.gen)), asg: Int8Array.from(p.asg), locks: new Set(p.locks), hist: [], fut: [], edits: 0, from: planTag(p), parent: par };
    S.plans.push(q); S.active = S.plans.length - 1; if (S.view === 'tree') TSEL = 'p' + q.letter; S.sel = -1; S.follow = null; render(); persist(); flush();
    App.toast(planTag(p) + 'を複製して' + planTag(q) + 'を作りました');
  }
  function fullscreen() {
    var d = document;
    if (d.fullscreenElement) { if (d.exitFullscreen) d.exitFullscreen(); }
    else if (d.documentElement.requestFullscreen) d.documentElement.requestFullscreen().catch(function () { App.toast('この表示では全画面にできません。F11キーを使ってください'); });
  }
  function selectPlan(pi) { S.active = pi; S.view = 'plan'; S.sel = -1; S.follow = null; render(); }
