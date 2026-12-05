/* 画面の共通部品: 要素作成・トースト・下から出るシート・一覧から選ぶ画面 */
(function () {
  "use strict";
  const App = (window.App = window.App || {});

  // h("div.card", {onclick}, "文字", 子要素…)   文字は textContent で入れる（Excel の文字をそのまま表示しても安全）
  function h(sel, attrs, ...kids) {
    const m = sel.match(/^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i);
    const el = document.createElement((m && m[1]) || "div");
    if (m && m[2]) for (const p of m[2].match(/[.#][\w-]+/g)) p[0] === "." ? el.classList.add(p.slice(1)) : (el.id = p.slice(1));
    if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else if (k === "value") el.value = v;
      else if (k === "checked") el.checked = !!v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    const add = (k) => {
      if (k === null || k === undefined || k === false) return;
      if (Array.isArray(k)) return k.forEach(add);
      el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    };
    kids.forEach(add);
    return el;
  }
  App.h = h;

  // 検索用に文字をそろえる（カタカナ→ひらがな・全角英数→半角・小文字）。「こうげき」で「攻撃」は無理だが「らんなー」で「ランナー」は引ける
  App.norm = (str) => String(str || "").normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  App.matcher = (q) => { const words = App.norm(q).trim().split(/\s+/).filter(Boolean); return (text) => { const t = App.norm(text); return words.every((w) => t.includes(w)); }; };

  App.toast = function (msg) {
    const t = document.getElementById("toast");
    t.textContent = msg; t.classList.add("show");
    clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.remove("show"), 2200);
  };

  // 下から出るシート。戻り値の close() で閉じる
  App.sheet = function (title, body, foot, opts) {
    opts = opts || {};
    const root = document.getElementById("sheet-root");
    const back = h("div.sheet-back", { role: "dialog", "aria-modal": "true", "aria-label": title });
    const close = () => {
      if (!back.isConnected) return;
      back.remove(); document.removeEventListener("keydown", esc);
      if (opts.onClose) opts.onClose();
      // 開いている間にほかの端末の変更が届いていたら、閉じたときに描き直す
      if (App.pendingRender && !root.querySelector(".sheet-back")) { App.pendingRender = false; App.render(); }
    };
    const esc = (e) => e.key === "Escape" && root.lastElementChild === back && close(); // 重なっているときは一番上だけ閉じる
    back.addEventListener("click", (e) => e.target === back && close());
    document.addEventListener("keydown", esc);
    const sheet = h("div.sheet" + (opts.wide ? ".wide" : ""),
      h("div.sheet-head", h("h3", title), opts.head || null, h("button.icon-btn", { "aria-label": "閉じる", onclick: close }, "✕")),
      h("div.sheet-body", body),
      foot ? h("div.sheet-foot", foot) : null);
    back.appendChild(sheet); root.appendChild(back);
    return { close, el: sheet };
  };

  App.confirm = function (msg, okLabel, onOk) {
    const s = App.sheet("確認", h("p", msg), [
      h("button.btn.grow", { onclick: () => s.close() }, "やめる"),
      h("button.btn.danger.grow", { onclick: () => { s.close(); onOk(); } }, okLabel || "OK"),
    ]);
  };

  App.prompt = function (title, value, onOk) {
    const inp = h("input", { type: "text", value: value || "" });
    const s = App.sheet(title, inp, [
      h("button.btn.grow", { onclick: () => s.close() }, "やめる"),
      h("button.btn.primary.grow", { onclick: () => { s.close(); onOk(inp.value.trim()); } }, "OK"),
    ]);
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); s.close(); onOk(inp.value.trim()); } });
    setTimeout(() => inp.focus(), 50);
  };

  /* 一覧から選ぶ画面（検索つき）。誤入力を防ぐため、名前は必ずこの一覧から選ぶ
   * items: [{ value, label, sub, group }]   onPick(value)   opts: { allowNone, noneLabel, filters:[{label, test}] } */
  App.picker = function (title, items, onPick, opts) {
    opts = opts || {};
    const q = h("input", { type: "search", placeholder: "名前・スキルで検索（ひらがな可）", "aria-label": "検索" });
    const list = h("div");
    let filter = null;
    const fbar = opts.filters ? h("div.chips", { style: { margin: "8px 0" } }, opts.filters.map((f) => {
      const b = h("button.chip", { "aria-pressed": "false", onclick: () => {
        filter = filter === f ? null : f;
        fbar.querySelectorAll(".chip").forEach((x) => x.setAttribute("aria-pressed", "false"));
        if (filter) b.setAttribute("aria-pressed", "true");
        render();
      } }, f.label);
      return b;
    })) : null;
    let s;
    function render() {
      const match = App.matcher(q.value);
      list.textContent = "";
      if (opts.allowNone) list.appendChild(h("button.pick-item", { onclick: () => { s.close(); onPick(null); } }, h("div.nm", opts.noneLabel || "（外す）")));
      let n = 0, group = null;
      for (const it of items) {
        if (filter && !filter.test(it)) continue;
        if (!match(it.label + " " + (it.sub || "") + " " + (it.search || "") + " " + (it.group || "") + " " + (it.y || ""))) continue;
        if (++n > 300) { list.appendChild(h("p.dim", "300件を超えたので省略しています。検索で絞り込んでください")); break; }
        if (it.group && it.group !== group) { group = it.group; list.appendChild(h("div.group-label", group)); }
        list.appendChild(h("button.pick-item" + (it.value === opts.selected ? ".sel" : ""), { onclick: () => { s.close(); onPick(it.value); } },
          h("div.nm", it.label), it.sub ? h("div.sk", it.sub) : null));
      }
      if (!n) list.appendChild(h("p.empty", "見つかりません"));
    }
    q.addEventListener("input", render);
    s = App.sheet(title, [q, fbar, h("div", { style: { height: "8px" } }), list]);
    render();
    setTimeout(() => q.focus(), 50);
  };

  // 「項目, 値, 項目, 値…」を2列の表にする（null の組は飛ばす）
  App.kv = function (...args) {
    const flat = args.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false);
    return h("div.kv", flat.map((x) => h("div", x)));
  };

  // 属性の小さな札
  const EL_CLASS = { 火: "el-fire", 水: "el-water", 雷: "el-thunder", 氷: "el-ice", 龍: "el-dragon" };
  App.elTag = (e) => h("span.el." + (EL_CLASS[e] || "el-other"), e);
  App.skText = (sk) => (sk || []).map(([n, lv]) => n + " Lv" + lv).join("、");
  App.slotText = (sl) => (sl || []).map((s) => (typeof s === "object" ? (s.type === "武器" ? "武" : s.type === "防具" ? "防" : "") + "①②③④"[s.lv - 1] : "①②③④"[s - 1])).join("") || "ー";
})();
