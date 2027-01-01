// 画面のテスト（Playwright）。 node apps/sociometry/tests/ui.test.mjs
// 入力画面（Entry）と関係図（Sociogram）に、Code.gs が作る材料を入れて動かす。google.script.run は模擬
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { loadCode, read, resolveIncludes, stripComments } from './gas-env.mjs';

let chromium;
try { const r = createRequire(import.meta.url); let m; try { m = r('playwright'); } catch { m = r(path.join(execSync('npm root -g').toString().trim(), 'playwright')); } chromium = m.chromium; }
catch { console.log('Playwright が無いので飛ばします'); process.exit(0); }

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'socio-ui-'));
const SEI = ['佐藤', '鈴木', '高橋', '田中', '伊藤', '渡辺', '山本', '中村', '小林', '加藤', '吉田', '山田', '佐々木', '山口', '松本', '井上', '木村', '林', '清水', '山崎', '森', '池田', '橋本', '阿部', '石川', '山下', '中島', '長谷川', '小笠原'];
const MEI = ['健太', '美咲', '翔', '陽菜', '蓮', '結衣', '大翔', '葵', '悠真', '凛之介'];
const roster = [['出席番号', '氏名', '表示名', '匿名']].concat(SEI.map((s, i) => [i + 1, s + ' ' + MEI[i % 10], '', 'L' + String.fromCharCode(65 + (i % 24)) + (i >= 24 ? 'Z' : '')]));
const book = () => ({
  '設定': [['学期', '最大出席番号', '除外番号'], ['3学期', 29, '']],
  '名簿': roster,
  '指名': [['学期', 'A', 'B'], ['3学期', 2, 1], ['3学期', 2, 3], ['3学期', 3, '']],
});
const page = (file, payload) => {
  const f = path.join(OUT, file);
  // サーバーと同じく、差し込む部品はコメントを消した形（include_ は getContent() を使う）
  const html = read(file).replace(/<\?!= include_\('(\w+)'\) \?>/g, (_, n) => stripComments(read(n + '.html')));
  fs.writeFileSync(f, html.replace('<?!= payload ?>', () => payload));
  return f;
};

const browser = await chromium.launch(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'NG   ') + m); if (!c) fails++; };

/* ---------- 入力画面 ---------- */
{
  const G = loadCode({ sheets: book() });
  G.saveNomination('3学期', 5, 'absent', []);
  const file = page('Entry.html', G.jsonForHtml_(G.entryPayload_('3学期')));
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 600 } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  // 模擬の google.script.run：saveNomination を Node 側の Code.gs に渡す。failOn の番号は失敗させる
  await p.exposeFunction('__save', (args) => { const [t, a, s, l] = args; if (a === 9) throw new Error('模擬の失敗'); return JSON.parse(JSON.stringify(G.saveNomination(t, a, s, l))); });
  await p.addInitScript(() => {
    window.__closed = 0;
    const mk = () => { let ok = () => {}, ng = () => {}; const r = {
      withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; },
      saveNomination(...a) { setTimeout(() => window.__save(a).then(ok, e => ng(new Error(String(e.message || e).replace(/^.*Error: /, '')))), 30); },
    }; return r; };
    window.google = { script: { get run() { return mk(); }, host: { close() { window.__closed++; } } } };
  });
  await p.goto('file://' + file);
  const st = () => p.evaluate(() => JSON.parse(JSON.stringify(window.__entry.state())));
  const drain = () => p.evaluate(() => window.__entry.queue());

  ok((await st()).cur === 1, '未入力の最初の児童（1番）から始まる');
  ok(/入力済の 3人/.test(await p.textContent('#msg')), '入力済の人数を知らせる（2番・3番の0人・5番の欠席）');
  ok(await p.locator('#grid .et-kid').count() === 29, '名前のボタンが29人分');
  ok((await p.locator('#grid .et-kid[data-n="1"]').textContent()).includes('本人'), '本人のボタンは「本人」で押せない');
  await p.click('#grid .et-kid[data-n="4"]'); await p.click('#grid .et-kid[data-n="12"]'); await p.click('#grid .et-kid[data-n="7"]');
  await p.click('#grid .et-kid[data-n="7"]');   // 押し直しで外れる
  ok(/選択 2名/.test(await p.textContent('#prog')), '選んだ数が出る');
  await p.click('#next'); await drain();
  ok((await st()).cur === 2, '保存して次へ（2番）');
  ok(JSON.stringify(G.__book['指名'].getRange(2, 1, G.__book['指名'].getLastRow() - 1, 3).getValues())
    === JSON.stringify([['3学期', 2, 1], ['3学期', 2, 3], ['3学期', 3, ''], ['3学期', 1, 4], ['3学期', 1, 12]]), '1番の指名が指名シートに入る');
  ok(/1 佐藤 健太 まで保存しました/.test(await p.textContent('#msg')), '保存した結果を同じ場所に出す');
  ok(await p.locator('#grid .et-kid[aria-pressed=true]').count() === 2, '2番の入力済みの指名（1・3番）が出る');
  await p.keyboard.press('Enter');    // 変えずに進む＝保存しない
  ok((await st()).cur === 3, 'Enter で次へ');
  await p.click('#seg [data-v=absent]'); await p.click('#next'); await drain();
  ok(String(G.__book['設定'].getRange(2, 4).getValue()) === '3, 5', '欠席は設定の未回答番号へ（3番が0人→欠席）');
  ok(!G.__book['指名'].getRange(2, 1, 6, 3).getValues().some(r => r[1] === 3), '欠席にすると3番の「0人」の行を消す');
  // 失敗の時：画面を元に戻して、理由を出す
  await p.selectOption('#who', '9');
  await p.click('#grid .et-kid[data-n="1"]'); await p.click('#next'); await drain();
  ok(/保存できませんでした（9 小林 悠真）：模擬の失敗/.test(await p.textContent('#msg')), '失敗の理由を同じ場所に出す');
  ok((await st()).saved[9].status === 'empty', '失敗した児童は元の状態に戻す');
  ok((await p.locator('#who option[value="9"]').textContent()).includes('保存できず'), '一覧に「保存できず」の印');
  // 最後の児童で閉じる
  await p.selectOption('#who', '29');
  ok((await p.textContent('#next')).includes('保存して閉じる'), '最後の児童では「保存して閉じる」');
  await p.click('#grid .et-kid[data-n="28"]'); await p.click('#next'); await drain(); await p.waitForTimeout(50);
  ok(await p.evaluate(() => window.__closed) === 0, '失敗が残っている間は閉じない');
  // はみ出し：長い名前でも枠に収まる（2行まで）
  const over = await p.$$eval('#grid .et-kid .nm', ns => ns.filter(n => n.scrollHeight > n.clientHeight + 1).length);
  ok(over === 0, '名前が枠からはみ出さない：' + over);
  const fit = await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth);
  ok(fit, '1100×600 の窓に全部収まる（スクロールなし）');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  fs.copyFileSync(file, path.join(OUT, 'entry-check.html'));
  await ctx.close();
}

/* ---------- 表示の調整（名前の並び） ---------- */
{
  const G = loadCode({ sheets: book() });
  const file = page('Entry.html', G.jsonForHtml_(G.entryPayload_('3学期')));
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 600 } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file);
  const cols = () => p.$eval('#grid', g => getComputedStyle(g).gridTemplateColumns.split(' ').length);
  const box = () => p.$eval('#grid .et-kid[data-n="2"]', b => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), fs: getComputedStyle(b).fontSize }; });
  const val = (k) => p.textContent(`#lay .et-row[data-k=${k}] .val`);
  const step = (k, d) => p.click(`#lay .et-row[data-k=${k}] .et-step[data-d="${d}"]`);
  ok(await cols() === 7 && (await box()).h === 50 && (await box()).fs === '14px', '既定は 7列・高さ50px・文字14px');
  ok(await p.locator('#lay').isHidden(), '調整のパネルは閉じている');
  await p.click('#layBtn');
  ok(await p.locator('#lay').isVisible() && await val('rows') === '5行', 'パネルを開く（29人・7列で5行）');
  await step('cols', -1); await step('cols', -1);
  ok(await cols() === 5 && await val('rows') === '6行', '列を減らすと行が連動する（5列・6行）');
  await step('rows', -1);
  ok(await val('rows') === '5行' && await cols() === 6, '行を減らすと、その行数になる列数にする（6列・5行）');
  await step('h', 1); await step('h', 1); await step('fs', 1); await step('fs', 1);
  ok((await box()).h === 58 && (await box()).fs === '16px', '高さ・文字を変えると、すぐ効く');
  ok(await p.locator('#lay .et-row[data-k=w] .et-step').first().isDisabled(), '画面の幅に合わせている間は横幅を変えない');
  await p.click('#fitW');
  await step('w', -1); await step('w', -1);
  ok((await box()).w === 120 && await val('w') === '120px', '横幅を指定する（120px）');
  for (let i = 0; i < 5; i++) await step('h', -1);
  ok((await box()).h === 38 && /50px未満/.test(await p.textContent('#layNote')), '50px未満は指で押しにくいと知らせる');
  await p.keyboard.press('Escape');
  ok(await p.locator('#lay').isHidden(), 'Esc で閉じる');
  ok((await p.evaluate(() => window.__entry.state().cur)) === 1, '調整の操作で児童が進まない');
  await p.reload();
  ok(await cols() === 6 && (await box()).w === 120 && (await box()).h === 38, '開き直しても同じ並び（端末に保存）');
  await p.click('#layBtn'); await p.click('#layReset');
  ok(await cols() === 7 && (await box()).h === 50, '元に戻す');
  for (let i = 0; i < 12; i++) await step('fs', 1);
  ok(/欠けている/.test(await p.textContent('#layNote')), '文字が大きすぎて名前が欠ければ知らせる');
  await p.click('#layReset');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  fs.copyFileSync(file, path.join(OUT, 'entry-check.html'));
  await ctx.close();
}

/* ---------- 版の食い違い ---------- */
{
  const G = loadCode({ sheets: book() });
  const pl = G.entryPayload_('3学期'); pl.ver = 1;
  const file = page('Entry.html', G.jsonForHtml_(pl));
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await p.goto('file://' + file);
  ok(/版が違うので保存できません/.test(await p.textContent('#msg')) && await p.locator('#next').isDisabled(), '版が違えば保存させない');
  await ctx.close();
}

/* ---------- 関係図：未回答の児童と、相互か分からない線 ---------- */
{
  const G = loadCode({ sheets: book() });
  const t = { name: '3学期', maxNum: 6, absent: [], nonresp: [6] };
  const m = G.computeMetrics_(t, [[1, 2], [2, 1], [1, 3], [3, 1], [2, 3], [3, 2], [4, 6], [5, 1], [5, 6]]);
  const edges = G.edgeListOf_(m), cq = G.analyzeCliques_(m, edges);
  const R = G.readRoster_();
  const nodes = m.rows.map(r => ({ n: r.n, in: r.in, out: r.out, mutual: r.mutual, isolate: r.isolate, nonresp: r.nonresp, rate: r.rate,
    cliques: cq.idsOf[r.n] || [], name: G.nameOf_(R, r.n), short: G.shortOf_(R, r.n), anon: G.anonOf_(R, r.n) }));
  const file = page('Sociogram.html', G.jsonForHtml_({ ver: 7, term: '3学期', R: m.R, nodes, edges, cliques: cq.cliques, pairs: cq.pairs, multi: cq.multi, chained: cq.chained, bridges: cq.bridges }));
  const ctx = await browser.newContext({ viewport: { width: 920, height: 680 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file);
  ok(/在籍6（未回答1）/.test(await p.textContent('#stat')), '上の要約に未回答の数');
  ok(/■ 未回答.*\n  6 渡辺 結衣/.test(await p.textContent('#panel')), '下のパネルに未回答の児童');
  ok(await p.locator('circle.node[stroke-dasharray]').count() === 1, '未回答の児童の丸は点線の縁');
  await p.click('#legend .q');
  ok(/被指名ゼロ/.test(await p.textContent('#qPop')) && /点線の縁の丸＝未回答/.test(await p.textContent('#qPop')), '関係図の凡例は「？」の中（シートのダイアログでも開く）');
  await p.keyboard.press('Escape');
  ok(await p.locator('#qPop').isHidden(), '凡例：Esc で閉じる');
  await p.click('#vAll');
  ok(await p.locator('#edgeLayer line[stroke-dasharray="2 4"]').count() === 2, '「すべて」で相手が未回答の矢印は点線（2本）');
  await p.click('#exportBtn');
  const ex = await p.inputValue('#exportText');
  ok(/回答: 5/.test(ex) && /## 未回答（調査を受けていない/.test(ex) && /## 未回答者への指名.*2件/.test(ex), '分析用テキストに未回答の節');
  ok(!/渡辺|佐藤/.test(ex.split('\n').slice(5).join('\n')), '分析用テキストに氏名を出さない');
  await p.click('circle.node >> nth=5');
  ok(/未回答（調査を受けていないので/.test(await p.textContent('#panel')), '未回答の児童を選ぶと、指名は分からないと出す');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

/* ---------- ウェブアプリ ---------- */
{
  const b = book();
  b['設定'] = [['学期', '最大出席番号', '除外番号', '未回答'], ['2学期', 29, '', ''], ['3学期', 29, '', '5']];
  // 2学期：1-2-3 の相互の輪、4→1、6↔7、8→6 ／ 3学期：入力の途中（2番・3番だけ）
  b['指名'] = [['学期', 'A', 'B'], ...[[1, 2], [2, 1], [1, 3], [3, 1], [2, 3], [3, 2], [4, 1], [6, 7], [7, 6], [8, 6]].map(([a, c]) => ['2学期', a, c]),
    ['3学期', 2, 1], ['3学期', 2, 3], ['3学期', 3, 1], ['3学期', 3, 2]];
  const G = loadCode({ sheets: b });
  const file = page('App.html', G.jsonForHtml_(G.appData_()));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } });   // 教師用 Chromebook のブラウザの中の広さ（目安）
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const calls = [];
  await p.exposeFunction('__srv', (name, args) => { calls.push(name); return JSON.parse(JSON.stringify(G[name](...args))); });
  await p.addInitScript(() => {
    const mk = () => { let ok = () => {}, ng = () => {}; const r = {
      withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; },
      saveNomination(...a) { setTimeout(() => window.__srv('saveNomination', a).then(ok, e => ng(e)), 20); },
      apiLoad() { setTimeout(() => window.__srv('apiLoad', []).then(ok, e => ng(e)), 20); },
    }; return r; };
    window.google = { script: { get run() { return mk(); } } };
  });
  await p.goto('file://' + file);
  const noPageScroll = () => p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
  const tab = (t) => p.click(`.ap-tabs [data-tab=${t}]`);

  ok(await p.locator('#vSocio').isVisible() && await p.$eval('#apTerm [aria-checked=true]', b => b.dataset.v) === '3学期', '初めは最後の学期の関係図');
  ok(/在籍29（未回答1）/.test(await p.textContent('#stat')), '関係図に3学期の要約');
  ok(/^？?$/.test((await p.textContent('#legend')).trim()), '関係図：凡例の文は常には出さない');
  await p.click('#legend .q');
  ok(/外側の文字＝名字/.test(await p.textContent('#qPop')), '関係図：「？」で凡例を開く（アプリ）');
  await p.click('#legend .q');
  ok(await p.locator('#qPop').isHidden(), '関係図：もう一度押すと閉じる');
  ok(await noPageScroll(), '関係図：画面全体はスクロールしない（1366×650）');
  const sv = await p.$eval('#svg', s => { const r = s.getBoundingClientRect(); return r.bottom <= innerHeight && r.right <= innerWidth && r.height > 400; });
  ok(sv, '関係図：図が窓に収まり、高さ400px以上');
  const side = await p.$eval('.sg-side', s => getComputedStyle(s).overflowY);
  ok(side === 'auto', '関係図：説明は右の欄の中でスクロール');

  // グループの数で図の大きさが変わらない（上の段は1行のまま、グループのボタンは横にスクロール）
  const plotH = () => p.$eval('#svg', s => Math.round(s.getBoundingClientRect().height));
  const h0 = await plotH();
  await p.evaluate(() => { const d = JSON.parse(JSON.stringify(window.__app.data().per['3学期'].socio));
    d.cliques = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, size: 3, members: [1, 2, 3] })); SocioGramView.mount(d); });
  ok(await p.locator('#chips .chip').count() === 12 && await plotH() === h0, '関係図：グループが12でも図の高さは同じ：' + h0 + '→' + await plotH());
  ok(await p.$eval('#chips', c => c.scrollWidth > c.clientWidth && c.classList.contains('more')), '関係図：はみ出したグループは横にスクロールし、右端を薄くする');
  await p.click('#apTerm [data-v=\"3学期\"]');   // 作った材料を戻す（同じ学期を選んでも描き直さないので、別の学期を経由する）
  await p.click('#apTerm [data-v=\"2学期\"]');
  await p.click('#apTerm [data-v=\"3学期\"]');

  // 学期をめくる：左上の学期名・図の余白を押すと次の学期（最後の次は最初）
  ok(await p.locator('#sgNext').isVisible() && /3学期▶ 2学期/.test(await p.textContent('#sgNext')), 'めくる：左上に今の学期と次の学期');
  await p.click('#sgNext');
  ok(await p.$eval('#apTerm [aria-checked=true]', b => b.dataset.v) === '2学期' && /2学期／在籍29/.test(await p.textContent('#stat')), 'めくる：学期名を押すと次の学期（最後の次は最初）');
  await p.click('#svg', { position: { x: 8, y: 300 } });
  ok(await p.$eval('#apTerm [aria-checked=true]', b => b.dataset.v) === '3学期', 'めくる：図の余白を押しても次の学期');
  await p.click('#nodeLayer circle.node >> nth=0');
  ok(await p.$eval('#apTerm [aria-checked=true]', b => b.dataset.v) === '3学期' && await p.$eval('#scChild', b => b.className) === 'on', 'めくる：丸を押すと児童を選ぶ（学期は替えない）');
  await p.click('#sgNext');
  ok(await p.$eval('#childSel', s => s.value) === '1' && await p.$eval('#scChild', b => b.className) === 'on', 'めくる：選んだ児童のまま学期を替える');
  await p.click('#scClass');
  // 学期を並べる
  await p.click('#mCmp');
  const minis = await p.$$eval('.sg-mini', m => m.map(x => x.dataset.term + ':' + x.querySelectorAll('circle.node').length));
  ok(minis.join() === '2学期:29,3学期:29' && await p.locator('.sg-side').isHidden() && await noPageScroll(), '並べる：学期ごとの関係図を横に並べる：' + minis.join());
  const same = await p.$$eval('.sg-mini', m => m.map(x => { const c = x.querySelector('circle.node'); return c.getAttribute('cx') + ',' + c.getAttribute('cy'); }));
  ok(same[0] === same[1], '並べる：同じ児童は同じ位置');
  ok(await p.$eval('.sg-mini.cur', x => x.dataset.term) === '2学期', '並べる：上の段の学期に太い枠');
  await p.click('.sg-mini[data-term="3学期"] h4');
  ok(await p.$eval('#apTerm [aria-checked=true]', b => b.dataset.v) === '3学期' && await p.locator('#svg').isVisible(), '並べる：図を押すとその学期を1学期ずつで開く');
  await p.click('#mCmp'); await p.reload();
  ok(await p.locator('.sg-mini').count() === 2, '並べる：開き直しても並べたまま（端末に保存）');
  await p.click('#mOne');

  await p.click('#apTerm [data-v=\"2学期\"]');
  ok(/2学期／在籍29/.test(await p.textContent('#stat')), '学期を切り替える');
  await tab('rank');
  ok(await p.locator('#rankBox tbody tr').count() === 29 && await noPageScroll(), '地位：29行、画面全体はスクロールしない');
  ok((await p.locator('#rankBox tbody tr').first().textContent()).startsWith('1'), '地位：被指名率の順（1番が最上位）');
  await p.click('#rankSort [data-v=n]');
  ok((await p.$$eval('#rankBox tbody tr td:first-child', t => t.slice(0, 3).map(x => x.textContent))).join() === '1,2,3', '地位：番号の順');
  await tab('matrix');
  const mx = await p.$eval('#mxBox', b => ({ fit: b.scrollHeight <= b.clientHeight + 1, cells: b.querySelectorAll('td.mu').length }));
  ok(mx.fit && mx.cells === 8, '行列：窓の高さに収まり、相互の●が8つ：' + JSON.stringify(mx));
  ok(await noPageScroll(), '行列：画面全体はスクロールしない');
  ok(await p.locator('#mxBox td[title]').count() === 0, '行列：マスごとの説明（title）を持たない（タッチでは出ないため）');
  const cellOf = (r, c) => `#mxBox tbody tr:nth-child(${r}) td:nth-child(${c + 1})`;
  await p.click(cellOf(1, 2));
  ok(/1 佐藤 健太 → 2 鈴木 美咲：相互/.test(await p.textContent('#mxInfo')), '行列：マスを押すと、表の上に「だれ → だれ：相互」');
  ok(await p.locator('#mxBox th.hl').count() === 2 && await p.locator('#mxBox td.cur').count() === 1, '行列：押したマスの行と列の見出しを示す');
  await p.click(cellOf(4, 1));
  ok(/4 田中 陽菜 → 1 佐藤 健太：一方向/.test(await p.textContent('#mxInfo')), '行列：一方向');
  await p.click(cellOf(1, 4));
  ok(/挙げていない（4 田中 陽菜 からは挙げられている）/.test(await p.textContent('#mxInfo')), '行列：逆向きだけある時');
  await p.click('#mxBox tbody tr:nth-child(6) th');
  ok(/6 渡辺 結衣：被指名 2人・指名 1人・相互 1人/.test(await p.textContent('#mxInfo')), '行列：行の見出しを押すと、その児童の人数');
  await p.click('#apTerm [data-v=\"3学期\"]');
  ok(/6 渡辺 結衣：被指名 0人/.test(await p.textContent('#mxInfo')), '行列：学期を替えても同じ児童を示し続ける：' + await p.textContent('#mxInfo'));
  await p.click('#apTerm [data-v=\"2学期\"]');
  await tab('change');
  ok(/被指名ゼロになった/.test(await p.textContent('#chgBox')) && await p.locator('#chgBox tr.watch').count() > 0, '変容：直近2学期の変化と注目の児童');
  ok(/未回答3学期：5 /.test(await p.textContent('#chgBox')), '変容：未回答の児童を出す');
  ok(await noPageScroll(), '変容：画面全体はスクロールしない');
  ok(await p.$eval('#apTerm button', b => b.disabled), '変容：学期は選べない（全学期をまとめて見る）');

  // 説明は「？」に畳み、押すと開く／広げると上の段を隠して窓いっぱいに使う
  await tab('rank');
  ok(await p.locator('#qPop').isHidden(), '？：初めは閉じている');
  await p.click('#vRank .q');
  ok(/被指名率＝被指名数/.test(await p.textContent('#qPop')) && await p.locator('#qPop').isVisible(), '？：押すと説明を開く');
  await p.click('#rankBox'); ok(await p.locator('#qPop').isHidden(), '？：ほかを押すと閉じる');
  await tab('matrix');
  const c0 = await p.$eval('#mxBox table', t => parseFloat(t.style.getPropertyValue('--c')));
  await p.click('#apWide'); await p.waitForTimeout(250);
  const c1 = await p.$eval('#mxBox table', t => parseFloat(t.style.getPropertyValue('--c')));
  ok(await p.locator('.ap-bar').isHidden() && c1 > c0, '広げる：上の段を隠し、行列のマスが大きくなる：' + c0 + '→' + c1);
  await p.click('#apNarrow');
  ok(await p.locator('.ap-bar').isVisible(), '広げる：右下のボタンで戻す');

  // 分析：児童・散布図・学級・つながり
  await tab('more');
  ok(await p.locator('#anSub [data-v=child][aria-checked=true]').count() === 1, '分析：初めは「児童」');
  await p.selectOption('#anKid', '1');
  ok(/2学期/.test(await p.textContent('#anBody')) && await p.locator('#anBody svg.an-ego').count() === 2, '分析・児童：学期ごとの小さな関係図（2学期分）');
  const card2 = await p.textContent('#anBody [data-term="2学期"]');
  ok(/相互2 鈴木 美咲、3 高橋 翔/.test(card2) && /挙げられた4 田中 陽菜/.test(card2), '分析・児童：相互と挙げられた相手：' + card2.slice(0, 80));
  ok(/消えた相互/.test(await p.textContent('#anBody [data-term="3学期"]')), '分析・児童：前の学期から消えた相互を出す');
  await p.click('#anNext');
  ok(await p.$eval('#anKid', s => s.value) === '2', '分析・児童：▶ で次の児童');
  ok(await noPageScroll(), '分析・児童：画面全体はスクロールしない');
  await p.click('#anSub [data-v=plot]');
  ok(await p.locator('#anSvg .pt').count() === 29, '分析・散布図：在籍29人の点（3学期は5番が未回答だが2学期を見ている）：' + await p.locator('#anSvg .pt').count());
  await p.click('#anSvg .pt[data-n="1"]');
  ok(/1 佐藤 健太.*被指名率/.test(await p.textContent('#anPtInfo')), '分析・散布図：点を押すと値');
  await p.click('#anY [data-v=recip]');
  ok(/指名0人/.test(await p.textContent('#anOff')), '分析・散布図：相互率では指名0人の児童を図の外に書く');
  await p.click('#anToChild');
  ok(await p.locator('#anSub [data-v=child][aria-checked=true]').count() === 1 && await p.$eval('#anKid', s => s.value) === '1', '分析・散布図：「この児童を見る」で児童の画面へ');
  await p.click('#anSub [data-v=class]');
  ok(await p.$eval('#apTerm button', b => b.disabled), '分析・学級：学期は選べない（全学期をまとめて見る）');
  const cr = await p.evaluate(() => window.__analysis.classRow('2学期'));
  ok(cr.iso > 0 && Math.abs(cr.recip - 8 / 10) < 1e-9, '分析・学級：相互率＝相互の指名8 ÷ 指名10：' + JSON.stringify(cr));
  ok(/名簿のE列/.test(await p.textContent('#anBody')), '分析・学級：性別が無ければ書き方を出す');
  await p.click('#anSub [data-v=link]');
  ok(!(await p.$eval('#apTerm button', b => b.disabled)), '分析・つながり：学期を選べる');
  const lk = await p.textContent('#anBody');
  ok(/つながりの候補/.test(lk) && /8 中村 葵/.test(lk), '分析・つながり：相互ゼロの児童（8番）の候補');
  const bt = await p.evaluate(() => window.__analysis.betweenness('2学期'));
  ok(bt[1] > 0 && bt[6] > 0 && bt[9] === 0, '分析・つながり：橋渡し（1番・6番が間にいる）');
  ok(await noPageScroll(), '分析：画面全体はスクロールしない');

  // 入力して関係図へ移ると、保存を待ってから読み直す
  await tab('entry');
  ok(!(await p.$eval('#apTerm button', b => b.disabled)), '変容から離れると学期を選べる');
  await p.click('#apTerm [data-v=\"3学期\"]');
  ok(await p.$eval('#who', s => s.value) === '1', '入力：未入力の最初の児童（1番）');
  await p.click('#grid .et-kid[data-n="2"]'); await p.click('#grid .et-kid[data-n="3"]');
  await tab('socio');
  await p.waitForFunction(() => document.querySelector('#vSocio') && !document.querySelector('#vSocio').hidden);
  ok(calls.join() === 'saveNomination,apiLoad', '入力から離れる時に保存し、読み直す：' + calls.join());
  ok(await p.locator('#vSocio').isVisible() && /グループ1/.test(await p.textContent('#stat')), '読み直した結果（1-2-3 がグループに）を関係図に出す');
  await tab('rank');
  ok(calls.length === 2, '保存の無いタブの切り替えでは読み直さない');
  await p.click('#apReload'); await p.waitForFunction(() => !document.getElementById('apReload').disabled);
  ok(calls.join() === 'saveNomination,apiLoad,apiLoad', '「読み直す」で読み直す');
  await p.reload();
  ok(await p.locator('#vRank').isVisible(), '開き直すと前のタブ（端末に保存）');
  ok(await p.locator('#nodeLayer circle').count() === 0 && await p.locator('#grid .et-kid').count() === 0, '見えていないタブ（関係図・入力）は開くまで描かない');
  // 名前の漢字を日本語のフォントで描く（中国語のフォントに落ちると字形が変わる。principles/site-design-philosophy.md 原則3）
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const fontsOf = async (sel) => {
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
    return (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts.map(f => f.familyName);
  };
  const CN = /WenQuanYi|SimSun|YaHei|PingFang|CJK SC|CJK TC|Zen Hei/;
  const f1 = await fontsOf('#rankBox tbody tr td:nth-child(2)');
  await tab('socio');
  const f2 = await fontsOf('#nodeLayer text.lbl');
  ok(f1.length && f2.length && !f1.concat(f2).some(n => CN.test(n)), '名前は日本語のフォントで描く：' + [...new Set(f1.concat(f2))].join(','));
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  fs.copyFileSync(file, path.join(OUT, 'app-check.html'));
  await ctx.close();
}

{
  const G = loadCode({ sheets: {} });
  let payload; try { payload = G.jsonForHtml_(G.appData_()); } catch (e) { payload = G.jsonForHtml_({ ver: 7, error: e.message }); }
  const file = page('App.html', payload);
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file);
  ok(/開けませんでした：「設定」シートがありません/.test(await p.textContent('main')) && errs.length === 0, 'シートが無い時は理由と確かめることを出す');
  await ctx.close();
}

/* ---------- 全員で1つのウェブアプリ：最初の画面 → 名簿 → 入力（はじめての手順） ---------- */
{
  const noScroll = (pg) => pg.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
  const G = loadCode({ sheets: {}, central: {} });
  let payload; try { payload = G.jsonForHtml_(G.appData_()); } catch (e) { payload = G.jsonForHtml_(G.errorData_(e)); }
  const file = page('App.html', payload);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.exposeFunction('__srv', (name, args) => JSON.parse(JSON.stringify(G[name](...args))));
  await p.addInitScript(() => {
    const mk = () => { let ok = () => {}, ng = () => {}; const r = { withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; } };
      ['apiCreateSheet', 'apiUseSheet', 'apiAnonLabels', 'apiLoad', 'apiSetRoster', 'saveNomination', 'apiTransferIn', 'apiTransferOut', 'apiTransferUndo'].forEach(n => { r[n] = (...a) => setTimeout(() => window.__srv(n, a).then(ok, e => ng(new Error(String(e.message || e).replace(/^.*Error: /, '')))), 20); });
      return r; };
    window.google = { script: { get run() { return mk(); } } };
  });
  await p.goto('file://' + file);
  ok(await p.locator('#apSetup').isVisible() && await p.locator('#suClose').isHidden(), '最初の画面：シートが決まっていなければ、作る・選ぶ画面を出す');
  await p.fill('#suUrl', 'https://example.com/'); await p.click('#suUse');
  await p.waitForFunction(() => /できませんでした/.test(document.getElementById('suMsg').textContent));
  ok(/URL を貼って/.test(await p.textContent('#suMsg')), '最初の画面：違う URL は理由を同じ場所に出す');
  ok(await p.locator('#suGuide .gd-node').count() === 5 && /いま/.test(await p.textContent('#suGuide .gd-node.is-now')) && /シートを作る/.test(await p.textContent('#suGuide .is-now')), '最初の画面：手順（5つ）を縦に並べ、いまの手順を示す');
  ok(await p.$eval('#suUrl', e => getComputedStyle(e).backgroundColor) === 'rgb(255, 244, 209)', '入力の欄は淡い黄の地');
  await p.click('#suNew');
  await p.waitForFunction(() => document.getElementById('apSetup').hidden && !document.getElementById('apRoster').hidden);
  ok(G.__created.length === 1 && G.__userProps.SOCIO_SS_ID === G.__created[0].getId(), '最初の画面：作ったシートを使う人の分として覚える');
  ok(/名簿を貼る/.test(await p.textContent('#roGuide .is-now')), '作った後は、すぐに名簿を貼る画面（手順2）');
  fs.copyFileSync(file, path.join(OUT, 'setup-check.html'));
  await p.screenshot({ path: path.join(OUT, 'roster.png') });
  ok(await p.locator('#roSave').isDisabled(), '名簿：貼るまでは保存できない');
  await p.fill('#roText', '番号\t氏名\n1\t佐藤 健太\n2\t鈴木 美咲\n4\t田中 陽菜');
  ok(/3人を読み取りました（1〜4番）：1 佐藤 健太、2 鈴木 美咲、4 田中 陽菜/.test(await p.textContent('#roPrev')) && /欠番・転出として除く）：3/.test(await p.textContent('#roPrev')), '名簿：読み取った番号と氏名・欠番を保存の前に見せる');
  await p.click('#roTerm [data-v="3学期"]');
  await p.click('#roSave');
  await p.waitForFunction(() => document.getElementById('apRoster').hidden);
  ok(await p.$$eval('#apTerm button', b => b.map(x => x.dataset.v).join()) === '3学期' && await p.locator('#vEntry').isVisible(), '名簿：保存すると選んだ学期だけができ、入力の画面へ');
  ok(await p.locator('#grid .et-kid').count() === 3 && /名簿を保存しました（3学期・3人）/.test(await p.textContent('#apNotice')), '名簿：入力の画面に3人、知らせの帯に結果');
  ok(await p.locator('#apGuide').isVisible() && /紙で調査する/.test(await p.textContent('#gdList .is-now')), '手順：右に常に出し、いまは手順3（紙で調査する）');
  const gw = await p.$eval('#apGuide', g => g.getBoundingClientRect().left), gr = await p.$eval('#next', b => b.getBoundingClientRect().right);
  ok(gr <= gw && await noScroll(p), '手順：入力の画面（保存して次へ）に重ならない');
  await p.screenshot({ path: path.join(OUT, 'guide.png') });
  await p.click('.ap-tabs [data-tab=socio]');
  ok(await p.locator('#apEmpty').isVisible() && /3学期の指名がまだありません/.test(await p.textContent('#apEmpty')), 'データが無い時：関係図の代わりに案内');
  await p.click('#emBtn');
  ok(await p.locator('#vEntry').isVisible(), 'データが無い時：「入力へ」で入力の画面');
  await p.click('#gdList .is-now button');
  ok(/指名を入力する/.test(await p.textContent('#gdList .is-now')) && /3学期：0／3人/.test(await p.textContent('#gdList .is-now')), '手順：「紙が集まった」で手順4、進みは 0／3人');
  await p.click('#grid .et-kid[data-n="2"]'); await p.click('#next'); await p.evaluate(() => window.__entry.queue());
  ok(/3学期：1／3人/.test(await p.textContent('#gdList .is-now')), '手順：保存するたびに進みが増える');
  await p.click('#seg [data-v=none]'); await p.click('#next'); await p.evaluate(() => window.__entry.queue());
  await p.click('#seg [data-v=absent]'); await p.click('#next'); await p.evaluate(() => window.__entry.queue());
  await p.waitForFunction(() => document.getElementById('apGuide').hidden);
  ok(!(await p.evaluate(() => document.body.classList.contains('guide'))) && /最初の入力が終わりました/.test(await p.textContent('#apNotice')), '手順：全員を入れると手順を閉じ、帯で関係図へ誘う');
  await p.click('#apNotice .ap-btn');
  await p.waitForFunction(() => !document.getElementById('vSocio').hidden);
  ok(await p.locator('#apEmpty').isHidden() && await p.locator('#nodeLayer circle.node').count() === 3, '帯の「関係図へ」で結果を見る（保存を待って読み直す）');

  // 転入・転出（設定のタブ。名簿を貼る画面には出さない）
  if (await p.isVisible('#roClose')) await p.click('#roClose');
  ok(await p.locator('#apRosterBtn').count() === 0, '上の段に「名簿」は無い（たまの操作は設定のタブ）');
  await p.click('.ap-tabs [data-tab=setting]');
  ok(await p.locator('#vSetting').isVisible() && await p.locator('#roIn').isVisible() && await p.$eval('#apTerm button', b => b.disabled), '設定：開くと転入が出る。上の学期は選べない');
  ok(/番号：5（名簿のいちばん後ろの次/.test(await p.textContent('#tiPrev')) && await p.locator('#tiSave').isDisabled(), '転入：次の番号（4の次＝5。欠番の3は使わない）を見せ、氏名を書くまで保存できない');
  ok(await p.$eval('#tiName', e => getComputedStyle(e).backgroundColor) === 'rgb(255, 244, 209)', '転入：氏名の欄は入力の欄の色');
  ok(await p.$eval('#tiTerm [aria-checked=true]', b => b.dataset.v) === '3学期' && await p.$$eval('#tiTerm button', b => b.map(x => x.dataset.v).join()) === '3学期', '転入：学期は今の学期。前の学期（まだ無い1・2学期）は選ばせない');
  await p.fill('#tiName', '山田 花子'); await p.click('#tiSave');
  await p.waitForFunction(() => /転入を保存しました/.test(document.getElementById('stMsg').textContent));
  ok(/5 山田 花子：3学期から転入/.test(await p.textContent('#roLog')) && await p.locator('#vSetting').isVisible(), '転入：出入りの記録に出て、設定のタブのまま');
  ok(await p.locator('#apGuide').isHidden(), '転入で在籍が増えても、終わった手順を出し直さない');
  await p.click('#stMode [data-v=out]');
  await p.selectOption('#toKid', '2');
  ok(/⚠ 3学期以後に入力済みの指名は、集計から外れます/.test(await p.textContent('#toPrev')), '転出：入力済みの指名が外れることを保存の前に知らせる');
  await p.click('#toSave');
  await p.waitForFunction(() => /転出を保存しました/.test(document.getElementById('stMsg').textContent));
  ok(/2 鈴木 美咲：3学期から転出/.test(await p.textContent('#roLog')) && !(await p.textContent('#toKid')).includes('鈴木'), '転出：記録に出て、選ぶ一覧からは消える');
  await p.screenshot({ path: path.join(OUT, 'transfer.png') });
  await p.click('.ap-tabs [data-tab=entry]');
  ok(await p.$$eval('#grid .et-kid', b => b.map(x => x.dataset.n).join()) === '1,4,5', '入力の画面：転出した2番が消え、転入した5番が出る');
  await p.click('.ap-tabs [data-tab=setting]'); await p.click('#roLog [data-undo=out]');
  await p.waitForFunction(() => /転出を取り消しました/.test(document.getElementById('stMsg').textContent));
  await p.click('#roLog [data-undo=in]');
  await p.waitForFunction(() => /転入を取り消しました/.test(document.getElementById('stMsg').textContent));
  ok(await p.locator('#roLog').isHidden() && await noScroll(p), '取り消すと記録が無くなる（転入は指名が無いので名簿から消せる）');
  await p.click('#stRosterBtn');
  ok(await p.locator('#apRoster').isVisible() && await p.locator('#roIn').isHidden() && /名簿を直す/.test(await p.textContent('#roTitle')), '設定の「名簿を貼り直す」：貼る画面だけ（転入・転出は出ない）');
  await p.click('#roClose');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

/* ---------- 月ごとの調査：区切りを替える・回を足す・10回でも画面が成り立つ ---------- */
{
  const noScroll = (pg) => pg.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && document.documentElement.scrollWidth <= innerWidth + 1);
  const G = loadCode({ sheets: {}, central: {} });
  G.apiCreateSheet();
  G.apiSetRoster(SEI.map((s, i) => (i + 1) + '\t' + s + ' ' + MEI[i % 10]).join('\n'), '1学期');
  const file = page('App.html', G.jsonForHtml_(G.appData_()));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.exposeFunction('__srv', (name, args) => JSON.parse(JSON.stringify(G[name](...args))));
  await p.addInitScript(() => {
    localStorage.clear();
    const mk = () => { let ok = () => {}, ng = () => {}; const r = { withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; } };
      ['apiLoad', 'apiSetRoster', 'saveNomination', 'apiAddTerm', 'apiSetUnit', 'apiTransferIn', 'apiTransferOut', 'apiTransferUndo'].forEach(n => { r[n] = (...a) => setTimeout(() => window.__srv(n, a).then(ok, e => ng(new Error(String(e.message || e).replace(/^.*Error: /, '')))), 20); });
      return r; };
    window.google = { script: { get run() { return mk(); } } };
  });
  await p.goto('file://' + file);
  await p.click('.ap-tabs [data-tab=setting]');
  ok(await p.$eval('#stUnit [aria-checked=true]', b => b.dataset.v) === '学期' && !(await p.$eval('#stUnit [data-v="月"]', b => b.disabled)), '区切り：既定は学期。指名を入れる前は月ごとに替えられる');
  await p.click('#stUnit [data-v="月"]');
  await p.waitForFunction(() => /月ごと/.test(document.getElementById('ntTxt').textContent));
  const mo = (new Date().getMonth() + 1) + '月';
  ok(await p.$$eval('#apTerm button', b => b.map(x => x.dataset.v).join()) === mo, '月ごとにすると、今ある回は今の月1つになる');
  ok(/どの回から在籍するか/.test(await p.textContent('#roIn')) && /学期ごと/.test(await p.textContent('#stUnit')), '月ごとの時は「学期」の語を「回」に読み替える（区切りを選ぶ所は替えない）');
  ok(await p.locator('#stAdd button').count() === 11 && await p.$eval('#stAdd', e => getComputedStyle(e).gridTemplateColumns.split(' ').length) === 6, '回を足す：残りの11か月を6列で選ぶ');
  const months = ['4月', '5月', '6月', '7月', '9月', '10月', '11月', '12月', '1月', '2月'].filter(m => m !== mo);
  // 数字の前も見る：今が1月の時は「12月」の次が「2月」になり、「12月を足しました」を「2月」と取り違えて先へ進んでしまう
  for (const m of months.slice(0, 2)) { await p.click(`#stAdd [data-v="${m}"]`); await p.click('#stAddBtn'); await p.waitForFunction((m) => new RegExp('(^|[^0-9])' + m + 'を足しました').test(document.getElementById('ntTxt').textContent), m); }
  ok(await p.$$eval('#apTerm button', b => b.length) === 3 && !(await p.$eval('#apTerm', e => e.classList.contains('many'))), '3回までは回を並べたピル');
  for (const m of months.slice(2, 9)) { await p.click(`#stAdd [data-v="${m}"]`); await p.click('#stAddBtn'); await p.waitForFunction((m) => new RegExp('(^|[^0-9])' + m + 'を足しました').test(document.getElementById('ntTxt').textContent), m); }
  const terms = await p.$$eval('#tmSel option', o => o.map(x => x.value));
  ok(terms.length === 10 && await p.$eval('#apTerm', e => e.classList.contains('many')), '4回以上は ◀ 今の回 ▾ ▶（10回）');
  const order = ['4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月', '1月', '2月', '3月'];
  ok(terms.every((t, i) => !i || order.indexOf(terms[i - 1]) < order.indexOf(t)), '回は暦の順に並ぶ（足した順ではない）');
  ok(await p.$eval('#tmSel', e => e.disabled), '設定のタブでは回を選べない');
  await p.click('.ap-tabs [data-tab=rank]');
  const last = terms[terms.length - 1];
  ok(await p.textContent('#tmCur') === last + ' ▾' && await p.$eval('#tmNext', b => b.disabled) && !(await p.$eval('#tmPrev', b => b.disabled)), '最後の回では ▶ を押せない（最初に戻さない）');
  await p.click('#tmPrev');
  ok(await p.textContent('#tmCur') === terms[8] + ' ▾', '◀ で1つ前の回');
  await p.selectOption('#tmSel', terms[0]);
  ok(await p.textContent('#tmCur') === terms[0] + ' ▾' && await p.$eval('#tmPrev', b => b.disabled), '中央の一覧から離れた回へ1回で移る');
  // 指名を入れて、並べる画面を見る
  terms.forEach(t => [[1, [2, 3]], [2, [1]], [3, [1, 4]]].forEach(([a, l]) => G.saveNomination(t, a, 'named', l)));
  await p.click('#apReload'); await p.waitForFunction(() => !document.getElementById('apReload').disabled);
  await p.click('.ap-tabs [data-tab=socio]'); await p.click('#mCmp');
  ok(await p.$$eval('#cmpPick button.on', b => b.map(x => x.dataset.v).join()) === [terms[0], terms[8], terms[9]].join() && await p.locator('#cmpRow .sg-mini').count() === 3, '並べる：初めは最初・1つ前・最新の3つ');
  ok(await p.$eval(`#cmpPick [data-v="${terms[3]}"]`, b => b.disabled), '並べる：3つ選んでいる時は、ほかを押せない（外してから選ぶ）');
  await p.click(`#cmpPick [data-v="${terms[8]}"]`); await p.click(`#cmpPick [data-v="${terms[3]}"]`);
  ok(await p.$$eval('#cmpRow .sg-mini h4', h => h.map(x => x.firstChild.textContent).join()) === [terms[0], terms[3], terms[9]].join(), '並べる：選んだ回を暦の順に並べる');
  ok(await noScroll(p), '並べる（10回）：画面からはみ出さない');
  await p.click('#mOne');
  await p.click('.ap-tabs [data-tab=more]'); await p.click('#anSub [data-v=child]');
  ok(await p.locator('.an-terms .an-card').count() === 3 && await p.locator('.an-pick button').count() === 10, '分析・児童：カードは選んだ3回、表は10回');
  await p.click('.ap-tabs [data-tab=setting]');
  ok(await p.$eval('#stUnit [data-v="学期"]', b => b.disabled), '指名を入れた後は、区切りを替えられない');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

/* ---------- 関係図：前回との差 ---------- */
{
  const G = loadCode({ sheets: {}, central: {} });
  G.apiCreateSheet();
  G.apiSetRoster(SEI.slice(0, 8).map((s, i) => (i + 1) + '\t' + s + ' ' + MEI[i]).join('\n'), '1学期');
  G.apiAddTerm('2学期');
  // 1学期：1↔2、3↔4、5→1 ／ 2学期：1↔2 のまま、3↔4 は 3→4 だけ残る、5↔6 が新しく、7 は未回答
  const N1 = { 1: [2], 2: [1], 3: [4], 4: [3], 5: [1], 6: [], 7: [8], 8: [] };
  const N2 = { 1: [2], 2: [1], 3: [4], 4: [], 5: [6], 6: [5], 8: [] };
  for (const [a, l] of Object.entries(N1)) G.saveNomination('1学期', +a, l.length ? 'named' : 'none', l);
  for (const [a, l] of Object.entries(N2)) G.saveNomination('2学期', +a, l.length ? 'named' : 'none', l);
  G.saveNomination('2学期', 7, 'absent', []);
  const file = page('App.html', G.jsonForHtml_(G.appData_()));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file);
  await p.click('#apTerm [data-v="2学期"]');
  await p.click('.ap-tabs [data-tab=socio]');
  const svgBox = await p.$eval('#svg', e => JSON.stringify(e.getBoundingClientRect()));
  await p.click('#mDiff');
  ok(await p.$eval('#mDiff', b => b.className === 'on'), '差：「前回との差」を選べる');
  ok(svgBox === await p.$eval('#svg', e => JSON.stringify(e.getBoundingClientRect())), '差：図の位置と大きさは全体と同じ');
  const panel = await p.textContent('#panel');
  ok(/新しくできた相互（1組）\n  5 \S+ \S+ ↔ 6 /.test(panel), '差：新しくできた相互 5↔6');
  ok(/切れた相互（1組）\n  3 \S+ \S+ ↔ 4 \S+ \S+（3 → 4 の一方向に残る）/.test(panel), '差：切れた相互 3↔4 は 3→4 に残る');
  ok(/新しく被指名ゼロ（1人）\n  3 /.test(panel), '差：新しく被指名ゼロは 3（8 は挙げていた 7 が未回答なので数えない）');
  ok(/相互ゼロになった（2人）\n  3 \S+ \S+、4 /.test(panel), '差：相互ゼロになったのは 3・4');
  ok(/比べられない（どちらかの学期で未回答）\n  7 /.test(panel), '差：未回答の 7 は比べない');
  const trs = () => p.$$eval('#edgeLayer g.tr', g => g.map(x => x.dataset.tr).sort().join());
  ok(await trs() === '02,21', '差：初めは 相互→一方向（3↔4）と なし→相互（5↔6）を描き、なし↔一方向は消してある：' + await trs());
  ok(await p.locator('#diffKeys button').count() === 6 && await p.$eval('#diffKeys [data-tr="10"] b', b => b.textContent) === '1',
    '差：左に6つの切り替え（一方向→なし は 5→1 の1件）');
  const keyBox = await p.$eval('#diffKeys', e => { const r = e.getBoundingClientRect(); return { r: r.right, b: r.bottom }; });
  const ring = await p.$eval('#nodeLayer', e => { const r = e.getBoundingClientRect(); return r.left; });
  ok(keyBox.r < ring, '差：切り替えは図の左の余白に収まり、円に重ならない');
  await p.click('#diffKeys [data-tr="10"]');
  ok(await trs() === '02,10,21', '差：押すと出す（一方向→なし）');
  await p.click('#diffKeys [data-tr="02"]');
  ok(await trs() === '10,21' && await p.$eval('#diffKeys [data-tr="02"]', b => b.getAttribute('aria-pressed')) === 'false', '差：もう一度押すと消す（なし→相互）');
  await p.click('#diffKeys [data-tr="02"]'); await p.click('#diffKeys [data-tr="10"]');
  const lanes = await p.$$eval('#edgeLayer g.tr', g => g.map(x => x.dataset.tr + ':' + [...x.querySelectorAll('[data-lane]')].map(l => l.dataset.lane).sort().join('+')).sort().join(' '));
  ok(lanes === '02:add+add 21:kept+lost', '差：向きごとの帯（なし→相互＝できた2本、相互→一方向＝続く1本＋なくなった1本）：' + lanes);
  const lostBand = await p.$eval('#edgeLayer g.tr[data-tr="21"] [data-lane="lost"]', g => ({ poly: g.querySelectorAll('polygon').length, edges: g.querySelectorAll('polyline').length, chev: g.querySelectorAll('path').length }));
  const key20 = await p.$eval('#diffKeys [data-tr="20"] svg', s => ({ poly: s.querySelectorAll('polygon').length, edges: s.querySelectorAll('polyline').length }));
  ok(key20.poly === 0 && key20.edges === 3, '差：相互→なしは1枚の帯（破線の長辺2本＋境目の破線1本）：' + JSON.stringify(key20));
  ok(lostBand.poly === 0 && lostBand.edges === 2 && lostBand.chev >= 1, '差：なくなった向きは破線の長辺2本だけ（塗りも短辺もない）と「>」：' + JSON.stringify(lostBand));
  ok(await p.locator('#nodeLayer circle.alert').count() === 2, '差：判断を変える変化の児童（3・4）に太い縁');
  ok(await p.$eval('#vAll', b => getComputedStyle(b).visibility) === 'hidden', '差：相互のみ／グループ／すべては隠す（場所は残す）');
  await p.click('#nodeLayer g.nd:nth-child(3) circle.node');
  ok(/切れた相互: 4 \S+ \S+（本人からの一方向に残る）/.test(await p.textContent('#panel')), '差：丸を押すと、その児童の切れた相互（3 は 4 への一方向に残る）');
  await p.selectOption('#childSel', '5');
  const cp = await p.textContent('#panel');
  ok(/挙げなくなった: 1 /.test(cp) && /新しくできた相互: 6 /.test(cp), '差：その児童の一方向の出入り（5 は 1 を挙げなくなった）');
  await p.click('#apTerm [data-v="1学期"]');
  ok(/前の学期がありません/.test(await p.textContent('#panel')), '差：最初の学期は「前の学期がありません」');
  await p.reload(); await p.click('.ap-tabs [data-tab=socio]');
  await p.waitForSelector('#mDiff.on', { timeout: 10000 }).catch(() => {}); await p.waitForSelector('#diffKeys [data-tr="01"]', { timeout: 10000 }).catch(() => {});   // 描き終わるのを待つ（読み込み中に評価すると文脈が消えて即座に失敗するため、セレクタで待つ）
  const mdc = await p.$eval('#mDiff', b => b.className + '/' + document.querySelector('.ap-tabs [aria-selected=true]')?.dataset.tab + '/' + JSON.stringify(Object.keys(localStorage).filter(k => /diff|mode/.test(k)).map(k => k + '=' + localStorage[k]))); ok(mdc.startsWith('on/'), '差：開き直しても差のまま（端末に保存）：' + mdc);
  await p.click('#apTerm [data-v="2学期"]');
  await p.click('#diffKeys [data-tr="01"]'); await p.reload(); await p.click('.ap-tabs [data-tab=socio]'); await p.click('#apTerm [data-v="2学期"]');
  await p.waitForSelector('#diffKeys [data-tr="01"]', { timeout: 10000 }).catch(() => {});   // 開き直した後の描画を待つ
  ok(await p.$eval('#diffKeys [data-tr="01"]', b => b.getAttribute('aria-pressed')) === 'true', '差：出す・消すの選択も端末に保存');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

/* ---------- 関係図：担任の観察と印刷 ---------- */
{
  const G = loadCode({ sheets: {}, central: {} });
  G.apiCreateSheet();
  G.apiSetRoster(SEI.slice(0, 8).map((s, i) => (i + 1) + '\t' + s + ' ' + MEI[i]).join('\n'), '1学期');
  G.apiAddTerm('2学期');
  for (const t of ['1学期', '2学期']) for (const [a, l] of Object.entries({ 1: [2], 2: [1], 3: [4], 4: [3], 5: [6], 6: [5], 7: [8], 8: [7] })) G.saveNomination(t, +a, 'named', l);
  G.apiSetObs('1学期', 1, 2, '犬猿', '', '休み時間に口論', 'pair');
  const file = page('App.html', G.jsonForHtml_(G.appData_()));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.exposeFunction('__srv', (name, args) => JSON.parse(JSON.stringify(G[name](...args))));
  await p.addInitScript(() => {
    window.__printed = [];
    window.print = () => { window.__printed.push({ obs: document.querySelectorAll('#obsLayer g.obs').length, moved: document.getElementById('sgRoot').parentNode === document.body,
      head: document.getElementById('sgPrintNote').textContent, panelObs: /■ 担任の観察/.test(document.getElementById('panel').textContent) }); };
    const mk = () => { let ok = () => {}, ng = () => {}; const r = { withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; } };
      ['apiLoad', 'apiSetObs', 'apiCopyObs'].forEach(n => { r[n] = (...a) => setTimeout(() => window.__srv(n, a).then(ok, e => ng(new Error(String(e.message || e).replace(/^.*Error: /, '')))), 20); });
      return r; };
    window.google = { script: { get run() { return mk(); } } };
  });
  await p.goto('file://' + file);
  await p.click('.ap-tabs [data-tab=socio]'); await p.click('#apTerm [data-v="2学期"]'); await p.click('#mOne');
  ok(await p.locator('#obsLayer g.obs').count() === 0 && await p.$eval('#obsBtn', b => b.getAttribute('aria-pressed')) === 'false', '観察：初めは出さない');
  await p.click('#obsBtn');
  ok(/担任の観察（2学期）\n  まだありません/.test(await p.textContent('#panel')), '観察：出すと、説明の最後にこの学期の観察（まだ無い）');
  await p.click('#obWrite');
  ok(await p.isVisible('#obsEd') && /1人目の丸を押す/.test(await p.textContent('#obWho')) && await p.$eval('#sgRoot .sg-side', e => e.scrollTop) === 0, '観察を書く：丸を2つ押す案内（右の上に出す）');
  ok(await p.isVisible('#obCopy') && /1学期の観察を写す/.test(await p.textContent('#obCopy')), '観察を書く：この学期が空なら、前の学期の観察を写せる');
  const node = (n) => p.click(`#nodeLayer g.nd:nth-child(${n}) circle.node`);
  await node(3); await node(4);
  ok(/3 \S+ \S+ ↔ 4 /.test(await p.textContent('#obWho')) && await p.locator('#obsLayer .obs-pick').count() === 2, '観察を書く：丸を押すと2人を選ぶ（児童の画面には移らない）');
  await p.fill('#obMemo', '班替え後');
  await p.click('#obK0');
  await p.waitForFunction(() => /保存しました/.test((document.getElementById('obMsg') || {}).textContent || ''));
  const obsSh = () => G.__created[0].__book['観察'], sheet = () => obsSh().getRange(2, 1, obsSh().getLastRow() - 1, 6).getValues().filter(r => r[0]);
  ok(JSON.stringify(sheet().map(r => r.slice(0, 6))) === JSON.stringify([['1学期', 1, 2, '犬猿', '', '休み時間に口論'], ['2学期', 3, 4, 'べったり', '', '班替え後']]), '観察：「観察」シートに1行（学期・2人・種類・メモ）：' + JSON.stringify(sheet()));
  ok(await p.locator('#obsLayer g.obs[data-kind="べったり"] polyline').count() === 2, '観察：べったり＝二重線');
  await p.click('#obO0b');   // 3→4 の思い（推測）
  await p.waitForFunction(() => document.querySelectorAll('#obsLayer g.obs').length === 2);
  ok(await p.$eval('#obsLayer g.obs[data-kind="思い:推測"] polyline', e => !!e.getAttribute('stroke-dasharray')) && await p.locator('#obsLayer g.obs[data-kind="思い:推測"] polygon').count() === 1, '観察：推測の思い＝破線の矢印');
  await p.click('#obK1');    // べったり → 犬猿 に替える（組の見立ては1組に1つ）
  await p.waitForFunction(() => !!document.querySelector('#obsLayer g.obs[data-kind="犬猿"]'));
  ok(sheet().filter(r => r[0] === '2学期' && r[3] !== '思い').map(r => r[3]).join() === '犬猿', '観察：組の見立ては1組に1つ（替えると置き換わる）');
  await p.click('#obK1');    // もう一度押すと消す
  await p.waitForFunction(() => !document.querySelector('#obsLayer g.obs[data-kind="犬猿"]'));
  ok(sheet().filter(r => r[0] === '2学期').map(r => r[3]).join() === '思い', '観察：押してある種類をもう一度押すと消す');
  await p.click('#obDone');
  ok(!(await p.isVisible('#obsEd')) && /一方通行の思い：3 \S+ \S+ → 4 \S+ \S+（推測）/.test(await p.textContent('#panel')), '観察：書き終えると、説明に一覧');
  // 印刷：観察の線は初めは入れない
  await p.click('#printBtn');
  ok(await p.isVisible('#printBox') && !(await p.isChecked('#prObs')), '印刷：観察の線は初めは入れない');
  await p.click('#prGo');
  await p.waitForFunction(() => !document.documentElement.classList.contains('sg-printing'));
  let pr = await p.evaluate(() => window.__printed.pop());
  ok(pr && pr.moved && pr.obs === 0 && !pr.panelObs && /取扱注意/.test(pr.head), '印刷：図と説明だけを印刷し、観察は入れない（線も一覧も）：' + JSON.stringify(pr));
  ok(await p.evaluate(() => document.getElementById('sgRoot').parentNode !== document.body) && await p.locator('#obsLayer g.obs').count() === 1, '印刷の後は元の画面に戻る（観察の線も戻る）');
  await p.click('#printBtn'); await p.check('#prObs'); await p.click('#prGo');
  await p.waitForFunction(() => !document.documentElement.classList.contains('sg-printing'));
  pr = await p.evaluate(() => window.__printed.pop());
  ok(pr && pr.obs === 1 && pr.panelObs && /観察を含む/.test(pr.head), '印刷：選べば観察を入れる（紙の上に「観察を含む」）');
  await p.emulateMedia({ media: 'print' });
  await p.evaluate(() => { document.documentElement.classList.add('sg-printing'); const r = document.getElementById('sgRoot'); r.classList.add('printing'); document.body.appendChild(r); });
  ok(await p.$eval('.sg-bar', e => getComputedStyle(e).display) === 'none' && await p.$eval('#sgPrintHead', e => getComputedStyle(e).display) === 'flex', '印刷の見た目：操作の段は出さず、題と注意書きを出す');
  await p.emulateMedia({ media: 'screen' });
  G.apiSetObs('1学期', 3, 4, 'べったり', '', '', 'pair');   // 2学期にも 3→4 の思いがある。写す時は、この学期の枠を残す
  G.apiSetObs('2学期', 3, 4, '', '', '', 'pair');
  G.apiCopyObs('1学期', '2学期');
  ok(sheet().filter(r => r[0] === '2学期').map(r => r[1] + '-' + r[2] + r[3]).sort().join() === '1-2犬猿,3-4べったり,3-4思い', '前の学期の観察を写す（この学期にある枠はそのまま）');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

/* ---------- 席替え：計算の決まり・案を作る・入れ替え・記録・型を作る・モニター・印刷 ---------- */
{
  const G = loadCode({ sheets: {}, central: {} });
  G.apiCreateSheet();
  const NK = 22;
  G.apiSetRoster(Array.from({ length: NK }, (_, i) => (i + 1) + '\t' + SEI[i] + ' ' + MEI[i % MEI.length]).join('\n'), '1学期');
  for (let a = 1; a <= NK; a++) G.saveNomination('1学期', a, 'named', a === 22 ? [5] : [1 + (a % NK), 1 + ((a + 1) % NK)].filter(b => b !== a));
  G.apiSetObs('1学期', 3, 4, '犬猿', '', '', 'pair');
  G.apiSetObs('1学期', 7, 8, 'べったり', '', '', 'pair');
  G.apiSetSeatTraits([{ n: 10, front: true }, { n: 11, front: true }]);
  const file = page('App.html', G.jsonForHtml_(G.appData_()));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.exposeFunction('__srv', (name, args) => JSON.parse(JSON.stringify(G[name](...args))));
  await p.addInitScript(() => {
    window.__printed = [];
    window.print = () => { const a = document.getElementById('sePrintArea'); window.__printed.push({ moved: a.parentNode === document.body, text: a.textContent, nums: a.querySelectorAll('text.num').length }); };
    window.confirm = () => true;
    const mk = () => { let ok = () => {}, ng = () => {}; const r = { withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; } };
      ['apiLoad', 'apiSaveSeats', 'apiDropSeats', 'apiSetSeatTraits', 'apiSetSeatWeights', 'apiSaveSeatTpl', 'apiSetSeatOut', 'apiSetSeatCss', 'apiSetObs', 'apiCopyObs'].forEach(n => { r[n] = (...a) => setTimeout(() => window.__srv(n, a).then(ok, e => ng(new Error(String(e.message || e).replace(/^.*Error: /, '')))), 20); });
      return r; };
    window.google = { script: { get run() { return mk(); } } };
  });
  await p.goto('file://' + file);
  // 背の高さ：前の席に、自分より背の高い児童が来ない（SeatEngine を直接）
  const hh = await p.evaluate(() => {
    const E = SeatEngine, out = [];
    for (const t of E.TYPES) { const tpl = E.preset(t, 30), kids = Array.from({ length: 30 }, (_, i) => i + 1), traits = {}; kids.forEach(n => { traits[n] = { eye: n === 7 ? 2 : 0, tall: n <= 6 ? 1 : n >= 25 ? -1 : 0 }; });
      const cnt = tr => { let c = 0; for (let s = 1; s <= 4; s++) { const r = E.solve(E.model({ tpl, kids, traits: tr }), s), m = E.model({ tpl, kids, traits }); c += m.nr.ahead.filter(([a, b]) => r.seats[a] && r.seats[b] && traits[r.seats[a]].tall > traits[r.seats[b]].tall).length; } return c; };
      const m = E.model({ tpl, kids, traits }); out.push([t, m.nr.ahead.length, cnt({}), cnt(traits)]); }
    return out;
  });
  ok(hh.every(x => x[3] <= 1 && x[2] > 10), '背の高さ：4回の案で、背の高い児童が前をふさぐ組（形, 前後の組の数, 使わない時, 使う時）：' + JSON.stringify(hh));
  // 列と行から作る（SeatEngine を直接）
  const gr = await p.evaluate(() => {
    const E = SeatEngine, bad = [];
    for (let C = 2; C <= 10; C++) for (let R = 1; R <= 8; R++) {
      const t = E.gridTpl(C, R), T = E.table(t);
      if (E.count(t) !== C * R || T.cols !== C || T.rows !== R) bad.push([C, R, E.count(t), T.cols, T.rows].join());
      for (const f of ['row', 'group']) { const D = E.desks(t, f); if (E.overlaps(D).length) bad.push(C + 'x' + R + f + ' 重なり'); if (D.some(d => { const v = d.a % 180 !== 0; return (d.x - (v ? 30 : 40)) % 20 || (d.y - (v ? 40 : 30)) % 20; })) bad.push(C + 'x' + R + f + ' 線'); }
    }
    const a = E.desks(E.gridTpl(8, 4), 'row'), b = E.desks(E.preset('標準', 32), 'row'); if (JSON.stringify(a) !== JSON.stringify(b)) bad.push('標準と違う');
    return bad;
  });
  ok(!gr.length, '列と行：2〜10列×1〜8行のどれも、その列・行になり、線に乗り、重ならない：' + gr.slice(0, 4).join(' '));
  // 男女の席・左右対称（SeatEngine を直接）
  const mfr = await p.evaluate(() => {
    const E = SeatEngine, out = { bad: [], flip: [], ms: 0 };
    for (const t of E.TYPES) for (const N of [24, 30, 35]) {
      const T = E.preset(t, N); E.pairSex(T); const v = E.sexSeats(T), m = v.filter(x => x === 'M').length, f = v.filter(x => x === 'F').length;
      if (m !== f || m + f !== v.length) out.flip.push(t + N + ' 隣どうし ' + m + '/' + f);
      const r = E.mirrorSex(T), w = E.sexSeats(T); if (r.alone || r.changed !== v.length || w.some((x, i) => x === v[i])) out.flip.push(t + N + ' ' + JSON.stringify(r));
      E.mirrorSex(T); if (E.sexSeats(T).join() !== v.join()) out.flip.push(t + N + ' 2回で戻らない');
      const kids = Array.from({ length: N }, (_, i) => i + 1), sex = {}; kids.forEach(n => { sex[n] = n % 2 ? 'M' : 'F'; });
      const rounds = []; for (let k = 0; k < 4; k++) { const q = E.solve(E.model({ tpl: T, kids, sex, useSex: true, rounds, sep: [[1, 2, '犬猿'], [3, 5, '犬猿']], front: [7, 8] }), k + 1), D = E.desks(T, 'row'); rounds.unshift({ cells: q.seats.map((n, i) => [n, D[i].b, D[i].x, D[i].y]).filter(c => c[0]) });
        const M = E.model({ tpl: T, kids, sex, useSex: true, sep: [[1, 2, '犬猿'], [3, 5, '犬猿']], front: [7, 8] }), c = E.check(M, q.seats, String); if (c.list.some(x => x.ng)) out.bad.push(t + N + ' ' + c.list.filter(x => x.ng).map(x => x.text).join('・')); }
    }
    // 机を1つ足しても、対になる線は動かない。足した机の印はそのまま
    const T = E.preset('標準', 30); E.pairSex(T); T.blocks.forEach(E.free); T.blocks.push(E.newBlock(1, 900, 700)); const v = E.sexSeats(T); v[v.length - 1] = 'M'; E.setSexSeats(T, v); const r = E.mirrorSex(T); out.one = [r.alone, r.changed, E.sexSeats(T).slice(-1)[0]].join();
    // 机の班を替える・消すと、印も付いていく
    const c = a => a.filter(x => x === 'F').length, b0 = c(E.sexSeats(T)), at = E.desks(T, 'row').findIndex((d, i) => d.b === 0 && E.sexSeats(T)[i] === 'F'), k = E.desks(T, 'row')[at].k, to = E.moveDesk(T, 0, k, 2);
    out.move = [c(E.sexSeats(T)) === b0, T.blocks[to.b].mf[to.k]].join(); E.dropDesk(T, to.b, to.k); out.drop = c(E.sexSeats(T)) === b0 - 1;
    const P = E.preset('標準', 28); E.pairSex(P); const ks = Array.from({ length: 28 }, (_, i) => i + 1), sx = {}; ks.forEach(n => { sx[n] = n <= 17 ? 'M' : 'F'; }); out.pre = E.precheck(E.model({ tpl: P, kids: ks, sex: sx }), String).join('');
    return out;
  });
  ok(!mfr.flip.length, '男女の席：隣どうし・左右対称に移す（2回で元に戻る）、3つの形×3つの人数：' + mfr.flip.join(' '));
  ok(!mfr.bad.length, '男女の席：男女・離す組・前の方の「必ず」を、4回続けて全部守る：' + mfr.bad.slice(0, 3).join(' '));
  ok(mfr.one === '1,32,M' && mfr.move === 'true,F' && mfr.drop, '男女の席：対の無い机はそのまま。机を移す・消すと印も付いていく：' + JSON.stringify([mfr.one, mfr.move, mfr.drop]));
  ok(/男子 17人に \d+席.*人が合わない席/.test(mfr.pre), '男女の席：足りない時は、作る前に知らせる：' + mfr.pre);
  // 計算の決まり（SeatEngine を直接）
  const eng = await p.evaluate(() => {
    const E = window.SeatEngine, out = {};
    const t = E.preset('標準', 30); out.count = E.count(t); out.blocks = t.blocks.length;
    const T = E.table(t); out.rows = T.rows; out.cols = T.cols;
    // 班型と非班型で、机 i は同じ班
    out.sameBlock = E.desks(t, 'row').every((d, i) => d.b === E.desks(t, 'group')[i].b);
    const kids = Array.from({ length: 30 }, (_, i) => i + 1);
    const m = E.model({ tpl: t, kids, sep: [[1, 2, '犬猿'], [3, 4, 'べったり']], clique: [[5, 6, 7]], wants: { 9: [10] }, front: [11, 12], fixed: { 31: 13 } });
    const r = E.solve(m, 42);
    const at = {}; r.seats.forEach((n, i) => { if (n) at[n] = i; });
    const S = m.nr.S, near = (a, b) => m.nr.m[at[a] * S + at[b]];
    out.sep = near(1, 2) + near(3, 4); out.front = [11, 12].every(n => m.nr.tr[at[n]] < 2);
    out.fixed = at[13] === 31; out.want = near(9, 10) > 0; out.all = Object.keys(at).length;
    out.check = E.check(m, r.seats, String).list.filter(x => x.ng).length;
    // 前回同じ班だった組を避ける
    const D = E.desks(t, 'row'), cells = r.seats.map((n, i) => n ? [n, D[i].b, D[i].x, D[i].y] : null).filter(Boolean);
    const m2 = E.model({ tpl: t, kids, rounds: [{ cells }] });
    const r2 = E.solve(m2, 7), at2 = {}; r2.seats.forEach((n, i) => { if (n) at2[n] = i; });
    out.repeat = m2.hist.filter(pq => m2.nr.m[at2[pq[0]] * S + at2[pq[1]]] > 0.9).length; out.histPairs = m2.hist.length;
    const T0 = performance.now(); E.solve(m, 3); out.ms = performance.now() - T0;
    return out;
  });
  ok(eng.count === 32 && eng.blocks === 8 && eng.rows === 4 && eng.cols === 8, '型：30人は4人の班×8（机32）、表は4行×8列：' + JSON.stringify(eng));
  ok(eng.sameBlock, '型：非班型と班型で、机は同じ班のまま');
  ok(eng.sep === 0 && eng.front && eng.fixed && eng.want && eng.all === 30 && eng.check === 0, '計算：離す組は近くにしない・前の方・固定・挙げた児童を近くに：' + JSON.stringify(eng));
  ok(eng.repeat <= 1, '計算：前回同じ班の組（' + eng.histPairs + '組）を、ほぼ同じ班にしない：' + eng.repeat);
  ok(eng.ms < 1500, '計算：30人の案は1.5秒以内：' + Math.round(eng.ms) + 'ms');
  const pst = await p.evaluate(() => {
    const E = window.SeatEngine, tpl = E.preset('標準', 30);   // 4行×8列の表
    const kids = [{ n: 1, name: '佐藤 健太', short: '佐藤健' }, { n: 2, name: '佐藤 美咲', short: '佐藤美' }, { n: 3, name: '鈴木 翔', short: '鈴木' },
      { n: 4, name: '高橋　陽菜', short: '高橋' }, { n: 5, name: 'ﾀﾅｶ ﾚﾝ', short: 'タナカ' }, { n: 6, name: '伊藤 結衣', short: '伊藤' }];
    const T = E.table(tpl);
    // 1行目：フルネーム（空白なし）・名字・空き、通路の空セル。2行目：全角の番号、半角カナ→全角、全角空白の名前
    const r = E.pasteSeats('佐藤健太\t\t鈴木\t空き\n１\t\tタナカ レン\t高橋陽菜\n佐藤\t伊藤\t山田', tpl, kids, false);
    const at = {}; r.seats.forEach((n, i) => { if (n) at[n] = [T.tr[i], T.tc[i]]; });
    const f = E.pasteSeats('伊藤\t鈴木\n高橋\t佐藤 健太', tpl, kids, true), atf = {}; f.seats.forEach((n, i) => { if (n) atf[n] = [T.tr[i], T.tc[i]]; });
    const kb = E.pasteSeats('佐藤健太\t\t鈴木\n\n\t伊藤\n\n', tpl, kids, false, true), atk = {}; kb.seats.forEach((n, i) => { if (n) atk[n] = [T.tr[i], T.tc[i]]; });
    // まとめて動かす：1行目の左2席を右へ1つ → 押し出された児童は空いた左へ
    const base = kb.seats.slice(); base[E.desks(tpl, 'row').find(d => T.tr[d.i] === 0 && T.tc[d.i] === 1).i] = 4;
    const cell = (r, c) => E.desks(tpl, 'row').find(d => T.tr[d.i] === r && T.tc[d.i] === c).i;
    const mv = E.moveRange(tpl, base, [cell(0, 0), cell(0, 1)], 0, 1);
    const mvAt = {}; mv.seats.forEach((n, i) => { if (n) mvAt[n] = [T.tr[i], T.tc[i]]; });
    const out = E.moveRange(tpl, base, [cell(0, 0)], -1, 0);
    return { atk, mvAt, out, at, r: { unknown: r.unknown, amb: r.amb, dup: r.dup, missing: r.missing }, atf, txt: E.tableText(tpl, f.seats, n => kids.find(k => k.n === n).name).split('\n')[0] };
  });
  ok(JSON.stringify(pst.at['1']) === '[0,0]' && JSON.stringify(pst.at['3']) === '[0,1]' && JSON.stringify(pst.at['5']) === '[1,1]' && JSON.stringify(pst.at['4']) === '[1,2]',
    '貼る：空白の有無・全角半角を無視し、名字だけ・フルネームで読む。空のセル（通路）は詰める：' + JSON.stringify(pst.at));
  ok(pst.r.dup.join() === '１' && pst.r.amb.join() === '佐藤（2人）' && pst.r.unknown.join() === '山田', '貼る：番号の重なり・同じ名字2人・名簿に無い名前を知らせる：' + JSON.stringify(pst.r));
  ok(JSON.stringify(pst.atf['1']) === '[0,0]' && JSON.stringify(pst.atf['6']) === '[1,1]', '貼る：黒板が下の表は、行も列も逆に読む：' + JSON.stringify(pst.atf));
  ok(JSON.stringify(pst.atk) === '{"1":[0,0],"3":[0,2],"6":[2,1]}', '貼る：空のセルを空いた机として数える（詰めない）・空の行も1行：' + JSON.stringify(pst.atk));
  ok(JSON.stringify(pst.mvAt) === '{"1":[0,1],"3":[0,0],"4":[0,2],"6":[2,1]}' && pst.out === null, 'まとめて動かす：押し出された児童は空いた机へ。はみ出す時は動かさない：' + JSON.stringify(pst.mvAt));
  ok(pst.txt.startsWith('佐藤 健太\t高橋　陽菜'), '表をコピー：Excel に貼れるタブ区切り（フルネーム）');
  // 条件の強さと CSS の項目
  const cw = await p.evaluate(() => {
    const E = window.SeatEngine, t = E.preset('標準', 32), kids = Array.from({ length: 32 }, (_, i) => i + 1), css = {}, out = {};
    kids.forEach(n => { css[n] = { k3: n <= 4 ? 2 : 0, k1: n > 4 && n <= 12 ? 1 : 0, k7: n > 12 && n <= 20 ? 1 : 0, k2: n > 20 && n <= 24 ? 1 : 0 }; });
    const run = (w, extra) => { const m = E.model(Object.assign({ tpl: t, kids, css, w }, extra || {})), r = E.solve(m, 5), at = {}; r.seats.forEach((n, i) => { at[n] = i; });
      return { m, r, at, S: m.nr.S, txt: E.check(m, r.seats, String) }; };
    const a = run({}); let near = 0; for (let i = 1; i <= 4; i++) for (let k = i + 1; k <= 4; k++) if (a.m.nr.m[a.at[i] * a.S + a.at[k]] > 0) near++;
    const per = ks => Math.max(...Object.values(ks.reduce((o, n) => { const b = a.m.nr.block[a.at[n]]; o[b] = (o[b] || 0) + 1; return o; }, {})));
    out.k3near = near; out.k1 = per([5, 6, 7, 8, 9, 10, 11, 12]); out.k7 = per([13, 14, 15, 16, 17, 18, 19, 20]); out.list = a.txt.list.map(x => x.text); out.good = a.txt.good;
    // なし：項目を計算にも結果にも入れない／必ず・弱の違い
    const off = run({ k3: 0, k1: 0, k7: 0, k2: 0 }); out.off = off.m.att.length;
    out.wt = [0, 1, 2, 3, 4].map(v => E.model({ tpl: t, kids, w: { sep: v } }).wt.sep);
    out.histMax = E.levels({ hist: 4 }).hist;
    out.names = E.check(a.m, a.r.seats.slice().sort((x, y) => x - y), n => 'なまえ' + n).list.filter(x => /^k/.test(x.k)).map(x => x.text);
    // 近さ：隣は同じ班より重い
    out.side = [a.m.nr.m[1], a.m.nr.m[2]];
    // 前の席替え：隣だった組は、同じ班なだけの組より重い
    const D = E.desks(t, 'row'), m3 = E.model({ tpl: t, kids, rounds: [{ cells: D.map((d, i) => [i + 1, d.b, d.x, d.y]) }] }); out.h = [m3.HB[1] + m3.HS[1], m3.HB[2] + m3.HS[2]];
    // 10回続けて席替え：隣は一度も重ならず、同じ班の重なりは2割未満。昔の1回も「初めて」と区別する
    const k28 = kids.slice(0, 28), t28 = E.preset('標準', 28), D28 = E.desks(t28, 'row'), met = new Set(), side = new Set(); let rounds = [], nb = 0, ns = 0;
    for (let r = 0; r < 10; r++) {
      const m = E.model({ tpl: t28, kids: k28, rounds }), q = E.solve(m, r + 1).seats, fr = E.check(m, q, String).fresh; let b1 = 0, s1 = 0, b0 = met.size, s0 = side.size;
      q.forEach((x, i) => q.forEach((y, j) => { if (i < j && x && y && D28[i].b === D28[j].b) { const key = Math.min(x, y) + '-' + Math.max(x, y); met.add(key); b1++; if (m.nr.m[i * m.nr.S + j] > 1) { side.add(key); s1++; } } }));
      nb += b1; ns += s1; if (r && (fr.b !== met.size - b0 || fr.s !== side.size - s0 || fr.bAll !== b1)) out.freshBad = [r, fr];
      rounds = [{ cells: q.map((n, i) => n ? [n, D28[i].b, D28[i].x, D28[i].y] : null).filter(Boolean) }].concat(rounds);
    }
    out.ten = [met.size, nb, side.size, ns];
    const far1 = { cells: [[1, 0, 0, 0], [2, 0, 80, 0]] }, em = { cells: [] }; out.old = E.model({ tpl: t, kids, rounds: Array(11).fill(em).concat([far1]) }).HB[1];
    // 無理：前の方が多すぎる・離す組を近くに固定
    out.pre = E.precheck(E.model({ tpl: t, kids, front: kids.slice(0, 20), far: [[21, 22]], fixed: { 30: 21, 31: 22 } }), String);
    return out;
  });
  ok(cw.k3near === 0 && cw.k1 === 1 && cw.k7 === 1 && cw.list.length === 0 && cw.good.includes('問題行動を分ける'), 'CSS：問題行動は別の班でも近くにせず、学力しんどさ・賢いは1班1人に分ける：' + JSON.stringify([cw.k3near, cw.k1, cw.k7, cw.list]));
  ok(cw.off === 0 && cw.wt[0] === 0 && cw.wt[1] < cw.wt[2] && cw.wt[2] < cw.wt[3] && cw.wt[4] === 1000 && cw.histMax === 2, '強さ：なし・弱・中・強・必ずで重さが変わる（必ずを選べない項目は初めの強さに戻す）：' + cw.wt);
  ok(cw.names.length > 0 && !cw.names.some(t => /なまえ/.test(t)), 'CSS の項目の結果に名前を出さない：' + cw.names.join('／'));
  ok(cw.side[0] === 1.5 && cw.side[1] === 1 && cw.h[0] > cw.h[1], '近さ：隣1.5・同じ班1。前の記録でも隣を重く見る：' + JSON.stringify([cw.side, cw.h]));
  ok(cw.ten[2] === cw.ten[3] && cw.ten[0] / cw.ten[1] > 0.8 && !cw.freshBad, '初めての組：10回の席替えで、隣は重ならず、同じ班も8割以上が初めて。数も合う（同じ班の種類,延べ,隣の種類,延べ）：' + cw.ten + (cw.freshBad ? JSON.stringify(cw.freshBad) : ''));
  ok(cw.old >= 6, '初めての組：12回前の1回も「初めて」とは区別する：' + cw.old);
  ok(cw.pre.length === 2 && /20人.*16/.test(cw.pre[0]) && /固定/.test(cw.pre[1]), '作る前に無理を知らせる：' + cw.pre.join('／'));
  // 選び合っていない2人を同じ班・隣に（試しに入れた条件）：架空の32人の学級10通りで、入れる前と比べる
  const mx = await p.evaluate(() => {
    const E = window.SeatEngine, t = E.preset('標準', 32), kids = Array.from({ length: 32 }, (_, i) => i + 1), o = { off: 0, on: 0, lone: 0, loneNaive: 0, all: 0, sep: 0 };
    for (let s = 1; s <= 10; s++) {
      let z = s * 7919; const rnd = () => (z = (z * 1103515245 + 12345) % 2147483648) / 2147483648, mutual = [];
      kids.forEach(a => kids.forEach(b => { if (a < b && rnd() < (a % 6 === b % 6 ? 0.6 : 0.04)) mutual.push([a, b, 1]); }));   // 仲のよい輪が6つあり、ほかはまばら
      const run = w => { const m = E.model({ tpl: t, kids, mutual, sep: [[1, 7, '犬猿']], w }), at = {}; E.solve(m, s).seats.forEach((n, i) => { at[n] = i; }); return (a, b) => m.nr.m[at[a] * m.nr.S + at[b]]; };
      const near0 = run({}), near = run({ mix: 2 }), pal = n => mutual.filter(p => p.includes(n)).map(p => p[0] === n ? p[1] : p[0]).filter(b => !(n === 1 && b === 7) && !(n === 7 && b === 1));
      o.off += mutual.filter(p => near0(p[0], p[1]) >= 1).length; o.on += mutual.filter(p => near(p[0], p[1]) >= 1).length; o.all += mutual.length; o.sep += near(1, 7) > 0;
      kids.forEach(n => { if (pal(n).length && !pal(n).some(b => near(n, b) > 0)) o.lone++; if (pal(n).length && !pal(n).some(b => near0(n, b) > 0)) o.loneNaive++; });
    }
    const L = E.levels({}), base = E.model({ tpl: t, kids, mutual: [[1, 2, 1]] }), m = E.model({ tpl: t, kids, mutual: [[1, 2, 1], [3, 4, 0.5], [1, 5, 1]], sep: [[1, 5, '犬猿']], w: { mix: 2 } });
    o.d = [L.mix, base.MX.some(v => v), base.mate.length]; o.m = [m.MX[1], m.MX[2 * 32 + 3], m.MX[4], m.mut.length, m.mate.map(q => q[0]).join()];
    const st = Array(32).fill(0); [1, 2, 3, 4].forEach((n, i) => { st[i] = n; }); kids.slice(4).forEach((n, i) => { st[i + 4] = n; }); o.txt = E.check(m, st, n => 'なまえ' + n).list.filter(x => x.k === 'mix').map(x => x.text);
    return o;
  });
  console.log('     選び合っている2人が同じ班：なし ' + mx.off + '組 → 中 ' + mx.on + '組（10学級の延べ' + mx.all + '組）。近くに相手のいない児童：なし ' + mx.loneNaive + '人 → 中 ' + mx.lone + '人（延べ320人）');
  ok(mx.on < mx.off * 0.7 && mx.lone <= 3 && mx.loneNaive > 50 && mx.sep === 0, '選び合っていない2人：同じ班の選び合った組が減り、近くに相手のいない児童もほとんどいなくなる。離す組は守る：' + JSON.stringify(mx));
  ok(String(mx.d) === '0,false,0' && mx.m[0] === 12 && mx.m[1] === 6 && mx.m[2] === 0 && mx.m[3] === 1 && mx.m[4] === '0,1', '　初めは「なし」で、前と同じ計算。片方が未回答の2人は半分。離す組は数えない：' + JSON.stringify([mx.d, mx.m]));
  ok(/選び合っている2人が同じ班：1組/.test(mx.txt.join()) && !/なまえ/.test(mx.txt.join()), '　結果は数だけで、名前を出さない：' + mx.txt.join());
  // 画面
  await p.click('.ap-tabs [data-tab=seat]');
  const made = (n) => p.waitForFunction(n => SeatView._st.cands.length === n && !SeatView._st.making, n);
  const foot = () => p.$$eval('#seFoot button', bs => bs.filter(b => b.offsetHeight).map(b => b.textContent).join('｜'));
  const nodes = () => p.$$eval('#seStage [data-tn]', bs => bs.map(b => b.dataset.tn).join());
  ok(await nodes() === 'form,cond,make,paste,past' && await foot() === '次へ：席の条件', '全体図：初めは教室の形から。右下に次の1手：' + await foot());
  ok(await p.locator('#seTpl [data-t] svg').count() === 3, '教室の形：図を見て選ぶ');
  await p.click('#seNextCond');
  ok(await foot() === '席の案を3つ作る' && await p.locator('#seStage [data-tn=make].go').count() === 1 && await p.isVisible('#seW'), '席の条件：右に条件、右下に「席の案を3つ作る」');
  await p.click('#seMake'); await made(3);
  ok(await p.locator('#seStage [data-tn^=p]:not([data-tn^=pa])').count() === 3 && await foot() === '開いて直す｜この席に決める' && (await p.locator('#seStage em').allTextContents()).join() === '★合う', '席の案：3つ並び、いちばん合う案を選んだ状態で出す');
  ok(await p.evaluate(() => { const s = SeatView._st, f = c => c.c; return Math.min(...s.cands.map(f)) === s.cands[s.ci].c; }), '★は費用がいちばん小さい案');
  await p.click('#seStage [data-tn=p1]');
  await p.click('#seOpen');
  ok(await p.locator('#seSvg g.dk').count() === 24 && /案A（標準・22人）/.test(await p.textContent('#seState')), '開く：22人は机24（4人×6班）の案');
  ok(!/⚠/.test(await p.textContent('#seIssues')) && !(await p.locator('#seIssues li.ng').count()), '席の案：必ず守る条件（犬猿・べったり・前の方）を守る：' + await p.textContent('#seIssues'));
  const seatOf = (n) => p.$$eval('#seSvg g.dk', (gs, n) => { const g = gs.find(g => [...g.querySelectorAll('text.num')].some(t => t.textContent === String(n))); return g ? +g.getAttribute('data-i') : -1; }, n);
  const s1 = await seatOf(1), s2 = await seatOf(2);
  await p.click('#seForm [data-v=group]');
  ok(await seatOf(1) === s1 && await p.$eval('#seSvg g.dk', g => /rotate\((90|-90)/.test(g.innerHTML)), '班型にしても、同じ児童が同じ机（机は90°回る）');
  await p.click('#seForm [data-v=table]');
  ok(await seatOf(2) === s2, '表にしても、同じ児童が同じ机');
  await p.click(`#seSvg g.dk[data-i="${s1}"]`); await p.click(`#seSvg g.dk[data-i="${s2}"]`);
  ok(await seatOf(1) === s2 && await seatOf(2) === s1, '席を2つ押すと入れ替わる（表で）');
  ok(await p.evaluate(([a, b]) => { const c = SeatView._st.cands; return c.length === 4 && c[3].name === '案A-1' && c[3].parent === c[0].pid && c[0].seats[a] === 1 && c[0].seats[b] === 2; }, [s1, s2]), '動かすと、案Aは残して「案A-1」ができる');
  await p.click('#seForm [data-v=row]');
  await p.click('#seSave');
  await p.waitForFunction(() => SeatView._st.node === 'dec');
  const rec = G.__created[0].__book['席'];
  ok(rec && rec.getLastRow() === 1 + NK, '決める：「席」シートに1人1行（' + (rec ? rec.getLastRow() - 1 : 0) + '行）');
  ok(!/前回も同じ班|初めて/.test(await p.textContent('#seIssues')), '決めた直後：自分自身とは比べない：' + await p.textContent('#seIssues'));
  ok(/^いまの席：/.test(await p.textContent('#seState')) && await foot() === '印刷｜モニターに出す' && await p.locator('#seStage path.dec').count() === 1, '決める：「いまの席」に進み、右下は「モニターに出す」。決めた案から太い線');
  ok(await p.locator('#seHist li').count() === 1 && /標準/.test(await p.textContent('#seHist')), '決める：記録の一覧に出る');
  await p.click('#seStage [data-tn=make]'); await made(7);
  ok(/初めて隣になる：\d+／\d+組/.test(await p.textContent('#seIssues')), '次の案：初めて隣・同じ班になる組の数を出す：' + await p.textContent('#seIssues'));
  ok(/初めての隣 \d+／\d+/.test(await p.textContent('#seStage [data-tn^=p].sel')), '案のノードに、初めての隣・班の数が並ぶ（開かずに比べられる）');
  ok(await p.evaluate(() => { const b = document.querySelector('#seStage .tn.sel').getBoundingClientRect(), s = document.getElementById('seStage').getBoundingClientRect(); return b.top >= s.top && b.bottom <= s.bottom + 1; }), '新しい案が見える所まで送る');
  await p.click('#seStage [data-tn=dec]');
  // 印刷：児童に見せる形（名前だけ・番号なし）
  await p.click('#sePrint');
  const pr = await p.evaluate(() => window.__printed.pop());
  ok(pr && pr.moved && pr.nums === 0 && /黒板/.test(pr.text), '印刷：児童に見せる席の図（番号は出さない）：' + JSON.stringify(pr && { moved: pr.moved, nums: pr.nums }));
  // モニター：別の窓に名前だけの図
  const [pop] = await Promise.all([p.waitForEvent('popup'), p.click('#seMon')]);
  await pop.waitForSelector('#ms g.dk');
  ok(await pop.locator('#ms g.dk').count() === 24 && await pop.locator('#ms text.num').count() === 0, 'モニターに出す：別の窓に、名前だけの席の図');
  await pop.close();
  // Excel から貼る
  await p.click('#seStage [data-tn=paste]');
  const names = Array.from({ length: NK }, (_, i) => SEI[i]);
  const tsv = [names.slice(0, 6), names.slice(6, 12), names.slice(12, 18), names.slice(18, 22)].map(r => r.join('\t')).join('\n');   // 22人の型は6列
  await p.fill('#sePasteText', tsv);
  ok(/読めた児童：22／22人/.test(await p.textContent('#sePastePrev')), '貼る：名字だけの表で22人を読む');
  await p.click('#sePasteGo');
  ok(/貼った席（標準/.test(await p.textContent('#seState')) && await p.isVisible('#seBack') && await p.$eval('#seForm [data-v=table]', b => b.getAttribute('aria-checked')) === 'true', '貼る：表の形で新しい案にする');
  ok(await seatOf(1) >= 0 && await p.$eval('#seSvg g.dk[data-i="0"] text.num', t => t.textContent) === '1', '貼る：1行目の左から（1番が左前）');
  // 1行目の左3席をなぞって選び、1行下へ引く
  const ctr = async (i) => { const bb = await p.locator(`#seSvg g.dk[data-i="${i}"] rect`).boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2]; };
  const T0 = await p.evaluate(() => { const E = SeatEngine, t = SeatView._st.cands[SeatView._st.ci].tpl, T = E.table(t); return E.desks(t, 'row').map(d => [T.tr[d.i], T.tc[d.i]]); });
  const idx = (r, c) => T0.findIndex(x => x[0] === r && x[1] === c);
  const kidAt = (r, c) => p.evaluate(i => SeatView._st.cands[SeatView._st.ci].seats[i], idx(r, c));
  const k00 = await kidAt(0, 0), k02 = await kidAt(0, 2), k10 = await kidAt(1, 0);
  let [ax, ay] = await ctr(idx(0, 0)), [bx, by] = await ctr(idx(0, 2));
  await p.mouse.move(ax, ay); await p.mouse.down(); await p.mouse.move(bx, by, { steps: 6 }); await p.mouse.up();
  ok(await p.locator('#seSvg g.dk.pick').count() === 3, 'なぞる：四角に入る3席を選ぶ');
  [ax, ay] = await ctr(idx(0, 1)); const [cx, cy] = await ctr(idx(1, 1));
  await p.mouse.move(ax, ay); await p.mouse.down(); await p.mouse.move(cx, cy, { steps: 6 }); await p.mouse.up();
  ok(await kidAt(1, 0) === k00 && await kidAt(1, 2) === k02 && await kidAt(0, 0) === k10 && /3人の席を動かしました/.test(await p.textContent('#seState')),
    '選んだ3席を引くと1行下へまとめて動き、押し出された児童は空いた席へ');
  ok(await p.locator('#seSvg g.dk.pick').count() === 3, '動かした後も選んだまま（続けて動かせる）');
  // 前の席替えとして日付を付けて記録
  await p.fill('#seDate', '2026-09-01');
  await p.click('#seSave');
  await p.waitForFunction(() => SeatView._st.node === 'hist');
  ok(/^2回/.test(await p.textContent('#seHistCount')) && /2026\/09\/01 00:00\s*標準$/.test(await p.textContent('#seHist li:last-child span')), '前の席替えを日付付きで記録（古い方に並ぶ。記録は2回）：' + await p.textContent('#seHist'));
  // 取り消す
  await p.click('#seHist li button.warn');
  await p.waitForFunction(() => document.querySelectorAll('#seHist li').length === 1);
  await p.click('#seHist li button.warn');
  await p.waitForFunction(() => /まだありません/.test(document.getElementById('seHist').textContent));
  ok(rec.getLastRow() === 1, '取り消す：記録が消える');
  // 前の方を外す
  await p.click('#seStage [data-tn=cond]');
  await p.click('#seTraits'); await p.locator('#seTr [data-n="10"][data-f=front]').click();
  const cell = (n, f) => p.locator(`#seTr [data-n="${n}"][data-f=${f}]`);
  await cell(12, 'eye').click(); await cell(12, 'eye').click(); await cell(13, 'eye').click(); await cell(14, 'tall').click(); await cell(15, 'tall').click(); await cell(15, 'tall').click();
  ok([await cell(12, 'eye').textContent(), await cell(13, 'eye').textContent(), await cell(14, 'tall').textContent(), await cell(15, 'tall').textContent(), await cell(10, 'front').textContent()].join() === '必ず前,できれば前,低い,高い,—', '名簿表：押すたびに替わる');
  await p.waitForFunction(() => /保存しました/.test(document.getElementById('seTraitMsg').textContent)); await p.screenshot({ path: path.join(OUT, 'seat-traits.png') });
  const ts = JSON.parse(JSON.stringify(G.readSeats_())); ok(JSON.stringify([ts.front, ts.traits]) === '[[11],{"12":{"eye":2,"tall":0},"13":{"eye":1,"tall":0},"14":{"eye":0,"tall":-1},"15":{"eye":0,"tall":1}}]', '名簿表：シートに残る：' + JSON.stringify([ts.front, ts.traits]));
  await p.click('#trBack'); ok(/必ず前：11.*12/.test(await p.textContent('#seTraitNote')) && await p.locator('#seW [data-w=tall]').count() === 1, '名簿表：席の条件に要約が出て、背の高さの強さを選べる');
  await p.evaluate(() => { const T = SeatView._st; window.__old = [T.cands, T.ci]; T.cands = []; T.ci = -1; });
  await p.click('#seTraits'); await p.click('#seMake'); await p.waitForFunction(() => SeatView._st.cands.length === 3 && !SeatView._st.making);
  ok(await p.evaluate(() => SeatView._st.cands.slice(-3).every(c => { const T = SeatEngine.table(c.tpl); return [11, 12, 13].every(n => T.tr[c.seats.indexOf(n)] < 2); })), '名簿表：必ず前・できれば前の児童が、前の2行に入る');
  await p.evaluate(() => { const T = SeatView._st; [T.cands, T.ci] = window.__old; });
  await p.click('#seStage [data-tn=cond]'); await p.click('#seTraits'); await cell(14, 'tall').click(); await cell(14, 'tall').click(); await cell(15, 'tall').click();
  await p.waitForFunction(() => /保存しました/.test(document.getElementById('seTraitMsg').textContent)); await p.click('#trBack');
  // 条件の強さを変える → シートに残る
  ok(await p.locator('#seW select').count() === 7 && await p.locator('#seW [data-w=k3]').count() === 0, '強さ：CSS の項目は、取り込むまで出さない');
  await p.selectOption('#seW [data-w=hist]', '3');
  for (let i = 0; i < 40 && G.appData_().seats.weights.hist !== 3; i++) await p.waitForTimeout(50);
  ok(JSON.stringify(G.appData_().seats.weights.hist) === '3', '強さ：シートに残る（2台の端末で同じになる）');
  // CSS から取り込む
  const pasteCss = (t) => p.evaluate(t => { const dt = new DataTransfer(); dt.setData('text/plain', t); document.getElementById('seCssText').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, t);
  await pasteCss('1\t佐藤');
  ok(/名簿をコピー/.test(await p.textContent('#seCssState')) && await p.locator('#seW select').count() === 7, 'CSS：ほかの内容を貼ったら、手順を示して取り込まない');
  const cssText = ['CSS席替え\t4年1組\t2026年度', '番号\t名前\t性別\tk1:学力しんどさ\tk2:長欠・不登校傾向\tk3:問題行動\tk7:賢い\t離す']
    .concat(Array.from({ length: 21 }, (_, i) => [i + 1, SEI[i] + '　' + MEI[i % MEI.length], i % 2 ? '女' : '男', i === 2 ? 1 : 0, 0, i < 3 ? 2 : 0, i === 5 ? 1 : 0, i === 0 ? '10' : i === 9 ? '1' : ''].join('\t')), ['30\t別組 花子\t女\t0\t0\t2\t0\t']).join('\n');
  await pasteCss(cssText);
  const cs = await p.textContent('#seCssState');
  ok(/21／22人/.test(cs) && /問題行動 3人/.test(cs) && /離す 1組/.test(cs) && /合わない：別組 花子/.test(cs) && /見つからない：22/.test(cs), 'CSS：番号と名前で照らし、合わない児童を知らせる：' + cs.replace(/\n/g, '／'));
  ok(await p.inputValue('#seCssText') === '' && await p.locator('#seW select').count() === 12 && !(await p.isDisabled('#seW [data-w=sex]')), 'CSS：貼った文字は残さず、強さに5項目が増え、性別も使える');
  const nb = await p.evaluate(() => SeatView._st.cands.length); await p.click('#seMake'); await p.waitForFunction(n => SeatView._st.cands.length > n && !SeatView._st.making, nb);
  ok(!/⚠/.test(await p.textContent('#seIssues')) && !(await p.locator('#seIssues li.ng').count()), 'CSS：取り込んだ条件で席を作る：' + await p.textContent('#seIssues'));
  const seenLS = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)));
  ok(!/k3|問題行動|別組/.test(seenLS), 'CSS：端末に保存しない');
  await p.screenshot({ path: path.join(OUT, 'seat-css.png') });
  // シートに残る：読み直しても使え、次の取り込みで丸ごと置き換わる
  await p.waitForFunction(() => /に取り込み）/.test(document.getElementById('seCssState').textContent));
  const c1 = G.readSeatCss_(); ok(c1.rows.length === 21 && c1.rows[0].far.join() === '10' && !JSON.stringify(c1).includes('佐藤'), 'CSS：担任のシートに、番号と程度だけが残る（氏名は書かない）');
  await p.click('text=読み直す'); await p.waitForTimeout(400); await p.click('#seStage [data-tn=cond]');
  ok(/21／22人/.test(await p.textContent('#seCssState')) && /離す 1組/.test(await p.textContent('#seCssState')) && await p.locator('#seW select').count() === 12, 'CSS：読み直しても取り込みが残る');
  await pasteCss('1\t佐藤'); ok(G.readSeatCss_().rows.length === 21 && /21／22人/.test(await p.textContent('#seCssState')), 'CSS：違う内容を貼っても、前の取り込みは消えない');
  await pasteCss(cssText.split('\n').filter((_, i) => i < 2 || i > 7).map(l => l.replace(/\t2\t/, '\t0\t')).join('\n')); await p.waitForTimeout(300);
  const c2 = G.readSeatCss_(); ok(c2.rows.length === 15 && c2.rows[0].n === 7 && c2.rows.every(r => r.k3 === 0), 'CSS：次の取り込みで、前の内容が残らず置き換わる：' + c2.rows.length);
  await p.click('#seStage [data-tn=cond]'); await p.click('#seCssDrop'); await p.waitForTimeout(200); ok(G.readSeatCss_() === null, 'CSS：消すとシートからも消える');
  ok(await p.locator('#seW select').count() === 7 && await p.isVisible('#seCssText'), 'CSS：取り込みを消せる');
  // 型を作る
  await p.click('#seStage [data-tn=form]'); await p.click('#seEdit');
  ok(await p.isVisible('#seTopEdit') && await p.locator('#seSvg .grid line').count() > 10, '型を作る：線のグリッド');
  await p.click('#edGrid [data-v=dot]');
  ok(await p.locator('#seSvg .grid circle').count() > 10 && await p.locator('#seSvg .grid line').count() === 0, '型を作る：点のグリッドに切り替える');
  await p.click('#edAdd');
  ok(/班 7・机 28/.test(await p.textContent('#edCount')), '班を置く：4人の班が1つ増える');
  await p.click('#edRotR'); await p.click('#edRotR'); await p.click('#edRotR');
  ok(/向き 45°/.test(await p.textContent('#edSelNote')), '回す：15°ずつ');
  await p.click('#edSize [data-v="6"]');
  ok(/机 30/.test(await p.textContent('#edCount')), '班の人数を6人に');
  // ドラッグで動かす（グリッドに吸い付く）
  const before = await p.evaluate(() => JSON.stringify(window.SeatView._ed.tpl.blocks[6].forms.row));
  const box = await p.locator('#seSvg g.dk[data-b="6"] >> nth=0').boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down(); await p.mouse.move(box.x + 80, box.y + 60, { steps: 5 }); await p.mouse.up();
  const after = await p.evaluate(() => window.SeatView._ed.tpl.blocks[6].forms.row);
  ok(JSON.stringify(after) !== before && await p.evaluate(() => SeatEngine.desks(SeatView._ed.tpl, 'row').filter(d => d.b === 6 && d.a % 90 === 0).every(d => { const v = d.a % 180 !== 0; return (d.x - (v ? 30 : 40)) % 20 === 0 && (d.y - (v ? 40 : 30)) % 20 === 0; })), '班を引いて動かす（グリッドの目に吸い付く）：' + before + '→' + JSON.stringify(after));
  // 机ごと：足す・消す・離れた机を同じ班にする
  const ed = (f) => p.evaluate(f); const cnt = () => p.textContent('#edCount'); const deskOf = (b, k) => p.click(`#seSvg g.dk[data-b="${b}"][data-k="${k}"]`);
  await p.click('#edMode [data-v=desk]');
  await p.click('#edAdd');
  ok(/班 8・机 31/.test(await cnt()) && /選んだ机：8班/.test(await p.textContent('#edSelTitle')), '机ごと：机を1つ置く（1つだけの班になる）：' + await cnt());
  const p0 = await ed(() => { const d = SeatEngine.desks(SeatView._ed.tpl, 'row').pop(); return [d.x, d.y]; });
  // 引いた後も、机の縁が線に乗る。細かくずらして戻すと、となりの机とぴったりそろう
  const drag1 = async (b, k, dx, dy) => { const q = await p.locator(`#seSvg g.dk[data-b="${b}"][data-k="${k}"] rect`).boundingBox(), x = q.x + q.width / 2, y = q.y + q.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx, y + dy, { steps: 4 }); await p.mouse.up(); };
  const pos = (b, k) => p.evaluate(([b, k]) => { const d = SeatEngine.desks(SeatView._ed.tpl, 'row').find(d => d.b === b && d.k === k); return [d.x, d.y]; }, [b, k]);
  const w0 = await pos(1, 1); await drag1(1, 1, 33, 27); const w1 = await pos(1, 1); await drag1(1, 1, -31, -29); const w2 = await pos(1, 1);
  ok(w1.join() !== w0.join() && (w1[0] - 40) % 20 === 0 && (w1[1] - 30) % 20 === 0 && w2.join() === w0.join(), '机を引く：縁が線に乗り、戻すと元の所にぴったり合う：' + [w0, w1, w2].join('→'));
  const grid = await p.evaluate(() => { const E = SeatEngine, bad = []; for (const N of [12, 24, 28, 30, 35, 40]) for (const t of E.TYPES) for (const f of ['row', 'group']) { const D = E.desks(E.preset(t, N), f); D.forEach(d => { if (d.a % 90) return; const v = d.a % 180 !== 0, x = d.x - (v ? 30 : 40), y = d.y - (v ? 40 : 30); if (x % 20 || y % 20) bad.push([N, t, f, d.x, d.y].join()); }); if (E.overlaps(D).length) bad.push([N, t, f, '重なり'].join()); }
    const old = { blocks: [{ size: 4, forms: { row: { x: 180, y: 200, a: 0 }, group: { x: 180, y: 200, a: 0 } } }, { size: 5, pts: { row: [[-40, -36, 0], [40, -36, 0], [-40, 36, 0], [40, 36, 0], [120, 36, 0]], group: [[-26, -40, 90], [26, -40, -90], [-26, 40, 90], [26, 40, -90], [0, 106, 0]] }, forms: { row: { x: 180, y: 384, a: 0 }, group: { x: 180, y: 384, a: 0 } } }] };
    const u = E.upgrade(old); ['row', 'group'].forEach(f => { const D = E.desks(u, f); if (D.length !== 9 || E.overlaps(D).length || D.some(d => { const v = d.a % 180 !== 0; return (d.x - (v ? 30 : 40)) % 20 || (d.y - (v ? 40 : 30)) % 20; })) bad.push('前の形 ' + f + JSON.stringify(D)); });
    return bad; });
  ok(!grid.length, '元からある形・前の寸法で保存した形：まっすぐな机の縁は、どれも線に乗り、重ならない：' + grid.slice(0, 3).join(' '));
  await deskOf(7, 0);
  await p.click('#edTo [data-b="0"]');
  const j5 = await ed(() => { const E = SeatEngine, t = SeatView._ed.tpl, r = E.desks(t, 'row').filter(d => d.b === 0), g = E.desks(t, 'group').filter(d => d.b === 0); return { n: t.blocks[0].size, k: t.blocks.length, at: [r[4].x, r[4].y], far: Math.round(Math.min(...g.slice(0, 4).map(d => Math.hypot(d.x - g[4].x, d.y - g[4].y)))) }; });
  ok(j5.n === 5 && j5.k === 7 && Math.hypot(j5.at[0] - p0[0], j5.at[1] - p0[1]) < 1 && j5.far < 90, '離れた机を1班の5人目に：非班型の場所はそのまま、班型では班の端に付く：' + JSON.stringify(j5));
  await deskOf(1, 1);
  const rest0 = await ed(() => JSON.stringify(SeatEngine.desks(SeatView._ed.tpl, 'row').filter(d => d.b === 1 && d.k !== 1).map(d => [d.x, d.y])));
  await p.click('#edDel');
  ok(/班 7・机 30/.test(await cnt()) && await ed(() => JSON.stringify(SeatEngine.desks(SeatView._ed.tpl, 'row').filter(d => d.b === 1).map(d => [d.x, d.y]))) === rest0, '机を1つ消す：残りの3つは動かない');
  await p.click('#edMode [data-v=block]'); await deskOf(2, 0); await p.click('#edSize [data-v="3"]');
  ok(/（3人）/.test(await p.textContent('#edSelTitle')) && /机 29/.test(await cnt()), '3人の班に整える');
  // 番号：押した順
  await p.click('#edMode [data-v=num]');
  const ids = await ed(() => { SeatView._ed.tpl.blocks.forEach((B, i) => { B._t = i; }); return SeatView._ed.tpl.blocks.length; });
  for (const t of [3, 1]) { const b = await p.evaluate(t => SeatView._ed.tpl.blocks.findIndex(B => B._t === t), t); await deskOf(b, 0); }
  ok(await ed(() => SeatView._ed.tpl.blocks.map(B => B._t).join()) === '3,1,0,2,4,5,6' && /^3班にする班/.test(await p.textContent('#edHow')), '班の番号：押した順に1班・2班（残りは元の順）');
  await deskOf(1, 0);
  ok(/^2班にする班/.test(await p.textContent('#edHow')), '班の番号：最後に押した班をもう一度押すと取り消す');
  await p.click('#edNumAuto');
  ok(/付け終わりました/.test(await p.textContent('#edHow')) && await ed(() => { const D = SeatEngine.desks(SeatView._ed.tpl, 'row'), y = b => Math.min(...D.filter(d => d.b === b).map(d => d.y)); return y(0) <= y(ids_() - 1); function ids_() { return SeatView._ed.tpl.blocks.length; } }), '班の番号：左前から順に');
  await ed(() => SeatView._ed.tpl.blocks.forEach(B => { delete B._t; }));
  await p.click('#edForm [data-v=group]');
  await p.screenshot({ path: path.join(OUT, 'seat-edit.png') });
  ok(await p.evaluate(() => !SeatEngine.overlaps(SeatEngine.desks(SeatEngine.preset('標準', 30), 'group')).length && !SeatEngine.overlaps(SeatEngine.desks(SeatEngine.preset('コの字', 30), 'group')).length), '元からある形では、重なりを出さない');
  await p.fill('#edName', '理科室');
  await p.click('#edSave');
  await p.waitForFunction(() => /保存しました/.test(document.getElementById('edMsg').textContent));
  ok(G.appData_().seats.tpls.map(t => t.name).join() === '理科室', '型を保存：「席の型」シートに残る');
  await p.click('#edBack');
  ok(await p.getAttribute('#seTpl [aria-checked=true]', 'data-t') === '理科室', '席替えに戻ると、保存した型を使う');
  // 上限（9つ）：断って知らせ、消すと作れる
  ok(await p.isDisabled('#seStage [data-tn=make]') === (await p.evaluate(() => SeatView._st.cands.filter(c => !c.parent).length >= 9)), '案は9つまで');
  for (let i = 0; i < 3; i++) { await p.click('#seStage [data-tn^=p]:not([data-tn^=pa]) >> nth=0'); await p.click('#seDel'); }
  await p.click('#seStage [data-tn=make]'); await p.waitForFunction(() => !SeatView._st.making && SeatView._st.cands[SeatView._st.ci].tpl.name === '理科室');
  await p.click('#seOpen');
  ok(await p.locator('#seSvg g.dk').count() === 29 && await p.locator('#seSvg g.bno').count() === 7, '保存した型で席を作る（机29・班の番号7つ。3人・5人の班あり）');
  // 前の席：日付を先に。空の図に、机を押して児童を入れる
  await p.click('#seBack'); await p.click('#seStage [data-tn=past]');
  ok(await foot() === '空の席の図を開く' && await p.isDisabled('#seManual'), '前の席：日付を選ぶまで進めない');
  await p.fill('#sePastDate', '2026-05-11'); await p.selectOption('#sePastTpl', '標準');
  await p.click('#seManual');
  ok(await foot() === '5月11日の席として記録' && await p.locator('#seKids button').count() === NK && await p.isHidden('#seIssBox'), '前の席：空の図と、まだ入っていない児童の一覧。ボタンに日付：' + await foot());
  await p.click('#seKids [data-n="3"]'); await p.click('#seKids [data-n="1"]');
  const pre = await p.evaluate(() => { const c = SeatView._st.cands[SeatView._st.ci], T = SeatEngine.table(c.tpl); return [3, 1].map(n => { const i = c.seats.indexOf(n); return T.tr[i] + '-' + T.tc[i]; }).join() + '/' + SeatView._st.pick; });
  ok(/^0-0,0-1\/\d+$/.test(pre), '前の席：左前から次の机へ進む：' + pre);
  await p.click('#seSvg g.dk[data-i="0"]'); await p.click('#seOut');
  ok(await p.locator('#seKids button').count() === NK - 1, '前の席：席から外すと一覧に戻る');
  await p.click('#seKids [data-n="3"]'); for (let i = 0; i < NK - 2; i++) await p.click('#seKids button >> nth=0');
  ok(await p.evaluate(() => { const c = SeatView._st.cands[SeatView._st.ci]; return new Set(c.seats.filter(Boolean)).size; }) === NK && await p.locator('#seKids').count() === 0, '前の席：全員入る');
  await p.screenshot({ path: path.join(OUT, 'seat-past.png') });
  await p.click('#seSave'); await p.waitForFunction(() => SeatView._st.node === 'hist');
  ok(/2026\/05\/11/.test(await p.textContent('#seHist')) && await foot() === '＋ 前の席を入れる' && !(await p.evaluate(() => SeatView._st.cands.some(c => c.past))), '前の席：その日の記録になり、続けて入れられる');
  await p.click('#sePastMore'); await p.fill('#sePastDate', '2026-06-08'); await p.fill('#sePasteText', tsv);
  ok(await foot() === 'この席を開く', '前の席：Excel の表を貼ると、ボタンが替わる');
  await p.click('#sePasteGo');
  ok(await foot() === '6月8日の席として記録', '前の席：貼った席も、選んだ日で記録する');
  await p.click('#seSave'); await p.waitForFunction(() => SeatView._st.node === 'hist');
  {
  // 男女の席：決める → 案が必ず守る → 左右対称に移す
  const book = G.__created[0].__book; for (let i = 0; i < NK; i++) book['名簿'].put(i + 2, 5, i % 2 ? '女' : '男');
  G.apiSetRoster(Array.from({ length: NK }, (_, i) => (i + 1) + '\t' + SEI[i] + ' ' + MEI[i % MEI.length]).join('\n'), '1学期');   // 貼り直しても性別は残る（この環境が持つ前の名簿も捨てる）
  await p.evaluate(() => { SeatView._st.cands = []; }); await p.click('text=読み直す'); await p.waitForTimeout(500);
  await p.click('.ap-tabs [data-tab=seat]'); await p.click('[data-tn=form]'); await p.click('#seTpl [data-t="標準"]');
  await p.selectOption('#seCols', '5'); await p.selectOption('#seRows', '4');
  ok(/机 20／児童 22人。2席足りない/.test(await p.textContent('#seGridNote')), '列と行：足りない席の数を、作る前に出す');
  await p.selectOption('#seRows', '5'); await p.click('#seGridMake'); await p.waitForFunction(() => SeatView._st.tpl === '5列×5行');
  ok(await p.getAttribute('#seTpl [data-t="5列×5行"]', 'aria-checked') === 'true' && G.readSeats_().tpls.some(t => t.name === '5列×5行'), '列と行：1押しで形ができ、選ばれる');
  await p.click('#seGridMake'); ok(/もうある/.test(await p.textContent('#seGridNote')), '列と行：同じ名前の形は作り直さない');
  await p.click('#seTpl [data-t="標準"]');
  ok(await p.isDisabled('#seSexFlip'), '男女の席：決めていない形では、左右対称に移すを押せない');
  await p.click('#seSexEdit'); await p.click('#edSexPair');
  const sexv = () => p.evaluate(() => SeatEngine.sexSeats(SeatView._ed.tpl).join(''));
  // 黒板と机の並びの中央がそろう（元からある3つの形）
  for (const t of ['標準', 'コの字', '黒板向き']) {
    await p.selectOption('#edFrom', t); await p.click('#edMode [data-v=sex]');
    const c = await p.evaluate(() => { const r = e => e.getBoundingClientRect(), b = r(document.querySelector('#seSvg .board rect')), d = [...document.querySelectorAll('#seSvg g.dk rect')].map(r), v = r(document.getElementById('seSvg')); return [b.left + b.width / 2, (Math.min(...d.map(q => q.left)) + Math.max(...d.map(q => q.right))) / 2, v.left + v.width / 2].map(x => Math.round(x)); });
    ok(Math.abs(c[0] - c[1]) <= 1 && Math.abs(c[0] - c[2]) <= 1, '形を直す：黒板・机の並び・図の中央がそろう（' + t + '）：' + c.join());
  }
  await p.selectOption('#edFrom', '標準'); await p.fill('#edName', '標準（男女の席）'); await p.click('#edMode [data-v=sex]'); await p.click('#edSexPair');
  const s0 = await sexv(); await p.click('#edSexFlip'); const s1 = await sexv(); await p.click('#edSexFlip');
  ok(/^(MF)+$/.test(s0) && /^(FM)+$/.test(s1) && await sexv() === s0, '男女の席：隣どうし・左右対称に移す・戻す：' + s0 + ' ' + s1);
  await p.click('#seSvg g.dk[data-i="0"]'); const s2 = await sexv(); await p.click('#edBrush [data-v=F]');
  const c0 = await p.locator('#seSvg g.dk[data-i="0"] rect').boundingBox(), c1 = await p.locator('#seSvg g.dk[data-i="1"] rect').boundingBox();
  await p.mouse.move(c0.x + 10, c0.y + 15); await p.mouse.down(); await p.mouse.move(c1.x + 20, c1.y + 15, { steps: 6 }); await p.mouse.up();
  const s3 = await p.evaluate(() => SeatEngine.sexSeats(SeatView._ed.tpl).slice(0, 3).join());
  ok(s2.length === s0.length - 1 && s3 === 'F,F,M', '男女の席：押すと消え、なぞると続けて付く：' + s3);
  await p.click('#edSexPair'); await p.screenshot({ path: path.join(OUT, 'seat-sex.png') });
  await p.click('#edSave'); await p.waitForFunction(() => /保存しました/.test(document.getElementById('edMsg').textContent));
  ok(typeof G.readSeats_().tpls.find(x => x.name === '標準（男女の席）').data.bx === 'number', '形を直す：黒板の場所も形と一緒に残る');
  await p.click('#edBack'); await p.click('#seSexFlip'); await p.waitForFunction(() => /左右対称に移しました/.test(document.getElementById('seSexNote').textContent));
  const td = G.readSeats_().tpls.find(x => x.name === '標準（男女の席）');
  ok(!!td && await p.evaluate(d => SeatView._st.tpl === '標準（男女の席）' && SeatEngine.sexSeats(d).join('').startsWith('FMFM'), JSON.parse(JSON.stringify(td.data))), '男女の席：名前は書かなくてよい。全体図の1押しで左右対称に移して保存');
  await p.click('#seFoot #seNextCond'); await p.click('#seMake'); await p.waitForFunction(() => SeatView._st.cands.length === 3 && !SeatView._st.making);
  ok(await p.evaluate(() => SeatView._st.cands.every(c => { const v = SeatEngine.sexSeats(c.tpl); return c.seats.every((n, i) => !n || !v[i] || (n % 2 ? 'M' : 'F') === v[i]); })), '男女の席：3つの案とも、全員が決めた席に入る');
  // 席替えから外す：案・机の数から抜け、記録と名簿は残る
  await p.click('[data-tn=cond]'); await p.selectOption('#seOutAdd', '5'); await p.waitForFunction(() => document.querySelectorAll('#seOutList button').length === 1);
  const o5 = await p.evaluate(() => [SeatView._st.cands.length, document.querySelector('#seTr [data-n="5"]') ? 1 : 0].join()) + ',' + G.appData_().per['1学期'].entry.kids.length;
  await p.click('#seTraits'); ok(await p.locator('#seTr [data-n="5"]').count() === 0, '外す：名簿表からも抜ける'); await p.click('#trBack');
  ok(/^0,[01],/.test(o5) && o5.endsWith(',' + NK), '外す：開いている案を閉じ、条件の一覧から抜け、名簿には残る：' + o5);
  await p.click('#seMake'); await p.waitForFunction(() => SeatView._st.cands.length === 3 && !SeatView._st.making);
  ok(await p.evaluate(nk => SeatView._st.cands.every(c => c.seats.indexOf(5) < 0 && c.seats.filter(Boolean).length === nk - 1), NK), '外す：案に入らない');
  await p.click('[data-tn=hist]'); await p.click('#seHist button >> nth=0');
  ok(await p.evaluate(() => { const v = SeatView._st.view; return !!v && v.seats.indexOf(5) >= 0 && !/記録の位置/.test(v.tpl.name); }), '外す：前の席の記録には残り、元の形で描く');
  // 離す組：席の条件から、担任の観察に足す・消す
  await p.click('#seBack'); await p.click('[data-tn=cond]'); const n0 = await p.locator('#seSepList button').count();
  await p.click('[data-sep="犬猿"]'); ok(/違う2人/.test(await p.textContent('#seSepMsg')), '離す組：2人を選ぶ前は、選ぶように出す');
  await p.selectOption('#seSepA', '12'); await p.selectOption('#seSepB', '14'); await p.screenshot({ path: path.join(OUT, 'seat-sep.png') });
  await p.click('[data-sep="犬猿"]'); await p.waitForFunction(n => document.querySelectorAll('#seSepList button').length === n + 1, n0);
  ok(G.appData_().per['1学期'].obs.some(o => o.a === 12 && o.b === 14 && o.kind === '犬猿'), '離す組：関係図の「担任の観察」と同じ記録に入る');
  await p.click('#seSepList button:has-text("12")'); await p.waitForFunction(n => document.querySelectorAll('#seSepList button').length === n, n0);
  }
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

/* ---------- 学期を替えても、図表の位置・部品の大きさが動かない（転出・注意のある学期とない学期） ---------- */
{
  const G = loadCode({ sheets: {}, central: {} });
  G.apiCreateSheet();
  G.apiSetRoster(SEI.map((s, i) => (i + 1) + '\t' + s + ' ' + MEI[i % 10]).join('\n'), '1学期');
  G.apiAddTerm('2学期');
  ['1学期', '2学期'].forEach(t => { for (let a = 1; a <= 29; a++) { if (t === '2学期' && a % 7 === 0) continue; G.saveNomination(t, a, 'named', [a % 29 + 1]); } });
  G.apiTransferOut(3, '2学期');
  const file = page('App.html', G.jsonForHtml_(G.appData_()));
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => localStorage.clear());
  await p.goto('file://' + file);
  const box = (sel) => p.$eval(sel, e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); });
  const at = async (term) => {
    await p.click(`#apTerm [data-v="${term}"]`);
    const o = {};
    await p.click('.ap-tabs [data-tab=entry]'); o.entry = await box('#grid [data-n="4"]'); o.slot = await p.locator('#grid .et-kid.is-out').count();
    await p.click('.ap-tabs [data-tab=rank]'); o.rank = await box('#rankBox'); o.warn = (await p.textContent('#rankWarn')).length > 0;
    await p.click('.ap-tabs [data-tab=matrix]'); o.mx = await box('#mxBox tbody tr:nth-child(4) th'); o.mxSlot = await p.locator('#mxBox tbody th.xo').count();
    await p.click('.ap-tabs [data-tab=socio]'); o.legend = await box('#legend');
    await p.click('.ap-tabs [data-tab=more]'); await p.click('#anSub [data-v=plot]'); o.plot = await box('#anSvg');
    return o;
  };
  const a = await at('1学期'), b = await at('2学期');
  ok(!a.warn && b.warn, '注意：2学期にだけある（指名の行が無い）');
  ok(a.rank === b.rank, '順位：注意の有無で表の位置・大きさが動かない ' + a.rank + ' / ' + b.rank);
  ok(a.entry === b.entry && b.slot === 1, '入力：転出した3番の場所は「在籍外」で残り、4番の位置が動かない');
  ok(a.mx === b.mx && b.mxSlot === 1, '行列：転出した3番の行は灰色で残り、4番の行が動かない');
  ok(a.legend === b.legend, '関係図：右の凡例の位置が動かない（被指名ゼロの名前は説明の欄へ）');
  ok(a.plot === b.plot, '散布図：図の大きさが動かない');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

/* ---------- 年度の切り替え：過年度は見るだけ ---------- */
{
  const b = book(); b['設定'] = [['学期', '最大出席番号', '除外番号'], ['2学期', 29, ''], ['3学期', 29, '']];
  const G = loadCode({ sheets: b, central: { userProps: { SOCIO_SS_ID: 'SSID' }, sheetName: 'ソシオメトリ分析（2020年度）' } });
  G.apiLoad(); G.apiCreateSheet(); G.apiSetRoster('1\t今 一子\n2\t今 二子', '1学期');
  const file = page('App.html', G.jsonForHtml_(G.appData_())), ctx = await browser.newContext({ viewport: { width: 1366, height: 650 } }), p = await ctx.newPage(), errs = [], sent = []; p.on('pageerror', e => errs.push(e.message));
  await p.exposeFunction('__srv', (name, args) => { sent.push(name); G.SS_CACHE_ = null; G.vmReset && G.vmReset(); return JSON.parse(JSON.stringify(G[name](...args))); });
  await p.addInitScript(() => { const mk = () => { let ok = () => {}, ng = () => {}; const r = { withSuccessHandler(f) { ok = f; return r; }, withFailureHandler(f) { ng = f; return r; } }; ['apiLoad', 'apiPast', 'apiSetObs', 'saveNomination'].forEach(n => { r[n] = (...a) => setTimeout(() => window.__srv(n, a).then(ok, e => ng(e)), 10); }); return r; }; window.google = { script: { get run() { return mk(); } } }; });
  await p.goto('file://' + file);
  ok(await p.locator('#apYear').isVisible() && await p.locator('#apPast').isHidden() && await p.locator('#apNow').isHidden() && await p.$$eval('#apYear option', o => o.length) === 2, '年度：前の年度のシートがあれば、上の段で選べる');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '年度：今年度の画面でも、上の段がはみ出さない'); await p.screenshot({ path: path.join(OUT, 'now.png') });
  await p.selectOption('#apYear', '2020'); await p.waitForFunction(() => document.body.classList.contains('past'));
  ok(await p.locator('#apPast').isVisible() && await p.locator('#apNow').isVisible() && await p.locator('#vSocio').isVisible(), '年度：過年度と分かる帯になり、関係図が出る');
  ok(await p.locator('[data-tab=entry]').isHidden() && await p.locator('[data-tab=setting]').isHidden() && await p.locator('[data-tab=seat]').isHidden() && await p.locator('#apGuide').isHidden(), '年度：過年度では、直す画面を出さない');
  await p.click('.ap-tabs [data-tab=rank]'); ok(/佐藤 健太/.test(await p.textContent('#rankBox')) && !/今 一子/.test(await p.textContent('#rankBox')), '年度：順位は前の年度の児童');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '年度：上の段が画面からはみ出さない');
  await p.screenshot({ path: path.join(OUT, 'past.png') });
  await p.click('#apReload'); await p.waitForFunction(() => /に読み込み/.test(document.getElementById('apStatus').textContent)); ok(sent.every(n => n === 'apiPast'), '年度：過年度の間は、過年度を読む口だけを呼ぶ ' + sent.join());
  await p.screenshot({ path: path.join(OUT, 'past.png') });
  const id = G.__created[0].getId(); ok(G.__userProps.SOCIO_SS_ID === id, '年度：使うシートは替わらない');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await ctx.close();
}

await browser.close();
console.log(fails ? `\n${fails} 件 NG` : '\nすべて ok', '（画面の写し：' + OUT + '）');
process.exit(fails ? 1 : 0);
