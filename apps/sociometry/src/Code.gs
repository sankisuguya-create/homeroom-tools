/*************************************************************
 * 学級ソシオメトリ分析 — Google Apps Script（シート連動）
 * データ層＝スプレッドシート、表示面＝スプレッドシート。サイドバーは操作盤のみ。
 *
 * 収集設計の前提：肯定指名のみ／自由選択法（無制限）／記名。
 * → 学期比較は「選択率（被指名数 ÷ 在籍−1）」で行う。
 *   生の被指名数は指名総量に依存し学期間で直接比較できない。
 *
 * 構造：
 *   データ層   readConfig_ / readEdgesByTerm_
 *   計算層(純) computeMetrics_ / edgeListOf_ / mutualPairKeys_ / analyzeCliques_
 *   出力層     buildRanking / buildMatrix / buildChange / showSociogram
 *************************************************************/

const CLR = {
  mutual:'#1F7A8C', oneway:'#DCEBEE', diag:'#E2E6EC',
  isolate:'#FBE7D2', head:'#1B1F2A', headTx:'#FFFFFF', warn:'#B45309',
};
const SHEET_EDGE = '指名';
const SHEET_CONF = '設定';
const SHEET_ROSTER = '名簿';

/* ========== メニュー / UI ========== */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ソシオメトリ分析')
    .addItem('操作パネルを開く', 'showSidebar')
    .addSeparator()
    .addItem('初期シートを作成／整える', 'setupSheets')
    .addSeparator()
    .addItem('匿名ラベルを生成／再生成（分析用）', 'generateAnonLabels')
    .addToUi();
}

function showSidebar() {
  const html = HtmlService.createHtmlOutputFromFile('Sidebar').setTitle('ソシオメトリ分析');
  SpreadsheetApp.getUi().showSidebar(html);
}

function setupSheets() {
  const ss = SpreadsheetApp.getActive();

  let conf = ss.getSheetByName(SHEET_CONF) || ss.insertSheet(SHEET_CONF);
  if (conf.getLastRow() === 0) {
    conf.getRange(1, 1, 1, 3).setValues([['学期', '最大出席番号', '除外番号（欠番・転出／カンマ区切り）']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    conf.getRange(2, 1, 2, 3).setValues([['1学期', 32, ''], ['2学期', 32, '']]);
    conf.setColumnWidths(1, 3, 160);
  }

  let roster = ss.getSheetByName(SHEET_ROSTER) || ss.insertSheet(SHEET_ROSTER);
  if (roster.getLastRow() === 0) {
    roster.getRange(1, 1, 1, 4)
      .setValues([['出席番号', '氏名', '表示名（任意・図用）', '匿名ラベル（分析用）']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    roster.setColumnWidth(1, 100); roster.setColumnWidth(2, 160);
    roster.setColumnWidth(3, 160); roster.setColumnWidth(4, 150);
    roster.getRange('F1').setValue(
      '氏名は表示専用。分析の正本は出席番号のまま。この列を空にすれば全出力が番号表示に戻る（持ち出し時の匿名化）。\n'
      + '表示名：関係図の丸に出す短い名。空欄なら自動（氏名に空白があれば空白前、無ければ先頭3文字）。\n'
      + '4文字以上の姓や同姓が複数いる場合はここに手入力する。\n'
      + '匿名ラベル：メニューから生成する。関係図の「分析用」テキスト出力で氏名と出席番号の代わりに使う。\n'
      + '再生成すると過去のスクリーンショットとの対応が切れる。')
      .setFontColor(CLR.warn).setWrap(true);
    roster.setColumnWidth(6, 380);
  }

  let edge = ss.getSheetByName(SHEET_EDGE) || ss.insertSheet(SHEET_EDGE);
  if (edge.getLastRow() === 0) {
    edge.getRange(1, 1, 1, 3).setValues([['学期', '指名する番号(A)', '指名される番号(B)']])
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    edge.setColumnWidths(1, 3, 150);
    edge.getRange('G1').setValue('入力: A→B は「AがBを仲の良い友だちと挙げた」。1件1行。自由選択なので一人の行数はバラつく。')
      .setFontColor(CLR.warn);
  }
  applyNameFormulas_();
  applyLookupFormula_();
  applyTermValidation_();
  ss.setActiveSheet(edge);
  SpreadsheetApp.getUi().alert(
    '「名簿」に出席番号と氏名を、「設定」に学期と最大番号を、「指名」に指名を入力してください。\n'
    + '指名シートのD・E列に氏名が自動表示されます（入力ミスの確認用）。');
}

// 指名シートのD・E列に、番号→氏名の自動表示を1本の数式で置く
function applyNameFormulas_() {
  const ss = SpreadsheetApp.getActive();
  const edge = ss.getSheetByName(SHEET_EDGE);
  if (!edge) return;
  edge.getRange('D1').setFormula(
    '={"指名者 氏名";ARRAYFORMULA(IF(B2:B="","",IFERROR(VLOOKUP(B2:B,' + SHEET_ROSTER + '!A:B,2,FALSE),"⚠未登録")))}');
  edge.getRange('E1').setFormula(
    '={"被指名者 氏名";ARRAYFORMULA(IF(C2:C="","",IFERROR(VLOOKUP(C2:C,' + SHEET_ROSTER + '!A:B,2,FALSE),"⚠未登録")))}');
  edge.getRange('D1:E1').setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  edge.setColumnWidth(4, 140); edge.setColumnWidth(5, 140);
}

function applyTermValidation_() {
  const ss = SpreadsheetApp.getActive();
  const edge = ss.getSheetByName(SHEET_EDGE), conf = ss.getSheetByName(SHEET_CONF);
  if (!edge || !conf) return;
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(conf.getRange('A2:A100'), true).setAllowInvalid(true).build();
  edge.getRange('A2:A1000').setDataValidation(rule);
}

/* ========== データ層 ========== */
function readConfig_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_CONF);
  if (!sh) throw new Error('「設定」シートがありません。メニューから初期シートを作成してください。');
  const vals = sh.getDataRange().getValues();
  const terms = [];
  for (let i = 1; i < vals.length; i++) {
    const name = String(vals[i][0]).trim();
    if (!name) continue;
    const maxNum = parseInt(vals[i][1], 10) || 0;
    const absent = String(vals[i][2] || '').split(/[,\s、]+/).map(x => parseInt(x, 10)).filter(x => x > 0);
    terms.push({ name, maxNum, absent });
  }
  return terms;
}

// 指名シートを1回だけ読み、学期名→[[a,b],...] に束ねる（全読みの重複を排除）
function readEdgesByTerm_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_EDGE);
  if (!sh) throw new Error('「指名」シートがありません。');
  const vals = sh.getDataRange().getValues();
  const map = {};
  for (let i = 1; i < vals.length; i++) {
    const term = String(vals[i][0]).trim();
    if (!term) continue;
    const a = parseInt(vals[i][1], 10), b = parseInt(vals[i][2], 10);
    if (a && b && a !== b) (map[term] = map[term] || []).push([a, b]);
  }
  return map;
}

// 名簿：{出席番号: {name, short, anon}}。シートが無い／空でも動く（その場合は番号のみ表示）
function readRoster_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_ROSTER);
  const map = {};
  if (!sh || sh.getLastRow() < 2) return map;
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  vals.forEach(r => {
    const n = parseInt(r[0], 10);
    const nm = String(r[1] || '').trim();
    const ov = String(r[2] || '').trim();   // 表示名の手動指定
    const an = String(r[3] || '').trim();   // 匿名ラベル
    if (n > 0 && nm) map[n] = { name: nm, short: ov || shortenName_(nm), anon: an };
  });
  return map;
}

// 姓の推定：空白があれば空白前、無ければ先頭3文字
function shortenName_(full) {
  const parts = String(full).split(/[\s　]+/).filter(String);
  const head = parts.length > 1 ? parts[0] : String(full);
  return head.slice(0, 3);
}

function nameOf_(roster, n) { return roster[n] ? roster[n].name : ''; }
function shortOf_(roster, n) { return roster[n] ? roster[n].short : ''; }
function anonOf_(roster, n)  { return roster[n] ? (roster[n].anon || '') : ''; }
// 「3 田中太郎」形式。氏名未登録なら番号のみ
function labelOf_(roster, n) { return roster[n] ? (n + ' ' + roster[n].name) : String(n); }
function labelList_(roster, arr) {
  return arr.length ? arr.map(n => labelOf_(roster, n)).join('、') : 'なし';
}

function findTerm_(terms, name) {
  const t = terms.filter(x => x.name === name)[0];
  if (!t) throw new Error('設定に学期「' + name + '」がありません。');
  return t;
}

function sanitizeSheetName_(s) {
  return String(s).replace(/[:\\\/?*\[\]]/g, '_').slice(0, 90);
}

/* ========== 計算層（純関数：I/Oを持たない） ========== */
function computeMetrics_(termObj, rawEdges) {
  const present = [];
  for (let n = 1; n <= termObj.maxNum; n++) if (termObj.absent.indexOf(n) === -1) present.push(n);
  const setP = {}; present.forEach(n => setP[n] = true);
  const edges = (rawEdges || []).filter(([a, b]) => setP[a] && setP[b] && a !== b);
  const edgeSet = {}; edges.forEach(([a, b]) => edgeSet[a + '>' + b] = true);

  const inDeg = {}, outDeg = {}, mutual = {};
  present.forEach(n => { inDeg[n] = 0; outDeg[n] = 0; mutual[n] = 0; });
  edges.forEach(([a, b]) => { outDeg[a]++; inDeg[b]++; });
  for (let i = 0; i < present.length; i++)
    for (let j = i + 1; j < present.length; j++) {
      const a = present[i], b = present[j];
      if (edgeSet[a + '>' + b] && edgeSet[b + '>' + a]) { mutual[a]++; mutual[b]++; }
    }

  const N = present.length, denom = Math.max(1, N - 1);
  const rows = present.map(n => ({
    n, in: inDeg[n], out: outDeg[n], mutual: mutual[n],
    rate: inDeg[n] / denom, isolate: inDeg[n] === 0,
  }));
  return { present, edges, edgeSet, rows, N };
}

// 有向辺リスト（相互は a<b で1本、一方向はそのまま）
function edgeListOf_(m) {
  const es = m.edgeSet, P = m.present, edges = [];
  for (let i = 0; i < P.length; i++)
    for (let j = 0; j < P.length; j++) {
      const a = P[i], b = P[j];
      if (a === b || !es[a + '>' + b]) continue;
      if (es[b + '>' + a]) { if (a < b) edges.push({ a, b, mutual: true }); }
      else edges.push({ a, b, mutual: false });
    }
  return edges;
}

// 相互ペアの正準キー集合（"a-b", a<b）
function mutualPairKeys_(m) {
  const s = {};
  edgeListOf_(m).forEach(e => { if (e.mutual) s[e.a + '-' + e.b] = true; });
  return s;
}

// 極大クリークの列挙（Bron-Kerbosch・ピボットあり）
function findMaximalCliques_(nodes, adj, minSize) {
  const out = [];
  function bk(R, P, X) {
    if (P.length === 0 && X.length === 0) {
      if (R.length >= minSize) out.push(R.slice().sort((a, b) => a - b));
      return;
    }
    // ピボット：P∪X のうち P との隣接が最多の頂点
    const PX = P.concat(X);
    let pivot = PX[0], best = -1;
    PX.forEach(u => {
      let c = 0; P.forEach(v => { if (adj[u] && adj[u][v]) c++; });
      if (c > best) { best = c; pivot = u; }
    });
    const cand = P.filter(v => !(adj[pivot] && adj[pivot][v]));
    let Pc = P.slice(), Xc = X.slice();
    cand.forEach(v => {
      const nv = adj[v] || {};
      bk(R.concat([v]), Pc.filter(w => nv[w]), Xc.filter(w => nv[w]));
      Pc = Pc.filter(w => w !== v);
      Xc = Xc.concat([v]);
    });
  }
  bk([], nodes.slice(), []);
  return out;
}

// クリーク分析：相互辺のみで構成される極大クリーク（3名以上・全ペアが相互）。
// クリークは重複しうる（同一児童が複数に属する＝結節点）。
// クリークを成さない相互関係も情報を落とさず分類する：
//   pairs   … 互いが唯一の相互相手である2名
//   chained … 相互はあるがクリークにもペアにも入らない（鎖状）
function analyzeCliques_(m, edges) {
  const P = m.present;
  const adj = {}; P.forEach(n => adj[n] = {});
  edges.forEach(e => { if (e.mutual) { adj[e.a][e.b] = true; adj[e.b][e.a] = true; } });

  // 極大クリーク（3名以上）。大きい順→先頭番号順にID付与
  const raw = findMaximalCliques_(P, adj, 3)
    .sort((a, b) => b.length - a.length || a[0] - b[0]);
  const mutualByN = {}; m.rows.forEach(r => mutualByN[r.n] = r.mutual);

  // 児童 → 所属クリークIDの配列
  const idsOf = {}; P.forEach(n => idsOf[n] = []);
  // 中心となるメンバーは定義しない：クリークは全ペアが相互なので内部では全員が等価。
  // 集団外への繋がりは multi（複数所属）と bridges（グループ間の一方向）で別途表す。
  const cliques = raw.map((members, i) => {
    const id = i + 1;
    members.forEach(n => idsOf[n].push(id));
    return { id, members, size: members.length };
  });

  const belongs = (n) => idsOf[n].length > 0;
  const sharesClique = (a, b) => idsOf[a].some(id => idsOf[b].indexOf(id) >= 0);

  // 結節点：複数のクリークに所属する児童
  const multi = P.filter(n => idsOf[n].length >= 2)
    .map(n => ({ n, cliques: idsOf[n].slice() }));

  // 2名ペア：どちらもクリークに属さず、互いが唯一の相互相手
  const pairs = [];
  edges.forEach(e => {
    if (!e.mutual) return;
    if (belongs(e.a) || belongs(e.b)) return;
    if (mutualByN[e.a] === 1 && mutualByN[e.b] === 1) pairs.push({ members: [e.a, e.b] });
  });
  const inPair = {}; pairs.forEach(p => { inPair[p.members[0]] = true; inPair[p.members[1]] = true; });

  // 相互はあるがクリークにもペアにも入らない（鎖状）
  const chained = P.filter(n => !belongs(n) && !inPair[n] && mutualByN[n] > 0);

  // 橋渡し：双方がクリークに属し、かつ共有クリークが無い者どうしの一方向指名。
  // 主クリークでの比較は、重複所属時に「同じクリークにいるのに橋渡し」と誤判定するため使わない。
  const bridges = [];
  edges.forEach(e => {
    if (e.mutual) return;
    if (belongs(e.a) && belongs(e.b) && !sharesClique(e.a, e.b)) bridges.push({ a: e.a, b: e.b });
  });

  return { cliques, pairs, multi, chained, bridges, idsOf };
}

/* ========== 匿名ラベル（分析用） ==========
 * 出席番号 → 2文字ラベルのランダム置換。氏名と出席番号を伏せてデータを外部提示するために使う。
 * ・I と O は 1・0 との誤読を避けるため使わない（24文字＝576通り）
 * ・連番風（AA・AB・AC…）にはしない。図上で隣接番号だと誤読させないため
 * ・名簿に保存するので学期をまたいで不変。私（分析側）の指摘を児童に戻せる
 */
const ANON_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // I, O を除外

function generateAnonLabels() {
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_ROSTER);
  if (!sh) { ui.alert('「名簿」シートがありません。メニューから初期シートを作成してください。'); return; }

  const last = sh.getLastRow();
  if (last < 2) { ui.alert('「名簿」に児童が登録されていません。'); return; }

  // ヘッダが3列のままなら4列目を追加
  if (String(sh.getRange(1, 4).getValue()).trim() === '') {
    sh.getRange(1, 4).setValue('匿名ラベル（分析用）')
      .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
    sh.setColumnWidth(4, 150);
  }

  const rows = sh.getRange(2, 1, last - 1, 4).getValues();
  const targets = [];   // 氏名のある行のみ
  rows.forEach((r, i) => {
    if (parseInt(r[0], 10) > 0 && String(r[1] || '').trim()) targets.push(i);
  });
  if (!targets.length) { ui.alert('氏名の入った行がありません。'); return; }

  const already = targets.filter(i => String(rows[i][3] || '').trim()).length;
  if (already) {
    const res = ui.alert('匿名ラベルの再生成',
      already + '名分の匿名ラベルが既にあります。\n再生成すると対応が変わり、'
      + '過去に出力したスクリーンショットとの突合ができなくなります。続けますか？',
      ui.ButtonSet.YES_NO);
    if (res !== ui.Button.YES) return;
  }

  // 2文字コードのプールを作り、Fisher-Yates で並べ替えて先頭から配る
  const pool = [];
  for (let i = 0; i < ANON_ALPHA.length; i++) {
    for (let j = 0; j < ANON_ALPHA.length; j++) pool.push(ANON_ALPHA[i] + ANON_ALPHA[j]);
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    const t = pool[i]; pool[i] = pool[k]; pool[k] = t;
  }
  if (targets.length > pool.length) { ui.alert('人数が多すぎます（上限 ' + pool.length + '名）。'); return; }

  const out = rows.map(r => [r[3]]);            // 既存値を保持（氏名なし行はそのまま）
  targets.forEach((rowIdx, k) => { out[rowIdx] = [pool[k]]; });
  sh.getRange(2, 4, out.length, 1).setValues(out);

  applyLookupFormula_();   // ラベル順の逆引き表を用意する

  SpreadsheetApp.getActive().setActiveSheet(sh);
  ui.alert('匿名ラベルを生成しました（' + targets.length + '名）。\n\n'
    + '・関係図の「分析用」を押すと匿名化テキストが出力されます。\n'
    + '・名簿のH〜J列に「ラベル順の逆引き表」を置きました。\n'
    + '　分析結果のラベルから児童を引くのに使えます。');
}

/* 名簿の右側に「ラベル順の逆引き表」を数式で置く。
   私（分析側）がラベルで指摘した児童を、担任が即座に引けるようにするため。 */
function applyLookupFormula_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET_ROSTER);
  if (!sh) return;
  sh.getRange('H1:J1').setValues([['ラベル', '出席番号', '氏名']])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  sh.getRange('H2').setFormula(
    '=IFERROR(SORT(FILTER({D2:D,A2:A,B2:B},D2:D<>""),1,TRUE),"")');
  sh.setColumnWidth(8, 90); sh.setColumnWidth(9, 90); sh.setColumnWidth(10, 160);
  sh.getRange('H1').setNote('分析結果のラベルから児童を引くための表。自動更新される。');
}

/* ========== 出力層 ========== */
function getOrCreateSheet_(name) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clear();
  sh.getCharts().forEach(c => sh.removeChart(c));
  return sh;
}

// 単一学期の指標を読み込む（buildChangeは全学期を1回読みするため使わない）
function loadMetrics_(term) {
  const t = findTerm_(readConfig_(), term);
  const m = computeMetrics_(t, readEdgesByTerm_()[t.name] || []);
  if (m.N === 0) throw new Error('在籍者が0です。設定の最大番号・除外番号を確認してください。');
  return { t, m };
}

// ① 地位ランキング
function buildRanking(term) {
  const { m } = loadMetrics_(term);
  const roster = readRoster_();

  const name = sanitizeSheetName_('地位_' + term);
  const sh = getOrCreateSheet_(name);
  const header = ['番号', '氏名', '被指名', '選択率', '相互', '指名', '状態'];
  const rows = m.rows.slice().sort((a, b) => b.in - a.in || a.n - b.n);
  const data = rows.map(r => [
    r.n, nameOf_(roster, r.n), r.in, r.rate, r.mutual, r.out,
    r.isolate ? '被指名ゼロ' : (r.mutual === 0 ? '相互なし' : '相互あり'),
  ]);
  sh.getRange(1, 1, 1, header.length).setValues([header])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx);
  sh.getRange(2, 1, data.length, header.length).setValues(data);
  sh.getRange(2, 4, data.length, 1).setNumberFormat('0%'); // 選択率
  const bg = data.map(r => Array(header.length).fill(r[6] === '被指名ゼロ' ? CLR.isolate : null));
  sh.getRange(2, 1, data.length, header.length).setBackgrounds(bg);
  sh.setFrozenRows(1);
  sh.autoResizeColumns(1, header.length);

  const iso = rows.filter(r => r.isolate).map(r => r.n);
  SpreadsheetApp.getActive().setActiveSheet(sh);
  return name + ' を更新。被指名ゼロ：' + labelList_(roster, iso)
    + '（選択率＝級友の何割が挙げたか。学期比較はこの列で）';
}

// ② 関係行列
function buildMatrix(term) {
  const { m } = loadMetrics_(term);
  const roster = readRoster_();

  const P = m.present, es = m.edgeSet;
  const has = (a, b) => !!es[a + '>' + b];
  const mut = (a, b) => has(a, b) && has(b, a);
  const inZero = {}; m.rows.forEach(r => { if (r.isolate) inZero[r.n] = true; });

  const name = sanitizeSheetName_('行列_' + term);
  const sh = getOrCreateSheet_(name);
  const size = P.length + 1;
  const grid = [], bgs = [], fonts = [];

  const h = ['↓指名 / 被指名→'], hb = [CLR.head], hf = [CLR.headTx];
  P.forEach(c => { h.push(c); hb.push(inZero[c] ? CLR.isolate : CLR.head); hf.push(inZero[c] ? CLR.warn : CLR.headTx); });
  grid.push(h); bgs.push(hb); fonts.push(hf);

  P.forEach(r => {
    const row = [labelOf_(roster, r)], b = [CLR.head], f = [CLR.headTx];
    P.forEach(c => {
      if (r === c) { row.push(''); b.push(CLR.diag); f.push('#000000'); }
      else if (mut(r, c)) { row.push('●'); b.push(CLR.mutual); f.push('#FFFFFF'); }
      else if (has(r, c)) { row.push('○'); b.push(CLR.oneway); f.push(CLR.mutual); }
      else { row.push(''); b.push(null); f.push('#000000'); }
    });
    grid.push(row); bgs.push(b); fonts.push(f);
  });

  sh.getRange(1, 1, size, size).setValues(grid).setBackgrounds(bgs).setFontColors(fonts)
    .setHorizontalAlignment('center').setFontFamily('monospace');
  sh.getRange(1, 1, 1, size).setFontWeight('bold');
  sh.getRange(1, 1, size, 1).setFontWeight('bold');
  sh.setColumnWidths(1, size, 32);
  sh.setColumnWidth(1, 170);
  sh.setFrozenRows(1); sh.setFrozenColumns(1);
  sh.getRange(size + 2, 1).setValue('● 相互指名　　○ 一方向指名　　橙の列見出し＝被指名ゼロ').setFontColor(CLR.warn);

  // 列番号は幅の都合で数字のまま。対応表を下に置く
  if (Object.keys(roster).length) {
    let lr = size + 4;
    sh.getRange(lr, 1).setValue('列番号の対応').setFontWeight('bold').setFontColor(CLR.head); lr++;
    const pairs = P.map(n => [n, nameOf_(roster, n)]);
    sh.getRange(lr, 1, pairs.length, 2).setValues(pairs).setHorizontalAlignment('left');
  }

  SpreadsheetApp.getActive().setActiveSheet(sh);
  return name + ' を更新（●相互／○一方向／空列＝被指名ゼロ）';
}

// ③ 学期変容
function buildChange() {
  const terms = readConfig_();
  if (terms.length < 2) throw new Error('学期変容には「設定」に2学期以上が必要です。');
  const edgesMap = readEdgesByTerm_();
  const roster = readRoster_();
  const per = terms.map(t => ({ t, m: computeMetrics_(t, edgesMap[t.name] || []) }));

  const numSet = {}; per.forEach(p => p.m.present.forEach(n => numSet[n] = true));
  const allNums = Object.keys(numSet).map(Number).sort((a, b) => a - b);
  const rowOf = (p, n) => p.m.rows.filter(x => x.n === n)[0] || null;
  const rateOf = (p, n) => { const r = rowOf(p, n); return r ? r.rate : null; };
  const isoOf = (p, n) => { const r = rowOf(p, n); return r ? r.isolate : false; };
  const inTerm = (p, n) => p.m.present.indexOf(n) >= 0;

  const sh = getOrCreateSheet_('変容');
  let row = 1;

  // A. 指名総量
  sh.getRange(row, 1).setValue('■ 指名総量（自由選択法：総量がぶれると選択率の変化に指名の仕方が混入）')
    .setFontWeight('bold').setFontColor(CLR.head); row++;
  sh.getRange(row, 1, 1, 3).setValues([['学期', '総指名数', '平均指名数']])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx); row++;
  const outs = [];
  per.forEach(p => {
    const mean = p.m.N ? p.m.edges.length / p.m.N : 0; outs.push(mean);
    sh.getRange(row, 1, 1, 3).setValues([[p.t.name, p.m.edges.length, +mean.toFixed(1)]]); row++;
  });
  const vmax = Math.max.apply(null, outs), vmin = Math.min.apply(null, outs);
  if (vmin > 0 && vmax / vmin >= 1.3) {
    sh.getRange(row, 1).setValue('⚠ 平均指名数が学期間で3割以上ぶれています。個々の推移は割り引いて読むこと。')
      .setFontColor(CLR.warn); row++;
  }
  row++;

  // B. 選択率の推移
  sh.getRange(row, 1).setValue('■ 選択率の推移（％）').setFontWeight('bold').setFontColor(CLR.head); row++;
  const tblTop = row;
  const head = ['番号', '氏名'].concat(terms.map(t => t.name));
  sh.getRange(row, 1, 1, head.length).setValues([head])
    .setFontWeight('bold').setBackground(CLR.head).setFontColor(CLR.headTx); row++;
  const rateRows = allNums.map(n => [n, nameOf_(roster, n)]
    .concat(per.map(p => { const v = rateOf(p, n); return v == null ? '' : +(v * 100).toFixed(1); })));
  sh.getRange(row, 1, rateRows.length, head.length).setValues(rateRows);
  const tblBottom = row + rateRows.length - 1;
  row = tblBottom + 2;

  // C. 直近2学期の差分
  const last = per[per.length - 1], prev = per[per.length - 2];
  const newlyIso = allNums.filter(n => inTerm(last, n) && inTerm(prev, n) && isoOf(last, n) && !isoOf(prev, n));
  const recovered = allNums.filter(n => inTerm(last, n) && inTerm(prev, n) && !isoOf(last, n) && isoOf(prev, n)); // ← 在籍ガード追加
  const persistIso = allNums.filter(n => per.every(p => inTerm(p, n) && isoOf(p, n)));

  const pairLabel = (k) => {
    const ab = k.split('-');
    return labelOf_(roster, +ab[0]) + ' ↔ ' + labelOf_(roster, +ab[1]);
  };
  const mp = mutualPairKeys_(prev.m), ml = mutualPairKeys_(last.m);
  const gained = Object.keys(ml).filter(k => !mp[k]).map(pairLabel);
  const lost = Object.keys(mp).filter(k => !ml[k]).map(pairLabel);

  const blockN = (label, arr, clr) => {
    sh.getRange(row, 1).setValue(label + '：' + labelList_(roster, arr)).setFontColor(clr); row++;
  };
  const blockS = (label, arr, clr) => {
    sh.getRange(row, 1).setValue(label + '：' + (arr.length ? arr.join('、') : 'なし')).setFontColor(clr); row++;
  };
  sh.getRange(row, 1).setValue('■ 直近2学期の変化（' + prev.t.name + '→' + last.t.name + '）')
    .setFontWeight('bold').setFontColor(CLR.head); row++;
  blockN('新たに孤立（被指名ゼロ化）', newlyIso, CLR.warn);
  blockN('孤立から回復', recovered, CLR.mutual);
  blockN('全学期で被指名ゼロ', persistIso, CLR.warn);
  blockS('新しく生まれた相互関係', gained, CLR.mutual);
  blockS('消えた相互関係', lost, CLR.warn);

  // 折れ線：注目児童（新規孤立＋回復＋継続孤立）、無ければ変動上位
  let watch = [];
  [newlyIso, recovered, persistIso].forEach(a => a.forEach(n => { if (watch.indexOf(n) < 0) watch.push(n); }));
  if (watch.length === 0) {
    watch = allNums.map(n => {
      const a = rateOf(prev, n), b = rateOf(last, n);
      return { n, d: (a != null && b != null) ? Math.abs(b - a) : 0 };
    }).sort((x, y) => y.d - x.d).slice(0, 6).map(x => x.n);
  }
  watch = watch.slice(0, 8);

  if (watch.length) {
    const cTop = tblTop, cLeft = head.length + 2;
    const chartHead = ['学期'].concat(watch.map(n => labelOf_(roster, n)));
    sh.getRange(cTop, cLeft, 1, chartHead.length).setValues([chartHead]).setFontWeight('bold');
    const chartData = terms.map((t, ti) =>
      [t.name].concat(watch.map(n => { const v = rateOf(per[ti], n); return v == null ? null : +(v * 100).toFixed(1); })));
    sh.getRange(cTop + 1, cLeft, chartData.length, chartHead.length).setValues(chartData);

    const chart = sh.newChart().setChartType(Charts.ChartType.LINE)
      .addRange(sh.getRange(cTop, cLeft, chartData.length + 1, chartHead.length))
      .setNumHeaders(1)
      .setPosition(tblBottom + 4, head.length + 2, 0, 0)
      .setOption('title', '注目児童の選択率推移（％）')
      .setOption('legend', { position: 'right' })
      .setOption('height', 320).setOption('width', 480).build();
    sh.insertChart(chart);
  }

  sh.autoResizeColumns(1, head.length);
  SpreadsheetApp.getActive().setActiveSheet(sh);
  return '変容 を更新（新規孤立：' + labelList_(roster, newlyIso) + '）';
}

// ④ 関係図（ソシオグラム／モーダル）
function showSociogram(term) {
  const { m } = loadMetrics_(term);

  const roster = readRoster_();
  const edges = edgeListOf_(m);
  const { cliques, pairs, multi, chained, bridges, idsOf } = analyzeCliques_(m, edges);
  const nodes = m.rows.map(r => ({
    n: r.n, in: r.in, out: r.out, mutual: r.mutual, isolate: r.isolate,
    cliques: idsOf[r.n] || [],
    name: nameOf_(roster, r.n), short: shortOf_(roster, r.n), anon: anonOf_(roster, r.n),
  }));

  const tpl = HtmlService.createTemplateFromFile('Sociogram');
  tpl.payload = JSON.stringify({ term, nodes, edges, cliques, pairs, multi, chained, bridges });
  const html = tpl.evaluate().setWidth(920).setHeight(680);
  SpreadsheetApp.getUi().showModalDialog(html, '関係図 — ' + term);
  return '関係図を表示：' + term;
}

/* ========== サイドバー用 ========== */
function getTerms() { return readConfig_().map(t => t.name); }
