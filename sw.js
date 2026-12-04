/* Nota operativa PWA: Al ejecutarse en el navegador/PWA y no como un foreground service nativo
 * como Spotify, el sistema del teléfono puede suspender procesos tras pausas prolongadas o ahorro
 * de batería; conviene mantener la sesión activa y evitar restricciones agresivas de batería. */
const SHELL_CACHE = "dainer-music-shell-v6";
const AUDIO_CACHE = "dainer-music-audio-v1";
const COVER_CACHE = "dainer-music-covers-v3";

const PRECACHE_ASSETS = [
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json",
  "./canciones.json",
  "./portadas.json",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      for (const url of PRECACHE_ASSETS) {
        try {
          const resp = await fetch(url, { cache: "no-store" });
          if (resp && resp.ok) {
            await cache.put(url, resp.clone());
          }
        } catch (err) {}
      }
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", (event) => {
  const validCaches = [SHELL_CACHE, AUDIO_CACHE, COVER_CACHE];
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (!validCaches.includes(key)) {
            return caches.delete(key);
          }
          return null;
        })
      )
    ).then(() => self.clients.claim())
  );
});

function isCatalogOrPortadasRequest(url) {
  return url.pathname.endsWith("/canciones.json") ||
    url.pathname.endsWith("/portadas.json") ||
    url.pathname.endsWith("canciones.json") ||
    url.pathname.endsWith("portadas.json");
}

function isAudioRequest(request, url) {
  const dest = request.destination;
  return dest === "audio" || /\.(mp3|m4a|aac|ogg|wav|flac|opus)(\?.*)?$/i.test(url.pathname);
}

function isImageRequest(request, url) {
  const dest = request.destination;
  return dest === "image" || /\.(png|jpe?g|webp|gif|avif|svg)(\?.*)?$/i.test(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put("./index.html", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (await cache.match("./index.html")) || (await cache.match("./")) || Response.error();
        })
    );
    return;
  }

  if (isCatalogOrPortadasRequest(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(url.pathname, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          const cached = await cache.match(url.pathname) || await cache.match(request, { ignoreSearch: true });
          if (cached) return cached;
          const fallbackBody = url.pathname.endsWith("canciones.json") ? "[]" : "{}";
          return new Response(fallbackBody, { status: 200, headers: { "Content-Type": "application/json" } });
        })
    );
    return;
  }

  if (request.headers.has("range")) {
    event.respondWith(
      (async () => {
        const audioCache = await caches.open(AUDIO_CACHE);
        const fullCached = await audioCache.match(request.url);
        if (fullCached) {
          const arrayBuffer = await fullCached.arrayBuffer();
          const totalSize = arrayBuffer.byteLength;
          const match = /bytes=(\d+)-(\d*)/.exec(request.headers.get("range"));
          const start = match ? parseInt(match[1], 10) : 0;
          const end = match && match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
          const chunk = arrayBuffer.slice(start, end + 1);
          const contentType = fullCached.headers.get("Content-Type") || "audio/mpeg";
          return new Response(chunk, {
            status: 206,
            statusText: "Partial Content",
            headers: {
              "Content-Type": contentType,
              "Content-Range": `bytes ${start}-${end}/${totalSize}`,
              "Content-Length": String(chunk.byteLength),
              "Accept-Ranges": "bytes"
            }
          });
        }
        try {
          return await fetch(request);
        } catch (err) {
          return new Response("", { status: 503, statusText: "Service Unavailable" });
        }
      })()
    );
    return;
  }

  if (isAudioRequest(request, url)) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {
        const cached = await cache.match(request.url);
        if (cached) return cached;
        return fetch(request);
      })
    );
    return;
  }

  if (isImageRequest(request, url)) {
    event.respondWith(
      caches.open(COVER_CACHE).then(async (cache) => {
        const cached = await cache.match(request.url);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && (response.ok || response.type === "opaque")) {
            cache.put(request.url, response.clone());
          }
          return response;
        } catch (err) {
          return Response.error();
        }
      })
    );
    return;
  }

  // JS/CSS/HTML propios: red primero, para que los cambios de código se vean al instante
  if (url.origin === self.location.origin && /\.(js|css|html)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(request, copy));
          }
          return resp;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && url.origin === self.location.origin) {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
