// 相手のシートの形の見張り：node --test apps/homeroom-hub/tests/sheets.test.mjs
// 校務盤が当てにしている見出し（sheets.json）を、このリポジトリにあるアプリの本物の定義とくらべる。
// 宿題チェックと学習BASE は別のリポジトリなので、向こうの試験と scripts/check-sheets.mjs が見る
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8'), S = JSON.parse(read('../sheets.json'));
const NOTE = n => read('../../note-assessment/src/' + n), SOC = read('../../sociometry/src/Code.gs');
const HUB = Object.fromEntries(['read', 'roster', 'move', 'seat', 'mate'].map(n => [n, read(`../src/server/${n}.gs`).replace(/\/\*[\s\S]*?\*\//g, '')]));
const pick = (src, re) => { const m = src.match(re); assert.ok(m, '定義が見つからない：' + re); return vm.runInNewContext('(' + m[1] + ')'); };
const same = (a, b, what) => assert.equal(JSON.stringify(a), JSON.stringify(b), what + ' の形が変わっています。先に校務盤（src/server）を新しい形に対応させ、sheets.json と links.json の番号を直してください');
const head = (real, want, what) => same((real || []).slice(0, want.length), want, what);

test('ノート評価：本物のシートの見出しと合っている', () => {
  const real = pick(NOTE('Setup.gs'), /const SETUP_SHEETS = (\{[\s\S]*?\n\});/), move = pick(NOTE('Roster.gs'), /const MOVE_HEAD = (\[.*?\]);/), memo = pick(NOTE('Aggregate.gs'), /const SHEET = "メモ";[\s\S]*?const HEAD\s*= (\[.*?\]);/);
  real['名簿'] = [...real['名簿'], ...move]; real['メモ'] = memo;
  for (const k in S.note) head(real[k], S.note[k], 'ノート評価「' + k + '」');
  const fold = pick(HUB.roster, /var FOLD = (\{.*\});/); same([...fold.note.keep].slice(0, 4), pick(NOTE('Year.gs'), /const YEAR_TARGETS = (\[.*?\]);/), 'ノート評価の年度の控え');
});
test('人間関係分析：本物のシートの見出しと合っている', () => {
  const lines = [...SOC.matchAll(/\[('[^'\n]*'(?:, *'[^'\n]*')+)\]/g)].map(m => vm.runInNewContext('[' + m[1] + ']').join('|')), has = (h, k) => assert.ok(lines.some(l => l.startsWith(h.join('|'))), '人間関係分析「' + k + '」の見出しが変わっています：' + h.join('・'));
  for (const k in S.soc) if (k !== '名簿') has(S.soc[k], k);
  has(S.soc['名簿'].slice(0, 4), '名簿'); assert.ok(SOC.includes(`getRange(1, 5).setValue('${S.soc['名簿'][4]}')`), '性別は5列目');
  assert.match(SOC, /const ROSTER_IN_COL = 11, ROSTER_OUT_COL = 12;/); assert.match(SOC, /const TERM_UNIT_COL = 6;/); assert.match(SOC, /conf\.getRange\(1, 4\)\.setValue\(CONF_NONRESP_HEAD\)/);
  /* 校務盤が今年度のファイルを作る時の見出しも、本物と同じ */
  const made = pick(HUB.roster, /var SOC = (\{.*\});/); for (const k in made) same(made[k], S.soc[k], '校務盤が作る「' + k + '」');
});
test('校務盤が使うシートは、全部 sheets.json に載っている', () => {
  const all = new Set(Object.values(S).flatMap(o => typeof o === 'object' ? Object.keys(o) : [])), own = new Set(['ハブ連携', '運用ログ', 'facts', 'catalog' /* 学習BASE。見出しの名前で読み、無ければ止まる。約束は向こうの links.json と試験 */]), used = new Set();
  for (const src of Object.values(HUB)) {
    for (const m of src.matchAll(/(?:tab\(\w+, *|sheet\(|getSheetByName\()"([^"]+)"/g)) used.add(m[1].replace(/_$/, ''));
    for (const m of src.matchAll(/(?:need\(|edit\(|keep: |must: |empty: )(\[[^\]]*\])/g)) JSON.parse(m[1]).forEach(n => used.add(n));
  }
  assert.ok(used.size > 12); for (const n of used) assert.ok(all.has(n) || own.has(n), '「' + n + '」を sheets.json に足してください');
  same(pick(HUB.seat, /tab: "座席", head: (\[.*?\])/), S.hw['座席'], '席を届ける先'); same(pick(HUB.seat, /tab: "座席の記録", head: (\[.*?\])/), S.hw['座席の記録'], '席の記録の写し先');
});
