/* Nota operativa PWA: Al ejecutarse en el navegador/PWA y no como un foreground service nativo
 * como Spotify, el sistema del teléfono puede suspender procesos tras pausas prolongadas o ahorro
 * de batería; conviene mantener la sesión activa y evitar restricciones agresivas de batería. */
const SHELL_CACHE = "dainer-music-shell-v7";
const AUDIO_CACHE = "dainer-music-audio-v1";
const COVER_CACHE = "dainer-music-covers-v3";

// Archivos imprescindibles para abrir la app sin red. Si alguno falla, el SW NO se instala
// (así nunca queda activo un SW con la caché incompleta).
const CORE_ASSETS = [
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json"
];

// Archivos útiles pero no críticos.
const OPTIONAL_ASSETS = [
  "./canciones.json",
  "./portadas.json",
  "./icon-192.png",
  "./icon-512.png"
];

const CATALOG_TIMEOUT_MS = 4000;

function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      for (const url of CORE_ASSETS) {
        const resp = await fetch(url, { cache: "no-store" });
        if (!resp || !resp.ok) throw new Error("No se pudo precargar " + url);
        await cache.put(url, resp);
      }
      for (const url of OPTIONAL_ASSETS) {
        try {
          const resp = await fetch(url, { cache: "no-store" });
          if (resp && resp.ok) await cache.put(url, resp);
        } catch (err) {}
      }
      await self.skipWaiting();
    })()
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

async function refreshShellFile(cache, key, request) {
  try {
    const resp = await fetch(request || key, { cache: "no-store" });
    if (resp && resp.ok) await cache.put(key, resp);
  } catch (err) {}
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Abrir la app: SIEMPRE desde la caché (instantáneo, con o sin red, incluso con red "colgada").
  // En segundo plano se actualiza para la próxima vez.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match("./index.html");
        if (cached) {
          event.waitUntil(refreshShellFile(cache, "./index.html"));
          return cached;
        }
        try {
          return await fetch(request);
        } catch (err) {
          return Response.error();
        }
      })()
    );
    return;
  }

  // Catálogo y portadas: red con tiempo límite; si falla o tarda, se usa lo guardado.
  if (isCatalogOrPortadasRequest(url)) {
    event.respondWith(
      fetchWithTimeout(request, CATALOG_TIMEOUT_MS)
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

  // Archivos propios de la app (JS, CSS, HTML, iconos, manifest): caché primero, actualiza al fondo.
  if (url.origin === self.location.origin && !isAudioRequest(request, url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request, { ignoreSearch: true });
        const update = fetch(request)
          .then((resp) => {
            if (resp && resp.ok) cache.put(request, resp.clone());
            return resp;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(update);
          return cached;
        }
        return (await update) || Response.error();
      })()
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

  event.respondWith(
    fetch(request).catch(() => caches.match(request))
  );
});
