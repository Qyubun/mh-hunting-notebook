/* 端末のあいだで共有する（GitHub の非公開 Gist に置いて、各端末がまとめ合う）
 *
 * 使うもの: 自分の GitHub アカウントの「アクセストークン」（Gist の読み書きだけを許可したもの）。
 *   トークンはこの端末のブラウザにだけ保存し、バックアップの書き出しにも入れない。
 * 同期のタイミング: 開いたとき・画面に戻ったとき・何か変えてから数秒後・「今すぐ同期」。
 * まとめ方: 項目ごとに新しく変えた方を残す（Store.merge）。
 */
(function () {
  "use strict";
  const KEY = "mh-hunting-notebook.sync";
  const FILE = "hunting-notebook.json";
  const DESC = "狩猟手帳の共有データ（自動で更新されます）";
  const API = "https://api.github.com";
  let cfg = {};
  try { cfg = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { cfg = {}; }
  const saveCfg = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* 保存できない端末 */ } };
  let busy = null, again = false, timer = 0;
  const status = { last: cfg.last || "", error: "" };

  async function gh(path, opts) {
    const r = await fetch(API + path, Object.assign({}, opts, {
      headers: Object.assign({ Accept: "application/vnd.github+json", Authorization: "Bearer " + cfg.token, "X-GitHub-Api-Version": "2022-11-28" }, (opts && opts.headers) || {}),
    }));
    if (r.status === 401) throw new Error("トークンが使えません（期限切れ・入力ミス・権限不足）");
    if (r.status === 403 || r.status === 404) throw new Error(`GitHub に断られました（${r.status}）。トークンに Gist の読み書きの許可があるか確かめてください`);
    if (!r.ok) throw new Error("GitHub との通信に失敗しました（" + r.status + "）");
    return r.status === 204 ? null : r.json();
  }
  async function readGist() {
    const g = await gh("/gists/" + cfg.gistId);
    const f = g.files && g.files[FILE];
    if (!f) return null;
    let text = f.content;
    if (f.truncated) text = await (await fetch(f.raw_url)).text();
    try { return JSON.parse(text); } catch (e) { return null; }
  }
  const body = () => JSON.stringify(Object.assign({ app: "狩猟手帳", sent: new Date().toISOString() }, Store.shared()));

  // 既にある共有データ（Gist）を探す。無ければ作る
  async function findOrCreate() {
    for (let page = 1; page <= 5; page++) {
      const list = await gh(`/gists?per_page=100&page=${page}`);
      const hit = list.find((g) => g.files && g.files[FILE]);
      if (hit) return hit.id;
      if (list.length < 100) break;
    }
    const g = await gh("/gists", { method: "POST", body: JSON.stringify({ description: DESC, public: false, files: { [FILE]: { content: body() } } }) });
    return g.id;
  }

  async function run() {
    const remote = await readGist();
    let changed = false;
    if (remote) changed = Store.merge(remote);
    const mine = Store.shared();
    // 相手と中身が違えば送る（時刻の記録も含めて比べる）
    const strip = (o) => { if (!o) return ""; const c = Object.assign({}, o); delete c.app; delete c.sent; return JSON.stringify(c); };
    if (!remote || strip(remote) !== JSON.stringify(mine)) {
      await gh("/gists/" + cfg.gistId, { method: "PATCH", body: JSON.stringify({ files: { [FILE]: { content: body() } } }) });
    }
    status.last = Store.today();
    status.error = "";
    cfg.last = status.last; saveCfg();
    if (changed) {
      // 開いている入力画面があるときは、閉じたあとに描き直す
      if (document.querySelector(".sheet-back")) App.pendingRender = true;
      else App.render();
      App.toast("ほかの端末の変更を取り込みました");
    }
  }

  async function syncNow(quiet) {
    if (!enabled()) return;
    if (busy) { again = true; return busy; }
    busy = run().catch((e) => { status.error = e.message; if (!quiet) App.toast("共有できませんでした: " + e.message); })
      .finally(() => { busy = null; if (again) { again = false; syncNow(true); } });
    return busy;
  }
  const enabled = () => !!(cfg.token && cfg.gistId && navigator.onLine !== false);

  // つなぐ（トークンを入れて）・切る
  async function connect(token) {
    cfg = { token: token.trim() };
    try {
      cfg.gistId = await findOrCreate();
      saveCfg();
      await syncNow();
      return true;
    } catch (e) {
      cfg = {}; saveCfg();
      throw e;
    }
  }
  function disconnect() { cfg = {}; saveCfg(); status.last = ""; status.error = ""; }

  // 自動で同期
  Store.onSave(() => { clearTimeout(timer); timer = setTimeout(() => syncNow(true), 4000); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncNow(true); });
  window.addEventListener("online", () => syncNow(true));
  setTimeout(() => syncNow(true), 800);

  App.sync = {
    get on() { return !!(cfg.token && cfg.gistId); },
    get status() { return status; },
    get gistUrl() { return cfg.gistId ? "https://gist.github.com/" + cfg.gistId : ""; },
    connect, disconnect, now: () => syncNow(false),
  };
})();
