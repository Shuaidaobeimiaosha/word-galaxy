/* Word Atlas offline cache: app shell network-first, everything else cache-first. */
const VERSION = "word-galaxy-v4";
const CDN_MEDIA = `${VERSION}-cdn-media`;
const CDN_HOST = "cdn.jsdelivr.net";
const CDN_PATH = /^\/gh\/designfuchen\/word-atlas@main\/public\/atlas\/(?:img|thumb)\/[a-z0-9_-]+\.webp$/i;
const SHELL = `${VERSION}-shell`;
const MEDIA = `${VERSION}-media`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);

  // Cache original Word Atlas artwork from jsDelivr. These cross-origin
  // image requests (usually opaque responses) bypass the same-origin cache.
  if (url.hostname === CDN_HOST && CDN_PATH.test(url.pathname)) {
    const task = (async () => {
      const cache = await caches.open(CDN_MEDIA);
      const hit = await cache.match(req);
      if (hit) return { response: hit, write: Promise.resolve() };
      const response = await fetch(req);
      const write = response.ok || response.type === "opaque"
        ? cache.put(req, response.clone()).then(() => trim(CDN_MEDIA, 1500))
        : Promise.resolve();
      return { response, write };
    })();
    event.respondWith(task.then(({ response }) => response));
    event.waitUntil(task.then(({ write }) => write));
    return;
  }

  if (url.origin !== location.origin) return;
  const isShell = req.mode === "navigate" || url.pathname.endsWith("/index.json");
  if (isShell) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(SHELL).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match(new URL("./", self.registration.scope).href))),
    );
    return;
  }
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            const name = /\/atlas\/(img|thumb|audio)\//.test(url.pathname) ? MEDIA : SHELL;
            caches.open(name).then((c) => c.put(req, copy)).then(() => name === MEDIA && trim(MEDIA, 1500));
          }
          return res;
        }),
    ),
  );
});
