/* ==========================================================================
   R2 Sound PWA — Motor Principal (Vanilla JS)
   - Una sola instancia de Audio() con preload="none" (ahorro de datos)
   - Soporte HTTP Range (206) vía Service Worker y Cache API offline real
   - Perfiles aislados (playlists, favoritos, historial, última sesión)
   - Edición de metadatos, portadas.json, agregar/quitar pistas, marcar borrado R2,
     fusión de JSON externo y exportación limpia de canciones.json
   - Media Session API completa para controles en pantalla bloqueada / Bluetooth / carro
   ========================================================================== */

"use strict";

const R2_BUCKET_BASE = "https://pub-af01a7fd574a4839ac70326651491603.r2.dev";
const CATALOG_URL = "./canciones.json";
const COVERS_JSON_URL = "./portadas.json";

const AUDIO_CACHE_NAME = "r2-sound-audio-v1";
const COVER_CACHE_NAME = "r2-sound-covers-v1";

const STORAGE_KEYS = {
  PROFILES: "r2sound_profiles_v1",
  ACTIVE_PROFILE: "r2sound_active_profile_v1",
  PROFILE_DATA_PREFIX: "r2sound_pdata_v1_",
  CATALOG_BASE: "r2sound_catalog_base_v1",
  EDITS: "r2sound_track_edits_v1",
  ADDED_TRACKS: "r2sound_added_tracks_v1",
  REMOVED_IDS: "r2sound_removed_ids_v1",
  COVERS_MAP: "r2sound_covers_map_v1",
  R2_DELETE_LIST: "r2sound_r2_delete_v1",
  OFFLINE_MODE: "r2sound_offline_mode_v1"
};

/* ==========================================================================
   Estado Global Centralizado
   ========================================================================== */
const state = {
  baseTracks: [],
  addedTracks: [],
  removedIds: new Set(),
  editsById: {},        // { [idString]: { titulo, artista, album, urlPortada } }
  coversMap: {},        // { [idString]: "https://..." }
  r2DeleteQueue: [],    // [{ id, key, urlAudio, titulo, artista, markedAt }]
  offlineMode: false,
  offlineTrackIds: new Set(),

  profiles: [],         // [{ id, name }]
  activeProfileId: null,
  profileData: {
    favorites: [],
    playlists: [],      // [{ id, name, trackIds: [] }]
    history: [],        // [{ trackId, playedAt }]
    session: {
      trackId: null,
      queueIds: [],
      positionSec: 0,
      shuffle: false,
      repeatMode: "off", // "off" | "all" | "one"
      contextName: "Catálogo principal"
    }
  },

  // Estado de reproducción en memoria
  queueIds: [],
  shuffleBag: [],
  currentIndex: -1,
  isPlaying: false,
  durationSec: 0,
  currentTimeSec: 0,
  isSeeking: false,
  isRecoveringPlayback: false,

  // Estado de navegación y modales
  currentView: "home",
  searchFilter: "all",
  activeLibTab: "favorites",
  selectedPlaylistId: null,
  actionTrackId: null,
  detailContext: null, // { type: "artist" | "album", name: string, trackIds: string[] }
  isDownloadingAll: false
};

/* ==========================================================================
   Motor de Audio Único (preload="none" para streaming bajo demanda)
   ========================================================================== */
const audioEngine = new Audio();
audioEngine.preload = "none";

/* ==========================================================================
   Referencias DOM Verificadas
   ========================================================================== */
const dom = {};

function cacheDomRefs() {
  const ids = [
    "ambientGlow", "toastContainer", "appShell", "sidebar", "mainContent",
    "pageTitle", "pendingChangesBadge", "mobileProfileBtn", "mobileProfileLabel",
    "headerAddSongBtn", "headerExportCatalogBtn",
    "sidebarProfileSelect", "openProfilesModalBtn", "sidebarProfileMeta",
    "sidebarOfflineSwitch", "sidebarDownloadAllBtn", "sidebarClearCacheBtn",
    "sidebarDownloadProgress", "sidebarCreatePlaylistBtn", "sidebarPlaylistList",
    "sidebarPendingChanges", "sidebarExportCatalogBtn",
    "view-home", "view-search", "view-library",
    "catalogSummaryText", "homePlayAllBtn", "homeShuffleAllBtn",
    "recentCountLabel", "homeRecentGrid", "homeArtistsGrid", "homeAlbumsGrid",
    "homeAllTracksCount", "homeTracksList",
    "searchInput", "clearSearchBtn", "searchFilterChips", "searchResultsContainer",
    "libraryOfflineSwitch", "libraryDownloadAllBtn", "libraryClearCacheBtn",
    "libraryDownloadProgress", "libraryManageProfilesBtn", "libraryProfileSelect",
    "quickNewProfileBtn", "exportStateJsonBtn", "importStateJsonInput",
    "favoritesList", "createPlaylistBtn", "playlistsContainer",
    "playlistDetailPanel", "selectedPlaylistTitle", "selectedPlaylistCount",
    "playSelectedPlaylistBtn", "renameSelectedPlaylistBtn", "deleteSelectedPlaylistBtn",
    "selectedPlaylistTracks", "clearHistoryBtn", "historyList",
    "catalogChangesDetail", "libAddSongBtn", "mergeCatalogJsonInput",
    "libExportCatalogBtn", "exportCoversJsonBtn", "importCoversJsonInput",
    "reloadRemoteCoversBtn", "r2DeleteList", "exportR2DeleteJsonBtn",
    "clearR2DeleteListBtn",
    "miniPlayer", "miniProgressBar", "miniProgressFill", "miniOpenFullBtn",
    "miniCoverBox", "miniTitle", "miniArtist", "miniPrevBtn",
    "miniPlayPauseBtn", "miniNextBtn", "bottomNav",
    "fullPlayerModal", "fullPlayerGlow", "fpMinimizeBtn", "fpContextValue",
    "fpOptionsBtn", "fpCoverBox", "fpTitle", "fpArtist", "fpAlbum",
    "fpLikeBtn", "fpProgressTrack", "fpProgressFill", "fpProgressThumb",
    "fpCurrentTime", "fpDuration", "fpShuffleBtn", "fpPrevBtn",
    "fpPlayPauseBtn", "fpNextBtn", "fpRepeatBtn", "fpDownloadTrackBtn",
    "fpEditTrackBtn", "fpQueueCount", "fpClearQueueBtn", "fpQueueList",
    "detailModal", "detailCoverBox", "detailTypeBadge", "detailModalTitle",
    "detailModalSubtitle", "closeDetailModalBtn", "detailPlayAllBtn",
    "detailShuffleBtn", "detailTracksList",
    "trackActionsModal", "trackActionsTitle", "trackActionsSubtitle",
    "closeTrackActionsBtn", "actionPlayNowBtn", "actionAddQueueBtn",
    "actionToggleFavBtn", "actionAddPlaylistBtn", "actionDownloadTrackBtn",
    "actionEditTrackBtn", "actionRemoveTrackBtn",
    "editTrackModal", "editTrackModalTitle", "closeEditTrackBtn",
    "editTrackForm", "editTrackTitleInput", "editTrackArtistInput",
    "editTrackAlbumInput", "editTrackCoverInput", "revertTrackEditBtn",
    "addTrackModal", "addTrackModalTitle", "closeAddTrackBtn",
    "addTrackForm", "addTrackUrlInput", "addTrackTitleInput",
    "addTrackArtistInput", "addTrackAlbumInput", "addTrackCoverInput",
    "cancelAddTrackBtn",
    "removeTrackModal", "removeTrackTitle", "closeRemoveTrackBtn",
    "removeTrackDesc", "markForR2DeleteCheckbox", "r2KeyPreview",
    "cancelRemoveTrackBtn", "confirmRemoveTrackBtn",
    "profilesModal", "profilesModalTitle", "closeProfilesModalBtn",
    "profilesList", "createProfileForm", "newProfileNameInput",
    "playlistPickerModal", "playlistPickerTitle", "closePlaylistPickerBtn",
    "playlistPickerList", "pickerCreatePlaylistForm", "pickerNewPlaylistInput"
  ];
  ids.forEach((id) => {
    dom[id] = document.getElementById(id);
  });
}

/* ==========================================================================
   Utilidades de Normalización, URLs, R2 y Formato
   ========================================================================== */
function normId(val) {
  if (val === undefined || val === null) return "";
  return String(val).trim();
}

function normalizeAudioUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanPath = trimmed.replace(/^\/+/, "");
  return `${R2_BUCKET_BASE}/${cleanPath}`;
}

function extractR2KeyFromUrl(rawUrl) {
  const full = normalizeAudioUrl(rawUrl);
  if (!full) return "";
  try {
    const parsed = new URL(full);
    return decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  } catch (_) {
    return full.replace(R2_BUCKET_BASE, "").replace(/^\/+/, "");
  }
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function getInitials(text) {
  const clean = String(text || "RS").trim();
  if (!clean) return "RS";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function showToast(message) {
  if (!dom.toastContainer) return;
  dom.toastContainer.innerHTML = "";
  const el = document.createElement("div");
  el.className = "toast-banner";
  el.textContent = message;
  dom.toastContainer.appendChild(el);

  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    if (dom.toastContainer && dom.toastContainer.firstChild === el) {
      el.remove();
    }
  }, 2600);
}

function downloadJsonFile(filename, dataObj) {
  const jsonStr = JSON.stringify(dataObj, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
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
   Catálogo Combinado y Conciliación con Pendientes R2
   ========================================================================== */
function getEffectiveCatalog() {
  const combinedMap = new Map();

  // 1. Base del catálogo
  for (const item of state.baseTracks) {
    const id = normId(item.id);
    if (!id || state.removedIds.has(id)) continue;
    combinedMap.set(id, { ...item, id });
  }

  // 2. Canciones agregadas o fusionadas
  for (const item of state.addedTracks) {
    const id = normId(item.id);
    if (!id || state.removedIds.has(id)) continue;
    const prev = combinedMap.get(id) || {};
    combinedMap.set(id, { ...prev, ...item, id });
  }

  // 3. Aplicar ediciones de metadatos y mapa de portadas (prioridad a portadas.json / coversMap)
  const result = [];
  for (const [id, rawTrack] of combinedMap.entries()) {
    const edit = state.editsById[id] || {};
    const coverFromMap = state.coversMap[id];
    const resolvedCover =
      coverFromMap !== undefined
        ? coverFromMap
        : edit.urlPortada !== undefined
          ? edit.urlPortada
          : (rawTrack.urlPortada || "");

    const resolvedAudio = normalizeAudioUrl(rawTrack.urlAudio);

    result.push({
      ...rawTrack,
      id,
      titulo: (edit.titulo !== undefined ? edit.titulo : rawTrack.titulo) || "Sin título",
      artista: (edit.artista !== undefined ? edit.artista : rawTrack.artista) || "Artista desconocido",
      album: (edit.album !== undefined ? edit.album : rawTrack.album) || "Álbum",
      urlAudio: resolvedAudio,
      urlPortada: typeof resolvedCover === "string" ? resolvedCover.trim() : ""
    });
  }

  return result;
}

function getTrackById(trackId) {
  const id = normId(trackId);
  if (!id) return null;
  return getEffectiveCatalog().find((t) => t.id === id) || null;
}

function getActiveCatalogIdSet() {
  return new Set(getEffectiveCatalog().map((t) => t.id));
}

function reconcileR2DeleteQueue() {
  // Depurar y conciliar frente al catálogo vigente:
  // eliminar entradas cuya canción ya no exista en el catálogo efectivo o que ya fueron borradas/quitadas sin estar vigentes,
  // y deduplicar por ID y key.
  const activeIds = getActiveCatalogIdSet();
  const activeKeys = new Set(
    getEffectiveCatalog()
      .map((t) => extractR2KeyFromUrl(t.urlAudio))
      .filter(Boolean)
  );

  const seen = new Set();
  const reconciled = [];

  for (const entry of state.r2DeleteQueue) {
    if (!entry) continue;
    const id = normId(entry.id);
    const key = (entry.key || extractR2KeyFromUrl(entry.urlAudio) || "").trim();
    if (!key) continue;

    // Si el ID o la key siguen presentes en el catálogo activo, no debe estar en pendientes de borrado
    if ((id && activeIds.has(id)) || activeKeys.has(key)) continue;

    const dedupKey = `${id}::${key}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    reconciled.push({
      id,
      key,
      urlAudio: normalizeAudioUrl(entry.urlAudio || key),
      titulo: entry.titulo || key,
      artista: entry.artista || "",
      markedAt: entry.markedAt || new Date().toISOString()
    });
  }

  state.r2DeleteQueue = reconciled;
  saveGlobalState();
}

function getPendingSummary() {
  const editedCount = Object.keys(state.editsById).length;
  const addedCount = state.addedTracks.filter((t) => !state.removedIds.has(normId(t.id))).length;
  const removedCount = state.removedIds.size;
  const r2Count = state.r2DeleteQueue.length;
  const totalCatalogChanges = editedCount + addedCount + removedCount;
  return { editedCount, addedCount, removedCount, r2Count, totalCatalogChanges };
}

/* ==========================================================================
   Persistencia en localStorage (Perfiles, Estado Global y Sesión)
   ========================================================================== */
function createDefaultProfileData() {
  return {
    favorites: [],
    playlists: [
      { id: "pl_default_favs", name: "Favoritos del perfil", trackIds: [] }
    ],
    history: [],
    session: {
      trackId: null,
      queueIds: [],
      positionSec: 0,
      shuffle: false,
      repeatMode: "off",
      contextName: "Catálogo principal"
    }
  };
}

function ensureValidProfiles() {
  let profiles = [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PROFILES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) profiles = parsed.filter((p) => p && p.id && p.name);
    }
  } catch (_) {}

  if (!profiles.length) {
    profiles = [{ id: "prof_principal", name: "Principal" }];
  }

  let activeId = localStorage.getItem(STORAGE_KEYS.ACTIVE_PROFILE);
  if (!profiles.some((p) => p.id === activeId)) {
    activeId = profiles[0].id;
  }

  state.profiles = profiles;
  state.activeProfileId = activeId;
  localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(state.profiles));
  localStorage.setItem(STORAGE_KEYS.ACTIVE_PROFILE, state.activeProfileId);
}

function loadProfileData(profileId) {
  const key = `${STORAGE_KEYS.PROFILE_DATA_PREFIX}${profileId}`;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      const base = createDefaultProfileData();
      state.profileData = {
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites.map(normId) : [],
        playlists: Array.isArray(parsed.playlists) ? parsed.playlists : base.playlists,
        history: Array.isArray(parsed.history) ? parsed.history : [],
        session: { ...base.session, ...(parsed.session || {}) }
      };
      return;
    }
  } catch (_) {}
  state.profileData = createDefaultProfileData();
}

function saveProfileData() {
  if (!state.activeProfileId) return;
  const key = `${STORAGE_KEYS.PROFILE_DATA_PREFIX}${state.activeProfileId}`;
  try {
    localStorage.setItem(key, JSON.stringify(state.profileData));
  } catch (_) {}
}

function saveGlobalState() {
  try {
    localStorage.setItem(STORAGE_KEYS.CATALOG_BASE, JSON.stringify(state.baseTracks));
    localStorage.setItem(STORAGE_KEYS.EDITS, JSON.stringify(state.editsById));
    localStorage.setItem(STORAGE_KEYS.ADDED_TRACKS, JSON.stringify(state.addedTracks));
    localStorage.setItem(STORAGE_KEYS.REMOVED_IDS, JSON.stringify([...state.removedIds]));
    localStorage.setItem(STORAGE_KEYS.COVERS_MAP, JSON.stringify(state.coversMap));
    localStorage.setItem(STORAGE_KEYS.R2_DELETE_LIST, JSON.stringify(state.r2DeleteQueue));
    localStorage.setItem(STORAGE_KEYS.OFFLINE_MODE, JSON.stringify(Boolean(state.offlineMode)));
  } catch (_) {}
}

function loadGlobalStateFromStorage() {
  try {
    const baseRaw = localStorage.getItem(STORAGE_KEYS.CATALOG_BASE);
    if (baseRaw) state.baseTracks = JSON.parse(baseRaw) || [];

    const editsRaw = localStorage.getItem(STORAGE_KEYS.EDITS);
    if (editsRaw) state.editsById = JSON.parse(editsRaw) || {};

    const addedRaw = localStorage.getItem(STORAGE_KEYS.ADDED_TRACKS);
    if (addedRaw) state.addedTracks = JSON.parse(addedRaw) || [];

    const removedRaw = localStorage.getItem(STORAGE_KEYS.REMOVED_IDS);
    if (removedRaw) state.removedIds = new Set((JSON.parse(removedRaw) || []).map(normId));

    const coversRaw = localStorage.getItem(STORAGE_KEYS.COVERS_MAP);
    if (coversRaw) {
      const parsedCovers = JSON.parse(coversRaw) || {};
      const normalized = {};
      for (const [k, v] of Object.entries(parsedCovers)) {
        normalized[normId(k)] = typeof v === "string" ? v.trim() : "";
      }
      state.coversMap = normalized;
    }

    const r2Raw = localStorage.getItem(STORAGE_KEYS.R2_DELETE_LIST);
    if (r2Raw) state.r2DeleteQueue = JSON.parse(r2Raw) || [];

    const offRaw = localStorage.getItem(STORAGE_KEYS.OFFLINE_MODE);
    if (offRaw !== null) state.offlineMode = Boolean(JSON.parse(offRaw));
  } catch (_) {}
}

/* ==========================================================================
   Carga de Catálogo y Portadas (Red primero con fallback a caché/localStorage)
   ========================================================================== */
async function fetchCatalogFromNetwork() {
  try {
    const res = await fetch(CATALOG_URL, { cache: "no-store" });
    if (!res.ok) throw new Error("No se pudo obtener canciones.json");
    const data = await res.json();
    const list = Array.isArray(data) ? data : (Array.isArray(data.tracks) ? data.tracks : []);
    if (list.length > 0) {
      state.baseTracks = list.map((item, idx) => ({
        ...item,
        id: normId(item.id !== undefined ? item.id : `track_${idx + 1}`)
      }));
      saveGlobalState();
    }
  } catch (_) {
    // Si falla la red, se conserva lo cargado desde localStorage o caché del Service Worker
  }
}

function applyCoversObject(rawCoversObj) {
  if (!rawCoversObj || typeof rawCoversObj !== "object") return;
  const incomingNormalized = {};
  for (const [k, v] of Object.entries(rawCoversObj)) {
    const id = normId(k);
    if (id && typeof v === "string") {
      incomingNormalized[id] = v.trim();
    }
  }
  // portadas.json siempre tiene prioridad sobre el mapa previo en localStorage
  state.coversMap = {
    ...state.coversMap,
    ...incomingNormalized
  };
  saveGlobalState();
}

async function fetchCoversFromNetwork() {
  try {
    const res = await fetch(COVERS_JSON_URL, { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const mapObj = data && data.covers && typeof data.covers === "object" ? data.covers : data;
    applyCoversObject(mapObj);
  } catch (_) {
    // Fallback silencioso a localStorage
  }
}

/* ==========================================================================
   Caché Offline (Cache API dedicada para Audio y Portadas)
   ========================================================================== */
async function refreshOfflineTrackSet() {
  const set = new Set();
  if (!("caches" in window)) {
    state.offlineTrackIds = set;
    return;
  }
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const keys = await cache.keys();
    const cachedUrls = new Set(keys.map((req) => req.url));
    for (const track of getEffectiveCatalog()) {
      const audioUrl = normalizeAudioUrl(track.urlAudio);
      if (audioUrl && cachedUrls.has(audioUrl)) {
        set.add(track.id);
      }
    }
  } catch (_) {}
  state.offlineTrackIds = set;
}

async function downloadTrackOffline(trackId, silent = false) {
  const track = getTrackById(trackId);
  if (!track) return false;
  const audioUrl = normalizeAudioUrl(track.urlAudio);
  if (!audioUrl) {
    if (!silent) showToast("URL de audio inválida.");
    return false;
  }

  try {
    const audioCache = await caches.open(AUDIO_CACHE_NAME);
    const existing = await audioCache.match(audioUrl);
    if (!existing) {
      const res = await fetch(audioUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await audioCache.put(audioUrl, res);
    }

    // Guardar portada también en caché de portadas si existe
    if (track.urlPortada && "caches" in window) {
      try {
        const coverCache = await caches.open(COVER_CACHE_NAME);
        const coverRes = await fetch(track.urlPortada);
        if (coverRes && coverRes.ok) {
          await coverCache.put(track.urlPortada, coverRes);
        }
      } catch (_) {}
    }

    state.offlineTrackIds.add(track.id);
    if (!silent) {
      showToast(`Guardada sin conexión: ${track.titulo}`);
      renderAllViews();
    }
    return true;
  } catch (_) {
    if (!silent) showToast(`No se pudo descargar: ${track.titulo}`);
    return false;
  }
}

async function downloadAllTracksOffline() {
  if (state.isDownloadingAll) return;
  const tracks = getEffectiveCatalog();
  if (!tracks.length) {
    showToast("No hay canciones en el catálogo.");
    return;
  }
  if (!("caches" in window)) {
    showToast("Cache API no disponible en este navegador.");
    return;
  }

  state.isDownloadingAll = true;
  let done = 0;
  const total = tracks.length;
  updateDownloadProgressText(`Descargadas 0 de ${total}...`);

  for (const track of tracks) {
    if (!state.isDownloadingAll) break;
    await downloadTrackOffline(track.id, true);
    done += 1;
    if (done % 3 === 0 || done === total) {
      updateDownloadProgressText(`Descargadas ${done} de ${total}`);
      await new Promise((r) => setTimeout(r, 0)); // Ceder hilo a la UI
    }
  }

  state.isDownloadingAll = false;
  await refreshOfflineTrackSet();
  updateDownloadProgressText(`Completado: ${state.offlineTrackIds.size} de ${total} disponibles offline`);
  showToast(`Descarga offline finalizada (${state.offlineTrackIds.size}/${total})`);
  renderAllViews();
}

async function clearOfflineCache() {
  state.isDownloadingAll = false;
  if ("caches" in window) {
    await caches.delete(AUDIO_CACHE_NAME);
    await caches.delete(COVER_CACHE_NAME);
  }
  state.offlineTrackIds.clear();
  updateDownloadProgressText("Caché de audio y portadas limpiada");
  showToast("Caché offline borrada");
  renderAllViews();
}

function updateDownloadProgressText(text) {
  if (dom.sidebarDownloadProgress) dom.sidebarDownloadProgress.textContent = text;
  if (dom.libraryDownloadProgress) dom.libraryDownloadProgress.textContent = text;
}

/* ==========================================================================
   Portadas Limpias (Sin Texto Encima al Cargar) + Resplandor Ambiental
   ========================================================================== */
function renderCoverBox(containerEl, trackOrLabel, fallbackSub = "") {
  if (!containerEl) return;
  containerEl.innerHTML = "";

  const isTrack = typeof trackOrLabel === "object" && trackOrLabel !== null;
  const coverUrl = isTrack ? (trackOrLabel.urlPortada || "").trim() : "";
  const labelText = isTrack
    ? `${trackOrLabel.titulo || ""} ${trackOrLabel.artista || ""}`.trim()
    : String(trackOrLabel || "RS");

  const initials = getInitials(labelText);

  const fallbackEl = document.createElement("div");
  fallbackEl.className = "cover-fallback";
  fallbackEl.innerHTML = `<span class="cover-fallback-initials">${initials}</span>${
    fallbackSub ? `<span class="cover-fallback-note">${fallbackSub}</span>` : ""
  }`;

  if (!coverUrl) {
    containerEl.appendChild(fallbackEl);
    return;
  }

  containerEl.appendChild(fallbackEl);

  const img = document.createElement("img");
  img.loading = "lazy";
  img.alt = isTrack ? `${trackOrLabel.titulo} — ${trackOrLabel.artista}` : labelText;
  // No exigir crossOrigin en la etiqueta principal para no bloquear servidores sin CORS
  img.addEventListener("load", () => {
    if (fallbackEl.parentNode === containerEl) {
      fallbackEl.remove();
    }
    if (!img.parentNode) {
      containerEl.appendChild(img);
    }
    if (containerEl.dataset.coverRole === "full") {
      tryExtractAmbientColor(img);
    }
  });
  img.addEventListener("error", () => {
    img.remove();
    if (!fallbackEl.parentNode) {
      containerEl.appendChild(fallbackEl);
    }
    if (containerEl.dataset.coverRole === "full") {
      resetAmbientGlow();
    }
  });
  img.src = coverUrl;
}

function tryExtractAmbientColor(imgEl) {
  // Extracción segura: nunca bloquea ni oculta la portada si el canvas falla por CORS
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(imgEl, 0, 0, 16, 16);
    const data = ctx.getImageData(0, 0, 16, 16).data;
    let r = 0, g = 0, b = 0, count = 0;
    for (let i = 0; i < data.length; i += 4) {
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      count += 1;
    }
    if (count > 0) {
      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);
      const glow = `radial-gradient(circle at 50% 20%, rgba(${r}, ${g}, ${b}, 0.36), transparent 62%)`;
      if (dom.fullPlayerGlow) dom.fullPlayerGlow.style.background = glow;
      if (dom.ambientGlow) {
        dom.ambientGlow.style.background = `
          radial-gradient(circle at 22% 16%, rgba(${r}, ${g}, ${b}, 0.25), transparent 55%),
          radial-gradient(circle at 80% 28%, rgba(147, 197, 253, 0.12), transparent 55%)
        `;
      }
    }
  } catch (_) {
    // Si el canvas está tainted por CORS, usar respaldo suave en azul pastel
    applyPastelAmbientGlow();
  }
}

function applyPastelAmbientGlow() {
  const glow = "radial-gradient(circle at 50% 22%, rgba(147, 197, 253, 0.24), transparent 62%)";
  if (dom.fullPlayerGlow) dom.fullPlayerGlow.style.background = glow;
}

function resetAmbientGlow() {
  applyPastelAmbientGlow();
}

/* ==========================================================================
   Motor de Reproducción, Cola, Aleatorio, Repetir y Media Session API
   ========================================================================== */
function isTrackPlayableInCurrentMode(track) {
  if (!track || !track.urlAudio) return false;
  if (state.offlineMode) {
    return state.offlineTrackIds.has(track.id);
  }
  return true;
}

function buildShuffleBag(queueIds, excludeId = null) {
  const pool = queueIds.filter((id) => id !== excludeId);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool;
}

function setQueueAndPlay(trackIds, startIndex = 0, contextName = "Catálogo principal", startPosition = 0) {
  const validIds = (trackIds || []).map(normId).filter((id) => Boolean(getTrackById(id)));
  if (!validIds.length) {
    showToast("No hay pistas disponibles para reproducir.");
    return;
  }

  state.queueIds = validIds;
  state.profileData.session.queueIds = [...validIds];
  state.profileData.session.contextName = contextName;

  const safeIdx = Math.max(0, Math.min(startIndex, validIds.length - 1));
  const targetId = validIds[safeIdx];
  const targetTrack = getTrackById(targetId);

  if (state.offlineMode && !state.offlineTrackIds.has(targetId)) {
    showToast("Esta canción no está descargada para Modo Offline.");
    return;
  }

  if (state.profileData.session.shuffle) {
    state.shuffleBag = buildShuffleBag(validIds, targetId);
  }

  loadTrackById(targetId, true, startPosition);
}

function loadTrackById(trackId, autoPlay = false, initialPosition = 0) {
  const track = getTrackById(trackId);
  if (!track) return;

  if (state.offlineMode && !state.offlineTrackIds.has(track.id)) {
    showToast(`"${track.titulo}" no está disponible sin conexión.`);
    return;
  }

  const idxInQueue = state.queueIds.indexOf(track.id);
  state.currentIndex = idxInQueue >= 0 ? idxInQueue : 0;
  if (idxInQueue < 0) {
    state.queueIds = [track.id, ...state.queueIds];
    state.currentIndex = 0;
  }

  state.profileData.session.trackId = track.id;
  state.profileData.session.queueIds = [...state.queueIds];
  state.profileData.session.positionSec = initialPosition || 0;
  saveProfileData();

  recordHistory(track.id);

  const audioSrc = normalizeAudioUrl(track.urlAudio);
  if (audioEngine.src !== audioSrc) {
    audioEngine.src = audioSrc;
  }

  state.currentTimeSec = initialPosition || 0;
  state.durationSec = Number.isFinite(audioEngine.duration) ? audioEngine.duration : 0;

  if (initialPosition > 0) {
    audioEngine.addEventListener("loadedmetadata", function onMetaOnce() {
      audioEngine.removeEventListener("loadedmetadata", onMetaOnce);
      if (initialPosition < audioEngine.duration) {
        audioEngine.currentTime = initialPosition;
      }
    });
  }

  if (autoPlay) {
    audioEngine.play().then(() => {
      state.isPlaying = true;
      syncMediaSession();
      renderPlayerUI();
      renderTrackRowsHighlight();
    }).catch(() => {
      state.isPlaying = false;
      syncMediaSession();
      renderPlayerUI();
    });
  } else {
    state.isPlaying = false;
    syncMediaSession();
    renderPlayerUI();
    renderTrackRowsHighlight();
  }
}

function togglePlayPause() {
  const currentId = state.profileData.session.trackId;
  if (!currentId) {
    const catalog = getEffectiveCatalog();
    if (catalog.length) {
      setQueueAndPlay(catalog.map((t) => t.id), 0, "Catálogo principal");
    } else {
      showToast("El catálogo está vacío.");
    }
    return;
  }

  const track = getTrackById(currentId);
  if (!track) return;

  if (state.offlineMode && !state.offlineTrackIds.has(track.id)) {
    showToast("No disponible en Modo Offline.");
    return;
  }

  if (!audioEngine.src) {
    audioEngine.src = normalizeAudioUrl(track.urlAudio);
  }

  if (audioEngine.paused) {
    audioEngine.play().then(() => {
      state.isPlaying = true;
      syncMediaSession();
      renderPlayerUI();
      renderTrackRowsHighlight();
    }).catch(() => {
      showToast("No se pudo iniciar la reproducción.");
    });
  } else {
    audioEngine.pause();
    state.isPlaying = false;
    state.profileData.session.positionSec = audioEngine.currentTime || 0;
    saveProfileData();
    syncMediaSession();
    renderPlayerUI();
    renderTrackRowsHighlight();
  }
}

function playNextTrack(fromEnded = false) {
  if (!state.queueIds.length) return;

  const repeatMode = state.profileData.session.repeatMode;
  if (fromEnded && repeatMode === "one") {
    audioEngine.currentTime = 0;
    audioEngine.play().catch(() => {});
    return;
  }

  let nextId = null;

  if (state.profileData.session.shuffle) {
    if (!state.shuffleBag.length) {
      if (fromEnded && repeatMode === "off") {
        state.isPlaying = false;
        renderPlayerUI();
        return;
      }
      state.shuffleBag = buildShuffleBag(state.queueIds, state.queueIds[state.currentIndex]);
    }
    nextId = state.shuffleBag.shift() || null;
  } else {
    const nextIdx = state.currentIndex + 1;
    if (nextIdx < state.queueIds.length) {
      nextId = state.queueIds[nextIdx];
    } else if (repeatMode === "all" || !fromEnded) {
      nextId = state.queueIds[0];
    } else {
      state.isPlaying = false;
      renderPlayerUI();
      return;
    }
  }

  if (!nextId) return;

  // Si está activo Modo Offline, saltar pistas no descargadas automáticamente si es posible
  if (state.offlineMode && !state.offlineTrackIds.has(nextId)) {
    const availableInQueue = state.queueIds.filter((id) => state.offlineTrackIds.has(id));
    if (!availableInQueue.length) {
      showToast("No hay más pistas descargadas en la cola.");
      state.isPlaying = false;
      renderPlayerUI();
      return;
    }
    const startSearch = state.queueIds.indexOf(nextId);
    for (let offset = 1; offset <= state.queueIds.length; offset++) {
      const candidate = state.queueIds[(startSearch + offset) % state.queueIds.length];
      if (state.offlineTrackIds.has(candidate)) {
        nextId = candidate;
        break;
      }
    }
  }

  loadTrackById(nextId, true, 0);
}

function playPrevTrack() {
  if (!state.queueIds.length) return;
  if (audioEngine.currentTime > 3) {
    audioEngine.currentTime = 0;
    syncMediaSessionPosition();
    return;
  }
  const prevIdx = (state.currentIndex - 1 + state.queueIds.length) % state.queueIds.length;
  loadTrackById(state.queueIds[prevIdx], true, 0);
}

function toggleShuffle() {
  state.profileData.session.shuffle = !state.profileData.session.shuffle;
  const activeId = state.profileData.session.trackId;
  if (state.profileData.session.shuffle) {
    state.shuffleBag = buildShuffleBag(state.queueIds, activeId);
    showToast("Modo aleatorio activado");
  } else {
    state.shuffleBag = [];
    showToast("Modo aleatorio desactivado");
  }
  saveProfileData();
  renderPlayerUI();
}

function cycleRepeatMode() {
  const order = ["off", "all", "one"];
  const cur = state.profileData.session.repeatMode || "off";
  const next = order[(order.indexOf(cur) + 1) % order.length];
  state.profileData.session.repeatMode = next;
  saveProfileData();

  const labels = {
    off: "Repetir desactivado",
    all: "Repetir cola",
    one: "Repetir canción"
  };
  showToast(labels[next]);
  renderPlayerUI();
}

function addToQueue(trackId) {
  const id = normId(trackId);
  const track = getTrackById(id);
  if (!track) return;
  state.queueIds.push(id);
  state.profileData.session.queueIds = [...state.queueIds];
  saveProfileData();
  showToast(`Añadida a la cola: ${track.titulo}`);
  renderQueueList();
}

function removeFromQueue(index) {
  if (index < 0 || index >= state.queueIds.length) return;
  const isCurrent = index === state.currentIndex;
  state.queueIds.splice(index, 1);
  if (index < state.currentIndex) {
    state.currentIndex -= 1;
  }
  state.profileData.session.queueIds = [...state.queueIds];
  saveProfileData();
  renderQueueList();
  if (isCurrent && state.queueIds.length > 0) {
    const nextIdx = Math.min(index, state.queueIds.length - 1);
    loadTrackById(state.queueIds[nextIdx], state.isPlaying, 0);
  }
}

/* ==========================================================================
   Media Session API (Pantalla bloqueada, Bluetooth, Estéreo del carro)
   ========================================================================== */
function syncMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const track = getTrackById(state.profileData.session.trackId);
  if (!track) {
    navigator.mediaSession.playbackState = "none";
    return;
  }

  const artwork = [];
  if (track.urlPortada) {
    artwork.push({ src: track.urlPortada, sizes: "512x512", type: "image/jpeg" });
  }
  artwork.push(
    { src: "./icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "./icon-512.png", sizes: "512x512", type: "image/png" }
  );

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.titulo,
      artist: track.artista,
      album: track.album,
      artwork
    });
    navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
    syncMediaSessionPosition();
  } catch (_) {}
}

function syncMediaSessionPosition() {
  if (!("mediaSession" in navigator)) return;
  if (typeof navigator.mediaSession.setPositionState !== "function") return;
  const dur = audioEngine.duration;
  if (Number.isFinite(dur) && dur > 0) {
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        position: Math.min(audioEngine.currentTime || 0, dur),
        playbackRate: audioEngine.playbackRate || 1
      });
    } catch (_) {}
  }
}

function registerMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;
  const handlers = {
    play: () => {
      if (audioEngine.paused) togglePlayPause();
    },
    pause: () => {
      if (!audioEngine.paused) togglePlayPause();
    },
    previoustrack: () => playPrevTrack(),
    nexttrack: () => playNextTrack(false),
    seekto: (details) => {
      if (!details || typeof details.seekTime !== "number") return;
      if (Number.isFinite(audioEngine.duration) && audioEngine.duration > 0) {
        audioEngine.currentTime = Math.max(0, Math.min(details.seekTime, audioEngine.duration));
        state.currentTimeSec = audioEngine.currentTime;
        syncMediaSessionPosition();
        renderProgressUI();
      }
    }
  };

  for (const [action, fn] of Object.entries(handlers)) {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch (_) {}
  }
}

/* ==========================================================================
   Eventos del Motor de Audio (Red, Microcortes, Seeking y Continuidad)
   ========================================================================== */
function bindAudioEvents() {
  audioEngine.addEventListener("loadedmetadata", () => {
    state.durationSec = Number.isFinite(audioEngine.duration) ? audioEngine.duration : 0;
    syncMediaSessionPosition();
    renderProgressUI();
  });

  audioEngine.addEventListener("timeupdate", () => {
    if (state.isSeeking) return;
    state.currentTimeSec = audioEngine.currentTime || 0;
    if (Number.isFinite(audioEngine.duration) && audioEngine.duration > 0) {
      state.durationSec = audioEngine.duration;
    }
    // Guardar posición periódicamente cada ~4s
    if (Math.floor(state.currentTimeSec) % 4 === 0) {
      state.profileData.session.positionSec = state.currentTimeSec;
      saveProfileData();
    }
    renderProgressUI();
  });

  audioEngine.addEventListener("waiting", () => {
    if (!state.offlineMode) {
      showToast("Cargando stream / ajustando conexión...");
    }
  });

  audioEngine.addEventListener("stalled", () => {
    if (!state.offlineMode) {
      showToast("Señal inestable, intentando mantener reproducción...");
    }
  });

  audioEngine.addEventListener("ended", () => {
    state.profileData.session.positionSec = 0;
    saveProfileData();
    playNextTrack(true);
  });

  audioEngine.addEventListener("error", () => {
    const track = getTrackById(state.profileData.session.trackId);
    if (!track) return;

    // Si está descargada offline, intentar reproducir desde caché
    if (state.offlineTrackIds.has(track.id) && !state.isRecoveringPlayback) {
      state.isRecoveringPlayback = true;
      showToast("Recuperando pista desde caché local...");
      audioEngine.load();
      audioEngine.play().catch(() => {
        state.isRecoveringPlayback = false;
      }).finally(() => {
        setTimeout(() => { state.isRecoveringPlayback = false; }, 1200);
      });
      return;
    }

    state.isPlaying = false;
    renderPlayerUI();
    if (state.offlineMode) {
      showToast("No disponible sin conexión.");
    } else {
      showToast("Error de red o archivo no disponible en R2.");
    }
  });
}

/* ==========================================================================
   Perfiles, Favoritos, Playlists e Historial
   ========================================================================== */
function switchProfile(profileId) {
  if (!state.profiles.some((p) => p.id === profileId)) return;
  // Guardar posición actual del perfil saliente
  if (!audioEngine.paused) {
    state.profileData.session.positionSec = audioEngine.currentTime || 0;
    saveProfileData();
  }

  state.activeProfileId = profileId;
  localStorage.setItem(STORAGE_KEYS.ACTIVE_PROFILE, profileId);
  loadProfileData(profileId);
  restoreSessionFromProfile(false);
  renderAllViews();

  const prof = state.profiles.find((p) => p.id === profileId);
  showToast(`Perfil activo: ${prof ? prof.name : profileId}`);
}

function createProfile(name) {
  const cleanName = String(name || "").trim();
  if (!cleanName) return;
  const id = `prof_${Date.now()}`;
  state.profiles.push({ id, name: cleanName });
  localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(state.profiles));
  // Inicializar espacio aislado para el nuevo perfil
  localStorage.setItem(`${STORAGE_KEYS.PROFILE_DATA_PREFIX}${id}`, JSON.stringify(createDefaultProfileData()));
  switchProfile(id);
  renderProfilesModal();
  showToast(`Perfil "${cleanName}" creado`);
}

function renameProfile(profileId, newName) {
  const clean = String(newName || "").trim();
  if (!clean) return;
  const target = state.profiles.find((p) => p.id === profileId);
  if (!target) return;
  target.name = clean;
  localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(state.profiles));
  renderAllViews();
  renderProfilesModal();
  showToast("Nombre de perfil actualizado");
}

function deleteProfile(profileId) {
  // Si se elimina el perfil activo, cambiar automáticamente a otro;
  // si se elimina el último, recrear un perfil base por defecto.
  localStorage.removeItem(`${STORAGE_KEYS.PROFILE_DATA_PREFIX}${profileId}`);
  const remaining = state.profiles.filter((p) => p.id !== profileId);

  if (!remaining.length) {
    const fallback = { id: "prof_principal", name: "Principal" };
    state.profiles = [fallback];
    localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(state.profiles));
    localStorage.setItem(`${STORAGE_KEYS.PROFILE_DATA_PREFIX}${fallback.id}`, JSON.stringify(createDefaultProfileData()));
    switchProfile(fallback.id);
  } else {
    state.profiles = remaining;
    localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(state.profiles));
    if (state.activeProfileId === profileId) {
      switchProfile(remaining[0].id);
    } else {
      renderAllViews();
    }
  }
  renderProfilesModal();
  showToast("Perfil eliminado");
}

function toggleFavorite(trackId) {
  const id = normId(trackId);
  if (!id) return;
  const idx = state.profileData.favorites.indexOf(id);
  if (idx >= 0) {
    state.profileData.favorites.splice(idx, 1);
    showToast("Quitado de Me gusta");
  } else {
    state.profileData.favorites.unshift(id);
    showToast("Añadido a Me gusta");
  }
  saveProfileData();
  renderPlayerUI();
  if (state.currentView === "library") renderLibraryView();
}

function isFavorite(trackId) {
  return state.profileData.favorites.includes(normId(trackId));
}

function recordHistory(trackId) {
  const id = normId(trackId);
  if (!id) return;
  const filtered = state.profileData.history.filter((h) => normId(h.trackId) !== id);
  filtered.unshift({ trackId: id, playedAt: Date.now() });
  state.profileData.history = filtered.slice(0, 60);
  saveProfileData();
}

function createPlaylist(name) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  const pl = {
    id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    trackIds: []
  };
  state.profileData.playlists.push(pl);
  state.selectedPlaylistId = pl.id;
  saveProfileData();
  return pl;
}

function addTrackToPlaylist(playlistId, trackId) {
  const pl = state.profileData.playlists.find((p) => p.id === playlistId);
  const id = normId(trackId);
  if (!pl || !id) return;
  if (!pl.trackIds.includes(id)) {
    pl.trackIds.push(id);
    saveProfileData();
    showToast(`Añadida a "${pl.name}"`);
  } else {
    showToast(`Ya está en "${pl.name}"`);
  }
  renderLibraryView();
}

function removeTrackFromPlaylist(playlistId, trackId) {
  const pl = state.profileData.playlists.find((p) => p.id === playlistId);
  const id = normId(trackId);
  if (!pl) return;
  pl.trackIds = pl.trackIds.filter((tid) => normId(tid) !== id);
  saveProfileData();
  renderLibraryView();
  showToast("Canción quitada de la playlist");
}

/* ==========================================================================
   Edición, Alta, Baja, Borrado R2, Fusión y Exportación de Catálogo
   ========================================================================== */
function saveTrackEdit(trackId, fields) {
  const id = normId(trackId);
  const existing = getTrackById(id);
  if (!existing) return;

  state.editsById[id] = {
    titulo: (fields.titulo || "").trim() || existing.titulo,
    artista: (fields.artista || "").trim() || existing.artista,
    album: (fields.album || "").trim() || "Álbum",
    urlPortada: (fields.urlPortada || "").trim()
  };

  if (fields.urlPortada !== undefined) {
    state.coversMap[id] = (fields.urlPortada || "").trim();
  }

  saveGlobalState();
  renderAllViews();
  renderPlayerUI();
  showToast("Metadatos actualizados");
}

function revertTrackEdit(trackId) {
  const id = normId(trackId);
  delete state.editsById[id];
  saveGlobalState();
  renderAllViews();
  renderPlayerUI();
  showToast("Revertido a datos originales");
}

function addManualTrack({ urlAudio, titulo, artista, album, urlPortada }) {
  const fullUrl = normalizeAudioUrl(urlAudio);
  if (!fullUrl) {
    showToast("Indica una URL o archivo de audio válido.");
    return;
  }
  const newId = `custom_${Date.now()}`;
  const cleanCover = (urlPortada || "").trim();
  const trackObj = {
    id: newId,
    titulo: (titulo || "").trim() || "Nueva canción",
    artista: (artista || "").trim() || "Artista",
    album: (album || "").trim() || "Álbum",
    urlAudio: fullUrl,
    urlPortada: cleanCover
  };

  state.addedTracks.push(trackObj);
  if (cleanCover) {
    state.coversMap[newId] = cleanCover;
  }
  saveGlobalState();
  renderAllViews();
  showToast(`Agregada: ${trackObj.titulo}`);
}

function removeTrackFromCatalog(trackId, markForR2) {
  const id = normId(trackId);
  const track = getTrackById(id);
  if (!track) return;

  if (markForR2) {
    const key = extractR2KeyFromUrl(track.urlAudio);
    if (key) {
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

  state.removedIds.add(id);
  state.addedTracks = state.addedTracks.filter((t) => normId(t.id) !== id);
  delete state.editsById[id];
  delete state.coversMap[id];

  reconcileR2DeleteQueue();
  saveGlobalState();
  renderAllViews();
  showToast(markForR2 ? "Quitada y marcada para borrar en R2" : "Quitada del catálogo");
}

function mergeExternalCatalogJson(rawJsonText) {
  let parsed;
  try {
    parsed = JSON.parse(rawJsonText);
  } catch (_) {
    showToast("El archivo JSON no es válido.");
    return;
  }

  const incomingList = Array.isArray(parsed)
    ? parsed
    : (Array.isArray(parsed.tracks) ? parsed.tracks : []);

  if (!incomingList.length) {
    showToast("No se encontraron canciones en el JSON.");
    return;
  }

  const existingById = new Set(getEffectiveCatalog().map((t) => normId(t.id)));
  const existingByAudio = new Set(
    getEffectiveCatalog().map((t) => normalizeAudioUrl(t.urlAudio).toLowerCase())
  );

  let addedCount = 0;
  for (let i = 0; i < incomingList.length; i++) {
    const item = incomingList[i];
    if (!item || typeof item !== "object") continue;

    const id = normId(item.id !== undefined ? item.id : `merged_${Date.now()}_${i}`);
    const normUrl = normalizeAudioUrl(item.urlAudio);

    if (state.removedIds.has(id)) continue;
    if (existingById.has(id) || (normUrl && existingByAudio.has(normUrl.toLowerCase()))) {
      continue;
    }

    const cleanCover = typeof item.urlPortada === "string" ? item.urlPortada.trim() : "";
    const mergedTrack = {
      ...item,
      id,
      titulo: (item.titulo || "Sin título").trim(),
      artista: (item.artista || "Artista desconocido").trim(),
      album: (item.album || "Álbum").trim(),
      urlAudio: normUrl,
      urlPortada: cleanCover
    };

    state.addedTracks.push(mergedTrack);
    if (cleanCover && !state.coversMap[id]) {
      state.coversMap[id] = cleanCover;
    }
    existingById.add(id);
    if (normUrl) existingByAudio.add(normUrl.toLowerCase());
    addedCount += 1;
  }

  reconcileR2DeleteQueue();
  saveGlobalState();
  renderAllViews();
  showToast(`Fusión completada: ${addedCount} canciones nuevas añadidas`);
}

function exportUpdatedCatalogJson() {
  // Exportar catálogo actualizado conservando campos originales y ediciones sin filtrar internas de UI
  const internalKeys = new Set(["_internal"]);
  const output = getEffectiveCatalog().map((track) => {
    const clean = {};
    for (const [k, v] of Object.entries(track)) {
      if (!internalKeys.has(k)) {
        clean[k] = v;
      }
    }
    return clean;
  });

  downloadJsonFile("canciones.json", output);
  showToast("Exportado canciones.json");
}

function exportCoversJson() {
  const mapOut = {};
  for (const track of getEffectiveCatalog()) {
    const cover = state.coversMap[track.id] !== undefined ? state.coversMap[track.id] : track.urlPortada;
    if (cover) {
      mapOut[normId(track.id)] = cover;
    }
  }
  downloadJsonFile("portadas.json", mapOut);
  showToast("Exportado portadas.json");
}

function exportR2DeleteJson() {
  reconcileR2DeleteQueue();
  const payload = {
    bucketBase: R2_BUCKET_BASE,
    generatedAt: new Date().toISOString(),
    keys: state.r2DeleteQueue.map((item) => item.key),
    items: state.r2DeleteQueue
  };
  downloadJsonFile("borrar_r2.json", payload);
  showToast(`Exportado borrar_r2.json (${state.r2DeleteQueue.length} keys)`);
}

function exportFullBackupJson() {
  const backup = {
    exportedAt: new Date().toISOString(),
    profiles: state.profiles,
    activeProfileId: state.activeProfileId,
    profileDataById: Object.fromEntries(
      state.profiles.map((p) => {
        let pd = createDefaultProfileData();
        try {
          const raw = localStorage.getItem(`${STORAGE_KEYS.PROFILE_DATA_PREFIX}${p.id}`);
          if (raw) pd = JSON.parse(raw);
        } catch (_) {}
        return [p.id, pd];
      })
    ),
    editsById: state.editsById,
    addedTracks: state.addedTracks,
    removedIds: [...state.removedIds],
    coversMap: state.coversMap,
    r2DeleteQueue: state.r2DeleteQueue,
    offlineMode: state.offlineMode
  };
  downloadJsonFile("r2-sound-respaldo.json", backup);
  showToast("Respaldo JSON exportado");
}

function importFullBackupJson(rawJsonText) {
  let data;
  try {
    data = JSON.parse(rawJsonText);
  } catch (_) {
    showToast("Archivo de respaldo JSON inválido.");
    return;
  }

  if (Array.isArray(data.profiles) && data.profiles.length) {
    state.profiles = data.profiles;
    localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(state.profiles));
  }
  if (data.profileDataById && typeof data.profileDataById === "object") {
    for (const [pid, pdata] of Object.entries(data.profileDataById)) {
      localStorage.setItem(`${STORAGE_KEYS.PROFILE_DATA_PREFIX}${pid}`, JSON.stringify(pdata));
    }
  }
  if (data.editsById) state.editsById = data.editsById;
  if (Array.isArray(data.addedTracks)) state.addedTracks = data.addedTracks;
  if (Array.isArray(data.removedIds)) state.removedIds = new Set(data.removedIds.map(normId));
  if (data.coversMap) state.coversMap = data.coversMap;
  if (Array.isArray(data.r2DeleteQueue)) state.r2DeleteQueue = data.r2DeleteQueue;
  if (typeof data.offlineMode === "boolean") state.offlineMode = data.offlineMode;

  reconcileR2DeleteQueue();
  saveGlobalState();
  ensureValidProfiles();
  if (data.activeProfileId && state.profiles.some((p) => p.id === data.activeProfileId)) {
    state.activeProfileId = data.activeProfileId;
    localStorage.setItem(STORAGE_KEYS.ACTIVE_PROFILE, state.activeProfileId);
  }
  loadProfileData(state.activeProfileId);
  restoreSessionFromProfile(false);
  renderAllViews();
  showToast("Respaldo restaurado correctamente");
}

/* ==========================================================================
   Renderizado de Vistas (Inicio, Buscar, Biblioteca y Reproductores)
   ========================================================================== */
function setActiveView(viewName) {
  state.currentView = viewName;
  ["home", "search", "library"].forEach((v) => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.classList.toggle("active", v === viewName);
  });

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });

  const titles = {
    home: "Inicio",
    search: "Buscar",
    library: "Biblioteca"
  };
  if (dom.pageTitle) dom.pageTitle.textContent = titles[viewName] || "Inicio";

  if (viewName === "home") renderHomeView();
  else if (viewName === "search") renderSearchView();
  else if (viewName === "library") renderLibraryView();

  if (dom.mainContent) dom.mainContent.scrollTop = 0;
}

function renderPendingIndicators() {
  const { totalCatalogChanges, r2Count, editedCount, addedCount, removedCount } = getPendingSummary();
  const label = totalCatalogChanges > 0
    ? `${totalCatalogChanges} cambio(s) · ${r2Count} R2`
    : r2Count > 0 ? `${r2Count} en cola R2` : "Sin cambios";

  if (dom.pendingChangesBadge) {
    dom.pendingChangesBadge.textContent = label;
    dom.pendingChangesBadge.classList.toggle("has-changes", totalCatalogChanges > 0 || r2Count > 0);
  }
  if (dom.sidebarPendingChanges) {
    dom.sidebarPendingChanges.textContent = label;
  }
  if (dom.catalogChangesDetail) {
    dom.catalogChangesDetail.textContent =
      `Editadas: ${editedCount} · Agregadas/fusionadas: ${addedCount} · Quitadas: ${removedCount} · Pendientes borrar R2: ${r2Count}`;
  }
}

function renderProfileSwitches() {
  const activeProf = state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
  if (dom.mobileProfileLabel && activeProf) {
    dom.mobileProfileLabel.textContent = activeProf.name;
  }
  if (dom.sidebarProfileMeta && activeProf) {
    dom.sidebarProfileMeta.textContent =
      `Perfil: ${activeProf.name} · ${state.profileData.favorites.length} favs · ${state.profileData.playlists.length} playlists`;
  }

  [dom.sidebarProfileSelect, dom.libraryProfileSelect].forEach((sel) => {
    if (!sel) return;
    sel.innerHTML = "";
    for (const p of state.profiles) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      opt.selected = p.id === state.activeProfileId;
      sel.appendChild(opt);
    }
  });

  [dom.sidebarOfflineSwitch, dom.libraryOfflineSwitch].forEach((sw) => {
    if (sw) sw.checked = Boolean(state.offlineMode);
  });
}

function createTrackRowElement(track, contextName, queueIds, indexInQueue, extraOptions = {}) {
  const row = document.createElement("div");
  row.className = "track-row";
  row.dataset.trackId = track.id;

  const isCurrent = state.profileData.session.trackId === track.id;
  if (isCurrent && state.isPlaying) row.classList.add("playing");

  const isOfflineReady = state.offlineTrackIds.has(track.id);
  const unavailableInOffline = state.offlineMode && !isOfflineReady;
  if (unavailableInOffline) row.classList.add("unavailable-offline");

  const coverBox = document.createElement("div");
  coverBox.className = "cover-box track-row-cover";
  renderCoverBox(coverBox, track);

  const info = document.createElement("div");
  info.className = "track-row-info";
  info.innerHTML = `
    <div class="track-row-title">${escapeHtml(track.titulo)}</div>
    <div class="track-row-sub">${escapeHtml(track.artista)} · ${escapeHtml(track.album)}</div>
  `;

  const badges = document.createElement("div");
  badges.className = "track-badges";
  if (isOfflineReady) {
    const dot = document.createElement("span");
    dot.className = "offline-dot";
    dot.textContent = "Offline";
    badges.appendChild(dot);
  }

  const actionsBtn = document.createElement("button");
  actionsBtn.type = "button";
  actionsBtn.className = "row-action-btn";
  actionsBtn.setAttribute("aria-label", `Opciones para ${track.titulo}`);
  actionsBtn.textContent = "•••";
  actionsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openTrackActionsModal(track.id);
  });

  row.addEventListener("click", () => {
    if (unavailableInOffline) {
      showToast("No descargada para Modo Offline.");
      return;
    }
    setQueueAndPlay(queueIds, indexInQueue, contextName);
  });

  row.appendChild(coverBox);
  row.appendChild(info);
  row.appendChild(badges);

  if (extraOptions.onRemoveFromPlaylist) {
    const rmBtn = document.createElement("button");
    rmBtn.type = "button";
    rmBtn.className = "row-action-btn danger-text";
    rmBtn.title = "Quitar de la playlist";
    rmBtn.textContent = "✕";
    rmBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      extraOptions.onRemoveFromPlaylist(track.id);
    });
    row.appendChild(rmBtn);
  }

  row.appendChild(actionsBtn);
  return row;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderHomeView() {
  const catalog = getEffectiveCatalog();
  if (dom.catalogSummaryText) {
    dom.catalogSummaryText.textContent =
      `${catalog.length} canciones en catálogo · ${state.offlineTrackIds.size} guardadas offline`;
  }
  if (dom.homeAllTracksCount) {
    dom.homeAllTracksCount.textContent = `${catalog.length} pistas`;
  }

  // Recientes del perfil activo
  const recentTracks = state.profileData.history
    .map((h) => getTrackById(h.trackId))
    .filter(Boolean)
    .slice(0, 8);

  if (dom.recentCountLabel) {
    dom.recentCountLabel.textContent = recentTracks.length ? `${recentTracks.length} recientes` : "";
  }
  if (dom.homeRecentGrid) {
    dom.homeRecentGrid.innerHTML = "";
    if (!recentTracks.length) {
      dom.homeRecentGrid.innerHTML = `<div class="muted-xs">Aún no hay reproducciones en este perfil.</div>`;
    } else {
      const recentIds = recentTracks.map((t) => t.id);
      recentTracks.forEach((track, idx) => {
        const card = document.createElement("div");
        card.className = "media-card";
        const cBox = document.createElement("div");
        cBox.className = "cover-box";
        renderCoverBox(cBox, track);
        card.innerHTML += `
          <div class="media-card-title">${escapeHtml(track.titulo)}</div>
          <div class="media-card-sub">${escapeHtml(track.artista)}</div>
        `;
        card.prepend(cBox);
        card.addEventListener("click", () => {
          setQueueAndPlay(recentIds, idx, "Reproducidos recientemente");
        });
        dom.homeRecentGrid.appendChild(card);
      });
    }
  }

  // Agrupación dinámica por artistas
  const artistMap = new Map();
  for (const track of catalog) {
    const artistName = (track.artista || "Artista desconocido").trim();
    if (!artistMap.has(artistName)) artistMap.set(artistName, []);
    artistMap.get(artistName).push(track);
  }

  if (dom.homeArtistsGrid) {
    dom.homeArtistsGrid.innerHTML = "";
    for (const [artistName, tracks] of artistMap.entries()) {
      const card = document.createElement("div");
      card.className = "media-card";
      const cBox = document.createElement("div");
      cBox.className = "cover-box";
      const sampleTrack = tracks.find((t) => t.urlPortada) || tracks[0];
      renderCoverBox(cBox, sampleTrack ? { ...sampleTrack, titulo: artistName, artista: "" } : artistName, "ARTISTA");
      card.appendChild(cBox);
      card.innerHTML += `
        <div class="media-card-title">${escapeHtml(artistName)}</div>
        <div class="media-card-sub">${tracks.length} ${tracks.length === 1 ? "canción" : "canciones"}</div>
      `;
      card.addEventListener("click", () => {
        openDetailModal("artist", artistName, tracks.map((t) => t.id));
      });
      dom.homeArtistsGrid.appendChild(card);
    }
  }

  // Agrupación dinámica por álbumes
  const albumMap = new Map();
  for (const track of catalog) {
    const albumName = (track.album || "Álbum").trim();
    const key = `${albumName}|||${(track.artista || "").trim()}`;
    if (!albumMap.has(key)) {
      albumMap.set(key, { albumName, artistName: track.artista || "", tracks: [] });
    }
    albumMap.get(key).tracks.push(track);
  }

  if (dom.homeAlbumsGrid) {
    dom.homeAlbumsGrid.innerHTML = "";
    for (const { albumName, artistName, tracks } of albumMap.values()) {
      const card = document.createElement("div");
      card.className = "media-card";
      const cBox = document.createElement("div");
      cBox.className = "cover-box";
      const sampleTrack = tracks.find((t) => t.urlPortada) || tracks[0];
      renderCoverBox(cBox, sampleTrack ? { ...sampleTrack, titulo: albumName, artista: artistName } : albumName, "ÁLBUM");
      card.appendChild(cBox);
      card.innerHTML += `
        <div class="media-card-title">${escapeHtml(albumName)}</div>
        <div class="media-card-sub">${escapeHtml(artistName)} · ${tracks.length} pistas</div>
      `;
      card.addEventListener("click", () => {
        openDetailModal("album", albumName, tracks.map((t) => t.id), artistName);
      });
      dom.homeAlbumsGrid.appendChild(card);
    }
  }

  // Lista completa de canciones
  if (dom.homeTracksList) {
    dom.homeTracksList.innerHTML = "";
    const allIds = catalog.map((t) => t.id);
    catalog.forEach((track, idx) => {
      dom.homeTracksList.appendChild(
        createTrackRowElement(track, "Catálogo principal", allIds, idx)
      );
    });
  }
}

function renderSearchView() {
  if (!dom.searchResultsContainer) return;
  const q = (dom.searchInput ? dom.searchInput.value : "").trim().toLowerCase();
  const filter = state.searchFilter || "all";
  let catalog = getEffectiveCatalog();

  if (filter === "offline") {
    catalog = catalog.filter((t) => state.offlineTrackIds.has(t.id));
  }

  const matchedTracks = catalog.filter((t) => {
    if (!q) return true;
    return (
      (t.titulo || "").toLowerCase().includes(q) ||
      (t.artista || "").toLowerCase().includes(q) ||
      (t.album || "").toLowerCase().includes(q)
    );
  });

  const artistNames = [...new Set(matchedTracks.map((t) => t.artista).filter(Boolean))];
  const albumPairs = [...new Map(
    matchedTracks.map((t) => [`${t.album}|||${t.artista}`, { album: t.album, artist: t.artista }])
  ).values()];

  dom.searchResultsContainer.innerHTML = "";

  if ((filter === "all" || filter === "artists") && artistNames.length) {
    const sec = document.createElement("div");
    sec.innerHTML = `<div class="block-header"><h3>Artistas (${artistNames.length})</h3></div>`;
    const grid = document.createElement("div");
    grid.className = "uniform-grid";
    artistNames.forEach((name) => {
      const tracks = matchedTracks.filter((t) => t.artista === name);
      const card = document.createElement("div");
      card.className = "media-card";
      const cBox = document.createElement("div");
      cBox.className = "cover-box";
      renderCoverBox(cBox, tracks[0] || name, "ARTISTA");
      card.appendChild(cBox);
      card.innerHTML += `<div class="media-card-title">${escapeHtml(name)}</div><div class="media-card-sub">${tracks.length} pistas</div>`;
      card.addEventListener("click", () => openDetailModal("artist", name, tracks.map((x) => x.id)));
      grid.appendChild(card);
    });
    sec.appendChild(grid);
    dom.searchResultsContainer.appendChild(sec);
  }

  if ((filter === "all" || filter === "albums") && albumPairs.length) {
    const sec = document.createElement("div");
    sec.innerHTML = `<div class="block-header"><h3>Álbumes (${albumPairs.length})</h3></div>`;
    const grid = document.createElement("div");
    grid.className = "uniform-grid";
    albumPairs.forEach(({ album, artist }) => {
      const tracks = matchedTracks.filter((t) => t.album === album && t.artista === artist);
      const card = document.createElement("div");
      card.className = "media-card";
      const cBox = document.createElement("div");
      cBox.className = "cover-box";
      renderCoverBox(cBox, tracks[0] || album, "ÁLBUM");
      card.appendChild(cBox);
      card.innerHTML += `<div class="media-card-title">${escapeHtml(album)}</div><div class="media-card-sub">${escapeHtml(artist)}</div>`;
      card.addEventListener("click", () => openDetailModal("album", album, tracks.map((x) => x.id), artist));
      grid.appendChild(card);
    });
    sec.appendChild(grid);
    dom.searchResultsContainer.appendChild(sec);
  }

  if (filter !== "artists" && filter !== "albums") {
    const sec = document.createElement("div");
    sec.innerHTML = `<div class="block-header"><h3>Canciones (${matchedTracks.length})</h3></div>`;
    const list = document.createElement("div");
    list.className = "track-list";
    const ids = matchedTracks.map((t) => t.id);
    matchedTracks.forEach((t, idx) => {
      list.appendChild(createTrackRowElement(t, "Resultados de búsqueda", ids, idx));
    });
    sec.appendChild(list);
    dom.searchResultsContainer.appendChild(sec);
  }
}

function renderLibraryView() {
  renderProfileSwitches();
  renderPendingIndicators();

  // Favoritos
  if (dom.favoritesList) {
    dom.favoritesList.innerHTML = "";
    const favTracks = state.profileData.favorites.map(getTrackById).filter(Boolean);
    if (!favTracks.length) {
      dom.favoritesList.innerHTML = `<div class="muted-xs">Aún no has marcado canciones como "Me gusta".</div>`;
    } else {
      const ids = favTracks.map((t) => t.id);
      favTracks.forEach((t, idx) => {
        dom.favoritesList.appendChild(createTrackRowElement(t, "Me gusta", ids, idx));
      });
    }
  }

  // Playlists
  renderPlaylistsSection();

  // Historial
  if (dom.historyList) {
    dom.historyList.innerHTML = "";
    const histTracks = state.profileData.history.map((h) => getTrackById(h.trackId)).filter(Boolean);
    if (!histTracks.length) {
      dom.historyList.innerHTML = `<div class="muted-xs">El historial reciente está vacío.</div>`;
    } else {
      const ids = histTracks.map((t) => t.id);
      histTracks.forEach((t, idx) => {
        dom.historyList.appendChild(createTrackRowElement(t, "Historial reciente", ids, idx));
      });
    }
  }

  // Lista R2 pendientes de borrado
  reconcileR2DeleteQueue();
  if (dom.r2DeleteList) {
    dom.r2DeleteList.innerHTML = "";
    if (!state.r2DeleteQueue.length) {
      dom.r2DeleteList.innerHTML = `<div class="muted-xs">No hay keys pendientes para borrar en R2.</div>`;
    } else {
      state.r2DeleteQueue.forEach((item, idx) => {
        const div = document.createElement("div");
        div.className = "r2-delete-item";
        div.innerHTML = `<span>${escapeHtml(item.key)}</span>`;
        const unmarkBtn = document.createElement("button");
        unmarkBtn.type = "button";
        unmarkBtn.className = "text-link-btn";
        unmarkBtn.textContent = "Quitar";
        unmarkBtn.addEventListener("click", () => {
          state.r2DeleteQueue.splice(idx, 1);
          saveGlobalState();
          renderLibraryView();
          renderPendingIndicators();
        });
        div.appendChild(unmarkBtn);
        dom.r2DeleteList.appendChild(div);
      });
    }
  }
}

function renderPlaylistsSection() {
  if (dom.sidebarPlaylistList) {
    dom.sidebarPlaylistList.innerHTML = "";
    state.profileData.playlists.forEach((pl) => {
      const li = document.createElement("li");
      li.className = "side-playlist-item";
      li.innerHTML = `<span>${escapeHtml(pl.name)}</span><span class="muted-xs">${pl.trackIds.length}</span>`;
      li.addEventListener("click", () => {
        state.selectedPlaylistId = pl.id;
        setActiveView("library");
        switchLibraryTab("playlists");
      });
      dom.sidebarPlaylistList.appendChild(li);
    });
  }

  if (!dom.playlistsContainer) return;
  dom.playlistsContainer.innerHTML = "";
  for (const pl of state.profileData.playlists) {
    const card = document.createElement("div");
    card.className = `playlist-card ${state.selectedPlaylistId === pl.id ? "selected" : ""}`;
    card.innerHTML = `
      <div class="media-card-title">${escapeHtml(pl.name)}</div>
      <div class="media-card-sub">${pl.trackIds.length} canciones</div>
    `;
    card.addEventListener("click", () => {
      state.selectedPlaylistId = pl.id;
      renderPlaylistsSection();
    });
    dom.playlistsContainer.appendChild(card);
  }

  const selectedPl = state.profileData.playlists.find((p) => p.id === state.selectedPlaylistId);
  if (!dom.playlistDetailPanel) return;
  if (!selectedPl) {
    dom.playlistDetailPanel.classList.add("hidden");
    return;
  }

  dom.playlistDetailPanel.classList.remove("hidden");
  if (dom.selectedPlaylistTitle) dom.selectedPlaylistTitle.textContent = selectedPl.name;
  const tracks = selectedPl.trackIds.map(getTrackById).filter(Boolean);
  if (dom.selectedPlaylistCount) dom.selectedPlaylistCount.textContent = `${tracks.length} canciones`;

  if (dom.selectedPlaylistTracks) {
    dom.selectedPlaylistTracks.innerHTML = "";
    const ids = tracks.map((t) => t.id);
    tracks.forEach((t, idx) => {
      dom.selectedPlaylistTracks.appendChild(
        createTrackRowElement(t, `Playlist: ${selectedPl.name}`, ids, idx, {
          onRemoveFromPlaylist: (tid) => removeTrackFromPlaylist(selectedPl.id, tid)
        })
      );
    });
  }
}

function switchLibraryTab(tabName) {
  state.activeLibTab = tabName;
  document.querySelectorAll(".tab-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.libTab === tabName);
  });
  document.querySelectorAll(".lib-tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `lib-tab-${tabName}`);
  });
  renderLibraryView();
}

function renderPlayerUI() {
  const track = getTrackById(state.profileData.session.trackId);
  if (!track) {
    if (dom.miniPlayer) dom.miniPlayer.classList.add("hidden");
    return;
  }

  if (dom.miniPlayer) dom.miniPlayer.classList.remove("hidden");

  if (dom.miniTitle) dom.miniTitle.textContent = track.titulo;
  if (dom.miniArtist) dom.miniArtist.textContent = track.artista;
  if (dom.miniCoverBox) renderCoverBox(dom.miniCoverBox, track);
  if (dom.miniPlayPauseBtn) dom.miniPlayPauseBtn.textContent = state.isPlaying ? "❚❚" : "▶";

  if (dom.fpContextValue) {
    dom.fpContextValue.textContent = state.profileData.session.contextName || "Catálogo principal";
  }
  if (dom.fpTitle) dom.fpTitle.textContent = track.titulo;
  if (dom.fpArtist) dom.fpArtist.textContent = track.artista;
  if (dom.fpAlbum) dom.fpAlbum.textContent = track.album;
  if (dom.fpCoverBox) renderCoverBox(dom.fpCoverBox, track);
  if (dom.fpPlayPauseBtn) dom.fpPlayPauseBtn.textContent = state.isPlaying ? "❚❚" : "▶";

  const fav = isFavorite(track.id);
  if (dom.fpLikeBtn) {
    dom.fpLikeBtn.textContent = fav ? "♥" : "♡";
    dom.fpLikeBtn.classList.toggle("active", fav);
  }

  if (dom.fpShuffleBtn) {
    dom.fpShuffleBtn.classList.toggle("active", Boolean(state.profileData.session.shuffle));
  }

  const rep = state.profileData.session.repeatMode || "off";
  if (dom.fpRepeatBtn) {
    dom.fpRepeatBtn.classList.toggle("active", rep !== "off");
    dom.fpRepeatBtn.textContent = rep === "one" ? "🔂" : "🔁";
  }

  if (dom.fpDownloadTrackBtn) {
    const saved = state.offlineTrackIds.has(track.id);
    dom.fpDownloadTrackBtn.textContent = saved ? "✓ Guardada offline" : "⬇ Guardar offline";
  }

  renderProgressUI();
  renderQueueList();
}

function renderProgressUI() {
  const cur = state.currentTimeSec || 0;
  const dur = state.durationSec || 0;
  const pct = dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;

  if (dom.miniProgressFill) dom.miniProgressFill.style.width = `${pct}%`;
  if (dom.fpProgressFill) dom.fpProgressFill.style.width = `${pct}%`;
  if (dom.fpProgressThumb) {
    dom.fpProgressThumb.style.left = `${pct}%`;
  }
  if (dom.fpProgressTrack) {
    dom.fpProgressTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
  }
  if (dom.fpCurrentTime) dom.fpCurrentTime.textContent = formatTime(cur);
  if (dom.fpDuration) dom.fpDuration.textContent = formatTime(dur);
}

function renderQueueList() {
  if (!dom.fpQueueList) return;
  dom.fpQueueList.innerHTML = "";
  if (dom.fpQueueCount) {
    dom.fpQueueCount.textContent = `${state.queueIds.length} ${state.queueIds.length === 1 ? "pista" : "pistas"}`;
  }

  state.queueIds.forEach((tid, idx) => {
    const track = getTrackById(tid);
    if (!track) return;
    const li = document.createElement("li");
    li.className = `fp-queue-item ${idx === state.currentIndex ? "current" : ""}`;

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "fp-queue-play";
    playBtn.textContent = `${track.titulo} · ${track.artista}`;
    playBtn.addEventListener("click", () => {
      loadTrackById(track.id, true, 0);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "row-action-btn";
    delBtn.title = "Quitar de la cola";
    delBtn.textContent = "✕";
    delBtn.addEventListener("click", () => removeFromQueue(idx));

    li.appendChild(playBtn);
    li.appendChild(delBtn);
    dom.fpQueueList.appendChild(li);
  });
}

function renderTrackRowsHighlight() {
  const activeId = state.profileData.session.trackId;
  document.querySelectorAll(".track-row").forEach((row) => {
    const isMatch = row.dataset.trackId === activeId && state.isPlaying;
    row.classList.toggle("playing", isMatch);
  });
}

function renderAllViews() {
  renderProfileSwitches();
  renderPendingIndicators();
  if (state.currentView === "home") renderHomeView();
  else if (state.currentView === "search") renderSearchView();
  else if (state.currentView === "library") renderLibraryView();
  renderPlaylistsSection();
  renderPlayerUI();
}

/* ==========================================================================
   Modales (Detalle Artista/Álbum, Acciones, Editar, Agregar, Quitar, Perfiles)
   ========================================================================== */
function openDetailModal(type, name, trackIds, subtitleArtist = "") {
  state.detailContext = { type, name, trackIds };
  if (!dom.detailModal) return;
  dom.detailModal.classList.remove("hidden");
  if (dom.detailTypeBadge) dom.detailTypeBadge.textContent = type === "artist" ? "Artista" : "Álbum";
  if (dom.detailModalTitle) dom.detailModalTitle.textContent = name;
  if (dom.detailModalSubtitle) {
    dom.detailModalSubtitle.textContent =
      type === "album" && subtitleArtist ? `${subtitleArtist} · ${trackIds.length} pistas` : `${trackIds.length} pistas`;
  }
  const firstTrack = getTrackById(trackIds[0]);
  if (dom.detailCoverBox) renderCoverBox(dom.detailCoverBox, firstTrack || name);

  if (dom.detailTracksList) {
    dom.detailTracksList.innerHTML = "";
    trackIds.forEach((tid, idx) => {
      const t = getTrackById(tid);
      if (t) {
        dom.detailTracksList.appendChild(
          createTrackRowElement(t, `${type === "artist" ? "Artista" : "Álbum"}: ${name}`, trackIds, idx)
        );
      }
    });
  }
}

function openTrackActionsModal(trackId) {
  const track = getTrackById(trackId);
  if (!track || !dom.trackActionsModal) return;
  state.actionTrackId = track.id;
  if (dom.trackActionsTitle) dom.trackActionsTitle.textContent = track.titulo;
  if (dom.trackActionsSubtitle) dom.trackActionsSubtitle.textContent = `${track.artista} · ${track.album}`;
  if (dom.actionToggleFavBtn) {
    dom.actionToggleFavBtn.textContent = isFavorite(track.id) ? "♥ Quitar de Me gusta" : "♡ Añadir a Me gusta";
  }
  if (dom.actionDownloadTrackBtn) {
    dom.actionDownloadTrackBtn.textContent = state.offlineTrackIds.has(track.id)
      ? "✓ Ya guardada offline"
      : "⬇ Descargar para offline";
  }
  dom.trackActionsModal.classList.remove("hidden");
}

function openEditTrackModal(trackId) {
  const track = getTrackById(trackId);
  if (!track || !dom.editTrackModal) return;
  state.actionTrackId = track.id;
  if (dom.editTrackTitleInput) dom.editTrackTitleInput.value = track.titulo || "";
  if (dom.editTrackArtistInput) dom.editTrackArtistInput.value = track.artista || "";
  if (dom.editTrackAlbumInput) dom.editTrackAlbumInput.value = track.album || "";
  if (dom.editTrackCoverInput) dom.editTrackCoverInput.value = track.urlPortada || "";
  dom.editTrackModal.classList.remove("hidden");
}

function openRemoveTrackModal(trackId) {
  const track = getTrackById(trackId);
  if (!track || !dom.removeTrackModal) return;
  state.actionTrackId = track.id;
  if (dom.removeTrackDesc) {
    dom.removeTrackDesc.textContent = `¿Quitar "${track.titulo}" (${track.artista}) del catálogo?`;
  }
  const key = extractR2KeyFromUrl(track.urlAudio);
  if (dom.r2KeyPreview) {
    dom.r2KeyPreview.textContent = key ? `Key R2: ${key}` : "Sin key de R2 detectada";
  }
  if (dom.markForR2DeleteCheckbox) {
    dom.markForR2DeleteCheckbox.checked = Boolean(key);
    dom.markForR2DeleteCheckbox.disabled = !key;
  }
  dom.removeTrackModal.classList.remove("hidden");
}

function renderProfilesModal() {
  if (!dom.profilesList) return;
  dom.profilesList.innerHTML = "";
  for (const prof of state.profiles) {
    const item = document.createElement("div");
    item.className = `profile-item-card ${prof.id === state.activeProfileId ? "active" : ""}`;

    const nameSpan = document.createElement("span");
    nameSpan.style.fontWeight = "600";
    nameSpan.textContent = prof.name + (prof.id === state.activeProfileId ? " (Activo)" : "");

    const btns = document.createElement("div");
    btns.className = "button-wrap-row";

    if (prof.id !== state.activeProfileId) {
      const selBtn = document.createElement("button");
      selBtn.type = "button";
      selBtn.className = "btn-pastel btn-xs";
      selBtn.textContent = "Usar";
      selBtn.addEventListener("click", () => {
        switchProfile(prof.id);
        renderProfilesModal();
      });
      btns.appendChild(selBtn);
    }

    const renBtn = document.createElement("button");
    renBtn.type = "button";
    renBtn.className = "btn-secondary btn-xs";
    renBtn.textContent = "Renombrar";
    renBtn.addEventListener("click", () => {
      const nextName = window.prompt("Nuevo nombre para el perfil:", prof.name);
      if (nextName && nextName.trim()) renameProfile(prof.id, nextName);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-danger btn-xs";
    delBtn.textContent = "Eliminar";
    delBtn.addEventListener("click", () => deleteProfile(prof.id));

    btns.appendChild(renBtn);
    btns.appendChild(delBtn);

    item.appendChild(nameSpan);
    item.appendChild(btns);
    dom.profilesList.appendChild(item);
  }
}

function openPlaylistPickerModal(trackId) {
  state.actionTrackId = trackId;
  if (!dom.playlistPickerList || !dom.playlistPickerModal) return;
  dom.playlistPickerList.innerHTML = "";
  for (const pl of state.profileData.playlists) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sheet-item";
    btn.textContent = `${pl.name} (${pl.trackIds.length})`;
    btn.addEventListener("click", () => {
      addTrackToPlaylist(pl.id, trackId);
      dom.playlistPickerModal.classList.add("hidden");
    });
    dom.playlistPickerList.appendChild(btn);
  }
  dom.playlistPickerModal.classList.remove("hidden");
}

/* ==========================================================================
   Restauración de Sesión y Vinculación de Eventos UI
   ========================================================================== */
function restoreSessionFromProfile(autoPlay = false) {
  const sess = state.profileData.session || {};
  state.queueIds = Array.isArray(sess.queueIds) ? sess.queueIds.map(normId).filter(Boolean) : [];
  if (!state.queueIds.length) {
    state.queueIds = getEffectiveCatalog().map((t) => t.id);
  }
  const savedTrackId = sess.trackId && getTrackById(sess.trackId) ? normId(sess.trackId) : state.queueIds[0];
  if (savedTrackId) {
    loadTrackById(savedTrackId, autoPlay, sess.positionSec || 0);
  }
}

function bindUIEvents() {
  // Navegación principal (Sidebar + Bottom Nav)
  document.querySelectorAll(".nav-btn, .bottom-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const view = btn.dataset.view;
      if (view) setActiveView(view);
    });
  });

  // Inicio: reproducir todo / aleatorio
  dom.homePlayAllBtn?.addEventListener("click", () => {
    const ids = getEffectiveCatalog().map((t) => t.id);
    setQueueAndPlay(ids, 0, "Catálogo completo");
  });

  dom.homeShuffleAllBtn?.addEventListener("click", () => {
    const ids = getEffectiveCatalog().map((t) => t.id);
    if (!ids.length) return;
    state.profileData.session.shuffle = true;
    saveProfileData();
    const startIdx = Math.floor(Math.random() * ids.length);
    setQueueAndPlay(ids, startIdx, "Aleatorio del catálogo");
  });

  // Búsqueda
  dom.searchInput?.addEventListener("input", () => renderSearchView());
  dom.clearSearchBtn?.addEventListener("click", () => {
    if (dom.searchInput) dom.searchInput.value = "";
    renderSearchView();
  });
  dom.searchFilterChips?.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip-btn");
    if (!chip) return;
    state.searchFilter = chip.dataset.filter || "all";
    dom.searchFilterChips.querySelectorAll(".chip-btn").forEach((c) => c.classList.toggle("active", c === chip));
    renderSearchView();
  });

  // Modo offline y descarga
  [dom.sidebarOfflineSwitch, dom.libraryOfflineSwitch].forEach((sw) => {
    sw?.addEventListener("change", (e) => {
      state.offlineMode = Boolean(e.target.checked);
      saveGlobalState();
      renderProfileSwitches();
      renderAllViews();
      showToast(state.offlineMode ? "Modo Offline activado" : "Modo Offline desactivado");
    });
  });

  [dom.sidebarDownloadAllBtn, dom.libraryDownloadAllBtn].forEach((btn) => {
    btn?.addEventListener("click", () => downloadAllTracksOffline());
  });

  [dom.sidebarClearCacheBtn, dom.libraryClearCacheBtn].forEach((btn) => {
    btn?.addEventListener("click", () => clearOfflineCache());
  });

  // Perfiles
  const openProfiles = () => {
    renderProfilesModal();
    dom.profilesModal?.classList.remove("hidden");
  };
  dom.openProfilesModalBtn?.addEventListener("click", openProfiles);
  dom.mobileProfileBtn?.addEventListener("click", openProfiles);
  dom.libraryManageProfilesBtn?.addEventListener("click", openProfiles);
  dom.closeProfilesModalBtn?.addEventListener("click", () => dom.profilesModal?.classList.add("hidden"));

  [dom.sidebarProfileSelect, dom.libraryProfileSelect].forEach((sel) => {
    sel?.addEventListener("change", (e) => switchProfile(e.target.value));
  });

  dom.quickNewProfileBtn?.addEventListener("click", () => {
    const name = window.prompt("Nombre del nuevo perfil:");
    if (name && name.trim()) createProfile(name);
  });

  dom.createProfileForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = dom.newProfileNameInput?.value || "";
    if (val.trim()) {
      createProfile(val);
      dom.newProfileNameInput.value = "";
    }
  });

  // Pestañas Biblioteca
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.libTab) switchLibraryTab(btn.dataset.libTab);
    });
  });

  // Favoritos, Playlists e Historial
  dom.playFavoritesBtn?.addEventListener("click", () => {
    setQueueAndPlay(state.profileData.favorites, 0, "Me gusta");
  });

  const handleNewPlaylist = () => {
    const name = window.prompt("Nombre de la nueva playlist:");
    if (name && name.trim()) {
      createPlaylist(name);
      renderLibraryView();
      showToast(`Playlist "${name.trim()}" creada`);
    }
  };
  dom.createPlaylistBtn?.addEventListener("click", handleNewPlaylist);
  dom.sidebarCreatePlaylistBtn?.addEventListener("click", handleNewPlaylist);

  dom.playSelectedPlaylistBtn?.addEventListener("click", () => {
    const pl = state.profileData.playlists.find((p) => p.id === state.selectedPlaylistId);
    if (pl && pl.trackIds.length) {
      setQueueAndPlay(pl.trackIds, 0, `Playlist: ${pl.name}`);
    } else {
      showToast("La playlist está vacía.");
    }
  });

  dom.renameSelectedPlaylistBtn?.addEventListener("click", () => {
    const pl = state.profileData.playlists.find((p) => p.id === state.selectedPlaylistId);
    if (!pl) return;
    const next = window.prompt("Nuevo nombre de la playlist:", pl.name);
    if (next && next.trim()) {
      pl.name = next.trim();
      saveProfileData();
      renderLibraryView();
      showToast("Playlist renombrada");
    }
  });

  dom.deleteSelectedPlaylistBtn?.addEventListener("click", () => {
    if (!state.selectedPlaylistId) return;
    state.profileData.playlists = state.profileData.playlists.filter((p) => p.id !== state.selectedPlaylistId);
    state.selectedPlaylistId = null;
    saveProfileData();
    renderLibraryView();
    showToast("Playlist eliminada");
  });

  dom.clearHistoryBtn?.addEventListener("click", () => {
    state.profileData.history = [];
    saveProfileData();
    renderLibraryView();
    showToast("Historial limpiado");
  });

  // Respaldo JSON completo (Exportar / Importar)
  dom.exportStateJsonBtn?.addEventListener("click", () => exportFullBackupJson());
  dom.importStateJsonInput?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importFullBackupJson(String(reader.result || ""));
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  // Catálogo: Agregar, Fusionar JSON, Exportar canciones.json
  const openAddSong = () => dom.addTrackModal?.classList.remove("hidden");
  dom.headerAddSongBtn?.addEventListener("click", openAddSong);
  dom.libAddSongBtn?.addEventListener("click", openAddSong);
  dom.closeAddTrackBtn?.addEventListener("click", () => dom.addTrackModal?.classList.add("hidden"));
  dom.cancelAddTrackBtn?.addEventListener("click", () => dom.addTrackModal?.classList.add("hidden"));

  dom.addTrackForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    addManualTrack({
      urlAudio: dom.addTrackUrlInput?.value || "",
      titulo: dom.addTrackTitleInput?.value || "",
      artista: dom.addTrackArtistInput?.value || "",
      album: dom.addTrackAlbumInput?.value || "",
      urlPortada: dom.addTrackCoverInput?.value || ""
    });
    dom.addTrackForm.reset();
    dom.addTrackModal?.classList.add("hidden");
  });

  dom.mergeCatalogJsonInput?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      mergeExternalCatalogJson(String(reader.result || ""));
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  const exportCat = () => exportUpdatedCatalogJson();
  dom.headerExportCatalogBtn?.addEventListener("click", exportCat);
  dom.sidebarExportCatalogBtn?.addEventListener("click", exportCat);
  dom.libExportCatalogBtn?.addEventListener("click", exportCat);

  // Portadas: Exportar, Importar y Sincronizar portadas.json
  dom.exportCoversJsonBtn?.addEventListener("click", () => exportCoversJson());
  dom.importCoversJsonInput?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const mapObj = parsed && parsed.covers && typeof parsed.covers === "object" ? parsed.covers : parsed;
        applyCoversObject(mapObj);
        renderAllViews();
        renderPlayerUI();
        showToast("portadas.json aplicado");
      } catch (_) {
        showToast("Archivo portadas.json inválido");
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  dom.reloadRemoteCoversBtn?.addEventListener("click", async () => {
    await fetchCoversFromNetwork();
    renderAllViews();
    renderPlayerUI();
    showToast("Portadas sincronizadas");
  });

  // Borrado en R2
  dom.exportR2DeleteJsonBtn?.addEventListener("click", () => exportR2DeleteJson());
  dom.clearR2DeleteListBtn?.addEventListener("click", () => {
    state.r2DeleteQueue = [];
    saveGlobalState();
    renderLibraryView();
    renderPendingIndicators();
    showToast("Lista de pendientes R2 limpiada");
  });

  // Mini reproductor y Full Player
  dom.miniOpenFullBtn?.addEventListener("click", () => {
    dom.fullPlayerModal?.classList.remove("hidden");
    renderPlayerUI();
  });
  dom.fpMinimizeBtn?.addEventListener("click", () => {
    dom.fullPlayerModal?.classList.add("hidden");
  });

  dom.miniPlayPauseBtn?.addEventListener("click", () => togglePlayPause());
  dom.fpPlayPauseBtn?.addEventListener("click", () => togglePlayPause());
  dom.miniNextBtn?.addEventListener("click", () => playNextTrack(false));
  dom.fpNextBtn?.addEventListener("click", () => playNextTrack(false));
  dom.miniPrevBtn?.addEventListener("click", () => playPrevTrack());
  dom.fpPrevBtn?.addEventListener("click", () => playPrevTrack());

  dom.fpShuffleBtn?.addEventListener("click", () => toggleShuffle());
  dom.fpRepeatBtn?.addEventListener("click", () => cycleRepeatMode());

  dom.fpLikeBtn?.addEventListener("click", () => {
    const id = state.profileData.session.trackId;
    if (id) toggleFavorite(id);
  });

  dom.fpDownloadTrackBtn?.addEventListener("click", () => {
    const id = state.profileData.session.trackId;
    if (id) downloadTrackOffline(id);
  });

  dom.fpEditTrackBtn?.addEventListener("click", () => {
    const id = state.profileData.session.trackId;
    if (id) openEditTrackModal(id);
  });

  dom.fpOptionsBtn?.addEventListener("click", () => {
    const id = state.profileData.session.trackId;
    if (id) openTrackActionsModal(id);
  });

  dom.fpClearQueueBtn?.addEventListener("click", () => {
    const activeId = state.profileData.session.trackId;
    state.queueIds = activeId ? [activeId] : [];
    state.currentIndex = activeId ? 0 : -1;
    state.profileData.session.queueIds = [...state.queueIds];
    saveProfileData();
    renderQueueList();
    showToast("Cola limpiada");
  });

  // Barra de progreso interactiva (seeking)
  const seekFromClientX = (clientX) => {
    if (!dom.fpProgressTrack || !Number.isFinite(audioEngine.duration) || audioEngine.duration <= 0) return;
    const rect = dom.fpProgressTrack.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetSec = ratio * audioEngine.duration;
    state.currentTimeSec = targetSec;
    renderProgressUI();
    return targetSec;
  };

  dom.fpProgressTrack?.addEventListener("pointerdown", (e) => {
    state.isSeeking = true;
    dom.fpProgressTrack.setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
  });

  dom.fpProgressTrack?.addEventListener("pointermove", (e) => {
    if (!state.isSeeking) return;
    seekFromClientX(e.clientX);
  });

  dom.fpProgressTrack?.addEventListener("pointerup", (e) => {
    if (!state.isSeeking) return;
    const targetSec = seekFromClientX(e.clientX);
    if (typeof targetSec === "number") {
      audioEngine.currentTime = targetSec;
      state.profileData.session.positionSec = targetSec;
      saveProfileData();
      syncMediaSessionPosition();
    }
    state.isSeeking = false;
  });

  // Modal Detalle Artista / Álbum
  dom.closeDetailModalBtn?.addEventListener("click", () => dom.detailModal?.classList.add("hidden"));
  dom.detailPlayAllBtn?.addEventListener("click", () => {
    if (!state.detailContext) return;
    dom.detailModal?.classList.add("hidden");
    setQueueAndPlay(state.detailContext.trackIds, 0, state.detailContext.name);
  });
  dom.detailShuffleBtn?.addEventListener("click", () => {
    if (!state.detailContext || !state.detailContext.trackIds.length) return;
    dom.detailModal?.classList.add("hidden");
    state.profileData.session.shuffle = true;
    saveProfileData();
    const idx = Math.floor(Math.random() * state.detailContext.trackIds.length);
    setQueueAndPlay(state.detailContext.trackIds, idx, state.detailContext.name);
  });

  // Modal Acciones de Canción
  dom.closeTrackActionsBtn?.addEventListener("click", () => dom.trackActionsModal?.classList.add("hidden"));
  dom.actionPlayNowBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    dom.trackActionsModal?.classList.add("hidden");
    setQueueAndPlay([state.actionTrackId], 0, "Reproducción directa");
  });
  dom.actionAddQueueBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    dom.trackActionsModal?.classList.add("hidden");
    addToQueue(state.actionTrackId);
  });
  dom.actionToggleFavBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    toggleFavorite(state.actionTrackId);
    dom.trackActionsModal?.classList.add("hidden");
  });
  dom.actionAddPlaylistBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    dom.trackActionsModal?.classList.add("hidden");
    openPlaylistPickerModal(state.actionTrackId);
  });
  dom.actionDownloadTrackBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    const tid = state.actionTrackId;
    dom.trackActionsModal?.classList.add("hidden");
    downloadTrackOffline(tid);
  });
  dom.actionEditTrackBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    const tid = state.actionTrackId;
    dom.trackActionsModal?.classList.add("hidden");
    openEditTrackModal(tid);
  });
  dom.actionRemoveTrackBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    const tid = state.actionTrackId;
    dom.trackActionsModal?.classList.add("hidden");
    openRemoveTrackModal(tid);
  });

  // Modal Editar Canción
  dom.closeEditTrackBtn?.addEventListener("click", () => dom.editTrackModal?.classList.add("hidden"));
  dom.editTrackForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!state.actionTrackId) return;
    saveTrackEdit(state.actionTrackId, {
      titulo: dom.editTrackTitleInput?.value || "",
      artista: dom.editTrackArtistInput?.value || "",
      album: dom.editTrackAlbumInput?.value || "",
      urlPortada: dom.editTrackCoverInput?.value || ""
    });
    dom.editTrackModal?.classList.add("hidden");
  });
  dom.revertTrackEditBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    revertTrackEdit(state.actionTrackId);
    dom.editTrackModal?.classList.add("hidden");
  });

  // Modal Quitar Canción y Borrado R2
  dom.closeRemoveTrackBtn?.addEventListener("click", () => dom.removeTrackModal?.classList.add("hidden"));
  dom.cancelRemoveTrackBtn?.addEventListener("click", () => dom.removeTrackModal?.classList.add("hidden"));
  dom.confirmRemoveTrackBtn?.addEventListener("click", () => {
    if (!state.actionTrackId) return;
    const markR2 = Boolean(dom.markForR2DeleteCheckbox?.checked);
    removeTrackFromCatalog(state.actionTrackId, markR2);
    dom.removeTrackModal?.classList.add("hidden");
  });

  // Modal Picker Playlist
  dom.closePlaylistPickerBtn?.addEventListener("click", () => dom.playlistPickerModal?.classList.add("hidden"));
  dom.pickerCreatePlaylistForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = dom.pickerNewPlaylistInput?.value || "";
    if (!name.trim() || !state.actionTrackId) return;
    const created = createPlaylist(name.trim());
    if (created) {
      addTrackToPlaylist(created.id, state.actionTrackId);
    }
    dom.pickerNewPlaylistInput.value = "";
    dom.playlistPickerModal?.classList.add("hidden");
  });

  // Re-sincronizar sesión al volver a primer plano
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      syncMediaSession();
      renderPlayerUI();
      renderTrackRowsHighlight();
    } else if (!audioEngine.paused) {
      state.profileData.session.positionSec = audioEngine.currentTime || 0;
      saveProfileData();
    }
  });
}

/* ==========================================================================
   Registro del Service Worker e Inicialización de la App
   ========================================================================== */
async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  } catch (_) {
    // Continuar normalmente si el entorno no admite SW
  }
}

async function initApp() {
  cacheDomRefs();
  bindAudioEvents();
  registerMediaSessionHandlers();
  bindUIEvents();

  loadGlobalStateFromStorage();
  ensureValidProfiles();
  loadProfileData(state.activeProfileId);

  // Cargar catálogo y portadas (red primero con respaldo en localStorage/caché)
  await fetchCatalogFromNetwork();
  await fetchCoversFromNetwork();
  reconcileR2DeleteQueue();

  await refreshOfflineTrackSet();
  restoreSessionFromProfile(false);
  renderAllViews();
  await registerServiceWorker();
}

document.addEventListener("DOMContentLoaded", initApp);
