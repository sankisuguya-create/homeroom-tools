/* ==================================================================
   Aggregate.gs — 単元評価と期末評定の計算。
   旧プロトタイプ（現 archive/teacher-view.html）の集計をそのまま移したもの。

   平均は取らない。順序尺度なので D→C の幅と A+→Z− の幅が等しい保証がない。
   休 と / は分母からも外し、理由が違うので別々に数える。
   D は含める（既定）。態度を測っているので「やらなかった」は欠測ではない。
================================================================== */
/* 代表値の名前。設定画面・試算・設定の保存はこの一覧だけを使う。
   summarize の分岐と1対1（一覧に無い名前は summarize が既定＝後半の中央値で扱う）。 */
const STAT_NAMES = ["後半の中央値", "全体の中央値", "後半の平均値", "平均値",
                    "内側の平均値", "最頻値", "最高"];

/* 平均で出す代表値。端数が出るので、記号にする時は四捨五入する。
   それ以外（中央値など）は、段の間に落ちたら下側を採る。 */
const MEAN_STATS = ["後半の平均値", "平均値", "内側の平均値"];

const Aggregate = (function(){

  const isMean_ = R => MEAN_STATS.indexOf(R.stat) >= 0;

  /* 端数のある値を段（整数）にする。切り捨てると、A+ が11回と A が1回の児童
     （平均 9.92）が A になり、評定が B まで落ちる。1e-9 は割り算の誤差のぶん。 */
  function toLevel(v, R){
    if(v == null) return null;
    return isMean_(R || Config.rule()) ? Math.round(v + 1e-9) : Math.floor(v);
  }
  /* 児童どうしを比べる値。平均の時は、画面に出ている記号の段でそろえる
     （同じ記号の2人に差が付いて見えないように）。それ以外は値のまま。 */
  function compareVal(v, R){ return v != null && isMean_(R) ? toLevel(v, R) : v; }
  function toSym(v, R){ return v == null ? null : symbolOf(toLevel(v, R)); }

  function medianVal(a){
    if(!a.length) return null;
    const s = a.slice().sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m-1] + s[m]) / 2;   // 偶数個は中間（.5 を許す）
  }
  function modeVal(a){
    if(!a.length) return null;
    const c = {}; a.forEach(v => c[v] = (c[v] || 0) + 1);
    let best = 0; Object.keys(c).forEach(k => { if(c[k] > best) best = c[k]; });
    const tied = Object.keys(c).filter(k => c[k] === best).map(Number);
    return tied[tied.length - 1];
  }

  function meanVal(a){
    if(!a.length) return null;
    let t = 0; a.forEach(v => t += v);
    return t / a.length;
  }
  /* 最大と最小を1つずつ落としてから平均する。1回の突出や1回の落ち込みで
     代表値が動くのを抑える。3つ未満なら落とさない（落とすと何も残らない）。 */
  function trimmedMeanVal(a){
    if(a.length < 3) return meanVal(a);
    const s = a.slice().sort((x, y) => x - y);
    return meanVal(s.slice(1, s.length - 1));
  }

  /* 児童1人・単元1つ。rec は {No: 記号} の連想。 */
  function summarize(rec, u, R){
    R = R || Config.rule();
    const seq = [];
    for(let no = u.from; no <= u.to; no++) seq.push(rec[no] || null);

    const entered = seq.filter(Boolean);
    const off     = entered.filter(x => x === OFF).length;
    const skip    = entered.filter(x => x === SKIP).length;
    const vals    = entered.filter(x => !isMark(x)).map(valueOfSym);

    let scored = vals;
    if(!R.withD) scored = scored.filter(v => baseOf(v) !== "D");
    if(!R.withC) scored = scored.filter(v => baseOf(v) !== "C");

    let prov = null;
    if(scored.length){
      const late = () => scored.slice(-Math.max(1, Math.ceil(scored.length / R.late)));
      if(R.stat === "最高")               prov = Math.max.apply(null, scored);
      else if(R.stat === "最頻値")         prov = modeVal(scored);
      else if(R.stat === "全体の中央値")    prov = medianVal(scored);
      else if(R.stat === "平均値")         prov = meanVal(scored);
      else if(R.stat === "後半の平均値")    prov = meanVal(late());
      /* 順序尺度なので平均は本来取れない（D→C の幅と A+→A++ の幅が
         等しい保証がない）。それでも使うなら、外れ値に動かされにくい
         「最大最小を1ずつ落とした平均」のほうが実態に近い。 */
      else if(R.stat === "内側の平均値")    prov = trimmedMeanVal(scored);
      else {                                       // 既定：後半の中央値
        prov = medianVal(late());
      }
    }
    return {
      n: entered.length, total: u.to - u.from + 1, off: off, skip: skip,
      prov: prov,
      provSym: toSym(prov, R),
      all:  medianVal(scored),
      high: scored.length ? Math.max.apply(null, scored) : null,
      top:  vals.filter(isTopVal).length,
      c:    vals.filter(v => baseOf(v) === "C").length,
      d:    vals.filter(v => baseOf(v) === "D").length
    };
  }

  /* 評定への写像。記号は上振れしているので、A になるのは A+ 以上。
     しきい値（A下限・C上限）が壊れているときは null を返す——
     null との比較は必ず真になるので、そのまま評定すると全員が A になる。
     出さないほうが設定ミスに気づける。診断（diagnoseLines）もこの2つを見る。 */
  function rankOf(v, R){
    R = R || Config.rule();
    if(v == null || R.aFrom == null || R.cTo == null) return null;
    return v >= R.aFrom ? "A" : v <= R.cTo ? "C" : "B";
  }

  /* 学期のまとめに渡す、単元1つぶんの値。採用があればそれ、なければ仮値。
     平均で出す時は、仮値を端数のまま渡す（単元と学期で2回丸めない）。
     採用した記号が仮値と同じ時も端数を使う。採用を押しただけで評定が動かないように。
     教師が仮値と違う記号を採用した時は、その記号の値をそのまま使う。 */
  function settledValue(s, adopted, R){
    R = R || Config.rule();
    if(isMean_(R) && s.prov != null && (!adopted || adopted === s.provSym)) return s.prov;
    return valueOfSym(adopted || s.provSym);
  }

  /* 学期のまとめ。settled は settledValue の並び（評価しない単元は null）。
     記号のままでも受け取る。丸めるのはここの1回だけ。 */
  function termValue(settled, R){
    R = R || Config.rule();
    const vals = settled.map(x => typeof x === "number" ? x : valueOfSym(x)).filter(v => v != null);
    if(!vals.length) return {v: null, rank: null};
    let v;
    if(R.stat === "最頻値")           v = modeVal(vals);
    else if(R.stat === "最後の単元")    v = vals[vals.length - 1];
    else if(R.stat === "平均値")       v = toLevel(meanVal(vals), R);
    else if(R.stat === "内側の平均値")  v = toLevel(trimmedMeanVal(vals), R);
    else                             v = toLevel(medianVal(vals), R);
    return {v: v, rank: rankOf(v, R)};
  }

  /* 児童1人ぶんの記録を {No: 記号} にたたむ。Store.read の出力から作る。 */
  function foldRows(rows){
    const rec = {};
    rows.forEach(r => { if(r.sym) rec[r.no] = r.sym; });
    return rec;
  }

  /* 児童の画面に返す単元評価。
     「単元の評価をする」を押していない単元は値を返さない。押した後に返すのは
     確定シートの採用値で、ここで計算し直した仮値ではない。
     計算し直すと、押した後も転写を書き換えるたびに数字が動いてしまう。 */
  function unitsForStudent(subject, studentId, rows){
    const subj = Master.subject(subject);
    if(!subj) return [];
    const rec = foldRows(rows);
    const useGrowth = Config.showGrowth();
    const useRefl   = Config.showReflection();
    const refl = useRefl ? Meta.reflectionsFor(subject, studentId) : {};
    let prevVal = null;
    let bestVal = null;
    let ratedCount = 0;
    return subj.units.map(u => {
      const s = summarize(rec, u);
      const shown = u.rated && meetsRate_(s);
      const sym = shown ? Final.unitValue(subject, studentId, u.name) : null;
      const val = sym ? valueOfSym(sym) : null;
      let upSteps = 0, isBest = false;
      if(useGrowth && val != null){
        if(prevVal != null && val > prevVal) upSteps = val - prevVal;
        if(ratedCount >= 1 && (bestVal == null || val > bestVal)) isBest = true;
        if(bestVal == null || val > bestVal) bestVal = val;
        prevVal = val;
        ratedCount++;
      }
      return {
        name: u.name, from: u.from, to: u.to, c: u.c, term: u.term, rated: u.rated,
        n: s.n, total: s.total, off: s.off, skip: s.skip,
        /* 押すまでは値も「いちばん」も「突破の回数」も返さない。
           クライアントで隠すのではなく、そもそも渡さない。 */
        sym:  sym,
        high: shown ? s.high : null,
        top:  shown ? s.top  : null,
        upSteps: useGrowth ? upSteps : 0,
        isBest:  useGrowth ? isBest  : false,
        allDone: useGrowth ? (s.total > 0 && s.n >= s.total) : false,
        reflection: useRefl ? (refl[u.name] || "") : ""
      };
    });
  }

  return {medianVal, modeVal, meanVal, trimmedMeanVal,
          toLevel, toSym, compareVal, summarize, rankOf, settledValue, termValue, foldRows, unitsForStudent};
})();

/* ==================================================================
   Final — 確定シート。教師が採用した値だけが入る。仮値は入れない。
   列: 教科 / 児童ID / 種別 / 対象 / 値 / 確定時刻
================================================================== */
const Final = (function(){
  const SHEET = "確定";
  const COL = {subject:0, id:1, kind:2, target:3, value:4, at:5};

  function sheet(){ return sheetOf_(SHEET); }

  function all(){
    const sh = sheet(), last = sh ? sh.getLastRow() : 0;
    if(last < 2) return [];
    return sh.getRange(2, 1, last - 1, 6).getValues();
  }

  /* {教科|児童ID|種別|対象 → {row, value}} の索引。実行のあいだだけ持つ。
     これが無いと apiTermTable や exportTerm のように 児童 × 単元 で
     find を呼ぶところが、呼ぶたびシート全体を読み直して数十秒かかる。
     **1回読んで引ける形にする。** 書き込みは索引も一緒に直し、
     行の削除（番号がずれる）のときだけ索引ごと捨てる。 */
  let IDX_ = null, IDX_LAST_ = 0;   // 索引を作った・当て直した時点の最終行
  const KEY = "final_all", TTL = 300;
  const keyOf_ = (subject, studentId, kind, target) =>
    subject + "|" + studentId + "|" + kind + "|" + target;

  let IDX_YEAR_ = 0;                // 索引を作った時の PAST。過年度と今年度の索引を取り違えない
  function idx(){
    if(IDX_ && IDX_YEAR_ === PAST) return IDX_;
    IDX_ = {}; IDX_YEAR_ = PAST;
    const sh = sheet();
    IDX_LAST_ = sh ? sh.getLastRow() : 0;
    all().forEach((r, i) => {
      IDX_[keyOf_(r[COL.subject], r[COL.id], r[COL.kind], r[COL.target])] =
        {row: i + 2, value: String(r[COL.value])};
    });
    return IDX_;
  }

  /* 読むだけ（unitValue / termRank）は一時保存から引く。29人が一斉に開いても確定シートを読まない。
     書く時（set / setMany）はロックの中でシートの行番号を確かめる（idx） */
  function vals_(){ return kept_(KEY, loadVals_); }
  function loadVals_(){
    const m = {};
    all().forEach(r => { m[keyOf_(r[COL.subject], r[COL.id], r[COL.kind], r[COL.target])] = String(r[COL.value]); });
    try { cache_().put(KEY, JSON.stringify(m), TTL); } catch(e) {}
    return m;
  }
  function clearCache(){ IDX_ = null; dropKept_(KEY); }

  function find(subject, studentId, kind, target){
    return idx()[keyOf_(subject, studentId, kind, target)] || null;
  }

  function unitValue(subject, studentId, unitName){
    const v = vals_()[keyOf_(subject, studentId, "単元", unitName)];
    return v !== undefined ? v : null;
  }
  function termRank(subject, studentId, term){
    const v = vals_()[keyOf_(subject, studentId, "学期", term)];
    return v !== undefined ? v : null;
  }

  function set(subject, studentId, kind, target, value){
    const who = whoAmI();
    if(who.role !== "teacher") return {ok:false, why:"先生だけです"};
    /* 値の語彙はここで守る。単元はスケールの記号、学期は A/B/C の評定。
       外れた値が入ると読む側の検査で黙って落ち、壊れた行だけが残る。 */
    if(value !== null && value !== ""){
      const bad = (kind === "学期") ? ["A","B","C"].indexOf(value) < 0
                : (kind === "単元") ? valueOfSym(value) === null : false;
      if(bad) return {ok:false, why:"その値は置けません"};
    }
    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます"};
    try{
      const sh  = sheet();
      let hit = find(subject, studentId, kind, target);
      /* 索引はロックの外で作られていることがある（unitValue の下見など）。
         そのあいだに別のタブが行を消すと番号がずれ、他の児童の行を
         上書き・削除してしまう。**書く前にその行がまだ同じ鍵か確かめ、
         違えば読み直す。** 無かった鍵は、最終行が索引の時点から動いていたら
         （別のタブが足した・消した）読み直す。 */
      const k = keyOf_(subject, studentId, kind, target);
      const last = sh.getLastRow();
      const stale = hit
        ? (hit.row > last ||
           keyOf_.apply(null, sh.getRange(hit.row, 1, 1, 4).getValues()[0]) !== k)
        : (!!IDX_ && last !== IDX_LAST_);
      if(stale){ IDX_ = null; hit = find(subject, studentId, kind, target); }
      if(value === null || value === ""){
        if(hit){ deleteRowsSafe_(sh, hit.row, 1); clearCache(); }   // 行番号がずれる
        return {ok:true, value:null};
      }
      const row = [subject, studentId, kind, target, value, new Date()];
      if(hit){
        sh.getRange(hit.row, 1, 1, 6).setValues([row]);
        hit.value = String(value);                       // 索引も当て直す
      }else{
        const targetRow = sh.getLastRow() + 1;
        ensureRows_(sh, targetRow);
        sh.getRange(targetRow, 1, 1, 6).setValues([row]);
        IDX_LAST_ = targetRow;
        idx()[k] = {row: IDX_LAST_, value: String(value)};
      }
      dropKept_(KEY);
      return {ok:true, value:value};
    } finally { lock.releaseLock(); }
  }

  /* 複数件を1回のロック＋一括追記で保存する。
     29人分の「仮値をまとめて採用」や全単元一括採用を1〜2秒で終わらせる。 */
  function setMany(items){
    const who = whoAmI();
    if(who.role !== "teacher") return {ok:false, why:"先生だけです"};
    if(!items || !items.length) return {ok:true, put:0};

    for(let i = 0; i < items.length; i++){
      const it = items[i];
      if(it.value !== null && it.value !== ""){
        const bad = (it.kind === "学期") ? ["A","B","C"].indexOf(it.value) < 0
                  : (it.kind === "単元") ? valueOfSym(it.value) === null : false;
        if(bad) return {ok:false, why:"その値は置けません"};
      }
    }

    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます"};
    try{
      const sh   = sheet();
      IDX_ = null;                                      // ロック内で最新の索引を組み直す
      const map  = idx();
      const now  = new Date();
      const addRows = [];
      const addKeys = [];
      let put = 0;

      items.forEach(it => {
        const k = keyOf_(it.subject, it.studentId, it.kind, it.target);
        const hit = map[k];
        if(it.value === null || it.value === "") return; // setMany は採用専用（空は触らない）
        const row = [it.subject, it.studentId, it.kind, it.target, it.value, now];
        if(hit){
          sh.getRange(hit.row, 1, 1, 6).setValues([row]);
          hit.value = String(it.value);
        }else{
          addRows.push(row);
          addKeys.push({k: k, value: String(it.value)});
        }
        put++;
      });

      if(addRows.length){
        const startRow = sh.getLastRow() + 1;
        ensureRows_(sh, startRow + addRows.length - 1);
        sh.getRange(startRow, 1, addRows.length, 6).setValues(addRows);
        addKeys.forEach((ak, i) => {
          map[ak.k] = {row: startRow + i, value: ak.value};
        });
        IDX_LAST_ = startRow + addRows.length - 1;
      }
      if(put) dropKept_(KEY);
      return {ok:true, put:put};
    } finally { lock.releaseLock(); }
  }

  return {unitValue, termRank, set, setMany, find, clearCache};
})();

/* ==================================================================
   Meta — ふりかえり・調整理由メモ・授業見出し・一時ロック解除。
   「メモ」シートに縦持ちで保管する。シートが無ければ読み取りは空、
   初回書き込み時に自動作成するため、既存スプレッドシートのまま動く。
   列: 種別 / 教科 / 対象 / キー / 値 / 更新時刻
================================================================== */
const Meta = (function(){
  const SHEET = "メモ";
  const KEY   = "meta_all";
  const TTL   = 300;
  const HEAD  = ["種別", "教科", "対象", "キー", "値", "更新時刻"];

  function ensureSheet_(){
    const ss = SpreadsheetApp.getActive();
    let sh = ss.getSheetByName(SHEET);
    if(!sh){
      sh = ss.insertSheet(SHEET);
      sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD])
        .setFontWeight("bold").setBackground("#EFEDE8");
      sh.setFrozenRows(1);
    }
    return sh;
  }

  function all(){ return kept_(KEY, load_); }
  function load_(){
    const cs = cache_();
    const sh = sheetOf_(SHEET);
    let rows = [];
    if(sh && sh.getLastRow() >= 2){
      rows = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().map(r => [
        String(r[0] || ""), String(r[1] || ""), String(r[2] || ""),
        String(r[3] || ""), String(r[4] || ""), r[5] ? String(r[5]) : ""
      ]);
    }
    try { cs.put(KEY, JSON.stringify(rows), TTL); } catch(e) {}
    return rows;
  }

  function clearCache(){ dropKept_(KEY); }

  function set(kind, subject, target, key, value){
    const lock = LockService.getScriptLock();
    if(!lock.tryLock(20000)) return {ok:false, why:"こんでいます"};
    try{
      const sh   = ensureSheet_();
      const last = sh.getLastRow();
      const k0 = String(kind || ""), k1 = String(subject || ""),
            k2 = String(target || ""), k3 = String(key || "");
      const val = (value === null || value === undefined) ? "" : String(value).trim();
      let hit = 0;
      if(last >= 2){
        const v = sh.getRange(2, 1, last - 1, 4).getValues();
        for(let i = 0; i < v.length; i++){
          if(String(v[i][0]) === k0 && String(v[i][1]) === k1 &&
             String(v[i][2]) === k2 && String(v[i][3]) === k3){
            hit = i + 2; break;
          }
        }
      }
      if(!val){
        if(hit) deleteRowsSafe_(sh, hit, 1);
      }else{
        const row = [k0, k1, k2, k3, val, new Date()];
        if(hit) sh.getRange(hit, 1, 1, 6).setValues([row]);
        else { ensureRows_(sh, last + 1); sh.getRange(last + 1, 1, 1, 6).setValues([row]); }
      }
      clearCache();
      return {ok:true, value:val};
    } finally { lock.releaseLock(); }
  }

  function reflectionsFor(subject, studentId){
    const out = {};
    const sid = String(studentId || "");
    all().forEach(r => {
      if(r[0] === "ふりかえり" && r[1] === subject && r[2] === sid && r[4]) out[r[3]] = r[4];
    });
    return out;
  }

  function reflectionsOfUnit(subject, unitName){
    const out = {};
    all().forEach(r => {
      if(r[0] === "ふりかえり" && r[1] === subject && r[3] === unitName && r[4]) out[r[2]] = r[4];
    });
    return out;
  }

  function reasonsFor(subject, kindPrefix){
    const out = {};
    all().forEach(r => {
      if(r[0] === "調整理由" && r[1] === subject && r[4]){
        if(!kindPrefix || r[3].indexOf(kindPrefix) === 0){
          out[r[2] + "|" + r[3]] = r[4];
        }
      }
    });
    return out;
  }

  function lessonTitles(subject){
    const out = {};
    all().forEach(r => {
      if(r[0] === "授業見出し" && r[1] === subject && r[4]) out[r[3]] = r[4];
    });
    return out;
  }

  /* 一時ロック解除（補完タイム）。値は有効期限の ISO 文字列。 */
  function activeUnlocks(now){
    const atMs = (now || new Date()).getTime();
    const students = {}, units = {};
    all().forEach(r => {
      if(r[0] !== "解除" || !r[4]) return;
      const until = Date.parse(r[4]);
      if(isNaN(until) || until <= atMs) return;
      if(r[3] === "児童" && r[2]) students[r[2]] = r[4];
      else if(r[3].indexOf("単元:") === 0 && r[1]) units[r[1] + "|" + r[3].slice(3)] = r[4];
    });
    return {students: students, units: units};
  }

  function isUnlocked(subject, studentId, no, now){
    const u = activeUnlocks(now);
    if(studentId && u.students[String(studentId)]) return true;
    const unit = Master.unitOf(subject, no);
    if(unit && u.units[subject + "|" + unit.name]) return true;
    return false;
  }

  function isStudentUnlocked(studentId, now){
    return !!activeUnlocks(now).students[String(studentId || "")];
  }

  function isUnitUnlocked(subject, unitName, now){
    return !!activeUnlocks(now).units[subject + "|" + unitName];
  }

  return {
    all, set, clearCache,
    reflectionsFor, reflectionsOfUnit, reasonsFor, lessonTitles,
    activeUnlocks, isUnlocked, isStudentUnlocked, isUnitUnlocked
  };
})();
