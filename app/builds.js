/* 装備構成（シリーズごと）: 一覧・新規・編集・コピー・削除。部位をタップして一覧から選ぶ
 * 保存するのは「シリーズID＋装備ID＋装飾品ID」だけ。表示のたびに元データから計算し直す */
(function () {
  "use strict";
  const App = window.App, h = App.h;

  // 装備のスロットを {type, lv} の並びにする（種類はシリーズのルールから）
  App.slotsOf = function (data, key, item) {
    if (!item) return [];
    const R = data.rules;
    const def = key === "weapon" ? R.weaponSlotType : key === "charm" ? R.charmSlotType : R.armorSlotType;
    return (item.sl || []).map((s) => (typeof s === "object" ? s : { type: def, lv: s }));
  };
  App.buildKeys = (data) => ["weapon", ...data.rules.parts, "charm"];
  App.keyLabel = (k) => (k === "weapon" ? "武器" : k === "charm" ? "護石" : k);

  // 構成から計算（発動スキル・余りスロットなど）
  App.evalBuild = function (data, b) {
    const items = {}, placement = [];
    const full = b.items[data.rules.fullBody] ? App.findItem(data, b.items[data.rules.fullBody]) : null;
    for (const k of App.buildKeys(data).concat(full ? [data.rules.fullBody] : [])) {
      if (full && data.rules.parts.includes(k)) continue;
      const it = App.findItem(data, b.items[k]);
      if (!it) continue;
      items[k] = it;
      const sl = App.slotsOf(data, k, it);
      ((b.decos || {})[k] || []).forEach((d, i) => d && sl[i] && placement.push({ owner: k, type: sl[i].type, lv: sl[i].lv, deco: d }));
    }
    return MHSolver.evaluate(data, items, placement, b.targetSkills || null);
  };
  App.missingIds = function (data, b) {
    const miss = [];
    for (const [k, id] of Object.entries(b.items || {})) if (id && !App.findItem(data, id)) miss.push(App.keyLabel(k) + ": " + id.replace(/^\w:/, ""));
    for (const [k, arr] of Object.entries(b.decos || {})) for (const id of arr || []) if (id && !App.index(data).item.get(id)) miss.push("装飾品: " + id.replace(/^\w:/, ""));
    return miss;
  };

  (App.pages = App.pages || {}).builds = function (view, s) {
    if (!s.hasEquip) return App.noEquip(view, s, "装備構成");
    const wait = h("p.sub", h("span.spinner"), " 装備データを読み込み中…");
    view.appendChild(wait);
    App.seriesData(s.id, (data) => {
      wait.remove();
      if (!data) return;
      const st = Store.state;
      const mine = st.builds.filter((b) => b.series === s.id).sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
      view.append(
        h("button.btn.primary.block", { onclick: () => App.openBuildEditor(data, null) }, "＋ 新しい構成"),
        h("p.dim", `${s.short}の構成 ${mine.length}件。シミュレーターの結果からも保存できます。`));
      if (!mine.length) view.appendChild(h("p.empty", "まだ構成はありません"));
      for (const b of mine) {
        const ev = App.evalBuild(data, b);
        const miss = App.missingIds(data, b);
        const w = ev.items.weapon;
        view.appendChild(h("div.card.tap", { onclick: () => App.openBuildEditor(data, b) },
          h("div.card-title", b.name || "（名前なし）"),
          h("div.meta", [b.target ? "狙い: " + b.target : "", "更新 " + b.updated].filter(Boolean).join("・")),
          w ? h("div.sub", w.t + "「" + w.n + "」") : null,
          h("div", { style: { marginTop: "4px" } }, ev.skills.filter((x) => !data.rules.setKinds.includes(x.kind)).slice(0, 8).map((x) => h("span.tag" + (x.target ? ".gold" : ""), x.n + " " + x.eff))),
          ev.setSkills.filter((x) => x.tiers.length).map((x) => h("span.tag.gold", x.n + "（" + x.tiers[x.tiers.length - 1].name + "）")),
          miss.length ? h("div.notice.bad", { style: { marginTop: "6px" } }, "元データに見つからない装備: " + miss.join("、")) : null,
          h("div.row", { style: { marginTop: "8px" } },
            h("button.btn.small", { onclick: (e) => { e.stopPropagation(); const c = JSON.parse(JSON.stringify(b)); c.id = Store.uid("b"); c.name = (b.name || "") + "（コピー）"; c.updated = Store.today(); st.builds.push(c); Store.save(); App.render(); App.toast("コピーしました"); } }, "コピー"),
            h("button.btn.small.danger", { onclick: (e) => { e.stopPropagation(); App.confirm(`「${b.name}」を削除しますか？`, "削除", () => { st.builds = st.builds.filter((x) => x.id !== b.id); Store.save(); App.render(); App.toast("削除しました"); }); } }, "削除"))));
      }
    });
  };

  // ---------- 編集画面 ----------
  App.openBuildEditor = function (data, src, opts) {
    opts = opts || {};
    const st = Store.state;
    const isNew = !src || opts.fromSim;
    const b = src ? JSON.parse(JSON.stringify(src)) : { id: Store.uid("b"), series: data.id, name: "", items: {}, decos: {}, target: "", note: "", updated: "" };
    if (opts.fromSim) b.id = Store.uid("b");
    if (src && !opts.fromSim && App.addRecent) App.addRecent({ kind: "build", key: "build:" + b.id, id: b.id, series: b.series, label: b.name || "（名前なし）", hash: "#equip/builds" });
    const R = data.rules;
    const C = window.MHDATA.common;
    const seriesMeta = App.seriesList.find((x) => x.id === data.id) || {};

    const name = h("input", { type: "text", value: b.name, placeholder: "例: 太刀 会心特化" });
    const target = h("input", { type: "text", value: b.target, placeholder: "狙うモンスター（一覧から選ぶか自由入力）", list: "dl-monsters" });
    const dl = h("datalist#dl-monsters", C.monsters.filter((m) => m.cat === "大型" && (!seriesMeta.appearCol || m.ap.includes(seriesMeta.appearCol))).map((m) => h("option", { value: m.n })));
    const note = h("textarea", { placeholder: "立ち回りメモ" }, b.note || "");
    const equipBox = h("div");
    const skillBox = h("div");

    function draw() {
      equipBox.textContent = "";
      const fullId = b.items[R.fullBody];
      for (const k of App.buildKeys(data)) {
        const isPart = R.parts.includes(k);
        if (isPart && fullId && k !== R.parts[0]) continue;
        const key = isPart && fullId ? R.fullBody : k;
        const it = App.findItem(data, b.items[key]);
        const slots = App.slotsOf(data, key, it);
        const decos = (b.decos[key] = (b.decos[key] || []).slice(0, slots.length));
        equipBox.appendChild(h("div.equip",
          h("div.part", isPart && fullId ? R.fullBody : App.keyLabel(k)),
          h("div",
            h("button.pick", { onclick: () => pickItem(k) },
              h("div.nm", it ? it.n : b.items[key] ? "（データに無い: " + b.items[key] + "）" : "タップして選ぶ"),
              it ? h("div.sk", [k === "weapon" && it.t ? it.t : "", App.skText(it.sk), it.d ? "防御" + it.d : ""].filter(Boolean).join("　")) : null),
            slots.length ? h("div.slot-line", slots.map((sl, i) => {
              const d = decos[i] ? App.index(data).item.get(decos[i]) : null;
              return h("button.slot" + (sl.type === "武器" ? ".w" : sl.type === "防具" ? ".a" : "") + (d ? ".filled" : ""), { onclick: () => pickDeco(key, i, sl) },
                h("span.lv", "①②③④"[sl.lv - 1]), d ? d.n : "空き");
            })) : null)));
      }
      const ev = App.evalBuild(data, b);
      skillBox.textContent = "";
      skillBox.appendChild(skillTable(ev, data));
    }
    function pickItem(k) {
      let items = [], filters = null;
      if (k === "weapon") {
        // 巨戟アーティアはスキルなしで選べる（スキル付きはシミュの結果から保存する）
        items = (R.customWeapon.name ? [MHSolver.artiaItem(data, [])].map((w) => ({ value: w.id, label: w.n, sub: App.slotText(App.slotsOf(data, "weapon", w)), group: "特殊武器" })) : [])
          .concat(data.weapons.map((w) => ({ value: w.id, label: w.n, sub: [w.t, w.a ? "攻" + w.a : "", w.el ? w.el + (w.ev || "") : "", App.slotText(w.sl), App.skText(w.sk)].filter(Boolean).join("　"), group: w.t, search: w.t })));
        filters = R.weaponTypes.map((t) => ({ label: t, test: (it) => it.search === t }));
      } else if (k === "charm") {
        items = App.ownedForSolver(data).charms.map((c) => ({ value: c.id, label: c.n, sub: App.skText(c.sk) + "　" + App.slotText(c.sl), group: "所持している鑑定護石" }))
          .concat(data.charms.map((c) => ({ value: c.id, label: c.n, sub: [c.r ? "レア" + c.r : "", App.skText(c.sk)].filter(Boolean).join("　"), group: "護石" })));
      } else {
        const list = data.armor.filter((a) => a.p === k || (k === R.parts[0] && a.p === R.fullBody));
        items = list.map((a) => ({ value: a.id, label: a.n + (a.p === R.fullBody ? "（" + R.fullBody + "）" : ""), sub: ["防御" + (a.d || 0), App.slotText(a.sl), App.skText(a.sk)].join("　"), group: a.s }));
      }
      App.picker(App.keyLabel(k) + "を選ぶ", items, (v) => {
        const it = App.findItem(data, v);
        if (it && it.p === R.fullBody) { for (const p of R.parts) { delete b.items[p]; delete b.decos[p]; } b.items[R.fullBody] = v; b.decos[R.fullBody] = []; }
        else {
          if (R.parts.includes(k) && b.items[R.fullBody]) { delete b.items[R.fullBody]; delete b.decos[R.fullBody]; }
          b.items[k] = v; b.decos[k] = [];
        }
        draw();
      }, { allowNone: true, filters, selected: b.items[k] });
    }
    function pickDeco(key, i, sl) {
      const list = data.decos.filter((d) => d.type === sl.type && d.lv <= sl.lv).sort((a, b) => b.lv - a.lv || a.n.localeCompare(b.n, "ja"));
      App.picker(`装飾品（${sl.type}スロット Lv${sl.lv}）`, list.map((d) => ({ value: d.id, label: d.n, sub: "Lv" + d.lv + "　" + App.skText(d.sk), group: "Lv" + d.lv })), (v) => {
        b.decos[key][i] = v; draw();
      }, { allowNone: true, noneLabel: "（空ける）", selected: b.decos[key][i] });
    }

    const sh = App.sheet(isNew ? "新しい構成" : "構成を編集", [
      h("label.field", h("span", "構成の名前"), name),
      h("label.field", h("span", "狙うモンスター"), target, dl),
      h("h3", "装備"), equipBox,
      h("h3", "発動スキル"), skillBox,
      h("label.field", h("span", "立ち回りメモ"), note),
      b.updated ? h("p.dim", "更新日: " + b.updated) : null,
    ], [
      h("button.btn.grow", { onclick: () => sh.close() }, "閉じる"),
      h("button.btn.primary.grow", { onclick: () => {
        b.name = name.value.trim() || "名前なしの構成"; b.target = target.value.trim(); b.note = note.value; b.updated = Store.today(); b.series = data.id;
        const i = st.builds.findIndex((x) => x.id === b.id);
        if (i >= 0) st.builds[i] = b; else st.builds.push(b);
        if (App.addRecent) App.addRecent({ kind: "build", key: "build:" + b.id, id: b.id, series: b.series, label: b.name, hash: "#equip/builds" });
        Store.save(); sh.close(); App.toast("保存しました");
        if (opts.fromSim) location.hash = "equip/builds"; else App.render();
      } }, "保存"),
    ]);
    draw();
  };

  // 発動スキルの表（構成とシミュレーター共通）
  App.skillTable = skillTable;
  function skillTable(ev, data) {
    const R = data.rules;
    const rows = ev.skills.filter((s) => !R.setKinds.includes(s.kind));
    const wrap = h("div");
    if (!rows.length && !ev.setSkills.length) { wrap.appendChild(h("p.dim", "スキルはまだありません")); return wrap; }
    wrap.appendChild(h("table.skill-table", h("tbody", rows.map((s) => {
      const short = s.target && Math.min(s.lv, s.max || 99) < s.target;
      return h("tr" + (s.target ? ".target" : "") + (short ? ".short" : ""),
        h("td", s.n, s.kind ? h("span.dim", " " + s.kind) : null),
        h("td.lv", "Lv" + s.eff + (s.max ? "/" + s.max : ""), s.max ? h("span.bar", h("i", { style: { width: Math.min(100, (s.eff / s.max) * 100) + "%" } })) : null,
          s.target ? h("div.dim", "目標 " + s.target) : null,
          s.over ? h("div.dim", { style: { color: "var(--red)" } }, "上限超過 +" + s.over) : null));
    }))));
    if (ev.setSkills.length) {
      wrap.appendChild(h("div.group-label", "シリーズ・グループスキル"));
      for (const x of ev.setSkills) {
        const last = x.tiers[x.tiers.length - 1];
        wrap.appendChild(h("div", { style: { fontSize: "14px", margin: "4px 0" } },
          h("span" + (last ? ".tag.gold" : ".tag"), x.n + " ×" + x.count),
          last ? h("span", " 発動: " + (last.name || "段階" + last.need)) : h("span.dim", " 未発動"),
          x.next ? h("span.dim", `（あと${x.next.need - x.count}部位で「${x.next.name || "次の段階"}」）`) : null));
      }
    }
    return wrap;
  }
})();
