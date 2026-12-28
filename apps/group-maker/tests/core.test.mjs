// 組分けの計算のテスト。 node --test apps/group-maker/tests/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../src/core.js');
const seq = n => Array.from({ length: n }, (_, i) => 's' + i);
function rng(seed) { return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; }

test('人数：割り切れない分は多い組に回し、指定より少ない組は作らない', () => {
  assert.deepEqual(C.sizes(31, 4), [5, 5, 5, 4, 4, 4, 4]);
  assert.deepEqual(C.sizes(32, 4), Array(8).fill(4));
  assert.deepEqual(C.sizes(7, 2), [3, 2, 2]);
  assert.deepEqual(C.sizes(31, 30), [31]);
  assert.deepEqual(C.sizes(20, 30), [20]);
  for (let n = 1; n <= 45; n++) for (let k = 2; k <= 30; k++) {
    const s = C.sizes(n, k);
    assert.equal(s.reduce((a, b) => a + b, 0), n);
    if (n >= k) assert.ok(s.every(x => x >= k), `${n}人${k}人組`);
  }
});
test('全員がちょうど1つの組に入る', () => {
  for (const k of [2, 3, 4, 5, 6, 10, 30]) {
    const r = C.make(seq(33), k, { rand: rng(k) });
    const all = r.groups.flat().sort();
    assert.deepEqual(all, seq(33).sort());
  }
});
test('押すたびに違う案になる', () => {
  const a = JSON.stringify(C.make(seq(30), 4).groups), b = JSON.stringify(C.make(seq(30), 4).groups);
  assert.notEqual(a, b);
});
test('離す組合せは同じ組にしない', () => {
  const apart = [['s0', 's1'], ['s0', 's2'], ['s3', 's4'], ['s5', 's6'], ['s1', 's2']];
  for (let i = 0; i < 50; i++) {
    const r = C.make(seq(30), 4, { apart, rand: rng(i + 1) });
    assert.equal(r.apart, 0);
    r.groups.forEach(g => apart.forEach(([a, b]) => assert.ok(!(g.includes(a) && g.includes(b)))));
  }
});
test('離せない時は数を返す（全員1組）', () => {
  const r = C.make(seq(10), 30, { apart: [['s0', 's1']] });
  assert.equal(r.apart, 1);
});
test('前回と同じ相手をなるべく避ける', () => {
  const prev = C.make(seq(32), 4, { rand: rng(7) }).groups;
  const r = C.make(seq(32), 4, { prev: C.pairsOf(prev), rand: rng(9) });
  assert.equal(r.prev, 0);
});
test('名前の出し方', () => {
  const R = [{ key: 'a', no: 1, name: '佐藤 健太' }, { key: 'b', no: 2, name: '佐藤　美咲' }, { key: 'c', no: 3, name: '鈴木 一郎' }, { key: 'd', no: 4, name: '田中花子' }];
  assert.deepEqual(C.labels(R, 'no'), { a: '1', b: '2', c: '3', d: '4' });
  assert.deepEqual(C.labels(R, 'sei'), { a: '佐藤 健', b: '佐藤 美', c: '鈴木', d: '田中花子' });
  assert.deepEqual(C.labels(R, 'full'), { a: '佐藤 健太', b: '佐藤 美咲', c: '鈴木 一郎', d: '田中花子' });
  assert.equal(C.noSpaceCount(R), 1);
});
test('名簿の貼り付け：いろいろな形の表を読む', () => {
  const P = t => C.parseRoster(t).rows.map(x => [x.cls, x.no, x.name]);
  const two = [['', 1, '佐藤 健太'], ['', 2, '鈴木 美咲']];
  assert.deepEqual(P('番号\t氏名\n1\t佐藤 健太\n2\t鈴木 美咲'), two);
  assert.deepEqual(P('No.\t氏名\n1\t佐藤 健太\n2\t鈴木 美咲'), two);
  assert.deepEqual(P('出席番号\t児童氏名\n1\t佐藤 健太\n2\t鈴木 美咲'), two);
  assert.deepEqual(P('氏名\n佐藤 健太\n鈴木 美咲'), two);
  assert.deepEqual(P('佐藤 健太\n鈴木 美咲'), two);
  assert.deepEqual(P('1\t佐藤 健太\n2\t鈴木 美咲'), two);
  assert.deepEqual(P('番号\t姓\t名\n1\t佐藤\t健太\n2\t鈴木\t美咲'), two);
  assert.deepEqual(P('番号\t氏名\tふりがな\t性別\n1\t佐藤 健太\tさとう けんた\t男\n2\t鈴木 美咲\tすずき みさき\t女'), two);
  assert.deepEqual(P('1\tさとう けんた\t佐藤 健太\n2\tすずき みさき\t鈴木 美咲'), two); // 見出しなし・よみの列が先
  assert.deepEqual(P('メールアドレス\t番号\t氏名\n12345678@kyoiku.edu.nishi.or.jp\t1\t佐藤 健太\n12345679@kyoiku.edu.nishi.or.jp\t2\t鈴木 美咲'), two);
  assert.deepEqual(P('\t番号\t氏名\n\t1\t佐藤 健太\n\t2\t鈴木 美咲\n\t\t\n'), two); // 空の列・空の行
  assert.deepEqual(P('学級\t番号\t氏名\n3年1組\t1\t佐藤 健太\n3年2組\t1\t鈴木 美咲'), [['1', 1, '佐藤 健太'], ['2', 1, '鈴木 美咲']]);
  assert.deepEqual(P('"番号"\t"氏名"\r\n"1"\t"佐藤　健太"\r\n'), [['', 1, '佐藤 健太']]);
  assert.match(C.parseRoster('No.\t氏名\n1\t佐藤 健太').cols, /番号＝A列、氏名＝B列/);
  assert.ok(C.parseRoster('1\n2\n3').errors.length > 0);
});

/* ---- 目的を選ぶ ---- */
const N = n => Array.from({ length: n }, (_, i) => '-' + (i + 1));
const inPair = (g, a, b) => g.some(x => x.includes(a) && x.includes(b));
test('目的：離す2人は、どの目的でも守る。全員がちょうど1つの組に入る', () => {
  const ids = N(32), apart = [['-1', '-2'], ['-3', '-4'], ['-1', '-5']], level = Object.fromEntries(ids.map((k, i) => [k, (i % 5) - 2])), weak = Object.fromEntries(ids.slice(0, 12).map((k, i) => [k, ['s' + i % 3]]));
  for (const aim of [{ pairs: [] }, { level }, { weak }]) for (let s = 1; s < 6; s++) { const r = C.make(ids, 4, { apart, aim, rand: rng(s) }); assert.equal(r.apart, 0); assert.deepEqual(r.groups.flat().sort(), [...ids].sort()); }
});
test('初めての相手：避けたい2人がほとんど入らず、押すたびに違う案になる', () => {
  const ids = N(32), old = [0, 1, 2, 3, 4, 5, 6, 7].map(g => ids.slice(g * 4, g * 4 + 4)), aim = { pairs: C.pairsOf(old).map(p => [...p, 3]) };
  const a = C.make(ids, 4, { aim, rand: rng(1) }).groups, b = C.make(ids, 4, { aim, rand: rng(2) }).groups; assert.equal(C.check(a, aim).met, 0); assert.notDeepEqual(a, b); assert.equal(C.check(old, aim).met, 48);
});
test('近づける：選び合う相手のいない児童の組に、挙げた相手のだれか1人がいる', () => {
  const ids = N(30), near = [['-1', '-2'], ['-1', '-3'], ['-9', '-20'], ['-15', '-1']]; let ok = 0;
  for (let s = 1; s <= 10; s++) { const g = C.make(ids, 3, { aim: { pairs: [], near }, rand: rng(s) }).groups; if ((inPair(g, '-1', '-2') || inPair(g, '-1', '-3')) && inPair(g, '-9', '-20') && inPair(g, '-15', '-1')) ok++; } assert.equal(ok, 10);
});
test('教え合い：どの組にも正答の高い児童がいて、力の合計がそろう。教え合いを重ねても、相手が替わる', () => {
  const ids = N(32), level = Object.fromEntries(ids.map((k, i) => [k, i < 9 ? 1.4 : i < 23 ? 0 : -1.4])), log = []; let met = 0, all = 0; const seen = new Set();
  for (let r = 0; r < 5; r++) {
    const aim = { level, pairs: log.flatMap((g, i) => C.pairsOf(g).map(p => [...p, 3 * 0.8 ** i])) }, g = C.make(ids, 4, { aim, rand: rng(r + 1) }).groups; assert.deepEqual(C.check(g, aim).low, []);
    const sum = g.map(x => x.reduce((t, k) => t + level[k], 0)); assert.ok(Math.max(...sum) - Math.min(...sum) <= 3, sum.join());
    for (const p of C.pairsOf(g)) { const k = C.key(...p); all++; if (seen.has(k)) met++; seen.add(k); } log.unshift(g);
  }
  assert.ok(met / all < 0.08, met + '／' + all);
});
test('同じつまずき：重なる相手が組にいる。見立てに、組ごとの技能が出る', () => {
  const ids = N(28), weak = Object.fromEntries(ids.slice(0, 12).map((k, i) => [k, [['7の段', '8の段', '九九の逆'][i % 3]]])), aim = { weak }, g = C.make(ids, 4, { aim, rand: rng(3) }).groups, k = C.check(g, aim);
  for (const x of ids.slice(0, 12)) assert.ok(g.find(q => q.includes(x)).some(y => y !== x && weak[y] && weak[y][0] === weak[x][0]), x); assert.ok(k.share.filter(s => s.length).length >= 3);
});
test('計算の時間：40人・4人組でも、押してすぐ出る', () => { const ids = N(40), aim = { level: Object.fromEntries(ids.map((k, i) => [k, i % 5 - 2])), pairs: C.pairsOf([ids]).map(p => [...p, 0.5]) }, t = Date.now(); C.make(ids, 4, { aim }); const ms = Date.now() - t; console.log('     ' + ms + 'ms'); assert.ok(ms < 400, ms + 'ms'); });
