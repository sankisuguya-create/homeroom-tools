/* 判定だけ（画面に触らない）。アプリ a = { id, auto, v:[{sha,at,t,s}]（古い順）, now, at }
   at＝貼った版の位置。null は不明、-1 は一覧に残っていないほど古い
   s・now＝相手ごとの、話せる受け渡しの番号の範囲 { 相手: [下, 上] }。無ければ [1, 1] */
const Core = {
  last: a => a.v.length - 1,
  left: a => a.at === null ? 0 : a.v.length - 1 - a.at,
  due: a => a.v.length > 0 && (a.at === null || a.v.length - 1 > a.at),
  what: a => !a.v.length ? '更新なし' : a.at === null ? '版が不明' : Core.left(a) ? Core.left(a) + '回分' : '最新',
  speak(a, to, i) { const s = a.auto ? a.now : (a.v[i] || {}).s; return (s && s[to]) || [1, 1]; },
  meet: (p, q) => p[0] <= q[1] && q[0] <= p[1],
  /* ok＝合っている、soon＝片方だけ貼ると合わなくなる、cut＝もう合っていない、none＝貼った版か、その番号が不明 */
  link(a, b) {
    /* 一覧に残っていないほど古い版は、番号が分からないので不明にする（自動更新のアプリは、いまの番号で見るので分かる） */
    const lost = x => x.at === null || !x.v.length || (x.at < 0 && !x.auto);
    if (lost(a) || lost(b)) return { st: 'none' };
    const ok = (i, j) => Core.meet(Core.speak(a, b.id, i), Core.speak(b, a.id, j)), la = Core.last(a), lb = Core.last(b), pa = Core.left(a) > 0, pb = Core.left(b) > 0;
    if (!ok(a.at, b.at)) return { st: 'cut', fix: pa && ok(la, b.at) ? a : pb ? b : pa ? a : null };
    const badA = pa && !ok(la, b.at), badB = pb && !ok(a.at, lb);
    /* 片方は先に貼っても合うなら、そちらを先にする */
    return badA || badB ? { st: 'soon', fix: badA && pb && !badB ? b : badB && pa && !badA ? a : Core.left(a) >= Core.left(b) ? a : b } : { st: 'ok' };
  },
  next(apps, pairs) {
    const of = i => apps.find(a => a.id === i), ls = pairs.map(p => ({ p, ...Core.link(of(p[0]), of(p[1])) })), mate = l => of(l.p[0] === l.fix.id ? l.p[1] : l.p[0]).name;
    let l = ls.find(l => l.st === 'cut' && l.fix); if (l) return { a: l.fix, warn: mate(l) + 'と版が合っていない' };
    l = ls.find(l => l.st === 'soon'); if (l) return { a: l.fix, warn: mate(l) + 'と続けて貼る（片方だけは不可）' };
    const a = apps.filter(a => Core.left(a) > 0).sort((p, q) => Core.left(q) - Core.left(p))[0] || apps.find(Core.due);
    return a ? { a } : null;
  },
  /* 台帳・更新の一覧・押した記録 { id: 版 } を合わせる */
  merge(ledger, data, rec) {
    return ledger.apps.map(a => { const d = (data && data.apps && data.apps[a.id]) || {}, v = Array.isArray(d.v) ? d.v : [], sha = rec[a.id]; return { ...a, v, now: d.now || {}, at: sha ? v.findIndex(x => x.sha === sha) : null }; });
  },
  /* 書き出した文字から記録を読む。知らない行は捨てる */
  read(text, ledger) { const o = {}; String(text).split(/\n/).forEach(l => { const m = /^\s*([a-z]+)\s+([0-9a-f]{40})\s*$/.exec(l); if (m && ledger.apps.some(a => a.id === m[1])) o[m[1]] = m[2]; }); return o; }
};
if (typeof module !== 'undefined') module.exports = Core;
