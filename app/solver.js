/* スキルシミュレーターの計算部分（画面とは独立。Node でもテストできる）
 *
 * シリーズごとの違いは data.rules（Excel の「ルール」シート）から読む。ここにはシリーズ名を書かない。
 *   - 防具部位 / 全身防具        rules.parts / rules.fullBody
 *   - スロットの種類              rules.weaponSlotType / armorSlotType / charmSlotType
 *   - スキル種別→入るスロット     rules.kindToSlot（無い種別＝装飾品では積めない。例: シリーズスキル）
 *
 * 探し方（総当たりにしない）
 *   1. 目標スキルへの寄与とスロットだけを見て、部位ごとに「他の装備に完全に負けている装備」を消す
 *   2. 武器→護石→防具の順に深さ優先で組み、各段階で「残りの部位と装飾品を最大限使っても届かない」なら打ち切る
 *   3. 組み上がったら、足りない分を装飾品で埋める（小さいスロットから使う。結果はメモ化して使い回す）
 *   4. 1件も無ければ、「足りない量が最小」の組み合わせを探して近い候補として返す
 */
(function (root) {
  "use strict";

  function solve(data, req) {
    const t0 = Date.now();
    const R = data.rules;
    const limit = req.limit || 10;
    const timeLimit = req.timeLimitMs || 4000;
    const skillInfo = {};
    for (const s of data.skills) skillInfo[s.n] = s;

    // ---------- 目標 ----------
    const warnings = [];
    const targets = Object.entries(req.skills || {}).filter(([, lv]) => lv > 0).map(([n, lv]) => {
      const info = skillInfo[n];
      if (!info) warnings.push(`スキル「${n}」はデータに無いので無視しました`);
      else if (info.max && lv > info.max) { warnings.push(`${n} の上限は Lv${info.max} なので Lv${info.max} で探しました`); return [n, info.max]; }
      return [n, lv];
    }).filter(([n]) => skillInfo[n]);
    if (!targets.length) return { ok: false, error: "スキルを1つ以上選んでください", results: [] };
    const K = targets.length;
    const tIndex = {};
    targets.forEach(([n], i) => (tIndex[n] = i));
    const need = targets.map(([, lv]) => lv);
    const slotTypeOf = targets.map(([n]) => {
      const info = skillInfo[n];
      return info ? R.kindToSlot[info.kind] || (R.slotTypes.length === 1 && !R.setKinds.includes(info.kind) ? R.slotTypes[0] : null) : null;
    });
    const types = R.slotTypes;

    const vecOf = (sk) => {
      const v = new Array(K).fill(0);
      for (const [n, lv] of sk || []) if (n in tIndex) v[tIndex[n]] += lv;
      return v;
    };
    const clamp = (v) => v.map((x, i) => Math.min(x, need[i]));
    const slotVal = (sl) => sl.reduce((a, s) => a + s.lv, 0);
    const excluded = new Set(req.exclude || []);

    // ---------- 候補 ----------
    const mk = (kind, item, slots) => ({ kind, item, slots, vec: vecOf(item.sk), def: item.d || 0 });
    const wSlots = (w) => (w.sl || []).map((lv) => (typeof lv === "object" ? lv : { type: R.weaponSlotType, lv }));
    const aSlots = (a) => (a.sl || []).map((lv) => ({ type: R.armorSlotType, lv }));
    const cSlots = (c) => (c.sl || []).map((s) => (typeof s === "object" ? s : { type: R.charmSlotType, lv: s }));

    const fixed = req.fixed || {};
    let weapons;
    const ownedW = (req.ownedWeapons || []).map((w) => mk("weapon", w, wSlots(w)));
    if (fixed.weapon) {
      const w = data.weapons.find((x) => x.id === fixed.weapon) || (req.ownedWeapons || []).find((x) => x.id === fixed.weapon);
      if (!w) return { ok: false, error: "固定した武器が見つかりません", results: [] };
      weapons = [mk("weapon", w, wSlots(w))];
    } else {
      weapons = data.weapons
        .filter((w) => (!req.weaponType || w.t === req.weaponType) && !excluded.has(w.id) && !(req.ownedOnly && w.art))
        .map((w) => mk("weapon", w, wSlots(w)))
        .concat(ownedW.filter((w) => (!req.weaponType || w.item.t === req.weaponType) && !excluded.has(w.item.id)));
    }
    let charms;
    if (fixed.charm) {
      const c = data.charms.find((x) => x.id === fixed.charm) || (req.ownedCharms || []).find((x) => x.id === fixed.charm);
      if (!c) return { ok: false, error: "固定した護石が見つかりません", results: [] };
      charms = [mk("charm", c, cSlots(c))];
    } else {
      charms = data.charms.concat(req.ownedCharms || []).filter((c) => !excluded.has(c.id)).map((c) => mk("charm", c, cSlots(c)));
      charms.push(mk("charm", { id: null, n: "（なし）", sk: [] }, []));
    }
    const partLists = R.parts.map((p) => {
      if (fixed[p]) {
        const a = data.armor.find((x) => x.id === fixed[p]);
        return a ? [mk("armor", a, aSlots(a))] : [];
      }
      const l = data.armor.filter((a) => a.p === p && !excluded.has(a.id)).map((a) => mk("armor", a, aSlots(a)));
      l.push(mk("armor", { id: null, n: "（なし）", p, sk: [] }, []));
      return l;
    });
    const anyFixedPart = R.parts.some((p) => fixed[p]);
    const fullBody = R.fullBody && !anyFixedPart
      ? data.armor.filter((a) => a.p === R.fullBody && !excluded.has(a.id)).map((a) => Object.assign(mk("armor", a, aSlots(a)), { full: true }))
      : [];
    if (!weapons.length) return { ok: false, error: "条件に合う武器がありません", results: [] };

    // ---------- 支配される候補を消す ----------
    function slotsDominate(a, b) {
      // a のスロットが種類ごとに b 以上か（大きい順に並べて要素ごとに比較）
      for (const t of types) {
        const x = a.filter((s) => s.type === t).map((s) => s.lv).sort((p, q) => q - p);
        const y = b.filter((s) => s.type === t).map((s) => s.lv).sort((p, q) => q - p);
        if (y.length > x.length) return false;
        for (let i = 0; i < y.length; i++) if (x[i] < y[i]) return false;
      }
      return true;
    }
    function prune(list) {
      if (list.length <= 1) return list;
      const cv = list.map((c) => clamp(c.vec));
      const keep = [];
      for (let i = 0; i < list.length; i++) {
        let dom = false;
        for (let j = 0; j < list.length && !dom; j++) {
          if (i === j) continue;
          let ge = true, gt = false;
          for (let k = 0; k < K; k++) {
            if (cv[j][k] < cv[i][k]) { ge = false; break; }
            if (cv[j][k] > cv[i][k]) gt = true;
          }
          if (!ge || !slotsDominate(list[j].slots, list[i].slots)) continue;
          const sameSlots = slotsDominate(list[i].slots, list[j].slots);
          if (gt || !sameSlots) dom = true;
          else if (list[j].def > list[i].def || (list[j].def === list[i].def && j < i)) dom = true; // 全く同じ性能なら防御が高い方・先の方を残す
        }
        if (!dom) keep.push(list[i]);
      }
      // 寄与の大きい順・スロットの多い順（良い答えを早く見つけるため）
      keep.sort((a, b) => b.vec.reduce((s, x, k) => s + Math.min(x, need[k]), 0) - a.vec.reduce((s, x, k) => s + Math.min(x, need[k]), 0) || slotVal(b.slots) - slotVal(a.slots) || b.def - a.def);
      return keep;
    }
    const positions = [
      { key: "weapon", label: "武器", list: prune(weapons) },
      { key: "charm", label: "護石", list: prune(charms) },
      ...R.parts.map((p, i) => ({ key: p, label: p, list: prune(i === 0 ? partLists[i].concat(fullBody) : partLists[i]) })),
    ];
    for (const pos of positions) if (!pos.list.length) return { ok: false, error: `${pos.label}の候補がありません（固定・除外を確認してください）`, results: [] };

    // ---------- 装飾品 ----------
    const decosBySkill = targets.map(() => []);
    const decoList = [];
    for (const d of data.decos) {
      if (excluded.has(d.id)) continue;
      const v = vecOf(d.sk);
      if (!v.some((x) => x > 0)) continue;
      const e = { deco: d, vec: v, type: d.type, lv: d.lv };
      decoList.push(e);
      v.forEach((x, k) => x > 0 && decosBySkill[k].push(e));
    }
    // 他の装飾品に完全に負けている装飾品を除く（同じ種類で、Lvが同じか小さく、目標スキルへの寄与が同じか大きいもの）
    const decoKeep = new Set(decoList.filter((e, i) => !decoList.some((f, j) => {
      if (i === j || f.type !== e.type || f.lv > e.lv) return false;
      let ge = true, gt = f.lv < e.lv;
      for (let k = 0; k < K; k++) { const a = Math.min(f.vec[k], need[k]), b = Math.min(e.vec[k], need[k]); if (a < b) { ge = false; break; } if (a > b) gt = true; }
      return ge && (gt || j < i);
    })));
    for (let k = 0; k < K; k++) decosBySkill[k] = decosBySkill[k].filter((e) => decoKeep.has(e));
    for (const l of decosBySkill) l.sort((a, b) => b.vec.reduce((s, x) => s + x, 0) / b.lv - a.vec.reduce((s, x) => s + x, 0) / a.lv || a.lv - b.lv);
    // スロット1つ（種類・Lv）で埋められる最大ポイント（打ち切り判定用）
    const cap = {};
    for (const t of types) {
      cap[t] = [0];
      for (let lv = 1; lv <= R.slotMax; lv++) {
        let m = cap[t][lv - 1];
        for (const e of decoList) if (e.type === t && e.lv <= lv) m = Math.max(m, e.vec.reduce((s, x, k) => s + Math.min(x, need[k]), 0));
        cap[t].push(m);
      }
    }
    const slotCap = (slots) => {
      const o = {};
      for (const t of types) o[t] = 0;
      for (const s of slots) if (o[s.type] !== undefined) o[s.type] += cap[s.type][Math.min(s.lv, R.slotMax)];
      return o;
    };

    // ---------- 残りの部位で得られる最大値（打ち切り用） ----------
    const P = positions.length;
    const sufVec = Array.from({ length: P + 1 }, () => new Array(K).fill(0));
    const sufCap = Array.from({ length: P + 1 }, () => Object.fromEntries(types.map((t) => [t, 0])));
    for (let i = P - 1; i >= 0; i--) {
      for (let k = 0; k < K; k++) sufVec[i][k] = sufVec[i + 1][k] + Math.max(...positions[i].list.map((c) => c.vec[k]));
      for (const t of types) sufCap[i][t] = sufCap[i + 1][t] + Math.max(...positions[i].list.map((c) => slotCap(c.slots)[t]));
    }

    // ---------- 装飾品の割り当て（メモ化つき） ----------
    const memo = new Map();
    function decoSolve(def, slots, relaxed) {
      // slots: [{type, lv, owner}]。小さいスロットから使うのが最適なので、種類・Lvごとの個数で状態を表す
      const cnt = {};
      for (const t of types) cnt[t] = new Array(R.slotMax + 1).fill(0);
      for (const s of slots) if (cnt[s.type]) cnt[s.type][Math.min(s.lv, R.slotMax)]++;
      const res = rec(def.slice(), cnt, relaxed);
      return res;
    }
    function rec(def, cnt, relaxed) {
      let k = def.findIndex((x) => x > 0);
      if (k < 0) return { unmet: 0, used: 0, picks: [] };
      const key = (relaxed ? "r" : "s") + def.join(",") + "|" + types.map((t) => cnt[t].join(".")).join("/");
      if (memo.has(key)) return memo.get(key);
      let best = null;
      const t = slotTypeOf[k];
      if (t && cnt[t]) {
        for (const e of decosBySkill[k]) {
          if (e.type !== t) continue;
          let lv = e.lv;
          while (lv <= R.slotMax && cnt[t][lv] === 0) lv++;
          if (lv > R.slotMax) continue;
          cnt[t][lv]--;
          const nd = def.map((x, i) => Math.max(0, x - e.vec[i]));
          const r = rec(nd, cnt, relaxed);
          cnt[t][lv]++;
          if (!r) continue;
          const cand = { unmet: r.unmet, used: r.used + lv, picks: [[e.deco, t, lv]].concat(r.picks) };
          if (!best || cand.unmet < best.unmet || (cand.unmet === best.unmet && cand.used < best.used)) best = cand;
        }
      }
      if (relaxed) {
        // このスキルの不足分はあきらめて次へ
        const nd = def.slice(); const miss = nd[k]; nd[k] = 0;
        const r = rec(nd, cnt, relaxed);
        const cand = { unmet: r.unmet + miss, used: r.used, picks: r.picks };
        if (!best || cand.unmet < best.unmet || (cand.unmet === best.unmet && cand.used < best.used)) best = cand;
      }
      memo.set(key, best);
      return best;
    }

    // ---------- 探索 ----------
    let nodes = 0, truncated = false;
    const results = [];
    const seen = new Set();
    function worst() { return results.length < limit ? null : results[results.length - 1]; }
    function better(a, b) { // a が b より良いか
      if (a.unmet !== b.unmet) return a.unmet < b.unmet;
      if (a.free !== b.free) return a.free > b.free;
      if (a.waste !== b.waste) return a.waste < b.waste;
      return a.def > b.def;
    }
    function push(r) {
      const sig = r.items.map((c) => c.item.id).join("|");
      if (seen.has(sig)) return;
      seen.add(sig);
      let i = results.length;
      results.push(r);
      while (i > 0 && better(results[i], results[i - 1])) { [results[i], results[i - 1]] = [results[i - 1], results[i]]; i--; }
      if (results.length > limit) { const x = results.pop(); seen.delete(x.items.map((c) => c.item.id).join("|")); }
    }

    function run(relaxed) {
      const chosen = [];
      const cur = new Array(K).fill(0);
      const curCap = Object.fromEntries(types.map((t) => [t, 0]));
      function lowerUnmet(i) {
        // 残りを最大限使っても足りない量の下限
        let u = 0;
        const byType = {};
        for (let k = 0; k < K; k++) {
          const d = need[k] - cur[k] - sufVec[i][k];
          if (d <= 0) continue;
          const t = slotTypeOf[k];
          if (!t) u += d; else byType[t] = (byType[t] || 0) + d;
        }
        for (const t in byType) u += Math.max(0, byType[t] - (curCap[t] + sufCap[i][t]));
        return u;
      }
      function dfs(i, skipArmor) {
        if (truncated) return;
        if ((++nodes & 1023) === 0 && Date.now() - t0 > timeLimit) { truncated = true; return; }
        const lb = lowerUnmet(skipArmor ? P : i);
        if (!relaxed && lb > 0) return;
        const w = worst();
        if (relaxed && w && lb > w.unmet) return;
        if (i === P || skipArmor) return leaf(relaxed);
        for (const c of positions[i].list) {
          chosen.push(c);
          for (let k = 0; k < K; k++) cur[k] += c.vec[k];
          const sc = slotCap(c.slots);
          for (const t of types) curCap[t] += sc[t];
          dfs(i + 1, skipArmor || !!c.full);
          for (const t of types) curCap[t] -= sc[t];
          for (let k = 0; k < K; k++) cur[k] -= c.vec[k];
          chosen.pop();
          if (truncated) return;
        }
      }
      function leaf(relaxed) {
        const def = need.map((n, k) => Math.max(0, n - cur[k]));
        const slots = [];
        chosen.forEach((c) => c.slots.forEach((s) => slots.push(s)));
        // 装飾品で埋められないスキル（シリーズ等）の不足
        let fixedUnmet = 0;
        const dd = def.map((x, k) => { if (x > 0 && !slotTypeOf[k]) { fixedUnmet += x; return 0; } return x; });
        if (!relaxed && fixedUnmet) return;
        const r = decoSolve(dd, slots, relaxed);
        if (!r) return;
        const unmet = r.unmet + fixedUnmet;
        if (!relaxed && unmet) return;
        const total = slotVal(slots);
        const waste = cur.reduce((s, x, k) => s + Math.max(0, x - need[k]), 0);
        const def2 = chosen.reduce((s, c) => s + (c.def || 0), 0);
        const cand = { items: chosen.slice(), picks: r.picks, unmet, free: total - r.used, waste, def: def2 };
        const w = worst();
        if (!w || better(cand, w)) push(cand);
      }
      dfs(0, false);
    }

    run(false);
    let mode = "ok";
    if (!results.length && !truncated) { memo.clear(); run(true); mode = "near"; }
    else if (!results.length && truncated) { memo.clear(); truncated = false; run(true); mode = "near"; }

    return {
      ok: mode === "ok" && results.length > 0,
      mode,
      warnings,
      results: results.map((r) => describe(data, r, targets, skillInfo)),
      stats: { nodes, ms: Date.now() - t0, truncated, candidates: Object.fromEntries(positions.map((p) => [p.label, p.list.length])) },
    };
  }

  // 結果を表示用にまとめる（全スキルの合計・超過・余りスロット・装飾品の配置）
  function describe(data, r, targets, skillInfo) {
    const R = data.rules;
    const items = {};
    const slots = [];
    r.items.forEach((c, i) => {
      const key = i === 0 ? "weapon" : i === 1 ? "charm" : c.full ? R.fullBody : R.parts[i - 2];
      if (c.item.id === null && !c.full) return;
      items[key] = c.item;
      c.slots.forEach((s) => slots.push({ owner: key, ownerName: c.item.n, type: s.type, lv: s.lv, deco: null }));
    });
    // 装飾品をスロットに割り当て（小さいスロットから）
    const order = slots.map((s, i) => i).sort((a, b) => slots[a].lv - slots[b].lv);
    for (const [deco, type, lv] of r.picks) {
      const idx = order.find((i) => !slots[i].deco && slots[i].type === type && slots[i].lv === lv);
      if (idx !== undefined) slots[idx].deco = deco;
    }
    return Object.assign(evaluate(data, items, slots.filter((s) => s.deco).map((s) => ({ owner: s.owner, type: s.type, lv: s.lv, deco: s.deco.id })), Object.fromEntries(targets)), {
      unmetPoints: r.unmet,
    });
  }

  // 装備一式（＋装飾品の配置）から発動スキルを計算する。装備構成の画面でも使う
  function evaluate(data, items, decoPlacement, targetMap) {
    const R = data.rules;
    const skillInfo = {};
    for (const s of data.skills) skillInfo[s.n] = s;
    const decoById = {};
    for (const d of data.decos) decoById[d.id] = d;
    const total = {};
    const add = (sk) => (sk || []).forEach(([n, lv]) => (total[n] = (total[n] || 0) + lv));
    const slots = [];
    for (const key of Object.keys(items)) {
      const it = items[key];
      if (!it) continue;
      add(it.sk);
      const raw = it.sl || [];
      raw.forEach((s) => {
        const o = typeof s === "object" ? s : { type: key === "weapon" ? R.weaponSlotType : key === "charm" ? R.charmSlotType : R.armorSlotType, lv: s };
        slots.push({ owner: key, ownerName: it.n, type: o.type, lv: o.lv, deco: null });
      });
    }
    for (const p of decoPlacement || []) {
      const d = decoById[p.deco];
      if (!d) continue;
      const s = slots.find((x) => !x.deco && x.owner === p.owner && x.type === p.type && x.lv === p.lv) || slots.find((x) => !x.deco && x.owner === p.owner && x.type === d.type && x.lv >= d.lv);
      if (s) { s.deco = d; add(d.sk); }
    }
    const skills = Object.entries(total).map(([n, lv]) => {
      const info = skillInfo[n] || {};
      const max = info.max || null;
      const eff = max ? Math.min(lv, max) : lv;
      const tiers = (data.sets[n] || []).filter((t) => t.need && lv >= t.need);
      return { n, lv, eff, max, kind: info.kind || "", over: max ? Math.max(0, lv - max) : 0, target: targetMap ? targetMap[n] || 0 : 0, tiers };
    });
    const isSet = (s) => R.setKinds.includes(s.kind);
    skills.sort((a, b) => (b.target > 0) - (a.target > 0) || isSet(a) - isSet(b) || b.eff - a.eff || a.n.localeCompare(b.n, "ja"));
    const unmet = targetMap ? Object.entries(targetMap).filter(([n, lv]) => lv > 0 && (Math.min(total[n] || 0, (skillInfo[n] || {}).max || 99) < lv)).map(([n, lv]) => ({ n, need: lv, have: total[n] || 0, short: lv - (total[n] || 0) })) : [];
    const excess = skills.filter((s) => s.over > 0 || (s.target && s.lv > s.target)).map((s) => ({ n: s.n, lv: s.lv, target: s.target, max: s.max, overMax: s.over, overTarget: s.target ? Math.max(0, Math.min(s.lv, s.max || s.lv) - s.target) : 0 }));
    const defense = Object.keys(items).reduce((a, k) => a + ((items[k] && items[k].d) || 0), 0);
    return {
      items, slots, skills, unmet, excess, defense,
      freeSlots: slots.filter((s) => !s.deco),
      setSkills: skills.filter((s) => isSet(s)).map((s) => ({ n: s.n, count: s.lv, tiers: s.tiers, next: (data.sets[s.n] || []).find((t) => t.need > s.lv) || null })),
    };
  }

  const api = { solve, evaluate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MHSolver = api;
})(typeof window !== "undefined" ? window : globalThis);
