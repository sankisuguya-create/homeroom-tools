// サーバー（gas/Code.gs）を、GAS の各サービスを真似た部品の上で動かして確かめる。
//   node --test apps/child-support/tests/gas.test.mjs
// GAS はコメントを消して配ることがある（principles/gas-javascript-notes.md §2）ので、
// 「そのまま」と「コメントを消した形」の両方で同じ確かめをする。実機の GAS とは別物なので、
// 実機でしか分からないこと（権限の範囲・DriveApp の挙動・ロックの待ち）は docs/design.md に未確認として残す。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeGas } from './gas-mock.mjs';

const CODE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'gas', 'Code.gs'), 'utf8');
const strip = h => h.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

// 本物の GAS は google.script.run に「function 名前()」の宣言しか出さない。画面が呼ぶ api がすべて宣言されているか（模擬の GAS では分からない差）
test('画面が呼ぶ api はすべて function で宣言されている', () => {
  const page = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'platform', 'gas.js'), 'utf8');
  const called = [...new Set([...page.matchAll(/call\('(api[A-Za-z]+)'/g)].map(m => m[1]))];
  assert.ok(called.length > 20);
  const missing = called.filter(n => !new RegExp('^function ' + n + '\\(', 'm').test(CODE));
  assert.deepEqual(missing, [], 'function で宣言されていない api');
});

for (const [label, src] of [['そのまま', CODE], ['コメントを消した形', strip(CODE)]]) {
  test(`サーバー（${label}）：名簿・配慮項目・案・事案・決定と取り消し`, () => {
    const { ctx, env, call, db, drive, props, cache } = makeGas(src);
    ctx.setup();
    const FY = ctx.CONFIG.fiscalYear();
    // 4年 2学級×4人
    const rows = [];
    for (let k = 1; k <= 2; k++) for (let n = 1; n <= 4; n++) rows.push([String(40000000 + k * 10 + n), '児童' + k + n, 'じどう' + k + n, n % 2 ? '男' : '女', 4, k, n]);
    assert.equal(ctx.importRoster(FY, rows), 8);

    // 教員でないアカウントは拒否
    // 児童のアカウント・似せたドメイン・数字8桁の名前は、教員と見なさない
    for (const u of ['12345678@kyoiku.edu.nishi.or.jp', 'taro@kyoiku.edu.nishi.or.jp', '12345678@edu.nishi.or.jp', 'tanaka@sub.edu.nishi.or.jp', 'tanaka@edu.nishi.or.jp.example.com', 'tanaka@xedu.nishi.or.jp']) {
      env.user = u; assert.equal(call('apiListGrades').ok, false, u);
    }
    env.user = 'Tanaka@EDU.NISHI.OR.JP'; assert.equal(call('apiListGrades').ok, true, '大文字でも教員');
    env.user = '12345678@kyoiku.edu.nishi.or.jp';
    const denied = call('apiBoot', 4);
    assert.equal(denied.ok, false); assert.equal(denied.user, true);
    assert.ok(ctx.doGet().h.includes('教員のアカウント'));
    env.user = 'tanaka@edu.nishi.or.jp';

    const g = call('apiListGrades').v;
    assert.deepEqual(g.map(x => x.grade), [0, 1, 2, 3, 4, 5, 6], '新1年（0）から6年まで');
    assert.deepEqual(call('apiListGrades', FY + 1).v.map(x => x.grade), [1, 2, 3, 4, 5, 6], 'ほかの年度は1〜6年');
    assert.ok(call('apiRosterYears').v.includes(FY) && call('apiRosterYears').v.includes(FY + 1), '選べる年度に今年度と来年度');
    const g4 = g.find(x => x.grade === 4);
    assert.equal(g4.count, 8); assert.equal(g4.classes, 2);

    let b = call('apiBoot', 4);
    assert.ok(b.ok, b.err); assert.match(b.build, /^BUILD_/);
    assert.equal(b.v.years.length, 1); assert.equal(b.v.years[0].rows.length, 8);

    // 項目を足す前に作ったシート（通の列が無い）でも、足した項目を書ける
    const asd = db().getSheetByName('attrs_' + FY).data, ki = asd[0].indexOf('通級・要支援');
    assert.ok(ki > 0); asd.forEach(r => r.splice(ki, 1));
    assert.ok(call('apiSetAttr', FY, 4, '40000012', 'k10', 1).ok);
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000012').a.k10, 1);
    // 配慮項目の列の見出しは項目名（中立のキーはやめた）。改名すると全年度の見出しが書き変わり、値はそのまま読める
    const hd = () => db().getSheetByName('attrs_' + FY).data[0];
    assert.ok(hd().includes('通級・要支援_内容') && !hd().some(h => /^k\d+/.test(h)), '見出しは項目名');
    const s0 = call('apiSettings').v.settings, lab3 = s0.attrs.k3.label;
    const sv = l => call('apiSaveSettings', Object.assign(JSON.parse(JSON.stringify(s0)), { attrs: Object.assign({}, s0.attrs, { k10: Object.assign({}, s0.attrs.k10, { label: l }) }) }));
    assert.ok(sv('通級').ok);
    assert.ok(hd().includes('通級') && hd().includes('通級_内容') && !hd().includes('通級・要支援'), '改名で見出しが書き変わる');
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000012').a.k10, 1, '改名しても値は残る');
    assert.equal(sv(lab3).ok, false, '項目の名前の重なりは断る');
    assert.equal(sv('memo').ok, false, 'ほかの列名と同じ名前は断る');
    // 改名の前の名前の見出し（控えから戻した表）と、k1 などの古い見出しも読める
    hd()[hd().indexOf('通級')] = '通級・要支援';
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000012').a.k10, 1, '改名の前の名前で読める');
    hd()[hd().indexOf('通級・要支援')] = 'k10';
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000012').a.k10, 1, 'k10 の見出しでも読める');
    ctx.setup();
    assert.ok(hd().includes('通級') && !hd().includes('k10'), 'setup で古い見出しを項目名に移す');
    assert.ok(sv('通級・要支援').ok);

    // 配慮項目：今年度は直せる
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'k3', 2).ok);
    b = call('apiBoot', 4).v;
    assert.equal(b.years[0].rows.find(r => r.id === '40000011').a.k3, 2);
    // 外字の置き換え表：私用の文字1字 → 1〜2字だけ残す
    assert.equal(JSON.stringify(ctx.gaijiMap_({ '\uE001': '髙', 'あ': '亜', '\uE002': '', '\uE003': '<b>' })), JSON.stringify({ '\uE001': '髙', '\uE003': 'b' }));
    // 名簿に出てくる外字を集める（管理者だけ）
    assert.ok(call('apiImportRoster', FY, 4, [{ id: 'GJ1', name: '\uE001木 ハナ', kana: 'たかぎ はな', male: false, cls: 0, no: 88 }]).ok);
    const gjf = call('apiGaijiFound').v.find(x => x.code === 'U+E001');
    assert.ok(gjf && gjf.n === 1 && gjf.who[0].name === '\uE001木 ハナ');
    assert.ok(call('apiRemoveKids', FY, 4, ['GJ1'], 'mistake').ok); // ほかの試験の人数を変えない
    // メニューの3つを1回で返す。処理時間は操作ごとに数える（管理者だけが見られる）
    const mn = call('apiMenu', FY); assert.ok(mn.ok, mn.err); assert.ok(mn.v.grades.length && mn.v.settings.me && mn.v.years.includes(FY));
    const pf = call('apiPerf').v; assert.ok(pf.apiMenu && pf.apiMenu[0] >= 1 && pf.apiListGrades);
    // 組の数：空の組を足せ、児童のいる組は減らせない。学年の一覧と名簿の読み込みに出る
    assert.ok(call('apiSetClassCount', FY, 4, 3).ok);
    assert.equal(call('apiListGrades').v.find(x => x.grade === 4).classes, 3);
    assert.equal(call('apiBoot', 4).v.ncls[FY], 3);
    assert.equal(call('apiSetClassCount', FY, 4, 1).ok, false, '2組に児童がいるので1組にはできない');
    assert.equal(call('apiSetClassCount', FY, 4, 0).ok, false, '0組は断る'); assert.ok(call('apiSetClassCount', FY, 4, 9).ok, '上限は設けない（9組も作れる）');
    assert.ok(call('apiSetClassCount', FY, 4, 2).ok);
    // 名簿の「保存」：ためた変更をまとめて1回で書く。誤りのある件で止めて断る（その前の件は書かれる）
    const gas_ids4 = () => call('apiBoot', 4).v.years[0].rows.slice(0, 30).map(r => r.id);
    const ms = call('apiSetAttrs', [{ fy: FY, grade: 4, id: '40000011', k: 'k2', v: 1 }, { fy: FY, grade: 4, id: '40000012', k: 'memo', v: 1, text: 'まとめて' }]);
    assert.ok(ms.ok && ms.v.n === 2, ms.err);
    const mr = call('apiBoot', 4).v.years[0].rows;
    assert.equal(mr.find(r => r.id === '40000011').a.k2, 1); assert.equal(mr.find(r => r.id === '40000012').a.memo, 'まとめて');
    { // 誤りが1件でもあれば、どれも書かない（先に全部確かめる）
      const before = JSON.stringify(db().getSheetByName('attrs_' + FY).data);
      assert.equal(call('apiSetAttrs', [{ fy: FY, grade: 4, id: '40000011', k: 'k1', v: 1 }, { fy: FY, grade: 4, id: '40000011', k: 'kX', v: 1 }]).ok, false);
      assert.equal(JSON.stringify(db().getSheetByName('attrs_' + FY).data), before, '途中で断った時は半分だけ書かない'); }
    { // 多くの件をまとめて保存しても、表を読むのは1回・書くのは1回（以前は1件ごとに読み直し、1マスずつ書いていた）
      const sh = db().getSheetByName('attrs_' + FY), g0 = sh.getDataRange.bind(sh), r0 = sh.getRange.bind(sh); let nr = 0, nw = 0;
      sh.getDataRange = () => { nr++; return g0(); };
      sh.getRange = (...a) => { const rg = r0(...a), sv = rg.setValues.bind(rg); rg.setValues = v => { nw++; return sv(v); }; rg.setValue = v => { nw++; return sv([[v]]); }; return rg; };
      const ids = gas_ids4(); const list = ids.flatMap(id => [{ fy: FY, grade: 4, id, k: 'k1', v: 1 }, { fy: FY, grade: 4, id, k: 'k4', v: 1, text: '電話' }]);
      const big = call('apiSetAttrs', list);
      sh.getDataRange = g0; sh.getRange = r0;
      assert.ok(big.ok, big.err); assert.equal(nr, 2, '表を読むのは、保存で1回と、鍵を離した後に覚えを作り直す1回'); assert.equal(nw, 1, '書くのは1回');
      const after = call('apiBoot', 4).v.years[0].rows;
      assert.ok(ids.every(id => after.find(r => r.id === id).a.k1 === 1), 'まとめて書いた値が読める');
      call('apiSetAttrs', ids.map(id => ({ fy: FY, grade: 4, id, k: 'k1', v: 0 }))); }
    assert.equal(call('apiSetAttrs', [{ fy: FY, grade: 4, id: '40000011', k: 'kX', v: 1 }]).ok, false);
    assert.equal(call('apiSetAttr', FY, 4, '40000011', 'kX', 1).ok, false);
    assert.equal(call('apiSetAttr', FY, 4, '40000011', 'k3', 3).ok, false, '程度は2（アイコン＋）まで');
    assert.equal(call('apiSetAttr', FY, 4, '40000011', 'k5', 2).ok, false, 'ア・身・通は有無だけ');
    assert.equal(call('apiSetAttr', FY, 4, '40000011', 'k7', 2).ok, false, '賢・リ・運も有無だけ');
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'k5', 1, '=卵').ok);
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a.k5_t, "'=卵", 'ア・身・通の内容は文字のまま残る（式にしない）');
    // 保護者：経緯の文と事案の紐付け
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'k4', 2, '入学時から電話が多い', [7, 9]).ok);
    let k4 = call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a;
    assert.deepEqual([k4.k4, k4.k4_t, k4.k4_i], [2, '入学時から電話が多い', [7, 9]]);
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'k4', 0, '', []).ok);
    k4 = call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a;
    assert.equal(k4.k4_t, undefined, '無にすると経緯も消える');
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'k3', 2, '休み時間に手が出る', [2]).ok, '問も経緯と事案を持てる');
    assert.deepEqual(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a.k3_i, [2]);
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'k5', 0, '').ok);
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a.k5_t, undefined, 'なしにすると内容も消える');
    // 備考：列の無い古いシートでも書け、空にすると消える
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'memo', 1, '前の席').ok);
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a.memo, '前の席');
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a.k3, 2, '備考を書いても配慮項目は変わらない');
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'memo', 0, '').ok);
    assert.equal(call('apiBoot', 4).v.years[0].rows.find(r => r.id === '40000011').a.memo, undefined);

    // 案：版が合えば保存、古い版からの保存は上書きしない
    const plans = [{ letter: 'A', assign: {} }];
    assert.equal(call('apiSavePlans', 4, plans, 0).v.ver, 1);
    assert.equal(call('apiSavePlans', 4, plans, 0).v.conflict, true);
    assert.equal(call('apiSavePlans', 4, plans, 1).v.ver, 2);
    assert.equal(call('apiBoot', 4).v.plans.ver, 2);
    // 大枠（組の数と固定）は作り方・仮決めと一緒に保存し、meta 無しの保存では残す
    const meta = { roots: [{ id: 'g', name: '', nc: 4, fix: {} }, { id: 'x1', name: '3クラスの場合', nc: 3, fix: { '40000011': 2 } }], makes: [{ id: 's', name: '標準', root: 'g', nc: 4, gen: {}, fix: {} }], adopt: 'A' };
    assert.equal(call('apiSavePlans', 4, plans, 2, meta).v.ver, 3);
    assert.equal(call('apiSavePlans', 4, plans, 3).v.ver, 4);
    const bp = call('apiBoot', 4).v.plans;
    assert.equal(bp.roots[1].fix['40000011'], 2); assert.equal(bp.adopt, 'A');

    // 事案：名前を取れる文書は自動、取れない文書は空。URLが学校のドライブでなければ拒否
    const i1 = call('apiAddIncident', { url: 'https://docs.google.com/document/d/DOC1234567890abcdefghijXYZ/edit', title: '', date: '2026-10-02', type: '対人', ids: ['40000011', '40000021'] });
    assert.ok(i1.ok, i1.err); assert.equal(i1.v.title, '10月2日 休み時間の件');
    assert.equal(call('apiFetchTitle', 'https://docs.google.com/document/d/NOACCESS0000000000000000/edit').v.title, '');
    assert.equal(call('apiAddIncident', { url: 'https://example.com/x', title: 'x', date: '2026-10-02', type: '対人', ids: ['40000011'] }).ok, false);
    b = call('apiBoot', 4).v;
    assert.equal(b.incidents.length, 1); assert.deepEqual(b.incidents[0].ids, ['40000011', '40000021']);
    assert.equal(call('apiSchoolIncidents').v.length, 2);
    // 関係図つきの事案：関係する児童と役割は関係図から決まり、直すと入れ替わる
    const dg = { nodes: [{ id: '40000011', x: 10, y: 10 }, { id: '40000012', x: 100, y: 10 }], edges: [{ f: 'k:40000012', t: 'k:40000011' }] };
    const di = call('apiAddIncident', { url: 'https://docs.google.com/document/d/DG1/edit', title: '関係図', date: '2026-10-03', type: '対人', diagram: dg });
    assert.ok(di.ok, di.err); assert.deepEqual(di.v.ids, ['40000011', '40000012']); assert.equal(di.v.roles['40000012'], 'harm');
    let got = call('apiBoot', 4).v.incidents.find(x => x.id === di.v.id);
    // 学年を開いた時は要約だけ（関係図・報告書の本文は送らない）。本文は事案を開いた時に1件だけ読む
    assert.equal(got.lite, 1); assert.equal(got.diagram, undefined); assert.equal(got.report, undefined);
    assert.deepEqual(got.sum.nodes, ['40000011', '40000012'], '要約に関係図の児童'); assert.equal(got.sum.level, '');
    const one = id => { const r = call('apiIncident', id); assert.ok(r.ok, r.err); return r.v; };
    got = one(di.v.id);
    assert.equal(got.lite, undefined); assert.equal(got.roles['40000011'], 'victim'); assert.equal(got.diagram.edges.length, 1);
    assert.equal(call('apiIncident', 9999).ok, false, '無い事案は断る');
    assert.equal(call('apiAddIncident', { url: 'https://docs.google.com/document/d/DG2/edit', date: '2026-10-05', dateEnd: '2026-10-01', diagram: dg }).ok, false, '終わりが始まりより前は不可');
    // 事案管理：文書のURLは任意。報告書の記録（発覚・経緯・指導）は行ごとに残る。行の長さに上限は無く、行数と記録全体の長さに上限がある
    const rp = { light: false, found: '本人からの訴え', modes: [true, false, false, false, false, false, false, false, false, true], other: '靴', s1: { hk: [{ d: '2026-10-03', p: '朝休み', t: '訴え' }], kk: [{ d: 'x', p: '昼休み', t: 'k'.repeat(3000) }], sd: [] }, s2: { sd: [], vi: [], ha: [], kikan: '' } };
    const ri = call('apiAddIncident', { url: '', title: '', date: '2026-10-03', type: 'いじめ', diagram: dg, report: rp });
    assert.ok(ri.ok, ri.err);
    const sum = call('apiBoot', 4).v.incidents.find(x => x.id === ri.v.id).sum;
    assert.deepEqual([sum.status, sum.reported, sum.level], ['open', '', 'f1'], '要約：対応の状況・報告・いじめの段階');
    { // いじめの解消の確認：止んだ日と次に確かめる日が、本文と一覧の要約の両方に残る
      const w = call('apiAddIncident', { url: '', title: '', date: '2026-10-03', type: 'いじめ', diagram: dg, report: { ...rp, s1: {}, status: 'watch', stopped: '2026-10-05', again: '2027-02-05' } }); assert.ok(w.ok, w.err);
      const s1 = call('apiBoot', 4).v.incidents.find(x => x.id === w.v.id).sum; assert.deepEqual([s1.status, s1.stopped, s1.again], ['watch', '2026-10-05', '2027-02-05']);
      assert.equal(one(w.v.id).report.stopped, '2026-10-05'); assert.ok(call('apiTrashIncident', w.v.id).ok && call('apiEmptyTrash', [w.v.id]).ok);
    }
    got = one(ri.v.id);
    assert.equal(got.url, ''); assert.equal(got.report.found, '本人からの訴え'); assert.equal(got.report.s1.hk[0].p, '朝休み');
    assert.equal(got.report.s1.kk[0].d, '', '日付でない値は空にする'); assert.equal(got.report.s1.kk[0].t.length, 3000, '1行の文字数で切らない');
    assert.equal(call('apiAddIncident', { date: '2026-10-03', type: 'いじめ', diagram: dg, report: { s1: { kk: [{ t: 'a'.repeat(46000) }] } } }).ok, false, '記録全体が長すぎる時は断る（セルの上限）');
    assert.equal(call('apiAddIncident', { date: '2026-10-03', type: 'いじめ', diagram: dg, report: { s1: { hk: Array.from({ length: 81 }, () => ({ t: 'a' })) } } }).ok, false, '1つの欄は80行まで');
    // 「？」（誰か分からない児童）は関係図にだけ残り、関係する児童・役割には入らない
    const uk = call('apiAddIncident', { date: '2026-10-04', type: 'いじめ', diagram: { nodes: [{ id: '?1', x: 10, y: 10 }, { id: '40000011', x: 200, y: 10 }], edges: [{ f: 'k:?1', t: 'k:40000011' }] } });
    assert.ok(uk.ok, uk.err); assert.deepEqual(uk.v.ids, ['40000011']); assert.equal(uk.v.roles['40000011'], 'victim'); assert.equal(uk.v.roles['?1'], undefined);
    assert.equal(one(uk.v.id).diagram.nodes.length, 2);
    assert.deepEqual(call('apiBoot', 4).v.incidents.find(x => x.id === uk.v.id).sum.nodes, ['?1', '40000011'], '「？」も要約の関係図の児童に入る');
    assert.equal(call('apiAddIncident', { date: '2026-10-04', type: 'いじめ', diagram: { nodes: [{ id: '?1', x: 10, y: 10 }], edges: [] } }).ok, false, '「？」だけでは登録できない');
    // 全校の名簿：ほかの学年の児童を関係図に足すため。配慮項目の程度も付く
    const sk = call('apiSchoolKids'); assert.ok(sk.ok, sk.err); assert.equal(sk.v.length, 8); assert.equal(typeof sk.v[0].a, 'object'); assert.equal(sk.v[0].grade, 4);
    // 書きかけ：教員ごと・学年ごとに残り、null で消える
    assert.ok(call('apiSaveDraft', 4, { mode: 'form', form: { type: 'いじめ' } }).ok);
    assert.equal(call('apiLoadDraft', 4).v.draft.form.type, 'いじめ');
    assert.equal(call('apiLoadDraft', 3).v, null, '別の学年には出ない');
    assert.ok(call('apiSaveDraft', 4, null).ok); assert.equal(call('apiLoadDraft', 4).v, null);
    const ex = call('apiExportReport', 'f1', { B4: '高木北小' });
    assert.equal(ex.ok, false); assert.match(ex.err, /様式のファイルが設定されていません/);
    assert.equal(call('apiExportReport', 'zz', {}).ok, false);
    const up = call('apiUpdateIncident', di.v.id, { url: got.url, title: got.title, date: got.date, dateEnd: '2026-10-20', detail: '=経緯 '.repeat(300), type: got.type, diagram: { nodes: dg.nodes.concat([{ id: '40000013', x: 200, y: 10 }]), edges: [{ f: 'k:40000011', t: 'k:40000012' }, { f: 'k:40000012', t: 'k:40000011' }] } });
    assert.ok(up.ok, up.err);
    got = one(di.v.id);
    assert.deepEqual(got.ids.slice().sort(), ['40000011', '40000012', '40000013']);
    assert.equal(got.roles['40000011'], 'mutual'); assert.equal(got.roles['40000013'], 'related');
    assert.equal(got.dateEnd, '2026-10-20', '期間の終わり'); assert.ok(got.detail.length > 1000 && got.detail.charAt(0) === "'", '詳細は長くても切らず、式にしない');
    assert.equal(call('apiUpdateIncident', 999, { url: got.url, diagram: dg }).ok, false);
    assert.ok(got.rev, '事案に版が付く');
    assert.equal(call('apiUpdateIncident', got.id, { url: got.url, date: got.date, type: got.type, diagram: got.diagram }, '2000-01-01T00:00:00.000Z').v.conflict, true, 'ほかの先生が先に直していたら上書きしない');
    const up2 = call('apiUpdateIncident', got.id, { url: got.url, date: got.date, dateEnd: got.dateEnd, detail: got.detail, type: got.type, diagram: got.diagram }, got.rev);
    assert.ok(up2.ok && !up2.v.conflict && up2.v.rev, '読んだ版のままなら直せる');
    { // 事案の本文（関係図・報告書）は、学年を開く時に読まない
      const sh = ctx.db_().getSheetByName('incidents'), h = sh.data[0], cols = [], orig = sh.getRange.bind(sh);
      sh.getRange = (r, c, nr = 1, nc = 1) => { if (nr > 1) for (let j = c; j < c + nc; j++) cols.push(h[j - 1]); return orig(r, c, nr, nc); };
      ctx.forget_(); ctx.readNow_('incidents'); sh.getRange = orig;
      assert.ok(cols.includes('title') && cols.includes('meta'), '本文でない列は読む');
      assert.ok(!cols.includes('report') && !cols.includes('diagram'), '本文の列は読まない：' + cols.join(','));
      assert.ok(ctx.readNow_('incidents', true).rows.some(r => r.report), 'full なら本文も読む');
    }
    { // 要約が無い・古い事案（以前の版の画面で書いた・直した）は、学年を開いた時に本文から作り直して書く
      const sh = ctx.db_().getSheetByName('incidents'), mc = sh.data[0].indexOf('meta'), row = sh.data.find(r => r[0] === ri.v.id);
      row[mc] = ''; sh.data.find(r => r[0] === di.v.id)[mc] = '{"rev":"old","status":"closed"}'; ctx.dirty_('incidents');
      const bi = call('apiBoot', 4).v.incidents;
      assert.equal(bi.find(x => x.id === ri.v.id).sum.level, 'f1'); assert.equal(bi.find(x => x.id === di.v.id).sum.status, '', '版の合わない要約は使わない');
      assert.match(String(row[mc]), /"level":"f1"/, '作った要約を書いておく');
    }
    { // 対応の状況・報告を直すと、要約も変わる
      const x = one(ri.v.id), r2 = call('apiUpdateIncident', x.id, { url: x.url, date: x.date, type: x.type, diagram: x.diagram, report: Object.assign({}, x.report, { status: 'watch', reported: '2026-10-05', level: 'f2' }) }, x.rev);
      assert.ok(r2.ok, r2.err);
      const s2 = call('apiBoot', 4).v.incidents.find(y => y.id === ri.v.id).sum;
      assert.deepEqual([s2.status, s2.reported, s2.level], ['watch', '2026-10-05', 'f2']);
    }
    { // 記録の本文で探す：言葉ごとに、本文に含まれていた事案を返す（題名・児童名は画面で探す）
      const hs = call('apiSearchIncidents', '訴え　該当なしの言葉 k').v.hits;
      assert.deepEqual(hs[ri.v.id], [0, 2]); assert.equal(hs[di.v.id], undefined);
      assert.deepEqual(call('apiSearchIncidents', ' ').v.hits, {});
    }
    { // 1件を読む時、行がずれていたら（読んだ後に別の行が消された）表から探し直す
      ctx.forget_(); const t = ctx.read_('incidents'), r0 = t.rows.find(r => +r.inc_id === ri.v.id);
      assert.equal(+ctx.rowFull_(t, Object.assign({}, r0, { _r: r0._r === 2 ? 3 : 2 })).inc_id, ri.v.id);
    }

    // 特別支援学級の印：有無だけ
    assert.ok(call('apiSetAttr', FY, 4, '40000012', 'sp', 1).ok);
    assert.equal(call('apiSetAttr', FY, 4, '40000012', 'sp', 2).ok, false);
    // 新年度の転入生：IDが無ければ仮のID。名簿のIDと重なれば断る
    const tr = call('apiAddTransfer', 4, { name: '転入 太郎', kana: 'てんにゅう たろう', male: true });
    assert.ok(tr.ok, tr.err); assert.match(tr.v.id, /^T\d{7}$/);
    assert.equal(call('apiAddTransfer', 4, { name: 'x', id: '40000011' }).ok, false);
    assert.equal(call('apiAddTransfer', 4, { name: '' }).ok, false);
    const tr2 = call('apiAddTransfer', 4, { name: '=消す 花子', kana: 'けす はなこ', male: false, id: '49999999' });
    assert.ok(tr2.ok);
    assert.ok(call('apiRemoveTransfer', 4, '49999999').ok);
    assert.deepEqual(call('apiBoot', 4).v.transfers.map(t => t.id), [tr.v.id]);

    // 決定：来年度の名簿（五十音順の番号）と値の写し。今年度は凍結、来年度は直せる
    const assign = {}; rows.forEach((r, i) => { assign[r[0]] = i % 2; });
    assert.equal(call('apiDecide', 4, { name: 'x', assign }).ok, false, '転入生の組が無ければ決定しない');
    assign[tr.v.id] = 1;
    ctx.append_('roster_' + (FY + 1), ctx.ROSTER_HEAD, [{ id8: '40000011', name: '途中で止まった行', kana: '', sex: '男', grade: 5, 'class': 1, no: 1 }]); // 前の決定が途中で止まった
    assert.ok(call('apiSavePairs', 4, [{ t: 'far', a: '40000011', b: '40000012' }, { t: 'near', a: '40000011', b: '40000013', lv: 1 }]).ok);
    const d = call('apiDecide', 4, { name: '案A（標準）', assign });
    assert.ok(d.ok, d.err);
    { const cr = db().getSheetByName('pairs_carry').data.filter(r => +r[0] === FY); assert.deepEqual(cr.map(r => r[1]), ['far'], '決定で持ち越すのは離す・つけるだけ（つけたい は持ち越さない）'); }
    assert.equal(call('apiAddTransfer', 4, { name: 'y' }).ok, false, '決定後は足せない');
    assert.equal(call('apiDecide', 4, { name: 'x', assign }).ok, false);
    b = call('apiBoot', 4).v;
    const next = b.years.find(y => y.fy === FY + 1);
    assert.equal(next.grade, 5); assert.equal(next.rows.length, 9, '転入生も入る');
    assert.equal(b.kids[tr.v.id].name, '転入 太郎');
    assert.equal(next.rows.find(r => r.id === '40000012').a.sp, 1, '特別支援学級の印が写る');
    assert.equal(next.rows.find(r => r.id === '40000011').a.k3, 2, '値が写る');
    assert.deepEqual(next.rows.filter(r => r.cls === 0).map(r => r.no).sort(), [1, 2, 3, 4]);
    assert.deepEqual(next.rows.filter(r => r.cls === 1).map(r => r.no).sort(), [1, 2, 3, 4, 5]);
    assert.ok(b.decision);
    const frozen = call('apiSetAttr', FY, 4, '40000011', 'k3', 1);
    assert.equal(frozen.ok, false); assert.match(frozen.err, /凍結|直せません/);
    assert.ok(call('apiSetAttr', FY + 1, 5, '40000011', 'k3', 1).ok);
    assert.equal(call('apiListGrades').v.find(x => x.grade === 4).decided, true);

    // 組の番号：決定の直後は仮（A組＝1組）。決めると来年度の名簿の組が付け替わり、出席番号は変わらない
    assert.deepEqual(b.decision.names, [1, 2]); assert.equal(b.decision.named, false);
    const before = Object.fromEntries(next.rows.map(r => [r.id, [r.cls, r.no]]));
    assert.equal(call('apiSetClassNames', 4, [1, 1]).ok, false, '番号の重複は不可');
    assert.ok(call('apiSetClassNames', 4, [2, 1]).ok);
    b = call('apiBoot', 4).v;
    assert.deepEqual(b.decision.names, [2, 1]); assert.equal(b.decision.named, true);
    b.years.find(y => y.fy === FY + 1).rows.forEach(r => { assert.equal(r.cls, 1 - before[r.id][0]); assert.equal(r.no, before[r.id][1]); });
    assert.ok(call('apiSetClassNames', 4, [1, 2]).ok, '直せる');
    call('apiBoot', 4).v.years.find(y => y.fy === FY + 1).rows.forEach(r => assert.equal(r.cls, before[r.id][0]));

    // 取り消し：来年度の行が消え、今年度がまた直せる
    assert.ok(call('apiUndoDecide', 4).ok);
    b = call('apiBoot', 4).v;
    assert.equal(b.years.find(y => y.fy === FY + 1), undefined);
    assert.equal(b.decision, null);
    assert.ok(call('apiSetAttr', FY, 4, '40000011', 'k3', 2).ok);
    assert.equal(db().getSheetByName('roster_' + (FY + 1)).getLastRow(), 1, '見出しだけ残る');

    // 名簿の取り込み：同じIDは上書き（値は残す）、新しいIDは足す、貼った中にいない児童は知らせる（消さない）
    const imp = call('apiImportRoster', FY, 4, [
      { id: '40000011', name: '児童11改', kana: 'じどう11', male: true, cls: 0, no: 1 },
      { id: '40000099', name: '転入生', kana: 'てんにゅう', male: false, cls: 0, no: 5 }
    ]);
    assert.ok(imp.ok, imp.err);
    assert.equal(imp.v.added, 1); assert.equal(imp.v.updated, 1);
    assert.equal(imp.v.missing.length, 3, '1組の残り3人');
    b = call('apiBoot', 4).v;
    assert.equal(b.kids['40000011'].name, '児童11改');
    assert.equal(b.years[0].rows.find(r => r.id === '40000011').a.k3, 2, '配慮項目の値は残る');
    assert.equal(b.years[0].rows.length, 9);
    assert.equal(call('apiImportRoster', FY - 1, 4, [{ id: '40000011', name: 'x', cls: 0, no: 1 }]).ok, false, '過去の年度は入れられない');

    // つける・離す：学年ごとに置き換え。読み込みで返る
    assert.ok(call('apiSavePairs', 4, [{ t: 'far', a: '40000011', b: '40000012', memo: '' }, { t: 'fix', a: '40000013', k: 1, memo: '1階' }]).ok);
    b = call('apiBoot', 4).v;
    assert.deepEqual(b.pairs.map(p => [p.t, p.a, p.b ?? p.k]), [['far', '40000011', '40000012'], ['fix', '40000013', 1]]);
    assert.ok(call('apiSavePairs', 4, [{ t: 'near', a: '40000021', b: '40000022', memo: '' }]).ok);
    assert.equal(call('apiSavePairs', 4, [], 0).v.conflict, true, 'つける・離すも、読んだ版より新しければ上書きしない');
    assert.equal(call('apiBoot', 4).v.pairs.length, 1, '置き換わる');
    // 経緯・定型の理由・添えた事案・何年生からを持つ（何年生からが無ければ今の学年）
    assert.ok(call('apiSavePairs', 4, [{ t: 'far', a: '40000011', b: '40000012', memo: '=前から', tags: ['家庭希望', '担任判断'], incs: [3, 5], since: 2 }, { t: 'near', a: '40000021', b: '40000022', memo: '' }]).ok);
    const ps = call('apiBoot', 4).v.pairs;
    assert.deepEqual([ps[0].memo, ps[0].tags, ps[0].incs, ps[0].since], ["'=前から", ['家庭希望', '担任判断'], [3, 5], 2]);
    assert.equal(ps[1].since, 4);
    // 離したい・つけたい（lv 1）を持つ。0より大きい値は1にそろえる。組に固定は持たない
    assert.ok(call('apiSavePairs', 4, [{ t: 'far', a: '40000011', b: '40000012', lv: 1 }, { t: 'near', a: '40000021', b: '40000022', lv: 2 }, { t: 'far', a: '40000011', b: '40000021', lv: 9 }, { t: 'fix', a: '40000013', k: 1, lv: 1 }]).ok);
    assert.deepEqual(call('apiBoot', 4).v.pairs.map(p => p.lv), [1, 1, 1, undefined]);
    assert.ok(call('apiSavePairs', 4, [{ t: 'near', a: '40000021', b: '40000022', memo: '' }]).ok);

    // 6年は決定しない
    assert.equal(call('apiDecide', 6, { name: 'x', assign: {} }).ok, false);

    // 設定：保存の検査、担任の学年・学級
    assert.equal(call('apiSaveSettings', { attrs: { k1: { label: '', s: '' } }, types: ['対人'] }).ok, false, '名前が空は不可');
    const st = call('apiSaveSettings', { attrs: { k1: { label: '学習の支援', s: '援', w: 3 } }, types: ['対人', ' ', 'けが'], teachers: [{ email: 'Tanaka@edu.nishi.or.jp', grade: 4, cls: 2 }], keepYears: 9 });
    assert.ok(st.ok, st.err);
    assert.deepEqual(st.v.types, ['対人', 'けが']); assert.equal(st.v.keepYears, 6); assert.equal(st.v.attrs.k1.s, '援');
    const xs = call('apiSaveSettings', { attrs: { k1: { label: '学<img src=x onerror=alert(1)>習', s: '援', w: 3 } }, types: ['対人"><b>'] });
    assert.ok(xs.ok, xs.err); assert.ok(!/[<>"]/.test(xs.v.attrs.k1.label + xs.v.types[0]), '設定の文字から HTML の記号を落とす');
    call('apiSaveSettings', { attrs: { k1: { label: '学習の支援', s: '援', w: 3 } }, types: ['対人', 'けが'], teachers: [{ email: 'Tanaka@edu.nishi.or.jp', grade: 4, cls: 2 }], keepYears: 6 });
    // 事案の種別「いざこざ」：この版で保存した一覧はそのまま。足す前に保存した一覧（typesV なし）には先頭に足す
    assert.deepEqual(call('apiSettings').v.settings.types, ['対人', 'けが'], '保存し直した一覧には足さない');
    { const old = ctx.getSetting_('app', {}); delete old.typesV; ctx.setSetting_('app', old);
      assert.deepEqual(call('apiSettings').v.settings.types, ['いざこざ', '対人', 'けが'], '足す前に保存した一覧には、いざこざを先頭に足す');
      old.typesV = 2; ctx.setSetting_('app', old); }
    const me = call('apiSettings').v.me;
    // 先生ごとのメニューの表示：既定は空（全部出す）。保存すると次から返る。ほかの先生には効かない
    assert.deepEqual(me.view, {});
    assert.deepEqual(call('apiSaveMyView', { recent: false, junk: 1 }).v, { rost: true, inc: true, split: true, recent: false, others: true });
    assert.equal(call('apiSettings').v.me.view.recent, false);
    // 名簿の列の幅：名前と幅（24〜600px）を確かめて残す。幅を送らない保存では前の幅を残し、空を送ると消す
    assert.deepEqual(call('apiSaveMyView', { recent: false, cw: { memo: 400.4, pr: 10, 'X<': 80, ji: 50 } }).v.cw, { memo: 400, ji: 50 });
    assert.deepEqual(call('apiSaveMyView', { recent: true }).v.cw, { memo: 400, ji: 50 }, '幅を送らない保存で幅を消さない');
    assert.deepEqual(call('apiSettings').v.me.view.cw, { memo: 400, ji: 50 });
    assert.equal(call('apiSaveMyView', { recent: false, cw: {} }).v.cw, undefined, '空を送ると元の幅に戻る');
    assert.deepEqual([me.grade, me.cls], [4, 1], 'メールの大文字小文字を無視して担任を見つける');
    const hs = call('apiSaveSettings', { attrs: { k3: { label: '問題行動', s: '問', w: 3, help: ['トラブル', '  ', '深刻'] }, k5: { label: 'アレルギー', s: 'ア', w: 1, help: ['食物', '要配慮', 'これは捨てる'] } }, types: ['対人'] });
    assert.ok(hs.ok, hs.err);
    assert.deepEqual(hs.v.attrs.k3.help, ['トラブル', '多い。', '深刻'], '空の欄は既定の文に戻る');
    assert.equal(hs.v.attrs.k5.help.length, 2, '有無だけの項目は2つまで');
    call('apiSaveSettings', Object.assign(call('apiSettings').v.settings, { keepYears: 0 }));

    // 利用者と管理者：ドメインは市内共通なので、一覧に無い教員は通さない。所有者は一覧に無くても管理者
    env.user = 'other@edu.nishi.or.jp';
    assert.equal(call('apiListGrades').ok, false, '一覧に無い教員（他校）は拒否');
    assert.equal(call('apiBoot', 4).ok, false);
    assert.ok(ctx.doGet().h.includes('利用者に登録されていません'));
    env.user = 'tanaka@edu.nishi.or.jp';
    assert.equal(call('apiSaveSettings', Object.assign(call('apiSettings').v.settings, { teachers: [{ email: 'taro@kyoiku.edu.nishi.or.jp' }] })).ok, false, '児童のメールは一覧に入れられない');
    assert.ok(call('apiSaveSettings', Object.assign(call('apiSettings').v.settings, { teachers: [{ email: 'Sato@edu.nishi.or.jp', grade: 4, cls: 1 }, { email: 'kyoto@edu.nishi.or.jp', admin: true }] })).ok);
    assert.equal(call('apiSettings').v.me.admin, true, '所有者は一覧に無くても管理者');
    env.user = 'sato@edu.nishi.or.jp';
    assert.equal(call('apiListGrades').ok, true, '一覧の教員は通る');
    assert.equal(call('apiSettings').v.me.admin, false);
    const sx = call('apiSaveSettings', call('apiSettings').v.settings);
    assert.equal(sx.ok, false, '管理者でない教員は設定を保存できない'); assert.ok(sx.err.includes('管理者'));
    assert.equal(call('apiLeaveCandidates').ok, false); assert.equal(call('apiPurge', ['60000001']).ok, false, '管理者でない教員は記録を消せない');
    for (const [fn, ...a] of [['apiDecide', 4, { name: 'x', assign: {} }], ['apiUndoDecide', 4], ['apiSetClassNames', 4, [1, 2]], ['apiClearSuggestions'], ['apiPruneLog'], ['apiRemoveKids', FY, 4, ['40000011'], 'mistake']]) {
      const r = call(fn, ...a); assert.equal(r.ok, false, fn + ' は管理者だけ'); assert.ok(r.err.includes('管理者'), fn);
    }
    env.user = 'kyoto@edu.nishi.or.jp';
    assert.equal(call('apiSettings').v.me.admin, true, '印を付けた人は管理者');
    assert.ok(call('apiSaveSettings', call('apiSettings').v.settings).ok);
    env.owner = 'someone@edu.nishi.or.jp'; env.user = 'tanaka@edu.nishi.or.jp';
    assert.equal(call('apiListGrades').ok, false, '所有者でなく一覧にも無ければ拒否');
    env.owner = 'tanaka@edu.nishi.or.jp';

    // 取り込む前の差分：名前の半分以上が変わる・ほかの学年の児童がいる時は risky
    const fake = [1, 2, 3, 4].map(n => ({ id: String(40000010 + n), name: '別人' + n, kana: '', male: true, cls: 0, no: n }));
    const dr = call('apiImportRoster', FY, 4, fake, { dry: true });
    assert.ok(dr.ok, dr.err); assert.equal(dr.v.renamed.length, 4); assert.equal(dr.v.risky, true, '名前が全部変わるのは別の表の疑い');
    const dr2 = call('apiImportRoster', FY, 5, [{ id: '40000011', name: '児童11', kana: '', male: true, cls: 0, no: 1 }], { dry: true });
    assert.equal(dr2.v.other.length, 1); assert.equal(dr2.v.risky, true, 'ほかの学年の児童がいる');
    const cur = db().getSheetByName('roster_' + FY).data.find(r => r[0] === '40000012');
    const dr3 = call('apiImportRoster', FY, 4, [{ id: '40000012', name: ' ' + String(cur[1]).replace(/(.)/, '$1　'), kana: '', male: true, cls: 0, no: 2 }, { id: '40009999', name: '新入', kana: '', male: false, cls: 0, no: 9 }], { dry: true });
    assert.deepEqual([dr3.v.added, dr3.v.renamed.length, dr3.v.risky], [1, 0, false], '空白の違いは名前の変更にしない');
    const nRows = db().getSheetByName('roster_' + FY).data.length;
    call('apiImportRoster', FY, 4, fake, { dry: true });
    assert.equal(db().getSheetByName('roster_' + FY).data.length, nRows, '差分の確認では書かない');
    // 控え：取り込みの前に取る。6個を超えたら古いものから捨てる
    const bk0 = drive.live().length;
    call('apiImportRoster', FY, 4, [{ id: '40000011', name: '児童11', kana: 'じどう11', male: true, cls: 0, no: 1 }]);
    assert.equal(drive.live().length, bk0 + 1, "取り込みの前に控え");
    for (let i = 0; i < 8; i++) ctx.weeklyBackup();
    assert.equal(drive.live().length, 6, '控えは6個まで');
    assert.ok(drive.triggers.includes('weeklyBackup'), 'setup が毎週の控えのきっかけを作る');
    // 共有の警告：データのスプレッドシートを共有すると管理者に知らせる。管理者でなければ空
    assert.equal(call('apiAdminStatus').v.warnings.length, 0);
    drive.share(props.CLASS_SPLIT_DB_ID, { editors: ['sato@edu.nishi.or.jp'] });
    const ws = call('apiAdminStatus').v.warnings;
    assert.ok(ws.some(w => w.kind === 'share' && w.text.includes('sato@')), '共有の相手を出す');
    env.user = 'sato@edu.nishi.or.jp'; assert.equal(call('apiAdminStatus').v.warnings.length, 0, '管理者でない人には出さない');
    assert.equal(call('apiReadLog').ok, false, '記録は管理者だけ');
    call('apiBoot', 4); env.user = 'tanaka@edu.nishi.or.jp';
    drive.share(props.CLASS_SPLIT_DB_ID, { editors: [], sharing: 'ANYONE_WITH_LINK' });
    assert.ok(call('apiAdminStatus').v.warnings[0].text.includes('リンクを知る全員'));
    drive.share(props.CLASS_SPLIT_DB_ID, { sharing: 'PRIVATE' });
    // 読み出しの記録：開いた学年を残す（同じ人の同じ読み出しは10分に1回）
    const lg = call('apiReadLog').v;
    assert.ok(lg.some(r => r.by === 'sato@edu.nishi.or.jp' && r.action === 'boot' && r.n === '4'), '読み出しが記録に残る');
    const nb = lg.length; call('apiBoot', 4); call('apiBoot', 4);
    assert.ok(call('apiReadLog').v.length <= nb + 1, '開き直しで行が増え続けない');

    // 端末の登録（仮実装）：登録が無い間は制限なし。受付を開くと、開いた端末と、10分の間にアクセスした校務の端末を登録する
    const PC = (t, os = 'Windows', extra = {}) => ({ __dev: { t, os, mobile: false, touch: 10, screen: '1280×720', ...extra } });
    const dcall = (fn, dev, ...a) => JSON.parse(ctx[fn](...a, dev));
    assert.equal(dcall('apiListGrades', PC('')).ok, true, '登録が無い間はどの端末でも開ける');
    assert.equal(dcall('apiOpenDeviceWindow', PC('', 'iOS', { mobile: true })).ok, false, '携帯電話からは受付を開けない');
    const op = dcall('apiOpenDeviceWindow', PC(''));
    assert.ok(op.ok && op.dev, '受付を開いた端末は登録され、合い言葉を受け取る');
    const adminTok = op.dev;
    env.user = 'sato@edu.nishi.or.jp';
    const ph = dcall('apiListGrades', PC('', 'iOS', { mobile: true }));
    assert.equal(ph.device, true, '受付の間でも携帯電話は登録しない'); assert.ok(ph.err.includes('登録できない'));
    assert.equal(dcall('apiListGrades', PC('', 'Linux')).device, true, 'PC版の表示の Android（Linux）も弾く');
    const r2 = dcall('apiListGrades', PC('', 'ChromeOS'));
    assert.ok(r2.ok && r2.dev, '受付の間にアクセスした校務の端末は登録される');
    const satoTok = r2.dev;
    env.user = 'tanaka@edu.nishi.or.jp';
    assert.ok(dcall('apiCloseDeviceWindow', PC(adminTok)).ok);
    env.user = 'sato@edu.nishi.or.jp';
    assert.equal(dcall('apiListGrades', PC('')).device, true, '受付を閉じた後、未登録の端末は開けない');
    assert.equal(dcall('apiListGrades', PC('', 'Windows')).device, true);
    assert.equal(call('apiListGrades').device, true, '端末の情報が無い呼び出しも断る');
    assert.equal(dcall('apiListGrades', PC(satoTok, 'ChromeOS')).ok, true, '登録した端末は開ける');
    assert.equal(dcall('apiListGrades', PC(satoTok, 'iOS', { mobile: true })).device, true, '合い言葉を写しても、種類が違えば断る');
    env.user = 'tanaka@edu.nishi.or.jp';
    const dl = dcall('apiDevices', PC(adminTok)).v;
    assert.equal(dl.list.length, 2); assert.ok(dl.mine);
    assert.ok(!JSON.stringify(dl).includes(satoTok), '合い言葉そのものはサーバーに残さない・返さない');
    const satoId = dl.list.find(x => x.by === 'sato@edu.nishi.or.jp').id;
    assert.ok(dcall('apiRevokeDevice', PC(adminTok), satoId).ok);
    env.user = 'sato@edu.nishi.or.jp';
    assert.equal(dcall('apiListGrades', PC(satoTok, 'ChromeOS')).device, true, '取り消した端末は開けない');
    env.user = 'tanaka@edu.nishi.or.jp';
    // 受付で利用者も登録する：一般の受付では一般、管理者の受付では管理者として一覧に載る。携帯電話では載らない
    env.user = 'newbie@edu.nishi.or.jp';
    assert.equal(dcall('apiListGrades', PC('', 'ChromeOS')).ok, false, '受付の外では一覧に無い教員は開けない');
    env.user = 'tanaka@edu.nishi.or.jp'; assert.ok(dcall('apiOpenDeviceWindow', PC(adminTok), 'user').ok);
    env.user = 'newbie@edu.nishi.or.jp';
    assert.equal(dcall('apiListGrades', PC('', 'iOS', { mobile: true })).ok, false, '携帯電話では利用者にも載らない');
    const nbr = dcall('apiListGrades', PC('', 'ChromeOS'));
    assert.ok(nbr.ok && nbr.dev, '一般の受付で、利用者と端末が一度に登録される');
    assert.equal(dcall('apiSettings', PC(nbr.dev, 'ChromeOS')).v.me.admin, false, '一般ユーザー');
    env.user = 'tanaka@edu.nishi.or.jp'; assert.ok(dcall('apiOpenDeviceWindow', PC(adminTok), 'admin').ok);
    env.user = 'boss@edu.nishi.or.jp';
    const bs = dcall('apiSettings', PC('', 'Windows'));
    assert.ok(bs.ok && bs.dev && bs.v.me.admin, '管理者の受付で、管理者として登録される');
    env.user = 'newbie@edu.nishi.or.jp';
    assert.equal(dcall('apiSettings', PC(nbr.dev, 'ChromeOS')).v.me.admin, true, '管理者の受付の間に開いた既存の一般ユーザーも管理者になる');
    env.user = 'tanaka@edu.nishi.or.jp'; dcall('apiCloseDeviceWindow', PC(adminTok));
    env.user = 'stranger2@edu.nishi.or.jp';
    assert.ok(ctx.doGet().h.includes('利用者に登録されていません'), '受付を閉じた後は、一覧に無い教員に画面も出さない');
    env.user = 'tanaka@edu.nishi.or.jp';
    // エディタ用の関数は、画面から所有者以外が呼んでも断る（google.script.run から誰でも呼べるため）
    env.user = 'sato@edu.nishi.or.jp';
    for (const f of ['resetDevices', 'setup', 'weeklyBackup']) assert.throws(() => ctx[f](), /所有者/, f + ' は所有者以外が呼べない');
    assert.throws(() => ctx.importRoster(FY, [['49999999', 'x', 'x', '男', 4, 1, 1]]), /所有者/);
    env.user = 'tanaka@edu.nishi.or.jp';
    ctx.resetDevices();
    assert.equal(call('apiListGrades').ok, true, 'resetDevices で制限が外れる');

    // 児童IDは8桁に限らない。住所（全文と町名）が名簿に入り、住所の無い表を貼り直しても消えない
    const ad = call('apiImportRoster', FY, 4, [{ id: 'A123', name: '住所 タロウ', kana: 'じゅうしょ たろう', male: true, cls: 0, no: 10, addr: '大阪府西市中央三丁目5-2', area: '中央', birth: '2017/5/6' }]);
    assert.ok(ad.ok, ad.err);
    const kA = call('apiBoot', 4).v.kids.A123;
    assert.ok(kA && kA.addr === '大阪府西市中央三丁目5-2' && kA.area === '中央' && kA.birth === '2017/5/6', '住所・町名・生年月日が名簿に入る（8桁でない児童IDでも）');
    assert.ok(call('apiImportRoster', FY, 4, [{ id: 'A123', name: '住所 タロウ', kana: 'じゅうしょ たろう', male: true, cls: 0, no: 10 }]).ok);
    assert.equal(call('apiBoot', 4).v.kids.A123.addr, '大阪府西市中央三丁目5-2', '住所の無い表を貼り直しても消えない');
    assert.equal(call('apiImportRoster', FY, 4, [{ id: 'A 1', name: 'x', cls: 0, no: 1 }]).ok, false, '空白を含む児童IDは断る');

    // 控えが取れない時（ドライブの権限が無い）も、名簿の取り込みは止めない。管理者のメニューで知らせ、selfTest で直る
    const cf = env.DriveApp.createFolder, gf = env.DriveApp.getFoldersByName, gi = env.DriveApp.getFolderById;
    env.DriveApp.getFoldersByName = () => ({ hasNext: () => false });
    env.DriveApp.getFolderById = () => { throw new Error('見つかりません'); };
    env.DriveApp.createFolder = () => { throw new Error('DriveApp.createFolder を呼び出す権限がありません'); };
    const nbk = call('apiImportRoster', FY, 4, [{ id: '40000011', name: '児童11', kana: 'じどう11', male: true, cls: 0, no: 1 }]);
    assert.ok(nbk.ok && /控えを取れません/.test(nbk.v.backupError), '控えが取れなくても取り込み、理由を返す');
    assert.ok(call('apiAdminStatus').v.warnings.some(w => w.kind === 'backup' && w.text.includes('selfTest')), '管理者のメニューで selfTest を案内する');
    assert.match(ctx.selfTest(), /✕ 控え/, 'selfTest は失敗を示す');
    env.DriveApp.createFolder = cf; env.DriveApp.getFoldersByName = gf; env.DriveApp.getFolderById = gi;
    const stt = ctx.selfTest();
    assert.match(stt, /○ 控え/); assert.match(stt, /○ 毎週の控えのきっかけ/);
    // フォルダは ID で覚える：名前で見つからなくなっても（名前の変更・オーナーの譲渡）、同じフォルダに控えを取る
    const bid = env.PropertiesService.getScriptProperties().getProperty('BACKUP_FOLDER_ID');
    assert.ok(bid, '控えのフォルダの ID を覚える');
    env.DriveApp.getFoldersByName = () => ({ hasNext: () => false });
    env.DriveApp.createFolder = () => { throw new Error('新しいフォルダを作ってはいけない'); };
    assert.match(ctx.selfTest(), /○ 控え/, '名前で探さずに ID のフォルダを使う');
    env.DriveApp.createFolder = cf; env.DriveApp.getFoldersByName = gf;
    // タブのアイコン：ドライブに PNG を作って学校の中だけに共有し、画面にその URL を渡す。2回目は作り直さない
    assert.match(stt, /○ タブのアイコン/);
    const icId = env.PropertiesService.getScriptProperties().getProperty('ICON_ID');
    assert.ok(icId); assert.match(ctx.selfTest(), new RegExp('タブのアイコン（ドライブに置いた画像）：' + icId));
    assert.equal(env.DriveApp.getFileById(icId).sharing[0], 'DOMAIN_WITH_LINK');
    assert.ok(ctx.doGet().icon.includes(icId), 'タブのアイコンの URL');
    env.PropertiesService.getScriptProperties().setProperty('ICON_VER', '古い版');
    ctx.selfTest(); const icId2 = env.PropertiesService.getScriptProperties().getProperty('ICON_ID');
    assert.notEqual(icId2, icId, '画像を替えた版では作り直す'); assert.equal(env.DriveApp.getFileById(icId).trashed, true, '前の画像はゴミ箱へ');
    assert.ok(!call('apiAdminStatus').v.warnings.some(w => w.kind === 'backup'), 'selfTest で控えが取れたら知らせは消える');

    // 兄弟：続柄が分からない兄弟（'?'）は今年度の名簿の同じ学年・組・番号の児童の性別で決め、配慮項目の表に入る
    const sb0 = call('apiImportRoster', FY, 4, [{ id: 'SB1', name: '兄弟 太', kana: '', male: true, cls: 0, no: 60, sib: [{ r: '?', g: 5, cls: 1, no: 1, n: '児童' }, { r: '?', g: 1, cls: 9, no: 9, n: '不明' }] }]);
    assert.ok(sb0.ok, sb0.err);
    const sbA = call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.find(r => r.id === 'SB1').a.sib;
    assert.equal(sbA.length, 2); assert.equal(sbA[0].g, 5); assert.ok(['兄', '姉'].includes(sbA[0].r), '年上は兄か姉'); assert.equal(sbA[1].r, '弟', '名簿にいない年下は弟（画面で直せる）');

    // 兄弟の学年は、結び付いた兄弟の今の名簿から読む（年度が替われば上がる）。組の振り分け（交流級）
    assert.ok(call('apiImportRoster', FY, 4, [{ id: 'SB2', name: '兄弟 次', kana: '', male: true, cls: 0, no: 61, sib: [{ r: '?', g: 3, cls: 1, no: 1, n: '古い名前', id: '40000011' }] }]).ok);
    const sb2 = call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.find(r => r.id === 'SB2').a.sib[0];
    assert.deepEqual([sb2.g, sb2.n, sb2.id], [4, '児童11', '40000011'], '学年と名前は兄弟の児童の名簿から');
    const mv = call('apiSetKidClass', FY, 4, 'SB2', 1);
    assert.ok(mv.ok, mv.err);
    assert.equal(call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.find(r => r.id === 'SB2').cls, 1, '組を移せる（交流級の振り分け）');
    assert.ok(call('apiSetKidClass', FY, 4, 'SB2', -1).ok);
    assert.equal(call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.find(r => r.id === 'SB2').cls, -1, 'クラスなしにできる');
    assert.ok(call('apiSetKidClass', FY, 4, 'SB2', 1).ok);

    // 名前・よみ・組・番号を直す（児童IDは変えない）
    // 一覧表の保存：まとめて直す
    const ukl = call('apiUpdateKids', FY, 4, [{ id: 'SB2', name: '一覧 名前', kana: 'いちらん', cls: 0, no: 71, addr: '一覧町1' }]);
    assert.ok(ukl.ok && ukl.v.n === 1, ukl.err);
    assert.equal(call('apiBoot', 4).v.kids.SB2.name, '一覧 名前');
    assert.equal(call('apiUpdateKids', FY, 4, [{ id: 'SB2', name: '', cls: 0, no: 71 }]).ok, false, '名前が空なら断る');
    const upd = call('apiUpdateKid', FY, 4, 'SB2', { name: '直した 名前', kana: 'なおした なまえ', cls: 0, no: 70 });
    assert.ok(upd.ok, upd.err);
    const upr = call('apiBoot', 4).v; const upk = upr.years.find(y => y.fy === FY).rows.find(r => r.id === 'SB2');
    assert.ok(upk.cls === 0 && upk.no === 70 && upr.kids.SB2.name === '直した 名前' && upr.kids.SB2.kana === 'なおした なまえ', '名前・よみ・組・番号が変わる');
    const ue2 = call('apiUpdateKid', FY, 4, 'SB2', { name: '直した 名前', kana: 'なおした なまえ', male: false, cls: 0, no: 70, birth: '2016/7/8', addr: '見本市中央1-2', area: '中央', sp: true, spn: 'ひまわり' });
    assert.ok(ue2.ok, ue2.err);
    const u2 = call('apiBoot', 4).v, u2r = u2.years.find(y => y.fy === FY).rows.find(r => r.id === 'SB2');
    assert.ok(u2.kids.SB2.male === false && u2.kids.SB2.birth === '2016/7/8' && u2.kids.SB2.addr === '見本市中央1-2' && u2.kids.SB2.area === '中央', '性別・生年月日・住所・町名を直せる');
    assert.ok(u2r.a.sp === 1 && u2r.a.spn === 'ひまわり', '特別支援学級の印と学級名を直せる');
    assert.ok(call('apiUpdateKid', FY, 4, 'SB2', { name: '直した 名前', cls: 0, no: 70 }).ok);
    assert.equal(call('apiBoot', 4).v.kids.SB2.addr, '見本市中央1-2', '送られていない項目は消さない');
    assert.equal(call('apiUpdateKid', FY, 4, 'SB2', { name: '', cls: 0, no: 1 }).ok, false, '名前は空にできない');
    assert.equal(call('apiUpdateKid', FY - 1, 4, 'SB2', { name: 'x', cls: 0, no: 1 }).ok, false, '直せない年度は断る');

    // 仮の番号 T（転入予定）も、本来の児童IDの名簿を貼ると名前で照らして付け替える
    assert.ok(call('apiImportRoster', FY, 4, [{ id: 'T' + FY + '901', name: '転入 予定', kana: 'てんにゅう よてい', male: true, cls: 0, no: 90 }]).ok);
    const tr1 = call('apiImportRoster', FY, 4, [{ id: 'R9001', name: '転入　予定', kana: 'てんにゅう よてい', male: true, cls: 0, no: 90 }]);
    assert.ok(tr1.ok && tr1.v.relinked === 1 && tr1.v.added === 0, 'T の仮の番号も付け替わる（二重にならない）');

    // 名簿から外す：転出は名簿だけ、誤登録は配慮項目も消す。直せない年度は断る。名簿の画面の転入は児童IDなしで仮の番号
    assert.ok(call('apiImportRoster', FY, 4, [{ id: 'ZZ1', name: '誤登録 A', kana: '', male: true, cls: 0, no: 50 }, { id: 'ZZ2', name: '転出 B', kana: '', male: false, cls: 0, no: 51 }]).ok);
    call('apiSetAttr', FY, 4, 'ZZ1', 'k3', 1); call('apiSetAttr', FY, 4, 'ZZ2', 'k3', 1);
    const rmA = call('apiRemoveKids', FY, 4, ['ZZ1'], 'mistake'), rmB = call('apiRemoveKids', FY, 4, ['ZZ2'], 'leave');
    assert.ok(rmA.ok && rmA.v.n === 1 && rmB.ok && rmB.v.n === 1, rmA.err || rmB.err);
    const ros = db().getSheetByName('roster_' + FY).data.map(r => String(r[0])), att = db().getSheetByName('attrs_' + FY).data.map(r => String(r[0]));
    assert.ok(!ros.includes('ZZ1') && !ros.includes('ZZ2'), '名簿から外れる');
    assert.ok(!att.includes('ZZ1') && att.includes('ZZ2'), '誤登録は配慮項目も消え、転出は残る（年度替わりで消す）');
    // 転出児童：転出は一覧に残り、同じ児童IDで戻せる（誤登録は残らない）
    const lf = call('apiLeftKids', FY, 4).v;
    assert.ok(lf.some(x => x.id === 'ZZ2' && x.leftGrade === 4) && !lf.some(x => x.id === 'ZZ1'), '転出した児童だけが転出児童の一覧に残る');
    assert.equal(call('apiLeftKids', FY, 5).v.length, 0, 'ほかの学年には出ない');
    const rs = call('apiRestoreKid', FY, 4, 'ZZ2', 2);
    assert.ok(rs.ok, rs.err);
    const back = call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.find(r => r.id === 'ZZ2');
    assert.ok(back && back.cls === 2 && back.a.k3 === 1, '同じ児童IDで戻り、配慮項目もつながる');
    assert.ok(!call('apiLeftKids', FY, 4).v.some(x => x.id === 'ZZ2'), '戻すと転出児童の一覧から消える');
    assert.equal(call('apiRestoreKid', FY, 4, 'ZZ2', 2).ok, false, '一覧にいない児童は戻せない');
    assert.equal(call('apiRemoveKids', FY - 1, 4, ['40000011'], 'leave').ok, false, '直せない年度は断る');
    const tin = call('apiImportRoster', FY, 4, [{ id: '', name: '転入 C', kana: 'てんにゅう', male: true, cls: 1, no: 9 }], { temp: true });
    assert.ok(tin.ok, tin.err);
    assert.ok(call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.some(r => /^N\d{7}$/.test(r.id) && r.cls === 1), '転入は児童IDなしで仮の番号');

    // 児童IDの先頭の0を落とさない（スプレッドシートは数字だけの文字を数値にする。列を書式なしテキストにしてから書く）
    assert.ok(call('apiImportRoster', FY, 4, [{ id: '0012345', name: '先頭 ゼロ', kana: '', male: true, cls: 0, no: 80 }]).ok);
    assert.ok(call('apiBoot', 4).v.kids['0012345'], '0で始まる児童IDのまま読める');
    const z2 = call('apiImportRoster', FY, 4, [{ id: '0012345', name: '先頭 ゼロ', kana: '', male: true, cls: 0, no: 80 }], { dry: true });
    assert.equal(z2.v.added, 0, '貼り直しても二重に足さない');
    call('apiSetAttr', FY, 4, '0012345', 'k3', 1);
    assert.equal(call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.find(r => r.id === '0012345').a.k3, 1, '配慮項目も0で始まる児童IDでつながる');

    // 事案のゴミ箱：移すと一覧から消え、戻すと戻る。完全に消すのは管理者だけ。アプリの名前（既定 SSS）
    const incT = call('apiAddIncident', { url: '', title: 'ゴミ箱の試し', date: '2026-05-02', type: '対人', ids: ['40000011'] }).v.id;
    // 写真・リンク：写真は所有者のドライブに置いて事案にはIDだけ。見る時はIDで読む。リンクは http(s) だけ
    const php = call('apiAddPhoto', incT, Buffer.from('JPEGDATA').toString('base64'), 'image/jpeg'); assert.ok(php.ok, php.err);
    const pfid = php.v.photos[0]; assert.ok(pfid);
    assert.equal(call('apiPhoto', pfid).v.data, 'data:image/jpeg;base64,' + Buffer.from('JPEGDATA').toString('base64'));
    assert.equal(call('apiPhoto', 'ほかのファイル').ok, false, '事案に付いていないファイルは読まない');
    assert.equal(call('apiAddPhoto', incT, 'AAAA', 'application/pdf').ok, false, '写真でないものは断る');
    assert.deepEqual([...call('apiBoot', 4).v.incidents.find(x => x.id === incT).photos], [pfid]);
    const lk = call('apiUpdateIncident', incT, { url: '', title: 'ゴミ箱の試し', date: '2026-05-02', type: '対人', ids: ['40000011'], links: ['https://drive.google.com/file/d/xyz', 'javascript:alert(1)'] });
    assert.ok(lk.ok, lk.err); assert.deepEqual([...call('apiBoot', 4).v.incidents.find(x => x.id === incT).links], ['https://drive.google.com/file/d/xyz'], 'リンクは http(s) だけ残す');
    const php2 = call('apiAddPhoto', incT, 'QUJD', 'image/jpeg').v.photos[1];
    assert.deepEqual([...call('apiRemovePhoto', incT, php2).v.photos], [pfid], '写真を外せる');
    assert.ok(call('apiTrashIncident', incT).ok);
    assert.ok(!call('apiBoot', 4).v.incidents.some(x => x.id === incT) && call('apiTrashList').v.some(x => x.id === incT && x.title === 'ゴミ箱の試し'), 'ゴミ箱へ移すと一覧から消え、ゴミ箱に出る');
    assert.ok(call('apiRestoreIncident', incT).ok && call('apiBoot', 4).v.incidents.some(x => x.id === incT), '戻すと一覧に戻る');
    call('apiTrashIncident', incT);
    env.user = 'sato@edu.nishi.or.jp'; const et = call('apiEmptyTrash', [incT]); env.user = 'tanaka@edu.nishi.or.jp';
    assert.equal(et.ok, false, '完全に消すのは管理者だけ');
    assert.ok(call('apiEmptyTrash', [incT]).v.n === 1 && !call('apiTrashList').v.length, '管理者は完全に消せる');
    assert.equal(env.DriveApp.getFileById(pfid).trashed, true, '事案を完全に消すと写真もゴミ箱へ');
    assert.equal(call('apiSettings').v.settings.appName, 'CSS', 'アプリの名前の既定は CSS');
    assert.ok(call('apiSaveSettings', Object.assign(call('apiSettings').v.settings, { appName: 'SSS' })).ok);
    assert.equal(call('apiSettings').v.settings.appName, 'CSS', '前の既定の SSS のままなら CSS にする');

    // 目安箱：名簿の名前・番号があれば送らずに語を返す。送った人は残さない。読めるのは管理者だけ
    const sb = call('apiSuggest', '児童11の配慮項目の入力が分かりにくい', 'menu');
    assert.ok(sb.ok && sb.v.blocked && sb.v.blocked.includes('児童11'), '名簿の名前が入っていれば送らない');
    assert.ok(call('apiSuggest', '番号 40000011 の画面で', 'menu').v.blocked, '8桁の番号も');
    assert.equal(call('apiSuggest', '   ', 'menu').ok, false, '空は送れない');
    assert.ok(call('apiSuggest', '盤面の文字を大きくしたい', 'menu').v.ok);
    const sh = db().getSheetByName('suggestions').data;
    assert.deepEqual(sh[0], ['at', 'screen', 'text'], '送った人の列は無い');
    assert.ok(sh.length === 2 && !JSON.stringify(sh).includes('tanaka'), '送った人は残さない');
    assert.equal(call('apiSuggestions').v[0].text, '盤面の文字を大きくしたい');

    // 年度末：読んだ意見を消す（管理者だけ）、1年より古い記録を消す、決定していない学年

    const sc = call('apiClearSuggestions');
    assert.ok(sc.ok && sc.v.n === 1 && call('apiSuggestions').v.length === 0, '目安箱の意見を消せる');
    const lgS = db().getSheetByName('log');
    lgS.data.push([new Date(Date.now() - 400 * 86400000).toISOString(), 'old@edu.nishi.or.jp', 'boot', 4]);
    const pl = call('apiPruneLog');
    assert.ok(pl.ok && pl.v.n >= 1 && !lgS.data.some(r => r[1] === 'old@edu.nishi.or.jp'), '1年より古い記録を消す');
    assert.ok(lgS.data.some(r => r[2] === 'pruneLog'), '新しい記録は残る');
    assert.ok(ctx.undecidedGrades_().includes(4) === !call('apiListGrades').v.find(x => x.grade === 4).decided, '決定していない学年を数える');

    // 特別支援学級の児童：取り込むと交流級の組に入り、配慮項目の表に印（sp=1）と学級の名前（spn）が付く
    const sp1 = call('apiImportRoster', FY, 4, [{ id: '40000099', name: '特支 ハナ', kana: 'とくし はな', male: false, cls: 1, no: 9, sp: 'ひまわり' }]);
    assert.ok(sp1.ok, sp1.err);
    const spRow = call('apiBoot', 4).v.years.find(y => y.fy === FY).rows.find(r => r.id === '40000099');
    assert.ok(spRow && spRow.cls === 1 && spRow.a.sp === 1 && spRow.a.spn === 'ひまわり', '交流級の組に、特別支援学級の印と名前つきで入る');

    // 新1年（grade 0）：児童IDなしで取り込むと仮の番号（N＋年度＋3桁）。決定で来年度の1年になり、8桁の番号を貼ると名前で照らして付け替える
    const nk = [['入学 ハナ', 'にゅうがく はな', false], ['入学 タロウ', 'にゅうがく たろう', true], ['入学 ジロウ', 'にゅうがく じろう', true], ['入学 サクラ', 'にゅうがく さくら', false]]
      .map((k, i) => ({ id: '', name: k[0], kana: k[1], male: k[2], cls: 0, no: i + 1 }));
    assert.equal(call('apiImportRoster', FY, 1, nk).ok, false, '新1年以外は児童IDが要る');
    const nd = call('apiImportRoster', FY, 0, nk, { dry: true });
    assert.equal(nd.v.added, 4, '差分の確認：4人追加');
    const ni = call('apiImportRoster', FY, 0, nk);
    assert.ok(ni.ok, ni.err); assert.equal(ni.v.added, 4);
    const b0 = call('apiBoot', 0).v;
    const r0 = b0.years.find(y => y.fy === FY);
    assert.ok(r0 && r0.rows.length === 4 && r0.rows.every(r => /^N\d{7}$/.test(r.id)), '仮の番号で今年度の0学年に入る');
    assert.equal(call('apiListGrades').v.find(x => x.grade === 0).count, 4);
    assert.ok(call('apiImportRoster', FY, 0, [{ id: '', name: '入学 モモ', kana: 'にゅうがく もも', male: false, cls: 0, no: 5 }]).ok);
    const ids0 = call('apiBoot', 0).v.years.find(y => y.fy === FY).rows.map(r => r.id);
    assert.equal(new Set(ids0).size, 5, '追加で貼っても仮の番号は重ならない');
    const asg0 = {}; ids0.forEach((id, i) => { asg0[id] = i % 2; });
    const dc0 = call('apiDecide', 0, { name: '案A', assign: asg0 });
    assert.ok(dc0.ok, dc0.err);
    const g1n = call('apiBoot', 0).v.years.find(y => y.fy === FY + 1 && y.grade === 1);
    assert.ok(g1n && g1n.rows.length === 5, '決定すると来年度の1年の名簿になる');
    // 入学後：8桁の番号の名簿を来年度の1年に貼ると、名前（空白の違いは無視）で照らして付け替える
    const real = [{ id: '30000001', name: '入学　ハナ', kana: 'にゅうがく はな', male: false, cls: 0, no: 1 }, { id: '30000002', name: '入学 タロウ', kana: '', male: true, cls: 1, no: 1 }];
    const rd = call('apiImportRoster', FY + 1, 1, real, { dry: true });
    assert.equal(rd.v.relink.length, 2, '差分の確認で付け替えを見せる'); assert.equal(rd.v.added, 0);
    const rr = call('apiImportRoster', FY + 1, 1, real);
    assert.ok(rr.ok, rr.err); assert.equal(rr.v.relinked, 2); assert.equal(rr.v.added, 0, '付け替えた児童は二重に足さない');
    const ids1 = db().getSheetByName('roster_' + (FY + 1)).data.map(r => String(r[0]));
    assert.ok(ids1.includes('30000001') && ids1.includes('30000002') && ids1.filter(x => /^N/.test(x)).length === 3, '名簿の仮の番号が8桁に変わる');
    assert.ok(db().getSheetByName('attrs_' + (FY + 1)).data.some(r => String(r[0]) === '30000001'), '配慮項目の行も付け替わる');

    // 年度替わり：前年度に卒業した児童が候補に出て、消すと名簿・事案の結び付き・案から消える
    ctx.importRoster(FY - 1, [['60000001', '卒業生', 'そつぎょう', '男', 6, 1, 1], ['40000011', '児童11', 'じどう11', '男', 3, 1, 1]]);
    // 事案に関わった児童は、残す年数を0にしても卒業・転出から5年度は候補に出ず、消せない
    ctx.importRoster(FY - 6, [['60000009', '昔の卒業生', 'むかし', '女', 6, 1, 1]]);
    call('apiAddIncident', { url: 'https://docs.google.com/document/d/DOC1234567890abcdefghijOLD/edit', title: '', date: '2020-05-01', type: '対人', ids: ['60000009'] });
    const inc1 = call('apiAddIncident', { url: 'https://docs.google.com/document/d/DOC1234567890abcdefghijXY1/edit', title: '', date: '2026-05-01', type: '対人', ids: ['60000001'] });
    assert.ok(inc1.ok, inc1.err);
    let cand = call('apiLeaveCandidates').v;
    assert.deepEqual(cand.map(x => [x.id, x.reason, x.incidents]), [['60000009', '卒業', 1]], '今年度にいる児童と、事案のある5年度以内の卒業生は出ない');
    // 事案の年数は設定で3〜30年度。長くすると6年度前の卒業生も候補から外れ、サーバーも消すのを断る
    const setInc = y => call('apiSaveSettings', Object.assign(call('apiSettings').v.settings, { incKeepYears: y }));
    assert.equal(setInc(99).v.incKeepYears, 30, '30年度より長くできない'); assert.equal(setInc(1).v.incKeepYears, 3, '3年度より短くできない');
    assert.equal(setInc(10).v.incKeepYears, 10);
    assert.ok(db().getSheetByName('log').data.some(r => r[2] === 'incKeepYears' && +r[3] === 10), '事案の年数を変えたら記録に残す');
    assert.deepEqual(call('apiLeaveCandidates').v, [], '事案の年数10年度：6年度前の卒業生も出ない');
    assert.equal(call('apiPurge', ['60000009']).ok, false, '事案の年数を過ぎていない児童は消せない');
    setInc(3);
    assert.deepEqual(call('apiLeaveCandidates').v.map(x => x.id), ['60000009'], '事案の年数3年度：前年度の卒業生はまだ出ない');
    setInc(5);
    assert.equal(call('apiPurge', ['40000011']).ok, false, '今年度の名簿にいる児童は消せない');
    assert.equal(call('apiPurge', ['60000001']).ok, false, '事案のある5年度以内の卒業生は消せない');
    // 事案の結び付きを外すと、残す年数（0）どおり候補に出る
    db().getSheetByName('incident_kids').data = db().getSheetByName('incident_kids').data.filter(r => r[1] !== '60000001');
    const inc2 = call('apiAddIncident', { url: 'https://docs.google.com/document/d/DOC1234567890abcdefghijXYZ/edit', title: '', date: '2026-05-01', type: '対人', ids: ['60000009'] });
    cand = call('apiLeaveCandidates').v;
    assert.deepEqual(cand.map(x => x.id).sort(), ['60000001', '60000009']);
    ctx.setSetting_('scores_' + (FY - 1) + '_6', { max: 100, top: 0.1, s: { '60000001': 90, '60000002': 80 } });
    ctx.setSetting_('incdraft_a@edu.nishi.or.jp_6', { at: 'x', draft: { ids: ['60000001'] } });
    ctx.setSetting_('incdraft_b@edu.nishi.or.jp_4', { at: 'x', draft: { ids: ['40000011'] } });
    const pg = call('apiPurge', ['60000001', '60000009']);
    assert.deepEqual(Object.keys(ctx.getSetting_('scores_' + (FY - 1) + '_6', {}).s), ['60000002'], '点数から消した児童を外す');
    assert.equal(ctx.getSetting_('incdraft_a@edu.nishi.or.jp_6', 'なし'), 'なし', '消した児童の入った書きかけは行ごと捨てる');
    assert.ok(ctx.getSetting_('incdraft_b@edu.nishi.or.jp_4', null), 'ほかの書きかけは残す');
    assert.ok(pg.ok, pg.err);
    assert.equal(call('apiLeaveCandidates').v.length, 0);
    assert.ok(!db().getSheetByName('roster_' + (FY - 1)).data.some(r => r[0] === '60000001'));
    const incRow = db().getSheetByName('incidents').data.find(r => r[0] === inc2.v.id);
    assert.equal(incRow[5], '', '結び付く児童がいない事案は名前を消す'); assert.ok(incRow[8], '削除済み');
    assert.equal(call('apiBoot', 4).v.incidents.length, 4, '他の事案は残る');

    // 持ち越しの候補：前年度に決定した時の組のうち、2人とも今この学年にいて、未採用のもの
    db().getSheetByName('pairs_carry').data.push([FY - 1, 'far', '40000011', '40000021'], [FY - 1, 'near', '40000021', '40000022'], [FY - 2, 'far', '40000011', '40000022']);
    ctx.dirty_(); // 表を直接書いた（アプリの外での書き換えは、覚えが切れる1時間後か、forgetCache を実行した後に見える）
    const carry = call('apiBoot', 4).v.carry;
    assert.deepEqual(carry.map(p => [p.t, p.a, p.b]), [['far', '40000011', '40000021']], '採用済みと古い年度は出ない');
    db().getSheetByName('pairs_carry').data.push([FY - 1, 'far', '40000011', '40000022', '', '', '', 3, 2]); ctx.dirty_();
    assert.equal(call('apiBoot', 4).v.carry.find(p => p.b === '40000022'), undefined, '離したい・つけたい は持ち越しの候補に出さない');
    { // 一斉に開いた時：2人目からは表を読み直さず、覚え（CacheService）から返す。日付も日付のまま戻る
      const sh = db().getSheetByName('roster_' + FY), g0 = sh.getDataRange.bind(sh); let n = 0; sh.getDataRange = () => { n++; return g0(); };
      const b1 = call('apiBoot', 4).v, b2 = call('apiBoot', 4).v;
      assert.equal(n, 0, '名簿の表を読み直さない'); assert.deepEqual(b2.years, b1.years, '同じ中身を返す');
      ctx.dirty_(); call('apiBoot', 4); assert.ok(n > 0, '書き込みの後（版が進んだ後）は表から読み直す');
      sh.getDataRange = g0;
      const t1 = ctx.read_('incidents'); ctx.forget_(); const t2 = ctx.read_('incidents');
      assert.ok(t2.rows.every((r, i) => !(t1.rows[i].at instanceof Date) || r.at instanceof Date), '日付の欄は日付で戻る'); assert.ok(t2.sh, '書く時はシートを開ける'); }
    { // 版は表ごと：事案の書きかけを保存しても、名簿・配慮項目の覚えは残る。書いた表は、書いた人が覚えを作り直す
      const sh = db().getSheetByName('roster_' + FY), g0 = sh.getDataRange.bind(sh); let n = 0; sh.getDataRange = () => { n++; return g0(); };
      call('apiBoot', 4); n = 0;
      assert.ok(call('apiSaveDraft', 4, { ids: ['40000011'] }).ok);
      call('apiBoot', 4); assert.equal(n, 0, '書きかけの保存の後も、名簿の表を読み直さない');
      const as = db().getSheetByName('attrs_' + FY), a0 = as.getDataRange.bind(as); let na = 0; as.getDataRange = () => { na++; return a0(); };
      assert.ok(call('apiSetAttrs', [{ fy: FY, grade: 4, id: '40000011', k: 'k1', v: 2 }]).ok);
      const na1 = na; const b = call('apiBoot', 4).v;
      assert.equal(na, na1, '書いた人が作り直したので、次に開く人は配慮項目の表を読まない');
      assert.equal(b.years.find(y => y.fy === FY).rows.find(r => r.id === '40000011').a.k1, 2, '書いた値がすぐ見える');
      call('apiSetAttrs', [{ fy: FY, grade: 4, id: '40000011', k: 'k1', v: 0 }]);
      sh.getDataRange = g0; as.getDataRange = a0; }
    { // 覚えがある時：学年を開くのに覚えを読む回数は数回（表ごとに読まない）。メニューも同じ
      call('apiBoot', 4); call('apiMenu');
      cache.__gets = 0; call('apiBoot', 4); const gb = cache.__gets;
      assert.ok(gb <= 5, '学年を開く時に覚えを読む回数：' + gb);
      cache.__gets = 0; call('apiMenu'); const gm = cache.__gets;
      assert.ok(gm <= 3, 'メニューを開く時に覚えを読む回数：' + gm); }
    { // 利用者の一覧を変えたら、すぐ効く（覚えは版で切れる）
      const s0 = call('apiSettings').v.settings, keep = s0.teachers;
      assert.ok(call('apiSaveSettings', Object.assign({}, s0, { teachers: keep.concat([{ email: 'late@edu.nishi.or.jp' }]) })).ok);
      env.user = 'late@edu.nishi.or.jp'; assert.equal(call('apiListGrades').ok, true, '足した教員がすぐ使える');
      env.user = 'tanaka@edu.nishi.or.jp'; assert.ok(call('apiSaveSettings', Object.assign({}, s0, { teachers: keep })).ok);
      env.user = 'late@edu.nishi.or.jp'; assert.equal(call('apiListGrades').ok, false, '外した教員はすぐ使えない');
      env.user = 'tanaka@edu.nishi.or.jp'; }
    { // 覚えを先に作る：作った後は、覚えが空の状態からでも学年を開く時に表を読まない。管理者だけ
      ctx.dirty_();
      const w = call('apiWarm'); assert.ok(w.ok && w.v.tables >= 5, JSON.stringify(w));
      assert.ok(w.v.big.length && w.v.big.every(b => b.kchars >= 0 && b.over === false) && w.v.limit === 900, '大きい表と、覚えに入らない表を返す');
      const sh = db().getSheetByName('roster_' + FY), g0 = sh.getDataRange.bind(sh); let n = 0; sh.getDataRange = () => { n++; return g0(); };
      call('apiBoot', 4); call('apiMenu'); assert.equal(n, 0, '作った後は名簿の表を読まない');
      assert.ok(call('apiProbeCold').ok); call('apiBoot', 4); assert.ok(n > 0, '試験の前に覚えを空にできる');
      sh.getDataRange = g0;
      assert.ok(/skip|tables/.test(ctx.warmCache()), '時刻のきっかけから呼べる');
      env.user = 'sato@edu.nishi.or.jp'; assert.equal(call('apiWarm').ok, false, '管理者でなければ作れない'); assert.equal(call('apiProbeCold').ok, false);
      env.user = 'tanaka@edu.nishi.or.jp'; }
    { // 学年を開く：事案は先に絞ってから読み解く（返す中身は、全件を読み解いてから絞った時と同じ）。内訳を返す
      const raw = JSON.parse(ctx.apiBoot(4)), b = raw.v, ids = {};
      b.years.forEach(y => y.rows.forEach(r => { ids[r.id] = 1; }));
      ctx.forget_(); const all = ctx.incidents_().filter(x => x.ids.some(id => ids[id]));
      assert.equal(JSON.stringify(b.incidents), JSON.stringify(all), '絞ってから読み解いても同じ中身');
      assert.ok(['load', 'kids', 'inc', 'rest'].every(k => raw.ph[k] >= 0), '内訳を返す：' + JSON.stringify(raw.ph));
      ctx.forget_(); const light = ctx.incidents_(null, true);
      assert.equal(light.length, ctx.incidents_().length); assert.ok(light.every(x => x.diagram === undefined && x.report === undefined && !x.sum), '数えるだけの所は要約も作らない'); }
    { // 処理の時間：8つの置き場に散らして書き、見る時に足し合わせる
      const p = call('apiPerf').v; assert.ok(p.apiBoot && p.apiBoot[0] >= 3, '学年を開いた数を数える'); assert.ok(p._since); }
  });
}

// ===== 家庭数と転出入の予約 =====
for (const [label, src] of [['そのまま', CODE], ['コメントを消した形', strip(CODE)]]) {
  const start = () => {
    const G = makeGas(src); G.ctx.setup();
    const FY = G.ctx.CONFIG.fiscalYear(), ok = (fn, ...a) => { const r = G.call(fn, ...a); assert.ok(r.ok, fn + '：' + r.err); return r.v; };
    const imp = (g, rows) => ok('apiImportRoster', FY, g, rows);
    const kid = (id, name, no, sib, cls = 0) => ({ id, name, kana: '', male: true, cls, no, ...(sib ? { sib } : {}) });
    const boot = (g, fy = FY) => { const b = ok('apiBoot', g), y = b.years.find(y => y.fy === fy); return { b, rows: y ? y.rows : [], fam: y ? y.rows.filter(r => r.fam).map(r => b.kids[r.id].name).sort() : [] }; };
    const sheet = n => { const d = G.db().getSheetByName(n).data; return d.slice(1).map(r => Object.fromEntries(d[0].map((h, i) => [h, r[i] ?? '']))); };
    // 予約の日時を過去にして、きっかけを動かす
    const fire = (when) => { const d = G.db().getSheetByName('reserve').data, c = d[0].indexOf('when'), st = d[0].indexOf('status'); d.slice(1).forEach(r => { if (!r[st]) r[c] = when || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) + 'T00:00'; }); for (const k of Object.keys(G.cache)) delete G.cache[k]; return JSON.parse(G.ctx.reserveMorning()); };
    const soon = () => new Date(Date.now() + 9 * 3600000 + 2 * 86400000).toISOString().slice(0, 10);
    return { ...G, FY, ok, imp, kid, boot, sheet, fire, soon };
  };
  test(`家庭数（${label}）：双子は1家庭、下の子の転出後は上の子で数える、片方だけの記入・名前だけの記入もつなぐ`, () => {
    const { ok, imp, kid, boot, FY } = start();
    imp(4, [kid('T1', '双子 一', 1), kid('T2', '双子 二', 2)]);
    imp(4, [kid('T1', '双子 一', 1, [{ r: '?', g: 4, cls: 1, no: 2, n: '双子 二' }]), kid('T2', '双子 二', 2, [{ r: '?', g: 4, cls: 1, no: 1, n: '双子 一' }])]);
    assert.deepEqual(boot(4).fam, ['双子 二']);
    imp(2, [kid('Y1', '会田 妹', 1)]);
    imp(5, [kid('E1', '会田 兄', 1, [{ r: '?', g: 2, cls: 1, no: 1, n: '会田 妹' }]), kid('E2', '木村 兄', 2), kid('E3', '謎 太', 3)]);
    imp(1, [kid('K1', '木村 弟', 1)]);
    ok('apiSetAttr', FY, 1, 'K1', 'sib', 1, JSON.stringify([{ r: '兄', g: 5, n: '兄' }])); // 名だけの記入
    ok('apiSetAttr', FY, 5, 'E3', 'sib', 1, JSON.stringify([{ r: '弟', g: 1, n: '' }]));
    assert.deepEqual(boot(5).fam, ['謎 太']); assert.deepEqual(boot(2).fam, ['会田 妹']); assert.deepEqual(boot(1).fam, ['木村 弟']);
    const f = ok('apiFamilies');
    assert.equal(f.kids.length, 7); assert.equal(f.kids.filter(k => k.fam).length, 4);
    assert.deepEqual(f.check, [{ id: 'E3', g: 1, n: '' }]);
    ok('apiRemoveKids', FY, 2, ['Y1'], 'leave');
    assert.deepEqual(boot(5).fam, ['会田 兄', '謎 太']);
  });
  test(`双子の要確認（${label}）：同学年・別の組・同姓だけを出し、双子の登録・双子でないの確認で消え、貼り直しても残る`, () => {
    const { ok, imp, kid, boot, call, FY, sheet } = start();
    const rows4 = [{ ...kid('A1', '会田 一', 1), addr: '見本市1-2-3' }, { ...kid('A2', '会田 二', 1, null, 1), addr: '見本市１丁目2-3', male: false }, kid('A3', '木村 三', 2), kid('A4', '木村 四', 2, null, 1), kid('A5', '木村 五', 3), kid('A6', '森 六', 4), kid('A7', '森 七', 5)];
    imp(4, rows4); imp(5, [kid('B1', '木村 兄', 1, [{ r: '?', g: 4, cls: 1, no: 2, n: '木村 三' }])]);
    let f = ok('apiFamilies');
    assert.deepEqual(f.twin.map(x => [x.g, x.sur, x.ids.join(), x.same.join()]), [[4, '会田', 'A1,A2', 'A1,A2'], [4, '木村', 'A3,A5,A4', '']], '同じ組だけの姓・別の学年は出さない。同じ住所が先');
    assert.ok(!/見本市/.test(JSON.stringify(f)));
    const fam0 = f.kids.filter(k => k.fam).length;
    assert.match(call('apiTwinSave', { twins: [['A1', 'B1']], not: [] }).err, /開き直して/); assert.match(call('apiTwinSave', { twins: [], not: [] }).err, /いません/);
    f = ok('apiTwinSave', { twins: [['A2', 'A1']], not: [['A3', 'A4', 'A5']] });
    assert.equal(f.twin.length, 0); assert.equal(f.kids.filter(k => k.fam).length, fam0 - 1, '双子は1家庭になる');
    const sib = id => boot(4).rows.find(r => r.id === id).a.sib.map(s => s.r + s.id).join();
    assert.equal(sib('A1'), '姉A2'); assert.equal(sib('A2'), '弟A1');
    imp(4, rows4.map(r => r.id === 'A1' ? { ...r, sib: [{ r: '兄', g: 6, cls: 1, no: 1, n: '会田 上' }] } : r));
    assert.match(sib('A1'), /姉A2/, '双子の載っていない表を貼り直しても消えない'); assert.equal(ok('apiFamilies').twin.length, 0);
    imp(4, [kid('A8', '木村 八', 6, null, 1)]); assert.deepEqual(ok('apiFamilies').twin.map(x => x.ids.join()), ['A3,A5,A8'], '後から入った同姓は、新しい組み合わせだけ出る');
    assert.equal(sheet('settings').filter(r => r.key === 'nottwin').length, 1);
  });
  test(`兄弟の候補（${label}）：同じ住所の児童に同じ番号を付け、住所と配慮項目は渡さない`, () => {
    const { ok, imp, kid, ctx } = start();
    imp(4, [{ ...kid('A1', '会田 一', 1), addr: '見本市１丁目2番地3号' }, { ...kid('A2', '木村 二', 2), addr: '見本市' }]);
    imp(2, [{ ...kid('B1', '別姓 三', 1), addr: '見本市1-2-3' }, { ...kid('B2', '会田 四', 2), addr: '見本市' }]);
    const l = ok('apiSibKids'), by = Object.fromEntries(l.map(k => [k.id, k]));
    assert.ok(by.A1.h && by.A1.h === by.B1.h); assert.ok(!by.A2.h && !by.B2.h, '番地の無い住所は比べない');
    assert.ok(l.every(k => !('addr' in k) && !('a' in k)) && !/見本市/.test(JSON.stringify(l)));
    const hit = (self, q, skip = []) => ctx.CONFIG.sibHits(l, by[self], q, skip, x => x).map(x => x.k.id).join();
    assert.equal(hit('A1', ''), 'B1'); assert.equal(hit('A1', '', ['B1']), '', '同じ住所を入れ終えたら、同じ姓に広げない');
    assert.equal(hit('B2', ''), 'A1', '同じ住所がいなければ同じ姓'); assert.equal(hit('A1', '田'), 'B2');
  });
  test(`児童のメール（${label}）：書く・重なりは断る・取り込み・年度替わり・転出と出戻りで失わない`, () => {
    const { ok, imp, kid, boot, sheet, call, FY } = start(), AT = '@kyoiku.edu.nishi.or.jp';
    imp(3, [Object.assign(kid('A1', '甲 一', 1), { mail: '31000001' }), kid('A2', '乙 二', 2)]); imp(5, [kid('E1', '丙 三', 1)]);
    const mail = (g, id, fy) => boot(g, fy).b.kids[id].mail, col = () => sheet('roster_' + FY).map(r => r.mail || '').join();
    assert.equal(mail(3, 'A1'), '31000001' + AT, '番号だけで届いても、全体の形で書く'); assert.equal(mail(3, 'A2'), '');
    assert.equal(ok('apiSetMails', [{ id: 'A2', mail: '00000002' }]).n, 1); assert.equal(mail(3, 'A2'), '00000002' + AT, '先頭の0が残る');
    const before = col();
    assert.match(call('apiSetMails', [{ id: 'A2', mail: '31000009' }, { id: 'E1', mail: '31000001' }]).err, /同じメール.*甲 一/); assert.equal(col(), before, '重なる時は1人も書かない（ほかの学年とも比べる）');
    assert.match(call('apiSetMails', [{ id: 'A2', mail: '1234567' }]).err, /8桁/); assert.match(call('apiSetMails', [{ id: 'A2', mail: 'sensei@edu.nishi.or.jp' }]).err, /8桁/);
    assert.equal(ok('apiSetMails', [{ id: 'A1', mail: '00000002' }, { id: 'A2', mail: '31000001' }]).n, 2, '2人の入れ替えはできる');
    ok('apiSetMails', [{ id: 'A1', mail: '31000001' + AT }, { id: 'A2', mail: '' }]); assert.equal(mail(3, 'A2'), '', '空にすると消える');
    // 貼り直し：メールの列の無い名簿では消えない。児童IDから作った物は、空いている児童にだけ入る。重なる児童は飛ばして知らせる
    imp(3, [kid('A1', '甲 一', 1), kid('A2', '乙 二', 2)]); assert.equal(mail(3, 'A1'), '31000001' + AT);
    const r = ok('apiImportRoster', FY, 3, [Object.assign(kid('A1', '甲 一', 1), { mail: '99999999', mailAuto: true }), Object.assign(kid('A2', '乙 二', 2), { mail: '31000001', mailAuto: true })]);
    assert.equal(mail(3, 'A1'), '31000001' + AT); assert.equal(mail(3, 'A2'), ''); assert.equal(r.mailDup.length, 1); assert.equal(r.updated, 2);
    // ✎ の窓：メールを送らない保存では消えない
    ok('apiUpdateKid', FY, 3, 'A1', { name: '甲 一', cls: 0, no: 1 }); assert.equal(mail(3, 'A1'), '31000001' + AT);
    ok('apiUpdateKid', FY, 3, 'A2', { name: '乙 二', cls: 0, no: 2, mail: '31000002' }); assert.equal(mail(3, 'A2'), '31000002' + AT);
    assert.match(call('apiUpdateKid', FY, 3, 'A2', { name: '直 前', cls: 0, no: 2, mail: '31000001' }).err, /同じメール/); assert.equal(boot(3).b.kids.A2.name, '乙 二', '断る時は、ほかの欄も書かない');
    // 決定で来年度に写り、決定の後に直すと両方の年度に入る
    ok('apiDecide', 3, { name: '案', assign: { A1: 0, A2: 0 } }); const next = () => Object.fromEntries(sheet('roster_' + (FY + 1)).map(x => [x.id8, x.mail])); assert.deepEqual(next(), { A1: '31000001' + AT, A2: '31000002' + AT });
    ok('apiSetMails', [{ id: 'A1', mail: '31000005' }]); assert.equal(next().A1, '31000005' + AT); assert.equal(sheet('roster_' + FY).find(x => x.id8 === 'A1').mail, '31000005' + AT);
    // 転出 → 出戻り
    ok('apiRemoveKids', FY + 1, 4, ['A1'], 'leave'); assert.equal(sheet('left')[0].mail, '31000005' + AT); ok('apiRestoreKid', FY + 1, 4, 'A1', 0); assert.equal(next().A1, '31000005' + AT);
  });
  test(`転出入の予約（${label}）：家庭ごとの転入・転出、二重にしない、断る入力、個人情報の後始末`, () => {
    const { ok, imp, kid, boot, sheet, fire, soon, call, ctx, cache, drive, FY, db } = start();
    imp(5, [kid('E1', '会田 兄', 1)]); imp(2, [kid('Y1', '会田 妹', 1, [{ r: '?', g: 5, cls: 1, no: 1, n: '会田 兄' }])]); imp(3, [kid('C1', '三年 子', 1)]);
    assert.equal(drive.triggers.filter(h => /^reserve(Morning|Night)$/.test(h)).length, 2);
    // 断る
    assert.match(call('apiReserveSave', { kind: 'out', day: '2020-01-01', slot: 'pm', kids: [{ id: 'E1' }] }).err, /過ぎた/);
    assert.match(call('apiReserveSave', { kind: 'out', day: '2027-02-31', slot: 'pm', kids: [{ id: 'E1' }] }).err, /日付/);
    const day = soon(), same = ctxFy(day) === FY;
    // 転出：兄弟2人
    const o = ok('apiReserveSave', { kind: 'out', day, slot: 'pm', kids: [{ id: 'E1' }, { id: 'Y1' }] });
    assert.equal(o.n, 2);
    if (same) assert.match(call('apiReserveSave', { kind: 'out', day, slot: 'pm', kids: [{ id: 'E1' }] }).err, /もう転出の予約/);
    assert.equal(ok('apiReserveRun').n, 0, '日時の前は動かない'); assert.equal(boot(5).rows.length, 1);
    // 直す（日付だけ）→ 行は増えない。取り消す → 行が消える
    ok('apiReserveSave', { gid: o.gid, kind: 'out', day, slot: 'am', kids: [{ id: 'E1' }, { id: 'Y1' }] });
    assert.equal(sheet('reserve').length, 2); assert.ok(sheet('reserve').every(r => /T05:00$/.test(r.when)));
    assert.equal(ok('apiMenu').reserve.n, 2);
    const o2 = ok('apiReserveSave', { kind: 'out', day, slot: 'am', kids: [{ id: 'C1' }] }); ok('apiReserveCancel', o2.gid);
    assert.equal(sheet('reserve').length, 2);
    const before = drive.live().length;
    assert.deepEqual(fire(), { n: 2, err: 0, backupError: '' });
    assert.equal(drive.live().length, before + 1, '反映の前に控えを1つ取る');
    assert.equal(boot(5).rows.length, 0); assert.equal(boot(2).rows.length, 0);
    assert.deepEqual(sheet('left').map(r => r.id8).sort(), ['E1', 'Y1']);
    assert.equal(fire().n, 0, 'もう一度動かしても何もしない');
    // 転入：在校の兄弟（3年）と、一緒に来る2人。
    if (same) {
      const i = ok('apiReserveSave', { kind: 'in', day, slot: 'am', sib: ['C1'], kids: [{ name: '三年 姉', kana: 'さんねん あね', male: false, grade: 5, cls: -1, birth: '2015/6/7', addr: '見本市1-2' }, { name: '三年 弟', male: true, grade: 2, cls: -1 }] });
      assert.match(call('apiReserveSave', { kind: 'in', day, slot: 'am', kids: [{ name: '三年　姉', grade: 5, cls: -1 }] }).err, /もう転入の予約/);
      assert.match(call('apiReserveSave', { kind: 'in', day, slot: 'am', kids: [{ name: '別 人', grade: 3, cls: 4 }] }).err, /5組はありません/);
      assert.equal(fire().n, 2);
      const five = boot(5), two = boot(2), three = boot(3);
      assert.equal(five.b.kids[five.rows[0].id].addr, '見本市1-2'); assert.equal(five.b.kids[five.rows[0].id].birth, '2015/6/7');
      assert.deepEqual(five.rows[0].a.sib.map(s => s.n).sort(), ['三年 子', '三年 弟']);
      assert.deepEqual(three.rows[0].a.sib.map(s => [s.r, s.g]).sort(), [['姉', 5], ['弟', 2]].sort());
      assert.deepEqual([five.fam, three.fam, two.fam], [[], [], ['三年 弟']], '3人で1家庭');
      assert.ok(sheet('reserve').every(r => r.status === 'done' && r.birth === '' && r.addr === '' && r.sib === ''), '反映した予約の個人情報は空');
      // 仮の番号を本来の番号に付け替えると、兄弟の欄も付いてくる
      imp(5, [kid('R5', '三年 姉', 1)]);
      assert.equal(boot(5).rows[0].id, 'R5'); assert.ok(boot(3).rows[0].a.sib.some(s => s.id === 'R5')); assert.deepEqual(boot(5).fam, []);
      void i;
    }
    // 双子の転入：よみの早い方を仮に兄・姉にする。名簿で直した続柄は、校務の名簿を貼り直しても残る
    if (same) {
      imp(4, [kid('Z4', '四年 子', 1)]);
      ok('apiReserveSave', { kind: 'in', day, slot: 'am', kids: [{ name: '双 葉', kana: 'ふた わか', male: false, grade: 4, cls: 0 }, { name: '双 青', kana: 'フタ アオ', male: true, grade: 4, cls: 0 }] });
      assert.equal(fire().n, 2);
      const rel = nm => { const b = ok('apiBoot', 4), y = b.years.find(q => q.fy === FY); return y.rows.find(r => b.kids[r.id].name === nm).a.sib.map(s => s.r).join(); };
      assert.deepEqual([rel('双 葉'), rel('双 青')], ['兄', '妹']);
      const b4 = ok('apiBoot', 4), rows4 = b4.years.find(q => q.fy === FY).rows, w = rows4.find(r => b4.kids[r.id].name === '双 葉'), ao = rows4.find(r => b4.kids[r.id].name === '双 青');
      ok('apiSetAttr', FY, 4, w.id, 'sib', 1, JSON.stringify([{ ...w.a.sib[0], r: '弟' }])); ok('apiSetAttr', FY, 4, ao.id, 'sib', 1, JSON.stringify([{ ...ao.a.sib[0], r: '姉' }]));
      const tw = [{ ...kid('W1', '双 葉', w.no, [{ r: '兄', g: 4, cls: 1, no: ao.no, n: '双 青' }]), male: false }, { ...kid('W2', '双 青', ao.no, [{ r: '姉', g: 4, cls: 1, no: w.no, n: '双 葉' }]), male: true }];
      imp(4, tw); assert.deepEqual([rel('双 葉'), rel('双 青')], ['弟', '姉']);
      assert.equal(boot(4).fam.length, 2, '双子は1家庭のまま');
    }
    // 名簿にいない児童：失敗として残し、理由を出す。直すまでやり直さない
    ok('apiReserveSave', { kind: 'out', day, slot: 'am', kids: [{ id: 'C1' }] });
    ok('apiRemoveKids', FY, 3, ['C1'], 'mistake');
    assert.deepEqual([fire().err, fire().err], [1, 0]);
    assert.equal(ok('apiMenu').reserve.err, 1);
    assert.match(ok('apiReserveList').items.find(x => x.status === 'err').msg, /名簿にいない/);
    // 60日たった反映済みの行は、毎週の控えのついでに消える
    const d = db().getSheetByName('reserve').data, c = d[0].indexOf('done_at'); d.slice(1).forEach(r => { r[c] = '2020-01-01T00:00:00.000Z'; });
    for (const k of Object.keys(cache)) delete cache[k];
    ctx.weeklyBackup();
    assert.deepEqual(sheet('reserve').map(r => r.status), ['err'], '反映できなかった予約は残す');
  });
  test(`転出入の予約（${label}）：クラス替えの決定の後は今年度と来年度の両方、4月の転入はクラス分けへ、年度をまたいで反映`, () => {
    const { ok, imp, kid, boot, sheet, fire, ctx, call, FY } = start();
    imp(3, [kid('A1', '甲 一', 1), kid('A2', '乙 二', 2)]); imp(6, [kid('S1', '卒 業', 1)]);
    assert.match(call('apiReserveSave', { kind: 'out', day: (FY + 1) + '-05-10', slot: 'pm', kids: [{ id: 'S1' }] }).err, /卒業/);
    // 4月の転入（決定の前）：クラス分けの転入予定に入る。取り消すと外れる
    const april = { kind: 'in', day: (FY + 1) + '-04-08', slot: 'am', sib: [], kids: [{ name: '丙 三', male: true, grade: 4, cls: 0, addr: '見本市9' }] };
    const c0 = ok('apiReserveSave', april); assert.equal(c0.split, 1); assert.equal(ok('apiBoot', 3).transfers.length, 1);
    ok('apiReserveCancel', c0.gid); assert.equal(ok('apiBoot', 3).transfers.length, 0);
    // 5月の転入は、クラス分けに入れない（4月の名簿にいない児童のため）
    const m0 = ok('apiReserveSave', { ...april, day: (FY + 1) + '-05-10' }); assert.equal(m0.split, 0); ok('apiReserveCancel', m0.gid);
    const a = ok('apiReserveSave', april), tid = ok('apiBoot', 3).transfers[0].id;
    ok('apiDecide', 3, { name: '案', assign: { A1: 0, A2: 0, [tid]: 0 } });
    assert.equal(boot(3, FY + 1).rows.length, 3);
    // 決定の後・3月までの転出と転入：両方の名簿
    const nowD = new Date(), last = new Date(FY + 1, 2, 31, 12), can = last - nowD > 2 * 86400000;
    if (can) {
      const day = FY + 1 + '-03-31';
      ok('apiReserveSave', { kind: 'out', day, slot: 'am', kids: [{ id: 'A2' }] });
      ok('apiReserveSave', { kind: 'in', day, slot: 'am', sib: ['A1'], kids: [{ name: '丁 四', male: true, grade: 3, cls: 0 }] });
      // 3月の2件だけ時刻を過去（同じ年度の中）にする
      const db = sheet('reserve'); assert.equal(db.length, 3);
      ctx.nowJst_ = () => day + 'T06:00';
      assert.equal(JSON.parse(ctx.reserveMorning()).n, 2);
      const n = r => r.rows.map(x => r.b.kids[x.id].name).sort();
      assert.deepEqual(n(boot(3)), ['丁 四', '甲 一']); assert.deepEqual(n(boot(3, FY + 1)), ['丁 四', '丙 三', '甲 一'].sort());
      const b4 = boot(3, FY + 1); assert.equal(b4.rows.find(r => b4.b.kids[r.id].name === '丁 四').cls, -1, '来年度はクラスなし');
      // 出戻り：両方の名簿に戻る
      ok('apiRestoreKid', FY + 1, 4, 'A2', 0);
      assert.ok(n(boot(3)).includes('乙 二')); assert.ok(n(boot(3, FY + 1)).includes('乙 二'));
    }
    // 年度が替わって4/8：もう名簿にいるので二重に足さず、住所だけ入る
    ctx.CONFIG.fiscalYear = () => FY + 1; ctx.nowJst_ = () => (FY + 1) + '-04-08T05:10';
    for (const x of sheet('reserve').filter(r => !r.status)) assert.equal(x.id8, tid);
    assert.equal(JSON.parse(ctx.reserveNight()).err, 0);
    const ro = sheet('roster_' + (FY + 1)).filter(r => r.id8 === tid);
    assert.equal(ro.length, 1); assert.equal(ro[0].addr, '見本市9'); assert.equal(ro[0].class, 1);
    void a;
  });
}
function ctxFy(day) { const [y, m] = day.split('-').map(Number); return m >= 4 ? y : y - 1; }
