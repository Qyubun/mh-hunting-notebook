/* モンスター図鑑: 検索・区分/種族/弱点/攻撃属性/登場作品での絞り込み・お気に入り・チェック・メモ */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const C = (window.MHDATA && window.MHDATA.common) || { monsters: [], appearCols: [] };
  const ELS = ["火", "水", "雷", "氷", "龍"];
  // 状態異常の文字列（例「火やられ（MH3以降）、毒」）→ ["火やられ", "毒"]。（）内の作品の注記は外す
  function statusOf(m) {
    if (m._st) return m._st;
    let t = m.status || "";
    for (let i = 0; i < 3; i++) t = t.replace(/（[^（）]*）|\([^()]*\)/g, "");
    return (m._st = [...new Set(t.split(/[、,，]/).map((x) => x.trim()).filter((x) => x && x !== "なし" && !/[（）()]/.test(x)))]);
  }
  const NO_ATK = "なし";

  (App.pages = App.pages || {}).zukan = function (view) {
    const st = Store.state;
    // 絞り込みは保存して、次に開いたときもそのまま（もっと見るの件数は戻す）
    const f = App.uiState("zukan", { q: "", cat: "", appear: "", sp: "", weak: [], atk: "", stat: "", fav: false, hunted: "" });
    f.shown = 60;
    const keep = () => Store.save();
    // 種族: 「牙獣種?」のような未確定の印は外してまとめる
    const spOf = (m) => (m.sp || "").replace(/[?？]$/, "");
    const spCount = {};
    for (const m of C.monsters) if (spOf(m)) spCount[spOf(m)] = (spCount[spOf(m)] || 0) + 1;
    const species = Object.keys(spCount).sort((a, b) => a.localeCompare(b, "ja"));
    // 登場作品: 略称に、シリーズ設定で分かる作品名を添える
    const apName = (c) => { const s = App.seriesList.find((x) => x.appearCol === c); return s ? `${c}（${s.short}）` : c; };
    const apCount = {};
    for (const m of C.monsters) for (const a of m.ap || []) apCount[a] = (apCount[a] || 0) + 1;
    const atkCount = {};
    for (const m of C.monsters) for (const a of m.atk || []) atkCount[a] = (atkCount[a] || 0) + 1;
    const atks = ELS.filter((e) => atkCount[e]).concat(Object.keys(atkCount).filter((e) => !ELS.includes(e)));
    const noAtk = C.monsters.filter((m) => !(m.atk || []).length && /^なし/.test(m.atkRaw || "")).length;
    const stCount = {};
    for (const m of C.monsters) for (const x of statusOf(m)) stCount[x] = (stCount[x] || 0) + 1;
    const stats = Object.keys(stCount).sort((a, b) => stCount[b] - stCount[a] || a.localeCompare(b, "ja"));

    const list = h("div");
    const count = h("p.dim");
    function match(m) {
      if (f.cat && m.cat !== f.cat) return false;
      if (f.appear && !(m.ap || []).includes(f.appear)) return false; // 登場作品の記録は大型だけ
      if (f.sp && spOf(m) !== f.sp) return false;
      if (f.weak.length && !(m.weak || []).some((w) => f.weak.includes(w))) return false;
      if (f.atk === NO_ATK ? ((m.atk || []).length || !/^なし/.test(m.atkRaw || "")) : f.atk && !(m.atk || []).includes(f.atk)) return false;
      if (f.stat && !statusOf(m).includes(f.stat)) return false;
      if (f.fav && !st.fav[m.n]) return false;
      if (f.hunted === "yes" && !st.hunted[m.n]) return false;
      if (f.hunted === "no" && st.hunted[m.n]) return false;
      if (f.q) {
        const hay = [m.n, m.al, m.en, m.sp, m.type, m.status].join(" ").toLowerCase();
        if (!f.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    }
    function drawList() {
      keep();
      const hit = C.monsters.filter(match);
      count.textContent = `${hit.length}体` + (f.appear ? `（${apName(f.appear)} に登場。登場作品の記録があるのは大型モンスターだけ）` : "");
      list.textContent = "";
      if (!hit.length) list.appendChild(h("p.empty", "条件に合うモンスターはいません"));
      for (const m of hit.slice(0, f.shown)) list.appendChild(card(m));
      if (hit.length > f.shown) list.appendChild(h("button.btn.block", { onclick: () => { f.shown += 100; drawList(); } }, `もっと見る（残り ${hit.length - f.shown}体）`));
    }
    function card(m) {
      const favB = h("button.star", { "aria-pressed": String(!!st.fav[m.n]), "aria-label": "お気に入り", onclick: (e) => { e.stopPropagation(); toggle("fav", m.n, favB); } }, "★");
      const chkB = h("button.check", { "aria-pressed": String(!!st.hunted[m.n]), "aria-label": "チェック", onclick: (e) => { e.stopPropagation(); toggle("hunted", m.n, chkB); } }, "✓");
      return h("div.card.tap", { onclick: () => detail(m) },
        h("div.row",
          App.monImg(m, "mon-thumb"),
          h("div.grow",
            h("div.card-title", m.n, m.al ? h("span.sub", { style: { marginLeft: "8px", fontWeight: 400 } }, m.al) : null),
            h("div.meta", [m.sp, m.type, m.first ? "初登場 " + m.first : "", m.cat !== "大型" ? m.cat : ""].filter(Boolean).join("・")),
            (m.weak && m.weak.length) ? h("div", { style: { marginTop: "4px" } }, h("span.dim", "弱点 "), m.weak.map(App.elTag)) : null,
            m.atkRaw ? h("div", { style: { marginTop: "4px" } }, h("span.dim", "攻撃 "),
              (m.atk || []).length ? m.atk.map(App.elTag) : h("span.dim", /^なし/.test(m.atkRaw) ? "無属性 " : m.atkRaw + " ")) : null,
            statusOf(m).length ? h("div", { style: { marginTop: "2px" } }, h("span.dim", "状態 "), statusOf(m).map((x) => h("span.tag" + (f.stat === x ? ".gold" : ""), x))) : null),
          favB, chkB));
    }
    function toggle(key, name, btn) {
      if (st[key][name]) delete st[key][name]; else st[key][name] = true;
      Store.save();
      btn.setAttribute("aria-pressed", String(!!st[key][name]));
      if ((key === "fav" && f.fav) || (key === "hunted" && f.hunted)) drawList();
    }

    // ---------- 絞り込み ----------
    const q = h("input", { type: "search", placeholder: "名前・別名・英名で検索", value: f.q, "aria-label": "モンスター検索" });
    q.addEventListener("input", () => { f.q = q.value.trim(); f.shown = 60; drawList(); });
    const sel = (opts, val, on, label) => {
      const s = h("select", { "aria-label": label }, opts.map(([v, t]) => h("option", { value: v, selected: v === val ? "" : null }, t)));
      s.addEventListener("change", () => { on(s.value); f.shown = 60; drawList(); });
      return s;
    };
    const catSeg = h("div.seg", [["大型", "大型"], ["小型", "小型"], ["派生作品", "派生"], ["コラボ", "コラボ"], ["", "全部"]].map(([v, t]) =>
      h("button", { "aria-pressed": String(f.cat === v), onclick: (e) => { f.cat = v; catSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.target))); f.shown = 60; drawList(); } }, t)));
    const weakChips = h("div.chips", h("span.dim", { style: { alignSelf: "center" } }, "弱点"), ELS.map((e) => {
      const b = h("button.chip", { "aria-pressed": String(f.weak.includes(e)), onclick: () => { f.weak = f.weak.includes(e) ? f.weak.filter((x) => x !== e) : f.weak.concat(e); b.setAttribute("aria-pressed", String(f.weak.includes(e))); drawList(); } }, App.elTag(e));
      return b;
    }));
    const favChip = h("button.chip", { "aria-pressed": String(f.fav), onclick: () => { f.fav = !f.fav; favChip.setAttribute("aria-pressed", String(f.fav)); drawList(); } }, "★お気に入りのみ");

    view.append(
      h("h2", "モンスター図鑑"),
      q, h("div", { style: { height: "8px" } }), catSeg, h("div", { style: { height: "10px" } }),
      h("div.two-sel",
        h("label.field", h("span", "種族"), sel([["", "すべて"], ...species.map((s) => [s, `${s}（${spCount[s]}）`])], f.sp, (v) => (f.sp = v), "種族")),
        h("label.field", h("span", "登場作品"), sel([["", "すべて"], ...C.appearCols.map((c) => [c, `${apName(c)}（${apCount[c] || 0}）`])], f.appear, (v) => (f.appear = v), "登場作品"))),
      h("div.two-sel",
        h("label.field", h("span", "攻撃属性"), sel([["", "すべて"], ...atks.map((s) => [s, `${s}（${atkCount[s]}）`]), [NO_ATK, `無属性（${noAtk}）`]], f.atk, (v) => (f.atk = v), "攻撃属性")),
        h("label.field", h("span", "状態異常"), sel([["", "すべて"], ...stats.map((s) => [s, `${s}（${stCount[s]}）`])], f.stat, (v) => (f.stat = v), "状態異常"))),
      h("details", { open: f.hunted ? "" : null }, h("summary", "その他の絞り込み"),
        h("div.stack",
          sel([["", "チェック: すべて"], ["yes", "チェック済みのみ"], ["no", "未チェックのみ"]], f.hunted, (v) => (f.hunted = v), "チェック"))),
      h("div", { style: { height: "6px" } }), weakChips,
      h("div.chips", { style: { marginTop: "6px" } }, favChip),
      count, list,
      h("p.dim", "出典: " + (C.monsterSource || "") + "（弱点・攻撃属性・状態異常の出典は各モンスターの詳細に表示。攻撃属性・状態異常の記録は大型だけ）"));
    drawList();
  };

  // モンスターのアイコン（icons/monsters/。無いとき・読めないときは頭文字の札）
  App.monImg = function (m, cls) {
    const ph = h("span.mon-ph." + cls, { "aria-hidden": "true" }, (m.n || "?").replace(/^(黒龍|祖龍|紅龍|煌黒龍)/, "").slice(0, 1));
    if (!m.img) return ph;
    const img = h("img." + cls, { src: m.img, alt: "", loading: "lazy", decoding: "async" });
    img.addEventListener("error", () => img.replaceWith(ph));
    return img;
  };

  function detail(m) {
    const st = Store.state;
    const note = h("textarea", { placeholder: "このモンスターのメモ（立ち回り・素材など）", value: st.monsterNote[m.n] || "" });
    note.addEventListener("input", () => { if (note.value.trim()) st.monsterNote[m.n] = note.value; else delete st.monsterNote[m.n]; Store.save(); });
    const link = (u) => (u && /^https?:\/\//.test(u) ? h("a", { href: u, target: "_blank", rel: "noopener" }, u.replace(/^https?:\/\//, "").slice(0, 48)) : u || "未確認");
    App.sheet(m.n, [
      m.img ? h("figure.mon-figure", App.monImg(m, "mon-large"),
        h("figcaption.dim", [m.imgFrom, m.imgKind].filter(Boolean).join("の") + (m.imgFrom || m.imgKind ? "・" : ""), "出典: ",
          /^https?:/.test(m.imgSrc || "") ? h("a", { href: m.imgSrc, target: "_blank", rel: "noopener" }, /fandom/.test(m.imgSrc) ? "Monster Hunter Wiki（Fandom）" : "Monster Hunter Wiki") : "Monster Hunter Wiki",
          "（非公式・© CAPCOM）")) : null,
      App.kv(
        "別名", m.al || "未確認", "英名", m.en || "未確認", "種族", m.sp || "未確認", "種類", m.type || "-", "初登場", m.first || "未確認", "区分", m.cat,
        m.note ? "備考" : null, m.note || null),
      m.cat === "大型" ? [
        h("h3", "登場作品"),
        h("div", m.ap.length ? m.ap.map((a) => h("span.tag.gold", a)) : h("span.dim", "記録なし")),
        h("h3", "弱点属性"),
        h("div", m.weak.length ? m.weak.map(App.elTag) : h("span.dim", "未確認")),
        m.weakDetail ? h("p.sub", m.weakDetail) : null,
        App.kv( "参照作品", m.weakRef || "-", "出典", link(m.weakSrc), "備考", m.weakNote || "-"),
        h("h3", "攻撃属性・状態異常"),
        App.kv( "攻撃属性", m.atkRaw || "未確認", "状態異常", m.status || "未確認", "出典", link(m.atkSrc)),
      ] : null,
      h("h3", "メモ"), note,
    ]);
  }
})();
