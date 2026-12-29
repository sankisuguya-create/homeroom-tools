// 設定の正本。項目の名前・色・形・重み・学級数の上限はここだけで決める。
// 保存データの列は中立のキー（k1〜k9）だけで持ち、名前はここにしか書かない（開示請求への配慮。docs/design.md §4）。
(function (g) {
  'use strict';
  var CONFIG = {
    MAX_CLASSES: 99,  // 1学年の学級数：上限は設けない（利用者の判断）。値は保存の検査と、割り当て（Int8Array）に収める範囲として持つ
    CAP: 36,          // 1学級の人数の上限
    NAME_CHARS: 6,    // クラス分けのカードに出す名前の文字数（空白を含む）。全部は名前にカーソルで出る
    PAIR_TAGS: ['家庭希望', '担任判断', '前担任から', '事案による', '学年で協議', '管理職の判断'], // つける・離すの定型の理由
    // 離す・つけるの弱い形（lv:1）。離す・つけるは破ると違反、離したい・つけたいは破ると△（ほかの偏りと引き換えになる時だけ破る）
    PAIR_NAMES: { far: ['離す', '離したい'], near: ['つける', 'つけたい'], fix: ['組に固定', '組に固定'] },
    // 「？」の説明（0：離す・つける、1：離したい・つけたい）。持ち越し（決定で来年度の候補にする）は離す・つけるだけ
    PAIR_HELP: ['絶対に守る条件。次年度に引き継ぐ。事案や家庭の求めによる。', 'できれば守る条件。次年度に引き継がない。日常の観察による。'],
    // クラス分けテストの点数：満点と、学年で上位何割を「賢い」にするかの既定（年度・学年ごとに直せる）
    SCORE_DEF: { max: 100, top: 0.1 }, // top＝段の刻み（1段＝賢い）
    TIER_MAX: 10, // 段は10段まで（刻みが細かくても、下の方はまとめる）
    // 備考の定型の言葉（選ぶと備考の入力欄に入る）
    MEMO_PICKS: [
      { label: '発達特性', items: ['自閉症', '自閉傾向', 'ADHD傾向', 'LD傾向', '感覚過敏', 'こだわりが強い', '切り替えが苦手'] },
      { label: '性分', items: ['ぼーっとしている', '優しい', '世話焼き', 'おとなしい', '活発', '負けず嫌い', '気分の波がある', '人見知り', 'まじめ'] },
      { label: '身辺整理', items: ['忘れ物が多い', '提出物△', '整理整頓が苦手', '時間を守るのが苦手', '身支度に時間がかかる'] },
      { label: '家庭環境', items: ['母子家庭', '父子家庭', '祖父母が養育', '離婚調停中', '別居中', '再婚家庭', '里親・施設から通学', '保護者が多忙', '保護者と連絡が取りにくい', '保護者が日本語に不慣れ'] },
      { label: '対人', items: ['友達が少ない', '一人でいることが多い', '手が出やすい', '言葉がきつい', 'リーダー格', '頼まれると断れない'] }
    ],
    MAX_LEVEL: 2,     // 配慮項目の程度：0＝なし、1＝アイコン、2＝アイコン＋。max: 1 の項目（ア・身・通・賢・リ・運）は有無だけ

    // 配慮項目。good=1 は良い要素（カードの1段目・緑）。w は重みの既定段階（0なし〜3強）。既定：強＝学力・賢い・男女・旧学級／中＝問・欠・保・走／弱＝その他／無＝地区・身・ア
    // help：カーソルを合わせると出す説明［見出し, アイコン, アイコン＋］（max: 1 は［見出し, アイコン］）。side：カードの2段目の右（良い項目の下）に置く。ctx：経緯の文と事案の紐付けを持つ（角の窓で書く）。負担の項目の＋は「＋2つ分」ではなく、担任の負担が明確に増えることを表す
    ATTRS: [
      { k: 'k1', label: '学力しんどさ', s: '学', c: '#1E6FD9', t: '#FFFFFF', sh: 'square',   w: 3, heavy: 1, ctx: 1, max: 2, help: ['学力のしんどさ', '学習の遅れがある。', '遅れが大きい。個別の手立てがいつも要る。'] },
      { k: 'k2', label: '長欠・不登校傾向', s: '欠', c: '#1A1A1A', t: '#FFFFFF', sh: 'circle',   w: 2, heavy: 1, ctx: 1, max: 2, help: ['長欠・不登校傾向', '欠席・遅刻・早退が多い。', '長期欠席、または不登校。'] },
      { k: 'k3', label: '問題行動',     s: '問', c: '#D7263D', t: '#FFFFFF', sh: 'burst',    w: 2, heavy: 1, ctx: 1, max: 2, help: ['問題行動、トラブル', '多い。', 'とても多い。または深刻。'] },
      { k: 'k4', label: '保護者',       s: '保', c: '#F2C200', t: '#1A1A1A', sh: 'house',    w: 2, heavy: 1, ctx: 1, max: 2, help: ['保護者対応', '連絡・相談が多い。', '対応にとても時間がかかる。または関係づくりが難しい。'] },
      { k: 'k5', label: 'アレルギー',   s: 'ア', c: '#7B3FA0', t: '#FFFFFF', sh: 'octagon',  w: 0, max: 1, side: 1, help: ['アレルギー', '配慮の要るアレルギーがある（エピペンの所持を含む）。'] },
      { k: 'k6', label: '身体的配慮',   s: '身', c: '#7B3FA0', t: '#FFFFFF', sh: 'shield',   w: 0, max: 1, side: 1, help: ['身体的配慮', '体や健康の面で配慮が要る。'] },
      { k: 'k10', label: '通級・要支援', s: '通', c: '#7B3FA0', t: '#FFFFFF', sh: 'shell',    w: 1, max: 1, side: 1, help: ['通級・要支援', '通級や支援を受けている。'] },
      { k: 'k7', label: '賢い',         s: 'か', c: '#009E73', t: '#FFFFFF', sh: 'plain',    w: 3, good: 1, max: 1, help: ['賢い', '学力が高い。'] },
      { k: 'k8', label: 'リーダー',     s: 'リ', c: '#009E73', t: '#FFFFFF', sh: 'crown',    w: 1, good: 1, max: 1, help: ['リーダー', 'まとめる力がある。'] },
      { k: 'k9', label: '走力',         s: '走', c: '#009E73', t: '#FFFFFF', sh: 'para',     w: 2, good: 1, max: 1, help: ['走力（走る速さ）', '走るのが速い。'] }
    ],
    // 配慮項目以外の偏りの指標。w は重みの既定段階
    EXTRA: [
      { k: 'sex',  label: '男女',   s: '男女', w: 3 },
      { k: 'old',  label: '旧学級', s: '旧',   w: 3 },
      { k: 'area', label: '住所（町名）', s: '住所', w: 0 }, // 名簿の住所の町名ごとの人数を組でそろえる
      { k: 'inc',  label: '事案数', s: '事案', w: 1 },  // 0にすると案を作る条件に入れない
      { k: 'acad', label: '学力の段', s: '段', w: 2 }   // 点数・順位の2段から下（1段＝賢いは「賢い」の重み）を組ごとにそろえる
    ],
    // 段階 → 計算に使う重み
    LEVEL_W: [0, 1, 2.5, 5, 5],
    LEVEL_NAMES: ['無', '弱', '中', '強', '必'],
    MUST: 4,          // 「必」の段階：各組の人数を平均±1に収めることを必ず守る条件にする（重みは強と同じ）
    MUST_WARN: '「必」は必ず守る条件になります。ほかの条件（離す・つける・男女・負担の＋など）と両立できないと、案が条件を守れなかったり、ほかの偏りが大きくなったりします。必要な項目だけにしてください。',
    // 必ず守る条件（設定の枠でオン・オフ）
    HARD: [
      { k: 'far',  label: '離す' },
      { k: 'near', label: 'つける' },
      { k: 'fix',  label: '組に固定' },
      { k: 'heavy', label: '負担の＋を組に分ける' }, // heavy の項目の＋は、担任の負担が明確に増える印なので人数で分ける
      { k: 'cap',  label: '人数の上限' },
      { k: 'sex',  label: '男女の差±1' }
    ],
    // 旧学級の色：c＝左端の帯 t＝帯の文字 l＝カードの地。落ち着いた配色（◐で切り替え）では白地に統一し、広い面の4色塗りを避ける
    CLASS_COLORS: [
      { c: '#C84B5A', t: '#FFFFFF', l: '#FFFFFF' },
      { c: '#E5BE3B', t: '#1A1A1A', l: '#FFFFFF' },
      { c: '#1F69B8', t: '#FFFFFF', l: '#FFFFFF' },
      { c: '#5A9432', t: '#FFFFFF', l: '#FFFFFF' }
    ],
    // 高コントラスト配色：名簿・クラス分けの既定（特例。利用者の判断 2026-12）
    CLASS_COLORS_VIVID: [
      { c: '#D7263D', t: '#FFFFFF', l: '#FCE6E8' },
      { c: '#F2C200', t: '#1A1A1A', l: '#FFF5CC' },
      { c: '#1E6FD9', t: '#FFFFFF', l: '#E3EEFC' },
      { c: '#2E9E4F', t: '#FFFFFF', l: '#E2F3E7' }
    ],
    AREAS: ['東', '西', '南', '北'],
    INCIDENT_TYPES: ['いざこざ', '対人', '物損', 'いじめ', 'けが', '虞犯', 'その他'],
    INCIDENT_TYPE_HELP: {
      'いざこざ': '日常的な軽い口論や小競り合いなど。記録として残しますが、クラス分けの事案数には含めません。',
      '対人': '暴力・暴言・無視など、他者とのトラブル（いじめ以外の対人問題）。',
      '物損': '学校や他人の持ち物の破損・落書き・紛失など。',
      'いじめ': '相手が心身の苦痛を感じている行為（市教委への報告対象）。',
      'けが': '児童のけが・事故（安全管理・保護者連絡の記録）。',
      '虞犯': 'ぐはん：万引き・家出・喫煙・危険行為など、非行につながるおそれのある行為。',
      'その他': '上記に当てはまらない出来事や気になる言動の記録。'
    },
    TYPE_RUBY: { '虞犯': 'ぐはん' }, // 事案の種別のふりがな（画面で漢字の上に出す）
    // 事案の記録の時間帯（学校の時程）。設定で並びと名前を変えられる
    TIME_SLOTS: ['朝休み', '1校時', '2校時', '中休み', '3校時', '4校時', '給食', '昼休み', '掃除', '5校時', '6校時', '放課後'],
    // 記録の欄の定型文（右の「記入補助」に、選んでいる欄の分を出す。押すかドラッグで入る）
    // 欄：hk 発覚・kk 経緯・sd 指導・s2sd 指導の経過・vi 被害の様子・ha 加害の様子・kikan 関係機関
    // 文は各地の教育委員会のいじめ対応の手引き（聴き取りは複数の教員で個別に・食い違いは再確認・双方の保護者への連絡・
    // 謝罪は被害児童の意向を確かめて・解消は行為が止んで3か月）と、様式Ⅰの記入例をもとにした
    PHRASES: {
      hk: ['本人から担任に訴えがあった', '保護者から電話で相談があった', '保護者から連絡帳で訴えがあった', '他の児童から担任に報告があった', '担任が休み時間に現認した', '他の教職員が現認し、担任に伝えた', '生活アンケートの記述から分かった', '教育相談で本人が話した', '養護教諭が保健室で話を聞いて分かった'],
      kk: ['に悪口を言った', 'をからかった', 'を叩いた', 'を蹴った', 'の持ち物を隠した', 'の持ち物を壊した', 'を仲間外れにした', 'を無視した', 'についてSNSに書き込んだ', 'に金品を要求した', 'に嫌なことをさせた', '以前から同じようなことがあったと話した', '周りの児童も見ていた'],
      sd: ['複数の教員で、関係する児童から個別に聴き取りをした', '聴き取りの内容を突き合わせ、食い違う点を再度確かめた', 'いじめ対応チームを招集し、対応を協議した', '管理職に報告した', '学年の教員で情報を共有した', '加害児童に、行為の意味と相手の気持ちを考えさせる指導をした', '被害児童に、学校が守ることを伝えた', '被害児童の意向を確かめたうえで、加害児童が謝罪した', '被害児童の保護者に、事実と学校の対応を電話で伝えた', '加害児童の保護者に、事実と指導の内容を伝えた', '家庭でも話をしてもらうよう依頼した', '休み時間の見守りを強めた', '座席や班を配慮した', '今後も見守りを続けることを伝えた'],
      s2sd: ['被害児童から、その後の様子を聴き取った', '加害児童に、その後の様子を確かめた', 'いじめ対応チームで経過を確かめた', '行為が止んでいることを確かめた', '行為が止んでから3か月、見守りを続けている', '双方の保護者に経過を伝えた', '加害児童に再度指導した'],
      vi: ['元気に登校している', '学級で落ち着いて過ごしている', '加害児童とも普段どおり関わっている', '心身の苦痛は感じていないと話している', 'まだ不安を感じていると話している', '保護者は学校の対応を了承している', '保護者は今後の見守りを希望している'],
      ha: ['反省していると話している', '被害児童に謝罪した', '同じことはしないと約束した', 'その後、同じような行為は見られない', '保護者は家庭でも指導したと話している', '保護者が、被害児童の保護者に謝罪の意向を示した'],
      kikan: ['スクールカウンセラーと面談した', 'スクールソーシャルワーカーと連携した', '子ども家庭センターに相談した', '少年サポートセンターにつないだ', '警察に相談した', '医療機関を受診した', '関係機関との連携はなし']
    },
    // 指導の欄の「よくある手順」（チェックすると、その文の行ができる）。保護者への連絡が無いまま登録すると一度だけ知らせる
    SD_STEPS: ['複数の教員で、関係する児童から個別に聴き取りをした', '管理職に報告した', 'いじめ対応チームを招集し、対応を協議した', '被害児童の保護者に、事実と学校の対応を電話で伝えた', '加害児童の保護者に、事実と指導の内容を伝えた'],
    // 事案の対応の状況（事案カードの右に出す）。既定は「対応中」
    STATUS: [{ k: 'open', label: '対応中' }, { k: 'watch', label: '経過観察' }, { k: 'closed', label: '解消' }], // 「指導済み」（done）はやめた。以前の値は経過観察として読む（report.js）
    // いじめの解消を確かめる時期：行為が止んで3か月（国の基本方針の目安）。「まだ続ける」を選んだら1か月後にまた知らせる。
    // 止んだ日が無い「経過観察」は、発生がこの日より後の事案だけを知らせる（それより前の古い事案を一度に並べない。利用者の判断 2026-12-22）
    CLOSE_MONTHS: 3, CLOSE_AGAIN: 1, CLOSE_FROM: '2026-04-01',
    // いじめの報告の段階。簡易→様式Ⅰ→様式Ⅱ→重大事態の順に、同じ色相で濃くする（文字でも段階を書く）
    BULLY_LEVELS: [
      { k: 'light', label: '簡易', c: '#F6D3CC', t: '#5A1A10' },
      { k: 'f1', label: '様式Ⅰ', c: '#E58A76', t: '#3A0E06' },
      { k: 'f2', label: '様式Ⅱ', c: '#C0392B', t: '#FFFFFF' },
      { k: 'grave', label: '重大事態', c: '#6E1208', t: '#FFFFFF' }
    ],
    // ===== 市教委への報告書（いじめ認知報告書）=====
    // 選択肢と文言は様式（R08）の入力規則と同じ。様式が変わったらここと REPORT のセルの番地を直す
    FOUND_LIST: ['学級担任が発見した', '学級担任以外の教職員が発見した', '養護教諭が発見した', 'スクールカウンセラー等の相談員が発見した', 'アンケート調査など学校の取組により発見した', '本人からの訴え', '当該児童生徒（本人）の保護者からの訴え', '児童生徒（本人を除く。）からの情報', '保護者（本人の保護者を除く。）からの情報', '地域の住民からの情報', '学校以外の関係機関（相談機関を含む。）からの情報', 'その他（匿名の投書など）'],
    // いじめの態様（複数選択）。cell は ○ を書くセル
    MODES: [
      { t: '冷やかし・からかい・悪口や脅し文句、嫌なことを言われる', cell: 'B22' },
      { t: '仲間外れ、集団による無視をされる', cell: 'H22' },
      { t: '軽くぶつかられたり、遊ぶふりをしてたたかれたり、蹴られたりする', cell: 'B23' },
      { t: 'ひどくぶつかられたりたたかれたり、蹴られたりする', cell: 'H23' },
      { t: '金品をたかられる', cell: 'B24' },
      { t: '金品を隠されたり、盗まれたり、壊されたり、捨てられたりする', cell: 'H24' },
      { t: '嫌なことや恥ずかしいこと、危険なことをされたり、させられたりする', cell: 'B25' },
      { t: 'パソコンや携帯電話等で、ひぼう・中傷や嫌なことをされる', cell: 'H25' },
      { t: '性的な嫌がらせや性的な行為をされる', note: '卑猥なことを言われる、身体を触られる、性的な動画・画像を撮影・送信されるなど', cell: 'B26' },
      { t: 'その他', cell: 'I26' }
    ],
    // 様式のシート名と、書くセルの番地。head は3つの様式で共通の頭の部分
    REPORT: {
      sheets: { light: '簡易報告書', f1: '様式Ⅰ', f2: '様式Ⅱ' },
      names: { light: '簡易報告書', f1: '様式Ⅰ', f2: '様式Ⅱ' },
      head: { school: 'B4', era: 'C5', month: 'E5', day: 'G5', wday: 'I5', victim: 6 }, // victim：被害の児童の行（学年B・組D・性別G・ふりがなI、名前は次の行のI）
      harmRows: [8, 10, 12, 14, 16, 18], harmMore: 'B20', // 加害の児童（簡易・様式Ⅰ）。7人目からは人数だけ
      found: 'B21', modeOther: 'K26',
      f1: { gaiyou: 'B27' },
      f2: { shido: 'B8', victim: 'B26', harm: 'B32', kikan: 'B38' }
    },
    TEACHER_DOMAIN: 'edu.nishi.or.jp',
    // 児童のアカウント（数字8桁@kyoiku.edu.nishi.or.jp）。教員のドメインの末尾と重なるので、別に名指しして必ず断る
    STUDENT_DOMAIN: 'kyoiku.edu.nishi.or.jp'
  };

  // 定型文と指導の手順は、文の終わりに句点を付けて持つ（入れたまま文として終わる）
  (function () {
    var end = function (t) { return /[。！？]$/.test(t) ? t : t + '。'; };
    Object.keys(CONFIG.PHRASES).forEach(function (k) { if (k !== 'kikan') CONFIG.PHRASES[k] = CONFIG.PHRASES[k].map(end); });
    CONFIG.SD_STEPS = CONFIG.SD_STEPS.map(end);
  })();

  // 年度の境目は4/1。年度に関わる値はすべてこの関数から出す（principles/roster-year-transition.md §1）
  CONFIG.fiscalYear = function (date) {
    var d = date || new Date();
    return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  };
  CONFIG.fiscalYearOfIso = function (iso) {
    var p = String(iso).split('-');
    var y = +p[0], m = +p[1];
    return m >= 4 ? y : y - 1;
  };

  // 新しい組（クラス分けの枠）の名前。番号は決定の後に別の操作で決める（それまでは A組＝1組 の仮）
  // 兄弟：[{ r: 続柄, g: 学年（0＝未就学、1〜6、7〜9＝中1〜3、10＝高校以上）, n: 名前（任意） }]。決定で来年度に写す時は学年を1つ上げる
  CONFIG.SIB_REL = ['兄', '姉', '弟', '妹'];
  CONFIG.SIB_GRADES = [[0, '未就学'], [1, '1年'], [2, '2年'], [3, '3年'], [4, '4年'], [5, '5年'], [6, '6年'], [7, '中1'], [8, '中2'], [9, '中3'], [10, '高校以上']];
  CONFIG.normSibs = function (list) {
    if (typeof list === 'string') { try { list = JSON.parse(list || '[]'); } catch (e) { list = []; } }
    return (Array.isArray(list) ? list : []).slice(0, 8).map(function (x) {
      var g = Math.floor(+(x && x.g)); if (!(g >= 0 && g <= 10)) g = 0;
      var o = { r: CONFIG.SIB_REL.indexOf(x && x.r) >= 0 ? x.r : '兄', g: g, n: String((x && x.n) || '').replace(/[<>&"'`]/g, '').trim().slice(0, 20) };
      if (x && x.id && /^[A-Za-z0-9_-]{1,20}$/.test(String(x.id))) o.id = String(x.id); // 名簿の兄弟の児童ID（学年は名簿から読むので、年度が替われば自動で上がる）
      return o;
    });
  };
  // 兄弟1人ずつの「5年 会田さとる」（続柄は出さない。利用者の判断）。名簿の備考の2行目に1人1つの丸い札で出す
  CONFIG.sibItems = function (list) {
    return CONFIG.normSibs(list).map(function (x) { var gl = CONFIG.SIB_GRADES.filter(function (q) { return q[0] === x.g; })[0]; return (gl ? gl[1] : '') + (x.n ? ' ' + x.n : ''); });
  };
  CONFIG.sibText = function (list) { return CONFIG.sibItems(list).join('、'); };
  // 対の種類の名前（離す・離したい・つける・つけたい・組に固定）
  CONFIG.pairName = function (p) { var n = CONFIG.PAIR_NAMES[p.t] || ['', '']; return n[p.t !== 'fix' && (p.lv | 0) ? 1 : 0]; };
  CONFIG.nextSibs = function (list) { return CONFIG.normSibs(list).map(function (x) { var o = { r: x.r, g: x.g > 0 ? Math.min(10, x.g + 1) : 0, n: x.n }; if (x.id) o.id = x.id; return o; }); };
  // 家庭：在校の児童（1〜6年）を、兄弟の欄でつないで1家庭にまとめる。家庭数は、いちばん下の学年の児童（rep）で1と数える（画面とサーバーで同じ規則）
  // list：[{ id, name, grade, cls, no, sib }]。片方の欄だけに書いてあってもつながる。名簿にいない兄弟（転出した児童など）は数えない
  // check：1〜6年の兄弟と書いてあるのに、名簿の児童と結び付かない欄（{ id, g, n }）。人が確かめる
  CONFIG.families = function (list) {
    var at = {}, par = {}, byG = {}, byN = {}, check = [], rep = {}, root = {}, best = {};
    var norm = function (s) { return String(s || '').replace(/[\s　]/g, ''); }, sur = function (s) { return String(s || '').trim().split(/[\s　]+/)[0]; };
    var find = function (x) { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    var join = function (a, b) { par[find(a)] = find(b); };
    list.forEach(function (k) {
      if (!(k.grade >= 1 && k.grade <= 6)) return;
      at[k.id] = k; par[k.id] = k.id;
      var n = norm(k.name); (byG[k.grade + ':' + n] = byG[k.grade + ':' + n] || []).push(k.id); (byN[n] = byN[n] || []).push(k.id);
    });
    Object.keys(at).forEach(function (id) {
      var k = at[id];
      (k.sib || []).forEach(function (s) {
        if (s.id === id) return;
        if (s.id && at[s.id]) { join(id, s.id); return; }
        if (s.id && !CONFIG.isTempId(s.id)) return; // 結び付いていた児童が今の名簿にいない＝転出した
        var n = norm(s.n), hit = [];
        if (n) hit = s.id ? byN[n] || [] : byG[s.g + ':' + n] || byG[s.g + ':' + norm(sur(k.name)) + n] || []; // 仮の番号だった兄弟は、学年が進んでいても名前で探す。名だけの記入は本人の姓を付けて探す
        hit = hit.filter(function (x) { return x !== id; });
        if (hit.length === 1) join(id, hit[0]);
        else if (!s.id && s.g >= 1 && s.g <= 6) check.push({ id: id, g: s.g, n: s.n || '' });
      });
    });
    var pos = function (k) { return -k.grade * 1e6 + (k.cls + 1) * 1e3 + (+k.no || 0); }; // 学年が下の児童。同じ学年（双子）は組・番号が後の児童
    Object.keys(at).forEach(function (id) { var r = find(id); if (!best[r] || pos(at[id]) > pos(at[best[r]])) best[r] = id; });
    Object.keys(at).forEach(function (id) { root[id] = best[find(id)]; });
    Object.keys(best).forEach(function (r) { rep[best[r]] = 1; });
    return { rep: rep, root: root, check: check };
  };
  // 探す時の比べ方：ひらがな・カタカナ・半角カタカナ、全角・半角、大文字・小文字、空白の違いをそろえる（名簿のよみは、学校によってカタカナで入っている）
  CONFIG.searchKey = function (s) {
    return String(s || '').normalize('NFKC').toLowerCase().replace(/\s/g, '').replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  };
  // 名前かよみに q が含まれるか
  CONFIG.kidHit = function (k, q) { var t = CONFIG.searchKey(q); return !!t && (CONFIG.searchKey(k.name).indexOf(t) >= 0 || CONFIG.searchKey(k.kana).indexOf(t) >= 0); };
  // 住所の比べ方：全角・半角、空白、横棒の種類、「丁目・番地・番・号」の違いをそろえる
  CONFIG.addrKey = function (s) {
    return String(s || '').normalize('NFKC').replace(/\s/g, '').replace(/[‐-―−ー]/g, '-').replace(/(\d)(?:丁目|番地の?|番|号|の)(?=\d)/g, '$1-').replace(/(\d)(?:番地|番|号)(?!\d)/g, '$1');
  };
  // 兄弟の候補（名簿の備考の窓）：全校の児童 [{ id, name, kana, male, grade, cls, addr }]。住所そのものは渡さず、同じ住所の児童に同じ番号 h を付ける。番地（数字）の無い住所は比べない
  CONFIG.sibKids = function (list) {
    var n = {}, no = {}, c = 0, key = list.map(function (k) { var a = CONFIG.addrKey(k.addr); return /\d/.test(a) ? a : ''; });
    key.forEach(function (a) { if (a) n[a] = (n[a] || 0) + 1; });
    return list.map(function (k, i) {
      var o = { id: k.id, name: k.name, kana: k.kana, male: k.male, grade: k.grade, cls: k.cls }, a = key[i];
      if (a && n[a] > 1) o.h = no[a] = no[a] || ++c;
      return o;
    });
  };
  // 候補を選ぶ：打っていない時は同じ住所の児童、いなければ同じ姓の児童。打った時は名前・よみの一部で全校から探し、同じ住所・同じ姓を先に。
  // self：{ id, name }、skip：もう兄弟に入れた児童ID、disp：外字を画面の字に直す関数。返り値の same は同じ住所の印
  CONFIG.sibHits = function (list, self, q, skip, disp) {
    var norm = CONFIG.searchKey;
    var sur = function (s) { var p = String(s || '').trim().split(/\s+/); return p.length > 1 ? norm(p[0]) : ''; };
    var me = list.filter(function (k) { return k.id === self.id; })[0] || {}, my = sur(disp(self.name)), t = norm(q);
    var l = list.filter(function (k) { return k.id !== self.id; }).map(function (k) { return { k: k, same: !!me.h && k.h === me.h, sur: !!my && sur(disp(k.name)) === my }; });
    if (t) l = l.filter(function (x) { return norm(disp(x.k.name)).indexOf(t) >= 0 || norm(x.k.kana).indexOf(t) >= 0; });
    else { var home = l.filter(function (x) { return x.same; }); l = home.length ? home : l.filter(function (x) { return x.sur; }); }
    var rank = function (x) { return (x.same ? 0 : 2) + (x.sur ? 0 : 1); };
    return l.filter(function (x) { return skip.indexOf(x.k.id) < 0; }).sort(function (a, b) { return rank(a) - rank(b) || a.k.grade - b.k.grade || a.k.cls - b.k.cls || (a.k.kana || '').localeCompare(b.k.kana || '', 'ja'); });
  };
  CONFIG.pairKey = function (a, b) { return [String(a), String(b)].sort().join(':'); };
  // 双子かもしれない児童：同じ学年・別の組・同じ姓で、まだ兄弟としてつながっていない児童を、学年と姓でまとめる（校務システムの名簿には双子が載らないため、人が確かめる）
  // list：[{ id, name, grade, cls, no, addr }]、root：families の root、done：「双子でない」と確かめた2人の印 { 'id:id': 1 }
  // 返り値：[{ g, sur, ids, same }]。same＝まとまりの中のほかの児童と同じ住所の児童。同じ住所のいるまとまりを先に
  CONFIG.twinChecks = function (list, root, done) {
    var by = {}, h = {}, out = [];
    CONFIG.sibKids(list).forEach(function (k) { if (k.h) h[k.id] = k.h; });
    list.forEach(function (k) {
      var p = String(k.name || '').trim().split(/[\s　]+/); if (p.length < 2 || !(k.grade >= 1 && k.grade <= 6)) return; // 姓と名が分かれていない名前は、姓が決まらない
      var key = k.grade + ':' + p[0].normalize('NFKC'); (by[key] = by[key] || { g: k.grade, sur: p[0], l: [] }).l.push(k);
    });
    Object.keys(by).forEach(function (key) {
      var b = by[key], open = {}, same = {};
      b.l.forEach(function (x, i) { b.l.slice(i + 1).forEach(function (y) {
        if (x.cls === y.cls || root[x.id] === root[y.id] || done[CONFIG.pairKey(x.id, y.id)]) return;
        open[x.id] = open[y.id] = 1; if (h[x.id] && h[x.id] === h[y.id]) same[x.id] = same[y.id] = 1;
      }); });
      var ids = b.l.filter(function (k) { return open[k.id]; }).sort(function (p, q) { return p.cls - q.cls || p.no - q.no; }).map(function (k) { return k.id; });
      if (ids.length) out.push({ g: b.g, sur: b.sur, ids: ids, same: ids.filter(function (id) { return same[id]; }) });
    });
    return out.sort(function (a, b) { return !!b.same.length - !!a.same.length || a.g - b.g || a.sur.localeCompare(b.sur, 'ja'); });
  };
  // 双子の上下が分からない時（転入したばかり）の仮の決め方：よみのあいうえお順で早い方を兄・姉とする。a が上なら true。{ id, name, kana }
  CONFIG.twinOlder = function (a, b) {
    var f = function (s) { return String(s || '').replace(/[\s　]/g, '').replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }); };
    var k = f(a.kana) && f(b.kana) ? 'kana' : 'name', x = f(a[k]), y = f(b[k]); // どちらかによみが無ければ名前で比べる
    return x === y ? String(a.id) < String(b.id) : x.localeCompare(y, 'ja') < 0;
  };
  // 続柄だけを上・下に替える（性別はそのまま）
  CONFIG.sibRel = function (older, male) { return older ? (male ? '兄' : '姉') : (male ? '弟' : '妹'); };
  // 転出入の予約を動かす時（1日2回、混まない時間）。時刻のきっかけは指定の時（じ）の中のどこかで動く
  CONFIG.RESERVE_SLOTS = { am: { h: '05', label: '朝（5時台）' }, pm: { h: '20', label: '夜（20時台）' } };
  // 家庭環境：備考の文から、定型の言葉（MEMO_PICKS の「家庭環境」）を拾う（個人票の印刷で、備考の欄の下にまとめて出す）
  CONFIG.familyWords = function (memo) {
    var grp = CONFIG.MEMO_PICKS.filter(function (gp) { return gp.label === '家庭環境'; })[0], m = String(memo || '');
    return grp ? grp.items.filter(function (w) { return m.indexOf(w) >= 0; }) : [];
  };
  CONFIG.newClass = function (k) { return String.fromCharCode(65 + k) + '組'; };

  // 卒業・転出の後に残す年数。既定は5年度（利用者の方針）。
  // 事案に関わった児童は別の年数（incKeepYears）で、3〜30年度から管理者が設定で選ぶ。既定は5年度。
  // 年数の正本は教育委員会の文書管理規程で、未確認のため設定にした（利用者の判断 2026-12。docs/design.md §4）
  CONFIG.KEEP_YEARS_DEFAULT = 5;
  CONFIG.INC_KEEP_DEFAULT = 5;
  CONFIG.INC_KEEP_MIN = 3;
  CONFIG.INC_KEEP_MAX = 30;
  // 設定の値を3〜30に収める（空・読めない値は既定）
  CONFIG.incKeep = function (v) {
    if (v == null || v === '' || isNaN(+v)) return CONFIG.INC_KEEP_DEFAULT;
    return Math.max(CONFIG.INC_KEEP_MIN, Math.min(CONFIG.INC_KEEP_MAX, Math.round(+v)));
  };
  // 最後に名簿にいた年度 lastFy の児童を、今年度 FY に消してよいか。事案に関わった児童は、一般の年数と事案の年数の長い方
  CONFIG.purgeable = function (lastFy, FY, keep, hasIncident, incKeep) {
    return FY > lastFy + (hasIncident ? Math.max(keep, CONFIG.incKeep(incKeep)) : keep);
  };

  // 端末の判定（仮実装）：ブラウザが自己申告する値から、登録してよい種類かを決める。画面とサーバーで同じ規則
  // 校務の端末（ChromeOS・Windows）だけ。携帯電話は「PC版サイトを表示」でも、iPhone/iPad は Mac のふり（タッチ点数で見分ける）、Android は Linux のふりになるので弾ける
  // 画面の大きさは使わない（表示の拡大で校務の端末も小さく出る。tools/device-probe/README.md）
  CONFIG.DEVICE_OS = ['ChromeOS', 'Windows'];
  CONFIG.deviceInfo = function (nav, scr) {
    var ua = String(nav.userAgent || ''), d = nav.userAgentData || null, tp = +nav.maxTouchPoints || 0;
    var os = /CrOS/.test(ua) ? 'ChromeOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? (tp > 0 ? 'iPadOS' : 'macOS') : /Linux/.test(ua) ? 'Linux' : '不明';
    return { os: os, mobile: d ? !!d.mobile : /Mobi/.test(ua), touch: tp, screen: scr ? scr.width + '×' + scr.height : '' };
  };
  CONFIG.deviceVerdict = function (info, allowOs) {
    var why = [];
    if (!info || (allowOs || CONFIG.DEVICE_OS).indexOf(String(info.os)) < 0) why.push('OS が ' + (info ? info.os : '不明'));
    if (info && info.mobile) why.push('携帯向けのブラウザ');
    return { ok: !why.length, why: why };
  };

  // 学年の呼び名。0 は新1年（来年度に入学する児童。今年度の0学年として持ち、決定で来年度の1年になる）
  CONFIG.GRADES = [0, 1, 2, 3, 4, 5, 6];
  CONFIG.gradeLabel = function (g) { return +g === 0 ? '新1年' : g + '年'; };
  // 新1年の仮の児童ID（入学前で8桁の番号が無い）。N＋年度＋3桁。入学後に8桁の番号を貼ると、名前とよみで照らして付け替える
  // 仮の児童ID：新1年・名簿の転入の N＋年度＋3桁と、転入予定の T＋年度＋3桁。どちらも本来の児童IDの名簿を貼ると名前で照らして付け替える
  CONFIG.isTempId = function (id) { return /^[NT]\d{7}$/.test(String(id)); };
  // 児童ID：英数字（と - _）20文字まで。学校のメールの番号（8桁）が多いが、桁数は決めない（利用者の判断 2026-11）
  CONFIG.isKidId = function (id) { return /^[A-Za-z0-9_-]{1,20}$/.test(String(id)); };

  // 児童のメール：8桁の番号＋「@」＋児童のドメイン。番号だけでも、全体でも受け取り、いつも全体の形で返す。どちらでもなければ空
  // （教員のアドレスや、先頭の0が落ちて7桁になった番号を、児童のメールとして覚えない）
  CONFIG.kidMail = function (v) {
    var s = String(v == null ? '' : v).normalize('NFKC').replace(/\s/g, '').toLowerCase(), m = s.match(/^(\d{8})(?:@(.+))?$/);
    return m && (!m[2] || m[2] === CONFIG.STUDENT_DOMAIN) ? m[1] + '@' + CONFIG.STUDENT_DOMAIN : '';
  };

  // 目安箱：送る前に、個人を指す語が入っていないかを調べる（名簿の名前、8桁の番号、仮の番号、メール）。見つかった語を返す
  // 名前は「姓名」「姓」「名」で照らす。短い語の取り違えを減らすため、漢字を含む語は2文字以上、かなだけの語は3文字以上
  CONFIG.piiHits = function (text, names, ids) {
    var t = String(text || ''), flat = t.replace(/[\s　]/g, ''), hits = {};
    (ids || []).forEach(function (id) { id = String(id); if (id.length >= 4 && t.indexOf(id) >= 0) hits[id] = 1; }); // 名簿の児童ID（8桁でないものも）
    (t.match(/\d{8}|N\d{7}|[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []).forEach(function (w) { hits[w] = 1; });
    var ok = function (w) { return /[一-龥々]/.test(w) ? w.length >= 2 : w.length >= 3; };
    (names || []).forEach(function (n) {
      var parts = String(n || '').trim().split(/[\s　]+/).filter(Boolean), full = parts.join('');
      [full].concat(parts.length > 1 ? parts : []).forEach(function (w) { if (w && ok(w) && flat.indexOf(w) >= 0) hits[w] = 1; });
    });
    return Object.keys(hits);
  };

  g.CONFIG = CONFIG;
})(typeof globalThis !== 'undefined' ? globalThis : this);
