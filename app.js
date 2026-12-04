/* Dainer Music - Vanilla JS PWA Engine */
const R2_BASE_URL = "https://pub-af01a7fd574a4839ac70326651491603.r2.dev";
const AUDIO_CACHE_NAME = "dainer-music-audio-v1";
const COVER_CACHE_NAME = "dainer-music-covers-v3";

const STORAGE_KEYS = {
  PROFILES: "dainer_music_profiles_v1",
  ACTIVE_PROFILE: "dainer_music_active_profile_v1",
  PROFILE_DATA: "dainer_music_profile_data_v1",
  EDITS: "dainer_music_edits_v1",
  ADDED_TRACKS: "dainer_music_added_tracks_v1",
  REMOVED_IDS: "dainer_music_removed_ids_v1",
  R2_PENDING: "dainer_music_r2_pending_v1",
  PORTADAS_MAP: "dainer_music_portadas_map_v1",
  OFFLINE_MODE: "dainer_music_offline_mode_v1",
  SESSION: "dainer_music_session_v1",
  CACHED_TRACK_IDS: "dainer_music_cached_ids_v1",
  BASE_CATALOG_SNAPSHOT: "dainer_music_base_catalog_v1"
};

function normalizeId(rawId) {
  if (rawId === undefined || rawId === null) return "";
  return String(rawId).trim();
}

function normalizeUrl(rawUrl) {
  if (rawUrl === undefined || rawUrl === null) return "";
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return "";
  if (/^(https?:\/\/|data:|blob:|\.\/|\/)\S*/i.test(trimmed)) {
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("./") || trimmed.startsWith("/") || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
      return trimmed;
    }
  }
  const cleanPath = trimmed.replace(/^\/+/, "");
  return `${R2_BASE_URL}/${cleanPath}`;
}

function extractR2Key(urlOrKey) {
  const val = String(urlOrKey || "").trim();
  if (!val) return "";
  const prefix = `${R2_BASE_URL}/`;
  if (val.startsWith(prefix)) {
    return decodeURIComponent(val.slice(prefix.length).split("?")[0]);
  }
  try {
    const parsed = new URL(val);
    if (parsed.hostname.endsWith(".r2.dev")) {
      return decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
    }
  } catch (_) {}
  return val.replace(/^\/+/, "").split("?")[0];
}

function getInitials(text) {
  const clean = String(text || "").trim();
  if (!clean) return "♪";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function safeCall(fn, fallback = undefined) {
  try {
    return fn();
  } catch (err) {
    return fallback;
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const state = {
  baseCatalog: [],
  catalog: [],
  profiles: [],
  activeProfileId: "",
  profileData: {},
  edits: {},
  addedTracks: [],
  removedTrackIds: [],
  r2PendingDelete: [],
  portadasMap: {},
  offlineMode: false,
  cachedTrackIds: new Set(),
  queue: [],
  originalQueue: [],
  currentIndex: -1,
  contextLabel: "Catálogo Principal",
  shuffle: false,
  repeatMode: "off",
  isPlaying: false,
  isSeeking: false,
  activeView: "home",
  activeLibraryTab: "playlists",
  selectedPlaylistId: null,
  searchQuery: "",
  searchFilter: "all",
  actionTargetTrackId: null,
  pickerTargetTrackId: null,
  downloadCancelled: false,
  isDownloadingBatch: false,
  hasUserInteractedWithPlayback: false,
  toastTimer: null
};

const audioEl = new Audio();
audioEl.preload = "none";

const dom = {
  ambientGlowPrimary: document.getElementById("ambient-glow-primary"),
  ambientGlowSecondary: document.getElementById("ambient-glow-secondary"),
  mainContent: document.getElementById("main-content"),
  mobileHeaderTitle: document.getElementById("mobile-header-title"),
  mobileProfileAvatar: document.getElementById("mobile-profile-avatar"),
  mobileProfileName: document.getElementById("mobile-profile-name"),
  sidebarProfileAvatar: document.getElementById("sidebar-profile-avatar"),
  sidebarProfileName: document.getElementById("sidebar-profile-name"),
  sidebarPlaylistList: document.getElementById("sidebar-playlist-list"),
  mobileChangesBadge: document.getElementById("mobile-changes-badge"),
  desktopChangesBadge: document.getElementById("desktop-changes-badge"),

  viewHome: document.getElementById("view-home"),
  viewSearch: document.getElementById("view-search"),
  viewLibrary: document.getElementById("view-library"),
  homeGreeting: document.getElementById("home-greeting"),
  homeSubtitle: document.getElementById("home-subtitle"),
  recentStrip: document.getElementById("recent-strip"),
  recentCountLabel: document.getElementById("recent-count-label"),
  artistsStrip: document.getElementById("artists-strip"),
  artistsCountLabel: document.getElementById("artists-count-label"),
  albumsStrip: document.getElementById("albums-strip"),
  albumsCountLabel: document.getElementById("albums-count-label"),
  homeTrackList: document.getElementById("home-track-list"),

  searchInput: document.getElementById("search-input"),
  btnClearSearch: document.getElementById("btn-clear-search"),
  searchPromptState: document.getElementById("search-prompt-state"),
  searchArtistsGroup: document.getElementById("search-artists-group"),
  searchArtistsStrip: document.getElementById("search-artists-strip"),
  searchAlbumsGroup: document.getElementById("search-albums-group"),
  searchAlbumsStrip: document.getElementById("search-albums-strip"),
  searchTracksGroup: document.getElementById("search-tracks-group"),
  searchTracksCount: document.getElementById("search-tracks-count"),
  searchTrackList: document.getElementById("search-track-list"),

  libraryProfileSubtitle: document.getElementById("library-profile-subtitle"),
  libraryPlaylistsGrid: document.getElementById("library-playlists-grid"),
  playlistDetailView: document.getElementById("playlist-detail-view"),
  playlistDetailTitle: document.getElementById("playlist-detail-title"),
  playlistDetailMeta: document.getElementById("playlist-detail-meta"),
  playlistDetailTracks: document.getElementById("playlist-detail-tracks"),
  likesCountMeta: document.getElementById("likes-count-meta"),
  likesTrackList: document.getElementById("likes-track-list"),
  offlineCountMeta: document.getElementById("offline-count-meta"),
  offlineTrackList: document.getElementById("offline-track-list"),
  manageChangesSummary: document.getElementById("manage-changes-summary"),
  manageBadgesRow: document.getElementById("manage-badges-row"),
  r2PendingCountLabel: document.getElementById("r2-pending-count-label"),
  r2PendingList: document.getElementById("r2-pending-list"),
  removedTracksCountLabel: document.getElementById("removed-tracks-count-label"),
  removedTracksList: document.getElementById("removed-tracks-list"),

  toggleOfflineSidebar: document.getElementById("toggle-offline-mode-sidebar"),
  toggleOfflineMobile: document.getElementById("toggle-offline-mode-mobile"),
  offlineStatusText: document.getElementById("offline-mode-status-text"),
  offlineStatusMobile: document.getElementById("offline-mode-status-mobile"),
  downloadProgressWrap: document.getElementById("download-progress-wrap"),
  downloadProgressLabel: document.getElementById("download-progress-label"),
  downloadProgressFill: document.getElementById("download-progress-fill"),
  homeDownloadBanner: document.getElementById("home-download-banner"),
  homeDownloadLabel: document.getElementById("home-download-label"),
  homeDownloadFill: document.getElementById("home-download-fill"),

  miniPlayer: document.getElementById("mini-player"),
  miniProgressFill: document.getElementById("mini-player-progress-fill"),
  miniTitle: document.getElementById("mini-title"),
  miniArtist: document.getElementById("mini-artist"),
  miniBtnLike: document.getElementById("mini-btn-like"),
  miniBtnPlay: document.getElementById("mini-btn-play"),
  miniBtnNext: document.getElementById("mini-btn-next"),

  fullPlayer: document.getElementById("full-player"),
  fullContextLabel: document.getElementById("full-context-label"),
  fullTitle: document.getElementById("full-title"),
  fullArtist: document.getElementById("full-artist"),
  fullAlbum: document.getElementById("full-album"),
  fullBtnLike: document.getElementById("full-btn-like"),
  fullProgressTrack: document.getElementById("full-progress-track"),
  fullProgressFill: document.getElementById("full-progress-fill"),
  fullProgressThumb: document.getElementById("full-progress-thumb"),
  fullCurrentTime: document.getElementById("full-current-time"),
  fullDurationTime: document.getElementById("full-duration-time"),
  fullBtnShuffle: document.getElementById("full-btn-shuffle"),
  fullBtnPrev: document.getElementById("full-btn-prev"),
  fullBtnPlay: document.getElementById("full-btn-play"),
  fullBtnNext: document.getElementById("full-btn-next"),
  fullBtnRepeat: document.getElementById("full-btn-repeat"),
  fullBtnDownload: document.getElementById("full-btn-download"),
  fullBtnPlaylist: document.getElementById("full-btn-playlist"),
  fullBtnEdit: document.getElementById("full-btn-edit"),
  queueCountLabel: document.getElementById("queue-count-label"),
  fullQueueList: document.getElementById("full-queue-list"),

  modalGroupDetail: document.getElementById("modal-group-detail"),
  groupDetailEyebrow: document.getElementById("group-detail-eyebrow"),
  groupDetailTitle: document.getElementById("group-detail-title"),
  groupDetailMeta: document.getElementById("group-detail-meta"),
  groupDetailTrackList: document.getElementById("group-detail-track-list"),

  modalEditTrack: document.getElementById("modal-edit-track"),
  formEditTrack: document.getElementById("form-edit-track"),
  editTrackId: document.getElementById("edit-track-id"),
  editTrackTitle: document.getElementById("edit-track-title"),
  editTrackArtist: document.getElementById("edit-track-artist"),
  editTrackAlbum: document.getElementById("edit-track-album"),
  editTrackCover: document.getElementById("edit-track-cover"),

  modalTrackActions: document.getElementById("modal-track-actions"),
  actionSheetTitle: document.getElementById("action-sheet-title"),
  actionSheetSubtitle: document.getElementById("action-sheet-subtitle"),

  modalPlaylistPicker: document.getElementById("modal-playlist-picker"),
  pickerPlaylistList: document.getElementById("picker-playlist-list"),
  formQuickPlaylist: document.getElementById("form-quick-playlist"),
  quickPlaylistName: document.getElementById("quick-playlist-name"),

  modalProfiles: document.getElementById("modal-profiles"),
  profilesList: document.getElementById("profiles-list"),
  formCreateProfile: document.getElementById("form-create-profile"),
  newProfileName: document.getElementById("new-profile-name"),

  formAddTrack: document.getElementById("form-add-track"),
  addTrackTitle: document.getElementById("add-track-title"),
  addTrackArtist: document.getElementById("add-track-artist"),
  addTrackAlbum: document.getElementById("add-track-album"),
  addTrackAudio: document.getElementById("add-track-audio"),
  addTrackCover: document.getElementById("add-track-cover"),

  toastBanner: document.getElementById("toast-banner")
};

function showToast(message) {
  safeCall(() => {
    const banner = dom.toastBanner || document.getElementById("toast-banner");
    if (!banner) return;
    banner.textContent = String(message || "");
    banner.classList.remove("hidden");
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
    }
    state.toastTimer = setTimeout(() => {
      banner.classList.add("hidden");
    }, 2600);
  });
}

function saveJson(key, value) {
  safeCall(() => {
    localStorage.setItem(key, JSON.stringify(value));
  });
}

function loadJson(key, fallback) {
  return safeCall(() => {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed !== null && parsed !== undefined ? parsed : fallback;
  }, fallback);
}

function ensureProfilesInitialized() {
  safeCall(() => {
    let profiles = loadJson(STORAGE_KEYS.PROFILES, []);
    if (!Array.isArray(profiles) || profiles.length === 0) {
      profiles = [{ id: "perfil-dainer", name: "Dainer" }];
      saveJson(STORAGE_KEYS.PROFILES, profiles);
    }
    state.profiles = profiles;

    let activeId = loadJson(STORAGE_KEYS.ACTIVE_PROFILE, "");
    if (!state.profiles.some((p) => p.id === activeId)) {
      activeId = state.profiles[0].id;
      saveJson(STORAGE_KEYS.ACTIVE_PROFILE, activeId);
    }
    state.activeProfileId = activeId;

    const rawProfileData = loadJson(STORAGE_KEYS.PROFILE_DATA, {});
    state.profileData = typeof rawProfileData === "object" && rawProfileData !== null ? rawProfileData : {};
    for (const p of state.profiles) {
      ensureProfileBucket(p.id);
    }
    saveJson(STORAGE_KEYS.PROFILE_DATA, state.profileData);
  });
}

function ensureProfileBucket(profileId) {
  const pid = String(profileId || "perfil-dainer");
  if (!state.profileData[pid]) {
    state.profileData[pid] = {
      likes: [],
      playlists: [],
      recentIds: [],
      lastTrackId: ""
    };
  }
  const bucket = state.profileData[pid];
  bucket.likes = Array.isArray(bucket.likes) ? bucket.likes.map(normalizeId).filter(Boolean) : [];
  bucket.playlists = Array.isArray(bucket.playlists)
    ? bucket.playlists.map((pl) => ({
        id: String(pl.id || `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        name: String(pl.name || "Playlist"),
        trackIds: Array.isArray(pl.trackIds) ? pl.trackIds.map(normalizeId).filter(Boolean) : []
      }))
    : [];
  bucket.recentIds = Array.isArray(bucket.recentIds) ? bucket.recentIds.map(normalizeId).filter(Boolean) : [];
  bucket.lastTrackId = normalizeId(bucket.lastTrackId || "");
  return bucket;
}

function getActiveProfile() {
  if (!Array.isArray(state.profiles) || state.profiles.length === 0) {
    state.profiles = [{ id: "perfil-dainer", name: "Dainer" }];
  }
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

function getActiveBucket() {
  return ensureProfileBucket(state.activeProfileId || getActiveProfile().id);
}

function persistProfileData() {
  saveJson(STORAGE_KEYS.PROFILE_DATA, state.profileData);
}

function switchProfile(profileId) {
  if (!state.profiles.some((p) => p.id === profileId)) return;
  state.activeProfileId = profileId;
  saveJson(STORAGE_KEYS.ACTIVE_PROFILE, profileId);
  ensureProfileBucket(profileId);
  const prof = getActiveProfile();
  showToast(`Perfil activo: ${prof.name}`);
  renderProfileChrome();
  renderAllViews();
  updateLikeButtonsUI();
}

function createProfile(name) {
  const cleanName = String(name || "").trim();
  if (!cleanName) return;
  const id = `perfil-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  state.profiles.push({ id, name: cleanName });
  ensureProfileBucket(id);
  saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  persistProfileData();
  switchProfile(id);
  renderProfilesModal();
}

function renameProfile(profileId, newName) {
  const cleanName = String(newName || "").trim();
  if (!cleanName) return;
  const target = state.profiles.find((p) => p.id === profileId);
  if (!target) return;
  target.name = cleanName;
  saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  renderProfileChrome();
  renderProfilesModal();
  showToast("Nombre de perfil actualizado");
}

function deleteProfile(profileId) {
  const remaining = state.profiles.filter((p) => p.id !== profileId);
  delete state.profileData[profileId];

  if (remaining.length === 0) {
    const baseProfile = { id: "perfil-dainer", name: "Dainer" };
    state.profiles = [baseProfile];
    ensureProfileBucket(baseProfile.id);
    state.activeProfileId = baseProfile.id;
  } else {
    state.profiles = remaining;
    if (state.activeProfileId === profileId) {
      state.activeProfileId = remaining[0].id;
    }
  }

  saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  saveJson(STORAGE_KEYS.ACTIVE_PROFILE, state.activeProfileId);
  persistProfileData();
  renderProfileChrome();
  renderProfilesModal();
  renderAllViews();
  showToast("Perfil eliminado");
}

function extractCoverValue(raw) {
  if (!raw || typeof raw !== "object") return "";
  const candidates = [
    raw.urlPortada,
    raw.urlportada,
    raw.portada,
    raw.coverUrl,
    raw.cover,
    raw.artwork,
    raw.imagen,
    raw.image,
    raw.img,
    raw.thumb,
    raw.thumbnail
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim() !== "") {
      return val.trim();
    }
  }
  return "";
}

function extractAudioValue(raw) {
  if (!raw || typeof raw !== "object") return "";
  const candidates = [
    raw.urlAudio,
    raw.urlaudio,
    raw.audioUrl,
    raw.audio,
    raw.url,
    raw.src,
    raw.archivo
  ];
  for (const val of candidates) {
    if (typeof val === "string" && val.trim() !== "") {
      return val.trim();
    }
  }
  return "";
}

function sanitizeRawTrack(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = normalizeId(raw.id ?? raw.trackId ?? raw.codigo);
  if (!id) return null;
  const titulo = String(raw.titulo ?? raw.title ?? raw.nombre ?? "Sin título").trim() || "Sin título";
  const artista = String(raw.artista ?? raw.artist ?? raw.autor ?? "Artista desconocido").trim() || "Artista desconocido";
  const album = String(raw.album ?? "Álbum").trim() || "Álbum";
  const urlAudio = normalizeUrl(extractAudioValue(raw));
  const urlPortada = normalizeUrl(extractCoverValue(raw));
  if (!urlAudio) return null;

  const extra = {};
  for (const [k, v] of Object.entries(raw)) {
    if (![
      "id", "trackId", "codigo",
      "titulo", "title", "nombre",
      "artista", "artist", "autor",
      "album",
      "urlAudio", "urlaudio", "audioUrl", "audio", "url", "src", "archivo",
      "urlPortada", "urlportada", "portada", "coverUrl", "cover", "artwork", "imagen", "image", "img", "thumb", "thumbnail"
    ].includes(k)) {
      extra[k] = v;
    }
  }

  return { ...extra, id, titulo, artista, album, urlAudio, urlPortada };
}

function applyPortadasSource(portadasObj, replaceAll = false) {
  if (!portadasObj || typeof portadasObj !== "object") return;
  const nextMap = replaceAll ? {} : { ...state.portadasMap };

  const keyToIds = new Map();
  for (const raw of [...(state.baseCatalog || []), ...(state.addedTracks || [])]) {
    if (!raw || typeof raw !== "object") continue;
    const tid = normalizeId(raw.id ?? raw.trackId ?? raw.codigo);
    if (!tid) continue;
    keyToIds.set(tid, tid);
    const audioVal = extractAudioValue(raw);
    if (audioVal) {
      const r2Key = extractR2Key(audioVal);
      if (r2Key) {
        keyToIds.set(r2Key, tid);
        const baseName = r2Key.split("/").pop();
        if (baseName) {
          keyToIds.set(baseName, tid);
          keyToIds.set(baseName.replace(/\.[^.]+$/, ""), tid);
        }
      }
    }
  }

  const entries = Array.isArray(portadasObj)
    ? portadasObj.map((item) => {
        if (!item || typeof item !== "object") return [null, ""];
        const rawId = normalizeId(item.id ?? item.trackId ?? item.codigo ?? item.key ?? item.archivo);
        return [rawId, extractCoverValue(item)];
      })
    : Object.entries(portadasObj);

  for (const [rawId, rawCover] of entries) {
    const cleanKey = normalizeId(rawId);
    if (!cleanKey) continue;
    let coverStr = "";
    if (typeof rawCover === "string") {
      coverStr = rawCover.trim();
    } else if (rawCover && typeof rawCover === "object") {
      coverStr = extractCoverValue(rawCover);
    }
    const normCover = normalizeUrl(coverStr);
    const resolvedId = keyToIds.get(cleanKey) || cleanKey;

    if (normCover) {
      nextMap[resolvedId] = normCover;
      if (resolvedId !== cleanKey) {
        nextMap[cleanKey] = normCover;
      }
    } else {
      delete nextMap[resolvedId];
      delete nextMap[cleanKey];
    }

    if (state.edits[resolvedId] && state.edits[resolvedId].urlPortada === undefined) {
      state.edits[resolvedId].urlPortada = normCover;
    }
  }
  state.portadasMap = nextMap;
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  saveJson(STORAGE_KEYS.EDITS, state.edits);
  if (navigator.onLine) {
    const uniqueCovers = Array.from(new Set(Object.values(nextMap).filter(Boolean)));
    uniqueCovers.slice(0, 60).forEach((u) => {
      cacheCoverIfPossible(u);
    });
  }
}

function reconcileR2PendingAgainstCatalog(remoteBaseCatalog) {
  if (!Array.isArray(state.r2PendingDelete) || state.r2PendingDelete.length === 0) return;

  const baseIds = new Set((remoteBaseCatalog || []).map((t) => normalizeId(t.id)));
  const baseKeys = new Set((remoteBaseCatalog || []).map((t) => extractR2Key(t.urlAudio)).filter(Boolean));
  const addedIds = new Set((state.addedTracks || []).map((t) => normalizeId(t.id)));
  const addedKeys = new Set((state.addedTracks || []).map((t) => extractR2Key(t.urlAudio)).filter(Boolean));

  const seenKeys = new Set();
  const reconciled = [];

  for (const item of state.r2PendingDelete) {
    const id = normalizeId(item.id);
    const key = extractR2Key(item.key || item.urlAudio);
    const dedupKey = `${id}::${key}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const stillInBase = (id && baseIds.has(id)) || (key && baseKeys.has(key));
    const stillInAdded = (id && addedIds.has(id)) || (key && addedKeys.has(key));

    if ((stillInBase || stillInAdded) && !state.removedTrackIds.includes(id)) {
      continue;
    }

    reconciled.push({
      id,
      key,
      urlAudio: normalizeUrl(item.urlAudio || key),
      titulo: item.titulo || "Pista eliminada",
      artista: item.artista || "",
      markedAt: item.markedAt || new Date().toISOString()
    });
  }

  state.r2PendingDelete = reconciled;
  saveJson(STORAGE_KEYS.R2_PENDING, state.r2PendingDelete);
}

function rebuildEffectiveCatalog() {
  safeCall(() => {
    const removedSet = new Set((state.removedTrackIds || []).map(normalizeId));
    const byId = new Map();

    for (const raw of (state.baseCatalog || [])) {
      const clean = sanitizeRawTrack(raw);
      if (!clean || removedSet.has(clean.id)) continue;
      byId.set(clean.id, { ...clean });
    }

    for (const raw of (state.addedTracks || [])) {
      const clean = sanitizeRawTrack(raw);
      if (!clean || removedSet.has(clean.id)) continue;
      byId.set(clean.id, { ...clean });
    }

    for (const [id, track] of byId.entries()) {
      if (state.portadasMap) {
        const r2Key = extractR2Key(track.urlAudio);
        const baseName = r2Key ? r2Key.split("/").pop() : "";
        const baseNoExt = baseName ? baseName.replace(/\.[^.]+$/, "") : "";
        const candidateKeys = [id, r2Key, baseName, baseNoExt].filter(Boolean);
        for (const k of candidateKeys) {
          if (Object.prototype.hasOwnProperty.call(state.portadasMap, k)) {
            const mappedCover = normalizeUrl(state.portadasMap[k]);
            if (mappedCover) {
              track.urlPortada = mappedCover;
              break;
            }
          }
        }
      }
      const edit = state.edits && state.edits[id];
      if (edit && typeof edit === "object") {
        if (typeof edit.titulo === "string" && edit.titulo.trim() !== "") {
          track.titulo = edit.titulo.trim();
        }
        if (typeof edit.artista === "string" && edit.artista.trim() !== "") {
          track.artista = edit.artista.trim();
        }
        if (typeof edit.album === "string" && edit.album.trim() !== "") {
          track.album = edit.album.trim();
        }
        if (typeof edit.urlPortada === "string") {
          track.urlPortada = edit.urlPortada.trim() !== "" ? normalizeUrl(edit.urlPortada) : "";
        }
      }
    }

    state.catalog = Array.from(byId.values());
  });
}

async function fetchJsonSafe(url) {
  try {
    const resp = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    if (!resp.ok) return null;
    return await resp.json();
  } catch (err) {
    return null;
  }
}

async function loadCatalogAndCovers(fromNetworkReload = false) {
  const cachedBase = loadJson(STORAGE_KEYS.BASE_CATALOG_SNAPSHOT, []);
  if (Array.isArray(cachedBase) && cachedBase.length > 0 && state.baseCatalog.length === 0) {
    state.baseCatalog = cachedBase;
  }

  const remoteCatalog = await fetchJsonSafe("./canciones.json");
  if (Array.isArray(remoteCatalog)) {
    state.baseCatalog = remoteCatalog.map(sanitizeRawTrack).filter(Boolean);
    saveJson(STORAGE_KEYS.BASE_CATALOG_SNAPSHOT, state.baseCatalog);
    if (fromNetworkReload) {
      reconcileR2PendingAgainstCatalog(state.baseCatalog);
    }
  } else if (state.baseCatalog.length === 0) {
    state.baseCatalog = [];
  }

  const remotePortadas = await fetchJsonSafe("./portadas.json");
  if (remotePortadas && typeof remotePortadas === "object") {
    applyPortadasSource(remotePortadas, fromNetworkReload);
  }

  rebuildEffectiveCatalog();
}

async function refreshCachedTrackIds() {
  try {
    if (!("caches" in window)) return;
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const keys = await cache.keys();
    const cachedUrls = new Set(keys.map((req) => req.url));
    const nextSet = new Set();
    for (const track of state.catalog) {
      if (cachedUrls.has(track.urlAudio)) {
        nextSet.add(track.id);
      }
    }
    state.cachedTrackIds = nextSet;
    saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, Array.from(nextSet));
  } catch (err) {
    const fallback = loadJson(STORAGE_KEYS.CACHED_TRACK_IDS, []);
    state.cachedTrackIds = new Set(Array.isArray(fallback) ? fallback : []);
  }
}

async function cacheCoverIfPossible(coverUrl) {
  if (!coverUrl || !("caches" in window)) return;
  try {
    const cache = await caches.open(COVER_CACHE_NAME);
    const existing = await cache.match(coverUrl);
    if (!existing) {
      const resp = await fetch(coverUrl, { mode: "cors" }).catch(() => fetch(coverUrl, { mode: "no-cors" }));
      if (resp && (resp.ok || resp.type === "opaque")) {
        await cache.put(coverUrl, resp);
      }
    }
  } catch (err) {}
}

async function downloadSingleTrack(track, silent = false) {
  if (!track || !track.urlAudio) return false;
  if (!navigator.onLine) {
    if (!silent) showToast("Sin conexión para descargar");
    return false;
  }
  try {
    const resp = await fetch(track.urlAudio);
    if (!resp || !resp.ok) {
      throw new Error(`HTTP ${resp ? resp.status : 0}`);
    }
    if ("caches" in window) {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      await cache.put(track.urlAudio, resp.clone());
    }
    if (track.urlPortada) {
      await cacheCoverIfPossible(track.urlPortada);
    }
    state.cachedTrackIds.add(track.id);
    saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, Array.from(state.cachedTrackIds));
    if (!silent) {
      showToast(`Guardada offline: ${track.titulo}`);
      renderAllViews();
      updateFullPlayerUI();
    }
    return true;
  } catch (err) {
    if (!silent) showToast(`Error al descargar: ${track.titulo}`);
    return false;
  }
}

async function toggleTrackDownload(trackId) {
  const track = getTrackById(trackId);
  if (!track) return;
  if (state.cachedTrackIds.has(track.id)) {
    try {
      if ("caches" in window) {
        const cache = await caches.open(AUDIO_CACHE_NAME);
        await cache.delete(track.urlAudio);
      }
      state.cachedTrackIds.delete(track.id);
      saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, Array.from(state.cachedTrackIds));
      showToast("Eliminada de caché local");
      renderAllViews();
      updateFullPlayerUI();
    } catch (_) {
      showToast("No se pudo eliminar de caché");
    }
  } else {
    await downloadSingleTrack(track, false);
  }
}

async function downloadAllTracks() {
  if (state.isDownloadingBatch) {
    showToast("Ya hay una descarga en curso");
    return;
  }
  if (!navigator.onLine) {
    showToast("Conéctate a internet para descargar el catálogo");
    return;
  }
  const targets = state.catalog.filter((t) => !state.cachedTrackIds.has(t.id));
  const total = state.catalog.length;
  let completed = total - targets.length;

  state.isDownloadingBatch = true;
  state.downloadCancelled = false;
  setDownloadProgressUI(true, completed, total);

  for (const track of targets) {
    if (state.downloadCancelled) break;
    const ok = await downloadSingleTrack(track, true);
    if (ok) {
      completed += 1;
      setDownloadProgressUI(true, completed, total);
      await new Promise((r) => setTimeout(r, 15));
    }
  }

  state.isDownloadingBatch = false;
  showToast(`Descargadas ${completed} de ${total}`);
  renderAllViews();
  updateFullPlayerUI();
  setTimeout(() => {
    if (!state.isDownloadingBatch) {
      setDownloadProgressUI(false, completed, total);
    }
  }, 2400);
}

function setDownloadProgressUI(visible, done, total) {
  const text = `Descargadas ${done} de ${total}`;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

  if (dom.downloadProgressWrap) {
    dom.downloadProgressWrap.classList.toggle("hidden", !visible);
  }
  if (dom.downloadProgressLabel) dom.downloadProgressLabel.textContent = text;
  if (dom.downloadProgressFill) dom.downloadProgressFill.style.width = `${pct}%`;

  if (dom.homeDownloadBanner) {
    dom.homeDownloadBanner.classList.toggle("hidden", !visible);
  }
  if (dom.homeDownloadLabel) dom.homeDownloadLabel.textContent = text;
  if (dom.homeDownloadFill) dom.homeDownloadFill.style.width = `${pct}%`;
}

async function clearAudioCache() {
  try {
    if ("caches" in window) {
      await caches.delete(AUDIO_CACHE_NAME);
    }
    state.cachedTrackIds.clear();
    saveJson(STORAGE_KEYS.CACHED_TRACK_IDS, []);
    showToast("Caché de audio borrada");
    renderAllViews();
    updateFullPlayerUI();
  } catch (err) {
    showToast("Error al borrar caché");
  }
}

function setOfflineMode(enabled) {
  state.offlineMode = Boolean(enabled);
  saveJson(STORAGE_KEYS.OFFLINE_MODE, state.offlineMode);
  if (dom.toggleOfflineSidebar) dom.toggleOfflineSidebar.checked = state.offlineMode;
  if (dom.toggleOfflineMobile) dom.toggleOfflineMobile.checked = state.offlineMode;
  const label = state.offlineMode ? "Activo · Solo pistas locales" : "Desactivado · Streaming + local";
  if (dom.offlineStatusText) dom.offlineStatusText.textContent = label;
  if (dom.offlineStatusMobile) dom.offlineStatusMobile.textContent = label;
  showToast(state.offlineMode ? "Modo Offline activado" : "Modo Offline desactivado");
  renderAllViews();
}

function isTrackPlayable(track) {
  if (!track) return false;
  if (!state.offlineMode) return true;
  return state.cachedTrackIds.has(track.id);
}

function buildCoverImageElement(coverUrl, titleText, frame) {
  const img = document.createElement("img");
  img.className = "cover-img";
  img.decoding = "async";
  img.alt = titleText;
  img.dataset.currentSrc = coverUrl;

  const markLoaded = () => {
    if (!frame) return;
    if (frame.dataset.activeCoverUrl !== coverUrl) return;
    frame.classList.remove("is-broken", "is-empty");
    frame.classList.add("has-valid-image");
    const validSrc = img.currentSrc || img.src;
    if (validSrc && !validSrc.startsWith("blob:") && !validSrc.startsWith("data:")) {
      cacheCoverIfPossible(validSrc);
    }
  };

  const markBroken = () => {
    if (!frame) return;
    if (frame.dataset.activeCoverUrl !== coverUrl) return;
    frame.classList.remove("has-valid-image");
    frame.classList.add("is-broken");
  };

  img.addEventListener("load", markLoaded);
  img.addEventListener("error", markBroken);

  img.referrerPolicy = "no-referrer";
  img.src = coverUrl;

  if (img.complete) {
    if (img.naturalWidth > 0) {
      markLoaded();
    } else {
      markBroken();
    }
  }

  return img;
}

function createCoverElement(track, extraClass = "") {
  const frame = document.createElement("div");
  frame.className = `cover-frame ${extraClass}`.trim();

  const fallback = document.createElement("div");
  fallback.className = "cover-fallback";
  fallback.textContent = getInitials(track ? track.titulo : "DM");
  frame.appendChild(fallback);

  syncCoverFrame(frame, track);
  return frame;
}

function resolveTrackCoverUrl(track) {
  if (!track) return "";
  const id = normalizeId(track.id);
  const edit = (id && state.edits && state.edits[id] && typeof state.edits[id] === "object")
    ? state.edits[id]
    : null;
  if (edit && typeof edit.urlPortada === "string") {
    return edit.urlPortada.trim() !== "" ? normalizeUrl(edit.urlPortada) : "";
  }
  if (state.portadasMap) {
    const r2Key = extractR2Key(track.urlAudio);
    const baseName = r2Key ? r2Key.split("/").pop() : "";
    const baseNoExt = baseName ? baseName.replace(/\.[^.]+$/, "") : "";
    const candidateKeys = [id, r2Key, baseName, baseNoExt].filter(Boolean);
    for (const k of candidateKeys) {
      if (Object.prototype.hasOwnProperty.call(state.portadasMap, k)) {
        const mapped = normalizeUrl(state.portadasMap[k]);
        if (mapped) return mapped;
      }
    }
  }
  return normalizeUrl(track.urlPortada || "");
}

function syncCoverFrame(frame, track) {
  if (!frame) return;
  let fallback = frame.querySelector(".cover-fallback");
  if (!fallback) {
    fallback = document.createElement("div");
    fallback.className = "cover-fallback";
    frame.appendChild(fallback);
  }

  const titleText = track && track.titulo ? track.titulo : "DM";
  fallback.textContent = getInitials(titleText);

  const coverUrl = resolveTrackCoverUrl(track);
  const prevUrl = frame.dataset.activeCoverUrl || "";
  const existingImgs = Array.from(frame.querySelectorAll("img.cover-img"));

  if (!coverUrl) {
    frame.dataset.activeCoverUrl = "";
    existingImgs.forEach((node) => {
      node.onload = null;
      node.onerror = null;
      node.removeAttribute("src");
      node.remove();
    });
    frame.classList.remove("has-valid-image", "is-broken");
    frame.classList.add("is-empty");
    return;
  }

  if (prevUrl === coverUrl && existingImgs.length === 1) {
    const currentImg = existingImgs[0];
    currentImg.alt = titleText;
    if (currentImg.complete && currentImg.naturalWidth > 0) {
      frame.classList.remove("is-broken", "is-empty");
      frame.classList.add("has-valid-image");
    } else if (currentImg.complete && currentImg.naturalWidth === 0) {
      frame.classList.remove("has-valid-image");
      frame.classList.add("is-broken");
    }
    return;
  }

  frame.dataset.activeCoverUrl = coverUrl;
  frame.classList.remove("is-empty", "is-broken", "has-valid-image");

  existingImgs.forEach((node) => {
    node.onload = null;
    node.onerror = null;
    node.removeAttribute("src");
    node.remove();
  });

  const freshImg = buildCoverImageElement(coverUrl, titleText, frame);
  frame.appendChild(freshImg);
  void frame.offsetWidth;
}

function applyAmbientColorFromCover(coverUrl) {
  const defaultPrimary = "147, 197, 253";
  const defaultSecondary = "56, 97, 156";

  if (!coverUrl) {
    document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
    document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
    return;
  }

  try {
    const probe = new Image();
    probe.crossOrigin = "anonymous";
    probe.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(probe, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          if (lum > 24 && lum < 235) {
            r += pr;
            g += pg;
            b += pb;
            count++;
          }
        }
        if (count > 0) {
          const ar = Math.min(220, Math.max(70, Math.round(r / count)));
          const ag = Math.min(220, Math.max(85, Math.round(g / count)));
          const ab = Math.min(240, Math.max(110, Math.round(b / count)));
          document.documentElement.style.setProperty("--ambient-rgb", `${ar}, ${ag}, ${ab}`);
          document.documentElement.style.setProperty(
            "--ambient-secondary-rgb",
            `${Math.round(ar * 0.55)}, ${Math.round(ag * 0.65)}, ${Math.round(ab * 0.85)}`
          );
        }
      } catch (_) {
        document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
        document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
      }
    };
    probe.onerror = () => {
      document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
      document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
    };
    probe.src = coverUrl;
  } catch (_) {
    document.documentElement.style.setProperty("--ambient-rgb", defaultPrimary);
    document.documentElement.style.setProperty("--ambient-secondary-rgb", defaultSecondary);
  }
}

function getTrackById(id) {
  const norm = normalizeId(id);
  return state.catalog.find((t) => t.id === norm) || null;
}

function getCurrentTrack() {
  if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) return null;
  const id = state.queue[state.currentIndex];
  return getTrackById(id);
}

function isLiked(trackId) {
  const bucket = getActiveBucket();
  return bucket.likes.includes(normalizeId(trackId));
}

function toggleLike(trackId) {
  const id = normalizeId(trackId);
  if (!id) return;
  const bucket = getActiveBucket();
  const idx = bucket.likes.indexOf(id);
  if (idx >= 0) {
    bucket.likes.splice(idx, 1);
    showToast("Quitado de Me gusta");
  } else {
    bucket.likes.unshift(id);
    showToast("Añadido a Me gusta");
  }
  persistProfileData();
  updateLikeButtonsUI();
  if (state.activeView === "library") {
    renderLibraryView();
  }
}

function recordRecentTrack(trackId) {
  const id = normalizeId(trackId);
  if (!id) return;
  const bucket = getActiveBucket();
  bucket.recentIds = [id, ...bucket.recentIds.filter((item) => item !== id)].slice(0, 25);
  bucket.lastTrackId = id;
  persistProfileData();
  saveSessionState();
}

function buildShuffledQueue(trackIds, startTrackId = null) {
  const pool = [...trackIds];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  if (startTrackId) {
    const idx = pool.indexOf(startTrackId);
    if (idx > 0) {
      pool.splice(idx, 1);
      pool.unshift(startTrackId);
    } else if (idx === -1) {
      pool.unshift(startTrackId);
    }
  }
  return pool;
}

function startPlayback(trackIds, startIndex = 0, contextLabel = "Catálogo Principal", autoPlay = true) {
  const validIds = (trackIds || [])
    .map(normalizeId)
    .filter((id) => {
      const tr = getTrackById(id);
      return tr && isTrackPlayable(tr);
    });

  if (validIds.length === 0) {
    showToast(state.offlineMode ? "No hay pistas locales disponibles en esta selección" : "No hay pistas para reproducir");
    return;
  }

  state.hasUserInteractedWithPlayback = true;
  state.originalQueue = [...validIds];
  state.contextLabel = contextLabel;

  const targetId = validIds[Math.max(0, Math.min(startIndex, validIds.length - 1))];
  if (state.shuffle) {
    state.queue = buildShuffledQueue(validIds, targetId);
    state.currentIndex = 0;
  } else {
    state.queue = [...validIds];
    state.currentIndex = Math.max(0, state.queue.indexOf(targetId));
  }

  loadTrackAtIndex(state.currentIndex, autoPlay, 0);
}

async function loadTrackAtIndex(index, autoPlay = true, resumeSeconds = 0) {
  if (index < 0 || index >= state.queue.length) return;
  const trackId = state.queue[index];
  const track = getTrackById(trackId);
  if (!track) return;

  if (!isTrackPlayable(track)) {
    const nextPlayableIdx = state.queue.findIndex((qid, qIdx) => {
      if (qIdx <= index) return false;
      const candidate = getTrackById(qid);
      return candidate && isTrackPlayable(candidate);
    });
    if (nextPlayableIdx !== -1) {
      loadTrackAtIndex(nextPlayableIdx, autoPlay, 0);
      return;
    }
    showToast("Pista no disponible en Modo Offline");
    return;
  }

  let hasCachedAudio = false;
  try {
    if ("caches" in window) {
      const cache = await caches.open(AUDIO_CACHE_NAME);
      const cachedResp = await cache.match(track.urlAudio);
      hasCachedAudio = Boolean(cachedResp);
      if (!cachedResp && state.offlineMode) {
        showToast("Esta pista no está guardada sin conexión");
        return;
      }
    }
  } catch (_) {}

  if (state.offlineMode && !hasCachedAudio && !state.cachedTrackIds.has(track.id)) {
    showToast("Esta pista no está guardada sin conexión");
    return;
  }

  state.currentIndex = index;
  recordRecentTrack(track.id);

  audioEl.pause();
  audioEl.src = track.urlAudio;
  audioEl.load();

  if (resumeSeconds > 0) {
    audioEl.addEventListener("loadedmetadata", function onMetaOnce() {
      audioEl.removeEventListener("loadedmetadata", onMetaOnce);
      if (Number.isFinite(audioEl.duration) && resumeSeconds < audioEl.duration) {
        audioEl.currentTime = resumeSeconds;
      }
    });
  }

  applyAmbientColorFromCover(resolveTrackCoverUrl(track));
  renderPlayerChrome();
  renderQueueList();
  renderTrackListsHighlight();
  updateMediaSessionMetadata(track);

  // Precarga solo la portada de la siguiente pista
  const nextTrackForCover = getTrackById(state.queue[index + 1]);
  const nextCoverUrl = nextTrackForCover ? resolveTrackCoverUrl(nextTrackForCover) : "";
  if (nextCoverUrl) {
    const pre = new Image();
    pre.referrerPolicy = "no-referrer";
    pre.src = nextCoverUrl;
  }

  if (autoPlay || hasCachedAudio) {
    if (autoPlay) {
      try {
        await audioEl.play();
        state.isPlaying = true;
      } catch (err) {
        state.isPlaying = false;
      }
    } else {
      state.isPlaying = false;
    }
  } else {
    state.isPlaying = false;
  }

  renderPlayerChrome();
  updateMediaSessionPlaybackState();
  saveSessionState();
}

async function togglePlayPause() {
  state.hasUserInteractedWithPlayback = true;
  const current = getCurrentTrack();
  if (!current) {
    if (state.catalog.length > 0) {
      startPlayback(state.catalog.map((t) => t.id), 0, "Catálogo Principal", true);
    }
    return;
  }

  if (audioEl.paused) {
    if (!audioEl.src || audioEl.src !== current.urlAudio) {
      await loadTrackAtIndex(state.currentIndex, true, 0);
      return;
    }
    try {
      await audioEl.play();
      state.isPlaying = true;
    } catch (err) {
      showToast("Toca de nuevo para iniciar reproducción");
    }
  } else {
    audioEl.pause();
    state.isPlaying = false;
  }
  renderPlayerChrome();
  updateMediaSessionPlaybackState();
  saveSessionState();
}

function playNextTrack(fromEnded = false) {
  if (state.queue.length === 0) return;

  if (fromEnded && state.repeatMode === "one") {
    audioEl.currentTime = 0;
    audioEl.play().catch(() => {});
    return;
  }

  let nextIdx = state.currentIndex + 1;
  if (nextIdx >= state.queue.length) {
    if (state.repeatMode === "all" || fromEnded) {
      nextIdx = 0;
      if (state.shuffle) {
        state.queue = buildShuffledQueue(state.originalQueue);
      }
    } else {
      nextIdx = 0;
    }
  }

  loadTrackAtIndex(nextIdx, true, 0);
}

function playPrevTrack() {
  if (state.queue.length === 0) return;
  if (audioEl.currentTime > 3) {
    audioEl.currentTime = 0;
    updateMediaSessionPosition();
    return;
  }
  let prevIdx = state.currentIndex - 1;
  if (prevIdx < 0) {
    prevIdx = state.queue.length - 1;
  }
  loadTrackAtIndex(prevIdx, true, 0);
}

function toggleShuffleMode() {
  state.shuffle = !state.shuffle;
  const current = getCurrentTrack();
  if (state.shuffle && state.originalQueue.length > 0) {
    const activeId = current ? current.id : null;
    state.queue = buildShuffledQueue(state.originalQueue, activeId);
    state.currentIndex = 0;
    showToast("Aleatorio activado");
  } else if (state.originalQueue.length > 0) {
    state.queue = [...state.originalQueue];
    state.currentIndex = current ? Math.max(0, state.queue.indexOf(current.id)) : 0;
    showToast("Aleatorio desactivado");
  }
  renderPlayerChrome();
  renderQueueList();
  saveSessionState();
}

function cycleRepeatMode() {
  const order = ["off", "all", "one"];
  const idx = order.indexOf(state.repeatMode);
  state.repeatMode = order[(idx + 1) % order.length];
  const msgs = {
    off: "Repetir desactivado",
    all: "Repetir cola",
    one: "Repetir una canción"
  };
  showToast(msgs[state.repeatMode]);
  renderPlayerChrome();
  saveSessionState();
}

function playNextInQueue(trackId) {
  const id = normalizeId(trackId);
  const track = getTrackById(id);
  if (!track || !isTrackPlayable(track)) {
    showToast("Pista no disponible");
    return;
  }
  if (state.queue.length === 0) {
    startPlayback([id], 0, "Cola", true);
    return;
  }
  const existingIdx = state.queue.indexOf(id);
  if (existingIdx !== -1) {
    state.queue.splice(existingIdx, 1);
    if (existingIdx < state.currentIndex) {
      state.currentIndex -= 1;
    }
  }
  const insertAt = Math.min(state.queue.length, state.currentIndex + 1);
  state.queue.splice(insertAt, 0, id);
  renderQueueList();
  showToast("Se reproducirá a continuación");
}

function removeQueueItemAt(index) {
  if (index < 0 || index >= state.queue.length) return;
  if (index === state.currentIndex) {
    showToast("Es la pista activa");
    return;
  }
  state.queue.splice(index, 1);
  if (index < state.currentIndex) {
    state.currentIndex -= 1;
  }
  renderQueueList();
  saveSessionState();
}

function clearUpcomingQueue() {
  if (state.currentIndex < 0) return;
  state.queue = state.queue.slice(0, state.currentIndex + 1);
  renderQueueList();
  saveSessionState();
  showToast("Cola siguiente limpiada");
}

function detectImageMimeType(url) {
  const clean = String(url || "").split("?")[0].toLowerCase();
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".gif")) return "image/gif";
  if (clean.endsWith(".avif")) return "image/avif";
  return "image/jpeg";
}

function updateMediaSessionMetadata(track) {
  if (!("mediaSession" in navigator) || !track) return;
  const coverUrl = resolveTrackCoverUrl(track);
  const artwork = [];
  if (coverUrl) {
    const mime = detectImageMimeType(coverUrl);
    artwork.push({ src: coverUrl, sizes: "512x512", type: mime });
    artwork.push({ src: coverUrl, sizes: "192x192", type: mime });
  } else {
    artwork.push({ src: "./icon-512.png", sizes: "512x512", type: "image/png" });
    artwork.push({ src: "./icon-192.png", sizes: "192x192", type: "image/png" });
  }

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.titulo,
      artist: track.artista,
      album: track.album,
      artwork
    });
  } catch (_) {}
}

function updateMediaSessionPlaybackState() {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state.isPlaying ? "playing" : "paused";
  } catch (_) {}
}

function updateMediaSessionPosition() {
  if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
  const dur = audioEl.duration;
  if (!Number.isFinite(dur) || dur <= 0) return;
  try {
    navigator.mediaSession.setPositionState({
      duration: dur,
      playbackRate: audioEl.playbackRate || 1,
      position: Math.min(dur, Math.max(0, audioEl.currentTime || 0))
    });
  } catch (_) {}
}

function registerMediaSessionHandlers() {
  if (!("mediaSession" in navigator)) return;
  const handlers = {
    play: () => togglePlayPause(),
    pause: () => togglePlayPause(),
    previoustrack: () => playPrevTrack(),
    nexttrack: () => playNextTrack(false),
    seekto: (details) => {
      if (details && typeof details.seekTime === "number" && Number.isFinite(audioEl.duration)) {
        audioEl.currentTime = Math.max(0, Math.min(audioEl.duration, details.seekTime));
        updateProgressUI();
        updateMediaSessionPosition();
      }
    }
  };
  for (const [action, fn] of Object.entries(handlers)) {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch (_) {}
  }
}

function saveSessionState() {
  const current = getCurrentTrack();
  saveJson(STORAGE_KEYS.SESSION, {
    queue: state.queue,
    originalQueue: state.originalQueue,
    currentIndex: state.currentIndex,
    currentTrackId: current ? current.id : "",
    contextLabel: state.contextLabel,
    shuffle: state.shuffle,
    repeatMode: state.repeatMode,
    position: Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0
  });
}

function restoreSessionState() {
  if (state.hasUserInteractedWithPlayback && state.queue.length > 0) {
    renderPlayerChrome();
    renderQueueList();
    return;
  }

  const saved = loadJson(STORAGE_KEYS.SESSION, null);
  if (!saved || typeof saved !== "object") return;

  state.shuffle = Boolean(saved.shuffle);
  state.repeatMode = ["off", "all", "one"].includes(saved.repeatMode) ? saved.repeatMode : "off";
  state.contextLabel = saved.contextLabel || "Catálogo Principal";

  const validQueue = (Array.isArray(saved.queue) ? saved.queue : [])
    .map(normalizeId)
    .filter((id) => Boolean(getTrackById(id)));

  if (validQueue.length > 0) {
    state.queue = validQueue;
    state.originalQueue = (Array.isArray(saved.originalQueue) && saved.originalQueue.length > 0)
      ? saved.originalQueue.map(normalizeId).filter((id) => Boolean(getTrackById(id)))
      : [...validQueue];

    let idx = Number.isInteger(saved.currentIndex) ? saved.currentIndex : 0;
    if (saved.currentTrackId) {
      const foundIdx = state.queue.indexOf(normalizeId(saved.currentTrackId));
      if (foundIdx !== -1) idx = foundIdx;
    }
    state.currentIndex = Math.max(0, Math.min(idx, state.queue.length - 1));
    const track = getTrackById(state.queue[state.currentIndex]);
    if (track) {
      if (!audioEl.src || audioEl.src !== track.urlAudio) {
        audioEl.src = track.urlAudio;
      }
      if (typeof saved.position === "number" && saved.position > 0) {
        audioEl.addEventListener("loadedmetadata", function oncePos() {
          audioEl.removeEventListener("loadedmetadata", oncePos);
          if (Number.isFinite(audioEl.duration) && saved.position < audioEl.duration) {
            audioEl.currentTime = saved.position;
            updateProgressUI();
          }
        });
      }
      applyAmbientColorFromCover(resolveTrackCoverUrl(track));
      renderPlayerChrome();
      renderQueueList();
      updateMediaSessionMetadata(track);
    }
  }
}

function openEditTrackModal(trackId) {
  const track = getTrackById(trackId);
  if (!track || !dom.modalEditTrack) return;
  if (dom.editTrackId) dom.editTrackId.value = track.id;
  if (dom.editTrackTitle) dom.editTrackTitle.value = track.titulo;
  if (dom.editTrackArtist) dom.editTrackArtist.value = track.artista;
  if (dom.editTrackAlbum) dom.editTrackAlbum.value = track.album;
  if (dom.editTrackCover) dom.editTrackCover.value = track.urlPortada || "";
  dom.modalEditTrack.classList.remove("hidden");
}

function saveEditedTrack(e) {
  if (e && e.preventDefault) e.preventDefault();
  const id = normalizeId(dom.editTrackId ? dom.editTrackId.value : "");
  if (!id) return;
  const titulo = (dom.editTrackTitle ? dom.editTrackTitle.value : "").trim() || "Sin título";
  const artista = (dom.editTrackArtist ? dom.editTrackArtist.value : "").trim() || "Artista desconocido";
  const album = (dom.editTrackAlbum ? dom.editTrackAlbum.value : "").trim() || "Álbum";
  const urlPortada = normalizeUrl(dom.editTrackCover ? dom.editTrackCover.value : "");

  state.edits[id] = { titulo, artista, album, urlPortada };
  state.portadasMap[id] = urlPortada;
  saveJson(STORAGE_KEYS.EDITS, state.edits);
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);

  rebuildEffectiveCatalog();
  if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
  showToast("Cambios guardados");
  renderAllViews();
  renderPlayerChrome();
  renderQueueList();
  const curAfterEdit = getCurrentTrack();
  if (curAfterEdit) {
    applyAmbientColorFromCover(resolveTrackCoverUrl(curAfterEdit));
    updateMediaSessionMetadata(curAfterEdit);
  }
}

function revertTrackEdit() {
  const id = normalizeId(dom.editTrackId ? dom.editTrackId.value : "");
  if (!id) return;
  delete state.edits[id];
  delete state.portadasMap[id];
  saveJson(STORAGE_KEYS.EDITS, state.edits);
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  rebuildEffectiveCatalog();
  if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
  showToast("Revertido al catálogo original");
  renderAllViews();
  renderPlayerChrome();
}

function handleAddTrackSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const titulo = (dom.addTrackTitle ? dom.addTrackTitle.value : "").trim();
  const artista = (dom.addTrackArtist ? dom.addTrackArtist.value : "").trim() || "Artista desconocido";
  const album = (dom.addTrackAlbum ? dom.addTrackAlbum.value : "").trim() || "Álbum";
  const rawAudio = (dom.addTrackAudio ? dom.addTrackAudio.value : "").trim();
  const rawCover = (dom.addTrackCover ? dom.addTrackCover.value : "").trim();

  if (!titulo || !rawAudio) {
    showToast("Completa título y URL o archivo de audio");
    return;
  }

  const urlAudio = normalizeUrl(rawAudio);
  const urlPortada = normalizeUrl(rawCover);
  const generatedId = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  state.removedTrackIds = state.removedTrackIds.filter((rid) => rid !== generatedId);

  const newTrack = { id: generatedId, titulo, artista, album, urlAudio, urlPortada };

  state.addedTracks.push(newTrack);
  if (urlPortada) {
    state.portadasMap[generatedId] = urlPortada;
    saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  }

  saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);
  saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);

  rebuildEffectiveCatalog();
  if (dom.formAddTrack) dom.formAddTrack.reset();
  showToast("Canción agregada al catálogo");
  renderAllViews();
}

function removeTrackFromCatalog(trackId, markForR2Delete = false) {
  const id = normalizeId(trackId);
  const track = getTrackById(id) || state.baseCatalog.find((t) => normalizeId(t.id) === id);
  if (!id) return;

  if (!state.removedTrackIds.includes(id)) {
    state.removedTrackIds.push(id);
    saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);
  }

  state.addedTracks = state.addedTracks.filter((t) => normalizeId(t.id) !== id);
  saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);

  if (markForR2Delete && track) {
    const key = extractR2Key(track.urlAudio);
    const exists = state.r2PendingDelete.some((item) => normalizeId(item.id) === id || (key && item.key === key));
    if (!exists) {
      state.r2PendingDelete.push({
        id,
        key,
        urlAudio: track.urlAudio,
        titulo: track.titulo,
        artista: track.artista,
        markedAt: new Date().toISOString()
      });
      saveJson(STORAGE_KEYS.R2_PENDING, state.r2PendingDelete);
    }
  }

  rebuildEffectiveCatalog();
  closeAllModals();
  showToast(markForR2Delete ? "Quitada y marcada para borrar en R2" : "Canción quitada del catálogo");
  renderAllViews();
}

function restoreRemovedTrack(trackId) {
  const id = normalizeId(trackId);
  state.removedTrackIds = state.removedTrackIds.filter((rid) => rid !== id);
  saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);
  rebuildEffectiveCatalog();
  showToast("Canción restaurada al catálogo");
  renderAllViews();
}

function clearR2PendingList() {
  state.r2PendingDelete = [];
  saveJson(STORAGE_KEYS.R2_PENDING, []);
  showToast("Pendientes de borrado R2 limpiados");
  renderManageTab();
  updateChangesBadges();
}

function mergeExternalCatalogJson(rawArray) {
  if (!Array.isArray(rawArray)) {
    showToast("El archivo JSON debe contener un arreglo de canciones");
    return;
  }

  const removedSet = new Set(state.removedTrackIds.map(normalizeId));
  const existingIds = new Set(state.catalog.map((t) => t.id));
  const existingAudioUrls = new Set(state.catalog.map((t) => t.urlAudio.toLowerCase()));

  let addedCount = 0;
  for (const item of rawArray) {
    const clean = sanitizeRawTrack(item);
    if (!clean) continue;
    if (removedSet.has(clean.id)) continue;
    if (existingIds.has(clean.id) || existingAudioUrls.has(clean.urlAudio.toLowerCase())) continue;

    state.addedTracks.push(clean);
    existingIds.add(clean.id);
    existingAudioUrls.add(clean.urlAudio.toLowerCase());
    if (clean.urlPortada && !state.portadasMap[clean.id]) {
      state.portadasMap[clean.id] = clean.urlPortada;
    }
    addedCount++;
  }

  saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);
  saveJson(STORAGE_KEYS.PORTADAS_MAP, state.portadasMap);
  rebuildEffectiveCatalog();
  showToast(`Fusionadas ${addedCount} canciones nuevas`);
  renderAllViews();
}

function downloadJsonFile(filename, dataObj) {
  const jsonText = JSON.stringify(dataObj, null, 2);
  const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });

  let triggered = safeCall(() => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    a.style.position = "fixed";
    a.style.left = "-9999px";
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      safeCall(() => document.body.removeChild(a));
      safeCall(() => URL.revokeObjectURL(url));
    }, 15000);
    return true;
  }, false);

  if (!triggered && navigator.canShare && navigator.share) {
    safeCall(async () => {
      const file = new File([blob], filename, { type: "application/json" });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename });
        triggered = true;
      }
    });
  }

  if (!triggered) {
    safeCall(() => {
      const dataUri = "data:application/json;charset=utf-8," + encodeURIComponent(jsonText);
      const fallbackLink = document.createElement("a");
      fallbackLink.href = dataUri;
      fallbackLink.download = filename;
      fallbackLink.style.display = "none";
      document.body.appendChild(fallbackLink);
      fallbackLink.click();
      setTimeout(() => safeCall(() => document.body.removeChild(fallbackLink)), 5000);
    });
  }
}

function exportCancionesJson() {
  rebuildEffectiveCatalog();
  const exported = (state.catalog || []).map((track) => ({
    ...track,
    id: normalizeId(track.id),
    titulo: String(track.titulo || "").trim(),
    artista: String(track.artista || "").trim(),
    album: String(track.album || "").trim(),
    urlAudio: normalizeUrl(track.urlAudio),
    urlPortada: resolveTrackCoverUrl(track)
  }));
  downloadJsonFile("canciones.json", exported);
  showToast(`Exportado canciones.json (${exported.length} pistas)`);
}

function exportPortadasJson() {
  rebuildEffectiveCatalog();
  const map = {};
  for (const track of (state.catalog || [])) {
    const cover = resolveTrackCoverUrl(track);
    if (cover) {
      map[normalizeId(track.id)] = cover;
    }
  }
  for (const [id, url] of Object.entries(state.portadasMap || {})) {
    const normId = normalizeId(id);
    if (!normId || (state.removedTrackIds || []).includes(normId)) continue;
    const normUrl = normalizeUrl(url);
    if (normUrl && !map[normId]) {
      map[normId] = normUrl;
    }
  }
  downloadJsonFile("portadas.json", map);
  showToast(`Exportado portadas.json (${Object.keys(map).length} portadas)`);
}

function exportListasJson() {
  const activeProfile = getActiveProfile();
  const bucket = getActiveBucket();

  const playlists = (bucket.playlists || []).map((pl) => ({
    id: pl.id,
    name: pl.name,
    trackIds: (pl.trackIds || []).map(normalizeId).filter(Boolean)
  }));

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    profileId: activeProfile.id,
    profileName: activeProfile.name,
    likes: (bucket.likes || []).map(normalizeId).filter(Boolean),
    playlists
  };

  downloadJsonFile("listas.json", payload);
  showToast(`Exportado listas.json (${playlists.length} listas)`);
}

function importListasJson(data) {
  if (!data || typeof data !== "object") {
    showToast("Archivo listas.json inválido");
    return;
  }
  const bucket = getActiveBucket();

  if (Array.isArray(data.likes)) {
    const mergedLikes = new Set([...bucket.likes, ...data.likes.map(normalizeId).filter(Boolean)]);
    bucket.likes = Array.from(mergedLikes);
  }

  const incomingPlaylists = Array.isArray(data) ? data : data.playlists;
  if (Array.isArray(incomingPlaylists)) {
    for (const rawPl of incomingPlaylists) {
      if (!rawPl || typeof rawPl !== "object") continue;
      const name = String(rawPl.name || rawPl.nombre || "Playlist importada").trim();
      const ids = Array.isArray(rawPl.trackIds) ? rawPl.trackIds.map(normalizeId).filter(Boolean) : [];
      const existing = bucket.playlists.find((p) => p.id === rawPl.id || p.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        existing.trackIds = Array.from(new Set([...existing.trackIds, ...ids]));
      } else {
        bucket.playlists.push({
          id: rawPl.id || `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          trackIds: ids
        });
      }
    }
  }

  persistProfileData();
  renderSidebarPlaylists();
  renderAllViews();
  showToast("Listas importadas correctamente");
}

function exportBorrarR2Json() {
  const items = (state.r2PendingDelete || []).map((item) => ({
    id: normalizeId(item.id),
    key: extractR2Key(item.key || item.urlAudio),
    urlAudio: normalizeUrl(item.urlAudio || item.key),
    titulo: item.titulo || ""
  }));
  const payload = {
    bucket: "pub-af01a7fd574a4839ac70326651491603",
    generatedAt: new Date().toISOString(),
    items
  };
  downloadJsonFile("borrar_r2.json", payload);
  showToast(`Descargando borrar_r2.json (${payload.items.length})`);
}

function exportFullBackupJson() {
  const backup = {
    version: 2,
    exportedAt: new Date().toISOString(),
    profiles: state.profiles,
    activeProfileId: state.activeProfileId,
    profileData: state.profileData,
    edits: state.edits,
    addedTracks: state.addedTracks,
    removedTrackIds: state.removedTrackIds,
    r2PendingDelete: state.r2PendingDelete,
    portadasMap: state.portadasMap,
    offlineMode: state.offlineMode,
    baseCatalog: state.baseCatalog
  };
  downloadJsonFile("dainer-music-respaldo.json", backup);
  showToast("Descargando respaldo completo");
}

function importFullBackupJson(data) {
  if (!data || typeof data !== "object") {
    showToast("Archivo de respaldo inválido");
    return;
  }
  if (Array.isArray(data.profiles) && data.profiles.length > 0) {
    state.profiles = data.profiles;
    saveJson(STORAGE_KEYS.PROFILES, state.profiles);
  }
  if (data.activeProfileId) {
    state.activeProfileId = data.activeProfileId;
    saveJson(STORAGE_KEYS.ACTIVE_PROFILE, state.activeProfileId);
  }
  if (data.profileData && typeof data.profileData === "object") {
    state.profileData = data.profileData;
    persistProfileData();
  }
  if (data.edits && typeof data.edits === "object") {
    state.edits = data.edits;
    saveJson(STORAGE_KEYS.EDITS, state.edits);
  }
  if (Array.isArray(data.addedTracks)) {
    state.addedTracks = data.addedTracks;
    saveJson(STORAGE_KEYS.ADDED_TRACKS, state.addedTracks);
  }
  if (Array.isArray(data.removedTrackIds)) {
    state.removedTrackIds = data.removedTrackIds.map(normalizeId);
    saveJson(STORAGE_KEYS.REMOVED_IDS, state.removedTrackIds);
  }
  if (Array.isArray(data.r2PendingDelete)) {
    state.r2PendingDelete = data.r2PendingDelete;
    saveJson(STORAGE_KEYS.R2_PENDING, state.r2PendingDelete);
  }
  if (Array.isArray(data.baseCatalog) && data.baseCatalog.length > 0 && state.baseCatalog.length === 0) {
    state.baseCatalog = data.baseCatalog.map(sanitizeRawTrack).filter(Boolean);
    saveJson(STORAGE_KEYS.BASE_CATALOG_SNAPSHOT, state.baseCatalog);
  }
  if (typeof data.offlineMode === "boolean") {
    setOfflineMode(data.offlineMode);
  }
  if (data.portadasMap && typeof data.portadasMap === "object") {
    applyPortadasSource(data.portadasMap, true);
  }

  ensureProfilesInitialized();
  rebuildEffectiveCatalog();
  renderProfileChrome();
  renderAllViews();
  showToast("Respaldo restaurado correctamente");
}

function createPlaylist(name) {
  const clean = String(name || "").trim();
  if (!clean) return null;
  const bucket = getActiveBucket();
  const pl = {
    id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    trackIds: []
  };
  bucket.playlists.unshift(pl);
  persistProfileData();
  renderSidebarPlaylists();
  if (state.activeView === "library") renderLibraryView();
  showToast(`Playlist "${clean}" creada`);
  return pl;
}

function deletePlaylist(playlistId) {
  const bucket = getActiveBucket();
  bucket.playlists = bucket.playlists.filter((p) => p.id !== playlistId);
  if (state.selectedPlaylistId === playlistId) {
    state.selectedPlaylistId = null;
  }
  persistProfileData();
  renderSidebarPlaylists();
  renderLibraryView();
  showToast("Playlist eliminada");
}

function addTrackToPlaylist(playlistId, trackId) {
  const id = normalizeId(trackId);
  if (!id) return;
  const bucket = getActiveBucket();
  const pl = bucket.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  if (!pl.trackIds.includes(id)) {
    pl.trackIds.push(id);
    persistProfileData();
    showToast(`Añadida a "${pl.name}"`);
  } else {
    showToast(`Ya está en "${pl.name}"`);
  }
  renderSidebarPlaylists();
  if (state.activeView === "library") renderLibraryView();
}

function removeTrackFromPlaylist(playlistId, trackId) {
  const id = normalizeId(trackId);
  const bucket = getActiveBucket();
  const pl = bucket.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  pl.trackIds = pl.trackIds.filter((tid) => tid !== id);
  persistProfileData();
  renderLibraryView();
  showToast("Quitada de la playlist");
}

function pickBestGroupCover(tracks) {
  for (const tr of tracks) {
    const c = resolveTrackCoverUrl(tr);
    if (c) return c;
  }
  return "";
}

function groupByArtist() {
  const map = new Map();
  for (const tr of state.catalog) {
    const key = tr.artista || "Artista desconocido";
    if (!map.has(key)) {
      map.set(key, { name: key, tracks: [], cover: "" });
    }
    const entry = map.get(key);
    entry.tracks.push(tr);
  }
  const result = Array.from(map.values());
  for (const entry of result) {
    entry.cover = pickBestGroupCover(entry.tracks);
  }
  return result;
}

function groupByAlbum() {
  const map = new Map();
  for (const tr of state.catalog) {
    const albumName = tr.album || "Álbum";
    const key = `${albumName}__${tr.artista || ""}`;
    if (!map.has(key)) {
      map.set(key, { title: albumName, artist: tr.artista || "", tracks: [], cover: "" });
    }
    const entry = map.get(key);
    entry.tracks.push(tr);
  }
  const result = Array.from(map.values());
  for (const entry of result) {
    entry.cover = pickBestGroupCover(entry.tracks);
  }
  return result;
}

function openGroupModal(kind, title, subtitle, tracks) {
  if (!dom.modalGroupDetail) return;
  if (dom.groupDetailEyebrow) dom.groupDetailEyebrow.textContent = kind === "artist" ? "ARTISTA" : "ÁLBUM";
  if (dom.groupDetailTitle) dom.groupDetailTitle.textContent = title;
  if (dom.groupDetailMeta) dom.groupDetailMeta.textContent = `${subtitle} · ${tracks.length} canciones`;
  if (dom.groupDetailTrackList) {
    dom.groupDetailTrackList.innerHTML = "";
    const ids = tracks.map((t) => t.id);
    tracks.forEach((track, idx) => {
      dom.groupDetailTrackList.appendChild(
        createTrackRowElement(track, () => startPlayback(ids, idx, title, true))
      );
    });

    const playAllBtn = document.getElementById("btn-play-group-all");
    if (playAllBtn) {
      playAllBtn.onclick = () => {
        closeAllModals();
        startPlayback(ids, 0, title, true);
      };
    }
    const shuffleAllBtn = document.getElementById("btn-shuffle-group-all");
    if (shuffleAllBtn) {
      shuffleAllBtn.onclick = () => {
        closeAllModals();
        const shuffled = buildShuffledQueue(ids);
        startPlayback(shuffled, 0, title, true);
      };
    }
  }

  dom.modalGroupDetail.classList.remove("hidden");
}

function createTrackRowElement(track, onPlayClick, options = {}) {
  const row = document.createElement("div");
  row.className = "track-row";
  row.dataset.trackId = track.id;

  const current = getCurrentTrack();
  if (current && current.id === track.id) {
    row.classList.add("is-playing");
  }

  const playable = isTrackPlayable(track);
  if (!playable) {
    row.classList.add("is-offline-locked");
  }

  const main = document.createElement("div");
  main.className = "track-row-main";
  main.onclick = () => {
    if (!playable) {
      showToast("No disponible sin conexión");
      return;
    }
    onPlayClick(track);
  };

  main.appendChild(createCoverElement(track, "row-cover"));

  const info = document.createElement("div");
  info.className = "track-row-info";

  const titleEl = document.createElement("div");
  titleEl.className = "track-row-title";
  titleEl.textContent = track.titulo;

  const subEl = document.createElement("div");
  subEl.className = "track-row-sub";
  const isSavedOffline = state.cachedTrackIds.has(track.id);
  subEl.innerHTML = `${isSavedOffline ? '<span class="offline-dot">● Offline</span> · ' : ""}<span>${escapeHtml(track.artista)} · ${escapeHtml(track.album)}</span>`;

  info.appendChild(titleEl);
  info.appendChild(subEl);
  main.appendChild(info);

  const actions = document.createElement("div");
  actions.className = "track-row-actions";

  const likeBtn = document.createElement("button");
  likeBtn.type = "button";
  likeBtn.className = `icon-btn ${isLiked(track.id) ? "liked" : ""}`;
  likeBtn.setAttribute("aria-label", "Me gusta");
  likeBtn.textContent = isLiked(track.id) ? "♥" : "♡";
  likeBtn.onclick = (ev) => {
    ev.stopPropagation();
    toggleLike(track.id);
    likeBtn.textContent = isLiked(track.id) ? "♥" : "♡";
    likeBtn.classList.toggle("liked", isLiked(track.id));
  };
  actions.appendChild(likeBtn);

  if (options.playlistId) {
    const removePlBtn = document.createElement("button");
    removePlBtn.type = "button";
    removePlBtn.className = "icon-btn";
    removePlBtn.title = "Quitar de la playlist";
    removePlBtn.textContent = "−";
    removePlBtn.onclick = (ev) => {
      ev.stopPropagation();
      removeTrackFromPlaylist(options.playlistId, track.id);
    };
    actions.appendChild(removePlBtn);
  }

  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "icon-btn";
  moreBtn.setAttribute("aria-label", "Más opciones");
  moreBtn.textContent = "•••";
  moreBtn.onclick = (ev) => {
    ev.stopPropagation();
    openTrackActionModal(track.id);
  };
  actions.appendChild(moreBtn);

  row.appendChild(main);
  row.appendChild(actions);
  return row;
}

function createMediaCard({ title, subtitle, coverUrl, isArtist = false, onClick }) {
  const card = document.createElement("div");
  card.className = `media-card ${isArtist ? "artist-card" : ""}`.trim();
  card.onclick = onClick;

  const coverWrap = document.createElement("div");
  coverWrap.className = "media-card-cover-wrap";
  coverWrap.appendChild(
    createCoverElement(
      { titulo: title, urlPortada: coverUrl },
      ""
    )
  );

  const titleEl = document.createElement("div");
  titleEl.className = "media-card-title";
  titleEl.textContent = title;

  const subEl = document.createElement("div");
  subEl.className = "media-card-sub";
  subEl.textContent = subtitle;

  card.appendChild(coverWrap);
  card.appendChild(titleEl);
  card.appendChild(subEl);
  return card;
}

function renderProfileChrome() {
  safeCall(() => {
    const profile = getActiveProfile();
    const initial = getInitials(profile.name).slice(0, 1);
    if (dom.mobileProfileAvatar) dom.mobileProfileAvatar.textContent = initial;
    if (dom.mobileProfileName) dom.mobileProfileName.textContent = profile.name;
    if (dom.sidebarProfileAvatar) dom.sidebarProfileAvatar.textContent = initial;
    if (dom.sidebarProfileName) dom.sidebarProfileName.textContent = profile.name;
    if (dom.libraryProfileSubtitle) dom.libraryProfileSubtitle.textContent = `Espacio de ${profile.name}`;
    renderSidebarPlaylists();
  });
}

function renderSidebarPlaylists() {
  safeCall(() => {
    if (!dom.sidebarPlaylistList) return;
    const bucket = getActiveBucket();
    dom.sidebarPlaylistList.innerHTML = "";
    for (const pl of bucket.playlists) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sidebar-pl-item";
      btn.textContent = `${pl.name} (${pl.trackIds.length})`;
      btn.onclick = () => {
        state.selectedPlaylistId = pl.id;
        state.activeLibraryTab = "playlists";
        switchView("library");
      };
      dom.sidebarPlaylistList.appendChild(btn);
    }
  });
}

function updateChangesBadges() {
  safeCall(() => {
    const editedCount = Object.keys(state.edits || {}).length;
    const addedCount = (state.addedTracks || []).length;
    const removedCount = (state.removedTrackIds || []).length;
    const r2Count = (state.r2PendingDelete || []).length;
    const totalChanges = editedCount + addedCount + removedCount + r2Count;

    const text = totalChanges > 0 ? `${totalChanges} cambios` : "";
    if (dom.mobileChangesBadge) {
      dom.mobileChangesBadge.textContent = text;
      dom.mobileChangesBadge.classList.toggle("hidden", totalChanges === 0);
    }
    if (dom.desktopChangesBadge) {
      dom.desktopChangesBadge.textContent = text;
      dom.desktopChangesBadge.classList.toggle("hidden", totalChanges === 0);
    }
  });
}

function renderHomeView() {
  safeCall(() => {
    const profile = getActiveProfile();
    const bucket = getActiveBucket();
    const hour = new Date().getHours();
    const greet = hour < 12 ? "Buenos días" : hour < 19 ? "Buenas tardes" : "Buenas noches";
    if (dom.homeGreeting) dom.homeGreeting.textContent = `${greet}, ${profile.name}`;
    if (dom.homeSubtitle) dom.homeSubtitle.textContent = `${state.catalog.length} pistas en catálogo · ${state.cachedTrackIds.size} descargadas`;

    const recentTracks = bucket.recentIds.map(getTrackById).filter(Boolean);
    if (dom.recentStrip) {
      dom.recentStrip.innerHTML = "";
      if (recentTracks.length === 0) {
        dom.recentStrip.innerHTML = '<div class="section-meta">Aún no hay reproducciones recientes en este perfil.</div>';
      } else {
        recentTracks.forEach((tr) => {
          dom.recentStrip.appendChild(
            createMediaCard({
              title: tr.titulo,
              subtitle: tr.artista,
              coverUrl: resolveTrackCoverUrl(tr),
              onClick: () => startPlayback(recentTracks.map((x) => x.id), recentTracks.indexOf(tr), "Recientes", true)
            })
          );
        });
      }
    }
    if (dom.recentCountLabel) dom.recentCountLabel.textContent = `${recentTracks.length}`;

    const artists = groupByArtist();
    if (dom.artistsStrip) {
      dom.artistsStrip.innerHTML = "";
      artists.forEach((art) => {
        dom.artistsStrip.appendChild(
          createMediaCard({
            title: art.name,
            subtitle: `${art.tracks.length} ${art.tracks.length === 1 ? "canción" : "canciones"}`,
            coverUrl: art.cover,
            isArtist: true,
            onClick: () => openGroupModal("artist", art.name, "Artista", art.tracks)
          })
        );
      });
    }
    if (dom.artistsCountLabel) dom.artistsCountLabel.textContent = `${artists.length}`;

    const albums = groupByAlbum();
    if (dom.albumsStrip) {
      dom.albumsStrip.innerHTML = "";
      albums.forEach((alb) => {
        dom.albumsStrip.appendChild(
          createMediaCard({
            title: alb.title,
            subtitle: alb.artist || `${alb.tracks.length} pistas`,
            coverUrl: alb.cover,
            onClick: () => openGroupModal("album", alb.title, alb.artist || "Álbum", alb.tracks)
          })
        );
      });
    }
    if (dom.albumsCountLabel) dom.albumsCountLabel.textContent = `${albums.length}`;

    if (dom.homeTrackList) {
      dom.homeTrackList.innerHTML = "";
      const allIds = state.catalog.map((t) => t.id);
      state.catalog.forEach((tr, idx) => {
        dom.homeTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(allIds, idx, "Todas las pistas", true))
        );
      });
    }
  });
}

function renderSearchView() {
  safeCall(() => {
    const q = String(state.searchQuery || "").trim().toLowerCase();
    if (dom.btnClearSearch) dom.btnClearSearch.classList.toggle("hidden", q.length === 0);

    if (!q) {
      if (dom.searchPromptState) dom.searchPromptState.classList.remove("hidden");
      if (dom.searchArtistsGroup) dom.searchArtistsGroup.classList.add("hidden");
      if (dom.searchAlbumsGroup) dom.searchAlbumsGroup.classList.add("hidden");
      if (dom.searchTracksGroup) dom.searchTracksGroup.classList.add("hidden");
      return;
    }

    if (dom.searchPromptState) dom.searchPromptState.classList.add("hidden");

    const matchedTracks = state.catalog.filter((tr) => {
      const t = tr.titulo.toLowerCase();
      const ar = tr.artista.toLowerCase();
      const al = tr.album.toLowerCase();
      if (state.searchFilter === "title") return t.includes(q);
      if (state.searchFilter === "artist") return ar.includes(q);
      if (state.searchFilter === "album") return al.includes(q);
      return t.includes(q) || ar.includes(q) || al.includes(q);
    });

    const matchedArtists = groupByArtist().filter((a) => a.name.toLowerCase().includes(q));
    const matchedAlbums = groupByAlbum().filter(
      (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
    );

    if (dom.searchArtistsGroup) {
      dom.searchArtistsGroup.classList.toggle("hidden", matchedArtists.length === 0 || state.searchFilter === "title");
    }
    if (dom.searchArtistsStrip) {
      dom.searchArtistsStrip.innerHTML = "";
      matchedArtists.forEach((art) => {
        dom.searchArtistsStrip.appendChild(
          createMediaCard({
            title: art.name,
            subtitle: `${art.tracks.length} canciones`,
            coverUrl: art.cover,
            isArtist: true,
            onClick: () => openGroupModal("artist", art.name, "Artista", art.tracks)
          })
        );
      });
    }

    if (dom.searchAlbumsGroup) {
      dom.searchAlbumsGroup.classList.toggle("hidden", matchedAlbums.length === 0 || state.searchFilter === "title");
    }
    if (dom.searchAlbumsStrip) {
      dom.searchAlbumsStrip.innerHTML = "";
      matchedAlbums.forEach((alb) => {
        dom.searchAlbumsStrip.appendChild(
          createMediaCard({
            title: alb.title,
            subtitle: alb.artist,
            coverUrl: alb.cover,
            onClick: () => openGroupModal("album", alb.title, alb.artist, alb.tracks)
          })
        );
      });
    }

    if (dom.searchTracksGroup) dom.searchTracksGroup.classList.remove("hidden");
    if (dom.searchTracksCount) dom.searchTracksCount.textContent = `${matchedTracks.length}`;
    if (dom.searchTrackList) {
      dom.searchTrackList.innerHTML = "";
      const matchedIds = matchedTracks.map((t) => t.id);
      matchedTracks.forEach((tr, idx) => {
        dom.searchTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(matchedIds, idx, `Búsqueda: ${state.searchQuery}`, true))
        );
      });
    }
  });
}

function renderLibraryView() {
  safeCall(() => {
    const tabs = document.querySelectorAll(".lib-tab");
    tabs.forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.libtab === state.activeLibraryTab);
    });

    const pPlaylists = document.getElementById("lib-panel-playlists");
    const pLikes = document.getElementById("lib-panel-likes");
    const pOffline = document.getElementById("lib-panel-offline");
    const pManage = document.getElementById("lib-panel-manage");

    if (pPlaylists) pPlaylists.classList.toggle("active", state.activeLibraryTab === "playlists");
    if (pLikes) pLikes.classList.toggle("active", state.activeLibraryTab === "likes");
    if (pOffline) pOffline.classList.toggle("active", state.activeLibraryTab === "offline");
    if (pManage) pManage.classList.toggle("active", state.activeLibraryTab === "manage");

    if (pPlaylists) pPlaylists.classList.toggle("hidden", state.activeLibraryTab !== "playlists");
    if (pLikes) pLikes.classList.toggle("hidden", state.activeLibraryTab !== "likes");
    if (pOffline) pOffline.classList.toggle("hidden", state.activeLibraryTab !== "offline");
    if (pManage) pManage.classList.toggle("hidden", state.activeLibraryTab !== "manage");

    const bucket = getActiveBucket();

    const activePlaylist = bucket.playlists.find((p) => p.id === state.selectedPlaylistId) || null;
    if (activePlaylist) {
      if (dom.libraryPlaylistsGrid) dom.libraryPlaylistsGrid.classList.add("hidden");
      if (dom.playlistDetailView) dom.playlistDetailView.classList.remove("hidden");
      if (dom.playlistDetailTitle) dom.playlistDetailTitle.textContent = activePlaylist.name;
      const plTracks = activePlaylist.trackIds.map(getTrackById).filter(Boolean);
      if (dom.playlistDetailMeta) dom.playlistDetailMeta.textContent = `${plTracks.length} canciones`;
      if (dom.playlistDetailTracks) {
        dom.playlistDetailTracks.innerHTML = "";
        plTracks.forEach((tr, idx) => {
          dom.playlistDetailTracks.appendChild(
            createTrackRowElement(
              tr,
              () => startPlayback(plTracks.map((x) => x.id), idx, activePlaylist.name, true),
              { playlistId: activePlaylist.id }
            )
          );
        });
      }
      const playPlBtn = document.getElementById("btn-play-playlist");
      if (playPlBtn) {
        playPlBtn.onclick = () =>
          startPlayback(plTracks.map((x) => x.id), 0, activePlaylist.name, true);
      }
      const delPlBtn = document.getElementById("btn-delete-playlist");
      if (delPlBtn) {
        delPlBtn.onclick = () => deletePlaylist(activePlaylist.id);
      }
    } else {
      if (dom.libraryPlaylistsGrid) {
        dom.libraryPlaylistsGrid.classList.remove("hidden");
        dom.libraryPlaylistsGrid.innerHTML = "";
        if (bucket.playlists.length === 0) {
          dom.libraryPlaylistsGrid.innerHTML = '<div class="empty-state"><div class="empty-state-title">Sin playlists aún</div><div class="empty-state-desc">Crea una playlist para organizar tus pistas favoritas.</div></div>';
        } else {
          bucket.playlists.forEach((pl) => {
            const card = document.createElement("div");
            card.className = "playlist-card";
            card.innerHTML = `<div class="playlist-card-name">${escapeHtml(pl.name)}</div><div class="playlist-card-meta">${pl.trackIds.length} pistas</div>`;
            card.onclick = () => {
              state.selectedPlaylistId = pl.id;
              renderLibraryView();
            };
            dom.libraryPlaylistsGrid.appendChild(card);
          });
        }
      }
      if (dom.playlistDetailView) dom.playlistDetailView.classList.add("hidden");
    }

    const likedTracks = bucket.likes.map(getTrackById).filter(Boolean);
    if (dom.likesCountMeta) dom.likesCountMeta.textContent = `${likedTracks.length} ${likedTracks.length === 1 ? "canción" : "canciones"}`;
    if (dom.likesTrackList) {
      dom.likesTrackList.innerHTML = "";
      likedTracks.forEach((tr, idx) => {
        dom.likesTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(likedTracks.map((x) => x.id), idx, "Me gusta", true))
        );
      });
    }
    const playLikesBtn = document.getElementById("btn-play-likes");
    if (playLikesBtn) {
      playLikesBtn.onclick = () =>
        startPlayback(likedTracks.map((x) => x.id), 0, "Me gusta", true);
    }

    const offlineTracks = state.catalog.filter((t) => state.cachedTrackIds.has(t.id));
    if (dom.offlineCountMeta) dom.offlineCountMeta.textContent = `${offlineTracks.length} canciones en caché`;
    if (dom.offlineTrackList) {
      dom.offlineTrackList.innerHTML = "";
      offlineTracks.forEach((tr, idx) => {
        dom.offlineTrackList.appendChild(
          createTrackRowElement(tr, () => startPlayback(offlineTracks.map((x) => x.id), idx, "Descargadas", true))
        );
      });
    }
    const playOfflineBtn = document.getElementById("btn-play-offline");
    if (playOfflineBtn) {
      playOfflineBtn.onclick = () =>
        startPlayback(offlineTracks.map((x) => x.id), 0, "Descargadas", true);
    }

    renderManageTab();
  });
}

function renderManageTab() {
  safeCall(() => {
    const editedCount = Object.keys(state.edits || {}).length;
    const addedCount = (state.addedTracks || []).length;
    const removedCount = (state.removedTrackIds || []).length;
    const r2Count = (state.r2PendingDelete || []).length;

    if (dom.manageChangesSummary) {
      dom.manageChangesSummary.textContent =
        `${editedCount} editadas · ${addedCount} agregadas · ${removedCount} quitadas · ${r2Count} pendientes en R2`;
    }

    if (dom.manageBadgesRow) {
      dom.manageBadgesRow.innerHTML = `
        <span class="changes-badge">Editadas: ${editedCount}</span>
        <span class="changes-badge">Agregadas: ${addedCount}</span>
        <span class="changes-badge">Quitadas: ${removedCount}</span>
        <span class="changes-badge">Borrar R2: ${r2Count}</span>
      `;
    }

    if (dom.r2PendingCountLabel) dom.r2PendingCountLabel.textContent = `${r2Count} objetos marcados`;
    if (dom.r2PendingList) {
      dom.r2PendingList.innerHTML = "";
      if (r2Count === 0) {
        dom.r2PendingList.innerHTML = '<div class="section-meta">No hay objetos pendientes de borrar en R2.</div>';
      } else {
        state.r2PendingDelete.forEach((item) => {
          const row = document.createElement("div");
          row.className = "pending-item-row";
          row.innerHTML = `
            <div class="pending-item-main">
              <div class="pending-item-title">${escapeHtml(item.titulo || item.key)}</div>
              <div class="pending-item-sub">key: ${escapeHtml(item.key)}</div>
            </div>
          `;
          dom.r2PendingList.appendChild(row);
        });
      }
    }

    if (dom.removedTracksCountLabel) dom.removedTracksCountLabel.textContent = `${removedCount} canciones quitadas`;
    if (dom.removedTracksList) {
      dom.removedTracksList.innerHTML = "";
      if (removedCount === 0) {
        dom.removedTracksList.innerHTML = '<div class="section-meta">Ninguna canción quitada del catálogo.</div>';
      } else {
        state.removedTrackIds.forEach((rid) => {
          const orig = state.baseCatalog.find((t) => normalizeId(t.id) === rid);
          const row = document.createElement("div");
          row.className = "pending-item-row";
          const main = document.createElement("div");
          main.className = "pending-item-main";
          main.innerHTML = `
            <div class="pending-item-title">${escapeHtml(orig ? orig.titulo : rid)}</div>
            <div class="pending-item-sub">${escapeHtml(orig ? orig.artista : "ID quitado")}</div>
          `;
          const restoreBtn = document.createElement("button");
          restoreBtn.type = "button";
          restoreBtn.className = "btn-link-sm";
          restoreBtn.textContent = "Restaurar";
          restoreBtn.onclick = () => restoreRemovedTrack(rid);
          row.appendChild(main);
          row.appendChild(restoreBtn);
          dom.removedTracksList.appendChild(row);
        });
      }
    }
  });
}

function renderAllViews() {
  updateChangesBadges();
  renderHomeView();
  renderSearchView();
  renderLibraryView();
}

function renderTrackListsHighlight() {
  safeCall(() => {
    const current = getCurrentTrack();
    const activeId = current ? current.id : "";
    document.querySelectorAll(".track-row").forEach((row) => {
      row.classList.toggle("is-playing", row.dataset.trackId === activeId);
    });
  });
}

function updateLikeButtonsUI() {
  safeCall(() => {
    const current = getCurrentTrack();
    const liked = current ? isLiked(current.id) : false;

    if (dom.miniBtnLike) {
      dom.miniBtnLike.textContent = liked ? "♥" : "♡";
      dom.miniBtnLike.classList.toggle("liked", liked);
    }
    if (dom.fullBtnLike) {
      dom.fullBtnLike.textContent = liked ? "♥" : "♡";
      dom.fullBtnLike.classList.toggle("liked", liked);
    }
  });
}

function renderPlayerChrome() {
  safeCall(() => {
    const current = getCurrentTrack();
    if (!current) {
      if (dom.miniPlayer) dom.miniPlayer.classList.add("hidden");
      return;
    }

    if (dom.miniPlayer) dom.miniPlayer.classList.remove("hidden");
    if (dom.miniTitle) dom.miniTitle.textContent = current.titulo;
    if (dom.miniArtist) dom.miniArtist.textContent = current.artista;

    const playGlyph = state.isPlaying ? "❚❚" : "▶";
    if (dom.miniBtnPlay) dom.miniBtnPlay.textContent = playGlyph;
    if (dom.fullBtnPlay) dom.fullBtnPlay.textContent = playGlyph;

    document.querySelectorAll('[data-cover-role="mini"], [data-cover-role="full"]').forEach((slot) => {
      syncCoverFrame(slot, current);
    });

    if (dom.fullContextLabel) dom.fullContextLabel.textContent = state.contextLabel;
    if (dom.fullTitle) dom.fullTitle.textContent = current.titulo;
    if (dom.fullArtist) dom.fullArtist.textContent = current.artista;
    if (dom.fullAlbum) dom.fullAlbum.textContent = current.album;

    if (dom.fullBtnShuffle) dom.fullBtnShuffle.classList.toggle("active", state.shuffle);
    if (dom.fullBtnRepeat) {
      dom.fullBtnRepeat.classList.toggle("active", state.repeatMode !== "off");
      dom.fullBtnRepeat.textContent = state.repeatMode === "one" ? "↺1" : "↻";
    }

    const isSaved = state.cachedTrackIds.has(current.id);
    if (dom.fullBtnDownload) {
      dom.fullBtnDownload.textContent = isSaved ? "✓ Guardada offline" : "⬇ Guardar offline";
      dom.fullBtnDownload.classList.toggle("active", isSaved);
    }

    updateLikeButtonsUI();
  });
}

function updateFullPlayerUI() {
  renderPlayerChrome();
  renderQueueList();
  updateProgressUI();
}

function renderQueueList() {
  safeCall(() => {
    if (!dom.fullQueueList) return;
    if (dom.queueCountLabel) {
      dom.queueCountLabel.textContent = `${state.queue.length} ${state.queue.length === 1 ? "pista" : "pistas"}`;
    }
    dom.fullQueueList.innerHTML = "";

    state.queue.forEach((trackId, idx) => {
      const tr = getTrackById(trackId);
      if (!tr) return;

      const item = document.createElement("div");
      item.className = `queue-item-row ${idx === state.currentIndex ? "current" : ""}`.trim();

      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "queue-item-play";
      playBtn.innerHTML = `
        <div class="queue-item-title">${escapeHtml(tr.titulo)}</div>
        <div class="queue-item-artist">${escapeHtml(tr.artista)}</div>
      `;
      playBtn.onclick = () => loadTrackAtIndex(idx, true, 0);

      item.appendChild(playBtn);

      if (idx !== state.currentIndex) {
        const remBtn = document.createElement("button");
        remBtn.type = "button";
        remBtn.className = "icon-btn";
        remBtn.title = "Quitar de la cola";
        remBtn.textContent = "✕";
        remBtn.onclick = (ev) => {
          ev.stopPropagation();
          removeQueueItemAt(idx);
        };
        item.appendChild(remBtn);
      }

      dom.fullQueueList.appendChild(item);
    });
  });
}

function updateProgressUI() {
  safeCall(() => {
    const cur = audioEl.currentTime || 0;
    const dur = audioEl.duration;
    const pct = Number.isFinite(dur) && dur > 0 ? Math.max(0, Math.min(100, (cur / dur) * 100)) : 0;

    if (dom.miniProgressFill) {
      dom.miniProgressFill.style.width = `${pct}%`;
    }
    if (!state.isSeeking) {
      if (dom.fullProgressFill) dom.fullProgressFill.style.width = `${pct}%`;
      if (dom.fullProgressThumb) dom.fullProgressThumb.style.left = `${pct}%`;
    }
    if (dom.fullCurrentTime) dom.fullCurrentTime.textContent = formatTime(cur);
    if (dom.fullDurationTime) dom.fullDurationTime.textContent = formatTime(dur);
    if (dom.fullProgressTrack) {
      dom.fullProgressTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
    }
  });
}

function setupScrubberInteractions() {
  safeCall(() => {
    if (!dom.fullProgressTrack) return;

    function calcRatioFromClientX(clientX) {
      const rect = dom.fullProgressTrack.getBoundingClientRect();
      if (!rect.width) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    }

    function applyVisualScrub(ratio) {
      const pct = ratio * 100;
      if (dom.fullProgressFill) dom.fullProgressFill.style.width = `${pct}%`;
      if (dom.fullProgressThumb) dom.fullProgressThumb.style.left = `${pct}%`;
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0 && dom.fullCurrentTime) {
        dom.fullCurrentTime.textContent = formatTime(ratio * audioEl.duration);
      }
    }

    function commitSeek(ratio) {
      if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        audioEl.currentTime = ratio * audioEl.duration;
        updateProgressUI();
        updateMediaSessionPosition();
      }
    }

    dom.fullProgressTrack.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try {
        dom.fullProgressTrack.setPointerCapture(e.pointerId);
      } catch (_) {}
      state.isSeeking = true;
      const ratio = calcRatioFromClientX(e.clientX);
      applyVisualScrub(ratio);
    });

    dom.fullProgressTrack.addEventListener("pointermove", (e) => {
      if (!state.isSeeking) return;
      const ratio = calcRatioFromClientX(e.clientX);
      applyVisualScrub(ratio);
    });

    function finishPointerSeek(e) {
      if (!state.isSeeking) return;
      const ratio = calcRatioFromClientX(e.clientX);
      state.isSeeking = false;
      commitSeek(ratio);
    }

    dom.fullProgressTrack.addEventListener("pointerup", finishPointerSeek);
    dom.fullProgressTrack.addEventListener("pointercancel", finishPointerSeek);
  });
}

function switchView(viewName) {
  safeCall(() => {
    const validView = ["home", "search", "library"].includes(viewName) ? viewName : "home";
    state.activeView = validView;

    if (dom.viewHome) dom.viewHome.classList.toggle("active", validView === "home");
    if (dom.viewSearch) dom.viewSearch.classList.toggle("active", validView === "search");
    if (dom.viewLibrary) dom.viewLibrary.classList.toggle("active", validView === "library");

    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === validView);
    });
    document.querySelectorAll(".mobile-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === validView);
    });

    const titles = { home: "Inicio", search: "Buscar", library: "Tu biblioteca" };
    if (dom.mobileHeaderTitle) dom.mobileHeaderTitle.textContent = titles[validView] || "Dainer Music";

    if (validView === "home") renderHomeView();
    if (validView === "search") renderSearchView();
    if (validView === "library") renderLibraryView();

    if (dom.mainContent) dom.mainContent.scrollTop = 0;
  });
}

function openFullPlayer() {
  safeCall(() => {
    const current = getCurrentTrack();
    if (!current && state.catalog.length > 0) {
      startPlayback(state.catalog.map((t) => t.id), 0, "Catálogo Principal", true);
    }
    renderPlayerChrome();
    renderQueueList();
    updateProgressUI();
    if (dom.fullPlayer) dom.fullPlayer.classList.remove("hidden");
  });
}

function closeFullPlayer() {
  safeCall(() => {
    if (dom.fullPlayer) dom.fullPlayer.classList.add("hidden");
  });
}

function openTrackActionModal(trackId) {
  safeCall(() => {
    const track = getTrackById(trackId);
    if (!track || !dom.modalTrackActions) return;
    state.actionTargetTrackId = track.id;
    if (dom.actionSheetTitle) dom.actionSheetTitle.textContent = track.titulo;
    if (dom.actionSheetSubtitle) dom.actionSheetSubtitle.textContent = `${track.artista} · ${track.album}`;
    dom.modalTrackActions.classList.remove("hidden");
  });
}

function openPlaylistPickerModal(trackId) {
  safeCall(() => {
    const id = normalizeId(trackId);
    if (!id || !dom.modalPlaylistPicker) return;
    state.pickerTargetTrackId = id;
    const bucket = getActiveBucket();
    if (dom.pickerPlaylistList) {
      dom.pickerPlaylistList.innerHTML = "";
      if (bucket.playlists.length === 0) {
        dom.pickerPlaylistList.innerHTML = '<div class="section-meta">No tienes playlists todavía. Crea una abajo.</div>';
      } else {
        bucket.playlists.forEach((pl) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "action-row-btn";
          btn.textContent = `${pl.name} (${pl.trackIds.length})`;
          btn.onclick = () => {
            addTrackToPlaylist(pl.id, id);
            dom.modalPlaylistPicker.classList.add("hidden");
          };
          dom.pickerPlaylistList.appendChild(btn);
        });
      }
    }
    dom.modalPlaylistPicker.classList.remove("hidden");
  });
}

function renderProfilesModal() {
  safeCall(() => {
    if (!dom.profilesList) return;
    dom.profilesList.innerHTML = "";
    state.profiles.forEach((prof) => {
      const card = document.createElement("div");
      card.className = `profile-row-card ${prof.id === state.activeProfileId ? "active" : ""}`.trim();

      const left = document.createElement("div");
      left.style.flex = "1";
      left.style.cursor = "pointer";
      left.innerHTML = `<strong>${escapeHtml(prof.name)}</strong>${prof.id === state.activeProfileId ? ' <span class="section-meta">(Activo)</span>' : ""}`;
      left.onclick = () => {
        switchProfile(prof.id);
        if (dom.modalProfiles) dom.modalProfiles.classList.add("hidden");
      };

      const right = document.createElement("div");
      right.className = "detail-actions";

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "btn-ghost-sm";
      renameBtn.textContent = "Renombrar";
      renameBtn.onclick = (ev) => {
        ev.stopPropagation();
        const nextName = prompt("Nuevo nombre para el perfil:", prof.name);
        if (nextName && nextName.trim()) {
          renameProfile(prof.id, nextName.trim());
        }
      };

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-ghost-sm btn-danger-subtle";
      delBtn.textContent = "Eliminar";
      delBtn.onclick = (ev) => {
        ev.stopPropagation();
        deleteProfile(prof.id);
      };

      right.appendChild(renameBtn);
      right.appendChild(delBtn);
      card.appendChild(left);
      card.appendChild(right);
      dom.profilesList.appendChild(card);
    });
  });
}

function closeAllModals() {
  safeCall(() => {
    if (dom.modalGroupDetail) dom.modalGroupDetail.classList.add("hidden");
    if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
    if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    if (dom.modalPlaylistPicker) dom.modalPlaylistPicker.classList.add("hidden");
    if (dom.modalProfiles) dom.modalProfiles.classList.add("hidden");
  });
}

function bindAudioEvents() {
  safeCall(() => {
    audioEl.addEventListener("timeupdate", () => {
      updateProgressUI();
      updateMediaSessionPosition();
    });

    audioEl.addEventListener("loadedmetadata", () => {
      updateProgressUI();
      updateMediaSessionPosition();
    });

    audioEl.addEventListener("ended", () => {
      playNextTrack(true);
    });

    audioEl.addEventListener("waiting", () => {
      if (!state.offlineMode) {
        showToast("Cargando señal de audio...");
      }
    });

    audioEl.addEventListener("stalled", () => {
      if (!state.offlineMode) {
        showToast("Microcorte de red, reintentando...");
      }
    });

    audioEl.addEventListener("error", () => {
      state.isPlaying = false;
      renderPlayerChrome();
      updateMediaSessionPlaybackState();
      const cur = getCurrentTrack();
      if (!navigator.onLine || state.offlineMode) {
        showToast("Sin conexión o pista no disponible offline");
      } else if (cur) {
        showToast(`Error al reproducir "${cur.titulo}"`);
      }
    });

    window.addEventListener("online", () => {
      showToast("Conexión restablecida");
    });

    window.addEventListener("offline", () => {
      showToast("Sin conexión · Modo local disponible");
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        updateProgressUI();
        updateMediaSessionPlaybackState();
        updateMediaSessionPosition();
        renderPlayerChrome();
      } else {
        saveSessionState();
      }
    });

    window.addEventListener("beforeunload", () => {
      saveSessionState();
    });
  });
}

function bindById(id, eventName, handler) {
  safeCall(() => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener(eventName, (ev) => {
        safeCall(() => handler(ev, el));
      });
    }
  });
}

function bindUIEvents() {
  safeCall(() => {
    document.addEventListener("click", (e) => {
      safeCall(() => {
        const target = e.target;
        if (!target || typeof target.closest !== "function") return;

        const backdrop = target.classList && target.classList.contains("modal-backdrop") ? target : null;
        if (backdrop) {
          backdrop.classList.add("hidden");
          return;
        }

        const navBtn = target.closest(".nav-btn, .mobile-nav-btn");
        if (navBtn && navBtn.dataset.view) {
          switchView(navBtn.dataset.view);
          return;
        }

        const filterPill = target.closest(".filter-pill");
        if (filterPill && filterPill.dataset.filter) {
          document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
          filterPill.classList.add("active");
          state.searchFilter = filterPill.dataset.filter;
          renderSearchView();
          return;
        }

        const libTab = target.closest(".lib-tab");
        if (libTab && libTab.dataset.libtab) {
          state.activeLibraryTab = libTab.dataset.libtab;
          state.selectedPlaylistId = null;
          renderLibraryView();
          return;
        }
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeAllModals();
        if (dom.fullPlayer && !dom.fullPlayer.classList.contains("hidden")) {
          closeFullPlayer();
        }
      }
    });

    if (dom.searchInput) {
      dom.searchInput.addEventListener("input", (e) => {
        safeCall(() => {
          state.searchQuery = e.target.value;
          renderSearchView();
        });
      });
    }

    bindById("btn-clear-search", "click", () => {
      state.searchQuery = "";
      if (dom.searchInput) dom.searchInput.value = "";
      renderSearchView();
    });

    bindById("btn-back-to-playlists", "click", () => {
      state.selectedPlaylistId = null;
      renderLibraryView();
    });

    const openNewPlaylistPrompt = () => {
      const name = prompt("Nombre de la nueva playlist:");
      if (name && name.trim()) {
        createPlaylist(name.trim());
      }
    };
    bindById("btn-create-playlist-lib", "click", openNewPlaylistPrompt);
    bindById("btn-new-playlist-sidebar", "click", openNewPlaylistPrompt);

    bindById("btn-play-all-home", "click", () =>
      startPlayback(state.catalog.map((t) => t.id), 0, "Todas las pistas", true)
    );
    bindById("btn-shuffle-all-home", "click", () => {
      const sh = buildShuffledQueue(state.catalog.map((t) => t.id));
      startPlayback(sh, 0, "Aleatorio", true);
    });

    const goManageTab = () => {
      state.activeLibraryTab = "manage";
      state.selectedPlaylistId = null;
      switchView("library");
    };
    bindById("btn-open-catalog-mobile", "click", goManageTab);
    bindById("btn-open-catalog-desktop", "click", goManageTab);
    bindById("btn-open-catalog-lib", "click", goManageTab);

    ["btn-download-all-sidebar", "btn-download-all-home", "btn-download-all-lib"].forEach((id) => {
      bindById(id, "click", () => downloadAllTracks());
    });

    ["btn-clear-cache-sidebar", "btn-clear-cache-lib", "btn-clear-cache-panel"].forEach((id) => {
      bindById(id, "click", () => clearAudioCache());
    });

    bindById("btn-cancel-download", "click", () => {
      state.downloadCancelled = true;
      setDownloadProgressUI(false, 0, 0);
    });

    if (dom.toggleOfflineSidebar) {
      dom.toggleOfflineSidebar.addEventListener("change", (e) => setOfflineMode(e.target.checked));
    }
    if (dom.toggleOfflineMobile) {
      dom.toggleOfflineMobile.addEventListener("change", (e) => setOfflineMode(e.target.checked));
    }

    bindById("mini-player-expand-btn", "click", openFullPlayer);
    bindById("full-btn-minimize", "click", closeFullPlayer);
    bindById("mini-btn-play", "click", () => togglePlayPause());
    bindById("full-btn-play", "click", () => togglePlayPause());
    bindById("mini-btn-next", "click", () => playNextTrack(false));
    bindById("full-btn-next", "click", () => playNextTrack(false));
    bindById("full-btn-prev", "click", () => playPrevTrack());
    bindById("full-btn-shuffle", "click", () => toggleShuffleMode());
    bindById("full-btn-repeat", "click", () => cycleRepeatMode());

    bindById("mini-btn-like", "click", () => {
      const cur = getCurrentTrack();
      if (cur) toggleLike(cur.id);
    });
    bindById("full-btn-like", "click", () => {
      const cur = getCurrentTrack();
      if (cur) toggleLike(cur.id);
    });

    bindById("full-btn-download", "click", () => {
      const cur = getCurrentTrack();
      if (cur) toggleTrackDownload(cur.id);
    });
    bindById("full-btn-playlist", "click", () => {
      const cur = getCurrentTrack();
      if (cur) openPlaylistPickerModal(cur.id);
    });
    bindById("full-btn-edit", "click", () => {
      const cur = getCurrentTrack();
      if (cur) openEditTrackModal(cur.id);
    });
    bindById("full-btn-options", "click", () => {
      const cur = getCurrentTrack();
      if (cur) openTrackActionModal(cur.id);
    });
    bindById("btn-clear-queue-upcoming", "click", () => clearUpcomingQueue());

    bindById("btn-close-group-modal", "click", () => {
      if (dom.modalGroupDetail) dom.modalGroupDetail.classList.add("hidden");
    });
    bindById("btn-close-edit-modal", "click", () => {
      if (dom.modalEditTrack) dom.modalEditTrack.classList.add("hidden");
    });
    bindById("btn-close-action-modal", "click", () => {
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    });
    bindById("btn-close-picker-modal", "click", () => {
      if (dom.modalPlaylistPicker) dom.modalPlaylistPicker.classList.add("hidden");
    });
    bindById("btn-close-profiles-modal", "click", () => {
      if (dom.modalProfiles) dom.modalProfiles.classList.add("hidden");
    });

    if (dom.formEditTrack) {
      dom.formEditTrack.addEventListener("submit", saveEditedTrack);
    }
    bindById("btn-revert-track-meta", "click", revertTrackEdit);

    bindById("action-btn-play-next", "click", () => {
      if (state.actionTargetTrackId) playNextInQueue(state.actionTargetTrackId);
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    });
    bindById("action-btn-like", "click", () => {
      if (state.actionTargetTrackId) toggleLike(state.actionTargetTrackId);
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
    });
    bindById("action-btn-playlist", "click", () => {
      const id = state.actionTargetTrackId;
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
      if (id) openPlaylistPickerModal(id);
    });
    bindById("action-btn-edit", "click", () => {
      const id = state.actionTargetTrackId;
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
      if (id) openEditTrackModal(id);
    });
    bindById("action-btn-download", "click", () => {
      const id = state.actionTargetTrackId;
      if (dom.modalTrackActions) dom.modalTrackActions.classList.add("hidden");
      if (id) toggleTrackDownload(id);
    });
    bindById("action-btn-remove-catalog", "click", () => {
      if (state.actionTargetTrackId) {
        removeTrackFromCatalog(state.actionTargetTrackId, false);
      }
    });
    bindById("action-btn-remove-and-r2", "click", () => {
      if (state.actionTargetTrackId) {
        removeTrackFromCatalog(state.actionTargetTrackId, true);
      }
    });

    if (dom.formQuickPlaylist) {
      dom.formQuickPlaylist.addEventListener("submit", (e) => {
        e.preventDefault();
        const name = (dom.quickPlaylistName ? dom.quickPlaylistName.value : "").trim();
        if (!name || !state.pickerTargetTrackId) return;
        const created = createPlaylist(name);
        if (created) {
          addTrackToPlaylist(created.id, state.pickerTargetTrackId);
        }
        if (dom.quickPlaylistName) dom.quickPlaylistName.value = "";
        if (dom.modalPlaylistPicker) dom.modalPlaylistPicker.classList.add("hidden");
      });
    }

    const openProfiles = () => {
      renderProfilesModal();
      if (dom.modalProfiles) dom.modalProfiles.classList.remove("hidden");
    };
    bindById("btn-open-profiles-mobile", "click", openProfiles);
    bindById("btn-open-profiles-sidebar", "click", openProfiles);

    if (dom.formCreateProfile) {
      dom.formCreateProfile.addEventListener("submit", (e) => {
        e.preventDefault();
        createProfile(dom.newProfileName ? dom.newProfileName.value : "");
        if (dom.newProfileName) dom.newProfileName.value = "";
      });
    }

    if (dom.formAddTrack) {
      dom.formAddTrack.addEventListener("submit", handleAddTrackSubmit);
    }

    bindById("btn-export-canciones", "click", exportCancionesJson);
    bindById("btn-export-portadas", "click", exportPortadasJson);
    bindById("btn-export-listas", "click", exportListasJson);
    bindById("btn-export-borrar-r2", "click", exportBorrarR2Json);
    bindById("btn-export-full-backup", "click", exportFullBackupJson);
    bindById("btn-clear-r2-pending", "click", clearR2PendingList);

    bindById("btn-reload-remote-catalog", "click", async () => {
      showToast("Actualizando catálogo...");
      await loadCatalogAndCovers(true);
      await refreshCachedTrackIds();
      renderAllViews();
      renderPlayerChrome();
      showToast("Catálogo actualizado");
    });

    bindById("input-merge-canciones", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        mergeExternalCatalogJson(parsed);
      } catch (_) {
        showToast("Error al leer JSON de canciones");
      }
      e.target.value = "";
    });

    bindById("input-import-portadas", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        applyPortadasSource(parsed);
        rebuildEffectiveCatalog();
        renderAllViews();
        renderPlayerChrome();
        showToast("portadas.json aplicado");
      } catch (_) {
        showToast("Error al leer portadas.json");
      }
      e.target.value = "";
    });

    bindById("input-import-listas", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        importListasJson(parsed);
      } catch (_) {
        showToast("Error al leer listas.json");
      }
      e.target.value = "";
    });

    bindById("input-import-backup", "change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        importFullBackupJson(parsed);
      } catch (_) {
        showToast("Error al restaurar respaldo");
      }
      e.target.value = "";
    });
  });
}

function registerServiceWorker() {
  safeCall(() => {
    if ("serviceWorker" in navigator) {
      const doRegister = () => {
        navigator.serviceWorker.register("./sw.js", { scope: "./" })
          .then((reg) => {
            reg.addEventListener("updatefound", () => {
              const installing = reg.installing;
              if (!installing) return;
              installing.addEventListener("statechange", () => {
                if (installing.state === "installed" && navigator.serviceWorker.controller) {
                  showToast("Nueva versión lista · Recarga para actualizar");
                }
              });
            });
          })
          .catch(() => {});
      };
      // Si la página ya terminó de cargar, el evento "load" ya pasó y nunca volvería a dispararse.
      if (document.readyState === "complete") {
        doRegister();
      } else {
        window.addEventListener("load", doRegister, { once: true });
      }
    }
  });
}

// Pide al navegador que NO borre los datos de la app (canciones descargadas y archivos offline)
// cuando el teléfono necesite espacio.
function requestPersistentStorage() {
  safeCall(() => {
    if (navigator.storage && navigator.storage.persist && navigator.storage.persisted) {
      navigator.storage.persisted()
        .then((already) => (already ? true : navigator.storage.persist()))
        .catch(() => {});
    }
  });
}

async function initApp() {
  registerServiceWorker();
  requestPersistentStorage();

  safeCall(() => {
    ensureProfilesInitialized();

    state.edits = loadJson(STORAGE_KEYS.EDITS, {});
    state.addedTracks = loadJson(STORAGE_KEYS.ADDED_TRACKS, []);
    state.removedTrackIds = (loadJson(STORAGE_KEYS.REMOVED_IDS, []) || []).map(normalizeId);
    state.r2PendingDelete = loadJson(STORAGE_KEYS.R2_PENDING, []);
    state.portadasMap = loadJson(STORAGE_KEYS.PORTADAS_MAP, {});
    state.offlineMode = Boolean(loadJson(STORAGE_KEYS.OFFLINE_MODE, false));

    if (dom.toggleOfflineSidebar) dom.toggleOfflineSidebar.checked = state.offlineMode;
    if (dom.toggleOfflineMobile) dom.toggleOfflineMobile.checked = state.offlineMode;
    const modeLabel = state.offlineMode ? "Activo · Solo pistas locales" : "Desactivado · Streaming + local";
    if (dom.offlineStatusText) dom.offlineStatusText.textContent = modeLabel;
    if (dom.offlineStatusMobile) dom.offlineStatusMobile.textContent = modeLabel;
  });

  bindUIEvents();
  setupScrubberInteractions();
  bindAudioEvents();
  registerMediaSessionHandlers();

  safeCall(() => {
    rebuildEffectiveCatalog();
    renderProfileChrome();
    renderAllViews();
    restoreSessionState();
  });

  try {
    await loadCatalogAndCovers(false);
    await refreshCachedTrackIds();
  } catch (_) {}

  safeCall(() => {
    renderProfileChrome();
    renderAllViews();
    if (!state.hasUserInteractedWithPlayback) {
      restoreSessionState();
    } else {
      renderPlayerChrome();
      renderQueueList();
    }
  });
}

initApp();
