/* ==================================================================
   flowcheck.js — 期末評定タブの自明導線を実測で確かめる。

     node apps/note-assessment/gas/scripts/flowcheck.js

   preview.js が書き出す教師画面（本物の画面とサーバコード）を開き、
   段階の切り替え・試算の開閉の各状態で次を測る（正本は
   sankisuguya-create/- の principles/self-evident-flow.md 5節）。

     主操作の数   見えている .btn:not(.ghost) が各状態で0か1
     位置の不変   入口の帯と、作業領域より下の評定表の左上が、全状態で同じ
     幅の組み替え 画面分割の幅（683px）でも入口の帯が横3列のまま
     強調の順     段階2で、未確認のボーダーがある間は「確かめる」、済んだら「採用」が主操作
     記録         段階・押せない物・採用が操作記録に残り、児童の名前とIDは入らない

   不合格が1件でもあれば終了コード1。
================================================================== */
const path = require("path"), fs = require("fs"), os = require("os");
const { execFileSync } = require("child_process");

let chromium;
const globalRoot = ()=>{ try { return execFileSync("npm", ["root","-g"]).toString().trim(); } catch(e){ return ""; } };
for(const where of [()=>"playwright", ()=>path.join(globalRoot(), "playwright"), ()=>"playwright-core"]){
  try { chromium = require(where()).chromium; break; } catch(e) {}
}
if(!chromium){ console.log("playwright が無いので測れない"); process.exit(2); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "flowcheck-"));
execFileSync("node", [path.join(__dirname, "preview.js"), "", "teacher"], {cwd: tmp, stdio: "ignore"});
const HTML = path.join(tmp, "teacher-preview.html");

const fails = [];
const check = (ok, msg) => { console.log((ok ? "合格 " : "不合格 ") + msg); if(!ok) fails.push(msg); };

async function openTerm(pg){
  await pg.goto("file://" + HTML);
  await pg.waitForTimeout(800);
  await pg.evaluate(()=>{
    const b = [...document.querySelectorAll("#tabs button")].find(x => /期末/.test(x.textContent));
    b.click();
  });
  await pg.waitForTimeout(600);
}

const snap = pg => pg.evaluate(()=>{
  const vis = el => el && el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden";
  const pos = el => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top + scrollY)]; };
  return {
    primary: [...document.querySelectorAll("#pane-term .btn:not(.ghost)")].filter(vis).map(b => b.textContent.trim()),
    pane2: ["reviewBorder","adoptRanks","goTermStep3"].map(id => pos(document.getElementById(id))),
    nodes: ["termStep1","termStep2","termStep3"].map(id => pos(document.getElementById(id))),
    table: pos(document.getElementById("termTbl")),
  };
});

(async()=>{
  const b = await chromium.launch(fs.existsSync("/opt/pw-browsers/chromium") ? {executablePath: "/opt/pw-browsers/chromium"} : {});
  const pg = await b.newPage({viewport: {width: 1366, height: 650}});
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await openTerm(pg);

  const states = [];
  const rec = async name => { await pg.waitForTimeout(400); states.push([name, await snap(pg)]); };
  await rec("段階1");
  await pg.click("#termHelpBtn"); await rec("段階1・？を開く");
  await pg.click("#termHelpBtn");
  await pg.click("#toggleSimBtn"); await rec("段階1・試算を開く");
  await pg.selectOption("#simA", {index: 0}); await pg.waitForTimeout(500); await rec("段階1・試算中");
  await pg.click("#simReset"); await pg.waitForTimeout(500); await rec("段階1・試算を戻す");
  await pg.evaluate(()=> document.getElementById("termStep3").click());      /* 押せない入口 */
  await pg.click("#termStep2"); await rec("段階2");
  const s2 = states[states.length - 1][1];
  await pg.click("#reviewBorder"); await rec("段階2・ボーダーを確認");
  const s2b = states[states.length - 1][1];
  /* ボーダーの1人を個別に変えてから、残りをまとめて採用する */
  const picked = await pg.evaluate(()=>{
    const sel = document.querySelector("#termTbl select.final");
    sel.value = sel.value === "A" ? "B" : "A";
    sel.dispatchEvent(new Event("change", {bubbles: true}));
    return {id: sel.dataset.id, v: sel.value};
  });
  await pg.waitForTimeout(300); await rec("段階2・個別に変更");
  await pg.click("#adoptRanks"); await pg.waitForTimeout(800); await rec("段階2・採用後");
  const s2c = states[states.length - 1][1];
  const kept = await pg.evaluate(id => ({v: document.querySelector('#termTbl select.final[data-id="' + id + '"]').value,
    rows: document.querySelectorAll("#termTbl tbody tr").length}), picked.id);
  await pg.click("#termStep3"); await rec("段階3");
  await pg.click("#termStep1"); await rec("段階1へ戻る");

  const base = states[0][1];
  for(const [name, s] of states){
    check(s.primary.length <= 1, `主操作は0か1：${name}（${s.primary.length}個 ${JSON.stringify(s.primary)}）`);
    check(JSON.stringify(s.nodes) === JSON.stringify(base.nodes), `入口の帯の位置が動かない：${name}`);
    check(JSON.stringify(s.table) === JSON.stringify(base.table),
          `評定表の位置が動かない：${name}（${base.table} → ${s.table}）`);
  }

  check(/ボーダー.*確認/.test(s2.primary[0]) && /採用/.test(s2b.primary[0]) && /出力/.test(s2c.primary[0]),
        `段階2の主操作が 確かめる→採用→出力 と移る（${[s2, s2b, s2c].map(s => s.primary[0]).join(" / ")}）`);
  check(JSON.stringify(s2.pane2) === JSON.stringify(s2b.pane2) && JSON.stringify(s2.pane2) === JSON.stringify(s2c.pane2),
        "段階2の3つのボタンの位置が動かない");
  check(kept.v === picked.v, "個別に変えた評定が、まとめて採用のあとも残る");
  check(kept.rows > 1, "採用のあとは全員が表に戻る（" + kept.rows + "行）");

  await pg.evaluate(()=> uSend()); await pg.waitForTimeout(200);
  const log = await pg.evaluate(()=> SH["操作記録"] || []);
  const names = log.slice(1).map(r => r[7]);
  check(["段階","押せない物","試算","ボーダーを確認","個別変更","採用"].every(n => names.includes(n)),
        "操作記録に残る：" + [...new Set(names)].join("・"));
  check(!/@|さくら|あおい|s\d\d/.test(JSON.stringify(log)), "操作記録に児童の名前・ID・メールが入らない");

  await pg.setViewportSize({width: 683, height: 650});
  await pg.waitForTimeout(300);
  const tops = await pg.evaluate(()=> ["termStep1","termStep2","termStep3"]
    .map(id => Math.round(document.getElementById(id).getBoundingClientRect().top)));
  check(tops[0] === tops[1] && tops[1] === tops[2], `画面分割の幅（683px）でも入口の帯が横3列（top=${tops}）`);


  /* 狭い幅でも、段階2の状態が変わる間に下の表が動かないこと */
  const pn = await b.newPage({viewport: {width: 683, height: 650}});
  pn.on("pageerror", e => errs.push(e.message));
  await openTerm(pn);
  const narrow = [await snap(pn)];
  for(const id of ["#termStep2", "#reviewBorder", "#adoptRanks", "#termStep3"]){
    await pn.click(id); await pn.waitForTimeout(600); narrow.push(await snap(pn));
  }
  check(narrow.every(s => s.table[1] === narrow[0].table[1]),
        "画面分割の幅でも評定表が跳ばない（" + narrow.map(s => s.table[1]) + "）");

  check(errs.length === 0, "ページのエラー0件 " + JSON.stringify(errs));
  await b.close();
  console.log(fails.length ? `\n不合格 ${fails.length}件` : "\nすべて合格");
  process.exit(fails.length ? 1 : 0);
})();
