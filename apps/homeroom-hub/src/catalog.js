/* 台帳：はじめから入っているアプリと、つながり。
   アプリを増やす・まとめる・やめる時は、この1つのファイルだけを直す（図・設定・状態の読み取りは、ここから作る）。
     app   id は一度決めたら変えない（先生ごとの設定が id で残っているため）。やめる時は行を消さずに gone を書く
             gone:true … 使わなくなった（図から消える） / gone:"css" … css にまとめた（つながりは css へ付け替わる）
           cell … 図の中の置き場 [横, 縦]（中心が [0, 0]、横2は段の細かい道具の列）。書かなければ、つながる相手の近くの空きに自動で入る。
                  先生が「配置を変える」で動かした後は、先生の置き場が優先する
           kind … core=中心 / send=提出・連絡 / tie=人間関係・座席 / learn=学習・評価 / tool=道具 / out=外のしくみ
           same … 同じウェブアプリの別の画面。URL とシートの登録を共有する
           page … 校務盤の中に入っているアプリ（src/server/Code.gs の HUB_PAGES の記号）。URLの登録は要らない。URLを登録すれば、そちらを開く
           read … 現状の読み方（src/server/read.gs の READERS）。書かなければ「ハブ連携」シートだけを読む
     link  how … hand=先生が手で貼る / plan=まだ作っていない / auto=アプリどうしが自動で受け渡す
           「ハブ連携」シートに両方のアプリの記録があれば、how に関わらず auto として扱う
           path … 線の通り道。書かなければ自動で引く。片方でも置き場が変われば使わない */
var HUB_CATALOG = {
  apps: [
    { id: "c4", name: "C4th", kind: "out", cell: [0, -1], icon: "c4" },
    { id: "css", name: "CSS", kind: "core", cell: [0, 0] },
    { id: "hw", name: "宿題チェック", kind: "send", cell: [-1, 0], read: "homework" },
    { id: "once", name: "提出物", kind: "send", cell: [-2, 0], same: "hw", read: "forms", memo: "名簿は、宿題チェックと共通です" },
    { id: "note", name: "ノート評価", kind: "learn", cell: [1, 0] },
    { id: "base", name: "学習BASE", kind: "learn", cell: [1, 1] },
    { id: "soc", name: "人間関係分析", kind: "tie", cell: [0, 1], memo: "席替えと同じアプリです" },
    { id: "seat", name: "席替え", kind: "tie", cell: [-1, 1], same: "soc", bondAt: 26 },
    { id: "grp", name: "グループ分け", kind: "tie", cell: [-1, -1], page: "grp" },
    { id: "plan", name: "週案", kind: "tool", cell: [2, 0] },
    { id: "clock", name: "時計", kind: "tool", cell: [2, 1], screen: "clock", page: "clock" },
    { id: "map", name: "配置図", kind: "tool", cell: [2, 2] },
    { id: "print", name: "スライド印刷", kind: "tool", cell: [2, 3] },
  ],
  links: [
    {
      a: "c4",
      b: "css",
      what: "名簿",
      icons: ["roster"],
      how: "hand",
      note: "C4thの名簿をコピーして、CSSに貼ります",
      path: [
        [0, -201],
        [0, -127],
      ],
    },
    {
      a: "css",
      b: "hw",
      what: "名簿とメール",
      icons: ["roster", "mail"],
      how: "plan",
      note: "配慮事項・住所・生年月日・事案は送りません",
      path: [
        [-127, 0],
        [-201, 0],
      ],
    },
    {
      a: "css",
      b: "note",
      what: "番号と氏名",
      icons: ["roster"],
      how: "plan",
      note: "メールは送りません",
      path: [
        [127, 0],
        [201, 0],
      ],
    },
    {
      a: "css",
      b: "base",
      what: "名簿とメール",
      icons: ["roster", "mail"],
      how: "plan",
      note: "配慮事項・住所・生年月日・事案は送りません",
      path: [
        [127, 54],
        [164, 54],
        [164, 285],
        [201, 285],
      ],
    },
    {
      a: "css",
      b: "seat",
      what: "配慮・離す組合せ",
      icons: ["care", "apart"],
      how: "hand",
      note: "CSSの「席替え用にコピー」を押して、席替えに貼ります",
      path: [
        [-127, 54],
        [-164, 54],
        [-164, 253],
        [-201, 253],
      ],
    },
    {
      a: "css",
      b: "grp",
      what: "名簿・離す組合せ",
      icons: ["roster", "apart"],
      how: "plan",
      note: "離す理由は送りません",
      path: [
        [-127, -54],
        [-164, -54],
        [-164, -285],
        [-201, -285],
      ],
    },
    {
      a: "soc",
      b: "css",
      what: "クラス替えの材料",
      icons: ["mix"],
      how: "plan",
      note: "3学期の終わりに使います",
      path: [
        [0, 201],
        [0, 127],
      ],
    },
    {
      a: "seat",
      b: "hw",
      what: "新しい席",
      icons: ["seat"],
      how: "hand",
      note: "席替えの「席」シートを写して、宿題チェックの座席に貼ります",
      path: [
        [-285, 201],
        [-285, 84],
      ],
    },
    {
      a: "hw",
      b: "grp",
      what: "きょうの欠席",
      icons: ["absent"],
      how: "plan",
      note: "送るのは番号だけです",
      path: [
        [-285, -84],
        [-285, -201],
      ],
    },
  ],
};
