/* ホーム画面（2026-12-05 追加。ChatGPT と相談した「HUNTER'S BASE」案をもとに、ユーザーがおすすめ案で決定）
 * 並び順は ロゴ → 狩猟の状況 → 最近使った機能 → クイックアクセス → お気に入り・最近の装備構成 → 情報。
 * 「最近使った機能」は main.js の App.addRecent が端末ごとに ui.recent へ残したもの（共有はしない）。
 * 押すと前回の状態から再開する（絞り込み・シミュの条件・スクロール位置は各画面がもともと保存している） */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const C = (window.MHDATA && window.MHDATA.common) || { monsters: [] };
  const SHOW_RECENT = 5;

  const ICONS = { zukan: "📖", series: "📜", "equip/sim": "⚒", "equip/builds": "🛡", "equip/owned": "💠", "equip/dict": "📚", memo: "✎", news: "📰" };
  const monOf = (name) => C.monsters.find((m) => m.n === name);

  // 「3分前」「2日前」など
  function ago(t) {
    const s = Math.max(0, (Date.now() - (t || 0)) / 1000);
    if (s < 60) return "たった今";
    if (s < 3600) return Math.floor(s / 60) + "分前";
    if (s < 86400) return Math.floor(s / 3600) + "時間前";
    if (s < 86400 * 30) return Math.floor(s / 86400) + "日前";
    const d = new Date(t);
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  }

  // 前回の状態の説明（できる範囲で）
  function pageNote(key) {
    const st = Store.state, ui = st.ui || {};
    if (key === "equip/sim") {
      const s = App.equipSeries();
      const c = s && st.simLast[s.id];
      const sk = (c && c.skills) || [];
      if (!sk.length) return "前回の条件で開く";
      return "前回の条件: " + sk.slice(0, 4).map((x) => x.n + "Lv" + x.lv).join("・") + (sk.length > 4 ? ` ほか${sk.length - 4}` : "");
    }
    if (key === "zukan") {
      const f = ui.zukan || {};
      const on = [f.q && "「" + f.q + "」", f.fav && "お気に入り", f.cat, f.sp, f.appear, (f.weak || []).length && "弱点" + f.weak.join(""), f.atk && "攻撃" + f.atk, f.stat, f.hunted && "チェック"].filter(Boolean);
      return on.length ? "絞り込み: " + on.join("・") : "前回の位置から";
    }
    if (key === "memo") {
      const m = st.memos.slice().sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0];
      return m ? "最近の更新: " + (m.title || "（無題）") : "メモはまだありません";
    }
    if (key === "equip/builds") return `保存した構成 ${st.builds.length}件`;
    return "前回の位置から";
  }

  // 最近使った機能の1行
  function recentRow(e) {
    let icon, title = e.label, note, open;
    if (e.kind === "mon") {
      const m = monOf(e.id);
      if (!m) return null;
      icon = App.monImg(m, "home-mon");
      note = "モンスター図鑑・詳細";
      open = () => App.monsterDetail(m.n);
    } else if (e.kind === "memo") {
      const m = Store.state.memos.find((x) => x.id === e.id);
      if (!m) return null;
      title = m.title || "（無題）";
      icon = h("span.home-ic", ICONS.memo);
      note = "自分メモ・" + (m.series || "共通") + (m.tab ? "・" + m.tab : "");
      open = () => App.go("#memo", () => App.memoEdit && App.memoEdit(m.id));
    } else if (e.kind === "build") {
      const b = Store.state.builds.find((x) => x.id === e.id);
      if (!b) return null;
      title = b.name || "（名前なし）";
      icon = h("span.home-ic", ICONS["equip/builds"]);
      note = "装備構成" + (b.target ? "・狙い " + b.target : "");
      open = () => openBuild(b);
    } else {
      const key = e.key.replace(/^page:/, "");
      icon = h("span.home-ic", ICONS[key] || "▸");
      title = App.pageName(key);
      note = pageNote(key);
      open = () => App.go(e.hash);
    }
    return h("button.home-row", { onclick: open },
      icon,
      h("span.home-row-text", h("span.home-row-title", title), h("span.home-row-note", note)),
      e.at ? h("span.home-row-at", ago(e.at)) : null,
      h("span.home-row-arrow", { "aria-hidden": "true" }, "›"));
  }

  function openBuild(b) {
    App.go("#equip/builds", () => App.seriesData(b.series, (data) => data && App.openBuildEditor(data, b)));
  }

  // 見出し（小さな英字＋日本語）
  const head = (en, ja, extra) => h("div.home-head", h("div", h("div.home-en", en), h("h3", ja)), extra || null);

  (App.pages = App.pages || {}).home = function (view) {
    view.classList.add("home");
    const st = Store.state;

    // ---------- ロゴ ----------
    view.appendChild(h("section.home-hero",
      App.emblem("home-emblem"),
      h("div.home-en.center", "HUNTER'S BASE"),
      h("h2.home-title", "狩猟手帳"),
      h("p.home-tagline", "狩猟の記録を、ここに。")));

    // ---------- 狩猟の状況 ----------
    const stat = (num, unit, label, hash) => h("button.home-stat", { onclick: () => App.go(hash) },
      h("span.home-stat-num", String(num), unit ? h("small", unit) : null), h("span.home-stat-label", label));
    const huntedN = C.monsters.filter((m) => st.hunted[m.n]).length;
    view.appendChild(h("section.home-sec",
      head("MY HUNTING STATUS", "狩猟の状況"),
      h("div.home-stats",
        stat(huntedN, " / " + C.monsters.length, "図鑑チェック", "#zukan"),
        stat(Object.keys(st.fav).filter((n) => st.fav[n]).length, "体", "お気に入り", "#zukan"),
        stat(st.builds.length, "件", "装備構成", "#equip/builds"))));

    const grid = h("div.home-grid");
    const left = h("div.home-col"), right = h("div.home-col");
    grid.append(left, right);
    view.appendChild(grid);

    // ---------- 最近使った機能 ----------
    const rows = App.recentList().map(recentRow).filter(Boolean).slice(0, SHOW_RECENT);
    const recentBox = h("div.home-list");
    if (rows.length) recentBox.append(...rows);
    else {
      // 履歴がまだないときは、よく使う機能を代わりに
      for (const k of ["equip/sim", "zukan", "memo"]) recentBox.appendChild(recentRow({ kind: "page", key: "page:" + k, hash: "#" + k }));
    }
    left.appendChild(h("section.home-sec.home-continue",
      head("CONTINUE HUNTING", rows.length ? "最近使った機能" : "よく使う機能",
        rows.length ? h("button.btn.link.small", { onclick: () => App.confirm("最近使った機能の履歴を消しますか？（メモや装備構成などは消えません）", "消す", () => { Store.state.ui.recent = []; Store.save(); App.render(); }) }, "履歴を消す") : null),
      rows.length ? null : h("p.dim", "使った画面がここに並び、押すと前回の続きから開けます。"),
      recentBox));

    // ---------- クイックアクセス ----------
    const quick = (ic, title, desc, hash) => h("button.home-quick", { onclick: () => App.go(hash) },
      h("span.home-quick-ic", ic), h("span.home-quick-title", title), h("span.home-quick-desc", desc), h("span.home-quick-go", "開く →"));
    left.appendChild(h("section.home-sec",
      head("QUICK ACCESS", "すぐ開く"),
      h("div.home-quicks",
        quick(ICONS.zukan, "モンスター図鑑", "弱点・属性・登場作品", "#zukan"),
        quick(ICONS["equip/sim"], "装備シミュ", "スキルから装備を探す", "#equip/sim"),
        quick(ICONS["equip/builds"], "装備構成", "保存したセット", "#equip/builds"),
        quick(ICONS.memo, "自分メモ", "作品ごとのメモ", "#memo"))));

    // ---------- お気に入りモンスター ----------
    const favs = C.monsters.filter((m) => st.fav[m.n]);
    const favBox = h("div.home-favs");
    if (!favs.length) favBox.appendChild(h("p.empty", "まだありません。図鑑で ★ を押すとここに並びます"));
    for (const m of favs.slice(0, 8)) {
      favBox.appendChild(h("button.home-fav", { onclick: () => App.monsterDetail(m.n), "aria-label": m.n + "の詳細" },
        App.monImg(m, "home-fav-img"), h("span.home-fav-name", m.n)));
    }
    right.appendChild(h("section.home-sec",
      head("MY FAVORITES", "お気に入りモンスター",
        favs.length ? h("button.btn.link.small", { onclick: () => { App.uiState("zukan", {}).fav = true; App.go("#zukan"); } }, `すべて（${favs.length}）→`) : null),
      favBox));

    // ---------- 最近保存した装備構成 ----------
    const builds = st.builds.slice().sort((a, b) => String(b.updated).localeCompare(String(a.updated))).slice(0, 3);
    const bBox = h("div.home-list");
    if (!builds.length) bBox.appendChild(h("p.empty", "まだありません。シミュレーターの結果や「装備構成」から保存できます"));
    for (const b of builds) {
      const s = App.seriesList.find((x) => x.id === b.series);
      bBox.appendChild(h("button.home-row", { onclick: () => openBuild(b) },
        h("span.home-ic", ICONS["equip/builds"]),
        h("span.home-row-text", h("span.home-row-title", b.name || "（名前なし）"),
          h("span.home-row-note", [s && s.short, b.target && "狙い " + b.target].filter(Boolean).join("・") || "装備構成")),
        h("span.home-row-at", (b.updated || "").slice(0, 10)),
        h("span.home-row-arrow", { "aria-hidden": "true" }, "›")));
    }
    right.appendChild(h("section.home-sec", head("RECENT LOADOUTS", "最近の装備構成"), bBox));

    // ---------- 情報 ----------
    const info = (ic, title, desc, hash) => h("button.home-row", { onclick: () => App.go(hash) },
      h("span.home-ic", ic), h("span.home-row-text", h("span.home-row-title", title), h("span.home-row-note", desc)), h("span.home-row-arrow", { "aria-hidden": "true" }, "›"));
    right.appendChild(h("section.home-sec",
      head("HUNTING INFORMATION", "情報"),
      h("div.home-list",
        info(ICONS.news, "新作・アップデート情報", "これからの予定と最近の動き", "#news"),
        info(ICONS.series, "モンハンシリーズ一覧", "作品ごとの発売日・公式サイト", "#series"),
        info(ICONS["equip/dict"], "武器・防具・スキル辞典", "装備とスキルを調べる", "#equip/dict"))));
  };
})();
