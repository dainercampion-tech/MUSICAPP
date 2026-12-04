/**
 * R2 Music PWA — Motor principal en Vanilla JS
 * - Streaming bajo demanda con una sola instancia de Audio() (preload="none")
 * - Cache API + Service Worker + caché dedicada de portadas y modo offline real
 * - Perfiles independientes sin bloqueo/PIN, playlists, favoritos, historial
 * - Edición de metadatos, portadas.json, fusión de JSON, marcado para borrar en R2 y exportación de canciones.json
 * - Media Session API para pantalla bloqueada, Bluetooth y controles de vehículo
 *
 * NOTA SOBRE SUSPENCIÓN EN MÓVILES:
 * Al ser una PWA ejecutada dentro del navegador y no un foreground service nativo como Spotify,
 * el sistema operativo del teléfono (especialmente Android/iOS con ahorro de batería agresivo)
 * puede suspender procesos o sesiones de audio tras pausas prolongadas. Se recomienda mantener
 * la sesión sincronizada, evitar restricciones agresivas de batería para el navegador/PWA y
 * reanudar desde el reproductor si el sistema detiene el hilo en segundo plano.
 */

const R2_BASE_URL = "https://pub-af01a7fd574a4839ac70326651491603.r2.dev";
const AUDIO_CACHE_NAME = "r2-music-audio-v1";
const COVERS_CACHE_NAME = "r2-music-covers-v1";

const STORAGE_KEYS = {
  STATE: "r2_music_state_v1",
  BASE_CATALOG: "r2_music_base_catalog_v1",
  COVERS_FILE_MAP: "r2_music_covers_file_map_v1"
};

function createDefaultProfile(name = "Perfil Principal") {
  const id = "prof_" + Math.random().toString(36).slice(2, 10);
  return {
    id,
    name,
    favorites: [],
    playlists: [
      {
        id: "pl_" + Math.random().toString(36).slice(2, 10),
        name: "Favoritos Rápidos",
        trackIds: []
      }
    ],
    history: [],
    lastTrackId: null,
    lastPosition: 0
  };
}

function createInitialState() {
  const baseProfile = createDefaultProfile("Dainer");
  return {
    activeProfileId: baseProfile.id,
    profiles: [baseProfile],
    offlineMode: false,
    shuffle: false,
    repeatMode: "none", // "none" | "queue" | "one"
    queue: [],
    queueIndex: -1,
    currentContextLabel: "Catálogo Principal",
    // Catálogo y ediciones
    editsMap: {},        // { [id]: { titulo, artista, album, urlPortada } }
    addedTracks: [],     // pistas agregadas o fusionadas
    removedIds: [],      // IDs de canciones quitadas del catálogo
    coversMap: {},       // { [id]: urlPortada } (portadas asignadas/cargadas)
    r2DeleteQueue: []    // [{ id, key, urlAudio, titulo, artista, markedAt }]
  };
}

const state = loadState();

// Referencias DOM completas y verificadas
const DOM = {
  ambientGlow: document.getElementById("ambient-glow"),
  ambientGlowSecondary: document.getElementById("ambient-glow-secondary"),
  mainContent: document.getElementById("main-content"),

  // Navegación y perfiles
  navButtons: Array.from(document.querySelectorAll(".nav-btn")),
  bottomNavButtons: Array.from(document.querySelectorAll(".bottom-nav-btn")),
  views: {
    home: document.getElementById("view-home"),
    search: document.getElementById("view-search"),
    library: document.getElementById("view-library")
  },
  sidebarPlaylistsList: document.getElementById("sidebar-playlists-list"),
  btnSidebarNewPlaylist: document.getElementById("btn-sidebar-new-playlist"),
  btnSidebarProfile: document.getElementById("btn-sidebar-profile"),
  sidebarProfileAvatar: document.getElementById("sidebar-profile-avatar"),
  sidebarProfileName: document.getElementById("sidebar-profile-name"),
  sidebarChangesBadge: document.getElementById("sidebar-changes-badge"),

  btnProfileSwitcher: document.getElementById("btn-profile-switcher"),
  topbarProfileAvatar: document.getElementById("topbar-profile-avatar"),
  topbarProfileName: document.getElementById("topbar-profile-name"),
  networkStatusPill: document.getElementById("network-status-pill"),
  btnOpenStudio: document.getElementById("btn-open-studio"),
  topbarChangesCount: document.getElementById("topbar-changes-count"),
  offlineModeToggle: document.getElementById("offline-mode-toggle"),

  // Descarga masiva
  bulkBanner: document.getElementById("bulk-download-banner"),
  bulkDownloadText: document.getElementById("bulk-download-text"),
  bulkProgressFill: document.getElementById("bulk-progress-fill"),
  btnCancelBulkDownload: document.getElementById("btn-cancel-bulk-download"),

  // Home
  btnPlayAllHome: document.getElementById("btn-play-all-home"),
  btnShuffleHome: document.getElementById("btn-shuffle-home"),
  btnDownloadAll: document.getElementById("btn-download-all"),
  btnClearCache: document.getElementById("btn-clear-cache"),
  btnExportCatalogHome: document.getElementById("btn-export-catalog-home"),
  catalogStatsLabel: document.getElementById("catalog-stats-label"),
  recentTracksGrid: document.getElementById("recent-tracks-grid"),
  homeArtistsRow: document.getElementById("home-artists-row"),
  homeAlbumsRow: document.getElementById("home-albums-row"),
  homeAllTracksList: document.getElementById("home-all-tracks-list"),

  // Buscar
  searchInput: document.getElementById("search-input"),
  btnClearSearch: document.getElementById("btn-clear-search"),
  filterChips: Array.from(document.querySelectorAll("#search-filter-chips .chip")),
  searchResultsContainer: document.getElementById("search-results-container"),

  // Biblioteca
  libraryProfileEyebrow: document.getElementById("library-profile-eyebrow"),
  btnCreatePlaylist: document.getElementById("btn-create-playlist"),
  btnOpenProfilesModal: document.getElementById("btn-open-profiles-modal"),
  btnOpenBackupModal: document.getElementById("btn-open-backup-modal"),
  libraryTabs: Array.from(document.querySelectorAll(".library-tabs .tab-btn")),
  libraryTabContent: document.getElementById("library-tab-content"),

  // Mini player
  miniPlayer: document.getElementById("mini-player"),
  miniProgressBar: document.getElementById("mini-player-progress-bar"),
  miniProgressFill: document.getElementById("mini-player-progress-fill"),
  miniPlayerExpand: document.getElementById("mini-player-expand"),
  miniCoverBox: document.getElementById("mini-cover-box"),
  miniTitle: document.getElementById("mini-title"),
  miniArtist: document.getElementById("mini-artist"),
  miniBtnLike: document.getElementById("mini-btn-like"),
  miniBtnPlay: document.getElementById("mini-btn-play"),
  miniPlayIcon: document.getElementById("mini-play-icon"),
  miniBtnNext: document.getElementById("mini-btn-next"),

  // Full player
  fullPlayer: document.getElementById("full-player"),
  fpAmbientLayer: document.getElementById("fp-ambient-layer"),
  fpBtnMinimize: document.getElementById("fp-btn-minimize"),
  fpContextLabel: document.getElementById("fp-context-label"),
  fpBtnOptions: document.getElementById("fp-btn-options"),
  fpCoverBox: document.getElementById("fp-cover-box"),
  fpTitle: document.getElementById("fp-title"),
  fpArtist: document.getElementById("fp-artist"),
  fpAlbum: document.getElementById("fp-album"),
  fpBtnLike: document.getElementById("fp-btn-like"),
  fpProgressTrack: document.getElementById("fp-progress-track"),
  fpProgressFill: document.getElementById("fp-progress-fill"),
  fpProgressThumb: document.getElementById("fp-progress-thumb"),
  fpCurrentTime: document.getElementById("fp-current-time"),
  fpDurationTime: document.getElementById("fp-duration-time"),
  fpBtnShuffle: document.getElementById("fp-btn-shuffle"),
  fpBtnPrev: document.getElementById("fp-btn-prev"),
  fpBtnPlay: document.getElementById("fp-btn-play"),
  fpPlayIcon: document.getElementById("fp-play-icon"),
  fpBtnNext: document.getElementById("fp-btn-next"),
  fpBtnRepeat: document.getElementById("fp-btn-repeat"),
  fpRepeatIcon: document.getElementById("fp-repeat-icon"),
  fpRepeatOneBadge: document.getElementById("fp-repeat-one-badge"),
  fpQueueCount: document.getElementById("fp-queue-count"),
  fpBtnClearQueue: document.getElementById("fp-btn-clear-queue"),
  fpQueueList: document.getElementById("fp-queue-list"),

  // Modal y Toast
  modalBackdrop: document.getElementById("modal-backdrop"),
  modalTitle: document.getElementById("modal-title"),
  modalBody: document.getElementById("modal-body"),
  modalFooter: document.getElementById("modal-footer"),
  modalCloseBtn: document.getElementById("modal-close-btn"),
  toastBanner: document.getElementById("toast-banner"),

  // Inputs archivo
  fileImportCovers: document.getElementById("file-import-covers"),
  fileImportMerge: document.getElementById("file-import-merge"),
  fileImportBackup: document.getElementById("file-import-backup")
};

// Runtime no persistido
const runtime = {
  baseCatalog: [],
  cachedAudioIds: new Set(),
  cachedCoverUrls: new Set(),
  currentView: "home",
  searchFilter: "all",
  libraryTab: "playlists",
  shuffleBag: [],
  bulkDownloadCancel: false,
  toastTimer: null,
  isSeeking: false,
  recoveryAttempts: 0
};

// ÚNICA instancia de Audio() con preload="none" para ahorrar datos
const audio = new Audio();
audio.preload = "none";

/* ==========================================================================
   Persistencia y Utilidades
   ========================================================================== */
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.STATE);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    const def = createInitialState();
    const merged = { ...def, ...parsed };
    if (!Array.isArray(merged.profiles) || merged.profiles.length === 0) {
      const p = createDefaultProfile("Perfil Principal");
      merged.profiles = [p];
      merged.activeProfileId = p.id;
    } else if (!merged.profiles.some((p) => p.id === merged.activeProfileId)) {
      merged.activeProfileId = merged.profiles[0].id;
    }
    return merged;
  } catch {
    return createInitialState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));
  } catch (err) {
    console.warn("Error guardando estado en localStorage:", err);
  }
  updateChangeIndicators();
}

function getActiveProfile() {
  ensureValidProfile();
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

function ensureValidProfile() {
  if (!Array.isArray(state.profiles) || state.profiles.length === 0) {
    const fallback = createDefaultProfile("Perfil Principal");
    state.profiles = [fallback];
    state.activeProfileId = fallback.id;
  } else if (!state.profiles.some((p) => p.id === state.activeProfileId)) {
    state.activeProfileId = state.profiles[0].id;
  }
}

function normalizeId(val) {
  return String(val ?? "").trim();
}

function resolveAudioUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) return "";
  if (/^https?:\/\//i.test(clean)) return clean;
  const normalizedPath = clean.replace(/^\/+/, "");
  return `${R2_BASE_URL}/${normalizedPath}`;
}

function resolveCoverUrl(rawCover) {
  const clean = String(rawCover || "").trim();
  if (!clean) return "";
  if (/^https?:\/\//i.test(clean) || clean.startsWith("data:") || clean.startsWith("blob:")) {
    return clean;
  }
  const normalizedPath = clean.replace(/^\/+/, "");
  return `${R2_BASE_URL}/${normalizedPath}`;
}

function extractR2Key(urlAudio) {
  const full = resolveAudioUrl(urlAudio);
  if (!full) return "";
  try {
    const u = new URL(full);
    return decodeURIComponent(u.pathname.replace(/^\/+/, ""));
  } catch {
    return full.replace(R2_BASE_URL, "").replace(/^\/+/, "");
  }
}

function getInitials(text) {
  const words = String(text || "RM")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "RM";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function showToast(message) {
  if (!DOM.toastBanner) return;
  DOM.toastBanner.textContent = message;
  DOM.toastBanner.classList.remove("is-hidden");
  if (runtime.toastTimer) clearTimeout(runtime.toastTimer);
  runtime.toastTimer = setTimeout(() => {
    DOM.toastBanner.classList.add("is-hidden");
  }, 2800);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/* ==========================================================================
   Catálogo Vigente, Portadas y Conciliación de Borrado R2
   ========================================================================== */
function getEffectiveCatalog() {
  const removedSet = new Set((state.removedIds || []).map(normalizeId));
  const combined = [...runtime.baseCatalog, ...(state.addedTracks || [])];
  const seen = new Set();
  const result = [];

  for (const rawItem of combined) {
    const id = normalizeId(rawItem.id);
    if (!id || removedSet.has(id) || seen.has(id)) continue;
    seen.add(id);

    const edit = state.editsMap[id] || {};
    const coverFromMap = state.coversMap[id];
    const urlAudio = resolveAudioUrl(edit.urlAudio ?? rawItem.urlAudio ?? "");
    const rawCover =
      edit.urlPortada !== undefined && edit.urlPortada !== ""
        ? edit.urlPortada
        : coverFromMap !== undefined && coverFromMap !== ""
          ? coverFromMap
          : rawItem.urlPortada || "";

    result.push({
      ...rawItem,
      id,
      titulo: String(edit.titulo ?? rawItem.titulo ?? "Sin título"),
      artista: String(edit.artista ?? rawItem.artista ?? "Artista desconocido"),
      album: String(edit.album ?? rawItem.album ?? "Álbum general"),
      urlAudio,
      urlPortada: resolveCoverUrl(rawCover)
    });
  }

  return result;
}

function getTrackById(trackId) {
  const target = normalizeId(trackId);
  return getEffectiveCatalog().find((t) => normalizeId(t.id) === target) || null;
}

function isTrackAvailable(track) {
  if (!track) return false;
  if (!state.offlineMode) return true;
  return runtime.cachedAudioIds.has(normalizeId(track.id));
}

function reconcileR2DeleteQueue() {
  const catalog = getEffectiveCatalog();
  const activeIds = new Set(catalog.map((t) => normalizeId(t.id)));
  const activeKeys = new Set(catalog.map((t) => extractR2Key(t.urlAudio)).filter(Boolean));
  const removedSet = new Set((state.removedIds || []).map(normalizeId));

  const seenKeys = new Set();
  const cleaned = [];

  for (const item of state.r2DeleteQueue || []) {
    const id = normalizeId(item.id);
    const key = String(item.key || extractR2Key(item.urlAudio) || "").trim();
    if (!key || seenKeys.has(key)) continue;

    // Si la canción sigue activa en el catálogo vigente y no fue marcada/quitada, no debe estar pendiente de borrar
    if (activeIds.has(id) && !removedSet.has(id)) continue;
    if (activeKeys.has(key) && !removedSet.has(id)) continue;

    seenKeys.add(key);
    cleaned.push({
      id,
      key,
      urlAudio: resolveAudioUrl(item.urlAudio || key),
      titulo: item.titulo || "",
      artista: item.artista || "",
      markedAt: item.markedAt || new Date().toISOString()
    });
  }

  state.r2DeleteQueue = cleaned;
}

function applyCoversMap(incomingCovers, { prioritizeIncoming = true } = {}) {
  if (!incomingCovers || typeof incomingCovers !== "object") return;
  const normalizedIncoming = {};
  for (const [k, v] of Object.entries(incomingCovers)) {
    const id = normalizeId(k);
    if (!id) continue;
    normalizedIncoming[id] = String(v ?? "").trim();
  }

  if (prioritizeIncoming) {
    // { ...state.coversMap, ...pJson } priorizando las nuevas portadas del archivo sobre datos viejos
    const nextMap = { ...state.coversMap, ...normalizedIncoming };
    // Si una pista tiene edición explícita de urlPortada en editsMap, conservarla si existe
    for (const [id, edit] of Object.entries(state.editsMap || {})) {
      if (edit && typeof edit.urlPortada === "string" && edit.urlPortada.trim() !== "") {
        nextMap[id] = edit.urlPortada.trim();
      }
    }
    state.coversMap = nextMap;
  } else {
    state.coversMap = { ...normalizedIncoming, ...state.coversMap };
  }
  saveState();
}

async function loadCatalogAndCovers() {
  // 1. Cargar respaldo base local si existe
  try {
    const savedBase = localStorage.getItem(STORAGE_KEYS.BASE_CATALOG);
    if (savedBase) {
      const parsed = JSON.parse(savedBase);
      if (Array.isArray(parsed)) runtime.baseCatalog = parsed;
    }
    const savedCoversFile = localStorage.getItem(STORAGE_KEYS.COVERS_FILE_MAP);
    if (savedCoversFile) {
      applyCoversMap(JSON.parse(savedCoversFile), { prioritizeIncoming: true });
    }
  } catch {
    // Ignorar errores de parseo local inicial
  }

  // 2. Priorizar red cuando haya conexión para reflejar cambios en GitHub
  if (navigator.onLine) {
    try {
      const res = await fetch("./canciones.json", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          runtime.baseCatalog = data;
          localStorage.setItem(STORAGE_KEYS.BASE_CATALOG, JSON.stringify(data));
        }
      }
    } catch {
      // Caer limpiamente a la copia local/cacheada
    }

    try {
      const covRes = await fetch("./portadas.json", { cache: "no-store" });
      if (covRes.ok) {
        const covData = await covRes.json();
        if (covData && typeof covData === "object") {
          localStorage.setItem(STORAGE_KEYS.COVERS_FILE_MAP, JSON.stringify(covData));
          applyCoversMap(covData, { prioritizeIncoming: true });
        }
      }
    } catch {
      // portadas.json es opcional; si no existe o falla la red, se usa lo guardado
    }
  }

  reconcileR2DeleteQueue();
  saveState();
  await refreshCacheIndex();
}

function getPendingChangesSummary() {
  const editedCount = Object.keys(state.editsMap || {}).length;
  const addedCount = (state.addedTracks || []).length;
  const removedCount = (state.removedIds || []).length;
  const r2DeleteCount = (state.r2DeleteQueue || []).length;
  const totalCatalogChanges = editedCount + addedCount + removedCount;
  return { editedCount, addedCount, removedCount, r2DeleteCount, totalCatalogChanges };
}

function updateChangeIndicators() {
  const { totalCatalogChanges, r2DeleteCount } = getPendingChangesSummary();
  const totalBadge = totalCatalogChanges + r2DeleteCount;

  if (DOM.topbarChangesCount) {
    DOM.topbarChangesCount.textContent = String(totalBadge);
    DOM.topbarChangesCount.classList.toggle("is-hidden", totalBadge === 0);
  }

  if (DOM.sidebarChangesBadge) {
    if (totalBadge === 0) {
      DOM.sidebarChangesBadge.textContent = "Sin cambios pendientes";
    } else {
      DOM.sidebarChangesBadge.textContent = `${totalCatalogChanges} cat. · ${r2DeleteCount} R2`;
    }
  }

  if (DOM.btnExportCatalogHome) {
    DOM.btnExportCatalogHome.classList.toggle("is-hidden", totalCatalogChanges === 0);
  }
}

/* ==========================================================================
   Portadas con Respaldo en Azul Pastel y Extracción Segura de Color Ambiental
   ========================================================================== */
function renderCoverElement(container, trackOrLabel, size = "md") {
  if (!container) return;
  const isObj = typeof trackOrLabel === "object" && trackOrLabel !== null;
  const label = isObj ? trackOrLabel.titulo || trackOrLabel.artista || "RM" : String(trackOrLabel || "RM");
  const coverUrl = isObj ? resolveCoverUrl(trackOrLabel.urlPortada || state.coversMap[normalizeId(trackOrLabel.id)] || "") : "";
  const initials = getInitials(label);

  container.innerHTML = "";
  const fallback = document.createElement("div");
  fallback.className = "cover-fallback";
  fallback.textContent = initials;
  container.appendChild(fallback);

  if (!coverUrl) return;

  const img = document.createElement("img");
  img.loading = "lazy";
  img.alt = label;
  img.src = coverUrl;

  img.addEventListener("load", () => {
    cacheCoverUrl(coverUrl);
    if (size === "hero" && isObj && getCurrentTrack()?.id === trackOrLabel.id) {
      extractAmbientColorSafe(img);
    }
  });

  img.addEventListener("error", () => {
    // Si falla la carga o no está en caché offline, queda visible el respaldo en azul pastel
    img.remove();
  });

  container.appendChild(img);
}

function extractAmbientColorSafe(imgEl) {
  // Extracción segura: nunca bloquea ni oculta la imagen si el canvas lanza SecurityError por CORS
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 24;
    canvas.height = 24;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(imgEl, 0, 0, 24, 24);
    const data = ctx.getImageData(0, 0, 24, 24).data;
    let r = 0, g = 0, b = 0, count = 0;
    for (let i = 0; i < data.length; i += 16) {
      const alpha = data[i + 3];
      if (alpha < 128) continue;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      count++;
    }
    if (count > 0) {
      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);
      applyAmbientPalette(`rgba(${r}, ${g}, ${b}, 0.34)`, `rgba(${r}, ${g}, ${b}, 0.16)`);
      return;
    }
  } catch {
    // CORS o canvas bloqueado: respaldo suave en azul pastel
  }
  applyAmbientPalette("rgba(147, 197, 253, 0.24)", "rgba(165, 216, 255, 0.12)");
}

function applyAmbientPalette(primaryRgba, secondaryRgba) {
  document.documentElement.style.setProperty("--glow-color", primaryRgba);
  document.documentElement.style.setProperty("--glow-color-secondary", secondaryRgba);
  if (DOM.fpAmbientLayer) {
    DOM.fpAmbientLayer.style.background = `radial-gradient(circle at 50% 22%, ${primaryRgba}, rgba(9, 11, 16, 0.94) 68%)`;
  }
}

/* ==========================================================================
   Caché Offline (Audio + Portadas) y Descarga Masiva
   ========================================================================== */
async function refreshCacheIndex() {
  runtime.cachedAudioIds.clear();
  runtime.cachedCoverUrls.clear();

  if (!("caches" in window)) return;

  try {
    const audioCache = await caches.open(AUDIO_CACHE_NAME);
    const keys = await audioCache.keys();
    const catalog = getEffectiveCatalog();

    for (const req of keys) {
      for (const track of catalog) {
        if (track.urlAudio && req.url === track.urlAudio) {
          runtime.cachedAudioIds.add(normalizeId(track.id));
        }
      }
    }
  } catch {
    // Ignorar si Cache API no está disponible
  }

  try {
    const coverCache = await caches.open(COVERS_CACHE_NAME);
    const coverKeys = await coverCache.keys();
    for (const req of coverKeys) {
      runtime.cachedCoverUrls.add(req.url);
    }
  } catch {
    // Ignorar
  }
}

async function cacheCoverUrl(url) {
  if (!url || !("caches" in window) || !navigator.onLine) return;
  try {
    const cache = await caches.open(COVERS_CACHE_NAME);
    const existing = await cache.match(url);
    if (existing) return;
    const resp = await fetch(url, { mode: "no-cors" });
    if (resp) {
      await cache.put(url, resp);
      runtime.cachedCoverUrls.add(url);
    }
  } catch {
    // No interrumpir reproducción ni renderizado
  }
}

async function downloadTrackOffline(track, { silent = false } = {}) {
  if (!track || !track.urlAudio) return false;
  if (!("caches" in window)) {
    if (!silent) showToast("Tu navegador no soporta caché offline.");
    return false;
  }

  try {
    const audioCache = await caches.open(AUDIO_CACHE_NAME);
    const response = await fetch(track.urlAudio);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await audioCache.put(track.urlAudio, response.clone());
    runtime.cachedAudioIds.add(normalizeId(track.id));

    if (track.urlPortada) {
      await cacheCoverUrl(track.urlPortada);
    }

    if (!silent) {
      showToast(`Guardada offline: ${track.titulo}`);
      renderAll();
    }
    return true;
  } catch (err) {
    if (!silent) showToast(`No se pudo descargar "${track.titulo}"`);
    return false;
  }
}

async function downloadAllTracks() {
  if (!navigator.onLine) {
    showToast("Conéctate a internet para descargar canciones.");
    return;
  }
  const catalog = getEffectiveCatalog().filter((t) => Boolean(t.urlAudio));
  if (catalog.length === 0) {
    showToast("No hay pistas en el catálogo para descargar.");
    return;
  }

  runtime.bulkDownloadCancel = false;
  DOM.bulkBanner.classList.remove("is-hidden");

  let done = 0;
  const total = catalog.length;
  DOM.bulkDownloadText.textContent = `Descargadas ${done} de ${total}`;
  DOM.bulkProgressFill.style.width = "0%";

  for (const track of catalog) {
    if (runtime.bulkDownloadCancel) {
      showToast("Descarga masiva cancelada.");
      break;
    }
    const id = normalizeId(track.id);
    if (!runtime.cachedAudioIds.has(id)) {
      await downloadTrackOffline(track, { silent: true });
    }
    done++;
    const pct = Math.round((done / total) * 100);
    DOM.bulkDownloadText.textContent = `Descargadas ${done} de ${total}`;
    DOM.bulkProgressFill.style.width = `${pct}%`;

    // Ceder al hilo principal cada pista para no congelar la UI en catálogos grandes
    await new Promise((r) => setTimeout(r, 15));
  }

  DOM.bulkBanner.classList.add("is-hidden");
  await refreshCacheIndex();
  renderAll();
  if (!runtime.bulkDownloadCancel) {
    showToast(`Listo: ${runtime.cachedAudioIds.size} pistas disponibles sin conexión.`);
  }
}

async function clearAllCaches() {
  if (!("caches" in window)) return;
  try {
    await caches.delete(AUDIO_CACHE_NAME);
    await caches.delete(COVERS_CACHE_NAME);
    runtime.cachedAudioIds.clear();
    runtime.cachedCoverUrls.clear();
    renderAll();
    showToast("Caché de audio y portadas borrada.");
  } catch {
    showToast("No se pudo limpiar la caché.");
  }
}

/* ==========================================================================
   Motor de Reproducción, Cola, Repetición y Media Session API
   ========================================================================== */
function getCurrentTrack() {
  if (!Array.isArray(state.queue) || state.queueIndex < 0 || state.queueIndex >= state.queue.length) {
    return null;
  }
  const id = state.queue[state.queueIndex];
  return getTrackById(id);
}

function playQueueAt(index, contextLabel = null) {
  if (!Array.isArray(state.queue) || state.queue.length === 0) return;
  const boundedIndex = ((index % state.queue.length) + state.queue.length) % state.queue.length;
  const trackId = state.queue[boundedIndex];
  const track = getTrackById(trackId);

  if (!track) {
    showToast("Pista no encontrada en el catálogo.");
    return;
  }

  if (!isTrackAvailable(track)) {
    showToast(`"${track.titulo}" no está descargada para Modo Offline.`);
    return;
  }

  state.queueIndex = boundedIndex;
  if (contextLabel) state.currentContextLabel = contextLabel;

  const profile = getActiveProfile();
  profile.lastTrackId = track.id;
  profile.lastPosition = 0;

  // Historial reciente (máx 40 sin duplicar consecutivamente)
  profile.history = [track.id, ...(profile.history || []).filter((id) => normalizeId(id) !== normalizeId(track.id))].slice(0, 40);
  saveState();

  runtime.recoveryAttempts = 0;
  loadAndPlayTrack(track, 0);
  renderPlayerUI();
  renderAll();
}

function loadAndPlayTrack(track, startSeconds = 0) {
  if (!track || !track.urlAudio) {
    showToast("Esta canción no tiene URL de audio válida.");
    return;
  }

  audio.src = track.urlAudio;
  audio.load();

  const onReady = () => {
    audio.removeEventListener("loadedmetadata", onReady);
    if (startSeconds > 0 && Number.isFinite(audio.duration) && startSeconds < audio.duration) {
      audio.currentTime = startSeconds;
    }
    audio.play().catch(() => {
      // Reproducción iniciada o bloqueada por gesto del usuario
    });
    syncMediaSession(track);
  };

  audio.addEventListener("loadedmetadata", onReady);
  audio.play().catch(() => {});
  syncMediaSession(track);
}

function togglePlayPause() {
  const current = getCurrentTrack();
  if (!current) {
    const catalog = getEffectiveCatalog().filter(isTrackAvailable);
    if (catalog.length === 0) {
      showToast("No hay pistas disponibles para reproducir.");
      return;
    }
    state.queue = catalog.map((t) => t.id);
    playQueueAt(0, "Catálogo Principal");
    return;
  }

  if (!isTrackAvailable(current)) {
    showToast(`"${current.titulo}" no está disponible en Modo Offline.`);
    return;
  }

  if (audio.paused) {
    if (!audio.src) {
      loadAndPlayTrack(current, getActiveProfile().lastPosition || 0);
    } else {
      audio.play().catch(() => {});
    }
  } else {
    audio.pause();
  }
  syncMediaSession(current);
  renderPlayerUI();
}

function playNextTrack(fromEnded = false) {
  if (!Array.isArray(state.queue) || state.queue.length === 0) return;

  if (fromEnded && state.repeatMode === "one") {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }

  if (state.shuffle && state.queue.length > 1) {
    const candidates = state.queue
      .map((id, idx) => ({ id, idx }))
      .filter((item) => item.idx !== state.queueIndex && !runtime.shuffleBag.includes(item.idx));

    if (candidates.length === 0) {
      runtime.shuffleBag = [state.queueIndex];
      const refill = state.queue
        .map((id, idx) => ({ id, idx }))
        .filter((item) => item.idx !== state.queueIndex);
      if (refill.length > 0) {
        const pick = refill[Math.floor(Math.random() * refill.length)];
        runtime.shuffleBag.push(pick.idx);
        playQueueAt(pick.idx);
        return;
      }
    } else {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      runtime.shuffleBag.push(pick.idx);
      playQueueAt(pick.idx);
      return;
    }
  }

  const nextIdx = state.queueIndex + 1;
  if (nextIdx >= state.queue.length) {
    if (state.repeatMode === "queue") {
      playQueueAt(0);
    } else if (!fromEnded) {
      playQueueAt(0);
    } else {
      showToast("Fin de la cola de reproducción.");
    }
    return;
  }

  playQueueAt(nextIdx);
}

function playPrevTrack() {
  if (!Array.isArray(state.queue) || state.queue.length === 0) return;
  if (audio.currentTime > 4) {
    audio.currentTime = 0;
    syncMediaSession(getCurrentTrack());
    return;
  }
  const prevIdx = state.queueIndex - 1;
  if (prevIdx < 0) {
    playQueueAt(state.queue.length - 1);
  } else {
    playQueueAt(prevIdx);
  }
}

function toggleShuffle() {
  state.shuffle = !state.shuffle;
  runtime.shuffleBag = state.queueIndex >= 0 ? [state.queueIndex] : [];
  saveState();
  renderPlayerUI();
  showToast(state.shuffle ? "Modo aleatorio activado" : "Modo aleatorio desactivado");
}

function cycleRepeatMode() {
  const order = ["none", "queue", "one"];
  const next = order[(order.indexOf(state.repeatMode) + 1) % order.length];
  state.repeatMode = next;
  saveState();
  renderPlayerUI();
  const labels = {
    none: "Repetir: desactivado",
    queue: "Repetir: cola completa",
    one: "Repetir: una canción"
  };
  showToast(labels[next]);
}

function startPlaybackWithTracks(tracks, startIndex = 0, contextLabel = "Selección") {
  const playable = tracks.filter((t) => Boolean(t && t.id));
  if (playable.length === 0) {
    showToast("No hay canciones en esta selección.");
    return;
  }
  state.queue = playable.map((t) => t.id);
  runtime.shuffleBag = [];
  playQueueAt(startIndex, contextLabel);
}

function addTrackToQueue(trackId) {
  const id = normalizeId(trackId);
  if (!getTrackById(id)) return;
  if (!Array.isArray(state.queue)) state.queue = [];
  state.queue.push(id);
  if (state.queueIndex < 0) state.queueIndex = 0;
  saveState();
  renderPlayerUI();
  showToast("Agregada a la cola de reproducción.");
}

function removeQueueItem(idx) {
  if (!Array.isArray(state.queue) || idx < 0 || idx >= state.queue.length) return;
  const isCurrent = idx === state.queueIndex;
  state.queue.splice(idx, 1);
  if (idx < state.queueIndex) {
    state.queueIndex--;
  } else if (isCurrent) {
    if (state.queue.length === 0) {
      state.queueIndex = -1;
      audio.pause();
      audio.removeAttribute("src");
    } else {
      playQueueAt(idx % state.queue.length);
      return;
    }
  }
  saveState();
  renderPlayerUI();
}

function clearQueue() {
  state.queue = [];
  state.queueIndex = -1;
  audio.pause();
  audio.removeAttribute("src");
  saveState();
  renderPlayerUI();
  showToast("Cola limpiada.");
}

// Eventos nativos del elemento Audio (streaming bajo demanda + manejo de microcortes)
audio.addEventListener("timeupdate", () => {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  const pct = Math.min(100, Math.max(0, (audio.currentTime / audio.duration) * 100));
  if (DOM.miniProgressFill) DOM.miniProgressFill.style.width = `${pct}%`;
  if (!runtime.isSeeking) {
    if (DOM.fpProgressFill) DOM.fpProgressFill.style.width = `${pct}%`;
    if (DOM.fpProgressThumb) DOM.fpProgressThumb.style.left = `${pct}%`;
    if (DOM.fpProgressTrack) DOM.fpProgressTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
  }
  if (DOM.fpCurrentTime) DOM.fpCurrentTime.textContent = formatTime(audio.currentTime);
  if (DOM.fpDurationTime) DOM.fpDurationTime.textContent = formatTime(audio.duration);

  const profile = getActiveProfile();
  profile.lastPosition = Math.floor(audio.currentTime);
  saveState();
  updateMediaPositionState();
});

audio.addEventListener("loadedmetadata", () => {
  if (DOM.fpDurationTime && Number.isFinite(audio.duration)) {
    DOM.fpDurationTime.textContent = formatTime(audio.duration);
  }
  updateMediaPositionState();
});

audio.addEventListener("play", () => {
  runtime.recoveryAttempts = 0;
  renderPlayerUI();
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
  updateMediaPositionState();
});

audio.addEventListener("pause", () => {
  renderPlayerUI();
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
  updateMediaPositionState();
});

audio.addEventListener("waiting", () => {
  if (navigator.onLine) {
    showToast("Cargando audio / ajustando señal...");
  }
});

audio.addEventListener("stalled", () => {
  if (!navigator.onLine) {
    showToast("Señal interrumpida. Revisa conexión o Modo Offline.");
  }
});

audio.addEventListener("error", () => {
  const current = getCurrentTrack();
  if (!current) return;
  if (navigator.onLine && runtime.recoveryAttempts < 1 && !audio.src.startsWith("blob:")) {
    runtime.recoveryAttempts++;
    const resumePos = audio.currentTime || 0;
    showToast("Microcorte detectado, reintentando streaming...");
    setTimeout(() => loadAndPlayTrack(current, resumePos), 600);
  } else {
    showToast(`Error al reproducir "${current.titulo}".`);
  }
});

audio.addEventListener("ended", () => {
  playNextTrack(true);
});

// Media Session API completa (pantalla bloqueada, Bluetooth y controles de vehículo)
function syncMediaSession(track) {
  if (!("mediaSession" in navigator) || !track) return;
  const artwork = [];
  if (track.urlPortada) {
    artwork.push({ src: track.urlPortada, sizes: "512x512", type: "image/jpeg" });
  }
  artwork.push({ src: "./icon-192.png", sizes: "192x192", type: "image/png" });
  artwork.push({ src: "./icon-512.png", sizes: "512x512", type: "image/png" });

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.titulo || "Sin título",
      artist: track.artista || "Artista desconocido",
      album: track.album || "Álbum general",
      artwork
    });
  } catch {
    // Ignorar en entornos sin soporte completo
  }

  navigator.mediaSession.playbackState = audio.paused ? "paused" : "playing";

  navigator.mediaSession.setActionHandler("play", () => {
    audio.play().catch(() => {});
  });
  navigator.mediaSession.setActionHandler("pause", () => {
    audio.pause();
  });
  navigator.mediaSession.setActionHandler("previoustrack", () => {
    playPrevTrack();
  });
  navigator.mediaSession.setActionHandler("nexttrack", () => {
    playNextTrack(false);
  });
  navigator.mediaSession.setActionHandler("seekto", (details) => {
    if (typeof details.seekTime === "number" && Number.isFinite(details.seekTime)) {
      audio.currentTime = Math.max(0, Math.min(details.seekTime, audio.duration || details.seekTime));
      updateMediaPositionState();
    }
  });

  updateMediaPositionState();
}

function updateMediaPositionState() {
  if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: audio.duration,
      position: Math.min(audio.currentTime || 0, audio.duration),
      playbackRate: audio.playbackRate || 1
    });
  } catch {
    // Ignorar si el navegador rechaza el estado
  }
}

/* ==========================================================================
   Favoritos, Historial, Playlists y Perfiles Independientes
   ========================================================================== */
function isFavorite(trackId) {
  const profile = getActiveProfile();
  const target = normalizeId(trackId);
  return (profile.favorites || []).some((id) => normalizeId(id) === target);
}

function toggleFavorite(trackId) {
  const profile = getActiveProfile();
  const target = normalizeId(trackId);
  if (!target) return;
  const exists = (profile.favorites || []).some((id) => normalizeId(id) === target);
  if (exists) {
    profile.favorites = profile.favorites.filter((id) => normalizeId(id) !== target);
    showToast("Quitada de Me gusta");
  } else {
    profile.favorites = [target, ...(profile.favorites || [])];
    showToast("Agregada a Me gusta");
  }
  saveState();
  renderPlayerUI();
  renderAll();
}

function createPlaylist(name) {
  const clean = String(name || "").trim();
  if (!clean) {
    showToast("Escribe un nombre para la playlist.");
    return null;
  }
  const profile = getActiveProfile();
  const pl = {
    id: "pl_" + Math.random().toString(36).slice(2, 10),
    name: clean,
    trackIds: []
  };
  profile.playlists.push(pl);
  saveState();
  renderAll();
  showToast(`Playlist "${clean}" creada.`);
  return pl;
}

function addTrackToPlaylist(playlistId, trackId) {
  const profile = getActiveProfile();
  const pl = profile.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  const target = normalizeId(trackId);
  if (!pl.trackIds.includes(target)) {
    pl.trackIds.push(target);
    saveState();
    renderAll();
    showToast(`Añadida a "${pl.name}".`);
  } else {
    showToast(`Ya está en "${pl.name}".`);
  }
}

function removeTrackFromPlaylist(playlistId, trackId) {
  const profile = getActiveProfile();
  const pl = profile.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  const target = normalizeId(trackId);
  pl.trackIds = pl.trackIds.filter((id) => normalizeId(id) !== target);
  saveState();
  openPlaylistDetailModal(playlistId);
  renderAll();
  showToast("Canción quitada de la playlist.");
}

/* ==========================================================================
   Edición de Metadatos, Gestión de Catálogo, Portadas, R2 y Exportación
   ========================================================================== */
function openEditTrackModal(trackId) {
  const track = getTrackById(trackId);
  if (!track) return;

  openModal({
    title: "Editar / Renombrar canción",
    bodyHtml: `
      <div class="form-field">
        <label for="edit-track-title">Título</label>
        <input id="edit-track-title" class="form-input" type="text" value="${escapeHtml(track.titulo)}" />
      </div>
      <div class="form-field">
        <label for="edit-track-artist">Artista</label>
        <input id="edit-track-artist" class="form-input" type="text" value="${escapeHtml(track.artista)}" />
      </div>
      <div class="form-field">
        <label for="edit-track-album">Álbum</label>
        <input id="edit-track-album" class="form-input" type="text" value="${escapeHtml(track.album)}" />
      </div>
      <div class="form-field">
        <label for="edit-track-cover">URL de portada (opcional)</label>
        <input id="edit-track-cover" class="form-input" type="url" value="${escapeHtml(track.urlPortada || "")}" placeholder="https://..." />
      </div>
    `,
    footerHtml: `
      <button type="button" id="btn-revert-track" class="btn-ghost-sm">Revertir original</button>
      <button type="button" id="btn-save-track-edit" class="btn-pastel">Guardar cambios</button>
    `,
    onMount: () => {
      document.getElementById("btn-save-track-edit").addEventListener("click", () => {
        const titulo = document.getElementById("edit-track-title").value.trim() || "Sin título";
        const artista = document.getElementById("edit-track-artist").value.trim() || "Artista desconocido";
        const album = document.getElementById("edit-track-album").value.trim() || "Álbum general";
        const urlPortada = document.getElementById("edit-track-cover").value.trim();

        state.editsMap[track.id] = { titulo, artista, album, urlPortada };
        if (urlPortada) {
          state.coversMap[track.id] = urlPortada;
        }
        saveState();
        closeModal();
        renderAll();
        renderPlayerUI();
        if (getCurrentTrack()?.id === track.id) {
          syncMediaSession(getTrackById(track.id));
        }
        showToast("Metadatos guardados.");
      });

      document.getElementById("btn-revert-track").addEventListener("click", () => {
        delete state.editsMap[track.id];
        delete state.coversMap[track.id];
        saveState();
        closeModal();
        renderAll();
        renderPlayerUI();
        showToast("Revertida a datos originales del catálogo.");
      });
    }
  });
}

function openAddTrackModal() {
  openModal({
    title: "Agregar canción manualmente",
    bodyHtml: `
      <div class="form-field">
        <label for="add-track-url">URL o nombre de archivo en R2 *</label>
        <input id="add-track-url" class="form-input" type="text" placeholder="ej. Rock/pista.mp3 o https://..." />
      </div>
      <div class="form-field">
        <label for="add-track-title">Título *</label>
        <input id="add-track-title" class="form-input" type="text" placeholder="Título de la canción" />
      </div>
      <div class="form-field">
        <label for="add-track-artist">Artista</label>
        <input id="add-track-artist" class="form-input" type="text" placeholder="Artista" />
      </div>
      <div class="form-field">
        <label for="add-track-album">Álbum</label>
        <input id="add-track-album" class="form-input" type="text" placeholder="Álbum" />
      </div>
      <div class="form-field">
        <label for="add-track-cover">URL de portada (opcional)</label>
        <input id="add-track-cover" class="form-input" type="url" placeholder="https://..." />
      </div>
    `,
    footerHtml: `<button type="button" id="btn-confirm-add-track" class="btn-pastel">Agregar al catálogo</button>`,
    onMount: () => {
      document.getElementById("btn-confirm-add-track").addEventListener("click", () => {
        const rawUrl = document.getElementById("add-track-url").value.trim();
        const titulo = document.getElementById("add-track-title").value.trim();
        if (!rawUrl || !titulo) {
          showToast("Indica al menos URL/archivo y título.");
          return;
        }
        const artista = document.getElementById("add-track-artist").value.trim() || "Artista desconocido";
        const album = document.getElementById("add-track-album").value.trim() || "Álbum general";
        const urlPortada = document.getElementById("add-track-cover").value.trim();
        const id = "custom_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);

        const newTrack = {
          id,
          titulo,
          artista,
          album,
          urlAudio: resolveAudioUrl(rawUrl),
          urlPortada
        };

        state.addedTracks.push(newTrack);
        state.removedIds = (state.removedIds || []).filter((rid) => normalizeId(rid) !== id);
        if (urlPortada) {
          state.coversMap[id] = urlPortada;
        }
        reconcileR2DeleteQueue();
        saveState();
        closeModal();
        renderAll();
        showToast(`"${titulo}" agregada.`);
      });
    }
  });
}

function removeTrackFromCatalog(trackId, { markForR2Delete = false } = {}) {
  const track = getTrackById(trackId);
  if (!track) return;
  const id = normalizeId(track.id);

  // Quitar de addedTracks si era agregada manualmente, o añadir a removedIds
  state.addedTracks = (state.addedTracks || []).filter((t) => normalizeId(t.id) !== id);
  if (!(state.removedIds || []).map(normalizeId).includes(id)) {
    state.removedIds.push(id);
  }

  // Quitar de colas activas
  state.queue = (state.queue || []).filter((qid) => normalizeId(qid) !== id);

  if (markForR2Delete) {
    const key = extractR2Key(track.urlAudio);
    if (key) {
      const exists = (state.r2DeleteQueue || []).some((item) => item.key === key);
      if (!exists) {
        state.r2DeleteQueue.push({
          id,
          key,
          urlAudio: track.urlAudio,
          titulo: track.titulo,
          artista: track.artista,
          markedAt: new Date().toISOString()
        });
      }
    }
  }

  reconcileR2DeleteQueue();
  saveState();
  renderAll();
  renderPlayerUI();
  showToast(
    markForR2Delete
      ? `Quitada y marcada para borrar de R2: ${track.titulo}`
      : `Quitada del catálogo: ${track.titulo}`
  );
}

function mergeExternalCatalogJson(jsonArray) {
  if (!Array.isArray(jsonArray)) {
    showToast("El archivo JSON de fusión debe ser un arreglo de canciones.");
    return;
  }

  const catalog = getEffectiveCatalog();
  const removedSet = new Set((state.removedIds || []).map(normalizeId));
  const existingIds = new Set(catalog.map((t) => normalizeId(t.id)));
  const existingUrls = new Set(catalog.map((t) => resolveAudioUrl(t.urlAudio).toLowerCase()));

  let addedCount = 0;

  for (const item of jsonArray) {
    if (!item || typeof item !== "object") continue;
    const id = normalizeId(item.id || "imp_" + Math.random().toString(36).slice(2, 9));
    const normUrl = resolveAudioUrl(item.urlAudio || "").toLowerCase();

    if (!id || removedSet.has(id)) continue;
    if (existingIds.has(id) || (normUrl && existingUrls.has(normUrl))) continue;

    existingIds.add(id);
    if (normUrl) existingUrls.add(normUrl);

    state.addedTracks.push({
      ...item,
      id,
      titulo: String(item.titulo || "Sin título"),
      artista: String(item.artista || "Artista desconocido"),
      album: String(item.album || "Álbum general"),
      urlAudio: resolveAudioUrl(item.urlAudio || ""),
      urlPortada: String(item.urlPortada || "")
    });
    addedCount++;
  }

  reconcileR2DeleteQueue();
  saveState();
  renderAll();
  showToast(`Fusión completada: ${addedCount} canciones nuevas añadidas.`);
}

function exportUpdatedCatalogJson() {
  const catalog = getEffectiveCatalog();
  const exportData = catalog.map((track) => {
    const clean = { ...track };
    // Asegurar que urlPortada respete coversMap si no estaba en edit
    if (!clean.urlPortada && state.coversMap[clean.id]) {
      clean.urlPortada = state.coversMap[clean.id];
    }
    return clean;
  });

  downloadJsonFile("canciones.json", exportData);
  showToast("Exportado canciones.json actualizado.");
}

function exportCoversMapJson() {
  const mapObj = {};
  for (const [id, url] of Object.entries(state.coversMap || {})) {
    if (url && String(url).trim() !== "") {
      mapObj[normalizeId(id)] = String(url).trim();
    }
  }
  downloadJsonFile("portadas.json", mapObj);
  showToast("Exportado portadas.json.");
}

function exportR2DeleteQueueJson() {
  reconcileR2DeleteQueue();
  saveState();
  downloadJsonFile("borrar_r2.json", state.r2DeleteQueue || []);
  showToast(`Exportado borrar_r2.json (${(state.r2DeleteQueue || []).length} elementos).`);
}

function downloadJsonFile(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ==========================================================================
   Perfiles de Usuario y Respaldo / Portabilidad JSON
   ========================================================================== */
function openProfilesModal() {
  ensureValidProfile();
  const listHtml = state.profiles
    .map((p) => {
      const isActive = p.id === state.activeProfileId;
      return `
        <div class="menu-action-item" style="justify-content:space-between;gap:8px;">
          <button type="button" data-switch-profile="${p.id}" style="flex:1;text-align:left;font-weight:700;">
            ${escapeHtml(p.name)} ${isActive ? '<span class="offline-badge-dot">Activo</span>' : ""}
          </button>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn-ghost-sm" data-rename-profile="${p.id}">Renombrar</button>
            <button type="button" class="btn-danger-sm" data-delete-profile="${p.id}">Eliminar</button>
          </div>
        </div>
      `;
    })
    .join("");

  openModal({
    title: "Perfiles de usuario",
    bodyHtml: `
      <p class="muted-meta" style="margin:0;">Cada perfil conserva sus propias playlists, favoritos e historial sin pedir PIN.</p>
      <div class="menu-action-list">${listHtml}</div>
      <div class="form-field" style="margin-top:8px;">
        <label for="new-profile-name">Nuevo perfil</label>
        <div style="display:flex;gap:8px;">
          <input id="new-profile-name" class="form-input" type="text" placeholder="Nombre del perfil..." />
          <button type="button" id="btn-add-profile" class="btn-pastel">Crear</button>
        </div>
      </div>
    `,
    footerHtml: `<button type="button" id="btn-close-profiles" class="btn-secondary">Listo</button>`,
    onMount: () => {
      document.getElementById("btn-close-profiles").addEventListener("click", closeModal);

      document.getElementById("btn-add-profile").addEventListener("click", () => {
        const name = document.getElementById("new-profile-name").value.trim();
        if (!name) return showToast("Escribe un nombre de perfil.");
        const created = createDefaultProfile(name);
        state.profiles.push(created);
        state.activeProfileId = created.id;
        saveState();
        renderAll();
        openProfilesModal();
        showToast(`Perfil "${name}" activado.`);
      });

      DOM.modalBody.querySelectorAll("[data-switch-profile]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.activeProfileId = btn.dataset.switchProfile;
          saveState();
          renderAll();
          closeModal();
          showToast(`Cambiado a ${getActiveProfile().name}`);
        });
      });

      DOM.modalBody.querySelectorAll("[data-rename-profile]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const prof = state.profiles.find((p) => p.id === btn.dataset.renameProfile);
          if (!prof) return;
          const nextName = prompt("Nuevo nombre del perfil:", prof.name);
          if (nextName && nextName.trim()) {
            prof.name = nextName.trim();
            saveState();
            renderAll();
            openProfilesModal();
            showToast("Nombre de perfil actualizado.");
          }
        });
      });

      DOM.modalBody.querySelectorAll("[data-delete-profile]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.deleteProfile;
          state.profiles = state.profiles.filter((p) => p.id !== id);
          if (state.profiles.length === 0) {
            const base = createDefaultProfile("Perfil Principal");
            state.profiles = [base];
            state.activeProfileId = base.id;
          } else if (state.activeProfileId === id) {
            state.activeProfileId = state.profiles[0].id;
          }
          saveState();
          renderAll();
          openProfilesModal();
          showToast("Perfil eliminado.");
        });
      });
    }
  });
}

function openBackupModal() {
  openModal({
    title: "Respaldo y portabilidad JSON",
    bodyHtml: `
      <p class="muted-meta" style="margin:0;">
        Exporta o importa el estado completo (perfiles, playlists, favoritos, historial, ediciones y catálogo local)
        para moverlo entre dispositivos o protegerlo ante limpieza del navegador.
      </p>
      <div class="studio-actions-grid">
        <button type="button" id="btn-export-full-backup" class="btn-pastel">Exportar respaldo JSON</button>
        <button type="button" id="btn-import-full-backup" class="btn-secondary">Importar respaldo JSON</button>
      </div>
    `,
    footerHtml: `<button type="button" id="btn-close-backup" class="btn-secondary">Cerrar</button>`,
    onMount: () => {
      document.getElementById("btn-close-backup").addEventListener("click", closeModal);
      document.getElementById("btn-export-full-backup").addEventListener("click", () => {
        downloadJsonFile("r2-music-respaldo.json", {
          exportedAt: new Date().toISOString(),
          state,
          baseCatalog: runtime.baseCatalog
        });
        showToast("Respaldo completo descargado.");
      });
      document.getElementById("btn-import-full-backup").addEventListener("click", () => {
        DOM.fileImportBackup.click();
      });
    }
  });
}

function openStudioModal() {
  reconcileR2DeleteQueue();
  saveState();
  const { editedCount, addedCount, removedCount, r2DeleteCount } = getPendingChangesSummary();

  const r2QueueHtml =
    r2DeleteCount === 0
      ? `<p class="muted-meta" style="margin:0;">No hay keys pendientes de borrar en R2.</p>`
      : `
        <div class="menu-action-list">
          ${state.r2DeleteQueue
            .map(
              (item) => `
              <div class="menu-action-item" style="font-size:0.8rem;">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(item.key)}</span>
                <button type="button" class="btn-text-xs" data-unmark-r2="${escapeHtml(item.key)}">Quitar</button>
              </div>
            `
            )
            .join("")}
        </div>
      `;

  openModal({
    title: "Catálogo, portadas y borrado R2",
    bodyHtml: `
      <div class="studio-summary-box">
        <strong>Cambios en catálogo:</strong> ${editedCount} editadas · ${addedCount} agregadas · ${removedCount} quitadas<br />
        <strong>Pendientes para borrar en R2:</strong> ${r2DeleteCount}
      </div>

      <div class="studio-actions-grid">
        <button type="button" id="st-btn-add-track" class="btn-secondary">+ Agregar canción</button>
        <button type="button" id="st-btn-merge-json" class="btn-secondary">Fusionar JSON</button>
        <button type="button" id="st-btn-import-covers" class="btn-secondary">Cargar portadas.json</button>
        <button type="button" id="st-btn-export-covers" class="btn-secondary">Exportar portadas.json</button>
        <button type="button" id="st-btn-export-r2" class="btn-secondary">Exportar borrar_r2.json</button>
        <button type="button" id="st-btn-clear-r2" class="btn-ghost-sm">Limpiar pendientes R2</button>
      </div>

      <div>
        <strong style="display:block;font-size:0.84rem;margin-bottom:8px;">Pendientes para borrar en R2</strong>
        ${r2QueueHtml}
      </div>
    `,
    footerHtml: `
      <button type="button" id="st-btn-export-catalog" class="btn-pastel">Exportar canciones.json</button>
    `,
    onMount: () => {
      document.getElementById("st-btn-add-track").addEventListener("click", () => {
        closeModal();
        openAddTrackModal();
      });
      document.getElementById("st-btn-merge-json").addEventListener("click", () => {
        DOM.fileImportMerge.click();
      });
      document.getElementById("st-btn-import-covers").addEventListener("click", () => {
        DOM.fileImportCovers.click();
      });
      document.getElementById("st-btn-export-covers").addEventListener("click", exportCoversMapJson);
      document.getElementById("st-btn-export-r2").addEventListener("click", exportR2DeleteQueueJson);
      document.getElementById("st-btn-clear-r2").addEventListener("click", () => {
        state.r2DeleteQueue = [];
        saveState();
        openStudioModal();
        showToast("Lista de pendientes de R2 limpiada.");
      });
      document.getElementById("st-btn-export-catalog").addEventListener("click", exportUpdatedCatalogJson);

      DOM.modalBody.querySelectorAll("[data-unmark-r2]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const key = btn.dataset.unmarkR2;
          state.r2DeleteQueue = (state.r2DeleteQueue || []).filter((item) => item.key !== key);
          saveState();
          openStudioModal();
        });
      });
    }
  });
}

function openTrackOptionsModal(trackId) {
  const track = getTrackById(trackId);
  if (!track) return;
  const profile = getActiveProfile();
  const isCached = runtime.cachedAudioIds.has(normalizeId(track.id));
  const fav = isFavorite(track.id);

  const playlistButtons = (profile.playlists || [])
    .map(
      (pl) => `
      <button type="button" class="menu-action-item" data-add-to-pl="${pl.id}">
        <span>Añadir a playlist: ${escapeHtml(pl.name)}</span>
        <span>+</span>
      </button>
    `
    )
    .join("");

  openModal({
    title: track.titulo,
    bodyHtml: `
      <p class="muted-meta" style="margin:0;">${escapeHtml(track.artista)} · ${escapeHtml(track.album)}</p>
      <div class="menu-action-list">
        <button type="button" class="menu-action-item" id="opt-play-now">Reproducir ahora</button>
        <button type="button" class="menu-action-item" id="opt-add-queue">Agregar a la cola</button>
        <button type="button" class="menu-action-item" id="opt-toggle-fav">${fav ? "Quitar de Me gusta" : "Agregar a Me gusta"}</button>
        <button type="button" class="menu-action-item" id="opt-download-offline">${isCached ? "Ya descargada offline (Re-descargar)" : "Descargar offline"}</button>
        <button type="button" class="menu-action-item" id="opt-edit-track">Editar / Renombrar</button>
        ${playlistButtons}
        <button type="button" class="menu-action-item" id="opt-new-playlist-with-track">+ Nueva playlist con esta canción</button>
        <button type="button" class="menu-action-item is-danger" id="opt-remove-catalog">Quitar del catálogo</button>
        <button type="button" class="menu-action-item is-danger" id="opt-remove-and-r2">Quitar y marcar para borrar de R2</button>
      </div>
    `,
    footerHtml: `<button type="button" id="opt-close" class="btn-secondary">Cerrar</button>`,
    onMount: () => {
      document.getElementById("opt-close").addEventListener("click", closeModal);
      document.getElementById("opt-play-now").addEventListener("click", () => {
        closeModal();
        startPlaybackWithTracks([track], 0, track.titulo);
      });
      document.getElementById("opt-add-queue").addEventListener("click", () => {
        closeModal();
        addTrackToQueue(track.id);
      });
      document.getElementById("opt-toggle-fav").addEventListener("click", () => {
        closeModal();
        toggleFavorite(track.id);
      });
      document.getElementById("opt-download-offline").addEventListener("click", () => {
        closeModal();
        downloadTrackOffline(track);
      });
      document.getElementById("opt-edit-track").addEventListener("click", () => {
        closeModal();
        openEditTrackModal(track.id);
      });
      document.getElementById("opt-new-playlist-with-track").addEventListener("click", () => {
        closeModal();
        const name = prompt("Nombre de la nueva playlist:");
        if (name) {
          const pl = createPlaylist(name);
          if (pl) addTrackToPlaylist(pl.id, track.id);
        }
      });
      DOM.modalBody.querySelectorAll("[data-add-to-pl]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const plId = btn.dataset.addToPl;
          closeModal();
          addTrackToPlaylist(plId, track.id);
        });
      });
      document.getElementById("opt-remove-catalog").addEventListener("click", () => {
        closeModal();
        removeTrackFromCatalog(track.id, { markForR2Delete: false });
      });
      document.getElementById("opt-remove-and-r2").addEventListener("click", () => {
        closeModal();
        removeTrackFromCatalog(track.id, { markForR2Delete: true });
      });
    }
  });
}

function openArtistOrAlbumDetailModal(type, name) {
  const catalog = getEffectiveCatalog();
  const tracks =
    type === "artist"
      ? catalog.filter((t) => t.artista === name)
      : catalog.filter((t) => t.album === name);

  const listWrap = document.createElement("div");
  listWrap.className = "track-list";
  tracks.forEach((t, idx) => {
    listWrap.appendChild(createTrackRowElement(t, () => startPlaybackWithTracks(tracks, idx, name)));
  });

  openModal({
    title: name,
    bodyHtml: `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span class="muted-meta">${type === "artist" ? "Artista" : "Álbum"} · ${tracks.length} canciones</span>
        <div style="display:flex;gap:8px;">
          <button type="button" id="detail-play-all" class="btn-pastel">Reproducir</button>
          <button type="button" id="detail-shuffle-all" class="btn-secondary">Aleatorio</button>
        </div>
      </div>
    `,
    footerHtml: `<button type="button" id="detail-close" class="btn-secondary">Cerrar</button>`,
    onMount: () => {
      DOM.modalBody.appendChild(listWrap);
      document.getElementById("detail-close").addEventListener("click", closeModal);
      document.getElementById("detail-play-all").addEventListener("click", () => {
        closeModal();
        startPlaybackWithTracks(tracks, 0, name);
      });
      document.getElementById("detail-shuffle-all").addEventListener("click", () => {
        closeModal();
        const shuffled = [...tracks].sort(() => Math.random() - 0.5);
        startPlaybackWithTracks(shuffled, 0, `${name} (Aleatorio)`);
      });
    }
  });
}

function openPlaylistDetailModal(playlistId) {
  const profile = getActiveProfile();
  const pl = profile.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  const tracks = (pl.trackIds || []).map(getTrackById).filter(Boolean);

  const listWrap = document.createElement("div");
  listWrap.className = "track-list";
  if (tracks.length === 0) {
    listWrap.innerHTML = `<p class="muted-meta">Esta playlist aún no tiene canciones.</p>`;
  } else {
    tracks.forEach((t, idx) => {
      const row = createTrackRowElement(t, () => startPlaybackWithTracks(tracks, idx, pl.name), {
        extraActionLabel: "Quitar",
        onExtraAction: () => removeTrackFromPlaylist(pl.id, t.id)
      });
      listWrap.appendChild(row);
    });
  }

  openModal({
    title: pl.name,
    bodyHtml: `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <span class="muted-meta">Playlist · ${tracks.length} canciones</span>
        <button type="button" id="pl-play-all" class="btn-pastel">Reproducir playlist</button>
      </div>
    `,
    footerHtml: `
      <button type="button" id="pl-delete-btn" class="btn-danger-sm">Eliminar playlist</button>
      <button type="button" id="pl-close-btn" class="btn-secondary">Cerrar</button>
    `,
    onMount: () => {
      DOM.modalBody.appendChild(listWrap);
      document.getElementById("pl-close-btn").addEventListener("click", closeModal);
      document.getElementById("pl-play-all").addEventListener("click", () => {
        closeModal();
        startPlaybackWithTracks(tracks, 0, pl.name);
      });
      document.getElementById("pl-delete-btn").addEventListener("click", () => {
        profile.playlists = profile.playlists.filter((item) => item.id !== pl.id);
        saveState();
        closeModal();
        renderAll();
        showToast("Playlist eliminada.");
      });
    }
  });
}

function openModal({ title, bodyHtml, footerHtml, onMount }) {
  DOM.modalTitle.textContent = title;
  DOM.modalBody.innerHTML = bodyHtml || "";
  DOM.modalFooter.innerHTML = footerHtml || "";
  DOM.modalBackdrop.classList.remove("is-hidden");
  if (typeof onMount === "function") onMount();
}

function closeModal() {
  DOM.modalBackdrop.classList.add("is-hidden");
}

/* ==========================================================================
   Renderizado de Vistas y Reproductores
   ========================================================================== */
function setActiveView(viewName) {
  runtime.currentView = viewName;
  for (const [key, el] of Object.entries(DOM.views)) {
    if (el) el.classList.toggle("is-active", key === viewName);
  }
  DOM.navButtons.forEach((b) => b.classList.toggle("is-active", b.dataset.view === viewName));
  DOM.bottomNavButtons.forEach((b) => b.classList.toggle("is-active", b.dataset.view === viewName));
  renderAll();
}

function createTrackRowElement(track, onPlay, opts = {}) {
  const current = getCurrentTrack();
  const isPlaying = current && normalizeId(current.id) === normalizeId(track.id);
  const isCached = runtime.cachedAudioIds.has(normalizeId(track.id));
  const available = isTrackAvailable(track);

  const row = document.createElement("div");
  row.className = `track-row ${isPlaying ? "is-playing" : ""} ${!available ? "is-unavailable" : ""}`;

  const mainBtn = document.createElement("button");
  mainBtn.type = "button";
  mainBtn.className = "track-row-main";
  mainBtn.addEventListener("click", onPlay);

  const coverBox = document.createElement("div");
  coverBox.className = "cover-box cover-box--md";
  renderCoverElement(coverBox, track, "md");

  const meta = document.createElement("div");
  meta.className = "track-row-meta";

  const titleEl = document.createElement("div");
  titleEl.className = "track-row-title";
  titleEl.textContent = track.titulo;

  const subEl = document.createElement("div");
  subEl.className = "track-row-sub";
  const badgeHtml = isCached ? `<span class="offline-badge-dot">Offline</span>` : "";
  const lockedHtml = !available ? `<span class="offline-badge-dot">No descargada</span>` : "";
  subEl.innerHTML = `${badgeHtml}${lockedHtml}<span>${escapeHtml(track.artista)} · ${escapeHtml(track.album)}</span>`;

  meta.appendChild(titleEl);
  meta.appendChild(subEl);
  mainBtn.appendChild(coverBox);
  mainBtn.appendChild(meta);

  const actions = document.createElement("div");
  actions.className = "track-row-actions";

  if (opts.extraActionLabel && typeof opts.onExtraAction === "function") {
    const extraBtn = document.createElement("button");
    extraBtn.type = "button";
    extraBtn.className = "btn-text-xs";
    extraBtn.textContent = opts.extraActionLabel;
    extraBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      opts.onExtraAction();
    });
    actions.appendChild(extraBtn);
  }

  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "icon-btn";
  moreBtn.setAttribute("aria-label", `Opciones de ${track.titulo}`);
  moreBtn.innerHTML = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
      <circle cx="5" cy="12" r="2" />
      <circle cx="12" cy="12" r="2" />
      <circle cx="19" cy="12" r="2" />
    </svg>
  `;
  moreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openTrackOptionsModal(track.id);
  });
  actions.appendChild(moreBtn);

  row.appendChild(mainBtn);
  row.appendChild(actions);
  return row;
}

function renderHomeView() {
  const catalog = getEffectiveCatalog();
  const profile = getActiveProfile();

  if (DOM.catalogStatsLabel) {
    DOM.catalogStatsLabel.textContent = `${catalog.length} pistas · ${runtime.cachedAudioIds.size} offline`;
  }

  // Escuchado recientemente
  if (DOM.recentTracksGrid) {
    DOM.recentTracksGrid.innerHTML = "";
    const recentTracks = (profile.history || [])
      .map(getTrackById)
      .filter(Boolean)
      .slice(0, 6);

    const listToShow = recentTracks.length > 0 ? recentTracks : catalog.slice(0, 6);
    if (listToShow.length === 0) {
      DOM.recentTracksGrid.innerHTML = `<p class="muted-meta">No hay pistas disponibles aún.</p>`;
    } else {
      listToShow.forEach((t, idx) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "quick-card";
        const cover = document.createElement("div");
        cover.className = "cover-box cover-box--sm";
        renderCoverElement(cover, t, "sm");

        const txt = document.createElement("div");
        txt.className = "quick-card-text";
        txt.innerHTML = `
          <div class="quick-card-title">${escapeHtml(t.titulo)}</div>
          <div class="quick-card-sub">${escapeHtml(t.artista)}</div>
        `;
        card.appendChild(cover);
        card.appendChild(txt);
        card.addEventListener("click", () => startPlaybackWithTracks(listToShow, idx, "Recientes"));
        DOM.recentTracksGrid.appendChild(card);
      });
    }
  }

  // Artistas agrupados dinámicamente
  const artistsMap = new Map();
  const albumsMap = new Map();
  for (const track of catalog) {
    const a = track.artista || "Artista desconocido";
    if (!artistsMap.has(a)) artistsMap.set(a, []);
    artistsMap.get(a).push(track);

    const al = track.album || "Álbum general";
    if (!albumsMap.has(al)) albumsMap.set(al, []);
    albumsMap.get(al).push(track);
  }

  if (DOM.homeArtistsRow) {
    DOM.homeArtistsRow.innerHTML = "";
    for (const [artistName, tracks] of artistsMap.entries()) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "media-tile";
      const cov = document.createElement("div");
      cov.className = "cover-box cover-box--card";
      renderCoverElement(cov, tracks[0] || artistName, "card");
      tile.appendChild(cov);
      tile.innerHTML += `
        <div class="media-tile-title">${escapeHtml(artistName)}</div>
        <div class="media-tile-sub">${tracks.length} ${tracks.length === 1 ? "canción" : "canciones"}</div>
      `;
      tile.prepend(cov);
      tile.addEventListener("click", () => openArtistOrAlbumDetailModal("artist", artistName));
      DOM.homeArtistsRow.appendChild(tile);
    }
  }

  if (DOM.homeAlbumsRow) {
    DOM.homeAlbumsRow.innerHTML = "";
    for (const [albumName, tracks] of albumsMap.entries()) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "media-tile";
      const cov = document.createElement("div");
      cov.className = "cover-box cover-box--card";
      renderCoverElement(cov, tracks[0] || albumName, "card");
      tile.innerHTML = `
        <div class="media-tile-title">${escapeHtml(albumName)}</div>
        <div class="media-tile-sub">${escapeHtml(tracks[0]?.artista || "Álbum")}</div>
      `;
      tile.prepend(cov);
      tile.addEventListener("click", () => openArtistOrAlbumDetailModal("album", albumName));
      DOM.homeAlbumsRow.appendChild(tile);
    }
  }

  if (DOM.homeAllTracksList) {
    DOM.homeAllTracksList.innerHTML = "";
    catalog.forEach((track, idx) => {
      DOM.homeAllTracksList.appendChild(
        createTrackRowElement(track, () => startPlaybackWithTracks(catalog, idx, "Todas las canciones"))
      );
    });
  }
}

function renderSearchView() {
  if (!DOM.searchResultsContainer) return;
  const q = (DOM.searchInput?.value || "").trim().toLowerCase();
  if (DOM.btnClearSearch) DOM.btnClearSearch.classList.toggle("is-hidden", q.length === 0);

  let catalog = getEffectiveCatalog();
  if (runtime.searchFilter === "offline") {
    catalog = catalog.filter((t) => runtime.cachedAudioIds.has(normalizeId(t.id)));
  }

  const matchingTracks = catalog.filter((t) => {
    if (!q) return true;
    return (
      (t.titulo || "").toLowerCase().includes(q) ||
      (t.artista || "").toLowerCase().includes(q) ||
      (t.album || "").toLowerCase().includes(q)
    );
  });

  const matchingArtists = Array.from(new Set(matchingTracks.map((t) => t.artista).filter(Boolean)));
  const matchingAlbums = Array.from(new Set(matchingTracks.map((t) => t.album).filter(Boolean)));

  DOM.searchResultsContainer.innerHTML = "";

  if ((runtime.searchFilter === "all" || runtime.searchFilter === "artists") && matchingArtists.length > 0) {
    const sec = document.createElement("div");
    sec.className = "content-block";
    sec.innerHTML = `<div class="section-heading-row"><h2>Artistas</h2></div><div class="horizontal-cards-row"></div>`;
    const row = sec.querySelector(".horizontal-cards-row");
    matchingArtists.forEach((artist) => {
      const firstTrack = catalog.find((t) => t.artista === artist);
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "media-tile";
      const cov = document.createElement("div");
      cov.className = "cover-box cover-box--card";
      renderCoverElement(cov, firstTrack || artist, "card");
      tile.innerHTML = `<div class="media-tile-title">${escapeHtml(artist)}</div><div class="media-tile-sub">Artista</div>`;
      tile.prepend(cov);
      tile.addEventListener("click", () => openArtistOrAlbumDetailModal("artist", artist));
      row.appendChild(tile);
    });
    DOM.searchResultsContainer.appendChild(sec);
  }

  if ((runtime.searchFilter === "all" || runtime.searchFilter === "albums") && matchingAlbums.length > 0) {
    const sec = document.createElement("div");
    sec.className = "content-block";
    sec.innerHTML = `<div class="section-heading-row"><h2>Álbumes</h2></div><div class="horizontal-cards-row"></div>`;
    const row = sec.querySelector(".horizontal-cards-row");
    matchingAlbums.forEach((album) => {
      const firstTrack = catalog.find((t) => t.album === album);
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "media-tile";
      const cov = document.createElement("div");
      cov.className = "cover-box cover-box--card";
      renderCoverElement(cov, firstTrack || album, "card");
      tile.innerHTML = `<div class="media-tile-title">${escapeHtml(album)}</div><div class="media-tile-sub">Álbum</div>`;
      tile.prepend(cov);
      tile.addEventListener("click", () => openArtistOrAlbumDetailModal("album", album));
      row.appendChild(tile);
    });
    DOM.searchResultsContainer.appendChild(sec);
  }

  if (runtime.searchFilter !== "artists" && runtime.searchFilter !== "albums") {
    const sec = document.createElement("div");
    sec.className = "content-block";
    sec.innerHTML = `<div class="section-heading-row"><h2>Canciones (${matchingTracks.length})</h2></div><div class="track-list"></div>`;
    const list = sec.querySelector(".track-list");
    if (matchingTracks.length === 0) {
      list.innerHTML = `<p class="muted-meta">No se encontraron resultados.</p>`;
    } else {
      matchingTracks.forEach((t, idx) => {
        list.appendChild(createTrackRowElement(t, () => startPlaybackWithTracks(matchingTracks, idx, "Búsqueda")));
      });
    }
    DOM.searchResultsContainer.appendChild(sec);
  }
}

function renderLibraryView() {
  const profile = getActiveProfile();
  if (DOM.libraryProfileEyebrow) {
    DOM.libraryProfileEyebrow.textContent = `PERFIL: ${profile.name.toUpperCase()}`;
  }
  if (!DOM.libraryTabContent) return;
  DOM.libraryTabContent.innerHTML = "";

  if (runtime.libraryTab === "playlists") {
    if (!profile.playlists || profile.playlists.length === 0) {
      DOM.libraryTabContent.innerHTML = `<p class="muted-meta">No tienes playlists creadas aún.</p>`;
      return;
    }
    const list = document.createElement("div");
    list.className = "track-list";
    profile.playlists.forEach((pl) => {
      const count = (pl.trackIds || []).map(getTrackById).filter(Boolean).length;
      const row = document.createElement("div");
      row.className = "track-row";
      row.innerHTML = `
        <button type="button" class="track-row-main">
          <div class="cover-box cover-box--md"><div class="cover-fallback">${escapeHtml(getInitials(pl.name))}</div></div>
          <div class="track-row-meta">
            <div class="track-row-title">${escapeHtml(pl.name)}</div>
            <div class="track-row-sub">${count} ${count === 1 ? "canción" : "canciones"}</div>
          </div>
        </button>
      `;
      row.querySelector(".track-row-main").addEventListener("click", () => openPlaylistDetailModal(pl.id));
      list.appendChild(row);
    });
    DOM.libraryTabContent.appendChild(list);
    return;
  }

  if (runtime.libraryTab === "favorites") {
    const favTracks = (profile.favorites || []).map(getTrackById).filter(Boolean);
    if (favTracks.length === 0) {
      DOM.libraryTabContent.innerHTML = `<p class="muted-meta">Aún no tienes canciones en Me gusta.</p>`;
      return;
    }
    const list = document.createElement("div");
    list.className = "track-list";
    favTracks.forEach((t, idx) => {
      list.appendChild(createTrackRowElement(t, () => startPlaybackWithTracks(favTracks, idx, "Me gusta")));
    });
    DOM.libraryTabContent.appendChild(list);
    return;
  }

  if (runtime.libraryTab === "artists") {
    const catalog = getEffectiveCatalog();
    const artists = Array.from(new Set(catalog.map((t) => t.artista).filter(Boolean)));
    const row = document.createElement("div");
    row.className = "horizontal-cards-row";
    artists.forEach((artist) => {
      const firstTrack = catalog.find((t) => t.artista === artist);
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "media-tile";
      const cov = document.createElement("div");
      cov.className = "cover-box cover-box--card";
      renderCoverElement(cov, firstTrack || artist, "card");
      tile.innerHTML = `<div class="media-tile-title">${escapeHtml(artist)}</div><div class="media-tile-sub">Artista</div>`;
      tile.prepend(cov);
      tile.addEventListener("click", () => openArtistOrAlbumDetailModal("artist", artist));
      row.appendChild(tile);
    });
    DOM.libraryTabContent.appendChild(row);
    return;
  }

  if (runtime.libraryTab === "albums") {
    const catalog = getEffectiveCatalog();
    const albums = Array.from(new Set(catalog.map((t) => t.album).filter(Boolean)));
    const row = document.createElement("div");
    row.className = "horizontal-cards-row";
    albums.forEach((album) => {
      const firstTrack = catalog.find((t) => t.album === album);
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "media-tile";
      const cov = document.createElement("div");
      cov.className = "cover-box cover-box--card";
      renderCoverElement(cov, firstTrack || album, "card");
      tile.innerHTML = `<div class="media-tile-title">${escapeHtml(album)}</div><div class="media-tile-sub">Álbum</div>`;
      tile.prepend(cov);
      tile.addEventListener("click", () => openArtistOrAlbumDetailModal("album", album));
      row.appendChild(tile);
    });
    DOM.libraryTabContent.appendChild(row);
    return;
  }

  if (runtime.libraryTab === "history") {
    const histTracks = (profile.history || []).map(getTrackById).filter(Boolean);
    if (histTracks.length === 0) {
      DOM.libraryTabContent.innerHTML = `<p class="muted-meta">Tu historial reciente está vacío.</p>`;
      return;
    }
    const list = document.createElement("div");
    list.className = "track-list";
    histTracks.forEach((t, idx) => {
      list.appendChild(createTrackRowElement(t, () => startPlaybackWithTracks(histTracks, idx, "Historial")));
    });
    DOM.libraryTabContent.appendChild(list);
  }
}

function renderSidebarAndHeader() {
  const profile = getActiveProfile();
  const initials = getInitials(profile.name);

  if (DOM.topbarProfileAvatar) DOM.topbarProfileAvatar.textContent = initials;
  if (DOM.topbarProfileName) DOM.topbarProfileName.textContent = profile.name;
  if (DOM.sidebarProfileAvatar) DOM.sidebarProfileAvatar.textContent = initials;
  if (DOM.sidebarProfileName) DOM.sidebarProfileName.textContent = profile.name;
  if (DOM.offlineModeToggle) DOM.offlineModeToggle.checked = Boolean(state.offlineMode);

  if (DOM.networkStatusPill) {
    const online = navigator.onLine;
    DOM.networkStatusPill.textContent = state.offlineMode ? "Modo Offline" : online ? "Online" : "Sin red";
    DOM.networkStatusPill.classList.toggle("is-offline", state.offlineMode || !online);
  }

  if (DOM.sidebarPlaylistsList) {
    DOM.sidebarPlaylistsList.innerHTML = "";
    (profile.playlists || []).forEach((pl) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sidebar-playlist-btn";
      btn.textContent = pl.name;
      btn.addEventListener("click", () => {
        setActiveView("library");
        openPlaylistDetailModal(pl.id);
      });
      li.appendChild(btn);
      DOM.sidebarPlaylistsList.appendChild(li);
    });
  }

  updateChangeIndicators();
}

function renderPlayerUI() {
  const track = getCurrentTrack();
  const isPlaying = !audio.paused && Boolean(track);

  if (!track) {
    DOM.miniPlayer?.classList.add("is-hidden");
    return;
  }

  DOM.miniPlayer?.classList.remove("is-hidden");
  if (DOM.miniTitle) DOM.miniTitle.textContent = track.titulo;
  if (DOM.miniArtist) DOM.miniArtist.textContent = track.artista;
  renderCoverElement(DOM.miniCoverBox, track, "sm");

  const fav = isFavorite(track.id);
  DOM.miniBtnLike?.classList.toggle("is-active", fav);
  DOM.fpBtnLike?.classList.toggle("is-active", fav);

  const playPath = "M8 5.5v13l11-6.5-11-6.5z";
  const pausePath = "M6 5h4v14H6V5zm8 0h4v14h-4V5z";
  if (DOM.miniPlayIcon) DOM.miniPlayIcon.innerHTML = `<path d="${isPlaying ? pausePath : playPath}" />`;
  if (DOM.fpPlayIcon) DOM.fpPlayIcon.innerHTML = `<path d="${isPlaying ? pausePath : playPath}" />`;

  // Full Player
  if (DOM.fpContextLabel) DOM.fpContextLabel.textContent = state.currentContextLabel || "Catálogo Principal";
  if (DOM.fpTitle) DOM.fpTitle.textContent = track.titulo;
  if (DOM.fpArtist) DOM.fpArtist.textContent = track.artista;
  if (DOM.fpAlbum) DOM.fpAlbum.textContent = track.album;
  renderCoverElement(DOM.fpCoverBox, track, "hero");

  DOM.fpBtnShuffle?.classList.toggle("is-active", Boolean(state.shuffle));
  DOM.fpBtnRepeat?.classList.toggle("is-active", state.repeatMode !== "none");
  DOM.fpRepeatOneBadge?.classList.toggle("is-hidden", state.repeatMode !== "one");

  // Cola en Full Player
  const qIds = state.queue || [];
  if (DOM.fpQueueCount) DOM.fpQueueCount.textContent = `${qIds.length} ${qIds.length === 1 ? "pista" : "pistas"}`;
  if (DOM.fpQueueList) {
    DOM.fpQueueList.innerHTML = "";
    qIds.forEach((qid, idx) => {
      const qTrack = getTrackById(qid);
      if (!qTrack) return;
      const li = document.createElement("li");
      li.className = `fp-queue-item ${idx === state.queueIndex ? "is-current" : ""}`;

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "fp-queue-play";
      playBtn.innerHTML = `
        <span class="fp-queue-text">
          <span class="fp-queue-title">${escapeHtml(qTrack.titulo)}</span>
          <span class="fp-queue-sub">${escapeHtml(qTrack.artista)}</span>
        </span>
      `;
      playBtn.addEventListener("click", () => playQueueAt(idx));

      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "icon-btn-xs";
      rmBtn.setAttribute("aria-label", `Quitar ${qTrack.titulo} de la cola`);
      rmBtn.textContent = "×";
      rmBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeQueueItem(idx);
      });

      li.appendChild(playBtn);
      li.appendChild(rmBtn);
      DOM.fpQueueList.appendChild(li);
    });
  }
}

function renderAll() {
  renderSidebarAndHeader();
  if (runtime.currentView === "home") renderHomeView();
  if (runtime.currentView === "search") renderSearchView();
  if (runtime.currentView === "library") renderLibraryView();
  renderPlayerUI();
}

/* ==========================================================================
   Eventos de Interfaz, Búsqueda, Barra de Progreso y Service Worker
   ========================================================================== */
function bindEvents() {
  // Navegación
  DOM.navButtons.forEach((b) => b.addEventListener("click", () => setActiveView(b.dataset.view)));
  DOM.bottomNavButtons.forEach((b) => b.addEventListener("click", () => setActiveView(b.dataset.view)));

  // Perfiles y Studio
  DOM.btnProfileSwitcher?.addEventListener("click", openProfilesModal);
  DOM.btnSidebarProfile?.addEventListener("click", openProfilesModal);
  DOM.btnOpenProfilesModal?.addEventListener("click", openProfilesModal);
  DOM.btnOpenBackupModal?.addEventListener("click", openBackupModal);
  DOM.btnOpenStudio?.addEventListener("click", openStudioModal);
  DOM.btnExportCatalogHome?.addEventListener("click", exportUpdatedCatalogJson);

  // Modo Offline y Caché
  DOM.offlineModeToggle?.addEventListener("change", (e) => {
    state.offlineMode = Boolean(e.target.checked);
    saveState();
    renderAll();
    showToast(state.offlineMode ? "Modo Offline activado" : "Modo Offline desactivado");
  });

  DOM.btnDownloadAll?.addEventListener("click", downloadAllTracks);
  DOM.btnClearCache?.addEventListener("click", clearAllCaches);
  DOM.btnCancelBulkDownload?.addEventListener("click", () => {
    runtime.bulkDownloadCancel = true;
  });

  // Acciones Home
  DOM.btnPlayAllHome?.addEventListener("click", () => {
    const catalog = getEffectiveCatalog();
    startPlaybackWithTracks(catalog, 0, "Catálogo Principal");
  });
  DOM.btnShuffleHome?.addEventListener("click", () => {
    const catalog = getEffectiveCatalog();
    if (catalog.length === 0) return showToast("No hay pistas disponibles.");
    state.shuffle = true;
    const randIdx = Math.floor(Math.random() * catalog.length);
    startPlaybackWithTracks(catalog, randIdx, "Catálogo (Aleatorio)");
  });

  // Búsqueda
  DOM.searchInput?.addEventListener("input", renderSearchView);
  DOM.btnClearSearch?.addEventListener("click", () => {
    DOM.searchInput.value = "";
    renderSearchView();
  });
  DOM.filterChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      runtime.searchFilter = chip.dataset.filter;
      DOM.filterChips.forEach((c) => c.classList.toggle("is-active", c === chip));
      renderSearchView();
    });
  });

  // Biblioteca
  DOM.libraryTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      runtime.libraryTab = tab.dataset.libTab;
      DOM.libraryTabs.forEach((t) => t.classList.toggle("is-active", t === tab));
      renderLibraryView();
    });
  });
  DOM.btnCreatePlaylist?.addEventListener("click", () => {
    const name = prompt("Nombre de la nueva playlist:");
    if (name) createPlaylist(name);
  });
  DOM.btnSidebarNewPlaylist?.addEventListener("click", () => {
    const name = prompt("Nombre de la nueva playlist:");
    if (name) createPlaylist(name);
  });

  // Mini Player & Full Player
  DOM.miniPlayerExpand?.addEventListener("click", () => {
    DOM.fullPlayer?.classList.remove("is-hidden");
    renderPlayerUI();
  });
  DOM.fpBtnMinimize?.addEventListener("click", () => {
    DOM.fullPlayer?.classList.add("is-hidden");
  });
  DOM.miniBtnPlay?.addEventListener("click", togglePlayPause);
  DOM.fpBtnPlay?.addEventListener("click", togglePlayPause);
  DOM.miniBtnNext?.addEventListener("click", () => playNextTrack(false));
  DOM.fpBtnNext?.addEventListener("click", () => playNextTrack(false));
  DOM.fpBtnPrev?.addEventListener("click", playPrevTrack);
  DOM.fpBtnShuffle?.addEventListener("click", toggleShuffle);
  DOM.fpBtnRepeat?.addEventListener("click", cycleRepeatMode);
  DOM.miniBtnLike?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) toggleFavorite(cur.id);
  });
  DOM.fpBtnLike?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) toggleFavorite(cur.id);
  });
  DOM.fpBtnOptions?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) openTrackOptionsModal(cur.id);
  });
  DOM.fpBtnClearQueue?.addEventListener("click", clearQueue);

  // Seeking en barra de progreso del Full Player
  const seekFromClientX = (clientX) => {
    if (!DOM.fpProgressTrack || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const rect = DOM.fpProgressTrack.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const pct = ratio * 100;
    DOM.fpProgressFill.style.width = `${pct}%`;
    DOM.fpProgressThumb.style.left = `${pct}%`;
    audio.currentTime = ratio * audio.duration;
    updateMediaPositionState();
  };

  DOM.fpProgressTrack?.addEventListener("pointerdown", (e) => {
    runtime.isSeeking = true;
    DOM.fpProgressTrack.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  });
  DOM.fpProgressTrack?.addEventListener("pointermove", (e) => {
    if (!runtime.isSeeking) return;
    seekFromClientX(e.clientX);
  });
  DOM.fpProgressTrack?.addEventListener("pointerup", (e) => {
    if (!runtime.isSeeking) return;
    runtime.isSeeking = false;
    seekFromClientX(e.clientX);
  });

  // Modal
  DOM.modalCloseBtn?.addEventListener("click", closeModal);
  DOM.modalBackdrop?.addEventListener("click", (e) => {
    if (e.target === DOM.modalBackdrop) closeModal();
  });

  // Importación de archivos JSON
  DOM.fileImportCovers?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      localStorage.setItem(STORAGE_KEYS.COVERS_FILE_MAP, JSON.stringify(json));
      applyCoversMap(json, { prioritizeIncoming: true });
      renderAll();
      renderPlayerUI();
      showToast("portadas.json aplicado con prioridad.");
    } catch {
      showToast("Archivo portadas.json inválido.");
    }
  });

  DOM.fileImportMerge?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      mergeExternalCatalogJson(json);
    } catch {
      showToast("Archivo JSON de fusión inválido.");
    }
  });

  DOM.fileImportBackup?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.state && typeof data.state === "object") {
        Object.assign(state, createInitialState(), data.state);
        ensureValidProfile();
        saveState();
      }
      if (Array.isArray(data.baseCatalog)) {
        runtime.baseCatalog = data.baseCatalog;
        localStorage.setItem(STORAGE_KEYS.BASE_CATALOG, JSON.stringify(data.baseCatalog));
      }
      reconcileR2DeleteQueue();
      saveState();
      closeModal();
      renderAll();
      renderPlayerUI();
      showToast("Respaldo restaurado.");
    } catch {
      showToast("No se pudo restaurar el respaldo.");
    }
  });

  // Red y primer plano
  window.addEventListener("online", () => {
    renderSidebarAndHeader();
    showToast("Conexión restaurada.");
  });
  window.addEventListener("offline", () => {
    renderSidebarAndHeader();
    showToast("Sin conexión a internet.");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      renderSidebarAndHeader();
      renderPlayerUI();
      const cur = getCurrentTrack();
      if (cur) syncMediaSession(cur);
    }
  });
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  } catch {
    // Ignorar en entornos restringidos
  }
}

async function initApp() {
  bindEvents();
  await loadCatalogAndCovers();

  // Restaurar última pista y posición sin reproducir automáticamente
  const profile = getActiveProfile();
  if (profile.lastTrackId) {
    const catalog = getEffectiveCatalog();
    const idx = catalog.findIndex((t) => normalizeId(t.id) === normalizeId(profile.lastTrackId));
    if (idx !== -1) {
      state.queue = catalog.map((t) => t.id);
      state.queueIndex = idx;
      const track = catalog[idx];
      if (track && track.urlAudio && isTrackAvailable(track)) {
        audio.src = track.urlAudio;
        if (profile.lastPosition > 0) {
          audio.addEventListener(
            "loadedmetadata",
            () => {
              if (Number.isFinite(audio.duration) && profile.lastPosition < audio.duration) {
                audio.currentTime = profile.lastPosition;
              }
            },
            { once: true }
          );
        }
        syncMediaSession(track);
      }
    }
  }

  renderAll();
  await registerServiceWorker();
}

initApp();
