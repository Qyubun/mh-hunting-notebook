/* 所持品の登録（シリーズごと・Excel とは別管理）
 *  鑑定護石: レア度・スキル（最大数はルール）・スロット（種類とLv）。連続で素早く入力できる
 *  特殊武器（ワイルズはアーティア）: 武器種・属性・スロット・シリーズ/グループスキル・ボーナスのメモ */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  // 前回の状態を保存して戻す
  const U = () => App.uiState("owned", { tab: "charm", sortBy: "new", skillFilter: "" });

  (App.pages = App.pages || {}).owned = function (view, s) {
    if (!s.hasEquip) return App.noEquip(view, s, "所持品の登録");
    App.seriesData(s.id, (data) => {
      if (!data) return;
      const R = data.rules;
      if (!R.customCharm.enabled && !R.customWeapon.name) return view.appendChild(h("p.empty", "このシリーズには登録する所持品がありません"));
      const tabs = [];
      if (R.customCharm.enabled) tabs.push(["charm", "鑑定護石"]);
      if (R.customWeapon.name) tabs.push(["weapon", R.customWeapon.name + "武器"]);
      if (!tabs.some(([v]) => v === U().tab)) U().tab = tabs[0][0];
      view.append(
        h("div.seg", tabs.map(([v, t]) => h("button", { "aria-pressed": String(U().tab === v), onclick: () => { U().tab = v; App.render(); } }, t))),
        h("p.dim", "ここで登録したものは、シミュレーターの検索で自動的に候補に入ります。Excel とは別に、このブラウザへ保存されます。"));
      if (U().tab === "charm") charmPage(view, data); else weaponPage(view, data);
    });
  };

  // ---------- スキル選択（一覧から選ぶ・入力ミス防止） ----------
  function skillPick(data, kinds, onPick, current) {
    const items = data.skills.filter((x) => !kinds || kinds.includes(x.kind))
      .sort((a, b) => a.kind.localeCompare(b.kind, "ja") || a.n.localeCompare(b.n, "ja"))
      .map((x) => ({ value: x.n, label: x.n, sub: (x.max ? "最大Lv" + x.max + "　" : "") + (x.desc || ""), group: x.kind + "スキル" }));
    App.picker("スキルを選ぶ", items, onPick, { allowNone: true, noneLabel: "（なし）", selected: current });
  }

  // ======================================================= 鑑定護石
  function charmPage(view, data) {
    const R = data.rules;
    const own = Store.owned(data.id);
    const maxSk = R.customCharm.maxSkills, maxSl = R.customCharm.maxSlots;
    const kinds = Object.keys(R.kindToSlot).length ? Object.keys(R.kindToSlot) : null;
    let form = blankForm(null);
    let editing = null;
    function blankForm(rare) {
      return { r: rare, sk: Array.from({ length: maxSk }, () => [null, 0]), sl: Array.from({ length: maxSl }, () => ({ type: null, lv: 0 })), memo: "" };
    }
    const formBox = h("div");
    const listBox = h("div");

    function drawForm() {
      formBox.textContent = "";
      if (!editing) formBox.appendChild(h("p.dim", "「登録して次へ」で続けて入力できます。登録した分は後ろの一覧にすぐ出ます。"));
      // レア度
      formBox.appendChild(h("div.group-label", "レア度"));
      formBox.appendChild(h("div.lv-btns", [5, 6, 7, 8].map((r) => h("button", { "aria-pressed": String(form.r === r), onclick: () => { form.r = form.r === r ? null : r; drawForm(); } }, r)).concat(
        [h("button", { "aria-pressed": String(form.r === null), onclick: () => { form.r = null; drawForm(); }, style: { minWidth: "64px" } }, "不明")])));
      // スキル
      form.sk.forEach((pair, i) => {
        const info = pair[0] ? data.skills.find((x) => x.n === pair[0]) : null;
        const max = (info && info.max) || 5;
        formBox.appendChild(h("div.group-label", "スキル" + (i + 1)));
        formBox.appendChild(h("button.pick-item", { onclick: () => skillPick(data, kinds, (v) => { form.sk[i] = [v, v ? Math.min(pair[1] || 1, (data.skills.find((x) => x.n === v) || {}).max || 5) : 0]; drawForm(); }, pair[0]) },
          h("div.nm", pair[0] || "タップしてスキルを選ぶ"), info ? h("div.sk", info.kind + "スキル　最大Lv" + (info.max || "?")) : null));
        if (pair[0]) formBox.appendChild(h("div.lv-btns", Array.from({ length: max }, (_, k) => k + 1).map((lv) =>
          h("button", { "aria-pressed": String(pair[1] === lv), onclick: () => { pair[1] = lv; drawForm(); } }, "Lv" + lv))));
      });
      // スロット
      formBox.appendChild(h("div.group-label", "スロット（種類とLv）"));
      form.sl.forEach((sl, i) => {
        formBox.appendChild(h("div.row", { style: { marginBottom: "6px" } },
          h("div.seg.grow", [[null, "なし"], ...R.slotTypes.map((t) => [t, t])].map(([t, lab]) =>
            h("button", { "aria-pressed": String(sl.type === t), onclick: () => { sl.type = t; if (t && !sl.lv) sl.lv = 1; if (!t) sl.lv = 0; drawForm(); } }, lab))),
          sl.type ? h("div.lv-btns", Array.from({ length: R.slotMax }, (_, k) => k + 1).map((lv) =>
            h("button", { "aria-pressed": String(sl.lv === lv), onclick: () => { sl.lv = lv; drawForm(); } }, "①②③④"[lv - 1]))) : null));
      });
      const memo = h("input", { type: "text", value: form.memo, placeholder: "メモ（任意）" });
      memo.addEventListener("input", () => (form.memo = memo.value));
      formBox.appendChild(h("div", { style: { height: "6px" } }));
      formBox.appendChild(memo);
      formBox.appendChild(h("div.row", { style: { marginTop: "10px" } },
        h("button.btn", { onclick: () => sheet && sheet.close() }, editing ? "やめる" : "閉じる"),
        h("button.btn.primary.grow", { onclick: saveForm }, editing ? "変更を保存" : "登録して次へ")));
    }
    function saveForm() {
      const sk = form.sk.filter(([n, lv]) => n && lv > 0).map(([n, lv]) => [n, lv]);
      const sl = form.sl.filter((x) => x.type && x.lv > 0).map((x) => ({ type: x.type, lv: x.lv })).sort((a, b) => a.type.localeCompare(b.type) || b.lv - a.lv);
      if (!sk.length && !sl.length) return App.toast("スキルかスロットを入れてください");
      const names = sk.map((x) => x[0]);
      if (new Set(names).size !== names.length) return App.toast("同じスキルが2つあります");
      if (editing) {
        Object.assign(editing, { r: form.r, sk, sl, memo: form.memo, updated: Store.today() });
        App.toast("変更しました");
      } else {
        own.charms.push({ id: Store.uid("o:c"), r: form.r, sk, sl, memo: form.memo, added: Store.today() });
        App.toast("登録しました（" + own.charms.length + "個目）");
      }
      Store.save();
      const wasEdit = !!editing || (sheet && sheet.editMode);
      form = blankForm(form.r); // レア度は続けて入力しやすいよう残す
      drawList();
      if (wasEdit) { editing = null; if (sheet) sheet.close(); }
      else { drawForm(); if (sheet) sheet.el.querySelector(".sheet-body").scrollTop = 0; }
    }
    let sheet = null;
    function openForm() {
      formBox.textContent = "";
      const isEdit = !!editing;
      sheet = App.sheet(isEdit ? "護石を編集" : "鑑定護石を登録", formBox, null, { onClose: () => { editing = null; form = blankForm(form.r); sheet = null; } });
      sheet.editMode = isEdit;
      drawForm();
    }
    function drawList() {
      listBox.textContent = "";
      const allSk = [...new Set(own.charms.flatMap((c) => c.sk.map((x) => x[0])))].sort((a, b) => a.localeCompare(b, "ja"));
      const fsel = h("select", { "aria-label": "スキルで絞り込み" }, [h("option", { value: "" }, "スキル: すべて"), ...allSk.map((n) => h("option", { value: n, selected: n === U().skillFilter ? "" : null }, n))]);
      fsel.addEventListener("change", () => { U().skillFilter = fsel.value; drawList(); });
      const ssel = h("select", { "aria-label": "並び替え" }, [["new", "新しい順"], ["rare", "レア度順"], ["skill", "スキル名順"], ["slot", "スロットの多い順"]].map(([v, t]) => h("option", { value: v, selected: v === U().sortBy ? "" : null }, t)));
      ssel.addEventListener("change", () => { U().sortBy = ssel.value; drawList(); });
      let list = own.charms.filter((c) => !U().skillFilter || c.sk.some((x) => x[0] === U().skillFilter));
      const sv = (c) => c.sl.reduce((a, x) => a + x.lv, 0);
      list = list.slice().sort(U().sortBy === "rare" ? (a, b) => (b.r || 0) - (a.r || 0) : U().sortBy === "skill" ? (a, b) => ((a.sk[0] || [""])[0]).localeCompare((b.sk[0] || [""])[0], "ja") : U().sortBy === "slot" ? (a, b) => sv(b) - sv(a) : (a, b) => String(b.added || "").localeCompare(String(a.added || "")) || own.charms.indexOf(b) - own.charms.indexOf(a));
      listBox.append(h("h3", `登録済み ${own.charms.length}個` + (U().skillFilter ? `（表示 ${list.length}）` : "")), h("div.two", fsel, ssel), h("div", { style: { height: "8px" } }));
      if (!list.length) listBox.appendChild(h("p.empty", "まだ登録はありません"));
      for (const c of list) {
        listBox.appendChild(h("div.card",
          h("div.row",
            h("div.grow",
              h("div.card-title", (c.r ? "レア" + c.r + "　" : "") + (c.sk.map(([n, lv]) => n + " Lv" + lv).join(" / ") || "スキルなし")),
              h("div.meta", "スロット " + (App.slotText(c.sl)) + (c.memo ? "　" + c.memo : ""))),
            h("button.btn.small", { onclick: () => { editing = c; form = { r: c.r || null, sk: Array.from({ length: maxSk }, (_, i) => c.sk[i] ? c.sk[i].slice() : [null, 0]), sl: Array.from({ length: maxSl }, (_, i) => c.sl[i] ? Object.assign({}, c.sl[i]) : { type: null, lv: 0 }), memo: c.memo || "" }; openForm(); } }, "編集"),
            h("button.btn.small.danger", { onclick: () => App.confirm("この護石を削除しますか？", "削除", () => { own.charms.splice(own.charms.indexOf(c), 1); Store.save(); drawList(); App.toast("削除しました"); }) }, "削除"))));
      }
    }
    view.append(h("button.btn.primary.block", { onclick: () => { editing = null; openForm(); } }, "＋ 鑑定護石を登録"), listBox);
    drawList();
  }

  // ======================================================= アーティアなど特殊武器
  function weaponPage(view, data) {
    const R = data.rules;
    const own = Store.owned(data.id);
    const label = R.customWeapon.name;
    const list = h("div");
    function draw() {
      list.textContent = "";
      list.appendChild(h("h3", `登録済み ${own.weapons.length}本`));
      if (!own.weapons.length) list.appendChild(h("p.empty", "まだ登録はありません"));
      for (const w of own.weapons) {
        list.appendChild(h("div.card",
          h("div.card-title", w.n || label + "（" + w.t + "）"),
          h("div.meta", [w.t, w.el || "無属性", "スロット " + App.slotText(w.sl)].join("・")),
          w.sk.length ? h("div", w.sk.map(([n]) => h("span.tag.gold", n + " +1"))) : null,
          w.bonus ? h("div.sub", "ボーナス: " + w.bonus) : null,
          w.memo ? h("div.sub", w.memo) : null,
          h("div.row", { style: { marginTop: "8px" } },
            h("button.btn.small", { onclick: () => edit(w) }, "編集"),
            h("button.btn.small", { onclick: () => { const c = JSON.parse(JSON.stringify(w)); c.id = Store.uid("o:w"); own.weapons.push(c); Store.save(); draw(); App.toast("複製しました"); } }, "複製"),
            h("button.btn.small.danger", { onclick: () => App.confirm("この武器を削除しますか？", "削除", () => { own.weapons.splice(own.weapons.indexOf(w), 1); Store.save(); draw(); App.toast("削除しました"); }) }, "削除"))));
      }
    }
    function edit(src) {
      const w = src ? JSON.parse(JSON.stringify(src)) : { id: Store.uid("o:w"), t: R.weaponTypes[0] || "", n: "", el: "", sl: [3, 3, 3].map((lv) => ({ type: R.weaponSlotType, lv })), sk: [], bonus: "", memo: "" };
      while (w.sl.length < 3) w.sl.push({ type: R.weaponSlotType, lv: 0 }); // 「なし」にしたスロットも編集できるように
      const body = h("div");
      function drawE() {
        body.textContent = "";
        const t = h("select", { "aria-label": "武器種" }, R.weaponTypes.map((x) => h("option", { value: x, selected: x === w.t ? "" : null }, x)));
        t.addEventListener("change", () => (w.t = t.value));
        const el = h("select", { "aria-label": "属性" }, ["", ...R.elements].map((x) => h("option", { value: x, selected: x === w.el ? "" : null }, x || "無属性")));
        el.addEventListener("change", () => (w.el = el.value));
        const nm = h("input", { type: "text", value: w.n, placeholder: "名前（任意。例: 火属性 会心ボーナス）" });
        nm.addEventListener("input", () => (w.n = nm.value));
        const bonus = h("input", { type: "text", value: w.bonus, placeholder: "例: 生産 攻撃増強×3／復元 攻撃強化×2 会心×1…" });
        bonus.addEventListener("input", () => (w.bonus = bonus.value));
        const memo = h("textarea", { placeholder: "その他の特徴・メモ" }, w.memo || "");
        memo.addEventListener("input", () => (w.memo = memo.value));
        body.append(
          h("label.field", h("span", "武器種"), t),
          h("label.field", h("span", "属性"), el),
          h("label.field", h("span", "名前"), nm),
          h("div.group-label", "スロット（" + R.weaponSlotType + "用）"));
        w.sl.forEach((sl, i) => body.appendChild(h("div.row", { style: { marginBottom: "6px" } }, h("span.dim", "スロット" + (i + 1)),
          h("div.lv-btns", [0, ...Array.from({ length: R.slotMax }, (_, k) => k + 1)].map((lv) =>
            h("button", { "aria-pressed": String(sl.lv === lv), onclick: () => { sl.lv = lv; drawE(); } }, lv ? "①②③④"[lv - 1] : "なし"))))));
        for (const kind of R.customWeapon.skillKinds) {
          const cur = (w.sk.find(([n]) => (data.skills.find((x) => x.n === n) || {}).kind === kind) || [null])[0];
          body.append(h("div.group-label", kind + "スキル（防具1部位ぶん +1 として数える）"),
            h("button.pick-item", { onclick: () => skillPick(data, [kind], (v) => {
              w.sk = w.sk.filter(([n]) => (data.skills.find((x) => x.n === n) || {}).kind !== kind);
              if (v) w.sk.push([v, 1]);
              drawE();
            }, cur) }, h("div.nm", cur || "なし（タップして選ぶ）")));
        }
        body.append(h("label.field", { style: { marginTop: "10px" } }, h("span", "ボーナス（メモ。計算には使いません）"), bonus), h("label.field", h("span", "メモ"), memo));
      }
      drawE();
      const sh = App.sheet(src ? label + "武器を編集" : label + "武器を登録", body, [
        h("button.btn.grow", { onclick: () => sh.close() }, "やめる"),
        h("button.btn.primary.grow", { onclick: () => {
          w.sl = w.sl.filter((x) => x.lv > 0).concat(w.sl.filter((x) => !x.lv)).map((x) => ({ type: R.weaponSlotType, lv: x.lv }));
          const save = Object.assign({}, w, { sl: w.sl.filter((x) => x.lv > 0), updated: Store.today() });
          const i = own.weapons.findIndex((x) => x.id === w.id);
          if (i >= 0) own.weapons[i] = save; else own.weapons.push(save);
          Store.save(); sh.close(); draw(); App.toast("保存しました");
        } }, "保存"),
      ]);
    }
    view.append(h("button.btn.primary.block", { onclick: () => edit(null) }, "＋ " + label + "武器を登録"), list);
    draw();
  }
})();
