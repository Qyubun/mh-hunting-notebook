/* 装備メモの「辞典」: スキル・武器・防具・装飾品・護石を検索して見る（装備データのあるシリーズ）
 * スキルの詳細には「そのスキルが付く装備」の一覧を出す。詳細の画面はシミュレーターの ⓘ からも開く */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const U = () => App.uiState("dict", { tab: "skill", q: "", kind: "", wt: "", part: "", dtype: "", dlv: 0 });
  const TABS = [["skill", "スキル"], ["weapon", "武器"], ["armor", "防具"], ["deco", "装飾品"], ["charm", "護石"]];
  const RES = ["火", "水", "雷", "氷", "龍"];
  const PAGE = 120;

  // スキルごとに「付く装備」を引けるようにする（1回だけ作る）
  const byData = {};
  App.skillOwners = function (data) {
    if (byData[data.id]) return byData[data.id];
    const m = new Map();
    const add = (kind, it) => (it.sk || []).forEach(([n, lv]) => { if (!m.has(n)) m.set(n, []); m.get(n).push({ kind, it, lv }); });
    data.armor.forEach((x) => !x.lb && add("armor", x)); // 限界突破後（＋）は前と同じスキルなので数えない
    data.weapons.forEach((x) => add("weapon", x));
    data.decos.forEach((x) => add("deco", x));
    data.charms.forEach((x) => add("charm", x));
    return (byData[data.id] = m);
  };
  App.skillCats = (data) => [...new Set(data.skills.map((s) => s.cat).filter(Boolean))];

  // ---------- 詳細 ----------
  // opts.onAdd(name, lv): シミュの条件に入れるボタンを出す
  App.skillDetail = function (data, name, opts) {
    opts = opts || {};
    const s = App.index(data).skill.get(name);
    if (!s) return App.toast("「" + name + "」はデータにありません");
    const R = data.rules;
    const tiers = data.sets[name] || [];
    const owners = App.skillOwners(data).get(name) || [];
    const isSet = R.setKinds.includes(s.kind);
    const body = [
      h("div", h("span.tag.gold", s.kind + "スキル"), s.cat ? h("span.tag", s.cat) : null, s.max ? h("span.tag", "最大 Lv" + s.max) : null),
      s.desc ? h("p", s.desc) : h("p.dim", "説明はデータにありません（未確認）"),
      tiers.length ? [h("div.group-label", "段階（必要な部位数）"), h("table.skill-table", h("tbody", tiers.map((t) => h("tr", h("td", { style: { whiteSpace: "nowrap" } }, t.need + "部位"), h("td", h("b", t.name || ""), t.effect ? h("div.dim", t.effect) : null)))))] : null,
      R.kindToSlot[s.kind] ? h("p.dim", R.kindToSlot[s.kind] + "スロットの装飾品で付けられます") : isSet ? h("p.dim", "装飾品では付けられません（防具" + (R.customWeapon.name ? "・" + R.customWeapon.name : "") + "で数える）") : null,
    ];
    const groups = [["armor", "防具"], ["weapon", "武器"], ["deco", "装飾品"], ["charm", "護石"]];
    for (const [k, lab] of groups) {
      const l = owners.filter((o) => o.kind === k);
      if (!l.length) continue;
      body.push(h("div.group-label", `${lab}（${l.length}）`));
      const box = h("div.chips");
      const show = (n) => {
        box.textContent = "";
        l.slice(0, n).forEach((o) => box.appendChild(h("button.chip", { onclick: () => App.itemDetail(data, o.it, opts) },
          o.it.n + (k === "weapon" ? "（" + o.it.t + "）" : "") + " Lv" + o.lv)));
        if (l.length > n) box.appendChild(h("button.chip", { onclick: () => show(l.length) }, `ほか${l.length - n}件を表示`));
      };
      show(40);
      body.push(box);
    }
    if (!owners.length) body.push(h("p.dim", "このスキルが付く装備はデータにありません"));
    let sh;
    const foot = opts.onAdd ? [h("button.btn.grow", { onclick: () => sh.close() }, "閉じる"),
      h("button.btn.primary.grow", { onclick: () => { sh.close(); opts.onAdd(name, isSet && tiers.length ? tiers[tiers.length - 1].need : s.max || 1); } }, "シミュの条件に入れる")] : null;
    sh = App.sheet(name, body, foot);
  };

  App.itemDetail = function (data, it, opts) {
    const R = data.rules;
    const kind = it.virtual ? "w" : it.id && it.id[0];
    const rows = [];
    if (it.virtual) rows.push("種類", "特殊武器（所持登録なし。シミュレーターが自動で候補に入れる）", "付くスキル", (R.customWeapon.skillKinds || []).join("・") + "スキルが1つずつ（1つで防具1部位ぶん）", "武器種", it.t || "どの武器種でも");
    else if (kind === "w") rows.push("武器種", it.t, "攻撃力", it.a || "未確認", "属性", it.el ? it.el + (it.ev ? " " + it.ev : "") : "なし", "会心率", it.cr || "0%", "レア度", it.r || "未確認", "アーティア", it.art ? "はい" : null);
    if (kind === "a") rows.push("シリーズ", it.s, "部位", it.p, "防御", it.d, "耐性", RES.map((e, i) => e + " " + ((it.res || [])[i] || 0)).join("　"));
    if (kind === "a" && it.lb) rows.push("限界突破", "限界突破後の装備（スロットだけ前と違う）");
    // 限界突破でスロットが変わる防具は、前と後の両方を出す
    const lbBase = kind === "a" && it.lb ? App.findItem(data, it.base) : null;
    const lbSl = kind === "a" ? (it.lb ? (lbBase && lbBase.sl) : it.lbSl) : null;
    if (kind === "d") rows.push("Lv", it.lv, "装着先", it.type + "スロット");
    if (kind === "c" || kind === "o") rows.push("レア度", it.r || "未確認");
    const slots = kind === "d" ? [] : App.slotsOf(data, kind === "w" ? "weapon" : kind === "a" ? "頭" : "charm", it);
    App.sheet(it.n, [
      App.kv(rows),
      slots.length || lbSl ? [h("div.group-label", lbSl ? (it.lb ? "スロット（限界突破後）" : "スロット（限界突破前）") : "スロット"), slots.length ? h("div.slot-line", slots.map((sl) => h("span.slot" + (sl.type === "武器" ? ".w" : sl.type === "防具" ? ".a" : ""), h("span.lv", "①②③④"[sl.lv - 1])))) : h("p.dim", "なし")] : null,
      lbSl ? [h("div.group-label", it.lb ? "スロット（限界突破前）" : "スロット（限界突破後" + (R.lbMark ? "＝" + it.n + R.lbMark : "") + "）"), lbSl.length ? h("div.slot-line", lbSl.map((lv) => h("span.slot.a", h("span.lv", "①②③④"[lv - 1])))) : h("p.dim", "なし")] : null,
      h("div.group-label", "スキル"),
      (it.sk || []).length ? h("div.chips", it.sk.map(([n, lv]) => h("button.chip", { onclick: () => App.skillDetail(data, n, opts) }, n + " Lv" + lv))) : h("p.dim", "なし"),
    ]);
  };

  // ---------- 辞典の画面 ----------
  (App.pages = App.pages || {}).dict = function (view, s) {
    if (!s.hasEquip) return App.noEquip(view, s, "辞典");
    const wait = h("p.sub", h("span.spinner"), " 装備データを読み込み中…");
    view.appendChild(wait);
    App.seriesData(s.id, (data) => { wait.remove(); if (data) page(view, data); });
  };

  function page(view, data) {
    const R = data.rules;
    const u = U();
    const q = h("input", { type: "search", value: u.q, placeholder: "キーワードで絞り込み（ひらがな可・スキル名でも探せる）", "aria-label": "キーワード" });
    const filterBox = h("div");
    const list = h("div");
    let shown = PAGE;
    q.addEventListener("input", () => { u.q = q.value; shown = PAGE; draw(); });

    function chips(opts, cur, set) {
      return h("div.chips", { style: { margin: "8px 0" } }, opts.map(([v, lab]) => h("button.chip", { "aria-pressed": String(cur === v), onclick: () => { set(v); shown = PAGE; drawFilters(); draw(); } }, lab)));
    }
    function drawFilters() {
      filterBox.textContent = "";
      if (u.tab === "skill") {
        filterBox.appendChild(chips([["", "全種別"], ...[...new Set(data.skills.map((x) => x.kind))].map((k) => [k, k])], u.kind, (v) => (u.kind = v)));
        const cats = App.skillCats(data);
        if (cats.length) filterBox.appendChild(chips([["", "全分類"], ...cats.map((c) => ["cat:" + c, c])], u.cat || "", (v) => (u.cat = v)));
      } else if (u.tab === "weapon") {
        const sel = h("select", { "aria-label": "武器種" }, [h("option", { value: "" }, "武器種: すべて"), ...R.weaponTypes.map((t) => h("option", { value: t, selected: t === u.wt ? "" : null }, t))]);
        sel.addEventListener("change", () => { u.wt = sel.value; shown = PAGE; draw(); });
        filterBox.append(h("div", { style: { margin: "8px 0" } }, sel));
      } else if (u.tab === "armor") {
        filterBox.appendChild(chips([["", "全部位"], ...R.parts.concat(R.fullBody ? [R.fullBody] : []).map((p) => [p, p])], u.part, (v) => (u.part = v)));
      } else if (u.tab === "deco") {
        filterBox.appendChild(chips([["", "全種類"], ...R.slotTypes.map((t) => [t, t + "用"])], u.dtype, (v) => (u.dtype = v)));
        filterBox.appendChild(chips([[0, "全Lv"], ...Array.from({ length: R.slotMax }, (_, i) => [i + 1, "Lv" + (i + 1)])], u.dlv, (v) => (u.dlv = v)));
      }
    }
    function items() {
      const m = App.matcher(u.q);
      const skx = (it) => (it.sk || []).map(([n]) => n + " " + ((App.index(data).skill.get(n) || {}).y || "")).join(" ");
      if (u.tab === "skill") return data.skills.filter((x) => (!u.kind || x.kind === u.kind) && (!u.cat || "cat:" + x.cat === u.cat) && m(x.n + " " + (x.y || "") + " " + (x.desc || "") + " " + (x.cat || "")))
        .map((x) => ({ it: x, title: x.n, tags: [x.kind + "スキル", x.cat, x.max ? "最大Lv" + x.max : ""], sub: x.desc || "", open: () => App.skillDetail(data, x.n) }));
      if (u.tab === "weapon") return data.weapons.filter((x) => (!u.wt || x.t === u.wt) && m(x.n + " " + (x.y || "") + " " + x.t + " " + skx(x)))
        .map((x) => ({ it: x, title: x.n, tags: [x.t, x.r ? "レア" + x.r : "", x.art ? R.customWeapon.name : ""], sub: [x.a ? "攻撃" + x.a : "", x.el ? x.el + (x.ev || "") : "", x.cr ? "会心" + x.cr : "", App.slotText(App.slotsOf(data, "weapon", x)), App.skText(x.sk)].filter(Boolean).join("　"), open: () => App.itemDetail(data, x) }));
      if (u.tab === "armor") return data.armor.filter((x) => !x.lb && (!u.part || x.p === u.part) && m(x.n + " " + (x.y || "") + " " + x.s + " " + skx(x)))
        .map((x) => ({ it: x, title: x.n, tags: [x.p, x.s, x.lbSl ? "限界突破あり" : ""], sub: ["防御" + x.d, RES.map((e, i) => e + ((x.res || [])[i] || 0)).join(" "), (x.lbSl ? "前 " : "") + (App.slotText(x.sl) || "スロットなし"), x.lbSl ? "後" + (R.lbMark || "") + " " + App.slotText(x.lbSl) : "", App.skText(x.sk)].filter(Boolean).join("　"), open: () => App.itemDetail(data, x) }));
      if (u.tab === "deco") return data.decos.filter((x) => (!u.dtype || x.type === u.dtype) && (!u.dlv || x.lv === u.dlv) && m(x.n + " " + (x.y || "") + " " + skx(x)))
        .map((x) => ({ it: x, title: x.n, tags: [x.type + "用", "Lv" + x.lv], sub: App.skText(x.sk), open: () => App.itemDetail(data, x) }));
      return data.charms.filter((x) => m(x.n + " " + (x.y || "") + " " + skx(x)))
        .map((x) => ({ it: x, title: x.n, tags: [x.r ? "レア" + x.r : ""], sub: App.skText(x.sk) + (x.sl && x.sl.length ? "　" + App.slotText(x.sl) : ""), open: () => App.itemDetail(data, x) }));
    }
    function draw() {
      list.textContent = "";
      const all = items();
      list.appendChild(h("p.dim", `${all.length}件`));
      if (!all.length) return list.appendChild(h("p.empty", "見つかりません"));
      const box = h("div.dict-list");
      all.slice(0, shown).forEach((x) => box.appendChild(h("button.dict-row", { onclick: x.open },
        h("div.row.nowrap", h("div.grow.nm", x.title), h("div", x.tags.filter(Boolean).map((t) => h("span.tag", t)))),
        x.sub ? h("div.sk", x.sub) : null)));
      list.appendChild(box);
      if (all.length > shown) list.appendChild(h("button.btn.block", { onclick: () => { shown += PAGE * 3; draw(); } }, `もっと見る（残り ${all.length - shown}件）`));
    }
    view.append(
      h("div.seg", TABS.map(([v, t]) => h("button", { "aria-pressed": String(u.tab === v), onclick: () => { u.tab = v; Store.save(); App.render(); } }, t))),
      h("div", { style: { height: "8px" } }), q, filterBox, list);
    drawFilters(); draw();
  }
})();
