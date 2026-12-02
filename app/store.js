/* ブラウザに保存するデータ（お気に入り・チェック・メモ・装備構成・所持品）
 * Excel から作るデータ（data/*.js）とは別に、localStorage に保存する。再取り込みしても消えない。
 * 装備構成・所持品は「シリーズID＋装備ID」だけを持つので、元データを直せば表示・計算も変わる。
 */
(function () {
  "use strict";
  const KEY = "mh-hunting-notebook.v1";
  const blank = () => ({
    version: 1,
    series: "",
    fav: {},          // { モンスター名: true }
    hunted: {},       // { モンスター名: true }   図鑑のチェック
    monsterNote: {},  // { モンスター名: "メモ" }
    memos: [],        // [{ id, title, body, series, updated }]
    builds: [],       // [{ id, series, name, items:{weapon:id, charm:id, 頭:id…}, decos:[{owner,type,lv,deco}], target, note, updated }]
    owned: {},        // { シリーズID: { charms:[…], weapons:[…] } }
    simLast: {},      // { シリーズID: 前回の検索条件 }
    ui: {},           // 前回開いていた画面・絞り込み・スクロール位置（{ hash, scroll:{}, zukan:{…}, … }）
  });
  let state = blank();
  let storageOK = true;

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) state = Object.assign(blank(), JSON.parse(raw));
    } catch (e) {
      storageOK = false;
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { storageOK = false; App.toast("ブラウザに保存できませんでした。バックアップを書き出してください"); }
  }
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const today = () => new Date().toISOString().slice(0, 10) + " " + new Date().toTimeString().slice(0, 5);

  function owned(series) {
    if (!state.owned[series]) state.owned[series] = { charms: [], weapons: [] };
    return state.owned[series];
  }

  // ---------- バックアップ ----------
  function exportFile() {
    const data = JSON.stringify(Object.assign({ app: "狩猟手帳", exported: today() }, state), null, 1);
    const blob = new Blob([data], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "狩猟手帳_バックアップ_" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function importObject(obj, mode) {
    if (!obj || obj.version !== 1) throw new Error("狩猟手帳のバックアップではないようです");
    if (mode === "replace") { state = Object.assign(blank(), obj); delete state.app; delete state.exported; }
    else {
      // 追加: 同じIDは読み込んだ方で上書き
      for (const k of ["fav", "hunted", "monsterNote", "simLast"]) Object.assign(state[k], obj[k] || {});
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
    get ok() { return storageOK; },
  };
})();
