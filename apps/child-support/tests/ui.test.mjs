// 画面の確かめ（Playwright）。dist/demo.html を開き、主な流れを操作する。
//   node apps/child-support/tests/ui.test.mjs
// Playwright が無い環境では何もせずに終わる。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'demo.html');
let chromium;
try {
  const req = createRequire(import.meta.url);
  let mod;
  try { mod = req('playwright'); } catch { mod = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
  chromium = mod.chromium;
} catch { console.log('Playwright が無いので画面の確かめを飛ばします'); process.exit(0); }

const exe = fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {};
const browser = await chromium.launch(exe);
// 名簿のロックは初めはロック中。試験では、ロックの操作を確かめる所以外はロックを外して始める
const newPage = async (o) => { const pg = await browser.newPage(o); await pg.addInitScript(() => { try { if (localStorage.getItem('classSplit.rosterLock') == null) localStorage.setItem('classSplit.rosterLock', '0'); } catch (e) { } }); return pg; };
// 畳んだメニュー（名簿の管理 ▾・その他 ▾）の中の項目は、メニューを開いてから押す
const mclick = async (p, sel) => { const el = p.locator(sel).first(); if (!(await el.isVisible())) { const id = await p.evaluate(s => { const e = document.querySelector(s), dd = e && e.closest('.ddm'); return dd ? dd.querySelector('[data-dd]').dataset.dd : ''; }, sel); if (id) { await p.click('[data-dd="' + id + '"]'); await el.waitFor({ state: 'visible', timeout: 5000 }); } } await el.click(); };
let fails = 0;
const C_STEP1 = '管理職に報告した。';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'NG   ') + m); if (!c) fails++; };
// クラス分けに入る：案がまだ無ければ、設定の窓で作り、並べる動きを飛ばす
// 決定：仮決めの案だけ決定できる。盤面から全体図に戻り、開いていた案を仮決めにして「決定する…」
const adoptDecide = async (p) => {
  await p.click('#totree'); await p.waitForSelector('.tree #tadopt'); await p.click('#tadopt');
  await p.waitForFunction(() => !document.body.classList.contains('busywait'));
  await p.click('#tdecide');
};
// メニューへ：クラス分けの盤面は「← 全体図」から全体図へ戻り、全体図の「← n年」でメニューへ
const toMenu = async (p) => { if (await p.locator('#totree:visible').count()) { await p.click('#totree'); await p.waitForSelector('.tree'); } await p.click('[data-go="menu"]:visible'); };
const intoSplit = async (p) => {
  await p.waitForSelector('.board .chip, .tree');
  if (await p.locator('.tree').count()) { // 全体図：案が無ければ作り、最初の案の「修正する」で盤面へ
    if (!(await p.locator('.tree [data-tn^="p"]').count())) { if (!(await p.locator('.tree [data-tn^="n"]').count())) { if (!(await p.locator('.tree [data-tn^="a"]').count())) await p.click('.tree [data-tn="rule"]'); await p.click('.tree [data-tn^="a"]'); await p.fill('#tnm', '基本'); await p.keyboard.press('Enter'); } await p.click('.tree [data-tn^="n"]'); await p.waitForSelector('.tree [data-tn^="p"]'); }
    await p.waitForFunction(() => !document.body.classList.contains('busywait'));
    await p.click('.tree [data-tn^="p"]'); await p.click('#tedit'); await p.waitForSelector('.board .chip');
  }
  await p.waitForFunction(() => !document.body.classList.contains('busywait')); // 作った案の保存が終わるまで待つ
};

for (const [w, h] of [[1366, 768], [1920, 1080]]) {
  const p = await newPage({ viewport: { width: w, height: h } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST);
  await p.waitForSelector('.gbtn');
  ok(await p.locator('.gbtn').count() === 7, `${w}x${h} メニューに新1年と6学年`);
  await p.click('[data-g="6"]');
  ok(await p.locator('[data-go="split"]').count() === 0, `${w}x${h} 6年を選ぶと「クラス分けをする」が出ない`);
  await p.click('[data-g="4"]');

  // クラス分け：全員が1画面に収まる
  await p.click('[data-go="split"]');
  await intoSplit(p);
  const fit = await p.evaluate(() => {
    const ch = [...document.querySelectorAll('.board .chip')];
    return { n: ch.length, vis: ch.filter(c => { const r = c.getBoundingClientRect(); return r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5; }).length };
  });
  ok(fit.n > 0 && fit.vis === fit.n, `${w}x${h} 全員（${fit.n}人）が1画面に収まる（見えている ${fit.vis}人）`);

  // 字形：中国語のフォントで描かれた文字が無いこと（端末に入っている日本語フォントが使われる）
  {
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const sel = ['.tab', '.head', '.board .chip .nm', '.legend', '.bar .btn', '.bs .b em'];
    const used = new Set();
    for (const q of sel) {
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: q });
      for (const id of nodeIds.slice(0, 20)) {
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: id });
        fonts.forEach(f => used.add(f.familyName));
      }
    }
    const zh = [...used].filter(f => /WenQuanYi|Zen Hei|SimSun|SimHei|YaHei|PingFang|Heiti|CJK (SC|TC|HK|KR)|Sans (SC|TC)|Unifont|Droid Sans Fallback/i.test(f));
    ok(zh.length === 0, `${w}x${h} 中国語のフォントを使っていない（使用：${[...used].join('、')}）`);
  }

  // 軽さ：児童を選ぶ操作は盤面を作り直さない（選択の印だけ書き換える）
  const selMs = await p.evaluate(async () => {
    const before = document.querySelector('.board .chip'), t0 = performance.now();
    before.click();
    await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
    const same = document.querySelector('.board .chip') === before;
    before.click();
    return same ? performance.now() - t0 : -1;
  });
  ok(selMs >= 0 && selMs < 100, `${w}x${h} 選ぶ操作は盤面を作り直さず ${Math.round(selMs)}ms`);

  // 案を作る：G → Enter で前回の設定のまま作る。名前に方針が付く
  const before = await p.locator('.tab[data-p]').count();
  await p.keyboard.press('g'); await p.waitForSelector('.tpanel #tmk'); // 盤面の「案を作る」は全体図の作り方の欄を開く
  await p.click('.tpanel .tw2 > summary >> nth=0'); await p.click('[data-mw="k4:3"]'); await p.click('#tmk');
  await p.waitForFunction(() => !document.body.classList.contains('busywait'));
  await p.click('#tedit'); await p.waitForSelector('.board .chip');
  await p.waitForFunction(n => document.querySelectorAll('.tab[data-p]').length === n + 1, before);
  const name = await p.locator('.tab[data-p]').last().getAttribute('title'), lab = (await p.locator('.tab[data-p]').last().textContent()).trim();
  ok(/保の分散重視/.test(name), `${w}x${h} 案の名前に方針が付く（カーソルで出る）：${name.trim().slice(0, 30)}`);
  ok(/^(原案|調整)[A-Z]/.test(lab) && /違反 \d+・偏り△ \d+/.test(name), `${w}x${h} タブは「原案A」「調整C」だけで、違反の数はカーソルで出る：${lab}`);

  // 入れ替え：2人を選ぶと確認の枠、Enterで実行、Ctrl+Zで戻る
  const pair = await p.evaluate(() => {
    const S = App.screens.split.state(), asg = S.plans[S.active].asg;
    // 特別支援学級の児童は盤面のカードではなく別の欄に出るので選ばない（選ぶとカードが見つからず止まる。案によって時々起きていた）
    const ok1 = i => !S.ctx.SP[i] && Engine.nearGroup(S.ctx, asg, i).length === 1 && !S.ctx.relOf[i].length;
    const a = [...asg.keys()].find(ok1);
    const b = [...asg.keys()].find(i => asg[i] !== asg[a] && ok1(i));
    return [a, b, asg[a], asg[b]];
  });
  await p.click(`.board .chip[data-i="${pair[0]}"]`);
  await p.click(`.board .chip[data-i="${pair[1]}"]`);
  ok(await p.locator('.dlg h2', { hasText: '入れ替えますか？' }).count() === 1, `${w}x${h} 入れ替えの確認の枠`);
  await p.keyboard.press('Enter');
  const swapped = await p.evaluate(([a, b]) => { const S = App.screens.split.state(), q = S.plans[S.active].asg; return [q[a], q[b]]; }, pair);
  ok(swapped[0] === pair[3] && swapped[1] === pair[2], `${w}x${h} 入れ替わった`);
  { const sent0 = await p.evaluate(() => { window.__plansSent = 0; const pf = App.pf(), f = pf.savePlans; pf.savePlans = function () { window.__plansSent++; return f.apply(pf, arguments); }; return 0; });
    ok(/保存(する)?（\d+件）/.test(await p.textContent('#ssave')) && await p.evaluate(() => window.__plansSent) === 0, `${w}x${h} 盤面を動かしても送らず、帯の「保存する」にためる`);
    await p.click('#ssave'); await p.waitForFunction(() => /保存済み/.test(document.getElementById('ssave').textContent) && !document.getElementById('busy'));
    ok(await p.evaluate(() => window.__plansSent) === 1, `${w}x${h} 「保存」で案を1回送る`); }
  await p.keyboard.press('Control+z');
  const back = await p.evaluate(([a]) => { const S = App.screens.split.state(); return S.plans[S.active].asg[a]; }, pair);
  ok(back === pair[2], `${w}x${h} Ctrl+Z で戻る`);

  // 比較タブ
  await p.keyboard.press('0');
  ok(await p.locator('table.cmp').count() === 1, `${w}x${h} 比較の表`);

  // 名簿：年度タブ・児童の経年の記録
  await toMenu(p); ok(await p.locator('.gbtn').count() > 0, 'メニューへ戻ると、待たずにすぐメニューが出る（前に読んだ一覧で描く）');
  await p.waitForSelector('.gbtn'); await p.waitForFunction(() => !document.getElementById('busy')); ok(true, '移動中の表示は読み終えると消える');
  await p.click('[data-g="6"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('table.r');
  ok(await p.locator('#main .rbar').count() === 1 && await p.locator('#rmore').count() === 0 && await p.locator('#rfy').count() === 1, `${w}x${h} 「その他」の窓は無く、年度・全校の事案・絞り込みは上の帯`);
  ok(await p.locator('#rfy option').count() === 6, `${w}x${h} 6年は6年度分の名簿（年度の選択）`);
  ok(await p.locator('#onlyIncB').count() === 0 && /^\d{4}$/.test((await p.locator('#rfy option').first().textContent()).trim()), `${w}x${h} 事案で絞るボタンは無く（事案数の見出しで並べる）、年度は「2026」の形`);
  // 見出しを押した順に優先：性別（1回目＝男が先、2回目＝女が先）→ 名前（よみ）
  await p.click('th[data-csort="sex"]'); await p.click('th[data-csort="sex"]'); await p.click('th[data-csort="kana"]');
  const sx = await p.locator('td.sxc .sx').allTextContents(), fN = sx.filter(x => x === '女').length;
  ok(sx.slice(0, fN).every(x => x === '女') && fN > 0 && fN < sx.length, `${w}x${h} 見出しの性別を2回押すと女が先`);
  ok(await p.locator('th[data-csort="sex"] .sa b').textContent() === '1' && await p.locator('th[data-csort="kana"] .sa b').textContent() === '2', `${w}x${h} 押した順に第一・第二の印`);
  ok(await p.locator('#main .state', { hasText: '並び順' }).count() === 1, `${w}x${h} 並び順を変えると帯に出る`);
  await p.click('#unorder');
  ok(await p.locator('#main .state').count() === 0 && (await p.locator('td.nm').first().evaluate(e => e.closest('tr').cells[0].textContent)) === '1', `${w}x${h} 戻すで番号順`);
  { const v = await p.locator('#rfy option').last().getAttribute('value'); await p.selectOption('#rfy', v); }
  ok(await p.locator('#main .state', { hasText: '見るだけ' }).count() === 1 && await p.locator('table.r.ro').count() === 1, `${w}x${h} 過去の年度を選ぶと、帯に「見るだけ」が出る`);
  await p.locator('#main .state .btn').click();
  ok(await p.locator('table.r.ro').count() === 0, `${w}x${h} 戻るで編集できる年度に戻る`);
  await p.locator('td.nm').first().click();
  ok(await p.locator('.kidpop table.h tbody tr').count() === 6, `${w}x${h} 名前を押すと窓が開き、経年の記録が6行`);
  ok(await p.locator('.kidpop table.h th.hm').count() === 1, `${w}x${h} 経年の記録に備考の列`);
  await p.keyboard.press('Escape');
  ok(await p.locator('.kidpop').count() === 0, `${w}x${h} Escで窓を閉じる`);
  const cell = p.locator('td.cell').first();
  const v0 = await cell.innerHTML();
  await cell.click();
  ok((await p.locator('td.cell').first().innerHTML()) !== v0, `${w}x${h} 配慮項目のマスを押すと値が変わる`);
  await p.waitForFunction(() => document.getElementById('save').textContent === '保存済み');
  ok(true, `${w}x${h} 保存済みと表示`);

  // ＋のアイコンにしても行の高さ・列の幅が変わらない
  const k1 = p.locator('td.cell[data-k="k1"]').nth(2);
  const box = async () => p.evaluate(() => { const t = document.querySelector('table.r'); return [t.getBoundingClientRect().width, t.querySelector('tbody tr:nth-child(3)').getBoundingClientRect().height]; });
  const b0 = await box(), seen = new Set();
  for (let n = 0; n < 3; n++) { await p.locator('td.cell[data-k="k1"]').nth(2).click(); seen.add(await p.locator('td.cell[data-k="k1"]').nth(2).evaluate(c => { const b = c.querySelector('.b'); return b && b.getAttribute('data-lv'); })); const b = await box(); ok(Math.abs(b[0] - b0[0]) < .5 && Math.abs(b[1] - b0[1]) < .5, `${w}x${h} 程度${n + 1}回目でも表の幅・行の高さが同じ（${b} / ${b0}）`); }
  ok(seen.has('2'), `${w}x${h} ＋のアイコンを通った`);
  ok((await p.locator('th.spc').boundingBox()).width < 45, `${w}x${h} 特支の列は細い`);

  // 名簿からつける・離すを足す
  const first = await p.locator('td.nm').first().getAttribute('data-kid');
  const corner = async loc => { const q = await loc.boundingBox(); await p.mouse.click(q.x + q.width - 4, q.y + q.height - 4); };
  await corner(p.locator('td.pr').first());
  ok(await p.locator('.dlg[aria-label="つける・離す"] [data-padd="far:0"]').count() === 1, `${w}x${h} つける・離すの枠を押すと、その児童の窓が開く`);
  await p.click('[data-padd="far:0"]');
  const pq = await p.$('#pq'); await p.keyboard.type('あ');
  ok(await pq.evaluate(e => e.isConnected && document.activeElement === e), `${w}x${h} 相手の検索欄は打つたびに作り直さない（日本語入力が切れない）`);
  await p.fill('#pq', await p.locator('td.nm').nth(1).evaluate(e => (e.querySelector('.nmt') || e).textContent.slice(0, 2)));
  await p.locator('[data-pfb]:not([data-pfb=""])').first().click();
  await p.fill('#pmemo2', '休み時間に言い合いが続く');
  await p.click('[data-ptag="担任判断"]');
  const np = await p.evaluate(() => App.st.data.pairs.length);
  await p.click('[data-psave]');
  await p.waitForFunction(n => App.st.data.pairs.length > n, np);
  ok(await p.evaluate(id => App.st.data.pairs.some(q => q.a === id && q.memo === '休み時間に言い合いが続く' && q.tags.indexOf('担任判断') >= 0 && q.since === App.st.data.grade), first), `${w}x${h} 経緯・理由・何年生からが付いて保存される`);
  ok(await p.locator('.dlg [data-popen]').count() >= 1, `${w}x${h} 窓に相手のカードが出る`);
  await p.locator('.dlg [data-popen]').last().click();
  ok((await p.locator('.dlg .pdet').innerText()).indexOf('休み時間に言い合いが続く') >= 0, `${w}x${h} カードを押すと経緯が出る`);
  await p.keyboard.press('Escape');
  ok(await p.locator(`td.pr .prm`).count() >= 2, `${w}x${h} 表に印が出る`);

  // 備考
  await p.locator('td.memo').first().click();
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'mtx'), `${w}x${h} 備考の欄を押すと窓が開き、すぐ書ける`);
  await p.selectOption('[data-mpick="1"]', '優しい');
  ok((await p.inputValue('#mtx')).indexOf('優しい') >= 0, `${w}x${h} 定型の言葉を選ぶと入る`);
  await p.fill('#mtx', '');
  await p.fill('#mtx', '給食当番は前半'); await p.keyboard.press('Control+Enter');
  await p.waitForFunction(() => document.getElementById('save').textContent === '保存済み');
  ok((await p.locator('td.memo').first().textContent()) === '給食当番は前半', `${w}x${h} 備考を書ける`);

  ok(errs.length === 0, `${w}x${h} 画面のエラーなし ${errs.join(' / ')}`);
  await p.close();
}

// 上限（5年＝4学級×36人＝144人）でも1366x768に収まる
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="5"]'); await p.click('[data-go="split"]'); await intoSplit(p);
  // 特別支援学級の児童は盤面の上の別の欄（.spstrip）に並ぶ。両方を合わせて144人
  const r = await p.evaluate(() => { const ch = [...document.querySelectorAll('.board .chip, .spstrip .spk')]; return [ch.length, ch.filter(c => c.getBoundingClientRect().bottom <= innerHeight + .5).length]; });
  ok(r[0] === 144 && r[1] === 144, `144人がすべて1画面に収まる（${r[1]}/${r[0]}）`);
  if (process.env.SHOT_DIR) await p.screenshot({ path: process.env.SHOT_DIR + '/split144.png' });
  await p.close();
}

// つける・離すの窓：離す・離したい・つける・つけたい・組に固定を選べ、事案から候補が出る。候補を押すと欄に入り（離したい・事案による・添えた事案）、保存すると残る
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="5"]'); await p.click('[data-go="split"]'); await intoSplit(p);
  await p.keyboard.press('p'); await p.waitForSelector('.dlg[aria-label="つける・離す"]');
  ok((await p.locator('.dlg .toggles .tg').allTextContents()).join() === '離す,つける,離したい,つけたい,組に固定', 'つける・離すの窓の種類に 離したい・つけたい（強さごとに並ぶ）');
  ok(await p.locator('.dlg .toggles .pq').count() === 2 && await p.locator('.dlg .pqt:visible').count() === 0, '強さごとに「？」が1つずつあり、説明は閉じている');
  await p.locator('.dlg .toggles .pq').nth(1).click();
  ok(await p.locator('.dlg .pqt:visible').count() === 1 && /できれば守る条件。次年度に引き継がない。日常の観察による/.test(await p.locator('.dlg .pqt:visible').textContent()) && await p.locator('.dlg[aria-label="つける・離す"]').count() === 1, '「？」を押すと説明が開く（窓は閉じない）');
  await p.locator('.dlg .toggles .pq').nth(1).click();
  ok(await p.locator('.dlg .pqt:visible').count() === 0, 'もう一度押すと閉じる');
  ok(await p.evaluate(() => { const a = getComputedStyle(document.querySelector('.tg[data-pt="far:0"]')), b = getComputedStyle(document.querySelector('.tg[data-pt="far:1"]')); return a.borderStyle === 'solid' && b.borderStyle === 'dashed' && a.color !== b.color; }), '離したい は点線・灰色の字で、離すと見分けられる');
  const nc = await p.locator('[data-pcand]').count();
  ok(nc >= 1 && nc <= 10, `事案から候補が出る（${nc}組、10組まで）`);
  const want = await p.evaluate(() => { const d = App.st.data, ids = {}; d.years.filter(y => y.fy === d.fy)[0].rows.forEach(r => { ids[r.id] = 1; }); (d.transfers || []).forEach(t => { ids[t.id] = 1; }); return Engine.incPairCands(d.incidents, ids, d.pairs, 1)[0]; });
  await p.locator('[data-pcand]').first().click();
  ok(await p.locator('.toggles .tg[aria-pressed="true"]').textContent() === '離す', '事案の候補は「離す」を選んだ状態で入る（事案や家庭の求めは離す）');
  await p.click('.tg[data-pt="far:1"]');
  const n0 = await p.locator('[data-pdel]').count();
  await p.click('#padd');
  ok(await p.locator('[data-pdel]').count() === n0 + 1 && await p.locator('[data-pcand]').count() === nc - 1 + (nc === 10 ? 1 : 0), '追加すると表に入り、その2人は候補から消える');
  const kb = p.locator('[data-plvc]').last(); ok(await kb.textContent() === '離したい', '表に種類が出る');
  await kb.click(); ok(await p.locator('[data-plvc]').last().textContent() === '離す', '表の種類は押すと 離す・離したい が替わる');
  await p.locator('[data-plvc]').last().click();
  await p.click('#okbtn');
  await p.waitForFunction(() => /つける・離すを保存/.test(document.getElementById('toast').textContent));
  ok(await p.evaluate(w => App.st.data.pairs.some(q => q.t === 'far' && q.a === w.a && q.b === w.b && q.lv === 1 && q.tags.indexOf('事案による') >= 0 && q.incs.length === w.n), want), '保存すると 離したい・理由・添えた事案が残る');
  // 個人票には 離したい・つけたい を出さない（その児童の組の個人票で、相手の名前が無い）
  await toMenu(p); await p.waitForSelector('.gbtn');
  await p.click('[data-g="5"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.pr');
  const ca = await p.evaluate(a => { const d = App.st.data; return d.years.filter(y => y.fy === d.fy)[0].rows.find(r => r.id === a).cls; }, want.a);
  await p.click(`button:has-text("${ca + 1}組（")`); await p.waitForTimeout(300);
  await mclick(p, '#rprint'); await p.waitForSelector('#printbox .pc');
  ok(await p.evaluate(w => { const d = App.st.data, na = d.kids[w.a].name.replace(/\s/g, ''), nb = d.kids[w.b].name.replace(/\s/g, ''); const c = [...document.querySelectorAll('#printbox .pc')].find(e => e.querySelector('.pc-name').textContent.replace(/\s/g, '') === na); return !!c && c.textContent.replace(/\s/g, '').indexOf(nb) < 0; }, want), '個人票に 離したい の相手は出ない');
  await p.click('#pclose');
  ok(errs.length === 0, 'つける・離すの窓：画面のエラーなし ' + errs.join(' / '));
  await p.close();
}

// 設定：項目の名前と頭文字を変えると画面に反映。年度替わりで卒業生を消す
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-go="settings"]'); await p.waitForSelector('[data-aopen="k1"]');
  ok(await p.locator('[data-al="k1"]').count() === 0, '配慮項目は1項目1行で、名前・頭文字は「くわしく」の中');
  await p.click('[data-aopen="k1"]');
  await p.fill('[data-al="k1"]', '学習の支援'); await p.fill('[data-as="k1"]', '援');
  ok(/保存していない変更 2件/.test(await p.textContent('#sxsave')), '右下の帯に保存していない変更の数');
  await p.click('#ssave');
  await p.waitForFunction(() => /設定を保存/.test(document.getElementById('toast').textContent));
  await toMenu(p); await p.click('[data-go="split"]'); await intoSplit(p);
  ok((await p.locator('.legend').textContent()).includes('学習の支援'), '設定した項目の名前が凡例に出る');
  await toMenu(p); await p.click('[data-go="settings"]'); await p.waitForSelector('[data-stab="year"]');
  await p.click('[data-stab="year"]'); await p.waitForSelector('.empty:has-text("候補はありません")');
  ok(await p.locator('[data-keep="5"][aria-pressed="true"]').count() === 1, '残す年数の既定は5年度（昨年度の卒業生は候補に出ない）');
  await p.click('[data-keep="0"]');
  ok(await p.locator('#purge').count() === 0 && /保存していない変更/.test(await p.textContent('.sxdanger')), '残す年数は保存するまで候補に効かず、削除の枠に保存を促す');
  await p.click('#ssave'); await p.waitForSelector('#purge');
  const n = await p.locator('[data-pp]').count();
  const incN = await p.locator('tbody tr').evaluateAll(rs => rs.filter(r => r.cells[5] && r.cells[5].textContent.trim()).length);
  ok(n > 0 && n < 25 && incN === 0, `残さないにしても、事案に関わった児童は候補に出ない：${n}人（全25人）`);
  ok(await p.locator('#purge[disabled]').count() === 1, '初めは誰も選ばれていない');
  await p.check('#pall');
  await p.click('#purge'); await p.fill('#cword', n + '人の記録を消す'); await p.click('[data-act="ok"]');
  await p.waitForSelector('.empty:has-text("候補はありません")');
  ok(true, '消すと候補が無くなる');
  ok(errs.length === 0, '設定の画面のエラーなし ' + errs.join(' / '));
  await p.close();
}

// 決定と取り消し（4年）
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="4"]'); await p.click('[data-go="split"]'); await intoSplit(p);
  ok(await p.locator('#adoptB[aria-pressed="false"]').count() === 1, '初期状態では仮決定されていない');
  await adoptDecide(p);
  await p.fill('#cword', '4年のクラス替えを決定'); await p.click('[data-act="ok"]');
  await p.waitForFunction(() => /来年度の名簿を作成しています/.test(document.body.innerText));
  ok(true, '決定の間は「来年度の名簿を作成しています…」を出す');
  await p.waitForSelector('.decided');
  ok(/来年度の名簿を作りました/.test(await p.textContent('#toast')), '決定し終えたら、来年度の名簿を作ったと知らせる');
  ok(true, '決定すると決定済みの表示');
  { const tt = await p.locator('.decided').getAttribute('title'); ok(tt.includes('A組＝1組') && tt.includes('（仮）'), '決定の直後は組の番号が仮（帯の説明に組の対応）'); }
  {
    const [dl] = await Promise.all([p.waitForEvent('download'), mclick(p, '#xlsOut')]);
    const buf = fs.readFileSync(await dl.path()), txt = buf.toString('utf8');
    ok(buf.slice(0, 2).toString() === 'PK' && txt.includes('生徒管理番号') && txt.includes('仮番号') && txt.includes('>A組<'), '決定した組を Excel（次年度組編成の列）で出せる');
    if (process.env.XLSX_OUT) fs.writeFileSync(process.env.XLSX_OUT, buf);
  }
  await p.click('#cnames'); await p.click('[data-cn="0:2"]'); await p.keyboard.press('Enter');
  await p.waitForSelector('.decided[title*="A組＝2組"]');
  { const tt = await p.locator('.decided').getAttribute('title'); ok(tt.includes('B組＝1組') && !tt.includes('（仮）'), '組の番号を決めると入れ替わり、仮が外れる'); }
  ok(await p.locator('.ncl').first().textContent() === 'A組', 'クラス分けの枠は A組…');
  await toMenu(p); await p.click('[data-go="roster"]'); await p.waitForSelector('table.r');
  ok(await p.locator('#rnames').count() === 1 && !/仮/.test(await p.textContent('#rnames')), '来年度の名簿の帯に「組の番号を決める」（決めた後は仮が外れる）');
  await p.click('#rnames'); await p.click('[data-cn="0:1"]'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => /A組＝1組/.test(document.getElementById('toast').textContent));
  ok(true, '名簿の帯からも組の番号を決められる');
  await toMenu(p); await p.click('[data-go="split"]'); await p.waitForSelector('.decided');
  await p.click('#totree'); await p.waitForSelector('.tree'); await p.click('[data-tn="d"]'); await p.click('#tfix');
  await p.waitForSelector('table.bulk'); ok(await p.locator('table.bulk tr[data-bkr]').count() > 100, '本決定のノードの「来年度の名簿で直す」で、来年度の名簿の一覧表（学年）が開く');
  await p.keyboard.press('Escape');
  await toMenu(p); await p.click('[data-go="roster"]'); await p.waitForSelector('table.r');
  { const fy = await p.evaluate(() => App.st.data.fy); ok(await p.locator('#rfy option[value="' + (fy + 1) + '"]').count() === 1, '名簿に準備中の年度（来年度）が出る'); await p.selectOption('#rfy', String(fy)); }
  ok(await p.locator('table.r.ro').count() === 1, '決定後の今年度は凍結（見るだけ）');
  await toMenu(p); await p.click('[data-go="split"]'); await p.waitForSelector('.decided');
  await p.click('#undoDecide'); await p.fill('#cword', '4年の決定を取り消す'); await p.click('[data-act="ok"]');
  await p.waitForSelector('.tree');
  ok(true, '決定を取り消せる（全体図に戻る）');
  // 事案管理：登録（発覚・経緯・指導の行、いじめの報告書の項目）→ 追記 → 出力のコピー用の表
  await toMenu(p); await p.click('[data-go="incidents"]'); await p.waitForSelector('.iwrap');
  const n0 = await p.locator('.icard').count();
  ok(n0 > 0 && await p.locator('.ilist').count() === 0 && await p.locator('.iassist').count() === 0 && await p.locator('#iadd2nd').count() === 1 && await p.locator('#iq').count() === 1, '初めの画面は新規作成・検索と事案カードだけ（左右の欄は出さない）');
  await p.fill('#iq', 'いじめ');
  ok(await p.locator('.icard').count() < n0 && await p.locator('.icard .itg', { hasText: 'いじめ' }).count() > 0, '検索でカードが絞られ、種別のタグにいじめが出る');
  { // 一覧には要約だけ（本文なし）。記録の本文だけにある言葉は、サーバーで探して見つかる
    const w = await p.evaluate(() => { const x = App.st.data.incidents.find(y => y.lite); if (!x) return null;
      return App.pf().incident(x.id).then(f => { const t = (f.report && f.report.s1.kk[0] || {}).t || ''; return { id: x.id, n: App.st.data.incidents.filter(y => y.lite).length, all: App.st.data.incidents.length, w: t.replace(/[ 　]/g, '').slice(0, 6) }; }); });
    ok(w && w.n === w.all, '学年を開いた時の事案は、すべて要約だけ（関係図・報告書の本文を送らない）');
    if (w && w.w) {
      await p.fill('#iq', w.w);
      await p.waitForFunction(id => !/検索中/.test(document.getElementById('inote').textContent) && !!document.querySelector('.icard[data-isel="' + id + '"]'), w.id, { timeout: 5000 }).catch(() => {});
      ok(await p.locator('.icard[data-isel="' + w.id + '"]').count() === 1, '記録の本文（経緯）にだけある言葉でも見つかる：' + w.w);
    } else ok(false, '経緯のある事案が見本に無い');
  }
  await p.fill('#iq', '');
  { // 事案を開くと本文を1件だけ読み、関係図と記録を出す
    const id = await p.locator('.icard').first().getAttribute('data-isel');
    await p.click('.icard[data-isel="' + id + '"]');
    await p.waitForSelector('#iedit', { timeout: 5000 });
    ok(await p.evaluate(i => !App.st.data.incidents.find(x => x.id === +i).lite, id) && await p.locator('.ipane h3', { hasText: '経緯' }).count() > 0, '事案を開くと本文を読み、記録の欄を出す');
    await p.click('#ihome'); await p.waitForSelector('#iq');
  }
  await p.click('#ihset'); await p.click('[data-hga]'); await p.waitForFunction(n => document.querySelectorAll('.icard').length > n, n0);
  ok(/全学年/.test(await p.textContent('#inote')), '事案の検索の設定で全学年にすると、ほかの学年の事案も出る');
  await p.click('[data-hgr]');
  await p.click('[data-hf="status:open"]');
  ok(await p.locator('.icard').count() > 0 && await p.locator('.icard:not(.ic-open)').count() === 0, '対応の状況で絞れ、カードの枠は状況の色');
  await p.click('[data-hf="status:open"]'); await p.click('[data-hf="levels:f2"]');
  ok(await p.locator('.icard .ib2').count() === await p.locator('.icard').count(), 'いじめの段階を選ぶと、いじめの事案だけに絞る');
  await p.click('[data-hgr]'); await p.keyboard.press('Escape');
  await p.selectOption('#isort', 'imp');
  ok(await p.locator('.icard').first().evaluate(e => e.classList.contains('ic-open')), '重要度で並べると対応中が先');
  ok(await p.locator('.icard em.rc').count() > 0, '加・被の1字を名前の前に出す');
  await p.selectOption('#isort', 'new');
  ok(await p.locator('.icard').count() === n0, 'この学年だけに戻せる');
  await p.click('#iadd2nd');
  ok(await p.locator('[data-ty="虞犯"] ruby rt', { hasText: 'ぐはん' }).count() === 1, '事案の種別に「虞犯」（ふりがな付き）');
  ok(await p.locator('.ilist .icard').count() === n0 && await p.locator('.iassist').count() === 1, '作る時は左に事案カードを1列、右に記入補助');
  { const other = await p.evaluate(() => App.pf().schoolKids().then(l => { const g = App.st.data.grade, k = l.find(x => x.grade !== g); return k && [k.name, k.grade]; }));
    await p.fill('#fQ', other[0].split(' ')[0]); await p.waitForFunction(g => [...document.querySelectorAll('#fSugg [data-pick]')].some(b => b.textContent.startsWith(g + '-')), other[1], { timeout: 8000 });
    ok(true, '関係する児童の候補に、ほかの学年の児童も出る（設定を変えなくても）'); await p.fill('#fQ', ''); }
  await p.fill('#fQ', 'さ'); await p.click('#fSugg [data-pick]');
  await p.click('[data-ty="いじめ"]'); await p.waitForSelector('#fFound');
  await p.selectOption('#fFound', { index: 1 }); await p.check('[data-mode="1"]');
  await p.click('#rw-s1-hk-0'); { const bb = await p.locator('#rw-s1-kk-0').boundingBox(); await p.mouse.click(bb.x + 20, bb.y + 10); }
  ok(await p.evaluate(() => document.activeElement.id) === 'rw-s1-kk-0' && await p.inputValue('#rw-s1-hk-0') === '', '発覚の次に経緯の欄を押すと経緯に入れる（発覚の欄に文が入らない）');
  await p.fill('#rw-s1-kk-0', '');
  await p.fill('#rw-s1-hk-0', '訴えがあった'); await p.selectOption('[data-rw="s1:hk:0:p"]', '朝休み');
  await p.selectOption('[data-rw="s1:kk:0:p"]', '1校時後');
  await p.click('#rw-s1-kk-0'); await p.keyboard.type('悪口'); await p.keyboard.press('Enter');
  ok(await p.locator('[data-rw^="s1:kk:"][data-rw$=":t"]').count() === 1 && (await p.inputValue('#rw-s1-kk-0')).includes('\n'), 'Enter は欄の中で改行');
  await p.keyboard.press('Backspace'); await p.keyboard.press('ArrowDown');
  ok(await p.evaluate(() => document.activeElement.id) === 'rw-s1-sd-0' && await p.locator('[data-rw^="s1:kk:"][data-rw$=":t"]').count() === 1, '最後の行で↓を押すと次の欄へ移る（欄は作らない）');
  await p.keyboard.press('ArrowUp');
  ok(await p.evaluate(() => document.activeElement.id) === 'rw-s1-kk-0', '最初の行で↑を押すと前の欄へ戻る');
  await p.keyboard.press('Shift+Enter');
  ok(await p.locator('[data-rw^="s1:kk:"][data-rw$=":t"]').count() === 2, 'Shift+Enter で次の行ができる');
  ok(await p.inputValue('[data-rw="s1:kk:1:p"]') === '2校時', '足した行は、直前の行の次の時間帯になる');
  const kkd = await p.inputValue('[data-rw="s1:kk:1:d"]');
  await p.click('[data-rnext="s1:kk:1:day"]');
  ok(await p.locator('[data-rw^="s1:kk:"][data-rw$=":t"]').count() === 3 && await p.inputValue('[data-rw="s1:kk:2:d"]') > kkd, '日付の下のボタンで翌日の行ができる');
  await p.click('[data-rnext="s1:kk:0:slot"]');
  ok(await p.inputValue('[data-rw="s1:kk:1:p"]') === '2校時', '時間帯の下のボタンで同じ日の次の時間帯の行ができる');
  await p.click('[data-rdel="s1:kk:1"]'); await p.click('[data-rdel="s1:kk:2"]');
  await p.check('[data-step="1"]');
  ok(await p.inputValue('#rw-s1-sd-0') === C_STEP1, '指導の手順のチェックで行に文が入る');
  await p.check('[data-step="0"]');
  ok(await p.locator('[data-rw^="s1:sd:"][data-rw$=":t"]').count() === 1 && (await p.inputValue('#rw-s1-sd-0')).startsWith(C_STEP1), '2つ目の手順も同じ行の続きに入り、新しい行には進まない');
  ok(await p.locator('textarea[data-rw]').count() > 0 && await p.locator('textarea[data-rw][maxlength]').count() === 0, '記録（発覚・経緯・指導）の行に文字数の上限は無い');
  // 写真を選ぶと端末で縮めて手元に置き、保存で送る。動画・音声はリンクを貼る
  { const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mP8z8DwnxEIGP7//8/AAAAvtgT7tKSbDgAAAABJRU5ErkJggg==', 'base64');
    await p.click('.iphotodet > summary');
    await p.setInputFiles('#fPhoto', { name: 'a.png', mimeType: 'image/png', buffer: png });
    await p.waitForFunction(() => { const el = document.querySelector('img[data-phnew]'); return el && el.src.startsWith('data:image/jpeg'); }, null, { timeout: 5000 });
    ok(true, '写真を選ぶと、縮めた見本が出る');
    await p.fill('#fLinks', 'https://drive.google.com/file/d/abc\nhttps://drive.google.com/file/d/def'); }
  await p.click('#incForm button.primary');
  ok(await p.locator('#toast', { hasText: '保護者への連絡' }).count() === 1, '保護者への連絡が無いと一度だけ知らせる');
  await p.click('#incForm button.primary'); await p.waitForSelector('#iadd2');
  await p.waitForFunction(() => { const el = document.querySelector('.imedia img[data-phid]'); return el && el.src.startsWith('data:'); }, null, { timeout: 8000 });
  ok(await p.locator('.imedia .ilink').count() === 2, '保存すると、事案の画面に写真とリンク（2本）が出る');
  await p.click('.imedia img[data-phid]'); await p.waitForSelector('#phbigimg');
  ok((await p.getAttribute('#phbigimg', 'src')).startsWith('data:'), '写真を押すと大きく出る'); await p.keyboard.press('Escape');
  await p.click('#ihome'); ok(await p.locator('.icard').count() === n0 + 1, '事案が一覧に足される'); await p.click('.icard');
  await p.click('#iadd2'); await p.fill('#rw-s2-vi-0', '元気に過ごしている'); await p.click('#inc2Form button.primary'); await p.waitForSelector('#iadd2');
  ok(await p.locator('.ipane', { hasText: '元気に過ごしている' }).count() === 1, '様式Ⅱ用の追記が残る');
  await p.click('[data-irep]');
  await p.waitForSelector('[data-irep][aria-pressed="true"]');
  ok(/報告済み/.test(await p.textContent('[data-irep]')), '見る画面で「報告済み」にできる（日付が入る）');
  await p.click('#ihome'); ok(await p.locator('.icard .irbadge').count() > 0, '報告済みの事案は、カードの右上にバッジが出る');
  {
    const cb = await p.locator('.icard:has(.irbadge)').first().boundingBox(), bb = await p.locator('.icard .irbadge').first().boundingBox();
    ok(bb.y < cb.y && bb.y + bb.height > cb.y && bb.x + bb.width <= cb.x + cb.width && bb.x > cb.x + cb.width / 2, 'バッジはカードの上の枠に重なり、右寄せで枠の内側に収まる（控えめな小タグ）');
    const all = await p.locator('.icard').count();
    await p.click('#ihset'); await p.click('[data-hf="rep:yes"]'); await p.keyboard.press('Escape');
    const yes = await p.locator('.icard').count();
    ok(yes > 0 && yes === await p.locator('.icard .irbadge').count(), '検索の設定で「報告済み」を選ぶと、バッジのある事案だけ');
    await p.click('#ihset'); await p.click('[data-hf="rep:yes"]'); await p.click('[data-hf="rep:no"]'); await p.keyboard.press('Escape');
    ok(await p.locator('.icard').count() === all - yes && await p.locator('.icard .irbadge').count() === 0, '「未報告」を選ぶと、バッジの無い事案だけ');
    await p.click('#ihset'); await p.click('[data-hgr]'); await p.keyboard.press('Escape');
  } await p.locator('.icard').first().click();
  await p.click('[data-dd="ioutm"]'); await p.click('[data-iout="f1"]'); await p.waitForSelector('.iout');
  ok(await p.locator('#itmpl').count() === 1, '試行でも様式の Excel を選んで出力できる');
  ok(await p.locator('.icopy td', { hasText: '朝休み、訴えがあった' }).count() === 1 && await p.locator('.icopy td', { hasText: 'H22' }).count() === 1, '様式Ⅰのコピー用の表に時系列と態様の○が出る');
  await p.keyboard.press('Escape');
  // 被害の児童が2人：様式Ⅱ用の追記は児童ごとの欄、Excel は児童の数だけ
  await p.click('#ihome'); await p.click('#iadd2nd'); await p.click('[data-ty="いじめ"]');
  for (const q of ['さ', 'た', 'い']) { await p.fill('#fQ', q); await p.click('#fSugg [data-pick]'); }
  await p.click('[data-dm="arrow"]');
  const dn = p.locator('#fDg .dg-n');
  await dn.nth(0).click(); await dn.nth(1).click(); await dn.nth(0).click(); await dn.nth(2).click();
  await p.click('[data-dtidy]');
  ok(await p.locator('#fDg .dg-gl').count() === 1 && await p.locator('#toast', { hasText: '整えました' }).count() === 1, '「整える」を押すと、矢印の出入りが同じ2人をグループにまとめる');
  await p.click('#tundo'); ok(await p.locator('#fDg .dg-gl').count() === 0, '「戻す」で置いた通りに戻る');
  await p.click('[data-dtidy]');
  await p.fill('#rw-s1-sd-0', '保護者に連絡した'); await p.click('#incForm button.primary'); await p.waitForSelector('#iadd2');
  ok(await p.locator('#vDg .dg-gl').count() === 1, '整えた形で保存される');
  await p.click('#iadd2');
  ok(await p.locator('.isec[data-sec^="s2v:"]').count() === 2, '被害の児童が2人なら、様式Ⅱの「被害児童・保護者の様子」は2つの欄');
  await p.click('#cancelInc');
  await p.click('[data-dd="ioutm"]'); await p.click('[data-iout="f2"]'); await p.waitForSelector('.iout');
  ok(await p.locator('#ixls[disabled]').count() === 1, '被害児童を選ぶまで Excel は作れない');
  await p.locator('[data-ivic]').nth(1).check();
  ok(await p.locator('#ixls', { hasText: '1人分' }).count() === 1 && await p.locator('.ivic .note', { hasText: await p.locator('.ivic label').nth(1).innerText().then(s => s.trim()) }).count() === 1, '選んだ児童の分だけ作り、表もその児童の分になる');
  await p.locator('[data-ivic]').nth(0).check();
  ok(await p.locator('#ixls', { hasText: '2人分' }).count() === 1, '2人選べば2つ作る');
  await p.keyboard.press('Escape');
  await p.close();
}
// クラス分けテストの点数：賢いの角の窓から入れると、学年の上位に「賢い」が付く（手動の印・学力しんどさは変わらない）。案は設定してから作る
{
  const p = await newPage({ viewport: { width: 1366, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="2"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.cell[data-k="k7"]');
  const td = p.locator('td.cell[data-k="k7"]').first(), bb = await td.boundingBox();
  const k1Before = await p.locator('td.cell[data-k="k1"] .mk, td.cell[data-k="k1"] svg').count();
  const autoBefore = await p.locator('td.cell.auto[data-k="k7"]').count();
  await p.mouse.click(bb.x + bb.width - 4, bb.y + bb.height - 4); await p.click('[data-score]'); await p.waitForSelector('.sctab');
  const n = await p.locator('.scin').count();
  await p.fill('#scPaste', Array.from({ length: n }, (_, i) => String((i * 37) % 101)).join('\n')); await p.click('[data-scpaste]'); // 点数は満点（100）を超えないように
  await p.fill('#scTop', '10'); await p.locator('#scTop').dispatchEvent('input');
  await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => !document.querySelector('.sctab'));
  const nAuto = await p.evaluate(() => { const d = App.st.data, y = d.years.filter(y => y.fy === d.fy)[0]; return y.rows.filter(r => r.a.k7s).length; });
  const per = await p.evaluate(() => { const d = App.st.data, y = d.years.filter(y => y.fy === d.fy)[0], g = {}, top = App.topIds(d.scores[d.fy], App.scoreGroup(d, y)); y.rows.forEach(r => { const k = r.cls + (d.kids[r.id].male ? 'm' : 'f'); g[k] = g[k] || { n: 0, t: 0 }; g[k].n++; if (top[r.id]) g[k].t++; }); return Object.values(g); });
  ok(nAuto >= 1 && per.every(x => x.t >= 1 && x.t <= Math.max(1, Math.round(x.n * 0.1)) + 1), `点数の上位1割は、組の中の男女ごとに付く（${per.length}組×男女、点数で付いた${nAuto}人）`);
  ok(await p.locator('td.cell[data-k="k1"] .mk, td.cell[data-k="k1"] svg').count() === k1Before, '学力しんどさは点数と連動しない');
  const tiers = await p.evaluate(() => { const d = App.st.data, y = d.years.filter(y => y.fy === d.fy)[0], c = {}; y.rows.forEach(r => { if (r.a.tier) c[r.a.tier] = (c[r.a.tier] || 0) + 1; }); const P = { kids: y.rows.map(r => ({ id: r.id, male: d.kids[r.id].male, old: r.cls, a: r.a, area: '' })), pairs: [], inc: [], nc: 4 }; return { c, met: Engine.prepare(P, Engine.defaultGen()).MET.filter(m => m.grp === 'acad').length }; });
  ok(tiers.c[1] > 0 && tiers.c[2] > 0 && tiers.c[5] > 0 && tiers.met >= 4, `点数を10％刻みの段に分け、2段から下もクラス分けでそろえる（段ごとの人数 ${JSON.stringify(tiers.c)}・そろえる段 ${tiers.met}）`);
  await toMenu(p); await p.click('[data-go="split"]'); await p.waitForSelector('.tree');
  ok(await p.locator('.board .chip').count() === 0 && await p.locator('.tree .tn').count() === 1 && await p.locator('.tree .tn.go[data-tn="rule"]').count() === 1, '初めは全体図の1層目（学年の決まり）だけを光らせる');
  await p.click('[data-tn="rule"]');
  ok(await p.locator('.tree .tn').count() === 2 && await p.locator('.tree .tn.go.dash[data-tn="as"]').count() === 1, '学年の決まりを押すと、破線の「＋ 分け方を作る」だけが出て光る（分け方は勝手に作らない）');
  await p.click('.tpanel [data-ksort]'); ok(/問題行動の多い順/.test(await p.textContent('.tpanel .tksh')) && await p.locator('.tpanel .tgh').count() === 0, '一覧の見出しを押すと問題行動の多い順になる');
  { const ord = await p.evaluate(() => { const S = App.screens.split.state(); return [...document.querySelectorAll('.tpanel [data-rfx]')].map(e => { const s = S.P.kids[S.idx[e.dataset.rfx]]; return [s.a.k3 | 0, s.old < 0 ? 99 : s.old, s.no || 999]; }); });
    ok(ord.every((x, i) => !i || ord[i - 1][0] > x[0] || (ord[i - 1][0] === x[0] && (ord[i - 1][1] < x[1] || (ord[i - 1][1] === x[1] && ord[i - 1][2] <= x[2])))), '問題行動 → 現組 → 出席番号の順に並ぶ'); }
  for (let i = 0; i < 4; i++) await p.click('.tpanel [data-ksort]');
  ok(/現組の順/.test(await p.textContent('.tpanel .tksh')) && await p.locator('.tpanel .tgh').count() > 0, '5回押すと現組の順に戻る');
  await p.hover('.tpanel [data-kc] >> nth=0'); await p.waitForFunction(() => { const t = document.querySelector('.tip'); return t && !t.hidden && t.querySelector('.kcard'); });
  ok(true, '名前の左のマスにカーソルを合わせると児童カードが出る');
  { const ids = await p.evaluate(() => [...document.querySelectorAll('.tpanel select[data-rfx]')].slice(0, 5).map(e => e.dataset.rfx));
    const v3 = await p.evaluate(i => document.querySelector('.tpanel select[data-rfx="' + i + '"]').value, ids[3]);
    await p.focus('.tpanel select[data-rfx="' + ids[0] + '"]');
    for (const k of ['a', 'Ｂ', '3', 'Enter']) { await p.evaluate(k => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), k); await p.waitForTimeout(100); }
    const vs = await p.evaluate(ids => ids.map(i => document.querySelector('.tpanel select[data-rfx="' + i + '"]').value), ids), fa = await p.evaluate(() => document.activeElement.dataset.rfx);
    await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }))); await p.waitForTimeout(100);
    const fu = await p.evaluate(() => document.activeElement.dataset.rfx), v3b = await p.evaluate(i => document.querySelector('.tpanel select[data-rfx="' + i + '"]').value, ids[3]);
    ok(fu === ids[3] && v3b === v3, '固定の表：↑ で組を変えずに上の児童へ');
    await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))); await p.waitForTimeout(100);
    ok(vs.slice(0, 3).join() === '0,1,2' && vs[3] === v3 && fa === ids[4], '固定の表：a・全角Ｂ・3 で A・B・C 組にして次の児童へ進み、Enter で飛ばす');
    for (const i of ids.slice(0, 3)) { await p.focus('.tpanel select[data-rfx="' + i + '"]'); await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true, cancelable: true }))); await p.waitForTimeout(100); } }
  await p.click('[data-tn="as"]'); await p.fill('#tnm', '基本'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-mps="lh"]');
  ok(await p.locator('.tree .tn.sel[data-tn="ms"]').count() === 1 && /基本/.test(await p.textContent('.tpanel h3')) && await p.locator('.tree .tn.go[data-tn^="n"]').count() === 1, '「＋ 分け方を作る」で名前を付けると、その分け方の設定の窓が開き、「案を作る」が光る');
  ok(await p.locator('.tpanel [data-mps]').count() === 7 && await p.locator('.tpanel details.tw2:not([open])').count() === 1, '分け方はひな形7つから選び、重みは閉じた詳細設定に入れる');
  await intoSplit(p);
  ok(await p.locator('.bar #order').count() === 1, '並び順は上の帯の「その他」にある');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 読み込みの失敗：止まらずに理由と「もう一度」を出す。保存の失敗は閉じるまで残る知らせ
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.evaluate(() => { App.saveGen++; /* 先読みした分を使わせない */ const pf = App.pf(), b = pf.boot; let n = 0; pf.boot = g => (App.st.screen !== 'roster' || n++ ? b.call(pf, g) : Promise.reject(new Error('時間切れ'))); }); // メニューの先読みは失敗させず、名簿を開く読み込みだけを1回失敗させる
  await p.evaluate(() => { App.saveGen++; App.go('roster'); }); await p.waitForSelector('#reloadBtn'); // 先読み（メニューの描き直しが読んだ分）を使わせず、すぐ名簿を開く
  ok(/時間切れ/.test(await p.textContent('#main')), '読み込めない時は理由と「もう一度」を出す');
  await p.click('#reloadBtn'); await p.waitForSelector('td.nm');
  ok(true, '「もう一度」で読み込める');
  await p.evaluate(() => { App.save(() => Promise.reject(Object.assign(new Error('権限がありません'), { noRetry: true }))); });
  await p.waitForSelector('#toast.stay'); await p.waitForTimeout(3800);
  ok(await p.locator('#toast:not([hidden]).stay').count() === 1, '直せない保存の誤りは、時間で消えない');
  await p.click('#tclose'); ok(await p.locator('#toast[hidden]').count() === 1, '×で閉じる');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 名簿：マスの長押しでも、右下の角と同じ窓が開く（値は変えない）
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.cc[data-k="k3"]');
  const td = p.locator('td.cc[data-k="k3"]').first(), before = await td.innerHTML(), bb = await td.boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up();
  ok(await p.locator('#layer .dlg').count() === 1 && await td.innerHTML() === before, 'マスを長押しすると窓が開き、値は変わらない');
  await p.keyboard.press('Escape');
  await p.close();
}
// クラス分け：ホイールでカーソルの所を中心に拡大・縮小。「等倍に戻す」で元へ
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="4"]'); await p.click('[data-go="split"]'); await intoSplit(p);
  const chip = p.locator('.board .chip').nth(40), b0 = await chip.boundingBox(), cx = b0.x + b0.width / 2, cy = b0.y + b0.height / 2;
  await p.mouse.move(cx, cy); await p.mouse.wheel(0, -400); await p.waitForTimeout(100);
  const b1 = await chip.boundingBox();
  ok(b1.width > b0.width * 1.5 && Math.abs(b1.x + b1.width / 2 - cx) < 3 && Math.abs(b1.y + b1.height / 2 - cy) < 3, 'ホイールで、カーソルの所を動かさずに拡大する');
  await p.click('#zreset'); const b2 = await chip.boundingBox();
  ok(Math.abs(b2.width - b0.width) < 1 && await p.locator('#zreset').count() === 0, '「等倍に戻す」で元の大きさ');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 名簿を貼る：名簿の上の帯から開き、貼った児童を登録する
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('[data-dd="rmenu"]');
  ok(await p.locator('.rbar #paste').count() === 1, '名簿の上の帯の「名簿の管理」に「名簿を貼る」');
  await mclick(p, '#paste'); await p.waitForSelector('#ptxt');
  await p.fill('#ptxt', '組\t番号\t児童ID\t名前\tよみ\t性別\n1\t40\t99990001\t新入 ハナ\tしんにゅう はな\t女');
  await p.click('#okbtn'); await p.waitForSelector('[aria-label="取り込む前の確認"]');
  ok((await p.locator('[aria-label="取り込む前の確認"]').textContent()).includes('追加 1人'), '取り込む前に差分を見せる');
  await p.click('[aria-label="取り込む前の確認"] [data-act="ok"]');
  await p.waitForFunction(() => /取り込みました/.test(document.getElementById('toast').textContent));
  ok(/追加1人/.test(await p.textContent('#toast')), '貼った児童が名簿に登録される');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 学力の順位：数字を打つとその位置へ、名前をドラッグして入れ替え。保存すると順位の上位に「賢い」
{
  const p = await newPage({ viewport: { width: 1366, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="2"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.cell[data-k="k7"]');
  const td = p.locator('td.cell[data-k="k7"]').first(), bb = await td.boundingBox();
  await p.mouse.click(bb.x + bb.width - 4, bb.y + bb.height - 4); await p.click('[data-rank]'); await p.waitForSelector('#rklist');
  const ids = () => p.locator('[data-rk]').evaluateAll(es => es.map(e => e.dataset.rk));
  const n = (await ids()).length, last = (await ids())[n - 1];
  await p.fill('[data-rkn="' + last + '"]', '1'); await p.keyboard.press('Enter');
  ok((await ids())[0] === last, '順位の数字を打つと、その位置へ動く');
  const before = await ids(), h1 = await p.locator('[data-rkh="' + before[1] + '"]').boundingBox(), h0 = await p.locator('[data-rk="' + before[0] + '"]').boundingBox();
  await p.mouse.move(h1.x + 10, h1.y + h1.height / 2); await p.mouse.down(); await p.mouse.move(h1.x + 10, h0.y + 3, { steps: 6 }); await p.mouse.up();
  const after = await ids();
  ok(after[0] === before[1] && after[1] === before[0], '名前をドラッグして入れ替えられる');
  await p.fill('#rkTop', '10'); await p.locator('#rkTop').dispatchEvent('input');
  await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => !document.querySelector('#rklist'));
  const res = await p.evaluate(top => { const d = App.st.data, y = d.years.filter(y => y.fy === d.fy)[0], sc = d.scores[d.fy]; return { use: sc.use, first: sc.r[top], auto: y.rows.filter(r => r.a.k7s).map(r => r.id) }; }, after[0]);
  ok(res.use === 'rank' && res.first === 1 && (res.auto.includes(after[0]) || (await p.evaluate(id => App.st.data.years.filter(y => y.fy === App.st.data.fy)[0].rows.find(r => r.id === id).a.k7m, after[0]))), '保存すると順位で決め、1位の児童は「賢い」');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 備考の窓：兄弟を足して保存すると、名簿の備考の欄に出る
{
  const p = await newPage({ viewport: { width: 1366, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.memo.cc');
  await p.locator('td.memo.cc').nth(1).click(); await p.waitForSelector('#mtx');
  await p.click('[data-sbadd]'); await p.selectOption('[data-sbr="0"]', '姉'); await p.selectOption('[data-sbg="0"]', '7'); await p.fill('[data-sbn="0"]', 'ハナ');
  await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => !document.getElementById('mtx'));
  ok(await p.locator('td.memo .msibs .spill', { hasText: '中1 ハナ' }).count() === 1, '備考の窓で兄弟を足すと、名簿の備考の欄に出る');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 兄弟の候補：同じ住所の児童を先に出し、よみで全校から絞る。選ぶと学年・続柄・名前が入り、児童IDで結び付く
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.memo.cc');
  const id = await p.locator('td.memo.cc').nth(1).getAttribute('data-memo');
  // 5年の女子1人を同じ住所・別の姓にする
  const sib = await p.evaluate(async id => {
    const pf = App.pf(), put = async (g, id, x) => { const b = await pf.boot(g), r = b.years.find(y => y.fy === b.fy).rows.find(r => r.id === id); await pf.updateKid(b.fy, g, id, { ...b.kids[id], cls: r.cls, no: r.no, ...x }); };
    const b = await pf.boot(5), k = b.years.find(y => y.fy === b.fy).rows.map(r => b.kids[r.id]).find(k => !k.male);
    await put(5, k.id, { name: '別姓 ハナコ', kana: 'べっせい はなこ', addr: '見本市９丁目9番地9号' }); await put(3, id, { addr: '見本市9-9-9' }); return k.id;
  }, id);
  const sibOf = () => p.evaluate(id => { const d = App.st.data; return d.years.find(y => y.fy === d.fy).rows.find(r => r.id === id).a.sib; }, id);
  const open = async () => { await p.locator('td.memo.cc').nth(1).click(); await p.waitForSelector('#mtx'); };
  await open(); await p.evaluate(() => { document.querySelectorAll('[data-sbdel]').forEach(() => document.querySelector('[data-sbdel]').click()); });
  await p.fill('#mtx', '書きかけ'); await p.click('[data-sbadd]'); await p.waitForSelector('[data-sbp]');
  ok(await p.evaluate(() => document.activeElement.dataset.sbn === '0'), '兄弟を足すと、名前の欄にすぐ打てる');
  ok(await p.locator('[data-sbp]').count() === 1 && await p.locator('[data-sbp="' + sib + '"] small').textContent() === '同じ住所', '打つ前に、同じ住所の児童が候補に出る（書き方の違いをそろえる）');
  await p.locator('[data-sbn="0"]').pressSequentially('ベッセイ'); ok(await p.locator('[data-sbp]').count() === 1, 'よみの一部で絞れる（カタカナでも）');
  await p.fill('[data-sbn="0"]', 'いない人'); ok(/このまま保存できます/.test(await p.textContent('#sibc')), '名簿にいない名前は、このまま保存できると出す');
  await p.fill('[data-sbn="0"]', 'はなこ');
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  await p.click('[data-sbp="' + sib + '"]');
  ok(await p.inputValue('#mtx') === '書きかけ', '候補を選んでも備考の書きかけは残る');
  await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => !document.getElementById('mtx'));
  const s1 = await sibOf(); ok(s1.length === 1 && s1[0].id === sib && s1[0].g === 5 && s1[0].r === '姉' && s1[0].n === '別姓 ハナコ', '候補から選ぶと、学年・続柄・名前が入って名簿の児童と結び付く ' + JSON.stringify(s1));
  await p.waitForFunction(() => document.querySelector('#rsave').disabled); await open();
  await p.click('[data-sbn="0"]'); ok(await p.locator('[data-sbp]').count() === 0, '結び付いた行には候補を出さない');
  await p.fill('[data-sbn="0"]', '別の人'); await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => !document.getElementById('mtx'));
  ok(!(await sibOf())[0].id, '名前を書き直すと、結び付けが外れる');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 双子の上下：備考の窓で片方の続柄を直すと、相手の欄も逆にそろう
{
  const p = await newPage({ viewport: { width: 1366, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.memo.cc');
  const ids = await p.evaluate(() => { const d = App.st.data, y = d.years.find(y => y.fy === d.fy), ids = [...document.querySelectorAll('td.memo.cc')].slice(0, 2).map(e => e.dataset.memo), [a, b] = ids.map(i => y.rows.find(r => r.id === i)), k = i => d.kids[i];
    k(a.id).male = true; k(b.id).male = false; a.a.sib = [{ r: '妹', g: 3, n: k(b.id).name, id: b.id }]; b.a.sib = [{ r: '兄', g: 3, n: k(a.id).name, id: a.id }]; return ids; });
  await p.locator('td.memo.cc').first().click(); await p.waitForSelector('#mtx');
  ok(await p.locator('#twnote').count() === 1, '双子がいる時だけ、続柄は仮だと添える');
  await p.selectOption('[data-sbr="0"]', '姉'); await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => !document.getElementById('mtx'));
  ok(await p.evaluate(ids => { const d = App.st.data, y = d.years.find(y => y.fy === d.fy); return ids.map(i => y.rows.find(r => r.id === i).a.sib[0].r).join(); }, ids) === '姉,弟', '双子の片方の続柄を直すと、相手の欄も逆にそろう');
  await p.waitForFunction(() => document.querySelector('#rsave').disabled); ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 名簿の列の幅：見出しの右端をドラッグで変え、先生ごとに残す。2回続けて押す・設定の「すべて元の幅に戻す」で戻る。備考は2行（文／兄弟の札）、カーソルで上に大きな字で出る
{
  const p = await newPage({ viewport: { width: 1366, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('#rtab td.memo');
  const wOf = sel => p.evaluate(s => Math.round(document.querySelector(s).getBoundingClientRect().width), sel);
  const pr0 = await wOf('#rtab th.pr'), memo0 = await wOf('#rtab th.memo');
  ok(memo0 > pr0 * 3, '既定では備考の欄が広い ' + pr0 + '/' + memo0);
  const h = await p.locator('#rtab th.pr .cwh').boundingBox();
  await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await p.mouse.down();
  await p.mouse.move(h.x + 80, h.y + h.height / 2, { steps: 4 }); await p.mouse.up();
  const pr1 = await wOf('#rtab th.pr');
  ok(pr1 > pr0 + 40, 'ドラッグで列が広がる ' + pr0 + '→' + pr1);
  ok(await p.evaluate(() => !!(App.me.view.cw && App.me.view.cw.pr)), '幅を先生ごとの表示の設定に残す');
  ok(await p.evaluate(() => document.querySelector('[data-csort]') && !document.querySelector('#rtab th.pr .srt.on, #rtab th.pr[aria-sort="ascending"]')), 'ドラッグで並べ替えが起きない');
  await p.click('[data-go="menu"]').catch(() => {}); await p.evaluate(() => App.go('roster')); await p.waitForSelector('#rtab th.pr');
  ok(Math.abs(await wOf('#rtab th.pr') - pr1) <= 2, '画面を開き直しても幅が残る');
  await p.dblclick('#rtab th.pr .cwh');
  ok(Math.abs(await wOf('#rtab th.pr') - pr0) <= 2, '取っ手を2回続けて押すと元の幅');
  // すべて戻すのは「設定」の「表示」。名簿の下に凡例は出さない
  ok(await p.locator('.legend').count() === 0 && await p.locator('#cwReset').count() === 0, '名簿に凡例と「列の幅を元に戻す」は出さない');
  await p.evaluate(() => App.saveMyView({ cw: { pr: 200, memo: 400 } })); await p.evaluate(() => App.go('settings')); await p.waitForSelector('[data-stab="view"]'); await p.click('[data-stab="view"]');
  ok(/（2列）/.test(await p.textContent('#cwReset')), '設定の「表示」に、変えた列の数'); await p.click('#cwReset');
  ok(await p.locator('#cwReset').isDisabled(), '戻したら押せなくなる');
  await p.evaluate(() => App.go('roster')); await p.waitForSelector('#rtab th.pr');
  ok(Math.abs(await wOf('#rtab th.pr') - pr0) <= 2, '設定の「表示」で、すべての列が元の幅に戻る');
  // 備考：1行目に文、2行目に兄弟の札。カーソルで上に大きな字の窓
  // 見本の児童の並びは日付とブラウザの版で変わる。本文のある欄を選び（兄弟だけの欄は拡大を出さない決まり）、
  // 先に画面の中へ出してから当てる（当てた後にスクロールが起きると、説明は決まりどおり消える）
  const hov = async (c, o) => { await c.scrollIntoViewIfNeeded(); await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); await c.hover(o); };
  const cell = p.locator('#rtab td.memo[data-mtip]:not([data-mtip=""])').first();
  ok(await cell.locator('.mt').count() === 1, '備考の1行目は文');
  const sibCell = p.locator('#rtab td.memo:has(.spill)').first();
  ok(await sibCell.count() === 1, '兄弟は2行目に丸い札で出る');
  await hov(cell); await p.waitForFunction(() => { const t = document.querySelector('.tip.big'); return t && !t.hidden; });
  const g = await p.evaluate(() => { const t = document.querySelector('.tip.big').getBoundingClientRect(), c = document.querySelector('#rtab td.memo[data-mtip]:not([data-mtip=""])').getBoundingClientRect(); return { above: t.bottom <= c.top + 1, fs: parseFloat(getComputedStyle(document.querySelector('.tip.big')).fontSize) }; });
  ok(g.above, '備考の全文はセルの上に出る');
  ok(g.fs >= 18, '備考の全文は大きな字 ' + g.fs);
  // 説明は画面や窓をまたいで残さない。窓を閉じた直後は、ポインタを動かすまで出さない（タッチでは動かないため、残り続けた）
  { const tipHidden = () => p.evaluate(() => document.querySelector('.tip').hidden);
    await p.evaluate(() => App.go('menu')); await p.waitForSelector('.bigs3');
    ok(await tipHidden(), '備考の説明はメニューの画面へ持ち越さない');
    await p.evaluate(() => App.go('roster')); await p.waitForSelector('#rtab td.memo[data-mtip]:not([data-mtip=""])');
    const c2 = p.locator('#rtab td.memo[data-mtip]:not([data-mtip=""])').first();
    await hov(c2, { position: { x: 6, y: 6 } }); await p.waitForFunction(() => !document.querySelector('.tip').hidden);
    await p.evaluate(() => App.openDlg({ html: () => '<div class="pop" data-close="1"><div class="dlg">x</div></div>' }));
    ok(await tipHidden(), '窓を開くと、後ろの画面の説明は消える');
    await p.evaluate(() => { App.closeDlg(); document.querySelector('#rtab td.memo[data-mtip]:not([data-mtip=""])').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
    await p.waitForTimeout(400);
    ok(await tipHidden(), '窓を閉じた直後は、動かしていないポインタの下の説明を出さない');
    await c2.hover({ position: { x: 20, y: 10 } }); await p.waitForFunction(() => !document.querySelector('.tip').hidden, null, { timeout: 3000 });
    ok(true, 'ポインタを動かすと、また説明が出る'); }
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 学力の窓：名簿の帯の「学力…」から開き、点数・順位をタブで切り替え、「賢い」の決め方を選んで保存する
{
  const p = await newPage({ viewport: { width: 1366, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="1"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('[data-dd="rmenu"]');
  // 見本は今年度を順位で決めているので、学力の窓は順位のタブで開く
  await mclick(p, '#acadB'); await p.waitForSelector('#rklist');
  ok(await p.locator('[data-acaduse="rank"]').isChecked(), '見本の今年度は順位で「賢い」を決めている');
  await p.click('[data-acadtab="score"]'); await p.waitForSelector('.sctab');
  await p.click('[data-acadtab="rank"]'); await p.waitForSelector('#rklist');
  ok(await p.locator('[data-acadtab="rank"][aria-selected="true"]').count() === 1, '学力の窓で点数と順位をタブで切り替えられる');
  await p.click('[data-acadtab="score"]'); await p.waitForSelector('.sctab');
  await p.fill('.scin >> nth=0', '90'); await p.click('[data-acadtab="rank"]');
  ok(await p.locator('.sctab').count() === 1 && /保存/.test(await p.textContent('#toast')), '保存していない入力がある時は切り替えない');
  await p.check('[data-acaduse="rank"]'); await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => !document.querySelector('.sctab'));
  ok(await p.evaluate(() => App.st.data.scores[App.st.data.fy].use) === 'rank', '「賢い」の決め方は選んだ方で保存する（最後に保存した窓では決めない）');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 学力の順位の窓：低い画面（1366×768 を125%表示した大きさ）でも、児童の一覧が潰れない
{
  const p = await newPage({ viewport: { width: 1093, height: 614 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="5"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('[data-dd="rmenu"]');
  await mclick(p, '#acadB'); await p.waitForSelector('#rklist');
  const hgt = await p.evaluate(() => document.getElementById('rklist').getBoundingClientRect().height);
  ok(hgt >= 250, `低い画面でも順位の一覧が見える（高さ ${Math.round(hgt)}px）`);
  ok(await p.locator('.rkdlg [data-act="ok"]').isVisible(), '保存のボタンが画面の中に残る');
  await p.close();
}
// 新1年：メニューに出る。名簿が0人なら「名簿を貼る」で貼る窓がすぐ開く。児童IDなしで貼れて、クラス分けができる
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  ok((await p.locator('.gbtn').first().textContent()).includes('新1年'), 'メニューの学年の先頭に新1年');
  await p.click('[data-g="0"]');
  ok(await p.locator('[data-go="incidents"]').count() === 0, '新1年には事案管理を出さない');
  await p.click('[data-paste]'); await p.waitForSelector('#ptxt');
  ok(true, '名簿が0人の時は「名簿を貼る」で貼る窓がすぐ開く');
  const rows = ['名前\tよみ\t性別'];
  for (let i = 0; i < 40; i++) rows.push('入学 ' + i + '\tにゅうがく ' + i + '\t' + (i % 2 ? '男' : '女'));
  await p.fill('#ptxt', rows.join('\n'));
  await p.waitForSelector('#okbtn:not([disabled])');
  ok((await p.locator('#psum').textContent()).includes('新1年'), '取り込み先は新1年');
  await p.click('#okbtn'); await p.waitForSelector('[aria-label="取り込む前の確認"]');
  await p.click('[aria-label="取り込む前の確認"] [data-act="ok"]');
  await p.waitForFunction(() => /取り込みました/.test(document.getElementById('toast').textContent));
  ok(await p.locator('table.r tbody tr').count() === 40, '児童IDなしで40人が名簿に入る');
  await toMenu(p);
  await p.waitForFunction(() => /40人/.test(document.querySelector('[data-g="0"]').textContent), null, { timeout: 5000 }).catch(() => {}); // すぐ出したメニューを、届いた一覧で描き直す
  ok((await p.locator('[data-g="0"]').textContent()).includes('40人'), 'メニューに人数が出る');
  await p.click('[data-go="split"]'); await intoSplit(p);
  ok(await p.locator('.board .chip').count() === 40, '新1年のクラス分けの盤面に40人');
  await p.click('#totree'); await p.waitForSelector('.tree'); ok((await p.locator('#crumb').textContent()).includes('新1年'), '全体図の上部パンくずに「新1年」');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 特別支援学級：校務システムの名簿の「組」が文字の児童は、取り込む前に交流級を選ぶ。盤面では別の欄に並び、交流級を押して変えられる
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="0"]'); await p.click('[data-paste]'); await p.waitForSelector('#ptxt');
  const rows = ['学年\t組\t番号\t姓\t名\t姓ふりがな\t名ふりがな\t名前\t性別\t住所'];
  for (let i = 0; i < 30; i++) rows.push('1\t' + (i % 2 + 1) + '\t' + (i + 1) + '\t入学\t' + i + '\tにゅうがく\t' + i + '\t\t' + (i % 2 ? '男' : '女') + '\t市内' + i);
  rows.push('1\tひまわり\t1\t特支\tハナ\tとくし\tはな\t\t女\t市内');
  await p.fill('#ptxt', rows.join('\n'));
  await p.waitForSelector('.spbox');
  ok((await p.locator('.spbox').textContent()).includes('特支 ハナ'), '取り込む前に、特別支援学級の児童を別に並べる');
  await p.click('[data-spa$=":1"]');
  ok(await p.locator('[data-spa$=":1"][aria-pressed="true"]').count() === 1, '交流級（2組）を選べる');
  await p.click('#okbtn'); await p.waitForSelector('[aria-label="取り込む前の確認"]');
  await p.click('[aria-label="取り込む前の確認"] [data-act="ok"]');
  await p.waitForFunction(() => /取り込みました/.test(document.getElementById('toast').textContent));
  await toMenu(p); await p.click('[data-go="split"]'); await intoSplit(p);
  ok(await p.locator('.spstrip .spk').count() === 1 && await p.locator('.board .chip').count() === 30, '盤面の組には通常の30人、特別支援学級の児童は別の欄');
  const before = await p.locator('.spstrip [aria-pressed="true"]').textContent();
  await p.click('.spstrip .lv[aria-pressed="false"]');
  ok((await p.locator('.spstrip [aria-pressed="true"]').textContent()) !== before, '交流級を押して変えられる');
  ok((await p.locator('.head .spn').count()) === 1, '組の見出しに交流の人数');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 目安箱：メニューの下から開き、名前が入っていると送らない。送ると管理者が設定で読める
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-go="suggest"]'); await p.waitForSelector('#sgtext');
  ok((await p.locator('#main').textContent()).includes('名前、児童の番号'), '個人情報を書かない注意書き');
  const nm = await p.evaluate(async () => { const g5 = await Platforms.demo.boot(5); return g5.kids[g5.years[0].rows[0].id].name; });
  await p.fill('#sgtext', nm.replace(/\s/g, '') + 'の画面が見づらい'); await p.click('#sgsend');
  await p.waitForSelector('#main .warnbox:has-text("送っていません")');
  ok(true, '名簿の名前が入っていると送らない');
  await p.fill('#sgtext', '盤面の文字を大きくしたい'); await p.click('#sgsend');
  await p.waitForSelector('.gbtn');
  ok(/送りました/.test(await p.textContent('#toast')), '送るとメニューに戻る');
  await p.click('[data-go="settings"]'); await p.click('[data-stab="sugg"]'); await p.waitForSelector('#sgcopy');
  ok((await p.locator('table.ro').textContent()).includes('盤面の文字を大きくしたい'), '管理者は設定の目安箱で読める');
  p.once('dialog', d => d.accept());
  await p.click('#sgclear'); await p.waitForSelector('.empty:has-text("まだ意見はありません")');
  ok(true, '読んだ意見を消せる');
  await p.click('[data-stab="year"]'); await p.waitForSelector('.ylist');
  ok((await p.locator('.ylist').textContent()).includes('まだ決定していない学年'), '年度替わりのタブに年度末の手順と、決定していない学年');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 名簿の画面の転入・転出・削除：誤って登録した児童を外し、転入した児童を足す
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('[data-dd="rmenu"]');
  const n0 = await p.locator('table.r tbody tr').count();
  await mclick(p, '#moveB'); await p.waitForSelector('[aria-label="児童登録/削除"]');
  ok((await p.locator('#moveB').textContent()).includes('児童登録/削除'), 'ボタンの名前は「児童登録/削除」');
  await p.click('[data-mtab="out"]'); await p.click('[data-mrs="mistake"]');
  await p.locator('[data-mp]').nth(0).check(); await p.locator('[data-mp]').nth(1).check();
  p.once('dialog', d => d.accept('2人を外す'));
  await p.click('#mgo');
  await p.waitForFunction(() => /名簿から外しました/.test(document.getElementById('toast').textContent));
  ok(await p.locator('table.r tbody tr').count() === n0 - 2, '選んだ2人を名簿から外せる');
  // 転出 → 転出した児童（出戻り）から戻す
  await mclick(p, '#moveB'); await p.click('[data-mtab="out"]');
  const nm = await p.locator('[data-mp]').first().evaluate(el => el.closest('tr').cells[3].textContent);
  await p.locator('[data-mp]').first().check();
  p.once('dialog', d => d.accept('1人を外す')); await p.click('#mgo');
  await p.waitForFunction(() => /名簿から外しました/.test(document.getElementById('toast').textContent));
  await mclick(p, '#moveB'); await p.click('[data-mtab="left"]'); await p.waitForSelector('[data-mrt]');
  ok((await p.locator('[aria-label="児童登録/削除"]').textContent()).includes(nm), '転出した児童が「転出した児童」に残る');
  await p.locator('[data-mrt$=":1"]').first().click();
  await p.waitForFunction(() => /組に戻しました/.test(document.getElementById('toast').textContent));
  ok((await p.locator('table.r tbody').textContent()).includes(nm), '出戻りの児童を名簿に戻せる');
  await mclick(p, '#moveB'); await p.click('[data-mtab="in"]');
  await p.fill('#mfn', '転入 ハナ'); await p.fill('#mfk', 'てんにゅう はな'); await p.click('[data-msx="0"]');
  await p.click('#min');
  await p.waitForFunction(() => /転入として登録しました/.test(document.getElementById('toast').textContent));
  ok((await p.locator('table.r tbody').textContent()).includes('転入 ハナ'), '転入した児童を名簿の画面から足せる（児童IDなし）');
  await p.waitForSelector('#mtx'); await p.keyboard.press('Escape'); // 続けて開く備考・兄弟の窓を閉じる
  // 特別支援学級の児童の交流級を、児童登録/削除の窓で振り分ける
  await mclick(p, '#moveB'); await p.click('[data-mtab="sp"]');
  if (await p.locator('[data-msp]').count()) {
    const b = p.locator('[data-msp][aria-pressed="false"]').first(), q = await b.getAttribute('data-msp');
    await b.click(); await p.waitForSelector('[data-msp="' + q + '"][aria-pressed="true"]');
    ok(true, '特別支援学級の児童の交流級を振り分けられる');
  } else ok(false, '見本の3年に特別支援学級の児童がいない');
  await p.keyboard.press('Escape');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 名簿のロックと、名前・組・番号の編集、ふりがな
{
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } }); // ロックの初めの状態を確かめるので newPage（ロックを外さない）を使わない
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="4"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('#rlock');
  ok((await p.locator('#rlock').textContent()).includes('ロック中'), '初めはロック中');
  ok(await p.locator('.nmk').count() > 0, '名前の上にふりがなを小さく出す');
  const c0 = await p.locator('td.cell[data-k="k3"]').first().innerHTML();
  await p.locator('td.cell[data-k="k3"]').first().click();
  ok(await p.locator('td.cell[data-k="k3"]').first().innerHTML() === c0 && /ロック中/.test(await p.textContent('#toast')), 'ロック中は欄を押しても変わらない');
  ok(await p.locator('[data-kedit]').count() === 0, 'ロック中は名前を直すボタンを出さない');
  await p.click('#rlock');
  ok((await p.locator('#rlock').textContent()).includes('編集中'), '押すとロックが外れる');
  await p.locator('[data-kedit]').first().click(); await p.waitForSelector('#kename');
  await p.fill('#kename', '直した 名前'); await p.click('[data-kecls="1"]'); await p.fill('#keno', '40');
  await p.fill('#keaddr', '見本市南町9-9'); await p.fill('#kebirth', '2016/1/2');
  await p.click('.dlg [data-act="ok"]');
  await p.waitForFunction(() => /直しました/.test(document.getElementById('toast').textContent));
  await p.click('[data-cls="1"]');
  ok((await p.locator('table.r tbody').textContent()).includes('直した 名前'), '名前・組を直すと、移した組の名簿に出る');
  ok(await p.evaluate(() => { const d = App.st.data, k = Object.values(d.kids).find(x => x.name === '直した 名前'); return k && k.addr === '見本市南町9-9' && k.birth === '2016/1/2'; }), '住所・生年月日も名簿の画面から直せる');
  await p.locator('[data-kedit]').first().click(); await p.waitForSelector('#kememo'); await p.click('#kememo');
  ok(await p.locator('#mtx').count() === 1, '「兄弟・備考を直す…」で備考の窓が開く');
  await p.keyboard.press('Escape');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 読み込みの使い回し：保存が無ければ同じ学年を開き直してもサーバーに聞かない。保存したら読み直す
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.evaluate(() => { const pf = App.pf(), b = pf.boot; window.__boots = 0; pf.boot = g => { window.__boots++; return b.call(pf, g); }; App.saveGen++; });
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  await toMenu(p); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  ok(await p.evaluate(() => window.__boots) === 1, '保存が無ければ、開き直しても読み直さない（先読みを含めて1回）');
  await p.evaluate(() => App.save(() => Promise.resolve({ ok: true })));
  await toMenu(p); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  ok(await p.evaluate(() => window.__boots) === 2, '保存した後は読み直す');
  await p.close();
}
// 名簿の見出しの集計（男女・家庭数）と「クラスなし」
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="4"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  const cnt = await p.evaluate(() => { const rows = [...document.querySelectorAll('table.r tbody tr')]; return [rows.filter(r => r.querySelector('.sx.m')).length, rows.filter(r => r.querySelector('.sx.f')).length]; });
  ok((await p.locator('.hcnt').textContent()) === '男' + cnt[0] + '女' + cnt[1], '性別の見出しに男女の数：' + (await p.locator('.hcnt').textContent()));
  ok(/家庭数 \d+/.test(await p.locator('.hfam').textContent()), '備考の見出しの右下に家庭数');
  const lines = await p.evaluate(() => [...document.querySelectorAll('table.r thead th.an')].map(th => { const fs = parseFloat(getComputedStyle(th).fontSize), h = [...th.childNodes].filter(n => n.nodeType === 3 || n.tagName === 'BR').length; return Math.round(th.scrollHeight / (fs * 1.2)); }));
  ok(await p.evaluate(() => [...document.querySelectorAll('table.r thead th.an')].every(th => th.innerText.split('\n').length <= 2)), '配慮項目の見出しは2段に収まる（中黒で改行）');
  ok(await p.evaluate(() => [...document.querySelectorAll('table.r thead th.an')].some(th => /長欠\n不登校傾向/.test(th.innerText))), '「長欠・不登校傾向」は中黒で改行');
  await p.click('[data-cls="-1"]'); await p.waitForSelector('.nonebox');
  ok((await p.locator('.nonebox').textContent()).includes('転出済みの児童') && (await p.locator('.nonebox').textContent()).includes('転入予定の児童'), '「クラスなし」に転出済み・転入予定の欄');
  ok(/中島 リス/.test(await p.locator('.nonebox').textContent()), '転入予定の児童（見本の4年の転入生）が出る');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// メニューの年度：過去の年度の名簿、来年度（決定した学年）を見られる。クラス分けは今年度だけ
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('#mfy');
  const FY = await p.evaluate(() => App.pf().fiscalYear);
  await p.selectOption('#mfy', String(FY - 1)); await p.waitForSelector('.menu .note:has-text("' + (FY - 1) + '年度の名簿を見ています")');
  ok(await p.locator('[data-go="split"]').count() === 0, '過去の年度ではクラス分けを出さない');
  await p.click('[data-g="6"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  ok((await p.locator('#crumb').textContent()).includes((FY - 1) + '年度 6年') && await p.inputValue('#rfy') === String(FY - 1), '過去の年度の6年（卒業した学年）の名簿を開ける');
  await toMenu(p); await p.waitForSelector('#mfy');
  await p.selectOption('#mfy', String(FY)); await p.waitForSelector('[data-go="split"]');
  await p.click('[data-g="4"]'); await p.click('[data-go="split"]'); await intoSplit(p);
  await adoptDecide(p); await p.waitForSelector('.dlg input[type=text]');
  await p.fill('.dlg input[type=text]', await p.evaluate(() => document.querySelector('.dlg b').textContent)); await p.click('.dlg [data-act="ok"]'); await p.waitForSelector('.decided');
  await toMenu(p); await p.waitForSelector('#mfy');
  await p.selectOption('#mfy', String(FY + 1)); await p.waitForSelector('.menu .note:has-text("' + (FY + 1) + '年度の名簿を見ています")');
  ok(/5年1[0-9]{2}人/.test(await p.locator('[data-g="5"]').textContent()), '来年度のメニューに、決定した学年（4年→来年度5年）の名簿が出る：' + await p.locator('[data-g="5"]').textContent());
  await p.click('[data-g="5"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  ok(await p.inputValue('#rfy') === String(FY + 1), '来年度の名簿を開ける');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 児童のメール：見る・打つ・貼る・断られても貼った分を失わない
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.click('[data-g="2"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm'); await p.click('.rbar [data-cls="0"]');
  if (/編集中/.test(await p.textContent('#rlock'))) await p.click('#rlock');
  await mclick(p, '#mailB'); await p.waitForSelector('.mldlg');
  ok(await p.locator('[data-ml],#mlpaste,#mlok').count() === 0, '児童のメール：ロック中は見るだけ'); await p.keyboard.press('Escape');
  await p.click('#rlock'); await mclick(p, '#mailB'); await p.waitForSelector('#mlpaste');
  const n = await p.locator('[data-ml]').count(), nums = Array.from({ length: n }, (_, i) => String(50000001 + i));
  await p.fill('#mlpaste', nums.slice(1).join('\n')); ok(/人数分そろっている時だけ/.test(await p.textContent('#mlres')) && await p.isDisabled('#mlok'), '児童のメール：番号だけの列が1人足りないと入れない');
  await p.fill('#mlpaste', nums.join('\n')); ok(await p.textContent('#mlok') === '保存する（' + n + '人）' && await p.locator('.mlo').first().textContent() === '50000001@kyoiku.edu.nishi.or.jp', '児童のメール：8桁の番号だけの列を貼ると、メールになって並ぶ');
  await p.locator('[data-ml]').nth(1).fill('1234'); await p.click('#mlok'); ok(await p.locator('.mldlg').count() === 1 && /8桁の番号ではありません/.test(await p.locator('.mlo').nth(1).textContent()), '児童のメール：8桁でなければ保存しない');
  await p.locator('[data-ml]').nth(1).fill('50000001'); await p.click('#mlok'); ok(await p.locator('.mldlg').count() === 1 && /同じ番号/.test(await p.textContent('#toast')), '児童のメール：同じ番号が2人いれば保存しない');
  const other = await p.evaluate(async () => { const b = await App.pf().boot(4); return Object.values(b.kids)[0].mail.split('@')[0]; });
  await p.locator('[data-ml]').nth(1).fill(other); await p.click('#mlok'); await p.waitForFunction(() => /保存していません/.test(document.getElementById('toast').textContent));
  ok(await p.locator('.mldlg').count() === 1 && await p.locator('[data-ml]').nth(2).inputValue() === '50000003', '児童のメール：ほかの学年の児童と重なって断られても、貼った分は残る');
  await p.locator('[data-ml]').nth(1).fill('50000002'); await p.click('#mlok'); await p.waitForSelector('.mldlg', { state: 'detached' });
  await p.locator('td.nm').first().click({ position: { x: 10, y: 8 } }); ok(/50000001@kyoiku/.test(await p.textContent('.kidpop .kmail')), '児童の記録の窓にメールが出る'); await p.keyboard.press('Escape');
  await p.locator('[data-kedit]').first().click(); ok(await p.inputValue('#kemail') === '50000001', '✎ の窓に8桁の番号が出る'); await p.fill('#kemail', '60000001'); await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => /直しました/.test(document.getElementById('toast').textContent));
  ok(await p.evaluate(() => Object.values(App.st.data.kids).some(k => k.mail === '60000001@kyoiku.edu.nishi.or.jp')), '✎ の窓でも、番号だけでメールを直せる');
  await mclick(p, '#paste'); await p.fill('#ptxt', '児童ID\t氏名\t性別\n70000001\t新 一\t男'); ok(await p.isChecked('#pmail') && /70000001@kyoiku/.test(await p.textContent('#psum')), '名簿を貼る：児童IDの8桁からメールを作ることを、取り込む前に見せる');
  await p.uncheck('#pmail'); await p.click('#okbtn'); await p.click('.dlg [data-act="ok"]'); await p.waitForFunction(() => /取り込みました/.test(document.getElementById('toast').textContent)); ok(await p.evaluate(() => App.st.data.kids['70000001'].mail) === '', '名簿を貼る：印を外せば作らない');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// メニュー：学年のデータが届く前・届いた後・読めない時で、下のボタンが動かない
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('button.mrow');
  await p.evaluate(() => { const pf = App.pf(), r = pf.boot; window.gate = []; pf.boot = g => new Promise((s, j) => gate.push(bad => bad ? j(new Error('x')) : r.call(pf, g).then(s, j))); });
  const pos = () => p.evaluate(() => ['.bigs3', '.mrecent', '.mfoot'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.top, r.height].map(Math.round); }).join());
  const out = async bad => { await p.evaluate(b => gate.splice(0).forEach(f => f(b)), bad); await p.waitForTimeout(250); };
  for (const g of ['4', '2', '0']) { await p.click('[data-g="' + g + '"]'); const a = await pos(), sk = await p.locator('.msk').count(); await out(false); const b = await pos(); ok(sk === 5 && a === b && await p.locator('.msk').count() === 0, 'メニュー（' + g + '年）：骨組みから本物に替わっても、下のボタンが動かない（' + a + ' → ' + b + '）'); }
  ok(/まだありません/.test(await p.textContent('.mrecent')), '記録が無い学年は「まだありません」');
  await p.click('[data-g="3"]'); const a = await pos(); await out(true); ok(/読み込めませんでした/.test(await p.textContent('.mrecent')) && a === await pos() && await p.evaluate(() => gate.length) === 0, '読めない時は、骨組みのままにせず知らせる。くり返し読みに行かない');
  await p.click('#mretry'); await out(false); ok(await p.locator('button.mrow').count() === 5 && a === await pos(), '「もう一度」で読み直せる');
  await p.close();
}
// 名簿をコピー：程度と同じ組の「離す」だけ。経緯・備考・児童IDは入れない
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { const o = document.execCommand.bind(document); document.execCommand = (c, ...a) => { if (c === 'copy') { window.__copied = document.activeElement.value; return true; } return o(c, ...a); }; });
  await p.goto('file://' + DIST); await p.click('[data-g="4"]'); await p.click('[data-go="roster"]');
  await p.click('.rbar [data-cls="0"]');
  const want = await p.evaluate(() => {
    const d = App.st.data, Y = d.years.find(y => y.fy === d.fy), rs = Y.rows.filter(r => r.cls === 0).sort((a, b) => a.no - b.no);
    rs[0].a.k3 = 2; rs[0].a.k3_t = '経緯のひみつ'; rs[1].a.memo = '備考のひみつ';
    d.pairs.push({ t: 'far', a: rs[0].id, b: rs[1].id, lv: 0, memo: '離すわけ' }, { t: 'far', a: rs[2].id, b: rs[3].id, lv: 1 });
    const out = Y.rows.find(r => r.cls === 1); d.pairs.push({ t: 'far', a: rs[4].id, b: out.id, lv: 0 });
    return { n: rs.length, mail: d.kids[rs[0].id].mail, ids: rs.map(r => r.id), first: d.kids[rs[0].id].name, soft: rs[3].no, last: rs[rs.length - 1].no };
  });
  await p.evaluate(() => {
    const d = App.st.data, rs = d.years.find(y => y.fy === d.fy).rows.filter(r => r.cls === 0).sort((a, b) => a.no - b.no), day = d.fy + 1 + '-03-1', pf = App.pf(), real = pf.reserveList;
    const mk = (kind, dd, x) => Object.assign({ rid: 'z', gid: 'z', kind, when: day + dd + 'T05:00', grade: 4, cls: 0, male: true, kana: 'ひみつよみ', addr: '住所のひみつ', status: '' }, x);
    pf.reserveList = () => real.call(pf).then(r => Object.assign(r, { items: [mk('in', 5, { id: 'Tz1', name: '新井 空' }), mk('out', 2, { id: rs[rs.length - 1].id, name: '末 児' }), mk('in', 6, { id: 'Tz2', name: 'よその組', cls: 1 }), mk('out', 1, { id: rs[1].id, name: '済 児', status: 'done' })] }));
  });
  await mclick(p, '#seatCopy'); await p.waitForFunction(() => window.__copied);
  const t = await p.evaluate(() => window.__copied), L = t.split('\n').map(x => x.split('\t'));
  ok(L[0][0] === 'CSS席替え' && L[0][1] === '4年1組' && L.length === want.n + 4, '名簿をコピー：この組の人数分（' + L[0].join('・') + '）');
  ok(L[1].join() === '番号,名前,性別,k1:学力しんどさ,k2:長欠・不登校傾向,k3:問題行動,k7:賢い,離す,メール', '名簿をコピー：見出し ' + L[1].join());
  ok(L[2][1] === want.first && L[2][5] === '2' && L[2][7].split(',').includes(L[3][0]) && !L[4][7].split(',').includes(String(want.soft)), '名簿をコピー：程度と「離す」（「離したい」は入れない）');
  ok(L.slice(-2).map(r => [r[0], r[1], r[2], r[3].slice(5), r[4], r[5]].join()).join('/') === '転出入の予約,,転出,03-12,' + want.last + ',末 児/転出入の予約,,転入,03-15,' + want.last + ',新井 空', '名簿をコピー：この組の、まだの転出入の予約が日付の順に付く ' + JSON.stringify(L.slice(-2)));
  ok(!/ひみつ|離すわけ/.test(t) && !want.ids.some(id => t.includes(id)), '名簿をコピー：経緯・備考・児童IDは入れない');
  ok(/^\d{8}@kyoiku\.edu\.nishi\.or\.jp$/.test(want.mail) && L[2][8] === want.mail, '名簿をコピー：右端に児童のメール（校務盤の名簿に渡す） ' + L[2][8]);
  await p.click('.rbar [data-scope="grade"]');
  ok(await p.locator('#seatCopy').count() === 0, '名簿をコピー：学年の表示では出さない（自分の組だけを渡す）');
  ok(errs.length === 0, 'エラーなし ' + errs.join(' / '));
  await p.close();
}
// 上部の帯：1段に収める。学力・全校の事案・転入生は帯に出さない（名簿の管理・メニュー・クラスなしへ）
{
  const p = await newPage({ viewport: { width: 1093, height: 614 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const oneRow = sel => p.evaluate(s => { const bar = document.querySelector(s); return bar.getBoundingClientRect().height <= 48; }, sel);
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="4"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  ok(await oneRow('#main .rbar'), '1093px でも名簿の帯は1段');
  ok(await p.locator('.rbar [data-scope="school"]').count() === 0 && await p.locator('.rbar > #acadB').count() === 0, '名簿の帯に「学力」「全校の事案」のボタンは無い（学力は名簿の管理の中）');
  await mclick(p, '#trB'); await p.waitForSelector('#mfn');
  await p.fill('#mfn', '転入 タロウ'); await p.fill('#mfk', 'てんにゅう たろう'); await p.click('#min');
  await p.waitForFunction(() => /転入予定に足しました/.test(document.getElementById('toast').textContent));
  ok((await p.locator('.nonebox').textContent()).includes('転入 タロウ'), '転入予定の児童を「クラスなし」で足せる');
  // 今年度の組に転入：生年月日・住所まで入れ、続けて備考・兄弟の窓が開く
  await mclick(p, '#trB'); await p.waitForSelector('#mfn');
  await p.click('[data-mfc="1"]'); await p.fill('#mfn', '転入 ハナコ'); await p.fill('#mfk', 'てんにゅう はなこ'); await p.fill('#mfb', '2016/6/1'); await p.fill('#mfa', '大阪府西市中央一丁目1-1');
  await p.click('#min'); await p.waitForSelector('#mtx');
  const tk = await p.evaluate(() => { const d = App.st.data, y = d.years.find(y => y.fy === d.fy), r = y.rows.find(r => d.kids[r.id].name === '転入 ハナコ'); return r && [r.cls, d.kids[r.id].birth, d.kids[r.id].addr]; });
  ok(tk && tk[0] === 1 && tk[1] === '2016/6/1' && /中央一丁目/.test(tk[2]), '転入児童を今年度の2組に、生年月日・住所つきで足せ、続けて備考・兄弟の窓が開く');
  await p.keyboard.press('Escape');
  await toMenu(p); await p.click('[data-go="split"]'); await intoSplit(p);
  ok(await oneRow('.bar') && await p.locator('#trans').count() === 0, '1093px でもクラス分けの帯は1段・「転入生」のボタンは無い');
  ok(await p.locator('.board .chip', { hasText: '転入 タロウ' }).count() === 1, '「クラスなし」で足した転入予定の児童が盤面に入る');
  await toMenu(p); await p.click('[data-school]'); await p.waitForSelector('#main .state:has-text("全校の事案")');
  ok(true, 'メニュー画面から全校の事案を開ける');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 速く何度も押した時：同じ欄の保存は順に送り、最後の値だけが残る（後の値が先に届いて古い値で上書きされない）。読み込み中・保存中は点が回る
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.cell[data-k="k2"]');
  await p.evaluate(() => { const pf = App.pf(), f = pf.setAttrs; window.__calls = 0; window.__list = null; pf.setAttrs = function (list) { window.__calls++; window.__list = list; return new Promise(r => setTimeout(r, 600)).then(() => f.call(pf, list)); }; });
  const cell = p.locator('td.cell[data-k="k2"]').first();
  await cell.click(); await cell.click(); await cell.click();
  ok(await p.evaluate(() => window.__calls) === 0 && /保存(する)?（1件）/.test(await p.textContent('#rsave')), '欄を押しても送らず、「保存する（1件）」にためる');
  ok(await p.evaluate(() => document.body.classList.contains('vivid') && getComputedStyle(document.getElementById('rsave')).color === 'rgb(255, 255, 255)'), '既定の高コントラスト配色でも、青い「保存する」は白字');
  await p.click('#rsave'); await p.waitForSelector('#busy', { timeout: 2000 });
  ok(/保存中/.test(await p.textContent('#busy')) && await p.locator('#busy .ldots').count() === 1, '保存を押すと、画面の中央に「保存中」と回る点を重ねる');
  ok(!(await p.locator('#save').isVisible()) || !/保存中/.test(await p.textContent('#save')) || await p.evaluate(() => getComputedStyle(document.getElementById('save')).visibility === 'hidden'), '中央に出している間、上の「保存中」は出さない（二重にしない）');
  await p.waitForFunction(() => !document.getElementById('busy'), null, { timeout: 5000 });
  const id = await cell.getAttribute('data-cell');
  const kept = await p.evaluate(id => { const d = App.st.data, r = d.years.find(y => y.fy === d.fy).rows.find(x => x.id === id); return r.a.k2 | 0; }, id);
  const L = await p.evaluate(() => window.__list);
  ok(await p.evaluate(() => window.__calls) === 1 && L.length === 1 && L[0].v === kept && /保存済み/.test(await p.textContent('#rsave')), '3回押しても1回で、最後の値を送る');
  await cell.click(); p.once('dialog', d => d.dismiss()); await toMenu(p);
  ok(await p.locator('#rsave').count() === 1, '保存していない変更があると、離れる前に確かめる（キャンセルで残る）');
  await p.close();
}
// 誤操作の守り：打った後に窓の外・Esc で閉じかけたら確かめる。設定を保存せずに離れる時も確かめる。番号は2桁を続けて打てる
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.memo');
  await p.locator('td.memo').nth(2).click(); await p.waitForSelector('#mtx'); await p.fill('#mtx', '書きかけのメモ');
  let asked = 0; p.once('dialog', d => { asked++; d.dismiss(); });
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  ok(asked === 1 && await p.locator('#mtx').count() === 1, '打った後に Esc を押すと確かめ、「キャンセル」なら窓は閉じない');
  p.once('dialog', d => d.accept()); await p.mouse.click(5, 700); await p.waitForTimeout(200);
  ok(await p.locator('#mtx').count() === 0, '窓の外を押して「OK」なら閉じる');
  await p.locator('[data-kedit]').first().click(); await p.waitForSelector('#keno');
  await p.fill('#keno', ''); await p.type('#keno', '12');
  ok(await p.inputValue('#keno') === '12', '出席番号に2桁を続けて打てる（打つたびに窓を作り直さない）');
  await p.locator('.dlg [data-act="close"]').click();
  await toMenu(p); await p.click('[data-go="settings"]'); await p.waitForSelector('[data-aopen="k1"]');
  await p.click('[data-aopen="k1"]'); await p.fill('[data-al="k1"]', '学習の支援X');
  p.once('dialog', d => d.dismiss()); await toMenu(p); await p.waitForTimeout(200);
  ok(await p.locator('[data-al="k1"]').count() === 1, '設定を保存せずに離れようとすると確かめ、「キャンセル」なら残る');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 交流級：貼った表に組の列が無くても、その学年の名簿の全学級とクラスなしから選べる
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="4"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  const ncls = await p.evaluate(() => { const d = App.st.data, y = d.years.find(y => y.fy === d.fy); return Math.max(...y.rows.map(r => r.cls)) + 1; });
  await mclick(p, '#paste'); await p.waitForSelector('#ptxt');
  await p.fill('#ptxt', ['児童ID\t学年\t組\t番号\t名前\tよみ\t性別', '49990001\t4\tひまわり\t1\t特支 ハナ\tとくし はな\t女'].join('\n'));
  await p.waitForSelector('.spbox');
  const opts = await p.locator('.spbox [data-spa]').allTextContents();
  ok(opts.length === ncls + 1 && opts[opts.length - 1] === 'クラスなし', '交流級は名簿の全学級（' + ncls + '）とクラスなしから選べる：' + opts.join('・'));
  await p.close();
}
// 組の数：名簿の帯で空の組を足し・減らす。案を作る窓で組の数を選び、3組の案と4組の案を並べて持てる
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  const tabs0 = await p.locator('#main .rbar [data-cls]').count();
  await mclick(p, '#ncPlus'); await p.waitForFunction(() => /組にしました/.test(document.getElementById('toast').textContent));
  ok(await p.locator('#main .rbar [data-cls]').count() === tabs0 + 1, '名簿の帯で組を1つ増やすと、空の組の見出しが増える');
  await mclick(p, '#ncMinus'); await p.waitForFunction(n => document.querySelectorAll('#main .rbar [data-cls]').length === n, tabs0);
  ok(true, '空の最後の組は減らせる');
  ok(await p.evaluate(() => document.getElementById('ncMinus').disabled), '児童のいる組は減らせない（ボタンが押せない）');
  await mclick(p, '#ncPlus'); await p.waitForFunction(() => /組にしました/.test(document.getElementById('toast').textContent));
  await toMenu(p); await p.click('[data-go="split"]'); await p.waitForSelector('.tree');
  ok(/4クラスの場合/.test(await p.textContent('[data-tn="rule"]')), '最初の大枠の組の数は、名簿の組の数（4組）から始まる');
  await p.click('[data-tn="rule"]'); await p.click('#trcopy'); await p.fill('#tnm', '3組にした場合'); await p.keyboard.press('Enter');
  await p.click('[data-rnc="-1"]'); await p.waitForFunction(() => /3クラス・/.test(document.querySelector('.tree .tn[data-tn^="rx"]').textContent));
  ok(await p.locator('.tree .tn[data-tn^="rx"]').count() === 1 && await p.locator('.tplus[data-tplus="R"]').count() === 1, '大枠を写すと1層目に2つ並ぶ（大枠を足す＋は案が無くても出る）');
  ok(await p.locator('.tree .tn.dash[data-tn^="a"]').count() === 2, '新しい大枠にも、分け方は破線の「＋ 分け方を作る」で出る');
  await p.click('.tree .tn[data-tn^="a"]:not([data-tn="as"])'); await p.fill('#tnm', '3組用'); await p.keyboard.press('Enter'); await p.click('#tmk'); await p.waitForFunction(() => !document.body.classList.contains('busywait'));
  await p.click('#tedit'); await p.waitForSelector('.board .chip');
  ok(await p.locator('.board .col').count() === 3, '3組の作り方で3組の案を作れる');
  await p.click('#totree'); await p.click('[data-tn="as"]'); await p.fill('#tnm', '4組用'); await p.keyboard.press('Enter'); await p.click('#tmk'); await p.waitForFunction(() => !document.body.classList.contains('busywait'));
  await p.click('#tedit'); await p.waitForFunction(() => document.querySelectorAll('.board .col').length === 4);
  ok(true, '4組の案も作れ、案ごとに組の数を持つ');
  await p.keyboard.press('Control+ArrowLeft').catch(() => {});
  const ncs = await p.evaluate(() => App.screens.split.state().plans.map(q => q.nc));
  ok(ncs.join(',') === '3,4', '案の組の数：' + ncs.join(','));
  await p.click('#totree'); await p.waitForSelector('.tree');
  ok(await p.locator('.tree .tn[data-tn^="m"]').count() === 2, '全体図に作り方が2つ並ぶ');
  for (let i = 0; i < 8; i++) { await p.click('[data-tn="ms"]'); await p.click('#tmk'); await p.waitForFunction(() => !document.body.classList.contains('busywait')); }
  await p.click('[data-tn="ms"]');
  ok(await p.locator('#tmk[disabled]').count() === 1 && /（全10\/10）/.test(await p.textContent('.tband.b2 .tbh')), '案は10まで：10あると作るボタンが押せず、原案と調整案を合わせた数を出す');
  // 上限の時、原案を動かすと断る（原案を黙って書き換えない）
  { const L = await p.evaluate(() => App.screens.split.state().plans.filter(q => !q.parent)[0].letter);
    await p.click('[data-tn="p' + L + '"]'); await p.click('#tedit'); await p.waitForSelector('.board .chip');
    const sig0 = await p.evaluate(() => { const S = App.screens.split.state(); return Array.from(S.plans[S.active].asg).join(','); });
    const pr = await p.evaluate(() => { const S = App.screens.split.state(), q = S.plans[S.active].asg, c = [...document.querySelectorAll('.board .chip')].map(e => +e.dataset.i), a = c[0]; return [a, c.find(i => q[i] !== q[a])]; });
    await p.click('.board .chip[data-i="' + pr[0] + '"]'); await p.click('.board .chip[data-i="' + pr[1] + '"]');
    const r = await p.evaluate(() => { const S = App.screens.split.state(); return { n: S.plans.length, sig: Array.from(S.plans[S.active].asg).join(','), dlg: !!document.querySelector('.dlg'), t: document.getElementById('toast').textContent }; });
    ok(r.n === 10 && r.sig === sig0 && !r.dlg && /調整案を作れません/.test(r.t), '案が10ある時、原案を動かすと断り、原案は変わらない');
    await p.keyboard.press('Escape'); await p.click('#totree'); await p.waitForSelector('.tree'); }
  // 前の案を消しても、開いていた案はそのまま
  { const r0 = await p.evaluate(() => { const S = App.screens.split.state(); S.active = 5; return [S.plans[5].letter, S.plans[1].letter]; });
    await p.click('[data-tn="p' + r0[1] + '"]'); await p.click('#tdelp'); await p.click('[data-act="ok"]');
    await p.waitForFunction(() => !document.body.classList.contains('busywait'));
    ok(await p.evaluate(() => { const S = App.screens.split.state(); return S.plans[S.active].letter; }) === r0[0], '前の案を消しても、開いていた案はそのまま'); }
  // 学年の決まり：一覧で組を選んで保存すると、合わない案に違反が出る
  await p.click('[data-tn="rule"]');
  const kid = await p.evaluate(() => { const S = App.screens.split.state(), p0 = S.plans[0], i = S.P.kids.findIndex((s, j) => !s.tr && !S.ctx.SP[j]); return { id: S.P.kids[i].id, k: (p0.asg[i] + 1) % p0.nc }; });
  await p.selectOption('[data-rfx="' + kid.id + '"]', String(kid.k)); await p.click('#ssave');
  await p.waitForFunction(() => !document.body.classList.contains('busywait') && document.querySelector('.tree'));
  ok(await p.locator('.tree .tn.plan.bad').count() >= 1, '学年の決まりを変えると、合わない案に違反が出る');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 名簿を一覧表で直す：表のマスで直して、まとめて保存。番号が重なると保存しない
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.nm');
  await mclick(p, '#bulkB'); await p.waitForSelector('table.bulk');
  const ids = await p.locator('table.bulk tr[data-bkr]').evaluateAll(es => es.slice(0, 2).map(e => e.dataset.bkr));
  await p.fill(`[data-bk="${ids[0]}:name"]`, '一覧 タロウ'); await p.fill(`[data-bk="${ids[0]}:addr"]`, '大阪府西市一覧町1-1');
  await p.selectOption(`[data-bk="${ids[1]}:male"]`, '0');
  const no0 = await p.inputValue(`[data-bk="${ids[0]}:no"]`); await p.fill(`[data-bk="${ids[1]}:no"]`, no0);
  await p.click('#bksave');
  ok(await p.locator('table.bulk').count() === 1 && /番号が重なっています/.test(await p.textContent('#bkinfo')), '一覧表：番号が重なると保存しない');
  { const other = await p.evaluate(() => { const d = App.st.data, y = d.years.find(y => y.fy === d.fy), r = y.rows.find(r => r.cls === 1); return r.no; });
    await p.fill(`[data-bk="${ids[1]}:no"]`, String(other)); await p.selectOption(`[data-bk="${ids[1]}:cls"]`, '1');
    ok(/番号が重なっています/.test(await p.textContent('#bkinfo')), '一覧表：ほかの組へ移した先の番号と重なっても知らせる');
    await p.selectOption(`[data-bk="${ids[1]}:cls"]`, '0'); }
  await p.fill(`[data-bk="${ids[1]}:no"]`, '77'); await p.click('#bksave');
  await p.waitForFunction(() => /人の名簿を直しました/.test(document.getElementById('toast').textContent));
  const got = await p.evaluate(ids => { const d = App.st.data; return [d.kids[ids[0]].name, d.kids[ids[0]].addr, d.kids[ids[1]].male, d.years.find(y => y.fy === d.fy).rows.find(r => r.id === ids[1]).no]; }, ids);
  ok(got[0] === '一覧 タロウ' && /一覧町/.test(got[1]) && got[2] === false && got[3] === 77, '一覧表で名前・住所・性別・番号をまとめて直せる');
  await mclick(p, '#bulkB'); await p.waitForSelector('table.bulk'); await p.click(`[data-bks="${ids[0]}"]`); await p.waitForSelector('#mtx');
  ok(true, '一覧表の「兄弟…」で兄弟・備考の窓が開く'); await p.keyboard.press('Escape');
  { // 直した所がある時の「兄弟…」：断らずに、保存してから開く。名前で先に示し、表は動かさない
    await mclick(p, '#bulkB'); await p.waitForSelector('table.bulk');
    const sib = `[data-bks="${ids[0]}"]`, box = () => p.locator(sib).evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round).join(); });
    await p.waitForTimeout(400); // 窓の開く動きが終わってから測る
    const b0 = await box(); await p.fill(`[data-bk="${ids[0]}:name"]`, '一覧 ハナコ');
    ok(await p.textContent(sib) === '保存して兄弟…' && await box() === b0, '一覧表：直すと「保存して兄弟…」に変わり、位置と幅は動かない');
    const no = await p.inputValue(`[data-bk="${ids[0]}:no"]`); await p.fill(`[data-bk="${ids[0]}:no"]`, '77'); await p.click(sib);
    ok(await p.locator('table.bulk').count() === 1 && await p.locator('#mtx').count() === 0, '一覧表：番号が重なっている時は、保存も兄弟の窓もせずに残る');
    await p.fill(`[data-bk="${ids[0]}:no"]`, no); await p.click(sib); await p.waitForSelector('#mtx');
    ok(await p.evaluate(i => App.st.data.kids[i].name, ids[0]) === '一覧 ハナコ' && /ハナコ/.test(await p.textContent('.dlg')), '一覧表：「保存して兄弟…」で保存され、直した名前で兄弟の窓が開く');
    await p.keyboard.press('Escape');
  }
  { // 名簿の欄に保存していない変更がある時の「一覧表で直す」：断らずに、保存してから開く
    const td = p.locator('td.cc[data-k="k1"]').first(); await td.click({ position: { x: 6, y: 6 } });
    ok(/保存して一覧表で直す…（1件）/.test(await p.textContent('#bulkB')), '名簿の欄を変えると、「保存して一覧表で直す…（1件）」に変わる');
    await mclick(p, '#bulkB'); await p.waitForSelector('table.bulk');
    ok(/保存済み/.test(await p.textContent('#rsave')), '保存してから一覧表が開く（変更は残る）'); await p.keyboard.press('Escape');
  }
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 外字・異体字：画面では普通の字（外字は設定の置き換え表、無ければ〓）。元の字は残し、直していなければ元の字で保存する
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  const r = await p.evaluate(() => {
    App.settings.gaiji = { '\uE001': '髙' };
    const d = { kids: { a: { name: '\uE001木 葛\uDB40\uDD00子', kana: 'たかぎ' }, b: { name: '\uE002田', kana: '' } } };
    App.normKids(d);
    return [d.kids.a.name, d.kids.a.nameRaw, d.kids.b.name, App.rawIf(d.kids.a, 'name', '髙木 葛子'), App.rawIf(d.kids.a, 'name', '高木 葛子')];
  });
  ok(r[0] === '髙木 葛子' && r[1] === '\uE001木 葛\uDB40\uDD00子', '外字は置き換え表の字、異体字は普通の字で出し、元の字は残す：' + r[0]);
  ok(r[2] === '〓田', '置き換え表に無い外字は〓');
  ok(r[3] === '\uE001木 葛\uDB40\uDD00子' && r[4] === '高木 葛子', '名前を直していなければ元の字で保存し、直したらその字で保存する');
  await p.close();
}
// 外字の一覧：名簿に出てくる外字と使っている児童を並べ、右の欄に入れた字が置き換え表に入る
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.evaluate(() => { App.pf().gaijiFound = () => Promise.resolve([{ ch: '\uE001', code: 'U+E001', n: 2, who: [{ name: '\uE001木 ハナ', fy: 2026, grade: 3, cls: 1 }] }]); });
  await p.click('[data-go="settings"]'); await p.click('[data-stab="names"]'); await p.waitForSelector('.gjfound');
  ok(/〓木 ハナ（2026年度 3年2組）/.test(await p.textContent('.gjfound')), '外字の一覧に、使っている児童と学年・組が出る');
  await p.fill('[data-gj="U+E001"]', '髙'); await p.click('#ssave');
  await p.waitForFunction(() => App.settings && App.settings.gaiji && App.settings.gaiji['\uE001'] === '髙', null, { timeout: 5000 });
  ok(true, '右の欄に入れた字が、置き換え表に保存される');
  await p.close();
}
// 外字：児童の情報の窓（名前を直す所）からも、外字の置き換えを決められる
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('[data-kedit]');
  const id = await p.locator('[data-kedit]').first().getAttribute('data-kedit');
  await p.evaluate(id => { const k = App.st.data.kids[id]; k.name = '\uE005田 ハナ'; delete k.nameRaw; App.normKids(App.st.data); }, id);
  await p.click(`[data-kedit="${id}"]`); await p.waitForSelector('.gjbox');
  ok(/〓/.test(await p.textContent('.gjbox')) && (await p.inputValue('#kename')).startsWith('〓'), '名前に外字があると、児童の情報の窓に外字の欄が出る');
  await p.fill('[data-kgj="U+E005"]', '濵'); await p.click('#kgjsave');
  await p.waitForFunction(() => /外字を置き換えました/.test(document.getElementById('toast').textContent));
  ok((await p.inputValue('#kename')) === '濵田 ハナ' && await p.evaluate(id => App.st.data.kids[id].name === '濵田 ハナ' && App.settings.gaiji['\uE005'] === '濵', id), '窓から置き換えると、名前の表示と置き換え表の両方に入る');
  await p.close();
}
// SSS：名前・つける離すの今の学年と組・名簿から個人票・事案のゴミ箱
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn');
  ok(await p.title() === 'CSS' && (await p.textContent('#appname')) === 'CSS', 'タブと左上の名前は CSS');
  ok((await p.textContent('#mfull')) === 'CSS（児童理解支援システム）', 'メニューの下に正式な名前');
  // メニュー：3つのボタンに件数、下に最近の記録。表示は先生ごとに切り替える
  await p.click('[data-g="5"]'); await p.waitForSelector('.mrecent .mrow');
  ok(await p.locator('.bigs3 .big').count() === 3 && await p.locator('.bigs3 .big span:not(.mchips)').count() === 0, '3つのボタンに説明文は無い');
  ok(/対応中 \d+件/.test(await p.locator('[data-go="incidents"] .mchips').textContent()), '事案のボタンに対応中の件数');
  const bx = await p.locator('.bigs3 .big').evaluateAll(es => es.map(e => e.getBoundingClientRect())); ok(Math.abs(bx[0].width - bx[2].width) < 2 && bx[1].left >= bx[0].right && Math.abs(bx[0].height - bx[2].height) < 1, '3つは均等割りで同じ高さ');
  const w5 = (await p.locator('.bigs3 .big[data-go="roster"]').boundingBox()).width;
  await p.click('[data-g="6"]'); await p.waitForSelector('.bigs3 .bslot', { state: 'attached' }); await p.waitForSelector('.bigs3 .big[data-go="roster"]'); // 描き直しの途中で測らない
  const w6 = await p.waitForFunction(() => { const e = document.querySelector('.bigs3 .big[data-go="roster"]'); return e && e.getBoundingClientRect().width; }).then(h => h.jsonValue()); // 描き直しで一瞬消えても、出てから測る
  ok(await p.locator('.bigs3 [data-go="split"]').count() === 0 && Math.abs(w6 - w5) < 1, '6年はクラス分けの場所を空け、名簿のボタンの幅は変えない');
  { const hs = await p.locator('.bigs3 > *').evaluateAll(es => es.map(e => e.getBoundingClientRect().height)); ok(hs.every(h => Math.abs(h - bx[0].height) < 1), '6年でもボタンの高さは5年と同じ（' + hs.map(Math.round).join('・') + '）'); }
  await p.click('[data-g="5"]'); await p.waitForSelector('.mrecent .mrow');
  { const ys = await p.locator('.bigs3 .big b').evaluateAll(es => es.map(e => Math.round(e.getBoundingClientRect().top))); ok(new Set(ys).size === 1, '札のあるなしで機能の名前の高さが変わらない（' + ys.join('・') + '）'); }
  { const xs = await p.locator('.mrow').evaluateAll(es => es.map(e => { const r = document.createRange(); r.selectNodeContents(e.querySelector('.md').childNodes[1]); return Math.round(r.getBoundingClientRect().left) + ':' + Math.round(e.querySelector('.mt').getBoundingClientRect().left); }));
    const t0 = await p.locator('.mrow .mt').first().textContent();
    ok(new Set(xs).size === 1 && !/^\d+月\d+日/.test(t0), '最近の記録は日付の / と題名の1文字目が縦に揃い、題名の頭の「〇月〇日」は省く（' + xs[0] + '）'); }
  { await p.click('[data-dd="mview"]'); const pb = await p.locator('.mfoot .ddpop').boundingBox(), bb = await p.locator('[data-dd="mview"]').boundingBox(); ok(pb.y + pb.height <= bb.y, '「表示 ▾」は上へ開く'); await p.click('[data-dd="mview"]'); }
  await mclick(p, '#mv-recent'); ok(await p.locator('.mrecent').count() === 0, '表示で最近の記録を消せる');
  await mclick(p, '#mv-inc'); ok((await p.locator('[data-go="incidents"] .mchips').textContent()) === '', '表示で事案の件数を消せる（札の行の場所は残す）');
  await mclick(p, '#mv-recent'); await mclick(p, '#mv-inc'); await p.waitForSelector('.mrecent .mrow');
  await p.locator('.mrecent .mrow').first().click(); await p.waitForSelector('#itrash');
  ok(true, '最近の記録を押すとその事案が開く');
  await toMenu(p); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.pr');
  const q = await p.locator('td.pr').first().boundingBox(); await p.mouse.click(q.x + q.width - 4, q.y + q.height - 4);
  await p.waitForSelector('.dlg[aria-label="つける・離す"]');
  ok(/（3年\d組）/.test(await p.locator('.dlg[aria-label="つける・離す"] h2').textContent()), 'つける離すの窓に今の学年と組（例：3年1組）');
  await p.keyboard.press('Escape');
  await mclick(p, '#rprint'); await p.waitForSelector('#printbox .pc');
  ok(await p.locator('#printbox .pp').count() >= 1 && /年度 3年 1組/.test(await p.locator('#printbox .pp-h').first().textContent()), '名簿の画面から、その組の個人票を印刷できる');
  ok(await p.evaluate(() => { const f = document.querySelector('#printbox .pc.f .pc-name'), m = document.querySelector('#printbox .pc.m .pc-name'); return f && m && getComputedStyle(f).color === 'rgb(200, 16, 46)' && getComputedStyle(m).color === 'rgb(0, 0, 0)'; }), '個人票の名前は、女子は赤・男子は黒');
  await p.click('#pclose');
  await toMenu(p); await p.click('[data-go="incidents"]'); await p.waitForSelector('.icard');
  const n0 = await p.locator('.icard').count();
  await p.locator('.icard').first().click(); await p.waitForSelector('#itrash');
  p.once('dialog', d => d.accept()); await p.click('#itrash');
  await p.waitForFunction(() => /ゴミ箱へ移しました/.test(document.getElementById('toast').textContent));
  await p.waitForSelector('.icard');
  ok(await p.locator('.icard').count() === n0 - 1, '事案をゴミ箱へ移すと一覧から消える');
  await p.click('#itrashbox'); await p.waitForSelector('[data-trs]');
  await p.click('[data-trs]'); await p.waitForFunction(() => /ゴミ箱から戻しました/.test(document.getElementById('toast').textContent));
  await p.keyboard.press('Escape'); await p.waitForSelector('.icard');
  ok(await p.locator('.icard').count() === n0, 'ゴミ箱から戻すと一覧に戻る');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// よみがカタカナの名簿でも、ひらがなで児童を探せる（事案の一覧・関係する児童・つける離す・転出入の予約）
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.mchip');
  const k = await p.evaluate(async () => { const pf = App.pf(), g = App.st.grade, b = await pf.boot(g), id = b.incidents[0].ids[0], r = b.years.find(y => y.fy === b.fy).rows.find(r => r.id === id); await pf.updateKid(b.fy, g, id, { ...b.kids[id], cls: r.cls, no: r.no, name: '検索 花子', kana: 'ケンサク ハナコ' }); App.saveGen++; return id; });
  await p.click('[data-go="incidents"]'); await p.waitForSelector('.icard'); const n0 = await p.locator('.icard').count();
  await p.fill('#iq', 'けんさく'); await p.waitForFunction(n => { const c = document.querySelectorAll('.icard').length; return c > 0 && c < n; }, n0); ok(true, '事案の一覧を、児童のよみ（ひらがな）で探せる');
  await p.click('#iadd2nd'); await p.waitForSelector('#fQ'); for (const q of ['けんさく', 'ケンサク', 'さくはなこ']) { await p.fill('#fQ', q); ok(await p.locator('[data-pick="' + k + '"]').count() === 1, '関係する児童を「' + q + '」で探せる'); }
  await p.fill('#fQ', ''); await p.evaluate(() => App.go('roster')); await p.waitForSelector('td.memo.cc');
  await mclick(p, '#resvB'); await p.click('[data-rvnew="out"]'); await p.fill('#fQ', 'けんさく'); ok(await p.locator('[data-rvadd="' + k + '"]').count() === 1, '転出入の予約でも、ひらがなで探せる');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / ')); await p.close();
}
// 事案の題名：記録の見出しから題名だけを直す。関係図・報告書は変わらない
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.mchip');
  await p.click('[data-go="incidents"]'); await p.waitForSelector('.icard'); const id = +(await p.locator('.icard').first().getAttribute('data-isel'));
  await p.locator('.icard').first().click(); await p.waitForSelector('#ititle');
  const get = () => p.evaluate(id => App.pf().incident(id), id), a = await get();
  await p.click('#ititle'); ok(await p.inputValue('#itx') === a.title && await p.evaluate(() => document.activeElement.id) === 'itx', '今の題名が入った欄にすぐ打てる');
  await p.fill('#itx', '直した題名 <b>'); if (process.env.SHOT3) await p.screenshot({ path: process.env.SHOT3 }); await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.querySelector('.itl h2').textContent === '直した題名 <b>'); if (process.env.SHOT4) await p.screenshot({ path: process.env.SHOT4 }); const b = await get();
  ok(b.title === '直した題名 <b>' && JSON.stringify([a.diagram, a.report, a.type, a.date, a.dateEnd, a.url, a.detail, a.ids]) === JSON.stringify([b.diagram, b.report, b.type, b.date, b.dateEnd, b.url, b.detail, b.ids]), '題名だけが変わり、ほかの内容は変わらない');
  await p.click('#ihome'); ok((await p.textContent('[data-isel="' + id + '"] b')) === '直した題名 <b>', '一覧の題名も変わる');
  await p.click('[data-isel="' + id + '"]'); await p.click('#ititle'); await p.fill('#itx', ''); await p.click('.dlg [data-act="ok"]');
  await p.waitForFunction(() => /の事案$/.test(document.querySelector('.itl h2').textContent)); ok(true, '空にすると「種別の事案」に戻る');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / ')); await p.close();
}
// 先生の意見：絞り込みのボタン・記録に出す名前・個人票の学年ごとの事案数
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + DIST); await p.waitForSelector('.mchip'); // 件数の札が出る＝メニューの描き直しが終わってから押す（押している途中に描き直すとクリックが失われる）
  ok(await p.locator('.mname #mnm').count() === 1, '名前の無い先生には、メニューで名前を聞く');
  await p.fill('#mnm', '山田'); await p.click('#mnmok'); await p.waitForFunction(() => App.me.name === '山田' && !document.querySelector('.mname')); // 知らせの文は遅い端末で消えた後に見ることがあるので、登録の結果で待つ
  ok(await p.locator('.mname').count() === 0 && await p.evaluate(() => App.who(App.me.email)) === '山田', '登録すると欄が消え、記録に名前が出る');
  ok(await p.evaluate(() => App.who('sato@' + CONFIG.TEACHER_DOMAIN)) === '佐藤' && await p.evaluate(() => App.who('nobody@' + CONFIG.TEACHER_DOMAIN)) === 'nobody', '一覧の名前を使い、無ければメールの@より前');
  await p.click('[data-g="5"]'); await p.click('[data-go="incidents"]'); await p.waitForSelector('.icard');
  ok((await p.textContent('#ihset')).trim() === '絞り込み', '検索欄の横に「絞り込み」のボタン');
  await p.click('#ihset'); await p.click('[data-hf="rep:yes"]'); await p.keyboard.press('Escape');
  ok(/絞り込み中（1）/.test(await p.textContent('#ihset')), '絞り込むと、ボタンに選んだ数が出る');
  await p.click('#ihset'); await p.click('[data-hgr]'); await p.keyboard.press('Escape');
  await p.locator('.icard').first().click(); await p.waitForSelector('#iedit');
  ok(/最後に書いた人：(山田|佐藤)/.test(await p.textContent('.meta')), '事案に、最後に書いた人を名前で出す');
  await toMenu(p); await p.waitForSelector('.gbtn');
  await p.click('[data-g="3"]'); await p.click('[data-go="roster"]'); await p.waitForSelector('td.pr');
  await mclick(p, '#rprint'); await p.waitForSelector('#printbox .pc');
  ok(await p.locator('#printbox .pc-jy').count() > 0 && /^\d年\d+/.test(await p.locator('#printbox .pc-jy').first().textContent()), '個人票に、学年ごとの事案の件数が出る');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / '));
  await p.close();
}
// 全校の家庭数と転出入の予約
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } }), errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto('file://' + DIST); await p.waitForSelector('.rvgo');
  await p.waitForSelector('.mchip');
  ok(!/配慮あり/.test(await p.textContent('.menu')) && await p.evaluate(() => { const a = document.querySelector('.bcell .big b').getBoundingClientRect(), b = document.querySelector('.rvgo').getBoundingClientRect(), c = document.querySelector('.bcell').getBoundingClientRect(); return a.bottom <= b.top && b.bottom < c.bottom && b.height >= 32; }), 'メニューに配慮ありの人数は出さず、予約のボタンが名簿の名前に重ならない');
  await p.click('[data-go="families"]'); await p.waitForSelector('.ftab');
  const t = await p.evaluate(() => [...document.querySelectorAll('.ftab tbody tr')].map(r => [...r.querySelectorAll('.fcell b')].map(x => +x.textContent)));
  ok(t.length === 6 && t.every(r => r.slice(0, -1).reduce((a, b) => a + b, 0) === r.at(-1)) && t.reduce((a, r) => a + r.at(-1), 0) === +(await p.textContent('#fall')), '組の合計＝学年計、学年計の合計＝全校の家庭数');
  await p.click('[data-fc="3:0"]'); ok(await p.locator('.fkids li').count() === t[2][0], '数字を押すと、その数の児童の名前が出る'); await p.keyboard.press('Escape');
  { const cnt = async () => +(await p.textContent('#ftwin')).match(/(\d+)件/)[1], n0 = await cnt(), f0 = +(await p.textContent('#fall'));
    // 2人だけのまとまりを1つ作る（見本は同じ姓が多い）
    const two = await p.evaluate(async () => { const pf = App.pf(), b = await pf.boot(4), y = b.years.find(y => y.fy === b.fy), out = []; for (const c of [0, 1]) { const r = y.rows.find(r => r.cls === c && !(r.a.sib || []).length); await pf.updateKid(b.fy, 4, r.id, { ...b.kids[r.id], cls: c, no: r.no, name: '双葉 ' + 'アイ'[c], addr: '見本市8-8-8' }); out.push(r.id); } return out; });
    await toMenu(p); await p.click('[data-go="families"]'); await p.waitForSelector('#ftwin'); const n1 = await cnt();
    await p.click('#ftwin'); const up = p.locator('[data-twk$=":' + two[1] + '"]'); ok(await p.locator('#twsave').isDisabled() && /同じ住所/.test(await up.textContent()), '双子の要確認に、同じ学年・別の組・同じ姓の児童が出る ' + n0);
    await up.click(); ok(/双子の(弟|妹)/.test(await p.textContent('[data-twk$=":' + two[0] + '"]')) && /双子の(兄|姉)/.test(await up.textContent()), '2人なら、上の子を押すと残りが下の子になる');
    const other = p.locator('[data-twn]:not([data-twn="' + (await up.getAttribute('data-twk')).split(':')[0] + '"])').first(); await other.click(); await other.click(); await other.click();
    if (process.env.SHOT2) await p.screenshot({ path: process.env.SHOT2 });
    ok(/2件/.test(await p.textContent('#twsave')), '「双子でない」はもう一度押すと取り消せ、押した分の数がボタンに出る');
    await p.click('#twsave'); await p.waitForFunction(() => !document.querySelector('.twdlg'));
    ok(await cnt() === n1 - 2 && +(await p.textContent('#fall')) === f0 - 1, '保存すると要確認から消え、双子は1家庭になる'); t.length = 0; t.push(...await p.evaluate(() => [...document.querySelectorAll('.ftab tbody tr')].map(r => [...r.querySelectorAll('.fcell b')].map(x => +x.textContent)))); }
  await p.click('#fchk'); await p.locator('[data-fgo]').first().click(); await p.waitForSelector('.kidpop'); ok(true, '要確認の児童を名簿で開ける'); await p.keyboard.press('Escape');
  await toMenu(p); await p.waitForSelector('.gbtn'); await p.click('[data-g="3"]'); await p.click('.big[data-go="roster"]'); await p.waitForSelector('.hfam');
  ok((await p.textContent('.hfam')).includes('家庭数 ' + t[2][0]), '名簿の見出しの家庭数と、全校の表の数が同じ');
  await mclick(p, '#resvB'); await p.waitForSelector('.rvdlg .rvg');
  const kin = await p.evaluate(() => { const d = App.st.data, y = d.years.find(y => y.fy === d.fy), r = y.rows.find(r => (r.a.sib || []).some(s => s.id)); return [d.kids[r.id].name, r.id, r.a.sib.find(s => s.id).id]; });
  await p.click('[data-rvnew="out"]'); await p.click('#rvsave'); ok(await p.locator('#rvsave').count() === 1, '日付が無いと予約しない');
  await p.fill('#rvday', await p.evaluate(() => { const t = new Date(Date.now() + 3 * 864e5); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); }));
  await p.fill('#fQ', kin[0]); await p.click('#rvh [data-rvadd="' + kin[1] + '"]'); await p.click('.notebox [data-rvadd="' + kin[2] + '"]');
  ok(await p.locator('.rvs').count() === 2, '児童を選ぶと在校の兄弟が候補に出て、一緒に選べる');
  await p.click('#rvsave'); await p.waitForFunction(() => document.querySelectorAll('.rvg').length === 2);
  ok(/夜（20時台）/.test(await p.textContent('.rvg:has(.rvk.out)')), '転出の予約が夜の反映で一覧に入る');
  await p.click('.rvg:has(.rvk.out) [data-rvdel]'); await p.waitForFunction(() => document.querySelectorAll('.rvg').length === 1); ok(true, '予約を取り消せる');
  await p.click('[data-rvnew="in"]'); await p.fill('#rvday', (await p.evaluate(() => App.st.data.fy + 1)) + '-04-08'); await p.fill('[data-rvf="0:name"]', '転入 予定');
  ok(await p.locator('[data-rvc]').count() === 0 && /転入予定に入れて/.test(await p.textContent('.rvkid')), 'クラス替えの前の4月の転入は、組を選ばせずクラス分けに入れる');
  await p.click('#rvmore'); ok(await p.inputValue('[data-rvf="1:name"]') === '転入 ' && await p.inputValue('[data-rvf="0:name"]') === '転入 予定', '兄弟を足すと姓が入る');
  await p.click('#rvsave'); await p.waitForFunction(() => document.querySelectorAll('.rvg').length === 2);
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / ')); await p.close();
}
// いじめの解消の確認：メニューの知らせ →「まだ続ける」→「解消にする」
{
  const p = await newPage({ viewport: { width: 1366, height: 768 } }); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto('file://' + DIST); await p.waitForSelector('.gbtn'); await p.click('[data-g="4"]'); await p.waitForFunction(() => App.bootCached(4));
  const X = await p.evaluate(async () => {
    const Rp = globalThis.Report, t = new Date(), td = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
    const d = App.bootCached(4), ids = d.years.find(y => y.fy === d.fy).rows.slice(0, 2).map(r => r.id);
    const rp = Object.assign(Rp.emptyReport(), { status: 'watch', stopped: Rp.addDays(td, -100), level: 'light' });
    const x = await App.save(() => App.pf().addIncident({ url: '', title: '解消の試し', date: Rp.addDays(td, -120), type: 'いじめ', ids, diagram: null, report: rp }));
    return { id: x.id, ids, td, again: Rp.addMonths(td, 1) };
  });
  await p.evaluate(() => App.go('menu')); await p.waitForSelector('#mdue');
  const n0 = +(await p.textContent('#mdue')).match(/(\d+)件/)[1];
  await p.click('#mdue'); await p.waitForSelector('.icard'); ok(await p.locator('.icard').count() === n0 && await p.locator('.st-due').count() === n0, 'メニューの件数と、開いた一覧の件数が同じ ' + n0);
  await p.click('[data-isel="' + X.id + '"]'); await p.click('#iclose'); await p.click('#icok'); ok(await p.locator('.icdlg').count() === 1, '本人の様子が無いと解消にしない');
  await p.fill('#ict0', 'まだ不安がある'); await p.click('#icmore'); await p.waitForSelector('.icdlg', { state: 'detached' }); await p.waitForSelector('.iclose:not(.due)');
  let r = await p.evaluate(id => App.pf().incident(id).then(x => x.report), X.id);
  ok(r.status === 'watch' && r.again === X.again && r.s2.vi[0].t === 'まだ不安がある' && r.level === 'light', 'まだ続ける：1か月後にまた知らせ、様子が残り、報告の段階は変わらない');
  await p.click('[data-ist="closed"]'); await p.fill('#ict0', '苦痛は感じていない'); await p.click('#icok'); await p.waitForFunction(() => document.querySelector('[data-ist="closed"]').getAttribute('aria-pressed') === 'true');
  await p.click('[data-ist="open"]'); await p.waitForFunction(() => document.querySelector('[data-ist="open"]').getAttribute('aria-pressed') === 'true');
  await p.click('[data-ist="watch"]'); await p.waitForFunction(() => document.querySelector('[data-ist="watch"]').getAttribute('aria-pressed') === 'true');
  r = await p.evaluate(id => App.pf().incident(id).then(x => x.report), X.id); ok(r.stopped === X.td && !r.again && r.s2.vi.length === 2, '経過観察にした日が、止んだ日の初めの値になる');
  ok(!errs.length, '画面のエラーなし ' + errs.join(' / ')); await p.close();
}
await browser.close();
console.log(fails ? `\n${fails}件 NG` : '\nすべて ok');
process.exit(fails ? 1 : 0);
