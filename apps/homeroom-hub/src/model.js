/* 台帳（catalog.js）と、先生の登録（ユーザーのプロパティ）を合わせて、図に出すアプリとつながりを決める。画面に触らない。
   先生の登録 saved = { id: { st, into, url, sheet, name, kind, links:[{to,dir,what}], at } }（at … 足した時に決めた置き場）
   先生の配置 board = { area:[左,右,上,下], at:{ id:[横,縦] } }
     st … ""=使う / "rest"=しまう / "into"=ほかのアプリにまとめた（into がまとめた先） */
var HubModel = (function () {
  function own(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  /* 右の列の段を細かくする前の、はじめの場所 */
  var OLD = { clock: "2,1", map: "2,2", print: "2,3" };
  function build(catalog, saved, board) {
    saved = saved || {};
    var seats = (board && board.at) || {};
    var all = {},
      order = [],
      went = {},
      away = [];
    function add(a, custom) {
      var s = own(saved, a.id) ? saved[a.id] : {};
      all[a.id] = {
        id: a.id,
        name: a.name,
        kind: a.kind || "tool",
        cell: a.cell || null,
        spot: a.id /* だれの席に座っているか。先生の配置は、席の名前で覚える */,
        same: a.same || "",
        beside: a.beside || "",
        edge0: a.edge,
        short: a.short || "",
        hue: a.hue || "",
        shine: !!a.shine,
        mate: a.mate || "",
        read: a.read || "",
        give: !!a.give,
        feed: !!(a.give || a.feed),
        icon: a.icon || "",
        memo: a.memo || "",
        screen: a.screen || "",
        page: a.page || "",
        inner: !s.url && !!a.url /* 校務盤の中に入っているアプリを開く */,
        custom: !!custom,
        url: s.url || a.url || "",
        sheet: s.sheet || "",
      };
      order.push(a.id);
      if (s.st === "into" && s.into) went[a.id] = s.into;
      else if (s.st === "rest") went[a.id] = true;
      else if (a.gone) went[a.id] = a.gone;
    }
    catalog.apps.forEach(function (a) {
      add(a, false);
    });
    Object.keys(saved)
      .filter(function (id) {
        return !own(all, id) && saved[id].name;
      })
      .sort(function (a, b) {
        return a < b ? -1 : 1;
      })
      .forEach(function (id) {
        var s = saved[id];
        /* cell は前の版の形。道具の列だけ、番号の付け方が違う */
        var old = !s.cell ? null : s.kind !== "tool" ? s.cell : s.cell[0] === 0 ? [2, s.cell[1]] : null;
        add({ id: id, name: s.name, kind: s.kind, cell: s.at || old }, true);
      });

    /* まとめた先をたどる。輪になっている・先が無い時は、図から消すだけにして止まらない */
    function real(id) {
      var seen = {};
      while (own(all, id) && own(went, id)) {
        if (went[id] === true || seen[id]) return "";
        seen[id] = true;
        id = went[id];
      }
      return own(all, id) ? id : "";
    }
    /* 名簿のもと（CSS）をまとめた時は、まとめた先がその置き場と役目を引き継ぐ */
    order.forEach(function (id) {
      var to = own(went, id) && real(id);
      if (to && all[id].kind === "core") {
        all[to].kind = "core";
        all[to].cell = all[id].cell;
        all[to].spot = all[id].spot;
        all[to].moved = true;
      }
    });
    var nodes = {};
    order.forEach(function (id) {
      if (own(went, id)) {
        away.push({ id: id, into: real(id) });
        return;
      }
      var n = all[id],
        s = n.same && real(n.same);
      n.bond = s && s !== id && s === n.same ? s : "";
      if (n.bond) {
        n.url = n.url || all[s].url;
        n.sheet = n.sheet || all[s].sheet;
      }
      n.want = board && board.edge && own(board.edge, id) ? board.edge[id] : n.edge0; /* 盤の縁の、どこか */
      /* 前の版で覚えた配置（edge が無い）で、はじめの場所のままだった物は、新しいはじめの場所へ移す。先生が動かした物は、そのまま */
      if (own(seats, n.spot) && !(!board.edge && own(OLD, n.spot) && seats[n.spot] + "" === OLD[n.spot])) {
        n.cell = seats[n.spot];
        n.set = true;
      }
      n.core = n.kind === "core";
      n.shine = n.shine || n.core;
      n.paste = n.kind === "paste";
      n.tool = n.kind === "tool";
      n.out = n.kind === "out";
      n.mate = n.mate && !own(went, n.mate) ? real(n.mate) : "";
      n.beside = n.beside && !own(went, real(n.beside)) ? real(n.beside) : "";
      n.c = n.tool || n.out || n.paste ? "" : n.kind;
      nodes[id] = n;
    });

    var links = {},
      raw = catalog.links.slice(),
      paste = order.filter(function (id) {
        return nodes[id] && nodes[id].paste && id === "ros";
      })[0];
    /* 名簿の線：貼る所から、受け取るアプリへ */
    if (paste)
      order.forEach(function (id) {
        if (nodes[id] && nodes[id].feed) raw.push({ a: paste, b: id, what: "組の名簿", icons: ["paste"], how: "auto", feed: true });
      });
    order.forEach(function (id) {
      if (all[id].custom)
        (saved[id].links || []).forEach(function (l) {
          raw.push({ a: l.dir === "from" ? l.to : id, b: l.dir === "from" ? id : l.to, what: l.what || "", icons: ["paste"], how: "hand", note: "" });
        });
    });
    raw.forEach(function (l) {
      var a = real(l.a),
        b = real(l.b);
      if (!a || !b || a === b) return;
      var key = a + ">" + b,
        old = links[key];
      if (old) {
        if (l.what && old.what.split("・").indexOf(l.what) < 0) old.what += (old.what ? "・" : "") + l.what;
        (l.icons || []).forEach(function (i) {
          if (old.icons.indexOf(i) < 0 && old.icons.length < 3) old.icons.push(i);
        });
        if (!l.quiet) old.quiet = false;
        if (l.seat) old.seat = true;
        if (l.day) old.day = true;
        if (l.how === "auto" || old.how === "plan") old.how = l.how;
        if (l.note && old.note.indexOf(l.note) < 0) old.note += (old.note ? "。" : "") + l.note;
        return;
      }
      links[key] = {
        a: a,
        b: b,
        what: l.what || "",
        icons: (l.icons || []).slice(),
        how: l.how,
        note: l.note || "",
        quiet: !!l.quiet,
        feed: !!l.feed,
        seat: !!l.seat,
        day: !!l.day,
        path: a === l.a && b === l.b && !all[a].moved && !all[b].moved ? l.path || null : null,
      };
    });
    return { nodes: nodes, links: links, away: away, real: real };
  }

  /* 読んだ現状を、つながりの状態に直す。版（どんな文字でもよい）が違えば、まだ届いていない */
  function linkState(link, from, to, real) {
    function pick(list, id) {
      return (list || []).filter(function (x) {
        return real(x.id) === id;
      })[0];
    }
    var sent = from && pick(from.send, link.b),
      got = to && pick(to.take, link.a),
      stop = to && pick(to.stop, link.a);
    if (!sent || !got) return link.how === "auto" ? { how: "auto", st: "none" } : { how: link.how, st: "" };
    if (stop) return { how: "auto", st: "fail", why: stop.v };
    return { how: "auto", st: sent.v === got.v ? "done" : "wait" };
  }
  return { build: build, linkState: linkState };
})();
