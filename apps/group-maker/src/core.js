// グループ分けの計算（画面に依存しない。tests/core.test.mjs が直接読む）。
(function (g) {
  'use strict';
  var MIN = 2, MAX = 30;

  // 組ごとの人数。指定人数の組を作り、割り切れない分は「多い組」に回す（利用者の判断：指定より少ない組は作らない）。
  // 31人を4人組 → 5,5,5,4,4,4,4。指定人数より人が少なければ全員で1組。
  // 不変条件：合計＝n、どの組も size 以上（n < size の時の1組を除く）
  function sizes(n, size) {
    if (n <= 0) return [];
    var k = Math.max(1, Math.floor(n / size)), base = Math.floor(n / k), extra = n % k, out = [];
    for (var i = 0; i < k; i++) out.push(base + (i < extra ? 1 : 0));
    return out;
  }

  function key(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function pairSet(list) { var s = {}; (list || []).forEach(function (p) { s[key(p[0], p[1])] = 1; }); return s; }
  // 組の案から「同じ組だった2人」の一覧を作る（前回を避けるために使う）
  function pairsOf(groups) {
    var out = [];
    groups.forEach(function (gr) { for (var i = 0; i < gr.length; i++) for (var j = i + 1; j < gr.length; j++) out.push([gr[i], gr[j]]); });
    return out;
  }

  var W_APART = 1000, W_PREV = 1; // 離す組合せは必ず守る側、前回の相手は「なるべく」

  function cost(groups, apart, prev) {
    var c = 0, a = 0, p = 0;
    groups.forEach(function (gr) {
      for (var i = 0; i < gr.length; i++) for (var j = i + 1; j < gr.length; j++) {
        var k = key(gr[i], gr[j]);
        if (apart[k]) a++;
        if (prev[k]) p++;
      }
    });
    c = a * W_APART + p * W_PREV;
    return { cost: c, apart: a, prev: p };
  }

  /* ---- 目的のある組み方（docs/design.md「目的を選ぶ」） ----
     aim: { pairs:[[id,id,重み]] 同じ組なら足す, near:[[a,b]] aと同じ組に b のだれか1人もいなければ足す, wNear,
            level:{id:-2〜2} 組ごとの合計を0に寄せる, weak:{id:[技能]} つまずきの重なる児童を集める } */
  function ready(ids, apart, aim) {
    var n = ids.length, at = {}, m = { n: n, w: new Float64Array(n * n), bad: new Uint8Array(n * n), want: [], wNear: aim.wNear == null ? 4 : aim.wNear, lv: null, wk: null };
    ids.forEach(function (id, i) { at[id] = i; });
    function each(list, f) { (list || []).forEach(function (p) { var a = at[p[0]], b = at[p[1]]; if (a == null || b == null || a === b) return; f(a * n + b, p); f(b * n + a, p); }); }
    each(apart, function (k) { m.bad[k] = 1; }); each(aim.pairs, function (k, p) { m.w[k] += p[2]; });
    var want = {}; (aim.near || []).forEach(function (p) { var a = at[p[0]], b = at[p[1]]; if (a != null && b != null && !m.bad[a * n + b]) (want[a] = want[a] || []).push(b); });
    m.want = Object.keys(want).map(function (a) { return [+a, want[a]]; });
    if (aim.level) { m.lv = new Float64Array(n); ids.forEach(function (id, i) { m.lv[i] = aim.level[id] || 0; }); }
    if (aim.weak) {   // 2人の重なり：1＝同じつまずきがある、2＝どちらもつまずきがあるが重ならない
      m.wk = new Uint8Array(n * n);
      for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) { var x = aim.weak[ids[i]], y = aim.weak[ids[j]]; if (x && y && x.length && y.length) m.wk[i * n + j] = m.wk[j * n + i] = x.some(function (s) { return y.indexOf(s) >= 0; }) ? 1 : 2; }
      m.has = ids.map(function (id) { return !!(aim.weak[id] && aim.weak[id].length); });
    }
    return m;
  }
  function aimCost(m, gs) {
    var c = 0, n = m.n, g, i, j, k;
    for (g = 0; g < gs.length; g++) {
      var a = gs[g], sum = 0, top = false;
      for (i = 0; i < a.length; i++) {
        var pal = false;
        for (j = 0; j < a.length; j++) if (j !== i) { k = a[i] * n + a[j]; if (j > i) c += (m.bad[k] ? W_APART : 0) + m.w[k] + (m.wk && m.wk[k] === 2 ? 1 : 0); if (m.wk && m.wk[k] === 1) pal = true; }
        if (m.wk && m.has[a[i]] && !pal) c += 3;                 // つまずきの重なる相手が、組に1人もいない
        if (m.lv) { sum += m.lv[a[i]]; if (m.lv[a[i]] > 0.3) top = true; }
      }
      if (m.lv) c += 4 * sum * sum / a.length + (top ? 0 : 6);    // 力の合計をそろえ、教えられる児童を1人は置く
    }
    for (i = 0; i < m.want.length; i++) for (g = 0; g < gs.length; g++) if (gs[g].indexOf(m.want[i][0]) >= 0) { if (!m.want[i][1].some(function (b) { return gs[g].indexOf(b) >= 0; })) c += m.wNear; break; }
    return c;
  }
  // 目的のある組み方で、よい案を探す（初めからやり直しながら入れ替える。毎回ちがう案になるよう、出発はくじ）
  function solve(ids, size, opt) {
    var rand = opt.rand || Math.random, m = ready(ids, opt.apart, opt.aim), sz = sizes(ids.length, size), best = null, bc = Infinity, i, j, t;
    for (var rep = 0; rep < 5; rep++) {
      var a = ids.map(function (_, k) { return k; }), s = sz.slice(), gs = [], at = 0;
      for (i = a.length - 1; i > 0; i--) { j = Math.floor(rand() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; }
      for (i = s.length - 1; i > 0; i--) { j = Math.floor(rand() * (i + 1)); t = s[i]; s[i] = s[j]; s[j] = t; }
      s.forEach(function (x) { gs.push(a.slice(at, at + x)); at += x; });
      var cur = aimCost(m, gs);
      for (var it = 0; it < 5000 && cur > 0 && gs.length > 1; it++) {
        var T = 3 * Math.pow(0.02, it / 5000), g1 = Math.floor(rand() * gs.length), g2 = Math.floor(rand() * gs.length); if (g1 === g2) continue;
        var i1 = Math.floor(rand() * gs[g1].length), i2 = Math.floor(rand() * gs[g2].length);
        t = gs[g1][i1]; gs[g1][i1] = gs[g2][i2]; gs[g2][i2] = t;
        var nx = aimCost(m, gs);
        if (nx <= cur || rand() < Math.exp((cur - nx) / T)) cur = nx; else { gs[g2][i2] = gs[g1][i1]; gs[g1][i1] = t; }
      }
      if (cur < bc) { bc = cur; best = gs.map(function (g) { return g.slice(); }); }
      if (bc <= 0) break;
    }
    return { groups: best.map(function (g) { return g.map(function (k) { return ids[k]; }); }), cost: bc };
  }
  // 案の見立て（教師の画面だけに出す）。met＝避けたい2人が入った数、low＝上の児童がいない組、share＝組ごとの重なるつまずき
  function check(groups, aim) {
    var soft = pairSet((aim.pairs || []).filter(function (p) { return p[2] >= 0.5; })), out = { met: 0, all: 0, low: [], share: [] };
    groups.forEach(function (g, i) {
      pairsOf([g]).forEach(function (p) { out.all++; if (soft[key(p[0], p[1])]) out.met++; });
      if (aim.level && !g.some(function (id) { return aim.level[id] > 0.3; })) out.low.push(i);
      var n = {}; if (aim.weak) g.forEach(function (id) { (aim.weak[id] || []).forEach(function (s) { n[s] = (n[s] || 0) + 1; }); });
      out.share.push(Object.keys(n).filter(function (s) { return n[s] > 1; }).sort(function (a, b) { return n[b] - n[a]; }).slice(0, 2));
    });
    return out;
  }

  // ids をランダムに組へ分け、離す組合せ・前回の相手が同じ組にならないよう入れ替えで直す。
  // opt: { apart:[[id,id]], prev:[[id,id]], rand: ()=>[0,1) }
  // 返り値: { groups:[[id]], apart: 守れなかった離す組合せの数, prev: 前回と同じ相手の組の数 }
  function make(ids, size, opt) {
    opt = opt || {};
    var rand = opt.rand || Math.random, apart = pairSet(opt.apart), prev = pairSet(opt.prev);
    if (opt.aim && ids.length) { var r = solve(ids, size, opt), k0 = cost(r.groups, apart, prev); return { groups: r.groups, apart: k0.apart, prev: k0.prev }; }
    var a = ids.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    var sz = sizes(a.length, size), groups = [], at = 0;
    // 人数の多い組の位置もランダムにする（いつも1組目が多い、を避ける）
    for (i = sz.length - 1; i > 0; i--) { j = Math.floor(rand() * (i + 1)); t = sz[i]; sz[i] = sz[j]; sz[j] = t; }
    sz.forEach(function (s) { groups.push(a.slice(at, at + s)); at += s; });
    var cur = cost(groups, apart, prev);
    if (groups.length > 1 && cur.cost > 0) {
      // 入れ替えの山登り。悪くならない入れ替えは採る（同点でも動かして偏りを残さない）
      for (var it = 0; it < 4000 && cur.cost > 0; it++) {
        var g1 = Math.floor(rand() * groups.length), g2 = Math.floor(rand() * groups.length);
        if (g1 === g2) continue;
        var i1 = Math.floor(rand() * groups[g1].length), i2 = Math.floor(rand() * groups[g2].length);
        t = groups[g1][i1]; groups[g1][i1] = groups[g2][i2]; groups[g2][i2] = t;
        var nx = cost(groups, apart, prev);
        if (nx.cost <= cur.cost) cur = nx;
        else { groups[g2][i2] = groups[g1][i1]; groups[g1][i1] = t; }
      }
    }
    return { groups: groups, apart: cur.apart, prev: cur.prev };
  }

  // 名前の表示。mode: 'no'（出席番号）／'sei'（名字）／'full'（フルネーム）
  // 名字は姓と名の間の空白で切る。空白が無い名前は名字にできないので、フルネームのまま出す。
  // 名簿の中で名字が同じ児童は、名の1字目を添えて見分ける（例：佐藤 健・佐藤 美）。
  function splitName(name) { var m = String(name).trim().split(/[\s　]+/); return m.length >= 2 ? { sei: m[0], mei: m.slice(1).join('') } : null; }
  function labels(roster, mode) {
    var out = {}, count = {};
    if (mode === 'sei') roster.forEach(function (s) { var p = splitName(s.name); if (p) count[p.sei] = (count[p.sei] || 0) + 1; });
    roster.forEach(function (s) {
      if (mode === 'no') { out[s.key] = String(s.no); return; }
      var p = splitName(s.name);
      if (mode === 'full' || !p) { out[s.key] = p ? p.sei + ' ' + p.mei : String(s.name).trim(); return; }
      out[s.key] = count[p.sei] > 1 ? p.sei + ' ' + p.mei.charAt(0) : p.sei;
    });
    return out;
  }
  function noSpaceCount(roster) { return roster.filter(function (s) { return !splitName(s.name); }).length; }

  // 組の名前（グループ名をつける時）
  function groupName(i) { return (i + 1) + '班'; }



  // ---- 名簿の貼り付けを読む ----
  // グループ分けに要るのは番号・氏名（と組）だけなので、ここで読む。class-split の paste.js は見出しが2つ以上
  // 名前どおりでないと見出しを児童として読み、「No.」「児童氏名」「氏名」1列の表で失敗した（2026-12 の報告）。
  // 見出しは「含む」で緩く照らし、見出しが1つだけの表・見出しの無い表も読む。
  var RE_NAME = /氏名|名前|なまえ|児童名|^名$|^姓$/, RE_KANA = /ふりがな|フリガナ|よみ|ヨミ|かな|カナ/, RE_NO = /番号|^番$|^no\.?$|^ｎｏ|^#$|出席/i, RE_CLS = /^(組|学級|クラス|組名)$/;
  function half(v) { return String(v).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).trim(); }
  function cellsOf(text) {
    return String(text).replace(/\r\n?/g, '\n').split('\n').map(function (l) {
      return l.split('\t').map(function (c) { c = c.trim(); return /^".*"$/.test(c) ? c.slice(1, -1).replace(/""/g, '"').trim() : c; });
    }).filter(function (r) { return r.some(function (c) { return c !== ''; }); });
  }
  function isNo(v) { var s = half(v); return /^\d{1,2}$/.test(s) && +s >= 1 && +s <= 60; }
  function isKanaOnly(v) { return /^[ぁ-んァ-ヶー\s　・]+$/.test(v); }
  function isNameLike(v) { return v !== '' && !/^[\d\s.\-@A-Za-z_]+$/.test(half(v)) && !/@/.test(v) && !/^(男|女|男子|女子)$/.test(v); }
  function clsOfText(v) { var s = half(v), m = s.match(/(\d+)\s*組/) || s.match(/^(\d+)$/); return m ? m[1] : s; }
  function colLetter(i) { return String.fromCharCode(65 + i % 26) + '列'; }
  function parseRoster(text) {
    var rows = cellsOf(text), out = { rows: [], errors: [], cols: '' };
    if (!rows.length) return out;
    var w = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    var h = rows[0], col = { name: -1, sei: -1, mei: -1, no: -1, cls: -1 };
    h.forEach(function (c, i) {
      var n = c.replace(/[\s　]/g, '');
      if (RE_KANA.test(n)) return;
      if (n === '姓' && col.sei < 0) col.sei = i;
      else if (n === '名' && col.mei < 0) col.mei = i;
      else if (RE_NAME.test(n) && col.name < 0) col.name = i;
      else if (RE_NO.test(n) && col.no < 0) col.no = i;
      else if (RE_CLS.test(n) && col.cls < 0) col.cls = i;
    });
    var header = (col.name >= 0 || col.sei >= 0 || col.no >= 0) && !h.some(isNo);
    var body = header ? rows.slice(1) : rows;
    if (!header) col = { name: -1, sei: -1, mei: -1, no: -1, cls: -1 };
    var share = function (c, f) { var n = 0, all = 0; body.forEach(function (r) { if ((r[c] || '') !== '') { all++; if (f(r[c])) n++; } }); return all ? n / all : 0; };
    if (col.no < 0) for (var c = 0; c < w; c++) if (c !== col.name && c !== col.cls && share(c, isNo) > .8 && body.some(function (r) { return half(r[c]) === '1' || half(r[c]) === '01'; })) { col.no = c; break; }
    if (col.name < 0 && col.sei < 0) for (c = 0; c < w; c++) if (c !== col.no && share(c, isNameLike) > .8 && share(c, isKanaOnly) < .5) { col.name = c; break; }
    if (col.name < 0 && col.sei < 0) for (c = 0; c < w; c++) if (c !== col.no && share(c, isNameLike) > .8) { col.name = c; break; }
    if (col.name < 0 && col.sei < 0) { out.errors.push('氏名の列が見つかりません。見出しに「氏名」と書いた列を入れて貼ってください'); return out; }
    var seen = {};
    body.forEach(function (r, i) {
      var name = col.name >= 0 ? (r[col.name] || '') : ((r[col.sei] || '') + ' ' + (col.mei >= 0 ? r[col.mei] || '' : '')).trim();
      name = name.replace(/[\s　]+/g, ' ').trim();
      if (!name) return; // 空の行・集計の行は読み飛ばす
      var no = col.no >= 0 ? +half(r[col.no]) || 0 : 0, cls = col.cls >= 0 ? clsOfText(r[col.cls] || '') : '';
      out.rows.push({ no: no, name: name, cls: cls, line: (header ? i + 2 : i + 1) });
    });
    // 番号が無い・読めない児童は、組ごとに貼った順で振る
    var next = {};
    out.rows.forEach(function (x) { if (x.no) next[x.cls] = Math.max(next[x.cls] || 0, x.no); });
    out.rows.forEach(function (x) { if (!x.no) x.no = next[x.cls] = (next[x.cls] || 0) + 1; });
    out.rows.forEach(function (x) { var k = x.cls + '-' + x.no; if (seen[k]) out.errors.push(x.line + '行目：番号 ' + x.no + ' が重なっています（あとの行は外しました）'); seen[k] = (seen[k] || 0) + 1; });
    var dup = {}; out.rows = out.rows.filter(function (x) { var k = x.cls + '-' + x.no; if (dup[k]) return false; dup[k] = 1; return true; });
    var d = [];
    if (col.cls >= 0) d.push('組＝' + colLetter(col.cls));
    d.push('番号＝' + (col.no >= 0 ? colLetter(col.no) : 'なし（貼った順に振る）'));
    d.push('氏名＝' + (col.name >= 0 ? colLetter(col.name) : colLetter(col.sei) + (col.mei >= 0 ? '＋' + colLetter(col.mei) : '')));
    out.cols = (header ? '見出しから読んだ列：' : '見出しが無いので値の形から決めた列：') + d.join('、');
    return out;
  }

  var api = { MIN: MIN, MAX: MAX, sizes: sizes, make: make, check: check, pairsOf: pairsOf, labels: labels, splitName: splitName,
    noSpaceCount: noSpaceCount, parseRoster: parseRoster, groupName: groupName, key: key };
  g.GroupCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
