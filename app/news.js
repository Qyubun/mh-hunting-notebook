/* 新作情報まとめ: 年表から「これからの予定」と「最近の動き」を全作品まとめて表示
 * 元データ: モンスターハンター_シリーズ情報.xlsx の「年表」と、モンスター.xlsx の各シリーズ年表シート
 *         ＋ data/news-auto.js（クラウドの定期実行が毎日0時・12時に調べて足す自動収集分。Excel とは別） */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const C = (window.MHDATA && window.MHDATA.common) || {};
  const A = (window.MHDATA && window.MHDATA.newsAuto) || { checked: "", items: [] };
  const RECENT_DAYS = 90;
  // 前回の状態を保存して戻す
  const U = () => App.uiState("news", { days: RECENT_DAYS });

  // "2026-12-04" / "2026-10" / "2027" / "2011年秋" → 範囲 [lo, hi]
  function range(d) {
    const m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(String(d || ""));
    if (!m) return null;
    const p = (x) => String(x).padStart(2, "0");
    const y = m[1], mo = m[2] && p(m[2]), da = m[3] && p(m[3]);
    return { lo: `${y}-${mo || "01"}-${da || "01"}`, hi: `${y}-${mo || "12"}-${da || "31"}`, exact: !!da };
  }
  const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;

  function allEvents() {
    const out = (C.timeline || []).map((e) => ({
      d: e["日付"], title: e["タイトル"], t: e["内容"], kind: e["種別"] || "",
      sub: [e["種別"], e["情報が出た場所"], e["確度"]].filter(Boolean).join("・"), src: e["出典URL"] || e["出典"],
    }));
    for (const s of App.seriesList) {
      for (const e of (C.seriesTimeline || {})[s.id] || []) {
        out.push({ d: e["日付"], title: s.name, t: e["内容"], kind: "",
          sub: [e["どこで"], e["備考"]].filter(Boolean).join("・"), src: e["出典"] });
      }
    }
    for (const e of A.items) out.push(autoEv(e));
    // 同じ日付・同じ内容は1つに
    const seen = new Set();
    return out.filter((e) => { const k = e.d + e.t; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  function autoEv(e) {
    return { d: e.d, title: e.title, t: e.t, kind: e.kind || "", auto: true,
      sub: ["自動収集", e.kind, e.conf, e.srcName, "見つけた日 " + (e.found || "").slice(0, 10)].filter(Boolean).join("・"), src: e.src };
  }

  (App.pages = App.pages || {}).news = function (view) {
    const today = ymd(new Date());
    const from = ymd(new Date(Date.now() - U().days * 86400000));
    const evs = allEvents().map((e) => Object.assign(e, { r: range(e.d) })).filter((e) => e.r);
    // これからの予定: 始まりが明日以降。日付があいまい（今月・今年など）なら「予定」「発売」とあるものだけ
    const isPlan = (e) => e.r.lo > today || (e.r.hi >= today && !e.r.exact && /予定|発売/.test(e.kind + e.t));
    const plans = evs.filter(isPlan).sort((a, b) => a.r.lo.localeCompare(b.r.lo));
    const recent = evs.filter((e) => !isPlan(e) && e.r.hi >= from && e.r.lo <= today);

    view.append(h("h2", "新作情報まとめ"),
      h("p.dim", `今日 ${today}。Excel の取り込み ${(window.MHDATA.seriesList && window.MHDATA.seriesList.generated) || "不明"}。自動収集の最終確認 ${A.checked || "まだ"}（毎日0時・12時）。`));

    // 自動収集で新しく見つかったもの（見つけた日の新しい順・14日以内）
    const since = ymd(new Date(Date.now() - 14 * 86400000));
    const fresh = A.items.filter((e) => (e.found || "") >= since).sort((a, b) => String(b.found).localeCompare(String(a.found)));
    if (fresh.length) {
      view.appendChild(h("h3", `新しく見つかった情報（${fresh.length}件・14日以内）`));
      const fb = h("div.tl");
      for (const e of fresh.map(autoEv)) {
        fb.appendChild(h("div.ev", h("div.date", e.d), h("div.gold", e.title), h("div", e.t), h("div.dim", e.sub), srcEl(e.src)));
      }
      view.appendChild(fb);
    }

    view.appendChild(h("h3", `これからの予定（${plans.length}件）`));
    if (!plans.length) view.appendChild(h("p.empty", "年表に、今日より後の予定はありません"));
    const box = h("div.tl");
    for (const e of plans) {
      box.appendChild(h("div.ev", h("div.date", e.d + (e.r.exact ? "" : "（時期のみ）")),
        h("div.gold", e.title), h("div", e.t), e.sub ? h("div.dim", e.sub) : null, srcEl(e.src)));
    }
    view.appendChild(box);

    const seg = h("div.seg", [[30, "30日"], [90, "90日"], [365, "1年"]].map(([v, t]) =>
      h("button", { "aria-pressed": String(U().days === v), onclick: () => { U().days = v; App.render(); } }, t)));
    view.append(h("h3", `最近の動き（${recent.length}件）`), seg, h("div", { style: { height: "8px" } }));
    if (!recent.length) view.appendChild(h("p.empty", "この期間の記録はありません"));
    else App.timeline(view, recent);

    view.append(
      h("p.dim", "出典: " + (C.titleSource || "") + "「年表」、" + (C.monsterSource || "") + " の年表シート、「自動収集」と付いたものは毎日の自動調査（各行の出典リンクも参照）"),
      h("p.dim", "自動収集の確度: 公式＝公式サイト・公式X・公式配信、報道＝ゲームメディア、未確認＝噂・リーク。手で足すときは、シリーズ情報.xlsx の「年表」に書いて 取り込み.bat を実行します。"));
  };

  function srcEl(src) {
    if (!src) return null;
    return /^https?:\/\//.test(src) ? h("a.dim", { href: src, target: "_blank", rel: "noopener" }, "出典") : h("div.dim", "出典: " + src);
  }
})();
