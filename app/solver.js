/* スキルシミュレーターの計算部分（画面とは独立。Node でもテストできる）
 *
 * シリーズごとの違いは data.rules（Excel の「ルール」シート）から読む。ここにはシリーズ名を書かない。
 *   - 防具部位 / 全身防具        rules.parts / rules.fullBody
 *   - スロットの種類              rules.weaponSlotType / armorSlotType / charmSlotType
 *   - スキル種別→入るスロット     rules.kindToSlot（無い種別＝装飾品では積めない。例: シリーズスキル）
 *
 * 探し方（総当たりにしない）
 *   1. 目標スキルへの寄与・スロット・（並べ替えや下限に使うなら）防御/耐性だけを見て、
 *      部位ごとに「他の装備に完全に負けている装備」を消す。除外スキルを持つ装備・装飾品は最初に外す
 *   2. 武器→護石→防具の順に深さ優先で組み、各段階で
 *        - 残りの部位と装飾品を最大限使っても目標に届かない
 *        - 防御/耐性の下限に届かない
 *        - 並べ替えの基準（防御など）が、集めた上位 limit 件の最下位を超えられない
 *      なら打ち切る
 *   3. 組み上がったら、空けておくスロットを先に確保し、足りない分を装飾品で埋める（小さいスロットから。メモ化）
 *   4. 1件も無ければ、「足りない量が最小」の組み合わせを探して近い候補として返す
 *
 * 限界突破後の防具（取り込みで「防具名＋」として作る。item.lb=true, item.base=前のID）
 *   - 前で足りる組み合わせを優先する: 前の防具は＋の防具に負けても消さない。＋の防具を前に戻しても
 *     成立する組み合わせは出さない（前の組み合わせとして出る）。並べ替えは「＋の数が少ない順」を先にする
 *
 * req: {
 *   skills: {スキル名: Lv}, weaponType, fixed: {weapon|charm|頭…: id}, exclude: [id], excludeSkills: [スキル名],
 *   ownedOnly, ownedCharms, ownedWeapons,
 *   artia: { 種別: ""|スキル名 } … あれば特殊武器（customWeapon）を候補に入れる。空欄の種別は欲しいスキルから自動で選ぶ。fixed.weapon が "art:" ならそれだけを使う
 *   minDef, minRes: [火,水,雷,氷,龍]（null は指定なし）, freeSlots: [{type, lv, n}]（空けておくスロット）,
 *   sort: "defense" | "res0"〜"res4" | "slots" | "extra"（既定 "slots"）, limit（既定 10）, timeLimitMs,
 *   firstOnly（1件見つけたら終わる。「追加できるスキル」の判定用）, noNear（近い候補を探さない）
 * }
 */
(function (root) {
  "use strict";
  const NONE = "__none__"; // fixed.charm にこれを入れると「護石なし」で探す（護石の逆引き用）

  function solve(data, req) {
    const t0 = Date.now();
    const R = data.rules;
    const limit = req.limit || 10;
    const timeLimit = req.timeLimitMs || 4000;
    const sortKey = req.sort || "slots";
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
    const exSkills = new Set((req.excludeSkills || []).filter((n) => !targets.some(([t]) => t === n)));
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
    const hasExSkill = (it) => exSkills.size && (it.sk || []).some(([n]) => exSkills.has(n));
    const usable = (it) => !excluded.has(it.id) && !(it.base && excluded.has(it.base)) && !hasExSkill(it);
    const armorById = new Map(data.armor.map((a) => [a.id, a]));

    // 並べ替え・下限に使う数値（防御・耐性）。足し算で増えるもの
    const minRes = (req.minRes || []).map((x) => (x === null || x === undefined || x === "" ? null : Number(x)));
    const useDef = sortKey === "defense" || req.minDef > 0;
    const resUsed = [0, 1, 2, 3, 4].filter((i) => sortKey === "res" + i || minRes[i] !== null && minRes[i] !== undefined);
    const keyOf = (c) => (sortKey === "defense" ? c.def : sortKey.startsWith("res") ? c.res[+sortKey.slice(3)] : 0);
    const additiveSort = sortKey === "defense" || sortKey.startsWith("res");

    // ---------- 候補 ----------
    const mk = (kind, item, slots) => ({ kind, item, slots, vec: vecOf(item.sk), def: item.d || 0, res: (item.res || [0, 0, 0, 0, 0]).map((x) => x || 0), sv: slotVal(slots) });
    const wSlots = (w) => (w.sl || []).map((lv) => (typeof lv === "object" ? lv : { type: R.weaponSlotType, lv }));
    const aSlots = (a) => (a.sl || []).map((lv) => ({ type: R.armorSlotType, lv }));
    const cSlots = (c) => (c.sl || []).map((s) => (typeof s === "object" ? s : { type: R.charmSlotType, lv: s }));

    const fixed = req.fixed || {};
    let weapons;
    const ownedW = (req.ownedWeapons || []).map((w) => mk("weapon", w, wSlots(w)));
    // 特殊武器（ワイルズは巨戟アーティア）: スロット固定・スキル種別ごとに1つ。「自動」なら目標スキルの中から選ぶ
    const artiaList = () => {
      const A = req.artia || {};
      const kinds = R.customWeapon.skillKinds || [];
      let combos = [[]];
      for (const kind of kinds) {
        const pick = A[kind];
        const opts = pick ? [pick] : targets.map(([n]) => n).filter((n) => skillInfo[n].kind === kind).concat([null]);
        combos = combos.flatMap((c) => opts.filter((o) => !o || !exSkills.has(o)).map((o) => c.concat([o])));
      }
      return combos.map((c) => artiaItem(data, c.filter(Boolean), req.weaponType)).map((w) => mk("weapon", w, wSlots(w)));
    };
    if (fixed.weapon && String(fixed.weapon).startsWith("art:")) {
      weapons = artiaList();
    } else if (fixed.weapon) {
      const w = data.weapons.find((x) => x.id === fixed.weapon) || (req.ownedWeapons || []).find((x) => x.id === fixed.weapon);
      if (!w) return { ok: false, error: "固定した武器が見つかりません", results: [] };
      weapons = [mk("weapon", w, wSlots(w))];
    } else {
      weapons = data.weapons
        .filter((w) => (!req.weaponType || w.t === req.weaponType) && usable(w) && !(req.ownedOnly && w.art))
        .map((w) => mk("weapon", w, wSlots(w)))
        .concat(ownedW.filter((w) => (!req.weaponType || w.item.t === req.weaponType) && usable(w.item)))
        .concat(req.artia && R.customWeapon.name && !excluded.has("art:") ? artiaList() : []);
    }
    const noCharm = mk("charm", { id: null, n: "（なし）", sk: [] }, []);
    let charms;
    if (fixed.charm === NONE) charms = [noCharm];
    else if (fixed.charm) {
      const c = data.charms.find((x) => x.id === fixed.charm) || (req.ownedCharms || []).find((x) => x.id === fixed.charm);
      if (!c) return { ok: false, error: "固定した護石が見つかりません", results: [] };
      charms = [mk("charm", c, cSlots(c))];
    } else {
      charms = data.charms.concat(req.ownedCharms || []).filter(usable).map((c) => mk("charm", c, cSlots(c)));
      charms.push(noCharm);
    }
    const partLists = R.parts.map((p) => {
      if (fixed[p]) {
        const a = data.armor.find((x) => x.id === fixed[p]);
        return a ? [mk("armor", a, aSlots(a))] : [];
      }
      const l = data.armor.filter((a) => a.p === p && usable(a)).map((a) => mk("armor", a, aSlots(a)));
      l.push(mk("armor", { id: null, n: "（なし）", p, sk: [] }, []));
      return l;
    });
    const anyFixedPart = R.parts.some((p) => fixed[p]);
    const fullBody = R.fullBody && !anyFixedPart
      ? data.armor.filter((a) => a.p === R.fullBody && usable(a)).map((a) => Object.assign(mk("armor", a, aSlots(a)), { full: true }))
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
    // 防御・耐性（使うときだけ）も比べる。全身防具は別の部位扱いなので比べる相手にしない
    function statsGE(a, b) {
      if (useDef && a.def < b.def) return false;
      for (const i of resUsed) if (a.res[i] < b.res[i]) return false;
      return true;
    }
    function prune(list) {
      if (list.length <= 1) return list;
      const cv = list.map((c) => clamp(c.vec));
      const keep = [];
      for (let i = 0; i < list.length; i++) {
        let dom = false;
        for (let j = 0; j < list.length && !dom; j++) {
          if (i === j || !!list[i].full !== !!list[j].full) continue;
          if (!list[i].item.lb && list[j].item.lb) continue; // 限界突破前の防具は＋の防具では消さない（前で足りるなら前を出すため）
          let ge = true, gt = false;
          for (let k = 0; k < K; k++) {
            if (cv[j][k] < cv[i][k]) { ge = false; break; }
            if (cv[j][k] > cv[i][k]) gt = true;
          }
          if (!ge || !slotsDominate(list[j].slots, list[i].slots) || !statsGE(list[j], list[i])) continue;
          const sameSlots = slotsDominate(list[i].slots, list[j].slots);
          const sameStats = statsGE(list[i], list[j]);
          if (gt || !sameSlots || !sameStats) dom = true;
          else if (!!list[i].item.virtual !== !!list[j].item.virtual) continue; // 特殊武器（巨戟アーティアなど）と同性能の通常武器は両方残す（どちらも結果に出す）
          else if (list[j].def > list[i].def || (list[j].def === list[i].def && j < i)) dom = true; // 全く同じ性能なら防御が高い方・先の方を残す
        }
        if (!dom) keep.push(list[i]);
      }
      // 寄与の大きい順 → 並べ替えの基準の大きい順 → スロットの多い順（良い答えを早く見つけるため）
      const contrib = (c) => c.vec.reduce((s, x, k) => s + Math.min(x, need[k]), 0);
      keep.sort((a, b) => contrib(b) - contrib(a) || keyOf(b) - keyOf(a) || b.sv - a.sv || b.def - a.def);
      return keep;
    }
    const positionsAll = [
      { key: "weapon", label: "武器", list: prune(weapons) },
      { key: "charm", label: "護石", list: prune(charms) },
      ...R.parts.map((p, i) => ({ key: p, label: p, list: prune(i === 0 ? partLists[i].concat(fullBody) : partLists[i]) })),
    ];
    for (const pos of positionsAll) if (!pos.list.length) return { ok: false, error: `${pos.label}の候補がありません（固定・除外を確認してください）`, results: [] };

    // ---------- 装飾品 ----------
    const decosBySkill = targets.map(() => []);
    const decoList = [];
    for (const d of data.decos) {
      if (!usable(d)) continue;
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
    for (const pos of positionsAll) for (const c of pos.list) c.cap = slotCap(c.slots);
    // 限界突破前だけの候補（まずこれで探し、件数が足りないときだけ＋の防具も入れて探す）
    const positionsBase = positionsAll.map((p) => Object.assign({}, p, { list: p.list.filter((c) => !c.item.lb) }));
    const hasLb = positionsAll.some((p, i) => p.list.length !== positionsBase[i].list.length);

    // ---------- 残りの部位で得られる最大値（打ち切り用） ----------
    const P = positionsAll.length;
    let positions, sufVec, sufCap, sufDef, sufSv, sufKey, sufRes;
    function usePositions(pp) {
    positions = pp;
    const maxOf = (i, f) => Math.max(...positions[i].list.map(f));
    sufVec = Array.from({ length: P + 1 }, () => new Array(K).fill(0));
    sufCap = Array.from({ length: P + 1 }, () => Object.fromEntries(types.map((t) => [t, 0])));
    sufDef = new Array(P + 1).fill(0); sufSv = new Array(P + 1).fill(0); sufKey = new Array(P + 1).fill(0);
    sufRes = Array.from({ length: P + 1 }, () => [0, 0, 0, 0, 0]);
    for (let i = P - 1; i >= 0; i--) {
      for (let k = 0; k < K; k++) sufVec[i][k] = sufVec[i + 1][k] + maxOf(i, (c) => c.vec[k]);
      for (const t of types) sufCap[i][t] = sufCap[i + 1][t] + maxOf(i, (c) => c.cap[t]);
      sufDef[i] = sufDef[i + 1] + maxOf(i, (c) => c.def);
      sufSv[i] = sufSv[i + 1] + maxOf(i, (c) => c.sv);
      sufKey[i] = sufKey[i + 1] + maxOf(i, keyOf);
      for (let r = 0; r < 5; r++) sufRes[i][r] = sufRes[i + 1][r] + maxOf(i, (c) => c.res[r]);
    }
    }
    // 全身防具を選んだら残りの防具部位は空になる。上の上限は全身防具の値も含むので、打ち切りは安全側

    // ---------- 空けておくスロット ----------
    const reserveReq = (req.freeSlots || []).flatMap((x) => Array.from({ length: x.n || 1 }, () => ({ type: x.type, lv: x.lv }))).sort((a, b) => b.lv - a.lv);
    function reserve(slots) {
      // 指定されたスロットを、条件を満たす中で一番小さいスロットから確保する。確保できなければ null
      if (!reserveReq.length) return { rest: slots, kept: [] };
      const used = new Array(slots.length).fill(false);
      const kept = [];
      for (const rq of reserveReq) {
        let bi = -1;
        slots.forEach((s, i) => { if (!used[i] && s.type === rq.type && s.lv >= rq.lv && (bi < 0 || s.lv < slots[bi].lv)) bi = i; });
        if (bi < 0) return null;
        used[bi] = true; kept.push(slots[bi]);
      }
      return { rest: slots.filter((_, i) => !used[i]), kept };
    }

    // ---------- 装飾品の割り当て（メモ化つき） ----------
    const memo = new Map();
    function decoSolve(def, slots, relaxed) {
      // slots: [{type, lv}]。小さいスロットから使うのが最適なので、種類・Lvごとの個数で状態を表す
      const cnt = {};
      for (const t of types) cnt[t] = new Array(R.slotMax + 1).fill(0);
      for (const s of slots) if (cnt[s.type]) cnt[s.type][Math.min(s.lv, R.slotMax)]++;
      return rec(def.slice(), cnt, relaxed);
    }
    function rec(def, cnt, relaxed) {
      const k = def.findIndex((x) => x > 0);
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
    let nodes = 0, truncated = false, done = false;
    const results = [];
    const seen = new Set();
    function worst() { return results.length < limit ? null : results[results.length - 1]; }
    function better(a, b) { // a が b より良いか
      if (a.unmet !== b.unmet) return a.unmet < b.unmet;
      if (a.lbN !== b.lbN) return a.lbN < b.lbN; // 限界突破前で足りる構成を先に
      if (sortKey === "extra" && a.extra !== b.extra) return a.extra > b.extra;
      if (additiveSort && a.key !== b.key) return a.key > b.key;
      if (a.free !== b.free) return a.free > b.free;
      if (a.waste !== b.waste) return a.waste < b.waste;
      if (a.def !== b.def) return a.def > b.def;
      return isArtRes(a) && !isArtRes(b); // 同じ性能なら特殊武器（巨戟アーティアなど）の構成を先に出す
    }
    const isArtRes = (r) => r.items.some((c) => c.item.virtual);
    const sigOf = (r) => r.items.map((c) => c.item.id).join("|");
    function push(r) {
      const sig = sigOf(r);
      if (seen.has(sig)) return;
      seen.add(sig);
      let i = results.length;
      results.push(r);
      while (i > 0 && better(results[i], results[i - 1])) { [results[i], results[i - 1]] = [results[i - 1], results[i]]; i--; }
      if (results.length > limit) seen.delete(sigOf(results.pop()));
      if (req.firstOnly && !r.unmet) done = true;
    }

    function run(relaxed) {
      const chosen = [];
      const cur = new Array(K).fill(0);
      const curCap = Object.fromEntries(types.map((t) => [t, 0]));
      const st = { def: 0, sv: 0, key: 0, res: [0, 0, 0, 0, 0] };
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
      function statsOK(i) {
        if (req.minDef > 0 && st.def + sufDef[i] < req.minDef) return false;
        for (const r of resUsed) if (minRes[r] !== null && minRes[r] !== undefined && st.res[r] + sufRes[i][r] < minRes[r]) return false;
        return true;
      }
      function dfs(i, skipArmor) {
        if (truncated || done) return;
        if ((++nodes & 1023) === 0 && Date.now() - t0 > timeLimit) { truncated = true; return; }
        const j = skipArmor ? P : i;
        if (!statsOK(j)) return;
        const lb = lowerUnmet(j);
        if (!relaxed && lb > 0) return;
        const w = worst();
        if (relaxed && w && lb > w.unmet) return;
        // 並べ替えの基準が、上位 limit 件の最下位を超えられないなら打ち切り（不足0の候補どうしのとき）
        if (!relaxed && w && !w.unmet && !w.lbN) {
          if (additiveSort && st.key + sufKey[j] < w.key) return;
          if (sortKey === "slots" && st.sv + sufSv[j] < w.free) return;
        }
        if (i === P || skipArmor) return leaf(relaxed);
        for (const c of positions[i].list) {
          chosen.push(c);
          for (let k = 0; k < K; k++) cur[k] += c.vec[k];
          for (const t of types) curCap[t] += c.cap[t];
          st.def += c.def; st.sv += c.sv; st.key += keyOf(c);
          for (let r = 0; r < 5; r++) st.res[r] += c.res[r];
          dfs(i + 1, skipArmor || !!c.full);
          for (let r = 0; r < 5; r++) st.res[r] -= c.res[r];
          st.def -= c.def; st.sv -= c.sv; st.key -= keyOf(c);
          for (const t of types) curCap[t] -= c.cap[t];
          for (let k = 0; k < K; k++) cur[k] -= c.vec[k];
          chosen.pop();
          if (truncated || done) return;
        }
      }
      function leaf(relaxed) {
        if (!statsOK(P)) return;
        const def = need.map((n, k) => Math.max(0, n - cur[k]));
        const slots = [];
        chosen.forEach((c) => c.slots.forEach((s) => slots.push(s)));
        const rs = reserve(slots);
        if (!rs) return;
        // 装飾品で埋められないスキル（シリーズ等）の不足
        let fixedUnmet = 0;
        const dd = def.map((x, k) => { if (x > 0 && !slotTypeOf[k]) { fixedUnmet += x; return 0; } return x; });
        if (!relaxed && fixedUnmet) return;
        const r = decoSolve(dd, rs.rest, relaxed);
        if (!r) return;
        const unmet = r.unmet + fixedUnmet;
        if (!relaxed && unmet) return;
        // 限界突破後の防具を前に戻しても同じだけ満たせるなら、この組み合わせは出さない（前の方で出る）
        let lbN = 0;
        for (let x = 0; x < chosen.length; x++) {
          const c = chosen[x];
          if (!c.item.lb) continue;
          lbN++;
          const b = armorById.get(c.item.base);
          if (!b) continue;
          const sl2 = [];
          chosen.forEach((o, y) => (y === x ? aSlots(b) : o.slots).forEach((s) => sl2.push(s)));
          const rs2 = reserve(sl2);
          if (!rs2) continue;
          const r2 = decoSolve(dd, rs2.rest, relaxed);
          if (r2 && r2.unmet + fixedUnmet <= unmet) return;
        }
        const total = slotVal(slots);
        const waste = cur.reduce((s, x, k) => s + Math.max(0, x - need[k]), 0);
        const cand = { items: chosen.slice(), picks: r.picks, unmet, free: total - r.used, waste, def: st.def, key: st.key, extra: 0, lbN };
        if (sortKey === "extra") cand.extra = extraCount(chosen, r.picks);
        const w = worst();
        if (!w || better(cand, w)) push(cand);
      }
      dfs(0, false);
    }
    // 目標以外に発動するスキルの数（並べ替え「条件外スキル」用）
    function extraCount(chosen, picks) {
      const tot = {};
      const add = (sk) => (sk || []).forEach(([n, lv]) => (tot[n] = (tot[n] || 0) + lv));
      chosen.forEach((c) => add(c.item.sk));
      picks.forEach(([d]) => add(d.sk));
      let n = 0;
      for (const [s, lv] of Object.entries(tot)) {
        if (s in tIndex) continue;
        const info = skillInfo[s] || {};
        if (R.setKinds.includes(info.kind)) { if ((data.sets[s] || []).some((t) => t.need && lv >= t.need)) n++; }
        else n++;
      }
      return n;
    }

    let mode = "ok";
    if (!req.forceNear) {
      usePositions(positionsBase); run(false);
      if (hasLb && results.length < limit && !done && !truncated) { usePositions(positionsAll); run(false); }
    }
    if (!results.length && !req.noNear) { memo.clear(); truncated = false; done = false; usePositions(positionsAll); run(true); mode = "near"; }

    return {
      ok: mode === "ok" && results.length > 0,
      mode,
      warnings,
      results: results.map((r) => describe(data, r, targets)),
      stats: { nodes, ms: Date.now() - t0, truncated, candidates: Object.fromEntries(positionsAll.map((p) => [p.label, p.list.length])) },
    };
  }

  // 結果を表示用にまとめる（全スキルの合計・超過・余りスロット・装飾品の配置）
  function describe(data, r, targets) {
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
    const res = [0, 1, 2, 3, 4].map((i) => Object.keys(items).reduce((a, k) => a + (((items[k] && items[k].res) || [])[i] || 0), 0));
    // 目標以外に発動しているスキル（シリーズ・グループは段階に届いたものだけ）
    const extra = skills.filter((s) => !s.target && (!isSet(s) || s.tiers.length));
    return {
      items, slots, skills, unmet, excess, defense, res, extra,
      freeSlots: slots.filter((s) => !s.deco),
      setSkills: skills.filter((s) => isSet(s)).map((s) => ({ n: s.n, count: s.lv, tiers: s.tiers, next: (data.sets[s.n] || []).find((t) => t.need > s.lv) || null })),
    };
  }

  // 1件でも条件を満たす構成があるか（「追加できるスキル」の判定用）。null は時間切れで不明
  function feasible(data, req, ms) {
    const r = solve(data, Object.assign({}, req, { firstOnly: true, noNear: true, limit: 1, sort: "slots", timeLimitMs: ms || 400 }));
    if (r.error) return false;
    if (r.ok) return true;
    return r.stats && r.stats.truncated ? null : false;
  }

  /* 護石の逆引き: 護石なしで探し、目標に足りない分（＝護石に付いていれば成立するスキル）を集める
   * 戻り値 { needs: [{ skills: [[名前, Lv]…], total, example }], error } 。maxSkills 個までのスキルで埋まるものだけ */
  function charmSearch(data, req, maxSkills) {
    const R = data.rules;
    const kindOf = Object.fromEntries(data.skills.map((s) => [s.n, s.kind]));
    const fixed = Object.assign({}, req.fixed || {}, { charm: NONE });
    const r = solve(data, Object.assign({}, req, { fixed, limit: 150, sort: "slots", timeLimitMs: req.timeLimitMs || 5000 }));
    if (r.error) return { needs: [], error: r.error };
    if (r.ok) return { needs: [{ skills: [], total: 0, example: r.results[0] }], error: "" };
    const seen = new Map();
    for (const x of r.results) {
      const lack = x.unmet.map((u) => [u.n, u.need - Math.min(u.have, (data.skills.find((s) => s.n === u.n) || {}).max || 99)]).filter(([, lv]) => lv > 0);
      if (!lack.length || lack.length > maxSkills) continue;
      if (lack.some(([n]) => R.setKinds.includes(kindOf[n]))) continue; // シリーズ・グループは護石に付かない
      lack.sort((a, b) => a[0].localeCompare(b[0], "ja"));
      const key = lack.map((p) => p.join(":")).join(",");
      if (!seen.has(key)) seen.set(key, { skills: lack, total: lack.reduce((a, p) => a + p[1], 0), example: x });
    }
    const needs = [...seen.values()].sort((a, b) => a.total - b.total || a.skills.length - b.skills.length).slice(0, 30);
    return { needs, error: "", truncated: r.stats.truncated };
  }

  /* 特殊武器（巨戟アーティアなど）の中身を作る。ID は "art:スキル名|スキル名"（装備構成にもこの ID で保存する）
   * スロットは rules.customWeapon.slots（無ければ 最大Lv×3）、スキルは1つにつき +1 */
  function artiaItem(data, skills, type) {
    const R = data.rules, cw = R.customWeapon || {};
    const sl = (cw.slots && cw.slots.length ? cw.slots : [R.slotMax, R.slotMax, R.slotMax]).map((lv) => ({ type: R.weaponSlotType, lv }));
    const label = cw.label || cw.name || "特殊武器";
    return { id: "art:" + skills.join("|"), n: label + (skills.length ? "（" + skills.join("・") + "）" : ""), t: type || "", sl, sk: skills.map((n) => [n, 1]), art: true, virtual: true };
  }
  function artiaFromId(data, id, type) {
    if (!id || !String(id).startsWith("art:")) return null;
    const names = String(id).slice(4).split("|").filter(Boolean);
    return artiaItem(data, names, type);
  }

  const api = { solve, evaluate, feasible, charmSearch, artiaItem, artiaFromId, NONE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MHSolver = api;
})(typeof window !== "undefined" ? window : globalThis);
