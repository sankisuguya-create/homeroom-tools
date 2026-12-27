// 更新の一覧を作る：node apps/update-board/scripts/updates.mjs <作業用のフォルダ> <書き出すファイル>
// 台帳のリポジトリを読み、手で貼るファイルが変わった main の更新を、古い順に並べる。GitHub の自動処理（update-board.yml）が動かす
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const MAX = 30, ledger = JSON.parse(fs.readFileSync(new URL('../src/ledger.json', import.meta.url), 'utf8')), [work, out] = process.argv.slice(2);
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const speaks = t => { const o = {}; for (const [k, v] of Object.entries(JSON.parse(t))) if (!k.startsWith('_')) { if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isInteger) || v[0] > v[1]) throw new Error('links.json の番号が読めません：' + k); o[k] = v; } return o; };
export function title(subject, body) { const t = /^Merge /.test(subject) ? body.split('\n').map(s => s.trim()).find(Boolean) || subject : subject; return t.replace(/\s*\(#\d+\)$/, '').slice(0, 80); }
/* 題の無いマージは、取り込んだ枝の最後の題を使う */
const side = (dir, sha, s) => { if (!/^Merge /.test(s)) return ''; try { return git(dir, 'log', '-1', '--format=%s', sha + '^2').trim(); } catch (e) { return ''; } };
export function collect(dir, a) {
  const has = (rev, p) => git(dir, 'ls-tree', rev, '--', p).trim() !== '';
  for (const p of a.paths) if (!has('HEAD', p)) throw new Error(`${a.name}：${a.repo} に ${p} がありません。台帳（ledger.json）を直してください`);
  const at = rev => a.links && has(rev, a.links) ? speaks(git(dir, 'show', `${rev}:${a.links}`)) : {};
  /* その版で貼る物の中身。前の置き場（was）が残る版は、そちらを見る。置き場を移しただけの更新は、中身が同じなので数えない */
  const was = a.was || [], blobs = (rev, ps) => ps.length ? git(dir, 'ls-tree', '-r', rev, '--', ...ps).split('\n').filter(Boolean).map(l => { const [m, f] = l.split('\t'); return path.posix.basename(f) + ' ' + m.split(' ')[2]; }).sort().join('\n') : '';
  const goods = rev => blobs(rev, was) || blobs(rev, a.paths);
  const log = git(dir, 'log', '--first-parent', '-m', '--no-show-signature', `-${MAX * 4}`, '--format=%x1e%H%x1f%cI%x1f%s%x1f%b%x1f', '--name-only', 'HEAD', '--', ...a.paths, ...was).split('\x1e').slice(1).map(r => r.split('\x1f')).reverse();
  let prev = null;
  const v = log.filter(([sha]) => { const g = goods(sha), same = g === prev; prev = g; return !same; }).slice(-MAX).map(([sha, when, s, b]) => ({ sha, at: when, t: title(s, b.trim() || side(dir, sha, s)), s: at(sha) }));
  return { v, now: at('HEAD') };
}
if (process.argv[1] && import.meta.url === new URL('file://' + path.resolve(process.argv[1])).href) {
  const dirs = {}, apps = {};
  for (const r of new Set(ledger.apps.map(a => a.repo))) { dirs[r] = path.join(work, r); if (!fs.existsSync(dirs[r])) execFileSync('git', ['clone', '--quiet', '--filter=blob:none', '--no-checkout', '--single-branch', `https://github.com/${ledger.owner}/${r}.git`, dirs[r]], { stdio: 'inherit' }); }
  for (const a of ledger.apps) { apps[a.id] = collect(dirs[a.repo], a); console.log(a.name.padEnd(8, '　'), apps[a.id].v.length + '件', apps[a.id].v.at(-1)?.t || ''); }
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), apps }));
}
