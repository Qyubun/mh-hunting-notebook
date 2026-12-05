/* スキルシミュレーター（画面）。計算は solver.js、ルールとデータは data/<シリーズ>.js
 * 2026-12-05 作り直し: 左に条件（スキルは種別ごと・武器・絞り込み）、右に結果（最大200件・並べ替え）。
 * 広い画面では2列、スマホでは縦に並ぶ。結果をタップすると構成詳細。追加できるスキル・護石の逆引き・マイセットあり */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  const LIMIT = 200;
  const RES = ["火", "水", "雷", "氷", "龍"];
  const SORTS = [["defense", "防御力"], ["res0", "火耐性"], ["res1", "水耐性"], ["res2", "雷耐性"], ["res3", "氷耐性"], ["res4", "龍耐性"], ["slots", "空きスロット"], ["extra", "条件外スキル"]];
  let last = null; // { series, res, req, stale }

  (App.pages = App.pages || {}).sim = function (view, s) {
    if (!s.hasEquip) return App.noEquip(view, s, "スキルシミュレーター");
    const wait = h("p.sub", h("span.spinner"), " 装備データを読み込み中…");
    view.appendChild(wait);
    App.seriesData(s.id, (data) => { wait.remove(); if (data) page(view, s, data); });
  };

  // 前回の条件（古い形のものも読めるように、無い項目を足す）
  function condOf(id) {
    const st = Store.state;
    const c = (st.simLast[id] = st.simLast[id] || {});
    const def = { skills: [], weaponType: "", fixed: {}, exclude: [], excludeSkills: [], freeSlots: [], minDef: 0, minRes: [null, null, null, null, null], artia: {}, sort: "defense" };
    for (const [k, v] of Object.entries(def)) if (c[k] === undefined) c[k] = JSON.parse(JSON.stringify(v));
    // 2026-12-05: 所持アーティアの登録をやめた。前に所持アーティアを固定していたら自動に戻す
    if (c.fixed && String(c.fixed.weapon || "").startsWith("o:")) delete c.fixed.weapon;
    delete c.ownedOnly;
    return c;
  }

  function page(view, s, data) {
    const R = data.rules;
    const cond = condOf(s.id);
    const save = () => Store.save();
    const sk = (n) => App.index(data).skill.get(n);
    const isSetKind = (k) => R.setKinds.includes(k);
    const levelsOf = (n) => {
      const info = sk(n);
      const tiers = data.sets[n] || [];
      if (info && isSetKind(info.kind) && tiers.length) return tiers.map((t) => t.need);
      return Array.from({ length: (info && info.max) || 1 }, (_, i) => i + 1);
    };
    const lvLabel = (n, lv) => (sk(n) && isSetKind(sk(n).kind) && (data.sets[n] || []).length ? lv + "部位" : "Lv" + lv);
    const kinds = [...new Set(Object.keys(R.kindToSlot).concat(R.setKinds).concat(data.skills.map((x) => x.kind)))].filter((k) => data.skills.some((x) => x.kind === k));
    const own = App.ownedForSolver(data);
    view.classList.add("wide");

    const condCol = h("div.sim-cond");
    const resCol = h("div.sim-res");
    view.append(h("div.sim-wrap", condCol, resCol));
    const markStale = () => { if (last && last.series === s.id) { last.stale = true; drawResultHead(); } };
    const changed = () => { save(); markStale(); };

    // ======================================================= スキル条件
    const skillBox = h("div");
    function drawSkills() {
      skillBox.textContent = "";
      for (const kind of kinds) {
        const mine = cond.skills.filter((x) => (sk(x.n) || {}).kind === kind);
        const card = h("div.card.sim-kind",
          h("div.row.nowrap", h("div.grow.kind-title", h("span.kind-bar.k-" + kinds.indexOf(kind)), kind + "スキル", mine.length ? h("span.count", mine.length) : null),
            h("button.btn.small.link", { onclick: () => openSkillPicker(kind) }, mine.length ? "＋ 追加・変更" : "＋ 追加")));
        if (!mine.length) card.appendChild(h("div.dim", "未設定"));
        for (const x of mine) {
          const lv = levelsOf(x.n);
          const i = lv.indexOf(x.lv);
          card.appendChild(h("div.sk-row",
            h("button.icon-x", { "aria-label": x.n + "を外す", onclick: () => { cond.skills.splice(cond.skills.indexOf(x), 1); changed(); drawSkills(); } }, "✕"),
            h("button.sk-name", { onclick: () => App.skillDetail(data, x.n) }, x.n, h("span.info", "ⓘ")),
            h("div.stepper",
              h("button", { "aria-label": "下げる", disabled: i <= 0 ? "" : null, onclick: () => { x.lv = lv[Math.max(0, i - 1)]; changed(); drawSkills(); } }, "−"),
              h("span.v", lvLabel(x.n, x.lv)),
              h("button", { "aria-label": "上げる", disabled: i >= lv.length - 1 ? "" : null, onclick: () => { x.lv = lv[Math.min(lv.length - 1, i + 1)]; changed(); drawSkills(); } }, "＋"))));
        }
        skillBox.appendChild(card);
      }
    }
    const setSkill = (n, lv) => {
      const cur = cond.skills.find((x) => x.n === n);
      if (lv === null) { if (cur) cond.skills.splice(cond.skills.indexOf(cur), 1); }
      else if (cur) cur.lv = lv; else cond.skills.push({ n, lv });
      cond.excludeSkills = cond.excludeSkills.filter((x) => x !== n);
    };

    // チェックリスト式のスキル選び（各行にLvボタン）。mode "target" は欲しいスキル、"exclude" は除外するスキル
    function skillChecklist(title, list, mode, onDone) {
      const q = h("input", { type: "search", placeholder: "キーワードで絞り込み（ひらがな可）", "aria-label": "キーワード" });
      let onlySel = false, cat = "";
      const cats = [...new Set(list.map((x) => x.cat).filter(Boolean))];
      const seg = h("div.seg", [[false, "すべて"], [true, "✓ 選択中"]].map(([v, t]) => h("button", { "aria-pressed": String(onlySel === v), onclick: (e) => { onlySel = v; seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget))); draw(); } }, t)));
      const catBar = cats.length ? h("div.chips", { style: { margin: "8px 0" } }, cats.map((c) => h("button.chip", { "aria-pressed": "false", onclick: (e) => { cat = cat === c ? "" : c; catBar.querySelectorAll(".chip").forEach((b) => b.setAttribute("aria-pressed", String(cat && b === e.currentTarget))); draw(); } }, c))) : null;
      const box = h("div");
      const countEl = h("span.dim");
      const isSel = (n) => (mode === "exclude" ? cond.excludeSkills.includes(n) : cond.skills.some((x) => x.n === n));
      function draw() {
        box.textContent = "";
        const m = App.matcher(q.value);
        let shown = 0;
        for (const x of list) {
          if (onlySel && !isSel(x.n)) continue;
          if (cat && x.cat !== cat) continue;
          if (!m(x.n + " " + (x.y || "") + " " + (x.desc || "") + " " + (x.cat || ""))) continue;
          shown++;
          const cur = cond.skills.find((c) => c.n === x.n);
          const toggle = () => {
            if (mode === "exclude") {
              if (isSel(x.n)) cond.excludeSkills = cond.excludeSkills.filter((v) => v !== x.n);
              else { setSkill(x.n, null); cond.excludeSkills.push(x.n); }
            } else setSkill(x.n, cur ? null : levelsOf(x.n)[levelsOf(x.n).length - 1]);
            changed(); draw();
          };
          box.appendChild(h("div.check-row" + (isSel(x.n) ? ".on" : ""),
            h("button.cb", { role: "checkbox", "aria-checked": String(isSel(x.n)), "aria-label": x.n, onclick: toggle }, isSel(x.n) ? "✓" : ""),
            h("button.sk-name", { onclick: toggle }, x.n),
            h("button.info-btn", { "aria-label": x.n + "の説明", onclick: () => App.skillDetail(data, x.n) }, "ⓘ"),
            mode === "target" ? h("div.lvs", levelsOf(x.n).map((lv) => h("button", { "aria-pressed": String(!!cur && cur.lv === lv), onclick: () => { setSkill(x.n, cur && cur.lv === lv ? null : lv); changed(); draw(); } }, String(lv)))) : null));
        }
        if (!shown) box.appendChild(h("p.empty", "見つかりません"));
        const n = list.filter((x) => isSel(x.n)).length;
        countEl.textContent = n + "件選択中";
      }
      q.addEventListener("input", draw);
      let sh;
      sh = App.sheet(title, [q, h("div", { style: { height: "8px" } }), seg, catBar, h("div", { style: { height: "8px" } }), box],
        [countEl, h("div.grow"), h("button.btn.primary", { onclick: () => sh.close() }, "完了")], { onClose: onDone });
      draw();
      if (window.innerWidth >= 1000) setTimeout(() => q.focus(), 50); // スマホではキーボードが出て邪魔なので入れない
    }
    function openSkillPicker(kind) {
      const list = data.skills.filter((x) => x.kind === kind && !cond.excludeSkills.includes(x.n)).sort((a, b) => a.n.localeCompare(b.n, "ja"));
      skillChecklist(kind + "スキル", list, "target", drawAll);
    }

    // ======================================================= 武器
    const wType = h("select", { "aria-label": "武器種" }, [h("option", { value: "" }, "指定しない（全武器種）"), ...R.weaponTypes.map((t) => h("option", { value: t, selected: t === cond.weaponType ? "" : null }, t))]);
    wType.addEventListener("change", () => {
      cond.weaponType = wType.value;
      const w = App.findItem(data, cond.fixed.weapon);
      if (w && !w.virtual && cond.weaponType && w.t !== cond.weaponType) delete cond.fixed.weapon;
      changed(); drawWeapon();
    });
    // 巨戟アーティア（特殊武器）: 所持登録はせず、シリーズ/グループスキルを「自動」か「指定」で選ぶ（参考: wilds.poison-sim.com の扱い）
    const CW = R.customWeapon || {};
    const artLabel = CW.label || CW.name || "";
    const artKinds = CW.skillKinds || [];
    const isArt = () => String(cond.fixed.weapon || "").startsWith("art:");
    if (!cond.artia) cond.artia = {};
    const weaponBtn = h("button.cond-row");
    const artBox = h("div");
    function drawWeapon() {
      const w = isArt() ? null : App.findItem(data, cond.fixed.weapon);
      weaponBtn.textContent = "";
      weaponBtn.append(h("span.lab", "武器"), h("span.val", isArt() ? artLabel + " " + App.slotText(App.slotsOf(data, "weapon", MHSolver.artiaItem(data, []))) : w ? w.n : `自動（${artLabel ? artLabel + "を含む" : ""}全武器）`), h("span.arrow", "›"));
      artBox.textContent = "";
      if (!isArt()) return;
      for (const kind of artKinds) {
        const v = cond.artia[kind] || "";
        artBox.appendChild(h("button.cond-row", { onclick: () => {
          const items = data.skills.filter((x) => x.kind === kind).map((x) => ({ value: x.n, label: x.n, sub: (data.sets[x.n] || []).map((e) => e.need + ":" + e.name).join("　"), y: x.y }));
          App.picker(kind + "スキル", items, (n) => { if (n) cond.artia[kind] = n; else delete cond.artia[kind]; changed(); drawWeapon(); },
            { allowNone: true, noneLabel: "自動（欲しいスキルから選ぶ）", selected: v || null });
        } }, h("span.lab", kind + "スキル"), h("span.val" + (v ? ".set" : ""), v || "自動"), h("span.arrow", "›")));
      }
    }
    weaponBtn.addEventListener("click", () => {
      const art = artLabel ? [{ value: "art:", label: artLabel + " " + App.slotText(App.slotsOf(data, "weapon", MHSolver.artiaItem(data, []))), sub: artKinds.join("・") + "スキルを指定、または自動で選んで検索", group: "特殊武器" }] : [];
      const items = art.concat(data.weapons.map((w) => ({ value: w.id, label: w.n, sub: [w.t, w.a ? "攻" + w.a : "", w.el ? w.el + (w.ev || "") : "", App.slotText(App.slotsOf(data, "weapon", w)), App.skText(w.sk)].filter(Boolean).join("　"), group: w.t, t: w.t, y: w.y })))
        .filter((x) => !x.t || !cond.weaponType || x.t === cond.weaponType);
      App.picker("武器", items, (v) => { if (v) cond.fixed.weapon = v; else delete cond.fixed.weapon; changed(); drawWeapon(); },
        { allowNone: true, noneLabel: `自動（${artLabel ? artLabel + "を含む" : ""}全武器から探す）`, selected: isArt() ? "art:" : cond.fixed.weapon });
    });

    // ======================================================= 絞り込み
    const filterBox = h("div");
    function filterRows() {
      const fixedN = Object.keys(cond.fixed).filter((k) => k !== "weapon").length;
      const fs = cond.freeSlots.map((x) => x.type + "①②③④"[x.lv - 1] + "×" + x.n).join(" ");
      const stat = [cond.minDef ? "防御" + cond.minDef + "以上" : "", ...cond.minRes.map((v, i) => (v === null || v === "" ? "" : RES[i] + v + "以上"))].filter(Boolean).join(" ");
      return [
        ["除外する装備", cond.exclude.length ? cond.exclude.length + "件" : "", openExclude],
        ["除外するスキル", cond.excludeSkills.join("・"), () => skillChecklist("除外するスキル（付いている装備を使わない）", data.skills.slice().sort((a, b) => a.kind.localeCompare(b.kind, "ja") || a.n.localeCompare(b.n, "ja")), "exclude", drawAll)],
        ["部位の固定", fixedN ? fixedN + "部位" : "", openFixed],
        ["空きスロット", fs, openFreeSlots],
        ["防御力・耐性", stat, openStats],
      ];
    }
    function drawFilters() {
      filterBox.textContent = "";
      for (const [lab, val, fn] of filterRows()) filterBox.appendChild(h("button.cond-row", { onclick: fn }, h("span.lab", lab), h("span.val" + (val ? ".set" : ""), val || "未設定"), h("span.arrow", "›")));
    }
    function openExclude() {
      const box = h("div");
      function draw() {
        box.textContent = "";
        if (!cond.exclude.length) box.appendChild(h("p.dim", "除外している装備はありません"));
        cond.exclude.forEach((id, i) => {
          const it = App.findItem(data, id);
          box.appendChild(h("span.tag", { style: { padding: "4px 8px" } }, it ? it.n : id, h("button.btn.small", { style: { marginLeft: "6px", minHeight: "28px" }, "aria-label": "除外をやめる", onclick: () => { cond.exclude.splice(i, 1); changed(); draw(); } }, "✕")));
        });
      }
      const add = () => {
        const items = data.armor.filter((a) => !a.lb).map((a) => ({ value: a.id, label: a.n, sub: a.p + "　" + App.skText(a.sk) + (a.lbSl ? "　（限界突破後" + (R.lbMark || "") + "も除外）" : ""), group: "防具" }))
          .concat(artLabel ? [{ value: "art:", label: artLabel + "（すべて）", sub: "自動で候補に入れない", group: "武器" }] : [])
          .concat(data.weapons.map((w) => ({ value: w.id, label: w.n, sub: w.t, group: "武器" })))
          .concat(data.charms.map((c) => ({ value: c.id, label: c.n, sub: App.skText(c.sk), group: "護石" })))
          .concat(own.charms.map((c) => ({ value: c.id, label: c.n, sub: "所持", group: "鑑定護石" })))
          .concat(data.decos.map((d) => ({ value: d.id, label: d.n, sub: App.skText(d.sk), group: "装飾品" })))
          .filter((x) => !cond.exclude.includes(x.value));
        App.picker("除外する装備を追加", items, (v) => { if (v) { cond.exclude.push(v); changed(); draw(); } }, { filters: ["防具", "武器", "護石", "装飾品"].map((g) => ({ label: g, test: (it) => it.group === g })) });
      };
      App.sheet("除外する装備", [box, h("div", { style: { height: "8px" } }), h("button.btn.block", { onclick: add }, "＋ 除外を追加")], null, { onClose: drawAll });
      draw();
    }
    function openFixed() {
      const box = h("div");
      function draw() {
        box.textContent = "";
        for (const k of [...R.parts, "charm"]) {
          const it = App.findItem(data, cond.fixed[k]);
          box.appendChild(h("div.equip", h("div.part", App.keyLabel(k)),
            h("button.pick", { onclick: () => pick(k) }, h("div.nm", it ? it.n : "指定しない（自動で選ぶ）"), it ? h("div.sk", App.skText(it.sk) + "　" + App.slotText(App.slotsOf(data, k, it))) : null)));
        }
      }
      function pick(k) {
        const items = k === "charm"
          ? own.charms.map((c) => ({ value: c.id, label: c.n, sub: App.slotText(c.sl), group: "所持している鑑定護石" })).concat(data.charms.map((c) => ({ value: c.id, label: c.n, sub: App.skText(c.sk), group: "護石" })))
          : data.armor.filter((a) => a.p === k).map((a) => ({ value: a.id, label: a.n, sub: "防御" + a.d + "　" + App.slotText(a.sl) + "　" + App.skText(a.sk), group: a.s, y: a.y }));
        App.picker(App.keyLabel(k) + "を固定", items, (v) => { if (v) cond.fixed[k] = v; else delete cond.fixed[k]; changed(); draw(); }, { allowNone: true, noneLabel: "指定しない（自動で選ぶ）", selected: cond.fixed[k] });
      }
      App.sheet("部位の固定", [h("p.dim", "固定した部位は必ずその装備を使います。防具を1つでも固定すると全身防具は使いません。武器は「武器条件」で選びます。"), box], null, { onClose: drawAll });
      draw();
    }
    function openFreeSlots() {
      const box = h("div");
      function draw() {
        box.textContent = "";
        for (const t of R.slotTypes) {
          box.appendChild(h("div.group-label", t + "スロット"));
          for (let lv = R.slotMax; lv >= 1; lv--) {
            let e = cond.freeSlots.find((x) => x.type === t && x.lv === lv);
            const n = e ? e.n : 0;
            box.appendChild(h("div.row", { style: { marginBottom: "6px" } }, h("span.grow", "Lv" + lv + "以上（" + "①②③④"[lv - 1] + "）"),
              h("div.stepper",
                h("button", { disabled: n ? null : "", onclick: () => { e.n--; if (!e.n) cond.freeSlots.splice(cond.freeSlots.indexOf(e), 1); changed(); draw(); } }, "−"),
                h("span.v", "×" + n),
                h("button", { onclick: () => { if (!e) { e = { type: t, lv, n: 0 }; cond.freeSlots.push(e); } e.n++; changed(); draw(); } }, "＋"))));
          }
        }
      }
      App.sheet("空けておくスロット", [h("p.dim", "装飾品を入れずに残しておきたいスロットを指定します（例: 防具スロット Lv2以上 ×2）。"), box], null, { onClose: drawAll });
      draw();
    }
    function openStats() {
      const num = (v, onSet, ph) => { const i = h("input", { type: "number", inputmode: "numeric", value: v === null || v === undefined || v === 0 && ph ? "" : v, placeholder: ph || "指定しない" }); i.addEventListener("input", () => { onSet(i.value === "" ? null : Number(i.value)); changed(); }); return i; };
      App.sheet("防御力・耐性の下限", [
        h("p.dim", "この値以上の構成だけを探します。空欄は指定しない。防御はデータの値（強化前）の合計です。"),
        h("label.field", h("span", "防御力"), num(cond.minDef || null, (v) => (cond.minDef = v || 0), "指定しない")),
        h("div.res-grid", RES.map((e, i) => h("label.field", h("span", App.elTag(e), e + "耐性"), num(cond.minRes[i], (v) => (cond.minRes[i] = v))))),
      ], null, { onClose: drawAll });
    }

    // ======================================================= マイセット
    function openMySets() {
      const box = h("div");
      const sets = () => Object.entries(Store.state.simSets).filter(([, v]) => v.series === s.id).sort((a, b) => String(b[1].updated).localeCompare(String(a[1].updated)));
      function draw() {
        box.textContent = "";
        const l = sets();
        if (!l.length) box.appendChild(h("p.empty", "まだマイセットはありません"));
        for (const [id, v] of l) {
          box.appendChild(h("div.card",
            h("div.card-title", v.name),
            h("div", v.skills.map((x) => h("span.tag", x.n + " " + lvLabel(x.n, x.lv)))),
            h("div.row", { style: { marginTop: "6px" } },
              h("button.btn.small.primary", { onclick: () => { cond.skills = v.skills.filter((x) => sk(x.n)).map((x) => ({ n: x.n, lv: x.lv })); cond.excludeSkills = cond.excludeSkills.filter((n) => !cond.skills.some((x) => x.n === n)); changed(); sh.close(); App.toast("「" + v.name + "」を呼び出しました"); } }, "呼び出す"),
              h("button.btn.small", { onclick: () => App.prompt("名前を変える", v.name, (nm) => { if (nm) { v.name = nm; save(); draw(); } }) }, "名前"),
              h("button.btn.small", { onclick: () => { v.skills = cond.skills.map((x) => ({ n: x.n, lv: x.lv })); v.updated = Store.today(); save(); draw(); App.toast("今の条件で上書きしました"); } }, "上書き"),
              h("button.btn.small.danger", { onclick: () => App.confirm(`マイセット「${v.name}」を削除しますか？`, "削除", () => { delete Store.state.simSets[id]; save(); draw(); }) }, "削除"))));
        }
      }
      const sh = App.sheet("マイセット", [
        h("button.btn.primary.block", { onclick: () => {
          if (!cond.skills.length) return App.toast("先にスキルを選んでください");
          App.prompt("マイセットの名前", cond.skills.map((x) => x.n + x.lv).join("・").slice(0, 30), (nm) => {
            if (!nm) return;
            Store.state.simSets[Store.uid("ms")] = { series: s.id, name: nm, skills: cond.skills.map((x) => ({ n: x.n, lv: x.lv })), updated: Store.today() };
            save(); draw(); App.toast("保存しました");
          });
        } }, "＋ 今のスキル条件を保存"),
        h("div", { style: { height: "10px" } }), box], null, { onClose: drawAll });
      draw();
    }

    // ======================================================= 条件の列
    const runBtn = h("button.btn.primary.grow.run", { onclick: () => run() }, "🔍 検索する");
    const revBtn = h("button.btn.block", { onclick: openCharmReverse }, "護石を逆引きする");
    condCol.append(
      h("div.row.nowrap.col-head", h("h3.grow", "スキル条件"),
        h("button.btn.small.link", { onclick: () => App.confirm("スキル条件をすべて外しますか？", "外す", () => { cond.skills = []; changed(); drawSkills(); }) }, "すべてクリア"),
        h("button.btn.small.link", { onclick: openMySets }, "☆ マイセット")),
      skillBox,
      h("h3", "武器条件"),
      h("div.card", h("label.cond-row.static", h("span.lab", "武器種"), wType), weaponBtn, artBox),
      h("h3", "絞り込み"),
      h("div.card", filterBox),
      h("div.card.rev", revBtn, h("p.dim", "条件を満たす構成が無いときに、どんなスキルの護石があれば組めるかを探します。")),
      h("div.run-bar", h("button.btn.small", { "aria-label": "結果を消す", onclick: () => { last = null; drawResults(); } }, "✕"), runBtn));

    function drawAll() { drawSkills(); drawWeapon(); drawFilters(); drawResultHead(); }

    // ======================================================= 結果
    const resHead = h("div.res-head");
    const resList = h("div");
    resCol.append(resHead, resList);
    let showN = 30;

    function buildReq(extra) {
      return Object.assign({
        skills: Object.fromEntries(cond.skills.map((x) => [x.n, x.lv])),
        weaponType: cond.weaponType, fixed: Object.assign({}, cond.fixed), exclude: cond.exclude.slice(), excludeSkills: cond.excludeSkills.slice(),
        freeSlots: cond.freeSlots.slice(), minDef: cond.minDef || 0, minRes: cond.minRes.slice(),
        // 武器が自動なら巨戟アーティアも候補（スキルは自動）。巨戟アーティアを選んだら指定したスキルを使う
        artia: artLabel ? (isArt() ? Object.assign({}, cond.artia) : {}) : null,
        ownedCharms: own.charms, ownedWeapons: [], sort: cond.sort, limit: LIMIT, timeLimitMs: 6000,
      }, extra || {});
    }
    function run() {
      if (!cond.skills.length) return App.toast("欲しいスキルを1つ以上選んでください");
      resList.textContent = "";
      resList.appendChild(h("p.sub", { style: { textAlign: "center", padding: "20px" } }, h("span.spinner"), " 探しています…"));
      runBtn.disabled = true;
      const req = buildReq();
      setTimeout(() => {
        let res;
        try { res = MHSolver.solve(data, req); } catch (e) { res = { ok: false, error: "計算でエラーが出ました: " + e.message, results: [] }; console.error(e); }
        runBtn.disabled = false;
        last = { series: s.id, res, req, stale: false };
        showN = 30;
        drawResults();
        if (window.innerWidth < 1000) resCol.scrollIntoView({ block: "start", behavior: "smooth" });
      }, 30);
    }

    function drawResultHead() {
      resHead.textContent = "";
      const sortSel = h("select", { "aria-label": "並べ替え" }, SORTS.map(([v, t]) => h("option", { value: v, selected: v === cond.sort ? "" : null }, t)));
      sortSel.addEventListener("change", () => { cond.sort = sortSel.value; save(); if (last && last.series === s.id) run(); });
      const has = last && last.series === s.id && !last.res.error;
      resHead.append(h("div.row.nowrap",
        h("div.grow.res-title", has ? (last.res.ok ? `${(SORTS.find((x) => x[0] === last.req.sort) || [, ""])[1]}の高い順に上位${LIMIT}件` : "条件を満たす構成なし") : "検索結果"),
        h("button.btn.small.link", { disabled: has && last.res.ok ? null : "", onclick: openAddable }, "＋ 追加できるスキル"),
        h("div.sort", sortSel)));
      if (has) {
        resHead.appendChild(h("div.chips.cond-sum", (last.req.weaponType ? [h("span.tag", last.req.weaponType)] : []).concat(Object.entries(last.req.skills).map(([n, lv]) => h("span.tag.gold", n + " " + lvLabel(n, lv))))));
        if (last.stale) resHead.appendChild(h("div.notice", "条件を変える前の結果です。検索し直すと今の条件の結果に変わります。"));
      }
      revBtn.disabled = !(has && !last.res.ok);
    }

    function drawResults() {
      drawResultHead();
      resList.textContent = "";
      if (!last || last.series !== s.id) return resList.appendChild(guide());
      const { res, req } = last;
      if (res.error) return resList.appendChild(h("div.notice.bad", res.error));
      (res.warnings || []).forEach((w) => resList.appendChild(h("div.notice", w)));
      if (res.stats && res.stats.truncated) resList.appendChild(h("div.notice", "時間内に探しきれなかったため、見つかった中での上位を表示しています。武器種・武器・部位を固定すると、より確実に探せます。"));
      // 条件を満たさない構成（近い候補）は装備を表示しない
      if (!res.ok || !res.results.length) {
        resList.appendChild(h("p.empty", "該当する装備はありません"));
        if (res.results.length) resList.appendChild(nearNotice(res, req));
        else resList.appendChild(h("p.dim", { style: { textAlign: "center" } }, "固定・除外・下限を見直してください"));
        return;
      }
      resList.appendChild(h("p.dim", `${res.results.length}件（${res.stats.ms}ms・${res.stats.nodes}通りを確認）。他に完全に負けている装備は候補から外しています。`));
      // 限界突破後の防具（名前の後ろに記号）は、限界突破前で足りないときだけ使う
      const mark = R.lbMark;
      if (mark && res.results.some((r) => Object.values(r.items).some((it) => it && it.lb)))
        resList.appendChild(h("div.notice", `「${mark}」の付いた防具は限界突破後の装備です（限界突破前ではスロットが足りない構成だけに使っています。限界突破前で組める構成が先に並びます）`));
      res.results.slice(0, showN).forEach((r, i) => resList.appendChild(resultCard(r, i, res.ok)));
      if (res.results.length > showN) resList.appendChild(h("button.btn.block", { onclick: () => { showN += 50; drawResults(); } }, `もっと見る（残り ${res.results.length - showN}件）`));
    }
    function guide() {
      const steps = [
        ["欲しいスキルを選ぶ", "種別ごとの「＋追加」から選びます。続けて何個でも選べ、Lv は −＋ で変えられます。よく使う組み合わせは「マイセット」に保存できます。"],
        ["武器種を選ぶ", `武器は「自動」なら${artLabel ? artLabel + "を含む" : ""}全武器から合うものを探します。` + (artLabel ? `${artLabel}を選ぶと、${artKinds.join("・")}スキルを「自動」（欲しいスキルから選ぶ）か「指定」で決められます。` : "") + "決まった武器があれば指定します。"],
        ["必要なら絞り込む", "使わない装備や付けたくないスキルの除外、部位の固定、空けておくスロット、防御力・耐性の下限を指定できます。"],
        ["検索する", `条件を満たす組み合わせを、選んだ順（既定は防御力の高い順）に最大${LIMIT}件表示します。鑑定護石は「所持品」で登録すると検索に使われます。`],
      ];
      return h("div.guide", steps.map(([t, d], i) => h("div.card", h("div.row.nowrap", h("span.step", i + 1), h("div.grow", h("div.card-title", t), h("div.sub", d))))));
    }
    function nearNotice(res, req) {
      const b = res.results[0];
      const lower = Object.fromEntries(Object.entries(req.skills).map(([n, lv]) => {
        const got = (b.skills.find((x) => x.n === n) || { eff: 0 }).eff;
        return [n, Math.min(lv, got)];
      }));
      return h("div.notice.bad",
        h("div", { style: { fontWeight: 700 } }, "条件をすべて満たす組み合わせはありません"),
        h("div", "いちばん近い候補で足りないもの:"),
        h("ul", { style: { margin: "4px 0", paddingLeft: "20px" } }, b.unmet.map((u) => h("li", `${u.n}: あと ${u.need - Math.min(u.have, u.need)}（目標 ${lvLabel(u.n, u.need)}／最大で ${lvLabel(u.n, Math.min(u.have, u.need))}）`))),
        h("div.row", { style: { marginTop: "6px" } },
          h("button.btn.small", { onclick: () => {
            cond.skills = cond.skills.map((x) => ({ n: x.n, lv: lower[x.n] || 0 })).filter((x) => x.lv > 0); save(); drawSkills(); run();
          } }, "目標を下げて探し直す"),
          h("button.btn.small", { onclick: openCharmReverse }, "護石を逆引きする")));
    }

    // 空きスロットを「武③×1」のようにまとめる
    function slotSummary(slots) {
      const m = new Map();
      for (const x of slots) { const k = x.type + x.lv; m.set(k, (m.get(k) || { type: x.type, lv: x.lv, n: 0 })); m.get(k).n++; }
      return [...m.values()].sort((a, b) => a.type.localeCompare(b.type) || b.lv - a.lv);
    }
    const slotBadge = (x) => h("span.sbadge" + (x.type === "武器" ? ".w" : ".a"), h("b", "①②③④"[x.lv - 1]), x.n > 1 ? "×" + x.n : "");
    const resLine = (r) => h("span.res-line", RES.map((e, i) => h("span.r", App.elTag(e), String(r.res[i]))));

    function resultCard(r, i, ok) {
      const order = ["weapon", ...R.parts, R.fullBody, "charm"].filter((k) => r.items[k]);
      const decos = new Map();
      r.slots.filter((x) => x.deco).forEach((x) => decos.set(x.deco.n, (decos.get(x.deco.n) || 0) + 1));
      return h("div.card.tap.res-card", { onclick: () => openDetail(r, ok, last.req) },
        h("div.row.nowrap.res-top", h("span.rank", i + 1), h("span.def", h("small", "防御"), " " + r.defense), h("div.grow"), resLine(r)),
        h("div.row.free", h("span.dim", "空き"), r.freeSlots.length ? slotSummary(r.freeSlots).map(slotBadge) : h("span.dim", "なし")),
        h("div.eq-grid", order.map((k) => h("div.eq", h("span.p", App.keyLabel(k)), h("span.n", r.items[k].n, r.items[k].owned ? h("span.tag.gold", "所持") : null)))),
        decos.size ? h("div.deco-line", [...decos].map(([n, c]) => h("span.tag.deco", n + (c > 1 ? " ×" + c : "")))) : null,
        !ok && r.unmet.length ? h("div.notice.bad", { style: { margin: "6px 0 0" } }, "不足: " + r.unmet.map((u) => u.n + " あと" + (u.need - Math.min(u.have, u.need))).join("、")) : null,
        r.extra.length ? h("div.extra", h("span.dim", "条件外の発動スキル "), r.extra.map((x) => h("span.tag", x.n + (R.setKinds.includes(x.kind) ? "（" + x.tiers[x.tiers.length - 1].name + "）" : " Lv" + x.eff)))) : null);
    }

    function openDetail(r, ok, req) {
      const order = ["weapon", ...R.parts, R.fullBody, "charm"].filter((k) => r.items[k]);
      const left = h("div.card", order.map((k) => {
        const it = r.items[k];
        const sl = r.slots.filter((x) => x.owner === k);
        return h("div.equip", h("div.part", App.keyLabel(k)),
          h("div", h("button.linkish", { onclick: () => App.itemDetail(data, it) }, it.n), it.owned ? h("span.tag.gold", { style: { marginLeft: "6px" } }, "所持") : null,
            it.sk && it.sk.length ? h("div.dim", App.skText(it.sk)) : null,
            sl.length ? h("div.slot-line", sl.map((x) => h("span.slot" + (x.type === "武器" ? ".w" : x.type === "防具" ? ".a" : "") + (x.deco ? ".filled" : ""), h("span.lv", "①②③④"[x.lv - 1]), x.deco ? x.deco.n : "空き"))) : h("div.dim", "スロットなし")));
      }));
      const right = h("div",
        h("div.card", h("div.group-label", "発動スキル"), App.skillTable(r, data)),
        h("div.card", App.kv("防御力", String(r.defense), "耐性", resLine(r)),
          r.excess.length ? h("div", { style: { marginTop: "6px" } }, h("span.dim", "超過して無駄になった分: "), r.excess.map((x) => h("span.tag", { style: { color: "var(--red)" } }, x.n + (x.overMax ? ` 上限超え+${x.overMax}` : "") + (x.overTarget ? ` 目標より+${x.overTarget}` : "")))) : null));
      let sh;
      sh = App.sheet("構成詳細" + (ok ? "" : "（近い候補）"), h("div.detail-grid", left, right), [
        h("button.btn.grow", { onclick: () => sh.close() }, "閉じる"),
        h("button.btn.primary.grow", { onclick: () => { sh.close(); saveBuild(r, req); } }, "☆ 装備構成として保存"),
      ], { wide: true });
    }
    function saveBuild(r, req) {
      const b = { series: data.id, name: Object.entries(req.skills).map(([n, lv]) => n + lv).join("・"), items: {}, decos: {}, target: "", note: "", updated: "" };
      for (const k of Object.keys(r.items)) {
        b.items[k] = r.items[k].id;
        b.decos[k] = r.slots.filter((x) => x.owner === k).map((x) => (x.deco ? x.deco.id : null));
      }
      b.targetSkills = req.skills;
      App.openBuildEditor(data, b, { fromSim: true });
    }

    // ======================================================= 追加できるスキル
    function openAddable() {
      if (!last || !last.res.ok) return App.toast("先に、条件を満たす検索をしてください");
      const base = Object.assign({}, last.req);
      // 見つかった候補で既に届いているLv（ここまでは確かめなくても作れる）
      const known = {};
      for (const r of last.res.results) for (const x of r.skills) known[x.n] = Math.max(known[x.n] || 0, R.setKinds.includes(x.kind) ? x.lv : x.eff);
      const rows = data.skills.filter((x) => !(base.excludeSkills || []).includes(x.n)).map((x) => {
        const cur = base.skills[x.n] || 0;
        const lvs = levelsOf(x.n).filter((lv) => lv > cur);
        return { x, cur, lvs, ok: {}, done: !lvs.length, next: 0 };
      }).filter((r) => r.lvs.length);
      for (const r of rows) for (const lv of r.lvs) if (lv <= (known[r.x.n] || 0)) { r.ok[lv] = true; r.next++; }
      let cancelled = false;
      const prog = h("div.sub");
      const q = h("input", { type: "search", placeholder: "キーワードで絞り込み（ひらがな可）" });
      const box = h("div");
      q.addEventListener("input", draw);
      function draw() {
        box.textContent = "";
        const m = App.matcher(q.value);
        for (const kind of kinds) {
          const l = rows.filter((r) => r.x.kind === kind && m(r.x.n + " " + (r.x.y || "")) && (r.next > 0 || !r.done));
          if (!l.length) continue;
          box.appendChild(h("div.group-label", kind + "スキル"));
          for (const r of l) {
            box.appendChild(h("div.check-row",
              h("button.sk-name", { onclick: () => App.skillDetail(data, r.x.n) }, r.x.n, r.cur ? h("span.dim", "（今 " + lvLabel(r.x.n, r.cur) + "）") : null),
              h("div.lvs", r.lvs.map((lv) => {
                const st = r.ok[lv];
                return h("button" + (st === true ? ".can" : st === null ? ".unk" : ""), { disabled: st === true ? null : "", title: st === null ? "時間内に確かめられませんでした" : "", onclick: () => { cancelled = true; sh.close(); setSkill(r.x.n, lv); save(); drawSkills(); run(); } }, st === null ? "?" : String(lv));
              }))));
          }
        }
        if (!box.childNodes.length) box.appendChild(h("p.empty", "確認中…"));
      }
      // 1つずつ「そのLvを足しても作れるか」を確かめる（少しずつ進めて画面を止めない）
      const queue = rows.filter((r) => r.next < r.lvs.length);
      let qi = 0, checked = 0;
      const total = queue.length;
      function step() {
        if (cancelled) return;
        const t = Date.now();
        while (qi < queue.length && Date.now() - t < 40) {
          const r = queue[qi];
          const lv = r.lvs[r.next];
          const f = MHSolver.feasible(data, Object.assign({}, base, { skills: Object.assign({}, base.skills, { [r.x.n]: lv }) }), 500);
          r.ok[lv] = f;
          if (f === true && r.next + 1 < r.lvs.length) r.next++;
          else { r.done = true; qi++; checked++; if (f) r.next++; }
        }
        prog.textContent = qi < queue.length ? `確認中… ${checked}/${total}` : "確認が終わりました。押すとそのLvを条件に入れて検索します。";
        draw();
        if (qi < queue.length) setTimeout(step, 0);
      }
      const sh = App.sheet("追加できるスキル", [h("p.dim", "今の条件に足しても組めるスキルとLv（押せるものが作れる）。"), prog, q, h("div", { style: { height: "8px" } }), box], null, { onClose: () => (cancelled = true) });
      draw();
      setTimeout(step, 30);
    }

    // ======================================================= 護石の逆引き
    function openCharmReverse() {
      if (!cond.skills.length) return App.toast("先にスキルを選んでください");
      const body = h("div", h("p.sub", { style: { textAlign: "center", padding: "20px" } }, h("span.spinner"), " 護石なしで探しています…"));
      const sh = App.sheet("護石を逆引きする", body, null, { wide: true });
      setTimeout(() => {
        const req = buildReq();
        const max = R.customCharm.maxSkills || 3;
        let out;
        try { out = MHSolver.charmSearch(data, req, max); } catch (e) { out = { needs: [], error: e.message }; }
        body.textContent = "";
        if (out.error) return body.appendChild(h("div.notice.bad", out.error));
        if (out.needs.length && !out.needs[0].skills.length) return body.appendChild(h("div.notice.good", "護石なしでも条件を満たせます。そのまま検索してください。"));
        body.appendChild(h("p.dim", `護石を付けずに探し、足りない分が下のスキルなら、それが付いた護石で組めます（${max}スキルまで・護石のスロットは考えていません）。実際にその護石が出るかは確かめていません。`));
        if (!out.needs.length) return body.appendChild(h("p.empty", `${max}スキル以内の護石では埋まりませんでした`));
        const ownHas = (need) => own.charms.filter((c) => need.every(([n, lv]) => (c.sk.find((x) => x[0] === n) || [0, 0])[1] >= lv));
        out.needs.forEach((nd) => {
          const has = ownHas(nd.skills);
          body.appendChild(h("div.card",
            h("div.row", h("div.grow", nd.skills.map(([n, lv]) => h("span.tag.gold", n + " Lv" + lv))),
              has.length ? h("span.tag", "所持に該当あり " + has.length + "個") : null,
              h("button.btn.small", { onclick: () => openDetail(nd.example, false, req) }, "例を見る")),
            h("div.dim", "例: " + ["weapon", ...R.parts, R.fullBody].filter((k) => nd.example.items[k]).map((k) => nd.example.items[k].n).join(" / "))));
        });
        if (out.truncated) body.appendChild(h("p.dim", "時間内に探しきれなかったので、ほかの組み合わせもありえます。"));
      }, 30);
    }

    drawAll();
    drawResults();
  }
})();
