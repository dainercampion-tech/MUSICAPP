/**
 * Service Worker — R2 Music PWA
 * - Rutas relativas para compatibilidad con subrutas (ej. GitHub Pages)
 * - Navegación (request.mode === "navigate") siempre responde con ./index.html desde caché si no hay red
 * - Catálogo ("canciones.json") y portadas/respaldos JSON: network-first con fallback a caché
 * - Respeta peticiones HTTP Range (206 Partial Content) y caché de audio/portadas sin conflictos
 */

const SHELL_CACHE = "r2-music-shell-v1";
const AUDIO_CACHE = "r2-music-audio-v1";
const COVERS_CACHE = "r2-music-covers-v1";

const SHELL_ASSETS = [
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json",
  "./canciones.json",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const validCaches = new Set([SHELL_CACHE, AUDIO_CACHE, COVERS_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!validCaches.has(key)) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  // 1. Navegación SPA/PWA: siempre devolver ./index.html desde caché si no hay conexión
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cachedIndex = await cache.match("./index.html");
        return cachedIndex || Response.error();
      })
    );
    return;
  }

  // 2. Peticiones HTTP Range (206 Partial Content para seeking de MP3): no interceptar con cache.match estricto
  if (request.headers.has("range")) {
    event.respondWith(
      (async () => {
        const audioCache = await caches.open(AUDIO_CACHE);
        const fullMatch = await audioCache.match(request.url);
        if (fullMatch) {
          const arrayBuffer = await fullMatch.arrayBuffer();
          const totalSize = arrayBuffer.byteLength;
          const match = /bytes=(\d*)-(\d*)/.exec(request.headers.get("range") || "");
          const start = match && match[1] ? parseInt(match[1], 10) : 0;
          const end = match && match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
          const sliced = arrayBuffer.slice(start, end + 1);
          return new Response(sliced, {
            status: 206,
            statusText: "Partial Content",
            headers: {
              "Content-Type": fullMatch.headers.get("Content-Type") || "audio/mpeg",
              "Content-Range": `bytes ${start}-${end}/${totalSize}`,
              "Content-Length": String(sliced.byteLength),
              "Accept-Ranges": "bytes"
            }
          });
        }
        return fetch(request);
      })()
    );
    return;
  }

  const url = new URL(request.url);
  const isCatalogOrJson =
    url.pathname.endsWith("/canciones.json") ||
    url.pathname.endsWith("canciones.json") ||
    url.pathname.endsWith("/portadas.json") ||
    url.pathname.endsWith("portadas.json");

  // 3. Catálogo y portadas.json: network-first con respaldo en caché
  if (isCatalogOrJson) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const netRes = await fetch(request);
          if (netRes && netRes.ok) {
            await cache.put(request, netRes.clone());
          }
          return netRes;
        } catch {
          const cached = await cache.match(request);
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  // 4. Audio cacheado previamente (para reproducción offline)
  if (url.pathname.match(/\.(mp3|m4a|aac|ogg|wav|flac)$/i)) {
    event.respondWith(
      (async () => {
        const audioCache = await caches.open(AUDIO_CACHE);
        const cached = await audioCache.match(request.url);
        if (cached) return cached;
        return fetch(request);
      })()
    );
    return;
  }

  // 5. Portadas e imágenes: cache-first en COVERS_CACHE con red
  if (request.destination === "image") {
    event.respondWith(
      (async () => {
        const coverCache = await caches.open(COVERS_CACHE);
        const cached = await coverCache.match(request.url);
        if (cached) return cached;
        try {
          const netRes = await fetch(request);
          if (netRes && (netRes.ok || netRes.type === "opaque")) {
            await coverCache.put(request.url, netRes.clone());
          }
          return netRes;
        } catch {
          return cached || Response.error();
        }
      })()
    );
    return;
  }

  // 6. Assets estáticos del shell: stale-while-revalidate / cache-first
  event.respondWith(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      const cached = await cache.match(request);
      if (cached) {
        fetch(request)
          .then((res) => {
            if (res && res.ok) cache.put(request, res.clone());
          })
          .catch(() => {});
        return cached;
      }
      return fetch(request);
    })()
  );
});
