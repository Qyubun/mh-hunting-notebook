/* シリーズ一覧: 全作品を分類ごとに表示。タップでその作品の詳細（発売日・主な出来事・年表）
 * 元データ: モンスターハンター_シリーズ情報.xlsx（タイトル一覧・タイトル別サマリー・年表）
 *           モンスターハンター_モンスター.xlsx の年表シート（シリーズ設定.json に書いたシリーズだけ）
 *           ＋ data/news-auto.js（新作情報の自動収集分。作品名が合う作品の「年表」と、同じシリーズの「シリーズ年表」にも出す。
 *             タイトル一覧に無い作品名は「新作（自動収集）」として一覧の先頭に出す） */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const C = (window.MHDATA && window.MHDATA.common) || {};
  // 前回の状態を保存して戻す
  const U = () => App.uiState("series", { q: "" });
  const A = (window.MHDATA && window.MHDATA.newsAuto) || { items: [] };
  const norm = (s) => String(s || "").replace(/[\s・：:　]/g, "").toLowerCase();
  const autoEv = (e) => ({ d: e.d, t: e.t, auto: true,
    sub: ["自動収集", e.kind, e.conf, e.srcName].filter(Boolean).join("・"), src: e.src });
  // タイトル一覧に無い作品名（新作など）。自動収集分から作る
  function autoTitles(titles) {
    const known = new Set(titles.map((t) => norm(t["タイトル"])));
    const out = [];
    for (const e of A.items) {
      if (known.has(norm(e.title))) continue;
      known.add(norm(e.title));
      out.push({ "タイトル": e.title, "分類": "新作（自動収集・Excel未登録）", _auto: true });
    }
    return out;
  }

  (App.pages = App.pages || {}).series = function (view, sub) {
    const titles = C.titles || [];
    const extra = autoTitles(titles);
    if (/^auto\d+$/.test(sub || "") && extra[Number(sub.slice(4))]) return detail(view, extra[Number(sub.slice(4))]);
    const i = sub === "" ? -1 : Number(sub);
    if (i >= 0 && titles[i]) return detail(view, titles[i]);

    view.appendChild(h("h2", "シリーズ一覧"));
    const box = h("div");
    const search = h("input", { type: "search", placeholder: "作品名・機種で検索", value: U().q, "aria-label": "作品を検索" });
    search.addEventListener("input", () => { U().q = search.value.trim(); draw(); });
    function draw() {
      box.textContent = "";
      const groups = {};
      extra.forEach((t, idx) => {
        if (U().q && !t["タイトル"].toLowerCase().includes(U().q.toLowerCase())) return;
        (groups[t["分類"]] = groups[t["分類"]] || []).push([t, "auto" + idx]);
      });
      titles.forEach((t, idx) => {
        if (U().q && !(t["タイトル"] + " " + (t["機種"] || "")).toLowerCase().includes(U().q.toLowerCase())) return;
        const g = groupOf(t);
        (groups[g] = groups[g] || []).push([t, idx]);
      });
      // 拡張版を混ぜたメインシリーズは発売日順に並べ直す（日付の無いものは元の順のまま後ろへ）
      for (const ts of Object.values(groups)) {
        ts.sort((a, b) => (dateKey(a[0]) || "9999").localeCompare(dateKey(b[0]) || "9999") || String(a[1]).localeCompare(String(b[1]), "ja", { numeric: true }));
      }
      if (!Object.keys(groups).length) box.appendChild(h("p.empty", titles.length ? "見つかりません" : "作品データがありません"));
      for (const [g, ts] of Object.entries(groups)) {
        box.appendChild(h("h3", g + `（${ts.length}）`));
        for (const [t, idx] of ts) {
          box.appendChild(h("div.card.tap", { onclick: () => { location.hash = "series/" + idx; } },
            h("div.row.nowrap",
              h("div.grow",
                h("div.card-title", t["タイトル"]),
                h("div.meta", t._auto ? "新作情報の自動収集で見つかった作品（Excel の「タイトル一覧」には未登録）" : [t["機種"], t["日本の発売日・配信開始日"] || "発売日未確認"].filter(Boolean).join("・"))),
              t._site ? h("a.btn.small", { href: t._site.url, target: "_blank", rel: "noopener", onclick: (e) => e.stopPropagation(), "aria-label": t["タイトル"] + " の公式サイトを開く" }, "公式") : null,
              h("span.dim", { "aria-hidden": "true" }, "›"))));
        }
      }
    }
    view.append(search, box, h("p.dim", "出典: " + (C.titleSource || "") + " の「タイトル一覧」シート"));
    draw();
  };

  // 「メインシリーズ（拡張）」はメインシリーズにまとめる（Excel の分類はそのまま）
  function groupOf(t) {
    const g = t["分類"] || "その他";
    return /^メインシリーズ/.test(g) ? "メインシリーズ" : g;
  }
  const dateKey = (t) => { const m = /^\d{4}(-\d{2}(-\d{2})?)?/.exec(t["日本の発売日・配信開始日"] || ""); return m ? m[0] : ""; };

  // シリーズ設定.json に書いたシリーズのうち、この作品に当たるもの（年表シート・登場モンスター用）
  function configSeries(title) {
    return App.seriesList.filter((s) => (s.titleWords || []).some((w) => title.includes(w)));
  }

  function detail(view, t) {
    const name = t["タイトル"];
    view.append(...[
      h("button.btn.small", { onclick: () => { location.hash = "series"; } }, "‹ シリーズ一覧へ"),
      h("h2", name),
      t._site ? h("div", { style: { margin: "0 0 10px" } },
        h("a.btn.primary.block", { href: t._site.url, target: "_blank", rel: "noopener" }, "公式サイトを開く ↗"),
        h("p.dim", { style: { marginTop: "4px" } }, t._site.url.replace(/^https?:\/\//, "") + (t._site.checked ? `（${t._site.checked} 確認）` : "") + (t._site.note ? "・" + t._site.note : ""))) : null,
      t._auto ? h("p.dim", "この作品は Excel の「タイトル一覧」にまだありません。発売日などは自動収集の年表を見てください。") : h("div.card", App.kv(
        "分類", t["分類"] || "-",
        "機種", t["機種"] || "-",
        "発売日", t["日本の発売日・配信開始日"] || "未確認",
        t["他機種・移植の発売日"] ? "他機種" : null, t["他機種・移植の発売日"] || null,
        t["サービス終了"] ? "サービス終了" : null, t["サービス終了"] || null,
        t["備考"] ? "備考" : null, t["備考"] || null,
        "確度", t["確度"] || "-"))].filter(Boolean));

    const sum = (C.summary || []).find((x) => x["タイトル"] === name);
    if (sum) {
      view.append(h("h3", "主な出来事"),
        h("div.card", App.kv(Object.entries(sum).filter(([k]) => k !== "タイトル").flatMap(([k, v]) => [k, v || "-"]))));
    }

    const cs = configSeries(name);
    // 登場する大型モンスター（登場作品の列があるシリーズだけ）
    for (const s of cs) {
      const ms = (C.monsters || []).filter((m) => m.cat === "大型" && (m.ap || []).includes(s.appearCol));
      if (!ms.length) continue;
      view.append(h("details", h("summary", `${s.appearCol} に登場する大型モンスター（${ms.length}体）`),
        h("div", { style: { marginTop: "8px" } }, ms.map((m) => h("span.tag", m.n)))),
        h("p.dim", `「${s.short}」系の作品で共通の一覧です（${s.appearCol} の列）`));
    }

    const evs = (C.timeline || []).filter((e) => e["タイトル"] === name)
      .map((e) => ({ d: e["日付"], t: e["内容"], sub: [e["種別"], e["情報が出た場所"], e["確度"]].filter(Boolean).join("・"), src: e["出典URL"] || e["出典"] }));
    const evs2 = cs.flatMap((s) => ((C.seriesTimeline || {})[s.id] || [])
      .map((e) => ({ d: e["日付"], t: e["内容"], sub: [e["どこで"], e["備考"]].filter(Boolean).join("・"), src: e["出典"] })));
    // 新作情報（自動収集分）: 作品名が同じものは「年表」、同じシリーズ（シリーズ設定.json の語を含む）のものは「シリーズ年表」へ
    const csIds = new Set(cs.map((s) => s.id));
    let nAuto = 0;
    for (const e of A.items) {
      if (norm(e.title) === norm(name)) { evs.push(autoEv(e)); nAuto++; }
      if (configSeries(e.title).some((s) => csIds.has(s.id))) {
        evs2.push(Object.assign(autoEv(e), norm(e.title) === norm(name) ? {} : { title: e.title }));
      }
    }
    const autoNote = "「自動収集」と付いたものは新作情報の自動調査で見つけたもの（各行の出典リンク参照）";
    if (evs.length) {
      view.appendChild(h("h3", "年表"));
      App.timeline(view, evs);
      view.appendChild(h("p.dim", "出典: " + (nAuto < evs.length ? (C.titleSource || "") + "「年表」シート。" : "") + (nAuto ? autoNote : "")));
    }
    if (evs2.length) {
      view.appendChild(h("h3", "シリーズ年表（" + cs.map((s) => s.short).join("・") + "系の作品で共通）"));
      App.timeline(view, evs2);
      view.appendChild(h("p.dim", "出典: " + (C.monsterSource || "") + " の年表シート。" + autoNote));
    }
    if (!sum && !evs.length && !evs2.length) view.appendChild(h("p.empty", "この作品の年表・出来事はまだ記録がありません"));
  }

  // 年表の表示（新しい順・30件ずつ）。新作情報タブでも使う
  App.timeline = function (view, list) {
    const seen = new Set();
    const uniq = list.filter((e) => { const k = e.d + e.t; if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, b) => String(b.d).localeCompare(String(a.d)));
    const box = h("div.tl");
    let n = 30;
    const more = h("button.btn.block", "もっと見る");
    function draw() {
      box.textContent = "";
      for (const e of uniq.slice(0, n)) {
        box.appendChild(h("div.ev", h("div.date", e.d || "日付未確認"),
          e.title ? h("div.gold", e.title) : null,
          h("div", e.t),
          e.sub ? h("div.dim", e.sub) : null,
          e.src ? (/^https?:\/\//.test(e.src) ? h("a.dim", { href: e.src, target: "_blank", rel: "noopener" }, "出典") : h("div.dim", "出典: " + e.src)) : null));
      }
      more.classList.toggle("hidden", n >= uniq.length);
    }
    more.addEventListener("click", () => { n += 30; draw(); });
    view.append(box, more);
    draw();
  };
})();
