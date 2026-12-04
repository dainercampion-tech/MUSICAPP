/* ==========================================================================
   Service Worker — R2 Sound PWA
   - Precarga de rutas relativas para subrutas (ej. GitHub Pages) y uso offline.
   - Navegación sin conexión: responde siempre con ./index.html si está cacheado.
   - Catálogo (./canciones.json y ./portadas.json): Network-First con fallback a caché.
   - Portadas y audio: caché dedicada para portadas y audio offline, respetando Range 206.
   ========================================================================== */

const SW_VERSION = "r2-sound-v1.0.0";
const APP_SHELL_CACHE = `app-shell-${SW_VERSION}`;
const CATALOG_CACHE = `catalog-cache-${SW_VERSION}`;
const COVERS_CACHE = "r2-sound-covers-v1";
const AUDIO_CACHE = "r2-sound-audio-v1";

const PRECACHE_ASSETS = [
  "./",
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
      .open(APP_SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_ASSETS.map((asset) =>
            cache.add(new Request(asset, { cache: "reload" }))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const validCaches = new Set([
    APP_SHELL_CACHE,
    CATALOG_CACHE,
    COVERS_CACHE,
    AUDIO_CACHE
  ]);

  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => (!validCaches.has(key) ? caches.delete(key) : Promise.resolve()))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCatalogOrCoverJson(url) {
  return (
    url.pathname.endsWith("/canciones.json") ||
    url.pathname.endsWith("/portadas.json") ||
    url.pathname.endsWith("canciones.json") ||
    url.pathname.endsWith("portadas.json")
  );
}

function isImageRequest(request, url) {
  if (request.destination === "image") return true;
  return /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(url.pathname);
}

function isAudioRequest(request, url) {
  if (request.destination === "audio") return true;
  return /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(url.pathname);
}

async function handleNavigationRequest(request) {
  try {
    const networkRes = await fetch(request);
    if (networkRes && networkRes.ok) {
      const shellCache = await caches.open(APP_SHELL_CACHE);
      shellCache.put("./index.html", networkRes.clone()).catch(() => {});
      return networkRes;
    }
    throw new Error("Navigation response not ok");
  } catch {
    const cachedIndex =
      (await caches.match("./index.html")) ||
      (await caches.match("./")) ||
      (await caches.match("/index.html"));
    if (cachedIndex) return cachedIndex;
    return new Response("Sin conexión y sin copia local disponible.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
}

async function handleCatalogJson(request) {
  const catalogCache = await caches.open(CATALOG_CACHE);
  const shellCache = await caches.open(APP_SHELL_CACHE);

  try {
    const fresh = await fetch(request, { cache: "no-store" });
    if (fresh && fresh.ok) {
      await catalogCache.put(request, fresh.clone());
      return fresh;
    }
    throw new Error("Catalog fetch failed");
  } catch {
    const cached =
      (await catalogCache.match(request)) ||
      (await shellCache.match("./canciones.json")) ||
      (await caches.match(request));
    if (cached) return cached;
    return new Response("[]", {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }
}

async function handleImage(request) {
  const coversCache = await caches.open(COVERS_CACHE);
  const cached = await coversCache.match(request, { ignoreSearch: false });
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === "opaque")) {
      coversCache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return new Response("", { status: 504, statusText: "Cover Offline" });
  }
}

async function handleAudio(request) {
  const audioCache = await caches.open(AUDIO_CACHE);

  // Buscar coincidencia exacta o por URL base sin query string
  let cached = await audioCache.match(request);
  if (!cached) {
    const baseUrl = request.url.split("?")[0];
    cached = await audioCache.match(baseUrl);
  }

  // Si está guardado en caché offline y la petición incluye Range (seeking)
  if (cached && request.headers.has("range")) {
    const rangeHeader = request.headers.get("range");
    const arrayBuffer = await cached.arrayBuffer();
    const total = arrayBuffer.byteLength;
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);

    if (match) {
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
      if (start <= end && start < total) {
        const chunk = arrayBuffer.slice(start, end + 1);
        const headers = new Headers(cached.headers);
        headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
        headers.set("Content-Length", String(chunk.byteLength));
        headers.set("Accept-Ranges", "bytes");
        return new Response(chunk, {
          status: 206,
          statusText: "Partial Content",
          headers
        });
      }
    }
  }

  if (cached) {
    return cached;
  }

  // En streaming normal o petición Range sin caché: delegar directamente a red
  // evitando interferir con respuestas 206 Partial Content de Cloudflare R2
  try {
    return await fetch(request);
  } catch {
    return new Response("Audio no disponible sin conexión", {
      status: 504,
      statusText: "Audio Offline"
    });
  }
}

async function handleStaticAsset(request) {
  const shellCache = await caches.open(APP_SHELL_CACHE);
  const cached = await shellCache.match(request);
  if (cached) {
    // Actualización en segundo plano cuando haya red
    fetch(request)
      .then((res) => {
        if (res && res.ok) shellCache.put(request, res.clone()).catch(() => {});
      })
      .catch(() => {});
    return cached;
  }

  try {
    const res = await fetch(request);
    if (res && res.ok) {
      shellCache.put(request, res.clone()).catch(() => {});
    }
    return res;
  } catch {
    return new Response("Recurso no disponible sin conexión", { status: 504 });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  if (isCatalogOrCoverJson(url)) {
    event.respondWith(handleCatalogJson(request));
    return;
  }

  if (isAudioRequest(request, url)) {
    event.respondWith(handleAudio(request));
    return;
  }

  if (isImageRequest(request, url)) {
    event.respondWith(handleImage(request));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(handleStaticAsset(request));
  }
});
