/* スキルシミュレーター（画面）。計算は solver.js、ルールとデータは data/<シリーズ>.js */
(function () {
  "use strict";
  const App = window.App, h = App.h;
  let lastResult = null; // { series, res, req }

  (App.pages = App.pages || {}).sim = function (view, s) {
    if (!s.hasEquip) return App.noEquip(view, s, "スキルシミュレーター");
    const wait = h("p.sub", h("span.spinner"), " 装備データを読み込み中…");
    view.appendChild(wait);
    App.seriesData(s.id, (data) => { wait.remove(); if (data) page(view, s, data); });
  };

  function page(view, s, data) {
    const R = data.rules;
    const st = Store.state;
    const cond = (st.simLast[s.id] = st.simLast[s.id] || { skills: [], weaponType: "", fixed: {}, exclude: [], ownedOnly: true });
    const save = () => Store.save();
    const sk = (n) => App.index(data).skill.get(n);
    const isSet = (n) => sk(n) && R.setKinds.includes(sk(n).kind);
    const own = App.ownedForSolver(data);

    // ---------- 欲しいスキル ----------
    const skillBox = h("div");
    function drawSkills() {
      skillBox.textContent = "";
      if (!cond.skills.length) skillBox.appendChild(h("p.dim", "まだ選ばれていません"));
      cond.skills.forEach((x, i) => {
        const info = sk(x.n);
        if (!info) return skillBox.appendChild(h("div.notice.bad", `「${x.n}」はデータに無いスキルです`, h("button.btn.small", { onclick: () => { cond.skills.splice(i, 1); save(); drawSkills(); } }, "外す")));
        const max = info.max || 5;
        const tiers = data.sets[x.n] || [];
        const opts = isSet(x.n) && tiers.length ? tiers.map((t) => [t.need, `${t.need}部位 ${t.name || ""}`]) : Array.from({ length: max }, (_, k) => [k + 1, "Lv" + (k + 1)]);
        skillBox.appendChild(h("div.card",
          h("div.row", h("div.grow.card-title", x.n, h("span.dim", " " + info.kind + (isSet(x.n) ? "（部位数）" : "") + "　最大" + max)),
            h("button.btn.small.danger", { "aria-label": x.n + "を外す", onclick: () => { cond.skills.splice(i, 1); save(); drawSkills(); } }, "✕")),
          h("div.lv-btns", { style: { marginTop: "6px" } }, opts.map(([lv, lab]) => h("button", { "aria-pressed": String(x.lv === lv), onclick: () => { x.lv = lv; save(); drawSkills(); } }, lab)))));
      });
    }
    function addSkill() {
      const items = data.skills.filter((x) => !cond.skills.some((c) => c.n === x.n))
        .sort((a, b) => a.kind.localeCompare(b.kind, "ja") || a.n.localeCompare(b.n, "ja"))
        .map((x) => ({ value: x.n, label: x.n, sub: (x.max ? "最大" + x.max + "　" : "") + (x.desc || ""), group: x.kind + "スキル" }));
      App.picker("欲しいスキルを追加", items, (v) => {
        if (!v) return;
        const info = sk(v);
        const tiers = data.sets[v] || [];
        cond.skills.push({ n: v, lv: isSet(v) && tiers.length ? tiers[tiers.length - 1].need : info.max || 1 });
        save(); drawSkills();
      }, { filters: [...new Set(data.skills.map((x) => x.kind))].map((k) => ({ label: k, test: (it) => it.group === k + "スキル" })) });
    }

    // ---------- 武器 ----------
    const wType = h("select", { "aria-label": "武器種" }, [h("option", { value: "" }, "武器種: 指定しない"), ...R.weaponTypes.map((t) => h("option", { value: t, selected: t === cond.weaponType ? "" : null }, t))]);
    wType.addEventListener("change", () => { cond.weaponType = wType.value; const w = App.findItem(data, cond.fixed.weapon); if (w && cond.weaponType && w.t !== cond.weaponType) delete cond.fixed.weapon; save(); drawFixed(); });

    // ---------- 固定・除外 ----------
    const fixedBox = h("div");
    function drawFixed() {
      fixedBox.textContent = "";
      for (const k of App.buildKeys(data)) {
        const it = App.findItem(data, cond.fixed[k]);
        fixedBox.appendChild(h("div.equip", h("div.part", App.keyLabel(k)),
          h("button.pick", { onclick: () => pickFixed(k) }, h("div.nm", it ? it.n : "指定しない（自動で選ぶ）"), it ? h("div.sk", App.skText(it.sk) + "　" + App.slotText(App.slotsOf(data, k, it))) : null)));
      }
    }
    function pickFixed(k) {
      let items;
      if (k === "weapon") items = own.weapons.map((w) => ({ value: w.id, label: w.n, sub: w.t + "　" + App.slotText(w.sl) + "　" + App.skText(w.sk), group: "所持している" + R.customWeapon.name, t: w.t }))
        .concat(data.weapons.map((w) => ({ value: w.id, label: w.n, sub: [w.t, App.slotText(w.sl), App.skText(w.sk)].filter(Boolean).join("　"), group: w.t, t: w.t })))
        .filter((x) => !cond.weaponType || x.t === cond.weaponType);
      else if (k === "charm") items = own.charms.map((c) => ({ value: c.id, label: c.n, sub: App.slotText(c.sl), group: "所持している鑑定護石" }))
        .concat(data.charms.map((c) => ({ value: c.id, label: c.n, sub: App.skText(c.sk), group: "護石" })));
      else items = data.armor.filter((a) => a.p === k).map((a) => ({ value: a.id, label: a.n, sub: App.slotText(a.sl) + "　" + App.skText(a.sk), group: a.s }));
      App.picker(App.keyLabel(k) + "を固定", items, (v) => { if (v) cond.fixed[k] = v; else delete cond.fixed[k]; save(); drawFixed(); }, { allowNone: true, noneLabel: "指定しない（自動で選ぶ）", selected: cond.fixed[k] });
    }
    const exBox = h("div");
    function drawEx() {
      exBox.textContent = "";
      if (!cond.exclude.length) exBox.appendChild(h("p.dim", "除外している装備はありません"));
      cond.exclude.forEach((id, i) => {
        const it = App.findItem(data, id);
        exBox.appendChild(h("span.tag", { style: { padding: "4px 8px" } }, it ? it.n : id, h("button.btn.small", { style: { marginLeft: "6px", minHeight: "28px" }, "aria-label": "除外をやめる", onclick: () => { cond.exclude.splice(i, 1); save(); drawEx(); } }, "✕")));
      });
    }
    function addEx() {
      const items = data.armor.map((a) => ({ value: a.id, label: a.n, sub: a.p + "　" + App.skText(a.sk), group: "防具" }))
        .concat(data.weapons.map((w) => ({ value: w.id, label: w.n, sub: w.t, group: "武器" })))
        .concat(data.charms.map((c) => ({ value: c.id, label: c.n, sub: App.skText(c.sk), group: "護石" })))
        .concat(own.charms.map((c) => ({ value: c.id, label: c.n, sub: "所持", group: "鑑定護石" })))
        .concat(data.decos.map((d) => ({ value: d.id, label: d.n, sub: App.skText(d.sk), group: "装飾品" })))
        .filter((x) => !cond.exclude.includes(x.value));
      App.picker("除外する装備を追加", items, (v) => { if (v) { cond.exclude.push(v); save(); drawEx(); } }, { filters: ["防具", "武器", "護石", "装飾品"].map((g) => ({ label: g, test: (it) => it.group === g })) });
    }

    // ---------- 対象 ----------
    const modeSeg = h("div.seg", [[true, "所持品のみ"], [false, "全装備を対象"]].map(([v, t]) =>
      h("button", { "aria-pressed": String(cond.ownedOnly === v), onclick: (e) => { cond.ownedOnly = v; save(); modeSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.target))); } }, t)));

    const resultBox = h("div");
    const runBtn = h("button.btn.primary.block", { style: { minHeight: "52px", fontSize: "18px" }, onclick: run }, "この条件で探す");

    view.append(
      h("h3", "欲しいスキル"), skillBox,
      h("button.btn.block", { onclick: addSkill }, "＋ スキルを追加"),
      h("h3", "武器"), wType,
      h("details", { open: Object.keys(cond.fixed).length ? "" : null }, h("summary", "固定したい装備（武器の指定もここ）"), fixedBox),
      h("details", { open: cond.exclude.length ? "" : null }, h("summary", "除外したい装備"), exBox, h("button.btn.small", { onclick: addEx }, "＋ 除外を追加")),
      h("h3", "対象"), modeSeg,
      h("p.dim", `所持品のみ: ${R.customWeapon.name || "特殊武器"}と鑑定護石は登録したもの（所持品タブ）だけを使う。防具・通常の武器・固定の護石・装飾品は全部持っている扱い。全装備: データにある${R.customWeapon.name || ""}武器も候補に入れる。登録済み: 鑑定護石 ${own.charms.length}個 / ${R.customWeapon.name || "特殊武器"} ${own.weapons.length}本`),
      h("div", { style: { height: "12px" } }), runBtn,
      resultBox);
    drawSkills(); drawFixed(); drawEx();
    if (lastResult && lastResult.series === s.id) showResult(lastResult.res, lastResult.req);

    function run() {
      if (!cond.skills.length) return App.toast("欲しいスキルを1つ以上選んでください");
      const req = {
        skills: Object.fromEntries(cond.skills.map((x) => [x.n, x.lv])),
        weaponType: cond.weaponType, fixed: Object.assign({}, cond.fixed), exclude: cond.exclude.slice(), ownedOnly: cond.ownedOnly,
        ownedCharms: own.charms, ownedWeapons: own.weapons, limit: 10, timeLimitMs: 4000,
      };
      resultBox.textContent = "";
      resultBox.appendChild(h("p.sub", { style: { textAlign: "center", padding: "20px" } }, h("span.spinner"), " 探しています…"));
      runBtn.disabled = true;
      setTimeout(() => {
        let res;
        try { res = MHSolver.solve(data, req); } catch (e) { res = { ok: false, error: "計算でエラーが出ました: " + e.message, results: [] }; console.error(e); }
        runBtn.disabled = false;
        lastResult = { series: s.id, res, req };
        showResult(res, req);
        resultBox.scrollIntoView({ block: "start", behavior: "smooth" });
      }, 30);
    }

    function showResult(res, req) {
      resultBox.textContent = "";
      resultBox.appendChild(h("h3", "検索結果"));
      if (res.error) return resultBox.appendChild(h("div.notice.bad", res.error));
      (res.warnings || []).forEach((w) => resultBox.appendChild(h("div.notice", w)));
      if (res.stats && res.stats.truncated) resultBox.appendChild(h("div.notice", "時間内に探しきれなかったため、見つかった中での上位を表示しています。条件（武器種・固定装備）を絞ると、より確実に探せます。"));
      if (!res.results.length) return resultBox.appendChild(h("p.empty", "候補が見つかりませんでした"));
      if (!res.ok) {
        const b = res.results[0];
        const lower = Object.fromEntries(Object.entries(req.skills).map(([n, lv]) => {
          const got = (b.skills.find((x) => x.n === n) || { eff: 0 }).eff;
          return [n, Math.min(lv, got)];
        }));
        resultBox.appendChild(h("div.notice.bad",
          h("div", { style: { fontWeight: 700 } }, "条件をすべて満たす組み合わせはありませんでした"),
          h("div", "いちばん近い候補で足りないもの:"),
          h("ul", { style: { margin: "4px 0", paddingLeft: "20px" } }, b.unmet.map((u) => h("li", `${u.n}: あと ${u.short}（目標 Lv${u.need}／最大で Lv${Math.min(u.have, u.need)}）`))),
          h("div", "目標を少し下げた近い候補: ", Object.entries(lower).filter(([n, lv]) => lv < req.skills[n]).map(([n, lv]) => h("span.tag.gold", `${n} Lv${lv}`)), " なら、下の候補で満たせます。"),
          h("button.btn.small", { style: { marginTop: "6px" }, onclick: () => {
            cond.skills = cond.skills.map((x) => ({ n: x.n, lv: lower[x.n] || x.lv })).filter((x) => x.lv > 0); save(); drawSkills(); run();
          } }, "この目標で探し直す")));
      } else {
        resultBox.appendChild(h("div.notice.good", `${res.results.length}件の候補が見つかりました（${res.stats.ms}ms）。空きスロットが多い順です。`));
      }
      res.results.forEach((r, i) => resultBox.appendChild(resultCard(r, i, res.ok, req)));
      resultBox.appendChild(h("p.dim", `探索: ${res.stats.nodes}通りを確認・${res.stats.ms}ms。候補に残った数（他に完全に負けている装備は除外）: ` + Object.entries(res.stats.candidates).map(([k, v]) => k + v).join(" ")));
    }

    function resultCard(r, i, ok, req) {
      const keys = Object.keys(r.items);
      const order = ["weapon", ...R.parts, R.fullBody, "charm"].filter((k) => keys.includes(k));
      const equips = order.map((k) => {
        const it = r.items[k];
        const sl = r.slots.filter((x) => x.owner === k);
        return h("div.equip", h("div.part", App.keyLabel(k)),
          h("div", h("div", { style: { fontWeight: 700 } }, it.n, it.owned ? h("span.tag.gold", { style: { marginLeft: "6px" } }, "所持") : null),
            it.sk && it.sk.length ? h("div.dim", App.skText(it.sk)) : null,
            sl.length ? h("div.slot-line", sl.map((x) => h("span.slot" + (x.type === "武器" ? ".w" : x.type === "防具" ? ".a" : "") + (x.deco ? ".filled" : ""), h("span.lv", "①②③④"[x.lv - 1]), x.deco ? x.deco.n : "空き"))) : null));
      });
      const freeVal = r.freeSlots.reduce((a, x) => a + x.lv, 0);
      return h("div.card",
        h("div.row", h("span.rank", i + 1), h("div.grow", h("div.card-title", (r.items.weapon ? r.items.weapon.n : "") + (ok ? "" : "（近い候補）")),
          h("div.meta", `空きスロット Lv合計 ${freeVal}・防御 ${r.defense}`))),
        h("details", { open: i === 0 ? "" : null }, h("summary", "装備と装飾品の配置"), equips),
        h("div.group-label", "発動スキル"),
        App.skillTable(r, data),
        r.excess.length ? h("div", { style: { marginTop: "6px" } }, h("span.dim", "超過して無駄になった分: "),
          r.excess.map((x) => h("span.tag", { style: { color: "var(--red)" } }, x.n + (x.overMax ? ` 上限超え+${x.overMax}` : "") + (x.overTarget ? ` 目標より+${x.overTarget}` : "")))) : null,
        h("p.sub", "余ったスロット: " + (r.freeSlots.length ? r.freeSlots.map((x) => x.type + "①②③④"[x.lv - 1]).join(" ") : "なし")),
        h("button.btn.block", { onclick: () => {
          const b = { series: data.id, name: Object.entries(req.skills).map(([n, lv]) => n + lv).join("・"), items: {}, decos: {}, target: "", note: "", updated: "" };
          for (const k of keys) {
            b.items[k] = r.items[k].id;
            b.decos[k] = r.slots.filter((x) => x.owner === k).map((x) => (x.deco ? x.deco.id : null));
          }
          b.targetSkills = req.skills;
          App.openBuildEditor(data, b, { fromSim: true });
        } }, "この候補を装備構成として保存"));
    }
  }
})();
