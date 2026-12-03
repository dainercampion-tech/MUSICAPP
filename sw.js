/* Service Worker - R2 Sound PWA */
const CACHE_VERSION = 'r2-sound-v1.0.0';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const AUDIO_CACHE = `${CACHE_VERSION}-audio`;
const COVER_CACHE = `${CACHE_VERSION}-covers`;

const SHELL_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './canciones.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => {
      return Promise.allSettled(
        SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
        )
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => ![SHELL_CACHE, AUDIO_CACHE, COVER_CACHE].includes(key))
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

function isAudioRequest(request, url) {
  const path = url.pathname.toLowerCase();
  const dest = request.destination;
  return (
    dest === 'audio' ||
    path.endsWith('.mp3') ||
    path.endsWith('.m4a') ||
    path.endsWith('.aac') ||
    path.endsWith('.ogg') ||
    path.endsWith('.opus') ||
    path.endsWith('.wav') ||
    path.endsWith('.flac')
  );
}

function isImageRequest(request, url) {
  const path = url.pathname.toLowerCase();
  return (
    request.destination === 'image' ||
    path.endsWith('.jpg') ||
    path.endsWith('.jpeg') ||
    path.endsWith('.png') ||
    path.endsWith('.webp') ||
    path.endsWith('.gif') ||
    path.endsWith('.avif')
  );
}

/**
 * Responde a peticiones HTTP Range (206 Partial Content) desde una Response completa en Cache API.
 * Crucial para adelantar/retroceder (seeking) en archivos MP3 en móvil/escritorio sin problemas de Range.
 */
async function serveRangeResponse(request, fullResponse) {
  const rangeHeader = request.headers.get('Range');
  const arrayBuffer = await fullResponse.arrayBuffer();
  const totalBytes = arrayBuffer.byteLength;
  const contentType = fullResponse.headers.get('Content-Type') || 'audio/mpeg';

  if (!rangeHeader) {
    return new Response(arrayBuffer, {
      status: 200,
      statusText: 'OK',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(totalBytes),
        'Accept-Ranges': 'bytes',
        'X-Offline-Cache': 'hit'
      }
    });
  }

  const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
  if (!match) {
    return new Response(null, { status: 416, statusText: 'Range Not Satisfiable' });
  }

  let start = match[1] ? parseInt(match[1], 10) : 0;
  let end = match[2] ? parseInt(match[2], 10) : totalBytes - 1;

  if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalBytes) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${totalBytes}` }
    });
  }

  end = Math.min(end, totalBytes - 1);
  const slicedBuffer = arrayBuffer.slice(start, end + 1);

  return new Response(slicedBuffer, {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(slicedBuffer.byteLength),
      'Content-Range': `bytes ${start}-${end}/${totalBytes}`,
      'Accept-Ranges': 'bytes',
      'X-Offline-Cache': 'hit-206'
    }
  });
}

async function handleAudioRequest(request) {
  const cache = await caches.open(AUDIO_CACHE);
  const normalizedRequest = new Request(request.url, { method: 'GET' });
  const cachedResponse = await cache.match(normalizedRequest);

  if (cachedResponse) {
    if (request.headers.has('Range')) {
      return serveRangeResponse(request, cachedResponse);
    }
    return cachedResponse.clone();
  }

  // No está en caché offline: dejar pasar a la red respetando Range headers (206) del servidor/R2.
  try {
    return await fetch(request);
  } catch (err) {
    return new Response(
      JSON.stringify({ error: 'offline_or_network_error', message: 'Audio no disponible sin conexión.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

async function handleImageRequest(request) {
  const cache = await caches.open(COVER_CACHE);
  const key = new Request(request.url, { method: 'GET' });
  const cached = await cache.match(key);
  if (cached) return cached;

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && (networkResponse.ok || networkResponse.type === 'opaque')) {
      cache.put(key, networkResponse.clone()).catch(() => null);
    }
    return networkResponse;
  } catch (err) {
    return new Response('', { status: 504, statusText: 'Gateway Timeout' });
  }
}

async function handleShellOrDataRequest(request) {
  const url = new URL(request.url);
  const isCatalog = url.pathname.endsWith('/canciones.json') || url.pathname === '/canciones.json';

  if (isCatalog) {
    try {
      const fresh = await fetch(request, { cache: 'no-store' });
      if (fresh && fresh.ok) {
        const cache = await caches.open(SHELL_CACHE);
        cache.put(request, fresh.clone()).catch(() => null);
        return fresh;
      }
    } catch (_) {
      // Fallback a caché si no hay red
    }
    const cachedCatalog = await caches.match(request);
    if (cachedCatalog) return cachedCatalog;
  }

  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.ok && url.origin === self.location.origin) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put(request, response.clone()).catch(() => null);
    }
    return response;
  } catch (err) {
    if (request.mode === 'navigate') {
      const fallback = await caches.match('./index.html');
      if (fallback) return fallback;
    }
    return new Response('Sin conexión', { status: 503 });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (isAudioRequest(request, url)) {
    event.respondWith(handleAudioRequest(request));
    return;
  }

  if (isImageRequest(request, url)) {
    event.respondWith(handleImageRequest(request));
    return;
  }

  event.respondWith(handleShellOrDataRequest(request));
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
