// 更新盤の画面の試験（スマホの縦画面）：node apps/update-board/tests/ui.test.mjs（先に python3 scripts/build.py）
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
let pw; try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire(execSync('npm root -g').toString().trim() + '/')('playwright'); }
const html = fs.readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8'), L = JSON.parse(fs.readFileSync(new URL('../src/ledger.json', import.meta.url), 'utf8'));
let bad = 0; const ok = (n, c, m = '') => { if (!c) bad++; console.log((c ? '  ○ ' : '  × ') + n + (c ? '' : ' → ' + JSON.stringify(m))); };
const sha = (i, n) => (i + n).split('').map(c => c.charCodeAt(0).toString(16)).join('').padEnd(40, '0').slice(0, 40), hour = 36e5;
const sample = (n, more = {}) => ({ at: new Date().toISOString(), apps: Object.fromEntries(L.apps.map(a => [a.id, { v: Array.from({ length: n[a.id] || 1 }, (_, j) => ({ sha: sha(a.id, j), at: '2026-12-20T00:00:00Z', t: j ? '直し<b>' + j : '初め', s: {} })), now: {} }])), ...more });
const all = Object.fromEntries(L.apps.map(a => [a.id, sha(a.id, 0)]));
const browser = await pw.chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
async function open(data, rec, size = { width: 390, height: 664 }) {
  const ctx = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, timezoneId: 'Asia/Tokyo' }), p = await ctx.newPage(), o = { p, ctx, data, errors: [] };
  p.on('pageerror', e => o.errors.push(String(e)));
  await ctx.route('http://board.test/**', r => { const u = new URL(r.request().url()); return u.pathname === '/' ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : u.pathname === '/updates.json' ? o.data ? r.fulfill({ json: o.data }) : r.fulfill({ status: 503 }) : r.fulfill({ status: 204 }); });
  if (rec) await p.addInitScript(r => { if (!localStorage.getItem('update-board-1')) localStorage.setItem('update-board-1', JSON.stringify({ rec: r, past: [] })); }, rec);
  await p.goto('http://board.test/'); await p.waitForTimeout(450); return o;
}
const next = p => p.textContent('#next b'), key = (p, n) => p.locator(`.key[aria-label^="${n}"]`), num = (p, n) => key(p, n).locator('.num').textContent(), wall = (p, n) => key(p, n).locator('path').first().getAttribute('d');
await Promise.all([
  async () => {
    const o = await open(sample({ hub: 2, note: 4 }), all), { p } = o;
    ok('溜まった数が出て、いちばん溜まった物を次に貼る', await num(p, 'ノート評価') === '3' && await num(p, '校務盤') === '1' && /ノート評価（3回分）/.test(await next(p)), await next(p));
    await key(p, 'ノート評価').locator('.top').tap(); await p.waitForTimeout(400);
    ok('キーを押すと床まで沈み、次は校務盤', await num(p, 'ノート評価') === '' && !await wall(p, 'ノート評価') && /校務盤/.test(await next(p)), await next(p));
    await p.reload(); await p.waitForTimeout(450); ok('開き直しても記録が残る', await num(p, 'ノート評価') === '');
    await p.tap('#undo'); await p.waitForTimeout(400); ok('取り消すと戻る（開き直した後でも）', await num(p, 'ノート評価') === '3');
    o.data = sample({ hub: 2, note: 5 }); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(500); ok('画面に戻ると、新しい更新を読む', await num(p, 'ノート評価') === '4');
    for (let i = 0; i < 2; i++) await p.tap('#done'); await p.waitForTimeout(100); ok('全部済めば「全部、最新」', /全部、最新/.test(await next(p)) && await p.isDisabled('#done'));
    ok('画面エラーなし', !o.errors.length, o.errors); await o.ctx.close();
  },
  async () => {
    const o = await open(sample({}), null), { p } = o;
    ok('初めは全部「?」。最新とは言わない', (await p.locator('.num').allTextContents()).every(t => t === '?') && /不明/.test(await next(p)));
    await p.tap('#v2'); await p.tap('#move summary'); await p.fill('#text', `hw ${sha('hw', 0)}\nnote xx`); await p.tap('#in'); ok('記録の文を入れられる', /1個/.test(await p.textContent('#moved')) && await p.locator('[data-i=hw]').isDisabled());
    await p.tap('[data-i=css]'); ok('一覧でも押せる', await p.locator('[data-i=css]').isDisabled()); ok('題は文字のまま出す', await p.locator('#list small b').count() === 0); await o.ctx.close();
  },
  async () => {
    const d = sample({ note: 2 }); d.apps.note.v[0].s = {}; d.apps.note.v[1].s = { hub: [2, 2] }; d.apps.hub.now = { note: [2, 2] }; // 手で貼るアプリで試す（自動のアプリは、貼らなくても番号が進む）
    const o = await open(d, all), { p } = o, red = () => p.locator('path[stroke="var(--cut)"]').count();
    ok('版の合わない線は赤く切れ、直す側を先に出す', await red() === 2 && /ノート評価/.test(await next(p)) && /合っていない/.test(await p.textContent('#next .warn')), await red());
    await p.tap('#done'); await p.waitForTimeout(350); ok('貼ったと記録すると、つながる', await red() === 0); await o.ctx.close();
  },
  async () => {
    const o = await open(null, all), { p } = o; ok('初めて開いて読めない時は、もう一度読める', /読めない/.test(await next(p)) && !await p.isDisabled('#done'));
    o.data = sample({ map: 2 }); await p.tap('#done'); await p.waitForTimeout(400); ok('読めたら出る', /配置図/.test(await next(p)));
    o.data = null; await p.reload(); await p.waitForTimeout(450); ok('次に読めなくても、前の物で出す', /配置図/.test(await next(p)) && /つながらない/.test(await p.textContent('#when')));
    o.data = { ...sample({}), at: new Date(Date.now() + 1000).toISOString() }; await o.ctx.close();
    const q = await open({ ...sample({}), at: new Date(Date.now() - 20 * hour).toISOString() }, all); ok('一覧が古いままの時は、知らせる', /停止中/.test(await q.p.textContent('#when'))); await q.ctx.close();
  },
  async () => {
    const o = await open(sample({ hw: 9, note: 3 }), all), { p } = o, c = await o.ctx.newCDPSession(p), touch = (type, ...t) => c.send('Input.dispatchTouchEvent', { type, touchPoints: t.map(([x, y], id) => ({ x, y, id })) });
    const box = n => key(p, n).locator('.top').boundingBox(), home = await box('校務盤'), slide = async (...s) => { await touch('touchStart', ...s[0]); for (const q of s.slice(1)) await touch('touchMove', ...q); await touch('touchEnd'); await p.waitForTimeout(80); };
    const note = await box('ノート評価'), mid = b => [b.x + b.width / 2, b.y + b.height / 2], [x, y] = mid(note), away = async () => { const n = mid(await box('ノート評価')); return Math.hypot(n[0] - x, n[1] - y); };
    ok('はじめは「もとの角度」を出さない', !await p.isVisible('#home'));
    await slide([[x, y]], [[x - 30, y + 10]], [[x - 120, y + 20]]); ok('1本の指でキーの上からなぞると回る。押したことにならない', await away() > 40 && await num(p, 'ノート評価') === '2' && await p.isVisible('#home'), await away());
    const lost = []; for (let i = 0; i < 8; i++) { await slide([[300, 300]], [[260, 300]], [[210, 300 + (i % 2 ? 90 : -90)]]); lost.push(await p.evaluate(() => { const m = document.querySelector('main').getBoundingClientRect(); return [...document.querySelectorAll('.key .top')].map(e => e.getBoundingClientRect()).filter(b => b.left < 0 || b.right > innerWidth || b.top < m.top || b.bottom > m.bottom).length; })); } ok('どの向きでも、キーは画面からはみ出さない', !lost.some(Boolean), lost);
    await p.tap('#home'); await p.waitForTimeout(400); ok('「もとの角度」で、元の所に戻る', await away() < 1 && !await p.isVisible('#home'), await away());
    await slide([[150, 280], [240, 280]], [[120, 280], [270, 280]], [[60, 280], [330, 280]]); const big = await box('校務盤'); ok('2本の指で開くと大きくなる', big.width > home.width * 2 && await num(p, 'ノート評価') === '2', big.width / home.width);
    await slide([[150, 280], [240, 280]], [[150, 330], [240, 330]], [[150, 360], [240, 360]]); const low = await box('校務盤'); ok('2本の指でずらせる', Math.abs(low.y - big.y - 80) < 3 && Math.abs(low.width - big.width) < 1, low.y - big.y);
    await p.touchscreen.tap(...mid(low)); await p.waitForTimeout(100); ok('大きくした後も、キーを押せる', /校務盤は、もう最新/.test(await p.getAttribute('#s', 'aria-label')), await p.getAttribute('#s', 'aria-label'));
    await slide([[60, 280], [330, 280]], [[180, 280], [210, 280]]); ok('小さくできる（0.6倍まで）', Math.abs((await box('校務盤')).width / home.width - .6) < .02, (await box('校務盤')).width / home.width);
    ok('画面エラーなし（角度と大きさ）', !o.errors.length, o.errors); await o.ctx.close();
  },
  ...[[390, 844], [390, 664], [360, 560], [430, 932], [844, 390], [360, 520]].map(([width, height]) => async () => {
    const o = await open(sample(Object.fromEntries(L.apps.map(a => [a.id, 9]))), all, { width, height }), { p } = o;
    const r = await p.evaluate(() => { document.querySelector('main').scrollIntoView({ block: 'end' }); const W = innerWidth, m = document.querySelector('main').getBoundingClientRect(), k = [...document.querySelectorAll('.key')].map(g => { const b = g.querySelector('.top').getBoundingClientRect(); return { n: g.getAttribute('aria-label'), hit: g.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)), in: b.left >= 0 && b.right <= W && b.top >= m.top && b.bottom <= m.bottom, s: Math.min(b.width, b.height) }; }); return { n: k.length, bad: k.filter(x => !x.hit || !x.in || x.s < 44), btn: [...document.querySelectorAll('button')].filter(b => b.offsetParent && b.offsetHeight < 44).length, over: document.documentElement.scrollWidth > W }; });
    ok(`${width}×${height}：いちばん高くても、全部のキーが画面の中で押せる`, r.n === L.apps.length && !r.bad.length && !r.btn && !r.over, r); await o.ctx.close();
  }),
].map(f => f()));
await browser.close(); console.log(bad ? `不合格 ${bad}` : '全部合格'); process.exit(bad ? 1 : 0);
