/* 装備メモ: スキルシミュレーター・装備構成・所持品・辞典をまとめたタブ
 * 装備データがあるシリーズだけ使える（2026-12-02 時点ではワイルズのみ）。
 * 装備データのあるシリーズが2つ以上になったら、上にシリーズの選択が出る */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const SUBS = [
    ["sim", "シミュレーター"],
    ["builds", "装備構成"],
    ["owned", "所持品"],
    ["dict", "辞典"],
  ];

  (App.pages = App.pages || {}).equip = function (view, sub) {
    if (!SUBS.some(([v]) => v === sub)) sub = "sim";
    const list = App.equipSeriesList();
    const s = App.equipSeries();
    view.appendChild(h("h2", "装備メモ" + (s ? "（" + s.short + "）" : "")));
    if (!s) {
      view.appendChild(h("div.notice", "装備データのあるシリーズがありません。装備の Excel を用意して「取り込み\\シリーズ設定.json」に登録し、取り込み.bat を実行してください。"));
      return;
    }
    if (list.length > 1) {
      const sel = h("select", { "aria-label": "装備のシリーズ" }, list.map((x) => h("option", { value: x.id, selected: x.id === s.id ? "" : null }, x.name)));
      sel.addEventListener("change", () => { Store.state.series = sel.value; Store.save(); App.render(); });
      view.append(sel, h("div", { style: { height: "8px" } }));
    }
    view.append(
      h("div.seg", SUBS.map(([v, t]) => h("button", { "aria-pressed": String(sub === v), onclick: () => { location.hash = "equip/" + v; } }, t))),
      h("div", { style: { height: "12px" } }));
    if (sub === "dict") view.classList.add("wide");
    App.pages[sub](view, s);
  };
})();
