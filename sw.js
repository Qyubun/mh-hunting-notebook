/* オフラインでも開けるようにする（ネットにつながるときは最新を取りに行き、つながらないときは前回の分を使う）
 * ファイルを足したら FILES に足す。キャッシュの名前は変えなくてよい（毎回ネット優先で上書きされる） */
const CACHE = "mh-notebook";
const FILES = [
  "./", "index.html", "manifest.webmanifest", "icons/favicon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "app/style.css?v=10", "app/solver.js", "app/store.js", "app/ui.js", "app/sync.js", "app/zukan.js", "app/info.js", "app/memo.js",
  "app/builds.js", "app/owned.js", "app/sim.js", "app/dict.js", "app/equip.js", "app/news.js", "app/home.js", "app/main.js",
  "data/series-list.js", "data/common.js", "data/news-auto.js", "data/wilds.js",  // 装備データのシリーズを足したら data/<id>.js も足す
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: req.url.includes("/data/") }).then((r) => r || caches.match("index.html")))
  );
});
