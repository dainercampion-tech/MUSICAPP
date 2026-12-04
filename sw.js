/* ==========================================================================
   Service Worker — R2 Sound PWA
   - Precarga de shell e íconos con rutas relativas (compatible con GitHub Pages)
   - Soporte real offline para navegación (request.mode === "navigate")
   - Estrategia network-first con fallback a caché para canciones.json y portadas.json
   - Caché dedicada de audio y portadas respetando peticiones HTTP Range (206)
   ========================================================================== */

const STATIC_CACHE = "r2-sound-static-v1";
const CATALOG_CACHE = "r2-sound-catalog-v1";
const AUDIO_CACHE = "r2-sound-audio-v1";
const COVER_CACHE = "r2-sound-covers-v1";

const PRECACHE_ASSETS = [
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
    caches.open(STATIC_CACHE).then(async (cache) => {
      for (const url of PRECACHE_ASSETS) {
        try {
          await cache.add(url);
        } catch (err) {
          // Si canciones.json o portadas.json aún no existe al instalar, no bloquear la instalación
          console.warn("Precache omitido para:", url, err);
        }
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const validCaches = [STATIC_CACHE, CATALOG_CACHE, AUDIO_CACHE, COVER_CACHE];
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => !validCaches.includes(key))
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

function isCatalogOrCoversRequest(urlObj) {
  const path = urlObj.pathname.toLowerCase();
  return path.endsWith("/canciones.json") || path.endsWith("/portadas.json");
}

function isAudioRequest(request, urlObj) {
  if (request.destination === "audio") return true;
  const path = urlObj.pathname.toLowerCase();
  return /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/.test(path);
}

function isCoverRequest(request, urlObj) {
  if (request.destination === "image") return true;
  const path = urlObj.pathname.toLowerCase();
  return /\.(jpg|jpeg|png|webp|gif|avif)$/.test(path);
}

async function handleRangeRequest(request, cache) {
  // Intentar servir desde caché completa primero si existe
  const fullResponse = await cache.match(request.url);
  if (fullResponse && fullResponse.ok) {
    const arrayBuffer = await fullResponse.arrayBuffer();
    const totalBytes = arrayBuffer.byteLength;
    const rangeHeader = request.headers.get("range");
    const match = rangeHeader && /bytes=(\d+)-(\d*)/.exec(rangeHeader);

    if (match) {
      const start = parseInt(match[1], 10);
      const end = match[2] ? Math.min(parseInt(match[2], 10), totalBytes - 1) : totalBytes - 1;
      if (start <= end && start < totalBytes) {
        const sliced = arrayBuffer.slice(start, end + 1);
        const headers = new Headers(fullResponse.headers);
        headers.set("Content-Range", `bytes ${start}-${end}/${totalBytes}`);
        headers.set("Content-Length", String(sliced.byteLength));
        headers.set("Accept-Ranges", "bytes");
        return new Response(sliced, {
          status: 206,
          statusText: "Partial Content",
          headers
        });
      }
    }
    return fullResponse.clone();
  }

  // Si no está en caché, ir a red directamente para que el servidor/R2 maneje 206 Range nativamente
  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const urlObj = new URL(request.url);

  // 1. Navegación HTML: nunca mostrar error de Chrome sin conexión si ./index.html está en caché
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put("./index.html", copy));
          }
          return res;
        })
        .catch(async () => {
          const cachedIndex = await caches.match("./index.html") || await caches.match("./");
          return cachedIndex || new Response("Modo offline sin caché inicial.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          });
        })
    );
    return;
  }

  // 2. Catálogo y portadas JSON: network-first con fallback a caché
  if (isCatalogOrCoversRequest(urlObj)) {
    event.respondWith(
      caches.open(CATALOG_CACHE).then(async (cache) => {
        try {
          const networkRes = await fetch(request);
          if (networkRes && networkRes.ok) {
            cache.put(request, networkRes.clone());
            return networkRes;
          }
          throw new Error("Respuesta no OK");
        } catch (_) {
          const cached = await cache.match(request) || await caches.match(request);
          if (cached) return cached;
          return new Response("{}", {
            status: 200,
            headers: { "Content-Type": "application/json; charset=utf-8" }
          });
        }
      })
    );
    return;
  }

  // 3. Audio: soportar peticiones Range (206) y servir desde AUDIO_CACHE si está descargado
  if (isAudioRequest(request, urlObj)) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {
        if (request.headers.has("range")) {
          return handleRangeRequest(request, cache);
        }
        const cached = await cache.match(request.url);
        if (cached) return cached;
        return fetch(request);
      })
    );
    return;
  }

  // 4. Portadas / imágenes: cache-first en COVER_CACHE con fallback a red
  if (isCoverRequest(request, urlObj)) {
    event.respondWith(
      caches.open(COVER_CACHE).then(async (cache) => {
        const cached = await cache.match(request.url);
        if (cached) return cached;
        try {
          const res = await fetch(request);
          if (res && res.ok) {
            cache.put(request.url, res.clone());
          }
          return res;
        } catch (_) {
          return new Response("", { status: 504 });
        }
      })
    );
    return;
  }

  // 5. Recursos estáticos del mismo origen: cache-first con actualización en segundo plano
  if (urlObj.origin === self.location.origin) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkFetch = fetch(request).then((res) => {
          if (res && res.ok) {
            cache.put(request, res.clone());
          }
          return res;
        }).catch(() => null);

        return cached || networkFetch || new Response("", { status: 504 });
      })
    );
  }
});
