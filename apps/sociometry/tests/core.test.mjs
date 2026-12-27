// 計算とサーバーのテスト。 node --test apps/sociometry/tests/core.test.mjs
// 環境変数 SOCIO_CODE に別の Code.gs を渡すと、そのファイルで走る（改修前の版で失敗することを確かめる用）
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCode, read, stripComments } from './gas-env.mjs';

const FILE = process.env.SOCIO_CODE || null;
const j = (x) => JSON.parse(JSON.stringify(x));   // vm の別の世界の配列を比べられる形に
const term = (maxNum, extra = {}) => ({ name: '3学期', maxNum, absent: [], nonresp: [], ...extra });

for (const strip of [false, true]) {
  const tag = strip ? '（コメントを消した形）' : '';
  const G = loadCode({ strip, file: FILE });
  const row = (m, n) => m.rows.find(r => r.n === n);

  test('同じ指名が2行あっても1回に数える' + tag, () => {
    const m = G.computeMetrics_(term(3), [[1, 2], [1, 2], [2, 1], [3, 2]]);
    assert.equal(row(m, 2).in, 2);
    assert.equal(row(m, 1).out, 1);
    assert.equal(m.edges.length, 3);
    assert.equal(m.dupCount, 1);
    assert.equal(row(m, 2).rate, 1);   // 2人のうち2人が挙げた
  });

  test('未回答の児童：指名と相互は不明、被指名率の分母は回答者' + tag, () => {
    // 1↔2 相互、3→5（5は未回答）、4→1、4→3
    const m = G.computeMetrics_(term(5, { nonresp: [5] }), [[1, 2], [2, 1], [3, 5], [4, 1], [4, 3]]);
    assert.equal(m.R, 4);
    assert.deepEqual(j(m.nonresp), [5]);
    assert.equal(row(m, 5).out, null);
    assert.equal(row(m, 5).mutual, null);
    assert.equal(row(m, 5).rate, 1 / 4);          // 挙げることができたのは回答者4人
    assert.equal(row(m, 1).rate, 2 / 3);          // 自分以外の回答者3人のうち2人
    assert.equal(row(m, 3).toNonresp, 1);
    assert.equal(G.statusOf_(row(m, 3)), '相互ゼロ（未回答者を指名）');
    assert.equal(G.statusOf_(row(m, 5)), '未回答（相互は不明）');
    assert.equal(G.statusOf_(row(m, 4)), '被指名ゼロ');   // 被指名ゼロを優先して出す
    assert.equal(G.statusOf_({ isolate: false, nonresp: false, mutual: 0, toNonresp: 0 }), '相互ゼロ');
    const es = j(G.edgeListOf_(m));
    assert.deepEqual(es.find(e => e.a === 3 && e.b === 5), { a: 3, b: 5, mutual: false, unknown: true });
    assert.deepEqual(es.find(e => e.a === 4 && e.b === 1), { a: 4, b: 1, mutual: false });
  });

  test('未回答がいなければ被指名率は 在籍−1 が分母（1・2学期の値が変わらない）' + tag, () => {
    const m = G.computeMetrics_(term(5), [[1, 2], [3, 2], [4, 2]]);
    assert.equal(row(m, 2).rate, 3 / 4);
  });

  test('未回答と書かれていても指名の行があれば回答したとみなす' + tag, () => {
    const m = G.computeMetrics_(term(3, { nonresp: [1, 3] }), [[1, 2]], { 1: true });
    assert.deepEqual(j(m.nonresp), [3]);
    assert.deepEqual(j(m.nonrespIgnored), [1]);
  });

  test('指名の行が無い児童を知らせる（0人の行がある児童は知らせない）' + tag, () => {
    const m = G.computeMetrics_(term(4, { nonresp: [4] }), [[1, 2]], { 1: true, 3: true });
    assert.deepEqual(j(m.noInput), [2]);
  });

  test('相互の増減：片方が未回答のペアは判定できないに分ける' + tag, () => {
    const prev = G.computeMetrics_(term(4), [[1, 2], [2, 1], [3, 4], [4, 3]]);
    const last = G.computeMetrics_(term(4, { nonresp: [4] }), [[1, 2], [2, 1], [1, 3], [3, 1], [3, 4]]);
    const c = j(G.compareMutual_(prev, last));
    assert.deepEqual(c, { gained: ['1-3'], lost: [], unknown: ['3-4'] });
  });

  test('クリーク分析は未回答の児童を分類に入れない' + tag, () => {
    const m = G.computeMetrics_(term(5, { nonresp: [5] }), [[1, 2], [2, 1], [1, 3], [3, 1], [2, 3], [3, 2], [4, 5]]);
    const r = j(G.analyzeCliques_(m, G.edgeListOf_(m)));
    assert.deepEqual(r.cliques, [{ id: 1, members: [1, 2, 3], size: 3 }]);
    assert.deepEqual(r.chained, []);
    assert.deepEqual(r.pairs, []);
  });

  test('指名シートの行の読み取り：C列が空の行は回答済み（0人）' + tag, () => {
    const g = j(G.groupNominationRows_([['3学期', 1, 2], ['3学期', 3, ''], ['', 4, 5], ['3学期', 2, 2], ['2学期', 1, 3]]));
    assert.deepEqual(g.edges, { '3学期': [[1, 2]], '2学期': [[1, 3]] });
    assert.deepEqual(g.answered, { '3学期': { 1: true, 3: true, 2: true }, '2学期': { 1: true } });
  });

  test('1人分の行の差し替え：ほかの行は値も順番も変えない' + tag, () => {
    const vals = [['2学期', 1, 4], ['3学期', 1, 2], ['3学期', 1, 3], ['3学期', 2, 1], ['2学期', 2, 3], ['', '', '']];
    assert.deepEqual(j(G.replaceNominatorRows_(vals, '3学期', 1, 'named', [5, 3, 3, 1])),
      [['2学期', 1, 4], ['3学期', 1, 3], ['3学期', 1, 5], ['3学期', 2, 1], ['2学期', 2, 3]]);   // 本人と重複は除く
    assert.deepEqual(j(G.replaceNominatorRows_(vals, '3学期', 1, 'none', [])),
      [['2学期', 1, 4], ['3学期', 1, ''], ['3学期', 2, 1], ['2学期', 2, 3]]);
    assert.deepEqual(j(G.replaceNominatorRows_(vals, '3学期', 1, 'absent', [])),
      [['2学期', 1, 4], ['3学期', 2, 1], ['2学期', 2, 3]]);
    // 新しい児童はその学期の最後の行の後へ
    assert.deepEqual(j(G.replaceNominatorRows_(vals, '3学期', 9, 'named', [1])),
      [['2学期', 1, 4], ['3学期', 1, 2], ['3学期', 1, 3], ['3学期', 2, 1], ['3学期', 9, 1], ['2学期', 2, 3]]);
    // 学期の行が無ければ末尾へ
    assert.deepEqual(j(G.replaceNominatorRows_([['2学期', 1, 4]], '3学期', 2, 'named', [1])),
      [['2学期', 1, 4], ['3学期', 2, 1]]);
  });

  test('未回答番号の出し入れ' + tag, () => {
    assert.deepEqual(j(G.setNonresp_([7, 3], 5, true)), [3, 5, 7]);
    assert.deepEqual(j(G.setNonresp_([3, 5, 7], 5, false)), [3, 7]);
    assert.deepEqual(j(G.parseNums_('3、5，7 9')), [3, 5, 7, 9]);
  });

  test('JSON をテンプレートに埋めても script が閉じない' + tag, () => {
    assert.ok(!/<\/script/i.test(G.jsonForHtml_({ name: '</script><b>' })));
    assert.equal(JSON.parse(G.jsonForHtml_({ name: '</script>' })).name, '</script>');
  });
}

/* ---------- 模擬のスプレッドシートで、保存と読み取りの往復 ---------- */
const BOOK = () => ({
  '設定': [['学期', '最大出席番号', '除外番号'], ['2学期', 5, ''], ['3学期', 5, '4']],
  '名簿': [['出席番号', '氏名', '表示名', '匿名'], [1, '佐藤 健太', '', 'QX'], [2, '鈴木 美咲', '', 'MB'], [3, '高橋 翔', '', 'TT'], [5, '伊藤 結衣', '', 'KR']],
  '指名': [['学期', 'A', 'B'], ['2学期', 1, 2], ['2学期', 2, 1], ['3学期', 2, 1], ['2学期', 3, 1]],
});

test('saveNomination：名前・0人・欠席・未入力に戻す', () => {
  const G = loadCode({ strip: true, sheets: BOOK(), file: FILE });
  const edge = G.__book['指名'], conf = G.__book['設定'];
  G.saveNomination('3学期', 1, 'named', [2, 3]);
  assert.deepEqual(edge.getRange(2, 1, edge.getLastRow() - 1, 3).getValues(),
    [['2学期', 1, 2], ['2学期', 2, 1], ['3学期', 2, 1], ['3学期', 1, 2], ['3学期', 1, 3], ['2学期', 3, 1]]);
  G.saveNomination('3学期', 3, 'absent', []);
  assert.equal(conf.getRange(3, 4).getValue(), '3');
  assert.equal(String(conf.getRange(1, 4).getValue()).startsWith('未回答番号'), true);   // 見出しを足す
  G.saveNomination('3学期', 3, 'none', []);
  assert.equal(conf.getRange(3, 4).getValue(), '');                                     // 欠席を取り消す
  G.saveNomination('3学期', 1, 'named', []);   // 誰も選ばずに保存＝未入力に戻す
  assert.deepEqual(edge.getRange(2, 1, edge.getLastRow() - 1, 3).getValues(),
    [['2学期', 1, 2], ['2学期', 2, 1], ['3学期', 2, 1], ['3学期', 3, ''], ['2学期', 3, 1]]);
  assert.equal(edge.getRange(7, 1).getValue(), '');   // 短くなった分の行を消す
  assert.throws(() => G.saveNomination('3学期', 4, 'named', [1]), /在籍にいません/);   // 除外番号
  assert.throws(() => G.saveNomination('3学期', 1, 'x', []), /不正/);
  assert.throws(() => G.saveNomination('4学期', 1, 'none', []), /学期「4学期」/);
});

test('entryPayload_：入力画面に渡す材料', () => {
  const G = loadCode({ strip: true, sheets: BOOK(), file: FILE });
  G.saveNomination('3学期', 3, 'none', []);
  G.saveNomination('3学期', 5, 'absent', []);
  const p = j(G.entryPayload_('3学期'));
  assert.equal(p.ver, 7);
  assert.deepEqual(p.kids.map(k => k.n), [1, 2, 3, 5]);
  assert.equal(p.kids[0].name, '佐藤 健太');
  assert.deepEqual(p.rows, { 2: [1] });
  assert.deepEqual(p.answered, { 2: true, 3: true });
  assert.deepEqual(p.nonresp, [5]);
});

test('loadMetrics_ は 0人の行を回答済みとして扱う', () => {
  const G = loadCode({ strip: true, sheets: BOOK(), file: FILE });
  G.saveNomination('3学期', 3, 'none', []);
  G.saveNomination('3学期', 5, 'absent', []);
  const { m } = G.loadMetrics_('3学期');
  assert.deepEqual(j(m.noInput), [1]);
  assert.deepEqual(j(m.nonresp), [5]);
  assert.match(G.dataWarnings_(m, G.readRoster_()), /指名の行が無い：1 佐藤 健太/);
});

/* ---------- 画面が呼ぶ関数が、宣言された大域の関数か（principles/gas-javascript-notes.md §9） ---------- */
test('画面が呼ぶサーバーの関数は、すべて function 名前( で宣言されている', () => {
  const code = FILE ? null : read('Code.gs');
  if (!code) return;
  const names = new Set();
  const side = read('Sidebar.html');
  for (const m of side.matchAll(/run\('(\w+)'/g)) names.add(m[1]);
  for (const m of side.matchAll(/\}\)\.(\w+)\(\);/g)) names.add(m[1]);
  for (const f of ['EntryView.html', 'App.html']) for (const m of read(f).matchAll(/call\('(\w+)'/g)) names.add(m[1]);
  assert.ok(['getPanelInfo', 'saveNomination', 'showEntry', 'apiLoad'].every(n => names.has(n)), [...names].join(','));
  assert.match(stripComments(code), /^function doGet\(/m);
  // テンプレートが差し込む部品は、ファイルがあり、サーバーの関数 include_ が宣言されている
  for (const f of ['App.html', 'Entry.html', 'Sociogram.html']) {
    for (const m of read(f).matchAll(/include_\('(\w+)'\)/g)) assert.ok(read(m[1] + '.html').length > 0, m[1]);
  }
  assert.match(stripComments(code), /^function include_\(/m);
  for (const n of names) {
    assert.ok(!n.endsWith('_'), n + ' は _ で終わるので画面から呼べない');
    assert.ok(new RegExp('^function ' + n + '\\(', 'm').test(stripComments(code)), n + ' が宣言されていない');
  }
});

test('版番号が Code.gs と画面のファイルで一致している', () => {
  if (FILE) return;
  const v = /const SOCIO_VER = (\d+);/.exec(read('Code.gs'))[1];
  for (const f of ['Sidebar.html', 'SocioView.html', 'EntryView.html', 'App.html']) {
    assert.equal(/var WANT = (\d+);/.exec(read(f))?.[1], v, f);
  }
});

/* ---------- ウェブアプリの材料 ---------- */
const BOOK2 = () => ({
  '設定': [['学期', '最大出席番号', '除外番号', '未回答'], ['2学期', 4, '', ''], ['3学期', 4, '', '4']],
  '名簿': [['出席番号', '氏名', '表示名', '匿名'], [1, '佐藤 健太', '', 'QX'], [2, '鈴木 美咲', '', 'MB'], [3, '高橋 翔', '', 'TT'], [4, '伊藤 結衣', '', 'KR']],
  '指名': [['学期', 'A', 'B'],
    ['2学期', 1, 2], ['2学期', 2, 1], ['2学期', 3, 4], ['2学期', 4, 3], ['2学期', 1, 3],
    ['3学期', 1, 2], ['3学期', 2, 1], ['3学期', 3, 4], ['3学期', 1, 3], ['3学期', 2, 3]],
});

test('appData_：全学期の結果を1回で組み立てる', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE });
  const d = j(G.appData_());
  assert.equal(d.ver, 7);
  assert.deepEqual(d.terms, ['2学期', '3学期']);
  assert.equal(d.per['3学期'].R, 3);
  assert.equal(d.per['3学期'].ranking[0].n, 3);                       // 3番は自分以外の回答者2人の両方から（被指名率100%）
  assert.equal(d.per['3学期'].ranking.find(r => r.n === 4).status, '未回答（相互は不明）');
  assert.equal(d.per['3学期'].socio.edges.find(e => e.a === 3 && e.b === 4).unknown, true);
  assert.equal(d.per['3学期'].entry.kids.length, 4);
  assert.equal(d.sheetUrl, 'https://docs.google.com/spreadsheets/d/SSID');
  // 推移：3-4 の相互は、3学期に4番が未回答なので「判定できない」
  assert.deepEqual(d.change.unknown, ['3 高橋 翔 ↔ 4 伊藤 結衣']);
  assert.deepEqual(d.change.lost, []);
  assert.equal(d.change.totals[1].mean, 1.7);                         // 指名5件 ÷ 回答者3人
  assert.equal(d.change.rates.length, 4);
  assert.equal(d.change.rates.find(r => r.n === 4).vals[1], 1 / 3);   // 4番を挙げられたのは回答者3人
});

test('appData_：学期が1つなら変容は無い', () => {
  const b = BOOK2(); b['設定'] = b['設定'].slice(0, 2);
  const G = loadCode({ strip: true, sheets: b, file: FILE });
  assert.equal(G.appData_().change, null);
});

test('doGet：読めない時も画面にエラーを渡す', () => {
  const G = loadCode({ strip: true, sheets: {}, file: FILE });
  let payload = null;
  G.HtmlService = { createHtmlOutputFromFile: () => ({ getContent: () => '' }), createTemplate: () => { const t = { evaluate: () => ({ setTitle: () => ({ addMetaTag: () => 'page' }) }) }; return new Proxy(t, { set: (o, k, v) => { if (k === 'payload') payload = v; o[k] = v; return true; } }); } };
  assert.equal(G.doGet(), 'page');
  assert.match(JSON.parse(payload).error, /「設定」シートがありません/);
});

// サーバーの呼び出しの数（実物では1回ごとに通信がある）。ウェブアプリから開いた形で数える
test('ウェブアプリの読み込み1回で、スプレッドシートを開くのは1回・読み出しは3回', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, webapp: true });
  const d = j(G.appData_());
  assert.equal(d.per['3学期'].R, 3);                // 覚えた ID のシートを読めている
  const c = G.__calls();
  assert.equal(c.openById, 1, JSON.stringify(c));
  assert.equal(c.read, 3, JSON.stringify(c));       // 設定・指名・名簿を1回ずつ
});

test('保存1回で、スプレッドシートを開くのは1回。見出しは要る時だけ確かめる', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, webapp: true });
  G.saveNomination('3学期', 3, 'named', [1, 2]);
  const named = G.__calls();
  assert.equal(named.openById, 1, JSON.stringify(named));
  assert.equal(named.read, 4, JSON.stringify(named)); // 設定・名簿（転入・転出で在籍が変わる）・指名の行・未回答の欄
  const G2 = loadCode({ strip: true, sheets: BOOK2(), file: FILE, webapp: true });
  G2.saveNomination('3学期', 3, 'absent', []);
  assert.equal(String(G2.__book['設定'].getRange(1, 4).getValue()), '未回答');   // 既にある見出しは書き換えない
  assert.equal(String(G2.__book['設定'].getRange(3, 4).getValue()), '3, 4');
  const G3 = loadCode({ strip: true, sheets: BOOK(), file: FILE, webapp: true });   // 見出しの無いシート
  G3.saveNomination('3学期', 3, 'none', []);
  assert.match(String(G3.__book['指名'].getRange('G2').getValue()), /C列が空の行/);
  G3.saveNomination('3学期', 2, 'absent', []);
  assert.match(String(G3.__book['設定'].getRange(1, 4).getValue()), /未回答番号/);
});

test('名簿のE列の性別を読む（男・女・M・F。ほかは空）', () => {
  const b = BOOK2(); b['名簿'] = b['名簿'].map((r, i) => r.concat([['性別', '男', '女子', 'm', '？'][i]]));
  const G = loadCode({ strip: true, sheets: b, file: FILE });
  const d = j(G.appData_());
  assert.deepEqual(d.per['3学期'].socio.nodes.map(n => n.sex), ['M', 'F', 'M', '']);
});

// 1ファイルで貼る形（dist/Code.gs）：画面の HTML を全部持ち、HTML ファイルが無くても画面を作れる
test('dist/Code.gs は src と同じ動きで、画面の HTML を全部持つ', async () => {
  const fs = await import('node:fs'); const path = await import('node:path'); const { fileURLToPath } = await import('node:url');
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'Code.gs');
  const G = loadCode({ sheets: BOOK2(), file: dist });
  for (const n of ['App', 'SocioView', 'EntryView', 'Analysis', 'Seats', 'Sidebar', 'Sociogram', 'Entry']) assert.equal(G.htmlSrc_(n), read(n + '.html'), n);
  assert.equal(j(G.appData_()).per['3学期'].R, 3);
  assert.equal(fs.readFileSync(dist, 'utf8').includes(read('Code.gs')), true, 'src/Code.gs をそのまま含む（python3 scripts/build.py で作り直す）');
});

/* ---------- 全員で1つのウェブアプリ（アクセスしているユーザーとして実行） ---------- */
const doGetPayload = (G, param) => {
  let payload = null;
  G.HtmlService = { createHtmlOutputFromFile: () => ({ getContent: () => '' }), createTemplate: () => { const t = { evaluate: () => ({ setTitle: () => ({ addMetaTag: () => 'page' }) }) }; return new Proxy(t, { set: (o, k, v) => { if (k === 'payload') payload = v; o[k] = v; return true; } }); } };
  G.doGet(param ? { parameter: param } : undefined);
  return JSON.parse(payload);
};

test('中央：シートが決まっていない人には最初の画面（setup）を出す', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: {} });
  const d = doGetPayload(G);
  assert.equal(d.setup, true); assert.equal(d.error, undefined);
});

test('中央：新しいシートを作ると、3つのシートを整え、最初の空のシートを消し、使う人の分として覚える', () => {
  const G = loadCode({ strip: true, sheets: {}, file: FILE, central: {} });
  const d = j(G.apiCreateSheet());
  const n = G.__created[0];
  assert.deepEqual(Object.keys(n.__book).sort(), ['名簿', '指名', '設定'].sort());
  assert.match(n.__name, /^ソシオメトリ分析（\d{4}年度）$/);
  assert.equal(G.__userProps.SOCIO_SS_ID, n.getId());
  assert.deepEqual(d.terms, [], '使わない学期の行を作らない（学期は名簿を貼る時に選ぶ）');
  assert.equal(d.fy, d.nowFy);
});

test('名簿を貼る：番号つき・氏名だけ・Excel の列・見出し・全角の番号を読む', () => {
  const G = loadCode({ strip: true, file: FILE });
  const p = (t) => j(G.parseRosterText_(t));
  assert.deepEqual(p('佐藤 健太\n鈴木　美咲\n\n高橋 翔').rows.map(r => r.n + r.name), ['1佐藤 健太', '2鈴木 美咲', '3高橋 翔']);
  const x = p('番号\t氏名\tふりがな\n1\t佐藤 健太\tさとう\n2\t鈴木 美咲\tすずき\n４\t田中 陽菜\tたなか');
  assert.deepEqual(x.rows.map(r => r.n + r.name), ['1佐藤 健太', '2鈴木 美咲', '4田中 陽菜']);
  assert.equal(x.max, 4); assert.deepEqual(x.missing, [3]);
  assert.deepEqual(p('1. 佐藤 健太\n2 鈴木 美咲').rows.map(r => r.n), [1, 2]);
  assert.match(p('1 佐藤\n1 鈴木').error, /1番が2回/);
  assert.match(p('\n').error, /読み取れません/);
});

test('名簿を貼る：保存すると名簿と選んだ学期の行を置き、同じ番号の表示名・ラベル・性別は残す', () => {
  const G = loadCode({ strip: true, sheets: {}, file: FILE, central: {} });
  G.apiCreateSheet();
  const n = G.__created[0];
  n.__book['名簿'].getRange(2, 1, 1, 5).setValues([[1, '旧', 'ケン', 'QX', '男']]);
  const d = j(G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲\n4\t田中 陽菜', '3学期'));
  assert.deepEqual(d.terms, ['3学期']);
  assert.deepEqual(n.__book['名簿'].getRange(2, 1, 3, 5).getValues(), [[1, '佐藤 健太', 'ケン', 'QX', '男'], [2, '鈴木 美咲', '', '', ''], [4, '田中 陽菜', '', '', '']]);
  assert.deepEqual(n.__book['設定'].getRange(2, 1, 1, 3).getValues(), [['3学期', 4, '3']]);
  assert.equal(d.per['3学期'].entry.kids.length, 3);
  G.apiSetRoster('佐藤 健太\n鈴木 美咲', '3学期');   // 同じ学期は行を書き換える（増やさない）
  assert.deepEqual(n.__book['設定'].getRange(2, 1, 2, 3).getValues(), [['3学期', 2, ''], ['', '', '']]);
  assert.equal(n.__book['名簿'].getRange(4, 2).getValue(), '田中 陽菜', '貼った名簿に無い児童の行は消さない（前の学期の結果に名前が要る）');
  assert.deepEqual(n.__book['設定'].getRange(2, 3).getValue(), '');
  assert.throws(() => G.apiSetRoster('1 a\n1 b', '3学期'), /2回/);
});

test('中央：URL で今のシートを使う。開けない URL は理由を返す', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: {} });
  assert.throws(() => G.apiUseSheet('https://example.com/x'), /URL を貼って/);
  assert.throws(() => G.apiUseSheet('https://docs.google.com/spreadsheets/d/' + 'Z'.repeat(30) + '/edit'), /開けません/);
  const made = G.apiCreateSheet(), id = G.__created[0].getId();
  G.__userProps.SOCIO_SS_ID = 'OTHER';
  G.SS_CACHE_ = null;
  const d = j(G.apiUseSheet('https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=0'));
  assert.equal(G.__userProps.SOCIO_SS_ID, id);
  assert.deepEqual(d.terms, j(made).terms);
  assert.equal(d.fy, d.nowFy);
});

test('過年度：使ったシートを年度つきで覚え、読むだけで開く。使うシートは替わらない', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' }, sheetName: 'ソシオメトリ分析（2020年度）' } });
  const old = j(G.apiLoad()); assert.deepEqual([old.fy, old.years], [2020, [2020]]);
  const now = j(G.apiCreateSheet()), id = G.__created[0].getId(); assert.deepEqual(now.years, [now.nowFy, 2020]); assert.equal(now.past, undefined);
  const past = j(G.apiPast(2020)); assert.ok(past.past); assert.equal(past.fy, 2020); assert.deepEqual(past.per, old.per); assert.equal(G.__userProps.SOCIO_SS_ID, id);
  assert.throws(() => G.apiPast(2019), /覚えていません/);
});

test('年度替わり：古いシートに次の年度のシートを書き残し、古い方を使っている人も、次に開いた時に新しいシートへ替わる', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' }, sheetName: 'ソシオメトリ分析（2020年度）' } });
  const d = j(G.apiCreateSheet()), id = G.__created[0].getId();
  assert.deepEqual(j(G.__book['次の年度'].g), [['年度', 'シートのID'], [d.nowFy, id]]);
  G.__userProps.SOCIO_SS_ID = 'SSID'; vm.runInContext('SS_CACHE_ = null', G);
  const e = j(G.apiLoad()); assert.equal(G.__userProps.SOCIO_SS_ID, id); assert.equal(e.fy, e.nowFy); assert.deepEqual(e.years, [e.nowFy, 2020]);
});
test('年度替わり：校務盤が作ったシート（名簿・設定・指名だけ）に付いて行き、足りない物を足す。名簿は消さない', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' }, sheetName: 'ソシオメトリ分析（2020年度）' } });
  const n = G.SpreadsheetApp.create('ソシオメトリ分析（' + j(G.apiLoad()).nowFy + '年度）'), put = (name, rows) => n.insertSheet(name).getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  put('名簿', [['出席番号', '氏名', '表示名（任意・図用）', '匿名ラベル（分析用）', '性別（男・女／任意）'], [1, '今 一', '', '', ''], [2, '今 二', '', '', '']]); put('設定', [['学期', '最大出席番号', '除外番号（欠番・転出／カンマ区切り）'], ['1学期', 2, '']]); put('指名', [['学期', '指名する番号(A)', '指名される番号(B)']]);
  G.__book['次の年度'] = null; G.SpreadsheetApp.openById('SSID').insertSheet('次の年度').getRange(1, 1, 2, 2).setValues([['年度', 'シートのID'], [2099, n.getId()]]);
  vm.runInContext('SS_CACHE_ = null', G); const d = j(G.apiLoad());
  assert.equal(G.__userProps.SOCIO_SS_ID, n.getId()); assert.deepEqual(d.roster.map(x => x.name), ['今 一', '今 二']); assert.deepEqual(d.terms, ['1学期']); assert.equal(d.per['1学期'].N, 2);
  /* 開けない時は、今のシートのまま */
  const H = loadCode({ strip: true, sheets: { ...BOOK2(), '次の年度': [['年度', 'シートのID'], [2099, 'GONE']] }, file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' }, sheetName: 'ソシオメトリ分析（2020年度）' } });
  assert.equal(j(H.apiLoad()).fy, 2020); assert.equal(H.__userProps.SOCIO_SS_ID, 'SSID');
});

test('中央：前の版のスクリプト共通の ID は、持ち主が自分の時だけ引き継ぐ', () => {
  const mine = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { scriptProps: { SOCIO_SS_ID: 'SSID' }, email: 'me@t.jp', owner: 'me@t.jp' } });
  assert.equal(j(mine.apiLoad()).per['3学期'].R, 3);
  assert.equal(mine.__userProps.SOCIO_SS_ID, 'SSID');
  const other = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { scriptProps: { SOCIO_SS_ID: 'SSID' }, email: 'you@t.jp', owner: 'me@t.jp' } });
  assert.throws(() => other.apiLoad(), /^Error: NO_SHEET/);
  assert.equal(doGetPayload(other).setup, true);
  assert.equal(other.__userProps.SOCIO_SS_ID, undefined);
});

test('中央：覚えたシートを開けない時（消した等）は最初の画面', () => {
  const G = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'GONE' } } });
  assert.equal(doGetPayload(G).setup, true);
});

test('中央：教師のドメインを決めてあれば、ほかのアドレスでは開けない・書けない', () => {
  const sp = { SOCIO_TEACHER_DOMAIN: 't.example.jp' };
  const kid = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { scriptProps: sp, userProps: { SOCIO_SS_ID: 'SSID' }, email: '12345678@s.example.jp' } });
  assert.match(doGetPayload(kid).error, /教職員のアカウント/);
  assert.throws(() => kid.saveNomination('3学期', 3, 'none', []), /教職員のアカウント/);
  assert.throws(() => kid.apiCreateSheet(), /教職員のアカウント/);
  const t = loadCode({ strip: true, sheets: BOOK2(), file: FILE, central: { scriptProps: sp, userProps: { SOCIO_SS_ID: 'SSID' }, email: 'a@t.example.jp' } });
  assert.equal(doGetPayload(t).per['3学期'].R, 3);
  assert.equal(doGetPayload(t, { setup: '1' }).setup, true);   // ?setup=1 はシートがあっても最初の画面
  t.saveNomination('3学期', 3, 'none', []);                       // 文書のロックが無くても保存できる
});

test('中央：匿名ラベルはラベルの無い児童にだけ、使っていない記号で付ける', () => {
  const b = BOOK2(); b['名簿'] = b['名簿'].map((r, i) => (i === 1 ? [r[0], r[1], r[2], 'AB'] : r.slice(0, 3).concat(i ? [''] : [r[3] || '匿名'])));
  const G = loadCode({ strip: true, sheets: b, file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiAnonLabels();
  const labels = G.__book['名簿'].getRange(2, 4, b['名簿'].length - 1, 1).getValues().map(r => r[0]);
  assert.equal(labels[0], 'AB');
  assert.ok(labels.slice(1).every(x => /^[A-Z]{2}$/.test(x) && x !== 'AB'), JSON.stringify(labels));
  assert.equal(new Set(labels).size, labels.length);
});

/* ---------- 転入・転出 ---------- */
const TBOOK = () => ({
  '設定': [['学期', '最大出席番号', '除外番号', '未回答'], ['1学期', 4, '', ''], ['2学期', 4, '', '']],
  '名簿': [['出席番号', '氏名', '表示名', '匿名', '性別'], [1, '佐藤 健太', '', '', ''], [2, '鈴木 美咲', '', '', ''], [3, '高橋 翔', '', '', ''], [4, '田中 陽菜', '', '', '']],
  '指名': [['学期', 'A', 'B'], ['1学期', 1, 2], ['1学期', 2, 1], ['1学期', 3, 1], ['2学期', 1, 2], ['2学期', 2, 1], ['2学期', 3, 1]],
});
const kidsOf = (d, t) => d.per[t].entry.kids.map(k => k.n).join();

test('転出：その学期から在籍を外し、前の学期の結果は残す。まだ無い学期にも効く', () => {
  const G = loadCode({ strip: true, sheets: TBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  let d = j(G.apiTransferOut(3, '2学期'));
  assert.equal(kidsOf(d, '1学期'), '1,2,3,4');
  assert.equal(kidsOf(d, '2学期'), '1,2,4');
  assert.equal(d.per['2学期'].ranking.length, 3);
  assert.equal(G.__book['名簿'].getRange(4, 12).getValue(), '2学期');
  assert.equal(G.__book['設定'].getRange(3, 3).getValue(), '', '設定の除外番号は書き換えない');
  assert.deepEqual(d.roster.find(r => r.n === 3), { n: 3, name: '高橋 翔', tin: '', tout: '2学期' });
  d = j(G.apiTransferUndo(3, 'out'));
  assert.equal(kidsOf(d, '2学期'), '1,2,3,4', '取り消すと戻る');
  d = j(G.apiTransferOut(4, '3学期'));   // 設定にまだ無い学期：今ある学期では在籍のまま
  assert.equal(kidsOf(d, '2学期'), '1,2,3,4');
  G.__book['設定'].getRange(4, 1, 1, 2).setValues([['3学期', 4]]);
  assert.equal(j(G.apiLoad()).per['3学期'].entry.kids.map(k => k.n).join(), '1,2,3', '次の学期を作ると外れている');
});

test('転入：いちばん後ろの次の番号。その学期から在籍し、前の学期には出ない。指名が無ければ取り消せる', () => {
  const G = loadCode({ strip: true, sheets: TBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiTransferOut(3, '2学期');
  let d = j(G.apiTransferIn('  山田　花子 ', '2学期'));
  assert.equal(kidsOf(d, '1学期'), '1,2,3,4');
  assert.equal(kidsOf(d, '2学期'), '1,2,4,5', '3番は使い回さず5番');
  assert.deepEqual(G.__book['名簿'].getRange(6, 1, 1, 2).getValues(), [[5, '山田 花子']]);
  assert.equal(G.__book['名簿'].getRange(6, 11).getValue(), '2学期');
  G.saveNomination('2学期', 5, 'named', [1]);
  assert.equal(j(G.apiLoad()).per['2学期'].ranking.find(r => r.n === 1).in, 2, '転入した児童の指名を数える');
  assert.throws(() => G.apiTransferUndo(5, 'in'), /指名が入っている/);
  d = j(G.apiTransferIn('木村 大翔', '3学期'));   // 次の学期から：今ある学期には出ない
  assert.equal(kidsOf(d, '2学期'), '1,2,4,5');
  d = j(G.apiTransferUndo(6, 'in'));
  assert.equal(d.roster.map(r => r.n).join(), '1,2,3,4,5', '指名の無い転入は名簿から消せる');
  assert.throws(() => G.apiTransferIn('', '2学期'), /氏名/);
});

/* ---------- 調査の区切り（学期・月）と回を足す ---------- */
const MBOOK = () => ({
  '設定': [['学期', '最大出席番号', '除外番号', '未回答']],
  '名簿': [['出席番号', '氏名', '表示名', '匿名', '性別'], [1, '佐藤 健太', '', '', ''], [2, '鈴木 美咲', '', '', ''], [3, '高橋 翔', '', '', ''], [4, '田中 陽菜', '', '', '']],
  '指名': [['学期', 'A', 'B']],
});
test('区切り：既定は学期。月ごとに替えると、今ある回を今の月1つにまとめ、転入・転出の回も付け替える', () => {
  const G = loadCode({ strip: true, sheets: MBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  let d = j(G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲\n4\t田中 陽菜', '2学期'));
  assert.equal(d.unit, '学期');
  G.apiTransferOut(2, '2学期');
  d = j(G.apiSetUnit('月', '9月'));
  assert.equal(d.unit, '月');
  assert.deepEqual(d.terms, ['9月']);
  assert.equal(kidsOf(d, '9月'), '1,4', '除外（3番）と転出（2番）を引き継ぐ');
  assert.equal(G.__book['名簿'].getRange(3, 12).getValue(), '9月');
  assert.equal(G.__book['設定'].getRange(2, 6).getValue(), '月');
});
test('回を足す：暦の順に並べ、在籍は直前の回から引き継ぐ。月ごとで10回でも組み立てられる', () => {
  const G = loadCode({ strip: true, sheets: MBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲\n3\t高橋 翔\n4\t田中 陽菜', '1学期');
  G.apiSetUnit('月', '5月');
  G.apiAddTerm('9月');
  let d = j(G.apiAddTerm('7月'));
  assert.deepEqual(d.terms, ['5月', '7月', '9月'], '後から足した7月は5月と9月の間');
  assert.throws(() => G.apiAddTerm('7月'), /もうあります/);
  assert.throws(() => G.apiAddTerm('2学期'), /選べません/);
  G.saveNomination('5月', 1, 'named', [2]);
  assert.throws(() => G.apiSetUnit('学期', '1学期'), /替えられません/);
  ['6月', '10月', '11月', '12月', '1月', '2月', '3月'].forEach(m => G.apiAddTerm(m));
  d = j(G.apiLoad());
  assert.equal(d.terms.length, 10);
  assert.deepEqual(d.terms, ['5月', '6月', '7月', '9月', '10月', '11月', '12月', '1月', '2月', '3月']);
  assert.equal(d.change.terms.length, 10, '推移も10回');
});
test('転入・転出：まだ無い月を選ぶと、暦の順で今ある回の間に効く', () => {
  const G = loadCode({ strip: true, sheets: MBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲\n3\t高橋 翔\n4\t田中 陽菜', '1学期');
  G.apiSetUnit('月', '4月');
  G.apiAddTerm('9月');
  let d = j(G.apiTransferOut(2, '6月'));   // 6月は無い：4月には在籍、9月からは外れる
  assert.equal(kidsOf(d, '4月'), '1,2,3,4');
  assert.equal(kidsOf(d, '9月'), '1,3,4');
  d = j(G.apiAddTerm('6月'));
  assert.equal(kidsOf(d, '6月'), '1,3,4', '足した6月から外れる');
});

/* ---------- 席替え：記録・前の方・テンプレート ---------- */
test('席替え：決めた席を記録し、取り消せる。前の方の児童とテンプレートを保存する', () => {
  const G = loadCode({ strip: true, sheets: MBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲\n3\t高橋 翔\n4\t田中 陽菜', '1学期');
  let d = j(G.apiSaveSeats({ type: '標準', cells: [[1, 0, 100, 140], [2, 0, 180, 140], [3, 1, 340, 140], [4, 1, 420.4, 140]] }));
  assert.equal(d.seats.rounds.length, 1);
  assert.deepEqual(d.seats.rounds[0].cells, [[1, 0, 100, 140], [2, 0, 180, 140], [3, 1, 340, 140], [4, 1, 420, 140]], '位置は整数に丸めて残す');
  assert.equal(d.seats.rounds[0].type, '標準');
  assert.throws(() => G.apiSaveSeats({ type: '標準', cells: [[1, 0, 0, 0], [1, 1, 0, 0]] }), /同じ児童/);
  // 同じ分にもう一度決めると、前の分を置き換える（押し直しで2回分にならない）
  d = j(G.apiSaveSeats({ type: 'コの字', cells: [[1, 0, 0, 0], [2, 0, 80, 0]] }));
  assert.equal(d.seats.rounds.length, 1);
  assert.equal(d.seats.rounds[0].cells.length, 2);
  d = j(G.apiDropSeats(d.seats.rounds[0].id));
  assert.equal(d.seats.rounds.length, 0, '取り消すと記録が消える');
  let tr = j(G.apiSetSeatTraits([{ n: 3, front: true, eye: 2 }, { n: 1, front: true, tall: -1 }, { n: 1, tall: 1 }, { n: 0, front: true }, { n: 2, eye: 7, tall: 5 }]));
  assert.deepEqual(tr.front, [1, 3], '前の方：番号順・重なりなし');
  assert.deepEqual(tr.traits, { 1: { eye: 0, tall: -1 }, 3: { eye: 2, tall: 0 } }, '名簿表：範囲の外は残さない');
  d = j(G.apiSetSeatOut([2]));
  assert.deepEqual([d.seats.front, d.seats.out], [[1, 3], [2]], '外す児童を足しても、前の方は残る');
  d = j((G.apiSetSeatTraits([{ n: 1, front: true, eye: 1 }]), G.apiLoad()));
  assert.deepEqual(d.seats.traits, { 1: { eye: 1, tall: 0 } }, '名簿表は丸ごと置き換わる');
  assert.deepEqual([d.seats.front, d.seats.out], [[1], [2]], '前の方を直しても、外す児童は残る');
  assert.ok(j(G.apiLoad()).per['1学期'].entry.kids.some(k => k.n === 2), '名簿からは消えない');
  d = j(G.apiSetSeatOut([]));
  assert.deepEqual([d.seats.front, d.seats.out], [[1], []]);
  d = j(G.apiSaveSeatTpl('4年の教室', JSON.stringify({ blocks: [{ size: 4, forms: { row: { x: 100, y: 100, a: 0 } } }] })));
  assert.deepEqual(d.seats.tpls.map(t => t.name), ['4年の教室']);
  assert.equal(d.seats.tpls[0].data.blocks[0].size, 4);
  assert.throws(() => G.apiSaveSeatTpl('標準', '{"blocks":[{}]}'), /元からある型/);
  assert.throws(() => G.apiSaveSeatTpl('空', '{"blocks":[]}'), /班が1つもありません/);
  d = j(G.apiSaveSeatTpl('4年の教室', ''));
  assert.equal(d.seats.tpls.length, 0, '中身が空なら消す');
});
test('観察・席の保存は、読んでから書き戻すまで鍵をかける（2つのタブから同時に保存しても消えない）', () => {
  const G = loadCode({ strip: true, sheets: MBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲', '1学期');
  let held = 0, writesInLock = 0, writesOutside = 0;
  G.LockService = { getDocumentLock: () => null, getUserLock: () => ({ waitLock() { held++; }, releaseLock() { held--; } }) };
  const sh = () => G.__created.length ? G.__created[0] : null;
  const origSet = G.writeObsRows_;
  G.writeObsRows_ = (rows) => { if (held > 0) writesInLock++; else writesOutside++; return origSet(rows); };
  G.apiSetObs('1学期', 1, 2, '犬猿', '', '', 'pair');
  G.apiCopyObs('1学期', '2学期');
  assert.equal(writesOutside, 0, '鍵の外で書かない');
  assert.equal(writesInLock, 2);
  assert.equal(held, 0, '鍵を返す');
  void sh;
});
test('席替えの取り込み（CSS）：番号と程度だけを残し、取り込むたびに置き換える', () => {
  const G = loadCode({ strip: true, sheets: MBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲\n3\t高橋 翔', '1学期');
  assert.equal(j(G.apiLoad()).seats.css, null);
  const row = (n, o) => Object.assign({ n, key: 'kabc' + n, sex: 'M', k1: 0, k2: 0, k3: 0, k7: 0, far: [] }, o);
  G.apiSetSeatCss({ title: '4年1組', rows: [row(1, { k3: 9, far: [2] }), row(2, { sex: 'F', key: '佐藤' }), row(3), row(3)] });
  let c = j(G.apiLoad()).seats.css;
  assert.deepEqual(c.rows.map(r => [r.n, r.key, r.sex, r.k3, r.far.join()].join('/')), ['1/kabc1/M/2/2', '2//F/0/', '3/kabc3/M/0/'], '程度は0〜2、照合の欄に名前は書けない、同じ番号は1つ');
  assert.equal(c.title, '4年1組');
  assert.throws(() => G.apiSetSeatCss({ rows: [] }), /児童がいません/);
  G.apiSetSeatCss({ title: '4年1組', rows: [row(2, { k1: 1 })] });
  c = j(G.apiLoad()).seats.css; assert.deepEqual(c.rows.map(r => r.n), [2], '前の行が残らない');
  G.apiSetSeatCss(null); assert.equal(j(G.apiLoad()).seats.css, null);
});
test('席替えの条件の強さ：シートに読める言葉で残し、前の方の一覧と互いに消さない', () => {
  const G = loadCode({ strip: true, sheets: MBOOK(), file: FILE, central: { userProps: { SOCIO_SS_ID: 'SSID' } } });
  G.apiSetRoster('1\t佐藤 健太\n2\t鈴木 美咲\n3\t高橋 翔', '1学期');
  G.apiSetSeatTraits([1, 2, 3].map(n => ({ n, front: true })));
  let w = j(G.apiSetSeatWeights({ sep: 4, hist: 3, k3: 0, 変な項目: 2, sex: 9 }));
  assert.deepEqual(w, { sep: 4, hist: 3, k3: 0 }, '知らない項目・範囲の外は残さない');
  let d = j((G.apiSetSeatTraits([{ n: 2, front: true }]), G.apiLoad()));
  assert.deepEqual(d.seats.front, [2]);
  assert.deepEqual(d.seats.weights, { sep: 4, hist: 3, k3: 0 }, '前の方を直しても強さは残る');
  G.apiSetSeatWeights({ hist: 1 });
  d = j(G.apiLoad());
  assert.deepEqual(d.seats.weights, { hist: 1 });
  assert.deepEqual(d.seats.front, [2], '強さを直しても前の方は残る');
});
