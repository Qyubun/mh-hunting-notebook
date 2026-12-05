/* 起動・タブ切替・設定（バックアップ）
 * タブはシリーズで分けない。装備メモだけ、装備データのあるシリーズ（今はワイルズ）を使う */
(function () {
  "use strict";
  const App = window.App;
  const h = App.h;
  const D = window.MHDATA || {};
  const seriesList = (D.seriesList && D.seriesList.series) || [];

  const TABS = [
    { id: "zukan", label: "図鑑", ic: "📖" },
    { id: "series", label: "シリーズ", ic: "📜" },
    { id: "equip", label: "装備メモ", ic: "⚒" },
    { id: "memo", label: "自分メモ", ic: "✎" },
    { id: "news", label: "新作情報", ic: "📰" },
  ];

  App.seriesList = seriesList;

  // 画面ごとの状態（絞り込みなど）を保存しておき、次に開いたときに戻す
  App.uiState = function (key, defaults) {
    const ui = (Store.state.ui = Store.state.ui || {});
    ui[key] = Object.assign({}, defaults, ui[key]);
    return ui[key];
  };
  // 装備メモで使うシリーズ（装備データのあるものだけ。前回選んだもの → 無ければ最初のもの）
  App.equipSeriesList = () => seriesList.filter((s) => s.hasEquip);
  App.equipSeries = () => { const l = App.equipSeriesList(); return l.find((s) => s.id === Store.state.series) || l[0] || null; };

  // シリーズの装備データは選んだときに読み込む（<script> を足す方式。ファイルを直接開いても動く）
  const loading = {};
  App.seriesData = function (id, cb) {
    const all = (window.MHDATA && window.MHDATA.series) || {};
    if (all[id]) return cb(all[id]);
    const meta = seriesList.find((s) => s.id === id);
    if (!meta || !meta.hasEquip) return cb(null);
    if (loading[id]) return loading[id].push(cb);
    loading[id] = [cb];
    const sc = document.createElement("script");
    sc.src = "data/" + id + ".js?" + encodeURIComponent((D.seriesList && D.seriesList.generated) || "");
    sc.onload = () => { const l = loading[id]; delete loading[id]; l.forEach((f) => f(window.MHDATA.series[id])); };
    sc.onerror = () => { const l = loading[id]; delete loading[id]; App.toast("装備データを読み込めませんでした"); l.forEach((f) => f(null)); };
    document.head.appendChild(sc);
  };

  // 装備IDから中身を引く（所持品＝鑑定護石・アーティアも含む）
  App.indexes = {};
  App.index = function (data) {
    if (App.indexes[data.id]) return App.indexes[data.id];
    const m = new Map();
    for (const k of ["weapons", "armor", "decos", "charms"]) for (const x of data[k]) m.set(x.id, x);
    const sk = new Map(data.skills.map((s) => [s.n, s]));
    return (App.indexes[data.id] = { item: m, skill: sk });
  };
  App.findItem = function (data, id) {
    if (!id) return null;
    if (id.startsWith("o:")) {
      const o = Store.owned(data.id);
      return o.charms.find((x) => x.id === id) || o.weapons.find((x) => x.id === id) || null;
    }
    return App.index(data).item.get(id) || null;
  };
  // 所持品を solver に渡す形へ
  App.ownedForSolver = function (data) {
    const o = Store.owned(data.id);
    return {
      charms: o.charms.map((c) => ({ id: c.id, n: c.n || App.charmName(c), r: c.r, sk: c.sk, sl: c.sl, owned: true })),
      weapons: o.weapons.map((w) => ({ id: w.id, t: w.t, n: w.n || (data.rules.customWeapon.name + "（" + w.t + "）"), el: w.el, sl: w.sl, sk: w.sk, owned: true, art: true })),
    };
  };
  App.charmName = (c) => "鑑定護石" + (c.r ? " R" + c.r : "") + "（" + ((c.sk || []).map(([n, lv]) => n + lv).join("・") || "スキルなし") + "）";

  // ---------- 表示 ----------
  // 画面の場所は #タブ/サブ（例 #equip/sim、#series/3）
  function hashParts() { return decodeURIComponent((location.hash || "#zukan").slice(1)).split("/"); }
  function route() { return hashParts()[0]; }
  function renderTop() {
    const tabs = document.getElementById("tabs");
    tabs.textContent = "";
    const r = route();
    for (const t of TABS) {
      tabs.appendChild(h("button", { "aria-current": r === t.id ? "page" : null, onclick: () => { location.hash = t.id; } },
        h("span.ic", { "aria-hidden": "true" }, t.ic), t.label));
    }
  }
  function render() {
    renderTop();
    const view = document.getElementById("view");
    view.textContent = "";
    view.classList.remove("wide"); // シミュレーターと辞典だけ横に広く使う
    if (!seriesList.length) {
      view.appendChild(h("div.notice.bad", "データがありません。「取り込み\\取り込み.bat」を実行してから開き直してください。"));
      return;
    }
    const page = App.pages[route()] || App.pages.zukan;
    page(view, hashParts().slice(1).join("/"));
    const ui = App.uiState("app", {});
    ui.hash = location.hash || "#zukan";
    Store.save();
    // 前に見ていた位置へ（装備データなど後から読み込む画面もあるので少し待ってもう一度）
    const y = (Store.state.ui.scroll || {})[ui.hash] || 0;
    window.scrollTo(0, y);
    if (y) setTimeout(() => window.scrollTo(0, y), 400);
  }
  App.render = render;
  App.pages = App.pages || {};
  window.addEventListener("hashchange", render);
  // 検索欄・選択欄を変えたら、少し待って保存（絞り込みを次回に残すため）
  let inputTimer = 0;
  const saveSoon = () => { clearTimeout(inputTimer); inputTimer = setTimeout(() => Store.save(), 400); };
  document.addEventListener("input", saveSoon, true);
  document.addEventListener("change", saveSoon, true);
  let scrollTimer = 0;
  window.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const sc = (Store.state.ui.scroll = Store.state.ui.scroll || {});
      sc[location.hash || "#zukan"] = Math.round(window.scrollY);
      Store.save();
    }, 300);
  }, { passive: true });

  // 装備データの無いシリーズで出す案内
  App.noEquip = function (view, s, what) {
    view.appendChild(h("div.notice", `${s.short}の${what}はまだありません。装備データ（装備_${s.short}.xlsx）を用意して「シリーズ設定.json」に登録し、取り込み.bat を実行すると使えるようになります。`));
  };

  // ---------- 端末のあいだで共有（app/sync.js） ----------
  function syncSection(getSheet) {
    const box = h("div");
    const S = App.sync;
    function draw() {
      box.textContent = "";
      box.append(h("h3", "ほかの端末と共有"));
      if (!S) return box.append(h("p.dim", "共有の部品が読み込めませんでした"));
      if (S.on) {
        const st = S.status;
        box.append(
          h("p.sub", "つながっています。メモ・お気に入り・チェック・装備構成・所持品を、同じトークンでつないだ端末どうしで自動でそろえます（開いたとき・変えて数秒後）。"),
          h("p.dim", (st.last ? "最後に共有: " + st.last : "まだ共有していません") + (st.error ? "　⚠ " + st.error : "")),
          h("div.row",
            h("button.btn.primary.grow", { onclick: async (e) => { e.target.disabled = true; await S.now(); App.toast(S.status.error ? "共有できませんでした" : "共有しました"); draw(); } }, "今すぐ共有"),
            h("button.btn.grow", { onclick: () => App.confirm("この端末の共有をやめますか？（この端末のデータも、共有先のデータも消えません）", "やめる", () => { S.disconnect(); draw(); }) }, "共有をやめる")),
          h("p.dim", h("a", { href: S.gistUrl, target: "_blank", rel: "noopener" }, "共有データの置き場所（GitHub の非公開 Gist）")));
      } else {
        const tok = h("input", { type: "password", placeholder: "GitHub のトークン（github_pat_… / ghp_…）", autocomplete: "off", "aria-label": "GitHub のトークン" });
        box.append(
          h("p.sub", "自分の GitHub アカウントの非公開 Gist にデータを置いて、スマホ・PC などで同じ内容を使えます。各端末で同じトークンを入れてつなぎます。"),
          h("details", h("summary", "トークンの作り方"), h("ol.sub",
            h("li", "PC で GitHub にログインし、Settings → Developer settings → Personal access tokens を開く"),
            h("li", "Fine-grained tokens なら「Account permissions → Gists」を Read and write に（Tokens (classic) なら gist にだけチェック）"),
            h("li", "作ったトークンをコピーして、各端末のこの欄に貼る"),
            h("li", "トークンはその端末のブラウザにだけ保存され、バックアップファイルにも入りません。人に見せないでください"))),
          tok,
          h("div", { style: { height: "8px" } }),
          h("button.btn.primary.block", { onclick: async (e) => {
            if (!tok.value.trim()) return App.toast("トークンを貼ってください");
            e.target.disabled = true; e.target.textContent = "つないでいます…";
            try { await S.connect(tok.value); App.toast("つなぎました"); draw(); }
            catch (err) { App.toast(err.message); e.target.disabled = false; e.target.textContent = "つなぐ"; }
          } }, "つなぐ"));
      }
    }
    draw();
    return box;
  }

  // ---------- 設定・バックアップ ----------
  document.getElementById("btn-settings").addEventListener("click", () => {
    const st = Store.state;
    const file = h("input", { type: "file", accept: ".json,application/json", class: "hidden" });
    let mode = "merge";
    file.addEventListener("change", () => {
      const f = file.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try { Store.importObject(JSON.parse(rd.result), mode); App.toast("読み込みました"); s.close(); render(); }
        catch (e) { App.toast("読み込めませんでした: " + e.message); }
      };
      rd.readAsText(f);
    });
    const warn = (D.seriesList && D.seriesList.warnings) || [];
    const counts = `お気に入り ${Object.keys(st.fav).length} / チェック ${Object.keys(st.hunted).length} / メモ ${st.memos.length} / 装備構成 ${st.builds.length} / 所持品 ${Object.values(st.owned).reduce((a, o) => a + o.charms.length + o.weapons.length, 0)}`;
    const s = App.sheet("設定・バックアップ", [
      syncSection(() => s),
      h("h3", "バックアップ"),
      h("p.sub", "お気に入り・チェック・メモ・装備構成・所持品はこのブラウザに保存されています。Excel を取り込み直しても消えません。ブラウザのデータを消すと消えるので、ときどき書き出してください。"),
      h("p.dim", counts),
      Store.ok ? null : h("div.notice.bad", "このブラウザでは保存できない状態です（プライベートモードなど）。書き出しで残してください。"),
      h("button.btn.primary.block", { onclick: () => Store.exportFile() }, "ファイルに書き出す"),
      h("div", { style: { height: "10px" } }),
      h("div.seg", ["merge", "replace"].map((m) => h("button", { "aria-pressed": String(m === mode), onclick: (e) => {
        mode = m; e.target.parentNode.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.target)));
      } }, m === "merge" ? "今のデータに追加" : "置き換える"))),
      h("div", { style: { height: "8px" } }),
      h("button.btn.block", { onclick: () => file.click() }, "ファイルから読み込む"),
      file,
      h("h3", "元データ"),
      App.kv(
        "取り込み日時", (D.seriesList && D.seriesList.generated) || "未取り込み",
        "モンスター", ((D.common && D.common.monsterSource) || "") + "（" + ((D.common && D.common.monsters.length) || 0) + "体）",
        "作品情報", (D.common && D.common.titleSource) || "",
        "装備データ", seriesList.filter((x) => x.hasEquip).map((x) => x.short).join("・") || "なし"),
      warn.length ? h("details", h("summary", `取り込み時の注意 ${warn.length}件`), h("ul.sub", warn.map((w) => h("li", w)))) : null,
    ]);
  });

  // ホーム画面のアイコンなどから開いたとき（# なし）は、前回のタブへ
  const last = (Store.state.ui && Store.state.ui.app && Store.state.ui.app.hash) || "";
  if (!location.hash && last && last !== "#zukan") history.replaceState(null, "", last);
  render();
})();
