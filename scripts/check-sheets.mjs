// 別のリポジトリのアプリ（宿題チェック・学習BASE）の main が書いている、校務盤に約束した見出し（links.json の _sheets）と、校務盤の sheets.json をくらべる：node scripts/check-sheets.mjs
// 相手の側の試験は「自分の本物の定義」と「_sheets」をくらべる。ここは「_sheets」と「sheets.json」をくらべる。両方そろって、本物と校務盤が一致する
// 手元の写しで見る時は CHECK_SHEETS_DIR に、リポジトリの並んでいるフォルダを渡す
import fs from 'node:fs';
import path from 'node:path';
const S = JSON.parse(fs.readFileSync(new URL('../apps/homeroom-hub/sheets.json', import.meta.url), 'utf8')), dir = process.env.CHECK_SHEETS_DIR;
let bad = 0;
async function load(repo) {
  if (dir) return fs.readFileSync(path.join(dir, repo, 'links.json'), 'utf8');
  for (let i = 0; ; i++) try {
    const r = await fetch(`https://raw.githubusercontent.com/sankisuguya-create/${repo}/main/links.json`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('HTTP ' + r.status); return await r.text();
  } catch (e) { if (i >= 2) throw e; await new Promise(f => setTimeout(f, 3000)); }
}
for (const [id, repo] of [['hw', 'homework-scan'], ['base', 'learning-base']]) {
  let theirs; try { theirs = JSON.parse(await load(repo))._sheets || {}; } catch (e) { console.error(`× ${repo} の links.json を読めません（${e.message}）`); bad++; continue; }
  for (const [k, want] of Object.entries(S[id])) {
    const ok = JSON.stringify((theirs[k] || []).slice(0, want.length)) === JSON.stringify(want); if (!ok) bad++;
    console.log(`${ok ? '○' : '×'} ${repo}「${k}」${ok ? '' : `\n   校務盤：${want.join('・')}\n   相手　：${(theirs[k] || ['約束が無い']).join('・')}`}`);
  }
}
if (bad) { console.error('校務盤と相手のシートの形が合いません。校務盤を新しい形に対応させてから、sheets.json を直してください'); process.exit(1); }
