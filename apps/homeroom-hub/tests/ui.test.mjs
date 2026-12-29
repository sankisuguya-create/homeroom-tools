// 画面の試験：node apps/homeroom-hub/tests/ui.test.mjs（Playwright が要る。先に python3 scripts/build.py）
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { gas, open, urls, ALL, ID, ID2, ID3, linked } from './page.mjs';
import { sampleBook } from './gas-mock.mjs';
const req = createRequire(import.meta.url);
let pw; try { pw = req('playwright'); } catch { pw = req(execSync('npm root -g').toString().trim() + '/playwright'); }
const browser = await pw.chromium.launch();
/* 引数：部分の名前（flow など）でその部分だけ、1〜3 でその組だけ（GitHub の検査は、3つの組を同時に流す）。無ければ全部。
   新しい部分は、必ずどれかの組に入れる（入っていないと、ここで止まる） */
const GROUPS = [['todo', 'font'], ['flow', 'size', 'rest'], ['zoom', 'feed', 'seat', 'roster', 'move']], only = process.argv[2] || '';
if (only && !GROUPS[only - 1] && !GROUPS.flat().includes(only)) throw new Error('知らない部分：' + only);
const part = n => { if (!GROUPS.flat().includes(n)) throw new Error('どの組にも入っていない部分：' + n); return !only || only === n || (GROUPS[only - 1] || []).includes(n); };
let ng = 0;
const ok = (name, v, got) => { if (!v) ng++; console.log((v ? '  ○ ' : '  × ') + name + (v ? '' : ' → ' + JSON.stringify(got))); };
const wait = (p, ms = 650) => p.waitForTimeout(ms);
/* 設定の中のボタンを押す */
const menu = async (p, s) => { const on = { '#absb': '[data-n=abs]', '#rosb': '[data-n=ros]' }[s]; if (on) { await p.evaluate(q => document.querySelector('#keys ' + q).click(), on); return; } if (await p.isHidden('#panel')) await p.click('#cfg'); if (/data-/.test(s) && !(await p.isVisible(s))) await p.click('#looks summary'); await p.click(s); };
const focus = async (p, id) => { await p.evaluate(i => document.querySelector(`#keys [data-n="${i}"]`).click(), id); await wait(p); };
/* 部品の真ん中・四すみ寄りを指して、狙ったアプリの部品に当たるか */
const aim = p => p.evaluate(() => { const T = window.HUB_TEST, bad = []; let n = 0;
  for (const i in T.NODES) { const s = T.slots(i, false); s.forEach((c, k) => { for (const f of [.25, .5, .75]) { const w = (132 - (s.length - 1) * 7) / s.length, q = T.at(i, -66 + k * (w + 7) + w * f, 46), r = T.probe(q[0], q[1]); n++; if (!r || r.n !== i || r.c !== c) bad.push([i, c, r && r.n, r && r.c]); } }); }
  return { n, bad }; });
/* 主役の画面：左右の相手どうし・主役・下の言葉が重ならず、画面からはみ出さないか */
/* 言葉の並びは「寄る」の見方で測り、はじめの見方（真上）に戻す */
const eye = async (p, m) => { await p.evaluate(m => document.querySelector(`[data-mode=${m}]`).click(), m); await wait(p, 900); };
const near = async p => { await eye(p, 'near'); const r = await nearBox(p); await eye(p, 'plan'); return r; };
const nearBox = p => p.evaluate(() => { const S = document.querySelector('#stage').getBoundingClientRect(), box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, bad = [];
  const w = window.HUB_TEST.wires(), mid = box(document.querySelector('#mid'));
  const t = [...document.querySelectorAll('.mini')].map((e, i) => { const r = [...e.querySelectorAll('span,small')].map(box); return { i, b: [Math.min(...r.map(x => x[0])), r[0][1], Math.max(...r.map(x => x[2])), r[r.length - 1][3]] }; });
  t.forEach(a => { if (a.b[0] < S.left - 1 || a.b[2] > S.right + 1 || a.b[1] < S.top - 1 || a.b[3] > S.bottom + 1) bad.push(['はみ出し', a.i, a.b]); const h = (p, q) => Math.min(p[2], q[2]) - Math.max(p[0], q[0]) > 1 && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > 1; if (h(a.b, mid)) bad.push(['下の言葉と重なる', a.i]); t.forEach(c => { if (c.i > a.i && h(a.b, c.b)) bad.push(['重なる', a.i, c.i]); }); });
  return { n: w.length, bad }; });

if (part('flow')) {
console.log('初めて開いた時');
{ const g = gas({}), { p, errors, close } = await open(browser, g);
  ok('登録の案内が出る', await p.isVisible('#first')); ok('中に入っている2つだけがはまり、ほかは孔', (await p.evaluate(() => Object.keys(HUB_TEST.NODES).filter(i => HUB_TEST.NODES[i].url).join())) === 'grp,clock');
  await p.click('#first button'); await p.click('#apps summary'); await p.fill('#paste', '宿題チェック　https://example.com/hw\nノート評価: https://example.com/note\nなぞ https://example.com/z\nCSS\n'); await p.click('#bulkgo'); await wait(p, 300);
  ok('まとめて貼ると、読めた分だけ入り、残りを知らせる', !!g.props.app_hw && !!g.props.app_note && /なぞ.*CSS/.test(await p.textContent('#bulk')), await p.textContent('#bulk'));
  await p.click('#appsx'); await wait(p, 200); ok('はまったアプリが押せる（同じアプリの画面も）', (await aim(p)).n === 15 && !(await aim(p)).bad.length, await aim(p)); ok('案内は消える', !(await p.isVisible('#first')));
  await focus(p, 'clock'); await p.evaluate(() => document.querySelector('#mid [data-act=open]').click()); ok('時計は、登録しなくても開く', (await p.evaluate(() => window.opened.join())) === 'http://hub.test/?app=clock', await p.evaluate(() => window.opened));
  { const q = await p.context().newPage(), errs = []; q.on('pageerror', e => errs.push(String(e)));
    for (const [id, title] of [['clock', '教室の時計'], ['grp', 'グループ分け']]) { await q.goto('http://hub.test/?app=' + id); ok(title + 'の画面が出る', (await q.title()) === title && await q.isVisible('#goMonitor'), await q.title());
      const [m] = await Promise.all([q.waitForEvent('popup'), q.click('#goMonitor')]); await wait(m, 300);
      ok('　映す窓に、見た目が付いて出る', await m.evaluate(() => document.querySelector('style').textContent.length > 500 && !/操作画面|\.app\{/.test(document.querySelector('style').textContent) && document.querySelector('#m').children.length > 0)); await m.close(); }
    ok('　エラーなし', !errs.length, errs); await q.close(); }
  ok('エラーなし', !errors.length, errors); await close(); }

console.log('ほかの先生に渡す文を貼る');
{ const g = gas({ app_note: JSON.stringify({ url: 'https://example.com/note' }) }), { p, errors, close } = await open(browser, g), app = i => JSON.parse(g.props['app_' + i] || '{}'), D = 'https://docs.google.com/spreadsheets/d/', put = async t => { await p.fill('#paste', t); await p.click('#bulkgo'); await wait(p, 300); return p.textContent('#bulk'); };
  await menu(p, '#reg'); await p.click('#apps summary');
  let t = await put(`宿題チェック　https://example.com/hw2　${D}${ID}/edit?gid=0#gid=0\n席替え ${D}${ID2}/edit\n人間関係分析：https://example.com/soc\n週案　${D}${ID3}/edit\n学習BASE　しまう\nノート評価：しまう`);
  ok('シートのURLと「しまう」も、1回で入る', app('hw').url === 'https://example.com/hw2' && app('hw').sheet === ID && app('base').st === 'rest' && app('note').st === 'rest' && app('note').url === 'https://example.com/note' && t === '3件を登録しました。2件をしまいました', [g.props, t]);
  ok('　分かれた行は合わさり、同じ登録の画面のシートは、もとのアプリに入る', app('soc').url === 'https://example.com/soc' && app('soc').sheet === ID2 && !g.props.app_seat, g.props);
  ok('　記録のシートの欄が無いアプリは、開く先になる', app('plan').url === `${D}${ID3}/edit` && !app('plan').sheet, app('plan'));
  await p.click('#share'); t = await p.inputValue('#paste'); ok('渡す文に、記録のシートのURLは入らず、しまったアプリが入る', !t.includes(ID + '/') && !t.includes(ID2) && /学習BASE　しまう/.test(t) && /ノート評価　しまう/.test(t), t);
  t = await p.textContent('#bulk'); ok('　自分の学級の物だけを知らせる', /宿題チェックは自分の学級の物/.test(t) && !/ノート評価/.test(t), t);
  const same = JSON.stringify(g.props); t = await put(`宿題チェック　${D}みじかい\nCSS　https://example.com/css`); ok('　1件でも読めないURLがあれば、1件も入れない', JSON.stringify(g.props) === same && /読めません/.test(t), t);
  t = await put('ノート評価　https://example.com/note\n学習BASE　https://example.com/base'); ok('　URLを書くと、しまったアプリが盤に戻る', !app('note').st && !app('base').st && t === '2件を登録しました', [app('note'), t]);
  ok('エラーなし', !errors.length, errors); await close(); }

console.log('いまの様子と、押した時');
{ const g = gas(), { p, errors, close } = await open(browser, g);
  let a = await aim(p); ok('部品の押し違いなし（' + a.n + '点）', !a.bad.length, a.bad);
  const n = await p.evaluate(() => ({ hw: HUB_TEST.NODES.hw.left, once: HUB_TEST.NODES.once.left, h: HUB_TEST.hgt('hw'), base: HUB_TEST.hgt('base'), now: document.querySelector('#now').textContent }));
  ok('宿題の残り3人・提出物の残り1件が高さに出る', n.hw === 3 && n.once === 1 && n.h === 15 && n.base === 0 && n.now === '9:30 の様子', n);
  const q = await p.evaluate(() => HUB_TEST.at('note', 0, 46)), s = await p.evaluate(() => document.querySelector('#stage').getBoundingClientRect().top);
  await p.mouse.click(q[0], q[1] + s); ok('「開く」で、登録したURLが開く', (await p.evaluate(() => opened[0])) === 'https://example.com/note');
  for (const [y, t] of [[17, 52], [73, 52], [130, 40], [200, 60], [290, 35], [0, 90]]) { await p.evaluate(v => HUB_TEST.setView(...v), [y, t]); await wait(p, 80); a = await aim(p); ok(`角度 ${y}・${t} でも押し違いなし`, a.bad.length === 0, a.bad.slice(0, 3)); }
  await p.evaluate(() => document.querySelector('#home').click()); await wait(p); await focus(p, 'seat');
  await p.click('.mini[data-l="ros>seat"]'); ok('手で貼る線は、やり方を伝える', /名簿をコピー/.test(await p.textContent('#note')));
  await p.click('#note [data-go]'); ok('そこから、写すもと（CSS）を開ける', (await p.evaluate(() => opened[opened.length - 1])) === 'https://example.com/css', await p.evaluate(() => opened));
  ok('エラーなし', !errors.length, errors); await close(); }

console.log('自動でつながった時（「ハブ連携」シート）');
{ const pr = urls(ALL); pr.app_css = JSON.stringify({ url: 'https://example.com/css', sheet: ID2 }); pr.app_x1 = JSON.stringify({ name: '学年だより', kind: 'send', url: 'https://example.com/x?a=1', sheet: ID3, links: [{ to: 'css', dir: 'from', what: '名簿' }] });
  const books = structuredClone(linked), g = gas(pr, books), { p, errors, close } = await open(browser, g);
  ok('届いていない時は高く上がり、線が途切れる。光は流さない', (await p.evaluate(() => HUB_TEST.hgt('x1'))) === 40 && (await p.evaluate(() => HUB_TEST.LINKS['css>x1'].gap > 0 && !document.querySelectorAll('#lights i').length)));
  { const at = await p.evaluate(() => { const s = HUB_TEST.seam('css>x1'), r = document.querySelector('#stage').getBoundingClientRect(); return [s[0] + r.left, s[1] + r.top]; }); await p.mouse.click(...at); ok('　切れ目を押すと、取り込みの画面が開く', (await p.evaluate(() => opened.pop())) === 'https://example.com/x?a=1&hub=import&from=css'); }
  await focus(p, 'x1'); ok('「いま取り込む」が出る', await p.evaluate(() => HUB_TEST.slots('x1', true).join() === 'sync,auto,open'));
  await p.click('.mini[data-l="css>x1"]'); await p.click('#note [data-pull]'); ok('取り込みは、受け取るアプリの画面を開く', (await p.evaluate(() => opened[0])) === 'https://example.com/x?a=1&hub=import&from=css', await p.evaluate(() => opened));
  books[ID3]['ハブ連携'][4][2] = '7'; await p.evaluate(() => document.querySelector('#now').click()); await wait(p); ok('戻って読み直すと「届きました」', /届きました/.test(await p.getAttribute('.mini[data-l="css>x1"]', 'aria-label')), await p.getAttribute('.mini[data-l="css>x1"]', 'aria-label'));
  books[ID3]['ハブ連携'].push(['止めた', 'css', '12番が<b>違います']); await p.evaluate(() => document.querySelector('#now').click()); await wait(p); await p.click('.mini[data-l="css>x1"]'); ok('止まった時は、理由が見える', /1件も書かずに止まっています.*12番が<b>違います/.test(await p.textContent('#note')), await p.textContent('#note'));
  ok('ハブは1件も書いていない', !g.wrote.length); ok('エラーなし', !errors.length, errors); await close(); }

console.log('様子を読む速さ：スプレッドシート1冊ずつを、同時に頼む');
{ const pr = urls(ALL); pr.app_css = JSON.stringify({ url: 'https://example.com/css', sheet: ID2 }); pr.app_x1 = JSON.stringify({ name: '学年だより', kind: 'send', url: 'https://example.com/x', sheet: ID3, links: [{ to: 'css', dir: 'from', what: '名簿' }] });
  const books = structuredClone(linked), g = gas(pr, books), { p, errors, close } = await open(browser, g);
  // 返事を手で返せるようにして、頼み方と、届いた順の出方を見る
  await p.evaluate(() => { const real = google.script.run, make = (y, z) => ({ withSuccessHandler: f => make(f, z), withFailureHandler: f => make(y, f), hubCall: (v, name, a) => { const box = { name, a }; real.withSuccessHandler(r => { box.go = () => y(r); box.no = () => z(new Error('時間切れ')); held.push(box); }).hubCall(v, name, a); } }); window.held = []; google.script.run = make(); });
  const again = async () => { await p.evaluate(() => { held.length = 0; document.querySelector('#now').click(); }); await wait(p, 300); }, give = (id, how = 'go') => p.evaluate(([i, h]) => held.find(x => x.name === 'apiStatus' && x.a[0].some(a => a.id === i))[h](), [id, how]), txt = () => p.textContent('#now'), left = () => p.evaluate(() => [HUB_TEST.NODES.hw.left, HUB_TEST.LINKS['css>x1'].st, HUB_TEST.NODES.x1.err || '']);
  await again(); const q = await p.evaluate(() => held.filter(x => x.name === 'apiStatus').map(x => x.a[0].map(a => a.id).sort().join()).sort());
  ok('1冊に1回ずつ、同じ冊のアプリはまとめて頼む', q.join('/') === 'css/hw,once/x1', q);
  books[ID3]['ハブ連携'][4][2] = '7'; books[ID2]['ハブ連携'][1][2] = '8'; await give('css'); await give('hw'); ok('読み直しは、そろうまで前の様子のまま（新旧を混ぜない）', /読んでいます/.test(await txt()) && String(await left()) === '3,wait,', await left()); await give('x1'); ok('そろうと、時刻が出る', /9:30 の様子/.test(await txt()), await txt());
  await again(); await give('css'); await give('hw'); await give('x1', 'no'); ok('1冊だけ読めない時は、その冊だけ「読めない」にし、ほかは出す', /9:30 の様子/.test(await txt()) && (await left())[0] === 3 && /時間切れ/.test((await left())[2]), await left());
  await again(); for (const i of ['css', 'hw', 'x1']) await give(i, 'no'); ok('全部読めない時は、前の様子を残して知らせる', (await txt()) === '読めません' && (await left())[0] === 3, [await txt(), await left()]);
  ok('エラーなし', !errors.length, errors); await close(); }

console.log('前に読んだ様子：開いたらすぐ出し、裏で読み直す');
{ const pr = urls(ALL); pr.app_note = JSON.stringify({ url: 'https://example.com/note', sheet: ID2 }); const books = { [ID2]: { 'ハブ連携': [['種類', '項目', '値'], ['更新', '', '2026-05-12 08:00'], ['残り', 'つ', '2']] } }, g = gas(pr, books), a = await open(browser, g); await a.close();
  const look = p => p.evaluate(() => [HUB_TEST.NODES.hw.left, HUB_TEST.NODES.note.left, HUB_TEST.hgt('hw'), document.querySelector('#spare').textContent].join('/')), go = p => p.evaluate(() => { const l = gate; window.gate = null; l.forEach(f => f()); });
  { books[ID2]['ハブ連携'][2][2] = '5'; const { p, errors, close } = await open(browser, g, undefined, { hold: true }), was = await look(p); ok('返事が1つも来ないうちに、前の様子が時刻つきで出る', /^3\/2\/[1-9]\d*\/9:30 の様子　読み直しています/.test(was), was);
    ok('　1日の仕事は、宿題チェックの様子と一緒に頼む（1冊1回＋席）', (await p.evaluate(() => gate.length)) <= 3, await p.evaluate(() => gate.length)); await go(p); await wait(p, 400); const now = await look(p); ok('　読み終わると、新しい様子に替わる', /^3\/5\/\d+\/$/.test(now) && (await p.isHidden('#spare')), now); ok('　エラーなし', !errors.length, errors); await close(); }
  { delete g.kept['st:' + ID2]; const { p, close } = await open(browser, g, undefined, { hold: true }), was = await look(p); ok('1冊でも前の様子が無ければ、出さずに待つ（混ぜない）', /^0\/0\/\d+\/$/.test(was), was); await close(); } }

console.log('足す・まとめる・しまう・消す');
{ const g = gas(), { p, errors, close } = await open(browser, g);
  const at = () => p.evaluate(() => Object.fromEntries(Object.values(HUB_TEST.NODES).map(n => [n.id, [n.x, n.y]]))), was = await at();
  await menu(p, '#reg'); await p.click('#add'); await p.fill('[name=name]', '<img src=x>'); await p.fill('[name=url]', 'http://だめ'); await p.click('[data-tie]'); await p.fill('[name=what0]', '名簿'); await p.click('form [type=submit]'); await wait(p, 300);
  ok('読めないURLは、入力を残したまま理由を出す', /https/.test(await p.textContent('#err')) && (await p.inputValue('[name=name]')) === '<img src=x>');
  await p.fill('[name=url]', 'https://example.com/n'); await p.click('form [type=submit]'); await wait(p, 300);
  const key = Object.keys(g.props).find(k => /^app_x/.test(k)), id = key.slice(4); ok('足すと、置き場を覚える', Array.isArray(JSON.parse(g.props[key]).at), g.props[key]);
  const now = await at(); ok('前からあるアプリは動かない', Object.keys(was).every(i => String(was[i]) === String(now[i]))); ok('名前の文字は命令として働かない', !(await p.$('#rows img[src="x"]')));
  await p.click('[data-row=grp]'); await p.click('[data-st=into]'); await p.click('form [type=submit]'); await wait(p, 200); ok('まとめる先を選ばないと保存しない', /選んで/.test(await p.textContent('#err')));
  await p.selectOption('[name=into]', 'seat'); await p.click('form [type=submit]'); await wait(p, 300); ok('まとめると、線が付け替わる', await p.evaluate(() => !HUB_TEST.NODES.grp && !!HUB_TEST.LINKS['abs>seat'])); ok('一覧に、まとめた先が出る', /席替えにまとめた/.test(await p.textContent('[data-row=grp]')));
  await p.click('[data-row=print]'); await p.click('[data-st=rest]'); await p.click('form [type=submit]'); await wait(p, 300); ok('しまう', await p.evaluate(() => !HUB_TEST.NODES.print) && JSON.parse(g.props.app_print).url);
  await p.click(`[data-row=${id}]`); await p.click('[data-del]'); ok('1回押しただけでは消えない', !!g.props[key]); await p.click('[data-del]'); await wait(p, 300); ok('2回目で消える', !g.props[key]);
  await p.keyboard.press('Escape'); ok('Escape で閉じる', !(await p.isVisible('#apps'))); ok('エラーなし', !errors.length, errors); await close(); }

}
if (part('rest')) {
console.log('見た目の設定');
{ const g = gas(); let o = await open(browser, g), p = o.p; await p.click('#cfg'); ok('見た目の設定は、畳んである', !(await p.isVisible('#panel [data-skin=clay]'))); await p.click('#looks summary'); for (const s of ['[data-skin=clay]', '[data-flow=pump]', '[data-paper="1"]', '[data-tags="1"]', '[data-btn=layer]', '[data-mode=plan]']) await p.click('#panel ' + s); await p.click('#panel [data-face=icon]'); await wait(p, 900);
  ok('先生ごとに覚える', g.props.look === JSON.stringify({ face: 'icon', btn: 'layer', tags: '1', mode: 'plan', skin: 'clay', flow: 'pump', paper: '1' }), g.props.look); await o.close();
  o = await open(browser, g); p = o.p; ok('開き直しても残る', await p.evaluate(() => document.body.classList.contains('paper') && document.querySelector('#panel [data-face=icon]').getAttribute('aria-pressed') === 'true')); await focus(p, 'css'); ok('真上の画面も崩れない', !(await near(p)).bad.length, await near(p)); ok('エラーなし', !o.errors.length, o.errors); await o.close(); }

}
if (part('size')) {
console.log('相手が多い時・画面の大きさ');
{ const pr = urls(ALL); for (let i = 1; i <= 8; i++) pr['app_x' + i] = JSON.stringify({ name: '追加のアプリ' + i, kind: i % 4 ? 'send' : 'tool', url: 'https://example.com/' + i, links: [{ to: i < 5 ? 'css' : 'hw', dir: i % 2 ? 'from' : 'to', what: '名簿と連絡先' }] });
  for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 600], [390, 844]]) for (const more of [0, 1]) {
    const { p, errors, close } = await open(browser, gas(more ? pr : urls(ALL)), { width: w, height: h }), a = await aim(p); ok(`${w}×${h}${more ? '・8個足した時' : ''}：押し違いなし`, !a.bad.length, a.bad);
    ok('　横にはみ出さない', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    for (const i of ['css', 'hw', 'soc']) { await focus(p, i); const r = await near(p); ok(`　${i} の相手 ${r.n} 件が読める`, !r.bad.length, r.bad); await p.evaluate(() => document.querySelector('[data-back]').click()); await wait(p, 600); }
    ok('　エラーなし', !errors.length, errors); await close();
  } }

}
if (part('rest')) {
console.log('欠席と、席・時間割');
{ const b = sampleBook(), wk = [['朝', '国', '算', '算', '体', '', ''], ...[1, 2, 3, 4].map(() => ['', '国', '', '', '', '', ''])], seat = { v: 'x', at: '2026/05/01 08:00', rows: [[18, 0, 0], [5, 80, 0], [7, 0, 72], [9, 200, 0]], han: [[18, 3], [5, 3], [7, 3], [9, 4]], sent: {} }; b['日の品目'].push(['2026-05-11', '1', '音読']);
  const { p, errors, close } = await open(browser, gas({ ...urls(ALL), seat: JSON.stringify(seat), tt: JSON.stringify({ weeks: { '2026-05-11': wk }, row: 0 }) }, { [ID]: b })); await p.evaluate(() => document.querySelector('#keys [data-page=k]').click()); await wait(p, 400);
  ok('欠席で人数の減った班と、隣が休みの児童が出る', await p.textContent('#absH') === '3班は2人／隣が休み　5番', await p.textContent('#absH')); ok('休み明けの児童に、受けていない授業が出る', /受けていない授業：算2・国・体/.test(await p.textContent('#bdk ul')), await p.textContent('#bdk ul'));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/abs.png' }); ok('　エラーなし', !errors.length, errors); await close(); }
console.log('グループ分け：目的を選ぶ');
{ const kids = Array.from({ length: 30 }, (_, i) => [String(i + 1), '組子 ' + String(i + 1).padStart(2, '0'), '', i % 2 ? '女' : '男', '']), SOC = 'D'.repeat(44), BASE = 'E'.repeat(44), rows = [];
  for (let n = 1; n <= 28; n++) for (const [k, ok] of [['a', 20 - n % 9], ['b', n <= 6 ? 8 : 19], ['c', n > 6 && n <= 12 ? 9 : 18]]) rows.push(['2026-05-11', 'L' + n, '3', '1', String(n), 'tamath', k, '20', String(ok), '', '', '', '{}', '1']);
  const books = { [SOC]: { '名簿': [['出席番号', '氏名'], ...kids.map(k => [k[0], k[1]])], '設定': [['学期', '最大出席番号', '除外番号'], ['1学期', '30', '']], '指名': [['学期', 'A', 'B'], ['1学期', '7', '8']], '観察': [['学期', '児童A', '児童B', '種類'], ['1学期', '1', '2', '犬猿']], '席': [['回', 'テンプレート', '児童番号', '班', 'x', 'y'], ...kids.map((k, i) => ['2026/05/01 08:00', '標準', k[0], String(i >> 2), '0', '0'])] },
    [BASE]: { facts_2026: [['week', 'lid', 'grade', 'cls', 'no', 'app', 'skill', 'n', 'ok', 'tn', 'sl', 'sl2', 'mis', 'sess'], ...rows], catalog: [['app', 'version', 'title', 'updated', 'json'], ['tamath', '1', '', '', JSON.stringify({ title: '算数タイムアタック', skills: [{ key: 'a', label: '7の段' }, { key: 'b', label: '8の段' }, { key: 'c', label: 'わり算' }] })]] } };
  const app = (i, sheet) => ({ ['app_' + i]: JSON.stringify({ url: 'https://example.com/' + i, sheet }) }), g = gas({ ...urls(ALL), ...app('soc', SOC), ...app('base', BASE), roster: JSON.stringify({ v: 'a', fy: 2026, grade: 3, cls: 1, at: '', rows: kids, sent: {} }) }, books), { p, errors, close } = await open(browser, g);
  await p.goto('http://hub.test/?app=grp'); await wait(p, 500); const S = () => p.evaluate(() => { const s = window.__gm.S; return { g: s.hist.at(-1).groups, keep: localStorage.getItem('group-maker-v1') }; }), note = () => p.textContent('#aimNote'), say = () => p.textContent('#aimSay'), shot = n => process.env.SHOT && p.screenshot({ path: process.env.SHOT + '/' + n + '.png' });
  const together = (g, a, b) => g.some(x => x.includes('-' + a) && x.includes('-' + b));
  ok('くじでも、席替えの「離す」を守る', !together((await S()).g, 1, 2) && /「離す」1組/.test(await note()), await note());
  await p.click('#segAim [data-v=new]'); await wait(p, 200); ok('初めての相手：席替えで同じ班だった2人が入らない', /初めての相手です|のうち[0-3]組/.test(await say()), await say()); ok('　孤立しやすい児童の組に、挙げた相手がいる', together((await S()).g, 7, 8)); await shot('grp-new');
  await p.click('#segAim [data-v=teach]'); await wait(p, 400); ok('教え合い：どの組にも正答の高い児童がいる。記録の無い児童の数も出る', /どの組にも/.test(await say()) && /記録の少ない児童2人/.test(await note()), [await say(), await note()]); await shot('grp-teach');
  await p.click('#segAim [data-v=weak]'); await wait(p, 300); ok('同じつまずき：組ごとの技能が出る', /\d班 .*(8の段|わり算)/.test(await say()), await say()); await shot('grp-weak'); ok('　学習を選び直せる', (await p.locator('#aimOf option').allTextContents()).join() === '算数タイムアタック,7の段,8の段,わり算', await p.locator('#aimOf option').allTextContents());
  const k = (await S()).keep; ok('離す・近づける重みと正答は、端末に残さない', !/far|near|soft|lv|weak\"?:|の段|わり算/.test(k.replace('"aim":"weak"', '')), k.slice(0, 300));
  await p.evaluate(() => { window.open = () => { const f = document.createElement('iframe'); f.id = 'monF'; f.style.cssText = 'position:fixed;left:0;top:0;width:8px;height:8px'; document.body.append(f); return f.contentWindow; }; }); await p.click('#goMonitor'); await wait(p, 300); { const t = await p.evaluate(() => { const f = document.querySelector('#monF'), t = f.contentDocument.body.textContent; f.remove(); return t; }); ok('映す窓には、名前だけで、わけが出ない', /組子/.test(t) && !/の段|わり算|正答|つまずき/.test(t), t.slice(0, 200)); }
  ok('押す所が44px以上・横にはみ出さない', await p.evaluate(() => [...document.querySelectorAll('#segAim button, #aimOf')].every(b => b.getBoundingClientRect().height >= 44 && b.scrollWidth <= b.clientWidth + 1) && document.documentElement.scrollWidth <= innerWidth)); ok('　「組み直す」が、はじめの画面に見えている', await p.evaluate(() => { document.querySelector('.panel').scrollTop = 0; return document.querySelector('#shuffle').getBoundingClientRect().bottom <= innerHeight; }));
  delete g.props.app_base; await p.reload(); await wait(p, 600); ok('学習BASEを読めない時は、わけを出してくじで組む', /使えません：学習BASE.*未登録.*くじで/.test(await note()), await note()); ok('エラーなし', !errors.length, errors); await close(); }
console.log('GitHubが止まった時・新しい版が動かない時');
{ let o = await open(browser, gas()); ok('いつもは、何も出さない', await o.p.isHidden('#spare')); await o.close();
  let live = 0, g = gas(undefined, undefined, { rel: { by: '写し', fresh: 1 } }); const was = g.ctx.apiAlive; g.ctx.apiAlive = () => { live++; return was(); };
  o = await open(browser, g); let p = o.p; ok('写しで動いている間は、上に1行', /GitHubにつながらないので、12月27日の版で動いています/.test(await p.textContent('#spare')) && await p.isVisible('#spare'), await p.textContent('#spare')); ok('　描き終わったら、動き出した印を送る', live === 1, live);
  ok('　歯車・見出しと重ならない', await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), a = r('#spare'); return a.left > r('#brand').right - 1 && a.right <= innerWidth - 104; }), await p.evaluate(() => JSON.stringify([document.querySelector('#spare').getBoundingClientRect(), document.querySelector('#brand').getBoundingClientRect()])));
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/spare.png' });
  await menu(p, '#reg'); await p.click('#packs summary'); await p.click('#packgo'); await wait(p, 300); ok('控えの文ができる', await p.inputValue('#packt') === '@hub{}控え@end' && /コピーしました|もう一度/.test(await p.textContent('#packsay')), await p.textContent('#packsay')); if (process.env.SHOT) { await p.locator('#packs').scrollIntoViewIfNeeded(); await p.screenshot({ path: process.env.SHOT + '/pack.png' }); }
  ok('エラーなし', !o.errors.length, o.errors); await o.close();
  o = await open(browser, gas(undefined, undefined, { rel: { by: '写し', bad: 1 } }), { width: 390, height: 844 }); ok('狭い画面でも、わけが読める', /新しい版が動かないので/.test(await o.p.textContent('#spare')) && await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); if (process.env.SHOT) await o.p.screenshot({ path: process.env.SHOT + '/spare-n.png' }); await o.close(); }
console.log('版ちがい・読めない時・負担');
{ const g = gas(); g.ctx.HUB_VER = 9; let o = await open(browser, g); ok('版がそろっていない時は、はっきり出す', /版がそろっていません/.test(await o.p.textContent('#stop')) && await o.p.isVisible('#stop')); await o.close();
  const pr = urls(ALL); pr.app_hw = JSON.stringify({ url: 'https://example.com/hw', sheet: ID3 }); o = await open(browser, gas(pr)); await focus(o.p, 'hw'); ok('シートを見られない時は、理由を出す', /残りがあるか分かりません.*読めません.*権限/.test(await o.p.textContent('#mid')), await o.p.textContent('#mid'));
  { const r = await o.p.evaluate(() => [HUB_TEST.hgt('hw'), HUB_TEST.NODES.hw.left, HUB_TEST.hgt('base')]); ok('　「することなし」の床と見分けられるよう、高く上がる。数は出さない', r.join() === '40,0,0', r); }
  { const q = urls(ALL); q.app_x1 = JSON.stringify({ name: '学年だより', kind: 'send', url: 'https://example.com/x', sheet: ID2 }); const z = await open(browser, gas(q, { [ID2]: { 'シート1': [['a']] } })), h = await z.p.evaluate(() => [HUB_TEST.hgt('x1'), !!HUB_TEST.NODES.x1.err]); ok('　様子のシートがはじめから無いアプリは、上げない', h.join() === '0,true', h); await z.close(); } await o.close();
  o = await open(browser, gas()); const c = await o.p.context().newCDPSession(o.p); await c.send('Performance.enable'); await c.send('Emulation.setCPUThrottlingRate', { rate: 6 }); const m = async () => { const r = await c.send('Performance.getMetrics'); return r.metrics.find(x => x.name === 'TaskDuration').value; }; await wait(o.p, 500); const a = await m(); await wait(o.p, 4000); const load = (await m() - a) / 4; ok(`置いてある間の負担 ${(load * 100).toFixed(1)}%（6倍遅い条件）`, load < .08, load); await o.close(); }

}
if (part('zoom')) {
console.log('拡大縮小');
{ const { p, errors, close } = await open(browser, gas()), top = await p.evaluate(() => document.querySelector('#stage').getBoundingClientRect().top), z = () => p.evaluate(() => HUB_TEST.view.z || 1), at = i => p.evaluate(i => { const n = HUB_TEST.NODES[i]; return HUB_TEST.P(n.x, n.y, 0); }, i);
  const was = await at('hw'); await p.mouse.move(was[0], was[1] + top); for (let i = 0; i < 6; i++) await p.mouse.wheel(0, -100); await wait(p, 400);
  let now = await at('hw'); ok('スクロールで大きくなり、指している所は動かない', await z() > 2 && Math.hypot(now[0] - was[0], now[1] - was[1]) < 3, [await z(), was, now]);
  ok('　大きくしても押し違いなし', !(await aim(p)).bad.length, (await aim(p)).bad); await p.evaluate(() => HUB_TEST.setView(60, 40)); await wait(p, 100); ok('　大きいまま回しても押し違いなし', await z() > 2 && !(await aim(p)).bad.length);
  await focus(p, 'hw'); const s = await z(); await p.mouse.wheel(0, -300); await wait(p, 200); ok('　主役の画面では変わらない', await z() === s); await p.evaluate(() => document.querySelector('[data-back]').click()); await wait(p, 700);
  await menu(p, '#home'); await wait(p, 700); now = await at('hw'); ok('「もとの角度」で、大きさも戻る', await z() === 1 && Math.hypot(now[0] - was[0], now[1] - was[1]) < 1);
  await p.mouse.move(600, 400); for (let i = 0; i < 40; i++) await p.mouse.wheel(0, 150); await wait(p, 300); ok('小さくしすぎない', await z() >= 0.6); for (let i = 0; i < 60; i++) await p.mouse.wheel(0, -150); await wait(p, 300); ok('大きくしすぎない', await z() <= 5); ok('　エラーなし', !errors.length, errors); await close(); }
{ const { p, errors, close } = await open(browser, gas(), { width: 390, height: 844 }), c = await p.context().newCDPSession(p), t = (type, pts) => c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await t('touchStart', [[150, 440]]); await t('touchStart', [[150, 440], [240, 440]]); for (let i = 1; i <= 8; i++) await t('touchMove', [[150 - i * 10, 440], [240 + i * 10, 440]]); await t('touchEnd', [[70, 440]]); await t('touchEnd', []); await wait(p, 400);
  const v = await p.evaluate(() => [HUB_TEST.view.z, HUB_TEST.view.yaw, !!document.querySelector('#mid')]); ok('2本の指で開くと大きくなり、回らず、押したことにもならない', v[0] > 2 && v[1] === 73 && !v[2], v); ok('　押し違いなし', !(await aim(p)).bad.length);
  await t('touchStart', [[195, 440]]); await t('touchMove', [[225, 440]]); await t('touchMove', [[255, 440]]); await t('touchEnd', []); await wait(p, 300); ok('　そのあと1本の指で回せる', await p.evaluate(() => HUB_TEST.view.yaw) !== 73); ok('　エラーなし', !errors.length, errors); await close(); }

}
if (part('feed')) {
console.log('名簿の線');
{ const pr = urls(ALL); pr.app_note = JSON.stringify({ url: 'https://example.com/note', sheet: ID2 });
  const states = p => p.evaluate(() => Object.fromEntries(Object.entries(HUB_TEST.LINKS).filter(([, l]) => l.feed).map(([, l]) => [l.b, l.st])));
  { const { p, errors, close } = await open(browser, gas(pr)); const s = await states(p); ok('貼る前は、どこへも届いていない', Object.keys(s).length === 5 && Object.values(s).every(v => v === 'none'), s); ok('　エラーなし', !errors.length, errors); await close(); }
  const r = { v: 'a', fy: 2026, grade: 3, cls: 1, at: '2026-04-08', rows: [[1, '甲 一', '', '', '']], sent: { hw: 'a' } }; pr.roster = JSON.stringify(r); delete pr.app_grp;
  { const two = { ...pr, app_base: JSON.stringify({ url: 'https://example.com/base', sheet: ID3 }) }, { p, errors, close } = await open(browser, gas(two)); const c = await p.evaluate(() => ['note', 'base'].map(i => HUB_TEST.LINKS['ros>' + i]).map(l => [l.st, l.gap > 0 && l.curl > 0, HUB_TEST.seam('ros>' + l.b).map(Math.round).join()])); ok('2本がまだの時も、切れ目は1つ', c.every(x => x[0] === 'wait' && x[1]) && c[0][2] === c[1][2], c); { const s = await p.evaluate(() => Object.values(HUB_TEST.LINKS).filter(l => l.feed && l.st !== 'none').map(l => ({ b: l.b, lane: l.lane, end: l.raw.at(-1), n: HUB_TEST.NODES[l.b] })).map(o => [o.b, o.lane, Math.min(Math.abs(o.end[0] - o.n.x), Math.abs(o.end[1] - o.n.y))])); ok('　名簿の線は、アプリごとに別の線を束ね、入口は辺の中央のまま', s.length === 4 && new Set(s.map(x => x[1].toFixed(1))).size === 4 && s.filter(x => x[2] < 1).length >= 3, s); } ok('　エラーなし', !errors.length, errors); await close(); }
  for (const [w, h] of [[1366, 768], [390, 844]]) { const { p, errors, close } = await open(browser, gas(pr), { width: w, height: h }); const s = await states(p);
    ok(w + '：届いた・まだ・シート未登録・中のアプリを分ける', s.hw === 'done' && s.note === 'wait' && s.base === 'none' && s.grp === 'done', s);
    { const c = await p.evaluate(() => { const L = HUB_TEST.LINKS, s = HUB_TEST.seam('ros>note'), r = document.querySelector('#stage').getBoundingClientRect(); return { cut: Object.keys(L).filter(i => L[i].gap), at: [s[0] + r.left, s[1] + r.top] }; }); ok('　まだの線だけが途切れる', String(c.cut) === 'ros>note', c); { const y = await p.evaluate(() => { const v = { ...HUB_TEST.view }, l = HUB_TEST.LINKS['ros>note'], up = () => HUB_TEST.P(...l.mark, 2)[1] - HUB_TEST.seam('ros>note')[1], a = up(); HUB_TEST.setView(0, 90); const b = up(); HUB_TEST.setView(v.yaw, v.tilt); return [a, b]; }); ok('　「!」は切れ目の上に立ち、真上から見てもつぶれない', y[0] > 10 && y[1] > 10, y); } await p.mouse.click(...c.at); await wait(p, 300); ok('　切れ目を押すと、名簿の画面が開く（押しただけでは配らない）', await p.isVisible('#ros') && JSON.parse(pr.roster).sent.note === undefined); await p.keyboard.press('Escape'); await wait(p, 900); }
    const q = await p.evaluate(() => { const n = HUB_TEST.NODES.ros, a = HUB_TEST.P(n.x, n.y, 0), r = document.querySelector('#stage').getBoundingClientRect(); return [a[0] + r.left, a[1] + r.top]; }); await p.mouse.click(...q); await wait(p, 300); ok('　名簿のノードを押すと、名簿の画面が開く', await p.isVisible('#ros')); await p.keyboard.press('Escape'); await wait(p, 900);
    await focus(p, 'note'); ok('　受け取るアプリの画面に、まだ届いていないと出る', /まだ届いていません/.test(await p.getAttribute('.mini[data-l="ros>note"]', 'aria-label')) && !(await near(p)).bad.length); if (w > 760) { await p.click('.mini[data-l="ros>note"]'); await p.click('#note [data-ros]'); await wait(p, 300); ok('　そこから名簿の画面が開く', await p.isVisible('#ros')); await p.keyboard.press('Escape'); await wait(p, 200); }
    ok('　エラーなし', !errors.length, errors); await close(); }
}

}
if (part('seat')) {
console.log('いまの席の線');
for (const [w, h] of [[1366, 768], [390, 844]]) {
  const kids = [1, 2, 3], soc = { '名簿': [['出席番号', '氏名'], ...kids.map(n => [String(n), '児童' + n])], '設定': [['学期'], ['1学期', '3', '', '']], '指名': [['学期']], '席': [['回'], ...kids.map(n => ['2026/05/11 15:20', '標準', String(n), '1', String(n * 100), '60'])] };
  const pr = urls(ALL), one = 'seat>hw', at = p => p.evaluate(j => { const l = HUB_TEST.LINKS[j]; return [l.st, l.did, l.gap > 0]; }, one), again = async p => { await p.evaluate(() => document.querySelector('#now').click()); await wait(p); };
  if (w > 760) { const { p, errors, close } = await open(browser, gas(pr)); await focus(p, 'seat'); await p.click('.mini[data-l="' + one + '"]'); ok('シートが未登録なら、登録する所へ案内する', /シートが未登録/.test(await p.textContent('#note')) && (await p.getAttribute('#note [data-edit]', 'data-edit')) === 'soc'); ok('　エラーなし', !errors.length, errors); await close(); }
  pr.app_soc = JSON.stringify({ url: 'https://example.com/soc', sheet: ID2 });
  const books = { [ID2]: soc }, g = gas(pr, books), { p, errors, close } = await open(browser, g); await wait(p);
  ok(w + '：開くだけで、席が宿題チェックに届く', String(await at(p)) === 'done,1,false' && g.wrote.some(x => /座席$/.test(x)), await at(p));
  await focus(p, 'hw'); ok('　いつの席かが出る', /届きました（5\/11の席）/.test(await p.getAttribute('.mini[data-l="' + one + '"]', 'aria-label')), await p.getAttribute('.mini[data-l="' + one + '"]', 'aria-label'));
  const n = g.wrote.length; await again(p); ok('　読み直しても、同じ席は書かない', g.wrote.length === n && /届いている|届きました/.test(await p.getAttribute('.mini[data-l="' + one + '"]', 'aria-label')));
  soc['席'].push(['2026/05/12 08:00', '標準', '99', '1', '100', '60']); await again(p); ok('　番号が合わない時は途切れ、高く上がる', String(await at(p)) === 'fail,0,true' && (await p.evaluate(() => HUB_TEST.hgt('hw'))) === 40, await at(p));
  await p.click('.mini[data-l="' + one + '"]'); ok('　わけが出る', /1件も書かずに止まっています.*99番/.test(await p.textContent('#note')), await p.textContent('#note')); ok('　押し違い・はみ出しなし', !(await near(p)).bad.length); ok('　エラーなし', !errors.length, errors); await close();
}

}
if (part('font')) {
console.log('字の形・押せる大きさ');
{ const { p, errors, close } = await open(browser, gas()), cdp = await p.context().newCDPSession(p); await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const CN = /WenQuanYi|SimSun|YaHei|PingFang|CJK (SC|TC|HK|KR)|Zen Hei/, small = () => p.evaluate(() => [...document.querySelectorAll('button,input,select,textarea,summary')].filter(e => e.checkVisibility() && !e.closest('#keys') && !e.classList.contains('sr')).map(e => [e.textContent.slice(0, 9), e.getBoundingClientRect()]).filter(x => x[1].height < 43.5 || x[1].width < 43.5).map(x => [x[0], x[1].width, x[1].height]));
  const fonts = async () => { const { root } = await cdp.send('DOM.getDocument', { depth: -1 }), { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'body *:not(script):not(style)' }), s = new Set(); for (const nodeId of nodeIds) (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts.forEach(f => s.add(f.familyName)); return [...s]; };
  const see = async name => { const f = await fonts(), s = await small(); ok(name + '：日本語のフォントだけで描く', f.length && !f.some(n => CN.test(n)), f); ok(name + '：押せる物は44px以上', !s.length, s); };
  ok('日本語のページだと宣言する', await p.evaluate(() => document.documentElement.lang) === 'ja');
  ok('端末まかせの名前を先頭に置かない', /^"?BIZ UDPGothic/.test(await p.evaluate(() => getComputedStyle(document.body).fontFamily)));
  ok('図の字も同じ並び', await p.evaluate(() => { const g = document.createElement('canvas').getContext('2d'); g.font = '16px ' + getComputedStyle(document.body).fontFamily; const want = g.font; return HUB_TEST.font() === want; }));
  await see('図'); await p.click('#cfg'); await see('設定'); await p.click('#move'); await wait(p, 800); await see('配置を変える'); await p.click('[data-do=quit]'); await wait(p); await menu(p, '#reg'); await p.click('#add'); await p.click('[data-tie]'); await p.click('#apps summary'); await see('アプリの管理'); await p.click('#appsx');
  await focus(p, 'hw'); await see('主役の画面'); ok('エラーなし', !errors.length, errors); await close(); }

}
if (part('roster')) {
console.log('名簿：1回貼って、配る');
{ const note = { '名簿': [['児童ID', '出席番号', '氏名', 'メール']], '記録': [['教科']], '単元マスタ': [['教科', '単元名', '開始No', '終了No']] }, hw = sampleBook(), pr = urls(ALL); pr.app_note = JSON.stringify({ url: 'https://example.com/note', sheet: ID2 });
  const g = gas(pr, { [ID]: hw, [ID2]: note }), { p, errors, close } = await open(browser, g), tap = () => p.evaluate(() => { const t = HUB_TEST.NODES.ros, r = document.querySelector('#stage').getBoundingClientRect(), q = HUB_TEST.P(t.x, t.y, 0); return { on: +(HUB_TEST.why('ros') !== '名簿はまだ貼っていません'), x: q[0] + r.left, y: q[1] + r.top }; });
  let q = await tap(); ok('貼る前は、名簿のノードが空いている', !q.on); await p.mouse.click(q.x, q.y); await wait(p, 300); ok('名簿のノードを押すと、名簿の画面が開く', await p.isVisible('#rospaste'));
  const paste = (n, edit = x => x) => ['CSS席替え\t3年1組\t2026年度', '番号\t名前\t性別\tk1:問題行動\tk2:学力しんどさ\tk3:賢い\tk7:長欠\t離す', ...Array.from({ length: n }, (_, i) => [i + 1, edit('児童' + String(i + 1).padStart(2, '0'), i + 1), i % 2 ? '女' : '男', 2, 1, 0, 0, '3'].join('\t'))].join('\n');
  await p.fill('#rospaste', paste(31)); await wait(p, 400); let t = await p.textContent('#rosout'); ok('貼るだけで、アプリごとに何が変わるかが出る', /3年1組　31人/.test(t) && /宿題チェック1人を足す/.test(t) && /ノート評価31人を足す/.test(t) && !g.wrote.length, t.slice(0, 300)); ok('配慮の程度の入った文を、画面に残さない', (await p.inputValue('#rospaste')) === '');
  await p.click('#rosgo'); await wait(p, 400); t = await p.textContent('#rosout'); ok('1回押すと、全部に届く', note['名簿'].length === 32 && hw['名簿'].length === 32 && note['名簿'][1][3] === 's01@example.com' && /反映しました/.test(await p.textContent('#rossay')), t.slice(0, 300)); ok('覚えた名簿に、配慮の程度は無い', !/k1|問題/.test(g.props.roster));
  await p.click('#rosx'); await wait(p, 900); ok('届いた時だけ光が流れ、線は途切れない', await p.evaluate(() => document.querySelectorAll('#lights i').length > 0 && Object.values(HUB_TEST.LINKS).every(l => !l.gap))); await wait(p, 6200); ok('　少しすると静かな線に戻る', await p.evaluate(() => !document.querySelectorAll('#lights i').length)); q = await tap(); ok('名簿のノードがはまる', q.on === 1); ok('届いたアプリは上がらない', await p.evaluate(() => HUB_TEST.hgt('note')) === 0);
  pr.app_note = g.props.app_note; g.props.app_note = JSON.stringify({ url: 'https://example.com/note', sheet: ID3 }); await p.reload(); await wait(p, 700);
  { const r = JSON.parse(g.props.roster); delete r.sent.note; g.props.roster = JSON.stringify(r); g.props.app_note = pr.app_note; await p.reload(); await wait(p, 900); ok('まだ届いていないアプリは上がり、理由を言う', await p.evaluate(() => HUB_TEST.hgt('note')) === 40); await focus(p, 'note'); ok('　', /新しい名簿が、まだ届いていません/.test(await p.textContent('#mid'))); await p.click('#mid [data-ros]'); await wait(p, 400); ok('そこから名簿の画面へ行ける', /31人/.test(await p.textContent('#rosnow'))); }
  { if (await p.isHidden('#rosone')) { await p.click('#rosx'); await menu(p, '#rosb'); await wait(p, 500); } await p.click('#rosone summary'); await p.selectOption('#onef [name=no]', '5'); await p.fill('#onef [name=date]', '2026-04-30'); const n = g.wrote.length; await p.click('#onef button'); await wait(p, 400);
    let t = await p.textContent('#oneout'); ok('1人の転出：確かめるまで書かず、何が変わるかが出る', g.wrote.length === n && /5番 児童05　転出/.test(t) && /ノート評価転出にする（最後に登校する日 4\/30）/.test(t), t); await p.screenshot({ path: '/tmp/hub-one.png' });
    await p.click('[data-onego]'); await wait(p, 700); t = await p.textContent('#oneout'); ok('　入れると、一覧に出て、名簿からも外れる', note['名簿'][5][5] === '2026-04-30' && /今年度の転入・転出転出5番 児童05（4\/30まで）取り消す/.test(t) && /転出を入れました/.test(t) && /30人/.test(await p.textContent('#rosnow')), t);
    await p.click('[data-undo=unout]'); await wait(p, 400); await p.click('[data-onego]'); await wait(p, 700); ok('　取り消せる', note['名簿'][5][5] === '' && /31人/.test(await p.textContent('#rosnow')) && !(await p.$('[data-undo]')));
    await p.click('[data-one=in]'); ok('1人の転入：次の番号が入っている', (await p.inputValue('#onef [name=no]')) === '32'); await p.fill('#onef [name=name]', '転入 <b>花</b>'); await p.fill('#onef [name=date]', '2026-05-01'); await p.click('#onef button'); await wait(p, 400); ok('　名前の文字は命令として働かない', !(await p.$('#oneout h3 b')) && await p.isVisible('[data-onego]'));
    await p.fill('#onef [name=name]', '直 子'); ok('　直したら、確かめ直すまで入れられない', await p.isDisabled('[data-onego]')); await p.click('#rosyear summary'); await p.click('#yeargo'); await wait(p, 400); t = await p.textContent('#rosyear'); ok('年度替わりの点検が出る', /年4月までに直す所が|準備ができています/.test(t) && /ここでは確かめられないこと/.test(t), t); await p.locator('#rosyear').scrollIntoViewIfNeeded(); await p.screenshot({ path: '/tmp/hub-year.png' });
    ok('　横にはみ出さず、押せる物は44px以上', await p.evaluate(() => { const r = document.querySelector('#ros .in'); return r.scrollWidth <= r.clientWidth + 1 && [...document.querySelectorAll('#ros button,#ros input,#ros select,#ros summary')].filter(e => e.checkVisibility()).every(e => e.getBoundingClientRect().height >= 43.5); })); }
  if (!(await p.isVisible('#rospaste'))) await p.click('#rosin summary');
  { const keep = g.props.roster, CSS = ['CSS席替え\t3年1組\t2026年度', '番号\t名前\t性別\tk1:学力しんどさ\tk2:長欠・不登校傾向\tk3:問題行動\tk7:賢い\t離す\tメール', '1\t児童01\t男\t2\t0\t0\t0\t\t31000001@kyoiku.edu.nishi.or.jp', '2\t児童02\t女\t0\t0\t0\t0\t1\t', '転出入の予約\t\t転出\t2027-03-20\t2\t児童02\t女'].join('\n');
    await p.fill('#rospaste', CSS); await wait(p, 400); const s = await p.evaluate(() => HUB_TEST.ROS.draft); ok('CSS のコピーのメールの列を読む。メールの無い児童は、持っているアプリから補う', s.rows.map(r => r[4]).join('/') === '31000001@kyoiku.edu.nishi.or.jp/s02@example.com' && s.mv.length === 1, s);
    await p.fill('#rospaste', paste(31).split('\n').map((l, i) => i === 1 ? l + '\tメール' : i > 1 ? l + '\t' + (31000000 + i - 1) + '@kyoiku.edu.nishi.or.jp' : l).join('\n')); await wait(p, 400); await p.click('#rosgo'); await wait(p, 400);
    ok('　反映すると、名簿のノードがメールごと覚える', JSON.parse(g.props.roster).rows[4][4] === '31000005@kyoiku.edu.nishi.or.jp', JSON.parse(g.props.roster).rows[4]); g.props.roster = keep; if (!(await p.isVisible('#rospaste'))) await p.click('#rosin summary'); }
  await p.fill('#rospaste', '学年\t組\t番号\t氏名\n3\t1\t1\t甲 一\n3\t2\t1\t乙 二'); await wait(p, 200); ok('学年の名簿なら、組を選べる', (await p.locator('[data-set]').count()) === 2); await p.click('[data-set="1"]'); await wait(p, 300); ok('　選んだ組だけになる', /3年2組　1人/.test(await p.textContent('#rosout')));
  await p.fill('#rospaste', '番号\t氏名\n1\t甲 一\n2\t<b>乙</b>'); await wait(p, 200); ok('学年と組が無ければ聞く', await p.isVisible('#rosgc')); ok('　名前の文字は命令として働かない', !(await p.$('#rosout td b'))); await p.fill('#rosgc [name=g]', '３'); await p.click('#rosgc button'); await wait(p, 300); ok('　全角でも読む', /3年1組　2人/.test(await p.textContent('#rosout')));
  { const H = '生徒管理コード\t生徒コード\t学年\t組\t番号\t指導要録番号\t特別支援学級\t特別支援学級番号\t姓\t名\t姓ふりがな\t名ふりがな\t正式姓\t正式名\t正式姓ふりがな\t正式名ふりがな\t名前\tふりがな\t正式名前\t正式名前ふりがな\t性別\t郵便番号\t町番地\t電話番号1\t緊急下校先\t兄弟1', row = (id, g, c, n, a, b, full = '') => ['1', id, g, c, n, '99', '', '', a, b, a && 'やま', a && 'だ', '', '', '', '', full, full && 'さとう はな', '', '', '男', '000-0000', '1-1', '000-000-0000', '祖母宅', '"兄 3年\n山田 一郎"'].join('\t');
    await p.fill('#rospaste', [H, row('30000001', 3, 1, 1, '山田', '太郎'), row('30000002', 3, 2, 1, '', '', '佐藤 花'), row('40000001', 4, 1, 1, '別', '子'), row('50000001', 5, 'ひまわり', '', '支', '子'), row('', '', '', '', '', '')].join('\n')); await wait(p, 200);
    const s = await p.evaluate(() => HUB_TEST.ROS.sets) || []; ok('校務システムの全校の表：セルの中の改行・空の行があっても読める', s.length === 3 && s[0].rows[0].join() === '1,山田 太郎,やま だ,男,' && s[1].rows[0][1] === '佐藤 花', s); ok('　全校の分も持ち、電話や住所は残さない', s.length && s[0].school.length === 4 && s[0].school[3].join() === '5,ひまわり,,支 子,やま だ,,50000001' && !/000-|祖母|1-1/.test(JSON.stringify(s)), s[0] && s[0].school); }
  await p.fill('#rospaste', 'あいう 1\n'); await wait(p, 200); ok('読めない時は、理由を出す', !!(await p.$('#rosout [role=alert]')) || await p.isVisible('#rosgc')); await p.keyboard.press('Escape'); ok('Escape で閉じる', !(await p.isVisible('#ros')));
  { const keep = g.props.roster, s = JSON.parse(keep); s.fy--; g.props.roster = JSON.stringify(s); note['設定'] = [['キー', '値'], ['年度', '2025']]; await p.reload(); await wait(p, 700); await menu(p, '#rosb'); await wait(p, 400); const t = await p.textContent('#rosout'); ok('年度が替わると、全校の名簿を1回貼ることを言う', /今年度の名簿に替える/.test(t) && /前の年度の控えを作ってから/.test(t) && /全校の名簿/.test(t) && await p.isVisible('#rospaste'), t); delete note['設定']; g.props.roster = keep; await p.reload(); await wait(p, 700); }
  { const w = p; await w.goto('http://hub.test/?app=grp'); await wait(w, 400); ok('グループ分けは、開くだけで名簿が入っている', (await w.evaluate(() => JSON.parse(localStorage.getItem('group-maker-v1')).roster.length)) === 31); const s = JSON.parse(g.props.roster); s.rows.pop(); g.props.roster = JSON.stringify(s); await w.evaluate(() => { const S = JSON.parse(localStorage.getItem('group-maker-v1')); S.apart = [['-1', '-2'], ['-3', '-31']]; localStorage.setItem('group-maker-v1', JSON.stringify(S)); }); await w.reload(); await wait(w, 400); const S = await w.evaluate(() => JSON.parse(localStorage.getItem('group-maker-v1'))); ok('　名簿が変われば追い、離す組合せは残る', S.roster.length === 30 && S.apart.length === 1, S.apart);
    { const keep = g.props.roster, n = () => w.evaluate(() => { const S = JSON.parse(localStorage.getItem('group-maker-v1')); return [S.roster.length, S.hist.length, S.apart.length]; }), old = JSON.parse(keep); old.fy--; g.props.roster = JSON.stringify(old); await w.reload(); await wait(w, 400); ok('　校務盤の名簿が昨年度のままなら、前の名簿で組まない', String(await n()) === '0,0,0', await n());
      g.props.roster = keep; await w.reload(); await wait(w, 400); ok('　貼り直せば、また入る', (await n())[0] === 30 && (await n())[1] === 1, await n()); }
    await w.evaluate(() => { document.querySelector('#dSet').open = true; }); await w.click('#swHw'); ok('　切れば、手で直せる', await w.isVisible('#pasteBox')); }
  ok('エラーなし', !errors.length, errors); await close(); }
for (const [w, h] of [[1366, 768], [390, 844]]) { const { p, close } = await open(browser, gas(), { width: w, height: h }); await menu(p, '#rosb'); await p.fill('#rospaste', '学年\t組\t番号\t氏名\n3\t1\t1\t甲 一'); await wait(p, 400); const small = await p.evaluate(() => [...document.querySelectorAll('#ros button,#ros summary,#ros textarea')].filter(e => e.checkVisibility()).map(e => [e.textContent.slice(0, 9), e.getBoundingClientRect()]).filter(x => x[1].height < 43.5 || x[1].width < 43.5).map(x => x[0])); ok(`${w}×${h}：押せる物は44px以上で、横にはみ出さない`, !small.length && await p.evaluate(() => document.querySelector('#ros').scrollWidth <= innerWidth), small); await close(); }

}
if (part('todo')) {
console.log('ToDoの小島・ToDo・欠席・連絡帳');
for (const [w, h] of [[1366, 768], [390, 844], [820, 1180]]) { const { p, errors, close } = await open(browser, gas(), { width: w, height: h });
  const v = await p.evaluate(() => { const T = HUB_TEST, B = T.BOARD, P = T.P, out = Object.values(T.NODES).filter(n => n.isle).map(n => P(n.x, n.y, 0)); return { d: T.dock(), two: T.two(), b: [[B.x0, B.y0], [B.x1, B.y0], [B.x1, B.y1], [B.x0, B.y1]].map(c => P(c[0], c[1], 0)), out }; });
  ok(`${w}×${h}：ToDoの小島は本島の手前にあり、全体が画面に収まる`, Math.min(...v.d.map(c => c[1])) > Math.min(...v.b.map(c => c[1])) && Math.max(...v.d.map(c => c[1])) > v.b.map(c => c[1]).sort((a, b) => a - b)[1] && v.d.concat(v.b, v.out).every(c => c[0] > 0 && c[0] < w && c[1] > 0 && c[1] < h), v); ok('　児童は左、教師は右', v.two[0][0] < v.two[1][0], v.two);
  for (const [i, id] of [[0, 'k'], [1, 't']]) { await p.mouse.click(...v.two[i]); await wait(p, 300); ok('　' + id + 'のノードを押すと、すぐ開く', await p.isVisible('#pg' + id + '.on')); await p.keyboard.press('Escape'); await wait(p, 300); }
  { const c = v.b[0], q = [c[0] - 4, c[1] - 12]; await p.click('#cfg'); await p.mouse.click(w > 800 ? w / 2 : 195, 70); await wait(p, 300); ok('　設定を開いている時は、盤の外を押すと閉じる', await p.isHidden('#panel'), q); } ok('　エラーなし', !errors.length, errors); await close(); }
{ const b = sampleBook(); for (const s of ['記録', '欠席', '日の品目', '一回の提出物']) b[s] = [b[s][0]];
  const { p, errors, close } = await open(browser, gas({ ...urls(ALL), todo: JSON.stringify({ n: 2, list: [{ id: 1, w: 't', t: '旅費の申請', due: '' }], ret: {} }) }, { [ID]: b })); await wait(p, 500);
  /* ネオンの色（明るい水色・橙）が、ノードのまわりに何点あるか */
  const lit = await p.evaluate(() => { const c = document.querySelector('#back'), g = c.getContext('2d'), z = c.width / c.clientWidth; return HUB_TEST.two().map(([x, y]) => { const d = g.getImageData((x - 48) * z, (y - 45) * z, 96 * z, 90 * z).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 2]) > 200 && Math.abs(d[i] - d[i + 2]) > 90) n++; return n; }); });
  ok('残りの無いノードは、ネオンが消える。残りのある方は光る', lit[0] === 0 && lit[1] > 150, lit); ok('　エラーなし', !errors.length, errors); await close(); }
{ const b = sampleBook(); b['日の品目'].push(['2026-05-11', '1', '音読'], ['2026-05-13', '1', '漢字ドリル']); b['一回の提出物'][1][2] = '2026-05-14'; b['範囲'] = [['日付', '名前', '始め', '終わり', '単位', 'ページ', '枚目'], ['2026-05-13', '漢字ドリル', '1', '10', '番', '12', '1']];
  const g = gas({ ...urls(ALL), todo: JSON.stringify({ n: 3, list: [{ id: 1, w: 'k', no: 18, t: '体操服を返す', due: '' }, { id: 2, w: 't', t: '旅費の申請', due: '2026-05-12' }], ret: {} }) }, { [ID]: b }), { p, errors, close } = await open(browser, g), n = i => p.textContent(`#sp${i} b`);
  { const s = (await p.locator('#keys [data-page]').allTextContents()).join('／'); ok('小島の2つのノードに、残りの数と本日の数が付く', /児童のToDo。残り\d.*教師のToDo。残り1。本日 1/.test(s), s); }
  { const v = await p.evaluate(() => { const T = HUB_TEST, a = T.NODES.abs, r = T.NODES.ros; return [Math.hypot(a.x - r.x, a.y - r.y), a.paste, T.why('abs'), T.hgt('abs'), T.hgt('tt')]; }); ok('欠席を入れる小さなノードが、名簿の隣にある', v[0] <= 151 && v[1] && /^きょう 18番/.test(v[2]), v); ok('　朝は持ち上がっている。時間割は、貼る前は上がらない', v[3] === 40 && v[4] === 0 && /まだ確かめて/.test(v[2]), v);
    const q = await p.evaluate(() => { const n = HUB_TEST.NODES.abs; return HUB_TEST.P(n.x, n.y, 0); }), r = await p.locator('#back').boundingBox(); await p.mouse.click(q[0] + r.x, q[1] + r.y); await wait(p, 300); ok('　押すと、番号の格子が開く', await p.isVisible('#pick')); await p.evaluate(() => document.querySelector('#pickx').click()); await p.keyboard.press('Escape'); await wait(p, 200); ok('　開いて確かめると、その日は下りる', await p.evaluate(() => HUB_TEST.hgt('abs') === 0 && HUB_TEST.why('abs') === 'きょう 18番') && g.props.seen === '2026-05-12', g.props.seen); }
  const at = async i => { const [q, r] = [await p.evaluate(i => HUB_TEST.two()[i], i), await p.locator('#back').boundingBox()]; return [q[0] + r.x, q[1] + r.y]; };
  await wait(p, 800); /* 全体図へ戻る動きが終わってから */
  const a = await at(0), c = await at(1); ok('　児童は左、教師は右', a[0] < c[0]); await p.mouse.click(...c); await wait(p, 300); ok('　教師のノードを押すと、教師のページが開く', await p.isVisible('#pgt.on') && !(await p.evaluate(() => !!document.querySelector('#mid')))); ok('　奥のページは、押せない', await p.evaluate(() => document.querySelector('#bdk').inert && !document.querySelector('#bdt').inert));
  await p.click('#spk'); await wait(p, 300); ok('背を押すと入れ替わる', await p.isVisible('#pgk.on') && !(await p.isVisible('#pgt.on'))); await p.keyboard.press('ArrowRight'); ok('　矢印のキーでも', await p.isVisible('#pgt.on')); await p.click('#spk');
  const kt = await p.textContent('#bdk'); ok('児童のページ：休み明け・宿題・提出物が自動で並ぶ', /5番　5\/11に欠席.*休んだ間の宿題：漢字ドリル・計算ドリル/.test(kt) && /宿題　まだ 3人/.test(kt) && /懇談の希望　まだ 9人/.test(kt), kt); ok('　欠席の児童の分は、待つ', /18番　体操服を返す休みのため/.test(kt));
  await p.click('[data-ret="5"]'); await wait(p, 300); ok('済みにすると、残りがへり、覚える', await n('k') === '2' && /2026-05-12\/5/.test(g.props.todo), g.props.todo);
  await p.fill('#txk', '１２番 手紙を渡す'); await p.click('[data-when="1"][data-p=k]'); await p.click('#addk'); await wait(p, 300); ok('番号で始めると、その児童に付く', /12番　手紙を渡す/.test(await p.textContent('#bdk')) && /"no":12,.*|"due":"2026-05-13"/.test(g.props.todo), g.props.todo);
  { const real = g.ctx.apiTodo; g.ctx.apiTodo = () => { throw new Error('混み合っています'); }; await p.click('[data-todo="1"]'); await wait(p, 300); ok('保存できない時は、元に戻して、わけを出す', /混み合っています/.test(await p.textContent('#tsay')) && await p.getAttribute('[data-todo="1"]', 'aria-checked') === 'false'); g.ctx.apiTodo = real; }
  for (const [w, o] of [['t', 'k'], ['k', 't']]) { await p.click('#sp' + w); await wait(p, 260); const r = await p.locator('#pg' + o).boundingBox(), f = await p.locator('#pg' + w).boundingBox(); const y = o === 'k' ? r.y + 12 : r.y + r.height - 12, x = f.x + f.width / 2; await p.mouse.click(x, y); await wait(p, 260); ok('奥の' + (o === 'k' ? '児童' : '教師') + 'の紙は、' + (o === 'k' ? '上' : '下') + 'にはみ出した帯を押しても前に出る', await p.locator('#pg' + o).evaluate(e => e.classList.contains('on')), [x, y]); } await p.click('#spk'); await wait(p, 260);
  { const T = () => JSON.parse(g.props.todo).list; ok('〆切の欄は、文字を打つ前から見えている', await p.isVisible('#whenk') && await p.isDisabled('#addk'));
    ok('　〆切の無い行にも、〆切を付ける札がある', /〆切/.test(await p.textContent('[data-due="1"]'))); await p.click('[data-due="1"]'); { const r = await p.locator('[data-due="1"]').boundingBox(), q = await p.locator('.when.ed').boundingBox(); ok('　押すと、その行のすぐ下に欄が開く', q.y >= r.y + r.height - 2 && q.y < r.y + r.height + 12, [r, q]); } await p.keyboard.press('Escape'); ok('　Escape で、欄だけ閉じる', !(await p.isVisible('.when.ed')) && await p.isVisible('#todo')); await p.click('[data-due="1"]'); await p.click('#pgk .when.ed [data-when="0"]'); await wait(p, 300); ok('　足した後でも、行から〆切を変えられる', T().find(x => x.id === 1).due === '2026-05-12' && /今日まで/.test(await p.textContent('[data-due="1"]')), g.props.todo);
    await p.click('[data-due="1"]'); await p.click('#pgk .when.ed [data-when="w"]'); await p.click('#pgk .when.ed [data-dow="5"]'); await wait(p, 300); ok('　毎週の曜日にもできる', T().find(x => x.id === 1).due === 'w5', g.props.todo);
    await p.click('[data-due="1"]'); await p.click('#pgk .when.ed [data-when=""]'); await wait(p, 300); ok('　なしに戻せる', T().find(x => x.id === 1).due === '');
    await p.click('[data-due="1"]'); await p.click('#pgk .when.ed [data-when="d"]'); await p.fill('.when.ed input', '2026-05-20'); await wait(p, 300); ok('　日付にもできる', T().find(x => x.id === 1).due === '2026-05-20' && /5\/20/.test(await p.textContent('[data-due="1"]')), g.props.todo); await p.click('[data-due="1"]'); await p.click('#pgk .when.ed [data-when=""]'); await wait(p, 300); ok('　今日までの物は、教師の行に帯と札が付く', await p.locator('#bdt li.u2').count() === 1); }
  await p.click('#absgo'); await wait(p, 300); ok('名字は、欠席を入れる間だけ', /児童07/.test(await p.textContent('#kids'))); await p.click('[data-kid="7"]'); await p.click('[data-kid="18"]'); await wait(p, 500); ok('　押すとすぐ、宿題チェックの「欠席」に入る', b['欠席'].some(r => r.join() === '2026-05-12,7') && !b['欠席'].some(r => r.join() === '2026-05-12,18'), b['欠席']);
  const k = await p.locator('[data-kid="9"]').boundingBox(); await p.mouse.move(k.x + 20, k.y + 20); await p.mouse.down(); await wait(p, 700); await p.mouse.up(); await wait(p, 100); ok('長押しすると、先の日が並ぶ。きょうの欠席にはならない', /9番.*先の欠席/.test(await p.textContent('#pickT')) && !b['欠席'].some(r => r.join() === '2026-05-12,9'));
  await p.click('[data-plan="2026-05-14"]'); await wait(p, 300); ok('　押した日が予約になる', b['欠席'].some(r => r.join() === '2026-05-14,9')); await p.click('.wk >> nth=1'); await wait(p, 400); ok('　週をまとめて入れられる', b['欠席'].filter(r => r[1] === '9').length === 6, b['欠席']); await p.click('.wk >> nth=1'); await wait(p, 400); ok('　もう一度押すと、まとめて消える', b['欠席'].filter(r => r[1] === '9').length === 1);
  await p.keyboard.press('Escape'); ok('Escape で番号へ戻る', await p.isVisible('[data-kid="9"]')); ok('　予約の日が、番号に付く', /5\/14/.test(await p.textContent('[data-kid="9"]'))); await p.keyboard.press('Escape'); ok('　もう一度で閉じ、名字が消える', !(await p.isVisible('#pick')) && (await p.textContent('#kids')) === '');
  ok('　グループ分けへ、番号が渡る', JSON.stringify(g.ctx.apiAway().slice().sort()) === '[7]');
  await p.click('#note1'); await wait(p, 400); let t = await p.textContent('#ntpaper'); ok('連絡帳：次の日の宿題と範囲が入る。ページは語を書かず、数字を四角で囲む', !/ページ/.test(t) && /①〜⑩/.test(t) && !/番/.test(t) && await p.locator('#ntpaper .sq').textContent() === '12', t); ok('　締切のある提出物に、いつまでかを書く', /5\/14まで/.test(t), t); ok('　時間割がまだなら、わけを出す', /時間割がまだ/.test(await p.textContent('#ntwarn')));
  const days = ['国算理体図学', '算国社音道', '国国算外体理', '算国図図総', '体算国社学総'], text = days.map(l => Array.from({ length: 10 }, (_, r) => { const a = Array(16).fill(''); if (r < 3) [2, 4, 7, 9, 12, 14].forEach((c, i) => { a[c] = [...l][(i + r) % 6] || ''; }); return a.join('\t'); }).join('\n')).join('\n');
  const paste = v => p.evaluate(v => { const e = document.querySelector('#ttpaste'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
  await paste('あいう'); ok('　読めない時は、わけを出す', /読めません/.test(await p.textContent('#ttpre'))); await paste(text); ok('　貼ると、週の表で確かめられる。自分の組を選べる', await p.locator('[data-ttr]').count() === 3 && (await p.locator('#ttpre td').allTextContents()).slice(5, 10).join('') === '国算国算体'); await p.click('#ttok'); await wait(p, 400);
  t = (await p.locator('#ntpaper .tt span').evaluateAll(e => e.map(x => x.textContent))).join(''); ok('　覚えると、連絡帳に入る', t === '国国算外体理', t); { const h = await p.evaluate(() => [HUB_TEST.hgt('tt'), HUB_TEST.why('tt')]); ok('　時間割の残りが5日分を切ると、持ち上がる', h[0] === 16 && /あと3日分/.test(h[1]), h); }
  { const wk = () => p.locator('#ttwk .wks b').evaluate(e => e.firstChild.data), weeks = () => Object.keys(JSON.parse(g.props.tt || '{"weeks":{}}').weeks).sort().join();
    await paste(text); ok('　続けて貼ると、まだ貼っていない次の週になる', await wk() === '5/18〜5/22', await wk()); await p.click('#ttwn'); await p.click('#ttwn'); ok('　　その先の週へも送れる', await wk() === '6/1〜6/5', await wk()); await p.click('#ttok'); await wait(p, 400); ok('　　先の週を覚える', weeks() === '2026-05-11,2026-06-01', weeks());
    ok('　　覚えた後、続けて貼ると入る週を言う', /続けて貼ると、5\/18の週/.test(await p.textContent('#ttpre')), await p.textContent('#ttpre'));
    await p.click('#ttwn'); await p.click('#ttwn'); ok('　貼る前から、まだ貼っていない先の週を選べる', await wk() === '6/15〜6/19' && /まだ貼っていない/.test(await p.textContent('#ttwk')), await wk()); await paste(text); ok('　　出ている週に入る', await wk() === '6/15〜6/19', await wk()); await p.click('#ttno'); ok('　　やめても、その週のまま', await wk() === '6/15〜6/19'); await p.click('#ttwp'); await p.click('#ttwp');
    await p.click('[data-ttdel]'); await wait(p, 400); ok('　貼り間違えた週を消せる', weeks() === '2026-05-11', weeks()); await p.click('#ttundo'); await wait(p, 400); ok('　　すぐなら元に戻せる', weeks() === '2026-05-11,2026-06-01', weeks()); await p.click('[data-ttdel]'); await wait(p, 400);
    await paste(text); await p.click('#ttno'); ok('　覚える前なら、やめられる', !(await p.isVisible('#ttok')) && weeks() === '2026-05-11'); await wait(p, 200); }
  await p.evaluate(v => { document.querySelector('#ttpaste').value = v; document.querySelector('#ttpaste').dispatchEvent(new Event('input', { bubbles: true })); }, '\t月\t火\t水\t木\t金\n1\t国\t算\t理\t社\t体\n2\t音\t図\t国\t算\t道'); ok('　曜日の見出しがある表も読める', (await p.locator('#ttpre td').allTextContents()).slice(5, 15).join('') === '国算理社体音図国算道');
  { const rts = g => p.evaluate(g => { HUB_TEST.gradeOf(g); return [...document.querySelectorAll('#ntpaper rt')].map(e => e.textContent).join(' '); }, g), r1 = await rts(1), r3 = await rts(3), r6 = await rts(6), r0 = await rts(0);
    ok('　読みがなは、担当の学年で決まる', /すい/.test(r1) && /こく/.test(r1) && !/こく|すい|たい /.test(r3) && /しゅくだい/.test(r3) && /かんじ/.test(r3) && !/しゅくだい|かんじ/.test(r6) && /じかんわり/.test(r6), [r1, r3, r6]); ok('　　曜日に「ようび」は付かない。学年が分からない時は全部に付け、わけを出す', !/ようび/.test(r0) && /すい/.test(r0) && /学年が分からない/.test(await p.textContent('#ntwarn')), r0); await rts(3);
    ok('　　問題番号は丸数字', await p.evaluate(() => ['1-10番', '11〜20番', '21〜35番', '36〜50番', '3番', '45〜60番'].map(HUB_TEST.rounded).join()) === '①〜⑩,⑪〜⑳,㉑〜㉟,㊱〜㊿,③,45〜60番'); }
  { const paper = () => p.locator('#ntpaper .sheet section').nth(2).evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('rt').forEach(x => x.remove()); return c.textContent; });
    ok('　体育がある日は、持ち物に体操服が出る', /体操服/.test(await paper()), await paper()); await p.click('#ntgym'); await wait(p, 1000); ok('　　消せて、覚える', !/体操服/.test(await paper()) && /"gym":0/.test(g.props.ren), g.props.ren);
    await p.click('#ntnext'); await wait(p, 400); ok('　　体育が無い日は出ず、切り替えも出ない', !/体操服/.test(await paper()) && !(await p.isVisible('#ntgym')), await paper()); await p.click('#ntprev'); await wait(p, 400); ok('　　戻っても、消したまま', !/体操服/.test(await paper())); await p.click('#ntgym'); await wait(p, 100); ok('　　もう一度押すと、また出る', /体操服/.test(await paper()));
    await p.fill('#ntit', '体操服と赤白ぼうし'); ok('　　自分で書いた時は、二重に出さない', (await paper()).match(/体操服/g).length === 1); }
  await p.fill('#ntit', '下（した）じき'); await wait(p, 1000); ok('　書き足しを覚え、読みがなになる', /下（した）じき/.test(g.props.ren) && await p.locator('#ntpaper rt', { hasText: 'した' }).count() === 1); await p.fill('#nthw', Array(9).fill('長い長い宿題の名前がここに入ります').join('\n')); await wait(p, 100); ok('　多くても、紙からはみ出さない', await p.evaluate(() => { const s = document.querySelector('#ntpaper .sheet'); return s.scrollWidth <= s.clientWidth + 1 && s.scrollHeight <= s.clientHeight + 1; }), await p.evaluate(() => { const s = document.querySelector('#ntpaper .sheet'); return [s.scrollWidth, s.clientWidth, s.scrollHeight, s.clientHeight, s.style.cssText]; }));
  { const cls = d => p.getAttribute(`[data-cal="${d}"]`, 'aria-label'), row = k => (b['設定'].find(r => r[0] === k) || [])[1];
    await p.click('#ttcal > summary'); ok('登校日：土日は休み、祝日も休み', /休み/.test(await cls('2026-05-16')) && /登校日/.test(await cls('2026-05-15')) && await p.isDisabled('[data-cal="2026-05-05"]'));
    await p.click('[data-cal="2026-05-16"]'); await p.click('[data-cal="2026-05-13"]'); await wait(p, 1200); ok('　日を押すと替わり、宿題チェックの「設定」に入る', row('臨時の登校日') === '20260516' && row('臨時の休み') === '20260513', b['設定']); ok('　休みにした日は、連絡帳がとばす', /5\/14/.test(await p.textContent('#ntday')), await p.textContent('#ntday'));
    await p.click('[data-cal="2026-05-16"]'); await p.click('[data-cal="2026-05-13"]'); await wait(p, 1200); ok('　もう一度押すと、例外が消える', row('臨時の登校日') === '' && row('臨時の休み') === '', b['設定']);
    await p.fill('[data-brk="2"][data-e="1"]', '2027-03-25'); await wait(p, 100); ok('　長い休みは、片方だけでは保存しない', /両方/.test(await p.textContent('#calsay'))); await p.fill('[data-brk="2"][data-e="2"]', '2027-04-07'); await wait(p, 1200); ok('　両方入れると、毎年の休みになる', row('係の画面を閉じる：春休み') === '3/25〜4/7', b['設定']);
    { const real = g.ctx.apiCalSave; g.ctx.apiCalSave = () => { throw new Error('混み合っています'); }; await p.click('[data-cal="2026-05-14"]'); await wait(p, 1200); ok('　保存できない時は、元に戻して、わけを出す', /混み合って/.test(await p.textContent('#calsay')) && /登校日/.test(await cls('2026-05-14'))); g.ctx.apiCalSave = real; } }
  await p.keyboard.press('Escape'); ok('Escape で閉じる', !(await p.isVisible('#tt'))); ok('時間割のノードは、週案の島の真横にある', await p.evaluate(() => { const T = HUB_TEST.NODES; return T.tt.y === T.plan.y && T.plan.isle && T.plan.x < T.tt.x; }));
  ok('エラーなし', !errors.length, errors); await close(); }
for (const [w, h] of [[1366, 768], [390, 844]]) { const pr = urls(ALL); pr.app_hw = JSON.stringify({ url: 'https://example.com/hw', sheet: ID3 }); const { p, errors, close } = await open(browser, gas(pr), { width: w, height: h });
  ok(`${w}×${h}：はじめは、真上・ポンプ`, await p.evaluate(() => ['[data-mode=plan]', '[data-flow=pump]'].every(q => document.querySelector(q).getAttribute('aria-pressed') === 'true')));
  await focus(p, 'hw'); await p.locator('.mini[data-l="ros>hw"]').focus(); await wait(p, 200); const r = await p.evaluate(() => { const b = q => document.querySelector(q).getBoundingClientRect(), m = b('#mid'), n = b('#note'), c = [...document.querySelectorAll('.cargo')].map(e => e.getBoundingClientRect()); return { over: m.bottom > n.top + 1 && n.bottom > m.top + 1, hit: c.filter(x => [m, n].some(y => x.right > y.left + 1 && x.left < y.right - 1 && x.bottom > y.top + 1 && x.top < y.bottom - 1)).length, out: [m, n, ...c].filter(x => x.left < -1 || x.right > innerWidth + 1 || x.bottom > innerHeight + 1).length, say: document.querySelector('#mid').textContent }; }); for (const m of ['plan', 'near']) { await eye(p, m); const d = await p.evaluate(() => { const n = HUB_TEST.NODES.hw, c = HUB_TEST.P(n.x, n.y, 0); return HUB_TEST.aims().map(h => { const z = q => Math.hypot(q[0] - c[0], q[1] - c[1]); return [h.out, z(h.tip[1]) > z(h.body[0])]; }); }); ok('　付け根の矢印は、受け取る線は主役へ、送る線は外へ（' + m + '）', d.length === 2 && d.every(x => x[0] === x[1]), d); }
  ok('　真上でも、困った時のわけと説明が、重ならずに出る', !r.over && !r.hit && !r.out && /残りがあるか分かりません/.test(r.say), r); ok('　エラーなし', !errors.length, errors); await close(); }
for (const [w, h] of [[1366, 768], [1920, 1080], [390, 844]]) { const { p, errors, close } = await open(browser, gas(), { width: w, height: h });
  for (const [i, box] of [['ros', '#ros'], ['abs', '#pick'], ['tt', '#tt']]) { await p.evaluate(i => document.querySelector(`#keys [data-n=${i}]`).click(), i); await wait(p, 900);
    const r = await p.evaluate(([i, box]) => { const n = HUB_TEST.NODES[i], q = HUB_TEST.P(n.x, n.y, 0), b = document.querySelector(box).getBoundingClientRect(), m = [...document.querySelectorAll('.mini')].filter(e => e.checkVisibility({ visibilityProperty: true })).map(e => e.getBoundingClientRect()); return { ok: innerWidth > innerHeight ? q[0] < b.left && b.right > innerWidth - 2 : q[1] < b.top, over: m.filter(e => e.right > b.left + 1 || e.left < -1).length, q, b: [b.left, b.top] }; }, [i, box]);
    ok(`${w}×${h}：${i} を開くと、主役のノードと画面が重ならずに並ぶ`, r.ok && !r.over, r);
    const at = await p.evaluate(() => { for (let y = innerHeight - 8; y > 60; y -= 20) for (let x = 8; x < innerWidth; x += 20) if (document.elementFromPoint(x, y)?.id === 'back') return [x, y]; }); await p.mouse.click(...at); await wait(p, 900); ok('　画面の外を押すと、全体図へ戻る', !(await p.isVisible(box)) && await p.locator('#keys [data-n]').count() > 5); }
  await p.evaluate(() => document.querySelector('#keys [data-n=ros]').click()); await wait(p, 500); await p.fill('#rospaste', '学年\t組\t番号\t氏名\n3\t1\t1\t甲 一\n転出入の予約\t\t転出\t2026-05-20\t1\t甲 一\t男'); await wait(p, 600); ok('　CSS の予約が、名簿と一緒に出る', /転出.*1番 甲 一（5\/20まで）/.test(await p.textContent('#rosout')), await p.textContent('#rosout'));
  await p.mouse.click(w > h ? 200 : 60, w > h ? 60 : 80); await wait(p, 700); const shut = !(await p.isVisible('#ros')); await p.evaluate(() => document.querySelector('#keys [data-n=ros]').click()); await wait(p, 700); ok('　外を押して閉じても、貼った名簿は残る', shut && /甲 一/.test(await p.textContent('#rosout')) && await p.isVisible('#rosgo')); ok('　エラーなし', !errors.length, errors); await close(); }
for (const [w, h] of [[1366, 768], [390, 844]]) { const { p, close } = await open(browser, gas(), { width: w, height: h }), small = () => p.evaluate(() => [...document.querySelectorAll('#todo button,#todo input,#tt button,#tt textarea')].filter(e => e.checkVisibility({ visibilityProperty: true })).filter(e => { const r = e.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5 || r.left < -1 || r.right > innerWidth + 1; }).map(e => e.id || e.textContent.slice(0, 12)));
  await menu(p, '#absb'); await wait(p, 1250); const x = await small(); await p.keyboard.press('Escape'); ok('盤から開いた番号の格子は、閉じるとそのまま盤へ戻る', !(await p.isVisible('#todo'))); await wait(p, 900); await p.evaluate(() => document.querySelector('[data-page=k]').click()); await wait(p, 300); await p.click('[data-when=w]'); if (await p.locator('#pgk [data-due]').count()) await p.click('#pgk [data-due] >> nth=0'); const y = await small(); await p.click('#note1'); await wait(p, 400); await p.click('#ttcal > summary'); const z = await small(); ok(`${w}×${h}：押す所が44px以上で、横にはみ出さない`, !x.concat(y, z).length, [x, y, z]); await close(); }

}
if (part('move')) {
console.log('配置を変える');
{ const g = gas(), { p, errors, close } = await open(browser, g), cell = i => p.evaluate(i => String(HUB_TEST.NODES[i].cell), i), start = async () => { await p.click('#cfg'); await p.click('#move'); await wait(p, 800); };
  await start(); ok('設定から入れる', await p.isVisible('#bar')); ok('変える前は保存を押せない', await p.isDisabled('[data-do=save]'));
  await p.click('[data-app=note]'); await p.click('[data-cell="-1,-1"]'); ok('押して、空きへ移す', await cell('note') === '-1,-1', await cell('note'));
  await p.click('[data-app=base]'); await p.click('[data-app=grp]'); ok('アプリの上なら入れ替わる', await cell('base') === '-1,1' && await cell('grp') === '1,1');
  ok('線が付いて来る', await p.evaluate(() => { const T = HUB_TEST, n = T.NODES.grp, l = T.LINKS['abs>grp'].raw, e = l[l.length - 1]; return Math.abs(Math.max(Math.abs(e[0] - n.x), Math.abs(e[1] - n.y)) - n.w / 2 - 9) < 1; }));
  ok('手で写すアプリは盤の外の島にいて、動かすのは縁の小さなノード', await p.evaluate(() => { const T = HUB_TEST, c = T.NODES.css, r = T.NODES.ros; return c.isle && c.x < T.BOARD.x0 && r.x > T.BOARD.x0 && c.y === r.y && !document.querySelector('[data-app=css]'); }));
  await p.click('[data-pet=ros]'); await wait(p, 300); ok('小さなノードを押すと孔から抜け、四方の縁の空きの孔が開く', await p.evaluate(() => HUB_TEST.AIR.ros.h > 50 && HUB_TEST.arr.pits.filter(s => s.hot).length === HUB_TEST.BOARD.edges.length - 3)); await p.keyboard.press('Escape'); ok('Escape で選び直せる', await p.isVisible('#bar')); await wait(p, 300);
  await p.click('[data-pet=ros]'); await wait(p, 300); ok('　選んだ縁へ運ばれ、島も付いて来る', await p.evaluate(() => { const T = HUB_TEST; document.querySelector('[data-row="n-1"]').click(); /* 押した瞬間に見る。待つと、混んだ端末では動きが終わっている */ return T.NODES.ros.edge === 'n-1' && T.NODES.css.x === T.NODES.ros.x && T.NODES.css.y < T.BOARD.y0 && !!T.AIR.ros && !!T.AIR.css; })); await wait(p, 900); ok('　はまると、止まる', await p.evaluate(() => !Object.keys(HUB_TEST.AIR).length));
  await p.click('[data-pet=ros]'); await wait(p, 300); await p.click('[data-pet=tt]'); await wait(p, 900); ok('　ほかの小さなノードの上なら、入れ替わる', await p.evaluate(() => HUB_TEST.NODES.ros.edge === 'w1' && HUB_TEST.NODES.tt.edge === 'n-1'));
  await p.click('[data-app=note]'); await wait(p, 300); await p.keyboard.press('Escape'); await wait(p, 400); ok('選ぶのをやめると、元の孔へ戻る', await p.evaluate(() => !HUB_TEST.AIR.note));
  ok('アプリがある端は縮められない', await p.isDisabled('[data-edge="0,-1"]')); await p.click('[data-edge="0,1"]'); await p.click('[data-edge="3,1"]'); ok('広げられる', await p.isVisible('[data-cell="-2,2"]'));
  const a = await p.locator('[data-app=once]').boundingBox(), b = await p.locator('[data-cell="-2,2"]').boundingBox(); await p.mouse.move(a.x + 20, a.y + 20); await p.mouse.down(); await p.mouse.move(b.x + 20, b.y + 20, { steps: 5 });
  await p.evaluate(() => addEventListener('pointerup', () => setTimeout(() => { const e = document.querySelector('[data-edge="2,1"]'); e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); e.click(); window.soon = !!document.querySelector('[data-cell="-2,-2"]'); }, 5), { once: true })); await p.mouse.up(); await wait(p, 100);
  ok('離した直後に押しても、押した分が効く', await p.evaluate(() => window.soon)); await p.click('[data-edge="2,-1"]'); ok('引きずっても移せる', await cell('once') === '-2,2', await cell('once'));
  await p.keyboard.press('Escape'); ok('変更がある時は、Escape で消えない', await p.isVisible('#bar'));
  { const real = g.ctx.apiSaveBoard; g.ctx.apiSaveBoard = () => { throw new Error('混み合っています'); }; await p.click('#lay [data-do=save]'); await wait(p, 300); g.ctx.apiSaveBoard = real; ok('保存できない時は、理由を出し、動かした分を残す', /混み合っています/.test(await p.textContent('#bar p')) && await cell('once') === '-2,2' && !(await p.isDisabled('#lay [data-do=save]'))); }
  const late = await p.evaluate(() => { const c = q => document.querySelector(q).click(), was = String(HUB_TEST.NODES.note.cell); c('#lay [data-do=save]'); const shut = document.querySelector('#lay').inert; c('[data-app=note]'); c('[data-cell="1,-1"]'); c('[data-do=quit]'); dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return shut && String(HUB_TEST.NODES.note.cell) === was && !document.querySelector('#lay').hidden && /保存しています/.test(document.querySelector('#bar p').textContent); });
  ok('保存している間は、動かせない（動かした分が消えないように）', late); await wait(p); ok('保存が終わると、触れるように戻る', !(await p.evaluate(() => document.querySelector('#lay').inert))); const s = JSON.parse(g.props.board); ok('保存すると覚える', String(s.area) === '-2,1,-1,2' && String(s.at.once) === '-2,2' && s.edge.ros === 'w1' && s.edge.tt === 'n-1' && !(await p.isVisible('#lay')), s);
  ok('動かした後も押し違いなし', !(await aim(p)).bad.length); for (const i of ['css', 'hw', 'once']) { await focus(p, i); const r = await near(p); ok(`　${i} の相手 ${r.n} 件が読める`, !r.bad.length, r.bad); await p.evaluate(() => document.querySelector('[data-back]').click()); await wait(p); }
  await start(); await p.click('[data-app=note]'); await p.click('[data-app=hw]'); await p.click('[data-do=quit]'); await wait(p); ok('やめると、元のまま', await cell('note') === '-1,-1');
  await start(); await p.click('[data-do=first]'); ok('はじめの配置に戻る', await cell('note') === '0,1'); await p.click('#lay [data-do=save]'); await wait(p); ok('戻したことも覚える', g.props.board === undefined, g.props.board);
  ok('エラーなし', !errors.length, errors); await close(); }
for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 600], [390, 844]]) { const { p, errors, close } = await open(browser, gas({ ...urls(ALL), board: JSON.stringify({ area: [-3, 3, -2, 2], at: {} }) }), { width: w, height: h }); await p.click('#cfg'); await p.click('#move'); await wait(p, 800);
  const bad = await p.evaluate(() => { const box = e => e.getBoundingClientRect(), S = box(document.querySelector('#stage')), all = [...document.querySelectorAll('#lay button')].map(e => [e.getAttribute('aria-label') || e.textContent, box(e)]), o = []; all.forEach(([n, r], i) => { if (r.left < S.left - 1 || r.right > S.right + 1 || r.top < S.top - 1 || r.bottom > S.bottom + 1) o.push(['はみ出し', n]); all.slice(i + 1).forEach(([m, q]) => { if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 2 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 2) o.push(['重なり', n, m]); }); }); return o; });
  ok(`${w}×${h}：広げた盤でも、押す所が重ならず画面に収まる`, !bad.length && !errors.length, bad.slice(0, 4).concat(errors)); 
  await p.click('[data-pet=ros]'); await wait(p, 300); const out = await p.evaluate(min => { const S = document.querySelector('#stage').getBoundingClientRect(); return [...document.querySelectorAll('[data-row]')].map(e => [e.dataset.row, e.getBoundingClientRect()]).filter(([, r]) => r.left < S.left - 1 || r.right > S.right + 1 || r.top < S.top - 1 || r.bottom > S.bottom + 1 || r.width < min || r.height < min).map(([s, r]) => [s, r.width, r.height, r.top]); }, w < 500 ? 20 : 24); /* スマホの幅で盤まで広げた時は、隣り合う小さなノードが21pxになる */ ok('　小さなノードの、四方の縁の孔も画面に収まる', !out.length, out); await close(); }

}
await browser.close();
console.log(ng ? `\n${ng}件が通らなかった` : '\nすべて通った'); process.exit(ng ? 1 : 0);
