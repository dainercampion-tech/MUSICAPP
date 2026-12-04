/* ==========================================================================
   R2 Sound PWA — Motor Principal (Vanilla JS)
   - Streaming bajo demanda (una instancia <audio> con preload="none")
   - Respeto a HTTP Range (206), manejo de red y recuperación ante microcortes
   - Modo Offline real (Cache API + Service Worker) con progreso y borrado
   - Perfiles múltiples, playlists, favoritos, historial y respaldo/restauración JSON
   - Edición de metadatos, portadas exportables (portadas.json), agregar/quitar,
     marcado para borrado en R2 (borrar_r2.json), fusión JSON y exportar canciones.json
   - Media Session API sincronizada para pantalla bloqueada, Bluetooth y vehículo
   ========================================================================== */

const R2_BUCKET_BASE = "https://pub-af01a7fd574a4839ac70326651491603.r2.dev";
const AUDIO_CACHE_NAME = "r2-sound-audio-v1";
const COVERS_CACHE_NAME = "r2-sound-covers-v1";

const STORAGE_KEYS = {
  STATE: "r2_sound_state_v1",
  CATALOG_BACKUP: "r2_sound_catalog_backup_v1",
  COVERS_MAP_BACKUP: "r2_sound_covers_map_backup_v1"
};

function createDefaultProfile(name = "Perfil Principal", id = null) {
  return {
    id: id || `prof_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim() || "Perfil Principal",
    favorites: [],
    playlists: [],
    recent: [],
    lastTrackId: null,
    lastPosition: 0
  };
}

function createDefaultState() {
  const mainProfile = createDefaultProfile("Dainer", "prof_default");
  return {
    profiles: [mainProfile],
    activeProfileId: mainProfile.id,
    offlineMode: false,
    shuffle: false,
    repeatMode: "off", // "off" | "queue" | "one"
    pinHash: null, // SHA-256 hex opcional en cliente (no es autenticación de servidor)
    catalogEdits: {}, // trackId -> { titulo, artista, album, urlPortada }
    addedTracks: [], // array de objetos canción agregados manualmente o fusionados
    removedTrackIds: [], // array de ids quitados del catálogo
    coversMap: {}, // trackId -> urlPortada exportable en portadas.json
    pendingR2Deletes: [] // array de { id, titulo, key, urlAudio, markedAt }
  };
}

const state = {
  baseCatalog: [],
  catalog: [],
  queue: [],
  queueIndex: -1,
  shuffleHistory: [],
  cachedAudioIds: new Set(),
  isDownloadingAll: false,
  currentView: "home",
  currentLibTab: "playlists",
  selectedPlaylistId: null,
  selectedArtist: null,
  selectedAlbum: null,
  isFullPlayerOpen: false,
  isSeeking: false,
  stallRecoveryTimer: null,
  userData: createDefaultState()
};

// Referencias DOM centralizadas y verificadas
const dom = {
  ambientBg: document.getElementById("ambient-bg"),
  mainContent: document.getElementById("main-content"),
  audio: document.getElementById("audio-engine"),

  // Navegación
  navButtons: Array.from(document.querySelectorAll(".nav-btn")),
  bottomButtons: Array.from(document.querySelectorAll(".bottom-btn")),
  views: {
    home: document.getElementById("view-home"),
    search: document.getElementById("view-search"),
    library: document.getElementById("view-library")
  },

  // Estado de red y offline
  netStatusDot: document.getElementById("net-status-dot"),
  netStatusText: document.getElementById("net-status-text"),
  mobileNetBadge: document.getElementById("mobile-net-badge"),
  offlineToggleDesktop: document.getElementById("offline-mode-toggle"),
  offlineToggleMobile: document.getElementById("offline-mode-toggle-mobile"),
  downloadProgressText: document.getElementById("download-progress-text"),
  downloadAllBtn: document.getElementById("download-all-btn"),
  clearCacheBtn: document.getElementById("clear-cache-btn"),
  homeDownloadAllBtn: document.getElementById("home-download-all-btn"),
  homeClearCacheBtn: document.getElementById("home-clear-cache-btn"),
  homeDownloadBanner: document.getElementById("home-download-banner"),
  homeDownloadStatus: document.getElementById("home-download-status"),

  // Perfiles y cambios
  profileSelect: document.getElementById("profile-select"),
  openProfileModalBtn: document.getElementById("open-profile-modal-btn"),
  openProfileModalAltBtn: document.getElementById("open-profile-modal-alt-btn"),
  mobileProfileBtn: document.getElementById("mobile-profile-btn"),
  mobileProfileAvatar: document.getElementById("mobile-profile-avatar"),
  mobileProfileName: document.getElementById("mobile-profile-name"),
  catalogChangesBadge: document.getElementById("catalog-changes-badge"),
  exportCatalogTopBtn: document.getElementById("export-catalog-top-btn"),

  // Inicio
  greetingTitle: document.getElementById("greeting-title"),
  greetingSubtitle: document.getElementById("greeting-subtitle"),
  quickPlayAllBtn: document.getElementById("quick-play-all-btn"),
  quickShuffleBtn: document.getElementById("quick-shuffle-btn"),
  quickFavoritesBtn: document.getElementById("quick-favorites-btn"),
  quickRecentBtn: document.getElementById("quick-recent-btn"),
  recentCountLabel: document.getElementById("recent-count-label"),
  recentTracksList: document.getElementById("recent-tracks-list"),
  catalogCountLabel: document.getElementById("catalog-count-label"),
  catalogTracksList: document.getElementById("catalog-tracks-list"),

  // Búsqueda
  searchInput: document.getElementById("search-input"),
  clearSearchBtn: document.getElementById("clear-search-btn"),
  searchSummary: document.getElementById("search-summary"),
  searchResultsList: document.getElementById("search-results-list"),

  // Biblioteca
  libTabs: Array.from(document.querySelectorAll(".tab-btn")),
  libPanels: {
    playlists: document.getElementById("lib-panel-playlists"),
    favorites: document.getElementById("lib-panel-favorites"),
    artists: document.getElementById("lib-panel-artists"),
    albums: document.getElementById("lib-panel-albums")
  },
  openAddSongModalBtn: document.getElementById("open-add-song-modal-btn"),
  openCatalogToolsModalBtn: document.getElementById("open-catalog-tools-modal-btn"),
  newPlaylistName: document.getElementById("new-playlist-name"),
  createPlaylistBtn: document.getElementById("create-playlist-btn"),
  playlistsGrid: document.getElementById("playlists-grid"),
  playlistDetailBox: document.getElementById("playlist-detail-box"),
  playlistDetailTitle: document.getElementById("playlist-detail-title"),
  playlistDetailMeta: document.getElementById("playlist-detail-meta"),
  playPlaylistBtn: document.getElementById("play-playlist-btn"),
  deletePlaylistBtn: document.getElementById("delete-playlist-btn"),
  closePlaylistDetailBtn: document.getElementById("close-playlist-detail-btn"),
  playlistDetailTracks: document.getElementById("playlist-detail-tracks"),
  playFavoritesBtn: document.getElementById("play-favorites-btn"),
  favoritesTracksList: document.getElementById("favorites-tracks-list"),
  artistsGrid: document.getElementById("artists-grid"),
  artistDetailBox: document.getElementById("artist-detail-box"),
  artistDetailTitle: document.getElementById("artist-detail-title"),
  artistDetailMeta: document.getElementById("artist-detail-meta"),
  playArtistBtn: document.getElementById("play-artist-btn"),
  closeArtistDetailBtn: document.getElementById("close-artist-detail-btn"),
  artistDetailTracks: document.getElementById("artist-detail-tracks"),
  albumsGrid: document.getElementById("albums-grid"),
  albumDetailBox: document.getElementById("album-detail-box"),
  albumDetailTitle: document.getElementById("album-detail-title"),
  albumDetailMeta: document.getElementById("album-detail-meta"),
  playAlbumBtn: document.getElementById("play-album-btn"),
  closeAlbumDetailBtn: document.getElementById("close-album-detail-btn"),
  albumDetailTracks: document.getElementById("album-detail-tracks"),

  // Mini player
  miniPlayer: document.getElementById("mini-player"),
  miniPlayerExpandBtn: document.getElementById("mini-player-expand-btn"),
  miniCoverWrap: document.getElementById("mini-cover-wrap"),
  miniTitle: document.getElementById("mini-title"),
  miniArtist: document.getElementById("mini-artist"),
  miniPrevBtn: document.getElementById("mini-prev-btn"),
  miniPlayBtn: document.getElementById("mini-play-btn"),
  miniNextBtn: document.getElementById("mini-next-btn"),
  miniProgressFill: document.getElementById("mini-progress-fill"),

  // Full player
  fullPlayer: document.getElementById("full-player"),
  fpCloseBtn: document.getElementById("fp-close-btn"),
  fpEditBtn: document.getElementById("fp-edit-btn"),
  fpSourceBadge: document.getElementById("fp-source-badge"),
  fpCoverWrap: document.getElementById("fp-cover-wrap"),
  fpTitle: document.getElementById("fp-title"),
  fpArtist: document.getElementById("fp-artist"),
  fpLikeBtn: document.getElementById("fp-like-btn"),
  fpPlaylistBtn: document.getElementById("fp-playlist-btn"),
  fpDownloadBtn: document.getElementById("fp-download-btn"),
  fpSeekSlider: document.getElementById("fp-seek-slider"),
  fpCurrentTime: document.getElementById("fp-current-time"),
  fpTotalTime: document.getElementById("fp-total-time"),
  fpShuffleBtn: document.getElementById("fp-shuffle-btn"),
  fpPrevBtn: document.getElementById("fp-prev-btn"),
  fpPlayBtn: document.getElementById("fp-play-btn"),
  fpNextBtn: document.getElementById("fp-next-btn"),
  fpRepeatBtn: document.getElementById("fp-repeat-btn"),
  fpQueueCount: document.getElementById("fp-queue-count"),
  fpQueueList: document.getElementById("fp-queue-list"),

  // Modal y Toast
  modalBackdrop: document.getElementById("modal-backdrop"),
  modalDialog: document.getElementById("modal-dialog"),
  modalTitle: document.getElementById("modal-title"),
  modalCloseBtn: document.getElementById("modal-close-btn"),
  modalBody: document.getElementById("modal-body"),
  toastContainer: document.getElementById("toast-container")
};

/* ==========================================================================
   Utilidades de texto, URLs, fechas y seguridad en cliente
   ========================================================================== */

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, duration = 2800) {
  if (!dom.toastContainer) return;
  const el = document.createElement("div");
  el.className = "toast-item";
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(6px)";
    el.style.transition = "all 180ms ease";
    setTimeout(() => el.remove(), 200);
  }, duration);
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function normalizeAudioUrl(rawUrl) {
  const str = String(rawUrl || "").trim();
  if (!str) return "";
  if (/^https?:\/\//i.test(str)) return str;
  const cleanPath = str.replace(/^\/+/, "");
  return `${R2_BUCKET_BASE}/${encodeURI(decodeURI(cleanPath))}`;
}

function normalizeComparableUrl(rawUrl) {
  const full = normalizeAudioUrl(rawUrl);
  return full.split("?")[0].trim().toLowerCase();
}

function extractR2Key(rawUrl) {
  const full = normalizeAudioUrl(rawUrl);
  if (!full) return "";
  try {
    const u = new URL(full);
    return decodeURIComponent(u.pathname.replace(/^\/+/, ""));
  } catch {
    return full.replace(R2_BUCKET_BASE, "").replace(/^\/+/, "").split("?")[0];
  }
}

function getInitials(text) {
  const clean = String(text || "").trim();
  if (!clean) return "♪";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

async function sha256Hex(plainText) {
  const encoder = new TextEncoder();
  const data = encoder.encode(String(plainText));
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

function triggerJsonDownload(filename, dataObj) {
  const jsonStr = JSON.stringify(dataObj, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ==========================================================================
   Persistencia y gestión de perfiles
   ========================================================================== */

function getActiveProfile() {
  const profiles = state.userData.profiles || [];
  let active = profiles.find((p) => p.id === state.userData.activeProfileId);
  if (!active && profiles.length > 0) {
    active = profiles[0];
    state.userData.activeProfileId = active.id;
  }
  if (!active) {
    active = createDefaultProfile("Perfil Principal", "prof_default");
    state.userData.profiles = [active];
    state.userData.activeProfileId = active.id;
  }
  return active;
}

function saveUserData() {
  try {
    localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state.userData));
  } catch (err) {
    console.warn("Error guardando estado en localStorage:", err);
  }
  updateCatalogChangesIndicator();
}

function loadUserData() {
  const fallback = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.STATE);
    if (!raw) {
      state.userData = fallback;
      return;
    }
    const parsed = JSON.parse(raw);
    const profiles = Array.isArray(parsed.profiles) && parsed.profiles.length > 0
      ? parsed.profiles.map((p) => ({
          id: p.id || `prof_${Math.random().toString(36).slice(2, 7)}`,
          name: String(p.name || "Perfil").trim() || "Perfil",
          favorites: Array.isArray(p.favorites) ? p.favorites : [],
          playlists: Array.isArray(p.playlists) ? p.playlists : [],
          recent: Array.isArray(p.recent) ? p.recent : [],
          lastTrackId: p.lastTrackId || null,
          lastPosition: Number(p.lastPosition) || 0
        }))
      : fallback.profiles;

    state.userData = {
      ...fallback,
      ...parsed,
      profiles,
      activeProfileId: parsed.activeProfileId || profiles[0].id,
      offlineMode: Boolean(parsed.offlineMode),
      shuffle: Boolean(parsed.shuffle),
      repeatMode: ["off", "queue", "one"].includes(parsed.repeatMode) ? parsed.repeatMode : "off",
      pinHash: parsed.pinHash || null,
      catalogEdits: parsed.catalogEdits && typeof parsed.catalogEdits === "object" ? parsed.catalogEdits : {},
      addedTracks: Array.isArray(parsed.addedTracks) ? parsed.addedTracks : [],
      removedTrackIds: Array.isArray(parsed.removedTrackIds) ? parsed.removedTrackIds : [],
      coversMap: parsed.coversMap && typeof parsed.coversMap === "object" ? parsed.coversMap : {},
      pendingR2Deletes: Array.isArray(parsed.pendingR2Deletes) ? parsed.pendingR2Deletes : []
    };
  } catch {
    state.userData = fallback;
  }
}

function switchProfile(profileId) {
  const target = state.userData.profiles.find((p) => p.id === profileId);
  if (!target) return;
  state.userData.activeProfileId = target.id;
  state.selectedPlaylistId = null;
  saveUserData();
  renderAllViews();
  renderProfileUI();
  showToast(`Perfil activo: ${target.name}`);
}

function createProfile(name) {
  const cleanName = String(name || "").trim();
  if (!cleanName) {
    showToast("Escribe un nombre para el perfil");
    return null;
  }
  const newProfile = createDefaultProfile(cleanName);
  state.userData.profiles.push(newProfile);
  state.userData.activeProfileId = newProfile.id;
  saveUserData();
  renderProfileUI();
  renderAllViews();
  showToast(`Perfil "${cleanName}" creado`);
  return newProfile;
}

function renameProfile(profileId, newName) {
  const clean = String(newName || "").trim();
  if (!clean) return;
  const prof = state.userData.profiles.find((p) => p.id === profileId);
  if (!prof) return;
  prof.name = clean;
  saveUserData();
  renderProfileUI();
  showToast("Nombre de perfil actualizado");
}

function deleteProfile(profileId) {
  const idx = state.userData.profiles.findIndex((p) => p.id === profileId);
  if (idx === -1) return;

  state.userData.profiles.splice(idx, 1);

  if (state.userData.profiles.length === 0) {
    const base = createDefaultProfile("Perfil Principal", "prof_default");
    state.userData.profiles.push(base);
    state.userData.activeProfileId = base.id;
  } else if (state.userData.activeProfileId === profileId) {
    state.userData.activeProfileId = state.userData.profiles[0].id;
  }

  saveUserData();
  renderProfileUI();
  renderAllViews();
  showToast("Perfil eliminado");
}

/* ==========================================================================
   Catálogo, metadatos, portadas exportables, fusión y exportación JSON
   ========================================================================== */

function sanitizeRawTrack(raw, index = 0) {
  if (!raw || typeof raw !== "object") return null;
  const rawAudio = raw.urlAudio || raw.url || raw.audioUrl || raw.src || "";
  const urlAudio = normalizeAudioUrl(rawAudio);
  const id = String(
    raw.id ||
      raw.trackId ||
      raw.slug ||
      extractR2Key(urlAudio) ||
      `track_${index}_${(raw.titulo || "audio").slice(0, 12)}`
  ).trim();

  // Conserva campos extra si existen, excluyendo propiedades internas temporales
  const extra = {};
  for (const [k, v] of Object.entries(raw)) {
    if (
      ![
        "id",
        "titulo",
        "artista",
        "album",
        "urlAudio",
        "urlPortada",
        "_isOffline",
        "_isEdited",
        "_isAdded"
      ].includes(k)
    ) {
      extra[k] = v;
    }
  }

  return {
    ...extra,
    id,
    titulo: String(raw.titulo || raw.title || "Sin título").trim(),
    artista: String(raw.artista || raw.artist || "Artista desconocido").trim(),
    album: String(raw.album || "Álbum general").trim(),
    urlAudio,
    urlPortada: String(raw.urlPortada || raw.cover || raw.portada || "").trim()
  };
}

function buildEffectiveCatalog() {
  const removedSet = new Set(state.userData.removedTrackIds || []);
  const edits = state.userData.catalogEdits || {};
  const coversMap = state.userData.coversMap || {};
  const added = Array.isArray(state.userData.addedTracks) ? state.userData.addedTracks : [];

  const mergedById = new Map();
  const seenNormalizedUrls = new Set();

  const addItem = (baseItem, isAddedFlag) => {
    const clean = sanitizeRawTrack(baseItem);
    if (!clean || !clean.id) return;
    if (removedSet.has(clean.id)) return;

    const normUrl = normalizeComparableUrl(clean.urlAudio);
    if (normUrl && seenNormalizedUrls.has(normUrl) && mergedById.has(clean.id) === false) {
      // Evita duplicados exactos por urlAudio normalizada si ya existe otro registro con ese mismo audio
      const existingSameUrl = Array.from(mergedById.values()).find(
        (t) => normalizeComparableUrl(t.urlAudio) === normUrl
      );
      if (existingSameUrl) return;
    }

    const edit = edits[clean.id] || {};
    const mappedCover = Object.prototype.hasOwnProperty.call(coversMap, clean.id)
      ? String(coversMap[clean.id] || "").trim()
      : "";

    const finalCover =
      edit.urlPortada !== undefined
        ? String(edit.urlPortada || "").trim()
        : mappedCover || clean.urlPortada;

    const effectiveTrack = {
      ...clean,
      titulo: edit.titulo !== undefined && String(edit.titulo).trim() !== "" ? String(edit.titulo).trim() : clean.titulo,
      artista: edit.artista !== undefined && String(edit.artista).trim() !== "" ? String(edit.artista).trim() : clean.artista,
      album: edit.album !== undefined && String(edit.album).trim() !== "" ? String(edit.album).trim() : clean.album,
      urlPortada: finalCover,
      _isEdited: Boolean(edits[clean.id] || mappedCover),
      _isAdded: Boolean(isAddedFlag)
    };

    mergedById.set(effectiveTrack.id, effectiveTrack);
    if (normUrl) seenNormalizedUrls.add(normUrl);
  };

  for (const item of state.baseCatalog) {
    addItem(item, false);
  }
  for (const item of added) {
    addItem(item, true);
  }

  state.catalog = Array.from(mergedById.values());
  refreshOfflineCacheStatus().then(() => renderAllViews());
}

function getCleanTrackForExport(track) {
  const out = {};
  for (const [k, v] of Object.entries(track)) {
    if (!k.startsWith("_")) {
      out[k] = v;
    }
  }
  out.id = track.id;
  out.titulo = track.titulo;
  out.artista = track.artista;
  out.album = track.album;
  out.urlAudio = normalizeAudioUrl(track.urlAudio);
  out.urlPortada = String(track.urlPortada || "").trim();
  return out;
}

function exportUpdatedCatalogJson() {
  buildEffectiveCatalog();
  const payload = state.catalog.map(getCleanTrackForExport);
  triggerJsonDownload("canciones.json", payload);
  showToast("Exportado canciones.json actualizado");
}

function exportCoversMapJson() {
  const mapObj = { ...(state.userData.coversMap || {}) };
  for (const track of state.catalog) {
    if (track.urlPortada) {
      mapObj[track.id] = track.urlPortada;
    }
  }
  triggerJsonDownload("portadas.json", mapObj);
  showToast("Exportado portadas.json");
}

async function importCoversMapFromJson(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      showToast("El archivo portadas.json debe ser un objeto { id: urlPortada }");
      return;
    }
    let count = 0;
    for (const [trackId, coverUrl] of Object.entries(parsed)) {
      if (trackId && typeof coverUrl === "string") {
        state.userData.coversMap[trackId] = coverUrl.trim();
        count++;
      }
    }
    try {
      localStorage.setItem(STORAGE_KEYS.COVERS_MAP_BACKUP, JSON.stringify(state.userData.coversMap));
    } catch {}
    saveUserData();
    buildEffectiveCatalog();
    showToast(`Cargadas ${count} portadas desde JSON`);
  } catch {
    showToast("No se pudo leer portadas.json (JSON inválido)");
  }
}

function mergeExternalCatalogJson(rawItems) {
  if (!Array.isArray(rawItems)) {
    showToast("El JSON a fusionar debe ser un arreglo de canciones");
    return;
  }

  const removedSet = new Set(state.userData.removedTrackIds || []);
  const existingIds = new Set(state.catalog.map((t) => t.id));
  const existingUrls = new Set(state.catalog.map((t) => normalizeComparableUrl(t.urlAudio)).filter(Boolean));
  const addedIds = new Set((state.userData.addedTracks || []).map((t) => t.id));

  let addedCount = 0;
  let skippedCount = 0;

  rawItems.forEach((raw, idx) => {
    const clean = sanitizeRawTrack(raw, idx);
    if (!clean || !clean.urlAudio) {
      skippedCount++;
      return;
    }
    if (removedSet.has(clean.id)) {
      skippedCount++;
      return;
    }
    const normUrl = normalizeComparableUrl(clean.urlAudio);
    if (existingIds.has(clean.id) || (normUrl && existingUrls.has(normUrl))) {
      skippedCount++;
      return;
    }

    state.userData.addedTracks.push(getCleanTrackForExport(clean));
    if (!addedIds.has(clean.id)) {
      existingIds.add(clean.id);
      if (normUrl) existingUrls.add(normUrl);
      addedCount++;
    }
  });

  saveUserData();
  buildEffectiveCatalog();
  showToast(`Fusión completa: +${addedCount} nuevas (${skippedCount} omitidas/existentes)`);
}

function addManualSong({ id, titulo, artista, album, urlAudio, urlPortada }) {
  const normalizedUrl = normalizeAudioUrl(urlAudio);
  if (!normalizedUrl) {
    showToast("Indica una URL o nombre de archivo de audio válido");
    return false;
  }
  const cleanId =
    String(id || "").trim() ||
    extractR2Key(normalizedUrl).replace(/[^a-zA-Z0-9._-]/g, "_") ||
    `custom_${Date.now()}`;

  // Si estaba marcada como quitada, la reactivamos
  state.userData.removedTrackIds = (state.userData.removedTrackIds || []).filter((x) => x !== cleanId);

  const trackObj = {
    id: cleanId,
    titulo: String(titulo || "Sin título").trim() || "Sin título",
    artista: String(artista || "Artista desconocido").trim() || "Artista desconocido",
    album: String(album || "Álbum general").trim() || "Álbum general",
    urlAudio: normalizedUrl,
    urlPortada: String(urlPortada || "").trim()
  };

  if (trackObj.urlPortada) {
    state.userData.coversMap[cleanId] = trackObj.urlPortada;
  }

  const existingIdx = (state.userData.addedTracks || []).findIndex((t) => t.id === cleanId);
  if (existingIdx >= 0) {
    state.userData.addedTracks[existingIdx] = trackObj;
  } else {
    state.userData.addedTracks.push(trackObj);
  }

  saveUserData();
  buildEffectiveCatalog();
  showToast(`Canción "${trackObj.titulo}" agregada`);
  return true;
}

function saveTrackMetadataEdit(trackId, { titulo, artista, album, urlPortada }) {
  const track = state.catalog.find((t) => t.id === trackId);
  if (!track) return;

  const cleanTitle = String(titulo || "").trim() || track.titulo;
  const cleanArtist = String(artista || "").trim() || track.artista;
  const cleanAlbum = String(album || "").trim() || track.album;
  const cleanCover = String(urlPortada || "").trim();

  state.userData.catalogEdits[trackId] = {
    titulo: cleanTitle,
    artista: cleanArtist,
    album: cleanAlbum,
    urlPortada: cleanCover
  };
  state.userData.coversMap[trackId] = cleanCover;

  saveUserData();
  buildEffectiveCatalog();
  syncPlayingTrackMetadata(trackId);
  showToast("Metadatos guardados");
}

function revertTrackMetadataEdit(trackId) {
  delete state.userData.catalogEdits[trackId];
  delete state.userData.coversMap[trackId];
  saveUserData();
  buildEffectiveCatalog();
  syncPlayingTrackMetadata(trackId);
  showToast("Metadatos revertidos al catálogo original");
}

function removeTrackFromCatalog(trackId, markForR2Delete = false) {
  const track = state.catalog.find((t) => t.id === trackId);
  if (!track) return;

  if (!state.userData.removedTrackIds.includes(trackId)) {
    state.userData.removedTrackIds.push(trackId);
  }
  state.userData.addedTracks = (state.userData.addedTracks || []).filter((t) => t.id !== trackId);

  if (markForR2Delete) {
    const key = extractR2Key(track.urlAudio);
    const exists = (state.userData.pendingR2Deletes || []).some(
      (item) => item.id === track.id || item.key === key
    );
    if (!exists && key) {
      state.userData.pendingR2Deletes.push({
        id: track.id,
        titulo: track.titulo,
        key,
        urlAudio: normalizeAudioUrl(track.urlAudio),
        markedAt: new Date().toISOString()
      });
    }
  }

  // Quitar de colas activas si estaba presente
  state.queue = state.queue.filter((t) => t.id !== trackId);
  if (dom.audio.dataset.trackId === trackId) {
    dom.audio.pause();
    dom.audio.removeAttribute("src");
    dom.audio.dataset.trackId = "";
  }

  saveUserData();
  buildEffectiveCatalog();
  showToast(
    markForR2Delete
      ? `Quitada y marcada para borrar de R2: ${track.titulo}`
      : `Quitada del catálogo: ${track.titulo}`
  );
}

function exportPendingR2DeletesJson() {
  const list = state.userData.pendingR2Deletes || [];
  const payload = {
    bucket: "pub-af01a7fd574a4839ac70326651491603",
    generatedAt: new Date().toISOString(),
    count: list.length,
    keys: list.map((x) => x.key),
    items: list
  };
  triggerJsonDownload("borrar_r2.json", payload);
  showToast("Exportado borrar_r2.json");
}

function updateCatalogChangesIndicator() {
  const editedCount = Object.keys(state.userData.catalogEdits || {}).length;
  const addedCount = (state.userData.addedTracks || []).length;
  const removedCount = (state.userData.removedTrackIds || []).length;
  const r2DeleteCount = (state.userData.pendingR2Deletes || []).length;
  const totalChanges = editedCount + addedCount + removedCount;

  if (!dom.catalogChangesBadge) return;
  if (totalChanges === 0 && r2DeleteCount === 0) {
    dom.catalogChangesBadge.hidden = true;
    return;
  }

  dom.catalogChangesBadge.hidden = false;
  dom.catalogChangesBadge.textContent =
    `Cambios: +${addedCount} · ~${editedCount} · -${removedCount}` +
    (r2DeleteCount > 0 ? ` · R2:${r2DeleteCount}` : "");
}

async function loadCatalogFromNetworkOrCache() {
  // 1. Cargar respaldo local inmediato para arranque rápido
  try {
    const backupRaw = localStorage.getItem(STORAGE_KEYS.CATALOG_BACKUP);
    if (backupRaw) {
      const parsedBackup = JSON.parse(backupRaw);
      if (Array.isArray(parsedBackup) && parsedBackup.length > 0) {
        state.baseCatalog = parsedBackup;
      }
    }
    const coversBackupRaw = localStorage.getItem(STORAGE_KEYS.COVERS_MAP_BACKUP);
    if (coversBackupRaw) {
      const parsedCovers = JSON.parse(coversBackupRaw);
      if (parsedCovers && typeof parsedCovers === "object") {
        state.userData.coversMap = { ...parsedCovers, ...(state.userData.coversMap || {}) };
      }
    }
  } catch {}

  buildEffectiveCatalog();

  // 2. Priorizar red cuando haya conexión para reflejar cambios en GitHub sin reinstalar PWA
  if (navigator.onLine && !state.userData.offlineMode) {
    try {
      const res = await fetch("./canciones.json", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          state.baseCatalog = data;
          try {
            localStorage.setItem(STORAGE_KEYS.CATALOG_BACKUP, JSON.stringify(data));
          } catch {}
        }
      }
    } catch {
      // Caer limpiamente a respaldo ya cargado
    }

    try {
      const covRes = await fetch("./portadas.json", { cache: "no-store" });
      if (covRes.ok) {
        const covData = await covRes.json();
        if (covData && typeof covData === "object" && !Array.isArray(covData)) {
          state.userData.coversMap = { ...covData, ...(state.userData.coversMap || {}) };
          try {
            localStorage.setItem(STORAGE_KEYS.COVERS_MAP_BACKUP, JSON.stringify(state.userData.coversMap));
          } catch {}
          saveUserData();
        }
      }
    } catch {
      // portadas.json es opcional; ignorar si no existe aún
    }

    buildEffectiveCatalog();
  }
}

/* ==========================================================================
   Modo Offline real (Cache API para audio y portadas)
   ========================================================================== */

async function refreshOfflineCacheStatus() {
  state.cachedAudioIds.clear();
  if (!("caches" in window)) {
    updateDownloadProgressUI();
    return;
  }

  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const keys = await cache.keys();
    const cachedUrls = new Set(keys.map((req) => req.url.split("?")[0]));

    for (const track of state.catalog) {
      const fullUrl = normalizeAudioUrl(track.urlAudio).split("?")[0];
      if (fullUrl && cachedUrls.has(fullUrl)) {
        state.cachedAudioIds.add(track.id);
      }
    }
  } catch {}

  updateDownloadProgressUI();
}

function updateDownloadProgressUI() {
  const total = state.catalog.length;
  const downloaded = state.catalog.filter((t) => state.cachedAudioIds.has(t.id)).length;
  const text = `Offline: ${downloaded} de ${total} pistas`;
  if (dom.downloadProgressText) {
    dom.downloadProgressText.textContent = text;
  }
  renderTrackLists();
  renderCurrentTrackUI();
}

async function cacheCoverIfPossible(coverUrl) {
  const url = String(coverUrl || "").trim();
  if (!url || !("caches" in window)) return;
  try {
    const cache = await caches.open(COVERS_CACHE_NAME);
    const existing = await cache.match(url);
    if (!existing && navigator.onLine) {
      const res = await fetch(url, { mode: "cors" }).catch(() => null);
      if (res && res.ok) {
        await cache.put(url, res);
      }
    }
  } catch {}
}

async function downloadTrackOffline(trackId, silent = false) {
  const track = state.catalog.find((t) => t.id === trackId);
  if (!track || !track.urlAudio) return false;
  if (!("caches" in window)) {
    if (!silent) showToast("Tu navegador no soporta caché offline");
    return false;
  }
  if (!navigator.onLine) {
    if (!silent) showToast("Conéctate a internet para descargar esta pista");
    return false;
  }

  const audioUrl = normalizeAudioUrl(track.urlAudio);
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const existing = await cache.match(audioUrl);
    if (!existing) {
      const res = await fetch(audioUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await cache.put(audioUrl, res);
    }
    if (track.urlPortada) {
      await cacheCoverIfPossible(track.urlPortada);
    }
    state.cachedAudioIds.add(track.id);
    updateDownloadProgressUI();
    if (!silent) showToast(`Guardada offline: ${track.titulo}`);
    return true;
  } catch {
    if (!silent) showToast(`No se pudo descargar "${track.titulo}"`);
    return false;
  }
}

async function downloadAllTracksOffline() {
  if (state.isDownloadingAll) return;
  if (!navigator.onLine) {
    showToast("Necesitas conexión a internet para descargar el catálogo");
    return;
  }
  if (state.catalog.length === 0) {
    showToast("El catálogo está vacío");
    return;
  }

  state.isDownloadingAll = true;
  if (dom.homeDownloadBanner) dom.homeDownloadBanner.hidden = false;

  const total = state.catalog.length;
  let completed = state.catalog.filter((t) => state.cachedAudioIds.has(t.id)).length;

  for (let i = 0; i < total; i++) {
    const track = state.catalog[i];
    if (dom.homeDownloadStatus) {
      dom.homeDownloadStatus.textContent =
        `Descargando (${i + 1}/${total}): ${track.titulo} — ${completed} de ${total} listas`;
    }
    if (!state.cachedAudioIds.has(track.id)) {
      const ok = await downloadTrackOffline(track.id, true);
      if (ok) completed++;
    }
    // Cede brevemente el hilo principal para mantener fluida la UI en catálogos grandes
    await new Promise((r) => setTimeout(r, 25));
  }

  state.isDownloadingAll = false;
  updateDownloadProgressUI();
  if (dom.homeDownloadStatus) {
    dom.homeDownloadStatus.textContent = `Descarga completada: ${completed} de ${total} pistas disponibles offline.`;
  }
  showToast(`Listo: ${completed} de ${total} pistas guardadas offline`);
  setTimeout(() => {
    if (dom.homeDownloadBanner && !state.isDownloadingAll) {
      dom.homeDownloadBanner.hidden = true;
    }
  }, 4500);
}

async function clearOfflineCache() {
  if (!("caches" in window)) return;
  try {
    await caches.delete(AUDIO_CACHE_NAME);
    await caches.delete(COVERS_CACHE_NAME);
    state.cachedAudioIds.clear();
    updateDownloadProgressUI();
    showToast("Caché offline borrada y espacio liberado");
  } catch {
    showToast("Error al borrar la caché");
  }
}

function setOfflineMode(enabled) {
  state.userData.offlineMode = Boolean(enabled);
  saveUserData();
  syncOfflineSwitchesUI();
  renderAllViews();
  showToast(
    state.userData.offlineMode
      ? "Modo Offline activado: solo pistas locales"
      : "Modo Offline desactivado"
  );
}

function syncOfflineSwitchesUI() {
  const isOff = Boolean(state.userData.offlineMode);
  if (dom.offlineToggleDesktop) dom.offlineToggleDesktop.checked = isOff;
  if (dom.offlineToggleMobile) dom.offlineToggleMobile.checked = isOff;
}

function updateNetworkStatusUI() {
  const online = navigator.onLine;
  if (dom.netStatusDot) {
    dom.netStatusDot.classList.toggle("offline", !online);
  }
  if (dom.netStatusText) {
    dom.netStatusText.textContent = online ? "En línea" : "Sin conexión";
  }
  if (dom.mobileNetBadge) {
    dom.mobileNetBadge.textContent = online ? "Online" : "Sin red";
    dom.mobileNetBadge.classList.toggle("offline", !online);
  }
}

/* ==========================================================================
   Motor de audio bajo demanda, cola, aleatorio, repetir y Media Session API
   ========================================================================== */

function isTrackPlayableNow(track) {
  if (!track) return false;
  if (state.userData.offlineMode || !navigator.onLine) {
    return state.cachedAudioIds.has(track.id);
  }
  return true;
}

function getCurrentTrack() {
  if (state.queueIndex >= 0 && state.queueIndex < state.queue.length) {
    return state.queue[state.queueIndex];
  }
  return null;
}

function buildPlayableQueue(trackList, startTrackId = null) {
  const filtered = state.userData.offlineMode
    ? trackList.filter((t) => state.cachedAudioIds.has(t.id))
    : trackList.slice();

  if (filtered.length === 0) return { queue: [], index: -1 };

  let idx = 0;
  if (startTrackId) {
    const found = filtered.findIndex((t) => t.id === startTrackId);
    if (found >= 0) idx = found;
  }
  return { queue: filtered, index: idx };
}

function playFromList(trackList, startTrackId = null, options = {}) {
  const targetTrack = startTrackId
    ? trackList.find((t) => t.id === startTrackId)
    : trackList[0];

  if (targetTrack && !isTrackPlayableNow(targetTrack)) {
    showToast(
      state.userData.offlineMode
        ? `"${targetTrack.titulo}" no está descargada para Modo Offline`
        : "Sin conexión para reproducir esta pista en streaming"
    );
    return;
  }

  const { queue, index } = buildPlayableQueue(trackList, startTrackId);
  if (queue.length === 0 || index < 0) {
    showToast("No hay pistas disponibles para reproducir");
    return;
  }

  state.queue = queue;
  state.queueIndex = index;
  state.shuffleHistory = [queue[index].id];

  if (options.shuffle !== undefined) {
    state.userData.shuffle = Boolean(options.shuffle);
    saveUserData();
  }

  loadAndPlayTrack(queue[index], { autoPlay: true, startPosition: options.startPosition || 0 });
}

function loadAndPlayTrack(track, { autoPlay = true, startPosition = 0 } = {}) {
  if (!track || !track.urlAudio) return;

  if (!isTrackPlayableNow(track)) {
    showToast(
      state.userData.offlineMode
        ? `"${track.titulo}" no está descargada para Modo Offline`
        : "Sin conexión para reproducir esta pista"
    );
    return;
  }

  clearTimeout(state.stallRecoveryTimer);

  const srcUrl = normalizeAudioUrl(track.urlAudio);
  const isOfflineSource = state.cachedAudioIds.has(track.id);

  dom.audio.preload = "none";
  dom.audio.dataset.trackId = track.id;
  dom.audio.src = srcUrl;

  if (track.urlPortada && navigator.onLine) {
    cacheCoverIfPossible(track.urlPortada);
  }

  // Registrar en historial reciente y última pista del perfil activo
  const profile = getActiveProfile();
  profile.recent = [track.id, ...(profile.recent || []).filter((id) => id !== track.id)].slice(0, 40);
  profile.lastTrackId = track.id;
  profile.lastPosition = startPosition || 0;
  saveUserData();

  renderCurrentTrackUI();
  renderTrackLists();
  updateMediaSessionMetadata(track, isOfflineSource);

  const applyStartPosAndPlay = () => {
    if (startPosition > 0 && Number.isFinite(dom.audio.duration) && startPosition < dom.audio.duration) {
      try {
        dom.audio.currentTime = startPosition;
      } catch {}
    }
    if (autoPlay) {
      const p = dom.audio.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          updateMediaSessionPlaybackState();
        });
      }
    }
  };

  if (startPosition > 0) {
    dom.audio.addEventListener("loadedmetadata", applyStartPosAndPlay, { once: true });
    dom.audio.load();
  } else {
    if (autoPlay) {
      const p = dom.audio.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          updateMediaSessionPlaybackState();
        });
      }
    }
  }
}

function togglePlayPause() {
  const current = getCurrentTrack();
  if (!dom.audio.src || !current) {
    if (state.catalog.length > 0) {
      playFromList(state.catalog, state.catalog[0].id);
    } else {
      showToast("No hay canciones en el catálogo");
    }
    return;
  }

  if (dom.audio.paused) {
    if (!isTrackPlayableNow(current)) {
      showToast("Pista no disponible en Modo Offline");
      return;
    }
    const p = dom.audio.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } else {
    dom.audio.pause();
  }
}

function pickNextShuffleIndex() {
  if (state.queue.length <= 1) return 0;
  const unplayed = state.queue
    .map((t, idx) => ({ id: t.id, idx }))
    .filter((item) => !state.shuffleHistory.includes(item.id));

  if (unplayed.length === 0) {
    // Ciclo completado: reiniciar historial dejando la pista actual
    const current = getCurrentTrack();
    state.shuffleHistory = current ? [current.id] : [];
    const candidates = state.queue
      .map((t, idx) => ({ id: t.id, idx }))
      .filter((item) => !current || item.id !== current.id);
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    if (chosen) state.shuffleHistory.push(chosen.id);
    return chosen ? chosen.idx : 0;
  }

  const chosen = unplayed[Math.floor(Math.random() * unplayed.length)];
  state.shuffleHistory.push(chosen.id);
  return chosen.idx;
}

function playNextTrack(fromEndedEvent = false) {
  if (state.queue.length === 0) return;

  if (fromEndedEvent && state.userData.repeatMode === "one") {
    dom.audio.currentTime = 0;
    dom.audio.play().catch(() => {});
    return;
  }

  if (state.userData.shuffle) {
    const nextIdx = pickNextShuffleIndex();
    state.queueIndex = nextIdx;
    loadAndPlayTrack(state.queue[nextIdx], { autoPlay: true });
    return;
  }

  const nextIdx = state.queueIndex + 1;
  if (nextIdx < state.queue.length) {
    state.queueIndex = nextIdx;
    loadAndPlayTrack(state.queue[nextIdx], { autoPlay: true });
  } else if (state.userData.repeatMode === "queue") {
    state.queueIndex = 0;
    loadAndPlayTrack(state.queue[0], { autoPlay: true });
  } else if (!fromEndedEvent) {
    state.queueIndex = 0;
    loadAndPlayTrack(state.queue[0], { autoPlay: true });
  } else {
    updateMediaSessionPlaybackState();
  }
}

function playPreviousTrack() {
  if (state.queue.length === 0) return;
  if (dom.audio.currentTime > 3) {
    dom.audio.currentTime = 0;
    syncMediaSessionPosition();
    return;
  }

  const prevIdx = state.queueIndex - 1;
  if (prevIdx >= 0) {
    state.queueIndex = prevIdx;
    loadAndPlayTrack(state.queue[prevIdx], { autoPlay: true });
  } else if (state.userData.repeatMode === "queue") {
    state.queueIndex = state.queue.length - 1;
    loadAndPlayTrack(state.queue[state.queueIndex], { autoPlay: true });
  } else {
    dom.audio.currentTime = 0;
  }
}

function toggleShuffle() {
  state.userData.shuffle = !state.userData.shuffle;
  if (state.userData.shuffle) {
    const current = getCurrentTrack();
    state.shuffleHistory = current ? [current.id] : [];
  }
  saveUserData();
  renderCurrentTrackUI();
  showToast(state.userData.shuffle ? "Modo aleatorio activado" : "Modo aleatorio desactivado");
}

function cycleRepeatMode() {
  const order = ["off", "queue", "one"];
  const currentIdx = order.indexOf(state.userData.repeatMode);
  state.userData.repeatMode = order[(currentIdx + 1) % order.length];
  saveUserData();
  renderCurrentTrackUI();

  const labels = {
    off: "Repetir: desactivado",
    queue: "Repetir: cola completa",
    one: "Repetir: una canción"
  };
  showToast(labels[state.userData.repeatMode]);
}

function playQueueAtIndex(idx) {
  if (idx < 0 || idx >= state.queue.length) return;
  const track = state.queue[idx];
  if (!isTrackPlayableNow(track)) {
    showToast("Pista no disponible en Modo Offline");
    return;
  }
  state.queueIndex = idx;
  loadAndPlayTrack(track, { autoPlay: true });
}

function removeQueueAtIndex(idx) {
  if (idx < 0 || idx >= state.queue.length) return;
  const isCurrent = idx === state.queueIndex;
  state.queue.splice(idx, 1);

  if (state.queue.length === 0) {
    state.queueIndex = -1;
    dom.audio.pause();
    dom.audio.removeAttribute("src");
    renderCurrentTrackUI();
    return;
  }

  if (idx < state.queueIndex) {
    state.queueIndex--;
  } else if (isCurrent) {
    state.queueIndex = Math.min(idx, state.queue.length - 1);
    loadAndPlayTrack(state.queue[state.queueIndex], { autoPlay: !dom.audio.paused });
  }
  renderQueueUI();
}

function bindAudioEvents() {
  dom.audio.addEventListener("timeupdate", () => {
    const dur = dom.audio.duration;
    const cur = dom.audio.currentTime || 0;

    if (!state.isSeeking && Number.isFinite(dur) && dur > 0) {
      const pct = Math.min(100, Math.max(0, (cur / dur) * 100));
      if (dom.fpSeekSlider) dom.fpSeekSlider.value = String(pct);
      if (dom.miniProgressFill) dom.miniProgressFill.style.width = `${pct}%`;
      if (dom.fpCurrentTime) dom.fpCurrentTime.textContent = formatTime(cur);
      if (dom.fpTotalTime) dom.fpTotalTime.textContent = formatTime(dur);
    } else if (dom.fpCurrentTime) {
      dom.fpCurrentTime.textContent = formatTime(cur);
    }

    // Guardar posición periódicamente sin saturar localStorage
    if (Math.floor(cur) % 5 === 0) {
      const profile = getActiveProfile();
      if (profile.lastTrackId) {
        profile.lastPosition = Math.floor(cur);
        try {
          localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state.userData));
        } catch {}
      }
    }

    syncMediaSessionPosition();
  });

  dom.audio.addEventListener("loadedmetadata", () => {
    if (Number.isFinite(dom.audio.duration) && dom.fpTotalTime) {
      dom.fpTotalTime.textContent = formatTime(dom.audio.duration);
    }
    syncMediaSessionPosition();
  });

  dom.audio.addEventListener("play", () => {
    clearTimeout(state.stallRecoveryTimer);
    renderPlaybackButtons();
    updateMediaSessionPlaybackState();
    syncMediaSessionPosition();
  });

  dom.audio.addEventListener("pause", () => {
    renderPlaybackButtons();
    updateMediaSessionPlaybackState();
    syncMediaSessionPosition();
  });

  dom.audio.addEventListener("waiting", () => {
    renderPlaybackButtons();
    clearTimeout(state.stallRecoveryTimer);
    state.stallRecoveryTimer = setTimeout(() => {
      if (!dom.audio.paused && dom.audio.readyState < 3) {
        showToast("Conexión lenta o microcorte de señal: recuperando stream...");
      }
    }, 2800);
  });

  dom.audio.addEventListener("stalled", () => {
    showToast("Señal interrumpida momentáneamente; reintentando audio...");
    clearTimeout(state.stallRecoveryTimer);
    state.stallRecoveryTimer = setTimeout(() => {
      const current = getCurrentTrack();
      if (current && !dom.audio.paused && navigator.onLine && !state.userData.offlineMode) {
        const pos = dom.audio.currentTime || 0;
        loadAndPlayTrack(current, { autoPlay: true, startPosition: pos });
      }
    }, 2200);
  });

  dom.audio.addEventListener("error", () => {
    clearTimeout(state.stallRecoveryTimer);
    renderPlaybackButtons();
    updateMediaSessionPlaybackState();
    const current = getCurrentTrack();
    if (!current) return;

    if (!navigator.onLine && !state.cachedAudioIds.has(current.id)) {
      showToast("Sin conexión y sin caché local para esta canción");
    } else {
      showToast(`Error al reproducir "${current.titulo}" (revisa conexión o archivo en R2)`);
    }
  });

  dom.audio.addEventListener("ended", () => {
    clearTimeout(state.stallRecoveryTimer);
    playNextTrack(true);
  });
}

/* ==========================================================================
   Media Session API (Pantalla bloqueada, Bluetooth y Estéreo del Vehículo)
   Nota: Al ser una PWA en navegador y no un foreground service nativo como Spotify,
   el SO del teléfono puede suspender procesos tras pausas largas o ahorro de batería.
   ========================================================================== */

function updateMediaSessionMetadata(track, isOfflineSource = false) {
  if (!("mediaSession" in navigator) || !track) return;
  const artwork = [];
  if (track.urlPortada) {
    artwork.push(
      { src: track.urlPortada, sizes: "192x192", type: "image/jpeg" },
      { src: track.urlPortada, sizes: "512x512", type: "image/jpeg" }
    );
  } else {
    artwork.push(
      { src: "./icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "./icon-512.png", sizes: "512x512", type: "image/png" }
    );
  }

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.titulo,
      artist: track.artista,
      album: isOfflineSource ? `${track.album} · Offline` : track.album,
      artwork
    });
  } catch {}
}

function updateMediaSessionPlaybackState() {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = dom.audio.paused ? "paused" : "playing";
  } catch {}
}

function syncMediaSessionPosition() {
  if (!("mediaSession" in navigator)) return;
  if (typeof navigator.mediaSession.setPositionState !== "function") return;
  const dur = dom.audio.duration;
  if (!Number.isFinite(dur) || dur <= 0) return;

  try {
    navigator.mediaSession.setPositionState({
      duration: dur,
      playbackRate: dom.audio.playbackRate || 1,
      position: Math.min(dur, Math.max(0, dom.audio.currentTime || 0))
    });
  } catch {}
}

function setupMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;

  const actions = {
    play: () => {
      if (dom.audio.src) {
        dom.audio.play().catch(() => {});
      } else {
        togglePlayPause();
      }
    },
    pause: () => {
      dom.audio.pause();
    },
    previoustrack: () => {
      playPreviousTrack();
    },
    nexttrack: () => {
      playNextTrack(false);
    },
    seekto: (details) => {
      if (typeof details.seekTime === "number" && Number.isFinite(dom.audio.duration)) {
        dom.audio.currentTime = Math.min(dom.audio.duration, Math.max(0, details.seekTime));
        syncMediaSessionPosition();
      }
    }
  };

  for (const [action, handler] of Object.entries(actions)) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {}
  }
}

/* ==========================================================================
   Renderizado de UI (Portadas con respaldo azul pastel, listas y vistas)
   ========================================================================== */

function renderCoverHtml(track, sizeClass = "xs") {
  const title = track?.titulo || "Música";
  const coverUrl = String(track?.urlPortada || "").trim();
  const initials = getInitials(title);

  // Si estamos en modo offline o sin red y no hay portada en caché, mostramos respaldo azul pastel limpio
  if (!coverUrl || (state.userData.offlineMode && !navigator.onLine && !state.cachedAudioIds.has(track.id))) {
    return `<div class="cover-box ${sizeClass}"><div class="cover-fallback"><span class="fb-icon">♪</span><span class="fb-initials">${escapeHtml(initials)}</span></div></div>`;
  }

  return `
    <div class="cover-box ${sizeClass}">
      <img
        src="${escapeHtml(coverUrl)}"
        alt="${escapeHtml(title)}"
        loading="lazy"
        decoding="async"
        onerror="this.style.display='none'; if(this.nextElementSibling) this.nextElementSibling.style.display='flex';"
      />
      <div class="cover-fallback" style="display:none;">
        <span class="fb-icon">♪</span>
        <span class="fb-initials">${escapeHtml(initials)}</span>
      </div>
    </div>
  `;
}

function renderTrackRow(track, sourceList, { showRemovePlaylistId = null } = {}) {
  const profile = getActiveProfile();
  const isFav = (profile.favorites || []).includes(track.id);
  const isOfflineReady = state.cachedAudioIds.has(track.id);
  const isPlayable = isTrackPlayableNow(track);
  const isPlaying = getCurrentTrack()?.id === track.id;

  const row = document.createElement("div");
  row.className = [
    "track-row",
    isPlaying ? "playing" : "",
    !isPlayable ? "unavailable-offline" : ""
  ]
    .filter(Boolean)
    .join(" ");

  row.innerHTML = `
    <button type="button" class="track-main-btn" data-action="play" data-track-id="${escapeHtml(track.id)}">
      ${renderCoverHtml(track, "xs")}
      <div class="track-info">
        <div class="track-title">${escapeHtml(track.titulo)}</div>
        <div class="track-sub">${escapeHtml(track.artista)} · ${escapeHtml(track.album)}</div>
      </div>
      <div class="track-badges">
        ${isOfflineReady ? `<span class="offline-tag">Offline</span>` : ""}
      </div>
    </button>
    <div class="track-actions">
      <button type="button" class="btn-icon-ghost ${isFav ? "active-like" : ""}" data-action="like" data-track-id="${escapeHtml(track.id)}" title="Me gusta" aria-label="Me gusta">${isFav ? "♥" : "♡"}</button>
      <button type="button" class="btn-icon-ghost" data-action="edit" data-track-id="${escapeHtml(track.id)}" title="Editar / Renombrar" aria-label="Editar canción">✎</button>
      <button type="button" class="btn-icon-ghost" data-action="more" data-track-id="${escapeHtml(track.id)}" ${showRemovePlaylistId ? `data-playlist-id="${escapeHtml(showRemovePlaylistId)}"` : ""} title="Más opciones" aria-label="Más opciones">⋮</button>
    </div>
  `;

  row.querySelector('[data-action="play"]')?.addEventListener("click", () => {
    playFromList(sourceList, track.id);
  });

  row.querySelector('[data-action="like"]')?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFavorite(track.id);
  });

  row.querySelector('[data-action="edit"]')?.addEventListener("click", (e) => {
    e.stopPropagation();
    openEditTrackModal(track.id);
  });

  row.querySelector('[data-action="more"]')?.addEventListener("click", (e) => {
    e.stopPropagation();
    openTrackActionsModal(track.id, showRemovePlaylistId);
  });

  return row;
}

function renderTrackLists() {
  const profile = getActiveProfile();

  // Recientes
  const recentTracks = (profile.recent || [])
    .map((id) => state.catalog.find((t) => t.id === id))
    .filter(Boolean);

  if (dom.recentCountLabel) {
    dom.recentCountLabel.textContent = `${recentTracks.length} ${recentTracks.length === 1 ? "pista" : "pistas"}`;
  }
  if (dom.recentTracksList) {
    dom.recentTracksList.innerHTML = "";
    if (recentTracks.length === 0) {
      dom.recentTracksList.innerHTML = `<div class="section-meta">Aún no has reproducido pistas en este perfil.</div>`;
    } else {
      recentTracks.slice(0, 8).forEach((t) => dom.recentTracksList.appendChild(renderTrackRow(t, recentTracks)));
    }
  }

  // Catálogo principal
  if (dom.catalogCountLabel) {
    dom.catalogCountLabel.textContent = `${state.catalog.length} ${state.catalog.length === 1 ? "canción" : "canciones"}`;
  }
  if (dom.catalogTracksList) {
    dom.catalogTracksList.innerHTML = "";
    if (state.catalog.length === 0) {
      dom.catalogTracksList.innerHTML = `<div class="section-meta">No hay canciones cargadas en el catálogo.</div>`;
    } else {
      state.catalog.forEach((t) => dom.catalogTracksList.appendChild(renderTrackRow(t, state.catalog)));
    }
  }

  // Búsqueda
  renderSearchResults();

  // Favoritos ("Me gusta")
  const favTracks = (profile.favorites || [])
    .map((id) => state.catalog.find((t) => t.id === id))
    .filter(Boolean);
  if (dom.favoritesTracksList) {
    dom.favoritesTracksList.innerHTML = "";
    if (favTracks.length === 0) {
      dom.favoritesTracksList.innerHTML = `<div class="section-meta">Marca canciones con ♥ para verlas aquí.</div>`;
    } else {
      favTracks.forEach((t) => dom.favoritesTracksList.appendChild(renderTrackRow(t, favTracks)));
    }
  }

  // Playlist abierta si aplica
  if (state.selectedPlaylistId) {
    renderPlaylistDetail(state.selectedPlaylistId);
  }
}

function renderSearchResults() {
  if (!dom.searchResultsList || !dom.searchInput) return;
  const q = dom.searchInput.value.trim().toLowerCase();
  if (dom.clearSearchBtn) dom.clearSearchBtn.hidden = q.length === 0;

  if (!q) {
    if (dom.searchSummary) dom.searchSummary.textContent = "Escribe para buscar por título, artista o álbum.";
    dom.searchResultsList.innerHTML = "";
    return;
  }

  const matches = state.catalog.filter(
    (t) =>
      t.titulo.toLowerCase().includes(q) ||
      t.artista.toLowerCase().includes(q) ||
      t.album.toLowerCase().includes(q)
  );

  if (dom.searchSummary) {
    dom.searchSummary.textContent = `${matches.length} ${matches.length === 1 ? "resultado" : "resultados"} para "${dom.searchInput.value.trim()}"`;
  }

  dom.searchResultsList.innerHTML = "";
  matches.forEach((t) => dom.searchResultsList.appendChild(renderTrackRow(t, matches)));
}

function renderLibraryTabPanels() {
  const profile = getActiveProfile();

  // Playlists
  if (dom.playlistsGrid) {
    dom.playlistsGrid.innerHTML = "";
    const playlists = profile.playlists || [];
    if (playlists.length === 0) {
      dom.playlistsGrid.innerHTML = `<div class="section-meta">Crea tu primera playlist personalizada arriba.</div>`;
    } else {
      playlists.forEach((pl) => {
        const firstTrack = (pl.trackIds || [])
          .map((id) => state.catalog.find((t) => t.id === id))
          .find(Boolean);
        const card = document.createElement("button");
        card.type = "button";
        card.className = "entity-card";
        card.innerHTML = `
          ${renderCoverHtml(firstTrack || { titulo: pl.name }, "md")}
          <div class="entity-title">${escapeHtml(pl.name)}</div>
          <div class="entity-sub">${(pl.trackIds || []).length} canciones</div>
        `;
        card.addEventListener("click", () => {
          state.selectedPlaylistId = pl.id;
          renderPlaylistDetail(pl.id);
        });
        dom.playlistsGrid.appendChild(card);
      });
    }
  }

  // Artistas
  if (dom.artistsGrid) {
    dom.artistsGrid.innerHTML = "";
    const artistMap = new Map();
    for (const t of state.catalog) {
      const key = t.artista || "Artista desconocido";
      if (!artistMap.has(key)) artistMap.set(key, []);
      artistMap.get(key).push(t);
    }

    Array.from(artistMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .forEach(([artistName, tracks]) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "entity-card";
        card.innerHTML = `
          ${renderCoverHtml(tracks[0], "md")}
          <div class="entity-title">${escapeHtml(artistName)}</div>
          <div class="entity-sub">${tracks.length} ${tracks.length === 1 ? "canción" : "canciones"}</div>
        `;
        card.addEventListener("click", () => {
          state.selectedArtist = artistName;
          renderArtistDetail(artistName, tracks);
        });
        dom.artistsGrid.appendChild(card);
      });
  }

  // Álbumes
  if (dom.albumsGrid) {
    dom.albumsGrid.innerHTML = "";
    const albumMap = new Map();
    for (const t of state.catalog) {
      const key = t.album || "Álbum general";
      if (!albumMap.has(key)) albumMap.set(key, []);
      albumMap.get(key).push(t);
    }

    Array.from(albumMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .forEach(([albumName, tracks]) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "entity-card";
        card.innerHTML = `
          ${renderCoverHtml(tracks[0], "md")}
          <div class="entity-title">${escapeHtml(albumName)}</div>
          <div class="entity-sub">${escapeHtml(tracks[0]?.artista || "")} · ${tracks.length} pistas</div>
        `;
        card.addEventListener("click", () => {
          state.selectedAlbum = albumName;
          renderAlbumDetail(albumName, tracks);
        });
        dom.albumsGrid.appendChild(card);
      });
  }
}

function renderPlaylistDetail(playlistId) {
  const profile = getActiveProfile();
  const pl = (profile.playlists || []).find((p) => p.id === playlistId);
  if (!pl || !dom.playlistDetailBox) {
    if (dom.playlistDetailBox) dom.playlistDetailBox.hidden = true;
    return;
  }

  const tracks = (pl.trackIds || [])
    .map((id) => state.catalog.find((t) => t.id === id))
    .filter(Boolean);

  dom.playlistDetailBox.hidden = false;
  if (dom.playlistDetailTitle) dom.playlistDetailTitle.textContent = pl.name;
  if (dom.playlistDetailMeta) dom.playlistDetailMeta.textContent = `${tracks.length} canciones`;
  if (dom.playlistDetailTracks) {
    dom.playlistDetailTracks.innerHTML = "";
    if (tracks.length === 0) {
      dom.playlistDetailTracks.innerHTML = `<div class="section-meta">Esta playlist no tiene canciones aún.</div>`;
    } else {
      tracks.forEach((t) =>
        dom.playlistDetailTracks.appendChild(renderTrackRow(t, tracks, { showRemovePlaylistId: pl.id }))
      );
    }
  }

  if (dom.playPlaylistBtn) {
    dom.playPlaylistBtn.onclick = () => {
      if (tracks.length > 0) playFromList(tracks, tracks[0].id);
      else showToast("La playlist está vacía");
    };
  }

  if (dom.deletePlaylistBtn) {
    dom.deletePlaylistBtn.onclick = () => {
      profile.playlists = (profile.playlists || []).filter((p) => p.id !== pl.id);
      state.selectedPlaylistId = null;
      saveUserData();
      dom.playlistDetailBox.hidden = true;
      renderLibraryTabPanels();
      showToast(`Playlist "${pl.name}" eliminada`);
    };
  }
}

function renderArtistDetail(artistName, tracks) {
  if (!dom.artistDetailBox) return;
  dom.artistDetailBox.hidden = false;
  if (dom.artistDetailTitle) dom.artistDetailTitle.textContent = artistName;
  if (dom.artistDetailMeta) dom.artistDetailMeta.textContent = `${tracks.length} canciones`;
  if (dom.artistDetailTracks) {
    dom.artistDetailTracks.innerHTML = "";
    tracks.forEach((t) => dom.artistDetailTracks.appendChild(renderTrackRow(t, tracks)));
  }
  if (dom.playArtistBtn) {
    dom.playArtistBtn.onclick = () => playFromList(tracks, tracks[0]?.id);
  }
}

function renderAlbumDetail(albumName, tracks) {
  if (!dom.albumDetailBox) return;
  dom.albumDetailBox.hidden = false;
  if (dom.albumDetailTitle) dom.albumDetailTitle.textContent = albumName;
  if (dom.albumDetailMeta) dom.albumDetailMeta.textContent = `${tracks.length} canciones`;
  if (dom.albumDetailTracks) {
    dom.albumDetailTracks.innerHTML = "";
    tracks.forEach((t) => dom.albumDetailTracks.appendChild(renderTrackRow(t, tracks)));
  }
  if (dom.playAlbumBtn) {
    dom.playAlbumBtn.onclick = () => playFromList(tracks, tracks[0]?.id);
  }
}

function renderCurrentTrackUI() {
  const track = getCurrentTrack();
  const profile = getActiveProfile();

  if (!track) {
    if (dom.miniTitle) dom.miniTitle.textContent = "Sin reproducción activa";
    if (dom.miniArtist) dom.miniArtist.textContent = "Toca una canción para comenzar";
    if (dom.miniCoverWrap) dom.miniCoverWrap.innerHTML = renderCoverHtml(null, "sm");
    if (dom.fpTitle) dom.fpTitle.textContent = "Sin canción seleccionada";
    if (dom.fpArtist) dom.fpArtist.textContent = "—";
    if (dom.fpCoverWrap) dom.fpCoverWrap.innerHTML = renderCoverHtml(null, "xl");
  } else {
    const isOffline = state.cachedAudioIds.has(track.id);
    if (dom.miniTitle) dom.miniTitle.textContent = track.titulo;
    if (dom.miniArtist) dom.miniArtist.textContent = `${track.artista} · ${track.album}`;
    if (dom.miniCoverWrap) dom.miniCoverWrap.innerHTML = renderCoverHtml(track, "sm");

    if (dom.fpTitle) dom.fpTitle.textContent = track.titulo;
    if (dom.fpArtist) dom.fpArtist.textContent = `${track.artista} · ${track.album}`;
    if (dom.fpCoverWrap) dom.fpCoverWrap.innerHTML = renderCoverHtml(track, "xl");
    if (dom.fpSourceBadge) {
      dom.fpSourceBadge.textContent = isOffline ? "En caché offline" : "Streaming R2";
    }

    const isFav = (profile.favorites || []).includes(track.id);
    if (dom.fpLikeBtn) {
      dom.fpLikeBtn.textContent = isFav ? "♥" : "♡";
      dom.fpLikeBtn.classList.toggle("active-like", isFav);
    }

    // Actualizar fondo ambiental suave
    if (dom.ambientBg) {
      dom.ambientBg.style.setProperty(
        "--ambient-color-1",
        isOffline ? "rgba(165, 216, 255, 0.25)" : "rgba(147, 197, 253, 0.22)"
      );
    }
  }

  if (dom.fpShuffleBtn) {
    dom.fpShuffleBtn.classList.toggle("mode-on", Boolean(state.userData.shuffle));
  }
  if (dom.fpRepeatBtn) {
    dom.fpRepeatBtn.classList.toggle("mode-on", state.userData.repeatMode !== "off");
    dom.fpRepeatBtn.textContent = state.userData.repeatMode === "one" ? "↻1" : "↻";
  }

  renderPlaybackButtons();
  renderQueueUI();
}

function syncPlayingTrackMetadata(trackId) {
  if (getCurrentTrack()?.id === trackId) {
    const updated = state.catalog.find((t) => t.id === trackId);
    if (updated && state.queueIndex >= 0) {
      state.queue[state.queueIndex] = updated;
      updateMediaSessionMetadata(updated, state.cachedAudioIds.has(updated.id));
    }
    renderCurrentTrackUI();
  }
}

function renderPlaybackButtons() {
  const isPlaying = !dom.audio.paused && Boolean(dom.audio.src);
  const symbol = isPlaying ? "⏸" : "▶";
  if (dom.miniPlayBtn) {
    dom.miniPlayBtn.textContent = symbol;
    dom.miniPlayBtn.setAttribute("aria-label", isPlaying ? "Pausar" : "Reproducir");
  }
  if (dom.fpPlayBtn) {
    dom.fpPlayBtn.textContent = symbol;
    dom.fpPlayBtn.setAttribute("aria-label", isPlaying ? "Pausar" : "Reproducir");
  }
}

function renderQueueUI() {
  if (!dom.fpQueueList) return;
  if (dom.fpQueueCount) {
    dom.fpQueueCount.textContent = `${state.queue.length} ${state.queue.length === 1 ? "pista" : "pistas"}`;
  }
  dom.fpQueueList.innerHTML = "";
  if (state.queue.length === 0) {
    dom.fpQueueList.innerHTML = `<div class="section-meta">La cola está vacía.</div>`;
    return;
  }

  state.queue.forEach((t, idx) => {
    const item = document.createElement("div");
    item.className = `queue-item ${idx === state.queueIndex ? "current" : ""}`;
    item.innerHTML = `
      <button type="button" class="queue-play-btn" data-q-idx="${idx}">
        <div class="track-title">${escapeHtml(t.titulo)}</div>
        <div class="track-sub">${escapeHtml(t.artista)}</div>
      </button>
      <button type="button" class="btn-icon-ghost" data-q-remove="${idx}" aria-label="Quitar de la cola" title="Quitar de la cola">✕</button>
    `;
    item.querySelector("[data-q-idx]")?.addEventListener("click", () => playQueueAtIndex(idx));
    item.querySelector("[data-q-remove]")?.addEventListener("click", () => removeQueueAtIndex(idx));
    dom.fpQueueList.appendChild(item);
  });
}

function renderProfileUI() {
  const active = getActiveProfile();
  if (dom.greetingTitle) {
    dom.greetingTitle.textContent = `Hola, ${active.name}`;
  }
  if (dom.mobileProfileName) {
    dom.mobileProfileName.textContent = active.name;
  }
  if (dom.mobileProfileAvatar) {
    dom.mobileProfileAvatar.textContent = getInitials(active.name).slice(0, 1);
  }
  if (dom.profileSelect) {
    dom.profileSelect.innerHTML = "";
    state.userData.profiles.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      opt.selected = p.id === active.id;
      dom.profileSelect.appendChild(opt);
    });
  }
  updateCatalogChangesIndicator();
}

function renderAllViews() {
  renderProfileUI();
  renderTrackLists();
  renderLibraryTabPanels();
  renderCurrentTrackUI();
}

/* ==========================================================================
   Favoritos, Playlists, Navegación y Modales
   ========================================================================== */

function toggleFavorite(trackId) {
  const profile = getActiveProfile();
  const list = profile.favorites || [];
  const exists = list.includes(trackId);
  profile.favorites = exists ? list.filter((id) => id !== trackId) : [trackId, ...list];
  saveUserData();
  renderTrackLists();
  renderCurrentTrackUI();
  showToast(exists ? "Quitado de Me gusta" : "Añadido a Me gusta");
}

function addTrackToPlaylist(playlistId, trackId) {
  const profile = getActiveProfile();
  const pl = (profile.playlists || []).find((p) => p.id === playlistId);
  if (!pl) return;
  pl.trackIds = pl.trackIds || [];
  if (!pl.trackIds.includes(trackId)) {
    pl.trackIds.push(trackId);
    saveUserData();
    renderLibraryTabPanels();
    if (state.selectedPlaylistId === pl.id) renderPlaylistDetail(pl.id);
    showToast(`Añadida a "${pl.name}"`);
  } else {
    showToast(`Ya está en "${pl.name}"`);
  }
}

function removeTrackFromPlaylist(playlistId, trackId) {
  const profile = getActiveProfile();
  const pl = (profile.playlists || []).find((p) => p.id === playlistId);
  if (!pl) return;
  pl.trackIds = (pl.trackIds || []).filter((id) => id !== trackId);
  saveUserData();
  renderLibraryTabPanels();
  if (state.selectedPlaylistId === pl.id) renderPlaylistDetail(pl.id);
  showToast("Quitada de la playlist");
}

function setActiveView(viewName) {
  if (!dom.views[viewName]) return;
  state.currentView = viewName;

  for (const [name, el] of Object.entries(dom.views)) {
    el.classList.toggle("active", name === viewName);
  }
  dom.navButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === viewName));
  dom.bottomButtons.forEach((btn) => btn.classList.toggle("active", btn.dataset.view === viewName));

  if (viewName === "library") {
    renderLibraryTabPanels();
  }
  if (dom.mainContent) {
    dom.mainContent.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function setLibraryTab(tabName) {
  if (!dom.libPanels[tabName]) return;
  state.currentLibTab = tabName;

  dom.libTabs.forEach((btn) => {
    const active = btn.dataset.libTab === tabName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  for (const [name, panel] of Object.entries(dom.libPanels)) {
    panel.hidden = name !== tabName;
    panel.classList.toggle("active", name === tabName);
  }
}

function openFullPlayer() {
  state.isFullPlayerOpen = true;
  if (dom.fullPlayer) {
    dom.fullPlayer.classList.add("open");
    dom.fullPlayer.setAttribute("aria-hidden", "false");
  }
  renderCurrentTrackUI();
}

function closeFullPlayer() {
  state.isFullPlayerOpen = false;
  if (dom.fullPlayer) {
    dom.fullPlayer.classList.remove("open");
    dom.fullPlayer.setAttribute("aria-hidden", "true");
  }
}

function openModal(title, renderBodyFn) {
  if (!dom.modalBackdrop || !dom.modalBody) return;
  if (dom.modalTitle) dom.modalTitle.textContent = title;
  dom.modalBody.innerHTML = "";
  renderBodyFn(dom.modalBody);
  dom.modalBackdrop.hidden = false;
  dom.modalBackdrop.setAttribute("aria-hidden", "false");
}

function closeModal() {
  if (!dom.modalBackdrop) return;
  dom.modalBackdrop.hidden = true;
  dom.modalBackdrop.setAttribute("aria-hidden", "true");
  if (dom.modalBody) dom.modalBody.innerHTML = "";
}

function openAddToPlaylistModal(trackId) {
  const track = state.catalog.find((t) => t.id === trackId);
  if (!track) return;
  const profile = getActiveProfile();

  openModal(`Añadir "${track.titulo}" a playlist`, (container) => {
    const playlists = profile.playlists || [];
    if (playlists.length > 0) {
      playlists.forEach((pl) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn-soft";
        btn.textContent = `${pl.name} (${(pl.trackIds || []).length})`;
        btn.addEventListener("click", () => {
          addTrackToPlaylist(pl.id, trackId);
          closeModal();
        });
        container.appendChild(btn);
      });
    }

    const group = document.createElement("div");
    group.className = "form-group";
    group.innerHTML = `
      <label class="form-label" for="quick-new-pl-input">O crear nueva playlist</label>
      <div style="display:flex;gap:8px;">
        <input type="text" id="quick-new-pl-input" class="text-input" placeholder="Ej. Carretera / Gym" />
        <button type="button" id="quick-new-pl-btn" class="btn-pastel-sm">Crear y añadir</button>
      </div>
    `;
    container.appendChild(group);

    group.querySelector("#quick-new-pl-btn")?.addEventListener("click", () => {
      const nameVal = group.querySelector("#quick-new-pl-input")?.value.trim();
      if (!nameVal) {
        showToast("Escribe un nombre para la playlist");
        return;
      }
      const newPl = { id: `pl_${Date.now()}`, name: nameVal, trackIds: [trackId] };
      profile.playlists.push(newPl);
      saveUserData();
      renderLibraryTabPanels();
      closeModal();
      showToast(`Creada "${nameVal}" con la canción`);
    });
  });
}

function openEditTrackModal(trackId) {
  const track = state.catalog.find((t) => t.id === trackId);
  if (!track) return;

  openModal("Editar / Renombrar canción", (container) => {
    container.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="edit-title-input">Título</label>
        <input type="text" id="edit-title-input" class="text-input" value="${escapeHtml(track.titulo)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="edit-artist-input">Artista</label>
        <input type="text" id="edit-artist-input" class="text-input" value="${escapeHtml(track.artista)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="edit-album-input">Álbum</label>
        <input type="text" id="edit-album-input" class="text-input" value="${escapeHtml(track.album)}" />
      </div>
      <div class="form-group">
        <label class="form-label" for="edit-cover-input">URL de portada (opcional)</label>
        <input type="url" id="edit-cover-input" class="text-input" value="${escapeHtml(track.urlPortada || "")}" placeholder="https://..." />
      </div>
      <div class="form-actions">
        <button type="button" id="revert-edit-btn" class="btn-ghost-danger">Revertir original</button>
        <button type="button" id="save-edit-btn" class="btn-pastel-sm">Guardar cambios</button>
      </div>
    `;

    container.querySelector("#save-edit-btn")?.addEventListener("click", () => {
      saveTrackMetadataEdit(trackId, {
        titulo: container.querySelector("#edit-title-input")?.value,
        artista: container.querySelector("#edit-artist-input")?.value,
        album: container.querySelector("#edit-album-input")?.value,
        urlPortada: container.querySelector("#edit-cover-input")?.value
      });
      closeModal();
    });

    container.querySelector("#revert-edit-btn")?.addEventListener("click", () => {
      revertTrackMetadataEdit(trackId);
      closeModal();
    });
  });
}

function openTrackActionsModal(trackId, playlistId = null) {
  const track = state.catalog.find((t) => t.id === trackId);
  if (!track) return;
  const isCached = state.cachedAudioIds.has(track.id);
  const r2Key = extractR2Key(track.urlAudio);

  openModal(track.titulo, (container) => {
    const meta = document.createElement("div");
    meta.className = "helper-note";
    meta.innerHTML = `<strong>${escapeHtml(track.artista)}</strong> · ${escapeHtml(track.album)}<br/>Key R2: <code>${escapeHtml(r2Key || "—")}</code>`;
    container.appendChild(meta);

    const actions = [
      {
        label: "Añadir a playlist",
        cls: "btn-soft",
        onClick: () => {
          closeModal();
          openAddToPlaylistModal(track.id);
        }
      },
      {
        label: "Editar / Renombrar metadatos",
        cls: "btn-soft",
        onClick: () => {
          closeModal();
          openEditTrackModal(track.id);
        }
      },
      {
        label: isCached ? "Ya descargada offline ✓" : "Descargar offline",
        cls: "btn-soft",
        onClick: () => {
          closeModal();
          downloadTrackOffline(track.id);
        }
      }
    ];

    if (playlistId) {
      actions.push({
        label: "Quitar de esta playlist",
        cls: "btn-ghost-danger",
        onClick: () => {
          removeTrackFromPlaylist(playlistId, track.id);
          closeModal();
        }
      });
    }

    actions.push(
      {
        label: "Quitar del catálogo",
        cls: "btn-ghost-danger",
        onClick: () => {
          removeTrackFromCatalog(track.id, false);
          closeModal();
        }
      },
      {
        label: "Quitar y marcar para borrar de R2",
        cls: "btn-ghost-danger",
        onClick: () => {
          removeTrackFromCatalog(track.id, true);
          closeModal();
        }
      }
    );

    actions.forEach((act) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = act.cls;
      b.textContent = act.label;
      b.addEventListener("click", act.onClick);
      container.appendChild(b);
    });
  });
}

function openAddSongModal() {
  openModal("Agregar canción al catálogo", (container) => {
    container.innerHTML = `
      <div class="form-group">
        <label class="form-label" for="add-url-input">URL o nombre de archivo en R2 *</label>
        <input type="text" id="add-url-input" class="text-input" placeholder="carpeta/cancion.mp3 o https://..." />
      </div>
      <div class="form-group">
        <label class="form-label" for="add-title-input">Título</label>
        <input type="text" id="add-title-input" class="text-input" placeholder="Nombre de la canción" />
      </div>
      <div class="form-group">
        <label class="form-label" for="add-artist-input">Artista</label>
        <input type="text" id="add-artist-input" class="text-input" placeholder="Artista" />
      </div>
      <div class="form-group">
        <label class="form-label" for="add-album-input">Álbum</label>
        <input type="text" id="add-album-input" class="text-input" placeholder="Álbum" />
      </div>
      <div class="form-group">
        <label class="form-label" for="add-cover-input">URL de portada (opcional)</label>
        <input type="url" id="add-cover-input" class="text-input" placeholder="https://..." />
      </div>
      <div class="form-actions">
        <button type="button" id="submit-add-song-btn" class="btn-pastel-sm">Agregar pista</button>
      </div>
    `;

    container.querySelector("#submit-add-song-btn")?.addEventListener("click", () => {
      const ok = addManualSong({
        titulo: container.querySelector("#add-title-input")?.value,
        artista: container.querySelector("#add-artist-input")?.value,
        album: container.querySelector("#add-album-input")?.value,
        urlAudio: container.querySelector("#add-url-input")?.value,
        urlPortada: container.querySelector("#add-cover-input")?.value
      });
      if (ok) closeModal();
    });
  });
}

function openCatalogToolsModal() {
  const pendingDeletes = state.userData.pendingR2Deletes || [];
  openModal("Gestión de Catálogo, Portadas y R2", (container) => {
    container.innerHTML = `
      <div class="helper-note">
        <strong>Exportar canciones.json:</strong> Descarga el catálogo actualizado conservando ediciones, altas y bajas sin propiedades internas de UI.<br/>
        <strong>Pendientes para borrar en R2:</strong> ${pendingDeletes.length} objeto(s) marcado(s).
      </div>

      <div class="form-actions" style="justify-content:flex-start;">
        <button type="button" id="modal-export-catalog-btn" class="btn-pastel-sm">Exportar canciones.json</button>
        <button type="button" id="modal-export-covers-btn" class="btn-soft">Exportar portadas.json</button>
        <button type="button" id="modal-export-r2-btn" class="btn-ghost-danger">Exportar borrar_r2.json (${pendingDeletes.length})</button>
      </div>

      <div class="form-group">
        <label class="form-label" for="import-covers-file">Cargar portadas.json (id → urlPortada)</label>
        <input type="file" id="import-covers-file" accept=".json,application/json" class="text-input" />
      </div>

      <div class="form-group">
        <label class="form-label" for="merge-catalog-file">Fusionar JSON externo de canciones nuevas</label>
        <input type="file" id="merge-catalog-file" accept=".json,application/json" class="text-input" />
      </div>
    `;

    container.querySelector("#modal-export-catalog-btn")?.addEventListener("click", exportUpdatedCatalogJson);
    container.querySelector("#modal-export-covers-btn")?.addEventListener("click", exportCoversMapJson);
    container.querySelector("#modal-export-r2-btn")?.addEventListener("click", exportPendingR2DeletesJson);

    container.querySelector("#import-covers-file")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (file) importCoversMapFromJson(file);
    });

    container.querySelector("#merge-catalog-file")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        mergeExternalCatalogJson(parsed);
      } catch {
        showToast("Archivo JSON no válido para fusionar");
      }
    });
  });
}

function openProfilesAndBackupModal() {
  openModal("Perfiles, Respaldo y Bloqueo PIN", (container) => {
    const active = getActiveProfile();

    const createBlock = document.createElement("div");
    createBlock.className = "form-group";
    createBlock.innerHTML = `
      <label class="form-label" for="new-profile-name-input">Crear nuevo perfil</label>
      <div style="display:flex;gap:8px;">
        <input type="text" id="new-profile-name-input" class="text-input" placeholder="Nombre del perfil" />
        <button type="button" id="create-prof-confirm-btn" class="btn-pastel-sm">Crear</button>
      </div>
    `;
    container.appendChild(createBlock);

    createBlock.querySelector("#create-prof-confirm-btn")?.addEventListener("click", () => {
      const val = createBlock.querySelector("#new-profile-name-input")?.value;
      if (createProfile(val)) {
        closeModal();
        openProfilesAndBackupModal();
      }
    });

    const listWrap = document.createElement("div");
    listWrap.className = "form-group";
    listWrap.innerHTML = `<span class="form-label">Perfiles existentes</span>`;

    state.userData.profiles.forEach((p) => {
      const row = document.createElement("div");
      row.className = "queue-item";
      row.innerHTML = `
        <div style="flex:1;min-width:0;">
          <strong>${escapeHtml(p.name)}</strong> ${p.id === active.id ? `<span class="offline-tag">Activo</span>` : ""}
        </div>
        <button type="button" class="btn-soft" data-act="use">Usar</button>
        <button type="button" class="btn-soft" data-act="rename">Renombrar</button>
        <button type="button" class="btn-ghost-danger" data-act="del">Eliminar</button>
      `;

      row.querySelector('[data-act="use"]')?.addEventListener("click", () => {
        switchProfile(p.id);
        closeModal();
      });

      row.querySelector('[data-act="rename"]')?.addEventListener("click", () => {
        const nextName = prompt("Nuevo nombre para el perfil:", p.name);
        if (nextName && nextName.trim()) {
          renameProfile(p.id, nextName.trim());
          closeModal();
          openProfilesAndBackupModal();
        }
      });

      row.querySelector('[data-act="del"]')?.addEventListener("click", () => {
        deleteProfile(p.id);
        closeModal();
        openProfilesAndBackupModal();
      });

      listWrap.appendChild(row);
    });
    container.appendChild(listWrap);

    // Respaldo y restauración JSON
    const backupBlock = document.createElement("div");
    backupBlock.className = "form-group";
    backupBlock.innerHTML = `
      <span class="form-label">Respaldo y portabilidad (JSON)</span>
      <div class="helper-note">
        Exporta o importa perfiles, playlists, favoritos, historial y ediciones del catálogo para transferir a otro dispositivo o protegerte ante borrado del navegador.
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" id="export-state-btn" class="btn-pastel-sm">Exportar respaldo JSON</button>
        <label class="btn-soft" style="cursor:pointer;">
          Importar respaldo JSON
          <input type="file" id="import-state-file" accept=".json,application/json" style="display:none;" />
        </label>
      </div>
    `;
    container.appendChild(backupBlock);

    backupBlock.querySelector("#export-state-btn")?.addEventListener("click", () => {
      triggerJsonDownload(`respaldo-r2-sound-${new Date().toISOString().slice(0, 10)}.json`, state.userData);
      showToast("Respaldo JSON descargado");
    });

    backupBlock.querySelector("#import-state-file")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || !Array.isArray(parsed.profiles)) {
          showToast("Archivo de respaldo no válido");
          return;
        }
        state.userData = {
          ...createDefaultState(),
          ...parsed
        };
        saveUserData();
        buildEffectiveCatalog();
        renderAllViews();
        closeModal();
        showToast("Respaldo restaurado correctamente");
      } catch {
        showToast("Error al leer el archivo de respaldo");
      }
    });

    // PIN opcional de 4 dígitos
    const pinBlock = document.createElement("div");
    pinBlock.className = "form-group";
    pinBlock.innerHTML = `
      <span class="form-label">PIN opcional de 4 dígitos (bloqueo ligero en cliente)</span>
      <div style="display:flex;gap:8px;align-items:center;">
        <input type="password" id="pin-setup-input" class="text-input" inputmode="numeric" maxlength="4" pattern="\d{4}" placeholder="4 dígitos" style="max-width:140px;" />
        <button type="button" id="save-pin-btn" class="btn-soft">${state.userData.pinHash ? "Actualizar PIN" : "Activar PIN"}</button>
        ${state.userData.pinHash ? `<button type="button" id="clear-pin-btn" class="btn-ghost-danger">Quitar PIN</button>` : ""}
      </div>
    `;
    container.appendChild(pinBlock);

    pinBlock.querySelector("#save-pin-btn")?.addEventListener("click", async () => {
      const rawPin = pinBlock.querySelector("#pin-setup-input")?.value.trim() || "";
      if (!/^\d{4}$/.test(rawPin)) {
        showToast("Ingresa exactamente 4 números");
        return;
      }
      state.userData.pinHash = await sha256Hex(rawPin);
      saveUserData();
      closeModal();
      showToast("PIN de 4 dígitos guardado");
    });

    pinBlock.querySelector("#clear-pin-btn")?.addEventListener("click", () => {
      state.userData.pinHash = null;
      saveUserData();
      closeModal();
      showToast("PIN desactivado");
    });
  });
}

function promptPinLockIfConfigured() {
  if (!state.userData.pinHash) return;
  let entered = "";

  openModal("Desbloquear con PIN (4 dígitos)", (container) => {
    const display = document.createElement("div");
    display.style.textAlign = "center";
    display.style.fontSize = "1.5rem";
    display.style.letterSpacing = "0.45em";
    display.style.margin = "6px 0";
    display.textContent = "••••";
    container.appendChild(display);

    const pad = document.createElement("div");
    pad.className = "pin-pad-grid";

    const updateDots = () => {
      display.textContent = entered.padEnd(4, "•").slice(0, 4);
    };

    const verifyPin = async () => {
      if (entered.length !== 4) return;
      const hash = await sha256Hex(entered);
      if (hash === state.userData.pinHash) {
        closeModal();
        showToast("Desbloqueado");
      } else {
        entered = "";
        updateDots();
        showToast("PIN incorrecto");
      }
    };

    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "←", "0", "OK"].forEach((key) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pin-key";
      btn.textContent = key;
      btn.addEventListener("click", () => {
        if (key === "←") {
          entered = entered.slice(0, -1);
          updateDots();
        } else if (key === "OK") {
          verifyPin();
        } else if (entered.length < 4) {
          entered += key;
          updateDots();
          if (entered.length === 4) verifyPin();
        }
      });
      pad.appendChild(btn);
    });

    container.appendChild(pad);

    // Soporte de teclado numérico en escritorio mientras el modal de PIN está abierto
    const onKeyDown = (e) => {
      if (dom.modalBackdrop.hidden) {
        window.removeEventListener("keydown", onKeyDown);
        return;
      }
      if (/^[0-9]$/.test(e.key) && entered.length < 4) {
        entered += e.key;
        updateDots();
        if (entered.length === 4) verifyPin();
      } else if (e.key === "Backspace") {
        entered = entered.slice(0, -1);
        updateDots();
      } else if (e.key === "Enter") {
        verifyPin();
      }
    };
    window.addEventListener("keydown", onKeyDown);
  });
}

/* ==========================================================================
   Eventos globales, registro de Service Worker e inicialización
   ========================================================================== */

function bindEvents() {
  // Navegación
  dom.navButtons.forEach((btn) =>
    btn.addEventListener("click", () => setActiveView(btn.dataset.view))
  );
  dom.bottomButtons.forEach((btn) =>
    btn.addEventListener("click", () => setActiveView(btn.dataset.view))
  );

  // Pestañas biblioteca
  dom.libTabs.forEach((btn) =>
    btn.addEventListener("click", () => setLibraryTab(btn.dataset.libTab))
  );

  // Red y modo offline
  window.addEventListener("online", () => {
    updateNetworkStatusUI();
    renderAllViews();
    showToast("Conexión restaurada");
  });
  window.addEventListener("offline", () => {
    updateNetworkStatusUI();
    renderAllViews();
    showToast("Sin conexión a internet");
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      updateNetworkStatusUI();
      updateMediaSessionPlaybackState();
      syncMediaSessionPosition();
    }
  });

  dom.offlineToggleDesktop?.addEventListener("change", (e) => setOfflineMode(e.target.checked));
  dom.offlineToggleMobile?.addEventListener("change", (e) => setOfflineMode(e.target.checked));

  dom.downloadAllBtn?.addEventListener("click", downloadAllTracksOffline);
  dom.homeDownloadAllBtn?.addEventListener("click", downloadAllTracksOffline);
  dom.clearCacheBtn?.addEventListener("click", clearOfflineCache);
  dom.homeClearCacheBtn?.addEventListener("click", clearOfflineCache);

  // Perfiles y exportación rápida
  dom.profileSelect?.addEventListener("change", (e) => switchProfile(e.target.value));
  dom.openProfileModalBtn?.addEventListener("click", openProfilesAndBackupModal);
  dom.openProfileModalAltBtn?.addEventListener("click", openProfilesAndBackupModal);
  dom.mobileProfileBtn?.addEventListener("click", openProfilesAndBackupModal);
  dom.exportCatalogTopBtn?.addEventListener("click", exportUpdatedCatalogJson);

  // Accesos rápidos
  dom.quickPlayAllBtn?.addEventListener("click", () => {
    if (state.catalog.length > 0) playFromList(state.catalog, state.catalog[0].id, { shuffle: false });
  });
  dom.quickShuffleBtn?.addEventListener("click", () => {
    if (state.catalog.length > 0) playFromList(state.catalog, state.catalog[0].id, { shuffle: true });
  });
  dom.quickFavoritesBtn?.addEventListener("click", () => {
    setActiveView("library");
    setLibraryTab("favorites");
  });
  dom.quickRecentBtn?.addEventListener("click", () => {
    setActiveView("home");
    dom.recentTracksList?.scrollIntoView({ behavior: "smooth" });
  });

  // Búsqueda
  dom.searchInput?.addEventListener("input", renderSearchResults);
  dom.clearSearchBtn?.addEventListener("click", () => {
    dom.searchInput.value = "";
    renderSearchResults();
  });

  // Playlists y detalles biblioteca
  dom.createPlaylistBtn?.addEventListener("click", () => {
    const name = dom.newPlaylistName?.value.trim();
    if (!name) {
      showToast("Escribe un nombre para la playlist");
      return;
    }
    const profile = getActiveProfile();
    profile.playlists.push({ id: `pl_${Date.now()}`, name, trackIds: [] });
    dom.newPlaylistName.value = "";
    saveUserData();
    renderLibraryTabPanels();
    showToast(`Playlist "${name}" creada`);
  });

  dom.closePlaylistDetailBtn?.addEventListener("click", () => {
    state.selectedPlaylistId = null;
    if (dom.playlistDetailBox) dom.playlistDetailBox.hidden = true;
  });
  dom.closeArtistDetailBtn?.addEventListener("click", () => {
    state.selectedArtist = null;
    if (dom.artistDetailBox) dom.artistDetailBox.hidden = true;
  });
  dom.closeAlbumDetailBtn?.addEventListener("click", () => {
    state.selectedAlbum = null;
    if (dom.albumDetailBox) dom.albumDetailBox.hidden = true;
  });

  dom.playFavoritesBtn?.addEventListener("click", () => {
    const favs = (getActiveProfile().favorites || [])
      .map((id) => state.catalog.find((t) => t.id === id))
      .filter(Boolean);
    if (favs.length > 0) playFromList(favs, favs[0].id);
    else showToast("No tienes favoritos guardados");
  });

  dom.openAddSongModalBtn?.addEventListener("click", openAddSongModal);
  dom.openCatalogToolsModalBtn?.addEventListener("click", openCatalogToolsModal);

  // Mini player & Full player
  dom.miniPlayerExpandBtn?.addEventListener("click", openFullPlayer);
  dom.fpCloseBtn?.addEventListener("click", closeFullPlayer);

  dom.miniPlayBtn?.addEventListener("click", togglePlayPause);
  dom.fpPlayBtn?.addEventListener("click", togglePlayPause);
  dom.miniPrevBtn?.addEventListener("click", playPreviousTrack);
  dom.fpPrevBtn?.addEventListener("click", playPreviousTrack);
  dom.miniNextBtn?.addEventListener("click", () => playNextTrack(false));
  dom.fpNextBtn?.addEventListener("click", () => playNextTrack(false));

  dom.fpShuffleBtn?.addEventListener("click", toggleShuffle);
  dom.fpRepeatBtn?.addEventListener("click", cycleRepeatMode);

  dom.fpLikeBtn?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) toggleFavorite(cur.id);
  });

  dom.fpPlaylistBtn?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) openAddToPlaylistModal(cur.id);
  });

  dom.fpDownloadBtn?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) downloadTrackOffline(cur.id);
  });

  dom.fpEditBtn?.addEventListener("click", () => {
    const cur = getCurrentTrack();
    if (cur) openEditTrackModal(cur.id);
  });

  // Barra de progreso táctil / scrubbing
  dom.fpSeekSlider?.addEventListener("input", () => {
    state.isSeeking = true;
    const dur = dom.audio.duration;
    if (Number.isFinite(dur) && dur > 0) {
      const targetTime = (Number(dom.fpSeekSlider.value) / 100) * dur;
      if (dom.fpCurrentTime) dom.fpCurrentTime.textContent = formatTime(targetTime);
    }
  });

  dom.fpSeekSlider?.addEventListener("change", () => {
    const dur = dom.audio.duration;
    if (Number.isFinite(dur) && dur > 0) {
      dom.audio.currentTime = (Number(dom.fpSeekSlider.value) / 100) * dur;
      syncMediaSessionPosition();
    }
    state.isSeeking = false;
  });

  // Modal
  dom.modalCloseBtn?.addEventListener("click", closeModal);
  dom.modalBackdrop?.addEventListener("click", (e) => {
    if (e.target === dom.modalBackdrop) closeModal();
  });
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    await navigator.serviceWorker.register("./sw.js", { scope: "./" });
  } catch (err) {
    console.warn("Error registrando Service Worker:", err);
  }
}

async function initApp() {
  loadUserData();
  updateNetworkStatusUI();
  syncOfflineSwitchesUI();
  bindAudioEvents();
  setupMediaSessionHandlers();
  bindEvents();
  await registerServiceWorker();
  await loadCatalogFromNetworkOrCache();

  // Preparar última pista reproducida del perfil sin forzar descarga pesada automática
  const profile = getActiveProfile();
  if (profile.lastTrackId) {
    const lastTrack = state.catalog.find((t) => t.id === profile.lastTrackId);
    if (lastTrack) {
      state.queue = state.userData.offlineMode
        ? state.catalog.filter((t) => state.cachedAudioIds.has(t.id))
        : state.catalog.slice();
      state.queueIndex = state.queue.findIndex((t) => t.id === lastTrack.id);
      if (state.queueIndex >= 0) {
        renderCurrentTrackUI();
      }
    }
  }

  renderAllViews();
  promptPinLockIfConfigured();
}

window.addEventListener("DOMContentLoaded", initApp);
