/* 台帳：はじめから入っているアプリと、つながり。
   アプリを増やす・まとめる・やめる時は、この1つのファイルだけを直す（図・設定・状態の読み取りは、ここから作る）。
     app   id は一度決めたら変えない（先生ごとの設定が id で残っているため）。やめる時は行を消さずに gone を書く
             gone:true … 使わなくなった（図から消える） / gone:"css" … css にまとめた（つながりは css へ付け替わる）
           cell … 図の中の置き場 [横, 縦]（中心が [0, 0]）。書かなければ、つながる相手の近くの空きに自動で入る。
                  先生が「配置を変える」で動かした後は、先生の置き場が優先する
           kind … core=名簿のもと（黒いつやの板） / paste=縁に付く小さなノード（名簿・時間割を貼る所と、欠席を入れる所） / send=提出・連絡 / tie=人間関係・座席 / learn=学習・評価 / tool=道具（つながりが無ければ、盤の外の床に小さく置く。置き場は決めない） / out=外のしくみ
           beside … そのアプリから手で写す物の、置き場の小さなノード。盤の縁（edge＝e右 w左 n上 s下 と番号）に付き、相手のアプリは盤の外の離れ島に乗る。縁のどこに付くかは、先生が「配置を変える」で選ぶ
           shine … 見た目だけ、名簿のもとと同じ黒いつやの板にする（手で写すアプリの島をそろえる）
           short … 小さなノードの面に書く短い名前 / hue … その色。児童にあたる名簿と欠席は、似た暖かい色にする / mate … 2本の細い線で結ぶ、仲間のノード
           same … 同じウェブアプリの別の画面。URL とシートの登録を共有する
           page … 校務盤の中に入っているアプリ（src/server/Code.gs の HUB_PAGES の記号）。URLの登録は要らない。URLを登録すれば、そちらを開く
           read … 現状の読み方（src/server/read.gs の READERS）。書かなければ「ハブ連携」シートだけを読む
           solo … 学級ごとに別に設置するアプリ。登録した URL をほかの先生に渡す時に、自分の学級の物だと知らせる
           give … 校務盤に貼った名簿を配る相手（src/server/roster.gs の HUB_GIVE と同じ記号）。管理画面に、シートの URL の欄が出る
     feed  名簿の小さなノード（kind:"paste"）から名簿を受け取る（give のアプリは書かなくてもつながる）
     link  how … hand=先生が手で貼る / plan=まだ作っていない / auto=アプリどうしが自動で受け渡す
           「ハブ連携」シートに両方のアプリの記録があれば、how に関わらず auto として扱う
           seat … 校務盤が「いまの席」を届ける線（src/server/seat.gs の HUB_SEAT_TO と同じ相手）
           pull … b が a のシートを自分で読みに行く線。b の台帳（app_sheets）に a のシートがあれば「届いている」（src/feed.js の pullState）
           quiet … 盤に線を引かない（アプリを押した時の画面にだけ出す）
           path … 線の通り道。書かなければ自動で引く。片方でも置き場が変われば使わない */
var HUB_CATALOG = {
  apps: [
    { id: "css", name: "CSS", kind: "core" },
    { id: "ros", name: "名簿", kind: "paste", beside: "css", edge: "w3", hue: "#dcc692" },
    { id: "abs", name: "欠席を入れる", kind: "paste", edge: "w4", short: "欠席", mate: "ros", hue: "#ecab78" },
    { id: "hw", name: "宿題チェック", solo: true, give: true, kind: "send", cell: [-1, 0], read: "homework" },
    { id: "once", name: "提出物", kind: "send", cell: [-1, -1], same: "hw", read: "forms", memo: "名簿は、宿題チェックと共通です" },
    { id: "note", name: "ノート評価", solo: true, give: true, kind: "learn", cell: [0, 1], read: "notes" },
    { id: "base", name: "学習BASE", give: true, kind: "learn", cell: [1, 1], read: "stores" },
    { id: "soc", name: "人間関係分析", give: true, kind: "tie", cell: [1, 0], read: "survey", memo: "席替えと同じアプリです" },
    { id: "seat", name: "席替え", kind: "tie", cell: [0, 0], same: "soc" },
    { id: "grp", name: "グループ分け", kind: "tie", cell: [-1, 1], page: "grp", feed: true },
    { id: "plan", name: "週案", kind: "tool", shine: true },
    { id: "tt", name: "時間割", kind: "paste", beside: "plan", edge: "w1", hue: "#bdb6f2", memo: "次の登校日の連絡帳を作ります" },
    { id: "clock", name: "時計", kind: "tool", screen: "clock", page: "clock" },
    { id: "map", name: "配置図", kind: "tool" },
    { id: "print", name: "スライド印刷", kind: "tool", short: "印刷" },
  ],
  links: [
    {
      a: "css",
      b: "ros",
      what: "組の名簿",
      icons: ["paste"],
      how: "hand",
      note: "CSSの「名簿の管理」で「名簿をコピー」を押し、校務盤の「名簿」に貼ります",
    },
    {
      /* 出どころは CSS だが、盤の中では、CSS とつながるのは名簿だけに見せる（利用者の注文） */
      a: "ros",
      b: "seat",
      what: "配慮・離す組合せ",
      icons: ["care", "apart"],
      how: "hand",
      note: "CSSの「名簿をコピー」を押して、席替えに貼ります",
      quiet: true,
    },
    {
      a: "seat",
      b: "hw",
      what: "新しい席",
      icons: ["seat"],
      how: "auto",
      seat: true,
      note: "席を決めると、校務盤を開いている間に、宿題チェックの立体の座席へ届きます",
    },
    {
      a: "abs",
      b: "hw",
      what: "きょうの欠席",
      icons: ["absent"],
      how: "auto",
      day: true,
      note: "番号を押すと、宿題チェックの「欠席」に入ります",
    },
    {
      a: "abs",
      b: "grp",
      what: "きょうの欠席",
      icons: ["absent"],
      how: "auto",
      day: true,
      note: "グループ分けを開いた時に入ります。送るのは番号だけです",
    },
    {
      a: "tt",
      b: "hw",
      what: "登校日と休み",
      icons: ["cal"],
      how: "auto",
      day: true,
      note: "「時間割」の「登校日」で決めた日に、宿題チェックの係の画面と宿題の割り当てが従います",
    },
    {
      a: "plan",
      b: "tt",
      what: "1週間の時間割",
      icons: ["paste"],
      how: "hand",
      note: "週案の「時数集計表へコピー」で「5日まとめてコピー」を押し、「時間割」に貼ります",
    },
    {
      a: "hw",
      b: "tt",
      what: "次の登校日の宿題と範囲",
      icons: ["paste"],
      how: "auto",
      day: true,
      note: "次の登校日の連絡帳に入ります",
      quiet: true,
    },
    {
      /* 学習BASE が、宿題チェックのシートを読むだけ（learning-base の src/server/Submit.gs）。書き戻さない */
      a: "hw",
      b: "base",
      what: "提出の様子",
      icons: ["paste"],
      how: "auto",
      pull: true,
      note: "学習BASEの児童の画面「提出物を見る」に、本人の分だけが出ます",
    },
  ],
};
