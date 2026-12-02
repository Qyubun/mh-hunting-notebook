/* 自分メモ: 追加・編集・削除・検索。全シリーズまとめて表示し、シリーズの印（または共通）で絞り込める */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  // 前回の状態を保存して戻す
  const U = () => App.uiState("memo", { q: "", scope: "" });

  (App.pages = App.pages || {}).memo = function (view) {
    const st = Store.state;
    const list = h("div");
    function draw() {
      list.textContent = "";
      const items = st.memos
        .filter((m) => !U().scope || (U().scope === "common" ? !m.series : m.series === U().scope))
        .filter((m) => !U().q || (m.title + " " + m.body).toLowerCase().includes(U().q.toLowerCase()))
        .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
      if (!items.length) list.appendChild(h("p.empty", st.memos.length ? "見つかりません" : "メモはまだありません。「＋ 新しいメモ」から追加できます"));
      for (const m of items) {
        const ser = App.seriesList.find((x) => x.id === m.series);
        list.appendChild(h("div.card.tap", { onclick: () => edit(m) },
          h("div.card-title", m.title || "（無題）"),
          h("div.meta", (ser ? ser.short : "共通") + "・" + m.updated),
          h("div.sub", { style: { whiteSpace: "pre-wrap", maxHeight: "4.6em", overflow: "hidden" } }, m.body)));
      }
    }
    const search = h("input", { type: "search", placeholder: "メモを検索", value: U().q, "aria-label": "メモを検索" });
    search.addEventListener("input", () => { U().q = search.value.trim(); draw(); });
    const seg = h("div.seg", [["", "すべて"], ["common", "共通"], ...App.seriesList.map((x) => [x.id, x.short])].map(([v, t]) =>
      h("button", { "aria-pressed": String(U().scope === v), onclick: () => { U().scope = v; App.render(); } }, t)));
    view.append(h("h2", "自分メモ"),
      h("button.btn.primary.block", { onclick: () => edit(null) }, "＋ 新しいメモ"),
      h("div", { style: { height: "10px" } }), search, h("div", { style: { height: "8px" } }), seg, h("div", { style: { height: "10px" } }), list);
    draw();

    function edit(m) {
      const isNew = !m;
      m = m || { id: Store.uid("m"), title: "", body: "", series: App.seriesList.some((x) => x.id === U().scope) ? U().scope : "", updated: "" }; // 絞り込み中のシリーズを初期値に
      const title = h("input", { type: "text", value: m.title, placeholder: "タイトル" });
      const body = h("textarea", { placeholder: "本文", style: { minHeight: "200px" } }, m.body);
      const ser = h("select", { "aria-label": "シリーズ" }, [h("option", { value: "" }, "共通（シリーズを付けない）"), ...App.seriesList.map((x) => h("option", { value: x.id, selected: x.id === m.series ? "" : null }, x.short))]);
      if (!m.series) ser.value = "";
      const sh = App.sheet(isNew ? "新しいメモ" : "メモを編集", [
        h("label.field", h("span", "タイトル"), title),
        h("label.field", h("span", "シリーズ"), ser),
        h("label.field", h("span", "本文"), body),
        m.updated ? h("p.dim", "更新日: " + m.updated) : null,
      ], [
        isNew ? null : h("button.btn.danger", { onclick: () => App.confirm("このメモを削除しますか？", "削除", () => { st.memos = st.memos.filter((x) => x.id !== m.id); Store.save(); sh.close(); App.render(); App.toast("削除しました"); }) }, "削除"),
        h("button.btn.primary.grow", { onclick: () => {
          if (!title.value.trim() && !body.value.trim()) return App.toast("タイトルか本文を入れてください");
          Object.assign(m, { title: title.value.trim(), body: body.value, series: ser.value, updated: Store.today() });
          if (isNew) st.memos.push(m);
          Store.save(); sh.close(); App.render(); App.toast("保存しました");
        } }, "保存"),
      ]);
    }
  };
})();
