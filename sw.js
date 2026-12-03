const SHELL_CACHE = "r2-sound-shell-v1";
const AUDIO_CACHE = "r2-sound-audio-v1";
const COVER_CACHE = "r2-sound-covers-v1";

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json",
  "./canciones.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      for (const asset of SHELL_ASSETS) {
        try {
          await cache.add(asset);
        } catch {
          // Continuar si algún archivo opcional aún no existe
        }
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const validCaches = new Set([SHELL_CACHE, AUDIO_CACHE, COVER_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => (!validCaches.has(key) ? caches.delete(key) : Promise.resolve()))
      )
    ).then(() => self.clients.claim())
  );
});

// Responde peticiones de rango (206 Partial Content) desde un Response completo guardado en caché
async function serveRangeFromCachedResponse(request, cachedResponse) {
  const arrayBuffer = await cachedResponse.arrayBuffer();
  const totalBytes = arrayBuffer.byteLength;
  const rangeHeader = request.headers.get("range");
  const contentType = cachedResponse.headers.get("content-type") || "audio/mpeg";

  if (!rangeHeader) {
    return new Response(arrayBuffer, {
      status: 200,
      statusText: "OK",
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(totalBytes),
        "Accept-Ranges": "bytes"
      }
    });
  }

  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
  if (!match) {
    return new Response(null, { status: 416 });
  }

  const start = match[1] ? parseInt(match[1], 10) : 0;
  const end = match[2] ? Math.min(parseInt(match[2], 10), totalBytes - 1) : totalBytes - 1;

  if (start > end || start >= totalBytes) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${totalBytes}` }
    });
  }

  const slice = arrayBuffer.slice(start, end + 1);
  return new Response(slice, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(slice.byteLength),
      "Content-Range": `bytes ${start}-${end}/${totalBytes}`,
      "Accept-Ranges": "bytes"
    }
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Manejo de audio MP3 con soporte HTTP Range (206) y caché offline
  const isAudioRequest =
    req.destination === "audio" ||
    url.pathname.toLowerCase().endsWith(".mp3") ||
    url.hostname.endsWith(".r2.dev");

  if (isAudioRequest && url.pathname.toLowerCase().endsWith(".mp3")) {
    event.respondWith(
      (async () => {
        const audioCache = await caches.open(AUDIO_CACHE);
        const cleanUrl = req.url;
        const cachedFull = await audioCache.match(cleanUrl, { ignoreSearch: false });

        if (cachedFull) {
          return serveRangeFromCachedResponse(req, cachedFull);
        }

        // Si no está en caché, dejar pasar la petición directa para respetar 206 Partial Content de R2
        try {
          return await fetch(req);
        } catch {
          return new Response("Audio no disponible sin conexión", { status: 503 });
        }
      })()
    );
    return;
  }

  // Portadas: caché dedicada con fallback silencioso
  if (req.destination === "image" || /\.(jpg|jpeg|png|webp|avif)$/i.test(url.pathname)) {
    event.respondWith(
      (async () => {
        const coverCache = await caches.open(COVER_CACHE);
        const cached = await coverCache.match(req);
        if (cached) return cached;
        try {
          const netResp = await fetch(req);
          if (netResp.ok) {
            coverCache.put(req, netResp.clone());
          }
          return netResp;
        } catch {
          return new Response("", { status: 404 });
        }
      })()
    );
    return;
  }

  // Shell y JSON local: stale-while-revalidate / cache-first
  if (url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(SHELL_CACHE);
        const cached = await shellCache.match(req);
        const networkPromise = fetch(req)
          .then((resp) => {
            if (resp && resp.ok) {
              shellCache.put(req, resp.clone());
            }
            return resp;
          })
          .catch(() => null);

        return cached || (await networkPromise) || new Response("Sin conexión", { status: 503 });
      })()
    );
  }
});