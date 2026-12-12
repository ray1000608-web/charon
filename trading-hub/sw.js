const CACHE = "trading-hub-v4";
const FILES = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];

/* ---- 讀寫 App 內匯入的程式碼（與頁面共用同一個 IndexedDB） ---- */
const openDB = () => new Promise((res, rej) => {
  const r = indexedDB.open("tradehub", 1);
  r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("kv")) r.result.createObjectStore("kv"); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function getOverride() {
  try {
    const db = await openDB();
    const rec = await new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get("__override"); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    db.close(); return rec || null;
  } catch { return null; }
}
async function putOverride(rec) {
  try {
    const db = await openDB();
    await new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"), s = t.objectStore("kv"); rec ? s.put(rec, "__override") : s.delete("__override"); t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
    db.close();
  } catch {}
}
// 新版匯入後第一次開啟若沒有成功啟動（頁面會把 pending 清掉），下次開啟自動還原內建版
async function serveOverride() {
  const rec = await getOverride();
  if (!rec || typeof rec.html !== "string") return null;
  if (rec.pending && rec.tries >= 1) { await putOverride(null); return null; }
  if (rec.pending) { rec.tries = (rec.tries || 0) + 1; await putOverride(rec); }
  return new Response(rec.html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// 網路優先：有網路時拿最新版，離線才用快取。只快取同源、成功、無 query 的請求。
const networkFirst = req => fetch(req, { cache: "no-cache" }).then(r => {
  if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
  return r;
}).catch(() => caches.match(req).then(m => m || (req.mode === "navigate" ? caches.match("./index.html") : null) || Response.error()));

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.search) return;   // 網址加 ?safe=1 會略過匯入版
  if (req.mode === "navigate") { e.respondWith(serveOverride().then(r => r || networkFirst(req))); return; }
  e.respondWith(networkFirst(req));
});
