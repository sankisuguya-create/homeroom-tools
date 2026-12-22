// 全校の在籍と家庭数：学年×組の表。数字を押すと、数えた児童（配付物を渡す児童）を出す。数え方は CONFIG.families（名簿の見出しの家庭数と同じ）
(function (g) {
  'use strict';
  var App = g.App, C = g.CONFIG, F = null;
  var clsName = function (k) { return k < 0 ? 'クラスなし' : (k + 1) + '組'; };
  var sum = function (l) { return { n: l.length, fam: l.filter(function (k) { return k.fam; }).length, sp: l.filter(function (k) { return k.sp; }).length }; };
  function cell(l, key, label) {
    if (!l.length) return '<td class="fz">—</td>';
    var s = sum(l);
    return '<td><button class="fcell" data-fc="' + key + '" aria-label="' + label + ' 家庭数' + s.fam + ' 在籍' + s.n + '"><b>' + s.fam + '</b><small>在籍 ' + s.n + (s.sp ? '（特支 ' + s.sp + '）' : '') + '</small></button></td>';
  }
  function pick(key) {
    var q = key.split(':'), gr = q[0] === '' ? null : +q[0], k = q[1] === '' ? null : +q[1];
    return F.kids.filter(function (x) { return (gr == null || x.grade === gr) && (k == null || x.cls === k); });
  }
  function kidsDialog(key) {
    var q = key.split(':'), l = pick(key).filter(function (k) { return k.fam; }).sort(function (a, b) { return a.grade - b.grade || a.cls - b.cls || a.no - b.no; });
    App.openDlg({ html: function () {
      return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="家庭数に数えた児童" style="max-width:640px"><h2>' + q[0] + '年' + (q[1] === '' ? '' : clsName(+q[1])) + '：家庭数に数えた児童 ' + l.length + '人</h2>' +
        '<p class="note">在校の兄弟のうち、いちばん下の児童です。家庭に1部ずつ配る時は、この児童に渡します。</p><ul class="fkids">' +
        l.map(function (k) { return '<li><span class="no">' + (q[1] === '' ? App.esc(clsName(k.cls)) + ' ' : '') + k.no + '</span>' + App.esc(App.gaijiDisp(k.name)) + '</li>'; }).join('') + '</ul>' +
        '<div class="acts"><button class="btn" data-act="close">閉じる<kbd>Esc</kbd></button></div></div></div>';
    } });
  }
  // 兄弟の欄に1〜6年の兄弟が書いてあるのに、名簿の児童と結び付かない：別の家庭として数えているので、多く出ている可能性がある
  function checkDialog() {
    var by = {}; F.kids.forEach(function (k) { by[k.id] = k; });
    App.openDlg({ html: function () {
      return '<div class="pop" data-close="1"><div class="dlg" role="dialog" aria-modal="true" aria-label="兄弟の欄の確認" style="max-width:640px"><h2>兄弟を名簿で特定できない児童</h2>' +
        '<p class="note">兄弟の欄の学年と名前に、合う児童が名簿にいません（または2人以上います）。別の家庭として数えています。名簿の備考の窓で、兄弟の学年と名前（姓名）を直してください。</p><div class="tw" style="max-height:360px"><table class="r ro"><tbody>' +
        F.check.map(function (x) { var k = by[x.id]; return '<tr><td class="l">' + k.grade + '年' + clsName(k.cls) + ' ' + App.esc(App.gaijiDisp(k.name)) + '</td><td class="l">兄弟の欄：' + x.g + '年 ' + (x.n ? App.esc(x.n) : '（名前なし）') + '</td><td><button class="btn" data-fgo="' + k.grade + ':' + App.esc(k.id) + '">名簿で開く</button></td></tr>'; }).join('') +
        '</tbody></table></div><div class="acts"><button class="btn" data-act="close">閉じる<kbd>Esc</kbd></button></div></div></div>';
    }, click: function (t) {
      var b = t.closest('[data-fgo]'); if (!b) return false;
      var i = b.dataset.fgo.indexOf(':'), id = b.dataset.fgo.slice(i + 1);
      App.st.viewFy = App.pf().fiscalYear; App.st.gradeChosen = true;
      App.go('roster', +b.dataset.fgo.slice(0, i)).then(function () { if (App.st.screen === 'roster') App.screens.roster.selectKid(id); });
      return true;
    } });
  }
  App.screens.families = {
    enter: function () {
      var self = this, off = App.busyOn('読み込み中'); F = null; App.$('main').innerHTML = '';
      return App.pf().families().then(function (d) { off(); F = d; if (App.st.screen === 'families') self.render(); }, function (e) {
        off(); if (App.st.screen !== 'families') return;
        App.$('main').innerHTML = '<div class="menu"><section><h2>読み込めませんでした</h2><p>' + App.esc((e && e.message) || '通信の誤り') + '</p><button class="btn primary" id="reloadBtn">もう一度読み込む</button></section></div>';
      });
    },
    render: function () {
      if (!F) return;
      var nc = 0, none = F.kids.some(function (k) { return k.cls < 0; }), all = sum(F.kids), nk = {};
      for (var gr = 1; gr <= 6; gr++) nc = Math.max(nc, F.nc[gr] || 0);
      F.check.forEach(function (x) { nk[x.id] = 1; }); nk = Object.keys(nk).length;
      var h = '<div class="fam"><div class="fhead"><h2>全校の在籍と家庭数（' + F.fy + '年度）</h2>' + (nk ? '<button class="btn fchk" id="fchk">兄弟の要確認 ' + nk + '人</button>' : '') + '</div>';
      if (!F.kids.length) h += '<div class="empty">今年度の名簿がまだありません</div></div>';
      else {
        h += '<table class="ftab"><thead><tr><th></th>';
        for (var k = 0; k < nc; k++) h += '<th>' + (k + 1) + '組</th>';
        h += (none ? '<th>クラスなし</th>' : '') + '<th class="ft">学年計</th></tr></thead><tbody>';
        for (gr = 1; gr <= 6; gr++) {
          h += '<tr><th>' + gr + '年</th>';
          for (k = 0; k < nc; k++) h += cell(pick(gr + ':' + k), gr + ':' + k, gr + '年' + (k + 1) + '組');
          h += (none ? cell(pick(gr + ':-1'), gr + ':-1', gr + '年クラスなし') : '') + cell(pick(gr + ':'), gr + ':', gr + '年の計').replace('<td', '<td class="ft"') + '</tr>';
        }
        h += '</tbody></table><div class="fall"><span>全校</span><b id="fall">' + all.fam + '</b><span>家庭</span><small>在籍 ' + all.n + '人' + (all.sp ? '（特支 ' + all.sp + '）' : '') + '</small></div>' +
          '<p class="note">大きい数字が家庭数です。在校の兄弟は、いちばん下の児童の組で1と数えます。押すと児童の名前が出ます。特別支援学級の児童は、交流級の数に含めています。兄弟の欄に書かれていない兄弟は、別の家庭になります。</p></div>';
      }
      App.$('main').innerHTML = h;
    },
    click: function (t) {
      var b = t.closest('[data-fc]'); if (b) { kidsDialog(b.dataset.fc); return true; }
      if (t.closest('#fchk')) { checkDialog(); return true; }
      return false;
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
