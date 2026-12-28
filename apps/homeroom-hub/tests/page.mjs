// 画面の試験と見本のための土台：模擬の GAS をつないだ画面を作る
import { makeGas, distCode, distHtml, sampleBook } from './gas-mock.mjs';
export const ID = 'A'.repeat(44), ID2 = 'B'.repeat(44), ID3 = 'C'.repeat(44), NOW = '2026-05-12T00:30:00Z';
export const urls = ids => Object.fromEntries(ids.map(i => ['app_' + i, JSON.stringify({ url: 'https://example.com/' + i, ...(i === 'hw' ? { sheet: ID } : {}) })]));
export const ALL = ['css', 'hw', 'note', 'base', 'soc', 'grp', 'plan', 'clock', 'map', 'print'];
const row = (...r) => r;
// 「ハブ連携」を書くようになった先のアプリの見本（CSS→学年だより が届いていない）
export const linked = { [ID2]: { 'ハブ連携': [row('種類', '項目', '値'), row('送る', 'x1', '7')] }, [ID3]: { 'ハブ連携': [row('種類', '項目', '値'), row('更新', '', '2026-05-12 08:00'), row('残り', '件', '2'), row('マス', '4', '8:1,5'), row('受ける', 'css', '6'), row('取り込み画面', '', '1'), row('自動', '切', '')] } };
export function gas(props = urls(ALL), books = {}, more = {}) { return makeGas(distCode(), { ...more, props: { ...props }, books: { [ID]: sampleBook(), ...books }, html: distHtml(), now: NOW }); }
export async function open(browser, g, size = { width: 1366, height: 768 }, { hold = false, ...opts } = {}) { // hold＝返事を止めておく。window.gate を空にして呼ぶと、返る
  const ctx = await browser.newContext({ viewport: size, ...opts }), p = await ctx.newPage(), errors = [];
  p.on('pageerror', e => errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await p.exposeFunction('__gas', (f, a) => { try { return { ok: g.ctx[f](...a) ?? null }; } catch (e) { return { ng: e.message }; } });
  if (hold) await p.addInitScript(() => { window.gate = []; });
  await p.addInitScript(names => {
    window.opened = []; window.open = u => { window.opened.push(u); return {}; };
    const make = (ok, ng) => { const o = { withSuccessHandler: f => make(f, ng), withFailureHandler: f => make(ok, f) }; names.forEach(n => { o[n] = (...a) => { (window.gate ? new Promise(go => window.gate.push(go)) : Promise.resolve()).then(() => window.__gas(n, a)).then(r => r.ng ? ng && ng(new Error(r.ng)) : ok && ok(r.ok)); }; }); return o; };
    window.google = { script: { run: make() } };
  }, ['hubCall']);
  await ctx.route('http://hub.test/**', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: g.ctx.doGet({ parameter: Object.fromEntries(new URL(r.request().url()).searchParams) }).getContent() }));
  await p.goto('http://hub.test/'); await p.waitForTimeout(700);
  return { p, errors, close: () => ctx.close() };
}
