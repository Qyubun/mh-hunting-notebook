/* ブラウザに保存するデータ（お気に入り・チェック・メモ・装備構成・所持品）
 * Excel から作るデータ（data/*.js）とは別に、localStorage に保存する。再取り込みしても消えない。
 * 装備構成・所持品は「シリーズID＋装備ID」だけを持つので、元データを直せば表示・計算も変わる。
 *
 * 端末のあいだの共有（app/sync.js）のために、保存のたびに「どの項目がいつ変わったか・消えたか」を記録する。
 *   _stamp:   { 項目のパス: 変えた時刻(ms) }     例 "memos:m1abc" "fav:リオレウス" "owned:wilds:charms:o:xyz"
 *   _deleted: { 項目のパス: 消した時刻(ms) }
 * 2台で別々に変えても、項目ごとに新しい方を残してまとめられる（Store.merge）。
 * ui（開いていた画面など）と series（装備メモのシリーズ）は端末ごとのもので、共有しない。
 */
(function () {
  "use strict";
  const KEY = "mh-hunting-notebook.v1";
  const LOCAL_ONLY = ["ui", "series"];
  const KEEP_DELETED_MS = 180 * 86400000; // 消した記録は半年で捨てる
  const blank = () => ({
    version: 1,
    series: "",
    fav: {},          // { モンスター名: true }
    hunted: {},       // { モンスター名: true }   図鑑のチェック
    monsterNote: {},  // { モンスター名: "メモ" }
    memos: [],        // [{ id, title, body, series: 作品名, tab, updated }]
    memoTabs: {},     // { 作品名（共通は ""）: [タブ名…] }
    builds: [],       // [{ id, series, name, items:{weapon:id, charm:id, 頭:id…}, decos:[{owner,type,lv,deco}], target, note, updated }]
    owned: {},        // { シリーズID: { charms:[…], weapons:[…] } }
    simLast: {},      // { シリーズID: 前回の検索条件 }
    simSets: {},      // { id: { series, name, skills:[{n,lv}], updated } }  シミュのマイセット
    ui: {},           // 前回開いていた画面・絞り込み・スクロール位置（{ hash, scroll:{}, zukan:{…}, … }）  端末ごと
    updatedAt: 0,     // 最後に何か変えた時刻(ms)
    _stamp: {},
    _deleted: {},
  });
  let state = blank();
  let storageOK = true;
  let snap = {};          // 前回保存したときの 項目のパス → 中身(JSON)
  const listeners = [];   // 保存のたびに呼ぶ（共有の自動送信用）

  // ---------- 項目に分ける ----------
  function items(s) {
    const out = {};
    const put = (p, v) => { out[p] = v; };
    for (const k of ["fav", "hunted", "monsterNote", "simLast", "memoTabs", "simSets"]) for (const [n, v] of Object.entries(s[k] || {})) put(k + ":" + n, v);
    for (const k of ["memos", "builds"]) for (const x of s[k] || []) put(k + ":" + x.id, x);
    for (const [ser, o] of Object.entries(s.owned || {})) for (const k of ["charms", "weapons"]) for (const x of (o && o[k]) || []) put(`owned:${ser}:${k}:${x.id}`, x);
    return out;
  }
  const fp = (v) => JSON.stringify(v);
  function fingerprints(s) { const o = {}; for (const [p, v] of Object.entries(items(s))) o[p] = fp(v); return o; }

  // 項目の一覧から state の中身を作り直す（並びは order の順。無いものは後ろへ）
  function rebuild(target, map, order) {
    for (const k of ["fav", "hunted", "monsterNote", "simLast", "memoTabs", "simSets"]) target[k] = {};
    const lists = { memos: [], builds: [] };
    const owned = {};
    const keys = [...new Set([...order.filter((p) => p in map), ...Object.keys(map)])];
    for (const p of keys) {
      const v = map[p];
      const parts = p.split(":");
      const k = parts[0];
      if (k === "memos" || k === "builds") lists[k].push(v);
      else if (k === "owned") {
        const ser = parts[1], kind = parts[2];
        owned[ser] = owned[ser] || { charms: [], weapons: [] };
        owned[ser][kind].push(v);
      } else target[k][parts.slice(1).join(":")] = v;
    }
    target.memos = lists.memos;
    target.builds = lists.builds;
    // 中身が空になったシリーズも枠は残す
    for (const ser of Object.keys(target.owned || {})) owned[ser] = owned[ser] || { charms: [], weapons: [] };
    target.owned = owned;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) state = Object.assign(blank(), JSON.parse(raw));
    } catch (e) {
      storageOK = false;
    }
    snap = fingerprints(state);
  }

  // 変わった項目に時刻を付ける
  function stampChanges() {
    const now = Date.now();
    const cur = fingerprints(state);
    let changed = false;
    for (const [p, f] of Object.entries(cur)) {
      if (snap[p] !== f) { state._stamp[p] = now; delete state._deleted[p]; changed = true; }
    }
    for (const p of Object.keys(snap)) {
      if (!(p in cur)) { state._deleted[p] = now; delete state._stamp[p]; changed = true; }
    }
    for (const [p, t] of Object.entries(state._deleted)) if (now - t > KEEP_DELETED_MS) delete state._deleted[p];
    if (changed) state.updatedAt = now;
    snap = cur;
    return changed;
  }
  function write() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { storageOK = false; App.toast("ブラウザに保存できませんでした。バックアップを書き出してください"); }
  }
  function save() {
    const changed = stampChanges();
    write();
    if (changed) listeners.forEach((f) => { try { f(); } catch (e) { /* 共有の失敗で保存を止めない */ } });
  }
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // 端末の時刻（日本なら日本時間）で「2026-12-03 09:15」
  const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };

  function owned(series) {
    if (!state.owned[series]) state.owned[series] = { charms: [], weapons: [] };
    return state.owned[series];
  }

  // ---------- 共有用: 送る中身と、受け取った中身とのまとめ ----------
  function shared() {
    const o = JSON.parse(JSON.stringify(state));
    for (const k of LOCAL_ONLY) delete o[k];
    return o;
  }
  /* 相手（別の端末）の中身とまとめる。項目ごとに、新しく変えた（または消した）方を残す。
   * state のオブジェクトはそのまま使い続ける（画面が持っている参照を壊さない）。戻り値: 手元が変わったか */
  function merge(remote) {
    if (!remote || remote.version !== 1) return false;
    stampChanges(); // まだ記録していない変更があれば先に記録
    const L = items(state), R = items(remote);
    const ls = state._stamp, rs = remote._stamp || {}, ld = state._deleted, rd = remote._deleted || {};
    const out = {}, stamp = {}, del = {};
    const paths = new Set([...Object.keys(L), ...Object.keys(R), ...Object.keys(ld), ...Object.keys(rd)]);
    for (const p of paths) {
      // それぞれの側の「最後に触った時刻」。中身があれば stamp、消していれば deleted
      const lt = p in L ? ls[p] || 0 : ld[p] || 0;
      const rt = p in R ? rs[p] || 0 : rd[p] || 0;
      const useRemote = rt > lt || (rt === lt && !(p in L) && p in R);
      const has = useRemote ? p in R : p in L;
      const t = Math.max(lt, rt);
      if (has) { out[p] = useRemote ? R[p] : L[p]; if (t) stamp[p] = t; }
      else if (t) del[p] = t;
    }
    const before = fp(items(state));
    rebuild(state, out, Object.keys(L));
    state._stamp = stamp;
    state._deleted = del;
    state.updatedAt = Math.max(state.updatedAt || 0, remote.updatedAt || 0);
    snap = fingerprints(state);
    write();
    return fp(items(state)) !== before;
  }

  // ---------- バックアップ ----------
  function exportFile() {
    const data = JSON.stringify(Object.assign({ app: "狩猟手帳", exported: today() }, state), null, 1);
    const blob = new Blob([data], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "狩猟手帳_バックアップ_" + today().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function importObject(obj, mode) {
    if (!obj || obj.version !== 1) throw new Error("狩猟手帳のバックアップではないようです");
    if (mode === "replace") {
      const keep = { _stamp: state._stamp, _deleted: state._deleted };
      const fresh = Object.assign(blank(), obj, keep);
      delete fresh.app; delete fresh.exported;
      for (const k of Object.keys(state)) delete state[k];
      Object.assign(state, fresh); // 置き換えた分は save() で「今変えた」として記録され、共有先にも伝わる
    } else {
      // 追加: 同じIDは読み込んだ方で上書き
      for (const k of ["fav", "hunted", "monsterNote", "simLast", "memoTabs", "simSets"]) Object.assign(state[k], obj[k] || {});
      for (const k of ["memos", "builds"]) {
        const m = new Map(state[k].map((x) => [x.id, x]));
        for (const x of obj[k] || []) m.set(x.id, x);
        state[k] = [...m.values()];
      }
      for (const [s, o] of Object.entries(obj.owned || {})) {
        const cur = owned(s);
        for (const k of ["charms", "weapons"]) {
          const m = new Map(cur[k].map((x) => [x.id, x]));
          for (const x of o[k] || []) m.set(x.id, x);
          cur[k] = [...m.values()];
        }
      }
    }
    save();
  }

  load();
  window.Store = {
    get state() { return state; }, save, uid, today, owned, exportFile, importObject,
    shared, merge, onSave: (f) => listeners.push(f),
    get ok() { return storageOK; },
  };
})();
