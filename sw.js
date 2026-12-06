/* Nota operativa PWA: Al ejecutarse en el navegador/PWA y no como un foreground service nativo
 * como Spotify, el sistema del teléfono puede suspender procesos tras pausas prolongadas o ahorro
 * de batería; conviene mantener la sesión activa y evitar restricciones agresivas de batería. */
const SHELL_CACHE = "dainer-music-shell-v15";
// Caché antigua de audio: ya no se usa para guardar descargas nuevas (ahora van a IndexedDB como Blob),
// pero se conserva para servir y migrar lo que se descargó con versiones anteriores.
const AUDIO_CACHE = "dainer-music-audio-v1";
const COVER_CACHE = "dainer-music-covers-v3";

// Almacén de audio offline (IndexedDB). Debe coincidir EXACTO con el de app.js.
const DB_NAME = "dainer-music-db";
const DB_VERSION = 1;
const AUDIO_STORE = "audio";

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

/* ===================== IndexedDB (solo lectura desde el SW) ===================== */

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        db.createObjectStore(AUDIO_STORE, { keyPath: "url" });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      db.onclose = () => { dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("IndexedDB bloqueada"));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

async function readAudioRecord(url) {
  const run = async () => {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE, "readonly");
      const req = tx.objectStore(AUDIO_STORE).get(url);
      tx.oncomplete = () => resolve(req.result || null);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Transacción cancelada"));
    });
  };
  try {
    return await run();
  } catch (err) {
    // Si la conexión se cerró (el navegador a veces lo hace), se reabre una vez.
    dbPromise = null;
    return await run();
  }
}

/* ===================== Respuestas parciales (Range) ===================== */

function guessMime(url) {
  const m = /\.([a-z0-9]+)(\?.*)?$/i.exec(String(url || ""));
  const ext = m ? m[1].toLowerCase() : "";
  const map = {
    mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg",
    opus: "audio/ogg", wav: "audio/wav", flac: "audio/flac"
  };
  return map[ext] || "audio/mpeg";
}

// Devuelve {start, end}, null (sin rango válido: se sirve completo) o "unsatisfiable".
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(header || "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start;
  let end;
  if (m[1] === "") {
    const suffix = parseInt(m[2], 10);
    if (!(suffix > 0)) return "unsatisfiable";
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
  }
  if (size === 0 || start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

// Sirve solo el trozo pedido. Blob.slice() NO copia los datos a memoria: el navegador lee del disco
// únicamente lo que el reproductor necesita, así que los saltos de posición no cuestan RAM.
function serveBlob(blob, storedType, rangeHeader, url) {
  const size = blob.size;
  const type = storedType && /^audio\//i.test(storedType)
    ? storedType
    : (blob.type && /^audio\//i.test(blob.type) ? blob.type : guessMime(url));
  // Cabeceras CORS: con el potenciador de volumen el <audio> pide el archivo con CORS (crossorigin),
  // y las respuestas generadas aquí (descargas offline) deben cumplirlo igual que R2.
  const baseHeaders = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges"
  };

  const range = rangeHeader ? parseRange(rangeHeader, size) : null;

  if (range === "unsatisfiable") {
    return new Response("", {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: { ...baseHeaders, "Content-Range": `bytes */${size}` }
    });
  }
  if (!range) {
    return new Response(blob, {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(size) }
    });
  }
  const chunk = blob.slice(range.start, range.end + 1, type);
  return new Response(chunk, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      ...baseHeaders,
      "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
      "Content-Length": String(range.end - range.start + 1)
    }
  });
}

async function handleAudioRequest(request) {
  const rangeHeader = request.headers.get("range");

  // 1) Descargas nuevas: Blob en IndexedDB.
  try {
    const rec = await readAudioRecord(request.url);
    if (rec && rec.blob) {
      return serveBlob(rec.blob, rec.type, rangeHeader, request.url);
    }
  } catch (err) {}

  // 2) Descargas antiguas (Cache API) que aún no se han migrado. blob() las lee una sola vez
  //    y se sirve el trozo pedido; la app las migra a IndexedDB en segundo plano.
  try {
    const legacy = await caches.match(request.url, { cacheName: AUDIO_CACHE });
    if (legacy) {
      const blob = await legacy.blob();
      return serveBlob(blob, legacy.headers.get("Content-Type"), rangeHeader, request.url);
    }
  } catch (err) {}

  // 3) Streaming normal desde la red.
  try {
    return await fetch(request);
  } catch (err) {
    return new Response("", { status: 503, statusText: "Service Unavailable" });
  }
}

/* ===================== Ciclo de vida ===================== */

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

  // Streaming directo de pistas no descargadas: el navegador habla con R2 sin pasar por el SW.
  if (url.searchParams.has("dm_stream")) return;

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

  // Audio (con o sin cabecera Range): descargas locales primero, red si no está guardado.
  if (isAudioRequest(request, url) || request.headers.has("range")) {
    event.respondWith(handleAudioRequest(request));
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
