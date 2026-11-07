// sw.js — Permet l'installation et l'ouverture de l'application sans réseau.
// Réseau d'abord pour toujours servir la dernière version, cache en secours.
// Les appels à Groq ne passent pas par ici : ils ne sont jamais mis en cache.

const CACHE = "lingua-v2";

const APP_FILES = [
  "./",
  "manifest.webmanifest",
  "app.css",
  "app.js",
  "chrome-shim.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "../extension/popup.css",
  "../extension/popup.js",
  "../extension/shared.js",
  "../extension/api-key.js",
  "../extension/groq.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(APP_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") return caches.match("./");
        throw new Error("Hors ligne");
      })
  );
});
