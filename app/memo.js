/* 自分メモ: 追加・編集・削除・検索。
 * 作品（シリーズ一覧の全作品から選ぶ、または「共通」）ごとに、自分で作ったタブで分けて保存できる。
 * メモ: { id, title, body, series: 作品名（"" は共通）, tab: タブ名（"" はタブなし）, updated }
 * タブの一覧: Store.state.memoTabs = { 作品名（共通は ""）: ["攻略", "装備", …] } */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const C = (window.MHDATA && window.MHDATA.common) || {};
  const NONE = "__none"; // タブなしのメモ
  // 前回の状態を保存して戻す（scope: "" すべて / "common" 共通 / 作品名、tab: "" すべて / NONE / タブ名）
  const U = () => App.uiState("memo", { q: "", scope: "", tab: "" });
  const norm = (s) => String(s || "").normalize("NFKC");

  // 作品の一覧（シリーズ一覧と同じ分類。メインシリーズ（拡張）はメインシリーズにまとめる）
  function titleGroups() {
    const g = {};
    for (const t of C.titles || []) {
      const k = /^メインシリーズ/.test(t["分類"] || "") ? "メインシリーズ" : t["分類"] || "その他";
      (g[k] = g[k] || []).push(t["タイトル"]);
    }
    return g;
  }
  const allTitles = () => (C.titles || []).map((t) => t["タイトル"]);

  // 前の形（series にシリーズID world/rise/wilds）のメモを作品名に直す
  function migrate(st) {
    let changed = false;
    for (const m of st.memos) {
      const s = App.seriesList.find((x) => x.id === m.series);
      if (s) {
        m.series = allTitles().find((t) => norm(t) === norm(s.name)) || s.name;
        changed = true;
      }
      if (m.tab === undefined) { m.tab = ""; changed = true; }
    }
    if (!st.memoTabs) { st.memoTabs = {}; changed = true; }
    if (changed) Store.save();
  }
  const tabsOf = (series) => Store.state.memoTabs[series || ""] || [];
  function addTab(series, name) {
    name = (name || "").trim();
    if (!name) return false;
    const list = (Store.state.memoTabs[series || ""] = tabsOf(series).slice());
    if (!list.includes(name)) list.push(name);
    Store.save();
    return true;
  }
  const seriesLabel = (s) => s || "共通";

  // 作品を選ぶ select（全作品を分類ごとに）
  function seriesSelect(value, extra, counts) {
    const opt = (v, t) => h("option", { value: v, selected: v === value ? "" : null }, t);
    const c = (k) => (counts && counts[k] ? `（${counts[k]}）` : "");
    return h("select", { "aria-label": "作品" },
      (extra || []).map(([v, t]) => opt(v, t)),
      Object.entries(titleGroups()).map(([g, ts]) => h("optgroup", { label: g }, ts.map((t) => opt(t, t + c(t))))));
  }

  (App.pages = App.pages || {}).memo = function (view) {
    const st = Store.state;
    migrate(st);
    const u = U();
    const scopeSeries = u.scope === "common" ? "" : u.scope; // 作品を1つ選んでいるとき、その作品名（共通は ""）
    const oneSeries = u.scope !== "";
    if (!oneSeries) u.tab = "";
    if (u.tab && u.tab !== NONE && !tabsOf(scopeSeries).includes(u.tab)) u.tab = "";

    const counts = {};
    for (const m of st.memos) counts[m.series || "common"] = (counts[m.series || "common"] || 0) + 1;

    // ---------- 作品の選択 ----------
    const ser = seriesSelect(u.scope, [["", `すべての作品（${st.memos.length}）`], ["common", `共通${counts.common ? "（" + counts.common + "）" : ""}`]], counts);
    ser.addEventListener("change", () => { u.scope = ser.value; u.tab = ""; App.render(); });

    // ---------- タブ ----------
    let tabBar = null;
    if (oneSeries) {
      const inSeries = st.memos.filter((m) => (m.series || "") === scopeSeries);
      const tabCount = (t) => inSeries.filter((m) => (t === NONE ? !m.tab || !tabsOf(scopeSeries).includes(m.tab) : m.tab === t)).length;
      const chip = (v, label) => h("button.chip", { "aria-pressed": String(u.tab === v), onclick: () => { u.tab = v; App.render(); } }, label);
      tabBar = h("div.chips", { style: { margin: "8px 0" } },
        chip("", `すべて（${inSeries.length}）`),
        tabsOf(scopeSeries).map((t) => chip(t, `${t}（${tabCount(t)}）`)),
        tabCount(NONE) && tabsOf(scopeSeries).length ? chip(NONE, `タブなし（${tabCount(NONE)}）`) : null,
        h("button.chip", { onclick: () => App.prompt(`「${seriesLabel(scopeSeries)}」に新しいタブ`, "", (v) => { if (addTab(scopeSeries, v)) { u.tab = v.trim(); App.render(); } }) }, "＋ タブ"),
        tabsOf(scopeSeries).length ? h("button.chip", { onclick: () => editTabs(scopeSeries) }, "タブの編集") : null);
    }

    // ---------- 一覧 ----------
    const list = h("div");
    function draw() {
      list.textContent = "";
      const items = st.memos
        .filter((m) => !oneSeries || (m.series || "") === scopeSeries)
        .filter((m) => !u.tab || (u.tab === NONE ? !m.tab || !tabsOf(m.series).includes(m.tab) : m.tab === u.tab))
        .filter((m) => !u.q || (m.title + " " + m.body + " " + (m.tab || "")).toLowerCase().includes(u.q.toLowerCase()))
        .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
      if (!items.length) list.appendChild(h("p.empty", st.memos.length ? "ここにはメモがありません" : "メモはまだありません。「＋ 新しいメモ」から追加できます"));
      for (const m of items) {
        list.appendChild(h("div.card.tap", { onclick: () => edit(m) },
          h("div.card-title", m.title || "（無題）"),
          h("div.meta", [seriesLabel(m.series), m.tab, m.updated].filter(Boolean).join("・")),
          h("div.sub", { style: { whiteSpace: "pre-wrap", maxHeight: "4.6em", overflow: "hidden" } }, m.body)));
      }
    }
    const search = h("input", { type: "search", placeholder: "メモを検索", value: u.q, "aria-label": "メモを検索" });
    search.addEventListener("input", () => { u.q = search.value.trim(); draw(); });
    view.append(h("h2", "自分メモ"),
      h("button.btn.primary.block", { onclick: () => edit(null) }, "＋ 新しいメモ"),
      h("div", { style: { height: "10px" } }),
      h("label.field", h("span", "作品"), ser),
      tabBar, search, h("div", { style: { height: "10px" } }), list);
    draw();

    // ---------- 追加・編集 ----------
    App.memoEdit = (id) => { const m = st.memos.find((x) => x.id === id); if (m) edit(m); else App.toast("このメモは見つかりませんでした"); };
    const recent = (m) => App.addRecent && App.addRecent({ kind: "memo", key: "memo:" + m.id, id: m.id, label: m.title || "（無題）", hash: "#memo" });
    function edit(m) {
      const isNew = !m;
      if (!isNew) recent(m);
      m = m || { id: Store.uid("m"), title: "", body: "", series: oneSeries ? scopeSeries : "", tab: u.tab && u.tab !== NONE ? u.tab : "", updated: "" };
      const title = h("input", { type: "text", value: m.title, placeholder: "タイトル" });
      const body = h("textarea", { placeholder: "本文", style: { minHeight: "200px" } }, m.body);
      const s = seriesSelect(m.series || "", [["", "共通（作品を付けない）"]]);
      const tab = h("select", { "aria-label": "タブ" });
      let tabVal = m.tab || "";
      function fillTabs() {
        const cur = s.value;
        tab.textContent = "";
        const names = tabsOf(cur).slice();
        if (tabVal && !names.includes(tabVal)) names.push(tabVal); // 別の作品から移すときも今のタブ名を残す
        tab.append(h("option", { value: "" }, "タブなし"), ...names.map((t) => h("option", { value: t, selected: t === tabVal ? "" : null }, t)), h("option", { value: "__new" }, "＋ 新しいタブを作る…"));
        tab.value = tabVal;
      }
      s.addEventListener("change", fillTabs);
      tab.addEventListener("change", () => {
        if (tab.value !== "__new") { tabVal = tab.value; return; }
        App.prompt(`「${seriesLabel(s.value)}」に新しいタブ`, "", (v) => { if (addTab(s.value, v)) tabVal = v.trim(); fillTabs(); });
      });
      fillTabs();
      const sh = App.sheet(isNew ? "新しいメモ" : "メモを編集", [
        h("label.field", h("span", "タイトル"), title),
        h("label.field", h("span", "作品"), s),
        h("label.field", h("span", "タブ"), tab),
        h("label.field", h("span", "本文"), body),
        m.updated ? h("p.dim", "更新日: " + m.updated) : null,
      ], [
        isNew ? null : h("button.btn.danger", { onclick: () => App.confirm("このメモを削除しますか？", "削除", () => { st.memos = st.memos.filter((x) => x.id !== m.id); Store.save(); sh.close(); App.render(); App.toast("削除しました"); }) }, "削除"),
        h("button.btn.primary.grow", { onclick: () => {
          if (!title.value.trim() && !body.value.trim()) return App.toast("タイトルか本文を入れてください");
          const t = tab.value === "__new" ? "" : tab.value;
          if (t) addTab(s.value, t);
          Object.assign(m, { title: title.value.trim(), body: body.value, series: s.value, tab: t, updated: Store.today() });
          if (isNew) st.memos.push(m);
          recent(m);
          Store.save(); sh.close(); App.render(); App.toast("保存しました");
        } }, "保存"),
      ]);
    }

    // ---------- タブの編集（名前を変える・並べ替え・削除） ----------
    function editTabs(series) {
      const box = h("div");
      function drawTabs() {
        box.textContent = "";
        const names = tabsOf(series);
        names.forEach((t, i) => {
          const n = st.memos.filter((m) => (m.series || "") === series && m.tab === t).length;
          box.appendChild(h("div.card", h("div.row",
            h("div.grow.card-title", t, h("span.dim", `　${n}件`)),
            h("button.btn.small", { "aria-label": t + "を上へ", disabled: i === 0 ? "" : null, onclick: () => { const l = names.slice(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; st.memoTabs[series] = l; Store.save(); drawTabs(); } }, "↑"),
            h("button.btn.small", { onclick: () => App.prompt("タブの名前を変える", t, (v) => {
              v = (v || "").trim();
              if (!v || v === t) return;
              if (names.includes(v)) return App.toast("同じ名前のタブがあります");
              st.memoTabs[series] = names.map((x) => (x === t ? v : x));
              st.memos.forEach((m) => { if ((m.series || "") === series && m.tab === t) { m.tab = v; m.updated = Store.today(); } });
              if (u.tab === t) u.tab = v;
              Store.save(); drawTabs();
            }) }, "名前"),
            h("button.btn.small.danger", { onclick: () => App.confirm(`タブ「${t}」を削除しますか？` + (n ? `中の${n}件のメモは消さずに「タブなし」へ移します。` : ""), "削除", () => {
              st.memoTabs[series] = names.filter((x) => x !== t);
              st.memos.forEach((m) => { if ((m.series || "") === series && m.tab === t) { m.tab = ""; m.updated = Store.today(); } });
              if (u.tab === t) u.tab = "";
              Store.save(); drawTabs();
            }) }, "削除"))));
        });
        if (!names.length) box.appendChild(h("p.empty", "タブはありません"));
      }
      drawTabs();
      const sh = App.sheet(`タブの編集（${seriesLabel(series)}）`, box, [h("button.btn.primary.grow", { onclick: () => { sh.close(); App.render(); } }, "閉じる")]);
    }
  };
})();
