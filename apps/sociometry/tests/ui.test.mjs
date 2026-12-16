// 画面のテスト（Playwright）。 node apps/sociometry/tests/ui.test.mjs
// 入力画面（Entry）と関係図（Sociogram）に、Code.gs が作る材料を入れて動かす。google.script.run は模擬
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { loadCode, read } from './gas-env.mjs';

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
  fs.writeFileSync(f, read(file).replace('<?!= payload ?>', payload));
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
  const file = page('Sociogram.html', G.jsonForHtml_({ ver: 2, term: '3学期', R: m.R, nodes, edges, cliques: cq.cliques, pairs: cq.pairs, multi: cq.multi, chained: cq.chained, bridges: cq.bridges }));
  const ctx = await browser.newContext({ viewport: { width: 920, height: 680 } }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + file);
  ok(/在籍6（未回答1）/.test(await p.textContent('#stat')), '上の要約に未回答の数');
  ok(/■ 未回答.*\n  6 渡辺 結衣/.test(await p.textContent('#panel')), '下のパネルに未回答の児童');
  ok(await p.locator('circle.node[stroke-dasharray]').count() === 1, '未回答の児童の丸は点線の縁');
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

await browser.close();
console.log(fails ? `\n${fails} 件 NG` : '\nすべて ok', '（画面の写し：' + OUT + '）');
process.exit(fails ? 1 : 0);
