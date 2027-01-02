// 台帳・置き場・線の通り道の試験：node --test apps/homeroom-hub/tests/model.test.mjs
// アプリを足す・しまう・まとめる・中心をやめる、を順に試し、位置の記憶と線の見やすさが崩れないことを確かめる
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = f => fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const ctx = vm.createContext({ Math, Number, Object, Array });
for (const f of ['catalog.js', 'model.js', 'layout.js']) vm.runInContext(src(f), ctx);
const { HUB_CATALOG: CAT, HubModel, HubLayout } = ctx;
const make = (saved, cat = CAT, board = null, wide = false) => { const m = HubModel.build(cat, saved, board); m.board = HubLayout.arrange(m, board, wide); return m; };
const base = make({});

/* 線がアプリの上を通らない・ほかの線と1目盛り（28.5）以上は重ならない・板からはみ出さない・箱どうしが重ならない */
function sound(m, name, most = 28) {
  const ids = Object.keys(m.nodes), seg = [];
  for (const i of ids) for (const j of ids) if (i < j) {
    const a = m.nodes[i], b = m.nodes[j];
    assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) >= (a.w + b.w) / 2 + 10, `${name}: ${i} と ${j} が重なる`);
  }
  const in4 = (b, x, y, r = 0) => x - r > b.x0 && x + r < b.x1 && y - r > b.y0 && y + r < b.y1;
  const walk = (k, l, seg) => {
    assert.ok(l.raw && l.raw.length >= 2, `${name}: ${k} に線がない`);
    for (let i = 1; i < l.raw.length; i++) {
      const [p, q] = [l.raw[i - 1], l.raw[i]];
      assert.ok(Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6, `${name}: ${k} が斜め`);
      for (let t = 0; t <= 60; t++) {
        const x = p[0] + (q[0] - p[0]) * t / 60, y = p[1] + (q[1] - p[1]) * t / 60;
        assert.ok(in4((m.links[k] && (m.nodes[l.a].isle || m.nodes[l.b].isle)) ? m.board.o : m.board, x, y), `${name}: ${k} が板の外`);
        for (const i2 of ids) { const n = m.nodes[i2]; assert.ok(Math.max(Math.abs(x - n.x), Math.abs(y - n.y)) > n.w / 2 + 4, `${name}: ${k} が ${i2} の上を通る`); }
      }
      seg.push({ k, p, q });
    }
  };
  for (const [k, l] of Object.entries(m.links)) if (l.quiet) assert.ok(!l.raw, `${name}: ${k} が表に引かれている`); else walk(k, l, seg);
  for (const t of m.ties) walk(t.a + '=' + t.b, t, seg);
  /* 脇に付くノードは、相手のすぐ隣にいて、板に載っている */
  for (const i of ids) { const n = m.nodes[i]; assert.ok(in4(n.isle || n.floor ? m.board.o : m.board, n.x, n.y, n.w / 2) && !!(n.isle || n.floor) === !in4(m.board, n.x, n.y), `${name}: ${i} が板の外`); if (n.beside && m.nodes[n.beside]) { const c = m.nodes[n.beside]; assert.ok(c.isle && Math.min(Math.abs(n.x - c.x), Math.abs(n.y - c.y)) <= 16 /* 隣り合う島は、ぶつからないように少しずれる */ && Math.hypot(n.x - c.x, n.y - c.y) < 200, `${name}: ${n.beside} の島が ${i} の真横にない`); } }
  let over = 0;
  for (const s of seg) for (const t of seg) if (s.k < t.k && !(m.links[s.k] && m.links[s.k].pack && m.links[t.k] && m.links[t.k].pack === m.links[s.k].pack)) { /* 束の線どうしは、幹を一緒に通る */
    const v = Math.abs(s.p[0] - s.q[0]) < 1e-6, u = Math.abs(t.p[0] - t.q[0]) < 1e-6; if (v !== u) continue;
    const c = v ? 0 : 1, r = 1 - c; if (Math.abs(s.p[c] - t.p[c]) > 10) continue;
    over = Math.max(over, Math.min(Math.max(s.p[r], s.q[r]), Math.max(t.p[r], t.q[r])) - Math.max(Math.min(s.p[r], s.q[r]), Math.min(t.p[r], t.q[r])));
  }
  assert.ok(over < most, `${name}: 線が ${Math.round(over)} 重なる`);
}
const stay = (m, name) => { for (const i in m.nodes) if (base.nodes[i] && !m.nodes[i].isle && !m.nodes[i].paste && !m.nodes[i].floor && !m.nodes[i].moved) assert.deepEqual([m.nodes[i].x, m.nodes[i].y], [base.nodes[i].x, base.nodes[i].y], `${name}: ${i} が動いた`); };
const app = (name, kind, ...links) => ({ name, kind, links: links.map(([to, dir]) => ({ to, dir, what: '名簿' })) });

test('はじめの一覧：決めた置き場と通り道をそのまま使う', () => {
  sound(base, 'はじめ');
  assert.equal(Object.keys(base.nodes).length, 15);
  assert.ok(Object.values(base.links).every(l => !l.auto || l.feed || l.a === 'abs' || l.a === 'tt' || l.a === 'plan' || l.seat || l.pull), '名簿・欠席・時間割・週案・席・提出の様子の線のほかに、道を自動で決める線は無い'); assert.ok(base.links['hw>base'].raw && !base.links['hw>base'].quiet, '宿題チェックから学習BASEへ、提出の様子の線が見える'); assert.ok(base.links['tt>hw'].day && !base.links['tt>hw'].quiet, '登校日の線が、時間割から宿題チェックへ伸びる'); assert.ok(base.links['abs>hw'].day && base.links['abs>grp'].day && !base.links['hw>grp']); assert.ok(Object.values(base.links).every(l => (l.a !== 'css' && l.b !== 'css') || l.b === 'ros'), 'CSS とつながるのは名簿だけ');
  { const { edges, mess, ...b } = JSON.parse(JSON.stringify(base.board)); assert.ok(mess.cross <= 1 && mess.bends <= 6, '線の交差と曲がり角が増えた：' + JSON.stringify(mess)); assert.ok(base.links['abs>hw'].pack && base.links['abs>hw'].pack === base.links['tt>hw'].pack, '欠席と時間割の線は、1本の束で宿題チェックへ入る'); assert.deepEqual(b, { x0: -533.8, x1: 381, y0: -391, y1: 391, area: [-1, 1, -1, 1], o: { x0: -767.8, x1: 501, y0: -391, y1: 391 } }); }
  for (const l of CAT.links) for (const i of [l.a, l.b]) assert.ok(CAT.apps.some(a => a.id === i));
});
test('アプリを1つずつ15個まで足しても、前からあるアプリは動かない', () => {
  const saved = {}, kinds = ['send', 'learn', 'tie', 'tool', 'send'], to = ['css', 'hw', 'base', 'css', 'once'];
  let was = base;
  for (let i = 0; i < 15; i++) {
    saved['x' + String(100 + i)] = app('追加' + i, kinds[i % 5], [to[i % 5], i % 2 ? 'to' : 'from'], ...(i % 4 === 0 ? [['soc', 'to']] : []));
    const m = make(saved); sound(m, '追加' + (i + 1), 33); /* 混み合うと、CSS の口元で1目盛りと口までの長さ（32）だけ重なることがある */ stay(m, '追加' + (i + 1));
    for (const id in was.nodes) if (!was.nodes[id].isle && !was.nodes[id].paste && !was.nodes[id].floor) assert.deepEqual([m.nodes[id].x, m.nodes[id].y], [was.nodes[id].x, was.nodes[id].y], `${i + 1}個目で ${id} が動いた`);
    was = m;
  }
});
test('途中のアプリを消しても、覚えた置き場にとどまる', () => {
  const saved = { x1: app('あ', 'send', ['hw', 'to']), x2: app('い', 'send', ['hw', 'to']), x3: app('う', 'send', ['hw', 'to']) };
  let m = make(saved); for (const i of ['x1', 'x2', 'x3']) saved[i].at = [...m.nodes[i].cell];
  const at = [...m.nodes.x3.cell]; delete saved.x1; m = make(saved); assert.deepEqual([...m.nodes.x3.cell], at); sound(m, '消した後');
});
test('しまう：線も消え、残りは動かない', () => {
  const m = make({ hw: { st: 'rest' }, once: { st: 'rest' }, note: { st: 'rest' }, clock: { st: 'rest' }, grp: { st: 'rest' } });
  sound(m, 'しまう'); stay(m, 'しまう'); assert.ok(!m.nodes.hw); assert.ok(!Object.keys(m.links).some(k => /hw|note|grp/.test(k)));
});
test('まとめる：線は付け替わり、二重の線は1本になり、自分への線は消える', () => {
  const m = make({ grp: { st: 'into', into: 'seat' } });
  sound(m, 'まとめる'); stay(m, 'まとめる');
  assert.equal(m.links['ros>seat'].what, '配慮・離す組合せ');
  assert.ok(m.links['abs>seat'] && m.links['seat>hw']); assert.equal(m.real('grp'), 'seat');
  assert.ok(!make({ soc: { st: 'into', into: 'css' } }).links['soc>css']);
});
test('名簿のもと（CSS）をまとめると、まとめた先が役目と置き場を引き継ぎ、名簿のノードも脇に付いて来る', () => {
  const m = make({ x1: app('新しい名簿', 'send'), css: { st: 'into', into: 'x1' } });
  sound(m, '中心の交代'); stay(m, '中心の交代'); assert.ok(m.nodes.x1.core); assert.ok(m.nodes.x1.isle); assert.ok(m.links['x1>ros'] && m.links['ros>seat']); assert.equal(m.nodes.ros.beside, 'x1');
});
test('中心をしまっても、全部しまっても、輪になっていても止まらない', () => {
  sound(make({ css: { st: 'rest' } }), '中心なし');
  const all = {}; CAT.apps.forEach(a => all[a.id] = { st: 'rest' }); assert.equal(Object.keys(make(all).nodes).length, 0);
  const loop = make({ hw: { st: 'into', into: 'once' }, once: { st: 'into', into: 'hw' } }); assert.ok(!loop.nodes.hw && !loop.nodes.once); sound(loop, '輪');
  sound(make({ hw: { st: 'into', into: 'なし' } }), '先が無い');
});
test('次の版で台帳からやめても、先生の登録があっても図は作れる', () => {
  const cat = JSON.parse(JSON.stringify(CAT)); cat.apps.find(a => a.id === 'once').gone = 'hw'; cat.apps.push({ id: 'news', name: '学級だより', kind: 'send' }); cat.links.push({ a: 'plan', b: 'news', what: '予定', how: 'plan' });
  const m = make({ once: { url: 'https://example.com' }, x1: { ...app('自作', 'send', ['css', 'from']), cell: [-1, -2] } }, cat);
  sound(m, '次の版'); stay(m, '次の版'); assert.ok(!m.nodes.once && m.nodes.news && m.links['plan>news']);
});
test('名簿の線：CSS から名簿のノードへ1本、そこから受け取るアプリへ、幹を一緒に通って分かれる', () => {
  const feeds = m => Object.values(m.links).filter(l => l.feed), f = feeds(base); assert.equal(f.map(l => l.b).sort().join(), 'base,grp,hw,note,soc'); assert.ok(f.every(l => l.a === 'ros' && l.raw[0] + '' === f[0].raw[0] + ''));
  assert.equal(base.links['css>ros'].raw.length, 2); assert.equal(base.links['css>ros'].how, 'hand');
  for (const l of Object.values(base.links)) if ((l.a === 'css' && l.b !== 'ros') || (l.b === 'css' && !base.nodes[l.a].out)) assert.ok(l.quiet, l.a + '>' + l.b);
  assert.ok(base.nodes.ros.w < base.nodes.css.w && base.nodes.css.w === base.nodes.hw.w && base.nodes.plan.w === base.nodes.hw.w, 'CSSと週案は、ほかのアプリと同じ大きさ'); assert.ok(['clock', 'map', 'print'].every(i => base.nodes[i].floor && base.nodes[i].w === base.nodes.ros.w), '道具は、小さなノードと同じ大きさで床にある');
  const m = make({ css: { st: 'rest' }, hw: { st: 'rest' } }); sound(m, 'CSSをしまう'); assert.ok(m.nodes.ros && !m.links['ros>hw'] && m.links['ros>note']);
  assert.equal(CAT.apps.filter(a => a.give).map(a => a.id).sort().join(), 'base,hw,note,soc');
});
test('同じアプリの2画面は、URL とシートを共有する', () => {
  const m = make({ hw: { url: 'https://a', sheet: 'S' }, soc: { url: 'https://b' } });
  assert.equal(m.nodes.once.url, 'https://a'); assert.equal(m.nodes.once.sheet, 'S'); assert.equal(m.nodes.seat.url, 'https://b'); assert.equal(m.nodes.once.bond, 'hw');
});
test('つながりの状態：両方に記録がある時だけ自動として扱い、版が違えば届いていない', () => {
  const l = { a: 'css', b: 'hw', how: 'plan' }, r = x => x, s = v => ({ send: [{ id: 'hw', v }] }), t = v => ({ take: [{ id: 'css', v }] });
  assert.equal(HubModel.linkState(l, null, null, r).how, 'plan'); assert.equal(HubModel.linkState(l, s('1'), null, r).how, 'plan');
  assert.equal(HubModel.linkState(l, s('1'), t('1'), r).st, 'done'); assert.equal(HubModel.linkState(l, s('2'), t('1'), r).st, 'wait');
  assert.equal(HubModel.linkState(l, s('2'), { ...t('1'), stop: [{ id: 'css', v: '12番' }] }, r).st, 'fail');
});

/* でたらめな配置を、同じ順番で作る */
const dice = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;
function shuffled(area, r) {
  const free = [...HubLayout.slots(area)].map(c => [...c]), at = {};
  for (const a of CAT.apps.filter(a => a.kind !== 'paste' && a.kind !== 'tool' && !CAT.apps.some(b => b.beside === a.id)).sort(() => r() - .5)) {
    const ok = free.filter(c => HubLayout.fits(c, area)); if (!ok.length) continue;
    const c = ok[Math.floor(r() * ok.length)]; free.splice(free.indexOf(c), 1); at[a.id] = c;
  }
  return { flat: 1, area, at, edge: { ros: 'nesw'[Math.floor(r() * 4)] + Math.floor(r() * 5 - 1), tt: 'nesw'[Math.floor(r() * 4)] + Math.floor(r() * 5 - 1) } };
}
test('小さなノード：四方の縁のどこにでも付き、相手の島が盤の外の真横に来る。ふさがっている・無い所なら、右の縁の空きへ', () => {
  const put = (edge, wide) => make({}, CAT, { flat: 1, area: [-1, 1, -1, 1], at: {}, edge }, wide), rows = edge => { const m = put(edge); sound(m, JSON.stringify(edge), 60); assert.equal(new Set(['ros', 'abs', 'tt'].map(i => m.nodes[i].edge)).size, 3); return m.nodes.ros.edge + m.nodes.tt.edge; };
  const all = base.board.edges.map(e => e.k); assert.equal(all.length, 20);
  for (const k of all) for (const t of ['e2', 'w2', 'n0', 's0']) if (k !== t) assert.equal(rows({ ros: k, tt: t }), k + t);
  assert.equal(rows({}), 'w3w0'); assert.equal(rows({ ros: 'n2', tt: 'n2' }), 'n2e0'); assert.equal(rows({ ros: 'w9' }), 'e0w0');
  { const m = put({}, true); assert.ok(m.board.edges.every(e => e.x - 42 > m.board.x0 && e.x + 42 < m.board.x1 && e.y - 42 > m.board.y0 && e.y + 42 < m.board.y1), '配置を変える間は、四方の縁が盤に載る'); assert.deepEqual([m.nodes.hw.x, m.nodes.ros.x], [base.nodes.hw.x, base.nodes.ros.x]); }
  for (const area of [[-2, 1, -1, 1], [-3, 4, -2, 2], [-2, 2, 0, 0]]) sound(make({}, CAT, { flat: 1, area, at: {}, edge: {} }), String(area), 60);
});
test('前の版で覚えた配置：道具は床へ出て、空いた右の列は閉じる。右の列にいたアプリは、近い段へ移る。ほかは動かない', () => {
  const at = { css: [-2, -1], clock: [2, 1], map: [2, 2], print: [2, 3], note: [-1, -1] }, m = make({}, CAT, { area: [-2, 2, -1, 1], at });
  sound(m, '前の版', 60); assert.ok(['clock', 'map', 'print'].every(i => m.nodes[i].floor && !m.nodes[i].cell)); assert.equal(m.nodes.note.cell + '', '-1,-1'); assert.deepEqual([...m.board.area], [-2, 1, -1, 1]); assert.ok(m.nodes.css.isle && !m.nodes.plan.isle);
  const n = make({}, CAT, { area: [-2, 2, -1, 1], at: { ...at, note: [2, 4] } }); assert.equal(n.nodes.note.cell + '', '2,1'); assert.equal(n.board.area[1], 2);
  assert.equal(make({}, CAT, { flat: 1, area: [-2, 2, -1, 1], at: { note: [2, 0] } }).nodes.note.cell + '', '2,0');
});
test('床の道具：何個足しても重ならず、つながりを書いた道具だけが盤に載る', () => {
  const saved = {}; for (let i = 0; i < 8; i++) saved['x' + i] = app('道具' + i, 'tool'); saved.x9 = app('つながる道具', 'tool', ['hw', 'to']);
  for (const edge of [{}, { ros: 'e2', tt: 'e3' }]) { const m = make(saved, CAT, { flat: 1, area: [-1, 1, -1, 1], at: {}, edge }); sound(m, '道具', 60); assert.equal(Object.values(m.nodes).filter(n => n.floor).length, 11); assert.ok(m.nodes.x9.cell && m.nodes.x9.w === m.nodes.hw.w); }
});
test('先生が決めた配置：どこへ動かしても、置いた場所のまま、線はアプリの上を通らずにつながる', () => {
  const r = dice(7), areas = [[-2, 2, -1, 1], [-3, 3, -1, 1], [-2, 2, -2, 2], [-2, 1, -2, 1], [-4, 4, -2, 2]];
  for (let i = 0; i < 60; i++) { const b = shuffled(areas[i % 5], r), m = make({}, CAT, b); sound(m, '配置' + i, 60); for (const id in b.at) assert.deepEqual([...m.nodes[id].cell], [...b.at[id]]); }
});
/* 線の付く所を、辺ごとに集める：[その辺の中央からのずれ] */
function ends(m) {
  const s = {}, add = (n, p) => { const x = p[0] - n.x, y = p[1] - n.y, side = Math.abs(x) > Math.abs(y); (s[n.id + (side ? 'x' : 'y') + ((side ? x : y) > 0)] ??= new Set()).add(Math.round(side ? y : x)); };
  for (const l of [...Object.values(m.links).filter(l => l.raw), ...m.ties]) { add(m.nodes[l.a], l.raw[0]); add(m.nodes[l.b], l.raw[l.raw.length - 1]); }
  return Object.values(s).map(v => [...v]);
}
const middle = v => Math.abs(v.reduce((a, b) => a + b, 0)) < 3;
test('線は辺の中央にそろう：1本なら中点、2本なら中点をはさむ。混んだ配置でも、ほとんどがそろう', () => {
  assert.ok(ends(base).filter(v => !middle(v)).every(v => v.includes(0)) && ends(base).filter(v => !middle(v)).length <= 1 /* 提出物と宿題チェックの真っすぐな二重線は折らないので、脇に入る束だけが中央をはさまない */, JSON.stringify(ends(base))); assert.ok(ends(base).filter(v => v.length > 1).length <= 2);
  const r = dice(7), areas = [[-2, 2, -1, 1], [-3, 3, -1, 1], [-2, 2, -2, 2], [-2, 1, -2, 1], [-4, 4, -2, 2]]; let all = 0, ok = 0;
  for (let i = 0; i < 60; i++) for (const v of ends(make({}, CAT, shuffled(areas[i % 5], r)))) { all++; if (middle(v)) ok++; }
  assert.ok(ok / all > .97, `${ok}/${all}`);
});
test('盤を広げても縮めても、アプリは動かない。広げた所にも、後から足したアプリが入る', () => {
  const at = {}; for (const i in base.nodes) if (base.nodes[i].cell) at[i] = [...base.nodes[i].cell];
  for (const area of [[-5, 2, -1, 1], [-2, 6, -1, 1], [-2, 2, -4, 1], [-2, 2, -1, 4]]) { const m = make({ x1: app('追加', 'send', ['css', 'from']) }, CAT, { flat: 1, area, at }); sound(m, area.join()); stay(m, area.join()); assert.deepEqual([...m.board.area], area); }
  assert.ok(HubLayout.goodArea([-8, 8, -4, 4])); for (const bad of [[-9, 2, -1, 1], [0, -1, 0, 0], [0, 0, 0], [0, 1.5, 0, 0], null]) assert.ok(!HubLayout.goodArea(bad));
});
test('しまったアプリの席に別のアプリを置いてから戻しても、置いたアプリは動かず、戻した方が空きへ入る', () => {
  const m = make({}, CAT, { flat: 1, area: [-2, 2, -1, 1], at: { note: [1, 1], x9: [1, 0] } });
  assert.deepEqual([...m.nodes.note.cell], [1, 1]); assert.notDeepEqual([...m.nodes.base.cell], [1, 1]); sound(m, '席の取り合い', 60);
});
test('名簿と欠席は、線で結ぶ。どの縁に置いても、線はアプリの上を通らない', () => {
  for (const abs of ['e2', 'e4', 'w2', 'n0', 's3']) { const m = make({}, CAT, { flat: 1, area: [-2, 2, -1, 1], at: {}, edge: { abs } }), t = m.ties.find(x => x.a === 'abs'); assert.equal(t.b, 'ros'); assert.ok(t.raw.length > 1, abs); sound(m, abs, 60); }
});
/* 画面のファイルは1枚につながるので、外側の名前が同じだと、後のファイルが前を黙って上書きする（2027-01、CARRY が重なり、配置を変える動きが壊れた） */
function globals(text) {
  const out = new Set([...text.matchAll(/^(?:var|let|const|function)\s+([\w$]+)/gm)].map(m => m[1]));
  for (const m of text.matchAll(/^var /gm)) { // 「var a = 1, b = 2;」の2つ目から
    let depth = 0, quote = '';
    for (let i = m.index + 4; i < text.length; i++) { const c = text[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; }
      else if (text.startsWith('/*', i)) i = text.indexOf('*/', i) + 1;
      else if ('"\'`'.includes(c)) quote = c; else if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) depth--;
      else if (!depth && c === ';') break; else if (!depth && c === ',') { const n = text.slice(i + 1).replace(/^\s*(?:\/\*[\s\S]*?\*\/\s*)*/, '').match(/^[\w$]+/); if (n) out.add(n[0]); } }
  }
  return out;
}
test('画面のファイルどうしで、外側の名前が重ならない', () => {
  assert.deepEqual([...globals('var a = { x: 1, y: 2 }, /* い, う */ b = ",c", d;\nfunction e() {}')].sort(), ['a', 'b', 'd', 'e']);
  const where = {}; for (const f of fs.readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.js'))) for (const n of globals(src(f))) (where[n] ??= []).push(f);
  assert.ok(where.CARRY && where.RISE && where.AIR, '名前を拾えている'); assert.deepEqual(Object.entries(where).filter(([, f]) => f.length > 1), []);
});
