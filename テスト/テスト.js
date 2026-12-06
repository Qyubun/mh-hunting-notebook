/* スキルシミュレーターの検証。 実行: node テスト.js   （テスト.bat でも可）
 *  1. 手で作った小さなデータで、答えが分かっている構成を確かめる
 *  2. 小さなランダムデータで、総当たりの答えと一致するか確かめる（200回）
 *  3. ワイルズの実データで、出てきた候補が本当に条件を満たすか、別の計算で確かめる
 */
const path = require("path");
global.window = global;
const S = require(path.join(__dirname, "..", "app", "solver.js"));
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log("  ✗ " + msg); } }
function section(t) { console.log("■ " + t); }

// ---------------------------------------------------------------- 1. 手作りデータ
const rules = { parts: ["頭", "胴"], fullBody: "全身", slotMax: 3, slotTypes: ["武器", "防具"], weaponSlotType: "武器", armorSlotType: "防具", charmSlotType: "防具",
  kindToSlot: { 武器: "武器", 防具: "防具" }, setKinds: ["シリーズ"], customCharm: { enabled: true, maxSkills: 3, maxSlots: 3 }, customWeapon: { name: "アーティア", skillKinds: ["シリーズ"] }, weaponTypes: ["大剣"], elements: [] };
const base = {
  rules,
  skills: [{ n: "攻撃", kind: "武器", max: 5 }, { n: "見切り", kind: "武器", max: 5 }, { n: "弱点特効", kind: "防具", max: 5 }, { n: "体術", kind: "防具", max: 5 }, { n: "竜の力", kind: "シリーズ", max: 4 }],
  sets: { 竜の力: [{ need: 2, name: "竜Ⅰ" }, { need: 4, name: "竜Ⅱ" }] },
  weapons: [
    { id: "w1", t: "大剣", n: "剣A", sl: [3], sk: [["攻撃", 1]] },
    { id: "w2", t: "大剣", n: "剣B", sl: [1, 1], sk: [] },
    { id: "w3", t: "大剣", n: "アーティア剣", sl: [3, 3, 3], sk: [], art: true },
  ],
  armor: [
    { id: "h1", p: "頭", n: "頭A", d: 10, sl: [1], sk: [["弱点特効", 2], ["竜の力", 1]] },
    { id: "h2", p: "頭", n: "頭B", d: 12, sl: [3], sk: [["体術", 1]] },
    { id: "b1", p: "胴", n: "胴A", d: 10, sl: [], sk: [["弱点特効", 1], ["竜の力", 1]] },
    { id: "b2", p: "胴", n: "胴B", d: 9, sl: [2, 2], sk: [] },
    { id: "f1", p: "全身", n: "全身X", d: 50, sl: [], sk: [["体術", 5]] },
  ],
  decos: [
    { id: "d1", n: "攻撃珠", lv: 1, type: "武器", sk: [["攻撃", 1]] },
    { id: "d2", n: "攻撃珠Ⅲ", lv: 3, type: "武器", sk: [["攻撃", 3]] },
    { id: "d3", n: "見切・攻撃珠", lv: 3, type: "武器", sk: [["見切り", 3], ["攻撃", 1]] },
    { id: "d4", n: "痛撃珠", lv: 3, type: "防具", sk: [["弱点特効", 1]] },
    { id: "d5", n: "体術珠", lv: 1, type: "防具", sk: [["体術", 1]] },
  ],
  charms: [{ id: "c1", n: "攻撃の護石", r: 5, sk: [["攻撃", 2]], sl: [] }],
};

section("手作りデータ");
{
  // 攻撃4: 剣A(攻撃1)+攻撃珠Ⅲ(3) が最もスロットを使わない（1スロ）。護石なら攻撃2…剣Aと護石と攻撃珠1つ
  const r = S.solve(base, { skills: { 攻撃: 4 }, weaponType: "大剣" });
  ok(r.ok, "攻撃Lv4 は作れる");
  const b = r.results[0];
  ok(b && (b.skills.find((s) => s.n === "攻撃") || {}).lv >= 4, "1位の候補で攻撃Lv4以上");
  ok(b && b.unmet.length === 0, "不足なし");
}
{
  // 弱点特効は防具スロットにしか入らない。武器スロット③があっても使えない
  const r = S.solve(base, { skills: { 弱点特効: 5 }, weaponType: "大剣" });
  // 頭A(2)+胴A(1)=3、痛撃珠はLv3スロットが必要: 頭Aは①、胴Aは無し → 防具③スロットが無いので 3 止まり。頭B(③)+胴A=1+痛撃珠1=2…
  ok(!r.ok && r.mode === "near", "弱点特効Lv5 は作れない（防具の③スロットが足りない）");
  const best = r.results[0];
  ok(best && best.unmet.length === 1 && best.unmet[0].n === "弱点特効", "足りないのは弱点特効だと示す");
  ok(best && best.unmet[0].have === 3, "近い候補は弱点特効Lv3（頭A+胴A）: 実際 " + (best && best.unmet[0].have));
}
{
  // 武器用の装飾品が防具スロットに入らないこと
  const r = S.solve(base, { skills: { 攻撃: 5, 見切り: 3 }, weaponType: "大剣", fixed: { weapon: "w2" } });
  // 剣B(①①)では Lv3 の見切・攻撃珠が入らない → 作れない
  ok(!r.ok, "剣Bでは見切り3は作れない（武器スロットがLv1のみ）");
}
{
  // シリーズスキルは装飾品で積めない。竜の力2 = 頭A+胴A
  const r = S.solve(base, { skills: { 竜の力: 2 }, weaponType: "大剣" });
  ok(r.ok, "竜の力2部位 は作れる");
  const b = r.results[0];
  ok(b && b.items["頭"].id === "h1" && b.items["胴"].id === "b1", "頭Aと胴Aを使う");
  ok(b && b.setSkills.find((s) => s.n === "竜の力").tiers.length === 1, "段階『竜Ⅰ』が発動");
  // アーティアのシリーズスキル(+1)で 竜の力3
  const r2 = S.solve(base, { skills: { 竜の力: 3 }, weaponType: "大剣", ownedWeapons: [{ id: "o:a1", t: "大剣", n: "自分のアーティア", sl: [{ type: "武器", lv: 3 }], sk: [["竜の力", 1]] }] });
  ok(r2.ok && r2.results[0].items.weapon.id === "o:a1", "アーティアの竜の力+1 で3部位ぶんになる");
}
{
  // 鑑定護石（武器スロット付き）を使うと攻撃5+見切り3 ができる
  const charm = { id: "o:c1", n: "鑑定護石", sk: [["攻撃", 3]], sl: [{ type: "武器", lv: 3 }] };
  const r = S.solve(base, { skills: { 攻撃: 5, 見切り: 6 }, weaponType: "大剣", ownedCharms: [charm], fixed: { weapon: "w1" } });
  ok(r.warnings && r.warnings.some((w) => w.includes("上限")), "見切り6は上限5に直して探し、その旨を知らせる");
  const r2 = S.solve(base, { skills: { 攻撃: 5, 見切り: 6 > 5 ? 3 : 3 }, weaponType: "大剣", ownedCharms: [charm], fixed: { weapon: "w1" } });
  ok(r2.ok && r2.results[0].items.charm.id === "o:c1", "鑑定護石の武器スロットを使って作れる");
  const placed = r2.results[0].slots.filter((s) => s.deco);
  ok(placed.every((s) => s.deco.type === s.type && s.deco.lv <= s.lv), "装飾品は同じ種類・Lv以下のスロットにだけ入っている");
}
{
  // 除外・固定
  const r = S.solve(base, { skills: { 弱点特効: 2 }, weaponType: "大剣", exclude: ["h1"] });
  ok(r.results.every((x) => !x.items["頭"] || x.items["頭"].id !== "h1"), "除外した頭Aは使われない");
  const r2 = S.solve(base, { skills: { 攻撃: 1 }, weaponType: "大剣", fixed: { 頭: "h2" } });
  ok(r2.results.every((x) => x.items["頭"].id === "h2"), "固定した頭Bが必ず使われる");
  // 所持品のみ: データのアーティア武器は使わない
  const r3 = S.solve(base, { skills: { 攻撃: 7 > 5 ? 5 : 5 }, weaponType: "大剣", ownedOnly: true });
  ok(r3.results.every((x) => x.items.weapon.id !== "w3"), "所持品のみではデータのアーティア武器を使わない");
}
{
  // 全身防具（1つで全部位）
  const r = S.solve(base, { skills: { 体術: 5 }, weaponType: "大剣" });
  ok(r.ok && r.results.some((x) => x.items["全身"] && x.items["全身"].id === "f1"), "全身防具で体術5");
  ok(r.results.every((x) => !(x.items["全身"] && (x.items["頭"] || x.items["胴"]))), "全身防具と他の防具を同時に使わない");
}

{
  // 2026-12-05 追加: 除外スキル・空けておくスロット・防御の下限・並べ替え・逆引き
  const r = S.solve(base, { skills: { 弱点特効: 1 }, weaponType: "大剣", excludeSkills: ["竜の力"] });
  ok(r.ok && r.results.every((x) => !x.skills.some((s) => s.n === "竜の力")), "除外スキル（竜の力）を持つ装備は使わない");
  const r2 = S.solve(base, { skills: { 攻撃: 1 }, weaponType: "大剣", freeSlots: [{ type: "防具", lv: 2, n: 2 }] });
  ok(r2.ok && r2.results.every((x) => x.freeSlots.filter((s) => s.type === "防具" && s.lv >= 2).length >= 2), "防具②以上を2つ空けた候補だけ");
  const r3 = S.solve(base, { skills: { 攻撃: 1 }, weaponType: "大剣", minDef: 50 });
  ok(r3.ok && r3.results.every((x) => x.defense >= 50), "防御50以上の候補だけ（全身X）");
  const r4 = S.solve(base, { skills: { 攻撃: 1 }, weaponType: "大剣", sort: "defense", limit: 200 });
  ok(r4.ok && r4.results.every((x, i, a) => !i || a[i - 1].defense >= x.defense), "防御の高い順に並ぶ");
  const r5 = S.charmSearch(base, { skills: { 攻撃: 5, 見切り: 3 }, weaponType: "大剣", fixed: { weapon: "w2" } }, 3);
  ok(r5.needs.length && r5.needs[0].skills.some(([n]) => n === "見切り"), "逆引き: 見切りの付いた護石が要ると分かる");
  ok(S.feasible(base, { skills: { 攻撃: 4 }, weaponType: "大剣" }) === true && S.feasible(base, { skills: { 弱点特効: 5 }, weaponType: "大剣" }) === false, "feasible で作れる/作れないを判定");
}

// ---------------------------------------------------------------- 2. 総当たりとの照合
section("総当たりとの照合（ランダム200回）");
function rnd(n) { return Math.floor(Math.random() * n); }
function randData() {
  const skills = [{ n: "A", kind: "武器", max: 4 }, { n: "B", kind: "武器", max: 3 }, { n: "C", kind: "防具", max: 4 }, { n: "D", kind: "防具", max: 3 }];
  const rs = () => { const o = []; for (const s of skills) if (Math.random() < 0.35) o.push([s.n, 1 + rnd(2)]); return o; };
  const sl = (n) => Array.from({ length: rnd(n + 1) }, () => 1 + rnd(3)).sort((a, b) => b - a);
  return {
    rules, skills, sets: {},
    weapons: Array.from({ length: 3 }, (_, i) => ({ id: "w" + i, t: "大剣", n: "w" + i, sl: sl(2), sk: rs() })),
    armor: ["頭", "胴"].flatMap((p) => Array.from({ length: 3 }, (_, i) => ({ id: p + i, p, n: p + i, d: rnd(5), sl: sl(2), sk: rs() }))),
    decos: [
      { id: "dA1", n: "A1", lv: 1, type: "武器", sk: [["A", 1]] }, { id: "dA3", n: "A3", lv: 3, type: "武器", sk: [["A", 2]] },
      { id: "dAB", n: "AB", lv: 3, type: "武器", sk: [["A", 1], ["B", 1]] }, { id: "dB2", n: "B2", lv: 2, type: "武器", sk: [["B", 1]] },
      { id: "dC1", n: "C1", lv: 1, type: "防具", sk: [["C", 1]] }, { id: "dD3", n: "D3", lv: 3, type: "防具", sk: [["D", 1]] },
    ],
    charms: [{ id: "c0", n: "c0", sk: rs(), sl: [] }],
  };
}
function brute(data, target) {
  // 全ての装備の組み合わせ × 全ての装飾品の入れ方 で、条件を満たし余りスロット(Lv合計)が最大のものを探す
  const T = Object.entries(target);
  let best = -1, bestUnmet = Infinity;
  const charmOpts = data.charms.concat([{ id: null, sk: [], sl: [] }]);
  const heads = data.armor.filter((a) => a.p === "頭").concat([{ id: null, sk: [], sl: [] }]);
  const bodies = data.armor.filter((a) => a.p === "胴").concat([{ id: null, sk: [], sl: [] }]);
  for (const w of data.weapons) for (const c of charmOpts) for (const h of heads) for (const b of bodies) {
    const tot = {};
    for (const it of [w, c, h, b]) for (const [n, lv] of it.sk) tot[n] = (tot[n] || 0) + lv;
    const slots = w.sl.map((lv) => ({ type: "武器", lv })).concat([h, b].flatMap((x) => x.sl.map((lv) => ({ type: "防具", lv }))));
    (function go(i, t, used) {
      if (i === slots.length) {
        let unmet = 0;
        for (const [n, lv] of T) unmet += Math.max(0, lv - Math.min(t[n] || 0, data.skills.find((s) => s.n === n).max));
        if (unmet < bestUnmet) { bestUnmet = unmet; best = -1; }
        if (unmet === bestUnmet) {
          const free = slots.reduce((a, s) => a + s.lv, 0) - used;
          if (free > best) best = free;
        }
        return;
      }
      go(i + 1, t, used);
      for (const d of data.decos) if (d.type === slots[i].type && d.lv <= slots[i].lv) {
        const t2 = Object.assign({}, t); for (const [n, lv] of d.sk) t2[n] = (t2[n] || 0) + lv;
        go(i + 1, t2, used + slots[i].lv);
      }
    })(0, tot, 0);
  }
  return { feasible: bestUnmet === 0, unmet: bestUnmet, free: best };
}
let agree = 0;
for (let i = 0; i < 200; i++) {
  const d = randData();
  const target = {};
  for (const s of d.skills) if (Math.random() < 0.5) target[s.n] = 1 + rnd(s.max);
  if (!Object.keys(target).length) target.A = 2;
  const exp = brute(d, target);
  const r = S.solve(d, { skills: target, weaponType: "大剣" });
  const got = r.results[0];
  const gotUnmet = got ? got.unmet.reduce((a, u) => a + Math.min(u.short, u.need - Math.min(u.have, u.need)), 0) : Infinity;
  const gotFree = got ? got.freeSlots.reduce((a, s) => a + s.lv, 0) : -1;
  const same = exp.feasible === r.ok && (exp.feasible ? gotFree === exp.free : gotUnmet === exp.unmet);
  if (same) agree++;
  else console.log("  不一致", JSON.stringify(target), "総当たり", exp, "探索", { ok: r.ok, unmet: gotUnmet, free: gotFree });
}
ok(agree === 200, `200件中 ${agree} 件一致`);

// 防御の高い順: 1位の防御が、総当たりで条件を満たす構成の最大防御と一致するか
function bruteDef(data, target) {
  let best = -1;
  const heads = data.armor.filter((a) => a.p === "頭").concat([{ id: null, sk: [], sl: [], d: 0 }]);
  const bodies = data.armor.filter((a) => a.p === "胴").concat([{ id: null, sk: [], sl: [], d: 0 }]);
  for (const w of data.weapons) for (const c of data.charms.concat([{ id: null, sk: [], sl: [] }])) for (const h of heads) for (const b of bodies) {
    const def = (h.d || 0) + (b.d || 0);
    if (def <= best) continue;
    const sub = Object.assign({}, data, { weapons: [w], charms: c.id ? [c] : [], armor: [h, b].filter((x) => x.id) });
    if (brute(sub, target).feasible) best = def;
  }
  return best;
}
let agreeDef = 0;
for (let i = 0; i < 60; i++) {
  const d = randData();
  const target = {};
  for (const s of d.skills) if (Math.random() < 0.4) target[s.n] = 1 + rnd(2);
  if (!Object.keys(target).length) target.A = 1;
  const exp = bruteDef(d, target);
  const r = S.solve(d, { skills: target, weaponType: "大剣", sort: "defense", limit: 200 });
  const got = r.ok ? r.results[0].defense : -1;
  if (got === exp) agreeDef++; else console.log("  防御不一致", JSON.stringify(target), "総当たり", exp, "探索", got);
}
ok(agreeDef === 60, `防御順 60件中 ${agreeDef} 件一致`);

// ---------------------------------------------------------------- 3. 実データ
section("ワイルズ実データ");
let D = null;
try { require(path.join(__dirname, "..", "data", "wilds.js")); D = global.MHDATA.series.wilds; } catch (e) { console.log("  （data/wilds.js が無いので省略）"); }
if (D) {
  const decoById = Object.fromEntries(D.decos.map((d) => [d.id, d]));
  const cases = [
    { skills: { 弱点特効: 5, 見切り: 4 }, weaponType: "太刀" },
    { skills: { 弱点特効: 5, 挑戦者: 5, 攻撃: 3 }, weaponType: "大剣" },
    { skills: { 黒蝕竜の力: 4, 弱点特効: 5 }, weaponType: "片手剣" },
    { skills: { 体術: 5, 回避性能: 5, 回避距離UP: 3 }, weaponType: "双剣" },
    { skills: { 弱点特効: 5, 見切り: 5, 超会心: 5, 攻撃: 5, 挑戦者: 5 }, weaponType: "太刀" },
  ];
  for (const c of cases) {
    const r = S.solve(D, c);
    console.log(`  ${JSON.stringify(c.skills)} ${c.weaponType}: ${r.ok ? "候補" + r.results.length + "件" : "条件を満たす候補なし→近い候補" + r.results.length + "件"}（${r.stats.ms}ms）`);
    ok(r.stats.ms < 5000, "5秒以内");
    for (const x of r.results) {
      // 別計算: 装備のスキル＋配置された装飾品を合計し直す
      const tot = {};
      for (const it of Object.values(x.items)) for (const [n, lv] of it.sk || []) tot[n] = (tot[n] || 0) + lv;
      for (const s of x.slots) if (s.deco) {
        ok(s.deco.type === s.type && s.deco.lv <= s.lv, `装飾品 ${s.deco.n} が ${s.type}${s.lv} に入っている`);
        for (const [n, lv] of decoById[s.deco.id].sk) tot[n] = (tot[n] || 0) + lv;
      }
      for (const [n, lv] of Object.entries(c.skills)) {
        const have = Math.min(tot[n] || 0, (D.skills.find((s) => s.n === n) || {}).max || 99);
        if (r.ok) ok(have >= lv, `${n} Lv${lv} を満たす（実際 ${have}）`);
      }
      ok(x.items.weapon.t === c.weaponType, "武器種が指定どおり");
    }
  }
}

// ---------------------------------------------------------------- 巨戟アーティア（所持登録なし・スキルは自動/指定）
section("巨戟アーティア（特殊武器を自動で候補に入れる）");
{
  const r0 = S.solve(base, { skills: { 竜の力: 3 }, weaponType: "大剣" });
  ok(!r0.ok, "アーティアなしでは 竜の力3 は組めない");
  const r1 = S.solve(base, { skills: { 竜の力: 3 }, weaponType: "大剣", artia: {} });
  ok(r1.ok && r1.results.every((x) => x.items.weapon.id === "art:竜の力"), "武器が自動なら アーティア（竜の力）を自動で選ぶ");
  ok(r1.ok && r1.results[0].items.weapon.t === "大剣", "アーティアの武器種は検索の武器種");
  const r2 = S.solve(base, { skills: { 竜の力: 3 }, weaponType: "大剣", fixed: { weapon: "art:" }, artia: { シリーズ: "竜の力" } });
  ok(r2.ok && r2.results[0].items.weapon.id === "art:竜の力", "アーティアを固定し シリーズスキルを指定");
  const r3 = S.solve(base, { skills: { 攻撃: 1 }, weaponType: "大剣", fixed: { weapon: "art:" }, artia: {}, noNear: true });
  ok(r3.ok && r3.results.every((x) => x.items.weapon.id.startsWith("art:")), "アーティア固定なら武器は常にアーティア");
  const r4 = S.solve(base, { skills: { 竜の力: 3 }, weaponType: "大剣", artia: {}, exclude: ["art:"], noNear: true });
  ok(!r4.ok, "アーティアを除外すると使わない");
  const r5 = S.solve(base, { skills: { 攻撃: 1 }, weaponType: "大剣", artia: {}, limit: 50, noNear: true });
  ok(r5.ok && r5.results.some((x) => x.items.weapon.id === "art:") && r5.results.some((x) => x.items.weapon.id === "w3"), "欲しいスキルにシリーズが無くても、同性能の通常武器と並んでアーティアが出る");
  ok(r5.ok && r5.results.findIndex((x) => x.items.weapon.id === "art:") < r5.results.findIndex((x) => x.items.weapon.id === "w3"), "同じ性能ならアーティアの構成が先に出る");
  const a = S.artiaFromId(base, "art:竜の力");
  ok(a && a.sk.length === 1 && a.sk[0][0] === "竜の力" && a.sl.length === 3, "ID からアーティアを作り直せる");
  ok(S.artiaFromId(base, "w1") === null, "ほかの ID はアーティアにならない");
}

// ---------------------------------------------------------------- 限界突破後の防具（「防具名＋」。前で足りるなら前を出す）
section("限界突破（＋の防具）");
{
  const lbData = Object.assign({}, base, { armor: base.armor.concat([{ id: "b2+", p: "胴", n: "胴B+", d: 9, sl: [3, 3], sk: [], lb: true, base: "b2" }]) });
  const hasLb = (x) => Object.values(x.items).some((it) => it && it.lb);
  const r1 = S.solve(base, { skills: { 弱点特効: 4 }, weaponType: "大剣", noNear: true });
  ok(!r1.ok, "限界突破なしでは 弱点特効4 は組めない");
  const r2 = S.solve(lbData, { skills: { 弱点特効: 4 }, weaponType: "大剣", noNear: true });
  ok(r2.ok && r2.results.every((x) => x.items["胴"] && x.items["胴"].id === "b2+"), "限界突破が必要なときは 胴B+ を使う");
  const r3 = S.solve(lbData, { skills: { 攻撃: 4 }, weaponType: "大剣", limit: 50, noNear: true });
  ok(r3.ok && !r3.results.some(hasLb), "防具スロットが要らないときは＋を出さない");
  const r4 = S.solve(lbData, { skills: { 体術: 3 }, weaponType: "大剣", limit: 50, noNear: true });
  ok(r4.ok && !r4.results.some(hasLb), "限界突破前で足りるなら＋の構成は出さない（体術3）");
  const r5 = S.solve(lbData, { skills: { 弱点特効: 3 }, weaponType: "大剣", limit: 50, noNear: true });
  const firstLb = r5.results.findIndex(hasLb);
  ok(r5.ok && r5.results.some(hasLb) && firstLb > 0 && r5.results.slice(firstLb).every(hasLb), "前だけの構成が先、＋が必要な構成は後に並ぶ");
  const r6 = S.solve(lbData, { skills: { 弱点特効: 4 }, weaponType: "大剣", exclude: ["b2"], noNear: true });
  ok(!r6.ok, "限界突破前の防具を除外すると＋の方も使わない");
}

// ---------------------------------------------------------------- 線形計画（LP）での枝刈り（2026-12-06 追加）
section("LP での枝刈り（使っても使わなくても答えが同じか）");
{
  // lpMin 単体: min x+y, x+2y ≧ 4, 3x+y ≧ 6 → x=1.6, y=1.2, 2.8
  const v = S._lpMin(2, [{ a: Float64Array.from([1, 2]), s: 1, b: 4 }, { a: Float64Array.from([3, 1]), s: 1, b: 6 }], Float64Array.from([1, 1]));
  ok(Math.abs(v - 2.8) < 1e-6, "LP の最小値 2.8 を出す（実際 " + v + "）");
  const inf = S._lpMin(1, [{ a: Float64Array.from([1]), s: -1, b: 1 }, { a: Float64Array.from([1]), s: 1, b: 2 }], Float64Array.from([0]));
  ok(inf === Infinity, "実行不可能（x≦1 かつ x≧2）を見分ける");
  const sig = (r) => r.results.map((x) => Object.values(x.items).map((it) => it.id).join("|") + "/" + x.freeSlots.length).join(",");
  let same = 0, n = 0;
  for (let i = 0; i < 150; i++) {
    const d = randData();
    d.armor.push({ id: "全身" + i, p: "全身", n: "全身", d: rnd(12), sl: [], sk: [["C", rnd(3)], ["A", rnd(2)]] });
    const target = {};
    for (const s of d.skills) if (Math.random() < 0.5) target[s.n] = 1 + rnd(s.max);
    if (!Object.keys(target).length) target.C = 2;
    const q = { skills: target, weaponType: "大剣", limit: 50, sort: ["slots", "defense"][i % 2] };
    if (i % 3 === 0) q.freeSlots = [{ type: "防具", lv: 1 + rnd(2), n: 1 }];
    if (i % 4 === 0) q.minDef = rnd(8);
    const a = S.solve(d, Object.assign({ lp: false }, q)), b = S.solve(d, Object.assign({ lpDepth: 99 }, q));
    n++;
    const unA = a.results[0] ? a.results[0].unmetPoints : -1, unB = b.results[0] ? b.results[0].unmetPoints : -1;
    if (a.ok === b.ok && (a.ok ? sig(a) === sig(b) : unA === unB)) same++;
    else console.log("  LP 不一致", JSON.stringify(q), a.ok, b.ok, unA, unB);
  }
  ok(same === n, `全身防具・空けるスロット・防御下限つき ${n}件中 ${same} 件一致`);
  if (D) {
    for (const c of [{ skills: { 弱点特効: 5, 挑戦者: 5, 攻撃: 3 }, weaponType: "大剣", artia: {} }, { skills: { 体術: 5, 回避性能: 5, 回避距離UP: 3 }, weaponType: "双剣", sort: "defense" }, { skills: { 攻撃: 5, 見切り: 3 }, weaponType: "弓", freeSlots: [{ type: "防具", lv: 3, n: 2 }], minDef: 300 }]) {
      const a = S.solve(D, Object.assign({ lp: false, limit: 50, timeLimitMs: 30000 }, c)), b = S.solve(D, Object.assign({ limit: 50 }, c));
      ok(a.ok === b.ok && sig(a) === sig(b), `実データ ${JSON.stringify(c.skills)}: LP あり/なしで同じ50件（${a.stats.ms}ms → ${b.stats.ms}ms）`);
    }
    // 組めない条件: いちばん近い候補の「足りない量」が LP なしで時間をかけた場合と同じ
    const c = { skills: { 弱点特効: 5, 見切り: 5, 超会心: 5, 攻撃: 5, 挑戦者: 5 }, weaponType: "太刀", artia: {} };
    const a = S.solve(D, Object.assign({ lp: false, timeLimitMs: 60000 }, c)), b = S.solve(D, c);
    ok(!b.ok && a.results[0].unmetPoints === b.results[0].unmetPoints, `組めない条件の近い候補: 足りない量 ${b.results[0].unmetPoints}（LP なし ${a.results[0].unmetPoints}）・${b.stats.ms}ms`);
    ok(b.stats.ms < 1000, "組めない条件でも1秒以内に答える");
    // 「追加できるスキル」の判定（同じデータで何度も呼ぶ）: 事前整理を使い回して速い
    const t = Date.now();
    for (const s of D.skills.slice(0, 50)) S.feasible(D, { skills: Object.assign({}, c.skills, { [s.n]: 1 }), weaponType: "太刀", artia: {} }, 500);
    const ms = Date.now() - t;
    ok(ms < 1500, `追加できるスキルの判定 50回で ${ms}ms`);
  }
}

console.log(`\n結果: 成功 ${pass} / 失敗 ${fail}`);
process.exit(fail ? 1 : 0);
